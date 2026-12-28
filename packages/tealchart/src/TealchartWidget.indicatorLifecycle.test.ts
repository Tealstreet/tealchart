// @vitest-environment jsdom
import type { Bar, DatafeedBar, IBasicDataFeed, LibrarySymbolInfo, ResolutionString } from './types';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { clearChartStoreCache } from './state/chartState';
import { TealchartWidget } from './TealchartWidget';
import { createInProcessTealscriptWorker } from './test/inProcessTealscriptWorker';
import { installRasterCanvas } from './test/rasterCanvas';

// A real widget, renderer and script runtime: what a person sees when an indicator comes and goes.

const HOUR = 3_600_000;
const NEWEST = Date.UTC(2026, 0, 31);
const SYMBOL = {
  name: 'BTCUSDT',
  ticker: 'BTCUSDT',
  type: 'crypto',
  session: '24x7',
  timezone: 'Etc/UTC',
  exchange: 'TEST',
  minmov: 1,
  pricescale: 100,
  has_intraday: true,
  supported_resolutions: ['60'],
} as unknown as LibrarySymbolInfo;

/** Hourly bars back from the newest. The first page trades 10-16 a bar; anything older, 100 and up. */
function barsBetween(firstAgo: number, lastAgo: number): Bar[] {
  return Array.from({ length: firstAgo - lastAgo + 1 }, (_, index) => {
    const ago = firstAgo - index;
    const price = 100 + Math.sin(ago / 5) * 9;
    return {
      time: NEWEST - ago * HOUR,
      open: price,
      high: price + 3,
      low: price - 3,
      close: price + 1,
      volume: (ago < 300 ? 10 : 100) + (ago % 7),
    };
  });
}

let widget: TealchartWidget;
let container: HTMLElement;
let historyPages: number;

interface WidgetInternals {
  _bars: Bar[];
  _scheduler: { markDirty(flags: number): void };
  _ui: { chartCore: { renderer: { ctx: CanvasRenderingContext2D } } };
}
const internals = () => widget as unknown as WidgetInternals;

beforeEach(async () => {
  vi.useFakeTimers({ now: NEWEST + HOUR / 2 });
  installRasterCanvas();
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(900);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
  historyPages = 0;
  container = document.createElement('div');
  document.body.append(container);
  widget = new TealchartWidget(container, {
    container,
    symbol: 'BTCUSDT',
    interval: '60' as ResolutionString,
    width: 900,
    height: 600,
    datafeed: {
      onReady: (cb: (config: object) => void) => setTimeout(() => cb({ supported_resolutions: ['60'] }), 0),
      resolveSymbol: (_: string, done: (info: LibrarySymbolInfo) => void) => setTimeout(() => done(SYMBOL), 0),
      getBars: (_: unknown, __: string, ___: unknown, done: (bars: DatafeedBar[], meta: { noData: boolean }) => void) => {
        const page = historyPages++;
        const bars = page === 0 ? barsBetween(299, 0) : page === 1 ? barsBetween(1_299, 300) : [];
        setTimeout(() => done(bars, { noData: bars.length === 0 }), 0);
      },
      subscribeBars() {},
      unsubscribeBars() {},
    } as unknown as IBasicDataFeed,
    gapDetection: { enabled: false },
    disableDebugOverlay: true,
    disable_default_layout_persistence: true,
    createTealscriptWorker: createInProcessTealscriptWorker,
  });
  await settle();
});

afterEach(async () => {
  widget.remove();
  await settle();
  clearChartStoreCache();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const settle = () => vi.advanceTimersByTimeAsync(1_000);

/** Add from the picker's own path and let its script, warm-up and repaints finish. */
async function addIndicator(id: string) {
  const added = widget.activeChart().addBuiltinIndicator(id);
  await settle();
  return (await added)!;
}

/** Height of the tallest volume bar in the next full repaint. */
async function tallestVolumeBar(): Promise<number> {
  const { ctx } = internals()._ui.chartCore.renderer;
  const heights: number[] = [];
  const fillRect = vi.spyOn(ctx, 'fillRect').mockImplementation((_x, _y, _width, height) => {
    // Volume is the one thing the main pane fills at half opacity.
    if (ctx.globalAlpha === 0.5) heights.push(height);
  });
  internals()._scheduler.markDirty(~0);
  await settle();
  fillRect.mockRestore();
  expect(heights.length).toBeGreaterThan(0);
  return Math.max(...heights);
}

// RSI needs history from before the screen. Those bars stay loaded once it is gone (GLYDE-1348).
it('keeps the volume bars their height when an indicator loads older, busier bars', async () => {
  const before = await tallestVolumeBar();
  const study = await addIndicator('rsi');
  expect(internals()._bars.length).toBeGreaterThan(300);

  study.remove!();
  await settle();
  expect(await tallestVolumeBar()).toBeCloseTo(before, 6);
});
