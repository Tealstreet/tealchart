import type { FillInput } from './fillGrouping';

import { describe, expect, it } from 'vitest';

import { fillBarStart, groupFills } from './fillGrouping';

const HOUR = 1_699_999_200;
const fill = (over: Partial<FillInput> = {}): FillInput => ({
  orderId: 'a',
  side: 'buy',
  price: 100,
  qty: 1,
  timestamp: HOUR,
  ...over,
});
const groups = (fills: FillInput[], resolution = '60') => [...groupFills(fills, resolution).values()];

describe('groupFills', () => {
  it('counts orders, not partial fills', () => {
    expect(groups([fill(), fill({ timestamp: HOUR + 5 }), fill({ orderId: 'b', timestamp: HOUR + 60 })])).toEqual([
      expect.objectContaining({ orderCount: 2, totalQty: 3, firstTime: HOUR, lastTime: HOUR + 60 }),
    ]);
    expect(groups([fill(), fill({ timestamp: HOUR + 5 })])[0].orderCount).toBe(1);
  });

  it('keeps one group per bar and side', () => {
    const fills = [
      fill(),
      fill({ orderId: 'b', side: 'sell' }),
      fill({ orderId: 'c', timestamp: HOUR + 3_600 }),
      fill({ orderId: 'd', timestamp: HOUR + 3_599 }),
    ];
    expect(groups(fills).map(({ side, orderCount }) => [side, orderCount])).toEqual([
      ['buy', 2],
      ['sell', 1],
      ['buy', 1],
    ]);
    expect(groups(fills, '240')).toHaveLength(2);
  });

  it('puts an order that fills across bars on the bar of its first fill, whatever order the fills arrive in', () => {
    const [group, ...rest] = groups([
      fill({ timestamp: HOUR + 7_200, price: 130 }),
      fill({ timestamp: HOUR + 10, price: 100, qty: 2 }),
      fill({ orderId: 'b', timestamp: HOUR + 20, price: 110 }),
    ]);
    expect(rest).toEqual([]);
    expect(group).toMatchObject({ orderCount: 2, firstTime: HOUR + 10, lastTime: HOUR + 7_200 });
    expect(group.price).toBeCloseTo((130 + 200 + 110) / 4);
  });

  it('keeps one group per order when asked, still merging its partial fills', () => {
    const fills = [fill(), fill({ timestamp: HOUR + 5 }), fill({ orderId: 'b', timestamp: HOUR + 60 })];
    expect([...groupFills(fills, '60', { perOrder: true }).values()]).toEqual([
      expect.objectContaining({ orderCount: 1, totalQty: 2, lastTime: HOUR + 5 }),
      expect.objectContaining({ orderCount: 1, totalQty: 1, firstTime: HOUR + 60 }),
    ]);
  });

  it('splits maker and taker size, leaving out fills that did not say', () => {
    expect(groups([fill({ maker: true, qty: 3 }), fill({ maker: false }), fill()])[0]).toMatchObject({
      totalQty: 5,
      makerQty: 3,
      takerQty: 1,
    });
  });

  it('counts fills without an order id once per second and side, and ignores empty ones', () => {
    const anonymous = [HOUR, HOUR + 0.4, HOUR + 2].map((timestamp) => fill({ orderId: undefined, timestamp }));
    expect(groups([...anonymous, fill({ orderId: 'z', qty: 0 })])[0]).toMatchObject({ orderCount: 2, totalQty: 3 });
  });

  it('keeps one group per order where bars have no fixed length', () => {
    expect(fillBarStart(HOUR, '10R')).toBeUndefined();
    expect(groups([fill(), fill({ orderId: 'b' })], '10R')).toHaveLength(2);
  });

  it('uses the chart’s own bar anchors', () => {
    expect(fillBarStart(Date.UTC(2026, 0, 6) / 1000, '3D')).toBe(Date.UTC(2026, 0, 4) / 1000);
    expect(fillBarStart(Date.UTC(2026, 0, 7) / 1000, '1W')).toBe(Date.UTC(2026, 0, 5) / 1000);
  });
});
