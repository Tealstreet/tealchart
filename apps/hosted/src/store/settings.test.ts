import { expect, test } from 'vitest';
import type { Market } from '../feed/types';
import { countFor, readSettings as readAny, type Settings } from './settings';

const market = (id: string): Market => ({ exchange: 'A', id, symbol: id, name: id, kind: 'perp', priceDecimals: 0 });
const defaults: Settings = {
  views: ['BTC', 'ETH', 'SOL', 'HYPE'].map((id) => ({ market: market(id), resolution: '60' })),
  count: 1,
  active: 0,
  theme: 'dark',
};

const readSettings = (text: string | null, settings: Settings) => readAny(text, settings, (id) => id === 'A');

test('what was saved comes back', () => {
  const saved = {
    views: ['ZEC', 'ETH', 'SOL', 'XRP'].map((id) => ({ market: market(id), resolution: '5' })),
    count: 4,
    active: 3,
    theme: 'light',
  };
  expect(readSettings(JSON.stringify(saved), defaults)).toEqual(saved);
});

test('what cannot be used is replaced, one part at a time', () => {
  expect(readSettings(null, defaults)).toEqual(defaults);
  expect(readSettings('{broken', defaults)).toEqual(defaults);
  const odd = { views: [{ market: { id: 'ETH' }, resolution: '1D' }], count: 3, active: 2, theme: 'pink' };
  expect(readSettings(JSON.stringify(odd), defaults)).toEqual({
    ...defaults,
    views: [{ market: market('BTC'), resolution: '1D' }, ...defaults.views.slice(1)],
  });
});

test('a market of an exchange that is gone is replaced', () => {
  const gone = { views: [{ market: { ...market('BTC'), exchange: 'B' }, resolution: '5' }] };
  expect(readSettings(JSON.stringify(gone), defaults).views[0]).toEqual({ market: market('BTC'), resolution: '5' });
});

test('there is room for every chart of a link', () => {
  expect([1, 2, 3, 4, 9].map(countFor)).toEqual([1, 2, 4, 4, 4]);
});
