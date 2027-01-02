import type { Viewport } from '../types';

const DAY_MS = 86_400_000;
const MONTH_STEP_MS = 30 * DAY_MS;
const YEAR_STEP_MS = 365 * DAY_MS;

export interface TimeAxisMarker {
  time: number;
  /** Named by its day on an hourly axis and by its month on a daily one; see `startsTimeAxisPeriod`. */
  startsPeriod: boolean;
  step: number;
}

/** Months between marks on a step of a month or more, which are on the first of a month; 0 on a shorter step. */
export function getTimeAxisStepMonths(step: number): number {
  'worklet';
  if (step < MONTH_STEP_MS) return 0;
  return step < YEAR_STEP_MS ? Math.round(step / MONTH_STEP_MS) : Math.round(step / YEAR_STEP_MS) * 12;
}

/**
 * The axis mark at `index`, counted from the first at or after `startTime`. Months and years differ in
 * length, so their marks are on the calendar: a fixed step put the mark named 2026 on 18 December.
 */
export function getTimeAxisMarkTime(startTime: number, step: number, index: number, useUtc = false): number {
  'worklet';
  const stepMonths = getTimeAxisStepMonths(step);
  if (stepMonths === 0) return (Math.ceil(startTime / step) + index) * step;

  const start = new Date(startTime);
  const startMonth = useUtc
    ? (start.getUTCFullYear() - 1970) * 12 + start.getUTCMonth()
    : (start.getFullYear() - 1970) * 12 + start.getMonth();
  const timeOf = (month: number) => (useUtc ? Date.UTC(1970, month) : new Date(1970, month).getTime());
  const mark = Math.floor(startMonth / stepMonths) * stepMonths;
  const first = timeOf(mark) < startTime ? mark + stepMonths : mark;
  return timeOf(first + index * stepMonths);
}

/**
 * Whether the mark at `time` is the first in its local day, on marks under a day apart, or
 * in its local month on wider ones. Web and native both name the period on that mark.
 * `useUtc` goes by the UTC date instead, for candles of a day or more; see `usesUtcDates`.
 */
export function startsTimeAxisPeriod(time: number, step: number, useUtc = false): boolean {
  'worklet';
  const date = new Date(time);
  const previous = new Date(time - step);
  if (useUtc) {
    return (
      date.getUTCMonth() !== previous.getUTCMonth() ||
      date.getUTCFullYear() !== previous.getUTCFullYear() ||
      (step < DAY_MS && date.getUTCDate() !== previous.getUTCDate())
    );
  }
  return (
    date.getMonth() !== previous.getMonth() ||
    date.getFullYear() !== previous.getFullYear() ||
    (step < DAY_MS && date.getDate() !== previous.getDate())
  );
}

/**
 * The finest spacing on the 1/2/5 ladder whose label pitch still clears
 * `minLabelSpacing`. Pitch is set by the GAP count (`priceRange / spacing`), which
 * depends only on the range - unlike the marker count, which also depends on where
 * the grid happens to land and so flipped the axis between 1x and 2x labels mid-pan.
 *
 * Mirrored in native by `getNativePriceGridSpacing`.
 */
export function generatePriceMarkers(viewport: Viewport, priceHeight: number): number[] {
  const minLabelSpacing = 24;
  const maxGaps = Math.max(2, priceHeight / minLabelSpacing);
  const priceRange = viewport.priceMax - viewport.priceMin;
  if (priceRange <= 0) return [];

  const magnitude = Math.floor(Math.log10(priceRange));
  const spacings = [
    1 * 10 ** (magnitude - 2),
    2 * 10 ** (magnitude - 2),
    5 * 10 ** (magnitude - 2),
    1 * 10 ** (magnitude - 1),
    2 * 10 ** (magnitude - 1),
    5 * 10 ** (magnitude - 1),
    1 * 10 ** magnitude,
    2 * 10 ** magnitude,
    5 * 10 ** magnitude,
    1 * 10 ** (magnitude + 1),
    2 * 10 ** (magnitude + 1),
  ].sort((a, b) => a - b);

  const markersFor = (spacing: number): number[] => {
    const firstMarker = Math.floor(viewport.priceMin / spacing) * spacing;
    const markers: number[] = [];
    for (let price = firstMarker; price <= viewport.priceMax + spacing * 0.01; price += spacing) {
      markers.push(price);
    }
    return markers;
  };

  for (const spacing of spacings) {
    if (priceRange / spacing <= maxGaps) return markersFor(spacing);
  }

  return markersFor(priceRange / 2);
}

export function generateTimeMarkers(viewport: Viewport, chartWidth: number, useUtc = false): TimeAxisMarker[] {
  const minLabelSpacing = 70;
  const maxLabels = Math.max(2, Math.floor(chartWidth / minLabelSpacing));
  const timeRange = viewport.endTime - viewport.startTime;
  if (timeRange <= 0) return [];

  const intervals = [
    1_000, 5_000, 10_000, 30_000, 60_000, 300_000, 600_000, 900_000, 1_800_000, 3_600_000, 7_200_000, 14_400_000,
    28_800_000, 43_200_000, 86_400_000, 172_800_000, 604_800_000, 1_209_600_000, 2_592_000_000, 5_184_000_000,
    7_776_000_000, 15_552_000_000, 31_536_000_000, 63_072_000_000, 157_680_000_000, 315_360_000_000,
  ];

  let bestInterval = intervals[intervals.length - 1];
  for (const interval of intervals) {
    const count = Math.ceil(timeRange / interval);
    if (count <= maxLabels) {
      bestInterval = interval;
      break;
    }
  }

  let count = Math.ceil(timeRange / bestInterval);
  while (count > maxLabels) {
    bestInterval *= 2;
    count = Math.ceil(timeRange / bestInterval);
  }

  const markers: TimeAxisMarker[] = [];
  for (let index = 0; ; index += 1) {
    const time = getTimeAxisMarkTime(viewport.startTime, bestInterval, index, useUtc);
    if (time > viewport.endTime) break;
    const startsPeriod = index === 0 || startsTimeAxisPeriod(time, bestInterval, useUtc);
    markers.push({ time, startsPeriod, step: bestInterval });
  }

  return markers;
}

export function formatTimeAxisLabel(time: number, step: number, startsPeriod = false, useUtc = false): string {
  'worklet';
  const date = new Date(time);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const year = (useUtc ? date.getUTCFullYear() : date.getFullYear()).toString();
  const month = months[useUtc ? date.getUTCMonth() : date.getMonth()];
  const day = useUtc ? date.getUTCDate() : date.getDate();
  const minutes = (useUtc ? date.getUTCMinutes() : date.getMinutes()).toString().padStart(2, '0');
  const clock = `${useUtc ? date.getUTCHours() : date.getHours()}:${minutes}`;
  const monthOfYear = `${month} '${year.slice(-2)}`;

  if (step >= YEAR_STEP_MS) return year;
  if (step >= MONTH_STEP_MS) return monthOfYear;
  if (step >= DAY_MS) {
    if (!startsPeriod) return day.toString();
    // Under a day per candle the axis shows few days, so none of them gives way to its month.
    return useUtc ? monthOfYear : `${day} ${month}`;
  }
  if (step >= 3_600_000) return startsPeriod ? `${day} ${month}` : clock;
  return step < 60_000 ? `${clock}:${date.getSeconds().toString().padStart(2, '0')}` : clock;
}
