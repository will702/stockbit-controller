import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  FlaskConical,
  Link2,
  Play,
  Radio,
  Search,
  ShieldCheck,
  Square,
  Trash2,
} from 'lucide-react';
import {
  ENDPOINT_ACTION_CATALOG,
  isReadEndpointAction,
  type CapturedNetworkEvent,
  type EndpointAction,
  type HttpMethod,
} from '@stockbit-controller/shared';
import { cn } from '../lib/cn';
import { apiFetch } from '../lib/api';
import { useControllerStore } from '../stores/useControllerStore';
import { Badge, type BadgeTone } from './ui/Badge';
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
import { SegmentedControl } from './ui/SegmentedControl';

type InspectorSubTab = 'bind' | 'response' | 'request';

function methodBadgeTone(method: string): BadgeTone {
  switch (method.toUpperCase()) {
    case 'GET':
      return 'buy';
    case 'POST':
      return 'accent';
    case 'PUT':
    case 'PATCH':
      return 'warn';
    case 'DELETE':
      return 'sell';
    default:
      return 'neutral';
  }
}

/** Passive Chrome traffic inspector, payload scrubber, and 14-endpoint live binding matrix. */
export function EndpointInspector() {
  const accounts = useControllerStore((s) => s.accounts);
  const bindings = useControllerStore((s) => s.bindings);
  const system = useControllerStore((s) => s.system);
  const capturedEvents = useControllerStore((s) => s.capturedEvents);
  const setRecording = useControllerStore((s) => s.setRecording);
  const clearCaptures = useControllerStore((s) => s.clearCaptures);
  const saveBinding = useControllerStore((s) => s.saveBinding);
  const deleteBinding = useControllerStore((s) => s.deleteBinding);
  const testReadEndpoint = useControllerStore((s) => s.testReadEndpoint);
  const pushToast = useControllerStore((s) => s.pushToast);

  const openAccounts = accounts.filter((a) => a.runtime.browserOpen);
  const [targetAccountId, setTargetAccountId] = useState<string>('');
  const [hostFilter, setHostFilter] = useState<'ALL' | 'exodus' | 'carina'>('ALL');
  const [methodFilter, setMethodFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<InspectorSubTab>('bind');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Bind form state
  const [bindAction, setBindAction] =
    useState<EndpointAction>('exodus.orderbook');
  const [bindHost, setBindHost] = useState('exodus.stockbit.com');
  const [bindMethod, setBindMethod] = useState<HttpMethod>('GET');
  const [bindUrlTemplate, setBindUrlTemplate] = useState('');
  const [bindBodyTemplateText, setBindBodyTemplateText] = useState('');
  const [bindNotes, setBindNotes] = useState('');
  const [savingBinding, setSavingBinding] = useState(false);

  // Read-only GET tester state
  const [testSymbol, setTestSymbol] = useState('BBCA');
  const [testingAction, setTestingAction] = useState<EndpointAction | null>(
    null,
  );
  const [testResult, setTestResult] = useState<{
    action: EndpointAction;
    status: number;
    ok: boolean;
    latencyMs: number;
    url: string;
    dataRedacted: unknown;
  } | null>(null);

  useEffect(() => {
    if (!targetAccountId && accounts.length > 0) {
      const preferred =
        openAccounts.find((a) => a.isMaster) ?? openAccounts[0] ?? accounts[0];
      if (preferred) setTargetAccountId(preferred.id);
    }
  }, [accounts, openAccounts, targetAccountId]);

  const targetAccount = accounts.find((a) => a.id === targetAccountId) ?? null;
  const isRecording = Boolean(targetAccount?.runtime.recording);

  const filteredEvents = useMemo(() => {
    return capturedEvents.filter((ev) => {
      if (hostFilter === 'exodus' && !ev.host.includes('exodus')) return false;
      if (hostFilter === 'carina' && !ev.host.includes('carina')) return false;
      if (methodFilter !== 'ALL' && ev.method !== methodFilter) return false;
      if (
        searchQuery.trim() &&
        !`${ev.host}${ev.path}`
          .toLowerCase()
          .includes(searchQuery.trim().toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }, [capturedEvents, hostFilter, methodFilter, searchQuery]);

  const selectedEvent: CapturedNetworkEvent | null = useMemo(
    () =>
      filteredEvents.find((e) => e.id === selectedEventId) ??
      filteredEvents[0] ??
      null,
    [filteredEvents, selectedEventId],
  );

  const loadCaptureIntoBindForm = (ev: CapturedNetworkEvent) => {
    setSelectedEventId(ev.id);
    if (ev.suggestedAction) {
      setBindAction(ev.suggestedAction);
    }
    setBindHost(ev.host);
    const m = ev.method.toUpperCase();
    if (
      m === 'GET' ||
      m === 'POST' ||
      m === 'PUT' ||
      m === 'PATCH' ||
      m === 'DELETE'
    ) {
      setBindMethod(m);
    }
    setBindUrlTemplate(ev.path);
    setBindBodyTemplateText(
      ev.requestBodyRedacted && typeof ev.requestBodyRedacted === 'object'
        ? JSON.stringify(ev.requestBodyRedacted, null, 2)
        : '',
    );
    setBindNotes(`Captured from ${ev.accountLabel} (${ev.status ?? 'n/a'})`);
  };

  const handleCopyJson = async (key: string, value: unknown) => {
    const text =
      typeof value === 'string' ? value : JSON.stringify(value, null, 2);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      pushToast({ level: 'warning', title: 'Clipboard write blocked' });
    }
  };

  const handleSaveBinding = async (e: FormEvent) => {
    e.preventDefault();
    if (!bindHost.trim() || !bindUrlTemplate.trim()) return;

    let bodyTemplate: Record<string, unknown> | null = null;
    if (bindBodyTemplateText.trim()) {
      try {
        const parsed = JSON.parse(bindBodyTemplateText);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          bodyTemplate = parsed as Record<string, unknown>;
        } else {
          pushToast({
            level: 'error',
            title: 'Invalid Body Template',
            detail: 'Body template must be a JSON object.',
          });
          return;
        }
      } catch (err) {
        pushToast({
          level: 'error',
          title: 'Invalid JSON in Body Template',
          detail: err instanceof Error ? err.message : String(err),
        });
        return;
      }
    }

    setSavingBinding(true);
    try {
      await saveBinding(bindAction, {
        host: bindHost.trim(),
        method: bindMethod,
        urlTemplate: bindUrlTemplate.trim(),
        requiredHeaders: selectedEvent?.requestHeaderNames.includes(
          'authorization',
        )
          ? ['authorization']
          : [],
        bodyTemplate,
        responsePathHints: {},
        sampleStatus: selectedEvent?.status ?? null,
        verifiedAt:
          selectedEvent?.status &&
          selectedEvent.status >= 200 &&
          selectedEvent.status < 300
            ? new Date().toISOString()
            : null,
        notes: bindNotes.trim(),
      });
    } finally {
      setSavingBinding(false);
    }
  };

  const handleExportRedacted = async () => {
    try {
      const payload = await apiFetch<unknown>('/api/inspector/export');
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `stockbit-endpoints-redacted-${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      pushToast({
        level: 'error',
        title: 'Export failed',
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleTestRead = async (action: EndpointAction) => {
    const activeAcct =
      openAccounts.find((a) => a.id === targetAccountId) ?? openAccounts[0];
    if (!activeAcct) {
      pushToast({
        level: 'warning',
        title: 'No Open Chrome Window',
        detail:
          'Launch and log into at least one Chrome profile to test read endpoints.',
      });
      return;
    }
    setTestingAction(action);
    try {
      const res = await testReadEndpoint(action, activeAcct.id, {
        symbol: testSymbol.trim().toUpperCase() || 'BBCA',
        query: testSymbol.trim().toUpperCase() || 'BBCA',
      });
      setTestResult(res);
    } finally {
      setTestingAction(null);
    }
  };

  const bindingByAction = useMemo(
    () => new Map(bindings.map((b) => [b.action, b])),
    [bindings],
  );

  const boundReadCount = ENDPOINT_ACTION_CATALOG.filter(
    (i) => isReadEndpointAction(i.action) && bindingByAction.has(i.action),
  ).length;
  const totalReadCount = ENDPOINT_ACTION_CATALOG.filter((i) =>
    isReadEndpointAction(i.action),
  ).length;
  const boundWriteCount = ENDPOINT_ACTION_CATALOG.filter(
    (i) => !isReadEndpointAction(i.action) && bindingByAction.has(i.action),
  ).length;
  const totalWriteCount = ENDPOINT_ACTION_CATALOG.length - totalReadCount;
  const progressPct = Math.round(
    (bindings.length / ENDPOINT_ACTION_CATALOG.length) * 100,
  );

  return (
    <div className="space-y-4">
      {/* Live Endpoint Readiness Strip */}
      <Panel className="p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="text-xs font-semibold text-ink">
              Endpoint Registry Readiness ({bindings.length}/
              {ENDPOINT_ACTION_CATALOG.length} Bound)
            </span>
            <Badge tone="buy">
              Read {boundReadCount}/{totalReadCount}
            </Badge>
            <Badge tone="accent">
              Write {boundWriteCount}/{totalWriteCount}
            </Badge>
          </div>
          <Badge tone={system?.liveExecutionUnlocked ? 'buy' : 'warn'}>
            <ShieldCheck className="h-3 w-3" />
            {system?.liveExecutionUnlocked
              ? 'Live Execution Unlocked'
              : 'Bind Core Buy & Sell to Unlock Live'}
          </Badge>
        </div>
        <div className="neo-well h-2 w-full rounded-full overflow-hidden">
          <div
            className="h-full bg-buy-solid transition-[width] duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </Panel>

      {/* Capture Controls Bar */}
      <Panel className="p-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Target Chrome profile for capture"
            value={targetAccountId}
            onChange={(e) => setTargetAccountId(e.target.value)}
            className={cn(SELECT_SURFACE, 'w-44')}
          >
            {accounts.length === 0 && <option value="">No accounts</option>}
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label} {a.runtime.browserOpen ? '(Open)' : '(Closed)'}
              </option>
            ))}
          </select>

          <Button
            variant={isRecording ? 'sell' : 'buy'}
            size="sm"
            disabled={!targetAccount}
            onClick={() =>
              targetAccount && void setRecording(targetAccount.id, !isRecording)
            }
          >
            {isRecording ? (
              <>
                <Square className="h-3.5 w-3.5" />
                Stop Capture
              </>
            ) : (
              <>
                <Radio className="h-3.5 w-3.5" />
                Start Passive Capture
              </>
            )}
          </Button>

          <span className="text-[11px] text-ink-muted hidden 2xl:inline">
            Tokens, cookies, &amp; PINs are auto-redacted.
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by host"
            value={hostFilter}
            onChange={(e) =>
              setHostFilter(e.target.value as 'ALL' | 'exodus' | 'carina')
            }
            className={cn(SELECT_SURFACE, 'w-36')}
          >
            <option value="ALL">All Hosts</option>
            <option value="exodus">exodus.stockbit.com</option>
            <option value="carina">carina.stockbit.com</option>
          </select>

          <select
            aria-label="Filter by HTTP method"
            value={methodFilter}
            onChange={(e) => setMethodFilter(e.target.value)}
            className={cn(SELECT_SURFACE, 'w-28')}
          >
            <option value="ALL">All Methods</option>
            <option value="GET">GET</option>
            <option value="POST">POST</option>
            <option value="PUT">PUT</option>
            <option value="DELETE">DELETE</option>
          </select>

          <div className="relative">
            <Search className="h-3.5 w-3.5 text-ink-muted absolute left-2.5 top-2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter path…"
              className={cn(INPUT_SURFACE, 'w-40 pl-8')}
            />
          </div>

          <ConfirmButton
            variant="neutral"
            size="sm"
            confirmLabel="Clear All?"
            disabled={capturedEvents.length === 0}
            onConfirm={() => clearCaptures()}
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear
          </ConfirmButton>

          <Button
            variant="secondary"
            size="sm"
            onClick={() => void handleExportRedacted()}
          >
            <Download className="h-3.5 w-3.5 text-accent" />
            Export JSON
          </Button>
        </div>
      </Panel>

      {/* Split Pane: Live Stream + Tabbed Inspector & Binder */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Captured Stream */}
        <Panel className="lg:col-span-5 flex flex-col h-[520px] overflow-hidden">
          <PanelHeader
            title={`Captured Traffic (${filteredEvents.length})`}
            actions={
              isRecording ? (
                <Badge tone="sell" className="animate-pulse">
                  ● LISTENING IN CHROME
                </Badge>
              ) : undefined
            }
          />

          <div className="flex-1 overflow-y-auto divide-y divide-border-hairline">
            {filteredEvents.length === 0 ? (
              <EmptyState
                icon={<Radio className="h-5 w-5" />}
                title="No Captured Requests Yet"
                description="Click Start Passive Capture, then browse orderbook, portfolio, or RDN balance in Chrome to auto-discover Stockbit API paths."
              />
            ) : (
              filteredEvents.map((ev) => {
                const active = selectedEvent?.id === ev.id;
                return (
                  <button
                    type="button"
                    key={ev.id}
                    onClick={() => loadCaptureIntoBindForm(ev)}
                    className={cn(
                      'w-full text-left px-3.5 py-2.5 transition-colors cursor-pointer',
                      active
                        ? 'bg-accent/10 ring-1 ring-inset ring-accent/35'
                        : 'hover:bg-surface-elevated/60',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Badge tone={methodBadgeTone(ev.method)}>
                          {ev.method}
                        </Badge>
                        <span
                          className={cn(
                            'text-[10px]',
                            ev.status && ev.status < 300
                              ? 'text-buy'
                              : 'text-warn',
                          )}
                        >
                          {ev.status ?? '—'}
                        </span>
                        <span className="text-ink-muted truncate">{ev.host}</span>
                      </div>
                      <span className="text-[10px] text-ink-muted shrink-0 tabular-nums">
                        {ev.latencyMs}ms
                      </span>
                    </div>
                    <div className="mt-1 font-mono text-xs text-ink truncate">
                      {ev.path}
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 text-[10px]">
                      <span className="text-ink-muted">{ev.accountLabel}</span>
                      {ev.suggestedAction && (
                        <Badge tone="accent">→ {ev.suggestedAction}</Badge>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </Panel>

        {/* Right: Tabbed Payload Inspector & Endpoint Binder */}
        <Panel className="lg:col-span-7 flex flex-col h-[520px] overflow-hidden">
          <div className="border-b border-border-hairline px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
            <SegmentedControl<InspectorSubTab>
              size="xs"
              value={inspectorTab}
              onChange={setInspectorTab}
              options={[
                { value: 'bind', label: 'Bind Endpoint' },
                { value: 'response', label: 'Response JSON' },
                { value: 'request', label: 'Request JSON' },
              ]}
            />
            {selectedEvent && (
              <span className="font-mono text-[11px] text-ink-muted truncate max-w-xs">
                {selectedEvent.method} {selectedEvent.host}
              </span>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
            {selectedEvent && (
              <div className="neo-well rounded-xl p-3 font-mono text-[11px] space-y-1">
                <div className="text-ink-muted">
                  URL:{' '}
                  <span className="text-ink break-all">{selectedEvent.url}</span>
                </div>
                <div className="text-ink-muted">
                  Header Names:{' '}
                  <span className="text-ink-secondary">
                    {selectedEvent.requestHeaderNames.join(', ') || 'none'}
                  </span>
                </div>
              </div>
            )}

            {inspectorTab === 'bind' && (
              <form
                onSubmit={handleSaveBinding}
                className="neo-well rounded-xl p-3.5 space-y-3"
              >
                <div className="flex items-center gap-1.5 font-semibold text-ink">
                  <Link2 className="h-3.5 w-3.5 text-accent" />
                  Save Endpoint Binding to Registry
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] text-ink-secondary mb-1">
                      Standard Action
                    </label>
                    <select
                      value={bindAction}
                      onChange={(e) => {
                        const act = e.target.value as EndpointAction;
                        setBindAction(act);
                        const cat = ENDPOINT_ACTION_CATALOG.find(
                          (c) => c.action === act,
                        );
                        if (cat) {
                          setBindMethod(cat.defaultMethod);
                          setBindHost(
                            cat.domain === 'exodus'
                              ? 'exodus.stockbit.com'
                              : 'carina.stockbit.com',
                          );
                        }
                      }}
                      className={cn(SELECT_CLASS, 'font-mono text-[11px]')}
                    >
                      {ENDPOINT_ACTION_CATALOG.map((item) => (
                        <option key={item.action} value={item.action}>
                          [{item.category}] {item.action}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] text-ink-secondary mb-1">
                      Method
                    </label>
                    <select
                      value={bindMethod}
                      onChange={(e) =>
                        setBindMethod(e.target.value as HttpMethod)
                      }
                      className={cn(SELECT_CLASS, 'font-mono text-[11px]')}
                    >
                      <option value="GET">GET</option>
                      <option value="POST">POST</option>
                      <option value="PUT">PUT</option>
                      <option value="PATCH">PATCH</option>
                      <option value="DELETE">DELETE</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] text-ink-secondary mb-1">
                      Host
                    </label>
                    <input
                      type="text"
                      required
                      value={bindHost}
                      onChange={(e) => setBindHost(e.target.value)}
                      className={cn(INPUT_CLASS, 'font-mono text-[11px]')}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] text-ink-secondary mb-1">
                    URL Path Template (use {'{symbol}'} or {'{orderId}'}{' '}
                    placeholders)
                  </label>
                  <input
                    type="text"
                    required
                    value={bindUrlTemplate}
                    onChange={(e) => setBindUrlTemplate(e.target.value)}
                    placeholder="/orderbook/{symbol}"
                    className={cn(INPUT_CLASS, 'font-mono text-[11px]')}
                  />
                </div>

                {bindMethod !== 'GET' && (
                  <div>
                    <label className="block text-[11px] text-ink-secondary mb-1">
                      Body Template JSON (optional)
                    </label>
                    <textarea
                      rows={4}
                      value={bindBodyTemplateText}
                      onChange={(e) => setBindBodyTemplateText(e.target.value)}
                      placeholder='{ "symbol": "{symbol}", "price": "{price}", "lot": "{lots}" }'
                      className={cn(INPUT_CLASS, 'font-mono text-[11px] p-2')}
                    />
                  </div>
                )}

                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="text"
                    value={bindNotes}
                    onChange={(e) => setBindNotes(e.target.value)}
                    placeholder="Optional verification note…"
                    className={cn(INPUT_SURFACE, 'flex-1 text-[11px]')}
                  />
                  <Button
                    type="submit"
                    variant="primary"
                    loading={savingBinding}
                    disabled={!bindUrlTemplate.trim()}
                  >
                    {savingBinding ? 'Saving…' : 'Save Binding'}
                  </Button>
                </div>
              </form>
            )}

            {inspectorTab === 'response' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-ink-secondary">
                    Response Body (Redacted)
                  </span>
                  {selectedEvent && (
                    <Button
                      variant="secondary"
                      size="xs"
                      onClick={() =>
                        void handleCopyJson(
                          'resp',
                          selectedEvent.responseBodyRedacted,
                        )
                      }
                    >
                      {copiedKey === 'resp' ? (
                        <>
                          <Check className="h-3 w-3 text-buy" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          Copy JSON
                        </>
                      )}
                    </Button>
                  )}
                </div>
                {selectedEvent ? (
                  <pre className="neo-well rounded-xl p-3.5 text-[11px] font-mono text-buy overflow-x-auto max-h-[340px]">
                    {typeof selectedEvent.responseBodyRedacted === 'string'
                      ? selectedEvent.responseBodyRedacted
                      : JSON.stringify(
                          selectedEvent.responseBodyRedacted,
                          null,
                          2,
                        )}
                  </pre>
                ) : (
                  <div className="text-ink-muted py-12 text-center">
                    Select a captured request on the left to inspect its
                    response JSON.
                  </div>
                )}
              </div>
            )}

            {inspectorTab === 'request' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-ink-secondary">
                    Request Body (Redacted)
                  </span>
                  {selectedEvent?.requestBodyRedacted !== null &&
                    selectedEvent && (
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={() =>
                          void handleCopyJson(
                            'req',
                            selectedEvent.requestBodyRedacted,
                          )
                        }
                      >
                        {copiedKey === 'req' ? (
                          <>
                            <Check className="h-3 w-3 text-buy" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            Copy JSON
                          </>
                        )}
                      </Button>
                    )}
                </div>
                {selectedEvent?.requestBodyRedacted !== null &&
                selectedEvent ? (
                  <pre className="neo-well rounded-xl p-3.5 text-[11px] font-mono text-accent overflow-x-auto max-h-[340px]">
                    {JSON.stringify(selectedEvent.requestBodyRedacted, null, 2)}
                  </pre>
                ) : (
                  <div className="text-ink-muted py-12 text-center">
                    {selectedEvent
                      ? 'This request has no JSON request body.'
                      : 'Select a captured request on the left to inspect its request payload.'}
                  </div>
                )}
              </div>
            )}
          </div>
        </Panel>
      </div>

      {/* Registry Matrix + Read-Only In-Page Tester */}
      <Panel className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-ink">
              Stockbit Endpoint Registry Matrix ({bindings.length}/14 Bound)
            </h3>
            <p className="text-xs text-ink-muted mt-0.5">
              Verify read-only{' '}
              <code className="font-mono text-buy">GET</code> endpoints inside
              Chrome. Bound write endpoints power LIVE order, amend, cancel, and
              Auto-Order execution.
            </p>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="text-ink-muted">Test {'{symbol}'}:</span>
            <input
              type="text"
              value={testSymbol}
              onChange={(e) => setTestSymbol(e.target.value.toUpperCase())}
              className={cn(INPUT_SURFACE, 'w-24 font-mono uppercase')}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {ENDPOINT_ACTION_CATALOG.map((item) => {
            const bound = bindingByAction.get(item.action);
            const isRead = isReadEndpointAction(item.action);
            return (
              <div
                key={item.action}
                className="neo-well rounded-xl p-3 flex items-start justify-between gap-3 text-xs"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <Badge tone={isRead ? 'buy' : 'warn'}>
                      {item.category}
                    </Badge>
                    <span className="font-mono font-semibold text-ink">
                      {item.action}
                    </span>
                    {bound?.verifiedAt && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] text-buy font-mono">
                        <CheckCircle2 className="h-3 w-3" />
                        {bound.sampleStatus ?? 200}
                      </span>
                    )}
                  </div>

                  {bound ? (
                    <div className="font-mono text-[11px] text-accent truncate">
                      {bound.method} https://{bound.host}
                      {bound.urlTemplate}
                    </div>
                  ) : (
                    <div className="text-[11px] text-ink-muted">
                      {item.description}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {bound && isRead && bound.method === 'GET' && (
                    <Button
                      variant="secondary"
                      size="xs"
                      loading={testingAction === item.action}
                      onClick={() => void handleTestRead(item.action)}
                      className="border-buy/40 bg-buy/10 text-buy hover:bg-buy/20"
                    >
                      <Play className="h-3 w-3" />
                      Test Read
                    </Button>
                  )}
                  {bound && !isRead && (
                    <Badge tone={bound.verifiedAt ? 'buy' : 'accent'}>
                      LIVE WRITE
                    </Badge>
                  )}
                  {bound && (
                    <ConfirmButton
                      iconOnly
                      size="xs"
                      confirmLabel="Unbind?"
                      title={`Unbind ${item.action}`}
                      onConfirm={() => deleteBinding(item.action)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </ConfirmButton>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {testResult && (
          <div className="neo-well rounded-xl border-buy/35 p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
              <span className="flex items-center gap-1.5 text-buy font-semibold">
                <FlaskConical className="h-3.5 w-3.5" />
                In-Page Read Test: {testResult.action} → HTTP {testResult.status}{' '}
                ({testResult.latencyMs}ms)
              </span>
              <span className="text-ink-muted truncate max-w-md">
                {testResult.url}
              </span>
            </div>
            <pre className="text-[11px] font-mono text-ink-secondary overflow-x-auto max-h-56">
              {typeof testResult.dataRedacted === 'string'
                ? testResult.dataRedacted
                : JSON.stringify(testResult.dataRedacted, null, 2)}
            </pre>
          </div>
        )}
      </Panel>
    </div>
  );
}
