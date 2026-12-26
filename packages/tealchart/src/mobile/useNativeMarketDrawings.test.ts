import type { UserDrawing } from '../drawings';
import type { ChartSettings } from '../state/chartState';
import type { ISaveLoadAdapter } from '../transformer/saveLoadIntegration';
import type { ResolutionString } from '../types';

import { act, renderHook, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createUserDrawingState } from '../drawings';
import { clearChartStoreCache, getChartStore } from '../state/chartState';
import { loadAsTealchart, saveTealchartLayout } from '../transformer/saveLoadIntegration';
import { StorageSaveLoadAdapter } from '../transformer/storageSaveLoadAdapter';
import { useNativeLayoutPersistence } from './useNativeLayoutPersistence';
import { useNativeMarketDrawings } from './useNativeMarketDrawings';

const A = 'BYBITV5:BTCUSDT';
const B = 'BINANCE:BTCUSDT';
const C = 'BINANCE:ETHUSDT';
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
const base: ChartSettings = {
  symbol: A,
  interval: '60' as ResolutionString,
  showVolume: true,
  showIndicatorOutputAxisLabels: true,
  volumeHeight: 0.2,
  chartType: 'candle',
  autoScale: true,
  indicators: [],
  version: 1,
};
const ids = (drawings: readonly UserDrawing[] | undefined) => drawings?.map(({ id }) => id);

function createAdapter() {
  const values = new Map<string, string>();
  const adapter = new StorageSaveLoadAdapter({
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key),
  });
  return { adapter, values };
}

/** The native chart's layout wiring, without its renderer. */
function openNative(chartKey: string, adapter: ISaveLoadAdapter, initialSymbol: string, autoSaveDelay = 0) {
  const chartStore = getChartStore(chartKey);
  const view = renderHook(
    ({ symbol }) => {
      const [state, setState] = useState(() => createUserDrawingState());
      const [replace] = useState(() => (next?: Parameters<typeof createUserDrawingState>[0] | null) =>
        setState(createUserDrawingState(next ?? undefined)),
      );
      const markets = useNativeMarketDrawings({ replaceUserDrawingState: replace, symbol, userDrawingState: state });
      const persistence = useNativeLayoutPersistence({
        autoSaveDelay,
        chartStore,
        currentLayoutStorage: null,
        currentLayoutStorageKey: null,
        currentSettings: { ...base, symbol, ...markets.layoutDrawings },
        onApplyLayout: (settings) => void markets.applyLayoutDrawings(settings, symbol),
        readyToCreateDefaultLayout: false,
        saveLoadAdapter: adapter,
      });
      const draw = (id: string) => {
        setState((previous) => ({ ...previous, drawings: [...previous.drawings, line(id)] }));
        persistence.markNativeLayoutDirty();
      };
      const clear = () => {
        setState((previous) => ({ ...previous, drawings: [] }));
        persistence.markNativeLayoutDirty();
      };
      return { clear, draw, persistence, state };
    },
    { initialProps: { symbol: initialSymbol } },
  );
  return { chartStore, ...view };
}

describe('native layouts that record which market owns a drawing (TEAL-859)', () => {
  afterEach(() => clearChartStoreCache());

  async function openShared(chartKey: string, symbol: string) {
    const { adapter, values } = createAdapter();
    const id = await saveTealchartLayout(
      {
        ...base,
        userDrawingState: createUserDrawingState({ drawings: [line('a')], magnetMode: 'strong' }),
        marketDrawings: { [B]: [line('b')] },
      },
      'Shared',
      adapter,
    );
    const native = openNative(chartKey, adapter, symbol);
    await waitFor(() => expect(native.result.current.persistence.initialLayoutLoaded).toBe(true));
    await act(() => native.result.current.persistence.loadNativeLayout(id));
    return { adapter, id, native, values };
  }

  it('shows only its own market and saves the others untouched', async () => {
    const { adapter, id, native } = await openShared('native-other-market', B);
    expect(ids(native.result.current.state.drawings)).toEqual(['b']);
    expect(native.result.current.state.magnetMode).toBe('strong');

    act(() => native.result.current.draw('b2'));
    await act(() => native.result.current.persistence.saveNativeLayoutNow());
    const { data } = await loadAsTealchart(id, adapter);
    expect(data.symbol).toBe(B);
    expect(ids(data.userDrawingState?.drawings)).toEqual(['b', 'b2']);
    expect(ids(data.marketDrawings?.[A])).toEqual(['a']);
  });

  it('keeps drawings with their market when the host changes symbol', async () => {
    const { adapter, id, native } = await openShared('native-symbol-change', A);
    act(() => native.result.current.draw('a2'));
    native.rerender({ symbol: C });
    expect(native.result.current.state.drawings).toEqual([]);
    act(() => native.result.current.draw('c'));
    await act(() => native.result.current.persistence.saveNativeLayoutNow());

    const { data } = await loadAsTealchart(id, adapter);
    expect(ids(data.userDrawingState?.drawings)).toEqual(['c']);
    expect(ids(data.marketDrawings?.[A])).toEqual(['a', 'a2']);
    expect(ids(data.marketDrawings?.[B])).toEqual(['b']);
    native.rerender({ symbol: A });
    expect(ids(native.result.current.state.drawings)).toEqual(['a', 'a2']);
  });

  it('repairs a layout an older build saved over', async () => {
    const { adapter } = createAdapter();
    const userDrawingState = createUserDrawingState({ drawings: [line('b')] });
    const marketDrawings = { [A]: [line('a')], [B]: [line('b')] };
    const id = await saveTealchartLayout({ ...base, userDrawingState, marketDrawings }, 'Shared', adapter);
    const native = openNative('native-old-build', adapter, A);
    await waitFor(() => expect(native.result.current.persistence.initialLayoutLoaded).toBe(true));
    await act(() => native.result.current.persistence.loadNativeLayout(id));
    expect(ids(native.result.current.state.drawings)).toEqual(['a']);

    await act(() => native.result.current.persistence.saveNativeLayoutNow());
    const { data } = await loadAsTealchart(id, adapter);
    expect(ids(data.userDrawingState?.drawings)).toEqual(['a']);
    expect(Object.keys(data.marketDrawings!)).toEqual([B]);
    expect(ids(data.marketDrawings?.[B])).toEqual(['b']);
  });

  // A store may keep the stored map when a save has no `marketDrawings` key.
  it.each(['autosave', 'save', 'save as', 'rename'])('sends an empty market map on %s', async (path) => {
    const { adapter } = createAdapter();
    const id = await saveTealchartLayout({ ...base, marketDrawings: { [B]: [line('b')] } }, 'Shared', adapter);
    const native = openNative(`native-empty-${path}`, adapter, B, path === 'autosave' ? 0.001 : 0);
    await waitFor(() => expect(native.result.current.persistence.initialLayoutLoaded).toBe(true));
    await act(() => native.result.current.persistence.loadNativeLayout(id));
    act(() => native.result.current.clear());

    const { persistence } = native.result.current;
    if (path === 'save') await act(() => persistence.saveNativeLayoutNow());
    if (path === 'save as') await act(() => persistence.saveNativeLayoutAs('Copy'));
    if (path === 'rename') await act(() => persistence.renameNativeLayout(id, 'Renamed'));
    if (path === 'autosave') await waitFor(() => expect(native.chartStore.isDirty.get()).toBe(false));
    const savedId = native.chartStore.currentLayout.get().layoutId!;
    const content = JSON.parse(await adapter.getChartContent(savedId));
    expect(content._tealstreetOriginalSettings.marketDrawings).toEqual({});
    expect(content._tealstreetOriginalSettings.userDrawingState).toBeUndefined();
  });

  it('leaves a layout without recorded owners chart-wide', async () => {
    const { adapter } = createAdapter();
    const userDrawingState = createUserDrawingState({ drawings: [line('a')] });
    const id = await saveTealchartLayout({ ...base, userDrawingState }, 'Native', adapter);
    const native = openNative('native-chart-wide', adapter, B);
    await waitFor(() => expect(native.result.current.persistence.initialLayoutLoaded).toBe(true));
    await act(() => native.result.current.persistence.loadNativeLayout(id));
    expect(ids(native.result.current.state.drawings)).toEqual(['a']);
    native.rerender({ symbol: C });
    expect(ids(native.result.current.state.drawings)).toEqual(['a']);
    await act(() => native.result.current.persistence.saveNativeLayoutNow());
    expect((await loadAsTealchart(id, adapter)).data.marketDrawings).toBeUndefined();
  });

  it.each(['', '{broken', '{}'])('never writes over a layout with content %j', async (content) => {
    const { adapter, id, native } = await openShared(`native-unreadable-${content}`, A);
    const other = await adapter.saveChart({ name: 'Default', symbol: A, resolution: '60', content });
    await act(() => expect(native.result.current.persistence.loadNativeLayout(other)).rejects.toThrow());
    expect(native.chartStore.currentLayout.get().layoutId).toBe(id);
    expect(ids(native.result.current.state.drawings)).toEqual(['a']);

    const cold = openNative(`native-cold-${content}`, adapter, A);
    await waitFor(() => expect(cold.result.current.persistence.initialLayoutLoaded).toBe(true));
    act(() => cold.result.current.draw('new'));
    await act(() => cold.result.current.persistence.saveNativeLayoutNow());
    expect(cold.chartStore.currentLayout.get().layoutId).not.toBe(other);
    expect(await adapter.getChartContent(other)).toBe(content);
  });

  it.each(['save', 'save as'])('a %s that finishes late leaves a newer pick alone', async (kind) => {
    const { adapter, native } = await openShared(`native-late-${kind}`, A);
    const next = await saveTealchartLayout({ ...base, marketDrawings: {} }, 'Next', adapter);
    let release = () => undefined as void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const method = kind === 'save' ? 'updateChart' : 'saveChart';
    const write = adapter[method].bind(adapter) as (...args: unknown[]) => Promise<string>;
    vi.spyOn(adapter, method).mockImplementation(async (...args: unknown[]) => {
      await gate;
      return write(...args);
    });
    const { persistence } = native.result.current;
    let saving: Promise<void>;
    act(() => {
      saving = kind === 'save' ? persistence.saveNativeLayoutNow() : persistence.saveNativeLayoutAs('Copy');
    });
    await act(() => persistence.loadNativeLayout(next));
    act(() => native.result.current.draw('edit'));
    await act(async () => {
      release();
      await saving;
    });
    expect(native.chartStore.currentLayout.get()).toEqual({ layoutId: next, layoutName: 'Next' });
    expect(native.chartStore.isDirty.get()).toBe(true);
  });
});
