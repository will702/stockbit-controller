import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Pause,
  Play,
  Plus,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { TpSlRuleRecord } from '@stockbit-controller/shared';
import { useControllerStore } from '../stores/useControllerStore';

type RuleFilter = 'ACTIVE' | 'PAUSED' | 'HISTORY' | 'ALL';

function statusBadge(status: TpSlRuleRecord['status']): string {
  switch (status) {
    case 'ARMED':
      return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300';
    case 'PAUSED_AFTER_RESTART':
      return 'border-amber-500/50 bg-amber-500/20 text-amber-200';
    case 'PAUSED':
      return 'border-zinc-600 bg-zinc-800 text-zinc-300';
    case 'TRIGGERING':
      return 'border-sky-500/50 bg-sky-500/20 text-sky-200 animate-pulse';
    case 'COMPLETED':
      return 'border-sky-500/35 bg-sky-500/10 text-sky-300';
    case 'FAILED':
      return 'border-rose-500/40 bg-rose-500/15 text-rose-300';
    case 'CANCELLED':
    default:
      return 'border-zinc-700 bg-zinc-900 text-zinc-500';
  }
}

export function TpSlMonitor() {
  const tpslRules = useControllerStore((s) => s.tpslRules);
  const nativeAutoOrders = useControllerStore((s) => s.nativeAutoOrders);
  const portfolio = useControllerStore((s) => s.portfolio);
  const market = useControllerStore((s) => s.market);
  const system = useControllerStore((s) => s.system);
  const openTpSlModal = useControllerStore((s) => s.openTpSlModal);
  const moveSlToBreakeven = useControllerStore((s) => s.moveSlToBreakeven);
  const pauseTpSlRule = useControllerStore((s) => s.pauseTpSlRule);
  const resumeTpSlRule = useControllerStore((s) => s.resumeTpSlRule);
  const resumeAllTpSl = useControllerStore((s) => s.resumeAllTpSl);
  const cancelTpSlRule = useControllerStore((s) => s.cancelTpSlRule);
  const cancelNativeAutoOrder = useControllerStore((s) => s.cancelNativeAutoOrder);

  const [filter, setFilter] = useState<RuleFilter>('ACTIVE');
  const [beSymbol, setBeSymbol] = useState('');

  const heldSymbols = useMemo(
    () => (portfolio?.consolidated ?? []).map((c) => c.symbol),
    [portfolio],
  );

  const priceBySymbol = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of portfolio?.consolidated ?? []) {
      map.set(c.symbol, c.lastPrice);
    }
    if (market?.quote) {
      map.set(market.quote.symbol, market.quote.lastPrice);
    }
    return map;
  }, [portfolio, market]);

  const pausedRestartCount = system?.pausedAfterRestartCount ?? 0;

  const filteredRules = useMemo(() => {
    return tpslRules.filter((r) => {
      if (filter === 'ACTIVE') {
        return r.status === 'ARMED' || r.status === 'TRIGGERING';
      }
      if (filter === 'PAUSED') {
        return r.status === 'PAUSED' || r.status === 'PAUSED_AFTER_RESTART';
      }
      if (filter === 'HISTORY') {
        return (
          r.status === 'COMPLETED' ||
          r.status === 'CANCELLED' ||
          r.status === 'FAILED'
        );
      }
      return true;
    });
  }, [tpslRules, filter]);

  const activeBeTarget = beSymbol || heldSymbols[0] || market?.quote.symbol || 'BBCA';

  return (
    <div className="space-y-4">
      {/* Restart Safety Banner */}
      {pausedRestartCount > 0 && (
        <div className="rounded-lg border border-amber-500/50 bg-amber-500/15 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300" />
            <div>
              <strong>{pausedRestartCount} local TP/SL rule(s) auto-paused</strong>{' '}
              after server restart to prevent stale-price triggers. Verify market
              prices before resuming.
            </div>
          </div>
          <button
            onClick={() => void resumeAllTpSl()}
            className="rounded bg-amber-500 hover:bg-amber-400 px-3 py-1.5 text-xs font-semibold text-zinc-950 cursor-pointer"
          >
            Resume All Paused Rules
          </button>
        </div>
      )}

      {/* Controls Toolbar */}
      <div className="rounded-lg border border-[#222938] bg-[#11151c] p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'ACTIVE', label: 'Active / Armed' },
              { id: 'PAUSED', label: 'Paused' },
              { id: 'HISTORY', label: 'Completed / History' },
              { id: 'ALL', label: 'All Rules' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              onClick={() => setFilter(t.id)}
              className={`rounded px-2.5 py-1 text-xs font-medium cursor-pointer ${
                filter === t.id
                  ? 'bg-sky-600 text-white'
                  : 'bg-[#171c26] text-zinc-300 hover:bg-[#1f2736]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {heldSymbols.length > 0 && (
            <div className="flex items-center gap-1.5 rounded border border-[#273042] bg-[#0b0e14] p-1">
              <select
                value={activeBeTarget}
                onChange={(e) => setBeSymbol(e.target.value)}
                className="bg-transparent px-2 py-0.5 font-mono text-zinc-100 focus:outline-none"
              >
                {heldSymbols.map((sym) => (
                  <option key={sym} value={sym} className="bg-[#11151c]">
                    {sym}
                  </option>
                ))}
              </select>
              <button
                onClick={() =>
                  void moveSlToBreakeven({
                    symbol: activeBeTarget,
                    isFca: false,
                    extraTicks: 0,
                  })
                }
                className="flex items-center gap-1 rounded bg-emerald-600/20 border border-emerald-500/40 hover:bg-emerald-600/30 px-2.5 py-1 font-medium text-emerald-300 cursor-pointer"
              >
                <ArrowUpRight className="h-3.5 w-3.5" />
                Move SL → Breakeven
              </button>
            </div>
          )}

          <button
            onClick={() =>
              openTpSlModal({
                symbol: heldSymbols[0] ?? market?.quote.symbol ?? 'BBCA',
              })
            }
            className="flex items-center gap-1.5 rounded bg-sky-600 hover:bg-sky-500 px-3 py-1.5 font-semibold text-white cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            New TP / SL Rule
          </button>
        </div>
      </div>

      {/* Unified Hybrid TP/SL Table */}
      <div className="rounded-lg border border-[#222938] bg-[#11151c] overflow-hidden">
        <div className="px-3.5 py-2.5 border-b border-[#222938] flex items-center gap-2 text-xs font-semibold text-zinc-200">
          <ShieldCheck className="h-4 w-4 text-emerald-400" />
          Hybrid TP / SL Protection Rules ({filteredRules.length})
        </div>

        {filteredRules.length === 0 ? (
          <div className="p-8 text-center text-xs text-zinc-500">
            No TP/SL rules match this filter. Click{' '}
            <strong>New TP / SL Rule</strong> above or click{' '}
            <strong>TP/SL</strong> on any ticker in{' '}
            <strong>Trade & Positions</strong>.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono tabular-nums">
              <thead className="bg-[#0b0e14] text-zinc-400 border-b border-[#222938]">
                <tr>
                  <th className="px-3 py-2">Ticker</th>
                  <th className="px-3 py-2">Account</th>
                  <th className="px-3 py-2">Mode</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Last</th>
                  <th className="px-3 py-2 text-right">Take Profit</th>
                  <th className="px-3 py-2 text-right">Stop Loss</th>
                  <th className="px-3 py-2 text-right">Trailing / HWM</th>
                  <th className="px-3 py-2 text-right">Sell %</th>
                  <th className="px-3 py-2">Outcome / Error</th>
                  <th className="px-3 py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1a202c]">
                {filteredRules.map((r) => {
                  const last = priceBySymbol.get(r.symbol);
                  const canPause = r.status === 'ARMED';
                  const canResume =
                    r.status === 'PAUSED' || r.status === 'PAUSED_AFTER_RESTART';
                  const canCancel =
                    r.status === 'ARMED' ||
                    r.status === 'PAUSED' ||
                    r.status === 'PAUSED_AFTER_RESTART';

                  return (
                    <tr key={r.id} className="bg-[#0d1016] hover:bg-[#121722]">
                      <td className="px-3 py-2 font-bold text-zinc-100">
                        {r.symbol}
                      </td>
                      <td className="px-3 py-2 font-sans text-zinc-300">
                        {r.accountLabel}
                      </td>
                      <td className="px-3 py-2">
                        <span className="rounded bg-[#1a2230] border border-[#2b374d] px-1.5 py-0.5 text-[10px] text-sky-300">
                          {r.mode === 'HYBRID_FAILSAFE'
                            ? 'HYBRID'
                            : r.mode === 'LOCAL_WATCHER'
                              ? 'LOCAL'
                              : 'NATIVE'}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] ${statusBadge(r.status)}`}
                        >
                          {r.status}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right text-zinc-200">
                        {last ? last.toLocaleString('id-ID') : '—'}
                      </td>
                      <td className="px-3 py-2 text-right text-emerald-400">
                        {r.tpPrice ? r.tpPrice.toLocaleString('id-ID') : '—'}
                      </td>
                      <td className="px-3 py-2 text-right text-rose-400">
                        {r.slPrice ? r.slPrice.toLocaleString('id-ID') : '—'}
                      </td>
                      <td className="px-3 py-2 text-right text-amber-300">
                        {r.trailingPercent != null ? (
                          <span>
                            {r.trailingPercent}% →{' '}
                            {r.effectiveTrailingStopPrice?.toLocaleString('id-ID') ??
                              '—'}
                            <span className="text-[10px] text-zinc-500 block">
                              HWM {r.highWatermark?.toLocaleString('id-ID') ?? '—'}
                            </span>
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-3 py-2 text-right text-zinc-200">
                        {r.sellPercent}%
                      </td>
                      <td className="px-3 py-2 font-sans text-[11px] max-w-[200px]">
                        {r.triggeredReason && (
                          <span className="text-sky-300 block">
                            {r.triggeredReason} @{' '}
                            {r.triggeredPrice?.toLocaleString('id-ID')}
                          </span>
                        )}
                        {r.lastError && (
                          <span className="text-rose-300 block truncate" title={r.lastError}>
                            {r.lastError}
                          </span>
                        )}
                        {!r.triggeredReason && !r.lastError && (
                          <span className="text-zinc-500">
                            {r.nativeSlOrderId || r.nativeTpOrderId
                              ? `AO: ${r.nativeSlOrderId ?? r.nativeTpOrderId}`
                              : 'Watching'}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right font-sans">
                        <div className="inline-flex items-center gap-1">
                          {canPause && (
                            <button
                              onClick={() => void pauseTpSlRule(r.id)}
                              title="Pause rule"
                              className="rounded border border-[#2a3447] bg-[#171c26] hover:bg-[#1f2736] p-1 text-zinc-300 cursor-pointer"
                            >
                              <Pause className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {canResume && (
                            <button
                              onClick={() => void resumeTpSlRule(r.id)}
                              title="Resume rule"
                              className="rounded border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 p-1 text-emerald-300 cursor-pointer"
                            >
                              <Play className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {canCancel && (
                            <button
                              onClick={() => void cancelTpSlRule(r.id)}
                              title="Cancel rule & linked native auto-orders"
                              className="rounded border border-rose-500/30 bg-rose-500/15 hover:bg-rose-500/25 p-1 text-rose-300 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Native Stockbit Auto-Orders Panel */}
      <div className="rounded-lg border border-[#222938] bg-[#11151c] overflow-hidden">
        <div className="px-3.5 py-2.5 border-b border-[#222938] text-xs font-semibold text-zinc-200">
          Stockbit Native Auto-Orders ({nativeAutoOrders.length} Active)
        </div>

        {nativeAutoOrders.length === 0 ? (
          <div className="p-6 text-center text-xs text-zinc-500">
            No active native Auto-Orders. Rules created with{' '}
            <strong>Hybrid Failsafe</strong> or{' '}
            <strong>Native Auto-Order</strong> appear here.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono tabular-nums">
              <thead className="bg-[#0b0e14] text-zinc-400 border-b border-[#222938]">
                <tr>
                  <th className="px-3 py-2">ID</th>
                  <th className="px-3 py-2">Account</th>
                  <th className="px-3 py-2">Ticker</th>
                  <th className="px-3 py-2">Condition</th>
                  <th className="px-3 py-2 text-right">Order Price</th>
                  <th className="px-3 py-2 text-right">Lots</th>
                  <th className="px-3 py-2">Source</th>
                  <th className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1a202c]">
                {nativeAutoOrders.map((ao) => (
                  <tr key={ao.autoOrderId} className="bg-[#0d1016]">
                    <td className="px-3 py-2 text-zinc-400">{ao.autoOrderId}</td>
                    <td className="px-3 py-2 font-sans text-zinc-200">
                      {ao.accountLabel}
                    </td>
                    <td className="px-3 py-2 font-bold text-zinc-100">
                      {ao.symbol}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={
                          ao.triggerCondition === 'GTE'
                            ? 'text-emerald-400'
                            : 'text-rose-400'
                        }
                      >
                        Last {ao.triggerCondition === 'GTE' ? '≥' : '≤'} Rp{' '}
                        {ao.triggerPrice.toLocaleString('id-ID')}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right text-zinc-200">
                      {ao.orderPrice.toLocaleString('id-ID')}
                    </td>
                    <td className="px-3 py-2 text-right text-zinc-100">
                      {ao.lots}
                    </td>
                    <td className="px-3 py-2 text-[10px] text-zinc-400">
                      {ao.source}
                    </td>
                    <td className="px-3 py-2 text-right font-sans">
                      <button
                        onClick={() =>
                          void cancelNativeAutoOrder(
                            ao.accountId,
                            ao.autoOrderId,
                            ao.symbol,
                          )
                        }
                        className="rounded border border-rose-500/30 bg-rose-500/15 hover:bg-rose-500/25 px-2 py-0.5 text-[10px] text-rose-300 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
