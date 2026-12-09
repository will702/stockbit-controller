import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../../lib/cn';

/** Base recessed neomorphic surface for text/number inputs without imposing width. */
export const INPUT_SURFACE =
  'neo-well rounded-xl px-3 py-1.5 text-xs text-ink placeholder:text-ink-muted transition-[border-color,box-shadow,background-color] duration-150 hover:border-border-strong focus:border-accent focus:bg-surface focus:ring-2 focus:ring-accent/15 focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed';

/** Full-width input class contract. */
export const INPUT_CLASS = `w-full ${INPUT_SURFACE}`;

/** Base recessed surface for select dropdowns without imposing width. */
export const SELECT_SURFACE =
  'neo-well rounded-xl px-3 py-1.5 text-xs text-ink transition-[border-color,box-shadow,background-color] duration-150 hover:border-border-strong focus:border-accent focus:bg-surface focus:ring-2 focus:ring-accent/15 focus:outline-none disabled:opacity-60 cursor-pointer';

/** Full-width select dropdown class contract. */
export const SELECT_CLASS = `w-full ${SELECT_SURFACE}`;

export type PanelVariant = 'default' | 'well' | 'glass';

const PANEL_VARIANTS: Record<PanelVariant, string> = {
  default: 'rounded-2xl neo-panel',
  well: 'rounded-xl neo-well',
  glass: 'rounded-2xl glass-capsule',
};

export interface PanelProps extends HTMLAttributes<HTMLDivElement> {
  variant?: PanelVariant;
  children: ReactNode;
}

/** Tactile dual-theme surface container (solid neo-panel, recessed neo-well, or Liquid Glass chrome). */
export function Panel({
  variant = 'default',
  className,
  children,
  ...rest
}: PanelProps) {
  return (
    <div className={cn(PANEL_VARIANTS[variant], className)} {...rest}>
      {children}
    </div>
  );
}

export interface PanelHeaderProps {
  title: ReactNode;
  subtitle?: ReactNode;
  icon?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

/** Uniform panel header with left-aligned title/icon and right-aligned action slots. */
export function PanelHeader({
  title,
  subtitle,
  icon,
  actions,
  className,
}: PanelHeaderProps) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-2.5 border-b border-border-hairline px-4 py-3',
        className,
      )}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        {icon && <span className="shrink-0 text-ink-secondary">{icon}</span>}
        <div className="min-w-0">
          <div className="text-[13px] font-semibold tracking-[-0.015em] text-ink truncate">
            {title}
          </div>
          {subtitle && (
            <div className="text-[11px] text-ink-muted truncate mt-0.5">
              {subtitle}
            </div>
          )}
        </div>
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {actions}
        </div>
      )}
    </div>
  );
}
