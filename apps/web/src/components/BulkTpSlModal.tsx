import { useEffect, useState, type FormEvent } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import type { TpSlExecutionMode } from '@stockbit-controller/shared';
import { useControllerStore } from '../stores/useControllerStore';

export function BulkTpSlModal() {
  const seed = useControllerStore((s) => s.tpslModalSeed);
  const closeTpSlModal = useControllerStore((s) => s.closeTpSlModal);
  const portfolio = useControllerStore((s) => s.portfolio);
  const accounts = useControllerStore((s) => s.accounts);
  const createBulkTpSl = useControllerStore((s) => s.createBulkTpSl);
  const busyIds = useControllerStore((s) => s.busyIds);

  const [symbol, setSymbol] = useState('BBCA');
  const [mode, setMode] = useState<TpSlExecutionMode>('HYBRID_FAILSAFE');
  const [priceInputMode, setPriceInputMode] = useState<
    'PERCENT_FROM_AVG' | 'ABSOLUTE_PRICE'
  >('PERCENT_FROM_AVG');
  const [tpValue, setTpValue] = useState('5');
  const [slValue, setSlValue] = useState('3');
  const [trailingValue, setTrailingValue] = useState('');
  const [sellPercent, setSellPercent] = useState('100');
  const [slippageTicks, setSlippageTicks] = useState('1');
  const [isFca, setIsFca] = useState(false);
  const [selectedAccounts, setSelectedAccounts] = useState<string[]>([]);

  useEffect(() => {
    if (!seed) return;
    setSymbol(seed.symbol);
    setIsFca(Boolean(seed.isFca));
    if (seed.accountIds && seed.accountIds.length > 0) {
      setSelectedAccounts(seed.accountIds);
    } else {
      const holders = (portfolio?.holdings ?? [])
        .filter((h) => h.symbol === seed.symbol && h.availableLots > 0)
        .map((h) => h.accountId);
      setSelectedAccounts(
        holders.length > 0 ? holders : accounts.map((a) => a.id),
      );
    }
  }, [seed, portfolio, accounts]);

  if (!seed) return null;

  const heldAccounts = (portfolio?.holdings ?? []).filter(
    (h) => h.symbol === symbol.toUpperCase() && h.availableLots > 0,
  );
  const heldAccountMap = new Map(heldAccounts.map((h) => [h.accountId, h]));

  const toggleAccount = (id: string) => {
    setSelectedAccounts((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const tpNum = Number(tpValue) || undefined;
    const slNum = Number(slValue) || undefined;
    const trailNum = Number(trailingValue) || undefined;

    await createBulkTpSl({
      symbol: symbol.trim().toUpperCase(),
      accountIds:
        selectedAccounts.length > 0 ? selectedAccounts : undefined,
      mode,
      priceInputMode,
      tpPrice: priceInputMode === 'ABSOLUTE_PRICE' ? tpNum ?? null : null,
      slPrice: priceInputMode === 'ABSOLUTE_PRICE' ? slNum ?? null : null,
      tpPercent: priceInputMode === 'PERCENT_FROM_AVG' ? tpNum ?? null : null,
      slPercent: priceInputMode === 'PERCENT_FROM_AVG' ? slNum ?? null : null,
      trailingPercent: trailNum ?? null,
      sellPercent: Math.max(1, Math.min(100, Number(sellPercent) || 100)),
      orderSlippageTicks: Math.max(0, Math.min(5, Number(slippageTicks) || 1)),
      isFca,
    });
    closeTpSlModal();
  };

  const saving = Boolean(busyIds['create-tpsl']);

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div className="w-full max-w-xl rounded-lg border border-[#293448] bg-[#11151c] p-5 space-y-4 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-zinc-100">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            <h2 className="text-sm font-semibold">
              Set Multi-Account TP / SL Rules
            </h2>
          </div>
          <button
            onClick={closeTpSlModal}
            className="text-zinc-400 hover:text-zinc-200 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
          {/* Ticker & Input Mode */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-zinc-400 mb-1">Ticker Symbol</label>
              <input
                type="text"
                required
                value={symbol}
                onChange={(e) => setSymbol(e.target.value.toUpperCase())}
                className="w-full rounded border border-[#273042] bg-[#0b0e14] px-3 py-1.5 font-mono font-bold uppercase text-zinc-100"
              />
            </div>

            <div>
              <label className="block text-zinc-400 mb-1">Trigger Unit</label>
              <select
                value={priceInputMode}
                onChange={(e) => {
                  const next = e.target.value as
                    | 'PERCENT_FROM_AVG'
                    | 'ABSOLUTE_PRICE';
                  setPriceInputMode(next);
                  if (next === 'PERCENT_FROM_AVG') {
                    setTpValue('5');
                    setSlValue('3');
                  } else {
                    const avg = Math.round(heldAccounts[0]?.avgPrice ?? 9650);
                    setTpValue(String(Math.round(avg * 1.05)));
                    setSlValue(String(Math.round(avg * 0.97)));
                  }
                }}
                className="w-full rounded border border-[#273042] bg-[#0b0e14] px-2.5 py-1.5 text-zinc-100"
              >
                <option value="PERCENT_FROM_AVG">% From Each Account Avg</option>
                <option value="ABSOLUTE_PRICE">Absolute Price (IDR)</option>
              </select>
            </div>
          </div>

          {/* Execution Mode Cards */}
          <div>
            <label className="block text-zinc-400 mb-1.5">Execution Mode</label>
            <div className="grid grid-cols-1 gap-1.5">
              {(
                [
                  {
                    id: 'HYBRID_FAILSAFE',
                    title: 'Hybrid Failsafe (Recommended)',
                    desc: 'Server-side Stockbit Native SL floor + Local Trailing/TP (anti-double-sell guard).',
                  },
                  {
                    id: 'LOCAL_WATCHER',
                    title: 'Local Price Watcher',
                    desc: 'Evaluates TP, SL, Trailing Stop & Partial TP locally on live ticks.',
                  },
                  {
                    id: 'NATIVE_AUTO_ORDER',
                    title: 'Stockbit Native Auto-Order Only',
                    desc: 'Server-side conditional Auto-Sell TP/SL at Stockbit (survives Mac sleep).',
                  },
                ] as const
              ).map((opt) => (
                <button
                  type="button"
                  key={opt.id}
                  onClick={() => setMode(opt.id)}
                  className={`text-left rounded border p-2.5 cursor-pointer transition-colors ${
                    mode === opt.id
                      ? 'border-sky-500/60 bg-sky-500/15'
                      : 'border-[#222938] bg-[#0b0e14] hover:border-[#2f3b52]'
                  }`}
                >
                  <div className="font-semibold text-zinc-100">{opt.title}</div>
                  <div className="text-[11px] text-zinc-400 mt-0.5">
                    {opt.desc}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* TP / SL / Trailing Inputs */}
          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block text-emerald-400 mb-1">
                {priceInputMode === 'PERCENT_FROM_AVG' ? 'TP (+%)' : 'TP Price (Rp)'}
              </label>
              <input
                type="number"
                step={priceInputMode === 'PERCENT_FROM_AVG' ? '0.5' : '1'}
                min="0"
                value={tpValue}
                onChange={(e) => setTpValue(e.target.value)}
                placeholder="Optional"
                className="w-full rounded border border-[#273042] bg-[#0b0e14] px-2.5 py-1.5 font-mono text-zinc-100"
              />
            </div>

            <div>
              <label className="block text-rose-400 mb-1">
                {priceInputMode === 'PERCENT_FROM_AVG' ? 'SL (-%)' : 'SL Price (Rp)'}
              </label>
              <input
                type="number"
                step={priceInputMode === 'PERCENT_FROM_AVG' ? '0.5' : '1'}
                min="0"
                value={slValue}
                onChange={(e) => setSlValue(e.target.value)}
                placeholder={
                  mode === 'HYBRID_FAILSAFE' ? 'Required' : 'Optional'
                }
                className="w-full rounded border border-[#273042] bg-[#0b0e14] px-2.5 py-1.5 font-mono text-zinc-100"
              />
            </div>

            <div>
              <label className="block text-amber-300 mb-1">
                Trailing Stop (%)
              </label>
              <input
                type="number"
                step="0.5"
                min="0.1"
                max="50"
                disabled={mode === 'NATIVE_AUTO_ORDER'}
                value={trailingValue}
                onChange={(e) => setTrailingValue(e.target.value)}
                placeholder={
                  mode === 'NATIVE_AUTO_ORDER' ? 'N/A Native' : 'e.g. 2.5'
                }
                className="w-full rounded border border-[#273042] bg-[#0b0e14] px-2.5 py-1.5 font-mono text-zinc-100 disabled:opacity-40"
              />
            </div>
          </div>

          {/* Sell % & Slippage */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 items-end">
            <div>
              <label className="block text-zinc-400 mb-1">
                Sell % of Position
              </label>
              <div className="flex gap-1">
                {['25', '50', '100'].map((pct) => (
                  <button
                    type="button"
                    key={pct}
                    onClick={() => setSellPercent(pct)}
                    className={`flex-1 rounded py-1.5 font-mono text-[11px] cursor-pointer ${
                      sellPercent === pct
                        ? 'bg-sky-600 text-white'
                        : 'bg-[#171c26] text-zinc-300'
                    }`}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-zinc-400 mb-1">
                Slippage Ticks (below trigger)
              </label>
              <input
                type="number"
                min="0"
                max="5"
                value={slippageTicks}
                onChange={(e) => setSlippageTicks(e.target.value)}
                className="w-full rounded border border-[#273042] bg-[#0b0e14] px-2.5 py-1.5 font-mono text-zinc-100"
              />
            </div>

            <label className="flex items-center gap-2 pb-1.5 cursor-pointer text-zinc-300">
              <input
                type="checkbox"
                checked={isFca}
                onChange={(e) => setIsFca(e.target.checked)}
                className="accent-sky-500"
              />
              <span>FCA Board (Rp 1)</span>
            </label>
          </div>

          {/* Target Accounts */}
          <div className="rounded border border-[#222938] bg-[#0b0e14] p-2.5 space-y-1.5">
            <div className="text-[11px] text-zinc-300 font-medium">
              Target Accounts ({selectedAccounts.length} selected ·{' '}
              {heldAccounts.length} holding {symbol.toUpperCase()})
            </div>
            <div className="flex flex-wrap gap-1.5">
              {accounts.map((acc) => {
                const selected = selectedAccounts.includes(acc.id);
                const held = heldAccountMap.get(acc.id);
                return (
                  <button
                    type="button"
                    key={acc.id}
                    onClick={() => toggleAccount(acc.id)}
                    className={`rounded border px-2 py-1 text-[11px] cursor-pointer ${
                      selected
                        ? 'border-sky-500/60 bg-sky-500/15 text-sky-100'
                        : 'border-[#263042] bg-[#11151c] text-zinc-400'
                    }`}
                  >
                    {acc.label}
                    {held ? ` (${held.availableLots} lots)` : ' (0 lots)'}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[#222938]">
            <button
              type="button"
              onClick={closeTpSlModal}
              className="rounded border border-[#2a3447] bg-[#171c26] px-3.5 py-1.5 text-zinc-300 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !symbol.trim()}
              className="rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-4 py-1.5 font-semibold text-white cursor-pointer"
            >
              {saving ? 'Arming Rules...' : 'Arm TP / SL Rules'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
