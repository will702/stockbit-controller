import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp, type AppRuntime } from '../src/app.js';

describe('CopyTradeEngine (Master-to-Follower Mirror & CSV Journal)', () => {
  const tempDirs: string[] = [];
  const runtimes: AppRuntime[] = [];

  afterEach(async () => {
    while (runtimes.length > 0) {
      const rt = runtimes.pop();
      if (rt) await rt.shutdown();
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  async function setupEnv() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sbc-ct-test-'));
    tempDirs.push(dir);

    const rt = await buildApp({
      dataDir: dir,
      sessionSecret: 'a'.repeat(64),
      isProduction: false,
      autoStartLoops: false,
    });
    runtimes.push(rt);

    const master = rt.accountsRepo.create({
      label: 'Master',
      isMaster: true,
      isMarketFeed: true,
      blockHeavyMedia: false,
      defaultMultiplier: 1,
      maxOrderIdr: 100_000_000,
      dailyOrderLimit: 50,
      buyFeeBps: 15,
      sellFeeBps: 25,
      notes: '',
      groupIds: [],
    });
    const followerA = rt.accountsRepo.create({
      label: 'Follower A',
      isMaster: false,
      isMarketFeed: false,
      blockHeavyMedia: false,
      defaultMultiplier: 1,
      maxOrderIdr: 100_000_000,
      dailyOrderLimit: 50,
      buyFeeBps: 15,
      sellFeeBps: 25,
      notes: '',
      groupIds: [],
    });
    const followerB = rt.accountsRepo.create({
      label: 'Follower B',
      isMaster: false,
      isMarketFeed: false,
      blockHeavyMedia: false,
      defaultMultiplier: 1,
      maxOrderIdr: 100_000_000,
      dailyOrderLimit: 50,
      buyFeeBps: 15,
      sellFeeBps: 25,
      notes: '',
      groupIds: [],
    });

    rt.dryRunRepo.setWalletCash(master.id, 100_000_000);
    rt.dryRunRepo.setWalletCash(followerA.id, 50_000_000); // Half of Master RDN
    rt.dryRunRepo.setWalletCash(followerB.id, 50_000_000);
    rt.dryRunAdapter.setSimulatedPrice('BBCA', 9650);

    return { rt, master, followerA, followerB };
  }

  it('auto-mirrors proportional RDN and multiplier sizing on Master BUY', async () => {
    const { rt, master, followerA, followerB } = await setupEnv();

    rt.copyTradeRepo.upsertRule({
      masterAccountId: master.id,
      followerAccountId: followerA.id,
      enabled: true,
      mode: 'AUTO_MIRROR',
      sizingStrategy: 'PROPORTIONAL_RDN_RATIO',
      ratio: 1,
      mirrorBuys: true,
      mirrorSells: true,
      mirrorCancels: true,
      mirrorAutoOrders: false,
      symbolAllowlist: [],
      symbolBlocklist: [],
    });

    rt.copyTradeRepo.upsertRule({
      masterAccountId: master.id,
      followerAccountId: followerB.id,
      enabled: true,
      mode: 'AUTO_MIRROR',
      sizingStrategy: 'MULTIPLIER',
      ratio: 0.3,
      mirrorBuys: true,
      mirrorSells: true,
      mirrorCancels: true,
      mirrorAutoOrders: false,
      symbolAllowlist: [],
      symbolBlocklist: [],
    });

    const res = await rt.copyTradeEngine.simulateMasterEvent({
      eventType: 'BUY',
      symbol: 'BBCA',
      side: 'BUY',
      price: 9675,
      lots: 10,
      executeOnMasterFirst: false,
    });

    expect(res.proposal).toBeNull();
    expect(res.autoExecuted).not.toBeNull();

    const posA = rt.dryRunRepo.getPosition(followerA.id, 'BBCA');
    const posB = rt.dryRunRepo.getPosition(followerB.id, 'BBCA');
    // FollowerA has 50M vs Master 100M -> 10 * 0.5 = 5 lots
    expect(posA?.totalLots).toBe(5);
    // FollowerB has 0.3x multiplier -> 10 * 0.3 = 3 lots
    expect(posB?.totalLots).toBe(3);
  });

  it('handles Confirm-Queue approval once and expires stale proposals', async () => {
    const { rt, master, followerA } = await setupEnv();

    rt.copyTradeRepo.upsertRule({
      masterAccountId: master.id,
      followerAccountId: followerA.id,
      enabled: true,
      mode: 'CONFIRM_QUEUE',
      sizingStrategy: 'SAME_LOTS',
      ratio: 1,
      mirrorBuys: true,
      mirrorSells: true,
      mirrorCancels: true,
      mirrorAutoOrders: false,
      symbolAllowlist: [],
      symbolBlocklist: [],
    });

    const { proposal } = await rt.copyTradeEngine.handleMasterOrderEvent({
      id: 'mev-1',
      masterAccountId: master.id,
      masterAccountLabel: master.label,
      eventType: 'BUY',
      symbol: 'BBCA',
      side: 'BUY',
      price: 9675,
      lots: 4,
      masterOrderId: 'm-ord-1',
      isControllerOrigin: false,
      source: 'CHROME_CDP',
      timestamp: new Date().toISOString(),
    });

    expect(proposal?.status).toBe('PENDING');
    expect(proposal?.legs[0]?.lots).toBe(4);
    expect(rt.dryRunRepo.getPosition(followerA.id, 'BBCA')).toBeNull();

    const approved = await rt.copyTradeEngine.approveProposal(proposal!.id);
    expect(approved.proposal.status).toBe('APPROVED');
    expect(rt.dryRunRepo.getPosition(followerA.id, 'BBCA')?.totalLots).toBe(4);

    // Re-approving must fail
    await expect(
      rt.copyTradeEngine.approveProposal(proposal!.id),
    ).rejects.toThrow();

    // Test short TTL expiration
    const { proposal: shortProp } =
      await rt.copyTradeEngine.handleMasterOrderEvent(
        {
          id: 'mev-2',
          masterAccountId: master.id,
          masterAccountLabel: master.label,
          eventType: 'BUY',
          symbol: 'BBCA',
          side: 'BUY',
          price: 9675,
          lots: 2,
          masterOrderId: 'm-ord-2',
          isControllerOrigin: false,
          source: 'CHROME_CDP',
          timestamp: new Date().toISOString(),
        },
        { proposalTtlMs: 30 },
      );

    await new Promise((r) => setTimeout(r, 60));
    await expect(
      rt.copyTradeEngine.approveProposal(shortProp!.id),
    ).rejects.toThrow();
  });

  it('prevents echo loops for controller-originated Master events', async () => {
    const { rt, master, followerA } = await setupEnv();

    rt.copyTradeRepo.upsertRule({
      masterAccountId: master.id,
      followerAccountId: followerA.id,
      enabled: true,
      mode: 'AUTO_MIRROR',
      sizingStrategy: 'SAME_LOTS',
      ratio: 1,
      mirrorBuys: true,
      mirrorSells: true,
      mirrorCancels: true,
      mirrorAutoOrders: false,
      symbolAllowlist: [],
      symbolBlocklist: [],
    });

    const res = await rt.copyTradeEngine.handleMasterOrderEvent({
      id: 'mev-echo',
      masterAccountId: master.id,
      masterAccountLabel: master.label,
      eventType: 'BUY',
      symbol: 'BBCA',
      side: 'BUY',
      price: 9675,
      lots: 5,
      masterOrderId: 'ctrl-123',
      isControllerOrigin: true,
      source: 'CHROME_CDP',
      timestamp: new Date().toISOString(),
    });

    expect(res.autoExecuted).toBeNull();
    expect(res.proposal).toBeNull();
    expect(rt.dryRunRepo.getPosition(followerA.id, 'BBCA')).toBeNull();
  });

  it('filters allowlists/blocklists, mirrors CANCEL, respects Kill Switch, and exports CSV journal', async () => {
    const { rt, master, followerA, followerB } = await setupEnv();

    // Follower A allows ONLY BBCA
    rt.copyTradeRepo.upsertRule({
      masterAccountId: master.id,
      followerAccountId: followerA.id,
      enabled: true,
      mode: 'AUTO_MIRROR',
      sizingStrategy: 'SAME_LOTS',
      ratio: 1,
      mirrorBuys: true,
      mirrorSells: true,
      mirrorCancels: true,
      mirrorAutoOrders: false,
      symbolAllowlist: ['BBCA'],
      symbolBlocklist: [],
    });
    // Follower B blocks GOTO
    rt.copyTradeRepo.upsertRule({
      masterAccountId: master.id,
      followerAccountId: followerB.id,
      enabled: true,
      mode: 'AUTO_MIRROR',
      sizingStrategy: 'SAME_LOTS',
      ratio: 1,
      mirrorBuys: true,
      mirrorSells: true,
      mirrorCancels: true,
      mirrorAutoOrders: false,
      symbolAllowlist: [],
      symbolBlocklist: ['GOTO'],
    });

    // GOTO -> ignored by both A (not in allowlist) and B (in blocklist)
    const gotoRes = await rt.copyTradeEngine.simulateMasterEvent({
      eventType: 'BUY',
      symbol: 'GOTO',
      side: 'BUY',
      price: 68,
      lots: 10,
      executeOnMasterFirst: false,
    });
    expect(gotoRes.autoExecuted).toBeNull();

    // Place resting limit BUY on BBCA at 9400 -> Follower A mirrors as OPEN
    await rt.copyTradeEngine.simulateMasterEvent({
      eventType: 'BUY',
      symbol: 'BBCA',
      side: 'BUY',
      price: 9400,
      lots: 5,
      executeOnMasterFirst: false,
    });
    expect(rt.dryRunRepo.listOpenOrders(followerA.id)).toHaveLength(1);

    // Master CANCEL BBCA -> cancels open order on Follower A
    await rt.copyTradeEngine.simulateMasterEvent({
      eventType: 'CANCEL',
      symbol: 'BBCA',
      side: 'BUY',
      price: 9400,
      lots: 5,
      executeOnMasterFirst: false,
    });
    expect(rt.dryRunRepo.listOpenOrders(followerA.id)).toHaveLength(0);

    // Kill Switch blocks mirroring
    rt.riskGuard.setEmergencyHalt(true);
    const haltedRes = await rt.copyTradeEngine.simulateMasterEvent({
      eventType: 'BUY',
      symbol: 'BBCA',
      side: 'BUY',
      price: 9675,
      lots: 3,
      executeOnMasterFirst: false,
    });
    expect(haltedRes.autoExecuted).toBeNull();

    // CSV Trade Journal export route
    const csvRes = await rt.app.inject({
      method: 'GET',
      url: '/api/orders/export.csv',
      headers: {
        host: '127.0.0.1:4100',
        'x-sbc-token': 'a'.repeat(64),
      },
    });
    expect(csvRes.statusCode).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    const lines = csvRes.body.trim().split('\n');
    expect(lines[0]).toContain('timestamp_utc,batch_id,mode,account_label');
    expect(lines.length).toBeGreaterThanOrEqual(2);
    expect(csvRes.body).toContain('BBCA');
  });
});
