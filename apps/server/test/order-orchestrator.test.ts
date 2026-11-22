import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp, type AppRuntime } from '../src/app.js';

describe('OrderOrchestrator Multi-Account Dry-Run Execution', () => {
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
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sbc-orch-test-'));
    tempDirs.push(dir);
    const rt = await buildApp({
      dataDir: dir,
      sessionSecret: 'a'.repeat(64),
      isProduction: false,
      autoStartLoops: false,
    });
    runtimes.push(rt);

    const acc1 = rt.accountsRepo.create({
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
    const acc2 = rt.accountsRepo.create({
      label: 'Follower 2',
      isMaster: false,
      isMarketFeed: false,
      blockHeavyMedia: false,
      defaultMultiplier: 0.5,
      maxOrderIdr: 50_000_000,
      dailyOrderLimit: 50,
      buyFeeBps: 15,
      sellFeeBps: 25,
      notes: '',
      groupIds: [],
    });
    const acc3 = rt.accountsRepo.create({
      label: 'Follower 3 (Capped)',
      isMaster: false,
      isMarketFeed: false,
      blockHeavyMedia: false,
      defaultMultiplier: 1,
      maxOrderIdr: 2_000_000,
      dailyOrderLimit: 50,
      buyFeeBps: 15,
      sellFeeBps: 25,
      notes: '',
      groupIds: [],
    });

    rt.dryRunRepo.setWalletCash(acc1.id, 40_000_000);
    rt.dryRunRepo.setWalletCash(acc2.id, 20_000_000);
    rt.dryRunRepo.setWalletCash(acc3.id, 10_000_000);
    rt.dryRunAdapter.setSimulatedPrice('BBCA', 9650);

    return { rt, acc1, acc2, acc3 };
  }

  it('previews and executes matched BUY fan-out, updates wallets/positions, and rejects previewToken replay', async () => {
    const { rt, acc1, acc2, acc3 } = await setupEnv();

    // Offer is 9675+, so buying at 9675 matches immediately in Dry-Run
    const preview = await rt.orchestrator.previewOrder({
      symbol: 'BBCA',
      side: 'BUY',
      price: 9675,
      isFca: false,
      targetAccountIds: [acc1.id, acc2.id, acc3.id],
      sizingMode: { kind: 'ACCOUNT_MULTIPLIER', baseLots: 10 },
      notes: 'Test fanout',
    });

    // Acc1: 10 lots = Rp 9,675,000 (eligible)
    // Acc2: 5 lots = Rp 4,837,500 (eligible)
    // Acc3: 10 lots = Rp 9,675,000 > maxOrderIdr 2,000,000 -> EXCEEDS_MAX_ORDER_CAP
    expect(preview.totalEligibleAccounts).toBe(2);
    expect(preview.totalLots).toBe(15);
    expect(preview.canExecute).toBe(true);

    const leg3 = preview.legs.find((l) => l.accountId === acc3.id);
    expect(leg3?.eligible).toBe(false);
    expect(leg3?.skipReason).toBe('EXCEEDS_MAX_ORDER_CAP');

    const batch = await rt.orchestrator.executePreview(
      preview.previewToken,
      'idem-buy-1',
    );
    expect(batch.legs.find((l) => l.accountId === acc1.id)?.status).toBe('MATCHED');
    expect(batch.legs.find((l) => l.accountId === acc2.id)?.status).toBe('MATCHED');
    expect(batch.legs.find((l) => l.accountId === acc3.id)?.status).toBe('SKIPPED');

    // Replay of same previewToken with new idempotencyKey must fail
    await expect(
      rt.orchestrator.executePreview(preview.previewToken, 'idem-buy-2'),
    ).rejects.toThrow();

    const snap = rt.portfolioSync.getSnapshot();
    const pos1 = snap.holdings.find((h) => h.accountId === acc1.id && h.symbol === 'BBCA');
    const pos2 = snap.holdings.find((h) => h.accountId === acc2.id && h.symbol === 'BBCA');
    expect(pos1?.totalLots).toBe(10);
    expect(pos2?.totalLots).toBe(5);
    expect(snap.consolidated[0]?.totalLots).toBe(15);

    const bal1 = snap.balances.find((b) => b.accountId === acc1.id);
    // 40,000,000 - (9,675,000 + round(9,675,000 * 0.0015 = 14,513)) = 30,310,487
    expect(bal1?.rdnCashIdr).toBe(30_310_487);
  });

  it('queues below-market BUY as OPEN, amends, cancels, and restores buying power', async () => {
    const { rt, acc1 } = await setupEnv();

    // BBCA last is 9650; limit buy at 9500 stays OPEN and reserves buying power
    const preview = await rt.orchestrator.previewOrder({
      symbol: 'BBCA',
      side: 'BUY',
      price: 9500,
      isFca: false,
      targetAccountIds: [acc1.id],
      sizingMode: { kind: 'FIXED_LOTS', lots: 10 },
      notes: '',
    });

    const batch = await rt.orchestrator.executePreview(preview.previewToken);
    const leg = batch.legs[0]!;
    expect(leg.status).toBe('OPEN');
    expect(leg.brokerOrderId).toBeTruthy();

    let bal = rt.portfolioSync
      .getSnapshot()
      .balances.find((b) => b.accountId === acc1.id)!;
    expect(bal.rdnCashIdr).toBe(40_000_000);
    expect(bal.buyingPowerIdr).toBeLessThan(40_000_000);

    // Amend to 5 lots at 9450
    await rt.orchestrator.amendOrder(acc1.id, leg.brokerOrderId!, 9450, 5);
    const open = rt.portfolioSync.getSnapshot().openOrders;
    expect(open).toHaveLength(1);
    expect(open[0]?.price).toBe(9450);
    expect(open[0]?.lots).toBe(5);

    // Cancel restores full buying power
    await rt.orchestrator.cancelOrder(acc1.id, leg.brokerOrderId!, 'BBCA');
    expect(rt.portfolioSync.getSnapshot().openOrders).toHaveLength(0);
    bal = rt.portfolioSync
      .getSnapshot()
      .balances.find((b) => b.accountId === acc1.id)!;
    expect(bal.buyingPowerIdr).toBe(40_000_000);
  });

  it('executes Panic Sell All across accounts holding a ticker', async () => {
    const { rt, acc1, acc2 } = await setupEnv();

    // Seed positions via matched buy
    const buyPreview = await rt.orchestrator.previewOrder({
      symbol: 'BBCA',
      side: 'BUY',
      price: 9675,
      isFca: false,
      targetAccountIds: [acc1.id, acc2.id],
      sizingMode: { kind: 'FIXED_LOTS', lots: 4 },
      notes: '',
    });
    await rt.orchestrator.executePreview(buyPreview.previewToken);

    const panicPreview = await rt.orchestrator.buildPanicSellPreview('BBCA');
    expect(panicPreview.side).toBe('SELL');
    expect(panicPreview.totalEligibleAccounts).toBe(2);
    expect(panicPreview.totalLots).toBe(8);
    expect(panicPreview.price).toBeLessThanOrEqual(9650);

    const sellBatch = await rt.orchestrator.executePreview(panicPreview.previewToken);
    expect(sellBatch.legs.every((l) => l.status === 'MATCHED')).toBe(true);
    expect(rt.portfolioSync.getSnapshot().holdings).toHaveLength(0);
  });
});
