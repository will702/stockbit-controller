import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Eye,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { motion } from 'motion/react';
import {
  computeAccountOrderSize,
  getIdxTickSize,
  isValidIdxPrice,
  snapToIdxTick,
  stepIdxTick,
  type BuySizingMode,
  type SellSizingMode,
  type TpSlExecutionMode,
} from '@stockbit-controller/shared';
import { cn } from '../lib/cn';
import { formatCompactIdr, formatIdr, formatLots, formatNumber } from '../lib/format';
import {
  useControllerStore,
  type TicketDraftSeed,
} from '../stores/useControllerStore';
import { Badge, StatusDot } from './ui/Badge';
import { Button } from './ui/Button';
import { INPUT_CLASS, INPUT_SURFACE, Panel, SELECT_CLASS } from './ui/Panel';

const QUICK_TICKERS = ['BBCA', 'BBRI', 'BMRI', 'TLKM', 'ASII', 'BREN'];

/** Multi-account order ticket with Stockbit live depth orderbook, spring BUY/SELL switcher, and tactile neomorphic controls. */
export function OrderTicket({
  externalTickerRequest,
}: {
  externalTickerRequest?: TicketDraftSeed | null;
}) {
  const accounts = useControllerStore((s) => s.accounts);
  const groups = useControllerStore((s) => s.groups);
  const market = useControllerStore((s) => s.market);
  const portfolio = useControllerStore((s) => s.portfolio);
  const system = useControllerStore((s) => s.system);
  const busyIds = useControllerStore((s) => s.busyIds);
  const watchSymbol = useControllerStore((s) => s.watchSymbol);
  const previewOrder = useControllerStore((s) => s.previewOrder);
  const setPendingAutoAttachTpSl = useControllerStore(
    (s) => s.setPendingAutoAttachTpSl,
  );
  const setActiveTab = useControllerStore((s) => s.setActiveTab);

  const [symbolInput, setSymbolInput] = useState('BBCA');
  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [priceInput, setPriceInput] = useState('9650');
  const [priceTouched, setPriceTouched] = useState(false);
  const [isFca, setIsFca] = useState(false);

  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const [buyKind, setBuyKind] = useState<BuySizingMode['kind']>(
    'PERCENT_BUYING_POWER',
  );
  const [sellKind, setSellKind] = useState<SellSizingMode['kind']>(
    'PERCENT_HOLDINGS',
  );
  const [paramValue, setParamValue] = useState('25');

  const [attachTpSl, setAttachTpSl] = useState(false);
  const [attachMode, setAttachMode] = useState<TpSlExecutionMode>(
    'HYBRID_FAILSAFE',
  );
  const [attachTpPct, setAttachTpPct] = useState('5');
  const [attachSlPct, setAttachSlPct] = useState('3');
  const [attachTrailPct, setAttachTrailPct] = useState('');

  // Auto-select all accounts initially when accounts load
  useEffect(() => {
    if (accounts.length > 0 && selectedAccountIds.length === 0) {
      setSelectedAccountIds(accounts.map((a) => a.id));
    }
  }, [accounts, selectedAccountIds.length]);

  // Sync external ticker requests (Position Matrix, Command Palette, Sizing Lab)
  useEffect(() => {
    if (!externalTickerRequest) return;
    setSymbolInput(externalTickerRequest.symbol);
    if (externalTickerRequest.side) {
      setSide(externalTickerRequest.side);
    }
    if (externalTickerRequest.price && externalTickerRequest.price > 0) {
      setPriceInput(String(externalTickerRequest.price));
      setPriceTouched(true);
    } else {
      setPriceTouched(false);
    }
    void watchSymbol(externalTickerRequest.symbol);
  }, [externalTickerRequest, watchSymbol]);

  // Keep price aligned to watched ticker when user hasn't manually overridden it
  useEffect(() => {
    if (market?.quote && !priceTouched) {
      setPriceInput(String(market.quote.lastPrice));
    }
  }, [market?.quote?.symbol, market?.quote?.lastPrice, priceTouched]);

  const quote = market?.quote ?? null;
  const orderbook = market?.orderbook ?? null;
  const activeSymbol = quote?.symbol ?? symbolInput;
  const isDryRun = system?.tradingMode !== 'LIVE';

  const numericPrice = Math.max(1, Math.round(Number(priceInput) || 0));
  const tickSize = getIdxTickSize(numericPrice, { isFca });
  const priceValid = isValidIdxPrice(numericPrice, { isFca });
  const snappedPrice = snapToIdxTick(numericPrice, 'nearest', { isFca });

  // Orderbook depth metrics & spread
  const obMetrics = useMemo(() => {
    const bids = orderbook?.bids ?? [];
    const offers = orderbook?.offers ?? [];
    const len = Math.min(Math.max(bids.length, offers.length, 6), 10);
    const rows = Array.from({ length: len }, (_, idx) => ({
      bid: bids[idx],
      offer: offers[idx],
    }));
    const maxLevelLots = Math.max(
      1,
      ...bids.slice(0, len).map((b) => b.lots),
      ...offers.slice(0, len).map((o) => o.lots),
    );
    const totalBidLots = bids.slice(0, len).reduce((s, b) => s + b.lots, 0);
    const totalOfferLots = offers.slice(0, len).reduce((s, o) => s + o.lots, 0);
    const totalVol = Math.max(1, totalBidLots + totalOfferLots);
    const bidPct = Math.round((totalBidLots / totalVol) * 100);
    const bestBid = bids[0]?.price ?? null;
    const bestOffer = offers[0]?.price ?? null;
    const spread =
      bestBid !== null && bestOffer !== null ? bestOffer - bestBid : null;

    return {
      rows,
      maxLevelLots,
      totalBidLots,
      totalOfferLots,
      bidPct,
      offerPct: 100 - bidPct,
      bestBid,
      bestOffer,
      spread,
    };
  }, [orderbook]);

  // Per-account live cash & held lots for activeSymbol
  const balanceMap = useMemo(
    () => new Map((portfolio?.balances ?? []).map((b) => [b.accountId, b])),
    [portfolio?.balances],
  );
  const heldLotsMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const h of portfolio?.holdings ?? []) {
      if (h.symbol === activeSymbol) {
        map.set(h.accountId, h.availableLots);
      }
    }
    return map;
  }, [portfolio?.holdings, activeSymbol]);

  const currentSizingMode: BuySizingMode | SellSizingMode = useMemo(() => {
    const val = Math.max(0.01, Number(paramValue) || 1);
    if (side === 'BUY') {
      switch (buyKind) {
        case 'FIXED_LOTS':
          return { kind: 'FIXED_LOTS', lots: Math.max(1, Math.floor(val)) };
        case 'PERCENT_BUYING_POWER':
          return { kind: 'PERCENT_BUYING_POWER', percent: Math.min(100, val) };
        case 'FIXED_RUPIAH':
          return { kind: 'FIXED_RUPIAH', amountIdr: val };
        case 'ACCOUNT_MULTIPLIER':
          return { kind: 'ACCOUNT_MULTIPLIER', baseLots: val };
      }
    }
    switch (sellKind) {
      case 'FIXED_LOTS':
        return { kind: 'FIXED_LOTS', lots: Math.max(1, Math.floor(val)) };
      case 'PERCENT_HOLDINGS':
        return { kind: 'PERCENT_HOLDINGS', percent: Math.min(100, val) };
      case 'ALL_AVAILABLE':
        return { kind: 'ALL_AVAILABLE' };
    }
  }, [side, buyKind, sellKind, paramValue]);

  // Live client-side estimate across selected accounts
  const liveEstimate = useMemo(() => {
    const selected = accounts.filter((a) => selectedAccountIds.includes(a.id));
    if (selected.length === 0) {
      return { selectedCount: 0, eligibleCount: 0, totalLots: 0, totalNetIdr: 0 };
    }
    const execPrice = priceValid ? numericPrice : snappedPrice;
    let eligibleCount = 0;
    let totalLots = 0;
    let totalNetIdr = 0;

    for (const acc of selected) {
      const bal = balanceMap.get(acc.id);
      const heldLots = heldLotsMap.get(acc.id) ?? 0;
      const res = computeAccountOrderSize(
        {
          id: acc.id,
          label: acc.label,
          buyingPowerIdr: bal?.buyingPowerIdr ?? 0,
          availableLots: heldLots,
          defaultMultiplier: acc.defaultMultiplier,
          buyFeeBps: acc.buyFeeBps,
          sellFeeBps: acc.sellFeeBps,
          maxOrderIdr: acc.maxOrderIdr,
          isTradingReady: isDryRun || acc.runtime.authState === 'TRADING_READY',
        },
        side,
        execPrice,
        currentSizingMode,
        { isFca },
      );
      if (res.eligible) {
        eligibleCount += 1;
        totalLots += res.lots;
        totalNetIdr += res.netIdr;
      }
    }
    return {
      selectedCount: selected.length,
      eligibleCount,
      totalLots,
      totalNetIdr,
    };
  }, [
    accounts,
    selectedAccountIds,
    priceValid,
    numericPrice,
    snappedPrice,
    balanceMap,
    heldLotsMap,
    isDryRun,
    side,
    currentSizingMode,
    isFca,
  ]);

  const handleLoadSymbol = (sym: string) => {
    const clean = sym.trim().toUpperCase();
    if (!clean) return;
    setSymbolInput(clean);
    setPriceTouched(false);
    void watchSymbol(clean);
  };

  const handleStepPrice = (steps: number) => {
    setPriceTouched(true);
    const next = stepIdxTick(numericPrice, steps, { isFca });
    setPriceInput(String(next));
  };

  const toggleAccount = (id: string) => {
    setSelectedAccountIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handlePreview = async () => {
    const finalPrice = priceValid ? numericPrice : snappedPrice;
    if (!priceValid) {
      setPriceInput(String(finalPrice));
    }

    if (side === 'BUY' && attachTpSl) {
      setPendingAutoAttachTpSl({
        mode: attachMode,
        tpPercent: Number(attachTpPct) || undefined,
        slPercent: Number(attachSlPct) || undefined,
        trailingPercent: Number(attachTrailPct) || undefined,
        sellPercent: 100,
        orderSlippageTicks: 1,
      });
    } else {
      setPendingAutoAttachTpSl(null);
    }

    await previewOrder({
      symbol: activeSymbol,
      side,
      price: finalPrice,
      isFca,
      targetAccountIds: selectedAccountIds,
      sizingMode: currentSizingMode,
      notes: '',
    });
  };

  const previewBusy = Boolean(busyIds['preview-order']);

  const presetChips: Array<{ label: string; value: string }> =
    (side === 'BUY' && buyKind === 'PERCENT_BUYING_POWER') ||
    (side === 'SELL' && sellKind === 'PERCENT_HOLDINGS')
      ? [
          { label: '10%', value: '10' },
          { label: '25%', value: '25' },
          { label: '50%', value: '50' },
          { label: '75%', value: '75' },
          { label: '100%', value: '100' },
        ]
      : side === 'BUY' && buyKind === 'FIXED_RUPIAH'
        ? [
            { label: '5M', value: '5000000' },
            { label: '10M', value: '10000000' },
            { label: '25M', value: '25000000' },
            { label: '50M', value: '50000000' },
          ]
        : (side === 'BUY' && buyKind === 'FIXED_LOTS') ||
            (side === 'SELL' && sellKind === 'FIXED_LOTS')
          ? [
              { label: '5L', value: '5' },
              { label: '10L', value: '10' },
              { label: '25L', value: '25' },
              { label: '50L', value: '50' },
              { label: '100L', value: '100' },
            ]
          : [];

  return (
    <div className="space-y-3.5">
      {/* Ticker, Quote & Depth Orderbook Card */}
      <Panel className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleLoadSymbol(symbolInput);
            }}
            className="flex items-center gap-1.5"
          >
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-ink-muted absolute left-3 top-2 pointer-events-none" />
              <input
                type="text"
                aria-label="Ticker symbol"
                value={symbolInput}
                onChange={(e) => setSymbolInput(e.target.value.toUpperCase())}
                placeholder="TICKER"
                className={cn(
                  INPUT_SURFACE,
                  'w-28 pl-8 font-mono font-semibold uppercase',
                )}
              />
            </div>
            <Button type="submit" variant="secondary" size="sm">
              Load
            </Button>
          </form>

          <div className="flex flex-wrap items-center gap-1">
            {QUICK_TICKERS.map((sym) => (
              <button
                type="button"
                key={sym}
                onClick={() => handleLoadSymbol(sym)}
                className={cn(
                  'rounded-full px-2.5 py-1 text-[10px] font-mono font-semibold cursor-pointer transition-all active:scale-[0.97]',
                  activeSymbol === sym
                    ? 'bg-buy-solid text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.24)]'
                    : 'neo-raised text-ink-secondary hover:text-ink',
                )}
              >
                {sym}
              </button>
            ))}
          </div>
        </div>

        {/* Live Quote Summary Strip (Stockbit Fidelity) */}
        {quote && (
          <div className="neo-well flex items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 font-mono tabular-nums">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-lg font-bold text-ink tracking-[-0.025em]">
                  {quote.symbol}
                </span>
                <Badge tone={quote.source === 'EXODUS_LIVE' ? 'buy' : 'warn'}>
                  {quote.source === 'EXODUS_LIVE' ? 'EXODUS LIVE' : 'DRY-RUN SIM'}
                </Badge>
              </div>
              <div className="text-[10px] text-ink-muted mt-0.5">
                H {formatNumber(quote.high)} · L {formatNumber(quote.low)} · Prev{' '}
                {formatNumber(quote.prevClose)}
              </div>
            </div>

            <div className="text-right">
              <div className="text-lg font-bold text-ink tracking-[-0.025em]">
                {formatIdr(quote.lastPrice)}
              </div>
              <div
                className={cn(
                  'text-[11px] inline-flex items-center justify-end gap-0.5 font-semibold',
                  quote.change > 0
                    ? 'text-buy'
                    : quote.change < 0
                      ? 'text-sell'
                      : 'text-ink-muted',
                )}
              >
                {quote.change > 0 && <ArrowUp className="h-3 w-3" />}
                {quote.change < 0 && <ArrowDown className="h-3 w-3" />}
                {quote.change >= 0 ? '+' : ''}
                {quote.change} ({quote.changePercent >= 0 ? '+' : ''}
                {quote.changePercent.toFixed(2)}%)
              </div>
            </div>
          </div>
        )}

        {/* Bid/Offer Imbalance + Clickable 10-Level Depth Orderbook */}
        <div className="neo-well rounded-xl overflow-hidden">
          <div className="flex items-center justify-between gap-2 border-b border-border-hairline bg-surface-elevated/70 px-3 py-2 text-[10px] font-mono tabular-nums">
            <span className="text-buy font-semibold">
              Bid {obMetrics.bidPct}%
            </span>
            <div className="flex-1 max-w-[140px] h-1.5 rounded-full bg-sell/25 overflow-hidden flex">
              <div
                className="h-full bg-buy-solid transition-[width] duration-200"
                style={{ width: `${obMetrics.bidPct}%` }}
              />
            </div>
            <span className="text-ink-muted">
              Spread{' '}
              <span className="text-ink font-semibold">
                {obMetrics.spread !== null ? formatIdr(obMetrics.spread) : '—'}
              </span>
            </span>
            <span className="text-sell font-semibold">
              Offer {obMetrics.offerPct}%
            </span>
          </div>

          <div className="grid grid-cols-4 border-b border-border-hairline bg-surface-subtle px-3 py-1.5 text-[10px] font-mono font-medium uppercase tracking-wider text-ink-muted">
            <span className="text-right pr-2">Bid Lots</span>
            <span className="text-right pr-2">Bid</span>
            <span className="pl-2">Offer</span>
            <span className="text-right">Offer Lots</span>
          </div>

          <div className="divide-y divide-border-hairline/70 max-h-44 overflow-y-auto bg-surface text-[11px] font-mono tabular-nums">
            {obMetrics.rows.map((row, idx) => {
              const bidRatio = row.bid
                ? Math.min(1, row.bid.lots / obMetrics.maxLevelLots)
                : 0;
              const offerRatio = row.offer
                ? Math.min(1, row.offer.lots / obMetrics.maxLevelLots)
                : 0;
              const bidMatch = row.bid && row.bid.price === numericPrice;
              const offerMatch = row.offer && row.offer.price === numericPrice;

              return (
                <div key={idx} className="grid grid-cols-4">
                  <button
                    type="button"
                    disabled={!row.bid}
                    onClick={() => {
                      if (!row.bid) return;
                      setPriceTouched(true);
                      setPriceInput(String(row.bid.price));
                    }}
                    className={cn(
                      'relative col-span-2 grid grid-cols-2 px-3 py-1.5 hover:bg-buy/8 text-right cursor-pointer disabled:opacity-30 overflow-hidden transition-colors',
                      bidMatch && 'ring-1 ring-inset ring-buy/60 bg-buy/8',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 right-0 w-full bg-buy-solid/12 origin-right transition-transform duration-150"
                      style={{ transform: `scaleX(${bidRatio})` }}
                    />
                    <span className="relative text-ink-secondary pr-2">
                      {row.bid ? formatNumber(row.bid.lots) : '—'}
                    </span>
                    <span className="relative text-buy font-semibold pr-2">
                      {row.bid ? formatNumber(row.bid.price) : '—'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={!row.offer}
                    onClick={() => {
                      if (!row.offer) return;
                      setPriceTouched(true);
                      setPriceInput(String(row.offer.price));
                    }}
                    className={cn(
                      'relative col-span-2 grid grid-cols-2 px-3 py-1.5 hover:bg-sell/8 border-l border-border-hairline/70 cursor-pointer disabled:opacity-30 overflow-hidden transition-colors',
                      offerMatch && 'ring-1 ring-inset ring-sell/60 bg-sell/8',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 left-0 w-full bg-sell/12 origin-left transition-transform duration-150"
                      style={{ transform: `scaleX(${offerRatio})` }}
                    />
                    <span className="relative text-sell font-semibold text-left">
                      {row.offer ? formatNumber(row.offer.price) : '—'}
                    </span>
                    <span className="relative text-ink-secondary text-right">
                      {row.offer ? formatNumber(row.offer.lots) : '—'}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </Panel>

      {/* Multi-Account Order Entry Ticket */}
      <Panel className="p-4 space-y-3.5 text-xs">
        {/* Buy / Sell Spring Segmented Switcher */}
        <div className="neo-well grid grid-cols-2 gap-1 rounded-xl p-1">
          {(['BUY', 'SELL'] as const).map((tabSide) => {
            const active = side === tabSide;
            return (
              <button
                key={tabSide}
                type="button"
                onClick={() => setSide(tabSide)}
                className={cn(
                  'relative rounded-lg py-2 text-xs font-semibold cursor-pointer transition-colors active:scale-[0.98]',
                  active
                    ? 'text-white'
                    : 'text-ink-secondary hover:text-ink',
                )}
              >
                {active && (
                  <motion.span
                    layoutId="order-ticket-side-pill"
                    transition={{ type: 'spring', bounce: 0, duration: 0.28 }}
                    aria-hidden="true"
                    className={cn(
                      'absolute inset-0 rounded-lg',
                      tabSide === 'BUY'
                        ? 'bg-buy-solid shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_2px_8px_-2px_rgba(0,171,107,0.45)]'
                        : 'bg-sell shadow-[inset_0_1px_0_rgba(255,255,255,0.24),0_2px_8px_-2px_rgba(238,74,73,0.45)]',
                    )}
                  />
                )}
                <span className="relative z-10">
                  {tabSide} {activeSymbol}
                </span>
              </button>
            );
          })}
        </div>

        {/* Full-Width Limit Price & Quick Price Snaps */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-[11px] font-medium text-ink-secondary">
              Limit Price (IDR)
            </label>
            <div className="flex items-center gap-1.5">
              {obMetrics.bestBid && (
                <button
                  type="button"
                  onClick={() => {
                    setPriceTouched(true);
                    setPriceInput(String(obMetrics.bestBid));
                  }}
                  className="neo-raised rounded-full px-2 py-0.5 text-[10px] font-mono font-semibold text-buy hover:border-buy/45 cursor-pointer"
                >
                  Bid
                </button>
              )}
              {quote?.lastPrice && (
                <button
                  type="button"
                  onClick={() => {
                    setPriceTouched(true);
                    setPriceInput(String(quote.lastPrice));
                  }}
                  className="neo-raised rounded-full px-2 py-0.5 text-[10px] font-mono font-semibold text-ink-secondary hover:text-ink cursor-pointer"
                >
                  Last
                </button>
              )}
              {obMetrics.bestOffer && (
                <button
                  type="button"
                  onClick={() => {
                    setPriceTouched(true);
                    setPriceInput(String(obMetrics.bestOffer));
                  }}
                  className="neo-raised rounded-full px-2 py-0.5 text-[10px] font-mono font-semibold text-sell hover:border-sell/45 cursor-pointer"
                >
                  Offer
                </button>
              )}
              <label className="ml-1 flex items-center gap-1 text-[11px] text-ink-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={isFca}
                  onChange={(e) => setIsFca(e.target.checked)}
                  className="accent-accent"
                />
                FCA
              </label>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => handleStepPrice(-1)}
              title="-1 IDX tick"
              aria-label="Decrease 1 IDX tick"
              className="px-2.5"
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </Button>
            <input
              type="number"
              aria-label="Limit price in IDR"
              value={priceInput}
              onChange={(e) => {
                setPriceTouched(true);
                setPriceInput(e.target.value);
              }}
              className={cn(
                INPUT_SURFACE,
                'flex-1 font-mono text-sm font-semibold text-right tabular-nums',
              )}
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => handleStepPrice(1)}
              title="+1 IDX tick"
              aria-label="Increase 1 IDX tick"
              className="px-2.5"
            >
              <ChevronUp className="h-3.5 w-3.5" />
            </Button>
          </div>

          <div className="flex items-center justify-between text-[10px] font-mono">
            <span className="text-ink-muted">Tick Rp {tickSize}</span>
            {priceValid ? (
              <span className="text-buy font-medium">Valid IDX Tick</span>
            ) : (
              <span className="text-warn font-medium">
                Auto-snaps → {formatIdr(snappedPrice)}
              </span>
            )}
          </div>
        </div>

        {/* Full-Width Sizing Strategy + Quick Presets */}
        <div className="space-y-2 pt-2.5 border-t border-border-hairline">
          <label className="block text-[11px] font-medium text-ink-secondary">
            Sizing Strategy
          </label>
          <div className="grid grid-cols-12 gap-1.5">
            <div className="col-span-7">
              {side === 'BUY' ? (
                <select
                  aria-label="Buy sizing mode"
                  value={buyKind}
                  onChange={(e) =>
                    setBuyKind(e.target.value as BuySizingMode['kind'])
                  }
                  className={SELECT_CLASS}
                >
                  <option value="PERCENT_BUYING_POWER">% Buying Power</option>
                  <option value="FIXED_LOTS">Fixed Lots / Acc</option>
                  <option value="FIXED_RUPIAH">Fixed Rupiah / Acc</option>
                  <option value="ACCOUNT_MULTIPLIER">Multiplier (x)</option>
                </select>
              ) : (
                <select
                  aria-label="Sell sizing mode"
                  value={sellKind}
                  onChange={(e) =>
                    setSellKind(e.target.value as SellSizingMode['kind'])
                  }
                  className={SELECT_CLASS}
                >
                  <option value="PERCENT_HOLDINGS">% Held Lots</option>
                  <option value="FIXED_LOTS">Fixed Lots / Acc</option>
                  <option value="ALL_AVAILABLE">All Available (100%)</option>
                </select>
              )}
            </div>
            <div className="col-span-5">
              <input
                type="number"
                aria-label="Sizing value"
                disabled={side === 'SELL' && sellKind === 'ALL_AVAILABLE'}
                value={paramValue}
                onChange={(e) => setParamValue(e.target.value)}
                className={cn(
                  INPUT_CLASS,
                  'font-mono text-right tabular-nums font-semibold',
                )}
              />
            </div>
          </div>

          {presetChips.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {presetChips.map((chip) => {
                const active = paramValue === chip.value;
                return (
                  <button
                    type="button"
                    key={chip.value}
                    onClick={() => setParamValue(chip.value)}
                    className={cn(
                      'flex-1 min-w-[44px] rounded-lg py-1.5 text-[10px] font-mono font-semibold cursor-pointer transition-all active:scale-[0.97]',
                      active
                        ? 'border border-buy/45 bg-buy/12 text-buy'
                        : 'neo-raised text-ink-secondary hover:text-ink',
                    )}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Capacity-Aware Target Accounts & Groups */}
        <div className="neo-well rounded-xl p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="text-[11px] font-medium text-ink-secondary">
              Target Accounts ({selectedAccountIds.length}/{accounts.length})
            </span>
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => setSelectedAccountIds(accounts.map((a) => a.id))}
                className="neo-raised rounded-full px-2 py-0.5 text-[10px] font-medium text-ink-secondary hover:text-ink cursor-pointer"
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setSelectedAccountIds([])}
                className="neo-raised rounded-full px-2 py-0.5 text-[10px] font-medium text-ink-muted hover:text-ink cursor-pointer"
              >
                Clear
              </button>
              {groups.map((g) => (
                <button
                  type="button"
                  key={g.id}
                  onClick={() => setSelectedAccountIds(g.accountIds)}
                  className="neo-raised flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium text-ink-secondary hover:text-ink cursor-pointer"
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: g.color }}
                  />
                  {g.name}
                </button>
              ))}
            </div>
          </div>

          {accounts.length === 0 ? (
            <div className="flex items-center justify-between gap-2 text-[11px] text-warn py-1">
              <span>Add at least one account profile first.</span>
              <button
                type="button"
                onClick={() => setActiveTab('accounts')}
                className="font-semibold text-accent hover:underline cursor-pointer"
              >
                Open Accounts →
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {accounts.map((acc) => {
                const selected = selectedAccountIds.includes(acc.id);
                const ready = isDryRun || acc.runtime.authState === 'TRADING_READY';
                const bal = balanceMap.get(acc.id);
                const held = heldLotsMap.get(acc.id) ?? 0;
                const capLabel =
                  side === 'BUY'
                    ? formatCompactIdr(bal?.buyingPowerIdr ?? 0).replace('Rp ', '')
                    : formatLots(held);

                return (
                  <button
                    type="button"
                    key={acc.id}
                    onClick={() => toggleAccount(acc.id)}
                    className={cn(
                      'flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] cursor-pointer transition-all active:scale-[0.97]',
                      selected
                        ? 'border-buy/45 bg-buy/12 text-ink shadow-xs'
                        : 'neo-raised text-ink-muted hover:text-ink-secondary opacity-75',
                    )}
                  >
                    <StatusDot
                      tone={
                        ready
                          ? 'ready'
                          : acc.runtime.authState === 'DATA_ONLY'
                            ? 'warn'
                            : 'muted'
                      }
                    />
                    <span className="font-medium truncate max-w-[110px]">
                      {acc.label}
                    </span>
                    <span className="text-[10px] font-mono text-ink-muted tabular-nums">
                      {capLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Collapsible Auto-Attach TP/SL on BUY Fill */}
        {side === 'BUY' && (
          <div className="neo-well rounded-xl p-3 space-y-2.5">
            <label className="flex items-center justify-between cursor-pointer">
              <span className="flex items-center gap-1.5 text-[11px] font-medium text-ink-secondary">
                <ShieldCheck className="h-3.5 w-3.5 text-buy" />
                Attach TP / SL on Fill
              </span>
              <input
                type="checkbox"
                checked={attachTpSl}
                onChange={(e) => setAttachTpSl(e.target.checked)}
                className="accent-buy-solid"
              />
            </label>

            {attachTpSl && (
              <div className="space-y-2 pt-2.5 border-t border-border-hairline">
                <select
                  aria-label="Auto-attach TP/SL mode"
                  value={attachMode}
                  onChange={(e) =>
                    setAttachMode(e.target.value as TpSlExecutionMode)
                  }
                  className={cn(SELECT_CLASS, 'bg-surface')}
                >
                  <option value="HYBRID_FAILSAFE">
                    Hybrid Failsafe (Native SL + Local TP/Trail)
                  </option>
                  <option value="LOCAL_WATCHER">Local Price Watcher Only</option>
                  <option value="NATIVE_AUTO_ORDER">
                    Stockbit Native Auto-Order Only
                  </option>
                </select>
                <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                  <div>
                    <label className="block text-buy text-[10px] font-medium mb-0.5">
                      TP (+%)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      value={attachTpPct}
                      onChange={(e) => setAttachTpPct(e.target.value)}
                      className={cn(INPUT_CLASS, 'bg-surface font-mono')}
                    />
                  </div>
                  <div>
                    <label className="block text-sell text-[10px] font-medium mb-0.5">
                      SL (-%)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      value={attachSlPct}
                      onChange={(e) => setAttachSlPct(e.target.value)}
                      className={cn(INPUT_CLASS, 'bg-surface font-mono')}
                    />
                  </div>
                  <div>
                    <label className="block text-warn text-[10px] font-medium mb-0.5">
                      Trail (%)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      disabled={attachMode === 'NATIVE_AUTO_ORDER'}
                      value={attachTrailPct}
                      onChange={(e) => setAttachTrailPct(e.target.value)}
                      placeholder="Opt"
                      className={cn(INPUT_CLASS, 'bg-surface font-mono')}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Live Client-Side Fan-Out Estimate Strip */}
        {selectedAccountIds.length > 0 && (
          <div
            className={cn(
              'rounded-xl border px-3 py-2.5 flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums',
              liveEstimate.eligibleCount > 0
                ? 'border-border-hairline bg-surface-subtle text-ink-secondary'
                : 'border-warn/35 bg-warn/10 text-warn',
            )}
          >
            {liveEstimate.eligibleCount > 0 ? (
              <>
                <span>
                  Est.{' '}
                  <strong className="text-ink">
                    {liveEstimate.eligibleCount}/{liveEstimate.selectedCount}
                  </strong>{' '}
                  accs
                </span>
                <span>
                  <strong className="text-ink">
                    {formatNumber(liveEstimate.totalLots)} lots
                  </strong>{' '}
                  · {formatIdr(liveEstimate.totalNetIdr)}
                </span>
              </>
            ) : (
              <span className="flex items-center gap-1.5 font-sans">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                0 eligible accounts (check RDN cash, holdings, or PIN status)
              </span>
            )}
          </div>
        )}

        <Button
          variant={side === 'BUY' ? 'buy' : 'sell'}
          size="md"
          loading={previewBusy}
          disabled={selectedAccountIds.length === 0}
          onClick={() => void handlePreview()}
          className="w-full"
        >
          <Eye className="h-4 w-4" />
          {previewBusy
            ? 'Calculating Per-Account Sizing…'
            : `Preview ${side} Fan-Out (${selectedAccountIds.length} Accs)`}
        </Button>
      </Panel>
    </div>
  );
}
