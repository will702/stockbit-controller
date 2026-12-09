import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  Pause,
  Pencil,
  Play,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  snapToIdxTick,
  type TpSlRuleRecord,
} from '@stockbit-controller/shared';
import { cn } from '../lib/cn';
import { formatIdr, formatNumber } from '../lib/format';
import { useControllerStore } from '../stores/useControllerStore';
import { Badge, type BadgeTone } from './ui/Badge';
import { Button } from './ui/Button';
import { ConfirmButton } from './ui/ConfirmButton';
import { EmptyState } from './ui/EmptyState';
import { Panel, PanelHeader } from './ui/Panel';
import { SegmentedControl } from './ui/SegmentedControl';
import { KpiSkeletonStrip, TableSkeleton } from './ui/Skeleton';

type RuleFilter = 'ACTIVE' | 'PAUSED' | 'HISTORY' | 'ALL';

function statusBadgeTone(status: TpSlRuleRecord['status']): BadgeTone {
  switch (status) {
    case 'ARMED':
      return 'buy';
    case 'PAUSED_AFTER_RESTART':
      return 'warn';
    case 'TRIGGERING':
    case 'COMPLETED':
      return 'accent';
    case 'FAILED':
      return 'sell';
    case 'PAUSED':
    case 'CANCELLED':
    default:
      return 'neutral';
  }
}

/** Visual SL —●— TP price position gauge for active protection rules. */
function PriceRangeGauge({
  last,
  sl,
  tp,
}: {
  last?: number;
  sl: number | null;
  tp: number | null;
}) {
  if (!last || (!sl && !tp)) return null;

  const tpPct = tp ? ((tp - last) / last) * 100 : null;
  const slPct = sl ? ((sl - last) / last) * 100 : null;

  let markerPct: number | null = null;
  if (sl && tp && tp > sl) {
    markerPct = Math.max(0, Math.min(100, ((last - sl) / (tp - sl)) * 100));
  }

  return (
    <div className="mt-1 space-y-1">
      {markerPct !== null && (
        <div className="neo-well relative h-2 w-24 rounded-full overflow-visible">
          <div
            className="absolute inset-y-0 left-0 rounded-full bg-buy-solid/40"
            style={{ width: `${markerPct}%` }}
          />
          <div
            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-3 w-3 rounded-full bg-ink border-2 border-surface shadow-sm"
            style={{ left: `${markerPct}%` }}
          />
        </div>
      )}
      <div className="flex items-center gap-2 text-[9px] font-mono tabular-nums">
        {slPct !== null && (
          <span className="text-sell">{slPct.toFixed(1)}% SL</span>
        )}
        {tpPct !== null && (
          <span className="text-buy">
            {tpPct >= 0 ? '+' : ''}
            {tpPct.toFixed(1)}% TP
          </span>
        )}
      </div>
    </div>
  );
}

/** TP/SL protection monitor with summary KPIs, SL-TP range gauges, inline rule editing, and native auto-order oversight. */
export function TpSlMonitor() {
  const tpslRules = useControllerStore((s) => s.tpslRules);
  const nativeAutoOrders = useControllerStore((s) => s.nativeAutoOrders);
  const portfolio = useControllerStore((s) => s.portfolio);
  const market = useControllerStore((s) => s.market);
  const system = useControllerStore((s) => s.system);
  const initialLoaded = useControllerStore((s) => s.initialLoaded);
  const openTpSlModal = useControllerStore((s) => s.openTpSlModal);
  const moveSlToBreakeven = useControllerStore((s) => s.moveSlToBreakeven);
  const pauseTpSlRule = useControllerStore((s) => s.pauseTpSlRule);
  const resumeTpSlRule = useControllerStore((s) => s.resumeTpSlRule);
  const resumeAllTpSl = useControllerStore((s) => s.resumeAllTpSl);
  const updateTpSlRule = useControllerStore((s) => s.updateTpSlRule);
  const cancelTpSlRule = useControllerStore((s) => s.cancelTpSlRule);
  const cancelNativeAutoOrder = useControllerStore(
    (s) => s.cancelNativeAutoOrder,
  );

  const [filter, setFilter] = useState<RuleFilter>('ACTIVE');
  const [beSymbol, setBeSymbol] = useState('');

  // Inline edit state
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [editTp, setEditTp] = useState('');
  const [editSl, setEditSl] = useState('');
  const [editTrail, setEditTrail] = useState('');
  const [editSellPct, setEditSellPct] = useState('100');
  const [savingEdit, setSavingEdit] = useState(false);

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

  const summary = useMemo(() => {
    const armed = tpslRules.filter(
      (r) => r.status === 'ARMED' || r.status === 'TRIGGERING',
    );
    const paused = tpslRules.filter(
      (r) => r.status === 'PAUSED' || r.status === 'PAUSED_AFTER_RESTART',
    );
    const protectedSet = new Set(armed.map((r) => r.symbol));
    const coveredHeld = heldSymbols.filter((s) => protectedSet.has(s)).length;
    return {
      armedCount: armed.length,
      pausedCount: paused.length,
      nativeCount: nativeAutoOrders.length,
      coveredHeld,
      totalHeld: heldSymbols.length,
    };
  }, [tpslRules, nativeAutoOrders.length, heldSymbols]);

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

  const activeBeTarget =
    beSymbol || heldSymbols[0] || market?.quote.symbol || 'BBCA';

  const startEdit = (r: TpSlRuleRecord) => {
    setEditingRuleId(r.id);
    setEditTp(r.tpPrice ? String(r.tpPrice) : '');
    setEditSl(r.slPrice ? String(r.slPrice) : '');
    setEditTrail(r.trailingPercent != null ? String(r.trailingPercent) : '');
    setEditSellPct(String(r.sellPercent));
  };

  const saveEdit = async (r: TpSlRuleRecord) => {
    setSavingEdit(true);
    try {
      const tpRaw = editTp.trim() ? Number(editTp) : null;
      const slRaw = editSl.trim() ? Number(editSl) : null;
      const trailRaw = editTrail.trim() ? Number(editTrail) : null;
      await updateTpSlRule(r.id, {
        tpPrice:
          tpRaw && tpRaw > 0
            ? snapToIdxTick(tpRaw, 'nearest', { isFca: r.isFca })
            : null,
        slPrice:
          slRaw && slRaw > 0
            ? snapToIdxTick(slRaw, 'nearest', { isFca: r.isFca })
            : null,
        trailingPercent:
          r.mode === 'NATIVE_AUTO_ORDER'
            ? null
            : trailRaw && trailRaw > 0
              ? Math.min(50, trailRaw)
              : null,
        sellPercent: Math.max(1, Math.min(100, Number(editSellPct) || 100)),
      });
      setEditingRuleId(null);
    } finally {
      setSavingEdit(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Restart Safety Banner */}
      {pausedRestartCount > 0 && (
        <div className="rounded-2xl border border-warn/40 bg-warn/12 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-ink">
            <AlertTriangle className="h-4 w-4 shrink-0 text-warn" />
            <div>
              <strong>
                {pausedRestartCount} local TP/SL rule(s) auto-paused
              </strong>{' '}
              after server restart to prevent stale-price triggers. Verify
              market prices before resuming.
            </div>
          </div>
          <Button variant="warning" size="sm" onClick={() => void resumeAllTpSl()}>
            Resume All Paused Rules
          </Button>
        </div>
      )}

      {/* 4-Card Protection Summary Strip */}
      {!initialLoaded ? (
        <KpiSkeletonStrip />
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Panel className="p-4 font-mono tabular-nums">
            <div className="text-[11px] text-ink-muted font-sans font-medium">
              Armed Rules
            </div>
            <div className="text-xl font-bold tracking-[-0.025em] text-buy mt-1.5">
              {summary.armedCount}
            </div>
            <div className="text-[11px] text-ink-muted mt-1">
              Actively monitoring ticks
            </div>
          </Panel>

          <Panel className="p-4 font-mono tabular-nums">
            <div className="text-[11px] text-ink-muted font-sans font-medium">
              Paused / Review
            </div>
            <div
              className={cn(
                'text-xl font-bold tracking-[-0.025em] mt-1.5',
                summary.pausedCount > 0 ? 'text-warn' : 'text-ink-secondary',
              )}
            >
              {summary.pausedCount}
            </div>
            <div className="text-[11px] text-ink-muted mt-1">
              Manual or restart pause
            </div>
          </Panel>

          <Panel className="p-4 font-mono tabular-nums">
            <div className="text-[11px] text-ink-muted font-sans font-medium">
              Native Auto-Orders
            </div>
            <div className="text-xl font-bold tracking-[-0.025em] text-accent mt-1.5">
              {summary.nativeCount}
            </div>
            <div className="text-[11px] text-ink-muted mt-1">
              Server-side Stockbit stops
            </div>
          </Panel>

          <Panel className="p-4 font-mono tabular-nums">
            <div className="text-[11px] text-ink-muted font-sans font-medium">
              Protected Tickers
            </div>
            <div className="text-xl font-bold tracking-[-0.025em] text-ink mt-1.5">
              {summary.coveredHeld}/{summary.totalHeld}
            </div>
            <div className="text-[11px] text-ink-muted mt-1">
              Held positions with armed SL/TP
            </div>
          </Panel>
        </div>
      )}

      {/* Controls Toolbar */}
      <Panel className="p-3 flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl<RuleFilter>
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'ACTIVE', label: 'Active / Armed' },
            { value: 'PAUSED', label: 'Paused' },
            { value: 'HISTORY', label: 'History' },
            { value: 'ALL', label: `All (${tpslRules.length})` },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {heldSymbols.length > 0 && (
            <div className="neo-well flex items-center gap-1.5 rounded-xl p-1">
              <select
                aria-label="Symbol for breakeven move"
                value={activeBeTarget}
                onChange={(e) => setBeSymbol(e.target.value)}
                className="bg-transparent px-2 py-0.5 font-mono text-ink focus:outline-none cursor-pointer"
              >
                {heldSymbols.map((sym) => (
                  <option key={sym} value={sym} className="bg-surface">
                    {sym}
                  </option>
                ))}
              </select>
              <Button
                variant="secondary"
                size="xs"
                onClick={() =>
                  void moveSlToBreakeven({
                    symbol: activeBeTarget,
                    isFca: false,
                    extraTicks: 0,
                  })
                }
                className="border-buy/35 text-buy hover:bg-buy/15"
              >
                <ArrowUpRight className="h-3.5 w-3.5" />
                Move SL → Breakeven
              </Button>
            </div>
          )}

          <Button
            variant="primary"
            size="sm"
            onClick={() =>
              openTpSlModal({
                symbol: heldSymbols[0] ?? market?.quote.symbol ?? 'BBCA',
              })
            }
          >
            <Plus className="h-3.5 w-3.5" />
            New TP / SL Rule
          </Button>
        </div>
      </Panel>

      {/* Unified Hybrid TP/SL Table */}
      <Panel className="overflow-hidden">
        <PanelHeader
          icon={<ShieldCheck className="h-4 w-4 text-buy" />}
          title={`Hybrid TP / SL Protection Rules (${filteredRules.length})`}
        />

        {!initialLoaded ? (
          <TableSkeleton rows={4} />
        ) : filteredRules.length === 0 ? (
          <EmptyState
            icon={<ShieldCheck className="h-5 w-5" />}
            title="No Matching TP / SL Rules"
            description="Arm automated Take Profit, Stop Loss, or Trailing Stop protection across your multi-account holdings."
            action={
              <Button
                variant="primary"
                size="sm"
                onClick={() =>
                  openTpSlModal({
                    symbol: heldSymbols[0] ?? market?.quote.symbol ?? 'BBCA',
                  })
                }
              >
                <Plus className="h-3.5 w-3.5" />
                New TP / SL Rule
              </Button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono tabular-nums">
              <thead className="bg-surface-subtle text-[10px] uppercase tracking-wider text-ink-muted border-b border-border-hairline font-sans">
                <tr>
                  <th className="px-4 py-2.5">Ticker</th>
                  <th className="px-3 py-2.5">Account</th>
                  <th className="px-3 py-2.5">Mode</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5 text-right">Last / Range</th>
                  <th className="px-3 py-2.5 text-right">Take Profit</th>
                  <th className="px-3 py-2.5 text-right">Stop Loss</th>
                  <th className="px-3 py-2.5 text-right">Trailing / HWM</th>
                  <th className="px-3 py-2.5 text-right">Sell %</th>
                  <th className="px-3 py-2.5">Outcome / Error</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-hairline">
                {filteredRules.map((r) => {
                  const last = priceBySymbol.get(r.symbol);
                  const isEditing = editingRuleId === r.id;
                  const canEdit =
                    r.status === 'ARMED' ||
                    r.status === 'PAUSED' ||
                    r.status === 'PAUSED_AFTER_RESTART';
                  const canPause = r.status === 'ARMED';
                  const canResume =
                    r.status === 'PAUSED' || r.status === 'PAUSED_AFTER_RESTART';
                  const canCancel = canEdit;
                  const effectiveSl =
                    r.effectiveTrailingStopPrice ?? r.slPrice ?? null;

                  return (
                    <tr
                      key={r.id}
                      className="bg-surface hover:bg-surface-elevated/60 transition-colors"
                    >
                      <td className="px-4 py-3 font-bold text-ink">
                        {r.symbol}
                      </td>
                      <td className="px-3 py-2.5 font-sans text-ink-secondary">
                        {r.accountLabel}
                      </td>
                      <td className="px-3 py-2.5">
                        <Badge tone="accent">
                          {r.mode === 'HYBRID_FAILSAFE'
                            ? 'HYBRID'
                            : r.mode === 'LOCAL_WATCHER'
                              ? 'LOCAL'
                              : 'NATIVE'}
                        </Badge>
                      </td>
                      <td className="px-3 py-2.5">
                        <Badge tone={statusBadgeTone(r.status)}>
                          {r.status}
                        </Badge>
                      </td>
                      <td className="px-3 py-2.5 text-right text-ink">
                        <div>{last ? formatNumber(last) : '—'}</div>
                        <div className="flex justify-end">
                          <PriceRangeGauge
                            last={last}
                            sl={effectiveSl}
                            tp={r.tpPrice}
                          />
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right text-buy">
                        {isEditing ? (
                          <input
                            type="number"
                            value={editTp}
                            onChange={(e) => setEditTp(e.target.value)}
                            placeholder="None"
                            className="neo-well w-20 rounded-lg border-buy/45 px-2 py-0.5 text-right text-ink focus:outline-none"
                          />
                        ) : r.tpPrice ? (
                          formatNumber(r.tpPrice)
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right text-sell">
                        {isEditing ? (
                          <input
                            type="number"
                            value={editSl}
                            onChange={(e) => setEditSl(e.target.value)}
                            placeholder="None"
                            className="neo-well w-20 rounded-lg border-sell/45 px-2 py-0.5 text-right text-ink focus:outline-none"
                          />
                        ) : r.slPrice ? (
                          formatNumber(r.slPrice)
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right text-warn">
                        {isEditing ? (
                          <input
                            type="number"
                            step="0.5"
                            disabled={r.mode === 'NATIVE_AUTO_ORDER'}
                            value={editTrail}
                            onChange={(e) => setEditTrail(e.target.value)}
                            placeholder="Opt"
                            className="neo-well w-16 rounded-lg border-warn/45 px-2 py-0.5 text-right text-ink focus:outline-none disabled:opacity-40"
                          />
                        ) : r.trailingPercent != null ? (
                          <span>
                            {r.trailingPercent}% →{' '}
                            {r.effectiveTrailingStopPrice
                              ? formatNumber(r.effectiveTrailingStopPrice)
                              : '—'}
                            <span className="text-[10px] text-ink-muted block">
                              HWM{' '}
                              {r.highWatermark
                                ? formatNumber(r.highWatermark)
                                : '—'}
                            </span>
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right text-ink">
                        {isEditing ? (
                          <input
                            type="number"
                            min="1"
                            max="100"
                            value={editSellPct}
                            onChange={(e) => setEditSellPct(e.target.value)}
                            className="neo-well w-14 rounded-lg border-accent/45 px-2 py-0.5 text-right text-ink focus:outline-none"
                          />
                        ) : (
                          `${r.sellPercent}%`
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-sans text-[11px] max-w-[200px]">
                        {r.triggeredReason && (
                          <span className="text-accent block">
                            {r.triggeredReason} @{' '}
                            {r.triggeredPrice
                              ? formatNumber(r.triggeredPrice)
                              : '—'}
                          </span>
                        )}
                        {r.lastError && (
                          <span
                            className="text-sell block truncate"
                            title={r.lastError}
                          >
                            {r.lastError}
                          </span>
                        )}
                        {!r.triggeredReason && !r.lastError && (
                          <span className="text-ink-muted">
                            {r.nativeSlOrderId || r.nativeTpOrderId
                              ? `AO: ${r.nativeSlOrderId ?? r.nativeTpOrderId}`
                              : 'Watching'}
                          </span>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-sans">
                        {isEditing ? (
                          <div className="inline-flex items-center gap-1">
                            <Button
                              variant="primary"
                              size="xs"
                              loading={savingEdit}
                              onClick={() => void saveEdit(r)}
                              title="Save rule edits (snaps prices to IDX tick)"
                            >
                              <Check className="h-3 w-3" />
                              Save
                            </Button>
                            <Button
                              variant="secondary"
                              size="xs"
                              onClick={() => setEditingRuleId(null)}
                              aria-label="Cancel editing"
                            >
                              <X className="h-3 w-3" />
                            </Button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            {canEdit && (
                              <Button
                                variant="secondary"
                                size="xs"
                                onClick={() => startEdit(r)}
                                title="Edit TP/SL levels"
                                aria-label="Edit rule"
                                className="px-1.5"
                              >
                                <Pencil className="h-3 w-3" />
                              </Button>
                            )}
                            {canPause && (
                              <Button
                                variant="secondary"
                                size="xs"
                                onClick={() => void pauseTpSlRule(r.id)}
                                title="Pause rule"
                                aria-label="Pause rule"
                                className="px-1.5"
                              >
                                <Pause className="h-3 w-3" />
                              </Button>
                            )}
                            {canResume && (
                              <Button
                                variant="secondary"
                                size="xs"
                                onClick={() => void resumeTpSlRule(r.id)}
                                title="Resume rule"
                                aria-label="Resume rule"
                                className="border-buy/40 text-buy hover:bg-buy/15 px-1.5"
                              >
                                <Play className="h-3 w-3" />
                              </Button>
                            )}
                            {canCancel && (
                              <ConfirmButton
                                iconOnly
                                size="xs"
                                variant="danger"
                                confirmLabel="Cancel?"
                                title="Cancel rule & linked native auto-orders"
                                onConfirm={() => cancelTpSlRule(r.id)}
                              >
                                <Trash2 className="h-3 w-3" />
                              </ConfirmButton>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {/* Native Stockbit Auto-Orders Panel */}
      <Panel className="overflow-hidden">
        <PanelHeader
          title={`Stockbit Native Auto-Orders (${nativeAutoOrders.length} Active)`}
          subtitle="Server-side conditional stops hosted on Carina"
        />

        {nativeAutoOrders.length === 0 ? (
          <div className="p-6 text-center text-xs text-ink-muted">
            No active native Auto-Orders. Rules created with{' '}
            <strong className="text-ink-secondary">Hybrid Failsafe</strong> or{' '}
            <strong className="text-ink-secondary">Native Auto-Order</strong>{' '}
            appear here.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono tabular-nums">
              <thead className="bg-surface-subtle text-[10px] uppercase tracking-wider text-ink-muted border-b border-border-hairline font-sans">
                <tr>
                  <th className="px-4 py-2.5">ID</th>
                  <th className="px-3 py-2.5">Account</th>
                  <th className="px-3 py-2.5">Ticker</th>
                  <th className="px-3 py-2.5">Condition</th>
                  <th className="px-3 py-2.5 text-right">Order Price</th>
                  <th className="px-3 py-2.5 text-right">Lots</th>
                  <th className="px-3 py-2.5">Source</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-hairline">
                {nativeAutoOrders.map((ao) => (
                  <tr key={ao.autoOrderId} className="bg-surface hover:bg-surface-elevated/60">
                    <td className="px-3.5 py-2.5 text-ink-muted">
                      {ao.autoOrderId}
                    </td>
                    <td className="px-3 py-2.5 font-sans text-ink">
                      {ao.accountLabel}
                    </td>
                    <td className="px-3 py-2.5 font-bold text-ink">
                      {ao.symbol}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={
                          ao.triggerCondition === 'GTE'
                            ? 'text-buy'
                            : 'text-sell'
                        }
                      >
                        Last {ao.triggerCondition === 'GTE' ? '≥' : '≤'}{' '}
                        {formatIdr(ao.triggerPrice)}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right text-ink-secondary">
                      {formatNumber(ao.orderPrice)}
                    </td>
                    <td className="px-3 py-2.5 text-right text-ink">
                      {ao.lots}
                    </td>
                    <td className="px-3 py-2.5 text-[10px] text-ink-muted">
                      {ao.source}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-sans">
                      <ConfirmButton
                        size="xs"
                        variant="danger"
                        confirmLabel="Confirm?"
                        onConfirm={() =>
                          cancelNativeAutoOrder(
                            ao.accountId,
                            ao.autoOrderId,
                            ao.symbol,
                          )
                        }
                      >
                        Cancel
                      </ConfirmButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
