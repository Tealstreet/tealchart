// @vitest-environment jsdom

/** Two web charts in one shared session with indicators (TEAL-1421). Only the scripts themselves do not run. */
import type { UserDrawing } from './drawings';
import type { BuiltinIndicator } from './indicators/builtinIndicators';
import type { ChartSettings } from './state/chartState';
import type { Bar, ChartPane, IBasicDataFeed, LibrarySymbolInfo, ResolutionString } from './types';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { copySharedChart } from './collab/SharedDrawingSession';
import { createUserDrawingState, DEFAULT_USER_DRAWING_STYLE } from './drawings';
import { getIndicatorInstanceName } from './indicators/builtinIndicators';
import { clearChartStoreCache, DEFAULT_CHART_SETTINGS, getChartStore } from './state/chartState';
import { TealchartWidget } from './TealchartWidget';
import { FakeSharedRoom } from './test/fakeSharedRoom';

interface Script {
  code: string;
  inputs: Record<string, unknown>;
  isVisible: boolean;
}
const scripts = vi.hoisted(() => ({ started: 0, delayMs: 0 }));
vi.mock('./tealscript/TealscriptManager', () => ({
  TealscriptManager: class {
    readonly scripts = new Map<string, Script>();
    constructor(private readonly options: { onScriptRemoved?: (id: string) => void }) {}
    async addScript(id: string, code: string, inputs: Record<string, unknown> = {}) {
      scripts.started++;
      if (scripts.delayMs) await new Promise((resolve) => setTimeout(resolve, scripts.delayMs));
      this.scripts.set(id, { code, inputs, isVisible: true });
    }
    removeScript(id: string) {
      if (this.scripts.delete(id)) this.options.onScriptRemoved?.(id);
    }
    setInputs(id: string, inputs: Record<string, unknown>) {
      this.scripts.get(id)!.inputs = inputs;
    }
    setScriptVisibility(id: string, isVisible: boolean) {
      if (this.scripts.has(id)) this.scripts.get(id)!.isVisible = isVisible;
    }
    toggleScriptVisibility(id: string) {
      const script = this.scripts.get(id);
      if (script) script.isVisible = !script.isVisible;
    }
    setBars() {}
    updateBar() {}
    dispose() {}
    getSourceOptions() {
      return [];
    }
    getPlots() {
      return [];
    }
    getDrawings() {
      return [];
    }
    getInputDefinitions() {
      return [];
    }
  },
}));

const canvasContext = new Proxy({ canvas: { width: 800, height: 600 } } as Record<string, unknown>, {
  get: (target, key: string) => {
    if (key in target) return target[key];
    if (key === 'measureText') return (text: string) => ({ width: text.length * 7 });
    if (key === 'createLinearGradient') return () => ({ addColorStop: () => {} });
    if (key === 'getImageData') return () => ({ data: new Uint8ClampedArray(4) });
    if (key === 'getTransform') return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
    return () => {};
  },
});
const START = 1_700_000_000_000;
const bars: Bar[] = Array.from({ length: 60 }, (_, i) => {
  const mid = 50_000 + Math.sin(i / 4) * 400;
  return { time: START + i * 3_600_000, open: mid, high: mid + 60, low: mid - 70, close: mid + 25, volume: 1 };
});
const datafeed = {
  onReady: (callback: (config: object) => void) => callback({ supported_resolutions: ['60'] }),
  searchSymbols: () => {},
  resolveSymbol: (name: string, onResolve: (info: LibrarySymbolInfo) => void) =>
    onResolve({ name, ticker: name, type: 'crypto', session: '24x7', exchange: 'TEST', minmov: 1, pricescale: 100 } as never),
  getBars: (_info: unknown, _resolution: unknown, _params: unknown, onResult: (result: Bar[], meta: object) => void) =>
    onResult(bars, {}),
  subscribeBars: () => {},
  unsubscribeBars: () => {},
} as unknown as IBasicDataFeed;

const line = (id: string, paneId = 'main', price = 50): UserDrawing => ({
  id,
  kind: 'horizontalLine',
  paneId,
  visible: true,
  locked: false,
  createdAt: 1,
  updatedAt: 1,
  style: DEFAULT_USER_DRAWING_STYLE,
  price,
});
const custom: BuiltinIndicator = {
  id: 'own-script',
  name: 'Own script',
  category: 'other',
  overlay: false,
  code: 'plot(close * 3)',
  sourceKind: 'custom_tealchart_study',
  sourceId: 'row-1',
};
const settle = async () => {
  for (let turn = 0; turn < 12; turn++) await new Promise((resolve) => setTimeout(resolve, 5));
};

interface Internals {
  _paneManager: { getIndicatorPanes: () => ChartPane[] };
  _tealScriptManager: { scripts: Map<string, Script> };
  _handleLoadLayout: (settings: ChartSettings, warnings: string[], layoutId: string, layoutName: string) => void;
  _handleRemoveIndicator: (id: string) => void;
  _handleToggleIndicator: (id: string) => void;
  _getCurrentSettings: () => ChartSettings;
}
const internals = (widget: TealchartWidget) => widget as unknown as Internals;
const panes = (widget: TealchartWidget) =>
  internals(widget)
    ._paneManager.getIndicatorPanes()
    .map(({ id }) => id);
const running = (widget: TealchartWidget) => [...internals(widget)._tealScriptManager.scripts.values()];
const names = (widget: TealchartWidget) => widget.activeChart().getIndicators().map(({ builtinId }) => builtinId);
const drawingIds = (widget: TealchartWidget) => widget.getUserDrawingState().drawings.map(({ id }) => id);
const isDirty = (chartKey: string) => getChartStore(chartKey).isDirty.get();

describe('indicators of web charts in a shared session', () => {
  const widgets: TealchartWidget[] = [];

  beforeEach(() => {
    scripts.started = 0;
    scripts.delayMs = 0;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(canvasContext as never);
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(800);
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(600);
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => setTimeout(() => callback(0), 0));
    vi.stubGlobal('cancelAnimationFrame', (id: never) => clearTimeout(id));
  });
  afterEach(() => {
    widgets.splice(0).forEach((widget) => widget.remove());
    clearChartStoreCache();
    localStorage.clear();
    document.body.replaceChildren();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const mount = async (chartKey: string, indicators: string[], customTealscriptIndicators: BuiltinIndicator[] = []) => {
    const container = document.body.appendChild(document.createElement('div'));
    const widget = new TealchartWidget(container, {
      container,
      chartKey,
      symbol: 'TEST:BTCUSDT',
      interval: '60' as ResolutionString,
      datafeed,
      gapDetection: { enabled: false },
      disableDebugOverlay: true,
      disable_default_layout_persistence: true,
      createTealscriptWorker: () => ({ postMessage() {}, terminate() {} }) as unknown as Worker,
      customTealscriptIndicators,
    } as never);
    widgets.push(widget);
    for (const id of indicators) await widget.activeChart().addBuiltinIndicator(id);
    await settle();
    return widget;
  };

  const startPair = async (annHas: string[], bobHas: string[] = [], annCustom: BuiltinIndicator[] = []) => {
    const room = new FakeSharedRoom();
    const ann = await mount('ann', annHas, annCustom);
    const bob = await mount('bob', bobHas);
    for (const key of ['ann', 'bob']) getChartStore(key).isDirty.set(false);
    const [annLink, bobLink] = [room.join('ann', 'owner'), room.join('bob')];
    const annSession = ann.startSharedSession({ transport: annLink, shareOwnDrawings: true, indicators: {} });
    annLink.open();
    await settle();
    const bobSession = bob.startSharedSession({ transport: bobLink, indicators: {} });
    bobLink.open();
    await settle();
    return { room, ann, bob, annSession, bobSession, bobLink };
  };
  const studyOf = (widget: TealchartWidget, title: string) =>
    widget.activeChart().getAllStudies().find(({ name }) => name === getIndicatorInstanceName(title.toLowerCase()))!.id;

  it('runs the same indicators in the same panes, and leaves the saved layout as it was', async () => {
    const { ann, bob, bobSession } = await startPair(['ema', 'rsi'], ['macd']);
    const own = internals(bob)._getCurrentSettings().indicators;
    expect(own.map(({ builtinId }) => builtinId)).toEqual(['macd']);
    expect([names(bob), panes(bob)]).toEqual([['ema', 'rsi'], panes(ann)]);
    expect(running(bob).map(({ code }) => code)).toEqual(running(ann).map(({ code }) => code));

    await bob.activeChart().addBuiltinIndicator('adx');
    await settle();
    ann.setStudyInputs(studyOf(ann, 'RSI'), { input_Length: 7 });
    await settle();
    expect([names(ann), panes(ann)]).toEqual([['ema', 'rsi', 'adx'], panes(bob)]);
    expect(running(bob)[1]!.inputs).toMatchObject({ input_Length: 7 });
    internals(ann)._handleToggleIndicator(studyOf(ann, 'EMA'));
    await settle();
    expect(running(bob)[0]!.isVisible).toBe(false);
    internals(bob)._handleRemoveIndicator(studyOf(bob, 'RSI'));
    await settle();
    expect([names(ann), panes(ann)]).toEqual([['ema', 'adx'], panes(bob)]);

    expect(internals(bob)._getCurrentSettings().indicators).toEqual(own);
    expect([isDirty('ann'), isDirty('bob')]).toEqual([false, false]);
    bobSession.leave();
    await settle();
    expect([names(bob), panes(bob), running(bob).length]).toEqual([['macd'], [own[0]!.paneId], 1]);
  });

  it('starts no script again that only changed its settings or place', async () => {
    const { ann, bob } = await startPair(['ema', 'rsi']);
    const before = scripts.started;
    ann.setStudyInputs(studyOf(ann, 'RSI'), { input_Length: 7 });
    await settle();
    ann.setStudyStyleOverrides(studyOf(ann, 'RSI'), [{ plotId: 'plot_RSI', color: '#ff0000' }]);
    await settle();
    expect(bob.activeChart().getIndicators()[1]!.styleOverrides).toEqual([{ plotId: 'plot_RSI', color: '#ff0000' }]);
    expect(scripts.started).toBe(before);
  });

  it('draws on an indicator pane for both, and undo takes back indicators and drawings in order', async () => {
    const { ann, bob } = await startPair(['rsi']);
    const [paneId] = panes(ann);
    await ann.activeChart().addBuiltinIndicator('ema');
    await settle();
    ann.setUserDrawingState(createUserDrawingState({ drawings: [line('onPane', paneId)] }));
    await settle();
    expect([drawingIds(bob), names(bob)]).toEqual([['onPane'], ['rsi', 'ema']]);
    ann.undoUserDrawingCommand();
    await settle();
    expect([drawingIds(bob), names(bob)]).toEqual([[], ['rsi', 'ema']]);
    ann.undoUserDrawingCommand();
    await settle();
    expect([names(ann), names(bob)]).toEqual([['rsi'], ['rsi']]);
    expect(bob.canUndoUserDrawingCommand()).toBe(false);
  });

  it('shows somebody’s own script as private, with its pane and the reason, and runs nothing for it', async () => {
    const { room, ann, bob } = await startPair(['ema'], [], [custom]);
    const chart = ann.activeChart() as unknown as { addBuiltinIndicator: (id: string) => Promise<unknown> };
    await chart.addBuiltinIndicator(custom.id).catch(() => {});
    const picker = ann as unknown as { _handleAddIndicator: (indicator: BuiltinIndicator) => Promise<unknown> };
    if (!names(ann).includes(custom.id)) await picker._handleAddIndicator(custom);
    await settle();
    expect(running(ann)).toHaveLength(2);
    expect([running(bob).length, panes(bob)]).toEqual([1, panes(ann)]);
    const legend = document.body.children[1]!.textContent;
    expect(legend).toContain('Private indicator');
    expect(legend).toContain('Only its owner can see it.');
    expect(JSON.stringify(room.received)).not.toMatch(/Own script|own-script|row-1|close/);

    const [, placeholder] = bob.activeChart().getIndicators();
    internals(bob)._handleToggleIndicator(placeholder!.id);
    await settle();
    expect(running(ann)[1]!.isVisible).toBe(false);
    internals(bob)._handleRemoveIndicator(placeholder!.id);
    await settle();
    expect([running(ann).length, panes(ann), panes(bob)]).toEqual([1, [], []]);
  });

  it('catches up with what changed while a script was loading', async () => {
    const { ann, bob } = await startPair(['ema']);
    scripts.delayMs = 40;
    const adding = ann.activeChart().addBuiltinIndicator('rsi');
    await adding;
    await new Promise((resolve) => setTimeout(resolve, 10));
    internals(ann)._handleToggleIndicator(studyOf(ann, 'RSI'));
    ann.setStudyInputs(studyOf(ann, 'RSI'), { input_Length: 5 });
    await settle();
    await settle();
    const rsi = running(bob).find(({ code }) => code.includes('"RSI"'))!;
    expect(rsi).toMatchObject({ isVisible: false, inputs: { input_Length: 5 } });

    void ann.activeChart().addBuiltinIndicator('macd');
    await new Promise((resolve) => setTimeout(resolve, 60));
    internals(ann)._handleRemoveIndicator(studyOf(ann, 'MACD'));
    await settle();
    await settle();
    expect([names(bob), running(bob).length]).toEqual([['ema', 'rsi'], 2]);
    expect(panes(bob)).toEqual(panes(ann));
  });

  it('saves a copy on another chart, beside what is there, without what was not drawn', async () => {
    const { ann, bob, bobSession } = await startPair(['ema', 'rsi'], [], [custom]);
    await (ann as unknown as { _handleAddIndicator: (indicator: BuiltinIndicator) => Promise<unknown> })._handleAddIndicator(custom);
    const [rsiPane, ownPane] = panes(ann);
    const drawn = [line('price'), line('onRsi', rsiPane), line('onOwn', ownPane)];
    ann.setUserDrawingState(createUserDrawingState({ drawings: drawn }));
    await settle();
    const copy = copySharedChart(bob.getUserDrawingState().drawings, bob.activeChart().getIndicators());
    bobSession.leave();

    const cat = await mount('cat', ['rsi']);
    getChartStore('cat').isDirty.set(false);
    cat.activeChart().addSavedIndicators(copy.indicators);
    cat.activeChart().addSavedIndicators(copy.indicators);
    await settle();
    expect([names(cat), running(cat).length, isDirty('cat')]).toEqual([['rsi', 'ema', 'rsi'], 3, true]);
    expect(copy.drawings.map(({ paneId }) => paneId)).toEqual(['main', panes(cat)[1]]);
    const before = new Set([...drawn.map(({ id }) => id), ...ann.activeChart().getIndicators().map(({ id }) => id)]);
    expect([...copy.drawings, ...copy.indicators].some(({ id }) => before.has(id))).toBe(false);
  });

  it('loads a layout into the own indicators, and shows them after the session', async () => {
    const { ann, bob, bobSession } = await startPair(['ema'], ['macd']);
    const adx = { id: 'adx_1', name: 'ADX', builtinId: 'adx', inputs: {}, isVisible: true, createdAt: 1 };
    const layout = { ...DEFAULT_CHART_SETTINGS, symbol: 'TEST:BTCUSDT', interval: '60' as ResolutionString, indicators: [adx] };
    internals(bob)._handleLoadLayout(layout, [], 'layout-1', 'Other');
    await settle();
    expect([names(ann), names(bob)]).toEqual([['ema'], ['ema']]);
    bobSession.leave();
    await settle();
    expect([names(bob), running(bob).length]).toEqual([['adx'], 1]);
  });

  it('puts back what a viewer changes, and leaves the own indicators in the store of a removed chart', async () => {
    const { room, ann, bob, bobLink } = await startPair(['ema'], ['macd']);
    room.setRole(bobLink, 'viewer');
    await settle();
    internals(bob)._handleRemoveIndicator(studyOf(bob, 'EMA'));
    await settle();
    expect([names(ann), names(bob), running(bob).length]).toEqual([['ema'], ['ema'], 1]);
    bob.remove();
    widgets.splice(widgets.indexOf(bob), 1);
    expect(getChartStore('bob').settings.get().indicators.map(({ builtinId }) => builtinId)).toEqual(['macd']);
  });
});
