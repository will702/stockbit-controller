import { useId, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { cn } from '../../lib/cn';

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
  badge?: ReactNode;
}

export interface SegmentedControlProps<T extends string> {
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  size?: 'xs' | 'sm';
  className?: string;
}

/** Tactile neomorphic pill switcher with spring-animated active thumb. */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  size = 'sm',
  className,
}: SegmentedControlProps<T>) {
  const groupId = useId();

  return (
    <div
      role="tablist"
      className={cn(
        'neo-well inline-flex flex-wrap items-center gap-1 rounded-xl p-1',
        className,
      )}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.value)}
            className={cn(
              'relative inline-flex items-center gap-1.5 rounded-lg font-medium cursor-pointer transition-colors duration-150',
              size === 'xs' ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1.5 text-xs',
              active
                ? 'text-ink font-semibold'
                : 'text-ink-muted hover:text-ink',
            )}
          >
            {active && (
              <motion.span
                layoutId={`seg-thumb-${groupId}`}
                transition={{ type: 'spring', bounce: 0, duration: 0.28 }}
                aria-hidden="true"
                className="neo-raised absolute inset-0 rounded-lg"
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              <span>{opt.label}</span>
              {opt.badge}
            </span>
          </button>
        );
      })}
    </div>
  );
}
