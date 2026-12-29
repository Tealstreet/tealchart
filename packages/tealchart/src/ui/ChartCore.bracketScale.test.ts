// @vitest-environment jsdom
import type { Canvas } from '@napi-rs/canvas';
import type { BracketScaleConfig } from '../interaction/bracketScale';
import type { BracketScaleOverlay } from '../interaction/BracketScaleOverlay';
import type { BracketDragPreviewState } from '../rendering/bracketDragPreview';
import type { FullPositionLineAdapter } from '../types';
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
const CONFIG: BracketScaleConfig = { size: 1, lotSize: 0.01, tickSize: 0.5, minSize: 0.01 };

let core: ChartCore;
let api: TealchartApi;

beforeEach(() => {
  vi.useFakeTimers();
  const backing = new WeakMap<HTMLCanvasElement, Canvas>();
  for (const dimension of ['width', 'height'] as const) {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, dimension)!;
    vi.spyOn(HTMLCanvasElement.prototype, dimension, 'set').mockImplementation(function (
      this: HTMLCanvasElement,
      value: number,
    ) {
      descriptor.set!.call(this, value);
      const raster = backing.get(this);
      if (raster) raster[dimension] = this[dimension];
    });
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    if (!backing.has(this)) backing.set(this, createCanvas(this.width || 1, this.height || 1));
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

interface Point {
  x: number;
  y: number;
}

async function mount({ config = CONFIG as BracketScaleConfig | null, partialEnabled = true, market = 50, lineLength = 50 } = {}) {
  const container = document.createElement('div');
  document.body.append(container);
  core = new ChartCore({
    container,
    width: 700,
    height: 480,
    margins: { left: 8, top: 0, right: 76, bottom: 32 },
    renderOptions: { showVolume: false, pricePrecision: 0.01, symbol: 'BTCUSD' },
    isAutoScale: () => false,
  });
  const bars = Array.from({ length: 30 }, (_, i) => ({
    time: i * HOUR,
    open: 40,
    high: 80,
    low: 20,
    close: market,
    volume: 1,
  }));
  core.setBars(bars);
  const tick = (close: number) => {
    core.setBars([...bars.slice(0, -1), { ...bars[bars.length - 1], close }]);
    core.paint(DIRTY.FULL);
    vi.advanceTimersByTime(FRAME * 4);
  };
  core.setViewport(VIEWPORT);
  api = new TealchartApi('BTCUSD', '60');
  const position = (await api.createPositionLine()) as unknown as FullPositionLineAdapter;
  const onScale = vi.fn<(request: unknown) => boolean>(() => true);
  const onTPMoveEnd = vi.fn(() => true);
  const onSLMoveEnd = vi.fn(() => true);
  position
    .setPrice(50)
    .setText('+$1')
    .setQuantity('1')
    .setLineLength(lineLength)
    .setPositionData({ entryPrice: 50, notional: 50, isLong: true })
    .setBrackets({ takeProfitColor: '#00ff00', stopLossColor: '#ff0000' })
    .setPartialEnabled(partialEnabled)
    .onTPMoveEnd(onTPMoveEnd)
    .onSLMoveEnd(onSLMoveEnd);
  position.setBracketScale!(config).onBracketScale!(onScale);
  const push = () => {
    core.setPositionLines(getTealchartApiLineRenderSnapshot(api).positionLines);
    core.paint(DIRTY.FULL);
    vi.advanceTimersByTime(FRAME * 4);
  };
  push();

  const probe = core as unknown as {
    bracketScale: BracketScaleOverlay;
    _bracketDragState: BracketDragPreviewState | null;
    priceLineManager: { cachedLineGroups: Map<string, Konva.Group> };
  };
  const target = container.querySelector('.konvajs-content')!;
  const fire = (type: string, at: Point, on: EventTarget = target) => {
    on.dispatchEvent(
      new MouseEvent(type, { bubbles: true, cancelable: true, clientX: at.x, clientY: at.y, button: 0 }),
    );
    vi.advanceTimersByTime(FRAME);
  };
  const dragTo = (from: Point, to: Point, { release = true } = {}) => {
    fire('mousemove', from);
    fire('mousedown', from);
    for (let step = 1; step <= 4; step += 1) {
      fire('mousemove', {
        x: from.x + ((to.x - from.x) * step) / 4,
        y: from.y + ((to.y - from.y) * step) / 4,
      });
    }
    if (release) fire('mouseup', to);
  };
  const chip = (index: 0 | 1): Point => {
    const [group] = [...probe.priceLineManager.cachedLineGroups.values()];
    const rects = (group.getAttr('contentRefs') as { buttonRects: Konva.Rect[] }).buttonRects;
    const box = rects[index].getClientRect({ skipStroke: true });
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  /** Drags TP onto the Scale button and lets go. */
  const hold = (dy = -60) => {
    const from = chip(0);
    dragTo(from, { x: from.x + 55, y: from.y + dy });
  };
  const grabber = (count: number): Point => {
    const hits = (probe.bracketScale as unknown as { hits: Map<number, Konva.Rect> }).hits;
    const box = hits.get(count)!.getClientRect({ skipStroke: true });
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  return { probe, container, position, onScale, onTPMoveEnd, onSLMoveEnd, push, tick, fire, dragTo, chip, hold, grabber };
}

describe('scaled exit from a TP/SL drag', () => {
  it('holds a line on release over Scale and sends nothing', async () => {
    const { probe, hold, onScale, onTPMoveEnd } = await mount();
    hold();
    expect(probe.bracketScale.getPending()).toMatchObject({ side: 'tp', isLong: true, symbol: 'BTCUSD', drag: null });
    expect(probe.bracketScale.getPending()!.firstPrice).toBeGreaterThan(50);
    expect(onScale).not.toHaveBeenCalled();
    expect(onTPMoveEnd).not.toHaveBeenCalled();
  });

  it('holds nothing on a release over Scale above the price scale', async () => {
    const { probe, chip, dragTo, onTPMoveEnd } = await mount();
    const from = chip(0);
    dragTo(from, { x: from.x + 55, y: -40 });
    expect(probe.bracketScale.getPending()).toBeNull();
    expect(probe._bracketDragState).toBeNull();
    expect(onTPMoveEnd).not.toHaveBeenCalled();
  });

  it.each([1, 2, 5, 10])('sends the request of grabber %i with both release prices', async (count) => {
    const { probe, hold, grabber, dragTo, onScale } = await mount();
    hold();
    const { firstPrice } = probe.bracketScale.getPending()!;
    const from = grabber(count);
    dragTo(from, { x: from.x, y: from.y - 80 });
    expect(onScale).toHaveBeenCalledTimes(1);
    const request = onScale.mock.calls[0][0] as { secondPrice: number };
    expect(request).toMatchObject({ side: 'tp', count, firstPrice });
    expect(request.secondPrice).toBeGreaterThan(firstPrice);
    expect(probe.bracketScale.getPending()).toBeNull();
    expect(core.getViewport()).toEqual(VIEWPORT);
  });

  it('scales a stop from the SL chip', async () => {
    const { chip, dragTo, grabber, onScale } = await mount();
    const from = chip(1);
    dragTo(from, { x: from.x + 55, y: from.y + 50 });
    const grab = grabber(2);
    dragTo(grab, { x: grab.x, y: grab.y + 50 });
    expect(onScale.mock.calls[0][0]).toMatchObject({ side: 'sl', count: 2 });
  });

  it('beside the price axis, a drifting SL drag stays an SL and Scale is still reachable', async () => {
    const { probe, chip, dragTo, onSLMoveEnd } = await mount({ lineLength: 0 });
    const from = chip(1);
    expect(624 - from.x).toBeLessThan(28);
    dragTo(from, { x: from.x + 9, y: from.y + 100 });
    expect(onSLMoveEnd).toHaveBeenCalledTimes(1);
    expect(probe.bracketScale.getPending()).toBeNull();
    dragTo(from, { x: from.x + 30, y: from.y + 100 });
    expect(onSLMoveEnd).toHaveBeenCalledTimes(1);
    expect(probe.bracketScale.getPending()).toMatchObject({ side: 'sl' });
  });

  it('keeps percentages to the left, and one row', async () => {
    const { probe, chip, dragTo } = await mount();
    const from = chip(0);
    dragTo(from, { x: from.x - 55, y: from.y - 60 }, { release: false });
    expect(probe._bracketDragState).toMatchObject({ partialPercent: 75, scale: { selected: false } });
  });

  it.each([
    ['partials are off', { partialEnabled: false }],
    ['the host offers no scale', { config: null }],
  ])('offers nothing when %s', async (_name, options) => {
    const { probe, hold, onTPMoveEnd } = await mount(options);
    hold();
    expect(probe.bracketScale.getPending()).toBeNull();
    expect(onTPMoveEnd).toHaveBeenCalledTimes(1);
  });

  it('sends nothing for a count under the exchange minimum', async () => {
    const { probe, hold, grabber, dragTo, onScale } = await mount({ config: { ...CONFIG, minSize: 0.15 } });
    hold();
    const from = grabber(10);
    dragTo(from, { x: from.x, y: from.y - 80 });
    expect(onScale).not.toHaveBeenCalled();
    expect(probe.bracketScale.getPending()?.drag).toBeNull();
  });

  it('keeps the line when the grabber is only pressed or released off the plot', async () => {
    const { probe, hold, grabber, dragTo, fire, onScale } = await mount();
    hold();
    const from = grabber(5);
    fire('mousedown', from);
    fire('mouseup', from);
    expect(probe.bracketScale.getPending()).not.toBeNull();
    dragTo(from, { x: 690, y: from.y - 80 });
    expect(probe.bracketScale.getPending()).not.toBeNull();
    expect(onScale).not.toHaveBeenCalled();
  });

  type Mounted = Awaited<ReturnType<typeof mount>>;
  it.each<[string, (chart: Mounted) => void]>([
    ['Escape', () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))],
    [
      'a tap elsewhere on the chart',
      ({ fire }) => {
        fire('mousedown', { x: 60, y: 400 });
        fire('mouseup', { x: 60, y: 400 });
      },
    ],
    ['a press outside the chart', () => document.body.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }))],
    [
      'a symbol change',
      ({ push }) => {
        core.setRenderOptions({ symbol: 'ETHUSD' });
        push();
      },
    ],
    [
      'the position closing',
      ({ position, push }) => {
        position.remove();
        push();
      },
    ],
    [
      'the position flipping',
      ({ position, push }) => {
        position.setPositionData({ entryPrice: 50, notional: 50, isLong: false });
        push();
      },
    ],
    [
      'the host withdrawing it, as on a lost connection',
      ({ position, push }) => {
        position.setBracketScale!(null);
        push();
      },
    ],
  ])('%s clears the held line without sending', async (_name, end) => {
    const chart = await mount();
    chart.hold();
    expect(chart.probe.bracketScale.getPending()).not.toBeNull();
    end(chart);
    expect(chart.probe.bracketScale.getPending()).toBeNull();
    expect(chart.onScale).not.toHaveBeenCalled();
  });

  it('Escape during a grabber drag sends nothing on release', async () => {
    const { probe, hold, grabber, dragTo, fire, onScale } = await mount();
    hold();
    const from = grabber(5);
    dragTo(from, { x: from.x, y: from.y - 80 }, { release: false });
    expect(probe.bracketScale.isDragging()).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fire('mouseup', { x: from.x, y: from.y - 80 });
    expect(onScale).not.toHaveBeenCalled();
    expect(probe.bracketScale.getPending()).toBeNull();
  });

  it('a chart resized under a still grabber sends nothing and keeps the line', async () => {
    const { probe, hold, grabber, dragTo, fire, onScale } = await mount();
    hold();
    const from = grabber(5);
    const at = { x: from.x, y: from.y - 80 };
    dragTo(from, at, { release: false });
    expect(probe.bracketScale.isDragging()).toBe(true);
    core.resize(700, 420);
    vi.advanceTimersByTime(FRAME * 4);
    fire('mouseup', at);
    expect(onScale).not.toHaveBeenCalled();
    expect(probe.bracketScale.getPending()).toMatchObject({ drag: null });
    const again = grabber(5);
    dragTo(again, { x: again.x, y: again.y - 60 });
    expect(onScale).toHaveBeenCalledTimes(1);
  });

  it('a cancelled touch sends nothing and keeps the line', async () => {
    const { probe, hold, grabber, onScale, container } = await mount();
    hold();
    const from = grabber(10);
    const target = container.querySelector('.konvajs-content')!;
    const touch = (type: string, at: Point) => {
      const point = { identifier: 7, clientX: at.x, clientY: at.y, target };
      const lifted = type === 'touchend' || type === 'touchcancel';
      target.dispatchEvent(
        Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
          touches: lifted ? [] : [point],
          changedTouches: [point],
        }),
      );
      vi.advanceTimersByTime(FRAME);
    };
    const drag = (end: string) => {
      touch('touchstart', from);
      for (const dy of [20, 40, 80]) touch('touchmove', { x: from.x, y: from.y - dy });
      expect(probe.bracketScale.isDragging()).toBe(true);
      touch(end, { x: from.x, y: from.y - 80 });
    };
    drag('touchcancel');
    expect(onScale).not.toHaveBeenCalled();
    expect(probe.bracketScale.getPending()).toMatchObject({ drag: null });
    // The same gesture, lifted: only the cancel made the difference.
    drag('touchend');
    expect(onScale).toHaveBeenCalledTimes(1);
  });

  it.each(['lands during', 'lands on the press of', 'rests before'])('a second finger that %s a grabber drag sends nothing and keeps the line', async (when) => {
    const { probe, hold, grabber, onScale, container } = await mount();
    hold();
    const from = grabber(10);
    const end = { x: from.x, y: from.y - 80 };
    const target = container.querySelector('.konvajs-content')!;
    const point = (identifier: number, at: Point) => ({ identifier, clientX: at.x, clientY: at.y, target });
    const other = point(2, { x: from.x, y: from.y - 40 });
    // The resting finger drifts too: its height is the one a drop would have been priced at.
    const drifted = point(2, { x: from.x, y: from.y - 70 });
    const send = (type: string, changed: ReturnType<typeof point>, touches: ReturnType<typeof point>[]) => {
      target.dispatchEvent(
        Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches, changedTouches: [changed] }),
      );
      vi.advanceTimersByTime(FRAME);
    };
    if (when === 'rests before') send('touchstart', other, [other]);
    const resting = when === 'rests before' ? [other] : [];
    send('touchstart', point(1, from), [...resting, point(1, from)]);
    if (when === 'lands on the press of') {
      send('touchstart', other, [point(1, from), other]);
      resting.push(other);
    }
    for (const dy of [20, 80]) {
      const at = point(1, { x: from.x, y: from.y - dy });
      send('touchmove', at, [...resting, at]);
    }
    if (when === 'lands during') {
      expect(probe.bracketScale.isDragging()).toBe(true);
      send('touchstart', other, [point(1, end), other]);
    }
    expect(probe.bracketScale.isDragging()).toBe(false);
    send('touchmove', point(1, end), [drifted, point(1, end)]);
    send('touchend', point(1, end), [drifted]);
    expect(onScale).not.toHaveBeenCalled();
    expect(probe.bracketScale.getPending()).toMatchObject({ drag: null });
  });

  it.each(['before', 'after'])('a middle press %s a grabber drag begins sends nothing and keeps the line', async (when) => {
    const { probe, hold, grabber, onScale, container } = await mount();
    hold();
    const from = grabber(10);
    const target = container.querySelector('.konvajs-content')!;
    const send = (type: string, dy: number, init: MouseEventInit = {}) => {
      target.dispatchEvent(
        new MouseEvent(type, { bubbles: true, cancelable: true, clientX: from.x, clientY: from.y - dy, ...init }),
      );
      vi.advanceTimersByTime(FRAME);
    };
    send('mousedown', 0);
    if (when === 'after') send('mousemove', 30);
    send('mousedown', when === 'after' ? 30 : 0, { button: 1, buttons: 5 });
    send('mousemove', 60, { buttons: 5 });
    send('mousemove', 80, { buttons: 5 });
    send('mouseup', 80, { buttons: 4 });
    expect(onScale).not.toHaveBeenCalled();
    expect(probe.bracketScale.getPending()).toMatchObject({ drag: null });
  });

  it('a grabber dragged away and back sends nothing and keeps the line', async () => {
    const { probe, hold, grabber, dragTo, fire, onScale } = await mount();
    hold();
    const from = grabber(5);
    dragTo(from, { x: from.x, y: from.y - 80 }, { release: false });
    expect(probe.bracketScale.isDragging()).toBe(true);
    fire('mousemove', from);
    fire('mouseup', from);
    expect(onScale).not.toHaveBeenCalled();
    expect(probe.bracketScale.getPending()).toMatchObject({ drag: null });
  });

  it('disposing the chart during a grabber drag sends nothing', async () => {
    const { hold, grabber, dragTo, fire, onScale } = await mount();
    hold();
    const from = grabber(5);
    dragTo(from, { x: from.x, y: from.y - 80 }, { release: false });
    core.dispose();
    fire('mouseup', { x: from.x, y: from.y - 80 }, document.body);
    expect(onScale).not.toHaveBeenCalled();
  });

  it('refuses the whole ladder once the market passes one of its prices mid-drag', async () => {
    const { probe, hold, grabber, dragTo, tick, fire, onScale } = await mount();
    hold();
    const { firstPrice } = probe.bracketScale.getPending()!;
    const from = grabber(10);
    const to = { x: from.x, y: from.y - 80 };
    dragTo(from, to, { release: false });
    tick(firstPrice + 1);
    fire('mouseup', to);
    expect(onScale).not.toHaveBeenCalled();
    expect(probe.bracketScale.getPending()).toMatchObject({ firstPrice, drag: null });
    tick(50);
    dragTo(from, to);
    expect(onScale).toHaveBeenCalledTimes(1);
  });

  it('sends the second price last drawn when the price axis moves under a held grabber', async () => {
    const { probe, hold, grabber, dragTo, fire, onScale } = await mount();
    hold();
    const from = grabber(5);
    const to = { x: from.x, y: from.y - 80 };
    dragTo(from, to, { release: false });
    expect(core.isTradeLineDragging()).toBe(true);
    const { price } = probe.bracketScale.getPending()!.drag!;
    core.setViewport({ ...VIEWPORT, priceMax: VIEWPORT.priceMax * 1.2 });
    core.paint(DIRTY.FULL);
    fire('mouseup', to);
    expect(onScale).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ count: 5, secondPrice: price }));
  });

  it('panning the chart keeps the held line', async () => {
    const { probe, hold, dragTo } = await mount();
    hold();
    dragTo({ x: 60, y: 400 }, { x: 160, y: 400 });
    expect(probe.bracketScale.getPending()).not.toBeNull();
  });
});
