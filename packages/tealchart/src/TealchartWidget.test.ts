import type { DrawingOutput, PlotOutput, Program } from '@tealstreet/tealscript';
import type {
  DrawingCoordinateSpace,
  UserDrawing,
  UserDrawingCommandEvent,
  UserDrawingState,
  UserDrawingTool,
} from './drawings';
import type { BuiltinIndicator } from './indicators/builtinIndicators';
import type { DrawingDragEventOptions } from './interaction/EventManager';
import type { ChartSettings } from './state/chartState';
import type {
  Bar,
  DatafeedBar,
  DatafeedConfiguration,
  IBasicDataFeed,
  LibrarySymbolInfo,
  PeriodParams,
  PriceLine,
  ResolutionString,
  TealchartWidgetOptions,
  Viewport,
  WidgetEventCallback,
} from './types';
import type { ViewportController } from './viewport/ViewportController';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MAX_HISTORY_BACKFILL_BAR_COUNT } from './core/historyBackfill';
import { HISTORY_ANCHOR_GRID_BARS } from './core/historyWarmup';
import {
  createUserDrawingState,
  resolveUserDrawingObjectTreeDrawingDispatchAction,
  resolveUserDrawingObjectTreeRowDispatchAction,
  resolveUserDrawingObjectTreeSelectionDispatchAction,
} from './drawings';
import { DIRTY } from './rendering/RenderScheduler';
import { clearChartStoreCache, getChartStore } from './state/chartState';
import { PHONE_VIEWPORT_MAX_WIDTH, resolveWebChartUiDefaults, TealchartWidget } from './TealchartWidget';
import { fromTvFormat, toTvFormat } from './transformer';
import { loadAsTealchart, saveTealchartLayout } from './transformer/saveLoadIntegration';
import { StorageSaveLoadAdapter } from './transformer/storageSaveLoadAdapter';
import { createLayoutPlacement } from './viewport/liveEdge';

// Track calls at module level (survives mockReset)
const setSymbolCalls: { symbol: string; exchangeName?: string }[] = [];
const setBarsCalls: Bar[][] = [];
const dataUnavailableCalls: (string | null)[] = [];
const setPriceLinesCalls: PriceLine[][] = [];
const setDataLiveCalls: boolean[] = [];
const setIntervalCalls: [ResolutionString, ResolutionString][] = [];
const setPlotsCalls: PlotOutput[][] = [];
const setDrawingsCalls: DrawingOutput[][] = [];
const updateBarCalls: Array<{ bar: Bar; bars: Bar[] }> = [];
const setViewportCalls: Viewport[] = [];
const viewportGestureActive = { value: false };
const tradeLineDragging = { value: false };
const setUserDrawingStateCalls: UserDrawingState[] = [];
const setRenderOptionsCalls: Array<unknown> = [];
const setExecutionLinesCalls: Array<unknown> = [];
const setAvailableIndicatorsCalls: BuiltinIndicator[][] = [];
const widgetUiOptionsCalls: Array<{
  showDataWindow?: boolean;
  availableIndicators?: BuiltinIndicator[];
  onUserDrawingToolSelect?: (tool: UserDrawingTool) => void;
  onUserDrawingUndo?: () => void;
  onUserDrawingRedo?: () => void;
  onIntervalChange?: (interval: ResolutionString) => void;
  onViewportChange?: (viewport: Viewport) => void;
  onAutoScaleDisabled?: (paneId: string) => void;
  onAutoScaleEnabled?: (paneId: string) => void;
  onResetViewport?: () => void;
  onTradeLineDragEnd?: () => void;
  isAutoScale?: (paneId: string) => boolean;
}> = [];
const clearPaneYOverridesCalls = { count: 0 };

class TealscriptTestWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  messages: unknown[] = [];

  postMessage(message: unknown): void {
    this.messages.push(message);
  }

  terminate(): void {}

  emit(data: unknown): void {
    this.onmessage?.({ data } as MessageEvent);
  }
}

// Use plain classes for mocks so mockReset doesn't strip implementations
vi.mock('./ui/TealchartWidgetUI', () => ({
  TealchartWidgetUI: class {
    constructor(options: {
      availableIndicators?: BuiltinIndicator[];
      onUserDrawingToolSelect?: (tool: UserDrawingTool) => void;
      onUserDrawingUndo?: () => void;
      onUserDrawingRedo?: () => void;
      onIntervalChange?: (interval: ResolutionString) => void;
    }) {
      widgetUiOptionsCalls.push(options);
    }
    // The real UI mounts chart-contained panels in its own overlay layer rather
    // than on document.body, so a stand-in has to offer one or every panel the
    // widget opens throws.
    private overlayRoot: HTMLElement | null = null;
    getOverlayRoot() {
      if (!this.overlayRoot) {
        this.overlayRoot = document.createElement('div');
        document.body.appendChild(this.overlayRoot);
      }
      return this.overlayRoot;
    }
    setBars(bars: Bar[]) {
      setBarsCalls.push([...bars]);
    }
    setPlots(plots: PlotOutput[]) {
      setPlotsCalls.push([...plots]);
    }
    setDrawings(drawings: DrawingOutput[]) {
      setDrawingsCalls.push([...drawings]);
    }
    setUserDrawingState(state: UserDrawingState) {
      setUserDrawingStateCalls.push(state);
    }
    setUserDrawingCommandAvailability() {}
    setDataLive(live: boolean) {
      setDataLiveCalls.push(live);
    }
    setLoading() {}
    setOrderLines() {}
    setPositionLines() {}
    setExecutionLines(lines: unknown) {
      setExecutionLinesCalls.push(lines);
    }
    setAvailableIndicators(indicators: BuiltinIndicator[]) {
      setAvailableIndicatorsCalls.push(indicators);
    }
    setPriceLines(lines: PriceLine[]) {
      setPriceLinesCalls.push(lines);
    }
    setPaneLayout() {}
    setPaneYRanges() {}
    clearPaneYOverrides() {
      clearPaneYOverridesCalls.count++;
    }
    setActiveIndicators() {}
    setViewport(viewport: Viewport) {
      setViewportCalls.push(viewport);
    }
    isViewportGestureActive() {
      return viewportGestureActive.value;
    }
    getMainPaneCover() {
      return null;
    }

    isTradeLineDragging() {
      return tradeLineDragging.value;
    }
    setCanvasOpacity() {}
    setDataUnavailable(reason: string | null) {
      dataUnavailableCalls.push(reason);
    }
    setCurrentLayout() {}
    updateBar(bar: Bar, bars: Bar[]) {
      updateBarCalls.push({ bar, bars: [...bars] });
    }
    setRenderOptions(options: unknown) {
      setRenderOptionsCalls.push(options);
    }
    setSymbol(symbol: string, exchangeName?: string) {
      setSymbolCalls.push({ symbol, exchangeName });
    }
    setInterval(requested: ResolutionString, displayed: ResolutionString) {
      setIntervalCalls.push([requested, displayed]);
    }
    setSupportedResolutions() {}
    resize() {}
    dispose() {
      this.overlayRoot?.remove();
      this.overlayRoot = null;
    }
    openIndicatorSettings() {}
    paint() {}
  },
}));

/** Predictable drawing ids. The real ones are random. */
const drawingIdCounter = vi.hoisted(() => ({ value: 0 }));
vi.mock('./drawings/drawingId', () => ({ createUserDrawingId: () => `drawing_${++drawingIdCounter.value}` }));

vi.mock('./GapDetectionManager', () => ({
  GapDetectionManager: class {
    setInterval() {}
    recordBar() {}
    start() {}
    stop() {}
    dispose() {}
    setLogger() {}
    setOnErrorStateChange() {}
    checkBarGap() {
      return null;
    }
    resetRetryState() {}
  },
}));

vi.mock('./debug/TealchartLogger', () => ({
  LogCategory: { Widget: 'Widget' },
  TealchartLogger: class {
    info() {}
    warn() {}
    error() {}
    debug() {}
  },
}));

// ============================================================================
// Test Helpers
// ============================================================================

function makeBars(count: number, startTime = 1000000, interval = 60000, basePrice = 50000): Bar[] {
  return Array.from({ length: count }, (_, i) => ({
    time: startTime + i * interval,
    open: basePrice + i * 10,
    high: basePrice + i * 10 + 50,
    low: basePrice + i * 10 - 50,
    close: basePrice + (i + 1) * 10,
    volume: 100 + i,
  }));
}

interface MockDatafeed extends IBasicDataFeed {
  _onReadyCb: ((config: DatafeedConfiguration) => void) | null;
  _resolveSymbolCb: ((info: LibrarySymbolInfo) => void) | null;
  _resolveSymbolErrCb: ((err: string) => void) | null;
  _getBarsCb: ((bars: DatafeedBar[], meta: { noData?: boolean }) => void) | null;
  _getBarsErrCb: ((err: string) => void) | null;
  _subscribeCb: ((bar: DatafeedBar) => void) | null;
  _subscribeGuid: string | null;
  _resetCb: (() => void) | null;
  _subscribeCalls: string[];
  _resolveSymbolCalls: string[];
  _getBarsCalls: { symbolInfo: LibrarySymbolInfo; resolution: string; periodParams: PeriodParams }[];
  _unsubscribeCalls: string[];
}

function createMockDatafeed(): MockDatafeed {
  const datafeed: MockDatafeed = {
    _onReadyCb: null,
    _resolveSymbolCb: null,
    _resolveSymbolErrCb: null,
    _getBarsCb: null,
    _getBarsErrCb: null,
    _subscribeCb: null,
    _subscribeGuid: null,
    _resetCb: null,
    _subscribeCalls: [],
    _resolveSymbolCalls: [],
    _getBarsCalls: [],
    _unsubscribeCalls: [],

    onReady(cb: (config: DatafeedConfiguration) => void) {
      datafeed._onReadyCb = cb;
      // Auto-trigger onReady synchronously for testing
      cb({ supported_resolutions: ['1', '5', '15', '60'] as ResolutionString[] });
    },
    searchSymbols(_userInput, _exchange, _symbolType, onResult) {
      onResult([]);
    },
    resolveSymbol(symbol: string, onResolve: (info: LibrarySymbolInfo) => void, onError: (reason: string) => void) {
      datafeed._resolveSymbolCalls.push(symbol);
      datafeed._resolveSymbolCb = onResolve;
      datafeed._resolveSymbolErrCb = onError;
    },
    getBars(
      symbolInfo: LibrarySymbolInfo,
      resolution: ResolutionString,
      periodParams: PeriodParams,
      onResult: (bars: DatafeedBar[], meta: { noData?: boolean }) => void,
      onError: (reason: string) => void,
    ) {
      datafeed._getBarsCalls.push({ symbolInfo, resolution, periodParams });
      datafeed._getBarsCb = onResult;
      datafeed._getBarsErrCb = onError;
    },
    subscribeBars(
      symbolInfo: LibrarySymbolInfo,
      resolution: ResolutionString,
      onTick: (bar: DatafeedBar) => void,
      listenerGuid: string,
      onResetCacheNeeded: () => void,
    ) {
      datafeed._subscribeCb = onTick;
      datafeed._subscribeGuid = listenerGuid;
      datafeed._resetCb = onResetCacheNeeded;
      datafeed._subscribeCalls.push(listenerGuid);
    },
    unsubscribeBars(guid) {
      datafeed._unsubscribeCalls.push(guid);
    },
  };
  return datafeed;
}

const defaultSymbolInfo: LibrarySymbolInfo = {
  name: 'BTCUSDT',
  full_name: 'BTCUSDT',
  description: 'Bitcoin/USDT',
  type: 'crypto',
  session: '24x7',
  exchange: 'Test',
  pricescale: 100,
  minmov: 1,
  has_intraday: true,
};

const userDrawingSpace: DrawingCoordinateSpace = {
  viewport: {
    startTime: 0,
    endTime: 100,
    priceMin: 0,
    priceMax: 100,
  },
  pane: {
    id: 'main',
    top: 0,
    height: 100,
    bottom: 100,
    yMin: 0,
    yMax: 100,
  },
  chartLeft: 0,
  chartRight: 100,
};

describe('volume settings persistence', () => {
  it('saves the volume height it actually renders, not the settings default', () => {
    // The settings store is seeded from DEFAULT_CHART_SETTINGS (0.2) and is never
    // seeded from the host's renderOptions, so reading height from the store
    // saved a value the chart never drew and grew the pane on the next load.
    const datafeed = createMockDatafeed();
    const widget = createWidget(datafeed, { renderOptions: { volumeHeight: 0.15 } });
    completeInit(datafeed);

    const saved = (widget as unknown as { _getCurrentSettings: () => { volumeHeight: number } })._getCurrentSettings();

    expect(saved.volumeHeight).toBe(0.15);
    widget.remove();
  });

  it("applies a loaded layout's chart properties to what actually renders", () => {
    // Persisting a property is useless if hydrate never reaches _renderOptions:
    // the colour would survive a reload and then not be drawn.
    const datafeed = createMockDatafeed();
    const widget = createWidget(datafeed);
    completeInit(datafeed);

    const internals = widget as unknown as {
      _handleLoadLayout: (settings: ChartSettings, warnings: string[], id: string, name: string) => void;
      _renderOptions: { backgroundColor?: string };
      _getCurrentSettings: () => ChartSettings;
    };
    internals._handleLoadLayout(
      { ...internals._getCurrentSettings(), chartProperties: { 'paneProperties.background': '#101418' } },
      [],
      'layout-1',
      'Layout 1',
    );

    expect(internals._renderOptions.backgroundColor).toBe('#101418');
    widget.remove();
  });

  it("does not leak one layout's colours into the next", () => {
    // _renderOptions is cumulative, so merging a loaded layout into it left the
    // previous layout's colours in place for anything the new one omits — the
    // chart drew layout A while saving layout B.
    const datafeed = createMockDatafeed();
    const widget = createWidget(datafeed, { renderOptions: { backgroundColor: '#16171a' } });
    completeInit(datafeed);

    const internals = widget as unknown as {
      _handleLoadLayout: (settings: ChartSettings, warnings: string[], id: string, name: string) => void;
      _renderOptions: { backgroundColor?: string };
      _getCurrentSettings: () => ChartSettings;
    };
    const base = internals._getCurrentSettings();

    internals._handleLoadLayout({ ...base, chartProperties: { 'paneProperties.background': '#101418' } }, [], 'a', 'A');
    expect(internals._renderOptions.backgroundColor).toBe('#101418');

    internals._handleLoadLayout({ ...base, chartProperties: undefined }, [], 'b', 'B');
    expect(internals._renderOptions.backgroundColor).toBe('#16171a');
    widget.remove();
  });

  it('clears indicator name labels when the next layout omits that setting', () => {
    const datafeed = createMockDatafeed();
    const widget = createWidget(datafeed);
    completeInit(datafeed);
    const state = widget as unknown as {
      _handleLoadLayout: (settings: ChartSettings, warnings: string[], id: string, name: string) => void;
      _getCurrentSettings: () => ChartSettings;
      _render: (dirty: number) => void;
    };
    const base = state._getCurrentSettings();
    state._handleLoadLayout({ ...base, chartProperties: { 'scalesProperties.showStudyPlotLabels': true } }, [], 'a', 'A');
    state._render(DIRTY.OPTIONS);
    expect(setRenderOptionsCalls.at(-1)).toMatchObject({ showIndicatorOutputAxisLabelTitles: true });
    state._handleLoadLayout({ ...base, chartProperties: undefined }, [], 'b', 'B');
    state._render(DIRTY.OPTIONS);
    expect(setRenderOptionsCalls.at(-1)).toMatchObject({ showIndicatorOutputAxisLabelTitles: false });
    widget.remove();
  });

  it("keeps the market's price decimals when a saved layout arrives after the market", () => {
    const datafeed = createMockDatafeed();
    const widget = createWidget(datafeed);
    completeInit(datafeed, undefined, { ...defaultSymbolInfo, pricescale: 10_000 });
    const state = widget as unknown as {
      _handleLoadLayout: (settings: ChartSettings, warnings: string[], id: string, name: string) => void;
      _getCurrentSettings: () => ChartSettings;
      _render: (dirty: number) => void;
    };
    state._handleLoadLayout(state._getCurrentSettings(), [], 'a', 'A');
    state._render(DIRTY.OPTIONS);
    expect(setRenderOptionsCalls.at(-1)).toMatchObject({ pricePrecision: 0.0001 });
    widget.remove();
  });

  it('persists a volume toggle applied through applyOverrides', () => {
    // applyOverrides only touched _renderOptions, so an override-hidden volume
    // still saved as visible and reappeared on the next load.
    const datafeed = createMockDatafeed();
    const widget = createWidget(datafeed);
    completeInit(datafeed);

    widget.applyOverrides({ 'volumePaneProperties.showVolume': false });
    const saved = (widget as unknown as { _getCurrentSettings: () => { showVolume: boolean } })._getCurrentSettings();

    expect(saved.showVolume).toBe(false);
    widget.remove();
  });
});

function createWidget(datafeed: MockDatafeed, overrides: Partial<TealchartWidgetOptions> = {}): TealchartWidget {
  drawingIdCounter.value = 0;
  const container = document.createElement('div');
  return new TealchartWidget(container, {
    container,
    symbol: 'BTCUSDT',
    interval: '60' as ResolutionString,
    datafeed,
    gapDetection: { enabled: false },
    disableDebugOverlay: true,
    // Keep the existing suite focused on widget behavior, not the default
    // localStorage persistence (tests that need it pass their own adapter).
    disable_default_layout_persistence: true,
    ...overrides,
  });
}

function widgetUiOverlayRoot(widget: TealchartWidget): HTMLElement {
  return (widget as unknown as { _ui: { getOverlayRoot(): HTMLElement } })._ui.getOverlayRoot();
}

/**
 * Helper: complete the init flow (onReady → resolveSymbol → getBars)
 */
function completeInit(datafeed: MockDatafeed, bars?: Bar[], symbolInfo?: LibrarySymbolInfo): void {
  // onReady is auto-called; resolve symbol
  datafeed._resolveSymbolCb?.(symbolInfo ?? defaultSymbolInfo);
  // Then getBars
  datafeed._getBarsCb?.(bars ?? makeBars(10), {});
}

describe('TealchartWidget', () => {
  beforeEach(() => {
    setSymbolCalls.length = 0;
    setBarsCalls.length = 0;
    dataUnavailableCalls.length = 0;
    setPriceLinesCalls.length = 0;
    setDataLiveCalls.length = 0;
    setIntervalCalls.length = 0;
    setPlotsCalls.length = 0;
    setDrawingsCalls.length = 0;
    updateBarCalls.length = 0;
    setViewportCalls.length = 0;
    viewportGestureActive.value = false;
    tradeLineDragging.value = false;
    setUserDrawingStateCalls.length = 0;
    setRenderOptionsCalls.length = 0;
    setExecutionLinesCalls.length = 0;
    setAvailableIndicatorsCalls.length = 0;
    widgetUiOptionsCalls.length = 0;
    clearPaneYOverridesCalls.count = 0;
    // Return null so _renderRafId doesn't get stuck at 0 after
    // the callback synchronously sets it to null (assignment order issue).
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0);
      return null;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    // Chart stores are cached for the process lifetime; clear between tests so
    // per-chartKey interval persistence doesn't leak across tests.
    clearChartStoreCache();
    try {
      localStorage.clear();
    } catch {
      // ignore
    }
  });

  it('does not build its UI again after the widget is removed', () => {
    const datafeed = createMockDatafeed();
    const widget = createWidget(datafeed);
    completeInit(datafeed);
    widget.remove();
    const built = widgetUiOptionsCalls.length;

    widget.setUserDrawingState(createUserDrawingState({ activeTool: 'trendLine' }));

    expect(widgetUiOptionsCalls).toHaveLength(built);
  });

  describe('interval autosave', () => {
    function openWithStore() {
      const datafeed = createMockDatafeed();
      const saveChart = vi.fn(async (_chart: { content: string }) => 'saved');
      const widget = createWidget(datafeed, {
        auto_save_delay: 0.001,
        save_load_adapter: {
          saveChart,
          getChartContent: async () => '',
          getAllCharts: async () => [],
          removeChart: async () => undefined,
        },
      });
      completeInit(datafeed);
      const { _chartStore: store } = widget as unknown as { _chartStore: ReturnType<typeof getChartStore> };
      return { saveChart, store, widget };
    }

    it('saves the layout when the user picks an interval and changes nothing else', async () => {
      const { saveChart, widget } = openWithStore();

      widgetUiOptionsCalls.at(-1)!.onIntervalChange!('15' as ResolutionString);

      await vi.waitFor(() => expect(saveChart).toHaveBeenCalled());
      expect(fromTvFormat(saveChart.mock.calls.at(-1)![0].content).data.interval).toBe('15');
      widget.remove();
    });

    it('leaves the layout clean for a repeated pick and for an interval the host sets', () => {
      const { store, widget } = openWithStore();

      widgetUiOptionsCalls.at(-1)!.onIntervalChange!('60' as ResolutionString);
      expect(store.isDirty.get()).toBe(false);
      widget.activeChart().setResolution('15' as ResolutionString);
      expect(store.isDirty.get()).toBe(false);
      widget.remove();
    });
  });

  describe('text drawing placement', () => {
    const point = { paneId: 'main', anchor: { time: 1_000, price: 100 }, position: { x: 0.5, y: 0.5 } };

    const opened: TealchartWidget[] = [];
    afterEach(() => opened.splice(0).forEach((widget) => widget.remove()));

    function place(tool: UserDrawingTool, stayInDrawingMode = false) {
      const widget = createWidget(createMockDatafeed());
      opened.push(widget);
      widget.setUserDrawingStayInDrawingMode(stayInDrawingMode);
      widget.setActiveUserDrawingTool(tool);
      const { _handleUserDrawingInput } = widget as unknown as {
        _handleUserDrawingInput(input: typeof point): boolean;
      };
      expect(_handleUserDrawingInput.call(widget, point)).toBe(true);
      return widget;
    }

    it.each<UserDrawingTool>([
      'textLabel',
      'note',
      'comment',
      'anchoredText',
      'anchoredNote',
      'priceLabel',
      'balloon',
      'signpost',
    ])('opens the text editor on a placed %s, and undo removes it in one step', (tool) => {
      const widget = place(tool);
      const [placed] = widget.getUserDrawingState().drawings;
      expect(widget.getUserDrawingState().textEdit).toMatchObject({ drawingId: placed!.id, value: '' });

      widget.updateUserDrawingTextEdit('Range high');
      expect(widget.commitUserDrawingTextEdit()).toBe(true);
      expect(widget.getUserDrawingState()).toMatchObject({ textEdit: null, drawings: [{ text: 'Range high' }] });

      expect(widget.undoUserDrawingCommand()).toBe(true);
      expect(widget.getUserDrawingState().drawings).toEqual([]);
      expect(widget.redoUserDrawingCommand()).toBe(true);
      expect(widget.getUserDrawingState().drawings).toMatchObject([{ text: 'Range high' }]);
    });

    it.each<UserDrawingTool>(['emoji', 'sticker', 'horizontalLine'])('opens no editor on a placed %s', (tool) => {
      const widget = place(tool);
      expect(widget.getUserDrawingState()).toMatchObject({ textEdit: null, drawings: [{ kind: tool }] });
    });

    it.each(['left', 'cancelled', 'left blank'])('removes a new label whose editor is %s without text', (how) => {
      const widget = place('textLabel');
      if (how === 'left blank') widget.updateUserDrawingTextEdit('  ');
      if (how === 'cancelled') widget.cancelUserDrawingTextEdit();
      else widget.commitUserDrawingTextEdit();

      expect(widget.getUserDrawingState()).toMatchObject({ drawings: [], textEdit: null, selection: null });
      expect(widget.undoUserDrawingCommand()).toBe(false);
    });

    it('opens the text editor once a callout has both its points', () => {
      const widget = place('callout');
      expect(widget.getUserDrawingState()).toMatchObject({ drawings: [], textEdit: null });
      const { _handleUserDrawingInput } = widget as unknown as {
        _handleUserDrawingInput(input: typeof point): boolean;
      };
      _handleUserDrawingInput.call(widget, { ...point, anchor: { time: 2_000, price: 110 } });
      expect(widget.getUserDrawingState()).toMatchObject({ drawings: [{ kind: 'callout' }], textEdit: { value: '' } });
      widget.cancelUserDrawingTextEdit();
      expect(widget.getUserDrawingState().drawings).toEqual([]);
    });

    it('keeps an existing label that is edited to nothing', () => {
      const widget = place('textLabel');
      widget.updateUserDrawingTextEdit('Range high');
      widget.commitUserDrawingTextEdit();
      widget.beginUserDrawingTextEdit();
      widget.updateUserDrawingTextEdit('');
      widget.commitUserDrawingTextEdit();
      expect(widget.getUserDrawingState().drawings).toMatchObject([{ text: '' }]);
    });

    it('keeps the tool active while the text is typed when drawing mode stays on', () => {
      const widget = place('textLabel', true);
      expect(widget.getUserDrawingState()).toMatchObject({ activeTool: 'textLabel', textEdit: { value: '' } });
      widget.updateUserDrawingTextEdit('First');
      widget.commitUserDrawingTextEdit();
      expect(widget.getUserDrawingState().activeTool).toBe('textLabel');
    });

    it('does not take focus from the editor when the pointer comes back over the chart', () => {
      const widget = place('textLabel');
      const { _container } = widget as unknown as { _container: HTMLElement };
      const focus = vi.spyOn(_container, 'focus');
      _container.dispatchEvent(new MouseEvent('mouseenter'));
      expect(focus).not.toHaveBeenCalled();
      widget.cancelUserDrawingTextEdit();
      _container.dispatchEvent(new MouseEvent('mouseenter'));
      expect(focus).toHaveBeenCalledOnce();
    });
  });

  describe('market identity (TEAL-859)', () => {
    const bybitSymbol = 'BYBITV5:BTCUSDT';
    const bybitLine: UserDrawing = {
      id: 'bybit-level',
      kind: 'horizontalLine',
      paneId: 'main',
      visible: true,
      locked: false,
      createdAt: 1,
      updatedAt: 1,
      price: 90_000,
      style: { lineColor: '#f5c542', lineWidth: 1, lineStyle: 'solid' },
    };
    type LayoutAccess = {
      _getCurrentSettings(): ChartSettings;
      _handleLoadLayout(settings: ChartSettings, warnings: string[], id: string, name: string): void;
    };

    const bybitIndicator = {
      id: 'bybit-sma',
      name: 'SMA',
      builtinId: 'sma',
      isVisible: true,
      inputs: { length: 10 },
      createdAt: 1,
    };

    it('settles a failed pinned-market reset after the feed changes venues', () => {
      const datafeed = createMockDatafeed();
      let source = 'BYBITV5:live';
      datafeed.getSourceIdentity = () => source;
      const widget = createWidget(datafeed, { symbol: bybitSymbol });
      completeInit(datafeed, undefined, { name: 'BTCUSDT', exchange: 'BYBITV5' });

      source = 'BINANCE:live';
      widget.chart().resetData();
      datafeed._resolveSymbolErrCb?.('Pinned venue unavailable');

      expect.soft(datafeed._resolveSymbolCalls).toEqual([bybitSymbol, bybitSymbol]);
      expect(datafeed._subscribeCalls).toHaveLength(1);
      expect(dataUnavailableCalls.at(-1)).toBe('symbolResolutionFailed');

      widget.chart().resetData();
      completeInit(datafeed, undefined, { name: 'BTCUSDT', exchange: 'BYBITV5' });
      expect(datafeed._resolveSymbolCalls).toEqual([bybitSymbol, bybitSymbol, bybitSymbol]);
      expect(datafeed._subscribeCalls).toHaveLength(2);
      expect(dataUnavailableCalls.at(-1)).toBeNull();
      widget.remove();
    });

    it.each(['initial resolve', 'resolve failure', 'history', 'reload resolve', 'live tick'])(
      'restarts %s after a venue rebind and keeps the round-trip markets isolated',
      (pending) => {
        const datafeed = createMockDatafeed();
        let source = 'BYBITV5:live';
        datafeed.getSourceIdentity = () => source;
        const widget = createWidget(datafeed, { interval: '240' });
        const layout = widget as unknown as LayoutAccess;
        const time = Date.UTC(2026, 0, 1);
        const bybit = { ...makeBars(1, time, 3_600_000, 90_000)[0]!, volume: 1 };
        const binance = { ...makeBars(1, time, 3_600_000, 91_000)[0]!, volume: 2 };
        const bybitInfo = { name: 'BTCUSDT', exchange: 'BYBITV5' };
        const binanceInfo = { name: 'BTCUSDT', exchange: 'BINANCE' };
        if (pending === 'history') datafeed._resolveSymbolCb?.(bybitInfo);
        const hadBybitHistory = pending === 'reload resolve' || pending === 'live tick';
        if (hadBybitHistory) {
          completeInit(datafeed, [bybit], bybitInfo);
          widget.setUserDrawingState(createUserDrawingState({ drawings: [bybitLine] }));
          if (pending === 'reload resolve') widget.chart().resetData();
        }
        const resolveCount = datafeed._resolveSymbolCalls.length;
        const historyCount = datafeed._getBarsCalls.length;
        const subscriptions = datafeed._subscribeCalls.length;

        source = 'BINANCE:live';
        if (pending === 'history') datafeed._getBarsCb?.([binance], {});
        else if (pending === 'live tick') datafeed._subscribeCb?.(binance);
        else if (pending === 'resolve failure') datafeed._resolveSymbolErrCb?.('Bybit was disconnected');
        else datafeed._resolveSymbolCb?.(binanceInfo);

        expect(datafeed._resolveSymbolCalls.slice(resolveCount)).toEqual(['BTCUSDT']);
        expect(datafeed._getBarsCalls).toHaveLength(historyCount);
        expect(datafeed._subscribeCalls).toHaveLength(subscriptions);
        completeInit(datafeed, [binance], binanceInfo);
        expect(layout._getCurrentSettings().symbol).toBe('BINANCE:BTCUSDT');
        expect(setBarsCalls.at(-1)?.[0]?.close).toBe(binance.close);
        expect(widget.getUserDrawingState().drawings).toEqual([]);
        const binanceLine = { ...bybitLine, id: 'binance-level', price: 91_000 };
        widget.setUserDrawingState(createUserDrawingState({ drawings: [binanceLine] }));

        source = 'BYBITV5:live';
        datafeed._resetCb?.();
        completeInit(datafeed, [bybit], bybitInfo);
        expect(layout._getCurrentSettings().symbol).toBe(bybitSymbol);
        expect(widget.getUserDrawingState().drawings).toMatchObject(hadBybitHistory ? [bybitLine] : []);
        expect(setBarsCalls.at(-1)?.[0]?.close).toBe(bybit.close);
        widget.remove();
      },
    );

    it('ignores a startup layout response from before a venue rebind', async () => {
      const datafeed = createMockDatafeed();
      let source = 'BYBITV5:live';
      datafeed.getSourceIdentity = () => source;
      const replies: Array<(content: string) => void> = [];
      const adapter = {
        saveChart: async () => 'saved',
        getChartContent: vi.fn(() => new Promise<string>((resolve) => replies.push(resolve))),
        getAllCharts: async () => [],
        removeChart: async () => undefined,
      };
      const chartKey = 'initial-layout-rebind';
      getChartStore(chartKey).currentLayout.set({ layoutId: 'saved', layoutName: 'Saved' });
      const widget = createWidget(datafeed, { chartKey, save_load_adapter: adapter });
      const layout = widget as unknown as LayoutAccess;
      completeInit(datafeed);
      await vi.waitFor(() => expect(replies).toHaveLength(1));
      const legacyContent = toTvFormat({
        ...layout._getCurrentSettings(),
        symbol: 'BTCUSDT',
        userDrawingState: createUserDrawingState({ drawings: [bybitLine] }),
      }, 'Saved').content;

      source = 'BINANCE:live';
      datafeed._resetCb?.();
      completeInit(datafeed);
      await vi.waitFor(() => expect(replies).toHaveLength(2));
      replies[0]!(legacyContent);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(widget.getUserDrawingState().drawings).toEqual([]);

      const binanceLine = { ...bybitLine, id: 'binance-level', price: 91_000 };
      replies[1]!(toTvFormat({
        ...layout._getCurrentSettings(),
        userDrawingState: createUserDrawingState({ drawings: [binanceLine] }),
      }, 'Saved').content);
      await vi.waitFor(() => expect(widget.getUserDrawingState().drawings).toMatchObject([binanceLine]));
      widget.remove();
    });

    it.each(['BTCUSDT', 'BYBITV5:BTCUSDT'])('keeps delayed startup layout %s on its original venue', async (symbol) => {
      const datafeed = createMockDatafeed();
      let source = 'BYBITV5:live';
      datafeed.getSourceIdentity = () => source;
      const replies: Array<(content: string) => void> = [];
      const adapter = {
        saveChart: async () => 'saved',
        getChartContent: () => new Promise<string>((resolve) => replies.push(resolve)),
        getAllCharts: async () => [],
        removeChart: async () => undefined,
      };
      const chartKey = 'same-content-layout-rebind';
      getChartStore(chartKey).currentLayout.set({ layoutId: 'saved', layoutName: 'Saved' });
      const widget = createWidget(datafeed, { chartKey, save_load_adapter: adapter });
      completeInit(datafeed);
      await vi.waitFor(() => expect(replies).toHaveLength(1));
      const saved = toTvFormat({
        ...(widget as unknown as LayoutAccess)._getCurrentSettings(),
        symbol,
        userDrawingState: createUserDrawingState({ drawings: [bybitLine] }),
      }, 'Saved').content;

      source = 'BINANCE:live';
      datafeed._resetCb?.();
      completeInit(datafeed);
      await vi.waitFor(() => expect(replies).toHaveLength(2));
      replies[0]!(saved);
      replies[1]!(saved);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect.soft(widget.getUserDrawingState().drawings).toEqual([]);

      source = 'BYBITV5:live';
      datafeed._resetCb?.();
      completeInit(datafeed);
      expect(widget.getUserDrawingState().drawings).toMatchObject([bybitLine]);
      widget.remove();
    });

    it('drops a picked legacy layout when the venue changes before its response', async () => {
      const datafeed = createMockDatafeed();
      let source = 'BYBITV5:live';
      datafeed.getSourceIdentity = () => source;
      const replies: Array<(content: string) => void> = [];
      const adapter = {
        saveChart: async () => 'saved',
        getChartContent: () => new Promise<string>((resolve) => replies.push(resolve)),
        getAllCharts: async () => [],
        removeChart: async () => undefined,
      };
      const chartKey = 'picked-layout-rebind';
      const widget = createWidget(datafeed, { chartKey, save_load_adapter: adapter });
      const layout = widget as unknown as LayoutAccess & { _handleLoadLayoutById(id: string): void };
      completeInit(datafeed);
      const saved = toTvFormat({
        ...layout._getCurrentSettings(),
        symbol: 'BTCUSDT',
        userDrawingState: createUserDrawingState({ drawings: [bybitLine] }),
      }, 'Picked').content;
      layout._handleLoadLayoutById('picked');
      await vi.waitFor(() => expect(replies).toHaveLength(1));

      source = 'BINANCE:live';
      datafeed._resetCb?.();
      completeInit(datafeed);
      replies[0]!(saved);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(widget.getUserDrawingState().drawings).toEqual([]);
      expect(getChartStore(chartKey).currentLayout.get().layoutId).toBeNull();
      widget.remove();
    });

    it('retries an initial pinned-market failure when the host repeats the symbol', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { symbol: bybitSymbol });
      datafeed._resolveSymbolErrCb?.('Venue still connecting');

      widget.setSymbol(bybitSymbol);
      widget.setSymbol(bybitSymbol);
      expect(datafeed._resolveSymbolCalls).toEqual([bybitSymbol, bybitSymbol]);
      completeInit(datafeed, undefined, { name: 'BTCUSDT', exchange: 'BYBITV5' });
      expect(dataUnavailableCalls.at(-1)).toBeNull();

      widget.setSymbol(bybitSymbol);
      expect(datafeed._resolveSymbolCalls).toHaveLength(2);
      widget.remove();
    });

    it('clears a failed load when the feed rebinds a bare ticker to another venue', () => {
      const datafeed = createMockDatafeed();
      let source = 'BYBITV5:live';
      datafeed.getSourceIdentity = () => source;
      const widget = createWidget(datafeed);
      completeInit(datafeed);
      datafeed._resetCb?.();
      datafeed._getBarsErrCb?.('Bybit history failed');

      source = 'BINANCE:live';
      widget.chart().resetData();
      expect(setBarsCalls.at(-1)).toEqual([]);
      expect(dataUnavailableCalls.at(-1)).toBeNull();
      widget.remove();
    });

    describe('layout picks', () => {
      type PickAccess = LayoutAccess & { _handleLoadLayoutById(id: string): void };
      const startupLine = { ...bybitLine, id: 'startup-level' };
      const pickedLine = { ...bybitLine, id: 'picked-level' };

      function setup(chartKey: string, { symbol = 'BTCUSDT', startup = true } = {}) {
        const datafeed = createMockDatafeed();
        const replies = new Map<string, (content: string) => void>();
        const adapter = {
          saveChart: async () => 'saved',
          getChartContent: (id: string | number) =>
            new Promise<string>((resolve) => replies.set(String(id), resolve)),
          getAllCharts: async () => [],
          removeChart: async () => undefined,
        };
        if (startup) getChartStore(chartKey).currentLayout.set({ layoutId: 'startup', layoutName: 'Startup' });
        const widget = createWidget(datafeed, { chartKey, symbol, save_load_adapter: adapter });
        const access = widget as unknown as PickAccess;
        const content = (line: UserDrawing, interval = '60') =>
          toTvFormat(
            {
              ...access._getCurrentSettings(),
              symbol,
              interval: interval as ResolutionString,
              userDrawingState: createUserDrawingState({ drawings: [line] }),
            },
            'Layout',
          ).content;
        const reply = async (id: string, body: string) => {
          await vi.waitFor(() => expect(replies.has(id)).toBe(true));
          replies.get(id)!(body);
          replies.delete(id);
          await new Promise((resolve) => setTimeout(resolve, 0));
        };
        const drawingIds = () => widget.getUserDrawingState().drawings.map(({ id }) => id);
        const layoutId = () => getChartStore(chartKey).currentLayout.get().layoutId;
        return { access, content, datafeed, drawingIds, layoutId, replies, reply, widget };
      }

      it('outranks a startup restore on another interval that answers first', async () => {
        const chart = setup('pick-over-startup', { symbol: bybitSymbol });
        completeInit(chart.datafeed);
        await vi.waitFor(() => expect(chart.replies.has('startup')).toBe(true));
        chart.access._handleLoadLayoutById('picked');
        await chart.reply('startup', chart.content(startupLine, '5'));
        expect(chart.widget.resolution()).toBe('60');
        await chart.reply('picked', chart.content(pickedLine));

        expect(chart.drawingIds()).toEqual([pickedLine.id]);
        expect(chart.layoutId()).toBe('picked');
        chart.widget.remove();
      });

      it.each(['', '{broken'])('restores the startup layout after a pick with content %j', async (unreadable) => {
        const chart = setup(`failed-pick-${unreadable}`, { symbol: bybitSymbol });
        completeInit(chart.datafeed);
        await vi.waitFor(() => expect(chart.replies.has('startup')).toBe(true));
        const startup = chart.content(startupLine);
        chart.access._handleLoadLayoutById('picked');
        await chart.reply('startup', startup);
        expect(chart.drawingIds()).toEqual([]);
        await chart.reply('picked', unreadable);
        await chart.reply('startup', startup);

        expect(chart.drawingIds()).toEqual([startupLine.id]);
        expect(chart.layoutId()).toBe('startup');
        chart.widget.remove();
      });

      it('survives its bare market resolving to a venue', async () => {
        const chart = setup('pick-before-resolve', { startup: false });
        chart.access._handleLoadLayoutById('picked');
        completeInit(chart.datafeed, undefined, { name: 'BTCUSDT', exchange: 'BYBITV5' });
        await chart.reply('picked', chart.content(pickedLine));

        expect(chart.drawingIds()).toEqual([pickedLine.id]);
        expect(chart.access._getCurrentSettings().symbol).toBe(bybitSymbol);
        chart.widget.remove();
      });

      it.each(['startup', 'picked'])('keeps every market when the %s layout has no content', async (id) => {
        const chart = setup(`unreadable-${id}`, { symbol: bybitSymbol, startup: id === 'startup' });
        completeInit(chart.datafeed);
        chart.widget.setUserDrawingState(createUserDrawingState({ drawings: [bybitLine] }));
        if (id === 'picked') chart.access._handleLoadLayoutById(id);
        await chart.reply(id, '');
        expect(chart.drawingIds()).toEqual([bybitLine.id]);

        chart.widget.setSymbol('BINANCE:BTCUSDT');
        expect(chart.drawingIds()).toEqual([]);
        chart.widget.setSymbol(bybitSymbol);
        expect(chart.drawingIds()).toEqual([bybitLine.id]);
        // The next save makes a new layout rather than writing over the unreadable one.
        expect(chart.layoutId()).toBeNull();
        chart.widget.remove();
      });
    });

    it('isolates drawings and 240-minute candles when a new source returns bare metadata', () => {
      const datafeed = createMockDatafeed();
      let source = 'BYBITV5:live';
      datafeed.getSourceIdentity = () => source;
      const widget = createWidget(datafeed, { interval: '240' });
      const layout = widget as unknown as LayoutAccess;
      const time = Date.UTC(2026, 0, 1);
      const bybit = { ...makeBars(1, time, 3_600_000, 90_000)[0]!, volume: 2 };
      const binance = { ...makeBars(1, time, 3_600_000, 91_000)[0]!, volume: 1 };
      const sparseInfo = { name: 'BTCUSDT', supported_resolutions: ['60'] as ResolutionString[] };
      completeInit(datafeed, [bybit], { ...sparseInfo, exchange: 'BYBITV5' });
      widget.setUserDrawingState(createUserDrawingState({ drawings: [bybitLine] }));
      datafeed.getCachedBars = vi.fn((market) => (market === 'BINANCE:BTCUSDT' ? [binance] : [bybit]));

      source = 'BINANCE:live';
      datafeed._resetCb?.();
      expect(datafeed._resolveSymbolCalls).toEqual(['BTCUSDT', 'BTCUSDT']);
      expect(datafeed.getCachedBars).toHaveBeenCalledWith('BINANCE:BTCUSDT', '60', expect.any(Object));
      expect(widget.getUserDrawingState().drawings).toEqual([]);
      expect(setBarsCalls.at(-1)?.[0]?.close).toBe(binance.close);
      completeInit(datafeed, [binance], sparseInfo);

      expect.soft(widget.getUserDrawingState().drawings).toEqual([]);
      expect.soft(setBarsCalls.at(-1)?.[0]?.close).toBe(binance.close);
      expect.soft(layout._getCurrentSettings().symbol).toBe('BINANCE:BTCUSDT');
      source = 'BYBITV5:live';
      datafeed._resetCb?.();
      completeInit(datafeed, [bybit], sparseInfo);
      expect(widget.getUserDrawingState().drawings).toMatchObject([bybitLine]);
      expect(setBarsCalls.at(-1)?.[0]?.close).toBe(bybit.close);
      widget.remove();
    });

    describe.each(['BTCUSDT', 'BYBITV5:BTCUSDT'])('venue binding for %s', (symbol) => {
      it.each([
        ['same venue with bare metadata', 'BYBITV5:live', {}],
        ['new venue with bare metadata', 'BINANCE:live', {}],
        ['new venue with exchange metadata', 'BINANCE:live', { exchange: 'BINANCE' }],
        ['new venue with a qualified name', 'BINANCE:live', { full_name: 'BINANCE:BTCUSDT' }],
        ['new venue with stale qualified metadata', 'BINANCE:live', { full_name: bybitSymbol, exchange: 'BYBITV5' }],
        ['same venue on testnet', 'BYBITV5:testnet', {}],
      ] as const)('handles %s', (_label, nextSource, metadata) => {
        const datafeed = createMockDatafeed();
        let source = 'bybitv5:live';
        datafeed.getSourceIdentity = () => source;
        const widget = createWidget(datafeed, { symbol });
        const bybit = makeBars(10, Date.UTC(2026, 0, 1), 3_600_000, 90_000);
        completeInit(datafeed, bybit, { name: 'BTCUSDT', exchange: 'BYBITV5' });
        widget.setUserDrawingState(createUserDrawingState({ drawings: [bybitLine] }));

        source = nextSource;
        widget.chart().resetData();
        expect(datafeed._resolveSymbolCalls).toEqual([symbol, symbol]);
        const changedMarket = symbol === 'BTCUSDT' && nextSource !== 'BYBITV5:live';
        if (changedMarket) expect(setBarsCalls.at(-1)).toEqual([]);
        const replacement = changedMarket ? makeBars(10, bybit[0]!.time, 3_600_000, 91_000) : bybit;
        completeInit(datafeed, replacement, { name: 'BTCUSDT', ...metadata });

        expect(widget.getUserDrawingState().drawings.map(({ id }) => id)).toEqual(changedMarket ? [] : [bybitLine.id]);
        expect(setBarsCalls.at(-1)?.at(-1)?.close).toBe(replacement.at(-1)?.close);
        const market = changedMarket
          ? (nextSource === 'BYBITV5:testnet' ? 'BYBITV5-TESTNET:BTCUSDT' : 'BINANCE:BTCUSDT')
          : bybitSymbol;
        expect((widget as unknown as LayoutAccess)._getCurrentSettings().symbol).toBe(market);
        widget.remove();
      });
    });

    it('switches between a pinned qualified request and the bare ticker on the bound venue', () => {
      const datafeed = createMockDatafeed();
      let source = 'BINANCE:live';
      datafeed.getSourceIdentity = () => source;
      const widget = createWidget(datafeed, { symbol: bybitSymbol });
      const binanceLine = { ...bybitLine, id: 'binance-level', price: 91_000 };
      completeInit(datafeed);
      widget.setUserDrawingState(createUserDrawingState({ drawings: [bybitLine] }));

      widget.chart().setSymbol('BTCUSDT');
      completeInit(datafeed, undefined, { name: 'BTCUSDT' });
      expect(widget.getUserDrawingState().drawings).toEqual([]);
      widget.setUserDrawingState(createUserDrawingState({ drawings: [binanceLine] }));

      widget.chart().setSymbol('binance:BTCUSDT');
      completeInit(datafeed, undefined, { name: 'BTCUSDT' });
      expect(widget.getUserDrawingState().drawings).toMatchObject([binanceLine]);
      source = 'BYBITV5:live';
      widget.chart().resetData();
      completeInit(datafeed, undefined, { name: 'BTCUSDT' });
      expect(datafeed._resolveSymbolCalls).toEqual([bybitSymbol, 'BTCUSDT', 'binance:BTCUSDT', 'binance:BTCUSDT']);
      expect(widget.getUserDrawingState().drawings).toMatchObject([binanceLine]);
      widget.remove();
    });

    it.each(['BTCUSDT', 'BYBITV5:BTCUSDT'])('keys the initial cache for %s before resolving', (symbol) => {
      const datafeed = createMockDatafeed();
      datafeed.getSourceIdentity = () => 'bybitv5:live';
      const bars = makeBars(10, Date.UTC(2026, 0, 1));
      datafeed.getCachedBars = vi.fn(() => bars);
      const widget = createWidget(datafeed, { symbol });

      expect(datafeed.getCachedBars).toHaveBeenCalledWith(bybitSymbol, '60', expect.any(Object));
      expect(setBarsCalls.at(-1)?.at(-1)?.close).toBe(bars.at(-1)?.close);
      expect(datafeed._resolveSymbolCalls).toEqual([symbol]);
      widget.remove();
    });

    it('skips a cache bound to a different venue than the qualified request', () => {
      const datafeed = createMockDatafeed();
      datafeed.getSourceIdentity = () => 'BYBITV5:live';
      datafeed.getCachedBars = vi.fn(() => makeBars(10));
      const widget = createWidget(datafeed, { symbol: 'BINANCE:BTCUSDT' });
      const binance = makeBars(10, Date.UTC(2026, 0, 1), 3_600_000, 91_000);
      expect(datafeed.getCachedBars).not.toHaveBeenCalled();
      completeInit(datafeed, binance, { name: 'BTCUSDT' });
      expect(datafeed.getCachedBars).not.toHaveBeenCalled();
      expect(setBarsCalls.at(-1)?.at(-1)?.close).toBe(binance.at(-1)?.close);
      widget.remove();
    });

    it.each(['qualified metadata', 'source identity'])('reopens a bare-ticker layout qualified by %s', async (identity) => {
      const datafeed = createMockDatafeed();
      if (identity === 'source identity') datafeed.getSourceIdentity = () => 'bybitv5:live';
      const widget = createWidget(datafeed);
      const symbolInfo = { name: 'BTCUSDT', full_name: identity === 'qualified metadata' ? bybitSymbol : undefined };
      completeInit(datafeed, undefined, symbolInfo);
      widget.setUserDrawingState(createUserDrawingState({ drawings: [bybitLine] }));
      const adapter = new StorageSaveLoadAdapter(localStorage);
      const id = await saveTealchartLayout((widget as unknown as LayoutAccess)._getCurrentSettings(), 'BTC', adapter);
      const saved = await loadAsTealchart(id, adapter);
      widget.remove();

      const reopened = createWidget(datafeed, { symbol: bybitSymbol });
      completeInit(datafeed, undefined, symbolInfo);
      (reopened as unknown as LayoutAccess)._handleLoadLayout(saved.data, saved.warnings, id, 'BTC');

      expect(reopened.getUserDrawingState().drawings).toMatchObject([bybitLine]);
      expect(saved.data.symbol).toBe(bybitSymbol);
      reopened.remove();
    });

    it('discards outstanding history when the bare ticker returns to its original venue', () => {
      const datafeed = createMockDatafeed();
      let source = 'BYBITV5:live';
      datafeed.getSourceIdentity = () => source;
      const widget = createWidget(datafeed, { interval: '240' });
      const time = Date.UTC(2026, 0, 1);
      const bybit = makeBars(1, time, 3_600_000, 90_000);
      const binance = makeBars(1, time, 3_600_000, 91_000);
      const sparseInfo = { name: 'BTCUSDT' };
      completeInit(datafeed, bybit, sparseInfo);
      widget.setUserDrawingState(createUserDrawingState({ drawings: [bybitLine] }));

      source = 'BINANCE:live';
      datafeed._resetCb?.();
      datafeed._resolveSymbolCb?.(sparseInfo);
      const pendingBinanceHistory = datafeed._getBarsCb!;
      source = 'BYBITV5:live';
      widget.chart().resetData();
      completeInit(datafeed, bybit, sparseInfo);
      pendingBinanceHistory(binance, {});

      expect(widget.getUserDrawingState().drawings).toMatchObject([bybitLine]);
      expect(setBarsCalls.at(-1)?.[0]?.close).toBe(bybit[0]?.close);
      widget.remove();
    });

    it.each(['chart reset', 'feed reset'])('restores venue-specific drawings after a bare ticker %s', (resetKind) => {
      const datafeed = createMockDatafeed();
      let exchange = 'BYBITV5';
      datafeed.getSourceIdentity = () => `${exchange}:live`;
      const widget = createWidget(datafeed);
      const layout = widget as unknown as LayoutAccess;
      completeInit(datafeed, undefined, { name: 'BTCUSDT', exchange });
      widget.setUserDrawingState(createUserDrawingState({ drawings: [bybitLine] }));
      const reset = (nextExchange: string) => {
        const resolveCount = datafeed._resolveSymbolCalls.length;
        exchange = nextExchange;
        if (resetKind === 'chart reset') widget.chart().resetData();
        else datafeed._resetCb?.();
        expect(datafeed._resolveSymbolCalls.slice(resolveCount)).toEqual(['BTCUSDT']);
        completeInit(datafeed, undefined, { name: 'BTCUSDT', exchange });
      };

      reset('BINANCE');
      expect(widget.getUserDrawingState().drawings).toEqual([]);
      expect(layout._getCurrentSettings().symbol).toBe('BINANCE:BTCUSDT');
      const binanceLine = { ...bybitLine, id: 'binance-level', price: 91_000 };
      widget.setUserDrawingState(createUserDrawingState({ drawings: [binanceLine] }));

      reset('BYBITV5');
      expect(widget.getUserDrawingState().drawings).toMatchObject([bybitLine]);
      expect(layout._getCurrentSettings().symbol).toBe(bybitSymbol);
      widget.remove();
    });

    it('keeps derived candles separate when both venues resolve to the same sparse metadata', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { symbol: 'BYBITV5:BTCUSDT', interval: '240' });
      const time = Date.UTC(2026, 0, 1);
      const bybit = { ...makeBars(1, time, 3_600_000, 90_000)[0]!, volume: 2 };
      const binance = { ...makeBars(1, time, 3_600_000, 91_000)[0]!, volume: 1 };
      const symbolInfo = { name: 'BTCUSDT' };
      completeInit(datafeed, [bybit], symbolInfo);
      expect(datafeed._getBarsCalls.at(-1)?.resolution).toBe('60');

      widget.setSymbol('BINANCE:BTCUSDT');
      completeInit(datafeed, [binance], symbolInfo);

      expect(setBarsCalls.at(-1)?.[0]?.close).toBe(binance.close);
      const binanceTick = { ...binance, time: time + 3_600_000, high: binance.high + 100 };
      datafeed._subscribeCb?.(binanceTick);
      expect(updateBarCalls.at(-1)?.bar).toMatchObject({ low: binance.low, high: binanceTick.high, volume: 2 });
      widget.remove();
    });

    it.each(['BYBITV5:BTCUSDT', 'ETHUSDT'])('claims legacy content for one venue when opened on %s', async (symbol) => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { symbol });
      completeInit(datafeed);
      const state = widget as unknown as LayoutAccess;
      const legacy = fromTvFormat(
        toTvFormat(
          {
            ...state._getCurrentSettings(),
            symbol: 'BTCUSDT',
            marketDrawings: undefined,
            indicators: [bybitIndicator],
            userDrawingState: createUserDrawingState({ drawings: [bybitLine] }),
          },
          'Legacy',
        ),
      );
      state._handleLoadLayout(legacy.data, legacy.warnings, 'legacy', 'Legacy');
      if (symbol === 'ETHUSDT') {
        expect(widget.getUserDrawingState().drawings).toEqual([]);
        widget.setSymbol('BYBITV5:BTCUSDT');
      }
      expect(widget.exportUserDrawingStateForLayout()?.drawings).toMatchObject([bybitLine]);
      expect(state._getCurrentSettings().indicators).toMatchObject([{ id: bybitIndicator.id, inputs: bybitIndicator.inputs }]);

      widget.setSymbol('BINANCE:BTCUSDT');
      const binance = state._getCurrentSettings();
      expect(widget.getUserDrawingState().drawings).toEqual([]);
      expect(binance.indicators).toMatchObject([{ id: bybitIndicator.id }]);
      expect(binance.symbol).toBe('BINANCE:BTCUSDT');
      const binanceLine = { ...bybitLine, id: 'binance-level', price: 91_000 };
      widget.setUserDrawingState(createUserDrawingState({ drawings: [binanceLine] }));
      const adapter = new StorageSaveLoadAdapter(localStorage);
      const id = await saveTealchartLayout(state._getCurrentSettings(), 'Per market', adapter);
      const saved = await loadAsTealchart(id, adapter);
      expect(saved.data.symbol).toBe('BINANCE:BTCUSDT');
      widget.remove();

      const reopened = createWidget(createMockDatafeed(), { symbol: 'BINANCE:BTCUSDT', chartKey: 'reopened-layout' });
      const reopenedState = reopened as unknown as LayoutAccess;
      reopenedState._handleLoadLayout(saved.data, saved.warnings, id, 'Per market');
      expect(reopened.getUserDrawingState().drawings).toMatchObject([binanceLine]);
      reopened.setSymbol('BYBITV5:BTCUSDT');
      expect(reopenedState._getCurrentSettings().symbol).toBe('BYBITV5:BTCUSDT');
      expect(reopened.exportUserDrawingStateForLayout()?.drawings).toMatchObject([bybitLine]);
      expect(reopenedState._getCurrentSettings().indicators).toMatchObject([
        { id: bybitIndicator.id, inputs: bybitIndicator.inputs },
      ]);
      reopened.remove();
    });

    it('keeps studies when a chart key is reused on another market', () => {
      const chartKey = 'market-remount';
      const datafeed = createMockDatafeed();
      const bybit = createWidget(datafeed, { symbol: bybitSymbol, chartKey });
      completeInit(datafeed);
      const store = getChartStore(chartKey);
      store.settings.setKey('indicators', [bybitIndicator]);
      bybit.remove();

      const binance = createWidget(datafeed, { symbol: 'BINANCE:BTCUSDT', chartKey });
      completeInit(datafeed);
      expect(store.settings.get().indicators).toEqual([bybitIndicator]);
      binance.remove();
    });

    it.each(['symbol change', 'account change', 'account change with a source identity'])(
      'keeps and autosaves indicators through a %s',
      async (change) => {
        const datafeed = createMockDatafeed();
        let exchange = 'BYBITV5';
        if (change.endsWith('identity')) datafeed.getSourceIdentity = () => `${exchange}:live`;
        const workers: TealscriptTestWorker[] = [];
        const saveChart = vi.fn(async (_chart: { content: string }) => 'saved');
        const widget = createWidget(datafeed, {
          auto_save_delay: 0.001,
          save_load_adapter: {
            saveChart,
            getChartContent: async () => '',
            getAllCharts: async () => [],
            removeChart: async () => undefined,
          },
          createTealscriptWorker: () => {
            const worker = new TealscriptTestWorker();
            workers.push(worker);
            return worker as unknown as Worker;
          },
        });
        completeInit(datafeed, undefined, { name: 'BTCUSDT', exchange });
        const addition = widget.activeChart().addBuiltinIndicator('rsi');
        workers[0]!.emit({ type: 'ready' });
        const study = (await addition)!;
        const preserved = [
          { id: 'tv-only', source: { id: 'tv-only', type: 'Study' }, mappingStatus: 'preserved' as const },
        ];
        const { _chartStore: store } = widget as unknown as { _chartStore: ReturnType<typeof getChartStore> };
        store.settings.setKey('preservedTradingViewStudies', preserved);
        widget.setUserDrawingState(createUserDrawingState({ drawings: [bybitLine] }));

        const ticker = change === 'symbol change' ? 'ETHUSDT' : 'BTCUSDT';
        if (change === 'symbol change') widget.setSymbol(ticker);
        else {
          exchange = 'BINANCE';
          datafeed._resetCb?.();
          widget.chart().resetData();
        }
        completeInit(datafeed, undefined, { name: ticker, exchange });
        const market = `${exchange}:${ticker}`;
        expect(widget.activeChart().getAllStudies().map(({ id }) => id)).toEqual([study.getId()]);
        expect(widget.getUserDrawingState().drawings).toEqual([]);

        saveChart.mockClear();
        widget.setUserDrawingState(createUserDrawingState({ drawings: [{ ...bybitLine, id: 'next-level' }] }));
        await vi.waitFor(() => expect(saveChart).toHaveBeenCalled());
        const saved = fromTvFormat(saveChart.mock.calls.at(-1)![0].content).data;
        expect(saved.symbol).toBe(market);
        expect(saved.indicators).toMatchObject([{ builtinId: 'rsi' }]);
        expect(saved.preservedTradingViewStudies).toEqual(
          expect.arrayContaining([expect.objectContaining({ id: 'tv-only' })]),
        );
        expect(saved.userDrawingState?.drawings).toMatchObject([{ id: 'next-level' }]);
        expect(saved.marketDrawings?.[bybitSymbol]).toMatchObject([bybitLine]);
        widget.remove();
      },
    );

    describe('drawing preferences and early drawings', () => {
      const preferences = {
        favoriteTools: ['trendLine', 'horizontalLine'] as UserDrawing['kind'][],
        favoriteToolbarPosition: { x: 12, y: 34 },
        magnetMode: 'strong' as const,
        stayInDrawingMode: true,
        defaultStylesByKind: {
          trendLine: { lineColor: '#ff0000', lineWidth: 3 as const, lineStyle: 'dashed' as const },
        },
      };
      const earlyLine = { ...bybitLine, id: 'early-level' };
      const bybitInfo = { name: 'BTCUSDT', exchange: 'BYBITV5' };
      const drawingIds = (widget: TealchartWidget) => widget.getUserDrawingState().drawings.map(({ id }) => id);

      /** A widget over real layout storage, so a second one is a page reload. */
      function open(chartKey: string, symbol = 'BTCUSDT', autoSaveDelay = 0.001) {
        const adapter = new StorageSaveLoadAdapter(localStorage);
        const updateChart = vi.spyOn(adapter, 'updateChart');
        const datafeed = createMockDatafeed();
        const widget = createWidget(datafeed, {
          chartKey,
          symbol,
          save_load_adapter: adapter,
          auto_save_delay: autoSaveDelay,
        });
        const access = widget as unknown as LayoutAccess & { _handleLoadLayoutById(id: string): void };
        return { access, adapter, datafeed, updateChart, widget };
      }

      const draw = (widget: TealchartWidget, line: UserDrawing) =>
        widget.setUserDrawingState({
          ...widget.getUserDrawingState(),
          drawings: [...widget.getUserDrawingState().drawings, line],
        });

      it.each(['pick', 'cold start'])('keeps the preferences of a layout from another market on %s', async (how) => {
        const saved = open('preferences-source', bybitSymbol, 0);
        completeInit(saved.datafeed);
        const settings = {
          ...saved.access._getCurrentSettings(),
          userDrawingState: createUserDrawingState({ ...preferences, drawings: [bybitLine] }),
        };
        const id = await saveTealchartLayout(settings, 'Main', saved.adapter);
        saved.widget.remove();

        const chartKey = `preferences-${how}`;
        if (how === 'cold start') getChartStore(chartKey).currentLayout.set({ layoutId: id, layoutName: 'Main' });
        const chart = open(chartKey, 'BYBITV5:ETHUSDT');
        completeInit(chart.datafeed, undefined, { name: 'ETHUSDT', exchange: 'BYBITV5' });
        if (how === 'pick') chart.access._handleLoadLayoutById(id);
        await vi.waitFor(() => expect(chart.widget.getUserDrawingState()).toMatchObject(preferences));
        expect(drawingIds(chart.widget)).toEqual([]);

        chart.updateChart.mockClear();
        draw(chart.widget, earlyLine);
        await vi.waitFor(() => expect(chart.updateChart).toHaveBeenCalled());
        const reloaded = (await loadAsTealchart(id, chart.adapter)).data;
        expect(reloaded.userDrawingState).toMatchObject({ ...preferences, drawings: [earlyLine] });
        chart.widget.setSymbol(bybitSymbol);
        expect(drawingIds(chart.widget)).toEqual([bybitLine.id]);
        expect(chart.widget.getUserDrawingState()).toMatchObject(preferences);
        chart.widget.remove();
      });

      it('saves one copy of the preferences however many markets are visited', async () => {
        const chart = open('one-preferences-copy', bybitSymbol, 0);
        completeInit(chart.datafeed);
        chart.widget.setUserDrawingState(createUserDrawingState({ ...preferences, drawings: [bybitLine] }));
        for (const base of ['ETH', 'SOL', 'XRP']) chart.widget.setSymbol(`BYBITV5:${base}USDT`);

        const { content } = toTvFormat(chart.access._getCurrentSettings(), 'Layout');
        expect(content.match(/"favoriteTools"/g)).toHaveLength(1);
        expect(content).toContain(bybitLine.id);
        expect(content).not.toContain('BYBITV5:ETHUSDT');
        expect(content).not.toContain('BYBITV5:SOLUSDT');
        chart.widget.remove();
      });

      it.each(['stays', 'switches away before resolving'])(
        'keeps a drawing made before the market resolves when the chart %s',
        async (path) => {
          const chart = open('early-drawing');
          draw(chart.widget, earlyLine);
          if (path !== 'stays') {
            chart.widget.setSymbol('ETHUSDT');
            completeInit(chart.datafeed, undefined, { name: 'ETHUSDT', exchange: 'BYBITV5' });
            expect(drawingIds(chart.widget)).toEqual([]);
          } else {
            completeInit(chart.datafeed, undefined, bybitInfo);
            expect(drawingIds(chart.widget)).toEqual([earlyLine.id]);
          }
          draw(chart.widget, bybitLine);
          await vi.waitFor(() => expect(getChartStore('early-drawing').isDirty.get()).toBe(false));
          const id = getChartStore('early-drawing').currentLayout.get().layoutId!;
          chart.widget.remove();
          clearChartStoreCache();

          getChartStore('early-drawing').currentLayout.set({ layoutId: id, layoutName: 'Default' });
          const reloaded = open('early-drawing', bybitSymbol);
          completeInit(reloaded.datafeed, undefined, bybitInfo);
          const expected = path === 'stays' ? [earlyLine.id, bybitLine.id] : [earlyLine.id];
          await vi.waitFor(() => expect(drawingIds(reloaded.widget)).toEqual(expected));
          reloaded.widget.remove();
        },
      );

      describe('a drawing made before the startup layout loads, whose id is taken', () => {
        const eth = { name: 'ETHUSDT', exchange: 'BYBITV5' };
        const ethSymbol = 'BYBITV5:ETHUSDT';
        const taken = { ...bybitLine, id: 'taken', createdAt: 1 };
        const early = { ...earlyLine, id: 'taken', createdAt: 2 };

        /** Every id in the saved layout, on any market. */
        const savedIds = async (id: string, adapter: StorageSaveLoadAdapter) => {
          const { userDrawingState, marketDrawings } = (await loadAsTealchart(id, adapter)).data;
          return [userDrawingState?.drawings ?? [], ...Object.values(marketDrawings ?? {})].flat().map((d) => d.id);
        };

        it.each([
          ['another market', ethSymbol],
          ['its own market', bybitSymbol],
        ])('gets a fresh id when %s has it, and both survive', async (_name, symbol) => {
          const chartKey = `early-taken-${symbol}`;
          const source = open(chartKey, bybitSymbol, 0);
          completeInit(source.datafeed);
          draw(source.widget, taken);
          const id = await saveTealchartLayout(source.access._getCurrentSettings(), 'Main', source.adapter);
          source.widget.remove();
          clearChartStoreCache();

          getChartStore(chartKey).currentLayout.set({ layoutId: id, layoutName: 'Main' });
          const chart = open(chartKey, symbol);
          draw(chart.widget, early);
          completeInit(chart.datafeed, undefined, symbol === ethSymbol ? eth : bybitInfo);
          await vi.waitFor(() => expect(chart.updateChart).toHaveBeenCalled());

          const shown = chart.widget.getUserDrawingState().drawings;
          expect(shown.map(({ createdAt }) => createdAt)).toEqual(symbol === ethSymbol ? [2] : [1, 2]);
          expect(shown.at(-1)).toEqual({ ...early, id: 'drawing_1' });
          expect((await savedIds(id, chart.adapter)).sort()).toEqual(['drawing_1', 'taken']);
          chart.widget.setSymbol(bybitSymbol);
          expect(chart.widget.getUserDrawingState().drawings[0]).toEqual(taken);
          chart.widget.remove();
        });

        it('keeps its selection and open properties, and ends a text edit, when the market resolves', () => {
          const chart = open('early-taken-selected', bybitSymbol, 0);
          completeInit(chart.datafeed);
          draw(chart.widget, taken);
          chart.widget.setSymbol('ETHUSDT');
          draw(chart.widget, early);
          chart.widget.setUserDrawingState({
            ...chart.widget.getUserDrawingState(),
            selection: { drawingId: 'taken', drawingIds: ['taken'] },
            textEdit: { drawingId: 'taken', value: 'a', originalValue: '', startedAt: 1 },
          });
          const panel = chart.widget as unknown as { _userDrawingPropertiesPanelDrawingId?: string };
          panel._userDrawingPropertiesPanelDrawingId = 'taken';
          completeInit(chart.datafeed, undefined, eth);

          expect(chart.widget.getUserDrawingState()).toMatchObject({
            drawings: [{ id: 'drawing_1', createdAt: 2 }],
            selection: { drawingId: 'drawing_1', drawingIds: ['drawing_1'] },
            textEdit: null,
          });
          expect(panel._userDrawingPropertiesPanelDrawingId).toBe('drawing_1');
          expect(chart.widget.canUndoUserDrawingCommand()).toBe(false);
          chart.widget.setSymbol(bybitSymbol);
          expect(chart.widget.getUserDrawingState().drawings).toEqual([taken]);
          chart.widget.remove();
        });
      });

      it('adds an early drawing to those already stored for the resolved market', () => {
        const chart = open('early-merge', bybitSymbol, 0);
        completeInit(chart.datafeed);
        draw(chart.widget, bybitLine);
        chart.widget.setSymbol('BTCUSDT');
        draw(chart.widget, earlyLine);
        draw(chart.widget, { ...bybitLine, price: 1 });
        completeInit(chart.datafeed, undefined, bybitInfo);

        expect(drawingIds(chart.widget)).toEqual([bybitLine.id, earlyLine.id]);
        expect(chart.widget.getUserDrawingState().drawings[0]).toMatchObject({ price: bybitLine.price });
        chart.widget.remove();
      });

      it.each(['stays', 'switches away'])(
        'keeps a saved startup layout and a drawing made before it loads when the chart %s',
        async (path) => {
          const chartKey = `early-startup-${path}`;
          const source = open('early-startup-source', bybitSymbol, 0);
          completeInit(source.datafeed);
          const settings = {
            ...source.access._getCurrentSettings(),
            indicators: [bybitIndicator],
            userDrawingState: createUserDrawingState({ ...preferences, drawings: [bybitLine] }),
          };
          const id = await saveTealchartLayout(settings, 'Main', source.adapter);
          source.widget.remove();

          getChartStore(chartKey).currentLayout.set({ layoutId: id, layoutName: 'Main' });
          const chart = open(chartKey);
          draw(chart.widget, earlyLine);
          await new Promise((resolve) => setTimeout(resolve, 20));
          expect(chart.updateChart).not.toHaveBeenCalled();
          if (path === 'stays') completeInit(chart.datafeed, undefined, bybitInfo);
          else {
            chart.widget.setSymbol('ETHUSDT');
            completeInit(chart.datafeed, undefined, { name: 'ETHUSDT', exchange: 'BYBITV5' });
          }
          await vi.waitFor(() => expect(chart.updateChart).toHaveBeenCalled());
          if (path !== 'stays') {
            chart.widget.setSymbol('BTCUSDT');
            completeInit(chart.datafeed, undefined, bybitInfo);
          }
          expect(drawingIds(chart.widget)).toEqual([bybitLine.id, earlyLine.id]);
          expect(chart.widget.getUserDrawingState()).toMatchObject(preferences);
          expect((await loadAsTealchart(id, chart.adapter)).data.indicators).toMatchObject([{ id: bybitIndicator.id }]);
          chart.widget.remove();
        },
      );
    });

    describe('a layout save that finishes late', () => {
      type SaveAccess = LayoutAccess & {
        _handleDeleteLayout(id: string): void;
        _handleLoadLayoutById(id: string): void;
        _handleSaveAsLayout(name: string): void;
        _handleSaveCurrentLayout(): void;
      };
      const line = (id: string): UserDrawing => ({ ...bybitLine, id });
      const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

      /** A chart on layout A, with a saved layout B, whose next write waits for `release`. */
      async function setup(chartKey: string) {
        const adapter = new StorageSaveLoadAdapter(localStorage, { namespace: chartKey });
        const datafeed = createMockDatafeed();
        const widget = createWidget(datafeed, { chartKey, symbol: bybitSymbol, save_load_adapter: adapter });
        const access = widget as unknown as SaveAccess;
        completeInit(datafeed);
        const layout = (id: string) => ({
          ...access._getCurrentSettings(),
          userDrawingState: createUserDrawingState({ drawings: [line(id)] }),
          marketDrawings: { 'BINANCE:BTCUSDT': [line(`${id}-other`)] },
        });
        const a = await saveTealchartLayout(layout('a'), 'A', adapter);
        const b = await saveTealchartLayout(layout('b'), 'B', adapter);
        const store = getChartStore(chartKey);
        const pick = async (id: string) => {
          access._handleLoadLayoutById(id);
          await vi.waitFor(() => expect(store.currentLayout.get().layoutId).toBe(id));
        };
        await pick(a);
        let release = () => undefined as void;
        const gate = new Promise<void>((resolve) => (release = resolve));
        const { saveChart, updateChart } = adapter;
        const write = vi.fn();
        adapter.saveChart = async (...args) => {
          write();
          await gate;
          return saveChart.apply(adapter, args);
        };
        adapter.updateChart = async (...args) => {
          write();
          await gate;
          return updateChart.apply(adapter, args);
        };
        const draw = (id: string) =>
          widget.setUserDrawingState({
            ...widget.getUserDrawingState(),
            drawings: [...widget.getUserDrawingState().drawings, line(id)],
          });
        const savedMarkets = async (id: string) => (await loadAsTealchart(id, adapter)).data.marketDrawings;
        return { a, access, adapter, b, draw, pick, release: () => release(), savedMarkets, store, widget, write };
      }

      it.each(['save', 'save as'])('leaves a newer pick alone after a %s', async (kind) => {
        const chart = await setup(`late-${kind}`);
        if (kind === 'save') chart.access._handleSaveCurrentLayout();
        else chart.access._handleSaveAsLayout('Copy');
        await vi.waitFor(() => expect(chart.write).toHaveBeenCalled());
        await chart.pick(chart.b);
        chart.draw('b-edit');
        chart.release();
        await settle();

        expect(chart.store.currentLayout.get()).toEqual({ layoutId: chart.b, layoutName: 'B' });
        expect(chart.store.isDirty.get()).toBe(true);
        expect(chart.store.saveStatus.get()).toBe('idle');
        chart.access._handleSaveCurrentLayout();
        await vi.waitFor(() => expect(chart.store.isDirty.get()).toBe(false));
        expect(Object.values((await chart.savedMarkets(chart.a))!).flat()).toMatchObject([{ id: 'a-other' }]);
        expect(Object.values((await chart.savedMarkets(chart.b))!).flat()).toMatchObject([{ id: 'b-other' }]);
        chart.widget.remove();
      });

      it('keeps an edit made while saving unsaved', async () => {
        const chart = await setup('late-edit');
        chart.access._handleSaveCurrentLayout();
        await vi.waitFor(() => expect(chart.write).toHaveBeenCalled());
        chart.draw('during-save');
        chart.release();
        await vi.waitFor(() => expect(chart.store.saveStatus.get()).toBe('success'));
        expect(chart.store.isDirty.get()).toBe(true);
        chart.widget.remove();
      });

      it('does not bring back a layout deleted meanwhile', async () => {
        const chart = await setup('late-delete');
        chart.access._handleSaveCurrentLayout();
        await vi.waitFor(() => expect(chart.write).toHaveBeenCalled());
        chart.access._handleDeleteLayout(chart.a);
        await vi.waitFor(() => expect(chart.store.currentLayout.get().layoutId).toBeNull());
        chart.release();
        await vi.waitFor(() => expect(chart.store.saveStatus.get()).toBe('idle'));
        expect(chart.store.currentLayout.get().layoutId).toBeNull();
        expect((await chart.adapter.getAllCharts()).map(({ id }) => id)).toEqual([chart.b]);
        chart.widget.remove();
      });
    });

    describe('a pick made before the autosave', () => {
      const line = (id: string): UserDrawing => ({ ...bybitLine, id });

      /** A chart on layout B, beside a saved layout A, whose autosave is `delay` seconds away. */
      async function setup(chartKey: string, delay = 60) {
        const adapter = new StorageSaveLoadAdapter(localStorage, { namespace: chartKey });
        const datafeed = createMockDatafeed();
        const widget = createWidget(datafeed, {
          chartKey,
          symbol: bybitSymbol,
          save_load_adapter: adapter,
          auto_save_delay: delay,
        });
        const access = widget as unknown as LayoutAccess & { _handleLoadLayoutById(id: string): void };
        completeInit(datafeed);
        const layout = (id: string) => ({
          ...access._getCurrentSettings(),
          userDrawingState: createUserDrawingState({ drawings: [line(id)] }),
        });
        const a = await saveTealchartLayout(layout('a'), 'A', adapter);
        const b = await saveTealchartLayout(layout('b'), 'B', adapter);
        const store = getChartStore(chartKey);
        const click = (id: string) => access._handleLoadLayoutById(id);
        const pick = async (id: string) => {
          click(id);
          await vi.waitFor(() => expect(store.currentLayout.get().layoutId).toBe(id));
        };
        await pick(b);
        const draw = (id: string) =>
          widget.setUserDrawingState({
            ...widget.getUserDrawingState(),
            drawings: [...widget.getUserDrawingState().drawings, line(id)],
          });
        const drawn = () => widget.getUserDrawingState().drawings.map(({ id }) => id);
        const saved = async (id: string) =>
          (await loadAsTealchart(id, adapter)).data.userDrawingState?.drawings.map(({ id }) => id);
        return { a, adapter, b, click, draw, drawn, pick, saved, store, widget };
      }

      afterEach(() => vi.restoreAllMocks());

      it('saves the edit to the layout being left', async () => {
        const chart = await setup('pick-saves');
        chart.draw('edit');
        await chart.pick(chart.a);

        expect(chart.drawn()).toEqual(['a']);
        expect(chart.store.isDirty.get()).toBe(false);
        expect(await chart.saved(chart.b)).toEqual(['b', 'edit']);
        expect(await chart.saved(chart.a)).toEqual(['a']);
        await chart.pick(chart.b);
        expect(chart.drawn()).toEqual(['b', 'edit']);
        chart.widget.remove();
      });

      it('keeps the edit when the layout on the chart is picked again', async () => {
        const chart = await setup('pick-same');
        const getChartContent = vi.spyOn(chart.adapter, 'getChartContent');
        chart.draw('edit');
        chart.click(chart.b);
        await vi.waitFor(() => expect(getChartContent).toHaveBeenCalled());
        await vi.waitFor(() => expect(chart.store.isDirty.get()).toBe(false));

        expect(chart.drawn()).toEqual(['b', 'edit']);
        expect(await chart.saved(chart.b)).toEqual(['b', 'edit']);
        chart.widget.remove();
      });

      it('saves an edit made while the pick is loading', async () => {
        const chart = await setup('pick-late-edit');
        const { getAllCharts } = chart.adapter;
        vi.spyOn(chart.adapter, 'getAllCharts').mockImplementationOnce(async () => {
          chart.draw('late');
          return getAllCharts.call(chart.adapter);
        });
        await chart.pick(chart.a);

        expect(chart.drawn()).toEqual(['a']);
        expect(await chart.saved(chart.b)).toEqual(['b', 'late']);
        chart.widget.remove();
      });

      it.each([
        { autosave: 'on', delay: 60 },
        { autosave: 'off', delay: 0 },
      ])(
        'keeps an edit saved by hand while the same layout is loading (autosave $autosave)',
        async ({ autosave, delay }) => {
          const chart = await setup(`pick-same-saved-${autosave}`, delay);
          const { getChartContent } = chart.adapter;
          let release = () => undefined as void;
          const gate = new Promise<void>((resolve) => (release = resolve));
          const read = vi.spyOn(chart.adapter, 'getChartContent').mockImplementationOnce(async (id) => {
            const content = await getChartContent.call(chart.adapter, id);
            await gate;
            return content;
          });
          chart.click(chart.b);
          await vi.waitFor(() => expect(read).toHaveBeenCalled());
          chart.draw('saved');
          (chart.widget as unknown as { _handleSaveCurrentLayout(): void })._handleSaveCurrentLayout();
          await vi.waitFor(() => expect(chart.store.isDirty.get()).toBe(false));
          release();
          await vi.waitFor(() => expect(chart.widget).toMatchObject({ _layoutSelectionPending: false }));

          expect(chart.drawn()).toEqual(['b', 'saved']);
          expect(await chart.saved(chart.b)).toEqual(['b', 'saved']);
          chart.widget.remove();
        },
      );

      it('opens a layout with the save that was still on its way to it', async () => {
        const chart = await setup('pick-waits-for-save', 0);
        const held = holdWrite(chart.adapter);
        chart.draw('edit');
        (chart.widget as unknown as { _handleSaveCurrentLayout(): void })._handleSaveCurrentLayout();
        await vi.waitFor(() => expect(held.write).toHaveBeenCalled());
        await chart.pick(chart.a);
        chart.click(chart.b);
        await settle(20);
        expect(chart.store.currentLayout.get().layoutId).toBe(chart.a);
        held.finish();
        await vi.waitFor(() => expect(chart.store.currentLayout.get().layoutId).toBe(chart.b));

        expect(chart.drawn()).toEqual(['b', 'edit']);
        chart.widget.remove();
      });

      it('keeps an edit saved by hand while the pick waits for an earlier save', async () => {
        const chart = await setup('pick-same-saved-twice', 0);
        const save = () =>
          (chart.widget as unknown as { _handleSaveCurrentLayout(): void })._handleSaveCurrentLayout();
        const first = holdWrite(chart.adapter);
        chart.draw('first');
        save();
        await vi.waitFor(() => expect(first.write).toHaveBeenCalledTimes(1));
        chart.click(chart.b);
        await settle();
        chart.draw('second');
        save();
        const second = holdWrite(chart.adapter);
        await settle();
        first.finish();
        await settle();
        second.finish();
        await vi.waitFor(() => expect(chart.widget).toMatchObject({ _layoutSelectionPending: false }));

        expect(chart.drawn()).toEqual(['b', 'first', 'second']);
        expect(await chart.saved(chart.b)).toEqual(['b', 'first', 'second']);
        chart.widget.remove();
      });

      it('writes after a save that is still running', async () => {
        const chart = await setup('pick-running-save', 0.001);
        const { updateChart } = chart.adapter;
        let release = () => undefined as void;
        const gate = new Promise<void>((resolve) => (release = resolve));
        const write = vi.spyOn(chart.adapter, 'updateChart').mockImplementationOnce(async (...args) => {
          await gate;
          return updateChart.apply(chart.adapter, args);
        });
        chart.draw('first');
        await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(1));
        chart.draw('second');
        chart.click(chart.a);
        await new Promise((resolve) => setTimeout(resolve, 5));
        expect(write).toHaveBeenCalledTimes(1);
        release();
        await vi.waitFor(() => expect(chart.store.currentLayout.get().layoutId).toBe(chart.a));

        expect(await chart.saved(chart.b)).toEqual(['b', 'first', 'second']);
        chart.widget.remove();
      });

      it.each([true, false])('asks before it drops an edit it could not save (answer: %s)', async (answer) => {
        const chart = await setup(`pick-save-fails-${answer}`);
        vi.spyOn(chart.adapter, 'updateChart').mockRejectedValue(new Error('offline'));
        const confirm = vi.spyOn(window, 'confirm').mockReturnValue(answer);
        chart.draw('edit');
        chart.click(chart.a);
        await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
        await new Promise((resolve) => setTimeout(resolve, 5));

        expect(chart.store.currentLayout.get().layoutId).toBe(answer ? chart.a : chart.b);
        expect(chart.drawn()).toEqual(answer ? ['a'] : ['b', 'edit']);
        expect(chart.store.isDirty.get()).toBe(!answer);
        expect(chart.store.saveStatus.get()).toBe(answer ? 'idle' : 'error');
        expect(confirm).toHaveBeenCalledTimes(1);
        chart.widget.remove();
      });

      it.each(['write', 'read'])('gives up on a %s that never answers', async (hung) => {
        const chart = await setup(`pick-hung-${hung}`);
        const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
        const never = () => new Promise<never>(() => undefined);
        if (hung === 'write') vi.spyOn(chart.adapter, 'updateChart').mockImplementationOnce(never);
        else vi.spyOn(chart.adapter, 'getAllCharts').mockImplementationOnce(never);
        chart.draw('edit');
        vi.useFakeTimers({ shouldAdvanceTime: true });
        try {
          chart.click(chart.a);
          await vi.advanceTimersByTimeAsync(5_000);
          expect(confirm).not.toHaveBeenCalled();
          await vi.advanceTimersByTimeAsync(6_000);
        } finally {
          vi.useRealTimers();
        }
        expect(confirm).toHaveBeenCalledTimes(hung === 'write' ? 1 : 0);
        expect(chart.store.currentLayout.get().layoutId).toBe(hung === 'write' ? chart.a : chart.b);
        expect(chart.drawn()).toEqual(hung === 'write' ? ['a'] : ['b', 'edit']);

        expect(chart.widget).toMatchObject({ _layoutSelectionPending: false });

        // Later edits are saved, and later picks load, without waiting for it.
        const other = hung === 'write' ? chart.b : chart.a;
        const left = hung === 'write' ? chart.a : chart.b;
        chart.draw('next');
        await chart.pick(other);
        expect(await chart.saved(left)).toContain('next');
        chart.widget.remove();
      });

      it('puts no error on the chart that replaces a removed one', async () => {
        const chart = await setup('pick-removed');
        vi.spyOn(chart.adapter, 'updateChart').mockImplementationOnce(() => new Promise<never>(() => undefined));
        const confirm = vi.spyOn(window, 'confirm');
        chart.draw('edit');
        vi.useFakeTimers({ shouldAdvanceTime: true });
        try {
          chart.click(chart.a);
          chart.widget.remove();
          chart.store.saveStatus.set('idle');
          await vi.advanceTimersByTimeAsync(11_000);
        } finally {
          vi.useRealTimers();
        }
        expect(chart.store.saveStatus.get()).toBe('idle');
        expect(confirm).not.toHaveBeenCalled();
      });

      it.each([
        { autosave: 'on', delay: 60, answer: 6_000 },
        { autosave: 'off', delay: 0, answer: 15_000 },
      ])('loads from a slow store that holds many layouts (autosave $autosave)', async ({ autosave, delay, answer }) => {
        const chart = await setup(`pick-slow-${autosave}`, delay);
        const { getAllCharts, getChartContent } = chart.adapter;
        for (let index = 0; index < 5; index += 1) {
          await chart.adapter.saveChart({ content: '{}', name: `Other ${index}`, resolution: '60', symbol: 'BTCUSDT' });
        }
        const slowly = async <T>(reply: () => Promise<T>) => {
          await new Promise((resolve) => setTimeout(resolve, answer));
          return reply();
        };
        vi.useFakeTimers({ shouldAdvanceTime: true });
        try {
          vi.spyOn(chart.adapter, 'getAllCharts').mockImplementation(() =>
            slowly(() => getAllCharts.call(chart.adapter)),
          );
          const read = vi
            .spyOn(chart.adapter, 'getChartContent')
            .mockImplementation((id) => slowly(() => getChartContent.call(chart.adapter, id)));
          chart.click(chart.a);
          await vi.advanceTimersByTimeAsync(2 * answer + 500);
          expect(read).toHaveBeenCalledTimes(1);
        } finally {
          vi.useRealTimers();
        }
        expect(chart.store.currentLayout.get()).toEqual({ layoutId: chart.a, layoutName: 'A' });
        chart.widget.remove();
      });

      it.each([true, false])('asks when the host changes the drawings on every read (answer: %s)', async (answer) => {
        const chart = await setup(`pick-busy-host-${answer}`);
        const confirm = vi.spyOn(window, 'confirm').mockReturnValue(answer);
        const { getAllCharts } = chart.adapter;
        let reads = 0;
        vi.spyOn(chart.adapter, 'getAllCharts').mockImplementation(async () => {
          chart.draw(`host-${(reads += 1)}`);
          return getAllCharts.call(chart.adapter);
        });
        chart.draw('edit');
        chart.click(chart.a);
        await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
        await vi.waitFor(() => expect(chart.widget).toMatchObject({ _layoutSelectionPending: false }));
        expect(reads).toBe(3);
        expect(chart.store.currentLayout.get().layoutId).toBe(answer ? chart.a : chart.b);
        expect(chart.drawn()).toEqual(answer ? ['a'] : ['b', 'edit', 'host-1', 'host-2', 'host-3']);
        expect(chart.store.isDirty.get()).toBe(!answer);
        expect(await chart.saved(chart.b)).toEqual(['b', 'edit', 'host-1', 'host-2']);
        chart.widget.remove();
      });

      /** Holds the next write to a layout back until it is told how to end. */
      function holdWrite(adapter: StorageSaveLoadAdapter) {
        const { updateChart } = adapter;
        let finish = (_error?: Error) => undefined as void;
        const gate = new Promise<void>((resolve, reject) => {
          finish = (error) => (error ? reject(error) : resolve());
        });
        const write = vi.spyOn(adapter, 'updateChart').mockImplementationOnce(async (...args) => {
          await gate;
          return updateChart.apply(adapter, args);
        });
        return { write, finish: (error?: Error) => finish(error) };
      }

      /** Leaves layout B for A while B's save has had no answer. */
      async function leaveUnanswered(chart: Awaited<ReturnType<typeof setup>>) {
        vi.spyOn(window, 'confirm').mockReturnValue(true);
        const held = holdWrite(chart.adapter);
        chart.draw('edit');
        vi.useFakeTimers({ shouldAdvanceTime: true });
        try {
          chart.click(chart.a);
          await vi.waitFor(() => expect(held.write).toHaveBeenCalled());
          await vi.advanceTimersByTimeAsync(11_000);
          await vi.waitFor(() => expect(chart.store.currentLayout.get().layoutId).toBe(chart.a));
        } finally {
          vi.useRealTimers();
        }
        return held;
      }

      it('shows no error on the picked layout when the save it left fails late', async () => {
        const chart = await setup('pick-late-failure');
        const held = await leaveUnanswered(chart);
        held.finish(new Error('offline'));
        await new Promise((resolve) => setTimeout(resolve, 5));
        expect(chart.store.saveStatus.get()).toBe('idle');
        chart.widget.remove();
      });

      it('never lets an unanswered write replace a newer one', async () => {
        const chart = await setup('pick-write-order');
        const held = await leaveUnanswered(chart);
        await chart.pick(chart.b);
        chart.draw('newer');
        (chart.widget as unknown as { _handleSaveCurrentLayout(): void })._handleSaveCurrentLayout();
        await new Promise((resolve) => setTimeout(resolve, 5));
        held.finish();
        await vi.waitFor(() => expect(chart.store.saveStatus.get()).toBe('success'));
        await new Promise((resolve) => setTimeout(resolve, 5));
        expect(await chart.saved(chart.b)).toEqual(['b', 'newer']);
        chart.widget.remove();
      });

      it('autosaves only once an older write to that layout has ended', async () => {
        const chart = await setup('autosave-write-order', 0.001);
        const held = holdWrite(chart.adapter);
        chart.draw('first');
        await vi.waitFor(() => expect(held.write).toHaveBeenCalledTimes(1));
        chart.draw('second');
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(held.write).toHaveBeenCalledTimes(1);
        held.finish();
        await vi.waitFor(() => expect(chart.store.isDirty.get()).toBe(false));
        expect(await chart.saved(chart.b)).toEqual(['b', 'first', 'second']);
        expect(held.write).toHaveBeenCalledTimes(2);
        chart.widget.remove();
      });

      it.each(['lands', 'fails'])('leaves the chart that replaces a removed one alone when its save %s', async (end) => {
        const chart = await setup(`removed-save-${end}`);
        const held = holdWrite(chart.adapter);
        chart.draw('edit');
        chart.click(chart.a);
        await vi.waitFor(() => expect(held.write).toHaveBeenCalled());
        chart.widget.remove();
        expect(chart.store.saveStatus.get()).toBe('idle');

        // The replacement keeps the store: it holds another layout, with an edit of its own.
        const next = createWidget(createMockDatafeed(), { chartKey: `removed-save-${end}`, symbol: bybitSymbol });
        chart.store.currentLayout.set({ layoutId: chart.a, layoutName: 'A' });
        chart.store.isDirty.set(true);
        held.finish(end === 'fails' ? new Error('offline') : undefined);
        await new Promise((resolve) => setTimeout(resolve, 5));
        expect(chart.store.currentLayout.get()).toEqual({ layoutId: chart.a, layoutName: 'A' });
        expect(chart.store.isDirty.get()).toBe(true);
        expect(chart.store.saveStatus.get()).toBe('idle');
        next.remove();
      });

      it.each([false, true])('keeps a first layout created as the chart went away (replaced: %s)', async (replaced) => {
        const chartKey = `first-layout-removed-${replaced}`;
        const adapter = new StorageSaveLoadAdapter(localStorage, { namespace: chartKey });
        const datafeed = createMockDatafeed();
        const options = { chartKey, symbol: bybitSymbol, save_load_adapter: adapter, auto_save_delay: 0.001 };
        const widget = createWidget(datafeed, options);
        completeInit(datafeed);
        const { saveChart } = adapter;
        let release = () => undefined as void;
        const gate = new Promise<void>((resolve) => (release = resolve));
        const create = vi.spyOn(adapter, 'saveChart').mockImplementationOnce(async (...args) => {
          await gate;
          return saveChart.apply(adapter, args);
        });
        widget.setUserDrawingState(createUserDrawingState({ drawings: [line('edit')] }));
        await vi.waitFor(() => expect(create).toHaveBeenCalled());
        widget.remove();
        const next = replaced ? createWidget(createMockDatafeed(), options) : null;
        release();
        await vi.waitFor(async () => expect(await adapter.getAllCharts()).toHaveLength(1));
        await new Promise((resolve) => setTimeout(resolve, 5));
        const [saved] = await adapter.getAllCharts();
        expect(getChartStore(chartKey).currentLayout.get().layoutId).toBe(replaced ? null : saved!.id);
        next?.remove();
      });

      /** Holds the next new layout back until it is told how to end. */
      function holdCreate(adapter: StorageSaveLoadAdapter) {
        const { saveChart } = adapter;
        let finish = (_error?: Error) => undefined as void;
        const gate = new Promise<void>((resolve, reject) => {
          finish = (error) => (error ? reject(error) : resolve());
        });
        const create = vi.spyOn(adapter, 'saveChart').mockImplementationOnce(async (...args) => {
          await gate;
          return saveChart.apply(adapter, args);
        });
        return { create, finish: (error?: Error) => finish(error) };
      }
      const settle = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));
      const saveAs = (chart: Pick<Awaited<ReturnType<typeof setup>>, 'widget'>, name = 'Copy') =>
        (chart.widget as unknown as { _handleSaveAsLayout(name: string): void })._handleSaveAsLayout(name);

      it('autosaves the layout on the chart when a save as never answers', async () => {
        const chart = await setup('autosave-beside-save-as', 0.001);
        vi.useFakeTimers({ shouldAdvanceTime: true });
        try {
          const { create } = holdCreate(chart.adapter);
          saveAs(chart);
          await vi.waitFor(() => expect(create).toHaveBeenCalled());
          chart.draw('edit');
          await vi.advanceTimersByTimeAsync(100);
          expect(await chart.saved(chart.b)).toEqual(['b']);
          await vi.advanceTimersByTimeAsync(11_000);
          await vi.waitFor(async () => expect(await chart.saved(chart.b)).toEqual(['b', 'edit']));
        } finally {
          vi.useRealTimers();
        }
        chart.widget.remove();
      });

      it.each([undefined, new Error('offline')])(
        'autosaves past a save that gets no answer in time (%s)',
        async (error) => {
          const chart = await setup(`autosave-past-hung-${error}`, 0.05);
          const held = holdWrite(chart.adapter);
          vi.useFakeTimers({ shouldAdvanceTime: true });
          try {
            chart.draw('first');
            await vi.waitFor(() => expect(held.write).toHaveBeenCalledTimes(1));
            chart.draw('second');
            await vi.advanceTimersByTimeAsync(9_000);
            expect(held.write).toHaveBeenCalledTimes(1);
            await vi.advanceTimersByTimeAsync(2_000);
            expect(await chart.saved(chart.b)).toEqual(['b', 'first', 'second']);
            // The old save lands on top, or fails: the newer one is written again, and is what the chart reports.
            held.finish(error);
            await vi.advanceTimersByTimeAsync(2_000);
          } finally {
            vi.useRealTimers();
          }
          expect(held.write).toHaveBeenCalledTimes(3);
          expect(await chart.saved(chart.b)).toEqual(['b', 'first', 'second']);
          expect(chart.store.isDirty.get()).toBe(false);
          expect(chart.store.saveStatus.get()).toBe('idle');
          chart.widget.remove();
        },
      );

      it('leaves a layout whose save had no answer in time without waiting for it again', async () => {
        const chart = await setup('pick-again-past-hung');
        const held = holdWrite(chart.adapter);
        const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
        chart.draw('edit');
        vi.useFakeTimers({ shouldAdvanceTime: true });
        try {
          chart.click(chart.a);
          await vi.advanceTimersByTimeAsync(11_000);
          expect(confirm).toHaveBeenCalledTimes(1);
          expect(chart.store.currentLayout.get().layoutId).toBe(chart.b);
          chart.click(chart.a);
          await vi.advanceTimersByTimeAsync(1_000);
        } finally {
          vi.useRealTimers();
        }
        expect(chart.store.currentLayout.get().layoutId).toBe(chart.a);
        expect(confirm).toHaveBeenCalledTimes(1);
        expect(await chart.saved(chart.b)).toEqual(['b', 'edit']);
        held.finish();
        await settle();
        expect(await chart.saved(chart.b)).toEqual(['b', 'edit']);
        chart.widget.remove();
      });

      it('shows an edit as unsaved again when it could not be stored over a late save', async () => {
        const chart = await setup('repeat-fails', 0.05);
        const held = holdWrite(chart.adapter);
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        vi.useFakeTimers({ shouldAdvanceTime: true });
        try {
          chart.draw('first');
          await vi.waitFor(() => expect(held.write).toHaveBeenCalledTimes(1));
          chart.draw('second');
          await vi.advanceTimersByTimeAsync(12_000);
          expect(chart.store.isDirty.get()).toBe(false);
          held.write.mockRejectedValueOnce(new Error('offline'));
          held.finish();
          await vi.advanceTimersByTimeAsync(100);
          expect(await chart.saved(chart.b)).toEqual(['b', 'first']);
          expect(chart.store.saveStatus.get()).toBe('error');
          expect(chart.store.isDirty.get()).toBe(true);
          chart.click(chart.a);
          await vi.advanceTimersByTimeAsync(100);
        } finally {
          vi.useRealTimers();
        }
        expect(chart.store.currentLayout.get().layoutId).toBe(chart.a);
        expect(await chart.saved(chart.b)).toEqual(['b', 'first', 'second']);
        chart.widget.remove();
      });

      it.each(['fails', 'hangs'])('keeps a save unsaved when the repeat already queued behind it %s', async (end) => {
        const chart = await setup(`queued-repeat-${end}`, 0.05);
        const late = holdWrite(chart.adapter);
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        vi.useFakeTimers({ shouldAdvanceTime: true });
        try {
          chart.draw('first');
          await vi.waitFor(() => expect(late.write).toHaveBeenCalledTimes(1));
          let answerNewer = (_id: string) => undefined as void;
          late.write.mockImplementationOnce(() => new Promise((resolve) => (answerNewer = resolve)));
          chart.draw('second');
          await vi.advanceTimersByTimeAsync(11_000);
          expect(late.write).toHaveBeenCalledTimes(2);
          if (end === 'fails') late.write.mockRejectedValueOnce(new Error('offline'));
          else late.write.mockImplementationOnce(() => new Promise<never>(() => undefined));
          late.finish();
          await vi.advanceTimersByTimeAsync(100);
          answerNewer(chart.b);
          await vi.advanceTimersByTimeAsync(100);
        } finally {
          vi.useRealTimers();
        }
        expect(late.write).toHaveBeenCalledTimes(3);
        expect(chart.store.isDirty.get()).toBe(true);
        expect(chart.store.saveStatus.get()).toBe(end === 'fails' ? 'error' : 'saving');
        chart.widget.remove();
      });

      it.each(['fails', 'hangs'])(
        'keeps a save unsaved when it is answered together with a late one and its repeat %s',
        async (end) => {
          const chart = await setup(`answered-together-${end}`, 0.05);
          vi.spyOn(console, 'warn').mockImplementation(() => undefined);
          const answers: ((id: string) => void)[] = [];
          const hold = () => new Promise<string>((resolve) => answers.push(resolve));
          const write = vi
            .spyOn(chart.adapter, 'updateChart')
            .mockImplementationOnce(hold)
            .mockImplementationOnce(hold);
          if (end === 'fails') write.mockRejectedValueOnce(new Error('offline'));
          else write.mockImplementationOnce(hold);
          vi.useFakeTimers({ shouldAdvanceTime: true });
          try {
            chart.draw('first');
            await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(1));
            chart.draw('second');
            await vi.advanceTimersByTimeAsync(11_000);
            expect(write).toHaveBeenCalledTimes(2);
            answers[1]!(chart.b);
            answers[0]!(chart.b);
            await vi.advanceTimersByTimeAsync(100);
          } finally {
            vi.useRealTimers();
          }
          expect(write).toHaveBeenCalledTimes(3);
          expect(chart.store.isDirty.get()).toBe(true);
          expect(chart.store.saveStatus.get()).toBe(end === 'fails' ? 'error' : 'saving');
          chart.widget.remove();
        },
      );

      it('keeps showing a repeat that starts right after a save has succeeded', async () => {
        const chart = await setup('repeat-after-success', 0);
        const save = () =>
          (chart.widget as unknown as { _handleSaveCurrentLayout(): void })._handleSaveCurrentLayout();
        const held = holdWrite(chart.adapter);
        vi.useFakeTimers({ shouldAdvanceTime: true });
        try {
          chart.draw('first');
          save();
          await vi.advanceTimersByTimeAsync(11_000);
          chart.draw('second');
          save();
          await vi.waitFor(() => expect(chart.store.saveStatus.get()).toBe('success'));
          held.write.mockImplementationOnce(() => new Promise<never>(() => undefined));
          held.finish();
          await vi.advanceTimersByTimeAsync(3_000);
        } finally {
          vi.useRealTimers();
        }
        expect(held.write).toHaveBeenCalledTimes(3);
        expect(chart.store.saveStatus.get()).toBe('saving');
        expect(chart.store.isDirty.get()).toBe(true);
        chart.widget.remove();
      });

      it('reports a slow save that a rename went past as saved, under the new name', async () => {
        const chart = await setup('rename-past-slow-save', 0.05);
        const held = holdWrite(chart.adapter);
        vi.useFakeTimers({ shouldAdvanceTime: true });
        try {
          chart.draw('edit');
          await vi.waitFor(() => expect(held.write).toHaveBeenCalledTimes(1));
          (chart.widget as unknown as { _handleRenameLayout(id: string, name: string): void })._handleRenameLayout(
            chart.b,
            'Renamed',
          );
          await vi.advanceTimersByTimeAsync(11_000);
          expect(chart.store.saveStatus.get()).toBe('idle');
          held.finish();
          await vi.advanceTimersByTimeAsync(2_000);
        } finally {
          vi.useRealTimers();
        }
        expect(chart.store.saveStatus.get()).toBe('idle');
        expect(chart.store.isDirty.get()).toBe(false);
        expect(chart.store.currentLayout.get().layoutName).toBe('Renamed');
        expect((await chart.adapter.getAllCharts()).find(({ id }) => id === chart.b)?.name).toBe('Renamed');
        expect(await chart.saved(chart.b)).toEqual(['b', 'edit']);
        chart.widget.remove();
      });

      it('knows the edits of a manual save are stored when a newer one went past an older', async () => {
        const chart = await setup('manual-saves-past-hung', 0);
        const save = () =>
          (chart.widget as unknown as { _handleSaveCurrentLayout(): void })._handleSaveCurrentLayout();
        const held = holdWrite(chart.adapter);
        vi.useFakeTimers({ shouldAdvanceTime: true });
        try {
          chart.draw('first');
          save();
          chart.draw('second');
          save();
          await vi.advanceTimersByTimeAsync(12_000);
        } finally {
          vi.useRealTimers();
        }
        expect(held.write).toHaveBeenCalledTimes(2);
        expect(chart.store.isDirty.get()).toBe(false);
        expect(chart.store.saveStatus.get()).toBe('idle');
        expect(await chart.saved(chart.b)).toEqual(['b', 'first', 'second']);
        chart.widget.remove();
      });

      it('writes an edit made during a save as to the new layout alone', async () => {
        const chart = await setup('edit-during-save-as', 0.001);
        const held = holdCreate(chart.adapter);
        saveAs(chart);
        await vi.waitFor(() => expect(held.create).toHaveBeenCalled());
        chart.draw('edit');
        await settle();
        held.finish();
        await vi.waitFor(() => expect(chart.store.currentLayout.get().layoutName).toBe('Copy'));
        await vi.waitFor(() => expect(chart.store.isDirty.get()).toBe(false));
        expect(await chart.saved(String(chart.store.currentLayout.get().layoutId))).toEqual(['b', 'edit']);
        expect(await chart.saved(chart.b)).toEqual(['b']);
        chart.widget.remove();
      });

      it.each(['save as first', 'save first', 'save fails last'])(
        'stays on the new layout after a save made during a save as (%s)',
        async (order) => {
          const chart = await setup(`save-during-save-as-${order}`, 0.001);
          const created = holdCreate(chart.adapter);
          const updated = holdWrite(chart.adapter);
          saveAs(chart);
          await vi.waitFor(() => expect(created.create).toHaveBeenCalled());
          chart.draw('edit');
          (chart.widget as unknown as { _handleSaveCurrentLayout(): void })._handleSaveCurrentLayout();
          await vi.waitFor(() => expect(updated.write).toHaveBeenCalled());
          if (order === 'save first') updated.finish();
          await settle();
          created.finish();
          await vi.waitFor(() => expect(chart.store.currentLayout.get().layoutName).toBe('Copy'));
          if (order !== 'save first') updated.finish(order === 'save fails last' ? new Error('offline') : undefined);
          await settle(50);
          const { layoutId, layoutName } = chart.store.currentLayout.get();
          expect(layoutName).toBe('Copy');
          expect(await chart.saved(String(layoutId))).toEqual(['b', 'edit']);
          expect(chart.store.isDirty.get()).toBe(false);
          expect(chart.store.saveStatus.get()).not.toBe('error');
          chart.widget.remove();
        },
      );

      it('creates no second layout while a save as makes the first one', async () => {
        const chart = await setup('first-layout-save-as', 0.001);
        chart.store.currentLayout.set({ layoutId: null, layoutName: null });
        const held = holdCreate(chart.adapter);
        saveAs(chart);
        await vi.waitFor(() => expect(held.create).toHaveBeenCalled());
        chart.draw('edit');
        await settle();
        held.finish();
        await vi.waitFor(() => expect(chart.store.isDirty.get()).toBe(false));
        expect(held.create).toHaveBeenCalledTimes(1);
        expect(chart.store.currentLayout.get().layoutName).toBe('Copy');
        expect(await chart.saved(String(chart.store.currentLayout.get().layoutId))).toEqual(['b', 'edit']);
        chart.widget.remove();
      });

      it('makes the first layout after the code that saves it failed to load', async () => {
        const chart = await setup('first-layout-import-fails', 0.001);
        chart.store.currentLayout.set({ layoutId: null, layoutName: null });
        vi.doMock('./transformer', () => {
          throw new Error('offline');
        });
        try {
          chart.draw('edit');
          await vi.waitFor(() => expect(chart.store.saveStatus.get()).toBe('error'));
        } finally {
          vi.doUnmock('./transformer');
        }
        chart.draw('next');
        await vi.waitFor(() => expect(chart.store.currentLayout.get().layoutName).toBe('Default'));
        expect(await chart.saved(String(chart.store.currentLayout.get().layoutId))).toEqual(['b', 'edit', 'next']);
        chart.widget.remove();
      });

      it.each(['lands', 'fails'])('calls edits saved after a removal only once the save %s', async (end) => {
        const chart = await setup(`removed-dirty-${end}`);
        const held = holdWrite(chart.adapter);
        chart.draw('edit');
        chart.click(chart.a);
        await vi.waitFor(() => expect(held.write).toHaveBeenCalled());
        chart.widget.remove();
        expect(chart.store.isDirty.get()).toBe(true);
        held.finish(end === 'fails' ? new Error('offline') : undefined);
        await settle();
        expect(chart.store.isDirty.get()).toBe(end === 'fails');
      });

      it.each(['lands', 'never answers'])('opens after the save of the chart it replaces (%s)', async (end) => {
        const chartKey = `replaced-mid-save-${end}`;
        const chart = await setup(chartKey, 0.001);
        const held = holdWrite(chart.adapter);
        vi.useFakeTimers({ shouldAdvanceTime: true });
        try {
          chart.draw('edit');
          await vi.waitFor(() => expect(held.write).toHaveBeenCalled());
          chart.widget.remove();

          const datafeed = createMockDatafeed();
          const options = { chartKey, symbol: bybitSymbol, save_load_adapter: chart.adapter, auto_save_delay: 0.001 };
          const next = createWidget(datafeed, options);
          completeInit(datafeed);
          await vi.advanceTimersByTimeAsync(5_000);
          expect(next).toMatchObject({ _initialLayoutLoaded: false });
          if (end === 'lands') held.finish();
          else await vi.advanceTimersByTimeAsync(6_000);
          await vi.waitFor(() => expect(next).toMatchObject({ _initialLayoutLoaded: true }));
          const drawn = next.getUserDrawingState().drawings.map(({ id }) => id);
          expect(drawn).toEqual(end === 'lands' ? ['b', 'edit'] : ['b']);
          expect(chart.store.currentLayout.get().layoutId).toBe(chart.b);
          expect(chart.store.isDirty.get()).toBe(false);
          // A save that lands after that leaves the new chart as it is.
          held.finish();
          await vi.advanceTimersByTimeAsync(50);
          expect(held.write).toHaveBeenCalledTimes(1);
          expect(next.getUserDrawingState().drawings.map(({ id }) => id)).toEqual(drawn);
          expect(chart.store.isDirty.get()).toBe(false);
          expect(await chart.saved(chart.b)).toEqual(['b', 'edit']);
          next.remove();
        } finally {
          vi.useRealTimers();
        }
      });

      it.each(['lands', 'fails', 'never answers'])('opens the startup layout only without a save as (%s)', async (end) => {
        const chartKey = `start-during-save-as-${end}`;
        const chart = await setup(chartKey, 0);
        chart.widget.remove();
        vi.useFakeTimers({ shouldAdvanceTime: true });
        try {
          const datafeed = createMockDatafeed();
          const next = createWidget(datafeed, { chartKey, symbol: bybitSymbol, save_load_adapter: chart.adapter });
          next.setUserDrawingState(createUserDrawingState({ drawings: [line('new')] }));
          const held = holdCreate(chart.adapter);
          completeInit(datafeed);
          saveAs({ widget: next });
          await vi.waitFor(() => expect(held.create).toHaveBeenCalled());
          await vi.advanceTimersByTimeAsync(100);
          expect(next).toMatchObject({ _initialLayoutLoaded: false });
          if (end === 'never answers') await vi.advanceTimersByTimeAsync(10_500);
          else held.finish(end === 'fails' ? new Error('offline') : undefined);
          await vi.waitFor(() => expect(next).toMatchObject({ _initialLayoutLoaded: true }));

          expect(chart.store.currentLayout.get().layoutName).toBe(end === 'lands' ? 'Copy' : 'B');
          const drawn = next.getUserDrawingState().drawings.map(({ id }) => id);
          expect(drawn.includes('b')).toBe(end !== 'lands');
          next.remove();
        } finally {
          vi.useRealTimers();
        }
      });

      it('autosaves into a late save as although the first layout never answers', async () => {
        const chart = await setup('late-save-as-first-layout', 0.001);
        chart.store.currentLayout.set({ layoutId: null, layoutName: null });
        vi.useFakeTimers({ shouldAdvanceTime: true });
        try {
          const held = holdCreate(chart.adapter);
          saveAs(chart);
          await vi.waitFor(() => expect(held.create).toHaveBeenCalledTimes(1));
          held.create.mockImplementationOnce(() => new Promise(() => undefined));
          chart.draw('edit');
          await vi.advanceTimersByTimeAsync(11_000);
          await vi.waitFor(() => expect(held.create).toHaveBeenCalledTimes(2));
          held.finish();
          await vi.waitFor(() => expect(chart.store.isDirty.get()).toBe(false));
        } finally {
          vi.useRealTimers();
        }
        const { layoutId, layoutName } = chart.store.currentLayout.get();
        expect(layoutName).toBe('Copy');
        expect(await chart.saved(String(layoutId))).toEqual(['b', 'edit']);
        chart.widget.remove();
      });

      it('leaves the layout another chart picked in the shared store after a removal', async () => {
        const chart = await setup('removed-shared-store');
        const held = holdWrite(chart.adapter);
        chart.draw('edit');
        chart.click(chart.a);
        await vi.waitFor(() => expect(held.write).toHaveBeenCalled());
        chart.widget.remove();
        chart.store.currentLayout.set({ layoutId: chart.a, layoutName: 'A' });
        held.finish();
        await settle();
        expect(chart.store.currentLayout.get()).toEqual({ layoutId: chart.a, layoutName: 'A' });
      });

      it('keeps the edits of a chart that took the store over before the removal', async () => {
        const chart = await setup('replaced-before-removal');
        const held = holdWrite(chart.adapter);
        chart.draw('edit');
        chart.click(chart.a);
        await vi.waitFor(() => expect(held.write).toHaveBeenCalled());
        const next = createWidget(createMockDatafeed(), { chartKey: 'replaced-before-removal', symbol: bybitSymbol });
        chart.store.isDirty.set(true);
        chart.widget.remove();
        expect(chart.store.isDirty.get()).toBe(true);
        held.finish();
        next.remove();
      });

      it('keeps a new name when another layout is renamed before the answer', async () => {
        const chart = await setup('overlapping-renames');
        const held = holdWrite(chart.adapter);
        const access = chart.widget as unknown as {
          _handleRenameLayout(id: string, name: string): void;
          _handleSaveCurrentLayout(): void;
        };
        access._handleRenameLayout(chart.b, 'Renamed');
        await vi.waitFor(() => expect(held.write).toHaveBeenCalled());
        access._handleRenameLayout(chart.a, 'Other');
        chart.draw('edit');
        access._handleSaveCurrentLayout();
        await settle();
        held.finish();
        await vi.waitFor(async () => expect(await chart.saved(chart.b)).toEqual(['b', 'edit']));
        const names = (await chart.adapter.getAllCharts()).map(({ name }) => name).sort();
        expect(names).toEqual(['Other', 'Renamed']);
        chart.widget.remove();
      });

      it('saves a new layout after one was deleted whose save has no answer', async () => {
        const chart = await setup('autosave-after-delete', 0.001);
        const held = holdWrite(chart.adapter);
        chart.draw('edit');
        await vi.waitFor(() => expect(held.write).toHaveBeenCalled());
        (chart.widget as unknown as { _handleDeleteLayout(id: string): void })._handleDeleteLayout(chart.b);
        await vi.waitFor(() => expect(chart.store.currentLayout.get().layoutId).toBeNull());
        expect(chart.store.saveStatus.get()).toBe('idle');
        chart.draw('next');
        await vi.waitFor(() => expect(chart.store.currentLayout.get().layoutName).toBe('Default'));
        expect(await chart.saved(String(chart.store.currentLayout.get().layoutId))).toContain('next');
        chart.widget.remove();
      });

      it('autosaves a layout returned to although its old save has no answer', async () => {
        const chart = await setup('autosave-returned');
        const held = await leaveUnanswered(chart);
        await chart.pick(chart.b);
        (chart.widget as unknown as { _options: { auto_save_delay: number } })._options.auto_save_delay = 0.001;
        chart.draw('newer');
        await vi.waitFor(() => expect(chart.store.isDirty.get()).toBe(false));
        expect(await chart.saved(chart.b)).toEqual(['b', 'newer']);
        held.finish();
        await settle();
        expect(held.write).toHaveBeenCalledTimes(3);
        expect(await chart.saved(chart.b)).toEqual(['b', 'newer']);
        chart.widget.remove();
      });

      it('keeps the new name of a layout left while it is being renamed', async () => {
        const chart = await setup('pick-during-rename');
        const held = holdWrite(chart.adapter);
        chart.draw('edit');
        (chart.widget as unknown as { _handleRenameLayout(id: string, name: string): void })._handleRenameLayout(
          chart.b,
          'Renamed',
        );
        await vi.waitFor(() => expect(held.write).toHaveBeenCalled());
        chart.click(chart.a);
        await new Promise((resolve) => setTimeout(resolve, 5));
        held.finish();
        await vi.waitFor(() => expect(chart.store.currentLayout.get().layoutId).toBe(chart.a));
        const charts = await chart.adapter.getAllCharts();
        expect(charts.find(({ id }) => id === chart.b)?.name).toBe('Renamed');
        expect(await chart.saved(chart.b)).toEqual(['b', 'edit']);
        chart.widget.remove();
      });

      it.each([false, true])('does not bring back a deleted layout (edited since: %s)', async (edited) => {
        const chart = await setup(`pick-after-delete-${edited}`);
        const access = chart.widget as unknown as { _handleDeleteLayout(id: string): void };
        chart.draw('edit');
        access._handleDeleteLayout(chart.b);
        await vi.waitFor(() => expect(chart.store.currentLayout.get().layoutId).toBeNull());
        if (edited) chart.draw('new');
        await chart.pick(chart.a);

        const names = (await chart.adapter.getAllCharts()).map(({ name }) => name);
        expect(names.sort()).toEqual(edited ? ['A', 'Default'] : ['A']);
        chart.widget.remove();
      });

      it('writes nothing for a chart that does not autosave', async () => {
        const chart = await setup('pick-no-autosave', 0);
        const write = vi.spyOn(chart.adapter, 'updateChart');
        chart.draw('edit');
        await chart.pick(chart.a);

        expect(write).not.toHaveBeenCalled();
        expect(await chart.saved(chart.b)).toEqual(['b']);
        chart.widget.remove();
      });
    });

    it.each(['pick', 'cold start'])('repairs a layout an older build saved over on %s', async (how) => {
      const chartKey = `old-build-${how}`;
      const binance = 'BINANCE:BTCUSDT';
      const line = (id: string): UserDrawing => ({ ...bybitLine, id });
      const adapter = new StorageSaveLoadAdapter(localStorage, { namespace: chartKey });
      const { data: base } = fromTvFormat('{"sources":[]}');
      // A new build saved b1 on Binance, then an old one saved the same drawings on Bybit.
      const id = await saveTealchartLayout(
        {
          ...base,
          symbol: 'BTCUSDT',
          userDrawingState: createUserDrawingState({ drawings: [line('b1')] }),
          marketDrawings: { [bybitSymbol]: [line('a1')], [binance]: [line('b1')] },
        },
        'Main',
        adapter,
      );
      const store = getChartStore(chartKey);
      if (how === 'cold start') store.currentLayout.set({ layoutId: id, layoutName: 'Main' });
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { chartKey, symbol: bybitSymbol, save_load_adapter: adapter });
      completeInit(datafeed);
      const access = widget as unknown as { _handleLoadLayoutById(id: string): void; _handleSaveCurrentLayout(): void };
      const drawingIds = () => widget.getUserDrawingState().drawings.map(({ id }) => id);
      if (how === 'pick') access._handleLoadLayoutById(id);
      await vi.waitFor(() => expect(drawingIds()).toEqual(['a1']));

      access._handleSaveCurrentLayout();
      await vi.waitFor(() => expect(store.saveStatus.get()).toBe('success'));
      const { data: saved } = await loadAsTealchart(id, adapter);
      expect(saved.userDrawingState?.drawings).toMatchObject([{ id: 'a1' }]);
      expect(saved.marketDrawings).toMatchObject({ [binance]: [{ id: 'b1' }] });
      expect(saved.marketDrawings).not.toHaveProperty(bybitSymbol);
      widget.setSymbol(binance);
      expect(drawingIds()).toEqual(['b1']);
      widget.remove();
    });

    it('loads and saves the same layout twice after an older build reused an id', async () => {
      const chartKey = 'old-build-shared-id';
      const binance = 'BINANCE:BTCUSDT';
      const made = (createdAt: number): UserDrawing => ({ ...bybitLine, id: 'drawing_1', createdAt });
      const adapter = new StorageSaveLoadAdapter(localStorage, { namespace: chartKey });
      const { data: base } = fromTvFormat('{"sources":[]}');
      const layout = {
        ...base,
        symbol: 'BTCUSDT',
        userDrawingState: createUserDrawingState({ drawings: [made(2)] }),
        marketDrawings: { [binance]: [made(1)] },
      };
      const id = await saveTealchartLayout(layout, 'Main', adapter);
      const loadAndSave = async () => {
        clearChartStoreCache();
        getChartStore(chartKey).currentLayout.set({ layoutId: id, layoutName: 'Main' });
        const datafeed = createMockDatafeed();
        const widget = createWidget(datafeed, { chartKey, symbol: bybitSymbol, save_load_adapter: adapter });
        completeInit(datafeed);
        await vi.waitFor(() => expect(widget.getUserDrawingState().drawings).toHaveLength(1));
        (widget as unknown as { _handleSaveCurrentLayout(): void })._handleSaveCurrentLayout();
        await vi.waitFor(() => expect(getChartStore(chartKey).saveStatus.get()).toBe('success'));
        widget.remove();
        const { userDrawingState, marketDrawings } = (await loadAsTealchart(id, adapter)).data;
        return { drawings: userDrawingState?.drawings, marketDrawings };
      };

      const once = await loadAndSave();
      expect(once.drawings).toMatchObject([{ id: 'drawing_1_2', createdAt: 2 }]);
      expect(once.marketDrawings).toMatchObject({ [binance]: [{ id: 'drawing_1', createdAt: 1 }] });
      expect(await loadAndSave()).toEqual(once);
    });

    // A store may keep the stored map when a save has no `marketDrawings` key.
    it.each(['autosave', 'save', 'save as', 'rename'])(
      'sends an empty market map on %s after the last drawing is deleted',
      async (path) => {
        const chartKey = `empty-map-${path}`;
        const adapter = new StorageSaveLoadAdapter(localStorage, { namespace: chartKey });
        const datafeed = createMockDatafeed();
        const widget = createWidget(datafeed, {
          chartKey,
          symbol: 'BINANCE:BTCUSDT',
          save_load_adapter: adapter,
          auto_save_delay: path === 'autosave' ? 0.001 : 0,
        });
        completeInit(datafeed);
        const access = widget as unknown as LayoutAccess & {
          _handleLoadLayoutById(id: string): void;
          _handleRenameLayout(id: string, name: string): void;
          _handleSaveAsLayout(name: string): void;
          _handleSaveCurrentLayout(): void;
        };
        const id = await saveTealchartLayout(
          { ...access._getCurrentSettings(), marketDrawings: { [bybitSymbol]: [bybitLine] } },
          'Main',
          adapter,
        );
        const store = getChartStore(chartKey);
        access._handleLoadLayoutById(id);
        await vi.waitFor(() => expect(store.currentLayout.get().layoutId).toBe(id));
        widget.setSymbol(bybitSymbol);
        completeInit(datafeed);
        expect(widget.getUserDrawingState().drawings).toMatchObject([bybitLine]);
        widget.setUserDrawingState(createUserDrawingState());

        if (path === 'save as') access._handleSaveAsLayout('Copy');
        else if (path !== 'autosave') access._handleSaveCurrentLayout();
        await vi.waitFor(() => expect(store.isDirty.get()).toBe(false));
        if (path === 'rename') {
          access._handleRenameLayout(id, 'Renamed');
          await vi.waitFor(() => expect(store.currentLayout.get().layoutName).toBe('Renamed'));
        }
        const content = JSON.parse(await adapter.getChartContent(store.currentLayout.get().layoutId!));
        expect(content._tealstreetOriginalSettings.marketDrawings).toEqual({});
        expect(content._tealstreetOriginalSettings.userDrawingState).toBeUndefined();
        widget.remove();
      },
    );

    it('keeps autosaving after a save as made while the startup layout loads', async () => {
      const chartKey = 'save-as-before-startup';
      const adapter = {
        saveChart: vi.fn(async (_chart: { content: string; id?: string | number }) => 'copy'),
        getChartContent: () => new Promise<string>(() => undefined),
        getAllCharts: async () => [],
        removeChart: async () => undefined,
      };
      const store = getChartStore(chartKey);
      store.currentLayout.set({ layoutId: 'saved', layoutName: 'Saved' });
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { chartKey, save_load_adapter: adapter, auto_save_delay: 0.001 });
      completeInit(datafeed);
      (widget as unknown as { _handleSaveAsLayout(name: string): void })._handleSaveAsLayout('Copy');
      await vi.waitFor(() => expect(store.currentLayout.get().layoutId).toBe('copy'));
      widget.setUserDrawingState(createUserDrawingState({ drawings: [bybitLine] }));
      await vi.waitFor(() => expect(adapter.saveChart).toHaveBeenCalledTimes(2));
      expect(adapter.saveChart.mock.calls.map(([chart]) => chart.id)).toEqual([undefined, 'copy']);
      widget.remove();
    });

    it('does not write over a startup layout that is still loading', async () => {
      const chartKey = 'save-before-startup';
      const adapter = {
        saveChart: vi.fn(async () => 'saved'),
        getChartContent: () => new Promise<string>(() => undefined),
        getAllCharts: async () => [],
        removeChart: async () => undefined,
      };
      const store = getChartStore(chartKey);
      store.currentLayout.set({ layoutId: 'saved', layoutName: 'Saved' });
      const widget = createWidget(createMockDatafeed(), { chartKey, save_load_adapter: adapter });
      (widget as unknown as { _handleSaveCurrentLayout(): void })._handleSaveCurrentLayout();
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect(adapter.saveChart).not.toHaveBeenCalled();
      expect(store.saveStatus.get()).toBe('error');
      widget.remove();
    });

    it('previews a bare symbol before it resolves when the feed reports no source', () => {
      const datafeed = createMockDatafeed();
      const bars = makeBars(10, Date.UTC(2026, 0, 1));
      datafeed.getCachedBars = vi.fn(() => bars);
      const widget = createWidget(datafeed);

      expect(datafeed.getCachedBars).toHaveBeenCalledWith('BTCUSDT', '60', expect.any(Object));
      expect(setBarsCalls.at(-1)?.at(-1)?.close).toBe(bars.at(-1)?.close);
      expect(datafeed._getBarsCalls).toHaveLength(0);
      widget.remove();
    });

    it('previews only the reported market when the feed has a source', () => {
      const datafeed = createMockDatafeed();
      datafeed.getSourceIdentity = () => 'BINANCE:live';
      const bybit = makeBars(10, Date.UTC(2026, 0, 1), 3_600_000, 90_000);
      const binance = makeBars(10, Date.UTC(2026, 0, 1), 3_600_000, 91_000);
      datafeed.getCachedBars = vi.fn((symbol) => (symbol === 'BINANCE:BTCUSDT' ? binance : bybit));
      const widget = createWidget(datafeed);

      expect(vi.mocked(datafeed.getCachedBars).mock.calls.map(([symbol]) => symbol)).toEqual(['BINANCE:BTCUSDT']);
      expect(setBarsCalls.at(-1)?.at(-1)?.close).toBe(binance.at(-1)?.close);
      widget.remove();
    });

    it.each(['reset', 'interval change'])('keeps the requested exchange on %s with sparse symbol info', (reason) => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { symbol: 'BINANCE:BTCUSDT' });
      completeInit(datafeed, undefined, { ...defaultSymbolInfo, full_name: undefined, exchange: 'BINANCE' });

      if (reason === 'reset') widget.chart().resetData();
      else widget.chart().setResolution('5');

      expect(datafeed._resolveSymbolCalls).toEqual(['BINANCE:BTCUSDT', 'BINANCE:BTCUSDT']);
      widget.remove();
    });

    it('paints cached candles for the requested exchange before resolving', () => {
      const datafeed = createMockDatafeed();
      const bybitBars = makeBars(10, Date.UTC(2026, 0, 1), 3_600_000, 90_000);
      const binanceBars = makeBars(10, Date.UTC(2026, 0, 1), 3_600_000, 91_000);
      const cache = new Map([
        ['BYBITV5:BTCUSDT', bybitBars],
        ['BINANCE:BTCUSDT', binanceBars],
        ['BTCUSDT', bybitBars],
      ]);
      datafeed.getCachedBars = (symbol) => cache.get(symbol) ?? [];

      const widget = createWidget(datafeed, { symbol: 'BINANCE:BTCUSDT' });

      expect(datafeed._getBarsCalls).toHaveLength(0);
      expect(setBarsCalls.at(-1)?.map((bar) => bar.close)).toEqual(binanceBars.map((bar) => bar.close));
      widget.remove();
    });

    it('discards old exchange ticks when subscriptions are replaced in the same millisecond', () => {
      vi.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 0, 2));
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { symbol: 'BYBITV5:BTCUSDT' });
      const bybitBars = makeBars(10, Date.UTC(2026, 0, 1), 3_600_000, 90_000);
      const binanceBars = makeBars(10, Date.UTC(2026, 0, 1), 3_600_000, 91_000);
      completeInit(datafeed, bybitBars, { ...defaultSymbolInfo, full_name: 'BYBITV5:BTCUSDT' });
      const oldTick = datafeed._subscribeCb!;
      const oldGuid = datafeed._subscribeGuid;

      widget.setSymbol('BINANCE:BTCUSDT');
      completeInit(datafeed, binanceBars, { ...defaultSymbolInfo, full_name: 'BINANCE:BTCUSDT' });

      expect(datafeed._unsubscribeCalls).toEqual([oldGuid]);
      expect(datafeed._subscribeGuid).not.toBe(oldGuid);
      oldTick(bybitBars.at(-1)!);
      const { _bars } = widget as unknown as { _bars: Bar[] };
      expect(_bars.at(-1)?.close).toBe(binanceBars.at(-1)?.close);
      widget.remove();
    });
  });

  // TEAL-848: a 3D read that failed left the 1h candles on screen at full opacity
  // under the 3D label, with the crosshair snapping to 3-day slots.
  describe('a failed load for another interval or symbol', () => {
    const hourBars = makeBars(10, 1_000_000, 3_600_000);

    it('drops the previous interval and says the data is unavailable', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: '60' as ResolutionString });
      completeInit(datafeed, hourBars);
      expect(setBarsCalls.at(-1)).toHaveLength(hourBars.length);
      expect(setPriceLinesCalls.at(-1)?.[0]?.id).toBe('last-trade');
      widget.chart().setResolution('3D' as ResolutionString);
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      expect(datafeed._getBarsCalls.at(-1)?.resolution).toBe('3D');
      expect(setIntervalCalls.at(-1)).toEqual(['3D', '60']);
      datafeed._getBarsErrCb?.('3d candles refused');

      expect(setBarsCalls.at(-1)).toEqual([]);
      expect(setIntervalCalls.at(-1)).toEqual(['3D', '3D']);
      expect(setPriceLinesCalls.at(-1)).toEqual([]);
      expect(dataUnavailableCalls.at(-1)).toBe('candleHistoryLoadFailed');
      widget.remove();
    });

    it('drops the previous symbol when the new one cannot be resolved', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: '60' as ResolutionString });
      completeInit(datafeed, hourBars);
      widget.setSymbol('ETHUSDT');
      datafeed._resolveSymbolErrCb?.('unknown symbol');

      expect(setBarsCalls.at(-1)).toEqual([]);
      expect(dataUnavailableCalls.at(-1)).toBe('symbolResolutionFailed');
      widget.remove();
    });

    it('keeps a same-market reset that failed', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: '60' as ResolutionString });
      completeInit(datafeed, hourBars);
      widget.activeChart().resetData();
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      datafeed._getBarsErrCb?.('reconnect read failed');

      expect(setBarsCalls.at(-1)).toHaveLength(10);
      expect(dataUnavailableCalls.at(-1)).toBeNull();
      widget.remove();
    });

    // Review of #1658 (F3): the market key dropped the exchange prefix, so a failed
    // Bybit -> Binance switch at the same interval kept the Bybit candles unfaded.
    it('treats another exchange of the same symbol as another market', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { symbol: 'BYBITV5:BTCUSDT', interval: '60' as ResolutionString });
      completeInit(datafeed, hourBars);
      widget.setSymbol('BINANCE:BTCUSDT');
      datafeed._resolveSymbolCb?.({ ...defaultSymbolInfo, full_name: 'BINANCE:BTCUSDT' });
      datafeed._getBarsErrCb?.('history refused');

      expect(setBarsCalls.at(-1)).toEqual([]);
      widget.remove();
    });

    // F4: after a failed BTC -> ETH resolve, a retry preferred the retained BTC metadata
    // and could load BTC bars under the ETH label.
    it('retries the requested symbol, not the metadata of the one before it', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: '60' as ResolutionString });
      completeInit(datafeed, hourBars);
      widget.setSymbol('ETHUSDT');
      datafeed._resolveSymbolErrCb?.('cold exchange');
      widget.chart().setResolution('5' as ResolutionString);
      expect(datafeed._resolveSymbolCalls.at(-1)).toBe('ETHUSDT');
      widget.activeChart().resetData();
      expect(datafeed._resolveSymbolCalls.at(-1)).toBe('ETHUSDT');
      widget.remove();
    });

    // F5: a history page started while ETH resolved ran on BTC metadata, outlived ETH's
    // failure and refilled the emptied chart with BTC bars.
    it('pages no history for bars that are not the requested market', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: '60' as ResolutionString });
      completeInit(datafeed, hourBars);
      widget.setSymbol('ETHUSDT');
      const calls = datafeed._getBarsCalls.length;
      (widget as unknown as { _loadMoreBars(direction: 'left'): void })._loadMoreBars('left');
      expect(datafeed._getBarsCalls).toHaveLength(calls);
      widget.remove();
    });

    it('discards a history page that was in flight when the bars were dropped', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: '60' as ResolutionString });
      completeInit(datafeed, hourBars);
      (widget as unknown as { _loadMoreBars(direction: 'left'): void })._loadMoreBars('left');
      const page = datafeed._getBarsCb!;
      widget.chart().setResolution('3D' as ResolutionString);
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      datafeed._getBarsErrCb?.('3d candles refused');
      page(makeBars(5, 1_000_000 - 5 * 3_600_000, 3_600_000), {});

      expect(setBarsCalls.at(-1)).toEqual([]);
      widget.remove();
    });

    // Re-review of #1658 (F7): the skip compared against the failed switch's retained
    // metadata, so switching back to the exchange on screen before did nothing.
    it.each(['BYBITV5:BTCUSDT', 'BTCUSDT'])('loads again when switching back to %s after a failed switch', (symbol) => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { symbol: 'BYBITV5:BTCUSDT', interval: '60' as ResolutionString });
      completeInit(datafeed, hourBars, { ...defaultSymbolInfo, full_name: 'BYBITV5:BTCUSDT' });
      widget.setSymbol('BINANCE:BTCUSDT');
      datafeed._resolveSymbolErrCb?.('binance unavailable');
      const resolves = datafeed._resolveSymbolCalls.length;
      widget.setSymbol(symbol);
      expect(datafeed._resolveSymbolCalls).toHaveLength(resolves + 1);
      datafeed._resolveSymbolCb?.({ ...defaultSymbolInfo, full_name: 'BYBITV5:BTCUSDT' });
      datafeed._getBarsCb?.(hourBars, {});
      expect(setBarsCalls.at(-1)).toHaveLength(10);
      expect(dataUnavailableCalls.at(-1)).toBeNull();
      widget.remove();
    });

    // F8: a failed reset after a failed exchange switch re-subscribed with the retained
    // Bybit metadata, and Bybit ticks filled the chart as Binance.
    it('does not re-subscribe another exchange after a failed reset', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { symbol: 'BYBITV5:BTCUSDT', interval: '60' as ResolutionString });
      completeInit(datafeed, hourBars, { ...defaultSymbolInfo, full_name: 'BYBITV5:BTCUSDT' });
      widget.setSymbol('BINANCE:BTCUSDT');
      datafeed._resolveSymbolErrCb?.('binance unavailable');
      const subscriptions = datafeed._subscribeCalls.length;
      widget.activeChart().resetData();
      datafeed._resolveSymbolErrCb?.('binance still unavailable');

      expect(datafeed._subscribeCalls).toHaveLength(subscriptions);
      widget.remove();
    });

    // The emptied chart belongs to the requested market, so a reset that re-subscribes
    // after the drop fills it with that market's bars.
    it('counts live bars after a dropped reset as the requested market', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: '60' as ResolutionString });
      completeInit(datafeed, hourBars);
      widget.chart().setResolution('3D' as ResolutionString);
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      widget.activeChart().resetData();
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      datafeed._getBarsErrCb?.('reconnect read failed');
      expect(setBarsCalls.at(-1)).toEqual([]);
      const tick = Date.UTC(2026, 0, 1);
      datafeed._subscribeCb?.({ time: tick, open: 1, high: 2, low: 1, close: 2, volume: 1 });

      const internals = widget as unknown as { _bars: Bar[]; _barsAreForRequestedMarket(): boolean };
      expect(internals._bars.map((bar) => bar.time)).toEqual([tick]);
      expect(internals._barsAreForRequestedMarket()).toBe(true);
      widget.remove();
    });

    it('says the data is unavailable when the first resolve fails', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: '60' as ResolutionString });
      datafeed._resolveSymbolErrCb?.('unknown symbol');
      expect(dataUnavailableCalls.at(-1)).toBe('symbolResolutionFailed');
      widget.remove();
    });

    // Round 3 of #1658 (F9): switching back while Binance's history was pending, then a
    // failed Bybit resolve, kept the Bybit bars with Binance metadata, and paging
    // prepended Binance candles to them.
    it('pages no history with metadata resolved for another request', () => {
      const datafeed = createMockDatafeed();
      const bybit = { ...defaultSymbolInfo, full_name: 'BYBITV5:BTCUSDT' };
      const widget = createWidget(datafeed, { symbol: 'BYBITV5:BTCUSDT', interval: '60' as ResolutionString });
      completeInit(datafeed, hourBars, bybit);
      widget.setSymbol('BINANCE:BTCUSDT');
      datafeed._resolveSymbolCb?.({ ...defaultSymbolInfo, full_name: 'BINANCE:BTCUSDT' });
      widget.setSymbol('BYBITV5:BTCUSDT');
      datafeed._resolveSymbolErrCb?.('bybit unavailable');
      expect(setBarsCalls.at(-1)).toHaveLength(10);

      const calls = datafeed._getBarsCalls.length;
      (widget as unknown as { _loadMoreBars(direction: 'left'): void })._loadMoreBars('left');
      expect(datafeed._getBarsCalls).toHaveLength(calls);
      widget.remove();
    });

    // F10: the study workers kept the dropped market's history and took the new one's ticks.
    it("restarts the studies on empty history when it drops another market's bars", () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, {
        interval: '60' as ResolutionString,
        createTealscriptWorker: () => new TealscriptTestWorker() as unknown as Worker,
      });
      completeInit(datafeed, hourBars);
      const manager = (widget as unknown as { _tealScriptManager: { setBars(bars: Bar[]): void } })._tealScriptManager;
      const setBars = vi.spyOn(manager, 'setBars');
      widget.chart().setResolution('3D' as ResolutionString);
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      datafeed._getBarsErrCb?.('3d candles refused');

      expect(setBars).toHaveBeenLastCalledWith([]);
      widget.remove();
    });

    // F11: a bare symbol that resolved as an exchange-qualified one is that market, so a
    // failed retry under the qualified name keeps its bars, as on master.
    it('treats a bare symbol and the qualified name it resolved to as one market', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { symbol: 'BTCUSDT', interval: '60' as ResolutionString });
      completeInit(datafeed, hourBars, { ...defaultSymbolInfo, full_name: 'BYBITV5:BTCUSDT' });
      widget.activeChart().resetData();
      datafeed._resolveSymbolErrCb?.('reconnect');
      widget.setSymbol('BYBITV5:BTCUSDT');
      datafeed._resolveSymbolCb?.({ ...defaultSymbolInfo, full_name: 'BYBITV5:BTCUSDT' });
      datafeed._getBarsErrCb?.('history unavailable');

      expect(setBarsCalls.at(-1)).toHaveLength(10);
      expect(dataUnavailableCalls.at(-1)).toBeNull();
      widget.remove();
    });

    // Round 4 of #1658 (F12): a cached preview keyed by the bare request before its alias
    // was learnt faded, and a failed load dropped it, though it is the same market.
    it('keeps a cached preview keyed before the request resolved to a qualified name', () => {
      const datafeed = createMockDatafeed();
      datafeed.getCachedBars = () => hourBars;
      const widget = createWidget(datafeed, { symbol: 'BTCUSDT', interval: '60' as ResolutionString });
      datafeed._resolveSymbolCb?.({ ...defaultSymbolInfo, full_name: 'BYBITV5:BTCUSDT' });
      datafeed._getBarsErrCb?.('history unavailable');

      expect(setBarsCalls.at(-1)).toHaveLength(10);
      expect(dataUnavailableCalls.at(-1)).toBeNull();
      widget.remove();
    });

    it('never aliases exchanges that both resolve to a bare ticker', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { symbol: 'BYBITV5:BTCUSDT', interval: '60' as ResolutionString });
      completeInit(datafeed, hourBars, { ...defaultSymbolInfo, full_name: 'BTCUSDT' });
      widget.setSymbol('BINANCE:BTCUSDT');
      datafeed._resolveSymbolCb?.({ ...defaultSymbolInfo, full_name: 'BTCUSDT' });
      datafeed._getBarsErrCb?.('history refused');

      expect(setBarsCalls.at(-1)).toEqual([]);
      widget.remove();
    });

    it('marks an already empty chart as the requested market when its load fails', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: '60' as ResolutionString });
      completeInit(datafeed, hourBars);
      widget.chart().setResolution('3D' as ResolutionString);
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      datafeed._getBarsErrCb?.('3d candles refused');
      widget.chart().setResolution('1D' as ResolutionString);
      datafeed._resolveSymbolErrCb?.('1d resolve failed');
      widget.activeChart().resetData();
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      datafeed._getBarsErrCb?.('reconnect read failed');
      const tick = Date.UTC(2026, 0, 1);
      datafeed._subscribeCb?.({ time: tick, open: 1, high: 2, low: 1, close: 2, volume: 1 });

      const internals = widget as unknown as { _barsMarketKey: string; _currentMarketKey(): string };
      expect(internals._barsMarketKey).toBe(internals._currentMarketKey());
      widget.remove();
    });

    it('clears the notice when the next load lands', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: '60' as ResolutionString });
      completeInit(datafeed, hourBars);
      widget.chart().setResolution('3D' as ResolutionString);
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      datafeed._getBarsErrCb?.('3d candles refused');
      widget.chart().setResolution('1D' as ResolutionString);
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      datafeed._getBarsCb?.(makeBars(10, 1_000_000, 86_400_000), {});

      expect(setBarsCalls.at(-1)).toHaveLength(10);
      expect(dataUnavailableCalls.at(-1)).toBeNull();
      widget.remove();
    });
  });

  describe('drawing rail default (GLYDE-496)', () => {
    const viewportWidth = (width: number) => vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(width);

    it('starts collapsed on a phone-width page, as native does', () => {
      viewportWidth(390);
      const widget = createWidget(createMockDatafeed(), { chartKey: 'phone-rail' });
      expect(getChartStore('phone-rail').uiPreferences.get().leftToolRailCollapsed).toBe(true);
      widget.remove();
    });

    it('starts open on a desktop-width page', () => {
      viewportWidth(1440);
      const widget = createWidget(createMockDatafeed(), { chartKey: 'desktop-rail' });
      expect(getChartStore('desktop-rail').uiPreferences.get().leftToolRailCollapsed).toBe(false);
      widget.remove();
    });

    it('keeps a stored preference over the phone default', () => {
      viewportWidth(390);
      localStorage.setItem(
        'tealstreet:tealchart:stored-rail:ui-preferences',
        JSON.stringify({ leftToolRailCollapsed: false }),
      );
      const widget = createWidget(createMockDatafeed(), { chartKey: 'stored-rail' });
      expect(getChartStore('stored-rail').uiPreferences.get().leftToolRailCollapsed).toBe(false);
      widget.remove();
    });

    it('collapses only below the phone width', () => {
      expect(resolveWebChartUiDefaults({ innerWidth: PHONE_VIEWPORT_MAX_WIDTH - 1 })).toEqual({
        leftToolRailCollapsed: true,
      });
      expect(resolveWebChartUiDefaults({ innerWidth: PHONE_VIEWPORT_MAX_WIDTH })).toBeUndefined();
      expect(resolveWebChartUiDefaults({ innerWidth: 0 })).toBeUndefined();
      expect(resolveWebChartUiDefaults(null)).toBeUndefined();
    });
  });

  // Review of #1661 (F5): a restored 4h chart asked the datafeed for 4h directly when
  // its symbol resolved before an async onReady told the widget 4h was not native.
  it('reloads through the resampler when a late config makes the interval derived', () => {
    const datafeed = createMockDatafeed();
    let ready: ((config: DatafeedConfiguration) => void) | null = null;
    datafeed.onReady = (cb) => {
      ready = cb;
    };
    const widget = createWidget(datafeed, { interval: '240' as ResolutionString });
    datafeed._resolveSymbolCb?.(defaultSymbolInfo);
    expect(datafeed._getBarsCalls.at(-1)?.resolution).toBe('240');

    ready!({ supported_resolutions: ['1', '60'] as ResolutionString[] });
    expect(datafeed._getBarsCalls.at(-1)?.resolution).toBe('60');
    widget.remove();
  });

  it("prefers the symbol's own resolution list to the datafeed config", () => {
    const datafeed = createMockDatafeed();
    const widget = createWidget(datafeed, { interval: '240' as ResolutionString });
    datafeed._resolveSymbolCb?.({
      ...defaultSymbolInfo,
      supported_resolutions: ['1', '60', '240'] as ResolutionString[],
    });
    expect(datafeed._getBarsCalls.at(-1)?.resolution).toBe('240');
    widget.remove();
  });

  // Re-review r5 of #1661: a missed hour reset in a 4h bar's last hour; the reload lagged the
  // feed, and the widget kept that incomplete candle after the next bar opened.
  it('keeps the repaired resampled candle across a rollover after a reset in its last hour', () => {
    const HOUR = 3_600_000;
    const start = 4 * HOUR * 120_000;
    const hourBar = (hour: number, high: number, close: number, volume: number) => ({
      time: start + hour * HOUR,
      open: 10,
      high,
      low: 9,
      close,
      volume,
    });
    const datafeed = createMockDatafeed();
    const widget = createWidget(datafeed, { interval: '240' as ResolutionString });
    completeInit(datafeed, [hourBar(0, 11, 11, 1), hourBar(1, 12, 11, 2)]);
    datafeed._subscribeCb?.(hourBar(3, 13, 13, 8));
    expect(datafeed._getBarsCalls.at(-1)?.resolution).toBe('60');
    datafeed._getBarsCb?.([hourBar(0, 11, 11, 1), hourBar(1, 12, 11, 2), hourBar(2, 12, 12, 4)], {});
    datafeed._subscribeCb?.(hourBar(4, 10, 10, 1));

    const bars = (widget as unknown as { _bars: Bar[] })._bars;
    expect(bars.find((bar) => bar.time === start)).toMatchObject({ high: 13, close: 13, volume: 15 });
    widget.remove();
  });

  // TEAL-863: the feed opened the next buckets before the reset's reload landed, and the
  // reload's lagging copy of the older candle stayed on the chart.
  it.each([1, 2])('keeps live bars a reset reload lacks when it lands %i rollovers late', async (rollovers) => {
    const { GapDetectionManager } =
      await vi.importActual<typeof import('./GapDetectionManager')>('./GapDetectionManager');
    const MINUTE = 60_000;
    const start = 2 * MINUTE * 10_000_000;
    const minuteBar = (minute: number, high: number, volume: number) => ({
      time: start + minute * MINUTE,
      open: 10,
      high,
      low: 9,
      close: 10,
      volume,
    });
    const datafeed = createMockDatafeed();
    const widget = createWidget(datafeed, { interval: '2' as ResolutionString });
    const gap = new GapDetectionManager(() => {});
    (widget as unknown as { _gapDetectionManager: typeof gap })._gapDetectionManager = gap;
    try {
      completeInit(datafeed, [minuteBar(-1, 11, 1)], { ...defaultSymbolInfo, supported_resolutions: ['1'] });
      datafeed._subscribeCb?.(minuteBar(1, 15, 8));
      const reload = datafeed._getBarsCb;
      const live = Array.from({ length: rollovers * 2 }, (_, index) => minuteBar(index + 2, 12, 16));
      for (const bar of live) datafeed._subscribeCb?.(bar);
      reload?.([minuteBar(-1, 11, 1), minuteBar(0, 11, 4)], {});

      const bars = () => (widget as unknown as { _bars: Bar[] })._bars;
      const repaired = { time: start, high: 15, volume: 12 };
      expect(bars().at(-1)).toMatchObject(repaired);

      // The next tick restores the live candle; gap repair refills any bucket between them.
      const requests = datafeed._getBarsCalls.length;
      datafeed._subscribeCb?.({ ...live.at(-1)!, volume: 17 });
      if (rollovers > 1) {
        expect(datafeed._getBarsCalls.length).toBeGreaterThan(requests);
        datafeed._getBarsCb?.([minuteBar(0, 11, 4), minuteBar(1, 15, 8), ...live], {});
      }
      expect(bars().slice(-1 - rollovers)).toMatchObject([
        repaired,
        ...Array.from({ length: rollovers }, (_, index) => ({
          time: start + (index + 1) * 2 * MINUTE,
          volume: index === rollovers - 1 ? 33 : 32,
        })),
      ]);
    } finally {
      widget.remove();
    }
  });

  // TEAL-850: a resolution the datafeed lacks is built from a native one, history and live.
  it('builds a 4h chart from the 1h bars of a feed that serves only 1h', () => {
    const HOUR = 3_600_000;
    const start = 4 * HOUR * 100_000;
    const datafeed = createMockDatafeed();
    const widget = createWidget(datafeed, { interval: '60' as ResolutionString });
    completeInit(datafeed, makeBars(10, start, HOUR));
    widget.chart().setResolution('240' as ResolutionString);
    datafeed._resolveSymbolCb?.(defaultSymbolInfo);

    expect(datafeed._getBarsCalls.at(-1)?.resolution).toBe('60');
    datafeed._getBarsCb?.(makeBars(8, start, HOUR), {});
    expect(setBarsCalls.at(-1)?.map((bar) => bar.time)).toEqual([start, start + 4 * HOUR]);

    datafeed._subscribeCb?.({ time: start + 7 * HOUR, open: 1, high: 1, low: 1, close: 1, volume: 1 });
    expect(updateBarCalls.at(-1)?.bar.time).toBe(start + 4 * HOUR);
    widget.remove();
  });

  it.each([
    ['2W', '1W', Date.UTC(2024, 11, 30), Date.UTC(2025, 0, 6), Date.UTC(2025, 0, 20)],
    ['3W', '1W', Date.UTC(2025, 11, 29), Date.UTC(2026, 0, 5), Date.UTC(2026, 0, 26)],
    ['3D', '1D', Date.UTC(2025, 11, 30), Date.UTC(2026, 0, 1), Date.UTC(2026, 0, 4)],
    // 2024's first full week starts on Jan 1.
    ['3W', '1W', Date.UTC(2023, 11, 25), Date.UTC(2024, 0, 1), Date.UTC(2024, 0, 22)],
    ['3D', '1D', Date.UTC(2023, 11, 30), Date.UTC(2024, 0, 1), Date.UTC(2024, 0, 4)],
    ['5M', '1M', Date.UTC(2026, 10, 1), Date.UTC(2027, 0, 1), Date.UTC(2027, 5, 1)],
  ] as const)(
    'counts a resampled %s bar down to the next bucket across a year boundary',
    (interval, base, open, close, followingClose) => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval });
      const bar = { time: open, open: 100, high: 105, low: 99, close: 104, volume: 1 };
      try {
        completeInit(datafeed, [bar], { ...defaultSymbolInfo, supported_resolutions: [base] });
        expect(datafeed._getBarsCalls.at(-1)?.resolution).toBe(base);
        expect(setBarsCalls.at(-1)?.at(-1)?.time).toBe(open);
        expect(setPriceLinesCalls.at(-1)?.[0]).toMatchObject({
          countdownToTime: close,
          countdownThenTime: followingClose,
        });

        datafeed._subscribeCb?.({ ...bar, time: close });
        expect(updateBarCalls.at(-1)?.bar.time).toBe(close);
        expect(setPriceLinesCalls.at(-1)?.[0]?.countdownToTime).toBe(followingClose);
      } finally {
        widget.remove();
      }
    },
  );

  it("counts a bar down by the host's clock where it gives one", () => {
    let ahead = 0;
    const datafeed = createMockDatafeed();
    const widget = createWidget(datafeed, { interval: '60', clockOffsetMs: () => ahead });
    const open = Date.UTC(2026, 0, 5, 12);
    const bar = { time: open, open: 100, high: 105, low: 99, close: 104, volume: 1 };
    try {
      completeInit(datafeed, [bar]);
      expect(setPriceLinesCalls.at(-1)?.[0]?.countdownToTime).toBe(open + 3_600_000);
      // The computer turns out to be 50 minutes slow: the bar closes that much sooner by it.
      ahead = 50 * 60_000;
      datafeed._subscribeCb?.({ ...bar, close: 103 });
      expect(setPriceLinesCalls.at(-1)?.[0]).toMatchObject({
        countdownToTime: open + 10 * 60_000,
        countdownThenTime: open + 70 * 60_000,
      });
      ahead = Number.NaN;
      datafeed._subscribeCb?.({ ...bar, close: 102 });
      expect(setPriceLinesCalls.at(-1)?.[0]?.countdownToTime).toBe(open + 3_600_000);
    } finally {
      widget.remove();
    }
  });

  it('passes on whether the data is live, also before the first bars', () => {
    const datafeed = createMockDatafeed();
    const widget = createWidget(datafeed);
    widget.setDataLive(false);
    completeInit(datafeed, makeBars(3));
    widget.setDataLive(true);
    expect(setDataLiveCalls).toEqual([false, true]);
    widget.remove();
  });

  it('uses the feed bar open and duration for a native multi-week interval', () => {
    const datafeed = createMockDatafeed();
    const widget = createWidget(datafeed, { interval: '3W' });
    const open = Date.UTC(2025, 11, 29);
    try {
      completeInit(datafeed, [{ time: open, open: 100, high: 105, low: 99, close: 104, volume: 1 }], {
        ...defaultSymbolInfo,
        supported_resolutions: ['1W', '3W'],
      });
      expect(datafeed._getBarsCalls.at(-1)?.resolution).toBe('3W');
      expect(setPriceLinesCalls.at(-1)?.[0]).toMatchObject({
        countdownToTime: Date.UTC(2026, 0, 19),
        countdownThenTime: Date.UTC(2026, 1, 9),
      });
    } finally {
      widget.remove();
    }
  });

  describe('loaded analysis ownership', () => {
    it('does not arm analysis selection without a host callback or after retirement', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      completeInit(datafeed);
      expect(widget.startAnalysisSelection()).toBe(false);
      widget.remove();
      widget.setAnalysisRequestHandler(vi.fn());
      expect(widget.startAnalysisSelection()).toBe(false);
    });
    it('reads the loaded viewport without candle requests and blocks retained bars after a failed market switch', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      const api = widget.activeChart();
      expect(api.getAnalysisSnapshot().status).toBe('unavailable');
      completeInit(datafeed);
      const before = api.getAnalysisSnapshot({ range: { from: 1_000_000, to: 1_240_000 } });
      if (before.status !== 'ready') throw new Error('Expected loaded snapshot');
      expect(before.snapshot.bars).toHaveLength(5);
      expect(api.getAnalysisSnapshot().status).toBe('ready');
      expect(api.findSimilarPatterns({ range: { from: 1_000_000, to: 1_240_000 } }).status).toBe('ready');
      expect(datafeed._getBarsCalls).toHaveLength(1);
      api.setSymbol('ETHUSDT');
      datafeed._resolveSymbolCb?.({ ...defaultSymbolInfo, name: 'ETHUSDT', full_name: 'ETHUSDT' });
      expect(api.getAnalysisSnapshot()).toEqual({ status: 'unavailable', reason: 'loading' });
      datafeed._getBarsErrCb?.('failed market load');
      // TEAL-848: the previous market's bars are dropped, not retained as stale.
      expect(api.getAnalysisSnapshot()).toEqual({ status: 'unavailable', reason: 'no-data' });
      api.setSymbol('BTCUSDT');
      completeInit(datafeed);
      const returned = api.getAnalysisSnapshot({ range: { from: 1_000_000, to: 1_240_000 } });
      if (returned.status !== 'ready') throw new Error('Expected returned market snapshot');
      expect(returned.snapshot.contextRevision).toBeGreaterThan(before.snapshot.contextRevision);
      widget.remove();
      expect(api.getAnalysisSnapshot()).toEqual({ status: 'unavailable', reason: 'disposed' });
    });

    it('advances reset revisions and allows retained bars only for the same market after failure', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      completeInit(datafeed);
      const api = widget.activeChart();
      const before = api.getAnalysisSnapshot();
      if (before.status !== 'ready') throw new Error('Expected loaded snapshot');
      api.resetData();
      expect(api.getAnalysisSnapshot()).toEqual({ status: 'unavailable', reason: 'loading' });
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      datafeed._getBarsErrCb?.('failed same-market reset');
      const retained = api.getAnalysisSnapshot();
      if (retained.status !== 'ready') throw new Error('Expected retained same-market snapshot');
      expect(retained.snapshot.bars).toEqual(before.snapshot.bars);
      expect(retained.snapshot.contextRevision).toBeGreaterThan(before.snapshot.contextRevision);
      widget.remove();
    });
  });

  // ============================================================================
  // TealScript Rendering
  // ============================================================================
  describe('tealscript rendering', () => {
    it('removes cascaded external-source dependents from persisted indicators and tracking maps', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { createTealscriptWorker: () => new TealscriptTestWorker() as unknown as Worker });
      completeInit(datafeed);
      const state = widget as unknown as {
        _chartStore: import('./state/chartState').ChartStore;
        _studyInstanceMap: Map<string, string>;
        _indicatorStudyMap: Map<string, string>;
        _tealScriptManager: { options: { onScriptRemoved: (id: string) => void } };
      };
      state._chartStore.settings.setKey('indicators', [{ id: 'saved-consumer', name: 'Consumer', builtinId: 'custom', inputs: { input_Source: 'tealscript-source:provider:curve' }, isVisible: true, createdAt: 1 }]);
      state._studyInstanceMap.set('consumer', 'saved-consumer');
      state._indicatorStudyMap.set('saved-consumer', 'consumer');
      state._tealScriptManager.options.onScriptRemoved('consumer');
      expect(state._chartStore.settings.get().indicators).toEqual([]);
      expect(state._studyInstanceMap.has('consumer')).toBe(false);
      expect(state._indicatorStudyMap.has('saved-consumer')).toBe(false);
      widget.remove();
    });

    it('passes host-supplied custom Tealscript indicators to the picker and updates them live', () => {
      const datafeed = createMockDatafeed();
      const customIndicator: BuiltinIndicator = {
        id: 'custom-tealchart-study:demo',
        sourceKind: 'custom_tealchart_study',
        sourceId: 'demo',
        sourceHash: 'v1',
        name: 'Demo Study',
        category: 'other',
        overlay: true,
        code: 'indicator("Demo Study", overlay=true)\nplot(close)',
      };
      const widget = createWidget(datafeed, {
        createTealscriptWorker: () =>
          ({
            postMessage() {},
            addEventListener() {},
            removeEventListener() {},
            terminate() {},
          }) as unknown as Worker,
        customTealscriptIndicators: [customIndicator],
      });

      completeInit(datafeed);

      expect(
        widgetUiOptionsCalls.at(-1)?.availableIndicators?.some((indicator) => indicator.id === customIndicator.id),
      ).toBe(true);

      const updatedIndicator = { ...customIndicator, name: 'Updated Study', sourceHash: 'v2' };
      widget.setCustomTealscriptIndicators([updatedIndicator]);

      expect(setAvailableIndicatorsCalls.at(-1)?.some((indicator) => indicator.name === 'Updated Study')).toBe(true);
      widget.remove();
    });

    it('passes host Tealscript library registries into study workers', async () => {
      const datafeed = createMockDatafeed();
      const worker = new TealscriptTestWorker();
      const libraries = new Map<string, Program>();
      const widget = createWidget(datafeed, {
        createTealscriptWorker: () => worker as unknown as Worker,
        getTealscriptLibraries: () => libraries,
      });
      completeInit(datafeed);

      const created = widget.chart().createStudy('indicator("Uses Library")\nplot(close)');
      worker.emit({ type: 'ready' });
      await created;

      const initMessage = worker.messages.find((message): message is { type: string; libraries?: unknown } => {
        return typeof message === 'object' && message !== null && (message as { type?: unknown }).type === 'init';
      });
      expect(initMessage?.libraries).toBe(libraries);
      widget.remove();
    });

    it('passes backend selection into study worker runtime options', async () => {
      const datafeed = createMockDatafeed();
      const worker = new TealscriptTestWorker();
      const widget = createWidget(datafeed, {
        createTealscriptWorker: () => worker as unknown as Worker,
        tealscriptExecutionBackend: 'compiled',
      });
      completeInit(datafeed);

      const created = widget.chart().createStudy('indicator("Uses Backend")\nplot(close)');
      worker.emit({ type: 'ready' });
      await created;

      const initMessage = worker.messages.find((message): message is { type: string; runtime?: unknown } => {
        return typeof message === 'object' && message !== null && (message as { type?: unknown }).type === 'init';
      });
      expect(initMessage?.runtime).toMatchObject({
        backend: {
          executionBackendOverride: 'compiled',
        },
      });
      widget.remove();
    });

    it('persists awaitable built-in additions and removes their saved instance with the returned study', async () => {
      const datafeed = createMockDatafeed();
      const worker = new TealscriptTestWorker();
      const widget = createWidget(datafeed, { createTealscriptWorker: () => worker as unknown as Worker });
      completeInit(datafeed);
      const created = widget.activeChart().addBuiltinIndicator('rsi');
      worker.emit({ type: 'ready' });
      const study = await created;
      const state = widget as unknown as {
        _getCurrentSettings: () => ChartSettings;
        _chartStore: { isDirty: { get(): boolean; set(value: boolean): void } };
        _studyInstanceMap: Map<string, string>;
      };
      expect(widget.activeChart().getAllStudies()).toHaveLength(1);
      expect(state._getCurrentSettings().indicators).toEqual([
        expect.objectContaining({ builtinId: 'rsi', name: 'RSI' }),
      ]);
      expect(state._chartStore.isDirty.get()).toBe(true);
      expect(state._studyInstanceMap.has(study!.getId())).toBe(true);
      state._chartStore.isDirty.set(false);
      study!.remove();
      expect(widget.activeChart().getAllStudies()).toEqual([]);
      expect(state._getCurrentSettings().indicators).toEqual([]);
      expect(state._studyInstanceMap.size).toBe(0);
      expect(state._chartStore.isDirty.get()).toBe(true);
      widget.remove();
    });

    it('round-trips a managed addition through the actual layout adapter and restores exactly one study', async () => {
      const datafeed = createMockDatafeed();
      const workers: TealscriptTestWorker[] = [];
      const widget = createWidget(datafeed, {
        createTealscriptWorker: () => {
          const worker = new TealscriptTestWorker();
          workers.push(worker);
          return worker as unknown as Worker;
        },
      });
      completeInit(datafeed);
      const addition = widget.activeChart().addBuiltinIndicator('rsi');
      workers[0].emit({ type: 'ready' });
      const study = (await addition)!;
      const state = widget as unknown as {
        _getCurrentSettings: () => ChartSettings;
        _handleLoadLayout: (settings: ChartSettings, warnings: string[], id: string, name: string) => void;
      };
      let savedContent = '';
      const adapter = {
        saveChart: vi.fn(async (chart: { content: string }) => {
          savedContent = chart.content;
          return 'saved';
        }),
        getChartContent: async () => savedContent,
        getAllCharts: async () => [],
        removeChart: async () => undefined,
      };
      await saveTealchartLayout(state._getCurrentSettings(), 'Saved', adapter);
      const loaded = await loadAsTealchart('saved', adapter);
      expect(loaded.data.indicators).toEqual([expect.objectContaining({ builtinId: 'rsi' })]);
      state._handleLoadLayout(loaded.data, loaded.warnings, 'saved', 'Saved');
      workers.at(-1)!.emit({ type: 'ready' });
      await vi.waitFor(() => expect(widget.activeChart().getAllStudies()).toHaveLength(1));
      expect(widget.activeChart().getAllStudies()[0].id).not.toBe(study.getId());
      expect(state._getCurrentSettings().indicators).toEqual(loaded.data.indicators);
      widget.activeChart().getStudyById(widget.activeChart().getAllStudies()[0].id)!.remove();
      expect(state._getCurrentSettings().indicators).toEqual([]);
      widget.remove();
    });

    it('removes an addition completed after layout replacement and rejects executable indicator ids', async () => {
      const datafeed = createMockDatafeed();
      const worker = new TealscriptTestWorker();
      const widget = createWidget(datafeed, { createTealscriptWorker: () => worker as unknown as Worker });
      completeInit(datafeed);
      await expect(widget.activeChart().addBuiltinIndicator('//@version=6\nplot(close)')).rejects.toThrow(/Unsupported/);
      expect(worker.messages).toEqual([]);
      const addition = widget.activeChart().addBuiltinIndicator('rsi');
      const state = widget as unknown as {
        _getCurrentSettings: () => ChartSettings;
        _replaceRuntimeIndicators: (indicators: ChartSettings['indicators']) => void;
        _studyInstanceMap: Map<string, string>;
      };
      state._replaceRuntimeIndicators([]);
      worker.emit({ type: 'ready' });
      expect(await addition).toBeNull();
      expect(widget.activeChart().getAllStudies()).toEqual([]);
      expect(state._getCurrentSettings().indicators).toEqual([]);
      expect(state._studyInstanceMap.size).toBe(0);
      widget.remove();
    });

    it('keeps raw script creation outside the persisted picker path', async () => {
      const datafeed = createMockDatafeed();
      const worker = new TealscriptTestWorker();
      const widget = createWidget(datafeed, { createTealscriptWorker: () => worker as unknown as Worker });
      completeInit(datafeed);
      const addition = widget.activeChart().createStudy('indicator("Managed script")\nplot(close)');
      worker.emit({ type: 'ready' });
      expect(await addition).toBeTruthy();
      const state = widget as unknown as { _getCurrentSettings: () => ChartSettings };
      expect(state._getCurrentSettings().indicators).toEqual([]);
      widget.remove();
    });

    it('pushes drawing-only dirty updates without resetting plots', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      completeInit(datafeed);
      setPlotsCalls.length = 0;
      setDrawingsCalls.length = 0;

      const drawing: DrawingOutput = {
        id: 'label_1',
        type: 'label',
        barIndex: 1,
        x: 1,
        y: 100,
        text: 'L',
        xloc: 'bar_index',
        yloc: 'price',
        style: 'label.style_label_down',
        color: '#000000',
        textColor: '#ffffff',
        size: 'normal',
      };
      const testWidget = widget as unknown as {
        _drawings: DrawingOutput[];
        _render(dirty: number): void;
      };

      testWidget._drawings = [drawing];
      testWidget._render(DIRTY.DRAWINGS);

      expect(setPlotsCalls).toHaveLength(0);
      expect(setDrawingsCalls).toEqual([[drawing]]);
    });

    it('preserves worker outputs coalesced with a data-load render', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      completeInit(datafeed);
      setPlotsCalls.length = 0;
      setDrawingsCalls.length = 0;

      const macdPlot: PlotOutput = {
        id: 'plot_macd',
        scriptId: 'macd',
        type: 'plot',
        title: 'MACD',
        values: [null, 0.25, 0.5],
        color: '#2196f3',
      };
      const signalDrawing: DrawingOutput = {
        id: 'label_1',
        scriptId: 'macd',
        type: 'label',
        barIndex: 2,
        x: 2,
        y: 0.5,
        text: 'M',
        xloc: 'bar_index',
        yloc: 'price',
        style: 'label.style_label_down',
        color: '#000000',
        textColor: '#ffffff',
        size: 'normal',
      };
      const testWidget = widget as unknown as {
        _plots: PlotOutput[];
        _drawings: DrawingOutput[];
        _render(dirty: number): void;
      };

      testWidget._plots = [macdPlot];
      testWidget._drawings = [signalDrawing];
      testWidget._render(DIRTY.DATA_LOAD | DIRTY.PLOTS | DIRTY.DRAWINGS);

      expect(setPlotsCalls.at(-1)).toEqual([macdPlot]);
      expect(setDrawingsCalls.at(-1)).toEqual([signalDrawing]);
    });

    it('clears stale worker outputs during data load when no fresh output is coalesced', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      completeInit(datafeed);
      setPlotsCalls.length = 0;
      setDrawingsCalls.length = 0;

      const stalePlot: PlotOutput = {
        id: 'plot_stale',
        scriptId: 'old-study',
        type: 'plot',
        title: 'Stale',
        values: [1, 2, 3],
        color: '#ffffff',
      };
      const testWidget = widget as unknown as {
        _plots: PlotOutput[];
        _drawings: DrawingOutput[];
        _render(dirty: number): void;
      };

      testWidget._plots = [stalePlot];
      testWidget._render(DIRTY.DATA_LOAD);

      expect(setPlotsCalls.at(-1)).toEqual([]);
      expect(setDrawingsCalls.at(-1)).toEqual([]);
    });
  });

  // ============================================================================
  // User Drawing State
  // ============================================================================
  describe('user drawing state', () => {
    it('exposes default user drawing state and pushes explicit updates', () => {
      const datafeed = createMockDatafeed();
      const onChange = vi.fn();
      const widget = createWidget(datafeed, { onUserDrawingStateChange: onChange });
      completeInit(datafeed);

      const initial = widget.getUserDrawingState();
      expect(initial).toMatchObject({
        version: 1,
        activeTool: 'select',
        drawings: [],
        selection: null,
        draft: null,
      });

      const nextState: UserDrawingState = {
        ...initial,
        activeTool: 'trendLine',
      };
      expect(widget.setUserDrawingState(nextState)).toBe(true);
      expect(widget.getUserDrawingState()).toBe(nextState);
      expect(onChange).toHaveBeenCalledWith(nextState);
      expect(widget.setUserDrawingState(nextState)).toBe(false);

      const testWidget = widget as unknown as { _render(dirty: number): void };
      testWidget._render(DIRTY.USER_DRAWINGS);
      expect(setUserDrawingStateCalls.at(-1)).toBe(nextState);
    });

    it('selects grouped user drawings through the widget state owner', () => {
      const datafeed = createMockDatafeed();
      const onChange = vi.fn();
      const widget = createWidget(datafeed, { onUserDrawingStateChange: onChange });

      widget.setUserDrawingState({
        ...widget.getUserDrawingState(),
        drawings: [
          {
            id: 'a',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: { lineColor: '#f5c542', lineWidth: 1, lineStyle: 'solid' },
            price: 100,
          },
          {
            id: 'b',
            kind: 'verticalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: { lineColor: '#f5c542', lineWidth: 1, lineStyle: 'solid' },
            time: 20,
          },
        ],
      });

      widget.selectUserDrawings(['b', 'a', 'missing']);

      expect(widget.getUserDrawingState().selection).toEqual({ drawingId: 'b', drawingIds: ['b', 'a'] });
      expect(onChange).toHaveBeenCalled();
    });

    it('returns command change booleans from no-op-capable public drawing APIs', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      const drawing: UserDrawing = {
        id: 'line',
        kind: 'horizontalLine',
        paneId: 'main',
        visible: true,
        locked: false,
        createdAt: 1,
        updatedAt: 1,
        style: { lineColor: '#f5c542', lineWidth: 1, lineStyle: 'solid' },
        price: 100,
      };
      const testWidget = widget as unknown as {
        _handleUserDrawingInput(point: { paneId: string; anchor: { time: number; price: number } }): boolean;
      };

      expect(widget.setActiveUserDrawingTool('select')).toBe(false);
      expect(widget.setActiveUserDrawingTool('rectangle')).toBe(true);
      expect(widget.setActiveUserDrawingTool('rectangle')).toBe(false);
      expect(widget.isUserDrawingStayInDrawingMode()).toBe(false);
      expect(widget.setUserDrawingStayInDrawingMode(true)).toBe(true);
      expect(widget.isUserDrawingStayInDrawingMode()).toBe(true);
      expect(widget.setUserDrawingStayInDrawingMode(true)).toBe(false);
      expect(widget.setUserDrawingStayInDrawingMode(false)).toBe(true);
      expect(widget.getUserDrawingMagnetMode()).toBe('off');
      expect(widget.setUserDrawingMagnetMode('weak')).toBe(true);
      expect(widget.getUserDrawingMagnetMode()).toBe('weak');
      expect(widget.setUserDrawingMagnetMode('weak')).toBe(false);
      expect(widget.setUserDrawingMagnetMode('strong')).toBe(true);
      expect(widget.getUserDrawingMagnetMode()).toBe('strong');
      expect(widget.getUserDrawingMeasureMode()).toBe('off');
      expect(widget.setUserDrawingMeasureMode('on')).toBe(true);
      expect(widget.getUserDrawingMeasureMode()).toBe('on');
      expect(widget.setUserDrawingMeasureMode('on')).toBe(false);
      expect(widget.setActiveUserDrawingTool('trendLine')).toBe(true);
      expect(widget.getUserDrawingMeasureMode()).toBe('off');

      expect(widget.selectUserDrawing('missing')).toBe(false);
      expect(widget.addUserDrawing(drawing)).toBe(true);
      expect(widget.selectUserDrawing('line')).toBe(false);
      expect(widget.selectUserDrawing(null)).toBe(true);
      expect(widget.selectUserDrawings(['line', 'missing'])).toBe(true);
      expect(widget.selectUserDrawings(['line', 'missing'])).toBe(false);

      expect(widget.clearUserDrawings()).toBe(true);
      expect(widget.clearUserDrawings()).toBe(false);

      expect(widget.cancelUserDrawingDraft()).toBe(false);
      expect(widget.setActiveUserDrawingTool('rectangle')).toBe(true);
      expect(
        testWidget._handleUserDrawingInput({
          paneId: 'main',
          anchor: { time: 1_000, price: 100 },
        }),
      ).toBe(true);
      expect(widget.cancelUserDrawingDraft()).toBe(true);
      expect(widget.cancelUserDrawingDraft()).toBe(false);
    });

    it('adds complete user drawings through an undoable command-backed API', () => {
      const datafeed = createMockDatafeed();
      const onCommand = vi.fn<(event: UserDrawingCommandEvent) => void>();
      const widget = createWidget(datafeed, { onUserDrawingCommand: onCommand });
      const drawing: UserDrawing = {
        id: 'api-line',
        kind: 'trendLine',
        paneId: 'main',
        visible: true,
        locked: false,
        createdAt: 1,
        updatedAt: 1,
        style: { lineColor: '#f5c542', lineWidth: 1, lineStyle: 'solid' },
        points: [
          { time: 1_000, price: 100 },
          { time: 2_000, price: 110 },
        ],
        extend: 'none',
      };

      expect(widget.addUserDrawing(drawing)).toBe(true);
      expect(widget.getUserDrawingState().drawings).toEqual([drawing]);
      expect(widget.getUserDrawingState().selection).toEqual({ drawingId: 'api-line' });
      expect(onCommand).toHaveBeenCalledWith(
        expect.objectContaining({
          command: expect.objectContaining({ type: 'add', drawing }),
          source: 'api',
          affectedIds: ['api-line'],
        }),
      );
      const addEvent = onCommand.mock.calls.at(-1)?.[0];
      expect(addEvent?.command).toMatchObject({ type: 'add' });
      if (addEvent?.command.type === 'add') {
        expect(addEvent.command.drawing).not.toBe(drawing);
      }

      (drawing as unknown as { points: { time: number; price: number }[] }).points[0] = { time: 1_000, price: 999 };
      drawing.style.lineColor = '#f00';
      expect(widget.getUserDrawingState().drawings[0]).toMatchObject({
        id: 'api-line',
        style: { lineColor: '#f5c542' },
        points: [
          { time: 1_000, price: 100 },
          { time: 2_000, price: 110 },
        ],
      });

      expect(widget.addUserDrawing(drawing)).toBe(false);
      expect(widget.getUserDrawingState().drawings).toHaveLength(1);

      expect(widget.undoUserDrawingCommand()).toBe(true);
      expect(widget.getUserDrawingState().drawings).toEqual([]);
      expect(widget.redoUserDrawingCommand()).toBe(true);
      expect(widget.getUserDrawingState().drawings[0]).toMatchObject({
        id: 'api-line',
        style: { lineColor: '#f5c542' },
        points: [
          { time: 1_000, price: 100 },
          { time: 2_000, price: 110 },
        ],
      });

      const secondDrawing: UserDrawing = { ...drawing, id: 'api-line-2', style: { ...drawing.style } };
      expect(widget.addUserDrawing(secondDrawing)).toBe(true);
      expect(onCommand.mock.calls.at(-1)?.[0].affectedIds).toEqual(expect.arrayContaining(['api-line', 'api-line-2']));
      expect(onCommand.mock.calls.at(-1)?.[0].affectedIds).toHaveLength(2);
    });

    it('notifies option and subscription listeners after drawing commands change state', () => {
      const datafeed = createMockDatafeed();
      const onCommand = vi.fn<(event: UserDrawingCommandEvent) => void>();
      const subscribed = vi.fn<WidgetEventCallback<'user_drawing_command'>>();
      const widget = createWidget(datafeed, { onUserDrawingCommand: onCommand });
      widget.subscribe('user_drawing_command', subscribed);

      const initial = widget.getUserDrawingState();
      widget.setUserDrawingState({
        ...initial,
        drawings: [
          {
            id: 'a',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            price: 100,
          },
        ],
        selection: { drawingId: 'a' },
      });

      expect(onCommand).toHaveBeenCalledTimes(1);
      expect(subscribed).toHaveBeenCalledTimes(1);
      const replaceEvent = onCommand.mock.calls[0]![0];
      expect(subscribed.mock.calls[0]![0]).toBe(replaceEvent);
      expect(replaceEvent).toMatchObject({
        command: { type: 'replaceState' },
        source: 'api',
        previousState: initial,
        affectedIds: ['a'],
      });

      expect(widget.deleteSelectedUserDrawing()).toBe(true);

      expect(onCommand).toHaveBeenCalledTimes(2);
      expect(subscribed).toHaveBeenCalledTimes(2);
      const event = onCommand.mock.calls[1]![0];
      expect(subscribed.mock.calls[1]![0]).toBe(event);
      expect(event.command.type).toBe('delete');
      expect(event.source).toBe('api');
      expect(event.previousState.drawings.map((drawing) => drawing.id)).toEqual(['a']);
      expect(event.state.drawings).toEqual([]);
      expect(event.affectedIds).toEqual(['a']);

      expect(widget.deleteUserDrawing('missing')).toBe(false);
      expect(onCommand).toHaveBeenCalledTimes(2);
      expect(subscribed).toHaveBeenCalledTimes(2);

      expect(widget.undoUserDrawingCommand()).toBe(true);
      expect(onCommand).toHaveBeenCalledTimes(3);
      expect(subscribed).toHaveBeenCalledTimes(3);
      expect(onCommand.mock.calls[2]![0]).toMatchObject({
        command: { type: 'undo' },
        source: 'api',
      });
      expect(onCommand.mock.calls[2]![0].state.drawings.map((drawing) => drawing.id)).toEqual(['a']);

      widget.unsubscribe('user_drawing_command', subscribed);
      expect(widget.deleteSelectedUserDrawing()).toBe(true);
      expect(subscribed).toHaveBeenCalledTimes(3);
    });

    it('continues subscription emission when the option command listener throws', () => {
      const datafeed = createMockDatafeed();
      const subscribed = vi.fn();
      const widget = createWidget(datafeed, {
        onUserDrawingCommand: () => {
          throw new Error('listener failed');
        },
      });
      widget.subscribe('user_drawing_command', subscribed);
      widget.setUserDrawingState({
        ...widget.getUserDrawingState(),
        drawings: [
          {
            id: 'a',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            price: 100,
          },
        ],
        selection: { drawingId: 'a' },
      });

      expect(subscribed).toHaveBeenCalledTimes(1);
      expect(subscribed.mock.calls[0]?.[0]).toMatchObject({ command: { type: 'replaceState' } });
      subscribed.mockClear();

      expect(() => widget.deleteSelectedUserDrawing()).not.toThrow();
      expect(subscribed).toHaveBeenCalledTimes(1);
      expect(subscribed.mock.calls[0]?.[0]).toMatchObject({ command: { type: 'delete' } });
    });

    it('marks layouts dirty only when committed user drawings change', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      const testWidget = widget as unknown as {
        _chartStore: { isDirty: { get(): boolean; set(value: boolean): void } };
        _getCurrentSettings(): { userDrawingState?: UserDrawingState };
      };

      const initial = widget.getUserDrawingState();
      widget.setUserDrawingState({ ...initial, activeTool: 'select', selection: { drawingId: 'missing' } });
      expect(testWidget._chartStore.isDirty.get()).toBe(false);

      widget.setUserDrawingState({
        ...widget.getUserDrawingState(),
        drawings: [
          {
            id: 'h',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            price: 50,
          },
        ],
      });
      expect(testWidget._chartStore.isDirty.get()).toBe(true);
      expect(testWidget._getCurrentSettings().userDrawingState?.drawings).toHaveLength(1);

      testWidget._chartStore.isDirty.set(false);
      widget.selectUserDrawing('h');
      expect(testWidget._chartStore.isDirty.get()).toBe(false);
    });

    it('loads user drawings from layout settings without dirtying the loaded layout', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      const testWidget = widget as unknown as {
        _chartStore: { isDirty: { get(): boolean; set(value: boolean): void } };
        _handleLoadLayout(settings: unknown, warnings: string[], layoutId: string, layoutName: string): void;
      };

      testWidget._chartStore.isDirty.set(false);
      testWidget._handleLoadLayout(
        {
          symbol: 'BTCUSDT',
          interval: '60',
          showVolume: true,
          volumeHeight: 0.2,
          chartType: 'candle',
          autoScale: true,
          indicators: [],
          version: 1,
          userDrawingState: {
            version: 1,
            activeTool: 'select',
            selection: null,
            draft: null,
            textEdit: null,
            drawings: [
              {
                id: 'loaded',
                kind: 'verticalLine',
                paneId: 'main',
                visible: true,
                locked: false,
                createdAt: 1,
                updatedAt: 1,
                style: {
                  lineColor: '#f5c542',
                  lineWidth: 1,
                  lineStyle: 'solid',
                },
                time: 123,
              },
            ],
          },
        },
        [],
        'layout-1',
        'Layout 1',
      );

      expect(widget.getUserDrawingState().drawings).toEqual([
        expect.objectContaining({ id: 'loaded', kind: 'verticalLine' }),
      ]);
      expect(testWidget._chartStore.isDirty.get()).toBe(false);
    });

    it('exports and imports layout-safe user drawing state', () => {
      const datafeed = createMockDatafeed();
      const onCommand = vi.fn<(event: UserDrawingCommandEvent) => void>();
      const widget = createWidget(datafeed, { onUserDrawingCommand: onCommand });

      expect(widget.setUserDrawingStayInDrawingMode(true)).toBe(true);
      expect(widget.setUserDrawingMagnetMode('strong')).toBe(true);
      const settingsOnlyExport = widget.exportUserDrawingStateForLayout();
      expect(settingsOnlyExport).toMatchObject({
        drawings: [],
        stayInDrawingMode: true,
        magnetMode: 'strong',
      });

      widget.setUserDrawingState({
        ...widget.getUserDrawingState(),
        activeTool: 'rectangle',
        stayInDrawingMode: false,
        magnetMode: 'weak',
        selection: { drawingId: 'h' },
        drawings: [
          {
            id: 'h',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            price: 50,
          },
        ],
      });
      onCommand.mockClear();

      const exported = widget.exportUserDrawingStateForLayout();
      expect(exported?.drawings).toHaveLength(1);
      expect(exported?.activeTool).toBe('select');
      expect(exported?.stayInDrawingMode).toBe(false);
      expect(exported?.magnetMode).toBe('weak');
      expect(exported?.selection).toBeNull();

      widget.clearUserDrawings();
      onCommand.mockClear();
      expect(widget.importUserDrawingStateFromLayout(exported)).toBe(true);
      expect(widget.getUserDrawingState().drawings).toEqual([expect.objectContaining({ id: 'h' })]);
      expect(widget.getUserDrawingState().activeTool).toBe('select');
      expect(widget.isUserDrawingStayInDrawingMode()).toBe(false);
      expect(widget.getUserDrawingMagnetMode()).toBe('weak');
      expect(onCommand).toHaveBeenCalledTimes(1);
      expect(onCommand.mock.calls[0]![0]).toMatchObject({
        command: { type: 'replaceState' },
        source: 'layout',
        affectedIds: ['h'],
      });

      const testWidget = widget as unknown as {
        _chartStore: { isDirty: { get(): boolean; set(value: boolean): void } };
      };
      testWidget._chartStore.isDirty.set(false);
      onCommand.mockClear();
      expect(widget.importUserDrawingStateFromLayout(exported)).toBe(false);
      expect(testWidget._chartStore.isDirty.get()).toBe(false);
      expect(onCommand).not.toHaveBeenCalled();

      onCommand.mockClear();
      expect(widget.importUserDrawingStateFromLayout(undefined)).toBe(true);
      expect(widget.getUserDrawingState().drawings).toEqual([]);
      expect(widget.isUserDrawingStayInDrawingMode()).toBe(false);
      expect(widget.getUserDrawingMagnetMode()).toBe('off');
      expect(onCommand).toHaveBeenCalledWith(
        expect.objectContaining({
          command: { type: 'replaceState', meta: { source: 'layout' } },
          source: 'layout',
          affectedIds: ['h'],
        }),
      );
    });

    it('applies active drawing tool input through the widget state owner', () => {
      const datafeed = createMockDatafeed();
      const onChange = vi.fn();
      const widget = createWidget(datafeed, { onUserDrawingStateChange: onChange });
      const initial = widget.getUserDrawingState();
      widget.setUserDrawingState({ ...initial, activeTool: 'trendLine' });

      const testWidget = widget as unknown as {
        _handleUserDrawingInput(point: { paneId: string; anchor: { time: number; price: number } }): boolean;
      };

      expect(testWidget._handleUserDrawingInput({ paneId: 'main', anchor: { time: 1, price: 10 } })).toBe(true);
      expect(widget.canUndoUserDrawingCommand()).toBe(false);
      expect(widget.getUserDrawingState().draft).toMatchObject({
        tool: 'trendLine',
        paneId: 'main',
        anchors: [{ time: 1, price: 10 }],
      });

      expect(testWidget._handleUserDrawingInput({ paneId: 'main', anchor: { time: 2, price: 20 } })).toBe(true);
      expect(widget.getUserDrawingState().drawings[0]).toMatchObject({
        id: 'drawing_1',
        kind: 'trendLine',
        paneId: 'main',
        points: [
          { time: 1, price: 10 },
          { time: 2, price: 20 },
        ],
      });
      expect(widget.canUndoUserDrawingCommand()).toBe(true);
      expect(widget.undoUserDrawingCommand()).toBe(true);
      expect(widget.getUserDrawingState()).toMatchObject({
        drawings: [],
        draft: null,
        selection: null,
      });
      expect(widget.canRedoUserDrawingCommand()).toBe(true);
      expect(widget.redoUserDrawingCommand()).toBe(true);
      expect(widget.getUserDrawingState().drawings[0]).toMatchObject({
        id: 'drawing_1',
        kind: 'trendLine',
      });
      expect(onChange).toHaveBeenCalled();
    });

    it('applies one-shot web drawing placement when stay-in-drawing-mode is disabled', () => {
      const datafeed = createMockDatafeed();
      const onCommand = vi.fn<(event: UserDrawingCommandEvent) => void>();
      const widget = createWidget(datafeed, { onUserDrawingCommand: onCommand });
      widget.setActiveUserDrawingTool('trendLine');
      widget.setUserDrawingStayInDrawingMode(true);
      onCommand.mockClear();

      expect(widget.setUserDrawingStayInDrawingMode(false)).toBe(true);
      expect(widget.getUserDrawingState().stayInDrawingMode).toBe(false);
      expect(onCommand).toHaveBeenCalledWith(
        expect.objectContaining({
          command: expect.objectContaining({ type: 'setStayInDrawingMode', stayInDrawingMode: false }),
          source: 'api',
        }),
      );
      expect(widget.setUserDrawingMagnetMode('weak')).toBe(true);
      expect(widget.getUserDrawingMagnetMode()).toBe('weak');
      expect(onCommand).toHaveBeenCalledWith(
        expect.objectContaining({
          command: expect.objectContaining({ type: 'setMagnetMode', magnetMode: 'weak' }),
          source: 'api',
        }),
      );

      const testWidget = widget as unknown as {
        _handleUserDrawingInput(point: { paneId: string; anchor: { time: number; price: number } }): boolean;
      };

      expect(testWidget._handleUserDrawingInput({ paneId: 'main', anchor: { time: 1, price: 10 } })).toBe(true);
      expect(widget.getUserDrawingState().activeTool).toBe('trendLine');
      expect(testWidget._handleUserDrawingInput({ paneId: 'main', anchor: { time: 2, price: 20 } })).toBe(true);
      expect(widget.getUserDrawingState()).toMatchObject({
        activeTool: 'select',
        stayInDrawingMode: false,
        selection: { drawingId: 'drawing_1' },
      });
      expect(widget.getUserDrawingState().drawings[0]).toMatchObject({ id: 'drawing_1', kind: 'trendLine' });
    });

    it('creates web click-placement drawings as independent undo entries', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      widget.setUserDrawingState({
        ...widget.getUserDrawingState(),
        activeTool: 'rectangle',
        stayInDrawingMode: true,
      });

      const testWidget = widget as unknown as {
        _handleUserDrawingInput(point: { paneId: string; anchor: { time: number; price: number } }): boolean;
      };

      const clickPlace = (offset: number) => {
        expect(
          testWidget._handleUserDrawingInput({
            paneId: 'main',
            anchor: { time: offset + 1, price: offset + 10 },
          }),
        ).toBe(true);
        expect(
          testWidget._handleUserDrawingInput({
            paneId: 'main',
            anchor: { time: offset + 2, price: offset + 20 },
          }),
        ).toBe(true);
      };

      clickPlace(0);
      clickPlace(10);

      expect(widget.getUserDrawingState().drawings).toHaveLength(2);
      expect(widget.getUserDrawingState().drawings[0]).toMatchObject({
        id: 'drawing_1',
        kind: 'rectangle',
        points: [
          { time: 1, price: 10 },
          { time: 2, price: 20 },
        ],
      });
      expect(widget.getUserDrawingState().drawings[1]).toMatchObject({
        id: 'drawing_2',
        kind: 'rectangle',
        points: [
          { time: 11, price: 20 },
          { time: 12, price: 30 },
        ],
      });

      expect(widget.undoUserDrawingCommand()).toBe(true);
      expect(widget.getUserDrawingState().drawings).toEqual([expect.objectContaining({ id: 'drawing_1' })]);

      widget.remove();
    });

    it.each([
      'trendLine',
      'rectangle',
      'circle',
      'ellipse',
      'priceRange',
      'datePriceRange',
    ] satisfies UserDrawingTool[])('commits exact %s endpoints after widget UI toolbar tool selection', (tool) => {
      const datafeed = createMockDatafeed();
      const onCommand = vi.fn<(event: UserDrawingCommandEvent) => void>();
      const widget = createWidget(datafeed, { onUserDrawingCommand: onCommand });
      const testWidget = widget as unknown as {
        _handleUserDrawingInput(point: { paneId: string; anchor: { time: number; price: number } }): boolean;
      };

      widgetUiOptionsCalls.at(-1)?.onUserDrawingToolSelect?.(tool);
      expect(widget.getUserDrawingState().activeTool).toBe(tool);
      expect(onCommand).toHaveBeenCalledWith(
        expect.objectContaining({
          command: expect.objectContaining({ type: 'setActiveTool', tool }),
          source: 'toolbar',
        }),
      );
      expect(
        testWidget._handleUserDrawingInput({
          paneId: 'main',
          anchor: { time: 1_500, price: 90 },
        }),
      ).toBe(true);
      expect(
        testWidget._handleUserDrawingInput({
          paneId: 'main',
          anchor: { time: 2_500, price: 125 },
        }),
      ).toBe(true);

      expect(widget.getUserDrawingState().drawings[0]).toMatchObject({
        id: 'drawing_1',
        kind: tool,
        points: [
          { time: 1_500, price: 90 },
          { time: 2_500, price: 125 },
        ],
      });
      expect(widget.getUserDrawingState().selection).toEqual({ drawingId: 'drawing_1' });

      widget.remove();
    });

    it('places long position click anchors after widget UI toolbar tool selection', () => {
      const datafeed = createMockDatafeed();
      const onCommand = vi.fn<(event: UserDrawingCommandEvent) => void>();
      const widget = createWidget(datafeed, { onUserDrawingCommand: onCommand });
      const testWidget = widget as unknown as {
        _handleUserDrawingInput(point: { paneId: string; anchor: { time: number; price: number } }): boolean;
      };

      widgetUiOptionsCalls.at(-1)?.onUserDrawingToolSelect?.('longPosition');
      expect(widget.getUserDrawingState().activeTool).toBe('longPosition');
      expect(onCommand).toHaveBeenCalledWith(
        expect.objectContaining({
          command: expect.objectContaining({ type: 'setActiveTool', tool: 'longPosition' }),
          source: 'toolbar',
        }),
      );

      expect(
        testWidget._handleUserDrawingInput({
          paneId: 'main',
          anchor: { time: 1_000, price: 100 },
        }),
      ).toBe(true);
      expect(
        testWidget._handleUserDrawingInput({
          paneId: 'main',
          anchor: { time: 2_000, price: 110 },
        }),
      ).toBe(true);
      expect(widget.getUserDrawingState()).toMatchObject({
        activeTool: 'longPosition',
        selection: null,
        draft: {
          tool: 'longPosition',
          paneId: 'main',
          anchors: [
            { time: 1_000, price: 100 },
            { time: 2_000, price: 110 },
          ],
        },
        drawings: [],
      });

      expect(
        testWidget._handleUserDrawingInput({
          paneId: 'main',
          anchor: { time: 3_000, price: 90 },
        }),
      ).toBe(true);
      expect(widget.getUserDrawingState().drawings[0]).toMatchObject({
        id: 'drawing_1',
        kind: 'longPosition',
        points: [
          { time: 1_000, price: 100 },
          { time: 2_000, price: 110 },
          { time: 3_000, price: 90 },
        ],
      });
      expect(widget.getUserDrawingState().selection).toEqual({ drawingId: 'drawing_1' });

      widget.remove();
    });

    it('commits brush path drags after widget UI toolbar tool selection', () => {
      const datafeed = createMockDatafeed();
      const onCommand = vi.fn<(event: UserDrawingCommandEvent) => void>();
      const widget = createWidget(datafeed, { onUserDrawingCommand: onCommand });
      const testWidget = widget as unknown as {
        _handleUserDrawingPathDragStart(point: { paneId: string; anchor: { time: number; price: number } }): boolean;
        _handleUserDrawingPathDragMove(point: { paneId: string; anchor: { time: number; price: number } }): boolean;
        _handleUserDrawingPathDragEnd(): void;
      };

      widgetUiOptionsCalls.at(-1)?.onUserDrawingToolSelect?.('brush');
      expect(widget.getUserDrawingState().activeTool).toBe('brush');
      expect(onCommand).toHaveBeenCalledWith(
        expect.objectContaining({
          command: expect.objectContaining({ type: 'setActiveTool', tool: 'brush' }),
          source: 'toolbar',
        }),
      );

      expect(testWidget._handleUserDrawingPathDragStart({ paneId: 'main', anchor: { time: 1, price: 10 } })).toBe(true);
      expect(testWidget._handleUserDrawingPathDragMove({ paneId: 'main', anchor: { time: 2, price: 20 } })).toBe(true);
      expect(testWidget._handleUserDrawingPathDragMove({ paneId: 'main', anchor: { time: 3, price: 30 } })).toBe(true);
      testWidget._handleUserDrawingPathDragEnd();

      expect(widget.getUserDrawingState().drawings[0]).toMatchObject({
        id: 'drawing_1',
        kind: 'brush',
        paneId: 'main',
        points: [
          { time: 1, price: 10 },
          { time: 1.25, price: 12.5 },
          { time: 1.75, price: 17.5 },
          { time: 2.25, price: 22.5 },
          { time: 2.75, price: 27.5 },
          { time: 3, price: 30 },
        ],
      });
      expect(widget.getUserDrawingState().selection).toEqual({ drawingId: 'drawing_1' });

      widget.remove();
    });

    it('commits text labels after widget UI toolbar tool selection', () => {
      const datafeed = createMockDatafeed();
      const onCommand = vi.fn<(event: UserDrawingCommandEvent) => void>();
      const widget = createWidget(datafeed, { onUserDrawingCommand: onCommand });
      const testWidget = widget as unknown as {
        _handleUserDrawingInput(point: { paneId: string; anchor: { time: number; price: number } }): boolean;
      };

      widgetUiOptionsCalls.at(-1)?.onUserDrawingToolSelect?.('textLabel');
      expect(widget.getUserDrawingState().activeTool).toBe('textLabel');
      expect(onCommand).toHaveBeenCalledWith(
        expect.objectContaining({
          command: expect.objectContaining({ type: 'setActiveTool', tool: 'textLabel' }),
          source: 'toolbar',
        }),
      );

      expect(testWidget._handleUserDrawingInput({ paneId: 'main', anchor: { time: 4_000, price: 80 } })).toBe(true);

      expect(widget.getUserDrawingState().drawings[0]).toMatchObject({
        id: 'drawing_1',
        kind: 'textLabel',
        paneId: 'main',
        point: { time: 4_000, price: 80 },
      });
      expect(widget.getUserDrawingState().selection).toEqual({ drawingId: 'drawing_1' });

      widget.remove();
    });

    it('routes widget UI toolbar undo and redo through drawing history', () => {
      const datafeed = createMockDatafeed();
      const onCommand = vi.fn<(event: UserDrawingCommandEvent) => void>();
      const widget = createWidget(datafeed, { onUserDrawingCommand: onCommand });

      expect(
        widget.addUserDrawing(
          {
            id: 'line',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: { lineColor: '#fff', lineWidth: 1, lineStyle: 'solid' },
            price: 10,
          },
          { select: true },
        ),
      ).toBe(true);
      onCommand.mockClear();

      widgetUiOptionsCalls.at(-1)?.onUserDrawingUndo?.();
      expect(widget.getUserDrawingState().drawings).toEqual([]);
      expect(onCommand).toHaveBeenCalledWith(
        expect.objectContaining({
          command: expect.objectContaining({ type: 'undo' }),
          source: 'toolbar',
        }),
      );

      widgetUiOptionsCalls.at(-1)?.onUserDrawingRedo?.();
      expect(widget.getUserDrawingState().drawings).toEqual([expect.objectContaining({ id: 'line' })]);
      expect(onCommand).toHaveBeenCalledWith(
        expect.objectContaining({
          command: expect.objectContaining({ type: 'redo' }),
          source: 'toolbar',
        }),
      );

      widget.remove();
    });

    it.each([
      'trendLine',
      'rectangle',
      'circle',
      'ellipse',
      'priceRange',
      'datePriceRange',
    ] satisfies UserDrawingTool[])('creates web %s click-placement drawings from exact endpoints', (tool) => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      widget.setUserDrawingState({ ...widget.getUserDrawingState(), activeTool: tool });

      const testWidget = widget as unknown as {
        _handleUserDrawingInput(point: { paneId: string; anchor: { time: number; price: number } }): boolean;
      };

      expect(
        testWidget._handleUserDrawingInput({
          paneId: 'main',
          anchor: { time: 1_000, price: 100 },
        }),
      ).toBe(true);
      expect(
        testWidget._handleUserDrawingInput({
          paneId: 'main',
          anchor: { time: 2_000, price: 110 },
        }),
      ).toBe(true);

      expect(widget.getUserDrawingState().draft).toBeNull();
      expect(widget.getUserDrawingState().selection).toEqual({ drawingId: 'drawing_1' });
      expect(widget.getUserDrawingState().drawings[0]).toMatchObject({
        id: 'drawing_1',
        kind: tool,
        points: [
          { time: 1_000, price: 100 },
          { time: 2_000, price: 110 },
        ],
      });
      expect(widget.canUndoUserDrawingCommand()).toBe(true);

      expect(widget.undoUserDrawingCommand()).toBe(true);
      expect(widget.getUserDrawingState().drawings).toEqual([]);

      widget.remove();
    });

    it('places web multi-anchor drawings from clicks before final click', () => {
      const clickPlacementTools: UserDrawingTool[] = [
        'triangle',
        'parallelChannel',
        'regressionTrend',
        'flatTopBottom',
        'pitchfork',
        'schiffPitchfork',
        'modifiedSchiffPitchfork',
        'insidePitchfork',
        'pitchfan',
        'trendBasedFibExtension',
        'fibWedge',
        'fibChannel',
        'trendBasedFibTime',
        'projection',
        'sector',
        'longPosition',
        'shortPosition',
        'barsPattern',
        'elliottCorrectiveWave',
        'elliottDoubleComboWave',
      ];

      for (const tool of clickPlacementTools) {
        const bars = [
          { time: 1, open: 10, high: 14, low: 9, close: 12 },
          { time: 2, open: 12, high: 15, low: 11, close: 11 },
        ];
        const pointOptions = tool === 'barsPattern' ? { bars } : {};
        const datafeed = createMockDatafeed();
        const widget = createWidget(datafeed);
        widget.setUserDrawingState({ ...widget.getUserDrawingState(), activeTool: tool });

        const testWidget = widget as unknown as {
          _handleUserDrawingInput(point: { paneId: string; anchor: { time: number; price: number } }): boolean;
        };

        expect(
          testWidget._handleUserDrawingInput({
            paneId: 'main',
            anchor: { time: 1, price: 10 },
            ...pointOptions,
          }),
        ).toBe(true);
        expect(
          testWidget._handleUserDrawingInput({
            paneId: 'main',
            anchor: { time: 2, price: 20 },
            ...pointOptions,
          }),
        ).toBe(true);
        expect(widget.getUserDrawingState().drawings).toEqual([]);
        expect(widget.getUserDrawingState().draft).toMatchObject({
          tool,
          paneId: 'main',
          anchors: [
            { time: 1, price: 10 },
            { time: 2, price: 20 },
          ],
        });

        expect(
          testWidget._handleUserDrawingInput({
            paneId: 'main',
            anchor: { time: 3, price: 30 },
            ...pointOptions,
          }),
        ).toBe(true);
        expect(widget.getUserDrawingState().draft).toBeNull();
        expect(widget.getUserDrawingState().selection).toEqual({ drawingId: 'drawing_1' });
        expect(widget.getUserDrawingState().drawings[0]).toMatchObject({
          id: 'drawing_1',
          kind: tool,
          points: [
            { time: 1, price: 10 },
            { time: 2, price: 20 },
            { time: 3, price: 30 },
          ],
          ...(tool === 'barsPattern' ? { bars } : {}),
        });

        widget.remove();
      }
    });

    it('places web four-anchor drawings from clicks before final clicks', () => {
      const clickPlacementTools: UserDrawingTool[] = [
        'doubleCurve',
        'disjointChannel',
        'trianglePattern',
        'abcdPattern',
      ];

      for (const tool of clickPlacementTools) {
        const datafeed = createMockDatafeed();
        const widget = createWidget(datafeed);
        widget.setUserDrawingState({ ...widget.getUserDrawingState(), activeTool: tool });

        const testWidget = widget as unknown as {
          _handleUserDrawingInput(point: { paneId: string; anchor: { time: number; price: number } }): boolean;
        };

        expect(testWidget._handleUserDrawingInput({ paneId: 'main', anchor: { time: 1, price: 10 } })).toBe(true);
        expect(testWidget._handleUserDrawingInput({ paneId: 'main', anchor: { time: 2, price: 20 } })).toBe(true);
        expect(testWidget._handleUserDrawingInput({ paneId: 'main', anchor: { time: 3, price: 30 } })).toBe(true);
        expect(widget.getUserDrawingState().drawings).toEqual([]);
        expect(widget.getUserDrawingState().draft).toMatchObject({
          tool,
          paneId: 'main',
          anchors: [
            { time: 1, price: 10 },
            { time: 2, price: 20 },
            { time: 3, price: 30 },
          ],
        });

        expect(testWidget._handleUserDrawingInput({ paneId: 'main', anchor: { time: 4, price: 40 } })).toBe(true);
        expect(widget.getUserDrawingState().draft).toBeNull();
        expect(widget.getUserDrawingState().selection).toEqual({ drawingId: 'drawing_1' });
        expect(widget.getUserDrawingState().drawings[0]).toMatchObject({
          id: 'drawing_1',
          kind: tool,
          points: [
            { time: 1, price: 10 },
            { time: 2, price: 20 },
            { time: 3, price: 30 },
            { time: 4, price: 40 },
          ],
        });

        widget.remove();
      }
    });

    it('places web five-anchor pattern drawings from clicks before final clicks', () => {
      const clickPlacementTools: UserDrawingTool[] = [
        'xabcdPattern',
        'cypherPattern',
        'threeDrivesPattern',
        'headShouldersPattern',
        'elliottImpulseWave',
        'elliottTripleComboWave',
        'elliottTriangleWave',
      ];

      for (const tool of clickPlacementTools) {
        const datafeed = createMockDatafeed();
        const widget = createWidget(datafeed);
        widget.setUserDrawingState({ ...widget.getUserDrawingState(), activeTool: tool });

        const testWidget = widget as unknown as {
          _handleUserDrawingInput(point: { paneId: string; anchor: { time: number; price: number } }): boolean;
        };

        expect(testWidget._handleUserDrawingInput({ paneId: 'main', anchor: { time: 1, price: 10 } })).toBe(true);
        expect(testWidget._handleUserDrawingInput({ paneId: 'main', anchor: { time: 2, price: 20 } })).toBe(true);
        expect(testWidget._handleUserDrawingInput({ paneId: 'main', anchor: { time: 3, price: 30 } })).toBe(true);
        expect(testWidget._handleUserDrawingInput({ paneId: 'main', anchor: { time: 4, price: 40 } })).toBe(true);
        expect(widget.getUserDrawingState().drawings).toEqual([]);
        expect(widget.getUserDrawingState().draft).toMatchObject({
          tool,
          paneId: 'main',
          anchors: [
            { time: 1, price: 10 },
            { time: 2, price: 20 },
            { time: 3, price: 30 },
            { time: 4, price: 40 },
          ],
        });

        expect(testWidget._handleUserDrawingInput({ paneId: 'main', anchor: { time: 5, price: 50 } })).toBe(true);
        expect(widget.getUserDrawingState().draft).toBeNull();
        expect(widget.getUserDrawingState().selection).toEqual({ drawingId: 'drawing_1' });
        expect(widget.getUserDrawingState().drawings[0]).toMatchObject({
          id: 'drawing_1',
          kind: tool,
          points: [
            { time: 1, price: 10 },
            { time: 2, price: 20 },
            { time: 3, price: 30 },
            { time: 4, price: 40 },
            { time: 5, price: 50 },
          ],
        });

        widget.remove();
      }
    });

    it('creates web path-family drawings from drag samples through the widget state owner', () => {
      const pathFamilyTools: UserDrawingTool[] = ['brush', 'highlighter'];

      for (const tool of pathFamilyTools) {
        const datafeed = createMockDatafeed();
        const widget = createWidget(datafeed);
        widget.setUserDrawingState({
          ...widget.getUserDrawingState(),
          activeTool: tool,
          stayInDrawingMode: true,
        });

        const testWidget = widget as unknown as {
          _handleUserDrawingPathDragStart(point: { paneId: string; anchor: { time: number; price: number } }): boolean;
          _handleUserDrawingPathDragMove(point: { paneId: string; anchor: { time: number; price: number } }): boolean;
          _handleUserDrawingPathDragEnd(): void;
        };

        const drag = (offset: number) => {
          expect(
            testWidget._handleUserDrawingPathDragStart({
              paneId: 'main',
              anchor: { time: offset + 1, price: offset + 10 },
            }),
          ).toBe(true);
          expect(
            testWidget._handleUserDrawingPathDragMove({
              paneId: 'main',
              anchor: { time: offset + 2, price: offset + 20 },
            }),
          ).toBe(true);
          expect(
            testWidget._handleUserDrawingPathDragMove({
              paneId: 'main',
              anchor: { time: offset + 3, price: offset + 30 },
            }),
          ).toBe(true);
          testWidget._handleUserDrawingPathDragEnd();
        };

        drag(0);

        expect(widget.getUserDrawingState().draft).toBeNull();
        expect(widget.getUserDrawingState().selection).toEqual({ drawingId: 'drawing_1' });
        expect(widget.getUserDrawingState().drawings[0]).toMatchObject({
          id: 'drawing_1',
          kind: tool,
          paneId: 'main',
          points: [
            { time: 1, price: 10 },
            { time: 1.25, price: 12.5 },
            { time: 1.75, price: 17.5 },
            { time: 2.25, price: 22.5 },
            { time: 2.75, price: 27.5 },
            { time: 3, price: 30 },
          ],
        });
        expect(widget.canUndoUserDrawingCommand()).toBe(true);

        drag(10);

        expect(widget.getUserDrawingState().selection).toEqual({ drawingId: 'drawing_2' });
        expect(widget.getUserDrawingState().drawings).toHaveLength(2);
        expect(widget.getUserDrawingState().drawings[1]).toMatchObject({
          id: 'drawing_2',
          kind: tool,
          points: [
            { time: 11, price: 20 },
            { time: 11.25, price: 22.5 },
            { time: 11.75, price: 27.5 },
            { time: 12.25, price: 32.5 },
            { time: 12.75, price: 37.5 },
            { time: 13, price: 40 },
          ],
        });
        expect(widget.undoUserDrawingCommand()).toBe(true);
        expect(widget.getUserDrawingState().drawings).toEqual([expect.objectContaining({ id: 'drawing_1' })]);

        widget.remove();
      }
    });

    it('selects drawings from chart-surface input in select mode', () => {
      const datafeed = createMockDatafeed();
      const onChange = vi.fn();
      const widget = createWidget(datafeed, { onUserDrawingStateChange: onChange });
      const initial = widget.getUserDrawingState();
      widget.setUserDrawingState({
        ...initial,
        activeTool: 'select',
        drawings: [
          {
            id: 'h',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            price: 50,
          },
        ],
      });

      const testWidget = widget as unknown as {
        _handleUserDrawingSelection(
          point: { x: number; y: number },
          spacesByPaneId: ReadonlyMap<string, DrawingCoordinateSpace>,
          options?: { additive?: boolean },
        ): { hit: boolean; changed: boolean };
      };

      expect(testWidget._handleUserDrawingSelection({ x: 40, y: 50 }, new Map([['main', userDrawingSpace]]))).toEqual(
        expect.objectContaining({ hit: true, changed: true }),
      );
      expect(widget.getUserDrawingState().selection).toEqual({ drawingId: 'h' });
      expect(onChange).toHaveBeenLastCalledWith(widget.getUserDrawingState());

      const additive = testWidget._handleUserDrawingSelection({ x: 40, y: 50 }, new Map([['main', userDrawingSpace]]), {
        additive: true,
      });
      expect(additive).toEqual(expect.objectContaining({ hit: true, changed: true }));
      expect(widget.getUserDrawingState().selection).toBeNull();

      testWidget._handleUserDrawingSelection({ x: 40, y: 50 }, new Map([['main', userDrawingSpace]]));
      expect(widget.getUserDrawingState().selection).toEqual({ drawingId: 'h' });

      const miss = testWidget._handleUserDrawingSelection({ x: 40, y: 20 }, new Map([['main', userDrawingSpace]]));
      expect(miss).toEqual(expect.objectContaining({ hit: false, changed: true }));
      expect(widget.getUserDrawingState().selection).toBeNull();
      expect(widget.canUndoUserDrawingCommand()).toBe(false);
    });

    it('edits selected drawings from chart-surface drag input in select mode', () => {
      const datafeed = createMockDatafeed();
      const onChange = vi.fn();
      const widget = createWidget(datafeed, { onUserDrawingStateChange: onChange });
      const initial = widget.getUserDrawingState();
      widget.setUserDrawingState({
        ...initial,
        activeTool: 'select',
        drawings: [
          {
            id: 'h',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            price: 50,
          },
        ],
      });

      const testWidget = widget as unknown as {
        _handleUserDrawingEditStart(
          point: { x: number; y: number },
          spacesByPaneId: ReadonlyMap<string, DrawingCoordinateSpace>,
          options?: DrawingDragEventOptions,
        ): boolean;
        _handleUserDrawingEditMove(point: { x: number; y: number }): boolean;
        _handleUserDrawingEditEnd(): void;
      };

      expect(testWidget._handleUserDrawingEditStart({ x: 40, y: 50 }, new Map([['main', userDrawingSpace]]))).toBe(
        true,
      );
      expect(testWidget._handleUserDrawingEditMove({ x: 40, y: 60 })).toBe(true);
      testWidget._handleUserDrawingEditEnd();

      expect(widget.getUserDrawingState().drawings[0]).toMatchObject({ price: 40 });
      expect(widget.getUserDrawingState().selection).toEqual({ drawingId: 'h' });
      expect(onChange).toHaveBeenLastCalledWith(widget.getUserDrawingState());
    });

    it('duplicates selected drawings from Shift-modified chart-surface drag input in select mode', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      const initial = widget.getUserDrawingState();
      widget.setUserDrawingState({
        ...initial,
        activeTool: 'select',
        drawings: [
          {
            id: 'h',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            price: 50,
          },
        ],
      });

      const testWidget = widget as unknown as {
        _handleUserDrawingEditStart(
          point: { x: number; y: number },
          spacesByPaneId: ReadonlyMap<string, DrawingCoordinateSpace>,
          options?: DrawingDragEventOptions,
        ): boolean;
        _handleUserDrawingEditMove(point: { x: number; y: number }): boolean;
        _handleUserDrawingEditEnd(): void;
      };

      expect(
        testWidget._handleUserDrawingEditStart({ x: 40, y: 50 }, new Map([['main', userDrawingSpace]]), {
          duplicateOnDrag: true,
        }),
      ).toBe(true);
      expect(testWidget._handleUserDrawingEditMove({ x: 40, y: 60 })).toBe(true);
      testWidget._handleUserDrawingEditEnd();

      expect(widget.getUserDrawingState().drawings).toHaveLength(2);
      expect(widget.getUserDrawingState().drawings.map((drawing) => drawing.id)).toEqual(['h', 'drawing_1']);
      expect(widget.getUserDrawingState().drawings[0]).toMatchObject({ id: 'h', price: 50 });
      expect(widget.getUserDrawingState().drawings[1]).toMatchObject({ id: 'drawing_1', price: 40 });
      expect(widget.getUserDrawingState().selection).toEqual({ drawingId: 'drawing_1' });

      expect(widget.undoUserDrawingCommand()).toBe(true);
      expect(widget.getUserDrawingState().drawings).toEqual([expect.objectContaining({ id: 'h', price: 50 })]);
    });

    it('duplicates selected drawings from chart-surface drag input when duplicate-drag mode is enabled', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      const initial = widget.getUserDrawingState();
      widget.setUserDrawingState({
        ...initial,
        activeTool: 'select',
        drawings: [
          {
            id: 'h',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            price: 50,
          },
        ],
      });

      const testWidget = widget as unknown as {
        _handleUserDrawingEditStart(
          point: { x: number; y: number },
          spacesByPaneId: ReadonlyMap<string, DrawingCoordinateSpace>,
          options?: DrawingDragEventOptions,
        ): boolean;
        _handleUserDrawingEditMove(point: { x: number; y: number }): boolean;
        _handleUserDrawingEditEnd(): void;
        _setUserDrawingDuplicateEditDragEnabled(enabled: boolean): void;
      };

      testWidget._setUserDrawingDuplicateEditDragEnabled(true);

      expect(testWidget._handleUserDrawingEditStart({ x: 40, y: 50 }, new Map([['main', userDrawingSpace]]))).toBe(
        true,
      );
      expect(testWidget._handleUserDrawingEditMove({ x: 40, y: 60 })).toBe(true);
      testWidget._handleUserDrawingEditEnd();

      expect(widget.getUserDrawingState().drawings).toHaveLength(2);
      expect(widget.getUserDrawingState().drawings.map((drawing) => drawing.id)).toEqual(['h', 'drawing_1']);
      expect(widget.getUserDrawingState().drawings[1]).toMatchObject({ id: 'drawing_1', price: 40 });
      expect(widget.getUserDrawingState().selection).toEqual({ drawingId: 'drawing_1' });
    });

    it('applies public drawing action commands through the widget state owner', () => {
      const datafeed = createMockDatafeed();
      const onChange = vi.fn();
      const widget = createWidget(datafeed, { onUserDrawingStateChange: onChange });
      const initial = widget.getUserDrawingState();

      widget.setUserDrawingState({
        ...initial,
        activeTool: 'trendLine',
        draft: {
          tool: 'trendLine',
          paneId: 'main',
          anchors: [{ time: 1, price: 10 }],
          style: {
            lineColor: '#f5c542',
            lineWidth: 1,
            lineStyle: 'solid',
          },
          startedAt: 1,
        },
        drawings: [
          {
            id: 'a',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            price: 50,
          },
          {
            id: 'b',
            kind: 'verticalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 2,
            updatedAt: 2,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            time: 20,
          },
        ],
      });

      widget.setActiveUserDrawingTool('select');
      widget.selectUserDrawing('a');

      expect(widget.getUserDrawingState()).toMatchObject({
        activeTool: 'select',
        selection: { drawingId: 'a' },
        draft: null,
      });

      expect(widget.deleteSelectedUserDrawing()).toBe(true);
      expect(widget.getUserDrawingState().drawings.map((drawing) => drawing.id)).toEqual(['b']);
      expect(widget.getUserDrawingState().selection).toBeNull();

      expect(widget.deleteUserDrawing('missing')).toBe(false);
      expect(widget.deleteUserDrawing('b')).toBe(true);
      expect(widget.getUserDrawingState().drawings).toEqual([]);

      widget.setUserDrawingState({
        ...widget.getUserDrawingState(),
        draft: {
          tool: 'rectangle',
          paneId: 'main',
          anchors: [{ time: 1, price: 10 }],
          style: {
            lineColor: '#f5c542',
            lineWidth: 1,
            lineStyle: 'solid',
          },
          startedAt: 1,
        },
      });
      widget.cancelUserDrawingDraft();
      expect(widget.getUserDrawingState().draft).toBeNull();

      widget.clearUserDrawings();
      expect(widget.getUserDrawingState()).toMatchObject({
        drawings: [],
        selection: null,
        draft: null,
      });
      expect(onChange).toHaveBeenCalled();
    });

    it('duplicates selected or targeted drawings through the widget state owner', () => {
      const datafeed = createMockDatafeed();
      const onChange = vi.fn();
      const widget = createWidget(datafeed, { onUserDrawingStateChange: onChange });
      widget.setUserDrawingState({
        ...widget.getUserDrawingState(),
        activeTool: 'trendLine',
        selection: { drawingId: 'a' },
        draft: {
          tool: 'rectangle',
          paneId: 'main',
          anchors: [{ time: 1, price: 10 }],
          style: {
            lineColor: '#f5c542',
            lineWidth: 1,
            lineStyle: 'solid',
          },
          startedAt: 1,
        },
        drawings: [
          {
            id: 'a',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            price: 50,
          },
          {
            id: 'b',
            kind: 'verticalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 2,
            updatedAt: 2,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            time: 20,
          },
        ],
      });

      expect(widget.duplicateSelectedUserDrawing()).toBe(true);
      const selectedCopy = widget.getUserDrawingState().drawings[1]!;
      expect(widget.getUserDrawingState()).toMatchObject({
        activeTool: 'select',
        selection: { drawingId: selectedCopy.id },
        draft: null,
      });
      expect(widget.getUserDrawingState().drawings.map((drawing) => drawing.kind)).toEqual([
        'horizontalLine',
        'horizontalLine',
        'verticalLine',
      ]);

      expect(widget.duplicateUserDrawing('b')).toBe(true);
      expect(widget.getUserDrawingState().drawings.map((drawing) => drawing.kind)).toEqual([
        'horizontalLine',
        'horizontalLine',
        'verticalLine',
        'verticalLine',
      ]);
      expect(widget.duplicateUserDrawing('missing')).toBe(false);
      expect(onChange).toHaveBeenCalled();
    });

    it('reports clipboard clear no-ops through the widget API', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);

      widget.setUserDrawingState({
        ...widget.getUserDrawingState(),
        selection: { drawingId: 'h' },
        drawings: [
          {
            id: 'h',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            price: 50,
          },
        ],
      });

      expect(widget.clearUserDrawingClipboard()).toBe(false);
      expect(widget.copySelectedUserDrawing()).toBe(true);
      expect(widget.clearUserDrawingClipboard()).toBe(true);
      expect(widget.clearUserDrawingClipboard()).toBe(false);
      expect(widget.pasteUserDrawingClipboard()).toBe(false);
    });

    it('copies selected drawings from the web drawing context menu into the widget clipboard', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);

      widget.setUserDrawingState({
        ...widget.getUserDrawingState(),
        activeTool: 'select',
        drawings: [
          {
            id: 'h',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            price: 50,
          },
        ],
      });

      const contextItems = (
        widget as unknown as {
          _handleUserDrawingContextMenu(
            point: { x: number; y: number },
            spacesByPaneId: ReadonlyMap<string, DrawingCoordinateSpace>,
          ): Array<{ text: string; enabled: boolean; click: () => void }>;
        }
      )._handleUserDrawingContextMenu({ x: 50, y: 50 }, new Map([['main', userDrawingSpace]]));

      const copyItem = contextItems.find((item) => item.text === 'Copy selected drawing');
      expect(copyItem).toMatchObject({ enabled: true });
      copyItem?.click();

      expect(widget.pasteUserDrawingClipboard()).toBe(true);
      expect(widget.getUserDrawingState().drawings).toHaveLength(2);
      expect(widget.getUserDrawingState().selection?.drawingId).not.toBe('h');
    });

    it('selects and duplicates hit drawings from the web drawing context menu', () => {
      const datafeed = createMockDatafeed();
      const onCommand = vi.fn<(event: UserDrawingCommandEvent) => void>();
      const widget = createWidget(datafeed, { onUserDrawingCommand: onCommand });

      widget.setUserDrawingState({
        ...widget.getUserDrawingState(),
        activeTool: 'select',
        selection: null,
        drawings: [
          {
            id: 'h',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            price: 50,
          },
          {
            id: 'far',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 2,
            updatedAt: 2,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            price: 60,
          },
        ],
      });

      const contextItems = (
        widget as unknown as {
          _handleUserDrawingContextMenu(
            point: { x: number; y: number },
            spacesByPaneId: ReadonlyMap<string, DrawingCoordinateSpace>,
          ): Array<{ text: string; enabled: boolean; click: () => void }>;
        }
      )._handleUserDrawingContextMenu({ x: 50, y: 50 }, new Map([['main', userDrawingSpace]]));

      expect(widget.getUserDrawingState().selection).toEqual({ drawingId: 'h' });
      expect(onCommand).toHaveBeenCalledWith(
        expect.objectContaining({
          command: expect.objectContaining({ type: 'selectAtPoint', meta: { source: 'contextMenu' } }),
          source: 'contextMenu',
        }),
      );

      const duplicateItem = contextItems.find((item) => item.text === 'Duplicate selected drawing');
      expect(duplicateItem).toMatchObject({ enabled: true });
      duplicateItem?.click();

      expect(widget.getUserDrawingState().drawings.map((drawing) => drawing.id)).toEqual(['h', 'drawing_1', 'far']);
      expect(widget.getUserDrawingState().selection).toEqual({ drawingId: 'drawing_1' });
      expect(onCommand).toHaveBeenCalledWith(
        expect.objectContaining({
          command: expect.objectContaining({ type: 'duplicate', meta: { source: 'contextMenu' } }),
          source: 'contextMenu',
        }),
      );

      const deleteItems = (
        widget as unknown as {
          _handleUserDrawingContextMenu(
            point: { x: number; y: number },
            spacesByPaneId: ReadonlyMap<string, DrawingCoordinateSpace>,
          ): Array<{ text: string; enabled: boolean; click: () => void }>;
        }
      )._handleUserDrawingContextMenu({ x: 50, y: 50 }, new Map([['main', userDrawingSpace]]));
      const deleteItem = deleteItems.find((item) => item.text === 'Delete selected drawing');
      expect(deleteItem).toMatchObject({ enabled: true });
      deleteItem?.click();

      expect(widget.getUserDrawingState().drawings.map((drawing) => drawing.id)).toEqual(['h', 'far']);
      expect(widget.getUserDrawingState().selection).toBeNull();
      expect(onCommand).toHaveBeenCalledWith(
        expect.objectContaining({
          command: expect.objectContaining({ type: 'delete', meta: { source: 'contextMenu' } }),
          source: 'contextMenu',
        }),
      );

      widget.setUserDrawingState({
        ...widget.getUserDrawingState(),
        selection: { drawingId: 'h' },
      });
      const reorderItems = (
        widget as unknown as {
          _handleUserDrawingContextMenu(
            point: { x: number; y: number },
            spacesByPaneId: ReadonlyMap<string, DrawingCoordinateSpace>,
          ): Array<{ text: string; enabled: boolean; click: () => void }>;
        }
      )._handleUserDrawingContextMenu({ x: 50, y: 50 }, new Map([['main', userDrawingSpace]]));
      const bringForwardItem = reorderItems.find((item) => item.text === 'Bring selected drawing forward');
      expect(bringForwardItem).toMatchObject({ enabled: true });
      bringForwardItem?.click();

      expect(widget.getUserDrawingState().drawings.map((drawing) => drawing.id)).toEqual(['far', 'h']);
      expect(widget.getUserDrawingState().selection).toEqual({ drawingId: 'h' });
      expect(onCommand).toHaveBeenCalledWith(
        expect.objectContaining({
          command: expect.objectContaining({
            type: 'reorder',
            action: 'bringForward',
            meta: { source: 'contextMenu' },
          }),
          source: 'contextMenu',
        }),
      );

      widget.remove();
    });

    it('reorders selected or targeted drawings through the widget state owner', () => {
      const datafeed = createMockDatafeed();
      const onChange = vi.fn();
      const widget = createWidget(datafeed, { onUserDrawingStateChange: onChange });
      widget.setUserDrawingState({
        ...widget.getUserDrawingState(),
        selection: { drawingId: 'a', drawingIds: ['a', 'c'] },
        drawings: [
          {
            id: 'a',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            price: 50,
          },
          {
            id: 'b',
            kind: 'verticalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 2,
            updatedAt: 2,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            time: 20,
          },
          {
            id: 'c',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 3,
            updatedAt: 3,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            price: 40,
          },
        ],
      });

      expect(widget.bringUserDrawingForward()).toBe(true);
      expect(widget.getUserDrawingState().drawings.map((drawing) => drawing.id)).toEqual(['b', 'a', 'c']);
      expect(widget.getUserDrawingState().selection).toEqual({ drawingId: 'a', drawingIds: ['a', 'c'] });

      expect(widget.sendUserDrawingToBack({ drawingId: 'c' })).toBe(true);
      expect(widget.getUserDrawingState().drawings.map((drawing) => drawing.id)).toEqual(['c', 'b', 'a']);
      expect(widget.undoUserDrawingCommand()).toBe(true);
      expect(widget.getUserDrawingState().drawings.map((drawing) => drawing.id)).toEqual(['b', 'a', 'c']);
      expect(widget.redoUserDrawingCommand()).toBe(true);
      expect(widget.getUserDrawingState().drawings.map((drawing) => drawing.id)).toEqual(['c', 'b', 'a']);

      expect(widget.reorderUserDrawings('bringToFront', { drawingId: 'missing' })).toBe(false);
      expect(onChange).toHaveBeenCalled();
    });

    it('applies public drawing style and property commands through the widget state owner', () => {
      const datafeed = createMockDatafeed();
      const onChange = vi.fn();
      const widget = createWidget(datafeed, { onUserDrawingStateChange: onChange });
      widget.setUserDrawingState({
        ...widget.getUserDrawingState(),
        selection: { drawingId: 'line' },
        drawings: [
          {
            id: 'line',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            price: 50,
          },
        ],
      });

      expect(widget.updateUserDrawingStyle({ lineColor: '#00ffcc', lineWidth: 3 })).toBe(true);
      expect(widget.getUserDrawingState().drawings[0]).toMatchObject({
        style: expect.objectContaining({ lineColor: '#00ffcc', lineWidth: 3 }),
      });
      expect(widget.undoUserDrawingCommand()).toBe(true);
      expect(widget.getUserDrawingState().drawings[0]).toMatchObject({
        style: expect.objectContaining({ lineColor: '#f5c542', lineWidth: 1 }),
      });
      expect(widget.redoUserDrawingCommand()).toBe(true);
      expect(widget.getUserDrawingState().drawings[0]).toMatchObject({
        style: expect.objectContaining({ lineColor: '#00ffcc', lineWidth: 3 }),
      });

      expect(widget.setUserDrawingLocked(true)).toBe(true);
      expect(widget.getUserDrawingState()).toMatchObject({
        selection: null,
        drawings: [expect.objectContaining({ id: 'line', locked: true })],
      });
      expect(widget.undoUserDrawingCommand()).toBe(true);
      expect(widget.getUserDrawingState()).toMatchObject({
        selection: { drawingId: 'line' },
        drawings: [expect.objectContaining({ id: 'line', locked: false })],
      });
      expect(widget.redoUserDrawingCommand()).toBe(true);
      expect(widget.getUserDrawingState()).toMatchObject({
        selection: null,
        drawings: [expect.objectContaining({ id: 'line', locked: true })],
      });

      expect(widget.updateUserDrawingStyle({ lineColor: '#ffffff' }, { drawingId: 'line' })).toBe(false);
      expect(widget.updateUserDrawingStyle({ lineColor: '#ffffff' }, { drawingId: 'line', includeLocked: true })).toBe(
        true,
      );
      expect(widget.getUserDrawingState().drawings[0]).toMatchObject({
        style: expect.objectContaining({ lineColor: '#ffffff' }),
      });

      expect(widget.setUserDrawingVisibility(false, { drawingId: 'line' })).toBe(false);
      expect(widget.setUserDrawingVisibility(false, { drawingId: 'line', includeLocked: true })).toBe(true);
      expect(widget.getUserDrawingState().drawings[0]).toMatchObject({ visible: false });
      expect(onChange).toHaveBeenCalled();
    });

    it('applies public global drawing visibility and lock actions through all drawing ids', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      widget.setUserDrawingState({
        ...widget.getUserDrawingState(),
        drawings: [
          {
            id: 'line',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            price: 50,
          },
          {
            id: 'locked-hidden',
            kind: 'verticalLine',
            paneId: 'main',
            visible: false,
            locked: true,
            createdAt: 2,
            updatedAt: 2,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            time: 20,
          },
        ],
      });

      expect(widget.hideAllUserDrawings()).toBe(true);
      expect(widget.getUserDrawingState().drawings.map((drawing) => [drawing.id, drawing.visible])).toEqual([
        ['line', false],
        ['locked-hidden', false],
      ]);
      expect(widget.hideAllUserDrawings()).toBe(false);

      expect(widget.showAllUserDrawings()).toBe(true);
      expect(widget.getUserDrawingState().drawings.map((drawing) => [drawing.id, drawing.visible])).toEqual([
        ['line', true],
        ['locked-hidden', true],
      ]);
      expect(widget.showAllUserDrawings()).toBe(false);

      expect(widget.lockAllUserDrawings()).toBe(true);
      expect(widget.getUserDrawingState().drawings.map((drawing) => [drawing.id, drawing.locked])).toEqual([
        ['line', true],
        ['locked-hidden', true],
      ]);
      expect(widget.lockAllUserDrawings()).toBe(false);

      expect(widget.unlockAllUserDrawings()).toBe(true);
      expect(widget.getUserDrawingState().drawings.map((drawing) => [drawing.id, drawing.locked])).toEqual([
        ['line', false],
        ['locked-hidden', false],
      ]);
      expect(widget.unlockAllUserDrawings()).toBe(false);

      expect(widget.clearUserDrawings()).toBe(true);
      expect(widget.hideAllUserDrawings()).toBe(false);
      expect(widget.showAllUserDrawings()).toBe(false);
      expect(widget.lockAllUserDrawings()).toBe(false);
      expect(widget.unlockAllUserDrawings()).toBe(false);
    });

    it('exposes object tree model, open callback, and shared action dispatch', () => {
      const datafeed = createMockDatafeed();
      const onOpenObjectTree = vi.fn();
      const onCommand = vi.fn<(event: UserDrawingCommandEvent) => void>();
      const widget = createWidget(datafeed, {
        onUserDrawingObjectTreeOpen: onOpenObjectTree,
        onUserDrawingCommand: onCommand,
      });
      widget.setUserDrawingState({
        ...widget.getUserDrawingState(),
        selection: { drawingId: 'line' },
        drawings: [
          {
            id: 'line',
            name: 'Breakout',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            price: 50,
          },
          {
            id: 'target',
            kind: 'rectangle',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 2,
            updatedAt: 2,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            points: [
              { time: 1, price: 45 },
              { time: 2, price: 55 },
            ],
          },
        ],
      });

      expect(
        widget.getUserDrawingObjectTreeModel().rows.map((row) => [row.drawingId, row.label, row.selected]),
      ).toEqual([
        ['target', 'Rectangle', false],
        ['line', 'Breakout', true],
      ]);

      const opened = widget.openUserDrawingObjectTree();
      expect(onOpenObjectTree).toHaveBeenCalledWith(opened);
      expect(opened.rows).toHaveLength(2);

      onOpenObjectTree.mockClear();
      const contextItems = (
        widget as unknown as {
          _handleUserDrawingContextMenu(
            point: { x: number; y: number },
            spacesByPaneId: ReadonlyMap<string, DrawingCoordinateSpace>,
          ): Array<{ text: string; click: () => void }>;
        }
      )._handleUserDrawingContextMenu({ x: 50, y: 50 }, new Map([['main', userDrawingSpace]]));
      contextItems.find((item) => item.text === 'Open drawing object tree')?.click();
      expect(onOpenObjectTree).toHaveBeenCalledWith(expect.objectContaining({ rows: expect.any(Array) }));

      const targetRow = widget.getUserDrawingObjectTreeModel().rows.find((row) => row.drawingId === 'target')!;
      const hideTargetAction = resolveUserDrawingObjectTreeRowDispatchAction(targetRow, 'hide');
      expect(hideTargetAction).toEqual({ type: 'hide', drawingIds: ['target'], includeLocked: true });
      onCommand.mockClear();
      expect(hideTargetAction && widget.dispatchUserDrawingObjectTreeAction(hideTargetAction)).toBe(true);
      expect(widget.getUserDrawingState().drawings).toEqual([
        expect.objectContaining({ id: 'line', visible: true }),
        expect.objectContaining({ id: 'target', visible: false }),
      ]);
      expect(widget.getUserDrawingState().selection).toEqual({ drawingId: 'line' });
      expect(onCommand).toHaveBeenCalledWith(
        expect.objectContaining({
          command: expect.objectContaining({
            type: 'setVisibility',
            visible: false,
            meta: { source: 'objectTree', affectedIds: ['target'] },
          }),
          source: 'objectTree',
        }),
      );

      onCommand.mockClear();
      expect(widget.dispatchUserDrawingObjectTreeAction({ type: 'lock', drawingIds: ['target'] })).toBe(true);
      expect(onCommand).toHaveBeenCalledWith(
        expect.objectContaining({
          command: expect.objectContaining({
            type: 'setLocked',
            locked: true,
            meta: { source: 'objectTree', affectedIds: ['target'] },
          }),
          source: 'objectTree',
        }),
      );
      const lockedTargetRow = widget.getUserDrawingObjectTreeModel().rows.find((row) => row.drawingId === 'target')!;
      const unlockTargetAction = resolveUserDrawingObjectTreeRowDispatchAction(lockedTargetRow, 'unlock');
      expect(unlockTargetAction).toEqual({ type: 'unlock', drawingIds: ['target'], includeLocked: true });
      onCommand.mockClear();
      expect(unlockTargetAction && widget.dispatchUserDrawingObjectTreeAction(unlockTargetAction)).toBe(true);
      expect(widget.getUserDrawingState().drawings.find((drawing) => drawing.id === 'target')).toMatchObject({
        locked: false,
      });
      expect(onCommand).toHaveBeenCalledWith(
        expect.objectContaining({
          command: expect.objectContaining({
            type: 'setLocked',
            locked: false,
            meta: { source: 'objectTree', affectedIds: ['target'] },
          }),
          source: 'objectTree',
        }),
      );

      expect(widget.dispatchUserDrawingObjectTreeAction({ type: 'select', drawingId: 'target', additive: true })).toBe(
        true,
      );
      const selectedHideAction = resolveUserDrawingObjectTreeSelectionDispatchAction(
        widget.getUserDrawingObjectTreeModel(),
        'hide',
      );
      expect(selectedHideAction).toEqual({
        type: 'hide',
        drawingIds: ['line', 'target'],
        includeLocked: true,
      });
      expect(selectedHideAction && widget.dispatchUserDrawingObjectTreeAction(selectedHideAction)).toBe(true);
      expect(widget.getUserDrawingState().drawings.map((drawing) => [drawing.id, drawing.visible])).toEqual([
        ['line', false],
        ['target', false],
      ]);

      const renameTargetAction = resolveUserDrawingObjectTreeDrawingDispatchAction(
        widget.getUserDrawingObjectTreeModel(),
        'target',
        'rename',
        { name: 'Range box' },
      );
      expect(renameTargetAction).toEqual({
        type: 'rename',
        drawingId: 'target',
        name: 'Range box',
        includeLocked: undefined,
      });
      onCommand.mockClear();
      expect(renameTargetAction && widget.dispatchUserDrawingObjectTreeAction(renameTargetAction)).toBe(true);
      expect(widget.getUserDrawingObjectTreeModel().rows[0]).toMatchObject({
        drawingId: 'target',
        label: 'Range box',
        customName: 'Range box',
      });
      expect(onCommand).toHaveBeenCalledWith(
        expect.objectContaining({
          command: expect.objectContaining({
            type: 'setName',
            drawingId: 'target',
            name: 'Range box',
            meta: { source: 'objectTree', affectedIds: ['target'] },
          }),
          source: 'objectTree',
        }),
      );

      expect(widget.dispatchUserDrawingObjectTreeAction({ type: 'duplicate', drawingIds: ['line'] })).toBe(true);
      expect(widget.getUserDrawingState()).toMatchObject({
        selection: { drawingId: 'drawing_1' },
        drawings: [
          expect.objectContaining({ id: 'line', name: 'Breakout' }),
          expect.objectContaining({ id: 'drawing_1', name: 'Breakout' }),
          expect.objectContaining({ id: 'target', name: 'Range box' }),
        ],
      });
    });

    it('opens the built-in web object tree panel when no app-owned callback is provided', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      const testWidget = widget as unknown as { _isHovered: boolean };
      widget.setUserDrawingState({
        ...widget.getUserDrawingState(),
        selection: { drawingId: 'line' },
        drawings: [
          {
            id: 'line',
            name: 'Breakout',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            price: 50,
          },
          {
            id: 'target',
            kind: 'rectangle',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 2,
            updatedAt: 2,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            points: [
              { time: 1, price: 45 },
              { time: 2, price: 55 },
            ],
          },
        ],
      });

      widget.openUserDrawingObjectTree();

      let panel = document.querySelector<HTMLElement>('[aria-label="Drawing object tree"]');
      expect(panel).not.toBeNull();
      expect(panel?.textContent).toContain('Drawings (2)');
      const rectangleRow = panel?.querySelector<HTMLElement>('[aria-label="Select Rectangle"]');
      expect(rectangleRow?.getAttribute('aria-pressed')).toBe('false');

      const onChartMouseDown = vi.fn();
      const onChartMouseUp = vi.fn();
      const onChartClick = vi.fn();
      const onChartContextMenu = vi.fn();
      document.body.addEventListener('mousedown', onChartMouseDown);
      document.body.addEventListener('mouseup', onChartMouseUp);
      document.body.addEventListener('click', onChartClick);
      document.body.addEventListener('contextmenu', onChartContextMenu);
      try {
        panel?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        panel?.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        panel?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        panel?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
        expect(onChartMouseDown).not.toHaveBeenCalled();
        expect(onChartMouseUp).not.toHaveBeenCalled();
        expect(onChartClick).not.toHaveBeenCalled();
        expect(onChartContextMenu).not.toHaveBeenCalled();
      } finally {
        document.body.removeEventListener('mousedown', onChartMouseDown);
        document.body.removeEventListener('mouseup', onChartMouseUp);
        document.body.removeEventListener('click', onChartClick);
        document.body.removeEventListener('contextmenu', onChartContextMenu);
      }

      rectangleRow?.click();
      expect(widget.getUserDrawingState().selection).toEqual({ drawingId: 'target' });
      expect(panel?.querySelector<HTMLElement>('[aria-label="Select Rectangle"]')?.getAttribute('aria-pressed')).toBe(
        'true',
      );
      panel?.querySelector<HTMLButtonElement>('[aria-label="Rename drawing"]')?.click();
      const renameInput = panel?.querySelector<HTMLInputElement>('[aria-label="Rename Rectangle"]');
      expect(renameInput).not.toBeNull();
      renameInput!.value = 'Range box';
      renameInput!.dispatchEvent(new Event('input', { bubbles: true }));
      panel?.querySelector<HTMLButtonElement>('[aria-label="Save drawing name"]')?.click();
      expect(widget.getUserDrawingState().drawings.find((drawing) => drawing.id === 'target')).toMatchObject({
        name: 'Range box',
      });
      expect(panel?.textContent).toContain('Range box');

      testWidget._isHovered = true;
      const escape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
      document.dispatchEvent(escape);

      expect(escape.defaultPrevented).toBe(true);
      expect(document.querySelector('[aria-label="Drawing object tree"]')).toBeNull();
      expect(widget.getUserDrawingState().selection).toEqual({ drawingId: 'target' });
      testWidget._isHovered = false;

      widget.openUserDrawingObjectTree();
      panel = document.querySelector<HTMLElement>('[aria-label="Drawing object tree"]');
      panel?.querySelector<HTMLButtonElement>('[aria-label="Hide drawing"]')?.click();
      expect(widget.getUserDrawingState().drawings.find((drawing) => drawing.id === 'target')).toMatchObject({
        visible: false,
      });
      expect(panel?.textContent).toContain('hidden');
      panel?.querySelector<HTMLButtonElement>('[aria-label="Send drawing to back"]')?.click();
      expect(widget.getUserDrawingState().drawings.map((drawing) => drawing.id)).toEqual(['target', 'line']);
      expect(panel?.textContent).toContain('Back');
      panel = document.querySelector<HTMLElement>('[aria-label="Drawing object tree"]');
      const bringToFrontButtons = panel?.querySelectorAll<HTMLButtonElement>('[aria-label="Bring drawing to front"]');
      bringToFrontButtons?.[bringToFrontButtons.length - 1]?.click();
      expect(widget.getUserDrawingState().drawings.map((drawing) => drawing.id)).toEqual(['line', 'target']);

      panel?.querySelector<HTMLButtonElement>('[aria-label="Close drawing object tree"]')?.click();
      expect(document.querySelector('[aria-label="Drawing object tree"]')).toBeNull();
      widget.remove();
    });

    it('exposes selected drawing properties intent and open callback', () => {
      const datafeed = createMockDatafeed();
      const onOpenProperties = vi.fn();
      const widget = createWidget(datafeed, { onUserDrawingPropertiesOpen: onOpenProperties });
      widget.setUserDrawingState({
        ...widget.getUserDrawingState(),
        selection: { drawingId: 'line' },
        drawings: [
          {
            id: 'line',
            name: 'Breakout',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            price: 50,
          },
          {
            id: 'target',
            kind: 'rectangle',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 2,
            updatedAt: 2,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            points: [
              { time: 1, price: 45 },
              { time: 2, price: 55 },
            ],
          },
          {
            id: 'locked',
            kind: 'rectangle',
            paneId: 'main',
            visible: true,
            locked: true,
            createdAt: 3,
            updatedAt: 3,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            points: [
              { time: 1, price: 45 },
              { time: 2, price: 55 },
            ],
          },
        ],
      });

      expect(widget.getUserDrawingPropertiesIntent()).toMatchObject({
        type: 'properties',
        drawingId: 'line',
        selected: true,
        editable: true,
        drawing: expect.objectContaining({ id: 'line', kind: 'horizontalLine' }),
      });
      expect(widget.getUserDrawingPropertiesIntent('locked')).toMatchObject({
        drawingId: 'locked',
        selected: false,
        editable: false,
        drawing: expect.objectContaining({ id: 'locked', kind: 'rectangle' }),
      });
      expect(widget.getUserDrawingPropertiesIntent('missing')).toBeNull();
      expect(widget.getUserDrawingPropertiesSurface().drawing).toMatchObject({ id: 'line', kind: 'horizontalLine' });
      expect(widget.getUserDrawingPropertiesSurface().groups.map((group) => group.id)).toEqual(['line']);
      expect(widget.getUserDrawingPropertiesSurface('locked')).toMatchObject({
        drawing: { id: 'locked', kind: 'rectangle' },
        editable: false,
      });
      expect(
        widget
          .getUserDrawingPropertiesSurface('locked')
          .groups.flatMap((group) => group.controls)
          .every((control) => control.enabled === false),
      ).toBe(true);
      expect(
        widget.dispatchUserDrawingPropertiesSurfaceCommand(
          { type: 'updateStyle', style: { lineColor: '#38bdf8' } },
          { drawingId: 'line' },
        ),
      ).toBe(true);
      expect(widget.getUserDrawingState().drawings.find((drawing) => drawing.id === 'line')?.style.lineColor).toBe(
        '#38bdf8',
      );

      const opened = widget.openUserDrawingProperties('locked');
      expect(onOpenProperties).toHaveBeenCalledWith(opened);
      expect(opened).toMatchObject({ drawingId: 'locked', editable: false });
      widget.remove();
    });

    it('opens the built-in web properties panel when no app-owned callback is provided', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      const testWidget = widget as unknown as { _isHovered: boolean };
      widget.setUserDrawingState({
        ...widget.getUserDrawingState(),
        selection: { drawingId: 'line' },
        drawings: [
          {
            id: 'line',
            name: 'Breakout',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            price: 50,
          },
          {
            id: 'target',
            kind: 'rectangle',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 2,
            updatedAt: 2,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            points: [
              { time: 1, price: 45 },
              { time: 2, price: 55 },
            ],
          },
          {
            id: 'locked',
            kind: 'rectangle',
            paneId: 'main',
            visible: true,
            locked: true,
            createdAt: 3,
            updatedAt: 3,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            points: [
              { time: 1, price: 45 },
              { time: 2, price: 55 },
            ],
          },
          {
            id: 'marker',
            kind: 'highlighter',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 4,
            updatedAt: 4,
            style: {
              lineColor: '#f5c542',
              lineWidth: 8,
              lineStyle: 'solid',
              opacity: 0.35,
            },
            points: [
              { time: 1, price: 45 },
              { time: 2, price: 55 },
              { time: 3, price: 50 },
            ],
          },
        ],
      });

      widget.openUserDrawingProperties();

      let panel = document.querySelector<HTMLElement>('[aria-label="Drawing properties"]');
      expect(panel).not.toBeNull();
      expect(panel?.textContent).toContain('Horizontal line properties');
      expect(panel?.parentElement).toBe(widgetUiOverlayRoot(widget));
      panel?.querySelector<HTMLButtonElement>('[aria-label="Blue line color"]')?.click();
      expect(widget.getUserDrawingState().drawings.find((drawing) => drawing.id === 'line')?.style.lineColor).toBe(
        '#38bdf8',
      );

      testWidget._isHovered = true;
      const escape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
      document.dispatchEvent(escape);

      expect(escape.defaultPrevented).toBe(true);
      expect(document.querySelector('[aria-label="Drawing properties"]')).toBeNull();
      expect(widget.getUserDrawingState().selection).toEqual({ drawingId: 'line' });
      testWidget._isHovered = false;

      widget.openUserDrawingProperties('target');
      panel = document.querySelector<HTMLElement>('[aria-label="Drawing properties"]');
      panel?.querySelector<HTMLButtonElement>('[aria-label="Blue line color"]')?.click();
      expect(widget.getUserDrawingState().drawings.find((drawing) => drawing.id === 'target')?.style.lineColor).toBe(
        '#38bdf8',
      );
      expect(widget.getUserDrawingState().drawings.find((drawing) => drawing.id === 'line')?.style.lineColor).toBe(
        '#38bdf8',
      );

      widget.openUserDrawingProperties('marker');
      panel = document.querySelector<HTMLElement>('[aria-label="Drawing properties"]');
      expect(panel?.textContent).toContain('Stroke');
      expect(
        panel
          ?.querySelector<HTMLButtonElement>('[aria-label="Medium highlighter stroke width"]')
          ?.getAttribute('aria-pressed'),
      ).toBe('true');
      panel?.querySelector<HTMLButtonElement>('[aria-label="Extra wide highlighter stroke width"]')?.click();
      expect(widget.getUserDrawingState().drawings.find((drawing) => drawing.id === 'marker')?.style.lineWidth).toBe(
        28,
      );

      widget.openUserDrawingProperties('locked');
      panel = document.querySelector<HTMLElement>('[aria-label="Drawing properties"]');
      const lockedLineColor = panel?.querySelector<HTMLButtonElement>('[aria-label="Blue line color"]');
      expect(lockedLineColor?.getAttribute('aria-disabled')).toBe('true');
      lockedLineColor?.click();
      expect(widget.getUserDrawingState().drawings.find((drawing) => drawing.id === 'locked')?.style.lineColor).toBe(
        '#f5c542',
      );

      panel?.querySelector<HTMLButtonElement>('[aria-label="Close drawing properties"]')?.click();
      expect(document.querySelector('[aria-label="Drawing properties"]')).toBeNull();
      widget.remove();
    });

    it('defines public drawing API failure returns for unavailable targets and callbacks', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      widget.setUserDrawingState({
        ...widget.getUserDrawingState(),
        selection: { drawingId: 'locked' },
        drawings: [
          {
            id: 'locked',
            kind: 'textLabel',
            paneId: 'main',
            visible: true,
            locked: true,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            point: { time: 1, price: 50 },
            text: 'Locked label',
            textAlign: 'center',
          },
        ],
      });

      expect(widget.deleteUserDrawing('missing')).toBe(false);
      expect(widget.duplicateUserDrawing('missing')).toBe(false);
      expect(widget.reorderUserDrawings('bringToFront', { drawingId: 'missing' })).toBe(false);
      expect(widget.updateUserDrawingStyle({ lineColor: '#ffffff' }, { drawingId: 'locked' })).toBe(false);
      expect(widget.beginUserDrawingTextEdit('locked')).toBe(false);
      expect(widget.beginUserDrawingTextEdit()).toBe(false);

      expect(() => widget.openUserDrawingObjectTree()).not.toThrow();
      expect(widget.openUserDrawingObjectTree().rows).toHaveLength(1);
      expect(widget.openUserDrawingProperties('missing')).toBeNull();
      expect(widget.getUserDrawingPropertiesIntent('missing')).toBeNull();
      expect(
        widget.updateUserDrawingStyle({ lineColor: '#ffffff' }, { drawingId: 'locked', includeLocked: true }),
      ).toBe(true);
    });

    it('applies public image source commands through the widget state owner', () => {
      const datafeed = createMockDatafeed();
      const onChange = vi.fn();
      const widget = createWidget(datafeed, { onUserDrawingStateChange: onChange });
      widget.setUserDrawingState({
        ...widget.getUserDrawingState(),
        selection: { drawingId: 'image' },
        drawings: [
          {
            id: 'image',
            kind: 'image',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            points: [
              { time: 40, price: 40 },
              { time: 60, price: 60 },
            ],
            src: '',
            alt: 'Image',
          },
        ],
      });

      expect(widget.setUserDrawingImageSource({ src: 'https://example.test/chart.png', alt: 'Chart snapshot' })).toBe(
        true,
      );
      expect(widget.getUserDrawingState().drawings[0]).toMatchObject({
        src: 'https://example.test/chart.png',
        alt: 'Chart snapshot',
      });
      expect(widget.setUserDrawingImageSource({ src: 'https://example.test/chart.png' })).toBe(false);
      expect(onChange).toHaveBeenCalled();
    });

    it('applies public table cell commands through the widget state owner', () => {
      const datafeed = createMockDatafeed();
      const onChange = vi.fn();
      const widget = createWidget(datafeed, { onUserDrawingStateChange: onChange });
      widget.setUserDrawingState({
        ...widget.getUserDrawingState(),
        selection: { drawingId: 'table' },
        drawings: [
          {
            id: 'table',
            kind: 'table',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            point: { time: 50, price: 50 },
            textAlign: 'left',
            cells: [['Metric', 'Value']],
          },
        ],
      });

      expect(
        widget.setUserDrawingTableCells([
          ['Metric', 'Value'],
          ['Price', 101.25],
        ]),
      ).toBe(true);
      expect(widget.getUserDrawingState().drawings[0]).toMatchObject({
        cells: [
          ['Metric', 'Value'],
          ['Price', '101.25'],
        ],
      });
      expect(
        widget.setUserDrawingTableCells([
          ['Metric', 'Value'],
          ['Price', '101.25'],
        ]),
      ).toBe(false);
      expect(widget.setUserDrawingTableCell(1, 1, 102.5)).toBe(true);
      expect(widget.getUserDrawingState().drawings[0]).toMatchObject({
        cells: [
          ['Metric', 'Value'],
          ['Price', '102.5'],
        ],
      });
      expect(widget.setUserDrawingTableCell(1, 1, '102.5')).toBe(false);
      expect(widget.setUserDrawingTableDimensions(3, 3)).toBe(true);
      expect(widget.getUserDrawingState().drawings[0]).toMatchObject({
        cells: [
          ['Metric', 'Value', ''],
          ['Price', '102.5', ''],
          ['', '', ''],
        ],
      });
      expect(widget.setUserDrawingTableDimensions(3, 3)).toBe(false);
      expect(widget.insertUserDrawingTableRow(1, ['Volume', 10_000, 'Spot'])).toBe(true);
      expect(widget.deleteUserDrawingTableColumn(2)).toBe(true);
      expect(widget.insertUserDrawingTableColumn(1, ['Type', 'Total', 'Spot'])).toBe(true);
      expect(widget.deleteUserDrawingTableRow(3)).toBe(true);
      expect(widget.getUserDrawingState().drawings[0]).toMatchObject({
        cells: [
          ['Metric', 'Type', 'Value'],
          ['Volume', 'Total', '10000'],
          ['Price', 'Spot', '102.5'],
        ],
      });
      expect(widget.deleteUserDrawingTableRow(10)).toBe(false);
      expect(widget.insertUserDrawingTableColumn(Number.NaN)).toBe(false);
      expect(onChange).toHaveBeenCalled();
    });

    it('applies public text drawing edit commands through the widget state owner', () => {
      const datafeed = createMockDatafeed();
      const onChange = vi.fn();
      const widget = createWidget(datafeed, { onUserDrawingStateChange: onChange });
      widget.setUserDrawingState({
        ...widget.getUserDrawingState(),
        drawings: [
          {
            id: 'label',
            kind: 'textLabel',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            point: { time: 50, price: 50 },
            text: 'Note',
            textAlign: 'center',
          },
        ],
      });

      expect(widget.beginUserDrawingTextEdit('label')).toBe(true);
      expect(widget.getUserDrawingState().textEdit).toMatchObject({
        drawingId: 'label',
        value: 'Note',
      });

      expect(widget.updateUserDrawingTextEdit('Updated')).toBe(true);
      expect(widget.commitUserDrawingTextEdit()).toBe(true);
      expect(widget.getUserDrawingState().textEdit).toBeNull();
      expect(widget.getUserDrawingState().drawings[0]).toMatchObject({
        id: 'label',
        text: 'Updated',
      });

      expect(widget.setUserDrawingText('label', 'Direct')).toBe(true);
      expect(widget.getUserDrawingState().drawings[0]).toMatchObject({ text: 'Direct' });
      expect(widget.setUserDrawingTextContent('Selected direct')).toBe(true);
      expect(widget.getUserDrawingState().drawings[0]).toMatchObject({ text: 'Selected direct' });
      expect(widget.setUserDrawingTextContent('Selected direct')).toBe(false);

      expect(widget.beginUserDrawingTextEdit('label')).toBe(true);
      expect(widget.updateUserDrawingTextEdit('Draft')).toBe(true);
      expect(widget.cancelUserDrawingTextEdit()).toBe(true);
      expect(widget.getUserDrawingState().drawings[0]).toMatchObject({ text: 'Selected direct' });

      const contextItems = (
        widget as unknown as {
          _handleUserDrawingContextMenu(
            point: { x: number; y: number },
            spacesByPaneId: ReadonlyMap<string, DrawingCoordinateSpace>,
          ): Array<{ text: string; click: () => void }>;
        }
      )._handleUserDrawingContextMenu({ x: 50, y: 50 }, new Map([['main', userDrawingSpace]]));
      contextItems.find((item) => item.text === 'Edit drawing text')?.click();
      expect(widget.getUserDrawingState().textEdit).toMatchObject({ drawingId: 'label', value: 'Selected direct' });
      expect(widget.cancelUserDrawingTextEdit()).toBe(true);
      expect(onChange).toHaveBeenCalled();
    });

    it('opens text editing on text-label double-click instead of maximizing the pane', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      widget.setUserDrawingState({
        ...widget.getUserDrawingState(),
        activeTool: 'select',
        drawings: [
          {
            id: 'label',
            kind: 'textLabel',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            point: { time: 50, price: 50 },
            text: 'Note',
            textAlign: 'center',
          },
        ],
      });
      const testWidget = widget as unknown as {
        _paneManager: { toggleMaximizePane: ReturnType<typeof vi.fn> };
        _handlePaneDoubleClick(
          paneId: string,
          point: { x: number; y: number },
          spacesByPaneId: ReadonlyMap<string, DrawingCoordinateSpace>,
        ): void;
      };
      testWidget._paneManager.toggleMaximizePane = vi.fn();

      testWidget._handlePaneDoubleClick('main', { x: 50, y: 50 }, new Map([['main', userDrawingSpace]]));

      expect(widget.getUserDrawingState().textEdit).toMatchObject({
        drawingId: 'label',
        value: 'Note',
      });
      expect(testWidget._paneManager.toggleMaximizePane).not.toHaveBeenCalled();

      widget.cancelUserDrawingTextEdit();
      testWidget._handlePaneDoubleClick('main', { x: 95, y: 5 }, new Map([['main', userDrawingSpace]]));

      expect(testWidget._paneManager.toggleMaximizePane).toHaveBeenCalledWith('main');

      widget.setUserDrawingState({
        ...widget.getUserDrawingState(),
        selection: null,
        textEdit: null,
        drawings: [{ ...widget.getUserDrawingState().drawings[0]!, locked: true }],
      });
      testWidget._paneManager.toggleMaximizePane.mockClear();
      testWidget._handlePaneDoubleClick('main', { x: 50, y: 50 }, new Map([['main', userDrawingSpace]]));

      expect(widget.getUserDrawingState().textEdit).toBeNull();
      expect(testWidget._paneManager.toggleMaximizePane).toHaveBeenCalledWith('main');
    });

    it('does not record cancelled web click placements in drawing undo history', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      const testWidget = widget as unknown as {
        _handleUserDrawingInput(point: { paneId: string; anchor: { time: number; price: number } }): boolean;
      };
      widget.setActiveUserDrawingTool('rectangle');

      expect(
        testWidget._handleUserDrawingInput({
          paneId: 'main',
          anchor: { time: 1_000, price: 100 },
        }),
      ).toBe(true);
      expect(widget.getUserDrawingState().draft).toMatchObject({
        tool: 'rectangle',
        anchors: [{ time: 1_000, price: 100 }],
      });
      expect(widget.canUndoUserDrawingCommand()).toBe(false);

      widget.cancelUserDrawingDraft();

      expect(widget.getUserDrawingState().drawings).toEqual([]);
      expect(widget.getUserDrawingState().draft).toBeNull();
      expect(widget.canUndoUserDrawingCommand()).toBe(false);
    });

    it('deletes the selected drawing from keyboard delete shortcuts only while chart owns input', () => {
      const datafeed = createMockDatafeed();
      const container = document.createElement('div');
      const input = document.createElement('input');
      const button = document.createElement('button');
      const onChange = vi.fn();
      container.appendChild(input);
      container.appendChild(button);
      const widget = createWidget(datafeed, { container, onUserDrawingStateChange: onChange });
      const testWidget = widget as unknown as { _isHovered: boolean };
      widget.setUserDrawingState({
        ...widget.getUserDrawingState(),
        selection: { drawingId: 'h' },
        drawings: [
          {
            id: 'h',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            price: 50,
          },
        ],
      });

      testWidget._isHovered = true;
      const inputDelete = new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true });
      input.dispatchEvent(inputDelete);

      expect(widget.getUserDrawingState().drawings.map((drawing) => drawing.id)).toEqual(['h']);
      expect(inputDelete.defaultPrevented).toBe(false);

      const modifiedDelete = new KeyboardEvent('keydown', { key: 'Backspace', metaKey: true, cancelable: true });
      document.dispatchEvent(modifiedDelete);

      expect(widget.getUserDrawingState().drawings.map((drawing) => drawing.id)).toEqual(['h']);
      expect(modifiedDelete.defaultPrevented).toBe(false);

      const buttonDelete = new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true });
      button.dispatchEvent(buttonDelete);

      expect(widget.getUserDrawingState().drawings.map((drawing) => drawing.id)).toEqual(['h']);
      expect(buttonDelete.defaultPrevented).toBe(false);

      expect(widget.dispatchUserDrawingKeyboardAction({ key: 'Delete', focusOwner: 'textInput' })).toBe(false);
      expect(widget.dispatchUserDrawingKeyboardAction({ key: 'Delete', focusOwner: 'appControl' })).toBe(false);
      expect(widget.getUserDrawingState().drawings.map((drawing) => drawing.id)).toEqual(['h']);

      const chartDelete = new KeyboardEvent('keydown', { key: 'Backspace', cancelable: true });
      document.dispatchEvent(chartDelete);

      expect(widget.getUserDrawingState().drawings).toEqual([]);
      expect(widget.getUserDrawingState().selection).toBeNull();
      expect(chartDelete.defaultPrevented).toBe(true);
      expect(widget.canUndoUserDrawingCommand()).toBe(true);

      expect(widget.undoUserDrawingCommand()).toBe(true);
      expect(widget.getUserDrawingState().drawings.map((drawing) => drawing.id)).toEqual(['h']);

      widget.remove();
    });

    it('does not capture drawing shortcuts from textarea, select, or contenteditable targets', () => {
      const datafeed = createMockDatafeed();
      const container = document.createElement('div');
      const textarea = document.createElement('textarea');
      const select = document.createElement('select');
      const option = document.createElement('option');
      const editable = document.createElement('div');
      const onChange = vi.fn();
      option.value = 'one';
      option.textContent = 'One';
      select.appendChild(option);
      editable.contentEditable = 'true';
      container.appendChild(textarea);
      container.appendChild(select);
      container.appendChild(editable);
      const widget = createWidget(datafeed, { container, onUserDrawingStateChange: onChange });
      const testWidget = widget as unknown as { _isHovered: boolean };
      widget.setUserDrawingState({
        ...widget.getUserDrawingState(),
        selection: { drawingId: 'h' },
        drawings: [
          {
            id: 'h',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            price: 50,
          },
        ],
      });

      testWidget._isHovered = true;
      for (const target of [textarea, select, editable]) {
        const event = new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true });
        target.dispatchEvent(event);

        expect(widget.getUserDrawingState().drawings.map((drawing) => drawing.id)).toEqual(['h']);
        expect(event.defaultPrevented).toBe(false);
      }
      expect(widget.canUndoUserDrawingCommand()).toBe(false);
      expect(onChange).toHaveBeenCalledTimes(1);

      const chartDelete = new KeyboardEvent('keydown', { key: 'Delete', cancelable: true });
      document.dispatchEvent(chartDelete);

      expect(widget.getUserDrawingState().drawings).toEqual([]);
      expect(chartDelete.defaultPrevented).toBe(true);
      expect(widget.canUndoUserDrawingCommand()).toBe(true);

      widget.remove();
    });

    it('clears selected drawing actions with Escape while chart owns keyboard input', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      const testWidget = widget as unknown as { _isHovered: boolean };
      widget.setUserDrawingState({
        ...widget.getUserDrawingState(),
        activeTool: 'select',
        selection: { drawingId: 'h' },
        drawings: [
          {
            id: 'h',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            price: 50,
          },
        ],
      });
      testWidget._isHovered = true;

      const escape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
      document.dispatchEvent(escape);

      expect(widget.getUserDrawingState().selection).toBeNull();
      expect(widget.getUserDrawingState().drawings.map((drawing) => drawing.id)).toEqual(['h']);
      expect(widget.canUndoUserDrawingCommand()).toBe(false);
      expect(escape.defaultPrevented).toBe(true);

      widget.remove();
    });

    it('undoes and redoes drawing commands from keyboard shortcuts while chart owns input', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      const testWidget = widget as unknown as { _isHovered: boolean };
      widget.setUserDrawingState({
        ...widget.getUserDrawingState(),
        selection: { drawingId: 'h' },
        drawings: [
          {
            id: 'h',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            price: 50,
          },
        ],
      });

      testWidget._isHovered = true;
      expect(widget.deleteSelectedUserDrawing()).toBe(true);
      expect(widget.canUndoUserDrawingCommand()).toBe(true);
      expect(widget.getUserDrawingState().drawings).toEqual([]);

      const undo = new KeyboardEvent('keydown', { key: 'z', metaKey: true, cancelable: true });
      document.dispatchEvent(undo);

      expect(undo.defaultPrevented).toBe(true);
      expect(widget.getUserDrawingState().drawings.map((drawing) => drawing.id)).toEqual(['h']);
      expect(widget.canRedoUserDrawingCommand()).toBe(true);

      const redo = new KeyboardEvent('keydown', { key: 'Z', metaKey: true, shiftKey: true, cancelable: true });
      document.dispatchEvent(redo);

      expect(redo.defaultPrevented).toBe(true);
      expect(widget.getUserDrawingState().drawings).toEqual([]);

      widget.remove();
    });

    it('clears redo when a new web drawing command lands after undo', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      widget.setUserDrawingState({
        ...widget.getUserDrawingState(),
        selection: { drawingId: 'h' },
        drawings: [
          {
            id: 'h',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            price: 50,
          },
        ],
      });

      expect(widget.duplicateSelectedUserDrawing()).toBe(true);
      expect(widget.getUserDrawingState().drawings.map((drawing) => drawing.id)).toEqual(['h', 'drawing_1']);
      expect(widget.undoUserDrawingCommand()).toBe(true);
      expect(widget.getUserDrawingState().drawings.map((drawing) => drawing.id)).toEqual(['h']);
      expect(widget.canRedoUserDrawingCommand()).toBe(true);

      expect(widget.duplicateSelectedUserDrawing()).toBe(true);
      expect(widget.getUserDrawingState().drawings.map((drawing) => drawing.id)).toEqual(['h', 'drawing_2']);
      expect(widget.canRedoUserDrawingCommand()).toBe(false);
      expect(widget.redoUserDrawingCommand()).toBe(false);
      expect(widget.getUserDrawingState().drawings.map((drawing) => drawing.id)).toEqual(['h', 'drawing_2']);

      widget.remove();
    });

    it('copies and pastes selected drawings from keyboard shortcuts while chart owns input', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      const testWidget = widget as unknown as { _isHovered: boolean };
      widget.setUserDrawingState({
        ...widget.getUserDrawingState(),
        selection: { drawingId: 'h' },
        drawings: [
          {
            id: 'h',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            price: 50,
          },
        ],
      });

      testWidget._isHovered = true;
      const pasteWithoutClipboard = new KeyboardEvent('keydown', { key: 'v', metaKey: true, cancelable: true });
      document.dispatchEvent(pasteWithoutClipboard);

      expect(pasteWithoutClipboard.defaultPrevented).toBe(false);
      expect(widget.getUserDrawingState().drawings.map((drawing) => drawing.id)).toEqual(['h']);

      const copy = new KeyboardEvent('keydown', { key: 'c', metaKey: true, cancelable: true });
      document.dispatchEvent(copy);

      expect(copy.defaultPrevented).toBe(true);
      expect(widget.canUndoUserDrawingCommand()).toBe(false);

      const paste = new KeyboardEvent('keydown', { key: 'v', metaKey: true, cancelable: true });
      document.dispatchEvent(paste);

      expect(paste.defaultPrevented).toBe(true);
      expect(widget.getUserDrawingState().drawings.map((drawing) => drawing.id)).toEqual(['h', 'drawing_1']);
      expect(widget.getUserDrawingState().selection).toEqual({ drawingId: 'drawing_1' });
      expect(widget.canUndoUserDrawingCommand()).toBe(true);

      expect(widget.undoUserDrawingCommand()).toBe(true);
      expect(widget.getUserDrawingState().drawings.map((drawing) => drawing.id)).toEqual(['h']);

      widget.remove();
    });

    it('duplicates selected drawings from keyboard shortcuts while chart owns input', () => {
      const datafeed = createMockDatafeed();
      const container = document.createElement('div');
      const input = document.createElement('input');
      container.appendChild(input);
      const widget = createWidget(datafeed, { container });
      const testWidget = widget as unknown as { _isHovered: boolean };
      widget.setUserDrawingState({
        ...widget.getUserDrawingState(),
        selection: { drawingId: 'h' },
        drawings: [
          {
            id: 'h',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            price: 50,
          },
        ],
      });

      testWidget._isHovered = true;
      const inputDuplicate = new KeyboardEvent('keydown', { key: 'd', metaKey: true, bubbles: true, cancelable: true });
      input.dispatchEvent(inputDuplicate);

      expect(inputDuplicate.defaultPrevented).toBe(false);
      expect(widget.getUserDrawingState().drawings.map((drawing) => drawing.id)).toEqual(['h']);

      const chartDuplicate = new KeyboardEvent('keydown', { key: 'd', metaKey: true, cancelable: true });
      document.dispatchEvent(chartDuplicate);

      expect(chartDuplicate.defaultPrevented).toBe(true);
      expect(widget.getUserDrawingState().drawings.map((drawing) => drawing.id)).toEqual(['h', 'drawing_1']);
      expect(widget.getUserDrawingState().selection).toEqual({ drawingId: 'drawing_1' });
      expect(widget.canUndoUserDrawingCommand()).toBe(true);

      expect(widget.undoUserDrawingCommand()).toBe(true);
      expect(widget.getUserDrawingState().drawings.map((drawing) => drawing.id)).toEqual(['h']);

      widget.remove();
    });

    it('selects all drawings from keyboard shortcuts while chart owns input', () => {
      const datafeed = createMockDatafeed();
      const container = document.createElement('div');
      const input = document.createElement('input');
      container.appendChild(input);
      const widget = createWidget(datafeed, { container });
      const testWidget = widget as unknown as { _isHovered: boolean };
      widget.setUserDrawingState({
        ...widget.getUserDrawingState(),
        selection: null,
        drawings: [
          {
            id: 'h',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            price: 50,
          },
          {
            id: 'v',
            kind: 'verticalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            time: 20,
          },
        ],
      });

      testWidget._isHovered = true;
      const inputSelectAll = new KeyboardEvent('keydown', { key: 'a', metaKey: true, bubbles: true, cancelable: true });
      input.dispatchEvent(inputSelectAll);

      expect(inputSelectAll.defaultPrevented).toBe(false);
      expect(widget.getUserDrawingState().selection).toBeNull();

      const chartSelectAll = new KeyboardEvent('keydown', { key: 'a', metaKey: true, cancelable: true });
      document.dispatchEvent(chartSelectAll);

      expect(chartSelectAll.defaultPrevented).toBe(true);
      expect(widget.getUserDrawingState().selection).toEqual({ drawingId: 'h', drawingIds: ['h', 'v'] });
      expect(widget.canUndoUserDrawingCommand()).toBe(false);

      widget.remove();
    });

    it('nudges selected drawings from arrow keys while chart owns input', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      const testWidget = widget as unknown as {
        _isHovered: boolean;
        _ui?: {
          getChartCore?: () => {
            getUserDrawingSpacesForCurrentViewport: () => Map<string, DrawingCoordinateSpace>;
          };
        };
      };
      testWidget._ui!.getChartCore = () => ({
        getUserDrawingSpacesForCurrentViewport: () => new Map([['main', userDrawingSpace]]),
      });
      widget.setUserDrawingState({
        ...widget.getUserDrawingState(),
        selection: { drawingId: 'line' },
        drawings: [
          {
            id: 'line',
            kind: 'trendLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            points: [
              { time: 10, price: 20 },
              { time: 20, price: 40 },
            ],
            extend: 'none',
          },
        ],
      });

      testWidget._isHovered = true;
      const nudge = new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true });
      document.dispatchEvent(nudge);

      const [moved] = widget.getUserDrawingState().drawings;
      expect(nudge.defaultPrevented).toBe(true);
      expect(moved).toMatchObject({
        id: 'line',
        kind: 'trendLine',
        points: [
          { time: 11, price: 20 },
          { time: 21, price: 40 },
        ],
      });
      expect(widget.canUndoUserDrawingCommand()).toBe(true);

      expect(widget.undoUserDrawingCommand()).toBe(true);
      expect(widget.getUserDrawingState().drawings[0]).toMatchObject({
        id: 'line',
        kind: 'trendLine',
        points: [
          { time: 10, price: 20 },
          { time: 20, price: 40 },
        ],
      });

      widget.remove();
    });

    it('clears drawing command history when user drawing state is externally replaced', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      widget.setUserDrawingState({
        ...widget.getUserDrawingState(),
        selection: { drawingId: 'h' },
        drawings: [
          {
            id: 'h',
            kind: 'horizontalLine',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 1,
            updatedAt: 1,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
            },
            price: 50,
          },
        ],
      });

      expect(widget.deleteSelectedUserDrawing()).toBe(true);
      expect(widget.canUndoUserDrawingCommand()).toBe(true);

      widget.setUserDrawingState(createUserDrawingState());

      expect(widget.canUndoUserDrawingCommand()).toBe(false);
      expect(widget.undoUserDrawingCommand()).toBe(false);
      expect(widget.getUserDrawingState().drawings).toEqual([]);

      widget.remove();
    });
  });

  // ============================================================================
  // Symbol Switching
  // ============================================================================
  describe('symbol switching', () => {
    it('initial load calls resolveSymbol with correct symbol', () => {
      const datafeed = createMockDatafeed();
      createWidget(datafeed);
      expect(datafeed._resolveSymbolCalls).toContain('BTCUSDT');
    });

    it('initial load resolves prefixed symbols while storing the clean symbol', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { symbol: 'BYBITV5:BTCUSDT' });

      expect(widget.symbol()).toBe('BTCUSDT');
      expect(datafeed._resolveSymbolCalls).toContain('BYBITV5:BTCUSDT');
    });

    it('initial load calls getBars after resolveSymbol', () => {
      const datafeed = createMockDatafeed();
      createWidget(datafeed);
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      expect(datafeed._getBarsCalls).toHaveLength(1);
    });

    it('setSymbol triggers resolveSymbol for new symbol', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      completeInit(datafeed);

      widget.setSymbol('ETHUSDT');
      expect(datafeed._resolveSymbolCalls).toContain('ETHUSDT');
    });

    // The datafeed's `onResetCacheNeededCallback` is ONE-SHOT per subscription,
    // and honouring it is what ends that subscription's lifecycle: a fresh
    // `subscribeBars` registers a fresh, re-armable reset. If the history load
    // that the reset triggers FAILS and we do not re-subscribe, that guid keeps
    // `hasResetCache === true` forever — every later reconnect's
    // `forceResetCacheCallbacks()` is a silent no-op for this chart, and its
    // kline listener stays bound to the exchange the account reload disposed.
    it('re-subscribes after a cache reset whose history load fails', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      completeInit(datafeed);
      expect(widget).toBeDefined();

      const oldGuid = datafeed._subscribeGuid;
      expect(datafeed._subscribeCalls).toHaveLength(1);

      datafeed._resetCb?.();
      datafeed._getBarsErrCb?.('boom');

      expect(datafeed._unsubscribeCalls).toContain(oldGuid!);
      expect(datafeed._subscribeCalls).toHaveLength(2);
    });

    // The scope is the invariant: only the reset caller re-subscribes on failure.
    // Doing it for every caller would re-subscribe under a CHANGED symbol on the
    // symbol-change path, and would retry once per tick on the recovery path.
    // The reconnect path the host actually drives: `forceResetCacheCallbacks()`
    // fires the reset callback, and then `resetData()` supersedes it via
    // `_startDataLoad({reason:'reset'})`. The SURVIVING request is the one that
    // has to re-subscribe — covering only the reset callback leaves the chart with
    // no subscription at all, and therefore no datafeed watchdog either.
    it('re-subscribes when the reset-triggered reload fails after resetData', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      completeInit(datafeed);

      const oldGuid = datafeed._subscribeGuid;
      expect(datafeed._subscribeCalls).toHaveLength(1);

      // The host's order: reset the caches, then reset the data.
      datafeed._resetCb?.();
      widget.activeChart().resetData();
      // The resolve that `_startDataLoad` kicked off, then a failed history load.
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      datafeed._getBarsErrCb?.('boom');

      expect(datafeed._unsubscribeCalls).toContain(oldGuid!);
      expect(datafeed._subscribeCalls).toHaveLength(2);
    });

    // `_startDataLoad` unsubscribes and nulls the guid BEFORE resolving, so a
    // reset whose `resolveSymbol` fails leaves the chart with nothing at all —
    // no kline listener, no re-armable reset, and no `DefaultDatafeed` watchdog,
    // which lives inside `subscribeBars`. On a reconnect the replacement
    // exchange has an empty market list and `resolveSymbol` is precisely what
    // fails, so this exit is at least as likely as the getBars failure above.
    it('re-subscribes when the reset-triggered resolveSymbol fails', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      completeInit(datafeed);

      const oldGuid = datafeed._subscribeGuid;
      expect(datafeed._subscribeCalls).toHaveLength(1);

      widget.activeChart().resetData();
      datafeed._resolveSymbolErrCb?.('markets not loaded');

      expect(datafeed._unsubscribeCalls).toContain(oldGuid!);
      expect(datafeed._subscribeCalls).toHaveLength(2);
    });

    // Same invariant as the getBars case: a symbol change must NOT re-subscribe
    // on failure. `_symbolInfo` would be the market being left while `_bars`
    // still holds the old series, and `_handleNewBar` has no market-key guard.
    it('does not re-subscribe when a symbol change resolveSymbol fails', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      completeInit(datafeed);

      const subscribesAfterInit = datafeed._subscribeCalls.length;
      widget.setSymbol('ETHUSDT');
      datafeed._resolveSymbolErrCb?.('markets not loaded');

      expect(datafeed._subscribeCalls).toHaveLength(subscribesAfterInit);
    });

    // `_loadBarsRequestId` alone does not supersede a load that started before a
    // `_startDataLoad`: that bumps `_resolveSymbolRequestId` and only reaches
    // `_loadBars` after an async `resolveSymbol`, so the earlier request's id
    // still matches. Here getBars settles FIRST, which is reachable whenever the
    // candle cache answers while resolveSymbol is still polling for markets.
    it('discards a load the reset transition superseded, even before it resolves', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      completeInit(datafeed);

      const subscribesAfterInit = datafeed._subscribeCalls.length;

      // The reset callback starts a load...
      datafeed._resetCb?.();
      // ...then the host's `resetData()` begins a new transition, which nulls the
      // subscription guid and bumps the resolve generation.
      widget.activeChart().resetData();
      // The FIRST load now answers. It belongs to the superseded generation.
      datafeed._getBarsCb?.([{ time: 1, open: 1, high: 1, low: 1, close: 1, volume: 1 }], {});

      expect(datafeed._subscribeCalls).toHaveLength(subscribesAfterInit);
    });

    /**
     * A reset can land ON TOP of a symbol change that is still resolving, and then
     * `reason === 'reset'` is true while `_symbolInfo` still holds the OLD market.
     * Re-subscribing there binds the old symbol's ticks under the new symbol's guid,
     * and `_handleNewBar` has no market-key guard.
     */
    it('does not re-subscribe a reset that failed while a symbol change was in flight', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      completeInit(datafeed);

      const subscribesAfterInit = datafeed._subscribeCalls.length;

      // A symbol change begins and is left resolving.
      widget.setSymbol('ETHUSDT');
      // The host's reconnect arrives on top of it, and its own resolve fails.
      widget.activeChart().resetData();
      datafeed._resolveSymbolErrCb?.('markets not loaded');

      expect(datafeed._subscribeCalls).toHaveLength(subscribesAfterInit);
    });

    /**
     * The guard keys on PROVENANCE, so a market whose `ticker` simply does not look
     * like `_symbol` must still re-subscribe. Comparing the strings was tried and is
     * unsound: `getCleanSymbol` returns `parts[1]`, so a three-part symbol yields the
     * middle segment while the ticker's clean form yields the last — the guard then
     * blocked reconnects on markets that had never changed.
     */
    it('re-subscribes when the ticker merely looks unlike the requested symbol', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      // Resolved for the symbol in hand, but with a ticker of a different shape — a
      // HIP-3 style market whose venue symbol carries its own colon.
      completeInit(datafeed, undefined, { ...defaultSymbolInfo, ticker: 'xyz:NQ', full_name: 'xyz:NQ' } as never);

      const subscribesAfterInit = datafeed._subscribeCalls.length;
      expect(subscribesAfterInit).toBeGreaterThan(0);

      widget.activeChart().resetData();
      datafeed._resolveSymbolErrCb?.('markets not loaded');

      expect(datafeed._subscribeCalls.length).toBe(subscribesAfterInit + 1);
    });

    it('does not re-subscribe when a non-reset history load fails', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      datafeed._getBarsErrCb?.('boom');
      expect(widget).toBeDefined();

      expect(datafeed._subscribeCalls).toHaveLength(0);
    });

    it('setSymbol triggers unsubscribeBars for old symbol', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      completeInit(datafeed);

      const oldGuid = datafeed._subscribeGuid;
      widget.setSymbol('ETHUSDT');
      expect(datafeed._unsubscribeCalls).toContain(oldGuid!);
    });

    it('widget.symbol() reflects the change after setSymbol', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      completeInit(datafeed);

      widget.setSymbol('ETHUSDT');
      expect(widget.symbol()).toBe('ETHUSDT');
    });

    it('setSymbol updates the UI top bar and legend via setSymbol()', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      completeInit(datafeed);

      widget.setSymbol('ETHUSDT');
      // Resolve new symbol and provide bars to trigger render
      datafeed._resolveSymbolCb?.({
        ...defaultSymbolInfo,
        name: 'ETHUSDT',
        pricescale: 100,
      });
      datafeed._getBarsCb?.(makeBars(10, 2000000, 60000, 2000), {});

      // _doRender should have called _ui.setSymbol('ETHUSDT')
      expect(setSymbolCalls.some((c) => c.symbol === 'ETHUSDT')).toBe(true);
    });

    it('same symbol is a no-op', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      completeInit(datafeed);

      const callsBefore = datafeed._resolveSymbolCalls.length;
      widget.setSymbol('BTCUSDT');
      // Should not trigger another resolve
      expect(datafeed._resolveSymbolCalls.length).toBe(callsBefore);
    });

    it('rapid symbol switching: only last symbol applied (stale request check)', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      completeInit(datafeed);

      // Rapidly switch A → B → C
      widget.setSymbol('ETHUSDT');
      const ethResolveCb = datafeed._resolveSymbolCb;

      widget.setSymbol('SOLUSDT');
      const solResolveCb = datafeed._resolveSymbolCb;

      // Resolve ETH first (stale)
      ethResolveCb?.({
        ...defaultSymbolInfo,
        name: 'ETHUSDT',
      });
      const ethGetBarsCb = datafeed._getBarsCb;

      // Resolve SOL (current)
      solResolveCb?.({
        ...defaultSymbolInfo,
        name: 'SOLUSDT',
      });
      const solGetBarsCb = datafeed._getBarsCb;

      // Return bars for ETH (stale) — should be ignored due to requestId check
      ethGetBarsCb?.(makeBars(5, 1000000, 60000, 3000), {});

      // Return bars for SOL (current)
      solGetBarsCb?.(makeBars(5, 2000000, 60000, 100), {});

      // Widget should reflect SOL, not ETH
      expect(widget.symbol()).toBe('SOLUSDT');
    });
  });

  describe('execution markers', () => {
    it('pushes execution shape render data through the widget line render path', async () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      completeInit(datafeed);

      const shape = await widget.chart().createExecutionShape();
      shape.setPrice(50123.45).setTime(1710000000).setDirection('sell').setText('0.25').setArrowColor('#ff9500');

      await Promise.resolve();

      const lastCall = setExecutionLinesCalls[setExecutionLinesCalls.length - 1] as Array<any>;
      expect(lastCall).toHaveLength(1);
      expect(lastCall[0]).toMatchObject({
        price: 50123.45,
        time: 1710000000,
        direction: 'sell',
        text: '0.25',
        arrowColor: '#ff9500',
      });
    });
  });

  describe('real-time updates', () => {
    it('normalizes historical and realtime current bars to the same open time', () => {
      const datafeed = createMockDatafeed();
      createWidget(datafeed, { interval: '5' as ResolutionString });
      const bucketOpen = 1_700_000_100_000;
      const bars = makeBars(3, bucketOpen - 2 * 5 * 60_000, 5 * 60_000);
      bars[bars.length - 1] = {
        ...bars[bars.length - 1]!,
        time: bucketOpen + 12_345,
        close: 50_200,
      };

      completeInit(datafeed, bars);

      expect(setBarsCalls.at(-1)?.at(-1)?.time).toBe(bucketOpen);

      datafeed._subscribeCb?.({
        ...bars[bars.length - 1]!,
        time: bucketOpen,
        close: 50_250,
      });

      expect(updateBarCalls.at(-1)?.bar.time).toBe(bucketOpen);
      expect(updateBarCalls.at(-1)?.bars).toHaveLength(3);
      expect(updateBarCalls.at(-1)?.bars.at(-1)).toMatchObject({ time: bucketOpen, close: 50_250 });
    });

    it('does not reapply render options on last-bar ticks', () => {
      const datafeed = createMockDatafeed();
      createWidget(datafeed);
      completeInit(datafeed);

      setRenderOptionsCalls.length = 0;

      const lastBarTick: Bar = {
        time: 1_000_000 + 9 * 60_000,
        open: 50_090,
        high: 50_180,
        low: 50_040,
        close: 50_155,
        volume: 999,
      };

      datafeed._subscribeCb?.(lastBarTick);

      expect(setRenderOptionsCalls).toHaveLength(0);
    });

    // AGT-156 (Sam, 2026-11-22): in auto scale mode each new candle pushes the series
    // left by one candle width, so the newest keeps its x. Web never moved the view on
    // a new bar, so candles printed off the right edge.
    describe('live edge follow (AGT-156)', () => {
      type WidgetViewport = { _viewport: Viewport | null; _viewportController: { disableAutoScale(id: string): void } };
      const MINUTE = 60_000;

      function setup(view: (bars: Bar[]) => Viewport) {
        const datafeed = createMockDatafeed();
        const widget = createWidget(datafeed, { interval: '1' as ResolutionString });
        const bars = makeBars(10, 1_000_000, MINUTE);
        completeInit(datafeed, bars);
        const internals = widget as unknown as WidgetViewport;
        internals._viewport = view(bars);
        const nextBar = (index: number): Bar => ({ ...bars[9]!, time: bars[9]!.time + index * MINUTE });
        return { datafeed, internals, bars, nextBar, widget };
      }

      it('shifts a view showing the newest candle left by exactly one bar per new bar', () => {
        const { datafeed, internals, nextBar, widget } = setup((bars) => ({
          startTime: bars[3]!.time,
          endTime: bars[9]!.time + 2 * MINUTE,
          priceMin: 49_000,
          priceMax: 51_000,
        }));
        const before = internals._viewport!;

        datafeed._subscribeCb?.(nextBar(1));
        expect(internals._viewport!.startTime).toBe(before.startTime + MINUTE);
        expect(internals._viewport!.endTime).toBe(before.endTime + MINUTE);

        datafeed._subscribeCb?.(nextBar(2));
        expect(internals._viewport!.startTime).toBe(before.startTime + 2 * MINUTE);
        expect(internals._viewport!.endTime).toBe(before.endTime + 2 * MINUTE);
        widget.remove();
      });

      it('keeps the time window still on a tick to the bar in progress', () => {
        const { bars, datafeed, internals, widget } = setup((bars) => ({
          startTime: bars[3]!.time,
          endTime: bars[9]!.time + 2 * MINUTE,
          priceMin: 49_000,
          priceMax: 51_000,
        }));
        const before = internals._viewport!;

        datafeed._subscribeCb?.({ ...bars[9]!, close: bars[9]!.close + 5 });

        expect(internals._viewport!.startTime).toBe(before.startTime);
        expect(internals._viewport!.endTime).toBe(before.endTime);
        widget.remove();
      });

      it('leaves a view scrolled into history where it is', () => {
        const { datafeed, internals, nextBar, widget } = setup((bars) => ({
          startTime: bars[1]!.time,
          endTime: bars[5]!.time,
          priceMin: 49_000,
          priceMax: 51_000,
        }));
        const before = internals._viewport!;

        datafeed._subscribeCb?.(nextBar(1));

        expect(internals._viewport!.startTime).toBe(before.startTime);
        expect(internals._viewport!.endTime).toBe(before.endTime);
        widget.remove();
      });

      it('leaves the view where it is with auto scale off', () => {
        const { datafeed, internals, nextBar, widget } = setup((bars) => ({
          startTime: bars[3]!.time,
          endTime: bars[9]!.time + 2 * MINUTE,
          priceMin: 49_000,
          priceMax: 51_000,
        }));
        internals._viewportController.disableAutoScale('main');
        const before = internals._viewport!;

        datafeed._subscribeCb?.(nextBar(1));

        expect(internals._viewport!.startTime).toBe(before.startTime);
        expect(internals._viewport!.endTime).toBe(before.endTime);
        widget.remove();
      });
    });
  });

  // AGT-416 (Sam, 2026-11-30): "In auto mode new candles should push old candles left
  // (auto scale) including when backfetching." Web followed only a live tick: a cold
  // start reopened the auto-saved layout's absolute window, hours behind the newest
  // candle, so the follow rule never engaged; gap repair could add a newer bar
  // without moving the view; and a tick during a drag snapped the chart back.
  describe('live edge follow on every bars change (AGT-416)', () => {
    type Internals = {
      _bars: Bar[];
      _viewport: Viewport | null;
      _getCurrentSettings: () => ChartSettings;
    };
    const MINUTE = 60_000;
    const T0 = Date.UTC(2026, 10, 30, 0, 0);
    const bars300 = () => makeBars(300, T0, MINUTE);
    const newest = (bars: Bar[]) => bars.at(-1)!.time;
    const inView = (viewport: Viewport, time: number) => time >= viewport.startTime && time <= viewport.endTime;

    async function coldStart(order: 'bars-first' | 'layout-first') {
      const stale = { startTime: T0 + 40 * MINUTE, endTime: T0 + 100 * MINUTE, priceMin: 1, priceMax: 2 };
      const seed = createWidget(createMockDatafeed(), { interval: '1' as ResolutionString });
      let savedContent = '';
      const adapter = {
        saveChart: vi.fn(async (chart: { content: string }) => {
          savedContent = chart.content;
          return 'saved';
        }),
        getChartContent: vi.fn(async () => savedContent),
        getAllCharts: async () => [],
        removeChart: async () => undefined,
      };
      await saveTealchartLayout(
        { ...(seed as unknown as Internals)._getCurrentSettings(), interval: '1' as ResolutionString, viewport: stale },
        'Saved',
        adapter,
      );
      seed.remove();
      getChartStore('agt416').currentLayout.set({ layoutId: 'saved', layoutName: 'Saved' });

      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, {
        chartKey: 'agt416',
        interval: '1' as ResolutionString,
        save_load_adapter: adapter,
        disable_default_layout_persistence: false,
      });
      const bars = bars300();
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      const getBarsCb = datafeed._getBarsCb;
      if (order === 'bars-first') getBarsCb?.(bars, {});
      await vi.waitFor(() => expect(adapter.getChartContent).toHaveBeenCalled());
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (order === 'layout-first') getBarsCb?.(bars, {});
      return { bars, datafeed, internals: widget as unknown as Internals, stale, widget };
    }

    it.each(['bars-first', 'layout-first'] as const)(
      'opens a cold start at the newest candle with the saved zoom, then follows (%s)',
      async (order) => {
        const { bars, datafeed, internals, stale, widget } = await coldStart(order);
        const viewport = internals._viewport!;
        expect(inView(viewport, newest(bars))).toBe(true);
        expect(viewport.endTime - viewport.startTime).toBeCloseTo(stale.endTime - stale.startTime, 0);

        datafeed._subscribeCb?.({ ...bars.at(-1)!, time: newest(bars) + MINUTE });
        expect(internals._viewport!.endTime).toBe(viewport.endTime + MINUTE);
        widget.remove();
        clearChartStoreCache();
      },
    );

    it('restores a layout the user picks at its saved window', async () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: '1' as ResolutionString });
      completeInit(datafeed, bars300());
      const internals = widget as unknown as Internals & {
        _handleLoadLayout: (settings: ChartSettings, warnings: string[], id: string, name: string) => void;
      };
      const saved = { startTime: T0 + 40 * MINUTE, endTime: T0 + 100 * MINUTE, priceMin: 1, priceMax: 2 };
      internals._handleLoadLayout({ ...internals._getCurrentSettings(), viewport: saved }, [], 'picked', 'Picked');
      expect(internals._viewport).toMatchObject({ startTime: saved.startTime, endTime: saved.endTime });
      widget.remove();
    });

    async function withGapRepair(view: (bars: Bar[]) => Viewport) {
      const { GapDetectionManager } =
        await vi.importActual<typeof import('./GapDetectionManager')>('./GapDetectionManager');
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: '1' as ResolutionString });
      const history = bars300();
      completeInit(datafeed, history);
      const gap = new GapDetectionManager(() => {});
      gap.setInterval(MINUTE);
      gap.recordBar(newest(history));
      const internals = widget as unknown as Internals & { _gapDetectionManager: InstanceType<typeof GapDetectionManager> };
      internals._gapDetectionManager = gap;
      internals._viewport = view(history);
      return { datafeed, history, internals, widget };
    }

    it('follows gap-repair history that runs past the live bar', async () => {
      const { datafeed, history, internals, widget } = await withGapRepair((bars) => ({
        startTime: newest(bars) - 60 * MINUTE,
        endTime: newest(bars) + 10 * MINUTE,
        priceMin: 1,
        priceMax: 2,
      }));
      const live = { ...history.at(-1)!, time: newest(history) + 5 * MINUTE };
      datafeed._subscribeCb?.(live);
      const afterLive = internals._viewport!;
      expect(afterLive.endTime).toBe(newest(history) + 15 * MINUTE);

      const repaired = makeBars(310, T0, MINUTE);
      datafeed._getBarsCb?.(repaired, {});

      expect(internals._bars.at(-1)!.time).toBe(newest(repaired));
      expect(internals._viewport!.endTime).toBe(afterLive.endTime + (newest(repaired) - live.time));
      widget.remove();
    });

    it('does not push the pre-drag window into the chart when gap repair lands under a drag', async () => {
      const { datafeed, history, widget } = await withGapRepair((bars) => ({
        startTime: newest(bars) - 60 * MINUTE,
        endTime: newest(bars) + 10 * MINUTE,
        priceMin: 1,
        priceMax: 2,
      }));
      datafeed._subscribeCb?.({ ...history.at(-1)!, time: newest(history) + 5 * MINUTE });
      viewportGestureActive.value = true;
      setViewportCalls.length = 0;

      datafeed._getBarsCb?.(makeBars(310, T0, MINUTE), {});

      expect(setViewportCalls).toHaveLength(0);
      widget.remove();
    });

    it('leaves a view scrolled into history alone when gap repair runs past the live bar', async () => {
      const { datafeed, history, internals, widget } = await withGapRepair((bars) => ({
        startTime: bars[10]!.time,
        endTime: bars[70]!.time,
        priceMin: 1,
        priceMax: 2,
      }));
      const before = internals._viewport!;
      datafeed._subscribeCb?.({ ...history.at(-1)!, time: newest(history) + 5 * MINUTE });
      datafeed._getBarsCb?.(makeBars(310, T0, MINUTE), {});

      expect(internals._viewport!.startTime).toBe(before.startTime);
      expect(internals._viewport!.endTime).toBe(before.endTime);
      widget.remove();
    });

    it('keeps a following view still while older bars are prepended, then follows the next bar', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: '1' as ResolutionString });
      const page = makeBars(300, T0 + 300 * MINUTE, MINUTE);
      completeInit(datafeed, page);
      const internals = widget as unknown as Internals & { _loadMoreBars: (direction: 'left') => void };
      const before = internals._viewport!;

      internals._loadMoreBars('left');
      datafeed._getBarsCb?.(makeBars(300, T0, MINUTE), {});
      expect(internals._bars).toHaveLength(600);
      expect(internals._viewport!.startTime).toBe(before.startTime);
      expect(internals._viewport!.endTime).toBe(before.endTime);

      datafeed._subscribeCb?.({ ...page.at(-1)!, time: newest(page) + MINUTE });
      expect(internals._viewport!.endTime).toBe(before.endTime + MINUTE);
      widget.remove();
    });

    it('does not move the chart under a drag, and the release keeps where the user put it', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: '1' as ResolutionString });
      const bars = bars300();
      completeInit(datafeed, bars);
      const internals = widget as unknown as Internals;
      viewportGestureActive.value = true;
      setViewportCalls.length = 0;

      datafeed._subscribeCb?.({ ...bars.at(-1)!, high: bars.at(-1)!.high + 500 });
      datafeed._subscribeCb?.({ ...bars.at(-1)!, time: newest(bars) + MINUTE });
      expect(setViewportCalls).toHaveLength(0);

      const released = { ...internals._viewport!, startTime: internals._viewport!.startTime - 3 * MINUTE };
      released.endTime -= 3 * MINUTE;
      viewportGestureActive.value = false;
      widgetUiOptionsCalls.at(-1)!.onViewportChange!(released);
      datafeed._subscribeCb?.({ ...bars.at(-1)!, time: newest(bars) + MINUTE, close: bars.at(-1)!.close + 1 });
      expect(internals._viewport!.startTime).toBe(released.startTime);

      datafeed._subscribeCb?.({ ...bars.at(-1)!, time: newest(bars) + 2 * MINUTE });
      expect(internals._viewport!.startTime).toBe(released.startTime + MINUTE);
      widget.remove();
    });

    it('leaves the price axis alone while a trade line is held, and catches up once it is let go', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: '1' as ResolutionString });
      const bars = bars300();
      completeInit(datafeed, bars);
      const internals = widget as unknown as Internals;
      const held = internals._viewport!;
      tradeLineDragging.value = true;
      setViewportCalls.length = 0;

      datafeed._subscribeCb?.({ ...bars.at(-1)!, high: bars.at(-1)!.high + 500 });
      datafeed._subscribeCb?.({ ...bars.at(-1)!, time: newest(bars) + MINUTE });
      expect(setViewportCalls).toHaveLength(0);
      expect(internals._viewport).toBe(held);

      tradeLineDragging.value = false;
      widgetUiOptionsCalls.at(-1)!.onTradeLineDragEnd!();
      expect(internals._viewport!.priceMax).toBeGreaterThan(held.priceMax);
      expect(internals._viewport!.endTime).toBe(held.endTime + MINUTE);
      expect(setViewportCalls.at(-1)).toEqual(internals._viewport);
      widget.remove();
      setViewportCalls.length = 0;
      widgetUiOptionsCalls.at(-1)!.onTradeLineDragEnd!();
      expect(setViewportCalls).toHaveLength(0);
    });
  });

  // AGT-416 (Sam, 2026-11-30): switching to a LOWER timeframe pushed the newest candle
  // off screen. A timeframe switch keeps the bar spacing (candles in view) and pivots
  // on the newest candle at the live edge, or keeps the rightmost visible TIME when
  // scrolled back; recentring is the last resort, when one backfill cannot reach it.
  describe('timeframe switch placement (AGT-416)', () => {
    const MINUTE = 60_000;
    const HOUR = 60 * MINUTE;
    const NOW = Date.UTC(2026, 10, 30, 16, 0);
    const endingNow = (count: number, intervalMs: number) => makeBars(count, NOW - (count - 1) * intervalMs, intervalMs);
    const hours = endingNow(720, HOUR);
    const minutes = endingNow(700, MINUTE);
    type Internals = { _viewport: Viewport | null };

    function switchFrom(
      from: { bars: Bar[]; interval: string },
      to: { bars: Bar[]; interval: string },
      view: Viewport,
    ) {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: from.interval as ResolutionString });
      completeInit(datafeed, from.bars);
      widgetUiOptionsCalls.at(-1)!.onViewportChange!(view);
      widget.chart().setResolution(to.interval as ResolutionString);
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      datafeed._getBarsCb?.(to.bars, {});
      const viewport = (widget as unknown as Internals)._viewport!;
      widget.remove();
      return viewport;
    }

    const cases = [
      ['higher to lower', { bars: hours, interval: '60' }, HOUR, { bars: minutes, interval: '1' }, MINUTE],
      ['lower to higher', { bars: minutes, interval: '1' }, MINUTE, { bars: hours, interval: '60' }, HOUR],
    ] as const;

    it.each(cases)('keeps the newest candle at its offset from the right edge (%s)', (_, from, fromMs, to, toMs) => {
      const newest = from.bars.at(-1)!.time;
      const viewport = switchFrom(from, to, {
        startTime: newest - 50 * fromMs,
        endTime: newest + 10 * fromMs,
        priceMin: 1,
        priceMax: 2,
      });

      expect((viewport.endTime - viewport.startTime) / toMs).toBeCloseTo(60, 6);
      expect((viewport.endTime - to.bars.at(-1)!.time) / toMs).toBeCloseTo(10, 6);
    });

    it.each(cases)('keeps the rightmost visible time at the right edge when scrolled back (%s)', (_, from, fromMs, to, toMs) => {
      const rightEdge = NOW - 3 * HOUR;
      const viewport = switchFrom(from, to, {
        startTime: rightEdge - 60 * fromMs,
        endTime: rightEdge,
        priceMin: 1,
        priceMax: 2,
      });

      expect(viewport.endTime).toBe(rightEdge);
      expect((viewport.endTime - viewport.startTime) / toMs).toBeCloseTo(60, 6);
    });

    // Review of #1570: a second switch before the first one's bars arrive replaced the
    // pending placement with null, so the load restored the ORIGINAL interval's bar-count
    // offset (AGT-147). The first placement has to survive a chained switch.
    function chainedSwitch(view: Viewport) {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: '1' as ResolutionString });
      completeInit(datafeed, minutes);
      widgetUiOptionsCalls.at(-1)!.onViewportChange!(view);
      widget.chart().setResolution('5' as ResolutionString);
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      widget.chart().setResolution('60' as ResolutionString);
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      datafeed._getBarsCb?.(hours, {});
      const viewport = (widget as unknown as Internals)._viewport!;
      widget.remove();
      return viewport;
    }

    it('keeps the rightmost visible time through 1m -> 5m -> 60m before any bars land', () => {
      const rightEdge = NOW - 200 * MINUTE;
      const viewport = chainedSwitch({ startTime: rightEdge - 60 * MINUTE, endTime: rightEdge, priceMin: 1, priceMax: 2 });

      expect(viewport.endTime).toBe(rightEdge);
      expect((viewport.endTime - viewport.startTime) / HOUR).toBeCloseTo(60, 6);
    });

    it('keeps the newest candle at its offset through 1m -> 5m -> 60m before any bars land', () => {
      const newest = minutes.at(-1)!.time;
      const viewport = chainedSwitch({
        startTime: newest - 50 * MINUTE,
        endTime: newest + 10 * MINUTE,
        priceMin: 1,
        priceMax: 2,
      });

      expect((viewport.endTime - viewport.startTime) / HOUR).toBeCloseTo(60, 6);
      expect((viewport.endTime - hours.at(-1)!.time) / HOUR).toBeCloseTo(10, 6);
    });

    // Review of #1570 (second BLOCK): a symbol switch then a timeframe switch, before the
    // symbol's bars land, measured nothing (the BTC bars on screen were not the requested
    // market) and restored the 1m bar-count offset on 60m. Every market change, symbol,
    // timeframe or both, is placed from what is on screen: an anchor time when scrolled
    // back, the newest candle's offset at the live edge. Never a scroll count in bars.
    const eth = { ...defaultSymbolInfo, name: 'ETHUSDT', full_name: 'ETHUSDT' };

    function symbolThenTimeframe(view: Viewport) {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: '1' as ResolutionString });
      completeInit(datafeed, minutes);
      widgetUiOptionsCalls.at(-1)!.onViewportChange!(view);
      widget.setSymbol('ETHUSDT');
      datafeed._resolveSymbolCb?.(eth);
      widget.chart().setResolution('60' as ResolutionString);
      datafeed._resolveSymbolCb?.(eth);
      datafeed._getBarsCb?.(hours, {});
      const viewport = (widget as unknown as Internals)._viewport!;
      widget.remove();
      return viewport;
    }

    it('keeps the rightmost visible time through a symbol then a timeframe switch before any bars land', () => {
      const rightEdge = NOW - 200 * MINUTE;
      const viewport = symbolThenTimeframe({ startTime: rightEdge - 60 * MINUTE, endTime: rightEdge, priceMin: 1, priceMax: 2 });

      expect(viewport.endTime).toBe(rightEdge);
      expect((viewport.endTime - viewport.startTime) / HOUR).toBeCloseTo(60, 6);
    });

    it('keeps the newest candle at its offset through a symbol then a timeframe switch', () => {
      const newest = minutes.at(-1)!.time;
      const viewport = symbolThenTimeframe({ startTime: newest - 50 * MINUTE, endTime: newest + 10 * MINUTE, priceMin: 1, priceMax: 2 });

      expect((viewport.endTime - viewport.startTime) / HOUR).toBeCloseTo(60, 6);
      expect((viewport.endTime - hours.at(-1)!.time) / HOUR).toBeCloseTo(10, 6);
    });

    // TEAL-847: Bybit's seconds history is empty on a fresh load, so the seconds chart
    // kept the 1h window, drew its live bars into it, and handed it to the next switch.
    describe('a timeframe whose history is empty', () => {
      const SECOND = 1000;
      const liveEdgeView = (bars: Bar[], intervalMs: number): Viewport => ({
        startTime: bars.at(-1)!.time - 50 * intervalMs,
        endTime: bars.at(-1)!.time + 10 * intervalMs,
        priceMin: 1,
        priceMax: 2,
      });

      function switchToEmptySeconds() {
        const datafeed = createMockDatafeed();
        const widget = createWidget(datafeed, { interval: '60' as ResolutionString });
        completeInit(datafeed, hours);
        widgetUiOptionsCalls.at(-1)!.onViewportChange!(liveEdgeView(hours, HOUR));
        widget.chart().setResolution('30S' as ResolutionString);
        datafeed._resolveSymbolCb?.(defaultSymbolInfo);
        datafeed._getBarsCb?.([], { noData: true });
        return { datafeed, widget, internals: widget as unknown as Internals };
      }

      // A chart opened on seconds has no switch placement to inherit. Its default window
      // spanned the loaded bars' timestamps (an hour for one bar), so the few sparse
      // seconds candles drew as slivers.
      it.each([
        ['one history bar', [NOW]],
        ['sparse history bars', [NOW - 3_000 * SECOND, NOW - 1_500 * SECOND, NOW]],
        ['no history, then a live bar', []],
      ])('opens a cold 1s chart %s on the default bar count', (_label, times) => {
        const datafeed = createMockDatafeed();
        const widget = createWidget(datafeed, { interval: '1S' as ResolutionString });
        const bars = times.map((time) => ({ time, open: 1, high: 2, low: 1, close: 2, volume: 1 }));
        datafeed._resolveSymbolCb?.(defaultSymbolInfo);
        datafeed._getBarsCb?.(bars, bars.length ? {} : { noData: true });
        if (!bars.length) datafeed._subscribeCb?.({ time: NOW, open: 1, high: 2, low: 1, close: 2, volume: 1 });

        const viewport = (widget as unknown as Internals)._viewport!;
        widget.remove();
        expect((viewport.endTime - viewport.startTime) / SECOND).toBeCloseTo(100, 6);
        expect(viewport.startTime).toBeLessThan(NOW);
        expect(viewport.endTime).toBeGreaterThan(NOW);
      });

      it('frames its first live bars at the bar width that was on screen', () => {
        const { datafeed, widget, internals } = switchToEmptySeconds();
        datafeed._subscribeCb?.({ time: NOW, open: 1, high: 2, low: 1, close: 2, volume: 1 });
        datafeed._subscribeCb?.({ time: NOW + 30 * SECOND, open: 2, high: 3, low: 2, close: 3, volume: 1 });

        const viewport = internals._viewport!;
        expect((viewport.endTime - viewport.startTime) / (30 * SECOND)).toBeCloseTo(60, 6);
        expect((viewport.endTime - (NOW + 30 * SECOND)) / (30 * SECOND)).toBeCloseTo(10, 6);
        widget.remove();
      });

      // Review of #1656: placement ran on every update of the first bar (bars.length === 1),
      // so a hand-scaled axis was refitted on each tick.
      it('places only the first bar into empty history, never its later updates', () => {
        const { datafeed, widget, internals } = switchToEmptySeconds();
        datafeed._subscribeCb?.({ time: NOW, open: 1, high: 2, low: 1, close: 2, volume: 1 });
        const ui = widgetUiOptionsCalls.at(-1)!;
        ui.onAutoScaleDisabled!('main');
        const placed = internals._viewport!;
        ui.onViewportChange!({ ...placed, priceMin: 50, priceMax: 150 });
        datafeed._subscribeCb?.({ time: NOW, open: 1, high: 3, low: 1, close: 3, volume: 2 });

        expect(internals._viewport).toMatchObject({ priceMin: 50, priceMax: 150, startTime: placed.startTime });
        widget.remove();
      });

      it('leaves a one-bar history page to its history placement', () => {
        const datafeed = createMockDatafeed();
        const widget = createWidget(datafeed, { interval: '60' as ResolutionString });
        completeInit(datafeed, hours);
        widget.chart().setResolution('1M' as ResolutionString);
        datafeed._resolveSymbolCb?.(defaultSymbolInfo);
        datafeed._getBarsCb?.([{ time: NOW, open: 1, high: 2, low: 1, close: 2, volume: 1 }], {});
        const ui = widgetUiOptionsCalls.at(-1)!;
        ui.onAutoScaleDisabled!('main');
        const internals = widget as unknown as Internals;
        ui.onViewportChange!({ ...internals._viewport!, priceMin: 50, priceMax: 150 });
        datafeed._subscribeCb?.({ time: NOW, open: 1, high: 3, low: 1, close: 3, volume: 2 });

        expect(internals._viewport).toMatchObject({ priceMin: 50, priceMax: 150 });
        widget.remove();
      });

      it.each([
        ['still loading', { _isLoadingBars: true }],
        ['another market', { _barsMarketKey: 'ETHUSDT\n30S' }],
      ])('does not place a first live bar while the bars are %s', (_, state) => {
        const { datafeed, widget, internals } = switchToEmptySeconds();
        const before = internals._viewport!;
        Object.assign(widget, state);
        datafeed._subscribeCb?.({ time: NOW, open: 1, high: 2, low: 1, close: 2, volume: 1 });

        expect(internals._viewport!.endTime - internals._viewport!.startTime).toBe(before.endTime - before.startTime);
        widget.remove();
      });

      it('lands a scrolled-back switch on the newest candle, since there is no history to scroll to', () => {
        const datafeed = createMockDatafeed();
        const widget = createWidget(datafeed, { interval: '60' as ResolutionString });
        completeInit(datafeed, hours);
        const rightEdge = NOW - 10 * HOUR;
        widgetUiOptionsCalls.at(-1)!.onViewportChange!({ startTime: rightEdge - 60 * HOUR, endTime: rightEdge, priceMin: 1, priceMax: 2 });
        widget.chart().setResolution('30S' as ResolutionString);
        datafeed._resolveSymbolCb?.(defaultSymbolInfo);
        datafeed._getBarsCb?.([], { noData: true });
        datafeed._subscribeCb?.({ time: NOW, open: 1, high: 2, low: 1, close: 2, volume: 1 });

        const viewport = (widget as unknown as Internals)._viewport!;
        expect(viewport.startTime).toBeLessThan(NOW);
        expect(viewport.endTime).toBeGreaterThan(NOW);
        expect((viewport.endTime - viewport.startTime) / (30 * SECOND)).toBeCloseTo(60, 6);
        widget.remove();
      });

      it('opens a fresh chart with empty history at the live edge, not a fixed hour', () => {
        const datafeed = createMockDatafeed();
        const widget = createWidget(datafeed, { interval: '1S' as ResolutionString });
        completeInit(datafeed, []);
        datafeed._subscribeCb?.({ time: NOW, open: 1, high: 2, low: 1, close: 2, volume: 1 });

        const viewport = (widget as unknown as Internals)._viewport!;
        expect((viewport.endTime - viewport.startTime) / SECOND).toBeCloseTo(100, 6);
        expect(viewport.endTime).toBeGreaterThan(NOW);
        widget.remove();
      });

      // Re-review of #1656 (c): a live bar that arrived while a cache reset was loading was
      // appended without placement, and once the reset failed nothing ever placed it.
      it('places live bars that arrived during a load that then failed', () => {
        const { datafeed, widget, internals } = switchToEmptySeconds();
        datafeed._resetCb?.();
        datafeed._subscribeCb?.({ time: NOW, open: 1, high: 2, low: 1, close: 2, volume: 1 });
        datafeed._getBarsErrCb?.('reconnect read failed');

        const viewport = internals._viewport!;
        expect((viewport.endTime - viewport.startTime) / (30 * SECOND)).toBeCloseTo(60, 6);
        widget.remove();
      });

      // TEAL-867: placement when the loads around the first live bar come back empty.
      const live = (time: number): Bar => ({ time, open: 1, high: 2, low: 1, close: 2, volume: 1 });
      const barTimes = (widget: unknown) => (widget as { _bars: Bar[] })._bars.map((bar) => bar.time);
      const HALF = 30 * SECOND;
      const scrollBack = (rightEdge: number, count: number) =>
        widgetUiOptionsCalls.at(-1)!.onViewportChange!({
          startTime: rightEdge - count * HALF,
          endTime: rightEdge,
          priceMin: 1,
          priceMax: 2,
        });

      it('keeps and places a live bar that arrived during a reset that returned no history', () => {
        const { datafeed, widget, internals } = switchToEmptySeconds();
        datafeed._resetCb?.();
        datafeed._subscribeCb?.(live(NOW));
        datafeed._getBarsCb?.([], { noData: true });

        expect(barTimes(widget)).toEqual([NOW]);
        expect(setBarsCalls.at(-1)).toHaveLength(1);
        const viewport = internals._viewport!;
        expect((viewport.endTime - viewport.startTime) / HALF).toBeCloseTo(60, 6);
        expect((viewport.endTime - NOW) / HALF).toBeCloseTo(10, 6);
        widget.remove();
      });

      it('keeps placed live bars, and the window on them, through a reset that returned no history', () => {
        const { datafeed, widget, internals } = switchToEmptySeconds();
        datafeed._subscribeCb?.(live(NOW));
        datafeed._subscribeCb?.(live(NOW + HALF));
        scrollBack(NOW, 20);
        datafeed._resetCb?.();
        datafeed._getBarsCb?.([], { noData: true });

        expect(barTimes(widget)).toEqual([NOW, NOW + HALF]);
        expect(internals._viewport).toMatchObject({ startTime: NOW - 20 * HALF, endTime: NOW });
        widget.remove();
      });

      it('lands a layout picked during a reset that returned no history on the live bars it kept', () => {
        const { datafeed, widget, internals } = switchToEmptySeconds();
        datafeed._subscribeCb?.(live(NOW));
        datafeed._resetCb?.();
        const picked = { startTime: NOW - 35 * HALF, endTime: NOW + 5 * HALF, priceMin: 1, priceMax: 2 };
        (
          widget as unknown as { _viewportController: ViewportController }
        )._viewportController.placeNextLoad(createLayoutPlacement(picked, HALF, { keepPrice: false }));
        datafeed._getBarsCb?.([], { noData: true });

        expect(internals._viewport).toMatchObject({ startTime: picked.startTime, endTime: picked.endTime });
        widget.remove();
      });

      it('drops the live bars of the previous timeframe when the next one has no history', () => {
        const { datafeed, widget } = switchToEmptySeconds();
        datafeed._subscribeCb?.(live(NOW));
        widget.chart().setResolution('15S' as ResolutionString);
        datafeed._resolveSymbolCb?.(defaultSymbolInfo);
        datafeed._getBarsCb?.([], { noData: true });

        expect(barTimes(widget)).toEqual([]);
        widget.remove();
      });

      it('lets an empty reset replace bars once a history page has landed', () => {
        const { datafeed, widget } = switchToEmptySeconds();
        datafeed._subscribeCb?.(live(NOW));
        datafeed._resetCb?.();
        datafeed._getBarsCb?.(endingNow(500, HALF), {});
        datafeed._resetCb?.();
        datafeed._getBarsCb?.([], { noData: true });

        expect(barTimes(widget)).toEqual([]);
        widget.remove();
      });

      it('lets an empty page replace the cached bars painted after live bars were dropped', () => {
        const datafeed = createMockDatafeed();
        const sparseInfo = { name: 'BTCUSDT', supported_resolutions: ['60'] as ResolutionString[] };
        let source = 'BYBITV5:live';
        datafeed.getSourceIdentity = () => source;
        const widget = createWidget(datafeed, { interval: '60' as ResolutionString });
        completeInit(datafeed, [], sparseInfo);
        datafeed._subscribeCb?.(live(NOW));
        datafeed.getCachedBars = () => hours;
        source = 'BINANCE:live';
        datafeed._resetCb?.();
        expect(barTimes(widget)).toHaveLength(hours.length);
        completeInit(datafeed, [], sparseInfo);

        expect(barTimes(widget)).toEqual([]);
        widget.remove();
      });

      it('lets an empty page replace cached bars painted after a switch to a market with no history', () => {
        const datafeed = createMockDatafeed();
        const eth = { name: 'ETHUSDT', supported_resolutions: ['60'] as ResolutionString[] };
        let source = 'BYBITV5:live';
        datafeed.getSourceIdentity = () => source;
        const widget = createWidget(datafeed, { interval: '60' as ResolutionString });
        completeInit(datafeed, [], { ...eth, name: 'BTCUSDT' });
        datafeed._subscribeCb?.(live(NOW));
        // Bars on screen outlive the switch when the feed reports no new source for it.
        widget.setSymbol('ETHUSDT');
        completeInit(datafeed, [], eth);
        expect(barTimes(widget)).toEqual([]);
        datafeed.getCachedBars = () => hours;
        source = 'BINANCE:live';
        datafeed._resetCb?.();
        expect(barTimes(widget)).toHaveLength(hours.length);
        completeInit(datafeed, [], eth);

        expect(barTimes(widget)).toEqual([]);
        widget.remove();
      });

      it('lets an empty reset replace live bars that scrolling back added history to', () => {
        const { datafeed, widget } = switchToEmptySeconds();
        datafeed._subscribeCb?.(live(NOW));
        (widget as unknown as { _loadMoreBars(direction: 'left'): void })._loadMoreBars('left');
        datafeed._getBarsCb?.([live(NOW - HALF)], {});
        expect(barTimes(widget)).toEqual([NOW - HALF, NOW]);
        datafeed._resetCb?.();
        datafeed._getBarsCb?.([], { noData: true });

        expect(barTimes(widget)).toEqual([]);
        widget.remove();
      });

      it.each([
        ['replaces live bars that a gap repair added history to', [NOW + HALF], []],
        ['keeps live bars after a gap repair that found no history', [], [NOW, NOW + 5 * HALF]],
      ])('on an empty reset, %s', async (_, repaired, kept) => {
        const { GapDetectionManager } =
          await vi.importActual<typeof import('./GapDetectionManager')>('./GapDetectionManager');
        const { datafeed, widget } = switchToEmptySeconds();
        const gap = new GapDetectionManager(() => {});
        gap.setInterval(HALF);
        Object.assign(widget, { _gapDetectionManager: gap });
        datafeed._subscribeCb?.(live(NOW));
        const calls = datafeed._getBarsCalls.length;
        datafeed._subscribeCb?.(live(NOW + 5 * HALF));
        expect(datafeed._getBarsCalls).toHaveLength(calls + 1);
        datafeed._getBarsCb?.(repaired.map(live), {});
        expect(barTimes(widget)).toEqual([NOW, ...repaired, NOW + 5 * HALF]);
        datafeed._resetCb?.();
        datafeed._getBarsCb?.([], { noData: true });

        expect(barTimes(widget)).toEqual(kept);
        widget.remove();
      });

      it('carries the pending placement through a switch made before the live bar was placed', () => {
        const { datafeed, widget, internals } = switchToEmptySeconds();
        datafeed._resetCb?.();
        datafeed._subscribeCb?.(live(NOW));
        widget.chart().setResolution('1' as ResolutionString);
        datafeed._resolveSymbolCb?.(defaultSymbolInfo);
        datafeed._getBarsCb?.(minutes, {});

        const viewport = internals._viewport!;
        expect((viewport.endTime - viewport.startTime) / MINUTE).toBeCloseTo(60, 6);
        expect((viewport.endTime - minutes.at(-1)!.time) / MINUTE).toBeCloseTo(10, 6);
        widget.remove();
      });

      function scrolledBackEmptyReset() {
        const datafeed = createMockDatafeed();
        const widget = createWidget(datafeed, { interval: '30S' as ResolutionString });
        completeInit(datafeed, endingNow(500, HALF));
        scrollBack(NOW - 60 * HALF, 40);
        datafeed._resetCb?.();
        datafeed._getBarsCb?.([], { noData: true });
        return { datafeed, widget, internals: widget as unknown as Internals };
      }

      it('recentres on the first live bar after a scrolled-back reset returned no history', () => {
        const { datafeed, widget, internals } = scrolledBackEmptyReset();
        datafeed._subscribeCb?.(live(NOW));

        const viewport = internals._viewport!;
        expect((viewport.endTime - viewport.startTime) / HALF).toBeCloseTo(40, 6);
        expect((viewport.endTime - NOW) / HALF).toBeCloseTo(20, 6);
        widget.remove();
      });

      // With no switch pending, the unplaced window is still on this timeframe's scale.
      it('measures the window when a scrolled-back reset owes a placement and no switch is pending', () => {
        const { datafeed, widget, internals } = scrolledBackEmptyReset();
        datafeed._resetCb?.();
        datafeed._subscribeCb?.(live(NOW));
        widget.chart().setResolution('1' as ResolutionString);
        datafeed._resolveSymbolCb?.(defaultSymbolInfo);
        datafeed._getBarsCb?.(minutes, {});

        expect(internals._viewport!.endTime).toBe(NOW - 60 * HALF);
        widget.remove();
      });

      // One test per clear of `_liveBarPlacementOwed`: a debt that outlives its bars moves
      // the user's window on a later failed reset, or hides it from the next switch.
      describe('settles the owed placement', () => {
        function oweThen(settle: (datafeed: ReturnType<typeof createMockDatafeed>) => void) {
          const chart = switchToEmptySeconds();
          chart.datafeed._resetCb?.();
          chart.datafeed._subscribeCb?.(live(NOW));
          settle(chart.datafeed);
          return chart;
        }

        it.each([
          ['a history page', (d: ReturnType<typeof createMockDatafeed>) => d._getBarsCb?.(endingNow(500, HALF), {})],
          ['an empty reset', (d: ReturnType<typeof createMockDatafeed>) => d._getBarsCb?.([], { noData: true })],
          ['a failed reset', (d: ReturnType<typeof createMockDatafeed>) => d._getBarsErrCb?.('read failed')],
        ])('once, by %s', (_, settle) => {
          const { datafeed, widget, internals } = oweThen(settle);
          scrollBack(NOW - 60 * HALF, 40);
          datafeed._resetCb?.();
          datafeed._getBarsErrCb?.('read failed again');

          expect(internals._viewport).toMatchObject({ startTime: NOW - 100 * HALF, endTime: NOW - 60 * HALF });
          widget.remove();
        });

        it('when a failed switch drops the bars', () => {
          const { datafeed, widget, internals } = oweThen(() => {});
          widget.chart().setResolution('1' as ResolutionString);
          datafeed._resolveSymbolCb?.(defaultSymbolInfo);
          datafeed._getBarsErrCb?.('read failed');
          const rightEdge = NOW - 100 * MINUTE;
          scrollBack(rightEdge, 40);
          widget.chart().setResolution('5' as ResolutionString);
          datafeed._resolveSymbolCb?.(defaultSymbolInfo);
          datafeed._getBarsCb?.(endingNow(500, 5 * MINUTE), {});

          expect(internals._viewport!.endTime).toBe(rightEdge);
          widget.remove();
        });
      });

      // (b): after a failed reset dropped the hourly bars, the window placed on 30s bars
      // was measured by the next switch with the hourly interval: 60 bars became 0.5.
      it('measures the next switch on the placed bars, after a failed reset dropped the old ones', () => {
        const datafeed = createMockDatafeed();
        const widget = createWidget(datafeed, { interval: '60' as ResolutionString });
        completeInit(datafeed, hours);
        widgetUiOptionsCalls.at(-1)!.onViewportChange!(liveEdgeView(hours, HOUR));
        widget.chart().setResolution('30S' as ResolutionString);
        datafeed._resolveSymbolCb?.(defaultSymbolInfo);
        widget.activeChart().resetData();
        datafeed._resolveSymbolCb?.(defaultSymbolInfo);
        datafeed._getBarsErrCb?.('reconnect read failed');
        datafeed._subscribeCb?.({ time: NOW, open: 1, high: 2, low: 1, close: 2, volume: 1 });
        widget.chart().setResolution('1' as ResolutionString);
        datafeed._resolveSymbolCb?.(defaultSymbolInfo);
        datafeed._getBarsCb?.(minutes, {});

        const viewport = (widget as unknown as Internals)._viewport!;
        expect((viewport.endTime - viewport.startTime) / MINUTE).toBeCloseTo(60, 6);
        widget.remove();
      });

      it('hands the next switch the bar width, not the previous interval window', () => {
        const { datafeed, widget, internals } = switchToEmptySeconds();
        datafeed._subscribeCb?.({ time: NOW, open: 1, high: 2, low: 1, close: 2, volume: 1 });
        widget.chart().setResolution('1' as ResolutionString);
        datafeed._resolveSymbolCb?.(defaultSymbolInfo);
        datafeed._getBarsCb?.(minutes, {});

        const viewport = internals._viewport!;
        expect((viewport.endTime - viewport.startTime) / MINUTE).toBeCloseTo(60, 6);
        widget.remove();
      });
    });

    // A quieter market's newest bar is older: an offset counted from it moves the window.
    const quietMinutes = makeBars(700, NOW - 30 * MINUTE - 699 * MINUTE, MINUTE);

    function switchSymbol(view: Viewport) {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: '1' as ResolutionString });
      completeInit(datafeed, minutes);
      widgetUiOptionsCalls.at(-1)!.onViewportChange!(view);
      widget.setSymbol('ETHUSDT');
      datafeed._resolveSymbolCb?.(eth);
      datafeed._getBarsCb?.(quietMinutes, {});
      const viewport = (widget as unknown as Internals)._viewport!;
      widget.remove();
      return viewport;
    }

    it('keeps the rightmost visible time on a symbol switch while scrolled back', () => {
      const rightEdge = NOW - 200 * MINUTE;
      const viewport = switchSymbol({ startTime: rightEdge - 60 * MINUTE, endTime: rightEdge, priceMin: 1, priceMax: 2 });

      expect(viewport.endTime).toBe(rightEdge);
    });

    it("follows the new symbol's newest candle on a symbol switch at the live edge", () => {
      const newest = minutes.at(-1)!.time;
      const viewport = switchSymbol({ startTime: newest - 50 * MINUTE, endTime: newest + 10 * MINUTE, priceMin: 1, priceMax: 2 });

      expect((viewport.endTime - quietMinutes.at(-1)!.time) / MINUTE).toBeCloseTo(10, 6);
    });

    it('keeps the placement when a reset reloads during a switch', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: '1' as ResolutionString });
      completeInit(datafeed, minutes);
      const rightEdge = NOW - 200 * MINUTE;
      widgetUiOptionsCalls.at(-1)!.onViewportChange!({ startTime: rightEdge - 60 * MINUTE, endTime: rightEdge, priceMin: 1, priceMax: 2 });
      widget.chart().setResolution('60' as ResolutionString);
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      widget.activeChart().resetData();
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      datafeed._getBarsCb?.(hours, {});

      expect((widget as unknown as Internals)._viewport!.endTime).toBe(rightEdge);
      widget.remove();
    });

    it.each([false, true])('measures a pan after a failed switch (reset pending: %s)', (resetPending) => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: '1' as ResolutionString });
      completeInit(datafeed, minutes);
      const rightEdge = NOW - 200 * MINUTE;
      widgetUiOptionsCalls.at(-1)!.onViewportChange!({ startTime: rightEdge - 60 * MINUTE, endTime: rightEdge, priceMin: 1, priceMax: 2 });
      widget.chart().setResolution('5' as ResolutionString);
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      datafeed._getBarsErrCb?.('history unavailable');
      const moved = rightEdge - 30 * MINUTE;
      widgetUiOptionsCalls.at(-1)!.onViewportChange!({ startTime: moved - 60 * MINUTE, endTime: moved, priceMin: 1, priceMax: 2 });
      if (resetPending) {
        widget.activeChart().resetData();
        datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      }
      widget.chart().setResolution('60' as ResolutionString);
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      datafeed._getBarsCb?.(hours, {});

      expect((widget as unknown as Internals)._viewport!.endTime).toBe(moved);
      widget.remove();
    });

    // Review of #1658 (F6): the emptied window of a failed load was always captured as an
    // absolute time, so a live-edge view opened hours in the future after the next switch.
    it('keeps the live-edge placement through a failed switch nobody panned after', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: '60' as ResolutionString });
      completeInit(datafeed, hours);
      const newest = hours.at(-1)!.time;
      widgetUiOptionsCalls.at(-1)!.onViewportChange!({ startTime: newest - 50 * HOUR, endTime: newest + 10 * HOUR, priceMin: 1, priceMax: 2 });
      widget.chart().setResolution('3D' as ResolutionString);
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      datafeed._getBarsErrCb?.('3d candles refused');
      widget.chart().setResolution('1' as ResolutionString);
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      datafeed._getBarsCb?.(minutes, {});

      const viewport = (widget as unknown as Internals)._viewport!;
      expect((viewport.endTime - viewport.startTime) / MINUTE).toBeCloseTo(60, 6);
      expect((viewport.endTime - minutes.at(-1)!.time) / MINUTE).toBeCloseTo(10, 6);
      widget.remove();
    });

    it('restores a picked layout on another timeframe at its saved window', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: '1' as ResolutionString });
      completeInit(datafeed, minutes);
      const internals = widget as unknown as Internals & {
        _getCurrentSettings: () => ChartSettings;
        _handleLoadLayout: (settings: ChartSettings, warnings: string[], id: string, name: string) => void;
      };
      const saved = { startTime: NOW - 300 * HOUR, endTime: NOW - 240 * HOUR, priceMin: 1, priceMax: 2 };
      internals._handleLoadLayout(
        { ...internals._getCurrentSettings(), interval: '60' as ResolutionString, viewport: saved },
        [],
        'picked',
        'Picked',
      );
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      datafeed._getBarsCb?.(hours, {});

      expect(internals._viewport).toMatchObject({ startTime: saved.startTime, endTime: saved.endTime });
      widget.remove();
    });

    // Review of #1570 (third BLOCK): a picked layout on another timeframe wrote its window
    // into `_viewport` over the old timeframe's bars, so a switch made before its bars
    // landed measured a 60h window in 1m bars: 3,600 bars in view. The layout's window is
    // queued for its load, and a switch in that gap keeps it.
    function pickLayoutThen(next: (widget: TealchartWidget, datafeed: MockDatafeed) => void, bars: Bar[]) {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: '1' as ResolutionString });
      completeInit(datafeed, minutes);
      const internals = widget as unknown as Internals & {
        _getCurrentSettings: () => ChartSettings;
        _handleLoadLayout: (settings: ChartSettings, warnings: string[], id: string, name: string) => void;
      };
      const saved = { startTime: NOW - 70 * HOUR, endTime: NOW - 10 * HOUR, priceMin: 1, priceMax: 2 };
      internals._handleLoadLayout(
        { ...internals._getCurrentSettings(), interval: '60' as ResolutionString, viewport: saved },
        [],
        'picked',
        'Picked',
      );
      next(widget, datafeed);
      datafeed._getBarsCb?.(bars, {});
      const viewport = internals._viewport!;
      widget.remove();
      return { saved, viewport };
    }

    it("keeps a picked layout's window through a symbol switch before its bars land", () => {
      const { saved, viewport } = pickLayoutThen((widget, datafeed) => {
        datafeed._resolveSymbolCb?.(defaultSymbolInfo);
        widget.setSymbol('ETHUSDT');
        datafeed._resolveSymbolCb?.(eth);
      }, hours);

      expect(viewport.endTime).toBe(saved.endTime);
      expect((viewport.endTime - viewport.startTime) / HOUR).toBeCloseTo(60, 6);
    });

    it("keeps a picked layout's right edge and zoom through a timeframe switch before its bars land", () => {
      const { saved, viewport } = pickLayoutThen((widget, datafeed) => {
        datafeed._resolveSymbolCb?.(defaultSymbolInfo);
        widget.chart().setResolution('1' as ResolutionString);
        datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      }, minutes);

      expect(viewport.endTime).toBe(saved.endTime);
      expect((viewport.endTime - viewport.startTime) / MINUTE).toBeCloseTo(60, 6);
    });

    // Review of #1570 (fourth BLOCK): after a failed load no load is in flight, but the
    // bars on screen are still the previous timeframe's. A picked layout on the new one
    // was written over them, and the next switch measured its 60h window in 1m bars.
    it("queues a picked layout's window while the bars on screen are another timeframe's", () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: '1' as ResolutionString });
      completeInit(datafeed, minutes);
      widget.chart().setResolution('60' as ResolutionString);
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      datafeed._getBarsErrCb?.('history unavailable');
      const internals = widget as unknown as Internals & {
        _getCurrentSettings: () => ChartSettings;
        _handleLoadLayout: (settings: ChartSettings, warnings: string[], id: string, name: string) => void;
      };
      const saved = { startTime: NOW - 70 * HOUR, endTime: NOW - 10 * HOUR, priceMin: 1, priceMax: 2 };
      internals._handleLoadLayout(
        { ...internals._getCurrentSettings(), interval: '60' as ResolutionString, viewport: saved },
        [],
        'picked',
        'Picked',
      );
      widget.chart().setResolution('5' as ResolutionString);
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      datafeed._getBarsCb?.(endingNow(700, 5 * MINUTE), {});

      const viewport = internals._viewport!;
      expect(viewport.endTime).toBe(saved.endTime);
      expect((viewport.endTime - viewport.startTime) / (5 * MINUTE)).toBeCloseTo(60, 6);
      widget.remove();
    });

    // CodeRabbit on 4f4acc4f: a queued picked layout lost its saved price range (auto
    // scale off), fell into the 1,500-bar market-switch recentre, and outlived a newer
    // layout applied directly.
    function pickLayout(widget: TealchartWidget, saved: Viewport, overrides: Partial<ChartSettings> = {}) {
      const internals = widget as unknown as Internals & {
        _getCurrentSettings: () => ChartSettings;
        _handleLoadLayout: (settings: ChartSettings, warnings: string[], id: string, name: string) => void;
      };
      internals._handleLoadLayout({ ...internals._getCurrentSettings(), viewport: saved, ...overrides }, [], 'p', 'P');
    }

    it('lands a queued picked layout with auto scale off on its saved price range', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: '1' as ResolutionString });
      completeInit(datafeed, minutes);
      const saved = { startTime: NOW - 70 * HOUR, endTime: NOW - 10 * HOUR, priceMin: 10, priceMax: 20 };
      pickLayout(widget, saved, { interval: '60' as ResolutionString, autoScale: false });
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      datafeed._getBarsCb?.(hours, {});

      expect((widget as unknown as Internals)._viewport).toMatchObject(saved);
      widget.remove();
    });

    it('restores a queued picked layout far back in history at its saved window, never recentred', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: '1' as ResolutionString });
      completeInit(datafeed, minutes);
      const saved = { startTime: NOW - 3060 * HOUR, endTime: NOW - 3000 * HOUR, priceMin: 1, priceMax: 2 };
      pickLayout(widget, saved, { interval: '60' as ResolutionString });
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      datafeed._getBarsCb?.(hours, {});

      expect((widget as unknown as Internals)._viewport).toMatchObject({ startTime: saved.startTime, endTime: saved.endTime });
      widget.remove();
    });

    it('lets a layout applied directly replace an older queued one', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: '1' as ResolutionString });
      completeInit(datafeed, minutes);
      widget.activeChart().resetData();
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      pickLayout(widget, { startTime: NOW - 9 * HOUR, endTime: NOW - 8 * HOUR, priceMin: 1, priceMax: 2 });
      datafeed._getBarsErrCb?.('history unavailable');
      const later = { startTime: NOW - 4 * HOUR, endTime: NOW - 3 * HOUR, priceMin: 1, priceMax: 2 };
      pickLayout(widget, later);
      widget.chart().setResolution('5' as ResolutionString);
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      datafeed._getBarsCb?.(endingNow(700, 5 * MINUTE), {});

      expect((widget as unknown as Internals)._viewport!.endTime).toBe(later.endTime);
      widget.remove();
    });

    it('refits auto scale when a history prepend fills the visible window', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: '1' as ResolutionString });
      const T = NOW - 1000 * MINUTE;
      completeInit(datafeed, makeBars(300, T + 300 * MINUTE, MINUTE));
      widgetUiOptionsCalls.at(-1)!.onViewportChange!({ startTime: T + 50 * MINUTE, endTime: T + 110 * MINUTE, priceMin: 1, priceMax: 2 });
      const internals = widget as unknown as Internals & { _loadMoreBars: (direction: 'left') => void };
      internals._loadMoreBars('left');
      const older = makeBars(300, T, MINUTE);
      datafeed._getBarsCb?.(older, {});

      const inView = older.filter((bar) => bar.time >= T + 50 * MINUTE && bar.time <= T + 110 * MINUTE);
      const viewport = internals._viewport!;
      expect(viewport.startTime).toBe(T + 50 * MINUTE);
      expect(viewport.priceMin).toBeLessThanOrEqual(Math.min(...inView.map((bar) => bar.low)));
      expect(viewport.priceMax).toBeGreaterThanOrEqual(Math.max(...inView.map((bar) => bar.high)));
      widget.remove();
    });

    // Review of #1570 (fifth BLOCK): a pinned layout window carried through a switch kept
    // its layout marker, so it stayed exempt from the recentre off its own timeframe. A
    // 60m layout 2,000h back opened 1m 120,000 bars back, paging ~80 requests to draw.
    it('recentres a layout window carried to another timeframe that one backfill cannot reach', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: '1' as ResolutionString });
      completeInit(datafeed, minutes);
      pickLayout(
        widget,
        { startTime: NOW - 2060 * HOUR, endTime: NOW - 2000 * HOUR, priceMin: 1, priceMax: 2 },
        { interval: '60' as ResolutionString },
      );
      widget.chart().setResolution('1' as ResolutionString);
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      datafeed._getBarsCb?.(minutes, {});

      const viewport = (widget as unknown as Internals)._viewport!;
      expect((viewport.endTime - viewport.startTime) / MINUTE).toBeCloseTo(60, 6);
      expect((viewport.startTime + viewport.endTime) / 2).toBe(NOW);
      widget.remove();
    });

    // Review A on de2ea93d: unpinning on a live load was untested. Left pinned, every
    // later switch ignored what is on screen.
    it('measures the next switch from the screen once a picked layout has landed', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: '1' as ResolutionString });
      completeInit(datafeed, minutes);
      pickLayout(
        widget,
        { startTime: NOW - 70 * HOUR, endTime: NOW - 10 * HOUR, priceMin: 1, priceMax: 2 },
        { interval: '60' as ResolutionString },
      );
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      datafeed._getBarsCb?.(hours, {});
      const panned = { startTime: NOW - 40 * HOUR, endTime: NOW - 20 * HOUR, priceMin: 1, priceMax: 2 };
      widgetUiOptionsCalls.at(-1)!.onViewportChange!(panned);
      widget.chart().setResolution('1' as ResolutionString);
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      datafeed._getBarsCb?.(endingNow(2000, MINUTE), {});

      expect((widget as unknown as Internals)._viewport!.endTime).toBe(panned.endTime);
      widget.remove();
    });

    // CodeRabbit on 7b22494f: after a picked layout's load fails, a pan is the user's
    // newer intent. The pin kept the layout window and threw the pan away on the next switch.
    it('lets a pan after a failed layout load win the next switch', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: '1' as ResolutionString });
      completeInit(datafeed, minutes);
      pickLayout(
        widget,
        { startTime: NOW - 70 * HOUR, endTime: NOW - 10 * HOUR, priceMin: 1, priceMax: 2 },
        { interval: '60' as ResolutionString },
      );
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      datafeed._getBarsErrCb?.('history unavailable');
      const panned = { startTime: NOW - 300 * MINUTE, endTime: NOW - 240 * MINUTE, priceMin: 1, priceMax: 2 };
      widgetUiOptionsCalls.at(-1)!.onViewportChange!(panned);
      widget.chart().setResolution('5' as ResolutionString);
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      datafeed._getBarsCb?.(endingNow(700, 5 * MINUTE), {});

      const viewport = (widget as unknown as Internals)._viewport!;
      expect(viewport.endTime).toBe(panned.endTime);
      expect((viewport.endTime - viewport.startTime) / (5 * MINUTE)).toBeCloseTo(60, 6);
      widget.remove();
    });

    // Review A on 38a6d100 found these two guards untested: dropping either passed the suite.
    it('keeps the pending placement through an empty response and the next switch', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: '1' as ResolutionString });
      completeInit(datafeed, minutes);
      const rightEdge = NOW - 200 * MINUTE;
      widgetUiOptionsCalls.at(-1)!.onViewportChange!({ startTime: rightEdge - 60 * MINUTE, endTime: rightEdge, priceMin: 1, priceMax: 2 });
      widget.chart().setResolution('5' as ResolutionString);
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      datafeed._getBarsCb?.([], {});
      widget.chart().setResolution('60' as ResolutionString);
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      datafeed._getBarsCb?.(hours, {});

      expect((widget as unknown as Internals)._viewport!.endTime).toBe(rightEdge);
      widget.remove();
    });

    it('keeps a hand-scaled price axis through a reset reload', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: '1' as ResolutionString });
      completeInit(datafeed, minutes);
      widgetUiOptionsCalls.at(-1)!.onAutoScaleDisabled!('main');
      widget.activeChart().resetData();
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      datafeed._getBarsCb?.(minutes, {});

      expect(widgetUiOptionsCalls.at(-1)!.isAutoScale!('main')).toBe(false);
      widget.remove();
    });

    it('turns auto scale back on for the new timeframe', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: '60' as ResolutionString });
      completeInit(datafeed, hours);
      widgetUiOptionsCalls.at(-1)!.onAutoScaleDisabled!('main');
      widget.chart().setResolution('1' as ResolutionString);
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      datafeed._getBarsCb?.(minutes, {});

      expect(widgetUiOptionsCalls.at(-1)!.isAutoScale!('main')).toBe(true);
      widget.remove();
    });

    it('recentres on the newest candle only when one backfill cannot reach the visible time', () => {
      const rightEdge = NOW - 400 * HOUR;
      const viewport = switchFrom({ bars: hours, interval: '60' }, { bars: minutes, interval: '1' }, {
        startTime: rightEdge - 60 * HOUR,
        endTime: rightEdge,
        priceMin: 1,
        priceMax: 2,
      });

      expect((viewport.endTime - viewport.startTime) / MINUTE).toBeCloseTo(60, 6);
      expect((viewport.startTime + viewport.endTime) / 2).toBe(NOW);
    });
  });

  // ============================================================================
  // Interval Switching
  // ============================================================================
  describe('interval switching', () => {
    it('accepts numeric legacy intervals from consumers', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: 60 });
      completeInit(datafeed);

      expect(widget.resolution()).toBe('60');
      expect(datafeed._getBarsCalls[datafeed._getBarsCalls.length - 1].resolution).toBe('60');
    });

    it('setResolution triggers unsubscribeBars', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      completeInit(datafeed);

      const oldGuid = datafeed._subscribeGuid;
      widget.chart().setResolution('15' as ResolutionString);
      expect(datafeed._unsubscribeCalls).toContain(oldGuid!);
    });

    it('setResolution triggers getBars with new interval', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      completeInit(datafeed);

      widget.chart().setResolution('15' as ResolutionString);
      // Should resolve new bars
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      const lastGetBars = datafeed._getBarsCalls[datafeed._getBarsCalls.length - 1];
      expect(lastGetBars.resolution).toBe('15');
    });

    it('setResolution normalizes numeric legacy intervals before datafeed calls', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      completeInit(datafeed);

      widget.chart().setResolution(15);
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);

      expect(widget.resolution()).toBe('15');
      expect(datafeed._getBarsCalls[datafeed._getBarsCalls.length - 1].resolution).toBe('15');
    });

    it('widget.resolution() reflects the new interval', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      completeInit(datafeed);

      widget.chart().setResolution('5' as ResolutionString);
      expect(widget.resolution()).toBe('5');
    });

    it('same interval is a no-op', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      completeInit(datafeed);

      const unsubCountBefore = datafeed._unsubscribeCalls.length;
      widget.chart().setResolution('60' as ResolutionString);
      expect(datafeed._unsubscribeCalls.length).toBe(unsubCountBefore);
    });

    it('rapid interval switching: only final interval data applied', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      completeInit(datafeed);

      widget.chart().setResolution('5' as ResolutionString);
      widget.chart().setResolution('15' as ResolutionString);

      // The widget should be at interval '15'
      expect(widget.resolution()).toBe('15');
    });
  });

  // ============================================================================
  // Multi-Widget Independence
  // ============================================================================
  describe('multi-widget independence', () => {
    it('two widgets with different symbols get own resolveSymbol calls', () => {
      const df1 = createMockDatafeed();
      const df2 = createMockDatafeed();
      createWidget(df1, { symbol: 'BTCUSDT' });
      createWidget(df2, { symbol: 'ETHUSDT', chartKey: 'chart2' });

      expect(df1._resolveSymbolCalls).toContain('BTCUSDT');
      expect(df2._resolveSymbolCalls).toContain('ETHUSDT');
    });

    it('changing symbol on widget A does not affect widget B', () => {
      const dfA = createMockDatafeed();
      const dfB = createMockDatafeed();
      const widgetA = createWidget(dfA, { symbol: 'BTCUSDT', chartKey: 'chartA' });
      const widgetB = createWidget(dfB, { symbol: 'ETHUSDT', chartKey: 'chartB' });
      completeInit(dfA);
      completeInit(dfB);

      widgetA.setSymbol('SOLUSDT');
      expect(widgetB.symbol()).toBe('ETHUSDT');
    });

    it('each widget has independent subscription guid', () => {
      const dfA = createMockDatafeed();
      const dfB = createMockDatafeed();
      createWidget(dfA, { symbol: 'BTCUSDT', chartKey: 'chartA' });
      createWidget(dfB, { symbol: 'ETHUSDT', chartKey: 'chartB' });
      completeInit(dfA);
      completeInit(dfB);

      expect(dfA._subscribeGuid).not.toBe(dfB._subscribeGuid);
    });

    it('disposing widget A does not affect widget B', () => {
      const dfA = createMockDatafeed();
      const dfB = createMockDatafeed();
      const widgetA = createWidget(dfA, { symbol: 'BTCUSDT', chartKey: 'chartA' });
      const widgetB = createWidget(dfB, { symbol: 'ETHUSDT', chartKey: 'chartB' });
      completeInit(dfA);
      completeInit(dfB);

      widgetA.remove();
      // Widget B should still function
      expect(widgetB.symbol()).toBe('ETHUSDT');
      expect(widgetB.resolution()).toBe('60');
    });

    it('changing interval on widget A does not affect widget B', () => {
      const dfA = createMockDatafeed();
      const dfB = createMockDatafeed();
      const widgetA = createWidget(dfA, { symbol: 'BTCUSDT', chartKey: 'indepA' });
      const widgetB = createWidget(dfB, { symbol: 'ETHUSDT', chartKey: 'indepB' });
      completeInit(dfA);
      completeInit(dfB);

      // Change interval on widget A
      widgetA.chart().setResolution('5' as ResolutionString);

      // Widget B should still be on '60'
      expect(widgetB.resolution()).toBe('60');

      // Widget A should be on '5'
      expect(widgetA.resolution()).toBe('5');
    });

    it('onIntervalChanged subscription on widget A does not fire on widget B', () => {
      const dfA = createMockDatafeed();
      const dfB = createMockDatafeed();
      const widgetA = createWidget(dfA, { symbol: 'BTCUSDT', chartKey: 'subA' });
      const widgetB = createWidget(dfB, { symbol: 'ETHUSDT', chartKey: 'subB' });
      completeInit(dfA);
      completeInit(dfB);

      const intervalChangesB: string[] = [];
      widgetB
        .chart()
        .onIntervalChanged()
        .subscribe(null, (interval) => {
          intervalChangesB.push(interval);
        });

      // Change interval on widget A
      widgetA.chart().setResolution('15' as ResolutionString);

      // Widget B's subscription should NOT have fired
      expect(intervalChangesB).toEqual([]);
    });
  });

  // ============================================================================
  // Per-chart interval persistence
  // ============================================================================
  describe('per-chart interval persistence', () => {
    it('new widget without explicit interval uses persisted store value', () => {
      // First widget: set interval to 5m and persist to store
      const df1 = createMockDatafeed();
      const widget1 = createWidget(df1, { chartKey: 'persist-test', interval: '60' as ResolutionString });
      completeInit(df1);
      widget1.chart().setResolution('5' as ResolutionString);
      expect(widget1.resolution()).toBe('5');
      widget1.remove();

      // Second widget with SAME chartKey but NO explicit interval:
      // should pick up '5' from the persisted store
      const df2 = createMockDatafeed();
      const widget2 = createWidget(df2, { chartKey: 'persist-test', interval: undefined as any });
      expect(widget2.resolution()).toBe('5');
      widget2.remove();
    });

    it('explicit interval overrides persisted store value', () => {
      // First widget: set interval to 5m
      const df1 = createMockDatafeed();
      const widget1 = createWidget(df1, { chartKey: 'persist-override', interval: '60' as ResolutionString });
      completeInit(df1);
      widget1.chart().setResolution('5' as ResolutionString);
      widget1.remove();

      // Second widget with SAME chartKey but explicit interval '15':
      // should use '15', not the persisted '5'
      const df2 = createMockDatafeed();
      const widget2 = createWidget(df2, { chartKey: 'persist-override', interval: '15' as ResolutionString });
      expect(widget2.resolution()).toBe('15');
      widget2.remove();
    });
  });

  // ============================================================================
  // Viewport Reset Bug — see ChartCore.test.ts for the real regression tests.
  // The bug (viewport not recalculated after symbol switch) lives in ChartCore.setBars()
  // which is mocked out here. These tests verify the widget-level data flow only.
  // ============================================================================
  describe('symbol/interval switch data flow', () => {
    it('setSymbol updates symbol and triggers resolveSymbol + getBars', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      completeInit(datafeed, makeBars(10, 1000000, 60000, 50000));

      widget.setSymbol('ETHUSDT');
      expect(widget.symbol()).toBe('ETHUSDT');

      // Resolve new symbol
      datafeed._resolveSymbolCb?.({
        ...defaultSymbolInfo,
        name: 'ETHUSDT',
        pricescale: 100,
      });

      // getBars should have been called for the new symbol
      expect(datafeed._getBarsCalls.length).toBeGreaterThan(1);

      // Provide new bars
      const newBars = makeBars(10, 2000000, 60000, 2000);
      datafeed._getBarsCb?.(newBars, {});

      expect(widget.symbol()).toBe('ETHUSDT');
    });

    it('setSymbol reloads when the exchange prefix changes for the same clean symbol', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { symbol: 'BYBITV5:BTCUSDT' });
      completeInit(datafeed, makeBars(10, 1000000, 60000, 50000), {
        ...defaultSymbolInfo,
        name: 'BTCUSDT',
        full_name: 'BYBITV5:BTCUSDT',
        ticker: 'BYBITV5:BTCUSDT',
        exchange: 'BYBITV5',
      });

      widget.setSymbol('BINANCE:BTCUSDT');

      expect(widget.symbol()).toBe('BTCUSDT');
      expect(datafeed._resolveSymbolCalls).toContain('BINANCE:BTCUSDT');
      datafeed._resolveSymbolCb?.({
        ...defaultSymbolInfo,
        name: 'BTCUSDT',
        full_name: 'BINANCE:BTCUSDT',
        ticker: 'BINANCE:BTCUSDT',
        exchange: 'BINANCE',
      });
      expect(datafeed._getBarsCalls[datafeed._getBarsCalls.length - 1].symbolInfo.full_name).toBe('BINANCE:BTCUSDT');
    });

    it('resetData resolves the current full symbol when symbol info has an exchange prefix', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { symbol: 'BYBITV5:BTCUSDT' });
      completeInit(datafeed, makeBars(10, 1000000, 60000, 50000), {
        ...defaultSymbolInfo,
        name: 'BTCUSDT',
        full_name: 'BYBITV5:BTCUSDT',
        ticker: 'BYBITV5:BTCUSDT',
        exchange: 'BYBITV5',
      });

      widget.chart().resetData();

      expect(datafeed._resolveSymbolCalls[datafeed._resolveSymbolCalls.length - 1]).toBe('BYBITV5:BTCUSDT');
    });

    it('setResolution updates interval and reloads bars', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      completeInit(datafeed, makeBars(10));

      widget.chart().setResolution('5' as ResolutionString);

      expect(widget.resolution()).toBe('5');
    });
  });

  // ============================================================================
  // Lifecycle
  // ============================================================================
  describe('lifecycle', () => {
    it('onChartReady callback fires after init completes', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      const readyCb = vi.fn();
      widget.onChartReady(readyCb);
      completeInit(datafeed);
      expect(readyCb).toHaveBeenCalledOnce();
    });

    it('onChartReady callback fires immediately if already ready', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      completeInit(datafeed);
      const readyCb = vi.fn();
      widget.onChartReady(readyCb);
      expect(readyCb).toHaveBeenCalledOnce();
    });

    it('remove() cleans up subscriptions', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      completeInit(datafeed);

      const guid = datafeed._subscribeGuid;
      widget.remove();
      expect(datafeed._unsubscribeCalls).toContain(guid!);
    });
  });

  // ============================================================================
  // Chart API
  // ============================================================================
  describe('chart API', () => {
    it('chart() returns TealchartApi instance', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      expect(widget.chart()).toBeDefined();
      expect(widget.activeChart()).toBeDefined();
    });

    it('activeChart().symbolExt() exposes TradingView-compatible symbol info', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      completeInit(datafeed, undefined, { ...defaultSymbolInfo, name: 'BTCUSDT', exchange: 'BYBITV5' });

      expect(widget.activeChart().symbolExt()).toMatchObject({
        name: 'BTCUSDT',
        symbol: 'BTCUSDT',
        exchange: 'BYBITV5',
      });
    });

    it('propagates resolved symbol metadata to existing renderers for jailbreak draw args', () => {
      const datafeed = createMockDatafeed();
      createWidget(datafeed);

      setRenderOptionsCalls.length = 0;
      completeInit(datafeed, undefined, {
        ...defaultSymbolInfo,
        name: 'BTCUSDT',
        exchange: 'BYBITV5',
        pricescale: 10,
      });

      expect(setRenderOptionsCalls).toContainEqual(
        expect.objectContaining({
          exchange: 'bybitv5',
          symbol: 'BTCUSDT',
          resolutionString: '60',
          pricePrecision: 0.1,
        }),
      );
    });

    it('activeChart().symbolExt() derives symbol from full_name when resolved info is sparse', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      completeInit(datafeed, undefined, {
        ...defaultSymbolInfo,
        name: undefined as unknown as string,
        full_name: 'BYBITV5:BTCUSDT',
        ticker: 'BYBITV5:BTCUSDT',
        exchange: 'BYBITV5',
      });

      expect(widget.activeChart().symbolExt()).toMatchObject({
        name: 'BTCUSDT',
        symbol: 'BTCUSDT',
        full_name: 'BYBITV5:BTCUSDT',
        exchange: 'BYBITV5',
      });
    });

    it('chartsCount() returns 1', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      expect(widget.chartsCount()).toBe(1);
    });

    it('activeChartIndex() returns 0', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      expect(widget.activeChartIndex()).toBe(0);
    });
  });

  // ============================================================================
  // Stale Request Guards
  // ============================================================================
  describe('stale request guards', () => {
    it('ignores a superseded getBars error while the next symbol resolves', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      const previousBars = makeBars(10);
      completeInit(datafeed, previousBars);

      widget.setSymbol('ETHUSDT');
      datafeed._resolveSymbolCb!({ ...defaultSymbolInfo, name: 'ETHUSDT', full_name: 'ETHUSDT' });
      expect(datafeed._getBarsCalls.at(-1)?.symbolInfo.name).toBe('ETHUSDT');
      const failEthHistory = datafeed._getBarsErrCb!;

      widget.setSymbol('SOLUSDT');
      expect(datafeed._resolveSymbolCalls.at(-1)).toBe('SOLUSDT');
      failEthHistory('late ETH history error');

      expect(setBarsCalls.at(-1)).toEqual(previousBars);
      expect(dataUnavailableCalls.at(-1)).toBeNull();

      const solBars = makeBars(10, 2_000_000, 60_000, 100);
      completeInit(datafeed, solBars, { ...defaultSymbolInfo, name: 'SOLUSDT', full_name: 'SOLUSDT' });
      expect(setBarsCalls.at(-1)).toEqual(solBars);
      widget.remove();
    });

    it('ignores a superseded resolveSymbol error while the next symbol resolves', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      const previousBars = makeBars(10);
      completeInit(datafeed, previousBars);

      widget.setSymbol('ETHUSDT');
      expect(datafeed._resolveSymbolCalls.at(-1)).toBe('ETHUSDT');
      const failEthResolve = datafeed._resolveSymbolErrCb!;

      widget.setSymbol('SOLUSDT');
      expect(datafeed._resolveSymbolCalls.at(-1)).toBe('SOLUSDT');
      failEthResolve('late ETH symbol error');

      expect(setBarsCalls.at(-1)).toEqual(previousBars);
      expect(dataUnavailableCalls.at(-1)).toBeNull();

      const solBars = makeBars(10, 2_000_000, 60_000, 100);
      completeInit(datafeed, solBars, { ...defaultSymbolInfo, name: 'SOLUSDT', full_name: 'SOLUSDT' });
      expect(setBarsCalls.at(-1)).toEqual(solBars);
      widget.remove();
    });

    it('stale resolveSymbol (out-of-order) does not trigger loadBars', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      completeInit(datafeed);

      // Switch to ETH, capture resolve callback
      widget.setSymbol('ETHUSDT');
      const ethResolve = datafeed._resolveSymbolCb!;

      // Switch to SOL (overwrites _resolveSymbolCb)
      widget.setSymbol('SOLUSDT');
      const solResolve = datafeed._resolveSymbolCb!;

      // Resolve SOL first (current/correct)
      solResolve({ ...defaultSymbolInfo, name: 'SOLUSDT' });
      datafeed._getBarsCb?.(makeBars(5, 2000000, 60000, 100), {});

      const getBarsCountAfterSol = datafeed._getBarsCalls.length;

      // Now resolve stale ETH (arrived late from network)
      ethResolve({ ...defaultSymbolInfo, name: 'ETHUSDT' });

      // Stale resolve should NOT have triggered a new loadBars
      expect(datafeed._getBarsCalls.length).toBe(getBarsCountAfterSol);
      expect(widget.symbol()).toBe('SOLUSDT');
    });

    it('stale resolveSymbol after remove() does not crash', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);

      // Capture resolveSymbol callback before completing init
      const resolveCb = datafeed._resolveSymbolCb!;

      widget.remove();

      // Fire stale resolveSymbol — should not crash
      expect(() => {
        resolveCb(defaultSymbolInfo);
      }).not.toThrow();
    });

    it('stale getBars after remove() does not crash or apply data', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);

      // Resolve symbol but capture getBars callback before completing
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      const getBarsCb = datafeed._getBarsCb!;

      widget.remove();

      // Fire stale getBars — should not crash
      expect(() => {
        getBarsCb(makeBars(10), {});
      }).not.toThrow();
    });

    it('loadMoreBars callback discarded after symbol switch', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      completeInit(datafeed, makeBars(10, 1000000, 60000, 50000));

      // Trigger loadMoreBars
      (widget as any)._loadMoreBars('left');
      const loadMoreCb = datafeed._getBarsCb!;

      // Switch symbol and complete new init
      widget.setSymbol('ETHUSDT');
      datafeed._resolveSymbolCb?.({ ...defaultSymbolInfo, name: 'ETHUSDT' });
      datafeed._getBarsCb?.(makeBars(10, 2000000, 60000, 2000), {});

      setBarsCalls.length = 0; // Clear setBars calls from symbol switch

      // Fire stale loadMore callback with old symbol's historical bars
      loadMoreCb(makeBars(5, 500000, 60000, 45000), {});

      // Stale loadMore should NOT have called setBars (no contamination)
      expect(setBarsCalls).toHaveLength(0);
    });

    it('loadMoreBars callback discarded after interval switch', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      completeInit(datafeed, makeBars(10, 1000000, 60000, 50000));

      // Trigger loadMoreBars
      (widget as any)._loadMoreBars('left');
      const loadMoreCb = datafeed._getBarsCb!;

      // Switch interval (now goes through resolveSymbol first)
      widget.chart().setResolution('5' as ResolutionString);
      datafeed._resolveSymbolCb?.(defaultSymbolInfo);
      datafeed._getBarsCb?.(makeBars(10, 1000000, 300000, 50000), {});

      setBarsCalls.length = 0;

      // Fire stale loadMore (from old interval)
      loadMoreCb(makeBars(5, 500000, 60000, 45000), {});

      // Should be discarded
      expect(setBarsCalls).toHaveLength(0);
    });

    it('remove() invalidates in-flight loadMoreBars', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      completeInit(datafeed, makeBars(10, 1000000, 60000, 50000));

      // Trigger loadMoreBars
      (widget as any)._loadMoreBars('left');
      const loadMoreCb = datafeed._getBarsCb!;

      widget.remove();

      // Fire stale loadMore — should not crash
      expect(() => {
        loadMoreCb(makeBars(5, 500000, 60000, 45000), {});
      }).not.toThrow();
    });

    it('sizes loadMoreBars requests from the requested viewport', () => {
      const datafeed = createMockDatafeed();
      // Bars are spaced one minute apart, so the widget has to be on the
      // matching resolution for the viewport gap to size in bars.
      const widget = createWidget(datafeed, { interval: '1' as ResolutionString });
      completeInit(datafeed, makeBars(10, 1000000, 60000, 50000));

      (widget as any)._loadMoreBars('left', {
        viewport: {
          startTime: 1000000 - 900 * 60000,
          endTime: 1000000 + 60 * 60000,
          priceMin: 100,
          priceMax: 200,
        },
      });

      expect(datafeed._getBarsCalls.at(-1)!.periodParams.countBack).toBe(900);
    });

    it('continues oversized loadMoreBars viewport requests in capped pages until covered', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { interval: '1' as ResolutionString });
      const intervalMs = 60000;
      const earliestTime = 1000000;
      const requiredStartTime = earliestTime - (MAX_HISTORY_BACKFILL_BAR_COUNT + 300) * intervalMs;
      completeInit(datafeed, makeBars(10, earliestTime, intervalMs, 50000));

      (widget as any)._loadMoreBars('left', {
        viewport: {
          startTime: requiredStartTime,
          endTime: earliestTime + 60 * intervalMs,
          priceMin: 100,
          priceMax: 200,
        },
      });

      expect(datafeed._getBarsCalls).toHaveLength(2);
      expect(datafeed._getBarsCalls.at(-1)!.periodParams.countBack).toBe(MAX_HISTORY_BACKFILL_BAR_COUNT);

      datafeed._getBarsCb?.(
        makeBars(
          MAX_HISTORY_BACKFILL_BAR_COUNT,
          earliestTime - MAX_HISTORY_BACKFILL_BAR_COUNT * intervalMs,
          intervalMs,
          45000,
        ),
        {},
      );

      expect(datafeed._getBarsCalls).toHaveLength(3);
      expect(datafeed._getBarsCalls.at(-1)!.periodParams.countBack).toBe(300);

      datafeed._getBarsCb?.(makeBars(300, requiredStartTime, intervalMs, 40000), {});

      expect(datafeed._getBarsCalls).toHaveLength(3);
    });

    it('stops oversized loadMoreBars continuation when history makes no progress', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      const intervalMs = 60000;
      const earliestTime = 1000000;
      completeInit(datafeed, makeBars(10, earliestTime, intervalMs, 50000));

      (widget as any)._loadMoreBars('left', {
        viewport: {
          startTime: earliestTime - (MAX_HISTORY_BACKFILL_BAR_COUNT + 300) * intervalMs,
          endTime: earliestTime + 60 * intervalMs,
          priceMin: 100,
          priceMax: 200,
        },
      });

      expect(datafeed._getBarsCalls).toHaveLength(2);

      datafeed._getBarsCb?.(makeBars(10, earliestTime, intervalMs, 50000), {});

      expect(datafeed._getBarsCalls).toHaveLength(2);
    });

    it('coalesces in-flight loadMoreBars requests into one bounded follow-up', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      const intervalMs = 60000;
      const earliestTime = 1000000;
      completeInit(datafeed, makeBars(10, earliestTime, intervalMs, 50000));

      (widget as any)._loadMoreBars('left', {
        viewport: {
          startTime: earliestTime - 900 * intervalMs,
          endTime: earliestTime + 60 * intervalMs,
          priceMin: 100,
          priceMax: 200,
        },
      });
      const loadMoreCb = datafeed._getBarsCb!;

      (widget as any)._loadMoreBars('left', {
        viewport: {
          startTime: earliestTime - 500 * intervalMs,
          endTime: earliestTime + 60 * intervalMs,
          priceMin: 100,
          priceMax: 200,
        },
      });
      (widget as any)._loadMoreBars('left', {
        viewport: {
          startTime: earliestTime - 1_200 * intervalMs,
          endTime: earliestTime + 60 * intervalMs,
          priceMin: 100,
          priceMax: 200,
        },
      });

      expect(datafeed._getBarsCalls).toHaveLength(2);

      loadMoreCb(makeBars(900, earliestTime - 900 * intervalMs, intervalMs, 45000), {});

      expect(datafeed._getBarsCalls).toHaveLength(3);
      expect(datafeed._getBarsCalls.at(-1)!.periodParams.countBack).toBe(300);
    });

    it('stale real-time tick from old subscription discarded after symbol switch', () => {
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed);
      completeInit(datafeed, makeBars(10, 1000000, 60000, 50000));

      // Capture the old subscription's tick callback
      const oldTickCb = datafeed._subscribeCb!;

      // Switch symbol
      widget.setSymbol('ETHUSDT');
      datafeed._resolveSymbolCb?.({ ...defaultSymbolInfo, name: 'ETHUSDT' });
      datafeed._getBarsCb?.(makeBars(10, 2000000, 60000, 2000), {});

      setBarsCalls.length = 0;

      // Fire stale tick from old symbol (DOGE-like price on BTC chart)
      oldTickCb({ time: 2000000 + 10 * 60000, open: 1.42, high: 1.43, low: 1.41, close: 1.42, volume: 100 });

      // The stale tick should NOT have been applied — no setBars call
      expect(setBarsCalls).toHaveLength(0);
    });
  });
});

// The view scale is stored as a bar count, so a chart the user had zoomed out
// past the initial page comes back showing a range no loaded bar covers. Only a
// gesture ever asked for the rest, which is why touching the chart fixed it.
describe('TealchartWidget viewport history coverage', () => {
  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0);
      return null;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('asks for the history a restored viewport shows and the loaded page does not cover', () => {
    const datafeed = createMockDatafeed();
    const widget = createWidget(datafeed);
    completeInit(datafeed, makeBars(300));

    expect(datafeed._getBarsCalls).toHaveLength(1);

    // A symbol switch keeps how far the user was zoomed out, so the same span
    // is restored over a page that cannot fill it.
    widget.setSymbol('ETHUSDT');
    datafeed._resolveSymbolCb?.(defaultSymbolInfo);
    datafeed._getBarsCb?.(makeBars(40), {});

    const backfill = datafeed._getBarsCalls.filter((call) => call.periodParams.firstDataRequest === false);
    expect(backfill).toHaveLength(1);
    // `countBack` floors at the default page size, so it says nothing on its
    // own. What matters is that the window reaches back past the page we have
    // to where the restored viewport starts - 300 bars of zoom over a 40 bar
    // page, so roughly 260 bars before the earliest one loaded.
    const earliestLoadedSeconds = makeBars(40)[0].time / 1000;
    expect(backfill[0].periodParams.to).toBeLessThan(earliestLoadedSeconds);
    expect(backfill[0].periodParams.from).toBeLessThan(earliestLoadedSeconds - 260 * 60);

    widget.remove();
  });

  // A newly listed market cannot reach the start of the viewport however many
  // times it is asked, so the empty response has to end it.
  it('stops asking once the feed says there is no more history', () => {
    const datafeed = createMockDatafeed();
    const widget = createWidget(datafeed);
    completeInit(datafeed, makeBars(300));

    widget.setSymbol('ETHUSDT');
    datafeed._resolveSymbolCb?.(defaultSymbolInfo);
    datafeed._getBarsCb?.(makeBars(40), {});
    datafeed._getBarsCb?.([], {});

    expect(datafeed._getBarsCalls.filter((call) => call.periodParams.firstDataRequest === false)).toHaveLength(1);

    widget.remove();
  });

  it('asks for nothing when the loaded page already covers the viewport', () => {
    const datafeed = createMockDatafeed();
    const widget = createWidget(datafeed);
    completeInit(datafeed, makeBars(40));

    widget.setSymbol('ETHUSDT');
    datafeed._resolveSymbolCb?.(defaultSymbolInfo);
    datafeed._getBarsCb?.(makeBars(300), {});

    expect(datafeed._getBarsCalls.filter((call) => call.periodParams.firstDataRequest === false)).toHaveLength(0);

    widget.remove();
  });

  it.each([undefined, false, true])("forwards Data Window opt-in %s to the web UI", enabled => {
    const datafeed = createMockDatafeed();
    const widget = createWidget(datafeed, { showDataWindow: enabled });
    completeInit(datafeed);
    expect(widgetUiOptionsCalls.at(-1)?.showDataWindow).toBe(enabled);
    widget.remove();
  });

  it.each([false, true, 'empty'])(
    'keeps one live subscription during history-gap repair (stale history=%s)',
    async (staleHistory) => {
      const { GapDetectionManager } =
        await vi.importActual<typeof import('./GapDetectionManager')>('./GapDetectionManager');
      const datafeed = createMockDatafeed();
      const widget = createWidget(datafeed, { symbol: 'HYPERLIQUID:ENA-PERP', interval: '1' as ResolutionString });
      const oldHistory = makeBars(20, Date.UTC(2026, 10, 5, 12, 50), 60_000, 1);
      const liveBar = { ...oldHistory.at(-1)!, time: Date.UTC(2026, 10, 5, 13, 17) };
      completeInit(datafeed, oldHistory, { ...defaultSymbolInfo, name: 'ENA-PERP', full_name: 'HYPERLIQUID:ENA-PERP' });
      const gap = new GapDetectionManager(() => {});
      gap.setInterval(60_000);
      gap.recordBar(oldHistory.at(-1)!.time);
      (widget as unknown as { _gapDetectionManager: InstanceType<typeof GapDetectionManager> })._gapDetectionManager =
        gap;
      try {
        for (let tick = 0; tick < 20; tick++) {
          const before = datafeed._getBarsCalls.length;
          datafeed._subscribeCb?.(liveBar);
          if (datafeed._getBarsCalls.length > before) {
            datafeed._getBarsCb?.(
              staleHistory === 'empty' ? [] : staleHistory ? oldHistory : [...oldHistory, liveBar],
              {},
            );
          }
        }
        expect(datafeed._subscribeCalls).toHaveLength(1);
        expect(datafeed._unsubscribeCalls).toHaveLength(0);
        expect(datafeed._getBarsCalls.filter((x) => x.periodParams.firstDataRequest)).toHaveLength(2);
        expect((widget as unknown as { _bars: Bar[] })._bars).toHaveLength(21);
        expect((widget as unknown as { _bars: Bar[] })._bars.at(-1)?.time).toBe(liveBar.time);
      } finally {
        widget.remove();
      }
    },
  );

  it('backs off stale history independently of live ticks and cancels repair on removal', async () => {
    vi.useFakeTimers();
    const { GapDetectionManager } =
      await vi.importActual<typeof import('./GapDetectionManager')>('./GapDetectionManager');
    const datafeed = createMockDatafeed();
    const events: string[] = [];
    const widget = createWidget(datafeed, {
      interval: '1' as ResolutionString,
      onDatafeedRecovery: (event) => events.push(event.decision),
    });
    const history = makeBars(20, Date.UTC(2026, 10, 5, 12, 50), 60_000);
    const tick = { ...history.at(-1)!, time: Date.UTC(2026, 10, 5, 13, 17), close: 777 };
    completeInit(datafeed, history);
    const gap = new GapDetectionManager(() => {});
    gap.setInterval(60_000);
    gap.recordBar(history.at(-1)!.time);
    const state = widget as unknown as { _gapDetectionManager: InstanceType<typeof GapDetectionManager>; _bars: Bar[] };
    state._gapDetectionManager = gap;
    const loads = () => datafeed._getBarsCalls.filter((call) => call.periodParams.firstDataRequest).length;
    try {
      datafeed._subscribeCb?.(tick);
      for (let i = 0; i < 20; i++) datafeed._subscribeCb?.({ ...tick, close: 777 + i });
      expect(loads()).toBe(2);
      datafeed._getBarsCb?.(history, {});
      expect(state._bars.at(-1)?.close).toBe(796);
      vi.advanceTimersByTime(4_999);
      expect(loads()).toBe(2);
      vi.advanceTimersByTime(1);
      expect(loads()).toBe(3);
      datafeed._getBarsCb?.(history, {});
      vi.advanceTimersByTime(9_999);
      expect(loads()).toBe(3);
      vi.advanceTimersByTime(1);
      expect(loads()).toBe(4);
      datafeed._getBarsCb?.([...history, { ...tick, time: tick.time - 60_000 }], {});
      expect(events.at(-1)).toBe('repair-complete');
      vi.advanceTimersByTime(60_000);
      expect(loads()).toBe(4);
      expect(datafeed._subscribeCalls).toHaveLength(1);
      expect(datafeed._unsubscribeCalls).toHaveLength(0);
      datafeed._subscribeCb?.({ ...tick, time: tick.time + 4 * 60_000 });
      datafeed._getBarsErrCb?.('temporary history failure');
      widget.remove();
      vi.advanceTimersByTime(120_000);
      expect(loads()).toBe(5);
    } finally {
      widget.remove();
      vi.useRealTimers();
    }
  });

  it('discards repair history after a symbol switch without restoring the old feed', async () => {
    const { GapDetectionManager } =
      await vi.importActual<typeof import('./GapDetectionManager')>('./GapDetectionManager');
    const datafeed = createMockDatafeed();
    const widget = createWidget(datafeed, { interval: '1' as ResolutionString });
    const history = makeBars(20, Date.UTC(2026, 10, 5, 12, 50), 60_000);
    completeInit(datafeed, history);
    const gap = new GapDetectionManager(() => {});
    gap.setInterval(60_000);
    gap.recordBar(history.at(-1)!.time);
    (widget as unknown as { _gapDetectionManager: InstanceType<typeof GapDetectionManager> })._gapDetectionManager =
      gap;
    datafeed._subscribeCb?.({ ...history.at(-1)!, time: Date.UTC(2026, 10, 5, 13, 17) });
    const oldResult = datafeed._getBarsCb!;
    widget.setSymbol('ETHUSDT');
    oldResult(history, {});
    expect(widget.symbol()).toBe('ETHUSDT');
    expect(datafeed._subscribeCalls).toHaveLength(1);
    datafeed._resolveSymbolCb?.({ ...defaultSymbolInfo, name: 'ETHUSDT' });
    datafeed._getBarsCb?.(makeBars(20), {});
    expect(datafeed._subscribeCalls).toHaveLength(2);
    widget.remove();
  });
});

describe('review 8970 independent ownership probes', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0);
      return null;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    clearChartStoreCache();
  });
  const setup = async () => {
    const { GapDetectionManager } =
      await vi.importActual<typeof import('./GapDetectionManager')>('./GapDetectionManager');
    const datafeed = createMockDatafeed();
    const widget = createWidget(datafeed, { interval: '1' as ResolutionString });
    const history = makeBars(20, Date.UTC(2026, 10, 5, 12, 50), 60_000);
    completeInit(datafeed, history);
    const state = widget as any;
    state._gapDetectionManager = new GapDetectionManager((event) => state._handleRecoveryNeeded(event));
    state._gapDetectionManager.setInterval(60_000);
    state._gapDetectionManager.recordBar(history.at(-1)!.time);
    const tick = { ...history.at(-1)!, time: Date.UTC(2026, 10, 5, 13, 17), close: 777 };
    return { datafeed, widget, state, history, tick };
  };
  it('review_8970_resolution_switch_retires_retry_and_late_history', async () => {
    const { datafeed, widget, state, history, tick } = await setup();
    datafeed._subscribeCb?.(tick);
    const staleResult = datafeed._getBarsCb!;
    staleResult(history, {});
    const loads = datafeed._getBarsCalls.length;
    widget.chart().setResolution('5');
    vi.advanceTimersByTime(60_000);
    expect(datafeed._getBarsCalls).toHaveLength(loads);
    staleResult(makeBars(2, 99), {});
    expect(state._bars.at(-1).time).toBe(tick.time);
    datafeed._resolveSymbolCb?.(defaultSymbolInfo);
    datafeed._getBarsCb?.(makeBars(20, 1000000, 300000), {});
    expect(datafeed._subscribeCalls).toHaveLength(2);
    expect(datafeed._unsubscribeCalls).toHaveLength(1);
    expect(state._barGapRepair).toBeNull();
    widget.remove();
  });
  it('review_8970_real_feed_loss_supersedes_repair_and_restores_ticks', async () => {
    const { datafeed, widget, state, history, tick } = await setup();
    datafeed._subscribeCb?.(tick);
    const staleResult = datafeed._getBarsCb!;
    state._gapDetectionManager.start();
    vi.advanceTimersByTime(120_000);
    expect(datafeed._unsubscribeCalls).toHaveLength(1);
    const recovery = datafeed._getBarsCb!;
    staleResult(makeBars(1, 99), {});
    expect(state._bars.at(-1).time).toBe(tick.time);
    recovery([...history, tick], {});
    expect(datafeed._subscribeCalls).toHaveLength(2);
    datafeed._subscribeCb?.({ ...tick, close: 888 });
    expect(state._bars.at(-1).close).toBe(888);
    expect(state._barGapRepair).toBeNull();
    widget.remove();
  });
  it('review_8970_reset_without_gap_rearms_one_shot_callback', async () => {
    const { datafeed, widget, state, history } = await setup();
    const register = datafeed.subscribeBars.bind(datafeed);
    datafeed.subscribeBars = (info, resolution, onTick, guid, onReset) => {
      let spent = false;
      register(info, resolution, onTick, guid, () => {
        if (!spent) {
          spent = true;
          onReset();
        }
      });
    };
    state._subscribeToBars();
    const before = datafeed._subscribeCalls.length;
    datafeed._resetCb?.();
    datafeed._getBarsCb?.(history, {});
    expect(datafeed._subscribeCalls).toHaveLength(before + 1);
    const loads = datafeed._getBarsCalls.length;
    datafeed._resetCb?.();
    expect(datafeed._getBarsCalls.length).toBeGreaterThan(loads);
    widget.remove();
  });
  it.each(['success', 'error'] as const)('review_8970_gap_during_reset_rearms_callback_after_%s', async (result) => {
    const { datafeed, widget, state, history, tick } = await setup();
    // Model the real datafeed's reset callback, which is one-shot for each subscription.
    const register = datafeed.subscribeBars.bind(datafeed);
    datafeed.subscribeBars = (info, resolution, onTick, guid, onReset) => {
      let spent = false;
      register(info, resolution, onTick, guid, () => {
        if (!spent) {
          spent = true;
          onReset();
        }
      });
    };
    state._subscribeToBars();
    const before = datafeed._subscribeCalls.length;
    const loadsBeforeReset = datafeed._getBarsCalls.length;
    datafeed._resetCb?.();
    const resetResult = datafeed._getBarsCb;
    datafeed._subscribeCb?.(tick);
    expect(datafeed._getBarsCalls).toHaveLength(loadsBeforeReset + 1);
    expect(datafeed._getBarsCb).toBe(resetResult);
    expect(state._bars.at(-1).close).toBe(tick.close);
    expect(state._barGapRepair).toBeNull();
    if (result === 'success') datafeed._getBarsCb?.([...history, tick], {});
    else datafeed._getBarsErrCb?.('temporary');
    const loads = datafeed._getBarsCalls.length;
    datafeed._resetCb?.();
    expect(datafeed._getBarsCalls.length).toBeGreaterThan(loads);
    expect(datafeed._subscribeCalls.length).toBeGreaterThan(before);
    widget.remove();
  });
});

describe('TealchartWidget indicator warm-up history', () => {
  const HOUR = 60 * 60_000;
  const GRID = HOUR * HISTORY_ANCHOR_GRID_BARS;

  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0);
      return null;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('pages back to the warm-up start once a declaration reports it, ending on the grid', () => {
    const datafeed = createMockDatafeed();
    const widget = createWidget(datafeed);
    const latest = Math.floor(Date.UTC(2026, 10, 22) / GRID) * GRID + 77 * HOUR;
    const firstEarliest = latest - 299 * HOUR;
    completeInit(datafeed, makeBars(300, firstEarliest, HOUR));
    expect(datafeed._getBarsCalls).toHaveLength(1);

    (widget as any)._indicatorDeclarationMap.set('study_1', { historyRequirement: { bars: 501 } });
    (widget as any)._syncIndicatorHistoryWarmup();
    expect(datafeed._getBarsCalls).toHaveLength(2);
    expect((widget as any)._warmupBackfillPending).toBe(true);

    // Short page: the warm-up is still pending and paging continues.
    datafeed._getBarsCb?.(makeBars(100, firstEarliest - 100 * HOUR, HOUR), {});
    expect(datafeed._getBarsCalls).toHaveLength(3);
    expect((widget as any)._warmupBackfillPending).toBe(true);

    const countBack = datafeed._getBarsCalls.at(-1)!.periodParams.countBack!;
    const secondEarliest = firstEarliest - 100 * HOUR;
    datafeed._getBarsCb?.(makeBars(countBack, secondEarliest - countBack * HOUR, HOUR), {});

    expect(datafeed._getBarsCalls).toHaveLength(3);
    expect((widget as any)._warmupBackfillPending).toBe(false);
    const bars = (widget as any)._bars as Bar[];
    expect(bars[0]!.time % GRID).toBe(0);
    expect(bars[0]!.time).toBeLessThanOrEqual(latest - 801 * HOUR);

    widget.remove();
  });

  it('sizes a fresh load to a requirement it already knows', () => {
    const datafeed = createMockDatafeed();
    const widget = createWidget(datafeed);
    completeInit(datafeed, makeBars(300, Date.UTC(2026, 10, 1), HOUR));

    (widget as any)._indicatorDeclarationMap.set('study_1', { historyRequirement: { bars: 501 } });
    widget.setSymbol('ETHUSDT');
    datafeed._resolveSymbolCb?.(defaultSymbolInfo);

    expect(datafeed._getBarsCalls.at(-1)!.periodParams.countBack).toBeGreaterThan(801);

    widget.remove();
  });
});

// TEAL-852 review: the price-scale menu's Auto toggle changed the chart but not the saved layout.
describe('price-scale auto toggle persistence', () => {
  type State = {
    _chartStore: import('./state/chartState').ChartStore;
    _getCurrentSettings: () => ChartSettings;
    _handleLoadLayout: (settings: ChartSettings, warnings: string[], id: string, name: string) => void;
  };

  beforeEach(() => {
    widgetUiOptionsCalls.length = 0;
    clearPaneYOverridesCalls.count = 0;
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0);
      return null;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
  });

  afterEach(() => {
    clearChartStoreCache();
    vi.unstubAllGlobals();
  });

  function mount() {
    const datafeed = createMockDatafeed();
    const widget = createWidget(datafeed);
    completeInit(datafeed);
    const ui = widgetUiOptionsCalls.at(-1)!;
    return { datafeed, widget, ui, state: widget as unknown as State };
  }

  it('saves Auto off and on, and restores either onto a chart on the other setting', async () => {
    const { widget, ui, state } = mount();
    let savedContent = '';
    const adapter = {
      saveChart: vi.fn(async (chart: { content: string }) => {
        savedContent = chart.content;
        return 'saved';
      }),
      getChartContent: async () => savedContent,
      getAllCharts: async () => [],
      removeChart: async () => undefined,
    };

    state._chartStore.isDirty.set(false);
    ui.onAutoScaleDisabled!('main');
    expect(state._chartStore.isDirty.get()).toBe(true);
    await saveTealchartLayout(state._getCurrentSettings(), 'Manual', adapter);
    const manual = await loadAsTealchart('saved', adapter);
    expect(manual.data.autoScale).toBe(false);

    state._chartStore.isDirty.set(false);
    ui.onAutoScaleEnabled!('main');
    expect(state._chartStore.isDirty.get()).toBe(true);
    expect(state._getCurrentSettings().autoScale).toBe(true);

    state._handleLoadLayout(manual.data, manual.warnings, 'saved', 'Manual');
    expect(ui.isAutoScale!('main')).toBe(false);
    // Auto turned back on after loading a manual layout saves true, not the loaded false.
    ui.onAutoScaleEnabled!('main');
    expect(state._getCurrentSettings().autoScale).toBe(true);

    ui.onAutoScaleDisabled!('main');
    state._handleLoadLayout({ ...manual.data, autoScale: true }, [], 'auto', 'Auto');
    expect(ui.isAutoScale!('main')).toBe(true);
    expect(state._getCurrentSettings().autoScale).toBe(true);

    ui.onAutoScaleDisabled!('main');
    state._chartStore.isDirty.set(false);
    ui.onResetViewport!();
    expect(state._getCurrentSettings().autoScale).toBe(true);
    expect(state._chartStore.isDirty.get()).toBe(true);
    widget.remove();
  });

  it('leaves the layout clean when Auto is turned on for panes already auto, as Reset price scale does', () => {
    const { widget, ui, state } = mount();
    state._chartStore.isDirty.set(false);
    ui.onAutoScaleEnabled!('main');
    ui.onAutoScaleEnabled!('pane_1');
    expect(state._chartStore.isDirty.get()).toBe(false);
    widget.remove();
  });

  it('drops a manual indicator range with its auto-scale flag on a market switch', () => {
    const { datafeed, widget, ui, state } = mount();
    ui.onAutoScaleDisabled!('main');
    ui.onAutoScaleDisabled!('pane_1');
    const cleared = clearPaneYOverridesCalls.count;

    widget.chart().setResolution('5' as ResolutionString);
    datafeed._resolveSymbolCb?.(defaultSymbolInfo);

    expect(ui.isAutoScale!('pane_1')).toBe(true);
    expect(clearPaneYOverridesCalls.count).toBeGreaterThan(cleared);
    expect(state._getCurrentSettings().autoScale).toBe(true);
    widget.remove();
  });

  it('drops manual indicator ranges when a layout replaces the indicators, keeping its main-pane setting', () => {
    const { widget, ui, state } = mount();
    ui.onAutoScaleDisabled!('pane_1');
    const cleared = clearPaneYOverridesCalls.count;

    state._handleLoadLayout({ ...state._getCurrentSettings(), autoScale: false }, [], 'manual', 'Manual');

    expect(ui.isAutoScale!('pane_1')).toBe(true);
    expect(ui.isAutoScale!('main')).toBe(false);
    expect(clearPaneYOverridesCalls.count).toBeGreaterThan(cleared);
    widget.remove();
  });
});
