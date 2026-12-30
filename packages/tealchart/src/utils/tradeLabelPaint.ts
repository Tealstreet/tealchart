import { DEFAULT_TRADE_LINE_LABEL_COLOR, PRICE_AXIS_TAG_BACKGROUND_ALPHA } from '../constants';
import {
  formatRgba,
  getContrastRatio,
  getRelativeLuminance,
  parseColorChannels,
  tintOver,
  withColorAlpha,
} from './colorAlpha';

/** WCAG AA for text of this size. */
export const TRADE_LABEL_MIN_TEXT_CONTRAST = 4.5;

const LIGHT_CHART_LUMINANCE = 0.5;
/** Below this a background shows what is behind the chart, so it says nothing about how light the chart is. */
const OPAQUE_ALPHA = 0.9;
const INK_STEP = 0.02;

export interface TradeLabelPaint {
  backgroundColor: string;
  textColor: string;
}

const inkCache = new Map<string, string>();
const INK_CACHE_LIMIT = 256;

/** `color`, darkened only as far as it needs to be read on `box` as it looks over the chart. Its own fade is kept. */
function darkenedInk(color: string, box: string, chartBackgroundColor: string): string {
  const key = `${color}|${box}|${chartBackgroundColor}`;
  const cached = inkCache.get(key);
  if (cached !== undefined) return cached;

  const ink = parseColorChannels(color)!;
  const seen = tintOver(withColorAlpha(chartBackgroundColor, 1), box, parseColorChannels(box)?.alpha ?? 1);
  let readable = color;
  for (let keep = 1 - INK_STEP; keep > 0; keep -= INK_STEP) {
    if (getContrastRatio(readable, seen) >= TRADE_LABEL_MIN_TEXT_CONTRAST) break;
    const [red, green, blue] = [ink.red, ink.green, ink.blue].map((channel) => Math.round(channel * keep));
    readable = ink.alpha < 1 ? formatRgba(red, green, blue, ink.alpha) : `rgb(${red}, ${green}, ${blue})`;
  }

  if (inkCache.size >= INK_CACHE_LIMIT) inkCache.clear();
  inkCache.set(key, readable);
  return readable;
}

function isLightChart(chartBackgroundColor: string | undefined): chartBackgroundColor is string {
  const chart = chartBackgroundColor ? parseColorChannels(chartBackgroundColor) : null;
  return chart !== null && chart.alpha >= OPAQUE_ALPHA && getRelativeLuminance(chart) > LIGHT_CHART_LUMINANCE;
}

/**
 * How a label box and its text are painted. The default box is dark, so on a light chart its text,
 * which carries the line's own colour, was at 2.4:1. There the box takes the chart's background
 * instead. A dark or see-through chart, one of unknown background, a box the host chose and a text
 * colour that cannot be read here are painted exactly as given.
 */
export function resolveTradeLabelPaint({
  backgroundColor,
  textColor,
  chartBackgroundColor,
  tint,
}: TradeLabelPaint & {
  chartBackgroundColor: string | undefined;
  tint?: { color: string; ratio: number };
}): TradeLabelPaint {
  const onLight =
    backgroundColor === DEFAULT_TRADE_LINE_LABEL_COLOR &&
    isLightChart(chartBackgroundColor) &&
    parseColorChannels(textColor) !== null;
  const base = onLight ? withColorAlpha(chartBackgroundColor, PRICE_AXIS_TAG_BACKGROUND_ALPHA) : backgroundColor;
  const box = tint ? tintOver(base, tint.color, tint.ratio) : base;
  return { backgroundColor: box, textColor: onLight ? darkenedInk(textColor, box, chartBackgroundColor) : textColor };
}
