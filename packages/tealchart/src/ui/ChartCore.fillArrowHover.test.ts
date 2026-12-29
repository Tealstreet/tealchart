// @vitest-environment jsdom
import type { Canvas } from '@napi-rs/canvas';
import type Konva from 'konva';

import { createCanvas } from '@napi-rs/canvas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DIRTY } from '../rendering/RenderScheduler';
import { clearChartStoreCache } from '../state/chartState';
import { getTealchartApiLineRenderSnapshot, TealchartApi } from '../TealchartApi';
import { ChartCore } from './ChartCore';

const HOUR = 3600000;
const FRAME = 16;
const VIEWPORT = { startTime: 0, endTime: 30 * HOUR, priceMin: 0, priceMax: 100 };

let core: ChartCore;
let api: TealchartApi;
let texts: string[];

beforeEach(() => {
  vi.useFakeTimers();
  texts = [];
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
    if (!backing.has(this)) {
      const canvas = createCanvas(this.width || 1, this.height || 1);
      backing.set(this, canvas);
      const context = canvas.getContext('2d');
      const fillText = context.fillText.bind(context);
      context.fillText = (text, x, y, maxWidth) => {
        texts.push(text);
        fillText(text, x, y, maxWidth);
      };
    }
    return backing.get(this)!.getContext('2d') as unknown as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement['getContext']);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => window.setTimeout(() => cb(0), FRAME));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => window.clearTimeout(id));
  vi.stubGlobal('devicePixelRatio', 1);
});

afterEach(() => {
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

/** Two orders filled `hours` into the chart at price 50, with an order line on the same price. */
async function harness(hours: number, candleHigh = 80) {
  const container = document.createElement('div');
  document.body.append(container);
  core = new ChartCore({ container, width: 600, height: 480, margins: { left: 8, top: 0, right: 76, bottom: 32 },
    renderOptions: { showVolume: false, pricePrecision: 0.01 }, isAutoScale: () => false, onOrderCancel: vi.fn() });
  core.setBars(Array.from({ length: 30 }, (_, i) => ({ time: i * HOUR, open: 40, high: candleHigh, low: 20, close: 40, volume: 1 })));
  core.setViewport(VIEWPORT);
  api = new TealchartApi('BTCUSD', '60');
  const order = await api.createOrderLine();
  order.setCancellable(true).onCancel(vi.fn()).setPrice(50).setText('Limit').setQuantity('0.044 BTC').setLineLength(50);
  // Seconds, and past the point where the renderer reads a time as milliseconds.
  const time = hours * 3600;
  await api.createMultipointShape([{ time, price: 50 }], {
    shape: 'icon',
    overrides: { size: 22, icon: 0xf0d8, color: 'green' },
    fill: { orderCount: 2, totalQty: 3, firstTime: time, lastTime: time + 60, makerQty: 0, takerQty: 3 },
  });
  const lines = getTealchartApiLineRenderSnapshot(api);
  core.setOrderLines(lines.orderLines);
  core.setExecutionLines(lines.executionLines);
  core.paint(DIRTY.FULL);
  vi.advanceTimersByTime(FRAME * 4);
  const probe = core as unknown as {
    crosshair: { x: number };
    renderer: { publicTimeToX(time: number, viewport: typeof VIEWPORT): number };
    priceLineManager: { cachedLineGroups: Map<string, Konva.Group> };
  };
  const target = container.querySelector('.konvajs-content')!;
  const hover = (x: number, y: number) => {
    texts.length = 0;
    target.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, clientX: x, clientY: y }));
    vi.advanceTimersByTime(FRAME * 2);
    return texts.filter((text) => /orders|^Avg|^Size|^Taker/.test(text));
  };
  const [group] = [...probe.priceLineManager.cachedLineGroups.values()];
  const { segmentRects } = group.getAttr('contentRefs') as { segmentRects: Konva.Rect[] };
  const label = segmentRects[0].getClientRect({ skipStroke: true });
  return { hover, label, probe, arrow: { x: probe.renderer.publicTimeToX(hours * HOUR, VIEWPORT), y: label.y + label.height / 2 } };
}

const TOOLTIP = ['Buy · 2 orders', 'Avg 50.00', 'Size 3.00', 'Taker'];

describe('hovering a fill arrow', () => {
  it('shows the orders behind it while the pointer is on it, at its own time between two bars', async () => {
    // TEAL-1393: a candle now hides the tooltip like a label, so this arrow sits above the candles.
    const { hover, arrow, probe } = await harness(5.3, 42);
    expect(hover(arrow.x, arrow.y)).toEqual(TOOLTIP);
    // Still on the arrow, though the crosshair has snapped to a bar beyond it.
    expect(hover(arrow.x + 9, arrow.y)).toEqual(TOOLTIP);
    expect(Math.abs(probe.crosshair.x - arrow.x)).toBeGreaterThan(13);
    // The base corner of the 22px arrow.
    expect(hover(arrow.x + 10, arrow.y + 6)).toEqual(TOOLTIP);
    expect(hover(arrow.x + 40, arrow.y)).toEqual([]);
    expect(hover(arrow.x, arrow.y - 40)).toEqual([]);
    expect(hover(arrow.x, arrow.y)).toEqual(TOOLTIP);
  });

  // TEAL-1393: with an order on the chart a candle takes the click, and every tooltip stands down there.
  it('stays hidden where a candle under the arrow takes the click, and shows once nothing can be re-ordered', async () => {
    const { hover, arrow } = await harness(5);
    expect(hover(arrow.x, arrow.y)).toEqual([]);
    core.setOrderLines([]);
    core.paint(DIRTY.FULL);
    vi.advanceTimersByTime(FRAME * 4);
    expect(hover(arrow.x, arrow.y)).toEqual(TOOLTIP);
  });

  it('paints the count with the chart, not only on hover', async () => {
    await harness(5);
    expect(texts).toContain('2');
  });

  // TEAL-1007: an order label owns the pointer, and nothing may flash over it.
  it('stays hidden where an order label covers the arrow', async () => {
    const { label, probe } = await harness(5);
    const hours = VIEWPORT.endTime / HOUR * ((label.x + label.width / 2 - probe.renderer.publicTimeToX(0, VIEWPORT)) /
      (probe.renderer.publicTimeToX(VIEWPORT.endTime, VIEWPORT) - probe.renderer.publicTimeToX(0, VIEWPORT)));
    core.dispose();
    api.dispose();
    const covered = await harness(hours);
    for (let x = Math.ceil(covered.label.x) + 1; x < covered.label.x + covered.label.width - 1; x++)
      expect([x, covered.hover(x, covered.arrow.y)]).toEqual([x, []]);
    // The arrow really is under the middle of the label.
    expect(covered.arrow.x).toBeCloseTo(label.x + label.width / 2, 0);
  });
});
