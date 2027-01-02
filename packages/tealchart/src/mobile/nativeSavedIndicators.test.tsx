import type { BuiltinIndicator } from '../indicators/builtinIndicators';
import type { ChartSettings, IndicatorInstance } from '../state/chartState';
import type { IBasicDataFeed, LibrarySymbolInfo, ResolutionString } from '../types';

import React from 'react';

import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { createUserDrawingState } from '../drawings';
import { getIndicatorById } from '../indicators/builtinIndicators';
import { SkiaTealchart, type SkiaTealchartHandle } from '../SkiaTealchart';
import { clearChartStoreCache, DEFAULT_CHART_SETTINGS } from '../state/chartState';
import { TealchartWidget } from '../TealchartWidget';
import { loadAsTealchart, saveTealchartLayout } from '../transformer/saveLoadIntegration';
import { StorageSaveLoadAdapter } from '../transformer/storageSaveLoadAdapter';
import { MobileIndicatorManager } from './MobileIndicatorManager';

// The same saved layout opens with the same panes and inputs as on web (GLYDE-1345, GLYDE-1346).

vi.mock('../ui/TealchartWidgetUI', () => ({
  TealchartWidgetUI: class {
    constructor() {
      return new Proxy(this, { get: () => () => undefined });
    }
  },
}));
vi.mock('./render/NativeChartCanvasLayers',() => ({ NativeChartCanvas: () => null }));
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

const openOnPhone = (adapter: StorageSaveLoadAdapter) => {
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
      auto_save_delay={0.01}
    />,
  );
  return chart;
};

const openOnWeb = (settings: ChartSettings, customTealscriptIndicators: BuiltinIndicator[]): ChartSettings => {
  const container = document.createElement('div');
  const widget = new TealchartWidget(container, {
    container,
    symbol: 'BTCUSDT',
    interval: '1' as ResolutionString,
    datafeed,
    gapDetection: { enabled: false },
    disableDebugOverlay: true,
    disable_default_layout_persistence: true,
    customTealscriptIndicators,
  });
  const internals = widget as unknown as {
    _handleLoadLayout: (settings: ChartSettings, warnings: string[], layoutId: string, layoutName: string) => void;
    _getCurrentSettings: () => ChartSettings;
  };
  internals._handleLoadLayout(settings, [], 'web', 'Web');
  const opened = internals._getCurrentSettings();
  widget.remove();
  return opened;
};

it('saves a layout with an indicator it does not know so that web still finds the numbered panes (TEAL-1587)', async () => {
  const add = vi.spyOn(MobileIndicatorManager.prototype, 'addTealscriptIndicator');
  add.mockClear();
  const adapter = new StorageSaveLoadAdapter(memoryStorage());
  // It shared its pane with the RSI, which the phone cannot tell.
  const custom: BuiltinIndicator = {
    id: 'custom',
    name: 'Custom',
    category: 'other',
    overlay: false,
    code: 'plot(close)',
    yAxisRange: { min: 0, max: 100 },
    sourceKind: 'custom_tealchart_study',
    sourceId: 'row',
  };
  const unknown = {
    ...saved('custom', 2),
    inputs: { length: 9 },
    sourceKind: 'custom_tealchart_study' as const,
    sourceId: 'row',
  };
  const line = (id: string, paneId: string) => ({
    id,
    kind: 'horizontalLine' as const,
    paneId,
    visible: true,
    locked: false,
    createdAt: 1,
    updatedAt: 1,
    style: { lineColor: '#ffffff', lineWidth: 1, lineStyle: 'solid' as const },
    price: 50,
  });
  const settings: ChartSettings = {
    ...DEFAULT_CHART_SETTINGS,
    symbol: 'BTCUSDT',
    interval: '1' as never,
    indicators: [saved('macd', 1), unknown, saved('rsi', 3), saved('sma', 4)],
    userDrawingState: createUserDrawingState({
      // The last one was drawn on a phone, where the RSI was alone.
      drawings: [line('onMacd', 'pane_1'), line('onRsi', 'pane_2'), line('onPhone', 'pane:rsi_3')],
    }),
  };
  const id = await saveTealchartLayout(settings, 'Default', adapter);
  const before = (await loadAsTealchart(id, adapter)).data;

  const chart = openOnPhone(adapter);
  await waitFor(() => expect(add).toHaveBeenCalledTimes(3));
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  await act(async () => void (await chart.current!.activeChart().createStudy('adx')));
  const sma = add.mock.calls.find(([{ builtinId }]) => builtinId === 'sma')![0];
  act(() => chart.current!.activeChart().removeStudy(sma.id as never));
  const read = async () => (await loadAsTealchart(id, adapter)).data;
  await waitFor(async () =>
    expect((await read()).indicators.map(({ builtinId }) => builtinId)).toEqual(['macd', 'custom', 'rsi', 'adx']),
  );
  const after = await read();
  expect(after.indicators[1]).toEqual(before.indicators[1]);
  const place = ({ ownPane, paneId }: IndicatorInstance) => ({ ownPane, paneId });
  expect(after.indicators.slice(0, 3).map(place)).toEqual(before.indicators.slice(0, 3).map(place));
  cleanup();
  clearChartStoreCache();

  const web = openOnWeb(after, [custom]);
  expect(web.userDrawingState!.drawings.map(({ paneId }) => paneId)).toEqual([
    'pane:macd_1',
    'pane:custom_2',
    'pane:custom_2',
  ]);
  expect(web.indicators.slice(0, 3).map(({ paneId }) => paneId)).toEqual([
    'pane:macd_1',
    'pane:custom_2',
    'pane:custom_2',
  ]);

  // With the first pane gone too, the numbers still mean what they did (TEAL-1613).
  add.mockClear();
  const again = openOnPhone(adapter);
  await waitFor(() => expect(add).toHaveBeenCalledTimes(3));
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  const macd = add.mock.calls.find(([{ builtinId }]) => builtinId === 'macd')![0];
  act(() => again.current!.activeChart().removeStudy(macd.id as never));
  await waitFor(async () =>
    expect((await read()).indicators.map(({ builtinId }) => builtinId)).toEqual(['custom', 'rsi', 'adx']),
  );
  cleanup();
  clearChartStoreCache();
  const without = openOnWeb(await read(), [custom]);
  expect(without.userDrawingState!.drawings.map(({ paneId }) => paneId)).toEqual([
    'pane:macd_1',
    'pane:custom_2',
    'pane:custom_2',
  ]);
  expect(without.unreadPanes).toBeUndefined();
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

  add.mockClear();
  const chart = openOnPhone(adapter);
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
