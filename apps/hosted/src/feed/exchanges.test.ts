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
const feed = (loadMarkets: () => Promise<MarketQuote[]>, problems: string[] = []) =>
  vi.fn(() => ({ loadMarkets: async () => ({ markets: await loadMarkets(), problems }) }) as unknown as ExchangeFeed);

test('the list of one exchange comes with its largest market first, and only once for all who ask', async () => {
  const load = vi.fn(async () => [quote('A', 'ETH', 1), quote('A', 'BTC', 5)]);
  const other = feed(async () => []);
  const exchanges = new Exchanges({ A: feed(load), B: other });
  const [{ markets }] = await Promise.all([exchanges.loadMarkets('A'), exchanges.loadMarkets('A')]);
  expect(markets.map((market) => exchanges.keyOf(market))).toEqual(['A:BTC', 'A:ETH']);
  expect(load).toHaveBeenCalledOnce();
  expect(other).not.toHaveBeenCalled();
});

test('a market is not called unknown when a part of the list is missing', async () => {
  const exchanges = new Exchanges({ A: feed(async () => [quote('A', 'BTC', 5)], ['Spot did not load.']) });
  expect(await exchanges.find('btc')).toMatchObject({ id: 'BTC' });
  await expect(exchanges.find('ETH/USDC')).rejects.toThrow('Spot did not load.');
  expect(await exchanges.find('C:BTC')).toBeUndefined();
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

test('a market of an earlier visit is gone only if its own exchange said so', async () => {
  const exchanges = new Exchanges({
    A: feed(async () => [quote('A', 'BTC', 1)]),
    B: feed(async () => [quote('B', 'BTC', 1)], ['Spot did not load.']),
  });
  expect(await exchanges.check({ ...quote('A', 'BTC', 1), priceDecimals: 9 })).toMatchObject({ priceDecimals: 2 });
  expect(await exchanges.check(quote('A', 'OLD', 1))).toBe('gone');
  await expect(exchanges.check(quote('B', 'OLD', 1))).rejects.toThrow('Spot did not load.');
});
