import type { CrossHairTooltip } from '../jailbreak/types';
import type { FillGroup } from './fillGrouping';

import { formatPriceWithPrecision, getDecimalPlacesFromPrecision } from '../state/chartState';
import { formatPriceByMagnitude } from '../utils/priceFormatters';

export interface FillTooltipLabels {
  buy: string;
  sell: string;
  order: string;
  orders: string;
  average: string;
  size: string;
  maker: string;
  taker: string;
}

/** How the host wants fill tooltips to read. Every field but the two formatters is plain data. */
export interface FillTooltipOptions {
  /** Market size step, e.g. 0.001. */
  sizePrecision?: number;
  /** Hides the user's size, as a privacy mode does. */
  hideSize?: boolean;
  /** The chart's time zone. The browser's when omitted or unknown. */
  timeZone?: string;
  labels?: Partial<FillTooltipLabels>;
  formatPrice?: (price: number) => string;
  formatSize?: (size: number) => string;
}

const DEFAULT_LABELS: FillTooltipLabels = {
  buy: 'Buy',
  sell: 'Sell',
  order: 'order',
  orders: 'orders',
  average: 'Avg',
  size: 'Size',
  maker: 'Maker',
  taker: 'Taker',
};

const formatCompactSize = (size: number, precision?: number): string => {
  if (size >= 1_000_000) return `${(size / 1_000_000).toFixed(2)}M`;
  if (size >= 10_000) return `${(size / 1_000).toFixed(1)}k`;
  return size.toFixed(precision ? getDecimalPlacesFromPrecision(precision) : size >= 1 ? 2 : 4);
};

const resolveTimeZone = (timeZone: string | undefined): string | undefined => {
  try {
    if (timeZone) new Intl.DateTimeFormat([], { timeZone });
    return timeZone || undefined;
  } catch {
    return undefined;
  }
};

/** On a 24-hour clock, so it reads the same as the time axis. */
const formatTimeRange = (first: number, last: number, timeZone: string | undefined): string => {
  const from = new Date(first * 1000);
  const to = new Date(last * 1000);
  const day = (date: Date) => date.toLocaleDateString([], { month: 'short', day: 'numeric', timeZone });
  const time = (date: Date) =>
    date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZone });
  const start = `${day(from)} ${time(from)}`;
  if (Math.floor(first) === Math.floor(last)) return start;
  return `${start} – ${day(from) === day(to) ? '' : `${day(to)} `}${time(to)}`;
};

const formatLiquidity = (
  { makerQty, takerQty, totalQty }: FillGroup,
  labels: FillTooltipLabels,
): string | undefined => {
  // A split is only honest when the venue labelled every fill behind the arrow.
  if (!(totalQty > 0) || Math.abs(makerQty + takerQty - totalQty) > totalQty * 1e-9) return undefined;
  if (takerQty === 0) return labels.maker;
  if (makerQty === 0) return labels.taker;
  const maker = Math.min(99, Math.max(1, Math.round((makerQty / totalQty) * 100)));
  return `${labels.maker} ${maker}% / ${labels.taker} ${100 - maker}%`;
};

/** Side and order count, average price, size, fill-time range, then the maker/taker split where it is known. */
export function getFillTooltip(
  fill: FillGroup,
  color: string,
  options: FillTooltipOptions & { pricePrecision?: number } = {},
): CrossHairTooltip[] {
  const { pricePrecision, sizePrecision } = options;
  const labels = { ...DEFAULT_LABELS, ...options.labels };
  const formatPrice =
    options.formatPrice ??
    ((price: number) =>
      pricePrecision ? formatPriceWithPrecision(price, pricePrecision) : formatPriceByMagnitude(price));
  const formatSize = options.formatSize ?? ((size: number) => formatCompactSize(size, sizePrecision));
  const lines = [
    `${labels[fill.side]} · ${fill.orderCount} ${fill.orderCount === 1 ? labels.order : labels.orders}`,
    `${labels.average} ${formatPrice(fill.price)}`,
    options.hideSize ? undefined : `${labels.size} ${formatSize(fill.totalQty)}`,
    formatTimeRange(fill.firstTime, fill.lastTime, resolveTimeZone(options.timeZone)),
    formatLiquidity(fill, labels),
  ];
  return lines
    .filter((text): text is string => Boolean(text))
    .map((text, index) => ({ text, position: 'hover' as const, ...(index === 0 ? { color } : {}) }));
}
