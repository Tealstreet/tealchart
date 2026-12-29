/** A caret is about this much shorter than it is wide. */
export const CARET_HEIGHT_RATIO = 0.62;
/** Below this a dot replaces the caret. */
export const MIN_FILL_ARROW_SIZE = 8;
/** Coarse steps, so a small zoom does not restyle every arrow. */
const SIZE_STEP = 2;
/** Smallest count text that stays readable, in px. */
export const MIN_COUNT_FONT = 10;

export interface FillMarkerPlacement {
  side: string;
  orderCount: number;
  /** The user's arrow size. */
  maxSize: number;
  x: number;
  /** The arrow's tip. */
  y: number;
}

export interface FillMarkerFit {
  /** At most `maxSize`. */
  size: number;
  /** Too crowded for an arrow. */
  isDot: boolean;
  /** The count would print over a newer one, so only the tooltip shows it. */
  isCountHidden: boolean;
}

/** The middle of an arrow whose tip is at `tipY`. A buy hangs below its tip, a sell stands on it. */
export const getFillArrowCenterY = (tipY: number, side: string, size: number): number =>
  tipY + ((side === 'buy' ? 1 : -1) * size * CARET_HEIGHT_RATIO) / 2;

/** Where the order count sits relative to its arrow's middle. */
export const getFillCountLayout = (size: number) => ({
  fontSize: Math.max(MIN_COUNT_FONT, Math.round(size * 0.5)),
  dx: size * 0.4,
  dy: -size * 0.3,
});

/** Positions are unrounded floats: without this a 12px gap reads 11.9999 on some frames and sizes flicker. */
const roundPx = (value: number): number => Math.round(value * 1e3) / 1e3;

const toFit = (available: number, maxSize: number): Pick<FillMarkerFit, 'size' | 'isDot'> => {
  if (available >= maxSize) return { size: maxSize, isDot: false };
  if (available < MIN_FILL_ARROW_SIZE) return { size: Math.min(MIN_FILL_ARROW_SIZE, maxSize), isDot: true };
  return { size: Math.floor(available / SIZE_STEP) * SIZE_STEP, isDot: false };
};

/**
 * The user's arrow size, reduced only where two arrows on the same side would
 * overlap, to the largest size at which that pair no longer does. An arrow with
 * no close neighbour keeps its full size at every zoom.
 *
 * Pass off-screen arrows too: they are neighbours, and sizes hold still while scrolling.
 */
export function fitFillMarkers(placed: readonly FillMarkerPlacement[]): FillMarkerFit[] {
  const available = placed.map(({ maxSize }) => maxSize);
  const isCrowded = (index: number) => available[index] < Math.min(MIN_FILL_ARROW_SIZE, placed[index].maxSize);
  const largest = placed.reduce((max, { maxSize }) => Math.max(max, maxSize), 0);
  const order = placed.map((_, index) => index).sort((a, b) => placed[a].x - placed[b].x);
  for (let i = 0; i < order.length; i++) {
    const a = placed[order[i]];
    for (let j = i + 1; j < order.length; j++) {
      const b = placed[order[j]];
      const dx = roundPx(b.x - a.x);
      if (dx >= (a.maxSize + largest) / 2) break;
      if (a.side !== b.side) continue;
      // Both are dots already, and a dot has one size.
      if (isCrowded(order[i]) && isCrowded(order[j])) continue;
      // Two boxes of width s and height 0.62s clear each other once either gap is wide enough.
      const room = Math.max(dx, roundPx(Math.abs(b.y - a.y) / CARET_HEIGHT_RATIO));
      if (room >= (a.maxSize + b.maxSize) / 2) continue;
      available[order[i]] = Math.min(available[order[i]], room);
      available[order[j]] = Math.min(available[order[j]], room);
    }
  }

  const fits = available.map((room, index) => ({ ...toFit(room, placed[index].maxSize), isCountHidden: false }));
  const shown: { x: number; left: number; right: number; y: number; height: number }[] = [];
  for (const index of order.reverse()) {
    const { orderCount, side, x, y } = placed[index];
    if (orderCount < 2 || fits[index].isDot) continue;
    const { fontSize: height, dx, dy } = getFillCountLayout(fits[index].size);
    const left = x + dx;
    const centerY = getFillArrowCenterY(y, side, fits[index].size);
    // A bold digit is about 0.6em wide.
    const count = { x, left, right: left + String(orderCount).length * height * 0.6, y: centerY + dy, height };
    let overlaps = false;
    // Counts are added right to left, so the search ends at the first arrow that starts beyond this count.
    for (let i = shown.length - 1; i >= 0 && !overlaps && shown[i].x < count.right; i--) {
      const other = shown[i];
      overlaps =
        roundPx(count.right - other.left) > 0 &&
        roundPx(other.right - count.left) > 0 &&
        roundPx(Math.abs(other.y - count.y)) < (other.height + count.height) / 2;
    }
    if (overlaps) fits[index].isCountHidden = true;
    else shown.push(count);
  }
  return fits;
}
