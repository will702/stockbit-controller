import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { OrderIntentSchema, SHARES_PER_LOT } from '@stockbit-controller/shared';
import type { OrdersRepo } from '../db/repos/orders-repo.js';
import type { OrderOrchestrator } from '../engine/order-orchestrator.js';

function csvEscape(val: string | number | null | undefined): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

const ExecuteOrderSchema = z.object({
  previewToken: z.string().min(1),
  idempotencyKey: z.string().min(1).max(120).optional(),
});

const PanicSellPreviewSchema = z.object({
  symbol: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{2,10}$/),
  accountIds: z.array(z.string().min(1)).optional(),
  ticksBelowBid: z.number().int().min(0).max(20).default(2),
  isFca: z.boolean().default(false),
});

const AmendOrderSchema = z.object({
  accountId: z.string().min(1),
  newPrice: z.number().int().positive(),
  newLots: z.number().int().positive(),
  isFca: z.boolean().default(false),
});

const CancelOrderSchema = z.object({
  accountId: z.string().min(1),
  symbol: z.string().optional().default(''),
});

const CancelAllSchema = z
  .object({
    symbol: z.string().optional(),
    accountIds: z.array(z.string().min(1)).optional(),
  })
  .optional();

export function registerOrderRoutes(
  app: FastifyInstance,
  deps: {
    ordersRepo: OrdersRepo;
    orchestrator: OrderOrchestrator;
  },
): void {
  app.get('/api/orders/history', async () => {
    return { batches: deps.ordersRepo.listRecentBatches(50) };
  });

  app.get('/api/orders/export.csv', async (_req, reply) => {
    const batches = deps.ordersRepo.listRecentBatches(500);
    const lines: string[] = [
      'timestamp_utc,batch_id,mode,account_label,symbol,side,price,lots,gross_idr,status,broker_order_id,latency_ms,error',
    ];
    for (const batch of batches) {
      for (const leg of batch.legs) {
        const gross = leg.lots * SHARES_PER_LOT * leg.price;
        lines.push(
          [
            batch.createdAt,
            batch.id,
            batch.dryRun ? 'DRY_RUN' : 'LIVE',
            leg.accountLabel,
            batch.symbol,
            batch.side,
            leg.price,
            leg.lots,
            gross,
            leg.status,
            leg.brokerOrderId ?? '',
            leg.latencyMs ?? '',
            leg.errorMessage ?? '',
          ]
            .map(csvEscape)
            .join(','),
        );
      }
    }

    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header(
        'Content-Disposition',
        'attachment; filename="stockbit-trade-journal.csv"',
      )
      .send(`${lines.join('\n')}\n`);
  });

  app.post('/api/orders/preview', async (req, reply) => {
    const parsed = OrderIntentSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    try {
      const preview = await deps.orchestrator.previewOrder(parsed.data);
      return { preview };
    } catch (err) {
      return reply
        .code(400)
        .send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/orders/panic-sell/preview', async (req, reply) => {
    const parsed = PanicSellPreviewSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    try {
      const preview = await deps.orchestrator.buildPanicSellPreview(
        parsed.data.symbol,
        parsed.data.accountIds,
        parsed.data.ticksBelowBid,
        parsed.data.isFca,
      );
      return { preview };
    } catch (err) {
      return reply
        .code(400)
        .send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/orders/execute', async (req, reply) => {
    const parsed = ExecuteOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    try {
      const batch = await deps.orchestrator.executePreview(
        parsed.data.previewToken,
        parsed.data.idempotencyKey,
      );
      return { batch };
    } catch (err) {
      return reply
        .code(400)
        .send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post<{ Params: { orderId: string } }>(
    '/api/orders/:orderId/amend',
    async (req, reply) => {
      const parsed = AmendOrderSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: parsed.error.flatten() });
      }
      try {
        await deps.orchestrator.amendOrder(
          parsed.data.accountId,
          req.params.orderId,
          parsed.data.newPrice,
          parsed.data.newLots,
          parsed.data.isFca,
        );
        return { ok: true };
      } catch (err) {
        return reply
          .code(400)
          .send({ error: err instanceof Error ? err.message : String(err) });
      }
    },
  );

  app.post<{ Params: { orderId: string } }>(
    '/api/orders/:orderId/cancel',
    async (req, reply) => {
      const parsed = CancelOrderSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: parsed.error.flatten() });
      }
      try {
        await deps.orchestrator.cancelOrder(
          parsed.data.accountId,
          req.params.orderId,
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

  app.post('/api/orders/cancel-all', async (req, reply) => {
    const parsed = CancelAllSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    try {
      const result = await deps.orchestrator.cancelAllOpenOrders(parsed.data);
      return result;
    } catch (err) {
      return reply
        .code(400)
        .send({ error: err instanceof Error ? err.message : String(err) });
    }
  });
}
