import { expect, test } from 'vitest';
import { joinLists, priceDecimals, readPerps, readSpot } from './hyperliquid';

const stats = (markPx: string, midPx: string | null = markPx, coin?: string) => ({
  coin,
  markPx,
  midPx,
  prevDayPx: '100',
  dayNtlVlm: '1000',
});

test('a price has five digits, and never more decimals than the market allows', () => {
  expect(priceDecimals(47_378, 5, 'perp')).toBe(0);
  expect(priceDecimals(2_512.3, 4, 'perp')).toBe(1);
  expect(priceDecimals(386.65, 3, 'perp')).toBe(2);
  expect(priceDecimals(0.012345, 0, 'perp')).toBe(6);
  expect(priceDecimals(0.0000123, 0, 'spot')).toBe(8);
  expect(priceDecimals(123_456, 5, 'perp')).toBe(0);
  expect(priceDecimals(NaN, 2, 'perp')).toBe(4);
});

test('perpetuals leave out delisted markets and keep the venue apart', () => {
  const universe = [
    { name: 'BTC', szDecimals: 5 },
    { name: 'OLD', szDecimals: 1, isDelisted: true },
    { name: 'xyz:TSLA', szDecimals: 3 },
  ];
  const markets = readPerps(universe, [stats('110'), stats('1'), stats('90', null)]);
  expect(markets.map(({ id, symbol, name, venue }) => [id, symbol, name, venue])).toEqual([
    ['BTC', 'BTC', 'BTC', undefined],
    ['xyz.TSLA', 'xyz:TSLA', 'TSLA', 'xyz'],
  ]);
  expect(markets[0].dayChangePercent).toBeCloseTo(10);
  expect(markets[1].price, 'nobody quotes it').toBeNaN();
});

test('spot pairs get the names of their tokens, and their own numbers', () => {
  const tokens = [
    { name: 'USDC', index: 0, szDecimals: 8 },
    { name: 'HYPE', index: 150, szDecimals: 2 },
  ];
  const universe = [{ name: '@107', tokens: [150, 0] as [number, number] }];
  const [market] = readSpot(universe, tokens, [stats('9', '9', '@1'), stats('25', '25', '@107')]);
  expect(market).toMatchObject({
    exchange: 'HYPERLIQUID',
    id: 'HYPE/USDC',
    symbol: '@107',
    price: 25,
    priceDecimals: 3,
  });
});

test('a list that did not load is named, and the others stay', () => {
  const markets = readPerps([{ name: 'BTC', szDecimals: 5 }], [stats('110')]);
  const results: PromiseSettledResult<typeof markets>[] = [
    { status: 'fulfilled', value: markets },
    { status: 'rejected', reason: new Error('HTTP 500.') },
  ];
  expect(joinLists(['Perpetuals', 'xyz'], results)).toEqual({ markets, problems: ['xyz did not load. HTTP 500.'] });
});
