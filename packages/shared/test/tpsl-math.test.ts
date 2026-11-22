import { describe, expect, it } from 'vitest';
import {
  BulkCreateTpSlInputSchema,
  computeBreakevenPrice,
  computeTrailingStopPrice,
} from '../src/tpsl.js';

describe('TP/SL Math & Schema Validation', () => {
  it('computes fee-adjusted breakeven price snapped UP to valid IDX ticks', () => {
    // Avg Rp 1,000, buy 15bps, sell 25bps -> raw = 1000 * 1.0015 / 0.9975 = 1004.01 -> ceil tick (5) = 1005
    expect(computeBreakevenPrice(1000, 15, 25)).toBe(1005);

    // Extra ticks step cleanly across brackets
    expect(computeBreakevenPrice(1000, 15, 25, { extraTicks: 2 })).toBe(1015);

    // Bracket boundary: avg 4990 * 1.0015 / 0.9975 = 5010.01 -> >=5000 tick is 25 -> 5025
    expect(computeBreakevenPrice(4990, 15, 25)).toBe(5025);

    // FCA mode allows Rp 1 ticks
    expect(computeBreakevenPrice(1000, 15, 25, { isFca: true })).toBe(1005);
    expect(computeBreakevenPrice(1000, 10, 10, { isFca: true })).toBe(1003);
  });

  it('computes trailing stop snapped DOWN to valid IDX ticks', () => {
    // High 10,000, trailing 3% -> raw 9,700 -> tick 25 -> 9,700
    expect(computeTrailingStopPrice(10_000, 3)).toBe(9700);

    // High 5,025, trailing 2% -> raw 4,924.5 -> <5000 bracket tick is 10 -> floor = 4920
    expect(computeTrailingStopPrice(5025, 2)).toBe(4920);

    // High 200, trailing 1% -> raw 198 -> <200 bracket tick is 1 -> 198
    expect(computeTrailingStopPrice(200, 1)).toBe(198);
  });

  it('validates BulkCreateTpSlInputSchema constraints for modes', () => {
    // Reject empty exits
    const empty = BulkCreateTpSlInputSchema.safeParse({
      symbol: 'BBCA',
      mode: 'LOCAL_WATCHER',
    });
    expect(empty.success).toBe(false);

    // Reject HYBRID_FAILSAFE without SL
    const hybridNoSl = BulkCreateTpSlInputSchema.safeParse({
      symbol: 'BBCA',
      mode: 'HYBRID_FAILSAFE',
      tpPrice: 10000,
    });
    expect(hybridNoSl.success).toBe(false);

    // Reject HYBRID_FAILSAFE without local exit
    const hybridNoLocal = BulkCreateTpSlInputSchema.safeParse({
      symbol: 'BBCA',
      mode: 'HYBRID_FAILSAFE',
      slPrice: 9200,
    });
    expect(hybridNoLocal.success).toBe(false);

    // Valid HYBRID_FAILSAFE
    const validHybrid = BulkCreateTpSlInputSchema.safeParse({
      symbol: 'bbca',
      mode: 'HYBRID_FAILSAFE',
      slPrice: 9200,
      trailingPercent: 2.5,
    });
    expect(validHybrid.success).toBe(true);
    if (validHybrid.success) {
      expect(validHybrid.data.symbol).toBe('BBCA');
    }
  });
});
