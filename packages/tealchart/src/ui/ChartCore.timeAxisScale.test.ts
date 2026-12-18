// @vitest-environment jsdom

import type { Bar, Viewport } from '../types';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearChartStoreCache } from '../state/chartState';
import { TealchartRenderer } from '../TealchartRenderer';

function stubCanvas(): void {
  const noop = () => {};
  const ctx = {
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
    stroke: noop,
    fill: noop,
    fillRect: noop,
    clearRect: noop,
    strokeRect: noop,
    fillText: noop,
    measureText: (text: string) => ({ width: text.length * 7 }),
    setLineDash: noop,
    arc: noop,
    ellipse: noop,
    clip: noop,
    rect: noop,
    roundRect: noop,
    createLinearGradient: () => ({ addColorStop: noop }),
    getImageData: () => ({ data: new Uint8ClampedArray([0, 0, 0, 0]) }),
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    transform: noop,
    setTransform: noop,
    scale: noop,
    translate: noop,
    rotate: noop,
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  HTMLCanvasElement.prototype.getContext = (() => ctx) as any;
}

function makeBars(count: number): Bar[] {
  return Array.from({ length: count }, (_, i) => {
    const mid = 50_000 + Math.sin(i / 4) * 400 + i * 6;
    return { time: 1_000_000 + i * 60_000, open: mid - 20, high: mid + 60, low: mid - 70, close: mid + 25, volume: 1 };
  });
}

/** A press on the time axis under the candles drags their spacing (TEAL-849). */
describe('ChartCore time-axis scale drag', () => {
  const bars = makeBars(80);
  const width = 800;
  const height = 600;
  // The default time axis is the bottom 26 px.
  const timeAxisY = 590;

  let frames = new Map<number, FrameRequestCallback>();
  let nextFrameId = 1;
  function flushFrames(): void {
    while (frames.size > 0) {
      const pending = frames;
      frames = new Map();
      pending.forEach((cb) => cb(0));
    }
  }

  beforeEach(() => {
    stubCanvas();
    frames = new Map();
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      const id = nextFrameId++;
      frames.set(id, cb);
      return id;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
    vi.stubGlobal('devicePixelRatio', 1);
  });

  afterEach(() => {
    clearChartStoreCache();
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
  });

  async function createCore() {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const { ChartCore } = await import('./ChartCore');
    const onViewportChange = vi.fn();
    const onResetViewport = vi.fn();
    const core = new ChartCore({
      container,
      width,
      height,
      margins: { top: 0 },
      interval: '1',
      renderOptions: { showVolume: false },
      isAutoScale: () => false,
      onViewportChange,
      onResetViewport,
    });
    core.setBars(bars);
    core.setViewport(TealchartRenderer.calculateViewport(bars));
    flushFrames();
    return { core, container, onViewportChange, onResetViewport };
  }

  type Core = Awaited<ReturnType<typeof createCore>>['core'];

  const timeAt = (core: Core, x: number, viewport: Viewport = core.getViewport()!) =>
    core.getRenderer().publicXToTime(x, viewport);
  const range = (viewport: Viewport) => viewport.endTime - viewport.startTime;

  function press(container: HTMLElement, x: number): void {
    container
      .querySelector('canvas')!
      .dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: x, clientY: timeAxisY }));
    flushFrames();
  }

  function moveTo(x: number): void {
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: x, clientY: timeAxisY }));
    flushFrames();
  }

  function release(x: number): void {
    window.dispatchEvent(new MouseEvent('mouseup', { button: 0, clientX: x, clientY: timeAxisY }));
    flushFrames();
  }

  it.each([
    ['right compresses bars', 380, (before: number, after: number) => after > before],
    ['left stretches bars', 200, (before: number, after: number) => after < before],
  ] as const)(
    'a drag to the %s, keeping the newest edge and the time under the pointer',
    async (_name, toX, scaled) => {
      const { core, container, onViewportChange } = await createCore();
      const before = core.getViewport()!;
      const timeUnderPress = timeAt(core, 300);

      press(container, 300);
      moveTo(toX);

      const after = core.getViewport()!;
      expect(scaled(range(before), range(after))).toBe(true);
      expect(after.endTime).toBe(before.endTime);
      expect(timeAt(core, toX)).toBeCloseTo(timeUnderPress, 3);
      expect(onViewportChange).not.toHaveBeenCalled();

      release(toX);
      expect(onViewportChange).toHaveBeenLastCalledWith(after);
      core.dispose();
    },
  );

  it('shows ew-resize over the time axis and while dragging it', async () => {
    const { core, container } = await createCore();
    const chartContainer = container.firstElementChild as HTMLElement;

    chartContainer.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 300, clientY: timeAxisY }));
    flushFrames();
    expect(chartContainer.style.cursor).toBe('ew-resize');

    press(container, 300);
    moveTo(340);
    expect(chartContainer.style.cursor).toBe('ew-resize');

    release(340);
    chartContainer.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 300, clientY: 300 }));
    flushFrames();
    expect(chartContainer.style.cursor).toBe('crosshair');
    core.dispose();
  });

  it('resets the view on a double-click on the time axis, as the price axis does', async () => {
    const { core, container, onResetViewport } = await createCore();
    const initial = core.getViewport()!;

    press(container, 300);
    moveTo(380);
    release(380);
    expect(range(core.getViewport()!)).not.toBeCloseTo(range(initial), 3);

    for (let i = 0; i < 2; i++) {
      press(container, 300);
      release(300);
    }

    expect(onResetViewport).toHaveBeenCalledOnce();
    expect(core.getViewport()).toEqual(TealchartRenderer.calculateViewport(bars));
    core.dispose();
  });
});
