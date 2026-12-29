// @vitest-environment jsdom
import type { Canvas } from '@napi-rs/canvas';
import type Konva from 'konva';
import type { SharedValue } from 'react-native-reanimated';
import type { DrawingCoordinateSpace, UserDrawing, UserDrawingState } from '../drawings';
import type { NativeVisibleBar } from '../mobile/render/nativeVisibleBars';
import type { NativeBracketDragInteractionState } from '../mobile/interaction/nativeOemsDragState';
import type { NativeTradeLineActionZone, NativeTradeLineRow } from '../mobile/utils/tradeLineLayout';
import type { PlotTap } from './plotInputLayers';

import { createCanvas } from '@napi-rs/canvas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_USER_DRAWING_STYLE, userDrawingsClaimTapAtPoint } from '../drawings';
import { createNativeCanvasTapCallbacks } from '../mobile/interaction/nativeCanvasTapCallbacks';
import { createNativeCanvasTapGesture } from '../mobile/interaction/nativeTapGestures';
import { createNativeChartFrameFromPanes } from '../mobile/render/nativeChartFrame';
import { DIRTY } from '../rendering/RenderScheduler';
import { clearChartStoreCache } from '../state/chartState';
import { getTealchartApiLineRenderSnapshot, TealchartApi } from '../TealchartApi';
import { ChartCore } from '../ui/ChartCore';
import { createBarSlotGrid } from './crosshairSnap';
import * as plotInputLayers from './plotInputLayers';

// PLOT_INPUT_LAYERS.md: one fixture table, run through the web entry point (ChartCore with its real
// EventManager and Konva stage) and the native one (the real tap gesture and its JS callbacks).
// Both must reach the same target through the one shared resolver, with the same side effects. A
// layer or rule added to one path alone fails here.

vi.mock('react-native-worklets', () => ({
  runOnJS: (callback: (...args: unknown[]) => unknown) => callback,
}));
vi.mock('./plotInputLayers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./plotInputLayers')>();
  return { ...actual, resolvePlotTap: vi.fn(actual.resolvePlotTap) };
});

type Region =
  | 'label'
  | 'controlReach'
  | 'textLabelTail'
  | 'lineBodyOverCandle'
  | 'lineBodyOverCanvas'
  | 'candle'
  | 'labelOverCandle'
  | 'drawingBody'
  | 'drawingHandle'
  | 'canvas';

interface Fixture {
  name: string;
  region: Region;
  tradeLinesInFront: boolean;
  /** Where the order line sits: clear of the candles, or across them. */
  line: 'clear' | 'acrossCandles';
  tool?: 'trendLine';
  drawingSelected?: boolean;
  /** The drawing on the chart: a trend line, or a text label whose measured text runs far right. */
  drawing?: 'trend' | 'text';
  expected: Effects;
  /** Web only: the cursor a hover there shows, from the same hits the click resolves with. */
  hoverCursor: 'pointer' | 'crosshair';
  nativeCanvasClicks: number;
}

interface Effects {
  target: PlotTap['target'];
  tradeLinesInFront: boolean;
  /** The order's cancel acted. */
  labelActed: boolean;
  /** The canvas heard the tap: the crosshair toggled. */
  canvas: boolean;
  drawingSelected: boolean;
  drawingPlaced: boolean;
}

const effects = (overrides: Partial<Effects> & Pick<Effects, 'target' | 'tradeLinesInFront'>): Effects => ({
  labelActed: false,
  canvas: false,
  drawingSelected: false,
  drawingPlaced: false,
  ...overrides,
});

const FIXTURES: Fixture[] = [
  {
    name: 'a label in front acts',
    region: 'label',
    tradeLinesInFront: true,
    line: 'clear',
    expected: effects({ target: 'label', tradeLinesInFront: true, labelActed: true }),
    hoverCursor: 'pointer',
    nativeCanvasClicks: 0,
  },
  {
    name: "a press in a control's touch reach acts, beyond its painted box",
    region: 'controlReach',
    tradeLinesInFront: true,
    line: 'clear',
    expected: effects({ target: 'label', tradeLinesInFront: true, labelActed: true }),
    hoverCursor: 'pointer',
    nativeCanvasClicks: 0,
  },
  {
    name: 'a label behind the candles is raised, without acting',
    region: 'label',
    tradeLinesInFront: false,
    line: 'clear',
    expected: effects({ target: 'label', tradeLinesInFront: true }),
    hoverCursor: 'pointer',
    nativeCanvasClicks: 0,
  },
  {
    name: 'a line body over a candle passes the tap to the candle',
    region: 'lineBodyOverCandle',
    tradeLinesInFront: true,
    line: 'acrossCandles',
    expected: effects({ target: 'candle', tradeLinesInFront: false }),
    hoverCursor: 'pointer',
    nativeCanvasClicks: 0,
  },
  {
    name: 'a line body over empty canvas passes the tap to the canvas',
    region: 'lineBodyOverCanvas',
    tradeLinesInFront: true,
    line: 'clear',
    expected: effects({ target: 'canvas', tradeLinesInFront: true, canvas: true }),
    hoverCursor: 'crosshair',
    nativeCanvasClicks: 1,
  },
  {
    name: 'a candle alone raises the candles and consumes the tap',
    region: 'candle',
    tradeLinesInFront: true,
    line: 'clear',
    expected: effects({ target: 'candle', tradeLinesInFront: false }),
    hoverCursor: 'pointer',
    nativeCanvasClicks: 0,
  },
  {
    name: 'an overlap with the label on top: the label acts, order kept',
    region: 'labelOverCandle',
    tradeLinesInFront: true,
    line: 'acrossCandles',
    expected: effects({ target: 'label', tradeLinesInFront: true, labelActed: true }),
    hoverCursor: 'pointer',
    nativeCanvasClicks: 0,
  },
  {
    name: 'an overlap with the candles on top: the candles keep it, order kept',
    region: 'labelOverCandle',
    tradeLinesInFront: false,
    line: 'acrossCandles',
    expected: effects({ target: 'candle', tradeLinesInFront: false }),
    hoverCursor: 'pointer',
    nativeCanvasClicks: 0,
  },
  {
    name: 'a drawing body selects the drawing',
    region: 'drawingBody',
    tradeLinesInFront: true,
    line: 'clear',
    expected: effects({ target: 'drawing', tradeLinesInFront: true, drawingSelected: true }),
    hoverCursor: 'pointer',
    nativeCanvasClicks: 0,
  },
  {
    name: "a selected drawing's handle stays with the drawing",
    region: 'drawingHandle',
    tradeLinesInFront: true,
    line: 'clear',
    drawingSelected: true,
    expected: effects({ target: 'drawing', tradeLinesInFront: true, drawingSelected: true }),
    hoverCursor: 'pointer',
    nativeCanvasClicks: 0,
  },
  {
    name: "a text label's measured text takes the tap, past a 6 px-per-character guess",
    region: 'textLabelTail',
    tradeLinesInFront: true,
    line: 'clear',
    drawing: 'text',
    expected: effects({ target: 'drawing', tradeLinesInFront: true, drawingSelected: true }),
    hoverCursor: 'pointer',
    nativeCanvasClicks: 0,
  },
  {
    name: 'an empty-canvas tap with a drawing selected only dismisses it',
    region: 'canvas',
    tradeLinesInFront: true,
    line: 'clear',
    drawingSelected: true,
    expected: effects({ target: 'drawing', tradeLinesInFront: true, drawingSelected: true }),
    hoverCursor: 'crosshair',
    nativeCanvasClicks: 0,
  },
  {
    name: 'an armed drawing tool takes a tap on a label',
    region: 'label',
    tradeLinesInFront: true,
    line: 'clear',
    tool: 'trendLine',
    expected: effects({ target: 'drawingTool', tradeLinesInFront: true, drawingPlaced: true }),
    hoverCursor: 'crosshair',
    nativeCanvasClicks: 0,
  },
  {
    name: 'empty canvas toggles the crosshair',
    region: 'canvas',
    tradeLinesInFront: true,
    line: 'clear',
    expected: effects({ target: 'canvas', tradeLinesInFront: true, canvas: true }),
    hoverCursor: 'crosshair',
    nativeCanvasClicks: 1,
  },
];

const resolvePlotTap = vi.mocked(plotInputLayers.resolvePlotTap);

function trendLine(start: { time: number; price: number }, end: { time: number; price: number }): UserDrawing {
  return {
    id: 'trend',
    kind: 'trendLine',
    paneId: 'main',
    points: [start, end],
    extend: 'none',
    visible: true,
    locked: false,
    createdAt: 0,
    updatedAt: 0,
    style: { ...DEFAULT_USER_DRAWING_STYLE, labelsVisible: false },
  } as UserDrawing;
}

function textLabel(point: { time: number; price: number }): UserDrawing {
  return {
    id: 'text',
    kind: 'textLabel',
    paneId: 'main',
    point,
    text: 'Support level',
    textAlign: 'left',
    visible: true,
    locked: false,
    createdAt: 0,
    updatedAt: 0,
    style: { ...DEFAULT_USER_DRAWING_STYLE },
  } as UserDrawing;
}

/** Both platforms measure text the same way here: 120 px a line, far past the 6 px-per-character guess. */
const DRAWING_HIT_TEST = {
  handleTolerance: 12,
  labelHeight: 20,
  tolerance: 10,
  measureTextLabelLine: () => 120,
};

function drawingState(fixture: Fixture, drawing: UserDrawing): UserDrawingState {
  return {
    version: 1,
    activeTool: fixture.tool ?? 'select',
    selection: fixture.drawingSelected ? { drawingId: drawing.id } : null,
    draft: null,
    textEdit: null,
    drawings: [drawing],
  } as UserDrawingState;
}

// ----- Web ---------------------------------------------------------------------------------------

const HOUR = 3_600_000;
const WEB_VIEWPORT = { startTime: 0, endTime: 30 * HOUR, priceMin: 0, priceMax: 100 };
let backing: WeakMap<HTMLCanvasElement, Canvas>;
let core: ChartCore | null = null;
let api: TealchartApi | null = null;

async function mountWeb(fixture: Fixture) {
  const container = document.createElement('div');
  document.body.append(container);
  const cancel = vi.fn();
  const onUserDrawingSelection = vi.fn();
  const onUserDrawingInput = vi.fn(() => true);
  core = new ChartCore({
    container,
    width: 390,
    height: 480,
    margins: { left: 8, top: 0, right: 76, bottom: 32 },
    renderOptions: { showVolume: false },
    isAutoScale: () => false,
    onOrderCancel: cancel,
    onUserDrawingSelection,
    onUserDrawingInput,
    userDrawingHitTest: DRAWING_HIT_TEST,
  });
  // Every candle spans 20-80: a line at 90 clears them, one at 50 crosses them.
  core.setBars(Array.from({ length: 30 }, (_, i) => ({ time: i * HOUR, open: 40, high: 80, low: 20, close: 60, volume: 1 })));
  core.setViewport(WEB_VIEWPORT);
  api = new TealchartApi('BTCUSD', '60');
  const line = await api.createOrderLine();
  line
    .setCancellable(true)
    .onCancel(cancel)
    .onMove(vi.fn())
    .setPrice(fixture.line === 'clear' ? 90 : 50)
    .setText('Long')
    .setQuantity('370')
    .setLineLength(50);
  core.setOrderLines(getTealchartApiLineRenderSnapshot(api).orderLines);
  const probe = core as unknown as {
    stage: Konva.Stage;
    tradeLinesInFront: boolean;
    eventManager: { touchCrosshairLocked: boolean };
    priceLineManager: { cachedLineGroups: Map<string, Konva.Group> };
    renderer: { publicTimeToX(time: number, viewport: typeof WEB_VIEWPORT): number };
    options: { priceToY?: unknown };
  };
  const x = (time: number) => probe.renderer.publicTimeToX(time, WEB_VIEWPORT);
  const y = (price: number) => ((100 - price) / 100) * 448;
  // A trend line at price 97 across bars 1-3, or a text label anchored at bar 1: left of the order
  // label and above every candle.
  const drawing =
    fixture.drawing === 'text'
      ? textLabel({ time: 1 * HOUR, price: 97 })
      : trendLine({ time: 1 * HOUR, price: 97 }, { time: 3 * HOUR, price: 97 });
  core.setUserDrawingState(drawingState(fixture, drawing));
  probe.tradeLinesInFront = fixture.tradeLinesInFront;
  core.paint(DIRTY.FULL);
  probe.stage.getLayers().forEach((layer) => layer.draw());

  const group = [...probe.priceLineManager.cachedLineGroups.values()][0];
  const refs = group.getAttr('contentRefs') as { buttonRects: Konva.Rect[] };
  const cancelRect = refs.buttonRects[0].getClientRect({ skipStroke: true });
  const lineY = group.getAttr('lineY') as number;
  const candleUnderCancel = Array.from({ length: 30 }, (_, i) => i).find(
    (i) => x(i * HOUR) > cancelRect.x + 1 && x(i * HOUR) < cancelRect.x + cancelRect.width - 1,
  )!;
  const points: Record<Region, { x: number; y: number }> = {
    label: { x: cancelRect.x + cancelRect.width / 2, y: cancelRect.y + cancelRect.height / 2 },
    // 8 px above the painted ✕, inside its 44 px touch reach.
    controlReach: { x: cancelRect.x + cancelRect.width / 2, y: cancelRect.y - 8 },
    // The label box is centred on its anchor: 55 px out is inside the measured box (about 66 px each
    // side) and outside the 6 px-per-character guess (about 45).
    textLabelTail: { x: x(1 * HOUR) + 55, y: y(97) },
    labelOverCandle: { x: x(candleUnderCancel * HOUR), y: cancelRect.y + cancelRect.height / 2 },
    lineBodyOverCandle: { x: x(2 * HOUR), y: lineY },
    // The dashes left of the label, clear of the drawing and the candles.
    lineBodyOverCanvas: { x: 30, y: lineY },
    candle: { x: x(20 * HOUR), y: y(50) },
    drawingBody: { x: x(2 * HOUR), y: y(97) },
    drawingHandle: { x: x(1 * HOUR), y: y(97) },
    canvas: { x: x(20 * HOUR), y: y(10) },
  };
  const point = points[fixture.region];
  const target = container.querySelector('.konvajs-content')!;
  return { container, probe, point, target, cancel, onUserDrawingSelection, onUserDrawingInput };
}

async function runWeb(fixture: Fixture, pointer: 'touch' | 'mouse'): Promise<Effects> {
  const { probe, point, target, cancel, onUserDrawingSelection, onUserDrawingInput } = await mountWeb(fixture);
  const touch = (type: string) => {
    const at = { identifier: 1, clientX: point.x, clientY: point.y };
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperties(event, {
      touches: { value: type === 'touchend' ? [] : [at] },
      changedTouches: { value: [at] },
    });
    target.dispatchEvent(event);
    vi.advanceTimersByTime(20);
  };
  const mouse = (type: string) => {
    target.dispatchEvent(
      new MouseEvent(type, { bubbles: true, cancelable: true, clientX: point.x, clientY: point.y, button: 0 }),
    );
    vi.advanceTimersByTime(20);
  };
  resolvePlotTap.mockClear();
  if (pointer === 'touch') {
    touch('touchstart');
    touch('touchend');
  } else {
    mouse('mousedown');
    mouse('mouseup');
    mouse('click');
  }
  expect(cancel.mock.calls.length).toBeLessThanOrEqual(1);
  return observe(resolvePlotTap, {
    tradeLinesInFront: probe.tradeLinesInFront,
    labelActed: cancel.mock.calls.length === 1,
    canvas: probe.eventManager.touchCrosshairLocked,
    drawingSelected: onUserDrawingSelection.mock.calls.length > 0,
    drawingPlaced: onUserDrawingInput.mock.calls.length > 0,
  });
}

// ----- Native ------------------------------------------------------------------------------------

const frame = createNativeChartFrameFromPanes({
  dimensions: { width: 220, height: 400, margins: { top: 0, right: 50, bottom: 40, left: 20 } },
  panes: [{ id: 'main', type: 'main', top: 36, height: 104, yMin: 62_000, yMax: 64_000 }],
});
const NATIVE_VIEWPORT = { startTime: 1_000, endTime: 2_000, priceMin: 62_000, priceMax: 64_000 };
const shared = <T,>(value: T) => ({ value }) as SharedValue<T>;
const priceAt = (y: number) =>
  NATIVE_VIEWPORT.priceMax -
  ((y - frame.mainPane.top) / frame.mainPane.height) * (NATIVE_VIEWPORT.priceMax - NATIVE_VIEWPORT.priceMin);
const timeAt = (x: number) =>
  NATIVE_VIEWPORT.startTime +
  ((x - frame.contentLeft) / frame.contentWidth) * (NATIVE_VIEWPORT.endTime - NATIVE_VIEWPORT.startTime);
const nativeSpace: DrawingCoordinateSpace = {
  viewport: NATIVE_VIEWPORT,
  pane: {
    id: 'main',
    top: frame.mainPane.top,
    height: frame.mainPane.height,
    bottom: frame.mainPane.top + frame.mainPane.height,
    yMin: NATIVE_VIEWPORT.priceMin,
    yMax: NATIVE_VIEWPORT.priceMax,
  },
  chartLeft: frame.contentLeft,
  chartRight: frame.contentLeft + frame.contentWidth,
};

/** A 10 pt wide candle centred on `x`, its wick from `topY` to `bottomY`. */
function candle(x: number, topY: number, bottomY: number): NativeVisibleBar {
  return {
    time: timeAt(x),
    open: priceAt(topY + 4),
    high: priceAt(topY),
    low: priceAt(bottomY),
    close: priceAt(bottomY - 4),
    volume: 1,
    interval: 100,
    sourceIndex: 0,
    x,
  };
}

function bracketDragState(): NativeBracketDragInteractionState {
  const values = {
    active: false,
    activeObjectId: '',
    activeObjectType: '',
    activeBracketType: '',
    activePrice: 0,
    activeEntryPrice: 0,
    activeDragStartX: 0,
    activeDragCurrentX: 0,
    activeDragStartY: 0,
    activeDragCurrentY: 0,
    activePositionNotional: 0,
    activePositionIsLong: true,
    activePartialPercent: 100,
    activePartialEnabled: false,
    activeScaleStep: 55,
    activeColor: '',
    activeLineColor: '',
    startPrice: 0,
    pricePerPixel: 0,
    touchSequence: 0,
    touchStartedAt: 0,
  };
  return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, shared(value)])) as never;
}

function runNative(fixture: Fixture): Effects {
  // The order label (x 120-160) with its cancel button, and its dashes either side, at LABEL_Y:
  // clear of the candles, or across the candle at x 60 and the one under the label.
  const labelY = fixture.line === 'clear' ? 128 : 88;
  const price = priceAt(labelY);
  const rows: NativeTradeLineRow[] = [
    {
      objectType: 'order',
      objectId: 'o1',
      price,
      x1: 120,
      x2: 160,
      leftLineStartX: 20,
      leftLineEndX: 118,
      rightLineStartX: 162,
      rightLineEndX: 168,
    },
  ];
  const cancelZone: NativeTradeLineActionZone = {
    objectType: 'order',
    objectId: 'o1',
    actionType: 'cancel',
    price,
    entryPrice: price,
    partialEnabled: false,
    positionNotional: 0,
    positionIsLong: true,
    color: '#00f',
    lineColor: '#00f',
    x1: 135,
    x2: 160,
  };
  const bars = [candle(60, 46, 100), candle(140, 70, 106)];
  // A trend line at y 44 across x 30-50, or a text label anchored at x 30: above the order label and
  // clear of every candle.
  const drawing =
    fixture.drawing === 'text'
      ? textLabel({ time: timeAt(30), price: priceAt(44) })
      : trendLine({ time: timeAt(30), price: priceAt(44) }, { time: timeAt(50), price: priceAt(44) });
  const state = drawingState(fixture, drawing);
  const spaces = new Map([['main', nativeSpace]]);
  const onTradeLayerTap = vi.fn();
  const commitTradeLineAction = vi.fn();
  const onCanvasClick = vi.fn();
  const onDrawingSelectionTap = vi.fn();
  const onDrawingPlacementTap = vi.fn();
  const crosshair = { visible: shared(false), x: shared(0), y: shared(0), dragOriginX: shared(0), dragOriginY: shared(0) };
  const input = {
    barSlotGrid: createBarSlotGrid('1'),
    candleHitBars: shared({ bars, liveMarket: '' }),
    chartInteractionEnabled: !fixture.tool,
    commitTradeLineAction,
    controlZones: [],
    crosshair,
    drawingCrosshairFallbackSuppressedUntilMs: shared(0),
    drawingPlacementEnabled: !!fixture.tool,
    drawingSelectionEnabled: !fixture.tool,
    drawingsClaimTapAt: (x: number, y: number) =>
      userDrawingsClaimTapAtPoint(state, { x, y }, spaces, { hitTest: DRAWING_HIT_TEST }),
    frame,
    hasContextMenu: false,
    onCanvasClick,
    onResetViewReveal: vi.fn(),
    onContextMenuTap: () => {},
    onClearTradeLineSelection: () => {},
    onDrawingPlacementTap,
    onDrawingSelectionTap,
    onSelectTradeLine: () => {},
    onTradeLayerTap,
    orderDragZones: shared([]),
    pricePrecision: 2,
    resetViewVisible: shared(false),
    sharedViewport: {
      startTime: shared(NATIVE_VIEWPORT.startTime),
      endTime: shared(NATIVE_VIEWPORT.endTime),
      priceMin: shared(NATIVE_VIEWPORT.priceMin),
      priceMax: shared(NATIVE_VIEWPORT.priceMax),
    },
    tradeLabelHeight: 18,
    tradeLineActionZones: shared([cancelZone]),
    tradeLineRows: shared(rows),
    tradeLineTapTarget: shared(''),
    tradeLineTapBand: shared(''),
    tradeLineTapBandStartSequence: shared(-1),
    canvasPressSequence: shared(0),
    tradeLinesInFront: fixture.tradeLinesInFront,
    bracketDragState: bracketDragState(),
  } as unknown as Parameters<typeof createNativeCanvasTapCallbacks>[0];
  const gesture = createNativeCanvasTapGesture({
    ...input,
    callbacks: createNativeCanvasTapCallbacks(input),
  } as never) as any;
  const points: Record<Region, { x: number; y: number }> = {
    label: { x: 148, y: labelY },
    // Inside the ✕'s slop, above the painted label box.
    controlReach: { x: 148, y: labelY - 13 },
    textLabelTail: { x: 85, y: 44 },
    labelOverCandle: { x: 140, y: labelY },
    lineBodyOverCandle: { x: 60, y: labelY },
    lineBodyOverCanvas: { x: 90, y: labelY },
    candle: { x: 60, y: 63 },
    drawingBody: { x: 40, y: 44 },
    drawingHandle: { x: 30, y: 44 },
    canvas: { x: 100, y: 130 },
  };
  const point = points[fixture.region];
  resolvePlotTap.mockClear();
  gesture.handlers.onTouchesDown({ allTouches: [point] });
  gesture.handlers.onEnd(point, true);
  const raised = onTradeLayerTap.mock.calls.at(-1)?.[0] as boolean | undefined;
  // Click delivery and crosshair visibility have independent fixture expectations.
  expect(onCanvasClick).toHaveBeenCalledTimes(fixture.nativeCanvasClicks);
  expect(crosshair.visible.value).toBe(fixture.expected.canvas);
  expect(commitTradeLineAction.mock.calls.length).toBeLessThanOrEqual(1);
  return observe(resolvePlotTap, {
    tradeLinesInFront: raised ?? fixture.tradeLinesInFront,
    labelActed: commitTradeLineAction.mock.calls.length === 1,
    canvas: crosshair.visible.value,
    drawingSelected: onDrawingSelectionTap.mock.calls.length > 0,
    drawingPlaced: onDrawingPlacementTap.mock.calls.length > 0,
  });
}

/** Each tap is resolved once, by the shared resolver; its target is what the platform dispatched. */
function observe(resolver: typeof resolvePlotTap, rest: Omit<Effects, 'target'>): Effects {
  expect(resolver).toHaveBeenCalledTimes(1);
  return { target: resolver.mock.results[0].value.target, ...rest };
}

beforeEach(() => {
  vi.useFakeTimers();
  backing = new WeakMap();
  for (const dimension of ['width', 'height'] as const) {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, dimension)!;
    vi.spyOn(HTMLCanvasElement.prototype, dimension, 'set').mockImplementation(function (this: HTMLCanvasElement, value: number) {
      descriptor.set!.call(this, value);
      const raster = backing.get(this);
      if (raster) raster[dimension] = this[dimension];
    });
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    if (!backing.has(this)) backing.set(this, createCanvas(this.width || 1, this.height || 1));
    return backing.get(this)!.getContext('2d') as unknown as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement['getContext']);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => window.setTimeout(() => cb(0), 16));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => window.clearTimeout(id));
  vi.stubGlobal('devicePixelRatio', 1);
});

afterEach(() => {
  core?.dispose();
  api?.dispose();
  core = null;
  api = null;
  clearChartStoreCache();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('plot input layers: web and native parity', () => {
  it.each(FIXTURES.map((fixture) => [fixture.name, fixture] as const))('%s', async (_name, fixture) => {
    const web = await runWeb(fixture, 'touch');
    const native = runNative(fixture);
    expect({ web, native }).toEqual({ web: fixture.expected, native: fixture.expected });
  });

  // A mouse click takes the same target and side effects; only the touch crosshair lock is touch's.
  it.each(FIXTURES.map((fixture) => [fixture.name, fixture] as const))('%s, by mouse on web', async (_name, fixture) => {
    const { canvas: _canvas, ...web } = await runWeb(fixture, 'mouse');
    const { canvas: _expectedCanvas, ...expected } = fixture.expected;
    expect(web).toEqual(expected);
  });

  // TEAL-752: the pointer marks a press that reaches a label, a drawing or a TP/SL band; the
  // crosshair stays wherever the click reaches the canvas or an armed tool. TEAL-1393 moved the
  // three candle rows from crosshair to pointer: a candle is clickable, as every fixture has a line.
  it.each(FIXTURES.map((fixture) => [fixture.name, fixture] as const))('%s: hover cursor on web', async (_name, fixture) => {
    const { container, probe, point, target } = await mountWeb(fixture);
    const chartContainer = container.firstElementChild as HTMLElement;
    // A cursor neither outcome writes: a crosshair result must come from this hover.
    chartContainer.style.cursor = 'wait';
    probe.stage.container().style.cursor = 'wait';
    target.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: point.x, clientY: point.y }));
    vi.advanceTimersByTime(20);
    expect(chartContainer.style.cursor).toBe(fixture.hoverCursor);
    expect(probe.stage.container().style.cursor).toBe(fixture.hoverCursor);
  });
});
