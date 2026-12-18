import type { CanvasContext } from '../rendering/CanvasContext';
import type { UserDrawing, UserDrawingLineStyle } from './types';

export function dashForUserDrawingLineStyle(style: UserDrawingLineStyle): number[] {
  'worklet';
  switch (style) {
    case 'dashed':
      return [6, 4];
    case 'dotted':
      return [2, 4];
    case 'solid':
      return [];
  }
}

export function applyUserDrawingStrokeStyle(ctx: CanvasContext, drawing: UserDrawing): void {
  'worklet';
  ctx.strokeStyle = drawing.style.lineColor;
  ctx.lineWidth = Math.max(1, drawing.style.lineWidth);
  ctx.setLineDash(dashForUserDrawingLineStyle(drawing.style.lineStyle));
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
}
