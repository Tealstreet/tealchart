import type { ResolutionInput } from '../utils/normalizeResolution';

import { intervalToMs, resolutionMonths } from '../utils/intervalMs';

export function snapValueToStep(value: number, step?: number): number {
  'worklet';
  if (!Number.isFinite(value) || !step || !Number.isFinite(step) || step <= 0) return value;
  return Math.round(value / step) * step;
}

export function snapPriceToTick(price: number, tickSize?: number): number {
  'worklet';
  return snapValueToStep(price, tickSize);
}

/**
 * The open times a chart's bars sit on, anchored on a loaded bar. Weekly bars
 * open on Mondays and monthly ones on the 1st, so an epoch multiple of the
 * nominal duration is not a bar's open time (AGT-417).
 */
export interface BarSlotGrid {
  intervalMs: number;
  /** Calendar months per bar, or 0 for a fixed-duration resolution. */
  months: number;
  /** A slot's open time, reduced to its phase so new bars and backfill leave the grid equal. */
  anchorTime: number;
}

export function createBarSlotGrid(resolution: ResolutionInput, barTime?: number): BarSlotGrid {
  const intervalMs = intervalToMs(resolution);
  const months = resolutionMonths(resolution);
  if (barTime === undefined || !Number.isFinite(barTime)) return { intervalMs, months, anchorTime: 0 };
  if (months > 0) {
    const open = new Date(barTime);
    const anchorTime = Date.UTC(
      1970,
      open.getUTCMonth() % months,
      open.getUTCDate(),
      open.getUTCHours(),
      open.getUTCMinutes(),
      open.getUTCSeconds(),
      open.getUTCMilliseconds(),
    );
    return { intervalMs, months, anchorTime };
  }
  return { intervalMs, months, anchorTime: ((barTime % intervalMs) + intervalMs) % intervalMs };
}

function monthSlotTime(anchor: Date, offsetMonths: number): number {
  'worklet';
  return Date.UTC(
    anchor.getUTCFullYear(),
    anchor.getUTCMonth() + offsetMonths,
    anchor.getUTCDate(),
    anchor.getUTCHours(),
    anchor.getUTCMinutes(),
    anchor.getUTCSeconds(),
    anchor.getUTCMilliseconds(),
  );
}

/**
 * The open time of the bar slot nearest `time`. Candles are centred on their
 * open time, so this is the time the crosshair snaps to on web and native.
 */
export function snapTimeToBarSlot(time: number, grid: BarSlotGrid): number {
  'worklet';
  if (!Number.isFinite(time)) return time;
  if (grid.months <= 0) return grid.anchorTime + snapValueToStep(time - grid.anchorTime, grid.intervalMs);

  const anchor = new Date(grid.anchorTime);
  const at = new Date(time);
  const monthsFromAnchor =
    (at.getUTCFullYear() - anchor.getUTCFullYear()) * 12 + at.getUTCMonth() - anchor.getUTCMonth();
  let offset = Math.floor(monthsFromAnchor / grid.months) * grid.months;
  if (monthSlotTime(anchor, offset) > time) offset -= grid.months;
  const before = monthSlotTime(anchor, offset);
  const after = monthSlotTime(anchor, offset + grid.months);
  return time - before <= after - time ? before : after;
}
