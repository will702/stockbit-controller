import crypto from 'node:crypto';
import {
  calculateOrderValue,
  computeBreakevenPrice,
  computeTrailingStopPrice,
  getIdxMarketSession,
  snapToIdxTick,
  stepIdxTick,
  type BulkCreateTpSlInput,
  type MarketQuote,
  type MoveBreakevenInput,
  type NativeAutoOrder,
  type OrderBatchRecord,
  type TpSlRuleRecord,
  type TpSlTriggerReason,
  type UpdateTpSlRuleInput,
} from '@stockbit-controller/shared';
import type { AccountsRepo } from '../db/repos/accounts-repo.js';
import type { DryRunRepo } from '../db/repos/dry-run-repo.js';
import type { OrdersRepo } from '../db/repos/orders-repo.js';
import type { TpSlRepo } from '../db/repos/tpsl-repo.js';
import type { SessionManager } from '../browser/session-manager.js';
import type {
  DryRunStockbitAdapter,
  LiveStockbitAdapter,
} from '../stockbit/adapter.js';
import type { MarketFeed } from '../stockbit/market-feed.js';
import type { PortfolioSync } from '../stockbit/portfolio-sync.js';
import type { RiskGuard } from './risk-guard.js';

export class TpSlEngine {
  private readonly triggeringRuleIds = new Set<string>();
  private readonly triggeringAutoOrderIds = new Set<string>();
  private unlistenMarket: (() => void) | null = null;

  constructor(
    private readonly accountsRepo: AccountsRepo,
    private readonly tpslRepo: TpSlRepo,
    private readonly dryRunRepo: DryRunRepo,
    private readonly ordersRepo: OrdersRepo,
    private readonly sessionManager: SessionManager,
    private readonly dryRunAdapter: DryRunStockbitAdapter,
    private readonly liveAdapter: LiveStockbitAdapter,
    private readonly marketFeed: MarketFeed,
    private readonly portfolioSync: PortfolioSync,
    private readonly riskGuard: RiskGuard,
    private readonly callbacks: {
      onRulesUpdated: (rules: TpSlRuleRecord[]) => void;
      onNativeAutoOrdersUpdated: (orders: NativeAutoOrder[]) => void;
      onHistoryUpdated: (batches: OrderBatchRecord[]) => void;
      onSystemUpdated: () => void;
      onToast: (toast: {
        level: 'info' | 'success' | 'warning' | 'error';
        title: string;
        detail?: string;
      }) => void;
    },
  ) {}

  initializeOnBoot(): void {
    const pausedCount = this.tpslRepo.pauseAllArmedOnRestart();
    this.marketFeed.setTrackedSymbolsProvider(() =>
      this.tpslRepo.listArmedSymbols(),
    );
    if (!this.unlistenMarket) {
      this.unlistenMarket = this.marketFeed.addQuoteListener((pair) =>
        this.evaluateQuote(pair.quote),
      );
    }
    if (pausedCount > 0) {
      this.callbacks.onToast({
        level: 'warning',
        title: `${pausedCount} TP/SL rule(s) paused after restart`,
        detail: 'Review and resume them in the TP/SL Monitor tab.',
      });
    }
  }

  shutdown(): void {
    if (this.unlistenMarket) {
      this.unlistenMarket();
      this.unlistenMarket = null;
    }
  }

  listRules(): TpSlRuleRecord[] {
    return this.tpslRepo.list();
  }

  async listNativeAutoOrders(): Promise<NativeAutoOrder[]> {
    const mode = this.riskGuard.getTradingMode();
    const accounts = this.sessionManager.listAccountsWithRuntime();
    const all: NativeAutoOrder[] = [];

    if (mode === 'DRY_RUN') {
      for (const acc of accounts) {
        const list = await this.dryRunAdapter.listAutoOrders(acc);
        all.push(...list);
      }
      return all;
    }

    const readyCheck = this.riskGuard.checkLiveEndpointReady(
      'carina.list_auto_orders',
    );
    if (!readyCheck.ok) {
      return [];
    }

    for (const acc of accounts) {
      if (acc.runtime.authState !== 'TRADING_READY') continue;
      try {
        const list = await this.liveAdapter.listAutoOrders(acc);
        all.push(...list);
      } catch {
        // Skip accounts that transiently fail or lock
      }
    }
    return all;
  }

  async createBulkRules(input: BulkCreateTpSlInput): Promise<{
    created: TpSlRuleRecord[];
    skipped: Array<{ accountId: string; label: string; reason: string }>;
  }> {
    if (this.riskGuard.isEmergencyHalted()) {
      throw new Error('Cannot create TP/SL rules while Kill Switch is active.');
    }

    const mode = this.riskGuard.getTradingMode();
    const isDryRun = mode === 'DRY_RUN';
    const needsNative =
      input.mode === 'NATIVE_AUTO_ORDER' || input.mode === 'HYBRID_FAILSAFE';
    const needsLocal =
      input.mode === 'LOCAL_WATCHER' || input.mode === 'HYBRID_FAILSAFE';

    if (!isDryRun) {
      if (needsNative) {
        const check = this.riskGuard.checkLiveEndpointReady(
          'carina.create_auto_order',
        );
        if (!check.ok) throw new Error(check.reason);
      }
      if (needsLocal) {
        const check = this.riskGuard.checkLiveEndpointReady('carina.place_sell');
        if (!check.ok) throw new Error(check.reason);
      }
    }

    const [portfolio, market] = await Promise.all([
      this.portfolioSync.refreshAll(mode),
      this.marketFeed.getMarketForSymbol(input.symbol, { isFca: input.isFca }),
    ]);

    const allAccounts = this.sessionManager.listAccountsWithRuntime();
    const accountMap = new Map(allAccounts.map((a) => [a.id, a]));
    const holdingMap = new Map(
      portfolio.holdings
        .filter((h) => h.symbol === input.symbol)
        .map((h) => [h.accountId, h]),
    );

    const targetIds =
      input.accountIds && input.accountIds.length > 0
        ? Array.from(new Set(input.accountIds))
        : Array.from(holdingMap.keys());

    const adapter = isDryRun ? this.dryRunAdapter : this.liveAdapter;
    const created: TpSlRuleRecord[] = [];
    const skipped: Array<{ accountId: string; label: string; reason: string }> =
      [];

    for (const accountId of targetIds) {
      const account = accountMap.get(accountId);
      if (!account) continue;

      const holding = holdingMap.get(accountId);
      if (!holding || holding.availableLots < 1) {
        skipped.push({
          accountId,
          label: account.label,
          reason: `No available ${input.symbol} lots held.`,
        });
        continue;
      }

      if (!isDryRun && account.runtime.authState !== 'TRADING_READY') {
        skipped.push({
          accountId,
          label: account.label,
          reason: `Account is ${account.runtime.authState} (Trading PIN required).`,
        });
        continue;
      }

      const tpPrice =
        input.priceInputMode === 'ABSOLUTE_PRICE'
          ? input.tpPrice != null
            ? snapToIdxTick(input.tpPrice, 'nearest', { isFca: input.isFca })
            : null
          : input.tpPercent != null
            ? snapToIdxTick(
                holding.avgPrice * (1 + input.tpPercent / 100),
                'ceil',
                { isFca: input.isFca },
              )
            : null;

      const slPrice =
        input.priceInputMode === 'ABSOLUTE_PRICE'
          ? input.slPrice != null
            ? snapToIdxTick(input.slPrice, 'nearest', { isFca: input.isFca })
            : null
          : input.slPercent != null
            ? snapToIdxTick(
                holding.avgPrice * (1 - input.slPercent / 100),
                'floor',
                { isFca: input.isFca },
              )
            : null;

      const sellLots = Math.min(
        holding.availableLots,
        Math.max(
          1,
          Math.floor((holding.availableLots * input.sellPercent) / 100),
        ),
      );

      let nativeTpOrderId: string | null = null;
      let nativeSlOrderId: string | null = null;

      try {
        if (input.mode === 'NATIVE_AUTO_ORDER') {
          if (tpPrice !== null) {
            const orderPrice = stepIdxTick(
              tpPrice,
              -input.orderSlippageTicks,
              { isFca: input.isFca },
            );
            const res = await adapter.createAutoOrder(account, {
              symbol: input.symbol,
              side: 'SELL',
              triggerCondition: 'GTE',
              triggerPrice: tpPrice,
              orderPrice,
              lots: sellLots,
            });
            nativeTpOrderId = res.autoOrderId;
          }
          if (slPrice !== null) {
            const orderPrice = stepIdxTick(
              slPrice,
              -input.orderSlippageTicks,
              { isFca: input.isFca },
            );
            const res = await adapter.createAutoOrder(account, {
              symbol: input.symbol,
              side: 'SELL',
              triggerCondition: 'LTE',
              triggerPrice: slPrice,
              orderPrice,
              lots: sellLots,
            });
            nativeSlOrderId = res.autoOrderId;
          }
        } else if (input.mode === 'HYBRID_FAILSAFE' && slPrice !== null) {
          const orderPrice = stepIdxTick(slPrice, -input.orderSlippageTicks, {
            isFca: input.isFca,
          });
          const res = await adapter.createAutoOrder(account, {
            symbol: input.symbol,
            side: 'SELL',
            triggerCondition: 'LTE',
            triggerPrice: slPrice,
            orderPrice,
            lots: sellLots,
          });
          nativeSlOrderId = res.autoOrderId;
        }
      } catch (err) {
        if (nativeTpOrderId) {
          await adapter
            .cancelAutoOrder(account, {
              autoOrderId: nativeTpOrderId,
              symbol: input.symbol,
            })
            .catch(() => {});
        }
        skipped.push({
          accountId,
          label: account.label,
          reason: err instanceof Error ? err.message : String(err),
        });
        continue;
      }

      const highWatermark =
        input.trailingPercent != null
          ? Math.max(market.quote.lastPrice, Math.round(holding.avgPrice))
          : null;

      const rule = this.tpslRepo.create({
        accountId,
        symbol: input.symbol,
        mode: input.mode,
        isFca: input.isFca,
        dryRun: isDryRun,
        tpPrice,
        slPrice,
        trailingPercent: input.trailingPercent ?? null,
        highWatermark,
        sellPercent: input.sellPercent,
        orderSlippageTicks: input.orderSlippageTicks,
        nativeTpOrderId,
        nativeSlOrderId,
        status: 'ARMED',
      });
      created.push(rule);
    }

    await this.broadcastAllState();
    return { created, skipped };
  }

  async moveSlToBreakeven(input: MoveBreakevenInput): Promise<{
    updated: TpSlRuleRecord[];
    skipped: Array<{ accountId: string; label: string; reason: string }>;
  }> {
    if (this.riskGuard.isEmergencyHalted()) {
      throw new Error('Cannot update SL while Kill Switch is active.');
    }

    const mode = this.riskGuard.getTradingMode();
    const isDryRun = mode === 'DRY_RUN';
    const [portfolio, market] = await Promise.all([
      this.portfolioSync.refreshAll(mode),
      this.marketFeed.getMarketForSymbol(input.symbol, { isFca: input.isFca }),
    ]);

    const allAccounts = this.sessionManager.listAccountsWithRuntime();
    const accountMap = new Map(allAccounts.map((a) => [a.id, a]));
    const holdingMap = new Map(
      portfolio.holdings
        .filter((h) => h.symbol === input.symbol)
        .map((h) => [h.accountId, h]),
    );

    const targetIds =
      input.accountIds && input.accountIds.length > 0
        ? Array.from(new Set(input.accountIds))
        : Array.from(holdingMap.keys());

    const adapter = isDryRun ? this.dryRunAdapter : this.liveAdapter;
    const updated: TpSlRuleRecord[] = [];
    const skipped: Array<{ accountId: string; label: string; reason: string }> =
      [];

    const existingRules = this.tpslRepo
      .list({ symbol: input.symbol })
      .filter(
        (r) =>
          r.dryRun === isDryRun &&
          (r.status === 'ARMED' ||
            r.status === 'PAUSED' ||
            r.status === 'PAUSED_AFTER_RESTART'),
      );

    for (const accountId of targetIds) {
      const account = accountMap.get(accountId);
      if (!account) continue;

      const holding = holdingMap.get(accountId);
      if (!holding || holding.availableLots < 1) {
        skipped.push({
          accountId,
          label: account.label,
          reason: 'No available shares held.',
        });
        continue;
      }

      const bePrice = computeBreakevenPrice(
        holding.avgPrice,
        account.buyFeeBps,
        account.sellFeeBps,
        { isFca: input.isFca, extraTicks: input.extraTicks },
      );

      if (market.quote.lastPrice <= bePrice) {
        skipped.push({
          accountId,
          label: account.label,
          reason: `Market Rp ${market.quote.lastPrice} is not above breakeven Rp ${bePrice}.`,
        });
        continue;
      }

      const activeRule = existingRules.find((r) => r.accountId === accountId);
      if (activeRule) {
        let nextNativeSlId = activeRule.nativeSlOrderId;
        if (
          activeRule.mode === 'NATIVE_AUTO_ORDER' ||
          activeRule.mode === 'HYBRID_FAILSAFE'
        ) {
          if (activeRule.nativeSlOrderId) {
            await adapter
              .cancelAutoOrder(account, {
                autoOrderId: activeRule.nativeSlOrderId,
                symbol: input.symbol,
              })
              .catch(() => {});
          }
          const sellLots = Math.min(
            holding.availableLots,
            Math.max(
              1,
              Math.floor(
                (holding.availableLots * activeRule.sellPercent) / 100,
              ),
            ),
          );
          const orderPrice = stepIdxTick(
            bePrice,
            -activeRule.orderSlippageTicks,
            { isFca: activeRule.isFca },
          );
          const createdAo = await adapter.createAutoOrder(account, {
            symbol: input.symbol,
            side: 'SELL',
            triggerCondition: 'LTE',
            triggerPrice: bePrice,
            orderPrice,
            lots: sellLots,
          });
          nextNativeSlId = createdAo.autoOrderId;
        }

        const saved = this.tpslRepo.update(activeRule.id, {
          slPrice: bePrice,
          nativeSlOrderId: nextNativeSlId,
        });
        if (saved) updated.push(saved);
      } else {
        const created = this.tpslRepo.create({
          accountId,
          symbol: input.symbol,
          mode: 'LOCAL_WATCHER',
          isFca: input.isFca,
          dryRun: isDryRun,
          tpPrice: null,
          slPrice: bePrice,
          trailingPercent: null,
          highWatermark: null,
          sellPercent: 100,
          orderSlippageTicks: 1,
          nativeTpOrderId: null,
          nativeSlOrderId: null,
          status: 'ARMED',
        });
        updated.push(created);
      }
    }

    await this.broadcastAllState();
    return { updated, skipped };
  }

  async evaluateQuote(quote: MarketQuote): Promise<void> {
    if (this.riskGuard.isEmergencyHalted()) {
      return;
    }

    const mode = this.riskGuard.getTradingMode();
    const isDryRun = mode === 'DRY_RUN';

    // 1. Evaluate Dry-Run Native Auto-Orders when running in DRY_RUN
    if (isDryRun) {
      await this.evaluateDryRunNativeAutoOrders(quote);
    }

    // 2. Evaluate Local Watcher & Hybrid Failsafe rules
    const armedRules = this.tpslRepo
      .list({ symbol: quote.symbol, status: 'ARMED' })
      .filter(
        (r) =>
          r.dryRun === isDryRun &&
          (r.mode === 'LOCAL_WATCHER' || r.mode === 'HYBRID_FAILSAFE'),
      );

    let watermarkUpdated = false;

    for (const rule of armedRules) {
      if (this.triggeringRuleIds.has(rule.id)) continue;

      let activeRule = rule;
      if (
        activeRule.trailingPercent != null &&
        (activeRule.highWatermark === null ||
          quote.lastPrice > activeRule.highWatermark)
      ) {
        const updated = this.tpslRepo.update(activeRule.id, {
          highWatermark: quote.lastPrice,
        });
        if (updated) {
          activeRule = updated;
          watermarkUpdated = true;
        }
      }

      const effectiveTrail =
        activeRule.trailingPercent != null && activeRule.highWatermark != null
          ? computeTrailingStopPrice(
              activeRule.highWatermark,
              activeRule.trailingPercent,
              { isFca: activeRule.isFca },
            )
          : null;

      let triggerReason: TpSlTriggerReason = null;
      if (activeRule.tpPrice !== null && quote.lastPrice >= activeRule.tpPrice) {
        triggerReason = 'TAKE_PROFIT';
      } else if (
        activeRule.slPrice !== null &&
        quote.lastPrice <= activeRule.slPrice
      ) {
        triggerReason = 'STOP_LOSS';
      } else if (
        effectiveTrail !== null &&
        quote.lastPrice <= effectiveTrail
      ) {
        triggerReason = 'TRAILING_STOP';
      }

      if (triggerReason) {
        await this.executeTriggeredRule(
          activeRule,
          triggerReason,
          quote.lastPrice,
        );
      }
    }

    if (watermarkUpdated) {
      this.callbacks.onRulesUpdated(this.tpslRepo.list());
    }
  }

  private async evaluateDryRunNativeAutoOrders(quote: MarketQuote): Promise<void> {
    const activeAos = this.dryRunRepo
      .listActiveAutoOrders()
      .filter((ao) => ao.symbol === quote.symbol);

    for (const ao of activeAos) {
      if (this.triggeringAutoOrderIds.has(ao.id)) continue;
      const hit =
        (ao.triggerCondition === 'GTE' && quote.lastPrice >= ao.triggerPrice) ||
        (ao.triggerCondition === 'LTE' && quote.lastPrice <= ao.triggerPrice);
      if (!hit) continue;

      this.triggeringAutoOrderIds.add(ao.id);
      try {
        this.dryRunRepo.markAutoOrderTriggered(ao.id);
        const account = this.accountsRepo.getById(ao.accountId);
        const pos = this.dryRunRepo.getPosition(ao.accountId, ao.symbol);

        let brokerOrderId: string | null = null;
        if (account && pos && pos.availableLots >= 1 && ao.side === 'SELL') {
          const lotsToSell = Math.min(pos.availableLots, ao.lots);
          const outcome = await this.dryRunAdapter.placeOrder(account, {
            symbol: ao.symbol,
            side: 'SELL',
            price: ao.orderPrice,
            lots: lotsToSell,
          });
          brokerOrderId = outcome.brokerOrderId;

          const now = new Date().toISOString();
          this.ordersRepo.createBatch(
            {
              id: `batch-${crypto.randomUUID().slice(0, 8)}`,
              idempotencyKey: `ao-${ao.id}-${Date.now()}`,
              symbol: ao.symbol,
              side: 'SELL',
              price: ao.orderPrice,
              dryRun: true,
              intentJson: JSON.stringify({
                source: 'NATIVE_AUTO_ORDER',
                autoOrderId: ao.id,
              }),
              createdAt: now,
            },
            [
              {
                id: `leg-${crypto.randomUUID().slice(0, 8)}`,
                accountId: account.id,
                lots: lotsToSell,
                price: ao.orderPrice,
                status: outcome.status,
                brokerOrderId: outcome.brokerOrderId,
                errorMessage: null,
                latencyMs: outcome.latencyMs,
                createdAt: now,
              },
            ],
          );
        }

        // Update any linked TP/SL rule and cancel paired opposite native auto-order
        const linkedRules = this.tpslRepo
          .list({ symbol: ao.symbol, accountId: ao.accountId })
          .filter(
            (r) =>
              r.status === 'ARMED' &&
              (r.nativeTpOrderId === ao.id || r.nativeSlOrderId === ao.id),
          );

        for (const rule of linkedRules) {
          if (account) {
            const siblingId =
              rule.nativeTpOrderId === ao.id
                ? rule.nativeSlOrderId
                : rule.nativeTpOrderId;
            if (siblingId) {
              await this.dryRunAdapter
                .cancelAutoOrder(account, {
                  autoOrderId: siblingId,
                  symbol: ao.symbol,
                })
                .catch(() => {});
            }
          }

          this.tpslRepo.update(rule.id, {
            status: 'COMPLETED',
            triggeredReason: 'NATIVE_FILLED',
            triggeredPrice: quote.lastPrice,
            executionOrderId: brokerOrderId,
            lastError: null,
          });
        }

        await this.portfolioSync.refreshAll('DRY_RUN');
        this.callbacks.onHistoryUpdated(this.ordersRepo.listRecentBatches(50));
        await this.broadcastAllState();
      } finally {
        this.triggeringAutoOrderIds.delete(ao.id);
      }
    }
  }

  private async executeTriggeredRule(
    rule: TpSlRuleRecord,
    reason: TpSlTriggerReason,
    triggerPrice: number,
  ): Promise<void> {
    this.triggeringRuleIds.add(rule.id);
    this.tpslRepo.update(rule.id, { status: 'TRIGGERING' });

    const mode = rule.dryRun ? 'DRY_RUN' : 'LIVE';
    const adapter = rule.dryRun ? this.dryRunAdapter : this.liveAdapter;

    try {
      const account = this.sessionManager.getAccountWithRuntime(rule.accountId);
      if (!account) {
        this.tpslRepo.update(rule.id, {
          status: 'FAILED',
          lastError: 'Account no longer exists.',
        });
        return;
      }

      // Anti-Double-Sell Step 1: Cancel any linked native auto-orders FIRST
      if (rule.nativeSlOrderId) {
        await adapter
          .cancelAutoOrder(account, {
            autoOrderId: rule.nativeSlOrderId,
            symbol: rule.symbol,
          })
          .catch(() => {});
      }
      if (rule.nativeTpOrderId) {
        await adapter
          .cancelAutoOrder(account, {
            autoOrderId: rule.nativeTpOrderId,
            symbol: rule.symbol,
          })
          .catch(() => {});
      }

      // Anti-Double-Sell Step 2: Re-check live available holdings
      const holdings = await adapter.getAccountHoldings(account);
      const pos = holdings.find((h) => h.symbol === rule.symbol);
      if (!pos || pos.availableLots < 1) {
        this.tpslRepo.update(rule.id, {
          status: 'COMPLETED',
          triggeredReason: reason,
          triggeredPrice: triggerPrice,
          lastError:
            'Position already closed before local trigger; skipped duplicate sell.',
        });
        await this.portfolioSync.refreshAll(mode);
        await this.broadcastAllState();
        return;
      }

      const sellLots = Math.min(
        pos.availableLots,
        Math.max(1, Math.floor((pos.availableLots * rule.sellPercent) / 100)),
      );
      const execPrice = stepIdxTick(triggerPrice, -rule.orderSlippageTicks, {
        isFca: rule.isFca,
      });

      const idxSession = getIdxMarketSession();
      const dailyUsed = this.ordersRepo.getDailyOrderCountForAccount(
        account.id,
        idxSession.wibDate,
      );
      const { grossIdr } = calculateOrderValue(
        execPrice,
        sellLots,
        account.sellFeeBps,
        'SELL',
      );

      const riskCheck = this.riskGuard.validateLeg({
        account,
        price: execPrice,
        lots: sellLots,
        grossIdr,
        action: 'carina.place_sell',
        dailyOrdersUsed: dailyUsed,
        isFca: rule.isFca,
        mode,
      });

      if (!riskCheck.ok) {
        this.tpslRepo.update(rule.id, {
          status: 'FAILED',
          lastError: riskCheck.reason ?? 'Blocked by RiskGuard',
        });
        this.callbacks.onToast({
          level: 'error',
          title: `TP/SL Blocked (${rule.symbol} - ${account.label})`,
          detail: riskCheck.reason,
        });
        await this.broadcastAllState();
        return;
      }

      const outcome = await adapter.placeOrder(account, {
        symbol: rule.symbol,
        side: 'SELL',
        price: execPrice,
        lots: sellLots,
        isFca: rule.isFca,
      });

      const now = new Date().toISOString();
      this.ordersRepo.createBatch(
        {
          id: `batch-${crypto.randomUUID().slice(0, 8)}`,
          idempotencyKey: `tpsl-${rule.id}-${Date.now()}`,
          symbol: rule.symbol,
          side: 'SELL',
          price: execPrice,
          dryRun: rule.dryRun,
          intentJson: JSON.stringify({
            source: 'TPSL_WATCHER',
            ruleId: rule.id,
            reason,
          }),
          createdAt: now,
        },
        [
          {
            id: `leg-${crypto.randomUUID().slice(0, 8)}`,
            accountId: account.id,
            lots: sellLots,
            price: execPrice,
            status: outcome.status,
            brokerOrderId: outcome.brokerOrderId,
            errorMessage: null,
            latencyMs: outcome.latencyMs,
            createdAt: now,
          },
        ],
      );

      this.tpslRepo.update(rule.id, {
        status: 'COMPLETED',
        triggeredReason: reason,
        triggeredPrice: triggerPrice,
        executionOrderId: outcome.brokerOrderId,
        lastError: null,
      });

      this.callbacks.onToast({
        level: reason === 'TAKE_PROFIT' ? 'success' : 'warning',
        title: `${reason}: Sold ${sellLots} lots ${rule.symbol} (${account.label})`,
        detail: `Trigger Rp ${triggerPrice.toLocaleString('id-ID')} → Limit Rp ${execPrice.toLocaleString('id-ID')}`,
      });

      await this.portfolioSync.refreshAll(mode);
      this.callbacks.onHistoryUpdated(this.ordersRepo.listRecentBatches(50));
      await this.broadcastAllState();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.tpslRepo.update(rule.id, {
        status: 'FAILED',
        lastError: msg,
      });
      this.callbacks.onToast({
        level: 'error',
        title: `TP/SL Trigger Failed (${rule.symbol})`,
        detail: msg,
      });
      await this.broadcastAllState();
    } finally {
      this.triggeringRuleIds.delete(rule.id);
    }
  }

  async pauseRule(id: string): Promise<TpSlRuleRecord> {
    const existing = this.tpslRepo.getById(id);
    if (!existing) throw new Error(`TP/SL rule ${id} not found.`);
    const updated = this.tpslRepo.update(id, { status: 'PAUSED' });
    if (!updated) throw new Error(`Failed to pause rule ${id}`);
    await this.broadcastAllState();
    return updated;
  }

  async resumeRule(id: string): Promise<TpSlRuleRecord> {
    if (this.riskGuard.isEmergencyHalted()) {
      throw new Error('Cannot resume TP/SL rules while Kill Switch is active.');
    }
    const existing = this.tpslRepo.getById(id);
    if (!existing) throw new Error(`TP/SL rule ${id} not found.`);
    if (
      existing.status !== 'PAUSED' &&
      existing.status !== 'PAUSED_AFTER_RESTART'
    ) {
      throw new Error(`Rule is ${existing.status} and cannot be resumed.`);
    }
    const updated = this.tpslRepo.update(id, {
      status: 'ARMED',
      lastError: null,
    });
    if (!updated) throw new Error(`Failed to resume rule ${id}`);
    await this.broadcastAllState();
    return updated;
  }

  async resumeAllPausedAfterRestart(): Promise<number> {
    if (this.riskGuard.isEmergencyHalted()) {
      throw new Error('Cannot resume TP/SL rules while Kill Switch is active.');
    }
    const count = this.tpslRepo.resumeAllPausedAfterRestart();
    await this.broadcastAllState();
    return count;
  }

  async updateRule(
    id: string,
    patch: UpdateTpSlRuleInput,
  ): Promise<TpSlRuleRecord> {
    const existing = this.tpslRepo.getById(id);
    if (!existing) throw new Error(`TP/SL rule ${id} not found.`);

    const opts = { isFca: existing.isFca };
    const nextTp =
      patch.tpPrice !== undefined
        ? patch.tpPrice !== null
          ? snapToIdxTick(patch.tpPrice, 'nearest', opts)
          : null
        : existing.tpPrice;
    const nextSl =
      patch.slPrice !== undefined
        ? patch.slPrice !== null
          ? snapToIdxTick(patch.slPrice, 'nearest', opts)
          : null
        : existing.slPrice;

    const updated = this.tpslRepo.update(id, {
      tpPrice: nextTp,
      slPrice: nextSl,
      trailingPercent: patch.trailingPercent,
      sellPercent: patch.sellPercent,
      orderSlippageTicks: patch.orderSlippageTicks,
    });
    if (!updated) throw new Error(`Failed to update rule ${id}`);
    await this.broadcastAllState();
    return updated;
  }

  async cancelRule(id: string): Promise<TpSlRuleRecord> {
    const existing = this.tpslRepo.getById(id);
    if (!existing) throw new Error(`TP/SL rule ${id} not found.`);

    const adapter = existing.dryRun ? this.dryRunAdapter : this.liveAdapter;
    const account = this.accountsRepo.getById(existing.accountId);
    if (account) {
      if (existing.nativeTpOrderId) {
        await adapter
          .cancelAutoOrder(account, {
            autoOrderId: existing.nativeTpOrderId,
            symbol: existing.symbol,
          })
          .catch(() => {});
      }
      if (existing.nativeSlOrderId) {
        await adapter
          .cancelAutoOrder(account, {
            autoOrderId: existing.nativeSlOrderId,
            symbol: existing.symbol,
          })
          .catch(() => {});
      }
    }

    const updated = this.tpslRepo.update(id, { status: 'CANCELLED' });
    if (!updated) throw new Error(`Failed to cancel rule ${id}`);
    await this.broadcastAllState();
    return updated;
  }

  async cancelNativeAutoOrder(
    accountId: string,
    autoOrderId: string,
    symbol: string,
  ): Promise<void> {
    const mode = this.riskGuard.getTradingMode();
    const adapter = mode === 'DRY_RUN' ? this.dryRunAdapter : this.liveAdapter;
    const account = this.accountsRepo.getById(accountId);
    if (!account) throw new Error(`Account not found: ${accountId}`);
    if (mode === 'LIVE') {
      const check = this.riskGuard.checkLiveEndpointReady(
        'carina.cancel_auto_order',
      );
      if (!check.ok) throw new Error(check.reason);
    }

    await adapter.cancelAutoOrder(account, { autoOrderId, symbol });
    await this.broadcastAllState();
  }

  async broadcastAllState(): Promise<void> {
    this.callbacks.onRulesUpdated(this.tpslRepo.list());
    const nativeOrders = await this.listNativeAutoOrders().catch(() => []);
    this.callbacks.onNativeAutoOrdersUpdated(nativeOrders);
    this.callbacks.onSystemUpdated();
  }
}
