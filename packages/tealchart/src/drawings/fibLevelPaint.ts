import type { CanvasContext } from '../rendering/CanvasContext';
import type { DrawingScreenFibLevels } from './coordinates';
import type { UserDrawing } from './types';

import { applyUserDrawingStrokeStyle } from './strokeStyle';
import { normalizeUserDrawingFontFamily, normalizeUserDrawingFontSize } from './types';

/** The canvas font the fib level labels use; native prepares its Skia font under this key. */
export function resolveUserDrawingFibLevelFont(drawing: UserDrawing): string {
  const fontSize = normalizeUserDrawingFontSize(drawing.style.fontSize ?? 12);
  const fontFamily = normalizeUserDrawingFontFamily(drawing.style.fontFamily ?? 'sans-serif');
  return `${fontSize}px ${fontFamily}`;
}

/** Fib retracement/extension paint, shared by the web canvas and the native Skia worklet. */
export function paintUserDrawingFibLevels(
  ctx: CanvasContext,
  drawing: UserDrawing,
  fib: DrawingScreenFibLevels,
  font: string,
  priceDecimals: number,
): void {
  'worklet';
  if (drawing.style.lineVisible !== false) {
    applyUserDrawingStrokeStyle(ctx, drawing);
    for (const level of fib.levels) {
      ctx.beginPath();
      ctx.moveTo(level.segment.start.x, level.segment.start.y);
      ctx.lineTo(level.segment.end.x, level.segment.end.y);
      ctx.stroke();
    }
  }

  if (drawing.style.labelsVisible === false) return;

  ctx.font = font;
  ctx.fillStyle = drawing.style.textColor ?? drawing.style.lineColor;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  for (const level of fib.levels) {
    ctx.fillText(`${level.label} ${level.price.toFixed(priceDecimals)}`, level.segment.start.x + 4, level.y - 2);
  }
}
