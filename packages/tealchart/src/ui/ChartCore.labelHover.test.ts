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

async function harness({ prices = [50], editable = true, brackets = false }: { prices?: number[]; editable?: boolean; brackets?: boolean } = {}) {
  const container = document.createElement('div');
  document.body.append(container);
  const cancel = vi.fn();
  core = new ChartCore({ container, width: 600, height: 480, margins: { left: 8, top: 0, right: 76, bottom: 32 },
    renderOptions: { showVolume: false, pricePrecision: 0.01 }, isAutoScale: () => false, onOrderCancel: cancel });
  const bars = (close: number) =>
    Array.from({ length: 30 }, (_, i) => ({ time: i * HOUR, open: 40, high: 80, low: 20, close: i === 29 ? close : 60, volume: 1 }));
  core.setBars(bars(60));
  core.setViewport(VIEWPORT);
  api = new TealchartApi('BTCUSD', '60');
  for (const price of prices) {
    const order = await api.createOrderLine();
    if (editable) order.onMove(vi.fn());
    if (brackets) order.setBrackets({ takeProfit: 70, stopLoss: 30 }).onTPClick(vi.fn());
    order.setCancellable(true).onCancel(cancel).setPrice(price).setText('Limit').setQuantity('0.044 BTC').setLineLength(50);
  }
  core.setOrderLines(getTealchartApiLineRenderSnapshot(api).orderLines);
  core.setPriceLines([lastTrade(60)]);
  core.paint(DIRTY.FULL);
  vi.advanceTimersByTime(FRAME * 4);

  const probe = core as unknown as {
    crosshair: { visible: boolean };
    priceLineManager: { cachedLineGroups: Map<string, Konva.Group> };
    _drawJailbreakTooltips(): void;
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
    return { visible: probe.crosshair.visible, tooltips: tooltip.mock.calls.length };
  };
  const boxes = () => [...probe.priceLineManager.cachedLineGroups.values()].flatMap((group) => {
    const refs = group.getAttr('contentRefs') as { segmentRects?: Konva.Rect[]; buttonRects?: Konva.Rect[] } | undefined;
    if (!refs?.segmentRects?.length) return [];
    const rects = [...refs.segmentRects, ...(refs.buttonRects ?? [])].map((rect) => rect.getClientRect({ skipStroke: true }));
    return [{ x0: Math.min(...rects.map((r) => r.x)), x1: Math.max(...rects.map((r) => r.x + r.width)),
      y0: Math.min(...rects.map((r) => r.y)), y1: Math.max(...rects.map((r) => r.y + r.height)) }];
  });
  const press = (x: number, y: number) => {
    target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }));
  };
  /** Every point of the labels, in small steps across: the moves that show the crosshair or draw a tooltip. */
  const flashes = ({ step = 1, withTick = false } = {}) => {
    const shown: string[] = [];
    for (const box of boxes())
      for (let y = Math.ceil(box.y0) + 1; y < box.y1 - 1; y += 4)
        for (let x = Math.ceil(box.x0) + 1; x < box.x1 - 1; x += step) {
          const frame = moveTo(x, y, { withTick });
          if (frame.visible || frame.tooltips) shown.push(`${x},${y}`);
        }
    return shown;
  };
  return { moveTo, boxes, flashes, paintTick, press, cancel };
}

// TEAL-1007: the mouse tooltip and crosshair flashed over an order label on small moves.
describe('hovering a trade label', () => {
  const HIDDEN = { visible: false, tooltips: 0 };
  const SHOWN = { visible: true, tooltips: 1 };
  const EMPTY = { x: 120, y: 330 };

  it.each([1, 2])('keeps the crosshair hidden while ticks rebuild the lines, over %i label(s)', async (count) => {
    const { flashes } = await harness({ prices: [50, 53].slice(0, count) });
    expect(flashes({ step: 5, withTick: true })).toEqual([]);
  });

  it('keeps it hidden across the gaps beside the TP/SL chips', async () => {
    const { flashes } = await harness({ prices: [50, 53], brackets: true });
    expect(flashes()).toEqual([]);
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
    const { moveTo, boxes } = await harness();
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
    const { moveTo, boxes } = await harness();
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

  it('gives a press on the ✕ to the order in the frame its line moved', async () => {
    const { moveTo, boxes, press, cancel } = await harness();
    const before = boxes()[0];
    moveTo(EMPTY.x, EMPTY.y);
    const rebuild = vi.spyOn((core as unknown as { priceLineManager: { render(): void } }).priceLineManager, 'render');
    core.setViewport({ ...VIEWPORT, priceMin: 25, priceMax: 95 });
    core.paint(DIRTY.VIEWPORT);
    expect(rebuild).not.toHaveBeenCalled();
    const after = boxes()[0];
    expect(after.y0 - before.y1).toBeGreaterThan(44);
    press(after.x1 - 8, (after.y0 + after.y1) / 2);
    expect(cancel).toHaveBeenCalledTimes(1);
  });
});
