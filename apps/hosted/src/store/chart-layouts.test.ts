import { expect, test } from 'vitest';
import type { TvChartData } from '../chart';
import type { DataStore } from './data-store';
import type { StoredDrawing } from './merge-drawings';
import { ChartLayouts } from './chart-layouts';

class MemoryStore implements DataStore {
  entries = new Map<string, string>();
  written: string[] = [];
  get = async (key: string) => this.entries.get(key) ?? null;
  update = async (key: string, change: (current: string | null) => string) => {
    this.written.push(key);
    const value = change(this.entries.get(key) ?? null);
    this.entries.set(key, value);
    return value;
  };
  remove = async (key: string) => void this.entries.delete(key);
  keys = async (prefix: string) => [...this.entries.keys()].filter((key) => key.startsWith(prefix));
}

const BTC = 'X:BTC';
const HYPE = 'X:HYPE/USDC';
const line = (id: string, price = 1, updatedAt = 1): StoredDrawing => ({ id, price, updatedAt });

/** A layout as the chart writes it while it shows `symbol`. */
function layout(symbol: string, shown: StoredDrawing[], others: Record<string, StoredDrawing[]> = {}, id?: string) {
  const settings = { userDrawingState: { version: 1, drawings: shown }, marketDrawings: others };
  const sources = [{ type: 'MainSeries', state: { interval: '60' } }];
  const content = JSON.stringify({ sources, _tealstreetOriginalSettings: settings });
  return { id, name: 'Default', symbol, resolution: '60', content } as unknown as TvChartData;
}

const read = async (layouts: ChartLayouts, id: string) => {
  const content = JSON.parse(await layouts.getChartContent(id));
  const { userDrawingState, marketDrawings } = content._tealstreetOriginalSettings;
  return { interval: content.sources[0].state.interval, shown: userDrawingState.drawings, others: marketDrawings };
};

test('a layout comes back as it was, and each market is stored on its own', async () => {
  const store = new MemoryStore();
  const id = await new ChartLayouts(store, '60').saveChart(layout(BTC, [line('a')], { [HYPE]: [line('b')] }));
  expect([...store.entries.keys()]).toEqual([
    `layout/${id}`,
    `layout/${id}/drawings/X%3AHYPE%2FUSDC`,
    `layout/${id}/drawings/X%3ABTC`,
  ]);
  const layouts = new ChartLayouts(store, '60');
  expect(await read(layouts, id)).toEqual({ interval: '60', shown: [line('a')], others: { [HYPE]: [line('b')] } });
  expect(await layouts.getAllCharts()).toEqual([{ id, name: 'Default', symbol: BTC }]);
});

test('a save writes only the market that changed', async () => {
  const store = new MemoryStore();
  const layouts = new ChartLayouts(store, '60');
  const id = await layouts.saveChart(layout(BTC, [line('a')], { [HYPE]: [line('b')] }));
  store.written = [];
  await layouts.updateChart(id, () => layout(BTC, [line('a'), line('c')], { [HYPE]: [line('b')] }));
  expect(store.written).toEqual([`layout/${id}`, `layout/${id}/drawings/X%3ABTC`]);
});

test('two places that draw on one market keep the drawings of both, also after further saves', async () => {
  const store = new MemoryStore();
  const here = new ChartLayouts(store, '60');
  const id = await here.saveChart(layout(BTC, [line('a')]));
  const there = new ChartLayouts(store, '60');
  await read(there, id);
  await here.updateChart(id, () => layout(BTC, [line('a'), line('here')]));
  await there.updateChart(id, () => layout(BTC, [line('a'), line('there')]));
  // This chart still does not show the other drawing. That must not count as deleting it.
  await here.updateChart(id, () => layout(BTC, [line('a'), line('here', 2, 2)]));
  // Neither may it after the list of layouts has read the layout.
  await here.getChartContent(id);
  await here.updateChart(id, () => layout(BTC, [line('here', 2, 2)]));
  const { shown } = await read(new ChartLayouts(store, '60'), id);
  expect(shown.map(({ id }: StoredDrawing) => id).sort()).toEqual(['here', 'there']);
});

test('a new name does not make this chart delete what it does not show', async () => {
  const store = new MemoryStore();
  const here = new ChartLayouts(store, '60');
  const id = await here.saveChart(layout(BTC, [line('a')]));
  const there = new ChartLayouts(store, '60');
  await read(there, id);
  await there.updateChart(id, () => layout(BTC, [line('a'), line('there')]));
  await here.updateChart(id, (content) => ({ ...layout(BTC, []), name: 'New', content }));
  await here.updateChart(id, () => layout(BTC, [line('a')]));
  expect((await read(new ChartLayouts(store, '60'), id)).shown).toEqual([line('a'), line('there')]);
});

test('the last drawing of a market can be deleted', async () => {
  const store = new MemoryStore();
  const layouts = new ChartLayouts(store, '60');
  const id = await layouts.saveChart(layout(BTC, [line('a')]));
  await layouts.updateChart(id, () => layout(BTC, []));
  expect((await read(new ChartLayouts(store, '60'), id)).shown).toEqual([]);
});

test('only the first layout gets the interval of the page', async () => {
  const store = new MemoryStore();
  const id = await new ChartLayouts(store, '60').saveChart(layout(BTC, []));
  const layouts = new ChartLayouts(store, '15');
  expect((await read(layouts, id)).interval).toBe('15');
  expect((await read(layouts, id)).interval).toBe('60');
});

test('a deleted layout is gone with its drawings, and a late save does not bring it back', async () => {
  const store = new MemoryStore();
  const layouts = new ChartLayouts(store, '60');
  const id = await layouts.saveChart(layout(BTC, [line('a')]));
  await layouts.removeChart(id);
  expect(store.entries.size).toBe(0);
  await expect(layouts.updateChart(id, () => layout(BTC, []))).rejects.toThrow('no longer exists');
  expect(await layouts.getChartContent(id)).toBe('');
});

test('a layout in a later form is not written over', async () => {
  const store = new MemoryStore();
  const layouts = new ChartLayouts(store, '60');
  const id = await layouts.saveChart(layout(BTC, [line('a')]));
  const later = '{"version":2,"value":"something new"}';
  for (const key of store.entries.keys()) store.entries.set(key, later);
  await expect(layouts.saveChart(layout(BTC, [line('b')], {}, id))).rejects.toThrow('another version');
  expect([...store.entries.values()]).toEqual([later, later]);
});
