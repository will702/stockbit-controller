import crypto from 'node:crypto';
import fs from 'node:fs';
import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import websocket from '@fastify/websocket';
import type { DatabaseSync } from 'node:sqlite';
import { loadConfig, type ConfigOverrides, type ServerConfig } from './config.js';
import {
  registerSecurityHooks,
  extractWsToken,
  timingSafeEqualStr,
} from './security.js';
import { openDatabase } from './db/database.js';
import { AccountsRepo } from './db/repos/accounts-repo.js';
import { GroupsRepo } from './db/repos/groups-repo.js';
import { EndpointsRepo } from './db/repos/endpoints-repo.js';
import { SettingsRepo } from './db/repos/settings-repo.js';
import { OrdersRepo } from './db/repos/orders-repo.js';
import { DryRunRepo } from './db/repos/dry-run-repo.js';
import { TpSlRepo } from './db/repos/tpsl-repo.js';
import { CopyTradeRepo } from './db/repos/copy-trade-repo.js';
import { ControllerOriginTracker } from './browser/page-proxy.js';
import { NetworkObserver } from './browser/network-observer.js';
import { SessionManager } from './browser/session-manager.js';
import { DryRunStockbitAdapter, LiveStockbitAdapter } from './stockbit/adapter.js';
import { MarketFeed } from './stockbit/market-feed.js';
import { PortfolioSync } from './stockbit/portfolio-sync.js';
import { RiskGuard } from './engine/risk-guard.js';
import { OrderOrchestrator } from './engine/order-orchestrator.js';
import { TpSlEngine } from './engine/tpsl-engine.js';
import { CopyTradeEngine } from './engine/copy-trade-engine.js';
import { WsHub } from './ws/hub.js';
import { buildSystemStateSnapshot, registerSystemRoutes } from './routes/system.js';
import { registerAccountRoutes } from './routes/accounts.js';
import { registerGroupRoutes } from './routes/groups.js';
import { registerInspectorRoutes } from './routes/inspector.js';
import { registerEndpointRoutes } from './routes/endpoints.js';
import { registerMarketRoutes } from './routes/market.js';
import { registerPortfolioRoutes } from './routes/portfolio.js';
import { registerOrderRoutes } from './routes/orders.js';
import { registerTpSlRoutes } from './routes/tpsl.js';
import { registerCopyTradeRoutes } from './routes/copy-trade.js';

export interface BuildAppOptions extends ConfigOverrides {
  autoStartLoops?: boolean;
}

export interface AppRuntime {
  app: FastifyInstance;
  config: ServerConfig;
  db: DatabaseSync;
  accountsRepo: AccountsRepo;
  groupsRepo: GroupsRepo;
  endpointsRepo: EndpointsRepo;
  settingsRepo: SettingsRepo;
  ordersRepo: OrdersRepo;
  dryRunRepo: DryRunRepo;
  tpslRepo: TpSlRepo;
  copyTradeRepo: CopyTradeRepo;
  dryRunAdapter: DryRunStockbitAdapter;
  liveAdapter: LiveStockbitAdapter;
  marketFeed: MarketFeed;
  portfolioSync: PortfolioSync;
  riskGuard: RiskGuard;
  orchestrator: OrderOrchestrator;
  tpslEngine: TpSlEngine;
  copyTradeEngine: CopyTradeEngine;
  sessionManager: SessionManager;
  networkObserver: NetworkObserver;
  wsHub: WsHub;
  shutdown: () => Promise<void>;
}

export async function buildApp(
  overrides?: BuildAppOptions,
): Promise<AppRuntime> {
  const startedAtMs = Date.now();
  const config = loadConfig(overrides);
  const db = openDatabase(config.dbPath);

  const accountsRepo = new AccountsRepo(db, config.profilesDir);
  const groupsRepo = new GroupsRepo(db);
  const endpointsRepo = new EndpointsRepo(db);
  const settingsRepo = new SettingsRepo(db);
  const ordersRepo = new OrdersRepo(db);
  const dryRunRepo = new DryRunRepo(db);
  const tpslRepo = new TpSlRepo(db);
  const copyTradeRepo = new CopyTradeRepo(db);

  const wsHub = new WsHub();
  const originTracker = new ControllerOriginTracker();

  let sessionManager!: SessionManager;

  const networkObserver = new NetworkObserver(
    originTracker,
    (accountId, patch) => sessionManager.handleAuthPatch(accountId, patch),
    (event) => wsHub.broadcast({ type: 'CAPTURED_REQUEST', payload: event }),
    (accountId) => sessionManager.handlePinLockedWarning(accountId),
  );

  sessionManager = new SessionManager(
    accountsRepo,
    networkObserver,
    (account) => wsHub.broadcast({ type: 'ACCOUNT_STATE', payload: account }),
    (toast) =>
      wsHub.broadcast({
        type: 'TOAST',
        payload: {
          id: `toast-${crypto.randomUUID().slice(0, 8)}`,
          timestamp: new Date().toISOString(),
          ...toast,
        },
      }),
  );

  const dryRunAdapter = new DryRunStockbitAdapter(dryRunRepo);
  const liveAdapter = new LiveStockbitAdapter(
    accountsRepo,
    endpointsRepo,
    sessionManager,
    networkObserver,
    originTracker,
  );

  const riskGuard = new RiskGuard(endpointsRepo, settingsRepo);

  const marketFeed = new MarketFeed(
    dryRunAdapter,
    liveAdapter,
    endpointsRepo,
    sessionManager,
    (pair) => wsHub.broadcast({ type: 'MARKET_TICK', payload: pair }),
  );

  const portfolioSync = new PortfolioSync(
    sessionManager,
    dryRunAdapter,
    liveAdapter,
    marketFeed,
    (snapshot) => wsHub.broadcast({ type: 'PORTFOLIO_SNAPSHOT', payload: snapshot }),
    endpointsRepo,
    dryRunRepo,
    settingsRepo,
    () => riskGuard.getTradingMode(),
    {
      onBindingAutoDiscovered: () => {
        wsHub.broadcast({
          type: 'ENDPOINT_BINDING_UPDATED',
          payload: endpointsRepo.list(),
        });
        wsHub.broadcast({
          type: 'SYSTEM_STATE',
          payload: getSystemState(),
        });
      },
      onToast: (toast) =>
        wsHub.broadcast({
          type: 'TOAST',
          payload: {
            id: `toast-${crypto.randomUUID().slice(0, 8)}`,
            timestamp: new Date().toISOString(),
            ...toast,
          },
        }),
    },
  );

  const orchestrator = new OrderOrchestrator(
    accountsRepo,
    ordersRepo,
    sessionManager,
    dryRunAdapter,
    liveAdapter,
    marketFeed,
    portfolioSync,
    riskGuard,
    (batch) => wsHub.broadcast({ type: 'ORDER_BATCH_UPDATE', payload: batch }),
    (batches) => wsHub.broadcast({ type: 'ORDER_HISTORY_UPDATED', payload: batches }),
  );

  let copyTradeEngine!: CopyTradeEngine;

  const getSystemState = () =>
    buildSystemStateSnapshot(
      startedAtMs,
      endpointsRepo,
      networkObserver,
      riskGuard,
      marketFeed,
      tpslRepo,
      copyTradeRepo,
      copyTradeEngine,
    );

  const tpslEngine = new TpSlEngine(
    accountsRepo,
    tpslRepo,
    dryRunRepo,
    ordersRepo,
    sessionManager,
    dryRunAdapter,
    liveAdapter,
    marketFeed,
    portfolioSync,
    riskGuard,
    {
      onRulesUpdated: (rules) =>
        wsHub.broadcast({ type: 'TPSL_RULES_UPDATED', payload: rules }),
      onNativeAutoOrdersUpdated: (orders) =>
        wsHub.broadcast({
          type: 'NATIVE_AUTO_ORDERS_UPDATED',
          payload: orders,
        }),
      onHistoryUpdated: (batches) =>
        wsHub.broadcast({ type: 'ORDER_HISTORY_UPDATED', payload: batches }),
      onSystemUpdated: () =>
        wsHub.broadcast({ type: 'SYSTEM_STATE', payload: getSystemState() }),
      onToast: (toast) =>
        wsHub.broadcast({
          type: 'TOAST',
          payload: {
            id: `toast-${crypto.randomUUID().slice(0, 8)}`,
            timestamp: new Date().toISOString(),
            ...toast,
          },
        }),
    },
  );

  copyTradeEngine = new CopyTradeEngine(
    accountsRepo,
    copyTradeRepo,
    endpointsRepo,
    ordersRepo,
    sessionManager,
    dryRunAdapter,
    liveAdapter,
    portfolioSync,
    riskGuard,
    tpslEngine,
    {
      onProposalsUpdated: (proposals) =>
        wsHub.broadcast({
          type: 'COPY_TRADE_PROPOSALS_UPDATED',
          payload: proposals,
        }),
      onAuditUpdated: (audit) =>
        wsHub.broadcast({
          type: 'COPY_TRADE_AUDIT_UPDATED',
          payload: audit,
        }),
      onHistoryUpdated: () =>
        wsHub.broadcast({
          type: 'ORDER_HISTORY_UPDATED',
          payload: ordersRepo.listRecentBatches(50),
        }),
      onSystemUpdated: () =>
        wsHub.broadcast({ type: 'SYSTEM_STATE', payload: getSystemState() }),
      onToast: (toast) =>
        wsHub.broadcast({
          type: 'TOAST',
          payload: {
            id: `toast-${crypto.randomUUID().slice(0, 8)}`,
            timestamp: new Date().toISOString(),
            ...toast,
          },
        }),
    },
  );

  networkObserver.setRdnReadListener((ev) =>
    portfolioSync.handlePassiveRdnRead(ev),
  );
  networkObserver.setCarinaWriteListener((raw) => {
    copyTradeEngine.handleCarinaWriteConfirmed(raw);
    portfolioSync.scheduleAccountSync(raw.accountId, 1200);
  });
  sessionManager.setAuthReadyListener((accountId) =>
    portfolioSync.scheduleAccountSync(accountId, 800),
  );
  tpslEngine.initializeOnBoot();

  // Hydrate initial dry-run portfolio snapshot
  await portfolioSync.refreshAll(riskGuard.getTradingMode());
  await marketFeed.getMarketForSymbol(marketFeed.getWatchedSymbol());

  if (overrides?.autoStartLoops) {
    marketFeed.start(1500);
    portfolioSync.start();
  }

  const app = Fastify({ logger: false });

  registerSecurityHooks(app, config);

  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin || config.allowedOrigins.has(origin)) {
        cb(null, true);
      } else {
        cb(null, false);
      }
    },
    allowedHeaders: ['Content-Type', 'X-SBC-Token'],
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  await app.register(websocket, {
    options: { maxPayload: 1024 * 1024 },
  });

  app.get('/ws', { websocket: true }, async (socket, req) => {
    const token = extractWsToken(req.url);
    if (!token || !timingSafeEqualStr(token, config.sessionSecret)) {
      socket.close(4001, 'Unauthorized');
      return;
    }

    const watchedSym = marketFeed.getWatchedSymbol();
    const cachedMarket = marketFeed.getCached(watchedSym) ?? undefined;
    const nativeAutoOrders = await tpslEngine
      .listNativeAutoOrders()
      .catch(() => []);

    wsHub.addClient(socket, {
      type: 'SNAPSHOT',
      payload: {
        system: getSystemState(),
        accounts: sessionManager.listAccountsWithRuntime(),
        groups: groupsRepo.list(),
        bindings: endpointsRepo.list(),
        recentCaptures: networkObserver.getCapturedEvents(),
        portfolio: portfolioSync.getSnapshot(),
        market: cachedMarket,
        orderHistory: ordersRepo.listRecentBatches(50),
        tpslRules: tpslRepo.list(),
        nativeAutoOrders,
        copyTradeRules: copyTradeEngine.listRules(),
        copyProposals: copyTradeEngine.listProposals(),
        copyAuditLog: copyTradeEngine.listAuditLog(50),
      },
    });
  });

  registerSystemRoutes(app, {
    startedAtMs,
    getSystemState,
    riskGuard,
    dryRunRepo,
    tpslRepo,
    tpslEngine,
    portfolioSync,
    wsHub,
  });
  registerAccountRoutes(app, {
    accountsRepo,
    groupsRepo,
    sessionManager,
    wsHub,
    onAccountsChanged: async () => {
      await portfolioSync.refreshAll(riskGuard.getTradingMode());
      wsHub.broadcast({
        type: 'COPY_TRADE_RULES_UPDATED',
        payload: copyTradeRepo.listRules(),
      });
    },
  });
  registerGroupRoutes(app, { groupsRepo, sessionManager, wsHub });
  registerInspectorRoutes(app, {
    getSystemState,
    networkObserver,
    sessionManager,
    endpointsRepo,
    wsHub,
  });
  registerEndpointRoutes(app, {
    getSystemState,
    endpointsRepo,
    sessionManager,
    networkObserver,
    originTracker,
    wsHub,
    onPortfolioEndpointChanged: () =>
      void portfolioSync.refreshAll(riskGuard.getTradingMode()),
  });
  registerMarketRoutes(app, { marketFeed, getSystemState, wsHub });
  registerPortfolioRoutes(app, { portfolioSync, riskGuard });
  registerOrderRoutes(app, { ordersRepo, orchestrator });
  registerTpSlRoutes(app, { tpslEngine });
  registerCopyTradeRoutes(app, {
    copyTradeRepo,
    copyTradeEngine,
    wsHub,
    onSystemUpdated: () =>
      wsHub.broadcast({ type: 'SYSTEM_STATE', payload: getSystemState() }),
  });

  if (config.isProduction && fs.existsSync(config.webDistDir)) {
    await app.register(fastifyStatic, {
      root: config.webDistDir,
      prefix: '/',
    });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/') || req.url.startsWith('/ws')) {
        return reply.code(404).send({ error: 'Not found' });
      }
      return reply.sendFile('index.html');
    });
  }

  const shutdown = async () => {
    marketFeed.stop();
    portfolioSync.stop();
    tpslEngine.shutdown();
    copyTradeEngine.shutdown();
    wsHub.closeAll();
    await sessionManager.closeAll();
    await app.close();
    db.close();
  };

  return {
    app,
    config,
    db,
    accountsRepo,
    groupsRepo,
    endpointsRepo,
    settingsRepo,
    ordersRepo,
    dryRunRepo,
    tpslRepo,
    copyTradeRepo,
    dryRunAdapter,
    liveAdapter,
    marketFeed,
    portfolioSync,
    riskGuard,
    orchestrator,
    tpslEngine,
    copyTradeEngine,
    sessionManager,
    networkObserver,
    wsHub,
    shutdown,
  };
}
