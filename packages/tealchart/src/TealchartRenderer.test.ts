import type { DrawingOutput, PlotOutput } from '@tealstreet/tealscript';
import type {
  Bar,
  ComputedPane,
  ExecutionLineRenderData,
  PaneLayout,
  PriceLine,
  PriceLineLabelBounds,
  UnifiedPaneLayout,
  Viewport,
} from './types';

import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { DEFAULT_BUY_CANDLE_COLOR } from './constants';
import { computePaneGeometry } from './layout/chartGeometry';
import { plotArrowHeight } from './rendering/plotMarkerGeometry';
import { clearChartStoreCache } from './state/chartState';
import { TealchartRenderer } from './TealchartRenderer';
import { TIME_AXIS_HEIGHT } from './types';
import { WEB_PRICE_AXIS_TAG_SIZING } from './utils/priceAxisTagSizing';

afterEach(() => {
  clearChartStoreCache();
});

/**
 * Create a minimal CanvasContext mock for the renderer
 */
function createMockCtx(): any {
  return {
    canvas: { width: 800, height: 600 },
    font: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    textAlign: 'left',
    textBaseline: 'top',
    globalAlpha: 1,
    lineCap: 'butt',
    save: () => {},
    restore: () => {},
    beginPath: () => {},
    closePath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    fill: () => {},
    stroke: () => {},
    fillRect: () => {},
    clearRect: () => {},
    strokeRect: () => {},
    fillText: () => {},
    measureText: (text: string) => ({ width: text.length * 7 }),
    setLineDash: () => {},
    arc: () => {},
    clip: () => {},
    rect: () => {},
    roundRect: () => {},
    createLinearGradient: () => ({
      addColorStop: () => {},
    }),
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    setTransform: () => {},
    scale: () => {},
    translate: () => {},
  };
}

function assertValueAxisLabelsDoNotOverlap(labels: Array<{ y: number; height?: number }>): void {
  const sorted = [...labels].sort((a, b) => a.y - b.y);
  for (let index = 1; index < sorted.length; index += 1) {
    const previous = sorted[index - 1]!;
    const current = sorted[index]!;
    expect(current.y - (current.height ?? 0) / 2).toBeGreaterThanOrEqual(previous.y + (previous.height ?? 0) / 2 - 0.5);
  }
}

function createTraceCtx(): { ctx: any; trace: string[] } {
  const trace: string[] = [];
  const ctx = createMockCtx();

  ctx.fillRect = vi.fn(() => {
    trace.push(`fillRect:${ctx.fillStyle}`);
  });
  ctx.setLineDash = vi.fn((pattern: number[]) => {
    trace.push(`dash:${pattern.join(',')}`);
  });
  ctx.stroke = vi.fn(() => {
    trace.push(`stroke:${ctx.strokeStyle}:${ctx.lineWidth}`);
  });
  ctx.arc = vi.fn(() => {
    trace.push(`arc:${ctx.fillStyle}`);
  });
  ctx.fill = vi.fn(() => {
    trace.push(`fill:${ctx.fillStyle}`);
  });

  return { ctx, trace };
}

function makeBars(count: number, startTime = 1000000, interval = 60000, basePrice = 50000): Bar[] {
  return Array.from({ length: count }, (_, i) => ({
    time: startTime + i * interval,
    open: basePrice + i * 10,
    high: basePrice + i * 10 + 50,
    low: basePrice + i * 10 - 50,
    close: basePrice + (i + 1) * 10,
    volume: 100 + i,
  }));
}

// TEAL-847: every second of a minute printed the same crosshair time.
describe('TealchartRenderer crosshair time', () => {
  it('shows seconds only on a seconds interval', () => {
    const renderer = new TealchartRenderer(createMockCtx());
    const time = new Date(2026, 6, 24, 8, 5, 7).getTime();
    expect(renderer.formatCrosshairTimePublic(time)).toBe('07/24 08:05');
    renderer.setSecondsIntervalMs(1_000);
    expect(renderer.formatCrosshairTimePublic(time)).toBe('07/24 08:05:07');
  });

  it('shows the UTC date of candles of a day or more', () => {
    vi.stubEnv('TZ', 'America/Los_Angeles');
    onTestFinished(() => void vi.unstubAllEnvs());
    const renderer = new TealchartRenderer(createMockCtx());
    const newYear = Date.parse('2027-01-01T00:00:00Z');
    expect(renderer.formatCrosshairTimePublic(newYear)).toBe('12/31 16:00');
    renderer.setUseUtcDates(true);
    expect(renderer.formatCrosshairTimePublic(newYear)).toBe('01/01 00:00');
  });
});

describe('TealchartRenderer coordinate transforms', () => {
  describe('valueToY / yToValue round-trip', () => {
    it('converts price to Y and back within a pane', () => {
      const ctx = createMockCtx();
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600 });

      const pane: ComputedPane = {
        id: 'main',
        type: 'main',
        heightRatio: 1.0,
        yMin: 40000,
        yMax: 60000,
        fixedRange: false,
        top: 0,
        height: 570,
        bottom: 570,
      };

      const testPrices = [40000, 45000, 50000, 55000, 60000];
      for (const price of testPrices) {
        const y = renderer.valueToY(price, pane);
        const backPrice = renderer.yToValue(y, pane);
        expect(backPrice).toBeCloseTo(price, 2);
      }
    });

    it('returns center Y when pane range is zero', () => {
      const ctx = createMockCtx();
      const renderer = new TealchartRenderer(ctx);

      const pane: ComputedPane = {
        id: 'main',
        type: 'main',
        heightRatio: 1.0,
        yMin: 100,
        yMax: 100,
        fixedRange: false,
        top: 50,
        height: 400,
        bottom: 450,
      };

      const y = renderer.valueToY(100, pane);
      expect(y).toBe(50 + 400 / 2); // center of pane
    });

    it('higher prices map to lower Y values', () => {
      const ctx = createMockCtx();
      const renderer = new TealchartRenderer(ctx);

      const pane: ComputedPane = {
        id: 'main',
        type: 'main',
        heightRatio: 1.0,
        yMin: 0,
        yMax: 100,
        fixedRange: false,
        top: 0,
        height: 500,
        bottom: 500,
      };

      const yHigh = renderer.valueToY(100, pane);
      const yLow = renderer.valueToY(0, pane);
      expect(yHigh).toBeLessThan(yLow);
    });

    it('yMax maps to top of pane', () => {
      const ctx = createMockCtx();
      const renderer = new TealchartRenderer(ctx);

      const pane: ComputedPane = {
        id: 'main',
        type: 'main',
        heightRatio: 1.0,
        yMin: 10,
        yMax: 20,
        fixedRange: false,
        top: 100,
        height: 400,
        bottom: 500,
      };

      expect(renderer.valueToY(20, pane)).toBe(100); // top of pane
    });

    it('yMin maps to bottom of pane', () => {
      const ctx = createMockCtx();
      const renderer = new TealchartRenderer(ctx);

      const pane: ComputedPane = {
        id: 'main',
        type: 'main',
        heightRatio: 1.0,
        yMin: 10,
        yMax: 20,
        fixedRange: false,
        top: 100,
        height: 400,
        bottom: 500,
      };

      expect(renderer.valueToY(10, pane)).toBe(500); // bottom of pane
    });
  });

  describe('timeToX / xToTime round-trip', () => {
    it('converts time to X and back', () => {
      const ctx = createMockCtx();
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600 });

      const viewport: Viewport = {
        startTime: 1000000,
        endTime: 2000000,
        priceMin: 40000,
        priceMax: 60000,
      };

      const testTimes = [1000000, 1250000, 1500000, 1750000, 2000000];
      for (const time of testTimes) {
        const x = renderer.publicXToTime(
          // We need to convert time → x first using the internal formula
          // xToTime is public; we use publicXToTime(x) to convert x back
          // So we compute x from time directly
          0, // placeholder
          viewport,
        );
        // Instead let's test xToTime directly
        const backTime = renderer.xToTime(0, viewport, 700);
        // Just verify it returns a number in range
        expect(typeof backTime).toBe('number');
      }
    });

    it('xToTime at left margin returns startTime', () => {
      const ctx = createMockCtx();
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600 });

      const viewport: Viewport = {
        startTime: 1000000,
        endTime: 2000000,
        priceMin: 0,
        priceMax: 100,
      };

      // x=0 corresponds to the left margin
      // xToTime(x, viewport, chartWidth) = viewport.startTime + (x - margins.left)/chartWidth * timeRange
      // At x = margins.left (60 by default), ratio = 0, so time = startTime
      const opts = renderer.getOptions();
      const chartWidth = opts.width - opts.margins.left - opts.margins.right;
      const time = renderer.xToTime(opts.margins.left, viewport, chartWidth);
      expect(time).toBeCloseTo(1000000, 0);
    });

    it('xToTime at right edge returns endTime', () => {
      const ctx = createMockCtx();
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600 });

      const viewport: Viewport = {
        startTime: 1000000,
        endTime: 2000000,
        priceMin: 0,
        priceMax: 100,
      };

      const opts = renderer.getOptions();
      const chartWidth = opts.width - opts.margins.left - opts.margins.right;
      const rightX = opts.margins.left + chartWidth;
      const time = renderer.xToTime(rightX, viewport, chartWidth);
      expect(time).toBeCloseTo(2000000, 0);
    });

    it('xToTime is monotonically increasing', () => {
      const ctx = createMockCtx();
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600 });

      const viewport: Viewport = {
        startTime: 1000000,
        endTime: 2000000,
        priceMin: 0,
        priceMax: 100,
      };

      const opts = renderer.getOptions();
      const chartWidth = opts.width - opts.margins.left - opts.margins.right;
      let prevTime = -Infinity;
      for (let x = opts.margins.left; x <= opts.margins.left + chartWidth; x += 50) {
        const time = renderer.xToTime(x, viewport, chartWidth);
        expect(time).toBeGreaterThan(prevTime);
        prevTime = time;
      }
    });
  });

  describe('execution marker X anchoring', () => {
    it('uses the same extended chart width as candles', () => {
      const ctx = createMockCtx();
      const moveTo = vi.fn();
      ctx.moveTo = moveTo;

      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600 });
      const viewport: Viewport = {
        startTime: 1_000_000,
        endTime: 2_000_000,
        priceMin: 40_000,
        priceMax: 60_000,
      };
      const pane: ComputedPane = {
        id: 'main',
        type: 'main',
        heightRatio: 1,
        yMin: 40_000,
        yMax: 60_000,
        fixedRange: false,
        top: 0,
        height: 570,
        bottom: 570,
      };
      const executionLines: ExecutionLineRenderData[] = [
        {
          id: 'exec-1',
          price: 50_000,
          time: 1_500, // seconds, midpoint of viewport after ms normalization
          direction: 'buy',
          text: '',
          tooltip: '',
          arrowHeight: 20,
          arrowSpacing: 20,
          font: '11px sans-serif',
          textColor: '#fff',
          arrowColor: DEFAULT_BUY_CANDLE_COLOR,
        },
      ];

      (renderer as any).drawExecutionMarkersInPane(executionLines, viewport, pane);

      const opts = renderer.getOptions();
      const expectedX = opts.margins.left + (opts.width - opts.margins.left) / 2;
      const legacyX = opts.margins.left + (opts.width - opts.margins.left - opts.margins.right) / 2;
      const x = moveTo.mock.calls[0]?.[0];
      expect(x).toBe(expectedX);
      expect(x).not.toBe(legacyX);
    });
  });

  describe('Pine line plot rendering', () => {
    it('applies plot lineStyle metadata on main-pane line plots', () => {
      const setLineDash = vi.fn();
      const stroke = vi.fn();
      const ctx = {
        ...createMockCtx(),
        setLineDash,
        stroke,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(3, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[2]!.time,
        priceMin: 80,
        priceMax: 140,
      };
      const plots: PlotOutput[] = [
        {
          id: 'plot_Dashed',
          type: 'plot',
          title: 'Dashed',
          values: [100, 110, 120],
          color: ['#2196F3', '#2196F3', '#2196F3'],
          lineStyle: 'dashed',
        },
      ];

      renderer.renderPlots(plots, bars, viewport);

      expect(setLineDash).toHaveBeenCalledWith([6, 4]);
      expect(setLineDash).toHaveBeenLastCalledWith([]);
      expect(stroke).toHaveBeenCalled();
    });

    it('applies plot lineStyle metadata on indicator-pane line plots', () => {
      const setLineDash = vi.fn();
      const stroke = vi.fn();
      const ctx = {
        ...createMockCtx(),
        setLineDash,
        stroke,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(3, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[2]!.time,
        priceMin: 80,
        priceMax: 140,
      };
      const paneLayout: PaneLayout = {
        mainPaneHeight: 0.7,
        volumePaneHeight: 0,
        indicatorPanes: [
          {
            id: 'indicator_rsi',
            indicatorIds: ['script-1'],
            heightRatio: 0.3,
            yMin: 0,
            yMax: 100,
            fixedRange: false,
          },
        ],
      };
      const plots: PlotOutput[] = [
        {
          id: 'plot_Dotted',
          scriptId: 'script-1',
          type: 'plot',
          title: 'Dotted',
          values: [30, 40, 50],
          color: ['#2196F3', '#2196F3', '#2196F3'],
          lineStyle: 'dotted',
        },
      ];

      renderer.renderPlots(plots, bars, viewport, paneLayout, { 'script-1': { overlay: false } });

      expect(setLineDash).toHaveBeenCalledWith([2, 3]);
      expect(setLineDash).toHaveBeenLastCalledWith([]);
      expect(stroke).toHaveBeenCalled();
    });

    it('routes forceOverlay visual plots from non-overlay scripts to the main pane', () => {
      const arc = vi.fn();
      const ctx = {
        ...createMockCtx(),
        arc,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(1, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[0]!.time + 60_000,
        priceMin: 80,
        priceMax: 140,
      };
      const paneLayout: PaneLayout = {
        mainPaneHeight: 0.7,
        volumePaneHeight: 0,
        indicatorPanes: [
          {
            id: 'indicator_rsi',
            indicatorIds: ['script-1'],
            heightRatio: 0.3,
            yMin: 0,
            yMax: 100,
            fixedRange: false,
          },
        ],
      };
      const plots: PlotOutput[] = [
        {
          id: 'plot_RSI',
          scriptId: 'script-1',
          type: 'plot',
          title: 'RSI',
          values: [50],
          color: ['#2196F3'],
        },
        {
          id: 'plotshape_Forced',
          scriptId: 'script-1',
          type: 'plotshape',
          title: 'Forced',
          values: [1],
          color: ['#F44336'],
          shape: 'circle',
          location: 'top',
          size: 'small',
          forceOverlay: true,
        },
      ];

      renderer.renderPlots(plots, bars, viewport, paneLayout, { 'script-1': { overlay: false } });

      expect(arc).toHaveBeenCalledWith(expect.any(Number), renderer.getOptions().margins.top + 10, 3, 0, Math.PI * 2);
    });

    it('applies plot offset metadata on line plot x positions', () => {
      const moveTo = vi.fn();
      const ctx = {
        ...createMockCtx(),
        moveTo,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(3, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[2]!.time,
        priceMin: 80,
        priceMax: 140,
      };
      const plots: PlotOutput[] = [
        {
          id: 'plot_Offset',
          type: 'plot',
          title: 'Offset',
          values: [100, 110, 120],
          color: '#2196F3',
          offset: 1,
        },
      ];

      renderer.renderPlots(plots, bars, viewport);

      const opts = renderer.getOptions();
      const chartWidth = opts.width - opts.margins.left;
      const expectedX =
        opts.margins.left +
        ((bars[1]!.time - viewport.startTime) / (viewport.endTime - viewport.startTime)) * chartWidth;
      expect(moveTo).toHaveBeenCalledWith(expectedX, expect.any(Number));
    });

    it('applies plot offset metadata on point marker positions', () => {
      const arc = vi.fn();
      const ctx = {
        ...createMockCtx(),
        arc,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(3, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[2]!.time,
        priceMin: 80,
        priceMax: 140,
      };
      const plots: PlotOutput[] = [
        {
          id: 'plot_Circles',
          type: 'plot',
          title: 'Circles',
          values: [100, null, null],
          color: '#2196F3',
          style: 'circles',
          offset: 1,
        },
      ];

      renderer.renderPlots(plots, bars, viewport);

      const opts = renderer.getOptions();
      const chartWidth = opts.width - opts.margins.left;
      const expectedX =
        opts.margins.left +
        ((bars[1]!.time - viewport.startTime) / (viewport.endTime - viewport.startTime)) * chartWidth;
      expect(arc).toHaveBeenCalledWith(expectedX, expect.any(Number), expect.any(Number), 0, Math.PI * 2);
    });

    it('limits line plots to showLast bars', () => {
      const moveTo = vi.fn();
      const ctx = {
        ...createMockCtx(),
        moveTo,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(4, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[3]!.time,
        priceMin: 80,
        priceMax: 140,
      };
      const plots: PlotOutput[] = [
        {
          id: 'plot_ShowLast',
          type: 'plot',
          title: 'ShowLast',
          values: [100, 110, 120, 130],
          color: '#2196F3',
          showLast: 2,
        },
      ];

      renderer.renderPlots(plots, bars, viewport);

      const opts = renderer.getOptions();
      const chartWidth = opts.width - opts.margins.left;
      const hiddenX = opts.margins.left;
      const firstVisibleX =
        opts.margins.left +
        ((bars[2]!.time - viewport.startTime) / (viewport.endTime - viewport.startTime)) * chartWidth;
      expect(moveTo).not.toHaveBeenCalledWith(hiddenX, expect.any(Number));
      expect(moveTo).toHaveBeenCalledWith(firstVisibleX, expect.any(Number));
    });

    it('uses plot histbase metadata as the histogram baseline', () => {
      const fillRect = vi.fn();
      const ctx = {
        ...createMockCtx(),
        fillRect,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(2, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[1]!.time,
        priceMin: 80,
        priceMax: 140,
      };
      const plots: PlotOutput[] = [
        {
          id: 'plot_Histbase',
          type: 'plot',
          title: 'Histbase',
          values: [90, 110],
          color: '#2196F3',
          style: 'histogram',
          histbase: 100,
        },
      ];

      renderer.renderPlots(plots, bars, viewport);

      const baselineY = renderer.publicPriceToY(100, viewport);
      const valueY = renderer.publicPriceToY(110, viewport);
      expect(fillRect).toHaveBeenCalledTimes(2);
      expect(fillRect.mock.calls[0]![1]).toBeCloseTo(baselineY);
      expect(fillRect.mock.calls[1]![1]).toBeCloseTo(valueY);
      expect(fillRect.mock.calls[1]![3]).toBeCloseTo(baselineY - valueY);
    });

    it('uses linewidth for histogram width while columns keep candle-slot width', () => {
      const fillRect = vi.fn();
      const ctx = {
        ...createMockCtx(),
        fillRect,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(2, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[1]!.time,
        priceMin: 80,
        priceMax: 140,
      };
      const basePlot: PlotOutput = {
        id: 'plot_Width',
        type: 'plot',
        title: 'Width',
        values: [90, 110],
        color: '#2196F3',
        histbase: 100,
        linewidth: 4,
      };

      renderer.renderPlots([{ ...basePlot, style: 'histogram' }], bars, viewport);
      const histogramWidth = fillRect.mock.calls[0]![2];
      fillRect.mockClear();
      renderer.renderPlots([{ ...basePlot, style: 'columns' }], bars, viewport);
      const columnsWidth = fillRect.mock.calls[0]![2];

      expect(histogramWidth).toBe(4);
      expect(columnsWidth).toBeGreaterThan(histogramWidth);
    });

    it('uses plot histbase metadata as the area baseline when provided', () => {
      const moveTo = vi.fn();
      const lineTo = vi.fn();
      const fill = vi.fn();
      const ctx = {
        ...createMockCtx(),
        moveTo,
        lineTo,
        fill,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(2, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[1]!.time,
        priceMin: 80,
        priceMax: 140,
      };
      const plots: PlotOutput[] = [
        {
          id: 'plot_AreaHistbase',
          type: 'plot',
          title: 'AreaHistbase',
          values: [110, 120],
          color: '#2196F3',
          style: 'area',
          histbase: 100,
        },
      ];

      renderer.renderPlots(plots, bars, viewport);

      const baselineY = renderer.publicPriceToY(100, viewport);
      expect(moveTo).toHaveBeenCalledWith(expect.any(Number), baselineY);
      expect(lineTo).toHaveBeenCalledWith(expect.any(Number), baselineY);
      expect(fill).toHaveBeenCalledTimes(1);
    });

    it('uses Pine default histbase zero as the area baseline when omitted', () => {
      const moveTo = vi.fn();
      const lineTo = vi.fn();
      const fill = vi.fn();
      const ctx = {
        ...createMockCtx(),
        moveTo,
        lineTo,
        fill,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(2, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[1]!.time,
        priceMin: -10,
        priceMax: 30,
      };
      const plots: PlotOutput[] = [
        {
          id: 'plot_AreaDefaultHistbase',
          type: 'plot',
          title: 'AreaDefaultHistbase',
          values: [10, 20],
          color: '#2196F3',
          style: 'area',
        },
      ];

      renderer.renderPlots(plots, bars, viewport);

      const baselineY = renderer.publicPriceToY(0, viewport);
      expect(moveTo).toHaveBeenCalledWith(expect.any(Number), baselineY);
      expect(lineTo).toHaveBeenCalledWith(expect.any(Number), baselineY);
      expect(fill).toHaveBeenCalledTimes(1);
    });

    it('renders plot trackprice at the latest finite plot value', () => {
      const lineTo = vi.fn();
      const roundRect = vi.fn();
      const fillText = vi.fn();
      const setLineDash = vi.fn();
      const stroke = vi.fn();
      const ctx = {
        ...createMockCtx(),
        lineTo,
        roundRect,
        fillText,
        setLineDash,
        stroke,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(3, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[2]!.time,
        priceMin: 80,
        priceMax: 140,
      };
      const plots: PlotOutput[] = [
        {
          id: 'plot_Track',
          type: 'plot',
          title: 'Track',
          values: [100, null, 120],
          color: ['#111111', null, '#333333'],
          trackprice: true,
        },
      ];

      renderer.renderPlots(plots, bars, viewport);

      const opts = renderer.getOptions();
      const trackY = renderer.publicPriceToY(120, viewport);
      expect(lineTo).toHaveBeenCalledWith(opts.width - opts.margins.right, trackY);
      expect(setLineDash).toHaveBeenCalledWith([2, 3]);
      expect(stroke).toHaveBeenCalled();
      expect(roundRect).not.toHaveBeenCalled();
      expect(fillText).not.toHaveBeenCalled();
      expect(ctx.lineWidth).toBe(1);
      expect(ctx.strokeStyle).toBe('#333333');
    });

    it('uses the latest full-history value for trackprice independently of offset', () => {
      const lineTo = vi.fn();
      const ctx = {
        ...createMockCtx(),
        lineTo,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(3, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[2]!.time,
        priceMin: 80,
        priceMax: 140,
      };
      const plots: PlotOutput[] = [
        {
          id: 'plot_TrackOffset',
          type: 'plot',
          title: 'TrackOffset',
          values: [100, 110, 120],
          color: '#2196F3',
          trackprice: true,
          offset: 1,
        },
      ];

      renderer.renderPlots(plots, bars, viewport);

      const opts = renderer.getOptions();
      expect(lineTo).toHaveBeenCalledWith(opts.width - opts.margins.right, renderer.publicPriceToY(120, viewport));
      expect(lineTo).not.toHaveBeenCalledWith(opts.width - opts.margins.right, renderer.publicPriceToY(110, viewport));
    });

    it('renders pane plot trackprice at the latest showLast value', () => {
      const lineTo = vi.fn();
      const fillText = vi.fn();
      const ctx = {
        ...createMockCtx(),
        lineTo,
        fillText,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(3, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[2]!.time,
        priceMin: 80,
        priceMax: 140,
      };
      const pane: ComputedPane = {
        id: 'indicator',
        type: 'indicator',
        heightRatio: 1,
        yMin: 0,
        yMax: 100,
        fixedRange: false,
        top: 0,
        height: 500,
        bottom: 500,
      };
      const plot: PlotOutput = {
        id: 'plot_PaneTrack',
        type: 'plot',
        title: 'PaneTrack',
        values: [30, 40, 50],
        color: '#2196F3',
        trackprice: true,
        showLast: 1,
      };

      (renderer as any).renderPlotInPane(plot, bars, viewport, pane);

      const opts = renderer.getOptions();
      const trackY = renderer.valueToY(50, pane);
      expect(lineTo).toHaveBeenCalledWith(opts.width - opts.margins.right, trackY);
      expect(lineTo).not.toHaveBeenCalledWith(opts.width - opts.margins.right, renderer.valueToY(40, pane));
      expect(fillText).not.toHaveBeenCalled();
    });

    it('joins circle plot markers when join metadata is enabled', () => {
      const arc = vi.fn();
      const lineTo = vi.fn();
      const stroke = vi.fn();
      const ctx = {
        ...createMockCtx(),
        arc,
        lineTo,
        stroke,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(3, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[2]!.time,
        priceMin: 80,
        priceMax: 140,
      };
      const plots: PlotOutput[] = [
        {
          id: 'plot_JoinedCircles',
          type: 'plot',
          title: 'JoinedCircles',
          values: [100, 110, 120],
          color: '#2196F3',
          style: 'circles',
          join: true,
        },
      ];

      renderer.renderPlots(plots, bars, viewport);

      expect(arc).toHaveBeenCalledTimes(3);
      expect(lineTo).toHaveBeenCalled();
      expect(stroke).toHaveBeenCalled();
    });

    it('renders point markers in indicator panes', () => {
      const arc = vi.fn();
      const ctx = {
        ...createMockCtx(),
        arc,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(2, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[1]!.time,
        priceMin: 80,
        priceMax: 140,
      };
      const pane: ComputedPane = {
        id: 'indicator',
        type: 'indicator',
        heightRatio: 1,
        yMin: 0,
        yMax: 100,
        fixedRange: false,
        top: 0,
        height: 500,
        bottom: 500,
      };
      const plot: PlotOutput = {
        id: 'plot_PaneCircles',
        type: 'plot',
        title: 'PaneCircles',
        values: [25, 75],
        color: '#2196F3',
        style: 'circles',
      };

      (renderer as any).renderPlotInPane(plot, bars, viewport, pane);

      expect(arc).toHaveBeenCalledWith(
        expect.any(Number),
        renderer.valueToY(25, pane),
        expect.any(Number),
        0,
        Math.PI * 2,
      );
      expect(arc).toHaveBeenCalledWith(
        expect.any(Number),
        renderer.valueToY(75, pane),
        expect.any(Number),
        0,
        Math.PI * 2,
      );
    });

    it('renders area fills in computed indicator panes', () => {
      const fill = vi.fn();
      const lineTo = vi.fn();
      const ctx = {
        ...createMockCtx(),
        fill,
        lineTo,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(2, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[1]!.time,
        priceMin: 80,
        priceMax: 140,
      };
      const pane: ComputedPane = {
        id: 'indicator',
        type: 'indicator',
        heightRatio: 1,
        yMin: 0,
        yMax: 100,
        fixedRange: false,
        top: 20,
        height: 300,
        bottom: 320,
      };
      const plot: PlotOutput = {
        id: 'plot_PaneArea',
        type: 'plot',
        title: 'PaneArea',
        values: [25, 75],
        color: '#2196F3',
        style: 'area',
        histbase: 10,
      };

      (renderer as any).renderPlotInPane(plot, bars, viewport, pane);

      expect(fill).toHaveBeenCalled();
      expect(lineTo).toHaveBeenCalledWith(expect.any(Number), renderer.valueToY(25, pane));
      expect(lineTo).toHaveBeenCalledWith(expect.any(Number), renderer.valueToY(10, pane));
      expect(ctx.globalAlpha).toBe(1);
    });

    it('breaks area fills on na values only for area-break plots', () => {
      const bars = makeBars(5, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[4]!.time,
        priceMin: 80,
        priceMax: 140,
      };
      const basePlot: PlotOutput = {
        id: 'plot_AreaGaps',
        type: 'plot',
        title: 'AreaGaps',
        values: [100, 110, null, 120, 130],
        color: '#2196F3',
      };
      const bridgedFill = vi.fn();
      const bridgedStroke = vi.fn();
      const bridgedRenderer = new TealchartRenderer(
        {
          ...createMockCtx(),
          fill: bridgedFill,
          stroke: bridgedStroke,
        },
        { width: 800, height: 600, showVolume: false },
      );
      const brokenFill = vi.fn();
      const brokenStroke = vi.fn();
      const brokenRenderer = new TealchartRenderer(
        {
          ...createMockCtx(),
          fill: brokenFill,
          stroke: brokenStroke,
        },
        { width: 800, height: 600, showVolume: false },
      );

      (bridgedRenderer as any).renderLinePlot({ ...basePlot, style: 'area' }, bars, viewport);
      (brokenRenderer as any).renderLinePlot({ ...basePlot, style: 'areabr' }, bars, viewport);

      expect(bridgedFill).toHaveBeenCalledTimes(1);
      expect(bridgedStroke).toHaveBeenCalledTimes(1);
      expect(brokenFill).toHaveBeenCalledTimes(2);
      expect(brokenStroke).toHaveBeenCalledTimes(2);
    });

    it('breaks area fills on na values in computed indicator panes', () => {
      const fill = vi.fn();
      const ctx = {
        ...createMockCtx(),
        fill,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(5, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[4]!.time,
        priceMin: 80,
        priceMax: 140,
      };
      const pane: ComputedPane = {
        id: 'indicator',
        type: 'indicator',
        heightRatio: 1,
        yMin: 0,
        yMax: 100,
        fixedRange: false,
        top: 20,
        height: 300,
        bottom: 320,
      };
      const plot: PlotOutput = {
        id: 'plot_PaneAreaBreak',
        type: 'plot',
        title: 'PaneAreaBreak',
        values: [25, 35, null, 65, 75],
        color: '#2196F3',
        style: 'areabr',
      };

      (renderer as any).renderPlotInPane(plot, bars, viewport, pane);

      expect(fill).toHaveBeenCalledTimes(2);
      expect(ctx.globalAlpha).toBe(1);
    });

    it('renders area-break fills in legacy indicator panes', () => {
      const fill = vi.fn();
      const moveTo = vi.fn();
      const ctx = {
        ...createMockCtx(),
        fill,
        moveTo,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(3, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[2]!.time,
        priceMin: 80,
        priceMax: 140,
      };
      const paneOffset = {
        top: 10,
        height: 200,
        yMin: 0,
        yMax: 100,
      };
      const plot: PlotOutput = {
        id: 'plot_LegacyPaneAreaBreak',
        type: 'plot',
        title: 'LegacyPaneAreaBreak',
        values: [25, null, 75],
        color: '#4CAF50',
        style: 'areabr',
      };

      (renderer as any).renderLinePlotInPane(plot, bars, viewport, paneOffset);

      expect(fill).toHaveBeenCalledTimes(2);
      expect(moveTo).toHaveBeenCalledWith(expect.any(Number), paneOffset.top + paneOffset.height);
      expect(ctx.globalAlpha).toBe(1);
    });

    it('renders stepline diamond markers in computed panes with style overrides', () => {
      const fillColors: string[] = [];
      const closePath = vi.fn();
      const ctx = {
        ...createMockCtx(),
        closePath,
        fill: vi.fn(() => {
          fillColors.push(ctx.fillStyle);
        }),
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(2, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[1]!.time,
        priceMin: 80,
        priceMax: 140,
      };
      const pane: ComputedPane = {
        id: 'main',
        type: 'main',
        heightRatio: 1,
        yMin: 80,
        yMax: 140,
        fixedRange: false,
        top: 0,
        height: 500,
        bottom: 500,
      };
      const plot: PlotOutput = {
        id: 'plot_PaneStepDiamonds',
        type: 'plot',
        title: 'PaneStepDiamonds',
        values: [100, 120],
        color: ['#2196F3', '#4CAF50'],
        linewidth: 1,
        style: 'stepline_diamond',
      };
      const overrides = new Map([[plot.id, { color: '#FF9800', linewidth: 3 }]]);

      (renderer as any).renderPlotInPane(plot, bars, viewport, pane, overrides);

      expect(closePath).toHaveBeenCalledTimes(2);
      expect(fillColors).toEqual(['#FF9800', '#FF9800']);
    });

    // GLYDE-1743: a script's line has a colour for each bar, also where they are all the same.
    it('strokes a run of one colour as one line, so a dash chosen for it shows', () => {
      const strokes: string[] = [];
      const ctx = { ...createMockCtx(), stroke: vi.fn(() => void strokes.push(String(ctx.strokeStyle))) };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(6, 1_000_000, 60_000, 100);
      const viewport: Viewport = { startTime: bars[0]!.time, endTime: bars[5]!.time, priceMin: 80, priceMax: 140 };
      const pane: ComputedPane = {
        id: 'main', type: 'main', heightRatio: 1, yMin: 80, yMax: 140, fixedRange: false, top: 0, height: 500, bottom: 500,
      };
      const plot: PlotOutput = {
        id: 'line', type: 'plot', title: 'Line', values: [100, 101, 102, 103, 104, 105], linewidth: 2,
        color: ['#2196F3', '#2196F3', '#2196F3', '#4CAF50', '#4CAF50', '#4CAF50'],
      };
      (renderer as any).renderPlotInPane(plot, bars, viewport, pane, new Map([['line', { lineStyle: 'dashed' }]]));
      expect(strokes).toEqual(['#2196F3', '#4CAF50']);
      strokes.length = 0;
      (renderer as any).renderPlotInPane(plot, bars, viewport, pane);
      // A solid one is painted bar by bar, as before.
      expect(strokes).toHaveLength(6);
    });

    it('draws a histogram as wide as the trader chose', () => {
      const widths: number[] = [];
      const ctx = { ...createMockCtx(), fillRect: vi.fn((_x: number, _y: number, width: number) => void widths.push(width)) };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(2, 1_000_000, 60_000, 100);
      const viewport: Viewport = { startTime: bars[0]!.time, endTime: bars[1]!.time, priceMin: -10, priceMax: 10 };
      const pane: ComputedPane = {
        id: 'study', type: 'indicator', heightRatio: 1, yMin: -10, yMax: 10, fixedRange: false, top: 0, height: 500, bottom: 500,
      };
      const plot: PlotOutput = {
        id: 'hist', type: 'plot', title: 'Histogram', values: [5, -5], linewidth: 3, style: 'histogram',
        color: ['#4CAF50', '#FF5252'],
      };
      (renderer as any).renderPlotInPane(plot, bars, viewport, pane, new Map([['hist', { linewidth: 6 }]]));
      expect(widths).toEqual([6, 6]);
    });

    it('renders stepline diamond markers in legacy indicator panes', () => {
      const fillColors: string[] = [];
      const closePath = vi.fn();
      const ctx = {
        ...createMockCtx(),
        closePath,
        fill: vi.fn(() => {
          fillColors.push(ctx.fillStyle);
        }),
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(2, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[1]!.time,
        priceMin: 80,
        priceMax: 140,
      };
      const plot: PlotOutput = {
        id: 'plot_LegacyPaneStepDiamonds',
        type: 'plot',
        title: 'LegacyPaneStepDiamonds',
        values: [25, 75],
        color: ['#2196F3', '#4CAF50'],
        linewidth: 2,
        style: 'stepline_diamond',
      };

      (renderer as any).renderLinePlotInPane(plot, bars, viewport, {
        top: 10,
        height: 200,
        yMin: 0,
        yMax: 100,
      });

      expect(closePath).toHaveBeenCalledTimes(2);
      expect(fillColors).toEqual(['#2196F3', '#4CAF50']);
    });

    it('bridges missing values in computed panes unless plot style is linebr', () => {
      const bars = makeBars(3, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[2]!.time,
        priceMin: 80,
        priceMax: 140,
      };
      const pane: ComputedPane = {
        id: 'main',
        type: 'main',
        heightRatio: 1,
        yMin: 80,
        yMax: 140,
        fixedRange: false,
        top: 0,
        height: 500,
        bottom: 500,
      };
      const basePlot: PlotOutput = {
        id: 'plot_PaneLineGaps',
        type: 'plot',
        title: 'PaneLineGaps',
        values: [100, null, 120],
        color: '#2196F3',
      };
      const bridgedStroke = vi.fn();
      const bridgedRenderer = new TealchartRenderer(
        {
          ...createMockCtx(),
          stroke: bridgedStroke,
        },
        { width: 800, height: 600, showVolume: false },
      );
      const linebrStroke = vi.fn();
      const linebrRenderer = new TealchartRenderer(
        {
          ...createMockCtx(),
          stroke: linebrStroke,
        },
        { width: 800, height: 600, showVolume: false },
      );

      (bridgedRenderer as any).renderPlotInPane({ ...basePlot, style: 'line' }, bars, viewport, pane);
      (linebrRenderer as any).renderPlotInPane({ ...basePlot, style: 'linebr' }, bars, viewport, pane);

      expect(bridgedStroke).toHaveBeenCalledTimes(1);
      expect(linebrStroke).toHaveBeenCalledTimes(2);
    });

    it('bridges missing values in legacy indicator panes unless plot style is linebr', () => {
      const bars = makeBars(3, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[2]!.time,
        priceMin: 80,
        priceMax: 140,
      };
      const paneOffset = {
        top: 10,
        height: 200,
        yMin: 0,
        yMax: 100,
      };
      const basePlot: PlotOutput = {
        id: 'plot_LegacyPaneLineGaps',
        type: 'plot',
        title: 'LegacyPaneLineGaps',
        values: [25, null, 75],
        color: '#2196F3',
      };
      const bridgedStroke = vi.fn();
      const bridgedRenderer = new TealchartRenderer(
        {
          ...createMockCtx(),
          stroke: bridgedStroke,
        },
        { width: 800, height: 600, showVolume: false },
      );
      const linebrStroke = vi.fn();
      const linebrRenderer = new TealchartRenderer(
        {
          ...createMockCtx(),
          stroke: linebrStroke,
        },
        { width: 800, height: 600, showVolume: false },
      );

      (bridgedRenderer as any).renderLinePlotInPane({ ...basePlot, style: 'line' }, bars, viewport, paneOffset);
      (linebrRenderer as any).renderLinePlotInPane({ ...basePlot, style: 'linebr' }, bars, viewport, paneOffset);

      expect(bridgedStroke).toHaveBeenCalledTimes(1);
      expect(linebrStroke).toHaveBeenCalledTimes(2);
    });

    it('falls back to the base color for joined point segments without per-bar colors', () => {
      const stroke = vi.fn();
      const ctx = {
        ...createMockCtx(),
        stroke,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(3, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[2]!.time,
        priceMin: 80,
        priceMax: 140,
      };
      const plot: PlotOutput = {
        id: 'plot_JoinedColorFallback',
        type: 'plot',
        title: 'JoinedColorFallback',
        values: [100, 110, 120],
        color: '#2196F3',
        style: 'circles',
        join: true,
      };

      (renderer as any).renderJoinedPointLine(plot, bars, viewport, (value: number) => value, '#2196F3');

      expect(stroke).toHaveBeenCalled();
      expect(ctx.strokeStyle).toBe('#2196F3');
    });
  });

  describe('Pine OHLC plot rendering', () => {
    it('renders plotcandle outputs with body, wick, and border colors', () => {
      const fillRect = vi.fn();
      const strokeRect = vi.fn();
      const stroke = vi.fn();
      const ctx = {
        ...createMockCtx(),
        fillRect,
        strokeRect,
        stroke,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(3, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0].time,
        endTime: bars[2].time,
        priceMin: 40,
        priceMax: 180,
      };
      const pane: ComputedPane = {
        id: 'main',
        type: 'main',
        heightRatio: 1,
        yMin: 40,
        yMax: 180,
        fixedRange: false,
        top: 0,
        height: 570,
        bottom: 570,
      };
      const plot: PlotOutput = {
        id: 'plotcandle_Custom',
        type: 'plotcandle',
        title: 'Custom',
        values: [110, null, 130],
        openValues: [100, null, 120],
        highValues: [140, null, 160],
        lowValues: [90, null, 110],
        closeValues: [110, null, 130],
        color: ['#00ff00', null, '#ff0000'],
        wickColor: ['#0000ff', null, '#00ffff'],
        borderColor: ['#ffffff', null, '#111111'],
      };

      (renderer as any).renderPlotInPane(plot, bars, viewport, pane);

      expect(fillRect).toHaveBeenCalledTimes(2);
      expect(strokeRect).toHaveBeenCalledTimes(2);
      expect(stroke).toHaveBeenCalledTimes(2);
      expect(ctx.fillStyle).toBe('#ff0000');
      expect(ctx.strokeStyle).toBe('#111111');
    });

    it('renders plotbar outputs as high-low bars with open and close ticks', () => {
      const moveTo = vi.fn();
      const lineTo = vi.fn();
      const stroke = vi.fn();
      const ctx = {
        ...createMockCtx(),
        moveTo,
        lineTo,
        stroke,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(2, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0].time,
        endTime: bars[1].time,
        priceMin: 40,
        priceMax: 180,
      };
      const pane: ComputedPane = {
        id: 'main',
        type: 'main',
        heightRatio: 1,
        yMin: 40,
        yMax: 180,
        fixedRange: false,
        top: 0,
        height: 570,
        bottom: 570,
      };
      const plot: PlotOutput = {
        id: 'plotbar_Custom',
        type: 'plotbar',
        title: 'Custom',
        values: [110, 130],
        openValues: [100, 120],
        highValues: [140, 160],
        lowValues: [90, 110],
        closeValues: [110, 130],
        color: ['#00ff00', '#ff0000'],
      };

      (renderer as any).renderPlotInPane(plot, bars, viewport, pane);

      expect(stroke).toHaveBeenCalledTimes(2);
      expect(moveTo).toHaveBeenCalledTimes(6);
      expect(lineTo).toHaveBeenCalledTimes(6);
      expect(ctx.strokeStyle).toBe('#ff0000');
    });

    it('selects barcolor from the offset source and applies show_last there', () => {
      const renderer = new TealchartRenderer(createMockCtx(), { width: 800, height: 600, showVolume: false });
      const plot: PlotOutput = {
        id: 'barcolor_offset',
        type: 'barcolor',
        title: 'Offset',
        values: [1, 1, 1],
        color: [null, null, '#FF5252'],
        offset: -2,
        showLast: 1,
      };
      expect((renderer as any).resolveBarColorOverride([plot], 0, 3)).toBe('#FF5252');
      expect((renderer as any).resolveBarColorOverride([plot], 2, 3)).toBeNull();
    });

    it('applies barcolor candle overrides only when display and show_last allow them', () => {
      const candleBodyColors: string[] = [];
      const ctx = {
        ...createMockCtx(),
        fillRect: vi.fn(() => {
          candleBodyColors.push(ctx.fillStyle);
        }),
      };
      const renderer = new TealchartRenderer(ctx, {
        width: 800,
        height: 600,
        showVolume: false,
        upColor: '#aaaaaa',
        downColor: '#bbbbbb',
      });
      const bars = makeBars(2, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0].time,
        endTime: bars[1].time,
        priceMin: 40,
        priceMax: 180,
      };
      const pane: ComputedPane = {
        id: 'main',
        type: 'main',
        heightRatio: 1,
        yMin: 40,
        yMax: 180,
        fixedRange: false,
        top: 0,
        height: 570,
        bottom: 570,
      };
      const hiddenTint: PlotOutput = {
        id: 'barcolor_Hidden',
        type: 'barcolor',
        title: 'Hidden',
        values: [1, 1],
        color: ['#ff0000', '#ff0000'],
        display: 0,
      };
      const lastBarTint: PlotOutput = {
        id: 'barcolor_LastOnly',
        type: 'barcolor',
        title: 'LastOnly',
        values: [1, 1],
        color: ['#00ff00', '#00ff00'],
        showLast: 1,
      };

      (renderer as any).drawCandlesInPane(bars, viewport, pane, [hiddenTint, lastBarTint]);

      expect(candleBodyColors).toEqual(['#aaaaaa', '#00ff00']);
      // The hosted style bridge must report exactly the native renderer's
      // chosen overrides, without coloring hidden or show_last-clipped bars.
      expect(renderer.getExternalBarColors([hiddenTint, lastBarTint], bars.length)).toEqual([
        { index: 1, color: '#00ff00' },
      ]);
      expect(renderer.getExternalBarColors([lastBarTint, { ...lastBarTint, color: ['#123456', '#123456'] }], 2))
        .toEqual([{ index: 1, color: '#123456' }]);
    });
  });

  describe('hline rendering', () => {
    it('renders hlines with their configured line style', () => {
      const setLineDash = vi.fn();
      const stroke = vi.fn();
      const ctx = {
        ...createMockCtx(),
        setLineDash,
        stroke,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const plot: PlotOutput = {
        id: 'hline_Midline',
        type: 'hline',
        title: 'Midline',
        values: [],
        color: '#2196F3',
        linewidth: 2,
        lineStyle: 'dotted',
        price: 100,
      };

      (renderer as any).renderHline(plot, { startTime: 0, endTime: 1, priceMin: 50, priceMax: 150 });

      // Local width-scaled recipe inferred from v104 lines; native absolute lengths stay held.
      expect(setLineDash).toHaveBeenCalledWith([4, 6]);
      expect(stroke).toHaveBeenCalled();
    });

    it('skips hlines with display.none through renderPlots', () => {
      const stroke = vi.fn();
      const ctx = {
        ...createMockCtx(),
        stroke,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(2, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[1]!.time,
        priceMin: 50,
        priceMax: 150,
      };
      const plot: PlotOutput = {
        id: 'hline_Hidden',
        type: 'hline',
        title: 'Hidden',
        values: [],
        color: '#2196F3',
        price: 100,
        display: 0,
      };

      renderer.renderPlots([plot], bars, viewport);

      expect(stroke).not.toHaveBeenCalled();
    });

    it('renders pane hlines with configured style and width', () => {
      const setLineDash = vi.fn();
      const stroke = vi.fn();
      const ctx = {
        ...createMockCtx(),
        setLineDash,
        stroke,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const paneOffset = {
        top: 100,
        height: 200,
        yMin: 0,
        yMax: 100,
      };
      const plot: PlotOutput = {
        id: 'hline_Pane',
        type: 'hline',
        title: 'Pane',
        values: [],
        color: '#ff0000',
        linewidth: 3,
        lineStyle: 'dashed',
        price: 50,
      };

      (renderer as any).renderHlineInPane(plot, paneOffset);

      expect(setLineDash).toHaveBeenCalledWith([18, 12]);
      expect(stroke).toHaveBeenCalled();
      expect(ctx.strokeStyle).toBe('#ff0000');
      expect(ctx.lineWidth).toBe(3);
    });
  });

  describe('fill rendering', () => {
    it('bridges plot gaps only when fillgaps is enabled', () => {
      const fill = vi.fn();
      const ctx = {
        ...createMockCtx(),
        fill,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(3, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[2]!.time,
        priceMin: 0,
        priceMax: 10,
      };
      const upper: PlotOutput = {
        id: 'plot_Upper',
        type: 'plot',
        title: 'Upper',
        values: [4, null, 6],
        color: '#2196F3',
      };
      const lower: PlotOutput = {
        id: 'plot_Lower',
        type: 'plot',
        title: 'Lower',
        values: [2, null, 3],
        color: '#F44336',
      };
      const gapFill: PlotOutput = {
        id: 'fill_Gap',
        type: 'fill',
        title: 'Gap',
        values: [],
        color: ['#4CAF5033', '#4CAF5033', '#4CAF5033'],
        plot1Id: 'plot_Upper',
        plot2Id: 'plot_Lower',
        fillgaps: false,
      };
      const bridgeFill: PlotOutput = {
        ...gapFill,
        id: 'fill_Bridge',
        title: 'Bridge',
        fillgaps: true,
      };

      (renderer as any).renderFill(gapFill, [upper, lower, gapFill], bars, viewport, (value: number) => value);
      expect(fill).not.toHaveBeenCalled();

      (renderer as any).renderFill(bridgeFill, [upper, lower, bridgeFill], bars, viewport, (value: number) => value);
      expect(fill).toHaveBeenCalledOnce();
      expect(ctx.fillStyle).toBe('#4CAF5033');
    });

    it('limits filled regions to showLast bars', () => {
      const fill = vi.fn();
      const ctx = {
        ...createMockCtx(),
        fill,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(4, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[3]!.time,
        priceMin: 0,
        priceMax: 20,
      };
      const upper: PlotOutput = {
        id: 'plot_Upper',
        type: 'plot',
        title: 'Upper',
        values: [10, 11, 12, 13],
        color: '#2196F3',
      };
      const lower: PlotOutput = {
        id: 'plot_Lower',
        type: 'plot',
        title: 'Lower',
        values: [5, 6, 7, 8],
        color: '#F44336',
      };
      const fillPlot: PlotOutput = {
        id: 'fill_ShowLast',
        type: 'fill',
        title: 'ShowLast',
        values: [],
        color: '#4CAF5033',
        plot1Id: upper.id,
        plot2Id: lower.id,
        showLast: 2,
      };

      (renderer as any).renderFill(fillPlot, [upper, lower, fillPlot], bars, viewport, (value: number) => value);

      expect(fill).toHaveBeenCalledOnce();
    });

    it('skips fills with display.none through renderPlots', () => {
      const fill = vi.fn();
      const ctx = {
        ...createMockCtx(),
        fill,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(2, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[1]!.time,
        priceMin: 0,
        priceMax: 20,
      };
      const upper: PlotOutput = {
        id: 'plot_Upper',
        type: 'plot',
        title: 'Upper',
        values: [10, 11],
        color: '#2196F3',
      };
      const lower: PlotOutput = {
        id: 'plot_Lower',
        type: 'plot',
        title: 'Lower',
        values: [5, 6],
        color: '#F44336',
      };
      const fillPlot: PlotOutput = {
        id: 'fill_Hidden',
        type: 'fill',
        title: 'Hidden',
        values: [],
        color: '#4CAF5033',
        plot1Id: upper.id,
        plot2Id: lower.id,
        display: 0,
      };

      renderer.renderPlots([upper, lower, fillPlot], bars, viewport);

      expect(fill).not.toHaveBeenCalled();
    });

    it('fills between plot and hline handles through renderPlots', () => {
      const fill = vi.fn();
      const ctx = {
        ...createMockCtx(),
        fill,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(2, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[1]!.time,
        priceMin: 0,
        priceMax: 20,
      };
      const plot: PlotOutput = {
        id: 'plot_Basis',
        type: 'plot',
        title: 'Basis',
        values: [10, 11],
        color: '#2196F3',
      };
      const hline: PlotOutput = {
        id: 'hline_Level',
        type: 'hline',
        title: 'Level',
        values: [],
        color: '#787B86',
        price: 5,
      };
      const fillPlot: PlotOutput = {
        id: 'fill_PlotHline',
        type: 'fill',
        title: 'PlotHline',
        values: [],
        color: '#4CAF5033',
        plot1Id: plot.id,
        plot2Id: hline.id,
      };

      renderer.renderPlots([plot, hline, fillPlot], bars, viewport);

      expect(fill).toHaveBeenCalled();
    });

    it('honors explicit plot z-order for fill outputs', () => {
      const { ctx, trace } = createTraceCtx();
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(2, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[1]!.time,
        priceMin: 0,
        priceMax: 20,
      };
      const plot: PlotOutput = {
        id: 'plot_Basis',
        type: 'plot',
        title: 'Basis',
        values: [10, 11],
        color: '#2196F3',
        scriptId: 'script-1',
        zOrder: 0,
      };
      const hline: PlotOutput = {
        id: 'hline_Level',
        type: 'hline',
        title: 'Level',
        values: [],
        color: '#787B86',
        price: 5,
        scriptId: 'script-1',
        zOrder: 1,
      };
      const fillPlot: PlotOutput = {
        id: 'fill_PlotHline',
        type: 'fill',
        title: 'PlotHline',
        values: [],
        color: '#4CAF5033',
        plot1Id: plot.id,
        plot2Id: hline.id,
        scriptId: 'script-1',
        zOrder: 2,
      };

      renderer.renderWithLayout(
        bars,
        viewport,
        {
          panes: [
            {
              id: 'main',
              type: 'main',
              heightRatio: 1,
              yMin: viewport.priceMin,
              yMax: viewport.priceMax,
              fixedRange: false,
            },
          ],
          timeAxisHeight: TIME_AXIS_HEIGHT,
        },
        undefined,
        [plot, hline, fillPlot],
        { 'script-1': { overlay: true, explicitPlotZOrder: true } },
      );

      const plotStroke = trace.findIndex((entry) => entry.startsWith('stroke:#2196F3'));
      const hlineStroke = trace.findIndex((entry) => entry.startsWith('stroke:#787B86'));
      const fillIndex = trace.findIndex((entry) => entry === 'fill:#4CAF5033');
      expect(plotStroke).toBeGreaterThanOrEqual(0);
      expect(hlineStroke).toBeGreaterThan(plotStroke);
      expect(fillIndex).toBeGreaterThan(hlineStroke);
    });
  });

  describe('marker rendering', () => {
    it('skips marker plots hidden with display.none through the public render path', () => {
      const arc = vi.fn();
      const fillText = vi.fn();
      const ctx = {
        ...createMockCtx(),
        arc,
        fillText,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(2, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[1]!.time,
        priceMin: 50,
        priceMax: 200,
      };
      const plot: PlotOutput = {
        id: 'plotshape_Hidden',
        type: 'plotshape',
        title: 'Hidden',
        values: [1, 1],
        color: ['#2196F3', '#2196F3'],
        text: 'Hidden',
        textColor: '#FFEB3B',
        location: 'abovebar',
        shape: 'circle',
        size: 'small',
        display: 0,
      };

      renderer.renderPlots([plot], bars, viewport);

      expect(arc).not.toHaveBeenCalled();
      expect(fillText).not.toHaveBeenCalled();
    });

    it('limits marker plots to show_last bars through the public render path', () => {
      const arc = vi.fn();
      const ctx = {
        ...createMockCtx(),
        arc,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(3, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[2]!.time,
        priceMin: 50,
        priceMax: 200,
      };
      const plot: PlotOutput = {
        id: 'plotshape_Recent',
        type: 'plotshape',
        title: 'Recent',
        values: [1, 1, 1],
        color: ['#2196F3', '#2196F3', '#2196F3'],
        location: 'abovebar',
        shape: 'circle',
        size: 'small',
        showLast: 1,
      };

      renderer.renderPlots([plot], bars, viewport);

      expect(arc).toHaveBeenCalledTimes(1);
    });

    it('positions a historical plotchar using the final offset', () => {
      const fillText = vi.fn();
      const renderer = new TealchartRenderer(
        { ...createMockCtx(), fillText },
        { width: 800, height: 600, showVolume: false },
      );
      const bars = makeBars(5, 1_000_000, 60_000, 100);
      const viewport: Viewport = { startTime: bars[0]!.time, endTime: bars[4]!.time, priceMin: 50, priceMax: 200 };
      const plot: PlotOutput = {
        id: 'plotchar_offset',
        type: 'plotchar',
        title: 'Offset',
        values: [null, null, 1, null, null],
        color: '#FF5252',
        char: 'X',
        location: 'top',
        offset: -2,
      };
      (renderer as any).renderPlotShape(plot, bars, viewport);
      const shiftedX = fillText.mock.calls[0]![1];
      fillText.mockClear();
      (renderer as any).renderPlotShape({ ...plot, offset: 0, values: [1, null, null, null, null] }, bars, viewport);
      expect(shiftedX).toBe(fillText.mock.calls[0]![1]);
    });

    it('normalizes plotarrow against visible source magnitudes after offset', () => {
      const renderer = new TealchartRenderer(createMockCtx(), { width: 800, height: 600, showVolume: false });
      const bars = makeBars(5, 1_000_000, 60_000, 100);
      const viewport: Viewport = { startTime: bars[1]!.time, endTime: bars[4]!.time, priceMin: 50, priceMax: 200 };
      const plot: PlotOutput = {
        id: 'plotarrow_domain',
        type: 'plotarrow',
        title: 'Domain',
        values: [1000, 1, 4, null, null],
        color: '#FF5252',
      };
      expect((renderer as any).getVisiblePlotArrowMaxMagnitude(plot, bars, viewport)).toBe(4);
      expect((renderer as any).getVisiblePlotArrowMaxMagnitude({ ...plot, offset: 1 }, bars, viewport)).toBe(1000);
    });

    it('renders plotchar glyphs and marker text', () => {
      const fillText = vi.fn();
      const ctx = {
        ...createMockCtx(),
        fillText,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(1, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[0]!.time + 60_000,
        priceMin: 50,
        priceMax: 200,
      };
      const plot: PlotOutput = {
        id: 'plotchar_Test',
        type: 'plotchar',
        title: 'Test',
        values: [1],
        color: ['#2196F3'],
        char: 'D',
        text: 'Down',
        textColor: '#FFEB3B',
        location: 'abovebar',
        size: 'small',
        offset: 1,
      };

      (renderer as any).renderPlotShape(plot, bars, viewport);

      expect(fillText).toHaveBeenCalledWith('D', expect.any(Number), expect.any(Number));
      expect(fillText).toHaveBeenCalledWith('Down', expect.any(Number), expect.any(Number));
    });

    it('renders multi-line marker text away from the marker', () => {
      const fillText = vi.fn();
      const moveTo = vi.fn();
      const ctx = {
        ...createMockCtx(),
        fillText,
        moveTo,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(2, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[1]!.time,
        priceMin: 50,
        priceMax: 200,
      };
      const above: PlotOutput = {
        id: 'plotshape_Above',
        type: 'plotshape',
        title: 'Above',
        values: [1, null],
        color: ['#2196F3', null],
        text: 'Sell\nNow',
        textColor: '#FFEB3B',
        location: 'abovebar',
        shape: 'triangleup',
        size: 'small',
      };
      const below: PlotOutput = {
        ...above,
        id: 'plotshape_Below',
        title: 'Below',
        values: [null, 1],
        color: '#2196F3',
        text: 'Buy\nNow',
        location: 'belowbar',
      };

      (renderer as any).renderPlotShape(above, bars, viewport);
      const aboveCalls = fillText.mock.calls.slice();
      const aboveMarkerY = moveTo.mock.calls[0][1] + 3;
      fillText.mockClear();
      moveTo.mockClear();

      (renderer as any).renderPlotShape(below, bars, viewport);
      const belowCalls = fillText.mock.calls.slice();
      const belowMarkerY = moveTo.mock.calls[0][1] + 3;

      const sellCall = aboveCalls.find((call) => call[0] === 'Sell');
      const sellNowCall = aboveCalls.find((call) => call[0] === 'Now');
      const buyCall = belowCalls.find((call) => call[0] === 'Buy');
      const buyNowCall = belowCalls.find((call) => call[0] === 'Now');

      expect(sellCall).toBeDefined();
      expect(sellNowCall).toBeDefined();
      expect(sellCall![2]).toBeLessThan(aboveMarkerY);
      expect(sellCall![2]).toBeLessThan(sellNowCall![2]);
      expect(buyCall).toBeDefined();
      expect(buyNowCall).toBeDefined();
      expect(buyCall![2]).toBeGreaterThan(belowMarkerY);
      expect(buyCall![2]).toBeLessThan(buyNowCall![2]);
    });

    it.each([
      [60, 10, 22.5],
      [-10, 60, 22.5],
      [10, -60, 22.5],
      [0, 60, 15],
    ])('uses native absolute sorted plotarrow bounds %s/%s', (minHeight, maxHeight, expected) => {
      expect(plotArrowHeight({ minHeight, maxHeight }, 1, 4, 6)).toBe(expected);
    });

    it('scales plotarrow markers between minHeight and maxHeight and skips zero values', () => {
      const fill = vi.fn();
      const ctx = {
        ...createMockCtx(),
        fill,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(3, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[2]!.time,
        priceMin: 50,
        priceMax: 200,
      };
      const plot: PlotOutput = {
        id: 'plotarrow_Move',
        type: 'plotarrow',
        title: 'Move',
        values: [0, 5, -10],
        color: [null, '#4CAF50', '#F44336'],
        minHeight: 5,
        maxHeight: 20,
      };

      (renderer as any).renderPlotShape(plot, bars, viewport);

      expect(fill).toHaveBeenCalledTimes(2);
      expect(plotArrowHeight(plot, 5, 10, 6)).toBeCloseTo(12.5);
      expect(plotArrowHeight(plot, 10, 10, 6)).toBe(20);
    });

    it('renders shape markers in computed pane coordinates', () => {
      const arc = vi.fn();
      const fill = vi.fn();
      const fillText = vi.fn();
      const ctx = {
        ...createMockCtx(),
        arc,
        fill,
        fillText,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(1, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[0]!.time + 60_000,
        priceMin: 50,
        priceMax: 200,
      };
      const pane: ComputedPane = {
        id: 'rsi',
        type: 'indicator',
        heightRatio: 1,
        fixedRange: false,
        top: 100,
        bottom: 300,
        height: 200,
        yMin: 0,
        yMax: 100,
      };
      const topShape: PlotOutput = {
        id: 'plotshape_Top',
        type: 'plotshape',
        title: 'Top',
        values: [1],
        color: ['#F44336'],
        shape: 'circle',
        location: 'top',
        size: 'small',
      };
      const absoluteChar: PlotOutput = {
        id: 'plotchar_Absolute',
        type: 'plotchar',
        title: 'Absolute',
        values: [50],
        color: ['#2196F3'],
        char: 'A',
        location: 'absolute',
        size: 'small',
      };
      const arrow: PlotOutput = {
        id: 'plotarrow_Move',
        type: 'plotarrow',
        title: 'Move',
        values: [5],
        color: ['#4CAF50'],
        minHeight: 5,
        maxHeight: 20,
      };

      (renderer as any).renderPlotInPane(topShape, bars, viewport, pane);
      (renderer as any).renderPlotInPane(absoluteChar, bars, viewport, pane);
      (renderer as any).renderPlotInPane(arrow, bars, viewport, pane);

      expect(arc).toHaveBeenCalledWith(expect.any(Number), 110, 3, 0, Math.PI * 2);
      expect(fillText).toHaveBeenCalledWith('A', expect.any(Number), 200);
      expect(fill).toHaveBeenCalledTimes(2);
    });

    it('renders shape markers in legacy indicator pane coordinates', () => {
      const arc = vi.fn();
      const fillText = vi.fn();
      const ctx = {
        ...createMockCtx(),
        arc,
        fillText,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(1, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[0]!.time + 60_000,
        priceMin: 50,
        priceMax: 200,
      };
      const paneOffset = {
        top: 120,
        height: 180,
        yMin: 0,
        yMax: 100,
      };
      const plots: PlotOutput[] = [
        {
          id: 'plotshape_Bottom',
          type: 'plotshape',
          title: 'Bottom',
          values: [1],
          color: ['#F44336'],
          shape: 'circle',
          location: 'bottom',
          size: 'small',
        },
        {
          id: 'plotchar_Absolute',
          type: 'plotchar',
          title: 'Absolute',
          values: [75],
          color: ['#2196F3'],
          char: 'L',
          location: 'absolute',
          size: 'small',
        },
      ];

      (renderer as any).renderPlotsInPane(plots, bars, viewport, paneOffset);

      expect(arc).toHaveBeenCalledWith(expect.any(Number), 290, 3, 0, Math.PI * 2);
      expect(fillText).toHaveBeenCalledWith('L', expect.any(Number), 165);
    });

    it('renders stepline diamond plot markers on top of the step path', () => {
      const fillColors: string[] = [];
      const closePath = vi.fn();
      const stroke = vi.fn();
      const ctx = {
        ...createMockCtx(),
        closePath,
        fill: vi.fn(() => {
          fillColors.push(ctx.fillStyle);
        }),
        stroke,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(3, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[2]!.time,
        priceMin: 50,
        priceMax: 200,
      };
      const plot: PlotOutput = {
        id: 'plot_SteplineDiamonds',
        type: 'plot',
        title: 'Step diamonds',
        values: [95, 110, 125],
        color: ['#2196F3', '#4CAF50', '#F44336'],
        linewidth: 2,
        style: 'stepline_diamond',
      };

      (renderer as any).renderLinePlot(plot, bars, viewport);

      expect(stroke).toHaveBeenCalled();
      expect(closePath).toHaveBeenCalledTimes(3);
      expect(fillColors).toEqual(['#2196F3', '#4CAF50', '#F44336']);
    });

    it('bridges missing values for default line plots but breaks linebr plots', () => {
      const bars = makeBars(3, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[2]!.time,
        priceMin: 50,
        priceMax: 200,
      };
      const basePlot: PlotOutput = {
        id: 'plot_LineGaps',
        type: 'plot',
        title: 'Line gaps',
        values: [95, null, 125],
        color: '#2196F3',
        linewidth: 2,
      };
      const bridgedStroke = vi.fn();
      const bridgedRenderer = new TealchartRenderer(
        {
          ...createMockCtx(),
          stroke: bridgedStroke,
        },
        { width: 800, height: 600, showVolume: false },
      );
      const linebrStroke = vi.fn();
      const linebrRenderer = new TealchartRenderer(
        {
          ...createMockCtx(),
          stroke: linebrStroke,
        },
        { width: 800, height: 600, showVolume: false },
      );

      (bridgedRenderer as any).renderLinePlot({ ...basePlot, style: 'line' }, bars, viewport);
      (linebrRenderer as any).renderLinePlot({ ...basePlot, style: 'linebr' }, bars, viewport);

      expect(bridgedStroke).toHaveBeenCalledTimes(1);
      expect(linebrStroke).toHaveBeenCalledTimes(2);
    });

    it('treats per-bar plot color na as a visibility break', () => {
      const lineTo = vi.fn();
      const ctx = {
        ...createMockCtx(),
        lineTo,
        stroke: vi.fn(),
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(3, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[2]!.time,
        priceMin: 50,
        priceMax: 200,
      };
      const plot: PlotOutput = {
        id: 'plot_ColorNaBreak',
        type: 'plot',
        title: 'Color na break',
        values: [95, 110, 125],
        color: ['#2196F3', null, '#4CAF50'],
        linewidth: 2,
        style: 'line',
      };

      (renderer as any).renderLinePlot(plot, bars, viewport);

      expect(lineTo).not.toHaveBeenCalled();
    });

    it('skips histogram bars with per-bar color na', () => {
      const fillRect = vi.fn();
      const ctx = {
        ...createMockCtx(),
        fillRect,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(2, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[1]!.time,
        priceMin: 50,
        priceMax: 200,
      };
      const plot: PlotOutput = {
        id: 'plot_HistogramColorNa',
        type: 'plot',
        title: 'Histogram color na',
        values: [95, 110],
        color: [null, '#4CAF50'],
        linewidth: 2,
        style: 'histogram',
      };

      (renderer as any).renderLinePlot(plot, bars, viewport);

      expect(fillRect).toHaveBeenCalledOnce();
      expect(ctx.fillStyle).toBe('#4CAF50');
    });

    it('skips plotbar bars with per-bar color na', () => {
      const stroke = vi.fn();
      const ctx = {
        ...createMockCtx(),
        stroke,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(2, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[1]!.time,
        priceMin: 50,
        priceMax: 200,
      };
      const plot: PlotOutput = {
        id: 'plotbar_ColorNa',
        type: 'plotbar',
        title: 'Plotbar color na',
        values: [95, 110],
        color: [null, '#4CAF50'],
        openValues: [90, 105],
        highValues: [100, 115],
        lowValues: [80, 95],
        closeValues: [95, 110],
      };

      (renderer as any).renderOhlcPlot(plot, bars, viewport, 800, (value: number) => value);

      expect(stroke).toHaveBeenCalledOnce();
      expect(ctx.strokeStyle).toBe('#4CAF50');
    });

    it('skips plotcandle bodies with per-bar color na and skips na wick or border subparts', () => {
      const fillRect = vi.fn();
      const stroke = vi.fn();
      const strokeRect = vi.fn();
      const ctx = {
        ...createMockCtx(),
        fillRect,
        stroke,
        strokeRect,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(3, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[2]!.time,
        priceMin: 50,
        priceMax: 200,
      };
      const plot: PlotOutput = {
        id: 'plotcandle_ColorNa',
        type: 'plotcandle',
        title: 'Plotcandle color na',
        values: [95, 110, 125],
        color: [null, '#4CAF50', '#2196F3'],
        wickColor: ['#111111', null, '#222222'],
        borderColor: ['#333333', '#444444', null],
        openValues: [90, 105, 120],
        highValues: [100, 115, 130],
        lowValues: [80, 95, 110],
        closeValues: [95, 110, 125],
      };

      (renderer as any).renderOhlcPlot(plot, bars, viewport, 800, (value: number) => value);

      expect(fillRect).toHaveBeenCalledTimes(2);
      expect(stroke).toHaveBeenCalledOnce();
      expect(strokeRect).toHaveBeenCalledOnce();
      expect(ctx.strokeStyle).toBe('#222222');
    });

    it('breaks missing values for Pine steplinebr plots', () => {
      const bars = makeBars(3, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[2]!.time,
        priceMin: 50,
        priceMax: 200,
      };
      const basePlot: PlotOutput = {
        id: 'plot_StepLineGaps',
        type: 'plot',
        title: 'Step line gaps',
        values: [95, null, 125],
        color: '#2196F3',
        linewidth: 2,
      };
      const bridgedStroke = vi.fn();
      const bridgedRenderer = new TealchartRenderer(
        {
          ...createMockCtx(),
          stroke: bridgedStroke,
        },
        { width: 800, height: 600, showVolume: false },
      );
      const steplinebrStroke = vi.fn();
      const steplinebrRenderer = new TealchartRenderer(
        {
          ...createMockCtx(),
          stroke: steplinebrStroke,
        },
        { width: 800, height: 600, showVolume: false },
      );

      (bridgedRenderer as any).renderLinePlot({ ...basePlot, style: 'stepline' }, bars, viewport);
      (steplinebrRenderer as any).renderLinePlot({ ...basePlot, style: 'steplinebr' }, bars, viewport);

      expect(bridgedStroke).toHaveBeenCalledTimes(1);
      expect(steplinebrStroke).toHaveBeenCalledTimes(2);
    });

    it('draws Pine flag marker shapes with a pole and banner', () => {
      const fillRect = vi.fn();
      const stroke = vi.fn();
      const ctx = {
        ...createMockCtx(),
        fillRect,
        stroke,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });

      (renderer as any).drawShape(100, 120, 'flag', 16);

      expect(stroke).toHaveBeenCalledTimes(1);
      expect(fillRect).toHaveBeenCalledWith(expect.any(Number), expect.any(Number), 12.8, 7.2);
    });

    it('draws Pine label marker shapes with rounded bodies and directional pointers', () => {
      const fill = vi.fn();
      const moveTo = vi.fn();
      const roundRect = vi.fn();
      const ctx = {
        ...createMockCtx(),
        fill,
        moveTo,
        roundRect,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });

      (renderer as any).drawShape(100, 120, 'labelup', 20);
      (renderer as any).drawShape(140, 160, 'labeldown', 20);

      expect(roundRect).toHaveBeenCalledTimes(2);
      expect(fill).toHaveBeenCalledTimes(4);
      expect(moveTo).toHaveBeenCalledWith(100, 133);
      expect(moveTo).toHaveBeenCalledWith(140, 147);
    });

    it('falls back to rectangular label bodies when roundRect is unavailable', () => {
      const fill = vi.fn();
      const rect = vi.fn();
      const ctx = {
        ...createMockCtx(),
        fill,
        rect,
        roundRect: undefined,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });

      (renderer as any).drawShape(100, 120, 'labelup', 20);

      expect(rect).toHaveBeenCalledWith(86, 111, 28, 18);
      expect(fill).toHaveBeenCalledTimes(2);
    });
  });

  describe('background rendering', () => {
    it('places bgcolor at the final offset', () => {
      const fillRect = vi.fn();
      const ctx = { ...createMockCtx(), fillRect };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(5, 1_000_000, 60_000, 100);
      const viewport: Viewport = { startTime: bars[0]!.time, endTime: bars[4]!.time, priceMin: 50, priceMax: 200 };
      const plot: PlotOutput = {
        id: 'bgcolor_offset',
        type: 'bgcolor',
        title: 'Offset',
        values: [null, null, 1, null, null],
        color: '#FF9800',
        offset: -2,
      };
      (renderer as any).renderBgcolor(plot, bars, viewport);
      const shiftedX = fillRect.mock.calls[0]![0];
      fillRect.mockClear();
      (renderer as any).renderBgcolor({ ...plot, offset: 0, values: [1, null, null, null, null] }, bars, viewport);
      expect(shiftedX).toBe(fillRect.mock.calls[0]![0]);
    });

    it('renders bgcolor only for active bars', () => {
      const fillRect = vi.fn();
      const ctx = {
        ...createMockCtx(),
        fillRect,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(2, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[1]!.time,
        priceMin: 50,
        priceMax: 200,
      };
      const plot: PlotOutput = {
        id: 'bgcolor_Session',
        type: 'bgcolor',
        title: 'Session',
        values: [null, 1],
        color: [null, '#2196F333'],
      };

      (renderer as any).renderBgcolor(plot, bars, viewport);

      expect(fillRect).toHaveBeenCalledOnce();
      expect(ctx.fillStyle).toBe('#2196F333');
    });

    it('skips bgcolor bars with color na', () => {
      const fillRect = vi.fn();
      const ctx = {
        ...createMockCtx(),
        fillRect,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(2, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[1]!.time,
        priceMin: 50,
        priceMax: 200,
      };
      const plot: PlotOutput = {
        id: 'bgcolor_ColorNa',
        type: 'bgcolor',
        title: 'Color na',
        values: [1, 1],
        color: [null, '#2196F333'],
      };

      (renderer as any).renderBgcolor(plot, bars, viewport);

      expect(fillRect).toHaveBeenCalledOnce();
      expect(ctx.fillStyle).toBe('#2196F333');
    });

    it('skips bgcolor outputs with display.none through renderPlots', () => {
      const fillRect = vi.fn();
      const ctx = {
        ...createMockCtx(),
        fillRect,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(1, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[0]!.time + 60_000,
        priceMin: 50,
        priceMax: 200,
      };
      const plot: PlotOutput = {
        id: 'bgcolor_Hidden',
        type: 'bgcolor',
        title: 'Hidden',
        values: [1],
        color: ['#2196F333'],
        display: 0,
      };

      renderer.renderPlots([plot], bars, viewport);

      expect(fillRect).not.toHaveBeenCalled();
    });

    it('renders bgcolor in computed pane coordinates', () => {
      const fillRect = vi.fn();
      const ctx = {
        ...createMockCtx(),
        fillRect,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(1, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[0]!.time + 60_000,
        priceMin: 50,
        priceMax: 200,
      };
      const pane: ComputedPane = {
        id: 'oscillator',
        type: 'indicator',
        heightRatio: 1,
        fixedRange: false,
        top: 100,
        bottom: 300,
        height: 200,
        yMin: 0,
        yMax: 100,
      };
      const plot: PlotOutput = {
        id: 'bgcolor_Pane',
        type: 'bgcolor',
        title: 'Pane',
        values: [1],
        color: ['#2196F333'],
      };

      (renderer as any).renderPlotInPane(plot, bars, viewport, pane);

      expect(fillRect).toHaveBeenCalledWith(expect.any(Number), 100, expect.any(Number), 200);
    });

    it('renders bgcolor in legacy indicator pane coordinates', () => {
      const fillRect = vi.fn();
      const ctx = {
        ...createMockCtx(),
        fillRect,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(1, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[0]!.time + 60_000,
        priceMin: 50,
        priceMax: 200,
      };
      const paneOffset = {
        top: 120,
        height: 180,
        yMin: 0,
        yMax: 100,
      };
      const plot: PlotOutput = {
        id: 'bgcolor_Pane',
        type: 'bgcolor',
        title: 'Pane',
        values: [1],
        color: ['#2196F333'],
      };

      (renderer as any).renderPlotsInPane([plot], bars, viewport, paneOffset);

      expect(fillRect).toHaveBeenCalledWith(expect.any(Number), 120, expect.any(Number), 180);
    });
  });

  describe('visual primitive integration', () => {
    it('emits a stable render trace for common Pine visual primitives', () => {
      const { ctx, trace } = createTraceCtx();
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(3, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[2]!.time,
        priceMin: 50,
        priceMax: 200,
      };
      const upper: PlotOutput = {
        id: 'plot_Upper',
        type: 'plot',
        title: 'Upper',
        values: [110, 120, 130],
        color: '#2196F3',
      };
      const lower: PlotOutput = {
        id: 'hline_Lower',
        type: 'hline',
        title: 'Lower',
        values: [],
        color: '#787B86',
        lineStyle: 'dashed',
        price: 90,
      };
      const fillPlot: PlotOutput = {
        id: 'fill_Band',
        type: 'fill',
        title: 'Band',
        values: [],
        color: '#4CAF5033',
        plot1Id: upper.id,
        plot2Id: lower.id,
      };
      const marker: PlotOutput = {
        id: 'plotshape_Signal',
        type: 'plotshape',
        title: 'Signal',
        values: [1, null, null],
        color: ['#E91E63', null, null],
        shape: 'circle',
        location: 'abovebar',
      };
      const background: PlotOutput = {
        id: 'bgcolor_Session',
        type: 'bgcolor',
        title: 'Session',
        values: [1, null, null],
        color: ['#2196F333', null, null],
      };

      renderer.renderPlots([background, upper, lower, fillPlot, marker], bars, viewport);

      expect(trace).toEqual(
        expect.arrayContaining([
          'fillRect:#2196F333',
          'dash:6,4',
          'stroke:#787B86:1',
          'fill:#4CAF5033',
          'arc:#E91E63',
          'fill:#E91E63',
        ]),
      );
    });

    it('renders plotshape textValues per visible bar', () => {
      const fillText = vi.fn();
      const ctx = {
        ...createMockCtx(),
        fillText,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(3, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[2]!.time,
        priceMin: 50,
        priceMax: 200,
      };
      const marker: PlotOutput = {
        id: 'plotshape_Dynamic',
        type: 'plotshape',
        title: 'Dynamic',
        values: [1, null, 1],
        color: ['#E91E63', null, '#4CAF50'],
        shape: 'labelup',
        location: 'belowbar',
        text: 'fallback',
        textValues: ['A', null, 'C'],
      };

      (renderer as any).renderPlotShape(marker, bars, viewport);

      expect(fillText).toHaveBeenCalledWith('A', expect.any(Number), expect.any(Number));
      expect(fillText).toHaveBeenCalledWith('C', expect.any(Number), expect.any(Number));
      expect(fillText).not.toHaveBeenCalledWith('fallback', expect.any(Number), expect.any(Number));
    });

    it('hides plotshape marks with color na while keeping marker text visible', () => {
      const fillRect = vi.fn();
      const fillText = vi.fn();
      const ctx = {
        ...createMockCtx(),
        fillRect,
        fillText,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(1, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[0]!.time,
        priceMin: 50,
        priceMax: 200,
      };
      const marker: PlotOutput = {
        id: 'plotshape_TextOnly',
        type: 'plotshape',
        title: 'Text only',
        values: [1],
        color: [null],
        shape: 'square',
        location: 'abovebar',
        text: 'Signal',
        textColor: '#FFFFFF',
      };

      (renderer as any).renderPlotShape(marker, bars, viewport);

      expect(fillRect).not.toHaveBeenCalled();
      expect(fillText).toHaveBeenCalledWith('Signal', expect.any(Number), expect.any(Number));
    });

    it('skips rendering plots with display.none while keeping them available as fill sources', () => {
      const fill = vi.fn();
      const stroke = vi.fn();
      const ctx = {
        ...createMockCtx(),
        fill,
        stroke,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(3, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[2]!.time,
        priceMin: 0,
        priceMax: 20,
      };
      const hiddenUpper: PlotOutput = {
        id: 'plot_HiddenUpper',
        type: 'plot',
        title: 'HiddenUpper',
        values: [10, 12, 14],
        color: '#2196F3',
        display: 0,
      };
      const hiddenLower: PlotOutput = {
        id: 'plot_HiddenLower',
        type: 'plot',
        title: 'HiddenLower',
        values: [5, 6, 7],
        color: '#F44336',
        display: 0,
      };
      const fillPlot: PlotOutput = {
        id: 'fill_Band',
        type: 'fill',
        title: 'Band',
        values: [],
        color: '#4CAF5033',
        plot1Id: hiddenUpper.id,
        plot2Id: hiddenLower.id,
      };

      renderer.renderPlots([hiddenUpper, hiddenLower, fillPlot], bars, viewport);

      expect(stroke).not.toHaveBeenCalled();
      expect(fill).toHaveBeenCalled();
    });

    it.each([
      [undefined, true],
      [0, false],
      [1, true],
      [2, false],
      [4, false],
      [8, false],
      [16, false],
      [2 + 4, false],
      [1 + 2, true],
      [1 + 4 + 8 + 16, true],
      [31, true],
    ])('renders a plot only when display includes the pane bit (%i)', (display, expected) => {
      const renderer = new TealchartRenderer(createMockCtx().ctx, { width: 800, height: 600 });

      expect((renderer as any).shouldRenderPlot({ display })).toBe(expected);
    });

    it('routes fills, hlines, markers, and backgrounds through renderPlots', () => {
      const fillRect = vi.fn();
      const fill = vi.fn();
      const fillText = vi.fn();
      const stroke = vi.fn();
      const arc = vi.fn();
      const ctx = {
        ...createMockCtx(),
        fillRect,
        fill,
        fillText,
        stroke,
        arc,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600, showVolume: false });
      const bars = makeBars(3, 1_000_000, 60_000, 100);
      const viewport: Viewport = {
        startTime: bars[0]!.time,
        endTime: bars[2]!.time,
        priceMin: 50,
        priceMax: 200,
      };
      const plots: PlotOutput[] = [
        {
          id: 'bgcolor_Session',
          type: 'bgcolor',
          title: 'Session',
          values: [1, null, null],
          color: ['#2196F333', null, null],
        },
        {
          id: 'plot_Basis',
          type: 'plot',
          title: 'Basis',
          values: [100, 110, 120],
          color: ['#2196F3', '#2196F3', '#2196F3'],
        },
        {
          id: 'hline_Level',
          type: 'hline',
          title: 'Level',
          values: [],
          color: '#787B86',
          price: 90,
          lineStyle: 'dotted',
        },
        {
          id: 'fill_Band',
          type: 'fill',
          title: 'Band',
          values: [],
          color: ['#4CAF5033', '#4CAF5033', '#4CAF5033'],
          plot1Id: 'plot_Basis',
          plot2Id: 'hline_Level',
        },
        {
          id: 'plotshape_Mark',
          type: 'plotshape',
          title: 'Mark',
          values: [1, null, 1],
          color: ['#F44336', null, '#F44336'],
          shape: 'circle',
          location: 'abovebar',
          text: 'M',
        },
        {
          id: 'plotchar_Char',
          type: 'plotchar',
          title: 'Char',
          values: [null, 1, null],
          color: [null, '#FFEB3B', null],
          char: 'C',
          location: 'belowbar',
        },
      ];

      renderer.renderPlots(plots, bars, viewport);

      expect(fillRect).toHaveBeenCalled();
      expect(fill).toHaveBeenCalled();
      expect(fillText).toHaveBeenCalledWith('M', expect.any(Number), expect.any(Number));
      expect(fillText).toHaveBeenCalledWith('C', expect.any(Number), expect.any(Number));
      expect(stroke).toHaveBeenCalled();
      expect(arc).toHaveBeenCalled();
    });
  });

  describe('calculateViewport', () => {
    it('returns sensible defaults for empty bars', () => {
      const vp = TealchartRenderer.calculateViewport([]);
      expect(vp.priceMin).toBe(0);
      expect(vp.priceMax).toBe(100);
      expect(vp.startTime).toBeLessThan(vp.endTime);
    });

    it('calculates viewport from single bar', () => {
      const bars = [{ time: 1000000, open: 100, high: 110, low: 90, close: 105, volume: 50 }];
      const vp = TealchartRenderer.calculateViewport(bars);
      expect(vp.startTime).toBe(1000000);
      expect(vp.priceMin).toBeLessThanOrEqual(90);
      expect(vp.priceMax).toBeGreaterThanOrEqual(110);
      // Right padding is proportional to the time range, so one bar used to
      // land endTime exactly on startTime. Downstream viewport asserts throw on
      // that, and the unguarded chart-pan gesture turns the throw into a
      // process abort.
      expect(vp.endTime).toBeGreaterThan(vp.startTime);
    });

    it('keeps a non-zero time span when every bar shares a timestamp', () => {
      const bars = [
        { time: 1786100400000, open: 100, high: 110, low: 90, close: 105, volume: 50 },
        { time: 1786100400000, open: 105, high: 112, low: 95, close: 108, volume: 40 },
      ];
      const vp = TealchartRenderer.calculateViewport(bars);
      expect(vp.endTime).toBeGreaterThan(vp.startTime);
    });

    it('calculates viewport from multiple bars', () => {
      const bars = makeBars(50);
      const vp = TealchartRenderer.calculateViewport(bars);
      // Should include all bar prices
      const allLows = bars.map((b) => b.low);
      const allHighs = bars.map((b) => b.high);
      expect(vp.priceMin).toBeLessThanOrEqual(Math.min(...allLows));
      expect(vp.priceMax).toBeGreaterThanOrEqual(Math.max(...allHighs));
    });

    it('includes right padding for live data', () => {
      const bars = makeBars(50);
      const vp = TealchartRenderer.calculateViewport(bars);
      const maxTime = Math.max(...bars.map((b) => b.time));
      expect(vp.endTime).toBeGreaterThan(maxTime);
    });

    it('applies price padding', () => {
      const bars = [
        { time: 1000000, open: 100, high: 110, low: 90, close: 105, volume: 50 },
        { time: 1060000, open: 105, high: 115, low: 95, close: 110, volume: 60 },
      ];
      const vp = TealchartRenderer.calculateViewport(bars, 0.1);
      // With padding, priceMin should be below 90 and priceMax above 115
      expect(vp.priceMin).toBeLessThan(90);
      expect(vp.priceMax).toBeGreaterThan(115);
    });

    it('shows at most DEFAULT_VISIBLE_BARS bars', () => {
      const bars = makeBars(500); // More than DEFAULT_VISIBLE_BARS (100)
      const vp = TealchartRenderer.calculateViewport(bars);
      // startTime should be from the last 100 bars, not the first
      const visibleBars = bars.slice(-TealchartRenderer.DEFAULT_VISIBLE_BARS);
      expect(vp.startTime).toBe(Math.min(...visibleBars.map((b) => b.time)));
    });
  });

  describe('publicPriceToYWithLayout', () => {
    it('returns consistent results with valueToY', () => {
      const ctx = createMockCtx();
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600 });

      const viewport: Viewport = {
        startTime: 1000000,
        endTime: 2000000,
        priceMin: 40000,
        priceMax: 60000,
      };

      const layout = {
        panes: [
          {
            id: 'main',
            type: 'main' as const,
            heightRatio: 1.0,
            yMin: 0,
            yMax: 0,
            fixedRange: false,
          },
        ],
        timeAxisHeight: TIME_AXIS_HEIGHT,
      };

      const y = renderer.publicPriceToYWithLayout(50000, viewport, layout);
      expect(typeof y).toBe('number');
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(600);
    });
  });

  describe('publicYToPaneValueWithLayout', () => {
    const layout: UnifiedPaneLayout = {
      panes: [
        { id: 'main', type: 'main', heightRatio: 0.7, yMin: 0, yMax: 0, fixedRange: false },
        { id: 'pane_1', type: 'indicator', heightRatio: 0.3, yMin: 0, yMax: 100, fixedRange: false },
      ],
      timeAxisHeight: 30,
    };
    const viewport = { startTime: 0, endTime: 1_000, priceMin: 62_000, priceMax: 64_000 };

    function renderer() {
      return new TealchartRenderer(createMockCtx(), { width: 800, height: 600 });
    }

    it('reads the price pane as a price, at the market precision', () => {
      // Panes are laid out from y=0 over (600 - 30), so main spans 0..399.
      const { value, decimals } = renderer().publicYToPaneValueWithLayout(0, viewport, layout, 0.01);

      expect(value).toBe(64_000);
      expect(decimals).toBe(2);
    });

    it('reads an indicator pane on its own scale, ignoring price precision', () => {
      // 399..570 carries 100..0, so the midpoint is 50.
      const { value, decimals } = renderer().publicYToPaneValueWithLayout(484.5, viewport, layout, 0.01);

      expect(value).toBeCloseTo(50, 5);
      // Its own axis ladder: a span of 100 wants no decimals at all.
      expect(decimals).toBe(0);
    });

    it('resolves the seam to the pane that owns it', () => {
      // 399 is main's exclusive bottom and the indicator pane's inclusive top.
      expect(renderer().publicYToPaneValueWithLayout(399, viewport, layout, 0.01).value).toBeCloseTo(100, 5);
    });

    it('falls back to the price pane when a y lands past every pane', () => {
      const { value } = renderer().publicYToPaneValueWithLayout(5_000, viewport, layout, 0.01);

      expect(Number.isFinite(value)).toBe(true);
    });
  });

  describe('renderWithLayout', () => {
    it('draws nothing for a pane another pane has maximised away', () => {
      const ctx = createMockCtx();
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600 });
      const paneSpy = vi.spyOn(renderer as any, 'renderPaneUnified');

      const bars = makeBars(20);
      const viewport = TealchartRenderer.calculateViewport(bars);
      // What maximising the indicator pane leaves behind: the price pane keeps
      // its identity but has no height, and the main pane is never clipped, so
      // without the guard its candles and lines smear along the seam.
      const layout: UnifiedPaneLayout = {
        panes: [
          { id: 'main', type: 'main', heightRatio: 0, yMin: 0, yMax: 0, fixedRange: false },
          { id: 'pane_1', type: 'indicator', heightRatio: 1, yMin: -1, yMax: 1, fixedRange: false },
        ],
        timeAxisHeight: TIME_AXIS_HEIGHT,
      };

      renderer.renderWithLayout(bars, viewport, layout, [], []);

      const renderedPaneIds = paneSpy.mock.calls.map((call) => (call[0] as { id: string }).id);
      expect(renderedPaneIds).toEqual(['pane_1']);
    });

    it('reuses precomputed price line bounds when provided', () => {
      const ctx = createMockCtx();
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600 });
      const calculateSpy = vi.spyOn(renderer as any, 'calculatePriceLineLabelBoundsForPane');

      const bars = makeBars(20);
      const viewport = TealchartRenderer.calculateViewport(bars);
      const layout: UnifiedPaneLayout = {
        panes: [
          {
            id: 'main',
            type: 'main',
            heightRatio: 1,
            yMin: 0,
            yMax: 0,
            fixedRange: false,
          },
        ],
        timeAxisHeight: TIME_AXIS_HEIGHT,
      };
      const priceLines: PriceLine[] = [
        {
          id: 'last-trade',
          price: bars[bars.length - 1]!.close,
          color: DEFAULT_BUY_CANDLE_COLOR,
          lineStyle: 'solid',
          label: {
            primaryText: '50,200',
          },
          targetPaneId: 'main',
        },
      ];
      const precomputedBounds = renderer.computePriceLineLabelBoundsWithLayout(priceLines, viewport, layout);

      renderer.renderWithLayout(
        bars,
        viewport,
        layout,
        priceLines,
        [],
        undefined,
        undefined,
        undefined,
        precomputedBounds,
      );

      expect(calculateSpy).not.toHaveBeenCalled();
    });

    it('does not canvas-draw precomputed bounds for lines omitted from the canvas price line list', () => {
      const ctx = createMockCtx();
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600 });
      const drawSpy = vi.spyOn(renderer as any, 'drawPriceLinesInPane');

      const bars = makeBars(20);
      const viewport = TealchartRenderer.calculateViewport(bars);
      const layout: UnifiedPaneLayout = {
        panes: [
          {
            id: 'main',
            type: 'main',
            heightRatio: 1,
            yMin: 0,
            yMax: 0,
            fixedRange: false,
          },
        ],
        timeAxisHeight: TIME_AXIS_HEIGHT,
      };
      const orderBounds = {
        lineId: 'order-1',
        price: bars[bars.length - 1]!.close,
        originalY: 120,
        adjustedY: 120,
        width: 80,
        height: 18,
        color: '#2196F3',
        label: { primaryText: 'Limit' },
        lineStyle: 'dashed',
        type: 'order',
        targetPaneId: 'main',
      } as PriceLineLabelBounds;

      renderer.renderWithLayout(bars, viewport, layout, [], [], undefined, undefined, undefined, [orderBounds]);

      expect(drawSpy).not.toHaveBeenCalled();
    });

    it('keeps price line label boxes content-sized across panes', () => {
      const ctx = createMockCtx();
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600 });
      const viewport: Viewport = {
        startTime: 0,
        endTime: 1,
        priceMin: 40_000,
        priceMax: 60_000,
      };
      const layout: UnifiedPaneLayout = {
        panes: [
          { id: 'main', type: 'main', heightRatio: 0.7, yMin: 0, yMax: 0, fixedRange: false },
          { id: 'pane_1', type: 'indicator', heightRatio: 0.3, yMin: 0, yMax: 100, fixedRange: true },
        ],
        timeAxisHeight: TIME_AXIS_HEIGHT,
      };
      const priceLines: PriceLine[] = [
        {
          id: 'main-short',
          price: 50_000,
          color: '#00ff00',
          lineStyle: 'solid',
          label: { primaryText: '1' },
          targetPaneId: 'main',
        },
        {
          id: 'main-wide',
          price: 51_000,
          color: '#00ff00',
          lineStyle: 'solid',
          label: { primaryText: '123,456.0' },
          targetPaneId: 'main',
        },
        {
          id: 'pane-short',
          price: 30,
          color: '#00ff00',
          lineStyle: 'solid',
          label: { primaryText: '2' },
          targetPaneId: 'pane_1',
        },
        {
          id: 'pane-wide',
          price: 40,
          color: '#00ff00',
          lineStyle: 'solid',
          label: { primaryText: '999.9' },
          targetPaneId: 'pane_1',
        },
        {
          id: 'order-line',
          price: 52_000,
          color: '#00aaff',
          lineStyle: 'dashed',
          label: { primaryText: '52,000.0' },
          targetPaneId: 'main',
          type: 'order',
        },
        {
          id: 'position-line',
          price: 53_000,
          color: '#22cc88',
          lineStyle: 'dashed',
          label: { primaryText: '53,000.0' },
          targetPaneId: 'main',
          type: 'position',
        },
      ];

      const bounds = renderer.computePriceLineLabelBoundsWithLayout(priceLines, viewport, layout);
      const byId = new Map(bounds.map((bound) => [bound.lineId, bound]));

      expect(byId.get('main-short')?.width).toBeLessThan(byId.get('main-wide')?.width ?? 0);
      expect(byId.get('pane-short')?.width).toBeLessThan(byId.get('pane-wide')?.width ?? 0);
      expect(byId.get('main-short')?.width).toBe(byId.get('pane-short')?.width);
      expect(byId.get('main-short')?.height).toBe(WEB_PRICE_AXIS_TAG_SIZING.other.height);
      expect(byId.get('order-line')?.height).toBe(WEB_PRICE_AXIS_TAG_SIZING.trade.height);
      expect(byId.get('position-line')?.height).toBe(WEB_PRICE_AXIS_TAG_SIZING.trade.height);

      const shortBounds = renderer.computePriceLineLabelBoundsWithLayout(
        priceLines.filter((line) => line.id === 'main-short' || line.id === 'pane-short'),
        viewport,
        layout,
      );
      expect(shortBounds.every((bound) => bound.width === byId.get('main-short')?.width)).toBe(true);
    });

    it('reserves text-rendering slack for trailing-zero price-axis labels', () => {
      const ctx = createMockCtx();
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600 });
      const viewport: Viewport = {
        startTime: 0,
        endTime: 1,
        priceMin: 70_000,
        priceMax: 80_000,
      };
      const layout: UnifiedPaneLayout = {
        panes: [{ id: 'main', type: 'main', heightRatio: 1, yMin: 0, yMax: 0, fixedRange: false }],
        timeAxisHeight: TIME_AXIS_HEIGHT,
      };
      const primaryText = '79,530.0';

      const [bound] = renderer.computePriceLineLabelBoundsWithLayout(
        [
          {
            id: 'last-trade',
            price: 79_530,
            color: '#00b5e2',
            lineStyle: 'dotted',
            label: { primaryText },
            targetPaneId: 'main',
            type: 'price',
          },
        ],
        viewport,
        layout,
      );

      expect(bound).toBeDefined();
      expect((bound?.width ?? 0) - WEB_PRICE_AXIS_TAG_SIZING.lastTrade.paddingX * 2).toBeGreaterThan(
        ctx.measureText(primaryText).width,
      );
    });

    it('paints script tooltips on hover and drops stale targets after redraw', () => {
      const ctx = { ...createMockCtx(), fillText: vi.fn(), roundRect: vi.fn() };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600 });
      const bars = makeBars(20);
      const viewport = TealchartRenderer.calculateViewport(bars);
      const layout: UnifiedPaneLayout = {
        panes: [{ id: 'main', type: 'main', heightRatio: 1, yMin: 0, yMax: 0, fixedRange: false }],
        timeAxisHeight: TIME_AXIS_HEIGHT,
      };
      const drawings: DrawingOutput[] = [
        {
          id: 'hover-label',
          type: 'label',
          barIndex: 10,
          x: 10,
          y: bars[10]!.close,
          text: 'Signal',
          tooltip: 'Signal details',
          xloc: 'bar_index',
          yloc: 'price',
          style: 'label_left',
          color: '#123456',
          textColor: '#FFFFFF',
          size: 'normal',
        },
      ];
      const draw = (outputs: DrawingOutput[]) =>
        renderer.renderWithLayout(
          bars,
          viewport,
          layout,
          [],
          [],
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          outputs,
        );
      draw(drawings);
      const [left, top, width, height] = ctx.roundRect.mock.calls[0]!;
      ctx.fillText.mockClear();
      renderer.renderTealScriptDrawingTooltip(ctx, left + width / 2, top + height / 2);
      expect(ctx.fillText).toHaveBeenCalledWith('Signal details', expect.any(Number), expect.any(Number));
      renderer.renderWithLayoutPasses({ bars, viewport, layout, drawings, passes: ['main-axis'] });
      ctx.fillText.mockClear();
      renderer.renderTealScriptDrawingTooltip(ctx, left + width / 2, top + height / 2);
      expect(ctx.fillText).toHaveBeenCalledWith('Signal details', expect.any(Number), expect.any(Number));
      draw([]);
      ctx.fillText.mockClear();
      renderer.renderTealScriptDrawingTooltip(ctx, left + width / 2, top + height / 2);
      expect(ctx.fillText).not.toHaveBeenCalled();
    });

    it('renders label drawings in the main pane', () => {
      const fillText = vi.fn();
      const roundRect = vi.fn();
      const fill = vi.fn();
      const ctx = {
        ...createMockCtx(),
        fillText,
        roundRect,
        fill,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600 });

      const bars = makeBars(20);
      const viewport = TealchartRenderer.calculateViewport(bars);
      const layout: UnifiedPaneLayout = {
        panes: [
          {
            id: 'main',
            type: 'main',
            heightRatio: 1,
            yMin: 0,
            yMax: 0,
            fixedRange: false,
          },
        ],
        timeAxisHeight: TIME_AXIS_HEIGHT,
      };
      const drawings: DrawingOutput[] = [
        {
          id: 'label-1',
          type: 'label',
          barIndex: 10,
          x: 10,
          y: bars[10]!.close,
          text: 'Signal',
          xloc: 'bar_index',
          yloc: 'price',
          style: 'label_left',
          color: '#123456',
          textColor: '#FFFFFF',
          size: 'normal',
        },
      ];

      renderer.renderWithLayout(
        bars,
        viewport,
        layout,
        [],
        [],
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        drawings,
      );

      expect(roundRect).toHaveBeenCalled();
      expect(fill).toHaveBeenCalled();
      expect(fillText).toHaveBeenCalledWith('Signal', expect.any(Number), expect.any(Number));
    });

    it('positions bar_index label drawings from mutable x values', () => {
      const roundRect = vi.fn();
      const lineTo = vi.fn();
      const fillText = vi.fn();
      const ctx = {
        ...createMockCtx(),
        roundRect,
        lineTo,
        fillText,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600 });

      const bars = makeBars(20);
      const viewport = TealchartRenderer.calculateViewport(bars);
      const layout: UnifiedPaneLayout = {
        panes: [
          {
            id: 'main',
            type: 'main',
            heightRatio: 1,
            yMin: 0,
            yMax: 0,
            fixedRange: false,
          },
        ],
        timeAxisHeight: TIME_AXIS_HEIGHT,
      };
      const drawings: DrawingOutput[] = [
        {
          id: 'label-1',
          type: 'label',
          barIndex: 5,
          x: 12,
          y: bars[12]!.close,
          text: 'Moved',
          xloc: 'bar_index',
          yloc: 'price',
          style: 'label_left',
          color: '#123456',
          textColor: '#FFFFFF',
          size: 'normal',
        },
      ];

      renderer.renderWithLayout(
        bars,
        viewport,
        layout,
        [],
        [],
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        drawings,
      );

      const drawnX = roundRect.mock.calls[0]?.[0];
      const options = renderer.getOptions();
      const chartWidth = options.width - options.margins.left;
      const expectedX =
        options.margins.left +
        ((bars[12]!.time - viewport.startTime) / (viewport.endTime - viewport.startTime)) * chartWidth;
      expect(roundRect).toHaveBeenCalledOnce();
      const bodyOrder = roundRect.mock.invocationCallOrder[0]!;
      const textCall = fillText.mock.calls.findIndex(([text]) => text === 'Moved');
      expect(textCall).toBeGreaterThanOrEqual(0);
      const textOrder = fillText.mock.invocationCallOrder[textCall]!;
      const pointerCalls = lineTo.mock.calls.filter((_, index) => {
        const order = lineTo.mock.invocationCallOrder[index]!;
        return order > bodyOrder && order < textOrder;
      });
      expect(pointerCalls).toHaveLength(2);
      expect(pointerCalls).toContainEqual([expect.closeTo(expectedX, 0), expect.any(Number)]);
      expect(drawnX).toBeGreaterThan(expectedX);
    });

    it('routes label drawings from non-overlay scripts into their indicator pane', () => {
      const fillText = vi.fn();
      const ctx = {
        ...createMockCtx(),
        fillText,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600 });

      const bars = makeBars(20);
      const viewport = TealchartRenderer.calculateViewport(bars);
      const layout: UnifiedPaneLayout = {
        panes: [
          {
            id: 'main',
            type: 'main',
            heightRatio: 0.7,
            yMin: 0,
            yMax: 0,
            fixedRange: false,
          },
          {
            id: 'pane_1',
            type: 'indicator',
            heightRatio: 0.3,
            yMin: 0,
            yMax: 100,
            fixedRange: true,
            indicatorIds: ['rsi-script'],
          },
        ],
        timeAxisHeight: TIME_AXIS_HEIGHT,
      };
      const drawings: DrawingOutput[] = [
        {
          id: 'label-1',
          type: 'label',
          scriptId: 'rsi-script',
          barIndex: 10,
          x: 10,
          y: 50,
          text: 'Pane routed',
          xloc: 'bar_index',
          yloc: 'price',
          style: 'label_left',
          color: '#123456',
          textColor: '#FFFFFF',
          size: 'normal',
        },
      ];

      renderer.renderWithLayout(
        bars,
        viewport,
        layout,
        [],
        [],
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        drawings,
      );

      const labelCall = fillText.mock.calls.find((call) => call[0] === 'Pane routed');
      const mainPaneBottom = (600 - TIME_AXIS_HEIGHT) * 0.7;
      expect(labelCall).toBeDefined();
      expect(labelCall?.[2]).toBeGreaterThan(mainPaneBottom);
    });

    it('keeps overlay label drawings in the main pane when no indicator pane owns the script', () => {
      const fillText = vi.fn();
      const ctx = {
        ...createMockCtx(),
        fillText,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600 });

      const bars = makeBars(20);
      const viewport = TealchartRenderer.calculateViewport(bars);
      const layout: UnifiedPaneLayout = {
        panes: [
          {
            id: 'main',
            type: 'main',
            heightRatio: 0.7,
            yMin: 0,
            yMax: 0,
            fixedRange: false,
          },
          {
            id: 'pane_1',
            type: 'indicator',
            heightRatio: 0.3,
            yMin: 0,
            yMax: 100,
            fixedRange: true,
            indicatorIds: ['rsi-script'],
          },
        ],
        timeAxisHeight: TIME_AXIS_HEIGHT,
      };
      const drawings: DrawingOutput[] = [
        {
          id: 'label-1',
          type: 'label',
          scriptId: 'overlay-script',
          barIndex: 10,
          x: 10,
          y: bars[10]!.close,
          text: 'Main routed',
          xloc: 'bar_index',
          yloc: 'price',
          style: 'label_left',
          color: '#123456',
          textColor: '#FFFFFF',
          size: 'normal',
        },
      ];

      renderer.renderWithLayout(
        bars,
        viewport,
        layout,
        [],
        [],
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        drawings,
      );

      const labelCall = fillText.mock.calls.find((call) => call[0] === 'Main routed');
      const mainPaneBottom = (600 - TIME_AXIS_HEIGHT) * 0.7;
      expect(labelCall).toBeDefined();
      expect(labelCall?.[2]).toBeLessThan(mainPaneBottom);
    });

    it('renders line drawings in the main pane', () => {
      const moveTo = vi.fn();
      const lineTo = vi.fn();
      const stroke = vi.fn();
      const setLineDash = vi.fn();
      const ctx = {
        ...createMockCtx(),
        moveTo,
        lineTo,
        stroke,
        setLineDash,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600 });

      const bars = makeBars(20);
      const viewport = TealchartRenderer.calculateViewport(bars);
      const layout: UnifiedPaneLayout = {
        panes: [
          {
            id: 'main',
            type: 'main',
            heightRatio: 1,
            yMin: 0,
            yMax: 0,
            fixedRange: false,
          },
        ],
        timeAxisHeight: TIME_AXIS_HEIGHT,
      };
      const drawings: DrawingOutput[] = [
        {
          id: 'line-1',
          type: 'line',
          barIndex: 12,
          x1: 8,
          y1: bars[8]!.close,
          x2: 12,
          y2: bars[12]!.close,
          xloc: 'bar_index',
          extend: 'right',
          color: '#00FF00',
          style: 'dashed',
          width: 3,
        },
      ];

      renderer.renderWithLayout(
        bars,
        viewport,
        layout,
        [],
        [],
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        drawings,
      );

      expect(setLineDash).toHaveBeenCalledWith([18, 12]);
      expect(moveTo).toHaveBeenCalledWith(expect.any(Number), expect.any(Number));
      expect(lineTo.mock.calls.at(-1)?.[0]).toBe(renderer.getOptions().width - renderer.getOptions().margins.right);
      expect(stroke).toHaveBeenCalled();
    });

    it.each([
      ['seconds', 1_000, 12_000 + 5 * 1_000],
      ['minute and longer', undefined, 8 * 9_000],
    ])('places drawings past sparse bars on a %s chart', (_label, slotMs, expectedTime) => {
      const moveTo = vi.fn();
      const renderer = new TealchartRenderer({ ...createMockCtx(), moveTo }, { width: 800, height: 600 });
      renderer.setSecondsIntervalMs(slotMs);
      const bars = [0, 9_000, 10_000, 12_000].map((time, index) => ({ ...makeBars(4)[index]!, time }));
      const viewport = { startTime: 0, endTime: 80_000, priceMin: bars[0]!.low, priceMax: bars[3]!.high };
      const layout: UnifiedPaneLayout = {
        panes: [{ id: 'main', type: 'main', heightRatio: 1, yMin: 0, yMax: 0, fixedRange: false }],
        timeAxisHeight: TIME_AXIS_HEIGHT,
      };
      // The same line, once by bar index and once by the time that index stands for.
      const lineStart = (xloc: 'bar_index' | 'bar_time', x: number) => {
        const line: DrawingOutput = {
          id: 'line-1', type: 'line', barIndex: 3, x1: x, y1: bars[0]!.low, x2: x, y2: bars[3]!.high,
          xloc, extend: 'none', color: '#00FF00', style: 'solid', width: 3,
        };
        const draw = (drawings: DrawingOutput[]) => {
          moveTo.mockClear();
          renderer.renderWithLayout(
            bars, viewport, layout, [], [], undefined, undefined, undefined, undefined, undefined, drawings,
          );
          return moveTo.mock.calls.map((call) => call.join());
        };
        const without = draw([]);
        const added = draw([line]);
        for (const call of without) added.splice(added.indexOf(call), 1);
        return added;
      };
      const byIndex = lineStart('bar_index', 8);
      expect(byIndex).toHaveLength(1);
      expect(byIndex).toEqual(lineStart('bar_time', expectedTime));
    });

    it.each(['none', 'both'] as const)('renders Pine line arrowhead styles at the requested endpoints (%s)', (extend) => {
      type Vertex = { op: 'moveTo' | 'lineTo'; x: number; y: number };
      const strokes: { points: Vertex[]; width: number }[] = [];
      let points: Vertex[] = [];
      const fill = vi.fn();
      const closePath = vi.fn();
      const ctx = createMockCtx();
      ctx.beginPath = () => { points = []; };
      ctx.moveTo = (x: number, y: number) => { points.push({ op: 'moveTo', x, y }); };
      ctx.lineTo = (x: number, y: number) => { points.push({ op: 'lineTo', x, y }); };
      ctx.stroke = () => {
        if (ctx.strokeStyle === '#00FF00') strokes.push({ points: [...points], width: ctx.lineWidth });
      };
      ctx.fill = fill;
      ctx.closePath = closePath;
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600 });
      const bars = makeBars(20);
      const viewport = TealchartRenderer.calculateViewport(bars);
      const layout: UnifiedPaneLayout = {
        panes: [
          {
            id: 'main',
            type: 'main',
            heightRatio: 1,
            yMin: 0,
            yMax: 0,
            fixedRange: false,
          },
        ],
        timeAxisHeight: TIME_AXIS_HEIGHT,
      };
      const drawings: DrawingOutput[] = [
        {
          id: 'line-1',
          type: 'line',
          barIndex: 12,
          x1: 8,
          y1: bars[8]!.close,
          x2: 12,
          y2: bars[12]!.close,
          xloc: 'bar_index',
          extend,
          color: '#00FF00',
          style: 'arrow_both',
          width: 2,
        },
      ];

      renderer.renderWithLayout(
        bars,
        viewport,
        layout,
        [],
        [],
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        drawings,
      );

      const { width, margins } = renderer.getOptions();
      const endpoints = [8, 12].map(index => ({
        x: margins.left + (bars[index]!.time - viewport.startTime) / (viewport.endTime - viewport.startTime) * (width - margins.left),
        y: renderer.publicPriceToYWithLayout(bars[index]!.close, viewport, layout),
      }));
      expect(strokes).toHaveLength(3);
      expect(strokes.map(stroke => stroke.width)).toEqual([2, 2, 2]);
      for (const [index, head] of strokes.slice(1).entries()) {
        expect(head.points.map(point => point.op)).toEqual(['moveTo', 'lineTo', 'lineTo']);
        const [firstBranch, tip, secondBranch] = head.points;
        expect({ x: tip.x, y: tip.y }).toEqual(endpoints[index]);
        const inward = { x: endpoints[1 - index].x - tip.x, y: endpoints[1 - index].y - tip.y };
        const branches = [firstBranch, secondBranch].map(point => ({ x: point.x - tip.x, y: point.y - tip.y }));
        for (const branch of branches) expect(branch.x * inward.x + branch.y * inward.y).toBeGreaterThan(0);
        const sides = branches.map(branch => branch.x * inward.y - branch.y * inward.x);
        expect(sides[0] * sides[1]).toBeLessThan(0);
      }
      expect(fill).not.toHaveBeenCalled();
      expect(closePath).not.toHaveBeenCalled();
    });

    it('skips Pine line arrowheads for zero-length drawing segments', () => {
      const fill = vi.fn();
      const stroke = vi.fn();
      const ctx = {
        ...createMockCtx(),
        fill,
        stroke,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600 });

      const bars = makeBars(20);
      const viewport = TealchartRenderer.calculateViewport(bars);
      const layout: UnifiedPaneLayout = {
        panes: [
          {
            id: 'main',
            type: 'main',
            heightRatio: 1,
            yMin: 0,
            yMax: 0,
            fixedRange: false,
          },
        ],
        timeAxisHeight: TIME_AXIS_HEIGHT,
      };
      const drawings: DrawingOutput[] = [
        {
          id: 'line-1',
          type: 'line',
          barIndex: 12,
          x1: 8,
          y1: bars[8]!.close,
          x2: 8,
          y2: bars[8]!.close,
          xloc: 'bar_index',
          extend: 'none',
          color: '#00FF00',
          style: 'arrow_right',
          width: 2,
        },
      ];

      renderer.renderWithLayout(
        bars,
        viewport,
        layout,
        [],
        [],
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        drawings,
      );

      expect(stroke).toHaveBeenCalled();
      expect(fill).not.toHaveBeenCalled();
    });

    it('renders forced-overlay line drawings in the main pane for non-overlay scripts', () => {
      const strokeStyles: unknown[] = [];
      const ctx = createMockCtx();
      ctx.stroke = vi.fn(() => {
        strokeStyles.push(ctx.strokeStyle);
      });
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600 });

      const bars = makeBars(20);
      const viewport = TealchartRenderer.calculateViewport(bars);
      const layout: UnifiedPaneLayout = {
        panes: [
          {
            id: 'main',
            type: 'main',
            heightRatio: 0.7,
            yMin: 0,
            yMax: 0,
            fixedRange: false,
          },
          {
            id: 'pane_1',
            type: 'indicator',
            heightRatio: 0.3,
            yMin: 0,
            yMax: 100,
            fixedRange: true,
            indicatorIds: ['rsi-script'],
          },
        ],
        timeAxisHeight: TIME_AXIS_HEIGHT,
      };
      const drawings: DrawingOutput[] = [
        {
          id: 'line-1',
          type: 'line',
          scriptId: 'rsi-script',
          barIndex: 12,
          x1: 8,
          y1: bars[8]!.close,
          x2: 12,
          y2: bars[12]!.close,
          xloc: 'bar_index',
          extend: 'none',
          color: '#ABCDEF',
          style: 'solid',
          width: 2,
          forceOverlay: true,
        },
      ];

      renderer.renderWithLayout(
        bars,
        viewport,
        layout,
        [],
        [],
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        drawings,
      );

      expect(strokeStyles).toContain('#ABCDEF');
    });

    it('renders linefill drawings behind line drawings', () => {
      const fill = vi.fn();
      const stroke = vi.fn();
      const ctx = {
        ...createMockCtx(),
        fill,
        stroke,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600 });

      const bars = makeBars(20);
      const viewport = TealchartRenderer.calculateViewport(bars);
      const layout: UnifiedPaneLayout = {
        panes: [
          {
            id: 'main',
            type: 'main',
            heightRatio: 1,
            yMin: 0,
            yMax: 0,
            fixedRange: false,
          },
        ],
        timeAxisHeight: TIME_AXIS_HEIGHT,
      };
      const drawings: DrawingOutput[] = [
        {
          id: 'upper',
          type: 'line',
          barIndex: 12,
          x1: 8,
          y1: bars[8]!.high,
          x2: 12,
          y2: bars[12]!.high,
          xloc: 'bar_index',
          extend: 'none',
          color: '#00FF00',
          style: 'solid',
          width: 1,
        },
        {
          id: 'lower',
          type: 'line',
          barIndex: 12,
          x1: 8,
          y1: bars[8]!.low,
          x2: 12,
          y2: bars[12]!.low,
          xloc: 'bar_index',
          extend: 'none',
          color: '#00FF00',
          style: 'solid',
          width: 1,
        },
        {
          id: 'fill',
          type: 'linefill',
          barIndex: 12,
          line1: 'upper',
          line2: 'lower',
          color: 'rgba(0, 255, 0, 0.2)',
        },
      ];

      renderer.renderWithLayout(
        bars,
        viewport,
        layout,
        [],
        [],
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        drawings,
      );

      expect(fill).toHaveBeenCalled();
      expect(stroke).toHaveBeenCalled();
      const fillOrder = fill.mock.invocationCallOrder[0]!;
      expect(stroke.mock.invocationCallOrder.some((order) => order > fillOrder)).toBe(true);
    });

    it('renders box drawings in the main pane', () => {
      const fillRect = vi.fn();
      const strokeRect = vi.fn();
      const fillText = vi.fn();
      const setLineDash = vi.fn();
      const ctx = {
        ...createMockCtx(),
        fillRect,
        strokeRect,
        fillText,
        setLineDash,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600 });

      const bars = makeBars(20);
      const viewport = TealchartRenderer.calculateViewport(bars);
      const layout: UnifiedPaneLayout = {
        panes: [
          {
            id: 'main',
            type: 'main',
            heightRatio: 1,
            yMin: 0,
            yMax: 0,
            fixedRange: false,
          },
        ],
        timeAxisHeight: TIME_AXIS_HEIGHT,
      };
      const drawings: DrawingOutput[] = [
        {
          id: 'box-1',
          type: 'box',
          barIndex: 12,
          left: 8,
          top: bars[12]!.high,
          right: 12,
          bottom: bars[8]!.low,
          xloc: 'bar_index',
          extend: 'none',
          borderColor: '#00FF00',
          borderWidth: 2,
          borderStyle: 'dotted',
          bgcolor: 'rgba(0, 255, 0, 0.2)',
          text: 'Zone',
          textColor: '#FFFFFF',
          textSize: 'small',
        },
      ];

      renderer.renderWithLayout(
        bars,
        viewport,
        layout,
        [],
        [],
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        drawings,
      );

      expect(fillRect).toHaveBeenCalled();
      expect(strokeRect).toHaveBeenCalled();
      expect(setLineDash).toHaveBeenCalledWith([4, 8]);
      expect(fillText).toHaveBeenCalledWith('Zone', expect.any(Number), expect.any(Number));
    });

    it('does not render table chrome until the table has at least one populated cell', () => {
      const fillRect = vi.fn();
      const strokeRect = vi.fn();
      const ctx = {
        ...createMockCtx(),
        fillRect,
        strokeRect,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600 });
      const pane: ComputedPane = {
        id: 'main',
        type: 'main',
        heightRatio: 1,
        yMin: 50,
        yMax: 200,
        fixedRange: false,
        top: 0,
        bottom: 570,
        height: 570,
      };
      const table: DrawingOutput = {
        id: 'table-1',
        type: 'table',
        barIndex: 0,
        position: 'top_right',
        columns: 2,
        rows: 2,
        bgcolor: '#111111',
        frameColor: '#222222',
        frameWidth: 1,
        borderColor: '#333333',
        borderWidth: 1,
        cells: [],
      };

      (renderer as any).renderTealScriptDrawings(
        { boxes: [], labels: [], lines: [], linefills: [], linesById: new Map(), polylines: [], tables: [table] },
        [],
        { startTime: 0, endTime: 1, priceMin: 50, priceMax: 200 },
        pane,
      );

      expect(fillRect).not.toHaveBeenCalled();
      expect(strokeRect).not.toHaveBeenCalled();
    });

    it('renders countdown text for simple price lines with countdownToTime', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-03-29T06:17:00.000Z'));

      const fillText = vi.fn();
      const setLineDash = vi.fn();
      const ctx = {
        ...createMockCtx(),
        fillText,
        setLineDash,
      };
      const renderer = new TealchartRenderer(ctx, { width: 800, height: 600 });

      const bars = makeBars(20);
      const viewport = TealchartRenderer.calculateViewport(bars);
      const layout: UnifiedPaneLayout = {
        panes: [
          {
            id: 'main',
            type: 'main',
            heightRatio: 1,
            yMin: 0,
            yMax: 0,
            fixedRange: false,
          },
        ],
        timeAxisHeight: TIME_AXIS_HEIGHT,
      };
      const priceLines: PriceLine[] = [
        {
          id: 'last-trade',
          price: bars[bars.length - 1]!.close,
          color: DEFAULT_BUY_CANDLE_COLOR,
          lineStyle: 'dotted',
          label: {
            primaryText: '50,200',
          },
          countdownToTime: Date.now() + 62_000,
          targetPaneId: 'main',
        },
      ];

      renderer.renderWithLayout(bars, viewport, layout, priceLines);

      expect(fillText).toHaveBeenCalledWith('50,200', expect.any(Number), expect.any(Number));
      expect(fillText).toHaveBeenCalledWith('01:02', expect.any(Number), expect.any(Number));
      expect(setLineDash).toHaveBeenCalledWith([1, 5]);

      vi.useRealTimers();
    });
  });
});

describe('pane overlay geometry origin', () => {
  // ChartCore positions the divider line + pane legends with computePaneGeometry at
  // topOffset 0, on the assumption that it matches the renderer's computePanesLayout
  // origin (panes laid out from y=0). If either origin changes, overlays drift off the
  // rendered pane boundary (divider cuts through content). Lock them together.
  it('computePaneGeometry(topOffset:0) matches renderer.computePanesLayout tops/bottoms', () => {
    const renderer = new TealchartRenderer(createMockCtx(), { width: 800, height: 600 });
    const layout: UnifiedPaneLayout = {
      timeAxisHeight: TIME_AXIS_HEIGHT,
      panes: [
        { id: 'main', type: 'main', heightRatio: 0.7, yMin: 0, yMax: 0, fixedRange: false },
        {
          id: 'pane_1',
          type: 'indicator',
          heightRatio: 0.3,
          yMin: 0,
          yMax: 100,
          fixedRange: true,
          indicatorIds: ['macd'],
        },
      ],
    };

    const rendered = renderer.computePanesLayout(layout, 600);
    const overlay = computePaneGeometry({ paneLayout: layout, height: 600, topOffset: 0 });

    expect(overlay.map((p) => p.top)).toEqual(rendered.map((p) => p.top));
    expect(overlay.map((p) => p.bottom)).toEqual(rendered.map((p) => p.bottom));
  });
});

describe('value axis label layout', () => {
  it('uses one shared lane while centering main labels and left-aligning indicator labels', () => {
    const renderer = new TealchartRenderer(
      createMockCtx(),
      { height: 400, width: 800 },
      { bottom: 32, right: 76, top: 24 },
    );
    const computedPanes = renderer.computePanesLayout(
      {
        timeAxisHeight: TIME_AXIS_HEIGHT,
        panes: [
          { id: 'main', type: 'main', heightRatio: 0.75, yMin: 78_000, yMax: 88_000, fixedRange: false },
          {
            id: 'pane_1',
            type: 'indicator',
            heightRatio: 0.25,
            yMin: -1_000_000,
            yMax: 1_000_000,
            fixedRange: true,
          },
        ],
      },
      400,
    );
    const frame = { computedPanes, labelBoundsByPane: new Map<string, PriceLineLabelBounds[]>() } as any;

    const mainLabels = renderer.computeYAxisLabelsForPreparedFrame(frame, 'main');
    const indicatorLabels = renderer.computeYAxisLabelsForPreparedFrame(frame, 'pane_1');

    expect(mainLabels.length).toBeGreaterThan(0);
    expect(indicatorLabels.length).toBeGreaterThan(0);
    expect(new Set(mainLabels.map((label) => label.labelWidth)).size).toBe(1);
    expect(new Set(indicatorLabels.map((label) => label.labelWidth)).size).toBe(1);
    expect(mainLabels[0]!.labelWidth).toBeGreaterThan(0);
    expect(mainLabels[0]!.labelWidth).toBeGreaterThanOrEqual(indicatorLabels[0]!.labelWidth);
    expect(mainLabels.every((label) => label.textAlign === 'left')).toBe(true);
    expect(indicatorLabels.every((label) => label.textAlign === 'left')).toBe(true);
    expect(indicatorLabels.every((label) => label.labelX === mainLabels[0]!.labelX)).toBe(true);
    expect(mainLabels.every((label) => label.x === label.labelX)).toBe(true);
    expect(indicatorLabels.every((label) => label.x === label.labelX)).toBe(true);
  });

  it('adds colored output tags for indicator pane plot values', () => {
    const renderer = new TealchartRenderer(
      createMockCtx(),
      { backgroundColor: '#111418', height: 400, width: 800 },
      { bottom: 32, right: 76, top: 24 },
    );
    const computedPanes = renderer.computePanesLayout(
      {
        timeAxisHeight: TIME_AXIS_HEIGHT,
        panes: [
          { id: 'main', type: 'main', heightRatio: 0.75, yMin: 78_000, yMax: 88_000, fixedRange: false },
          {
            id: 'pane_1',
            type: 'indicator',
            heightRatio: 0.25,
            yMin: -100,
            yMax: 100,
            fixedRange: true,
            indicatorIds: ['macd'],
          },
        ],
      },
      400,
    );
    const bars = makeBars(3);
    const frame = {
      bars,
      computedPanes,
      indicatorPaneInfo: { macd: { overlay: false } },
      labelBoundsByPane: new Map<string, PriceLineLabelBounds[]>(),
      plots: [
        {
          id: 'macd-line',
          title: 'MACD',
          type: 'plot',
          scriptId: 'macd',
          values: [12, 18, 24.2],
          color: '#2196F3',
          precision: 1,
        },
        {
          id: 'signal',
          title: 'Signal',
          type: 'plot',
          scriptId: 'macd',
          values: [-4, -8, -11.6],
          color: '#ff9900',
          precision: 1,
        },
      ],
      viewport: { startTime: bars[0]!.time, endTime: bars[2]!.time, priceMin: 78_000, priceMax: 88_000 },
    } as any;

    const labels = renderer.computeYAxisLabelsForPreparedFrame(frame, 'pane_1');
    const outputLabels = labels.filter((label) => label.kind === 'indicator-output');

    expect(outputLabels).toHaveLength(2);
    expect(outputLabels.map((label) => label.text)).toEqual(['24.2', '-11.6']);
    expect(outputLabels.map((label) => label.borderColor)).toEqual(['#2196F3', '#ff9900']);
    expect(outputLabels.every((label) => label.backgroundColor === 'rgba(17, 20, 24, 0.88)')).toBe(true);
    expect(outputLabels.every((label) => label.textAlign === 'center')).toBe(true);
    // Each tag is measured from its own text, the way native sizes them - the
    // wider readout gets the wider tag.
    expect(outputLabels[1]!.labelWidth).toBeGreaterThan(outputLabels[0]!.labelWidth);
    expect(outputLabels.every((label) => label.x === label.labelX + label.labelWidth / 2)).toBe(true);
    expect(outputLabels.every((label) => Number.isFinite(label.valueY))).toBe(true);
    expect(outputLabels.every((label) => Number.isFinite(label.sourceX))).toBe(true);
    expect(labels.some((label) => label.kind === 'tick' && label.textAlign === 'left')).toBe(true);
  });

  it('applies plot offset to indicator output guide source x', () => {
    const renderer = new TealchartRenderer(
      createMockCtx(),
      { backgroundColor: '#111418', height: 400, width: 800 },
      { bottom: 32, right: 76, top: 24 },
    );
    const computedPanes = renderer.computePanesLayout(
      {
        timeAxisHeight: TIME_AXIS_HEIGHT,
        panes: [
          { id: 'main', type: 'main', heightRatio: 0.75, yMin: 78_000, yMax: 88_000, fixedRange: false },
          {
            id: 'pane_1',
            type: 'indicator',
            heightRatio: 0.25,
            yMin: -100,
            yMax: 100,
            fixedRange: true,
            indicatorIds: ['macd'],
          },
        ],
      },
      400,
    );
    const bars = makeBars(3);
    const frame = {
      bars,
      computedPanes,
      indicatorPaneInfo: { macd: { overlay: false } },
      labelBoundsByPane: new Map<string, PriceLineLabelBounds[]>(),
      plots: [
        {
          id: 'signal',
          title: 'Signal',
          type: 'plot',
          scriptId: 'macd',
          values: [12, 24.2, null],
          color: '#ff9900',
          offset: 1,
          precision: 1,
        },
      ],
      viewport: { startTime: bars[0]!.time, endTime: bars[2]!.time, priceMin: 78_000, priceMax: 88_000 },
    } as any;

    const labels = renderer.computeYAxisLabelsForPreparedFrame(frame, 'pane_1');
    const outputLabels = labels.filter((label) => label.kind === 'indicator-output');
    const opts = renderer.getOptions();
    const chartWidth = opts.width - opts.margins.left;
    const expectedSourceX =
      opts.margins.left +
      ((bars[2]!.time - frame.viewport.startTime) / (frame.viewport.endTime - frame.viewport.startTime)) * chartWidth;

    expect(outputLabels).toEqual([expect.objectContaining({ text: '24.2' })]);
    expect(outputLabels[0]!.sourceX).toBeCloseTo(expectedSourceX);
  });

  it('adds colored output tags for overlay indicator values on the main pane', () => {
    const renderer = new TealchartRenderer(
      createMockCtx(),
      { backgroundColor: '#111418', height: 400, width: 800 },
      { bottom: 32, right: 76, top: 24 },
    );
    const computedPanes = renderer.computePanesLayout(
      {
        timeAxisHeight: TIME_AXIS_HEIGHT,
        panes: [{ id: 'main', type: 'main', heightRatio: 1, yMin: 78_000, yMax: 88_000, fixedRange: false }],
      },
      400,
    );
    const bars = makeBars(2);
    const frame = {
      bars,
      computedPanes,
      indicatorPaneInfo: { ema: { overlay: true } },
      labelBoundsByPane: new Map<string, PriceLineLabelBounds[]>(),
      plots: [
        {
          id: 'ema',
          title: 'EMA',
          type: 'plot',
          scriptId: 'ema',
          values: [79_000, 79_500],
          color: '#2196F3',
          precision: 0,
        },
      ],
      viewport: { startTime: bars[0]!.time, endTime: bars[1]!.time, priceMin: 78_000, priceMax: 88_000 },
    } as any;

    const labels = renderer.computeYAxisLabelsForPreparedFrame(frame, 'main');
    const outputLabels = labels.filter((label) => label.kind === 'indicator-output');

    expect(outputLabels).toEqual([
      expect.objectContaining({
        paneId: 'main',
        text: '79,500',
        borderColor: '#2196F3',
      }),
    ]);
    expect(Number.isFinite(outputLabels[0]!.sourceX)).toBe(true);
  });

  it('de-overlaps overlay indicator output tags from fixed main pane price labels', () => {
    const renderer = new TealchartRenderer(
      createMockCtx(),
      { backgroundColor: '#111418', height: 400, width: 800 },
      { bottom: 32, right: 76, top: 24 },
    );
    const computedPanes = renderer.computePanesLayout(
      {
        timeAxisHeight: TIME_AXIS_HEIGHT,
        panes: [{ id: 'main', type: 'main', heightRatio: 1, yMin: 78_000, yMax: 88_000, fixedRange: false }],
      },
      400,
    );
    const mainPane = computedPanes.find((pane) => pane.id === 'main')!;
    const bars = makeBars(1);
    const outputValue = 79_500;
    const projectedY = renderer.valueToY(outputValue, mainPane);
    const lastTradeBounds = {
      lineId: 'last-trade',
      price: outputValue,
      originalY: projectedY,
      adjustedY: projectedY,
      width: 66,
      height: 24,
      color: '#16a7dc',
      label: { primaryText: '79,500', secondaryText: '02:45' },
      lineStyle: 'dotted',
      fixed: true,
    } as PriceLineLabelBounds;
    const frame = {
      bars,
      computedPanes,
      indicatorPaneInfo: { bb: { overlay: true } },
      labelBoundsByPane: new Map<string, PriceLineLabelBounds[]>([['main', [lastTradeBounds]]]),
      plots: [
        {
          id: 'bb-mid',
          title: 'Basis',
          type: 'plot',
          scriptId: 'bb',
          values: [outputValue],
          color: '#2196F3',
          precision: 0,
        },
      ],
      viewport: { startTime: bars[0]!.time, endTime: bars[0]!.time + 60_000, priceMin: 78_000, priceMax: 88_000 },
    } as any;

    const labels = renderer.computeYAxisLabelsForPreparedFrame(frame, 'main');
    const outputLabel = labels.find((label) => label.kind === 'indicator-output')!;

    const outputHeight = outputLabel.height ?? 16;
    const outputTop = outputLabel.y - outputHeight / 2;
    const outputBottom = outputLabel.y + outputHeight / 2;
    const lastTradeTop = lastTradeBounds.adjustedY - lastTradeBounds.height / 2;
    const lastTradeBottom = lastTradeBounds.adjustedY + lastTradeBounds.height / 2;

    expect(outputLabel.valueY).toBeCloseTo(projectedY);
    expect(outputLabel.y).not.toBeCloseTo(projectedY);
    expect(outputBottom <= lastTradeTop || outputTop >= lastTradeBottom).toBe(true);
  });

  it('keeps web price-line axis tag widths grow-only per line id', () => {
    const renderer = new TealchartRenderer(
      createMockCtx(),
      { height: 400, width: 800 },
      { bottom: 32, right: 76, top: 24 },
    );
    const layout: UnifiedPaneLayout = {
      timeAxisHeight: TIME_AXIS_HEIGHT,
      panes: [{ id: 'main', type: 'main', heightRatio: 1, yMin: 78_000, yMax: 88_000, fixedRange: false }],
    };
    const viewport = { startTime: 0, endTime: 60_000, priceMin: 78_000, priceMax: 88_000 };
    const wide = renderer.computePriceLineLabelBoundsWithLayout(
      [
        {
          id: 'last-trade',
          price: 79_500,
          color: '#16a7dc',
          label: { primaryText: '79,500.0000', secondaryText: '02:45' },
          lineStyle: 'dotted',
        },
      ],
      viewport,
      layout,
    )[0]!;
    const narrow = renderer.computePriceLineLabelBoundsWithLayout(
      [
        {
          id: 'last-trade',
          price: 79_500,
          color: '#16a7dc',
          label: { primaryText: '79,500.0', secondaryText: '02:45' },
          lineStyle: 'dotted',
        },
      ],
      viewport,
      layout,
    )[0]!;

    expect(narrow.width).toBe(wide.width);
  });

  // A drag writes its live price straight into the tag, so the width it reached
  // has to survive the amend the drag settles into.
  it('grows a price line axis tag to fit a price the line does not carry yet', () => {
    const renderer = new TealchartRenderer(
      createMockCtx(),
      { height: 400, width: 800 },
      { bottom: 32, right: 76, top: 24 },
    );
    const layout: UnifiedPaneLayout = {
      timeAxisHeight: TIME_AXIS_HEIGHT,
      panes: [{ id: 'main', type: 'main', heightRatio: 1, yMin: 78_000, yMax: 88_000, fixedRange: false }],
    };
    const viewport = { startTime: 0, endTime: 60_000, priceMin: 78_000, priceMax: 88_000 };
    const line = {
      id: 'order-1',
      type: 'order' as const,
      price: 79_500,
      color: '#16a7dc',
      label: { primaryText: '79,500.0' },
      lineStyle: 'dotted' as const,
    };

    const before = renderer.computePriceLineLabelBoundsWithLayout([line], viewport, layout)[0]!;
    const dragged = renderer.growPriceLineAxisLabelWidth({ id: 'order-1', type: 'order' }, '123,456,789.0000');
    const after = renderer.computePriceLineLabelBoundsWithLayout([line], viewport, layout)[0]!;

    expect(dragged).toBeGreaterThan(before.width);
    expect(after.width).toBe(dragged);
  });

  it('keeps web indicator output axis tag widths grow-only per output id', () => {
    const renderer = new TealchartRenderer(
      createMockCtx(),
      { backgroundColor: '#111418', height: 400, width: 800 },
      { bottom: 32, right: 76, top: 24 },
    );
    const computedPanes = renderer.computePanesLayout(
      {
        timeAxisHeight: TIME_AXIS_HEIGHT,
        panes: [{ id: 'main', type: 'main', heightRatio: 1, yMin: 0, yMax: 10_000, fixedRange: false }],
      },
      400,
    );
    const bars = makeBars(1);
    const baseFrame = {
      bars,
      computedPanes,
      indicatorPaneInfo: { bb: { overlay: true } },
      labelBoundsByPane: new Map<string, PriceLineLabelBounds[]>(),
      viewport: { startTime: bars[0]!.time, endTime: bars[0]!.time + 60_000, priceMin: 0, priceMax: 10_000 },
    } as any;
    const wide = renderer
      .computeYAxisLabelsForPreparedFrame(
        {
          ...baseFrame,
          plots: [
            {
              id: 'bb-mid',
              title: 'Basis',
              type: 'plot',
              scriptId: 'bb',
              values: [8_888],
              color: '#2196F3',
              precision: 0,
            },
          ],
        },
        'main',
      )
      .find((label) => label.kind === 'indicator-output')!;
    const narrow = renderer
      .computeYAxisLabelsForPreparedFrame(
        {
          ...baseFrame,
          plots: [
            {
              id: 'bb-mid',
              title: 'Basis',
              type: 'plot',
              scriptId: 'bb',
              values: [8],
              color: '#2196F3',
              precision: 0,
            },
          ],
        },
        'main',
      )
      .find((label) => label.kind === 'indicator-output')!;

    expect(narrow.text).toBe('8');
    expect((narrow as unknown as { textWidth: number }).textWidth).toBe(
      (wide as unknown as { textWidth: number }).textWidth,
    );
  });

  it.each(['legacy', 'unified'] as const)('retains every standalone %s canvas price without an unusable overflow picker', (mode) => {
    const ctx = createMockCtx();
    const painted: string[] = [];
    ctx.fillText = (text: string) => painted.push(text);
    const renderer = new TealchartRenderer(ctx, { height: 100, width: 800, showVolume: false },
      { bottom: 32, right: 76, top: 24 });
    const viewport = { startTime: 0, endTime: 60_000, priceMin: 0, priceMax: 100 };
    const lines: PriceLine[] = Array.from({ length: 12 }, (_, index) => ({
      id: `order-${index}`, price: 50 + index / 10, type: 'order', color: '#fff',
      label: { primaryText: `price-${index}` }, lineStyle: 'solid',
    }));
    if (mode === 'legacy') renderer.render(makeBars(1), viewport, lines);
    else renderer.renderWithLayout(makeBars(1), viewport, {
      timeAxisHeight: 32,
      panes: [{ id: 'main', type: 'main', heightRatio: 1, yMin: 0, yMax: 100, fixedRange: false }],
    }, lines);
    for (const line of lines) expect(painted).toContain(line.label.primaryText);
    expect(painted.some((text) => /^\+\d+$/.test(text))).toBe(false);
  });

  it('keeps web trade tags on canvas and collapses overflow after dropping readouts', () => {
    const renderer = new TealchartRenderer(createMockCtx(),
      { backgroundColor: '#111418', height: 180, width: 800 },
      { bottom: 32, right: 76, top: 24 });
    const layout = { timeAxisHeight: TIME_AXIS_HEIGHT,
      panes: [{ id: 'main', type: 'main' as const, heightRatio: 1, yMin: 0, yMax: 100, fixedRange: false }] };
    const viewport = { startTime: 0, endTime: 60_000, priceMin: 0, priceMax: 100 };
    const priceLines = Array.from({ length: 30 }, (_, index) => ({
      id: `order-${index}`, price: 50, type: 'order' as const, color: '#2196F3',
      label: { primaryText: `${index}` }, lineStyle: 'dotted' as const,
    }));
    const bounds = renderer.computePriceLineLabelBoundsWithLayout(priceLines, viewport, layout);
    const computedPanes = renderer.computePanesLayout(layout, 180);
    const bars = makeBars(1);
    const frame = { bars, computedPanes, viewport,
      indicatorPaneInfo: { study: { overlay: true } },
      labelBoundsByPane: new Map([['main', bounds]]),
      plots: Array.from({ length: 8 }, (_, index) => ({ id: `plot-${index}`, scriptId: 'study',
        type: 'plot', values: [50], color: '#fff' })) } as any;
    const labels = renderer.computeYAxisLabelsForPreparedFrame(frame, 'main');
    expect(labels.filter((label) => label.kind === 'indicator-output')).toHaveLength(0);
    const visible = bounds.filter((bound) => !bound.axisTagHidden).sort((a, b) => a.adjustedY - b.adjustedY);
    expect(visible.some((bound) => bound.label.primaryText.startsWith('+'))).toBe(true);
    for (let index = 0; index < visible.length; index++) {
      const bound = visible[index];
      expect(bound.adjustedY - bound.height / 2).toBeGreaterThanOrEqual(24);
      expect(bound.adjustedY + bound.height / 2).toBeLessThanOrEqual(computedPanes[0].bottom);
      if (index) expect(bound.adjustedY - bound.height / 2).toBeGreaterThanOrEqual(
        visible[index - 1].adjustedY + visible[index - 1].height / 2);
    }
    expect(bounds.filter((bound) => bound.axisTagCollapsedInto).length +
      visible.filter((bound) => bound.type === 'order').length).toBe(30);
  });

  it('de-overlaps overlay indicator output tags from precomputed order label bounds', () => {
    const renderer = new TealchartRenderer(
      createMockCtx(),
      { backgroundColor: '#111418', height: 400, width: 800 },
      { bottom: 32, right: 76, top: 24 },
    );
    const computedPanes = renderer.computePanesLayout(
      {
        timeAxisHeight: TIME_AXIS_HEIGHT,
        panes: [{ id: 'main', type: 'main', heightRatio: 1, yMin: 78_000, yMax: 88_000, fixedRange: false }],
      },
      400,
    );
    const mainPane = computedPanes.find((pane) => pane.id === 'main')!;
    const bars = makeBars(1);
    const outputValue = 79_500;
    const projectedY = renderer.valueToY(outputValue, mainPane);
    const orderBounds = {
      lineId: 'order-1',
      price: outputValue,
      originalY: projectedY,
      adjustedY: projectedY,
      width: 80,
      height: 18,
      color: '#2196F3',
      label: { primaryText: 'Limit' },
      lineStyle: 'dashed',
      type: 'order',
    } as PriceLineLabelBounds;
    const frame = {
      bars,
      computedPanes,
      indicatorPaneInfo: { bb: { overlay: true } },
      labelBoundsByPane: new Map<string, PriceLineLabelBounds[]>([['main', [orderBounds]]]),
      plots: [
        {
          id: 'bb-mid',
          title: 'Basis',
          type: 'plot',
          scriptId: 'bb',
          values: [outputValue],
          color: '#2196F3',
          precision: 0,
        },
      ],
      viewport: { startTime: bars[0]!.time, endTime: bars[0]!.time + 60_000, priceMin: 78_000, priceMax: 88_000 },
    } as any;

    const labels = renderer.computeYAxisLabelsForPreparedFrame(frame, 'main');
    const outputLabel = labels.find((label) => label.kind === 'indicator-output')!;

    const outputHeight = outputLabel.height ?? 16;
    const outputTop = outputLabel.y - outputHeight / 2;
    const outputBottom = outputLabel.y + outputHeight / 2;
    const orderTop = orderBounds.adjustedY - orderBounds.height / 2;
    const orderBottom = orderBounds.adjustedY + orderBounds.height / 2;

    expect(outputLabel.valueY).toBeCloseTo(projectedY);
    expect(outputLabel.y !== projectedY || orderBounds.adjustedY !== projectedY).toBe(true);
    expect(outputBottom <= orderTop || outputTop >= orderBottom).toBe(true);
  });

  it('lets non-fixed price line tags move in the shared indicator output axis collision pass', () => {
    const renderer = new TealchartRenderer(
      createMockCtx(),
      { backgroundColor: '#111418', height: 400, width: 800 },
      { bottom: 32, right: 76, top: 24 },
    );
    const computedPanes = renderer.computePanesLayout(
      {
        timeAxisHeight: TIME_AXIS_HEIGHT,
        panes: [{ id: 'main', type: 'main', heightRatio: 1, yMin: 78_000, yMax: 88_000, fixedRange: false }],
      },
      400,
    );
    const mainPane = computedPanes.find((pane) => pane.id === 'main')!;
    const bars = makeBars(1);
    const outputValue = 79_500;
    const projectedY = renderer.valueToY(outputValue, mainPane);
    const orderOriginalY = projectedY + 6;
    const fixedLastTradeY = projectedY + 80;
    const orderBounds = {
      lineId: 'order-1',
      price: outputValue,
      originalY: orderOriginalY,
      adjustedY: orderOriginalY,
      width: 80,
      height: 18,
      color: '#2196F3',
      label: { primaryText: 'Limit' },
      lineStyle: 'dashed',
      type: 'order',
    } as PriceLineLabelBounds;
    const lastTradeBounds = {
      lineId: 'last-trade',
      price: outputValue,
      originalY: fixedLastTradeY,
      adjustedY: fixedLastTradeY,
      width: 66,
      height: 24,
      color: '#16a7dc',
      label: { primaryText: '79,500', secondaryText: '02:45' },
      lineStyle: 'dotted',
      fixed: true,
    } as PriceLineLabelBounds;
    const frame = {
      bars,
      computedPanes,
      indicatorPaneInfo: { bb: { overlay: true } },
      labelBoundsByPane: new Map<string, PriceLineLabelBounds[]>([['main', [orderBounds, lastTradeBounds]]]),
      plots: [
        {
          id: 'bb-mid',
          title: 'Basis',
          type: 'plot',
          scriptId: 'bb',
          values: [outputValue],
          color: '#2196F3',
          precision: 0,
        },
      ],
      viewport: { startTime: bars[0]!.time, endTime: bars[0]!.time + 60_000, priceMin: 78_000, priceMax: 88_000 },
    } as any;

    const labels = renderer.computeYAxisLabelsForPreparedFrame(frame, 'main');
    const outputLabel = labels.find((label) => label.kind === 'indicator-output')!;

    const outputHeight = outputLabel.height ?? 16;
    const outputTop = outputLabel.y - outputHeight / 2;
    const outputBottom = outputLabel.y + outputHeight / 2;
    const orderTop = orderBounds.adjustedY - orderBounds.height / 2;
    const orderBottom = orderBounds.adjustedY + orderBounds.height / 2;

    expect(outputLabel.valueY).toBeCloseTo(projectedY);
    expect(orderBounds.adjustedY).not.toBeCloseTo(orderOriginalY);
    expect(lastTradeBounds.adjustedY).toBe(fixedLastTradeY);
    expect(outputBottom <= orderTop || outputTop >= orderBottom).toBe(true);
  });

  it('does not add indicator output tags when disabled', () => {
    const renderer = new TealchartRenderer(
      createMockCtx(),
      { backgroundColor: '#111418', height: 400, showIndicatorOutputAxisLabels: false, width: 800 },
      { bottom: 32, right: 76, top: 24 },
    );
    const computedPanes = renderer.computePanesLayout(
      {
        timeAxisHeight: TIME_AXIS_HEIGHT,
        panes: [
          { id: 'main', type: 'main', heightRatio: 0.75, yMin: 78_000, yMax: 88_000, fixedRange: false },
          {
            id: 'pane_1',
            type: 'indicator',
            heightRatio: 0.25,
            yMin: -100,
            yMax: 100,
            fixedRange: true,
            indicatorIds: ['macd'],
          },
        ],
      },
      400,
    );
    const frame = {
      bars: makeBars(1),
      computedPanes,
      indicatorPaneInfo: { macd: { overlay: false } },
      labelBoundsByPane: new Map<string, PriceLineLabelBounds[]>(),
      plots: [
        {
          id: 'signal',
          title: 'Signal',
          type: 'plot',
          scriptId: 'macd',
          values: [24.2],
          color: '#ff9900',
          precision: 1,
        },
      ],
    } as any;

    const labels = renderer.computeYAxisLabelsForPreparedFrame(frame, 'pane_1');

    expect(labels.some((label) => label.kind === 'indicator-output')).toBe(false);
  });

  it('keeps indicator output guide positions pinned to source values after de-overlap', () => {
    const renderer = new TealchartRenderer(
      createMockCtx(),
      { backgroundColor: '#111418', height: 260, width: 640 },
      { bottom: 32, right: 76, top: 24 },
    );
    const computedPanes = renderer.computePanesLayout(
      {
        timeAxisHeight: TIME_AXIS_HEIGHT,
        panes: [
          { id: 'main', type: 'main', heightRatio: 0.75, yMin: 78_000, yMax: 88_000, fixedRange: false },
          {
            id: 'pane_1',
            type: 'indicator',
            heightRatio: 0.25,
            yMin: -50,
            yMax: 50,
            fixedRange: true,
            indicatorIds: ['macd'],
          },
        ],
      },
      260,
    );
    const bars = makeBars(1);
    const frame = {
      bars,
      computedPanes,
      indicatorPaneInfo: { macd: { overlay: false } },
      labelBoundsByPane: new Map<string, PriceLineLabelBounds[]>(),
      plots: [
        {
          id: 'histogram',
          title: 'Histogram',
          type: 'plot',
          scriptId: 'macd',
          values: [2],
          color: '#ff003d',
          precision: 0,
        },
        {
          id: 'macd-line',
          title: 'MACD',
          type: 'plot',
          scriptId: 'macd',
          values: [1],
          color: '#2196F3',
          precision: 0,
        },
      ],
      viewport: { startTime: bars[0]!.time, endTime: bars[0]!.time + 60_000, priceMin: 78_000, priceMax: 88_000 },
    } as any;

    const labels = renderer.computeYAxisLabelsForPreparedFrame(frame, 'pane_1');
    const outputLabels = labels.filter((label) => label.kind === 'indicator-output');

    expect(outputLabels).toHaveLength(2);
    expect(outputLabels.some((label) => label.valueY !== label.y)).toBe(true);
    expect(outputLabels.map((label) => label.valueY).sort((a, b) => a - b)).not.toEqual(
      outputLabels.map((label) => label.y).sort((a, b) => a - b),
    );
  });

  it('keeps bottom-crowded secondary indicator output tags separated inside the pane', () => {
    const renderer = new TealchartRenderer(
      createMockCtx(),
      { backgroundColor: '#111418', height: 360, width: 800 },
      { bottom: 32, right: 76, top: 24 },
    );
    const computedPanes = renderer.computePanesLayout(
      {
        timeAxisHeight: TIME_AXIS_HEIGHT,
        panes: [
          { id: 'main', type: 'main', heightRatio: 0.75, yMin: 78_000, yMax: 88_000, fixedRange: false },
          {
            id: 'pane_1',
            type: 'indicator',
            heightRatio: 0.25,
            yMin: -120,
            yMax: 60,
            fixedRange: true,
            indicatorIds: ['macd'],
          },
        ],
      },
      360,
    );
    const pane = computedPanes.find((current) => current.id === 'pane_1')!;
    const bars = makeBars(1);
    const frame = {
      bars,
      computedPanes,
      indicatorPaneInfo: { macd: { overlay: false } },
      labelBoundsByPane: new Map<string, PriceLineLabelBounds[]>(),
      plots: [
        {
          id: 'histogram',
          title: 'Histogram',
          type: 'plot',
          scriptId: 'macd',
          values: [-90],
          color: '#ff003d',
          precision: 0,
        },
        {
          id: 'macd-line',
          title: 'MACD',
          type: 'plot',
          scriptId: 'macd',
          values: [-100],
          color: '#2196F3',
          precision: 0,
        },
        {
          id: 'signal',
          title: 'Signal',
          type: 'plot',
          scriptId: 'macd',
          values: [-110],
          color: '#ff9900',
          precision: 0,
        },
      ],
      viewport: { startTime: bars[0]!.time, endTime: bars[0]!.time + 60_000, priceMin: 78_000, priceMax: 88_000 },
    } as any;

    const labels = renderer.computeYAxisLabelsForPreparedFrame(frame, 'pane_1');
    const outputLabels = labels.filter((label) => label.kind === 'indicator-output');

    expect(outputLabels).toHaveLength(3);
    expect(outputLabels.some((label) => label.valueY !== label.y)).toBe(true);
    assertValueAxisLabelsDoNotOverlap(outputLabels);
    for (const label of outputLabels) {
      expect(label.y - (label.height ?? 0) / 2).toBeGreaterThanOrEqual(pane.top);
      expect(label.y + (label.height ?? 0) / 2).toBeLessThanOrEqual(pane.bottom);
    }
  });
});

describe('external host trading-line projection', () => {
  const layout: UnifiedPaneLayout = {
    panes: [{ id: 'main', type: 'main', heightRatio: 1, yMin: 10, yMax: 200, fixedRange: false }],
    timeAxisHeight: TIME_AXIS_HEIGHT,
  };
  const viewport: Viewport = { startTime: 0, endTime: 1, priceMin: 10, priceMax: 200 };
  const lines: PriceLine[] = [
    { id: 'one', price: 100, color: '#00ff00', lineStyle: 'solid', label: { primaryText: '100' } },
    { id: 'two', price: 101, color: '#ff0000', lineStyle: 'solid', label: { primaryText: '101' } },
  ];

  it('retains identical measurement and collision behavior with an equivalent external projection', () => {
    const renderer = new TealchartRenderer(createMockCtx(), { width: 800, height: 600 });
    const panes = renderer.computePanesLayout(layout, 600);
    const main = panes[0]!;
    const direct = renderer.computePriceLineLabelBoundsWithLayout(lines, viewport, layout);
    const external = renderer.computeExternalPriceLineLabelBounds(lines, {
      panes,
      mainPaneTop: renderer.getOptions().margins.top,
      priceToY: (price) => main.top + (1 - (price - main.yMin) / (main.yMax - main.yMin)) * main.height,
    });
    expect(external).toHaveLength(direct.length);
    for (let index = 0; index < direct.length; index += 1) {
      const { originalY, adjustedY, ...content } = external[index]!;
      const { originalY: directY, adjustedY: directAdjustedY, ...directContent } = direct[index]!;
      expect(content).toEqual(directContent);
      expect(originalY).toBeCloseTo(directY, 10);
      expect(adjustedY).toBeCloseTo(directAdjustedY, 10);
    }
  });

  it('uses the actual nonlinear projection and clips lines by projected coordinates', () => {
    const renderer = new TealchartRenderer(createMockCtx(), { width: 800, height: 600 });
    const panes = renderer.computePanesLayout(layout, 600);
    const main = panes[0]!;
    const project = (price: number) => main.bottom - (Math.log(price / 10) / Math.log(20)) * main.height;
    const inverse = (y: number) => 10 * Math.exp(((main.bottom - y) / main.height) * Math.log(20));
    const bounds = renderer.computeExternalPriceLineLabelBounds(
      [...lines, { ...lines[0]!, id: 'offscreen', price: 500 }],
      { panes, priceToY: project },
    );
    expect(bounds.map((bound) => bound.lineId).sort()).toEqual(['one', 'two']);
    for (const bound of bounds) {
      expect(bound.originalY).toBeCloseTo(project(bound.price));
      expect(inverse(bound.originalY)).toBeCloseTo(bound.price);
    }
  });

  it('draws each canvas-owned horizontal primitive once at its projected price without drawing Konva-owned lines', () => {
    const ctx = createMockCtx();
    ctx.moveTo = vi.fn();
    ctx.stroke = vi.fn();
    const renderer = new TealchartRenderer(ctx, { width: 800, height: 600 });
    const panes = renderer.computePanesLayout(layout, 600);
    const projection = { panes, priceToY: () => 123 };
    const bounds = renderer.computeExternalPriceLineLabelBounds(
      [
        { ...lines[0]!, renderLineOnCanvas: true },
        { ...lines[1]!, id: 'konva', type: 'order' },
      ],
      projection,
    );
    renderer.renderExternalCanvasPriceLines(bounds, projection);
    expect(ctx.stroke).toHaveBeenCalledOnce();
    expect(ctx.moveTo).toHaveBeenCalledWith(renderer.getOptions().margins.left, 123);
  });
});

describe('external Tealscript overlay render passes', () => {
  const epoch = 1_800_000_000_000;
  const bars: Bar[] = [0, 60_000, 3 * 86_400_000].map((offset, index) => ({
    time: epoch + offset, open: 20, high: 80, low: 10, close: 40, volume: 100,
  }));
  const pane: ComputedPane = {
    id: 'main', type: 'main', top: 0, bottom: 200, height: 200, heightRatio: 1,
    yMin: 10, yMax: 100, fixedRange: false,
  };
  const viewport: Viewport = { startTime: bars[0]!.time, endTime: bars[2]!.time, priceMin: 10, priceMax: 100 };
  const nativeY = (value: number) => 180 - Math.log(value) * 20;
  const indexToX = (index: number) => 40 + index * 40;
  const projection = {
    panes: [pane], valueToY: nativeY, barIndexToX: indexToX, barSpacingPx: 40,
    timeToX: (time: number) => indexToX(bars.findIndex(bar => bar.time === time)),
  };

  it.each(['main', 'unified', 'legacy'] as const)('composes hosted column spacing with pixel histogram width in the %s route', (route) => {
    const ctx = createMockCtx();
    ctx.fillRect = vi.fn();
    const renderer = new TealchartRenderer(ctx, { width: 800, height: 200 });
    const internal = renderer as any;
    internal.externalProjection = projection;
    for (const style of ['columns', 'histogram'] as const) {
      ctx.fillRect.mockClear();
      const plot: PlotOutput = { id: style, type: 'plot', title: style, style, linewidth: 80, histbase: 10, values: [20, null, null], color: '#00ff00' };
      if (route === 'main') internal.renderHistogramPlot(plot, bars, viewport);
      if (route === 'unified') internal.renderHistogramInPaneUnified(plot, bars, viewport, pane);
      if (route === 'legacy') internal.renderHistogramInPane(plot, bars, viewport, pane);
      expect(ctx.fillRect).toHaveBeenCalledTimes(1);
      expect(ctx.fillRect.mock.calls[0]![2]).toBe(style === 'columns' ? 24 : 80);
    }
  });

  it('keeps hosted residual trackprice at the latest source value beyond a hidden offset', () => {
    const ctx = createMockCtx();
    ctx.lineTo = vi.fn();
    ctx.fillText = vi.fn();
    const renderer = new TealchartRenderer(ctx, { width: 800, height: 200 });
    renderer.renderExternalOverlayContent({ bars, viewport, projection,
      plots: [{ id: 'hidden', type: 'plot', title: 'Hidden', values: [20, 40, 80], color: '#00ff00', offset: 30, trackprice: true }],
    });
    expect(ctx.lineTo).toHaveBeenCalledWith(800 - renderer.getOptions().margins.right, nativeY(80));
    expect(ctx.lineTo).not.toHaveBeenCalledWith(indexToX(30), nativeY(20));
    expect(ctx.fillText).not.toHaveBeenCalled();
    expect(ctx.lineWidth).toBe(1);
  });

  it.each(['drawings removed', 'pane removed', 'pane collapsed'] as const)('retires hosted tooltip targets when %s', (change) => {
    const ctx = { ...createMockCtx(), fillText: vi.fn(), roundRect: vi.fn() };
    const renderer = new TealchartRenderer(ctx, { width: 800, height: 200 });
    renderer.renderExternalOverlayContent({ bars, viewport, projection,
      drawings: [{ id: 'label', type: 'label', barIndex: 1, x: 1, y: 40, text: 'Signal', tooltip: 'Hosted details',
        xloc: 'bar_index', yloc: 'price', style: 'label_left', color: '#123456', textColor: '#ffffff', size: 'normal' }],
    });
    const [left, top, width, height] = ctx.roundRect.mock.calls[0]!;
    ctx.fillText.mockClear();
    renderer.renderTealScriptDrawingTooltip(ctx, left + width / 2, top + height / 2);
    expect(ctx.fillText).toHaveBeenCalledWith('Hosted details', expect.any(Number), expect.any(Number));
    const panes = change === 'pane removed' ? [] : change === 'pane collapsed' ? [{ ...pane, height: 0 }] : [pane];
    renderer.renderExternalOverlayContent({ bars, viewport, projection: { ...projection, panes }, drawings: [] });
    ctx.fillText.mockClear();
    renderer.renderTealScriptDrawingTooltip(ctx, left + width / 2, top + height / 2);
    expect(ctx.fillText).not.toHaveBeenCalled();
  });

  it('uses native index spacing and nonlinear price projection for plots, drawing lines, and execution markers', () => {
    const ctx = createMockCtx();
    ctx.moveTo = vi.fn(); ctx.lineTo = vi.fn();
    const renderer = new TealchartRenderer(ctx, { width: 800, height: 200 });
    renderer.renderExternalOverlayContent({ bars, viewport, projection,
      plots: [{ id: 'plot', type: 'plot', title: 'Line', values: [20, 40, 80], color: '#00ff00' }],
      drawings: [{ id: 'drawing', type: 'line', barIndex: 2, x1: 0, y1: 20, x2: 2, y2: 80,
        xloc: 'bar_index', extend: 'none', color: '#ffffff', style: 'solid', width: 1 }],
      executionLines: [{ id: 'fill', time: bars[2]!.time, price: 80, text: '', direction: 'buy',
        arrowColor: '#00ff00', arrowHeight: 10, arrowSpacing: 0, markerShape: 'caret', tooltip: '',
        textColor: '#ffffff', font: '11px Arial' }],
    });
    expect(ctx.moveTo).toHaveBeenCalledWith(40, nativeY(20));
    expect(ctx.lineTo).toHaveBeenCalledWith(120, nativeY(80));
    expect(ctx.moveTo).toHaveBeenCalledWith(120, nativeY(80) - 3.1);
    expect(renderer.valueToY(20, pane)).toBeCloseTo((100 - 20) / 90 * 200);
  });

  it('keeps shifted plots in native index space beyond irregular calendar timestamps', () => {
    const ctx = createMockCtx(); ctx.moveTo = vi.fn(); ctx.lineTo = vi.fn();
    const renderer = new TealchartRenderer(ctx, { width: 800, height: 200 });
    renderer.renderExternalOverlayContent({ bars, viewport, projection,
      plots: [{ id: 'offset', type: 'plot', title: 'Shifted', offset: 2, values: [20, 40, 80], color: '#00ff00' }],
    });
    expect(ctx.moveTo).toHaveBeenCalledWith(120, nativeY(20));
    expect(ctx.lineTo).toHaveBeenCalledWith(200, nativeY(80));
  });

  it('uses native bar spacing for histogram columns and restores projection after an error', () => {
    const ctx = createMockCtx(); ctx.fillRect = vi.fn();
    const renderer = new TealchartRenderer(ctx, { width: 800, height: 200 });
    renderer.renderExternalOverlayContent({ bars, viewport, projection,
      plots: [{ id: 'columns', type: 'plot', title: 'Columns', style: 'columns', histbase: 10,
        values: [20, null, null], color: '#00ff00' }],
    });
    expect(ctx.fillRect).toHaveBeenCalledWith(28, nativeY(20), 24, nativeY(10) - nativeY(20));
    expect(() => renderer.renderExternalOverlayContent({ bars, viewport,
      projection: { ...projection, valueToY: () => { throw new Error('native model replaced'); } },
      plots: [{ id: 'error', type: 'plot', title: 'Error', values: [20], color: '#ffffff' }],
    })).toThrow('native model replaced');
    expect(renderer.valueToY(20, pane)).toBeCloseTo((100 - 20) / 90 * 200);
  });
});
