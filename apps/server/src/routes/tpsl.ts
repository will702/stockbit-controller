import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  BulkCreateTpSlInputSchema,
  MoveBreakevenInputSchema,
  UpdateTpSlRuleInputSchema,
} from '@stockbit-controller/shared';
import type { TpSlEngine } from '../engine/tpsl-engine.js';

const CancelNativeSchema = z.object({
  accountId: z.string().min(1),
  symbol: z.string().optional().default(''),
});

export function registerTpSlRoutes(
  app: FastifyInstance,
  deps: {
    tpslEngine: TpSlEngine;
  },
): void {
  app.get('/api/tpsl/rules', async () => {
    const rules = deps.tpslEngine.listRules();
    const nativeAutoOrders = await deps.tpslEngine.listNativeAutoOrders();
    return { rules, nativeAutoOrders };
  });

  app.post('/api/tpsl/bulk', async (req, reply) => {
    const parsed = BulkCreateTpSlInputSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    try {
      const result = await deps.tpslEngine.createBulkRules(parsed.data);
      return result;
    } catch (err) {
      return reply
        .code(400)
        .send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/tpsl/breakeven', async (req, reply) => {
    const parsed = MoveBreakevenInputSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    try {
      const result = await deps.tpslEngine.moveSlToBreakeven(parsed.data);
      return result;
    } catch (err) {
      return reply
        .code(400)
        .send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/tpsl/resume-all', async (_req, reply) => {
    try {
      const resumedCount = await deps.tpslEngine.resumeAllPausedAfterRestart();
      return { resumedCount };
    } catch (err) {
      return reply
        .code(400)
        .send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.patch<{ Params: { id: string } }>(
    '/api/tpsl/rules/:id',
    async (req, reply) => {
      const parsed = UpdateTpSlRuleInputSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: parsed.error.flatten() });
      }
      try {
        const rule = await deps.tpslEngine.updateRule(req.params.id, parsed.data);
        return { rule };
      } catch (err) {
        return reply
          .code(400)
          .send({ error: err instanceof Error ? err.message : String(err) });
      }
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/tpsl/rules/:id/pause',
    async (req, reply) => {
      try {
        const rule = await deps.tpslEngine.pauseRule(req.params.id);
        return { rule };
      } catch (err) {
        return reply
          .code(400)
          .send({ error: err instanceof Error ? err.message : String(err) });
      }
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/tpsl/rules/:id/resume',
    async (req, reply) => {
      try {
        const rule = await deps.tpslEngine.resumeRule(req.params.id);
        return { rule };
      } catch (err) {
        return reply
          .code(400)
          .send({ error: err instanceof Error ? err.message : String(err) });
      }
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/tpsl/rules/:id',
    async (req, reply) => {
      try {
        const rule = await deps.tpslEngine.cancelRule(req.params.id);
        return { rule };
      } catch (err) {
        return reply
          .code(400)
          .send({ error: err instanceof Error ? err.message : String(err) });
      }
    },
  );

  app.post<{ Params: { autoOrderId: string } }>(
    '/api/tpsl/native/:autoOrderId/cancel',
    async (req, reply) => {
      const parsed = CancelNativeSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: parsed.error.flatten() });
      }
      try {
        await deps.tpslEngine.cancelNativeAutoOrder(
          parsed.data.accountId,
          req.params.autoOrderId,
          parsed.data.symbol,
        );
        return { ok: true };
      } catch (err) {
        return reply
          .code(400)
          .send({ error: err instanceof Error ? err.message : String(err) });
      }
    },
  );
}
