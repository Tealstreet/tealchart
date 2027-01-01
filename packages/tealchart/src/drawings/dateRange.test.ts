import { afterEach, describe, expect, it } from 'vitest';

import { clearChartStoreCache } from '../state/chartState';
import {
  formatUserDrawingDateRangeBars,
  formatUserDrawingDateRangeDuration,
  resolveUserDrawingDateRangeMetrics,
} from './dateRange';

describe('user drawing date range metrics', () => {
  afterEach(() => {
    clearChartStoreCache();
  });

  it('formats elapsed durations by largest useful unit', () => {
    expect(formatUserDrawingDateRangeDuration(500)).toBe('500 ms');
    expect(formatUserDrawingDateRangeDuration(2_000)).toBe('2 seconds');
    expect(formatUserDrawingDateRangeDuration(90_000)).toBe('1.5 minutes');
    expect(formatUserDrawingDateRangeDuration(7_200_000)).toBe('2 hours');
    expect(formatUserDrawingDateRangeDuration(129_600_000)).toBe('1.5 days');
  });

  it('resolves anchor order independent duration labels', () => {
    expect(resolveUserDrawingDateRangeMetrics({ time: 0, price: 10 }, { time: 90_000, price: 20 })).toEqual({
      deltaMs: 90_000,
      barCount: null,
      label: '1.5 minutes',
    });
    expect(resolveUserDrawingDateRangeMetrics({ time: 90_000, price: 20 }, { time: 0, price: 10 })).toEqual({
      deltaMs: 90_000,
      barCount: null,
      label: '1.5 minutes',
    });
  });

  it('adds inclusive bar counts when bar data is available', () => {
    expect(formatUserDrawingDateRangeBars(1)).toBe('1 bar');
    expect(formatUserDrawingDateRangeBars(2)).toBe('2 bars');
    expect(
      resolveUserDrawingDateRangeMetrics({ time: 0, price: 10 }, { time: 90_000, price: 20 }, [
        { time: 0 },
        { time: 30_000 },
        { time: 90_000 },
        { time: 120_000 },
      ]),
    ).toEqual({
      deltaMs: 90_000,
      barCount: 3,
      label: '3 bars, 1.5 minutes',
    });
  });

  it('counts bars back when the range is drawn right to left', () => {
    expect(formatUserDrawingDateRangeBars(-1)).toBe('-1 bar');
    expect(
      resolveUserDrawingDateRangeMetrics({ time: 90_000, price: 20 }, { time: 0, price: 10 }, [
        { time: 0 },
        { time: 30_000 },
        { time: 90_000 },
        { time: 120_000 },
      ]),
    ).toEqual({
      deltaMs: 90_000,
      barCount: -3,
      label: '-3 bars, 1.5 minutes',
    });
  });

  // GLYDE-1744: a range into the empty space counted only up to the last candle.
  it('counts the bars still to come, by the spacing of the last ones', () => {
    const HOUR = 3_600_000;
    const bars = Array.from({ length: 30 }, (_, index) => ({ time: index * HOUR }));
    const count = (from: number, to: number, of = bars) =>
      resolveUserDrawingDateRangeMetrics({ time: from * HOUR, price: 1 }, { time: to * HOUR, price: 1 }, of).barCount;
    expect(count(24, 33.4)).toBe(10);
    expect(count(33.4, 24)).toBe(-10);
    // As many as the same range has among candles.
    expect(count(14, 23.4)).toBe(10);
    expect(count(31, 33)).toBe(3);
    expect(count(29.2, 29.8)).toBe(0);
    // A missing candle is no change of interval.
    expect(count(24, 33.4, bars.filter((_, index) => index !== 28))).toBe(9);
    expect(count(24, 33.4, bars.slice(24, 25))).toBe(1);
  });

  it.each([1, 3])('counts the %i-month bars to come by the calendar', (length) => {
    const all = Array.from({ length: 120 }, (_, index) => ({ time: Date.UTC(2022, index * length, 1) }));
    const count = (from: number, to: number, of: typeof all) =>
      resolveUserDrawingDateRangeMetrics({ time: from, price: 1 }, { time: to, price: 1 }, of).barCount;
    const now = all.slice(0, 60);
    for (const [from, to] of [[59, 71], [61, 62], [59, 119], [70, 70], [40, 90]]) {
      expect(count(all[from].time, all[to].time, now)).toBe(count(all[from].time, all[to].time, all));
      expect(count(all[from].time + 1, all[to].time - 1, now)).toBe(count(all[from].time + 1, all[to].time - 1, all));
    }
  });

  it('counts nothing to come for a time that is no date', () => {
    const months = Array.from({ length: 6 }, (_, index) => ({ time: Date.UTC(2026, index, 1) }));
    for (const from of [months[5].time, Date.UTC(2026, 9, 1)])
      for (const time of [Number.NaN, 9e15])
        expect(
          resolveUserDrawingDateRangeMetrics({ time: from, price: 1 }, { time, price: 1 }, months).barCount,
        ).toBe(from === months[5].time && time === 9e15 ? 1 : 0);
  });

  it.each([28, 45])('counts %i-day bars by their days, not as months', (days) => {
    const all = Array.from({ length: 60 }, (_, index) => ({ time: index * days * 86_400_000 }));
    const count = (of: typeof all) =>
      resolveUserDrawingDateRangeMetrics({ time: all[28].time, price: 1 }, { time: all[42].time, price: 1 }, of).barCount;
    expect(count(all.slice(0, 30))).toBe(15);
    expect(count(all)).toBe(15);
  });
});
