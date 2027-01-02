import { expect, test, vi } from 'vitest';
import type { ExchangeFeed, MarketQuote } from './types';
import { Exchanges } from './exchanges';

const quote = (exchange: string, id: string, dayVolumeUsd: number): MarketQuote => ({
  exchange,
  id,
  symbol: id,
  name: id,
  kind: 'perp',
  priceDecimals: 2,
  price: 1,
  dayChangePercent: 0,
  dayVolumeUsd,
});
const feed = (loadMarkets: () => Promise<MarketQuote[]>) => vi.fn(() => ({ loadMarkets }) as unknown as ExchangeFeed);

test('markets of all exchanges come in one list, the largest first', async () => {
  const exchanges = new Exchanges({
    A: feed(async () => [quote('A', 'BTC', 5), quote('A', 'ETH', 1)]),
    B: feed(async () => [quote('B', 'BTC', 3)]),
  });
  const { markets, problems } = await exchanges.loadMarkets();
  expect(markets.map((market) => exchanges.keyOf(market))).toEqual(['A:BTC', 'B:BTC', 'A:ETH']);
  expect(problems).toEqual([]);
});

test('an exchange that fails does not hide the others, and its markets are not called unknown', async () => {
  const exchanges = new Exchanges({
    A: feed(async () => [quote('A', 'BTC', 5)]),
    B: feed(() => Promise.reject(new Error('B is away.'))),
  });
  expect(await exchanges.loadMarkets()).toMatchObject({ markets: [{ id: 'BTC' }], problems: ['B is away.'] });
  expect(await exchanges.find('btc')).toMatchObject({ exchange: 'A' });
  await expect(exchanges.find('B:BTC')).rejects.toThrow('B is away.');
});

test('a market that is known needs no list and no second exchange', async () => {
  const create = { A: feed(async () => []), B: feed(async () => []) };
  const exchanges = new Exchanges(create);
  exchanges.remember(quote('A', 'BTC', 1));
  expect(await exchanges.find('BTC')).toMatchObject({ id: 'BTC' });
  expect(create.A).not.toHaveBeenCalled();
  expect(create.B).not.toHaveBeenCalled();
});

test('only other exchanges than the first are named in an address', () => {
  const exchanges = new Exchanges({ A: feed(async () => []), B: feed(async () => []) });
  expect(exchanges.linkNameOf(quote('A', 'BTC', 1))).toBe('BTC');
  expect(exchanges.linkNameOf(quote('B', 'BTC', 1))).toBe('B:BTC');
});
