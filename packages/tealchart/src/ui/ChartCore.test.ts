// @vitest-environment jsdom

import type {
  UserDrawingInputPoint,
  UserDrawingSelectionAtPointResult,
  UserDrawingState,
  UserDrawingTool,
} from '../drawings';
import type { EventManagerCallbacks } from '../interaction/EventManager';
import type { Bar, OrderLineRenderData, PositionLineRenderData, PriceLine, PriceLineLabelBounds, Viewport } from '../types';

import Konva from 'konva';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_TRADE_LINE_FILLED_SEGMENT_TEXT_COLOR } from '../constants';
import { crosshairCandleCentreCases, cursorOffsetsAround } from '../test/crosshairCandleCentreCases';
import { DEFAULT_MARGINS, PRICE_AXIS_RIGHT_PADDING } from '../types';
import { DEFAULT_USER_DRAWING_STYLE } from '../drawings';
import { DIRTY } from '../rendering/RenderScheduler';
import { clearChartStoreCache } from '../state/chartState';
import { TealchartRenderer } from '../TealchartRenderer';
import { withPriceAxisTagBackgroundAlpha } from '../utils/priceAxisTagStyle';
import type { WebOverlayEnvironment, WebOverlayHost, WebOverlayHostFactory, WebOverlayInput } from './OverlayHost';

interface EventManagerCallbackProbe {
  onDrawingDragStart?: (x: number, y: number, source: 'mouse' | 'touch') => boolean;
  onDrawingDragMove?: (x: number, y: number, source: 'mouse' | 'touch') => boolean;
  onDrawingDragEnd?: (source: 'mouse' | 'touch') => void;
  onDrawingDragCancel?: (source: 'mouse' | 'touch') => void;
  onCrossHairMoved?: (x: number, y: number) => void;
  onCrosshairRender?: () => void;
  snapCrosshairPoint?: (x: number, y: number) => { x: number; y: number };
  onCursorChange?: (cursor: string) => void;
  onPaneDoubleClick?: (paneId: string, point: { x: number; y: number }) => void;
  isOverInteractiveElement?: (x: number, y: number) => boolean;
  isOverCrosshairChrome?: (x: number, y: number) => boolean;
  onTradingLineContextMenu?: (x: number, y: number, clientX: number, clientY: number) => boolean;
  onContextMenu?: EventManagerCallbacks['onContextMenu'];
}

const eventManagerInstances = vi.hoisted(
  () =>
    [] as Array<{
      callbacks: EventManagerCallbackProbe;
      isDragging: boolean;
      activeCursor: string | null;
      crosshairPinned: boolean;
      crosshairHiddenCount: number;
    }>,
);

// Mock EventManager (survives mockReset)
vi.mock('../interaction/EventManager', () => ({
  EventManager: class {
    private instance: (typeof eventManagerInstances)[number];

    constructor(_container: HTMLElement, callbacks: EventManagerCallbackProbe) {
      this.instance = {
        callbacks,
        isDragging: false,
        activeCursor: null,
        crosshairPinned: false,
        crosshairHiddenCount: 0,
      };
      eventManagerInstances.push(this.instance);
    }

    setCrosshairPinned(pinned: boolean) {
      this.instance.crosshairPinned = pinned;
    }

    hideCrosshair() {
      this.instance.crosshairHiddenCount += 1;
    }

    getIsDragging() {
      return this.instance.isDragging;
    }

    getActiveCursor() {
      return this.instance.activeCursor;
    }

    dispose() {}
  },
}));

// ============================================================================
// Test Helpers
// ============================================================================

/**
 * Stub canvas.getContext('2d') so ChartCore can construct in jsdom.
 * Returns a minimal mock that satisfies WebCanvasContext → TealchartRenderer.
 */
function stubCanvasContext(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const mockCtx = {
    canvas: { width: 800, height: 600 },
    font: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    textAlign: 'left',
    textBaseline: 'top',
    globalAlpha: 1,
    lineCap: 'butt',
    save: () => {},
    restore: () => {},
    beginPath: () => {},
    closePath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    fill: () => {},
    stroke: () => {},
    fillRect: () => {},
    clearRect: () => {},
    strokeRect: () => {},
    fillText: () => {},
    measureText: (text: string) => ({ width: text.length * 7 }),
    setLineDash: () => {},
    arc: () => {},
    clip: () => {},
    rect: () => {},
    roundRect: () => {},
    createLinearGradient: () => ({ addColorStop: () => {} }),
    getImageData: () => ({ data: new Uint8ClampedArray([0, 0, 0, 0]) }),
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    transform: () => {},
    setTransform: () => {},
    scale: () => {},
    translate: () => {},
    drawImage: () => {},
    rotate: () => {},
    ...overrides,
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  HTMLCanvasElement.prototype.getContext = (() => mockCtx) as any;
  return mockCtx;
}

function makeBars(count: number, startTime = 1_000_000, interval = 60_000, basePrice = 50_000): Bar[] {
  return Array.from({ length: count }, (_, i) => ({
    time: startTime + i * interval,
    open: basePrice + i * 10,
    high: basePrice + i * 10 + 50,
    low: basePrice + i * 10 - 50,
    close: basePrice + (i + 1) * 10,
    volume: 100 + i,
  }));
}

function makePositionLine(overrides: Partial<PositionLineRenderData> = {}): PositionLineRenderData {
  return {
    id: 'position-1',
    positionId: 'position-1',
    price: 50010,
    lineColor: '#2196F3',
    lineStyle: 0,
    lineLength: 100,
    lineLengthUnit: 'percentage',
    extendLeft: true,
    lineWidth: 1,
    text: 'Long',
    textShort: 'Lng',
    quantity: '1 BTC',
    quantityShort: '1',
    pnl: '$0.00',
    pnlShort: '0',
    profitState: 'neutral',
    bodyBackgroundColor: '#111111',
    bodyTextColor: '#ffffff',
    bodyBorderColor: '#2196F3',
    bodyFont: '',
    quantityBackgroundColor: '#111111',
    quantityTextColor: '#ffffff',
    quantityBorderColor: '#2196F3',
    quantityFont: '',
    reverseButtonBackgroundColor: '#2196F3',
    reverseButtonIconColor: '#ffffff',
    reverseButtonBorderColor: '#2196F3',
    closeButtonBackgroundColor: '#2196F3',
    closeButtonIconColor: '#ffffff',
    closeButtonBorderColor: '#2196F3',
    tooltip: '',
    closeTooltip: 'Close',
    reverseTooltip: 'Reverse',
    protectTooltipText: 'Protect',
    partialEnabled: true,
    reversible: true,
    closeable: true,
    brackets: {},
    positionData: {
      entryPrice: 50000,
      isLong: true,
      notional: 1000,
    },
    callbacks: {},
    ...overrides,
  };
}

function makeOrderLine(overrides: Partial<OrderLineRenderData> = {}): OrderLineRenderData {
  return {
    id: 'order-1',
    price: 50010,
    lineColor: '#2196F3',
    lineStyle: 2,
    lineLength: 100,
    lineLengthUnit: 'percentage',
    extendLeft: true,
    lineWidth: 1,
    editable: true,
    cancellable: true,
    cancelAsSubmit: false,
    partialEnabled: false,
    brackets: null,
    text: 'Limit',
    textShort: 'Lmt',
    quantity: '1',
    quantityShort: '1',
    bodyBackgroundColor: '#111111',
    bodyTextColor: '#ffffff',
    bodyBorderColor: '#2196F3',
    bodyFont: '',
    quantityBackgroundColor: '#111111',
    quantityTextColor: '#ffffff',
    quantityBorderColor: '#2196F3',
    quantityFont: '',
    cancelButtonBackgroundColor: '#111111',
    cancelButtonIconColor: '#ffffff',
    cancelButtonBorderColor: '#2196F3',
    tooltip: '',
    cancelTooltip: 'Cancel',
    modifyTooltip: 'Modify',
    callbacks: {},
    ...overrides,
  };
}

interface CountdownManagerProbe {
  countdownTextNodes: Map<string, Array<{ targetTime: number }>>;
}

interface PriceLineManagerProbe {
  cachedLineGroups: Map<string, Konva.Group>;
  options: { fontFamily?: string };
}

interface LineContentRefsProbe {
  priceAxisRect?: { listening(): boolean; fill(): string };
  priceAxisPrimaryText?: { listening(): boolean };
  priceAxisSecondaryText?: { listening(): boolean };
  segmentRects?: Array<{ fill(): string; x(): number; cornerRadius(): number | number[] }>;
  segmentAccents?: Array<{ fill(): string } | undefined>;
  buttonRects?: Array<{ fill(): string; cornerRadius(): number | number[] }>;
}

// ============================================================================
// Tests
// ============================================================================

describe('ChartCore viewport management', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    eventManagerInstances.length = 0;
    stubCanvasContext();
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0);
      return 0;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.stubGlobal('devicePixelRatio', 1);

    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    clearChartStoreCache();
    document.body.innerHTML = '';
  });

  async function createChartCore() {
    const { ChartCore } = await import('./ChartCore');
    return new ChartCore({
      container,
      width: 800,
      height: 600,
    });
  }

  // Review of #1669: the reset button opened a seconds chart an hour wide again.
  it('resets a sparse seconds chart to the default slot count', async () => {
    const core = await createChartCore();
    const [bar] = makeBars(1, 1_000_000, 1_000);
    core.setInterval('1S');
    core.setBars([bar]);
    core.setViewport({ startTime: bar.time - 5_000, endTime: bar.time + 1_000, priceMin: 49_000, priceMax: 51_000 });
    core.resetViewport();
    const viewport = core.getViewport()!;
    core.dispose();
    expect((viewport.endTime - viewport.startTime) / 1_000).toBeCloseTo(100, 6);
  });

  it('paints seconds candles and volume at the interval width on sparse history', async () => {
    const fillRect = vi.fn();
    stubCanvasContext({ fillRect });
    const core = await createChartCore();
    const [first, , , fourth] = makeBars(4, 1_000_000, 1_000);
    core.setInterval('1S');
    core.setViewport({ startTime: first.time - 50_000, endTime: first.time + 10_000, priceMin: 49_000, priceMax: 51_000 });
    const widths: number[][] = [];
    for (const bars of [[first], [first, fourth]]) {
      core.setBars(bars);
      fillRect.mockClear();
      core.paint(DIRTY.FULL);
      widths.push(fillRect.mock.calls.map(([, , width]) => width as number));
    }
    core.dispose();

    // The series projects to the container edge, with 20% of each slot reserved as spacing.
    const bodyWidth = ((800 - DEFAULT_MARGINS.left) / 60) * 0.8;
    expect(widths.map((calls) => calls.filter((width) => Math.abs(width - bodyWidth) < 0.01).length)).toEqual([2, 4]);
  });

  // ~/cs/docs/tealscript-parity-archive/reference/pine-v6-reference-v1.json constants[176] remark 2.
  it('ledger804 applies saved display masks to public painting and restores coded output', async () => {
    const core = await createChartCore();
    const renderer = (core as unknown as { renderer: TealchartRenderer }).renderer;
    const renderSpy = vi.spyOn(renderer, 'renderWithLayout');
    const plot = { id: 'visibility', type: 'plot' as const, title: 'Visibility', values: [7, 8], color: '#00ff00', display: 1 };
    core.setBars(makeBars(2));
    core.setPlots([plot]);
    for (const display of [0, 31]) {
      core.setPlotStyleOverrides(new Map([['visibility', { plotId: 'visibility', display }]]));
      core.paint(DIRTY.FULL);
      expect(renderSpy.mock.calls.at(-1)?.[4]?.[0].display).toBe(display);
    }
    core.setPlotStyleOverrides(new Map());
    core.paint(DIRTY.FULL);
    expect(renderSpy.mock.calls.at(-1)?.[4]?.[0].display).toBe(1);
    expect(plot.display).toBe(1);
    core.dispose();
  });

  it('REPAINT repaints the main canvas without rebuilding interactive lines', async () => {
    const core = await createChartCore();
    const renderer = (core as unknown as { renderer: TealchartRenderer }).renderer;
    const renderSpy = vi.spyOn(renderer, 'renderWithLayout');
    const linesSpy = vi.spyOn(core as unknown as { updateInteractiveLines: () => void }, 'updateInteractiveLines');
    core.setBars(makeBars(2));
    renderSpy.mockClear();
    linesSpy.mockClear();

    core.paint(DIRTY.REPAINT);

    expect(renderSpy).toHaveBeenCalledTimes(1);
    expect(linesSpy).not.toHaveBeenCalled();
    core.dispose();
  });

  it('setBars auto-calculates viewport on first bar load', async () => {
    const core = await createChartCore();
    expect(core.getViewport()).toBeNull();

    const btcBars = makeBars(10, 1_000_000, 60_000, 50_000);
    core.setBars(btcBars);

    const vp = core.getViewport();
    expect(vp).not.toBeNull();
    // Viewport should be in BTC price range (~50000)
    expect(vp!.priceMin).toBeGreaterThan(40_000);
    expect(vp!.priceMax).toBeLessThan(60_000);

    core.dispose();
  });

  it('setBars([]) preserves viewport — caller (TealchartWidget) sets correct viewport via setViewport()', async () => {
    const core = await createChartCore();

    // Step 1: Load BTC bars (~$50,000)
    const btcBars = makeBars(10, 1_000_000, 60_000, 50_000);
    core.setBars(btcBars);

    const btcViewport = core.getViewport();
    expect(btcViewport).not.toBeNull();
    expect(btcViewport!.priceMin).toBeGreaterThan(40_000);

    // Step 2: Clear bars — viewport is intentionally preserved so the chart
    // doesn't flash empty during async symbol switch. TealchartWidget calls
    // setViewport() with a ViewScaleState-reconstructed viewport when new bars arrive.
    core.setBars([]);
    expect(core.getViewport()).not.toBeNull();

    // Step 3: Caller sets new viewport for DOGE-like bars (~$3), then loads bars
    core.setViewport({ startTime: 2_000_000, endTime: 2_600_000, priceMin: 2, priceMax: 4 });
    const dogeBars = makeBars(10, 2_000_000, 60_000, 3);
    core.setBars(dogeBars);

    const newViewport = core.getViewport();
    expect(newViewport).not.toBeNull();
    expect(newViewport!.priceMax).toBeLessThan(1_000);

    core.dispose();
  });

  it('setBars([]) keeps viewport for seamless transitions', async () => {
    const core = await createChartCore();

    // Load initial bars
    const bars = makeBars(10);
    core.setBars(bars);
    const vp = core.getViewport();
    expect(vp).not.toBeNull();

    // Clear bars — viewport persists (ViewScaleState handles symbol switches at widget level)
    core.setBars([]);
    expect(core.getViewport()).toEqual(vp);

    core.dispose();
  });

  it('setBars with same reference is no-op', async () => {
    const core = await createChartCore();

    const bars = makeBars(10);
    core.setBars(bars);
    const vp1 = core.getViewport();

    // Same reference — should skip entirely
    core.setBars(bars);
    const vp2 = core.getViewport();

    expect(vp1).toBe(vp2); // same object, not recalculated

    core.dispose();
  });

  it('resetViewport recalculates from current bars', async () => {
    const core = await createChartCore();

    const bars = makeBars(10, 1_000_000, 60_000, 50_000);
    core.setBars(bars);

    // Manually set a bogus viewport
    core.setViewport({
      startTime: 0,
      endTime: 1,
      priceMin: 0,
      priceMax: 1,
    });

    expect(core.getViewport()!.priceMax).toBe(1);

    // resetViewport should recalculate from bars
    core.resetViewport();
    const vp = core.getViewport();
    expect(vp!.priceMin).toBeGreaterThan(40_000);

    core.dispose();
  });

  it('resets the view on a double click of the price axis', async () => {
    const core = await createChartCore();
    core.setBars(makeBars(10, 1_000_000, 60_000, 50_000));
    core.setViewport({ startTime: 0, endTime: 1, priceMin: 0, priceMax: 1 });

    const { callbacks } = eventManagerInstances[eventManagerInstances.length - 1];
    // width 800 with the default right margin — comfortably inside the axis.
    callbacks.onPaneDoubleClick?.('main', { x: 795, y: 200 });

    expect(core.getViewport()!.priceMin).toBeGreaterThan(40_000);

    core.dispose();
  });

  it('leaves a double click in the plot to the drawing handler', async () => {
    const onPaneDoubleClick = vi.fn();
    const { ChartCore } = await import('./ChartCore');
    const core = new ChartCore({ container, width: 800, height: 600, onPaneDoubleClick });
    core.setBars(makeBars(10, 1_000_000, 60_000, 50_000));
    core.setViewport({ startTime: 0, endTime: 1, priceMin: 0, priceMax: 1 });

    const { callbacks } = eventManagerInstances[eventManagerInstances.length - 1];
    callbacks.onPaneDoubleClick?.('main', { x: 200, y: 200 });

    expect(onPaneDoubleClick).toHaveBeenCalledTimes(1);
    expect(core.getViewport()!.priceMax).toBe(1);

    core.dispose();
  });

  it('viewport matches calculateViewport output for same bars', async () => {
    const core = await createChartCore();
    const bars = makeBars(20, 1_000_000, 60_000, 30_000);

    core.setBars(bars);
    const coreVp = core.getViewport()!;
    const expectedVp = TealchartRenderer.calculateViewport(bars);

    expect(coreVp.startTime).toBe(expectedVp.startTime);
    expect(coreVp.endTime).toBe(expectedVp.endTime);
    expect(coreVp.priceMin).toBe(expectedVp.priceMin);
    expect(coreVp.priceMax).toBe(expectedVp.priceMax);

    core.dispose();
  });

  it('keeps select-mode drawing selection inside chart panes without consuming double-click tracking', async () => {
    const { ChartCore } = await import('./ChartCore');
    const selectionResult: UserDrawingSelectionAtPointResult = {
      state: {
        version: 1,
        activeTool: 'select' as const,
        selection: { drawingId: 'h' },
        draft: null,
        textEdit: null,
        drawings: [],
      },
      hit: true,
      changed: true,
    };
    const onUserDrawingSelection = vi.fn(() => selectionResult);
    const onUserDrawingEditStart = vi.fn(() => true);
    const onUserDrawingEditMove = vi.fn(() => true);
    const onUserDrawingEditEnd = vi.fn();
    const onUserDrawingPathDragStart = vi.fn(() => true);
    const onUserDrawingPathDragMove = vi.fn(() => true);
    const onUserDrawingPathDragEnd = vi.fn();
    const core = new ChartCore({
      container,
      width: 800,
      height: 600,
      onUserDrawingSelection,
      onUserDrawingEditStart,
      onUserDrawingEditMove,
      onUserDrawingEditEnd,
      onUserDrawingPathDragStart,
      onUserDrawingPathDragMove,
      onUserDrawingPathDragEnd,
    });
    core.setViewport({ startTime: 0, endTime: 100, priceMin: 0, priceMax: 100 });
    core.setUserDrawingState({
      version: 1,
      activeTool: 'select',
      selection: null,
      draft: null,
      textEdit: null,
      drawings: [],
    } satisfies UserDrawingState);

    const testCore = core as unknown as {
      handlePlotTap(
        x: number,
        y: number,
        source: 'mouse' | 'touch',
        options?: { additiveSelection?: boolean },
      ): unknown;
      handleUserDrawingDragPending(x: number, y: number): boolean;
      handleUserDrawingDragStart(x: number, y: number, options?: { pressure?: number }): boolean;
      handleUserDrawingDragMove(x: number, y: number, options?: { pressure?: number }): boolean;
      handleUserDrawingDragEnd(): void;
    };

    // No drawing under the point and none selected: the tap is the canvas's, not the drawings'.
    expect(testCore.handlePlotTap(100, 100, 'mouse')).toEqual({ target: 'canvas', allowPaneDoubleClick: true });
    expect(onUserDrawingSelection).not.toHaveBeenCalled();
    // A selection makes the drawings layer claim the tap, which dismisses or replaces it.
    core.setUserDrawingState({
      version: 1,
      activeTool: 'select',
      selection: { drawingId: 'drawing-1' },
      draft: null,
      textEdit: null,
      drawings: [],
    } satisfies UserDrawingState);
    expect(testCore.handlePlotTap(100, 100, 'mouse')).toEqual({ target: 'drawing', allowPaneDoubleClick: true });
    expect(onUserDrawingSelection).toHaveBeenCalledTimes(1);
    expect(onUserDrawingSelection).toHaveBeenLastCalledWith(expect.anything(), expect.any(Map), {
      additive: undefined,
      toggleSelected: false,
    });
    // An additive click off every drawing keeps the selection, so it is the canvas's tap.
    expect(testCore.handlePlotTap(100, 100, 'mouse', { additiveSelection: true })).toEqual({
      target: 'canvas',
      allowPaneDoubleClick: true,
    });
    expect(onUserDrawingSelection).toHaveBeenCalledTimes(1);
    expect(testCore.handlePlotTap(100, 100, 'touch')).toEqual({ target: 'drawing', allowPaneDoubleClick: true });
    expect(onUserDrawingSelection).toHaveBeenCalledTimes(2);
    expect(onUserDrawingSelection).toHaveBeenLastCalledWith(expect.anything(), expect.any(Map), {
      additive: undefined,
      toggleSelected: true,
    });
    // Drawings span the full width (under the price axis), so only clicks past the right
    // edge (>= width) or in the time axis are out of bounds.
    expect(testCore.handlePlotTap(810, 100, 'mouse')).toEqual({ target: 'canvas', allowPaneDoubleClick: true });
    expect(testCore.handlePlotTap(100, 590, 'mouse')).toEqual({ target: 'canvas', allowPaneDoubleClick: true });
    expect(onUserDrawingSelection).toHaveBeenCalledTimes(2);
    expect(testCore.handleUserDrawingDragStart(100, 100)).toBe(true);
    expect(onUserDrawingEditStart).toHaveBeenCalledTimes(1);
    expect(testCore.handleUserDrawingDragStart(810, 100)).toBe(false);
    expect(onUserDrawingEditStart).toHaveBeenCalledTimes(1);
    expect(testCore.handleUserDrawingDragMove(110, 105)).toBe(true);
    expect(onUserDrawingEditMove).toHaveBeenCalledWith({ x: 110, y: 105 });
    expect(onUserDrawingEditEnd).not.toHaveBeenCalled();
    testCore.handleUserDrawingDragEnd();
    expect(onUserDrawingEditEnd).toHaveBeenCalledTimes(1);

    core.setUserDrawingState({
      version: 1,
      activeTool: 'path',
      selection: null,
      draft: null,
      textEdit: null,
      drawings: [],
    } satisfies UserDrawingState);
    expect(testCore.handleUserDrawingDragPending(100, 100)).toBe(true);
    expect(testCore.handleUserDrawingDragStart(100, 100, { pressure: 0.4 })).toBe(true);
    expect(onUserDrawingPathDragStart).toHaveBeenCalledWith(
      expect.objectContaining({
        paneId: 'main',
        anchor: { time: expect.any(Number), price: expect.any(Number), pressure: 0.4 },
        position: { x: expect.any(Number), y: expect.any(Number) },
      }),
    );
    expect(testCore.handleUserDrawingDragMove(120, 110, { pressure: 0.6 })).toBe(true);
    expect(onUserDrawingPathDragMove).toHaveBeenCalledWith(
      expect.objectContaining({
        paneId: 'main',
        anchor: { time: expect.any(Number), price: expect.any(Number), pressure: 0.6 },
        position: { x: expect.any(Number), y: expect.any(Number) },
      }),
    );
    testCore.handleUserDrawingDragEnd();
    expect(onUserDrawingPathDragEnd).toHaveBeenCalledTimes(1);

    onUserDrawingPathDragStart.mockClear();
    onUserDrawingPathDragMove.mockClear();
    onUserDrawingPathDragEnd.mockClear();
    core.setUserDrawingState({
      version: 1,
      activeTool: 'brush',
      selection: null,
      draft: null,
      textEdit: null,
      drawings: [],
    } satisfies UserDrawingState);
    expect(testCore.handleUserDrawingDragPending(100, 100)).toBe(true);
    expect(testCore.handleUserDrawingDragStart(100, 100)).toBe(true);
    expect(onUserDrawingPathDragStart).toHaveBeenCalledWith(
      expect.objectContaining({
        paneId: 'main',
        anchor: { time: expect.any(Number), price: expect.any(Number) },
      }),
    );
    expect(testCore.handleUserDrawingDragMove(120, 110)).toBe(true);
    expect(onUserDrawingPathDragMove).toHaveBeenCalledWith(
      expect.objectContaining({
        paneId: 'main',
        anchor: { time: expect.any(Number), price: expect.any(Number) },
      }),
    );
    testCore.handleUserDrawingDragEnd();
    expect(onUserDrawingPathDragEnd).toHaveBeenCalledTimes(1);

    core.dispose();
  });

  it('shows drawing context menu items before falling back to the chart context menu', async () => {
    const { ChartCore } = await import('./ChartCore');
    const drawingClick = vi.fn();
    const fallbackClick = vi.fn();
    const onContextMenu = vi.fn(() => [{ position: 'top' as const, text: 'Fallback action', click: fallbackClick }]);
    const onUserDrawingContextMenu = vi.fn(() => [
      { position: 'top' as const, text: 'Duplicate selected drawing', click: drawingClick },
      { position: 'bottom' as const, text: 'Disabled drawing action', click: vi.fn(), enabled: false },
    ]);
    const core = new ChartCore({
      container,
      width: 800,
      height: 600,
      onContextMenu,
      onUserDrawingContextMenu,
    });
    core.setViewport({ startTime: 0, endTime: 100, priceMin: 0, priceMax: 100 });
    core.setUserDrawingState({
      version: 1,
      activeTool: 'select',
      selection: { drawingId: 'h' },
      draft: null,
      textEdit: null,
      drawings: [],
    } satisfies UserDrawingState);

    const testCore = core as unknown as {
      handleContextMenu(screenX: number, screenY: number, price: number, time: number): void;
    };

    const addDocumentListener = vi.spyOn(document, 'addEventListener');
    const removeDocumentListener = vi.spyOn(document, 'removeEventListener');

    testCore.handleContextMenu(100, 100, 10, 20);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(onUserDrawingContextMenu).toHaveBeenCalledWith({ x: 100, y: 100 }, expect.any(Map));
    expect(onContextMenu).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('Duplicate selected drawing');
    expect(document.body.textContent).not.toContain('Fallback action');
    const duplicateItem = [...document.body.querySelectorAll<HTMLElement>('div')].find(
      (el) => el.textContent === 'Duplicate selected drawing',
    );
    const onChartClickFallthrough = vi.fn();
    document.body.addEventListener('click', onChartClickFallthrough);
    duplicateItem?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    duplicateItem?.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    duplicateItem?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(drawingClick).toHaveBeenCalledTimes(1);
    expect(onChartClickFallthrough).not.toHaveBeenCalled();
    expect(addDocumentListener).toHaveBeenCalledWith('click', expect.any(Function));
    expect(removeDocumentListener).toHaveBeenCalledWith('click', expect.any(Function));
    document.body.removeEventListener('click', onChartClickFallthrough);
    addDocumentListener.mockRestore();
    removeDocumentListener.mockRestore();

    core.setUserDrawingState({
      version: 1,
      activeTool: 'select',
      selection: null,
      draft: null,
      textEdit: null,
      drawings: [],
    } satisfies UserDrawingState);
    onUserDrawingContextMenu.mockReturnValueOnce([]);

    testCore.handleContextMenu(120, 120, 11, 21);

    expect(onContextMenu).toHaveBeenCalledWith(21, 11);
    expect(document.body.textContent).toContain('Fallback action');

    core.dispose();
  });

  it('opens the right-click menu at the cursor wherever the chart sits on the page', async () => {
    const { ChartCore } = await import('./ChartCore');
    const onUserDrawingContextMenu = vi.fn(() => []);
    const core = new ChartCore({
      container,
      width: 800,
      height: 600,
      onContextMenu: () => [{ position: 'top' as const, text: 'Chart action', click: vi.fn() }],
      onUserDrawingContextMenu,
    });
    core.setViewport({ startTime: 0, endTime: 100, priceMin: 0, priceMax: 100 });
    core.setUserDrawingState({
      version: 1,
      activeTool: 'select',
      selection: null,
      draft: null,
      textEdit: null,
      drawings: [],
    } satisfies UserDrawingState);
    const chartContainer = (core as unknown as { chartContainer: HTMLElement }).chartContainer;
    vi.spyOn(chartContainer, 'getBoundingClientRect').mockReturnValue(new DOMRect(300, 200, 800, 600));

    eventManagerInstances.at(-1)!.callbacks.onContextMenu!(50, 60, 10, 20, { x: 350, y: 260 });

    const menu = [...document.body.querySelectorAll<HTMLElement>('body > div')].find(
      (el) => el.textContent === 'Chart action',
    );
    expect(menu?.style.left).toBe('350px');
    expect(menu?.style.top).toBe('260px');
    expect(onUserDrawingContextMenu).toHaveBeenCalledWith({ x: 50, y: 60 }, expect.any(Map));

    core.dispose();
  });

  it('cleans up ChartCore context menu listeners when menus are replaced or disposed', async () => {
    const { ChartCore } = await import('./ChartCore');
    const onContextMenu = vi.fn(() => [{ position: 'top' as const, text: 'Fallback action', click: vi.fn() }]);
    const addDocumentListener = vi.spyOn(document, 'addEventListener');
    const removeDocumentListener = vi.spyOn(document, 'removeEventListener');
    const core = new ChartCore({
      container,
      width: 800,
      height: 600,
      onContextMenu,
    });
    const testCore = core as unknown as {
      handleContextMenu(screenX: number, screenY: number, price: number, time: number): void;
    };

    testCore.handleContextMenu(100, 100, 10, 20);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(addDocumentListener).toHaveBeenCalledWith('click', expect.any(Function));

    testCore.handleContextMenu(120, 120, 11, 21);
    expect(removeDocumentListener).toHaveBeenCalledWith('click', expect.any(Function));
    await new Promise((resolve) => setTimeout(resolve, 0));

    onContextMenu.mockReturnValueOnce([]);
    testCore.handleContextMenu(140, 140, 12, 22);
    expect(document.body.textContent).not.toContain('Fallback action');
    expect(removeDocumentListener).toHaveBeenCalledWith('click', expect.any(Function));

    core.dispose();
    expect(removeDocumentListener).toHaveBeenCalledWith('click', expect.any(Function));

    addDocumentListener.mockRestore();
    removeDocumentListener.mockRestore();
  });

  it('opens the crosshair button context menu down-left from its anchor', async () => {
    const { ChartCore } = await import('./ChartCore');
    const onContextMenu = vi.fn(() => [{ position: 'top' as const, text: 'Limit Buy', click: vi.fn() }]);
    const core = new ChartCore({
      container,
      width: 800,
      height: 600,
      onContextMenu,
    });
    const testCore = core as unknown as {
      handleContextMenu(
        screenX: number,
        screenY: number,
        price: number,
        time: number,
        placement?: 'default' | 'crosshairButton',
      ): void;
    };

    testCore.handleContextMenu(300, 100, 10, 20, 'crosshairButton');
    const crosshairMenu = document.body.lastElementChild as HTMLElement;
    expect(crosshairMenu.style.left).toBe('144px');
    expect(crosshairMenu.style.top).toBe('106px');

    testCore.handleContextMenu(300, 100, 10, 20);
    const defaultMenu = document.body.lastElementChild as HTMLElement;
    expect(defaultMenu.style.left).toBe('300px');
    expect(defaultMenu.style.top).toBe('100px');

    core.dispose();
  });

  it.each(['rectangle', 'fibCircles', 'fibSpiral', 'gannSquare', 'gannSquareFixed'] satisfies UserDrawingTool[])(
    'constrains the %s second click to a square when placement is constrained',
    async (tool) => {
      const { ChartCore } = await import('./ChartCore');
      const onUserDrawingInput = vi.fn(() => true);
      const core = new ChartCore({
        container,
        width: 800,
        height: 600,
        onUserDrawingInput,
      });
      core.setViewport({ startTime: 0, endTime: 100, priceMin: 0, priceMax: 100 });

      const testCore = core as unknown as {
        handlePlotTap(
          x: number,
          y: number,
          source: 'mouse' | 'touch',
          options?: { constrainedPlacement?: boolean },
        ): unknown;
        resolveUserDrawingInputPoint(x: number, y: number): UserDrawingInputPoint | null;
      };

      const startAnchor = testCore.resolveUserDrawingInputPoint(100, 100)?.anchor;
      core.setUserDrawingState({
        version: 1,
        activeTool: tool,
        selection: null,
        draft: { tool, paneId: 'main', anchors: [startAnchor!], style: DEFAULT_USER_DRAWING_STYLE, startedAt: 0 },
        textEdit: null,
        drawings: [],
      } satisfies UserDrawingState);

      testCore.handlePlotTap(160, 120, 'mouse', { constrainedPlacement: true });

      const expectedConstrainedEnd = testCore.resolveUserDrawingInputPoint(160, 160)!;
      expect(onUserDrawingInput).toHaveBeenCalledWith(
        expect.objectContaining({
          paneId: 'main',
          // The constraint round-trips price -> y -> price, which can move the last float digit.
          anchor: {
            time: expect.closeTo(expectedConstrainedEnd.anchor.time, 9),
            price: expect.closeTo(expectedConstrainedEnd.anchor.price, 9),
          },
        }),
      );
      expect(onUserDrawingInput).not.toHaveBeenCalledWith(
        expect.objectContaining({
          anchor: testCore.resolveUserDrawingInputPoint(160, 120)?.anchor,
        }),
      );

      core.dispose();
    },
  );

  it('applies strong magnet mode to web drawing input points', async () => {
    const { ChartCore } = await import('./ChartCore');
    const onUserDrawingInput = vi.fn(() => true);
    const core = new ChartCore({
      container,
      width: 100,
      height: 100,
      margins: { top: 0, right: 0, bottom: 0, left: 0 },
      onUserDrawingInput,
    });
    core.setViewport({ startTime: 0, endTime: 100, priceMin: 0, priceMax: 100 });
    core.setBars([{ time: 50, open: 40, high: 80, low: 20, close: 60, volume: 1 }]);
    core.setUserDrawingState({
      version: 1,
      activeTool: 'horizontalLine',
      magnetMode: 'strong',
      selection: null,
      draft: null,
      textEdit: null,
      drawings: [],
    } satisfies UserDrawingState);

    const testCore = core as unknown as {
      handlePlotTap(x: number, y: number, source: 'mouse' | 'touch'): unknown;
    };

    expect(testCore.handlePlotTap(48, 18, 'mouse')).toMatchObject({ target: 'drawingTool' });
    expect(onUserDrawingInput).toHaveBeenCalledWith(
      expect.objectContaining({
        paneId: 'main',
        anchor: { time: 50, price: 80 },
      }),
    );

    core.dispose();
  });

  it.each(['trendLine', 'rectangle', 'circle', 'ellipse', 'priceRange', 'datePriceRange'] satisfies UserDrawingTool[])(
    'commits %s from click placement of each anchor',
    async (tool) => {
      const { ChartCore } = await import('./ChartCore');
      const onUserDrawingInput = vi.fn(() => true);
      const core = new ChartCore({
        container,
        width: 100,
        height: 100,
        margins: { top: 0, right: 0, bottom: 0, left: 0 },
        onUserDrawingInput,
      });
      core.setViewport({ startTime: 0, endTime: 100, priceMin: 0, priceMax: 100 });
      core.setUserDrawingState({
        version: 1,
        activeTool: tool,
        magnetMode: 'off',
        selection: null,
        draft: null,
        textEdit: null,
        drawings: [],
      } satisfies UserDrawingState);

      const testCore = core as unknown as {
        handlePlotTap(x: number, y: number, source: 'mouse' | 'touch'): unknown;
        resolveUserDrawingInputPoint(x: number, y: number): UserDrawingInputPoint | null;
      };

      const firstAnchor = testCore.resolveUserDrawingInputPoint(48, 18)?.anchor;
      const secondAnchor = testCore.resolveUserDrawingInputPoint(72, 40)?.anchor;
      expect(testCore.handlePlotTap(48, 18, 'mouse')).toMatchObject({ target: 'drawingTool' });
      expect(testCore.handlePlotTap(72, 40, 'mouse')).toMatchObject({ target: 'drawingTool' });
      expect(onUserDrawingInput).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ paneId: 'main', anchor: firstAnchor }),
      );
      expect(onUserDrawingInput).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ paneId: 'main', anchor: secondAnchor }),
      );

      core.dispose();
    },
  );

  it('commits a multi-anchor tool from a click on each anchor', async () => {
    const { ChartCore } = await import('./ChartCore');
    const onUserDrawingInput = vi.fn(() => true);
    const core = new ChartCore({
      container,
      width: 100,
      height: 100,
      margins: { top: 0, right: 0, bottom: 0, left: 0 },
      onUserDrawingInput,
    });
    core.setViewport({ startTime: 0, endTime: 100, priceMin: 0, priceMax: 100 });
    core.setUserDrawingState({
      version: 1,
      activeTool: 'longPosition',
      magnetMode: 'off',
      selection: null,
      draft: null,
      textEdit: null,
      drawings: [],
    } satisfies UserDrawingState);

    const testCore = core as unknown as {
      handlePlotTap(x: number, y: number, source: 'mouse' | 'touch'): unknown;
    };

    expect(testCore.handlePlotTap(20, 20, 'mouse')).toMatchObject({ target: 'drawingTool' });
    expect(testCore.handlePlotTap(48, 18, 'mouse')).toMatchObject({ target: 'drawingTool' });
    expect(testCore.handlePlotTap(70, 60, 'mouse')).toMatchObject({ target: 'drawingTool' });
    expect(onUserDrawingInput).toHaveBeenCalledTimes(3);
    expect(onUserDrawingInput).toHaveBeenCalledWith(expect.objectContaining({ paneId: 'main' }));

    core.dispose();
  });

  it('constrains the cyclic line second click to a horizontal baseline when placement is constrained', async () => {
    const { ChartCore } = await import('./ChartCore');
    const onUserDrawingInput = vi.fn(() => true);
    const core = new ChartCore({
      container,
      width: 800,
      height: 600,
      onUserDrawingInput,
    });
    core.setViewport({ startTime: 0, endTime: 100, priceMin: 0, priceMax: 100 });

    const testCore = core as unknown as {
      handlePlotTap(
        x: number,
        y: number,
        source: 'mouse' | 'touch',
        options?: { constrainedPlacement?: boolean },
      ): unknown;
      resolveUserDrawingInputPoint(x: number, y: number): UserDrawingInputPoint | null;
    };

    const startAnchor = testCore.resolveUserDrawingInputPoint(100, 100)?.anchor;
    core.setUserDrawingState({
      version: 1,
      activeTool: 'cyclicLines',
      selection: null,
      draft: {
        tool: 'cyclicLines',
        paneId: 'main',
        anchors: [startAnchor!],
        style: DEFAULT_USER_DRAWING_STYLE,
        startedAt: 0,
      },
      textEdit: null,
      drawings: [],
    } satisfies UserDrawingState);

    testCore.handlePlotTap(160, 120, 'mouse', { constrainedPlacement: true });

    const expectedConstrainedEnd = testCore.resolveUserDrawingInputPoint(160, 100);
    expect(onUserDrawingInput).toHaveBeenCalledWith(
      expect.objectContaining({
        paneId: 'main',
        anchor: expectedConstrainedEnd?.anchor,
      }),
    );
    expect(onUserDrawingInput).not.toHaveBeenCalledWith(
      expect.objectContaining({
        anchor: testCore.resolveUserDrawingInputPoint(160, 120)?.anchor,
      }),
    );

    core.dispose();
  });

  it('does not engage placement drag for click-placement tools', async () => {
    const { ChartCore } = await import('./ChartCore');
    const onUserDrawingCancelDraft = vi.fn();
    const core = new ChartCore({
      container,
      width: 800,
      height: 600,
      onUserDrawingCancelDraft,
    });
    core.setViewport({ startTime: 0, endTime: 100, priceMin: 0, priceMax: 100 });
    core.setUserDrawingState({
      version: 1,
      activeTool: 'rectangle',
      selection: null,
      draft: null,
      textEdit: null,
      drawings: [],
    } satisfies UserDrawingState);

    const eventCallbacks = eventManagerInstances.at(-1)?.callbacks;
    expect(eventCallbacks).toBeDefined();
    // A drag gesture with a click-placement tool active must not start any placement gesture.
    expect(eventCallbacks?.onDrawingDragStart?.(100, 100, 'mouse')).toBe(false);
    eventCallbacks?.onDrawingDragCancel?.('mouse');

    expect(onUserDrawingCancelDraft).not.toHaveBeenCalled();

    core.dispose();
  });

  it('routes EventManager measure drags through the temporary measure lifecycle', async () => {
    const { ChartCore } = await import('./ChartCore');
    const onUserDrawingMeasureStart = vi.fn(() => true);
    const onUserDrawingMeasureMove = vi.fn(() => true);
    const onUserDrawingMeasureEnd = vi.fn();
    const onUserDrawingCancelDraft = vi.fn();
    const core = new ChartCore({
      container,
      width: 800,
      height: 600,
      onUserDrawingMeasureStart,
      onUserDrawingMeasureMove,
      onUserDrawingMeasureEnd,
      onUserDrawingCancelDraft,
    });
    core.setViewport({ startTime: 0, endTime: 100, priceMin: 0, priceMax: 100 });
    core.setUserDrawingState({
      version: 1,
      activeTool: 'rectangle',
      measureMode: 'on',
      selection: { drawingId: 'selected' },
      draft: null,
      textEdit: null,
      drawings: [
        {
          id: 'selected',
          kind: 'horizontalLine',
          paneId: 'main',
          visible: true,
          locked: false,
          createdAt: 1,
          updatedAt: 1,
          style: { lineColor: '#fff', lineWidth: 1, lineStyle: 'solid' },
          price: 50,
        },
      ],
    } satisfies UserDrawingState);

    const eventCallbacks = eventManagerInstances.at(-1)?.callbacks;
    expect(eventCallbacks).toBeDefined();
    expect(eventCallbacks?.onDrawingDragStart?.(100, 100, 'mouse')).toBe(true);
    expect(eventCallbacks?.onDrawingDragMove?.(140, 120, 'mouse')).toBe(true);
    eventCallbacks?.onDrawingDragEnd?.('mouse');

    expect(onUserDrawingMeasureStart).toHaveBeenCalledWith(expect.objectContaining({ paneId: 'main' }));
    expect(onUserDrawingMeasureMove).toHaveBeenCalledWith(expect.objectContaining({ paneId: 'main' }));
    expect(onUserDrawingMeasureEnd).toHaveBeenCalledTimes(1);

    expect(eventCallbacks?.onDrawingDragStart?.(100, 100, 'touch')).toBe(true);
    eventCallbacks?.onDrawingDragCancel?.('touch');
    expect(onUserDrawingCancelDraft).toHaveBeenCalledTimes(1);

    core.dispose();
  });

  it('constructs with canvas interactive lines', async () => {
    const { ChartCore } = await import('./ChartCore');
    const core = new ChartCore({
      container,
      width: 800,
      height: 600,
      renderOptions: {
        upColor: '#00aa77',
        downColor: '#ee3355',
      },
    });

    core.setBars(makeBars(5));
    core.setOrderLines([
      {
        id: 'order-1',
        price: 50010,
        lineColor: '#ff0000',
        lineStyle: 2,
        lineLength: 100,
        lineLengthUnit: 'percentage',
        extendLeft: true,
        lineWidth: 1,
        editable: true,
        cancellable: true,
        cancelAsSubmit: false,
        partialEnabled: false,
        brackets: null,
        text: 'Limit',
        textShort: 'Lmt',
        quantity: '1',
        quantityShort: '1',
        bodyBackgroundColor: '#111111',
        bodyTextColor: '#ffffff',
        bodyBorderColor: '#ff0000',
        bodyFont: '',
        quantityBackgroundColor: '#111111',
        quantityTextColor: '#ffffff',
        quantityBorderColor: '#ff0000',
        quantityFont: '',
        cancelButtonBackgroundColor: '#111111',
        cancelButtonIconColor: '#ffffff',
        cancelButtonBorderColor: '#ff0000',
        tooltip: '',
        cancelTooltip: 'Cancel',
        modifyTooltip: 'Modify',
        callbacks: {},
      },
    ]);
    core.paint(0xff);

    expect(core.getViewport()).not.toBeNull();
    core.dispose();
  });

  it('passes Konva-managed order bounds to the renderer as axis-label obstacles', async () => {
    const { ChartCore } = await import('./ChartCore');
    const core = new ChartCore({
      container,
      width: 800,
      height: 600,
      renderOptions: {
        upColor: '#00aa77',
        downColor: '#ee3355',
      },
    });

    const renderer = (core as unknown as { renderer: TealchartRenderer }).renderer;
    const renderSpy = vi.spyOn(renderer, 'renderWithLayout');

    core.setBars(makeBars(5));
    core.setOrderLines([makeOrderLine()]);
    core.paint(DIRTY.FULL);

    const renderCall = renderSpy.mock.calls.at(-1);
    expect(renderCall).toBeDefined();
    const canvasPriceLines = renderCall?.[3] ?? [];
    const precomputedBounds = renderCall?.[8] ?? [];

    expect(canvasPriceLines.some((line) => line.type === 'order' || line.id === 'order-1')).toBe(false);
    expect(precomputedBounds).toContainEqual(
      expect.objectContaining({
        lineId: 'order-1',
        type: 'order',
      }),
    );

    core.dispose();
  });

  it('renders existing order bracket prices as standalone interactive lines', async () => {
    const { ChartCore } = await import('./ChartCore');
    const core = new ChartCore({
      container,
      width: 800,
      height: 600,
      renderOptions: { upColor: '#00aa77', downColor: '#ee3355' },
    });

    core.setBars(makeBars(5));
    core.setOrderLines([
      {
        id: 'order-1',
        price: 50010,
        lineColor: '#2196F3',
        lineStyle: 2,
        lineLength: 100,
        lineLengthUnit: 'percentage',
        extendLeft: true,
        lineWidth: 1,
        editable: true,
        cancellable: true,
        cancelAsSubmit: false,
        partialEnabled: false,
        brackets: {
          takeProfit: 50100,
          stopLoss: 49900,
        },
        text: 'Limit',
        textShort: 'Lmt',
        quantity: '1',
        quantityShort: '1',
        bodyBackgroundColor: '#111111',
        bodyTextColor: '#ffffff',
        bodyBorderColor: '#2196F3',
        bodyFont: '',
        quantityBackgroundColor: '#111111',
        quantityTextColor: '#ffffff',
        quantityBorderColor: '#2196F3',
        quantityFont: '',
        cancelButtonBackgroundColor: '#111111',
        cancelButtonIconColor: '#ffffff',
        cancelButtonBorderColor: '#2196F3',
        tooltip: '',
        cancelTooltip: 'Cancel',
        modifyTooltip: 'Modify',
        callbacks: {},
      },
    ]);
    core.paint(DIRTY.FULL);

    const manager = (core as unknown as { priceLineManager: PriceLineManagerProbe }).priceLineManager;
    expect(manager.cachedLineGroups.has('order-1-tp')).toBe(true);
    expect(manager.cachedLineGroups.has('order-1-sl')).toBe(true);
    const tpBound = manager.cachedLineGroups.get('order-1-tp')?.getAttr('boundData') as {
      label?: { backgroundColor: string; textColor: string; secondaryText?: string; filled?: boolean };
    };
    const slBound = manager.cachedLineGroups.get('order-1-sl')?.getAttr('boundData') as {
      label?: { backgroundColor: string; textColor: string; secondaryText?: string; filled?: boolean };
    };
    expect(tpBound.label).toMatchObject({
      backgroundColor: '#00aa77',
      textColor: DEFAULT_TRADE_LINE_FILLED_SEGMENT_TEXT_COLOR,
      filled: true,
    });
    expect(tpBound.label?.secondaryText).toBeUndefined();
    expect(slBound.label).toMatchObject({
      backgroundColor: '#f97316',
      textColor: DEFAULT_TRADE_LINE_FILLED_SEGMENT_TEXT_COLOR,
      filled: true,
    });
    expect(slBound.label?.secondaryText).toBeUndefined();
    const slRefs = manager.cachedLineGroups.get('order-1-sl')?.getAttr('contentRefs') as LineContentRefsProbe;
    expect(slRefs.priceAxisRect?.fill()).toBe(withPriceAxisTagBackgroundAlpha('#f97316'));

    core.dispose();
  });

  // Both of these read an identity out of a bound or a line id. When they
  // preferred the venue's id over the adapter's, a host that sets one - which is
  // most of them - looked its own lines up under a name nothing else used: the
  // bracket drag ran with no preview, and optimistic state was filed under an id
  // no render ever asked about. See CLAUDE.md "Line identity (OEMS)".
  it('keys bracket preview and optimistic state on the adapter id, not the venue id', async () => {
    const { ChartCore } = await import('./ChartCore');
    const core = new ChartCore({ container, width: 800, height: 600 });

    core.setBars(makeBars(5));
    core.setPositionLines([
      makePositionLine({
        id: 'position_1',
        positionId: 'BTC-USDC-Long',
        positionData: { entryPrice: 50010, notional: 1, isLong: true },
      }),
    ]);
    core.paint(DIRTY.FULL);

    const privateCore = core as unknown as {
      _updateBracketDragState(
        type: 'tp' | 'sl',
        lineId: string,
        price: number,
        partialPercent: number,
        dragStartX: number,
        dragCurrentX: number,
      ): void;
      _bracketDragState: { price: number } | null;
      getBoundTradingObject(bound: PriceLineLabelBounds): { objectId: string } | null;
    };

    privateCore._updateBracketDragState('tp', 'position_1', 50500, 100, 0, 20);
    expect(privateCore._bracketDragState).toMatchObject({ price: 50500 });

    privateCore._bracketDragState = null;
    privateCore._updateBracketDragState('tp', 'BTC-USDC-Long', 50500, 100, 0, 20);
    expect(privateCore._bracketDragState).toBeNull();

    const bound = {
      lineId: 'position_1',
      positionId: 'BTC-USDC-Long',
      type: 'position',
      price: 50010,
      originalY: 0,
      adjustedY: 0,
      width: 0,
      height: 0,
      color: '#2196F3',
      label: { primaryText: '50,010' },
      lineStyle: 'solid',
    } as PriceLineLabelBounds;
    expect(privateCore.getBoundTradingObject(bound)?.objectId).toBe('position_1');

    core.dispose();
  });

  it('settles optimistic bracket creates when external order callbacks resolve', async () => {
    const { ChartCore } = await import('./ChartCore');
    const core = new ChartCore({
      container,
      width: 800,
      height: 600,
      renderOptions: { upColor: '#00aa77', downColor: '#ee3355' },
    });

    let resolveSubmit!: () => void;
    const submitPromise = new Promise<void>((resolve) => {
      resolveSubmit = resolve;
    });
    const onSLMoveEnd = vi.fn(() => submitPromise);
    core.setBars(makeBars(5));
    core.setPositionLines([
      makePositionLine({
        brackets: {},
        callbacks: {
          onSLMoveEnd,
        },
      }),
    ]);
    core.paint(DIRTY.FULL);

    const bound = {
      lineId: 'position-1',
      positionId: 'position-1',
      type: 'position',
      price: 50010,
      originalY: 0,
      adjustedY: 0,
      width: 0,
      height: 0,
      color: '#2196F3',
      label: { primaryText: '50,010' },
      lineStyle: 'solid',
      callbacks: {
        onSLMoveEnd,
      },
    } as PriceLineLabelBounds;
    const privateCore = core as unknown as {
      handleBracketMoveEnd(type: 'tp' | 'sl', bound: PriceLineLabelBounds, price: number, percent: number): void;
      oemsActions: { getActions(): unknown[] };
    };

    privateCore.handleBracketMoveEnd('sl', bound, 49900, 75);
    core.paint(DIRTY.FULL);

    const manager = (core as unknown as { priceLineManager: PriceLineManagerProbe }).priceLineManager;
    expect(onSLMoveEnd).toHaveBeenCalledWith(49900, 75);
    expect(privateCore.oemsActions.getActions()).toHaveLength(1);
    expect(manager.cachedLineGroups.has('position-1-sl')).toBe(true);
    const pendingRefs = manager.cachedLineGroups.get('position-1-sl')?.getAttr('contentRefs') as LineContentRefsProbe;
    const pendingBound = manager.cachedLineGroups.get('position-1-sl')?.getAttr('boundData') as PriceLineLabelBounds;
    expect(pendingRefs.priceAxisRect?.fill()).toBe(withPriceAxisTagBackgroundAlpha('#f97316'));
    expect(pendingBound.label).toMatchObject({
      textColor: DEFAULT_TRADE_LINE_FILLED_SEGMENT_TEXT_COLOR,
      filled: true,
    });
    expect(pendingBound.label.secondaryText).toBeUndefined();

    resolveSubmit();
    await Promise.resolve();
    await Promise.resolve();
    core.paint(DIRTY.FULL);

    expect(privateCore.oemsActions.getActions()).toHaveLength(0);
    expect(manager.cachedLineGroups.has('position-1-sl')).toBe(false);

    core.dispose();
  });

  // The partial branch of _drawBracketPreview had no coverage at all, so the
  // marker ladder, its dimming and the summary pill's corner were unverified.
  it('draws the partial marker ladder on one arm, each percent once', async () => {
    const { ChartCore } = await import('./ChartCore');
    const core = new ChartCore({
      container,
      width: 800,
      height: 600,
      renderOptions: { pricePrecision: 0 },
    });

    core.setBars(makeBars(5));
    const fillText = vi.fn();
    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      fill: vi.fn(),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      roundRect: vi.fn(),
      measureText: (text: string) => ({ width: text.length * 7 }),
      setLineDash: vi.fn(),
      fillText,
      font: '',
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      textAlign: 'left',
      textBaseline: 'top',
      globalAlpha: 1,
    };
    const privateCore = core as unknown as {
      _bracketDragState: unknown;
      _drawBracketPreview(ctx: CanvasRenderingContext2D): void;
    };

    privateCore._bracketDragState = {
      type: 'sl',
      positionId: 'position-1',
      price: 49900,
      entryPrice: 50000,
      partialPercent: 50,
      partialEnabled: true,
      dragStartX: 300,
      dragCurrentX: 420,
      positionData: { entryPrice: 50000, isLong: true, notional: 1000 },
      color: '#f97316',
    };
    privateCore._drawBracketPreview(ctx as unknown as CanvasRenderingContext2D);

    const percentCalls = fillText.mock.calls.filter((call) => /^\d+%$/.test(String(call[0])));
    const texts = percentCalls.map((call) => String(call[0]));
    expect(texts).toEqual(['100%', '75%', '50%', '25%', '10%']);

    // Dragging right lays the ladder out to the right of the origin, once.
    const xs = percentCalls.map((call) => Number(call[1]));
    expect(xs.every((x) => x >= 300)).toBe(true);
    expect(new Set(xs).size).toBe(xs.length);

    core.dispose();
  });

  it('draws the active bracket drag price on the price axis overlay', async () => {
    const { ChartCore } = await import('./ChartCore');
    const core = new ChartCore({
      container,
      width: 800,
      height: 600,
      renderOptions: { pricePrecision: 0 },
    });

    core.setBars(makeBars(5));
    const fillText = vi.fn();
    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      fill: vi.fn(),
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      roundRect: vi.fn(),
      measureText: (text: string) => ({ width: text.length * 7 }),
      setLineDash: vi.fn(),
      fillText,
      font: '',
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      textAlign: 'left',
      textBaseline: 'top',
      globalAlpha: 1,
    };
    const privateCore = core as unknown as {
      _bracketDragState: unknown;
      _drawBracketPreview(ctx: CanvasRenderingContext2D): void;
    };

    privateCore._bracketDragState = {
      type: 'sl',
      positionId: 'position-1',
      price: 49900,
      entryPrice: 50000,
      partialPercent: 100,
      partialEnabled: false,
      dragStartX: 300,
      dragCurrentX: 300,
      positionData: { entryPrice: 50000, isLong: true, notional: 1000 },
      color: '#f97316',
    };
    privateCore._drawBracketPreview(ctx as unknown as CanvasRenderingContext2D);

    expect(fillText).toHaveBeenCalledWith('49,900', expect.any(Number), expect.any(Number));

    core.dispose();
  });

  it('renders position lines on the experimental canvas interactive-line path', async () => {
    const { ChartCore } = await import('./ChartCore');
    const core = new ChartCore({
      container,
      width: 800,
      height: 600,
      renderOptions: { upColor: '#00aa77', downColor: '#ee3355' },
    });

    core.setBars(makeBars(5));
    core.setPositionLines([
      {
        id: 'position-1',
        positionId: 'position-1',
        price: 50010,
        lineColor: '#2196F3',
        lineStyle: 0,
        lineLength: 100,
        lineLengthUnit: 'percentage',
        extendLeft: true,
        lineWidth: 1,
        text: 'Long',
        textShort: 'Lng',
        quantity: '1 BTC',
        quantityShort: '1',
        pnl: '-$12.50',
        pnlShort: '-12',
        profitState: 'negative',
        bodyBackgroundColor: '#2196F3',
        bodyTextColor: '#ffffff',
        bodyBorderColor: '#2196F3',
        bodyFont: '',
        quantityBackgroundColor: '#2196F3',
        quantityTextColor: '#ffffff',
        quantityBorderColor: '#2196F3',
        quantityFont: '',
        reverseButtonBackgroundColor: '#2196F3',
        reverseButtonIconColor: '#ffffff',
        reverseButtonBorderColor: '#2196F3',
        closeButtonBackgroundColor: '#2196F3',
        closeButtonIconColor: '#ffffff',
        closeButtonBorderColor: '#2196F3',
        tooltip: '',
        closeTooltip: 'Close',
        reverseTooltip: 'Reverse',
        protectTooltipText: 'Protect',
        partialEnabled: true,
        reversible: true,
        closeable: true,
        brackets: {
          takeProfit: 50100,
          stopLoss: 49900,
        },
        positionData: {
          entryPrice: 50000,
          isLong: true,
          notional: 1000,
        },
        callbacks: {},
      },
      {
        id: 'position-2',
        positionId: 'position-2',
        price: 50020,
        lineColor: '#ef5350',
        lineStyle: 0,
        lineLength: 100,
        lineLengthUnit: 'percentage',
        extendLeft: true,
        lineWidth: 1,
        text: 'Short',
        textShort: 'Shrt',
        quantity: '1 BTC',
        quantityShort: '1',
        pnl: '$12.50',
        pnlShort: '12',
        profitState: 'positive',
        bodyBackgroundColor: '#111111',
        bodyTextColor: '#ffffff',
        bodyBorderColor: '#111111',
        bodyFont: '',
        quantityBackgroundColor: '#111111',
        quantityTextColor: '#ffffff',
        quantityBorderColor: '#111111',
        quantityFont: '',
        reverseButtonBackgroundColor: '#111111',
        reverseButtonIconColor: '#ffffff',
        reverseButtonBorderColor: '#111111',
        closeButtonBackgroundColor: '#111111',
        closeButtonIconColor: '#ffffff',
        closeButtonBorderColor: '#111111',
        tooltip: '',
        closeTooltip: 'Close',
        reverseTooltip: 'Reverse',
        protectTooltipText: 'Protect',
        partialEnabled: false,
        reversible: false,
        closeable: false,
        brackets: null,
        positionData: null,
        callbacks: {},
      },
    ]);
    core.paint(0xff);

    const manager = (core as unknown as { priceLineManager: PriceLineManagerProbe }).priceLineManager;
    const bound = manager.cachedLineGroups.get('position-1')?.getAttr('boundData') as {
      chartLabel?: {
        segments: Array<{ text: string; backgroundColor: string; borderColor: string; textColor: string }>;
        buttons?: Array<{ type: string; backgroundColor: string; borderColor: string; iconColor: string }>;
      };
    };
    expect(bound.chartLabel?.segments.find((segment) => segment.text === '-$12.50')).toMatchObject({
      backgroundColor: 'rgba(62, 136, 221, 1)',
      // Same outline as the rest of the pill, so its top and bottom edge join up.
      borderColor: '#2196F3',
      textColor: '#ee3355',
    });
    expect(bound.chartLabel?.segments.find((segment) => segment.text === 'Long')).toMatchObject({
      backgroundColor: '#2196F3',
      borderColor: '#2196F3',
    });
    expect(bound.chartLabel?.segments.find((segment) => segment.text === '1 BTC')).toMatchObject({
      backgroundColor: '#2196F3',
      borderColor: '#2196F3',
    });
    expect(bound.chartLabel?.buttons?.find((button) => button.type === 'close')).toMatchObject({
      backgroundColor: '#2196F3',
      borderColor: '#2196F3',
      iconColor: '#ffffff',
    });
    expect(bound.chartLabel?.buttons?.find((button) => button.type === 'reverse')).toMatchObject({
      backgroundColor: '#2196F3',
      borderColor: '#2196F3',
      iconColor: '#ffffff',
    });
    // Each bracket chip is outlined in its own ink rather than a shared hairline.
    expect(bound.chartLabel?.buttons?.find((button) => button.type === 'tp')).toMatchObject({
      backgroundColor: 'rgba(28, 153, 226, 1)',
      borderColor: '#00aa77',
      iconColor: '#00aa77',
    });
    expect(bound.chartLabel?.buttons?.find((button) => button.type === 'sl')).toMatchObject({
      backgroundColor: 'rgba(72, 144, 203, 1)',
      borderColor: '#f97316',
      iconColor: '#f97316',
    });
    expect(bound.chartLabel?.buttons?.map((button) => button.type)).toEqual(['reverse', 'close', 'tp', 'sl']);
    const refs = manager.cachedLineGroups.get('position-1')?.getAttr('contentRefs') as LineContentRefsProbe;
    expect(refs.segmentRects?.[0]?.fill()).toBe('#2196F3');
    expect(refs.segmentRects?.[1]?.fill()).toBe('#2196F3');
    expect(refs.segmentRects?.[2]?.fill()).toBe('rgba(62, 136, 221, 1)');
    // The side color arrives as a rail on the leading segment, not as a fill.
    expect(refs.segmentAccents?.[0]?.fill()).toBe('#2196F3');
    expect(refs.segmentAccents?.[1]).toBeUndefined();
    expect(refs.buttonRects?.[0]?.fill()).toBe('#2196F3');
    expect(refs.segmentRects?.[2]?.cornerRadius()).toEqual(0);
    expect(refs.buttonRects?.[0]?.cornerRadius()).toEqual(0);
    expect(refs.buttonRects?.[1]?.cornerRadius()).toEqual([0, 2, 2, 0]);
    expect(refs.buttonRects?.[2]?.cornerRadius()).toEqual([2, 0, 0, 2]);
    expect(refs.segmentRects?.[0]?.x()).toBeGreaterThanOrEqual(60);

    const positiveBound = manager.cachedLineGroups.get('position-2')?.getAttr('boundData') as {
      chartLabel?: {
        segments: Array<{ text: string; backgroundColor: string; borderColor: string; textColor: string }>;
      };
    };
    expect(positiveBound.chartLabel?.segments.find((segment) => segment.text === 'Short')).toMatchObject({
      backgroundColor: '#111111',
      borderColor: '#111111',
    });
    expect(positiveBound.chartLabel?.segments.find((segment) => segment.text === '$12.50')).toMatchObject({
      backgroundColor: 'rgba(15, 38, 31, 1)',
      borderColor: '#111111',
      textColor: '#00aa77',
    });
    expect(core.getViewport()).not.toBeNull();
    core.dispose();
  });

  it('removes the previous last-trade tag on an empty data load and rebuilds it on recovery', async () => {
    const { ChartCore } = await import('./ChartCore');
    const core = new ChartCore({ container, width: 800, height: 600 });
    const bars = makeBars(5);
    const lastTrade: PriceLine = {
      id: 'last-trade',
      price: bars.at(-1)!.close,
      lineStyle: 'solid',
      color: '#26a69a',
      label: { primaryText: 'Last trade', backgroundColor: '#26a69a', textColor: '#ffffff' },
    };
    const { priceLineManager } = core as unknown as { priceLineManager: PriceLineManagerProbe };

    try {
      core.setBars(bars);
      core.setPriceLines([lastTrade]);
      core.paint(DIRTY.DATA_LOAD);
      expect(priceLineManager.cachedLineGroups.has('last-trade')).toBe(true);

      core.setBars([]);
      core.setPriceLines([]);
      core.paint(DIRTY.DATA_LOAD);
      expect(priceLineManager.cachedLineGroups.has('last-trade')).toBe(false);

      core.setBars(bars);
      core.setPriceLines([lastTrade]);
      core.paint(DIRTY.DATA_LOAD);
      expect(priceLineManager.cachedLineGroups.has('last-trade')).toBe(true);
    } finally {
      core.dispose();
    }
  });

  it('updates cached line countdown targets without forcing a rebuild', async () => {
    const { ChartCore } = await import('./ChartCore');
    const core = new ChartCore({
      container,
      width: 800,
      height: 600,
    });

    core.setBars(makeBars(5));
    core.setPriceLines([
      {
        id: 'countdown-line',
        price: 50000,
        lineStyle: 'dashed',
        color: '#26a69a',
        label: {
          primaryText: '50000',
          secondaryText: 'TP',
          backgroundColor: '#26a69a',
          textColor: '#ffffff',
        },
        countdownToTime: 1_000,
      },
    ]);
    core.paint(DIRTY.FULL);

    const manager = (core as unknown as { priceLineManager: CountdownManagerProbe }).priceLineManager;
    expect(manager.countdownTextNodes.get('countdown-line')?.[0]?.targetTime).toBe(1_000);

    core.setPriceLines([
      {
        id: 'countdown-line',
        price: 50000,
        lineStyle: 'dashed',
        color: '#26a69a',
        label: {
          primaryText: '50000',
          secondaryText: 'TP',
          backgroundColor: '#26a69a',
          textColor: '#ffffff',
        },
        countdownToTime: 2_000,
      },
    ]);
    core.paint(DIRTY.FULL);

    expect(manager.countdownTextNodes.get('countdown-line')?.[0]?.targetTime).toBe(2_000);
    core.dispose();
  });

  it('keeps fallback pane overflow membership on collision-cache hits (TEAL-309)', async () => {
    const { ChartCore } = await import('./ChartCore');
    const core = new ChartCore({
      container, width: 800, height: 92, margins: { top: 0, bottom: 32, right: 150 },
      renderOptions: { showVolume: false },
    });
    try {
      core.setBars(makeBars(1));
      core.setViewport({ startTime: 0, endTime: 60_000, priceMin: 0, priceMax: 100 });
      core.setPriceLines(Array.from({ length: 5 }, (_, index) => ({
        id: `order-${index}`, type: 'order', targetPaneId: index < 3 ? 'main' : 'gone',
        price: 50, color: '#fff', lineStyle: 'solid', label: { primaryText: `Order ${index}` },
      })));
      core.setIndicatorPaneInfo({ study: { overlay: true } });
      core.setPlots([{ id: 'readout', title: 'Readout', scriptId: 'study', type: 'plot', values: [50], color: '#fff' }]);
      const probe = core as unknown as { renderer: TealchartRenderer; labelBoundsCache: PriceLineLabelBounds[] };
      const calculate = vi.spyOn(probe.renderer, 'computePriceLineLabelBoundsWithLayout');
      core.paint(DIRTY.REPAINT);
      expect(calculate).toHaveBeenCalledTimes(1);
      const snapshot = () => probe.labelBoundsCache.map((bound) => ({
        id: bound.lineId, pane: bound.targetPaneId, y: bound.adjustedY,
        hidden: bound.axisTagHidden, collapsedInto: bound.axisTagCollapsedInto,
      }));
      const firstFrame = snapshot();
      const triggers = probe.labelBoundsCache.filter((bound) => bound.axisTagOverflowCount !== undefined);
      expect(triggers).toHaveLength(1);
      expect(probe.labelBoundsCache.filter((bound) => bound.axisTagCollapsedInto === triggers[0].lineId))
        .toHaveLength(triggers[0].axisTagOverflowCount!);
      calculate.mockClear();
      core.paint(DIRTY.REPAINT);
      expect(calculate).not.toHaveBeenCalled();
      expect(snapshot()).toEqual(firstFrame);
      expect(probe.labelBoundsCache.every((bound) => bound.targetPaneId === 'main')).toBe(true);
      const visible = probe.labelBoundsCache.filter((bound) => !bound.axisTagHidden)
        .sort((a, b) => a.adjustedY - b.adjustedY);
      for (let index = 1; index < visible.length; index++) {
        expect(visible[index].adjustedY - visible[index].height / 2)
          .toBeGreaterThanOrEqual(visible[index - 1].adjustedY + visible[index - 1].height / 2);
      }
    } finally { core.dispose(); }
  });

  it('updates cached line data and font on the fast path', async () => {
    const { ChartCore } = await import('./ChartCore');
    const core = new ChartCore({
      container,
      width: 800,
      height: 600,
      renderOptions: {
        fontFamily: 'Mock Font',
      },
    });

    core.setBars(makeBars(5));
    core.setPositionLines([
      {
        id: 'position-1',
        positionId: 'position-1',
        price: 50010,
        lineColor: '#ff0000',
        lineStyle: 0,
        lineLength: 100,
        lineLengthUnit: 'percentage',
        extendLeft: true,
        lineWidth: 1,
        partialEnabled: false,
        reversible: false,
        closeable: true,
        brackets: {},
        text: 'Pos',
        textShort: 'Pos',
        quantity: '1',
        quantityShort: '1',
        pnl: '+$0.00',
        pnlShort: '+0',
        profitState: 'positive',
        bodyBackgroundColor: '#111111',
        bodyTextColor: '#ffffff',
        bodyBorderColor: '#ff0000',
        bodyFont: '',
        quantityBackgroundColor: '#111111',
        quantityTextColor: '#ffffff',
        quantityBorderColor: '#ff0000',
        quantityFont: '',
        closeButtonBackgroundColor: '#111111',
        closeButtonIconColor: '#ffffff',
        closeButtonBorderColor: '#ff0000',
        tooltip: '',
        closeTooltip: 'Close',
        reverseTooltip: 'Reverse',
        protectTooltipText: 'Protect',
        reverseButtonBackgroundColor: '#111111',
        reverseButtonIconColor: '#ffffff',
        reverseButtonBorderColor: '#ff0000',
        positionData: {
          entryPrice: 50000,
          isLong: true,
          notional: 1000,
        },
        callbacks: {},
      },
    ]);
    core.paint(DIRTY.FULL);

    const manager = (core as unknown as { priceLineManager: PriceLineManagerProbe }).priceLineManager;
    const initialBound = manager.cachedLineGroups.get('position-1')?.getAttr('boundData') as {
      partialEnabled?: boolean;
    };
    expect(initialBound.partialEnabled).toBe(false);
    expect(manager.options.fontFamily).toBe('Mock Font');

    core.setPositionLines([
      {
        id: 'position-1',
        positionId: 'position-1b',
        price: 50010,
        lineColor: '#ff0000',
        lineStyle: 0,
        lineLength: 100,
        lineLengthUnit: 'percentage',
        extendLeft: true,
        lineWidth: 1,
        partialEnabled: true,
        reversible: false,
        closeable: true,
        brackets: {},
        text: 'Pos',
        textShort: 'Pos',
        quantity: '1',
        quantityShort: '1',
        pnl: '+$0.00',
        pnlShort: '+0',
        profitState: 'positive',
        bodyBackgroundColor: '#111111',
        bodyTextColor: '#ffffff',
        bodyBorderColor: '#ff0000',
        bodyFont: '',
        quantityBackgroundColor: '#111111',
        quantityTextColor: '#ffffff',
        quantityBorderColor: '#ff0000',
        quantityFont: '',
        closeButtonBackgroundColor: '#111111',
        closeButtonIconColor: '#ffffff',
        closeButtonBorderColor: '#ff0000',
        tooltip: '',
        closeTooltip: 'Close',
        reverseTooltip: 'Reverse',
        protectTooltipText: 'Protect',
        reverseButtonBackgroundColor: '#111111',
        reverseButtonIconColor: '#ffffff',
        reverseButtonBorderColor: '#ff0000',
        positionData: {
          entryPrice: 50000,
          isLong: true,
          notional: 1000,
        },
        callbacks: {},
      },
    ]);
    core.paint(DIRTY.FULL);

    const updatedBound = manager.cachedLineGroups.get('position-1')?.getAttr('boundData') as {
      partialEnabled?: boolean;
      positionId?: string;
    };
    expect(updatedBound.partialEnabled).toBe(true);
    expect(updatedBound.positionId).toBe('position-1b');
    core.dispose();
  });

  it('makes trade-axis boxes interactive while their text remains passive', async () => {
    const { ChartCore } = await import('./ChartCore');
    const core = new ChartCore({
      container,
      width: 800,
      height: 600,
    });

    core.setBars(makeBars(5));
    core.setOrderLines([
      {
        id: 'order-axis-hit',
        price: 50010,
        lineColor: '#ff0000',
        lineStyle: 2,
        lineLength: 100,
        lineLengthUnit: 'percentage',
        extendLeft: true,
        lineWidth: 1,
        editable: true,
        cancellable: true,
        cancelAsSubmit: false,
        partialEnabled: false,
        brackets: null,
        text: 'Limit',
        textShort: 'Lmt',
        quantity: '1',
        quantityShort: '1',
        bodyBackgroundColor: '#111111',
        bodyTextColor: '#ffffff',
        bodyBorderColor: '#ff0000',
        bodyFont: '',
        quantityBackgroundColor: '#111111',
        quantityTextColor: '#ffffff',
        quantityBorderColor: '#ff0000',
        quantityFont: '',
        cancelButtonBackgroundColor: '#111111',
        cancelButtonIconColor: '#ffffff',
        cancelButtonBorderColor: '#ff0000',
        tooltip: '',
        cancelTooltip: 'Cancel',
        modifyTooltip: 'Modify',
        callbacks: {},
      },
    ]);
    core.paint(DIRTY.FULL);

    const manager = (core as unknown as { priceLineManager: PriceLineManagerProbe }).priceLineManager;
    const refs = manager.cachedLineGroups.get('order-axis-hit')?.getAttr('contentRefs') as LineContentRefsProbe;

    expect(refs.priceAxisRect?.listening()).toBe(true);
    expect(refs.priceAxisPrimaryText?.listening()).toBe(false);
    expect(refs.segmentRects?.[0]?.fill()).toBe('#111111');
    expect(refs.segmentRects?.[1]?.fill()).toBe('#111111');
    expect(refs.buttonRects?.[0]?.fill()).toBe('#111111');
    expect(refs.segmentRects?.[0]?.x()).toBeGreaterThanOrEqual(60);
    core.dispose();
  });

  it('keeps the grabbing cursor while EventManager hover processing runs during order drags', async () => {
    const { ChartCore } = await import('./ChartCore');
    const core = new ChartCore({
      container,
      width: 800,
      height: 600,
    });

    core.setBars(makeBars(5));
    core.setOrderLines([
      {
        id: 'order-cursor',
        price: 50010,
        lineColor: '#ff0000',
        lineStyle: 2,
        lineLength: 100,
        lineLengthUnit: 'percentage',
        extendLeft: true,
        lineWidth: 1,
        editable: true,
        cancellable: true,
        cancelAsSubmit: false,
        partialEnabled: false,
        brackets: null,
        text: 'Limit',
        textShort: 'Lmt',
        quantity: '1',
        quantityShort: '1',
        bodyBackgroundColor: '#111111',
        bodyTextColor: '#ffffff',
        bodyBorderColor: '#ff0000',
        bodyFont: '',
        quantityBackgroundColor: '#111111',
        quantityTextColor: '#ffffff',
        quantityBorderColor: '#ff0000',
        quantityFont: '',
        cancelButtonBackgroundColor: '#111111',
        cancelButtonIconColor: '#ffffff',
        cancelButtonBorderColor: '#ff0000',
        tooltip: '',
        cancelTooltip: 'Cancel',
        modifyTooltip: 'Modify',
        callbacks: {},
      },
    ]);
    core.paint(DIRTY.FULL);

    const chartContainer = container.firstElementChild as HTMLElement;
    const manager = (core as unknown as { priceLineManager: PriceLineManagerProbe }).priceLineManager;
    const lineGroup = manager.cachedLineGroups.get('order-cursor');
    const draggableRects = lineGroup?.find((node: Konva.Node) => node instanceof Konva.Rect && node.draggable()) as
      | Konva.Rect[]
      | undefined;
    const orderDragRect = draggableRects?.[0];

    expect(orderDragRect).toBeDefined();

    orderDragRect!.fire('dragstart');
    expect(chartContainer.style.cursor).toBe('grabbing');

    eventManagerInstances[0]?.callbacks.onCursorChange?.('crosshair');
    expect(chartContainer.style.cursor).toBe('grabbing');

    orderDragRect!.fire('dragend');
    expect(chartContainer.style.cursor).toBe('crosshair');
    core.dispose();
  });

  it('does not let crosshair overlay repaint override the active pan cursor', async () => {
    const { ChartCore } = await import('./ChartCore');
    const core = new ChartCore({
      container,
      width: 800,
      height: 600,
      onContextMenu: vi.fn(),
    });

    core.setBars(makeBars(5));
    core.paint(DIRTY.FULL);

    const chartContainer = container.firstElementChild as HTMLElement;
    const eventManager = eventManagerInstances[0];

    eventManager.callbacks.onCrossHairMoved?.(729, 120);
    eventManager.callbacks.onCrosshairRender?.();
    const plusButtonBounds = (core as unknown as { _plusButtonBounds: { x: number; y: number; r: number } | null })
      ._plusButtonBounds;
    expect(plusButtonBounds).not.toBeNull();
    eventManager.callbacks.onCrossHairMoved?.(plusButtonBounds!.x, 120);
    eventManager.callbacks.onCrosshairRender?.();
    expect(chartContainer.style.cursor).toBe('pointer');

    eventManager.isDragging = true;
    eventManager.activeCursor = 'grabbing';
    eventManager.callbacks.onCursorChange?.('grabbing');
    eventManager.callbacks.onCrossHairMoved?.(plusButtonBounds!.x, 140);
    eventManager.callbacks.onCrosshairRender?.();
    expect(chartContainer.style.cursor).toBe('grabbing');

    eventManager.isDragging = false;
    eventManager.activeCursor = null;
    eventManager.callbacks.onCursorChange?.('crosshair');
    expect(chartContainer.style.cursor).toBe('crosshair');
    core.dispose();
  });

  it('keeps the crosshair + button x stable while price label text changes width', async () => {
    const { ChartCore } = await import('./ChartCore');
    const core = new ChartCore({
      container,
      width: 800,
      height: 600,
      onContextMenu: vi.fn(),
      renderOptions: { pricePrecision: 0 },
    });

    core.setBars(makeBars(2, 0, 60));
    core.setViewport({ startTime: 0, endTime: 100, priceMin: 1, priceMax: 900000 });

    const eventManager = eventManagerInstances[0];
    eventManager.callbacks.onCrossHairMoved?.(700, 120);
    eventManager.callbacks.onCrosshairRender?.();
    const highPriceBounds = (core as unknown as { _plusButtonBounds: { x: number } | null })._plusButtonBounds;

    eventManager.callbacks.onCrossHairMoved?.(700, 520);
    eventManager.callbacks.onCrosshairRender?.();
    const lowPriceBounds = (core as unknown as { _plusButtonBounds: { x: number } | null })._plusButtonBounds;

    expect(highPriceBounds).not.toBeNull();
    expect(lowPriceBounds).not.toBeNull();
    expect(lowPriceBounds?.x).toBe(highPriceBounds?.x);

    core.dispose();
  });

  it('clears the crosshair axis labels when bars are emptied and restores them when bars return', async () => {
    const fillText = vi.fn();
    const clearRect = vi.fn();
    const stroke = vi.fn();
    stubCanvasContext({ fillText, clearRect, stroke });
    const { ChartCore } = await import('./ChartCore');
    const core = new ChartCore({ container, width: 800, height: 600 });
    const bars = makeBars(5);
    const { onCrossHairMoved, onCrosshairRender } = eventManagerInstances[0].callbacks;
    const moveCrosshair = () => {
      onCrossHairMoved?.(500, 250);
      onCrosshairRender?.();
    };

    try {
      core.setBars(bars);
      moveCrosshair();
      expect(fillText).toHaveBeenCalledTimes(2);

      core.setBars([]);
      fillText.mockClear();
      clearRect.mockClear();
      stroke.mockClear();
      moveCrosshair();
      expect(clearRect).toHaveBeenCalledWith(0, 0, 800, 600);
      expect(stroke).toHaveBeenCalled();
      expect(fillText).not.toHaveBeenCalled();

      core.setBars(bars);
      moveCrosshair();
      expect(fillText).toHaveBeenCalledTimes(2);
    } finally {
      core.dispose();
    }
  });

  it('renders the crosshair price-axis label with grouped thousands', async () => {
    const fillText = vi.fn();
    stubCanvasContext({ fillText });
    const { ChartCore } = await import('./ChartCore');
    const core = new ChartCore({
      container,
      width: 800,
      height: 600,
      onContextMenu: vi.fn(),
      renderOptions: { pricePrecision: 0.1 },
    });

    core.setBars(makeBars(2, 0, 60));
    core.setViewport({ startTime: 0, endTime: 100, priceMin: 69000, priceMax: 73000 });

    const eventManager = eventManagerInstances[0];
    eventManager.callbacks.onCrossHairMoved?.(700, 250);
    eventManager.callbacks.onCrosshairRender?.();

    expect(fillText.mock.calls.some((call) => String(call[0]).match(/^\d{2},\d{3}\.\d$/))).toBe(true);

    core.dispose();
  });

  // The gesture tags - the crosshair's price and a TP/SL grabber's preview -
  // are the whole lane with the text centred, never a fit to their own text.
  // Konva leaves a layer's hit graph stale while anything on it is dragged, so
  // the crosshair's hit test read the pre-drag graph, found nothing under the
  // cursor and stayed visible - flashing the moment the release lifted the gate
  // that had been hiding it.
  it('keeps Konva hit testing live through a trading-line drag', async () => {
    const { ChartCore } = await import('./ChartCore');
    const core = new ChartCore({ container, width: 800, height: 600 });

    expect(Konva.hitOnDragEnabled).toBe(true);

    core.dispose();
  });

  it('draws the crosshair price tag at one lane-anchored width, text centred', async () => {
    const fillText = vi.fn();
    const roundRect = vi.fn();
    stubCanvasContext({ fillText, roundRect });
    const { ChartCore } = await import('./ChartCore');
    const core = new ChartCore({
      container,
      width: 800,
      height: 600,
      onContextMenu: vi.fn(),
      renderOptions: { pricePrecision: 0 },
    });

    core.setBars(makeBars(2, 0, 60));
    core.setViewport({ startTime: 0, endTime: 100, priceMin: 1, priceMax: 900000 });
    const eventManager = eventManagerInstances[0];

    const priceTagOf = (calls: unknown[][]) => {
      const call = calls.filter((entry) => Number(entry[0]) > 700 && Number(entry[3]) === 18).at(-1);
      return call ? { x: Number(call[0]), width: Number(call[2]) } : null;
    };

    eventManager.callbacks.onCrossHairMoved?.(700, 120);
    eventManager.callbacks.onCrosshairRender?.();
    const wide = priceTagOf(roundRect.mock.calls);
    const wideText = fillText.mock.calls.at(-1);

    roundRect.mockClear();
    fillText.mockClear();
    eventManager.callbacks.onCrossHairMoved?.(700, 520);
    eventManager.callbacks.onCrosshairRender?.();
    const narrow = priceTagOf(roundRect.mock.calls);

    expect(wide).not.toBeNull();
    // A six-digit price and a one-digit price get the same tag: it is the lane,
    // not a fit to the text.
    expect(narrow).toEqual(wide);
    expect(wide!.x + wide!.width).toBe(800 - PRICE_AXIS_RIGHT_PADDING);
    expect(Number(wideText?.[1])).toBe(wide!.x + wide!.width / 2);

    core.dispose();
  });

  it('ceil-measures the crosshair price-axis label so decimal text is not clipped', async () => {
    const fillText = vi.fn();
    const roundRect = vi.fn();
    const measureText = vi.fn((text: string) => ({ width: text.length * 7 + 0.4 }));
    stubCanvasContext({ fillText, measureText, roundRect });
    const { ChartCore } = await import('./ChartCore');
    const core = new ChartCore({
      container,
      width: 800,
      height: 600,
      onContextMenu: vi.fn(),
      renderOptions: { pricePrecision: 0.1 },
    });

    core.setBars(makeBars(2, 0, 60));
    core.setViewport({ startTime: 0, endTime: 100, priceMin: 69000, priceMax: 73000 });

    const eventManager = eventManagerInstances[0];
    eventManager.callbacks.onCrossHairMoved?.(700, 250);
    eventManager.callbacks.onCrosshairRender?.();

    const priceText = fillText.mock.calls.find((call) => String(call[0]).match(/^\d{2},\d{3}\.\d$/))?.[0] as
      | string
      | undefined;
    expect(priceText).toBeDefined();

    const priceLabelRect = roundRect.mock.calls.find((call) => call[3] === 18 && Math.abs(Number(call[1]) - 241) < 1);
    expect(priceLabelRect).toBeDefined();
    expect(priceLabelRect?.[2]).toBeGreaterThanOrEqual(Math.ceil(priceText!.length * 7 + 0.4) + 14);
    expect(Number.isInteger(priceLabelRect?.[2])).toBe(true);

    core.dispose();
  });

  it('does not let hover processing override the active price-axis cursor', async () => {
    const { ChartCore } = await import('./ChartCore');
    const core = new ChartCore({
      container,
      width: 800,
      height: 600,
      onContextMenu: vi.fn(),
    });

    core.setBars(makeBars(5));
    core.paint(DIRTY.FULL);

    const chartContainer = container.firstElementChild as HTMLElement;
    const eventManager = eventManagerInstances[0];

    eventManager.isDragging = true;
    eventManager.activeCursor = 'ns-resize';
    eventManager.callbacks.onCursorChange?.('ns-resize');
    expect(chartContainer.style.cursor).toBe('ns-resize');

    eventManager.callbacks.onCrossHairMoved?.(729, 120);
    eventManager.callbacks.onCrosshairRender?.();
    eventManager.callbacks.onCursorChange?.('pointer');
    expect(chartContainer.style.cursor).toBe('ns-resize');

    eventManager.callbacks.onCursorChange?.('crosshair');
    expect(chartContainer.style.cursor).toBe('ns-resize');

    eventManager.isDragging = false;
    eventManager.activeCursor = null;
    eventManager.callbacks.onCursorChange?.('crosshair');
    expect(chartContainer.style.cursor).toBe('crosshair');
    core.dispose();
  });

  it('keeps the pointer cursor while EventManager hover processing runs over draggable order lines', async () => {
    const { ChartCore } = await import('./ChartCore');
    const core = new ChartCore({
      container,
      width: 800,
      height: 600,
    });

    core.setBars(makeBars(5));
    core.setOrderLines([
      {
        id: 'order-hover-cursor',
        price: 50010,
        lineColor: '#ff0000',
        lineStyle: 2,
        lineLength: 100,
        lineLengthUnit: 'percentage',
        extendLeft: true,
        lineWidth: 1,
        editable: true,
        cancellable: true,
        cancelAsSubmit: false,
        partialEnabled: false,
        brackets: null,
        text: 'Limit',
        textShort: 'Lmt',
        quantity: '1',
        quantityShort: '1',
        bodyBackgroundColor: '#111111',
        bodyTextColor: '#ffffff',
        bodyBorderColor: '#ff0000',
        bodyFont: '',
        quantityBackgroundColor: '#111111',
        quantityTextColor: '#ffffff',
        quantityBorderColor: '#ff0000',
        quantityFont: '',
        cancelButtonBackgroundColor: '#111111',
        cancelButtonIconColor: '#ffffff',
        cancelButtonBorderColor: '#ff0000',
        tooltip: '',
        cancelTooltip: 'Cancel',
        modifyTooltip: 'Modify',
        callbacks: {},
      },
    ]);
    core.paint(DIRTY.FULL);

    const chartContainer = container.firstElementChild as HTMLElement;
    const probe = core as unknown as { priceLineManager: PriceLineManagerProbe; stage: Konva.Stage };
    const lineGroup = probe.priceLineManager.cachedLineGroups.get('order-hover-cursor');
    const draggableRects = lineGroup?.find((node: Konva.Node) => node instanceof Konva.Rect && node.draggable()) as
      | Konva.Rect[]
      | undefined;
    const orderDragRect = draggableRects?.[0];

    expect(orderDragRect).toBeDefined();

    const originalGetIntersection = probe.stage.getIntersection.bind(probe.stage);
    vi.spyOn(probe.stage, 'getIntersection').mockImplementation((pos) => {
      return pos.x === 123 && pos.y === 234 ? orderDragRect! : originalGetIntersection(pos);
    });

    eventManagerInstances[0]?.callbacks.onCrossHairMoved?.(123, 234);
    eventManagerInstances[0]?.callbacks.onCursorChange?.('pointer');
    expect(chartContainer.style.cursor).toBe('pointer');

    orderDragRect!.fire('mouseenter');
    expect(chartContainer.style.cursor).toBe('pointer');

    eventManagerInstances[0]?.callbacks.onCursorChange?.('pointer');
    expect(chartContainer.style.cursor).toBe('pointer');

    core.dispose();
  });

  // The + button has to be both: interactive, so pressing it cannot start a pan,
  // and reported as crosshair chrome, so it cannot stand the crosshair down. It
  // is drawn on the crosshair line at the cursor's own y, so the pointer is
  // inside it whenever it is in that strip - and suppressing the crosshair hid
  // it, which cleared these bounds, which brought both back next move.
  it('reports the + button as interactive and as crosshair chrome', async () => {
    const core = await createChartCore();
    const probe = eventManagerInstances[eventManagerInstances.length - 1];

    // Stand in for a drawn + button, centred on the pointer as it always is.
    const bounds = { x: 700, y: 300, r: 9 };
    (core as unknown as { _plusButtonBounds: typeof bounds })._plusButtonBounds = bounds;

    expect(probe?.callbacks.isOverInteractiveElement?.(bounds.x, bounds.y)).toBe(true);
    expect(probe?.callbacks.isOverCrosshairChrome?.(bounds.x, bounds.y)).toBe(true);
    expect(probe?.callbacks.isOverCrosshairChrome?.(bounds.x + 40, bounds.y)).toBe(false);

    core.dispose();
  });
});

describe('ChartCore action state provenance', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  // An action describes what the venue is expected to report back, so it has to
  // be built from the raw line. Built from the action-applied one, a second
  // gesture inherits the first's unconfirmed guess as a field it must also see
  // echoed - and could never confirm either.
  it('builds a new action from the raw line, not from an unconfirmed one', async () => {
    const { ChartCore } = await import('./ChartCore');
    const core = new ChartCore({ container, width: 800, height: 600 });
    const onSLMoveEnd = vi.fn(() => Promise.resolve());
    const onTPMoveEnd = vi.fn(() => Promise.resolve());

    core.setBars(makeBars(5));
    core.setPositionLines([makePositionLine({ brackets: {}, callbacks: { onSLMoveEnd, onTPMoveEnd } })]);

    const bound = {
      lineId: 'position-1',
      positionId: 'position-1',
      type: 'position',
      price: 50010,
      originalY: 0,
      adjustedY: 0,
      width: 0,
      height: 0,
      color: '#2196F3',
      label: { primaryText: '50,010' },
      lineStyle: 'solid',
      callbacks: { onSLMoveEnd, onTPMoveEnd },
    } as PriceLineLabelBounds;
    const privateCore = core as unknown as {
      handleBracketMoveEnd(type: 'tp' | 'sl', bound: PriceLineLabelBounds, price: number): void;
      oemsActions: { getAction(type: string, id: string): { optimisticState: Record<string, unknown> } | null };
    };

    privateCore.handleBracketMoveEnd('sl', bound, 49900);
    await Promise.resolve();
    await Promise.resolve();
    privateCore.handleBracketMoveEnd('tp', bound, 50500);

    const optimisticState = privateCore.oemsActions.getAction('position', 'position-1')?.optimisticState;
    expect(optimisticState?.takeProfit).toBe(50500);
    expect(optimisticState?.stopLoss).toBeUndefined();

    core.dispose();
  });
});

describe('ChartCore host-rendered context menu', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('maps nested source coordinates while adopting original item and custom menus and callbacks', async () => {
    const { ChartCore } = await import('./ChartCore');
    const frame = document.createElement('iframe');
    const sourceFrame = document.createElement('iframe');
    document.body.append(frame, sourceFrame);
    sourceFrame.contentDocument!.body.append(container);
    const target = frame.contentWindow!;
    const listeners = new Set<(input: WebOverlayInput) => void>();
    const environment: WebOverlayEnvironment = {
      document: target.document, window: target, sourceWindow: window, portalRoot: target.document.body,
      sourcePoint: (point) => ({ x: point.clientX + 10, y: point.clientY + 15 }),
      targetPoint: (point) => ({ x: point.x - 10, y: point.y - 15 }), getZoom: () => 1,
    };
    const hosts: WebOverlayHost[] = [];
    const factory: WebOverlayHostFactory = () => {
      const host: WebOverlayHost = {
        surfaceId: `chart-menu-${hosts.length}`, ready: Promise.resolve(environment),
        sourcePoint: (point) => ({ x: point.clientX + 200, y: point.clientY + 100 }),
        sourceRect: () => ({ x: 0, y: 0, width: 800, height: 600 }),
        setContent: vi.fn(), setActive: vi.fn(), dispose: vi.fn(),
        subscribeInput: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
      };
      hosts.push(host);
      return host;
    };
    const itemClick = vi.fn();
    const customClick = vi.fn();
    const custom = document.createElement('button');
    custom.textContent = 'Original custom action';
    custom.addEventListener('click', customClick);
    const core = new ChartCore({ container, width: 800, height: 600, overlayHost: factory,
      onContextMenu: () => [{ position: 'top', text: 'Original item action', click: itemClick }], renderContextMenu: () => custom });
    core.setViewport({ startTime: 0, endTime: 100, priceMin: 0, priceMax: 100 });
    const testCore = core as unknown as { handleContextMenu(x: number, y: number, price: number, time: number, placement?: string): void };
    testCore.handleContextMenu(100, 100, 10, 20);
    expect(document.body.textContent).not.toContain('Original item action');
    await Promise.resolve();
    const menu = target.document.body.firstElementChild as HTMLElement;
    expect(container.ownerDocument).toBe(sourceFrame.contentDocument);
    expect(menu.style.left).toBe('290px');
    expect(menu.style.top).toBe('185px');
    expect(hosts[0].setContent).toHaveBeenCalledWith(menu);
    (menu.firstElementChild as HTMLElement).click();
    expect(itemClick).toHaveBeenCalledOnce();
    expect(hosts[0].dispose).toHaveBeenCalledOnce();
    testCore.handleContextMenu(300, 100, 10, 20, 'crosshairButton');
    await Promise.resolve();
    expect(custom.ownerDocument).toBe(target.document);
    expect(target.document.body.contains(custom)).toBe(true);
    custom.click();
    expect(customClick).toHaveBeenCalledOnce();
    expect(eventManagerInstances.at(-1)?.crosshairPinned).toBe(true);
    listeners.forEach((listener) => listener({ type: 'keydown', inside: true,
      event: new KeyboardEvent('keydown', { key: 'Escape' }) }));
    expect(hosts[1].dispose).toHaveBeenCalledOnce();
    expect(custom.isConnected).toBe(false);
    expect(eventManagerInstances.at(-1)?.crosshairPinned).toBe(false);
    core.dispose();
  });

  // The "+" is where a host asks for its own widget. Right-click and long-press
  // reach the same handler and have not been given away.
  it('renders the host element for the + button and the item list everywhere else', async () => {
    const { ChartCore } = await import('./ChartCore');
    const itemClick = vi.fn();
    const onContextMenu = vi.fn(() => [{ position: 'top' as const, text: 'Fallback action', click: itemClick }]);
    const renderContextMenu = vi.fn(() => {
      const el = document.createElement('div');
      el.textContent = 'Quick order';
      return el;
    });
    const core = new ChartCore({ container, width: 800, height: 600, onContextMenu, renderContextMenu });
    core.setViewport({ startTime: 0, endTime: 100, priceMin: 0, priceMax: 100 });

    const testCore = core as unknown as {
      handleContextMenu(x: number, y: number, price: number, time: number, placement?: string): void;
    };

    testCore.handleContextMenu(100, 100, 10, 20, 'crosshairButton');

    expect(renderContextMenu).toHaveBeenCalledWith(
      expect.objectContaining({ anchorX: 100, anchorY: 100, price: 10, unixTime: 20 }),
    );
    expect(onContextMenu).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('Quick order');

    testCore.handleContextMenu(120, 120, 11, 21);

    expect(onContextMenu).toHaveBeenCalledWith(21, 11);
    expect(document.body.textContent).toContain('Fallback action');
    expect(document.body.textContent).not.toContain('Quick order');

    core.dispose();
  });

  it('keeps the + button target active through the right-axis price label corridor', async () => {
    const { ChartCore } = await import('./ChartCore');
    const core = new ChartCore({
      container,
      width: 800,
      height: 600,
      renderContextMenu: () => document.createElement('div'),
    });
    const testCore = core as unknown as {
      _plusButtonBounds: {
        hitBottom: number;
        hitLeft: number;
        hitRight: number;
        hitTop: number;
        r: number;
        x: number;
        y: number;
      };
      isOverCrosshairPlusButton(x: number, y: number): boolean;
    };
    testCore._plusButtonBounds = {
      x: 100,
      y: 50,
      r: 9,
      hitLeft: 87,
      hitRight: 160,
      hitTop: 37,
      hitBottom: 63,
    };

    expect(testCore.isOverCrosshairPlusButton(100, 50)).toBe(true);
    expect(testCore.isOverCrosshairPlusButton(150, 50)).toBe(true);
    expect(testCore.isOverCrosshairPlusButton(150, 70)).toBe(false);
    expect(testCore.isOverCrosshairPlusButton(170, 50)).toBe(false);

    core.dispose();
  });

  // Without it the host has no idea its content left the screen, and keeps it
  // mounted - subscriptions and all - against a node nobody can see.
  it('tells the host when anything else dismisses what it rendered', async () => {
    const { ChartCore } = await import('./ChartCore');
    const onContextMenuClose = vi.fn();
    const core = new ChartCore({
      container,
      width: 800,
      height: 600,
      onContextMenuClose,
      renderContextMenu: () => {
        const el = document.createElement('div');
        el.textContent = 'Quick order';
        return el;
      },
    });
    core.setViewport({ startTime: 0, endTime: 100, priceMin: 0, priceMax: 100 });

    const testCore = core as unknown as {
      handleContextMenu(x: number, y: number, price: number, time: number, placement?: string): void;
      closeContextMenu(): void;
    };
    testCore.handleContextMenu(100, 100, 10, 20, 'crosshairButton');

    expect(onContextMenuClose).not.toHaveBeenCalled();

    testCore.closeContextMenu();

    expect(onContextMenuClose).toHaveBeenCalledTimes(1);

    // Only for content it was actually showing.
    testCore.closeContextMenu();

    expect(onContextMenuClose).toHaveBeenCalledTimes(1);

    core.dispose();
  });

  it('falls back to the item list when the host declines to render', async () => {
    const { ChartCore } = await import('./ChartCore');
    const onContextMenu = vi.fn(() => [{ position: 'top' as const, text: 'Fallback action', click: vi.fn() }]);
    const core = new ChartCore({
      container,
      width: 800,
      height: 600,
      onContextMenu,
      renderContextMenu: () => null,
    });
    core.setViewport({ startTime: 0, endTime: 100, priceMin: 0, priceMax: 100 });

    (
      core as unknown as {
        handleContextMenu(x: number, y: number, price: number, time: number, placement?: string): void;
      }
    ).handleContextMenu(100, 100, 10, 20, 'crosshairButton');

    expect(onContextMenu).toHaveBeenCalledWith(20, 10);
    expect(document.body.textContent).toContain('Fallback action');

    core.dispose();
  });

  // The popover is portaled to the body, so reaching it leaves the chart and
  // takes the crosshair - and the "+" button drawn on it - with it.
  it('holds the crosshair while the host menu is up', async () => {
    const { ChartCore } = await import('./ChartCore');
    const core = new ChartCore({
      container,
      width: 800,
      height: 600,
      renderContextMenu: () => document.createElement('div'),
    });
    core.setViewport({ startTime: 0, endTime: 100, priceMin: 0, priceMax: 100 });

    (
      core as unknown as {
        handleContextMenu(x: number, y: number, price: number, time: number, placement?: string): void;
      }
    ).handleContextMenu(100, 100, 10, 20, 'crosshairButton');

    expect(eventManagerInstances.at(-1)?.crosshairPinned).toBe(true);

    core.dispose();
  });

  it('keeps the crosshair when the host closes after submitting, and drops it on a dismissal', async () => {
    const { ChartCore } = await import('./ChartCore');
    const closeRef: { current: ((options?: { retainCrosshair?: boolean }) => void) | null } = { current: null };
    const core = new ChartCore({
      container,
      width: 800,
      height: 600,
      renderContextMenu: (context) => {
        closeRef.current = context.close;
        return document.createElement('div');
      },
    });
    core.setViewport({ startTime: 0, endTime: 100, priceMin: 0, priceMax: 100 });

    const openMenu = () =>
      (
        core as unknown as {
          handleContextMenu(x: number, y: number, price: number, time: number, placement?: string): void;
        }
      ).handleContextMenu(100, 100, 10, 20, 'crosshairButton');

    openMenu();
    closeRef.current?.({ retainCrosshair: true });

    const eventManager = eventManagerInstances.at(-1);
    expect(eventManager?.crosshairPinned).toBe(false);
    expect(eventManager?.crosshairHiddenCount).toBe(0);

    openMenu();
    closeRef.current?.();

    expect(eventManager?.crosshairHiddenCount).toBe(1);

    core.dispose();
  });

  it('closes what it rendered when the host asks it to', async () => {
    const { ChartCore } = await import('./ChartCore');
    const closeRef: { current: (() => void) | null } = { current: null };
    const core = new ChartCore({
      container,
      width: 800,
      height: 600,
      renderContextMenu: (context) => {
        closeRef.current = context.close;
        const el = document.createElement('div');
        el.textContent = 'Quick order';
        return el;
      },
    });
    core.setViewport({ startTime: 0, endTime: 100, priceMin: 0, priceMax: 100 });

    (
      core as unknown as {
        handleContextMenu(x: number, y: number, price: number, time: number, placement?: string): void;
      }
    ).handleContextMenu(100, 100, 10, 20, 'crosshairButton');

    expect(document.body.textContent).toContain('Quick order');

    closeRef.current?.();

    expect(document.body.textContent).not.toContain('Quick order');

    core.dispose();
  });
});

// AGT-417: the vertical crosshair snapped to candles but not always to the body
// centre. Both are read off the same recorded canvas calls, in device pixels.
describe('ChartCore crosshair lands on the candle body centre', () => {
  const margins = { top: 10, right: 58, bottom: 28, left: 0 };
  const width = 800;
  const height = 600;

  afterEach(() => {
    clearChartStoreCache();
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
  });

  it.each(crosshairCandleCentreCases().map((testCase) => [testCase.name, testCase] as const))(
    '%s',
    async (_name, testCase) => {
      type Call = { op: string; args: number[] };
      const calls: Call[] = [];
      const record =
        (op: string) =>
        (...args: number[]) => {
          calls.push({ op, args });
        };
      stubCanvasContext({
        moveTo: record('moveTo'),
        lineTo: record('lineTo'),
        stroke: record('stroke'),
        fillRect: record('fillRect'),
      });
      vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
        cb(0);
        return 0;
      });
      vi.stubGlobal('cancelAnimationFrame', () => {});
      vi.stubGlobal('devicePixelRatio', testCase.devicePixelRatio);
      const container = document.createElement('div');
      document.body.appendChild(container);

      const { ChartCore } = await import('./ChartCore');
      const core = new ChartCore({
        container,
        width,
        height,
        margins,
        interval: testCase.interval as never,
        renderOptions: { showVolume: false },
      });
      core.setBars(testCase.bars);
      core.setViewport(testCase.viewport);
      calls.length = 0;
      core.paint(DIRTY.FULL);

      // A candle is its wick (moveTo/lineTo at one x, strictly inside the pane)
      // followed by its body's fillRect.
      const bodyCentres: number[] = [];
      for (let i = 0; i + 3 < calls.length; i += 1) {
        const [move, line, stroke, body] = calls.slice(i, i + 4);
        if (move.op !== 'moveTo' || line.op !== 'lineTo' || stroke.op !== 'stroke' || body.op !== 'fillRect') continue;
        if (move.args[0] !== line.args[0] || move.args[1] <= margins.top) continue;
        const wickX = move.args[0];
        if (wickX < margins.left || wickX > width - margins.right) continue;
        const [bodyX, , bodyWidth] = body.args;
        expect(bodyX + bodyWidth / 2).toBeCloseTo(wickX, 9);
        bodyCentres.push(wickX);
      }
      expect(bodyCentres.length).toBeGreaterThan(3);

      const eventManager = eventManagerInstances.at(-1)!;
      const snap = eventManager.callbacks.snapCrosshairPoint!;
      const y = height / 3;
      const dpr = testCase.devicePixelRatio;
      const misses: string[] = [];
      bodyCentres.forEach((centre, index) => {
        for (const offset of cursorOffsetsAround(bodyCentres, index)) {
          const point = snap(centre + offset, y);
          calls.length = 0;
          eventManager.callbacks.onCrossHairMoved?.(point.x, point.y);
          eventManager.callbacks.onCrosshairRender?.();
          const vertical = calls.find(
            (call, callIndex) =>
              call.op === 'moveTo' &&
              call.args[1] === margins.top &&
              calls[callIndex + 1]?.op === 'lineTo' &&
              calls[callIndex + 1].args[0] === call.args[0],
          );
          const drawnX = vertical?.args[0] ?? Number.NaN;
          if (!(Math.abs(drawnX * dpr - centre * dpr) < 1e-6)) {
            misses.push(
              `cursor ${(centre + offset).toFixed(2)}: crosshair ${(drawnX * dpr).toFixed(3)} != body ${(centre * dpr).toFixed(3)} device px`,
            );
          }
        }
      });
      expect(misses.slice(0, 5)).toEqual([]);

      core.dispose();
    },
  );
});

describe('ChartCore order-line context menu', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    eventManagerInstances.length = 0;
    stubCanvasContext();
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0);
      return 0;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.stubGlobal('devicePixelRatio', 1);
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    clearChartStoreCache();
    document.body.innerHTML = '';
  });

  async function setup(line: OrderLineRenderData, onOrderCancel?: () => Promise<void>) {
    const { ChartCore } = await import('./ChartCore');
    const onContextMenu = vi.fn(() => []);
    const core = new ChartCore({ container, width: 800, height: 600, onContextMenu, onOrderCancel });
    core.setBars(makeBars(5));
    core.setOrderLines([line]);
    core.paint(DIRTY.FULL);
    const manager = (core as unknown as {
      priceLineManager: {
        getOrderLineIdAtPoint(x: number, y: number): string | null;
        cachedLineGroups: Map<string, Konva.Group>;
      };
    }).priceLineManager;
    // Find a painted label/tag point, then the bare line at its projected price.
    let point: { x: number; y: number } | null = null;
    for (let y = 0; y < 600 && !point; y += 1) {
      for (let x = 0; x < 800 && !point; x += 4) {
        if (manager.getOrderLineIdAtPoint(x, y) === line.id) point = { x, y };
      }
    }
    const callbacks = eventManagerInstances.at(-1)!.callbacks;
    const bareLinePoint = { x: 600, y: manager.cachedLineGroups.get(line.id)!.getAttr('lineY') as number };
    return { callbacks, core, onContextMenu, point: point!, bareLinePoint };
  }

  const openMenu = () => document.querySelector<HTMLElement>('[role="menu"][aria-label="Order actions"]');

  it('opens the line menu on right-click and reports the chosen item with the page anchor', async () => {
    const onContextMenuItemClick = vi.fn();
    const { callbacks, core, point } = await setup(
      makeOrderLine({
        contextMenuItems: [{ id: 'chase', text: 'Chase this order' }],
        callbacks: { onContextMenuItemClick },
      }),
    );
    expect(point).not.toBeNull();

    expect(callbacks.onTradingLineContextMenu?.(point.x, point.y, 312, 208)).toBe(true);
    const menu = openMenu();
    expect(menu).not.toBeNull();
    const item = menu!.querySelector<HTMLElement>('[role="menuitem"]')!;
    expect(item.textContent).toBe('Chase this order');
    expect(document.activeElement).toBe(item);

    item.click();
    expect(onContextMenuItemClick).toHaveBeenCalledWith({ itemId: 'chase', anchorX: 312, anchorY: 208 });
    expect(openMenu()).toBeNull();
    core.dispose();
  });

  it('leaves a line without menu items to the chart menu', async () => {
    const { callbacks, core, point } = await setup(makeOrderLine());
    expect(callbacks.onTradingLineContextMenu?.(point.x, point.y, 312, 208)).toBe(false);
    expect(openMenu()).toBeNull();
    core.dispose();
  });

  it('declines a right-click on the bare order line so the chart menu can handle it (TEAL-318)', async () => {
    const onContextMenuItemClick = vi.fn();
    const { callbacks, core, bareLinePoint } = await setup(
      makeOrderLine({ contextMenuItems: [{ id: 'chase', text: 'Chase this order' }], callbacks: { onContextMenuItemClick } }),
    );
    expect(callbacks.onTradingLineContextMenu?.(bareLinePoint.x, bareLinePoint.y, 600, 200)).toBe(false);
    expect(openMenu()).toBeNull();
    expect(onContextMenuItemClick).not.toHaveBeenCalled();
    core.dispose();
  });

  it('leaves a point off every line to the chart menu', async () => {
    const { callbacks, core } = await setup(
      makeOrderLine({
        contextMenuItems: [{ id: 'chase', text: 'Chase this order' }],
        callbacks: { onContextMenuItemClick: vi.fn() },
      }),
    );
    expect(callbacks.onTradingLineContextMenu?.(400, 2, 400, 2)).toBe(false);
    core.dispose();
  });

  it('closes the menu when its order leaves the chart, and on dispose', async () => {
    const line = makeOrderLine({
      contextMenuItems: [{ id: 'chase', text: 'Chase this order' }],
      callbacks: { onContextMenuItemClick: vi.fn() },
    });
    const { callbacks, core, point } = await setup(line);

    callbacks.onTradingLineContextMenu?.(point.x, point.y, 10, 10);
    expect(openMenu()).not.toBeNull();
    core.setOrderLines([]);
    expect(openMenu()).toBeNull();

    core.setOrderLines([line]);
    callbacks.onTradingLineContextMenu?.(point.x, point.y, 10, 10);
    expect(openMenu()).not.toBeNull();
    core.dispose();
    expect(openMenu()).toBeNull();
  });

  it('does not open, and closes an open menu, while a cancel on the order is in flight', async () => {
    const line = makeOrderLine({
      contextMenuItems: [{ id: 'chase', text: 'Chase this order' }],
      callbacks: { onContextMenuItemClick: vi.fn() },
    });
    const { callbacks, core, point } = await setup(line, () => new Promise<void>(() => {}));
    callbacks.onTradingLineContextMenu?.(point.x, point.y, 10, 10);
    expect(openMenu()).not.toBeNull();

    (core as unknown as { handleOrderCancel(id: string): void }).handleOrderCancel('order-1');
    core.setOrderLines([{ ...line }]);
    expect(openMenu()).toBeNull();
    expect(callbacks.onTradingLineContextMenu?.(point.x, point.y, 10, 10)).toBe(false);
    expect(openMenu()).toBeNull();
    core.dispose();
  });
});

describe('ChartCore position-line context menu', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    eventManagerInstances.length = 0;
    stubCanvasContext();
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0);
      return 0;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.stubGlobal('devicePixelRatio', 1);
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    clearChartStoreCache();
    document.body.innerHTML = '';
  });

  async function setup(line: PositionLineRenderData, onPositionClose?: () => Promise<void>) {
    const { ChartCore } = await import('./ChartCore');
    const onContextMenu = vi.fn(() => []);
    const core = new ChartCore({ container, width: 800, height: 600, onContextMenu, onPositionClose });
    core.setBars(makeBars(5));
    core.setPositionLines([line]);
    core.paint(DIRTY.FULL);
    const manager = (
      core as unknown as {
        priceLineManager: {
          getTradingLineIdAtPoint(x: number, y: number): string | null;
          cachedLineGroups: Map<string, Konva.Group>;
        };
      }
    ).priceLineManager;
    // Find a painted label/tag point, then the bare line at its projected price.
    let point: { x: number; y: number } | null = null;
    for (let y = 0; y < 600 && !point; y += 1) {
      for (let x = 0; x < 800 && !point; x += 4) {
        if (manager.getTradingLineIdAtPoint(x, y) === line.id) point = { x, y };
      }
    }
    const callbacks = eventManagerInstances.at(-1)!.callbacks;
    const bareLinePoint = { x: 600, y: manager.cachedLineGroups.get(line.id)!.getAttr('lineY') as number };
    return { callbacks, core, onContextMenu, point: point!, bareLinePoint };
  }

  const openMenu = () => document.querySelector<HTMLElement>('[role="menu"][aria-label="Position actions"]');

  it('opens the line menu on right-click and reports the chosen item with the page anchor', async () => {
    const onContextMenuItemClick = vi.fn();
    const { callbacks, core, point } = await setup(
      makePositionLine({
        contextMenuItems: [{ id: 'chase', text: 'Chase this order' }],
        callbacks: { onContextMenuItemClick },
      }),
    );
    expect(point).not.toBeNull();

    expect(callbacks.onTradingLineContextMenu?.(point.x, point.y, 312, 208)).toBe(true);
    const menu = openMenu();
    expect(menu).not.toBeNull();
    const item = menu!.querySelector<HTMLElement>('[role="menuitem"]')!;
    expect(item.textContent).toBe('Chase this order');
    expect(document.activeElement).toBe(item);

    item.click();
    expect(onContextMenuItemClick).toHaveBeenCalledWith({ itemId: 'chase', anchorX: 312, anchorY: 208 });
    expect(openMenu()).toBeNull();
    core.dispose();
  });

  it('leaves a line without menu items to the chart menu', async () => {
    const { callbacks, core, point } = await setup(makePositionLine());
    expect(callbacks.onTradingLineContextMenu?.(point.x, point.y, 312, 208)).toBe(false);
    expect(openMenu()).toBeNull();
    core.dispose();
  });

  it('declines a right-click on the bare position line so the chart menu can handle it (TEAL-318)', async () => {
    const onContextMenuItemClick = vi.fn();
    const { callbacks, core, bareLinePoint } = await setup(
      makePositionLine({
        contextMenuItems: [{ id: 'chase', text: 'Chase this order' }],
        callbacks: { onContextMenuItemClick },
      }),
    );
    expect(callbacks.onTradingLineContextMenu?.(bareLinePoint.x, bareLinePoint.y, 600, 200)).toBe(false);
    expect(openMenu()).toBeNull();
    expect(onContextMenuItemClick).not.toHaveBeenCalled();
    core.dispose();
  });

  it('leaves a point off every line to the chart menu', async () => {
    const { callbacks, core } = await setup(
      makePositionLine({
        contextMenuItems: [{ id: 'chase', text: 'Chase this order' }],
        callbacks: { onContextMenuItemClick: vi.fn() },
      }),
    );
    expect(callbacks.onTradingLineContextMenu?.(400, 2, 400, 2)).toBe(false);
    core.dispose();
  });

  it('closes the menu when its position leaves the chart, and on dispose', async () => {
    const line = makePositionLine({
      contextMenuItems: [{ id: 'chase', text: 'Chase this order' }],
      callbacks: { onContextMenuItemClick: vi.fn() },
    });
    const { callbacks, core, point } = await setup(line);

    callbacks.onTradingLineContextMenu?.(point.x, point.y, 10, 10);
    expect(openMenu()).not.toBeNull();
    core.setPositionLines([]);
    expect(openMenu()).toBeNull();

    core.setPositionLines([line]);
    callbacks.onTradingLineContextMenu?.(point.x, point.y, 10, 10);
    expect(openMenu()).not.toBeNull();
    core.dispose();
    expect(openMenu()).toBeNull();
  });

  it('does not open, and closes an open menu, while a close on the position is in flight', async () => {
    const line = makePositionLine({
      contextMenuItems: [{ id: 'chase', text: 'Chase this order' }],
      callbacks: { onContextMenuItemClick: vi.fn() },
    });
    const { callbacks, core, point } = await setup(line, () => new Promise<void>(() => {}));
    callbacks.onTradingLineContextMenu?.(point.x, point.y, 10, 10);
    expect(openMenu()).not.toBeNull();

    (core as unknown as { handlePositionClose(id: string): void }).handlePositionClose('position-1');
    core.setPositionLines([{ ...line }]);
    expect(openMenu()).toBeNull();
    expect(callbacks.onTradingLineContextMenu?.(point.x, point.y, 10, 10)).toBe(false);
    expect(openMenu()).toBeNull();
    core.dispose();
  });
});
