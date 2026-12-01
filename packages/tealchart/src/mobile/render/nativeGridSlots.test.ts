import { describe, expect, it } from 'vitest';

import { generatePriceMarkers } from '../../rendering/axisMarkers';
import { createNativePriceAxisLaneWidth } from '../utils/nativePriceAxisLane';
import { getNativePriceGridSlot, getNativePriceGridSlotCount, getNativePriceGridSpacing } from './nativeGridSlots';
import { formatNativePriceAxisTickWithPrecisionWorklet } from './nativePriceFormat';

function visiblePrices(priceMin: number, priceMax: number, priceHeight: number): number[] {
  const prices: number[] = [];
  for (let index = 0; index < getNativePriceGridSlotCount(priceHeight); index += 1) {
    const slot = getNativePriceGridSlot({ index, priceMin, priceMax, priceHeight });
    if (slot.visible) prices.push(slot.price);
  }
  return prices;
}

describe('native price grid spacing', () => {
  // TEAL-145: Bybit 1000PEPEUSDT 15m (tick 0.000001) picks the 5e-6 rung, and
  // 5 * 10 ** -6 is 0.0000049999999999999996, which formatted ticks to 20 decimals.
  it('sizes the low-price axis to the drawn tick labels', () => {
    const priceMin = 0.0036172;
    const priceMax = 0.0037108;
    const priceHeight = 600;
    const tickSize = 0.000001;
    const texts: string[] = [];
    for (let index = 0; index < getNativePriceGridSlotCount(priceHeight); index += 1) {
      const slot = getNativePriceGridSlot({ index, priceMin, priceMax, priceHeight });
      if (slot.visible) texts.push(formatNativePriceAxisTickWithPrecisionWorklet(slot.price, slot.spacing, tickSize));
    }

    expect(getNativePriceGridSpacing(priceMin, priceMax, priceHeight)).toBe(0.000005);
    expect(texts).toContain('0.003620');
    expect(createNativePriceAxisLaneWidth({ pricePrecision: tickSize, measurementTexts: texts })).toBe(
      createNativePriceAxisLaneWidth({ pricePrecision: tickSize, measurementTexts: ['0.003620'] }),
    );
  });

  // 14.75 gaps over 380px is a 25.8px pitch, comfortably past the 24px minimum.
  // Counting markers instead rejected it at 16, because the phase put one marker
  // off the bottom of the axis.
  it('fills the axis to the pitch limit rather than the marker count', () => {
    expect(getNativePriceGridSpacing(104_352.5, 104_647.5, 380)).toBe(20);
    expect(visiblePrices(104_352.5, 104_647.5, 380).length).toBe(15);
  });

  // The bug this file exists for: dragging the chart vertically holds the range
  // fixed and slides only the phase, so spacing must not move at all.
  it('holds spacing fixed while a vertical pan slides the grid phase', () => {
    const priceHeight = 380;

    // G (gaps) lands in (14, 15.83] for each, which is exactly where the old
    // marker count could tip past 15 and drop the axis to the next rung.
    for (const [base, range] of [
      [104_500, 295],
      [63_400, 2_900],
      [3.27, 0.29],
      [0.0312, 0.0029],
    ]) {
      const spacing = getNativePriceGridSpacing(base, base + range, priceHeight);
      const counts = new Set<number>();

      for (let step = 0; step < 40; step += 1) {
        const offset = (spacing * step) / 40;
        expect(getNativePriceGridSpacing(base + offset, base + offset + range, priceHeight)).toBe(spacing);
        counts.add(visiblePrices(base + offset, base + offset + range, priceHeight).length);
      }

      expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
    }
  });

  it('never returns a near-empty axis across a sweep of price magnitudes', () => {
    const priceHeight = 380;
    // A grid straddling both edges shows one marker more than it has gaps, and
    // slot visibility carries a 1% tolerance on top.
    const maxLabels = Math.floor(priceHeight / 24 + 0.02) + 1;

    for (const mid of [0.0312, 0.87, 3.27, 47.2, 487.5, 3120, 63_400, 104_500]) {
      for (let fraction = 0.002; fraction <= 0.6; fraction *= 1.09) {
        const range = mid * fraction;
        const prices = visiblePrices(mid - range / 2, mid + range / 2, priceHeight);

        expect(prices.length).toBeLessThanOrEqual(maxLabels);
        expect(prices.length).toBeGreaterThanOrEqual(4);
      }
    }
  });

  // Two copies of one algorithm; the point of fixing both was that they agree.
  it('agrees with the web axis marker generator', () => {
    const priceHeight = 380;

    for (const [priceMin, priceMax] of [
      [104_352.5, 104_647.5],
      [469.3, 516.8],
      [62_700, 63_400],
      [0.0312, 0.0359],
      [3.1, 9.7],
    ]) {
      const web = generatePriceMarkers({ startTime: 0, endTime: 1, priceMax, priceMin }, priceHeight);

      expect(web.length).toBeGreaterThan(1);
      expect(getNativePriceGridSpacing(priceMin, priceMax, priceHeight)).toBeCloseTo(web[1] - web[0], 10);
    }
  });

  it('has a slot for every marker the spacing produces', () => {
    for (const [priceMin, priceMax] of [
      [104_352.5, 104_647.5],
      [469.3, 516.8],
      [0.0312, 0.0359],
    ]) {
      const priceHeight = 380;
      const spacing = getNativePriceGridSpacing(priceMin, priceMax, priceHeight);
      const firstMarker = Math.floor(priceMin / spacing) * spacing;
      const needed = Math.floor((priceMax + spacing * 0.01 - firstMarker) / spacing) + 1;

      expect(getNativePriceGridSlotCount(priceHeight)).toBeGreaterThanOrEqual(needed);
    }
  });
});
