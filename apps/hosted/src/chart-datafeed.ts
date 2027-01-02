/** Gives a chart the candles of an exchange, in the form that the chart asks for. */
import type { DatafeedBar, IBasicDataFeed, LibrarySymbolInfo, ResolutionString } from './chart';
import type { Exchanges } from './feed/exchanges';
import type { Candle, ExchangeFeed, FeedStatus, Interval, Market } from './feed/types';

const RESOLUTIONS: Record<Interval, string> = {
  '1m': '1',
  '3m': '3',
  '5m': '5',
  '15m': '15',
  '30m': '30',
  '1h': '60',
  '2h': '120',
  '4h': '240',
  '6h': '360',
  '8h': '480',
  '12h': '720',
  '1d': '1D',
  '3d': '3D',
  '1w': '1W',
  '1M': '1M',
};

/** A chart asks for candles first and follows them after that. What happens in between is kept here for it. */
interface Following {
  key: string;
  missed: Candle[];
  onCandle?: (candle: Candle) => void;
  stop: () => void;
}

export interface ChartDatafeedEvents {
  onNewest?: (market: Market, candle: Candle) => void;
  /** Of the exchange that the chart shows. Calls back at once, and again after a change to another exchange. */
  onStatus?: (status: FeedStatus) => void;
  /** Why the chart has no candles, and nothing once it has some. */
  onProblem?: (reason?: string) => void;
}

export class ChartDatafeed implements IBasicDataFeed {
  /** The chart follows a market only after a load that worked. Without one, a new connection does not reach it. */
  hasFailedToLoad = false;
  private feed: ExchangeFeed;
  private following?: Following;
  private resets = new Map<string, () => void>();
  private stops = new Map<string, () => void>();
  private stopStatus: () => void;

  constructor(
    private exchanges: Exchanges,
    market: Market,
    private events: ChartDatafeedEvents = {},
  ) {
    this.feed = exchanges.feedOf(market.exchange);
    this.stopStatus = this.watchStatus();
  }

  /** Has to be called before the chart gets a market, because that can be at another exchange. */
  prepare(market: Market): void {
    const feed = this.exchanges.feedOf(market.exchange);
    this.exchanges.remember(market);
    if (feed === this.feed) return;
    this.stopStatus();
    this.feed = feed;
    this.stopStatus = this.watchStatus();
  }

  /** For a chart that is taken away. */
  close(): void {
    this.stopStatus();
    this.stopFollowing();
  }

  private watchStatus(): () => void {
    let wasLost = false;
    return this.feed.onStatus((status) => {
      if (status === 'live' && wasLost) this.reload();
      wasLost = status === 'reconnecting';
      this.events.onStatus?.(status);
    });
  }

  onReady(callback: (configuration: { supported_resolutions: ResolutionString[] }) => void): void {
    queueMicrotask(() => callback({ supported_resolutions: this.resolutions() }));
  }

  searchSymbols(_input: string, _exchange: string, _type: string, onResult: (items: []) => void): void {
    onResult([]);
  }

  resolveSymbol(symbol: string, onResolve: (info: LibrarySymbolInfo) => void, onError: (reason: string) => void): void {
    this.marketOf(symbol)
      .then((market) => {
        onResolve({
          name: symbol,
          ticker: symbol,
          exchange: this.feed.name,
          description: market.name,
          type: market.kind,
          session: '24x7',
          timezone: 'Etc/UTC',
          minmov: 1,
          pricescale: 10 ** market.priceDecimals,
          has_intraday: true,
          has_daily: true,
          has_weekly_and_monthly: true,
          supported_resolutions: this.resolutions(),
        });
      })
      .catch((error) => {
        this.fail(error, onError);
      });
  }

  getBars(
    { name }: LibrarySymbolInfo,
    resolution: ResolutionString,
    { from, to, firstDataRequest }: { from: number; to: number; firstDataRequest?: boolean },
    onResult: (bars: DatafeedBar[], meta: { noData: boolean }) => void,
    onError: (reason: string) => void,
  ): void {
    const load = async () => {
      const market = await this.marketOf(name);
      const interval = this.intervalOf(resolution);
      if (firstDataRequest) this.follow(market, interval);
      const range = { from: from * 1_000, ...(firstDataRequest ? {} : { to: to * 1_000 }) };
      const candles = await this.feed.loadCandles(market, interval, range);
      this.hasFailedToLoad = false;
      this.events.onProblem?.();
      onResult(candles, { noData: candles.length === 0 });
      if (firstDataRequest && candles.length && this.following?.key === keyOf(market, interval))
        this.events.onNewest?.(market, candles.at(-1)!);
    };
    load().catch((error) => {
      this.fail(error, onError);
    });
  }

  subscribeBars(
    { name }: LibrarySymbolInfo,
    resolution: ResolutionString,
    onTick: (bar: DatafeedBar) => void,
    listenerId: string,
    onReset: () => void,
  ): void {
    this.resets.set(listenerId, onReset);
    void this.marketOf(name).then((market) => {
      if (this.resets.get(listenerId) !== onReset) return;
      const following = this.follow(market, this.intervalOf(resolution));
      following.onCandle = onTick;
      following.missed.splice(0).forEach(onTick);
      this.stops.set(listenerId, () => {
        if (this.following === following && following.onCandle === onTick) this.stopFollowing();
      });
    });
  }

  unsubscribeBars(listenerId: string): void {
    this.resets.delete(listenerId);
    this.stops.get(listenerId)?.();
    this.stops.delete(listenerId);
  }

  private fail(error: unknown, onError: (reason: string) => void): void {
    const reason = error instanceof Error ? error.message : String(error);
    this.hasFailedToLoad = true;
    this.events.onProblem?.(reason);
    onError(reason);
  }

  /** Asks the chart to load its candles again, for example those from while the connection was lost. */
  private reload(): void {
    for (const reset of [...this.resets.values()]) reset();
  }

  private follow(market: Market, interval: Interval): Following {
    const key = keyOf(market, interval);
    if (this.following?.key === key) return this.following;
    this.stopFollowing();
    const following: Following = { key, missed: [], stop: () => {} };
    following.stop = this.feed.followCandles(market, interval, (candle) => {
      this.events.onNewest?.(market, candle);
      if (following.onCandle) return following.onCandle(candle);
      if (following.missed.at(-1)?.time === candle.time) following.missed.pop();
      following.missed.push(candle);
    });
    this.following = following;
    return following;
  }

  private stopFollowing(): void {
    this.following?.stop();
    this.following = undefined;
  }

  private async marketOf(symbol: string): Promise<Market> {
    const market = await this.exchanges.find(symbol);
    if (!market) throw new Error(`There is no market ${symbol}.`);
    return market;
  }

  private resolutions(): ResolutionString[] {
    return this.feed.intervals.map((interval) => RESOLUTIONS[interval] as ResolutionString);
  }

  private intervalOf(resolution: ResolutionString): Interval {
    const interval = this.feed.intervals.find((name) => RESOLUTIONS[name] === resolution);
    if (!interval) throw new Error(`${this.feed.name} has no candles of this length.`);
    return interval;
  }
}

const keyOf = (market: Market, interval: Interval) => `${market.exchange} ${market.id} ${interval}`;
