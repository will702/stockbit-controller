import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '../../lib/cn';

const MAX_WIDTHS = {
  sm: 'w-[min(24rem,calc(100vw-2rem))]',
  md: 'w-[min(28rem,calc(100vw-2rem))]',
  lg: 'w-[min(32rem,calc(100vw-2rem))]',
  xl: 'w-[min(36rem,calc(100vw-2rem))]',
  '3xl': 'w-[min(48rem,calc(100vw-2rem))]',
} as const;

const TONES = {
  default: 'border-border-strong',
  danger: 'border-sell/45',
  warn: 'border-warn/45',
} as const;

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  icon?: ReactNode;
  maxWidth?: keyof typeof MAX_WIDTHS;
  tone?: keyof typeof TONES;
  children: ReactNode;
  className?: string;
}

/** Native top-layer modal <dialog> with Apple Liquid Glass materialization, light dismiss, and scroll containment. */
export function Dialog({
  open,
  onClose,
  title,
  subtitle,
  icon,
  maxWidth = 'md',
  tone = 'default',
  children,
  className,
}: DialogProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Fallback light-dismiss for browsers without native closedby="any" (e.g. Safari)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !open) return;

    if ('closedBy' in HTMLDialogElement.prototype) return;

    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };

    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={() => onClose()}
      {...({ closedby: 'any' } as Record<string, unknown>)}
    >
      {open && (
        <div
          className={cn(
            'dialog-panel glass-capsule rounded-2xl border shadow-2xl max-h-[88dvh] overflow-y-auto text-ink',
            MAX_WIDTHS[maxWidth],
            TONES[tone],
            className,
          )}
        >
          <div className="flex items-start justify-between gap-3 border-b border-border-hairline px-5 py-4">
            <div className="flex items-start gap-2.5 min-w-0">
              {icon && <span className="mt-0.5 shrink-0">{icon}</span>}
              <div className="min-w-0">
                <h1
                  id={titleId}
                  className="text-sm font-semibold tracking-[-0.015em] text-ink leading-snug"
                >
                  {title}
                </h1>
                {subtitle && (
                  <div className="text-[11px] text-ink-muted mt-0.5">
                    {subtitle}
                  </div>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              aria-label="Close dialog"
              className="neo-raised rounded-lg p-1.5 text-ink-muted hover:text-ink transition-colors cursor-pointer shrink-0"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="p-5">{children}</div>
        </div>
      )}
    </dialog>
  );
}
