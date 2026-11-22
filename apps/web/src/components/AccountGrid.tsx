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
  X,
} from 'lucide-react';
import type {
  AccountAuthState,
  AccountGroup,
  AccountRdnSyncStatus,
  AccountWithRuntime,
  CreateAccountInput,
} from '@stockbit-controller/shared';
import { useControllerStore } from '../stores/useControllerStore';

function formatExpiryCountdown(expUnixSec: number | null): string | null {
  if (!expUnixSec) return null;
  const diffSec = Math.floor(expUnixSec - Date.now() / 1000);
  if (diffSec <= 0) return 'expired';
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  if (hrs >= 1) return `${hrs}h ${mins}m`;
  return `${mins}m`;
}

function authBadgeProps(state: AccountAuthState): {
  label: string;
  className: string;
} {
  switch (state) {
    case 'TRADING_READY':
      return {
        label: 'TRADING READY',
        className: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
      };
    case 'DATA_ONLY':
      return {
        label: 'DATA ONLY · PIN LOCKED',
        className: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
      };
    case 'LOGGED_OUT':
      return {
        label: 'CHROME OPEN · LOG IN',
        className: 'border-sky-500/40 bg-sky-500/15 text-sky-300',
      };
    case 'STARTING':
      return {
        label: 'LAUNCHING...',
        className: 'border-sky-500/40 bg-sky-500/10 text-sky-300 animate-pulse',
      };
    case 'ERROR':
      return {
        label: 'ERROR',
        className: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
      };
    case 'CHROME_CLOSED':
    default:
      return {
        label: 'CHROME CLOSED',
        className: 'border-[#273042] bg-[#171c26] text-zinc-400',
      };
  }
}

function rdnStatusBadgeProps(sync?: AccountRdnSyncStatus): {
  label: string;
  className: string;
  title?: string;
} | null {
  if (!sync || sync.state === 'CHROME_CLOSED') return null;
  switch (sync.state) {
    case 'SYNCED':
      return {
        label: sync.source === 'PASSIVE_CHROME' ? 'CHROME · SYNCED' : 'AUTO · SYNCED',
        className: 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300',
        title: sync.lastSyncedAt
          ? `Last synced at ${new Date(sync.lastSyncedAt).toLocaleTimeString('id-ID')}`
          : undefined,
      };
    case 'PENDING_ENDPOINT':
      return {
        label: 'Open Portfolio in Chrome once',
        className: 'border-sky-500/35 bg-sky-500/10 text-sky-300',
        title: 'Visit Portfolio/Order once in any Chrome window to auto-discover RDN endpoint',
      };
    case 'PIN_LOCKED':
      return {
        label: 'Unlock PIN to sync',
        className: 'border-amber-500/35 bg-amber-500/15 text-amber-300',
      };
    case 'WAITING_LOGIN':
      return {
        label: 'Log in to sync',
        className: 'border-sky-500/35 bg-sky-500/10 text-sky-300',
      };
    case 'ERROR':
      return {
        label: 'Sync error',
        className: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
        title: sync.lastError ?? 'Failed to poll RDN balance',
      };
    default:
      return null;
  }
}

export function AccountGrid() {
  const accounts = useControllerStore((s) => s.accounts);
  const groups = useControllerStore((s) => s.groups);
  const system = useControllerStore((s) => s.system);
  const portfolio = useControllerStore((s) => s.portfolio);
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
  const [editingAccount, setEditingAccount] = useState<AccountWithRuntime | null>(null);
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

  const visibleAccounts = useMemo(() => {
    if (selectedGroupId === 'ALL') return accounts;
    return accounts.filter((a) => a.groupIds.includes(selectedGroupId));
  }, [accounts, selectedGroupId]);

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
      {/* Action & Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#222938] bg-[#11151c] p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => setSelectedGroupId('ALL')}
            className={`rounded px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
              selectedGroupId === 'ALL'
                ? 'bg-sky-600 text-white'
                : 'bg-[#171c26] text-zinc-300 hover:bg-[#1f2634]'
            }`}
          >
            All Accounts ({accounts.length})
          </button>

          {groups.map((g) => (
            <button
              key={g.id}
              onClick={() => setSelectedGroupId(g.id)}
              className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                selectedGroupId === g.id
                  ? 'bg-[#222b3a] text-white border border-sky-500/50'
                  : 'bg-[#171c26] text-zinc-300 hover:bg-[#1f2634] border border-transparent'
              }`}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: g.color }}
              />
              <span>{g.name}</span>
              <span className="text-[10px] font-mono text-zinc-400">
                ({g.accountIds.length})
              </span>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded border border-[#2a3447] bg-[#171c26] overflow-hidden text-xs">
            <button
              type="button"
              onClick={() =>
                void updateRdnSyncConfig({ autoSyncEnabled: !autoSyncEnabled })
              }
              title="Toggle automatic RDN polling across open Chrome accounts"
              className={`flex items-center gap-1.5 px-2.5 py-1.5 font-medium cursor-pointer transition-colors ${
                autoSyncEnabled
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  autoSyncEnabled ? 'bg-emerald-400 animate-pulse' : 'bg-zinc-500'
                }`}
              />
              Auto-Sync RDN
            </button>
            <select
              value={String(autoSyncIntervalMs)}
              onChange={(e) =>
                void updateRdnSyncConfig({ intervalMs: Number(e.target.value) })
              }
              aria-label="RDN auto-sync interval"
              className="border-l border-[#2a3447] bg-[#131822] px-1.5 py-1.5 font-mono text-[11px] text-zinc-200 focus:outline-none cursor-pointer"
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
              className="flex items-center gap-1 border-l border-[#2a3447] px-2.5 py-1.5 text-zinc-200 hover:bg-[#1f2736] disabled:opacity-40 cursor-pointer"
            >
              <RefreshCw
                className={`h-3 w-3 ${busyIds['refresh-portfolio'] ? 'animate-spin' : ''}`}
              />
              Sync RDN
            </button>
          </div>

          {isDryRun && (
            <button
              onClick={() => void resetDryRun()}
              title="Reset simulated RDN cash, positions, and open orders"
              className="flex items-center gap-1.5 rounded border border-amber-500/35 bg-amber-500/10 hover:bg-amber-500/20 px-3 py-1.5 text-xs font-medium text-amber-300 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Dry-Run
            </button>
          )}

          <button
            onClick={() => setShowGroupsModal(true)}
            className="flex items-center gap-1.5 rounded border border-[#2a3447] bg-[#171c26] hover:bg-[#1e2533] px-3 py-1.5 text-xs font-medium text-zinc-200 cursor-pointer"
          >
            <FolderKanban className="h-3.5 w-3.5 text-zinc-400" />
            Manage Groups
          </button>

          <button
            onClick={() =>
              void launchAllAccounts(visibleAccounts.map((a) => a.id))
            }
            disabled={visibleAccounts.length === 0 || Boolean(busyIds['launch-all'])}
            className="flex items-center gap-1.5 rounded border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-40 px-3 py-1.5 text-xs font-semibold text-emerald-300 cursor-pointer"
          >
            <Play className="h-3.5 w-3.5" />
            {busyIds['launch-all']
              ? 'Launching Staggered...'
              : `Launch ${selectedGroupId === 'ALL' ? 'All' : 'Group'} (1.2s stagger)`}
          </button>

          <button
            onClick={() => void closeAllAccounts()}
            disabled={Boolean(busyIds['close-all'])}
            className="flex items-center gap-1.5 rounded border border-[#2a3447] bg-[#171c26] hover:bg-rose-500/15 hover:border-rose-500/40 hover:text-rose-300 px-3 py-1.5 text-xs font-medium text-zinc-300 cursor-pointer"
          >
            <Power className="h-3.5 w-3.5" />
            Close All
          </button>

          <button
            onClick={openCreateModal}
            className="flex items-center gap-1.5 rounded bg-sky-600 hover:bg-sky-500 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Account
          </button>
        </div>
      </div>

      {/* Empty State */}
      {accounts.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[#2a3447] bg-[#11151c] p-10 text-center">
          <Chrome className="h-8 w-8 text-zinc-500 mx-auto mb-3" />
          <h2 className="text-sm font-semibold text-zinc-200">
            No Stockbit Chrome Profiles Configured Yet
          </h2>
          <p className="text-xs text-zinc-400 max-w-lg mx-auto mt-1.5 leading-relaxed">
            Create up to 7 isolated Chrome profiles (e.g., 1 Master + 6 Follower
            accounts). Each profile keeps its own cookies, rotating refresh
            tokens, and Trading PIN session inside Google Chrome.
          </p>
          <button
            onClick={openCreateModal}
            className="mt-4 inline-flex items-center gap-1.5 rounded bg-sky-600 hover:bg-sky-500 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Create First Account Profile
          </button>
        </div>
      ) : (
        /* Dense 7-Account Grid */
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3">
          {visibleAccounts.map((acc) => {
            const badge = authBadgeProps(acc.runtime.authState);
            const balance = balanceMap.get(acc.id);
            const isEditingWallet = editingWalletId === acc.id;
            const isBusy =
              Boolean(busyIds[`launch-${acc.id}`]) ||
              Boolean(busyIds[`close-${acc.id}`]);
            const exodusExp = formatExpiryCountdown(acc.runtime.exodusJwtExp);
            const carinaExp = formatExpiryCountdown(acc.runtime.carinaJwtExp);

            return (
              <div
                key={acc.id}
                className={`rounded-lg border bg-[#11151c] p-3.5 flex flex-col justify-between gap-3 transition-colors ${
                  acc.isMaster
                    ? 'border-sky-500/40'
                    : acc.runtime.authState === 'DATA_ONLY'
                      ? 'border-amber-500/40'
                      : 'border-[#222938]'
                }`}
              >
                {/* Header */}
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h3 className="text-sm font-semibold text-zinc-100 truncate">
                          {acc.label}
                        </h3>
                        {acc.isMaster && (
                          <span className="inline-flex items-center gap-1 rounded bg-sky-500/20 border border-sky-500/40 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-sky-300">
                            <Crown className="h-2.5 w-2.5" />
                            MASTER
                          </span>
                        )}
                        {acc.isMarketFeed && (
                          <span className="inline-flex items-center gap-1 rounded bg-teal-500/15 border border-teal-500/35 px-1.5 py-0.5 text-[10px] font-mono text-teal-300">
                            <Radio className="h-2.5 w-2.5" />
                            FEED
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] font-mono text-zinc-500 mt-0.5 truncate">
                        {acc.id}
                        {acc.lowMemoryMode ? ' · LOW-RAM' : ' · FULL-RAM'}
                        {acc.blockHeavyMedia ? ' · NO-MEDIA' : ''}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        title="Edit profile settings"
                        onClick={() => openEditModal(acc)}
                        className="rounded p-1.5 text-zinc-400 hover:bg-[#1a2230] hover:text-zinc-200 cursor-pointer"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        title="Delete profile"
                        onClick={() => void deleteAccount(acc.id)}
                        disabled={acc.runtime.browserOpen}
                        className="rounded p-1.5 text-zinc-400 hover:bg-rose-500/15 hover:text-rose-300 disabled:opacity-30 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Auth & PIN Badge */}
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center rounded border px-2 py-0.5 text-[10px] font-mono font-semibold ${badge.className}`}
                    >
                      {badge.label}
                    </span>

                    {acc.runtime.recording && (
                      <span className="inline-flex items-center gap-1 rounded bg-rose-500/20 border border-rose-500/40 px-1.5 py-0.5 text-[10px] font-mono text-rose-300 animate-pulse">
                        ● REC
                      </span>
                    )}
                  </div>

                  {/* Group Chips */}
                  {acc.groupIds.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {acc.groupIds.map((gid) => {
                        const grp = groupMap.get(gid);
                        if (!grp) return null;
                        return (
                          <span
                            key={gid}
                            className="inline-flex items-center gap-1 rounded bg-[#171c26] border border-[#263042] px-1.5 py-0.5 text-[10px] text-zinc-300"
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

                  {/* Live RDN / Buying Power */}
                  {(() => {
                    const accSync = rdnSync?.accounts[acc.id];
                    const rdnBadge = rdnStatusBadgeProps(accSync);
                    const liveBal = liveBalanceMap.get(acc.id);
                    const showLiveDiff =
                      isDryRun &&
                      Boolean(liveBal) &&
                      (liveBal!.rdnCashIdr !== balance?.rdnCashIdr ||
                        liveBal!.buyingPowerIdr !== balance?.buyingPowerIdr);

                    return (
                      <div className="rounded border border-[#1d2432] bg-[#090c11] p-2 text-[11px] font-mono tabular-nums space-y-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-[10px] text-zinc-500 flex items-center gap-1 min-w-0 truncate">
                            <Wallet className="h-3 w-3 text-emerald-400 shrink-0" />
                            RDN / Buying Power
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {rdnBadge && (
                              <span
                                title={rdnBadge.title}
                                className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[9px] font-mono font-semibold ${rdnBadge.className}`}
                              >
                                {rdnBadge.label}
                              </span>
                            )}
                            {isDryRun && !isEditingWallet && (
                              <button
                                onClick={() => {
                                  setEditingWalletId(acc.id);
                                  setWalletCashInput(
                                    String(balance?.rdnCashIdr ?? 50_000_000),
                                  );
                                }}
                                className="text-[10px] text-sky-400 hover:underline cursor-pointer"
                              >
                                Edit Cash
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
                              className="flex-1 rounded border border-sky-500/50 bg-[#11151c] px-2 py-0.5 text-[11px] text-zinc-100"
                            />
                            <button
                              type="submit"
                              className="rounded bg-sky-600 px-2 py-0.5 text-[10px] text-white cursor-pointer"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingWalletId(null)}
                              className="rounded bg-[#1b2230] px-1.5 py-0.5 text-[10px] text-zinc-300 cursor-pointer"
                            >
                              ×
                            </button>
                          </form>
                        ) : (
                          <>
                            <div className="flex items-center justify-between text-zinc-200 gap-2">
                              <span className="truncate">
                                {balance && balance.rdnCashIdr !== balance.buyingPowerIdr
                                  ? `RDN Rp ${balance.rdnCashIdr.toLocaleString('id-ID')} · BP Rp ${balance.buyingPowerIdr.toLocaleString('id-ID')}`
                                  : `Rp ${(balance?.buyingPowerIdr ?? 0).toLocaleString('id-ID')}`}
                              </span>
                              <span className="text-[10px] text-zinc-400 shrink-0">
                                Eq Rp {(balance?.totalEquityIdr ?? 0).toLocaleString('id-ID')}
                              </span>
                            </div>

                            {showLiveDiff && liveBal && (
                              <div className="flex items-center justify-between gap-2 pt-0.5 border-t border-[#171d29] text-[10px]">
                                <span className="text-emerald-300/90 truncate">
                                  Live Stockbit RDN: Rp{' '}
                                  {liveBal.rdnCashIdr.toLocaleString('id-ID')}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void syncRdnNow({
                                      accountIds: [acc.id],
                                      applyToDryRun: true,
                                    })
                                  }
                                  className="shrink-0 rounded border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-300 cursor-pointer"
                                >
                                  Match
                                </button>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    );
                  })()}

                  {/* Config Metrics */}
                  <div className="grid grid-cols-3 gap-1.5 rounded border border-[#1d2432] bg-[#0c0f15] p-2 text-[11px] font-mono tabular-nums">
                    <div>
                      <div className="text-[9px] text-zinc-500 uppercase">Mult</div>
                      <div className="text-zinc-200">{acc.defaultMultiplier}x</div>
                    </div>
                    <div>
                      <div className="text-[9px] text-zinc-500 uppercase">Max Cap</div>
                      <div className="text-zinc-200">
                        {(acc.maxOrderIdr / 1_000_000).toFixed(1)}M
                      </div>
                    </div>
                    <div>
                      <div className="text-[9px] text-zinc-500 uppercase">Fee bps</div>
                      <div className="text-zinc-200">
                        {acc.buyFeeBps}/{acc.sellFeeBps}
                      </div>
                    </div>
                  </div>

                  {/* Session Expiry & URL */}
                  {(exodusExp || carinaExp || acc.runtime.lastError) && (
                    <div className="text-[10px] font-mono space-y-0.5">
                      {(exodusExp || carinaExp) && (
                        <div className="flex items-center justify-between text-zinc-400">
                          <span>Exodus JWT: {exodusExp ?? '—'}</span>
                          <span>Carina JWT: {carinaExp ?? '—'}</span>
                        </div>
                      )}
                      {acc.runtime.lastError && (
                        <div className="text-rose-400 truncate" title={acc.runtime.lastError}>
                          {acc.runtime.lastError}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Controls */}
                <div className="flex items-center gap-1.5 pt-1 border-t border-[#1c2331]">
                  {!acc.runtime.browserOpen ? (
                    <button
                      onClick={() => void launchAccount(acc.id)}
                      disabled={isBusy}
                      className="flex-1 flex items-center justify-center gap-1.5 rounded bg-emerald-600/90 hover:bg-emerald-500 disabled:opacity-40 py-1.5 text-xs font-semibold text-white cursor-pointer"
                    >
                      <Chrome className="h-3.5 w-3.5" />
                      Launch Chrome
                    </button>
                  ) : (
                    <>
                      <button
                        onClick={() => void focusAccount(acc.id)}
                        className="flex-1 flex items-center justify-center gap-1.5 rounded border border-[#2a3447] bg-[#171c26] hover:bg-[#1e2636] py-1.5 text-xs font-medium text-zinc-200 cursor-pointer"
                      >
                        <ExternalLink className="h-3.5 w-3.5 text-sky-400" />
                        Focus
                      </button>
                      <button
                        onClick={() => {
                          void setRecording(acc.id, !acc.runtime.recording);
                          if (!acc.runtime.recording) {
                            setActiveTab('inspector');
                          }
                        }}
                        title="Toggle network capture in Endpoint Inspector"
                        className={`px-2.5 py-1.5 rounded border text-xs font-medium cursor-pointer ${
                          acc.runtime.recording
                            ? 'border-rose-500/50 bg-rose-500/20 text-rose-300'
                            : 'border-[#2a3447] bg-[#171c26] hover:bg-[#1e2636] text-zinc-300'
                        }`}
                      >
                        {acc.runtime.recording ? 'Stop' : 'Rec'}
                      </button>
                      <button
                        onClick={() => void closeAccount(acc.id)}
                        disabled={isBusy}
                        title="Close Chrome window"
                        className="px-2.5 py-1.5 rounded border border-[#2a3447] bg-[#171c26] hover:bg-rose-500/20 hover:border-rose-500/40 hover:text-rose-300 text-zinc-300 cursor-pointer"
                      >
                        <Square className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>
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
  const [isMarketFeed, setIsMarketFeed] = useState(initial?.isMarketFeed ?? false);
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
  const [sellFeeBps, setSellFeeBps] = useState(String(initial?.sellFeeBps ?? 25));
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
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-lg border border-[#283245] bg-[#11151c] p-5 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-semibold text-zinc-100">
            {initial ? `Edit Profile: ${initial.label}` : 'Add Stockbit Chrome Profile'}
          </h2>
          <button
            onClick={onClose}
            className="text-zinc-400 hover:text-zinc-200 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
          <div>
            <label className="block text-zinc-300 font-medium mb-1">
              Account Label
            </label>
            <input
              type="text"
              required
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g., Acc 1 (Master) or RDN BCA #2"
              className="w-full rounded border border-[#273042] bg-[#0b0e14] px-3 py-2 text-zinc-100 focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="flex items-center gap-2 rounded border border-[#222938] bg-[#0d1016] p-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={isMaster}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setIsMaster(checked);
                  if (!initial) setLowMemoryMode(!checked);
                }}
                className="accent-sky-500"
              />
              <div>
                <div className="font-medium text-zinc-200">Master Account</div>
                <div className="text-[10px] text-zinc-500">
                  Source for Copy-Trading
                </div>
              </div>
            </label>

            <label className="flex items-center gap-2 rounded border border-[#222938] bg-[#0d1016] p-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={isMarketFeed}
                onChange={(e) => setIsMarketFeed(e.target.checked)}
                className="accent-teal-500"
              />
              <div>
                <div className="font-medium text-zinc-200">Market Feed</div>
                <div className="text-[10px] text-zinc-500">
                  Primary Exodus quote stream
                </div>
              </div>
            </label>

            <label className="flex items-center gap-2 rounded border border-[#222938] bg-[#0d1016] p-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={lowMemoryMode}
                onChange={(e) => setLowMemoryMode(e.target.checked)}
                className="accent-emerald-500"
              />
              <div>
                <div className="font-medium text-zinc-200 flex items-center gap-1">
                  <Gauge className="h-3 w-3 text-emerald-400" />
                  Low-RAM Mode
                </div>
                <div className="text-[10px] text-zinc-500">
                  Recommended for 6 follower windows
                </div>
              </div>
            </label>

            <label className="flex items-center gap-2 rounded border border-[#222938] bg-[#0d1016] p-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={blockHeavyMedia}
                onChange={(e) => setBlockHeavyMedia(e.target.checked)}
                className="accent-amber-500"
              />
              <div>
                <div className="font-medium text-zinc-200">Block Images/Media</div>
                <div className="text-[10px] text-zinc-500">
                  Saves extra RAM on non-auth tabs
                </div>
              </div>
            </label>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div>
              <label className="block text-zinc-400 mb-1">Multiplier</label>
              <input
                type="number"
                step="0.1"
                min="0.1"
                value={defaultMultiplier}
                onChange={(e) => setDefaultMultiplier(e.target.value)}
                className="w-full rounded border border-[#273042] bg-[#0b0e14] px-2.5 py-1.5 font-mono text-zinc-100"
              />
            </div>
            <div>
              <label className="block text-zinc-400 mb-1">Max Order (Rp)</label>
              <input
                type="number"
                step="1000000"
                min="0"
                value={maxOrderIdr}
                onChange={(e) => setMaxOrderIdr(e.target.value)}
                className="w-full rounded border border-[#273042] bg-[#0b0e14] px-2.5 py-1.5 font-mono text-zinc-100"
              />
            </div>
            <div>
              <label className="block text-zinc-400 mb-1">Buy Fee (bps)</label>
              <input
                type="number"
                min="0"
                value={buyFeeBps}
                onChange={(e) => setBuyFeeBps(e.target.value)}
                className="w-full rounded border border-[#273042] bg-[#0b0e14] px-2.5 py-1.5 font-mono text-zinc-100"
              />
            </div>
            <div>
              <label className="block text-zinc-400 mb-1">Sell Fee (bps)</label>
              <input
                type="number"
                min="0"
                value={sellFeeBps}
                onChange={(e) => setSellFeeBps(e.target.value)}
                className="w-full rounded border border-[#273042] bg-[#0b0e14] px-2.5 py-1.5 font-mono text-zinc-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-zinc-400 mb-1">Daily Order Limit</label>
              <input
                type="number"
                min="1"
                value={dailyOrderLimit}
                onChange={(e) => setDailyOrderLimit(e.target.value)}
                className="w-full rounded border border-[#273042] bg-[#0b0e14] px-2.5 py-1.5 font-mono text-zinc-100"
              />
            </div>
            <div>
              <label className="block text-zinc-400 mb-1">Notes</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional RDN / broker note"
                className="w-full rounded border border-[#273042] bg-[#0b0e14] px-2.5 py-1.5 text-zinc-100"
              />
            </div>
          </div>

          {groups.length > 0 && (
            <div>
              <label className="block text-zinc-300 font-medium mb-1.5">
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
                      className={`flex items-center gap-1.5 rounded border px-2.5 py-1 text-xs cursor-pointer ${
                        selected
                          ? 'border-sky-500/60 bg-sky-500/15 text-sky-200'
                          : 'border-[#273042] bg-[#0d1016] text-zinc-400'
                      }`}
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

          <div className="flex justify-end gap-2 pt-2 border-t border-[#222938]">
            <button
              type="button"
              onClick={onClose}
              className="rounded border border-[#2a3447] bg-[#171c26] px-3 py-1.5 text-zinc-300 hover:bg-[#1e2636] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !label.trim()}
              className="rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-50 px-4 py-1.5 font-semibold text-white cursor-pointer"
            >
              {saving ? 'Saving...' : initial ? 'Save Changes' : 'Create Profile'}
            </button>
          </div>
        </form>
      </div>
    </div>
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
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="w-full max-w-xl rounded-lg border border-[#283245] bg-[#11151c] p-5 max-h-[90vh] overflow-y-auto space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-zinc-100">
            Account Groups & Presets
          </h2>
          <button
            onClick={onClose}
            className="text-zinc-400 hover:text-zinc-200 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={handleCreate}
          className="rounded border border-[#222938] bg-[#0b0e14] p-3 space-y-2.5 text-xs"
        >
          <div className="font-medium text-zinc-200">Create New Group</div>
          <div className="flex gap-2">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Main, Scalping, Swing..."
              className="flex-1 rounded border border-[#273042] bg-[#11151c] px-2.5 py-1.5 text-zinc-100"
            />
            <input
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              className="h-8 w-10 rounded border border-[#273042] bg-[#11151c] p-0.5 cursor-pointer"
            />
            <button
              type="submit"
              disabled={!name.trim()}
              className="rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-40 px-3 py-1.5 font-semibold text-white cursor-pointer"
            >
              Add Group
            </button>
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
                    className={`rounded border px-2 py-0.5 text-[11px] cursor-pointer ${
                      active
                        ? 'border-sky-500/60 bg-sky-500/20 text-sky-200'
                        : 'border-[#273042] bg-[#11151c] text-zinc-400'
                    }`}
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
            <div className="text-xs text-zinc-500 py-4 text-center">
              No custom groups yet. Create one above to quickly toggle subsets of your 7 accounts.
            </div>
          ) : (
            groups.map((grp) => (
              <div
                key={grp.id}
                className="rounded border border-[#222938] bg-[#0d1016] p-3 space-y-2 text-xs"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-semibold text-zinc-100">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: grp.color }}
                    />
                    <span>{grp.name}</span>
                  </div>
                  <button
                    onClick={() => void deleteGroup(grp.id)}
                    className="text-zinc-400 hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {accounts.map((acc) => {
                    const member = grp.accountIds.includes(acc.id);
                    return (
                      <button
                        key={acc.id}
                        onClick={() => toggleMember(grp, acc.id)}
                        className={`rounded border px-2 py-0.5 text-[11px] cursor-pointer ${
                          member
                            ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                            : 'border-[#263042] bg-[#11151c] text-zinc-400 hover:text-zinc-200'
                        }`}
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
    </div>
  );
}
