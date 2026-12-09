import { Fragment, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Download,
  Flame,
  History,
  Layers,
  ListOrdered,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { isValidIdxPrice, snapToIdxTick, stepIdxTick } from '@stockbit-controller/shared';
import { cn } from '../lib/cn';
import {
  formatIdr,
  formatNumber,
  formatSignedIdr,
  formatSignedPct,
} from '../lib/format';
import { useControllerStore } from '../stores/useControllerStore';
import { Badge, StatusDot } from './ui/Badge';
import { Button } from './ui/Button';
import { ConfirmButton } from './ui/ConfirmButton';
import { EmptyState } from './ui/EmptyState';
import { Panel } from './ui/Panel';
import { SegmentedControl } from './ui/SegmentedControl';
import { KpiSkeletonStrip, TableSkeleton } from './ui/Skeleton';

type MatrixTab = 'holdings' | 'orders' | 'history';

/** Portfolio KPI strip, consolidated multi-account holdings with TP/SL badges, open orders, and audit log. */
export function PositionMatrix({
  onSelectSymbol,
}: {
  onSelectSymbol: (symbol: string, side?: 'BUY' | 'SELL', price?: number) => void;
}) {
  const accounts = useControllerStore((s) => s.accounts);
  const system = useControllerStore((s) => s.system);
  const portfolio = useControllerStore((s) => s.portfolio);
  const orderHistory = useControllerStore((s) => s.orderHistory);
  const tpslRules = useControllerStore((s) => s.tpslRules);
  const initialLoaded = useControllerStore((s) => s.initialLoaded);
  const busyIds = useControllerStore((s) => s.busyIds);
  const updateRdnSyncConfig = useControllerStore((s) => s.updateRdnSyncConfig);
  const syncRdnNow = useControllerStore((s) => s.syncRdnNow);
  const previewOrder = useControllerStore((s) => s.previewOrder);
  const previewPanicSell = useControllerStore((s) => s.previewPanicSell);
  const amendOrder = useControllerStore((s) => s.amendOrder);
  const cancelOrder = useControllerStore((s) => s.cancelOrder);
  const cancelAllOrders = useControllerStore((s) => s.cancelAllOrders);
  const openTpSlModal = useControllerStore((s) => s.openTpSlModal);
  const moveSlToBreakeven = useControllerStore((s) => s.moveSlToBreakeven);
  const exportOrdersCsv = useControllerStore((s) => s.exportOrdersCsv);

  const [subTab, setSubTab] = useState<MatrixTab>('holdings');
  const [expandedSymbols, setExpandedSymbols] = useState<Record<string, boolean>>({});
  const [expandedBatches, setExpandedBatches] = useState<Record<string, boolean>>({});

  const [amendingId, setAmendingId] = useState<string | null>(null);
  const [amendPrice, setAmendPrice] = useState('');
  const [amendLots, setAmendLots] = useState('');

  const balances = portfolio?.balances ?? [];
  const liveBalances = portfolio?.liveBalances ?? [];
  const rdnSync = portfolio?.rdnSync;
  const consolidated = portfolio?.consolidated ?? [];
  const openOrders = portfolio?.openOrders ?? [];

  const totalCash = balances.reduce((s, b) => s + b.rdnCashIdr, 0);
  const totalLiveRdnCash = liveBalances.reduce((s, b) => s + b.rdnCashIdr, 0);
  const totalEquity = balances.reduce((s, b) => s + b.totalEquityIdr, 0);
  const totalMarketValue = consolidated.reduce((s, r) => s + r.totalMarketValueIdr, 0);
  const totalPnl = consolidated.reduce((s, r) => s + r.totalUnrealizedPnlIdr, 0);
  const totalCostBasis = totalMarketValue - totalPnl;
  const totalPnlPct = totalCostBasis > 0 ? (totalPnl / totalCostBasis) * 100 : 0;
  const investedPct =
    totalEquity > 0 ? Math.min(100, Math.round((totalMarketValue / totalEquity) * 100)) : 0;

  const isDryRun = system?.tradingMode !== 'LIVE';
  const autoSyncEnabled = rdnSync?.autoSyncEnabled ?? true;
  const autoSyncSec = Math.round((rdnSync?.intervalMs ?? 15_000) / 1000);
  const syncedCount = rdnSync?.syncedCount ?? 0;

  const protectionBySymbol = useMemo(() => {
    const map = new Map<string, { armed: number; paused: number }>();
    for (const r of tpslRules) {
      const cur = map.get(r.symbol) ?? { armed: 0, paused: 0 };
      if (r.status === 'ARMED' || r.status === 'TRIGGERING') cur.armed += 1;
      if (r.status === 'PAUSED' || r.status === 'PAUSED_AFTER_RESTART') cur.paused += 1;
      map.set(r.symbol, cur);
    }
    return map;
  }, [tpslRules]);

  const handleQuickSellPercent = async (
    symbol: string,
    lastPrice: number,
    percent: number,
    accountIds: string[],
  ) => {
    await previewOrder({
      symbol,
      side: 'SELL',
      price: Math.max(50, Math.round(lastPrice)),
      isFca: false,
      targetAccountIds: accountIds,
      sizingMode:
        percent >= 100
          ? { kind: 'ALL_AVAILABLE' }
          : { kind: 'PERCENT_HOLDINGS', percent },
      notes: `Quick Sell ${percent}%`,
    });
  };

  return (
    <div className="space-y-4">
      {/* Portfolio KPI Summary Bar */}
      {!initialLoaded ? (
        <KpiSkeletonStrip />
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Panel className="p-4 font-mono tabular-nums">
            <div className="text-[11px] text-ink-muted font-sans font-medium">
              Total Equity
            </div>
            <div className="text-xl font-bold tracking-[-0.025em] text-ink mt-1.5 leading-tight">
              {formatIdr(totalEquity)}
            </div>
            <div className="text-[11px] text-ink-muted mt-1.5">
              {investedPct}% invested · {accounts.length} accs
            </div>
          </Panel>

          <Panel className="p-4 font-mono tabular-nums">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] text-ink-muted font-sans font-medium whitespace-nowrap truncate">
                RDN Cash
              </div>
              <button
                type="button"
                onClick={() =>
                  void updateRdnSyncConfig({ autoSyncEnabled: !autoSyncEnabled })
                }
                title={
                  autoSyncEnabled
                    ? `Auto-syncing live RDN every ${autoSyncSec}s (${syncedCount}/${accounts.length} synced)`
                    : 'RDN auto-sync paused — click to enable'
                }
                className={cn(
                  'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-mono font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0',
                  autoSyncEnabled
                    ? syncedCount > 0
                      ? 'border-buy/35 bg-buy/12 text-buy'
                      : 'border-accent/35 bg-accent/12 text-accent'
                    : 'border-border-hairline bg-surface-elevated text-ink-muted',
                )}
              >
                {autoSyncEnabled && (
                  <StatusDot
                    tone={syncedCount > 0 ? 'ready' : 'accent'}
                    pulse={syncedCount > 0}
                  />
                )}
                {autoSyncEnabled ? `AUTO ${autoSyncSec}s` : 'AUTO OFF'}
              </button>
            </div>
            <div className="text-xl font-bold tracking-[-0.025em] text-ink mt-1.5 leading-tight">
              {formatIdr(totalCash)}
            </div>
            {isDryRun &&
              liveBalances.length > 0 &&
              totalLiveRdnCash !== totalCash && (
                <div className="mt-1.5 flex items-center justify-between gap-1.5 text-[10px]">
                  <span className="text-buy truncate">
                    Live: {formatIdr(totalLiveRdnCash)}
                  </span>
                  <button
                    type="button"
                    onClick={() => void syncRdnNow({ applyToDryRun: true })}
                    className="shrink-0 rounded-full border border-buy/35 bg-buy/12 hover:bg-buy/20 px-2 py-0.5 text-[9px] font-semibold text-buy cursor-pointer"
                  >
                    Match Live
                  </button>
                </div>
              )}
          </Panel>

          <Panel className="p-4 font-mono tabular-nums">
            <div className="text-[11px] text-ink-muted font-sans font-medium whitespace-nowrap">
              Unrealized P&amp;L
            </div>
            <div
              className={cn(
                'text-xl font-bold tracking-[-0.025em] mt-1.5 leading-tight',
                totalPnl > 0
                  ? 'text-buy'
                  : totalPnl < 0
                    ? 'text-sell'
                    : 'text-ink-secondary',
              )}
            >
              {formatSignedIdr(totalPnl)}
            </div>
            <div
              className={cn(
                'text-[11px] mt-1.5 whitespace-nowrap truncate',
                totalPnl > 0
                  ? 'text-buy'
                  : totalPnl < 0
                    ? 'text-sell'
                    : 'text-ink-muted',
              )}
            >
              {formatSignedPct(totalPnlPct)} · {consolidated.length} ticker(s)
            </div>
          </Panel>

          <Panel className="p-4 flex items-center justify-between gap-2">
            <div className="font-mono tabular-nums min-w-0">
              <div className="text-[11px] text-ink-muted font-sans font-medium whitespace-nowrap">
                Open Orders
              </div>
              <div className="text-xl font-bold tracking-[-0.025em] text-ink mt-1.5 leading-tight">
                {openOrders.length}
              </div>
              <div className="text-[11px] text-ink-muted mt-1.5 whitespace-nowrap truncate">
                {orderHistory.length} batches
              </div>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void syncRdnNow()}
              disabled={Boolean(busyIds['refresh-portfolio'])}
              title="Sync live RDN & refresh portfolio across accounts"
              aria-label="Sync RDN and refresh portfolio"
            >
              <RefreshCw
                className={cn(
                  'h-3.5 w-3.5',
                  busyIds['refresh-portfolio'] && 'animate-spin',
                )}
              />
              <span className="hidden xl:inline">Sync</span>
            </Button>
          </Panel>
        </div>
      )}

      {/* Main Matrix Panel */}
      <Panel className="overflow-hidden">
        {/* Sub-tab header */}
        <div className="border-b border-border-hairline px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
          <SegmentedControl<MatrixTab>
            value={subTab}
            onChange={setSubTab}
            options={[
              {
                value: 'holdings',
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    <Layers className="h-3.5 w-3.5" />
                    Consolidated Holdings ({consolidated.length})
                  </span>
                ),
              },
              {
                value: 'orders',
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    <ListOrdered className="h-3.5 w-3.5" />
                    Open Orders ({openOrders.length})
                  </span>
                ),
              },
              {
                value: 'history',
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    <History className="h-3.5 w-3.5" />
                    Audit Log ({orderHistory.length})
                  </span>
                ),
              },
            ]}
          />

          {subTab === 'orders' && openOrders.length > 0 && (
            <ConfirmButton
              variant="danger"
              size="xs"
              confirmLabel={`Cancel ${openOrders.length} Orders?`}
              onConfirm={() => cancelAllOrders()}
            >
              <XCircle className="h-3.5 w-3.5" />
              Cancel All Open
            </ConfirmButton>
          )}

          {subTab === 'history' && orderHistory.length > 0 && (
            <Button
              variant="secondary"
              size="xs"
              onClick={() => void exportOrdersCsv()}
            >
              <Download className="h-3.5 w-3.5 text-accent" />
              Export CSV
            </Button>
          )}
        </div>

        {/* Consolidated Holdings Table */}
        {subTab === 'holdings' && (
          <div className="overflow-x-auto">
            {!initialLoaded ? (
              <TableSkeleton rows={4} />
            ) : consolidated.length === 0 ? (
              <EmptyState
                icon={<Layers className="h-5 w-5" />}
                title="No Active Multi-Account Holdings"
                description="Place a BUY order from the ticket on the left to build consolidated multi-account positions."
              />
            ) : (
              <table className="w-full text-left text-xs font-mono tabular-nums">
                <thead className="bg-surface-subtle text-[10px] uppercase tracking-wider text-ink-muted border-b border-border-hairline font-sans">
                  <tr>
                    <th className="px-4 py-2.5">Ticker &amp; Protection</th>
                    <th className="px-3 py-2.5 text-right">Avail / Lots</th>
                    <th className="px-3 py-2.5 text-right">Avg Price</th>
                    <th className="px-3 py-2.5 text-right">Last</th>
                    <th className="px-3 py-2.5 text-right">Unrealized P&amp;L</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-hairline">
                  {consolidated.map((row) => {
                    const expanded = Boolean(expandedSymbols[row.symbol]);
                    const legAccIds = row.legs.map((l) => l.accountId);
                    const prot = protectionBySymbol.get(row.symbol);
                    const toggleExpand = () =>
                      setExpandedSymbols((s) => ({
                        ...s,
                        [row.symbol]: !expanded,
                      }));

                    return (
                      <Fragment key={row.symbol}>
                        <tr className="bg-surface hover:bg-surface-elevated/70 transition-colors">
                          <td
                            onClick={toggleExpand}
                            className="px-4 py-3 cursor-pointer"
                          >
                            <div className="flex items-center gap-2 flex-wrap">
                              {expanded ? (
                                <ChevronDown className="h-3.5 w-3.5 text-ink-muted shrink-0" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5 text-ink-muted shrink-0" />
                              )}
                              <span className="font-bold text-ink">
                                {row.symbol}
                              </span>
                              <span className="text-[10px] font-normal text-ink-muted">
                                ({row.legs.length} acc)
                              </span>
                              {prot && prot.armed > 0 ? (
                                <Badge tone="buy">
                                  <ShieldCheck className="h-2.5 w-2.5" />
                                  TP/SL ×{prot.armed}
                                </Badge>
                              ) : prot && prot.paused > 0 ? (
                                <Badge tone="warn">
                                  <ShieldAlert className="h-2.5 w-2.5" />
                                  PAUSED ×{prot.paused}
                                </Badge>
                              ) : (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openTpSlModal({
                                      symbol: row.symbol,
                                      accountIds: legAccIds,
                                    });
                                  }}
                                  className="neo-raised rounded-full hover:border-buy/45 hover:text-buy px-2 py-0.5 text-[10px] font-sans font-medium text-ink-muted cursor-pointer transition-colors"
                                >
                                  + Add SL
                                </button>
                              )}
                            </div>
                          </td>
                          <td
                            onClick={toggleExpand}
                            className="px-3 py-3 text-right text-ink cursor-pointer"
                          >
                            {row.totalAvailableLots}/{row.totalLots}
                          </td>
                          <td
                            onClick={toggleExpand}
                            className="px-3 py-3 text-right text-ink-secondary cursor-pointer"
                          >
                            {formatNumber(row.weightedAvgPrice)}
                          </td>
                          <td
                            onClick={toggleExpand}
                            className="px-3 py-3 text-right text-ink cursor-pointer"
                          >
                            {formatNumber(row.lastPrice)}
                          </td>
                          <td
                            onClick={toggleExpand}
                            className={cn(
                              'px-3 py-3 text-right font-semibold cursor-pointer',
                              row.totalUnrealizedPnlIdr >= 0
                                ? 'text-buy'
                                : 'text-sell',
                            )}
                          >
                            <div>{formatSignedIdr(row.totalUnrealizedPnlIdr)}</div>
                            <div className="text-[10px] font-normal opacity-85">
                              {formatSignedPct(row.totalUnrealizedPnlPct)}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1 font-sans">
                              <Button
                                variant="secondary"
                                size="xs"
                                onClick={() =>
                                  onSelectSymbol(row.symbol, 'BUY', row.lastPrice)
                                }
                              >
                                Load
                              </Button>
                              <Button
                                variant="secondary"
                                size="xs"
                                onClick={() =>
                                  openTpSlModal({
                                    symbol: row.symbol,
                                    accountIds: legAccIds,
                                  })
                                }
                                title="Configure Hybrid/Native/Local TP & SL"
                                className="border-buy/30 text-buy hover:bg-buy/12"
                              >
                                <ShieldCheck className="h-3 w-3" />
                                TP/SL
                              </Button>
                              <Button
                                variant="secondary"
                                size="xs"
                                onClick={() =>
                                  void moveSlToBreakeven({
                                    symbol: row.symbol,
                                    accountIds: legAccIds,
                                    isFca: false,
                                    extraTicks: 0,
                                  })
                                }
                                title="Move Stop Loss to fee-adjusted Breakeven"
                                className="border-accent/30 text-accent hover:bg-accent/12"
                              >
                                SL→BE
                              </Button>
                              <Button
                                variant="warning"
                                size="xs"
                                onClick={() =>
                                  void handleQuickSellPercent(
                                    row.symbol,
                                    row.lastPrice,
                                    50,
                                    legAccIds,
                                  )
                                }
                              >
                                50%
                              </Button>
                              <Button
                                variant="danger"
                                size="xs"
                                onClick={() =>
                                  void handleQuickSellPercent(
                                    row.symbol,
                                    row.lastPrice,
                                    100,
                                    legAccIds,
                                  )
                                }
                              >
                                100%
                              </Button>
                              <span className="ml-0.5 pl-1.5 border-l border-border-hairline inline-flex">
                                <Button
                                  variant="sell"
                                  size="xs"
                                  onClick={() =>
                                    void previewPanicSell(row.symbol, legAccIds, 2)
                                  }
                                  title="Sweep best bid - 2 ticks across all accounts holding this ticker"
                                >
                                  <Flame className="h-3 w-3" />
                                  Panic
                                </Button>
                              </span>
                            </div>
                          </td>
                        </tr>

                        {expanded &&
                          row.legs.map((leg) => (
                            <tr
                              key={`${row.symbol}-${leg.accountId}`}
                              className="bg-surface-subtle/80 text-[11px]"
                            >
                              <td className="pl-10 pr-3 py-2 font-sans text-ink-secondary">
                                ↳ {leg.accountLabel}
                              </td>
                              <td className="px-3 py-2 text-right text-ink">
                                {leg.availableLots}/{leg.totalLots}
                              </td>
                              <td className="px-3 py-2 text-right text-ink-muted">
                                {formatNumber(leg.avgPrice)}
                              </td>
                              <td className="px-3 py-2 text-right text-ink-muted">
                                {formatNumber(leg.lastPrice)}
                              </td>
                              <td
                                className={cn(
                                  'px-3 py-2 text-right font-medium',
                                  leg.unrealizedPnlIdr >= 0
                                    ? 'text-buy'
                                    : 'text-sell',
                                )}
                              >
                                {formatSignedIdr(leg.unrealizedPnlIdr)} (
                                {formatSignedPct(leg.unrealizedPnlPct)})
                              </td>
                              <td className="px-4 py-2 text-right">
                                <div className="inline-flex items-center gap-1.5 font-sans">
                                  <span className="font-mono text-[10px] text-ink-muted mr-1">
                                    {formatIdr(leg.marketValueIdr)}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onSelectSymbol(
                                        row.symbol,
                                        'SELL',
                                        leg.lastPrice,
                                      )
                                    }
                                    className="neo-raised rounded-lg px-2 py-0.5 text-[10px] text-ink-secondary hover:text-ink cursor-pointer"
                                  >
                                    Load
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleQuickSellPercent(
                                        row.symbol,
                                        leg.lastPrice,
                                        100,
                                        [leg.accountId],
                                      )
                                    }
                                    className="rounded-lg border border-sell/35 bg-sell/12 hover:bg-sell/20 px-2 py-0.5 text-[10px] font-medium text-sell cursor-pointer"
                                  >
                                    Sell 100%
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* Open Orders Tab */}
        {subTab === 'orders' && (
          <div className="overflow-x-auto">
            {openOrders.length === 0 ? (
              <EmptyState
                icon={<ListOrdered className="h-5 w-5" />}
                title="No Active Open Orders"
                description="Limit orders resting below Best Offer (BUY) or above Best Bid (SELL) appear here for inline IDX-tick Amend or Cancel."
              />
            ) : (
              <table className="w-full text-left text-xs font-mono tabular-nums">
                <thead className="bg-surface-subtle text-[10px] uppercase tracking-wider text-ink-muted border-b border-border-hairline font-sans">
                  <tr>
                    <th className="px-4 py-2.5">Account</th>
                    <th className="px-3 py-2.5">Ticker</th>
                    <th className="px-3 py-2.5">Side</th>
                    <th className="px-3 py-2.5 text-right">Price</th>
                    <th className="px-3 py-2.5 text-right">Lots</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-hairline">
                  {openOrders.map((ord) => {
                    const isAmending = amendingId === ord.orderId;
                    const parsedAmendPrice = Math.max(1, Math.round(Number(amendPrice) || 0));
                    const amendTickValid = isValidIdxPrice(parsedAmendPrice);

                    return (
                      <tr key={ord.orderId} className="bg-surface hover:bg-surface-elevated/60">
                        <td className="px-4 py-3 font-sans font-medium text-ink">
                          {ord.accountLabel}
                        </td>
                        <td className="px-3 py-3 font-bold text-ink">
                          {ord.symbol}
                        </td>
                        <td className="px-3 py-3">
                          <Badge tone={ord.side === 'BUY' ? 'buy' : 'sell'}>
                            {ord.side}
                          </Badge>
                        </td>
                        <td className="px-3 py-3 text-right">
                          {isAmending ? (
                            <div className="inline-flex flex-col items-end gap-0.5">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setAmendPrice(
                                      String(stepIdxTick(parsedAmendPrice, -1)),
                                    )
                                  }
                                  aria-label="Decrease amend price 1 tick"
                                  className="neo-raised rounded-md p-1 text-ink-secondary hover:text-ink cursor-pointer"
                                >
                                  <ChevronDown className="h-3 w-3" />
                                </button>
                                <input
                                  type="number"
                                  value={amendPrice}
                                  onChange={(e) => setAmendPrice(e.target.value)}
                                  className="neo-well w-20 rounded-lg px-2 py-0.5 text-right text-ink focus:border-accent focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setAmendPrice(
                                      String(stepIdxTick(parsedAmendPrice, 1)),
                                    )
                                  }
                                  aria-label="Increase amend price 1 tick"
                                  className="neo-raised rounded-md p-1 text-ink-secondary hover:text-ink cursor-pointer"
                                >
                                  <ChevronUp className="h-3 w-3" />
                                </button>
                              </div>
                              {!amendTickValid && (
                                <span className="text-[9px] text-warn">
                                  Snaps → {snapToIdxTick(parsedAmendPrice, 'nearest')}
                                </span>
                              )}
                            </div>
                          ) : (
                            formatNumber(ord.price)
                          )}
                        </td>
                        <td className="px-3 py-3 text-right">
                          {isAmending ? (
                            <input
                              type="number"
                              min="1"
                              value={amendLots}
                              onChange={(e) => setAmendLots(e.target.value)}
                              className="neo-well w-16 rounded-lg px-2 py-0.5 text-right text-ink focus:border-accent focus:outline-none"
                            />
                          ) : (
                            `${ord.filledLots}/${ord.lots}`
                          )}
                        </td>
                        <td className="px-3 py-3">
                          <Badge tone="warn">{ord.status}</Badge>
                        </td>
                        <td className="px-4 py-3 text-right font-sans">
                          {isAmending ? (
                            <div className="inline-flex gap-1">
                              <Button
                                variant="primary"
                                size="xs"
                                onClick={async () => {
                                  const finalPrice = amendTickValid
                                    ? parsedAmendPrice
                                    : snapToIdxTick(parsedAmendPrice, 'nearest');
                                  await amendOrder(
                                    ord.accountId,
                                    ord.orderId,
                                    finalPrice,
                                    Math.max(1, Math.floor(Number(amendLots) || ord.lots)),
                                  );
                                  setAmendingId(null);
                                }}
                              >
                                Save
                              </Button>
                              <Button
                                variant="secondary"
                                size="xs"
                                onClick={() => setAmendingId(null)}
                              >
                                Cancel
                              </Button>
                            </div>
                          ) : (
                            <div className="inline-flex gap-1">
                              <Button
                                variant="secondary"
                                size="xs"
                                onClick={() => {
                                  setAmendingId(ord.orderId);
                                  setAmendPrice(String(ord.price));
                                  setAmendLots(String(ord.lots));
                                }}
                              >
                                Amend
                              </Button>
                              <Button
                                variant="danger"
                                size="xs"
                                onClick={() =>
                                  void cancelOrder(
                                    ord.accountId,
                                    ord.orderId,
                                    ord.symbol,
                                  )
                                }
                              >
                                Cancel
                              </Button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* Execution Audit Log Tab */}
        {subTab === 'history' && (
          <div className="divide-y divide-border-hairline max-h-[480px] overflow-y-auto">
            {orderHistory.length === 0 ? (
              <EmptyState
                icon={<History className="h-5 w-5" />}
                title="No Order Batches Recorded Yet"
                description="Every executed BUY/SELL fan-out batch and per-account fill latency is logged here."
              />
            ) : (
              orderHistory.map((batch) => {
                const expanded = Boolean(expandedBatches[batch.id]);
                const okCount = batch.legs.filter(
                  (l) => l.status === 'MATCHED' || l.status === 'OPEN',
                ).length;
                const failCount = batch.legs.filter(
                  (l) => l.status === 'FAILED',
                ).length;

                return (
                  <div key={batch.id} className="bg-surface">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedBatches((s) => ({
                          ...s,
                          [batch.id]: !expanded,
                        }))
                      }
                      className="w-full px-4 py-3 flex items-center justify-between gap-2 text-xs hover:bg-surface-elevated/60 cursor-pointer transition-colors"
                    >
                      <div className="flex items-center gap-2 font-mono">
                        {expanded ? (
                          <ChevronDown className="h-3.5 w-3.5 text-ink-muted" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5 text-ink-muted" />
                        )}
                        <Badge tone={batch.side === 'BUY' ? 'buy' : 'sell'}>
                          {batch.side}
                        </Badge>
                        <span className="font-bold text-ink">{batch.symbol}</span>
                        <span className="text-ink-secondary">
                          @ {formatIdr(batch.price)}
                        </span>
                        <Badge tone={batch.dryRun ? 'warn' : 'live'}>
                          {batch.dryRun ? 'DRY-RUN' : 'LIVE'}
                        </Badge>
                      </div>

                      <div className="flex items-center gap-2.5 font-mono text-[11px] tabular-nums">
                        <span className="text-buy font-semibold">{okCount} ok</span>
                        {failCount > 0 && (
                          <span className="text-sell font-semibold">{failCount} fail</span>
                        )}
                        <span className="text-ink-muted">
                          {new Date(batch.createdAt).toLocaleTimeString('id-ID')}
                        </span>
                      </div>
                    </button>

                    {expanded && (
                      <div className="border-t border-border-hairline bg-surface-subtle px-5 py-2.5 space-y-1.5 text-[11px] font-mono">
                        {batch.legs.map((leg) => (
                          <div
                            key={leg.id}
                            className="flex flex-wrap items-center justify-between gap-2 py-1"
                          >
                            <span className="font-sans text-ink-secondary">
                              {leg.accountLabel}
                            </span>
                            <div className="flex items-center gap-2.5">
                              <span className="text-ink">{leg.lots} lots</span>
                              <Badge
                                tone={
                                  leg.status === 'MATCHED'
                                    ? 'buy'
                                    : leg.status === 'OPEN'
                                      ? 'accent'
                                      : leg.status === 'FAILED'
                                        ? 'sell'
                                        : 'neutral'
                                }
                              >
                                {leg.status}
                              </Badge>
                              {leg.brokerOrderId && (
                                <span className="text-ink-muted">
                                  #{leg.brokerOrderId}
                                </span>
                              )}
                              {leg.latencyMs !== null && (
                                <span className="text-ink-muted">
                                  {leg.latencyMs}ms
                                </span>
                              )}
                              {leg.errorMessage && (
                                <span className="text-sell font-sans">
                                  {leg.errorMessage}
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </Panel>
    </div>
  );
}
