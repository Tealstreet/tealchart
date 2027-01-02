import { expect, test } from 'vitest';
import type { Market } from '../feed/types';
import { pack } from './stored-form';
import { MemoryStore } from './memory-store';
import { countFor, readSettings as readAny, saveSettings, type Settings } from './settings';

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
  expect(readSettings(pack(saved), defaults)).toEqual(saved);
});

test('what cannot be used is replaced, one part at a time', () => {
  expect(readSettings(null, defaults)).toEqual(defaults);
  expect(readSettings('{broken', defaults)).toEqual(defaults);
  expect(readSettings('{"version":2,"value":{}}', defaults)).toEqual(defaults);
  const odd = {
    views: [{ market: { id: 'ETH' }, resolution: '1D' }, { resolution: '59S' }],
    count: 3,
    active: 2,
    theme: 'pink',
  };
  expect(readSettings(pack(odd), defaults)).toEqual({
    ...defaults,
    views: [{ market: market('BTC'), resolution: '1D' }, ...defaults.views.slice(1)],
  });
});

test('a market of an exchange that is gone is replaced', () => {
  const gone = { views: [{ market: { ...market('BTC'), exchange: 'B' }, resolution: '5' }] };
  expect(readSettings(pack(gone), defaults).views[0]).toEqual({ market: market('BTC'), resolution: '5' });
});

test('there is room for every chart of a link', () => {
  expect([1, 2, 3, 4, 9].map(countFor)).toEqual([1, 2, 4, 4, 4]);
});

test('an old tab does not write over what a later page has saved', () => {
  const store = new MemoryStore();
  const cases = { '{"version":2,"value":{}}': true, '{"theme":"dark"}': false, '{broken': false };
  for (const [stored, isKept] of Object.entries(cases)) {
    store.entries.set('settings', stored);
    saveSettings(store, defaults);
    expect(store.entries.get('settings') === stored, stored).toBe(isKept);
  }
});
