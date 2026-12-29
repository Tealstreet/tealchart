import type { CanvasContext } from '../rendering/CanvasContext';
import type { ExecutionLineRenderData } from '../types';
import type { FillPriceDash } from './fillMarkerPlacement';
import type { FillMarkerFit } from './fillMarkerSizing';

import { CARET_HEIGHT_RATIO, getFillCountLayout } from './fillMarkerSizing';

/** A tiny arrow still needs a target the cursor can land on. */
const MIN_HIT_RADIUS = 7;
const DOT_RADIUS = 2;
/** From a caret's centre to its base corners, per px of size. */
const CARET_REACH = Math.hypot(1, CARET_HEIGHT_RATIO) / 2;

export interface PlacedFillMarker {
  line: ExecutionLineRenderData;
  fit: FillMarkerFit;
  x: number;
  /** The arrow's middle, or the dot's. */
  y: number;
  /** Marks the price of an arrow drawn outside its candle. */
  dash?: FillPriceDash;
}

/** Strokes the current path before it is filled. The fill covers the inner half, so `width` shows at half. */
function strokeOutline(ctx: CanvasContext, color: string, width: number): void {
  ctx.lineJoin = 'round';
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.stroke();
}

/** A caret centred on `y`: the glyph TradingView's `icon` shapes draw. */
export function drawCaret(
  ctx: CanvasContext,
  {
    x,
    y,
    size,
    direction,
    color,
    outlineColor,
  }: { x: number; y: number; size: number; direction: 'buy' | 'sell'; color: string; outlineColor?: string },
): void {
  const halfWidth = size * 0.5;
  const halfHeight = (size * CARET_HEIGHT_RATIO) / 2;
  const up = direction === 'buy' ? 1 : -1;
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y - up * halfHeight);
  ctx.lineTo(x + halfWidth, y + up * halfHeight);
  ctx.lineTo(x - halfWidth, y + up * halfHeight);
  ctx.closePath();
  if (outlineColor) strokeOutline(ctx, outlineColor, Math.min(3, size / 6));
  ctx.fill();
  ctx.restore();
}

/** Neutral, because in most themes a coloured dash would vanish on a candle of the same colour. */
function drawDash(ctx: CanvasContext, { left, right, y }: FillPriceDash, color: string, outlineColor?: string): void {
  // On whole pixels, or a 1px line blurs over two.
  const top = Math.round(y);
  ctx.save();
  if (outlineColor) {
    ctx.fillStyle = outlineColor;
    ctx.fillRect(left, top - 1, right - left, 3);
  }
  ctx.fillStyle = color;
  ctx.fillRect(left, top, right - left, 1);
  ctx.restore();
}

/**
 * The fitted arrow with its price dash, or the dot that replaces both. `outlineColor` is
 * the chart's background, so an arrow on a candle of its own colour keeps an edge.
 */
export function drawFillMarker(
  ctx: CanvasContext,
  { line, fit, x, y, dash }: PlacedFillMarker,
  outlineColor?: string,
): void {
  if (!fit.isDot) {
    const dashColor = line.fill?.outsideCandle?.dashColor;
    if (dash && dashColor) drawDash(ctx, dash, dashColor, outlineColor);
    drawCaret(ctx, { x, y, size: fit.size, direction: line.direction, color: line.arrowColor, outlineColor });
    return;
  }
  ctx.save();
  ctx.fillStyle = line.arrowColor;
  ctx.beginPath();
  ctx.arc(x, y, DOT_RADIUS, 0, Math.PI * 2);
  if (outlineColor) strokeOutline(ctx, outlineColor, 1);
  ctx.fill();
  ctx.restore();
}

/** The order count at the arrow's upper right. One order draws nothing. */
export function drawFillCount(
  ctx: CanvasContext,
  { line, fit, x, y }: PlacedFillMarker,
  backgroundColor: string,
): void {
  const orderCount = line.fill?.orderCount ?? 0;
  if (orderCount < 2 || fit.isDot || fit.isCountHidden) return;
  const { fontSize, dx, dy } = getFillCountLayout(fit.size);
  const text = String(orderCount);
  ctx.save();
  ctx.font = `600 ${fontSize}px sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  // An outline in the chart's background keeps the digit legible over a candle.
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3;
  ctx.strokeStyle = backgroundColor;
  ctx.strokeText?.(text, x + dx, y + dy);
  ctx.fillStyle = line.arrowColor;
  ctx.fillText(text, x + dx, y + dy);
  ctx.restore();
}

/** To the arrow or to its price dash, whichever is closer; infinite when the pointer is on neither. */
function hitDistance({ fit, x: centerX, y: centerY, dash }: PlacedFillMarker, x: number, y: number): number {
  const toArrow = Math.hypot(centerX - x, centerY - y);
  const toDash = dash && !fit.isDot ? Math.hypot(Math.max(dash.left - x, 0, x - dash.right), dash.y - y) : Infinity;
  return Math.min(
    toArrow <= Math.max(MIN_HIT_RADIUS, fit.size * CARET_REACH) ? toArrow : Infinity,
    toDash <= MIN_HIT_RADIUS ? toDash : Infinity,
  );
}

/** The nearest arrow under the pointer on each side; a buy and a sell can share a spot. */
export function hitFillMarkers(placed: readonly PlacedFillMarker[], x: number, y: number): PlacedFillMarker[] {
  const nearest = new Map<string, { marker: PlacedFillMarker; distance: number }>();
  for (const marker of placed) {
    const distance = hitDistance(marker, x, y);
    if (!Number.isFinite(distance)) continue;
    const current = nearest.get(marker.line.direction);
    if (!current || distance < current.distance) nearest.set(marker.line.direction, { marker, distance });
  }
  return [...nearest.values()].map(({ marker }) => marker);
}
