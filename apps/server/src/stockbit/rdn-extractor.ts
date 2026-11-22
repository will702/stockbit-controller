const UNRELATED_RDN_PATH_PATTERN =
  /\b(charts?|news|stream|search|watchlists?|orderbook|candles?|historical|otp|login|logout|refresh|captcha|notifications?|announcements?|company|fundamentals?|financials?|keystats|screener|bandarmologi|broker[-_]?summary|insider|valuation)\b/i;

const EXODUS_RDN_PATH_PATTERN =
  /(rdn|buying[-_]?power|trading[-_]?limit|trading[-_]?balance|account[-_/]?balance|cash[-_/]?(balance|available|on[-_]?hand|summary)|portfolio[-_/]?(summary|cash|balance|overview)|wallet|sekuritas|fund[-_/]?balance)/i;

const SENSITIVE_QUERY_PARAM_PATTERN =
  /token|pin|password|secret|auth|jwt|key|code|session/i;

const HIGH_SPEC_CASH_KEYS = new Set([
  'rdnbalance',
  'rdncash',
  'danardn',
  'cashavailable',
  'availablecash',
  'cashonhand',
  'cashbalance',
  'tradingbalance',
  'settledcash',
  'netcash',
  'withdrawalbalance',
  'withdrawbalance',
  'rdn',
]);

const GENERIC_CASH_KEYS = new Set([
  'cash',
  'balance',
  'totalcash',
  'availablebalance',
]);

const BUYING_POWER_KEYS = new Set([
  'buyingpower',
  'availablebuyingpower',
  'cashbuyingpower',
  'tradinglimit',
  'remainingtradinglimit',
  'buyinglimit',
  'buylimit',
  'equitybuyingpower',
]);

const PORTFOLIO_VALUE_KEYS = new Set([
  'portfoliovalue',
  'stockvalue',
  'totalstockvalue',
  'marketvalue',
  'currentvalue',
  'equityvalue',
  'investmentvalue',
  'totalmarketvalue',
]);

const TOTAL_EQUITY_KEYS = new Set([
  'totalequity',
  'totalasset',
  'totalassets',
  'netassetvalue',
  'accountvalue',
  'portfoliototal',
  'totalportfolio',
]);

const WRAPPER_LEAF_KEYS = ['raw', 'value', 'amount', 'unformatted'] as const;

export interface ExtractedRdnResult {
  rdnCashIdr: number;
  buyingPowerIdr: number;
  portfolioValueIdr: number;
  totalEquityIdr: number;
  pathHints: Record<string, string>;
  confidence: 'HIGH' | 'MEDIUM';
}

interface FieldMatch {
  value: number;
  path: string;
  priority: number;
  depth: number;
  highSpec: boolean;
}

export function isLikelyRdnEndpoint(host: string, path: string): boolean {
  const h = host.trim().toLowerCase();
  const p = path.trim().toLowerCase();

  if (!h || !p) return false;
  if (UNRELATED_RDN_PATH_PATTERN.test(p)) {
    return false;
  }

  if (h.includes('carina')) {
    return true;
  }

  if (p.includes('/emiten/')) {
    return false;
  }

  return EXODUS_RDN_PATH_PATTERN.test(p);
}

export function parseStockbitMoney(
  val: unknown,
  depth = 0,
): { value: number; leafSuffix?: string } | null {
  if (depth > 3 || val === null || val === undefined) return null;

  if (typeof val === 'number') {
    if (Number.isFinite(val) && val >= 0) {
      return { value: Math.round(val) };
    }
    return null;
  }

  if (typeof val === 'string') {
    let trimmed = val.trim();
    if (!trimmed || trimmed.includes('%')) return null;

    trimmed = trimmed.replace(/^(?:rp\.?|idr)\s*/i, '').trim();
    if (!trimmed || /[a-z]/i.test(trimmed)) return null;

    let normalized: string | null = null;
    if (/^\d+(\.\d{1,2})?$/.test(trimmed)) {
      normalized = trimmed;
    } else if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(trimmed)) {
      normalized = trimmed.replace(/,/g, '');
    } else if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(trimmed)) {
      normalized = trimmed.replace(/\./g, '').replace(/,/g, '.');
    }

    if (!normalized) return null;
    const num = Number(normalized);
    if (Number.isFinite(num) && num >= 0) {
      return { value: Math.round(num) };
    }
    return null;
  }

  if (typeof val === 'object' && !Array.isArray(val)) {
    const obj = val as Record<string, unknown>;
    for (const leaf of WRAPPER_LEAF_KEYS) {
      if (obj[leaf] !== undefined) {
        const inner = parseStockbitMoney(obj[leaf], depth + 1);
        if (inner) {
          return {
            value: inner.value,
            leafSuffix: inner.leafSuffix ? `${leaf}.${inner.leafSuffix}` : leaf,
          };
        }
      }
    }
  }

  return null;
}

function isBetterMatch(candidate: FieldMatch, current?: FieldMatch): boolean {
  if (!current) return true;
  if (candidate.priority !== current.priority) {
    return candidate.priority < current.priority;
  }
  return candidate.depth < current.depth;
}

export function extractRdnFromPayload(
  data: unknown,
  options: { host: string; path: string },
): ExtractedRdnResult | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return null;
  }

  const isCarinaHost = options.host.toLowerCase().includes('carina');

  let highSpecCash: FieldMatch | undefined;
  let genericCash: FieldMatch | undefined;
  let buyingPower: FieldMatch | undefined;
  let portfolioValue: FieldMatch | undefined;
  let totalEquity: FieldMatch | undefined;

  const walk = (node: unknown, prefix: string, depth: number): void => {
    if (depth > 5 || !node || typeof node !== 'object' || Array.isArray(node)) {
      return;
    }

    const obj = node as Record<string, unknown>;
    for (const [rawKey, rawVal] of Object.entries(obj)) {
      const dotPath = prefix ? `${prefix}.${rawKey}` : rawKey;
      const normKey = rawKey.toLowerCase().replace(/[^a-z0-9]/g, '');

      const parsed = parseStockbitMoney(rawVal);
      if (parsed) {
        const fullPath = parsed.leafSuffix
          ? `${dotPath}.${parsed.leafSuffix}`
          : dotPath;

        if (HIGH_SPEC_CASH_KEYS.has(normKey)) {
          const match: FieldMatch = {
            value: parsed.value,
            path: fullPath,
            priority: 1,
            depth,
            highSpec: true,
          };
          if (isBetterMatch(match, highSpecCash)) {
            highSpecCash = match;
          }
        } else if (GENERIC_CASH_KEYS.has(normKey)) {
          const match: FieldMatch = {
            value: parsed.value,
            path: fullPath,
            priority: 2,
            depth,
            highSpec: false,
          };
          if (isBetterMatch(match, genericCash)) {
            genericCash = match;
          }
        } else if (BUYING_POWER_KEYS.has(normKey)) {
          const match: FieldMatch = {
            value: parsed.value,
            path: fullPath,
            priority: 1,
            depth,
            highSpec: true,
          };
          if (isBetterMatch(match, buyingPower)) {
            buyingPower = match;
          }
        } else if (PORTFOLIO_VALUE_KEYS.has(normKey)) {
          const match: FieldMatch = {
            value: parsed.value,
            path: fullPath,
            priority: 1,
            depth,
            highSpec: false,
          };
          if (isBetterMatch(match, portfolioValue)) {
            portfolioValue = match;
          }
        } else if (TOTAL_EQUITY_KEYS.has(normKey)) {
          const match: FieldMatch = {
            value: parsed.value,
            path: fullPath,
            priority: 1,
            depth,
            highSpec: false,
          };
          if (isBetterMatch(match, totalEquity)) {
            totalEquity = match;
          }
        } else if (normKey === 'equity') {
          const match: FieldMatch = {
            value: parsed.value,
            path: fullPath,
            priority: 2,
            depth,
            highSpec: false,
          };
          if (isBetterMatch(match, totalEquity)) {
            totalEquity = match;
          }
        }
      }

      if (
        rawVal &&
        typeof rawVal === 'object' &&
        !Array.isArray(rawVal)
      ) {
        walk(rawVal, dotPath, depth + 1);
      }
    }
  };

  walk(data, '', 0);

  const hasHighSpecCashOrBp = Boolean(highSpecCash || buyingPower);
  const chosenCash =
    highSpecCash ??
    (isCarinaHost || hasHighSpecCashOrBp ? genericCash : undefined);

  if (!chosenCash && !buyingPower) {
    return null;
  }

  if (!isCarinaHost && !hasHighSpecCashOrBp) {
    return null;
  }

  const rdnCashIdr =
    chosenCash !== undefined ? chosenCash.value : buyingPower!.value;
  const buyingPowerIdr =
    buyingPower !== undefined ? buyingPower.value : rdnCashIdr;

  const portfolioValueIdr =
    portfolioValue !== undefined
      ? portfolioValue.value
      : totalEquity !== undefined && totalEquity.value >= rdnCashIdr
        ? totalEquity.value - rdnCashIdr
        : 0;

  const totalEquityIdr =
    totalEquity !== undefined
      ? totalEquity.value
      : rdnCashIdr + portfolioValueIdr;

  const pathHints: Record<string, string> = {};
  if (chosenCash) pathHints.rdnCash = chosenCash.path;
  if (buyingPower) pathHints.buyingPower = buyingPower.path;
  if (portfolioValue) pathHints.portfolioValue = portfolioValue.path;
  if (totalEquity) pathHints.totalEquity = totalEquity.path;

  return {
    rdnCashIdr,
    buyingPowerIdr,
    portfolioValueIdr,
    totalEquityIdr,
    pathHints,
    confidence: hasHighSpecCashOrBp ? 'HIGH' : 'MEDIUM',
  };
}

export function sanitizeAutoBindPath(rawPath: string): string {
  try {
    const trimmed = rawPath.trim();
    const baseUrl = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://stockbit.com${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;
    const parsed = new URL(baseUrl);
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (SENSITIVE_QUERY_PARAM_PATTERN.test(key)) {
        parsed.searchParams.delete(key);
      }
    }
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    const [pathOnly] = rawPath.split('?');
    return pathOnly && pathOnly.startsWith('/')
      ? pathOnly
      : `/${pathOnly ?? ''}`;
  }
}
