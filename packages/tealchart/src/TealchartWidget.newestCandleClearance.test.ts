// @vitest-environment jsdom
import type { Bar, IBasicDataFeed, LibrarySymbolInfo, ResolutionString, Viewport } from './types';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearChartStoreCache } from './state/chartState';
import { TealchartWidget } from './TealchartWidget';
import { installRasterCanvas } from './test/rasterCanvas';

// Candles run on under the web price axis. The usual gap after the newest one is a share of the
// width, so on a phone it is narrower than the axis. A host can ask for a gap that clears it.

const MINUTE = 60_000;
const START = Date.UTC(2026, 0, 1);
let size = { width: 390, height: 500 };
let notifyResize = () => {};
let widget: TealchartWidget | null = null;

beforeEach(() => {
  size = { width: 390, height: 500 };
  vi.useFakeTimers();
  installRasterCanvas();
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
  widget?.remove();
  widget = null;
  vi.advanceTimersByTime(20);
  clearChartStoreCache();
  localStorage.clear();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

interface Core {
  getViewport(): Viewport;
  getPriceAxisWidth(): number;
  resetViewport(): void;
  resetPriceScale(): void;
  setPaneAutoScale(paneId: string, enabled: boolean): void;
  setViewport(viewport: Viewport): void;
  options: { onViewportChange(viewport: Viewport): void };
  getRenderer(): { publicTimeToX(time: number, viewport: Viewport): number };
}

async function openChart(options: { clear?: boolean; count?: number; base?: number; persist?: boolean } = {}) {
  const { clear, count = 400, base = 100, persist = false } = options;
  const container = document.createElement('div');
  container.id = 'chart-host';
  document.body.append(container);
  const bars: Bar[] = Array.from({ length: count }, (_, i) => {
    const price = base * (1 + Math.sin(i / 9) / 100);
    return { time: START + i * MINUTE, open: price, high: price * 1.002, low: price * 0.998, close: price, volume: 1 };
  });
  let live: (bar: Bar) => void = () => {};
  let held: (() => void)[] | null = null;
  const datafeed: IBasicDataFeed = {
    onReady: (callback) => callback({ supported_resolutions: ['1'] }),
    searchSymbols: (_input, _exchange, _type, onResult) => onResult([]),
    resolveSymbol: (symbol, onResolve) =>
      onResolve({
        name: symbol,
        ticker: symbol,
        type: 'crypto',
        session: '24x7',
        exchange: 'TEST',
        minmov: 1,
        pricescale: 100,
        supported_resolutions: ['1'],
      } as unknown as LibrarySymbolInfo),
    getBars: (_info, _resolution, _params, onResult) => {
      if (held) held.push(() => onResult(bars, { noData: false }));
      else onResult(bars, { noData: false });
    },
    subscribeBars: (_info, _resolution, onTick) => {
      live = onTick as typeof live;
    },
    unsubscribeBars: () => {},
  };
  widget = new TealchartWidget(container, {
    container,
    symbol: 'BTCUSDT',
    interval: '1' as ResolutionString,
    datafeed,
    autosize: true,
    gapDetection: { enabled: false },
    disableDebugOverlay: true,
    ...(persist ? { auto_save_delay: 1 } : { disable_default_layout_persistence: true }),
    ...(clear === undefined ? {} : { keepNewestCandleClearOfPriceAxis: clear }),
  });
  await vi.advanceTimersByTimeAsync(300);
  const core = (widget as unknown as { _ui: { chartCore: Core } })._ui.chartCore;
  const newest = () => bars[bars.length - 1].time;
  return {
    core,
    /** Free pixels between the newest candle's right edge and the price axis; negative is under it. */
    clearance(time = newest()) {
      const viewport = core.getViewport();
      const x = (at: number) => core.getRenderer().publicTimeToX(at, viewport);
      return size.width - core.getPriceAxisWidth() - x(time + MINUTE / 2);
    },
    visibleBars: () => (core.getViewport().endTime - core.getViewport().startTime) / MINUTE,
    tick: (bar: Bar) => live(bar),
    last: () => bars[bars.length - 1],
    holdHistory() {
      held = [];
    },
    releaseHistory() {
      const waiting = held ?? [];
      held = null;
      for (const deliver of waiting) deliver();
    },
    close() {
      widget?.remove();
      widget = null;
      container.remove();
    },
  };
}

describe('keepNewestCandleClearOfPriceAxis', () => {
  it('opens exactly as before without it, at every width', async () => {
    for (const width of [320, 390, 768, 1440]) {
      size = { width, height: 500 };
      const chart = await openChart();
      // 100 bars, then 15% of their span: the window every web chart has opened on.
      const newest = START + 399 * MINUTE;
      expect(chart.core.getViewport()).toMatchObject({
        startTime: newest - 99 * MINUTE,
        endTime: newest + 99 * MINUTE * 0.15,
      });
      const viewport = chart.core.getViewport();
      chart.close();
      const off = await openChart({ clear: false });
      expect(off.core.getViewport()).toEqual(viewport);
      off.close();
    }
  });

  it.each([320, 390, 430])('opens with the newest candle clear of the axis at %ipx', async (width) => {
    size = { width, height: 500 };
    const before = await openChart();
    expect(before.clearance()).toBeLessThan(0);
    before.close();
    const chart = await openChart({ clear: true });
    expect(chart.clearance()).toBeGreaterThanOrEqual(7.5);
    expect(chart.core.getViewport().startTime).toBe(START + 300 * MINUTE);
  });

  it('changes nothing where the usual gap already clears the axis', async () => {
    size = { width: 1440, height: 700 };
    const before = await openChart();
    const viewport = before.core.getViewport();
    before.close();
    expect((await openChart({ clear: true })).core.getViewport()).toEqual(viewport);
  });

  it.each([
    ['a wide price, measured only after the first paint', { base: 104_000_000 }],
    ['a handful of wide candles', { count: 6 }],
  ])('stays clear with %s', async (_name, options) => {
    const chart = await openChart({ clear: true, ...options });
    expect(chart.clearance()).toBeGreaterThanOrEqual(7.5);
  });

  it('stays clear after a reset, a new bar and a narrower window', async () => {
    size = { width: 844, height: 390 };
    const chart = await openChart({ clear: true });
    size = { width: 390, height: 844 };
    notifyResize();
    await vi.advanceTimersByTimeAsync(200);
    expect(chart.clearance()).toBeGreaterThanOrEqual(7.5);

    const next = { ...chart.last(), time: chart.last().time + MINUTE };
    chart.tick(next);
    await vi.advanceTimersByTimeAsync(100);
    expect(chart.clearance(next.time)).toBeGreaterThanOrEqual(7.5);

    chart.core.resetViewport();
    await vi.advanceTimersByTimeAsync(100);
    expect(chart.clearance()).toBeGreaterThanOrEqual(7.5);
  });

  it.each([
    ['a reset', (core: Core) => core.resetViewport()],
    ['a price scale reset', (core: Core) => core.resetPriceScale()],
  ])('is still kept after %s, when the phone is then turned', async (_name, reset) => {
    size = { width: 844, height: 390 };
    const chart = await openChart({ clear: true });
    reset(chart.core);
    await vi.advanceTimersByTimeAsync(100);
    size = { width: 390, height: 844 };
    notifyResize();
    await vi.advanceTimersByTimeAsync(200);
    expect(chart.clearance()).toBeGreaterThanOrEqual(7.5);
  });

  it('never jumps to the market when auto scale is off and the chart no longer follows it', async () => {
    const chart = await openChart({ clear: true });
    chart.core.setPaneAutoScale('main', false);
    await vi.advanceTimersByTimeAsync(100);
    for (let bar = 1; bar <= 60; bar += 1) chart.tick({ ...chart.last(), time: chart.last().time + bar * MINUTE });
    await vi.advanceTimersByTimeAsync(200);
    const { startTime, endTime } = chart.core.getViewport();
    size = { width: 360, height: 500 };
    notifyResize();
    await vi.advanceTimersByTimeAsync(200);
    expect(chart.core.getViewport()).toMatchObject({ startTime, endTime });
  });

  it('lands clear on another symbol after the phone was turned while it loaded', async () => {
    size = { width: 844, height: 390 };
    const chart = await openChart({ clear: true });
    chart.holdHistory();
    widget!.activeChart().setSymbol('ETHUSDT');
    await vi.advanceTimersByTimeAsync(100);
    size = { width: 390, height: 844 };
    notifyResize();
    await vi.advanceTimersByTimeAsync(100);
    chart.releaseHistory();
    await vi.advanceTimersByTimeAsync(300);
    expect(chart.clearance()).toBeGreaterThanOrEqual(7.5);
  });

  it('never moves a window the user placed', async () => {
    const chart = await openChart({ clear: true });
    // What a pan reports: the newest candle under the axis, on purpose.
    const placed = { ...chart.core.getViewport(), startTime: START + 350 * MINUTE, endTime: START + 401 * MINUTE };
    chart.core.setViewport(placed);
    chart.core.options.onViewportChange(placed);
    await vi.advanceTimersByTimeAsync(100);
    expect(chart.clearance()).toBeLessThan(0);
    const viewport = chart.core.getViewport();
    size = { width: 360, height: 500 };
    notifyResize();
    await vi.advanceTimersByTimeAsync(200);
    expect(chart.core.getViewport()).toMatchObject({ startTime: viewport.startTime, endTime: viewport.endTime });
  });

  it('reopens at the same zoom, however often it is reloaded', async () => {
    const counts: number[] = [];
    for (let load = 0; load < 4; load += 1) {
      const chart = await openChart({ clear: true, persist: true });
      (widget as unknown as { _markDirty(): void })._markDirty();
      await vi.advanceTimersByTimeAsync(3000);
      expect(chart.clearance()).toBeGreaterThanOrEqual(7.5);
      counts.push(chart.visibleBars());
      chart.close();
      clearChartStoreCache();
    }
    for (const count of counts) expect(count).toBeCloseTo(counts[0], 6);
  });
});
