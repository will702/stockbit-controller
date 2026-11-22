import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Send, ShieldAlert, X } from 'lucide-react';
import { useControllerStore } from '../stores/useControllerStore';

export function OrderPreviewModal() {
  const preview = useControllerStore((s) => s.activePreview);
  const setActivePreview = useControllerStore((s) => s.setActivePreview);
  const executePreview = useControllerStore((s) => s.executePreview);
  const busyIds = useControllerStore((s) => s.busyIds);

  const [secondsLeft, setSecondsLeft] = useState(30);
  const executing = Boolean(busyIds['execute-order']);

  useEffect(() => {
    if (!preview) return;
    const update = () => {
      const rem = Math.max(
        0,
        Math.ceil((new Date(preview.expiresAt).getTime() - Date.now()) / 1000),
      );
      setSecondsLeft(rem);
    };
    update();
    const timer = setInterval(update, 500);
    return () => clearInterval(timer);
  }, [preview]);

  if (!preview) return null;

  const isLive = preview.tradingMode === 'LIVE';
  const expired = secondsLeft <= 0;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div
        className={`w-full max-w-3xl rounded-lg border bg-[#11151c] p-5 space-y-4 max-h-[92vh] overflow-y-auto ${
          isLive ? 'border-rose-500/50' : 'border-amber-500/40'
        }`}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className={`rounded px-2 py-0.5 text-[11px] font-mono font-bold ${
                  preview.side === 'BUY'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-rose-500/20 text-rose-300'
                }`}
              >
                {preview.side} {preview.symbol}
              </span>
              <span className="font-mono text-sm font-semibold text-zinc-100">
                @ Rp {preview.price.toLocaleString('id-ID')}
              </span>
              <span
                className={`rounded border px-2 py-0.5 text-[10px] font-mono font-semibold ${
                  isLive
                    ? 'border-rose-500/50 bg-rose-500/15 text-rose-300'
                    : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                }`}
              >
                {isLive ? 'LIVE REAL MONEY' : 'DRY-RUN SIMULATION'}
              </span>
            </div>
            <div className="text-[11px] font-mono text-zinc-400 mt-1">
              Preview TTL: {expired ? 'EXPIRED' : `${secondsLeft}s remaining`}
            </div>
          </div>

          <button
            onClick={() => setActivePreview(null)}
            className="text-zinc-400 hover:text-zinc-200 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Warnings */}
        {preview.idxSessionWarning && (
          <div className="flex items-center gap-2 rounded border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
            <span>{preview.idxSessionWarning}</span>
          </div>
        )}

        {preview.blockingReason && (
          <div className="flex items-center gap-2 rounded border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
            <ShieldAlert className="h-4 w-4 shrink-0 text-rose-400" />
            <span>{preview.blockingReason}</span>
          </div>
        )}

        {/* Per-Account Breakdown */}
        <div className="overflow-x-auto rounded border border-[#222938]">
          <table className="w-full text-left text-xs font-mono tabular-nums">
            <thead className="bg-[#0b0e14] text-zinc-400 border-b border-[#222938]">
              <tr>
                <th className="px-3 py-2">Account</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Lots</th>
                <th className="px-3 py-2 text-right">Gross (Rp)</th>
                <th className="px-3 py-2 text-right">Est Fee</th>
                <th className="px-3 py-2 text-right">Net Total (Rp)</th>
                <th className="px-3 py-2 text-right">Daily</th>
                <th className="px-3 py-2">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1a202c]">
              {preview.legs.map((leg) => (
                <tr key={leg.accountId} className="bg-[#0d1016]">
                  <td className="px-3 py-2 font-sans font-medium text-zinc-200">
                    {leg.label}
                  </td>
                  <td className="px-3 py-2">
                    {leg.eligible ? (
                      <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                        <CheckCircle2 className="h-3 w-3" />
                        READY
                      </span>
                    ) : (
                      <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300">
                        {leg.skipReason ?? 'BLOCKED'}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right text-zinc-100">{leg.lots}</td>
                  <td className="px-3 py-2 text-right text-zinc-300">
                    {leg.grossIdr.toLocaleString('id-ID')}
                  </td>
                  <td className="px-3 py-2 text-right text-zinc-400">
                    {leg.feeIdr.toLocaleString('id-ID')}
                  </td>
                  <td className="px-3 py-2 text-right text-zinc-100">
                    {leg.netIdr.toLocaleString('id-ID')}
                  </td>
                  <td className="px-3 py-2 text-right text-zinc-400">
                    {leg.dailyOrdersUsed}/{leg.dailyOrderLimit}
                  </td>
                  <td className="px-3 py-2 font-sans text-[11px] text-zinc-400">
                    {leg.blockedReason || leg.warnings.join(' ') || '—'}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-[#151b26] border-t border-[#222938] text-zinc-100 font-semibold">
              <tr>
                <td className="px-3 py-2 font-sans" colSpan={2}>
                  Total ({preview.totalEligibleAccounts} eligible)
                </td>
                <td className="px-3 py-2 text-right">{preview.totalLots}</td>
                <td className="px-3 py-2 text-right">
                  {preview.totalGrossIdr.toLocaleString('id-ID')}
                </td>
                <td className="px-3 py-2 text-right text-zinc-400">
                  {preview.totalFeeIdr.toLocaleString('id-ID')}
                </td>
                <td className="px-3 py-2 text-right">
                  Rp {preview.totalNetIdr.toLocaleString('id-ID')}
                </td>
                <td colSpan={2} />
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#222938]">
          <button
            onClick={() => setActivePreview(null)}
            className="rounded border border-[#2a3447] bg-[#171c26] px-3.5 py-2 text-xs font-medium text-zinc-300 hover:bg-[#1e2636] cursor-pointer"
          >
            Cancel
          </button>

          <button
            disabled={!preview.canExecute || expired || executing}
            onClick={() => void executePreview(preview.previewToken)}
            className={`flex items-center gap-1.5 rounded px-4 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-40 ${
              isLive
                ? 'bg-rose-600 hover:bg-rose-500'
                : preview.side === 'BUY'
                  ? 'bg-emerald-600 hover:bg-emerald-500'
                  : 'bg-rose-600 hover:bg-rose-500'
            }`}
          >
            <Send className="h-3.5 w-3.5" />
            {executing
              ? 'Sending Fan-Out...'
              : expired
                ? 'Preview Expired'
                : `Confirm ${preview.side} (${preview.totalLots} lots across ${preview.totalEligibleAccounts} accs)`}
          </button>
        </div>
      </div>
    </div>
  );
}
