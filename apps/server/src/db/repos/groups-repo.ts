import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  AccountGroup,
  CreateGroupInput,
  UpdateGroupInput,
} from '@stockbit-controller/shared';

interface GroupRow {
  id: string;
  name: string;
  color: string;
  created_at: string;
}

export class GroupsRepo {
  constructor(private readonly db: DatabaseSync) {}

  list(): AccountGroup[] {
    const rows = this.db
      .prepare(`SELECT * FROM account_groups ORDER BY name ASC`)
      .all() as unknown as GroupRow[];

    const members = this.db
      .prepare(`SELECT group_id, account_id FROM account_group_members`)
      .all() as Array<{ group_id: string; account_id: string }>;

    const byGroup = new Map<string, string[]>();
    for (const m of members) {
      const list = byGroup.get(m.group_id) ?? [];
      list.push(m.account_id);
      byGroup.set(m.group_id, list);
    }

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      color: row.color,
      accountIds: byGroup.get(row.id) ?? [],
      createdAt: row.created_at,
    }));
  }

  getById(id: string): AccountGroup | null {
    const row = this.db
      .prepare(`SELECT * FROM account_groups WHERE id = ?`)
      .get(id) as unknown as GroupRow | undefined;
    if (!row) return null;

    const members = this.db
      .prepare(`SELECT account_id FROM account_group_members WHERE group_id = ?`)
      .all(id) as Array<{ account_id: string }>;

    return {
      id: row.id,
      name: row.name,
      color: row.color,
      accountIds: members.map((m) => m.account_id),
      createdAt: row.created_at,
    };
  }

  create(input: CreateGroupInput): AccountGroup {
    const id = `grp-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();

    this.db.exec('BEGIN');
    try {
      this.db
        .prepare(
          `INSERT INTO account_groups (id, name, color, created_at) VALUES (?, ?, ?, ?)`,
        )
        .run(id, input.name, input.color, now);

      if (input.accountIds.length > 0) {
        const insertMember = this.db.prepare(
          `INSERT OR IGNORE INTO account_group_members (group_id, account_id) VALUES (?, ?)`,
        );
        for (const accountId of input.accountIds) {
          insertMember.run(id, accountId);
        }
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    const created = this.getById(id);
    if (!created) throw new Error(`Failed to load created group ${id}`);
    return created;
  }

  update(id: string, input: UpdateGroupInput): AccountGroup | null {
    const existing = this.getById(id);
    if (!existing) return null;

    this.db.exec('BEGIN');
    try {
      this.db
        .prepare(`UPDATE account_groups SET name = ?, color = ? WHERE id = ?`)
        .run(input.name ?? existing.name, input.color ?? existing.color, id);

      if (input.accountIds !== undefined) {
        this.db
          .prepare(`DELETE FROM account_group_members WHERE group_id = ?`)
          .run(id);
        const insertMember = this.db.prepare(
          `INSERT OR IGNORE INTO account_group_members (group_id, account_id) VALUES (?, ?)`,
        );
        for (const accountId of input.accountIds) {
          insertMember.run(id, accountId);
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
      .prepare(`DELETE FROM account_groups WHERE id = ?`)
      .run(id);
    return Number(result.changes) > 0;
  }
}
