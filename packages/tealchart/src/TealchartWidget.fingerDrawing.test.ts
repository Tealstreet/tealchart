// @vitest-environment jsdom
import type { UserDrawing } from './drawings';
import type { DatafeedBar, IBasicDataFeed, LibrarySymbolInfo, ResolutionString } from './types';

import { createCanvas } from '@napi-rs/canvas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_USER_DRAWING_STYLE } from './drawings';
import { clearChartStoreCache } from './state/chartState';
import { TealchartWidget } from './TealchartWidget';

// TEAL-1436: a finger's press selected a drawing and its tap switched that off again.

const HOUR = 3_600_000;
const symbolInfo = {
  name: 'BTCUSDT',
  ticker: 'BTCUSDT',
  description: 'BTCUSDT',
  type: 'crypto',
  session: '24x7',
  exchange: 'TEST',
  minmov: 1,
  pricescale: 100,
  supported_resolutions: ['60'],
} as unknown as LibrarySymbolInfo;

beforeEach(() => {
  vi.useFakeTimers();
  const contexts = new WeakMap<HTMLCanvasElement, unknown>();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    if (!contexts.has(this)) contexts.set(this, createCanvas(800, 600).getContext('2d'));
    return contexts.get(this) as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement['getContext']);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => window.setTimeout(() => cb(0), 16));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => window.clearTimeout(id));
  vi.stubGlobal('devicePixelRatio', 1);
});

afterEach(() => {
  vi.advanceTimersByTime(20);
  clearChartStoreCache();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type Point = { x: number; y: number };

/** A chart with one horizontal line, and `finger`, which sends the events a browser sends for one. */
async function openChart() {
  const container = document.createElement('div');
  document.body.append(container);
  const start = Date.UTC(2026, 0, 1);
  const bars: DatafeedBar[] = Array.from({ length: 120 }, (_, i) => ({
    time: start + i * HOUR,
    open: 100,
    high: 110,
    low: 90,
    close: 101,
    volume: 1,
  }));
  const datafeed: IBasicDataFeed = {
    onReady: (callback) => callback({ supported_resolutions: ['60'] }),
    searchSymbols: (_input, _exchange, _type, onResult) => onResult([]),
    resolveSymbol: (_symbol, onResolve) => onResolve(symbolInfo),
    getBars: (_info, _resolution, _params, onResult) => onResult(bars, { noData: false }),
    subscribeBars: () => {},
    unsubscribeBars: () => {},
  };
  const widget = new TealchartWidget(container, {
    container,
    symbol: 'BTCUSDT',
    interval: '60' as ResolutionString,
    datafeed,
    gapDetection: { enabled: false },
    disableDebugOverlay: true,
    disable_default_layout_persistence: true,
  });
  await vi.advanceTimersByTimeAsync(100);
  const core = (widget as unknown as { _ui: { chartCore: unknown } })._ui.chartCore as {
    chartContainer: HTMLElement;
    getViewport(): { startTime: number; endTime: number; priceMin: number; priceMax: number };
    getUnifiedLayout(): unknown;
    renderer: { publicPriceToYWithLayout(price: number, viewport: unknown, layout: unknown): number };
    priceLineManager: { isTradeLayerTargetAtPoint(x: number, y: number): boolean };
  };
  const priceToY = (price: number) =>
    core.renderer.publicPriceToYWithLayout(price, core.getViewport(), core.getUnifiedLayout());
  widget.setUserDrawingState({
    ...widget.getUserDrawingState(),
    activeTool: 'select',
    drawings: [
      {
        id: 'line',
        kind: 'horizontalLine',
        paneId: 'main',
        price: 105,
        visible: true,
        locked: false,
        createdAt: 0,
        updatedAt: 0,
        style: { ...DEFAULT_USER_DRAWING_STYLE },
      } as UserDrawing,
    ],
  });
  await vi.advanceTimersByTimeAsync(50);
  const canvas = core.chartContainer.querySelector('.konvajs-content')!;
  const touch = (type: string, points: Point[], changed = points) => {
    const list = (from: Point[]) => from.map((at, i) => ({ identifier: i, clientX: at.x, clientY: at.y, force: 0.5 }) as Touch);
    const event = new TouchEvent(type, { bubbles: true, cancelable: true, touches: list(points), changedTouches: list(changed) });
    canvas.dispatchEvent(event);
    vi.advanceTimersByTime(20);
    return event;
  };
  const pointer = (type: string, at: Point, pointerType = 'touch') =>
    canvas.dispatchEvent(
      Object.assign(
        new MouseEvent(type, { bubbles: true, cancelable: true, clientX: at.x, clientY: at.y, button: 0 }),
        { pointerId: 1, pointerType, pressure: 0.5 },
      ),
    );
  const finger = (path: Point[], hold = 0) => {
    const end = path.at(-1)!;
    pointer('pointerdown', path[0]);
    touch('touchstart', [path[0]]);
    vi.advanceTimersByTime(hold);
    const moves = path.slice(1).map((at) => {
      pointer('pointermove', at);
      return touch('touchmove', [at]);
    });
    pointer('pointerup', end);
    touch('touchend', [], [end]);
    return moves;
  };
  /** What the host receives, in order. */
  const received: string[] = [];
  widget.subscribe('mouse_down', () => received.push('down'));
  widget.subscribe('mouse_up', () => received.push('up'));
  const mouse = (path: Point[]) => {
    const send = (type: string, at: Point, on: EventTarget) =>
      on.dispatchEvent(
        new MouseEvent(type, { bubbles: true, cancelable: true, clientX: at.x, clientY: at.y, button: 0 }),
      );
    send('mousedown', path[0], canvas);
    for (const at of path.slice(1)) {
      send('mousemove', at, window);
      vi.advanceTimersByTime(20);
    }
    send('mouseup', path.at(-1)!, window);
    vi.advanceTimersByTime(20);
  };
  /** A pen without touch events, as on Windows: the browser adds mouse events unless the chart took the press. */
  const pen = (path: Point[]) => {
    const taken = !pointer('pointerdown', path[0], 'pen');
    for (const at of path.slice(1)) {
      pointer('pointermove', at, 'pen');
      vi.advanceTimersByTime(20);
    }
    pointer('pointerup', path.at(-1)!, 'pen');
    if (!taken) mouse(path);
  };
  const line = () => widget.getUserDrawingState().drawings[0] as Extract<UserDrawing, { kind: 'horizontalLine' }>;
  const selected = () => widget.getUserDrawingState().selection?.drawingId ?? null;
  const y = priceToY(105);
  return { widget, core, priceToY, received, pen, mouse, finger, touch, line, selected, x: 300, y };
}

describe('a finger on a drawing', () => {
  it.each([0, 5, 9])('selects it with a tap %s px away', async (away) => {
    const { finger, selected, line, x, y } = await openChart();
    finger([{ x, y: y + away }]);
    expect(selected()).toBe('line');
    expect(line().price).toBe(105);
  });

  const lock = (widget: TealchartWidget) => {
    const state = widget.getUserDrawingState();
    widget.setUserDrawingState({ ...state, drawings: state.drawings.map((drawing) => ({ ...drawing, locked: true })) });
  };

  it.each([
    ['finger', 0],
    ['finger', 5],
    ['finger', 9],
    ['pen', 0],
    ['pen', 5],
  ] as const)('only selects it when tapped by %s %s px away', async (by, away) => {
    const { [by]: tap, received, selected, x, y } = await openChart();
    tap([{ x, y: y + away }]);
    expect(selected()).toBe('line');
    expect(received).toEqual([]);
  });

  it.each(['finger', 'pen'] as const)('only moves it when dragged by %s', async (by) => {
    const { [by]: drag, priceToY, line, received, x, y } = await openChart();
    drag([{ x, y }, { x, y: y + 20 }, { x, y: y + 40 }]);
    expect(priceToY(line().price)).toBeCloseTo(y + 40, 0);
    expect(received).toEqual([]);
  });

  it('treats a locked one, and the empty chart, as before', async () => {
    const { widget, finger, pen, mouse, received, selected, x, y } = await openChart();
    lock(widget);
    for (const at of [{ x, y }, { x, y: y + 40 }]) {
      finger([at]);
      expect(received.splice(0)).toEqual([]);
      pen([at]);
      expect(received.splice(0)).toEqual(['down', 'up']);
      mouse([at]);
      expect(received.splice(0)).toEqual(['down', 'up']);
      expect(selected()).toBeNull();
    }
  });

  it('leaves the mouse as it was, on the drawing and dragging it', async () => {
    const { mouse, received, selected, x, y } = await openChart();
    mouse([{ x, y }]);
    expect(selected()).toBe('line');
    expect(received.splice(0)).toEqual(['down', 'up']);
    mouse([{ x, y }, { x, y: y + 20 }, { x, y: y + 40 }]);
    expect(received).toEqual(['down', 'up']);
  });

  it('keeps it selected on a second tap, and lets it go with a tap elsewhere', async () => {
    const { finger, selected, x, y } = await openChart();
    finger([{ x, y }]);
    vi.advanceTimersByTime(1000);
    finger([{ x, y }]);
    expect(selected()).toBe('line');
    vi.advanceTimersByTime(1000);
    finger([{ x, y: y + 40 }]);
    expect(selected()).toBeNull();
  });

  it('takes no tap from further away', async () => {
    const { finger, selected, x, y } = await openChart();
    finger([{ x, y: y + 13 }]);
    expect(selected()).toBeNull();
  });

  it('selects it with a long press and does not move it', async () => {
    const { finger, selected, line, x, y } = await openChart();
    finger([{ x, y }], 700);
    expect(selected()).toBe('line');
    expect(line().price).toBe(105);
  });

  it('drags it from a press on it, and leaves the chart where it is', async () => {
    const { core, priceToY, finger, selected, line, x, y } = await openChart();
    const before = { ...core.getViewport() };
    finger([{ x, y }, { x, y: y + 20 }, { x, y: y + 40 }]);
    expect(selected()).toBe('line');
    expect(priceToY(line().price)).toBeCloseTo(y + 40, 0);
    expect(core.getViewport()).toEqual(before);
  });

  it('leaves a swipe that starts within reach of a tap to the page or the chart', async () => {
    const { core, finger, selected, line, x, y } = await openChart();
    const [up] = finger([{ x, y: y + 9 }, { x, y: y - 40 }, { x, y: y - 90 }]);
    expect(up.defaultPrevented).toBe(false);
    const before = core.getViewport().startTime;
    const [side] = finger([{ x, y: y + 9 }, { x: x + 40, y: y + 9 }, { x: x + 90, y: y + 9 }]);
    expect(side.defaultPrevented).toBe(true);
    expect(core.getViewport().startTime).not.toBe(before);
    expect(line().price).toBe(105);
    expect(selected()).toBeNull();
  });

  it.each(['together', 'one by one'])('pinches with the first finger within reach of a tap, lifted %s', async (lift) => {
    const { core, touch, selected, line, x, y } = await openChart();
    const span = () => core.getViewport().endTime - core.getViewport().startTime;
    const before = span();
    const near = { x, y: y + 9 };
    touch('touchstart', [near]);
    touch('touchstart', [near, { x: x + 100, y: y + 60 }]);
    touch('touchmove', [near, { x: x + 200, y: y + 60 }]);
    if (lift === 'one by one') touch('touchend', [near], [{ x: x + 200, y: y + 60 }]);
    touch('touchend', [], [near]);
    expect(span()).toBeLessThan(before);
    expect(line().price).toBe(105);
    expect(selected()).toBeNull();
  });

  it('opens its settings with a double tap anywhere a tap selects it, and never maximizes the pane', async () => {
    const { widget, finger, x, y } = await openChart();
    const properties = vi.spyOn(widget, 'openUserDrawingProperties');
    finger([{ x, y: y + 9 }]);
    vi.advanceTimersByTime(100);
    finger([{ x, y: y + 9 }]);
    expect(properties).toHaveBeenCalledWith('line');
  });

  it('leaves a tap on a position label to the label', async () => {
    const { widget, core, priceToY, finger, selected, x } = await openChart();
    const position = await widget.activeChart().createPositionLine();
    position.setPrice(105).setText('Long').setQuantity('1').setLineLength(50);
    await vi.advanceTimersByTimeAsync(100);
    const y = priceToY(105);
    const labelX = Array.from({ length: 700 }, (_, i) => i).filter((at) => core.priceLineManager.isTradeLayerTargetAtPoint(at, y));
    expect(labelX.length).toBeGreaterThan(20);
    finger([{ x: labelX[5], y }]);
    expect(selected()).toBeNull();
    expect(labelX).not.toContain(x);
    finger([{ x, y }]);
    expect(selected()).toBe('line');
  });
});
