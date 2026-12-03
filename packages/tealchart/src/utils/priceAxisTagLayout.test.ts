import { describe, expect, it } from 'vitest';

import { resolveNativePriceAxisTagStackKeepingTradeTags as resolve } from './priceAxisTagLayout';

describe('bounded trade axis packing (TEAL-309)', () => {
  it.each([false, true])(
    'preserves price order when distinct sources clamp to the same center (reverse=%s)',
    (reverse) => {
      const sources = [
        { id: 'z-higher-price', originalY: 0, height: 17, role: 'trade' as const },
        { id: 'a-lower-price', originalY: 20, height: 17, role: 'trade' as const },
      ];
      const result = resolve(reverse ? sources.reverse() : sources, 24, 120, 2, { minY: 0, maxY: 120 });
      expect(result.map((tag) => tag.id)).toEqual(['z-higher-price', 'a-lower-price']);
      expect(result[0].centerY + 8.5).toBeLessThanOrEqual(result[1].centerY - 8.5);
    },
  );

  it.each([40, 28])('reserves a whole overflow slot in a %s px band around a fixed readout', (height) => {
    const result = resolve(
      [
        { id: 'last', originalY: height / 2, height: 18, fixed: true },
        { id: 'order-a', originalY: height / 2 - 1, height: 17, role: 'trade' },
        { id: 'order-b', originalY: height / 2 + 1, height: 17, role: 'trade' },
      ],
      0,
      height,
    );
    const visible = result.filter((tag) => !tag.hidden).sort((a, b) => a.centerY - b.centerY);
    const trigger = visible.find((tag) => tag.overflowCount !== undefined);
    expect(trigger).toBeDefined();
    expect(trigger!.overflowCount).toBe(2);
    expect(result.filter((tag) => tag.collapsedInto === trigger!.id)).toHaveLength(2);
    for (let index = 0; index < visible.length; index++) {
      expect(visible[index].centerY - visible[index].height / 2).toBeGreaterThanOrEqual(0);
      expect(visible[index].centerY + visible[index].height / 2).toBeLessThanOrEqual(height);
      if (index)
        expect(visible[index].centerY - visible[index].height / 2).toBeGreaterThanOrEqual(
          visible[index - 1].centerY + visible[index - 1].height / 2,
        );
    }
  });

  it('hides readouts that extend outside the band, retaining an in-band control', () => {
    const result = resolve(
      [
        { id: 'fixed', originalY: 12, height: 12, fixed: true },
        { id: 'readout', originalY: 25, height: 12, role: 'readout' },
      ],
      0,
      28,
      1,
    );
    expect(result.find((tag) => tag.id === 'readout')).toMatchObject({ hidden: true });
    expect(result.find((tag) => tag.id === 'fixed')?.hidden).toBeUndefined();
  });
});
