/**
 * The chart loader's look, shared by the web (`TealchartLoader`) and native
 * (`NativeTealchartLoader`) painters so both draw the same candles on the same
 * clock. Pure data: no DOM, no React Native, no timers.
 *
 * The loader is a short run of candles, with no axes or grid, that draw in
 * left to right, hold, and fade out left to right.
 */

import type { ChartChromeTheme } from '../chromeTheme';
import type { RenderOptions } from '../types';

import { resolveChartChromeTheme } from '../chromeTheme';
import { resolveLeftToolRailWidth, WEB_CHART_CHROME_METRICS } from '../layout/chartGeometry';
import { TIME_AXIS_HEIGHT } from '../types';

export const TEALCHART_LOADER_LABEL = 'Loading chart';

/** Candle coordinates are in this box; painters scale it to fit. */
export const TEALCHART_LOADER_VIEWBOX = { width: 100, height: 36 } as const;

/** Rendered width of the view box: a share of the host, capped in px. */
export const TEALCHART_LOADER_SIZE = { widthPercent: 32, maxWidth: 160 } as const;

const PLOT_TOP = 2;
const PLOT_BOTTOM = TEALCHART_LOADER_VIEWBOX.height - 2;
const CANDLE_BODY_WIDTH = 6;

/** Relative OHLC for a gentle climb; the layout stretches it to fill the plot. */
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
  body: { x: number; y: number; width: number; height: number };
  wick: { x: number; y1: number; y2: number };
}

export interface TealchartLoaderLayout {
  candles: TealchartLoaderCandle[];
}

// The wicks' full range spans the plot, so the candles sit centred in the view box.
const LOWEST = Math.min(...CANDLE_SHAPES.map((shape) => shape.low));
const HIGHEST = Math.max(...CANDLE_SHAPES.map((shape) => shape.high));

function plotY(value: number): number {
  return PLOT_BOTTOM - ((value - LOWEST) / (HIGHEST - LOWEST)) * (PLOT_BOTTOM - PLOT_TOP);
}

function buildLayout(): TealchartLoaderLayout {
  const step = TEALCHART_LOADER_VIEWBOX.width / CANDLE_SHAPES.length;
  const candles = CANDLE_SHAPES.map((shape, index) => {
    const centre = step * (index + 0.5);
    const top = plotY(Math.max(shape.open, shape.close));
    const bottom = plotY(Math.min(shape.open, shape.close));
    return {
      index,
      body: { x: centre - CANDLE_BODY_WIDTH / 2, y: top, width: CANDLE_BODY_WIDTH, height: Math.max(1, bottom - top) },
      wick: { x: centre, y1: plotY(shape.high), y2: plotY(shape.low) },
    };
  });
  return { candles };
}

export const TEALCHART_LOADER_LAYOUT: TealchartLoaderLayout = buildLayout();

/**
 * Where the loader centres: the empty canvas a loading chart shows. The candles
 * are centred in this box, so it must exclude the chrome drawn over the canvas
 * (top bar, an expanded tool rail, the time axis) but keep the price-axis lane,
 * which is blank and unbordered until bars arrive.
 */
export interface TealchartLoaderInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** The web widget's chrome, as the host configured it. */
export interface TealchartWebLoaderChrome {
  /** False when the widget runs with `showTopBar: false`; the rail lives in the top bar, so it goes too. */
  showTopBar?: boolean;
  /** False when the rail is collapsed or not mounted (no drawing state). */
  showLeftToolRail?: boolean;
}

/**
 * The web widget mounts its top bar and tool rail before any bars arrive. The
 * loader is the widget's sibling and cannot see them, so it assumes the
 * defaults (top bar, expanded rail) unless the host says otherwise.
 */
export function resolveTealchartWebLoaderInsets({
  showTopBar = true,
  showLeftToolRail = true,
}: TealchartWebLoaderChrome = {}): TealchartLoaderInsets {
  return {
    top: showTopBar ? WEB_CHART_CHROME_METRICS.topBarHeight : 0,
    right: 0,
    bottom: TIME_AXIS_HEIGHT,
    left: resolveLeftToolRailWidth(WEB_CHART_CHROME_METRICS, !(showTopBar && showLeftToolRail)),
  };
}

export interface TealchartLoaderRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * The native host's loader box: the main pane, from the canvas's right edge
 * (the axis lane is empty while loading) to the plot's left edge or, when the
 * tool rail is expanded over it, the rail's right edge.
 */
export function resolveNativeTealchartLoaderRect({
  contentLeft,
  contentRight,
  paneTop,
  paneHeight,
  leftToolRailRight,
}: {
  contentLeft: number;
  contentRight: number;
  paneTop: number;
  paneHeight: number;
  /** Right edge of the expanded tool rail; omit when it is collapsed or absent. */
  leftToolRailRight?: number;
}): TealchartLoaderRect {
  const left = Math.max(contentLeft, leftToolRailRight ?? contentLeft);
  return { left, top: paneTop, width: Math.max(0, contentRight - left), height: Math.max(0, paneHeight) };
}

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
  candle: string;
  text: string;
}

/**
 * Monochrome, from the chart's own text tokens, so the candles reads as a
 * neutral loader (not buy/sell colour) and follows light and dark themes.
 */
export function resolveTealchartLoaderColors(theme: ChartChromeTheme): TealchartLoaderColors {
  return {
    candle: theme.tertiaryTextColor,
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
