import type { NativeResolvedPriceAxisTag } from './priceAxisTagLayout';

import { describe, expect, it } from 'vitest';

import {
  resolveNativePriceAxisTagStackKeepingTradeTags as resolve,
  resolveNativePriceAxisTagStack,
} from './priceAxisTagLayout';
import {
  NATIVE_PRICE_AXIS_TAG_SIZING,
  NATIVE_PRICE_AXIS_TAG_TWO_LINE_HEIGHT,
  WEB_PRICE_AXIS_TAG_SECONDARY_TEXT_EXTRA_HEIGHT,
  WEB_PRICE_AXIS_TAG_SIZING,
} from './priceAxisTagSizing';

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

// TEAL-1008: Sam's orders, with sell tags drawn among the buys below the last price.
describe('axis tags stay in price order (TEAL-1008)', () => {
  const LAST_PRICE = 46872.5;
  const ORDER_PRICES = [
    47761.2, 47678.5, 47607.8, 47582, 47536.9, 47492.4, 47457.9, 47438.8, 47361.9, 47332, 47276.6, 47246.7, 47197.5,
    47145.6, 46708.8, 46666.2, 46626.9, 46581.3, 46550.7, 46517, 46465.9, 46437.1, 46399.8, 46383.8, 45959.5,
  ];
  const web = WEB_PRICE_AXIS_TAG_SIZING;
  const native = NATIVE_PRICE_AXIS_TAG_SIZING;

  /** What is wrong with the drawn tags, top to bottom; empty when nothing is. */
  function findFaults(tags: NativeResolvedPriceAxisTag[], minY: number, maxY: number): string[] {
    const faults = new Set<string>();
    const visible = tags.filter((tag) => !tag.hidden).sort((a, b) => a.centerY - b.centerY);
    const last = visible.find((tag) => tag.id === 'last');
    const priced = visible.filter((tag) => tag.overflowCount === undefined);
    for (let index = 1; index < priced.length; index += 1)
      if (priced[index].originalY < priced[index - 1].originalY) faults.add('out of price order');
    for (let index = 0; index < visible.length; index += 1) {
      const tag = visible[index];
      const top = tag.centerY - tag.height / 2;
      if (top < minY - 0.5 || tag.centerY + tag.height / 2 > maxY + 0.5) faults.add('off canvas');
      if (index > 0 && top < visible[index - 1].centerY + visible[index - 1].height / 2 - 1e-6) faults.add('overlap');
    }
    for (const overflow of visible.filter((tag) => tag.overflowCount !== undefined)) {
      if (overflow !== visible[0] && overflow !== visible[visible.length - 1]) faults.add('"+N" not at an outer edge');
      const collapsed = tags.filter((tag) => tag.collapsedInto === overflow.id);
      if (collapsed.length !== overflow.overflowCount) faults.add('"+N" miscounts');
      if (last && collapsed.some((tag) => tag.originalY < last.originalY !== overflow.centerY < last.centerY))
        faults.add('"+N" crosses the last price');
    }
    return [...faults];
  }

  it.each([
    ['the reported estimate', 18, 32],
    ['web with a countdown', web.trade.height, web.lastTrade.height + WEB_PRICE_AXIS_TAG_SECONDARY_TEXT_EXTRA_HEIGHT],
    ['web without a countdown', web.trade.height, web.lastTrade.height],
    ['native with a countdown', native.trade.height, NATIVE_PRICE_AXIS_TAG_TWO_LINE_HEIGHT],
    ['native without a countdown', native.trade.height, native.lastTrade.height],
  ])('for every pane height and price range, %s', (_case, tradeHeight, lastHeight) => {
    let layouts = 0;
    const faulty: string[] = [];
    for (let height = 400; height <= 900; height += 20)
      for (let high = 47780; high <= 48300; high += 40)
        for (let low = 45400; low <= 45940; low += 60) {
          const yOf = (price: number) => 30 + ((high - price) / (high - low)) * height;
          const tags = resolve(
            [
              ...ORDER_PRICES.map((price) => ({
                id: String(price),
                originalY: yOf(price),
                height: tradeHeight,
                role: 'trade' as const,
              })),
              { id: 'last', originalY: yOf(LAST_PRICE), height: lastHeight, priority: 100, fixed: true },
            ],
            30,
            30 + height,
            2,
            { minY: 0, maxY: 30 + height },
          );
          layouts += 1;
          const faults = findFaults(tags, 30, 30 + height);
          if (tags.find((tag) => tag.id === 'last')!.centerY !== yOf(LAST_PRICE)) faults.push('last price moved');
          if (faults.length > 0) faulty.push(`${height}/${high}/${low}: ${faults.join(', ')}`);
        }
    expect(layouts).toBe(3640);
    expect(faulty).toEqual([]);
  });

  it.each([
    ['top', 10, 4, 16],
    ['bottom', 390, 384, 396],
  ])('makes room for an order beyond a last price near the %s edge instead of crossing it', (_edge, y, a, b) => {
    const tags = resolve(
      [
        { id: 'last', originalY: y, height: 26, fixed: true, priority: 100 },
        { id: 'above', originalY: a, height: 17, role: 'trade' },
        { id: 'below', originalY: b, height: 17, role: 'trade' },
      ],
      0,
      400,
    );
    expect(tags.some((tag) => tag.hidden)).toBe(false);
    expect([...tags].sort((p, q) => p.centerY - q.centerY).map((tag) => tag.id)).toEqual(['above', 'last', 'below']);
    expect(findFaults(tags, 0, 400)).toEqual([]);
  });

  it('keeps an indicator pane stack, with no fixed tag, in value order', () => {
    // A small deterministic generator: the pane resolves this stack directly, without the trade fallback.
    let seed = 1;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const faulty: number[] = [];
    for (let trial = 0; trial < 2000; trial += 1) {
      const count = 2 + Math.floor(random() * 10);
      const paneHeight = count * 13 + random() * 60;
      const tags = resolveNativePriceAxisTagStack(
        Array.from({ length: count }, (_, index) => ({
          id: `${index}`,
          originalY: random() * paneHeight,
          height: native.indicatorOutput.height,
        })),
        0,
        paneHeight,
      );
      if (findFaults(tags, -Infinity, Infinity).length > 0) faulty.push(trial);
    }
    expect(faulty).toEqual([]);
  });
});
