import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Send,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { cn } from '../lib/cn';
import { formatIdr, formatNumber } from '../lib/format';
import { useControllerStore } from '../stores/useControllerStore';
import { Badge } from './ui/Badge';
import { Button } from './ui/Button';
import { Dialog } from './ui/Dialog';

/** Multi-account order preview confirmation dialog with GPU TTL bar and post-fill Auto-TP/SL disclosure. */
export function OrderPreviewModal() {
  const preview = useControllerStore((s) => s.activePreview);
  const pendingAutoAttachTpSl = useControllerStore(
    (s) => s.pendingAutoAttachTpSl,
  );
  const setActivePreview = useControllerStore((s) => s.setActivePreview);
  const executePreview = useControllerStore((s) => s.executePreview);
  const busyIds = useControllerStore((s) => s.busyIds);

  const [secondsLeft, setSecondsLeft] = useState(30);
  const [initialTtlSec, setInitialTtlSec] = useState(30);
  const executing = Boolean(busyIds['execute-order']);

  useEffect(() => {
    if (!preview) return;
    const total = Math.max(
      1,
      Math.ceil((new Date(preview.expiresAt).getTime() - Date.now()) / 1000),
    );
    setInitialTtlSec(total);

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
  const ttlRatio = Math.max(0, Math.min(1, secondsLeft / initialTtlSec));

  return (
    <Dialog
      open={Boolean(preview)}
      onClose={() => setActivePreview(null)}
      maxWidth="3xl"
      tone={isLive ? 'danger' : 'warn'}
      title={
        <div className="flex items-center gap-2 flex-wrap">
          <Badge tone={preview.side === 'BUY' ? 'buy' : 'sell'}>
            {preview.side} {preview.symbol}
          </Badge>
          <span className="font-mono font-bold text-ink">
            @ {formatIdr(preview.price)}
          </span>
          <Badge tone={isLive ? 'live' : 'warn'}>
            {isLive ? 'LIVE REAL MONEY' : 'DRY-RUN SIMULATION'}
          </Badge>
        </div>
      }
      subtitle={
        <span className="font-mono tabular-nums">
          Preview TTL:{' '}
          <strong className={expired ? 'text-sell' : 'text-ink-secondary'}>
            {expired ? 'EXPIRED — re-preview to refresh' : `${secondsLeft}s remaining`}
          </strong>
        </span>
      }
    >
      <div className="space-y-4">
        {/* GPU-Accelerated TTL Progress Rail */}
        <div className="neo-well h-1.5 w-full rounded-full overflow-hidden">
          <div
            className={cn(
              'h-full w-full origin-left transition-transform duration-500 ease-linear',
              secondsLeft <= 5
                ? 'bg-sell'
                : secondsLeft <= 12
                  ? 'bg-warn'
                  : 'bg-buy-solid',
            )}
            style={{ transform: `scaleX(${ttlRatio})` }}
          />
        </div>

        {/* Session & Blocking Alerts */}
        {preview.idxSessionWarning && (
          <div className="flex items-center gap-2 rounded-xl border border-warn/35 bg-warn/10 px-3.5 py-2.5 text-xs text-warn">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{preview.idxSessionWarning}</span>
          </div>
        )}

        {preview.blockingReason && (
          <div className="flex items-center gap-2 rounded-xl border border-sell/40 bg-sell/12 px-3.5 py-2.5 text-xs text-sell">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>{preview.blockingReason}</span>
          </div>
        )}

        {/* Explicit Post-Fill Auto-TP/SL Card */}
        {pendingAutoAttachTpSl && preview.side === 'BUY' && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-buy/35 bg-buy/10 px-3.5 py-2.5 text-xs">
            <div className="flex items-center gap-2 text-buy font-medium">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>
                Auto-Attach TP/SL Armed on Fill ({pendingAutoAttachTpSl.mode})
              </span>
            </div>
            <div className="flex items-center gap-3 font-mono text-[11px] text-ink-secondary">
              {pendingAutoAttachTpSl.tpPercent != null && (
                <span className="text-buy">
                  TP +{pendingAutoAttachTpSl.tpPercent}%
                </span>
              )}
              {pendingAutoAttachTpSl.slPercent != null && (
                <span className="text-sell">
                  SL -{pendingAutoAttachTpSl.slPercent}%
                </span>
              )}
              {pendingAutoAttachTpSl.trailingPercent != null && (
                <span className="text-warn">
                  Trail {pendingAutoAttachTpSl.trailingPercent}%
                </span>
              )}
            </div>
          </div>
        )}

        {/* Per-Account Breakdown */}
        <div className="neo-well overflow-x-auto rounded-xl">
          <table className="w-full text-left text-xs font-mono tabular-nums">
            <thead className="bg-surface-subtle text-[10px] uppercase tracking-wider text-ink-muted border-b border-border-hairline font-sans">
              <tr>
                <th className="px-3 py-2.5">Account</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5 text-right">Lots</th>
                <th className="px-3 py-2.5 text-right">Gross (Rp)</th>
                <th className="px-3 py-2.5 text-right">Est Fee</th>
                <th className="px-3 py-2.5 text-right">Net Total (Rp)</th>
                <th className="px-3 py-2.5 text-right">Daily</th>
                <th className="px-3 py-2.5">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-hairline bg-surface">
              {preview.legs.map((leg) => (
                <tr
                  key={leg.accountId}
                  className={cn(!leg.eligible && 'opacity-55')}
                >
                  <td className="px-3 py-2.5 font-sans font-medium text-ink">
                    {leg.label}
                  </td>
                  <td className="px-3 py-2.5">
                    {leg.eligible ? (
                      <Badge tone="buy">
                        <CheckCircle2 className="h-3 w-3" />
                        READY
                      </Badge>
                    ) : (
                      <Badge tone="warn">{leg.skipReason ?? 'BLOCKED'}</Badge>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right text-ink">{leg.lots}</td>
                  <td className="px-3 py-2.5 text-right text-ink-secondary">
                    {formatNumber(leg.grossIdr)}
                  </td>
                  <td className="px-3 py-2.5 text-right text-ink-muted">
                    {formatNumber(leg.feeIdr)}
                  </td>
                  <td className="px-3 py-2.5 text-right text-ink">
                    {formatNumber(leg.netIdr)}
                  </td>
                  <td className="px-3 py-2.5 text-right text-ink-muted">
                    {leg.dailyOrdersUsed}/{leg.dailyOrderLimit}
                  </td>
                  <td className="px-3 py-2.5 font-sans text-[11px] text-ink-muted">
                    {leg.blockedReason || leg.warnings.join(' ') || '—'}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-surface-elevated border-t border-border-hairline text-ink font-semibold">
              <tr>
                <td className="px-3 py-2.5 font-sans" colSpan={2}>
                  Total ({preview.totalEligibleAccounts} eligible)
                </td>
                <td className="px-3 py-2.5 text-right">{preview.totalLots}</td>
                <td className="px-3 py-2.5 text-right">
                  {formatNumber(preview.totalGrossIdr)}
                </td>
                <td className="px-3 py-2.5 text-right text-ink-muted">
                  {formatNumber(preview.totalFeeIdr)}
                </td>
                <td className="px-3 py-2.5 text-right">
                  {formatIdr(preview.totalNetIdr)}
                </td>
                <td colSpan={2} />
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-end gap-2 pt-2 border-t border-border-hairline">
          <Button
            variant="secondary"
            size="md"
            onClick={() => setActivePreview(null)}
          >
            Cancel
          </Button>

          <Button
            variant={isLive || preview.side === 'SELL' ? 'sell' : 'buy'}
            size="md"
            loading={executing}
            disabled={!preview.canExecute || expired}
            onClick={() => void executePreview(preview.previewToken)}
          >
            <Send className="h-3.5 w-3.5" />
            {executing
              ? 'Sending Fan-Out…'
              : expired
                ? 'Preview Expired'
                : `Confirm ${preview.side} (${preview.totalLots} lots · ${preview.totalEligibleAccounts} accs)`}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
