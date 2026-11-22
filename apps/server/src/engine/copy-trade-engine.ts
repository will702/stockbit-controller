import crypto from 'node:crypto';
import {
  computeAccountOrderSize,
  getIdxMarketSession,
  snapToIdxTick,
  type AccountSizingSnapshot,
  type CopyTradeAuditEntry,
  type CopyTradeMode,
  type CopyTradeProposal,
  type CopyTradeProposalLeg,
  type CopyTradeRuleRecord,
  type EndpointAction,
  type MasterOrderEvent,
  type MasterOrderEventType,
  type SimulateMasterEventInput,
} from '@stockbit-controller/shared';
import type { AccountsRepo } from '../db/repos/accounts-repo.js';
import type { CopyTradeRepo } from '../db/repos/copy-trade-repo.js';
import type { EndpointsRepo } from '../db/repos/endpoints-repo.js';
import type { OrdersRepo } from '../db/repos/orders-repo.js';
import type { CarinaWriteConfirmedEvent } from '../browser/network-observer.js';
import type { SessionManager } from '../browser/session-manager.js';
import type {
  DryRunStockbitAdapter,
  LiveStockbitAdapter,
} from '../stockbit/adapter.js';
import type { PortfolioSync } from '../stockbit/portfolio-sync.js';
import type { RiskGuard } from './risk-guard.js';
import type { TpSlEngine } from './tpsl-engine.js';

const DEFAULT_PROPOSAL_TTL_MS = 15_000;
const DEDUP_WINDOW_MS = 10_000;
const MAX_PROPOSALS_IN_MEMORY = 40;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function asObj(val: unknown): Record<string, unknown> | null {
  return val && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function pickStr(obj: Record<string, unknown> | null, keys: string[]): string | null {
  if (!obj) return null;
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return null;
}

function pickNum(obj: Record<string, unknown> | null, keys: string[]): number | null {
  if (!obj) return null;
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v;
    if (typeof v === 'string') {
      const n = Number(v.replace(/,/g, '').trim());
      if (Number.isFinite(n) && n > 0) return n;
    }
  }
  return null;
}

export class CopyTradeEngine {
  private readonly proposals = new Map<string, CopyTradeProposal>();
  private readonly proposalTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly recentMasterOrderKeys = new Map<string, number>();

  constructor(
    private readonly accountsRepo: AccountsRepo,
    private readonly copyTradeRepo: CopyTradeRepo,
    private readonly endpointsRepo: EndpointsRepo,
    private readonly ordersRepo: OrdersRepo,
    private readonly sessionManager: SessionManager,
    private readonly dryRunAdapter: DryRunStockbitAdapter,
    private readonly liveAdapter: LiveStockbitAdapter,
    private readonly portfolioSync: PortfolioSync,
    private readonly riskGuard: RiskGuard,
    private readonly tpslEngine: TpSlEngine,
    private readonly callbacks: {
      onProposalsUpdated: (proposals: CopyTradeProposal[]) => void;
      onAuditUpdated: (audit: CopyTradeAuditEntry[]) => void;
      onHistoryUpdated: () => void;
      onSystemUpdated: () => void;
      onToast: (toast: {
        level: 'info' | 'success' | 'warning' | 'error';
        title: string;
        detail?: string;
      }) => void;
    },
  ) {}

  shutdown(): void {
    for (const timer of this.proposalTimers.values()) {
      clearTimeout(timer);
    }
    this.proposalTimers.clear();
  }

  listRules(): CopyTradeRuleRecord[] {
    return this.copyTradeRepo.listRules();
  }

  listProposals(): CopyTradeProposal[] {
    return Array.from(this.proposals.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  }

  getPendingProposalsCount(): number {
    let count = 0;
    for (const p of this.proposals.values()) {
      if (p.status === 'PENDING') count += 1;
    }
    return count;
  }

  listAuditLog(limit = 50): CopyTradeAuditEntry[] {
    return this.copyTradeRepo.listAuditLog(limit);
  }

  handleCarinaWriteConfirmed(raw: CarinaWriteConfirmedEvent): void {
    // Echo-loop prevention #1: ignore any controller-originated requests
    if (raw.isControllerOrigin) return;

    const account = this.accountsRepo.getById(raw.accountId);
    if (!account || !account.isMaster) return;

    const parsed = this.parseMasterCarinaWrite(account.id, account.label, raw);
    if (!parsed) return;

    void this.handleMasterOrderEvent(parsed);
  }

  private parseMasterCarinaWrite(
    accountId: string,
    accountLabel: string,
    raw: CarinaWriteConfirmedEvent,
  ): MasterOrderEvent | null {
    const reqObj = asObj(raw.requestBody);
    const resObj = asObj(raw.responseBody);
    const resData = asObj(resObj?.data) ?? resObj;
    const p = raw.path.toLowerCase();
    const m = raw.method.toUpperCase();

    const buyBinding = this.endpointsRepo.getByAction('carina.place_buy');
    const sellBinding = this.endpointsRepo.getByAction('carina.place_sell');
    const cancelBinding = this.endpointsRepo.getByAction('carina.cancel_order');
    const autoBinding = this.endpointsRepo.getByAction('carina.create_auto_order');

    const matchesBinding = (b: { urlTemplate: string; method: string } | null) => {
      if (!b) return false;
      const prefix = b.urlTemplate.split('{')[0]?.toLowerCase() ?? '';
      return m === b.method && prefix.length > 2 && p.includes(prefix);
    };

    let eventType: MasterOrderEventType | null = null;
    if (matchesBinding(cancelBinding) || ((m === 'DELETE' || m === 'POST') && p.includes('cancel'))) {
      eventType = 'CANCEL';
    } else if (matchesBinding(autoBinding) || (m === 'POST' && p.includes('auto'))) {
      eventType = 'AUTO_ORDER';
    } else if (matchesBinding(sellBinding) || (m === 'POST' && p.includes('sell'))) {
      eventType = 'SELL';
    } else if (matchesBinding(buyBinding) || (m === 'POST' && (p.includes('buy') || p.includes('order')))) {
      const sideStr = (
        pickStr(reqObj, ['side', 'action', 'order_type', 'type']) ?? 'BUY'
      ).toUpperCase();
      eventType = sideStr.includes('SELL') ? 'SELL' : 'BUY';
    }

    if (!eventType) return null;

    const masterOrderId =
      pickStr(resData, ['order_id', 'orderId', 'auto_order_id', 'id']) ??
      pickStr(reqObj, ['order_id', 'orderId', 'id']) ??
      undefined;

    let symbol =
      pickStr(reqObj, ['symbol', 'stock_code', 'ticker', 'code']) ??
      pickStr(resData, ['symbol', 'stock_code', 'ticker']);

    if (!symbol && eventType === 'CANCEL' && masterOrderId) {
      const openMatch = this.portfolioSync
        .getSnapshot()
        .openOrders.find(
          (o) => o.accountId === accountId && o.orderId === masterOrderId,
        );
      symbol = openMatch?.symbol ?? null;
    }

    if (!symbol) return null;
    symbol = symbol.toUpperCase();

    const sideStr = (
      pickStr(reqObj, ['side', 'action', 'order_type']) ??
      (eventType === 'SELL' ? 'SELL' : 'BUY')
    ).toUpperCase();
    const side: 'BUY' | 'SELL' = sideStr.includes('SELL') ? 'SELL' : 'BUY';

    const price =
      pickNum(reqObj, ['price', 'order_price', 'limit_price']) ??
      pickNum(resData, ['price', 'order_price']) ??
      0;
    const lots =
      pickNum(reqObj, ['lots', 'lot', 'qty_lot']) ??
      (() => {
        const shares = pickNum(reqObj, ['qty', 'quantity', 'volume']);
        return shares && shares >= 100 ? Math.floor(shares / 100) : shares;
      })() ??
      0;

    if (eventType !== 'CANCEL' && (price <= 0 || lots < 1)) {
      return null;
    }

    const triggerPrice =
      pickNum(reqObj, ['trigger_price', 'triggerPrice', 'condition_price']) ??
      undefined;
    const condStr = (
      pickStr(reqObj, ['trigger_condition', 'triggerCondition', 'condition', 'operator']) ??
      ''
    ).toUpperCase();
    const triggerCondition: 'GTE' | 'LTE' | undefined =
      eventType === 'AUTO_ORDER'
        ? condStr.includes('LT') || condStr.includes('<=')
          ? 'LTE'
          : 'GTE'
        : undefined;

    return {
      id: `mev-${crypto.randomUUID().slice(0, 8)}`,
      masterAccountId: accountId,
      masterAccountLabel: accountLabel,
      eventType,
      symbol,
      side,
      price,
      lots,
      triggerCondition,
      triggerPrice,
      masterOrderId,
      isControllerOrigin: raw.isControllerOrigin,
      source: 'CHROME_CDP',
      timestamp: new Date().toISOString(),
    };
  }

  async handleMasterOrderEvent(
    event: MasterOrderEvent,
    options?: {
      proposalTtlMs?: number;
      masterBaseline?: { buyingPowerIdr?: number; heldLots?: number };
    },
  ): Promise<{
    proposal: CopyTradeProposal | null;
    autoExecuted: CopyTradeAuditEntry | null;
  }> {
    // Echo-loop prevention #2: refuse any controller-origin event
    if (event.isControllerOrigin) {
      return { proposal: null, autoExecuted: null };
    }

    // Dedup guard on masterOrderId
    const nowMs = Date.now();
    for (const [k, exp] of this.recentMasterOrderKeys) {
      if (exp <= nowMs) this.recentMasterOrderKeys.delete(k);
    }
    if (event.masterOrderId) {
      const dedupKey = `${event.masterAccountId}::${event.eventType}::${event.masterOrderId}`;
      if (this.recentMasterOrderKeys.has(dedupKey)) {
        return { proposal: null, autoExecuted: null };
      }
      this.recentMasterOrderKeys.set(dedupKey, nowMs + DEDUP_WINDOW_MS);
    }

    if (this.riskGuard.isEmergencyHalted()) {
      this.callbacks.onToast({
        level: 'warning',
        title: `Copy-Trade Blocked (${event.symbol})`,
        detail: 'Emergency Kill Switch is active.',
      });
      return { proposal: null, autoExecuted: null };
    }

    const enabledRules = this.copyTradeRepo.listEnabledForMaster(
      event.masterAccountId,
    );
    const matchingRules = enabledRules.filter((rule) => {
      if (event.eventType === 'BUY' && !rule.mirrorBuys) return false;
      if (event.eventType === 'SELL' && !rule.mirrorSells) return false;
      if (event.eventType === 'CANCEL' && !rule.mirrorCancels) return false;
      if (event.eventType === 'AUTO_ORDER' && !rule.mirrorAutoOrders) return false;
      if (
        rule.symbolAllowlist.length > 0 &&
        !rule.symbolAllowlist.includes(event.symbol)
      ) {
        return false;
      }
      if (rule.symbolBlocklist.includes(event.symbol)) {
        return false;
      }
      return true;
    });

    if (matchingRules.length === 0) {
      return { proposal: null, autoExecuted: null };
    }

    const mode = this.riskGuard.getTradingMode();
    const portfolio = await this.portfolioSync.refreshAll(mode);
    const allAccounts = this.sessionManager.listAccountsWithRuntime();
    const accountMap = new Map(allAccounts.map((a) => [a.id, a]));
    const balanceMap = new Map(portfolio.balances.map((b) => [b.accountId, b]));
    const holdingMap = new Map(
      portfolio.holdings
        .filter((h) => h.symbol === event.symbol)
        .map((h) => [h.accountId, h]),
    );

    const masterBp =
      options?.masterBaseline?.buyingPowerIdr ??
      balanceMap.get(event.masterAccountId)?.buyingPowerIdr ??
      0;
    const masterLots =
      options?.masterBaseline?.heldLots ??
      holdingMap.get(event.masterAccountId)?.availableLots ??
      0;

    const idxSession = getIdxMarketSession();
    const legs: CopyTradeProposalLeg[] = [];

    for (const rule of matchingRules) {
      const follower = accountMap.get(rule.followerAccountId);
      if (!follower) continue;

      const followerBal = balanceMap.get(follower.id);
      const followerHold = holdingMap.get(follower.id);

      if (event.eventType === 'CANCEL') {
        const followerOpen = portfolio.openOrders.filter(
          (o) => o.accountId === follower.id && o.symbol === event.symbol,
        );
        const totalOpenLots = followerOpen.reduce((s, o) => s + o.lots, 0);

        let eligible = followerOpen.length > 0;
        let skipReason: string | undefined = eligible
          ? undefined
          : `No open ${event.symbol} orders on ${follower.label}.`;

        if (eligible && mode === 'LIVE') {
          if (follower.runtime.authState !== 'TRADING_READY') {
            eligible = false;
            skipReason = `${follower.label} is not TRADING_READY.`;
          } else {
            const epCheck = this.riskGuard.checkLiveEndpointReady(
              'carina.cancel_order',
            );
            if (!epCheck.ok) {
              eligible = false;
              skipReason = epCheck.reason;
            }
          }
        }

        legs.push({
          followerAccountId: follower.id,
          followerAccountLabel: follower.label,
          ruleId: rule.id,
          mode: rule.mode,
          eligible,
          lots: totalOpenLots,
          price: event.price,
          estimatedNetIdr: 0,
          skipReason,
        });
        continue;
      }

      // Compute follower lots for BUY / SELL / AUTO_ORDER
      const followerBp = followerBal?.buyingPowerIdr ?? 0;
      const followerLots = followerHold?.availableLots ?? 0;

      let targetLots = 0;
      switch (rule.sizingStrategy) {
        case 'SAME_LOTS':
          targetLots = event.lots;
          break;
        case 'MULTIPLIER':
          targetLots = Math.floor(event.lots * rule.ratio);
          break;
        case 'PROPORTIONAL_RDN_RATIO':
          if (event.side === 'BUY') {
            targetLots =
              masterBp > 0
                ? Math.floor(event.lots * (followerBp / masterBp) * rule.ratio)
                : Math.floor(event.lots * rule.ratio);
          } else {
            targetLots =
              masterLots > 0
                ? Math.floor(
                    event.lots * (followerLots / masterLots) * rule.ratio,
                  )
                : Math.floor(event.lots * rule.ratio);
          }
          break;
        case 'PERCENT_HOLDINGS':
          if (event.side === 'SELL') {
            targetLots =
              masterLots > 0
                ? Math.floor(
                    followerLots * Math.min(1, (event.lots / masterLots) * rule.ratio),
                  )
                : Math.floor(followerLots * Math.min(1, rule.ratio));
          } else {
            targetLots = Math.floor(event.lots * rule.ratio);
          }
          break;
      }

      const safePrice = snapToIdxTick(event.price, 'nearest');
      const snapshot: AccountSizingSnapshot = {
        id: follower.id,
        label: follower.label,
        buyingPowerIdr: followerBp,
        availableLots: followerLots,
        defaultMultiplier: follower.defaultMultiplier,
        buyFeeBps: follower.buyFeeBps,
        sellFeeBps: follower.sellFeeBps,
        maxOrderIdr: follower.maxOrderIdr,
        isTradingReady:
          mode === 'DRY_RUN' ? true : follower.runtime.authState === 'TRADING_READY',
      };

      const sized = computeAccountOrderSize(
        snapshot,
        event.side,
        safePrice,
        { kind: 'FIXED_LOTS', lots: Math.max(0, targetLots) },
      );

      let eligible = sized.eligible;
      let skipReason = sized.warnings[0] ?? sized.skipReason;

      if (eligible) {
        const action: EndpointAction =
          event.eventType === 'AUTO_ORDER'
            ? 'carina.create_auto_order'
            : event.side === 'BUY'
              ? 'carina.place_buy'
              : 'carina.place_sell';
        const dailyUsed = this.ordersRepo.getDailyOrderCountForAccount(
          follower.id,
          idxSession.wibDate,
        );
        const riskCheck = this.riskGuard.validateLeg({
          account: follower,
          price: safePrice,
          lots: sized.lots,
          grossIdr: sized.grossIdr,
          action,
          dailyOrdersUsed: dailyUsed,
          isFca: false,
          mode,
        });
        if (!riskCheck.ok) {
          eligible = false;
          skipReason = riskCheck.reason;
        }
      }

      legs.push({
        followerAccountId: follower.id,
        followerAccountLabel: follower.label,
        ruleId: rule.id,
        mode: rule.mode,
        eligible,
        lots: sized.lots,
        price: safePrice,
        estimatedNetIdr: sized.netIdr,
        skipReason: eligible ? undefined : skipReason,
      });
    }

    const autoLegs = legs.filter((l) => l.mode === 'AUTO_MIRROR');
    const confirmLegs = legs.filter((l) => l.mode === 'CONFIRM_QUEUE');

    let autoExecuted: CopyTradeAuditEntry | null = null;
    if (autoLegs.length > 0) {
      const autoPropId = `prop-auto-${crypto.randomUUID().slice(0, 8)}`;
      autoExecuted = await this.executeLegs(
        autoPropId,
        event,
        autoLegs,
        'AUTO_MIRROR',
      );
    }

    let proposal: CopyTradeProposal | null = null;
    if (confirmLegs.length > 0) {
      const ttlMs = options?.proposalTtlMs ?? DEFAULT_PROPOSAL_TTL_MS;
      const now = new Date();
      proposal = {
        id: `prop-${crypto.randomUUID().slice(0, 8)}`,
        masterEvent: event,
        legs: confirmLegs,
        status: 'PENDING',
        createdAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + ttlMs).toISOString(),
      };
      this.storeProposal(proposal, ttlMs);
      this.callbacks.onProposalsUpdated(this.listProposals());
      this.callbacks.onSystemUpdated();
      this.callbacks.onToast({
        level: 'info',
        title: `Mirror Proposal: Master ${event.eventType} ${event.symbol}`,
        detail: `${confirmLegs.filter((l) => l.eligible).length} eligible follower(s) awaiting confirmation.`,
      });
    }

    return { proposal, autoExecuted };
  }

  private storeProposal(proposal: CopyTradeProposal, ttlMs: number): void {
    this.proposals.set(proposal.id, proposal);
    const timer = setTimeout(() => {
      const current = this.proposals.get(proposal.id);
      if (current && current.status === 'PENDING') {
        current.status = 'EXPIRED';
        this.proposalTimers.delete(proposal.id);
        this.callbacks.onProposalsUpdated(this.listProposals());
        this.callbacks.onSystemUpdated();
      }
    }, ttlMs);
    this.proposalTimers.set(proposal.id, timer);

    if (this.proposals.size > MAX_PROPOSALS_IN_MEMORY) {
      const sorted = this.listProposals();
      for (let i = MAX_PROPOSALS_IN_MEMORY; i < sorted.length; i++) {
        const old = sorted[i];
        if (old && old.status !== 'PENDING') {
          this.proposals.delete(old.id);
        }
      }
    }
  }

  async approveProposal(proposalId: string): Promise<{
    proposal: CopyTradeProposal;
    auditEntry: CopyTradeAuditEntry;
  }> {
    if (this.riskGuard.isEmergencyHalted()) {
      throw new Error('Cannot approve mirror proposal while Kill Switch is active.');
    }

    const proposal = this.proposals.get(proposalId);
    if (!proposal) {
      throw new Error(`Proposal ${proposalId} not found.`);
    }
    if (proposal.status !== 'PENDING') {
      throw new Error(`Proposal ${proposalId} is already ${proposal.status}.`);
    }

    const existingTimer = this.proposalTimers.get(proposalId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      this.proposalTimers.delete(proposalId);
    }

    if (Date.now() > new Date(proposal.expiresAt).getTime()) {
      proposal.status = 'EXPIRED';
      this.callbacks.onProposalsUpdated(this.listProposals());
      this.callbacks.onSystemUpdated();
      throw new Error(`Proposal ${proposalId} has expired.`);
    }

    // Lock status atomically BEFORE async execution
    proposal.status = 'APPROVED';
    this.callbacks.onProposalsUpdated(this.listProposals());
    this.callbacks.onSystemUpdated();

    const auditEntry = await this.executeLegs(
      proposal.id,
      proposal.masterEvent,
      proposal.legs,
      'CONFIRM_QUEUE',
    );
    return { proposal, auditEntry };
  }

  rejectProposal(proposalId: string): CopyTradeProposal {
    const proposal = this.proposals.get(proposalId);
    if (!proposal) {
      throw new Error(`Proposal ${proposalId} not found.`);
    }
    const timer = this.proposalTimers.get(proposalId);
    if (timer) {
      clearTimeout(timer);
      this.proposalTimers.delete(proposalId);
    }
    if (proposal.status === 'PENDING') {
      proposal.status = 'REJECTED';
      this.callbacks.onProposalsUpdated(this.listProposals());
      this.callbacks.onSystemUpdated();
    }
    return proposal;
  }

  private async executeLegs(
    proposalId: string,
    event: MasterOrderEvent,
    legs: CopyTradeProposalLeg[],
    modeName: CopyTradeMode,
  ): Promise<CopyTradeAuditEntry> {
    const tradingMode = this.riskGuard.getTradingMode();
    const isDryRun = tradingMode === 'DRY_RUN';
    const adapter = isDryRun ? this.dryRunAdapter : this.liveAdapter;

    const results: CopyTradeAuditEntry['results'] = [];

    for (let i = 0; i < legs.length; i++) {
      const leg = legs[i]!;
      if (!leg.eligible) {
        results.push({
          followerAccountId: leg.followerAccountId,
          followerAccountLabel: leg.followerAccountLabel,
          lots: 0,
          status: 'SKIPPED',
          error: leg.skipReason ?? 'Ineligible',
        });
        continue;
      }

      if (this.riskGuard.isEmergencyHalted()) {
        results.push({
          followerAccountId: leg.followerAccountId,
          followerAccountLabel: leg.followerAccountLabel,
          lots: leg.lots,
          status: 'FAILED',
          error: 'Halted by Kill Switch',
        });
        continue;
      }

      const account = this.accountsRepo.getById(leg.followerAccountId);
      if (!account) {
        results.push({
          followerAccountId: leg.followerAccountId,
          followerAccountLabel: leg.followerAccountLabel,
          lots: leg.lots,
          status: 'FAILED',
          error: 'Account deleted',
        });
        continue;
      }

      try {
        if (event.eventType === 'CANCEL') {
          const openOrders = (await adapter.getOpenOrders(account)).filter(
            (o) => o.symbol === event.symbol,
          );
          for (const ord of openOrders) {
            await adapter.cancelOrder(account, {
              orderId: ord.orderId,
              symbol: ord.symbol,
            });
          }
          results.push({
            followerAccountId: leg.followerAccountId,
            followerAccountLabel: leg.followerAccountLabel,
            lots: leg.lots,
            status: 'CANCELLED',
          });
        } else if (event.eventType === 'AUTO_ORDER') {
          if (event.side === 'SELL') {
            const bulkRes = await this.tpslEngine.createBulkRules({
              symbol: event.symbol,
              accountIds: [account.id],
              mode: 'NATIVE_AUTO_ORDER',
              priceInputMode: 'ABSOLUTE_PRICE',
              tpPrice:
                event.triggerCondition === 'GTE'
                  ? event.triggerPrice ?? leg.price
                  : null,
              slPrice:
                event.triggerCondition === 'LTE'
                  ? event.triggerPrice ?? leg.price
                  : null,
              sellPercent: 100,
              orderSlippageTicks: 1,
              isFca: false,
            });
            if (bulkRes.created.length > 0) {
              results.push({
                followerAccountId: leg.followerAccountId,
                followerAccountLabel: leg.followerAccountLabel,
                lots: leg.lots,
                status: 'AUTO_ORDER_ARMED',
                brokerOrderId:
                  bulkRes.created[0]?.nativeTpOrderId ??
                  bulkRes.created[0]?.nativeSlOrderId ??
                  bulkRes.created[0]?.id,
              });
            } else {
              results.push({
                followerAccountId: leg.followerAccountId,
                followerAccountLabel: leg.followerAccountLabel,
                lots: leg.lots,
                status: 'SKIPPED',
                error: bulkRes.skipped[0]?.reason ?? 'Skipped auto-order',
              });
            }
          } else {
            const ao = await adapter.createAutoOrder(account, {
              symbol: event.symbol,
              side: 'BUY',
              triggerCondition: event.triggerCondition ?? 'GTE',
              triggerPrice: event.triggerPrice ?? leg.price,
              orderPrice: leg.price,
              lots: leg.lots,
            });
            results.push({
              followerAccountId: leg.followerAccountId,
              followerAccountLabel: leg.followerAccountLabel,
              lots: leg.lots,
              status: 'AUTO_ORDER_ARMED',
              brokerOrderId: ao.autoOrderId,
            });
          }
        } else {
          const outcome = await adapter.placeOrder(account, {
            symbol: event.symbol,
            side: event.side,
            price: leg.price,
            lots: leg.lots,
          });
          const now = new Date().toISOString();
          this.ordersRepo.createBatch(
            {
              id: `batch-${crypto.randomUUID().slice(0, 8)}`,
              idempotencyKey: `copy-${proposalId}-${account.id}-${Date.now()}`,
              symbol: event.symbol,
              side: event.side,
              price: leg.price,
              dryRun: isDryRun,
              intentJson: JSON.stringify({
                source: 'COPY_TRADE',
                proposalId,
                masterEventId: event.id,
              }),
              createdAt: now,
            },
            [
              {
                id: `leg-${crypto.randomUUID().slice(0, 8)}`,
                accountId: account.id,
                lots: leg.lots,
                price: leg.price,
                status: outcome.status,
                brokerOrderId: outcome.brokerOrderId,
                errorMessage: null,
                latencyMs: outcome.latencyMs,
                createdAt: now,
              },
            ],
          );
          results.push({
            followerAccountId: leg.followerAccountId,
            followerAccountLabel: leg.followerAccountLabel,
            lots: leg.lots,
            status: outcome.status,
            brokerOrderId: outcome.brokerOrderId,
          });
        }
      } catch (err) {
        results.push({
          followerAccountId: leg.followerAccountId,
          followerAccountLabel: leg.followerAccountLabel,
          lots: leg.lots,
          status: 'FAILED',
          error: err instanceof Error ? err.message : String(err),
        });
      }

      if (i < legs.length - 1) {
        const jitter = isDryRun
          ? 10 + Math.floor(Math.random() * 15)
          : 50 + Math.floor(Math.random() * 100);
        await sleep(jitter);
      }
    }

    const entry: CopyTradeAuditEntry = {
      id: `ctlog-${crypto.randomUUID().slice(0, 8)}`,
      proposalId,
      masterEvent: event,
      mode: modeName,
      results,
      createdAt: new Date().toISOString(),
    };
    this.copyTradeRepo.recordAudit(entry);

    await this.portfolioSync.refreshAll(tradingMode);
    this.callbacks.onHistoryUpdated();
    this.callbacks.onAuditUpdated(this.copyTradeRepo.listAuditLog(50));
    this.callbacks.onSystemUpdated();

    const okCount = results.filter(
      (r) =>
        r.status === 'MATCHED' ||
        r.status === 'OPEN' ||
        r.status === 'CANCELLED' ||
        r.status === 'AUTO_ORDER_ARMED',
    ).length;
    const failCount = results.filter((r) => r.status === 'FAILED').length;

    this.callbacks.onToast({
      level: failCount > 0 ? 'warning' : 'success',
      title: `Copy-Trade ${event.eventType} ${event.symbol}: ${okCount} mirrored${failCount > 0 ? `, ${failCount} failed` : ''}`,
    });

    return entry;
  }

  async simulateMasterEvent(input: SimulateMasterEventInput): Promise<{
    masterEvent: MasterOrderEvent;
    proposal: CopyTradeProposal | null;
    autoExecuted: CopyTradeAuditEntry | null;
  }> {
    if (this.riskGuard.getTradingMode() !== 'DRY_RUN') {
      throw new Error(
        'Master simulation is only permitted in DRY_RUN mode.',
      );
    }

    const master = this.accountsRepo.list().find((a) => a.isMaster);
    if (!master) {
      throw new Error(
        'No Master account configured. Mark one account as Master in Accounts & Profiles.',
      );
    }

    const prePortfolio = await this.portfolioSync.refreshAll('DRY_RUN');
    const masterBal = prePortfolio.balances.find((b) => b.accountId === master.id);
    const masterHold = prePortfolio.holdings.find(
      (h) => h.accountId === master.id && h.symbol === input.symbol,
    );
    const masterBaseline = {
      buyingPowerIdr: masterBal?.buyingPowerIdr ?? 0,
      heldLots: masterHold?.availableLots ?? 0,
    };

    const side: 'BUY' | 'SELL' =
      input.eventType === 'BUY'
        ? 'BUY'
        : input.eventType === 'SELL'
          ? 'SELL'
          : input.side;

    let masterOrderId = `sim-m-${crypto.randomUUID().slice(0, 8)}`;

    if (input.executeOnMasterFirst) {
      if (input.eventType === 'BUY' || input.eventType === 'SELL') {
        const res = await this.dryRunAdapter.placeOrder(master, {
          symbol: input.symbol,
          side,
          price: snapToIdxTick(input.price, 'nearest'),
          lots: input.lots,
        });
        masterOrderId = res.brokerOrderId;
      } else if (input.eventType === 'CANCEL') {
        const open = await this.dryRunAdapter.getOpenOrders(master);
        for (const ord of open.filter((o) => o.symbol === input.symbol)) {
          await this.dryRunAdapter.cancelOrder(master, {
            orderId: ord.orderId,
            symbol: ord.symbol,
          });
        }
      }
    }

    const masterEvent: MasterOrderEvent = {
      id: `mev-${crypto.randomUUID().slice(0, 8)}`,
      masterAccountId: master.id,
      masterAccountLabel: master.label,
      eventType: input.eventType,
      symbol: input.symbol,
      side,
      price: snapToIdxTick(input.price, 'nearest'),
      lots: input.lots,
      triggerCondition: input.triggerCondition,
      triggerPrice: input.triggerPrice,
      masterOrderId,
      isControllerOrigin: false,
      source: 'DRY_RUN_SIM',
      timestamp: new Date().toISOString(),
    };

    const res = await this.handleMasterOrderEvent(masterEvent, {
      masterBaseline,
    });
    return { masterEvent, ...res };
  }
}
