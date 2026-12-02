import type { LabelBounds } from './labelCollision';

import { beforeEach, describe, expect, it } from 'vitest';

import {
  clearCollisionCache,
  fitLabelStackWithinBounds,
  resolveLabelCollisions,
  resolveLabelCollisionsWithinBounds,
} from './labelCollision';

/**
 * Helper: create a label with defaults
 */
function label(originalY: number, height = 20, priority = 0): LabelBounds {
  return { originalY, adjustedY: 0, height, priority };
}

/**
 * Check that adjustedY ordering matches originalY ordering
 * (labels that were higher by price stay higher after de-overlap)
 */
function assertOrdering(labels: LabelBounds[]): void {
  for (let i = 0; i < labels.length; i++) {
    for (let j = i + 1; j < labels.length; j++) {
      if (labels[i].originalY < labels[j].originalY) {
        expect(labels[i].adjustedY).toBeLessThanOrEqual(labels[j].adjustedY);
      } else if (labels[i].originalY > labels[j].originalY) {
        expect(labels[i].adjustedY).toBeGreaterThanOrEqual(labels[j].adjustedY);
      }
    }
  }
}

/**
 * Check that no two labels overlap after resolution
 */
function assertNoOverlaps(labels: LabelBounds[]): void {
  const sorted = [...labels].sort((a, b) => a.adjustedY - b.adjustedY);
  for (let i = 0; i < sorted.length - 1; i++) {
    const aBottom = sorted[i].adjustedY + sorted[i].height / 2;
    const bTop = sorted[i + 1].adjustedY - sorted[i + 1].height / 2;
    expect(aBottom).toBeLessThanOrEqual(bTop + 0.5); // small epsilon for floats
  }
}

describe('resolveLabelCollisions', () => {
  beforeEach(() => {
    clearCollisionCache();
  });

  describe('edge cases', () => {
    it('returns empty array unchanged', () => {
      const result = resolveLabelCollisions([]);
      expect(result).toEqual([]);
    });

    it('sets adjustedY = originalY for single label', () => {
      const labels = [label(100)];
      resolveLabelCollisions(labels);
      expect(labels[0].adjustedY).toBe(100);
    });
  });

  describe('non-overlapping labels', () => {
    it('preserves positions when labels are far apart', () => {
      const labels = [label(100), label(200), label(300)];
      resolveLabelCollisions(labels);
      expect(labels[0].adjustedY).toBe(100);
      expect(labels[1].adjustedY).toBe(200);
      expect(labels[2].adjustedY).toBe(300);
    });

    it('preserves positions when labels just barely do not overlap', () => {
      // height=20, so label at 100 spans [90, 110], label at 125 spans [115, 135]
      // Gap of 5px between them — no overlap
      const labels = [label(100, 20), label(125, 20)];
      resolveLabelCollisions(labels);
      expect(labels[0].adjustedY).toBe(100);
      expect(labels[1].adjustedY).toBe(125);
    });
  });

  describe('overlapping pairs', () => {
    it('separates two overlapping labels', () => {
      // Both at Y=100, height=20 — they overlap completely
      const labels = [label(100, 20), label(105, 20)];
      resolveLabelCollisions(labels);
      assertNoOverlaps(labels);
    });

    it('anchors higher priority label in place', () => {
      const labels = [label(100, 20, 0), label(105, 20, 10)];
      resolveLabelCollisions(labels);
      // The priority-10 label should stay at its original position
      expect(labels[1].adjustedY).toBe(105);
      assertNoOverlaps(labels);
    });

    it('keeps fixed label in place while moving overlapping labels', () => {
      const labels = [
        { ...label(92, 24, 90), id: 'order-above' },
        { ...label(100, 26, 100), id: 'last-trade', fixed: true },
        { ...label(108, 24, 90), id: 'order-below' },
      ];

      resolveLabelCollisions(labels);

      expect(labels[1].adjustedY).toBe(100);
      assertNoOverlaps(labels);
    });

    it('handles exactly touching labels (within margin)', () => {
      // height=20, label at 100 spans [90,110], label at 120 spans [110,130]
      // Touching at 110 — within the 2px margin, should cluster
      const labels = [label(100, 20), label(120, 20)];
      resolveLabelCollisions(labels);
      assertNoOverlaps(labels);
    });
  });

  describe('cluster stacking', () => {
    it('stacks 3 overlapping labels without gaps', () => {
      const labels = [label(100, 20), label(105, 20), label(110, 20)];
      resolveLabelCollisions(labels);
      assertNoOverlaps(labels);
    });

    it('stacks labels above and below anchor', () => {
      // Anchor (priority 10) in the middle, two others crowd around it
      const labels = [
        label(95, 20, 0),
        label(100, 20, 10), // anchor
        label(105, 20, 0),
      ];
      resolveLabelCollisions(labels);
      // Anchor stays at 100
      expect(labels[1].adjustedY).toBe(100);
      assertNoOverlaps(labels);
    });

    it('handles 5 labels in a cluster', () => {
      const labels = Array.from({ length: 5 }, (_, i) => label(100 + i * 5, 20));
      resolveLabelCollisions(labels);
      assertNoOverlaps(labels);
    });
  });

  describe('multiple independent clusters', () => {
    it('resolves two separate clusters independently', () => {
      const cluster1 = [label(100, 20), label(105, 20)];
      const cluster2 = [label(300, 20), label(305, 20)];
      const labels = [...cluster1, ...cluster2];
      resolveLabelCollisions(labels);
      assertNoOverlaps(labels);

      // Clusters should not merge — adjusted positions should stay near originals
      const group1 = labels.slice(0, 2);
      const group2 = labels.slice(2, 4);
      const group1Center = (group1[0].adjustedY + group1[1].adjustedY) / 2;
      const group2Center = (group2[0].adjustedY + group2[1].adjustedY) / 2;
      expect(Math.abs(group1Center - 102.5)).toBeLessThan(30);
      expect(Math.abs(group2Center - 302.5)).toBeLessThan(30);
    });
  });

  describe('property: no overlaps for any input', () => {
    it('never produces overlapping output for random inputs', () => {
      for (let trial = 0; trial < 20; trial++) {
        clearCollisionCache();
        const count = 3 + Math.floor(Math.random() * 8);
        const labels = Array.from({ length: count }, () =>
          label(Math.random() * 500, 15 + Math.random() * 25, Math.floor(Math.random() * 5)),
        );
        resolveLabelCollisions(labels);
        assertNoOverlaps(labels);
      }
    });
  });

  describe('cache behavior', () => {
    it('returns same results for identical inputs (cache hit)', () => {
      const labels1 = [label(100, 20), label(105, 20)];
      resolveLabelCollisions(labels1);
      const y1a = labels1[0].adjustedY;
      const y1b = labels1[1].adjustedY;

      const labels2 = [label(100, 20), label(105, 20)];
      resolveLabelCollisions(labels2);
      expect(labels2[0].adjustedY).toBe(y1a);
      expect(labels2[1].adjustedY).toBe(y1b);
    });

    it('clearCollisionCache forces recomputation', () => {
      const labels = [label(100, 20), label(105, 20)];
      resolveLabelCollisions(labels);
      clearCollisionCache();

      // Should still produce correct results after cache clear
      const labels2 = [label(100, 20), label(105, 20)];
      resolveLabelCollisions(labels2);
      assertNoOverlaps(labels2);
    });

    it('does not reuse cache entries across fixed label state changes', () => {
      const labels1 = [
        { ...label(100, 20, 0), id: 'order' },
        { ...label(105, 20, 0), id: 'last-trade' },
      ];
      resolveLabelCollisions(labels1);

      const labels2 = [
        { ...label(100, 20, 0), id: 'order' },
        { ...label(105, 20, 100), id: 'last-trade', fixed: true },
      ];
      resolveLabelCollisions(labels2);

      expect(labels2[1].adjustedY).toBe(105);
      assertNoOverlaps(labels2);
    });

    it('does not reuse a stale fixed label position for sub-pixel moves', () => {
      const labels1 = [
        { ...label(100, 20, 0), id: 'order' },
        { ...label(105, 20, 100), id: 'last-trade', fixed: true },
      ];
      resolveLabelCollisions(labels1);

      const labels2 = [
        { ...label(100, 20, 0), id: 'order' },
        { ...label(105.04, 20, 100), id: 'last-trade', fixed: true },
      ];
      resolveLabelCollisions(labels2);

      expect(labels2[1].adjustedY).toBe(105.04);
      assertNoOverlaps(labels2);
    });
  });

  describe('priority anchoring', () => {
    it('highest priority label keeps its exact position', () => {
      const labels = [
        label(100, 20, 1),
        label(102, 20, 100), // highest priority
        label(104, 20, 1),
      ];
      resolveLabelCollisions(labels);
      expect(labels[1].adjustedY).toBe(102);
      assertNoOverlaps(labels);
    });

    it('uses lower originalY as tiebreaker for equal priority', () => {
      const labels = [label(90, 20, 5), label(95, 20, 5)];
      resolveLabelCollisions(labels);
      // The one at Y=90 (lower = higher on screen) should anchor
      expect(labels[0].adjustedY).toBe(90);
      assertNoOverlaps(labels);
    });
  });

  describe('varied heights', () => {
    it('handles labels with different heights', () => {
      const labels = [
        label(100, 30), // tall
        label(110, 10), // short
        label(115, 20), // medium
      ];
      resolveLabelCollisions(labels);
      assertNoOverlaps(labels);
    });
  });

  describe('ordering preservation', () => {
    it('maintains originalY ordering in adjustedY', () => {
      // Labels close together that could get swapped during de-overlap
      const labels = [label(100, 20), label(105, 20), label(110, 20)];
      resolveLabelCollisions(labels);
      assertNoOverlaps(labels);
      assertOrdering(labels);
    });

    it('maintains ordering with mixed priorities', () => {
      // High priority in middle could push others out of order
      const labels = [
        label(100, 20, 1),
        label(105, 20, 10), // anchor
        label(108, 20, 1),
        label(112, 20, 1),
      ];
      resolveLabelCollisions(labels);
      assertNoOverlaps(labels);
      assertOrdering(labels);
    });

    it('maintains ordering for tightly packed labels', () => {
      // 6 labels within 30px — forces lots of pushing
      const labels = [
        label(100, 18, 0),
        label(103, 18, 0),
        label(106, 18, 5),
        label(109, 18, 0),
        label(112, 18, 0),
        label(115, 18, 0),
      ];
      resolveLabelCollisions(labels);
      assertNoOverlaps(labels);
      assertOrdering(labels);
    });

    it('never produces inverted ordering for random inputs', () => {
      for (let trial = 0; trial < 50; trial++) {
        clearCollisionCache();
        const count = 3 + Math.floor(Math.random() * 8);
        const labels = Array.from({ length: count }, () =>
          label(Math.random() * 500, 15 + Math.random() * 25, Math.floor(Math.random() * 5)),
        );
        resolveLabelCollisions(labels);
        assertNoOverlaps(labels);
        assertOrdering(labels);
      }
    });
  });
});

describe('resolveLabelCollisionsWithinBounds', () => {
  beforeEach(() => {
    clearCollisionCache();
  });

  it('preserves price ordering while evicting a crowded stack from the last-trade tag', () => {
    const labels = [
      { ...label(76, 50, 50), id: 'high' },
      { ...label(77, 36), id: 'middle' },
      { ...label(105, 36, 50), id: 'low' },
      { ...label(180, 26, 100), id: 'last-trade', fixed: true },
    ];
    resolveLabelCollisionsWithinBounds(labels, 0, 200);
    assertOrdering(labels);
    assertNoOverlaps(labels);
    expect(labels[3].adjustedY).toBe(180);
  });

  it('finishes ordering a mixed-height stack larger than five labels without a fixed anchor', () => {
    const labels = [
      [71, 50, 50], [36, 36, 90], [318, 36, 50], [45, 50, 0],
      [115, 36, 0], [129, 18, 90], [297, 50, 0], [139, 18, 0],
      [184, 12, 50], [106, 36, 50], [55, 36, 50],
    ].map(([y, height, priority], index) => ({ ...label(y, height, priority), id: `order-${index}` }));
    resolveLabelCollisionsWithinBounds(labels, 0, 400);
    assertOrdering(labels);
    assertNoOverlaps(labels);
  });

  it.each([true, false])('does not reuse cached ordering after subpixel crossings (IDs: %s)', (withIds) => {
    const create = (a: number, b: number) => [
      { ...label(a), ...(withIds ? { id: 'a' } : {}) },
      { ...label(b), ...(withIds ? { id: 'b' } : {}) },
    ];
    resolveLabelCollisionsWithinBounds(create(100.01, 100.02), 0, 200);
    const crossed = create(100.02, 100.01);
    resolveLabelCollisionsWithinBounds(crossed, 0, 200);
    assertOrdering(crossed);
    assertNoOverlaps(crossed);
    clearCollisionCache();
    const cold = create(100.02, 100.01);
    resolveLabelCollisionsWithinBounds(cold, 0, 200);
    expect(crossed.map((item) => item.adjustedY)).toEqual(cold.map((item) => item.adjustedY));
  });

  it('moves a bottom-crowded stack into bounds without collapsing labels onto the floor', () => {
    const labels = [
      { ...label(178, 20), id: 'a' },
      { ...label(188, 20), id: 'b' },
      { ...label(198, 20), id: 'c' },
    ];

    resolveLabelCollisionsWithinBounds(labels, 100, 200);

    assertNoOverlaps(labels);
    for (const current of labels) {
      expect(current.adjustedY - current.height / 2).toBeGreaterThanOrEqual(100);
      expect(current.adjustedY + current.height / 2).toBeLessThanOrEqual(200);
    }
  });

  it('keeps fixed labels stable while bounded movable labels give way', () => {
    const labels = [
      { ...label(170, 20), id: 'movable-a' },
      { ...label(180, 20), id: 'last-trade', fixed: true },
      { ...label(190, 20), id: 'movable-b' },
    ];

    resolveLabelCollisionsWithinBounds(labels, 100, 220);

    expect(labels.find((current) => current.id === 'last-trade')?.adjustedY).toBe(180);
    assertNoOverlaps(labels);
  });
});

describe('fixed label is never overlapped', () => {
  beforeEach(() => {
    clearCollisionCache();
  });

  function stackOverflowingItsBand(): LabelBounds[] {
    const height = 32;
    return [
      ...Array.from({ length: 18 }, (_, index) => ({
        id: `order-${index}`,
        originalY: 240 + index * 4,
        adjustedY: 240 + index * 4,
        height,
      })),
      { id: 'last-trade', originalY: 380, adjustedY: 380, height, fixed: true, priority: 100 },
    ];
  }

  it('keeps a stack taller than its band off the last-trade tag', () => {
    const labels = stackOverflowingItsBand();

    resolveLabelCollisionsWithinBounds(labels, 0, 400);

    const lastTrade = labels.find((current) => current.id === 'last-trade')!;
    expect(lastTrade.adjustedY).toBe(380);
    for (const current of labels) {
      if (current === lastTrade) continue;
      expect(Math.abs(current.adjustedY - lastTrade.adjustedY)).toBeGreaterThanOrEqual(current.height - 0.1);
    }
  });

  it('leaves the band rather than covering the last-trade tag', () => {
    const labels = stackOverflowingItsBand();

    resolveLabelCollisionsWithinBounds(labels, 0, 400);

    // Something has to give when the stack does not fit; it is the movable
    // labels, which the caller then culls as off-screen.
    expect(Math.min(...labels.map((current) => current.adjustedY))).toBeLessThan(0);
  });
});

describe('fitLabelStackWithinBounds', () => {
  beforeEach(() => clearCollisionCache());

  it('squeezes a stack taller than its band evenly into it, in order', () => {
    const labels = Array.from({ length: 16 }, (_, index) => label(150 + index));
    fitLabelStackWithinBounds(labels, 0, 300);
    const sorted = [...labels].sort((a, b) => a.originalY - b.originalY);
    // The end labels sit flush with the band; the 20 px spacing shrinks to 280 / 15.
    sorted.forEach((current, index) => {
      expect(current.adjustedY).toBeCloseTo(10 + index * (280 / 15), 5);
    });
  });

  it('leaves a stack that fits exactly where the bounded resolver puts it', () => {
    const labels = [label(100), label(105), label(260)];
    const expected = resolveLabelCollisionsWithinBounds(
      labels.map((current) => ({ ...current })),
      0,
      300,
    ).map((current) => current.adjustedY);
    fitLabelStackWithinBounds(labels, 0, 300);
    expect(labels.map((current) => current.adjustedY)).toEqual(expected);
  });

  // Codex review of #1593: spacing by each preceding full height pushed the last label of a
  // mixed-height stack past the band.
  it.each([
    ['tall first', [40, 20, 20, 20]],
    ['tall last', [20, 20, 20, 40]],
  ])('keeps every label of a mixed-height stack inside its band (%s)', (_, heights) => {
    const labels = heights.map((height, index) => label(10 + index, height));
    fitLabelStackWithinBounds(labels, 0, 80);
    for (const current of labels) {
      expect(current.adjustedY - current.height / 2).toBeGreaterThanOrEqual(-1e-9);
      expect(current.adjustedY + current.height / 2).toBeLessThanOrEqual(80 + 1e-9);
    }
    for (let index = 1; index < labels.length; index += 1) {
      expect(labels[index].adjustedY).toBeGreaterThan(labels[index - 1].adjustedY);
    }
  });

  it('never produces a non-finite position in a band shorter than one label', () => {
    const lone = [label(5)];
    fitLabelStackWithinBounds(lone, 0, 12);
    expect(lone[0].adjustedY).toBe(10);
    const pair = [label(5), label(6)];
    fitLabelStackWithinBounds(pair, 0, 12);
    for (const current of pair) expect(Number.isFinite(current.adjustedY)).toBe(true);
  });
});
