import { cn } from '../../lib/cn';

/** Base animated skeleton block matching dual-theme recessed surfaces. */
export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'animate-pulse rounded-lg bg-surface-hover/85',
        className,
      )}
    />
  );
}

/** 4-card KPI strip skeleton used during initial hydration. */
export function KpiSkeletonStrip() {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
      {Array.from({ length: 4 }).map((_, idx) => (
        <div
          key={idx}
          className="neo-panel rounded-2xl p-4 space-y-2.5"
        >
          <Skeleton className="h-2.5 w-24" />
          <Skeleton className="h-6 w-32" />
          <Skeleton className="h-2.5 w-20" />
        </div>
      ))}
    </div>
  );
}

/** Table skeleton rows for initial loading states. */
export function TableSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="p-4 space-y-3">
      {Array.from({ length: rows }).map((_, idx) => (
        <div key={idx} className="flex items-center justify-between gap-3">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-32" />
        </div>
      ))}
    </div>
  );
}
