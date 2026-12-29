// @vitest-environment jsdom
import type { DatafeedBar, IBasicDataFeed, LibrarySymbolInfo, ResolutionString, Viewport } from './types';

import { createCanvas } from '@napi-rs/canvas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DIRTY } from './rendering/RenderScheduler';
import { clearChartStoreCache } from './state/chartState';
import { TealchartWidget } from './TealchartWidget';

// The web top bar is drawn over the top of the price pane. On a short chart, such as a phone in
// landscape, the usual 10% of padding is less than the bar's height, so the highest candles hid behind it.

const MINUTE = 60_000;
const TOP_BAR = 32;
const symbolInfo = {
  name: 'BTCUSDT',
  ticker: 'BTCUSDT',
  description: 'BTCUSDT',
  type: 'crypto',
  session: '24x7',
  exchange: 'TEST',
  minmov: 1,
  pricescale: 100,
  supported_resolutions: ['1'],
} as unknown as LibrarySymbolInfo;

let size = { width: 844, height: 176 };
let notifyResize = () => {};

beforeEach(() => {
  size = { width: 844, height: 176 };
  vi.useFakeTimers();
  const contexts = new WeakMap<HTMLCanvasElement, unknown>();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    if (!contexts.has(this)) contexts.set(this, createCanvas(844, 600).getContext('2d'));
    return contexts.get(this) as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement['getContext']);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    () => new DOMRect(0, 0, size.width, size.height),
  );
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => window.setTimeout(() => cb(0), 16));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => window.clearTimeout(id));
  vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly callback: () => void) {}
      observe(target: Element) {
        if (target.id === 'chart-host') notifyResize = this.callback;
      }
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  vi.advanceTimersByTime(20);
  clearChartStoreCache();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

interface Core {
  chartContainer: HTMLElement;
  options: { onTradeLineDragEnd?: () => void };
  getViewport(): Viewport;
  getMainPaneCover(): { paneHeight: number } | null;
  getUnifiedLayout(): unknown;
  getRenderer(): { publicPriceToYWithLayout(price: number, viewport: Viewport, layout: unknown): number };
  isTradeLineDragging(): boolean;
  setPaneAutoScale(paneId: string, enabled: boolean): void;
  resetPriceScale(): void;
  resetViewport(): void;
}

async function openChart(showTopBar = true) {
  const container = document.createElement('div');
  container.id = 'chart-host';
  document.body.append(container);
  const start = Date.UTC(2026, 0, 1);
  // Rising highs, so every window has its highest candle at its right edge.
  const bars: DatafeedBar[] = Array.from({ length: 400 }, (_, i) => ({
    time: start + i * MINUTE,
    open: 100 + i,
    high: 110 + i,
    low: 90 + i,
    close: 101 + i,
    volume: 1,
  }));
  const datafeed: IBasicDataFeed = {
    onReady: (callback) => callback({ supported_resolutions: ['1'] }),
    searchSymbols: (_input, _exchange, _type, onResult) => onResult([]),
    resolveSymbol: (_symbol, onResolve) => onResolve(symbolInfo),
    getBars: (_info, _resolution, _params, onResult) => onResult(bars, { noData: false }),
    subscribeBars: () => {},
    unsubscribeBars: () => {},
  };
  const widget = new TealchartWidget(container, {
    container,
    symbol: 'BTCUSDT',
    interval: '1' as ResolutionString,
    datafeed,
    autosize: true,
    showTopBar,
    gapDetection: { enabled: false },
    disableDebugOverlay: true,
    disable_default_layout_persistence: true,
  });
  await vi.advanceTimersByTimeAsync(100);
  const core = (widget as unknown as { _ui: { chartCore: Core } })._ui.chartCore;
  /** Where the highest visible wick is painted, from the top of the chart. */
  const highestWickY = () => {
    const viewport = core.getViewport();
    const visible = bars.filter((bar) => bar.time >= viewport.startTime && bar.time <= viewport.endTime);
    const highest = Math.max(...visible.map((bar) => bar.high));
    return core.getRenderer().publicPriceToYWithLayout(highest, viewport, core.getUnifiedLayout());
  };
  const resize = (height: number, width = size.width) => {
    size = { width, height };
    notifyResize();
    vi.advanceTimersByTime(100);
  };
  const canvas = core.chartContainer.querySelector('.konvajs-content')!;
  const mouse = (type: string, x: number, y: number) => {
    canvas.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }));
    vi.advanceTimersByTime(20);
  };
  const internals = widget as unknown as {
    _paneManager: {
      addIndicator(options: { indicatorId: string; overlay: boolean }): void;
      toggleMaximizePane(id: string): void;
    };
    _scheduler: { markDirty(flags: number): void };
  };
  const changePanes = (change: (panes: typeof internals._paneManager) => void) => {
    change(internals._paneManager);
    internals._scheduler.markDirty(DIRTY.LAYOUT);
    vi.advanceTimersByTime(100);
  };
  const addPane = () => changePanes((panes) => panes.addIndicator({ indicatorId: 'macd', overlay: false }));
  const mainPaneHeight = () => core.getMainPaneCover()!.paneHeight;
  return { widget, core, highestWickY, resize, mouse, changePanes, addPane, mainPaneHeight };
}

describe('auto scale under the web top bar', () => {
  it.each([176, 120, 300])('opens a %i px tall chart with its highest candle below the bar', async (height) => {
    size = { width: 844, height };
    const { widget, highestWickY } = await openChart();

    expect(highestWickY()).toBeGreaterThanOrEqual(TOP_BAR - 0.01);
    widget.remove();
  });

  it('keeps it there while the chart is dragged sideways, with no jump on release', async () => {
    const { widget, core, highestWickY, mouse } = await openChart();
    const before = core.getViewport();

    mouse('mousedown', 300, 100);
    mouse('mousemove', 340, 100);
    mouse('mousemove', 460, 100);
    const dragged = core.getViewport();
    expect(dragged.startTime).toBeLessThan(before.startTime);
    expect(highestWickY()).toBeGreaterThanOrEqual(TOP_BAR - 0.01);
    mouse('mouseup', 460, 100);
    vi.advanceTimersByTime(100);

    expect(core.getViewport().priceMax).toBeCloseTo(dragged.priceMax, 6);
    expect(core.getViewport().priceMin).toBeCloseTo(dragged.priceMin, 6);
    widget.remove();
  });

  it('fits again when the chart gets shorter or taller', async () => {
    size = { width: 390, height: 600 };
    const { widget, core, highestWickY, resize } = await openChart();
    const tall = core.getViewport();

    resize(176, 844);
    expect(highestWickY()).toBeGreaterThanOrEqual(TOP_BAR - 0.01);
    expect(core.getViewport().startTime).toBe(tall.startTime);

    resize(600, 390);
    expect(core.getViewport().priceMax).toBeCloseTo(tall.priceMax, 6);
    widget.remove();
  });

  it('fits again when an indicator pane is added, maximised and restored', async () => {
    size = { width: 844, height: 400 };
    const { widget, highestWickY, changePanes, addPane, mainPaneHeight } = await openChart();
    const alone = mainPaneHeight();

    addPane();
    expect(mainPaneHeight()).toBeLessThan(alone);
    expect(highestWickY()).toBeGreaterThanOrEqual(TOP_BAR - 0.01);

    changePanes((panes) => panes.toggleMaximizePane('main'));
    changePanes((panes) => panes.toggleMaximizePane('main'));
    expect(mainPaneHeight()).toBeLessThan(alone);
    expect(highestWickY()).toBeGreaterThanOrEqual(TOP_BAR - 0.01);
    widget.remove();
  });

  it.each([
    ['release', (y: number) => window.dispatchEvent(new MouseEvent('mouseup', { clientX: 300, clientY: y }))],
    ['Escape', () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))],
    ['a window blur', () => window.dispatchEvent(new Event('blur'))],
  ])('fits while a pane divider is dragged, and stays fitted after %s', async (_name, end) => {
    size = { width: 844, height: 300 };
    const { widget, core, highestWickY, mouse, addPane, mainPaneHeight } = await openChart();
    addPane();
    const divider = mainPaneHeight();
    const before = core.getViewport();

    mouse('mousedown', 300, divider);
    mouse('mousemove', 300, divider - 40);
    mouse('mousemove', 300, divider - 80);
    vi.advanceTimersByTime(100);
    expect(mainPaneHeight()).toBeLessThan(divider - 40);
    expect(highestWickY()).toBeGreaterThanOrEqual(TOP_BAR - 0.01);

    end(divider - 80);
    vi.advanceTimersByTime(100);
    expect(highestWickY()).toBeGreaterThanOrEqual(TOP_BAR - 0.01);
    expect(core.getViewport().startTime).toBe(before.startTime);
    expect(core.getViewport().endTime).toBe(before.endTime);
    widget.remove();
  });

  it('clears the bar after each way of resetting the price scale', async () => {
    const { widget, core, highestWickY } = await openChart();
    for (const reset of [
      () => core.resetPriceScale(),
      () => core.resetViewport(),
      () => {
        core.setPaneAutoScale('main', false);
        core.setPaneAutoScale('main', true);
      },
    ]) {
      reset();
      vi.advanceTimersByTime(100);
      expect(highestWickY()).toBeGreaterThanOrEqual(TOP_BAR - 0.01);
    }
    widget.remove();
  });

  it('leaves a hand-set price scale alone when the chart is resized', async () => {
    const { widget, core, resize } = await openChart();
    core.setPaneAutoScale('main', false);
    const before = core.getViewport();

    resize(140);

    expect(core.getViewport()).toEqual(before);
    widget.remove();
  });

  it('waits for a held trade line before it moves the price axis', async () => {
    const { widget, core, highestWickY, resize } = await openChart();
    const before = core.getViewport();
    const held = vi.spyOn(core, 'isTradeLineDragging').mockReturnValue(true);

    resize(140);
    expect(core.getViewport()).toEqual(before);

    held.mockReturnValue(false);
    core.options.onTradeLineDragEnd!();
    vi.advanceTimersByTime(100);
    expect(highestWickY()).toBeGreaterThanOrEqual(TOP_BAR - 0.01);
    widget.remove();
  });

  it('changes nothing on a tall chart, or on a short one without the bar', async () => {
    const tenPercent = ({ core }: Awaited<ReturnType<typeof openChart>>) => {
      const { priceMin, priceMax, startTime, endTime } = core.getViewport();
      const first = Math.ceil((startTime - Date.UTC(2026, 0, 1)) / MINUTE);
      const last = Math.min(399, Math.floor((endTime - Date.UTC(2026, 0, 1)) / MINUTE));
      const [low, high] = [90 + Math.max(0, first), 110 + last];
      expect(priceMax).toBeCloseTo(high + (high - low) * 0.1, 6);
      expect(priceMin).toBeCloseTo(low - (high - low) * 0.1, 6);
    };
    const short = await openChart(false);
    tenPercent(short);
    short.widget.remove();

    size = { width: 844, height: 600 };
    const tall = await openChart();
    tenPercent(tall);
    tall.widget.remove();
  });
});
