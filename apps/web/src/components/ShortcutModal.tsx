import { Keyboard } from 'lucide-react';
import { Dialog } from './ui/Dialog';

const SHORTCUTS = [
  { keys: ['⌘K', 'Ctrl+K'], desc: 'Open Spotlight Command Palette (watch ticker, switch tab, theme, actions)' },
  { keys: ['['], desc: 'Collapse or expand the left workspace sidebar rail' },
  { keys: ['1'], desc: 'Switch to Trade & Positions cockpit' },
  { keys: ['2'], desc: 'Switch to TP / SL Monitor' },
  { keys: ['3'], desc: 'Switch to Copy Trade Desk' },
  { keys: ['4'], desc: 'Switch to Accounts & Profiles fleet' },
  { keys: ['5'], desc: 'Switch to Endpoint Inspector' },
  { keys: ['6'], desc: 'Switch to IDX Sizing Lab' },
  { keys: ['?'], desc: 'Show or hide this keyboard shortcuts reference' },
  { keys: ['Esc'], desc: 'Dismiss active modal, preview, drawer, or command palette' },
];

/** Keyboard shortcuts reference dialog opened via `?` or sidebar footer button. */
export function ShortcutModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Keyboard Shortcuts"
      subtitle="Global terminal hotkeys (ignored while typing inside form inputs)"
      icon={<Keyboard className="h-4 w-4 text-accent" />}
      maxWidth="md"
    >
      <div className="neo-well divide-y divide-border-hairline rounded-xl overflow-hidden">
        {SHORTCUTS.map((row) => (
          <div
            key={row.desc}
            className="flex items-center justify-between gap-4 px-3.5 py-2.5 text-xs"
          >
            <span className="text-ink-secondary">{row.desc}</span>
            <div className="flex items-center gap-1 shrink-0">
              {row.keys.map((k) => (
                <kbd
                  key={k}
                  className="neo-raised rounded-md px-2 py-0.5 text-[10px] font-mono font-semibold text-ink"
                >
                  {k}
                </kbd>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Dialog>
  );
}
