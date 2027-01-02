import { afterEach, expect, test, vi } from 'vitest';
import recorded from '../../test/recorded/bitget.json';
import {
  BitgetConnector,
  describeContract,
  describePair,
  joinTickers,
  readCandle,
  readDollars,
  type BitgetCandle,
} from './bitget';
import { LENGTHS } from './intervals';

const [perp] = joinTickers(recorded.contracts.data.map(describeContract), recorded.tickers.data);
const [inUsdc] = joinTickers(recorded.usdcContracts.data.map(describeContract), recorded.usdcTickers.data);
const dollars = readDollars(recorded.spotTickers.data, recorded.pairs.data);
const spot = joinTickers(recorded.pairs.data.map(describePair), recorded.spotTickers.data, dollars);
const pair = (id: string) => spot.find((market) => market.id === id)!;
const DAY = LENGTHS['1d'];

/** Answers like Bitget: at most `limit`, for perpetuals 90 days, and without the running candle except at `candles`. */
function answerCandles(length: number, now: number, first = 0) {
  const questions: URL[] = [];
  vi.stubGlobal('fetch', async (address: string) => {
    const url = new URL(address);
    questions.push(url);
    const isHistory = url.pathname.endsWith('/history-candles');
    const end = Number(url.searchParams.get('endTime') ?? now);
    const running = Math.floor(end / length) * length;
    const newest = isHistory ? running - length : running;
    const rows = Math.min(
      Number(url.searchParams.get('limit')),
      url.pathname.includes('/mix/') ? (90 * DAY) / length : Infinity,
    );
    const data = [];
    for (let time = newest; time >= first && data.length < rows; time -= length)
      data.unshift([`${time}`, '1', '2', '0.5', '1.5', '10', '11']);
    return Response.json({ code: '00000', msg: 'success', data });
  });
  return questions;
}

afterEach(() => vi.unstubAllGlobals());

test('spot and perpetual with the same symbol are two markets', () => {
  expect(perp).toMatchObject({
    exchange: 'BITGET',
    id: 'BTC-USDT-PERP',
    symbol: 'BTCUSDT',
    kind: 'perp',
    priceDecimals: 1,
  });
  expect(pair('BTC-USDT')).toMatchObject({ symbol: 'BTCUSDT', name: 'BTC/USDT', kind: 'spot', priceDecimals: 2 });
  expect(inUsdc).toMatchObject({ id: 'BTC-USDC-PERP', symbol: 'BTCPERP', name: 'BTC/USDC' });
});

test('the volume is in dollars, also for a pair in bitcoin, and the change in percent', () => {
  const ticker = recorded.spotTickers.data.find(({ symbol }) => symbol === 'ETHBTC')!;
  expect(pair('ETH-BTC').dayVolumeUsd).toBeCloseTo(Number(ticker.usdtVolume));
  expect(pair('ETH-BTC').dayVolumeUsd).toBeGreaterThan(1_000 * Number(ticker.quoteVolume));
  expect(pair('ETH-BTC').dayChangePercent).toBeCloseTo(Number(ticker.change24h) * 100);
});

test('the token of a share has a price, but not the volume of the real share', () => {
  const ticker = recorded.spotTickers.data.find(({ symbol }) => symbol === 'RGOOGUSDT')!;
  expect(pair('rGOOG-USDT').price).toBe(Number(ticker.lastPr));
  expect(pair('rGOOG-USDT').dayVolumeUsd).toBeNaN();
});

test('a candle is read in the order of Bitget', () => {
  const raw = recorded.candles.data[0] as BitgetCandle;
  const [time, open, high, low, close, volume] = raw.map(Number);
  expect(readCandle(raw)).toEqual({ time, open, high, low, close, volume });
  expect(high).toBeGreaterThanOrEqual(Math.max(open, close));
});

test.each(['1h', '1d', '1w'] as const)(
  'candles of %s come without a gap, with the one that is running',
  async (interval) => {
    const length = LENGTHS[interval];
    const now = 5_000 * length + length / 2;
    const questions = answerCandles(length, now);
    const candles = await new BitgetConnector().loadCandles(perp, interval, { from: 4_700 * length });
    expect(candles.map(({ time }) => time / length)).toEqual(Array.from({ length: 301 }, (_, index) => 4_700 + index));
    expect(questions[0].searchParams.has('endTime'), 'the clock of the device can be wrong').toBe(false);
  },
);

test('a market that began only now needs few questions', async () => {
  const questions = answerCandles(DAY, 1_000 * DAY + 1, 990 * DAY);
  const candles = await new BitgetConnector().loadCandles(perp, '1d', { from: 1 });
  expect(candles).toHaveLength(11);
  expect(questions.length).toBeLessThanOrEqual(7);
});

test('a range with an end includes the candle at its end', async () => {
  answerCandles(3_600_000, 1_000 * 3_600_000);
  const range = { from: 10 * 3_600_000, to: 12 * 3_600_000 };
  const candles = await new BitgetConnector().loadCandles(pair('BTC-USDT'), '1h', range);
  expect(candles.map(({ time }) => time / 3_600_000)).toEqual([10, 11, 12]);
});
