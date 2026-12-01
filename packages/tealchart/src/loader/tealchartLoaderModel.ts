/**
 * The chart loader's look, shared by the web (`TealchartLoader`) and native
 * (`NativeTealchartLoader`) painters so both draw the same skeleton on the same
 * clock. Pure data: no DOM, no React Native, no timers.
 *
 * The skeleton is a faint price axis, time axis and grid with a short run of
 * candles that draw in left to right, hold, and fade out left to right.
 */

import type { ChartChromeTheme } from '../chromeTheme';
import type { RenderOptions } from '../types';

import { resolveChartChromeTheme, withChromeAlpha } from '../chromeTheme';

export const TEALCHART_LOADER_LABEL = 'Loading chart';

/** Skeleton coordinates are in this box; painters scale it to fit. */
export const TEALCHART_LOADER_VIEWBOX = { width: 120, height: 64 } as const;

const PLOT = { left: 6, right: 104, top: 6, bottom: 54 } as const;
const CANDLE_BODY_WIDTH = 6;

/** Normalised OHLC (0 = plot bottom, 1 = plot top) for a gentle climb. */
const CANDLE_SHAPES: ReadonlyArray<{ open: number; close: number; high: number; low: number }> = [
  { open: 0.3, close: 0.42, high: 0.48, low: 0.24 },
  { open: 0.42, close: 0.36, high: 0.46, low: 0.3 },
  { open: 0.36, close: 0.5, high: 0.56, low: 0.33 },
  { open: 0.5, close: 0.58, high: 0.64, low: 0.46 },
  { open: 0.58, close: 0.5, high: 0.62, low: 0.44 },
  { open: 0.5, close: 0.62, high: 0.68, low: 0.48 },
  { open: 0.62, close: 0.72, high: 0.78, low: 0.58 },
  { open: 0.72, close: 0.66, high: 0.76, low: 0.6 },
  { open: 0.66, close: 0.8, high: 0.86, low: 0.63 },
];

export interface TealchartLoaderCandle {
  index: number;
  up: boolean;
  body: { x: number; y: number; width: number; height: number };
  wick: { x: number; y1: number; y2: number };
}

export interface TealchartLoaderLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface TealchartLoaderLayout {
  axes: TealchartLoaderLine[];
  grid: TealchartLoaderLine[];
  candles: TealchartLoaderCandle[];
}

function plotY(value: number): number {
  return PLOT.bottom - value * (PLOT.bottom - PLOT.top);
}

function buildLayout(): TealchartLoaderLayout {
  const step = (PLOT.right - PLOT.left) / CANDLE_SHAPES.length;
  const candles = CANDLE_SHAPES.map((shape, index) => {
    const centre = PLOT.left + step * (index + 0.5);
    const top = plotY(Math.max(shape.open, shape.close));
    const bottom = plotY(Math.min(shape.open, shape.close));
    return {
      index,
      up: shape.close >= shape.open,
      body: { x: centre - CANDLE_BODY_WIDTH / 2, y: top, width: CANDLE_BODY_WIDTH, height: Math.max(1, bottom - top) },
      wick: { x: centre, y1: plotY(shape.high), y2: plotY(shape.low) },
    };
  });
  const priceAxisX = PLOT.right + 4;
  const timeAxisY = PLOT.bottom + 4;
  return {
    axes: [
      { x1: PLOT.left, y1: timeAxisY, x2: priceAxisX, y2: timeAxisY },
      { x1: priceAxisX, y1: PLOT.top, x2: priceAxisX, y2: timeAxisY },
    ],
    grid: [0.25, 0.5, 0.75].map((level) => ({ x1: PLOT.left, y1: plotY(level), x2: PLOT.right, y2: plotY(level) })),
    candles,
  };
}

export const TEALCHART_LOADER_LAYOUT: TealchartLoaderLayout = buildLayout();

/**
 * One cycle: candles draw in `STEP_MS` apart, each over `DRAW_MS`, hold, then
 * fade `STEP_MS` apart over `FADE_MS`. Every keyframe of every candle falls
 * inside one cycle, so the painters loop without wrapping a candle mid-fade.
 */
export const TEALCHART_LOADER_TIMING = {
  stepMs: 110,
  drawMs: 380,
  holdMs: 900,
  fadeMs: 420,
  restMs: 260,
} as const;

export const TEALCHART_LOADER_CYCLE_MS =
  (CANDLE_SHAPES.length - 1) * TEALCHART_LOADER_TIMING.stepMs +
  TEALCHART_LOADER_TIMING.drawMs +
  TEALCHART_LOADER_TIMING.holdMs +
  TEALCHART_LOADER_TIMING.fadeMs +
  TEALCHART_LOADER_TIMING.restMs;

/** Candles start drawn at this scale and grow to full height. */
export const TEALCHART_LOADER_START_SCALE = 0.35;

export interface TealchartLoaderKeyframes {
  /** Start offset of this candle in the cycle, in ms (the web animation delay). */
  delayMs: number;
  /** Fractions of the cycle, measured from `delayMs`: visible, held, faded. */
  local: { drawn: number; holdEnd: number; faded: number };
  /** Fractions of the whole cycle, non-decreasing, for one shared clock. */
  inputRange: [number, number, number, number, number, number];
  outputRange: [number, number, number, number, number, number];
}

export function tealchartLoaderKeyframes(index: number): TealchartLoaderKeyframes {
  const { stepMs, drawMs, holdMs, fadeMs } = TEALCHART_LOADER_TIMING;
  const cycle = TEALCHART_LOADER_CYCLE_MS;
  const delayMs = index * stepMs;
  const local = {
    drawn: drawMs / cycle,
    holdEnd: (drawMs + holdMs) / cycle,
    faded: (drawMs + holdMs + fadeMs) / cycle,
  };
  const start = delayMs / cycle;
  return {
    delayMs,
    local,
    inputRange: [0, start, start + local.drawn, start + local.holdEnd, start + local.faded, 1],
    outputRange: [0, 0, 1, 1, 0, 0],
  };
}

export interface TealchartLoaderColors {
  axis: string;
  grid: string;
  up: string;
  down: string;
  text: string;
}

/** Faint versions of the chart's own colours, so light and dark both read as a ghost of the chart. */
export function resolveTealchartLoaderColors(theme: ChartChromeTheme): TealchartLoaderColors {
  return {
    axis: withChromeAlpha(theme.textColor, 0.22),
    grid: withChromeAlpha(theme.textColor, 0.08),
    up: withChromeAlpha(theme.buyColor, 0.5),
    down: withChromeAlpha(theme.sellColor, 0.5),
    text: theme.mutedTextColor,
  };
}

export interface TealchartLoaderThemeInput {
  /** The chart's render options; the loader derives its colours from them. */
  renderOptions?: Partial<RenderOptions>;
  /** An already-resolved chrome theme, which wins over `renderOptions`. */
  chromeTheme?: ChartChromeTheme;
}

export function resolveTealchartLoaderTheme({
  chromeTheme,
  renderOptions,
}: TealchartLoaderThemeInput): TealchartLoaderColors {
  return resolveTealchartLoaderColors(chromeTheme ?? resolveChartChromeTheme(renderOptions));
}

export type TealchartLoaderPhase = 'loading' | 'error' | 'hidden';

/**
 * Bars always win: the loader never covers a drawn chart. A failed load with
 * nothing to draw shows the error in the loader's place.
 */
export function resolveTealchartLoaderPhase({
  hasBars,
  loading,
  failed,
}: {
  hasBars: boolean;
  loading: boolean;
  failed: boolean;
}): TealchartLoaderPhase {
  if (hasBars) return 'hidden';
  if (failed) return 'error';
  return loading ? 'loading' : 'hidden';
}
