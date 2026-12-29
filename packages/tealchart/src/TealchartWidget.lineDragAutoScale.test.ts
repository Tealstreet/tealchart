// @vitest-environment jsdom
import type Konva from 'konva';
import type {
  DatafeedBar,
  FullPositionLineAdapter,
  IBasicDataFeed,
  LibrarySymbolInfo,
  ResolutionString,
} from './types';

import { createCanvas } from '@napi-rs/canvas';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { clearChartStoreCache } from './state/chartState';
import { TealchartWidget } from './TealchartWidget';

// A live tick refits an auto-scaled price axis. Under a held trade line that would put another price
// at the pointer's height, so the drop could send a price the trader never saw.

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
  let tick: (bar: DatafeedBar) => void = () => {};
  const datafeed: IBasicDataFeed = {
    onReady: (callback) => callback({ supported_resolutions: ['60'] }),
    searchSymbols: (_input, _exchange, _type, onResult) => onResult([]),
    resolveSymbol: (_symbol, onResolve) => onResolve(symbolInfo),
    getBars: (_info, _resolution, _params, onResult) => onResult(bars, { noData: false }),
    subscribeBars: (_info, _resolution, onTick) => {
      tick = onTick;
    },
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
    getViewport(): { priceMax: number };
    priceLineManager: { cachedLineGroups: Map<string, Konva.Group> };
    bracketScale: { hits: Map<number, Konva.Rect>; isDragging(): boolean; start(...args: unknown[]): void };
    positionLines: { id: string }[];
    renderMainCanvas(): void;
  };
  const canvas = core.chartContainer.querySelector('.konvajs-content')!;
  const mouse = (type: string, x: number, y: number) => {
    canvas.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }));
    vi.advanceTimersByTime(20);
  };
  /** A live tick whose new high no longer fits the axis. */
  const highTick = () => {
    tick({ ...bars.at(-1)!, high: 160, close: 150 });
    vi.advanceTimersByTime(100);
  };
  return { widget, core, mouse, highTick };
}

it('sends the drawn price when live ticks arrive under a held order, then refits the axis', async () => {
  const { widget, core, mouse, highTick } = await openChart();
  const move = vi.fn();
  const moving = vi.fn();
  const order = await widget.activeChart().createOrderLine();
  order.onMove(move).onMoving(moving);
  order.setPrice(100).setText('Limit').setQuantity('1');
  await vi.advanceTimersByTimeAsync(400);

  const group = [...core.priceLineManager.cachedLineGroups.values()].find(
    (candidate) => candidate.getAttr('boundData').type === 'order',
  )!;
  const [segment] = (group.getAttr('contentRefs') as { segmentRects: Konva.Rect[] }).segmentRects;
  const box = segment.getClientRect({ skipStroke: true });
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  mouse('mousedown', from.x, from.y);
  mouse('mousemove', from.x, from.y - 20);
  mouse('mousemove', from.x, from.y - 40);
  const drawn = moving.mock.lastCall![0] as number | undefined;
  const axis = core.getViewport();
  highTick();
  expect(core.getViewport()).toEqual(axis);
  mouse('mousemove', from.x, from.y - 40);
  mouse('mouseup', from.x, from.y - 40);
  expect(drawn).toBeGreaterThan(101);
  expect(move.mock.calls.map(([price]) => price)).toEqual([drawn]);
  vi.advanceTimersByTime(100);
  expect(core.getViewport().priceMax).toBeGreaterThan(axis.priceMax + 20);
  widget.remove();
});

it('repaints the refitted axis when a Scale drag ends unsent', async () => {
  const { widget, core, mouse, highTick } = await openChart();
  const position = (await widget.activeChart().createPositionLine()) as unknown as FullPositionLineAdapter;
  position.setPrice(100).setText('Long').setQuantity('1');
  position.setPositionData({ entryPrice: 100, notional: 100, isLong: true }).setBrackets({}).setPartialEnabled(true);
  position.setBracketScale!({ size: 1, lotSize: 0.01, tickSize: 0.01, minSize: 0.01 });
  position.onBracketScale!(() => true);
  await vi.advanceTimersByTimeAsync(400);
  core.bracketScale.start('tp', core.positionLines[0]!.id, 105, 400);
  vi.advanceTimersByTime(100);

  const hit = core.bracketScale.hits.get(2)!;
  const from = { x: hit.x() + hit.width() / 2, y: hit.y() + hit.height() / 2 };
  mouse('mousedown', from.x, from.y);
  mouse('mousemove', from.x, from.y - 1);
  mouse('mousemove', from.x, from.y - 30);
  expect(core.bracketScale.isDragging()).toBe(true);
  const axis = core.getViewport();
  highTick();
  expect(core.getViewport()).toEqual(axis);
  mouse('mousemove', from.x, from.y);
  const paint = vi.spyOn(core, 'renderMainCanvas');
  mouse('mouseup', from.x, from.y);
  vi.advanceTimersByTime(100);
  expect(core.getViewport().priceMax).toBeGreaterThan(axis.priceMax + 20);
  expect(paint).toHaveBeenCalled();
  widget.remove();
});

it('stops the frame when the host removes the chart as a line update ends the drag', async () => {
  const { widget, core, mouse } = await openChart();
  const order = await widget.activeChart().createOrderLine();
  const ended = vi.fn(() => widget.remove());
  order.onMove(vi.fn());
  (order as unknown as { onMoveEnd(callback: () => void): void }).onMoveEnd(ended);
  order.setPrice(100).setText('Limit').setQuantity('1');
  await vi.advanceTimersByTimeAsync(400);
  const group = [...core.priceLineManager.cachedLineGroups.values()].find(
    (candidate) => candidate.getAttr('boundData').type === 'order',
  )!;
  const [segment] = (group.getAttr('contentRefs') as { segmentRects: Konva.Rect[] }).segmentRects;
  const box = segment.getClientRect({ skipStroke: true });
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  mouse('mousedown', from.x, from.y);
  mouse('mousemove', from.x, from.y - 20);
  mouse('mousemove', from.x, from.y - 40);
  order.setEditable(false);
  expect(() => vi.advanceTimersByTime(400)).not.toThrow();
  expect(ended).toHaveBeenCalledTimes(1);
});
