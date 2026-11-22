import { useMemo, useState } from 'react';
import {
  computeAccountOrderSize,
  getIdxTickSize,
  isValidIdxPrice,
  snapToIdxTick,
  type AccountSizingSnapshot,
  type BuySizingMode,
  type SellSizingMode,
} from '@stockbit-controller/shared';
import { useControllerStore } from '../stores/useControllerStore';

const FALLBACK_SAMPLE_ACCOUNTS: AccountSizingSnapshot[] = [
  {
    id: 'sample-1',
    label: 'Acc 1 (Master)',
    buyingPowerIdr: 50_000_000,
    availableLots: 120,
    defaultMultiplier: 1.0,
    buyFeeBps: 15,
    sellFeeBps: 25,
    maxOrderIdr: 50_000_000,
    isTradingReady: true,
  },
  {
    id: 'sample-2',
    label: 'Acc 2 (Follower)',
    buyingPowerIdr: 20_000_000,
    availableLots: 50,
    defaultMultiplier: 0.5,
    buyFeeBps: 15,
    sellFeeBps: 25,
    maxOrderIdr: 50_000_000,
    isTradingReady: true,
  },
  {
    id: 'sample-3',
    label: 'Acc 3 (Small RDN)',
    buyingPowerIdr: 1_500_000,
    availableLots: 10,
    defaultMultiplier: 0.25,
    buyFeeBps: 15,
    sellFeeBps: 25,
    maxOrderIdr: 50_000_000,
    isTradingReady: true,
  },
];

export function SizingLabPreview() {
  const accounts = useControllerStore((s) => s.accounts);
  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [rawPrice, setRawPrice] = useState('9450');
  const [isFca, setIsFca] = useState(false);
  const [buyKind, setBuyKind] = useState<BuySizingMode['kind']>('PERCENT_BUYING_POWER');
  const [sellKind, setSellKind] = useState<SellSizingMode['kind']>('PERCENT_HOLDINGS');
  const [paramValue, setParamValue] = useState('25');
  const [simCashIdr, setSimCashIdr] = useState('25000000');
  const [simLots, setSimLots] = useState('40');

  const numericPrice = Number(rawPrice) || 0;
  const tickSize = getIdxTickSize(Math.max(1, numericPrice), { isFca });
  const validTick = isValidIdxPrice(numericPrice, { isFca });
  const snappedPrice = snapToIdxTick(numericPrice, 'nearest', { isFca });

  const sizingInputs: AccountSizingSnapshot[] = useMemo(() => {
    if (accounts.length === 0) return FALLBACK_SAMPLE_ACCOUNTS;
    const cash = Math.max(0, Number(simCashIdr) || 0);
    const lots = Math.max(0, Math.floor(Number(simLots) || 0));
    return accounts.map((a) => ({
      id: a.id,
      label: a.label,
      buyingPowerIdr: cash,
      availableLots: lots,
      defaultMultiplier: a.defaultMultiplier,
      buyFeeBps: a.buyFeeBps,
      sellFeeBps: a.sellFeeBps,
      maxOrderIdr: a.maxOrderIdr,
      isTradingReady: true,
    }));
  }, [accounts, simCashIdr, simLots]);

  const results = useMemo(() => {
    const val = Math.max(0, Number(paramValue) || 0);
    const mode: BuySizingMode | SellSizingMode =
      side === 'BUY'
        ? buyKind === 'FIXED_LOTS'
          ? { kind: 'FIXED_LOTS', lots: val }
          : buyKind === 'PERCENT_BUYING_POWER'
            ? { kind: 'PERCENT_BUYING_POWER', percent: val }
            : buyKind === 'FIXED_RUPIAH'
              ? { kind: 'FIXED_RUPIAH', amountIdr: val }
              : { kind: 'ACCOUNT_MULTIPLIER', baseLots: val }
        : sellKind === 'FIXED_LOTS'
          ? { kind: 'FIXED_LOTS', lots: val }
          : sellKind === 'PERCENT_HOLDINGS'
            ? { kind: 'PERCENT_HOLDINGS', percent: val }
            : { kind: 'ALL_AVAILABLE' };

    return sizingInputs.map((acc) =>
      computeAccountOrderSize(acc, side, snappedPrice, mode, { isFca }),
    );
  }, [sizingInputs, side, buyKind, sellKind, paramValue, snappedPrice, isFca]);

  const totalLots = results.reduce((sum, r) => sum + (r.eligible ? r.lots : 0), 0);
  const totalNet = results.reduce((sum, r) => sum + (r.eligible ? r.netIdr : 0), 0);

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-[#222938] bg-[#11151c] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              IDX Fraksi Harga & Multi-Account Sizing Simulator
            </h2>
            <p className="text-xs text-zinc-400">
              Interactive preview of the shared Phase 1 domain engine used before live Phase 2 order fan-out.
            </p>
          </div>
          {accounts.length === 0 && (
            <span className="rounded border border-[#273042] bg-[#171c26] px-2.5 py-1 text-[11px] font-mono text-zinc-300">
              Using 3 sample accounts (add profiles in Accounts tab to test yours)
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 text-xs">
          <div>
            <label className="block text-zinc-400 mb-1">Side</label>
            <div className="grid grid-cols-2 rounded border border-[#273042] bg-[#0b0e14] p-0.5">
              <button
                onClick={() => setSide('BUY')}
                className={`py-1 rounded text-xs font-semibold cursor-pointer ${
                  side === 'BUY'
                    ? 'bg-emerald-600 text-white'
                    : 'text-zinc-400'
                }`}
              >
                BUY
              </button>
              <button
                onClick={() => setSide('SELL')}
                className={`py-1 rounded text-xs font-semibold cursor-pointer ${
                  side === 'SELL' ? 'bg-rose-600 text-white' : 'text-zinc-400'
                }`}
              >
                SELL
              </button>
            </div>
          </div>

          <div>
            <label className="block text-zinc-400 mb-1">Price (IDR)</label>
            <input
              type="number"
              value={rawPrice}
              onChange={(e) => setRawPrice(e.target.value)}
              className="w-full rounded border border-[#273042] bg-[#0b0e14] px-2.5 py-1.5 font-mono text-zinc-100"
            />
            <div className="mt-1 text-[10px] font-mono">
              <span className="text-zinc-400">Tick Rp {tickSize} · </span>
              {validTick ? (
                <span className="text-emerald-400">Valid</span>
              ) : (
                <span className="text-amber-300">
                  Snaps → Rp {snappedPrice.toLocaleString('id-ID')}
                </span>
              )}
            </div>
          </div>

          <div>
            <label className="block text-zinc-400 mb-1">Sizing Mode</label>
            {side === 'BUY' ? (
              <select
                value={buyKind}
                onChange={(e) =>
                  setBuyKind(e.target.value as BuySizingMode['kind'])
                }
                className="w-full rounded border border-[#273042] bg-[#0b0e14] px-2 py-1.5 text-zinc-100"
              >
                <option value="PERCENT_BUYING_POWER">% of RDN Cash</option>
                <option value="FIXED_LOTS">Fixed Lots</option>
                <option value="FIXED_RUPIAH">Fixed Rupiah</option>
                <option value="ACCOUNT_MULTIPLIER">Account Multiplier</option>
              </select>
            ) : (
              <select
                value={sellKind}
                onChange={(e) =>
                  setSellKind(e.target.value as SellSizingMode['kind'])
                }
                className="w-full rounded border border-[#273042] bg-[#0b0e14] px-2 py-1.5 text-zinc-100"
              >
                <option value="PERCENT_HOLDINGS">% of Holdings</option>
                <option value="FIXED_LOTS">Fixed Lots</option>
                <option value="ALL_AVAILABLE">All Available</option>
              </select>
            )}
          </div>

          <div>
            <label className="block text-zinc-400 mb-1">
              {side === 'BUY'
                ? buyKind === 'PERCENT_BUYING_POWER'
                  ? 'Percent (%)'
                  : buyKind === 'FIXED_RUPIAH'
                    ? 'Amount (Rp)'
                    : 'Base Lots'
                : sellKind === 'PERCENT_HOLDINGS'
                  ? 'Percent (%)'
                  : 'Lots'}
            </label>
            <input
              type="number"
              disabled={side === 'SELL' && sellKind === 'ALL_AVAILABLE'}
              value={paramValue}
              onChange={(e) => setParamValue(e.target.value)}
              className="w-full rounded border border-[#273042] bg-[#0b0e14] px-2.5 py-1.5 font-mono text-zinc-100 disabled:opacity-40"
            />
          </div>

          <div>
            <label className="block text-zinc-400 mb-1">
              Sim {side === 'BUY' ? 'RDN Cash' : 'Held Lots'}
            </label>
            {side === 'BUY' ? (
              <input
                type="number"
                step="1000000"
                value={simCashIdr}
                onChange={(e) => setSimCashIdr(e.target.value)}
                disabled={accounts.length === 0}
                className="w-full rounded border border-[#273042] bg-[#0b0e14] px-2.5 py-1.5 font-mono text-zinc-100 disabled:opacity-50"
              />
            ) : (
              <input
                type="number"
                value={simLots}
                onChange={(e) => setSimLots(e.target.value)}
                disabled={accounts.length === 0}
                className="w-full rounded border border-[#273042] bg-[#0b0e14] px-2.5 py-1.5 font-mono text-zinc-100 disabled:opacity-50"
              />
            )}
          </div>

          <div className="flex items-end pb-1">
            <label className="flex items-center gap-2 cursor-pointer text-zinc-300">
              <input
                type="checkbox"
                checked={isFca}
                onChange={(e) => setIsFca(e.target.checked)}
                className="accent-sky-500"
              />
              <span>FCA Board (Rp 1 tick)</span>
            </label>
          </div>
        </div>

        <div className="overflow-x-auto rounded border border-[#222938]">
          <table className="w-full text-left text-xs font-mono tabular-nums">
            <thead className="bg-[#0d1016] text-zinc-400 border-b border-[#222938]">
              <tr>
                <th className="px-3 py-2">Account</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Lots</th>
                <th className="px-3 py-2 text-right">Gross (Rp)</th>
                <th className="px-3 py-2 text-right">Est Fee</th>
                <th className="px-3 py-2 text-right">Net Total (Rp)</th>
                <th className="px-3 py-2">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1a202c]">
              {results.map((r) => (
                <tr key={r.accountId} className="bg-[#0b0e14]">
                  <td className="px-3 py-2 font-sans font-medium text-zinc-200">
                    {r.label}
                  </td>
                  <td className="px-3 py-2">
                    {r.eligible ? (
                      <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                        ELIGIBLE
                      </span>
                    ) : (
                      <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300">
                        {r.skipReason}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right text-zinc-100">{r.lots}</td>
                  <td className="px-3 py-2 text-right text-zinc-300">
                    {r.grossIdr.toLocaleString('id-ID')}
                  </td>
                  <td className="px-3 py-2 text-right text-zinc-400">
                    {r.feeIdr.toLocaleString('id-ID')}
                  </td>
                  <td className="px-3 py-2 text-right text-zinc-100">
                    {r.netIdr.toLocaleString('id-ID')}
                  </td>
                  <td className="px-3 py-2 font-sans text-[11px] text-zinc-400">
                    {r.warnings.join(' ') || '—'}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-[#121721] border-t border-[#222938] text-zinc-100 font-semibold">
              <tr>
                <td className="px-3 py-2 font-sans" colSpan={2}>
                  Batch Total ({results.filter((r) => r.eligible).length} eligible)
                </td>
                <td className="px-3 py-2 text-right">{totalLots}</td>
                <td className="px-3 py-2" colSpan={2} />
                <td className="px-3 py-2 text-right">
                  Rp {totalNet.toLocaleString('id-ID')}
                </td>
                <td className="px-3 py-2" />
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
}
