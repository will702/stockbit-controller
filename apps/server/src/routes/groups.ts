import type { FastifyInstance } from 'fastify';
import {
  CreateGroupInputSchema,
  UpdateGroupInputSchema,
} from '@stockbit-controller/shared';
import type { GroupsRepo } from '../db/repos/groups-repo.js';
import type { SessionManager } from '../browser/session-manager.js';
import type { WsHub } from '../ws/hub.js';

export function registerGroupRoutes(
  app: FastifyInstance,
  deps: {
    groupsRepo: GroupsRepo;
    sessionManager: SessionManager;
    wsHub: WsHub;
  },
): void {
  const broadcastGroupsAndAccounts = () => {
    deps.wsHub.broadcast({
      type: 'GROUPS_UPDATED',
      payload: deps.groupsRepo.list(),
    });
    deps.wsHub.broadcast({
      type: 'ACCOUNTS_UPDATED',
      payload: deps.sessionManager.listAccountsWithRuntime(),
    });
  };

  app.get('/api/groups', async () => {
    return { groups: deps.groupsRepo.list() };
  });

  app.post('/api/groups', async (req, reply) => {
    const parsed = CreateGroupInputSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    try {
      const group = deps.groupsRepo.create(parsed.data);
      broadcastGroupsAndAccounts();
      return reply.code(201).send({ group });
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : 'Failed to create group',
      });
    }
  });

  app.patch<{ Params: { id: string } }>(
    '/api/groups/:id',
    async (req, reply) => {
      const parsed = UpdateGroupInputSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: parsed.error.flatten() });
      }
      const updated = deps.groupsRepo.update(req.params.id, parsed.data);
      if (!updated) {
        return reply.code(404).send({ error: 'Group not found' });
      }
      broadcastGroupsAndAccounts();
      return { group: updated };
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/groups/:id',
    async (req, reply) => {
      const deleted = deps.groupsRepo.delete(req.params.id);
      if (!deleted) {
        return reply.code(404).send({ error: 'Group not found' });
      }
      broadcastGroupsAndAccounts();
      return { ok: true };
    },
  );
}
