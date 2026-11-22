import { useEffect, useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import { useControllerStore } from '../stores/useControllerStore';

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

  useEffect(() => {
    if (!first) return;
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

  return (
    <div className="fixed bottom-4 left-4 z-50 w-96 max-w-[92vw] rounded-lg border border-sky-500/50 bg-[#0f1622] p-3.5 shadow-2xl space-y-2.5">
      <div className="flex items-center justify-between text-xs">
        <span className="flex items-center gap-1.5 font-semibold text-sky-300">
          <Copy className="h-3.5 w-3.5" />
          Master Mirror Proposal ({pending.length})
        </span>
        <span className="font-mono text-[11px] text-amber-300 tabular-nums">
          {secondsLeft}s
        </span>
      </div>

      <div className="text-xs font-mono text-zinc-100">
        {ev.eventType} <strong>{ev.symbol}</strong>{' '}
        {ev.eventType !== 'CANCEL' &&
          `${ev.lots} lots @ Rp ${ev.price.toLocaleString('id-ID')}`}
      </div>

      <div className="text-[11px] text-zinc-400">
        {eligible.length} eligible follower(s):{' '}
        {eligible.map((l) => `${l.followerAccountLabel} (${l.lots})`).join(', ') ||
          'None'}
      </div>

      <div className="flex items-center justify-between gap-2 pt-1">
        <button
          onClick={() => setActiveTab('copy')}
          className="text-[11px] text-sky-400 hover:underline cursor-pointer"
        >
          Open Copy Desk
        </button>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => void rejectCopyProposal(first.id)}
            className="rounded border border-[#2a3447] bg-[#171c26] px-2.5 py-1 text-xs text-zinc-300 hover:text-rose-300 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
          <button
            disabled={
              Boolean(busyIds[`copy-approve-${first.id}`]) ||
              secondsLeft <= 0 ||
              eligible.length === 0
            }
            onClick={() => void approveCopyProposal(first.id)}
            className="flex items-center gap-1 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-3 py-1 text-xs font-semibold text-white cursor-pointer"
          >
            <Check className="h-3.5 w-3.5" />
            Mirror Now
          </button>
        </div>
      </div>
    </div>
  );
}
