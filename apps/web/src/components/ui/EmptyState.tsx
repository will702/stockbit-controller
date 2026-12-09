import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

export interface EmptyStateProps {
  icon: ReactNode;
  title: string;
  description: ReactNode;
  action?: ReactNode;
  className?: string;
}

/** Calm editorial empty state with recessed neomorphic icon badge and optional primary CTA. */
export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center px-6 py-12',
        className,
      )}
    >
      <div className="neo-well h-11 w-11 rounded-2xl flex items-center justify-center text-ink-muted mb-3.5">
        {icon}
      </div>
      <h3 className="text-[13px] font-semibold tracking-[-0.015em] text-ink">
        {title}
      </h3>
      <p className="text-xs text-ink-muted max-w-md mt-1.5 leading-relaxed">
        {description}
      </p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
