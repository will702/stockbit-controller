import { z } from 'zod';
import {
  snapToIdxTick,
  stepIdxTick,
  type IdxTickOptions,
} from './idx-rules.js';

export const TPSL_EXECUTION_MODES = [
  'NATIVE_AUTO_ORDER',
  'LOCAL_WATCHER',
  'HYBRID_FAILSAFE',
] as const;

export type TpSlExecutionMode = (typeof TPSL_EXECUTION_MODES)[number];
export const TpSlExecutionModeSchema = z.enum(TPSL_EXECUTION_MODES);

export const TPSL_RULE_STATUSES = [
  'ARMED',
  'PAUSED',
  'PAUSED_AFTER_RESTART',
  'TRIGGERING',
  'COMPLETED',
  'CANCELLED',
  'FAILED',
] as const;

export type TpSlRuleStatus = (typeof TPSL_RULE_STATUSES)[number];
export const TpSlRuleStatusSchema = z.enum(TPSL_RULE_STATUSES);

export type TpSlTriggerReason =
  | 'TAKE_PROFIT'
  | 'STOP_LOSS'
  | 'TRAILING_STOP'
  | 'NATIVE_FILLED'
  | null;

export interface TpSlRuleRecord {
  id: string;
  accountId: string;
  accountLabel: string;
  symbol: string;
  mode: TpSlExecutionMode;
  isFca: boolean;
  dryRun: boolean;
  tpPrice: number | null;
  slPrice: number | null;
  trailingPercent: number | null;
  highWatermark: number | null;
  effectiveTrailingStopPrice: number | null;
  sellPercent: number;
  orderSlippageTicks: number;
  nativeTpOrderId: string | null;
  nativeSlOrderId: string | null;
  status: TpSlRuleStatus;
  triggeredReason: TpSlTriggerReason;
  triggeredPrice: number | null;
  executionOrderId: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NativeAutoOrder {
  autoOrderId: string;
  accountId: string;
  accountLabel: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  triggerCondition: 'GTE' | 'LTE';
  triggerPrice: number;
  orderPrice: number;
  lots: number;
  status: 'ACTIVE' | 'TRIGGERED' | 'CANCELLED' | 'EXPIRED';
  createdAt: string;
  source: 'CARINA_LIVE' | 'DRY_RUN_SIM';
}

export const BulkCreateTpSlInputSchema = z
  .object({
    symbol: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9-]{2,10}$/, 'Symbol must be 2-10 alphanumeric characters'),
    accountIds: z.array(z.string().min(1)).optional(),
    mode: TpSlExecutionModeSchema,
    priceInputMode: z
      .enum(['ABSOLUTE_PRICE', 'PERCENT_FROM_AVG'])
      .default('ABSOLUTE_PRICE'),
    tpPrice: z.number().int().positive().nullable().optional(),
    slPrice: z.number().int().positive().nullable().optional(),
    tpPercent: z.number().positive().max(500).nullable().optional(),
    slPercent: z.number().positive().max(95).nullable().optional(),
    trailingPercent: z.number().positive().max(50).nullable().optional(),
    sellPercent: z.number().min(1).max(100).default(100),
    orderSlippageTicks: z.number().int().min(0).max(5).default(1),
    isFca: z.boolean().default(false),
  })
  .superRefine((val, ctx) => {
    const hasTp =
      val.priceInputMode === 'ABSOLUTE_PRICE'
        ? val.tpPrice != null
        : val.tpPercent != null;
    const hasSl =
      val.priceInputMode === 'ABSOLUTE_PRICE'
        ? val.slPrice != null
        : val.slPercent != null;
    const hasTrailing = val.trailingPercent != null;

    if (!hasTp && !hasSl && !hasTrailing) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Provide at least one Take Profit, Stop Loss, or Trailing Stop.',
      });
    }

    if (val.mode === 'HYBRID_FAILSAFE') {
      if (!hasSl) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message:
            'HYBRID_FAILSAFE requires a Stop Loss (server-side disaster floor).',
        });
      }
      if (!hasTp && !hasTrailing) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message:
            'HYBRID_FAILSAFE requires a local Take Profit or Trailing Stop.',
        });
      }
    }

    if (val.mode === 'NATIVE_AUTO_ORDER' && hasTrailing && !hasTp && !hasSl) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          'NATIVE_AUTO_ORDER does not support trailing stop alone; use LOCAL_WATCHER or HYBRID_FAILSAFE.',
      });
    }
  });

export type BulkCreateTpSlInput = z.infer<typeof BulkCreateTpSlInputSchema>;

export const MoveBreakevenInputSchema = z.object({
  symbol: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{2,10}$/, 'Invalid symbol'),
  accountIds: z.array(z.string().min(1)).optional(),
  isFca: z.boolean().default(false),
  extraTicks: z.number().int().min(0).max(5).default(0),
});

export type MoveBreakevenInput = z.infer<typeof MoveBreakevenInputSchema>;

export const UpdateTpSlRuleInputSchema = z.object({
  tpPrice: z.number().int().positive().nullable().optional(),
  slPrice: z.number().int().positive().nullable().optional(),
  trailingPercent: z.number().positive().max(50).nullable().optional(),
  sellPercent: z.number().min(1).max(100).optional(),
  orderSlippageTicks: z.number().int().min(0).max(5).optional(),
});

export type UpdateTpSlRuleInput = z.infer<typeof UpdateTpSlRuleInputSchema>;

/**
 * Computes fee-adjusted breakeven sell price snapped UP to a valid IDX tick,
 * plus optional extra safety ticks above breakeven.
 */
export function computeBreakevenPrice(
  avgPrice: number,
  buyFeeBps: number,
  sellFeeBps: number,
  options?: IdxTickOptions & { extraTicks?: number },
): number {
  const safeAvg = Math.max(1, avgPrice);
  const buyMult = 1 + Math.max(0, buyFeeBps) / 10_000;
  const sellDiv = Math.max(0.5, 1 - Math.max(0, sellFeeBps) / 10_000);
  const rawBreakeven = (safeAvg * buyMult) / sellDiv;
  const baseTick = snapToIdxTick(rawBreakeven, 'ceil', {
    isFca: options?.isFca,
  });
  const extra = Math.max(0, Math.floor(options?.extraTicks ?? 0));
  return extra > 0
    ? stepIdxTick(baseTick, extra, { isFca: options?.isFca })
    : baseTick;
}

/**
 * Computes trailing stop trigger price from the high watermark snapped DOWN
 * to a valid IDX tick.
 */
export function computeTrailingStopPrice(
  highWatermark: number,
  trailingPercent: number,
  options?: IdxTickOptions,
): number {
  const raw = highWatermark * (1 - Math.max(0, trailingPercent) / 100);
  return snapToIdxTick(raw, 'floor', options);
}
