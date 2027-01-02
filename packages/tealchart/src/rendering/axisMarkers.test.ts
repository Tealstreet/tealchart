import type { Viewport } from '../types';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { getNativeTimeGridSlot, getNativeTimeGridSlotCount } from '../mobile/render/nativeGridSlots';
import { formatTimeAxisLabel, generatePriceMarkers, generateTimeMarkers } from './axisMarkers';

describe('axis marker generation', () => {
  it('generates nice absolute price markers instead of fixed viewport ratios', () => {
    const viewport: Viewport = {
      startTime: 0,
      endTime: 1,
      priceMin: 63_000,
      priceMax: 64_800,
    };

    const markers = generatePriceMarkers(viewport, 360);

    expect(markers).toEqual([63_000, 63_200, 63_400, 63_600, 63_800, 64_000, 64_200, 64_400, 64_600, 64_800]);
  });

  // 14.75 gaps over 380px is a 25.8px pitch, comfortably past the 24px minimum.
  // Counting markers instead rejected it at 16, because the phase put one marker
  // off the bottom of the axis.
  it('fills the axis to the pitch limit rather than the marker count', () => {
    const viewport: Viewport = {
      startTime: 0,
      endTime: 1,
      priceMin: 104_352.5,
      priceMax: 104_647.5,
    };

    const markers = generatePriceMarkers(viewport, 380);

    expect(markers[1] - markers[0]).toBe(20);
    expect(markers.length).toBe(16);
  });

  // The bug this rule exists for: a vertical pan holds the range fixed and slides
  // only the phase, so spacing must not move at all.
  it('holds spacing fixed while a vertical pan slides the grid phase', () => {
    const priceHeight = 380;

    // G (gaps) lands in (14, 15.83] for each, which is exactly where the old
    // marker count could tip past 15 and drop the axis to the next rung.
    for (const [base, range] of [
      [104_500, 295],
      [63_400, 2_900],
      [3.27, 0.29],
    ]) {
      const spacingAt = (offset: number): number => {
        const markers = generatePriceMarkers(
          { startTime: 0, endTime: 1, priceMin: base + offset, priceMax: base + offset + range },
          priceHeight,
        );
        return markers[1] - markers[0];
      };

      const spacing = spacingAt(0);
      for (let step = 0; step < 40; step += 1) {
        expect(spacingAt((spacing * step) / 40)).toBeCloseTo(spacing, 10);
      }
    }
  });

  it('never returns a near-empty axis across a sweep of price magnitudes', () => {
    const priceHeight = 380;
    // A grid straddling both edges shows one marker more than it has gaps.
    const maxLabels = Math.floor(priceHeight / 24) + 1;

    for (const mid of [0.0312, 0.87, 3.27, 47.2, 487.5, 3120, 63_400, 104_500]) {
      for (let fraction = 0.002; fraction <= 0.6; fraction *= 1.09) {
        const range = mid * fraction;
        const viewport: Viewport = {
          startTime: 0,
          endTime: 1,
          priceMin: mid - range / 2,
          priceMax: mid + range / 2,
        };

        const inRange = generatePriceMarkers(viewport, priceHeight).filter(
          (price) => price >= viewport.priceMin && price <= viewport.priceMax,
        );

        expect(inRange.length).toBeLessThanOrEqual(maxLabels);
        expect(inRange.length).toBeGreaterThanOrEqual(4);
      }
    }
  });

  it('aligns time markers to absolute interval boundaries', () => {
    const startTime = Date.UTC(2026, 6, 24, 0, 0, 0);
    const endTime = Date.UTC(2026, 6, 24, 16, 0, 0);
    const viewport: Viewport = {
      startTime,
      endTime,
      priceMin: 0,
      priceMax: 1,
    };

    const markers = generateTimeMarkers(viewport, 320);

    expect(markers.map((marker) => marker.time)).toEqual([
      startTime,
      startTime + 4 * 60 * 60 * 1_000,
      startTime + 8 * 60 * 60 * 1_000,
      startTime + 12 * 60 * 60 * 1_000,
      endTime,
    ]);
    expect(new Set(markers.map((marker) => marker.step))).toEqual(new Set([4 * 60 * 60 * 1_000]));
  });

  it('preserves web time-axis label formatting', () => {
    expect(formatTimeAxisLabel(new Date(2026, 6, 24, 8, 5, 0).getTime(), 60_000)).toBe('8:05');
    expect(formatTimeAxisLabel(new Date(2026, 6, 24, 8, 0, 0).getTime(), 3_600_000)).toBe('8:00');
    expect(formatTimeAxisLabel(new Date(2026, 6, 24, 8, 0, 0).getTime(), 3_600_000, true)).toBe('24 Jul');
    expect(formatTimeAxisLabel(new Date(2026, 6, 24, 0, 0, 0).getTime(), 86_400_000)).toBe('24');
    expect(formatTimeAxisLabel(new Date(2026, 6, 24, 0, 0, 0).getTime(), 86_400_000, true)).toBe('24 Jul');
    expect(formatTimeAxisLabel(new Date(2026, 6, 1, 0, 0, 0).getTime(), 2_592_000_000)).toBe("Jul '26");
    expect(formatTimeAxisLabel(new Date(2026, 0, 1, 0, 0, 0).getTime(), 31_536_000_000)).toBe('2026');
  });

  it('distinguishes second marks within the same minute', () => {
    const start = new Date(2026, 6, 24, 8, 5, 0).getTime();
    expect(formatTimeAxisLabel(start, 5_000)).toBe('8:05:00');
    expect(formatTimeAxisLabel(start + 5_000, 5_000)).toBe('8:05:05');
  });
});

describe('hourly time axis in local time', () => {
  afterEach(() => vi.unstubAllEnvs());

  const CHART_WIDTH = 1_000;

  function webLabels(startTime: number, endTime: number): string[] {
    return generateTimeMarkers({ startTime, endTime, priceMin: 0, priceMax: 1 }, CHART_WIDTH).map((marker) =>
      formatTimeAxisLabel(marker.time, marker.step, marker.startsPeriod),
    );
  }

  function nativeLabels(startTime: number, endTime: number): string[] {
    return Array.from({ length: getNativeTimeGridSlotCount(CHART_WIDTH) }, (_, index) =>
      getNativeTimeGridSlot({ index, startTime, endTime, chartWidth: CHART_WIDTH }),
    )
      .filter((slot) => slot.visible)
      .map((slot) => formatTimeAxisLabel(slot.time, slot.step, slot.startsPeriod));
  }

  // Marks sit 8 hours apart in UTC, so each zone reads its own hours and its own midnight.
  it.each([
    ['UTC', '2026-12-24', '2026-12-27', '24 Dec|8:00|16:00|25 Dec|8:00|16:00|26 Dec|8:00|16:00|27 Dec'],
    ['Asia/Kolkata', '2026-12-24', '2026-12-27', '24 Dec|13:30|21:30|25 Dec|13:30|21:30|26 Dec|13:30|21:30|27 Dec'],
    ['America/St_Johns', '2026-12-24', '2026-12-27', '23 Dec|24 Dec|12:30|20:30|25 Dec|12:30|20:30|26 Dec|12:30|20:30'],
    // Clocks go back on 1 Nov, and forward on 8 Mar.
    ['America/New_York', '2026-10-31', '2026-11-03', '30 Oct|31 Oct|12:00|20:00|1 Nov|11:00|19:00|2 Nov|11:00|19:00'],
    ['America/St_Johns', '2026-03-07', '2026-03-10', '6 Mar|7 Mar|12:30|20:30|8 Mar|13:30|21:30|9 Mar|13:30|21:30'],
    // This zone's clocks change by half an hour, which moves its hourly bars off the hour.
    ['Australia/Lord_Howe', '2026-10-02', '2026-10-05', '2 Oct|18:30|3 Oct|10:30|18:30|4 Oct|11:00|19:00|5 Oct|11:00'],
  ])('reads local times and names each new day in %s from %s', (timeZone, from, to, labels) => {
    vi.stubEnv('TZ', timeZone);
    expect(webLabels(Date.parse(from), Date.parse(to))).toEqual(labels.split('|'));
    expect(nativeLabels(Date.parse(from), Date.parse(to))).toEqual(labels.split('|'));
  });

  it('names only the month on an axis of daily candles', () => {
    vi.stubEnv('TZ', 'UTC');
    const labels = ["Dec '26", '30', '31', "Jan '27", '2', '3'];
    const markers = generateTimeMarkers(
      { startTime: Date.parse('2026-12-29'), endTime: Date.parse('2027-01-03'), priceMin: 0, priceMax: 1 },
      400,
      true,
    );
    expect(markers.map((marker) => formatTimeAxisLabel(marker.time, marker.step, marker.startsPeriod, true))).toEqual(
      labels,
    );
  });

  it('keeps every day on a narrow axis of hourly candles', () => {
    vi.stubEnv('TZ', 'UTC');
    const markers = generateTimeMarkers(
      {
        startTime: Date.parse('2026-12-29T20:00Z'),
        endTime: Date.parse('2027-01-03T20:00Z'),
        priceMin: 0,
        priceMax: 1,
      },
      390,
    );
    const labels = markers.map((marker) => formatTimeAxisLabel(marker.time, marker.step, marker.startsPeriod));
    expect(labels).toEqual(['30 Dec', '31', '1 Jan', '2', '3']);
  });
});

describe('time axis of candles of a day or more', () => {
  afterEach(() => vi.unstubAllEnvs());

  const WEST_AND_EAST = ['UTC', 'America/Los_Angeles', 'Pacific/Auckland'];

  function marks(from: string, to: string, chartWidth: number): { web: string[]; native: string[] } {
    const startTime = Date.parse(from);
    const endTime = Date.parse(to);
    const show = ({ time, step, startsPeriod }: { time: number; step: number; startsPeriod: boolean }) =>
      `${new Date(time).toISOString().slice(0, 10)} ${formatTimeAxisLabel(time, step, startsPeriod, true)}`;
    return {
      web: generateTimeMarkers({ startTime, endTime, priceMin: 0, priceMax: 1 }, chartWidth, true).map(show),
      native: Array.from({ length: getNativeTimeGridSlotCount(chartWidth) }, (_, index) =>
        getNativeTimeGridSlot({ index, startTime, endTime, chartWidth, useUtcDates: true }),
      )
        .filter((slot) => slot.visible)
        .map(show),
    };
  }

  it.each(WEST_AND_EAST)('puts a year on its first day in %s', (timeZone) => {
    vi.stubEnv('TZ', timeZone);
    const expected = ['2023-01-01 2023', '2024-01-01 2024', '2025-01-01 2025', '2026-01-01 2026', '2027-01-01 2027'];
    const { web, native } = marks('2022-02-10', '2027-03-01', 500);
    expect(web).toEqual(expected);
    expect(native).toEqual(expected);
  });

  it.each(WEST_AND_EAST)('puts a month on its first day in %s', (timeZone) => {
    vi.stubEnv('TZ', timeZone);
    const expected = ["2026-11-01 Nov '26", "2026-12-01 Dec '26", "2027-01-01 Jan '27", "2027-02-01 Feb '27"];
    const { web, native } = marks('2026-10-20', '2027-02-10', 350);
    expect(web).toEqual(expected);
    expect(native).toEqual(expected);
  });

  it.each(WEST_AND_EAST)('names a day by its UTC date in %s', (timeZone) => {
    vi.stubEnv('TZ', timeZone);
    const expected = ["2026-02-27 Feb '26", '2026-02-28 28', "2026-03-01 Mar '26", '2026-03-02 2'];
    const { web, native } = marks('2026-02-27', '2026-03-02', 300);
    expect(web).toEqual(expected);
    expect(native).toEqual(expected);
  });
});
