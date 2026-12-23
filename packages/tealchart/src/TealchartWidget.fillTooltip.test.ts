// @vitest-environment jsdom
import type { Bar, DatafeedBar, IBasicDataFeed, LibrarySymbolInfo, RenderOptions, ResolutionString } from './types';

import { createCanvas } from '@napi-rs/canvas';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { clearChartStoreCache } from './state/chartState';
import { TealchartWidget } from './TealchartWidget';

const HOUR = 3_600_000;
const FRAME = 16;
const START = Date.UTC(2026, 0, 5);
const BARS: Bar[] = Array.from({ length: 100 }, (_, i) => ({
  time: START + i * HOUR,
  open: 40,
  high: 80,
  low: 20,
  close: 60,
  volume: 1,
}));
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

let texts: string[];
let widget: TealchartWidget;
const frames = () => vi.advanceTimersByTime(FRAME * 6);

beforeEach(() => {
  vi.useFakeTimers({ now: START + 99.5 * HOUR });
  texts = [];
  const context = createCanvas(1, 1).getContext('2d');
  vi.spyOn(context, 'fillText').mockImplementation((text) => void texts.push(text));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => window.setTimeout(() => cb(0), FRAME));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => window.clearTimeout(id));
  vi.stubGlobal('devicePixelRatio', 1);
});

afterEach(() => {
  widget?.remove();
  frames();
  clearChartStoreCache();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A real widget with the pointer resting on a fill arrow. Nothing moves the pointer afterwards. */
async function hoverFill(renderOptions: Partial<RenderOptions> = {}) {
  const container = document.createElement('div');
  document.body.append(container);
  const datafeed = {
    onReady: (cb: (config: object) => void) => cb({ supported_resolutions: ['60'] }),
    resolveSymbol: (_: string, done: (info: LibrarySymbolInfo) => void) => done(SYMBOL),
    getBars: (_: unknown, __: string, ___: unknown, done: (bars: DatafeedBar[], meta: { noData: boolean }) => void) =>
      done(BARS, { noData: false }),
    subscribeBars: () => {},
    unsubscribeBars: () => {},
  } as unknown as IBasicDataFeed;
  widget = new TealchartWidget(container, {
    container,
    symbol: 'BTCUSDT',
    interval: '60' as ResolutionString,
    datafeed,
    renderOptions,
    gapDetection: { enabled: false },
    disableDebugOverlay: true,
    disable_default_layout_persistence: true,
  });
  frames();
  const time = BARS[80].time / 1000;
  await widget.activeChart().createMultipointShape([{ time, price: 50 }], {
    shape: 'icon',
    overrides: { size: 22, icon: 0xf0d8, color: 'green' },
    fill: { orderCount: 2, totalQty: 3, firstTime: time, lastTime: time, makerQty: 0, takerQty: 3 },
  });
  frames();
  const { renderer } = (
    widget as unknown as { _ui: { chartCore: { renderer: { placedFillMarkers: { x: number; y: number }[] } } } }
  )._ui.chartCore;
  const [{ x, y }] = renderer.placedFillMarkers;
  container
    .querySelector('.konvajs-content')!
    .dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, clientX: x, clientY: y }));
  frames();
  return { ui: () => (widget as unknown as { _ui: unknown })._ui };
}

/** The tooltip's size row after the next paint: null when it is hidden, undefined when no tooltip painted. */
function repaintedSize(change: () => void): string | null | undefined {
  texts.length = 0;
  change();
  frames();
  if (!texts.some((text) => text.startsWith('Avg '))) return undefined;
  return texts.find((text) => /^(Size|Qty) /.test(text)) ?? null;
}

it('takes a new size step and privacy mode without a rebuild, one field at a time', async () => {
  const { ui } = await hoverFill();
  const before = ui();
  expect(repaintedSize(() => widget.setFillTooltip({ sizePrecision: 0.001 }))).toBe('Size 3.000');
  expect(repaintedSize(() => widget.setFillTooltip({ hideSize: true }))).toBeNull();
  expect(repaintedSize(() => widget.setFillTooltip({ hideSize: false }))).toBe('Size 3.000');
  expect(repaintedSize(() => widget.setFillTooltip({ sizePrecision: undefined }))).toBe('Size 3.00');
  expect(ui()).toBe(before);
});

it('keeps the current values through a theme change', async () => {
  const renderOptions = { fillTooltip: { sizePrecision: 0.1, labels: { size: 'Qty' } } };
  await hoverFill(renderOptions);
  widget.setFillTooltip({ sizePrecision: 0.001, hideSize: true });
  expect(repaintedSize(() => widget.changeTheme('Light'))).toBeNull();
  widget.setFillTooltip({ hideSize: false });
  expect(repaintedSize(() => widget.changeTheme('Dark'))).toBe('Qty 3.000');
  // The host's own object is not written to.
  expect(renderOptions).toEqual({ fillTooltip: { sizePrecision: 0.1, labels: { size: 'Qty' } } });
});

it('keeps the current values when a layout loads', async () => {
  await hoverFill();
  widget.setFillTooltip({ hideSize: true });
  const internals = widget as unknown as {
    _renderOptions: Partial<RenderOptions>;
    _getCurrentSettings(): object;
    _handleLoadLayout(settings: object, indicators: unknown[], id: string, name: string): void;
  };
  internals._handleLoadLayout(internals._getCurrentSettings(), [], 'a', 'A');
  expect(internals._renderOptions.fillTooltip).toEqual({ hideSize: true });
});
