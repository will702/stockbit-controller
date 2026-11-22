import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ServerConfig } from './config.js';

export function timingSafeEqualStr(a: string, b: string): boolean {
  const aBuf = Buffer.from(a, 'utf8');
  const bBuf = Buffer.from(b, 'utf8');
  if (aBuf.length !== bBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(aBuf, bBuf);
}

export function isLoopbackHost(hostHeader: string | undefined): boolean {
  if (!hostHeader) return false;
  return /^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(hostHeader.trim());
}

export function extractWsToken(url: string): string | null {
  try {
    const parsed = new URL(url, 'http://127.0.0.1');
    return parsed.searchParams.get('token');
  } catch {
    return null;
  }
}

export function registerSecurityHooks(
  app: FastifyInstance,
  config: ServerConfig,
): void {
  app.addHook(
    'onRequest',
    async (req: FastifyRequest, reply: FastifyReply) => {
      if (!isLoopbackHost(req.headers.host)) {
        return reply.code(403).send({ error: 'Forbidden host: loopback only' });
      }

      const origin = req.headers.origin;
      if (origin !== undefined && !config.allowedOrigins.has(origin)) {
        return reply.code(403).send({ error: 'Forbidden origin' });
      }

      const pathOnly = req.url.split('?')[0] ?? req.url;

      if (pathOnly === '/api/health') {
        return;
      }

      if (pathOnly.startsWith('/api/')) {
        const headerVal = req.headers['x-sbc-token'];
        const token = typeof headerVal === 'string' ? headerVal : '';
        if (!token || !timingSafeEqualStr(token, config.sessionSecret)) {
          return reply.code(401).send({ error: 'Unauthorized: invalid session token' });
        }
        return;
      }

      if (pathOnly === '/ws') {
        const token = extractWsToken(req.url);
        if (!token || !timingSafeEqualStr(token, config.sessionSecret)) {
          return reply.code(401).send({ error: 'Unauthorized WebSocket token' });
        }
      }
    },
  );
}
