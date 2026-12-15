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
  /** A candle's body-width column (`isPointOnCandle`). */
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
