import {
  SHARES_PER_LOT,
  snapToIdxTick,
  stepIdxTick,
  type AccountBalance,
  type AccountHolding,
  type AccountRecord,
  type BrokerOrder,
  type EndpointAction,
  type EndpointBinding,
  type MarketQuote,
  type NativeAutoOrder,
  type OrderbookLevel,
  type OrderbookSnapshot,
} from '@stockbit-controller/shared';
import type { DryRunRepo } from '../db/repos/dry-run-repo.js';
import type { EndpointsRepo } from '../db/repos/endpoints-repo.js';
import type { AccountsRepo } from '../db/repos/accounts-repo.js';
import type { SessionManager } from '../browser/session-manager.js';
import type { NetworkObserver } from '../browser/network-observer.js';
import {
  executeInPageFetch,
  type ControllerOriginTracker,
} from '../browser/page-proxy.js';
import { getByPath, renderBodyTemplate, resolveBoundUrl } from './json-path.js';
import { extractRdnFromPayload, parseStockbitMoney } from './rdn-extractor.js';

export class TradingPinLockedError extends Error {
  readonly code = 'TRADING_PIN_LOCKED';
  constructor(accountLabel: string) {
    super(`Trading PIN locked or expired for ${accountLabel}. Focus Chrome to unlock.`);
    this.name = 'TradingPinLockedError';
  }
}

export interface PlaceOrderParams {
  symbol: string;
  side: 'BUY' | 'SELL';
  price: number;
  lots: number;
  isFca?: boolean;
}

export interface PlaceOrderOutcome {
  brokerOrderId: string;
  status: 'OPEN' | 'MATCHED';
  latencyMs: number;
}

export interface AmendOrderParams {
  orderId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  newPrice: number;
  newLots: number;
}

export interface CancelOrderParams {
  orderId: string;
  symbol: string;
}

export interface CreateAutoOrderParams {
  symbol: string;
  side: 'BUY' | 'SELL';
  triggerCondition: 'GTE' | 'LTE';
  triggerPrice: number;
  orderPrice: number;
  lots: number;
}

export interface CancelAutoOrderParams {
  autoOrderId: string;
  symbol: string;
}

export interface IStockbitAdapter {
  getQuote(symbol: string, options?: { isFca?: boolean }): Promise<MarketQuote>;
  getOrderbook(
    symbol: string,
    options?: { isFca?: boolean },
  ): Promise<OrderbookSnapshot>;
  getAccountBalance(account: AccountRecord): Promise<AccountBalance>;
  getAccountHoldings(account: AccountRecord): Promise<AccountHolding[]>;
  getOpenOrders(account: AccountRecord): Promise<BrokerOrder[]>;
  placeOrder(
    account: AccountRecord,
    params: PlaceOrderParams,
  ): Promise<PlaceOrderOutcome>;
  amendOrder(
    account: AccountRecord,
    params: AmendOrderParams,
  ): Promise<{ latencyMs: number }>;
  cancelOrder(
    account: AccountRecord,
    params: CancelOrderParams,
  ): Promise<{ latencyMs: number }>;
  listAutoOrders(account: AccountRecord): Promise<NativeAutoOrder[]>;
  createAutoOrder(
    account: AccountRecord,
    params: CreateAutoOrderParams,
  ): Promise<{ autoOrderId: string; latencyMs: number }>;
  cancelAutoOrder(
    account: AccountRecord,
    params: CancelAutoOrderParams,
  ): Promise<{ latencyMs: number }>;
}

const SEED_PRICES: Record<string, number> = {
  BBCA: 9650,
  BBRI: 4680,
  BMRI: 6350,
  BBNI: 5125,
  TLKM: 2890,
  ASII: 5050,
  GOTO: 68,
  BREN: 7150,
  AMMN: 9125,
  ADRO: 3650,
  ANTM: 1580,
  ICBP: 11450,
  UNTR: 26400,
  BRIS: 2940,
  PGAS: 1545,
};

interface SimTickerState {
  prevClose: number;
  lastPrice: number;
  high: number;
  low: number;
  volumeLots: number;
  isFca: boolean;
}

function deterministicSeedPrice(symbol: string): number {
  if (SEED_PRICES[symbol]) return SEED_PRICES[symbol];
  let hash = 0;
  for (let i = 0; i < symbol.length; i++) {
    hash = (hash * 31 + symbol.charCodeAt(i)) % 9000;
  }
  return snapToIdxTick(500 + hash, 'nearest');
}

function deterministicLotVolume(symbol: string, level: number): number {
  let seed = level * 17;
  for (let i = 0; i < symbol.length; i++) {
    seed += symbol.charCodeAt(i) * (i + 3);
  }
  return 120 + ((seed * 37) % 2400);
}

export class DryRunStockbitAdapter implements IStockbitAdapter {
  private readonly simMarket = new Map<string, SimTickerState>();

  constructor(private readonly dryRunRepo: DryRunRepo) {}

  private ensureSimState(symbol: string, isFca = false): SimTickerState {
    const clean = symbol.trim().toUpperCase();
    let state = this.simMarket.get(clean);
    if (!state) {
      const seed = deterministicSeedPrice(clean);
      state = {
        prevClose: seed,
        lastPrice: seed,
        high: stepIdxTick(seed, 2, { isFca }),
        low: stepIdxTick(seed, -2, { isFca }),
        volumeLots: 42_500,
        isFca,
      };
      this.simMarket.set(clean, state);
    }
    return state;
  }

  tickSymbol(symbol: string, isFca = false): void {
    const state = this.ensureSimState(symbol, isFca);
    const r = Math.random();
    const step = r < 0.28 ? -1 : r > 0.72 ? 1 : 0;
    if (step !== 0) {
      const candidate = stepIdxTick(state.lastPrice, step, { isFca: state.isFca });
      // Keep random walk within +/- 6 ticks of prevClose so Dry-Run stays realistic
      const minBound = stepIdxTick(state.prevClose, -6, { isFca: state.isFca });
      const maxBound = stepIdxTick(state.prevClose, 6, { isFca: state.isFca });
      if (candidate >= minBound && candidate <= maxBound) {
        state.lastPrice = candidate;
        state.high = Math.max(state.high, candidate);
        state.low = Math.min(state.low, candidate);
      }
    }
    state.volumeLots += Math.floor(Math.random() * 150) + 10;
  }

  setSimulatedPrice(symbol: string, price: number, isFca = false): void {
    const state = this.ensureSimState(symbol, isFca);
    const valid = snapToIdxTick(price, 'nearest', { isFca });
    state.lastPrice = valid;
    state.high = Math.max(state.high, valid);
    state.low = Math.min(state.low, valid);
    state.isFca = isFca;
  }

  async getQuote(
    symbol: string,
    options?: { isFca?: boolean },
  ): Promise<MarketQuote> {
    const clean = symbol.trim().toUpperCase();
    const state = this.ensureSimState(clean, options?.isFca ?? false);
    const change = state.lastPrice - state.prevClose;
    const changePercent =
      state.prevClose > 0 ? (change / state.prevClose) * 100 : 0;

    return {
      symbol: clean,
      lastPrice: state.lastPrice,
      prevClose: state.prevClose,
      change,
      changePercent,
      high: state.high,
      low: state.low,
      volumeLots: state.volumeLots,
      isFca: state.isFca,
      updatedAt: new Date().toISOString(),
      source: 'DRY_RUN_SIM',
    };
  }

  async getOrderbook(
    symbol: string,
    options?: { isFca?: boolean },
  ): Promise<OrderbookSnapshot> {
    const clean = symbol.trim().toUpperCase();
    const state = this.ensureSimState(clean, options?.isFca ?? false);
    const isFca = options?.isFca ?? state.isFca;

    const bids: OrderbookLevel[] = [];
    const offers: OrderbookLevel[] = [];

    for (let i = 0; i < 10; i++) {
      bids.push({
        price: stepIdxTick(state.lastPrice, -i, { isFca }),
        lots: deterministicLotVolume(clean, i + 1),
        queueCount: 4 + ((i * 7) % 19),
      });
      offers.push({
        price: stepIdxTick(state.lastPrice, i + 1, { isFca }),
        lots: deterministicLotVolume(clean, i + 11),
        queueCount: 3 + ((i * 5) % 16),
      });
    }

    return {
      symbol: clean,
      lastPrice: state.lastPrice,
      prevClose: state.prevClose,
      bids,
      offers,
      updatedAt: new Date().toISOString(),
      source: 'DRY_RUN_SIM',
    };
  }

  async getAccountBalance(account: AccountRecord): Promise<AccountBalance> {
    const wallet = this.dryRunRepo.ensureWallet(account.id);
    const positions = this.dryRunRepo.listPositions(account.id);
    let portfolioValueIdr = 0;
    for (const pos of positions) {
      const state = this.ensureSimState(pos.symbol);
      portfolioValueIdr += pos.totalLots * SHARES_PER_LOT * state.lastPrice;
    }

    return {
      accountId: account.id,
      rdnCashIdr: wallet.rdnCashIdr,
      buyingPowerIdr: wallet.buyingPowerIdr,
      portfolioValueIdr,
      totalEquityIdr: wallet.rdnCashIdr + portfolioValueIdr,
      updatedAt: wallet.updatedAt,
      source: 'DRY_RUN_SIM',
    };
  }

  async getAccountHoldings(account: AccountRecord): Promise<AccountHolding[]> {
    const positions = this.dryRunRepo.listPositions(account.id);
    return positions.map((pos) => {
      const state = this.ensureSimState(pos.symbol);
      const lastPrice = state.lastPrice;
      const marketValueIdr = pos.totalLots * SHARES_PER_LOT * lastPrice;
      const costBasisIdr = pos.totalLots * SHARES_PER_LOT * pos.avgPrice;
      const unrealizedPnlIdr = Math.round(marketValueIdr - costBasisIdr);
      const unrealizedPnlPct =
        costBasisIdr > 0 ? (unrealizedPnlIdr / costBasisIdr) * 100 : 0;

      return {
        accountId: account.id,
        accountLabel: account.label,
        symbol: pos.symbol,
        totalLots: pos.totalLots,
        availableLots: pos.availableLots,
        avgPrice: Math.round(pos.avgPrice * 100) / 100,
        lastPrice,
        marketValueIdr,
        unrealizedPnlIdr,
        unrealizedPnlPct,
      };
    });
  }

  async getOpenOrders(account: AccountRecord): Promise<BrokerOrder[]> {
    return this.dryRunRepo.listOpenOrders(account.id).map((o) => ({
      orderId: o.id,
      accountId: o.accountId,
      accountLabel: account.label,
      symbol: o.symbol,
      side: o.side,
      price: o.price,
      lots: o.lots,
      filledLots: o.filledLots,
      status: o.status,
      createdAt: o.createdAt,
      updatedAt: o.updatedAt,
      source: 'DRY_RUN_SIM',
    }));
  }

  async placeOrder(
    account: AccountRecord,
    params: PlaceOrderParams,
  ): Promise<PlaceOrderOutcome> {
    const t0 = Date.now();
    const ob = await this.getOrderbook(params.symbol, { isFca: params.isFca });
    const bestBid = ob.bids[0]?.price ?? ob.lastPrice;
    const bestOffer = ob.offers[0]?.price ?? ob.lastPrice;

    if (params.side === 'BUY') {
      if (params.price >= bestOffer) {
        const { orderId } = this.dryRunRepo.applyMatchedBuy(
          account.id,
          params.symbol,
          params.price,
          params.lots,
          account.buyFeeBps,
        );
        return {
          brokerOrderId: orderId,
          status: 'MATCHED',
          latencyMs: Math.max(1, Date.now() - t0),
        };
      }
      const { orderId } = this.dryRunRepo.placeOpenOrder(
        account.id,
        params.symbol,
        'BUY',
        params.price,
        params.lots,
        account.buyFeeBps,
      );
      return {
        brokerOrderId: orderId,
        status: 'OPEN',
        latencyMs: Math.max(1, Date.now() - t0),
      };
    }

    // SELL
    if (params.price <= bestBid) {
      const { orderId } = this.dryRunRepo.applyMatchedSell(
        account.id,
        params.symbol,
        params.price,
        params.lots,
        account.sellFeeBps,
      );
      return {
        brokerOrderId: orderId,
        status: 'MATCHED',
        latencyMs: Math.max(1, Date.now() - t0),
      };
    }

    const { orderId } = this.dryRunRepo.placeOpenOrder(
      account.id,
      params.symbol,
      'SELL',
      params.price,
      params.lots,
      account.buyFeeBps,
    );
    return {
      brokerOrderId: orderId,
      status: 'OPEN',
      latencyMs: Math.max(1, Date.now() - t0),
    };
  }

  async amendOrder(
    account: AccountRecord,
    params: AmendOrderParams,
  ): Promise<{ latencyMs: number }> {
    const t0 = Date.now();
    this.dryRunRepo.amendOpenOrder(
      account.id,
      params.orderId,
      params.newPrice,
      params.newLots,
      account.buyFeeBps,
    );
    return { latencyMs: Math.max(1, Date.now() - t0) };
  }

  async cancelOrder(
    account: AccountRecord,
    params: CancelOrderParams,
  ): Promise<{ latencyMs: number }> {
    const t0 = Date.now();
    this.dryRunRepo.cancelOpenOrder(
      account.id,
      params.orderId,
      account.buyFeeBps,
    );
    return { latencyMs: Math.max(1, Date.now() - t0) };
  }

  async listAutoOrders(account: AccountRecord): Promise<NativeAutoOrder[]> {
    return this.dryRunRepo.listActiveAutoOrders(account.id).map((ao) => ({
      autoOrderId: ao.id,
      accountId: ao.accountId,
      accountLabel: account.label,
      symbol: ao.symbol,
      side: ao.side,
      triggerCondition: ao.triggerCondition,
      triggerPrice: ao.triggerPrice,
      orderPrice: ao.orderPrice,
      lots: ao.lots,
      status: ao.status,
      createdAt: ao.createdAt,
      source: 'DRY_RUN_SIM',
    }));
  }

  async createAutoOrder(
    account: AccountRecord,
    params: CreateAutoOrderParams,
  ): Promise<{ autoOrderId: string; latencyMs: number }> {
    const t0 = Date.now();
    const row = this.dryRunRepo.createAutoOrder(account.id, params);
    return {
      autoOrderId: row.id,
      latencyMs: Math.max(1, Date.now() - t0),
    };
  }

  async cancelAutoOrder(
    account: AccountRecord,
    params: CancelAutoOrderParams,
  ): Promise<{ latencyMs: number }> {
    const t0 = Date.now();
    this.dryRunRepo.cancelAutoOrder(account.id, params.autoOrderId);
    return { latencyMs: Math.max(1, Date.now() - t0) };
  }
}

function toNum(v: unknown, fallback = 0): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const cleaned = v.replace(/,/g, '').trim();
    const n = Number(cleaned);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

function extractArray(data: unknown, hintPath?: string): unknown[] {
  const fromHint = hintPath ? getByPath(data, hintPath) : undefined;
  if (Array.isArray(fromHint)) return fromHint;
  if (Array.isArray(data)) return data;
  const d = getByPath(data, 'data');
  if (Array.isArray(d)) return d;
  const r = getByPath(data, 'data.result');
  if (Array.isArray(r)) return r;
  return [];
}

export class LiveStockbitAdapter implements IStockbitAdapter {
  constructor(
    private readonly accountsRepo: AccountsRepo,
    private readonly endpointsRepo: EndpointsRepo,
    private readonly sessionManager: SessionManager,
    private readonly networkObserver: NetworkObserver,
    private readonly originTracker: ControllerOriginTracker,
  ) {}

  private pickMarketFeedAccount(): AccountRecord {
    const all = this.accountsRepo.list();
    const open = all.filter((a) => this.sessionManager.isOpen(a.id));
    const feed = open.find((a) => a.isMarketFeed);
    if (feed) return feed;

    const tradingReady = open.find(
      (a) => this.sessionManager.getRuntimeStatus(a.id).authState === 'TRADING_READY',
    );
    if (tradingReady) return tradingReady;

    const dataReady = open.find(
      (a) => this.sessionManager.getRuntimeStatus(a.id).authState === 'DATA_ONLY',
    );
    if (dataReady) return dataReady;

    if (open[0]) return open[0];
    throw new Error('No open Chrome profile available for Exodus market data');
  }

  private requireBoundEndpoint(action: EndpointAction): EndpointBinding {
    const binding = this.endpointsRepo.getByAction(action);
    if (!binding) {
      throw new Error(`Endpoint "${action}" is not bound yet. Bind it in Endpoint Inspector.`);
    }
    return binding;
  }

  private async callBoundEndpoint(
    account: AccountRecord,
    binding: EndpointBinding,
    vars: Record<string, string | number> = {},
  ): Promise<{ data: unknown; status: number; latencyMs: number }> {
    const page = this.sessionManager.getPage(account.id);
    if (!page) {
      throw new Error(`Chrome window for "${account.label}" is not open.`);
    }

    const url = resolveBoundUrl(binding.host, binding.urlTemplate, vars);
    const headers = this.networkObserver.getInMemoryHeadersForHost(
      account.id,
      binding.host,
    );
    const body =
      binding.method !== 'GET' && binding.bodyTemplate
        ? renderBodyTemplate(binding.bodyTemplate, vars)
        : undefined;

    const res = await executeInPageFetch(
      account.id,
      page,
      this.originTracker,
      {
        url,
        method: binding.method,
        headers,
        body,
      },
    );

    if (
      binding.host.includes('carina') &&
      (res.status === 401 || res.status === 403)
    ) {
      this.sessionManager.handleAuthPatch(account.id, {
        authState: 'DATA_ONLY',
        carinaJwtExp: null,
      });
      this.sessionManager.handlePinLockedWarning(account.id);
      throw new TradingPinLockedError(account.label);
    }

    if (!res.ok) {
      const msg =
        (getByPath(res.data, 'message') as string | undefined) ??
        `HTTP ${res.status} from ${binding.host}`;
      throw new Error(msg);
    }

    return {
      data: res.data,
      status: res.status,
      latencyMs: res.latencyMs,
    };
  }

  async getQuote(
    symbol: string,
    options?: { isFca?: boolean },
  ): Promise<MarketQuote> {
    const clean = symbol.trim().toUpperCase();
    const account = this.pickMarketFeedAccount();
    const binding = this.requireBoundEndpoint('exodus.quote');
    const { data } = await this.callBoundEndpoint(account, binding, {
      symbol: clean,
    });

    const hints = binding.responsePathHints;
    const lastPrice = toNum(
      getByPath(data, hints.lastPrice) ??
        getByPath(data, 'data.lastprice') ??
        getByPath(data, 'data.last') ??
        getByPath(data, 'data.close'),
    );
    const prevClose = toNum(
      getByPath(data, hints.prevClose) ??
        getByPath(data, 'data.previous') ??
        getByPath(data, 'data.prev_close') ??
        lastPrice,
    );
    const change = lastPrice - prevClose;
    const changePercent = prevClose > 0 ? (change / prevClose) * 100 : 0;

    return {
      symbol: clean,
      lastPrice,
      prevClose,
      change,
      changePercent,
      high: toNum(getByPath(data, hints.high) ?? getByPath(data, 'data.high'), lastPrice),
      low: toNum(getByPath(data, hints.low) ?? getByPath(data, 'data.low'), lastPrice),
      volumeLots: toNum(
        getByPath(data, hints.volumeLots) ?? getByPath(data, 'data.volume'),
      ),
      isFca: options?.isFca ?? false,
      updatedAt: new Date().toISOString(),
      source: 'EXODUS_LIVE',
    };
  }

  async getOrderbook(
    symbol: string,
    options?: { isFca?: boolean },
  ): Promise<OrderbookSnapshot> {
    const clean = symbol.trim().toUpperCase();
    const account = this.pickMarketFeedAccount();
    const binding = this.requireBoundEndpoint('exodus.orderbook');
    const { data } = await this.callBoundEndpoint(account, binding, {
      symbol: clean,
    });

    const hints = binding.responsePathHints;
    const rawBids = extractArray(
      data,
      hints.bids ?? 'data.bid',
    );
    const rawOffers = extractArray(
      data,
      hints.offers ?? 'data.offer',
    );

    const parseLevels = (arr: unknown[]): OrderbookLevel[] =>
      arr
        .map((row) => {
          const r = row as Record<string, unknown>;
          return {
            price: toNum(r.price ?? r.bid_price ?? r.offer_price),
            lots: toNum(r.volume ?? r.lots ?? r.lot ?? r.qty),
            queueCount:
              r.que_num !== undefined
                ? toNum(r.que_num)
                : r.queue !== undefined
                  ? toNum(r.queue)
                  : undefined,
          };
        })
        .filter((l) => l.price > 0)
        .slice(0, 10);

    const bids = parseLevels(rawBids);
    const offers = parseLevels(rawOffers);
    const lastPrice = toNum(
      getByPath(data, hints.lastPrice) ??
        getByPath(data, 'data.lastprice') ??
        bids[0]?.price ??
        offers[0]?.price,
    );
    const prevClose = toNum(
      getByPath(data, hints.prevClose) ??
        getByPath(data, 'data.previous') ??
        lastPrice,
    );

    void options;
    return {
      symbol: clean,
      lastPrice,
      prevClose,
      bids,
      offers,
      updatedAt: new Date().toISOString(),
      source: 'EXODUS_LIVE',
    };
  }

  async getAccountBalance(
    account: AccountRecord,
    overrideBinding?: {
      host: string;
      urlTemplate: string;
      responsePathHints: Record<string, string>;
    },
  ): Promise<AccountBalance> {
    const effectiveBinding: EndpointBinding = overrideBinding
      ? {
          action: 'carina.cash',
          host: overrideBinding.host,
          method: 'GET',
          urlTemplate: overrideBinding.urlTemplate,
          requiredHeaders: ['authorization'],
          bodyTemplate: null,
          responsePathHints: overrideBinding.responsePathHints,
          sampleStatus: null,
          verifiedAt: null,
          notes: '',
          updatedAt: '',
        }
      : this.requireBoundEndpoint('carina.cash');

    const { data } = await this.callBoundEndpoint(account, effectiveBinding);
    const hints = effectiveBinding.responsePathHints;

    const parsedFromHint = (hintPath: string | undefined): number | undefined => {
      if (!hintPath) return undefined;
      return parseStockbitMoney(getByPath(data, hintPath))?.value;
    };

    const legacyNum = (...paths: string[]): number | undefined => {
      for (const p of paths) {
        const raw = getByPath(data, p);
        if (raw !== undefined && raw !== null) {
          const parsed = parseStockbitMoney(raw);
          if (parsed) return parsed.value;
          const n = toNum(raw, -1);
          if (n >= 0) return Math.round(n);
        }
      }
      return undefined;
    };

    const extracted = extractRdnFromPayload(data, {
      host: effectiveBinding.host,
      path: effectiveBinding.urlTemplate,
    });

    const rdnCashIdr =
      parsedFromHint(hints.rdnCash) ??
      extracted?.rdnCashIdr ??
      legacyNum('data.rdn_balance', 'data.cash', 'data.available_cash') ??
      0;
    const buyingPowerIdr =
      parsedFromHint(hints.buyingPower) ??
      extracted?.buyingPowerIdr ??
      legacyNum('data.buying_power', 'data.trading_limit') ??
      rdnCashIdr;
    const portfolioValueIdr =
      parsedFromHint(hints.portfolioValue) ??
      extracted?.portfolioValueIdr ??
      legacyNum('data.portfolio_value') ??
      0;
    const totalEquityIdr =
      parsedFromHint(hints.totalEquity) ??
      extracted?.totalEquityIdr ??
      rdnCashIdr + portfolioValueIdr;

    return {
      accountId: account.id,
      rdnCashIdr,
      buyingPowerIdr,
      portfolioValueIdr,
      totalEquityIdr,
      updatedAt: new Date().toISOString(),
      source: 'CARINA_LIVE',
    };
  }

  async getAccountHoldings(account: AccountRecord): Promise<AccountHolding[]> {
    const binding = this.requireBoundEndpoint('carina.portfolio');
    const { data } = await this.callBoundEndpoint(account, binding);
    const list = extractArray(
      data,
      binding.responsePathHints.items ?? 'data.result',
    );

    return list
      .map((item): AccountHolding | null => {
        const r = item as Record<string, unknown>;
        const symbol = String(
          r.symbol ?? r.stock_code ?? r.ticker ?? '',
        ).toUpperCase();
        if (!symbol) return null;

        const totalLots = toNum(r.total_lot ?? r.lot ?? r.lots ?? r.qty_lot);
        const availableLots = toNum(
          r.available_lot ?? r.avail_lot ?? r.sellable_lot ?? totalLots,
        );
        const avgPrice = toNum(r.avg_price ?? r.average_price ?? r.buy_price);
        const lastPrice = toNum(r.last_price ?? r.price ?? r.market_price ?? avgPrice);
        const marketValueIdr = totalLots * SHARES_PER_LOT * lastPrice;
        const costIdr = totalLots * SHARES_PER_LOT * avgPrice;
        const unrealizedPnlIdr = Math.round(marketValueIdr - costIdr);
        const unrealizedPnlPct = costIdr > 0 ? (unrealizedPnlIdr / costIdr) * 100 : 0;

        return {
          accountId: account.id,
          accountLabel: account.label,
          symbol,
          totalLots,
          availableLots,
          avgPrice,
          lastPrice,
          marketValueIdr,
          unrealizedPnlIdr,
          unrealizedPnlPct,
        };
      })
      .filter((x): x is AccountHolding => x !== null && x.totalLots > 0);
  }

  async getOpenOrders(account: AccountRecord): Promise<BrokerOrder[]> {
    const binding = this.requireBoundEndpoint('carina.open_orders');
    const { data } = await this.callBoundEndpoint(account, binding);
    const list = extractArray(
      data,
      binding.responsePathHints.items ?? 'data.orders',
    );

    return list
      .map((item): BrokerOrder | null => {
        const r = item as Record<string, unknown>;
        const orderId = String(r.order_id ?? r.orderId ?? r.id ?? '');
        const symbol = String(r.symbol ?? r.stock_code ?? '').toUpperCase();
        if (!orderId || !symbol) return null;

        const sideRaw = String(r.side ?? r.action ?? r.order_type ?? 'BUY').toUpperCase();
        const side: 'BUY' | 'SELL' = sideRaw.includes('SELL') ? 'SELL' : 'BUY';
        const statusRaw = String(r.status ?? 'OPEN').toUpperCase();
        const status: BrokerOrder['status'] =
          statusRaw.includes('PART')
            ? 'PARTIAL'
            : statusRaw.includes('MATCH') || statusRaw.includes('FILL')
              ? 'MATCHED'
              : statusRaw.includes('CANCEL')
                ? 'CANCELLED'
                : statusRaw.includes('REJECT')
                  ? 'REJECTED'
                  : 'OPEN';

        return {
          orderId,
          accountId: account.id,
          accountLabel: account.label,
          symbol,
          side,
          price: toNum(r.price ?? r.order_price),
          lots: toNum(r.lot ?? r.lots ?? r.qty),
          filledLots: toNum(r.filled_lot ?? r.matched_lot ?? 0),
          status,
          createdAt: String(r.created_at ?? new Date().toISOString()),
          updatedAt: String(r.updated_at ?? new Date().toISOString()),
          source: 'CARINA_LIVE',
        };
      })
      .filter((x): x is BrokerOrder => x !== null && (x.status === 'OPEN' || x.status === 'PARTIAL'));
  }

  async placeOrder(
    account: AccountRecord,
    params: PlaceOrderParams,
  ): Promise<PlaceOrderOutcome> {
    const action: EndpointAction =
      params.side === 'BUY' ? 'carina.place_buy' : 'carina.place_sell';
    const binding = this.requireBoundEndpoint(action);
    if (!binding.verifiedAt) {
      throw new Error(`Endpoint ${action} is not verified yet.`);
    }

    const { data, latencyMs } = await this.callBoundEndpoint(account, binding, {
      symbol: params.symbol,
      side: params.side,
      price: params.price,
      lots: params.lots,
      lot: params.lots,
      qty: params.lots * SHARES_PER_LOT,
    });

    const hints = binding.responsePathHints;
    const brokerOrderId = String(
      getByPath(data, hints.orderId) ??
        getByPath(data, 'data.order_id') ??
        getByPath(data, 'data.orderId') ??
        getByPath(data, 'data.id') ??
        `live-${Date.now()}`,
    );

    return {
      brokerOrderId,
      status: 'OPEN',
      latencyMs,
    };
  }

  async amendOrder(
    account: AccountRecord,
    params: AmendOrderParams,
  ): Promise<{ latencyMs: number }> {
    const binding = this.requireBoundEndpoint('carina.amend_order');
    if (!binding.verifiedAt) {
      throw new Error('Endpoint carina.amend_order is not verified yet.');
    }

    const { latencyMs } = await this.callBoundEndpoint(account, binding, {
      orderId: params.orderId,
      order_id: params.orderId,
      symbol: params.symbol,
      side: params.side,
      price: params.newPrice,
      lots: params.newLots,
      lot: params.newLots,
    });
    return { latencyMs };
  }

  async cancelOrder(
    account: AccountRecord,
    params: CancelOrderParams,
  ): Promise<{ latencyMs: number }> {
    const binding = this.requireBoundEndpoint('carina.cancel_order');
    if (!binding.verifiedAt) {
      throw new Error('Endpoint carina.cancel_order is not verified yet.');
    }

    const { latencyMs } = await this.callBoundEndpoint(account, binding, {
      orderId: params.orderId,
      order_id: params.orderId,
      symbol: params.symbol,
    });
    return { latencyMs };
  }

  async listAutoOrders(account: AccountRecord): Promise<NativeAutoOrder[]> {
    const binding = this.requireBoundEndpoint('carina.list_auto_orders');
    const { data } = await this.callBoundEndpoint(account, binding);
    const list = extractArray(
      data,
      binding.responsePathHints.items ?? 'data.orders',
    );

    return list
      .map((item): NativeAutoOrder | null => {
        const r = item as Record<string, unknown>;
        const autoOrderId = String(
          r.auto_order_id ?? r.order_id ?? r.id ?? '',
        );
        const symbol = String(r.symbol ?? r.stock_code ?? '').toUpperCase();
        if (!autoOrderId || !symbol) return null;

        const sideRaw = String(r.side ?? r.action ?? 'SELL').toUpperCase();
        const side: 'BUY' | 'SELL' = sideRaw.includes('BUY') ? 'BUY' : 'SELL';
        const condRaw = String(
          r.condition ?? r.trigger_condition ?? r.operator ?? 'GTE',
        ).toUpperCase();
        const triggerCondition: 'GTE' | 'LTE' =
          condRaw.includes('LT') || condRaw.includes('<=') ? 'LTE' : 'GTE';

        return {
          autoOrderId,
          accountId: account.id,
          accountLabel: account.label,
          symbol,
          side,
          triggerCondition,
          triggerPrice: toNum(r.trigger_price ?? r.condition_price),
          orderPrice: toNum(r.order_price ?? r.price ?? r.trigger_price),
          lots: toNum(r.lot ?? r.lots ?? r.qty),
          status: 'ACTIVE',
          createdAt: String(r.created_at ?? new Date().toISOString()),
          source: 'CARINA_LIVE',
        };
      })
      .filter((x): x is NativeAutoOrder => x !== null);
  }

  async createAutoOrder(
    account: AccountRecord,
    params: CreateAutoOrderParams,
  ): Promise<{ autoOrderId: string; latencyMs: number }> {
    const binding = this.requireBoundEndpoint('carina.create_auto_order');
    if (!binding.verifiedAt) {
      throw new Error('Endpoint carina.create_auto_order is not verified yet.');
    }

    const { data, latencyMs } = await this.callBoundEndpoint(account, binding, {
      symbol: params.symbol,
      side: params.side,
      condition: params.triggerCondition,
      triggerCondition: params.triggerCondition,
      triggerPrice: params.triggerPrice,
      trigger_price: params.triggerPrice,
      orderPrice: params.orderPrice,
      order_price: params.orderPrice,
      price: params.orderPrice,
      lots: params.lots,
      lot: params.lots,
      qty: params.lots * SHARES_PER_LOT,
    });

    const hints = binding.responsePathHints;
    const autoOrderId = String(
      getByPath(data, hints.autoOrderId) ??
        getByPath(data, hints.orderId) ??
        getByPath(data, 'data.auto_order_id') ??
        getByPath(data, 'data.order_id') ??
        getByPath(data, 'data.id') ??
        `live-ao-${Date.now()}`,
    );

    return { autoOrderId, latencyMs };
  }

  async cancelAutoOrder(
    account: AccountRecord,
    params: CancelAutoOrderParams,
  ): Promise<{ latencyMs: number }> {
    const binding = this.requireBoundEndpoint('carina.cancel_auto_order');
    if (!binding.verifiedAt) {
      throw new Error('Endpoint carina.cancel_auto_order is not verified yet.');
    }

    const { latencyMs } = await this.callBoundEndpoint(account, binding, {
      autoOrderId: params.autoOrderId,
      auto_order_id: params.autoOrderId,
      orderId: params.autoOrderId,
      order_id: params.autoOrderId,
      symbol: params.symbol,
    });
    return { latencyMs };
  }
}
