/**
 * The part of the market a chart shows, read, set and followed from outside
 * (`TealchartApi.getView`, `setView`, `viewChanged`). Shared by web and native.
 *
 * No DOM, React, or Skia dependencies — keep this module pure.
 */

import type { Viewport } from '../types';

import { DEFAULT_MAX_VISIBLE_BARS } from './timeRangeConstraints';

/** The visible time range (ms) and the main pane's price range. */
export type ChartView = Viewport;

/** `user`: a pan, zoom, scale or reset on this chart. `program`: everything else, `setView` included. */
export type ChartViewOrigin = 'user' | 'program';

export interface ChartViewChange {
  origin: ChartViewOrigin;
  view: ChartView;
}

/**
 * A view to go to. With a price range the chart shows exactly that range and holds it;
 * without one the price axis goes back to the chart's own auto-scale setting.
 */
export interface ChartViewTarget {
  startTime: number;
  endTime: number;
  priceMin?: number;
  priceMax?: number;
}

/** What the chart's owner (web widget or native component) does for the public view API. */
export interface ChartViewController {
  getView: () => ChartView | null;
  /** Whether anyone listens, so a chart nobody follows does no work during a drag. */
  onListenersChange?: (active: boolean) => void;
  setView: (target: ChartViewTarget) => boolean;
}

export function isSameChartView(left: ChartView | null, right: ChartView | null): boolean {
  if (!left || !right) return left === right;
  return (
    left.startTime === right.startTime &&
    left.endTime === right.endTime &&
    left.priceMin === right.priceMin &&
    left.priceMax === right.priceMax
  );
}

export function hasChartViewPrice(target: ChartViewTarget): target is ChartView {
  return target.priceMin !== undefined && target.priceMax !== undefined;
}

/**
 * The target the chart can show, or null when it is not a range at all. The time range is cut
 * to the chart's own zoom limit around its middle: a day chart's window on a 1m chart would
 * otherwise page in hundreds of thousands of bars.
 */
export function normalizeChartViewTarget(target: ChartViewTarget, intervalMs: number): ChartViewTarget | null {
  const { startTime, endTime, priceMin, priceMax } = target;
  if (!Number.isFinite(startTime) || !Number.isFinite(endTime) || endTime <= startTime) return null;
  if ((priceMin === undefined) !== (priceMax === undefined)) return null;
  if (priceMin !== undefined && priceMax !== undefined) {
    if (!Number.isFinite(priceMin) || !Number.isFinite(priceMax) || priceMax <= priceMin) return null;
  }

  const maxRange = DEFAULT_MAX_VISIBLE_BARS * intervalMs;
  const excess = maxRange > 0 ? Math.max(0, endTime - startTime - maxRange) : 0;
  const time = { startTime: startTime + excess / 2, endTime: endTime - excess / 2 };
  return priceMin === undefined ? time : { ...time, priceMin, priceMax };
}

/** Reports each view once, whichever of the chart's paths it arrives by. */
export class ChartViewPublisher {
  private _last: ChartView | null = null;

  constructor(private readonly _emit: (change: ChartViewChange) => void) {}

  get last(): ChartView | null {
    return this._last;
  }

  publish(view: ChartView, origin: ChartViewOrigin): void {
    if (isSameChartView(this._last, view)) return;
    this._last = { ...view };
    this._emit({ origin, view: { ...view } });
  }
}
