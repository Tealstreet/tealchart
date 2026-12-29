// @vitest-environment jsdom
import type Konva from 'konva';
import type {
  DatafeedBar,
  FullPositionLineAdapter,
  IBasicDataFeed,
  LibrarySymbolInfo,
  ResolutionString,
} from './types';

import { createCanvas } from '@napi-rs/canvas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearChartStoreCache } from './state/chartState';
import { TealchartWidget } from './TealchartWidget';

// A live tick refits an auto-scaled price axis. Under a held trade line that would put another price
// at the pointer's height, so the drop could send a price the trader never saw.

const HOUR = 3_600_000;
const symbolInfo = {
  name: 'BTCUSDT',
  ticker: 'BTCUSDT',
  description: 'BTCUSDT',
  type: 'crypto',
  session: '24x7',
  exchange: 'TEST',
  minmov: 1,
  pricescale: 100,
  supported_resolutions: ['60'],
} as unknown as LibrarySymbolInfo;

beforeEach(() => {
  vi.useFakeTimers();
  const contexts = new WeakMap<HTMLCanvasElement, unknown>();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    if (!contexts.has(this)) contexts.set(this, createCanvas(800, 600).getContext('2d'));
    return contexts.get(this) as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement['getContext']);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => window.setTimeout(() => cb(0), 16));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => window.clearTimeout(id));
  vi.stubGlobal('devicePixelRatio', 1);
});

afterEach(() => {
  vi.advanceTimersByTime(20);
  clearChartStoreCache();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function openChart() {
  const container = document.createElement('div');
  document.body.append(container);
  const start = Date.UTC(2026, 0, 1);
  const bars: DatafeedBar[] = Array.from({ length: 120 }, (_, i) => ({
    time: start + i * HOUR,
    open: 100,
    high: 110,
    low: 90,
    close: 101,
    volume: 1,
  }));
  let tick: (bar: DatafeedBar) => void = () => {};
  const datafeed: IBasicDataFeed = {
    onReady: (callback) => callback({ supported_resolutions: ['60'] }),
    searchSymbols: (_input, _exchange, _type, onResult) => onResult([]),
    resolveSymbol: (_symbol, onResolve) => onResolve(symbolInfo),
    getBars: (_info, _resolution, _params, onResult) => onResult(bars, { noData: false }),
    subscribeBars: (_info, _resolution, onTick) => {
      tick = onTick;
    },
    unsubscribeBars: () => {},
  };
  const widget = new TealchartWidget(container, {
    container,
    symbol: 'BTCUSDT',
    interval: '60' as ResolutionString,
    datafeed,
    gapDetection: { enabled: false },
    disableDebugOverlay: true,
    disable_default_layout_persistence: true,
  });
  await vi.advanceTimersByTimeAsync(100);
  const core = (widget as unknown as { _ui: { chartCore: unknown } })._ui.chartCore as {
    chartContainer: HTMLElement;
    getViewport(): { priceMax: number };
    isTradeLineDragging(): boolean;
    priceLineManager: { cachedLineGroups: Map<string, Konva.Group> };
    bracketScale: { hits: Map<number, Konva.Rect>; isDragging(): boolean; start(...args: unknown[]): void };
    positionLines: { id: string }[];
    renderMainCanvas(): void;
  };
  const canvas = core.chartContainer.querySelector('.konvajs-content')!;
  const mouse = (type: string, x: number, y: number) => {
    canvas.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }));
    vi.advanceTimersByTime(20);
  };
  /** A live tick whose new high no longer fits the axis. */
  const highTick = () => {
    tick({ ...bars.at(-1)!, high: 160, close: 150 });
    vi.advanceTimersByTime(100);
  };
  /** The tag's price, countdown, colour and centre, as painted. */
  const lastTradeTag = () => {
    const { priceAxisRect, priceAxisPrimaryText, priceAxisSecondaryText } = core.priceLineManager.cachedLineGroups
      .get('last-trade')!
      .getAttr('contentRefs') as Record<string, Konva.Rect & Konva.Text>;
    return {
      price: priceAxisPrimaryText.text(),
      countdown: priceAxisSecondaryText.text(),
      color: priceAxisRect.stroke(),
      y: priceAxisRect.getAbsolutePosition().y + priceAxisRect.height() / 2,
    };
  };
  return { widget, core, mouse, highTick, lastTradeTag, bars, tick: (bar: DatafeedBar) => {
    tick(bar);
    vi.advanceTimersByTime(100);
  } };
}

it('sends the drawn price when live ticks arrive under a held order, then refits the axis', async () => {
  const { widget, core, mouse, highTick } = await openChart();
  const move = vi.fn();
  const moving = vi.fn();
  const order = await widget.activeChart().createOrderLine();
  order.onMove(move).onMoving(moving);
  order.setPrice(100).setText('Limit').setQuantity('1');
  await vi.advanceTimersByTimeAsync(400);

  const group = [...core.priceLineManager.cachedLineGroups.values()].find(
    (candidate) => candidate.getAttr('boundData').type === 'order',
  )!;
  const [segment] = (group.getAttr('contentRefs') as { segmentRects: Konva.Rect[] }).segmentRects;
  const box = segment.getClientRect({ skipStroke: true });
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  mouse('mousedown', from.x, from.y);
  mouse('mousemove', from.x, from.y - 20);
  mouse('mousemove', from.x, from.y - 40);
  const drawn = moving.mock.lastCall![0] as number | undefined;
  const axis = core.getViewport();
  highTick();
  expect(core.getViewport()).toEqual(axis);
  mouse('mousemove', from.x, from.y - 40);
  mouse('mouseup', from.x, from.y - 40);
  expect(drawn).toBeGreaterThan(101);
  expect(move.mock.calls.map(([price]) => price)).toEqual([drawn]);
  vi.advanceTimersByTime(100);
  expect(core.getViewport().priceMax).toBeGreaterThan(axis.priceMax + 20);
  widget.remove();
});

it('repaints the refitted axis when a Scale drag ends unsent', async () => {
  const { widget, core, mouse, highTick } = await openChart();
  const position = (await widget.activeChart().createPositionLine()) as unknown as FullPositionLineAdapter;
  position.setPrice(100).setText('Long').setQuantity('1');
  position.setPositionData({ entryPrice: 100, notional: 100, isLong: true }).setBrackets({}).setPartialEnabled(true);
  position.setBracketScale!({ size: 1, lotSize: 0.01, tickSize: 0.01, minSize: 0.01 });
  position.onBracketScale!(() => true);
  await vi.advanceTimersByTimeAsync(400);
  core.bracketScale.start('tp', core.positionLines[0]!.id, 105, 400);
  vi.advanceTimersByTime(100);

  const hit = core.bracketScale.hits.get(2)!;
  const from = { x: hit.x() + hit.width() / 2, y: hit.y() + hit.height() / 2 };
  mouse('mousedown', from.x, from.y);
  mouse('mousemove', from.x, from.y - 1);
  mouse('mousemove', from.x, from.y - 30);
  expect(core.bracketScale.isDragging()).toBe(true);
  const axis = core.getViewport();
  highTick();
  expect(core.getViewport()).toEqual(axis);
  mouse('mousemove', from.x, from.y);
  const paint = vi.spyOn(core, 'renderMainCanvas');
  mouse('mouseup', from.x, from.y);
  vi.advanceTimersByTime(100);
  expect(core.getViewport().priceMax).toBeGreaterThan(axis.priceMax + 20);
  expect(paint).toHaveBeenCalled();
  widget.remove();
});

it('stops the frame when the host removes the chart as a line update ends the drag', async () => {
  const { widget, core, mouse } = await openChart();
  const order = await widget.activeChart().createOrderLine();
  const ended = vi.fn(() => widget.remove());
  order.onMove(vi.fn());
  (order as unknown as { onMoveEnd(callback: () => void): void }).onMoveEnd(ended);
  order.setPrice(100).setText('Limit').setQuantity('1');
  await vi.advanceTimersByTimeAsync(400);
  const group = [...core.priceLineManager.cachedLineGroups.values()].find(
    (candidate) => candidate.getAttr('boundData').type === 'order',
  )!;
  const [segment] = (group.getAttr('contentRefs') as { segmentRects: Konva.Rect[] }).segmentRects;
  const box = segment.getClientRect({ skipStroke: true });
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  mouse('mousedown', from.x, from.y);
  mouse('mousemove', from.x, from.y - 20);
  mouse('mousemove', from.x, from.y - 40);
  order.setEditable(false);
  expect(() => vi.advanceTimersByTime(400)).not.toThrow();
  expect(ended).toHaveBeenCalledTimes(1);
});

describe('the last-price tag while a trade line is held', () => {
  type Chart = Awaited<ReturnType<typeof openChart>>;
  const findGroup = ({ core }: Chart, matches: (bound: { type: string; price: number; lineId: string }) => boolean) =>
    [...core.priceLineManager.cachedLineGroups.values()].find((group) => matches(group.getAttr('boundData')))!;
  const centre = (node: Konva.Node) => {
    const box = node.getClientRect({ skipStroke: true });
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const placeOrder = async ({ widget }: Chart, price: number) => {
    const order = await widget.activeChart().createOrderLine();
    order.onMove(vi.fn());
    order.setPrice(price).setText('Limit').setQuantity('1');
    await vi.advanceTimersByTimeAsync(400);
    return order;
  };
  /** A TP line of an order, where its own band is pressed. */
  const placeTakeProfit = async (chart: Chart) => {
    const order = (await placeOrder(chart, 98)) as unknown as {
      onTPMoveEnd(callback: () => void): void;
      setBrackets(brackets: object): void;
      setBracketsEditable(editable: boolean): void;
    };
    order.onTPMoveEnd(vi.fn());
    order.setBrackets({ takeProfit: 106 });
    order.setBracketsEditable(true);
    await vi.advanceTimersByTimeAsync(400);
    const line = findGroup(chart, (bound) => bound.price === 106);
    return { x: 300, y: centre(line.findOne('Line')!).y };
  };

  // The last loaded bar opened at 119 h, so half of it is left.
  beforeEach(() => vi.setSystemTime(Date.UTC(2026, 0, 1) + 119.5 * HOUR));

  it.each([
    ['a dragged order', true, async (chart: Chart) => {
      await placeOrder(chart, 100);
      const refs = findGroup(chart, (bound) => bound.type === 'order').getAttr('contentRefs');
      return centre((refs as { segmentRects: Konva.Rect[] }).segmentRects[0]);
    }],
    ['a dragged take profit', true, placeTakeProfit],
    ['a take profit pressed but not moved', false, placeTakeProfit],
  ] as const)('follows the market under %s, and the axis stays', async (_name, moves, place) => {
    const chart = await openChart();
    const { widget, core, mouse, lastTradeTag, bars, tick } = chart;
    const from = await place(chart);
    const before = lastTradeTag();
    expect(before.price).toBe('101.00');
    mouse('mousedown', from.x, from.y);
    if (moves) {
      mouse('mousemove', from.x, from.y - 20);
      mouse('mousemove', from.x, from.y - 40);
    }
    expect(core.isTradeLineDragging()).toBe(moves);
    const axis = core.getViewport();

    tick({ ...bars.at(-1)!, close: 95 });
    const red = lastTradeTag();
    expect(red.price).toBe('95.00');
    expect(red.color).not.toBe(before.color);
    expect(red.y).toBeGreaterThan(before.y + 20);

    // The bar closes and a green one opens.
    vi.setSystemTime(Date.UTC(2026, 0, 1) + 120 * HOUR + 60_000);
    tick({ time: Date.UTC(2026, 0, 1) + 120 * HOUR, open: 96, high: 97, low: 96, close: 97, volume: 1 });
    const green = lastTradeTag();
    expect(green.price).toBe('97.00');
    expect(green.color).toBe(before.color);
    expect(green.countdown).toMatch(/^58:5\d$/);
    expect(green.y).toBeLessThan(red.y);
    if (moves) expect(core.getViewport()).toEqual(axis);

    mouse('mouseup', from.x, from.y - (moves ? 40 : 0));
    widget.remove();
  });

  it("moves a neighbour's tag out of its way, never the neighbour's line or the held order", async () => {
    const chart = await openChart();
    const { widget, core, mouse, lastTradeTag, bars, tick } = chart;
    await placeOrder(chart, 104);
    await placeOrder(chart, 96);
    const held = findGroup(chart, (bound) => bound.price === 104);
    const neighbour = findGroup(chart, (bound) => bound.price === 96);
    const refsOf = (group: Konva.Group) =>
      group.getAttr('contentRefs') as { segmentRects: Konva.Rect[]; priceAxisRect: Konva.Rect };
    const from = centre(refsOf(held).segmentRects[0]);
    mouse('mousedown', from.x, from.y);
    mouse('mousemove', from.x, from.y - 20);
    mouse('mousemove', from.x, from.y - 40);
    const heldTag = centre(refsOf(held).priceAxisRect);
    const neighbourLine = centre(refsOf(neighbour).segmentRects[0]);

    tick({ ...bars.at(-1)!, close: 96 });
    expect(lastTradeTag().price).toBe('96.00');
    const gap = Math.abs(centre(refsOf(neighbour).priceAxisRect).y - lastTradeTag().y);
    const tagHeights = refsOf(neighbour).priceAxisRect.height() / 2 + 13;
    expect(gap).toBeGreaterThanOrEqual(tagHeights);
    expect(centre(refsOf(neighbour).segmentRects[0])).toEqual(neighbourLine);
    expect(centre(refsOf(held).priceAxisRect)).toEqual(heldTag);
    expect(core.isTradeLineDragging()).toBe(true);
    mouse('mouseup', from.x, from.y - 40);
    widget.remove();
  });

  describe('keeps the tag of the held line beside it', () => {
    type Tag = { top: number; bottom: number };
    const tagOf = (node: Konva.Node): Tag => {
      const box = node.getClientRect({ skipStroke: true });
      return { top: box.y, bottom: box.y + box.height };
    };
    const lastPrice = ({ core }: Chart) => {
      const group = core.priceLineManager.cachedLineGroups.get('last-trade')!;
      return tagOf((group.getAttr('contentRefs') as { priceAxisRect: Konva.Rect }).priceAxisRect);
    };
    const holdOrder = async (chart: Chart, price: number) => {
      await placeOrder(chart, price);
      const refs = findGroup(chart, (bound) => bound.type === 'order').getAttr('contentRefs') as {
        segmentRects: Konva.Rect[];
        priceAxisRect: Konva.Rect;
      };
      return {
        from: centre(refs.segmentRects[0]),
        tag: () => tagOf(refs.priceAxisRect),
        lineY: () => centre(refs.segmentRects[0]).y,
      };
    };
    /** The preview paints a TP's tag on the overlay canvas. */
    const holdTakeProfit = async (chart: Chart) => {
      const from = await placeTakeProfit(chart);
      const { crosshairCtx } = chart.core as unknown as { crosshairCtx: CanvasRenderingContext2D };
      const paint = vi.spyOn(crosshairCtx, 'roundRect');
      return {
        from,
        tag: (): Tag => {
          const [, y, , height] = paint.mock.lastCall!;
          return { top: y, bottom: y + height };
        },
        lineY: null,
      };
    };
    const holds = {
      'an order': (chart: Chart) => holdOrder(chart, 106),
      'a take profit': holdTakeProfit,
    };

    it.each(Object.entries(holds))('when %s is dragged across the last price', async (_name, hold) => {
      const chart = await openChart();
      const { from, tag, lineY } = await hold(chart);
      const market = (lastPrice(chart).top + lastPrice(chart).bottom) / 2;
      chart.mouse('mousedown', from.x, from.y);
      chart.mouse('mousemove', from.x, from.y + 4);
      for (const offset of [-30, -14, -5, -1, 1, 5, 14, 30]) {
        chart.mouse('mousemove', from.x, market + offset);
        if (lineY) expect(lineY()).toBeCloseTo(market + offset, 0);
        if (offset < 0) expect(tag().bottom, `${offset}`).toBeLessThanOrEqual(lastPrice(chart).top);
        else expect(tag().top, `${offset}`).toBeGreaterThanOrEqual(lastPrice(chart).bottom);
        // Clear of it, the tag is on its line.
        if (Math.abs(offset) === 30) expect((tag().top + tag().bottom) / 2).toBeCloseTo(market + offset, 0);
      }
      chart.widget.remove();
    });

    it.each(Object.entries(holds))('when the last price reaches %s held still', async (_name, hold) => {
      const chart = await openChart();
      const { from, tag } = await hold(chart);
      chart.mouse('mousedown', from.x, from.y);
      chart.mouse('mousemove', from.x, from.y - 4);
      chart.mouse('mousemove', from.x, from.y);
      const alone = tag();
      chart.tick({ ...chart.bars.at(-1)!, close: 105.9 });
      expect(tag().bottom).toBeLessThanOrEqual(lastPrice(chart).top);
      chart.tick({ ...chart.bars.at(-1)!, close: 106.1 });
      expect(tag().top).toBeGreaterThanOrEqual(lastPrice(chart).bottom);
      chart.tick({ ...chart.bars.at(-1)!, close: 95 });
      expect(tag().top).toBeCloseTo(alone.top, 0);
      chart.widget.remove();
    });

    it('and puts it back when the drag is cancelled', async () => {
      const chart = await openChart();
      const { from, tag } = await holdOrder(chart, 106);
      const before = tag();
      const market = (lastPrice(chart).top + lastPrice(chart).bottom) / 2;
      chart.mouse('mousedown', from.x, from.y);
      chart.mouse('mousemove', from.x, from.y + 4);
      chart.mouse('mousemove', from.x, market - 2);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(chart.core.isTradeLineDragging()).toBe(false);
      expect(tag()).toEqual(before);
      chart.widget.remove();
    });
  });
});
