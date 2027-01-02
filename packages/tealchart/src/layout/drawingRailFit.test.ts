import { describe, expect, it } from 'vitest';

import { fitDrawingRail } from './drawingRailFit';

const fit = (available: number) =>
  fitDrawingRail({ available, rows: 10, regularPitch: 36, minPitch: 30, fixed: 20, arrowSize: 14 });

describe('fitDrawingRail', () => {
  it.each([
    [1_000, 36],
    [380, 36],
    [379, 35],
    [320, 30],
  ])('shows every tool in %i px, closer together when it has to', (available, pitch) => {
    expect(fit(available)).toEqual({ pitch, visibleRows: 10, scrolls: false });
  });

  it('scrolls only then, by whole tools and with room for the arrows', () => {
    expect(fit(319)).toEqual({ pitch: 30, visibleRows: 9, scrolls: true });
    for (let available = 60; available < 320; available++) {
      const { pitch, scrolls, visibleRows } = fit(available);
      expect([scrolls, visibleRows * pitch + 28 <= available]).toEqual([true, true]);
    }
    expect(fit(10).visibleRows).toBe(1);
  });
});
