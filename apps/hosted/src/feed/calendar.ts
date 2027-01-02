/** Weeks from Monday and calendar months, in UTC, joined from candles of one day. */
import type { Candle } from './types';

export type CalendarInterval = '1w' | '1M';

const DAY = 24 * 3_600_000;

export const isCalendarInterval = (interval: string): interval is CalendarInterval =>
  interval === '1w' || interval === '1M';

export function startOfPeriod(time: number, interval: CalendarInterval): number {
  const date = new Date(time);
  if (interval === '1M') return Date.UTC(date.getUTCFullYear(), date.getUTCMonth());
  const daysSinceMonday = (date.getUTCDay() + 6) % 7;
  return Math.floor(time / DAY) * DAY - daysSinceMonday * DAY;
}

/** `days` must be in order. A period that starts before the first of them is joined from what is there. */
export function joinDays(days: readonly Candle[], interval: CalendarInterval): Candle[] {
  const periods: Candle[] = [];
  for (const day of days) {
    const time = startOfPeriod(day.time, interval);
    const period = periods.at(-1);
    if (period?.time !== time) {
      periods.push({ ...day, time });
      continue;
    }
    period.high = Math.max(period.high, day.high);
    period.low = Math.min(period.low, day.low);
    period.close = day.close;
    period.volume += day.volume;
  }
  return periods;
}
