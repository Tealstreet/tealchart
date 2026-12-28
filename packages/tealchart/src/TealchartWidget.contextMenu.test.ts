// @vitest-environment jsdom

import type { BuiltInContextMenuItemProvider } from './interaction/contextMenuItems';
import type { ChartSettings } from './state/chartState';
import type { DatafeedBar, IBasicDataFeed, LibrarySymbolInfo, ResolutionString } from './types';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearChartStoreCache } from './state/chartState';
import { TealchartWidget } from './TealchartWidget';

interface WidgetInternals {
  _builtInContextMenuItems: BuiltInContextMenuItemProvider[];
  _chartStore: { settings: { get(): ChartSettings }; isDirty: { get(): boolean } };
  _handleLoadLayout(settings: ChartSettings, warnings: string[], layoutId: string, layoutName: string): void;
  _ui: {
    options: { onToggleVolume(): void };
    chartCore: {
      contextMenu: HTMLElement | null;
      handleContextMenu(x: number, y: number, price: number, time: number, placement: string): void;
      hasContextMenu(): boolean;
    };
  };
}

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

function mountWidget(options: Partial<ConstructorParameters<typeof TealchartWidget>[1]> = {}) {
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
    ...options,
  });
  return { widget, internals: widget as unknown as WidgetInternals };
}

const TRADING_ROWS = ['Limit Sell…', 'Trailing Stop…', 'Bracket…', 'Add alert'];
const registerHostMenu = (widget: TealchartWidget) =>
  widget.onContextMenu(() => TRADING_ROWS.map((text) => ({ position: 'top', text, click: vi.fn() })));

describe('chart menu (TEAL-1332)', () => {
  beforeEach(() => {
    stubCanvas();
    vi.stubGlobal('devicePixelRatio', 1);
  });
  afterEach(() => {
    clearChartStoreCache();
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
  });

  function openMenu(internals: WidgetInternals, placement: 'default' | 'crosshairButton'): HTMLElement[] {
    const { chartCore } = internals._ui;
    chartCore.handleContextMenu(300, 200, 50_000, 0, placement);
    return Array.from(chartCore.contextMenu?.children ?? []) as HTMLElement[];
  }
  const texts = (rows: HTMLElement[]) => rows.map((row) => row.textContent);

  it.each(['default', 'crosshairButton'] as const)(
    'lists host rows first and the chart rows last (%s)',
    (placement) => {
      const { widget, internals } = mountWidget();
      registerHostMenu(widget);
      expect(texts(openMenu(internals, placement))).toEqual([...TRADING_ROWS, 'Hide Volume']);

      internals._builtInContextMenuItems.push(() => ({ text: 'Another chart row', click: vi.fn() }));
      expect(texts(openMenu(internals, placement))).toEqual([...TRADING_ROWS, 'Hide Volume', 'Another chart row']);
      widget.remove();
    },
  );

  it('toggles volume and saves the setting', () => {
    const { widget, internals } = mountWidget();
    registerHostMenu(widget);
    const saved = () => internals._chartStore.settings.get().showVolume;

    openMenu(internals, 'crosshairButton').at(-1)!.click();
    expect(saved()).toBe(false);
    const reopened = openMenu(internals, 'crosshairButton');
    expect(texts(reopened)).toEqual([...TRADING_ROWS, 'Show Volume']);
    reopened.at(-1)!.click();
    expect(saved()).toBe(true);
    widget.remove();
  });

  it('auto-saves a volume change from the menu and from the top bar', async () => {
    const saveChart = vi.fn(async (_chart: { content: string }) => 'saved');
    const { widget, internals } = mountWidget({
      auto_save_delay: 0.01,
      save_load_adapter: {
        saveChart,
        getChartContent: async () => saveChart.mock.lastCall![0].content,
        getAllCharts: async () => [],
        removeChart: async () => {},
      },
    });
    registerHostMenu(widget);
    const isDirty = () => internals._chartStore.isDirty.get();
    expect(isDirty()).toBe(false);

    openMenu(internals, 'crosshairButton').at(-1)!.click();
    expect(isDirty()).toBe(true);
    await vi.waitFor(() => expect(isDirty()).toBe(false));
    expect(saveChart).toHaveBeenCalledTimes(1);

    internals._ui.options.onToggleVolume();
    expect(isDirty()).toBe(true);
    await vi.waitFor(() => expect(isDirty()).toBe(false));
    expect(saveChart).toHaveBeenCalledTimes(2);
    widget.remove();
  });

  it('leaves the layout clean when volume did not change or a loaded layout set it', () => {
    const { widget, internals } = mountWidget();
    registerHostMenu(widget);
    const { settings, isDirty } = internals._chartStore;

    internals._handleLoadLayout({ ...settings.get(), showVolume: false }, [], 'layout', 'Layout');
    expect(settings.get().showVolume).toBe(false);
    expect(isDirty.get()).toBe(false);

    // The row was opened as "Show Volume"; the layout turned volume on underneath it.
    const showVolume = openMenu(internals, 'default').at(-1)!;
    internals._handleLoadLayout({ ...settings.get(), showVolume: true }, [], 'layout', 'Layout');
    showVolume.click();
    expect(settings.get().showVolume).toBe(true);
    expect(isDirty.get()).toBe(false);
    widget.remove();
  });

  it('adds no menu of its own when the host registered none', () => {
    const { widget, internals } = mountWidget();
    expect(internals._ui.chartCore.hasContextMenu()).toBe(false);
    expect(openMenu(internals, 'default')).toEqual([]);
    registerHostMenu(widget);
    expect(internals._ui.chartCore.hasContextMenu()).toBe(true);
    widget.remove();
  });
});
