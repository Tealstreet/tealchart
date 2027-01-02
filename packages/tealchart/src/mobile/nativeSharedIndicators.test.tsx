/** The native chart in a shared session with indicators (TEAL-1421), beside a chart that shares some it cannot draw. */
import type { UserDrawing } from '../drawings';
import type { BuiltinIndicator } from '../indicators/builtinIndicators';
import type { SkiaTealchartHandle } from '../SkiaTealchart';
import type { ChartSettings, IndicatorInstance } from '../state/chartState';
import type { IBasicDataFeed, LibrarySymbolInfo } from '../types';

import React from 'react';

import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { copySharedChart } from '../collab/SharedDrawingSession';
import { SkiaTealchart } from '../SkiaTealchart';
import { clearChartStoreCache, DEFAULT_CHART_SETTINGS } from '../state/chartState';
import { FakeSharedRoom } from '../test/fakeSharedRoom';
import { IndicatorChart, indicatorOf, lineOn } from '../test/sharedIndicatorChart';
import { saveTealchartLayout } from '../transformer/saveLoadIntegration';
import { StorageSaveLoadAdapter } from '../transformer/storageSaveLoadAdapter';
import { MobileIndicatorManager } from './MobileIndicatorManager';
import { removeNativeIndicator, toggleNativeIndicator } from './nativeSharedIndicators';

vi.mock('./render/NativeChartCanvasLayers', () => ({ NativeChartCanvas: () => null }));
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
  vi.restoreAllMocks();
});

const datafeed = {
  onReady: (callback: (config: object) => void) => callback({ supported_resolutions: ['1'] }),
  searchSymbols() {},
  resolveSymbol: (name: string, callback: (info: LibrarySymbolInfo) => void) =>
    callback({ name, ticker: name, type: 'crypto', session: '24x7', exchange: 'TEST', pricescale: 10, minmov: 1 } as never),
  getBars() {},
  subscribeBars() {},
  unsubscribeBars() {},
} as unknown as IBasicDataFeed;
const memoryStorage = () => {
  const values = new Map<string, string>();
  return {
    getItem: async (key: string) => values.get(key) ?? null,
    setItem: async (key: string, value: string) => void values.set(key, value),
    removeItem: async (key: string) => void values.delete(key),
  };
};
const settle = () =>
  act(async () => {
    for (let turn = 0; turn < 12; turn++) await new Promise((resolve) => setTimeout(resolve, 5));
  });

const own: BuiltinIndicator = { id: 'own', name: 'Own', category: 'other', overlay: false, code: 'plot(close)' };
const ownInstance = indicatorOf('own', 'private_1', { sourceKind: 'custom_tealchart_study' });

describe('indicators of a native chart in a shared session', () => {
  const start = async (
    annHas: IndicatorInstance[],
    drawings: UserDrawing[] = [],
    indicators: IndicatorInstance[] = [indicatorOf('macd', 'm')],
  ) => {
    const add = vi.spyOn(MobileIndicatorManager.prototype, 'addTealscriptIndicator');
    const adapter = new StorageSaveLoadAdapter(memoryStorage());
    const layout = { ...DEFAULT_CHART_SETTINGS, symbol: 'BTCUSDT', interval: '1', indicators };
    await saveTealchartLayout(layout as unknown as ChartSettings, 'Default', adapter);
    const handle = React.createRef<SkiaTealchartHandle>();
    const view = render(
      <SkiaTealchart
        ref={handle}
        chartKey="native-shared"
        symbol="TEST:BTCUSDT"
        interval="1"
        width={800}
        height={500}
        hideLegend
        showTopBar={false}
        datafeed={datafeed}
        save_load_adapter={adapter}
      />,
    );
    await settle();
    const manager = add.mock.contexts[0] as MobileIndicatorManager;
    const room = new FakeSharedRoom();
    const ann = new IndicatorChart(
      room.join('ann', 'owner'),
      { indicators: annHas, drawings, custom: [own] },
      { shareOwnDrawings: true },
    );
    ann.connection.open();
    await settle();
    const link = room.join('phone');
    const session = handle.current!.startSharedSession({ transport: link, indicators: {} });
    act(() => link.open());
    await settle();
    const api = handle.current!.activeChart();
    const builtins = () => api.getIndicators().map(({ builtinId }) => builtinId);
    const panes = () => manager.getPaneManager().getIndicatorPanes().map(({ id }) => id);
    return { room, ann, link, session, api, manager, builtins, panes, view, add };
  };

  it('shows the room’s, sends the user’s changes, and has the own ones back afterwards', async () => {
    const { ann, session, api, manager, builtins, panes } = await start([
      indicatorOf('ema', 'e', { inputs: { input_Length: 50 } }),
      indicatorOf('rsi', 'r', { styleOverrides: [{ plotId: 'plot_RSI', color: '#ff0000' }] }),
    ]);
    expect([builtins(), panes()]).toEqual([['ema', 'rsi'], ['pane:r']]);
    expect(api.getIndicators()[1]!.styleOverrides).toEqual([{ plotId: 'plot_RSI', color: '#ff0000' }]);
    await act(async () => void (await api.createStudy('adx')));
    await settle();
    const study = api.getAllStudies().at(-1)!;
    await act(async () => manager.updateInputs(study.id, { input_Length: 7 }));
    await act(async () => api.toggleStudyVisibility(api.getAllStudies()[0]!.id));
    await settle();
    expect(ann.indicators.map(({ builtinId, isVisible }) => [builtinId, isVisible])).toEqual([
      ['ema', false],
      ['rsi', true],
      ['adx', true],
    ]);
    expect(ann.indicators[2]!.inputs).toEqual({ input_Length: 7 });
    expect(session.ownIndicators.map(({ id }) => id)).toEqual(['m']);
    act(() => session.leave());
    await settle();
    expect([builtins(), panes(), api.getAllStudies().length]).toEqual([['macd'], ['pane:m'], 1]);

    const copy = copySharedChart(ann.drawings, ann.indicators);
    act(() => api.addSavedIndicators(copy.indicators));
    await settle();
    expect(builtins()).toEqual(['macd', 'ema', 'rsi', 'adx']);
    expect(api.getIndicators()[1]).toMatchObject({ isVisible: false, inputs: { input_Length: 50 } });
  });

  it('has an own layout it cannot read completely back as it was saved', async () => {
    const numbered = { paneId: undefined };
    const { session, api, builtins, panes } = await start(
      [indicatorOf('rsi', 'r')],
      [],
      [indicatorOf('macd', 'm', numbered), { ...ownInstance, ...numbered }, indicatorOf('adx', 'a', numbered)],
    );
    expect([builtins(), panes()]).toEqual([['rsi'], ['pane:r']]);
    act(() => session.leave());
    await settle();
    expect([builtins(), panes()]).toEqual([['macd', 'own', 'adx'], ['pane:m', 'pane:a']]);
    expect(api.getIndicators().map(({ paneId, ownPane }) => [paneId, ownPane])).toEqual(Array(3).fill([undefined, undefined]));
  });

  it('follows changes without starting a script again', async () => {
    const { ann, api, add } = await start([indicatorOf('ema', 'e'), indicatorOf('rsi', 'r', { inputs: { input_Length: 14 } })]);
    const started = add.mock.calls.length;
    ann.edit('r', { inputs: { input_Length: 9 } });
    ann.edit('e', { isVisible: false });
    await settle();
    expect(api.getIndicators()).toMatchObject([{ isVisible: false }, { inputs: { input_Length: 9 } }]);
    expect(api.getAllStudies().map(({ isVisible }) => isVisible)).toEqual([false, true]);
    expect(add).toHaveBeenCalledTimes(started);
    ann.remove('e');
    await settle();
    expect(api.getAllStudies()).toHaveLength(1);
  });

  it('keeps the pane of one it does not draw, and can hide and remove it', async () => {
    const { ann, builtins, panes, api, manager } = await start(
      [ownInstance, indicatorOf('dwmo', 'd'), indicatorOf('rsi', 'r')],
      [lineOn('onPane', ownInstance.paneId)],
    );
    expect([builtins(), panes()]).toEqual([['', 'dwmo', 'rsi'], [ownInstance.paneId, 'pane:r']]);
    expect(api.getAllStudies()).toHaveLength(1);
    expect(manager.getUndrawnIndicators().map(({ sharedNotice }) => sharedNotice)).toEqual(['private', 'notAvailable']);
    // What the legend's buttons call.
    act(() => toggleNativeIndicator(api, manager, ownInstance.id));
    await settle();
    expect(ann.get(ownInstance.id)!.isVisible).toBe(false);
    act(() => removeNativeIndicator(api, manager, ownInstance.id));
    await settle();
    expect([ann.ids, panes()]).toEqual([['d', 'r'], ['pane:r']]);
  });
});
