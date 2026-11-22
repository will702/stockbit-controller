import { describe, expect, it } from 'vitest';
import {
  decodeJwtExpiryInMemory,
  extractSafeHeaderNames,
  redactHeaders,
  redactJsonDeep,
  redactUrl,
} from '../src/browser/redaction.js';

describe('Network Traffic & Secret Redaction', () => {
  const sampleJwt =
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.' +
    Buffer.from(JSON.stringify({ sub: 'user1', exp: 1893456000 })).toString('base64url') +
    '.signaturepart123';

  it('scrubs authorization, cookie, and token headers', () => {
    const redacted = redactHeaders({
      authorization: `Bearer ${sampleJwt}`,
      cookie: 'sid=secretcookie',
      'x-trading-token': 'secret-trading-123',
      'content-type': 'application/json',
    });

    expect(redacted.authorization).toBe('[REDACTED]');
    expect(redacted.cookie).toBe('[REDACTED]');
    expect(redacted['x-trading-token']).toBe('[REDACTED]');
    expect(redacted['content-type']).toBe('application/json');
  });

  it('extracts sorted lowercase header names without exposing values', () => {
    const names = extractSafeHeaderNames({
      Authorization: `Bearer ${sampleJwt}`,
      'Content-Type': 'application/json',
    });
    expect(names).toEqual(['authorization', 'content-type']);
    expect(JSON.stringify(names)).not.toContain(sampleJwt);
  });

  it('deep-redacts sensitive JSON fields and embedded JWTs', () => {
    const input = {
      symbol: 'BBCA',
      lots: 10,
      trading_pin: '123456',
      password: 'my-password',
      nested: {
        refreshToken: 'rt-secret',
        message: `Bearer ${sampleJwt}`,
        items: [{ rawJwt: sampleJwt, price: 9500 }],
      },
    };

    const scrubbed = redactJsonDeep(input) as typeof input;
    const serialized = JSON.stringify(scrubbed);

    expect(serialized).not.toContain('123456');
    expect(serialized).not.toContain('my-password');
    expect(serialized).not.toContain('rt-secret');
    expect(serialized).not.toContain(sampleJwt);
    expect(scrubbed.symbol).toBe('BBCA');
    expect(scrubbed.lots).toBe(10);
    expect(scrubbed.trading_pin).toBe('[REDACTED]');
    expect(scrubbed.nested.refreshToken).toBe('[REDACTED]');
    expect(scrubbed.nested.items[0]?.price).toBe(9500);
  });

  it('redacts sensitive URL query parameters', () => {
    const url = redactUrl(
      `https://exodus.stockbit.com/v1/quote?symbol=BBCA&token=${sampleJwt}&pin=123456`,
    );
    expect(url).toContain('symbol=BBCA');
    expect(url).not.toContain(sampleJwt);
    expect(url).not.toContain('123456');
  });

  it('decodes JWT exp claim strictly in memory', () => {
    expect(decodeJwtExpiryInMemory(`Bearer ${sampleJwt}`)).toBe(1893456000);
    expect(decodeJwtExpiryInMemory('invalid-token')).toBeNull();
    expect(decodeJwtExpiryInMemory(undefined)).toBeNull();
  });
});
