import crypto from 'node:crypto';
import {
  computeAccountOrderSize,
  getIdxMarketSession,
  isValidIdxPrice,
  stepIdxTick,
  type AccountSizingSnapshot,
  type EndpointAction,
  type OrderBatchRecord,
  type OrderIntent,
  type OrderLegRecord,
  type OrderPreviewLeg,
  type OrderPreviewResponse,
} from '@stockbit-controller/shared';
import type { AccountsRepo } from '../db/repos/accounts-repo.js';
import type { OrdersRepo } from '../db/repos/orders-repo.js';
import type { SessionManager } from '../browser/session-manager.js';
import type { DryRunStockbitAdapter, LiveStockbitAdapter } from '../stockbit/adapter.js';
import type { MarketFeed } from '../stockbit/market-feed.js';
import type { PortfolioSync } from '../stockbit/portfolio-sync.js';
import type { RiskGuard } from './risk-guard.js';

const PREVIEW_TTL_MS = 30_000;

interface PendingPreviewEntry {
  preview: OrderPreviewResponse;
  intent: OrderIntent;
  expiresAt: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class OrderOrchestrator {
  private readonly pendingPreviews = new Map<string, PendingPreviewEntry>();

  constructor(
    private readonly accountsRepo: AccountsRepo,
    private readonly ordersRepo: OrdersRepo,
    private readonly sessionManager: SessionManager,
    private readonly dryRunAdapter: DryRunStockbitAdapter,
    private readonly liveAdapter: LiveStockbitAdapter,
    private readonly marketFeed: MarketFeed,
    private readonly portfolioSync: PortfolioSync,
    private readonly riskGuard: RiskGuard,
    private readonly onBatchUpdate: (batch: OrderBatchRecord) => void,
    private readonly onHistoryUpdated: (batches: OrderBatchRecord[]) => void,
  ) {}

  async previewOrder(intent: OrderIntent): Promise<OrderPreviewResponse> {
    const now = Date.now();
    for (const [tok, item] of this.pendingPreviews) {
      if (item.expiresAt <= now) {
        this.pendingPreviews.delete(tok);
      }
    }

    const mode = this.riskGuard.getTradingMode();
    const portfolio = await this.portfolioSync.refreshAll(mode);
    const allAccounts = this.sessionManager.listAccountsWithRuntime();
    const accountMap = new Map(allAccounts.map((a) => [a.id, a]));
    const balanceMap = new Map(portfolio.balances.map((b) => [b.accountId, b]));
    const holdingMap = new Map(
      portfolio.holdings
        .filter((h) => h.symbol === intent.symbol)
        .map((h) => [h.accountId, h]),
    );

    const idxSession = getIdxMarketSession();
    const idxSessionWarning = idxSession.isOrderWindowOpen
      ? null
      : `IDX market is currently ${idxSession.label} (${idxSession.wibTime} WIB).`;

    const action: EndpointAction =
      intent.side === 'BUY' ? 'carina.place_buy' : 'carina.place_sell';

    const uniqueTargetIds = Array.from(new Set(intent.targetAccountIds));
    const legs: OrderPreviewLeg[] = [];

    for (const accountId of uniqueTargetIds) {
      const account = accountMap.get(accountId);
      if (!account) continue;

      const bal = balanceMap.get(accountId);
      const hold = holdingMap.get(accountId);
      const dailyOrdersUsed = this.ordersRepo.getDailyOrderCountForAccount(
        accountId,
        idxSession.wibDate,
      );

      const snapshot: AccountSizingSnapshot = {
        id: account.id,
        label: account.label,
        buyingPowerIdr: bal?.buyingPowerIdr ?? 0,
        availableLots: hold?.availableLots ?? 0,
        defaultMultiplier: account.defaultMultiplier,
        buyFeeBps: account.buyFeeBps,
        sellFeeBps: account.sellFeeBps,
        maxOrderIdr: account.maxOrderIdr,
        isTradingReady:
          mode === 'DRY_RUN'
            ? true
            : account.runtime.authState === 'TRADING_READY',
      };

      const sized = computeAccountOrderSize(
        snapshot,
        intent.side,
        intent.price,
        intent.sizingMode,
        { isFca: intent.isFca },
      );

      let leg: OrderPreviewLeg = {
        ...sized,
        dailyOrdersUsed,
        dailyOrderLimit: account.dailyOrderLimit,
      };

      if (leg.eligible) {
        const riskCheck = this.riskGuard.validateLeg({
          account,
          price: intent.price,
          lots: leg.lots,
          grossIdr: leg.grossIdr,
          action,
          dailyOrdersUsed,
          isFca: intent.isFca,
          mode,
        });
        if (!riskCheck.ok) {
          leg = {
            ...leg,
            eligible: false,
            blockedReason: riskCheck.reason,
            warnings: [...leg.warnings, riskCheck.reason ?? 'Blocked by RiskGuard'],
          };
        }
      }

      legs.push(leg);
    }

    let totalEligibleAccounts = 0;
    let totalLots = 0;
    let totalGrossIdr = 0;
    let totalFeeIdr = 0;
    let totalNetIdr = 0;

    for (const leg of legs) {
      if (leg.eligible) {
        totalEligibleAccounts += 1;
        totalLots += leg.lots;
        totalGrossIdr += leg.grossIdr;
        totalFeeIdr += leg.feeIdr;
        totalNetIdr += leg.netIdr;
      }
    }

    let blockingReason: string | undefined;
    if (this.riskGuard.isEmergencyHalted()) {
      blockingReason = 'Emergency Kill Switch is active.';
    } else if (mode === 'LIVE') {
      const epCheck = this.riskGuard.checkLiveEndpointReady(action);
      if (!epCheck.ok) {
        blockingReason = epCheck.reason;
      }
    }

    if (!blockingReason && totalEligibleAccounts === 0) {
      blockingReason = 'No eligible accounts in this batch.';
    }

    const previewToken = `prev-${crypto.randomUUID().slice(0, 12)}`;
    const expiresAt = new Date(Date.now() + PREVIEW_TTL_MS).toISOString();

    const preview: OrderPreviewResponse = {
      previewToken,
      expiresAt,
      tradingMode: mode,
      symbol: intent.symbol,
      side: intent.side,
      price: intent.price,
      isFca: intent.isFca,
      idxSessionWarning,
      legs,
      totalEligibleAccounts,
      totalLots,
      totalGrossIdr,
      totalFeeIdr,
      totalNetIdr,
      canExecute: !blockingReason,
      blockingReason,
    };

    this.pendingPreviews.set(previewToken, {
      preview,
      intent,
      expiresAt: Date.now() + PREVIEW_TTL_MS,
    });

    return preview;
  }

  async buildPanicSellPreview(
    symbol: string,
    accountIds?: string[],
    ticksBelowBid = 2,
    isFca = false,
  ): Promise<OrderPreviewResponse> {
    const cleanSymbol = symbol.trim().toUpperCase();
    const mode = this.riskGuard.getTradingMode();
    const [market, portfolio] = await Promise.all([
      this.marketFeed.getMarketForSymbol(cleanSymbol, { isFca }),
      this.portfolioSync.refreshAll(mode),
    ]);

    const bestBid = market.orderbook.bids[0]?.price ?? market.quote.lastPrice;
    const panicPrice = stepIdxTick(
      bestBid,
      -Math.max(0, Math.floor(ticksBelowBid)),
      { isFca },
    );

    const holdingAccounts = portfolio.holdings
      .filter((h) => h.symbol === cleanSymbol && h.availableLots > 0)
      .map((h) => h.accountId);

    const targets =
      accountIds && accountIds.length > 0
        ? accountIds
        : holdingAccounts.length > 0
          ? holdingAccounts
          : this.accountsRepo.list().map((a) => a.id);

    if (targets.length === 0) {
      throw new Error('No accounts configured for Panic Sell.');
    }

    return this.previewOrder({
      symbol: cleanSymbol,
      side: 'SELL',
      price: panicPrice,
      isFca,
      targetAccountIds: targets,
      sizingMode: { kind: 'ALL_AVAILABLE' },
      notes: 'Panic Sell All',
    });
  }

  async executePreview(
    previewToken: string,
    idempotencyKey?: string,
  ): Promise<OrderBatchRecord> {
    if (this.riskGuard.isEmergencyHalted()) {
      throw new Error('Emergency Kill Switch is active. Order execution halted.');
    }

    const safeIdempotency =
      idempotencyKey?.trim() || `idem-${crypto.randomUUID().slice(0, 12)}`;

    const dupBatchId = this.riskGuard.checkIdempotency(safeIdempotency);
    if (dupBatchId) {
      const existing = this.ordersRepo.getBatchById(dupBatchId);
      if (existing) return existing;
    }

    const existingInDb =
      this.ordersRepo.findBatchByIdempotencyKey(safeIdempotency);
    if (existingInDb) {
      return existingInDb;
    }

    // Consume previewToken atomically BEFORE firing anything
    const pending = this.pendingPreviews.get(previewToken);
    if (!pending) {
      throw new Error('Preview token is invalid or already executed.');
    }
    this.pendingPreviews.delete(previewToken);

    if (Date.now() > pending.expiresAt) {
      throw new Error('Preview token expired (30s TTL). Please preview again.');
    }

    const { preview, intent } = pending;
    if (!preview.canExecute) {
      throw new Error(preview.blockingReason ?? 'Order batch cannot execute.');
    }

    if (preview.tradingMode !== this.riskGuard.getTradingMode()) {
      throw new Error(
        'Trading mode changed since preview was generated. Please preview again.',
      );
    }

    const batchId = `batch-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();

    const legInputs = preview.legs.map((leg) => ({
      id: `leg-${crypto.randomUUID().slice(0, 8)}`,
      accountId: leg.accountId,
      lots: leg.lots,
      price: preview.price,
      status: (leg.eligible ? 'PENDING' : 'SKIPPED') as OrderLegRecord['status'],
      brokerOrderId: null,
      errorMessage: leg.eligible
        ? null
        : leg.blockedReason ?? leg.skipReason ?? leg.warnings[0] ?? 'Skipped',
      latencyMs: null,
      createdAt: now,
    }));

    let batch = this.ordersRepo.createBatch(
      {
        id: batchId,
        idempotencyKey: safeIdempotency,
        symbol: preview.symbol,
        side: preview.side,
        price: preview.price,
        dryRun: preview.tradingMode === 'DRY_RUN',
        intentJson: JSON.stringify(intent),
        createdAt: now,
      },
      legInputs,
    );

    this.riskGuard.recordIdempotency(safeIdempotency, batchId);
    this.onBatchUpdate(batch);

    const adapter =
      preview.tradingMode === 'DRY_RUN'
        ? this.dryRunAdapter
        : this.liveAdapter;

    const eligiblePairs = preview.legs
      .map((pLeg, idx) => ({ pLeg, legRecord: legInputs[idx]! }))
      .filter((pair) => pair.pLeg.eligible);

    for (let i = 0; i < eligiblePairs.length; i++) {
      const { pLeg, legRecord } = eligiblePairs[i]!;

      if (this.riskGuard.isEmergencyHalted()) {
        this.ordersRepo.updateLeg(legRecord.id, {
          status: 'FAILED',
          errorMessage: 'Halted mid-batch by Kill Switch.',
        });
        batch = this.ordersRepo.getBatchById(batchId) ?? batch;
        this.onBatchUpdate(batch);
        continue;
      }

      const account = this.accountsRepo.getById(pLeg.accountId);
      if (!account) {
        this.ordersRepo.updateLeg(legRecord.id, {
          status: 'FAILED',
          errorMessage: 'Account record deleted before execution.',
        });
        batch = this.ordersRepo.getBatchById(batchId) ?? batch;
        this.onBatchUpdate(batch);
        continue;
      }

      try {
        const outcome = await adapter.placeOrder(account, {
          symbol: preview.symbol,
          side: preview.side,
          price: preview.price,
          lots: pLeg.lots,
          isFca: preview.isFca,
        });
        this.ordersRepo.updateLeg(legRecord.id, {
          status: outcome.status,
          brokerOrderId: outcome.brokerOrderId,
          latencyMs: outcome.latencyMs,
          errorMessage: null,
        });
      } catch (err) {
        this.ordersRepo.updateLeg(legRecord.id, {
          status: 'FAILED',
          errorMessage: err instanceof Error ? err.message : String(err),
        });
      }

      batch = this.ordersRepo.getBatchById(batchId) ?? batch;
      this.onBatchUpdate(batch);

      if (i < eligiblePairs.length - 1) {
        const jitter =
          preview.tradingMode === 'LIVE'
            ? 50 + Math.floor(Math.random() * 100)
            : 10 + Math.floor(Math.random() * 20);
        await sleep(jitter);
      }
    }

    await this.portfolioSync.refreshAll(preview.tradingMode);
    this.onHistoryUpdated(this.ordersRepo.listRecentBatches(50));
    return this.ordersRepo.getBatchById(batchId) ?? batch;
  }

  async amendOrder(
    accountId: string,
    orderId: string,
    newPrice: number,
    newLots: number,
    isFca = false,
  ): Promise<void> {
    if (this.riskGuard.isEmergencyHalted()) {
      throw new Error('Cannot amend orders while Emergency Kill Switch is active.');
    }
    if (!isValidIdxPrice(newPrice, { isFca })) {
      throw new Error(`Price Rp ${newPrice} is not a valid IDX tick.`);
    }
    if (!Number.isInteger(newLots) || newLots < 1) {
      throw new Error('Amended lots must be >= 1.');
    }

    const mode = this.riskGuard.getTradingMode();
    if (mode === 'LIVE') {
      const check = this.riskGuard.checkLiveEndpointReady('carina.amend_order');
      if (!check.ok) throw new Error(check.reason);
    }

    const account = this.accountsRepo.getById(accountId);
    if (!account) throw new Error(`Account not found: ${accountId}`);

    const snap = this.portfolioSync.getSnapshot();
    const order = snap.openOrders.find(
      (o) => o.orderId === orderId && o.accountId === accountId,
    );

    const adapter = mode === 'DRY_RUN' ? this.dryRunAdapter : this.liveAdapter;
    await adapter.amendOrder(account, {
      orderId,
      symbol: order?.symbol ?? '',
      side: order?.side ?? 'BUY',
      newPrice,
      newLots,
    });

    await this.portfolioSync.refreshAll(mode);
  }

  async cancelOrder(accountId: string, orderId: string, symbol = ''): Promise<void> {
    // Deliberately allowed even when Kill Switch is active so traders can pull resting bids/offers
    const mode = this.riskGuard.getTradingMode();
    if (mode === 'LIVE') {
      const check = this.riskGuard.checkLiveEndpointReady('carina.cancel_order');
      if (!check.ok) throw new Error(check.reason);
    }

    const account = this.accountsRepo.getById(accountId);
    if (!account) throw new Error(`Account not found: ${accountId}`);

    const adapter = mode === 'DRY_RUN' ? this.dryRunAdapter : this.liveAdapter;
    await adapter.cancelOrder(account, { orderId, symbol });
    await this.portfolioSync.refreshAll(mode);
  }

  async cancelAllOpenOrders(filter?: {
    symbol?: string;
    accountIds?: string[];
  }): Promise<{ cancelled: number; errors: Array<{ orderId: string; error: string }> }> {
    const mode = this.riskGuard.getTradingMode();
    if (mode === 'LIVE') {
      const check = this.riskGuard.checkLiveEndpointReady('carina.cancel_order');
      if (!check.ok) throw new Error(check.reason);
    }

    const snapshot = await this.portfolioSync.refreshAll(mode);
    const targetSymbol = filter?.symbol?.trim().toUpperCase();
    const targetAccounts = filter?.accountIds ? new Set(filter.accountIds) : null;

    const matching = snapshot.openOrders.filter((o) => {
      if (targetSymbol && o.symbol !== targetSymbol) return false;
      if (targetAccounts && !targetAccounts.has(o.accountId)) return false;
      return true;
    });

    const adapter = mode === 'DRY_RUN' ? this.dryRunAdapter : this.liveAdapter;
    let cancelled = 0;
    const errors: Array<{ orderId: string; error: string }> = [];

    for (const order of matching) {
      const account = this.accountsRepo.getById(order.accountId);
      if (!account) continue;
      try {
        await adapter.cancelOrder(account, {
          orderId: order.orderId,
          symbol: order.symbol,
        });
        cancelled += 1;
      } catch (err) {
        errors.push({
          orderId: order.orderId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    await this.portfolioSync.refreshAll(mode);
    return { cancelled, errors };
  }
}
