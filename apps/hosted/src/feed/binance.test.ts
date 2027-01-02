import { afterEach, expect, test, vi } from 'vitest';
import recorded from '../../test/recorded/binance.json';
import { BinanceConnector, readCandle, readMarkets, type BinanceCandle } from './binance';

const markets = readMarkets(recorded.info.symbols, recorded.tickers);
const market = (id: string) => markets.find((entry) => entry.id === id)!;
const ticker = (symbol: string) => recorded.tickers.find((entry) => entry.symbol === symbol)!;

afterEach(() => vi.unstubAllGlobals());

test('markets have their steps, and a volume in dollars whatever they are counted in', () => {
  expect(market('BTC-USDT')).toMatchObject({ exchange: 'BINANCE', name: 'BTC/USDT', kind: 'spot', priceDecimals: 2 });
  expect(market('ETH-BTC').priceDecimals).toBe(5);
  const bitcoin = Number(ticker('BTCUSDT').lastPrice);
  expect(market('ETH-BTC').dayVolumeUsd).toBeCloseTo(Number(ticker('ETHBTC').quoteVolume) * bitcoin);
  const liras = Number(ticker('USDTTRY').lastPrice);
  expect(market('BTC-TRY').dayVolumeUsd).toBeCloseTo(Number(ticker('BTCTRY').quoteVolume) / liras);
});

test('a candle is read in the order of Binance', () => {
  const raw = recorded.candles[0] as unknown as BinanceCandle;
  expect(readCandle(raw)).toEqual({
    time: raw[0],
    open: Number(raw[1]),
    high: Number(raw[2]),
    low: Number(raw[3]),
    close: Number(raw[4]),
    volume: Number(raw[5]),
  });
});

test('more candles than one answer has come without a gap', async () => {
  const MINUTE = 60_000;
  const questions: URLSearchParams[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    const query = new URL(url).searchParams;
    questions.push(query);
    const first = Math.ceil(Number(query.get('startTime')) / MINUTE);
    const last = Math.min(
      5_000,
      Number(query.get('endTime') ?? Infinity) / MINUTE,
      first + Number(query.get('limit')) - 1,
    );
    const rows = Array.from({ length: Math.max(last - first + 1, 0) }, (_, index) => [
      (first + index) * MINUTE,
      '1',
      '2',
      '0.5',
      '1.5',
      '10',
    ]);
    return Response.json(rows);
  });
  const load = (range: { from: number; to?: number }) =>
    new BinanceConnector().loadCandles(market('BTC-USDT'), '1m', range);
  const candles = await load({ from: 2_500 * MINUTE });
  expect(candles.map(({ time }) => time / MINUTE)).toEqual(Array.from({ length: 2_501 }, (_, index) => 2_500 + index));
  expect(questions).toHaveLength(3);
  expect((await load({ from: 10 * MINUTE, to: 12 * MINUTE })).map(({ time }) => time / MINUTE)).toEqual([10, 11, 12]);
});
