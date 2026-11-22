import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../src/db/database.js';
import { EndpointsRepo } from '../src/db/repos/endpoints-repo.js';
import { SettingsRepo } from '../src/db/repos/settings-repo.js';
import { LIVE_UNLOCK_PHRASE, RiskGuard } from '../src/engine/risk-guard.js';
import type { AccountWithRuntime } from '@stockbit-controller/shared';

function makeAccount(overrides?: Partial<AccountWithRuntime>): AccountWithRuntime {
  const now = new Date().toISOString();
  return {
    id: 'acc-1',
    label: 'Master',
    profileDir: '/tmp/acc-1',
    isMaster: true,
    isMarketFeed: true,
    lowMemoryMode: false,
    blockHeavyMedia: false,
    defaultMultiplier: 1,
    maxOrderIdr: 50_000_000,
    dailyOrderLimit: 10,
    buyFeeBps: 15,
    sellFeeBps: 25,
    notes: '',
    groupIds: [],
    createdAt: now,
    updatedAt: now,
    runtime: {
      accountId: 'acc-1',
      authState: 'TRADING_READY',
      browserOpen: true,
      recording: false,
      currentUrl: 'https://stockbit.com',
      exodusJwtExp: null,
      carinaJwtExp: null,
      lastExodusSeenAt: now,
      lastCarinaSeenAt: now,
      lastError: null,
    },
    ...overrides,
  };
}

describe('RiskGuard Safety Gates', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function setupGuard() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sbc-rg-test-'));
    tempDirs.push(dir);
    const db = openDatabase(path.join(dir, 'controller.db'));
    const endpointsRepo = new EndpointsRepo(db);
    const settingsRepo = new SettingsRepo(db);
    const riskGuard = new RiskGuard(endpointsRepo, settingsRepo);
    return { db, endpointsRepo, riskGuard };
  }

  it('boots into DRY_RUN with emergencyHalt false and requires exact phrase for LIVE', () => {
    const { db, riskGuard } = setupGuard();
    try {
      expect(riskGuard.getTradingMode()).toBe('DRY_RUN');
      expect(riskGuard.isEmergencyHalted()).toBe(false);

      expect(() => riskGuard.setTradingMode('LIVE', 'wrong phrase')).toThrow();
      expect(riskGuard.getTradingMode()).toBe('DRY_RUN');

      expect(riskGuard.setTradingMode('LIVE', LIVE_UNLOCK_PHRASE)).toBe('LIVE');
      expect(riskGuard.setTradingMode('DRY_RUN')).toBe('DRY_RUN');
    } finally {
      db.close();
    }
  });

  it('blocks unverified endpoints in LIVE mode and allows once verified', () => {
    const { db, endpointsRepo, riskGuard } = setupGuard();
    try {
      const acc = makeAccount();
      riskGuard.setTradingMode('LIVE', LIVE_UNLOCK_PHRASE);

      const unbound = riskGuard.validateLeg({
        account: acc,
        price: 9650,
        lots: 10,
        grossIdr: 9_650_000,
        action: 'carina.place_buy',
        dailyOrdersUsed: 0,
        isFca: false,
        mode: 'LIVE',
      });
      expect(unbound.ok).toBe(false);

      // Bound but unverified
      endpointsRepo.upsert('carina.place_buy', {
        host: 'carina.stockbit.com',
        method: 'POST',
        urlTemplate: '/order/buy',
        requiredHeaders: ['authorization'],
        bodyTemplate: null,
        responsePathHints: {},
        sampleStatus: null,
        verifiedAt: null,
        notes: '',
      });
      const unverified = riskGuard.validateLeg({
        account: acc,
        price: 9650,
        lots: 10,
        grossIdr: 9_650_000,
        action: 'carina.place_buy',
        dailyOrdersUsed: 0,
        isFca: false,
        mode: 'LIVE',
      });
      expect(unverified.ok).toBe(false);

      // Verified
      endpointsRepo.upsert('carina.place_buy', {
        host: 'carina.stockbit.com',
        method: 'POST',
        urlTemplate: '/order/buy',
        requiredHeaders: ['authorization'],
        bodyTemplate: null,
        responsePathHints: {},
        sampleStatus: 200,
        verifiedAt: new Date().toISOString(),
        notes: '',
      });
      const ok = riskGuard.validateLeg({
        account: acc,
        price: 9650,
        lots: 10,
        grossIdr: 9_650_000,
        action: 'carina.place_buy',
        dailyOrdersUsed: 0,
        isFca: false,
        mode: 'LIVE',
      });
      expect(ok.ok).toBe(true);
    } finally {
      db.close();
    }
  });

  it('enforces Kill Switch halt, daily limit, max order cap, and idempotency cache', () => {
    const { db, riskGuard } = setupGuard();
    try {
      const acc = makeAccount({ maxOrderIdr: 10_000_000, dailyOrderLimit: 2 });

      const overDaily = riskGuard.validateLeg({
        account: acc,
        price: 1000,
        lots: 10,
        grossIdr: 1_000_000,
        action: 'carina.place_buy',
        dailyOrdersUsed: 2,
        isFca: false,
        mode: 'DRY_RUN',
      });
      expect(overDaily.ok).toBe(false);

      const overCap = riskGuard.validateLeg({
        account: acc,
        price: 1000,
        lots: 200,
        grossIdr: 20_000_000,
        action: 'carina.place_buy',
        dailyOrdersUsed: 0,
        isFca: false,
        mode: 'DRY_RUN',
      });
      expect(overCap.ok).toBe(false);

      // Kill switch forces LIVE back to DRY_RUN and blocks all executions
      riskGuard.setTradingMode('LIVE', LIVE_UNLOCK_PHRASE);
      riskGuard.setEmergencyHalt(true);
      expect(riskGuard.getTradingMode()).toBe('DRY_RUN');
      expect(() => riskGuard.setTradingMode('LIVE', LIVE_UNLOCK_PHRASE)).toThrow();

      const halted = riskGuard.validateLeg({
        account: acc,
        price: 1000,
        lots: 10,
        grossIdr: 1_000_000,
        action: 'carina.place_buy',
        dailyOrdersUsed: 0,
        isFca: false,
        mode: 'DRY_RUN',
      });
      expect(halted.ok).toBe(false);

      // Idempotency
      expect(riskGuard.checkIdempotency('idem-1')).toBeNull();
      riskGuard.recordIdempotency('idem-1', 'batch-abc');
      expect(riskGuard.checkIdempotency('idem-1')).toBe('batch-abc');
    } finally {
      db.close();
    }
  });
});
