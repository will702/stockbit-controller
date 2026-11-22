import { describe, expect, it } from 'vitest';
import { computeAccountOrderSize, type AccountSizingSnapshot } from '../src/sizing.js';

const baseAccount: AccountSizingSnapshot = {
  id: 'acc-1',
  label: 'Master',
  buyingPowerIdr: 10_000_000,
  availableLots: 40,
  defaultMultiplier: 1.5,
  buyFeeBps: 15,
  sellFeeBps: 25,
  maxOrderIdr: 50_000_000,
  isTradingReady: true,
};

describe('Multi-Account Sizing Engine', () => {
  it('computes fixed lots BUY and validates cash & cap', () => {
    const ok = computeAccountOrderSize(baseAccount, 'BUY', 1000, {
      kind: 'FIXED_LOTS',
      lots: 50,
    });
    expect(ok.eligible).toBe(true);
    expect(ok.lots).toBe(50);
    expect(ok.grossIdr).toBe(5_000_000);
    expect(ok.netIdr).toBe(5_007_500);
  });

  it('guarantees netIdr <= buyingPowerIdr for 100% PERCENT_BUYING_POWER', () => {
    // At Rp 1,000/share, 1 lot = Rp 100,000 + Rp 150 fee = Rp 100,150.
    // With exact Rp 10,000,000 cash, 100 lots would cost 10,015,000 (> cash), so must floor to 99 lots.
    const res = computeAccountOrderSize(baseAccount, 'BUY', 1000, {
      kind: 'PERCENT_BUYING_POWER',
      percent: 100,
    });
    expect(res.eligible).toBe(true);
    expect(res.lots).toBe(99);
    expect(res.netIdr).toBeLessThanOrEqual(baseAccount.buyingPowerIdr);
  });

  it('computes ACCOUNT_MULTIPLIER and records floor warnings', () => {
    const res = computeAccountOrderSize(baseAccount, 'BUY', 1000, {
      kind: 'ACCOUNT_MULTIPLIER',
      baseLots: 5,
    });
    // 5 * 1.5 = 7.5 -> floors to 7
    expect(res.eligible).toBe(true);
    expect(res.lots).toBe(7);
    expect(res.warnings.length).toBeGreaterThan(0);
  });

  it('returns clear skip reasons when not ready, below 1 lot, cash low, or over cap', () => {
    const notReady = computeAccountOrderSize(
      { ...baseAccount, isTradingReady: false },
      'BUY',
      1000,
      { kind: 'FIXED_LOTS', lots: 1 },
    );
    expect(notReady.eligible).toBe(false);
    expect(notReady.skipReason).toBe('ACCOUNT_NOT_READY');

    const invalidPrice = computeAccountOrderSize(baseAccount, 'BUY', 1003, {
      kind: 'FIXED_LOTS',
      lots: 1,
    });
    expect(invalidPrice.eligible).toBe(false);
    expect(invalidPrice.skipReason).toBe('INVALID_PRICE');

    const lowCash = computeAccountOrderSize(
      { ...baseAccount, buyingPowerIdr: 50_000 },
      'BUY',
      1000,
      { kind: 'PERCENT_BUYING_POWER', percent: 100 },
    );
    expect(lowCash.eligible).toBe(false);
    expect(lowCash.skipReason).toBe('INSUFFICIENT_CASH');

    const overCap = computeAccountOrderSize(
      { ...baseAccount, buyingPowerIdr: 100_000_000, maxOrderIdr: 2_000_000 },
      'BUY',
      1000,
      { kind: 'FIXED_LOTS', lots: 30 },
    );
    expect(overCap.eligible).toBe(false);
    expect(overCap.skipReason).toBe('EXCEEDS_MAX_ORDER_CAP');
  });

  it('computes SELL sizing modes (PERCENT_HOLDINGS, ALL_AVAILABLE, capped FIXED_LOTS)', () => {
    const half = computeAccountOrderSize(baseAccount, 'SELL', 1000, {
      kind: 'PERCENT_HOLDINGS',
      percent: 50,
    });
    expect(half.eligible).toBe(true);
    expect(half.lots).toBe(20);

    const all = computeAccountOrderSize(baseAccount, 'SELL', 1000, {
      kind: 'ALL_AVAILABLE',
    });
    expect(all.eligible).toBe(true);
    expect(all.lots).toBe(40);

    const capped = computeAccountOrderSize(baseAccount, 'SELL', 1000, {
      kind: 'FIXED_LOTS',
      lots: 100,
    });
    expect(capped.eligible).toBe(true);
    expect(capped.lots).toBe(40);
    expect(capped.warnings.length).toBeGreaterThan(0);

    const noPos = computeAccountOrderSize(
      { ...baseAccount, availableLots: 0 },
      'SELL',
      1000,
      { kind: 'ALL_AVAILABLE' },
    );
    expect(noPos.eligible).toBe(false);
    expect(noPos.skipReason).toBe('NO_POSITION');
  });
});
