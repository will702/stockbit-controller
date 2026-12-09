import { create } from 'zustand';
import type {
  AccountGroup,
  AccountWithRuntime,
  BulkCreateTpSlInput,
  CapturedNetworkEvent,
  CopyTradeAuditEntry,
  CopyTradeProposal,
  CopyTradeRuleRecord,
  CreateAccountInput,
  CreateGroupInput,
  EndpointAction,
  EndpointBinding,
  MarketQuote,
  MoveBreakevenInput,
  NativeAutoOrder,
  OrderBatchRecord,
  OrderIntent,
  OrderPreviewResponse,
  OrderbookSnapshot,
  PortfolioSnapshotPayload,
  SimulateMasterEventInput,
  SystemStateSnapshot,
  ToastMessage,
  TpSlExecutionMode,
  TpSlRuleRecord,
  TradingMode,
  UpdateAccountInput,
  UpdateGroupInput,
  UpdateTpSlRuleInput,
  UpsertCopyTradeRuleInput,
  UpsertEndpointBindingInput,
  WsServerEvent,
} from '@stockbit-controller/shared';
import {
  UnauthorizedError,
  apiFetch,
  bootstrapTokenFromUrl,
  clearSessionToken,
  getSessionToken,
  setSessionToken,
} from '../lib/api';
import {
  loadSoundPreference,
  playAlertChime,
  saveSoundPreference,
} from '../lib/alerts';

export type ActiveTab =
  | 'trade'
  | 'tpsl'
  | 'copy'
  | 'accounts'
  | 'inspector'
  | 'sizing';

export interface AutoAttachTpSlConfig {
  mode: TpSlExecutionMode;
  tpPercent?: number;
  slPercent?: number;
  trailingPercent?: number;
  sellPercent: number;
  orderSlippageTicks: number;
}

export interface TpSlModalSeed {
  symbol: string;
  accountIds?: string[];
  isFca?: boolean;
  seq: number;
}

export interface TicketDraftSeed {
  symbol: string;
  side?: 'BUY' | 'SELL';
  price?: number;
  seq: number;
}

interface ControllerState {
  token: string | null;
  wsConnected: boolean;
  initialLoaded: boolean;
  activeTab: ActiveTab;
  system: SystemStateSnapshot | null;
  accounts: AccountWithRuntime[];
  groups: AccountGroup[];
  bindings: EndpointBinding[];
  capturedEvents: CapturedNetworkEvent[];
  portfolio: PortfolioSnapshotPayload | null;
  market: { quote: MarketQuote; orderbook: OrderbookSnapshot } | null;
  orderHistory: OrderBatchRecord[];
  tpslRules: TpSlRuleRecord[];
  nativeAutoOrders: NativeAutoOrder[];
  copyTradeRules: CopyTradeRuleRecord[];
  copyProposals: CopyTradeProposal[];
  copyAuditLog: CopyTradeAuditEntry[];
  soundEnabled: boolean;
  activePreview: OrderPreviewResponse | null;
  pendingAutoAttachTpSl: AutoAttachTpSlConfig | null;
  tpslModalSeed: TpSlModalSeed | null;
  ticketDraftSeed: TicketDraftSeed | null;
  toasts: ToastMessage[];
  busyIds: Record<string, boolean>;

  initToken: () => void;
  submitToken: (token: string) => Promise<void>;
  logoutToken: () => void;
  setActiveTab: (tab: ActiveTab) => void;
  seedOrderTicket: (seed: Omit<TicketDraftSeed, 'seq'>) => void;
  toggleSound: () => void;
  setWsConnected: (connected: boolean) => void;
  applyWsEvent: (event: WsServerEvent) => void;
  pushToast: (toast: Omit<ToastMessage, 'id' | 'timestamp'>) => void;
  dismissToast: (id: string) => void;
  setActivePreview: (preview: OrderPreviewResponse | null) => void;
  setPendingAutoAttachTpSl: (cfg: AutoAttachTpSlConfig | null) => void;
  openTpSlModal: (seed: Omit<TpSlModalSeed, 'seq'>) => void;
  closeTpSlModal: () => void;

  refreshAll: () => Promise<void>;
  setTradingMode: (mode: TradingMode, confirmPhrase?: string) => Promise<void>;
  setKillSwitch: (halted: boolean) => Promise<void>;
  resetDryRun: (seedCashIdr?: number) => Promise<void>;
  setDryRunWalletCash: (accountId: string, cashIdr: number) => Promise<void>;

  watchSymbol: (symbol: string) => Promise<void>;
  refreshPortfolio: () => Promise<void>;
  updateRdnSyncConfig: (input: {
    autoSyncEnabled?: boolean;
    intervalMs?: number;
  }) => Promise<void>;
  syncRdnNow: (options?: {
    accountIds?: string[];
    applyToDryRun?: boolean;
  }) => Promise<void>;
  previewOrder: (intent: OrderIntent) => Promise<OrderPreviewResponse>;
  previewPanicSell: (
    symbol: string,
    accountIds?: string[],
    ticksBelowBid?: number,
    isFca?: boolean,
  ) => Promise<OrderPreviewResponse>;
  executePreview: (previewToken: string) => Promise<OrderBatchRecord>;
  amendOrder: (
    accountId: string,
    orderId: string,
    newPrice: number,
    newLots: number,
    isFca?: boolean,
  ) => Promise<void>;
  cancelOrder: (accountId: string, orderId: string, symbol?: string) => Promise<void>;
  cancelAllOrders: (filter?: { symbol?: string; accountIds?: string[] }) => Promise<void>;

  createBulkTpSl: (input: BulkCreateTpSlInput) => Promise<void>;
  moveSlToBreakeven: (input: MoveBreakevenInput) => Promise<void>;
  pauseTpSlRule: (id: string) => Promise<void>;
  resumeTpSlRule: (id: string) => Promise<void>;
  resumeAllTpSl: () => Promise<void>;
  updateTpSlRule: (id: string, patch: UpdateTpSlRuleInput) => Promise<void>;
  cancelTpSlRule: (id: string) => Promise<void>;
  cancelNativeAutoOrder: (accountId: string, autoOrderId: string, symbol: string) => Promise<void>;

  upsertCopyRule: (input: UpsertCopyTradeRuleInput) => Promise<void>;
  deleteCopyRule: (id: string) => Promise<void>;
  approveCopyProposal: (id: string) => Promise<void>;
  rejectCopyProposal: (id: string) => Promise<void>;
  simulateMasterEvent: (input: SimulateMasterEventInput) => Promise<void>;
  exportOrdersCsv: () => Promise<void>;

  createAccount: (input: CreateAccountInput) => Promise<void>;
  updateAccount: (id: string, input: UpdateAccountInput) => Promise<void>;
  deleteAccount: (id: string) => Promise<void>;
  launchAccount: (id: string) => Promise<void>;
  closeAccount: (id: string) => Promise<void>;
  focusAccount: (id: string) => Promise<void>;
  launchAllAccounts: (accountIds?: string[]) => Promise<void>;
  closeAllAccounts: () => Promise<void>;

  createGroup: (input: CreateGroupInput) => Promise<void>;
  updateGroup: (id: string, input: UpdateGroupInput) => Promise<void>;
  deleteGroup: (id: string) => Promise<void>;

  setRecording: (accountId: string, enabled: boolean) => Promise<void>;
  clearCaptures: () => Promise<void>;
  saveBinding: (
    action: EndpointAction,
    input: UpsertEndpointBindingInput,
  ) => Promise<void>;
  deleteBinding: (action: EndpointAction) => Promise<void>;
  testReadEndpoint: (
    action: EndpointAction,
    accountId: string,
    params: Record<string, string>,
  ) => Promise<{
    action: EndpointAction;
    status: number;
    ok: boolean;
    latencyMs: number;
    url: string;
    dataRedacted: unknown;
  }>;
}

export const useControllerStore = create<ControllerState>((set, get) => {
  const handleError = (title: string, err: unknown) => {
    if (err instanceof UnauthorizedError) {
      set({ token: null, wsConnected: false });
      return;
    }
    get().pushToast({
      level: 'error',
      title,
      detail: err instanceof Error ? err.message : String(err),
    });
  };

  const withBusy = async <T>(key: string, fn: () => Promise<T>): Promise<T> => {
    set((s) => ({ busyIds: { ...s.busyIds, [key]: true } }));
    try {
      return await fn();
    } finally {
      set((s) => {
        const next = { ...s.busyIds };
        delete next[key];
        return { busyIds: next };
      });
    }
  };

  return {
    token: null,
    wsConnected: false,
    initialLoaded: false,
    activeTab: 'trade',
    system: null,
    accounts: [],
    groups: [],
    bindings: [],
    capturedEvents: [],
    portfolio: null,
    market: null,
    orderHistory: [],
    tpslRules: [],
    nativeAutoOrders: [],
    copyTradeRules: [],
    copyProposals: [],
    copyAuditLog: [],
    soundEnabled: loadSoundPreference(),
    activePreview: null,
    pendingAutoAttachTpSl: null,
    tpslModalSeed: null,
    ticketDraftSeed: null,
    toasts: [],
    busyIds: {},

    initToken: () => {
      const tok = bootstrapTokenFromUrl();
      set({ token: tok });
    },

    submitToken: async (rawToken: string) => {
      setSessionToken(rawToken);
      set({ token: rawToken.trim() });
      try {
        await get().refreshAll();
      } catch (err) {
        clearSessionToken();
        set({ token: null, initialLoaded: false });
        throw err;
      }
    },

    logoutToken: () => {
      clearSessionToken();
      set({ token: null, wsConnected: false, initialLoaded: false });
    },

    setActiveTab: (activeTab) => set({ activeTab }),
    seedOrderTicket: (seed) =>
      set({
        activeTab: 'trade',
        ticketDraftSeed: {
          ...seed,
          symbol: seed.symbol.trim().toUpperCase(),
          seq: Date.now(),
        },
      }),
    toggleSound: () => {
      const next = !get().soundEnabled;
      saveSoundPreference(next);
      set({ soundEnabled: next });
    },
    setWsConnected: (wsConnected) => set({ wsConnected }),
    setActivePreview: (activePreview) =>
      set({
        activePreview,
        ...(activePreview === null ? { pendingAutoAttachTpSl: null } : {}),
      }),
    setPendingAutoAttachTpSl: (pendingAutoAttachTpSl) =>
      set({ pendingAutoAttachTpSl }),
    openTpSlModal: (seed) =>
      set({ tpslModalSeed: { ...seed, seq: Date.now() } }),
    closeTpSlModal: () => set({ tpslModalSeed: null }),

    pushToast: (toast) => {
      const id = `ui-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const full: ToastMessage = {
        ...toast,
        id,
        timestamp: new Date().toISOString(),
      };
      set((s) => ({ toasts: [full, ...s.toasts].slice(0, 6) }));
      setTimeout(() => get().dismissToast(id), 5500);
    },

    dismissToast: (id) =>
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

    applyWsEvent: (event) => {
      switch (event.type) {
        case 'SNAPSHOT':
          set({
            initialLoaded: true,
            system: event.payload.system,
            accounts: event.payload.accounts,
            groups: event.payload.groups,
            bindings: event.payload.bindings,
            capturedEvents: event.payload.recentCaptures,
            portfolio: event.payload.portfolio ?? null,
            market: event.payload.market ?? null,
            orderHistory: event.payload.orderHistory ?? [],
            tpslRules: event.payload.tpslRules ?? [],
            nativeAutoOrders: event.payload.nativeAutoOrders ?? [],
            copyTradeRules: event.payload.copyTradeRules ?? [],
            copyProposals: event.payload.copyProposals ?? [],
            copyAuditLog: event.payload.copyAuditLog ?? [],
          });
          break;
        case 'ACCOUNT_STATE':
          set((s) => {
            const exists = s.accounts.some((a) => a.id === event.payload.id);
            const accounts = exists
              ? s.accounts.map((a) =>
                  a.id === event.payload.id ? event.payload : a,
                )
              : [...s.accounts, event.payload];
            return { accounts };
          });
          break;
        case 'ACCOUNTS_UPDATED':
          set({ accounts: event.payload });
          break;
        case 'GROUPS_UPDATED':
          set({ groups: event.payload });
          break;
        case 'CAPTURED_REQUEST':
          set((s) => ({
            capturedEvents: [event.payload, ...s.capturedEvents].slice(0, 300),
          }));
          break;
        case 'CAPTURES_CLEARED':
          set({ capturedEvents: [] });
          break;
        case 'ENDPOINT_BINDING_UPDATED':
          set({ bindings: event.payload });
          break;
        case 'SYSTEM_STATE':
          set({ system: event.payload });
          break;
        case 'PORTFOLIO_SNAPSHOT':
          set({ portfolio: event.payload });
          break;
        case 'MARKET_TICK':
          set({ market: event.payload });
          break;
        case 'ORDER_BATCH_UPDATE':
          set((s) => {
            const exists = s.orderHistory.some((b) => b.id === event.payload.id);
            const orderHistory = exists
              ? s.orderHistory.map((b) =>
                  b.id === event.payload.id ? event.payload : b,
                )
              : [event.payload, ...s.orderHistory].slice(0, 50);
            return { orderHistory };
          });
          break;
        case 'ORDER_HISTORY_UPDATED':
          set({ orderHistory: event.payload });
          break;
        case 'TPSL_RULES_UPDATED':
          set({ tpslRules: event.payload });
          break;
        case 'NATIVE_AUTO_ORDERS_UPDATED':
          set({ nativeAutoOrders: event.payload });
          break;
        case 'COPY_TRADE_RULES_UPDATED':
          set({ copyTradeRules: event.payload });
          break;
        case 'COPY_TRADE_PROPOSALS_UPDATED': {
          const prevPending = get().copyProposals.filter(
            (p) => p.status === 'PENDING',
          ).length;
          const nextPending = event.payload.filter(
            (p) => p.status === 'PENDING',
          ).length;
          if (nextPending > prevPending && get().soundEnabled) {
            playAlertChime('proposal');
          }
          set({ copyProposals: event.payload });
          break;
        }
        case 'COPY_TRADE_AUDIT_UPDATED':
          set({ copyAuditLog: event.payload });
          break;
        case 'TOAST':
          if (get().soundEnabled && event.payload.level !== 'info') {
            playAlertChime(event.payload.level);
          }
          set((s) => ({ toasts: [event.payload, ...s.toasts].slice(0, 6) }));
          setTimeout(() => get().dismissToast(event.payload.id), 6500);
          break;
      }
    },

    refreshAll: async () => {
      const [
        sys,
        accRes,
        grpRes,
        epRes,
        capRes,
        portRes,
        mktRes,
        histRes,
        tpslRes,
        copyRes,
      ] = await Promise.all([
        apiFetch<SystemStateSnapshot>('/api/system'),
        apiFetch<{ accounts: AccountWithRuntime[] }>('/api/accounts'),
        apiFetch<{ groups: AccountGroup[] }>('/api/groups'),
        apiFetch<{ bindings: EndpointBinding[] }>('/api/endpoints'),
        apiFetch<{ events: CapturedNetworkEvent[] }>('/api/inspector/events'),
        apiFetch<PortfolioSnapshotPayload>('/api/portfolio'),
        apiFetch<{ quote: MarketQuote; orderbook: OrderbookSnapshot }>(
          '/api/market/watch',
        ),
        apiFetch<{ batches: OrderBatchRecord[] }>('/api/orders/history'),
        apiFetch<{
          rules: TpSlRuleRecord[];
          nativeAutoOrders: NativeAutoOrder[];
        }>('/api/tpsl/rules'),
        apiFetch<{
          rules: CopyTradeRuleRecord[];
          proposals: CopyTradeProposal[];
          auditLog: CopyTradeAuditEntry[];
        }>('/api/copy-trade'),
      ]);
      set({
        initialLoaded: true,
        system: sys,
        accounts: accRes.accounts,
        groups: grpRes.groups,
        bindings: epRes.bindings,
        capturedEvents: capRes.events,
        portfolio: portRes,
        market: mktRes,
        orderHistory: histRes.batches,
        tpslRules: tpslRes.rules,
        nativeAutoOrders: tpslRes.nativeAutoOrders,
        copyTradeRules: copyRes.rules,
        copyProposals: copyRes.proposals,
        copyAuditLog: copyRes.auditLog,
      });
    },

    setTradingMode: async (mode, confirmPhrase) => {
      try {
        const res = await apiFetch<{ system: SystemStateSnapshot }>(
          '/api/system/trading-mode',
          {
            method: 'POST',
            body: JSON.stringify({ mode, confirmPhrase }),
          },
        );
        set({ system: res.system });
        get().pushToast({
          level: mode === 'LIVE' ? 'warning' : 'info',
          title: `Switched to ${mode} mode`,
        });
      } catch (err) {
        handleError('Switch trading mode failed', err);
        throw err;
      }
    },

    setKillSwitch: async (halted) => {
      try {
        const res = await apiFetch<{ system: SystemStateSnapshot }>(
          '/api/system/kill-switch',
          {
            method: 'POST',
            body: JSON.stringify({ halted }),
          },
        );
        set({ system: res.system });
        get().pushToast({
          level: halted ? 'error' : 'info',
          title: halted
            ? 'KILL SWITCH ENGAGED — Execution Halted'
            : 'Kill Switch Released',
        });
      } catch (err) {
        handleError('Kill switch toggle failed', err);
      }
    },

    resetDryRun: async (seedCashIdr) => {
      try {
        const res = await apiFetch<{ portfolio: PortfolioSnapshotPayload }>(
          '/api/system/dry-run/reset',
          {
            method: 'POST',
            body: JSON.stringify({ seedCashIdr }),
          },
        );
        set({ portfolio: res.portfolio });
        get().pushToast({
          level: 'info',
          title: 'Dry-Run ledger reset',
        });
      } catch (err) {
        handleError('Dry-Run reset failed', err);
      }
    },

    setDryRunWalletCash: async (accountId, cashIdr) => {
      try {
        const res = await apiFetch<{ portfolio: PortfolioSnapshotPayload }>(
          `/api/system/dry-run/wallet/${accountId}`,
          {
            method: 'PATCH',
            body: JSON.stringify({ cashIdr }),
          },
        );
        set({ portfolio: res.portfolio });
        get().pushToast({
          level: 'success',
          title: 'Dry-Run RDN balance updated',
        });
      } catch (err) {
        handleError('Update Dry-Run wallet failed', err);
      }
    },

    watchSymbol: async (symbol) => {
      try {
        const clean = symbol.trim().toUpperCase();
        const market = await apiFetch<{
          quote: MarketQuote;
          orderbook: OrderbookSnapshot;
        }>('/api/market/watch', {
          method: 'POST',
          body: JSON.stringify({ symbol: clean }),
        });
        set({ market });
      } catch (err) {
        handleError('Watch symbol failed', err);
      }
    },

    refreshPortfolio: async () => {
      await withBusy('refresh-portfolio', async () => {
        try {
          const portfolio = await apiFetch<PortfolioSnapshotPayload>(
            '/api/portfolio/refresh',
            { method: 'POST' },
          );
          set({ portfolio });
        } catch (err) {
          handleError('Portfolio refresh failed', err);
        }
      });
    },

    updateRdnSyncConfig: async (input) => {
      await withBusy('rdn-sync-config', async () => {
        try {
          const res = await apiFetch<{ portfolio: PortfolioSnapshotPayload }>(
            '/api/portfolio/rdn-sync/config',
            {
              method: 'POST',
              body: JSON.stringify(input),
            },
          );
          set({ portfolio: res.portfolio });
        } catch (err) {
          handleError('Update RDN auto-sync config failed', err);
        }
      });
    },

    syncRdnNow: async (options) => {
      await withBusy('refresh-portfolio', async () => {
        try {
          const res = await apiFetch<{ portfolio: PortfolioSnapshotPayload }>(
            '/api/portfolio/rdn-sync/sync-now',
            {
              method: 'POST',
              body: JSON.stringify(options ?? {}),
            },
          );
          set({ portfolio: res.portfolio });
          const syncedCount = res.portfolio.rdnSync?.syncedCount ?? 0;
          get().pushToast({
            level: options?.applyToDryRun || syncedCount > 0 ? 'success' : 'info',
            title: options?.applyToDryRun
              ? 'Matched Dry-Run Cash to Live RDN'
              : `RDN Synced (${syncedCount} account${syncedCount === 1 ? '' : 's'})`,
          });
        } catch (err) {
          handleError('RDN sync failed', err);
        }
      });
    },

    previewOrder: async (intent) => {
      return withBusy('preview-order', async () => {
        try {
          const res = await apiFetch<{ preview: OrderPreviewResponse }>(
            '/api/orders/preview',
            {
              method: 'POST',
              body: JSON.stringify(intent),
            },
          );
          set({ activePreview: res.preview });
          return res.preview;
        } catch (err) {
          handleError('Order preview failed', err);
          throw err;
        }
      });
    },

    previewPanicSell: async (symbol, accountIds, ticksBelowBid = 2, isFca = false) => {
      return withBusy(`panic-${symbol}`, async () => {
        try {
          const res = await apiFetch<{ preview: OrderPreviewResponse }>(
            '/api/orders/panic-sell/preview',
            {
              method: 'POST',
              body: JSON.stringify({ symbol, accountIds, ticksBelowBid, isFca }),
            },
          );
          set({ activePreview: res.preview });
          return res.preview;
        } catch (err) {
          handleError('Panic Sell preview failed', err);
          throw err;
        }
      });
    },

    executePreview: async (previewToken) => {
      return withBusy('execute-order', async () => {
        try {
          const idempotencyKey = `ui-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          const res = await apiFetch<{ batch: OrderBatchRecord }>(
            '/api/orders/execute',
            {
              method: 'POST',
              body: JSON.stringify({ previewToken, idempotencyKey }),
            },
          );
          const autoAttach = get().pendingAutoAttachTpSl;
          const isFca = get().activePreview?.isFca ?? false;
          set({ activePreview: null, pendingAutoAttachTpSl: null });
          const matched = res.batch.legs.filter(
            (l) => l.status === 'MATCHED' || l.status === 'OPEN',
          ).length;
          const failed = res.batch.legs.filter((l) => l.status === 'FAILED').length;
          get().pushToast({
            level: failed > 0 ? 'warning' : 'success',
            title: `${res.batch.side} ${res.batch.symbol}: ${matched} sent${failed > 0 ? `, ${failed} failed` : ''}`,
          });

          if (autoAttach && res.batch.side === 'BUY') {
            const filledAccountIds = res.batch.legs
              .filter((l) => l.status === 'MATCHED')
              .map((l) => l.accountId);
            if (filledAccountIds.length > 0) {
              await get().createBulkTpSl({
                symbol: res.batch.symbol,
                accountIds: filledAccountIds,
                mode: autoAttach.mode,
                priceInputMode: 'PERCENT_FROM_AVG',
                tpPercent: autoAttach.tpPercent,
                slPercent: autoAttach.slPercent,
                trailingPercent: autoAttach.trailingPercent,
                sellPercent: autoAttach.sellPercent,
                orderSlippageTicks: autoAttach.orderSlippageTicks,
                isFca,
              });
            } else {
              get().pushToast({
                level: 'info',
                title: 'Auto-TP/SL skipped for unfilled BUY orders',
                detail: 'Attach TP/SL from Consolidated Holdings once filled.',
              });
            }
          }
          return res.batch;
        } catch (err) {
          handleError('Order execution failed', err);
          throw err;
        }
      });
    },

    amendOrder: async (accountId, orderId, newPrice, newLots, isFca = false) => {
      await withBusy(`amend-${orderId}`, async () => {
        try {
          await apiFetch(`/api/orders/${encodeURIComponent(orderId)}/amend`, {
            method: 'POST',
            body: JSON.stringify({ accountId, newPrice, newLots, isFca }),
          });
          get().pushToast({ level: 'success', title: `Amended order ${orderId}` });
        } catch (err) {
          handleError('Amend order failed', err);
          throw err;
        }
      });
    },

    cancelOrder: async (accountId, orderId, symbol = '') => {
      await withBusy(`cancel-${orderId}`, async () => {
        try {
          await apiFetch(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
            method: 'POST',
            body: JSON.stringify({ accountId, symbol }),
          });
          get().pushToast({ level: 'info', title: `Cancelled order ${orderId}` });
        } catch (err) {
          handleError('Cancel order failed', err);
        }
      });
    },

    cancelAllOrders: async (filter) => {
      await withBusy('cancel-all-orders', async () => {
        try {
          const res = await apiFetch<{
            cancelled: number;
            errors: Array<{ orderId: string; error: string }>;
          }>('/api/orders/cancel-all', {
            method: 'POST',
            body: JSON.stringify(filter ?? {}),
          });
          get().pushToast({
            level: res.errors.length > 0 ? 'warning' : 'info',
            title: `Cancelled ${res.cancelled} open order(s)`,
            detail: res.errors[0]?.error,
          });
        } catch (err) {
          handleError('Cancel all orders failed', err);
        }
      });
    },

    createBulkTpSl: async (input) => {
      await withBusy('create-tpsl', async () => {
        try {
          const res = await apiFetch<{
            created: TpSlRuleRecord[];
            skipped: Array<{ accountId: string; label: string; reason: string }>;
          }>('/api/tpsl/bulk', {
            method: 'POST',
            body: JSON.stringify(input),
          });
          get().pushToast({
            level: res.created.length > 0 ? 'success' : 'warning',
            title: `TP/SL: Armed ${res.created.length} rule(s) for ${input.symbol}`,
            detail:
              res.skipped.length > 0
                ? `${res.skipped.length} skipped (${res.skipped[0]?.label}: ${res.skipped[0]?.reason})`
                : undefined,
          });
        } catch (err) {
          handleError('Create TP/SL failed', err);
          throw err;
        }
      });
    },

    moveSlToBreakeven: async (input) => {
      await withBusy(`be-${input.symbol}`, async () => {
        try {
          const res = await apiFetch<{
            updated: TpSlRuleRecord[];
            skipped: Array<{ accountId: string; label: string; reason: string }>;
          }>('/api/tpsl/breakeven', {
            method: 'POST',
            body: JSON.stringify(input),
          });
          get().pushToast({
            level: res.updated.length > 0 ? 'success' : 'warning',
            title: `Move SL → Breakeven (${input.symbol}): ${res.updated.length} updated`,
            detail:
              res.skipped.length > 0
                ? `${res.skipped.length} skipped (${res.skipped[0]?.reason})`
                : undefined,
          });
        } catch (err) {
          handleError('Move SL to Breakeven failed', err);
        }
      });
    },

    pauseTpSlRule: async (id) => {
      try {
        await apiFetch(`/api/tpsl/rules/${encodeURIComponent(id)}/pause`, {
          method: 'POST',
        });
      } catch (err) {
        handleError('Pause TP/SL failed', err);
      }
    },

    resumeTpSlRule: async (id) => {
      try {
        await apiFetch(`/api/tpsl/rules/${encodeURIComponent(id)}/resume`, {
          method: 'POST',
        });
      } catch (err) {
        handleError('Resume TP/SL failed', err);
      }
    },

    resumeAllTpSl: async () => {
      try {
        const res = await apiFetch<{ resumedCount: number }>(
          '/api/tpsl/resume-all',
          { method: 'POST' },
        );
        get().pushToast({
          level: 'success',
          title: `Resumed ${res.resumedCount} paused TP/SL rule(s)`,
        });
      } catch (err) {
        handleError('Resume all TP/SL failed', err);
      }
    },

    updateTpSlRule: async (id, patch) => {
      try {
        await apiFetch(`/api/tpsl/rules/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify(patch),
        });
        get().pushToast({ level: 'success', title: 'TP/SL rule updated' });
      } catch (err) {
        handleError('Update TP/SL failed', err);
      }
    },

    cancelTpSlRule: async (id) => {
      try {
        await apiFetch(`/api/tpsl/rules/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        });
        get().pushToast({ level: 'info', title: 'TP/SL rule cancelled' });
      } catch (err) {
        handleError('Cancel TP/SL failed', err);
      }
    },

    cancelNativeAutoOrder: async (accountId, autoOrderId, symbol) => {
      try {
        await apiFetch(
          `/api/tpsl/native/${encodeURIComponent(autoOrderId)}/cancel`,
          {
            method: 'POST',
            body: JSON.stringify({ accountId, symbol }),
          },
        );
        get().pushToast({
          level: 'info',
          title: `Cancelled Native Auto-Order ${autoOrderId}`,
        });
      } catch (err) {
        handleError('Cancel native auto-order failed', err);
      }
    },

    upsertCopyRule: async (input) => {
      try {
        await apiFetch('/api/copy-trade/rules', {
          method: 'PUT',
          body: JSON.stringify(input),
        });
        get().pushToast({
          level: 'success',
          title: 'Copy-trade follower rule saved',
        });
      } catch (err) {
        handleError('Save copy-trade rule failed', err);
        throw err;
      }
    },

    deleteCopyRule: async (id) => {
      try {
        await apiFetch(`/api/copy-trade/rules/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        });
        get().pushToast({ level: 'info', title: 'Copy-trade rule removed' });
      } catch (err) {
        handleError('Delete copy-trade rule failed', err);
      }
    },

    approveCopyProposal: async (id) => {
      await withBusy(`copy-approve-${id}`, async () => {
        try {
          await apiFetch(
            `/api/copy-trade/proposals/${encodeURIComponent(id)}/approve`,
            { method: 'POST' },
          );
        } catch (err) {
          handleError('Approve mirror proposal failed', err);
        }
      });
    },

    rejectCopyProposal: async (id) => {
      try {
        await apiFetch(
          `/api/copy-trade/proposals/${encodeURIComponent(id)}/reject`,
          { method: 'POST' },
        );
      } catch (err) {
        handleError('Reject mirror proposal failed', err);
      }
    },

    simulateMasterEvent: async (input) => {
      await withBusy('simulate-master', async () => {
        try {
          await apiFetch('/api/copy-trade/simulate-master', {
            method: 'POST',
            body: JSON.stringify(input),
          });
        } catch (err) {
          handleError('Master trade simulation failed', err);
          throw err;
        }
      });
    },

    exportOrdersCsv: async () => {
      try {
        const token = getSessionToken();
        const res = await fetch('/api/orders/export.csv', {
          headers: token ? { 'X-SBC-Token': token } : {},
        });
        if (!res.ok) {
          throw new Error(`Export failed (HTTP ${res.status})`);
        }
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `stockbit-trade-journal-${new Date().toISOString().slice(0, 10)}.csv`;
        a.click();
        URL.revokeObjectURL(url);
      } catch (err) {
        handleError('Export CSV failed', err);
      }
    },

    createAccount: async (input) => {
      try {
        await apiFetch('/api/accounts', {
          method: 'POST',
          body: JSON.stringify(input),
        });
        get().pushToast({
          level: 'success',
          title: `Account "${input.label}" added`,
        });
      } catch (err) {
        handleError('Create account failed', err);
        throw err;
      }
    },

    updateAccount: async (id, input) => {
      try {
        await apiFetch(`/api/accounts/${id}`, {
          method: 'PATCH',
          body: JSON.stringify(input),
        });
        get().pushToast({ level: 'success', title: 'Account updated' });
      } catch (err) {
        handleError('Update account failed', err);
        throw err;
      }
    },

    deleteAccount: async (id) => {
      try {
        await apiFetch(`/api/accounts/${id}`, { method: 'DELETE' });
        get().pushToast({ level: 'info', title: 'Account deleted' });
      } catch (err) {
        handleError('Delete account failed', err);
      }
    },

    launchAccount: async (id) => {
      await withBusy(`launch-${id}`, async () => {
        try {
          await apiFetch(`/api/accounts/${id}/launch`, { method: 'POST' });
        } catch (err) {
          handleError('Failed to launch Chrome profile', err);
        }
      });
    },

    closeAccount: async (id) => {
      await withBusy(`close-${id}`, async () => {
        try {
          await apiFetch(`/api/accounts/${id}/close`, { method: 'POST' });
        } catch (err) {
          handleError('Failed to close Chrome profile', err);
        }
      });
    },

    focusAccount: async (id) => {
      try {
        await apiFetch(`/api/accounts/${id}/focus`, { method: 'POST' });
      } catch (err) {
        handleError('Failed to focus window', err);
      }
    },

    launchAllAccounts: async (accountIds) => {
      await withBusy('launch-all', async () => {
        try {
          const res = await apiFetch<{
            launched: string[];
            errors: Array<{ accountId: string; error: string }>;
          }>('/api/accounts/launch-all', {
            method: 'POST',
            body: JSON.stringify({ accountIds, staggerMs: 1200 }),
          });
          if (res.errors.length > 0) {
            get().pushToast({
              level: 'warning',
              title: `Launched ${res.launched.length} profiles (${res.errors.length} failed)`,
              detail: res.errors[0]?.error,
            });
          } else {
            get().pushToast({
              level: 'success',
              title: `Launched ${res.launched.length} Chrome profile(s)`,
            });
          }
        } catch (err) {
          handleError('Launch all failed', err);
        }
      });
    },

    closeAllAccounts: async () => {
      await withBusy('close-all', async () => {
        try {
          await apiFetch('/api/accounts/close-all', { method: 'POST' });
          get().pushToast({ level: 'info', title: 'All Chrome windows closed' });
        } catch (err) {
          handleError('Close all failed', err);
        }
      });
    },

    createGroup: async (input) => {
      try {
        await apiFetch('/api/groups', {
          method: 'POST',
          body: JSON.stringify(input),
        });
        get().pushToast({
          level: 'success',
          title: `Group "${input.name}" created`,
        });
      } catch (err) {
        handleError('Create group failed', err);
        throw err;
      }
    },

    updateGroup: async (id, input) => {
      try {
        await apiFetch(`/api/groups/${id}`, {
          method: 'PATCH',
          body: JSON.stringify(input),
        });
        get().pushToast({ level: 'success', title: 'Group updated' });
      } catch (err) {
        handleError('Update group failed', err);
        throw err;
      }
    },

    deleteGroup: async (id) => {
      try {
        await apiFetch(`/api/groups/${id}`, { method: 'DELETE' });
        get().pushToast({ level: 'info', title: 'Group deleted' });
      } catch (err) {
        handleError('Delete group failed', err);
      }
    },

    setRecording: async (accountId, enabled) => {
      try {
        await apiFetch('/api/inspector/recording', {
          method: 'POST',
          body: JSON.stringify({ accountId, enabled }),
        });
      } catch (err) {
        handleError('Toggle recording failed', err);
      }
    },

    clearCaptures: async () => {
      try {
        await apiFetch('/api/inspector/events', { method: 'DELETE' });
      } catch (err) {
        handleError('Clear captures failed', err);
      }
    },

    saveBinding: async (action, input) => {
      try {
        await apiFetch(`/api/endpoints/${encodeURIComponent(action)}`, {
          method: 'PUT',
          body: JSON.stringify(input),
        });
        get().pushToast({
          level: 'success',
          title: `Bound ${action}`,
          detail: `${input.method} ${input.host}${input.urlTemplate}`,
        });
      } catch (err) {
        handleError('Save endpoint binding failed', err);
        throw err;
      }
    },

    deleteBinding: async (action) => {
      try {
        await apiFetch(`/api/endpoints/${encodeURIComponent(action)}`, {
          method: 'DELETE',
        });
        get().pushToast({ level: 'info', title: `Unbound ${action}` });
      } catch (err) {
        handleError('Delete binding failed', err);
      }
    },

    testReadEndpoint: async (action, accountId, params) => {
      try {
        return await apiFetch(
          `/api/endpoints/${encodeURIComponent(action)}/test-read`,
          {
            method: 'POST',
            body: JSON.stringify({ accountId, params }),
          },
        );
      } catch (err) {
        handleError(`Test ${action} failed`, err);
        throw err;
      }
    },
  };
});
