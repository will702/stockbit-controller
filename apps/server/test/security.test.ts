import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp, type AppRuntime } from '../src/app.js';

describe('Server Localhost Security & Endpoint Guardrails', () => {
  const tempDirs: string[] = [];
  const runtimes: AppRuntime[] = [];

  afterEach(async () => {
    while (runtimes.length > 0) {
      const rt = runtimes.pop();
      if (rt) await rt.shutdown();
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  async function setupRuntime(): Promise<AppRuntime> {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sbc-sec-test-'));
    tempDirs.push(dir);
    const rt = await buildApp({
      dataDir: dir,
      sessionSecret: 'a'.repeat(64),
      isProduction: false,
    });
    runtimes.push(rt);
    return rt;
  }

  it('allows /api/health without token on loopback host', async () => {
    const rt = await setupRuntime();
    const res = await rt.app.inject({
      method: 'GET',
      url: '/api/health',
      headers: { host: '127.0.0.1:4100' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ok: true, phase: 4, mode: 'DRY_RUN' });
  });

  it('rejects missing or invalid X-SBC-Token with 401 and accepts valid token', async () => {
    const rt = await setupRuntime();

    const noToken = await rt.app.inject({
      method: 'GET',
      url: '/api/accounts',
      headers: { host: '127.0.0.1:4100' },
    });
    expect(noToken.statusCode).toBe(401);

    const wrongToken = await rt.app.inject({
      method: 'GET',
      url: '/api/accounts',
      headers: {
        host: '127.0.0.1:4100',
        'x-sbc-token': 'b'.repeat(64),
      },
    });
    expect(wrongToken.statusCode).toBe(401);

    const valid = await rt.app.inject({
      method: 'GET',
      url: '/api/accounts',
      headers: {
        host: '127.0.0.1:4100',
        'x-sbc-token': 'a'.repeat(64),
      },
    });
    expect(valid.statusCode).toBe(200);
  });

  it('rejects non-loopback Host and foreign Origin headers with 403', async () => {
    const rt = await setupRuntime();

    const badHost = await rt.app.inject({
      method: 'GET',
      url: '/api/health',
      headers: { host: 'evil.example.com' },
    });
    expect(badHost.statusCode).toBe(403);

    const badOrigin = await rt.app.inject({
      method: 'GET',
      url: '/api/accounts',
      headers: {
        host: '127.0.0.1:4100',
        origin: 'https://evil.example.com',
        'x-sbc-token': 'a'.repeat(64),
      },
    });
    expect(badOrigin.statusCode).toBe(403);
  });

  it('forbids WRITE actions and non-GET methods on /api/endpoints/:action/test-read', async () => {
    const rt = await setupRuntime();

    const writeActionRes = await rt.app.inject({
      method: 'POST',
      url: '/api/endpoints/carina.place_buy/test-read',
      headers: {
        host: '127.0.0.1:4100',
        'x-sbc-token': 'a'.repeat(64),
      },
      payload: { accountId: 'acc-1' },
    });
    expect(writeActionRes.statusCode).toBe(400);

    // Even if a READ action were mis-bound with POST, test-read refuses it
    await rt.app.inject({
      method: 'PUT',
      url: '/api/endpoints/exodus.quote',
      headers: {
        host: '127.0.0.1:4100',
        'x-sbc-token': 'a'.repeat(64),
      },
      payload: {
        host: 'exodus.stockbit.com',
        method: 'POST',
        urlTemplate: '/quote/{symbol}',
      },
    });

    const nonGetRes = await rt.app.inject({
      method: 'POST',
      url: '/api/endpoints/exodus.quote/test-read',
      headers: {
        host: '127.0.0.1:4100',
        'x-sbc-token': 'a'.repeat(64),
      },
      payload: { accountId: 'acc-1' },
    });
    expect(nonGetRes.statusCode).toBe(400);
  });
});
