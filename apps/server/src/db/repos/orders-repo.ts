import type { DatabaseSync } from 'node:sqlite';
import type {
  OrderBatchRecord,
  OrderLegRecord,
  OrderLegStatus,
} from '@stockbit-controller/shared';

interface BatchRow {
  id: string;
  idempotency_key: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  price: number;
  dry_run: number;
  created_at: string;
}

interface LegRow {
  id: string;
  batch_id: string;
  account_id: string;
  account_label: string | null;
  lots: number;
  price: number;
  status: OrderLegStatus;
  broker_order_id: string | null;
  error_message: string | null;
  latency_ms: number | null;
  created_at: string;
}

export class OrdersRepo {
  constructor(private readonly db: DatabaseSync) {}

  createBatch(
    batch: {
      id: string;
      idempotencyKey: string;
      symbol: string;
      side: 'BUY' | 'SELL';
      price: number;
      dryRun: boolean;
      intentJson: string;
      createdAt: string;
    },
    legs: Array<{
      id: string;
      accountId: string;
      lots: number;
      price: number;
      status: OrderLegStatus;
      brokerOrderId: string | null;
      errorMessage: string | null;
      latencyMs: number | null;
      createdAt: string;
    }>,
  ): OrderBatchRecord {
    this.db.exec('BEGIN');
    try {
      this.db
        .prepare(
          `INSERT INTO order_batches (
            id, idempotency_key, symbol, side, price, dry_run, intent_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          batch.id,
          batch.idempotencyKey,
          batch.symbol,
          batch.side,
          batch.price,
          batch.dryRun ? 1 : 0,
          batch.intentJson,
          batch.createdAt,
        );

      const insertLeg = this.db.prepare(
        `INSERT INTO order_legs (
          id, batch_id, account_id, lots, price, status, broker_order_id, error_message, latency_ms, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );

      for (const leg of legs) {
        insertLeg.run(
          leg.id,
          batch.id,
          leg.accountId,
          leg.lots,
          leg.price,
          leg.status,
          leg.brokerOrderId,
          leg.errorMessage,
          leg.latencyMs,
          leg.createdAt,
        );
      }

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    const loaded = this.getBatchById(batch.id);
    if (!loaded) {
      throw new Error(`Failed to reload created order batch ${batch.id}`);
    }
    return loaded;
  }

  updateLeg(
    legId: string,
    patch: {
      status?: OrderLegStatus;
      brokerOrderId?: string | null;
      errorMessage?: string | null;
      latencyMs?: number | null;
    },
  ): void {
    const existing = this.db
      .prepare(
        `SELECT status, broker_order_id, error_message, latency_ms FROM order_legs WHERE id = ?`,
      )
      .get(legId) as
      | {
          status: OrderLegStatus;
          broker_order_id: string | null;
          error_message: string | null;
          latency_ms: number | null;
        }
      | undefined;

    if (!existing) return;

    this.db
      .prepare(
        `UPDATE order_legs
         SET status = ?, broker_order_id = ?, error_message = ?, latency_ms = ?
         WHERE id = ?`,
      )
      .run(
        patch.status ?? existing.status,
        patch.brokerOrderId !== undefined
          ? patch.brokerOrderId
          : existing.broker_order_id,
        patch.errorMessage !== undefined
          ? patch.errorMessage
          : existing.error_message,
        patch.latencyMs !== undefined ? patch.latencyMs : existing.latency_ms,
        legId,
      );
  }

  getBatchById(batchId: string): OrderBatchRecord | null {
    const row = this.db
      .prepare(
        `SELECT id, idempotency_key, symbol, side, price, dry_run, created_at
         FROM order_batches WHERE id = ?`,
      )
      .get(batchId) as unknown as BatchRow | undefined;
    if (!row) return null;

    const legRows = this.db
      .prepare(
        `SELECT l.id, l.batch_id, l.account_id, a.label AS account_label,
                l.lots, l.price, l.status, l.broker_order_id, l.error_message, l.latency_ms, l.created_at
         FROM order_legs l
         LEFT JOIN accounts a ON a.id = l.account_id
         WHERE l.batch_id = ?
         ORDER BY l.rowid ASC`,
      )
      .all(batchId) as unknown as LegRow[];

    return this.mapBatch(row, legRows);
  }

  findBatchByIdempotencyKey(key: string): OrderBatchRecord | null {
    const row = this.db
      .prepare(`SELECT id FROM order_batches WHERE idempotency_key = ?`)
      .get(key) as { id: string } | undefined;
    return row ? this.getBatchById(row.id) : null;
  }

  listRecentBatches(limit = 50): OrderBatchRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, idempotency_key, symbol, side, price, dry_run, created_at
         FROM order_batches
         ORDER BY created_at DESC
         LIMIT ?`,
      )
      .all(limit) as unknown as BatchRow[];

    if (rows.length === 0) return [];

    const batchIds = rows.map((r) => r.id);
    const placeholders = batchIds.map(() => '?').join(', ');
    const legRows = this.db
      .prepare(
        `SELECT l.id, l.batch_id, l.account_id, a.label AS account_label,
                l.lots, l.price, l.status, l.broker_order_id, l.error_message, l.latency_ms, l.created_at
         FROM order_legs l
         LEFT JOIN accounts a ON a.id = l.account_id
         WHERE l.batch_id IN (${placeholders})
         ORDER BY l.rowid ASC`,
      )
      .all(...batchIds) as unknown as LegRow[];

    const legsByBatch = new Map<string, LegRow[]>();
    for (const leg of legRows) {
      const list = legsByBatch.get(leg.batch_id) ?? [];
      list.push(leg);
      legsByBatch.set(leg.batch_id, list);
    }

    return rows.map((row) =>
      this.mapBatch(row, legsByBatch.get(row.id) ?? []),
    );
  }

  getDailyOrderCountForAccount(accountId: string, wibDate: string): number {
    const wibMidnightUtcIso = new Date(`${wibDate}T00:00:00+07:00`).toISOString();
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM order_legs
         WHERE account_id = ?
           AND created_at >= ?
           AND status NOT IN ('SKIPPED', 'FAILED')`,
      )
      .get(accountId, wibMidnightUtcIso) as { cnt: number };
    return Number(row?.cnt ?? 0);
  }

  private mapBatch(row: BatchRow, legRows: LegRow[]): OrderBatchRecord {
    return {
      id: row.id,
      idempotencyKey: row.idempotency_key,
      symbol: row.symbol,
      side: row.side,
      price: row.price,
      dryRun: row.dry_run === 1,
      createdAt: row.created_at,
      legs: legRows.map(
        (l): OrderLegRecord => ({
          id: l.id,
          batchId: l.batch_id,
          accountId: l.account_id,
          accountLabel: l.account_label ?? l.account_id,
          lots: l.lots,
          price: l.price,
          status: l.status,
          brokerOrderId: l.broker_order_id,
          errorMessage: l.error_message,
          latencyMs: l.latency_ms,
          createdAt: l.created_at,
        }),
      ),
    };
  }
}
