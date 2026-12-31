// @vitest-environment jsdom
import type { Bar, DatafeedBar, IBasicDataFeed, LibrarySymbolInfo, ResolutionString } from './types';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { BUILTIN_INDICATORS, getIndicatorInstanceName, isJailbreakIndicator } from './indicators/builtinIndicators';
import { clearChartStoreCache, type ChartSettings } from './state/chartState';
import { TealchartWidget } from './TealchartWidget';
import { createInProcessTealscriptWorker } from './test/inProcessTealscriptWorker';
import { installRasterCanvas } from './test/rasterCanvas';
import { fromTvFormat } from './transformer/fromTvFormat';
import { toTvFormat } from './transformer/toTvFormat';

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
/** How a script's worker delivers its answer. */
let answer: ((deliver: () => void) => unknown) | undefined;

interface WidgetInternals {
  _bars: Bar[];
  _tealScriptManager: { scripts: Map<string, { inputValues: Record<string, unknown> }> };
  _getCurrentSettings(): ChartSettings;
  _handleLoadLayout(settings: ChartSettings, warnings: string[], id: string, name: string): void;
  _scheduler: { markDirty(flags: number): void };
  _ui: { chartCore: { renderer: { ctx: CanvasRenderingContext2D } } };
}
const internals = () => widget as unknown as WidgetInternals;
const scriptInputs = (id: string) => internals()._tealScriptManager.scripts.get(id)!.inputValues;

beforeEach(async () => {
  vi.useFakeTimers({ now: NEWEST + HOUR / 2 });
  installRasterCanvas();
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(900);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
  historyPages = 0;
  answer = undefined;
  container = document.createElement('div');
  document.body.append(container);
  widget = new TealchartWidget(container, {
    container,
    symbol: 'BTCUSDT',
    interval: '60' as ResolutionString,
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
    createTealscriptWorker: () => createInProcessTealscriptWorker(answer),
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

/** Save the layout, then open what the store would hand back. */
async function reloadLayout() {
  const saved = fromTvFormat(toTvFormat(internals()._getCurrentSettings(), 'Layout').content).data;
  internals()._handleLoadLayout(saved, [], 'layout-1', 'Layout');
  await settle();
}

/** Each indicator's row in the legends: its name and settings, without the values. */
const legendRows = () =>
  [...container.querySelectorAll<HTMLElement>('[data-indicator-values]')].map((values) => {
    const parts: string[] = [];
    for (let el = values.previousElementSibling; el; el = el.previousElementSibling) parts.unshift(el.textContent!);
    return parts.join(' ').replace(/\s*·\s*/g, ' · ');
  });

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

  study.remove();
  await settle();
  expect(await tallestVolumeBar()).toBeCloseTo(before, 6);
});

// GLYDE-1349: the row has to say which average is which without a reload.
it.each([
  ['a worker', undefined],
  ["the page's own thread", queueMicrotask],
])('names a new indicator with its settings at once, follows a change, and reads the same after a reload: scripts on %s', async (_where, answers) => {
  answer = answers;
  await addIndicator('sma');
  const second = await addIndicator('sma');
  await addIndicator('macd');
  expect(legendRows()).toEqual(['SMA 20', 'SMA 20', 'MACD 12 · 26 · 9']);

  widget.setStudyInputs(second.getId(), { input_Length: 50 });
  await settle();
  const rows = legendRows();
  expect(rows).toEqual(['SMA 20', 'SMA 50', 'MACD 12 · 26 · 9']);

  await reloadLayout();
  expect(legendRows()).toEqual(rows);
});

it('shows which price a CCI reads, and runs with it when only its length changes', async () => {
  const study = await addIndicator('cci');
  expect(legendRows()).toEqual(['Commodity Channel Index 20 · hlc3']);

  widget.setStudyInputs(study.getId(), { input_Source: 'close' });
  await settle();
  widget.setStudyInputs(study.getId(), { input_Length: 50 });
  await settle();
  expect(legendRows()).toEqual(['Commodity Channel Index 50 · close']);
  expect(scriptInputs(study.getId())).toEqual({ input_Length: 50, input_Source: 'close' });
});

it('shows no price in place of a source name', async () => {
  const source = `//@version=6
indicator("Own", overlay=true)
len = input.int(5, "Length")
src = input.source(close, "Source")
plot(ta.sma(src, len))`;
  const added = widget.activeChart().createStudy(source, true, false, {}, {}, { displayName: 'Own' });
  await settle();
  const study = await added;
  expect(study!.getInputs()).toEqual({ input_Length: 5 });
  expect(legendRows()).toEqual(['Own 5']);
});

it('gives every built-in the same name in a reopened layout as when it was added', () => {
  const indicators = BUILTIN_INDICATORS.filter((indicator) => !isJailbreakIndicator(indicator)).map(({ id }, index) => ({
    id: `${id}_${index}`,
    name: getIndicatorInstanceName(id),
    builtinId: id,
    inputs: {},
    isVisible: true,
    createdAt: index,
  }));
  const settings = { ...internals()._getCurrentSettings(), indicators };
  const names = fromTvFormat(toTvFormat(settings, 'Layout').content).data.indicators.map(({ id, name }) => [id, name]);
  expect(new Map(names as [string, string][])).toEqual(new Map(indicators.map(({ id, name }) => [id, name])));
});
