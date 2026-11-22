import { useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  AlertOctagon,
  Calculator,
  CandlestickChart,
  Clock,
  Layers,
  Lock,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Unlock,
  Users,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { getIdxMarketSession } from '@stockbit-controller/shared';
import { useControllerStore, type ActiveTab } from '../stores/useControllerStore';

export function TopBar() {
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
  const setTradingMode = useControllerStore((s) => s.setTradingMode);
  const setKillSwitch = useControllerStore((s) => s.setKillSwitch);
  const cancelAllOrders = useControllerStore((s) => s.cancelAllOrders);

  const [market, setMarket] = useState(() => getIdxMarketSession());
  const [showLiveModal, setShowLiveModal] = useState(false);
  const [confirmPhrase, setConfirmPhrase] = useState('');
  const [unlocking, setUnlocking] = useState(false);

  useEffect(() => {
    const timer = setInterval(() => {
      setMarket(getIdxMarketSession());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const openCount = accounts.filter((a) => a.runtime.browserOpen).length;
  const readyCount = accounts.filter(
    (a) => a.runtime.authState === 'TRADING_READY',
  ).length;
  const pinLockedCount = accounts.filter(
    (a) => a.runtime.authState === 'DATA_ONLY',
  ).length;
  const recordingCount = system?.recordingAccountIds.length ?? 0;
  const isLive = system?.tradingMode === 'LIVE';
  const isHalted = Boolean(system?.emergencyHalt);
  const openOrdersCount = portfolio?.openOrders.length ?? 0;
  const armedTpSlCount = system?.armedTpSlCount ?? 0;
  const pausedAfterRestartCount = system?.pausedAfterRestartCount ?? 0;
  const pendingCopyCount = copyProposals.filter((p) => p.status === 'PENDING').length;
  const enabledCopyCount = copyTradeRules.filter((r) => r.enabled).length;

  const tabs: Array<{
    id: ActiveTab;
    label: string;
    icon: typeof Layers;
    badge?: string;
    badgeTone?: 'alert' | 'normal';
  }> = [
    {
      id: 'trade',
      label: 'Trade & Positions',
      icon: CandlestickChart,
      badge: openOrdersCount > 0 ? `${openOrdersCount}` : undefined,
    },
    {
      id: 'tpsl',
      label: 'TP / SL Monitor',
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
      label: 'Copy Trade',
      icon: Users,
      badge:
        pendingCopyCount > 0
          ? `${pendingCopyCount} NEW`
          : enabledCopyCount > 0
            ? `${enabledCopyCount}`
            : undefined,
      badgeTone: pendingCopyCount > 0 ? 'alert' : 'normal',
    },
    {
      id: 'accounts',
      label: 'Accounts & Profiles',
      icon: Layers,
      badge: `${accounts.length}`,
    },
    {
      id: 'inspector',
      label: 'Endpoint Inspector',
      icon: Terminal,
      badge:
        recordingCount > 0
          ? 'REC'
          : system
            ? `${system.boundReadCount + system.boundWriteCount}/14`
            : undefined,
    },
    {
      id: 'sizing',
      label: 'IDX Sizing Lab',
      icon: Calculator,
    },
  ];

  const handleModeClick = () => {
    if (isLive) {
      void setTradingMode('DRY_RUN');
    } else {
      setConfirmPhrase('');
      setShowLiveModal(true);
    }
  };

  const handleUnlockLive = async (e: FormEvent) => {
    e.preventDefault();
    setUnlocking(true);
    try {
      await setTradingMode('LIVE', confirmPhrase.trim());
      setShowLiveModal(false);
    } finally {
      setUnlocking(false);
    }
  };

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-[#222938] bg-[#0c0f15]/95 backdrop-blur-sm">
        <div className="mx-auto max-w-[1600px] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          {/* Left: Brand & Mode Switch */}
          <div className="flex items-center gap-2.5">
            <div className="flex items-center gap-2">
              <div className="h-7 w-7 rounded bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                <Activity className="h-4 w-4" />
              </div>
              <div>
                <div className="text-xs font-bold tracking-wider text-zinc-100 uppercase">
                  Stockbit Controller
                </div>
                <div className="text-[10px] font-mono text-zinc-500">
                  PHASE 4 · FULL MULTI-ACCOUNT TERMINAL
                </div>
              </div>
            </div>

            <button
              onClick={handleModeClick}
              title={
                isLive
                  ? 'Click to revert immediately to DRY-RUN mode'
                  : 'Click to unlock LIVE trading mode'
              }
              className={`flex items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] font-mono font-semibold cursor-pointer transition-colors ${
                isLive
                  ? 'border-rose-500/60 bg-rose-500/20 text-rose-200 hover:bg-rose-500/30'
                  : 'border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
              }`}
            >
              {isLive ? (
                <Unlock className="h-3 w-3 text-rose-400" />
              ) : (
                <Lock className="h-3 w-3" />
              )}
              {isLive ? 'LIVE MODE' : 'DRY-RUN'}
            </button>

            <button
              onClick={() => void setKillSwitch(!isHalted)}
              className={`flex items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] font-mono font-bold cursor-pointer transition-colors ${
                isHalted
                  ? 'border-rose-500 bg-rose-600 text-white animate-pulse'
                  : 'border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/25'
              }`}
            >
              <AlertOctagon className="h-3.5 w-3.5" />
              {isHalted ? 'HALTED (CLICK TO RESUME)' : 'KILL SWITCH'}
            </button>

            {isHalted && openOrdersCount > 0 && (
              <button
                onClick={() => void cancelAllOrders()}
                className="rounded border border-rose-400/50 bg-rose-950/80 hover:bg-rose-900 px-2 py-1 text-[11px] font-mono font-semibold text-rose-200 cursor-pointer"
              >
                Cancel {openOrdersCount} Open
              </button>
            )}
          </div>

          {/* Center: Workspace Tabs */}
          <nav className="flex items-center gap-1 rounded-md border border-[#222938] bg-[#090b0f] p-1">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#1a2230] text-zinc-100 border border-[#2d384d]'
                      : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                  {tab.badge && (
                    <span
                      className={`ml-0.5 rounded px-1.5 py-0.5 text-[10px] font-mono tabular-nums ${
                        tab.badge === 'REC'
                          ? 'bg-rose-500/20 text-rose-300 animate-pulse'
                          : tab.badgeTone === 'alert'
                            ? 'bg-amber-500/25 text-amber-200'
                            : 'bg-[#222938] text-zinc-300'
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right: IDX Clock, Readiness, WS */}
          <div className="flex items-center gap-2 text-xs">
            <div className="flex items-center gap-2 rounded border border-[#222938] bg-[#11151c] px-2.5 py-1">
              <Clock className="h-3.5 w-3.5 text-zinc-400" />
              <span className="font-mono tabular-nums text-zinc-200">
                {market.wibTime} WIB
              </span>
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-mono font-semibold ${
                  market.isOrderWindowOpen
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-zinc-800 text-zinc-400'
                }`}
              >
                {market.label}
              </span>
            </div>

            <div className="flex items-center gap-2 rounded border border-[#222938] bg-[#11151c] px-2.5 py-1 font-mono tabular-nums">
              <Radio
                className={`h-3.5 w-3.5 ${
                  readyCount > 0 ? 'text-emerald-400' : 'text-zinc-500'
                }`}
              />
              <span className="text-zinc-200">
                {readyCount}/{accounts.length} Ready
              </span>
              <span className="text-zinc-500">({openCount} open)</span>
              {pinLockedCount > 0 && (
                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300">
                  {pinLockedCount} PIN Locked
                </span>
              )}
            </div>

            <button
              onClick={toggleSound}
              title={
                soundEnabled
                  ? 'Sound Alerts ON (Click to mute)'
                  : 'Sound Alerts MUTED (Click to enable)'
              }
              className={`rounded border p-1.5 cursor-pointer ${
                soundEnabled
                  ? 'border-[#273042] bg-[#11151c] text-zinc-300 hover:text-white'
                  : 'border-[#222938] bg-[#0b0e14] text-zinc-500'
              }`}
            >
              {soundEnabled ? (
                <Volume2 className="h-3.5 w-3.5" />
              ) : (
                <VolumeX className="h-3.5 w-3.5" />
              )}
            </button>

            <div
              title={
                wsConnected ? 'Live WebSocket Connected' : 'WebSocket Disconnected'
              }
              className={`flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-mono ${
                wsConnected
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
              }`}
            >
              {wsConnected ? (
                <Wifi className="h-3.5 w-3.5" />
              ) : (
                <WifiOff className="h-3.5 w-3.5" />
              )}
              <span>{wsConnected ? 'SYNC' : 'OFFLINE'}</span>
            </div>
          </div>
        </div>
      </header>

      {showLiveModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-lg border border-rose-500/40 bg-[#11151c] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-rose-300">
                <ShieldAlert className="h-4 w-4" />
                <h2 className="text-sm font-semibold">Unlock LIVE Trading Mode</h2>
              </div>
              <button
                onClick={() => setShowLiveModal(false)}
                className="text-zinc-400 hover:text-zinc-200 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200 space-y-1.5">
              <p>
                <strong>Real-money execution:</strong> Orders sent in LIVE mode
                route through your active Chrome sessions to{' '}
                <code>carina.stockbit.com</code>.
              </p>
              <p className="text-[11px] text-rose-300/90 font-mono">
                Core Buy/Sell Endpoints Verified:{' '}
                {system?.liveExecutionUnlocked ? 'YES' : 'NOT YET (will block writes until bound & verified)'}
              </p>
            </div>

            <form onSubmit={handleUnlockLive} className="space-y-3 text-xs">
              <div>
                <label className="block text-zinc-300 mb-1">
                  Type{' '}
                  <code className="font-mono text-rose-300 bg-[#090b0f] px-1.5 py-0.5 rounded">
                    ENABLE LIVE TRADING
                  </code>{' '}
                  to confirm:
                </label>
                <input
                  type="text"
                  autoFocus
                  value={confirmPhrase}
                  onChange={(e) => setConfirmPhrase(e.target.value)}
                  placeholder="ENABLE LIVE TRADING"
                  className="w-full rounded border border-[#2a3447] bg-[#090b0f] px-3 py-2 font-mono text-zinc-100 focus:border-rose-500 focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowLiveModal(false)}
                  className="rounded border border-[#2a3447] bg-[#171c26] px-3 py-1.5 text-zinc-300 cursor-pointer"
                >
                  Stay in DRY-RUN
                </button>
                <button
                  type="submit"
                  disabled={
                    unlocking || confirmPhrase.trim() !== 'ENABLE LIVE TRADING'
                  }
                  className="rounded bg-rose-600 hover:bg-rose-500 disabled:opacity-40 px-4 py-1.5 font-semibold text-white cursor-pointer"
                >
                  {unlocking ? 'Unlocking...' : 'Enable LIVE Mode'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
