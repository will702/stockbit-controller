import type {
  MarketQuote,
  OrderbookSnapshot,
} from '@stockbit-controller/shared';
import type { EndpointsRepo } from '../db/repos/endpoints-repo.js';
import type { SessionManager } from '../browser/session-manager.js';
import type { DryRunStockbitAdapter, LiveStockbitAdapter } from './adapter.js';

export interface MarketSnapshotPair {
  quote: MarketQuote;
  orderbook: OrderbookSnapshot;
}

export type QuoteListener = (pair: MarketSnapshotPair) => Promise<void> | void;

export class MarketFeed {
  private watchedSymbol = 'BBCA';
  private readonly cache = new Map<string, MarketSnapshotPair>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private polling = false;
  private trackedSymbolsProvider: () => string[] = () => [];
  private readonly quoteListeners = new Set<QuoteListener>();

  constructor(
    private readonly dryRunAdapter: DryRunStockbitAdapter,
    private readonly liveAdapter: LiveStockbitAdapter,
    private readonly endpointsRepo: EndpointsRepo,
    private readonly sessionManager: SessionManager,
    private readonly onMarketTick: (pair: MarketSnapshotPair) => void,
  ) {}

  getWatchedSymbol(): string {
    return this.watchedSymbol;
  }

  setWatchedSymbol(symbol: string): string {
    const clean = symbol.trim().toUpperCase();
    if (clean) {
      this.watchedSymbol = clean;
    }
    return this.watchedSymbol;
  }

  setTrackedSymbolsProvider(provider: () => string[]): void {
    this.trackedSymbolsProvider = provider;
  }

  addQuoteListener(listener: QuoteListener): () => void {
    this.quoteListeners.add(listener);
    return () => {
      this.quoteListeners.delete(listener);
    };
  }

  start(intervalMs = 1500): void {
    if (this.timer) return;
    void this.pollOnce();
    this.timer = setInterval(() => {
      void this.pollOnce();
    }, intervalMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private hasLiveMarketFeedReady(): boolean {
    const obBound = Boolean(this.endpointsRepo.getByAction('exodus.orderbook'));
    const quoteBound = Boolean(this.endpointsRepo.getByAction('exodus.quote'));
    if (!obBound && !quoteBound) return false;

    return this.sessionManager
      .listAccountsWithRuntime()
      .some(
        (a) =>
          a.runtime.browserOpen &&
          (a.runtime.authState === 'DATA_ONLY' ||
            a.runtime.authState === 'TRADING_READY'),
      );
  }

  async getMarketForSymbol(
    symbol: string,
    options?: { isFca?: boolean },
  ): Promise<MarketSnapshotPair> {
    const clean = symbol.trim().toUpperCase();
    if (this.hasLiveMarketFeedReady()) {
      try {
        const obBound = Boolean(
          this.endpointsRepo.getByAction('exodus.orderbook'),
        );
        const quoteBound = Boolean(
          this.endpointsRepo.getByAction('exodus.quote'),
        );

        const orderbook = obBound
          ? await this.liveAdapter.getOrderbook(clean, options)
          : await this.dryRunAdapter.getOrderbook(clean, options);
        const quote = quoteBound
          ? await this.liveAdapter.getQuote(clean, options)
          : {
              symbol: clean,
              lastPrice: orderbook.lastPrice,
              prevClose: orderbook.prevClose,
              change: orderbook.lastPrice - orderbook.prevClose,
              changePercent:
                orderbook.prevClose > 0
                  ? ((orderbook.lastPrice - orderbook.prevClose) /
                      orderbook.prevClose) *
                    100
                  : 0,
              high: orderbook.lastPrice,
              low: orderbook.lastPrice,
              volumeLots: 0,
              isFca: options?.isFca ?? false,
              updatedAt: orderbook.updatedAt,
              source: orderbook.source,
            };

        const pair = { quote, orderbook };
        this.cache.set(clean, pair);
        return pair;
      } catch {
        // Fall back to cached or simulated quote so UI never crashes on transient Exodus hiccup
      }
    }

    const [quote, orderbook] = await Promise.all([
      this.dryRunAdapter.getQuote(clean, options),
      this.dryRunAdapter.getOrderbook(clean, options),
    ]);
    const pair = { quote, orderbook };
    this.cache.set(clean, pair);
    return pair;
  }

  getCached(symbol: string): MarketSnapshotPair | null {
    return this.cache.get(symbol.trim().toUpperCase()) ?? null;
  }

  private async notifyListeners(pair: MarketSnapshotPair): Promise<void> {
    for (const listener of this.quoteListeners) {
      try {
        await listener(pair);
      } catch {
        // Listener errors must never halt market feed polling
      }
    }
  }

  async pollOnce(): Promise<MarketSnapshotPair | null> {
    if (this.polling) return null;
    this.polling = true;
    try {
      const liveReady = this.hasLiveMarketFeedReady();
      if (!liveReady) {
        this.dryRunAdapter.tickSymbol(this.watchedSymbol);
      }
      const primary = await this.getMarketForSymbol(this.watchedSymbol);
      this.onMarketTick(primary);
      await this.notifyListeners(primary);

      const extras = Array.from(
        new Set(
          this.trackedSymbolsProvider()
            .map((s) => s.trim().toUpperCase())
            .filter((s) => s && s !== this.watchedSymbol),
        ),
      );

      for (const sym of extras) {
        try {
          if (!liveReady) {
            this.dryRunAdapter.tickSymbol(sym);
          }
          const pair = await this.getMarketForSymbol(sym);
          await this.notifyListeners(pair);
        } catch {
          // Continue polling remaining symbols
        }
      }

      return primary;
    } finally {
      this.polling = false;
    }
  }
}
