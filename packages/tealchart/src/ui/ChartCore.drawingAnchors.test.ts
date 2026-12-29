// @vitest-environment jsdom

import type { DrawingCoordinateSpace, UserDrawing, UserDrawingAnchor, UserDrawingState } from '../drawings';
import type { Bar, ChartMargins, UnifiedPaneLayout, Viewport } from '../types';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  anchorToScreenPoint,
  DEFAULT_USER_DRAWING_STYLE,
  resolveFibExtensionFromAnchors,
  resolveFibRetracementFromAnchors,
  resolveUserDrawingHandlePoints,
} from '../drawings';
import { DIRTY } from '../rendering/RenderScheduler';
import { clearChartStoreCache } from '../state/chartState';
import { TealchartRenderer } from '../TealchartRenderer';
import { TIME_AXIS_HEIGHT } from '../types';
import { scaleViewportPricesFromAxisDrag } from '../viewport/priceScaleTransform';

vi.mock('../interaction/EventManager', () => ({
  EventManager: class {
    setCrosshairPinned() {}
    hideCrosshair() {}
    getIsDragging() {
      return false;
    }
    getActiveCursor() {
      return null;
    }
    isViewportGestureActive() {
      return false;
    }
    dispose() {}
  },
}));

type Call = { op: string; args: number[] };

const calls: Call[] = [];
const texts: string[] = [];

function stubRecordingCanvas(): void {
  const record =
    (op: string) =>
    (...args: number[]) => {
      calls.push({ op, args });
    };
  const ctx = {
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
    moveTo: record('moveTo'),
    lineTo: record('lineTo'),
    stroke: record('stroke'),
    fill: () => {},
    fillRect: record('fillRect'),
    clearRect: () => {},
    strokeRect: () => {},
    fillText: (text: string) => void texts.push(text),
    measureText: (text: string) => ({ width: text.length * 7 }),
    setLineDash: () => {},
    arc: () => {},
    ellipse: () => {},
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
    rotate: () => {},
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  HTMLCanvasElement.prototype.getContext = (() => ctx) as any;
}

function makeBars(count: number): Bar[] {
  // A zig-zag so highs/lows spread across the whole price range.
  return Array.from({ length: count }, (_, i) => {
    const mid = 50_000 + Math.sin(i / 4) * 400 + i * 6;
    return { time: 1_000_000 + i * 60_000, open: mid - 20, high: mid + 60, low: mid - 70, close: mid + 25, volume: 1 };
  });
}

function makeDrawing<T extends UserDrawing>(
  drawing: Omit<T, 'visible' | 'locked' | 'createdAt' | 'updatedAt' | 'style'>,
) {
  return {
    visible: true,
    locked: false,
    createdAt: 0,
    updatedAt: 0,
    style: { ...DEFAULT_USER_DRAWING_STYLE, labelsVisible: false },
    ...drawing,
  } as T;
}

interface CandleWick {
  x: number;
  highY: number;
  lowY: number;
}

/** The painted candles: each is a wick (moveTo/lineTo at one x), its stroke, then its body's fillRect. */
function readPaintedWicks(): CandleWick[] {
  const wicks: CandleWick[] = [];
  for (let i = 0; i + 3 < calls.length; i += 1) {
    const [move, line, stroke, body] = calls.slice(i, i + 4);
    if (move.op !== 'moveTo' || line.op !== 'lineTo' || stroke.op !== 'stroke' || body.op !== 'fillRect') continue;
    if (move.args[0] !== line.args[0]) continue;
    const [bodyX, , bodyWidth] = body.args;
    if (Math.abs(bodyX + bodyWidth / 2 - move.args[0]) > 1e-9) continue;
    wicks.push({ x: move.args[0], highY: move.args[1], lowY: line.args[1] });
  }
  return wicks;
}

function hasPaintedSegment(start: { x: number; y: number }, end: { x: number; y: number }): boolean {
  return calls.some(
    (call, index) =>
      call.op === 'moveTo' &&
      Math.abs(call.args[0] - start.x) < 1e-6 &&
      Math.abs(call.args[1] - start.y) < 1e-6 &&
      calls[index + 1]?.op === 'lineTo' &&
      Math.abs(calls[index + 1].args[0] - end.x) < 1e-6 &&
      Math.abs(calls[index + 1].args[1] - end.y) < 1e-6,
  );
}

describe('ChartCore user drawings stay anchored to their candles (TEAL-413)', () => {
  const bars = makeBars(80);
  const high = (index: number): UserDrawingAnchor => ({ time: bars[index]!.time, price: bars[index]!.high });
  const low = (index: number): UserDrawingAnchor => ({ time: bars[index]!.time, price: bars[index]!.low });

  const fib = makeDrawing<Extract<UserDrawing, { kind: 'fibRetracement' }>>({
    id: 'fib',
    kind: 'fibRetracement',
    paneId: 'main',
    points: [low(12), high(30)],
  });
  const fibExtension = makeDrawing<Extract<UserDrawing, { kind: 'fibExtension' }>>({
    id: 'fib-extension',
    kind: 'fibExtension',
    paneId: 'main',
    points: [high(34), low(46)],
  });
  const trendLine = makeDrawing<Extract<UserDrawing, { kind: 'trendLine' }>>({
    id: 'trend',
    kind: 'trendLine',
    paneId: 'main',
    points: [high(20), low(52)],
    extend: 'none',
  });
  const rectangle = makeDrawing<Extract<UserDrawing, { kind: 'rectangle' }>>({
    id: 'rectangle',
    kind: 'rectangle',
    paneId: 'main',
    points: [high(38), low(44)],
  });
  const horizontalLine = makeDrawing<Extract<UserDrawing, { kind: 'horizontalLine' }>>({
    id: 'horizontal',
    kind: 'horizontalLine',
    paneId: 'main',
    price: bars[26]!.high,
  });
  const drawings: UserDrawing[] = [fib, fibExtension, trendLine, rectangle, horizontalLine];

  beforeEach(() => {
    calls.length = 0;
    stubRecordingCanvas();
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      cb(0);
      return 0;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.stubGlobal('devicePixelRatio', 1);
  });

  afterEach(() => {
    clearChartStoreCache();
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
  });

  async function createCore(margins: Partial<ChartMargins>) {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const { ChartCore } = await import('./ChartCore');
    const core = new ChartCore({
      container,
      width: 800,
      height: 600,
      margins,
      interval: '1',
      renderOptions: { showVolume: false },
    });
    core.setBars(bars);
    core.setUserDrawingState({
      version: 1,
      activeTool: 'select',
      selection: null,
      draft: null,
      textEdit: null,
      drawings,
    } satisfies UserDrawingState);
    return core;
  }

  type Core = Awaited<ReturnType<typeof createCore>>;

  function paint(core: Core): { wicks: CandleWick[]; space: DrawingCoordinateSpace } {
    calls.length = 0;
    core.paint(DIRTY.FULL);
    const space = core.getUserDrawingSpacesForCurrentViewport()?.get('main');
    if (!space) throw new Error('main pane has no drawing space');
    return { wicks: readPaintedWicks(), space };
  }

  function candlePriceToY(core: Core, price: number): number {
    const layout = (core as unknown as { getUnifiedLayout(): UnifiedPaneLayout }).getUnifiedLayout();
    return core.getRenderer().publicPriceToYWithLayout(price, core.getViewport()!, layout);
  }

  /**
   * The painted candle of the bar that opened at `time`. Off screen nothing is painted,
   * so it falls back to the projection candles are painted with.
   */
  function wickAt(core: Core, wicks: readonly CandleWick[], time: number): CandleWick {
    const x = core.getRenderer().publicTimeToX(time, core.getViewport()!);
    const painted = wicks.find((candidate) => Math.abs(candidate.x - x) < 1e-6);
    if (painted) return painted;
    const bar = bars.find((candidate) => candidate.time === time)!;
    return { x, highY: candlePriceToY(core, bar.high), lowY: candlePriceToY(core, bar.low) };
  }

  function expectAnchoredToCandles(core: Core, label: string) {
    const { wicks, space } = paint(core);
    expect(wicks.length, label).toBeGreaterThan(10);

    // Every two-point anchor lands on the high/low of its candle.
    for (const drawing of [fib, fibExtension, trendLine, rectangle]) {
      const handles = resolveUserDrawingHandlePoints(drawing, space);
      drawing.points.forEach((anchor, index) => {
        const wick = wickAt(core, wicks, anchor.time);
        const bar = bars.find((candidate) => candidate.time === anchor.time)!;
        const candleY = anchor.price === bar.high ? wick.highY : wick.lowY;
        const projected = anchorToScreenPoint(anchor, space);
        expect(projected.x, `${label}: ${drawing.id} anchor ${index} x`).toBeCloseTo(wick.x, 6);
        expect(projected.y, `${label}: ${drawing.id} anchor ${index} y`).toBeCloseTo(candleY, 6);
        expect(handles).toContainEqual(expect.objectContaining({ x: projected.x, y: projected.y }));
      });
    }

    // Fib levels are painted at the y the candles give each level's price.
    for (const [drawing, resolve] of [
      [fib, resolveFibRetracementFromAnchors],
      [fibExtension, resolveFibExtensionFromAnchors],
    ] as const) {
      const levels = resolve(drawing.points[0], drawing.points[1], space).levels;
      for (const level of levels) {
        expect(level.y, `${label}: ${drawing.id} ${level.label}`).toBeCloseTo(candlePriceToY(core, level.price), 6);
        expect(
          hasPaintedSegment(level.segment.start, level.segment.end),
          `${label}: ${drawing.id} ${level.label} painted`,
        ).toBe(true);
      }
    }

    // The trend line is painted from candle high to candle low.
    const trendStart = wickAt(core, wicks, trendLine.points[0].time);
    const trendEnd = wickAt(core, wicks, trendLine.points[1].time);
    expect(
      hasPaintedSegment({ x: trendStart.x, y: trendStart.highY }, { x: trendEnd.x, y: trendEnd.lowY }),
      `${label}: trend line painted on its candles`,
    ).toBe(true);

    // The horizontal line sits on the high it was drawn at.
    const horizontalWick = wickAt(core, wicks, bars[26]!.time);
    expect(
      calls.some(
        (call, index) =>
          call.op === 'moveTo' &&
          Math.abs(call.args[1] - horizontalWick.highY) < 1e-6 &&
          calls[index + 1]?.op === 'lineTo' &&
          Math.abs(calls[index + 1].args[1] - horizontalWick.highY) < 1e-6 &&
          calls[index + 1].args[0] - call.args[0] > 400,
      ),
      `${label}: horizontal line painted at its candle high`,
    ).toBe(true);
  }

  it("labels fib levels with the chart's own price decimals", async () => {
    const core = await createCore({ top: 10 });
    core.setViewport(TealchartRenderer.calculateViewport(bars));
    const fib = makeDrawing<Extract<UserDrawing, { kind: 'fibRetracement' }>>({
      id: 'fib',
      kind: 'fibRetracement',
      paneId: 'main',
      points: [
        { time: bars[20]!.time, price: 50_100.1234 },
        { time: bars[40]!.time, price: 50_000 },
      ],
    });
    core.setUserDrawingState({
      version: 1,
      activeTool: 'select',
      selection: null,
      draft: null,
      textEdit: null,
      drawings: [{ ...fib, style: { ...fib.style, labelsVisible: true } }],
    });
    const lastLevel = (pricePrecision?: number) => {
      core.setRenderOptions({ showVolume: false, pricePrecision });
      texts.length = 0;
      core.paint(DIRTY.FULL);
      return texts.find((text) => text.startsWith('1 '));
    };

    expect(lastLevel(0.0001)).toBe('1 50100.1234');
    expect(lastLevel(1)).toBe('1 50100');
    expect(lastLevel()).toBe('1 50100.12');
    core.dispose();
  });

  function zoomTime(viewport: Viewport, factor: number): Viewport {
    const centre = (viewport.startTime + viewport.endTime) / 2;
    const half = ((viewport.endTime - viewport.startTime) / 2) * factor;
    return { ...viewport, startTime: centre - half, endTime: centre + half };
  }

  function fitPrices(viewport: Viewport): Viewport {
    const visible = bars.filter((bar) => bar.time >= viewport.startTime && bar.time <= viewport.endTime);
    const min = Math.min(...visible.map((bar) => bar.low));
    const max = Math.max(...visible.map((bar) => bar.high));
    const padding = (max - min) * 0.1;
    return { ...viewport, priceMin: min - padding, priceMax: max + padding };
  }

  it("labels a position box with the chart's own price decimals", async () => {
    const core = await createCore({ top: 10 });
    core.setViewport(TealchartRenderer.calculateViewport(bars));
    const box = makeDrawing<Extract<UserDrawing, { kind: 'longPosition' }>>({
      id: 'long',
      kind: 'longPosition',
      paneId: 'main',
      points: [
        { time: bars[20]!.time, price: 50_000 },
        { time: bars[40]!.time, price: 50_100.1234 },
        { time: bars[40]!.time, price: 49_949.9766 },
      ],
    });
    core.setUserDrawingState({
      version: 1,
      activeTool: 'select',
      selection: null,
      draft: null,
      textEdit: null,
      drawings: [{ ...box, style: { ...box.style, labelsVisible: true } }],
    });
    const labels = (pricePrecision?: number) => {
      core.setRenderOptions({ showVolume: false, pricePrecision });
      texts.length = 0;
      core.paint(DIRTY.FULL);
      return [...new Set(texts.filter((text) => /^(Reward|Risk) /.test(text)))];
    };

    expect(labels(0.0001)).toEqual(['Reward +100.1234 (+0.20%)', 'Risk -50.0234 (-0.10%)']);
    expect(labels(1)).toEqual(['Reward +100 (+0.20%)', 'Risk -50 (-0.10%)']);
    expect(labels()).toEqual(['Reward +100.12 (+0.20%)', 'Risk -50.02 (-0.10%)']);
    core.dispose();
  });

  // 36 is the web top bar's height, which the widget passes as margins.top.
  it.each([
    ['without a top bar', { top: 10 }],
    ['under the web top bar', { top: 36 }],
  ] as const)('through zoom, pan, price-axis scaling, auto scale and resize %s', async (_name, margins) => {
    const core = await createCore(margins);
    const initial = TealchartRenderer.calculateViewport(bars);
    core.setViewport(initial);
    expectAnchoredToCandles(core, 'initial');

    core.setViewport(zoomTime(core.getViewport()!, 0.6));
    expectAnchoredToCandles(core, 'time zoom in');

    core.setViewport(zoomTime(core.getViewport()!, 1.8));
    expectAnchoredToCandles(core, 'time zoom out');

    const panMs = 7 * 60_000;
    const beforePan = core.getViewport()!;
    core.setViewport({ ...beforePan, startTime: beforePan.startTime - panMs, endTime: beforePan.endTime - panMs });
    expectAnchoredToCandles(core, 'pan');

    core.setViewport(
      scaleViewportPricesFromAxisDrag(core.getViewport()!, { deltaY: 120, anchorPrice: bars[30]!.high }),
    );
    expectAnchoredToCandles(core, 'price-axis drag compress');

    core.setViewport(scaleViewportPricesFromAxisDrag(core.getViewport()!, { deltaY: -260 }));
    expectAnchoredToCandles(core, 'price-axis drag stretch');

    core.setViewport(fitPrices(core.getViewport()!));
    expectAnchoredToCandles(core, 'auto scale');

    core.resize(1100, 720);
    expectAnchoredToCandles(core, 'resize larger');

    core.resize(640, 420);
    expectAnchoredToCandles(core, 'resize smaller');

    core.dispose();
  });

  it('keeps main and indicator pane drawings on their panes when an indicator pane is open', async () => {
    const core = await createCore({ top: 36 });
    const layout: UnifiedPaneLayout = {
      panes: [
        { id: 'main', type: 'main', heightRatio: 0.7, yMin: 0, yMax: 0, fixedRange: false },
        { id: 'pane_1', type: 'indicator', heightRatio: 0.3, yMin: 0, yMax: 100, fixedRange: true },
      ],
      timeAxisHeight: TIME_AXIS_HEIGHT,
    };
    core.setUnifiedPaneLayout(layout);
    core.setViewport(TealchartRenderer.calculateViewport(bars));
    expectAnchoredToCandles(core, 'with indicator pane');

    core.setViewport(scaleViewportPricesFromAxisDrag(core.getViewport()!, { deltaY: 90 }));
    expectAnchoredToCandles(core, 'with indicator pane, price-axis drag');

    const renderer = core.getRenderer();
    const indicatorPane = renderer.computePanesLayout(layout, 600).find((pane) => pane.id === 'pane_1')!;
    const indicatorSpace = core.getUserDrawingSpacesForCurrentViewport()!.get('pane_1')!;
    for (const value of [0, 30, 70, 100]) {
      expect(anchorToScreenPoint({ time: bars[20]!.time, price: value }, indicatorSpace).y).toBeCloseTo(
        renderer.valueToY(value, indicatorPane),
        6,
      );
    }

    core.dispose();
  });

  it('places a new anchor at the price of the candle pixel that was clicked', async () => {
    const core = await createCore({ top: 36 });
    core.setViewport(scaleViewportPricesFromAxisDrag(TealchartRenderer.calculateViewport(bars), { deltaY: 60 }));
    const { wicks } = paint(core);
    const resolveInput = (
      core as unknown as {
        resolveUserDrawingInputPoint(x: number, y: number): { paneId: string; anchor: UserDrawingAnchor } | null;
      }
    ).resolveUserDrawingInputPoint.bind(core);

    for (const index of [12, 30, 52]) {
      const wick = wickAt(core, wicks, bars[index]!.time);
      const atHigh = resolveInput(wick.x, wick.highY);
      const atLow = resolveInput(wick.x, wick.lowY);
      expect(atHigh?.paneId).toBe('main');
      expect(atHigh!.anchor.time).toBeCloseTo(bars[index]!.time, 3);
      expect(atHigh!.anchor.price).toBeCloseTo(bars[index]!.high, 6);
      expect(atLow!.anchor.price).toBeCloseTo(bars[index]!.low, 6);
    }

    core.dispose();
  });
});
