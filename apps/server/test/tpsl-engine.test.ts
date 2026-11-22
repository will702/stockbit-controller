import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp, type AppRuntime } from '../src/app.js';

describe('Hybrid TpSlEngine (Native Auto-Order + Local Watcher)', () => {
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

  async function setupEnv(existingDir?: string) {
    const dir =
      existingDir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'sbc-tpsl-test-'));
    if (!existingDir) tempDirs.push(dir);

    const rt = await buildApp({
      dataDir: dir,
      sessionSecret: 'a'.repeat(64),
      isProduction: false,
      autoStartLoops: false,
    });
    runtimes.push(rt);
    return { rt, dir };
  }

  async function seedAccountsAndBuy(rt: AppRuntime) {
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
      defaultMultiplier: 1,
      maxOrderIdr: 100_000_000,
      dailyOrderLimit: 50,
      buyFeeBps: 15,
      sellFeeBps: 25,
      notes: '',
      groupIds: [],
    });

    rt.dryRunAdapter.setSimulatedPrice('BBCA', 9650);
    const preview = await rt.orchestrator.previewOrder({
      symbol: 'BBCA',
      side: 'BUY',
      price: 9675,
      isFca: false,
      targetAccountIds: [acc1.id, acc2.id],
      sizingMode: { kind: 'FIXED_LOTS', lots: 10 },
      notes: '',
    });
    await rt.orchestrator.executePreview(preview.previewToken);
    return { acc1, acc2 };
  }

  async function emitTick(rt: AppRuntime, symbol: string, price: number) {
    rt.dryRunAdapter.setSimulatedPrice(symbol, price);
    const quote = await rt.dryRunAdapter.getQuote(symbol);
    await rt.tpslEngine.evaluateQuote(quote);
  }

  it('triggers fixed TP hit cleanly once and does not double-fire', async () => {
    const { rt } = await setupEnv();
    const { acc1 } = await seedAccountsAndBuy(rt);

    const { created } = await rt.tpslEngine.createBulkRules({
      symbol: 'BBCA',
      accountIds: [acc1.id],
      mode: 'LOCAL_WATCHER',
      priceInputMode: 'ABSOLUTE_PRICE',
      tpPrice: 9900,
      sellPercent: 100,
      orderSlippageTicks: 1,
      isFca: false,
    });
    expect(created).toHaveLength(1);

    // Below TP -> still ARMED
    await emitTick(rt, 'BBCA', 9850);
    expect(rt.tpslRepo.getById(created[0]!.id)?.status).toBe('ARMED');

    // Hit TP -> COMPLETED and sold 10 lots
    await emitTick(rt, 'BBCA', 9900);
    const done = rt.tpslRepo.getById(created[0]!.id)!;
    expect(done.status).toBe('COMPLETED');
    expect(done.triggeredReason).toBe('TAKE_PROFIT');
    expect(done.triggeredPrice).toBe(9900);
    expect(rt.dryRunRepo.getPosition(acc1.id, 'BBCA')).toBeNull();

    // Subsequent ticks do nothing
    await emitTick(rt, 'BBCA', 9950);
    expect(rt.ordersRepo.listRecentBatches(10)).toHaveLength(2); // 1 buy + 1 TP sell
  });

  it('triggers fixed SL hit with slippage ticks and supports partial TP tranches', async () => {
    const { rt } = await setupEnv();
    const { acc1, acc2 } = await seedAccountsAndBuy(rt);

    // Acc1: 50% partial TP at 9800
    const tpRes = await rt.tpslEngine.createBulkRules({
      symbol: 'BBCA',
      accountIds: [acc1.id],
      mode: 'LOCAL_WATCHER',
      priceInputMode: 'ABSOLUTE_PRICE',
      tpPrice: 9800,
      sellPercent: 50,
      orderSlippageTicks: 0,
      isFca: false,
    });
    // Acc2: 100% SL at 9500 with 2 slippage ticks (limit sell 9450)
    const slRes = await rt.tpslEngine.createBulkRules({
      symbol: 'BBCA',
      accountIds: [acc2.id],
      mode: 'LOCAL_WATCHER',
      priceInputMode: 'ABSOLUTE_PRICE',
      slPrice: 9500,
      sellPercent: 100,
      orderSlippageTicks: 2,
      isFca: false,
    });

    await emitTick(rt, 'BBCA', 9800);
    expect(rt.tpslRepo.getById(tpRes.created[0]!.id)?.status).toBe('COMPLETED');
    expect(rt.dryRunRepo.getPosition(acc1.id, 'BBCA')?.totalLots).toBe(5);

    await emitTick(rt, 'BBCA', 9500);
    const slDone = rt.tpslRepo.getById(slRes.created[0]!.id)!;
    expect(slDone.status).toBe('COMPLETED');
    expect(slDone.triggeredReason).toBe('STOP_LOSS');
    expect(rt.dryRunRepo.getPosition(acc2.id, 'BBCA')).toBeNull();
  });

  it('ratchets trailing stop high watermark and triggers on pullback', async () => {
    const { rt } = await setupEnv();
    const { acc1 } = await seedAccountsAndBuy(rt);

    const { created } = await rt.tpslEngine.createBulkRules({
      symbol: 'BBCA',
      accountIds: [acc1.id],
      mode: 'LOCAL_WATCHER',
      priceInputMode: 'ABSOLUTE_PRICE',
      trailingPercent: 2,
      sellPercent: 100,
      orderSlippageTicks: 1,
      isFca: false,
    });
    const ruleId = created[0]!.id;

    // Rally to 10,000 -> highWatermark ratchets to 10,000, effective trailing stop = 9,800
    await emitTick(rt, 'BBCA', 10_000);
    let rule = rt.tpslRepo.getById(ruleId)!;
    expect(rule.highWatermark).toBe(10_000);
    expect(rule.effectiveTrailingStopPrice).toBe(9800);
    expect(rule.status).toBe('ARMED');

    // Mild dip to 9,850 -> still armed, highWatermark stays 10,000
    await emitTick(rt, 'BBCA', 9850);
    rule = rt.tpslRepo.getById(ruleId)!;
    expect(rule.highWatermark).toBe(10_000);
    expect(rule.status).toBe('ARMED');

    // Pullback to 9,800 -> TRAILING_STOP triggers
    await emitTick(rt, 'BBCA', 9800);
    rule = rt.tpslRepo.getById(ruleId)!;
    expect(rule.status).toBe('COMPLETED');
    expect(rule.triggeredReason).toBe('TRAILING_STOP');
    expect(rt.dryRunRepo.getPosition(acc1.id, 'BBCA')).toBeNull();
  });

  it('moves SL to fee-adjusted breakeven and skips accounts not yet in profit', async () => {
    const { rt } = await setupEnv();
    const { acc1 } = await seedAccountsAndBuy(rt);

    // Bought at 9675; fee-adjusted breakeven = ceil(9675 * 1.0015 / 0.9975 = 9713.85) = 9725
    // At price 9700 (not above BE), must skip
    rt.dryRunAdapter.setSimulatedPrice('BBCA', 9700);
    const skippedRes = await rt.tpslEngine.moveSlToBreakeven({
      symbol: 'BBCA',
      accountIds: [acc1.id],
      isFca: false,
      extraTicks: 0,
    });
    expect(skippedRes.updated).toHaveLength(0);
    expect(skippedRes.skipped).toHaveLength(1);

    // At price 9900 (> BE 9725), sets SL to 9725
    rt.dryRunAdapter.setSimulatedPrice('BBCA', 9900);
    const okRes = await rt.tpslEngine.moveSlToBreakeven({
      symbol: 'BBCA',
      accountIds: [acc1.id],
      isFca: false,
      extraTicks: 0,
    });
    expect(okRes.updated).toHaveLength(1);
    expect(okRes.updated[0]?.slPrice).toBe(9725);
  });

  it('enforces HYBRID_FAILSAFE anti-double-sell guard (cancels native SL & checks holdings)', async () => {
    const { rt } = await setupEnv();
    const { acc1, acc2 } = await seedAccountsAndBuy(rt);

    const { created } = await rt.tpslEngine.createBulkRules({
      symbol: 'BBCA',
      accountIds: [acc1.id, acc2.id],
      mode: 'HYBRID_FAILSAFE',
      priceInputMode: 'ABSOLUTE_PRICE',
      tpPrice: 9900,
      slPrice: 9400,
      sellPercent: 100,
      orderSlippageTicks: 1,
      isFca: false,
    });
    expect(created).toHaveLength(2);
    expect(rt.dryRunRepo.listActiveAutoOrders()).toHaveLength(2);

    // Case B simulation on acc2: externally exit acc2's shares BEFORE TP hits
    rt.dryRunRepo.applyMatchedSell(acc2.id, 'BBCA', 9700, 10, acc2.sellFeeBps);

    // Now price hits TP 9900:
    // - acc1 cancels native SL first and sells 10 lots once
    // - acc2 cancels native SL and sees 0 available lots -> skips duplicate sell!
    await emitTick(rt, 'BBCA', 9900);

    expect(rt.dryRunRepo.listActiveAutoOrders()).toHaveLength(0);
    const r1 = rt.tpslRepo.getById(created.find((r) => r.accountId === acc1.id)!.id)!;
    const r2 = rt.tpslRepo.getById(created.find((r) => r.accountId === acc2.id)!.id)!;
    expect(r1.status).toBe('COMPLETED');
    expect(r1.triggeredReason).toBe('TAKE_PROFIT');
    expect(r2.status).toBe('COMPLETED');
    expect(r2.lastError).toContain('skipped duplicate sell');
  });

  it('pauses ARMED local rules on restart (PAUSED_AFTER_RESTART) and respects Kill Switch', async () => {
    const { rt, dir } = await setupEnv();
    const { acc1 } = await seedAccountsAndBuy(rt);

    const { created } = await rt.tpslEngine.createBulkRules({
      symbol: 'BBCA',
      accountIds: [acc1.id],
      mode: 'LOCAL_WATCHER',
      priceInputMode: 'ABSOLUTE_PRICE',
      tpPrice: 9900,
      sellPercent: 100,
      orderSlippageTicks: 1,
      isFca: false,
    });
    const ruleId = created[0]!.id;
    expect(rt.tpslRepo.getById(ruleId)?.status).toBe('ARMED');

    // Simulate server restart against the same .data directory
    await rt.shutdown();
    runtimes.pop();

    const { rt: rt2 } = await setupEnv(dir);
    expect(rt2.tpslRepo.getById(ruleId)?.status).toBe('PAUSED_AFTER_RESTART');

    // Price hits TP while PAUSED_AFTER_RESTART -> must NOT fire
    await emitTick(rt2, 'BBCA', 9950);
    expect(rt2.tpslRepo.getById(ruleId)?.status).toBe('PAUSED_AFTER_RESTART');
    expect(rt2.dryRunRepo.getPosition(acc1.id, 'BBCA')?.totalLots).toBe(10);

    // Engage Kill Switch -> resume must reject while halted; even if forced, ticks do not fire
    rt2.riskGuard.setEmergencyHalt(true);
    await expect(rt2.tpslEngine.resumeRule(ruleId)).rejects.toThrow();

    // Release Kill Switch and resume -> next tick fires cleanly
    rt2.riskGuard.setEmergencyHalt(false);
    await rt2.tpslEngine.resumeAllPausedAfterRestart();
    expect(rt2.tpslRepo.getById(ruleId)?.status).toBe('ARMED');

    await emitTick(rt2, 'BBCA', 9950);
    expect(rt2.tpslRepo.getById(ruleId)?.status).toBe('COMPLETED');
    expect(rt2.dryRunRepo.getPosition(acc1.id, 'BBCA')).toBeNull();
  });
});
