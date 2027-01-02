// @vitest-environment jsdom
import type { TealchartWidget } from './TealchartWidget';
import type { ResolutionString } from './types';

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createStoreAdapter } from './standalone/store';
import { clearChartStoreCache, getChartStore } from './state/chartState';
import { createMemoryStore } from './test/memoryStore';
import {
  MINUTE,
  openWebChart,
  setupWebChartEnvironment,
  WEB_CHART_START as START,
  teardownWebChartEnvironment,
} from './test/openWebChart';

// The chart loads it on demand, which fake timers do not wait for.
beforeAll(() => import('./transformer'));
beforeEach(setupWebChartEnvironment);
afterEach(teardownWebChartEnvironment);

const settle = () => vi.advanceTimersByTimeAsync(3_000);

/** The same saved layout open on two devices. */
async function openTwice() {
  const { store, items } = createMemoryStore();
  const open = async (chartKey: string, layoutId?: string) => {
    if (layoutId) getChartStore(chartKey).currentLayout.set({ layoutId, layoutName: 'Default' });
    const { widget } = await openWebChart({
      options: { chartKey, save_load_adapter: createStoreAdapter(store), auto_save_delay: 1 },
    });
    await settle();
    return { widget, layout: () => getChartStore(chartKey).currentLayout.get() };
  };
  const here = await open('here');
  addIndicator(here.widget, 'rsi');
  await settle();
  const id = String(here.layout().layoutId);
  const there = await open('there', id);
  return { here, there, id, items, store };
}

const addIndicator = (widget: TealchartWidget, builtinId: string) =>
  widget
    .activeChart()
    .addSavedIndicators([
      { id: `${builtinId}-1`, builtinId, name: builtinId, inputs: {}, isVisible: true, createdAt: 1 },
    ]);
const addLine = (widget: TealchartWidget, id: string) =>
  widget.addUserDrawing(
    {
      id,
      kind: 'horizontalLine',
      paneId: 'main',
      visible: true,
      locked: false,
      createdAt: 1,
      updatedAt: 1,
      price: 200,
      style: { lineColor: '#f5c542', lineWidth: 1, lineStyle: 'solid' },
    },
    { select: false },
  );
const lines = (widget: TealchartWidget) => widget.getUserDrawingState().drawings.map(({ id }) => id);
const indicators = (widget: TealchartWidget) =>
  widget
    .activeChart()
    .getIndicators()
    .map(({ builtinId }) => builtinId);
const button = (label: string) =>
  [...document.querySelectorAll('button')].filter(({ textContent }) => textContent === label);

describe('a layout open on two devices', () => {
  it('shows what the other device saved when nothing is unsaved here', async () => {
    const { here, there } = await openTwice();
    expect(indicators(there.widget)).toEqual(['rsi']);

    addIndicator(there.widget, 'macd');
    await settle();
    expect(indicators(here.widget)).toEqual(['rsi', 'macd']);
  });

  it('leaves the view, the timeframe and the selection alone', async () => {
    const { here, there } = await openTwice();
    addLine(here.widget, 'mine');
    await settle();
    here.widget.selectUserDrawing('mine');
    const chart = here.widget.activeChart();
    chart.setView({ startTime: START + 100 * MINUTE, endTime: START + 160 * MINUTE, priceMin: 150, priceMax: 400 });
    await settle();
    const view = chart.getView();
    const studies = chart.getAllStudies().map(({ id }) => id);
    expect(lines(there.widget)).toEqual(['mine']);

    there.widget.activeChart().setResolution('5' as ResolutionString);
    addLine(there.widget, 'theirs');
    await settle();
    expect(lines(here.widget)).toEqual(['mine', 'theirs']);
    expect(chart.getView()).toEqual(view);
    expect(chart.resolution()).toBe('1');
    expect(here.widget.getUserDrawingState().selection?.drawingId).toBe('mine');
    expect(chart.getAllStudies().map(({ id }) => id)).toEqual(studies);
  });

  it('waits with a change while there are edits to save, then takes it in', async () => {
    const { here, there, store } = await openTwice();
    const { save } = store;
    let answer = () => {};
    store.save = async (...args) => {
      store.save = save;
      const saved = await save(...args);
      await new Promise<void>((resolve) => (answer = resolve));
      return saved;
    };
    addLine(here.widget, 'mine');
    await settle();
    expect(lines(there.widget)).toEqual(['mine']);
    addLine(there.widget, 'theirs');
    await settle();
    expect(lines(here.widget)).toEqual(['mine']);

    answer();
    await settle();
    expect(lines(here.widget)).toEqual(['mine', 'theirs']);
  });

  /** Both edit at once; the other device saves first. */
  async function openConflict() {
    const opened = await openTwice();
    addIndicator(opened.here.widget, 'atr');
    addIndicator(opened.there.widget, 'macd');
    return opened;
  }

  it('asks instead of writing over a newer save, and can load that one', async () => {
    const { here, there, id, items } = await openConflict();
    await settle();
    const stored = items.get(`layout:${id}`)!.data;
    const [load] = button('Load the newer one');
    expect(load).toBeTruthy();

    // Nothing more is written meanwhile, whatever is edited here.
    const [loser, winner] =
      indicators(here.widget).includes('atr') && stored.includes('macd') ? [here, there] : [there, here];
    addIndicator(loser.widget, 'obv');
    await settle();
    expect(items.get(`layout:${id}`)!.data).toBe(stored);

    load.click();
    await settle();
    expect(indicators(loser.widget)).toEqual(indicators(winner.widget));
    expect(items.size).toBe(1);
  });

  it('can keep both, as a copy', async () => {
    const { here, there, id, items } = await openConflict();
    await settle();
    const stored = items.get(`layout:${id}`)!.data;
    button('Save mine as a copy')[0].click();
    await settle();

    expect(items.get(`layout:${id}`)!.data).toBe(stored);
    expect([...items.values()].map(({ name }) => name)).toEqual(['Default', 'Default (copy)']);
    const names = [here, there].map(({ layout }) => layout().layoutName);
    expect(names.sort()).toEqual(['Default', 'Default (copy)']);
  });
});

describe('which layout was open, kept in the store', () => {
  async function openAgain(answer: (stored: string | null) => Promise<string | null>) {
    const { store, items } = createMemoryStore();
    const settings = new Map<string, string>();
    const open = (getItem: (key: string) => Promise<string | null>) =>
      openWebChart({
        options: {
          chartKey: 'main',
          save_load_adapter: createStoreAdapter(store),
          auto_save_delay: 1,
          settingsStorage: { getItem, setItem: async (key, value) => void settings.set(key, value) },
        },
      });
    const first = await open(async () => null);
    await settle();
    addLine(first.widget, 'saved');
    await settle();
    first.widget.remove();
    // Another browser of the same user.
    clearChartStoreCache();
    localStorage.clear();
    const second = await open((key) => answer(settings.get(key) ?? null));
    return { items, settings, widget: second.widget };
  }

  it('waits for the answer, and then keeps what was drawn meanwhile', async () => {
    let answer = () => {};
    const answered = new Promise<void>((resolve) => (answer = resolve));
    const { items, widget } = await openAgain((stored) => answered.then(() => stored));
    addLine(widget, 'early');
    await settle();
    expect(lines(widget)).toEqual(['early']);
    expect(items.size).toBe(1);

    answer();
    await settle();
    expect(lines(widget).sort()).toEqual(['early', 'saved']);
    expect(items.size).toBe(1);
    expect(Object.keys(localStorage)).toEqual([]);
  });

  it('starts a new layout when the answer fails, so the work is saved', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { items, widget } = await openAgain(() => Promise.reject(new Error('offline')));
    addLine(widget, 'mine');
    await settle();
    expect(items.size).toBe(2);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('which layout was open'), expect.any(Error));
  });
});
