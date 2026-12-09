import { Loader2 } from 'lucide-react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '../../lib/cn';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'ghost'
  | 'buy'
  | 'sell'
  | 'danger'
  | 'warning';

export type ButtonSize = 'xs' | 'sm' | 'md';

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'border-accent/40 bg-accent text-white font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.24),0_2px_8px_-2px_rgba(29,78,216,0.38)] hover:brightness-110',
  secondary:
    'neo-raised text-ink-secondary hover:bg-surface-elevated hover:text-ink hover:border-border-strong',
  ghost:
    'border-transparent bg-transparent text-ink-secondary hover:bg-surface-elevated hover:text-ink',
  buy: 'border-buy/40 bg-buy-solid text-white font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_2px_10px_-2px_rgba(0,171,107,0.38)] hover:brightness-105',
  sell: 'border-sell/40 bg-sell text-white font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.24),0_2px_10px_-2px_rgba(238,74,73,0.36)] hover:brightness-105',
  danger:
    'border-sell/30 bg-sell/12 text-sell hover:bg-sell/20 hover:border-sell/45 font-medium',
  warning:
    'border-warn/30 bg-warn/12 text-warn hover:bg-warn/20 hover:border-warn/45 font-medium',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: 'h-6.5 px-2.5 text-[11px] rounded-lg gap-1',
  sm: 'h-8 px-3 text-xs rounded-xl gap-1.5',
  md: 'h-9.5 px-4 text-xs rounded-xl gap-2',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  children: ReactNode;
}

/** Tactile button primitive with specular top-bevel, semantic Stockbit fills, and instant pointer-down feedback. */
export function Button({
  variant = 'secondary',
  size = 'sm',
  loading = false,
  disabled,
  type = 'button',
  className,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cn(
        'inline-flex items-center justify-center border font-medium whitespace-nowrap cursor-pointer select-none',
        'transition-[background-color,border-color,color,filter,transform,box-shadow] duration-150',
        'active:scale-[0.97] disabled:opacity-50 disabled:pointer-events-none',
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        className,
      )}
      {...rest}
    >
      {loading && <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />}
      {children}
    </button>
  );
}
