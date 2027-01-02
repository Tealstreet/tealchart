/** A rect of a painted label, in chart pixels. */
export interface HitPiece {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Snap in chart space before cancelling fractional node/group translations (TEAL-227). */
export function snapHitPiece(piece: HitPiece): HitPiece {
  return { x0: Math.round(piece.x0), y0: Math.round(piece.y0), x1: Math.round(piece.x1), y1: Math.round(piece.y1) };
}

/** The part of `piece` inside `box`, if any. */
export function intersectHitPiece(piece: HitPiece, box: HitPiece): HitPiece[] {
  const x0 = Math.max(piece.x0, box.x0);
  const y0 = Math.max(piece.y0, box.y0);
  const x1 = Math.min(piece.x1, box.x1);
  const y1 = Math.min(piece.y1, box.y1);
  return x1 > x0 && y1 > y0 ? [{ x0, y0, x1, y1 }] : [];
}

/** `piece` minus `cut`, as up to four rects (above, below, left of, right of the cut). */
export function subtractHitPiece(piece: HitPiece, cut: HitPiece): HitPiece[] {
  if (cut.x1 <= piece.x0 || cut.x0 >= piece.x1 || cut.y1 <= piece.y0 || cut.y0 >= piece.y1) return [piece];
  const kept: HitPiece[] = [];
  const midY0 = Math.max(piece.y0, cut.y0);
  const midY1 = Math.min(piece.y1, cut.y1);
  if (cut.y0 > piece.y0) kept.push({ ...piece, y1: cut.y0 });
  if (cut.y1 < piece.y1) kept.push({ ...piece, y0: cut.y1 });
  if (cut.x0 > piece.x0) kept.push({ x0: piece.x0, y0: midY0, x1: cut.x0, y1: midY1 });
  if (cut.x1 < piece.x1) kept.push({ x0: cut.x1, y0: midY0, x1: piece.x1, y1: midY1 });
  return kept;
}
