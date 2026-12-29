import type { ChartSettings } from '../state/chartState';
import type { ISaveLoadAdapter } from './saveLoadIntegration';
import type { UserDrawing } from '../drawings';
import type { ResolutionString } from '../types';
import type { TvChartContent, TvChartData } from './types';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createUserDrawingState } from '../drawings';
import { readLayoutDrawings } from '../drawings/marketDrawings';
import {
  deleteLayout,
  loadAsTealchart,
  readPickedLayout,
  renameTealchartLayout,
  saveTealchartLayout,
  updateTealchartLayout,
} from './saveLoadIntegration';
import { StorageSaveLoadAdapter } from './storageSaveLoadAdapter';

function createAdapter(initialContent = ''): ISaveLoadAdapter & { saved?: TvChartData } {
  return {
    saved: undefined,
    async saveChart(chartData) {
      this.saved = chartData;
      return 'saved-1';
    },
    async getChartContent() {
      return initialContent;
    },
    async getAllCharts() {
      return [];
    },
    async removeChart() {},
  };
}

function createForeignTvLayout(): TvChartContent {
  return {
    mainSourceId: 'main',
    sources: [
      {
        id: 'main',
        type: 'MainSeries',
        state: {
          symbol: 'BTCUSDT',
          interval: '60',
          style: 1,
        },
      },
      {
        id: 'tv_only_1',
        type: 'Study',
        metaInfo: {
          fullId: 'USER;PrivatePine@custom-1',
          id: 'USER;PrivatePine@custom-1',
        },
        state: {
          inputs: { length: 21 },
          visible: true,
          customPayload: { preserved: true },
        },
      },
    ],
    panes: [
      { sources: ['main'], mainSeriesPane: true, height: 0.7 },
      { sources: ['tv_only_1'], height: 0.3 },
    ],
    version: 1,
  };
}

describe('save/load indicator engine interop', () => {
  it('preserves TradingView-only study sources through adapter load and save', async () => {
    const loadAdapter = createAdapter(JSON.stringify(createForeignTvLayout()));
    const loaded = await loadAsTealchart('layout-1', loadAdapter);
    expect(loaded.data.preservedTradingViewStudies).toHaveLength(1);

    const saveAdapter = createAdapter();
    await saveTealchartLayout(loaded.data as ChartSettings, 'Saved layout', saveAdapter);

    const savedContent = JSON.parse(saveAdapter.saved?.content ?? '') as TvChartContent;
    expect(savedContent.sources.find((source) => source.id === 'tv_only_1')).toEqual(
      createForeignTvLayout().sources[1],
    );
    expect(savedContent.panes.some((pane) => pane.sources.includes('tv_only_1'))).toBe(true);
  });

  it('keeps other markets when a host that does not track them updates the layout', async () => {
    const settings: ChartSettings = {
      symbol: 'BYBITV5:BTCUSDT',
      interval: '60' as ChartSettings['interval'],
      showVolume: true,
      showIndicatorOutputAxisLabels: true,
      volumeHeight: 0.2,
      chartType: 'candle',
      autoScale: true,
      indicators: [],
      version: 1,
    };
    const marketDrawings = { 'BINANCE:BTCUSDT': [] };
    const source = createAdapter();
    await saveTealchartLayout({ ...settings, marketDrawings }, 'Shared', source);

    const adapter = createAdapter(source.saved!.content);
    await updateTealchartLayout('saved-1', settings, 'Shared', adapter);
    expect((await loadAsTealchart('saved-1', createAdapter(adapter.saved!.content))).data.marketDrawings).toEqual(
      marketDrawings,
    );

    await updateTealchartLayout('saved-1', { ...settings, marketDrawings: {} }, 'Shared', adapter);
    expect((await loadAsTealchart('saved-1', createAdapter(adapter.saved!.content))).data.marketDrawings).toEqual({});
  });
});

describe('rewriting a stored layout (TEAL-859)', () => {
  const line = (id: string): UserDrawing => ({
    id,
    kind: 'horizontalLine',
    paneId: 'main',
    price: 90_000,
    visible: true,
    locked: false,
    createdAt: 1,
    updatedAt: 1,
    style: { lineColor: '#38bdf8', lineWidth: 1, lineStyle: 'solid' },
  });
  const settings = (symbol: string, drawings: UserDrawing[], marketDrawings?: ChartSettings['marketDrawings']) =>
    ({
      symbol,
      interval: '60' as ResolutionString,
      showVolume: true,
      showIndicatorOutputAxisLabels: true,
      volumeHeight: 0.2,
      chartType: 'candle',
      autoScale: true,
      indicators: [],
      userDrawingState: createUserDrawingState({ drawings }),
      marketDrawings,
      version: 1,
    }) satisfies ChartSettings;
  const A = 'BYBITV5:BTCUSDT';
  const B = 'BINANCE:BTCUSDT';
  const C = 'BINANCE:ETHUSDT';
  const createStorage = () => {
    const values = new Map<string, string>();
    const later = <T>(read: () => T) => new Promise<T>((resolve) => setTimeout(() => resolve(read()), 0));
    return new StorageSaveLoadAdapter({
      getItem: (key) => later(() => values.get(key) ?? null),
      setItem: (key, value) => later(() => void values.set(key, value)),
      removeItem: (key) => later(() => void values.delete(key)),
    });
  };
  const ids = (drawings: readonly UserDrawing[] | undefined) => drawings?.map(({ id }) => id);

  it("keeps the stored market's own drawings when a host saves another market", async () => {
    const adapter = createStorage();
    const id = await saveTealchartLayout(settings(A, [line('a')], { [B]: [line('b')], [C]: [line('c')] }), 'L', adapter);
    await updateTealchartLayout(id, settings(B, [line('native')]), 'L', adapter);

    const { data } = await loadAsTealchart(id, adapter);
    expect(data.symbol).toBe(B);
    expect(ids(data.userDrawingState?.drawings)).toEqual(['native']);
    expect(ids(data.marketDrawings?.[A])).toEqual(['a']);
    expect(ids(data.marketDrawings?.[C])).toEqual(['c']);
    expect(ids(data.marketDrawings?.[B])).toEqual(['b']);
    expect(ids(readLayoutDrawings(data).get(B))).toEqual(['native', 'b']);
  });

  it('still has a drawing the host never saw after that host saves again', async () => {
    const adapter = createStorage();
    const id = await saveTealchartLayout(settings(A, [line('a')], { [B]: [line('b')] }), 'L', adapter);
    for (let save = 0; save < 3; save++) await updateTealchartLayout(id, settings(B, [line('native')]), 'L', adapter);

    const markets = readLayoutDrawings((await loadAsTealchart(id, adapter)).data);
    expect(ids(markets.get(B))).toEqual(['native', 'b']);
    expect(ids(markets.get(A))).toEqual(['a']);
  });

  it('does not invent owners for a layout that never recorded any', async () => {
    const adapter = createStorage();
    const id = await saveTealchartLayout(settings(A, [line('a')]), 'L', adapter);
    await updateTealchartLayout(id, settings(B, [line('a'), line('b')]), 'L', adapter);

    const { data } = await loadAsTealchart(id, adapter);
    expect(data.marketDrawings).toBeUndefined();
    expect(ids(data.userDrawingState?.drawings)).toEqual(['a', 'b']);
  });

  it.each(['', '{broken', 'null', '{}'])('writes nothing over stored content %j', async (content) => {
    const adapter = createAdapter(content);
    await expect(updateTealchartLayout('saved-1', settings(B, [line('b')]), 'L', adapter)).rejects.toThrow('not changed');
    await expect(renameTealchartLayout('saved-1', 'Renamed', adapter)).rejects.toThrow('not changed');
    expect(adapter.saved).toBeUndefined();
  });

  it('does not lose a map saved while another update is running', async () => {
    const adapter = createStorage();
    const id = await saveTealchartLayout(settings(A, [], {}), 'L', adapter);
    await Promise.all([
      updateTealchartLayout(id, settings(A, [line('native')]), 'L', adapter),
      updateTealchartLayout(id, settings(A, [], { [B]: [line('b')] }), 'L', adapter),
      updateTealchartLayout(id, settings(A, [line('native')]), 'L', adapter),
    ]);
    expect(ids((await loadAsTealchart(id, adapter)).data.marketDrawings?.[B])).toEqual(['b']);
  });

  it.each([undefined, {}])('does not bring back a deleted layout when the map is %j', async (map) => {
    const adapter = createStorage();
    const id = await saveTealchartLayout(settings(A, [], {}), 'L', adapter);
    const removed = adapter.removeChart(id);
    await expect(updateTealchartLayout(id, settings(A, [line('a')], map), 'L', adapter)).rejects.toThrow('no longer exists');
    await removed;
    expect(await adapter.getAllCharts()).toEqual([]);
    expect(await adapter.getChartContent(id)).toBe('');
  });

  it('does not bring back a layout deleted while an update is running', async () => {
    const adapter = createStorage();
    const id = await saveTealchartLayout(settings(A, [], {}), 'L', adapter);
    await Promise.all([updateTealchartLayout(id, settings(A, [line('a')]), 'L', adapter), adapter.removeChart(id)]);
    expect(await adapter.getAllCharts()).toEqual([]);
    expect(await adapter.getChartContent(id)).toBe('');
  });
});

describe('writes to one saved layout', () => {
  /** A store that orders nothing itself, each write of which waits to be answered. */
  async function setup() {
    const names = new Map<string, string>();
    const waiting: { name: string; answer(error?: Error): Promise<void> }[] = [];
    const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
    const adapter: ISaveLoadAdapter = {
      ...createAdapter(JSON.stringify(createForeignTvLayout())),
      saveChart: (data) =>
        new Promise((resolve, reject) => {
          const answer = (error?: Error) => {
            if (error) reject(error);
            else {
              names.set(String(data.id), data.name);
              resolve(String(data.id));
            }
            return settle();
          };
          waiting.push({ name: data.name, answer });
        }),
      removeChart: async (id) => void names.delete(String(id)),
    };
    const { data } = await loadAsTealchart('a', adapter);
    const update = (id: string, name: string) =>
      updateTealchartLayout(id, { ...data, marketDrawings: {} }, name, adapter).catch((error: Error) => error);
    return { adapter, names, settle, sent: () => waiting.map(({ name }) => name), update, waiting };
  }

  it('are sent one after another, also past one that failed', async () => {
    const store = await setup();
    void store.update('a', 'first');
    void store.update('a', 'second');
    void renameTealchartLayout('a', 'third', store.adapter);
    await store.settle();
    expect(store.sent()).toEqual(['first']);
    await store.waiting[0]!.answer(new Error('offline'));
    expect(store.sent()).toEqual(['first', 'second']);
    await store.waiting[1]!.answer();
    expect(store.sent()).toEqual(['first', 'second', 'third']);
    await store.waiting[2]!.answer();
    expect(store.names.get('a')).toBe('third');
  });

  it('do not hold back another layout', async () => {
    const store = await setup();
    void store.update('a', 'a');
    void store.update('b', 'b');
    await store.settle();
    expect(store.sent()).toEqual(['a', 'b']);
  });

  it('are dropped when the layout is deleted before their turn', async () => {
    const store = await setup();
    void store.update('a', 'first');
    const second = store.update('a', 'second');
    await deleteLayout('a', store.adapter);
    await store.waiting[0]!.answer(new Error('offline'));
    expect(await second).toBeInstanceOf(Error);
    expect(store.sent()).toEqual(['first']);
    expect(store.names.has('a')).toBe(false);
  });

  describe('one of which gets no answer in time', () => {
    const LIMIT = 10_000;

    beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
    afterEach(() => void vi.useRealTimers());

    /** `first` has gone unanswered for the whole limit, and those asked for meanwhile were sent and answered. */
    async function setupLate(...later: string[]) {
      const store = await setup();
      const first = store.update('a', 'first');
      const results = later.map((name) => store.update('a', name));
      await vi.advanceTimersByTimeAsync(LIMIT - 200);
      expect(store.sent()).toEqual(['first']);
      await vi.advanceTimersByTimeAsync(400);
      for (let next = 1; next <= later.length; next += 1) await store.waiting[next]!.answer();
      return { ...store, first, results };
    }

    it('no longer hold back the ones behind it', async () => {
      const store = await setupLate('second', 'third');
      expect(store.sent()).toEqual(['first', 'second', 'third']);
      expect(await Promise.all(store.results)).toEqual(['a', 'a']);
      expect(store.names.get('a')).toBe('third');
    });

    it.each([undefined, new Error('offline')])('give it their own outcome when they go past it (%s)', async (error) => {
      const store = await setupLate();
      const second = store.update('a', 'second');
      await store.waiting[1]!.answer(error);
      expect(await second).toEqual(error ?? 'a');
      expect(await store.first).toEqual(error ?? 'a');
    });

    it.each([undefined, new Error('offline')])('are stored again over the late one (%s)', async (error) => {
      const store = await setupLate('second', 'third');
      await store.waiting[0]!.answer(error);
      expect(store.sent()).toEqual(['first', 'second', 'third', 'third']);
      await store.waiting[3]!.answer();
      expect(store.names.get('a')).toBe('third');
    });

    it('tell their caller about the repeat and how it ends', async () => {
      const store = await setupLate();
      const { data } = await loadAsTealchart('a', store.adapter);
      const onRepeat = vi.fn();
      void updateTealchartLayout('a', { ...data, marketDrawings: {} }, 'second', store.adapter, onRepeat);
      await store.settle();
      await store.waiting[1]!.answer();
      expect(onRepeat).not.toHaveBeenCalled();
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      await store.waiting[0]!.answer();
      expect(onRepeat).toHaveBeenCalledTimes(1);
      const repeated = expect(onRepeat.mock.calls[0]![0]).rejects.toThrow('offline');
      await store.waiting[2]!.answer(new Error('offline'));
      await repeated;
      expect(warn).toHaveBeenCalledTimes(1);
      warn.mockRestore();
    });

    it.each([undefined, new Error('offline')])('count only once their repeat is answered (%s)', async (error) => {
      const store = await setupLate();
      const second = store.update('a', 'second');
      const done = vi.fn();
      void second.then(done);
      await vi.advanceTimersByTimeAsync(LIMIT + 100);
      await store.waiting[0]!.answer();
      expect(store.sent()).toEqual(['first', 'second', 'second']);
      // The first answer to the second write is late too, and may be from before the first one landed.
      await store.waiting[1]!.answer(error ? undefined : new Error('timed out'));
      expect(done).not.toHaveBeenCalled();
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      await store.waiting[2]!.answer(error);
      warn.mockRestore();
      expect(await second).toEqual(error ?? 'a');
    });

    it.each([undefined, new Error('offline')])('end as the repeat that waits behind them does (%s)', async (error) => {
      const store = await setupLate();
      const second = store.update('a', 'second');
      const done = vi.fn();
      void second.then(done);
      await store.settle();
      await store.waiting[0]!.answer();
      // In time, but the first may have landed on top of it, or failed to: only the repeat can tell.
      await store.waiting[1]!.answer(error ? undefined : new Error('timed out'));
      expect(store.sent()).toEqual(['first', 'second', 'second']);
      expect(done).not.toHaveBeenCalled();
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      await store.waiting[2]!.answer(error);
      warn.mockRestore();
      expect(await second).toEqual(error ?? 'a');
    });

    it.each([undefined, new Error('offline')])(
      'end as a newer one sent instead of their repeat (%s)',
      async (error) => {
        const store = await setupLate();
        const second = store.update('a', 'second');
        await store.settle();
        const third = store.update('a', 'third');
        await store.waiting[0]!.answer();
        await store.waiting[1]!.answer();
        expect(store.sent()).toEqual(['first', 'second', 'third']);
        await store.waiting[2]!.answer(error);
        expect(await second).toEqual(error ?? 'a');
        expect(await third).toEqual(error ?? 'a');
        expect(store.sent()).toEqual(['first', 'second', 'third']);
      },
    );

    it('keep the answer of a rename when an update is sent instead of its repeat', async () => {
      const store = await setupLate();
      const renamed = renameTealchartLayout('a', 'renamed', store.adapter);
      await store.settle();
      const third = store.update('a', 'third');
      await store.waiting[0]!.answer();
      // The rename sends the newest update first.
      await store.waiting[1]!.answer();
      await store.waiting[2]!.answer();
      expect(await renamed).toBe('a');
      await store.waiting[3]!.answer(new Error('offline'));
      expect(await third).toBeInstanceOf(Error);
      expect(store.sent()).toEqual(['first', 'first', 'renamed', 'third']);
    });

    it('keep their own answer when a delete drops the repeat that waits behind them', async () => {
      const store = await setupLate();
      const second = store.update('a', 'second');
      await store.settle();
      await store.waiting[0]!.answer();
      await deleteLayout('a', store.adapter);
      await store.waiting[1]!.answer();
      expect(await second).toBe('a');
      expect(store.sent()).toEqual(['first', 'second']);
    });

    it('do not hold a failed write against the rename behind it', async () => {
      const store = await setup();
      vi.spyOn(store.adapter, 'saveChart').mockImplementationOnce(() => {
        throw new Error('refused');
      });
      const failed = store.update('a', 'first');
      const renamed = renameTealchartLayout('a', 'renamed', store.adapter);
      expect(await failed).toBeInstanceOf(Error);
      await store.settle();
      expect(store.sent()).toEqual(['renamed']);
      await store.waiting[0]!.answer();
      expect(await renamed).toBe('a');
    });

    it('are not sent again when a newer one is waiting already', async () => {
      const store = await setupLate('second');
      void store.update('a', 'third');
      void store.update('a', 'fourth');
      await store.waiting[0]!.answer();
      await store.waiting[2]!.answer();
      await store.waiting[3]!.answer();
      expect(store.sent()).toEqual(['first', 'second', 'third', 'fourth']);
      expect(store.names.get('a')).toBe('fourth');
    });

    it('are sent again once for several late ones answered together', async () => {
      const store = await setup();
      for (const name of ['1', '2', '3', '4', '5', 'newest']) void store.update('a', name);
      await vi.advanceTimersByTimeAsync(LIMIT * 5 + 500);
      expect(store.sent()).toHaveLength(6);
      await store.waiting[5]!.answer();
      await Promise.all(store.waiting.slice(0, 5).map(({ answer }) => answer()));
      await store.waiting[6]!.answer();
      // One was sent at the first late answer, and one covers all that came while it was on its way.
      await store.waiting[7]!.answer();
      expect(store.sent().slice(6)).toEqual(['newest', 'newest']);
      expect(store.names.get('a')).toBe('newest');
    });

    /** A store without `updateChart` that keeps what it is given, and answers or fails each save when told to. */
    async function setupContents() {
      const { data } = await loadAsTealchart('a', createAdapter(JSON.stringify(createForeignTvLayout())));
      const held: ((error?: Error) => Promise<void>)[] = [];
      let stored = { name: 'Old', content: JSON.stringify(createForeignTvLayout()) };
      const adapter: ISaveLoadAdapter = {
        ...createAdapter(),
        getChartContent: async () => stored.content,
        saveChart: ({ name, content }) =>
          new Promise((resolve, reject) => {
            held.push((error) => {
              if (!error) stored = { name, content };
              if (error) reject(error);
              else resolve('a');
              return vi.advanceTimersByTimeAsync(1).then(() => undefined);
            });
          }),
      };
      const update = (interval: string) =>
        updateTealchartLayout(
          'a',
          { ...data, interval: interval as ResolutionString, marketDrawings: {} },
          'Old',
          adapter,
        );
      const result = async () => [stored.name, (await loadAsTealchart('a', adapter)).data.interval];
      return { adapter, held, result, update };
    }

    it('keep its edits when a rename goes past it', async () => {
      const store = await setupContents();
      const edit = store.update('15');
      const rename = renameTealchartLayout('a', 'New', store.adapter);
      await vi.advanceTimersByTimeAsync(LIMIT + 100);
      expect(store.held).toHaveLength(2);
      await store.held[1]!();
      await store.held[0]!();
      await store.held[2]!();
      expect(await store.result()).toEqual(['New', '15']);
      // The rename is stored again over the late save, with the edits.
      await store.held[3]!();
      await store.held[4]!();
      expect(await Promise.all([edit, rename])).toEqual(['a', 'a']);
      expect(await store.result()).toEqual(['New', '15']);
      expect(store.held).toHaveLength(5);
    });

    it('keep their edits when the late one lands with two renames on their way', async () => {
      const store = await setupContents();
      void store.update('5');
      const second = store.update('15');
      await vi.advanceTimersByTimeAsync(LIMIT + 100);
      await store.held[1]!();
      const older = renameTealchartLayout('a', 'A', store.adapter);
      const rename = renameTealchartLayout('a', 'B', store.adapter);
      await vi.advanceTimersByTimeAsync(1);
      // The first rename has sent the edits once more when the late one lands, and then fails.
      await store.held[2]!();
      await store.held[0]!();
      await store.held[3]!(new Error('offline'));
      for (let next = 4; next < store.held.length; next += 1) await store.held[next]!();
      // The newer rename was sent instead of repeating the older one, which ends as that does.
      expect(await Promise.all([second, older, rename])).toEqual(['a', 'a', 'a']);
      expect(await store.result()).toEqual(['B', '15']);
    });

    it('are not replaced by an older one when a delete is refused', async () => {
      const store = await setupLate('second');
      let refuse = () => undefined as void;
      store.adapter.removeChart = () => new Promise((_, reject) => (refuse = () => reject(new Error('offline'))));
      const deleting = deleteLayout('a', store.adapter).catch((error: Error) => error.message);
      await store.waiting[0]!.answer(new Error('offline'));
      void store.update('a', 'third');
      await store.settle();
      await store.waiting[2]!.answer();
      refuse();
      expect(await deleting).toBe('offline');
      await store.settle();
      expect(store.sent()).toEqual(['first', 'second', 'third']);
      expect(store.names.get('a')).toBe('third');
    });

    it('are not replaced by an older one when a rename is made during a delete', async () => {
      const store = await setupLate();
      void store.update('a', 'second');
      await store.settle();
      void store.update('a', 'third');
      let refuse = () => undefined as void;
      store.adapter.removeChart = () => new Promise((_, reject) => (refuse = () => reject(new Error('offline'))));
      // The repeat of the second waits behind the third, which is on its way when the delete begins.
      await store.waiting[0]!.answer();
      await store.waiting[1]!.answer();
      const deleting = deleteLayout('a', store.adapter).catch((error: Error) => error.message);
      await store.waiting[2]!.answer();
      const renamed = renameTealchartLayout('a', 'renamed', store.adapter);
      await store.settle();
      expect(store.sent()).toEqual(['first', 'second', 'third', 'renamed']);
      await store.waiting[3]!.answer();
      expect(await renamed).toBe('a');
      refuse();
      expect(await deleting).toBe('offline');
      await store.settle();
      expect(store.sent()).toEqual(['first', 'second', 'third', 'renamed']);
    });

    it.each([
      ['the first succeeds, then the second fails', [0, 1], [true, false], 0],
      ['the second succeeds, then the first fails', [1, 0], [false, true], 0],
      ['the first fails, then the second succeeds', [0, 1], [false, true], 0],
      ['both fail', [1, 0], [false, false], 1],
    ])('follow two deletes at once: %s', async (_name, order, succeeds, repeats) => {
      const store = await setupLate('second');
      const deletes: { resolve: () => void; reject: (error: Error) => void }[] = [];
      store.adapter.removeChart = () => new Promise((resolve, reject) => deletes.push({ resolve, reject }));
      const deleting = [1, 2].map(() => deleteLayout('a', store.adapter).catch(() => undefined));
      for (const [at, index] of order.entries()) {
        if (succeeds[index]) deletes[index]!.resolve();
        else deletes[index]!.reject(new Error('offline'));
        await deleting[index];
        // The late save fails between the two, or after both.
        if (at === (repeats ? 0 : 1)) await store.waiting[0]!.answer(new Error('offline'));
        else await store.settle();
      }
      expect(store.sent().slice(2)).toEqual(Array(repeats).fill('second'));
    });

    it('stay held until the last of two deletes has failed', async () => {
      const store = await setupLate('second');
      const refuse: (() => void)[] = [];
      store.adapter.removeChart = () => new Promise((_, reject) => refuse.push(() => reject(new Error('offline'))));
      const deleting = [1, 2].map(() => deleteLayout('a', store.adapter).catch(() => undefined));
      await store.waiting[0]!.answer();
      refuse[0]!();
      await deleting[0];
      await store.settle();
      expect(store.sent()).toEqual(['first', 'second']);
      refuse[1]!();
      await deleting[1];
      await store.settle();
      expect(store.sent()).toEqual(['first', 'second', 'second']);
    });

    it('leave a rename its own answer when an update goes past it', async () => {
      const store = await setup();
      const rename = renameTealchartLayout('a', 'renamed', store.adapter);
      const done = vi.fn();
      void rename.then(done);
      void store.update('a', 'second');
      await vi.advanceTimersByTimeAsync(LIMIT + 100);
      await store.waiting[1]!.answer();
      expect(done).not.toHaveBeenCalled();
      await store.waiting[0]!.answer();
      expect(done).toHaveBeenCalledTimes(1);
    });

    it('still count when it is answered late and nothing newer was sent', async () => {
      const store = await setupLate();
      await store.waiting[0]!.answer();
      expect(await store.first).toBe('a');
      void store.update('a', 'second');
      await store.waiting[1]!.answer();
      expect(store.sent()).toEqual(['first', 'second']);
    });

    it('do not bring back a layout deleted since', async () => {
      const store = await setupLate('second');
      await deleteLayout('a', store.adapter);
      await store.waiting[0]!.answer(new Error('gone'));
      expect(store.sent()).toEqual(['first', 'second']);
      expect(store.names.has('a')).toBe(false);
    });

    it.each(['before', 'after'])(
      'are stored again when the layout could not be deleted, sent %s that',
      async (when) => {
        const store = await setupLate(...(when === 'before' ? ['second'] : []));
        store.adapter.removeChart = async () => {
          throw new Error('offline');
        };
        await expect(deleteLayout('a', store.adapter)).rejects.toThrow('offline');
        if (when === 'after') void store.update('a', 'second');
        await store.settle();
        await store.waiting[1]!.answer();
        await store.waiting[2]?.answer();
        await store.waiting[0]!.answer();
        expect(store.names.get('a')).toBe('first');
        await store.waiting.at(-1)!.answer();
        expect(store.sent().at(-1)).toBe('second');
        expect(store.names.get('a')).toBe('second');
      },
    );

    it('come to an end in a store that is always slower than the limit', async () => {
      const store = await setup();
      const { saveChart } = store.adapter;
      store.adapter.saveChart = (data) => {
        const answer = saveChart(data);
        const { length } = store.waiting;
        setTimeout(() => void store.waiting[length - 1]!.answer(), LIMIT * 1.5);
        return answer;
      };
      for (const name of ['first', 'second', 'third']) void store.update('a', name);
      await vi.advanceTimersByTimeAsync(LIMIT * 20);
      const { length } = store.sent();
      await vi.advanceTimersByTimeAsync(LIMIT * 20);
      expect(store.sent()).toHaveLength(length);
      expect(length).toBeLessThan(8);
      expect(store.names.get('a')).toBe('third');
    });
  });

  describe('before a layout is read', () => {
    const setupRead = async () => {
      const store = await setup();
      store.adapter.getAllCharts = async () =>
        [...store.names].map(([id, name]) => ({ id, name, symbol: '', resolution: '', timestamp: 0 }));
      const read = vi.spyOn(store.adapter, 'getChartContent');
      read.mockClear();
      const pick = (id = 'a') => readPickedLayout(id, store.adapter).then(({ layoutName }) => layoutName);
      return { ...store, pick, read };
    };

    it('are waited for, those behind them included', async () => {
      const store = await setupRead();
      void store.update('a', 'first');
      void store.update('a', 'second');
      const picked = store.pick();
      await store.waiting[0]!.answer();
      expect(store.read).not.toHaveBeenCalled();
      await store.waiting[1]!.answer(new Error('offline'));
      expect(await picked).toBe('first');
      expect(store.read).toHaveBeenCalledTimes(1);
    });

    it('are waited for when they begin during the wait', async () => {
      const store = await setupRead();
      void store.update('a', 'first');
      const picked = store.pick();
      await store.settle();
      void store.update('a', 'second');
      await store.waiting[0]!.answer();
      expect(store.read).not.toHaveBeenCalled();
      await store.waiting[1]!.answer();
      expect(await picked).toBe('second');
      expect(store.read).toHaveBeenCalledTimes(1);
    });

    it('do not hold back a read of another layout', async () => {
      const store = await setupRead();
      void store.update('a', 'a');
      expect(await store.pick('b')).toBe('Untitled');
    });

    it('make it read again when one began or ended during the read', async () => {
      const store = await setupRead();
      let answer = (_content: string) => undefined as void;
      store.read.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
      const picked = store.pick();
      await store.settle();
      void store.update('a', 'during');
      answer('');
      await store.settle();
      expect(store.read).toHaveBeenCalledTimes(1);
      await store.waiting[0]!.answer();
      expect(await picked).toBe('during');
      expect(store.read).toHaveBeenCalledTimes(2);
    });

    it('cannot keep it reading for ever', async () => {
      const store = await setupRead();
      store.read.mockImplementation(async () => {
        void store.update('a', 'again');
        await store.waiting.at(-1)!.answer();
        return '';
      });
      expect(await store.pick()).toBe('again');
      expect(store.read).toHaveBeenCalledTimes(3);
    });

    it('are waited for up to the limit, and once only', async () => {
      const store = await setupRead();
      vi.useFakeTimers();
      try {
        void store.update('a', 'late');
        const picked = store.pick();
        await vi.advanceTimersByTimeAsync(9_900);
        expect(store.read).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(200);
        expect(await picked).toBe('Untitled');
        expect(await store.pick()).toBe('Untitled');
        expect(store.read).toHaveBeenCalledTimes(2);
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
