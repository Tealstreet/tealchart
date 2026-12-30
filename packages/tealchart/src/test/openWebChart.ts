import type { DatafeedBar, IBasicDataFeed, LibrarySymbolInfo, ResolutionString, TealchartWidgetOptions, Viewport } from '../types';

import { createCanvas } from '@napi-rs/canvas';
import { vi } from 'vitest';

import { clearChartStoreCache } from '../state/chartState';
import { TealchartWidget } from '../TealchartWidget';

export const MINUTE = 60_000;
export const WEB_CHART_START = Date.UTC(2026, 0, 1);
const SIZE = { width: 844, height: 400 };

/** The real widget, UI and event manager on fake timers, over a raster canvas. */
export function setupWebChartEnvironment(): void {
  vi.useFakeTimers();
  const contexts = new WeakMap<HTMLCanvasElement, unknown>();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    if (!contexts.has(this)) contexts.set(this, createCanvas(SIZE.width, SIZE.height).getContext('2d'));
    return contexts.get(this) as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement['getContext']);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    () => new DOMRect(0, 0, SIZE.width, SIZE.height),
  );
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) =>
    window.setTimeout(() => cb(performance.now()), 16),
  );
  vi.stubGlobal('cancelAnimationFrame', (id: number) => window.clearTimeout(id));
  vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
}

export function teardownWebChartEnvironment(): void {
  vi.advanceTimersByTime(20);
  clearChartStoreCache();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
}

export function makeRisingBars(count: number, start = WEB_CHART_START, basePrice = 100): DatafeedBar[] {
  return Array.from({ length: count }, (_, i) => ({
    time: start + i * MINUTE,
    open: basePrice + i,
    high: basePrice + 10 + i,
    low: basePrice - 10 + i,
    close: basePrice + 1 + i,
    volume: 1,
  }));
}

export async function openWebChart({
  bars = makeRisingBars(400),
  older = [],
  options = {},
  settle = true,
}: {
  bars?: DatafeedBar[];
  /** History the first page leaves out, served to later requests. */
  older?: DatafeedBar[];
  options?: Partial<TealchartWidgetOptions>;
  settle?: boolean;
} = {}) {
  const container = document.createElement('div');
  document.body.append(container);
  const requests: { firstDataRequest: boolean; from: number; to: number }[] = [];
  const pendingPages: (() => void)[] = [];
  let holdPages = !settle;
  let onTick: (bar: DatafeedBar) => void = () => {};
  const datafeed: IBasicDataFeed = {
    onReady: (callback) => callback({ supported_resolutions: ['1', '5'] as ResolutionString[] }),
    searchSymbols: (_input, _exchange, _type, onResult) => onResult([]),
    resolveSymbol: (symbol, onResolve) =>
      onResolve({
        name: symbol,
        ticker: symbol,
        description: symbol,
        type: 'crypto',
        session: '24x7',
        exchange: 'TEST',
        minmov: 1,
        pricescale: 100,
        supported_resolutions: ['1', '5'],
      } as unknown as LibrarySymbolInfo),
    getBars: (_info, _resolution, { firstDataRequest, from, to }, onResult) => {
      requests.push({ firstDataRequest: Boolean(firstDataRequest), from, to });
      const page = firstDataRequest
        ? bars
        : older.filter((bar) => bar.time >= from * 1000 && bar.time <= to * 1000);
      const answer = () => onResult(page, { noData: page.length === 0 });
      if (holdPages) pendingPages.push(answer);
      else answer();
    },
    subscribeBars: (_info, _resolution, callback) => {
      onTick = callback;
    },
    unsubscribeBars: () => {},
  };
  const widget = new TealchartWidget(container, {
    container,
    symbol: 'BTCUSDT',
    interval: '1' as ResolutionString,
    datafeed,
    autosize: true,
    showTopBar: false,
    gapDetection: { enabled: false },
    disableDebugOverlay: true,
    disable_default_layout_persistence: true,
    ...options,
  });
  await vi.advanceTimersByTimeAsync(100);
  const chart = widget.activeChart();
  const plot = () => container.querySelector('.konvajs-content')!;
  const mouse = (type: string, x: number, y: number) => {
    plot().dispatchEvent(
      new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }),
    );
    vi.advanceTimersByTime(20);
  };
  return {
    bars,
    chart,
    container,
    core: () =>
      (widget as unknown as { _ui: { chartCore: { getViewport(): Viewport; resetViewport(): void } } })._ui.chartCore,
    mouse,
    plot,
    requests,
    holdPages: () => {
      holdPages = true;
    },
    answerPages: async () => {
      holdPages = false;
      for (const answer of pendingPages.splice(0)) answer();
      await vi.advanceTimersByTimeAsync(100);
    },
    tick: (bar: DatafeedBar) => {
      onTick(bar);
      vi.advanceTimersByTime(100);
    },
    widget,
  };
}
