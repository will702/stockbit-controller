import {
  SHARES_PER_LOT,
  type AccountBalance,
  type AccountHolding,
  type AccountRdnSyncStatus,
  type AccountWithRuntime,
  type BrokerOrder,
  type ConsolidatedPositionRow,
  type EndpointBinding,
  type PortfolioSnapshotPayload,
  type RdnSyncSummary,
  type TradingMode,
} from '@stockbit-controller/shared';
import type { PassiveRdnReadEvent } from '../browser/network-observer.js';
import type { SessionManager } from '../browser/session-manager.js';
import type { DryRunRepo } from '../db/repos/dry-run-repo.js';
import type { EndpointsRepo } from '../db/repos/endpoints-repo.js';
import type { SettingsRepo } from '../db/repos/settings-repo.js';
import {
  TradingPinLockedError,
  type DryRunStockbitAdapter,
  type LiveStockbitAdapter,
} from './adapter.js';
import type { MarketFeed } from './market-feed.js';
import { extractRdnFromPayload, sanitizeAutoBindPath } from './rdn-extractor.js';

const AUTO_DISCOVERED_NOTE = 'Auto-discovered from Chrome RDN traffic';
const DEFAULT_RDN_SYNC_INTERVAL_MS = 15_000;
const MIN_RDN_SYNC_INTERVAL_MS = 5_000;
const MAX_RDN_SYNC_INTERVAL_MS = 120_000;
const SETTING_AUTO_SYNC_ENABLED = 'rdnAutoSyncEnabled';
const SETTING_AUTO_SYNC_INTERVAL = 'rdnAutoSyncIntervalMs';

export interface ObservedRdnEndpoint {
  host: string;
  urlTemplate: string;
  responsePathHints: Record<string, string>;
}

export interface RefreshOptions {
  targetAccountIds?: string[];
  skipActiveLivePollForAccountId?: string;
}

export interface PortfolioSyncCallbacks {
  onBindingAutoDiscovered?: () => void;
  onToast?: (toast: {
    level: 'info' | 'success' | 'warning' | 'error';
    title: string;
    detail?: string;
  }) => void;
}

function clampIntervalMs(ms: number): number {
  if (!Number.isFinite(ms)) return DEFAULT_RDN_SYNC_INTERVAL_MS;
  return Math.min(
    MAX_RDN_SYNC_INTERVAL_MS,
    Math.max(MIN_RDN_SYNC_INTERVAL_MS, Math.round(ms)),
  );
}

export class PortfolioSync {
  private lastSnapshot: PortfolioSnapshotPayload = {
    balances: [],
    holdings: [],
    consolidated: [],
    openOrders: [],
    updatedAt: new Date().toISOString(),
  };

  private autoSyncEnabled = true;
  private autoSyncIntervalMs = DEFAULT_RDN_SYNC_INTERVAL_MS;
  private started = false;
  private syncTimer: ReturnType<typeof setInterval> | null = null;
  private readonly debouncedTriggers = new Map<
    string,
    ReturnType<typeof setTimeout>
  >();

  private activeRefreshPromise: Promise<PortfolioSnapshotPayload> | null = null;
  private queuedRefresh: { mode: TradingMode; options?: RefreshOptions } | null =
    null;

  private readonly liveBalances = new Map<string, AccountBalance>();
  private readonly observedRdnEndpointByAccount = new Map<
    string,
    ObservedRdnEndpoint
  >();
  private readonly accountSyncMeta = new Map<string, AccountRdnSyncStatus>();
  private readonly cachedLiveHoldings = new Map<string, AccountHolding[]>();
  private readonly cachedLiveOpenOrders = new Map<string, BrokerOrder[]>();
  private readonly manualDryRunOverrides = new Set<string>();
  private lastSyncAt: string | null = null;

  constructor(
    private readonly sessionManager: SessionManager,
    private readonly dryRunAdapter: DryRunStockbitAdapter,
    private readonly liveAdapter: LiveStockbitAdapter,
    private readonly marketFeed: MarketFeed,
    private readonly onSnapshot: (snapshot: PortfolioSnapshotPayload) => void,
    private readonly endpointsRepo: EndpointsRepo,
    private readonly dryRunRepo: DryRunRepo,
    private readonly settingsRepo: SettingsRepo,
    private readonly getTradingMode: () => TradingMode,
    private readonly callbacks: PortfolioSyncCallbacks = {},
  ) {
    this.autoSyncEnabled = Boolean(
      this.settingsRepo.get<boolean>(SETTING_AUTO_SYNC_ENABLED, true),
    );
    this.autoSyncIntervalMs = clampIntervalMs(
      this.settingsRepo.get<number>(
        SETTING_AUTO_SYNC_INTERVAL,
        DEFAULT_RDN_SYNC_INTERVAL_MS,
      ),
    );
  }

  getAutoSyncConfig(): { autoSyncEnabled: boolean; intervalMs: number } {
    return {
      autoSyncEnabled: this.autoSyncEnabled,
      intervalMs: this.autoSyncIntervalMs,
    };
  }

  setAutoSyncConfig(patch: {
    autoSyncEnabled?: boolean;
    intervalMs?: number;
  }): { autoSyncEnabled: boolean; intervalMs: number } {
    if (typeof patch.autoSyncEnabled === 'boolean') {
      this.autoSyncEnabled = patch.autoSyncEnabled;
      this.settingsRepo.set(SETTING_AUTO_SYNC_ENABLED, this.autoSyncEnabled);
    }

    if (typeof patch.intervalMs === 'number') {
      this.autoSyncIntervalMs = clampIntervalMs(patch.intervalMs);
      this.settingsRepo.set(
        SETTING_AUTO_SYNC_INTERVAL,
        this.autoSyncIntervalMs,
      );
    }

    if (this.started) {
      this.restartTimer();
    }

    this.emitCurrentSnapshotWithMeta();
    return this.getAutoSyncConfig();
  }

  start(): void {
    this.started = true;
    this.restartTimer();
  }

  stop(): void {
    this.started = false;
    if (this.syncTimer) {
      clearInterval(this.syncTimer);
      this.syncTimer = null;
    }
    for (const timer of this.debouncedTriggers.values()) {
      clearTimeout(timer);
    }
    this.debouncedTriggers.clear();
  }

  scheduleAccountSync(accountId: string, delayMs = 900): void {
    const existing = this.debouncedTriggers.get(accountId);
    if (existing) {
      clearTimeout(existing);
    }
    const timer = setTimeout(() => {
      this.debouncedTriggers.delete(accountId);
      const opts: RefreshOptions | undefined =
        accountId === '__all__' ? undefined : { targetAccountIds: [accountId] };
      void this.refreshAll(this.getTradingMode(), opts).catch(() => {
        // Never allow background sync errors to crash timers
      });
    }, delayMs);
    this.debouncedTriggers.set(accountId, timer);
  }

  getSnapshot(): PortfolioSnapshotPayload {
    return this.lastSnapshot;
  }

  shouldMirrorLiveRdnToDryRun(accountId: string): boolean {
    return (
      !this.manualDryRunOverrides.has(accountId) &&
      this.dryRunRepo.listPositions(accountId).length === 0 &&
      this.dryRunRepo.listOpenOrders(accountId).length === 0
    );
  }

  markDryRunManualOverride(accountId?: string): void {
    if (accountId) {
      this.manualDryRunOverrides.add(accountId);
      return;
    }
    for (const acc of this.sessionManager.listAccountsWithRuntime()) {
      this.manualDryRunOverrides.add(acc.id);
    }
  }

  applyLiveRdnToDryRun(accountIds?: string[]): void {
    const targets =
      accountIds ??
      this.sessionManager.listAccountsWithRuntime().map((a) => a.id);

    for (const id of targets) {
      this.manualDryRunOverrides.delete(id);
      const liveBal = this.liveBalances.get(id);
      if (liveBal) {
        this.dryRunRepo.syncLiveCash(
          id,
          liveBal.rdnCashIdr,
          liveBal.buyingPowerIdr,
        );
      }
    }
  }

  handlePassiveRdnRead(event: PassiveRdnReadEvent): void {
    const extracted = extractRdnFromPayload(event.responseBody, {
      host: event.host,
      path: event.path,
    });
    if (!extracted) return;

    const now = new Date().toISOString();
    const bal: AccountBalance = {
      accountId: event.accountId,
      rdnCashIdr: extracted.rdnCashIdr,
      buyingPowerIdr: extracted.buyingPowerIdr,
      portfolioValueIdr: extracted.portfolioValueIdr,
      totalEquityIdr: extracted.totalEquityIdr,
      updatedAt: now,
      source: 'CARINA_LIVE',
    };

    this.liveBalances.set(event.accountId, bal);

    const cleanPath = sanitizeAutoBindPath(event.path);
    this.observedRdnEndpointByAccount.set(event.accountId, {
      host: event.host,
      urlTemplate: cleanPath,
      responsePathHints: extracted.pathHints,
    });

    this.accountSyncMeta.set(event.accountId, {
      accountId: event.accountId,
      state: 'SYNCED',
      source: 'PASSIVE_CHROME',
      lastSyncedAt: now,
      lastError: null,
    });
    this.lastSyncAt = now;

    const existing = this.endpointsRepo.getByAction('carina.cash');
    const canAutoBind =
      (extracted.confidence === 'HIGH' || event.host.includes('carina')) &&
      (!existing || existing.notes.startsWith('Auto-discovered'));

    if (canAutoBind) {
      const changed =
        !existing ||
        existing.host !== event.host ||
        existing.urlTemplate !== cleanPath ||
        JSON.stringify(existing.responsePathHints) !==
          JSON.stringify(extracted.pathHints);

      if (changed) {
        this.endpointsRepo.upsert('carina.cash', {
          host: event.host,
          method: 'GET',
          urlTemplate: cleanPath,
          requiredHeaders: ['authorization'],
          bodyTemplate: null,
          responsePathHints: extracted.pathHints,
          sampleStatus: event.status,
          verifiedAt: now,
          notes: AUTO_DISCOVERED_NOTE,
        });
        this.callbacks.onBindingAutoDiscovered?.();

        if (!existing) {
          this.callbacks.onToast?.({
            level: 'success',
            title: 'RDN Endpoint Auto-Detected',
            detail: `Auto-bound carina.cash from ${event.accountLabel}. RDN will sync automatically across open accounts.`,
          });
          this.scheduleAccountSync('__all__', 400);
        }
      }
    }

    if (this.shouldMirrorLiveRdnToDryRun(event.accountId)) {
      this.dryRunRepo.syncLiveCash(
        event.accountId,
        bal.rdnCashIdr,
        bal.buyingPowerIdr,
      );
    }

    this.emitCurrentSnapshotWithMeta(event.accountId, bal);
    void this.refreshAll(this.getTradingMode(), {
      skipActiveLivePollForAccountId: event.accountId,
    }).catch(() => {
      // Passive RDN update already stored above
    });
  }

  async refreshAll(
    mode: TradingMode,
    options?: RefreshOptions,
  ): Promise<PortfolioSnapshotPayload> {
    if (this.activeRefreshPromise) {
      this.queuedRefresh = { mode, options };
      await this.activeRefreshPromise;
      if (this.queuedRefresh) {
        const next = this.queuedRefresh;
        this.queuedRefresh = null;
        return this.refreshAll(next.mode, next.options);
      }
      return this.lastSnapshot;
    }

    this.activeRefreshPromise = this.executeRefreshAll(mode, options).finally(
      () => {
        this.activeRefreshPromise = null;
      },
    );

    const result = await this.activeRefreshPromise;
    if (this.queuedRefresh) {
      const next = this.queuedRefresh;
      this.queuedRefresh = null;
      return this.refreshAll(next.mode, next.options);
    }
    return result;
  }

  private restartTimer(): void {
    if (this.syncTimer) {
      clearInterval(this.syncTimer);
      this.syncTimer = null;
    }
    if (!this.started || !this.autoSyncEnabled) {
      return;
    }
    this.syncTimer = setInterval(() => {
      if (!this.autoSyncEnabled || this.activeRefreshPromise) return;
      const hasOpenChrome = this.sessionManager
        .listAccountsWithRuntime()
        .some((a) => a.runtime.browserOpen);
      if (!hasOpenChrome) return;

      void this.refreshAll(this.getTradingMode()).catch(() => {
        // Keep background loop resilient
      });
    }, this.autoSyncIntervalMs);
  }

  private emitCurrentSnapshotWithMeta(
    updatedAccountId?: string,
    updatedLiveBalance?: AccountBalance,
  ): void {
    let balances = this.lastSnapshot.balances;
    if (updatedAccountId && updatedLiveBalance) {
      const mode = this.getTradingMode();
      const targetBal =
        mode === 'LIVE' || this.shouldMirrorLiveRdnToDryRun(updatedAccountId)
          ? {
              ...updatedLiveBalance,
              source:
                mode === 'LIVE'
                  ? ('CARINA_LIVE' as const)
                  : ('DRY_RUN_SIM' as const),
            }
          : null;

      if (targetBal) {
        const idx = balances.findIndex((b) => b.accountId === updatedAccountId);
        balances =
          idx >= 0
            ? balances.map((b, i) => (i === idx ? targetBal : b))
            : [...balances, targetBal];
      }
    }

    const next: PortfolioSnapshotPayload = {
      ...this.lastSnapshot,
      balances,
      liveBalances: Array.from(this.liveBalances.values()),
      rdnSync: this.buildRdnSyncSummary(),
      updatedAt: new Date().toISOString(),
    };
    this.lastSnapshot = next;
    this.onSnapshot(next);
  }

  private pruneRemovedAccounts(accounts: AccountWithRuntime[]): void {
    const validIds = new Set(accounts.map((a) => a.id));
    for (const id of this.liveBalances.keys()) {
      if (!validIds.has(id)) this.liveBalances.delete(id);
    }
    for (const id of this.observedRdnEndpointByAccount.keys()) {
      if (!validIds.has(id)) this.observedRdnEndpointByAccount.delete(id);
    }
    for (const id of this.accountSyncMeta.keys()) {
      if (!validIds.has(id)) this.accountSyncMeta.delete(id);
    }
    for (const id of this.cachedLiveHoldings.keys()) {
      if (!validIds.has(id)) this.cachedLiveHoldings.delete(id);
    }
    for (const id of this.cachedLiveOpenOrders.keys()) {
      if (!validIds.has(id)) this.cachedLiveOpenOrders.delete(id);
    }
    for (const id of this.manualDryRunOverrides) {
      if (!validIds.has(id)) this.manualDryRunOverrides.delete(id);
    }
  }

  private resolveAccountBalanceEndpoint(
    accountId: string,
    cashBinding: EndpointBinding | null,
  ): ObservedRdnEndpoint | null {
    const manualBinding =
      cashBinding && !cashBinding.notes.startsWith('Auto-discovered')
        ? {
            host: cashBinding.host,
            urlTemplate: cashBinding.urlTemplate,
            responsePathHints: cashBinding.responsePathHints,
          }
        : null;

    if (manualBinding) return manualBinding;

    const observed = this.observedRdnEndpointByAccount.get(accountId);
    if (observed) return observed;

    if (cashBinding) {
      return {
        host: cashBinding.host,
        urlTemplate: cashBinding.urlTemplate,
        responsePathHints: cashBinding.responsePathHints,
      };
    }

    return null;
  }

  private async syncLiveBalancesForAccounts(
    accounts: AccountWithRuntime[],
    options?: RefreshOptions,
  ): Promise<void> {
    const cashBinding = this.endpointsRepo.getByAction('carina.cash');
    const targetSet = options?.targetAccountIds
      ? new Set(options.targetAccountIds)
      : null;

    const pollTasks: Array<Promise<void>> = [];

    for (const acc of accounts) {
      const prevMeta = this.accountSyncMeta.get(acc.id);

      if (!acc.runtime.browserOpen) {
        this.accountSyncMeta.set(acc.id, {
          accountId: acc.id,
          state: 'CHROME_CLOSED',
          source: prevMeta?.source ?? null,
          lastSyncedAt: prevMeta?.lastSyncedAt ?? null,
          lastError: null,
        });
        continue;
      }

      const endpoint = this.resolveAccountBalanceEndpoint(acc.id, cashBinding);

      if (!endpoint) {
        const state =
          acc.runtime.authState === 'TRADING_READY'
            ? 'PENDING_ENDPOINT'
            : acc.runtime.authState === 'DATA_ONLY'
              ? 'PIN_LOCKED'
              : 'WAITING_LOGIN';
        this.accountSyncMeta.set(acc.id, {
          accountId: acc.id,
          state,
          source: prevMeta?.source ?? null,
          lastSyncedAt: prevMeta?.lastSyncedAt ?? null,
          lastError: null,
        });
        continue;
      }

      const requiresCarina = endpoint.host.toLowerCase().includes('carina');
      const authReady = requiresCarina
        ? acc.runtime.authState === 'TRADING_READY'
        : acc.runtime.authState === 'TRADING_READY' ||
          acc.runtime.authState === 'DATA_ONLY';

      if (!authReady) {
        const state =
          acc.runtime.authState === 'DATA_ONLY' ? 'PIN_LOCKED' : 'WAITING_LOGIN';
        this.accountSyncMeta.set(acc.id, {
          accountId: acc.id,
          state,
          source: prevMeta?.source ?? null,
          lastSyncedAt: prevMeta?.lastSyncedAt ?? null,
          lastError: null,
        });
        continue;
      }

      if (targetSet && !targetSet.has(acc.id)) {
        if (!prevMeta) {
          this.accountSyncMeta.set(acc.id, {
            accountId: acc.id,
            state: 'PENDING_ENDPOINT',
            source: null,
            lastSyncedAt: null,
            lastError: null,
          });
        }
        continue;
      }

      if (options?.skipActiveLivePollForAccountId === acc.id) {
        continue;
      }

      pollTasks.push(
        (async () => {
          try {
            const bal = await this.liveAdapter.getAccountBalance(acc, endpoint);
            this.liveBalances.set(acc.id, bal);
            this.accountSyncMeta.set(acc.id, {
              accountId: acc.id,
              state: 'SYNCED',
              source: 'ACTIVE_POLL',
              lastSyncedAt: bal.updatedAt,
              lastError: null,
            });
            this.lastSyncAt = bal.updatedAt;

            if (this.shouldMirrorLiveRdnToDryRun(acc.id)) {
              this.dryRunRepo.syncLiveCash(
                acc.id,
                bal.rdnCashIdr,
                bal.buyingPowerIdr,
              );
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            const state =
              err instanceof TradingPinLockedError ? 'PIN_LOCKED' : 'ERROR';
            this.accountSyncMeta.set(acc.id, {
              accountId: acc.id,
              state,
              source: prevMeta?.source ?? null,
              lastSyncedAt: prevMeta?.lastSyncedAt ?? null,
              lastError: msg,
            });
          }
        })(),
      );
    }

    if (pollTasks.length > 0) {
      await Promise.allSettled(pollTasks);
    }
  }

  private buildRdnSyncSummary(): RdnSyncSummary {
    const accounts = this.sessionManager.listAccountsWithRuntime();
    const cashBinding = this.endpointsRepo.getByAction('carina.cash');
    const accountsMap: Record<string, AccountRdnSyncStatus> = {};
    let syncedCount = 0;

    for (const acc of accounts) {
      const existingMeta = this.accountSyncMeta.get(acc.id);
      const status: AccountRdnSyncStatus = existingMeta ?? {
        accountId: acc.id,
        state: acc.runtime.browserOpen ? 'WAITING_LOGIN' : 'CHROME_CLOSED',
        source: null,
        lastSyncedAt: null,
        lastError: null,
      };
      accountsMap[acc.id] = status;
      if (status.state === 'SYNCED') {
        syncedCount += 1;
      }
    }

    return {
      autoSyncEnabled: this.autoSyncEnabled,
      intervalMs: this.autoSyncIntervalMs,
      boundCashEndpoint: Boolean(cashBinding),
      cashEndpointAutoDiscovered: Boolean(
        cashBinding?.notes.startsWith('Auto-discovered'),
      ),
      syncedCount,
      lastSyncAt: this.lastSyncAt,
      accounts: accountsMap,
    };
  }

  private async executeRefreshAll(
    mode: TradingMode,
    options?: RefreshOptions,
  ): Promise<PortfolioSnapshotPayload> {
    const accounts = this.sessionManager.listAccountsWithRuntime();
    this.pruneRemovedAccounts(accounts);

    await this.syncLiveBalancesForAccounts(accounts, options);

    const balances: AccountBalance[] = [];
    const holdings: AccountHolding[] = [];
    const openOrders: BrokerOrder[] = [];

    if (mode === 'DRY_RUN') {
      for (const acc of accounts) {
        const [bal, hlds, ords] = await Promise.all([
          this.dryRunAdapter.getAccountBalance(acc),
          this.dryRunAdapter.getAccountHoldings(acc),
          this.dryRunAdapter.getOpenOrders(acc),
        ]);
        balances.push(bal);
        holdings.push(...hlds);
        openOrders.push(...ords);
      }
    } else {
      const existingBalances = new Map(
        this.lastSnapshot.balances.map((b) => [b.accountId, b]),
      );

      for (const acc of accounts) {
        const liveBal =
          this.liveBalances.get(acc.id) ?? existingBalances.get(acc.id);
        if (liveBal) {
          balances.push({ ...liveBal });
        }

        if (acc.runtime.authState !== 'TRADING_READY') {
          continue;
        }

        const [hRes, oRes] = await Promise.allSettled([
          this.liveAdapter.getAccountHoldings(acc),
          this.liveAdapter.getOpenOrders(acc),
        ]);

        if (hRes.status === 'fulfilled') {
          this.cachedLiveHoldings.set(acc.id, hRes.value);
          holdings.push(...hRes.value);
        } else {
          const cachedH = this.cachedLiveHoldings.get(acc.id);
          if (cachedH) holdings.push(...cachedH);
        }

        if (oRes.status === 'fulfilled') {
          this.cachedLiveOpenOrders.set(acc.id, oRes.value);
          openOrders.push(...oRes.value);
        } else {
          const cachedO = this.cachedLiveOpenOrders.get(acc.id);
          if (cachedO) openOrders.push(...cachedO);
        }
      }
    }

    // Annotate holdings with freshest MarketFeed prices if available
    const uniqueSymbols = Array.from(new Set(holdings.map((h) => h.symbol)));
    const priceBySymbol = new Map<string, number>();
    for (const sym of uniqueSymbols) {
      const cached = this.marketFeed.getCached(sym);
      if (cached) {
        priceBySymbol.set(sym, cached.quote.lastPrice);
      } else {
        const fresh = await this.marketFeed.getMarketForSymbol(sym);
        priceBySymbol.set(sym, fresh.quote.lastPrice);
      }
    }

    const enrichedHoldings = holdings.map((h) => {
      const lastPrice = priceBySymbol.get(h.symbol) ?? h.lastPrice;
      const marketValueIdr = h.totalLots * SHARES_PER_LOT * lastPrice;
      const costIdr = h.totalLots * SHARES_PER_LOT * h.avgPrice;
      const unrealizedPnlIdr = Math.round(marketValueIdr - costIdr);
      const unrealizedPnlPct =
        costIdr > 0 ? (unrealizedPnlIdr / costIdr) * 100 : 0;
      return {
        ...h,
        lastPrice,
        marketValueIdr,
        unrealizedPnlIdr,
        unrealizedPnlPct,
      };
    });

    if (mode === 'LIVE') {
      const marketValueByAccount = new Map<string, number>();
      for (const h of enrichedHoldings) {
        marketValueByAccount.set(
          h.accountId,
          (marketValueByAccount.get(h.accountId) ?? 0) + h.marketValueIdr,
        );
      }
      for (const bal of balances) {
        if (bal.portfolioValueIdr === 0) {
          const mv = marketValueByAccount.get(bal.accountId) ?? 0;
          if (mv > 0) {
            bal.portfolioValueIdr = mv;
            bal.totalEquityIdr = bal.rdnCashIdr + mv;
          }
        }
      }
    }

    const bySymbol = new Map<string, AccountHolding[]>();
    for (const h of enrichedHoldings) {
      const list = bySymbol.get(h.symbol) ?? [];
      list.push(h);
      bySymbol.set(h.symbol, list);
    }

    const consolidated: ConsolidatedPositionRow[] = Array.from(
      bySymbol.entries(),
    )
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([symbol, legs]) => {
        let totalLots = 0;
        let totalAvailableLots = 0;
        let totalCostIdr = 0;
        let totalMarketValueIdr = 0;
        const lastPrice = legs[0]?.lastPrice ?? 0;

        for (const leg of legs) {
          totalLots += leg.totalLots;
          totalAvailableLots += leg.availableLots;
          totalCostIdr += leg.totalLots * SHARES_PER_LOT * leg.avgPrice;
          totalMarketValueIdr += leg.marketValueIdr;
        }

        const weightedAvgPrice =
          totalLots > 0
            ? Math.round((totalCostIdr / (totalLots * SHARES_PER_LOT)) * 100) /
              100
            : 0;
        const totalUnrealizedPnlIdr = Math.round(
          totalMarketValueIdr - totalCostIdr,
        );
        const totalUnrealizedPnlPct =
          totalCostIdr > 0 ? (totalUnrealizedPnlIdr / totalCostIdr) * 100 : 0;

        return {
          symbol,
          totalLots,
          totalAvailableLots,
          weightedAvgPrice,
          lastPrice,
          totalMarketValueIdr,
          totalUnrealizedPnlIdr,
          totalUnrealizedPnlPct,
          legs,
        };
      });

    const payload: PortfolioSnapshotPayload = {
      balances,
      holdings: enrichedHoldings,
      consolidated,
      openOrders,
      updatedAt: new Date().toISOString(),
      liveBalances: Array.from(this.liveBalances.values()),
      rdnSync: this.buildRdnSyncSummary(),
    };

    this.lastSnapshot = payload;
    this.onSnapshot(payload);
    return payload;
  }
}
