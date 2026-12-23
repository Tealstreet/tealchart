import type { CanvasContext } from '../rendering/CanvasContext';
import type { ExecutionLineRenderData } from '../types';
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
  y: number;
}

/** A caret sits ON the price, centred on `y`: the glyph TradingView's `icon` shapes draw. */
export function drawCaret(
  ctx: CanvasContext,
  { x, y, size, direction, color }: { x: number; y: number; size: number; direction: 'buy' | 'sell'; color: string },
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
  ctx.fill();
  ctx.restore();
}

/** The fitted arrow, or the dot that replaces it. */
export function drawFillMarker(ctx: CanvasContext, { line, fit, x, y }: PlacedFillMarker): void {
  if (!fit.isDot) {
    drawCaret(ctx, { x, y, size: fit.size, direction: line.direction, color: line.arrowColor });
    return;
  }
  ctx.save();
  ctx.fillStyle = line.arrowColor;
  ctx.beginPath();
  ctx.arc(x, y, DOT_RADIUS, 0, Math.PI * 2);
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

/** The nearest arrow under the pointer on each side; a buy and a sell can share a spot. */
export function hitFillMarkers(placed: readonly PlacedFillMarker[], x: number, y: number): PlacedFillMarker[] {
  const nearest = new Map<string, { marker: PlacedFillMarker; distance: number }>();
  for (const marker of placed) {
    const distance = Math.hypot(marker.x - x, marker.y - y);
    if (!(distance <= Math.max(MIN_HIT_RADIUS, marker.fit.size * CARET_REACH))) continue;
    const current = nearest.get(marker.line.direction);
    if (!current || distance < current.distance) nearest.set(marker.line.direction, { marker, distance });
  }
  return [...nearest.values()].map(({ marker }) => marker);
}
