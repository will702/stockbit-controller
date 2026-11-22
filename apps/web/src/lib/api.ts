import type { WsServerEvent } from '@stockbit-controller/shared';

const TOKEN_STORAGE_KEY = 'sbc_session_token';

export function bootstrapTokenFromUrl(): string | null {
  try {
    const hash = window.location.hash;
    if (hash && hash.includes('token=')) {
      const params = new URLSearchParams(hash.slice(1));
      const token = params.get('token');
      if (token && token.trim().length > 0) {
        const clean = token.trim();
        sessionStorage.setItem(TOKEN_STORAGE_KEY, clean);
        window.history.replaceState(
          null,
          '',
          `${window.location.pathname}${window.location.search}`,
        );
        return clean;
      }
    }
  } catch {
    // Ignore URL parsing issues
  }
  return sessionStorage.getItem(TOKEN_STORAGE_KEY);
}

export function getSessionToken(): string | null {
  return sessionStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setSessionToken(token: string): void {
  sessionStorage.setItem(TOKEN_STORAGE_KEY, token.trim());
}

export function clearSessionToken(): void {
  sessionStorage.removeItem(TOKEN_STORAGE_KEY);
}

export class UnauthorizedError extends Error {
  constructor(message = 'Session token rejected (401)') {
    super(message);
    this.name = 'UnauthorizedError';
  }
}

export async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const token = getSessionToken();
  const headers = new Headers(init.headers);
  if (token) {
    headers.set('X-SBC-Token', token);
  }
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, { ...init, headers });
  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }

  if (res.status === 401) {
    clearSessionToken();
    throw new UnauthorizedError();
  }

  if (!res.ok) {
    const errObj = parsed as { error?: unknown } | null;
    const msg =
      typeof errObj?.error === 'string'
        ? errObj.error
        : errObj?.error
          ? JSON.stringify(errObj.error)
          : `Request failed (${res.status})`;
    throw new Error(msg);
  }

  return parsed as T;
}

export function connectControllerWs(
  onEvent: (event: WsServerEvent) => void,
  onStatusChange: (connected: boolean) => void,
  onUnauthorized: () => void,
): () => void {
  let closedByCaller = false;
  let socket: WebSocket | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;

  const connect = () => {
    if (closedByCaller) return;
    const token = getSessionToken();
    if (!token) return;

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws?token=${encodeURIComponent(token)}`;
    socket = new WebSocket(wsUrl);

    socket.onopen = () => {
      attempt = 0;
      onStatusChange(true);
    };

    socket.onmessage = (msg) => {
      try {
        const parsed = JSON.parse(String(msg.data)) as WsServerEvent;
        onEvent(parsed);
      } catch {
        // Ignore malformed WS frames
      }
    };

    socket.onclose = (ev) => {
      onStatusChange(false);
      if (ev.code === 4001) {
        clearSessionToken();
        onUnauthorized();
        return;
      }
      if (!closedByCaller) {
        const delay = Math.min(8000, 600 * Math.pow(1.5, attempt));
        attempt += 1;
        retryTimer = setTimeout(connect, delay);
      }
    };

    socket.onerror = () => {
      // onclose handles reconnect
    };
  };

  connect();

  return () => {
    closedByCaller = true;
    if (retryTimer) clearTimeout(retryTimer);
    if (socket) socket.close();
  };
}
