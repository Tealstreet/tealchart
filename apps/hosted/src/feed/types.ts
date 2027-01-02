/** What the app needs from an exchange. Everything else in the app knows only this file, never an exchange. */

export type Interval =
  | '1m'
  | '3m'
  | '5m'
  | '15m'
  | '30m'
  | '1h'
  | '2h'
  | '4h'
  | '6h'
  | '8h'
  | '12h'
  | '1d'
  | '3d'
  | '1w'
  | '1M';

export interface Market {
  /** The `id` of its `ExchangeFeed`. */
  exchange: string;
  /** Names the market at this exchange in saved drawings and settings, so it must never change. Without a colon. */
  id: string;
  /** What the exchange calls it in requests. */
  symbol: string;
  name: string;
  kind: 'perp' | 'spot';
  /** Who runs the market, when it is not the exchange itself. */
  venue?: string;
  priceDecimals: number;
}

export interface Quote {
  /** NaN when nobody quotes the market. */
  price: number;
  dayChangePercent: number;
  /** NaN when the exchange does not say how much was traded. */
  dayVolumeUsd: number;
}

export type MarketQuote = Market & Quote;

export interface Listing {
  markets: MarketQuote[];
  /** Why some markets are missing. Without one, a market that is not in the list does not exist. */
  problems: string[];
}

export interface Candle {
  /** When the candle opened, in milliseconds. */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface CandleRange {
  from: number;
  /** Left out for "until now": a device whose clock is behind would otherwise miss the newest candles. */
  to?: number;
}

/** `live` only while data arrives. An open connection that stays silent counts as `reconnecting`. */
export type FeedStatus = 'connecting' | 'live' | 'reconnecting';

/** Talks to one exchange. */
export interface FeedConnector {
  /** Fails only if it has no market at all. */
  loadMarkets(signal?: AbortSignal): Promise<Listing>;
  /** Oldest first. */
  loadCandles(market: Market, interval: Interval, range: CandleRange, signal?: AbortSignal): Promise<Candle[]>;
  /** Calls back with the whole candle each time it changes. What happens while disconnected is not sent later. */
  followCandles(market: Market, interval: Interval, onCandle: (candle: Candle) => void): () => void;
  /** Price and numbers of the day, each time they change. */
  followQuote(market: Market, onQuote: (quote: Quote) => void): () => void;
  /** Calls back at once, and then whenever the status changes. Candles and quotes can have connections of their own. */
  onStatus(listener: (status: FeedStatus) => void, of?: 'candles' | 'quotes'): () => void;
}

export interface ExchangeFeed extends FeedConnector {
  readonly id: string;
  readonly name: string;
  readonly intervals: readonly Interval[];
}
