import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { SystemStateSnapshot } from '@stockbit-controller/shared';
import type { NetworkObserver } from '../browser/network-observer.js';
import type { SessionManager } from '../browser/session-manager.js';
import type { EndpointsRepo } from '../db/repos/endpoints-repo.js';
import type { WsHub } from '../ws/hub.js';

const ToggleRecordingSchema = z.object({
  accountId: z.string().min(1),
  enabled: z.boolean(),
});

export function registerInspectorRoutes(
  app: FastifyInstance,
  deps: {
    getSystemState: () => SystemStateSnapshot;
    networkObserver: NetworkObserver;
    sessionManager: SessionManager;
    endpointsRepo: EndpointsRepo;
    wsHub: WsHub;
  },
): void {
  app.get('/api/inspector/events', async () => {
    return {
      events: deps.networkObserver.getCapturedEvents(),
      recordingAccountIds: deps.networkObserver.getRecordingAccountIds(),
    };
  });

  app.post('/api/inspector/recording', async (req, reply) => {
    const parsed = ToggleRecordingSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    const { accountId, enabled } = parsed.data;
    deps.networkObserver.setRecording(accountId, enabled);

    const updatedAccount = deps.sessionManager.getAccountWithRuntime(accountId);
    if (updatedAccount) {
      deps.wsHub.broadcast({
        type: 'ACCOUNT_STATE',
        payload: updatedAccount,
      });
    }
    deps.wsHub.broadcast({
      type: 'SYSTEM_STATE',
      payload: deps.getSystemState(),
    });

    return {
      recordingAccountIds: deps.networkObserver.getRecordingAccountIds(),
    };
  });

  app.delete('/api/inspector/events', async () => {
    deps.networkObserver.clearCapturedEvents();
    deps.wsHub.broadcast({ type: 'CAPTURES_CLEARED' });
    return { ok: true };
  });

  app.get('/api/inspector/export', async () => {
    return {
      exportedAt: new Date().toISOString(),
      note: 'All authorization headers, cookies, PINs, tokens, and JWTs have been scrubbed.',
      bindings: deps.endpointsRepo.list(),
      capturedEvents: deps.networkObserver.getCapturedEvents(),
    };
  });
}
