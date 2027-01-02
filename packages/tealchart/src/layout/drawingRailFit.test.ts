import { describe, expect, it } from 'vitest';

import { fitDrawingRail } from './drawingRailFit';

const fit = (available: number) =>
  fitDrawingRail({ available, rows: 10, regularPitch: 36, minPitch: 30, fixed: 20, arrowSize: 14 });

describe('fitDrawingRail', () => {
  it.each([
    [1_000, 36, true],
    [380, 36, true],
    [379, 35, true],
    [320, 30, true],
    // The dividers go before a tool does.
    [319, 30, false],
    [300, 30, false],
  ])('shows every tool in %i px, closer together when it has to', (available, pitch, hasFixed) => {
    expect(fit(available)).toEqual({ pitch, visibleRows: 10, hasFixed, scrolls: false, arrowSize: 14 });
  });

  it('scrolls only then, by whole tools and with room for the arrows', () => {
    expect(fit(299)).toEqual({ pitch: 30, visibleRows: 9, hasFixed: false, scrolls: true, arrowSize: 14 });
    for (let available = 30; available < 300; available++) {
      const { arrowSize, pitch, scrolls, visibleRows } = fit(available);
      expect([scrolls, visibleRows >= 1, visibleRows * pitch + 2 * arrowSize <= available]).toEqual([true, true, true]);
    }
  });

  it('makes the arrows smaller in a rail with room for one tool only', () => {
    expect(fit(50)).toMatchObject({ visibleRows: 1, arrowSize: 10 });
    expect(fit(10)).toMatchObject({ visibleRows: 1, arrowSize: 0 });
  });
});
