/** Hyperliquid's public market data, from the browser and without a key. */
import type { Candle, CandleRange, ExchangeFeed, FeedStatus, Interval, Listing, Market, MarketQuote } from './types';
import { isCalendarInterval, joinDays, startOfPeriod, type CalendarInterval } from './calendar';
import { HyperliquidStream } from './hyperliquid-stream';

const INFO_URL = 'https://api.hyperliquid.xyz/info';
const TIMEOUT = 15_000;
/** Hyperliquid counts requests per minute, so a refused one is worth repeating for about that long. */
const WAITS_WHEN_REFUSED = [2_000, 5_000, 15_000, 30_000];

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

class FeedError extends Error {}

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(signal.reason);
    });
  });

async function askOnce(body: object, signal?: AbortSignal): Promise<Response> {
  const timeout = AbortSignal.timeout(TIMEOUT);
  try {
    return await fetch(INFO_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new FeedError(timeout.aborted ? 'Hyperliquid took too long to answer.' : 'Could not reach Hyperliquid.');
  }
}

async function ask<T>(body: object, signal?: AbortSignal): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const response = await askOnce(body, signal);
    if (response.ok) return (await response.json()) as T;
    if (response.status !== 429) throw new FeedError(`Hyperliquid answered with an error (HTTP ${response.status}).`);
    const pause = WAITS_WHEN_REFUSED[attempt];
    if (pause === undefined) throw new FeedError('Hyperliquid refuses more requests for now. Try again in a minute.');
    await wait(pause, signal);
  }
}

/** Hyperliquid allows five significant digits, and only so many decimals for the size step of the market. */
export function priceDecimals(price: number, sizeDecimals: number, kind: Market['kind']): number {
  const most = Math.max((kind === 'perp' ? 6 : 8) - sizeDecimals, 0);
  if (!(price > 0)) return most;
  return Math.min(Math.max(4 - Math.floor(Math.log10(price)), 0), most);
}

function readQuote(raw: RawStats): Pick<MarketQuote, 'price' | 'dayChangePercent' | 'dayVolumeUsd'> {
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

/** One list that did not load must not hide the others. */
export function joinLists(names: string[], results: PromiseSettledResult<MarketQuote[]>[]): Listing {
  return {
    markets: results.flatMap((result) => (result.status === 'fulfilled' ? result.value : [])),
    problems: results.flatMap((result, index) =>
      result.status === 'rejected'
        ? `${names[index]} did not load. ${result.reason instanceof Error ? result.reason.message : result.reason}`
        : [],
    ),
  };
}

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
  private stream = new HyperliquidStream();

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
    const loadOtherVenues = async () => {
      const venues = await ask<({ name: string } | null)[]>({ type: 'perpDexs' }, signal);
      const names = venues.flatMap((venue) => venue?.name ?? []);
      return joinLists(names, await Promise.allSettled(names.map(loadPerps)));
    };
    const [perps, others, spot] = await Promise.allSettled([loadPerps(''), loadOtherVenues(), loadSpot()]);
    const own = joinLists(['Perpetuals', 'Spot'], [perps, spot]);
    const venues = others.status === 'fulfilled' ? others.value : joinLists(['Other venues'], [others]);
    const markets = [...own.markets, ...venues.markets];
    const problems = [...own.problems, ...venues.problems];
    if (!markets.length && problems.length) throw new FeedError(problems[0]);
    return { markets, problems };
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
