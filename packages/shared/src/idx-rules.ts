export const SHARES_PER_LOT = 100;
export const DEFAULT_BUY_FEE_BPS = 15; // 0.15%
export const DEFAULT_SELL_FEE_BPS = 25; // 0.25%

export interface IdxTickOptions {
  isFca?: boolean;
}

export type IdxSessionCode =
  | 'CLOSED_WEEKEND'
  | 'PRE_OPEN'
  | 'SESSION_1'
  | 'BREAK'
  | 'SESSION_2'
  | 'PRE_CLOSE'
  | 'POST_CLOSE'
  | 'CLOSED';

export interface IdxMarketStatus {
  status: IdxSessionCode;
  label: string;
  wibTime: string;
  wibDate: string;
  dayOfWeek: string;
  isOrderWindowOpen: boolean;
}

export interface OrderValueBreakdown {
  grossIdr: number;
  feeIdr: number;
  netIdr: number;
}

/**
 * Returns the IDX Fraksi Harga (tick size) for a given price in IDR.
 * Optional `isFca` supports Papan Pemantauan Khusus (Full Call Auction) Rp 1 ticks.
 */
export function getIdxTickSize(price: number, options?: IdxTickOptions): number {
  if (options?.isFca && price >= 1) {
    return 1;
  }
  if (price < 200) return 1;
  if (price < 500) return 2;
  if (price < 2000) return 5;
  if (price < 5000) return 10;
  return 25;
}

export function getIdxMinPrice(options?: IdxTickOptions): number {
  return options?.isFca ? 1 : 50;
}

export function isValidIdxPrice(price: number, options?: IdxTickOptions): boolean {
  if (!Number.isFinite(price) || !Number.isInteger(price)) {
    return false;
  }
  const minPrice = getIdxMinPrice(options);
  if (price < minPrice) {
    return false;
  }
  const tick = getIdxTickSize(price, options);
  return price % tick === 0;
}

function floorValidTick(price: number, options?: IdxTickOptions): number {
  const minPrice = getIdxMinPrice(options);
  if (!Number.isFinite(price) || price <= minPrice) {
    return minPrice;
  }
  let candidate = Math.floor(price);
  const tick = getIdxTickSize(candidate, options);
  candidate = Math.floor(candidate / tick) * tick;
  while (candidate > minPrice && !isValidIdxPrice(candidate, options)) {
    candidate -= 1;
  }
  return Math.max(minPrice, candidate);
}

function ceilValidTick(price: number, options?: IdxTickOptions): number {
  const minPrice = getIdxMinPrice(options);
  if (!Number.isFinite(price) || price <= minPrice) {
    return minPrice;
  }
  let candidate = Math.ceil(price);
  const tick = getIdxTickSize(candidate, options);
  candidate = Math.ceil(candidate / tick) * tick;
  while (!isValidIdxPrice(candidate, options)) {
    candidate += 1;
  }
  return candidate;
}

/**
 * Snaps an arbitrary price to a valid IDX tick in the requested direction,
 * safely handling IDX tick-band boundary transitions (200, 500, 2000, 5000).
 */
export function snapToIdxTick(
  price: number,
  direction: 'floor' | 'ceil' | 'nearest' = 'nearest',
  options?: IdxTickOptions,
): number {
  const minPrice = getIdxMinPrice(options);
  if (!Number.isFinite(price) || price <= minPrice) {
    return minPrice;
  }
  if (isValidIdxPrice(price, options)) {
    return price;
  }
  if (direction === 'floor') {
    return floorValidTick(price, options);
  }
  if (direction === 'ceil') {
    return ceilValidTick(price, options);
  }
  const down = floorValidTick(price, options);
  const up = ceilValidTick(price, options);
  return price - down <= up - price ? down : up;
}

export function stepIdxTick(
  price: number,
  steps: number,
  options?: IdxTickOptions,
): number {
  let current = snapToIdxTick(price, 'nearest', options);
  const minPrice = getIdxMinPrice(options);
  if (steps === 0) return current;
  const dir = steps > 0 ? 1 : -1;
  for (let i = 0; i < Math.abs(steps); i++) {
    if (dir > 0) {
      current = ceilValidTick(current + 1, options);
    } else {
      if (current <= minPrice) return minPrice;
      current = floorValidTick(current - 1, options);
    }
  }
  return current;
}

export function calculateOrderValue(
  price: number,
  lots: number,
  feeBps: number,
  side: 'BUY' | 'SELL',
): OrderValueBreakdown {
  const safeLots = Math.max(0, Math.floor(lots));
  const grossIdr = Math.round(price * safeLots * SHARES_PER_LOT);
  const feeIdr = Math.round((grossIdr * Math.max(0, feeBps)) / 10_000);
  const netIdr = side === 'BUY' ? grossIdr + feeIdr : Math.max(0, grossIdr - feeIdr);
  return { grossIdr, feeIdr, netIdr };
}

/**
 * Computes current IDX market session in WIB (Asia/Jakarta).
 * Note: National/exchange holidays are not hard-coded; regular Mon-Fri schedule applies.
 */
export function getIdxMarketSession(now: Date = new Date()): IdxMarketStatus {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jakarta',
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(now);

  const map = new Map(parts.map((p) => [p.type, p.value]));
  const dayOfWeek = map.get('weekday') ?? 'Mon';
  const rawHour = Number(map.get('hour') ?? '0') % 24;
  const minute = Number(map.get('minute') ?? '0');
  const second = Number(map.get('second') ?? '0');

  const pad = (n: number) => String(n).padStart(2, '0');
  const wibTime = `${pad(rawHour)}:${pad(minute)}:${pad(second)}`;
  const wibDate = `${map.get('year') ?? '1970'}-${map.get('month') ?? '01'}-${map.get('day') ?? '01'}`;
  const minutesSinceMidnight = rawHour * 60 + minute;

  if (dayOfWeek === 'Sat' || dayOfWeek === 'Sun') {
    return {
      status: 'CLOSED_WEEKEND',
      label: 'WEEKEND CLOSED',
      wibTime,
      wibDate,
      dayOfWeek,
      isOrderWindowOpen: false,
    };
  }

  const isFriday = dayOfWeek === 'Fri';
  const s1End = isFriday ? 11 * 60 + 30 : 12 * 60;
  const s2Start = isFriday ? 14 * 60 : 13 * 60 + 30;

  let status: IdxSessionCode = 'CLOSED';
  let label = 'MARKET CLOSED';
  let isOrderWindowOpen = false;

  if (minutesSinceMidnight >= 8 * 60 + 45 && minutesSinceMidnight < 9 * 60) {
    status = 'PRE_OPEN';
    label = 'PRE-OPEN';
    isOrderWindowOpen = true;
  } else if (minutesSinceMidnight >= 9 * 60 && minutesSinceMidnight <= s1End) {
    status = 'SESSION_1';
    label = 'SESSION 1';
    isOrderWindowOpen = true;
  } else if (minutesSinceMidnight > s1End && minutesSinceMidnight < s2Start) {
    status = 'BREAK';
    label = 'LUNCH BREAK';
    isOrderWindowOpen = false;
  } else if (minutesSinceMidnight >= s2Start && minutesSinceMidnight <= 15 * 60 + 49) {
    status = 'SESSION_2';
    label = 'SESSION 2';
    isOrderWindowOpen = true;
  } else if (minutesSinceMidnight >= 15 * 60 + 50 && minutesSinceMidnight <= 16 * 60) {
    status = 'PRE_CLOSE';
    label = 'PRE-CLOSE';
    isOrderWindowOpen = true;
  } else if (minutesSinceMidnight >= 16 * 60 + 1 && minutesSinceMidnight <= 16 * 60 + 15) {
    status = 'POST_CLOSE';
    label = 'POST-CLOSE';
    isOrderWindowOpen = false;
  }

  return {
    status,
    label,
    wibTime,
    wibDate,
    dayOfWeek,
    isOrderWindowOpen,
  };
}
