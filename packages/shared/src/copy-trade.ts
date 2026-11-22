import { z } from 'zod';

export const COPY_TRADE_MODES = ['CONFIRM_QUEUE', 'AUTO_MIRROR'] as const;
export type CopyTradeMode = (typeof COPY_TRADE_MODES)[number];
export const CopyTradeModeSchema = z.enum(COPY_TRADE_MODES);

export const COPY_SIZING_STRATEGIES = [
  'SAME_LOTS',
  'MULTIPLIER',
  'PROPORTIONAL_RDN_RATIO',
  'PERCENT_HOLDINGS',
] as const;
export type CopySizingStrategy = (typeof COPY_SIZING_STRATEGIES)[number];
export const CopySizingStrategySchema = z.enum(COPY_SIZING_STRATEGIES);

export type MasterOrderEventType = 'BUY' | 'SELL' | 'CANCEL' | 'AUTO_ORDER';

export interface MasterOrderEvent {
  id: string;
  masterAccountId: string;
  masterAccountLabel: string;
  eventType: MasterOrderEventType;
  symbol: string;
  side: 'BUY' | 'SELL';
  price: number;
  lots: number;
  triggerCondition?: 'GTE' | 'LTE';
  triggerPrice?: number;
  masterOrderId?: string;
  isControllerOrigin: boolean;
  source: 'CHROME_CDP' | 'DRY_RUN_SIM';
  timestamp: string;
}

export interface CopyTradeRuleRecord {
  id: string;
  masterAccountId: string;
  masterAccountLabel: string;
  followerAccountId: string;
  followerAccountLabel: string;
  enabled: boolean;
  mode: CopyTradeMode;
  sizingStrategy: CopySizingStrategy;
  ratio: number;
  mirrorBuys: boolean;
  mirrorSells: boolean;
  mirrorCancels: boolean;
  mirrorAutoOrders: boolean;
  symbolAllowlist: string[];
  symbolBlocklist: string[];
  createdAt: string;
  updatedAt: string;
}

export interface CopyTradeProposalLeg {
  followerAccountId: string;
  followerAccountLabel: string;
  ruleId: string;
  mode: CopyTradeMode;
  eligible: boolean;
  lots: number;
  price: number;
  estimatedNetIdr: number;
  skipReason?: string;
}

export interface CopyTradeProposal {
  id: string;
  masterEvent: MasterOrderEvent;
  legs: CopyTradeProposalLeg[];
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXPIRED' | 'AUTO_EXECUTED';
  createdAt: string;
  expiresAt: string;
}

export interface CopyTradeAuditEntry {
  id: string;
  proposalId: string;
  masterEvent: MasterOrderEvent;
  mode: CopyTradeMode;
  results: Array<{
    followerAccountId: string;
    followerAccountLabel: string;
    lots: number;
    status:
      | 'MATCHED'
      | 'OPEN'
      | 'CANCELLED'
      | 'AUTO_ORDER_ARMED'
      | 'FAILED'
      | 'SKIPPED';
    brokerOrderId?: string | null;
    error?: string | null;
  }>;
  createdAt: string;
}

const TickerListSchema = z
  .array(
    z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9-]{2,10}$/),
  )
  .default([]);

export const UpsertCopyTradeRuleInputSchema = z
  .object({
    masterAccountId: z.string().min(1),
    followerAccountId: z.string().min(1),
    enabled: z.boolean().default(true),
    mode: CopyTradeModeSchema.default('CONFIRM_QUEUE'),
    sizingStrategy: CopySizingStrategySchema.default('PROPORTIONAL_RDN_RATIO'),
    ratio: z.number().min(0.05).max(20).default(1.0),
    mirrorBuys: z.boolean().default(true),
    mirrorSells: z.boolean().default(true),
    mirrorCancels: z.boolean().default(true),
    mirrorAutoOrders: z.boolean().default(false),
    symbolAllowlist: TickerListSchema,
    symbolBlocklist: TickerListSchema,
  })
  .refine((d) => d.masterAccountId !== d.followerAccountId, {
    message: 'Master and Follower accounts must be different.',
  });

export type UpsertCopyTradeRuleInput = z.infer<
  typeof UpsertCopyTradeRuleInputSchema
>;

export const SimulateMasterEventInputSchema = z.object({
  eventType: z.enum(['BUY', 'SELL', 'CANCEL', 'AUTO_ORDER']),
  symbol: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{2,10}$/),
  side: z.enum(['BUY', 'SELL']).default('BUY'),
  price: z.number().int().positive(),
  lots: z.number().int().positive().default(10),
  triggerCondition: z.enum(['GTE', 'LTE']).optional(),
  triggerPrice: z.number().int().positive().optional(),
  executeOnMasterFirst: z.boolean().default(false),
});

export type SimulateMasterEventInput = z.infer<
  typeof SimulateMasterEventInputSchema
>;
