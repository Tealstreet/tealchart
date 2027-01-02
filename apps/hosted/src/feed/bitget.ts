/** Bitget's public market data, from the browser and without a key: https://www.bitget.com/api-doc/common/intro */
import type {
  Candle,
  CandleRange,
  FeedConnector,
  FeedStatus,
  Interval,
  Listing,
  Market,
  MarketQuote,
  Quote,
} from './types';
import { ask, FeedError } from './ask';
import { LENGTHS } from './intervals';
import { joinLists } from './join-lists';
import { LiveSocket } from './live-socket';

const NAME = 'Bitget';
const API = 'https://api.bitget.com/api/v2';
const DAY = LENGTHS['1d'];
/** The most candles of one answer. */
const PAGE = 200;
/** For a perpetual, an answer also ends after this time, except for candles of a month. */
const LONGEST_PERP_PAGE = 90 * DAY;
/** Bitget answers 20 questions in a second. */
const PAGES_AT_ONCE = 6;
/** A message may have 4,096 bytes, and a channel takes about 75. */
const CHANNELS_IN_MESSAGE = 40;

/** Those with `utc` start at midnight UTC. Bitget's others of six hours and longer go by the time of Hong Kong. */
const PERP_BARS: Partial<Record<Interval, string>> = {
  '1m': '1m',
  '3m': '3m',
  '5m': '5m',
  '15m': '15m',
  '30m': '30m',
  '1h': '1H',
  '4h': '4H',
  '6h': '6Hutc',
  '12h': '12Hutc',
  '1d': '1Dutc',
  '3d': '3Dutc',
  '1w': '1Wutc',
  '1M': '1Mutc',
};
/** The same have other names for spot over HTTP, but not over the WebSocket. */
const SPOT_BARS: typeof PERP_BARS = {
  ...PERP_BARS,
  '1m': '1min',
  '3m': '3min',
  '5m': '5min',
  '15m': '15min',
  '30m': '30min',
  '1h': '1h',
  '4h': '4h',
};

const FUTURES = ['USDT-FUTURES', 'USDC-FUTURES'] as const;
type InstrumentType = 'SPOT' | (typeof FUTURES)[number];

export interface BitgetContract {
  symbol: string;
  baseCoin: string;
  quoteCoin: string;
  pricePlace: string;
  symbolStatus: string;
}
export interface BitgetPair {
  symbol: string;
  baseCoin: string;
  quoteCoin: string;
  pricePrecision: string;
  status: string;
  areaSymbol: string;
}
export interface BitgetTicker {
  symbol: string;
  lastPr: string;
  /** As a part of one: -0.05 is -5%. */
  change24h: string;
  quoteVolume: string;
  /** Only over HTTP. */
  usdtVolume?: string;
}
/** Time, open, high, low, close, volume in the coin, and more that is not needed. */
export type BitgetCandle = [string, string, string, string, string, string, ...string[]];

interface Channel {
  instType: InstrumentType;
  channel: string;
  instId: string;
}

/** Contracts in USDC all have a name such as `BTCPERP`, and no others do. */
const typeOf = ({ kind, symbol }: Market): InstrumentType =>
  kind === 'spot' ? 'SPOT' : symbol.endsWith('PERP') ? 'USDC-FUTURES' : 'USDT-FUTURES';

function readQuote(ticker: BitgetTicker, dollars = 1): Quote {
  return {
    price: Number(ticker.lastPr) || NaN,
    dayChangePercent: Number(ticker.change24h) * 100,
    dayVolumeUsd: (Number(ticker.quoteVolume) || 0) * dollars,
  };
}

/**
 * A token of a share, such as `rGOOG`. Bitget gives it the volume of the real share at its stock exchange, which is more
 * than that of BTC here. How much is traded in the token itself is not known.
 */
const isShare = ({ baseCoin, areaSymbol }: BitgetPair) => areaSymbol === 'yes' && /^r[A-Z]/.test(baseCoin);

/** By symbol, what a unit of the currency is worth in which a volume is counted. NaN for a volume that says nothing. */
export function readDollars(tickers: BitgetTicker[], pairs: BitgetPair[] = []): Map<string, number> {
  const dollars = new Map(
    tickers.map(({ symbol, quoteVolume, usdtVolume }) => [
      symbol,
      Number(quoteVolume) > 0 && usdtVolume ? Number(usdtVolume) / Number(quoteVolume) : 1,
    ]),
  );
  for (const pair of pairs) if (isShare(pair)) dollars.set(pair.symbol, NaN);
  return dollars;
}

type Described = Pick<Market, 'id' | 'symbol' | 'name' | 'kind' | 'priceDecimals'>;

/** Spot and perpetual can have the same symbol at Bitget, so it cannot be the name of a market here. */
export const describeContract = ({ symbol, baseCoin, quoteCoin, pricePlace }: BitgetContract): Described => ({
  id: `${baseCoin}-${quoteCoin}-PERP`,
  symbol,
  name: `${baseCoin}/${quoteCoin}`,
  kind: 'perp',
  priceDecimals: Number(pricePlace),
});
export const describePair = ({ symbol, baseCoin, quoteCoin, pricePrecision }: BitgetPair): Described => ({
  id: `${baseCoin}-${quoteCoin}`,
  symbol,
  name: `${baseCoin}/${quoteCoin}`,
  kind: 'spot',
  priceDecimals: Number(pricePrecision),
});

export function joinTickers(
  markets: Described[],
  tickers: BitgetTicker[],
  dollars = readDollars(tickers),
): MarketQuote[] {
  const tickerOf = new Map(tickers.map((ticker) => [ticker.symbol, ticker]));
  return markets.flatMap((market) => {
    const ticker = tickerOf.get(market.symbol);
    return ticker ? { exchange: 'BITGET', ...market, ...readQuote(ticker, dollars.get(market.symbol)) } : [];
  });
}

export function readCandle(raw: BitgetCandle): Candle {
  const [time, open, high, low, close, volume] = raw.map(Number);
  return { time, open, high, low, close, volume };
}

/** Bitget can send an error of its own with HTTP 200. */
async function askBitget<T>(path: string, signal?: AbortSignal): Promise<T[]> {
  const answer = await ask<{ code: string; msg: string; data: T[] | null }>({
    name: NAME,
    url: `${API}/${path}`,
    signal,
  });
  if (answer.code !== '00000') throw new FeedError(`${NAME} answered: ${answer.msg}`);
  return answer.data ?? [];
}

const keyOf = ({ instType, channel, instId }: Channel) => `${instType} ${channel} ${instId}`;

export class BitgetConnector implements FeedConnector {
  /** By symbol, for quotes over the WebSocket, which come without a volume in dollars. */
  private dollars = new Map<string, number>();
  private socket = new LiveSocket<Channel>({
    url: 'wss://ws.bitget.com/v2/ws/public',
    keyOf,
    change(op, channels) {
      const messages: string[] = [];
      for (let start = 0; start < channels.length; start += CHANNELS_IN_MESSAGE)
        messages.push(JSON.stringify({ op, args: channels.slice(start, start + CHANNELS_IN_MESSAGE) }));
      return messages;
    },
    ping: 'ping',
    read(text) {
      if (text === 'pong') return 'alive';
      const { event, arg, data, msg } = JSON.parse(text);
      if (event === 'error') console.error(`${NAME} refused a subscription: ${msg}`);
      return data ? { key: keyOf(arg), data } : undefined;
    },
  });

  async loadMarkets(signal?: AbortSignal): Promise<Listing> {
    const loadFutures = async (type: (typeof FUTURES)[number]) => {
      const [contracts, tickers] = await Promise.all([
        askBitget<BitgetContract>(`mix/market/contracts?productType=${type}`, signal),
        askBitget<BitgetTicker>(`mix/market/tickers?productType=${type}`, signal),
      ]);
      return joinTickers(
        contracts.filter(({ symbolStatus }) => symbolStatus === 'normal').map(describeContract),
        tickers,
      );
    };
    const loadSpot = async () => {
      const [pairs, tickers] = await Promise.all([
        askBitget<BitgetPair>('spot/public/symbols', signal),
        askBitget<BitgetTicker>('spot/market/tickers', signal),
      ]);
      this.dollars = readDollars(tickers, pairs);
      return joinTickers(pairs.filter(({ status }) => status === 'online').map(describePair), tickers, this.dollars);
    };
    const names = ['Perpetuals in USDT', 'Perpetuals in USDC', 'Spot'];
    return joinLists(names, await Promise.allSettled([...FUTURES.map(loadFutures), loadSpot()]));
  }

  /**
   * One address has the newest candles, with the one that is still running, and another one all that have ended. An answer
   * can be shorter than asked for, so only an empty one means that there is nothing older.
   */
  async loadCandles(market: Market, interval: Interval, { from, to }: CandleRange, signal?: AbortSignal) {
    const isSpot = market.kind === 'spot';
    const path = isSpot ? 'spot/market' : 'mix/market';
    const bar = (isSpot ? SPOT_BARS : PERP_BARS)[interval];
    const query = `symbol=${market.symbol}&granularity=${bar}&limit=${PAGE}${isSpot ? '' : `&productType=${typeOf(market)}`}`;
    const load = async (rest: string) => (await askBitget<BitgetCandle>(`${path}/${rest}`, signal)).map(readCandle);

    const length = LENGTHS[interval];
    const pageLength = isSpot || interval === '1M' ? PAGE * length : Math.min(PAGE * length, LONGEST_PERP_PAGE);
    const found = new Map<number, Candle>();
    const keep = (candles: Candle[]) => candles.forEach((candle) => found.set(candle.time, candle));

    // `endTime` is the end of the last candle, and not its start.
    let end = to === undefined ? undefined : to + length;
    if (end === undefined) {
      const newest = await load(`candles?${query}`);
      if (!newest.length) return [];
      keep(newest);
      end = newest[0].time;
    }
    while (end > from) {
      const ends = Array.from({ length: PAGES_AT_ONCE }, (_, page) => end! - page * pageLength).filter(
        (time) => time > from,
      );
      const pages = await Promise.all(ends.map((time) => load(`history-candles?${query}&endTime=${time}`)));
      pages.forEach(keep);
      if (!pages.at(-1)!.length) break;
      end = ends.at(-1)! - pageLength;
    }
    return [...found.values()]
      .filter(({ time }) => time >= from && (to === undefined || time <= to))
      .sort((a, b) => a.time - b.time);
  }

  followCandles(market: Market, interval: Interval, onCandle: (candle: Candle) => void): () => void {
    const channel = { instType: typeOf(market), channel: `candle${PERP_BARS[interval]}`, instId: market.symbol };
    return this.socket.subscribe<BitgetCandle[]>(channel, (candles) =>
      candles.forEach((raw) => onCandle(readCandle(raw))),
    );
  }

  followQuote(market: Market, onQuote: (quote: Quote) => void): () => void {
    const channel = { instType: typeOf(market), channel: 'ticker', instId: market.symbol };
    const dollars = market.kind === 'spot' ? this.dollars.get(market.symbol) : 1;
    return this.socket.subscribe<BitgetTicker[]>(channel, ([ticker]) => onQuote(readQuote(ticker, dollars)));
  }

  onStatus(listener: (status: FeedStatus) => void): () => void {
    return this.socket.onStatus(listener);
  }
}
