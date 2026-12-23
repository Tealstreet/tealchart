import type { FillGroup } from './fillGrouping';
import type { FillTooltipOptions } from './fillMarkerTooltip';

import { describe, expect, it } from 'vitest';

import { getFillTooltip } from './fillMarkerTooltip';

const T0 = Date.UTC(2026, 11, 22, 11, 35) / 1000;
const texts = (over: Partial<FillGroup> = {}, options: FillTooltipOptions & { pricePrecision?: number } = {}) =>
  getFillTooltip(
    { side: 'buy', orderCount: 3, price: 100.5, totalQty: 2, firstTime: T0, lastTime: T0, makerQty: 0, takerQty: 0, ...over },
    'green',
    { pricePrecision: 0.1, sizePrecision: 0.001, timeZone: 'Etc/UTC', ...options },
  ).map(({ text }) => text);

describe('getFillTooltip', () => {
  it('shows side, order count, average price and total size', () => {
    expect(texts().slice(0, 3)).toEqual(['Buy · 3 orders', 'Avg 100.5', 'Size 2.000']);
    expect(texts({ side: 'sell', orderCount: 1 })[0]).toBe('Sell · 1 order');
    expect(texts({ totalQty: 15_000 })[2]).toBe('Size 15.0k');
  });

  it('shows the time range of an order that filled across bars', () => {
    const single = texts({ orderCount: 1 })[3];
    expect(single).toContain('11:35:00');
    expect(single).not.toContain('–');
    expect(texts({ orderCount: 1, lastTime: T0 + 600 })[3]).toBe(`${single} – 11:45:00`);
    // A range that ends on another day names it.
    expect(texts({ lastTime: T0 + 86_400 })[3]).toContain('23');
  });

  it('uses the chart’s time zone, and the browser’s for one it does not know', () => {
    expect(texts({}, { timeZone: 'Asia/Tokyo' })[3]).toContain('20:35:00');
    expect(texts({}, { timeZone: 'exchange' })[3]).toBe(texts({}, { timeZone: undefined })[3]);
  });

  it('shows a maker/taker split only when every fill was labelled', () => {
    expect(texts({ makerQty: 1.5, takerQty: 0.5 })[4]).toBe('Maker 75% / Taker 25%');
    expect(texts({ makerQty: 2 })[4]).toBe('Maker');
    expect(texts({ takerQty: 2 })[4]).toBe('Taker');
    expect(texts({ makerQty: 1 })[4]).toBeUndefined();
  });

  it('lets the host hide the size and choose the wording and formats', () => {
    expect(texts({}, { hideSize: true }).some((text) => text.startsWith('Size'))).toBe(false);
    expect(
      texts({}, { labels: { buy: 'Kauf', orders: 'Orders' }, formatPrice: (price) => `$${price}`, formatSize: () => 'x' }).slice(0, 3),
    ).toEqual(['Kauf · 3 Orders', 'Avg $100.5', 'Size x']);
  });
});
