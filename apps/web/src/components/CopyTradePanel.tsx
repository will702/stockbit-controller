import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Crown,
  FlaskConical,
  Save,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type {
  AccountWithRuntime,
  CopySizingStrategy,
  CopyTradeMode,
  CopyTradeProposal,
  CopyTradeRuleRecord,
} from '@stockbit-controller/shared';
import { cn } from '../lib/cn';
import { formatIdr } from '../lib/format';
import { useControllerStore } from '../stores/useControllerStore';
import { Badge, StatusDot } from './ui/Badge';
import { Button } from './ui/Button';
import { ConfirmButton } from './ui/ConfirmButton';
import { EmptyState } from './ui/EmptyState';
import {
  INPUT_CLASS,
  INPUT_SURFACE,
  Panel,
  PanelHeader,
  SELECT_CLASS,
  SELECT_SURFACE,
} from './ui/Panel';

function ProposalCard({
  proposal,
  onApprove,
  onReject,
  busy,
}: {
  proposal: CopyTradeProposal;
  onApprove: () => void;
  onReject: () => void;
  busy: boolean;
}) {
  const [secondsLeft, setSecondsLeft] = useState(15);
  const [totalSec, setTotalSec] = useState(15);

  useEffect(() => {
    const initTotal = Math.max(
      1,
      Math.ceil((new Date(proposal.expiresAt).getTime() - Date.now()) / 1000),
    );
    setTotalSec(initTotal);

    const update = () => {
      const rem = Math.max(
        0,
        Math.ceil((new Date(proposal.expiresAt).getTime() - Date.now()) / 1000),
      );
      setSecondsLeft(rem);
    };
    update();
    const t = setInterval(update, 500);
    return () => clearInterval(t);
  }, [proposal.expiresAt]);

  const ev = proposal.masterEvent;
  const eligibleLegs = proposal.legs.filter((l) => l.eligible);
  const ttlRatio = Math.max(0, Math.min(1, secondsLeft / totalSec));

  return (
    <div className="neo-panel relative overflow-hidden rounded-2xl border-accent/35 p-4 space-y-3">
      <div
        className="absolute inset-x-0 top-0 h-1 bg-accent origin-left transition-transform duration-500 ease-linear"
        style={{ transform: `scaleX(${ttlRatio})` }}
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-mono text-xs flex-wrap">
          <Badge
            tone={
              ev.eventType === 'BUY'
                ? 'buy'
                : ev.eventType === 'SELL'
                  ? 'sell'
                  : 'warn'
            }
          >
            MASTER {ev.eventType}
          </Badge>
          <span className="font-bold text-ink">{ev.symbol}</span>
          {ev.eventType !== 'CANCEL' && (
            <span className="text-ink-secondary">
              {ev.lots} lots @ {formatIdr(ev.price)}
            </span>
          )}
          <span className="text-[10px] text-ink-muted">
            from {ev.masterAccountLabel} ({ev.source})
          </span>
        </div>

        <span
          className={cn(
            'font-mono text-[11px] tabular-nums font-semibold',
            secondsLeft <= 5 ? 'text-sell' : 'text-warn',
          )}
        >
          {secondsLeft}s TTL
        </span>
      </div>

      <div className="flex flex-wrap gap-1.5 text-[11px] font-mono">
        {proposal.legs.map((leg) => (
          <span
            key={leg.followerAccountId}
            className={cn(
              'rounded-full border px-2.5 py-0.5',
              leg.eligible
                ? 'border-buy/30 bg-buy/12 text-buy'
                : 'border-border-hairline bg-surface-subtle text-ink-muted',
            )}
          >
            {leg.followerAccountLabel}:{' '}
            {leg.eligible ? `${leg.lots} lots` : leg.skipReason ?? 'Skipped'}
          </span>
        ))}
      </div>

      <div className="flex justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={onReject}>
          <X className="h-3.5 w-3.5" />
          Reject
        </Button>
        <Button
          variant="buy"
          size="sm"
          loading={busy}
          disabled={secondsLeft <= 0 || eligibleLegs.length === 0}
          onClick={onApprove}
        >
          <Check className="h-3.5 w-3.5" />
          {busy
            ? 'Mirroring…'
            : `Approve & Mirror (${eligibleLegs.length} accs)`}
        </Button>
      </div>
    </div>
  );
}

const parseTickers = (raw: string) =>
  raw
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter((s) => /^[A-Z0-9-]{2,10}$/.test(s));

function FollowerRuleRow({
  master,
  follower,
  existingRule,
  onSave,
  onDelete,
}: {
  master: AccountWithRuntime;
  follower: AccountWithRuntime;
  existingRule: CopyTradeRuleRecord | undefined;
  onSave: (rule: {
    masterAccountId: string;
    followerAccountId: string;
    enabled: boolean;
    mode: CopyTradeMode;
    sizingStrategy: CopySizingStrategy;
    ratio: number;
    mirrorBuys: boolean;
    mirrorSells: boolean;
    mirrorCancels: boolean;
    mirrorAutoOrders: boolean;
    symbolAllowlist: string[];
    symbolBlocklist: string[];
  }) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const [enabled, setEnabled] = useState(existingRule?.enabled ?? false);
  const [mode, setMode] = useState<CopyTradeMode>(
    existingRule?.mode ?? 'CONFIRM_QUEUE',
  );
  const [sizingStrategy, setSizingStrategy] = useState<CopySizingStrategy>(
    existingRule?.sizingStrategy ?? 'PROPORTIONAL_RDN_RATIO',
  );
  const [ratio, setRatio] = useState(String(existingRule?.ratio ?? 1));
  const [mirrorBuys, setMirrorBuys] = useState(
    existingRule?.mirrorBuys ?? true,
  );
  const [mirrorSells, setMirrorSells] = useState(
    existingRule?.mirrorSells ?? true,
  );
  const [mirrorCancels, setMirrorCancels] = useState(
    existingRule?.mirrorCancels ?? true,
  );
  const [mirrorAutoOrders, setMirrorAutoOrders] = useState(
    existingRule?.mirrorAutoOrders ?? false,
  );
  const [allowText, setAllowText] = useState(
    existingRule?.symbolAllowlist.join(', ') ?? '',
  );
  const [blockText, setBlockText] = useState(
    existingRule?.symbolBlocklist.join(', ') ?? '',
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!existingRule) return;
    setEnabled(existingRule.enabled);
    setMode(existingRule.mode);
    setSizingStrategy(existingRule.sizingStrategy);
    setRatio(String(existingRule.ratio));
    setMirrorBuys(existingRule.mirrorBuys);
    setMirrorSells(existingRule.mirrorSells);
    setMirrorCancels(existingRule.mirrorCancels);
    setMirrorAutoOrders(existingRule.mirrorAutoOrders);
    setAllowText(existingRule.symbolAllowlist.join(', '));
    setBlockText(existingRule.symbolBlocklist.join(', '));
  }, [existingRule]);

  const isDirty = useMemo(() => {
    const baseEnabled = existingRule?.enabled ?? false;
    const baseMode = existingRule?.mode ?? 'CONFIRM_QUEUE';
    const baseStrategy =
      existingRule?.sizingStrategy ?? 'PROPORTIONAL_RDN_RATIO';
    const baseRatio = existingRule?.ratio ?? 1;
    const baseBuys = existingRule?.mirrorBuys ?? true;
    const baseSells = existingRule?.mirrorSells ?? true;
    const baseCancels = existingRule?.mirrorCancels ?? true;
    const baseAo = existingRule?.mirrorAutoOrders ?? false;
    const baseAllow = (existingRule?.symbolAllowlist ?? []).join(',');
    const baseBlock = (existingRule?.symbolBlocklist ?? []).join(',');

    return (
      enabled !== baseEnabled ||
      mode !== baseMode ||
      sizingStrategy !== baseStrategy ||
      Number(ratio || 1) !== baseRatio ||
      mirrorBuys !== baseBuys ||
      mirrorSells !== baseSells ||
      mirrorCancels !== baseCancels ||
      mirrorAutoOrders !== baseAo ||
      parseTickers(allowText).join(',') !== baseAllow ||
      parseTickers(blockText).join(',') !== baseBlock
    );
  }, [
    existingRule,
    enabled,
    mode,
    sizingStrategy,
    ratio,
    mirrorBuys,
    mirrorSells,
    mirrorCancels,
    mirrorAutoOrders,
    allowText,
    blockText,
  ]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave({
        masterAccountId: master.id,
        followerAccountId: follower.id,
        enabled,
        mode,
        sizingStrategy,
        ratio: Math.max(0.05, Math.min(20, Number(ratio) || 1)),
        mirrorBuys,
        mirrorSells,
        mirrorCancels,
        mirrorAutoOrders,
        symbolAllowlist: parseTickers(allowText),
        symbolBlocklist: parseTickers(blockText),
      });
    } finally {
      setSaving(false);
    }
  };

  const eventToggles = [
    { label: 'BUY', active: mirrorBuys, toggle: () => setMirrorBuys((v) => !v) },
    { label: 'SELL', active: mirrorSells, toggle: () => setMirrorSells((v) => !v) },
    {
      label: 'CANCEL',
      active: mirrorCancels,
      toggle: () => setMirrorCancels((v) => !v),
    },
    {
      label: 'AO',
      active: mirrorAutoOrders,
      toggle: () => setMirrorAutoOrders((v) => !v),
    },
  ];

  return (
    <tr
      className={cn(
        'text-xs transition-colors',
        isDirty ? 'bg-warn/8' : 'bg-surface hover:bg-surface-elevated/60',
      )}
    >
      <td className="px-3.5 py-2.5">
        <label className="flex items-center gap-2 cursor-pointer font-medium text-ink">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="accent-buy"
          />
          <span>{follower.label}</span>
          {isDirty && (
            <Badge tone="warn" className="text-[9px]">
              Unsaved
            </Badge>
          )}
        </label>
      </td>
      <td className="px-2 py-2.5">
        <select
          aria-label={`Execution mode for ${follower.label}`}
          value={mode}
          onChange={(e) => setMode(e.target.value as CopyTradeMode)}
          className={cn(SELECT_CLASS, 'text-[11px] py-1')}
        >
          <option value="CONFIRM_QUEUE">Confirm Queue (15s)</option>
          <option value="AUTO_MIRROR">Auto-Mirror</option>
        </select>
      </td>
      <td className="px-2 py-2.5">
        <select
          aria-label={`Sizing strategy for ${follower.label}`}
          value={sizingStrategy}
          onChange={(e) =>
            setSizingStrategy(e.target.value as CopySizingStrategy)
          }
          className={cn(SELECT_CLASS, 'text-[11px] py-1')}
        >
          <option value="PROPORTIONAL_RDN_RATIO">Proportional RDN</option>
          <option value="MULTIPLIER">Lot Multiplier</option>
          <option value="SAME_LOTS">Same Lots</option>
          <option value="PERCENT_HOLDINGS">% Holdings (Sell)</option>
        </select>
      </td>
      <td className="px-2 py-2.5">
        <input
          type="number"
          aria-label={`Ratio for ${follower.label}`}
          step="0.1"
          min="0.05"
          max="20"
          value={ratio}
          onChange={(e) => setRatio(e.target.value)}
          className={cn(
            INPUT_SURFACE,
            'w-16 font-mono text-[11px] text-right py-1',
          )}
        />
      </td>
      <td className="px-2 py-2.5">
        <div className="flex flex-wrap gap-1">
          {eventToggles.map((ev) => (
            <button
              key={ev.label}
              type="button"
              onClick={ev.toggle}
              className={cn(
                'rounded-lg border px-2 py-0.5 text-[10px] font-mono font-semibold cursor-pointer transition-all active:scale-[0.97]',
                ev.active
                  ? 'border-accent/45 bg-accent/15 text-accent'
                  : 'neo-raised text-ink-muted hover:text-ink-secondary',
              )}
            >
              {ev.label}
            </button>
          ))}
        </div>
      </td>
      <td className="px-2 py-2.5">
        <div className="flex gap-1.5">
          <input
            type="text"
            value={allowText}
            onChange={(e) => setAllowText(e.target.value)}
            placeholder="Allow: BBCA"
            className={cn(INPUT_SURFACE, 'w-28 font-mono text-[10px] uppercase py-1')}
          />
          <input
            type="text"
            value={blockText}
            onChange={(e) => setBlockText(e.target.value)}
            placeholder="Block: GOTO"
            className={cn(INPUT_SURFACE, 'w-28 font-mono text-[10px] uppercase py-1')}
          />
        </div>
      </td>
      <td className="px-3.5 py-2.5 text-right">
        <div className="inline-flex items-center gap-1">
          <Button
            variant={isDirty ? 'primary' : 'secondary'}
            size="xs"
            loading={saving}
            onClick={() => void handleSave()}
          >
            <Save className="h-3 w-3" />
            {isDirty ? 'Save' : existingRule ? 'Saved' : 'Save'}
          </Button>
          {existingRule && (
            <ConfirmButton
              iconOnly
              size="xs"
              variant="neutral"
              confirmLabel="Reset?"
              title="Reset / Remove Rule"
              onConfirm={() => onDelete(existingRule.id)}
            >
              <Trash2 className="h-3 w-3" />
            </ConfirmButton>
          )}
        </div>
      </td>
    </tr>
  );
}

/** Master-to-follower copy-trade desk with approval queue, dirty-tracked rule matrix, and collapsible simulator. */
export function CopyTradePanel() {
  const accounts = useControllerStore((s) => s.accounts);
  const system = useControllerStore((s) => s.system);
  const copyTradeRules = useControllerStore((s) => s.copyTradeRules);
  const copyProposals = useControllerStore((s) => s.copyProposals);
  const copyAuditLog = useControllerStore((s) => s.copyAuditLog);
  const busyIds = useControllerStore((s) => s.busyIds);
  const setActiveTab = useControllerStore((s) => s.setActiveTab);
  const upsertCopyRule = useControllerStore((s) => s.upsertCopyRule);
  const deleteCopyRule = useControllerStore((s) => s.deleteCopyRule);
  const approveCopyProposal = useControllerStore((s) => s.approveCopyProposal);
  const rejectCopyProposal = useControllerStore((s) => s.rejectCopyProposal);
  const simulateMasterEvent = useControllerStore((s) => s.simulateMasterEvent);

  const [showSim, setShowSim] = useState(false);
  const [simType, setSimType] = useState<'BUY' | 'SELL' | 'CANCEL'>('BUY');
  const [simSymbol, setSimSymbol] = useState('BBCA');
  const [simPrice, setSimPrice] = useState('9700');
  const [simLots, setSimLots] = useState('10');
  const [simExecMaster, setSimExecMaster] = useState(true);

  const master = accounts.find((a) => a.isMaster) ?? null;
  const followers = accounts.filter((a) => !a.isMaster);
  const pendingProposals = copyProposals.filter((p) => p.status === 'PENDING');
  const isDryRun = system?.tradingMode !== 'LIVE';

  const ruleByFollower = useMemo(() => {
    const map = new Map<string, CopyTradeRuleRecord>();
    if (!master) return map;
    for (const r of copyTradeRules) {
      if (r.masterAccountId === master.id) {
        map.set(r.followerAccountId, r);
      }
    }
    return map;
  }, [copyTradeRules, master]);

  const activeFollowersCount = followers.filter(
    (f) => ruleByFollower.get(f.id)?.enabled,
  ).length;

  const handleSimulate = async (e: FormEvent) => {
    e.preventDefault();
    await simulateMasterEvent({
      eventType: simType,
      symbol: simSymbol.trim().toUpperCase(),
      side: simType === 'SELL' ? 'SELL' : 'BUY',
      price: Math.max(50, Math.round(Number(simPrice) || 9700)),
      lots: Math.max(1, Math.floor(Number(simLots) || 10)),
      executeOnMasterFirst: simExecMaster,
    });
  };

  return (
    <div className="space-y-4">
      {/* Master Header & Collapsible Dry-Run Simulator */}
      <Panel className="p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-xs">
            <div className="neo-well h-10 w-10 rounded-xl flex items-center justify-center text-accent shrink-0">
              <Crown className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap font-semibold text-ink">
                <span>Master Source:</span>
                {master ? (
                  <>
                    <span className="text-accent font-mono">{master.label}</span>
                    <Badge
                      tone={
                        master.runtime.authState === 'TRADING_READY'
                          ? 'buy'
                          : 'neutral'
                      }
                    >
                      <StatusDot
                        tone={
                          master.runtime.authState === 'TRADING_READY'
                            ? 'ready'
                            : 'muted'
                        }
                      />
                      {master.runtime.authState}
                    </Badge>
                    <Badge tone="neutral">
                      {activeFollowersCount}/{followers.length} followers active
                    </Badge>
                  </>
                ) : (
                  <Badge tone="warn">No Master Account Designated</Badge>
                )}
              </div>
              <div className="text-[11px] text-ink-muted mt-0.5">
                Passively observes confirmed 2xx Carina writes placed manually in
                Master Chrome (ignoring controller-origin batches to prevent echo
                loops).
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {master && isDryRun && (
              <Button
                variant="warning"
                size="sm"
                onClick={() => setShowSim((v) => !v)}
              >
                <FlaskConical className="h-3.5 w-3.5" />
                Dry-Run Simulator
                {showSim ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </Button>
            )}
            {!master && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => setActiveTab('accounts')}
              >
                Designate Master in Accounts
              </Button>
            )}
          </div>
        </div>

        {/* Collapsible Dry-Run Simulator Bar */}
        {master && isDryRun && showSim && (
          <form
            onSubmit={handleSimulate}
            className="neo-well rounded-xl p-3 flex flex-wrap items-center gap-2 text-xs"
          >
            <span className="flex items-center gap-1 text-[11px] font-mono text-warn mr-1">
              <FlaskConical className="h-3.5 w-3.5" />
              Simulate Master Trade:
            </span>
            <select
              aria-label="Simulated event type"
              value={simType}
              onChange={(e) =>
                setSimType(e.target.value as 'BUY' | 'SELL' | 'CANCEL')
              }
              className={cn(SELECT_SURFACE, 'w-24 py-1')}
            >
              <option value="BUY">BUY</option>
              <option value="SELL">SELL</option>
              <option value="CANCEL">CANCEL</option>
            </select>
            <input
              type="text"
              value={simSymbol}
              onChange={(e) => setSimSymbol(e.target.value.toUpperCase())}
              className={cn(INPUT_SURFACE, 'w-20 font-mono uppercase py-1')}
              placeholder="BBCA"
            />
            <input
              type="number"
              value={simPrice}
              onChange={(e) => setSimPrice(e.target.value)}
              className={cn(INPUT_SURFACE, 'w-24 font-mono py-1')}
              placeholder="Price"
            />
            <input
              type="number"
              value={simLots}
              onChange={(e) => setSimLots(e.target.value)}
              className={cn(INPUT_SURFACE, 'w-16 font-mono py-1')}
              placeholder="Lots"
            />
            <label className="flex items-center gap-1.5 text-[11px] text-ink-secondary cursor-pointer">
              <input
                type="checkbox"
                checked={simExecMaster}
                onChange={(e) => setSimExecMaster(e.target.checked)}
                className="accent-accent"
              />
              Fill on Master too
            </label>
            <Button
              type="submit"
              variant="warning"
              size="xs"
              loading={Boolean(busyIds['simulate-master'])}
            >
              {busyIds['simulate-master'] ? 'Simulating…' : 'Simulate Event'}
            </Button>
          </form>
        )}
      </Panel>

      {/* Pending Mirror Approval Queue */}
      {pendingProposals.length > 0 && (
        <div className="space-y-2">
          <div className="text-[11px] font-semibold text-accent uppercase tracking-wider">
            Pending Mirror Approval Queue ({pendingProposals.length})
          </div>
          {pendingProposals.map((prop) => (
            <ProposalCard
              key={prop.id}
              proposal={prop}
              busy={Boolean(busyIds[`copy-approve-${prop.id}`])}
              onApprove={() => void approveCopyProposal(prop.id)}
              onReject={() => void rejectCopyProposal(prop.id)}
            />
          ))}
        </div>
      )}

      {/* Follower Mapping Matrix */}
      <Panel className="overflow-hidden">
        <PanelHeader
          icon={<Users className="h-4 w-4 text-accent" />}
          title={`Follower Mirror Configuration (${followers.length} Follower Profiles)`}
        />

        {!master || followers.length === 0 ? (
          <EmptyState
            icon={<Users className="h-5 w-5" />}
            title="Configure Master & Follower Accounts"
            description="Designate 1 Master account and at least 1 Follower account in Accounts & Profiles to enable copy-trading rules."
            action={
              <Button
                variant="primary"
                size="sm"
                onClick={() => setActiveTab('accounts')}
              >
                Open Accounts &amp; Profiles
              </Button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-surface-subtle text-[10px] uppercase tracking-wider text-ink-muted border-b border-border-hairline">
                <tr>
                  <th className="px-4 py-2.5">Follower Account</th>
                  <th className="px-2 py-2.5">Execution Mode</th>
                  <th className="px-2 py-2.5">Sizing Strategy</th>
                  <th className="px-2 py-2.5">Ratio</th>
                  <th className="px-2 py-2.5">Events</th>
                  <th className="px-2 py-2.5">Symbol Filter</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-hairline">
                {followers.map((f) => (
                  <FollowerRuleRow
                    key={f.id}
                    master={master}
                    follower={f}
                    existingRule={ruleByFollower.get(f.id)}
                    onSave={upsertCopyRule}
                    onDelete={deleteCopyRule}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {/* Mirrored Trade Audit Feed */}
      <Panel className="overflow-hidden">
        <PanelHeader title={`Copy-Trade Audit Feed (${copyAuditLog.length})`} />

        {copyAuditLog.length === 0 ? (
          <div className="p-6 text-center text-xs text-ink-muted">
            No mirrored executions yet.
          </div>
        ) : (
          <div className="divide-y divide-border-hairline max-h-80 overflow-y-auto">
            {copyAuditLog.map((entry) => (
              <div
                key={entry.id}
                className="px-4 py-3 bg-surface hover:bg-surface-elevated/50 text-xs space-y-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
                  <div className="flex items-center gap-2">
                    <Badge tone="accent">{entry.mode}</Badge>
                    <span className="font-bold text-ink">
                      {entry.masterEvent.eventType} {entry.masterEvent.symbol}
                    </span>
                    <span className="text-ink-secondary">
                      {entry.masterEvent.lots} lots @{' '}
                      {formatIdr(entry.masterEvent.price)}
                    </span>
                  </div>
                  <span className="text-[11px] text-ink-muted tabular-nums">
                    {new Date(entry.createdAt).toLocaleTimeString('id-ID')}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
                  {entry.results.map((r) => (
                    <Badge
                      key={r.followerAccountId}
                      tone={
                        r.status === 'FAILED'
                          ? 'sell'
                          : r.status === 'SKIPPED'
                            ? 'neutral'
                            : 'buy'
                      }
                    >
                      {r.followerAccountLabel}: {r.status}
                      {r.lots > 0 ? ` (${r.lots} lots)` : ''}
                      {r.error ? ` · ${r.error}` : ''}
                    </Badge>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
