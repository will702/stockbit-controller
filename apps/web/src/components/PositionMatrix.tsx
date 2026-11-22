import { Fragment, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Download,
  Flame,
  History,
  Layers,
  ListOrdered,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useControllerStore } from '../stores/useControllerStore';

type MatrixTab = 'holdings' | 'orders' | 'history';

export function PositionMatrix({
  onSelectSymbol,
}: {
  onSelectSymbol: (symbol: string, side?: 'BUY' | 'SELL') => void;
}) {
  const accounts = useControllerStore((s) => s.accounts);
  const system = useControllerStore((s) => s.system);
  const portfolio = useControllerStore((s) => s.portfolio);
  const orderHistory = useControllerStore((s) => s.orderHistory);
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
  const totalPnl = consolidated.reduce((s, r) => s + r.totalUnrealizedPnlIdr, 0);
  const isDryRun = system?.tradingMode !== 'LIVE';
  const autoSyncEnabled = rdnSync?.autoSyncEnabled ?? true;
  const autoSyncSec = Math.round((rdnSync?.intervalMs ?? 15_000) / 1000);
  const syncedCount = rdnSync?.syncedCount ?? 0;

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
    <div className="space-y-3">
      {/* Portfolio Summary Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="rounded-lg border border-[#222938] bg-[#11151c] p-3 font-mono tabular-nums">
          <div className="text-[10px] text-zinc-500 uppercase font-sans">
            Total Equity ({accounts.length} Accs)
          </div>
          <div className="text-sm font-bold text-zinc-100 mt-1">
            Rp {totalEquity.toLocaleString('id-ID')}
          </div>
        </div>
        <div className="rounded-lg border border-[#222938] bg-[#11151c] p-3 font-mono tabular-nums">
          <div className="flex items-center justify-between gap-2">
            <div className="text-[10px] text-zinc-500 uppercase font-sans">
              Combined RDN Cash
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
              className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[9px] font-mono font-semibold cursor-pointer ${
                autoSyncEnabled
                  ? syncedCount > 0
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-sky-500/40 bg-sky-500/10 text-sky-300'
                  : 'border-[#2a3447] bg-[#171c26] text-zinc-400'
              }`}
            >
              {autoSyncEnabled && (
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    syncedCount > 0
                      ? 'bg-emerald-400 animate-pulse'
                      : 'bg-sky-400'
                  }`}
                />
              )}
              {autoSyncEnabled ? `AUTO ${autoSyncSec}s` : 'AUTO OFF'}
            </button>
          </div>
          <div className="text-sm font-bold text-zinc-100 mt-1">
            Rp {totalCash.toLocaleString('id-ID')}
          </div>
          {isDryRun &&
            liveBalances.length > 0 &&
            totalLiveRdnCash !== totalCash && (
              <div className="mt-1 flex items-center justify-between gap-1.5 text-[10px]">
                <span className="text-emerald-300/90 truncate">
                  Live RDN: Rp {totalLiveRdnCash.toLocaleString('id-ID')}
                </span>
                <button
                  type="button"
                  onClick={() => void syncRdnNow({ applyToDryRun: true })}
                  className="shrink-0 rounded border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-300 cursor-pointer"
                >
                  Match Live
                </button>
              </div>
            )}
        </div>
        <div className="rounded-lg border border-[#222938] bg-[#11151c] p-3 font-mono tabular-nums">
          <div className="text-[10px] text-zinc-500 uppercase font-sans">
            Unrealized P&L
          </div>
          <div
            className={`text-sm font-bold mt-1 ${
              totalPnl > 0
                ? 'text-emerald-400'
                : totalPnl < 0
                  ? 'text-rose-400'
                  : 'text-zinc-200'
            }`}
          >
            {totalPnl >= 0 ? '+' : ''}Rp {totalPnl.toLocaleString('id-ID')}
          </div>
        </div>
        <div className="rounded-lg border border-[#222938] bg-[#11151c] p-3 flex items-center justify-between">
          <div className="font-mono tabular-nums">
            <div className="text-[10px] text-zinc-500 uppercase font-sans">
              Open Orders
            </div>
            <div className="text-sm font-bold text-zinc-100 mt-1">
              {openOrders.length}
            </div>
          </div>
          <button
            onClick={() => void syncRdnNow()}
            disabled={Boolean(busyIds['refresh-portfolio'])}
            className="rounded border border-[#2a3447] bg-[#171c26] hover:bg-[#1f2736] p-2 text-zinc-300 cursor-pointer disabled:opacity-40"
            title="Sync live RDN & refresh portfolio across accounts"
          >
            <RefreshCw
              className={`h-4 w-4 ${busyIds['refresh-portfolio'] ? 'animate-spin' : ''}`}
            />
          </button>
        </div>
      </div>

      {/* Main Matrix Panel */}
      <div className="rounded-lg border border-[#222938] bg-[#11151c] overflow-hidden">
        {/* Sub-tab header */}
        <div className="border-b border-[#222938] px-3 py-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <button
              onClick={() => setSubTab('holdings')}
              className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium cursor-pointer ${
                subTab === 'holdings'
                  ? 'bg-[#1a2230] text-zinc-100 border border-[#2d384d]'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              Consolidated Holdings ({consolidated.length})
            </button>
            <button
              onClick={() => setSubTab('orders')}
              className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium cursor-pointer ${
                subTab === 'orders'
                  ? 'bg-[#1a2230] text-zinc-100 border border-[#2d384d]'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <ListOrdered className="h-3.5 w-3.5" />
              Open Orders ({openOrders.length})
            </button>
            <button
              onClick={() => setSubTab('history')}
              className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium cursor-pointer ${
                subTab === 'history'
                  ? 'bg-[#1a2230] text-zinc-100 border border-[#2d384d]'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              Audit Log ({orderHistory.length})
            </button>
          </div>

          {subTab === 'orders' && openOrders.length > 0 && (
            <button
              onClick={() => void cancelAllOrders()}
              className="flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/15 hover:bg-rose-500/25 px-2.5 py-1 text-xs font-medium text-rose-300 cursor-pointer"
            >
              <XCircle className="h-3.5 w-3.5" />
              Cancel All Open
            </button>
          )}

          {subTab === 'history' && orderHistory.length > 0 && (
            <button
              onClick={() => void exportOrdersCsv()}
              className="flex items-center gap-1 rounded border border-sky-500/40 bg-sky-500/15 hover:bg-sky-500/25 px-2.5 py-1 text-xs font-medium text-sky-300 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
          )}
        </div>

        {/* Consolidated Holdings Table */}
        {subTab === 'holdings' && (
          <div className="overflow-x-auto">
            {consolidated.length === 0 ? (
              <div className="p-8 text-center text-xs text-zinc-500">
                No active holdings across accounts. Place a BUY order in the ticket on
                the left to build multi-account positions.
              </div>
            ) : (
              <table className="w-full text-left text-xs font-mono tabular-nums">
                <thead className="bg-[#0b0e14] text-zinc-400 border-b border-[#222938]">
                  <tr>
                    <th className="px-3 py-2">Ticker</th>
                    <th className="px-3 py-2 text-right">Total Lots</th>
                    <th className="px-3 py-2 text-right">Avg Price</th>
                    <th className="px-3 py-2 text-right">Last</th>
                    <th className="px-3 py-2 text-right">Unrealized P&L</th>
                    <th className="px-3 py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1a202c]">
                  {consolidated.map((row) => {
                    const expanded = Boolean(expandedSymbols[row.symbol]);
                    const legAccIds = row.legs.map((l) => l.accountId);
                    return (
                      <Fragment key={row.symbol}>
                        <tr className="bg-[#0d1016] hover:bg-[#131822]">
                          <td className="px-3 py-2.5">
                            <button
                              onClick={() =>
                                setExpandedSymbols((s) => ({
                                  ...s,
                                  [row.symbol]: !expanded,
                                }))
                              }
                              className="flex items-center gap-1.5 font-bold text-zinc-100 cursor-pointer"
                            >
                              {expanded ? (
                                <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
                              )}
                              <span>{row.symbol}</span>
                              <span className="text-[10px] font-normal text-zinc-500">
                                ({row.legs.length} acc)
                              </span>
                            </button>
                          </td>
                          <td className="px-3 py-2.5 text-right text-zinc-100">
                            {row.totalAvailableLots}/{row.totalLots}
                          </td>
                          <td className="px-3 py-2.5 text-right text-zinc-300">
                            {Math.round(row.weightedAvgPrice).toLocaleString('id-ID')}
                          </td>
                          <td className="px-3 py-2.5 text-right text-zinc-100">
                            {row.lastPrice.toLocaleString('id-ID')}
                          </td>
                          <td
                            className={`px-3 py-2.5 text-right ${
                              row.totalUnrealizedPnlIdr >= 0
                                ? 'text-emerald-400'
                                : 'text-rose-400'
                            }`}
                          >
                            {row.totalUnrealizedPnlIdr >= 0 ? '+' : ''}
                            {row.totalUnrealizedPnlIdr.toLocaleString('id-ID')} (
                            {row.totalUnrealizedPnlPct.toFixed(2)}%)
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <div className="inline-flex items-center gap-1 font-sans">
                              <button
                                onClick={() => onSelectSymbol(row.symbol, 'BUY')}
                                className="rounded bg-[#1a2230] hover:bg-[#232d40] px-2 py-1 text-[10px] text-zinc-200 cursor-pointer"
                              >
                                Load
                              </button>
                              <button
                                onClick={() =>
                                  openTpSlModal({
                                    symbol: row.symbol,
                                    accountIds: legAccIds,
                                  })
                                }
                                title="Configure Hybrid/Native/Local TP & SL for all accounts holding this stock"
                                className="inline-flex items-center gap-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 px-2 py-1 text-[10px] text-emerald-300 cursor-pointer"
                              >
                                <ShieldCheck className="h-3 w-3" />
                                TP/SL
                              </button>
                              <button
                                onClick={() =>
                                  void moveSlToBreakeven({
                                    symbol: row.symbol,
                                    accountIds: legAccIds,
                                    isFca: false,
                                    extraTicks: 0,
                                  })
                                }
                                title="Move Stop Loss to fee-adjusted Breakeven across holding accounts"
                                className="rounded bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 px-2 py-1 text-[10px] text-sky-300 cursor-pointer"
                              >
                                SL→BE
                              </button>
                              <button
                                onClick={() =>
                                  void handleQuickSellPercent(
                                    row.symbol,
                                    row.lastPrice,
                                    50,
                                    legAccIds,
                                  )
                                }
                                className="rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 px-2 py-1 text-[10px] text-amber-300 cursor-pointer"
                              >
                                Sell 50%
                              </button>
                              <button
                                onClick={() =>
                                  void handleQuickSellPercent(
                                    row.symbol,
                                    row.lastPrice,
                                    100,
                                    legAccIds,
                                  )
                                }
                                className="rounded bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 px-2 py-1 text-[10px] text-rose-300 cursor-pointer"
                              >
                                Sell 100%
                              </button>
                              <button
                                onClick={() =>
                                  void previewPanicSell(row.symbol, legAccIds, 2)
                                }
                                title="Sweep best bid - 2 ticks across all accounts holding this ticker"
                                className="inline-flex items-center gap-0.5 rounded bg-rose-600 hover:bg-rose-500 px-2 py-1 text-[10px] font-semibold text-white cursor-pointer"
                              >
                                <Flame className="h-3 w-3" />
                                Panic
                              </button>
                            </div>
                          </td>
                        </tr>
                        {expanded &&
                          row.legs.map((leg) => (
                            <tr
                              key={`${row.symbol}-${leg.accountId}`}
                              className="bg-[#090b0f] text-[11px]"
                            >
                              <td className="pl-9 pr-3 py-1.5 font-sans text-zinc-400">
                                ↳ {leg.accountLabel}
                              </td>
                              <td className="px-3 py-1.5 text-right text-zinc-300">
                                {leg.availableLots}/{leg.totalLots}
                              </td>
                              <td className="px-3 py-1.5 text-right text-zinc-400">
                                {Math.round(leg.avgPrice).toLocaleString('id-ID')}
                              </td>
                              <td className="px-3 py-1.5 text-right text-zinc-400">
                                {leg.lastPrice.toLocaleString('id-ID')}
                              </td>
                              <td
                                className={`px-3 py-1.5 text-right ${
                                  leg.unrealizedPnlIdr >= 0
                                    ? 'text-emerald-400'
                                    : 'text-rose-400'
                                }`}
                              >
                                {leg.unrealizedPnlIdr >= 0 ? '+' : ''}
                                {leg.unrealizedPnlIdr.toLocaleString('id-ID')} (
                                {leg.unrealizedPnlPct.toFixed(2)}%)
                              </td>
                              <td className="px-3 py-1.5 text-right text-zinc-500">
                                Rp {leg.marketValueIdr.toLocaleString('id-ID')}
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
              <div className="p-8 text-center text-xs text-zinc-500">
                No active open orders. Orders placed below best offer (BUY) or above
                best bid (SELL) appear here for Amend / Cancel.
              </div>
            ) : (
              <table className="w-full text-left text-xs font-mono tabular-nums">
                <thead className="bg-[#0b0e14] text-zinc-400 border-b border-[#222938]">
                  <tr>
                    <th className="px-3 py-2">Account</th>
                    <th className="px-3 py-2">Ticker</th>
                    <th className="px-3 py-2">Side</th>
                    <th className="px-3 py-2 text-right">Price</th>
                    <th className="px-3 py-2 text-right">Lots</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1a202c]">
                  {openOrders.map((ord) => {
                    const isAmending = amendingId === ord.orderId;
                    return (
                      <tr key={ord.orderId} className="bg-[#0d1016]">
                        <td className="px-3 py-2 font-sans text-zinc-200">
                          {ord.accountLabel}
                        </td>
                        <td className="px-3 py-2 font-bold text-zinc-100">
                          {ord.symbol}
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] ${
                              ord.side === 'BUY'
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-rose-500/15 text-rose-300'
                            }`}
                          >
                            {ord.side}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right">
                          {isAmending ? (
                            <input
                              type="number"
                              value={amendPrice}
                              onChange={(e) => setAmendPrice(e.target.value)}
                              className="w-20 rounded border border-sky-500/50 bg-[#090b0f] px-1.5 py-0.5 text-right text-zinc-100"
                            />
                          ) : (
                            ord.price.toLocaleString('id-ID')
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {isAmending ? (
                            <input
                              type="number"
                              value={amendLots}
                              onChange={(e) => setAmendLots(e.target.value)}
                              className="w-16 rounded border border-sky-500/50 bg-[#090b0f] px-1.5 py-0.5 text-right text-zinc-100"
                            />
                          ) : (
                            `${ord.filledLots}/${ord.lots}`
                          )}
                        </td>
                        <td className="px-3 py-2 text-amber-300 text-[10px]">
                          {ord.status}
                        </td>
                        <td className="px-3 py-2 text-right font-sans">
                          {isAmending ? (
                            <div className="inline-flex gap-1">
                              <button
                                onClick={async () => {
                                  await amendOrder(
                                    ord.accountId,
                                    ord.orderId,
                                    Number(amendPrice),
                                    Number(amendLots),
                                  );
                                  setAmendingId(null);
                                }}
                                className="rounded bg-sky-600 px-2 py-0.5 text-[10px] text-white cursor-pointer"
                              >
                                Save
                              </button>
                              <button
                                onClick={() => setAmendingId(null)}
                                className="rounded bg-[#1b2230] px-2 py-0.5 text-[10px] text-zinc-300 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex gap-1">
                              <button
                                onClick={() => {
                                  setAmendingId(ord.orderId);
                                  setAmendPrice(String(ord.price));
                                  setAmendLots(String(ord.lots));
                                }}
                                className="rounded border border-[#2a3447] bg-[#171c26] hover:bg-[#1e2636] px-2 py-0.5 text-[10px] text-zinc-200 cursor-pointer"
                              >
                                Amend
                              </button>
                              <button
                                onClick={() =>
                                  void cancelOrder(
                                    ord.accountId,
                                    ord.orderId,
                                    ord.symbol,
                                  )
                                }
                                className="rounded border border-rose-500/30 bg-rose-500/15 hover:bg-rose-500/25 px-2 py-0.5 text-[10px] text-rose-300 cursor-pointer"
                              >
                                Cancel
                              </button>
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
          <div className="divide-y divide-[#1a202c] max-h-[460px] overflow-y-auto">
            {orderHistory.length === 0 ? (
              <div className="p-8 text-center text-xs text-zinc-500">
                No order batches recorded yet.
              </div>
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
                  <div key={batch.id} className="bg-[#0d1016]">
                    <button
                      onClick={() =>
                        setExpandedBatches((s) => ({
                          ...s,
                          [batch.id]: !expanded,
                        }))
                      }
                      className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-xs hover:bg-[#131822] cursor-pointer"
                    >
                      <div className="flex items-center gap-2 font-mono">
                        {expanded ? (
                          <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
                        )}
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            batch.side === 'BUY'
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-rose-500/15 text-rose-300'
                          }`}
                        >
                          {batch.side}
                        </span>
                        <span className="font-bold text-zinc-100">
                          {batch.symbol}
                        </span>
                        <span className="text-zinc-300">
                          @ Rp {batch.price.toLocaleString('id-ID')}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[9px] ${
                            batch.dryRun
                              ? 'bg-amber-500/15 text-amber-300'
                              : 'bg-rose-500/20 text-rose-300'
                          }`}
                        >
                          {batch.dryRun ? 'DRY-RUN' : 'LIVE'}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 font-mono text-[11px]">
                        <span className="text-emerald-400">{okCount} ok</span>
                        {failCount > 0 && (
                          <span className="text-rose-400">{failCount} fail</span>
                        )}
                        <span className="text-zinc-500">
                          {new Date(batch.createdAt).toLocaleTimeString()}
                        </span>
                      </div>
                    </button>

                    {expanded && (
                      <div className="border-t border-[#1a202c] bg-[#090b0f] px-4 py-2 space-y-1 text-[11px] font-mono">
                        {batch.legs.map((leg) => (
                          <div
                            key={leg.id}
                            className="flex items-center justify-between gap-2 py-1"
                          >
                            <span className="font-sans text-zinc-300">
                              {leg.accountLabel}
                            </span>
                            <div className="flex items-center gap-3">
                              <span className="text-zinc-200">{leg.lots} lots</span>
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] ${
                                  leg.status === 'MATCHED'
                                    ? 'bg-emerald-500/15 text-emerald-300'
                                    : leg.status === 'OPEN'
                                      ? 'bg-sky-500/15 text-sky-300'
                                      : leg.status === 'FAILED'
                                        ? 'bg-rose-500/15 text-rose-300'
                                        : 'bg-zinc-800 text-zinc-400'
                                }`}
                              >
                                {leg.status}
                              </span>
                              {leg.brokerOrderId && (
                                <span className="text-zinc-500">
                                  #{leg.brokerOrderId}
                                </span>
                              )}
                              {leg.latencyMs !== null && (
                                <span className="text-zinc-500">
                                  {leg.latencyMs}ms
                                </span>
                              )}
                              {leg.errorMessage && (
                                <span className="text-rose-300 font-sans">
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
      </div>
    </div>
  );
}
