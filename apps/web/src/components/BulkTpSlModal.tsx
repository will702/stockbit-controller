import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { AlertTriangle, ShieldCheck } from 'lucide-react';
import {
  snapToIdxTick,
  type TpSlExecutionMode,
} from '@stockbit-controller/shared';
import { cn } from '../lib/cn';
import { formatIdr, formatNumber } from '../lib/format';
import { useControllerStore } from '../stores/useControllerStore';
import { Button } from './ui/Button';
import { Dialog } from './ui/Dialog';
import { INPUT_CLASS, SELECT_CLASS } from './ui/Panel';

/** Multi-account TP/SL rule builder dialog with live snapped trigger prices and R:R preview. */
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

  const cleanSymbol = symbol.trim().toUpperCase();
  const heldAccounts = useMemo(
    () =>
      (portfolio?.holdings ?? []).filter(
        (h) => h.symbol === cleanSymbol && h.availableLots > 0,
      ),
    [portfolio?.holdings, cleanSymbol],
  );
  const heldAccountMap = useMemo(
    () => new Map(heldAccounts.map((h) => [h.accountId, h])),
    [heldAccounts],
  );

  const tpNum = Number(tpValue) > 0 ? Number(tpValue) : null;
  const slNum = Number(slValue) > 0 ? Number(slValue) : null;
  const trailNum = Number(trailingValue) > 0 ? Number(trailingValue) : null;

  // Validate against shared BulkCreateTpSlInputSchema constraints
  const validationError = useMemo(() => {
    if (!/^[A-Z0-9-]{2,10}$/.test(cleanSymbol)) {
      return 'Symbol must be 2–10 alphanumeric characters.';
    }
    if (!tpNum && !slNum && !trailNum) {
      return 'Provide at least one Take Profit, Stop Loss, or Trailing Stop.';
    }
    if (mode === 'HYBRID_FAILSAFE') {
      if (!slNum) {
        return 'Hybrid Failsafe requires a Stop Loss (server-side disaster floor).';
      }
      if (!tpNum && !trailNum) {
        return 'Hybrid Failsafe requires a Take Profit or Trailing Stop.';
      }
    }
    if (mode === 'NATIVE_AUTO_ORDER' && trailNum && !tpNum && !slNum) {
      return 'Native Auto-Order does not support Trailing Stop alone.';
    }
    return null;
  }, [cleanSymbol, mode, tpNum, slNum, trailNum]);

  // Live snapped price preview for selected holding accounts
  const pricePreviewRows = useMemo(() => {
    const targetIds =
      selectedAccounts.length > 0
        ? selectedAccounts
        : heldAccounts.map((h) => h.accountId);
    return targetIds
      .map((id) => heldAccountMap.get(id))
      .filter((h): h is NonNullable<typeof h> => Boolean(h))
      .map((h) => {
        const tpPrice =
          tpNum == null
            ? null
            : priceInputMode === 'ABSOLUTE_PRICE'
              ? snapToIdxTick(tpNum, 'nearest', { isFca })
              : snapToIdxTick(h.avgPrice * (1 + tpNum / 100), 'ceil', {
                  isFca,
                });
        const slPrice =
          slNum == null
            ? null
            : priceInputMode === 'ABSOLUTE_PRICE'
              ? snapToIdxTick(slNum, 'nearest', { isFca })
              : snapToIdxTick(h.avgPrice * (1 - slNum / 100), 'floor', {
                  isFca,
                });
        const reward = tpPrice ? tpPrice - h.avgPrice : null;
        const risk = slPrice ? h.avgPrice - slPrice : null;
        const rr =
          reward !== null && risk !== null && risk > 0
            ? (reward / risk).toFixed(2)
            : null;
        return {
          accountId: h.accountId,
          label: h.accountLabel,
          avgPrice: h.avgPrice,
          tpPrice,
          slPrice,
          rr,
        };
      });
  }, [
    selectedAccounts,
    heldAccounts,
    heldAccountMap,
    tpNum,
    slNum,
    priceInputMode,
    isFca,
  ]);

  if (!seed) return null;

  const toggleAccount = (id: string) => {
    setSelectedAccounts((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (validationError) return;

    await createBulkTpSl({
      symbol: cleanSymbol,
      accountIds: selectedAccounts.length > 0 ? selectedAccounts : undefined,
      mode,
      priceInputMode,
      tpPrice: priceInputMode === 'ABSOLUTE_PRICE' ? tpNum : null,
      slPrice: priceInputMode === 'ABSOLUTE_PRICE' ? slNum : null,
      tpPercent: priceInputMode === 'PERCENT_FROM_AVG' ? tpNum : null,
      slPercent: priceInputMode === 'PERCENT_FROM_AVG' ? slNum : null,
      trailingPercent: mode === 'NATIVE_AUTO_ORDER' ? null : trailNum,
      sellPercent: Math.max(1, Math.min(100, Number(sellPercent) || 100)),
      orderSlippageTicks: Math.max(0, Math.min(5, Number(slippageTicks) || 1)),
      isFca,
    });
    closeTpSlModal();
  };

  const saving = Boolean(busyIds['create-tpsl']);

  return (
    <Dialog
      open={Boolean(seed)}
      onClose={closeTpSlModal}
      maxWidth="xl"
      title="Set Multi-Account TP / SL Rules"
      subtitle="Automatically snaps trigger levels to valid IDX Fraksi Harga ticks"
      icon={<ShieldCheck className="h-4 w-4 text-buy" />}
    >
      <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
        {/* Ticker & Input Mode */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-ink-secondary mb-1">
              Ticker Symbol
            </label>
            <input
              type="text"
              required
              value={symbol}
              onChange={(e) => setSymbol(e.target.value.toUpperCase())}
              className={cn(INPUT_CLASS, 'font-mono font-bold uppercase')}
            />
          </div>

          <div>
            <label className="block text-ink-secondary mb-1">
              Trigger Unit
            </label>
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
              className={SELECT_CLASS}
            >
              <option value="PERCENT_FROM_AVG">% From Each Account Avg</option>
              <option value="ABSOLUTE_PRICE">Absolute Price (IDR)</option>
            </select>
          </div>
        </div>

        {/* Execution Mode Cards */}
        <div>
          <label className="block text-ink-secondary mb-1.5">
            Execution Mode
          </label>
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
                className={cn(
                  'text-left rounded-xl border p-3 cursor-pointer transition-all',
                  mode === opt.id
                    ? 'border-accent/50 bg-accent/12 shadow-xs'
                    : 'neo-well hover:border-border-strong',
                )}
              >
                <div className="font-semibold text-ink">{opt.title}</div>
                <div className="text-[11px] text-ink-muted mt-0.5">
                  {opt.desc}
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* TP / SL / Trailing Inputs */}
        <div className="grid grid-cols-3 gap-2.5">
          <div>
            <label className="block text-buy mb-1 font-medium">
              {priceInputMode === 'PERCENT_FROM_AVG' ? 'TP (+%)' : 'TP Price (Rp)'}
            </label>
            <input
              type="number"
              step={priceInputMode === 'PERCENT_FROM_AVG' ? '0.5' : '1'}
              min="0"
              value={tpValue}
              onChange={(e) => setTpValue(e.target.value)}
              placeholder="Optional"
              className={cn(INPUT_CLASS, 'font-mono')}
            />
          </div>

          <div>
            <label className="block text-sell mb-1 font-medium">
              {priceInputMode === 'PERCENT_FROM_AVG' ? 'SL (-%)' : 'SL Price (Rp)'}
            </label>
            <input
              type="number"
              step={priceInputMode === 'PERCENT_FROM_AVG' ? '0.5' : '1'}
              min="0"
              value={slValue}
              onChange={(e) => setSlValue(e.target.value)}
              placeholder={mode === 'HYBRID_FAILSAFE' ? 'Required' : 'Optional'}
              className={cn(INPUT_CLASS, 'font-mono')}
            />
          </div>

          <div>
            <label className="block text-warn mb-1 font-medium">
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
              placeholder={mode === 'NATIVE_AUTO_ORDER' ? 'N/A Native' : 'e.g. 2.5'}
              className={cn(INPUT_CLASS, 'font-mono')}
            />
          </div>
        </div>

        {/* Sell % & Slippage */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 items-end">
          <div>
            <label className="block text-ink-secondary mb-1">
              Sell % of Position
            </label>
            <div className="flex gap-1">
              {['25', '50', '100'].map((pct) => (
                <button
                  type="button"
                  key={pct}
                  onClick={() => setSellPercent(pct)}
                  className={cn(
                    'flex-1 rounded-xl border py-1.5 font-mono text-[11px] font-semibold cursor-pointer transition-all active:scale-[0.97]',
                    sellPercent === pct
                      ? 'border-accent/45 bg-accent text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]'
                      : 'neo-raised text-ink-secondary hover:text-ink',
                  )}
                >
                  {pct}%
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-ink-secondary mb-1">
              Slippage Ticks
            </label>
            <input
              type="number"
              min="0"
              max="5"
              value={slippageTicks}
              onChange={(e) => setSlippageTicks(e.target.value)}
              className={cn(INPUT_CLASS, 'font-mono')}
            />
          </div>

          <label className="flex items-center gap-2 pb-1.5 cursor-pointer text-ink-secondary">
            <input
              type="checkbox"
              checked={isFca}
              onChange={(e) => setIsFca(e.target.checked)}
              className="accent-accent"
            />
            <span>FCA Board (Rp 1)</span>
          </label>
        </div>

        {/* Target Accounts */}
        <div className="neo-well rounded-xl p-3 space-y-2">
          <div className="text-[11px] text-ink-secondary font-medium">
            Target Accounts ({selectedAccounts.length} selected ·{' '}
            {heldAccounts.length} holding {cleanSymbol})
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
                  className={cn(
                    'rounded-xl border px-2.5 py-1 text-[11px] cursor-pointer transition-all active:scale-[0.97]',
                    selected
                      ? 'border-buy/45 bg-buy/12 text-ink font-medium'
                      : 'neo-raised text-ink-muted hover:text-ink-secondary',
                  )}
                >
                  {acc.label}
                  {held ? ` (${held.availableLots}L)` : ' (0L)'}
                </button>
              );
            })}
          </div>
        </div>

        {/* Live Snapped Trigger Price & Risk/Reward Preview */}
        {pricePreviewRows.length > 0 && (
          <div className="neo-well rounded-xl overflow-hidden">
            <div className="px-3 py-2 border-b border-border-hairline bg-surface-subtle text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
              IDX-Snapped Trigger Preview
            </div>
            <div className="divide-y divide-border-hairline max-h-28 overflow-y-auto bg-surface text-[11px] font-mono tabular-nums">
              {pricePreviewRows.map((row) => (
                <div
                  key={row.accountId}
                  className="px-2.5 py-1.5 flex items-center justify-between gap-2"
                >
                  <span className="font-sans text-ink-secondary truncate">
                    {row.label}
                  </span>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-ink-muted">
                      Avg {formatNumber(row.avgPrice)}
                    </span>
                    <span className="text-buy">
                      TP {row.tpPrice ? formatIdr(row.tpPrice) : '—'}
                    </span>
                    <span className="text-sell">
                      SL {row.slPrice ? formatIdr(row.slPrice) : '—'}
                    </span>
                    {row.rr && (
                      <span className="text-accent">R:R 1:{row.rr}</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {validationError && (
          <div className="flex items-center gap-2 rounded-xl border border-warn/35 bg-warn/10 px-3 py-2 text-[11px] text-warn">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>{validationError}</span>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2 border-t border-border-hairline">
          <Button variant="secondary" onClick={closeTpSlModal}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="buy"
            loading={saving}
            disabled={Boolean(validationError)}
          >
            {saving ? 'Arming Rules…' : 'Arm TP / SL Rules'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
