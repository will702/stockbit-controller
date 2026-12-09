/** Formats integer/number values with Indonesian locale grouping. */
export function formatNumber(value: number): string {
  return Math.round(value).toLocaleString('id-ID');
}

/** Formats IDR currency with Indonesian thousand separators. */
export function formatIdr(amount: number): string {
  const abs = Math.abs(Math.round(amount)).toLocaleString('id-ID');
  return amount < 0 ? `-Rp ${abs}` : `Rp ${abs}`;
}

/** Formats compact IDR values for dense chips and summary labels (e.g. Rp 50,0M). */
export function formatCompactIdr(amount: number): string {
  const sign = amount < 0 ? '-' : '';
  const abs = Math.abs(amount);
  if (abs >= 1_000_000_000) {
    return `${sign}Rp ${(abs / 1_000_000_000).toFixed(2).replace('.', ',')}B`;
  }
  if (abs >= 1_000_000) {
    return `${sign}Rp ${(abs / 1_000_000).toFixed(1).replace('.', ',')}M`;
  }
  if (abs >= 1_000) {
    return `${sign}Rp ${Math.round(abs / 1_000)}K`;
  }
  return `${sign}Rp ${Math.round(abs)}`;
}

/** Formats signed IDR values with explicit + or - prefix. */
export function formatSignedIdr(amount: number): string {
  const rounded = Math.round(amount);
  const abs = Math.abs(rounded).toLocaleString('id-ID');
  if (rounded > 0) return `+Rp ${abs}`;
  if (rounded < 0) return `-Rp ${abs}`;
  return 'Rp 0';
}

/** Formats signed percentages with explicit + or - prefix. */
export function formatSignedPct(pct: number, digits = 2): string {
  const fixed = Math.abs(pct).toFixed(digits);
  if (pct > 0) return `+${fixed}%`;
  if (pct < 0) return `-${fixed}%`;
  return `${fixed}%`;
}

/** Formats lot counts clearly. */
export function formatLots(lots: number): string {
  return `${Math.round(lots).toLocaleString('id-ID')}L`;
}
