import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  computeTrailingStopPrice,
  type TpSlExecutionMode,
  type TpSlRuleRecord,
  type TpSlRuleStatus,
  type TpSlTriggerReason,
} from '@stockbit-controller/shared';

interface TpSlRow {
  id: string;
  account_id: string;
  account_label: string | null;
  symbol: string;
  mode: TpSlExecutionMode;
  is_fca: number;
  dry_run: number;
  tp_price: number | null;
  sl_price: number | null;
  trailing_percent: number | null;
  high_watermark: number | null;
  sell_percent: number;
  order_slippage_ticks: number;
  native_tp_order_id: string | null;
  native_sl_order_id: string | null;
  native_order_id: string | null;
  status: TpSlRuleStatus;
  triggered_reason: TpSlTriggerReason;
  triggered_price: number | null;
  execution_order_id: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreateTpSlRuleInput {
  accountId: string;
  symbol: string;
  mode: TpSlExecutionMode;
  isFca: boolean;
  dryRun: boolean;
  tpPrice: number | null;
  slPrice: number | null;
  trailingPercent: number | null;
  highWatermark: number | null;
  sellPercent: number;
  orderSlippageTicks: number;
  nativeTpOrderId: string | null;
  nativeSlOrderId: string | null;
  status?: TpSlRuleStatus;
}

export interface UpdateTpSlRulePatch {
  tpPrice?: number | null;
  slPrice?: number | null;
  trailingPercent?: number | null;
  highWatermark?: number | null;
  sellPercent?: number;
  orderSlippageTicks?: number;
  nativeTpOrderId?: string | null;
  nativeSlOrderId?: string | null;
  status?: TpSlRuleStatus;
  triggeredReason?: TpSlTriggerReason;
  triggeredPrice?: number | null;
  executionOrderId?: string | null;
  lastError?: string | null;
}

export class TpSlRepo {
  constructor(private readonly db: DatabaseSync) {}

  list(filter?: {
    symbol?: string;
    accountId?: string;
    status?: TpSlRuleStatus;
  }): TpSlRuleRecord[] {
    const clauses: string[] = [];
    const params: Array<string> = [];

    if (filter?.symbol) {
      clauses.push(`r.symbol = ?`);
      params.push(filter.symbol.toUpperCase());
    }
    if (filter?.accountId) {
      clauses.push(`r.account_id = ?`);
      params.push(filter.accountId);
    }
    if (filter?.status) {
      clauses.push(`r.status = ?`);
      params.push(filter.status);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db
      .prepare(
        `SELECT r.*, a.label AS account_label
         FROM tpsl_rules r
         LEFT JOIN accounts a ON a.id = r.account_id
         ${where}
         ORDER BY r.created_at DESC`,
      )
      .all(...params) as unknown as TpSlRow[];

    return rows.map((row) => this.mapRow(row));
  }

  getById(id: string): TpSlRuleRecord | null {
    const row = this.db
      .prepare(
        `SELECT r.*, a.label AS account_label
         FROM tpsl_rules r
         LEFT JOIN accounts a ON a.id = r.account_id
         WHERE r.id = ?`,
      )
      .get(id) as unknown as TpSlRow | undefined;
    return row ? this.mapRow(row) : null;
  }

  create(input: CreateTpSlRuleInput): TpSlRuleRecord {
    const id = `tpsl-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const status = input.status ?? 'ARMED';

    this.db
      .prepare(
        `INSERT INTO tpsl_rules (
          id, account_id, symbol, mode, is_fca, dry_run,
          tp_price, sl_price, trailing_percent, high_watermark,
          sell_percent, order_slippage_ticks,
          native_order_id, native_tp_order_id, native_sl_order_id,
          status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.accountId,
        input.symbol.toUpperCase(),
        input.mode,
        input.isFca ? 1 : 0,
        input.dryRun ? 1 : 0,
        input.tpPrice,
        input.slPrice,
        input.trailingPercent,
        input.highWatermark,
        input.sellPercent,
        input.orderSlippageTicks,
        input.nativeSlOrderId ?? input.nativeTpOrderId,
        input.nativeTpOrderId,
        input.nativeSlOrderId,
        status,
        now,
        now,
      );

    const saved = this.getById(id);
    if (!saved) throw new Error(`Failed to reload TP/SL rule ${id}`);
    return saved;
  }

  update(id: string, patch: UpdateTpSlRulePatch): TpSlRuleRecord | null {
    const existing = this.getById(id);
    if (!existing) return null;

    const now = new Date().toISOString();
    const nextTp = patch.tpPrice !== undefined ? patch.tpPrice : existing.tpPrice;
    const nextSl = patch.slPrice !== undefined ? patch.slPrice : existing.slPrice;
    const nextTrail =
      patch.trailingPercent !== undefined
        ? patch.trailingPercent
        : existing.trailingPercent;
    const nextWatermark =
      patch.highWatermark !== undefined
        ? patch.highWatermark
        : existing.highWatermark;
    const nextSellPct = patch.sellPercent ?? existing.sellPercent;
    const nextSlippage = patch.orderSlippageTicks ?? existing.orderSlippageTicks;
    const nextNativeTp =
      patch.nativeTpOrderId !== undefined
        ? patch.nativeTpOrderId
        : existing.nativeTpOrderId;
    const nextNativeSl =
      patch.nativeSlOrderId !== undefined
        ? patch.nativeSlOrderId
        : existing.nativeSlOrderId;
    const nextStatus = patch.status ?? existing.status;
    const nextReason =
      patch.triggeredReason !== undefined
        ? patch.triggeredReason
        : existing.triggeredReason;
    const nextTrigPrice =
      patch.triggeredPrice !== undefined
        ? patch.triggeredPrice
        : existing.triggeredPrice;
    const nextExecId =
      patch.executionOrderId !== undefined
        ? patch.executionOrderId
        : existing.executionOrderId;
    const nextErr =
      patch.lastError !== undefined ? patch.lastError : existing.lastError;

    this.db
      .prepare(
        `UPDATE tpsl_rules SET
          tp_price = ?,
          sl_price = ?,
          trailing_percent = ?,
          high_watermark = ?,
          sell_percent = ?,
          order_slippage_ticks = ?,
          native_order_id = ?,
          native_tp_order_id = ?,
          native_sl_order_id = ?,
          status = ?,
          triggered_reason = ?,
          triggered_price = ?,
          execution_order_id = ?,
          last_error = ?,
          updated_at = ?
         WHERE id = ?`,
      )
      .run(
        nextTp,
        nextSl,
        nextTrail,
        nextWatermark,
        nextSellPct,
        nextSlippage,
        nextNativeSl ?? nextNativeTp,
        nextNativeTp,
        nextNativeSl,
        nextStatus,
        nextReason,
        nextTrigPrice,
        nextExecId,
        nextErr,
        now,
        id,
      );

    return this.getById(id);
  }

  delete(id: string): boolean {
    const res = this.db.prepare(`DELETE FROM tpsl_rules WHERE id = ?`).run(id);
    return Number(res.changes) > 0;
  }

  pauseAllArmedOnRestart(): number {
    const now = new Date().toISOString();
    const res = this.db
      .prepare(
        `UPDATE tpsl_rules
         SET status = 'PAUSED_AFTER_RESTART', updated_at = ?
         WHERE status = 'ARMED' AND mode IN ('LOCAL_WATCHER', 'HYBRID_FAILSAFE')`,
      )
      .run(now);
    return Number(res.changes);
  }

  resumeAllPausedAfterRestart(): number {
    const now = new Date().toISOString();
    const res = this.db
      .prepare(
        `UPDATE tpsl_rules
         SET status = 'ARMED', updated_at = ?
         WHERE status = 'PAUSED_AFTER_RESTART'`,
      )
      .run(now);
    return Number(res.changes);
  }

  listArmedSymbols(): string[] {
    const ruleSyms = this.db
      .prepare(`SELECT DISTINCT symbol FROM tpsl_rules WHERE status = 'ARMED'`)
      .all() as Array<{ symbol: string }>;
    const dryAoSyms = this.db
      .prepare(
        `SELECT DISTINCT symbol FROM dry_run_auto_orders WHERE status = 'ACTIVE'`,
      )
      .all() as Array<{ symbol: string }>;
    return Array.from(
      new Set([...ruleSyms.map((r) => r.symbol), ...dryAoSyms.map((r) => r.symbol)]),
    );
  }

  cancelAllDryRun(): void {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE tpsl_rules
         SET status = 'CANCELLED', updated_at = ?
         WHERE dry_run = 1 AND status IN ('ARMED', 'PAUSED', 'PAUSED_AFTER_RESTART', 'TRIGGERING')`,
      )
      .run(now);
  }

  private mapRow(row: TpSlRow): TpSlRuleRecord {
    const isFca = row.is_fca === 1;
    const effectiveTrailingStopPrice =
      row.trailing_percent != null && row.high_watermark != null
        ? computeTrailingStopPrice(row.high_watermark, row.trailing_percent, {
            isFca,
          })
        : null;

    return {
      id: row.id,
      accountId: row.account_id,
      accountLabel: row.account_label ?? row.account_id,
      symbol: row.symbol,
      mode: row.mode,
      isFca,
      dryRun: row.dry_run === 1,
      tpPrice: row.tp_price,
      slPrice: row.sl_price,
      trailingPercent: row.trailing_percent,
      highWatermark: row.high_watermark,
      effectiveTrailingStopPrice,
      sellPercent: row.sell_percent,
      orderSlippageTicks: row.order_slippage_ticks,
      nativeTpOrderId: row.native_tp_order_id,
      nativeSlOrderId: row.native_sl_order_id ?? row.native_order_id,
      status: row.status,
      triggeredReason: row.triggered_reason,
      triggeredPrice: row.triggered_price,
      executionOrderId: row.execution_order_id,
      lastError: row.last_error,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}
