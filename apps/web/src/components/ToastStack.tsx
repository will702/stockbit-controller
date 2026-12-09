import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { cn } from '../lib/cn';
import { useControllerStore } from '../stores/useControllerStore';

/** Accessible bottom-right Liquid Glass notification stack with spring transitions. */
export function ToastStack() {
  const toasts = useControllerStore((s) => s.toasts);
  const dismissToast = useControllerStore((s) => s.dismissToast);

  if (toasts.length === 0) return null;

  return (
    <div
      role="region"
      aria-label="Notifications"
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 w-96 max-w-[92vw]"
    >
      <AnimatePresence initial={false}>
        {toasts.map((t) => {
          const ringTone =
            t.level === 'error'
              ? 'border-sell/35'
              : t.level === 'warning'
                ? 'border-warn/35'
                : t.level === 'success'
                  ? 'border-buy/35'
                  : 'border-accent/30';

          const iconColor =
            t.level === 'error'
              ? 'text-sell'
              : t.level === 'warning'
                ? 'text-warn'
                : t.level === 'success'
                  ? 'text-buy'
                  : 'text-accent';

          const Icon =
            t.level === 'error'
              ? XCircle
              : t.level === 'warning'
                ? AlertTriangle
                : t.level === 'success'
                  ? CheckCircle2
                  : Info;

          return (
            <motion.div
              key={t.id}
              layout
              initial={{ opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
              transition={{ type: 'spring', bounce: 0, duration: 0.28 }}
              className={cn(
                'glass-capsule rounded-2xl px-3.5 py-3 flex items-start gap-2.5',
                ringTone,
              )}
            >
              <Icon className={cn('h-4 w-4 mt-0.5 shrink-0', iconColor)} />
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-ink truncate">
                    {t.title}
                  </div>
                  <span className="text-[10px] font-mono text-ink-muted shrink-0 tabular-nums">
                    {new Date(t.timestamp).toLocaleTimeString('id-ID', {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}
                  </span>
                </div>
                {t.detail && (
                  <div className="text-[11px] text-ink-secondary mt-0.5 break-words leading-snug">
                    {t.detail}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                aria-label="Dismiss notification"
                className="neo-raised rounded-lg p-1 text-ink-muted hover:text-ink cursor-pointer transition-colors"
              >
                <X className="h-3 w-3" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
