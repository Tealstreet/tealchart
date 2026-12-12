// @vitest-environment jsdom
import type { Canvas } from '@napi-rs/canvas';
import type Konva from 'konva';

import { createCanvas } from '@napi-rs/canvas';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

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

async function harness(kind: 'order' | 'position', brackets = false) {
  const container = document.createElement('div');
  document.body.append(container);
  const action = vi.fn();
  core = new ChartCore({ container, width: 390, height: 480, margins: { left: 8, top: 0, right: 76, bottom: 32 },
    renderOptions: { showVolume: false, upColor: '#00ff00' }, isAutoScale: () => false,
    onOrderCancel: action, onPositionClose: action });
  core.setBars(Array.from({ length: 30 }, (_, i) => ({ time: i * 3600000, open: 40, high: 80, low: 20, close: 60, volume: 1 })));
  core.setViewport({ startTime: 0, endTime: 30 * 3600000, priceMin: 0, priceMax: 100 });
  api = new TealchartApi('BTCUSD', '60');
  const line = kind === 'order' ? await api.createOrderLine() : await api.createPositionLine();
  if (kind === 'order') (line as Awaited<ReturnType<TealchartApi['createOrderLine']>>).setCancellable(true).onCancel(action).onMove(action);
  else (line as Awaited<ReturnType<TealchartApi['createPositionLine']>>).onClose(action);
  if (brackets) line.setBrackets({ takeProfit: 70, stopLoss: 30 }).onTPClick(action);
  line.setPrice(50).setText('Long').setQuantity('370').setLineLength(50).setLineColor('#0000ff');
  core.setOrderLines(getTealchartApiLineRenderSnapshot(api).orderLines);
  core.setPositionLines(getTealchartApiLineRenderSnapshot(api).positionLines);
  core.paint(DIRTY.FULL);
  const probe = core as unknown as { canvas: HTMLCanvasElement; seriesCanvas: HTMLCanvasElement; tradeLinesInFront: boolean;
    chartContainer: HTMLElement; stage: Konva.Stage; priceLineManager: { cachedLineGroups: Map<string, Konva.Group> } };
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
  return { action, probe, tap, mouse, touch, composite };
}

it.each(['order', 'position'] as const)('raises candles above %s labels and restores trades on a consumed tap', async (kind) => {
  const { action, probe, tap, composite } = await harness(kind);
  const normal = composite();
  expect(probe.tradeLinesInFront).toBe(true);
  tap(260, 100);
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
  const group = [...probe.priceLineManager.cachedLineGroups.values()][0];
  const refs = group.getAttr('contentRefs') as { buttonRects: Konva.Rect[]; segmentRects: Konva.Rect[] };
  const rect = refs.buttonRects[0].getClientRect({ skipStroke: true });
  const point = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  tap(point.x, point.y);
  expect(probe.tradeLinesInFront).toBe(true);
  expect(action).not.toHaveBeenCalled();
  expect(composite()).toEqual(normal);
  tap(point.x, point.y);
  expect(action).toHaveBeenCalledTimes(1);
});

it('raises a bare trade line without adding an order action or a label context-menu target', async () => {
  const { action, probe, tap } = await harness('order');
  tap(260, 100);
  const group = [...probe.priceLineManager.cachedLineGroups.values()][0];
  const y = group.getAttr('lineY') as number;
  tap(290, y);
  expect(probe.tradeLinesInFront).toBe(true);
  expect(action).not.toHaveBeenCalled();
});

it('raises candles from empty plot space left of the label inset', async () => {
  const { probe, tap } = await harness('order');
  tap(20, 100);
  expect(probe.tradeLinesInFront).toBe(false);
});

it('raises candles from a touch in the lower main plot', async () => {
  const { probe, touch } = await harness('order');
  touch('touchstart', 260, 380);
  touch('touchend', 260, 380);
  expect(probe.tradeLinesInFront).toBe(false);
});

it.each(['mouse', 'touch'] as const)('raises a stationary editable order-label %s press and retires its eager drag', async (source) => {
  const { probe, tap, touch, action } = await harness('order');
  tap(260, 100);
  const group = [...probe.priceLineManager.cachedLineGroups.values()][0];
  const refs = group.getAttr('contentRefs') as { segmentRects: Konva.Rect[] };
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
  const { probe, tap, action } = await harness('order', true);
  tap(260, 100);
  const group = [...probe.priceLineManager.cachedLineGroups.values()].find((candidate) =>
    (candidate.getAttr('contentRefs') as { buttonRects?: Konva.Rect[] } | undefined)?.buttonRects?.length === 3)!;
  const refs = group.getAttr('contentRefs') as { buttonRects: Konva.Rect[] };
  const rect = refs.buttonRects[1].getClientRect({ skipStroke: true });
  tap(rect.x + rect.width / 2, rect.y + rect.height / 2);
  expect(probe.tradeLinesInFront).toBe(true);
  expect((probe.priceLineManager as unknown as { isDragging(): boolean }).isDragging()).toBe(false);
  expect(action).not.toHaveBeenCalled();
});
