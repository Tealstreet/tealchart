/** This chart's own cursor, reported for others to see. Shared by web and native. */

import { createLatestThrottle } from '../utils/latestThrottle';

export type ChartCursor = { state: 'moved'; time: number; price: number } | { state: 'left' };

/** 20 per second, as `crossHairMoved`. */
const OWN_CURSOR_EMIT_MS = 50;

/** Reports where the cursor is, the place it stops in always included, and once when it leaves. */
export class OwnCursorReporter {
  private _last: { time: number; price: number } | null = null;
  private readonly _throttle = createLatestThrottle(
    (time: number, price: number) => this._emit({ state: 'moved', time, price }),
    OWN_CURSOR_EMIT_MS,
  );

  constructor(private readonly _emit: (cursor: ChartCursor) => void) {}

  report(place: { time: number; price: number } | null): void {
    if (place && !(Number.isFinite(place.time) && Number.isFinite(place.price))) return;
    if (place?.time === this._last?.time && place?.price === this._last?.price) return;
    this._last = place && { time: place.time, price: place.price };
    if (place) {
      this._throttle.push(place.time, place.price);
      return;
    }
    this._throttle.cancel();
    this._emit({ state: 'left' });
  }

  /** Nobody listens any more, or the chart is gone: forget, without a word. */
  reset(): void {
    this._throttle.cancel();
    this._last = null;
  }
}
