// @vitest-environment jsdom
import type { Canvas } from '@napi-rs/canvas';
import type Konva from 'konva';

import { createCanvas } from '@napi-rs/canvas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DIRTY } from '../rendering/RenderScheduler';
import { clearChartStoreCache } from '../state/chartState';
import { getTealchartApiLineRenderSnapshot, TealchartApi } from '../TealchartApi';
import { ChartCore } from './ChartCore';

let core: ChartCore;
let api: TealchartApi;
let backing: WeakMap<HTMLCanvasElement, Canvas>;

beforeEach(() => {
  vi.useFakeTimers();
  backing = new WeakMap();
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
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => window.setTimeout(() => cb(0), 16));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => window.clearTimeout(id));
  vi.stubGlobal('devicePixelRatio', 1);
});

afterEach(() => {
  core?.dispose();
  api?.dispose();
  clearChartStoreCache();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const HOUR = 3600000;
const VIEWPORT = { startTime: 0, endTime: 30 * HOUR, priceMin: 0, priceMax: 100 };
// Every candle spans 20-80 (y 89-358): a line at 90 has no candle under it, one at 50 crosses them.
const CLEAR_OF_CANDLES = 90;

async function harness(kind: 'order' | 'position', { brackets = false, linePrice = 50 } = {}) {
  const container = document.createElement('div');
  document.body.append(container);
  const action = vi.fn();
  core = new ChartCore({ container, width: 390, height: 480, margins: { left: 8, top: 0, right: 76, bottom: 32 },
    renderOptions: { showVolume: false, upColor: '#00ff00' }, isAutoScale: () => false,
    onOrderCancel: action, onPositionClose: action });
  core.setBars(Array.from({ length: 30 }, (_, i) => ({ time: i * HOUR, open: 40, high: 80, low: 20, close: 60, volume: 1 })));
  core.setViewport(VIEWPORT);
  api = new TealchartApi('BTCUSD', '60');
  const line = kind === 'order' ? await api.createOrderLine() : await api.createPositionLine();
  if (kind === 'order') (line as Awaited<ReturnType<TealchartApi['createOrderLine']>>).setCancellable(true).onCancel(action).onMove(action);
  else (line as Awaited<ReturnType<TealchartApi['createPositionLine']>>).onClose(action);
  if (brackets) line.setBrackets({ takeProfit: 70, stopLoss: 30 }).onTPClick(action);
  line.setPrice(linePrice).setText('Long').setQuantity('370').setLineLength(50).setLineColor('#0000ff');
  core.setOrderLines(getTealchartApiLineRenderSnapshot(api).orderLines);
  core.setPositionLines(getTealchartApiLineRenderSnapshot(api).positionLines);
  core.paint(DIRTY.FULL);
  const probe = core as unknown as { canvas: HTMLCanvasElement; seriesCanvas: HTMLCanvasElement; tradeLinesInFront: boolean;
    chartContainer: HTMLElement; stage: Konva.Stage; priceLineManager: { cachedLineGroups: Map<string, Konva.Group> };
    renderer: { publicTimeToX(time: number, viewport: typeof VIEWPORT): number } };
  const target = container.querySelector('.konvajs-content')!;
  const mouse = (type: string, x: number, y: number, button = 0) => {
    target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button }));
    vi.advanceTimersByTime(20);
  };
  const tap = (x: number, y: number) => { mouse('mousedown', x, y); mouse('mouseup', x, y); };
  const composite = () => {
    core.paint(DIRTY.FULL);
    probe.stage.getLayers().forEach((layer) => layer.draw());
    const canvas = createCanvas(390, 480);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(backing.get(probe.canvas)!, 0, 0);
    for (const layer of probe.stage.getLayers()) ctx.drawImage(backing.get(layer.getCanvas()._canvas)!, 0, 0);
    ctx.drawImage(backing.get(probe.seriesCanvas)!, 0, 0);
    return ctx.getImageData(0, 0, 390, 480).data;
  };
  const touch = (type: string, x: number, y: number) => {
    const point = { identifier: 1, clientX: x, clientY: y };
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperties(event, { touches: { value: type === 'touchend' ? [] : [point] },
      changedTouches: { value: [point] } });
    target.dispatchEvent(event);
    vi.advanceTimersByTime(20);
  };
  const candleX = (index: number) => probe.renderer.publicTimeToX(index * HOUR, VIEWPORT);
  // Bar 20's column: inside its wick range, and below its low where nothing is drawn.
  const onCandle = { x: candleX(20), y: 100 };
  const emptyPlot = { x: candleX(20), y: 380 };
  const labelGroup = () => [...probe.priceLineManager.cachedLineGroups.values()][0];
  const actionButton = () => {
    const refs = labelGroup().getAttr('contentRefs') as { buttonRects: Konva.Rect[] };
    return refs.buttonRects[0].getClientRect({ skipStroke: true });
  };
  return { action, probe, tap, mouse, touch, composite, candleX, onCandle, emptyPlot, labelGroup, actionButton };
}

describe('rule 1: empty canvas changes nothing', () => {
  it.each(['mouse', 'touch'] as const)('keeps trades in front on a %s tap below the candles', async (source) => {
    const { probe, tap, touch, emptyPlot } = await harness('order', { linePrice: CLEAR_OF_CANDLES });
    if (source === 'mouse') tap(emptyPlot.x, emptyPlot.y);
    else { touch('touchstart', emptyPlot.x, emptyPlot.y); touch('touchend', emptyPlot.x, emptyPlot.y); }
    expect(probe.tradeLinesInFront).toBe(true);
  });

  it('keeps raised candles on top', async () => {
    const { probe, tap, onCandle, emptyPlot } = await harness('order', { linePrice: CLEAR_OF_CANDLES });
    tap(onCandle.x, onCandle.y);
    expect(probe.tradeLinesInFront).toBe(false);
    tap(emptyPlot.x, emptyPlot.y);
    expect(probe.tradeLinesInFront).toBe(false);
  });

  it('does not treat the gap between two candles as a candle', async () => {
    const { probe, tap, candleX, onCandle } = await harness('order', { linePrice: CLEAR_OF_CANDLES });
    tap((candleX(20) + candleX(21)) / 2, onCandle.y);
    expect(probe.tradeLinesInFront).toBe(true);
  });
});

describe('rule 2: a candle alone raises candles', () => {
  it.each(['order', 'position'] as const)('paints candles above %s labels and keeps them there', async (kind) => {
    const { probe, tap, composite, onCandle } = await harness(kind);
    const normal = composite();
    expect(probe.tradeLinesInFront).toBe(true);
    tap(onCandle.x, onCandle.y);
    expect(probe.tradeLinesInFront).toBe(false);
    const raised = composite();
    const changed: number[] = [];
    for (let y = 218; y < 230; y++) for (let x = 70; x < 280; x++) {
      const index = (y * 390 + x) * 4;
      if (raised[index] === 0 && raised[index + 1] === 255 && raised[index + 2] === 0 && normal[index + 1] !== 255)
        changed.push(index);
    }
    expect(changed.length).toBeGreaterThan(0);
    // Hover and live repaint cannot undo the user's layer selection.
    core.paint(DIRTY.FULL);
    expect(probe.tradeLinesInFront).toBe(false);
  });

  it('raises candles from a candle left of the label inset', async () => {
    const { probe, tap, candleX } = await harness('order', { linePrice: CLEAR_OF_CANDLES });
    tap(candleX(1), 100);
    expect(probe.tradeLinesInFront).toBe(false);
  });

  it('raises candles from a touch on a candle', async () => {
    const { probe, touch, onCandle } = await harness('order', { linePrice: CLEAR_OF_CANDLES });
    touch('touchstart', onCandle.x, 340);
    touch('touchend', onCandle.x, 340);
    expect(probe.tradeLinesInFront).toBe(false);
  });
});

describe('rule 3: a label alone raises labels', () => {
  it.each(['order', 'position'] as const)('restores %s labels on a consumed tap, then acts on the next', async (kind) => {
    const { action, probe, tap, composite, onCandle, actionButton } = await harness(kind, { linePrice: CLEAR_OF_CANDLES });
    const normal = composite();
    tap(onCandle.x, onCandle.y);
    expect(probe.tradeLinesInFront).toBe(false);
    const rect = actionButton();
    const point = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    tap(point.x, point.y);
    expect(probe.tradeLinesInFront).toBe(true);
    expect(action).not.toHaveBeenCalled();
    expect(composite()).toEqual(normal);
    tap(point.x, point.y);
    expect(action).toHaveBeenCalledTimes(1);
  });

  it('raises a bare trade line without adding an order action or a label context-menu target', async () => {
    const { action, probe, tap, onCandle, labelGroup } = await harness('order', { linePrice: CLEAR_OF_CANDLES });
    tap(onCandle.x, onCandle.y);
    tap(290, labelGroup().getAttr('lineY') as number);
    expect(probe.tradeLinesInFront).toBe(true);
    expect(action).not.toHaveBeenCalled();
  });

  it.each(['mouse', 'touch'] as const)('raises a stationary editable order-label %s press and retires its eager drag', async (source) => {
    const { probe, tap, touch, action, onCandle, labelGroup } = await harness('order', { linePrice: CLEAR_OF_CANDLES });
    tap(onCandle.x, onCandle.y);
    const refs = labelGroup().getAttr('contentRefs') as { segmentRects: Konva.Rect[] };
    const rect = refs.segmentRects[0].getClientRect({ skipStroke: true });
    const x = rect.x + rect.width / 2;
    const y = rect.y + rect.height / 2;
    if (source === 'mouse') tap(x, y);
    else { touch('touchstart', x, y); touch('touchend', x, y); }
    expect(probe.tradeLinesInFront).toBe(true);
    expect((probe.priceLineManager as unknown as { isDragging(): boolean }).isDragging()).toBe(false);
    expect(action).not.toHaveBeenCalled();
  });

  it('raises an editable TP/SL chip without invoking its click or leaving a drag active', async () => {
    const { probe, tap, action, onCandle } = await harness('order', { brackets: true, linePrice: CLEAR_OF_CANDLES });
    tap(onCandle.x, onCandle.y);
    const group = [...probe.priceLineManager.cachedLineGroups.values()].find((candidate) =>
      (candidate.getAttr('contentRefs') as { buttonRects?: Konva.Rect[] } | undefined)?.buttonRects?.length === 3)!;
    const refs = group.getAttr('contentRefs') as { buttonRects: Konva.Rect[] };
    const rect = refs.buttonRects[1].getClientRect({ skipStroke: true });
    tap(rect.x + rect.width / 2, rect.y + rect.height / 2);
    expect(probe.tradeLinesInFront).toBe(true);
    expect((probe.priceLineManager as unknown as { isDragging(): boolean }).isDragging()).toBe(false);
    expect(action).not.toHaveBeenCalled();
  });
});

describe('rule 4: a label over a candle keeps the order', () => {
  // The action button's centre row, at the candle centre inside it: label and candle both.
  const overlap = (candleX: (index: number) => number, rect: { x: number; y: number; width: number; height: number }) => {
    const index = Array.from({ length: 30 }, (_, i) => i).find((i) => candleX(i) > rect.x + 1 && candleX(i) < rect.x + rect.width - 1)!;
    return { x: candleX(index), y: rect.y + rect.height / 2 };
  };

  it.each(['order', 'position'] as const)('gives the tap to %s labels on top', async (kind) => {
    const { action, probe, tap, composite, candleX, actionButton } = await harness(kind);
    composite();
    const point = overlap(candleX, actionButton());
    tap(point.x, point.y);
    expect(probe.tradeLinesInFront).toBe(true);
    expect(action).toHaveBeenCalledTimes(1);
  });

  it.each(['order', 'position'] as const)('gives the tap to candles on top of %s labels', async (kind) => {
    const { action, probe, tap, composite, candleX, onCandle, actionButton } = await harness(kind);
    const point = overlap(candleX, actionButton());
    tap(onCandle.x, onCandle.y);
    composite();
    tap(point.x, point.y);
    expect(probe.tradeLinesInFront).toBe(false);
    expect(action).not.toHaveBeenCalled();
    expect((probe.priceLineManager as unknown as { isDragging(): boolean }).isDragging()).toBe(false);
  });
});
