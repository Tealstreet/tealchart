// @vitest-environment jsdom
import type { Canvas } from '@napi-rs/canvas';
import type Konva from 'konva';

import { createCanvas } from '@napi-rs/canvas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createUserDrawingState } from '../drawings/input';
import { DIRTY } from '../rendering/RenderScheduler';
import { clearChartStoreCache } from '../state/chartState';
import { getTealchartApiLineRenderSnapshot, TealchartApi } from '../TealchartApi';
import { ChartCore } from './ChartCore';

// TEAL-690 (PLOT_INPUT_LAYERS.md, drags): a press is owned by the layer the drag resolver picks, so
// a press on a trade label never pans the chart, and a press where the reset button would appear
// belongs to whatever is under it until the button is shown.

const HOUR = 3_600_000;
const VIEWPORT = { startTime: 0, endTime: 30 * HOUR, priceMin: 0, priceMax: 100 };
const WIDTH = 390;
const HEIGHT = 480;
const MARGINS = { left: 8, top: 0, right: 76, bottom: 32 };
let backing: WeakMap<HTMLCanvasElement, Canvas>;
let core: ChartCore | null = null;
let api: TealchartApi | null = null;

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
  core = null;
  api = null;
  clearChartStoreCache();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A chart with one position, or one order whose label cannot be dragged (no `onMove`), clear of the candles. */
async function mountChart(kind: 'order' | 'position' = 'order') {
  const container = document.createElement('div');
  document.body.append(container);
  const cancel = vi.fn();
  const onMouseDown = vi.fn();
  const onMouseUp = vi.fn();
  const editStart = vi.fn(() => true);
  const editMove = vi.fn(() => true);
  core = new ChartCore({
    container,
    width: WIDTH,
    height: HEIGHT,
    margins: MARGINS,
    renderOptions: { showVolume: false },
    isAutoScale: () => false,
    onOrderCancel: cancel,
    onMouseDown,
    onMouseUp,
    onUserDrawingEditStart: editStart,
    onUserDrawingEditMove: editMove,
  });
  core.setBars(Array.from({ length: 30 }, (_, i) => ({ time: i * HOUR, open: 40, high: 60, low: 30, close: 50, volume: 1 })));
  core.setViewport(VIEWPORT);
  api = new TealchartApi('BTCUSD', '60');
  if (kind === 'order') {
    const line = await api.createOrderLine();
    line.setCancellable(true).onCancel(cancel).setPrice(90).setText('Long').setQuantity('370').setLineLength(50);
    core.setOrderLines(getTealchartApiLineRenderSnapshot(api).orderLines);
  } else {
    const line = await api.createPositionLine();
    line.onClose(cancel).setPrice(90).setText('Long').setQuantity('370').setLineLength(50);
    core.setPositionLines(getTealchartApiLineRenderSnapshot(api).positionLines);
  }
  core.paint(DIRTY.FULL);
  const probe = core as unknown as {
    stage: Konva.Stage;
    priceLineManager: { cachedLineGroups: Map<string, Konva.Group> };
    resetButton: HTMLButtonElement;
  };
  probe.stage.getLayers().forEach((layer) => layer.draw());
  const group = [...probe.priceLineManager.cachedLineGroups.values()][0];
  const label = group.getAttr('contentRefs') as { bodyRect?: Konva.Rect; buttonRects: Konva.Rect[] };
  const cancelRect = label.buttonRects[0].getClientRect({ skipStroke: true });
  const target = container.querySelector('.konvajs-content')!;
  const mouse = (type: string, at: { x: number; y: number }, on: Element = target) => {
    on.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: at.x, clientY: at.y, button: 0 }));
    vi.advanceTimersByTime(20);
  };
  const drag = (from: { x: number; y: number }, by: number) => {
    mouse('mousedown', from);
    for (let step = 1; step <= 4; step += 1) {
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: from.x + (by * step) / 4, clientY: from.y }));
      vi.advanceTimersByTime(20);
    }
    window.dispatchEvent(new MouseEvent('mouseup', { clientX: from.x + by, clientY: from.y, button: 0 }));
    vi.advanceTimersByTime(20);
  };
  const click = (at: { x: number; y: number }) => {
    mouse('mousedown', at);
    mouse('mouseup', at);
  };
  return { core, container, editStart, editMove, onMouseDown, onMouseUp, click, cancel, cancelRect, probe, mouse, drag };
}

describe('web plot drags (TEAL-690)', () => {
  it('a canvas touch tap reveals the reset button', async () => {
    const { core, probe } = await mountChart();
    const at = { x: WIDTH / 2, y: HEIGHT - MARGINS.bottom - 30 };
    const touch = { identifier: 1, clientX: at.x, clientY: at.y } as Touch;
    const target = probe.stage.container();
    target.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [touch], changedTouches: [touch] }));
    target.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [], changedTouches: [touch] }));
    expect(probe.resetButton.style.opacity).toBe('1');
    expect(core.getViewport()).toEqual(VIEWPORT);
  });

  it('hides reset on leave during a drag that ends outside the chart', async () => {
    const { container, probe, mouse } = await mountChart();
    const at = { x: WIDTH / 2, y: HEIGHT - MARGINS.bottom - 30 };
    mouse('mousemove', at);
    expect(probe.resetButton.style.opacity).toBe('1');
    mouse('mousedown', at);
    container.firstElementChild!.dispatchEvent(new MouseEvent('mouseleave', { clientX: -20, clientY: -20 }));
    window.dispatchEvent(new MouseEvent('mouseup', { clientX: -20, clientY: -20, button: 0 }));
    vi.advanceTimersByTime(20);
    expect(probe.resetButton.style.opacity).toBe('0');
  });

  it('a press on a label that cannot be dragged never pans the chart', async () => {
    const { core, cancel, cancelRect, drag } = await mountChart();
    // The label's text, left of its controls: a passive piece of the label, not a Konva control.
    const labelText = { x: cancelRect.x - 30, y: cancelRect.y + cancelRect.height / 2 };
    drag(labelText, 60);
    expect(core.getViewport()).toEqual(VIEWPORT);
    expect(cancel).not.toHaveBeenCalled();
  });

  // TEAL-1434: a host takes a reported press for a click on the chart itself.
  // An alert is an order line without `onMove`.
  it.each(['order', 'position'] as const)("reports no click on the chart for a click on the %s label, but one for its line", async (kind) => {
    const { click, cancelRect, onMouseDown, onMouseUp } = await mountChart(kind);
    const y = cancelRect.y + cancelRect.height / 2;
    click({ x: cancelRect.x - 30, y });
    click({ x: cancelRect.x - 8, y });
    expect(onMouseDown).not.toHaveBeenCalled();
    expect(onMouseUp).not.toHaveBeenCalled();
    click({ x: cancelRect.x + cancelRect.width + 40, y });
    expect(onMouseDown).toHaveBeenCalledOnce();
    expect(onMouseUp).toHaveBeenCalledOnce();
    click({ x: 150, y: 400 });
    expect(onMouseDown).toHaveBeenCalledTimes(2);
    expect(onMouseUp).toHaveBeenCalledTimes(2);
  });

  // The drawing here is one that takes every press it is asked about, as a line at the entry price would.
  it.each(['touch', 'pen'])('leaves a %s press on a label to it with a drawing underneath, and drags the drawing beside it', async (pointerType) => {
    const { core, cancelRect, probe, editStart, editMove, onMouseDown, onMouseUp } = await mountChart('position');
    core.setUserDrawingState(createUserDrawingState({ activeTool: 'select' }));
    const y = cancelRect.y + cancelRect.height / 2;
    const pointer = (type: string, on: EventTarget, x: number) =>
      on.dispatchEvent(
        Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }), {
          pointerId: 1,
          pointerType,
          pressure: 0.5,
        }),
      );
    const press = (x: number, by: number) => {
      pointer('pointerdown', probe.stage.content, x);
      pointer('pointermove', window, x + by);
      vi.advanceTimersByTime(20);
      pointer('pointerup', window, x + by);
    };
    press(cancelRect.x - 30, 0);
    press(cancelRect.x - 30, 40);
    for (const callback of [editStart, onMouseDown, onMouseUp]) expect(callback).not.toHaveBeenCalled();
    press(cancelRect.x + cancelRect.width + 20, 40);
    expect(editStart).toHaveBeenCalledOnce();
    expect(editMove).toHaveBeenCalled();
  });

  it('the same drag on empty canvas pans, as the control', async () => {
    const { core, drag } = await mountChart();
    drag({ x: 150, y: 400 }, 60);
    expect(core.getViewport()!.startTime).toBeLessThan(VIEWPORT.startTime);
  });

  it('a press where the reset button is hidden belongs to the chart under it', async () => {
    const { core, container, drag } = await mountChart();
    // Nothing above the plot takes pointer events while the button is hidden. Its old hover zone
    // (z-index 9) did, and took the presses meant for the labels and candles under it.
    const overPlot = [...container.querySelectorAll<HTMLElement>('*')].filter(
      (element) => Number(element.style.zIndex) > 3 && element.style.pointerEvents !== 'none',
    );
    expect(overPlot).toEqual([]);
    // The button's centre, 30 px above the plot bottom.
    drag({ x: WIDTH / 2, y: HEIGHT - MARGINS.bottom - 30 }, 60);
    expect(core.getViewport()!.startTime).toBeLessThan(VIEWPORT.startTime);
  });

  it('hover near the reset button shows it, and the pointer leaving the chart hides it', async () => {
    const { container, probe, mouse } = await mountChart();
    const centre = { x: WIDTH / 2, y: HEIGHT - MARGINS.bottom - 30 };
    mouse('mousemove', { x: centre.x, y: centre.y - 120 });
    expect(probe.resetButton.style.opacity).toBe('0');
    mouse('mousemove', { x: centre.x + 40, y: centre.y });
    expect(probe.resetButton.style.opacity).toBe('1');
    expect(probe.resetButton.style.pointerEvents).toBe('auto');
    container.querySelector('.konvajs-content')!.dispatchEvent(new MouseEvent('mouseleave', { clientX: -1, clientY: -1 }));
    container.firstElementChild!.dispatchEvent(new MouseEvent('mouseleave', { clientX: -1, clientY: -1 }));
    vi.advanceTimersByTime(20);
    expect(probe.resetButton.style.opacity).toBe('0');
    expect(probe.resetButton.style.pointerEvents).toBe('none');
  });

  it('a press on the shown reset button is its own, never a pan', async () => {
    const { core, probe, mouse } = await mountChart();
    const centre = { x: WIDTH / 2, y: HEIGHT - MARGINS.bottom - 30 };
    mouse('mousemove', centre);
    core.setViewport({ ...VIEWPORT, startTime: 2 * HOUR });
    mouse('mousedown', centre, probe.resetButton);
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: centre.x + 60, clientY: centre.y }));
    vi.advanceTimersByTime(20);
    window.dispatchEvent(new MouseEvent('mouseup', { clientX: centre.x + 60, clientY: centre.y, button: 0 }));
    vi.advanceTimersByTime(20);
    expect(core.getViewport()!.startTime).toBe(2 * HOUR);
  });
});
