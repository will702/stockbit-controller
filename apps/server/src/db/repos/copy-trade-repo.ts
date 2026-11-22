import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  CopySizingStrategy,
  CopyTradeAuditEntry,
  CopyTradeMode,
  CopyTradeRuleRecord,
  UpsertCopyTradeRuleInput,
} from '@stockbit-controller/shared';

interface CopyRuleRow {
  id: string;
  master_account_id: string;
  master_label: string | null;
  follower_account_id: string;
  follower_label: string | null;
  enabled: number;
  mode: CopyTradeMode;
  sizing_strategy: CopySizingStrategy;
  ratio: number;
  mirror_buys: number;
  mirror_sells: number;
  mirror_cancels: number;
  mirror_auto_orders: number;
  symbol_allowlist_json: string;
  symbol_blocklist_json: string;
  created_at: string;
  updated_at: string;
}

export class CopyTradeRepo {
  constructor(private readonly db: DatabaseSync) {}

  listRules(): CopyTradeRuleRecord[] {
    const rows = this.db
      .prepare(
        `SELECT r.*, m.label AS master_label, f.label AS follower_label
         FROM copy_trade_rules r
         LEFT JOIN accounts m ON m.id = r.master_account_id
         LEFT JOIN accounts f ON f.id = r.follower_account_id
         ORDER BY f.label ASC, r.created_at ASC`,
      )
      .all() as unknown as CopyRuleRow[];
    return rows.map((row) => this.mapRow(row));
  }

  listEnabledForMaster(masterAccountId: string): CopyTradeRuleRecord[] {
    const rows = this.db
      .prepare(
        `SELECT r.*, m.label AS master_label, f.label AS follower_label
         FROM copy_trade_rules r
         LEFT JOIN accounts m ON m.id = r.master_account_id
         LEFT JOIN accounts f ON f.id = r.follower_account_id
         WHERE r.master_account_id = ? AND r.enabled = 1
         ORDER BY f.label ASC`,
      )
      .all(masterAccountId) as unknown as CopyRuleRow[];
    return rows.map((row) => this.mapRow(row));
  }

  getRuleById(id: string): CopyTradeRuleRecord | null {
    const row = this.db
      .prepare(
        `SELECT r.*, m.label AS master_label, f.label AS follower_label
         FROM copy_trade_rules r
         LEFT JOIN accounts m ON m.id = r.master_account_id
         LEFT JOIN accounts f ON f.id = r.follower_account_id
         WHERE r.id = ?`,
      )
      .get(id) as unknown as CopyRuleRow | undefined;
    return row ? this.mapRow(row) : null;
  }

  upsertRule(input: UpsertCopyTradeRuleInput): CopyTradeRuleRecord {
    const id = `ct-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO copy_trade_rules (
          id, master_account_id, follower_account_id, enabled, mode,
          sizing_strategy, ratio, mirror_buys, mirror_sells,
          mirror_cancels, mirror_auto_orders,
          symbol_allowlist_json, symbol_blocklist_json,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(master_account_id, follower_account_id) DO UPDATE SET
          enabled = excluded.enabled,
          mode = excluded.mode,
          sizing_strategy = excluded.sizing_strategy,
          ratio = excluded.ratio,
          mirror_buys = excluded.mirror_buys,
          mirror_sells = excluded.mirror_sells,
          mirror_cancels = excluded.mirror_cancels,
          mirror_auto_orders = excluded.mirror_auto_orders,
          symbol_allowlist_json = excluded.symbol_allowlist_json,
          symbol_blocklist_json = excluded.symbol_blocklist_json,
          updated_at = excluded.updated_at`,
      )
      .run(
        id,
        input.masterAccountId,
        input.followerAccountId,
        input.enabled ? 1 : 0,
        input.mode,
        input.sizingStrategy,
        input.ratio,
        input.mirrorBuys ? 1 : 0,
        input.mirrorSells ? 1 : 0,
        input.mirrorCancels ? 1 : 0,
        input.mirrorAutoOrders ? 1 : 0,
        JSON.stringify(input.symbolAllowlist),
        JSON.stringify(input.symbolBlocklist),
        now,
        now,
      );

    const row = this.db
      .prepare(
        `SELECT r.*, m.label AS master_label, f.label AS follower_label
         FROM copy_trade_rules r
         LEFT JOIN accounts m ON m.id = r.master_account_id
         LEFT JOIN accounts f ON f.id = r.follower_account_id
         WHERE r.master_account_id = ? AND r.follower_account_id = ?`,
      )
      .get(input.masterAccountId, input.followerAccountId) as unknown as CopyRuleRow;

    return this.mapRow(row);
  }

  deleteRule(id: string): boolean {
    const res = this.db
      .prepare(`DELETE FROM copy_trade_rules WHERE id = ?`)
      .run(id);
    return Number(res.changes) > 0;
  }

  recordAudit(entry: CopyTradeAuditEntry): void {
    this.db
      .prepare(
        `INSERT INTO copy_trade_audit_log (
          id, proposal_id, master_account_id, event_type, symbol, price, lots, mode, payload_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        entry.id,
        entry.proposalId,
        entry.masterEvent.masterAccountId,
        entry.masterEvent.eventType,
        entry.masterEvent.symbol,
        entry.masterEvent.price,
        entry.masterEvent.lots,
        entry.mode,
        JSON.stringify(entry),
        entry.createdAt,
      );
  }

  listAuditLog(limit = 50): CopyTradeAuditEntry[] {
    const rows = this.db
      .prepare(
        `SELECT payload_json FROM copy_trade_audit_log ORDER BY created_at DESC LIMIT ?`,
      )
      .all(limit) as Array<{ payload_json: string }>;

    return rows
      .map((r) => {
        try {
          return JSON.parse(r.payload_json) as CopyTradeAuditEntry;
        } catch {
          return null;
        }
      })
      .filter((x): x is CopyTradeAuditEntry => x !== null);
  }

  private mapRow(row: CopyRuleRow): CopyTradeRuleRecord {
    return {
      id: row.id,
      masterAccountId: row.master_account_id,
      masterAccountLabel: row.master_label ?? row.master_account_id,
      followerAccountId: row.follower_account_id,
      followerAccountLabel: row.follower_label ?? row.follower_account_id,
      enabled: row.enabled === 1,
      mode: row.mode,
      sizingStrategy: row.sizing_strategy,
      ratio: row.ratio,
      mirrorBuys: row.mirror_buys === 1,
      mirrorSells: row.mirror_sells === 1,
      mirrorCancels: row.mirror_cancels === 1,
      mirrorAutoOrders: row.mirror_auto_orders === 1,
      symbolAllowlist: JSON.parse(row.symbol_allowlist_json) as string[],
      symbolBlocklist: JSON.parse(row.symbol_blocklist_json) as string[],
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}
