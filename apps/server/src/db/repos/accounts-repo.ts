import crypto from 'node:crypto';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type {
  AccountRecord,
  CreateAccountInput,
  UpdateAccountInput,
} from '@stockbit-controller/shared';

interface AccountRow {
  id: string;
  label: string;
  profile_dir: string;
  is_master: number;
  is_market_feed: number;
  low_memory_mode: number;
  block_heavy_media: number;
  default_multiplier: number;
  max_order_idr: number;
  daily_order_limit: number;
  buy_fee_bps: number;
  sell_fee_bps: number;
  notes: string;
  created_at: string;
  updated_at: string;
}

export class AccountsRepo {
  constructor(
    private readonly db: DatabaseSync,
    private readonly profilesDir: string,
  ) {}

  list(): AccountRecord[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM accounts ORDER BY is_master DESC, is_market_feed DESC, created_at ASC`,
      )
      .all() as unknown as AccountRow[];

    const memberRows = this.db
      .prepare(`SELECT account_id, group_id FROM account_group_members`)
      .all() as Array<{ account_id: string; group_id: string }>;

    const groupsByAccount = new Map<string, string[]>();
    for (const row of memberRows) {
      const existing = groupsByAccount.get(row.account_id) ?? [];
      existing.push(row.group_id);
      groupsByAccount.set(row.account_id, existing);
    }

    return rows.map((row) => this.mapRow(row, groupsByAccount.get(row.id) ?? []));
  }

  getById(id: string): AccountRecord | null {
    const row = this.db
      .prepare(`SELECT * FROM accounts WHERE id = ?`)
      .get(id) as unknown as AccountRow | undefined;
    if (!row) return null;

    const memberRows = this.db
      .prepare(`SELECT group_id FROM account_group_members WHERE account_id = ?`)
      .all(id) as Array<{ group_id: string }>;

    return this.mapRow(
      row,
      memberRows.map((m) => m.group_id),
    );
  }

  create(input: CreateAccountInput): AccountRecord {
    const id = `acc-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const profileDir = path.join(this.profilesDir, id);
    const lowMemoryMode = input.lowMemoryMode ?? !input.isMaster;

    this.db.exec('BEGIN');
    try {
      if (input.isMaster) {
        this.db.prepare(`UPDATE accounts SET is_master = 0`).run();
      }
      if (input.isMarketFeed) {
        this.db.prepare(`UPDATE accounts SET is_market_feed = 0`).run();
      }

      this.db
        .prepare(
          `INSERT INTO accounts (
            id, label, profile_dir, is_master, is_market_feed,
            low_memory_mode, block_heavy_media, default_multiplier,
            max_order_idr, daily_order_limit, buy_fee_bps, sell_fee_bps,
            notes, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.label,
          profileDir,
          input.isMaster ? 1 : 0,
          input.isMarketFeed ? 1 : 0,
          lowMemoryMode ? 1 : 0,
          input.blockHeavyMedia ? 1 : 0,
          input.defaultMultiplier,
          input.maxOrderIdr,
          input.dailyOrderLimit,
          input.buyFeeBps,
          input.sellFeeBps,
          input.notes,
          now,
          now,
        );

      if (input.groupIds.length > 0) {
        const insertMember = this.db.prepare(
          `INSERT OR IGNORE INTO account_group_members (group_id, account_id) VALUES (?, ?)`,
        );
        for (const groupId of input.groupIds) {
          insertMember.run(groupId, id);
        }
      }

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    const created = this.getById(id);
    if (!created) {
      throw new Error(`Failed to reload newly created account ${id}`);
    }
    return created;
  }

  update(id: string, input: UpdateAccountInput): AccountRecord | null {
    const existing = this.getById(id);
    if (!existing) return null;

    const now = new Date().toISOString();
    const nextIsMaster = input.isMaster ?? existing.isMaster;
    const nextIsMarketFeed = input.isMarketFeed ?? existing.isMarketFeed;

    this.db.exec('BEGIN');
    try {
      if (input.isMaster === true) {
        this.db
          .prepare(`UPDATE accounts SET is_master = 0 WHERE id != ?`)
          .run(id);
      }
      if (input.isMarketFeed === true) {
        this.db
          .prepare(`UPDATE accounts SET is_market_feed = 0 WHERE id != ?`)
          .run(id);
      }

      this.db
        .prepare(
          `UPDATE accounts SET
            label = ?,
            is_master = ?,
            is_market_feed = ?,
            low_memory_mode = ?,
            block_heavy_media = ?,
            default_multiplier = ?,
            max_order_idr = ?,
            daily_order_limit = ?,
            buy_fee_bps = ?,
            sell_fee_bps = ?,
            notes = ?,
            updated_at = ?
          WHERE id = ?`,
        )
        .run(
          input.label ?? existing.label,
          nextIsMaster ? 1 : 0,
          nextIsMarketFeed ? 1 : 0,
          (input.lowMemoryMode ?? existing.lowMemoryMode) ? 1 : 0,
          (input.blockHeavyMedia ?? existing.blockHeavyMedia) ? 1 : 0,
          input.defaultMultiplier ?? existing.defaultMultiplier,
          input.maxOrderIdr ?? existing.maxOrderIdr,
          input.dailyOrderLimit ?? existing.dailyOrderLimit,
          input.buyFeeBps ?? existing.buyFeeBps,
          input.sellFeeBps ?? existing.sellFeeBps,
          input.notes ?? existing.notes,
          now,
          id,
        );

      if (input.groupIds !== undefined) {
        this.db
          .prepare(`DELETE FROM account_group_members WHERE account_id = ?`)
          .run(id);
        const insertMember = this.db.prepare(
          `INSERT OR IGNORE INTO account_group_members (group_id, account_id) VALUES (?, ?)`,
        );
        for (const groupId of input.groupIds) {
          insertMember.run(groupId, id);
        }
      }

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return this.getById(id);
  }

  delete(id: string): boolean {
    const result = this.db
      .prepare(`DELETE FROM accounts WHERE id = ?`)
      .run(id);
    return Number(result.changes) > 0;
  }

  private mapRow(row: AccountRow, groupIds: string[]): AccountRecord {
    return {
      id: row.id,
      label: row.label,
      profileDir: row.profile_dir,
      isMaster: row.is_master === 1,
      isMarketFeed: row.is_market_feed === 1,
      lowMemoryMode: row.low_memory_mode === 1,
      blockHeavyMedia: row.block_heavy_media === 1,
      defaultMultiplier: row.default_multiplier,
      maxOrderIdr: row.max_order_idr,
      dailyOrderLimit: row.daily_order_limit,
      buyFeeBps: row.buy_fee_bps,
      sellFeeBps: row.sell_fee_bps,
      notes: row.notes,
      groupIds,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}
