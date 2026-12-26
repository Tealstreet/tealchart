// @vitest-environment jsdom

import type { DatafeedBar, IBasicDataFeed, LibrarySymbolInfo, MouseEventParams, ResolutionString } from './types';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearChartStoreCache } from './state/chartState';
import { TealchartWidget } from './TealchartWidget';

function stubCanvas(): void {
  const noop = () => {};
  const values: Record<string, unknown> = {
    canvas: { width: 800, height: 600 },
    font: '',
    measureText: (text: string) => ({ width: text.length * 7 }),
    createLinearGradient: () => ({ addColorStop: noop }),
    getImageData: () => ({ data: new Uint8ClampedArray([0, 0, 0, 0]) }),
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
  };
  const ctx = new Proxy(values, { get: (target, key: string) => (key in target ? target[key] : noop) });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  HTMLCanvasElement.prototype.getContext = (() => ctx) as any;
}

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

function mountWidget() {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const now = Date.now();
  const bars: DatafeedBar[] = Array.from({ length: 120 }, (_, i) => ({
    time: now - (120 - i) * 3_600_000,
    open: 50_000,
    high: 50_100,
    low: 49_900,
    close: 50_050,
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
  const plot = (widget as unknown as { _ui: { chartCore: { chartContainer: HTMLElement } } })._ui.chartCore
    .chartContainer;
  const received: Array<MouseEventParams | undefined> = [];
  widget.subscribe('mouse_up', (event) => received.push(event));
  return { widget, plot, received };
}

const mouse = (type: string) =>
  new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 300, clientY: 200, button: 0 });

describe('mouse_up event (TEAL-91)', () => {
  beforeEach(() => {
    stubCanvas();
    vi.stubGlobal('devicePixelRatio', 1);
  });
  afterEach(() => {
    clearChartStoreCache();
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
  });

  it('passes the release itself, so one press handled twice is one object and two presses are two', () => {
    const { widget, plot, received } = mountWidget();

    const release = mouse('mouseup');
    // A second subscriber hears the same press again.
    const again: unknown[] = [];
    widget.subscribe('mouse_up', (event) => again.push(event));
    plot.dispatchEvent(mouse('mousedown'));
    plot.dispatchEvent(release);
    expect(received).toEqual([release]);
    expect(received[0]).toBe(release);
    expect(received[0]).toMatchObject({ clientX: 300, clientY: 200 });
    expect(again[0]).toBe(release);

    // The browser delivering that release twice still names one press.
    plot.dispatchEvent(mouse('mousedown'));
    const second = mouse('mouseup');
    plot.dispatchEvent(second);
    plot.dispatchEvent(mouse('mousedown'));
    plot.dispatchEvent(second);
    expect(received).toHaveLength(3);
    expect(received[1]).toBe(second);
    expect(received[2]).toBe(second);
    expect(received[1]).not.toBe(received[0]);

    widget.remove();
  });

  it('passes no event when losing focus ends the press', () => {
    const { widget, plot, received } = mountWidget();
    plot.dispatchEvent(mouse('mousedown'));
    window.dispatchEvent(new Event('blur'));
    expect(received).toEqual([undefined]);
    widget.remove();
  });
});
