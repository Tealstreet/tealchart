import { describe, expect, it } from 'vitest';

import { createBarSlotGrid, snapTimeToBarSlot } from './crosshairSnap';

const DAY = 24 * 60 * 60 * 1000;

describe('bar slot snapping', () => {
  it('derives the same grid from any loaded bar, so new bars and backfill leave it equal', () => {
    const monday = Date.UTC(2026, 10, 23);
    expect(createBarSlotGrid('1W', monday)).toEqual(createBarSlotGrid('1W', monday - 52 * 7 * DAY));
    expect(createBarSlotGrid('1M', Date.UTC(2026, 10, 1))).toEqual(createBarSlotGrid('1M', Date.UTC(2019, 2, 1)));
  });

  it('snaps weekly time to Monday opens, not epoch multiples of a week', () => {
    const grid = createBarSlotGrid('1W', Date.UTC(2026, 10, 23));
    expect(snapTimeToBarSlot(Date.UTC(2026, 10, 20, 13), grid)).toBe(Date.UTC(2026, 10, 23));
    expect(snapTimeToBarSlot(Date.UTC(2026, 10, 19, 11), grid)).toBe(Date.UTC(2026, 10, 16));
  });

  it('snaps month resolutions to calendar month opens, including into the future', () => {
    const monthly = createBarSlotGrid('1M', Date.UTC(2026, 10, 1));
    expect(snapTimeToBarSlot(Date.UTC(2026, 1, 14, 23), monthly)).toBe(Date.UTC(2026, 1, 1));
    expect(snapTimeToBarSlot(Date.UTC(2026, 1, 15, 1), monthly)).toBe(Date.UTC(2026, 2, 1));
    expect(snapTimeToBarSlot(Date.UTC(2031, 6, 9), monthly)).toBe(Date.UTC(2031, 6, 1));

    const quarterly = createBarSlotGrid('3M', Date.UTC(2026, 9, 1));
    expect(snapTimeToBarSlot(Date.UTC(2026, 1, 20), quarterly)).toBe(Date.UTC(2026, 3, 1));
    expect(snapTimeToBarSlot(Date.UTC(2026, 1, 10), quarterly)).toBe(Date.UTC(2026, 0, 1));
  });

  it('keeps an offset fixed-duration grid, such as daily bars opening at 08:00 UTC', () => {
    const grid = createBarSlotGrid('1D', Date.UTC(2026, 10, 29, 8));
    expect(snapTimeToBarSlot(Date.UTC(2026, 0, 3, 19, 59), grid)).toBe(Date.UTC(2026, 0, 3, 8));
    expect(snapTimeToBarSlot(Date.UTC(2026, 0, 3, 20, 1), grid)).toBe(Date.UTC(2026, 0, 4, 8));
  });
});
