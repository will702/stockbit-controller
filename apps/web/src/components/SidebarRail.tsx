import {
  Activity,
  Calculator,
  CandlestickChart,
  Keyboard,
  Layers,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Radio,
  ShieldCheck,
  Sun,
  Terminal,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { cn } from '../lib/cn';
import { useTheme, type ThemePreference } from '../lib/theme';
import { useControllerStore, type ActiveTab } from '../stores/useControllerStore';
import { StatusDot } from './ui/Badge';

interface NavItem {
  id: ActiveTab;
  hotkey: string;
  label: string;
  shortLabel: string;
  icon: typeof Layers;
  badge?: string;
  badgeTone?: 'alert' | 'danger' | 'normal';
}

/** Collapsible ClickUp + macOS Liquid Glass left navigation rail with fleet telemetry & theme controls. */
export function SidebarRail({
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  onOpenShortcuts,
}: {
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onOpenShortcuts: () => void;
}) {
  const activeTab = useControllerStore((s) => s.activeTab);
  const setActiveTab = useControllerStore((s) => s.setActiveTab);
  const accounts = useControllerStore((s) => s.accounts);
  const system = useControllerStore((s) => s.system);
  const portfolio = useControllerStore((s) => s.portfolio);
  const copyProposals = useControllerStore((s) => s.copyProposals);
  const copyTradeRules = useControllerStore((s) => s.copyTradeRules);
  const soundEnabled = useControllerStore((s) => s.soundEnabled);
  const toggleSound = useControllerStore((s) => s.toggleSound);
  const wsConnected = useControllerStore((s) => s.wsConnected);

  const { preference, setPreference } = useTheme();

  const openCount = accounts.filter((a) => a.runtime.browserOpen).length;
  const readyCount = accounts.filter(
    (a) => a.runtime.authState === 'TRADING_READY',
  ).length;
  const pinLockedCount = accounts.filter(
    (a) => a.runtime.authState === 'DATA_ONLY',
  ).length;
  const recordingCount = system?.recordingAccountIds.length ?? 0;
  const openOrdersCount = portfolio?.openOrders.length ?? 0;
  const armedTpSlCount = system?.armedTpSlCount ?? 0;
  const pausedAfterRestartCount = system?.pausedAfterRestartCount ?? 0;
  const pendingCopyCount = copyProposals.filter(
    (p) => p.status === 'PENDING',
  ).length;
  const enabledCopyCount = copyTradeRules.filter((r) => r.enabled).length;

  const tradingItems: NavItem[] = [
    {
      id: 'trade',
      hotkey: '1',
      label: 'Trade & Positions',
      shortLabel: 'Trade',
      icon: CandlestickChart,
      badge: openOrdersCount > 0 ? `${openOrdersCount}` : undefined,
    },
    {
      id: 'tpsl',
      hotkey: '2',
      label: 'TP / SL Monitor',
      shortLabel: 'TP/SL',
      icon: ShieldCheck,
      badge:
        pausedAfterRestartCount > 0
          ? `${pausedAfterRestartCount} PAUSED`
          : armedTpSlCount > 0
            ? `${armedTpSlCount}`
            : undefined,
      badgeTone: pausedAfterRestartCount > 0 ? 'alert' : 'normal',
    },
    {
      id: 'copy',
      hotkey: '3',
      label: 'Copy Trade',
      shortLabel: 'Copy',
      icon: Users,
      badge:
        pendingCopyCount > 0
          ? `${pendingCopyCount} NEW`
          : enabledCopyCount > 0
            ? `${enabledCopyCount}`
            : undefined,
      badgeTone: pendingCopyCount > 0 ? 'alert' : 'normal',
    },
  ];

  const opsItems: NavItem[] = [
    {
      id: 'accounts',
      hotkey: '4',
      label: 'Accounts & Profiles',
      shortLabel: 'Accounts',
      icon: Layers,
      badge: `${accounts.length}`,
    },
    {
      id: 'inspector',
      hotkey: '5',
      label: 'Endpoint Inspector',
      shortLabel: 'Inspector',
      icon: Terminal,
      badge:
        recordingCount > 0
          ? 'REC'
          : system
            ? `${system.boundReadCount + system.boundWriteCount}/14`
            : undefined,
      badgeTone: recordingCount > 0 ? 'danger' : 'normal',
    },
    {
      id: 'sizing',
      hotkey: '6',
      label: 'IDX Sizing Lab',
      shortLabel: 'Sizing Lab',
      icon: Calculator,
    },
  ];

  const handleSelectTab = (tab: ActiveTab) => {
    setActiveTab(tab);
    onCloseMobile();
  };

  const renderGroup = (title: string, items: NavItem[], layoutScope: string) => (
    <div className="space-y-1">
      {!collapsed && (
        <div className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
          {title}
        </div>
      )}
      {items.map((item) => {
        const Icon = item.icon;
        const active = activeTab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => handleSelectTab(item.id)}
            title={collapsed ? `${item.label} (${item.hotkey})` : undefined}
            className={cn(
              'group relative w-full flex items-center rounded-xl text-xs font-medium cursor-pointer transition-colors duration-150',
              collapsed ? 'justify-center px-2 py-2.5' : 'justify-between gap-2 px-2.5 py-2',
              active
                ? 'text-ink font-semibold'
                : 'text-ink-secondary hover:text-ink hover:bg-surface-hover/55',
            )}
          >
            {active && (
              <motion.span
                layoutId={`sidebar-active-pill-${layoutScope}`}
                transition={{ type: 'spring', bounce: 0, duration: 0.3 }}
                aria-hidden="true"
                className="neo-raised absolute inset-0 rounded-xl"
              />
            )}

            <span className="relative z-10 flex items-center gap-2.5 min-w-0">
              <Icon
                className={cn(
                  'h-4 w-4 shrink-0 transition-colors',
                  active ? 'text-buy' : 'text-ink-muted group-hover:text-ink-secondary',
                )}
              />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </span>

            {!collapsed && (
              <span className="relative z-10 flex items-center gap-1.5 shrink-0">
                {item.badge && (
                  <span
                    className={cn(
                      'rounded-full px-1.5 py-0.5 text-[10px] font-mono tabular-nums leading-none font-semibold',
                      item.badgeTone === 'danger'
                        ? 'bg-sell/15 text-sell animate-pulse'
                        : item.badgeTone === 'alert'
                          ? 'bg-warn/15 text-warn'
                          : active
                            ? 'bg-buy/12 text-buy'
                            : 'bg-surface-elevated text-ink-secondary',
                    )}
                  >
                    {item.badge}
                  </span>
                )}
                <kbd className="rounded-md border border-border-hairline bg-surface-subtle px-1.5 py-0.5 text-[9px] font-mono text-ink-muted">
                  {item.hotkey}
                </kbd>
              </span>
            )}
          </button>
        );
      })}
    </div>
  );

  const themeOptions: Array<{
    value: ThemePreference;
    label: string;
    icon: typeof Sun;
  }> = [
    { value: 'light', label: 'Light theme', icon: Sun },
    { value: 'system', label: 'System theme', icon: Monitor },
    { value: 'dark', label: 'Dark theme', icon: Moon },
  ];

  const renderRailContent = (isMobileDrawer: boolean) => {
    const isCollapsed = isMobileDrawer ? false : collapsed;
    const scope = isMobileDrawer ? 'mobile' : 'desktop';

    return (
      <div className="flex h-full flex-col justify-between p-3 select-none">
        <div className="space-y-5">
          {/* Brand Crest + Collapse Control */}
          <div
            className={cn(
              'flex items-center gap-2.5',
              isCollapsed ? 'justify-center' : 'justify-between px-1',
            )}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-8 w-8 rounded-xl bg-buy-solid text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_2px_8px_-2px_rgba(0,171,107,0.4)] flex items-center justify-center shrink-0">
                <Activity className="h-4 w-4" />
              </div>
              {!isCollapsed && (
                <div className="min-w-0 leading-tight">
                  <div className="text-[13px] font-bold tracking-[-0.02em] text-ink truncate">
                    Stockbit
                  </div>
                  <div className="text-[10px] font-mono text-ink-muted truncate">
                    Multi-Account Desk
                  </div>
                </div>
              )}
            </div>

            {isMobileDrawer ? (
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Close navigation menu"
                className="neo-raised rounded-lg p-1.5 text-ink-muted hover:text-ink cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            ) : (
              !isCollapsed && (
                <button
                  type="button"
                  onClick={onToggleCollapse}
                  title="Collapse sidebar ([)"
                  aria-label="Collapse sidebar"
                  className="neo-raised rounded-lg p-1.5 text-ink-muted hover:text-ink cursor-pointer transition-colors shrink-0"
                >
                  <PanelLeftClose className="h-3.5 w-3.5" />
                </button>
              )
            )}
          </div>

          {isCollapsed && !isMobileDrawer && (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={onToggleCollapse}
                title="Expand sidebar ([)"
                aria-label="Expand sidebar"
                className="neo-raised rounded-lg p-1.5 text-ink-muted hover:text-ink cursor-pointer transition-colors"
              >
                <PanelLeftOpen className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Grouped Workspace Links */}
          <nav aria-label="Workspaces" className="space-y-5">
            {renderGroup('Trading', tradingItems, scope)}
            {renderGroup('Operations', opsItems, scope)}
          </nav>
        </div>

        {/* Footer: Fleet Telemetry Card + Theme & Utility Controls */}
        <div className="space-y-2.5 pt-3 border-t border-border-hairline">
          <button
            type="button"
            onClick={() => handleSelectTab('accounts')}
            title="Open Accounts & Profiles fleet"
            className={cn(
              'neo-well w-full rounded-xl cursor-pointer transition-colors hover:border-border-strong text-left',
              isCollapsed ? 'p-2 flex flex-col items-center gap-1' : 'p-2.5 space-y-1.5',
            )}
          >
            <div
              className={cn(
                'flex items-center justify-between gap-2 w-full',
                isCollapsed && 'justify-center',
              )}
            >
              <span className="inline-flex items-center gap-1.5 text-[11px] font-mono tabular-nums font-semibold text-ink">
                <Radio
                  className={cn(
                    'h-3.5 w-3.5 shrink-0',
                    readyCount > 0 ? 'text-buy' : 'text-ink-muted',
                  )}
                />
                <span>
                  {readyCount}/{accounts.length}
                </span>
                {!isCollapsed && (
                  <span className="font-sans font-normal text-ink-secondary">
                    Ready
                  </span>
                )}
              </span>

              {!isCollapsed && (
                <span
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9px] font-mono font-semibold',
                    wsConnected
                      ? 'bg-buy/12 text-buy'
                      : 'bg-sell/12 text-sell',
                  )}
                >
                  <StatusDot
                    tone={wsConnected ? 'ready' : 'danger'}
                    pulse={wsConnected}
                  />
                  {wsConnected ? 'SYNC' : 'OFF'}
                </span>
              )}
            </div>

            {!isCollapsed && (
              <div className="flex items-center justify-between text-[10px] font-mono text-ink-muted">
                <span>{openCount} Chrome open</span>
                {pinLockedCount > 0 && (
                  <span className="text-warn font-semibold">
                    {pinLockedCount} PIN locked
                  </span>
                )}
              </div>
            )}
          </button>

          {/* Theme Switcher + Sound + Shortcuts */}
          <div
            className={cn(
              'flex items-center gap-1.5',
              isCollapsed ? 'flex-col' : 'justify-between',
            )}
          >
            {!isCollapsed ? (
              <div
                role="group"
                aria-label="Color theme"
                className="neo-well inline-flex items-center gap-0.5 rounded-xl p-0.5"
              >
                {themeOptions.map((opt) => {
                  const Icon = opt.icon;
                  const active = preference === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setPreference(opt.value)}
                      title={opt.label}
                      aria-label={opt.label}
                      aria-pressed={active}
                      className={cn(
                        'rounded-lg p-1.5 cursor-pointer transition-all duration-150',
                        active
                          ? 'neo-raised text-ink'
                          : 'text-ink-muted hover:text-ink',
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </button>
                  );
                })}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  const next: ThemePreference =
                    preference === 'system'
                      ? 'light'
                      : preference === 'light'
                        ? 'dark'
                        : 'system';
                  setPreference(next);
                }}
                title={`Theme: ${preference} (click to cycle)`}
                aria-label="Cycle color theme"
                className="neo-raised rounded-lg p-1.5 text-ink-secondary hover:text-ink cursor-pointer"
              >
                {preference === 'light' ? (
                  <Sun className="h-3.5 w-3.5" />
                ) : preference === 'dark' ? (
                  <Moon className="h-3.5 w-3.5" />
                ) : (
                  <Monitor className="h-3.5 w-3.5" />
                )}
              </button>
            )}

            <div className={cn('flex items-center gap-1', isCollapsed && 'flex-col')}>
              <button
                type="button"
                onClick={toggleSound}
                aria-label={soundEnabled ? 'Mute alert chimes' : 'Enable alert chimes'}
                title={
                  soundEnabled
                    ? 'Sound Alerts ON (Click to mute)'
                    : 'Sound Alerts MUTED (Click to enable)'
                }
                className={cn(
                  'neo-raised rounded-lg p-1.5 cursor-pointer transition-colors',
                  soundEnabled ? 'text-ink-secondary hover:text-ink' : 'text-ink-muted',
                )}
              >
                {soundEnabled ? (
                  <Volume2 className="h-3.5 w-3.5" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5" />
                )}
              </button>

              <button
                type="button"
                onClick={onOpenShortcuts}
                aria-label="Keyboard shortcuts"
                title="Keyboard Shortcuts (?)"
                className="neo-raised rounded-lg p-1.5 text-ink-secondary hover:text-ink cursor-pointer transition-colors"
              >
                <Keyboard className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Desktop Sticky Liquid Glass Sidebar Rail */}
      <aside
        className={cn(
          'hidden lg:block sticky top-0 h-screen shrink-0 glass-rail border-r border-border-hairline transition-[width] duration-200 ease-[var(--ease-snappy)] z-20',
          collapsed ? 'w-[68px]' : 'w-[258px]',
        )}
      >
        {renderRailContent(false)}
      </aside>

      {/* Mobile Slide-Over Liquid Glass Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onCloseMobile();
          }}
        >
          <div className="fixed inset-0 bg-black/45 backdrop-blur-xs" onClick={onCloseMobile} />
          <aside className="relative z-10 w-[264px] max-w-[82vw] h-full glass-rail border-r border-border-strong shadow-2xl">
            {renderRailContent(true)}
          </aside>
        </div>
      )}
    </>
  );
}
