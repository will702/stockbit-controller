import type { FastifyInstance } from 'fastify';
import {
  SyncRdnNowSchema,
  UpdateRdnSyncConfigSchema,
} from '@stockbit-controller/shared';
import type { PortfolioSync } from '../stockbit/portfolio-sync.js';
import type { RiskGuard } from '../engine/risk-guard.js';

export function registerPortfolioRoutes(
  app: FastifyInstance,
  deps: {
    portfolioSync: PortfolioSync;
    riskGuard: RiskGuard;
  },
): void {
  app.get('/api/portfolio', async () => {
    return deps.portfolioSync.refreshAll(deps.riskGuard.getTradingMode());
  });

  app.post('/api/portfolio/refresh', async () => {
    return deps.portfolioSync.refreshAll(deps.riskGuard.getTradingMode());
  });

  app.post('/api/portfolio/rdn-sync/config', async (req, reply) => {
    const parsed = UpdateRdnSyncConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    deps.portfolioSync.setAutoSyncConfig(parsed.data);
    return { portfolio: deps.portfolioSync.getSnapshot() };
  });

  app.post('/api/portfolio/rdn-sync/sync-now', async (req, reply) => {
    const parsed = SyncRdnNowSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    if (parsed.data?.applyToDryRun) {
      deps.portfolioSync.applyLiveRdnToDryRun(parsed.data.accountIds);
    }
    const portfolio = await deps.portfolioSync.refreshAll(
      deps.riskGuard.getTradingMode(),
      parsed.data?.accountIds
        ? { targetAccountIds: parsed.data.accountIds }
        : undefined,
    );
    return { portfolio };
  });
}
