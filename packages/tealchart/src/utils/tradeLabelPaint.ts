import { DEFAULT_TRADE_LINE_LABEL_COLOR, PRICE_AXIS_TAG_BACKGROUND_ALPHA } from '../constants';
import { getContrastRatio, getRelativeLuminance, parseColorChannels, tintOver, withColorAlpha } from './colorAlpha';

/** WCAG AA for text of this size. */
export const TRADE_LABEL_MIN_TEXT_CONTRAST = 4.5;

const LIGHT_CHART_LUMINANCE = 0.5;
const INK_STEP = 0.02;

export interface TradeLabelPaint {
  backgroundColor: string;
  /** The text colour to use for `color` on this box. */
  ink: (color: string) => string;
}

const inkCache = new Map<string, string>();
const INK_CACHE_LIMIT = 256;

/** `color`, darkened only as far as it needs to be read on `box` as it looks over the chart. */
function darkenedInk(color: string, box: string, chartBackgroundColor: string): string {
  const key = `${color}|${box}|${chartBackgroundColor}`;
  const cached = inkCache.get(key);
  if (cached !== undefined) return cached;

  const ink = parseColorChannels(color);
  const alpha = parseColorChannels(box)?.alpha ?? 1;
  const seen = tintOver(withColorAlpha(chartBackgroundColor, 1), box, alpha);
  let readable = color;
  for (
    let keep = 1 - INK_STEP;
    ink && keep > 0 && getContrastRatio(readable, seen) < TRADE_LABEL_MIN_TEXT_CONTRAST;
    keep -= INK_STEP
  ) {
    const [red, green, blue] = [ink.red, ink.green, ink.blue].map((channel) => Math.round(channel * keep));
    readable = `rgb(${red}, ${green}, ${blue})`;
  }

  if (inkCache.size >= INK_CACHE_LIMIT) inkCache.clear();
  inkCache.set(key, readable);
  return readable;
}

const asGiven = (color: string): string => color;

/**
 * How a label box is painted. The default box is dark, so on a light chart its text, which carries
 * the line's own colour, was at 2.4:1. There the box takes the chart's background instead. A dark
 * chart, a chart of unknown background and a box the host chose are painted exactly as given.
 */
export function resolveTradeLabelPaint(
  boxColor: string,
  chartBackgroundColor: string | undefined,
  tint?: { color: string; ratio: number },
): TradeLabelPaint {
  const chart = chartBackgroundColor ? parseColorChannels(chartBackgroundColor) : null;
  const isLight =
    boxColor === DEFAULT_TRADE_LINE_LABEL_COLOR &&
    chart !== null &&
    getRelativeLuminance(chart) > LIGHT_CHART_LUMINANCE;
  const base = isLight ? withColorAlpha(chartBackgroundColor!, PRICE_AXIS_TAG_BACKGROUND_ALPHA) : boxColor;
  const backgroundColor = tint ? tintOver(base, tint.color, tint.ratio) : base;
  return {
    backgroundColor,
    ink: isLight ? (color) => darkenedInk(color, backgroundColor, chartBackgroundColor!) : asGiven,
  };
}
