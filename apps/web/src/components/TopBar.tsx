import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertOctagon,
  Clock,
  Lock,
  Menu,
  RefreshCw,
  Search,
  ShieldAlert,
  Unlock,
  WifiOff,
} from 'lucide-react';
import { motion } from 'motion/react';
import { getIdxMarketSession } from '@stockbit-controller/shared';
import { cn } from '../lib/cn';
import { formatIdr } from '../lib/format';
import { useControllerStore, type ActiveTab } from '../stores/useControllerStore';
import { StatusDot } from './ui/Badge';
import { Button } from './ui/Button';
import { ConfirmButton } from './ui/ConfirmButton';
import { Dialog } from './ui/Dialog';
import { INPUT_CLASS } from './ui/Panel';

const WORKSPACE_META: Record<ActiveTab, { title: string; subtitle: string }> = {
  trade: {
    title: 'Trade & Positions',
    subtitle: '10-level IDX depth & multi-account execution',
  },
  tpsl: {
    title: 'TP / SL Monitor',
    subtitle: 'Hybrid failsafe, native auto-order & local trailing stops',
  },
  copy: {
    title: 'Copy Trade Desk',
    subtitle: 'Master-follower mirror rules & approval queue',
  },
  accounts: {
    title: 'Accounts & Profiles',
    subtitle: 'Chrome session fleet, RDN sync & group capacity',
  },
  inspector: {
    title: 'Endpoint Inspector',
    subtitle: 'Passive traffic capture & 14-endpoint binding matrix',
  },
  sizing: {
    title: 'IDX Sizing Lab',
    subtitle: 'Fraksi Harga tick compliance & allocation simulator',
  },
};

/** Slim floating Liquid Glass header with centered Dynamic Island Safety Capsule, Cmd+K launcher, and contextual alert strips. */
export function TopBar({
  onOpenCommandPalette,
  onOpenMobileMenu,
}: {
  onOpenCommandPalette: () => void;
  onOpenMobileMenu: () => void;
}) {
  const activeTab = useControllerStore((s) => s.activeTab);
  const system = useControllerStore((s) => s.system);
  const portfolio = useControllerStore((s) => s.portfolio);
  const marketData = useControllerStore((s) => s.market);
  const busyIds = useControllerStore((s) => s.busyIds);
  const wsConnected = useControllerStore((s) => s.wsConnected);
  const initialLoaded = useControllerStore((s) => s.initialLoaded);
  const setTradingMode = useControllerStore((s) => s.setTradingMode);
  const setKillSwitch = useControllerStore((s) => s.setKillSwitch);
  const cancelAllOrders = useControllerStore((s) => s.cancelAllOrders);
  const syncRdnNow = useControllerStore((s) => s.syncRdnNow);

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

  const isLive = system?.tradingMode === 'LIVE';
  const isHalted = Boolean(system?.emergencyHalt);
  const openOrdersCount = portfolio?.openOrders.length ?? 0;
  const meta = WORKSPACE_META[activeTab];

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
      <header className="sticky top-0 z-30 border-b border-border-hairline bg-canvas/80 backdrop-blur-xl">
        <div className="mx-auto max-w-[1640px] px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          {/* Left: Mobile Drawer Trigger + Workspace Title + Context Pill */}
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onOpenMobileMenu}
              aria-label="Open navigation menu"
              className="lg:hidden neo-raised rounded-xl p-2 text-ink-secondary hover:text-ink cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>

            <div className="min-w-0 leading-tight">
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-semibold tracking-[-0.02em] text-ink truncate">
                  {meta.title}
                </h1>
                {activeTab === 'trade' && marketData?.quote && (
                  <span className="hidden xl:inline-flex items-center gap-1.5 rounded-full border border-border-hairline bg-surface-subtle px-2 py-0.5 text-[10px] font-mono tabular-nums text-ink-secondary">
                    <span className="font-semibold text-ink">
                      {marketData.quote.symbol}
                    </span>
                    <span>{formatIdr(marketData.quote.lastPrice)}</span>
                  </span>
                )}
              </div>
              <p className="hidden sm:block text-[11px] text-ink-muted truncate">
                {meta.subtitle}
              </p>
            </div>
          </div>

          {/* Center: Apple Dynamic Island Safety Capsule */}
          <motion.div
            layout
            transition={{ type: 'spring', bounce: 0, duration: 0.3 }}
            className={cn(
              'glass-capsule rounded-full px-1.5 py-1 flex items-center gap-1 shrink-0 transition-colors',
              isHalted && 'border-sell/60 ring-2 ring-sell/20',
              isLive && !isHalted && 'border-sell/45',
            )}
          >
            <button
              type="button"
              onClick={handleModeClick}
              title={
                isLive
                  ? 'Click to revert immediately to DRY-RUN simulation'
                  : 'Click to unlock LIVE real-money trading mode'
              }
              className={cn(
                'flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-mono font-semibold cursor-pointer transition-all active:scale-[0.97]',
                isLive
                  ? 'bg-sell text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]'
                  : 'bg-warn/15 text-warn hover:bg-warn/22',
              )}
            >
              {isLive ? (
                <Unlock className="h-3 w-3" />
              ) : (
                <Lock className="h-3 w-3" />
              )}
              <span>{isLive ? 'LIVE' : 'DRY-RUN'}</span>
            </button>

            <button
              type="button"
              onClick={() => void setKillSwitch(!isHalted)}
              className={cn(
                'flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-mono font-bold cursor-pointer transition-all active:scale-[0.97]',
                isHalted
                  ? 'bg-sell text-white animate-pulse'
                  : 'bg-sell/12 text-sell hover:bg-sell/20',
              )}
            >
              <AlertOctagon className="h-3 w-3" />
              <span className="hidden sm:inline">
                {isHalted ? 'HALTED' : 'KILL SWITCH'}
              </span>
            </button>

            <div className="hidden md:flex items-center gap-1.5 pl-1.5 pr-2 border-l border-border-hairline text-[11px] font-mono tabular-nums">
              <Clock className="h-3 w-3 text-ink-muted" />
              <span className="text-ink font-medium">{market.wibTime}</span>
              <span
                className={cn(
                  'inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none',
                  market.isOrderWindowOpen
                    ? 'bg-buy/12 text-buy'
                    : 'bg-surface-subtle text-ink-muted',
                )}
              >
                <StatusDot
                  tone={market.isOrderWindowOpen ? 'ready' : 'muted'}
                  pulse={market.isOrderWindowOpen}
                />
                {market.label}
              </span>
            </div>
          </motion.div>

          {/* Right: Spotlight Cmd+K Launcher + Quick Sync */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenCommandPalette}
              title="Open Command Palette (⌘K / Ctrl+K)"
              className="neo-well flex items-center gap-2 rounded-full px-3 py-1.5 text-xs text-ink-muted hover:text-ink hover:border-border-strong cursor-pointer transition-colors"
            >
              <Search className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden md:inline text-[11px]">Search…</span>
              <kbd className="hidden sm:inline-block neo-raised rounded-md px-1.5 py-0.5 text-[10px] font-mono text-ink-secondary leading-none">
                ⌘K
              </kbd>
            </button>

            <Button
              variant="secondary"
              size="sm"
              onClick={() => void syncRdnNow()}
              disabled={Boolean(busyIds['refresh-portfolio'])}
              title="Sync live RDN & refresh portfolio"
              aria-label="Sync live RDN and refresh portfolio"
              className="rounded-full px-2.5"
            >
              <RefreshCw
                className={cn(
                  'h-3.5 w-3.5',
                  busyIds['refresh-portfolio'] && 'animate-spin',
                )}
              />
              <span className="hidden xl:inline text-[11px]">Sync RDN</span>
            </Button>
          </div>
        </div>
      </header>

      {/* Contextual Alert Strips */}
      {isHalted && (
        <div className="mx-auto max-w-[1640px] px-4 sm:px-6 pt-3">
          <div className="rounded-2xl border border-sell/45 bg-sell/12 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-ink font-medium">
              <AlertOctagon className="h-4 w-4 text-sell shrink-0" />
              <span>
                <strong>EMERGENCY KILL SWITCH ENGAGED</strong> — All new orders,
                copy-trade mirrors, and local TP/SL triggers are halted.
              </span>
            </div>
            <div className="flex items-center gap-2">
              {openOrdersCount > 0 && (
                <ConfirmButton
                  variant="danger"
                  size="xs"
                  confirmLabel={`Confirm Cancel ${openOrdersCount}`}
                  onConfirm={() => cancelAllOrders()}
                >
                  Cancel {openOrdersCount} Open Orders
                </ConfirmButton>
              )}
              <Button
                variant="sell"
                size="xs"
                onClick={() => void setKillSwitch(false)}
              >
                Resume Execution
              </Button>
            </div>
          </div>
        </div>
      )}

      {initialLoaded && !wsConnected && (
        <div className="mx-auto max-w-[1640px] px-4 sm:px-6 pt-3">
          <div className="rounded-2xl border border-warn/40 bg-warn/12 px-4 py-2 flex items-center gap-2 text-[11px] text-warn font-mono">
            <WifiOff className="h-3.5 w-3.5 shrink-0" />
            <span>
              WebSocket connection offline — quotes, open orders, and positions
              may be stale while automatically reconnecting…
            </span>
          </div>
        </div>
      )}

      {/* Unlock LIVE Mode Dialog */}
      <Dialog
        open={showLiveModal}
        onClose={() => setShowLiveModal(false)}
        title="Unlock LIVE Trading Mode"
        subtitle="Real-money execution via authenticated Chrome sessions"
        icon={<ShieldAlert className="h-4 w-4 text-sell" />}
        tone="danger"
        maxWidth="md"
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-sell/30 bg-sell/10 p-3.5 text-xs text-ink-secondary space-y-1.5">
            <p>
              <strong className="text-ink">Real-money execution:</strong> Orders
              sent in LIVE mode route through your active Chrome sessions to{' '}
              <code className="text-sell font-mono">carina.stockbit.com</code>.
            </p>
            <p className="text-[11px] font-mono text-ink-muted">
              Core Buy/Sell Endpoints Verified:{' '}
              <span
                className={
                  system?.liveExecutionUnlocked ? 'text-buy font-semibold' : 'text-warn'
                }
              >
                {system?.liveExecutionUnlocked
                  ? 'YES'
                  : 'NOT YET (writes blocked until bound & verified)'}
              </span>
            </p>
          </div>

          <form onSubmit={handleUnlockLive} className="space-y-3.5 text-xs">
            <div>
              <label className="block text-ink-secondary mb-1.5">
                Type{' '}
                <code className="font-mono text-sell bg-surface-subtle border border-border-hairline px-1.5 py-0.5 rounded-md">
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
                className={cn(INPUT_CLASS, 'font-mono focus:border-sell')}
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-border-hairline">
              <Button
                variant="secondary"
                onClick={() => setShowLiveModal(false)}
              >
                Stay in DRY-RUN
              </Button>
              <Button
                type="submit"
                variant="sell"
                loading={unlocking}
                disabled={confirmPhrase.trim() !== 'ENABLE LIVE TRADING'}
              >
                {unlocking ? 'Unlocking…' : 'Enable LIVE Mode'}
              </Button>
            </div>
          </form>
        </div>
      </Dialog>
    </>
  );
}
