import { expect, test } from 'vitest';
import type { MarketQuote } from './feed/types';
import { sortMarkets } from './market-order';

const market = (name: string, dayChangePercent: number) => ({ name, dayChangePercent }) as MarketQuote;
const markets = [market('ETH', 2), market('BTC', NaN), market('SOL', -5), market('ADA', 7)];
const names = (sorted: MarketQuote[]) => sorted.map(({ name }) => name);

test('numbers start with the largest, and a missing one is last either way', () => {
  expect(names(sortMarkets(markets, 'dayChangePercent', false))).toEqual(['ADA', 'ETH', 'SOL', 'BTC']);
  expect(names(sortMarkets(markets, 'dayChangePercent', true))).toEqual(['SOL', 'ETH', 'ADA', 'BTC']);
});

test('names go from A to Z', () => {
  expect(names(sortMarkets(markets, 'name', false))).toEqual(['ADA', 'BTC', 'ETH', 'SOL']);
  expect(names(sortMarkets(markets, 'name', true))).toEqual(['SOL', 'ETH', 'BTC', 'ADA']);
});
