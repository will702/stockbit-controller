import { useEffect, useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import { cn } from '../lib/cn';
import { formatIdr } from '../lib/format';
import { useControllerStore } from '../stores/useControllerStore';
import { Badge } from './ui/Badge';
import { Button } from './ui/Button';

/** Floating Liquid Glass proposal approval card when Master trades while user is on another workspace. */
export function CopyProposalOverlay() {
  const activeTab = useControllerStore((s) => s.activeTab);
  const copyProposals = useControllerStore((s) => s.copyProposals);
  const approveCopyProposal = useControllerStore((s) => s.approveCopyProposal);
  const rejectCopyProposal = useControllerStore((s) => s.rejectCopyProposal);
  const setActiveTab = useControllerStore((s) => s.setActiveTab);
  const busyIds = useControllerStore((s) => s.busyIds);

  const pending = copyProposals.filter((p) => p.status === 'PENDING');
  const first = pending[0] ?? null;

  const [secondsLeft, setSecondsLeft] = useState(15);
  const [totalSec, setTotalSec] = useState(15);

  useEffect(() => {
    if (!first) return;
    const initTotal = Math.max(
      1,
      Math.ceil((new Date(first.expiresAt).getTime() - Date.now()) / 1000),
    );
    setTotalSec(initTotal);

    const update = () => {
      setSecondsLeft(
        Math.max(
          0,
          Math.ceil((new Date(first.expiresAt).getTime() - Date.now()) / 1000),
        ),
      );
    };
    update();
    const timer = setInterval(update, 500);
    return () => clearInterval(timer);
  }, [first]);

  if (!first || activeTab === 'copy') return null;

  const ev = first.masterEvent;
  const eligible = first.legs.filter((l) => l.eligible);
  const ttlRatio = Math.max(0, Math.min(1, secondsLeft / totalSec));

  return (
    <div
      className={cn(
        'toast-item fixed bottom-4 left-4 z-50 w-96 max-w-[92vw] overflow-hidden rounded-2xl glass-capsule p-4 shadow-2xl space-y-3',
        ev.eventType === 'BUY'
          ? 'border-buy/40'
          : ev.eventType === 'SELL'
            ? 'border-sell/40'
            : 'border-warn/40',
      )}
    >
      <div
        className={cn(
          'absolute inset-x-0 top-0 h-1 origin-left transition-transform duration-500 ease-linear',
          secondsLeft <= 5 ? 'bg-sell' : 'bg-buy-solid',
        )}
        style={{ transform: `scaleX(${ttlRatio})` }}
      />

      <div className="flex items-center justify-between text-xs pt-0.5">
        <span className="flex items-center gap-1.5 font-semibold text-ink">
          <Copy className="h-3.5 w-3.5 text-buy" />
          Master Mirror Proposal ({pending.length})
        </span>
        <span
          className={cn(
            'font-mono text-[11px] tabular-nums font-semibold',
            secondsLeft <= 5 ? 'text-sell' : 'text-warn',
          )}
        >
          {secondsLeft}s
        </span>
      </div>

      <div className="flex items-center gap-2 text-xs font-mono text-ink flex-wrap">
        <Badge tone={ev.eventType === 'BUY' ? 'buy' : ev.eventType === 'SELL' ? 'sell' : 'warn'}>
          {ev.eventType} {ev.symbol}
        </Badge>
        <span className="font-semibold">
          {ev.lots}L @ {formatIdr(ev.price)}
        </span>
        <span className="text-ink-muted text-[11px]">
          → {eligible.length} acc(s)
        </span>
      </div>

      <div className="flex items-center justify-between gap-2 pt-1">
        <button
          type="button"
          onClick={() => setActiveTab('copy')}
          className="text-[11px] font-medium text-accent hover:underline cursor-pointer"
        >
          Open Copy Desk →
        </button>

        <div className="flex items-center gap-1.5">
          <Button
            variant="danger"
            size="xs"
            disabled={Boolean(busyIds[`reject-${first.id}`])}
            onClick={() => void rejectCopyProposal(first.id)}
          >
            <X className="h-3 w-3" />
            Reject
          </Button>
          <Button
            variant="buy"
            size="xs"
            disabled={Boolean(busyIds[`approve-${first.id}`])}
            onClick={() => void approveCopyProposal(first.id)}
          >
            <Check className="h-3 w-3" />
            Approve
          </Button>
        </div>
      </div>
    </div>
  );
}
