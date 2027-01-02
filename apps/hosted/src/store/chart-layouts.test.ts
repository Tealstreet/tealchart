import { beforeEach, expect, test } from 'vitest';
import type { TvChartData } from '../chart';
import type { StoredDrawing } from './merge-drawings';
import { ChartLayouts } from './chart-layouts';
import { MemoryStore } from './memory-store';

const BTC = 'X:BTC';
const HYPE = 'X:HYPE/USDC';
const LATER = '{"version":2,"value":"something new"}';
const line = (id: string, price = 1, updatedAt = 1): StoredDrawing => ({ id, price, updatedAt });

/** A chart in a tab of its own, as far as it reads and saves layouts. It keeps properties that it does not know. */
class Tab {
  notices: string[] = [];
  layouts: ChartLayouts;
  id?: string;
  symbol = BTC;
  shown: StoredDrawing[] = [];
  others: Record<string, StoredDrawing[]> = {};
  indicators: string[] = [];
  zoom = 1;
  private chartProperties: unknown;

  constructor(store: MemoryStore, resolution = '60') {
    const onNotice = (notice: string) => void this.notices.push(notice);
    this.layouts = new ChartLayouts(store, { place: 'main', firstResolution: resolution, onNotice });
  }

  async open(id: string): Promise<this> {
    const content = JSON.parse(await this.layouts.getChartContent(id));
    const { userDrawingState, marketDrawings } = content._tealstreetOriginalSettings;
    this.id = id;
    this.shown = userDrawingState.drawings;
    this.others = marketDrawings;
    this.indicators = content.indicators;
    this.chartProperties = content.chartProperties;
    return this;
  }

  layout(name = 'Default', id?: string): TvChartData {
    const settings = {
      viewport: this.zoom,
      userDrawingState: { version: 1, drawings: this.shown },
      marketDrawings: this.others,
    };
    const content = {
      sources: [{ type: 'MainSeries', state: { interval: '60', symbol: this.symbol } }],
      indicators: this.indicators,
      chartProperties: this.chartProperties,
      _tealstreetOriginalSettings: settings,
    };
    return { id, name, symbol: this.symbol, resolution: '60', content: JSON.stringify(content) } as never;
  }

  async save(shown = this.shown): Promise<string> {
    this.shown = shown;
    if (this.id) await this.layouts.updateChart(this.id, () => this.layout());
    else this.id = await this.layouts.saveChart(this.layout());
    return this.id;
  }

  saveNow(shown: StoredDrawing[]): string {
    this.shown = shown;
    return this.layouts.saveNow(this.id ?? null, this.layout());
  }

  get ids(): string {
    return this.shown
      .map(({ id }) => id)
      .sort()
      .join();
  }
}

let store: MemoryStore;
beforeEach(() => void (store = new MemoryStore()));

/** What a new visit shows. */
const visit = (id: string) => new Tab(store).open(id);

/** Two tabs that show the same layout with the line `x`. */
async function twoTabs() {
  const here = new Tab(store);
  const id = await here.save([line('x')]);
  return { id, here: await here.open(id), there: await visit(id) };
}

test('a layout comes back as it was, and each market is stored on its own', async () => {
  const tab = new Tab(store);
  tab.others = { [HYPE]: [line('b')] };
  const id = await tab.save([line('a')]);
  expect([...store.entries.keys()]).toEqual([
    `layout/${id}`,
    `layout/${id}/drawings/X%3AHYPE%2FUSDC`,
    `layout/${id}/drawings/X%3ABTC`,
  ]);
  expect(await visit(id)).toMatchObject({ shown: [line('a')], others: { [HYPE]: [line('b')] } });
  expect(await tab.layouts.getAllCharts()).toEqual([{ id, name: 'Default', symbol: BTC }]);
});

test('a save writes only the market that changed', async () => {
  const tab = new Tab(store);
  tab.others = { [HYPE]: [line('b')] };
  const id = await tab.save([line('a')]);
  store.written = [];
  await tab.save([line('a'), line('c')]);
  expect(store.written).toEqual([`layout/${id}`, `layout/${id}/drawings/X%3ABTC`]);
});

test('two tabs that draw on one market keep the drawings of both, also after further saves', async () => {
  const { id, here, there } = await twoTabs();
  await here.save([line('x'), line('here')]);
  await there.save([line('x'), line('there')]);
  // This chart still does not show the other drawing. That must not count as deleting it.
  await here.save([line('x'), line('here', 2, 2)]);
  // Neither may it after the list of layouts has read the layout.
  await here.layouts.getChartContent(id);
  await here.save([line('here', 2, 2)]);
  expect((await visit(id)).ids).toBe('here,there');
});

test('both tabs delete a drawing, and one takes that back', async () => {
  const { id, here, there } = await twoTabs();
  await here.save([]);
  await there.save([]);
  await there.save([line('x')]);
  expect((await visit(id)).ids).toBe('x');
});

test('after a layout is opened again, what another tab drew can be deleted here', async () => {
  const { id, here, there } = await twoTabs();
  await there.save([line('x'), line('y')]);
  await here.open(id);
  expect(here.ids).toBe('x,y');
  await here.save([line('x')]);
  expect((await visit(id)).ids).toBe('x');
});

test('after a layout is opened again without a drawing, the tab that brings it back keeps it', async () => {
  const { id, here, there } = await twoTabs();
  await there.save([]);
  await here.open(id);
  await there.save([line('x')]);
  await here.save([line('z')]);
  expect((await visit(id)).ids).toBe('x,z');
});

test('a tab that only draws keeps the indicator that another one has added', async () => {
  const { id, here, there } = await twoTabs();
  here.indicators = ['RSI'];
  await here.save();
  Object.assign(there, { symbol: HYPE, zoom: 2, others: { [BTC]: there.shown } });
  await there.save([line('y')]);
  expect(await visit(id)).toMatchObject({ indicators: ['RSI'], shown: [line('x')], others: { [HYPE]: [line('y')] } });
  there.indicators = ['MACD'];
  await there.save();
  expect((await visit(id)).indicators).toEqual(['MACD']);
});

test('a new zoom is stored', async () => {
  const { id, here } = await twoTabs();
  here.zoom = 5;
  await here.save();
  expect(store.entries.get(`layout/${id}`)).toContain('\\"viewport\\":5');
});

test('a new name does not make this chart delete what it does not show', async () => {
  const { id, here, there } = await twoTabs();
  await there.save([line('x'), line('there')]);
  await here.layouts.updateChart(id, (content) => ({ ...here.layout('New'), content }));
  await here.save([line('x')]);
  expect((await visit(id)).ids).toBe('there,x');
});

test('the last drawing of a market can be deleted', async () => {
  const { id, here } = await twoTabs();
  await here.save([]);
  expect((await visit(id)).ids).toBe('');
});

test('what was not stored comes with the next save', async () => {
  const { id, here } = await twoTabs();
  store.isFull = (key) => key.includes('/drawings/');
  await expect(here.save([line('x'), line('y')])).rejects.toThrow('no room');
  store.isFull = () => false;
  await here.save();
  expect((await visit(id)).ids).toBe('x,y');
});

test('a page that goes away stores at once, and an earlier save that ends later does not undo that', async () => {
  const { id, here } = await twoTabs();
  const earlier = here.save([line('x'), line('y')]);
  here.saveNow([line('x'), line('z')]);
  expect(store.entries.get(`layout/${id}/drawings/X%3ABTC`)).toContain('"z"');
  await earlier;
  expect((await visit(id)).ids).toBe('x,z');
});

test('the first drawing is stored in one layout, also if the page goes away while that is created', async () => {
  const tab = new Tab(store);
  const creating = tab.save([line('a')]);
  const id = tab.saveNow([line('a'), line('b')]);
  expect(await creating).toBe(id);
  expect(await tab.layouts.getAllCharts()).toHaveLength(1);
  expect((await visit(id)).ids).toBe('a,b');
});

test('the first visit in two tabs makes one layout with the drawings of both', async () => {
  const [here, there] = [new Tab(store), new Tab(store)];
  await here.layouts.getAllCharts();
  const id = await here.save([line('here')]);
  expect(await there.save([line('there')])).toBe(id);
  expect((await visit(id)).ids).toBe('here,there');
});

test('a second layout of the same name is one of its own', async () => {
  const tab = new Tab(store);
  const first = await tab.save([line('a')]);
  tab.id = undefined;
  expect(await tab.save([line('b')])).not.toBe(first);
  expect((await visit(first)).ids).toBe('a');
});

test('only the first layout gets the interval of the page', async () => {
  const { id } = await twoTabs();
  const { layouts } = new Tab(store, '15');
  const interval = async () => JSON.parse(await layouts.getChartContent(id)).sources[0].state.interval;
  expect([await interval(), await interval()]).toEqual(['15', '60']);
});

test('a deleted layout is gone with its drawings, and a late save does not bring it back', async () => {
  const { id, here } = await twoTabs();
  await here.layouts.removeChart(id);
  expect(store.entries.size).toBe(0);
  await expect(here.save([])).rejects.toThrow('no longer exists');
  expect(await here.layouts.getChartContent(id)).toBe('');
});

test('a layout that was deleted in another tab is stored again with all that this chart shows', async () => {
  const { id, here, there } = await twoTabs();
  await there.layouts.removeChart(id);
  await here.save([line('x'), line('y')]);
  expect((await visit(id)).ids).toBe('x,y');
  expect(here.notices).toEqual(['"Default" was deleted in another tab. What is on this chart is saved again.']);
});

test('what cannot be read stays stored, and does not hide the rest', async () => {
  const tab = new Tab(store);
  tab.others = { [HYPE]: [line('b')] };
  const id = await tab.save([line('a')]);
  const damaged = `layout/${id}/drawings/X%3AHYPE%2FUSDC`;
  store.entries.set(damaged, '{"vers');
  store.entries.set('layout/later', LATER);
  expect(await tab.layouts.getAllCharts()).toHaveLength(1);
  const next = await visit(id);
  expect(next.ids).toBe('a');
  expect(next.notices[0]).toMatch('The drawings on HYPE/USDC could not be read. They are still stored.');
  await next.save([line('a'), line('c')]);
  expect(store.entries.get(damaged)).toBe('{"vers');
  expect((await visit(id)).ids).toBe('a,c');
  expect(await next.layouts.getChartContent('later')).toBe('');
});

test('a layout in a later form is not written over', async () => {
  const { here } = await twoTabs();
  for (const key of store.entries.keys()) store.entries.set(key, LATER);
  await expect(here.save([line('b')])).rejects.toThrow('another version');
  expect([...store.entries.values()]).toEqual([LATER, LATER]);
});
