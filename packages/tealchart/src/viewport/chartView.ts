/**
 * The part of the market a chart shows, read, set and followed from outside
 * (`TealchartApi.getView`, `setView`, `viewChanged`). Shared by web and native.
 *
 * No DOM, React, or Skia dependencies — keep this module pure.
 */

import type { Viewport } from '../types';
import type { ChartViewInsets } from './viewFollower';

import { DEFAULT_MAX_VISIBLE_BARS } from './timeRangeConstraints';

/** The visible time range (ms) and the main pane's price range. */
export type ChartView = Viewport;

/** `user`: a pan, zoom, scale or reset on this chart. `program`: everything else, `setView` included. */
export type ChartViewOrigin = 'user' | 'program';

export interface ChartViewMove {
  origin: ChartViewOrigin;
  view: ChartView;
}

/** The market a view was seen on, as `symbol()` and `resolution()` name it. */
export interface ChartViewMarket {
  interval: string;
  symbol: string;
}

/** Why following ended: the user's own hand, the host, or another symbol, venue or timeframe. */
export type ChartViewFollowEnd = ChartViewOrigin | 'market';

export interface ChartViewChange extends ChartViewMove {
  /** Pass it to `followView` with the view, so one still on its way after a switch is dropped. */
  market: ChartViewMarket;
  /** The part of `view` that the price axis and top bar leave uncovered: what to send to a follower. */
  visible: ChartView;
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
  getInsets: () => ChartViewInsets;
  /** A gesture, or a held trading line. */
  isUserMoving: () => boolean;
  /** One frame of follow mode: `setView` past the zoom limit, which the follower applied already. */
  placeView: (target: ChartViewTarget, settled: boolean) => boolean;
  /** Ends a held price range: back to the auto-scale setting underneath. */
  releasePrice: () => void;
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

/** The JS Date range. Past it no time on the axis has a date, and sums start to lose whole bars. */
const MAX_CHART_TIME_MS = 8.64e15;
const MAX_CHART_PRICE = 1e15;
const MIN_TIME_RANGE_MS = 1;
/** As a share of the price itself: below it, neighbouring pixels round to the same number. */
const MIN_PRICE_RANGE_SHARE = 1e-12;

/** A place on the chart that has a date and a price worth drawing. Takes anything: a peer sends what it likes. */
export function isValidChartPoint(time: unknown, price: unknown): boolean {
  if (typeof time !== 'number' || typeof price !== 'number') return false;
  // NaN and Infinity fail these too.
  return Math.abs(time) <= MAX_CHART_TIME_MS && Math.abs(price) <= MAX_CHART_PRICE;
}

/** A view may come from anyone. True when every number in it can be drawn. */
export function isValidChartViewTarget({ startTime, endTime, priceMin, priceMax }: ChartViewTarget): boolean {
  if (!isValidChartPoint(startTime, 0) || !isValidChartPoint(endTime, 0)) return false;
  if (!(endTime - startTime >= MIN_TIME_RANGE_MS)) return false;
  if (priceMin === undefined && priceMax === undefined) return true;
  if (priceMin === undefined || priceMax === undefined) return false;
  if (!isValidChartPoint(startTime, priceMin) || !isValidChartPoint(startTime, priceMax)) return false;
  const smallest = Math.max(Math.abs(priceMin), Math.abs(priceMax)) * MIN_PRICE_RANGE_SHARE;
  return priceMax > priceMin && priceMax - priceMin >= smallest;
}

/**
 * The target the chart can show, or null when there is none. The time range is cut to the chart's own
 * zoom limit around its middle: a day chart's window on a 1m chart would otherwise page in hundreds of
 * thousands of bars.
 */
export function normalizeChartViewTarget(target: ChartViewTarget, intervalMs: number): ChartViewTarget | null {
  if (!target || !isValidChartViewTarget(target)) return null;
  const { startTime, endTime, priceMin, priceMax } = target;
  const maxRange = DEFAULT_MAX_VISIBLE_BARS * intervalMs;
  const excess = maxRange > 0 ? Math.max(0, endTime - startTime - maxRange) : 0;
  const time = { startTime: startTime + excess / 2, endTime: endTime - excess / 2 };
  const next = priceMin === undefined ? time : { ...time, priceMin, priceMax };
  return isValidChartViewTarget(next) ? next : null;
}

/** Reports each view once, whichever of the chart's paths it arrives by. */
export class ChartViewPublisher {
  private _last: ChartView | null = null;

  constructor(private readonly _emit: (move: ChartViewMove) => void) {}

  get last(): ChartView | null {
    return this._last;
  }

  /** Where the view is as someone starts to listen, so that only what changes from there is reported. */
  startFrom(view: ChartView | null): void {
    this._last = view && { ...view };
  }

  publish(view: ChartView, origin: ChartViewOrigin): void {
    if (isSameChartView(this._last, view)) return;
    this._last = { ...view };
    this._emit({ origin, view: { ...view } });
  }
}
