const SENSITIVE_KEY_PATTERN =
  /token|pin|password|passwd|secret|cookie|auth|credential|jwt|otp|session_key|bearer|api_key|apikey/i;

const JWT_LIKE_PATTERN =
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*\b/g;

const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;

const SENSITIVE_QUERY_PARAM_PATTERN =
  /token|pin|password|secret|auth|jwt|key|code|session/i;

export function redactString(input: string): string {
  return input
    .replace(BEARER_PATTERN, 'Bearer [REDACTED]')
    .replace(JWT_LIKE_PATTERN, '[REDACTED_JWT]');
}

export function redactUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    for (const [key] of parsed.searchParams) {
      if (SENSITIVE_QUERY_PARAM_PATTERN.test(key)) {
        parsed.searchParams.set(key, '[REDACTED]');
      }
    }
    return redactString(parsed.toString());
  } catch {
    return redactString(rawUrl);
  }
}

export function redactHeaders(
  headers: Record<string, string>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    if (SENSITIVE_KEY_PATTERN.test(k)) {
      out[k] = '[REDACTED]';
    } else {
      out[k] = redactString(v);
    }
  }
  return out;
}

export function extractSafeHeaderNames(
  headers: Record<string, string>,
): string[] {
  return Object.keys(headers)
    .map((h) => h.toLowerCase())
    .sort();
}

export function redactJsonDeep(value: unknown, depth = 0): unknown {
  if (depth > 20) return '[MAX_DEPTH]';
  if (value === null || value === undefined) return value;

  if (typeof value === 'string') {
    return redactString(value);
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactJsonDeep(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactJsonDeep(v, depth + 1);
      }
    }
    return out;
  }
  return '[UNSUPPORTED]';
}

/**
 * Decodes JWT `exp` claim strictly in memory to show countdown warnings in UI.
 * Never returns or persists the raw token.
 */
export function decodeJwtExpiryInMemory(
  authHeaderValue: string | undefined,
): number | null {
  if (!authHeaderValue) return null;
  const raw = authHeaderValue.replace(/^Bearer\s+/i, '').trim();
  const parts = raw.split('.');
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const payloadJson = Buffer.from(parts[1], 'base64url').toString('utf8');
    const parsed = JSON.parse(payloadJson) as { exp?: unknown };
    return typeof parsed.exp === 'number' && Number.isFinite(parsed.exp)
      ? parsed.exp
      : null;
  } catch {
    return null;
  }
}
