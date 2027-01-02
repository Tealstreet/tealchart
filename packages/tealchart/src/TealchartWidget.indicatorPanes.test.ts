import type { PaneManager } from './rendering/PaneManager';
import type { ViewportController } from './viewport/ViewportController';
import type { ChartPane,ResolutionString, TealchartWidgetOptions } from './types';
import type { CustomIndicatorEditorActions } from './ui/IndicatorsModal';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createUserDrawingState } from './drawings';
import { getIndicatorById } from './indicators/builtinIndicators';
import { clearChartStoreCache, DEFAULT_CHART_SETTINGS, getChartStore, type ChartSettings } from './state/chartState';
import { TealchartWidget } from './TealchartWidget';
import { fromTvFormat } from './transformer/fromTvFormat';
import { toTvFormat } from './transformer/toTvFormat';

const addIndicatorOptions: { onAddIndicator?: (indicator: unknown) => void; customIndicatorEditor?: CustomIndicatorEditorActions } = {};
/** Delays the script of a study, by its place among those added. */
const scriptDelays: number[] = [];
const addedScripts: Array<{ studyId: string; code: string; inputs?: Record<string, unknown> }> = [];

// The widget calls a wide surface on its UI; this test cares about none of it,
// so every method is a no-op and only onAddIndicator is captured.
vi.mock('./ui/TealchartWidgetUI', () => ({
  TealchartWidgetUI: class {
    constructor(options: { onAddIndicator?: (indicator: unknown) => void; customIndicatorEditor?: CustomIndicatorEditorActions }) {
      addIndicatorOptions.onAddIndicator = options.onAddIndicator;
      addIndicatorOptions.customIndicatorEditor = options.customIndicatorEditor;
      return new Proxy(this, {
        get: (target, prop) => (prop in target ? Reflect.get(target, prop) : () => undefined),
      });
    }
  },
}));

// The real manager awaits a worker "ready" message that a stub Worker never
// sends, so createStudy would never resolve and the assertion would be vacuous.
vi.mock('./tealscript/TealscriptManager', () => ({
  TealscriptManager: class {
    async addScript(studyId: string, code: string, inputs?: Record<string, unknown>) {
      addedScripts.push({ studyId, code, inputs });
      const delay = scriptDelays[addedScripts.length - 1];
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
      if (code.includes('broken script')) throw new Error('broken');
    }
    removeScript() {}
    setBars() {}
    updateBar() {}
    setInputs() {}
    dispose() {}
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

vi.mock('./GapDetectionManager', () => ({
  GapDetectionManager: class {
    start() {}
    stop() {}
    dispose() {}
    onBars() {}
  },
}));

interface WidgetInternals {
  _paneManager: { getIndicatorPanes: () => ChartPane[] };
  _handleLoadLayout: (settings: ChartSettings, warnings: string[], layoutId: string, layoutName: string) => void;
  _getCurrentSettings: () => ChartSettings;
}

const internals = (widget: TealchartWidget) => widget as unknown as WidgetInternals;
const paneMembers = (widget: TealchartWidget) =>
  internals(widget)
    ._paneManager.getIndicatorPanes()
    .map((pane) => pane.indicatorIds?.length);
const paneIds = (widget: TealchartWidget) =>
  internals(widget)
    ._paneManager.getIndicatorPanes()
    .map(({ id }) => id);
const drawingOn = (id: string, paneId: string) => ({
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
const savedIndicator = (builtinId: string, createdAt: number, inputs: Record<string, unknown> = {}) => ({
  id: `${builtinId}_${createdAt}`,
  name: builtinId,
  builtinId,
  inputs,
  isVisible: true,
  createdAt,
});
/** The layout as it comes back from the store: through the saved format and out again. */
const saveAndReload = (settings: ChartSettings) => fromTvFormat(toTvFormat(settings, 'Layout').content).data;

function createWidget(overrides: Partial<TealchartWidgetOptions> = {}): TealchartWidget {
  const container = document.createElement('div');
  return new TealchartWidget(container, {
    container,
    symbol: 'BTCUSDT',
    interval: '60' as ResolutionString,
    datafeed: {
      onReady: (cb: (configuration: unknown) => void) => setTimeout(() => cb({}), 0),
      resolveSymbol: () => {},
      getBars: () => {},
      subscribeBars: () => {},
      unsubscribeBars: () => {},
searchSymbols: () => {},
    } as unknown as TealchartWidgetOptions['datafeed'],
    gapDetection: { enabled: false },
    disableDebugOverlay: true,
    disable_default_layout_persistence: true,
    createTealscriptWorker: () =>
      ({
        postMessage() {},
        addEventListener() {},
        removeEventListener() {},
        terminate() {},
      }) as unknown as Worker,
    ...overrides,
  });
}

describe('TealchartWidget indicator panes', () => {
  beforeEach(() => {
    clearChartStoreCache();
    addIndicatorOptions.onAddIndicator = undefined;
    addedScripts.length = 0;
    scriptDelays.length = 0;
  });

  // Both the study-create callback and the createStudy().then() used to register
  // a pane, so every non-overlay indicator arrived as two identical panes and
  // had to be removed twice. Native never did this — it registers once.
  it('retains editor actions while UI creation is pending', () => {
    const widget = createWidget();
    const pending = widget as unknown as { _ui: unknown; _ensureUI: () => void };
    pending._ui = null;
    const actions = { onNew: vi.fn(), onEdit: vi.fn() };
    widget.setCustomIndicatorEditor(actions);
    pending._ensureUI();
    expect(addIndicatorOptions.customIndicatorEditor).toBe(actions);
    widget.setCustomIndicatorEditor(undefined);
    pending._ui = null;
    pending._ensureUI();
    expect(addIndicatorOptions.customIndicatorEditor).toBeUndefined();
    widget.remove();
  });

  it('gives a non-overlay indicator exactly one pane', async () => {
    const widget = createWidget();
    const macd = getIndicatorById('macd');
    expect(macd).toBeDefined();
    expect(macd?.overlay).toBe(false);

    expect(addIndicatorOptions.onAddIndicator).toBeInstanceOf(Function);
    addIndicatorOptions.onAddIndicator?.(macd);

    await vi.waitFor(() => {
      const panes = (widget as unknown as WidgetInternals)._paneManager.getIndicatorPanes();
      expect(panes).toHaveLength(1);
    });

    const panes = (widget as unknown as WidgetInternals)._paneManager.getIndicatorPanes();
    expect(panes[0].indicatorIds).toHaveLength(1);

    widget.remove();
  });

  // This call site handed `request.name` straight to the compiler, so a built-in
  // id arrived as literal Tealscript: the study was created, nothing plotted.
  // Native has always resolved the id through the registry.
  it('compiles a built-in id as its registry code, not as literal source', async () => {
    const widget = createWidget();
    const macd = getIndicatorById('macd');
    expect(macd?.code).toBeTruthy();

    await widget.activeChart().createStudy('macd', false, false);

    await vi.waitFor(() => expect(addedScripts).toHaveLength(1));
    expect(addedScripts[0].code).toBe(macd?.code);
    expect(addedScripts[0].code).not.toBe('macd');

    widget.remove();
  });

  it('still treats raw Tealscript source as the code it is', async () => {
    const widget = createWidget();
    const source = '//@version=1\nplot(close)';

    await widget.activeChart().createStudy(source, true, false);

    await vi.waitFor(() => expect(addedScripts).toHaveLength(1));
    expect(addedScripts[0].code).toBe(source);

    widget.remove();
  });

  it('rehydrates loaded layout indicators into live scripts', async () => {
    const widget = createWidget();
    const momentum = getIndicatorById('momentum');
    const bands = getIndicatorById('bollinger-bands');
    expect(momentum?.code).toBeTruthy();
    expect(bands?.code).toBeTruthy();

    const settings: ChartSettings = {
      ...DEFAULT_CHART_SETTINGS,
      indicators: [
        {
          id: 'momentum_layout_1',
          name: 'Momentum',
          builtinId: 'momentum',
          inputs: { length: 10 },
          isVisible: true,
          createdAt: 1,
        },
        {
          id: 'bands_layout_1',
          name: 'Bollinger Bands',
          builtinId: 'bollinger-bands',
          inputs: { length: 20, mult: 2 },
          isVisible: true,
          createdAt: 2,
        },
      ],
    };

    (widget as unknown as WidgetInternals)._handleLoadLayout(settings, [], 'layout-1', 'Default');

    await vi.waitFor(() => expect(addedScripts).toHaveLength(2));
    expect(addedScripts.map((script) => script.code)).toEqual([momentum?.code, bands?.code]);

    widget.remove();
  });

  it('adds CCI on the typical price and keeps it there after a reload', async () => {
    const widget = createWidget();
    await widget.activeChart().addBuiltinIndicator('cci');
    expect(addedScripts[0].inputs).toEqual({ input_Length: 20, input_Source: 'hlc3' });

    const saved = saveAndReload(internals(widget)._getCurrentSettings());
    internals(widget)._handleLoadLayout(saved, [], 'layout-1', 'Default');
    await vi.waitFor(() => expect(addedScripts).toHaveLength(2));
    expect(addedScripts[1].inputs).toEqual({ input_Length: 20, input_Source: 'hlc3' });
    widget.remove();
  });

  it('opens a CCI saved before it had a source on the close, with its length', async () => {
    const widget = createWidget();
    const settings = { ...DEFAULT_CHART_SETTINGS, indicators: [savedIndicator('cci', 1, { input_Length: 50 })] };
    internals(widget)._handleLoadLayout(saveAndReload(settings), [], 'layout-1', 'Default');
    await vi.waitFor(() => expect(addedScripts).toHaveLength(1));
    expect(addedScripts[0].inputs).toEqual({ input_Length: 50, input_Source: 'close' });
    widget.remove();
  });

  it('gives RSI, Stochastic, ADX and RSI with Signals a pane each, before and after a reload', async () => {
    const widget = createWidget();
    for (const id of ['rsi', 'stochastic', 'adx', 'rsi-signals']) await widget.activeChart().addBuiltinIndicator(id);
    expect(paneMembers(widget)).toEqual([1, 1, 1, 1]);

    const saved = saveAndReload(internals(widget)._getCurrentSettings());
    internals(widget)._handleLoadLayout(saved, [], 'layout-1', 'Default');
    await vi.waitFor(() => expect(addedScripts).toHaveLength(8));
    await vi.waitFor(() => expect(paneMembers(widget)).toEqual([1, 1, 1, 1]));
    widget.remove();
  });

  it('opens a layout saved with a shared pane as it was saved, and puts a new oscillator in its own', async () => {
    const widget = createWidget();
    const settings = {
      ...DEFAULT_CHART_SETTINGS,
      indicators: [savedIndicator('rsi', 1), savedIndicator('stochastic', 2), savedIndicator('macd', 3)],
    };
    internals(widget)._handleLoadLayout(saveAndReload(settings), [], 'layout-1', 'Default');
    await vi.waitFor(() => expect(paneMembers(widget)).toEqual([2, 1]));

    await widget.activeChart().addBuiltinIndicator('adx');
    expect(paneMembers(widget)).toEqual([2, 1, 1]);

    const saved = saveAndReload(internals(widget)._getCurrentSettings());
    expect(saved.indicators.map(({ builtinId, ownPane }) => [builtinId, ownPane])).toEqual([
      ['rsi', undefined],
      ['stochastic', undefined],
      ['macd', undefined],
      ['adx', true],
    ]);
    internals(widget)._handleLoadLayout(saved, [], 'layout-1', 'Default');
    await vi.waitFor(() => expect(addedScripts).toHaveLength(8));
    await vi.waitFor(() => expect(paneMembers(widget)).toEqual([2, 1, 1]));
    widget.remove();
  });

  it('keeps the panes of an indicator template', async () => {
    const widget = createWidget();
    for (const id of ['rsi', 'stochastic']) await widget.activeChart().addBuiltinIndicator(id);
    const template = widget.activeChart().createStudyTemplate({});
    widget.activeChart().applyStudyTemplate(template);
    await vi.waitFor(() => expect(addedScripts).toHaveLength(4));
    await vi.waitFor(() => expect(paneMembers(widget)).toEqual([1, 1]));
    widget.remove();
  });

  it('keeps every pane id through a reload and on another chart, whichever script loads first', async () => {
    const widget = createWidget();
    for (const id of ['rsi', 'macd', 'adx']) await widget.activeChart().addBuiltinIndicator(id);
    const ids = paneIds(widget);
    const saved = saveAndReload(internals(widget)._getCurrentSettings());
    expect(saved.indicators.map(({ paneId }) => paneId)).toEqual(ids);
    expect(ids).toEqual(saved.indicators.map(({ id }) => `pane:${id}`));
    widget.remove();

    clearChartStoreCache();
    const other = createWidget();
    scriptDelays.push(...[0, 0, 0, 30, 15, 0]);
    internals(other)._handleLoadLayout(saved, [], 'layout-1', 'Default');
    await vi.waitFor(() => expect(addedScripts).toHaveLength(6));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(paneIds(other)).toEqual(ids);
    other.remove();
  });

  it('moves drawings on numbered panes to the pane that had the number, in every market', () => {
    const widget = createWidget();
    const settings: ChartSettings = {
      ...DEFAULT_CHART_SETTINGS,
      symbol: 'BTCUSDT',
      indicators: [savedIndicator('ema', 1), savedIndicator('rsi', 2), savedIndicator('stochastic', 3), savedIndicator('macd', 4)],
      userDrawingState: createUserDrawingState({
        drawings: [drawingOn('price', 'main'), drawingOn('shared', 'pane_1'), drawingOn('second', 'pane_2'), drawingOn('none', 'pane_3')],
      }),
      marketDrawings: { ETHUSDT: [drawingOn('eth', 'pane_2')] },
    };
    internals(widget)._handleLoadLayout(settings, [], 'layout-1', 'Default');
    const saved = internals(widget)._getCurrentSettings();
    expect(saved.userDrawingState?.drawings.map(({ paneId }) => paneId)).toEqual([
      'main',
      'pane:rsi_2',
      'pane:macd_4',
      'pane_3',
    ]);
    expect(saved.marketDrawings?.ETHUSDT?.map(({ paneId }) => paneId)).toEqual(['pane:macd_4']);
    widget.remove();
  });

  const custom = (overlay = false) => ({
    id: 'custom',
    name: 'Custom',
    category: 'other' as const,
    overlay,
    code: 'plot(close)',
    sourceKind: 'custom_tealchart_study' as const,
    sourceId: 'row',
  });
  const savedCustom = { ...savedIndicator('custom', 1), sourceKind: 'custom_tealchart_study' as const, sourceId: 'row' };
  const panesOf = ({ userDrawingState }: ChartSettings) => userDrawingState?.drawings.map(({ paneId }) => paneId);

  it('leaves the drawings of a layout with an indicator it does not know where they are', () => {
    const widget = createWidget();
    const settings: ChartSettings = {
      ...DEFAULT_CHART_SETTINGS,
      indicators: [savedCustom, savedIndicator('macd', 2)],
      userDrawingState: createUserDrawingState({ drawings: [drawingOn('a', 'pane_1'), drawingOn('b', 'pane_2')] }),
    };
    internals(widget)._handleLoadLayout(settings, [], 'layout-1', 'Default');
    const saved = internals(widget)._getCurrentSettings();
    expect(panesOf(saved)).toEqual(['pane_1', 'pane_2']);
    // Nothing it only guessed is saved.
    expect(saved.indicators.map(({ paneId }) => paneId)).toEqual([undefined, undefined]);
    expect(saved.indicators.every((indicator) => !('paneId' in indicator))).toBe(true);
    widget.remove();
    // Saved like that and opened by a chart that knows it, the numbers can be read.
    for (const [overlay, expected] of [
      [false, ['pane:custom_1', 'pane:macd_2']],
      [true, ['pane:macd_2', 'pane_2']],
    ] as const) {
      clearChartStoreCache();
      const other = createWidget({ customTealscriptIndicators: [custom(overlay)] });
      internals(other)._handleLoadLayout(saveAndReload(saved), [], 'layout-1', 'Default');
      expect(panesOf(internals(other)._getCurrentSettings())).toEqual(expected);
      other.remove();
    }
  });

  it('keeps the shared pane of an indicator that comes after the layout', async () => {
    const widget = createWidget();
    const settings: ChartSettings = {
      ...DEFAULT_CHART_SETTINGS,
      indicators: [savedCustom, savedIndicator('rsi', 2), savedIndicator('macd', 3)],
      // The second one was drawn while the RSI was in the pane this chart guessed.
      userDrawingState: createUserDrawingState({ drawings: [drawingOn('onMacd', 'pane_2'), drawingOn('since', 'pane:rsi_2')] }),
    };
    internals(widget)._handleLoadLayout(settings, [], 'layout-1', 'Default');
    await vi.waitFor(() => expect(addedScripts).toHaveLength(2));
    await new Promise((resolve) => setTimeout(resolve));
    expect(paneIds(widget)).toEqual(['pane:rsi_2', 'pane:macd_3']);
    const panes = (widget as unknown as { _paneManager: PaneManager })._paneManager;
    const view = (widget as unknown as { _viewportController: ViewportController })._viewportController;
    panes.setPaneHeightRatios([{ paneId: 'pane:rsi_2', heightRatio: 0.33 }]);
    panes.setPaneManualRange('pane:rsi_2', 20, 40);
    view.disableAutoScale('pane:rsi_2');
    widget.setCustomTealscriptIndicators([{ ...custom(), yAxisRange: { min: 0, max: 100 } }]);
    const saved = internals(widget)._getCurrentSettings();
    expect(saved.indicators.map(({ paneId }) => paneId)).toEqual(['pane:custom_1', 'pane:custom_1', 'pane:macd_3']);
    expect(panesOf(saved)).toEqual(['pane:macd_3', 'pane:custom_1']);
    // The pane stays where it was, as high and scaled as before.
    expect(paneIds(widget)).toEqual(['pane:custom_1', 'pane:macd_3']);
    expect(panes.getIndicatorPanes()[0]).toMatchObject({ heightRatio: 0.33, yMin: 20, yMax: 40, autoScale: false });
    expect(view.isAutoScale('pane:custom_1')).toBe(false);
    widget.remove();
  });

  it('gives two their own panes when they shared one only by guess', async () => {
    const widget = createWidget({ customTealscriptIndicators: [{ ...custom(), yAxisRange: { min: 0, max: 100 } }] });
    const late = { ...savedCustom, id: 'late_0', builtinId: 'late', sourceId: 'other' };
    const settings = { ...DEFAULT_CHART_SETTINGS, indicators: [late, savedCustom, savedIndicator('rsi', 2)] };
    internals(widget)._handleLoadLayout(settings, [], 'layout-1', 'Default');
    await vi.waitFor(() => expect(addedScripts).toHaveLength(2));
    await new Promise((resolve) => setTimeout(resolve));
    expect(paneMembers(widget)).toEqual([2]);
    const lateCustom = { ...custom(true), id: 'late', sourceId: 'other' };
    widget.setCustomTealscriptIndicators([lateCustom, { ...custom(), yAxisRange: { min: 0, max: 1 } }]);
    const saved = internals(widget)._getCurrentSettings();
    expect(saved.indicators.map(({ paneId }) => paneId)).toEqual([undefined, 'pane:custom_1', 'pane:rsi_2']);
    expect(paneIds(widget)).toEqual(['pane:custom_1', 'pane:rsi_2']);
    expect(paneMembers(widget)).toEqual([1, 1]);
    widget.remove();
  });

  it('moves a drag and a stroke along, and knows the late indicator under a new catalog id', () => {
    const widget = createWidget();
    const startDrawing = drawingOn('dragged', 'pane_2');
    const settings: ChartSettings = {
      ...DEFAULT_CHART_SETTINGS,
      indicators: [savedCustom, savedIndicator('macd', 2)],
      userDrawingState: createUserDrawingState({ drawings: [startDrawing] }),
    };
    internals(widget)._handleLoadLayout(settings, [], 'layout-1', 'Default');
    const held = widget as unknown as {
      _userDrawingEditDrag: unknown;
      _userDrawingState: { draft: { paneId: string } | null };
    };
    held._userDrawingEditDrag = { selection: { drawingId: 'dragged' }, startDrawing, startDrawings: [startDrawing] };
    held._userDrawingState = { ...held._userDrawingState, draft: { tool: 'brush', paneId: 'pane_1', anchors: [] } as never };
    widget.setCustomTealscriptIndicators([{ ...custom(), id: 'renamed' }]);
    expect(panesOf(internals(widget)._getCurrentSettings())).toEqual(['pane:macd_2']);
    expect(held._userDrawingEditDrag).toMatchObject({
      startDrawing: { paneId: 'pane:macd_2' },
      startDrawings: [{ paneId: 'pane:macd_2' }],
    });
    expect(held._userDrawingState.draft!.paneId).toBe('pane:custom_1');
    held._userDrawingEditDrag = null;
    widget.remove();
  });

  it.each(['in another chart', 'on the same store'])(
    'keeps what the numbers mean after an indicator was removed and the layout saved, read %s',
    async (where) => {
      const store = getChartStore('removed');
      const widget = createWidget({ chartKey: 'removed' });
      const drawings = [drawingOn('onRsi', 'pane_1'), drawingOn('onCustom', 'pane_2'), drawingOn('onMacd', 'pane_3')];
      const settings: ChartSettings = {
        ...DEFAULT_CHART_SETTINGS,
        indicators: [savedIndicator('rsi', 0), savedCustom, savedIndicator('stochastic', 2), savedIndicator('macd', 3)],
        userDrawingState: createUserDrawingState({ drawings }),
      };
      internals(widget)._handleLoadLayout(settings, [], 'layout-1', 'Default');
      await vi.waitFor(() => expect(addedScripts).toHaveLength(3));
      await new Promise((resolve) => setTimeout(resolve));
      const handler = widget as unknown as { _handleRemoveIndicator: (id: string) => void };
      handler._handleRemoveIndicator(widget.activeChart().getAllStudies()[0]!.id);
      const saved = saveAndReload(internals(widget)._getCurrentSettings());
      expect(saved.indicators.map(({ builtinId }) => builtinId)).toEqual(['custom', 'stochastic', 'macd']);
      widget.remove();

      const isSameStore = where === 'on the same store';
      if (isSameStore) store.settings.setKey('userDrawingState', saved.userDrawingState);
      else clearChartStoreCache();
      const other = createWidget({ chartKey: 'removed', customTealscriptIndicators: [custom()] });
      if (isSameStore) (other as unknown as { _restorePersistedIndicators(): void })._restorePersistedIndicators();
      else internals(other)._handleLoadLayout(saved, [], 'layout-1', 'Default');
      const read = internals(other)._getCurrentSettings();
      expect(panesOf(read)).toEqual(['pane:rsi_0', 'pane:custom_1', 'pane:macd_3']);
      // The one that shared the pane of the removed one stays in it.
      expect(read.indicators.map(({ paneId }) => paneId)).toEqual(['pane:custom_1', 'pane:rsi_0', 'pane:macd_3']);
      expect([read.unreadPanes, 'unreadPanes' in JSON.parse(JSON.stringify(read))]).toEqual([undefined, false]);
      other.remove();
    },
  );

  it.each(['with the chart', 'after the layout'])(
    'reads past a removed indicator that no chart will know again, once the host said its list is complete %s',
    (when) => {
      const isLate = when === 'after the layout';
      const widget = createWidget(isLate ? {} : { customTealscriptIndicatorsComplete: true });
      const settings = {
        ...DEFAULT_CHART_SETTINGS,
        indicators: [savedIndicator('rsi', 0), savedIndicator('macd', 2)],
        // The last two are what a damaged store could hold.
        unreadPanes: [savedIndicator('rsi', 0), savedIndicator('macd', 2), savedCustom, null, 'text'],
        userDrawingState: createUserDrawingState({ drawings: [drawingOn('a', 'pane_1'), drawingOn('b', 'pane_2')] }),
      } as unknown as ChartSettings;
      internals(widget)._handleLoadLayout(settings, [], 'layout-1', 'Default');
      if (isLate) {
        const unread = internals(widget)._getCurrentSettings();
        expect([panesOf(unread), unread.unreadPanes?.length]).toEqual([['pane_1', 'pane_2'], 3]);
        widget.setCustomTealscriptIndicators([], { isComplete: true });
      }
      const read = internals(widget)._getCurrentSettings();
      expect([panesOf(read), read.unreadPanes]).toEqual([['pane:rsi_0', 'pane:macd_2'], undefined]);
      widget.remove();
    },
  );

  const removedCustom = (): ChartSettings => ({
    ...DEFAULT_CHART_SETTINGS,
    indicators: [savedIndicator('macd', 2)],
    unreadPanes: [savedCustom, savedIndicator('macd', 2)],
    userDrawingState: createUserDrawingState({ drawings: [drawingOn('onMacd', 'pane_2')] }),
  });

  it.each(['in the options', 'later'])('waits for the whole list when the host gives an empty one first, %s', (when) => {
    const isLater = when === 'later';
    const widget = createWidget(isLater ? {} : { customTealscriptIndicators: [] });
    internals(widget)._handleLoadLayout(removedCustom(), [], 'layout-1', 'Default');
    if (isLater) widget.setCustomTealscriptIndicators([]);
    const unread = internals(widget)._getCurrentSettings();
    expect([panesOf(unread), unread.unreadPanes?.length]).toEqual([['pane_2'], 2]);
    widget.setCustomTealscriptIndicators([custom()], { isComplete: true });
    const read = internals(widget)._getCurrentSettings();
    expect([panesOf(read), read.unreadPanes]).toEqual([['pane:macd_2'], undefined]);
    widget.remove();
  });

  it('knows a removed script under a new catalog id at once when the layout loads', () => {
    const widget = createWidget({
      customTealscriptIndicators: [{ ...custom(), id: 'renamed' }],
      customTealscriptIndicatorsComplete: true,
    });
    internals(widget)._handleLoadLayout(removedCustom(), [], 'layout-1', 'Default');
    const read = internals(widget)._getCurrentSettings();
    expect([panesOf(read), read.unreadPanes]).toEqual([['pane:macd_2'], undefined]);
    widget.remove();
  });

  it('reads the numbers as the layout was loaded, whatever was added and removed since', async () => {
    const widget = createWidget();
    const settings: ChartSettings = {
      ...DEFAULT_CHART_SETTINGS,
      indicators: [savedCustom, savedIndicator('macd', 2)],
      userDrawingState: createUserDrawingState({ drawings: [drawingOn('onMacd', 'pane_2')] }),
    };
    internals(widget)._handleLoadLayout(settings, [], 'layout-1', 'Default');
    await vi.waitFor(() => expect(addedScripts).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve));
    const handler = widget as unknown as { _handleRemoveIndicator: (id: string) => void };
    handler._handleRemoveIndicator(widget.activeChart().getAllStudies()[0]!.id);
    await widget.activeChart().addBuiltinIndicator('rsi');
    widget.setCustomTealscriptIndicators([custom()]);
    expect(panesOf(internals(widget)._getCurrentSettings())).toEqual(['pane:macd_2']);
    expect(paneIds(widget)).not.toContain('pane:macd_2');
    widget.remove();
  });

  it.each([
    ['on a pane', false, ['pane:custom_1', 'pane:macd_2']],
    ['on the price', true, ['pane:macd_2', 'pane_2']],
  ])('moves them once the host brings that indicator, here one %s', (_place, overlay, expected) => {
    const widget = createWidget();
    const drawings = [drawingOn('a', 'pane_1'), drawingOn('b', 'pane_2')];
    const settings: ChartSettings = {
      ...DEFAULT_CHART_SETTINGS,
      indicators: [savedCustom, savedIndicator('macd', 2)],
      userDrawingState: createUserDrawingState({ drawings }),
    };
    internals(widget)._handleLoadLayout(settings, [], 'layout-1', 'Default');
    widget.setCustomTealscriptIndicators([custom(overlay)]);
    expect(panesOf(internals(widget)._getCurrentSettings())).toEqual(expected);
    widget.remove();
  });

  it('never moves a drawing left on a number once the layout has pane ids', async () => {
    const widget = createWidget();
    const settings: ChartSettings = {
      ...DEFAULT_CHART_SETTINGS,
      indicators: [savedIndicator('rsi', 1)],
      userDrawingState: createUserDrawingState({ drawings: [drawingOn('orphan', 'pane_2')] }),
    };
    internals(widget)._handleLoadLayout(settings, [], 'layout-1', 'Default');
    await widget.activeChart().addBuiltinIndicator('macd');
    internals(widget)._handleLoadLayout(saveAndReload(internals(widget)._getCurrentSettings()), [], 'layout-1', 'Default');
    expect(paneIds(widget)).toHaveLength(2);
    expect(panesOf(internals(widget)._getCurrentSettings())).toEqual(['pane_2']);
    widget.remove();
  });

  it('opens a chart built again on its kept store with the same panes, its old drawings moved', async () => {
    const store = getChartStore('kept');
    store.settings.setKey('symbol', 'BTCUSDT');
    store.settings.setKey('indicators', [savedIndicator('rsi', 1), savedIndicator('macd', 2)]);
    store.settings.setKey('userDrawingState', createUserDrawingState({ drawings: [drawingOn('a', 'pane_2')] }));
    const open = async () => {
      const widget = createWidget({ chartKey: 'kept' });
      (widget as unknown as { _restorePersistedIndicators: () => void })._restorePersistedIndicators();
      await vi.waitFor(() => expect(paneIds(widget)).toEqual(['pane:rsi_1', 'pane:macd_2']));
      const saved = internals(widget)._getCurrentSettings();
      expect(panesOf(saved)).toEqual(['pane:macd_2']);
      expect(saved.indicators.map(({ paneId }) => paneId)).toEqual(['pane:rsi_1', 'pane:macd_2']);
      widget.remove();
      return saved;
    };
    const saved = await open();
    store.settings.setKey('userDrawingState', saved.userDrawingState);
    await open();
  });

  it('keeps a shared pane through a template and the saved format after its opener left', () => {
    const widget = createWidget();
    const indicators = [{ ...savedIndicator('stochastic', 2), paneId: 'pane:rsi_1' }];
    const settings: ChartSettings = { ...DEFAULT_CHART_SETTINGS, indicators };
    expect(saveAndReload(settings).indicators[0]!.paneId).toBe('pane:rsi_1');
    internals(widget)._handleLoadLayout(settings, [], 'layout-1', 'Default');
    const chart = widget.activeChart();
    chart.applyStudyTemplate(JSON.parse(JSON.stringify(chart.createStudyTemplate({}))));
    expect(internals(widget)._getCurrentSettings().indicators[0]!.paneId).toBe('pane:rsi_1');
    widget.remove();
  });

  it('saves indicators added at once in the order of their panes', async () => {
    const widget = createWidget();
    scriptDelays.push(20, 0);
    await Promise.all(['rsi', 'macd'].map((id) => widget.activeChart().addBuiltinIndicator(id)));
    const { indicators } = saveAndReload(internals(widget)._getCurrentSettings());
    expect(indicators.map(({ builtinId }) => builtinId)).toEqual(['rsi', 'macd']);
    expect(indicators.map(({ paneId }) => paneId)).toEqual(paneIds(widget));
    widget.remove();
  });

  it('leaves no pane behind when a script fails to load', async () => {
    const widget = createWidget();
    expect(await widget.activeChart().createStudy('// broken script', false, false)).toBeNull();
    expect(paneIds(widget)).toEqual([]);
    widget.remove();
  });

  it('tells of every change of its indicators, and not of a layout that brings the same ones', async () => {
    const widget = createWidget();
    const chart = widget.activeChart();
    const nextTask = () => new Promise((resolve) => setTimeout(resolve));
    const reports: string[][] = [];
    chart.indicatorsChanged().subscribe(null, (changes) => reports.push(changes.map(({ type }) => type)));

    const study = (await chart.addBuiltinIndicator('rsi'))!;
    await nextTask();
    widget.setStudyInputs(study.getId(), { input_Length: 7 });
    await nextTask();
    widget.setStudyStyleOverrides(study.getId(), [{ plotId: 'plot_0', color: '#ff0000' }]);
    await nextTask();
    expect(chart.getIndicators()).toMatchObject([{ builtinId: 'rsi', inputs: { input_Length: 7 }, isVisible: true }]);

    internals(widget)._handleLoadLayout(internals(widget)._getCurrentSettings(), [], 'layout-1', 'Default');
    await vi.waitFor(() => expect(addedScripts).toHaveLength(2));
    await nextTask();
    internals(widget)._handleLoadLayout({ ...DEFAULT_CHART_SETTINGS, indicators: [] }, [], 'layout-2', 'Empty');
    await nextTask();
    expect(reports).toEqual([['added'], ['settings'], ['settings'], ['removed']]);
    widget.remove();
  });
});
