import type { FillMarkerData } from './fills/fillGrouping';
import type { Bar, ComputedPane, ExecutionLineRenderData } from './types';

import { describe, expect, it } from 'vitest';

import { getTealchartApiLineRenderSnapshot, TealchartApi } from './TealchartApi';
import { TealchartRenderer } from './TealchartRenderer';

const START = 1_700_000_040;
const data = (over: Partial<FillMarkerData> = {}): FillMarkerData => ({
  orderCount: 2,
  totalQty: 3,
  firstTime: START,
  lastTime: START,
  makerQty: 3,
  takerQty: 0,
  ...over,
});

interface Fill {
  minute: number;
  price?: number;
  sell?: boolean;
  size?: number;
  fill?: FillMarkerData;
}

/** Through the real API, as a host draws them, and the JSON a framed host sends across. */
async function executionLines(fills: Fill[]): Promise<ExecutionLineRenderData[]> {
  const api = new TealchartApi('BTCUSDT', '1');
  for (const { minute, price = 100, sell = false, size = 22, fill } of fills)
    await api.createMultipointShape([{ time: START + minute * 60, price }], {
      shape: 'icon',
      overrides: { size, icon: sell ? 0xf0d7 : 0xf0d8, color: sell ? 'red' : 'green' },
      fill,
    });
  return JSON.parse(JSON.stringify(getTealchartApiLineRenderSnapshot(api).executionLines));
}

function makeRenderer() {
  const drawn = { counts: [] as string[], carets: [] as { x: number; width: number }[], dots: [] as number[],
    tips: [] as number[],
    outlines: [] as unknown[],
    dashes: [] as { color: unknown; left: number; right: number; y: number }[],
  };
  let start = 0;
  let tip = 0;
  let widest = 0;
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (target, key: string) =>
      key in target
        ? target[key]
        : {
            measureText: (text: string) => ({ width: text.length * 7 }),
            fillText: (text: string) => drawn.counts.push(text),
            arc: (x: number) => drawn.dots.push(x),
            moveTo: (x: number, y: number) => ((start = x), (tip = y), (widest = 0)),
            lineTo: (x: number) => (widest = Math.max(widest, x - start)),
            closePath: () => {
              drawn.carets.push({ x: start, width: widest * 2 });
              drawn.tips.push(Math.round(tip * 1e6) / 1e6);
            },
            stroke: () => drawn.outlines.push(target.strokeStyle),
            // The 3px rect under each dash is its outline.
            fillRect: (left: number, y: number, width: number, height: number) =>
              height === 1 && drawn.dashes.push({ color: target.fillStyle, left, right: left + width, y }),
          }[key] ?? (() => undefined),
  });
  const renderer = new TealchartRenderer(ctx as never, { width: 800, height: 600, pricePrecision: 0.1 });
  const pane = { id: 'main', type: 'main', heightRatio: 1, yMin: 80, yMax: 120, fixedRange: false, top: 0, height: 400, bottom: 400 } as ComputedPane;
  /** `spacing` px per minute, on a log-like host scale only the host knows. */
  const paint = (lines: ExecutionLineRenderData[], spacing: number, panes = [pane], { bars = [] as Bar[], inverted = false } = {}) => {
    drawn.counts = [];
    drawn.carets = [];
    drawn.dots = [];
    drawn.tips = [];
    drawn.outlines = [];
    drawn.dashes = [];
    renderer.renderExternalOverlayContent({
      bars,
      viewport: { startTime: START * 1000, endTime: (START + 100 * 60) * 1000, priceMin: 80, priceMax: 120 },
      executionLines: lines,
      projection: {
        panes,
        timeToX: (timeMs) => 100 + ((timeMs / 1000 - START) / 60) * spacing,
        barIndexToX: (index) => index,
        valueToY: (price) => (inverted ? price - 80 : 120 - price) * 10,
        barSpacingPx: spacing,
      },
    });
    return drawn;
  };
  return { renderer, paint, pane };
}

describe('fill arrows on a host projection (hosted frames)', () => {
  it('counts the orders beside the arrow, and draws no count for a single order', async () => {
    const { paint } = makeRenderer();
    const drawn = paint(await executionLines([{ minute: 0, fill: data({ orderCount: 3 }) }, { minute: 5, fill: data({ orderCount: 1 }) }]), 40);
    expect(drawn.counts).toEqual(['3']);
    expect(drawn.carets).toEqual([{ x: 100, width: 22 }, { x: 300, width: 22 }]);
  });

  it('shrinks same-side neighbours to the gap, then to dots without a count, and never past the user’s size', async () => {
    const { paint } = makeRenderer();
    const lines = await executionLines([
      { minute: 0, fill: data() },
      { minute: 1, fill: data() },
      { minute: 1, sell: true, price: 90, fill: data({ orderCount: 1 }) },
    ]);
    expect(paint(lines, 40).carets.map(({ width }) => width)).toEqual([22, 22, 22]);
    expect(paint(lines, 12).carets.map(({ width }) => width)).toEqual([12, 12, 22]);
    const crowded = paint(lines, 6);
    expect(crowded.dots).toEqual([100, 106]);
    expect(crowded.carets.map(({ width }) => width)).toEqual([22]);
    expect(crowded.counts).toEqual([]);
    expect(paint(await executionLines([{ minute: 0, size: 5, fill: data() }]), 40).carets[0].width).toBe(5);
  });

  it('counts an arrow just off screen as a neighbour', async () => {
    const { paint } = makeRenderer();
    const lines = await executionLines([{ minute: -1, fill: data() }, { minute: 0, fill: data() }]);
    expect(paint(lines, 12).carets).toEqual([{ x: 100, width: 12 }]);
  });

  it('gives the tooltip of the arrow under the pointer, dots included, and of both sides on one spot', async () => {
    const { renderer, paint } = makeRenderer();
    const lines = await executionLines([
      { minute: 0, fill: data() },
      { minute: 1, fill: data({ orderCount: 1 }) },
      { minute: 20, fill: data() },
      { minute: 20, sell: true, fill: data() },
    ]);
    paint(lines, 6);
    const heads = (x: number, y = 200) => renderer.getFillTooltips(x, y).map(([{ text }]) => text);
    expect(heads(99)).toEqual(['Buy · 2 orders']);
    expect(heads(108)).toEqual(['Buy · 1 order']);
    expect(heads(220)).toEqual(['Buy · 2 orders', 'Sell · 2 orders']);
    expect(heads(160)).toEqual([]);
    expect(renderer.getFillTooltips(99, 200)[0].map(({ text }) => text)).toEqual(
      expect.arrayContaining(['Avg 100.0', 'Size 3.00', 'Maker']),
    );
    renderer.setOptions({ fillTooltip: { hideSize: true } });
    expect(renderer.getFillTooltips(99, 200)[0].some(({ text }) => text.startsWith('Size'))).toBe(false);
  });

  it('forgets arrows that were removed, whose pane was collapsed or whose chart was emptied', async () => {
    const { renderer, paint, pane } = makeRenderer();
    const lines = await executionLines([{ minute: 0, fill: data() }]);
    paint(lines, 40);
    paint([], 40);
    expect(renderer.getFillTooltips(100, 200)).toEqual([]);
    paint(lines, 40);
    paint(lines, 40, [{ ...pane, height: 0 }]);
    expect(renderer.getFillTooltips(100, 200)).toEqual([]);
    paint(lines, 40);
    expect(renderer.getFillTooltips(100, 200)).toHaveLength(1);
    renderer.renderWithLayout([], { startTime: 0, endTime: 1, priceMin: 0, priceMax: 1 }, { panes: [] } as never);
    expect(renderer.getFillTooltips(100, 200)).toEqual([]);
  });

  // Price 120 is the top of the pane at 10px per unit, or the other way up on an inverted scale.
  const bar = (minute: number, high = 105, low = 95) => ({
    time: (START + minute * 60) * 1000,
    open: 100,
    close: 101,
    high,
    low,
    volume: 1,
  });
  const outside = (over: Partial<FillMarkerData> = {}) =>
    data({ orderCount: 1, outsideCandle: { dashColor: 'white' }, ...over });

  it('points both tips at the price when a buy and a sell filled there', async () => {
    const { renderer, paint } = makeRenderer();
    const drawn = paint(await executionLines([{ minute: 5, fill: data() }, { minute: 5, sell: true, fill: data() }]), 40);
    expect(drawn.tips).toEqual([200, 200]);
    const heads = (y: number) => renderer.getFillTooltips(300, y).map(([{ text }]) => text);
    // The painted arrows hang below and stand above the price, and each answers to its own body.
    expect(heads(212)).toEqual(['Buy · 2 orders']);
    expect(heads(188)).toEqual(['Sell · 2 orders']);
  });

  it.each([
    ['normal', false, [254, 146]],
    ['inverted', true, [254, 146]],
  ])('puts buys below the candle and sells above it on a %s scale, only when asked', async (_, inverted, tips) => {
    const { renderer, paint } = makeRenderer();
    const bars = [bar(4), bar(5), bar(6)];
    const lines = await executionLines([{ minute: 5.5, fill: outside() }, { minute: 5.5, sell: true, fill: outside() }]);
    const drawn = paint(lines, 40, undefined, { bars, inverted });
    expect(drawn.tips).toEqual(tips);
    // Centred on the candle, not on the fill's own second.
    expect(drawn.carets.map(({ x }) => x)).toEqual([300, 300]);
    // Each side's dash takes its half of the candle, at the price.
    expect(drawn.dashes).toEqual([
      { color: 'white', left: 282, right: 300, y: 200 },
      { color: 'white', left: 300, right: 318, y: 200 },
    ]);
    const heads = (x: number, y: number) => renderer.getFillTooltips(x, y).map(([{ text }]) => text);
    expect(heads(300, 262)).toEqual(['Buy · 1 order']);
    expect(heads(284, 200)).toEqual(['Buy · 1 order']);
    expect(heads(316, 200)).toEqual(['Sell · 1 order']);
    const grouped = await executionLines([{ minute: 5.5, fill: data() }]);
    expect(paint(grouped, 40, undefined, { bars, inverted })).toMatchObject({ tips: [200], dashes: [] });
  });

  it.each([false, true])('keeps outside arrows in the pane and on their own side of the price (inverted: %s)', async (inverted) => {
    const { paint } = makeRenderer();
    const bars = [bar(4), bar(5, 150, 50), bar(6)];
    const tipOf = async (sell: boolean, y: number) => {
      const price = inverted ? 80 + y / 10 : 120 - y / 10;
      return paint(await executionLines([{ minute: 5, sell, price, fill: outside() }]), 40, undefined, { bars, inverted }).tips;
    };
    expect(await tipOf(false, 200)).toEqual([400 - 22]);
    expect(await tipOf(true, 200)).toEqual([22]);
    expect(await tipOf(false, 395)).toEqual([395]);
    expect(await tipOf(true, 5)).toEqual([5]);
  });

  it('falls back to the price where the fill has no candle: a data gap, or no bars at all', async () => {
    const { paint } = makeRenderer();
    const lines = await executionLines([{ minute: 5, fill: outside() }]);
    expect(paint(lines, 40, undefined, { bars: [bar(0), bar(1), bar(2), bar(9)] })).toMatchObject({ tips: [200], dashes: [] });
    expect(paint(lines, 40)).toMatchObject({ tips: [200], dashes: [] });
  });

  it('outlines arrows and dots in the chart background', async () => {
    const { renderer, paint } = makeRenderer();
    renderer.setOptions({ backgroundColor: 'navy' });
    const lines = await executionLines([{ minute: 0, fill: data() }, { minute: 1, fill: data() }]);
    expect(paint(lines, 40).outlines).toEqual(['navy', 'navy']);
    expect(paint(lines, 6)).toMatchObject({ dots: [100, 106], outlines: ['navy', 'navy'] });
  });

  it('leaves icons without fill details as they were', async () => {
    const { renderer, paint } = makeRenderer();
    const drawn = paint(await executionLines([{ minute: 0 }, { minute: 1 }]), 6);
    expect(drawn.carets.map(({ width }) => width)).toEqual([22, 22]);
    expect(drawn.counts).toEqual([]);
    expect(renderer.getFillTooltips(100, 200)).toEqual([]);
  });
});
