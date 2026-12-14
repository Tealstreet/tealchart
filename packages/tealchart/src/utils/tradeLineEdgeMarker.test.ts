import type { OrderLineRenderData } from '../types';

import { describe, expect, it } from 'vitest';

import {
  collectTradeLineEdgeMarkers,
  layoutTradeLineEdgeMarkers,
  measureTradeLineEdgeMarkerWidth,
  resolveTradeLineEdge,
  TRADE_LINE_EDGE_MARKER_GAP,
  TRADE_LINE_EDGE_MARKER_HEIGHT,
  TRADE_LINE_EDGE_MARKER_INSET,
  tradeLineEdgeMarkerArrow,
} from './tradeLineEdgeMarker';

const order = (id: string, price: number, edgeMarkerText?: string) =>
  ({
    id,
    price,
    edgeMarkerText,
    lineColor: '#12c48b',
    bodyBackgroundColor: '#20242a',
    bodyTextColor: '#12c48b',
  }) as OrderLineRenderData;

// A plot from y 40 to 440 over 60,000 to 64,000.
const priceToY = (price: number) => 40 + ((64000 - price) / 4000) * 400;
const plot = { top: 40, bottom: 440, right: 600, priceToY, measureText: (text: string) => text.length * 6 };

describe('trade-line edge markers (TEAL-632)', () => {
  it('collects only the order lines that asked for a marker', () => {
    expect(collectTradeLineEdgeMarkers([order('a', 93414, 'Auto SL 93,414'), order('b', 62000)])).toEqual([
      {
        id: 'a',
        price: 93414,
        text: 'Auto SL 93,414',
        lineColor: '#12c48b',
        backgroundColor: '#20242a',
        textColor: '#12c48b',
      },
    ]);
  });

  it('says which edge a line is beyond, and none while it is on the plot', () => {
    expect(resolveTradeLineEdge(10, 40, 440)).toBe('above');
    expect(resolveTradeLineEdge(500, 40, 440)).toBe('below');
    expect(resolveTradeLineEdge(40, 40, 440)).toBeNull();
    expect(resolveTradeLineEdge(440, 40, 440)).toBeNull();
    expect(resolveTradeLineEdge(Number.NaN, 40, 440)).toBeNull();
  });

  it('pins a stop beyond the range to its edge, right-aligned, and leaves an in-range one alone', () => {
    const placements = layoutTradeLineEdgeMarkers(
      collectTradeLineEdgeMarkers([order('far', 93414, 'Auto SL 93,414'), order('near', 62000, 'SL 62,000')]),
      plot,
    );

    expect(placements).toHaveLength(1);
    const [placement] = placements;
    const width = measureTradeLineEdgeMarkerWidth('Auto SL 93,414'.length * 6);
    expect(placement).toMatchObject({
      edge: 'above',
      y: 40 + TRADE_LINE_EDGE_MARKER_INSET,
      width,
      x: 600 - TRADE_LINE_EDGE_MARKER_INSET - width,
    });
  });

  it('stacks each edge nearest-price first', () => {
    const placements = layoutTradeLineEdgeMarkers(
      collectTradeLineEdgeMarkers([
        order('above-far', 99000, 'a2'),
        order('below-far', 10000, 'b2'),
        order('above-near', 70000, 'a1'),
        order('below-near', 50000, 'b1'),
      ]),
      plot,
    );
    const step = TRADE_LINE_EDGE_MARKER_HEIGHT + TRADE_LINE_EDGE_MARKER_GAP;

    expect(placements.map((p) => [p.marker.id, p.y])).toEqual([
      ['above-near', 40 + TRADE_LINE_EDGE_MARKER_INSET],
      ['above-far', 40 + TRADE_LINE_EDGE_MARKER_INSET + step],
      ['below-near', 440 - TRADE_LINE_EDGE_MARKER_INSET - TRADE_LINE_EDGE_MARKER_HEIGHT],
      ['below-far', 440 - TRADE_LINE_EDGE_MARKER_INSET - TRADE_LINE_EDGE_MARKER_HEIGHT - step],
    ]);
  });

  it('points the arrow toward the price', () => {
    const [, upBase, , , , upTip] = tradeLineEdgeMarkerArrow('above', 0, 0);
    const [, downBase, , , , downTip] = tradeLineEdgeMarkerArrow('below', 0, 0);

    expect(upTip).toBeLessThan(upBase);
    expect(downTip).toBeGreaterThan(downBase);
  });
});
