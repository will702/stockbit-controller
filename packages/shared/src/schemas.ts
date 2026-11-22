import { z } from 'zod';
import {
  CapturedNetworkEventSchema,
  EndpointBindingSchema,
  type CapturedNetworkEvent,
  type EndpointBinding,
} from './endpoints.js';
import type { IdxMarketStatus } from './idx-rules.js';
import type {
  MarketQuote,
  OrderBatchRecord,
  OrderbookSnapshot,
  PortfolioSnapshotPayload,
} from './trading.js';
import type { NativeAutoOrder, TpSlRuleRecord } from './tpsl.js';
import type {
  CopyTradeAuditEntry,
  CopyTradeProposal,
  CopyTradeRuleRecord,
} from './copy-trade.js';

export const ACCOUNT_AUTH_STATES = [
  'CHROME_CLOSED',
  'STARTING',
  'LOGGED_OUT',
  'DATA_ONLY',
  'TRADING_READY',
  'ERROR',
] as const;

export type AccountAuthState = (typeof ACCOUNT_AUTH_STATES)[number];
export const AccountAuthStateSchema = z.enum(ACCOUNT_AUTH_STATES);

export const TradingModeSchema = z.enum(['DRY_RUN', 'LIVE']);
export type TradingMode = z.infer<typeof TradingModeSchema>;

export const AccountRecordSchema = z.object({
  id: z.string(),
  label: z.string().min(1).max(60),
  profileDir: z.string(),
  isMaster: z.boolean(),
  isMarketFeed: z.boolean(),
  lowMemoryMode: z.boolean(),
  blockHeavyMedia: z.boolean(),
  defaultMultiplier: z.number().positive().max(100),
  maxOrderIdr: z.number().int().nonnegative(),
  dailyOrderLimit: z.number().int().positive().max(5000),
  buyFeeBps: z.number().int().nonnegative().max(1000),
  sellFeeBps: z.number().int().nonnegative().max(1000),
  notes: z.string().default(''),
  groupIds: z.array(z.string()).default([]),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type AccountRecord = z.infer<typeof AccountRecordSchema>;

export const CreateAccountInputSchema = z.object({
  label: z.string().trim().min(1).max(60),
  isMaster: z.boolean().default(false),
  isMarketFeed: z.boolean().default(false),
  lowMemoryMode: z.boolean().optional(),
  blockHeavyMedia: z.boolean().default(false),
  defaultMultiplier: z.number().positive().max(100).default(1.0),
  maxOrderIdr: z.number().int().nonnegative().default(50_000_000),
  dailyOrderLimit: z.number().int().positive().max(5000).default(50),
  buyFeeBps: z.number().int().nonnegative().max(1000).default(15),
  sellFeeBps: z.number().int().nonnegative().max(1000).default(25),
  notes: z.string().max(500).default(''),
  groupIds: z.array(z.string()).default([]),
});

export type CreateAccountInput = z.infer<typeof CreateAccountInputSchema>;

export const UpdateAccountInputSchema = CreateAccountInputSchema.partial();
export type UpdateAccountInput = z.infer<typeof UpdateAccountInputSchema>;

export const AccountRuntimeStatusSchema = z.object({
  accountId: z.string(),
  authState: AccountAuthStateSchema,
  browserOpen: z.boolean(),
  recording: z.boolean(),
  currentUrl: z.string().nullable(),
  exodusJwtExp: z.number().nullable(),
  carinaJwtExp: z.number().nullable(),
  lastExodusSeenAt: z.string().nullable(),
  lastCarinaSeenAt: z.string().nullable(),
  lastError: z.string().nullable(),
});

export type AccountRuntimeStatus = z.infer<typeof AccountRuntimeStatusSchema>;

export interface AccountWithRuntime extends AccountRecord {
  runtime: AccountRuntimeStatus;
}

export const AccountGroupSchema = z.object({
  id: z.string(),
  name: z.string().min(1).max(40),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#3b82f6'),
  accountIds: z.array(z.string()).default([]),
  createdAt: z.string(),
});

export type AccountGroup = z.infer<typeof AccountGroupSchema>;

export const CreateGroupInputSchema = z.object({
  name: z.string().trim().min(1).max(40),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#3b82f6'),
  accountIds: z.array(z.string()).default([]),
});

export type CreateGroupInput = z.infer<typeof CreateGroupInputSchema>;

export const UpdateGroupInputSchema = CreateGroupInputSchema.partial();
export type UpdateGroupInput = z.infer<typeof UpdateGroupInputSchema>;

export interface SystemStateSnapshot {
  phase: 4;
  tradingMode: TradingMode;
  liveExecutionUnlocked: boolean;
  emergencyHalt: boolean;
  watchedSymbol: string;
  dryRunSeedCashIdr: number;
  armedTpSlCount: number;
  pausedAfterRestartCount: number;
  copyTradeEnabledCount: number;
  pendingCopyProposalsCount: number;
  idxSession: IdxMarketStatus;
  uptimeSec: number;
  boundReadCount: number;
  boundWriteCount: number;
  recordingAccountIds: string[];
}

export interface ToastMessage {
  id: string;
  level: 'info' | 'success' | 'warning' | 'error';
  title: string;
  detail?: string;
  timestamp: string;
}

export const WsSnapshotPayloadSchema = z.object({
  system: z.custom<SystemStateSnapshot>(),
  accounts: z.array(z.custom<AccountWithRuntime>()),
  groups: z.array(AccountGroupSchema),
  bindings: z.array(EndpointBindingSchema),
  recentCaptures: z.array(CapturedNetworkEventSchema),
});

export type WsServerEvent =
  | {
      type: 'SNAPSHOT';
      payload: {
        system: SystemStateSnapshot;
        accounts: AccountWithRuntime[];
        groups: AccountGroup[];
        bindings: EndpointBinding[];
        recentCaptures: CapturedNetworkEvent[];
        portfolio?: PortfolioSnapshotPayload;
        market?: { quote: MarketQuote; orderbook: OrderbookSnapshot };
        orderHistory?: OrderBatchRecord[];
        tpslRules?: TpSlRuleRecord[];
        nativeAutoOrders?: NativeAutoOrder[];
        copyTradeRules?: CopyTradeRuleRecord[];
        copyProposals?: CopyTradeProposal[];
        copyAuditLog?: CopyTradeAuditEntry[];
      };
    }
  | {
      type: 'ACCOUNT_STATE';
      payload: AccountWithRuntime;
    }
  | {
      type: 'ACCOUNTS_UPDATED';
      payload: AccountWithRuntime[];
    }
  | {
      type: 'GROUPS_UPDATED';
      payload: AccountGroup[];
    }
  | {
      type: 'CAPTURED_REQUEST';
      payload: CapturedNetworkEvent;
    }
  | {
      type: 'CAPTURES_CLEARED';
    }
  | {
      type: 'ENDPOINT_BINDING_UPDATED';
      payload: EndpointBinding[];
    }
  | {
      type: 'SYSTEM_STATE';
      payload: SystemStateSnapshot;
    }
  | {
      type: 'PORTFOLIO_SNAPSHOT';
      payload: PortfolioSnapshotPayload;
    }
  | {
      type: 'MARKET_TICK';
      payload: { quote: MarketQuote; orderbook: OrderbookSnapshot };
    }
  | {
      type: 'ORDER_BATCH_UPDATE';
      payload: OrderBatchRecord;
    }
  | {
      type: 'ORDER_HISTORY_UPDATED';
      payload: OrderBatchRecord[];
    }
  | {
      type: 'TPSL_RULES_UPDATED';
      payload: TpSlRuleRecord[];
    }
  | {
      type: 'NATIVE_AUTO_ORDERS_UPDATED';
      payload: NativeAutoOrder[];
    }
  | {
      type: 'COPY_TRADE_RULES_UPDATED';
      payload: CopyTradeRuleRecord[];
    }
  | {
      type: 'COPY_TRADE_PROPOSALS_UPDATED';
      payload: CopyTradeProposal[];
    }
  | {
      type: 'COPY_TRADE_AUDIT_UPDATED';
      payload: CopyTradeAuditEntry[];
    }
  | {
      type: 'TOAST';
      payload: ToastMessage;
    };
