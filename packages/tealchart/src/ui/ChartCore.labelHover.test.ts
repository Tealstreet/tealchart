// @vitest-environment jsdom
import type { Canvas } from '@napi-rs/canvas';
import type Konva from 'konva';

import { createCanvas } from '@napi-rs/canvas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PriceLine } from '../types';

import { createUserDrawingState } from '../drawings/input';
import { DIRTY } from '../rendering/RenderScheduler';
import { clearChartStoreCache } from '../state/chartState';
import { getTealchartApiLineRenderSnapshot, TealchartApi } from '../TealchartApi';
import { ChartCore } from './ChartCore';

const HOUR = 3600000;
const FRAME = 16;
const VIEWPORT = { startTime: 0, endTime: 30 * HOUR, priceMin: 0, priceMax: 100 };

let core: ChartCore;
let api: TealchartApi;

beforeEach(() => {
  vi.useFakeTimers();
  const backing = new WeakMap<HTMLCanvasElement, Canvas>();
  for (const dimension of ['width', 'height'] as const) {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, dimension)!;
    vi.spyOn(HTMLCanvasElement.prototype, dimension, 'set').mockImplementation(function (this: HTMLCanvasElement, value: number) {
      descriptor.set!.call(this, value);
      const raster = backing.get(this);
      if (raster) raster[dimension] = this[dimension];
    });
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    if (!backing.has(this)) backing.set(this, createCanvas(this.width || 1, this.height || 1));
    return backing.get(this)!.getContext('2d') as unknown as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement['getContext']);
  // Callbacks run in the order they were requested, as the browser runs one frame's.
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => window.setTimeout(() => cb(0), FRAME));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => window.clearTimeout(id));
  vi.stubGlobal('devicePixelRatio', 1);
});

afterEach(() => {
  // Konva queues draws at module level: an undrawn frame would stop every later test's draws.
  vi.advanceTimersByTime(FRAME * 4);
  core?.dispose();
  vi.advanceTimersByTime(FRAME * 4);
  api?.dispose();
  clearChartStoreCache();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const lastTrade = (price: number): PriceLine =>
  ({ id: 'last-trade', type: 'price', price, color: '#00ff00', lineStyle: 'dashed', renderLineOnCanvas: true,
    label: { primaryText: price.toFixed(2), backgroundColor: '#00ff00', textColor: '#000000', filled: true } }) as PriceLine;

async function harness({ prices = [50], editable = true, brackets = false, cancellable = true, position = false, candles = { high: 80, low: 20 } }: {
  prices?: number[]; editable?: boolean; brackets?: boolean; cancellable?: boolean; position?: boolean;
  candles?: { high: number; low: number };
} = {}) {
  const container = document.createElement('div');
  document.body.append(container);
  const cancel = vi.fn();
  const close = vi.fn();
  const reverse = vi.fn();
  core = new ChartCore({ container, width: 600, height: 480, margins: { left: 8, top: 0, right: 76, bottom: 32 },
    renderOptions: { showVolume: false, pricePrecision: 0.01 }, isAutoScale: () => false, onOrderCancel: cancel, onPositionClose: close, onPositionReverse: reverse });
  const bars = (close: number) =>
    Array.from({ length: 30 }, (_, i) => ({ time: i * HOUR, open: 40, ...candles, close: i === 29 ? close : 60, volume: 1 }));
  core.setBars(bars(60));
  core.setViewport(VIEWPORT);
  api = new TealchartApi('BTCUSD', '60');
  const orders: Awaited<ReturnType<TealchartApi['createOrderLine']>>[] = [];
  const positionLine = position ? await api.createPositionLine() : null;
  positionLine?.onClose(vi.fn()).onReverse(vi.fn()).setPrice(50).setText('+$1,234.56').setQuantity('0.044').setLineLength(50);
  for (const price of position ? [] : prices) {
    const order = await api.createOrderLine();
    if (editable) order.onMove(vi.fn());
    if (brackets) order.setBrackets({ takeProfit: 70, stopLoss: 30 }).onTPClick(vi.fn());
    orders.push(order);
    if (cancellable) order.setCancellable(true).onCancel(vi.fn());
    order.setPrice(price).setText('Limit').setQuantity('0.044 BTC').setLineLength(50);
  }
  const pushLines = () => {
    core.setOrderLines(getTealchartApiLineRenderSnapshot(api).orderLines);
    core.setPositionLines(getTealchartApiLineRenderSnapshot(api).positionLines);
  };
  pushLines();
  core.setPriceLines([lastTrade(60)]);
  core.paint(DIRTY.FULL);
  vi.advanceTimersByTime(FRAME * 4);

  const probe = core as unknown as {
    crosshair: { visible: boolean };
    resolvePlotTapAt(x: number, y: number): { target: string };
    tradeLinesInFront: boolean;
    stage: Konva.Stage;
    priceLineManager: { cachedLineGroups: Map<string, Konva.Group> };
    _drawJailbreakTooltips(ctx: unknown, x: number, y: number, fillsOnly?: boolean): void;
  };
  const tooltip = vi.spyOn(probe, '_drawJailbreakTooltips');
  const target = container.querySelector('.konvajs-content')!;
  let tick = 60;
  const paintTick = () => {
    tick += 0.01;
    core.setBars(bars(tick));
    core.setPriceLines([lastTrade(tick)]);
    core.paint(DIRTY.BARS | DIRTY.LINES);
  };
  /** One animation frame: a trade tick paints first, as it does when it arrived before the mouse event. */
  const moveTo = (x: number, y: number, { withTick = false } = {}) => {
    tooltip.mockClear();
    if (withTick) requestAnimationFrame(paintTick);
    target.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, clientX: x, clientY: y }));
    vi.advanceTimersByTime(FRAME);
    // A candle still asks for a fill arrow's tooltip; this counts the crosshair's own.
    const tooltips = tooltip.mock.calls.filter(([, , , fillsOnly]) => !fillsOnly).length;
    return { visible: probe.crosshair.visible, tooltips, cursor: probe.stage.container().style.cursor };
  };
  const boxes = () => [...probe.priceLineManager.cachedLineGroups.values()].flatMap((group) => {
    const refs = group.getAttr('contentRefs') as { segmentRects?: Konva.Rect[]; buttonRects?: Konva.Rect[] } | undefined;
    if (!refs?.segmentRects?.length) return [];
    const rects = [...refs.segmentRects, ...(refs.buttonRects ?? [])].map((rect) => rect.getClientRect({ skipStroke: true }));
    return [{ x0: Math.min(...rects.map((r) => r.x)), x1: Math.max(...rects.map((r) => r.x + r.width)),
      y0: Math.min(...rects.map((r) => r.y)), y1: Math.max(...rects.map((r) => r.y + r.height)) }];
  });
  const press = (x: number, y: number) => {
    for (const type of ['mousedown', 'mouseup'])
      target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }));
  };
  /** Every point of the labels, in small steps across, where the crosshair, tooltip, cursor or click is not the label's. */
  const flashes = ({ step = 1, withTick = false } = {}) => {
    const shown: string[] = [];
    for (const box of boxes())
      for (let y = Math.ceil(box.y0) + 1; y < box.y1 - 1; y += 4)
        for (let x = Math.ceil(box.x0) + 1; x < box.x1 - 1; x += step) {
          const frame = moveTo(x, y, { withTick });
          const { target: click } = probe.resolvePlotTapAt(x, y);
          if (frame.visible || frame.tooltips || frame.cursor !== 'pointer' || click !== 'label') shown.push(`${x},${y}`);
        }
    return shown;
  };
  const layer = probe.stage.getLayers()[0];
  /** The labels' pixels as they are on screen now. */
  const screen = () => {
    const canvas = layer.getCanvas()._canvas;
    return Buffer.from(canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data);
  };
  const buttonsOf = (lineId: string) => {
    const refs = probe.priceLineManager.cachedLineGroups.get(lineId)!.getAttr('contentRefs') as { buttonRects: Konva.Rect[] };
    return refs.buttonRects.map((rect) => rect.getClientRect({ skipStroke: true }));
  };
  const lines = getTealchartApiLineRenderSnapshot(api);
  const buttons = () => buttonsOf([...lines.orderLines, ...lines.positionLines][0].id);
  const drawnAbove = (lineId: string, other: string) => {
    const groups = probe.priceLineManager.cachedLineGroups;
    return groups.get(lineId)!.zIndex() > groups.get(other)!.zIndex();
  };
  const update = () => { pushLines(); core.paint(DIRTY.LINES); };
  return { probe, target, moveTo, boxes, buttons, buttonsOf, drawnAbove, flashes, paintTick, press, screen, update, layer, orders, positionLine, cancel, close, reverse };
}

// TEAL-1007: the mouse tooltip and crosshair flashed over an order label on small moves.
describe('hovering a trade label', () => {
  const HIDDEN = { visible: false, tooltips: 0, cursor: 'pointer' };
  const SHOWN = { visible: true, tooltips: 1, cursor: 'crosshair' };
  const EMPTY = { x: 120, y: 330 };
  // TEAL-1393: a candle hides the crosshair too, so a test of what lies beside a label keeps them below it.
  const CLEAR_OF_LABELS = { high: 6, low: 2 };

  it.each([1, 2])('keeps the crosshair hidden while ticks rebuild the lines, over %i label(s)', async (count) => {
    const { flashes } = await harness({ prices: [50, 53].slice(0, count) });
    expect(flashes({ step: 5, withTick: true })).toEqual([]);
  });

  it('keeps it hidden across the gaps beside the TP/SL chips', async () => {
    const { flashes } = await harness({ prices: [50, 53], brackets: true });
    expect(flashes()).toEqual([]);
  });

  it('takes a press in such a gap: no pan, and a click there is the label\'s', async () => {
    const { probe, target, boxes, moveTo } = await harness({ prices: [50], brackets: true });
    const [box] = boxes();
    const y = Math.round((box.y0 + box.y1) / 2);
    const gap = Array.from({ length: Math.floor(box.x1 - box.x0) - 2 }, (_, i) => Math.ceil(box.x0) + 1 + i)
      .find((x) => !probe.stage.getIntersection({ x, y })?.listening() ||
        probe.stage.getIntersection({ x, y })!.getAttr('tealchartPassiveCrosshairHit') === true);
    expect(gap).toBeDefined();
    moveTo(gap!, y);
    const before = { ...(core as unknown as { viewport: object }).viewport };
    target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: gap!, clientY: y, button: 0 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: gap! - 60, clientY: y }));
    vi.advanceTimersByTime(FRAME * 2);
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: gap! - 60, clientY: y, button: 0 }));
    expect((core as unknown as { viewport: object }).viewport).toEqual(before);
  });

  // TEAL-1393 reversed this: a raised candle over the label used to bring the crosshair and tooltip
  // back. The candle takes the click there, so it now shows the pointer like the label around it.
  it('stays hidden with the pointer where raised candles cover the label and take its click', async () => {
    const { probe, moveTo, boxes } = await harness({ prices: [50] });
    const [box] = boxes();
    probe.tradeLinesInFront = false;
    const y = Math.round((box.y0 + box.y1) / 2);
    const targets = new Set<string>();
    for (let x = Math.ceil(box.x0) + 1; x < box.x1 - 1; x++) {
      expect({ x, ...moveTo(x, y) }).toEqual({ x, ...HIDDEN });
      targets.add(probe.resolvePlotTapAt(x, y).target);
    }
    expect([...targets].sort()).toEqual(['candle', 'label']);
  });

  it('keeps it hidden over a label that does not drag', async () => {
    const { flashes } = await harness({ editable: false });
    expect(flashes()).toEqual([]);
  });

  it('keeps it hidden in the reach of the ✕ above its box while ticks rebuild the lines', async () => {
    const { moveTo, boxes } = await harness();
    const [box] = boxes();
    for (let move = 0; move < 6; move++) expect(moveTo(box.x1 - 8 - (move % 3), box.y0 - 6, { withTick: true })).toEqual(HIDDEN);
  });

  it('shows it again on the first move off the label, and hides it on the first move back', async () => {
    const { moveTo, boxes } = await harness({ candles: CLEAR_OF_LABELS });
    const [box] = boxes();
    const middle = (box.y0 + box.y1) / 2;
    expect(moveTo(EMPTY.x, EMPTY.y)).toEqual(SHOWN);
    expect(moveTo(box.x1 - 8, middle)).toEqual(HIDDEN);
    expect(moveTo(EMPTY.x, EMPTY.y)).toEqual(SHOWN);
    // The tick repaints the crosshair it had; the move then clears it, before the frame is shown.
    expect(moveTo(box.x1 - 8, middle, { withTick: true }).visible).toBe(false);
    expect(moveTo(EMPTY.x, EMPTY.y, { withTick: true }).visible).toBe(true);
  });

  it('keeps the crosshair over the bare line beside the label', async () => {
    const { moveTo, boxes } = await harness({ candles: CLEAR_OF_LABELS });
    const [box] = boxes();
    expect(moveTo(box.x0 - 60, (box.y0 + box.y1) / 2)).toEqual(SHOWN);
  });

  it('keeps the crosshair over a label while a drawing tool is armed', async () => {
    const { moveTo, boxes } = await harness();
    const [box] = boxes();
    core.setUserDrawingState(createUserDrawingState({ activeTool: 'trendLine' }));
    vi.advanceTimersByTime(FRAME * 2);
    expect(moveTo(box.x1 - 8, (box.y0 + box.y1) / 2).visible).toBe(true);
  });

  it('gives a press on the ✕ to the order in the frame a tick rebuilt the lines', async () => {
    const { moveTo, boxes, paintTick, press, cancel } = await harness();
    const [box] = boxes();
    const middle = (box.y0 + box.y1) / 2;
    moveTo(box.x1 - 8, middle);
    paintTick();
    press(box.x1 - 8, middle);
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  // A label with no control has no reach past its box, so one pixel outside it is bare line.
  it.each([{ prices: [50] }, { prices: [50, 53] }])('ends exactly at the drawn edges, for labels at $prices', async ({ prices }) => {
    const { moveTo, boxes } = await harness({ prices, editable: false, cancellable: false, candles: CLEAR_OF_LABELS });
    const labels = boxes().map((box) => ({
      x0: Math.round(box.x0), x1: Math.round(box.x1) - 1, y0: Math.round(box.y0), y1: Math.round(box.y1) - 1,
    }));
    expect(labels).toHaveLength(prices.length);
    const onLabel = (x: number, y: number) => labels.some((b) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1);
    for (const { x0, x1, y0, y1 } of labels) {
      const [cx, cy] = [Math.round((x0 + x1) / 2), Math.round((y0 + y1) / 2)];
      for (const [x, y] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1], [cx, y0], [cx, y1], [x0, cy], [x1, cy]])
        expect([x, y, moveTo(x, y, { withTick: true }).visible]).toEqual([x, y, false]);
      for (const [x, y] of [[x0 - 1, cy], [x1 + 1, cy], [cx, y0 - 1], [cx, y1 + 1], [x0 - 1, y0 - 1], [x1 + 1, y0 - 1],
        [x0 - 1, y1 + 1], [x1 + 1, y1 + 1]])
        expect([x, y, moveTo(x, y, { withTick: true }).visible]).toEqual([x, y, !onLabel(x, y)]);
    }
  });

  it('draws a rebuild once', async () => {
    const { moveTo, boxes, layer } = await harness();
    const [box] = boxes();
    moveTo(box.x1 - 8, box.y0 + 5);
    vi.advanceTimersByTime(FRAME * 3);
    const hitDraws = vi.spyOn(layer, 'drawHit');
    moveTo(box.x1 - 9, box.y0 + 5, { withTick: true });
    moveTo(box.x1 - 8, box.y0 + 5);
    vi.advanceTimersByTime(FRAME * 3);
    expect(hitDraws).toHaveBeenCalledTimes(1);
  });
});

// Cancel, close and reverse act on the control pressed, so what a press hits must be what is on screen.
describe('a press in the frame a rebuild moved the controls', () => {
  it('closes the position when a shorter PnL text put the ✕ where ⇄ was', async () => {
    const { buttons, press, screen, update, positionLine, close, reverse } = await harness({ position: true });
    const [oldReverse] = buttons();
    const point = { x: oldReverse.x + oldReverse.width - 1, y: oldReverse.y + oldReverse.height / 2 };
    positionLine!.setText('+$234.56');
    update();
    const drawn = screen();
    const [, newClose] = buttons();
    // On the drawn ✕ itself, clear of its edges and of the ⇄ beside it.
    expect(point.x).toBeGreaterThan(newClose.x + 1);
    expect(point.x).toBeLessThan(newClose.x + newClose.width - 1);
    press(point.x, point.y);
    expect(close).toHaveBeenCalledTimes(1);
    expect(reverse).not.toHaveBeenCalled();
    // The screen the press was resolved against is the final one: no draw was still owed.
    vi.advanceTimersByTime(FRAME * 3);
    expect(drawn.equals(screen())).toBe(true);
  });

  // Two overlapping labels: A's line below, B's above. They trade prices, so A's old ✕ is B's.
  it.each([
    { where: 'the row only one label covers', dy: 0 },
    { where: 'the rows both labels cover', dy: -7 },
  ])('cancels the order drawn on top after stacked labels swapped, on $where', async ({ dy }) => {
    const { buttonsOf, drawnAbove, press, screen, update, orders, cancel } = await harness({ prices: [50, 53] });
    const [idA, idB] = getTealchartApiLineRenderSnapshot(api).orderLines.map((line) => line.id);
    const [oldA] = buttonsOf(idA);
    const [oldB] = buttonsOf(idB);
    expect(oldA.y - oldB.y).toBeGreaterThan(0);
    expect(oldA.y - oldB.y).toBeLessThan(oldA.height);
    const point = { x: oldA.x + oldA.width / 2, y: oldA.y + oldA.height / 2 + dy };
    orders[0].setPrice(53).setQuantity('0.04 BTC');
    orders[1].setPrice(50).setQuantity('0.04 BTC');
    update();
    const drawn = screen();
    const contains = (r: { x: number; y: number; width: number; height: number }) =>
      point.x > r.x && point.x < r.x + r.width && point.y > r.y && point.y < r.y + r.height;
    expect([contains(buttonsOf(idA)[0]), contains(buttonsOf(idB)[0])]).toEqual([dy !== 0, true]);
    expect(drawnAbove(idB, idA)).toBe(true);
    press(point.x, point.y);
    expect(cancel.mock.calls.map(([id]) => id)).toEqual([idB]);
    vi.advanceTimersByTime(FRAME * 3);
    expect(drawn.equals(screen())).toBe(true);
  });

  it('acts on the label still on screen when the line only moved', async () => {
    const { buttons, press, screen, cancel } = await harness();
    vi.advanceTimersByTime(FRAME * 3);
    const [old] = buttons();
    const shown = screen();
    core.setViewport({ ...VIEWPORT, priceMin: 25, priceMax: 95 });
    core.paint(DIRTY.VIEWPORT);
    const [moved] = buttons();
    expect(Math.abs(moved.y - old.y)).toBeGreaterThan(44);
    expect(shown.equals(screen())).toBe(true);
    press(moved.x + 8, moved.y + 9);
    expect(cancel).not.toHaveBeenCalled();
    press(old.x + 8, old.y + 9);
    expect(cancel).toHaveBeenCalledTimes(1);
  });
});
