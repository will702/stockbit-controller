import type { Page } from 'playwright-core';

export interface InPageFetchRequest {
  url: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  headers?: Record<string, string>;
  body?: unknown;
}

export interface InPageFetchResult<T = unknown> {
  status: number;
  ok: boolean;
  data: T | null;
  rawText: string;
  latencyMs: number;
}

export class ControllerOriginTracker {
  private readonly pendingCounts = new Map<string, number>();

  private key(accountId: string, method: string, url: string): string {
    return `${accountId}::${method.toUpperCase()}::${url}`;
  }

  markOutgoing(accountId: string, method: string, url: string): () => void {
    const k = this.key(accountId, method, url);
    this.pendingCounts.set(k, (this.pendingCounts.get(k) ?? 0) + 1);
    const timer = setTimeout(() => {
      this.consume(accountId, method, url);
    }, 10_000);
    return () => {
      clearTimeout(timer);
      this.consume(accountId, method, url);
    };
  }

  consume(accountId: string, method: string, url: string): boolean {
    const k = this.key(accountId, method, url);
    const current = this.pendingCounts.get(k) ?? 0;
    if (current <= 0) return false;
    if (current === 1) {
      this.pendingCounts.delete(k);
    } else {
      this.pendingCounts.set(k, current - 1);
    }
    return true;
  }
}

export function assertAllowedStockbitUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error('Only HTTPS Stockbit endpoints are allowed in PageProxy');
  }
  if (
    parsed.hostname !== 'stockbit.com' &&
    !parsed.hostname.endsWith('.stockbit.com')
  ) {
    throw new Error(`Blocked non-Stockbit target host: ${parsed.hostname}`);
  }
  return parsed;
}

export async function executeInPageFetch<T = unknown>(
  accountId: string,
  page: Page,
  tracker: ControllerOriginTracker,
  req: InPageFetchRequest,
): Promise<InPageFetchResult<T>> {
  const validatedUrl = assertAllowedStockbitUrl(req.url).toString();
  const cleanupTag = tracker.markOutgoing(accountId, req.method, validatedUrl);

  try {
    return await page.evaluate(
      async (payload) => {
        const t0 = performance.now();
        const headers: Record<string, string> = { ...payload.headers };
        if (payload.body !== undefined && !headers['Content-Type'] && !headers['content-type']) {
          headers['Content-Type'] = 'application/json';
        }
        const res = await fetch(payload.url, {
          method: payload.method,
          credentials: 'include',
          headers,
          body:
            payload.body !== undefined ? JSON.stringify(payload.body) : undefined,
        });
        const rawText = await res.text();
        let data: T | null = null;
        try {
          data = JSON.parse(rawText) as T;
        } catch {
          data = null;
        }
        return {
          status: res.status,
          ok: res.ok,
          data,
          rawText,
          latencyMs: Math.round(performance.now() - t0),
        };
      },
      {
        url: validatedUrl,
        method: req.method,
        headers: req.headers ?? {},
        body: req.body,
      },
    );
  } finally {
    // Allow Playwright request listener a brief moment to consume tag if asynchronous
    setTimeout(cleanupTag, 250);
  }
}
