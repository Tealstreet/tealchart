// @vitest-environment jsdom
import type Konva from 'konva';
import type { DatafeedBar, IBasicDataFeed, LibrarySymbolInfo, ResolutionString } from './types';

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

it('sends the drawn price when live ticks arrive under a held order, then refits the axis', async () => {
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
  const move = vi.fn();
  const moving = vi.fn();
  const order = await widget.activeChart().createOrderLine();
  order.onMove(move).onMoving(moving);
  order.setPrice(100).setText('Limit').setQuantity('1');
  await vi.advanceTimersByTimeAsync(400);

  const core = (widget as unknown as { _ui: { chartCore: unknown } })._ui.chartCore as {
    chartContainer: HTMLElement;
    getViewport(): { priceMax: number };
    priceLineManager: { cachedLineGroups: Map<string, Konva.Group> };
  };
  const group = [...core.priceLineManager.cachedLineGroups.values()].find(
    (candidate) => candidate.getAttr('boundData').type === 'order',
  )!;
  const [segment] = (group.getAttr('contentRefs') as { segmentRects: Konva.Rect[] }).segmentRects;
  const box = segment.getClientRect({ skipStroke: true });
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const canvas = core.chartContainer.querySelector('.konvajs-content')!;
  const mouse = (type: string, y: number) => {
    canvas.dispatchEvent(
      new MouseEvent(type, { bubbles: true, cancelable: true, clientX: from.x, clientY: y, button: 0 }),
    );
    vi.advanceTimersByTime(20);
  };

  mouse('mousedown', from.y);
  mouse('mousemove', from.y - 20);
  mouse('mousemove', from.y - 40);
  const drawn = moving.mock.lastCall![0] as number | undefined;
  const axis = core.getViewport();
  const last = bars.at(-1)!;
  tick({ ...last, high: 160, close: 150 });
  vi.advanceTimersByTime(100);
  expect(core.getViewport()).toEqual(axis);
  mouse('mousemove', from.y - 40);
  mouse('mouseup', from.y - 40);
  expect(drawn).toBeGreaterThan(101);
  expect(move.mock.calls.map(([price]) => price)).toEqual([drawn]);
  vi.advanceTimersByTime(100);
  expect(core.getViewport().priceMax).toBeGreaterThan(axis.priceMax + 20);
  widget.remove();
});
