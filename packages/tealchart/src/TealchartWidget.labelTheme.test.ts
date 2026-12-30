// @vitest-environment jsdom
import type { Bar, IBasicDataFeed, LibrarySymbolInfo, PriceLineLabelBounds, ResolutionString } from './types';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { DEFAULT_TRADE_LINE_LABEL_COLOR } from './constants';
import { clearChartStoreCache } from './state/chartState';
import { TealchartWidget } from './TealchartWidget';
import { installRasterCanvas } from './test/rasterCanvas';
import { getContrastRatio } from './utils/colorAlpha';
import { resolvePriceAxisTagStyle } from './utils/priceAxisTagStyle';

const SIZE = { width: 800, height: 300 };

beforeEach(() => {
  vi.useFakeTimers();
  installRasterCanvas();
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    () => new DOMRect(0, 0, SIZE.width, SIZE.height),
  );
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => window.setTimeout(() => cb(0), 16));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => window.clearTimeout(id));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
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

it('repaints every axis tag, the +N of collapsed ones too, when the theme changes under it', async () => {
  const container = document.createElement('div');
  document.body.append(container);
  const bars: Bar[] = Array.from({ length: 200 }, (_, i) => ({
    time: Date.UTC(2026, 0, 1) + i * 60_000,
    open: 100,
    high: 110,
    low: 90,
    close: 101,
    volume: 1,
  }));
  const datafeed: IBasicDataFeed = {
    onReady: (callback) => callback({ supported_resolutions: ['1'] }),
    searchSymbols: () => {},
    resolveSymbol: (_symbol, onResolve) =>
      onResolve({
        name: 'BTCUSDT',
        ticker: 'BTCUSDT',
        type: 'crypto',
        session: '24x7',
        exchange: 'TEST',
        minmov: 1,
        pricescale: 100,
        supported_resolutions: ['1'],
      } as unknown as LibrarySymbolInfo),
    getBars: (_info, _resolution, _params, onResult) => onResult(bars, { noData: false }),
    subscribeBars: () => {},
    unsubscribeBars: () => {},
  };
  const widget = new TealchartWidget(container, {
    container,
    symbol: 'BTCUSDT',
    interval: '1' as ResolutionString,
    datafeed,
    theme: 'Light',
    autosize: true,
    gapDetection: { enabled: false },
    disableDebugOverlay: true,
    disable_default_layout_persistence: true,
  });
  await vi.advanceTimersByTimeAsync(200);
  for (let index = 0; index < 40; index += 1) {
    (await widget.activeChart().createOrderLine())
      .setPrice(95 + index / 4)
      .setText('Limit')
      .setQuantity('1');
  }
  await vi.advanceTimersByTimeAsync(200);
  const core = (widget as unknown as { _ui: { chartCore: { labelBoundsCache: PriceLineLabelBounds[] } } })._ui
    .chartCore;
  const tags = () =>
    core.labelBoundsCache
      .filter((bound) => bound.type === 'order' || bound.axisTagOverflowCount)
      .map(({ type, label, color, axisTagOverflowCount }) => {
        const { backgroundColor, textColor } = resolvePriceAxisTagStyle({ type, label, color });
        return { collapsed: axisTagOverflowCount !== undefined, backgroundColor, textColor };
      });
  const boxes = () => new Set(tags().map(({ backgroundColor }) => backgroundColor));

  expect(tags().some(({ collapsed }) => collapsed)).toBe(true);
  expect(boxes()).toEqual(new Set(['rgba(255, 255, 255, 0.88)']));
  for (const { textColor } of tags()) expect(getContrastRatio(textColor, '#ffffff')).toBeGreaterThanOrEqual(4.5);

  widget.changeTheme('Dark');
  await vi.advanceTimersByTimeAsync(100);
  expect(boxes()).toEqual(new Set([DEFAULT_TRADE_LINE_LABEL_COLOR]));
  widget.changeTheme('Light');
  await vi.advanceTimersByTimeAsync(100);
  expect(boxes()).toEqual(new Set(['rgba(255, 255, 255, 0.88)']));
  widget.remove();
});
