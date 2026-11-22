import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  CreateAccountInputSchema,
  UpdateAccountInputSchema,
} from '@stockbit-controller/shared';
import type { AccountsRepo } from '../db/repos/accounts-repo.js';
import type { GroupsRepo } from '../db/repos/groups-repo.js';
import type { SessionManager } from '../browser/session-manager.js';
import type { WsHub } from '../ws/hub.js';

const LaunchAllBodySchema = z
  .object({
    accountIds: z.array(z.string()).optional(),
    staggerMs: z.number().int().min(200).max(10_000).optional(),
  })
  .optional();

export function registerAccountRoutes(
  app: FastifyInstance,
  deps: {
    accountsRepo: AccountsRepo;
    groupsRepo: GroupsRepo;
    sessionManager: SessionManager;
    wsHub: WsHub;
    onAccountsChanged?: () => Promise<void>;
  },
): void {
  const broadcastAccountsAndGroups = () => {
    deps.wsHub.broadcast({
      type: 'ACCOUNTS_UPDATED',
      payload: deps.sessionManager.listAccountsWithRuntime(),
    });
    deps.wsHub.broadcast({
      type: 'GROUPS_UPDATED',
      payload: deps.groupsRepo.list(),
    });
    if (deps.onAccountsChanged) {
      void deps.onAccountsChanged();
    }
  };

  app.get('/api/accounts', async () => {
    return { accounts: deps.sessionManager.listAccountsWithRuntime() };
  });

  app.post('/api/accounts', async (req, reply) => {
    const parsed = CreateAccountInputSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    const created = deps.accountsRepo.create(parsed.data);
    broadcastAccountsAndGroups();
    return reply.code(201).send({
      account: deps.sessionManager.getAccountWithRuntime(created.id),
    });
  });

  app.patch<{ Params: { id: string } }>(
    '/api/accounts/:id',
    async (req, reply) => {
      const parsed = UpdateAccountInputSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: parsed.error.flatten() });
      }
      const updated = deps.accountsRepo.update(req.params.id, parsed.data);
      if (!updated) {
        return reply.code(404).send({ error: 'Account not found' });
      }
      broadcastAccountsAndGroups();
      return {
        account: deps.sessionManager.getAccountWithRuntime(updated.id),
      };
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/accounts/:id',
    async (req, reply) => {
      if (deps.sessionManager.isOpen(req.params.id)) {
        return reply.code(409).send({
          error: 'Close this account Chrome window before deleting the profile.',
        });
      }
      const deleted = deps.accountsRepo.delete(req.params.id);
      if (!deleted) {
        return reply.code(404).send({ error: 'Account not found' });
      }
      broadcastAccountsAndGroups();
      return { ok: true };
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/accounts/:id/launch',
    async (req, reply) => {
      try {
        const account = await deps.sessionManager.launchAccount(req.params.id);
        return { account };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return reply.code(400).send({ error: msg });
      }
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/accounts/:id/close',
    async (req) => {
      await deps.sessionManager.closeAccount(req.params.id);
      return {
        account: deps.sessionManager.getAccountWithRuntime(req.params.id),
      };
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/accounts/:id/focus',
    async (req, reply) => {
      try {
        await deps.sessionManager.focusAccount(req.params.id);
        return { ok: true };
      } catch (err) {
        return reply
          .code(400)
          .send({ error: err instanceof Error ? err.message : String(err) });
      }
    },
  );

  app.post('/api/accounts/launch-all', async (req, reply) => {
    const parsed = LaunchAllBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    const result = await deps.sessionManager.launchAll(
      parsed.data?.accountIds,
      parsed.data?.staggerMs ?? 1200,
    );
    return result;
  });

  app.post('/api/accounts/close-all', async () => {
    await deps.sessionManager.closeAll();
    return { ok: true };
  });
}
