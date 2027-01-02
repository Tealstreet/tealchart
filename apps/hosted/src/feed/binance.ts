/**
 * The public spot data of Binance, from the browser and without a key. It comes from the addresses that Binance has for
 * data only: https://developers.binance.com/docs/binance-spot-api-docs/faqs/market_data_only
 * They also answer visitors in countries where the exchange itself does not.
 */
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
import { ask } from './ask';
import { decimalsOf, dollarsFor } from './dollars';
import { LiveSocket } from './live-socket';

const NAME = 'Binance';
const API = 'https://data-api.binance.vision/api/v3';
const PAGE = 1_000;

export interface BinanceSymbol {
  symbol: string;
  baseAsset: string;
  quoteAsset: string;
  filters: { filterType: string; tickSize?: string }[];
}
export interface BinanceTicker {
  symbol: string;
  openPrice: string;
  lastPrice: string;
  quoteVolume: string;
}
/** Time, open, high, low, close, volume in the coin, and more that is not needed. */
export type BinanceCandle = [number, string, string, string, string, string, ...unknown[]];

/** The same numbers as in a ticker, as the WebSocket names them. */
interface LiveTicker {
  o: string;
  c: string;
  q: string;
}
interface LiveCandle {
  t: number;
  o: string;
  h: string;
  l: string;
  c: string;
  v: string;
}

function readQuote(last: string, open: string, volume: string, dollars: number): Quote {
  return {
    price: Number(last) || NaN,
    dayChangePercent: Number(open) > 0 ? (Number(last) / Number(open) - 1) * 100 : NaN,
    // NaN stays: the volume in a currency without a price in dollars is not known.
    dayVolumeUsd: Number(volume) * dollars,
  };
}

/** By the currency in which pairs are counted. */
export function readDollars(symbols: BinanceSymbol[], tickers: BinanceTicker[]): Map<string, number> {
  const prices = new Map(tickers.map(({ symbol, lastPrice }) => [symbol, Number(lastPrice)]));
  const currencies = new Set(symbols.map(({ quoteAsset }) => quoteAsset));
  return new Map([...currencies].map((name) => [name, dollarsFor(name, (base, quote) => prices.get(base + quote))]));
}

export function readMarkets(
  symbols: BinanceSymbol[],
  tickers: BinanceTicker[],
  dollars = readDollars(symbols, tickers),
): MarketQuote[] {
  const tickerOf = new Map(tickers.map((ticker) => [ticker.symbol, ticker]));
  return symbols.flatMap(({ symbol, baseAsset, quoteAsset, filters }) => {
    const ticker = tickerOf.get(symbol);
    if (!ticker) return [];
    return {
      exchange: 'BINANCE',
      id: `${baseAsset}-${quoteAsset}`,
      symbol,
      name: `${baseAsset}/${quoteAsset}`,
      kind: 'spot' as const,
      priceDecimals: decimalsOf(filters.find(({ filterType }) => filterType === 'PRICE_FILTER')?.tickSize ?? ''),
      ...readQuote(ticker.lastPrice, ticker.openPrice, ticker.quoteVolume, dollars.get(quoteAsset) ?? NaN),
    };
  });
}

export function readCandle(raw: BinanceCandle): Candle {
  const [time, open, high, low, close, volume] = raw.map(Number);
  return { time, open, high, low, close, volume };
}

export class BinanceConnector implements FeedConnector {
  private dollars = new Map<string, number>();
  private messages = 0;
  /** A channel is the name of a stream, such as `btcusdt@kline_1h`. */
  private socket = new LiveSocket<string>({
    url: 'wss://data-stream.binance.vision/ws',
    keyOf: (stream) => stream,
    change: (method, params) => [JSON.stringify({ method: method.toUpperCase(), params, id: ++this.messages })],
    // Gets an answer also when nobody trades. The pings of Binance itself never reach the page.
    ping: JSON.stringify({ method: 'LIST_SUBSCRIPTIONS', id: 0 }),
    read(text) {
      const { e: event, s: symbol, k: candle, error, ...rest } = JSON.parse(text);
      if (error) console.error(`${NAME} refused a subscription: ${error.msg}`);
      const name = symbol?.toLowerCase();
      if (event === 'kline') return { key: `${name}@kline_${candle.i}`, data: candle };
      return event === '24hrMiniTicker' ? { key: `${name}@miniTicker`, data: rest } : 'alive';
    },
  });

  async loadMarkets(signal?: AbortSignal): Promise<Listing> {
    const [{ symbols }, tickers] = await Promise.all([
      ask<{ symbols: BinanceSymbol[] }>({
        name: NAME,
        url: `${API}/exchangeInfo?permissions=SPOT&symbolStatus=TRADING&showPermissionSets=false`,
        signal,
      }),
      ask<BinanceTicker[]>({ name: NAME, url: `${API}/ticker/24hr?type=MINI`, signal }),
    ]);
    this.dollars = readDollars(symbols, tickers);
    return { markets: readMarkets(symbols, tickers, this.dollars), problems: [] };
  }

  async loadCandles(market: Market, interval: Interval, { from, to }: CandleRange, signal?: AbortSignal) {
    const candles: Candle[] = [];
    // An answer starts at `startTime` and has the oldest first.
    let start = Math.max(from, 0);
    for (;;) {
      const end = to === undefined ? '' : `&endTime=${to}`;
      const query = `symbol=${market.symbol}&interval=${interval}&limit=${PAGE}&startTime=${start}${end}`;
      const page = await ask<BinanceCandle[]>({ name: NAME, url: `${API}/klines?${query}`, signal });
      candles.push(...page.map(readCandle));
      if (page.length < PAGE) return candles;
      start = candles.at(-1)!.time + 1;
    }
  }

  followCandles(market: Market, interval: Interval, onCandle: (candle: Candle) => void): () => void {
    const stream = `${market.symbol.toLowerCase()}@kline_${interval}`;
    return this.socket.subscribe<LiveCandle>(stream, ({ t, o, h, l, c, v }) =>
      onCandle(readCandle([t, o, h, l, c, v])),
    );
  }

  followQuote(market: Market, onQuote: (quote: Quote) => void): () => void {
    const currency = market.id.slice(market.id.lastIndexOf('-') + 1);
    return this.socket.subscribe<LiveTicker>(`${market.symbol.toLowerCase()}@miniTicker`, ({ c, o, q }) =>
      onQuote(readQuote(c, o, q, this.dollars.get(currency) ?? NaN)),
    );
  }

  onStatus(listener: (status: FeedStatus) => void): () => void {
    return this.socket.onStatus(listener);
  }
}
