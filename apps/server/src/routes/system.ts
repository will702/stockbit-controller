import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  getIdxMarketSession,
  isReadEndpointAction,
  TradingModeSchema,
  type SystemStateSnapshot,
} from '@stockbit-controller/shared';
import type { EndpointsRepo } from '../db/repos/endpoints-repo.js';
import {
  DEFAULT_DRY_RUN_CASH_IDR,
  type DryRunRepo,
} from '../db/repos/dry-run-repo.js';
import type { NetworkObserver } from '../browser/network-observer.js';
import type { RiskGuard } from '../engine/risk-guard.js';
import type { MarketFeed } from '../stockbit/market-feed.js';
import type { PortfolioSync } from '../stockbit/portfolio-sync.js';
import type { TpSlRepo } from '../db/repos/tpsl-repo.js';
import type { TpSlEngine } from '../engine/tpsl-engine.js';
import type { CopyTradeRepo } from '../db/repos/copy-trade-repo.js';
import type { CopyTradeEngine } from '../engine/copy-trade-engine.js';
import type { WsHub } from '../ws/hub.js';

const SetTradingModeSchema = z.object({
  mode: TradingModeSchema,
  confirmPhrase: z.string().optional(),
});

const KillSwitchSchema = z.object({
  halted: z.boolean(),
});

const DryRunResetSchema = z
  .object({
    seedCashIdr: z.number().int().nonnegative().optional(),
  })
  .optional();

const SetWalletCashSchema = z.object({
  cashIdr: z.number().int().nonnegative(),
});

export function buildSystemStateSnapshot(
  startedAtMs: number,
  endpointsRepo: EndpointsRepo,
  networkObserver: NetworkObserver,
  riskGuard: RiskGuard,
  marketFeed: MarketFeed,
  tpslRepo: TpSlRepo,
  copyTradeRepo: CopyTradeRepo,
  copyTradeEngine: CopyTradeEngine,
): SystemStateSnapshot {
  const bindings = endpointsRepo.list();
  let boundReadCount = 0;
  let boundWriteCount = 0;
  for (const b of bindings) {
    if (isReadEndpointAction(b.action)) {
      boundReadCount += 1;
    } else {
      boundWriteCount += 1;
    }
  }

  const allRules = tpslRepo.list();
  const armedTpSlCount = allRules.filter((r) => r.status === 'ARMED').length;
  const pausedAfterRestartCount = allRules.filter(
    (r) => r.status === 'PAUSED_AFTER_RESTART',
  ).length;
  const copyTradeEnabledCount = copyTradeRepo
    .listRules()
    .filter((r) => r.enabled).length;
  const pendingCopyProposalsCount = copyTradeEngine.getPendingProposalsCount();

  return {
    phase: 4,
    tradingMode: riskGuard.getTradingMode(),
    liveExecutionUnlocked: riskGuard.isLiveExecutionUnlocked(),
    emergencyHalt: riskGuard.isEmergencyHalted(),
    watchedSymbol: marketFeed.getWatchedSymbol(),
    dryRunSeedCashIdr: DEFAULT_DRY_RUN_CASH_IDR,
    armedTpSlCount,
    pausedAfterRestartCount,
    copyTradeEnabledCount,
    pendingCopyProposalsCount,
    idxSession: getIdxMarketSession(),
    uptimeSec: Math.floor((Date.now() - startedAtMs) / 1000),
    boundReadCount,
    boundWriteCount,
    recordingAccountIds: networkObserver.getRecordingAccountIds(),
  };
}

export function registerSystemRoutes(
  app: FastifyInstance,
  deps: {
    startedAtMs: number;
    getSystemState: () => SystemStateSnapshot;
    riskGuard: RiskGuard;
    dryRunRepo: DryRunRepo;
    tpslRepo: TpSlRepo;
    tpslEngine: TpSlEngine;
    portfolioSync: PortfolioSync;
    wsHub: WsHub;
  },
): void {
  const broadcastSystem = () => {
    deps.wsHub.broadcast({
      type: 'SYSTEM_STATE',
      payload: deps.getSystemState(),
    });
  };

  app.get('/api/health', async () => {
    return {
      ok: true,
      phase: 4,
      mode: deps.riskGuard.getTradingMode(),
      halted: deps.riskGuard.isEmergencyHalted(),
      uptimeSec: Math.floor((Date.now() - deps.startedAtMs) / 1000),
    };
  });

  app.get('/api/system', async () => {
    return deps.getSystemState();
  });

  app.post('/api/system/trading-mode', async (req, reply) => {
    const parsed = SetTradingModeSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    try {
      const mode = deps.riskGuard.setTradingMode(
        parsed.data.mode,
        parsed.data.confirmPhrase,
      );
      broadcastSystem();
      await deps.portfolioSync.refreshAll(mode);
      return { system: deps.getSystemState() };
    } catch (err) {
      return reply
        .code(400)
        .send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/system/kill-switch', async (req, reply) => {
    const parsed = KillSwitchSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    deps.riskGuard.setEmergencyHalt(parsed.data.halted);
    broadcastSystem();
    return { system: deps.getSystemState() };
  });

  app.post('/api/system/dry-run/reset', async (req, reply) => {
    const parsed = DryRunResetSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.flatten() });
    }
    deps.dryRunRepo.resetAll(
      parsed.data?.seedCashIdr ?? DEFAULT_DRY_RUN_CASH_IDR,
    );
    deps.tpslRepo.cancelAllDryRun();
    deps.portfolioSync.markDryRunManualOverride();
    const portfolio = await deps.portfolioSync.refreshAll(
      deps.riskGuard.getTradingMode(),
    );
    await deps.tpslEngine.broadcastAllState();
    return { portfolio };
  });

  app.patch<{ Params: { accountId: string } }>(
    '/api/system/dry-run/wallet/:accountId',
    async (req, reply) => {
      const parsed = SetWalletCashSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: parsed.error.flatten() });
      }
      const wallet = deps.dryRunRepo.setWalletCash(
        req.params.accountId,
        parsed.data.cashIdr,
      );
      deps.portfolioSync.markDryRunManualOverride(req.params.accountId);
      const portfolio = await deps.portfolioSync.refreshAll(
        deps.riskGuard.getTradingMode(),
      );
      return { wallet, portfolio };
    },
  );
}
