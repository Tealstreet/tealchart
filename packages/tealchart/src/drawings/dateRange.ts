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
function usualBarSpacing(recent: readonly Pick<Bar, 'time'>[]): number | null {
  const spacings = recent
    .slice(1)
    .map((bar, index) => bar.time - recent[index].time)
    .filter((spacing) => spacing > 0)
    .sort((a, b) => a - b);
  return spacings[spacings.length >> 1] ?? null;
}

const monthOf = (time: number) => new Date(time).getUTCFullYear() * 12 + new Date(time).getUTCMonth();
const monthStart = (month: number) => Date.UTC(Math.floor(month / 12), month % 12, 1);

/** How many bars open after `last` and before `time`; months go by the calendar. */
function barsOpeningBefore(time: number, last: number, spacing: number, months: number): number {
  let count = Math.ceil((time - last) / spacing) - 1;
  if (months) {
    count = Math.floor((monthOf(time) - monthOf(last)) / months);
    const opensAt = last + monthStart(monthOf(last) + count * months) - monthStart(monthOf(last));
    if (opensAt >= time) count -= 1;
  }
  return Number.isFinite(count) ? Math.max(0, count) : 0;
}

/** How many bars will open from `startTime` to `endTime`, after the last one there is. */
function countBarsToCome(startTime: number, endTime: number, bars: readonly Pick<Bar, 'time'>[]): number {
  const recent = bars.slice(-25);
  const last = recent.at(-1)?.time;
  const spacing = usualBarSpacing(recent);
  if (last === undefined || spacing === null || !(endTime > last)) return 0;
  // Bars of a month or more open on the same day of it; long ones of days or weeks don't.
  const day = new Date(last).getUTCDate();
  const byMonth = spacing >= 28 * DAY && recent.every((bar) => new Date(bar.time).getUTCDate() === day);
  const months = byMonth ? Math.round(spacing / (30.4375 * DAY)) : 0;
  const before = (time: number) => barsOpeningBefore(time, last, spacing, months);
  // Times are whole milliseconds, so this takes in one that opens at the end itself.
  return Math.max(0, before(Math.floor(endTime) + 1) - before(startTime));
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
