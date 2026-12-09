import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../../lib/cn';

export type BadgeTone = 'neutral' | 'accent' | 'buy' | 'sell' | 'warn' | 'live';

const BADGE_TONES: Record<BadgeTone, string> = {
  neutral:
    'border-border-hairline bg-surface-elevated text-ink-secondary',
  accent: 'border-accent/30 bg-accent/12 text-accent',
  buy: 'border-buy/30 bg-buy/12 text-buy',
  sell: 'border-sell/30 bg-sell/12 text-sell',
  warn: 'border-warn/30 bg-warn/12 text-warn',
  live: 'border-sell/50 bg-sell text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]',
};

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  mono?: boolean;
  children: ReactNode;
}

/** Pill status badge for trading states, protection rules, and telemetry counts. */
export function Badge({
  tone = 'neutral',
  mono = true,
  className,
  children,
  ...rest
}: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold leading-none whitespace-nowrap',
        mono && 'font-mono tabular-nums',
        BADGE_TONES[tone],
        className,
      )}
      {...rest}
    >
      {children}
    </span>
  );
}

export type StatusDotTone = 'ready' | 'warn' | 'danger' | 'muted' | 'accent';

const DOT_TONES: Record<StatusDotTone, string> = {
  ready: 'bg-buy-solid',
  warn: 'bg-warn',
  danger: 'bg-sell',
  muted: 'bg-ink-muted',
  accent: 'bg-accent',
};

/** Small semantic status indicator dot with optional live pulse. */
export function StatusDot({
  tone = 'muted',
  pulse = false,
  className,
}: {
  tone?: StatusDotTone;
  pulse?: boolean;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-block h-1.5 w-1.5 rounded-full shrink-0',
        DOT_TONES[tone],
        pulse && 'animate-pulse',
        className,
      )}
    />
  );
}
