import type { OrderLineRenderData } from '../types';

import { resolveTradeLabelPaint } from './tradeLabelPaint';

/**
 * Edge markers for order lines priced outside the visible range (TEAL-632). A stop 97% away
 * draws nowhere on the plot, so the host opts the line in with `setEdgeMarkerText` and the chart
 * pins a pill to the top or bottom edge, with an arrow toward the price. Web and native share
 * this geometry; each draws it in its own pass. Markers are display-only and take no input.
 */

export type TradeLineEdge = 'above' | 'below';

export const TRADE_LINE_EDGE_MARKER_HEIGHT = 18;
/** Distance from the plot edge, and from the price axis on the right. */
export const TRADE_LINE_EDGE_MARKER_INSET = 4;
export const TRADE_LINE_EDGE_MARKER_GAP = 2;
export const TRADE_LINE_EDGE_MARKER_PADDING_X = 6;
export const TRADE_LINE_EDGE_MARKER_ARROW_WIDTH = 7;
export const TRADE_LINE_EDGE_MARKER_ARROW_GAP = 4;
export const TRADE_LINE_EDGE_MARKER_RADIUS = 3;

export interface TradeLineEdgeMarkerSource {
  id: string;
  price: number;
  text: string;
  lineColor: string;
  backgroundColor: string;
  textColor: string;
}

/** The order lines that asked for an edge marker, in line order. */
export function collectTradeLineEdgeMarkers(
  orderLines: readonly OrderLineRenderData[],
  chartBackgroundColor?: string,
): TradeLineEdgeMarkerSource[] {
  const markers: TradeLineEdgeMarkerSource[] = [];
  for (const line of orderLines) {
    if (!line.edgeMarkerText || !Number.isFinite(line.price)) continue;
    const paint = resolveTradeLabelPaint(line.bodyBackgroundColor, chartBackgroundColor);
    markers.push({
      id: line.id,
      price: line.price,
      text: line.edgeMarkerText,
      lineColor: line.lineColor,
      backgroundColor: paint.backgroundColor,
      textColor: paint.ink(line.bodyTextColor),
    });
  }
  return markers;
}

/** Which edge a line at `y` is beyond, or null while it is on the plot. */
export function resolveTradeLineEdge(y: number, top: number, bottom: number): TradeLineEdge | null {
  'worklet';
  if (!Number.isFinite(y)) return null;
  if (y < top) return 'above';
  if (y > bottom) return 'below';
  return null;
}

export function measureTradeLineEdgeMarkerWidth(textWidth: number): number {
  'worklet';
  return (
    Math.ceil(textWidth) +
    TRADE_LINE_EDGE_MARKER_PADDING_X * 2 +
    TRADE_LINE_EDGE_MARKER_ARROW_WIDTH +
    TRADE_LINE_EDGE_MARKER_ARROW_GAP
  );
}

/** Top of the `index`th marker stacked at `edge`: down from the top edge, up from the bottom one. */
export function tradeLineEdgeMarkerTop(edge: TradeLineEdge, index: number, top: number, bottom: number): number {
  'worklet';
  const step = (TRADE_LINE_EDGE_MARKER_HEIGHT + TRADE_LINE_EDGE_MARKER_GAP) * index;
  return edge === 'above'
    ? top + TRADE_LINE_EDGE_MARKER_INSET + step
    : bottom - TRADE_LINE_EDGE_MARKER_INSET - TRADE_LINE_EDGE_MARKER_HEIGHT - step;
}

/** The arrow's three points in a marker whose box starts at `x`, pointing toward the price. */
export function tradeLineEdgeMarkerArrow(
  edge: TradeLineEdge,
  x: number,
  y: number,
): [number, number, number, number, number, number] {
  'worklet';
  const left = x + TRADE_LINE_EDGE_MARKER_PADDING_X;
  const right = left + TRADE_LINE_EDGE_MARKER_ARROW_WIDTH;
  const middle = (left + right) / 2;
  const half = TRADE_LINE_EDGE_MARKER_ARROW_WIDTH / 2;
  const centerY = y + TRADE_LINE_EDGE_MARKER_HEIGHT / 2;
  return edge === 'above'
    ? [left, centerY + half / 1.4, right, centerY + half / 1.4, middle, centerY - half]
    : [left, centerY - half / 1.4, right, centerY - half / 1.4, middle, centerY + half];
}

/** Where the text starts in a marker whose box starts at `x`. */
export function tradeLineEdgeMarkerTextX(x: number): number {
  'worklet';
  return x + TRADE_LINE_EDGE_MARKER_PADDING_X + TRADE_LINE_EDGE_MARKER_ARROW_WIDTH + TRADE_LINE_EDGE_MARKER_ARROW_GAP;
}

export interface TradeLineEdgeMarkerPlacement {
  marker: TradeLineEdgeMarkerSource;
  edge: TradeLineEdge;
  x: number;
  y: number;
  width: number;
}

/**
 * Every marker whose price is off the plot, stacked at its edge nearest-price-first and
 * right-aligned to `right`. `priceToY` projects onto the same plot `top`..`bottom` spans.
 */
export function layoutTradeLineEdgeMarkers(
  markers: readonly TradeLineEdgeMarkerSource[],
  input: {
    top: number;
    bottom: number;
    right: number;
    priceToY: (price: number) => number;
    measureText: (text: string) => number;
  },
): TradeLineEdgeMarkerPlacement[] {
  const offPlot: { marker: TradeLineEdgeMarkerSource; edge: TradeLineEdge; y: number }[] = [];
  for (const marker of markers) {
    const y = input.priceToY(marker.price);
    const edge = resolveTradeLineEdge(y, input.top, input.bottom);
    if (edge) offPlot.push({ marker, edge, y });
  }
  // Nearest the plot sits nearest the edge.
  const above = offPlot.filter((entry) => entry.edge === 'above').sort((a, b) => b.y - a.y);
  const below = offPlot.filter((entry) => entry.edge === 'below').sort((a, b) => a.y - b.y);
  const counts = { above: 0, below: 0 };
  return [...above, ...below].map(({ marker, edge }) => {
    const width = measureTradeLineEdgeMarkerWidth(input.measureText(marker.text));
    const y = tradeLineEdgeMarkerTop(edge, counts[edge], input.top, input.bottom);
    counts[edge] += 1;
    return { marker, edge, x: input.right - TRADE_LINE_EDGE_MARKER_INSET - width, y, width };
  });
}
