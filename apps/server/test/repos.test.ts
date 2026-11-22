import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../src/db/database.js';
import { AccountsRepo } from '../src/db/repos/accounts-repo.js';
import { GroupsRepo } from '../src/db/repos/groups-repo.js';
import { EndpointsRepo } from '../src/db/repos/endpoints-repo.js';

describe('SQLite WAL Repositories', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function setupDb() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sbc-repo-test-'));
    tempDirs.push(dir);
    const db = openDatabase(path.join(dir, 'controller.db'));
    const accountsRepo = new AccountsRepo(db, path.join(dir, 'profiles'));
    const groupsRepo = new GroupsRepo(db);
    const endpointsRepo = new EndpointsRepo(db);
    return { db, accountsRepo, groupsRepo, endpointsRepo };
  }

  it('enforces single-master and single-market-feed invariants & low-RAM follower default', () => {
    const { db, accountsRepo } = setupDb();
    try {
      const acc1 = accountsRepo.create({
        label: 'Account 1',
        isMaster: true,
        isMarketFeed: true,
        blockHeavyMedia: false,
        defaultMultiplier: 1,
        maxOrderIdr: 50_000_000,
        dailyOrderLimit: 50,
        buyFeeBps: 15,
        sellFeeBps: 25,
        notes: '',
        groupIds: [],
      });
      expect(acc1.isMaster).toBe(true);
      expect(acc1.lowMemoryMode).toBe(false); // Master defaults to full memory

      const acc2 = accountsRepo.create({
        label: 'Account 2',
        isMaster: false,
        isMarketFeed: false,
        blockHeavyMedia: true,
        defaultMultiplier: 0.5,
        maxOrderIdr: 25_000_000,
        dailyOrderLimit: 50,
        buyFeeBps: 15,
        sellFeeBps: 25,
        notes: '',
        groupIds: [],
      });
      expect(acc2.isMaster).toBe(false);
      expect(acc2.lowMemoryMode).toBe(true); // Follower defaults to low-RAM mode

      // Reassigning master clears previous master
      accountsRepo.update(acc2.id, { isMaster: true });
      expect(accountsRepo.getById(acc1.id)?.isMaster).toBe(false);
      expect(accountsRepo.getById(acc2.id)?.isMaster).toBe(true);
    } finally {
      db.close();
    }
  });

  it('manages account groups and cascades member cleanup on delete', () => {
    const { db, accountsRepo, groupsRepo } = setupDb();
    try {
      const acc = accountsRepo.create({
        label: 'Scalp 1',
        isMaster: false,
        isMarketFeed: false,
        blockHeavyMedia: false,
        defaultMultiplier: 1,
        maxOrderIdr: 10_000_000,
        dailyOrderLimit: 50,
        buyFeeBps: 15,
        sellFeeBps: 25,
        notes: '',
        groupIds: [],
      });

      const grp = groupsRepo.create({
        name: 'Scalping',
        color: '#10b981',
        accountIds: [acc.id],
      });

      expect(grp.accountIds).toEqual([acc.id]);
      expect(accountsRepo.getById(acc.id)?.groupIds).toEqual([grp.id]);

      accountsRepo.delete(acc.id);
      expect(groupsRepo.getById(grp.id)?.accountIds).toEqual([]);
    } finally {
      db.close();
    }
  });

  it('upserts and lists endpoint bindings', () => {
    const { db, endpointsRepo } = setupDb();
    try {
      const saved = endpointsRepo.upsert('exodus.orderbook', {
        host: 'exodus.stockbit.com',
        method: 'GET',
        urlTemplate: '/orderbook/{symbol}',
        requiredHeaders: ['authorization'],
        bodyTemplate: null,
        responsePathHints: { bid: 'data.bid' },
        sampleStatus: 200,
        verifiedAt: '2026-11-21T05:00:00.000Z',
        notes: 'Captured from Chrome',
      });

      expect(saved.action).toBe('exodus.orderbook');
      expect(endpointsRepo.list()).toHaveLength(1);
      expect(endpointsRepo.delete('exodus.orderbook')).toBe(true);
      expect(endpointsRepo.list()).toHaveLength(0);
    } finally {
      db.close();
    }
  });
});
