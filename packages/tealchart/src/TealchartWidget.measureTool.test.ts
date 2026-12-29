// @vitest-environment jsdom

import type { UserDrawing } from './drawings';
import type { Bar, DatafeedBar, IBasicDataFeed, LibrarySymbolInfo, ResolutionString, TealchartWidgetOptions } from './types';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createUserDrawingState, isUserDrawingLayoutStateEqual } from './drawings';
import { clearChartStoreCache, getChartStore } from './state/chartState';
import { TealchartWidget } from './TealchartWidget';
import { StorageSaveLoadAdapter } from './transformer/storageSaveLoadAdapter';

vi.mock('./drawings', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./drawings')>();
  return { ...actual, isUserDrawingLayoutStateEqual: vi.fn(actual.isUserDrawingLayoutStateEqual) };
});

const paintedTexts: string[] = [];

function stubCanvas(): void {
  const noop = () => {};
  const ctx = {
    canvas: { width: 800, height: 600 },
    font: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    textAlign: 'left',
    textBaseline: 'top',
    globalAlpha: 1,
    lineCap: 'butt',
    save: noop,
    restore: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    stroke: noop,
    fill: noop,
    fillRect: noop,
    clearRect: noop,
    strokeRect: noop,
    fillText: (text: string) => paintedTexts.push(text),
    measureText: (text: string) => ({ width: text.length * 7 }),
    setLineDash: noop,
    arc: noop,
    ellipse: noop,
    clip: noop,
    rect: noop,
    roundRect: noop,
    createLinearGradient: () => ({ addColorStop: noop }),
    getImageData: () => ({ data: new Uint8ClampedArray([0, 0, 0, 0]) }),
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    transform: noop,
    setTransform: noop,
    scale: noop,
    translate: noop,
    rotate: noop,
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  HTMLCanvasElement.prototype.getContext = (() => ctx) as any;
}

function makeBars(count: number): Bar[] {
  const now = Date.now();
  return Array.from({ length: count }, (_, i) => {
    const mid = 50_000 + Math.sin(i / 4) * 400 + i * 6;
    return {
      time: now - (count - i) * 3_600_000,
      open: mid - 20,
      high: mid + 60,
      low: mid - 70,
      close: mid + 25,
      volume: 1,
    };
  });
}

const symbolInfo = {
  name: 'BTCUSDT',
  ticker: 'BTCUSDT',
  description: 'BTCUSDT',
  type: 'crypto',
  session: '24x7',
  timezone: 'Etc/UTC',
  exchange: 'TEST',
  listed_exchange: 'TEST',
  format: 'price',
  minmov: 1,
  pricescale: 100,
  has_intraday: true,
  supported_resolutions: ['60'],
} as unknown as LibrarySymbolInfo;

interface ChartCoreInternals {
  chartContainer: HTMLElement;
  resolveUserDrawingInputPoint(
    x: number,
    y: number,
  ): { paneId: string; anchor: { time: number; price: number } } | null;
}

describe('web measure tool and drawing rail (TEAL-855)', () => {
  let frames = new Map<number, FrameRequestCallback>();
  let nextFrameId = 1;
  function flushFrames(): void {
    for (let i = 0; i < 20 && frames.size > 0; i++) {
      const pending = frames;
      frames = new Map();
      pending.forEach((cb) => cb(performance.now()));
    }
  }

  beforeEach(() => {
    stubCanvas();
    paintedTexts.length = 0;
    frames = new Map();
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      const id = nextFrameId++;
      frames.set(id, cb);
      return id;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
    vi.stubGlobal('devicePixelRatio', 1);
  });

  afterEach(() => {
    clearChartStoreCache();
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
  });

  function mountWidget(options: Partial<TealchartWidgetOptions> = {}) {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const bars = makeBars(120);
    const datafeed = {
      onReady: (cb: (config: object) => void) => cb({ supported_resolutions: ['60'] }),
      searchSymbols: (_input: string, _exchange: string, _type: string, onResult: (items: never[]) => void) =>
        onResult([]),
      resolveSymbol: (symbol: string, onResolve: (info: LibrarySymbolInfo) => void) =>
        onResolve({ ...symbolInfo, name: symbol, ticker: symbol, description: symbol }),
      getBars: (
        _info: LibrarySymbolInfo,
        _resolution: string,
        _params: unknown,
        onResult: (bars: DatafeedBar[], meta: { noData: boolean }) => void,
      ) => onResult(bars, { noData: false }),
      subscribeBars: () => {},
      unsubscribeBars: () => {},
    } as unknown as IBasicDataFeed;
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
    flushFrames();
    const core = (widget as unknown as { _ui: { chartCore: ChartCoreInternals } })._ui.chartCore;
    const plot = core.chartContainer;
    const viewport = () => JSON.stringify((widget as unknown as { _viewport: unknown })._viewport);
    const pointAt = (x: number, y: number) => core.resolveUserDrawingInputPoint(x, y)!;
    return { widget, container, plot, viewport, pointAt };
  }

  function railButton(container: HTMLElement, label: string): HTMLButtonElement {
    const button = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
    if (!button) throw new Error(`no rail button "${label}"`);
    return button;
  }

  function pressed(container: HTMLElement, label: string): string | null {
    return railButton(container, label).getAttribute('aria-pressed');
  }

  function mouse(target: EventTarget, type: string, x: number, y: number, buttons = 0): void {
    target.dispatchEvent(
      new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons }),
    );
  }

  it.each([
    { label: 'Clear all drawings', left: [] },
    { label: 'Hide all drawings', left: [{ id: 'eth', visible: false, locked: false }] },
    { label: 'Lock all drawings', left: [{ id: 'eth', visible: true, locked: true }] },
  ])('"$label" touches only the market on the chart, also after a reload', async ({ label, left }) => {
    const options = {
      chartKey: `rail-${label}`,
      save_load_adapter: new StorageSaveLoadAdapter(localStorage, { namespace: label }),
      auto_save_delay: 0.001,
    };
    const level = (id: string): UserDrawing => ({
      id,
      kind: 'horizontalLine',
      paneId: 'main',
      visible: true,
      locked: false,
      createdAt: 1,
      updatedAt: 1,
      price: 50_000,
      style: { lineColor: '#f5c542', lineWidth: 1, lineStyle: 'solid' },
    });
    const kept = [{ id: 'btc', visible: true, locked: false }];
    const confirm = vi.fn(() => true);
    vi.stubGlobal('confirm', confirm);

    const { widget, container } = mountWidget(options);
    const press = () => railButton(container, label).click();
    widget.setUserDrawingState(createUserDrawingState({ drawings: [level('btc')] }));
    widget.setSymbol('ETHUSDT');
    flushFrames();
    expect(widget.getUserDrawingState().drawings).toEqual([]);
    expect(railButton(container, label).disabled).toBe(true);

    widget.setUserDrawingState(createUserDrawingState({ drawings: [level('eth')] }));
    flushFrames();
    if (label === 'Clear all drawings') {
      confirm.mockReturnValueOnce(false);
      press();
      expect(widget.getUserDrawingState().drawings).toMatchObject([{ id: 'eth' }]);
    }
    press();
    expect(confirm).toHaveBeenCalledTimes(label === 'Clear all drawings' ? 2 : 0);
    expect(widget.getUserDrawingState().drawings).toMatchObject(left);

    widget.setSymbol('BTCUSDT');
    flushFrames();
    expect(widget.getUserDrawingState().drawings).toMatchObject(kept);
    await vi.waitFor(() => expect(getChartStore(options.chartKey).isDirty.get()).toBe(false));
    widget.remove();
    const { layoutId, layoutName } = getChartStore(options.chartKey).currentLayout.get();
    clearChartStoreCache();
    getChartStore(options.chartKey).currentLayout.set({ layoutId, layoutName });
    const reloaded = mountWidget(options).widget;
    await vi.waitFor(() => expect(reloaded.getUserDrawingState().drawings).toMatchObject(kept));
    reloaded.setSymbol('ETHUSDT');
    flushFrames();
    expect(reloaded.getUserDrawingState().drawings).toMatchObject(left);
    reloaded.remove();
  });

  const RULER = 'Measure date and price range';

  describe('placing a long or short position', () => {
    it.each([
      { tool: 'longPosition' as const, first: 180, second: 380 },
      { tool: 'longPosition' as const, first: 380, second: 180 },
      { tool: 'shortPosition' as const, first: 380, second: 180 },
      { tool: 'shortPosition' as const, first: 180, second: 380 },
    ])('never reads as invalid on the way ($tool, levels at $first then $second)', ({ tool, first, second }) => {
      const { widget, plot } = mountWidget();
      widget.setUserDrawingState({ ...widget.getUserDrawingState(), activeTool: tool });
      flushFrames();
      const seen: string[] = [];
      const paint = (act: () => void) => {
        paintedTexts.length = 0;
        act();
        flushFrames();
        seen.push(...paintedTexts);
      };
      const click = (x: number, y: number) => {
        paint(() => mouse(plot, 'mousemove', x, y));
        paint(() => {
          mouse(plot, 'mousedown', x, y, 1);
          mouse(plot, 'mouseup', x, y);
        });
      };

      click(300, 280);
      click(500, first);
      // On the way to the other side of the entry.
      paint(() => mouse(plot, 'mousemove', 500, first + Math.sign(280 - first) * 20));
      expect(seen.some((text) => text.startsWith('Reward '))).toBe(true);
      expect(seen.filter((text) => text.startsWith('Invalid'))).toEqual([]);

      click(500, second);
      expect(widget.getUserDrawingState().drawings).toHaveLength(1);
      expect(paintedTexts.some((text) => text.startsWith('Reward +'))).toBe(true);
      expect(paintedTexts.some((text) => text.startsWith('Risk -'))).toBe(true);
      expect(paintedTexts.filter((text) => text.startsWith('Invalid'))).toEqual([]);
      widget.remove();
    });
  });

  describe('drawing rail toggles', () => {
    it('presses the ruler on its own click and releases it on the next', () => {
      const { widget, container } = mountWidget();
      expect(pressed(container, RULER)).toBe('false');

      railButton(container, RULER).click();
      flushFrames();
      expect(widget.getUserDrawingMeasureMode()).toBe('on');
      expect(pressed(container, RULER)).toBe('true');

      railButton(container, RULER).click();
      flushFrames();
      expect(widget.getUserDrawingMeasureMode()).toBe('off');
      expect(pressed(container, RULER)).toBe('false');
      widget.remove();
    });

    it('turns magnet and keep-drawing on and back off from their own buttons', () => {
      const { widget, container } = mountWidget();

      railButton(container, 'Magnet snap off').click();
      flushFrames();
      expect(widget.getUserDrawingMagnetMode()).toBe('strong');
      expect(pressed(container, 'Magnet snap on')).toBe('true');
      railButton(container, 'Magnet snap on').click();
      flushFrames();
      expect(widget.getUserDrawingMagnetMode()).toBe('off');
      expect(pressed(container, 'Magnet snap off')).toBe('false');

      railButton(container, 'Keep drawing mode off').click();
      flushFrames();
      expect(pressed(container, 'Keep drawing mode on')).toBe('true');
      railButton(container, 'Keep drawing mode on').click();
      flushFrames();
      expect(pressed(container, 'Keep drawing mode off')).toBe('false');
      widget.remove();
    });

    it('reflects lock all and hide all after their own clicks', () => {
      const { widget, container } = mountWidget();
      widget.addUserDrawing({
        id: 'line',
        kind: 'horizontalLine',
        paneId: 'main',
        visible: true,
        locked: false,
        createdAt: 1,
        updatedAt: 1,
        style: { lineColor: '#f5c542', lineWidth: 1, lineStyle: 'solid' },
        price: 50_000,
      });
      flushFrames();

      railButton(container, 'Lock all drawings').click();
      flushFrames();
      expect(pressed(container, 'Unlock all drawings')).toBe('true');
      railButton(container, 'Unlock all drawings').click();
      flushFrames();
      expect(pressed(container, 'Lock all drawings')).toBe('false');

      railButton(container, 'Hide all drawings').click();
      flushFrames();
      expect(pressed(container, 'Show all drawings')).toBe('true');
      railButton(container, 'Show all drawings').click();
      flushFrames();
      expect(pressed(container, 'Hide all drawings')).toBe('false');
      widget.remove();
    });

    it('leaves measure mode from the Cursor, which is not pressed while the ruler is', () => {
      const { widget, container } = mountWidget();
      railButton(container, RULER).click();
      flushFrames();
      expect(pressed(container, 'Cursor drawing tools')).toBe('false');

      railButton(container, 'Cursor drawing tools').click();
      container
        .querySelector<HTMLButtonElement>('#tealchart-drawing-tools-cursor button[aria-label="Select"]')!
        .click();
      flushFrames();
      expect(widget.getUserDrawingMeasureMode()).toBe('off');
      expect(pressed(container, RULER)).toBe('false');
      expect(pressed(container, 'Cursor drawing tools')).toBe('true');

      widget.setUserDrawingMeasureMode('on');
      widget.setActiveUserDrawingTool('select');
      flushFrames();
      expect(widget.getUserDrawingMeasureMode()).toBe('off');
      expect(pressed(container, RULER)).toBe('false');
      widget.remove();
    });

    it('follows measure mode set through the API, and the next click acts on that state', () => {
      const { widget, container } = mountWidget();
      widget.setUserDrawingMeasureMode('on');
      flushFrames();
      expect(pressed(container, RULER)).toBe('true');

      railButton(container, RULER).click();
      flushFrames();
      expect(widget.getUserDrawingMeasureMode()).toBe('off');
      expect(pressed(container, RULER)).toBe('false');
      widget.remove();
    });
  });

  describe('measuring on the plot', () => {
    function armRuler(container: HTMLElement): void {
      railButton(container, RULER).click();
      flushFrames();
    }

    it('measures a drag instead of panning, follows the pointer, and keeps the result after release', () => {
      const { widget, container, plot, viewport, pointAt } = mountWidget();
      armRuler(container);
      const before = viewport();

      mouse(plot, 'mousedown', 300, 300, 1);
      flushFrames();
      mouse(plot, 'mousemove', 340, 280, 1);
      flushFrames();
      mouse(plot, 'mousemove', 420, 220, 1);
      flushFrames();
      mouse(plot, 'mousemove', 500, 180, 1);
      flushFrames();
      expect(widget.getUserDrawingState().measure?.anchors).toEqual([
        pointAt(300, 300).anchor,
        pointAt(500, 180).anchor,
      ]);

      mouse(plot, 'mouseup', 500, 180);
      flushFrames();
      expect(viewport()).toBe(before);
      const measure = widget.getUserDrawingState().measure;
      expect(measure?.anchors).toEqual([pointAt(300, 300).anchor, pointAt(500, 180).anchor]);
      expect(measure?.finished).toBe(true);

      // A finished measurement no longer follows the pointer.
      mouse(plot, 'mousemove', 200, 400);
      flushFrames();
      expect(widget.getUserDrawingState().measure?.anchors[1]).toEqual(pointAt(500, 180).anchor);
      widget.remove();
    });

    it('finishes a drag released before its last move frame at the release point', () => {
      const { widget, container, plot, pointAt } = mountWidget();
      armRuler(container);

      mouse(plot, 'mousedown', 300, 300, 1);
      flushFrames();
      mouse(plot, 'mousemove', 340, 280, 1);
      flushFrames();
      mouse(plot, 'mousemove', 500, 180, 1);
      mouse(plot, 'mouseup', 500, 180);
      flushFrames();

      const measure = widget.getUserDrawingState().measure;
      expect(measure?.anchors).toEqual([pointAt(300, 300).anchor, pointAt(500, 180).anchor]);
      expect(measure?.finished).toBe(true);
      widget.remove();
    });

    it('measures click, move, click, and a further click ends it', () => {
      const { widget, container, plot, viewport, pointAt } = mountWidget();
      armRuler(container);
      const before = viewport();

      mouse(plot, 'mousedown', 300, 300, 1);
      mouse(plot, 'mouseup', 300, 300);
      flushFrames();
      expect(widget.getUserDrawingState().measure?.anchors[0]).toEqual(pointAt(300, 300).anchor);

      mouse(plot, 'mousemove', 450, 200);
      flushFrames();
      expect(widget.getUserDrawingState().measure?.anchors[1]).toEqual(pointAt(450, 200).anchor);
      expect(widget.getUserDrawingState().measure?.finished).not.toBe(true);

      mouse(plot, 'mousedown', 500, 180, 1);
      mouse(plot, 'mouseup', 500, 180);
      flushFrames();
      const measure = widget.getUserDrawingState().measure;
      expect(measure?.anchors).toEqual([pointAt(300, 300).anchor, pointAt(500, 180).anchor]);
      expect(measure?.finished).toBe(true);
      expect(viewport()).toBe(before);

      mouse(plot, 'mousedown', 200, 400, 1);
      mouse(plot, 'mouseup', 200, 400);
      flushFrames();
      expect(widget.getUserDrawingState().measure ?? null).toBeNull();
      expect(widget.getUserDrawingMeasureMode()).toBe('off');
      expect(pressed(container, RULER)).toBe('false');
      widget.remove();
    });

    it('paints the change signed from where the measurement started', () => {
      const { widget, container, plot, pointAt } = mountWidget();
      armRuler(container);

      mouse(plot, 'mousedown', 500, 180, 1);
      flushFrames();
      mouse(plot, 'mousemove', 300, 300, 1);
      flushFrames();
      mouse(plot, 'mouseup', 300, 300);
      flushFrames();

      const start = pointAt(500, 180).anchor;
      const end = pointAt(300, 300).anchor;
      expect(end.price).toBeLessThan(start.price);
      expect(end.time).toBeLessThan(start.time);
      const change = end.price - start.price;
      const loadedBars = (widget as unknown as { _bars: Bar[] })._bars;
      const barsBack = loadedBars.filter((bar) => bar.time >= end.time && bar.time <= start.time).length;
      expect(paintedTexts).toContain(`${change.toFixed(2)} (${((change / start.price) * 100).toFixed(2)}%)`);
      expect(paintedTexts.some((text) => text.startsWith(`-${barsBack} bars, `))).toBe(true);
      expect(paintedTexts.some((text) => text.startsWith('+'))).toBe(false);
      widget.remove();
    });

    it('does not compare the saved layout on each measure move', () => {
      const { widget, container, plot } = mountWidget();
      armRuler(container);
      mouse(plot, 'mousedown', 300, 300, 1);
      mouse(plot, 'mouseup', 300, 300);
      flushFrames();
      vi.mocked(isUserDrawingLayoutStateEqual).mockClear();

      for (const x of [340, 380, 420]) {
        mouse(plot, 'mousemove', x, 250);
        flushFrames();
      }
      expect(widget.getUserDrawingState().measure?.finished).not.toBe(true);
      expect(isUserDrawingLayoutStateEqual).not.toHaveBeenCalled();
      widget.remove();
    });

    it('keeps the crosshair over an unlocked drawing while the ruler is on', () => {
      const { widget, container, plot, pointAt } = mountWidget();
      widget.addUserDrawing({
        id: 'line',
        kind: 'horizontalLine',
        paneId: 'main',
        visible: true,
        locked: false,
        createdAt: 1,
        updatedAt: 1,
        style: { lineColor: '#f5c542', lineWidth: 1, lineStyle: 'solid' },
        price: pointAt(300, 300).anchor.price,
      });
      flushFrames();
      container.dispatchEvent(new MouseEvent('mouseenter'));
      mouse(plot, 'mousemove', 300, 300);
      flushFrames();
      expect(plot.style.cursor).toBe('pointer');

      armRuler(container);
      mouse(plot, 'mousemove', 302, 300);
      flushFrames();
      expect(plot.style.cursor).toBe('crosshair');
      widget.remove();
    });

    it('Escape on the focused element ends measuring after the ruler was clicked', () => {
      const { widget, container, plot } = mountWidget();
      container.dispatchEvent(new MouseEvent('mouseenter'));
      const ruler = railButton(container, RULER);
      ruler.focus();
      expect(document.activeElement).toBe(ruler);
      ruler.click();
      flushFrames();
      mouse(plot, 'mousedown', 300, 300, 1);
      mouse(plot, 'mouseup', 300, 300);
      flushFrames();
      expect(widget.getUserDrawingState().measure).toBeTruthy();

      // The rail re-render detaches the clicked button, so focus is no longer on an app control.
      const focused = document.activeElement ?? document.body;
      expect(focused.closest('button')).toBeNull();
      focused.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      flushFrames();
      expect(widget.getUserDrawingState().measure ?? null).toBeNull();
      expect(widget.getUserDrawingMeasureMode()).toBe('off');
      widget.remove();
    });

    it('Escape ends a measurement and the measure mode', () => {
      const { widget, container, plot } = mountWidget();
      armRuler(container);
      container.dispatchEvent(new MouseEvent('mouseenter'));
      mouse(plot, 'mousedown', 300, 300, 1);
      mouse(plot, 'mouseup', 300, 300);
      flushFrames();
      expect(widget.getUserDrawingState().measure).toBeTruthy();

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      flushFrames();
      expect(widget.getUserDrawingState().measure ?? null).toBeNull();
      expect(widget.getUserDrawingMeasureMode()).toBe('off');
      expect(pressed(container, RULER)).toBe('false');
      widget.remove();
    });
  });
});
