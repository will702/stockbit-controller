import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Eye,
  Search,
} from 'lucide-react';
import {
  getIdxTickSize,
  isValidIdxPrice,
  snapToIdxTick,
  stepIdxTick,
  type BuySizingMode,
  type SellSizingMode,
  type TpSlExecutionMode,
} from '@stockbit-controller/shared';
import { useControllerStore } from '../stores/useControllerStore';

const QUICK_TICKERS = ['BBCA', 'BBRI', 'BMRI', 'TLKM', 'ASII', 'BREN'];

export function OrderTicket({
  externalTickerRequest,
}: {
  externalTickerRequest?: { symbol: string; side?: 'BUY' | 'SELL'; seq: number } | null;
}) {
  const accounts = useControllerStore((s) => s.accounts);
  const groups = useControllerStore((s) => s.groups);
  const market = useControllerStore((s) => s.market);
  const system = useControllerStore((s) => s.system);
  const busyIds = useControllerStore((s) => s.busyIds);
  const watchSymbol = useControllerStore((s) => s.watchSymbol);
  const previewOrder = useControllerStore((s) => s.previewOrder);
  const setPendingAutoAttachTpSl = useControllerStore(
    (s) => s.setPendingAutoAttachTpSl,
  );

  const [symbolInput, setSymbolInput] = useState('BBCA');
  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [priceInput, setPriceInput] = useState('9650');
  const [priceTouched, setPriceTouched] = useState(false);
  const [isFca, setIsFca] = useState(false);

  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const [buyKind, setBuyKind] = useState<BuySizingMode['kind']>('PERCENT_BUYING_POWER');
  const [sellKind, setSellKind] = useState<SellSizingMode['kind']>('PERCENT_HOLDINGS');
  const [paramValue, setParamValue] = useState('25');

  const [attachTpSl, setAttachTpSl] = useState(false);
  const [attachMode, setAttachMode] = useState<TpSlExecutionMode>('HYBRID_FAILSAFE');
  const [attachTpPct, setAttachTpPct] = useState('5');
  const [attachSlPct, setAttachSlPct] = useState('3');
  const [attachTrailPct, setAttachTrailPct] = useState('');

  // Auto-select all accounts initially when accounts load
  useEffect(() => {
    if (accounts.length > 0 && selectedAccountIds.length === 0) {
      setSelectedAccountIds(accounts.map((a) => a.id));
    }
  }, [accounts, selectedAccountIds.length]);

  // Sync external ticker requests (e.g. clicking Load Ticker on a holding row)
  useEffect(() => {
    if (!externalTickerRequest) return;
    setSymbolInput(externalTickerRequest.symbol);
    if (externalTickerRequest.side) {
      setSide(externalTickerRequest.side);
    }
    setPriceTouched(false);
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

  const numericPrice = Math.max(1, Math.round(Number(priceInput) || 0));
  const tickSize = getIdxTickSize(numericPrice, { isFca });
  const priceValid = isValidIdxPrice(numericPrice, { isFca });
  const snappedPrice = snapToIdxTick(numericPrice, 'nearest', { isFca });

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

  const selectGroup = (accountIds: string[]) => {
    setSelectedAccountIds(accountIds);
  };

  const handlePreview = async () => {
    const finalPrice = priceValid ? numericPrice : snappedPrice;
    if (!priceValid) {
      setPriceInput(String(finalPrice));
    }
    const val = Math.max(0.01, Number(paramValue) || 1);
    const sizingMode: BuySizingMode | SellSizingMode =
      side === 'BUY'
        ? buyKind === 'FIXED_LOTS'
          ? { kind: 'FIXED_LOTS', lots: Math.max(1, Math.floor(val)) }
          : buyKind === 'PERCENT_BUYING_POWER'
            ? { kind: 'PERCENT_BUYING_POWER', percent: Math.min(100, val) }
            : buyKind === 'FIXED_RUPIAH'
              ? { kind: 'FIXED_RUPIAH', amountIdr: val }
              : { kind: 'ACCOUNT_MULTIPLIER', baseLots: val }
        : sellKind === 'FIXED_LOTS'
          ? { kind: 'FIXED_LOTS', lots: Math.max(1, Math.floor(val)) }
          : sellKind === 'PERCENT_HOLDINGS'
            ? { kind: 'PERCENT_HOLDINGS', percent: Math.min(100, val) }
            : { kind: 'ALL_AVAILABLE' };

    if (side === 'BUY' && attachTpSl) {
      const tp = Number(attachTpPct) || undefined;
      const sl = Number(attachSlPct) || undefined;
      const trail = Number(attachTrailPct) || undefined;
      setPendingAutoAttachTpSl({
        mode: attachMode,
        tpPercent: tp,
        slPercent: sl,
        trailingPercent: trail,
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
      sizingMode,
      notes: '',
    });
  };

  const isDryRun = system?.tradingMode !== 'LIVE';
  const previewBusy = Boolean(busyIds['preview-order']);

  const obRows = useMemo(() => {
    const bids = orderbook?.bids ?? [];
    const offers = orderbook?.offers ?? [];
    const len = Math.max(bids.length, offers.length, 6);
    return Array.from({ length: Math.min(len, 10) }, (_, idx) => ({
      bid: bids[idx],
      offer: offers[idx],
    }));
  }, [orderbook]);

  return (
    <div className="space-y-3">
      {/* Ticker & Quote Card */}
      <div className="rounded-lg border border-[#222938] bg-[#11151c] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleLoadSymbol(symbolInput);
            }}
            className="flex items-center gap-1.5"
          >
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-zinc-500 absolute left-2.5 top-2" />
              <input
                type="text"
                value={symbolInput}
                onChange={(e) => setSymbolInput(e.target.value.toUpperCase())}
                placeholder="TICKER"
                className="w-28 rounded border border-[#273042] bg-[#0b0e14] pl-8 pr-2 py-1 font-mono text-xs font-semibold uppercase text-zinc-100 focus:border-sky-500 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="rounded bg-[#1a2230] hover:bg-[#232d40] border border-[#2c374c] px-2.5 py-1 text-xs font-medium text-zinc-200 cursor-pointer"
            >
              Load
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-1">
            {QUICK_TICKERS.map((sym) => (
              <button
                key={sym}
                onClick={() => handleLoadSymbol(sym)}
                className={`rounded px-2 py-0.5 text-[10px] font-mono cursor-pointer ${
                  activeSymbol === sym
                    ? 'bg-sky-600 text-white'
                    : 'bg-[#171c26] text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {sym}
              </button>
            ))}
          </div>
        </div>

        {/* Live Quote Header */}
        {quote && (
          <div className="flex items-center justify-between gap-2 rounded border border-[#1d2432] bg-[#0b0e14] px-3 py-2 font-mono tabular-nums">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-bold text-zinc-100">
                  {quote.symbol}
                </span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[9px] font-semibold ${
                    quote.source === 'EXODUS_LIVE'
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-amber-500/15 text-amber-300'
                  }`}
                >
                  {quote.source === 'EXODUS_LIVE' ? 'EXODUS LIVE' : 'DRY-RUN SIM'}
                </span>
              </div>
              <div className="text-[10px] text-zinc-500 mt-0.5">
                H {quote.high.toLocaleString('id-ID')} · L{' '}
                {quote.low.toLocaleString('id-ID')} · Prev{' '}
                {quote.prevClose.toLocaleString('id-ID')}
              </div>
            </div>

            <div className="text-right">
              <div className="text-base font-bold text-zinc-100">
                Rp {quote.lastPrice.toLocaleString('id-ID')}
              </div>
              <div
                className={`text-[11px] flex items-center justify-end gap-0.5 ${
                  quote.change > 0
                    ? 'text-emerald-400'
                    : quote.change < 0
                      ? 'text-rose-400'
                      : 'text-zinc-400'
                }`}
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

        {/* Clickable 10-Level Orderbook */}
        <div className="rounded border border-[#1d2432] bg-[#0b0e14] overflow-hidden">
          <div className="grid grid-cols-4 border-b border-[#1d2432] bg-[#0e1219] px-2.5 py-1 text-[10px] font-mono text-zinc-500">
            <span className="text-right pr-2">Bid Lots</span>
            <span className="text-right pr-2">Bid</span>
            <span className="pl-2">Offer</span>
            <span className="text-right">Offer Lots</span>
          </div>
          <div className="divide-y divide-[#151a24] max-h-48 overflow-y-auto text-[11px] font-mono tabular-nums">
            {obRows.map((row, idx) => (
              <div key={idx} className="grid grid-cols-4">
                <button
                  type="button"
                  disabled={!row.bid}
                  onClick={() => {
                    if (!row.bid) return;
                    setPriceTouched(true);
                    setPriceInput(String(row.bid.price));
                  }}
                  className="col-span-2 grid grid-cols-2 px-2.5 py-1 hover:bg-emerald-500/10 text-right cursor-pointer disabled:opacity-30"
                >
                  <span className="text-zinc-400 pr-2">
                    {row.bid ? row.bid.lots.toLocaleString('id-ID') : '—'}
                  </span>
                  <span className="text-emerald-400 font-semibold pr-2">
                    {row.bid ? row.bid.price.toLocaleString('id-ID') : '—'}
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
                  className="col-span-2 grid grid-cols-2 px-2.5 py-1 hover:bg-rose-500/10 border-l border-[#151a24] cursor-pointer disabled:opacity-30"
                >
                  <span className="text-rose-400 font-semibold text-left">
                    {row.offer ? row.offer.price.toLocaleString('id-ID') : '—'}
                  </span>
                  <span className="text-zinc-400 text-right">
                    {row.offer ? row.offer.lots.toLocaleString('id-ID') : '—'}
                  </span>
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Multi-Account Order Entry Ticket */}
      <div className="rounded-lg border border-[#222938] bg-[#11151c] p-3.5 space-y-3 text-xs">
        {/* Buy / Sell Tabs */}
        <div className="grid grid-cols-2 gap-1.5 rounded border border-[#222938] bg-[#0b0e14] p-1">
          <button
            type="button"
            onClick={() => setSide('BUY')}
            className={`rounded py-1.5 font-semibold cursor-pointer transition-colors ${
              side === 'BUY'
                ? 'bg-emerald-600 text-white'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            BUY {activeSymbol}
          </button>
          <button
            type="button"
            onClick={() => setSide('SELL')}
            className={`rounded py-1.5 font-semibold cursor-pointer transition-colors ${
              side === 'SELL'
                ? 'bg-rose-600 text-white'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            SELL {activeSymbol}
          </button>
        </div>

        {/* Price + Tick Stepper */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-zinc-400">Limit Price (IDR)</label>
              <label className="flex items-center gap-1 text-[11px] text-zinc-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isFca}
                  onChange={(e) => setIsFca(e.target.checked)}
                  className="accent-sky-500"
                />
                FCA
              </label>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => handleStepPrice(-1)}
                title="-1 IDX tick"
                className="rounded border border-[#273042] bg-[#171c26] hover:bg-[#1f2736] p-1.5 text-zinc-300 cursor-pointer"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
              <input
                type="number"
                value={priceInput}
                onChange={(e) => {
                  setPriceTouched(true);
                  setPriceInput(e.target.value);
                }}
                className="flex-1 rounded border border-[#273042] bg-[#0b0e14] px-2.5 py-1.5 font-mono text-zinc-100 text-right tabular-nums"
              />
              <button
                type="button"
                onClick={() => handleStepPrice(1)}
                title="+1 IDX tick"
                className="rounded border border-[#273042] bg-[#171c26] hover:bg-[#1f2736] p-1.5 text-zinc-300 cursor-pointer"
              >
                <ChevronUp className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="mt-1 text-[10px] font-mono">
              <span className="text-zinc-500">Tick Rp {tickSize} · </span>
              {priceValid ? (
                <span className="text-emerald-400">Valid IDX Tick</span>
              ) : (
                <span className="text-amber-300">
                  Auto-snaps → Rp {snappedPrice.toLocaleString('id-ID')}
                </span>
              )}
            </div>
          </div>

          {/* Sizing Strategy */}
          <div>
            <label className="block text-zinc-400 mb-1">Sizing Strategy</label>
            {side === 'BUY' ? (
              <select
                value={buyKind}
                onChange={(e) =>
                  setBuyKind(e.target.value as BuySizingMode['kind'])
                }
                className="w-full rounded border border-[#273042] bg-[#0b0e14] px-2 py-1.5 text-zinc-100"
              >
                <option value="PERCENT_BUYING_POWER">% of RDN Buying Power</option>
                <option value="FIXED_LOTS">Fixed Lots per Account</option>
                <option value="FIXED_RUPIAH">Fixed Rupiah per Account</option>
                <option value="ACCOUNT_MULTIPLIER">Account Multiplier (x)</option>
              </select>
            ) : (
              <select
                value={sellKind}
                onChange={(e) =>
                  setSellKind(e.target.value as SellSizingMode['kind'])
                }
                className="w-full rounded border border-[#273042] bg-[#0b0e14] px-2 py-1.5 text-zinc-100"
              >
                <option value="PERCENT_HOLDINGS">% of Held Lots</option>
                <option value="FIXED_LOTS">Fixed Lots per Account</option>
                <option value="ALL_AVAILABLE">All Available Lots (100%)</option>
              </select>
            )}

            <div className="mt-1.5 flex items-center gap-1">
              <input
                type="number"
                disabled={side === 'SELL' && sellKind === 'ALL_AVAILABLE'}
                value={paramValue}
                onChange={(e) => setParamValue(e.target.value)}
                className="flex-1 rounded border border-[#273042] bg-[#0b0e14] px-2.5 py-1 font-mono text-zinc-100 text-right disabled:opacity-40"
              />
              {((side === 'BUY' && buyKind === 'PERCENT_BUYING_POWER') ||
                (side === 'SELL' && sellKind === 'PERCENT_HOLDINGS')) && (
                <div className="flex gap-1">
                  {['25', '50', '75', '100'].map((pct) => (
                    <button
                      type="button"
                      key={pct}
                      onClick={() => setParamValue(pct)}
                      className={`rounded px-1.5 py-1 text-[10px] font-mono cursor-pointer ${
                        paramValue === pct
                          ? 'bg-sky-600 text-white'
                          : 'bg-[#171c26] text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {pct}%
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Target Accounts & Groups */}
        <div className="rounded border border-[#1d2432] bg-[#0b0e14] p-2.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="text-[11px] font-medium text-zinc-300">
              Target Accounts ({selectedAccountIds.length}/{accounts.length})
            </span>
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => selectGroup(accounts.map((a) => a.id))}
                className="rounded bg-[#171c26] hover:bg-[#1f2736] px-2 py-0.5 text-[10px] text-zinc-300 cursor-pointer"
              >
                All
              </button>
              <button
                type="button"
                onClick={() => selectGroup([])}
                className="rounded bg-[#171c26] hover:bg-[#1f2736] px-2 py-0.5 text-[10px] text-zinc-400 cursor-pointer"
              >
                Clear
              </button>
              {groups.map((g) => (
                <button
                  type="button"
                  key={g.id}
                  onClick={() => selectGroup(g.accountIds)}
                  className="flex items-center gap-1 rounded bg-[#171c26] hover:bg-[#1f2736] px-2 py-0.5 text-[10px] text-zinc-300 cursor-pointer"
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
            <div className="text-[11px] text-amber-300 py-1">
              Add at least one account profile in <strong>Accounts & Profiles</strong> first.
            </div>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {accounts.map((acc) => {
                const selected = selectedAccountIds.includes(acc.id);
                const ready = isDryRun || acc.runtime.authState === 'TRADING_READY';
                return (
                  <button
                    type="button"
                    key={acc.id}
                    onClick={() => toggleAccount(acc.id)}
                    className={`flex items-center gap-1.5 rounded border px-2 py-1 text-[11px] cursor-pointer ${
                      selected
                        ? 'border-sky-500/60 bg-sky-500/15 text-sky-100'
                        : 'border-[#263042] bg-[#11151c] text-zinc-400'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        ready ? 'bg-emerald-400' : 'bg-amber-400'
                      }`}
                    />
                    <span>{acc.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Collapsible Auto-Attach TP/SL on BUY Fill */}
        {side === 'BUY' && (
          <div className="rounded border border-[#1d2432] bg-[#0b0e14] p-2.5 space-y-2">
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-[11px] font-medium text-zinc-200">
                Attach TP / SL on Fill
              </span>
              <input
                type="checkbox"
                checked={attachTpSl}
                onChange={(e) => setAttachTpSl(e.target.checked)}
                className="accent-emerald-500"
              />
            </label>

            {attachTpSl && (
              <div className="space-y-2 pt-1 border-t border-[#1b2230]">
                <select
                  value={attachMode}
                  onChange={(e) =>
                    setAttachMode(e.target.value as TpSlExecutionMode)
                  }
                  className="w-full rounded border border-[#273042] bg-[#11151c] px-2 py-1 text-[11px] text-zinc-100"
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
                    <label className="block text-emerald-400 text-[10px]">
                      TP (+%)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      value={attachTpPct}
                      onChange={(e) => setAttachTpPct(e.target.value)}
                      className="w-full rounded border border-[#273042] bg-[#11151c] px-2 py-1 font-mono text-zinc-100"
                    />
                  </div>
                  <div>
                    <label className="block text-rose-400 text-[10px]">
                      SL (-%)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      value={attachSlPct}
                      onChange={(e) => setAttachSlPct(e.target.value)}
                      className="w-full rounded border border-[#273042] bg-[#11151c] px-2 py-1 font-mono text-zinc-100"
                    />
                  </div>
                  <div>
                    <label className="block text-amber-300 text-[10px]">
                      Trail (%)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      disabled={attachMode === 'NATIVE_AUTO_ORDER'}
                      value={attachTrailPct}
                      onChange={(e) => setAttachTrailPct(e.target.value)}
                      placeholder="Opt"
                      className="w-full rounded border border-[#273042] bg-[#11151c] px-2 py-1 font-mono text-zinc-100 disabled:opacity-40"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          disabled={selectedAccountIds.length === 0 || previewBusy}
          onClick={() => void handlePreview()}
          className={`w-full flex items-center justify-center gap-2 rounded py-2.5 text-xs font-semibold text-white cursor-pointer disabled:opacity-40 ${
            side === 'BUY'
              ? 'bg-emerald-600 hover:bg-emerald-500'
              : 'bg-rose-600 hover:bg-rose-500'
          }`}
        >
          <Eye className="h-4 w-4" />
          {previewBusy
            ? 'Calculating Per-Account Sizing...'
            : `Preview ${side} Fan-Out (${selectedAccountIds.length} Accounts)`}
        </button>
      </div>
    </div>
  );
}
