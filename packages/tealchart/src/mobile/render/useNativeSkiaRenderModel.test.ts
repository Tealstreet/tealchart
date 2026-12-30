import type { Bar, OrderLineRenderData, PositionLineRenderData, PriceLine } from '../../types';

import { describe, expect, it, vi } from 'vitest';

import { DEFAULT_RENDER_OPTIONS } from '../../types';
import { NATIVE_PRICE_AXIS_TAG_SIZING } from '../../utils/priceAxisTagSizing';
import { NATIVE_LEFT_TOOL_RAIL_TOGGLE_WIDTH } from '../utils/leftToolRailLayout';
import { createNativeChartFrameFromPanes } from './nativeChartFrame';
import { createNativeChartProjection } from './nativeProjection';
import { useNativeSkiaRenderModel } from './useNativeSkiaRenderModel';

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>();
  return {
    ...actual,
    useMemo: <T>(factory: () => T) => factory(),
    useCallback: <T>(callback: T) => callback,
    useRef: <T>(initialValue: T) => ({ current: initialValue }),
    useLayoutEffect: (effect: () => void) => {
      effect();
    },
  };
});

const frame = createNativeChartFrameFromPanes({
  dimensions: {
    width: 390,
    height: 480,
    margins: { bottom: 32, left: 62, right: 76, top: 36 },
  },
  panes: [{ id: 'main', type: 'main', top: 36, height: 412, yMin: 62000, yMax: 66000 }],
});

const projection = createNativeChartProjection({
  frame,
  viewport: {
    startTime: 0,
    endTime: 2_700,
    priceMin: 62000,
    priceMax: 66000,
  },
});

const bars: Bar[] = [
  { time: 0, open: 63700, high: 63800, low: 63600, close: 63750, volume: 100 },
  { time: 900, open: 63750, high: 63900, low: 63650, close: 63850, volume: 200 },
  { time: 1_800, open: 63850, high: 64000, low: 63700, close: 63777, volume: 150 },
];

function createOrderLine(): OrderLineRenderData {
  return {
    id: 'adapter-order',
    orderId: 'adapter-order',
    price: 63500,
    quantity: '0.0003',
    quantityShort: '0.0003',
    text: 'Buy Limit',
    textShort: 'Buy',
    lineColor: '#18aee8',
    lineStyle: 2,
    lineWidth: 1,
    lineLength: 0,
    lineLengthUnit: 'percentage',
    extendLeft: false,
    editable: true,
    cancellable: true,
    cancelAsSubmit: false,
    bodyBackgroundColor: '#20242a',
    bodyTextColor: '#18aee8',
    bodyBorderColor: '#18aee8',
    bodyFont: '11px Arial',
    quantityBackgroundColor: '#18aee8',
    quantityTextColor: '#101418',
    quantityBorderColor: '#18aee8',
    quantityFont: '11px Arial',
    cancelButtonBackgroundColor: '#20242a',
    cancelButtonIconColor: '#18aee8',
    cancelButtonBorderColor: '#18aee8',
    tooltip: '',
    cancelTooltip: '',
    modifyTooltip: '',
    brackets: { takeProfit: 65000, stopLoss: 63000 },
    partialEnabled: true,
    callbacks: { onMove: () => undefined },
  };
}

function createPositionLine(): PositionLineRenderData {
  return {
    id: 'adapter-position',
    positionId: 'adapter-position',
    price: 63777,
    quantity: '0.0024',
    quantityShort: '0.0024',
    text: 'Long',
    textShort: 'Long',
    lineColor: '#18aee8',
    lineStyle: 0,
    lineWidth: 1,
    lineLength: 90,
    lineLengthUnit: 'percentage',
    extendLeft: true,
    bodyBackgroundColor: '#20242a',
    bodyTextColor: '#18aee8',
    bodyBorderColor: '#18aee8',
    bodyFont: '11px Arial',
    quantityBackgroundColor: '#18aee8',
    quantityTextColor: '#101418',
    quantityBorderColor: '#18aee8',
    quantityFont: '11px Arial',
    closeable: true,
    closeButtonBackgroundColor: '#20242a',
    closeButtonIconColor: '#18aee8',
    closeButtonBorderColor: '#18aee8',
    reversible: true,
    reverseButtonBackgroundColor: '#20242a',
    reverseButtonIconColor: '#18aee8',
    reverseButtonBorderColor: '#18aee8',
    tooltip: '',
    closeTooltip: '',
    reverseTooltip: '',
    protectTooltipText: '',
    pnl: '+$1.33 (+0.17%)',
    pnlShort: '+$1.33',
    profitState: 'positive',
    brackets: { takeProfit: 64600, stopLoss: 63200 },
    partialEnabled: false,
    positionData: null,
  };
}

describe('useNativeSkiaRenderModel', () => {
  it('assembles native bars, chrome, trading geometry, and price-axis sources together', () => {
    const extraPriceLine: PriceLine = {
      id: 'oracle',
      price: 63800,
      color: '#8b929f',
      lineStyle: 'solid',
      type: 'price',
      label: { primaryText: '63,800' },
      renderLineOnCanvas: true,
      showAxisTag: true,
    };
    const orderLine = createOrderLine();
    const positionLine = createPositionLine();

    const model = useNativeSkiaRenderModel({
      bars,
      frame,
      interval: '15',
      lineSnapshot: {
        orderLines: [orderLine],
        positionLines: [positionLine],
      },
      marginsBottom: 32,
      indicatorsEnabled: true,
      options: {
        ...DEFAULT_RENDER_OPTIONS,
        backgroundColor: '#101418',
        gridColor: '#222831',
        textColor: '#f0f3fa',
        upColor: '#12c48b',
        downColor: '#f04465',
        showVolume: true,
      },
      priceAxisTagHeight: 22,
      priceLines: [extraPriceLine],
      pricePrecision: 0.1,
      projection,
      showTopBar: true,
      supportedResolutions: ['1', '5', '15', '30', '60'],
      symbol: 'BTC-USD',
      topBarDefaultVisibleValues: new Set(['1', '5', '15', '30', '60']),
      topBarHeight: 36,
      tradeLabelHeight: 18,
      userDrawingActiveTool: 'select',
      userDrawingCommandAvailability: { canUndo: true, canRedo: true },
      volumeHeightRatio: 0.2,
    });

    expect(model.topBarLayout?.symbol.text).toBe('BTC-USD');
    expect(model.topBarLayout?.buttons.map((button) => button.text)).toEqual(
      expect.arrayContaining(['1m', '5m', '15m', '30m']),
    );
    expect(model.topBarLayout?.buttons.find((button) => button.type === 'timeframeMenu')).toEqual(
      expect.objectContaining({ enabled: true }),
    );
    expect(model.chromeTheme).toEqual(
      expect.objectContaining({
        canvasBackgroundColor: '#101418',
        topBarBackgroundColor: '#101418',
        menuBackgroundColor: '#101418',
        modalBackgroundColor: '#101418',
        borderColor: '#222831',
        textColor: '#f0f3fa',
      }),
    );
    expect(model.leftToolRailLayout?.items.length).toBeGreaterThan(0);
    expect(model.visibleBars.map((bar) => bar.time)).toEqual([0, 900, 1800]);
    expect(model.volumeHeight).toBe(82.4);
    // A shared value now: it has to reach the canvas on the same channel as the
    // drawings it clips, or the two land a propagation apart.
    expect(model.plotPrimitiveClip.value).toEqual({
      x: frame.contentLeft,
      y: frame.mainPane.top,
      width: frame.priceAxisRight - frame.contentLeft,
      height: frame.mainPane.height,
    });
    expect(model.tradeLineGeometries.map((geometry) => `${geometry.objectType}:${geometry.objectId}`)).toEqual([
      'order:adapter-order',
      'position:adapter-position',
    ]);
    expect(model.nativePriceLines.map((line) => line.id)).toEqual([
      'oracle',
      'adapter-order-tp',
      'adapter-order-sl',
      'adapter-position-tp',
      'adapter-position-sl',
      'last-trade',
    ]);
    expect(model.nativePriceLines.flatMap((line) => (line.nativeBracketRef ? [line.nativeBracketRef] : []))).toEqual([
      { objectType: 'order', objectId: 'adapter-order', bracketType: 'tp' },
      { objectType: 'order', objectId: 'adapter-order', bracketType: 'sl' },
      { objectType: 'position', objectId: 'adapter-position', bracketType: 'tp' },
      { objectType: 'position', objectId: 'adapter-position', bracketType: 'sl' },
    ]);
    expect(model.priceAxisTagSources.map((source) => source.tagId)).toEqual([
      'priceLine:oracle',
      'priceLine:adapter-order-tp',
      'priceLine:adapter-order-sl',
      'priceLine:adapter-position-tp',
      'priceLine:adapter-position-sl',
      'priceLine:last-trade',
      'order:adapter-order',
      'position:adapter-position',
    ]);
    expect(model.priceAxisTagSources.find((source) => source.tagId === 'priceLine:oracle')?.height).toBe(22);
    expect(model.priceAxisTagSources.find((source) => source.tagId === 'order:adapter-order')?.height).toBe(
      NATIVE_PRICE_AXIS_TAG_SIZING.trade.height,
    );
    expect(model.priceAxisTagSources.find((source) => source.tagId === 'position:adapter-position')?.height).toBe(
      NATIVE_PRICE_AXIS_TAG_SIZING.trade.height,
    );
  });

  it('promotes the selected trade line to the top of the native draw order', () => {
    const model = useNativeSkiaRenderModel({
      bars,
      frame,
      interval: '15',
      lineSnapshot: {
        orderLines: [createOrderLine()],
        positionLines: [createPositionLine()],
      },
      marginsBottom: 32,
      options: DEFAULT_RENDER_OPTIONS,
      priceAxisTagHeight: 22,
      pricePrecision: 0.1,
      projection,
      selectedTradeLine: { objectType: 'order', objectId: 'adapter-order' },
      showTopBar: true,
      symbol: 'BTC-USD',
      topBarDefaultVisibleValues: new Set(['1', '5', '15', '30', '60']),
      topBarHeight: 36,
      tradeLabelHeight: 18,
      volumeHeightRatio: 0.2,
    });

    expect(model.tradeLineGeometries.map((geometry) => `${geometry.objectType}:${geometry.objectId}`)).toEqual([
      'position:adapter-position',
      'order:adapter-order',
    ]);
    expect(model.priceAxisTagSources.find((source) => source.tagId === 'order:adapter-order')?.priority).toBe(95);
  });

  it('formats native last-trade axis labels from decimal-count precision', () => {
    const model = useNativeSkiaRenderModel({
      bars: [{ time: 0, open: 0.0684, high: 0.0688, low: 0.0682, close: 0.0686, volume: 100 }],
      frame,
      interval: '15',
      lineSnapshot: { orderLines: [], positionLines: [] },
      marginsBottom: 32,
      options: DEFAULT_RENDER_OPTIONS,
      priceAxisTagHeight: 22,
      pricePrecision: 4,
      projection,
      showTopBar: true,
      symbol: 'DOGE-USD',
      topBarDefaultVisibleValues: new Set(['1', '5', '15', '30', '60']),
      topBarHeight: 36,
      tradeLabelHeight: 18,
      volumeHeightRatio: 0.2,
    });

    expect(model.nativePriceLines.find((line) => line.id === 'last-trade')?.label.primaryText).toBe('0.0686');
  });

  it("counts the last bar down by the host's clock where it gives one", () => {
    const countdownTo = (clockOffsetMs?: () => number) =>
      useNativeSkiaRenderModel({
        bars: [{ time: 1_710_000_000_000, open: 100, high: 101, low: 99, close: 100, volume: 1 }],
        clockOffsetMs,
        frame,
        interval: '15',
        lineSnapshot: { orderLines: [], positionLines: [] },
        marginsBottom: 32,
        options: DEFAULT_RENDER_OPTIONS,
        priceAxisTagHeight: 22,
        pricePrecision: 4,
        projection,
        showTopBar: true,
        symbol: 'BTC-USD',
        topBarDefaultVisibleValues: new Set(['15']),
        topBarHeight: 36,
        volumeHeightRatio: 0.2,
      }).nativePriceLines.find((line) => line.id === 'last-trade')!.countdownToTime!;

    expect(countdownTo() - countdownTo(() => 600_000)).toBe(600_000);
  });

  it('measures price-axis width from actual small-price labels instead of max-capacity placeholders', () => {
    const smallPriceProjection = createNativeChartProjection({
      frame,
      viewport: {
        startTime: 0,
        endTime: 2_700,
        priceMin: 0.74,
        priceMax: 0.77,
      },
    });
    const model = useNativeSkiaRenderModel({
      bars: [{ time: 0, open: 0.74958, high: 0.74958, low: 0.74737, close: 0.74737, volume: 100 }],
      frame,
      interval: '15',
      lineSnapshot: { orderLines: [], positionLines: [] },
      marginsBottom: 32,
      options: DEFAULT_RENDER_OPTIONS,
      priceAxisTagHeight: 22,
      pricePrecision: 0.00001,
      projection: smallPriceProjection,
      showTopBar: true,
      symbol: 'SUI-USD',
      topBarDefaultVisibleValues: new Set(['1', '5', '15', '30', '60']),
      topBarHeight: 36,
      tradeLabelHeight: 18,
      volumeHeightRatio: 0.2,
    });

    expect(model.measuredPriceAxisWidth).toBeGreaterThan(0);
    expect(model.measuredPriceAxisWidth).toBeLessThan(100);
  });

  it('returns inert drawing inputs when frame and projection are not ready', () => {
    const model = useNativeSkiaRenderModel({
      bars,
      frame: null,
      interval: '15',
      lineSnapshot: { orderLines: [], positionLines: [] },
      marginsBottom: 32,
      options: DEFAULT_RENDER_OPTIONS,
      priceAxisTagHeight: 22,
      pricePrecision: 0.1,
      projection: null,
      showTopBar: true,
      symbol: 'BTC-USD',
      topBarDefaultVisibleValues: new Set(['1', '5', '15', '30', '60']),
      topBarHeight: 36,
      tradeLabelHeight: 18,
      volumeHeightRatio: 0.2,
    });

    expect(model.topBarLayout).toBeNull();
    expect(model.leftToolRailLayout).toBeNull();
    expect(model.measuredPriceAxisWidth).toBeGreaterThan(0);
    expect(model.tradeLineGeometries).toEqual([]);
    expect(model.visibleBars).toEqual([]);
    expect(model.plotPrimitiveClip.value).toEqual({ x: 0, y: 0, width: 0, height: 0 });
    expect(model.volumeHeight).toBe(0);
  });

  it('separates requested top bar interval from the loaded bar render interval', () => {
    const model = useNativeSkiaRenderModel({
      bars,
      frame,
      interval: '15',
      lineSnapshot: { orderLines: [], positionLines: [] },
      marginsBottom: 32,
      options: DEFAULT_RENDER_OPTIONS,
      priceAxisTagHeight: 22,
      pricePrecision: 0.1,
      projection,
      showTopBar: true,
      symbol: 'BTC-USD',
      topBarDefaultVisibleValues: new Set(['1', '5', '15', '30', '60']),
      topBarHeight: 36,
      topBarInterval: '5',
      tradeLabelHeight: 18,
      volumeHeightRatio: 0.2,
    });

    const fiveMinuteButton = model.topBarLayout?.buttons.find((button) => button.interval === '5');
    const fifteenMinuteButton = model.topBarLayout?.buttons.find((button) => button.interval === '15');

    expect(fiveMinuteButton?.backgroundColor).toBeDefined();
    expect(fifteenMinuteButton?.backgroundColor).toBeUndefined();
    expect(model.visibleBars.map((bar) => bar.time)).toEqual([0, 900, 1800]);
  });

  it('carries collapsed left rail state into native overlay layout', () => {
    const model = useNativeSkiaRenderModel({
      bars,
      frame,
      interval: '15',
      leftToolRailCollapsed: true,
      lineSnapshot: { orderLines: [], positionLines: [] },
      marginsBottom: 32,
      options: DEFAULT_RENDER_OPTIONS,
      priceAxisTagHeight: 22,
      pricePrecision: 0.1,
      projection,
      showTopBar: true,
      symbol: 'BTC-USD',
      topBarDefaultVisibleValues: new Set(['1', '5', '15', '30', '60']),
      topBarHeight: 36,
      tradeLabelHeight: 18,
      volumeHeightRatio: 0.2,
    });

    expect(model.leftToolRailLayout?.collapsed).toBe(true);
    expect(model.leftToolRailLayout?.width).toBeGreaterThan(NATIVE_LEFT_TOOL_RAIL_TOGGLE_WIDTH);
    expect(model.leftToolRailLayout?.railRect).toEqual(expect.objectContaining({ x: 0 }));
    expect(model.leftToolRailLayout?.items[0]).toEqual(
      expect.objectContaining({ icon: 'chevronRight', kind: 'collapseToggle' }),
    );
  });

  // A main-pane readout has to reach the shared stack, or it de-overlaps
  // against nothing and sits under the order tags it collides with.
  describe('main-pane indicator readouts as tag sources', () => {
    const bollingerPlot = {
      id: 'basis',
      title: 'Basis',
      type: 'plot',
      scriptId: 'bb',
      values: [63_400, 63_500],
      color: '#2196F3',
    } as never;

    function renderModel(overrides: Record<string, unknown> = {}) {
      return useNativeSkiaRenderModel({
        bars,
        frame,
        interval: '15',
        lineSnapshot: { orderLines: [], positionLines: [] },
        marginsBottom: 32,
        indicatorPaneInfo: { bb: { overlay: true } },
        indicatorPlots: [bollingerPlot],
        options: DEFAULT_RENDER_OPTIONS,
        priceAxisTagHeight: 22,
        pricePrecision: 0.1,
        projection,
        showTopBar: true,
        symbol: 'BTC-USD',
        topBarDefaultVisibleValues: new Set(['1', '5', '15', '30', '60']),
        topBarHeight: 36,
        tradeLabelHeight: 18,
        volumeHeightRatio: 0.2,
        ...overrides,
      } as never);
    }

    it('publishes an overlay indicator as a price-axis tag source', () => {
      const sources = renderModel().priceAxisTagSources;
      const output = sources.find((source) => source.sourceType === 'indicatorOutput');

      expect(output?.tagId).toBe('main:indicator-output:bb:basis');
      expect(output?.price).toBe(63_500);
      expect(output?.height).toBe(NATIVE_PRICE_AXIS_TAG_SIZING.indicatorOutput.height);
      expect(output?.priority).toBeUndefined();
      expect(output?.fixed).toBeUndefined();
    });

    // Off, the tags are not drawn, so the trade tags must not de-overlap
    // around readouts nobody can see.
    it('publishes nothing when the readout setting is off', () => {
      const sources = renderModel({
        options: { ...DEFAULT_RENDER_OPTIONS, showIndicatorOutputAxisLabels: false },
      }).priceAxisTagSources;

      expect(sources.some((source) => source.sourceType === 'indicatorOutput')).toBe(false);
    });
  });
});
