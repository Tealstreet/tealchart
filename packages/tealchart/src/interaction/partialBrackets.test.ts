import { describe, expect, it } from 'vitest';

import {
  calculatePartialBracketIndexFromDelta,
  calculatePartialBracketPercent,
  calculatePartialBracketPercentFromDelta,
  calculatePartialBracketScaleIndex,
  calculatePartialBracketScalePercent,
  PARTIAL_BRACKET_DIMMED_OPACITY,
  PARTIAL_BRACKET_MARKER_INTERVAL,
  PARTIAL_BRACKET_MIN_SCALE_STEP,
  partialBracketScalePercents,
  resolvePartialBracketMarkers,
  resolvePartialBracketScaleMarkers,
  resolvePartialBracketScaleStep,
} from './partialBrackets';

const BASE = {
  dragStartX: 400,
  zoneLeft: 0,
  zoneRight: 800,
  characterWidth: 6,
  paddingX: 6,
  minGap: 8,
};

const markersAt = (currentX: number, overrides: Partial<typeof BASE> = {}) =>
  resolvePartialBracketMarkers({ ...BASE, ...overrides, currentX });

describe('calculatePartialBracketPercentFromDelta', () => {
  // The bands split on the midpoints between markers spaced 55px apart.
  it('steps down through the ladder as the drag lengthens', () => {
    expect(calculatePartialBracketPercentFromDelta(0)).toBe(100);
    expect(calculatePartialBracketPercentFromDelta(27)).toBe(100);
    expect(calculatePartialBracketPercentFromDelta(28)).toBe(75);
    expect(calculatePartialBracketPercentFromDelta(82)).toBe(75);
    expect(calculatePartialBracketPercentFromDelta(137)).toBe(50);
    expect(calculatePartialBracketPercentFromDelta(192)).toBe(25);
    expect(calculatePartialBracketPercentFromDelta(193)).toBe(10);
  });

  it('is direction agnostic', () => {
    for (const delta of [30, 90, 150, 200]) {
      expect(calculatePartialBracketPercentFromDelta(-delta)).toBe(calculatePartialBracketPercentFromDelta(delta));
    }
  });

  it('reads the same through the start/current wrapper', () => {
    expect(calculatePartialBracketPercent(400, 300)).toBe(calculatePartialBracketPercentFromDelta(-100));
  });

  it('uses custom percentages in drag-distance order', () => {
    const customPercents = [11, 33, 47, 71, 92];
    expect(calculatePartialBracketPercentFromDelta(0, customPercents)).toBe(92);
    expect(calculatePartialBracketPercentFromDelta(100, customPercents)).toBe(47);
    expect(calculatePartialBracketPercentFromDelta(220, customPercents)).toBe(11);
  });

  it('still returns a stable active band when custom percentages contain duplicates', () => {
    const withDuplicates = [100, 25, 25, 25, 10];
    expect(calculatePartialBracketIndexFromDelta(0, withDuplicates.length)).toBe(0);
    expect(calculatePartialBracketIndexFromDelta(90, withDuplicates.length)).toBe(2);
    expect(calculatePartialBracketIndexFromDelta(160, withDuplicates.length)).toBe(3);
    expect(calculatePartialBracketIndexFromDelta(500, withDuplicates.length)).toBe(4);
    expect(calculatePartialBracketPercentFromDelta(90, withDuplicates)).toBe(25);
  });
});

describe('resolvePartialBracketMarkers', () => {
  // Was mirrored, so every percent except 100 appeared twice with nothing
  // saying which side was active.
  describe('one arm only', () => {
    it('draws each percent exactly once', () => {
      const percents = markersAt(560).map((marker) => marker.percent);
      expect(percents).toEqual([100, 75, 50, 25, 10]);
      expect(new Set(percents).size).toBe(percents.length);
    });

    it('draws custom percents in descending drag order', () => {
      const percents = markersAt(560, { partialPercents: [11, 33, 47, 71, 92] } as any).map((marker) => marker.percent);
      expect(percents).toEqual([92, 71, 47, 33, 11]);
    });

    it('lays the ladder out to the right when dragging right', () => {
      const markers = markersAt(560);
      expect(markers[0].centerX).toBe(400);
      expect(markers[1].centerX).toBe(400 + PARTIAL_BRACKET_MARKER_INTERVAL);
      expect(markers[4].centerX).toBe(400 + PARTIAL_BRACKET_MARKER_INTERVAL * 4);
    });

    it('mirrors the ladder to the left when dragging left', () => {
      const markers = markersAt(240);
      expect(markers[1].centerX).toBe(400 - PARTIAL_BRACKET_MARKER_INTERVAL);
      expect(markers[4].centerX).toBe(400 - PARTIAL_BRACKET_MARKER_INTERVAL * 4);
    });

    // A one-sided ladder must not imply a one-sided percent.
    it('marks the same percent active whichever way the drag went', () => {
      const right = markersAt(400 + 100).find((marker) => marker.isActive);
      const left = markersAt(400 - 100).find((marker) => marker.isActive);
      expect(right?.percent).toBe(left?.percent);
      expect(right?.percent).toBe(calculatePartialBracketPercentFromDelta(100));
    });

    // Keying active by percent value would highlight every slot sharing that value.
    it('highlights exactly one slot even when the ladder has duplicate percents', () => {
      const markers = markersAt(400 + 100, { partialPercents: [100, 25, 25, 25, 10] } as any);
      const active = markers.filter((marker) => marker.isActive);
      expect(active).toHaveLength(1);
      // 100px delta maps to band index 2 (center at offset 110).
      expect(active[0].centerX).toBe(400 + PARTIAL_BRACKET_MARKER_INTERVAL * 2);
    });
  });

  // Native deleted markers near the active one, so they blinked out and back.
  describe('crowded markers dim rather than vanish', () => {
    it('keeps every marker present', () => {
      expect(markersAt(400).length).toBe(5);
      expect(markersAt(700).length).toBe(5);
    });

    it('dims a neighbour that crowds the active marker', () => {
      const markers = markersAt(400, { characterWidth: 24 });
      const active = markers.find((marker) => marker.isActive);
      const neighbour = markers[1];
      expect(active?.opacity).toBe(1);
      expect(neighbour.opacity).toBe(PARTIAL_BRACKET_DIMMED_OPACITY);
    });

    it('leaves well-spaced markers at full opacity', () => {
      expect(markersAt(400).every((marker) => marker.opacity === 1)).toBe(true);
    });
  });

  // Markers used to clip individually, leaving a lopsided run.
  describe('the ladder shifts as one piece to stay in the pane', () => {
    it('keeps every marker inside a tight zone', () => {
      const markers = markersAt(560, { dragStartX: 700, zoneRight: 760 });
      for (const marker of markers) {
        expect(marker.centerX + marker.width / 2).toBeLessThanOrEqual(760.001);
      }
    });

    it('keeps the spacing even after shifting', () => {
      const markers = markersAt(560, { dragStartX: 700, zoneRight: 760 });
      for (let i = 1; i < markers.length; i += 1) {
        expect(Math.abs(markers[i].centerX - markers[i - 1].centerX)).toBeCloseTo(PARTIAL_BRACKET_MARKER_INTERVAL, 6);
      }
    });

    it('shifts right off a left edge too', () => {
      const markers = markersAt(40, { dragStartX: 100, zoneLeft: 20 });
      for (const marker of markers) {
        expect(marker.centerX - marker.width / 2).toBeGreaterThanOrEqual(19.999);
      }
    });
  });
});

// Native's one-directional scale: smallest on the left, largest under the
// start, dragging right increases.
describe('partial bracket scale (left to right)', () => {
  const STEP = PARTIAL_BRACKET_MARKER_INTERVAL;

  it('orders the percents smallest first', () => {
    expect(partialBracketScalePercents()).toEqual([10, 25, 50, 75, 100]);
    expect(partialBracketScalePercents([11, 33, 47, 71, 92])).toEqual([11, 33, 47, 71, 92]);
  });

  it('starts full size and steps down one band per step of leftward travel', () => {
    expect(calculatePartialBracketScalePercent(0)).toBe(100);
    expect(calculatePartialBracketScalePercent(-STEP)).toBe(75);
    expect(calculatePartialBracketScalePercent(-2 * STEP)).toBe(50);
    expect(calculatePartialBracketScalePercent(-3 * STEP)).toBe(25);
    expect(calculatePartialBracketScalePercent(-4 * STEP)).toBe(10);
    expect(calculatePartialBracketScalePercent(-1000)).toBe(10);
  });

  it('splits bands on the midpoints between chips', () => {
    expect(calculatePartialBracketScalePercent(-27)).toBe(100);
    expect(calculatePartialBracketScalePercent(-28)).toBe(75);
    expect(calculatePartialBracketScalePercent(-82)).toBe(75);
    expect(calculatePartialBracketScalePercent(-83)).toBe(50);
  });

  // The old ladder read |deltaX|, so moving right also shrank the bracket.
  it('holds the largest anywhere right of the start', () => {
    for (const delta of [1, 30, 90, 220, 1000]) {
      expect(calculatePartialBracketScalePercent(delta)).toBe(100);
    }
  });

  it('never decreases as the finger moves right, at any step size', () => {
    for (const step of [PARTIAL_BRACKET_MIN_SCALE_STEP, 18, 37, STEP]) {
      let previous = -Infinity;
      for (let delta = -400; delta <= 100; delta += 1) {
        const index = calculatePartialBracketScaleIndex(delta, 5, step);
        expect(index).toBeGreaterThanOrEqual(previous);
        previous = index;
      }
      expect(previous).toBe(4);
      expect(calculatePartialBracketScaleIndex(-4 * step, 5, step)).toBe(0);
    }
  });

  it('keys duplicates by slot', () => {
    expect(calculatePartialBracketScaleIndex(-STEP, 5)).toBe(3);
    expect(calculatePartialBracketScalePercent(-STEP, STEP, [100, 25, 25, 25, 10])).toBe(25);
  });

  it('falls back to the full interval for an unusable step', () => {
    expect(calculatePartialBracketScaleIndex(-STEP, 5, 0)).toBe(3);
    expect(calculatePartialBracketScaleIndex(-STEP, 5, Number.NaN)).toBe(3);
    expect(calculatePartialBracketScaleIndex(Number.NaN, 5)).toBe(4);
  });

  describe('travel step', () => {
    it('uses the full interval when the start has room for the whole scale', () => {
      expect(resolvePartialBracketScaleStep({ dragStartX: 400, travelLeft: 0, bandCount: 5 })).toBe(STEP);
    });

    // Without this a start near the left edge could never reach the smallest.
    it('compresses so the smallest stays reachable from a start near the left edge', () => {
      const step = resolvePartialBracketScaleStep({ dragStartX: 80, travelLeft: 8, bandCount: 5 });
      expect(step).toBe(18);
      expect(calculatePartialBracketScalePercent(8 - 80, step)).toBe(10);
    });

    it('has a floor so one pixel never spans several bands', () => {
      expect(resolvePartialBracketScaleStep({ dragStartX: 10, travelLeft: 8, bandCount: 5 })).toBe(
        PARTIAL_BRACKET_MIN_SCALE_STEP,
      );
    });
  });

  describe('markers', () => {
    const SCALE = {
      dragStartX: 400,
      zoneLeft: 0,
      zoneRight: 800,
      boundsLeft: 0,
      boundsRight: 800,
      characterWidth: 6,
      paddingX: 6,
      stackedPaddingX: 6,
      stackedOutset: 0,
      activeScale: 1,
    };
    const scaleAt = (currentX: number, overrides: Record<string, unknown> = {}) =>
      resolvePartialBracketScaleMarkers({ ...SCALE, ...overrides, currentX });

    it('lays out smallest to largest, left to right, largest under the start', () => {
      const markers = scaleAt(400);
      expect(markers.map((marker) => marker.percent)).toEqual([10, 25, 50, 75, 100]);
      expect(markers[4].centerX).toBe(400);
      expect(markers[0].centerX).toBe(400 - 4 * STEP);
      for (let i = 1; i < markers.length; i += 1) {
        expect(markers[i].centerX - markers[i - 1].centerX).toBe(STEP);
      }
    });

    it('highlights the chip under the finger at every position across the scale', () => {
      for (let currentX = 400 - 4 * STEP - 40; currentX <= 440; currentX += 1) {
        const markers = scaleAt(currentX);
        const active = markers.filter((marker) => marker.isActive);
        expect(active).toHaveLength(1);
        const nearest = markers.reduce((best, marker) =>
          Math.abs(marker.centerX - currentX) < Math.abs(best.centerX - currentX) ? marker : best,
        );
        expect(active[0].percent).toBe(nearest.percent);
      }
    });

    it('highlights exactly one slot with duplicate percents', () => {
      const markers = scaleAt(400 - STEP, { partialPercents: [100, 25, 25, 25, 10] });
      expect(markers.filter((marker) => marker.isActive).map((marker) => marker.centerX)).toEqual([400 - STEP]);
    });

    it('holds still while the finger moves', () => {
      const still = scaleAt(400).map((marker) => marker.centerX);
      for (const currentX of [100, 250, 399, 401, 700]) {
        expect(scaleAt(currentX).map((marker) => marker.centerX)).toEqual(still);
      }
    });

    it('shifts as one piece to stay in the zone from a start near the left edge', () => {
      const markers = scaleAt(80, { dragStartX: 80, zoneLeft: 8, boundsLeft: 8 });
      expect(markers[0].centerX - markers[0].width / 2).toBeGreaterThanOrEqual(8);
      for (let i = 1; i < markers.length; i += 1) {
        expect(markers[i].centerX - markers[i - 1].centerX).toBe(STEP);
      }
    });

    it('draws the chips closer in a zone narrower than the row, keeping every one inside', () => {
      const markers = scaleAt(280, { dragStartX: 280, zoneLeft: 70, zoneRight: 292, boundsLeft: 70, boundsRight: 292 });
      expect(markers[0].centerX - markers[0].width / 2).toBeGreaterThanOrEqual(70);
      expect(markers[4].centerX + markers[4].width / 2).toBeLessThanOrEqual(292);
      for (let i = 1; i < markers.length; i += 1) {
        expect(markers[i].centerX - markers[i - 1].centerX).toBeLessThan(STEP);
        expect(markers[i].centerX - markers[i - 1].centerX).toBeGreaterThanOrEqual(markers[i].width);
      }
    });

    it('still walks the highlight across the whole shifted row with the compressed step', () => {
      const step = resolvePartialBracketScaleStep({ dragStartX: 80, travelLeft: 8, bandCount: 5 });
      const seen = new Set<number>();
      for (let currentX = 80; currentX >= 8; currentX -= 1) {
        const active = scaleAt(currentX, { dragStartX: 80, zoneLeft: 8, boundsLeft: 8, scaleStep: step }).find(
          (marker) => marker.isActive,
        );
        seen.add(active!.percent);
      }
      expect([...seen]).toEqual([100, 75, 50, 25, 10]);
    });
  });
});
