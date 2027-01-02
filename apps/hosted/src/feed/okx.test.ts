import { afterEach, expect, test, vi } from 'vitest';
import recorded from '../../test/recorded/okx.json';
import { OkxConnector, readCandle, readMarkets, type OkxCandle } from './okx';

const byId = (markets: ReturnType<typeof readMarkets>, id: string) => markets.find((market) => market.id === id)!;
const perp = readMarkets('perp', recorded.perpInstruments.data, recorded.perpTickers.data);
const spot = readMarkets('spot', recorded.spotInstruments.data, recorded.spotTickers.data);

/** Answers questions about candles like OKX: newest first, at most `limit`, and only older than `after`. */
function answerCandles(length: number, newest: number) {
  const questions: URLSearchParams[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    const query = new URL(url).searchParams;
    questions.push(query);
    const after = Number(query.get('after') ?? Infinity);
    const data = [];
    for (let time = newest; time > 0 && data.length < Number(query.get('limit')); time -= length)
      if (time < after) data.push([`${time}`, '1', '2', '0.5', '1.5', '10', '11', '12', '1']);
    return Response.json({ code: '0', msg: '', data });
  });
  return questions;
}

afterEach(() => vi.unstubAllGlobals());

test('markets have their steps, and a volume in dollars whatever they are counted in', () => {
  expect(byId(perp, 'BTC-USDT-SWAP')).toMatchObject({
    exchange: 'OKX',
    name: 'BTC/USDT',
    kind: 'perp',
    priceDecimals: 1,
  });
  const ticker = recorded.perpTickers.data.find(({ instId }) => instId === 'BTC-USDT-SWAP')!;
  expect(byId(perp, 'BTC-USDT-SWAP').dayVolumeUsd).toBeCloseTo(Number(ticker.volCcy24h) * Number(ticker.last));
  const bitcoin = byId(spot, 'BTC-USDT').price;
  const inBitcoin = recorded.spotTickers.data.find(({ instId }) => instId === 'ETH-BTC')!;
  expect(byId(spot, 'ETH-BTC').dayVolumeUsd).toBeCloseTo(Number(inBitcoin.volCcy24h) * bitcoin);
  const dollarsInEuro = Number(recorded.spotTickers.data.find(({ instId }) => instId === 'USDT-EUR')!.last);
  const inEuro = recorded.spotTickers.data.find(({ instId }) => instId === 'BTC-EUR')!;
  expect(byId(spot, 'BTC-EUR').dayVolumeUsd).toBeCloseTo(Number(inEuro.volCcy24h) / dollarsInEuro);
  expect(byId(spot, 'PEPE-USDT').priceDecimals).toBeGreaterThan(8);
});

test('a candle has its volume in the coin, for perpetuals and for spot', () => {
  const [time, open, high, low, close, contracts, coins] = recorded.perpCandles.data[0];
  expect(Number(contracts)).toBeGreaterThan(Number(coins));
  expect(readCandle(recorded.perpCandles.data[0] as OkxCandle, 'perp')).toEqual({
    time: Number(time),
    open: Number(open),
    high: Number(high),
    low: Number(low),
    close: Number(close),
    volume: Number(coins),
  });
  expect(readCandle(recorded.spotCandles.data[0] as OkxCandle, 'spot').volume).toBe(
    Number(recorded.spotCandles.data[0][5]),
  );
});

test('candles come oldest first, without a gap between two answers', async () => {
  const MINUTE = 60_000;
  const questions = answerCandles(MINUTE, 10_000 * MINUTE);
  const candles = await new OkxConnector().loadCandles(byId(perp, 'BTC-USDT-SWAP'), '1m', { from: 9_300 * MINUTE });
  expect(questions).toHaveLength(3);
  expect(candles.map(({ time }) => time / MINUTE)).toEqual(Array.from({ length: 701 }, (_, index) => 9_300 + index));
});

test('a range with an end includes the candle at its end', async () => {
  answerCandles(3_600_000, 100 * 3_600_000);
  const range = { from: 10 * 3_600_000, to: 12 * 3_600_000 };
  const candles = await new OkxConnector().loadCandles(byId(perp, 'BTC-USDT-SWAP'), '1h', range);
  expect(candles.map(({ time }) => time / 3_600_000)).toEqual([10, 11, 12]);
});

test('errors say what OKX said, and a refused visitor learns why', async () => {
  const load = () => new OkxConnector().loadCandles(byId(perp, 'BTC-USDT-SWAP'), '1h', { from: 0 });
  vi.stubGlobal('fetch', async () => Response.json(recorded.unknownMarket));
  await expect(load()).rejects.toThrow("doesn't exist");
  vi.stubGlobal('fetch', async () => new Response('', { status: 451 }));
  await expect(load()).rejects.toThrow('OKX refuses your connection (HTTP 451). Exchanges do that in some countries.');
});
