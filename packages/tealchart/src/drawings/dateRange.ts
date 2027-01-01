import type { Bar } from '../types';
import type { UserDrawingAnchor } from './types';

export interface UserDrawingDateRangeMetrics {
  deltaMs: number;
  barCount: number | null;
  label: string;
}

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function formatUnit(value: number, singular: string): string {
  const rounded = Number(value.toFixed(1));
  const normalized = Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1);
  return `${normalized} ${singular}${rounded === 1 ? '' : 's'}`;
}

export function formatUserDrawingDateRangeDuration(deltaMs: number): string {
  const absolute = Math.abs(deltaMs);
  if (absolute >= DAY) return formatUnit(absolute / DAY, 'day');
  if (absolute >= HOUR) return formatUnit(absolute / HOUR, 'hour');
  if (absolute >= MINUTE) return formatUnit(absolute / MINUTE, 'minute');
  if (absolute >= SECOND) return formatUnit(absolute / SECOND, 'second');
  return `${Math.round(absolute)} ms`;
}

export function formatUserDrawingDateRangeBars(barCount: number): string {
  return `${barCount} bar${Math.abs(barCount) === 1 ? '' : 's'}`;
}

/** The usual time from one bar to the next, whatever bars are missing or months are short. */
function usualBarSpacing(bars: readonly Pick<Bar, 'time'>[]): number | null {
  const recent = bars.slice(-25);
  const spacings = recent
    .slice(1)
    .map((bar, index) => bar.time - recent[index].time)
    .filter((spacing) => spacing > 0)
    .sort((a, b) => a - b);
  return spacings[spacings.length >> 1] ?? null;
}

/** How many bars will open from `startTime` to `endTime`, after the last one there is. */
function countBarsToCome(startTime: number, endTime: number, bars: readonly Pick<Bar, 'time'>[]): number {
  const last = bars.at(-1)?.time;
  if (last === undefined || endTime <= last) return 0;
  const spacing = usualBarSpacing(bars);
  if (spacing === null) return 0;
  const first = Math.max(1, Math.ceil((startTime - last) / spacing));
  return Math.max(0, Math.floor((endTime - last) / spacing) - first + 1);
}

function resolveUserDrawingDateRangeBarCount(
  first: UserDrawingAnchor,
  second: UserDrawingAnchor,
  bars: readonly Pick<Bar, 'time'>[],
): number {
  const startTime = Math.min(first.time, second.time);
  const endTime = Math.max(first.time, second.time);
  const count =
    bars.filter((bar) => bar.time >= startTime && bar.time <= endTime).length +
    countBarsToCome(startTime, endTime, bars);
  // Signed like the price change: a range drawn right to left counts back.
  return second.time < first.time ? -count : count;
}

export function resolveUserDrawingDateRangeMetrics(
  first: UserDrawingAnchor,
  second: UserDrawingAnchor,
  bars?: readonly Pick<Bar, 'time'>[],
): UserDrawingDateRangeMetrics {
  const deltaMs = Math.abs(second.time - first.time);
  const durationLabel = formatUserDrawingDateRangeDuration(deltaMs);
  const barCount = bars ? resolveUserDrawingDateRangeBarCount(first, second, bars) : null;
  return {
    deltaMs,
    barCount,
    label: barCount === null ? durationLabel : `${formatUserDrawingDateRangeBars(barCount)}, ${durationLabel}`,
  };
}
