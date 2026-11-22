import type { FastifyInstance } from 'fastify';
import {
  SimulateMasterEventInputSchema,
  UpsertCopyTradeRuleInputSchema,
} from '@stockbit-controller/shared';
import type { CopyTradeRepo } from '../db/repos/copy-trade-repo.js';
import type { CopyTradeEngine } from '../engine/copy-trade-engine.js';
import type { WsHub } from '../ws/hub.js';

export function registerCopyTradeRoutes(
  app: FastifyInstance,
  deps: {
    copyTradeRepo: CopyTradeRepo;
    copyTradeEngine: CopyTradeEngine;
    wsHub: WsHub;
    onSystemUpdated: () => void;
  },
): void {
  const broadcastRules = () => {
    deps.wsHub.broadcast({
      type: 'COPY_TRADE_RULES_UPDATED',
      payload: deps.copyTradeRepo.listRules(),
    });
    deps.onSystemUpdated();
  };

  app.get('/api/copy-trade', async () => {
    return {
      rules: deps.copyTradeEngine.listRules(),
      proposals: deps.copyTradeEngine.listProposals(),
      auditLog: deps.copyTradeEngine.listAuditLog(50),
    };
  });

  app.put('/api/copy-trade/rules', async (req, reply) => {
    const parsed = UpsertCopyTradeRuleInputSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    try {
      const rule = deps.copyTradeRepo.upsertRule(parsed.data);
      broadcastRules();
      return { rule };
    } catch (err) {
      return reply
        .code(400)
        .send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.delete<{ Params: { id: string } }>(
    '/api/copy-trade/rules/:id',
    async (req, reply) => {
      const deleted = deps.copyTradeRepo.deleteRule(req.params.id);
      if (!deleted) {
        return reply.code(404).send({ error: 'Copy-trade rule not found' });
      }
      broadcastRules();
      return { ok: true };
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/copy-trade/proposals/:id/approve',
    async (req, reply) => {
      try {
        const result = await deps.copyTradeEngine.approveProposal(req.params.id);
        return result;
      } catch (err) {
        return reply
          .code(400)
          .send({ error: err instanceof Error ? err.message : String(err) });
      }
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/copy-trade/proposals/:id/reject',
    async (req, reply) => {
      try {
        const proposal = deps.copyTradeEngine.rejectProposal(req.params.id);
        return { proposal };
      } catch (err) {
        return reply
          .code(400)
          .send({ error: err instanceof Error ? err.message : String(err) });
      }
    },
  );

  app.post('/api/copy-trade/simulate-master', async (req, reply) => {
    const parsed = SimulateMasterEventInputSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    try {
      const res = await deps.copyTradeEngine.simulateMasterEvent(parsed.data);
      return res;
    } catch (err) {
      return reply
        .code(400)
        .send({ error: err instanceof Error ? err.message : String(err) });
    }
  });
}
