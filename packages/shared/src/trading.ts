import { z } from 'zod';
import type { AccountOrderSizeResult } from './sizing.js';
import type { TradingMode } from './schemas.js';

export interface OrderbookLevel {
  price: number;
  lots: number;
  queueCount?: number;
}

export interface MarketQuote {
  symbol: string;
  lastPrice: number;
  prevClose: number;
  change: number;
  changePercent: number;
  high: number;
  low: number;
  volumeLots: number;
  isFca: boolean;
  updatedAt: string;
  source: 'EXODUS_LIVE' | 'DRY_RUN_SIM';
}

export interface OrderbookSnapshot {
  symbol: string;
  lastPrice: number;
  prevClose: number;
  bids: OrderbookLevel[];
  offers: OrderbookLevel[];
  updatedAt: string;
  source: 'EXODUS_LIVE' | 'DRY_RUN_SIM';
}

export interface AccountBalance {
  accountId: string;
  rdnCashIdr: number;
  buyingPowerIdr: number;
  portfolioValueIdr: number;
  totalEquityIdr: number;
  updatedAt: string;
  source: 'CARINA_LIVE' | 'DRY_RUN_SIM';
}

export interface AccountHolding {
  accountId: string;
  accountLabel: string;
  symbol: string;
  totalLots: number;
  availableLots: number;
  avgPrice: number;
  lastPrice: number;
  marketValueIdr: number;
  unrealizedPnlIdr: number;
  unrealizedPnlPct: number;
}

export interface ConsolidatedPositionRow {
  symbol: string;
  totalLots: number;
  totalAvailableLots: number;
  weightedAvgPrice: number;
  lastPrice: number;
  totalMarketValueIdr: number;
  totalUnrealizedPnlIdr: number;
  totalUnrealizedPnlPct: number;
  legs: AccountHolding[];
}

export type BrokerOrderStatus =
  | 'OPEN'
  | 'PARTIAL'
  | 'MATCHED'
  | 'CANCELLED'
  | 'REJECTED';

export interface BrokerOrder {
  orderId: string;
  accountId: string;
  accountLabel: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  price: number;
  lots: number;
  filledLots: number;
  status: BrokerOrderStatus;
  createdAt: string;
  updatedAt: string;
  source: 'CARINA_LIVE' | 'DRY_RUN_SIM';
}

export const BuySizingModeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('FIXED_LOTS'), lots: z.number().int().positive() }),
  z.object({
    kind: z.literal('PERCENT_BUYING_POWER'),
    percent: z.number().positive().max(100),
  }),
  z.object({ kind: z.literal('FIXED_RUPIAH'), amountIdr: z.number().positive() }),
  z.object({
    kind: z.literal('ACCOUNT_MULTIPLIER'),
    baseLots: z.number().positive(),
  }),
]);

export const SellSizingModeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('FIXED_LOTS'), lots: z.number().int().positive() }),
  z.object({
    kind: z.literal('PERCENT_HOLDINGS'),
    percent: z.number().positive().max(100),
  }),
  z.object({ kind: z.literal('ALL_AVAILABLE') }),
]);

export const OrderIntentSchema = z.object({
  symbol: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{2,10}$/, 'Symbol must be 2-10 alphanumeric characters'),
  side: z.enum(['BUY', 'SELL']),
  price: z.number().int().positive(),
  isFca: z.boolean().default(false),
  targetAccountIds: z.array(z.string().min(1)).min(1),
  sizingMode: z.union([BuySizingModeSchema, SellSizingModeSchema]),
  notes: z.string().max(200).default(''),
});

export type OrderIntent = z.infer<typeof OrderIntentSchema>;

export interface OrderPreviewLeg extends AccountOrderSizeResult {
  dailyOrdersUsed: number;
  dailyOrderLimit: number;
  blockedReason?: string;
}

export interface OrderPreviewResponse {
  previewToken: string;
  expiresAt: string;
  tradingMode: TradingMode;
  symbol: string;
  side: 'BUY' | 'SELL';
  price: number;
  isFca: boolean;
  idxSessionWarning: string | null;
  legs: OrderPreviewLeg[];
  totalEligibleAccounts: number;
  totalLots: number;
  totalGrossIdr: number;
  totalFeeIdr: number;
  totalNetIdr: number;
  canExecute: boolean;
  blockingReason?: string;
}

export type OrderLegStatus =
  | 'PENDING'
  | 'OPEN'
  | 'MATCHED'
  | 'REJECTED'
  | 'FAILED'
  | 'SKIPPED';

export interface OrderLegRecord {
  id: string;
  batchId: string;
  accountId: string;
  accountLabel: string;
  lots: number;
  price: number;
  status: OrderLegStatus;
  brokerOrderId: string | null;
  errorMessage: string | null;
  latencyMs: number | null;
  createdAt: string;
}

export interface OrderBatchRecord {
  id: string;
  idempotencyKey: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  price: number;
  dryRun: boolean;
  createdAt: string;
  legs: OrderLegRecord[];
}

export type AccountRdnSyncState =
  | 'SYNCED'
  | 'PENDING_ENDPOINT'
  | 'PIN_LOCKED'
  | 'WAITING_LOGIN'
  | 'CHROME_CLOSED'
  | 'ERROR';

export interface AccountRdnSyncStatus {
  accountId: string;
  state: AccountRdnSyncState;
  source: 'PASSIVE_CHROME' | 'ACTIVE_POLL' | null;
  lastSyncedAt: string | null;
  lastError: string | null;
}

export interface RdnSyncSummary {
  autoSyncEnabled: boolean;
  intervalMs: number;
  boundCashEndpoint: boolean;
  cashEndpointAutoDiscovered: boolean;
  syncedCount: number;
  lastSyncAt: string | null;
  accounts: Record<string, AccountRdnSyncStatus>;
}

export const UpdateRdnSyncConfigSchema = z.object({
  autoSyncEnabled: z.boolean().optional(),
  intervalMs: z.number().int().min(5_000).max(120_000).optional(),
});

export type UpdateRdnSyncConfigInput = z.infer<typeof UpdateRdnSyncConfigSchema>;

export const SyncRdnNowSchema = z
  .object({
    accountIds: z.array(z.string().min(1)).optional(),
    applyToDryRun: z.boolean().optional(),
  })
  .optional();

export type SyncRdnNowInput = z.infer<typeof SyncRdnNowSchema>;

export interface PortfolioSnapshotPayload {
  balances: AccountBalance[];
  holdings: AccountHolding[];
  consolidated: ConsolidatedPositionRow[];
  openOrders: BrokerOrder[];
  updatedAt: string;
  liveBalances?: AccountBalance[];
  rdnSync?: RdnSyncSummary;
}
