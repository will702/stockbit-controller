import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { SystemStateSnapshot } from '@stockbit-controller/shared';
import type { MarketFeed } from '../stockbit/market-feed.js';
import type { WsHub } from '../ws/hub.js';

const WatchSymbolSchema = z.object({
  symbol: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{2,10}$/, 'Invalid symbol'),
});

export function registerMarketRoutes(
  app: FastifyInstance,
  deps: {
    marketFeed: MarketFeed;
    getSystemState: () => SystemStateSnapshot;
    wsHub: WsHub;
  },
): void {
  app.get('/api/market/watch', async () => {
    const sym = deps.marketFeed.getWatchedSymbol();
    const market = await deps.marketFeed.getMarketForSymbol(sym);
    return market;
  });

  app.post('/api/market/watch', async (req, reply) => {
    const parsed = WatchSymbolSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    const sym = deps.marketFeed.setWatchedSymbol(parsed.data.symbol);
    const market = await deps.marketFeed.getMarketForSymbol(sym);
    deps.wsHub.broadcast({ type: 'MARKET_TICK', payload: market });
    deps.wsHub.broadcast({
      type: 'SYSTEM_STATE',
      payload: deps.getSystemState(),
    });
    return market;
  });

  app.get<{ Params: { symbol: string } }>(
    '/api/market/:symbol',
    async (req, reply) => {
      const clean = req.params.symbol.trim().toUpperCase();
      if (!/^[A-Z0-9-]{2,10}$/.test(clean)) {
        return reply.code(400).send({ error: 'Invalid IDX ticker symbol' });
      }
      return deps.marketFeed.getMarketForSymbol(clean);
    },
  );
}
