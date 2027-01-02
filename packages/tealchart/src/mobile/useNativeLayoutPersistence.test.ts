import type { ChartSettings } from '../state/chartState';
import type { ISaveLoadAdapter } from '../transformer/saveLoadIntegration';
import type { TealchartKeyValueStorage } from '../transformer/storageSaveLoadAdapter';
import type { ResolutionString } from '../types';

import { act, renderHook, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { Alert } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_LAYOUT_NAME } from '../layoutDefaults';
import { clearChartStoreCache, getChartStore } from '../state/chartState';
import { CHART_SETTINGS_VERSION } from '../state/safeDeepMerge';
import { loadAsTealchart, saveTealchartLayout, updateTealchartLayout } from '../transformer/saveLoadIntegration';
import { StorageSaveLoadAdapter } from '../transformer/storageSaveLoadAdapter';
import {
  loadNativeCurrentLayoutState,
  resolveNativeDefaultLayoutPersistence,
  saveNativeCurrentLayoutState,
  shouldRestoreNativeLayoutViewport,
  useNativeLayoutPersistence,
} from './useNativeLayoutPersistence';

function createMemoryStorage(): TealchartKeyValueStorage & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    removeItem: (key) => {
      values.delete(key);
    },
  };
}

describe('restoring a saved layout viewport', () => {
  it('restores it on the market it was saved from', () => {
    expect(shouldRestoreNativeLayoutViewport({ layoutSymbol: 'BTCUSDT', symbol: 'BTCUSDT' })).toBe(true);
  });

  // The host owns the symbol, so a layout saved elsewhere still applies here -
  // but its price range belongs to that other market and would pin the axis to
  // prices this one never trades at.
  it('drops it when the layout was saved on another market', () => {
    expect(shouldRestoreNativeLayoutViewport({ layoutSymbol: 'BTCUSDT', symbol: 'XIAOMIUSDT' })).toBe(false);
  });

  it('drops it when the layout records no symbol to check against', () => {
    expect(shouldRestoreNativeLayoutViewport({ layoutSymbol: undefined, symbol: 'XIAOMIUSDT' })).toBe(false);
    expect(shouldRestoreNativeLayoutViewport({ layoutSymbol: '', symbol: 'XIAOMIUSDT' })).toBe(false);
  });
});

describe('native layout persistence defaults', () => {
  it('creates a chart-key scoped storage adapter from native key/value storage', async () => {
    const storage = createMemoryStorage();
    const resolved = resolveNativeDefaultLayoutPersistence({
      chartKey: 'native-chart',
      storage,
    });

    expect(resolved.autoSaveDelay).toBe(1);
    const layoutId = await resolved.saveLoadAdapter!.saveChart({
      content: '{}',
      name: 'Default',
      resolution: '15',
      symbol: 'BTC',
    });

    expect(storage.values.has('tealstreet:tealchart:native-chart:native-layouts:index')).toBe(true);
    expect(storage.values.has(`tealstreet:tealchart:native-chart:native-layouts:chart:${layoutId}`)).toBe(true);
    expect(resolved.currentLayoutStorage).toBe(storage);
    expect(resolved.currentLayoutStorageKey).toBe('tealstreet:tealchart:native-chart:native-current-layout');
  });

  it('does not create default persistence when disabled or no storage is available', () => {
    expect(
      resolveNativeDefaultLayoutPersistence({
        chartKey: 'native-chart',
        disableDefaultLayoutPersistence: true,
        storage: createMemoryStorage(),
      }).saveLoadAdapter,
    ).toBeNull();
    expect(
      resolveNativeDefaultLayoutPersistence({
        chartKey: 'native-chart',
        disableDefaultLayoutPersistence: true,
        storage: createMemoryStorage(),
      }).currentLayoutStorage,
    ).toBeNull();

    expect(
      resolveNativeDefaultLayoutPersistence({
        chartKey: 'native-chart',
        storage: null,
      }).saveLoadAdapter,
    ).toBeNull();
  });

  it('persists the selected native layout through chart-keyed key/value storage', async () => {
    const storage = createMemoryStorage();
    const key = 'tealstreet:tealchart:native-chart:native-current-layout';

    await saveNativeCurrentLayoutState(storage, key, { layoutId: 'layout-1', layoutName: 'Scalp' });

    expect(await loadNativeCurrentLayoutState(storage, key)).toEqual({
      layoutId: 'layout-1',
      layoutName: 'Scalp',
    });
  });

  it('clears invalid or empty selected native layout state', async () => {
    const storage = createMemoryStorage();
    const key = 'tealstreet:tealchart:native-chart:native-current-layout';

    await saveNativeCurrentLayoutState(storage, key, { layoutId: 'layout-1', layoutName: 'Scalp' });
    await saveNativeCurrentLayoutState(storage, key, { layoutId: null, layoutName: null });

    expect(storage.values.has(key)).toBe(false);

    storage.values.set(key, JSON.stringify({ layoutId: 'layout-1' }));
    expect(await loadNativeCurrentLayoutState(storage, key)).toBeNull();
  });
});

// AGT-104/AGT-148: the layout restored when the chart mounts opens centred on the
// newest candle, while one the user picks later restores where it was left. The
// apply callback is told which one it is.
describe('native layout apply context', () => {
  afterEach(() => clearChartStoreCache());

  const settings: ChartSettings = {
    symbol: 'BTCUSDT',
    interval: '60' as ResolutionString,
    showVolume: true,
    showIndicatorOutputAxisLabels: true,
    volumeHeight: 0.2,
    chartType: 'candle',
    autoScale: true,
    indicators: [],
    viewport: { startTime: 1_000, endTime: 2_000, priceMin: 10, priceMax: 20 },
    version: CHART_SETTINGS_VERSION,
  };

  it('marks the mount restore as a cold launch and a picked layout as not one', async () => {
    const storage = createMemoryStorage();
    const persistence = resolveNativeDefaultLayoutPersistence({ chartKey: 'apply-context', storage });
    const layoutId = await saveTealchartLayout(settings, DEFAULT_LAYOUT_NAME, persistence.saveLoadAdapter!);
    const onApplyLayout = vi.fn();

    const { result } = renderHook(() =>
      useNativeLayoutPersistence({
        chartStore: getChartStore('apply-context'),
        currentLayoutStorage: persistence.currentLayoutStorage,
        currentLayoutStorageKey: persistence.currentLayoutStorageKey,
        currentSettings: settings,
        onApplyLayout,
        readyToCreateDefaultLayout: false,
        saveLoadAdapter: persistence.saveLoadAdapter,
      }),
    );

    await waitFor(() => expect(result.current.initialLayoutLoaded).toBe(true));
    expect(onApplyLayout).toHaveBeenCalledTimes(1);
    expect(onApplyLayout.mock.calls[0]![1]).toEqual({ coldLaunch: true });

    await act(() => result.current.loadNativeLayout(layoutId));
    expect(onApplyLayout).toHaveBeenCalledTimes(2);
    expect(onApplyLayout.mock.calls[1]![1]?.coldLaunch).not.toBe(true);
  });
});

describe('a layout picked before the autosave', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    clearChartStoreCache();
  });

  const base: ChartSettings = {
    symbol: 'BTCUSDT',
    interval: '60' as ResolutionString,
    showVolume: true,
    showIndicatorOutputAxisLabels: true,
    volumeHeight: 0.2,
    chartType: 'candle',
    autoScale: true,
    indicators: [],
    version: CHART_SETTINGS_VERSION,
  };
  const at = (interval: string): ChartSettings => ({ ...base, interval: interval as ResolutionString });

  type HookProps = { settings: ChartSettings; store: ReturnType<typeof getChartStore>; adapter?: ISaveLoadAdapter };

  /** A chart on the Default layout (60m), beside a layout A (5m), with one unsaved edit (240m). */
  async function setup(chartKey: string, autoSaveDelay = 60) {
    const persistence = resolveNativeDefaultLayoutPersistence({ chartKey, storage: createMemoryStorage() });
    const adapter = persistence.saveLoadAdapter!;
    const current = await saveTealchartLayout(at('60'), DEFAULT_LAYOUT_NAME, adapter);
    const a = await saveTealchartLayout(at('5'), 'A', adapter);
    const chartStore = getChartStore(chartKey);
    const onApplyLayout = vi.fn();
    const hook = renderHook(
      ({ settings, store, adapter: used = adapter }: HookProps) =>
        useNativeLayoutPersistence({
          autoSaveDelay,
          chartStore: store,
          currentLayoutStorage: persistence.currentLayoutStorage,
          currentLayoutStorageKey: persistence.currentLayoutStorageKey,
          currentSettings: settings,
          onApplyLayout,
          readyToCreateDefaultLayout: false,
          saveLoadAdapter: used,
        }),
      { initialProps: { settings: at('60'), store: chartStore } as HookProps },
    );
    await waitFor(() => expect(hook.result.current.initialLayoutLoaded).toBe(true));
    onApplyLayout.mockClear();
    const edit = (interval: string) => {
      hook.rerender({ settings: at(interval), store: chartStore });
      act(() => hook.result.current.markNativeLayoutDirty());
    };
    edit('240');
    const load = (id: string) => hook.result.current.loadNativeLayout(id);
    const pick = async (id: string) => {
      let applied = false;
      await act(async () => {
        applied = await load(id);
      });
      return applied;
    };
    const saved = async (id: string) => (await loadAsTealchart(id, adapter)).data.interval;
    /** The host moves the hook to another chart's store, whose settings are on 1D. */
    const swapStore = () => {
      const store = getChartStore(`${chartKey}-next`);
      act(() => hook.rerender({ settings: at('1D'), store }));
      return store;
    };
    return { a, adapter, chartStore, current, edit, hook, load, onApplyLayout, pick, saved, swapStore };
  }

  it('saves the edit to the layout being left', async () => {
    const chart = await setup('native-pick-saves');
    const ask = vi.spyOn(Alert, 'alert');
    expect(await chart.pick(chart.a)).toBe(true);

    expect(await chart.saved(chart.current)).toBe('240');
    expect(await chart.saved(chart.a)).toBe('5');
    expect(chart.onApplyLayout.mock.calls[0]![0].interval).toBe('5');
    expect(chart.chartStore.currentLayout.get().layoutId).toBe(chart.a);
    expect(ask).not.toHaveBeenCalled();
  });

  it('keeps the edit when the layout on the chart is picked again', async () => {
    const chart = await setup('native-pick-same');
    await chart.pick(chart.current);
    expect(chart.onApplyLayout.mock.calls[0]![0].interval).toBe('240');
  });

  it('saves an edit made while the pick is loading', async () => {
    const chart = await setup('native-pick-late-edit');
    const { getAllCharts } = chart.adapter;
    let release = () => undefined as void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const list = vi.spyOn(chart.adapter, 'getAllCharts').mockImplementationOnce(async () => {
      await gate;
      return getAllCharts.call(chart.adapter);
    });
    const picking = chart.load(chart.a);
    await vi.waitFor(() => expect(list).toHaveBeenCalled());
    chart.edit('15');
    release();
    await act(async () => void (await picking));
    expect(await chart.saved(chart.current)).toBe('15');
    expect(chart.chartStore.currentLayout.get().layoutId).toBe(chart.a);
  });

  it('writes after a save that is still running', async () => {
    const chart = await setup('native-pick-running-save', 0.02);
    const { updateChart } = chart.adapter;
    let release = () => undefined as void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const write = vi.spyOn(chart.adapter, 'updateChart').mockImplementationOnce(async (...args) => {
      await gate;
      return updateChart.apply(chart.adapter, args);
    });
    await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(1));
    chart.edit('15');
    const picking = chart.load(chart.a);
    await vi.advanceTimersByTimeAsync(100);
    expect(write).toHaveBeenCalledTimes(1);
    release();
    await act(async () => void (await picking));

    expect(await chart.saved(chart.current)).toBe('15');
    expect(chart.chartStore.currentLayout.get().layoutId).toBe(chart.a);
  });

  it.each([true, false])('asks before it drops an edit it could not save (answer: %s)', async (answer) => {
    const chart = await setup(`native-pick-fails-${answer}`);
    const ask = vi
      .spyOn(Alert, 'alert')
      .mockImplementation((_title, _message, buttons) => buttons?.[answer ? 1 : 0]?.onPress?.());
    vi.spyOn(chart.adapter, 'updateChart').mockRejectedValue(new Error('offline'));
    expect(await chart.pick(chart.a)).toBe(answer);

    expect(ask).toHaveBeenCalledTimes(1);
    expect(chart.onApplyLayout).toHaveBeenCalledTimes(answer ? 1 : 0);
    expect(chart.chartStore.currentLayout.get().layoutId).toBe(answer ? chart.a : chart.current);
    expect(chart.chartStore.isDirty.get()).toBe(!answer);
  });

  it('writes nothing for a chart that does not autosave', async () => {
    const chart = await setup('native-pick-no-autosave', 0);
    await chart.pick(chart.a);
    expect(await chart.saved(chart.current)).toBe('60');
  });

  /** Holds the adapter's next call back until released. */
  function holdBack(adapter: object, method: 'updateChart' | 'getAllCharts' | 'saveChart') {
    const target = adapter as Record<string, (...args: unknown[]) => Promise<unknown>>;
    const original = target[method]!;
    let release = () => undefined as void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const call = vi.spyOn(target, method).mockImplementationOnce(async (...args) => {
      await gate;
      return original.apply(adapter, args);
    });
    return { call, release: () => release() };
  }

  it('writes, asks and loads nothing more once the chart moved to another store', async () => {
    const chart = await setup('native-pick-swap', 0.02);
    const ask = vi.spyOn(Alert, 'alert');
    const write = holdBack(chart.adapter, 'updateChart');
    await vi.waitFor(() => expect(write.call).toHaveBeenCalledTimes(1));
    chart.edit('15');
    const picking = chart.load(chart.a);
    const next = chart.swapStore();
    write.release();
    await act(async () => void (await picking));
    await vi.advanceTimersByTimeAsync(200);

    expect(write.call).toHaveBeenCalledTimes(1);
    expect(await chart.saved(chart.current)).toBe('240');
    expect(await chart.saved(chart.a)).toBe('5');
    expect(ask).not.toHaveBeenCalled();
    expect(chart.onApplyLayout.mock.calls.every(([, context]) => context?.coldLaunch)).toBe(true);
    expect(next.isDirty.get()).toBe(false);
  });

  it.each([60, 0])('keeps an edit saved by hand while the same layout is loading (autosave %s)', async (delay) => {
    const chart = await setup(`native-pick-same-saved-${delay}`, delay);
    await act(async () => void (await chart.hook.result.current.saveNativeLayoutNow()));
    const { getChartContent } = chart.adapter;
    let release = () => undefined as void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const read = vi.spyOn(chart.adapter, 'getChartContent').mockImplementationOnce(async (id) => {
      const content = await getChartContent.call(chart.adapter, id);
      await gate;
      return content;
    });
    const picking = chart.load(chart.current);
    await vi.waitFor(() => expect(read).toHaveBeenCalled());
    chart.edit('15');
    await act(async () => void (await chart.hook.result.current.saveNativeLayoutNow()));
    expect(chart.chartStore.isDirty.get()).toBe(false);
    release();
    await act(async () => void (await picking));

    expect(chart.onApplyLayout.mock.calls.map(([settings]) => settings.interval)).toEqual(['15']);
    expect(await chart.saved(chart.current)).toBe('15');
  });

  it('opens a layout with the save that was still on its way to it', async () => {
    const chart = await setup('native-pick-waits-for-save', 0);
    const write = holdBack(chart.adapter, 'updateChart');
    let saving: Promise<void> = Promise.resolve();
    act(() => void (saving = chart.hook.result.current.saveNativeLayoutNow()));
    await vi.waitFor(() => expect(write.call).toHaveBeenCalled());
    await chart.pick(chart.a);
    const picking = chart.load(chart.current);
    await act(async () => void (await vi.advanceTimersByTimeAsync(5_000)));
    expect(chart.chartStore.currentLayout.get().layoutId).toBe(chart.a);
    write.release();
    await act(async () => void (await Promise.all([saving, picking])));

    expect(chart.onApplyLayout.mock.lastCall![0].interval).toBe('240');
    expect(chart.chartStore.currentLayout.get().layoutId).toBe(chart.current);
  });

  it.each(['lands', 'never answers'])('opens after the save of the store it left (%s)', async (end) => {
    const chart = await setup(`native-start-after-save-${end}`, 0.02);
    const write = holdBack(chart.adapter, 'updateChart');
    await vi.waitFor(() => expect(write.call).toHaveBeenCalled());
    const next = chart.swapStore();
    await act(async () => void (await vi.advanceTimersByTimeAsync(5_000)));
    expect(chart.hook.result.current.initialLayoutLoaded).toBe(false);
    if (end === 'lands') write.release();
    await act(async () => void (await vi.advanceTimersByTimeAsync(end === 'lands' ? 5 : 6_000)));

    expect(chart.hook.result.current.initialLayoutLoaded).toBe(true);
    expect(chart.onApplyLayout.mock.calls.map(([settings]) => settings.interval)).toEqual([
      end === 'lands' ? '240' : '60',
    ]);
    expect(next.currentLayout.get().layoutId).toBe(chart.current);
  });

  it('saves edits to a layout picked while the startup layout waits for a save', async () => {
    const chart = await setup('native-pick-while-starting', 0.02);
    const write = holdBack(chart.adapter, 'updateChart');
    await vi.waitFor(() => expect(write.call).toHaveBeenCalled());
    const next = chart.swapStore();
    await chart.pick(chart.a);
    chart.hook.rerender({ settings: at('15'), store: next });
    act(() => chart.hook.result.current.markNativeLayoutDirty());
    await act(async () => void (await vi.advanceTimersByTimeAsync(100)));
    expect(await chart.saved(chart.a)).toBe('15');

    write.release();
    await act(async () => void (await vi.advanceTimersByTimeAsync(5)));
    expect(next.currentLayout.get().layoutId).toBe(chart.a);
    expect(chart.onApplyLayout).toHaveBeenCalledTimes(1);
  });

  it('keeps an edit saved by hand while the pick waits for an earlier save', async () => {
    const chart = await setup('native-pick-same-saved-twice', 0);
    const saves: Promise<void>[] = [];
    const save = () => act(() => void saves.push(chart.hook.result.current.saveNativeLayoutNow()));
    const first = holdBack(chart.adapter, 'updateChart');
    save();
    await vi.waitFor(() => expect(first.call).toHaveBeenCalledTimes(1));
    const picking = chart.load(chart.current);
    await vi.advanceTimersByTimeAsync(5);
    chart.edit('15');
    save();
    const second = holdBack(chart.adapter, 'updateChart');
    first.release();
    await act(async () => void (await vi.advanceTimersByTimeAsync(20)));
    second.release();
    await act(async () => void (await Promise.all([...saves, picking])));

    expect(chart.onApplyLayout.mock.calls.map(([settings]) => settings.interval)).toEqual(['15']);
    expect(await chart.saved(chart.current)).toBe('15');
  });

  it.each(['a rename', 'a failed save as'])('still opens the startup layout after %s meanwhile', async (action) => {
    const chart = await setup(`native-start-during-${action}`, 0.02);
    const write = holdBack(chart.adapter, 'updateChart');
    await vi.waitFor(() => expect(write.call).toHaveBeenCalled());
    const next = chart.swapStore();
    next.currentLayout.set({ layoutId: chart.current, layoutName: DEFAULT_LAYOUT_NAME });
    await act(async () => void (await vi.advanceTimersByTimeAsync(5)));
    vi.spyOn(chart.adapter, 'saveChart').mockRejectedValueOnce(new Error('offline'));
    const { renameNativeLayout, saveNativeLayoutAs } = chart.hook.result.current;
    let acting: Promise<unknown> = Promise.resolve();
    act(() => {
      acting = (action === 'a rename' ? renameNativeLayout(chart.current, 'New') : saveNativeLayoutAs('Copy')).catch(
        (error: Error) => error,
      );
    });
    await act(async () => void (await vi.advanceTimersByTimeAsync(5)));
    write.release();
    await act(async () => void (await acting));
    await act(async () => void (await vi.advanceTimersByTimeAsync(100)));

    expect(chart.onApplyLayout.mock.calls.map(([settings]) => settings.interval)).toEqual(['240']);
    expect(next.currentLayout.get()).toEqual({
      layoutId: chart.current,
      layoutName: action === 'a rename' ? 'New' : DEFAULT_LAYOUT_NAME,
    });
    expect(await chart.saved(chart.current)).toBe('240');
  });

  /** Makes applying a layout take a while, as adding its indicators does, and tells how many ran at once. */
  function applySlowly(chart: Awaited<ReturnType<typeof setup>>, failsAt?: string) {
    const applied = { now: 0, most: 0 };
    chart.onApplyLayout.mockImplementation(async ({ interval }: ChartSettings) => {
      applied.most = Math.max(applied.most, (applied.now += 1));
      await new Promise((resolve) => setTimeout(resolve, 50));
      applied.now -= 1;
      if (interval === failsAt) throw new Error('not applied');
    });
    return applied;
  }

  it('applies one layout at a time when the current one is picked while startup waits', async () => {
    const chart = await setup('native-start-pick-current', 0.02);
    const applied = applySlowly(chart);
    const write = holdBack(chart.adapter, 'updateChart');
    await vi.waitFor(() => expect(write.call).toHaveBeenCalled());
    const next = chart.swapStore();
    const picking = chart.hook.result.current.loadNativeLayout(chart.current);
    await act(async () => void (await vi.advanceTimersByTimeAsync(5)));
    write.release();
    await act(async () => void (await vi.advanceTimersByTimeAsync(300)));

    expect(await picking).toBe(true);
    expect(applied.most).toBe(1);
    expect(chart.onApplyLayout.mock.lastCall![0].interval).toBe('240');
    expect(next.currentLayout.get().layoutId).toBe(chart.current);
  });

  it('applies the newest pick last when the one before it is still being applied', async () => {
    const chart = await setup('native-pick-during-apply', 0);
    const applied = applySlowly(chart);
    const first = chart.load(chart.a);
    await act(async () => void (await vi.advanceTimersByTimeAsync(20)));
    const second = chart.load(chart.current);
    await act(async () => void (await vi.advanceTimersByTimeAsync(300)));

    expect(await Promise.all([first, second])).toEqual([true, true]);
    expect(applied.most).toBe(1);
    expect(chart.onApplyLayout.mock.calls.map(([settings]) => settings.interval)).toEqual(['5', '60']);
    expect(chart.chartStore.currentLayout.get().layoutId).toBe(chart.current);
  });

  it('opens the startup layout after a pick that could not be applied', async () => {
    const chart = await setup('native-start-pick-fails', 0.02);
    applySlowly(chart, '5');
    const write = holdBack(chart.adapter, 'updateChart');
    await vi.waitFor(() => expect(write.call).toHaveBeenCalled());
    const next = chart.swapStore();
    const picking = chart.hook.result.current.loadNativeLayout(chart.a).catch((error: Error) => error);
    await act(async () => void (await vi.advanceTimersByTimeAsync(20)));
    write.release();
    await act(async () => void (await vi.advanceTimersByTimeAsync(300)));

    expect(await picking).toBeInstanceOf(Error);
    expect(chart.hook.result.current.initialLayoutLoaded).toBe(true);
    expect(chart.onApplyLayout.mock.lastCall![0].interval).toBe('240');
    expect(next.currentLayout.get().layoutId).toBe(chart.current);
  });

  it('does not bring back a startup layout deleted while it is being applied', async () => {
    const chart = await setup('native-start-apply-delete', 0);
    applySlowly(chart);
    const next = chart.swapStore();
    next.currentLayout.set({ layoutId: chart.current, layoutName: DEFAULT_LAYOUT_NAME });
    await act(async () => void (await vi.advanceTimersByTimeAsync(20)));
    expect(chart.onApplyLayout).toHaveBeenCalledTimes(1);
    await act(() => chart.hook.result.current.deleteNativeLayout(chart.current));
    await act(async () => void (await vi.advanceTimersByTimeAsync(100)));

    expect(next.currentLayout.get().layoutId).toBeNull();
    expect(chart.hook.result.current.initialLayoutLoaded).toBe(true);
  });

  it('leaves the chart alone when its startup layout is deleted or saved as another meanwhile', async () => {
    for (const action of ['delete', 'save as']) {
      const chart = await setup(`native-start-superseded-${action}`, 0.02);
      const write = holdBack(chart.adapter, 'updateChart');
      await vi.waitFor(() => expect(write.call).toHaveBeenCalled());
      const next = chart.swapStore();
      next.currentLayout.set({ layoutId: chart.current, layoutName: DEFAULT_LAYOUT_NAME });
      await act(async () => void (await vi.advanceTimersByTimeAsync(5)));
      const { deleteNativeLayout, saveNativeLayoutAs } = chart.hook.result.current;
      await act(() => (action === 'delete' ? deleteNativeLayout(chart.current) : saveNativeLayoutAs('Copy')));
      write.release();
      await act(async () => void (await vi.advanceTimersByTimeAsync(100)));

      expect(chart.onApplyLayout).not.toHaveBeenCalled();
      const { layoutId, layoutName } = next.currentLayout.get();
      expect(layoutName).toBe(action === 'delete' ? DEFAULT_LAYOUT_NAME : 'Copy');
      expect(layoutId).not.toBe(chart.current);
      expect(await chart.saved(String(layoutId))).toBe('1D');
      chart.hook.unmount();
    }
  });

  it.each(['lands', 'fails', 'never answers'])('opens the startup layout only without a save as (%s)', async (end) => {
    const chart = await setup(`native-start-during-save-as-${end}`, 0);
    const next = chart.swapStore();
    const { getChartContent } = chart.adapter;
    const read = vi.spyOn(chart.adapter, 'getChartContent').mockImplementation(async (id) => {
      const content = await getChartContent.call(chart.adapter, id);
      await new Promise((resolve) => setTimeout(resolve, 50));
      return content;
    });
    const create = holdBack(chart.adapter, 'saveChart');
    if (end === 'fails') {
      create.call.mockReset().mockImplementationOnce(async () => {
        await new Promise((resolve) => setTimeout(resolve, 200));
        throw new Error('offline');
      });
    }
    act(() => void chart.hook.result.current.saveNativeLayoutAs('Copy').catch(() => undefined));
    await act(async () => void (await vi.advanceTimersByTimeAsync(150)));
    expect(chart.onApplyLayout).not.toHaveBeenCalled();
    if (end === 'lands') create.release();
    await act(async () => void (await vi.advanceTimersByTimeAsync(end === 'never answers' ? 10_500 : 500)));
    read.mockRestore();

    expect(chart.hook.result.current.initialLayoutLoaded).toBe(true);
    const applied = chart.onApplyLayout.mock.calls.map(([settings]) => settings.interval);
    expect(applied).toEqual(end === 'lands' ? [] : ['60']);
    expect(next.currentLayout.get().layoutName).toBe(end === 'lands' ? 'Copy' : DEFAULT_LAYOUT_NAME);
  });

  /** Like the chart, draws the settings of an applied layout after applying it, and not before `release`. */
  async function openSlowly(key: string) {
    const chart = await setup(key, 0);
    let release = () => undefined as void;
    let fails = false;
    let gate!: Promise<void>;
    const hold = () => void (gate = new Promise<void>((resolve) => (release = resolve)));
    hold();
    const next = getChartStore(`${key}-next`);
    next.currentLayout.set({ layoutId: chart.current, layoutName: DEFAULT_LAYOUT_NAME });
    chart.hook.unmount();
    const onApply = vi.fn();
    const hook = renderHook(
      ({ store }) => {
        const [settings, setSettings] = useState(at('1D'));
        return useNativeLayoutPersistence({
          autoSaveDelay: 0,
          chartStore: store,
          currentLayoutStorage: null,
          currentLayoutStorageKey: null,
          currentSettings: settings,
          onApplyLayout: async (applied) => {
            onApply(applied.interval);
            await gate;
            if (fails) throw new Error('not applied');
            setSettings(applied);
          },
          readyToCreateDefaultLayout: false,
          saveLoadAdapter: chart.adapter,
        });
      },
      { initialProps: { store: next } },
    );
    await vi.waitFor(() => expect(onApply).toHaveBeenCalledWith('60'));
    const saveAs = () => {
      let saving!: Promise<unknown>;
      act(() => void (saving = hook.result.current.saveNativeLayoutAs('Copy').catch((error: Error) => error)));
      return saving;
    };
    const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(50)));
    return { chart, hold, hook, next, onApply, release: () => release(), saveAs, settle, fail: () => (fails = true) };
  }

  it('saves the startup layout under the new name when a save as comes while it is being applied', async () => {
    const { chart, next, release, saveAs, settle } = await openSlowly('native-start-apply-save-as');
    const saving = saveAs();
    await settle();
    release();
    await settle();

    expect(await saving).toBeUndefined();
    const { layoutId, layoutName } = next.currentLayout.get();
    expect(layoutName).toBe('Copy');
    expect(await chart.saved(String(layoutId))).toBe('60');
    expect(await chart.saved(chart.current)).toBe('60');
  });

  it('saves a picked layout under the new name when a save as comes while it is being applied', async () => {
    const { chart, hold, hook, next, onApply, release, saveAs, settle } = await openSlowly('native-pick-apply-save-as');
    release();
    await settle();
    hold();
    act(() => void hook.result.current.loadNativeLayout(chart.a));
    await settle();
    expect(onApply.mock.calls).toEqual([['60'], ['5']]);
    const saving = saveAs();
    await settle();
    release();
    await settle();

    expect(await saving).toBeUndefined();
    const { layoutId, layoutName } = next.currentLayout.get();
    expect(layoutName).toBe('Copy');
    expect(await chart.saved(String(layoutId))).toBe('5');
    expect(await chart.saved(chart.a)).toBe('5');
  });

  it('saves what the chart shows when the layout before a save as could not be applied', async () => {
    const { chart, fail, next, release, saveAs, settle } = await openSlowly('native-start-fails-save-as');
    const saving = saveAs();
    fail();
    release();
    await settle();

    expect(await saving).toBeUndefined();
    const { layoutId, layoutName } = next.currentLayout.get();
    expect(layoutName).toBe('Copy');
    expect(await chart.saved(String(layoutId))).toBe('1D');
  });

  it.each(['closes', 'moves to another store'])(
    'says a waiting save as did not happen when the chart %s',
    async (how) => {
      const { chart, hook, release, saveAs, settle } = await openSlowly(`native-save-as-left-${how}`);
      const saving = saveAs();
      await settle();
      if (how === 'closes') hook.unmount();
      else act(() => hook.rerender({ store: getChartStore('native-save-as-left-other') }));
      release();
      await settle();

      expect(await saving).toBeInstanceOf(Error);
      expect((await chart.adapter.getAllCharts()).map(({ name }) => name)).not.toContain('Copy');
    },
  );

  it('writes an edit made during a save as to the new layout before the startup layout has loaded', async () => {
    const chart = await setup('native-start-edit-during-save-as', 0.02);
    const read = holdBack(chart.adapter, 'getAllCharts');
    const next = chart.swapStore();
    const create = holdBack(chart.adapter, 'saveChart');
    act(() => void chart.hook.result.current.saveNativeLayoutAs('Copy'));
    chart.hook.rerender({ settings: at('15'), store: next });
    act(() => chart.hook.result.current.markNativeLayoutDirty());
    create.release();
    await act(async () => void (await vi.advanceTimersByTimeAsync(200)));
    read.release();
    await act(async () => void (await vi.advanceTimersByTimeAsync(200)));

    const { layoutId, layoutName } = next.currentLayout.get();
    expect(layoutName).toBe('Copy');
    expect(await chart.saved(String(layoutId))).toBe('15');
    expect(next.isDirty.get()).toBe(false);
    expect(chart.onApplyLayout).not.toHaveBeenCalled();
  });

  it('applies what was written to a picked layout while another was being applied', async () => {
    const chart = await setup('native-pick-written-during-apply', 0);
    applySlowly(chart);
    const first = chart.load(chart.current);
    await act(async () => void (await vi.advanceTimersByTimeAsync(20)));
    const second = chart.load(chart.a);
    await act(async () => void (await vi.advanceTimersByTimeAsync(10)));
    await updateTealchartLayout(chart.a, at('15'), 'Renamed', chart.adapter);
    await act(async () => void (await vi.advanceTimersByTimeAsync(300)));
    await act(async () => void (await Promise.all([first, second])));

    expect(chart.onApplyLayout.mock.calls.map(([settings]) => settings.interval)).toEqual(['60', '15']);
    expect(chart.chartStore.currentLayout.get()).toEqual({ layoutId: chart.a, layoutName: 'Renamed' });
  });

  it('applies what was written to the startup layout while a failing pick was being applied', async () => {
    const chart = await setup('native-start-written-during-apply', 0);
    applySlowly(chart, '5');
    const read = holdBack(chart.adapter, 'getAllCharts');
    const next = chart.swapStore();
    next.currentLayout.set({ layoutId: chart.current, layoutName: DEFAULT_LAYOUT_NAME });
    await vi.waitFor(() => expect(read.call).toHaveBeenCalled());
    const picking = chart.hook.result.current.loadNativeLayout(chart.a).catch((error: Error) => error);
    await act(async () => void (await vi.advanceTimersByTimeAsync(20)));
    read.release();
    await act(async () => void (await vi.advanceTimersByTimeAsync(10)));
    await updateTealchartLayout(chart.current, at('15'), DEFAULT_LAYOUT_NAME, chart.adapter);
    await act(async () => void (await vi.advanceTimersByTimeAsync(300)));

    expect(await picking).toBeInstanceOf(Error);
    expect(chart.onApplyLayout.mock.calls.map(([settings]) => settings.interval)).toEqual(['5', '15']);
  });

  it('does not save again for a pick that was reading when the chart moved to another store', async () => {
    const chart = await setup('native-pick-swap-reading');
    const read = holdBack(chart.adapter, 'getAllCharts');
    const write = vi.spyOn(chart.adapter, 'updateChart');
    const picking = chart.load(chart.a);
    await vi.waitFor(() => expect(read.call).toHaveBeenCalled());
    chart.edit('15');
    chart.swapStore();
    read.release();
    await act(async () => void (await picking));
    await vi.advanceTimersByTimeAsync(200);

    expect(write).toHaveBeenCalledTimes(1);
    expect(await chart.saved(chart.current)).toBe('240');
    expect(chart.onApplyLayout.mock.calls.every(([, context]) => context?.coldLaunch)).toBe(true);
  });

  it('does not ask after the chart is gone', async () => {
    const chart = await setup('native-pick-unmount');
    const ask = vi.spyOn(Alert, 'alert');
    let fail = (_error: Error) => undefined as void;
    vi.spyOn(chart.adapter, 'updateChart').mockImplementationOnce(
      () => new Promise((_resolve, reject) => (fail = reject)),
    );
    const picking = chart.load(chart.a);
    chart.hook.unmount();
    fail(new Error('offline'));
    await picking;
    expect(ask).not.toHaveBeenCalled();
    expect(chart.onApplyLayout).not.toHaveBeenCalled();
  });

  it.each(['updateChart', 'getAllCharts'] as const)('gives up on a %s that never answers', async (method) => {
    const chart = await setup(`native-pick-hung-${method}`);
    const ask = vi.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => buttons?.[1]?.onPress?.());
    vi.spyOn(chart.adapter, method).mockImplementationOnce(() => new Promise<never>(() => undefined));
    const outcome = chart.load(chart.a).catch((error: Error) => error);
    await act(async () => void (await vi.advanceTimersByTimeAsync(5_000)));
    expect(ask).not.toHaveBeenCalled();
    await act(async () => void (await vi.advanceTimersByTimeAsync(6_000)));

    if (method === 'updateChart') expect(await outcome).toBe(true);
    else expect(await outcome).toBeInstanceOf(Error);
    expect(ask).toHaveBeenCalledTimes(method === 'updateChart' ? 1 : 0);
    const held = method === 'updateChart' ? chart.a : chart.current;
    expect(chart.chartStore.currentLayout.get().layoutId).toBe(held);
    // Later edits are saved, and later picks load, without waiting for it.
    chart.edit('15');
    expect(await chart.pick(held === chart.a ? chart.current : chart.a)).toBe(true);
    expect(await chart.saved(held)).toBe('15');
    expect(ask).toHaveBeenCalledTimes(method === 'updateChart' ? 1 : 0);
  });

  /** The next write to the store waits until it is let go, and only then lands or fails. */
  function holdWrite(adapter: ISaveLoadAdapter) {
    const { updateChart } = adapter;
    let finish = (_error?: Error) => undefined as void;
    const gate = new Promise<void>((resolve, reject) => {
      finish = (error) => (error ? reject(error) : resolve());
    });
    const write = vi.spyOn(adapter, 'updateChart').mockImplementationOnce(async (...args) => {
      await gate;
      return updateChart!.apply(adapter, args);
    });
    return { write, finish };
  }

  it.each([undefined, new Error('offline')])(
    'autosaves past a save that gets no answer in time (%s)',
    async (error) => {
      const chart = await setup(`native-autosave-past-hung-${error}`, 0.05);
      const held = holdWrite(chart.adapter);
      await act(async () => void (await vi.advanceTimersByTimeAsync(100)));
      expect(held.write).toHaveBeenCalledTimes(1);
      chart.edit('15');
      await act(async () => void (await vi.advanceTimersByTimeAsync(9_000)));
      expect(held.write).toHaveBeenCalledTimes(1);
      await act(async () => void (await vi.advanceTimersByTimeAsync(2_000)));
      expect(await chart.saved(chart.current)).toBe('15');
      // The old save lands on top, or fails: the newer one is written again, and is what the chart reports.
      held.finish(error);
      await act(async () => void (await vi.advanceTimersByTimeAsync(3_000)));
      expect(held.write).toHaveBeenCalledTimes(3);
      expect(await chart.saved(chart.current)).toBe('15');
      expect(chart.chartStore.isDirty.get()).toBe(false);
      expect(chart.chartStore.saveStatus.get()).toBe('idle');
    },
  );

  it('leaves a layout whose save had no answer in time without waiting for it again', async () => {
    const chart = await setup('native-pick-again-past-hung');
    const held = holdWrite(chart.adapter);
    const ask = vi.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => buttons?.[0]?.onPress?.());
    const first = chart.load(chart.a);
    await act(async () => void (await vi.advanceTimersByTimeAsync(11_000)));
    expect(await first).toBe(false);
    expect(ask).toHaveBeenCalledTimes(1);
    const second = chart.load(chart.a);
    await act(async () => void (await vi.advanceTimersByTimeAsync(1_000)));
    expect(await second).toBe(true);
    expect(ask).toHaveBeenCalledTimes(1);
    held.finish();
    await act(async () => void (await vi.advanceTimersByTimeAsync(100)));
    expect(await chart.saved(chart.current)).toBe('240');
  });

  it('shows an edit as unsaved again when it could not be stored over a late save', async () => {
    const chart = await setup('native-repeat-fails', 0.05);
    const held = holdWrite(chart.adapter);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await act(async () => void (await vi.advanceTimersByTimeAsync(100)));
    chart.edit('15');
    await act(async () => void (await vi.advanceTimersByTimeAsync(12_000)));
    expect(chart.chartStore.isDirty.get()).toBe(false);
    held.write.mockRejectedValueOnce(new Error('offline'));
    held.finish();
    await act(async () => void (await vi.advanceTimersByTimeAsync(100)));
    expect(await chart.saved(chart.current)).toBe('240');
    expect(chart.chartStore.saveStatus.get()).toBe('error');
    expect(chart.chartStore.isDirty.get()).toBe(true);
    expect(await chart.pick(chart.a)).toBe(true);
    expect(await chart.saved(chart.current)).toBe('15');
  });

  it.each(['fails', 'hangs'])('keeps a save unsaved when the repeat already queued behind it %s', async (end) => {
    const chart = await setup(`native-queued-repeat-${end}`, 0.05);
    const late = holdWrite(chart.adapter);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await act(async () => void (await vi.advanceTimersByTimeAsync(100)));
    let answerNewer = (_id: string) => undefined as void;
    late.write.mockImplementationOnce(() => new Promise((resolve) => (answerNewer = resolve)));
    chart.edit('15');
    await act(async () => void (await vi.advanceTimersByTimeAsync(11_000)));
    expect(late.write).toHaveBeenCalledTimes(2);
    if (end === 'fails') late.write.mockRejectedValueOnce(new Error('offline'));
    else late.write.mockImplementationOnce(() => new Promise<never>(() => undefined));
    late.finish();
    await act(async () => void (await vi.advanceTimersByTimeAsync(100)));
    answerNewer(chart.current);
    await act(async () => void (await vi.advanceTimersByTimeAsync(100)));
    expect(late.write).toHaveBeenCalledTimes(3);
    expect(chart.chartStore.isDirty.get()).toBe(true);
    expect(chart.chartStore.saveStatus.get()).toBe(end === 'fails' ? 'error' : 'saving');
  });

  it.each(['fails', 'hangs'])(
    'keeps a save unsaved when it is answered together with a late one and its repeat %s',
    async (end) => {
      const chart = await setup(`native-answered-together-${end}`, 0.05);
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const answers: ((id: string) => void)[] = [];
      const hold = () => new Promise<string>((resolve) => answers.push(resolve));
      const write = vi.spyOn(chart.adapter, 'updateChart').mockImplementationOnce(hold).mockImplementationOnce(hold);
      if (end === 'fails') write.mockRejectedValueOnce(new Error('offline'));
      else write.mockImplementationOnce(hold);
      await act(async () => void (await vi.advanceTimersByTimeAsync(100)));
      chart.edit('15');
      await act(async () => void (await vi.advanceTimersByTimeAsync(11_000)));
      expect(write).toHaveBeenCalledTimes(2);
      answers[1]!(chart.current);
      answers[0]!(chart.current);
      await act(async () => void (await vi.advanceTimersByTimeAsync(100)));
      expect(write).toHaveBeenCalledTimes(3);
      expect(chart.chartStore.isDirty.get()).toBe(true);
      expect(chart.chartStore.saveStatus.get()).toBe(end === 'fails' ? 'error' : 'saving');
    },
  );

  it.each(['save', 'rename'])('does not call a slow %s failed when an autosave went past it', async (action) => {
    const chart = await setup(`native-slow-${action}`, 0.05);
    const held = holdWrite(chart.adapter);
    const { renameNativeLayout, saveNativeLayoutNow } = chart.hook.result.current;
    const outcome = (action === 'save' ? saveNativeLayoutNow() : renameNativeLayout(chart.current, 'New')).then(
      () => 'done',
      (error: Error) => error,
    );
    chart.edit('15');
    await act(async () => void (await vi.advanceTimersByTimeAsync(12_000)));
    expect(await outcome).toBe('done');
    held.finish();
    await act(async () => void (await vi.advanceTimersByTimeAsync(2_000)));
    expect(await chart.saved(chart.current)).toBe('15');
    expect(chart.chartStore.saveStatus.get()).toBe('idle');
    expect(chart.chartStore.isDirty.get()).toBe(false);
    if (action === 'rename') expect(chart.chartStore.currentLayout.get().layoutName).toBe('New');
  });

  it('keeps the new name when a save is repeated while the rename is on its way', async () => {
    const chart = await setup('native-rename-during-repeat', 0.05);
    const late = holdWrite(chart.adapter);
    await act(async () => void (await vi.advanceTimersByTimeAsync(100)));
    expect(late.write).toHaveBeenCalledTimes(1);
    // Every later write takes three seconds.
    late.write.mockImplementation(async (...args) => {
      await new Promise((resolve) => setTimeout(resolve, 3_000));
      return StorageSaveLoadAdapter.prototype.updateChart.apply(chart.adapter as StorageSaveLoadAdapter, args);
    });
    const renaming = chart.hook.result.current.renameNativeLayout(chart.current, 'New');
    await act(async () => void (await vi.advanceTimersByTimeAsync(11_000)));
    late.finish();
    await act(async () => void (await vi.advanceTimersByTimeAsync(20_000)));
    await renaming;
    expect(chart.chartStore.currentLayout.get().layoutName).toBe('New');
    chart.edit('15');
    await act(async () => void (await vi.advanceTimersByTimeAsync(5_000)));
    const layouts = await chart.adapter.getAllCharts();
    expect(layouts.find(({ id }) => id === chart.current)?.name).toBe('New');
    expect(await chart.saved(chart.current)).toBe('15');
  });

  /** Leaves the Default layout for A while Default's save has had no answer. */
  async function leaveUnanswered(chart: Awaited<ReturnType<typeof setup>>) {
    vi.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => buttons?.[1]?.onPress?.());
    const { updateChart } = chart.adapter;
    let finish = (_error?: Error) => undefined as void;
    const gate = new Promise<void>((resolve, reject) => {
      finish = (error) => (error ? reject(error) : resolve());
    });
    vi.spyOn(chart.adapter, 'updateChart').mockImplementationOnce(async (...args) => {
      await gate;
      return updateChart!.apply(chart.adapter, args);
    });
    const picking = chart.load(chart.a);
    await act(async () => void (await vi.advanceTimersByTimeAsync(11_000)));
    expect(await picking).toBe(true);
    return (error?: Error) =>
      act(async () => {
        finish(error);
        await vi.advanceTimersByTimeAsync(5);
      });
  }

  it('shows no error on the picked layout when the save it left fails late', async () => {
    const chart = await setup('native-pick-late-failure');
    const finish = await leaveUnanswered(chart);
    await finish(new Error('offline'));
    expect(chart.chartStore.saveStatus.get()).toBe('idle');
  });

  it('never lets an unanswered write replace a newer one', async () => {
    const chart = await setup('native-pick-write-order');
    const finish = await leaveUnanswered(chart);
    await chart.pick(chart.current);
    chart.edit('15');
    let saving: Promise<void> = Promise.resolve();
    await act(async () => {
      saving = chart.hook.result.current.saveNativeLayoutNow();
      await vi.advanceTimersByTimeAsync(5);
    });
    await finish();
    await act(async () => void (await saving));
    expect(await chart.saved(chart.current)).toBe('15');
  });

  it('autosaves only once an older write to that layout has ended', async () => {
    const chart = await setup('native-autosave-write-order', 0.02);
    const write = holdBack(chart.adapter, 'updateChart');
    await vi.waitFor(() => expect(write.call).toHaveBeenCalledTimes(1));
    chart.edit('15');
    await act(async () => void (await vi.advanceTimersByTimeAsync(200)));
    expect(write.call).toHaveBeenCalledTimes(1);
    write.release();
    await vi.waitFor(() => expect(chart.chartStore.isDirty.get()).toBe(false));
    expect(await chart.saved(chart.current)).toBe('15');
  });

  it.each(['lands', 'fails'])('leaves the retained store alone when a save %s after the unmount', async (end) => {
    const chart = await setup(`native-unmounted-save-${end}`);
    const { chartStore: store } = chart;
    let finish = (_error?: Error) => undefined as void;
    vi.spyOn(chart.adapter, 'updateChart').mockImplementationOnce(
      () => new Promise((resolve, reject) => (finish = (error) => (error ? reject(error) : resolve(chart.current)))),
    );
    const picking = chart.load(chart.a);
    await vi.waitFor(() => expect(chart.adapter.updateChart).toHaveBeenCalled());
    chart.hook.unmount();
    expect(store.saveStatus.get()).toBe('idle');

    store.currentLayout.set({ layoutId: chart.a, layoutName: 'A' });
    store.isDirty.set(true);
    finish(end === 'fails' ? new Error('offline') : undefined);
    await picking;
    expect(store.currentLayout.get()).toEqual({ layoutId: chart.a, layoutName: 'A' });
    expect(store.isDirty.get()).toBe(true);
    expect(store.saveStatus.get()).toBe('idle');
  });

  it.each([true, false])('asks when the chart was edited during every read (answer: %s)', async (answer) => {
    const chart = await setup(`native-pick-busy-${answer}`);
    const ask = vi
      .spyOn(Alert, 'alert')
      .mockImplementation((_title, _message, buttons) => buttons?.[answer ? 1 : 0]?.onPress?.());
    const { getAllCharts } = chart.adapter;
    const intervals = ['15', '30', '120'];
    vi.spyOn(chart.adapter, 'getAllCharts').mockImplementation(async () => {
      chart.edit(intervals.shift()!);
      return getAllCharts.call(chart.adapter);
    });
    // Outside `act`, which would hold each edit's render back until the pick has ended.
    expect(await chart.load(chart.a)).toBe(answer);
    expect(intervals).toEqual([]);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(chart.chartStore.currentLayout.get().layoutId).toBe(answer ? chart.a : chart.current);
    expect(chart.chartStore.isDirty.get()).toBe(!answer);
    expect(await chart.saved(chart.current)).toBe('30');
  });

  it('does not ask about a viewport that moved during every read', async () => {
    const chart = await setup('native-pick-live-candle');
    const ask = vi.spyOn(Alert, 'alert');
    const { getAllCharts } = chart.adapter;
    let reads = 0;
    vi.spyOn(chart.adapter, 'getAllCharts').mockImplementation(async () => {
      const viewport = { startTime: 1, endTime: 2, priceMin: 1, priceMax: 100 + (reads += 1) };
      chart.hook.rerender({ settings: { ...at('240'), viewport }, store: chart.chartStore });
      act(() => chart.hook.result.current.markNativeLayoutDirty());
      return getAllCharts.call(chart.adapter);
    });
    expect(await chart.load(chart.a)).toBe(true);
    expect(reads).toBe(3);
    expect(ask).not.toHaveBeenCalled();
    expect(chart.chartStore.currentLayout.get().layoutId).toBe(chart.a);
  });

  const never = () => new Promise<never>(() => undefined);

  /** Holds the next call back until it is told how to end. */
  function hold(adapter: ISaveLoadAdapter, method: 'saveChart' | 'updateChart') {
    const original = adapter[method] as (...args: unknown[]) => Promise<unknown>;
    let finish = (_error?: Error) => undefined as void;
    const gate = new Promise<void>((resolve, reject) => {
      finish = (error) => (error ? reject(error) : resolve());
    });
    const call = vi.spyOn(adapter as Required<ISaveLoadAdapter>, method).mockImplementationOnce((async (
      ...args: unknown[]
    ) => {
      await gate;
      return original.apply(adapter, args);
    }) as never);
    return { call, finish: (error?: Error) => finish(error) };
  }
  const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

  it('autosaves the layout on the chart when a save as never answers', async () => {
    const chart = await setup('native-autosave-beside-save-as', 0.02);
    vi.spyOn(chart.adapter, 'saveChart').mockImplementationOnce(never);
    act(() => void chart.hook.result.current.saveNativeLayoutAs('Copy'));
    await advance(100);
    expect(await chart.saved(chart.current)).toBe('60');
    await advance(11_000);
    expect(await chart.saved(chart.current)).toBe('240');
  });

  it('writes an edit made during a save as to the new layout alone', async () => {
    const chart = await setup('native-edit-during-save-as', 0.02);
    const held = hold(chart.adapter, 'saveChart');
    act(() => void chart.hook.result.current.saveNativeLayoutAs('Copy'));
    chart.edit('15');
    await advance(100);
    held.finish();
    await advance(200);
    const { layoutId, layoutName } = chart.chartStore.currentLayout.get();
    expect(layoutName).toBe('Copy');
    expect(await chart.saved(String(layoutId))).toBe('15');
    expect(await chart.saved(chart.current)).toBe('60');
    expect(chart.chartStore.isDirty.get()).toBe(false);
  });

  it.each(['save as first', 'save first', 'save fails last'])(
    'stays on the new layout after a save made during a save as (%s)',
    async (order) => {
      const chart = await setup(`native-save-during-save-as-${order}`, 0.02);
      const created = hold(chart.adapter, 'saveChart');
      const updated = hold(chart.adapter, 'updateChart');
      act(() => void chart.hook.result.current.saveNativeLayoutAs('Copy'));
      chart.edit('15');
      act(() => void chart.hook.result.current.saveNativeLayoutNow().catch(() => undefined));
      if (order === 'save first') updated.finish();
      await advance(5);
      created.finish();
      await advance(5);
      if (order !== 'save first') updated.finish(order === 'save fails last' ? new Error('offline') : undefined);
      await advance(200);
      const { layoutId, layoutName } = chart.chartStore.currentLayout.get();
      expect(layoutName).toBe('Copy');
      expect(await chart.saved(String(layoutId))).toBe('15');
      expect(chart.chartStore.isDirty.get()).toBe(false);
      expect(chart.chartStore.saveStatus.get()).not.toBe('error');
    },
  );

  it('creates no second layout while a save as makes the first one', async () => {
    const chart = await setup('native-first-layout-save-as', 0.02);
    chart.chartStore.currentLayout.set({ layoutId: null, layoutName: null });
    const held = hold(chart.adapter, 'saveChart');
    act(() => void chart.hook.result.current.saveNativeLayoutAs('Copy'));
    chart.edit('15');
    await advance(100);
    held.finish();
    await advance(200);
    expect(held.call).toHaveBeenCalledTimes(1);
    const { layoutId, layoutName } = chart.chartStore.currentLayout.get();
    expect(layoutName).toBe('Copy');
    expect(await chart.saved(String(layoutId))).toBe('15');
  });

  it('keeps an edit saved while the first layout is still being made', async () => {
    const chart = await setup('native-save-beside-first-layout', 0.02);
    chart.chartStore.currentLayout.set({ layoutId: null, layoutName: null });
    const first = hold(chart.adapter, 'saveChart');
    await vi.waitFor(() => expect(first.call).toHaveBeenCalledTimes(1));
    const second = hold(chart.adapter, 'saveChart');
    chart.edit('15');
    act(() => void chart.hook.result.current.saveNativeLayoutNow());
    first.finish();
    await advance(5);
    second.finish();
    await advance(200);
    expect(await chart.saved(String(chart.chartStore.currentLayout.get().layoutId))).toBe('15');
    expect(chart.chartStore.isDirty.get()).toBe(false);
  });

  it('autosaves into a late save as although the first layout never answers', async () => {
    const chart = await setup('native-late-save-as-first-layout', 0.02);
    chart.chartStore.currentLayout.set({ layoutId: null, layoutName: null });
    const held = hold(chart.adapter, 'saveChart');
    act(() => void chart.hook.result.current.saveNativeLayoutAs('Copy'));
    held.call.mockImplementationOnce(never);
    chart.edit('15');
    await advance(11_000);
    expect(held.call).toHaveBeenCalledTimes(2);
    held.finish();
    await advance(200);
    const { layoutId, layoutName } = chart.chartStore.currentLayout.get();
    expect(layoutName).toBe('Copy');
    expect(await chart.saved(String(layoutId))).toBe('15');
  });

  it('autosaves a waiting edit after a save as failed', async () => {
    const chart = await setup('native-save-as-failed', 0.02);
    const held = hold(chart.adapter, 'saveChart');
    act(() => void chart.hook.result.current.saveNativeLayoutAs('Copy').catch(() => undefined));
    held.finish(new Error('offline'));
    await advance(200);
    expect(await chart.saved(chart.current)).toBe('240');
  });

  it.each(['rename', 'delete'])('autosaves while a %s of another layout has no answer', async (action) => {
    const chart = await setup(`native-autosave-beside-${action}`, 0.02);
    vi.spyOn(chart.adapter, action === 'rename' ? 'updateChart' : 'removeChart').mockImplementationOnce(never);
    const { deleteNativeLayout, renameNativeLayout } = chart.hook.result.current;
    act(() => void (action === 'rename' ? renameNativeLayout(chart.a, 'Other') : deleteNativeLayout(chart.a)));
    await advance(200);
    expect(await chart.saved(chart.current)).toBe('240');
  });

  it('keeps a new name when another layout is renamed before the answer', async () => {
    const chart = await setup('native-overlapping-renames');
    const held = hold(chart.adapter, 'updateChart');
    const { renameNativeLayout, saveNativeLayoutNow } = chart.hook.result.current;
    act(() => void renameNativeLayout(chart.current, 'Renamed'));
    act(() => void renameNativeLayout(chart.a, 'Other'));
    act(() => void saveNativeLayoutNow());
    held.finish();
    await advance(50);
    const names = (await chart.adapter.getAllCharts()).map(({ name }) => name).sort();
    expect(names).toEqual(['Other', 'Renamed']);
  });

  it('asks about an edit of the last read that has not rendered yet', async () => {
    const chart = await setup('native-pick-unrendered-edit');
    const ask = vi.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => buttons?.[0]?.onPress?.());
    const { getAllCharts } = chart.adapter;
    vi.spyOn(chart.adapter, 'getAllCharts').mockImplementation(async () => {
      chart.hook.result.current.markNativeLayoutDirty();
      return getAllCharts.call(chart.adapter);
    });
    expect(await chart.load(chart.a)).toBe(false);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('saves a new layout after one was deleted whose save has no answer', async () => {
    const chart = await setup('native-autosave-after-delete', 0.02);
    const write = vi.spyOn(chart.adapter, 'updateChart').mockImplementationOnce(never);
    await vi.waitFor(() => expect(write).toHaveBeenCalled());
    await act(() => chart.hook.result.current.deleteNativeLayout(chart.current));
    chart.edit('15');
    await act(async () => void (await vi.advanceTimersByTimeAsync(100)));
    const { layoutId, layoutName } = chart.chartStore.currentLayout.get();
    expect(layoutName).toBe(DEFAULT_LAYOUT_NAME);
    expect(await chart.saved(String(layoutId))).toBe('15');
  });

  it('autosaves in the store the chart moved to while the old one has no answer', async () => {
    const chart = await setup('native-autosave-next-store', 0.02);
    const write = vi.spyOn(chart.adapter, 'updateChart').mockImplementationOnce(never);
    await vi.waitFor(() => expect(write).toHaveBeenCalled());
    const store = getChartStore('native-autosave-next-store-2');
    const persistence = resolveNativeDefaultLayoutPersistence({ chartKey: 'next', storage: createMemoryStorage() });
    const adapter = persistence.saveLoadAdapter!;
    await act(async () => chart.hook.rerender({ settings: at('1D'), store, adapter }));
    await waitFor(() => expect(chart.hook.result.current.initialLayoutLoaded).toBe(true));
    act(() => chart.hook.result.current.markNativeLayoutDirty());
    await act(async () => void (await vi.advanceTimersByTimeAsync(100)));
    expect(await adapter.getAllCharts()).toHaveLength(1);
    expect(store.isDirty.get()).toBe(false);
  });

  it('autosaves a layout returned to although its old save has no answer', async () => {
    const chart = await setup('native-autosave-returned', 60);
    const finish = await leaveUnanswered(chart);
    await chart.pick(chart.current);
    chart.edit('15');
    await act(async () => void (await vi.advanceTimersByTimeAsync(61_000)));
    expect(await chart.saved(chart.current)).toBe('15');
    expect(chart.chartStore.isDirty.get()).toBe(false);
    await finish();
    expect(chart.adapter.updateChart).toHaveBeenCalledTimes(3);
    expect(await chart.saved(chart.current)).toBe('15');
  });

  it.each(['rename', 'delete'])('still autosaves the edit after a %s of another layout', async (action) => {
    const chart = await setup(`native-autosave-after-${action}`, 0.02);
    const write = holdBack(chart.adapter, 'updateChart');
    await vi.waitFor(() => expect(write.call).toHaveBeenCalledTimes(1));
    chart.edit('15');
    const { deleteNativeLayout, renameNativeLayout } = chart.hook.result.current;
    await act(() => (action === 'rename' ? renameNativeLayout(chart.a, 'Other') : deleteNativeLayout(chart.a)));
    write.release();
    await act(async () => void (await vi.advanceTimersByTimeAsync(100)));
    expect(await chart.saved(chart.current)).toBe('15');
    expect(chart.chartStore.isDirty.get()).toBe(false);
  });

  it('keeps the new name of a layout left while it is being renamed', async () => {
    const chart = await setup('native-pick-during-rename');
    const write = holdBack(chart.adapter, 'updateChart');
    const renaming = chart.hook.result.current.renameNativeLayout(chart.current, 'Renamed');
    const picking = chart.load(chart.a);
    await vi.advanceTimersByTimeAsync(5);
    write.release();
    await act(async () => void (await Promise.all([renaming, picking])));
    const charts = await chart.adapter.getAllCharts();
    expect(charts.find(({ id }) => id === chart.current)?.name).toBe('Renamed');
    expect(chart.chartStore.currentLayout.get().layoutId).toBe(chart.a);
  });

  it('does not bring back a deleted layout', async () => {
    const chart = await setup('native-pick-after-delete');
    await act(() => chart.hook.result.current.deleteNativeLayout(chart.current));
    expect(await chart.pick(chart.a)).toBe(true);
    expect((await chart.adapter.getAllCharts()).map(({ name }) => name)).toEqual(['A']);
    expect(chart.chartStore.isDirty.get()).toBe(false);
  });

  it.each([
    { autosave: 'on', delay: 60, answer: 6_000 },
    { autosave: 'off', delay: 0, answer: 15_000 },
  ])('loads from a slow store that holds many layouts (autosave $autosave)', async ({ autosave, delay, answer }) => {
    const chart = await setup(`native-pick-slow-${autosave}`, delay);
    chart.chartStore.isDirty.set(false);
    const { getAllCharts, getChartContent } = chart.adapter;
    for (let index = 0; index < 5; index += 1) await saveTealchartLayout(at('15'), `Other ${index}`, chart.adapter);
    const slowly = async <T>(reply: () => Promise<T>) => {
      await new Promise((resolve) => setTimeout(resolve, answer));
      return reply();
    };
    vi.spyOn(chart.adapter, 'getAllCharts').mockImplementation(() => slowly(() => getAllCharts.call(chart.adapter)));
    const read = vi
      .spyOn(chart.adapter, 'getChartContent')
      .mockImplementation((id) => slowly(() => getChartContent.call(chart.adapter, id)));
    const picking = chart.load(chart.a).catch((error: Error) => error);
    await act(async () => void (await vi.advanceTimersByTimeAsync(2 * answer + 500)));
    expect(read).toHaveBeenCalledTimes(1);
    expect(await picking).toBe(true);
    expect(chart.chartStore.currentLayout.get()).toEqual({ layoutId: chart.a, layoutName: 'A' });
  });

  it('keeps the edits of a store the chart moved to while a layout was being deleted', async () => {
    const chart = await setup('native-pick-swap-deleting');
    let finish = () => undefined as void;
    vi.spyOn(chart.adapter, 'removeChart').mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    const deleting = chart.hook.result.current.deleteNativeLayout(chart.current);
    const next = chart.swapStore();
    await waitFor(() => expect(chart.hook.result.current.initialLayoutLoaded).toBe(true));
    const held = String(next.currentLayout.get().layoutId);
    await act(async () => {
      finish();
      await deleting;
    });
    chart.hook.rerender({ settings: at('15'), store: next });
    act(() => chart.hook.result.current.markNativeLayoutDirty());
    expect(await chart.pick(chart.a)).toBe(true);
    expect(await chart.saved(held)).toBe('15');
  });
});
