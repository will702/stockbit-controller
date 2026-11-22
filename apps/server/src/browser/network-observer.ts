import crypto from 'node:crypto';
import type { BrowserContext, Page, Request, Response } from 'playwright-core';
import type {
  AccountAuthState,
  AccountRuntimeStatus,
  CapturedNetworkEvent,
  EndpointAction,
} from '@stockbit-controller/shared';
import type { ControllerOriginTracker } from './page-proxy.js';
import {
  decodeJwtExpiryInMemory,
  extractSafeHeaderNames,
  redactJsonDeep,
  redactString,
  redactUrl,
} from './redaction.js';
import { isLikelyRdnEndpoint } from '../stockbit/rdn-extractor.js';

export interface InMemoryAuthMaterial {
  exodusHeaders: Record<string, string>;
  carinaHeaders: Record<string, string>;
  hostHeaders: Record<string, Record<string, string>>;
}

export interface CarinaWriteConfirmedEvent {
  accountId: string;
  accountLabel: string;
  host: string;
  path: string;
  method: string;
  requestBody: unknown;
  responseBody: unknown;
  isControllerOrigin: boolean;
}

export interface PassiveRdnReadEvent {
  accountId: string;
  accountLabel: string;
  host: string;
  path: string;
  status: number;
  responseBody: unknown;
}

interface PendingRequestMeta {
  id: string;
  startedAt: number;
  host: string;
  path: string;
  redactedUrl: string;
  method: string;
  headerNames: string[];
  requestBodyRedacted: unknown;
  isControllerOrigin: boolean;
}

const MAX_CAPTURED_EVENTS = 300;
const MAX_BODY_BYTES = 256 * 1024;
const IGNORED_EXTENSIONS = /\.(js|mjs|css|png|jpe?g|gif|svg|webp|woff2?|ttf|ico|map)(\?|$)/i;

export function suggestEndpointAction(
  host: string,
  path: string,
  method: string,
): EndpointAction | null {
  const m = method.toUpperCase();
  const p = path.toLowerCase();

  if (host.includes('exodus')) {
    if (m === 'GET' && p.includes('orderbook')) return 'exodus.orderbook';
    if (m === 'GET' && p.includes('search')) return 'exodus.search';
    if (m === 'GET' && (p.includes('quote') || p.includes('market') || p.includes('emiten'))) {
      return 'exodus.quote';
    }
  }

  if (host.includes('carina')) {
    if (m === 'GET' && p.includes('portfolio')) return 'carina.portfolio';
    if (m === 'GET' && (p.includes('cash') || p.includes('rdn') || p.includes('balance') || p.includes('buying'))) {
      return 'carina.cash';
    }
    if (m === 'GET' && p.includes('auto')) return 'carina.list_auto_orders';
    if (m === 'GET' && p.includes('order')) return 'carina.open_orders';
    if (m === 'POST' && p.includes('bracket')) return 'carina.create_bracket_order';
    if (m === 'POST' && p.includes('auto')) return 'carina.create_auto_order';
    if ((m === 'DELETE' || m === 'POST') && p.includes('auto') && p.includes('cancel')) {
      return 'carina.cancel_auto_order';
    }
    if (m === 'PUT' && p.includes('order')) return 'carina.amend_order';
    if ((m === 'DELETE' || m === 'POST') && p.includes('cancel')) {
      return 'carina.cancel_order';
    }
    if (m === 'POST' && p.includes('sell')) return 'carina.place_sell';
    if (m === 'POST' && (p.includes('buy') || p.includes('order'))) {
      return 'carina.place_buy';
    }
  }

  return null;
}

function safeParseJsonOrText(raw: string): unknown {
  if (!raw) return null;
  const clipped = raw.length > MAX_BODY_BYTES ? raw.slice(0, MAX_BODY_BYTES) : raw;
  try {
    return redactJsonDeep(JSON.parse(clipped));
  } catch {
    return redactString(clipped);
  }
}

export class NetworkObserver {
  private readonly authMaterial = new Map<string, InMemoryAuthMaterial>();
  private readonly recordingAccounts = new Set<string>();
  private readonly capturedEvents: CapturedNetworkEvent[] = [];
  private readonly attachedPages = new WeakSet<Page>();
  private carinaWriteListener: ((event: CarinaWriteConfirmedEvent) => void) | null =
    null;
  private rdnReadListener: ((event: PassiveRdnReadEvent) => void) | null = null;

  constructor(
    private readonly originTracker: ControllerOriginTracker,
    private readonly onAuthStateUpdate: (
      accountId: string,
      patch: Partial<AccountRuntimeStatus>,
    ) => void,
    private readonly onCapturedEvent: (event: CapturedNetworkEvent) => void,
    private readonly onPinLockedWarning: (accountId: string) => void,
  ) {}

  setCarinaWriteListener(
    listener: ((event: CarinaWriteConfirmedEvent) => void) | null,
  ): void {
    this.carinaWriteListener = listener;
  }

  setRdnReadListener(
    listener: ((event: PassiveRdnReadEvent) => void) | null,
  ): void {
    this.rdnReadListener = listener;
  }

  setRecording(accountId: string, enabled: boolean): void {
    if (enabled) {
      this.recordingAccounts.add(accountId);
    } else {
      this.recordingAccounts.delete(accountId);
    }
  }

  isRecording(accountId: string): boolean {
    return this.recordingAccounts.has(accountId);
  }

  getRecordingAccountIds(): string[] {
    return Array.from(this.recordingAccounts);
  }

  getCapturedEvents(): CapturedNetworkEvent[] {
    return [...this.capturedEvents];
  }

  clearCapturedEvents(): void {
    this.capturedEvents.length = 0;
  }

  clearAccountMemory(accountId: string): void {
    this.authMaterial.delete(accountId);
    this.recordingAccounts.delete(accountId);
  }

  getInMemoryHeadersForHost(
    accountId: string,
    host: string,
  ): Record<string, string> {
    const mat = this.authMaterial.get(accountId);
    if (!mat) return {};
    const hostKey = host.toLowerCase();
    const specific = mat.hostHeaders[hostKey];
    if (specific && Object.keys(specific).length > 0) {
      return { ...specific };
    }
    if (hostKey.includes('carina')) return { ...mat.carinaHeaders };
    if (hostKey.includes('exodus')) return { ...mat.exodusHeaders };
    return { ...mat.exodusHeaders };
  }

  attachToContext(
    accountId: string,
    accountLabel: string,
    context: BrowserContext,
  ): void {
    for (const page of context.pages()) {
      this.attachToPage(accountId, accountLabel, page);
    }
    context.on('page', (page) => {
      this.attachToPage(accountId, accountLabel, page);
    });
  }

  private attachToPage(
    accountId: string,
    accountLabel: string,
    page: Page,
  ): void {
    if (this.attachedPages.has(page)) return;
    this.attachedPages.add(page);

    const reqMeta = new WeakMap<Request, PendingRequestMeta>();

    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) {
        this.onAuthStateUpdate(accountId, { currentUrl: frame.url() });
      }
    });

    page.on('request', (request) => {
      let parsed: URL;
      try {
        parsed = new URL(request.url());
      } catch {
        return;
      }

      if (
        parsed.hostname !== 'stockbit.com' &&
        !parsed.hostname.endsWith('.stockbit.com')
      ) {
        return;
      }

      const resType = request.resourceType();
      if (
        resType === 'image' ||
        resType === 'media' ||
        resType === 'font' ||
        resType === 'stylesheet' ||
        resType === 'script' ||
        IGNORED_EXTENSIONS.test(parsed.pathname)
      ) {
        return;
      }

      const headers = request.headers();
      this.captureInMemoryAuthHeaders(accountId, parsed.hostname, headers);

      const isControllerOrigin = this.originTracker.consume(
        accountId,
        request.method(),
        request.url(),
      );

      let requestBodyRedacted: unknown = null;
      const postData = request.postData();
      if (postData) {
        requestBodyRedacted = safeParseJsonOrText(postData);
      }

      reqMeta.set(request, {
        id: `cap-${crypto.randomUUID().slice(0, 8)}`,
        startedAt: Date.now(),
        host: parsed.hostname,
        path: `${parsed.pathname}${parsed.search}`,
        redactedUrl: redactUrl(request.url()),
        method: request.method().toUpperCase(),
        headerNames: extractSafeHeaderNames(headers),
        requestBodyRedacted,
        isControllerOrigin,
      });
    });

    page.on('response', async (response: Response) => {
      const meta = reqMeta.get(response.request());
      if (!meta) return;

      const status = response.status();
      const latencyMs = Math.max(0, Date.now() - meta.startedAt);
      const reqHeaders = response.request().headers();
      const authHeader = reqHeaders['authorization'];

      this.updateAuthHealthFromResponse(
        accountId,
        meta.host,
        status,
        authHeader,
      );

      const isRecording = this.recordingAccounts.has(accountId);
      const isCarinaWriteConfirmed =
        status >= 200 &&
        status < 300 &&
        meta.host.includes('carina') &&
        (meta.method === 'POST' ||
          meta.method === 'PUT' ||
          meta.method === 'DELETE') &&
        Boolean(this.carinaWriteListener);
      const isPotentialRdnRead =
        status >= 200 &&
        status < 300 &&
        meta.method === 'GET' &&
        Boolean(this.rdnReadListener) &&
        isLikelyRdnEndpoint(meta.host, meta.path);

      if (!isRecording && !isCarinaWriteConfirmed && !isPotentialRdnRead) {
        return;
      }

      let responseBodyRedacted: unknown = null;
      const contentType = response.headers()['content-type'] ?? '';
      if (
        contentType.includes('json') ||
        contentType.includes('text') ||
        meta.host.includes('exodus') ||
        meta.host.includes('carina')
      ) {
        try {
          const text = await response.text();
          responseBodyRedacted = safeParseJsonOrText(text);
        } catch {
          responseBodyRedacted = null;
        }
      }

      if (isCarinaWriteConfirmed && this.carinaWriteListener) {
        try {
          this.carinaWriteListener({
            accountId,
            accountLabel,
            host: meta.host,
            path: meta.path,
            method: meta.method,
            requestBody: meta.requestBodyRedacted,
            responseBody: responseBodyRedacted,
            isControllerOrigin: meta.isControllerOrigin,
          });
        } catch {
          // Never allow downstream listeners to disrupt Playwright response processing
        }
      }

      if (
        isPotentialRdnRead &&
        this.rdnReadListener &&
        responseBodyRedacted &&
        typeof responseBodyRedacted === 'object'
      ) {
        try {
          this.rdnReadListener({
            accountId,
            accountLabel,
            host: meta.host,
            path: meta.path,
            status,
            responseBody: responseBodyRedacted,
          });
        } catch {
          // Never allow downstream listeners to disrupt Playwright response processing
        }
      }

      if (!isRecording) {
        return;
      }

      const event: CapturedNetworkEvent = {
        id: meta.id,
        accountId,
        accountLabel,
        timestamp: new Date().toISOString(),
        host: meta.host,
        path: redactUrl(`https://${meta.host}${meta.path}`).replace(
          `https://${meta.host}`,
          '',
        ),
        url: meta.redactedUrl,
        method: meta.method,
        status,
        latencyMs,
        requestHeaderNames: meta.headerNames,
        requestBodyRedacted: meta.requestBodyRedacted,
        responseBodyRedacted,
        suggestedAction: suggestEndpointAction(
          meta.host,
          meta.path,
          meta.method,
        ),
        isControllerOrigin: meta.isControllerOrigin,
      };

      this.capturedEvents.unshift(event);
      if (this.capturedEvents.length > MAX_CAPTURED_EVENTS) {
        this.capturedEvents.length = MAX_CAPTURED_EVENTS;
      }
      this.onCapturedEvent(event);
    });
  }

  private ensureMaterial(accountId: string): InMemoryAuthMaterial {
    let mat = this.authMaterial.get(accountId);
    if (!mat) {
      mat = { exodusHeaders: {}, carinaHeaders: {}, hostHeaders: {} };
      this.authMaterial.set(accountId, mat);
    }
    return mat;
  }

  private captureInMemoryAuthHeaders(
    accountId: string,
    host: string,
    headers: Record<string, string>,
  ): void {
    const auth = headers['authorization'];
    if (!auth) return;

    const mat = this.ensureMaterial(accountId);
    const preserved: Record<string, string> = { authorization: auth };
    for (const [k, v] of Object.entries(headers)) {
      const lk = k.toLowerCase();
      if (
        lk.startsWith('x-') &&
        !lk.startsWith('x-sbc-') &&
        typeof v === 'string'
      ) {
        preserved[lk] = v;
      }
    }

    const hostKey = host.toLowerCase();
    mat.hostHeaders[hostKey] = preserved;

    if (hostKey.includes('carina')) {
      mat.carinaHeaders = preserved;
    } else if (hostKey.includes('exodus')) {
      mat.exodusHeaders = preserved;
    }
  }

  private updateAuthHealthFromResponse(
    accountId: string,
    host: string,
    status: number,
    authHeader: string | undefined,
  ): void {
    const now = new Date().toISOString();
    const hostKey = host.toLowerCase();

    if (hostKey.includes('exodus')) {
      if (status >= 200 && status < 300 && authHeader) {
        const exp = decodeJwtExpiryInMemory(authHeader);
        this.onAuthStateUpdate(accountId, {
          exodusJwtExp: exp,
          lastExodusSeenAt: now,
          lastError: null,
          // Preserve TRADING_READY if Carina was already verified, otherwise promote to DATA_ONLY
          authState: this.derivePostExodusState(accountId),
        });
      } else if (status === 401 || status === 403) {
        const mat = this.ensureMaterial(accountId);
        mat.exodusHeaders = {};
        mat.carinaHeaders = {};
        delete mat.hostHeaders[hostKey];
        this.onAuthStateUpdate(accountId, {
          authState: 'LOGGED_OUT',
          exodusJwtExp: null,
          carinaJwtExp: null,
        });
      }
    }

    if (hostKey.includes('carina')) {
      if (status >= 200 && status < 300 && authHeader) {
        const exp = decodeJwtExpiryInMemory(authHeader);
        this.onAuthStateUpdate(accountId, {
          authState: 'TRADING_READY',
          carinaJwtExp: exp,
          lastCarinaSeenAt: now,
          lastError: null,
        });
      } else if (status === 401 || status === 403) {
        const mat = this.ensureMaterial(accountId);
        mat.carinaHeaders = {};
        delete mat.hostHeaders[hostKey];
        this.onAuthStateUpdate(accountId, {
          authState: 'DATA_ONLY',
          carinaJwtExp: null,
        });
        this.onPinLockedWarning(accountId);
      }
    }
  }

  private lastKnownStates = new Map<string, AccountAuthState>();

  noteState(accountId: string, state: AccountAuthState): void {
    this.lastKnownStates.set(accountId, state);
  }

  private derivePostExodusState(accountId: string): AccountAuthState {
    const current = this.lastKnownStates.get(accountId);
    if (current === 'TRADING_READY') return 'TRADING_READY';
    return 'DATA_ONLY';
  }
}
