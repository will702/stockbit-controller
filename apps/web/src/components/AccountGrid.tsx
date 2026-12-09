import { useMemo, useState, type FormEvent } from 'react';
import {
  Chrome,
  Crown,
  Edit3,
  ExternalLink,
  FolderKanban,
  Gauge,
  Play,
  Plus,
  Power,
  Radio,
  RefreshCw,
  RotateCcw,
  Square,
  Trash2,
  Wallet,
} from 'lucide-react';
import type {
  AccountAuthState,
  AccountGroup,
  AccountRdnSyncStatus,
  AccountWithRuntime,
  CreateAccountInput,
} from '@stockbit-controller/shared';
import { cn } from '../lib/cn';
import { formatIdr } from '../lib/format';
import { useControllerStore } from '../stores/useControllerStore';
import { Badge, StatusDot, type BadgeTone } from './ui/Badge';
import { Button } from './ui/Button';
import { ConfirmButton } from './ui/ConfirmButton';
import { Dialog } from './ui/Dialog';
import { EmptyState } from './ui/EmptyState';
import { INPUT_CLASS, INPUT_SURFACE, Panel } from './ui/Panel';
import { KpiSkeletonStrip } from './ui/Skeleton';

type StatusFilter = 'ALL' | 'READY' | 'PIN_LOCKED' | 'OPEN';

function formatExpiryInfo(expUnixSec: number | null): {
  text: string | null;
  toneClass: string;
} {
  if (!expUnixSec) return { text: null, toneClass: 'text-ink-muted' };
  const diffSec = Math.floor(expUnixSec - Date.now() / 1000);
  if (diffSec <= 0) return { text: 'expired', toneClass: 'text-sell font-semibold' };
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const text = hrs >= 1 ? `${hrs}h ${mins}m` : `${mins}m`;
  const toneClass = diffSec <= 3600 ? 'text-warn' : 'text-buy';
  return { text, toneClass };
}

function authBadgeProps(state: AccountAuthState): {
  label: string;
  tone: BadgeTone;
  dot: 'ready' | 'warn' | 'danger' | 'accent' | 'muted';
  pulse?: boolean;
} {
  switch (state) {
    case 'TRADING_READY':
      return { label: 'TRADING READY', tone: 'buy', dot: 'ready' };
    case 'DATA_ONLY':
      return { label: 'DATA ONLY · PIN LOCKED', tone: 'warn', dot: 'warn' };
    case 'LOGGED_OUT':
      return { label: 'CHROME OPEN · LOG IN', tone: 'accent', dot: 'accent' };
    case 'STARTING':
      return {
        label: 'LAUNCHING…',
        tone: 'accent',
        dot: 'accent',
        pulse: true,
      };
    case 'ERROR':
      return { label: 'ERROR', tone: 'sell', dot: 'danger' };
    case 'CHROME_CLOSED':
    default:
      return { label: 'CHROME CLOSED', tone: 'neutral', dot: 'muted' };
  }
}

function rdnStatusBadgeProps(sync?: AccountRdnSyncStatus): {
  label: string;
  tone: BadgeTone;
  title?: string;
} | null {
  if (!sync || sync.state === 'CHROME_CLOSED') return null;
  switch (sync.state) {
    case 'SYNCED':
      return {
        label:
          sync.source === 'PASSIVE_CHROME' ? 'CHROME · SYNCED' : 'AUTO · SYNCED',
        tone: 'buy',
        title: sync.lastSyncedAt
          ? `Last synced at ${new Date(sync.lastSyncedAt).toLocaleTimeString('id-ID')}`
          : undefined,
      };
    case 'PENDING_ENDPOINT':
      return {
        label: 'Open Portfolio once',
        tone: 'accent',
        title:
          'Visit Portfolio/Order once in any Chrome window to auto-discover RDN endpoint',
      };
    case 'PIN_LOCKED':
      return { label: 'Unlock PIN to sync', tone: 'warn' };
    case 'WAITING_LOGIN':
      return { label: 'Log in to sync', tone: 'accent' };
    case 'ERROR':
      return {
        label: 'Sync error',
        tone: 'sell',
        title: sync.lastError ?? 'Failed to poll RDN balance',
      };
    default:
      return null;
  }
}

/** Multi-account Chrome profile fleet manager with telemetry strip, status/group filters, and 2-step destructive safeguards. */
export function AccountGrid() {
  const accounts = useControllerStore((s) => s.accounts);
  const groups = useControllerStore((s) => s.groups);
  const system = useControllerStore((s) => s.system);
  const portfolio = useControllerStore((s) => s.portfolio);
  const initialLoaded = useControllerStore((s) => s.initialLoaded);
  const busyIds = useControllerStore((s) => s.busyIds);
  const createAccount = useControllerStore((s) => s.createAccount);
  const updateAccount = useControllerStore((s) => s.updateAccount);
  const deleteAccount = useControllerStore((s) => s.deleteAccount);
  const launchAccount = useControllerStore((s) => s.launchAccount);
  const closeAccount = useControllerStore((s) => s.closeAccount);
  const focusAccount = useControllerStore((s) => s.focusAccount);
  const launchAllAccounts = useControllerStore((s) => s.launchAllAccounts);
  const closeAllAccounts = useControllerStore((s) => s.closeAllAccounts);
  const resetDryRun = useControllerStore((s) => s.resetDryRun);
  const setDryRunWalletCash = useControllerStore((s) => s.setDryRunWalletCash);
  const updateRdnSyncConfig = useControllerStore((s) => s.updateRdnSyncConfig);
  const syncRdnNow = useControllerStore((s) => s.syncRdnNow);
  const setRecording = useControllerStore((s) => s.setRecording);
  const setActiveTab = useControllerStore((s) => s.setActiveTab);

  const [selectedGroupId, setSelectedGroupId] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [editingAccount, setEditingAccount] =
    useState<AccountWithRuntime | null>(null);
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [showGroupsModal, setShowGroupsModal] = useState(false);
  const [editingWalletId, setEditingWalletId] = useState<string | null>(null);
  const [walletCashInput, setWalletCashInput] = useState('');

  const balanceMap = useMemo(
    () => new Map((portfolio?.balances ?? []).map((b) => [b.accountId, b])),
    [portfolio],
  );
  const liveBalanceMap = useMemo(
    () => new Map((portfolio?.liveBalances ?? []).map((b) => [b.accountId, b])),
    [portfolio],
  );
  const rdnSync = portfolio?.rdnSync;
  const autoSyncEnabled = rdnSync?.autoSyncEnabled ?? true;
  const autoSyncIntervalMs = rdnSync?.intervalMs ?? 15_000;
  const isDryRun = system?.tradingMode !== 'LIVE';

  const groupMap = useMemo(
    () => new Map(groups.map((g) => [g.id, g])),
    [groups],
  );

  const fleetStats = useMemo(() => {
    const ready = accounts.filter(
      (a) => a.runtime.authState === 'TRADING_READY',
    ).length;
    const pinLocked = accounts.filter(
      (a) => a.runtime.authState === 'DATA_ONLY',
    ).length;
    const open = accounts.filter((a) => a.runtime.browserOpen).length;
    const totalLiveRdn = (portfolio?.liveBalances ?? []).reduce(
      (s, b) => s + b.rdnCashIdr,
      0,
    );
    return {
      total: accounts.length,
      ready,
      pinLocked,
      open,
      totalLiveRdn,
    };
  }, [accounts, portfolio?.liveBalances]);

  const visibleAccounts = useMemo(() => {
    return accounts.filter((a) => {
      if (selectedGroupId !== 'ALL' && !a.groupIds.includes(selectedGroupId)) {
        return false;
      }
      if (statusFilter === 'READY' && a.runtime.authState !== 'TRADING_READY') {
        return false;
      }
      if (statusFilter === 'PIN_LOCKED' && a.runtime.authState !== 'DATA_ONLY') {
        return false;
      }
      if (statusFilter === 'OPEN' && !a.runtime.browserOpen) {
        return false;
      }
      return true;
    });
  }, [accounts, selectedGroupId, statusFilter]);

  const openCreateModal = () => {
    setEditingAccount(null);
    setShowAccountModal(true);
  };

  const openEditModal = (acc: AccountWithRuntime) => {
    setEditingAccount(acc);
    setShowAccountModal(true);
  };

  return (
    <div className="space-y-4">
      {/* Fleet Health Telemetry Strip */}
      {!initialLoaded ? (
        <KpiSkeletonStrip />
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <Panel className="p-3 font-mono tabular-nums">
            <div className="text-[10px] uppercase tracking-wider text-ink-muted font-sans font-medium">
              Fleet Capacity
            </div>
            <div className="text-lg font-bold text-ink mt-1">
              {fleetStats.ready}/{fleetStats.total} Ready
            </div>
            <div className="text-[10px] text-ink-muted mt-0.5">
              {fleetStats.open} Chrome windows open
            </div>
          </Panel>

          <Panel className="p-3 font-mono tabular-nums">
            <div className="text-[10px] uppercase tracking-wider text-ink-muted font-sans font-medium">
              PIN Locked
            </div>
            <div
              className={cn(
                'text-lg font-bold mt-1',
                fleetStats.pinLocked > 0 ? 'text-warn' : 'text-ink-secondary',
              )}
            >
              {fleetStats.pinLocked}
            </div>
            <div className="text-[10px] text-ink-muted mt-0.5">
              {fleetStats.pinLocked > 0
                ? 'Unlock Trading PIN in Chrome'
                : 'No PIN bottlenecks'}
            </div>
          </Panel>

          <Panel className="p-3 font-mono tabular-nums">
            <div className="text-[10px] uppercase tracking-wider text-ink-muted font-sans font-medium">
              Live Stockbit RDN
            </div>
            <div className="text-lg font-bold text-buy mt-1">
              {formatIdr(fleetStats.totalLiveRdn)}
            </div>
            <div className="text-[10px] text-ink-muted mt-0.5">
              {rdnSync?.syncedCount ?? 0}/{fleetStats.total} accounts synced
            </div>
          </Panel>

          <Panel className="p-3 font-mono tabular-nums">
            <div className="text-[10px] uppercase tracking-wider text-ink-muted font-sans font-medium">
              Custom Groups
            </div>
            <div className="text-lg font-bold text-accent mt-1">
              {groups.length}
            </div>
            <div className="text-[10px] text-ink-muted mt-0.5">
              Fan-out account presets
            </div>
          </Panel>
        </div>
      )}

      {/* Action & Filter Toolbar */}
      <Panel className="p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Status + Group Filters */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'ALL', label: `All (${fleetStats.total})` },
                { id: 'READY', label: `Ready (${fleetStats.ready})` },
                { id: 'PIN_LOCKED', label: `PIN Locked (${fleetStats.pinLocked})` },
                { id: 'OPEN', label: `Open (${fleetStats.open})` },
              ] as const
            ).map((f) => (
              <button
                type="button"
                key={f.id}
                onClick={() => setStatusFilter(f.id)}
                className={cn(
                  'rounded-full border px-3 py-1 text-xs font-medium cursor-pointer transition-all active:scale-[0.97]',
                  statusFilter === f.id
                    ? 'border-buy/45 bg-buy/12 text-buy font-semibold'
                    : 'neo-raised text-ink-secondary hover:text-ink',
                )}
              >
                {f.label}
              </button>
            ))}

            {groups.length > 0 && (
              <span className="mx-1 h-4 w-px bg-border-hairline" />
            )}

            {groups.map((g) => {
              const active = selectedGroupId === g.id;
              return (
                <button
                  type="button"
                  key={g.id}
                  onClick={() =>
                    setSelectedGroupId(active ? 'ALL' : g.id)
                  }
                  className={cn(
                    'flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-all cursor-pointer active:scale-[0.97]',
                    active
                      ? 'border-accent/50 bg-accent/12 text-ink font-semibold'
                      : 'neo-raised text-ink-secondary hover:text-ink',
                  )}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: g.color }}
                  />
                  <span>{g.name}</span>
                  <span className="text-[10px] font-mono text-ink-muted">
                    ({g.accountIds.length})
                  </span>
                </button>
              );
            })}
          </div>

          {/* Fleet Operations */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="neo-well flex items-center rounded-xl overflow-hidden text-xs">
              <button
                type="button"
                onClick={() =>
                  void updateRdnSyncConfig({ autoSyncEnabled: !autoSyncEnabled })
                }
                title="Toggle automatic RDN polling across open Chrome accounts"
                className={cn(
                  'flex items-center gap-1.5 px-2.5 py-1.5 font-medium cursor-pointer transition-colors',
                  autoSyncEnabled
                    ? 'bg-buy/12 text-buy'
                    : 'text-ink-muted hover:text-ink',
                )}
              >
                <StatusDot
                  tone={autoSyncEnabled ? 'ready' : 'muted'}
                  pulse={autoSyncEnabled}
                />
                Auto-Sync RDN
              </button>
              <select
                value={String(autoSyncIntervalMs)}
                onChange={(e) =>
                  void updateRdnSyncConfig({ intervalMs: Number(e.target.value) })
                }
                aria-label="RDN auto-sync interval"
                className="border-l border-border-hairline bg-surface-subtle px-2 py-1.5 font-mono text-[11px] text-ink focus:outline-none cursor-pointer"
              >
                <option value="10000">10s</option>
                <option value="15000">15s</option>
                <option value="30000">30s</option>
                <option value="60000">60s</option>
              </select>
              <button
                type="button"
                onClick={() => void syncRdnNow()}
                disabled={Boolean(busyIds['refresh-portfolio'])}
                title="Sync RDN across all open Chrome windows now"
                className="flex items-center gap-1 border-l border-border-hairline px-2.5 py-1 text-ink-secondary hover:text-ink hover:bg-surface-elevated disabled:opacity-40 cursor-pointer"
              >
                <RefreshCw
                  className={cn(
                    'h-3 w-3',
                    busyIds['refresh-portfolio'] && 'animate-spin',
                  )}
                />
                Sync RDN
              </button>
            </div>

            {isDryRun && (
              <ConfirmButton
                variant="warning"
                size="sm"
                confirmLabel="Confirm Reset?"
                title="Reset simulated RDN cash, positions, and open orders"
                onConfirm={() => resetDryRun()}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Dry-Run
              </ConfirmButton>
            )}

            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShowGroupsModal(true)}
            >
              <FolderKanban className="h-3.5 w-3.5 text-ink-muted" />
              Groups
            </Button>

            <Button
              variant="secondary"
              size="sm"
              loading={Boolean(busyIds['launch-all'])}
              disabled={visibleAccounts.length === 0}
              onClick={() =>
                void launchAllAccounts(visibleAccounts.map((a) => a.id))
              }
              className="border-buy/40 bg-buy/15 text-buy hover:bg-buy/25"
            >
              <Play className="h-3.5 w-3.5" />
              {busyIds['launch-all']
                ? 'Launching…'
                : `Launch ${selectedGroupId === 'ALL' ? 'Visible' : 'Group'} (1.2s)`}
            </Button>

            <ConfirmButton
              variant="neutral"
              size="sm"
              disabled={fleetStats.open === 0 || Boolean(busyIds['close-all'])}
              confirmLabel="Close All Chrome?"
              onConfirm={() => closeAllAccounts()}
            >
              <Power className="h-3.5 w-3.5" />
              Close All
            </ConfirmButton>

            <Button variant="primary" size="sm" onClick={openCreateModal}>
              <Plus className="h-3.5 w-3.5" />
              Add Account
            </Button>
          </div>
        </div>
      </Panel>

      {/* Empty State */}
      {accounts.length === 0 ? (
        <Panel className="border-dashed">
          <EmptyState
            icon={<Chrome className="h-5 w-5" />}
            title="No Stockbit Chrome Profiles Configured Yet"
            description="Create up to 7 isolated Chrome profiles (e.g., 1 Master + 6 Follower accounts). Each profile retains its own cookies, rotating tokens, and Trading PIN inside Google Chrome."
            action={
              <Button variant="primary" size="md" onClick={openCreateModal}>
                <Plus className="h-3.5 w-3.5" />
                Create First Account Profile
              </Button>
            }
          />
        </Panel>
      ) : visibleAccounts.length === 0 ? (
        <Panel>
          <EmptyState
            icon={<Chrome className="h-5 w-5" />}
            title="No Accounts Match Active Filter"
            description="Adjust your status or group filter above to inspect other configured Chrome profiles."
            action={
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setSelectedGroupId('ALL');
                  setStatusFilter('ALL');
                }}
              >
                Reset Filters
              </Button>
            }
          />
        </Panel>
      ) : (
        /* Flattened, High-Craft Account Grid */
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3">
          {visibleAccounts.map((acc) => {
            const badge = authBadgeProps(acc.runtime.authState);
            const balance = balanceMap.get(acc.id);
            const isEditingWallet = editingWalletId === acc.id;
            const isBusy =
              Boolean(busyIds[`launch-${acc.id}`]) ||
              Boolean(busyIds[`close-${acc.id}`]);
            const exodusExp = formatExpiryInfo(acc.runtime.exodusJwtExp);
            const carinaExp = formatExpiryInfo(acc.runtime.carinaJwtExp);
            const accSync = rdnSync?.accounts[acc.id];
            const rdnBadge = rdnStatusBadgeProps(accSync);
            const liveBal = liveBalanceMap.get(acc.id);
            const showLiveDiff =
              isDryRun &&
              Boolean(liveBal) &&
              (liveBal!.rdnCashIdr !== balance?.rdnCashIdr ||
                liveBal!.buyingPowerIdr !== balance?.buyingPowerIdr);

            return (
              <Panel
                key={acc.id}
                className={cn(
                  'p-3.5 flex flex-col justify-between gap-3 transition-colors',
                  acc.isMaster
                    ? 'border-accent/45'
                    : acc.runtime.authState === 'DATA_ONLY'
                      ? 'border-warn/45'
                      : '',
                )}
              >
                {/* Header */}
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h3
                          title={`Profile ID: ${acc.id}`}
                          className="text-sm font-semibold text-ink truncate"
                        >
                          {acc.label}
                        </h3>
                        {acc.isMaster && (
                          <Badge tone="accent">
                            <Crown className="h-2.5 w-2.5" />
                            MASTER
                          </Badge>
                        )}
                        {acc.isMarketFeed && (
                          <Badge tone="buy">
                            <Radio className="h-2.5 w-2.5" />
                            FEED
                          </Badge>
                        )}
                      </div>
                      <div className="text-[10px] font-mono text-ink-muted mt-0.5 flex items-center gap-1.5">
                        <span>{acc.lowMemoryMode ? 'LOW-RAM' : 'FULL-RAM'}</span>
                        {acc.blockHeavyMedia && <span>· NO-MEDIA</span>}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        variant="ghost"
                        size="xs"
                        title="Edit profile settings"
                        aria-label={`Edit ${acc.label}`}
                        onClick={() => openEditModal(acc)}
                        className="px-1.5"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </Button>
                      <ConfirmButton
                        iconOnly
                        size="xs"
                        variant="neutral"
                        confirmLabel="Delete?"
                        title={
                          acc.runtime.browserOpen
                            ? 'Close Chrome window before deleting profile'
                            : `Delete profile ${acc.label}`
                        }
                        ariaLabel={`Delete ${acc.label}`}
                        disabled={acc.runtime.browserOpen}
                        onConfirm={() => deleteAccount(acc.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </ConfirmButton>
                    </div>
                  </div>

                  {/* Auth Status + Group Badges */}
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <Badge tone={badge.tone}>
                      <StatusDot tone={badge.dot} pulse={badge.pulse} />
                      {badge.label}
                    </Badge>

                    {acc.runtime.recording && (
                      <Badge tone="sell" className="animate-pulse">
                        ● REC
                      </Badge>
                    )}
                  </div>

                  {acc.groupIds.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {acc.groupIds.map((gid) => {
                        const grp = groupMap.get(gid);
                        if (!grp) return null;
                        return (
                          <span
                            key={gid}
                            className="neo-raised inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] text-ink-secondary"
                          >
                            <span
                              className="h-1.5 w-1.5 rounded-full"
                              style={{ backgroundColor: grp.color }}
                            />
                            {grp.name}
                          </span>
                        );
                      })}
                    </div>
                  )}

                  {/* Flattened RDN / Buying Power Section */}
                  <div className="pt-2 border-t border-border-hairline/70 text-[11px] font-mono tabular-nums space-y-1.5">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-[10px] text-ink-muted flex items-center gap-1 font-sans">
                        <Wallet className="h-3 w-3 text-buy shrink-0" />
                        RDN / Buying Power
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {rdnBadge && (
                          <Badge tone={rdnBadge.tone} title={rdnBadge.title}>
                            {rdnBadge.label}
                          </Badge>
                        )}
                        {isDryRun && !isEditingWallet && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingWalletId(acc.id);
                              setWalletCashInput(
                                String(balance?.rdnCashIdr ?? 50_000_000),
                              );
                            }}
                            className="text-[10px] font-sans text-accent hover:underline cursor-pointer"
                          >
                            Edit
                          </button>
                        )}
                      </div>
                    </div>

                    {isEditingWallet ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const nextVal = Math.max(
                            0,
                            Math.round(Number(walletCashInput) || 0),
                          );
                          void setDryRunWalletCash(acc.id, nextVal);
                          setEditingWalletId(null);
                        }}
                        className="flex items-center gap-1.5"
                      >
                        <input
                          type="number"
                          step="1000000"
                          min="0"
                          value={walletCashInput}
                          onChange={(e) => setWalletCashInput(e.target.value)}
                          autoFocus
                          className={cn(
                            INPUT_SURFACE,
                            'flex-1 py-0.5 text-[11px] font-mono',
                          )}
                        />
                        <Button type="submit" variant="primary" size="xs">
                          Save
                        </Button>
                        <Button
                          variant="secondary"
                          size="xs"
                          onClick={() => setEditingWalletId(null)}
                        >
                          ×
                        </Button>
                      </form>
                    ) : (
                      <>
                        <div className="flex items-center justify-between text-ink gap-2">
                          <span className="truncate font-semibold">
                            {balance && balance.rdnCashIdr !== balance.buyingPowerIdr
                              ? `RDN ${formatIdr(balance.rdnCashIdr)} · BP ${formatIdr(balance.buyingPowerIdr)}`
                              : formatIdr(balance?.buyingPowerIdr ?? 0)}
                          </span>
                          <span className="text-[10px] text-ink-muted shrink-0">
                            Eq {formatIdr(balance?.totalEquityIdr ?? 0)}
                          </span>
                        </div>

                        {showLiveDiff && liveBal && (
                          <div className="flex items-center justify-between gap-2 pt-1 text-[10px]">
                            <span className="text-buy truncate">
                              Live RDN: {formatIdr(liveBal.rdnCashIdr)}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                void syncRdnNow({
                                  accountIds: [acc.id],
                                  applyToDryRun: true,
                                })
                              }
                              className="shrink-0 rounded-full border border-buy/35 bg-buy/12 hover:bg-buy/20 px-2 py-0.5 text-[9px] font-semibold text-buy cursor-pointer"
                            >
                              Match
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  {/* Sleek 3-Column Metrics Strip */}
                  <div className="grid grid-cols-3 divide-x divide-border-hairline pt-2 border-t border-border-hairline/70 text-[11px] font-mono tabular-nums">
                    <div className="pr-2">
                      <div className="text-[9px] text-ink-muted uppercase font-sans">
                        Mult
                      </div>
                      <div className="text-ink-secondary font-medium">
                        {acc.defaultMultiplier}x
                      </div>
                    </div>
                    <div className="px-2">
                      <div className="text-[9px] text-ink-muted uppercase font-sans">
                        Max Cap
                      </div>
                      <div className="text-ink-secondary font-medium">
                        {(acc.maxOrderIdr / 1_000_000).toFixed(1)}M
                      </div>
                    </div>
                    <div className="pl-2">
                      <div className="text-[9px] text-ink-muted uppercase font-sans">
                        Fee bps
                      </div>
                      <div className="text-ink-secondary font-medium">
                        {acc.buyFeeBps}/{acc.sellFeeBps}
                      </div>
                    </div>
                  </div>

                  {/* Color-Coded Session Expiry & Errors */}
                  {(exodusExp.text || carinaExp.text || acc.runtime.lastError) && (
                    <div className="text-[10px] font-mono space-y-0.5 pt-1 border-t border-border-hairline/50">
                      {(exodusExp.text || carinaExp.text) && (
                        <div className="flex items-center justify-between text-ink-muted">
                          <span>
                            Exodus:{' '}
                            <span className={exodusExp.toneClass}>
                              {exodusExp.text ?? '—'}
                            </span>
                          </span>
                          <span>
                            Carina:{' '}
                            <span className={carinaExp.toneClass}>
                              {carinaExp.text ?? '—'}
                            </span>
                          </span>
                        </div>
                      )}
                      {acc.runtime.lastError && (
                        <div
                          className="text-sell truncate"
                          title={acc.runtime.lastError}
                        >
                          {acc.runtime.lastError}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Controls */}
                <div className="flex items-center gap-1.5 pt-2 border-t border-border-hairline">
                  {!acc.runtime.browserOpen ? (
                    <Button
                      variant="buy"
                      size="sm"
                      loading={isBusy}
                      onClick={() => void launchAccount(acc.id)}
                      className="flex-1"
                    >
                      <Chrome className="h-3.5 w-3.5" />
                      Launch Chrome
                    </Button>
                  ) : (
                    <>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void focusAccount(acc.id)}
                        className="flex-1"
                      >
                        <ExternalLink className="h-3.5 w-3.5 text-accent" />
                        Focus
                      </Button>
                      <Button
                        variant={acc.runtime.recording ? 'danger' : 'secondary'}
                        size="sm"
                        onClick={() => {
                          void setRecording(acc.id, !acc.runtime.recording);
                          if (!acc.runtime.recording) {
                            setActiveTab('inspector');
                          }
                        }}
                        title="Toggle network capture in Endpoint Inspector"
                      >
                        {acc.runtime.recording ? 'Stop' : 'Rec'}
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => void closeAccount(acc.id)}
                        title="Close Chrome window"
                        aria-label={`Close Chrome window for ${acc.label}`}
                        className="hover:border-sell/40 hover:text-sell px-2"
                      >
                        <Square className="h-3.5 w-3.5" />
                      </Button>
                    </>
                  )}
                </div>
              </Panel>
            );
          })}
        </div>
      )}

      {showAccountModal && (
        <AccountModal
          initial={editingAccount}
          groups={groups}
          onClose={() => setShowAccountModal(false)}
          onSave={async (payload) => {
            if (editingAccount) {
              await updateAccount(editingAccount.id, payload);
            } else {
              await createAccount(payload);
            }
            setShowAccountModal(false);
          }}
        />
      )}

      {showGroupsModal && (
        <GroupsModal
          groups={groups}
          accounts={accounts}
          onClose={() => setShowGroupsModal(false)}
        />
      )}
    </div>
  );
}

function AccountModal({
  initial,
  groups,
  onClose,
  onSave,
}: {
  initial: AccountWithRuntime | null;
  groups: AccountGroup[];
  onClose: () => void;
  onSave: (input: CreateAccountInput) => Promise<void>;
}) {
  const [label, setLabel] = useState(initial?.label ?? '');
  const [isMaster, setIsMaster] = useState(initial?.isMaster ?? false);
  const [isMarketFeed, setIsMarketFeed] = useState(
    initial?.isMarketFeed ?? false,
  );
  const [lowMemoryMode, setLowMemoryMode] = useState(
    initial ? initial.lowMemoryMode : true,
  );
  const [blockHeavyMedia, setBlockHeavyMedia] = useState(
    initial?.blockHeavyMedia ?? false,
  );
  const [defaultMultiplier, setDefaultMultiplier] = useState(
    String(initial?.defaultMultiplier ?? 1),
  );
  const [maxOrderIdr, setMaxOrderIdr] = useState(
    String(initial?.maxOrderIdr ?? 50_000_000),
  );
  const [dailyOrderLimit, setDailyOrderLimit] = useState(
    String(initial?.dailyOrderLimit ?? 50),
  );
  const [buyFeeBps, setBuyFeeBps] = useState(String(initial?.buyFeeBps ?? 15));
  const [sellFeeBps, setSellFeeBps] = useState(
    String(initial?.sellFeeBps ?? 25),
  );
  const [groupIds, setGroupIds] = useState<string[]>(initial?.groupIds ?? []);
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [saving, setSaving] = useState(false);

  const toggleGroup = (gid: string) => {
    setGroupIds((prev) =>
      prev.includes(gid) ? prev.filter((id) => id !== gid) : [...prev, gid],
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!label.trim()) return;
    setSaving(true);
    try {
      await onSave({
        label: label.trim(),
        isMaster,
        isMarketFeed,
        lowMemoryMode,
        blockHeavyMedia,
        defaultMultiplier: Number(defaultMultiplier) || 1,
        maxOrderIdr: Math.max(0, Math.round(Number(maxOrderIdr) || 0)),
        dailyOrderLimit: Math.max(1, Math.round(Number(dailyOrderLimit) || 50)),
        buyFeeBps: Math.max(0, Math.round(Number(buyFeeBps) || 15)),
        sellFeeBps: Math.max(0, Math.round(Number(sellFeeBps) || 25)),
        notes: notes.trim(),
        groupIds,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      maxWidth="lg"
      title={
        initial
          ? `Edit Profile: ${initial.label}`
          : 'Add Stockbit Chrome Profile'
      }
      subtitle="Isolated browser storage, risk caps, and fee assumptions"
    >
      <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
        <div>
          <label className="block text-ink-secondary font-medium mb-1">
            Account Label
          </label>
          <input
            type="text"
            required
            autoFocus
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="e.g., Acc 1 (Master) or RDN BCA #2"
            className={INPUT_CLASS}
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <label className="neo-well flex items-center gap-2.5 rounded-xl p-3 cursor-pointer hover:border-border-strong transition-colors">
            <input
              type="checkbox"
              checked={isMaster}
              onChange={(e) => {
                const checked = e.target.checked;
                setIsMaster(checked);
                if (!initial) setLowMemoryMode(!checked);
              }}
              className="accent-accent"
            />
            <div>
              <div className="font-medium text-ink">Master Account</div>
              <div className="text-[10px] text-ink-muted">
                Source for Copy-Trading
              </div>
            </div>
          </label>

          <label className="neo-well flex items-center gap-2.5 rounded-xl p-3 cursor-pointer hover:border-border-strong transition-colors">
            <input
              type="checkbox"
              checked={isMarketFeed}
              onChange={(e) => setIsMarketFeed(e.target.checked)}
              className="accent-buy-solid"
            />
            <div>
              <div className="font-medium text-ink">Market Feed</div>
              <div className="text-[10px] text-ink-muted">
                Primary Exodus quote stream
              </div>
            </div>
          </label>

          <label className="neo-well flex items-center gap-2.5 rounded-xl p-3 cursor-pointer hover:border-border-strong transition-colors">
            <input
              type="checkbox"
              checked={lowMemoryMode}
              onChange={(e) => setLowMemoryMode(e.target.checked)}
              className="accent-buy-solid"
            />
            <div>
              <div className="font-medium text-ink flex items-center gap-1">
                <Gauge className="h-3 w-3 text-buy" />
                Low-RAM Mode
              </div>
              <div className="text-[10px] text-ink-muted">
                Recommended for follower windows
              </div>
            </div>
          </label>

          <label className="neo-well flex items-center gap-2.5 rounded-xl p-3 cursor-pointer hover:border-border-strong transition-colors">
            <input
              type="checkbox"
              checked={blockHeavyMedia}
              onChange={(e) => setBlockHeavyMedia(e.target.checked)}
              className="accent-warn"
            />
            <div>
              <div className="font-medium text-ink">Block Images/Media</div>
              <div className="text-[10px] text-ink-muted">
                Saves RAM on follower tabs
              </div>
            </div>
          </label>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div>
            <label className="block text-ink-secondary mb-1">Multiplier</label>
            <input
              type="number"
              step="0.1"
              min="0.1"
              value={defaultMultiplier}
              onChange={(e) => setDefaultMultiplier(e.target.value)}
              className={cn(INPUT_CLASS, 'font-mono')}
            />
          </div>
          <div>
            <label className="block text-ink-secondary mb-1">
              Max Order (Rp)
            </label>
            <input
              type="number"
              step="1000000"
              min="0"
              value={maxOrderIdr}
              onChange={(e) => setMaxOrderIdr(e.target.value)}
              className={cn(INPUT_CLASS, 'font-mono')}
            />
          </div>
          <div>
            <label className="block text-ink-secondary mb-1">
              Buy Fee (bps)
            </label>
            <input
              type="number"
              min="0"
              value={buyFeeBps}
              onChange={(e) => setBuyFeeBps(e.target.value)}
              className={cn(INPUT_CLASS, 'font-mono')}
            />
          </div>
          <div>
            <label className="block text-ink-secondary mb-1">
              Sell Fee (bps)
            </label>
            <input
              type="number"
              min="0"
              value={sellFeeBps}
              onChange={(e) => setSellFeeBps(e.target.value)}
              className={cn(INPUT_CLASS, 'font-mono')}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="block text-ink-secondary mb-1">
              Daily Order Limit
            </label>
            <input
              type="number"
              min="1"
              value={dailyOrderLimit}
              onChange={(e) => setDailyOrderLimit(e.target.value)}
              className={cn(INPUT_CLASS, 'font-mono')}
            />
          </div>
          <div>
            <label className="block text-ink-secondary mb-1">Notes</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional RDN / broker note"
              className={INPUT_CLASS}
            />
          </div>
        </div>

        {groups.length > 0 && (
          <div>
            <label className="block text-ink-secondary font-medium mb-1.5">
              Assign to Groups
            </label>
            <div className="flex flex-wrap gap-1.5">
              {groups.map((g) => {
                const selected = groupIds.includes(g.id);
                return (
                  <button
                    type="button"
                    key={g.id}
                    onClick={() => toggleGroup(g.id)}
                    className={cn(
                      'flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs cursor-pointer transition-all',
                      selected
                        ? 'border-accent/50 bg-accent/12 text-ink font-medium'
                        : 'neo-raised text-ink-muted',
                    )}
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: g.color }}
                    />
                    {g.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2 border-t border-border-hairline">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            loading={saving}
            disabled={!label.trim()}
          >
            {saving
              ? 'Saving…'
              : initial
                ? 'Save Changes'
                : 'Create Profile'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function GroupsModal({
  groups,
  accounts,
  onClose,
}: {
  groups: AccountGroup[];
  accounts: AccountWithRuntime[];
  onClose: () => void;
}) {
  const createGroup = useControllerStore((s) => s.createGroup);
  const updateGroup = useControllerStore((s) => s.updateGroup);
  const deleteGroup = useControllerStore((s) => s.deleteGroup);

  const [name, setName] = useState('');
  const [color, setColor] = useState('#3b82f6');
  const [selectedAccounts, setSelectedAccounts] = useState<string[]>([]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await createGroup({
      name: name.trim(),
      color,
      accountIds: selectedAccounts,
    });
    setName('');
    setSelectedAccounts([]);
  };

  const toggleMember = (group: AccountGroup, accountId: string) => {
    const exists = group.accountIds.includes(accountId);
    const nextIds = exists
      ? group.accountIds.filter((id) => id !== accountId)
      : [...group.accountIds, accountId];
    void updateGroup(group.id, { accountIds: nextIds });
  };

  return (
    <Dialog
      open
      onClose={onClose}
      maxWidth="xl"
      title="Account Groups & Presets"
      subtitle="One-click fan-out selection presets inside the Order Ticket"
    >
      <div className="space-y-4">
        <form
          onSubmit={handleCreate}
          className="neo-well rounded-xl p-3.5 space-y-2.5 text-xs"
        >
          <div className="font-medium text-ink">Create New Group</div>
          <div className="flex gap-2">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Main, Scalping, Swing…"
              className={cn(INPUT_SURFACE, 'flex-1')}
            />
            <input
              type="color"
              aria-label="Group color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              className="h-8 w-10 rounded-md border border-border-hairline bg-surface p-0.5 cursor-pointer shrink-0"
            />
            <Button type="submit" variant="primary" disabled={!name.trim()}>
              Add Group
            </Button>
          </div>
          {accounts.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {accounts.map((acc) => {
                const active = selectedAccounts.includes(acc.id);
                return (
                  <button
                    type="button"
                    key={acc.id}
                    onClick={() =>
                      setSelectedAccounts((prev) =>
                        active
                          ? prev.filter((id) => id !== acc.id)
                          : [...prev, acc.id],
                      )
                    }
                    className={cn(
                      'rounded-lg border px-2.5 py-0.5 text-[11px] cursor-pointer transition-all',
                      active
                        ? 'border-accent/50 bg-accent/15 text-ink font-medium'
                        : 'neo-raised text-ink-muted',
                    )}
                  >
                    {acc.label}
                  </button>
                );
              })}
            </div>
          )}
        </form>

        <div className="space-y-2.5">
          {groups.length === 0 ? (
            <div className="text-xs text-ink-muted py-4 text-center">
              No custom groups yet. Create one above to quickly toggle subsets
              of your accounts.
            </div>
          ) : (
            groups.map((grp) => (
              <div
                key={grp.id}
                className="neo-well rounded-xl p-3 space-y-2 text-xs"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-semibold text-ink">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: grp.color }}
                    />
                    <span>{grp.name}</span>
                  </div>
                  <ConfirmButton
                    iconOnly
                    size="xs"
                    confirmLabel="Delete?"
                    title={`Delete group ${grp.name}`}
                    onConfirm={() => deleteGroup(grp.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </ConfirmButton>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {accounts.map((acc) => {
                    const member = grp.accountIds.includes(acc.id);
                    return (
                      <button
                        type="button"
                        key={acc.id}
                        onClick={() => toggleMember(grp, acc.id)}
                        className={cn(
                          'rounded border px-2 py-0.5 text-[11px] cursor-pointer transition-colors',
                          member
                            ? 'border-buy/50 bg-buy/15 text-buy'
                            : 'border-border-hairline bg-surface text-ink-muted hover:text-ink',
                        )}
                      >
                        {member ? '✓ ' : '+ '}
                        {acc.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </Dialog>
  );
}
