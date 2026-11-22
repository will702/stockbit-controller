import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CreateAccountInputSchema } from '@stockbit-controller/shared';
import { buildApp, type AppRuntime } from '../src/app.js';
import {
  extractRdnFromPayload,
  isLikelyRdnEndpoint,
  parseStockbitMoney,
  sanitizeAutoBindPath,
} from '../src/stockbit/rdn-extractor.js';

describe('Automatic RDN Synchronization', () => {
  const tempDirs: string[] = [];
  const runtimes: AppRuntime[] = [];

  afterEach(async () => {
    vi.restoreAllMocks();
    while (runtimes.length > 0) {
      const rt = runtimes.pop();
      if (rt) await rt.shutdown();
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  async function setupRuntime(): Promise<{ rt: AppRuntime; headers: Record<string, string> }> {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sbc-rdn-test-'));
    tempDirs.push(dir);
    const token = 'c'.repeat(64);
    const rt = await buildApp({
      dataDir: dir,
      sessionSecret: token,
      isProduction: false,
    });
    runtimes.push(rt);
    return {
      rt,
      headers: {
        host: '127.0.0.1:4100',
        'x-sbc-token': token,
      },
    };
  }

  it('extracts flat, wrapped, formatted, and zero RDN values while rejecting corporate financials', () => {
    expect(
      isLikelyRdnEndpoint('carina.stockbit.com', '/v2/account/cash-summary'),
    ).toBe(true);
    expect(
      isLikelyRdnEndpoint('exodus.stockbit.com', '/v2/trading/rdn-balance'),
    ).toBe(true);
    expect(
      isLikelyRdnEndpoint('exodus.stockbit.com', '/keystats/BBCA'),
    ).toBe(false);
    expect(
      isLikelyRdnEndpoint('exodus.stockbit.com', '/emiten/BBCA/financials'),
    ).toBe(false);
    expect(
      isLikelyRdnEndpoint('exodus.stockbit.com', '/company/BBCA/cash'),
    ).toBe(false);

    const flat = extractRdnFromPayload(
      {
        status: 'OK',
        data: {
          rdn_balance: 37_500_000,
          buying_power: 75_000_000,
          portfolio_value: 20_000_000,
          total_equity: 57_500_000,
        },
      },
      { host: 'carina.stockbit.com', path: '/v2/account/summary' },
    );
    expect(flat).toEqual({
      rdnCashIdr: 37_500_000,
      buyingPowerIdr: 75_000_000,
      portfolioValueIdr: 20_000_000,
      totalEquityIdr: 57_500_000,
      pathHints: {
        rdnCash: 'data.rdn_balance',
        buyingPower: 'data.buying_power',
        portfolioValue: 'data.portfolio_value',
        totalEquity: 'data.total_equity',
      },
      confidence: 'HIGH',
    });

    const wrappedAndZero = extractRdnFromPayload(
      {
        result: {
          trading_balance: { raw: 0, formatted: '0' },
          trading_limit: '25,000,000',
          stock_value: 'Rp 12.500.000',
        },
      },
      { host: 'exodus.stockbit.com', path: '/v2/rdn/wallet' },
    );
    expect(wrappedAndZero).toEqual({
      rdnCashIdr: 0,
      buyingPowerIdr: 25_000_000,
      portfolioValueIdr: 12_500_000,
      totalEquityIdr: 12_500_000,
      pathHints: {
        rdnCash: 'result.trading_balance.raw',
        buyingPower: 'result.trading_limit',
        portfolioValue: 'result.stock_value',
      },
      confidence: 'HIGH',
    });

    // Reject corporate financials on exodus even if extractRdnFromPayload is called directly
    expect(
      extractRdnFromPayload(
        {
          data: {
            cash: 95_000_000_000,
            equity: 240_000_000_000,
          },
        },
        { host: 'exodus.stockbit.com', path: '/keystats/BBCA' },
      ),
    ).toBeNull();

    expect(parseStockbitMoney('12.500.000')?.value).toBe(12_500_000);
    expect(parseStockbitMoney('12.5%')).toBeNull();
    expect(sanitizeAutoBindPath('/v2/cash?token=secret&account=1')).toBe(
      '/v2/cash?account=1',
    );
  });

  it('auto-binds carina.cash from passive Chrome RDN reads without overwriting manual bindings and mirrors untouched Dry-Run wallets', async () => {
    const { rt, headers } = await setupRuntime();
    const acc = rt.accountsRepo.create(
      CreateAccountInputSchema.parse({ label: 'Master RDN' }),
    );
    rt.sessionManager.handleAuthPatch(acc.id, {
      browserOpen: true,
      authState: 'TRADING_READY',
    });

    rt.portfolioSync.handlePassiveRdnRead({
      accountId: acc.id,
      accountLabel: acc.label,
      host: 'carina.stockbit.com',
      path: '/v2/portfolio/cash?account_id=123',
      status: 200,
      responseBody: {
        data: {
          rdn_balance: 82_000_000,
          buying_power: 164_000_000,
          portfolio_value: 18_000_000,
        },
      },
    });

    const autoBound = rt.endpointsRepo.getByAction('carina.cash');
    expect(autoBound).not.toBeNull();
    expect(autoBound?.urlTemplate).toBe('/v2/portfolio/cash?account_id=123');
    expect(autoBound?.notes).toBe('Auto-discovered from Chrome RDN traffic');
    expect(autoBound?.responsePathHints.rdnCash).toBe('data.rdn_balance');

    const snapshotAfterPassive = rt.portfolioSync.getSnapshot();
    expect(snapshotAfterPassive.rdnSync?.accounts[acc.id]?.state).toBe('SYNCED');
    expect(snapshotAfterPassive.rdnSync?.accounts[acc.id]?.source).toBe(
      'PASSIVE_CHROME',
    );
    expect(snapshotAfterPassive.liveBalances).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accountId: acc.id,
          rdnCashIdr: 82_000_000,
          buyingPowerIdr: 164_000_000,
        }),
      ]),
    );
    expect(rt.dryRunRepo.getWallet(acc.id)).toMatchObject({
      rdnCashIdr: 82_000_000,
      buyingPowerIdr: 164_000_000,
    });

    // Save a manual binding and ensure another passive read does NOT overwrite it
    rt.endpointsRepo.upsert('carina.cash', {
      host: 'carina.stockbit.com',
      method: 'GET',
      urlTemplate: '/v3/custom-manual-cash',
      requiredHeaders: ['authorization'],
      bodyTemplate: null,
      responsePathHints: { rdnCash: 'data.custom_cash' },
      sampleStatus: 200,
      verifiedAt: new Date().toISOString(),
      notes: 'Manual override by user',
    });

    rt.portfolioSync.handlePassiveRdnRead({
      accountId: acc.id,
      accountLabel: acc.label,
      host: 'carina.stockbit.com',
      path: '/v2/other-cash-url',
      status: 200,
      responseBody: { data: { rdn_balance: 91_000_000 } },
    });

    const stillManual = rt.endpointsRepo.getByAction('carina.cash');
    expect(stillManual?.urlTemplate).toBe('/v3/custom-manual-cash');
    expect(stillManual?.notes).toBe('Manual override by user');

    // Manual Dry-Run wallet override is preserved across subsequent passive reads...
    const patchRes = await rt.app.inject({
      method: 'PATCH',
      url: `/api/system/dry-run/wallet/${acc.id}`,
      headers,
      payload: { cashIdr: 10_000_000 },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(rt.dryRunRepo.getWallet(acc.id).rdnCashIdr).toBe(10_000_000);

    rt.portfolioSync.handlePassiveRdnRead({
      accountId: acc.id,
      accountLabel: acc.label,
      host: 'carina.stockbit.com',
      path: '/v2/other-cash-url',
      status: 200,
      responseBody: {
        data: { rdn_balance: 95_000_000, buying_power: 95_000_000 },
      },
    });
    expect(rt.dryRunRepo.getWallet(acc.id).rdnCashIdr).toBe(10_000_000);

    // ...until user explicitly clicks Match Live (`applyToDryRun: true`)
    vi.spyOn(rt.liveAdapter, 'getAccountBalance').mockResolvedValue({
      accountId: acc.id,
      rdnCashIdr: 95_000_000,
      buyingPowerIdr: 95_000_000,
      portfolioValueIdr: 0,
      totalEquityIdr: 95_000_000,
      updatedAt: new Date().toISOString(),
      source: 'CARINA_LIVE',
    });

    const matchRes = await rt.app.inject({
      method: 'POST',
      url: '/api/portfolio/rdn-sync/sync-now',
      headers,
      payload: { accountIds: [acc.id], applyToDryRun: true },
    });
    expect(matchRes.statusCode).toBe(200);
    expect(rt.dryRunRepo.getWallet(acc.id).rdnCashIdr).toBe(95_000_000);

    // Also verify Dry-Run position prevents silent overwrite
    rt.dryRunRepo.applyMatchedBuy(acc.id, 'BBCA', 9650, 5, 15);
    const cashAfterBuy = rt.dryRunRepo.getWallet(acc.id).rdnCashIdr;
    expect(rt.portfolioSync.shouldMirrorLiveRdnToDryRun(acc.id)).toBe(false);
    rt.portfolioSync.handlePassiveRdnRead({
      accountId: acc.id,
      accountLabel: acc.label,
      host: 'carina.stockbit.com',
      path: '/v2/other-cash-url',
      status: 200,
      responseBody: {
        data: { rdn_balance: 150_000_000, buying_power: 150_000_000 },
      },
    });
    expect(rt.dryRunRepo.getWallet(acc.id).rdnCashIdr).toBe(cashAfterBuy);
  });

  it('keeps LIVE mode RDN balances intact even when carina.portfolio and carina.open_orders are unbound', async () => {
    const { rt } = await setupRuntime();
    const acc = rt.accountsRepo.create(
      CreateAccountInputSchema.parse({ label: 'Live Acc' }),
    );
    rt.sessionManager.handleAuthPatch(acc.id, {
      browserOpen: true,
      authState: 'TRADING_READY',
    });

    rt.endpointsRepo.upsert('carina.cash', {
      host: 'carina.stockbit.com',
      method: 'GET',
      urlTemplate: '/v2/account/cash',
      requiredHeaders: ['authorization'],
      bodyTemplate: null,
      responsePathHints: {},
      sampleStatus: 200,
      verifiedAt: new Date().toISOString(),
      notes: 'Auto-discovered from Chrome RDN traffic',
    });

    vi.spyOn(rt.liveAdapter, 'getAccountBalance').mockResolvedValue({
      accountId: acc.id,
      rdnCashIdr: 44_500_000,
      buyingPowerIdr: 89_000_000,
      portfolioValueIdr: 15_500_000,
      totalEquityIdr: 60_000_000,
      updatedAt: new Date().toISOString(),
      source: 'CARINA_LIVE',
    });

    const snapshot = await rt.portfolioSync.refreshAll('LIVE');
    expect(snapshot.balances).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accountId: acc.id,
          rdnCashIdr: 44_500_000,
          buyingPowerIdr: 89_000_000,
          source: 'CARINA_LIVE',
        }),
      ]),
    );
    expect(snapshot.rdnSync?.accounts[acc.id]).toMatchObject({
      state: 'SYNCED',
      source: 'ACTIVE_POLL',
    });
  });

  it('persists RDN auto-sync config and serves updated rdnSync summary via portfolio routes', async () => {
    const { rt, headers } = await setupRuntime();

    const getRes = await rt.app.inject({
      method: 'GET',
      url: '/api/portfolio',
      headers,
    });
    expect(getRes.statusCode).toBe(200);
    expect(getRes.json().rdnSync).toMatchObject({
      autoSyncEnabled: true,
      intervalMs: 15_000,
    });

    const cfgRes = await rt.app.inject({
      method: 'POST',
      url: '/api/portfolio/rdn-sync/config',
      headers,
      payload: { autoSyncEnabled: false, intervalMs: 10_000 },
    });
    expect(cfgRes.statusCode).toBe(200);
    expect(cfgRes.json().portfolio.rdnSync).toMatchObject({
      autoSyncEnabled: false,
      intervalMs: 10_000,
    });

    expect(rt.settingsRepo.get('rdnAutoSyncEnabled', true)).toBe(false);
    expect(rt.settingsRepo.get('rdnAutoSyncIntervalMs', 15_000)).toBe(10_000);

    const getAfter = await rt.app.inject({
      method: 'GET',
      url: '/api/portfolio',
      headers,
    });
    expect(getAfter.statusCode).toBe(200);
    expect(getAfter.json().rdnSync).toMatchObject({
      autoSyncEnabled: false,
      intervalMs: 10_000,
    });
  });
});
