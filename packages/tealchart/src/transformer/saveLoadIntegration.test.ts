import type { ChartSettings } from '../state/chartState';
import type { ISaveLoadAdapter } from './saveLoadIntegration';
import type { UserDrawing } from '../drawings';
import type { ResolutionString } from '../types';
import type { TvChartContent, TvChartData } from './types';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createUserDrawingState } from '../drawings';
import { readLayoutDrawings } from '../drawings/marketDrawings';
import { LayoutWriteOvertakenError } from './layoutWriteOrder';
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
    async function setupLate(...later: (string | { rename: string })[]) {
      const store = await setup();
      const first = store.update('a', 'first');
      const results = later.map((write) =>
        typeof write === 'string'
          ? store.update('a', write)
          : renameTealchartLayout('a', write.rename, store.adapter).catch((error: Error) => error),
      );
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

    it('do not count the late one as saved once a newer one was sent', async () => {
      const store = await setupLate('second');
      expect(await store.first).toBeInstanceOf(LayoutWriteOvertakenError);
      await store.waiting[0]!.answer();
      expect(store.sent()).toEqual(['first', 'second', 'second']);
    });

    it.each([undefined, new Error('offline')])('are sent again over the late one (%s)', async (error) => {
      const store = await setupLate('second', 'third');
      await store.waiting[0]!.answer(error);
      expect(store.sent()).toEqual(['first', 'second', 'third', 'third']);
      await store.waiting[3]!.answer();
      expect(store.names.get('a')).toBe('third');
    });

    it('are sent again in their order, a rename included', async () => {
      const store = await setupLate('second', { rename: 'renamed' });
      await store.waiting[0]!.answer();
      expect(store.sent().slice(3)).toEqual(['second']);
      await store.waiting[3]!.answer();
      expect(store.sent().slice(3)).toEqual(['second', 'renamed']);
      await store.waiting[4]!.answer();
      expect(store.names.get('a')).toBe('renamed');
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
