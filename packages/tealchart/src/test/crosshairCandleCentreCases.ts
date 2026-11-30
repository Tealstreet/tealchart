import type { Bar, Viewport } from '../types';

import { intervalToMs } from '../utils/intervalMs';

/**
 * The AGT-417 matrix: the crosshair must land on the candle body's centre for
 * every resolution, bar spacing, devicePixelRatio and fractional scroll. Weekly
 * bars open on Mondays and monthly bars on the 1st, so neither sits on an
 * epoch multiple of its nominal duration.
 */
export interface CrosshairCandleCentreCase {
  name: string;
  interval: string;
  bars: Bar[];
  viewport: Viewport;
  devicePixelRatio: number;
}

const BAR_COUNT = 400;
const FIRST_MONDAY_2010 = Date.UTC(2010, 0, 4);

function barOpenTimes(interval: string): number[] {
  if (interval === '1M') return Array.from({ length: BAR_COUNT }, (_, i) => Date.UTC(2000, i, 1));
  const step = intervalToMs(interval);
  return Array.from({ length: BAR_COUNT }, (_, i) => FIRST_MONDAY_2010 + i * step);
}

function makeBars(interval: string): Bar[] {
  return barOpenTimes(interval).map((time, i) => ({
    time,
    open: 1000 + (i % 7) * 3,
    high: 1012 + (i % 7) * 3,
    low: 990 + (i % 7) * 3,
    close: 1000 + ((i + 3) % 7) * 3,
    volume: 0,
  }));
}

export const CROSSHAIR_CENTRE_INTERVALS = ['1', '240', '1W', '1M'] as const;
export const CROSSHAIR_CENTRE_VISIBLE_BARS = [15, 61, 240] as const;
export const CROSSHAIR_CENTRE_SCROLL_FRACTIONS = [0, 0.37, 0.5] as const;
export const CROSSHAIR_CENTRE_DEVICE_PIXEL_RATIOS = [1, 1.25, 2.625] as const;

/** Three bars and a quarter of empty future, so the right offset is exercised. */
const RIGHT_OFFSET_BARS = 3.25;

export function crosshairCandleCentreCases(): CrosshairCandleCentreCase[] {
  const cases: CrosshairCandleCentreCase[] = [];
  for (const interval of CROSSHAIR_CENTRE_INTERVALS) {
    const bars = makeBars(interval);
    const step = intervalToMs(interval);
    for (const visible of CROSSHAIR_CENTRE_VISIBLE_BARS) {
      for (const fraction of CROSSHAIR_CENTRE_SCROLL_FRACTIONS) {
        const startTime = bars[BAR_COUNT - visible].time - fraction * step;
        const endTime = startTime + (visible + RIGHT_OFFSET_BARS) * step;
        for (const devicePixelRatio of CROSSHAIR_CENTRE_DEVICE_PIXEL_RATIOS) {
          cases.push({
            name: `${interval} ${visible} bars scroll ${fraction} dpr ${devicePixelRatio}`,
            interval,
            bars,
            viewport: { startTime, endTime, priceMin: 900, priceMax: 1100 },
            devicePixelRatio,
          });
        }
      }
    }
  }
  return cases;
}

/** A cursor a little either side of each centre, never past half-way to a neighbour. */
export function cursorOffsetsAround(centres: readonly number[], index: number): number[] {
  const left = index > 0 ? centres[index] - centres[index - 1] : Infinity;
  const right = index < centres.length - 1 ? centres[index + 1] - centres[index] : Infinity;
  const gap = Math.min(left, right);
  const reach = (Number.isFinite(gap) ? gap : 40) * 0.4;
  return [-reach, 0, reach];
}
