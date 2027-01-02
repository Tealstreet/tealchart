import { expect, test } from 'vitest';
import { StorageSaveLoadAdapter } from '../chart';
import { layoutsForChart, withResolution } from './layouts';

const content = JSON.stringify({ sources: [{ type: 'Volume', state: {} }, { type: 'MainSeries', state: { interval: '60' } }] });
const intervalIn = (text: string) => JSON.parse(text).sources[1].state.interval;

test('only the first layout gets the interval of the page', async () => {
  const entries = new Map([['tealchart:layouts:chart:a', JSON.stringify({ content })]]);
  const store = {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => void entries.set(key, value),
    removeItem: (key: string) => void entries.delete(key),
  };
  const layouts = layoutsForChart(new StorageSaveLoadAdapter(store), '15');
  expect(intervalIn(await layouts.getChartContent('a'))).toBe('15');
  expect(intervalIn(await layouts.getChartContent('a'))).toBe('60');
});

test('a layout that cannot be read stays as it is', () => {
  expect(withResolution('', '15')).toBe('');
  expect(withResolution('{"sources":[]}', '15')).toBe('{"sources":[]}');
});
