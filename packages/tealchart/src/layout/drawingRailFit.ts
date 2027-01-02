export interface DrawingRailFitInput {
  /** Height for the rows, in px. */
  available: number;
  rows: number;
  /** From one row to the next, with room to spare and at the tightest. */
  regularPitch: number;
  minPitch: number;
  /** What stands between the rows, such as dividers. It goes before any tool is hidden. */
  fixed?: number;
  /** Height of the arrow that says there is more. A rail that scrolls keeps it free at both ends. */
  arrowSize: number;
}

export interface DrawingRailFit {
  pitch: number;
  /** Always whole rows, so no tool is ever cut in half. */
  visibleRows: number;
  /** There is room for what stands between the rows. */
  hasFixed: boolean;
  scrolls: boolean;
  /** Smaller than asked for in a tiny rail, where one whole tool comes first. */
  arrowSize: number;
}

/** Moves the tools of a short rail closer together first, and lets them scroll only when that is not enough. */
export const fitDrawingRail = ({
  available,
  rows,
  regularPitch,
  minPitch,
  fixed = 0,
  arrowSize: regularArrowSize,
}: DrawingRailFitInput): DrawingRailFit => {
  const arrowSize = Math.max(0, Math.min(regularArrowSize, Math.floor((available - minPitch) / 2)));
  const pitch = Math.min(regularPitch, Math.floor((available - fixed) / rows));
  if (pitch >= minPitch) return { pitch, visibleRows: rows, hasFixed: true, scrolls: false, arrowSize };
  if (available >= rows * minPitch) {
    return { pitch: minPitch, visibleRows: rows, hasFixed: false, scrolls: false, arrowSize };
  }
  const visibleRows = Math.max(1, Math.floor((available - 2 * arrowSize) / minPitch));
  return { pitch: minPitch, visibleRows, hasFixed: false, scrolls: true, arrowSize };
};
