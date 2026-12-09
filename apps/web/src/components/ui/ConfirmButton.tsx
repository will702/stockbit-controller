import { useEffect, useState, type ReactNode } from 'react';
import { cn } from '../../lib/cn';

export interface ConfirmButtonProps {
  onConfirm: () => void | Promise<void>;
  confirmLabel?: string;
  title?: string;
  ariaLabel?: string;
  disabled?: boolean;
  iconOnly?: boolean;
  size?: 'xs' | 'sm';
  variant?: 'neutral' | 'danger' | 'warning';
  className?: string;
  children: ReactNode;
}

const IDLE_STYLES = {
  neutral:
    'neo-raised text-ink-secondary hover:border-sell/40 hover:bg-sell/12 hover:text-sell',
  danger:
    'border-sell/35 bg-sell/12 text-sell hover:bg-sell/20',
  warning:
    'border-warn/35 bg-warn/12 text-warn hover:bg-warn/20',
} as const;

/** Two-step inline destructive confirmation button that auto-resets after 3.5 seconds. */
export function ConfirmButton({
  onConfirm,
  confirmLabel = 'Confirm?',
  title,
  ariaLabel,
  disabled = false,
  iconOnly = false,
  size = 'sm',
  variant = 'neutral',
  className,
  children,
}: ConfirmButtonProps) {
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 3500);
    return () => clearTimeout(timer);
  }, [armed]);

  const handleClick = () => {
    if (disabled) return;
    if (!armed) {
      setArmed(true);
      return;
    }
    setArmed(false);
    void onConfirm();
  };

  return (
    <button
      type="button"
      disabled={disabled}
      title={armed ? `Click again to ${confirmLabel.toLowerCase()}` : title}
      aria-label={ariaLabel ?? title}
      onClick={handleClick}
      onBlur={() => setArmed(false)}
      className={cn(
        'inline-flex items-center justify-center border font-medium whitespace-nowrap cursor-pointer select-none',
        'transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.97]',
        'disabled:opacity-40 disabled:pointer-events-none',
        size === 'xs' ? 'h-6.5 text-[11px] rounded-lg gap-1' : 'h-8 text-xs rounded-xl gap-1.5',
        armed
          ? 'border-sell bg-sell text-white font-semibold px-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]'
          : cn(
              IDLE_STYLES[variant],
              iconOnly ? (size === 'xs' ? 'w-6.5 px-0' : 'w-8 px-0') : 'px-2.5',
            ),
        className,
      )}
    >
      {armed ? confirmLabel : children}
    </button>
  );
}
