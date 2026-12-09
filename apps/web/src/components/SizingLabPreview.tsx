import { useMemo, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import {
  computeAccountOrderSize,
  getIdxTickSize,
  isValidIdxPrice,
  snapToIdxTick,
  type AccountSizingSnapshot,
  type BuySizingMode,
  type SellSizingMode,
} from '@stockbit-controller/shared';
import { cn } from '../lib/cn';
import { formatIdr, formatNumber } from '../lib/format';
import { useControllerStore } from '../stores/useControllerStore';
import { Badge } from './ui/Badge';
import { Button } from './ui/Button';
import { INPUT_CLASS, Panel, SELECT_CLASS } from './ui/Panel';
import { SegmentedControl } from './ui/SegmentedControl';

const FALLBACK_SAMPLE_ACCOUNTS: AccountSizingSnapshot[] = [
  {
    id: 'sample-1',
    label: 'Acc 1 (Master)',
    buyingPowerIdr: 50_000_000,
    availableLots: 120,
    defaultMultiplier: 1.0,
    buyFeeBps: 15,
    sellFeeBps: 25,
    maxOrderIdr: 50_000_000,
    isTradingReady: true,
  },
  {
    id: 'sample-2',
    label: 'Acc 2 (Follower)',
    buyingPowerIdr: 20_000_000,
    availableLots: 50,
    defaultMultiplier: 0.5,
    buyFeeBps: 15,
    sellFeeBps: 25,
    maxOrderIdr: 50_000_000,
    isTradingReady: true,
  },
  {
    id: 'sample-3',
    label: 'Acc 3 (Small RDN)',
    buyingPowerIdr: 1_500_000,
    availableLots: 10,
    defaultMultiplier: 0.25,
    buyFeeBps: 15,
    sellFeeBps: 25,
    maxOrderIdr: 50_000_000,
    isTradingReady: true,
  },
];

type BalanceSource = 'LIVE_PORTFOLIO' | 'UNIFORM_SIM';

/** Interactive IDX Fraksi Harga & multi-account sizing sandbox with live portfolio balance support and Trade Ticket handoff. */
export function SizingLabPreview() {
  const accounts = useControllerStore((s) => s.accounts);
  const portfolio = useControllerStore((s) => s.portfolio);
  const market = useControllerStore((s) => s.market);
  const seedOrderTicket = useControllerStore((s) => s.seedOrderTicket);

  const [symbol, setSymbol] = useState(market?.quote.symbol ?? 'BBCA');
  const [balanceSource, setBalanceSource] = useState<BalanceSource>(
    accounts.length > 0 ? 'LIVE_PORTFOLIO' : 'UNIFORM_SIM',
  );
  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [rawPrice, setRawPrice] = useState(
    String(market?.quote.lastPrice ?? 9450),
  );
  const [isFca, setIsFca] = useState(false);
  const [buyKind, setBuyKind] = useState<BuySizingMode['kind']>(
    'PERCENT_BUYING_POWER',
  );
  const [sellKind, setSellKind] =
    useState<SellSizingMode['kind']>('PERCENT_HOLDINGS');
  const [paramValue, setParamValue] = useState('25');
  const [simCashIdr, setSimCashIdr] = useState('25000000');
  const [simLots, setSimLots] = useState('40');

  const cleanSymbol = symbol.trim().toUpperCase() || 'BBCA';
  const numericPrice = Number(rawPrice) || 0;
  const tickSize = getIdxTickSize(Math.max(1, numericPrice), { isFca });
  const validTick = isValidIdxPrice(numericPrice, { isFca });
  const snappedPrice = snapToIdxTick(numericPrice, 'nearest', { isFca });

  const balanceMap = useMemo(
    () => new Map((portfolio?.balances ?? []).map((b) => [b.accountId, b])),
    [portfolio?.balances],
  );
  const heldLotsMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const h of portfolio?.holdings ?? []) {
      if (h.symbol === cleanSymbol) {
        map.set(h.accountId, h.availableLots);
      }
    }
    return map;
  }, [portfolio?.holdings, cleanSymbol]);

  const sizingInputs: AccountSizingSnapshot[] = useMemo(() => {
    if (accounts.length === 0) return FALLBACK_SAMPLE_ACCOUNTS;

    const uniformCash = Math.max(0, Number(simCashIdr) || 0);
    const uniformLots = Math.max(0, Math.floor(Number(simLots) || 0));

    return accounts.map((a) => {
      if (balanceSource === 'LIVE_PORTFOLIO') {
        const bal = balanceMap.get(a.id);
        return {
          id: a.id,
          label: a.label,
          buyingPowerIdr: bal?.buyingPowerIdr ?? 0,
          availableLots: heldLotsMap.get(a.id) ?? 0,
          defaultMultiplier: a.defaultMultiplier,
          buyFeeBps: a.buyFeeBps,
          sellFeeBps: a.sellFeeBps,
          maxOrderIdr: a.maxOrderIdr,
          isTradingReady: true,
        };
      }
      return {
        id: a.id,
        label: a.label,
        buyingPowerIdr: uniformCash,
        availableLots: uniformLots,
        defaultMultiplier: a.defaultMultiplier,
        buyFeeBps: a.buyFeeBps,
        sellFeeBps: a.sellFeeBps,
        maxOrderIdr: a.maxOrderIdr,
        isTradingReady: true,
      };
    });
  }, [accounts, balanceSource, balanceMap, heldLotsMap, simCashIdr, simLots]);

  const results = useMemo(() => {
    const val = Math.max(0, Number(paramValue) || 0);
    const mode: BuySizingMode | SellSizingMode =
      side === 'BUY'
        ? buyKind === 'FIXED_LOTS'
          ? { kind: 'FIXED_LOTS', lots: val }
          : buyKind === 'PERCENT_BUYING_POWER'
            ? { kind: 'PERCENT_BUYING_POWER', percent: val }
            : buyKind === 'FIXED_RUPIAH'
              ? { kind: 'FIXED_RUPIAH', amountIdr: val }
              : { kind: 'ACCOUNT_MULTIPLIER', baseLots: val }
        : sellKind === 'FIXED_LOTS'
          ? { kind: 'FIXED_LOTS', lots: val }
          : sellKind === 'PERCENT_HOLDINGS'
            ? { kind: 'PERCENT_HOLDINGS', percent: val }
            : { kind: 'ALL_AVAILABLE' };

    return sizingInputs.map((acc) =>
      computeAccountOrderSize(acc, side, snappedPrice, mode, { isFca }),
    );
  }, [sizingInputs, side, buyKind, sellKind, paramValue, snappedPrice, isFca]);

  const totalLots = results.reduce(
    (sum, r) => sum + (r.eligible ? r.lots : 0),
    0,
  );
  const totalNet = results.reduce(
    (sum, r) => sum + (r.eligible ? r.netIdr : 0),
    0,
  );

  return (
    <div className="space-y-4">
      <Panel className="p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-ink">
              IDX Fraksi Harga &amp; Multi-Account Sizing Simulator
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              Simulates exact per-account lot rounding, IDX tick-band snapping,
              fee caps, and buying-power allocation before order execution.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {accounts.length > 0 && (
              <SegmentedControl<BalanceSource>
                size="xs"
                value={balanceSource}
                onChange={setBalanceSource}
                options={[
                  { value: 'LIVE_PORTFOLIO', label: 'Portfolio Balances' },
                  { value: 'UNIFORM_SIM', label: 'Custom Sim' },
                ]}
              />
            )}

            <Button
              variant="primary"
              size="sm"
              onClick={() =>
                seedOrderTicket({
                  symbol: cleanSymbol,
                  side,
                  price: snappedPrice,
                })
              }
            >
              Send to Trade Ticket
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>

        {accounts.length === 0 && (
          <Badge tone="neutral">
            Using 3 sample accounts (add profiles in Accounts tab to test yours)
          </Badge>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-7 gap-3 text-xs">
          <div>
            <label className="block text-ink-secondary mb-1">Ticker</label>
            <input
              type="text"
              value={symbol}
              onChange={(e) => setSymbol(e.target.value.toUpperCase())}
              className={cn(INPUT_CLASS, 'font-mono font-bold uppercase')}
            />
          </div>

          <div>
            <label className="block text-ink-secondary mb-1">Side</label>
            <div className="neo-well grid grid-cols-2 rounded-xl p-1">
              <button
                type="button"
                onClick={() => setSide('BUY')}
                className={cn(
                  'py-1 rounded-lg text-xs font-semibold cursor-pointer transition-colors',
                  side === 'BUY' ? 'bg-buy-solid text-white shadow-xs' : 'text-ink-muted hover:text-ink',
                )}
              >
                BUY
              </button>
              <button
                type="button"
                onClick={() => setSide('SELL')}
                className={cn(
                  'py-1 rounded-lg text-xs font-semibold cursor-pointer transition-colors',
                  side === 'SELL' ? 'bg-sell text-white shadow-xs' : 'text-ink-muted hover:text-ink',
                )}
              >
                SELL
              </button>
            </div>
          </div>

          <div>
            <label className="block text-ink-secondary mb-1">Price (IDR)</label>
            <input
              type="number"
              value={rawPrice}
              onChange={(e) => setRawPrice(e.target.value)}
              className={cn(INPUT_CLASS, 'font-mono')}
            />
            <div className="mt-1 text-[10px] font-mono">
              <span className="text-ink-muted">Tick Rp {tickSize} · </span>
              {validTick ? (
                <span className="text-buy">Valid</span>
              ) : (
                <span className="text-warn">
                  Snaps → {formatIdr(snappedPrice)}
                </span>
              )}
            </div>
          </div>

          <div>
            <label className="block text-ink-secondary mb-1">Sizing Mode</label>
            {side === 'BUY' ? (
              <select
                value={buyKind}
                onChange={(e) =>
                  setBuyKind(e.target.value as BuySizingMode['kind'])
                }
                className={SELECT_CLASS}
              >
                <option value="PERCENT_BUYING_POWER">% of RDN Cash</option>
                <option value="FIXED_LOTS">Fixed Lots</option>
                <option value="FIXED_RUPIAH">Fixed Rupiah</option>
                <option value="ACCOUNT_MULTIPLIER">Account Multiplier</option>
              </select>
            ) : (
              <select
                value={sellKind}
                onChange={(e) =>
                  setSellKind(e.target.value as SellSizingMode['kind'])
                }
                className={SELECT_CLASS}
              >
                <option value="PERCENT_HOLDINGS">% of Holdings</option>
                <option value="FIXED_LOTS">Fixed Lots</option>
                <option value="ALL_AVAILABLE">All Available</option>
              </select>
            )}
          </div>

          <div>
            <label className="block text-ink-secondary mb-1">
              {side === 'BUY'
                ? buyKind === 'PERCENT_BUYING_POWER'
                  ? 'Percent (%)'
                  : buyKind === 'FIXED_RUPIAH'
                    ? 'Amount (Rp)'
                    : 'Base Lots'
                : sellKind === 'PERCENT_HOLDINGS'
                  ? 'Percent (%)'
                  : 'Lots'}
            </label>
            <input
              type="number"
              disabled={side === 'SELL' && sellKind === 'ALL_AVAILABLE'}
              value={paramValue}
              onChange={(e) => setParamValue(e.target.value)}
              className={cn(INPUT_CLASS, 'font-mono')}
            />
          </div>

          <div>
            <label className="block text-ink-secondary mb-1">
              Sim {side === 'BUY' ? 'RDN Cash' : 'Held Lots'}
            </label>
            {side === 'BUY' ? (
              <input
                type="number"
                step="1000000"
                value={simCashIdr}
                onChange={(e) => setSimCashIdr(e.target.value)}
                disabled={
                  accounts.length === 0 || balanceSource === 'LIVE_PORTFOLIO'
                }
                className={cn(INPUT_CLASS, 'font-mono')}
              />
            ) : (
              <input
                type="number"
                value={simLots}
                onChange={(e) => setSimLots(e.target.value)}
                disabled={
                  accounts.length === 0 || balanceSource === 'LIVE_PORTFOLIO'
                }
                className={cn(INPUT_CLASS, 'font-mono')}
              />
            )}
          </div>

          <div className="flex items-end pb-1.5">
            <label className="flex items-center gap-2 cursor-pointer text-ink-secondary">
              <input
                type="checkbox"
                checked={isFca}
                onChange={(e) => setIsFca(e.target.checked)}
                className="accent-accent"
              />
              <span>FCA (Rp 1)</span>
            </label>
          </div>
        </div>

        <div className="neo-well overflow-x-auto rounded-xl">
          <table className="w-full text-left text-xs font-mono tabular-nums">
            <thead className="bg-surface-subtle text-[10px] uppercase tracking-wider text-ink-muted border-b border-border-hairline font-sans">
              <tr>
                <th className="px-4 py-2.5">Account</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5 text-right">Lots</th>
                <th className="px-3 py-2.5 text-right">Gross (Rp)</th>
                <th className="px-3 py-2.5 text-right">Est Fee</th>
                <th className="px-3 py-2.5 text-right">Net Total (Rp)</th>
                <th className="px-4 py-2.5">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-hairline bg-surface">
              {results.map((r) => (
                <tr key={r.accountId} className="hover:bg-surface-elevated/60">
                  <td className="px-3.5 py-2 font-sans font-medium text-ink">
                    {r.label}
                  </td>
                  <td className="px-3 py-2">
                    {r.eligible ? (
                      <Badge tone="buy">ELIGIBLE</Badge>
                    ) : (
                      <Badge tone="warn">{r.skipReason}</Badge>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right text-ink">{r.lots}</td>
                  <td className="px-3 py-2 text-right text-ink-secondary">
                    {formatNumber(r.grossIdr)}
                  </td>
                  <td className="px-3 py-2 text-right text-ink-muted">
                    {formatNumber(r.feeIdr)}
                  </td>
                  <td className="px-3 py-2 text-right text-ink">
                    {formatNumber(r.netIdr)}
                  </td>
                  <td className="px-3.5 py-2 font-sans text-[11px] text-ink-muted">
                    {r.warnings.join(' ') || '—'}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-surface-elevated border-t border-border-hairline text-ink font-semibold">
              <tr>
                <td className="px-3.5 py-2 font-sans" colSpan={2}>
                  Batch Total ({results.filter((r) => r.eligible).length}{' '}
                  eligible)
                </td>
                <td className="px-3 py-2 text-right">{totalLots}</td>
                <td className="px-3 py-2" colSpan={2} />
                <td className="px-3 py-2 text-right">{formatIdr(totalNet)}</td>
                <td className="px-3.5 py-2" />
              </tr>
            </tfoot>
          </table>
        </div>
      </Panel>
    </div>
  );
}
