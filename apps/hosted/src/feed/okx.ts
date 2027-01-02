/** OKX's public market data, from the browser and without a key: https://www.okx.com/docs-v5/en/ */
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
import { joinLists } from './join-lists';
import { LiveSocket } from './live-socket';

const NAME = 'OKX';
const API = 'https://www.okx.com/api/v5';
const MOST_CANDLES = 300;

/** Those with `utc` start at midnight UTC. OKX's others of six hours and longer go by the time of Hong Kong. */
export const BARS: Partial<Record<Interval, string>> = {
  '1m': '1m',
  '3m': '3m',
  '5m': '5m',
  '15m': '15m',
  '30m': '30m',
  '1h': '1H',
  '2h': '2H',
  '4h': '4H',
  '6h': '6Hutc',
  '12h': '12Hutc',
  '1d': '1Dutc',
  '3d': '3Dutc',
  '1w': '1Wutc',
  '1M': '1Mutc',
};

export interface OkxInstrument {
  instId: string;
  tickSz: string;
  state: string;
}
export interface OkxTicker {
  instId: string;
  last: string;
  open24h: string;
  /** In the coin for a perpetual, and in the quote currency for a spot pair. */
  volCcy24h: string;
}
/** Time, open, high, low, close, and then the volume: in contracts for a perpetual, in the coin for a spot pair. */
export type OkxCandle = [string, string, string, string, string, string, string, ...string[]];

interface Channel {
  channel: string;
  instId: string;
}

const isDollar = (currency: string) => /^USD/.test(currency);
const decimalsOf = (step: string) => step.split('.')[1]?.replace(/0+$/, '').length ?? 0;

/** What one unit of a currency is worth in dollars, or NaN. */
function dollarsFor(currency: string, prices: Map<string, number>): number {
  if (isDollar(currency)) return 1;
  // Coins have a price in dollars. For euros and the like, it is the other way round.
  return (
    prices.get(`${currency}-USDT`) ?? 1 / (prices.get(`USDT-${currency}`) ?? prices.get(`USDC-${currency}`) ?? NaN)
  );
}

export function readQuote(ticker: OkxTicker, kind: Market['kind'], dollars: Map<string, number>): Quote {
  const price = Number(ticker.last) || NaN;
  const volume = Number(ticker.volCcy24h);
  const currency = ticker.instId.split('-')[1];
  return {
    price,
    dayChangePercent: Number(ticker.open24h) > 0 ? (price / Number(ticker.open24h) - 1) * 100 : NaN,
    dayVolumeUsd: (kind === 'perp' ? volume * price : volume * dollarsFor(currency, dollars)) || 0,
  };
}

export const readPrices = (tickers: OkxTicker[]) => new Map(tickers.map(({ instId, last }) => [instId, Number(last)]));

export function readMarkets(kind: Market['kind'], instruments: OkxInstrument[], tickers: OkxTicker[]): MarketQuote[] {
  const prices = readPrices(tickers);
  const tickerOf = new Map(tickers.map((ticker) => [ticker.instId, ticker]));
  return instruments.flatMap(({ instId, tickSz, state }) => {
    const ticker = tickerOf.get(instId);
    if (state !== 'live' || !ticker) return [];
    const [base, quote] = instId.split('-');
    return {
      exchange: 'OKX',
      id: instId,
      symbol: instId,
      name: `${base}/${quote}`,
      kind,
      priceDecimals: decimalsOf(tickSz),
      ...readQuote(ticker, kind, prices),
    };
  });
}

export function readCandle(raw: OkxCandle, kind: Market['kind']): Candle {
  const [time, open, high, low, close] = raw.map(Number);
  return { time, open, high, low, close, volume: Number(raw[kind === 'perp' ? 6 : 5]) };
}

/** OKX sends its own errors with HTTP 200. */
async function askOkx<T>(path: string, signal?: AbortSignal): Promise<T[]> {
  const { code, msg, data } = await ask<{ code: string; msg: string; data: T[] }>({ name: NAME, url: `${API}/${path}`, signal }); // prettier-ignore
  if (code !== '0') throw new FeedError(`${NAME} answered: ${msg}`);
  return data;
}

const keyOf = ({ channel, instId }: Channel) => `${channel} ${instId}`;

const createSocket = (path: string) =>
  new LiveSocket<Channel>({
    url: `wss://ws.okx.com/ws/v5/${path}`,
    keyOf,
    change: (op, args) => [JSON.stringify({ op, args })],
    ping: 'ping',
    read(text) {
      if (text === 'pong') return 'alive';
      const { event, arg, data, msg } = JSON.parse(text);
      if (event === 'error') console.error(`${NAME} refused a subscription: ${msg}`);
      return data ? { key: keyOf(arg), data } : undefined;
    },
  });

export class OkxConnector implements FeedConnector {
  /** OKX has candles and prices at two addresses. Each one connects only when it is needed. */
  private candles = createSocket('business');
  private quotes = createSocket('public');
  /** In dollars, of the currencies in which spot pairs are counted. */
  private dollars = new Map<string, number>();

  async loadMarkets(signal?: AbortSignal): Promise<Listing> {
    const load = async (kind: Market['kind']) => {
      const query = `instType=${kind === 'perp' ? 'SWAP' : 'SPOT'}`;
      const [instruments, tickers] = await Promise.all([
        askOkx<OkxInstrument>(`public/instruments?${query}`, signal),
        askOkx<OkxTicker>(`market/tickers?${query}`, signal),
      ]);
      if (kind === 'spot') this.dollars = readPrices(tickers);
      return readMarkets(kind, instruments, tickers);
    };
    return joinLists(['Perpetuals', 'Spot'], await Promise.allSettled([load('perp'), load('spot')]));
  }

  async loadCandles(market: Market, interval: Interval, { from, to }: CandleRange, signal?: AbortSignal) {
    const candles: Candle[] = [];
    // `after` asks for what is older than a time, newest first.
    let after = to === undefined ? '' : `&after=${to + 1}`;
    for (;;) {
      const query = `instId=${market.symbol}&bar=${BARS[interval]}&limit=${MOST_CANDLES}${after}`;
      const page = await askOkx<OkxCandle>(`market/history-candles?${query}`, signal);
      candles.push(...page.map((raw) => readCandle(raw, market.kind)));
      const oldest = candles.at(-1)?.time;
      if (page.length < MOST_CANDLES || oldest === undefined || oldest <= from) break;
      after = `&after=${oldest}`;
    }
    return candles.filter(({ time }) => time >= from).reverse();
  }

  followCandles(market: Market, interval: Interval, onCandle: (candle: Candle) => void): () => void {
    const channel = { channel: `candle${BARS[interval]}`, instId: market.symbol };
    return this.candles.subscribe<OkxCandle[]>(channel, (candles) => {
      for (const raw of candles) onCandle(readCandle(raw, market.kind));
    });
  }

  followQuote(market: Market, onQuote: (quote: Quote) => void): () => void {
    return this.quotes.subscribe<OkxTicker[]>({ channel: 'tickers', instId: market.symbol }, ([ticker]) =>
      onQuote(readQuote(ticker, market.kind, this.dollars)),
    );
  }

  onStatus(listener: (status: FeedStatus) => void, of: 'candles' | 'quotes' = 'candles'): () => void {
    return this[of].onStatus(listener);
  }
}
