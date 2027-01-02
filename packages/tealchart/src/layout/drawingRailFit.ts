export interface DrawingRailFitInput {
  /** Height for the rows, in px. */
  available: number;
  rows: number;
  /** From one row to the next, with room to spare and at the tightest. */
  regularPitch: number;
  minPitch: number;
  /** What stands between the rows, such as dividers. It goes when the rail scrolls. */
  fixed?: number;
  /** Height of the arrow that says there is more. A rail that scrolls keeps it free at both ends. */
  arrowSize: number;
}

export interface DrawingRailFit {
  pitch: number;
  /** Always whole rows, so no tool is ever cut in half. */
  visibleRows: number;
  scrolls: boolean;
}

/** Moves the tools of a short rail closer together first, and lets them scroll only when that is not enough. */
export const fitDrawingRail = ({
  available,
  rows,
  regularPitch,
  minPitch,
  fixed = 0,
  arrowSize,
}: DrawingRailFitInput): DrawingRailFit => {
  const pitch = Math.min(regularPitch, Math.floor((available - fixed) / rows));
  if (pitch >= minPitch) return { pitch, visibleRows: rows, scrolls: false };
  const visibleRows = Math.max(1, Math.min(rows, Math.floor((available - 2 * arrowSize) / minPitch)));
  return { pitch: minPitch, visibleRows, scrolls: true };
};
