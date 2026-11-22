import {
  isValidIdxPrice,
  type AccountWithRuntime,
  type EndpointAction,
  type TradingMode,
} from '@stockbit-controller/shared';
import type { EndpointsRepo } from '../db/repos/endpoints-repo.js';
import type { SettingsRepo } from '../db/repos/settings-repo.js';

export const LIVE_UNLOCK_PHRASE = 'ENABLE LIVE TRADING';
const IDEMPOTENCY_TTL_MS = 5_000;

export interface LegValidationInput {
  account: AccountWithRuntime;
  price: number;
  lots: number;
  grossIdr: number;
  action: EndpointAction;
  dailyOrdersUsed: number;
  isFca: boolean;
  mode: TradingMode;
}

export class RiskGuard {
  private tradingMode: TradingMode = 'DRY_RUN';
  private emergencyHalt = false;
  private readonly idempotencyCache = new Map<
    string,
    { batchId: string; expiresAt: number }
  >();

  constructor(
    private readonly endpointsRepo: EndpointsRepo,
    private readonly settingsRepo: SettingsRepo,
  ) {
    // Always boot cleanly into DRY_RUN
    this.settingsRepo.set('tradingMode', 'DRY_RUN');
  }

  getTradingMode(): TradingMode {
    return this.tradingMode;
  }

  isEmergencyHalted(): boolean {
    return this.emergencyHalt;
  }

  isLiveExecutionUnlocked(): boolean {
    return (
      this.checkLiveEndpointReady('carina.place_buy').ok &&
      this.checkLiveEndpointReady('carina.place_sell').ok
    );
  }

  setTradingMode(mode: TradingMode, confirmPhrase?: string): TradingMode {
    if (mode === 'DRY_RUN') {
      this.tradingMode = 'DRY_RUN';
      this.settingsRepo.set('tradingMode', 'DRY_RUN');
      return this.tradingMode;
    }

    if (this.emergencyHalt) {
      throw new Error('Cannot enable LIVE mode while Emergency Kill Switch is active.');
    }

    if (confirmPhrase !== LIVE_UNLOCK_PHRASE) {
      throw new Error(
        `Confirmation phrase must match "${LIVE_UNLOCK_PHRASE}" exactly.`,
      );
    }

    this.tradingMode = 'LIVE';
    this.settingsRepo.set('tradingMode', 'LIVE');
    return this.tradingMode;
  }

  setEmergencyHalt(halted: boolean): boolean {
    this.emergencyHalt = halted;
    if (halted && this.tradingMode === 'LIVE') {
      this.tradingMode = 'DRY_RUN';
      this.settingsRepo.set('tradingMode', 'DRY_RUN');
    }
    return this.emergencyHalt;
  }

  checkLiveEndpointReady(action: EndpointAction): {
    ok: boolean;
    reason?: string;
  } {
    const binding = this.endpointsRepo.getByAction(action);
    if (!binding) {
      return {
        ok: false,
        reason: `Endpoint ${action} is not bound in Endpoint Inspector.`,
      };
    }
    if (!binding.verifiedAt) {
      return {
        ok: false,
        reason: `Endpoint ${action} has not been verified yet.`,
      };
    }
    return { ok: true };
  }

  validateLeg(input: LegValidationInput): { ok: boolean; reason?: string } {
    if (this.emergencyHalt) {
      return { ok: false, reason: 'Emergency Kill Switch is active.' };
    }

    if (!isValidIdxPrice(input.price, { isFca: input.isFca })) {
      return {
        ok: false,
        reason: `Price Rp ${input.price} is not a valid IDX tick.`,
      };
    }

    if (!Number.isInteger(input.lots) || input.lots < 1) {
      return { ok: false, reason: 'Order lot count must be >= 1.' };
    }

    if (input.dailyOrdersUsed >= input.account.dailyOrderLimit) {
      return {
        ok: false,
        reason: `Daily order limit reached (${input.dailyOrdersUsed}/${input.account.dailyOrderLimit}).`,
      };
    }

    if (
      input.account.maxOrderIdr > 0 &&
      input.grossIdr > input.account.maxOrderIdr
    ) {
      return {
        ok: false,
        reason: `Gross Rp ${input.grossIdr.toLocaleString('id-ID')} exceeds max cap Rp ${input.account.maxOrderIdr.toLocaleString('id-ID')}.`,
      };
    }

    if (input.mode === 'LIVE') {
      if (input.account.runtime.authState !== 'TRADING_READY') {
        return {
          ok: false,
          reason: `Account ${input.account.label} is not TRADING_READY (${input.account.runtime.authState}).`,
        };
      }
      const epCheck = this.checkLiveEndpointReady(input.action);
      if (!epCheck.ok) {
        return epCheck;
      }
    }

    return { ok: true };
  }

  checkIdempotency(key: string): string | null {
    const now = Date.now();
    for (const [k, entry] of this.idempotencyCache) {
      if (entry.expiresAt <= now) {
        this.idempotencyCache.delete(k);
      }
    }
    const hit = this.idempotencyCache.get(key);
    return hit && hit.expiresAt > now ? hit.batchId : null;
  }

  recordIdempotency(key: string, batchId: string): void {
    this.idempotencyCache.set(key, {
      batchId,
      expiresAt: Date.now() + IDEMPOTENCY_TTL_MS,
    });
  }
}
