/** Hyperliquid's public market data, from the browser and without a key. */
import type { Candle, CandleRange, ExchangeFeed, FeedStatus, Interval, Listing, Market, MarketQuote } from './types';
import { isCalendarInterval, joinDays, startOfPeriod, type CalendarInterval } from './calendar';
import { ask as askExchange } from './ask';
import { joinLists } from './join-lists';
import { LiveSocket } from './live-socket';

const INFO_URL = 'https://api.hyperliquid.xyz/info';

interface RawStats {
  coin?: string;
  markPx: string;
  midPx: string | null;
  prevDayPx: string;
  dayNtlVlm: string;
}
interface RawPerp {
  name: string;
  szDecimals: number;
  isDelisted?: boolean;
}
interface RawToken {
  name: string;
  index: number;
  szDecimals: number;
}
interface RawPair {
  name: string;
  tokens: [number, number];
}
export interface RawCandle {
  t: number;
  o: string;
  h: string;
  l: string;
  c: string;
  v: string;
}

const EXCHANGE = 'HYPERLIQUID';

const ask = <T>(body: object, signal?: AbortSignal) =>
  askExchange<T>({ name: 'Hyperliquid', url: INFO_URL, body, signal });

/** Hyperliquid allows five significant digits, and only so many decimals for the size step of the market. */
export function priceDecimals(price: number, sizeDecimals: number, kind: Market['kind']): number {
  const most = Math.max((kind === 'perp' ? 6 : 8) - sizeDecimals, 0);
  if (!(price > 0)) return most;
  return Math.min(Math.max(4 - Math.floor(Math.log10(price)), 0), most);
}

type Quote = Pick<MarketQuote, 'price' | 'dayChangePercent' | 'dayVolumeUsd'>;

function readQuote(raw: RawStats): Quote {
  // Without a middle price nobody quotes the market, and the mark price can be very old.
  const price = Number(raw.midPx) > 0 ? Number(raw.midPx) : NaN;
  const before = Number(raw.prevDayPx);
  return {
    price,
    dayChangePercent: before > 0 ? (price / before - 1) * 100 : NaN,
    dayVolumeUsd: Number(raw.dayNtlVlm) || 0,
  };
}

/** Perpetuals of one venue. Hyperliquid names those of others `venue:COIN`. */
export function readPerps(universe: RawPerp[], stats: RawStats[]): MarketQuote[] {
  return universe.flatMap((perp, index) => {
    if (perp.isDelisted || !stats[index]) return [];
    const [coin, venue] = perp.name.split(':').reverse();
    const quote = readQuote(stats[index]);
    return {
      exchange: EXCHANGE,
      id: venue ? `${venue}.${coin}` : coin,
      symbol: perp.name,
      name: coin,
      kind: 'perp' as const,
      ...(venue ? { venue } : {}),
      priceDecimals: priceDecimals(Number(stats[index].markPx), perp.szDecimals, 'perp'),
      ...quote,
    };
  });
}

export function readSpot(universe: RawPair[], tokens: RawToken[], stats: RawStats[]): MarketQuote[] {
  const tokenByIndex = new Map(tokens.map((token) => [token.index, token]));
  // The list of numbers is longer than that of pairs, so the position says nothing.
  const statsByCoin = new Map(stats.map((entry) => [entry.coin, entry]));
  return universe.flatMap((pair) => {
    const [base, quote] = pair.tokens.map((index) => tokenByIndex.get(index));
    const entry = statsByCoin.get(pair.name);
    if (!base || !quote || !entry) return [];
    const name = `${base.name}/${quote.name}`;
    return {
      exchange: EXCHANGE,
      id: name,
      symbol: pair.name,
      name,
      kind: 'spot' as const,
      priceDecimals: priceDecimals(Number(entry.markPx), base.szDecimals, 'spot'),
      ...readQuote(entry),
    };
  });
}

export const readCandle = (raw: RawCandle): Candle => ({
  time: raw.t,
  open: Number(raw.o),
  high: Number(raw.h),
  low: Number(raw.l),
  close: Number(raw.c),
  volume: Number(raw.v),
});

type Channel = { type: 'activeAssetCtx'; coin: string } | { type: 'candle'; coin: string; interval: string };

const keyOf = (channel: Channel) =>
  channel.type === 'candle' ? `candle ${channel.coin} ${channel.interval}` : `${channel.type} ${channel.coin}`;

export class HyperliquidFeed implements ExchangeFeed {
  readonly id = EXCHANGE;
  readonly name = 'Hyperliquid';
  readonly intervals: readonly Interval[] = [
    '1m',
    '3m',
    '5m',
    '15m',
    '30m',
    '1h',
    '2h',
    '4h',
    '8h',
    '12h',
    '1d',
    '3d',
    '1w',
    '1M',
  ];
  /** It closes the whole connection for a coin that it does not list. */
  private stream = new LiveSocket<Channel>({
    url: 'wss://api.hyperliquid.xyz/ws',
    keyOf,
    subscribe: (subscription) => JSON.stringify({ method: 'subscribe', subscription }),
    unsubscribe: (subscription) => JSON.stringify({ method: 'unsubscribe', subscription }),
    read(text) {
      const { channel, data } = JSON.parse(text);
      if (channel === 'error') console.error('Hyperliquid refused a subscription:', data);
      if (channel === 'candle') return { key: `candle ${data.s} ${data.i}`, data };
      return channel === 'activeAssetCtx' ? { key: `${channel} ${data.coin}`, data } : undefined;
    },
  });

  constructor() {
    // The numbers of this market come every second, even when nobody trades.
    this.stream.subscribe({ type: 'activeAssetCtx', coin: 'BTC' }, () => {});
  }

  async loadMarkets(signal?: AbortSignal): Promise<Listing> {
    const loadPerps = async (dex: string) => {
      const [meta, stats] = await ask<[{ universe: RawPerp[] }, RawStats[]]>({ type: 'metaAndAssetCtxs', dex }, signal);
      return readPerps(meta.universe, stats);
    };
    const loadSpot = async () => {
      const [meta, stats] = await ask<[{ universe: RawPair[]; tokens: RawToken[] }, RawStats[]]>(
        { type: 'spotMetaAndAssetCtxs' },
        signal,
      );
      return readSpot(meta.universe, meta.tokens, stats);
    };
    const loadVenues = async () => {
      const venues = await ask<({ name: string } | null)[]>({ type: 'perpDexs' }, signal);
      const names = venues.flatMap((venue) => venue?.name ?? []);
      return { names, results: await Promise.allSettled(names.map(loadPerps)) };
    };
    const [perps, spot, venues] = await Promise.allSettled([loadPerps(''), loadSpot(), loadVenues()]);
    const { names, results } =
      venues.status === 'fulfilled' ? venues.value : { names: ['Other venues'], results: [venues] };
    return joinLists(['Perpetuals', 'Spot', ...names], [perps, spot, ...results]);
  }

  /** Only the perpetuals of Hyperliquid itself. One request, instead of one for each venue. */
  async loadOwnPerps(signal?: AbortSignal): Promise<MarketQuote[]> {
    const [meta, stats] = await ask<[{ universe: RawPerp[] }, RawStats[]]>({ type: 'metaAndAssetCtxs' }, signal);
    return readPerps(meta.universe, stats);
  }

  /** Price and numbers of the day, about once a second. */
  followQuote(market: Market, onQuote: (quote: Quote) => void): () => void {
    return this.stream.subscribe<{ ctx: RawStats }>({ type: 'activeAssetCtx', coin: market.symbol }, ({ ctx }) =>
      onQuote(readQuote(ctx)),
    );
  }

  /** Hyperliquid's own `1M` is always 30 days, and its `1w` starts on Thursdays. So both are joined from days here. */
  async loadCandles(market: Market, interval: Interval, range: CandleRange, signal?: AbortSignal): Promise<Candle[]> {
    if (!isCalendarInterval(interval)) return this.requestCandles(market, interval, range, signal);
    const from = startOfPeriod(Math.max(range.from, 0), interval);
    return joinDays(await this.requestCandles(market, '1d', { ...range, from }, signal), interval);
  }

  followCandles(market: Market, interval: Interval, onCandle: (candle: Candle) => void): () => void {
    if (isCalendarInterval(interval)) return this.followPeriod(market, interval, onCandle);
    return this.stream.subscribe<RawCandle>({ type: 'candle', coin: market.symbol, interval }, (raw) =>
      onCandle(readCandle(raw)),
    );
  }

  onStatus(listener: (status: FeedStatus) => void): () => void {
    return this.stream.onStatus(listener);
  }

  private async requestCandles(market: Market, interval: Interval, { from, to }: CandleRange, signal?: AbortSignal) {
    const req = { coin: market.symbol, interval, startTime: Math.max(from, 0), ...(to ? { endTime: to } : {}) };
    const raw = await ask<RawCandle[] | null>({ type: 'candleSnapshot', req }, signal);
    return (raw ?? []).map(readCandle);
  }

  /** The stream sends only today, so the days before it in this week or month are loaded, and again after each drop. */
  private followPeriod(market: Market, interval: CalendarInterval, onCandle: (candle: Candle) => void): () => void {
    const days = new Map<number, Candle>();
    let request = new AbortController();
    let isComplete = false;
    const send = () => {
      const newest = joinDays(
        [...days.values()].sort((a, b) => a.time - b.time),
        interval,
      ).at(-1);
      if (isComplete && newest) onCandle(newest);
    };
    const loadDays = async ({ signal }: AbortController) => {
      const from = startOfPeriod(Date.now(), interval);
      const loaded = await this.requestCandles(market, '1d', { from }, signal);
      if (signal.aborted) return;
      for (const day of loaded) if (!days.has(day.time)) days.set(day.time, day);
      isComplete = true;
      send();
    };
    const stopStatus = this.stream.onStatus((status) => {
      request.abort();
      isComplete = false;
      if (status !== 'live') return;
      days.clear();
      request = new AbortController();
      const { signal } = request;
      loadDays(request).catch((error) => {
        if (!signal.aborted) console.error(`The days of this ${interval} did not load:`, error);
      });
    });
    const stopCandles = this.stream.subscribe<RawCandle>(
      { type: 'candle', coin: market.symbol, interval: '1d' },
      (raw) => {
        const day = readCandle(raw);
        days.set(day.time, day);
        send();
      },
    );
    return () => {
      request.abort();
      stopStatus();
      stopCandles();
    };
  }
}
