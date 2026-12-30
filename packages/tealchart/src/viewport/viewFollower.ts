/**
 * Follow mode: moves a chart smoothly along a stream of views until its user takes over.
 * Shared by web and native, which only place the frames.
 *
 * No DOM, React, or Skia dependencies — keep this module pure.
 */

import type { ChartView, ChartViewFollowEnd, ChartViewOrigin, ChartViewTarget } from './chartView';

import { hasChartViewPrice, isSameChartView, isValidChartViewTarget } from './chartView';

/** The share of the plot that chart chrome is painted over: the price axis, and the web top bar. */
export interface ChartViewInsets {
  right: number;
  top: number;
}

export const NO_CHART_VIEW_INSETS: ChartViewInsets = { right: 0, top: 0 };
const MAX_INSET = 0.9;

export function createChartViewInsets(right: number, top: number): ChartViewInsets {
  const share = (value: number) => (Number.isFinite(value) ? Math.min(MAX_INSET, Math.max(0, value)) : 0);
  return { right: share(right), top: share(top) };
}

/** The part of a view that no chrome covers: what a person looking at the chart sees. */
export function visiblePartOfView(view: ChartView, insets: ChartViewInsets): ChartView {
  return {
    startTime: view.startTime,
    endTime: view.endTime - (view.endTime - view.startTime) * insets.right,
    priceMin: view.priceMin,
    priceMax: view.priceMax - (view.priceMax - view.priceMin) * insets.top,
  };
}

/** The view whose uncovered part is `visible`. */
export function viewShowing(visible: ChartViewTarget, insets: ChartViewInsets): ChartViewTarget {
  const time = {
    startTime: visible.startTime,
    endTime: visible.startTime + (visible.endTime - visible.startTime) / (1 - insets.right),
  };
  if (!hasChartViewPrice(visible)) return time;
  return {
    ...time,
    priceMin: visible.priceMin,
    priceMax: visible.priceMin + (visible.priceMax - visible.priceMin) / (1 - insets.top),
  };
}

/** Most of the way to a new view between two updates at 15 per second. */
const SMOOTHING_MS = 60;
/** Closer than this share of the range, under a tenth of a pixel, is there. */
const ARRIVED_SHARE = 1 / 20_000;

/** One frame towards the target. The target itself, exactly, once it is reached or shares nothing with the view. */
export function stepTowardsView(current: ChartView, target: ChartViewTarget, elapsedMs: number): ChartViewTarget {
  if (target.startTime >= current.endTime || target.endTime <= current.startTime) return target;
  const share = 1 - Math.exp(-Math.max(0, elapsedMs) / SMOOTHING_MS);
  const step = (from: number, to: number) => from + (to - from) * share;
  const near = (from: number, to: number, range: number) => Math.abs(to - from) <= range * ARRIVED_SHARE;

  const timeRange = target.endTime - target.startTime;
  const time = { startTime: step(current.startTime, target.startTime), endTime: step(current.endTime, target.endTime) };
  const timeArrived =
    near(time.startTime, target.startTime, timeRange) && near(time.endTime, target.endTime, timeRange);
  if (!hasChartViewPrice(target)) return timeArrived ? target : time;

  const priceRange = target.priceMax - target.priceMin;
  const price = { priceMin: step(current.priceMin, target.priceMin), priceMax: step(current.priceMax, target.priceMax) };
  const priceArrived =
    near(price.priceMin, target.priceMin, priceRange) && near(price.priceMax, target.priceMax, priceRange);
  return timeArrived && priceArrived ? target : { ...time, ...price };
}

export interface ViewFollowerHost {
  getInsets: () => ChartViewInsets;
  getView: () => ChartView | null;
  /** `settled` marks the last frame of a move. False while the user's hand is on the chart. */
  placeView: (view: ChartViewTarget, settled: boolean) => boolean;
  /** Hands the price axis back to the auto-scale setting it had. */
  releasePrice: () => void;
  onEnd: (reason: ChartViewFollowEnd) => void;
}

export class ViewFollower {
  private _following = false;
  private _placing = false;
  private _target: ChartViewTarget | null = null;
  private _frame: number | null = null;
  private _lastFrameAt: number | null = null;
  /** Where the last frame put the chart, which a still loading market cannot show yet. */
  private _placed: ChartView | null = null;

  constructor(private readonly _host: ViewFollowerHost) {}

  get isFollowing(): boolean {
    return this._following;
  }

  /** `target` is a view the chart accepts. False when the window around it would not be. */
  follow(target: ChartViewTarget): boolean {
    if (!isValidChartViewTarget(viewShowing(target, this._host.getInsets()))) return false;
    this._following = true;
    this._target = target;
    this._requestFrame();
    return true;
  }

  /** `keepsPrice` when what ends it places the price axis itself. */
  stop(reason: ChartViewFollowEnd = 'program', { keepsPrice = false }: { keepsPrice?: boolean } = {}): void {
    if (!this._following) return;
    this._following = false;
    this._forgetTarget();
    if (!keepsPrice) this._host.releasePrice();
    this._host.onEnd(reason);
  }

  private _forgetTarget(): void {
    this._target = null;
    this._placed = null;
    this._lastFrameAt = null;
    if (this._frame !== null) cancelAnimationFrame(this._frame);
    this._frame = null;
  }

  /** The chart moved. The user's own move ends following; any other is put right. */
  handleViewChange(origin: ChartViewOrigin): void {
    if (!this._following || this._placing) return;
    if (origin === 'user') {
      this.stop('user');
      return;
    }
    this._placed = null;
    this._requestFrame();
  }

  /** The price axis, top bar or chart changed size, so the same view needs another window. */
  handleInsetsChange(): void {
    if (this._following) this._requestFrame();
  }

  /** Without a report: whoever would hear it is going too. */
  dispose(): void {
    this._following = false;
    this._forgetTarget();
  }

  private _requestFrame(): void {
    if (this._frame !== null || !this._target) return;
    this._frame = requestAnimationFrame(() => {
      this._frame = null;
      this._step();
    });
  }

  private _step(): void {
    if (!this._target) return;
    const target = viewShowing(this._target, this._host.getInsets());
    // The covered part may have grown since the view was accepted.
    if (!isValidChartViewTarget(target)) {
      this._forgetTarget();
      return;
    }
    const current = this._placed ?? this._host.getView();
    const now = Date.now();
    // The first frame of a move has no frame before it to measure from.
    const elapsed = this._lastFrameAt === null ? 1000 / 60 : now - this._lastFrameAt;
    const next = current ? stepTowardsView(current, target, elapsed) : target;
    const settled = next === target;

    this._placing = true;
    const placed = this._host.placeView(next, settled);
    this._placing = false;
    // A listener of that frame may have stopped following.
    if (!this._target) return;

    if (!placed) {
      // A press that has not moved the chart yet. Go on once it lifts, unless it becomes a drag.
      this._placed = null;
      this._lastFrameAt = null;
      this._requestFrame();
      return;
    }
    const view = this._host.getView();
    this._placed = hasChartViewPrice(next) ? next : view && { ...view, ...next };
    this._lastFrameAt = settled ? null : now;
    if (!settled || !isSameTarget(target, viewShowing(this._target, this._host.getInsets()))) this._requestFrame();
  }
}

function isSameTarget(left: ChartViewTarget, right: ChartViewTarget): boolean {
  return hasChartViewPrice(left) && hasChartViewPrice(right)
    ? isSameChartView(left, right)
    : left.startTime === right.startTime && left.endTime === right.endTime;
}
