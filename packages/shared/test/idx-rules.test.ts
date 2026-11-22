import { describe, expect, it } from 'vitest';
import {
  calculateOrderValue,
  getIdxMarketSession,
  getIdxTickSize,
  isValidIdxPrice,
  snapToIdxTick,
  stepIdxTick,
} from '../src/idx-rules.js';

describe('IDX Tick Rules (Fraksi Harga)', () => {
  it('returns correct tick sizes for all 5 standard brackets', () => {
    expect(getIdxTickSize(50)).toBe(1);
    expect(getIdxTickSize(199)).toBe(1);
    expect(getIdxTickSize(200)).toBe(2);
    expect(getIdxTickSize(498)).toBe(2);
    expect(getIdxTickSize(500)).toBe(5);
    expect(getIdxTickSize(1995)).toBe(5);
    expect(getIdxTickSize(2000)).toBe(10);
    expect(getIdxTickSize(4990)).toBe(10);
    expect(getIdxTickSize(5000)).toBe(25);
    expect(getIdxTickSize(10250)).toBe(25);
  });

  it('supports FCA Rp 1 tick override down to Rp 1', () => {
    expect(getIdxTickSize(15, { isFca: true })).toBe(1);
    expect(getIdxTickSize(6000, { isFca: true })).toBe(1);
    expect(isValidIdxPrice(12, { isFca: true })).toBe(true);
    expect(isValidIdxPrice(12)).toBe(false);
    expect(isValidIdxPrice(50)).toBe(true);
  });

  it('validates standard prices accurately', () => {
    expect(isValidIdxPrice(199)).toBe(true);
    expect(isValidIdxPrice(200)).toBe(true);
    expect(isValidIdxPrice(201)).toBe(false);
    expect(isValidIdxPrice(498)).toBe(true);
    expect(isValidIdxPrice(499)).toBe(false);
    expect(isValidIdxPrice(502)).toBe(false);
    expect(isValidIdxPrice(505)).toBe(true);
    expect(isValidIdxPrice(2005)).toBe(false);
    expect(isValidIdxPrice(2010)).toBe(true);
    expect(isValidIdxPrice(5010)).toBe(false);
    expect(isValidIdxPrice(5025)).toBe(true);
  });

  it('snaps cleanly across bracket boundaries in floor, ceil, and nearest modes', () => {
    expect(snapToIdxTick(199.6, 'ceil')).toBe(200);
    expect(snapToIdxTick(199.4, 'nearest')).toBe(199);
    expect(snapToIdxTick(201, 'floor')).toBe(200);
    expect(snapToIdxTick(201, 'ceil')).toBe(202);
    expect(snapToIdxTick(499, 'floor')).toBe(498);
    expect(snapToIdxTick(499, 'ceil')).toBe(500);
    expect(snapToIdxTick(499.5, 'nearest')).toBe(500);
    expect(snapToIdxTick(501, 'floor')).toBe(500);
    expect(snapToIdxTick(501, 'ceil')).toBe(505);
    expect(snapToIdxTick(1999, 'floor')).toBe(1995);
    expect(snapToIdxTick(1999, 'ceil')).toBe(2000);
    expect(snapToIdxTick(2005, 'floor')).toBe(2000);
    expect(snapToIdxTick(2005, 'ceil')).toBe(2010);
    expect(snapToIdxTick(4991, 'ceil')).toBe(5000);
    expect(snapToIdxTick(5012, 'floor')).toBe(5000);
    expect(snapToIdxTick(5012, 'ceil')).toBe(5025);
    expect(snapToIdxTick(30, 'floor')).toBe(50);
  });

  it('steps up and down across boundaries cleanly', () => {
    expect(stepIdxTick(199, 1)).toBe(200);
    expect(stepIdxTick(200, 1)).toBe(202);
    expect(stepIdxTick(200, -1)).toBe(199);
    expect(stepIdxTick(500, -1)).toBe(498);
    expect(stepIdxTick(2000, -1)).toBe(1995);
    expect(stepIdxTick(5000, -1)).toBe(4990);
  });

  it('computes order value with buy/sell fee bps', () => {
    const buy = calculateOrderValue(1000, 10, 15, 'BUY');
    expect(buy).toEqual({ grossIdr: 1_000_000, feeIdr: 1_500, netIdr: 1_001_500 });

    const sell = calculateOrderValue(1000, 10, 25, 'SELL');
    expect(sell).toEqual({ grossIdr: 1_000_000, feeIdr: 2_500, netIdr: 997_500 });
  });
});

describe('IDX Market Session Clock (WIB)', () => {
  it('recognizes Mon-Thu session windows', () => {
    // Monday 2026-11-23 WIB = UTC+7
    expect(getIdxMarketSession(new Date('2026-11-23T08:50:00+07:00')).status).toBe('PRE_OPEN');
    expect(getIdxMarketSession(new Date('2026-11-23T09:30:00+07:00')).status).toBe('SESSION_1');
    expect(getIdxMarketSession(new Date('2026-11-23T12:15:00+07:00')).status).toBe('BREAK');
    expect(getIdxMarketSession(new Date('2026-11-23T13:45:00+07:00')).status).toBe('SESSION_2');
    expect(getIdxMarketSession(new Date('2026-11-23T15:55:00+07:00')).status).toBe('PRE_CLOSE');
    expect(getIdxMarketSession(new Date('2026-11-23T16:10:00+07:00')).status).toBe('POST_CLOSE');
    expect(getIdxMarketSession(new Date('2026-11-23T18:00:00+07:00')).status).toBe('CLOSED');
  });

  it('recognizes Friday earlier lunch break (11:30 - 14:00 WIB)', () => {
    // Friday 2026-11-20
    expect(getIdxMarketSession(new Date('2026-11-20T11:25:00+07:00')).status).toBe('SESSION_1');
    expect(getIdxMarketSession(new Date('2026-11-20T11:45:00+07:00')).status).toBe('BREAK');
    expect(getIdxMarketSession(new Date('2026-11-20T13:45:00+07:00')).status).toBe('BREAK');
    expect(getIdxMarketSession(new Date('2026-11-20T14:05:00+07:00')).status).toBe('SESSION_2');
  });

  it('recognizes Saturday/Sunday as weekend closed', () => {
    expect(getIdxMarketSession(new Date('2026-11-21T10:00:00+07:00')).status).toBe('CLOSED_WEEKEND');
    expect(getIdxMarketSession(new Date('2026-11-22T10:00:00+07:00')).status).toBe('CLOSED_WEEKEND');
  });
});
