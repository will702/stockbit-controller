import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useControllerStore } from '../stores/useControllerStore';

export function ToastStack() {
  const toasts = useControllerStore((s) => s.toasts);
  const dismissToast = useControllerStore((s) => s.dismissToast);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 w-88 max-w-[92vw]">
      {toasts.map((t) => {
        const styles =
          t.level === 'error'
            ? 'border-rose-500/40 bg-[#1a1014] text-rose-200'
            : t.level === 'warning'
              ? 'border-amber-500/40 bg-[#1a160e] text-amber-200'
              : t.level === 'success'
                ? 'border-emerald-500/40 bg-[#0e1915] text-emerald-200'
                : 'border-[#2b3549] bg-[#11151c] text-zinc-200';

        const Icon =
          t.level === 'error'
            ? XCircle
            : t.level === 'warning'
              ? AlertTriangle
              : t.level === 'success'
                ? CheckCircle2
                : Info;

        return (
          <div
            key={t.id}
            className={`rounded-md border px-3.5 py-2.5 shadow-xl flex items-start gap-2.5 ${styles}`}
          >
            <Icon className="h-4 w-4 mt-0.5 shrink-0" />
            <div className="flex-1 min-w-0">
              <div className="text-xs font-semibold truncate">{t.title}</div>
              {t.detail && (
                <div className="text-[11px] opacity-80 mt-0.5 break-words">
                  {t.detail}
                </div>
              )}
            </div>
            <button
              onClick={() => dismissToast(t.id)}
              className="opacity-60 hover:opacity-100 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
