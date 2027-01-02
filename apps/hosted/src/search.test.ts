import { expect, test } from 'vitest';
import type { Market } from './feed/types';
import { searchMarkets, type MarketFilter } from './search';

const market = (name: string, kind: Market['kind'] = 'perp', venue?: string): Market => ({
  exchange: 'HYPERLIQUID',
  id: `${venue ?? ''}${name}`,
  symbol: name,
  name,
  kind,
  venue,
  priceDecimals: 2,
});
const markets = [
  market('WBTC'),
  market('BTC'),
  market('BTCDOM'),
  market('UBTC/USDC', 'spot'),
  market('TSLA', 'perp', 'xyz'),
];
const names = (text: string, filter?: MarketFilter) => searchMarkets(markets, text, filter).map(({ name }) => name);

test('the market with exactly this name comes first, then those that start with it', () => {
  expect(names('btc')).toEqual(['BTC', 'BTCDOM', 'WBTC', 'UBTC/USDC']);
});

test('a venue and a kind narrow it down', () => {
  expect(names('xyz:tsla')).toEqual(['TSLA']);
  expect(names('', { place: 'HYPERLIQUID xyz' })).toEqual(['TSLA']);
  expect(names('tsla', { place: 'HYPERLIQUID' })).toEqual([]);
  expect(names('hyperliquid tsla')).toEqual(['TSLA']);
  expect(names('hyper')).toEqual([]);
  expect(names('btc spot')).toEqual(['UBTC/USDC']);
  expect(names('', { kind: 'spot' })).toEqual(['UBTC/USDC']);
});

test('without text, the order stays', () => {
  expect(names(' ')).toEqual(markets.map(({ name }) => name));
});
