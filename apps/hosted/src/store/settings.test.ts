import { expect, test } from 'vitest';
import { readSettings, type Settings } from './settings';

const defaults: Settings = {
  market: { id: 'BTC', symbol: 'BTC', name: 'BTC', kind: 'perp', priceDecimals: 0 },
  resolution: '60',
  theme: 'dark',
};

test('what was saved comes back', () => {
  const saved = { ...defaults, market: { ...defaults.market, id: 'ETH', symbol: 'ETH', name: 'ETH' }, theme: 'light' };
  expect(readSettings(JSON.stringify(saved), defaults)).toEqual(saved);
});

test('what cannot be used is replaced, one part at a time', () => {
  expect(readSettings(null, defaults)).toEqual(defaults);
  expect(readSettings('{broken', defaults)).toEqual(defaults);
  expect(readSettings('{"market":{"id":"ETH"},"resolution":"1D","theme":"pink"}', defaults)).toEqual({
    ...defaults,
    resolution: '1D',
  });
});
