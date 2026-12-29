// The plot input layer engine (TEAL-667): see PLOT_INPUT_LAYERS.md. One ordered layer stack decides
// every tap and click on the plot, for web and native alike, and matches the paint: the topmost layer
// under the point claims the tap and nothing below hears it. Each platform supplies only its hit
// geometry and dispatches the one target returned. A trade line's body is no layer for taps.

export type PlotTapLayer = 'drawingTool' | 'label' | 'drawing' | 'candle';
export type PlotTapTarget = PlotTapLayer | 'canvas';

export interface PlotTapHits {
  /** A drawing tool other than select is armed: it takes every plot tap. */
  drawingTool: boolean;
  /** A trade label, its controls, or a trade axis tag. */
  label: boolean;
  /** Select tool: a drawing is under the point, or one is selected (a tap elsewhere dismisses it). */
  drawing: boolean;
  /** A candle's column (`isPointOnCandle`): body width, or for a mouse its whole slot. */
  candle: boolean;
}

export interface PlotTap {
  target: PlotTapTarget;
  /** The layer order after the tap. A lone label or candle raises its layer; an overlap keeps it. */
  tradeLinesInFront: boolean;
  /** The label acts on this tap. A tap that raises the labels only raises them. */
  labelActs: boolean;
}

/** The claiming layers, top first. Raised candles sit above the labels and drawings, as they paint. */
export function plotTapLayerOrder(tradeLinesInFront: boolean): readonly PlotTapLayer[] {
  'worklet';
  return tradeLinesInFront
    ? ['drawingTool', 'label', 'drawing', 'candle']
    : ['drawingTool', 'candle', 'label', 'drawing'];
}

export function resolvePlotTap(hits: PlotTapHits, tradeLinesInFront: boolean): PlotTap {
  'worklet';
  const order = plotTapLayerOrder(tradeLinesInFront);
  let target: PlotTapTarget = 'canvas';
  for (let index = 0; index < order.length; index += 1) {
    if (hits[order[index]]) {
      target = order[index];
      break;
    }
  }
  // Only a lone label or a lone candle changes the order; an overlap of the two keeps it (#1644).
  const raises = (target === 'label' && !hits.candle) || (target === 'candle' && !hits.label);
  return {
    target,
    tradeLinesInFront: raises ? target === 'label' : tradeLinesInFront,
    labelActs: target === 'label' && tradeLinesInFront,
  };
}

// Drag starts follow the same stack (PLOT_INPUT_LAYERS.md). Candles claim no drag, so the layer
// selection does not change the order, and a label under raised candles still drags. A trade line's
// body claims a drag only as an editable TP/SL band, just below the labels.

export type PlotDragLayer = 'drawingTool' | 'label' | 'lineBody' | 'drawing';
export type PlotDragTarget = PlotDragLayer | 'canvas';

export interface PlotDragHits {
  /** A drawing tool other than select is armed: it draws from every plot press. */
  drawingTool: boolean;
  /** A trade label, its controls, or a trade axis tag: the order body drags, a TP/SL chip drags its bracket. */
  label: boolean;
  /** An editable TP/SL line band. */
  lineBody: boolean;
  /** Select tool: a drawing an edit drag can start from. */
  drawing: boolean;
}

/** The drag-claiming layers, top first. */
export function plotDragLayerOrder(): readonly PlotDragLayer[] {
  'worklet';
  return ['drawingTool', 'label', 'lineBody', 'drawing'];
}

/** The one layer a drag starting at the point belongs to; `canvas` pans. */
export function resolvePlotDragStart(hits: PlotDragHits): PlotDragTarget {
  'worklet';
  const order = plotDragLayerOrder();
  for (let index = 0; index < order.length; index += 1) {
    if (hits[order[index]]) return order[index];
  }
  return 'canvas';
}

// Hover (web): the cursor shows where a press at the point goes, from the same hits. A layer that
// takes the click shows the pointer, as does a TP/SL band, which holds the press for its drag. A
// candle does too while `candlesAreTargets`: wide enough to aim at, with a trade line or drawing its
// click can re-order. The canvas and an armed tool keep the crosshair.
export function plotHoverShowsPointer(tap: PlotTapTarget, drag: PlotDragTarget, candlesAreTargets: boolean): boolean {
  return tap === 'label' || tap === 'drawing' || (tap === 'candle' && candlesAreTargets) || drag === 'lineBody';
}

/**
 * Web mouse: from this many pixels a bar up, a candle shows the pointer and its hit fills its slot, so
 * the gaps between neighbours are no edge. Below it nobody aims at one candle (TEAL-1393).
 */
export const CANDLE_TARGET_MIN_SPACING = 5;

export interface CandleHitGeometry {
  centerX: number;
  bodyWidth: number;
  highY: number;
  lowY: number;
}

// The candle's column: body width, from high to low, covering body and wick. A flat candle
// still paints one pixel, so it keeps one pixel of height.
export function isPointOnCandle(x: number, y: number, candle: CandleHitGeometry): boolean {
  'worklet';
  const top = Math.min(candle.highY, candle.lowY);
  const bottom = Math.max(top + 1, candle.highY, candle.lowY);
  return Math.abs(x - candle.centerX) <= candle.bodyWidth / 2 && y >= top && y <= bottom;
}
