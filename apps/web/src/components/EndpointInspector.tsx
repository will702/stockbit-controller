import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Download,
  FlaskConical,
  Link2,
  Play,
  Radio,
  Search,
  ShieldAlert,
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
import { apiFetch } from '../lib/api';
import { useControllerStore } from '../stores/useControllerStore';

function methodColor(method: string): string {
  switch (method.toUpperCase()) {
    case 'GET':
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
    case 'POST':
      return 'bg-sky-500/15 text-sky-300 border-sky-500/30';
    case 'PUT':
    case 'PATCH':
      return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
    case 'DELETE':
      return 'bg-rose-500/15 text-rose-300 border-rose-500/30';
    default:
      return 'bg-zinc-800 text-zinc-300 border-zinc-700';
  }
}

export function EndpointInspector() {
  const accounts = useControllerStore((s) => s.accounts);
  const bindings = useControllerStore((s) => s.bindings);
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

  // Bind form state
  const [bindAction, setBindAction] = useState<EndpointAction>('exodus.orderbook');
  const [bindHost, setBindHost] = useState('exodus.stockbit.com');
  const [bindMethod, setBindMethod] = useState<HttpMethod>('GET');
  const [bindUrlTemplate, setBindUrlTemplate] = useState('');
  const [bindBodyTemplateText, setBindBodyTemplateText] = useState('');
  const [bindNotes, setBindNotes] = useState('');
  const [savingBinding, setSavingBinding] = useState(false);

  // Read-only GET tester state
  const [testSymbol, setTestSymbol] = useState('BBCA');
  const [testingAction, setTestingAction] = useState<EndpointAction | null>(null);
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
        !`${ev.host}${ev.path}`.toLowerCase().includes(searchQuery.trim().toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }, [capturedEvents, hostFilter, methodFilter, searchQuery]);

  const selectedEvent: CapturedNetworkEvent | null = useMemo(
    () => filteredEvents.find((e) => e.id === selectedEventId) ?? filteredEvents[0] ?? null,
    [filteredEvents, selectedEventId],
  );

  const loadCaptureIntoBindForm = (ev: CapturedNetworkEvent) => {
    setSelectedEventId(ev.id);
    if (ev.suggestedAction) {
      setBindAction(ev.suggestedAction);
    }
    setBindHost(ev.host);
    const m = ev.method.toUpperCase();
    if (m === 'GET' || m === 'POST' || m === 'PUT' || m === 'PATCH' || m === 'DELETE') {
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
        requiredHeaders: selectedEvent?.requestHeaderNames.includes('authorization')
          ? ['authorization']
          : [],
        bodyTemplate,
        responsePathHints: {},
        sampleStatus: selectedEvent?.status ?? null,
        verifiedAt:
          selectedEvent?.status && selectedEvent.status >= 200 && selectedEvent.status < 300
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
        detail: 'Launch and log into at least one Chrome profile to test read endpoints.',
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

  return (
    <div className="space-y-4">
      {/* Capture Controls Bar */}
      <div className="rounded-lg border border-[#222938] bg-[#11151c] p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={targetAccountId}
            onChange={(e) => setTargetAccountId(e.target.value)}
            className="rounded border border-[#273042] bg-[#0b0e14] px-2.5 py-1.5 text-xs text-zinc-100"
          >
            {accounts.length === 0 && <option value="">No accounts</option>}
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label} {a.runtime.browserOpen ? '(Open)' : '(Closed)'}
              </option>
            ))}
          </select>

          <button
            disabled={!targetAccount}
            onClick={() =>
              targetAccount && void setRecording(targetAccount.id, !isRecording)
            }
            className={`flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-semibold cursor-pointer disabled:opacity-40 ${
              isRecording
                ? 'bg-rose-600 hover:bg-rose-500 text-white'
                : 'bg-emerald-600 hover:bg-emerald-500 text-white'
            }`}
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
          </button>

          <div className="text-[11px] text-zinc-400 hidden sm:block">
            Authorization headers, cookies, PINs, & JWTs are auto-scrubbed before display.
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={hostFilter}
            onChange={(e) =>
              setHostFilter(e.target.value as 'ALL' | 'exodus' | 'carina')
            }
            className="rounded border border-[#273042] bg-[#0b0e14] px-2 py-1.5 text-xs text-zinc-200"
          >
            <option value="ALL">All Hosts</option>
            <option value="exodus">exodus.stockbit.com</option>
            <option value="carina">carina.stockbit.com</option>
          </select>

          <select
            value={methodFilter}
            onChange={(e) => setMethodFilter(e.target.value)}
            className="rounded border border-[#273042] bg-[#0b0e14] px-2 py-1.5 text-xs text-zinc-200"
          >
            <option value="ALL">All Methods</option>
            <option value="GET">GET</option>
            <option value="POST">POST</option>
            <option value="PUT">PUT</option>
            <option value="DELETE">DELETE</option>
          </select>

          <div className="relative">
            <Search className="h-3.5 w-3.5 text-zinc-500 absolute left-2.5 top-2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter path..."
              className="rounded border border-[#273042] bg-[#0b0e14] pl-8 pr-2.5 py-1.5 text-xs text-zinc-100 w-44"
            />
          </div>

          <button
            onClick={() => void clearCaptures()}
            className="flex items-center gap-1 rounded border border-[#273042] bg-[#171c26] hover:bg-[#202736] px-2.5 py-1.5 text-xs text-zinc-300 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Clear
          </button>

          <button
            onClick={() => void handleExportRedacted()}
            className="flex items-center gap-1.5 rounded border border-sky-500/40 bg-sky-500/15 hover:bg-sky-500/25 px-3 py-1.5 text-xs font-medium text-sky-300 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            Export Redacted JSON
          </button>
        </div>
      </div>

      {/* Split Pane: Live Stream + Details & Binder */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Captured Stream */}
        <div className="lg:col-span-5 rounded-lg border border-[#222938] bg-[#11151c] flex flex-col h-[500px]">
          <div className="px-3 py-2 border-b border-[#222938] flex items-center justify-between text-xs">
            <span className="font-semibold text-zinc-200">
              Captured Traffic ({filteredEvents.length})
            </span>
            {isRecording && (
              <span className="text-[10px] font-mono text-rose-300 animate-pulse">
                ● LISTENING IN CHROME
              </span>
            )}
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[#1a202c]">
            {filteredEvents.length === 0 ? (
              <div className="p-6 text-center text-xs text-zinc-500">
                Click <strong>Start Passive Capture</strong>, then browse orderbook,
                portfolio, RDN balance, or place a test/cancelled order in Chrome to
                capture real Stockbit API paths.
              </div>
            ) : (
              filteredEvents.map((ev) => {
                const active = selectedEvent?.id === ev.id;
                return (
                  <button
                    key={ev.id}
                    onClick={() => loadCaptureIntoBindForm(ev)}
                    className={`w-full text-left px-3 py-2 transition-colors cursor-pointer ${
                      active ? 'bg-[#1a2232]' : 'hover:bg-[#151a24]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${methodColor(ev.method)}`}
                        >
                          {ev.method}
                        </span>
                        <span
                          className={`text-[10px] ${
                            ev.status && ev.status < 300
                              ? 'text-emerald-400'
                              : 'text-amber-300'
                          }`}
                        >
                          {ev.status ?? '—'}
                        </span>
                        <span className="text-zinc-400 truncate">{ev.host}</span>
                      </div>
                      <span className="text-[10px] text-zinc-500 shrink-0 tabular-nums">
                        {ev.latencyMs}ms
                      </span>
                    </div>
                    <div className="mt-1 font-mono text-xs text-zinc-200 truncate">
                      {ev.path}
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 text-[10px]">
                      <span className="text-zinc-500">{ev.accountLabel}</span>
                      {ev.suggestedAction && (
                        <span className="rounded bg-sky-500/15 border border-sky-500/30 px-1.5 py-0.2 text-sky-300 font-mono">
                          → {ev.suggestedAction}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Request/Response Inspector + Bind Form */}
        <div className="lg:col-span-7 rounded-lg border border-[#222938] bg-[#11151c] flex flex-col h-[500px]">
          <div className="px-3 py-2 border-b border-[#222938] flex items-center justify-between text-xs">
            <span className="font-semibold text-zinc-200">
              Payload Inspector & Endpoint Binder
            </span>
            {selectedEvent && (
              <span className="font-mono text-[11px] text-zinc-400 truncate max-w-sm">
                {selectedEvent.method} {selectedEvent.host}
              </span>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
            {selectedEvent && (
              <div className="space-y-2">
                <div className="rounded border border-[#222938] bg-[#0b0e14] p-2.5 font-mono text-[11px] space-y-1">
                  <div className="text-zinc-400">
                    URL: <span className="text-zinc-200 break-all">{selectedEvent.url}</span>
                  </div>
                  <div className="text-zinc-400">
                    Header Names:{' '}
                    <span className="text-zinc-300">
                      {selectedEvent.requestHeaderNames.join(', ') || 'none'}
                    </span>
                  </div>
                </div>

                {selectedEvent.requestBodyRedacted !== null && (
                  <div>
                    <div className="text-[11px] font-semibold text-zinc-400 mb-1">
                      Request Body (Redacted)
                    </div>
                    <pre className="rounded border border-[#222938] bg-[#0b0e14] p-2.5 text-[11px] font-mono text-sky-200 overflow-x-auto max-h-36">
                      {JSON.stringify(selectedEvent.requestBodyRedacted, null, 2)}
                    </pre>
                  </div>
                )}

                <div>
                  <div className="text-[11px] font-semibold text-zinc-400 mb-1">
                    Response Body (Redacted)
                  </div>
                  <pre className="rounded border border-[#222938] bg-[#0b0e14] p-2.5 text-[11px] font-mono text-emerald-200 overflow-x-auto max-h-44">
                    {typeof selectedEvent.responseBodyRedacted === 'string'
                      ? selectedEvent.responseBodyRedacted
                      : JSON.stringify(selectedEvent.responseBodyRedacted, null, 2)}
                  </pre>
                </div>
              </div>
            )}

            {/* Bind Form */}
            <form
              onSubmit={handleSaveBinding}
              className="rounded border border-[#293347] bg-[#0d1118] p-3 space-y-2.5"
            >
              <div className="flex items-center gap-1.5 font-semibold text-zinc-200">
                <Link2 className="h-3.5 w-3.5 text-sky-400" />
                Save Endpoint Binding to Registry
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">
                    Standard Action
                  </label>
                  <select
                    value={bindAction}
                    onChange={(e) => {
                      const act = e.target.value as EndpointAction;
                      setBindAction(act);
                      const cat = ENDPOINT_ACTION_CATALOG.find((c) => c.action === act);
                      if (cat) {
                        setBindMethod(cat.defaultMethod);
                        setBindHost(
                          cat.domain === 'exodus'
                            ? 'exodus.stockbit.com'
                            : 'carina.stockbit.com',
                        );
                      }
                    }}
                    className="w-full rounded border border-[#273042] bg-[#090b0f] px-2 py-1.5 font-mono text-[11px] text-zinc-100"
                  >
                    {ENDPOINT_ACTION_CATALOG.map((item) => (
                      <option key={item.action} value={item.action}>
                        [{item.category}] {item.action}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">
                    Method
                  </label>
                  <select
                    value={bindMethod}
                    onChange={(e) => setBindMethod(e.target.value as HttpMethod)}
                    className="w-full rounded border border-[#273042] bg-[#090b0f] px-2 py-1.5 font-mono text-[11px] text-zinc-100"
                  >
                    <option value="GET">GET</option>
                    <option value="POST">POST</option>
                    <option value="PUT">PUT</option>
                    <option value="PATCH">PATCH</option>
                    <option value="DELETE">DELETE</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">
                    Host
                  </label>
                  <input
                    type="text"
                    required
                    value={bindHost}
                    onChange={(e) => setBindHost(e.target.value)}
                    className="w-full rounded border border-[#273042] bg-[#090b0f] px-2 py-1.5 font-mono text-[11px] text-zinc-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">
                  URL Path Template (use {'{symbol}'} or {'{orderId}'} placeholders)
                </label>
                <input
                  type="text"
                  required
                  value={bindUrlTemplate}
                  onChange={(e) => setBindUrlTemplate(e.target.value)}
                  placeholder="/orderbook/{symbol}"
                  className="w-full rounded border border-[#273042] bg-[#090b0f] px-2.5 py-1.5 font-mono text-[11px] text-zinc-100"
                />
              </div>

              {bindMethod !== 'GET' && (
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">
                    Body Template JSON (optional)
                  </label>
                  <textarea
                    rows={3}
                    value={bindBodyTemplateText}
                    onChange={(e) => setBindBodyTemplateText(e.target.value)}
                    placeholder='{ "symbol": "{symbol}", "price": "{price}", "lot": "{lots}" }'
                    className="w-full rounded border border-[#273042] bg-[#090b0f] p-2 font-mono text-[11px] text-zinc-100"
                  />
                </div>
              )}

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={bindNotes}
                  onChange={(e) => setBindNotes(e.target.value)}
                  placeholder="Optional verification note..."
                  className="flex-1 rounded border border-[#273042] bg-[#090b0f] px-2.5 py-1.5 text-[11px] text-zinc-200"
                />
                <button
                  type="submit"
                  disabled={savingBinding || !bindUrlTemplate.trim()}
                  className="rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-40 px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
                >
                  {savingBinding ? 'Saving...' : 'Save Binding'}
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>

      {/* Registry Matrix + Read-Only In-Page Tester */}
      <div className="rounded-lg border border-[#222938] bg-[#11151c] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-zinc-100">
              Stockbit Endpoint Registry Matrix ({bindings.length}/14 Bound)
            </h3>
            <p className="text-xs text-zinc-400">
              Phase 1 supports read-only <code className="text-emerald-300">GET</code>{' '}
              verification inside Chrome. Write endpoints are stored for Phase 2–3 unlock.
            </p>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="text-zinc-400">Test {'{symbol}'}:</span>
            <input
              type="text"
              value={testSymbol}
              onChange={(e) => setTestSymbol(e.target.value.toUpperCase())}
              className="w-24 rounded border border-[#273042] bg-[#0b0e14] px-2.5 py-1 font-mono text-zinc-100 uppercase"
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
                className="rounded border border-[#222938] bg-[#0b0e14] p-2.5 flex items-start justify-between gap-3 text-xs"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-mono font-semibold ${
                        isRead
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      {item.category}
                    </span>
                    <span className="font-mono font-semibold text-zinc-100">
                      {item.action}
                    </span>
                    {bound?.verifiedAt && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] text-emerald-400 font-mono">
                        <CheckCircle2 className="h-3 w-3" />
                        {bound.sampleStatus ?? 200}
                      </span>
                    )}
                  </div>

                  {bound ? (
                    <div className="font-mono text-[11px] text-sky-300 truncate">
                      {bound.method} https://{bound.host}
                      {bound.urlTemplate}
                    </div>
                  ) : (
                    <div className="text-[11px] text-zinc-500">{item.description}</div>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {bound && isRead && bound.method === 'GET' && (
                    <button
                      onClick={() => void handleTestRead(item.action)}
                      disabled={testingAction === item.action}
                      className="flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 px-2 py-1 text-[11px] font-medium text-emerald-300 cursor-pointer"
                    >
                      <Play className="h-3 w-3" />
                      {testingAction === item.action ? '...' : 'Test Read'}
                    </button>
                  )}
                  {bound && !isRead && (
                    <span
                      title="Write endpoints stay locked in Phase 1"
                      className="inline-flex items-center gap-1 rounded border border-[#273042] bg-[#151a24] px-2 py-1 text-[10px] font-mono text-zinc-400"
                    >
                      <ShieldAlert className="h-3 w-3 text-amber-400" />
                      Phase 2
                    </span>
                  )}
                  {bound && (
                    <button
                      onClick={() => void deleteBinding(item.action)}
                      title="Unbind endpoint"
                      className="rounded p-1 text-zinc-500 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {testResult && (
          <div className="rounded border border-emerald-500/30 bg-[#0b1014] p-3 space-y-2">
            <div className="flex items-center justify-between text-xs font-mono">
              <span className="flex items-center gap-1.5 text-emerald-300 font-semibold">
                <FlaskConical className="h-3.5 w-3.5" />
                In-Page Read Test: {testResult.action} → HTTP {testResult.status} (
                {testResult.latencyMs}ms)
              </span>
              <span className="text-zinc-400 truncate max-w-md">{testResult.url}</span>
            </div>
            <pre className="text-[11px] font-mono text-zinc-200 overflow-x-auto max-h-56">
              {typeof testResult.dataRedacted === 'string'
                ? testResult.dataRedacted
                : JSON.stringify(testResult.dataRedacted, null, 2)}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}
