import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AlertOctagon,
  Calculator,
  CandlestickChart,
  Chrome,
  Keyboard,
  Layers,
  Monitor,
  Moon,
  PanelLeft,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sun,
  Terminal,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { cn } from '../lib/cn';
import { setThemePreference } from '../lib/theme';
import { useControllerStore, type ActiveTab } from '../stores/useControllerStore';

const PRESET_TICKERS = ['BBCA', 'BBRI', 'BMRI', 'TLKM', 'ASII', 'BREN'];

interface PaletteItem {
  id: string;
  group: 'Ticker' | 'Workspace' | 'Appearance' | 'Action';
  label: string;
  hint?: string;
  shortcut?: string;
  icon: ReactNode;
  run: () => void;
}

/** Spotlight-style Liquid Glass Cmd/Ctrl+K command palette for ticker switching, navigation, themes, and actions. */
export function CommandPalette({
  open,
  onClose,
  onOpenShortcuts,
  onToggleSidebar,
}: {
  open: boolean;
  onClose: () => void;
  onOpenShortcuts: () => void;
  onToggleSidebar?: () => void;
}) {
  const portfolio = useControllerStore((s) => s.portfolio);
  const market = useControllerStore((s) => s.market);
  const system = useControllerStore((s) => s.system);
  const soundEnabled = useControllerStore((s) => s.soundEnabled);
  const accounts = useControllerStore((s) => s.accounts);
  const setActiveTab = useControllerStore((s) => s.setActiveTab);
  const seedOrderTicket = useControllerStore((s) => s.seedOrderTicket);
  const watchSymbol = useControllerStore((s) => s.watchSymbol);
  const syncRdnNow = useControllerStore((s) => s.syncRdnNow);
  const openTpSlModal = useControllerStore((s) => s.openTpSlModal);
  const launchAllAccounts = useControllerStore((s) => s.launchAllAccounts);
  const toggleSound = useControllerStore((s) => s.toggleSound);
  const setKillSwitch = useControllerStore((s) => s.setKillSwitch);

  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const clean = query.trim();
    const qUpper = clean.toUpperCase();
    const qLower = clean.toLowerCase();

    const list: PaletteItem[] = [];

    // 1. Dynamic ticker match if query looks like an IDX symbol
    if (/^[A-Z0-9-]{2,10}$/.test(qUpper)) {
      list.push({
        id: `watch-${qUpper}`,
        group: 'Ticker',
        label: `Watch & Trade ${qUpper}`,
        hint: 'Switch to Trade cockpit & load orderbook',
        icon: <CandlestickChart className="h-3.5 w-3.5 text-buy" />,
        run: () => {
          seedOrderTicket({ symbol: qUpper });
          void watchSymbol(qUpper);
        },
      });
    }

    // 2. Held & preset tickers
    const heldSymbols = (portfolio?.consolidated ?? []).map((c) => c.symbol);
    const tickerPool = Array.from(new Set([...heldSymbols, ...PRESET_TICKERS]));
    for (const sym of tickerPool) {
      if (sym === qUpper && /^[A-Z0-9-]{2,10}$/.test(qUpper)) continue;
      if (clean && !sym.toLowerCase().includes(qLower)) continue;
      const isHeld = heldSymbols.includes(sym);
      list.push({
        id: `ticker-${sym}`,
        group: 'Ticker',
        label: sym,
        hint: isHeld ? 'Held position · Load in Trade Ticket' : 'Quick ticker · Load orderbook',
        icon: <CandlestickChart className="h-3.5 w-3.5 text-buy" />,
        run: () => {
          seedOrderTicket({ symbol: sym });
          void watchSymbol(sym);
        },
      });
    }

    // 3. Workspaces
    const workspaces: Array<{ id: ActiveTab; label: string; key: string; icon: ReactNode }> = [
      { id: 'trade', label: 'Trade & Positions', key: '1', icon: <CandlestickChart className="h-3.5 w-3.5" /> },
      { id: 'tpsl', label: 'TP / SL Monitor', key: '2', icon: <ShieldCheck className="h-3.5 w-3.5" /> },
      { id: 'copy', label: 'Copy Trade Desk', key: '3', icon: <Users className="h-3.5 w-3.5" /> },
      { id: 'accounts', label: 'Accounts & Profiles', key: '4', icon: <Layers className="h-3.5 w-3.5" /> },
      { id: 'inspector', label: 'Endpoint Inspector', key: '5', icon: <Terminal className="h-3.5 w-3.5" /> },
      { id: 'sizing', label: 'IDX Sizing Lab', key: '6', icon: <Calculator className="h-3.5 w-3.5" /> },
    ];
    for (const ws of workspaces) {
      if (clean && !ws.label.toLowerCase().includes(qLower)) continue;
      list.push({
        id: `ws-${ws.id}`,
        group: 'Workspace',
        label: ws.label,
        hint: 'Switch workspace',
        shortcut: ws.key,
        icon: ws.icon,
        run: () => setActiveTab(ws.id),
      });
    }

    // 4. Appearance & Layout
    const appearanceItems: Array<Omit<PaletteItem, 'group'>> = [
      {
        id: 'theme-light',
        label: 'Switch to Light Mode (Porcelain)',
        hint: 'Anthropic warm alabaster + Stockbit daylight clarity',
        icon: <Sun className="h-3.5 w-3.5 text-warn" />,
        run: () => setThemePreference('light'),
      },
      {
        id: 'theme-dark',
        label: 'Switch to Dark Mode (Smoked Glass)',
        hint: 'Low-light smoked obsidian surfaces',
        icon: <Moon className="h-3.5 w-3.5 text-accent" />,
        run: () => setThemePreference('dark'),
      },
      {
        id: 'theme-system',
        label: 'Follow System Theme',
        hint: 'Sync automatically with macOS / OS appearance',
        icon: <Monitor className="h-3.5 w-3.5 text-ink-secondary" />,
        run: () => setThemePreference('system'),
      },
      ...(onToggleSidebar
        ? [
            {
              id: 'toggle-sidebar',
              label: 'Toggle Left Sidebar Rail',
              hint: 'Expand or collapse workspace navigation',
              shortcut: '[',
              icon: <PanelLeft className="h-3.5 w-3.5 text-ink-secondary" />,
              run: () => onToggleSidebar(),
            },
          ]
        : []),
    ];
    for (const ap of appearanceItems) {
      if (
        clean &&
        !ap.label.toLowerCase().includes(qLower) &&
        !(ap.hint ?? '').toLowerCase().includes(qLower)
      ) {
        continue;
      }
      list.push({ group: 'Appearance', ...ap });
    }

    // 5. Quick Actions
    const isHalted = Boolean(system?.emergencyHalt);
    const defaultSym = heldSymbols[0] ?? market?.quote.symbol ?? 'BBCA';
    const actions: Array<Omit<PaletteItem, 'group'>> = [
      {
        id: 'act-sync-rdn',
        label: 'Sync Live RDN & Portfolio',
        hint: 'Poll balances across open Chrome profiles',
        icon: <RefreshCw className="h-3.5 w-3.5 text-accent" />,
        run: () => void syncRdnNow(),
      },
      {
        id: 'act-new-tpsl',
        label: `New TP / SL Rule (${defaultSym})`,
        hint: 'Configure Hybrid, Native, or Local stops',
        icon: <Plus className="h-3.5 w-3.5 text-buy" />,
        run: () => openTpSlModal({ symbol: defaultSym }),
      },
      ...(accounts.length > 0
        ? [
            {
              id: 'act-launch-all',
              label: `Launch All Chrome Profiles (${accounts.length})`,
              hint: 'Staggered 1.2s session startup',
              icon: <Chrome className="h-3.5 w-3.5 text-buy" />,
              run: () => void launchAllAccounts(accounts.map((a) => a.id)),
            },
          ]
        : []),
      {
        id: 'act-sound',
        label: soundEnabled ? 'Mute Alert Chimes' : 'Enable Alert Chimes',
        hint: 'Toggle sound for fills and copy-trade proposals',
        icon: soundEnabled ? (
          <VolumeX className="h-3.5 w-3.5 text-ink-secondary" />
        ) : (
          <Volume2 className="h-3.5 w-3.5 text-ink-secondary" />
        ),
        run: () => toggleSound(),
      },
      {
        id: 'act-kill',
        label: isHalted ? 'Release Kill Switch (Resume)' : 'Engage Kill Switch (Halt All)',
        hint: isHalted ? 'Allow order execution again' : 'Immediately block all new writes & triggers',
        icon: <AlertOctagon className="h-3.5 w-3.5 text-sell" />,
        run: () => void setKillSwitch(!isHalted),
      },
      {
        id: 'act-shortcuts',
        label: 'Keyboard Shortcuts',
        hint: 'View all global hotkeys',
        shortcut: '?',
        icon: <Keyboard className="h-3.5 w-3.5 text-ink-secondary" />,
        run: () => onOpenShortcuts(),
      },
    ];

    for (const act of actions) {
      if (
        clean &&
        !act.label.toLowerCase().includes(qLower) &&
        !(act.hint ?? '').toLowerCase().includes(qLower)
      ) {
        continue;
      }
      list.push({ group: 'Action', ...act });
    }

    return list;
  }, [
    query,
    portfolio,
    market,
    system,
    soundEnabled,
    accounts,
    seedOrderTicket,
    watchSymbol,
    setActiveTab,
    syncRdnNow,
    openTpSlModal,
    launchAllAccounts,
    toggleSound,
    setKillSwitch,
    onOpenShortcuts,
    onToggleSidebar,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((i) => (items.length === 0 ? 0 : (i + 1) % items.length));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((i) =>
          items.length === 0 ? 0 : (i - 1 + items.length) % items.length,
        );
      } else if (e.key === 'Enter' && items[activeIndex]) {
        e.preventDefault();
        items[activeIndex].run();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, items, activeIndex, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-start justify-center pt-[14vh] px-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="w-full max-w-lg rounded-2xl glass-capsule shadow-2xl overflow-hidden"
      >
        <div className="flex items-center gap-2.5 border-b border-border-hairline px-4 py-3">
          <Search className="h-4 w-4 text-ink-muted shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type an IDX ticker (e.g. BBCA), workspace, theme, or action…"
            className="flex-1 bg-transparent text-xs text-ink placeholder:text-ink-muted focus:outline-none"
          />
          <kbd className="neo-raised rounded-md px-1.5 py-0.5 text-[10px] font-mono text-ink-muted">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-1.5">
          {items.length === 0 ? (
            <div className="py-8 text-center text-xs text-ink-muted">
              No matching tickers, workspaces, or commands.
            </div>
          ) : (
            items.map((item, idx) => {
              const selected = idx === activeIndex;
              const prevGroup = idx > 0 ? items[idx - 1]?.group : null;
              return (
                <div key={item.id}>
                  {item.group !== prevGroup && (
                    <div className="px-3 pt-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                      {item.group}
                    </div>
                  )}
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => {
                      item.run();
                      onClose();
                    }}
                    className={cn(
                      'w-full flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-xs cursor-pointer transition-colors',
                      selected
                        ? 'neo-raised text-ink'
                        : 'text-ink-secondary hover:bg-surface-hover/55',
                    )}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="shrink-0">{item.icon}</span>
                      <div className="min-w-0">
                        <div className="font-medium text-ink truncate">
                          {item.label}
                        </div>
                        {item.hint && (
                          <div className="text-[11px] text-ink-muted truncate">
                            {item.hint}
                          </div>
                        )}
                      </div>
                    </div>
                    {item.shortcut && (
                      <kbd className="neo-raised rounded-md px-1.5 py-0.5 text-[10px] font-mono text-ink-muted shrink-0">
                        {item.shortcut}
                      </kbd>
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-border-hairline bg-surface-subtle/60 px-4 py-2 text-[10px] text-ink-muted">
          <span>↑↓ Navigate · ↵ Execute · ESC Close</span>
          <span className="font-mono">⌘K / Ctrl+K</span>
        </div>
      </div>
    </div>
  );
}
