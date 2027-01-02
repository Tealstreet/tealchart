import { expect, test } from 'vitest';
import type { MarketQuote } from './types';
import { joinLists } from './join-lists';

const market = { id: 'BTC' } as MarketQuote;
const good: PromiseSettledResult<MarketQuote[]> = { status: 'fulfilled', value: [market] };
const bad: PromiseSettledResult<MarketQuote[]> = { status: 'rejected', reason: new Error('HTTP 500.') };

test('a list that did not load is named, and the others stay', () => {
  expect(joinLists(['Perpetuals', 'xyz'], [good, bad])).toEqual({
    markets: [market],
    problems: ['xyz did not load. HTTP 500.'],
  });
});

test('without any list it fails with the reason', () => {
  expect(() => joinLists(['Perpetuals', 'Spot'], [bad, bad])).toThrow('HTTP 500.');
});
