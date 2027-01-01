import type { ChartSettings } from '../state/chartState';
import type { IBasicDataFeed, LibrarySymbolInfo } from '../types';

import React from 'react';

import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { getIndicatorById } from '../indicators/builtinIndicators';
import { SkiaTealchart, type SkiaTealchartHandle } from '../SkiaTealchart';
import { clearChartStoreCache, DEFAULT_CHART_SETTINGS } from '../state/chartState';
import { saveTealchartLayout } from '../transformer/saveLoadIntegration';
import { StorageSaveLoadAdapter } from '../transformer/storageSaveLoadAdapter';
import { MobileIndicatorManager } from './MobileIndicatorManager';

// The same saved layout opens with the same panes and inputs as on web (GLYDE-1345, GLYDE-1346).

vi.mock('./render/NativeChartCanvasLayers', () => ({ NativeChartCanvas: () => null }));
const picker = vi.hoisted(() => ({
  open: undefined as undefined | (() => void),
  select: undefined as undefined | ((indicator: unknown) => void),
}));
vi.mock('./interaction/useNativeTopBarActionRuntime', async (original) => {
  const actual = await original<typeof import('./interaction/useNativeTopBarActionRuntime')>();
  return {
    ...actual,
    useNativeTopBarActionRuntime: (options: Parameters<typeof actual.useNativeTopBarActionRuntime>[0]) => {
      picker.open = options.onIndicatorsClick;
      return actual.useNativeTopBarActionRuntime(options);
    },
  };
});
vi.mock('./render/NativeIndicatorsOverlay', () => ({
  NativeIndicatorsOverlay: ({ onSelect }: { onSelect: (indicator: unknown) => void }) => {
    picker.select = onSelect;
    return null;
  },
}));
vi.mock('react-native-reanimated', async (original) => ({
  ...(await original<typeof import('react-native-reanimated')>()),
  useSharedValue: (value: unknown) => React.useRef({ value }).current,
}));
vi.mock('react-native', async (original) => ({
  ...(await original<typeof import('react-native')>()),
  AppState: { addEventListener: () => ({ remove() {} }) },
}));
vi.mock('@shopify/react-native-skia', async (original) => {
  const runtime = await original<typeof import('@shopify/react-native-skia')>();
  return { ...runtime, useCanvasRef: () => React.useRef(null), RoundedRect: runtime.Rect };
});
vi.mock('./TealscriptWebViewWorkerHost', () => ({
  useTealscriptWebViewWorkerBridge: () => ({ createWorker: undefined, hostElement: null }),
}));

afterEach(() => {
  cleanup();
  clearChartStoreCache();
});

const datafeed = {
  onReady: (callback: (config: object) => void) => callback({ supported_resolutions: ['1'] }),
  searchSymbols() {},
  resolveSymbol: (name: string, callback: (info: LibrarySymbolInfo) => void) =>
    callback({ name, ticker: name, type: 'crypto', session: '24x7', exchange: 'Fixture', pricescale: 10, minmov: 1 } as never),
  getBars() {},
  subscribeBars() {},
  unsubscribeBars() {},
} as unknown as IBasicDataFeed;

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: async (key: string) => values.get(key) ?? null,
    setItem: async (key: string, value: string) => void values.set(key, value),
    removeItem: async (key: string) => void values.delete(key),
  };
}

const saved = (builtinId: string, createdAt: number) => ({
  id: `${builtinId}_${createdAt}`,
  name: builtinId,
  builtinId,
  inputs: {},
  isVisible: true,
  createdAt,
});

it('opens a saved shared pane and an old CCI as they were, and adds new ones the new way', async () => {
  const add = vi.spyOn(MobileIndicatorManager.prototype, 'addTealscriptIndicator');
  const adapter = new StorageSaveLoadAdapter(memoryStorage());
  const settings: ChartSettings = {
    ...DEFAULT_CHART_SETTINGS,
    symbol: 'BTCUSDT',
    interval: '1' as never,
    indicators: [saved('rsi', 1), saved('stochastic', 2), saved('cci', 3)],
  };
  await saveTealchartLayout(settings, 'Default', adapter);

  const chart = React.createRef<SkiaTealchartHandle>();
  render(
    <SkiaTealchart
      ref={chart}
      chartKey="saved-indicators"
      symbol="BTCUSDT"
      interval="1"
      width={800}
      height={500}
      hideLegend
      showTopBar={false}
      datafeed={datafeed}
      save_load_adapter={adapter}
    />,
  );
  await waitFor(() => expect(add).toHaveBeenCalledTimes(3));
  const manager = add.mock.contexts[0] as MobileIndicatorManager;
  const panes = () =>
    manager
      .getPaneManager()
      .getIndicatorPanes()
      .map((pane) => pane.indicatorIds!.map((id) => manager.getIndicator(id)!.layoutBuiltinId));
  expect(panes()).toEqual([['rsi', 'stochastic'], ['cci']]);
  expect(add.mock.calls[2][0].inputs).toEqual({ input_Length: 20, input_Source: 'close' });
  // Saving again keeps the ids the layout came with, and the panes are those a web chart opens from it (TEAL-1587).
  expect(manager.getLayoutIndicators().map(({ id, paneId }) => [id, paneId])).toEqual([
    ['rsi_1', 'pane:rsi_1'],
    ['stochastic_2', 'pane:rsi_1'],
    ['cci_3', 'pane:cci_3'],
  ]);

  await chart.current!.activeChart().createStudy('adx');
  await chart.current!.activeChart().createStudy('cci');
  expect(panes()).toEqual([['rsi', 'stochastic'], ['cci'], ['adx'], ['cci']]);
  expect(add.mock.calls[4][0].inputs).toEqual({ input_Length: 20, input_Source: 'hlc3' });

  // The picker's names have to be the ones a reopened layout uses (GLYDE-1349).
  act(() => picker.open!());
  act(() => picker.select!(getIndicatorById('sma')));
  await waitFor(() => expect(add).toHaveBeenCalledTimes(6));
  expect(add.mock.calls[5][0].name).toBe('SMA');
  await waitFor(() => expect(chart.current!.activeChart().getAllStudies().at(-1)!.name).toBe('SMA'));

  // The chart tells of each of these, as on web (TEAL-1587).
  const api = chart.current!.activeChart();
  await act(async () => {});
  const reports: string[][] = [];
  api.indicatorsChanged().subscribe(null, (changes) =>
    reports.push(changes.map(({ type, indicator }) => `${type} ${indicator.builtinId}`)),
  );
  const study = api.getAllStudies().at(-1)!;
  await act(async () => manager.updateInputs(study.id, { input_Length: 9 }));
  await act(async () => api.toggleStudyVisibility(study.id));
  await act(async () => api.removeStudy(study.id));
  await act(async () => void (await api.createStudy('ema')));
  expect(reports).toEqual([['settings sma'], ['visibility sma'], ['removed sma'], ['added ema']]);
  expect(api.getIndicators().map(({ id }) => id).slice(0, 3)).toEqual(['rsi_1', 'stochastic_2', 'cci_3']);
});
