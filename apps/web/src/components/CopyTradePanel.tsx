import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Check,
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
import { useControllerStore } from '../stores/useControllerStore';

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

  useEffect(() => {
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

  return (
    <div className="rounded-lg border border-sky-500/40 bg-[#101824] p-3.5 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-mono text-xs">
          <span
            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
              ev.eventType === 'BUY'
                ? 'bg-emerald-500/20 text-emerald-300'
                : ev.eventType === 'SELL'
                  ? 'bg-rose-500/20 text-rose-300'
                  : 'bg-amber-500/20 text-amber-300'
            }`}
          >
            MASTER {ev.eventType}
          </span>
          <span className="font-bold text-zinc-100">{ev.symbol}</span>
          {ev.eventType !== 'CANCEL' && (
            <span className="text-zinc-300">
              {ev.lots} lots @ Rp {ev.price.toLocaleString('id-ID')}
            </span>
          )}
          <span className="text-[10px] text-zinc-400">
            from {ev.masterAccountLabel} ({ev.source})
          </span>
        </div>

        <span className="font-mono text-[11px] text-amber-300 tabular-nums">
          {secondsLeft}s TTL
        </span>
      </div>

      <div className="flex flex-wrap gap-1.5 text-[11px] font-mono">
        {proposal.legs.map((leg) => (
          <span
            key={leg.followerAccountId}
            className={`rounded border px-2 py-0.5 ${
              leg.eligible
                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
                : 'border-[#273042] bg-[#0b0e14] text-zinc-500'
            }`}
          >
            {leg.followerAccountLabel}:{' '}
            {leg.eligible ? `${leg.lots} lots` : leg.skipReason ?? 'Skipped'}
          </span>
        ))}
      </div>

      <div className="flex justify-end gap-2">
        <button
          onClick={onReject}
          className="flex items-center gap-1 rounded border border-[#2a3447] bg-[#171c26] hover:bg-rose-500/20 hover:text-rose-300 px-3 py-1.5 text-xs text-zinc-300 cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
          Reject
        </button>
        <button
          disabled={busy || secondsLeft <= 0 || eligibleLegs.length === 0}
          onClick={onApprove}
          className="flex items-center gap-1.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
        >
          <Check className="h-3.5 w-3.5" />
          {busy
            ? 'Mirroring...'
            : `Approve & Mirror (${eligibleLegs.length} accs)`}
        </button>
      </div>
    </div>
  );
}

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
  const [mirrorBuys, setMirrorBuys] = useState(existingRule?.mirrorBuys ?? true);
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

  const parseTickers = (raw: string) =>
    raw
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter((s) => /^[A-Z0-9-]{2,10}$/.test(s));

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

  return (
    <tr className="bg-[#0d1016] text-xs">
      <td className="px-3 py-2.5">
        <label className="flex items-center gap-2 cursor-pointer font-medium text-zinc-100">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="accent-emerald-500"
          />
          <span>{follower.label}</span>
        </label>
      </td>
      <td className="px-2 py-2.5">
        <select
          value={mode}
          onChange={(e) => setMode(e.target.value as CopyTradeMode)}
          className="rounded border border-[#273042] bg-[#090b0f] px-2 py-1 text-[11px] text-zinc-100"
        >
          <option value="CONFIRM_QUEUE">Confirm Queue (15s)</option>
          <option value="AUTO_MIRROR">Auto-Mirror</option>
        </select>
      </td>
      <td className="px-2 py-2.5">
        <select
          value={sizingStrategy}
          onChange={(e) =>
            setSizingStrategy(e.target.value as CopySizingStrategy)
          }
          className="rounded border border-[#273042] bg-[#090b0f] px-2 py-1 text-[11px] text-zinc-100"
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
          step="0.1"
          min="0.05"
          max="20"
          value={ratio}
          onChange={(e) => setRatio(e.target.value)}
          className="w-16 rounded border border-[#273042] bg-[#090b0f] px-2 py-1 font-mono text-[11px] text-zinc-100 text-right"
        />
      </td>
      <td className="px-2 py-2.5">
        <div className="flex flex-wrap gap-2 text-[11px] text-zinc-300">
          <label className="flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={mirrorBuys}
              onChange={(e) => setMirrorBuys(e.target.checked)}
              className="accent-sky-500"
            />
            Buy
          </label>
          <label className="flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={mirrorSells}
              onChange={(e) => setMirrorSells(e.target.checked)}
              className="accent-sky-500"
            />
            Sell
          </label>
          <label className="flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={mirrorCancels}
              onChange={(e) => setMirrorCancels(e.target.checked)}
              className="accent-sky-500"
            />
            Cancel
          </label>
          <label className="flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={mirrorAutoOrders}
              onChange={(e) => setMirrorAutoOrders(e.target.checked)}
              className="accent-sky-500"
            />
            Auto-Order
          </label>
        </div>
      </td>
      <td className="px-2 py-2.5">
        <div className="flex gap-1.5">
          <input
            type="text"
            value={allowText}
            onChange={(e) => setAllowText(e.target.value)}
            placeholder="Allow: BBCA, BBRI"
            className="w-28 rounded border border-[#273042] bg-[#090b0f] px-2 py-1 font-mono text-[10px] text-zinc-200 uppercase"
          />
          <input
            type="text"
            value={blockText}
            onChange={(e) => setBlockText(e.target.value)}
            placeholder="Block: GOTO"
            className="w-28 rounded border border-[#273042] bg-[#090b0f] px-2 py-1 font-mono text-[10px] text-zinc-200 uppercase"
          />
        </div>
      </td>
      <td className="px-3 py-2.5 text-right">
        <div className="inline-flex items-center gap-1">
          <button
            onClick={() => void handleSave()}
            disabled={saving}
            className="flex items-center gap-1 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-40 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
          >
            <Save className="h-3 w-3" />
            Save
          </button>
          {existingRule && (
            <button
              onClick={() => void onDelete(existingRule.id)}
              title="Reset / Remove Rule"
              className="rounded border border-[#2a3447] bg-[#171c26] hover:text-rose-400 p-1 text-zinc-400 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </td>
    </tr>
  );
}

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
      {/* Master Header & Dry-Run Simulator */}
      <div className="rounded-lg border border-[#222938] bg-[#11151c] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs">
            <Crown className="h-4 w-4 text-sky-400" />
            <div>
              <div className="font-semibold text-zinc-100">
                Master Source:{' '}
                {master ? (
                  <span className="text-sky-300 font-mono">
                    {master.label} ({master.runtime.authState})
                  </span>
                ) : (
                  <span className="text-amber-300">No Master Account Designated</span>
                )}
              </div>
              <div className="text-[11px] text-zinc-400">
                Passively observes confirmed 2xx Carina writes placed manually in
                Master Chrome (ignoring controller-origin batches to prevent echo
                loops).
              </div>
            </div>
          </div>

          {!master && (
            <button
              onClick={() => setActiveTab('accounts')}
              className="rounded bg-sky-600 hover:bg-sky-500 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
            >
              Designate Master in Accounts
            </button>
          )}
        </div>

        {/* Dry-Run Simulator Bar */}
        {master && isDryRun && (
          <form
            onSubmit={handleSimulate}
            className="rounded border border-[#222938] bg-[#0b0e14] p-2.5 flex flex-wrap items-center gap-2 text-xs"
          >
            <span className="flex items-center gap-1 text-[11px] font-mono text-amber-300 mr-1">
              <FlaskConical className="h-3.5 w-3.5" />
              Dry-Run Master Simulator:
            </span>
            <select
              value={simType}
              onChange={(e) =>
                setSimType(e.target.value as 'BUY' | 'SELL' | 'CANCEL')
              }
              className="rounded border border-[#273042] bg-[#11151c] px-2 py-1 text-zinc-100"
            >
              <option value="BUY">BUY</option>
              <option value="SELL">SELL</option>
              <option value="CANCEL">CANCEL</option>
            </select>
            <input
              type="text"
              value={simSymbol}
              onChange={(e) => setSimSymbol(e.target.value.toUpperCase())}
              className="w-20 rounded border border-[#273042] bg-[#11151c] px-2 py-1 font-mono uppercase text-zinc-100"
              placeholder="BBCA"
            />
            <input
              type="number"
              value={simPrice}
              onChange={(e) => setSimPrice(e.target.value)}
              className="w-24 rounded border border-[#273042] bg-[#11151c] px-2 py-1 font-mono text-zinc-100"
              placeholder="Price"
            />
            <input
              type="number"
              value={simLots}
              onChange={(e) => setSimLots(e.target.value)}
              className="w-16 rounded border border-[#273042] bg-[#11151c] px-2 py-1 font-mono text-zinc-100"
              placeholder="Lots"
            />
            <label className="flex items-center gap-1.5 text-[11px] text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={simExecMaster}
                onChange={(e) => setSimExecMaster(e.target.checked)}
                className="accent-sky-500"
              />
              Fill on Master too
            </label>
            <button
              type="submit"
              disabled={Boolean(busyIds['simulate-master'])}
              className="rounded bg-amber-600 hover:bg-amber-500 disabled:opacity-40 px-3 py-1 font-semibold text-white cursor-pointer"
            >
              {busyIds['simulate-master'] ? 'Simulating...' : 'Simulate Event'}
            </button>
          </form>
        )}
      </div>

      {/* Pending Mirror Approval Queue */}
      {pendingProposals.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-semibold text-sky-300 uppercase tracking-wider">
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
      <div className="rounded-lg border border-[#222938] bg-[#11151c] overflow-hidden">
        <div className="px-3.5 py-2.5 border-b border-[#222938] flex items-center gap-2 text-xs font-semibold text-zinc-200">
          <Users className="h-4 w-4 text-sky-400" />
          Follower Mirror Configuration ({followers.length} Follower Profiles)
        </div>

        {!master || followers.length === 0 ? (
          <div className="p-8 text-center text-xs text-zinc-500">
            Configure at least 1 Master account and 1 Follower account in{' '}
            <strong>Accounts & Profiles</strong> to set up copy-trading rules.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0b0e14] text-zinc-400 border-b border-[#222938]">
                <tr>
                  <th className="px-3 py-2">Follower Account</th>
                  <th className="px-2 py-2">Execution Mode</th>
                  <th className="px-2 py-2">Sizing Strategy</th>
                  <th className="px-2 py-2">Ratio</th>
                  <th className="px-2 py-2">Events</th>
                  <th className="px-2 py-2">Symbol Filter</th>
                  <th className="px-3 py-2 text-right">Save</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1a202c]">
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
      </div>

      {/* Mirrored Trade Audit Feed */}
      <div className="rounded-lg border border-[#222938] bg-[#11151c] overflow-hidden">
        <div className="px-3.5 py-2.5 border-b border-[#222938] text-xs font-semibold text-zinc-200">
          Copy-Trade Audit Feed ({copyAuditLog.length})
        </div>

        {copyAuditLog.length === 0 ? (
          <div className="p-6 text-center text-xs text-zinc-500">
            No mirrored executions yet.
          </div>
        ) : (
          <div className="divide-y divide-[#1a202c] max-h-80 overflow-y-auto">
            {copyAuditLog.map((entry) => (
              <div key={entry.id} className="px-3.5 py-2.5 bg-[#0d1016] text-xs space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] text-sky-300">
                      {entry.mode}
                    </span>
                    <span className="font-bold text-zinc-100">
                      {entry.masterEvent.eventType} {entry.masterEvent.symbol}
                    </span>
                    <span className="text-zinc-400">
                      {entry.masterEvent.lots} lots @ Rp{' '}
                      {entry.masterEvent.price.toLocaleString('id-ID')}
                    </span>
                  </div>
                  <span className="text-[11px] text-zinc-500">
                    {new Date(entry.createdAt).toLocaleTimeString()}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
                  {entry.results.map((r) => (
                    <span
                      key={r.followerAccountId}
                      className={`rounded border px-2 py-0.5 ${
                        r.status === 'FAILED'
                          ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                          : r.status === 'SKIPPED'
                            ? 'border-[#273042] bg-[#11151c] text-zinc-500'
                            : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                      }`}
                    >
                      {r.followerAccountLabel}: {r.status}{' '}
                      {r.lots > 0 ? `(${r.lots} lots)` : ''}
                      {r.error ? ` · ${r.error}` : ''}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
