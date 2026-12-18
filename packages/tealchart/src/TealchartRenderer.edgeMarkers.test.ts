import type { Bar, UnifiedPaneLayout, Viewport } from './types';

import { describe, expect, it, vi } from 'vitest';

import { TealchartRenderer } from './TealchartRenderer';
import { TIME_AXIS_HEIGHT } from './types';
import { TRADE_LINE_EDGE_MARKER_HEIGHT, TRADE_LINE_EDGE_MARKER_INSET } from './utils/tradeLineEdgeMarker';

function createCtx() {
  const noop = () => undefined;
  return {
    canvas: { width: 800, height: 600 },
    font: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    textAlign: 'left',
    textBaseline: 'top',
    globalAlpha: 1,
    lineCap: 'butt',
    save: noop,
    restore: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    fill: noop,
    stroke: noop,
    fillRect: noop,
    clearRect: noop,
    strokeRect: noop,
    fillText: vi.fn(),
    measureText: (text: string) => ({ width: text.length * 7 }),
    setLineDash: noop,
    arc: noop,
    clip: noop,
    rect: noop,
    roundRect: vi.fn(),
    createLinearGradient: () => ({ addColorStop: noop }),
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    setTransform: noop,
    scale: noop,
    translate: noop,
  };
}

const bars: Bar[] = [0, 1, 2].map((index) => ({
  time: 1_000_000 + index * 60_000,
  open: 63000,
  high: 63500,
  low: 62500,
  close: 63200,
  volume: 1,
}));
const viewport: Viewport = { startTime: bars[0]!.time, endTime: bars[2]!.time, priceMin: 60000, priceMax: 64000 };
const layout: UnifiedPaneLayout = {
  panes: [{ id: 'main', type: 'main', heightRatio: 1, yMin: 60000, yMax: 64000, fixedRange: false }],
  timeAxisHeight: TIME_AXIS_HEIGHT,
};
const marker = (id: string, price: number, text: string) => ({
  id,
  price,
  text,
  lineColor: '#12c48b',
  backgroundColor: '#20242a',
  textColor: '#12c48b',
});

function render(markers: ReturnType<typeof marker>[]) {
  const ctx = createCtx();
  const renderer = new TealchartRenderer(ctx as never, { width: 800, height: 600, showVolume: false });
  renderer.renderWithLayout(bars, viewport, layout, [], [], {}, undefined, undefined, undefined, undefined, undefined, {
    tradeLineEdgeMarkers: markers,
  });
  const markerCalls = ctx.fillText.mock.calls.filter(([text]) => markers.some((m) => m.text === text));
  return { ctx, renderer, markerCalls };
}

describe('web trade-line edge markers (TEAL-632)', () => {
  it('draws a stop above the visible range at the top of the main pane, right of the plot', () => {
    const { ctx, renderer, markerCalls } = render([marker('sl', 93414, 'Auto SL 93,414.0')]);
    const pane = renderer.computePanesLayout(layout, 600).find((p) => p.type === 'main')!;
    const top = Math.max(pane.top, renderer.getOptions().margins.top) + TRADE_LINE_EDGE_MARKER_INSET;

    expect(markerCalls).toHaveLength(1);
    expect(markerCalls[0]![2]).toBe(top + TRADE_LINE_EDGE_MARKER_HEIGHT / 2);
    const box = ctx.roundRect.mock.calls.find(
      ([, y, , height]) => y === top && height === TRADE_LINE_EDGE_MARKER_HEIGHT,
    );
    expect(box).toBeDefined();
    const [x, , width] = box!;
    expect(x + width).toBe(800 - renderer.getOptions().margins.right - TRADE_LINE_EDGE_MARKER_INSET);
  });

  it('draws a stop below the range at the bottom of the main pane', () => {
    const { renderer, markerCalls } = render([marker('sl', 40000, 'SL 40,000.0')]);
    const pane = renderer.computePanesLayout(layout, 600).find((p) => p.type === 'main')!;

    expect(markerCalls).toHaveLength(1);
    expect(markerCalls[0]![2]).toBe(
      pane.bottom - TRADE_LINE_EDGE_MARKER_INSET - TRADE_LINE_EDGE_MARKER_HEIGHT + TRADE_LINE_EDGE_MARKER_HEIGHT / 2,
    );
  });

  it('draws nothing for a stop inside the range', () => {
    expect(render([marker('sl', 62000, 'SL 62,000.0')]).markerCalls).toEqual([]);
  });
});
