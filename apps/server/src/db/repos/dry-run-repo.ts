import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  calculateOrderValue,
  type BrokerOrderStatus,
} from '@stockbit-controller/shared';

export const DEFAULT_DRY_RUN_CASH_IDR = 50_000_000;

export interface DryRunWalletRow {
  accountId: string;
  rdnCashIdr: number;
  buyingPowerIdr: number;
  updatedAt: string;
}

export interface DryRunPositionRow {
  accountId: string;
  symbol: string;
  totalLots: number;
  availableLots: number;
  avgPrice: number;
  updatedAt: string;
}

export interface DryRunOrderRow {
  id: string;
  accountId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  price: number;
  lots: number;
  filledLots: number;
  status: BrokerOrderStatus;
  createdAt: string;
  updatedAt: string;
}

export interface DryRunAutoOrderRow {
  id: string;
  accountId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  triggerCondition: 'GTE' | 'LTE';
  triggerPrice: number;
  orderPrice: number;
  lots: number;
  status: 'ACTIVE' | 'TRIGGERED' | 'CANCELLED' | 'EXPIRED';
  createdAt: string;
  updatedAt: string;
}

export class DryRunRepo {
  constructor(private readonly db: DatabaseSync) {}

  ensureWallet(accountId: string): DryRunWalletRow {
    const existing = this.db
      .prepare(
        `SELECT account_id, rdn_cash_idr, buying_power_idr, updated_at
         FROM dry_run_wallets WHERE account_id = ?`,
      )
      .get(accountId) as
      | {
          account_id: string;
          rdn_cash_idr: number;
          buying_power_idr: number;
          updated_at: string;
        }
      | undefined;

    if (existing) {
      return {
        accountId: existing.account_id,
        rdnCashIdr: existing.rdn_cash_idr,
        buyingPowerIdr: existing.buying_power_idr,
        updatedAt: existing.updated_at,
      };
    }

    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO dry_run_wallets (account_id, rdn_cash_idr, buying_power_idr, updated_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run(accountId, DEFAULT_DRY_RUN_CASH_IDR, DEFAULT_DRY_RUN_CASH_IDR, now);

    return {
      accountId,
      rdnCashIdr: DEFAULT_DRY_RUN_CASH_IDR,
      buyingPowerIdr: DEFAULT_DRY_RUN_CASH_IDR,
      updatedAt: now,
    };
  }

  getWallet(accountId: string): DryRunWalletRow {
    return this.ensureWallet(accountId);
  }

  setWalletCash(
    accountId: string,
    cashIdr: number,
    buyFeeBps = 15,
  ): DryRunWalletRow {
    const safeCash = Math.max(0, Math.round(cashIdr));
    this.ensureWallet(accountId);

    const openBuys = this.db
      .prepare(
        `SELECT price, lots, filled_lots
         FROM dry_run_orders
         WHERE account_id = ? AND side = 'BUY' AND status IN ('OPEN', 'PARTIAL')`,
      )
      .all(accountId) as Array<{ price: number; lots: number; filled_lots: number }>;

    let reserved = 0;
    for (const o of openBuys) {
      const rem = Math.max(0, o.lots - o.filled_lots);
      reserved += calculateOrderValue(o.price, rem, buyFeeBps, 'BUY').netIdr;
    }

    const buyingPower = Math.max(0, safeCash - reserved);
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE dry_run_wallets
         SET rdn_cash_idr = ?, buying_power_idr = ?, updated_at = ?
         WHERE account_id = ?`,
      )
      .run(safeCash, buyingPower, now, accountId);

    return this.getWallet(accountId);
  }

  syncLiveCash(
    accountId: string,
    rdnCashIdr: number,
    buyingPowerIdr: number,
  ): DryRunWalletRow {
    this.ensureWallet(accountId);
    const safeRdn = Math.max(0, Math.round(rdnCashIdr));
    const safeBp = Math.max(0, Math.round(buyingPowerIdr));
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE dry_run_wallets
         SET rdn_cash_idr = ?, buying_power_idr = ?, updated_at = ?
         WHERE account_id = ?`,
      )
      .run(safeRdn, safeBp, now, accountId);

    return this.getWallet(accountId);
  }

  listPositions(accountId?: string): DryRunPositionRow[] {
    const rows = (
      accountId
        ? this.db
            .prepare(
              `SELECT account_id, symbol, total_lots, available_lots, avg_price, updated_at
               FROM dry_run_positions WHERE account_id = ? ORDER BY symbol ASC`,
            )
            .all(accountId)
        : this.db
            .prepare(
              `SELECT account_id, symbol, total_lots, available_lots, avg_price, updated_at
               FROM dry_run_positions ORDER BY symbol ASC, account_id ASC`,
            )
            .all()
    ) as Array<{
      account_id: string;
      symbol: string;
      total_lots: number;
      available_lots: number;
      avg_price: number;
      updated_at: string;
    }>;

    return rows.map((r) => ({
      accountId: r.account_id,
      symbol: r.symbol,
      totalLots: r.total_lots,
      availableLots: r.available_lots,
      avgPrice: r.avg_price,
      updatedAt: r.updated_at,
    }));
  }

  getPosition(accountId: string, symbol: string): DryRunPositionRow | null {
    const row = this.db
      .prepare(
        `SELECT account_id, symbol, total_lots, available_lots, avg_price, updated_at
         FROM dry_run_positions WHERE account_id = ? AND symbol = ?`,
      )
      .get(accountId, symbol) as
      | {
          account_id: string;
          symbol: string;
          total_lots: number;
          available_lots: number;
          avg_price: number;
          updated_at: string;
        }
      | undefined;

    if (!row) return null;
    return {
      accountId: row.account_id,
      symbol: row.symbol,
      totalLots: row.total_lots,
      availableLots: row.available_lots,
      avgPrice: row.avg_price,
      updatedAt: row.updated_at,
    };
  }

  listOpenOrders(accountId?: string): DryRunOrderRow[] {
    const rows = (
      accountId
        ? this.db
            .prepare(
              `SELECT id, account_id, symbol, side, price, lots, filled_lots, status, created_at, updated_at
               FROM dry_run_orders
               WHERE account_id = ? AND status IN ('OPEN', 'PARTIAL')
               ORDER BY created_at DESC`,
            )
            .all(accountId)
        : this.db
            .prepare(
              `SELECT id, account_id, symbol, side, price, lots, filled_lots, status, created_at, updated_at
               FROM dry_run_orders
               WHERE status IN ('OPEN', 'PARTIAL')
               ORDER BY created_at DESC`,
            )
            .all()
    ) as Array<{
      id: string;
      account_id: string;
      symbol: string;
      side: 'BUY' | 'SELL';
      price: number;
      lots: number;
      filled_lots: number;
      status: BrokerOrderStatus;
      created_at: string;
      updated_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      accountId: r.account_id,
      symbol: r.symbol,
      side: r.side,
      price: r.price,
      lots: r.lots,
      filledLots: r.filled_lots,
      status: r.status,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  }

  applyMatchedBuy(
    accountId: string,
    symbol: string,
    price: number,
    lots: number,
    buyFeeBps: number,
  ): { orderId: string } {
    this.ensureWallet(accountId);
    const { netIdr } = calculateOrderValue(price, lots, buyFeeBps, 'BUY');
    const now = new Date().toISOString();
    const orderId = `dry-${crypto.randomUUID().slice(0, 8)}`;

    this.db.exec('BEGIN');
    try {
      const wallet = this.db
        .prepare(
          `SELECT rdn_cash_idr, buying_power_idr FROM dry_run_wallets WHERE account_id = ?`,
        )
        .get(accountId) as { rdn_cash_idr: number; buying_power_idr: number };

      if (wallet.buying_power_idr < netIdr) {
        throw new Error(
          `Dry-run insufficient buying power: need Rp ${netIdr}, have Rp ${wallet.buying_power_idr}`,
        );
      }

      this.db
        .prepare(
          `UPDATE dry_run_wallets
           SET rdn_cash_idr = rdn_cash_idr - ?, buying_power_idr = buying_power_idr - ?, updated_at = ?
           WHERE account_id = ?`,
        )
        .run(netIdr, netIdr, now, accountId);

      const pos = this.db
        .prepare(
          `SELECT total_lots, available_lots, avg_price FROM dry_run_positions WHERE account_id = ? AND symbol = ?`,
        )
        .get(accountId, symbol) as
        | { total_lots: number; available_lots: number; avg_price: number }
        | undefined;

      if (pos) {
        const nextTotal = pos.total_lots + lots;
        const nextAvg =
          (pos.total_lots * pos.avg_price + lots * price) / nextTotal;
        this.db
          .prepare(
            `UPDATE dry_run_positions
             SET total_lots = ?, available_lots = available_lots + ?, avg_price = ?, updated_at = ?
             WHERE account_id = ? AND symbol = ?`,
          )
          .run(nextTotal, lots, nextAvg, now, accountId, symbol);
      } else {
        this.db
          .prepare(
            `INSERT INTO dry_run_positions (account_id, symbol, total_lots, available_lots, avg_price, updated_at)
             VALUES (?, ?, ?, ?, ?, ?)`,
          )
          .run(accountId, symbol, lots, lots, price, now);
      }

      this.db
        .prepare(
          `INSERT INTO dry_run_orders (id, account_id, symbol, side, price, lots, filled_lots, status, created_at, updated_at)
           VALUES (?, ?, ?, 'BUY', ?, ?, ?, 'MATCHED', ?, ?)`,
        )
        .run(orderId, accountId, symbol, price, lots, lots, now, now);

      this.db.exec('COMMIT');
      return { orderId };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  applyMatchedSell(
    accountId: string,
    symbol: string,
    price: number,
    lots: number,
    sellFeeBps: number,
  ): { orderId: string } {
    this.ensureWallet(accountId);
    const { netIdr } = calculateOrderValue(price, lots, sellFeeBps, 'SELL');
    const now = new Date().toISOString();
    const orderId = `dry-${crypto.randomUUID().slice(0, 8)}`;

    this.db.exec('BEGIN');
    try {
      const pos = this.db
        .prepare(
          `SELECT total_lots, available_lots FROM dry_run_positions WHERE account_id = ? AND symbol = ?`,
        )
        .get(accountId, symbol) as
        | { total_lots: number; available_lots: number }
        | undefined;

      if (!pos || pos.available_lots < lots) {
        throw new Error(
          `Dry-run insufficient available ${symbol} lots: need ${lots}, have ${pos?.available_lots ?? 0}`,
        );
      }

      const nextTotal = pos.total_lots - lots;
      if (nextTotal <= 0) {
        this.db
          .prepare(
            `DELETE FROM dry_run_positions WHERE account_id = ? AND symbol = ?`,
          )
          .run(accountId, symbol);
      } else {
        this.db
          .prepare(
            `UPDATE dry_run_positions
             SET total_lots = ?, available_lots = available_lots - ?, updated_at = ?
             WHERE account_id = ? AND symbol = ?`,
          )
          .run(nextTotal, lots, now, accountId, symbol);
      }

      this.db
        .prepare(
          `UPDATE dry_run_wallets
           SET rdn_cash_idr = rdn_cash_idr + ?, buying_power_idr = buying_power_idr + ?, updated_at = ?
           WHERE account_id = ?`,
        )
        .run(netIdr, netIdr, now, accountId);

      this.db
        .prepare(
          `INSERT INTO dry_run_orders (id, account_id, symbol, side, price, lots, filled_lots, status, created_at, updated_at)
           VALUES (?, ?, ?, 'SELL', ?, ?, ?, 'MATCHED', ?, ?)`,
        )
        .run(orderId, accountId, symbol, price, lots, lots, now, now);

      this.db.exec('COMMIT');
      return { orderId };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  placeOpenOrder(
    accountId: string,
    symbol: string,
    side: 'BUY' | 'SELL',
    price: number,
    lots: number,
    buyFeeBps: number,
  ): { orderId: string } {
    this.ensureWallet(accountId);
    const now = new Date().toISOString();
    const orderId = `dry-${crypto.randomUUID().slice(0, 8)}`;

    this.db.exec('BEGIN');
    try {
      if (side === 'BUY') {
        const { netIdr } = calculateOrderValue(price, lots, buyFeeBps, 'BUY');
        const wallet = this.db
          .prepare(
            `SELECT buying_power_idr FROM dry_run_wallets WHERE account_id = ?`,
          )
          .get(accountId) as { buying_power_idr: number };
        if (wallet.buying_power_idr < netIdr) {
          throw new Error(
            `Dry-run insufficient buying power: need Rp ${netIdr}, have Rp ${wallet.buying_power_idr}`,
          );
        }
        this.db
          .prepare(
            `UPDATE dry_run_wallets
             SET buying_power_idr = buying_power_idr - ?, updated_at = ?
             WHERE account_id = ?`,
          )
          .run(netIdr, now, accountId);
      } else {
        const pos = this.db
          .prepare(
            `SELECT available_lots FROM dry_run_positions WHERE account_id = ? AND symbol = ?`,
          )
          .get(accountId, symbol) as { available_lots: number } | undefined;
        if (!pos || pos.available_lots < lots) {
          throw new Error(
            `Dry-run insufficient available ${symbol} lots: need ${lots}, have ${pos?.available_lots ?? 0}`,
          );
        }
        this.db
          .prepare(
            `UPDATE dry_run_positions
             SET available_lots = available_lots - ?, updated_at = ?
             WHERE account_id = ? AND symbol = ?`,
          )
          .run(lots, now, accountId, symbol);
      }

      this.db
        .prepare(
          `INSERT INTO dry_run_orders (id, account_id, symbol, side, price, lots, filled_lots, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 0, 'OPEN', ?, ?)`,
        )
        .run(orderId, accountId, symbol, side, price, lots, now, now);

      this.db.exec('COMMIT');
      return { orderId };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  amendOpenOrder(
    accountId: string,
    orderId: string,
    newPrice: number,
    newLots: number,
    buyFeeBps: number,
  ): DryRunOrderRow {
    const now = new Date().toISOString();

    this.db.exec('BEGIN');
    try {
      const order = this.db
        .prepare(
          `SELECT id, account_id, symbol, side, price, lots, filled_lots, status
           FROM dry_run_orders WHERE id = ?`,
        )
        .get(orderId) as
        | {
            id: string;
            account_id: string;
            symbol: string;
            side: 'BUY' | 'SELL';
            price: number;
            lots: number;
            filled_lots: number;
            status: BrokerOrderStatus;
          }
        | undefined;

      if (!order || order.account_id !== accountId) {
        throw new Error(`Open order ${orderId} not found for account`);
      }
      if (order.status !== 'OPEN') {
        throw new Error(`Only OPEN orders can be amended (status: ${order.status})`);
      }

      if (order.side === 'BUY') {
        const oldReserved = calculateOrderValue(
          order.price,
          order.lots,
          buyFeeBps,
          'BUY',
        ).netIdr;
        const newReserved = calculateOrderValue(
          newPrice,
          newLots,
          buyFeeBps,
          'BUY',
        ).netIdr;
        const delta = newReserved - oldReserved;

        const wallet = this.db
          .prepare(
            `SELECT buying_power_idr FROM dry_run_wallets WHERE account_id = ?`,
          )
          .get(accountId) as { buying_power_idr: number };
        if (wallet.buying_power_idr < delta) {
          throw new Error('Insufficient buying power to amend BUY order');
        }
        this.db
          .prepare(
            `UPDATE dry_run_wallets
             SET buying_power_idr = buying_power_idr - ?, updated_at = ?
             WHERE account_id = ?`,
          )
          .run(delta, now, accountId);
      } else {
        const deltaLots = newLots - order.lots;
        const pos = this.db
          .prepare(
            `SELECT available_lots FROM dry_run_positions WHERE account_id = ? AND symbol = ?`,
          )
          .get(accountId, order.symbol) as { available_lots: number } | undefined;
        const avail = pos?.available_lots ?? 0;
        if (avail < deltaLots) {
          throw new Error('Insufficient available lots to amend SELL order');
        }
        this.db
          .prepare(
            `UPDATE dry_run_positions
             SET available_lots = available_lots - ?, updated_at = ?
             WHERE account_id = ? AND symbol = ?`,
          )
          .run(deltaLots, now, accountId, order.symbol);
      }

      this.db
        .prepare(
          `UPDATE dry_run_orders SET price = ?, lots = ?, updated_at = ? WHERE id = ?`,
        )
        .run(newPrice, newLots, now, orderId);

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    const updated = this.listOpenOrders(accountId).find((o) => o.id === orderId);
    if (!updated) throw new Error(`Failed to reload amended order ${orderId}`);
    return updated;
  }

  cancelOpenOrder(
    accountId: string,
    orderId: string,
    buyFeeBps: number,
  ): void {
    const now = new Date().toISOString();

    this.db.exec('BEGIN');
    try {
      const order = this.db
        .prepare(
          `SELECT id, account_id, symbol, side, price, lots, filled_lots, status
           FROM dry_run_orders WHERE id = ?`,
        )
        .get(orderId) as
        | {
            id: string;
            account_id: string;
            symbol: string;
            side: 'BUY' | 'SELL';
            price: number;
            lots: number;
            filled_lots: number;
            status: BrokerOrderStatus;
          }
        | undefined;

      if (!order || order.account_id !== accountId) {
        throw new Error(`Open order ${orderId} not found for account`);
      }
      if (order.status !== 'OPEN' && order.status !== 'PARTIAL') {
        throw new Error(`Order ${orderId} cannot be cancelled (${order.status})`);
      }

      const remainingLots = Math.max(0, order.lots - order.filled_lots);
      if (order.side === 'BUY') {
        const releaseIdr = calculateOrderValue(
          order.price,
          remainingLots,
          buyFeeBps,
          'BUY',
        ).netIdr;
        this.db
          .prepare(
            `UPDATE dry_run_wallets
             SET buying_power_idr = buying_power_idr + ?, updated_at = ?
             WHERE account_id = ?`,
          )
          .run(releaseIdr, now, accountId);
      } else {
        this.db
          .prepare(
            `UPDATE dry_run_positions
             SET available_lots = available_lots + ?, updated_at = ?
             WHERE account_id = ? AND symbol = ?`,
          )
          .run(remainingLots, now, accountId, order.symbol);
      }

      this.db
        .prepare(
          `UPDATE dry_run_orders SET status = 'CANCELLED', updated_at = ? WHERE id = ?`,
        )
        .run(now, orderId);

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  createAutoOrder(
    accountId: string,
    params: {
      symbol: string;
      side: 'BUY' | 'SELL';
      triggerCondition: 'GTE' | 'LTE';
      triggerPrice: number;
      orderPrice: number;
      lots: number;
    },
  ): DryRunAutoOrderRow {
    this.ensureWallet(accountId);
    const now = new Date().toISOString();
    const id = `dry-ao-${crypto.randomUUID().slice(0, 8)}`;
    this.db
      .prepare(
        `INSERT INTO dry_run_auto_orders (
          id, account_id, symbol, side, trigger_condition, trigger_price, order_price, lots, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)`,
      )
      .run(
        id,
        accountId,
        params.symbol,
        params.side,
        params.triggerCondition,
        params.triggerPrice,
        params.orderPrice,
        params.lots,
        now,
        now,
      );

    return {
      id,
      accountId,
      symbol: params.symbol,
      side: params.side,
      triggerCondition: params.triggerCondition,
      triggerPrice: params.triggerPrice,
      orderPrice: params.orderPrice,
      lots: params.lots,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
    };
  }

  listActiveAutoOrders(accountId?: string): DryRunAutoOrderRow[] {
    const rows = (
      accountId
        ? this.db
            .prepare(
              `SELECT id, account_id, symbol, side, trigger_condition, trigger_price, order_price, lots, status, created_at, updated_at
               FROM dry_run_auto_orders
               WHERE account_id = ? AND status = 'ACTIVE'
               ORDER BY created_at DESC`,
            )
            .all(accountId)
        : this.db
            .prepare(
              `SELECT id, account_id, symbol, side, trigger_condition, trigger_price, order_price, lots, status, created_at, updated_at
               FROM dry_run_auto_orders
               WHERE status = 'ACTIVE'
               ORDER BY created_at DESC`,
            )
            .all()
    ) as Array<{
      id: string;
      account_id: string;
      symbol: string;
      side: 'BUY' | 'SELL';
      trigger_condition: 'GTE' | 'LTE';
      trigger_price: number;
      order_price: number;
      lots: number;
      status: 'ACTIVE' | 'TRIGGERED' | 'CANCELLED' | 'EXPIRED';
      created_at: string;
      updated_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      accountId: r.account_id,
      symbol: r.symbol,
      side: r.side,
      triggerCondition: r.trigger_condition,
      triggerPrice: r.trigger_price,
      orderPrice: r.order_price,
      lots: r.lots,
      status: r.status,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  }

  markAutoOrderTriggered(id: string): void {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE dry_run_auto_orders SET status = 'TRIGGERED', updated_at = ? WHERE id = ?`,
      )
      .run(now, id);
  }

  cancelAutoOrder(accountId: string, id: string): void {
    const now = new Date().toISOString();
    const res = this.db
      .prepare(
        `UPDATE dry_run_auto_orders
         SET status = 'CANCELLED', updated_at = ?
         WHERE id = ? AND account_id = ? AND status = 'ACTIVE'`,
      )
      .run(now, id, accountId);
    if (Number(res.changes) === 0) {
      throw new Error(`Active dry-run auto-order ${id} not found.`);
    }
  }

  resetAll(defaultCashIdr = DEFAULT_DRY_RUN_CASH_IDR): void {
    const now = new Date().toISOString();
    const safeCash = Math.max(0, Math.round(defaultCashIdr));

    this.db.exec('BEGIN');
    try {
      this.db.exec(`
        DELETE FROM dry_run_auto_orders;
        DELETE FROM dry_run_orders;
        DELETE FROM dry_run_positions;
        DELETE FROM dry_run_wallets;
      `);

      const accountRows = this.db
        .prepare(`SELECT id FROM accounts`)
        .all() as Array<{ id: string }>;
      const insertWallet = this.db.prepare(
        `INSERT INTO dry_run_wallets (account_id, rdn_cash_idr, buying_power_idr, updated_at)
         VALUES (?, ?, ?, ?)`,
      );
      for (const row of accountRows) {
        insertWallet.run(row.id, safeCash, safeCash, now);
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }
}
