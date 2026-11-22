import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  EndpointActionSchema,
  UpsertEndpointBindingSchema,
  isReadEndpointAction,
  type SystemStateSnapshot,
} from '@stockbit-controller/shared';
import type { EndpointsRepo } from '../db/repos/endpoints-repo.js';
import type { SessionManager } from '../browser/session-manager.js';
import type { NetworkObserver } from '../browser/network-observer.js';
import {
  executeInPageFetch,
  type ControllerOriginTracker,
} from '../browser/page-proxy.js';
import { redactJsonDeep, redactString, redactUrl } from '../browser/redaction.js';
import type { WsHub } from '../ws/hub.js';

const TestReadSchema = z.object({
  accountId: z.string().min(1),
  params: z.record(z.string()).default({}),
});

function resolveUrlTemplate(
  host: string,
  urlTemplate: string,
  params: Record<string, string>,
): string {
  const cleanHost = host.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  if (cleanHost !== 'stockbit.com' && !cleanHost.endsWith('.stockbit.com')) {
    throw new Error(`Invalid Stockbit host: ${cleanHost}`);
  }

  let resolvedPath = urlTemplate.trim();
  if (/^https?:\/\//i.test(resolvedPath)) {
    const u = new URL(resolvedPath);
    resolvedPath = `${u.pathname}${u.search}`;
  }
  if (!resolvedPath.startsWith('/')) {
    resolvedPath = `/${resolvedPath}`;
  }

  const defaults: Record<string, string> = {
    symbol: 'BBCA',
    ticker: 'BBCA',
    query: 'BBCA',
    q: 'BBCA',
    ...params,
  };

  resolvedPath = resolvedPath.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, key: string) => {
    const val = defaults[key];
    return val !== undefined ? encodeURIComponent(val) : `{${key}}`;
  });

  return `https://${cleanHost}${resolvedPath}`;
}

export function registerEndpointRoutes(
  app: FastifyInstance,
  deps: {
    getSystemState: () => SystemStateSnapshot;
    endpointsRepo: EndpointsRepo;
    sessionManager: SessionManager;
    networkObserver: NetworkObserver;
    originTracker: ControllerOriginTracker;
    wsHub: WsHub;
    onPortfolioEndpointChanged?: () => void;
  },
): void {
  const broadcastBindingUpdate = () => {
    deps.wsHub.broadcast({
      type: 'ENDPOINT_BINDING_UPDATED',
      payload: deps.endpointsRepo.list(),
    });
    deps.wsHub.broadcast({
      type: 'SYSTEM_STATE',
      payload: deps.getSystemState(),
    });
  };

  const notifyIfPortfolioAction = (action: string) => {
    if (
      action === 'carina.cash' ||
      action === 'carina.portfolio' ||
      action === 'carina.open_orders'
    ) {
      deps.onPortfolioEndpointChanged?.();
    }
  };

  app.get('/api/endpoints', async () => {
    return { bindings: deps.endpointsRepo.list() };
  });

  app.put<{ Params: { action: string } }>(
    '/api/endpoints/:action',
    async (req, reply) => {
      const actionParse = EndpointActionSchema.safeParse(req.params.action);
      if (!actionParse.success) {
        return reply.code(400).send({ error: 'Unknown endpoint action' });
      }
      const bodyParse = UpsertEndpointBindingSchema.safeParse(req.body);
      if (!bodyParse.success) {
        return reply.code(400).send({ error: bodyParse.error.flatten() });
      }

      const binding = deps.endpointsRepo.upsert(
        actionParse.data,
        bodyParse.data,
      );
      broadcastBindingUpdate();
      notifyIfPortfolioAction(actionParse.data);
      return { binding };
    },
  );

  app.delete<{ Params: { action: string } }>(
    '/api/endpoints/:action',
    async (req, reply) => {
      const actionParse = EndpointActionSchema.safeParse(req.params.action);
      if (!actionParse.success) {
        return reply.code(400).send({ error: 'Unknown endpoint action' });
      }
      const deleted = deps.endpointsRepo.delete(actionParse.data);
      if (!deleted) {
        return reply.code(404).send({ error: 'Binding not found' });
      }
      broadcastBindingUpdate();
      return { ok: true };
    },
  );

  app.post<{ Params: { action: string } }>(
    '/api/endpoints/:action/test-read',
    async (req, reply) => {
      const actionParse = EndpointActionSchema.safeParse(req.params.action);
      if (!actionParse.success) {
        return reply.code(400).send({ error: 'Unknown endpoint action' });
      }
      const action = actionParse.data;
      if (!isReadEndpointAction(action)) {
        return reply.code(400).send({
          error:
            'Phase 1 test-read strictly forbids WRITE actions. Only read-only GET endpoints can be tested.',
        });
      }

      const binding = deps.endpointsRepo.getByAction(action);
      if (!binding) {
        return reply
          .code(404)
          .send({ error: `Action ${action} is not bound yet.` });
      }
      if (binding.method !== 'GET') {
        return reply.code(400).send({
          error: `Refusing to run test-read on non-GET method (${binding.method}).`,
        });
      }

      const parsedBody = TestReadSchema.safeParse(req.body);
      if (!parsedBody.success) {
        return reply.code(400).send({ error: parsedBody.error.flatten() });
      }

      const { accountId, params } = parsedBody.data;
      const page = deps.sessionManager.getPage(accountId);
      if (!page) {
        return reply.code(409).send({
          error: 'Target account Chrome window is not open.',
        });
      }

      try {
        const targetUrl = resolveUrlTemplate(
          binding.host,
          binding.urlTemplate,
          params,
        );
        const headers = deps.networkObserver.getInMemoryHeadersForHost(
          accountId,
          binding.host,
        );

        const result = await executeInPageFetch(
          accountId,
          page,
          deps.originTracker,
          {
            url: targetUrl,
            method: 'GET',
            headers,
          },
        );

        if (result.ok) {
          deps.endpointsRepo.upsert(action, {
            host: binding.host,
            method: binding.method,
            urlTemplate: binding.urlTemplate,
            requiredHeaders: binding.requiredHeaders,
            bodyTemplate: binding.bodyTemplate,
            responsePathHints: binding.responsePathHints,
            sampleStatus: result.status,
            verifiedAt: new Date().toISOString(),
            notes: binding.notes,
          });
          broadcastBindingUpdate();
          notifyIfPortfolioAction(action);
        }

        return {
          action,
          status: result.status,
          ok: result.ok,
          latencyMs: result.latencyMs,
          url: redactUrl(targetUrl),
          dataRedacted:
            result.data !== null
              ? redactJsonDeep(result.data)
              : redactString(result.rawText.slice(0, 8192)),
        };
      } catch (err) {
        return reply.code(500).send({
          error: err instanceof Error ? err.message : String(err),
        });
      }
    },
  );
}
