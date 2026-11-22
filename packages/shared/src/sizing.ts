import {
  SHARES_PER_LOT,
  calculateOrderValue,
  isValidIdxPrice,
  type IdxTickOptions,
} from './idx-rules.js';

export type BuySizingMode =
  | { kind: 'FIXED_LOTS'; lots: number }
  | { kind: 'PERCENT_BUYING_POWER'; percent: number }
  | { kind: 'FIXED_RUPIAH'; amountIdr: number }
  | { kind: 'ACCOUNT_MULTIPLIER'; baseLots: number };

export type SellSizingMode =
  | { kind: 'FIXED_LOTS'; lots: number }
  | { kind: 'PERCENT_HOLDINGS'; percent: number }
  | { kind: 'ALL_AVAILABLE' };

export type OrderSkipReason =
  | 'ACCOUNT_NOT_READY'
  | 'INVALID_PRICE'
  | 'INSUFFICIENT_CASH'
  | 'NO_POSITION'
  | 'BELOW_1_LOT'
  | 'EXCEEDS_MAX_ORDER_CAP';

export interface AccountSizingSnapshot {
  id: string;
  label: string;
  buyingPowerIdr: number;
  availableLots: number;
  defaultMultiplier: number;
  buyFeeBps: number;
  sellFeeBps: number;
  maxOrderIdr: number;
  isTradingReady: boolean;
}

export interface AccountOrderSizeResult {
  accountId: string;
  label: string;
  eligible: boolean;
  lots: number;
  grossIdr: number;
  feeIdr: number;
  netIdr: number;
  skipReason?: OrderSkipReason;
  warnings: string[];
}

function maxAffordableLots(
  budgetIdr: number,
  price: number,
  buyFeeBps: number,
): number {
  if (budgetIdr <= 0 || price <= 0) return 0;
  const lotGross = price * SHARES_PER_LOT;
  const approxLotNet = lotGross * (1 + Math.max(0, buyFeeBps) / 10_000);
  let lots = Math.floor(budgetIdr / approxLotNet);
  while (lots > 0 && calculateOrderValue(price, lots, buyFeeBps, 'BUY').netIdr > budgetIdr) {
    lots -= 1;
  }
  while (calculateOrderValue(price, lots + 1, buyFeeBps, 'BUY').netIdr <= budgetIdr) {
    lots += 1;
  }
  return Math.max(0, lots);
}

export function computeAccountOrderSize(
  account: AccountSizingSnapshot,
  side: 'BUY' | 'SELL',
  price: number,
  sizingMode: BuySizingMode | SellSizingMode,
  tickOptions?: IdxTickOptions,
): AccountOrderSizeResult {
  const warnings: string[] = [];

  if (!isValidIdxPrice(price, tickOptions)) {
    return {
      accountId: account.id,
      label: account.label,
      eligible: false,
      lots: 0,
      grossIdr: 0,
      feeIdr: 0,
      netIdr: 0,
      skipReason: 'INVALID_PRICE',
      warnings: [`Price Rp ${price} is not a valid IDX tick.`],
    };
  }

  if (!account.isTradingReady) {
    return {
      accountId: account.id,
      label: account.label,
      eligible: false,
      lots: 0,
      grossIdr: 0,
      feeIdr: 0,
      netIdr: 0,
      skipReason: 'ACCOUNT_NOT_READY',
      warnings: ['Account session is not TRADING_READY (Chrome closed, logged out, or Trading PIN locked).'],
    };
  }

  if (side === 'BUY') {
    const mode = sizingMode as BuySizingMode;
    const oneLotCost = calculateOrderValue(price, 1, account.buyFeeBps, 'BUY').netIdr;
    let targetLots = 0;

    switch (mode.kind) {
      case 'FIXED_LOTS': {
        targetLots = Math.max(0, Math.floor(mode.lots));
        break;
      }
      case 'PERCENT_BUYING_POWER': {
        const clampedPct = Math.max(0, Math.min(100, mode.percent));
        const budget = Math.floor((account.buyingPowerIdr * clampedPct) / 100);
        targetLots = maxAffordableLots(budget, price, account.buyFeeBps);
        break;
      }
      case 'FIXED_RUPIAH': {
        const targetBudget = Math.max(0, mode.amountIdr);
        targetLots = maxAffordableLots(targetBudget, price, account.buyFeeBps);
        break;
      }
      case 'ACCOUNT_MULTIPLIER': {
        const raw = Math.max(0, mode.baseLots) * Math.max(0, account.defaultMultiplier);
        targetLots = Math.floor(raw);
        if (raw > 0 && targetLots < raw) {
          warnings.push(`Multiplier ${account.defaultMultiplier}x floored from ${raw.toFixed(2)} to ${targetLots} lots.`);
        }
        break;
      }
    }

    if (targetLots < 1) {
      const insufficientForOneLot = account.buyingPowerIdr < oneLotCost;
      return {
        accountId: account.id,
        label: account.label,
        eligible: false,
        lots: 0,
        grossIdr: 0,
        feeIdr: 0,
        netIdr: 0,
        skipReason: insufficientForOneLot ? 'INSUFFICIENT_CASH' : 'BELOW_1_LOT',
        warnings: [
          insufficientForOneLot
            ? `Buying power Rp ${account.buyingPowerIdr.toLocaleString('id-ID')} < 1 lot cost Rp ${oneLotCost.toLocaleString('id-ID')}.`
            : 'Calculated size is less than 1 lot.',
        ],
      };
    }

    const breakdown = calculateOrderValue(price, targetLots, account.buyFeeBps, 'BUY');
    if (breakdown.netIdr > account.buyingPowerIdr) {
      return {
        accountId: account.id,
        label: account.label,
        eligible: false,
        lots: targetLots,
        ...breakdown,
        skipReason: 'INSUFFICIENT_CASH',
        warnings: [
          `Required Rp ${breakdown.netIdr.toLocaleString('id-ID')} exceeds buying power Rp ${account.buyingPowerIdr.toLocaleString('id-ID')}.`,
        ],
      };
    }

    if (account.maxOrderIdr > 0 && breakdown.grossIdr > account.maxOrderIdr) {
      return {
        accountId: account.id,
        label: account.label,
        eligible: false,
        lots: targetLots,
        ...breakdown,
        skipReason: 'EXCEEDS_MAX_ORDER_CAP',
        warnings: [
          `Order value Rp ${breakdown.grossIdr.toLocaleString('id-ID')} exceeds account cap Rp ${account.maxOrderIdr.toLocaleString('id-ID')}.`,
        ],
      };
    }

    return {
      accountId: account.id,
      label: account.label,
      eligible: true,
      lots: targetLots,
      ...breakdown,
      warnings,
    };
  }

  // SELL side
  const sellMode = sizingMode as SellSizingMode;
  const available = Math.max(0, Math.floor(account.availableLots));
  if (available < 1) {
    return {
      accountId: account.id,
      label: account.label,
      eligible: false,
      lots: 0,
      grossIdr: 0,
      feeIdr: 0,
      netIdr: 0,
      skipReason: 'NO_POSITION',
      warnings: ['Account has 0 available lots to sell.'],
    };
  }

  let sellLots = 0;
  switch (sellMode.kind) {
    case 'FIXED_LOTS': {
      const requested = Math.max(0, Math.floor(sellMode.lots));
      if (requested > available) {
        warnings.push(`Requested ${requested} lots capped to ${available} available lots.`);
      }
      sellLots = Math.min(available, requested);
      break;
    }
    case 'PERCENT_HOLDINGS': {
      const clampedPct = Math.max(0, Math.min(100, sellMode.percent));
      sellLots = Math.floor((available * clampedPct) / 100);
      break;
    }
    case 'ALL_AVAILABLE': {
      sellLots = available;
      break;
    }
  }

  if (sellLots < 1) {
    return {
      accountId: account.id,
      label: account.label,
      eligible: false,
      lots: 0,
      grossIdr: 0,
      feeIdr: 0,
      netIdr: 0,
      skipReason: 'BELOW_1_LOT',
      warnings: ['Calculated sell size is less than 1 lot.'],
    };
  }

  const breakdown = calculateOrderValue(price, sellLots, account.sellFeeBps, 'SELL');
  if (account.maxOrderIdr > 0 && breakdown.grossIdr > account.maxOrderIdr) {
    return {
      accountId: account.id,
      label: account.label,
      eligible: false,
      lots: sellLots,
      ...breakdown,
      skipReason: 'EXCEEDS_MAX_ORDER_CAP',
      warnings: [
        `Order value Rp ${breakdown.grossIdr.toLocaleString('id-ID')} exceeds account cap Rp ${account.maxOrderIdr.toLocaleString('id-ID')}.`,
      ],
    };
  }

  return {
    accountId: account.id,
    label: account.label,
    eligible: true,
    lots: sellLots,
    ...breakdown,
    warnings,
  };
}
