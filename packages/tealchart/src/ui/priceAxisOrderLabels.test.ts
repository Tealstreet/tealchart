// @vitest-environment jsdom

import type { Canvas } from '@napi-rs/canvas';
import type Konva from 'konva';

import { createCanvas } from '@napi-rs/canvas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TRADE_AXIS_TAG_OVERFLOW_MENU_LABEL } from '../interaction/tradeAxisTagPicker';
import { DIRTY } from '../rendering/RenderScheduler';
import { clearChartStoreCache } from '../state/chartState';
import { getTealchartApiLineRenderSnapshot, TealchartApi } from '../TealchartApi';
import { ChartCore } from './ChartCore';

describe('web price-axis drags over order labels', () => {
  const cores: ChartCore[] = [];
  const apis: TealchartApi[] = [];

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
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
      window.setTimeout(() => callback(0), 16),
    );
    vi.stubGlobal('cancelAnimationFrame', (id: number) => window.clearTimeout(id));
    vi.stubGlobal('devicePixelRatio', 1);
  });

  afterEach(() => {
    cores.splice(0).forEach((core) => core.dispose());
    apis.splice(0).forEach((api) => api.dispose());
    clearChartStoreCache();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  async function harness(count = 1, lineLength = 50) {
    const container = document.createElement('div');
    container.getBoundingClientRect = () => ({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 800,
      bottom: 600,
      width: 800,
      height: 600,
      toJSON: () => ({}),
    });
    document.body.appendChild(container);
    const onAutoScaleDisabled = vi.fn();
    const onMove = vi.fn();
    const onMouseDown = vi.fn();
    const onMouseUp = vi.fn();
    const core = new ChartCore({
      container,
      width: 800,
      height: 600,
      isAutoScale: () => false,
      onAutoScaleDisabled,
      onOrderMove: onMove,
      onMouseDown,
      onMouseUp,
    });
    cores.push(core);
    core.setBars([{ time: 0, open: 50, high: 100, low: 0, close: 50, volume: 1 }]);
    core.setViewport({ startTime: 0, endTime: 100000, priceMin: 0, priceMax: 100 });
    const api = new TealchartApi('BTCUSDT', '60');
    apis.push(api);
    for (let index = 0; index < count; index++) {
      (await api.createOrderLine())
        .setPrice(50 + index * 0.01)
        .setLineLength(lineLength)
        .setText(`Limit ${index}`)
        .setQuantity('1')
        .onMove(onMove)
        .setContextMenuItems([{ id: 'chase', text: 'Chase this order' }])
        .onContextMenuItemClick(vi.fn());
    }
    core.setOrderLines(getTealchartApiLineRenderSnapshot(api).orderLines);
    core.paint(DIRTY.FULL);
    const probe = core as unknown as {
      stage: Konva.Stage;
      chartContainer: HTMLElement;
      priceLineManager: {
        cachedLineGroups: Map<string, Konva.Group>;
      };
    };
    probe.stage.getLayers().forEach((layer) => layer.draw());
    const group = [...probe.priceLineManager.cachedLineGroups.values()][0];
    const tag = (group.getAttr('contentRefs') as { priceAxisRect: Konva.Rect }).priceAxisRect;
    const box = tag.getClientRect();
    const point = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
    const target = container.querySelector('.konvajs-content')!;
    const mouse = (type: string, x: number, y: number, button = 0, flush = true) => {
      target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button }));
      if (flush) vi.advanceTimersByTime(20);
    };
    const touch = (type: string, x: number, y: number, flush = true) => {
      const pointTouch = { identifier: 1, clientX: x, clientY: y };
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperties(event, {
        touches: { value: type === 'touchend' ? [] : [pointTouch] },
        changedTouches: { value: [pointTouch] },
      });
      target.dispatchEvent(event);
      if (flush) vi.advanceTimersByTime(20);
    };
    return { core, api, onAutoScaleDisabled, onMove, onMouseDown, onMouseUp, probe, point, mouse, touch, tag };
  }

  it.each([1, 16])('scales from an order axis tag with %i orders', async (count) => {
    const { core, mouse, point, onMove } = await harness(count);
    const before = core.getViewport()!;
    mouse('mousedown', point.x, point.y);
    mouse('mousemove', point.x, point.y + 40);
    mouse('mouseup', point.x, point.y + 40);
    const after = core.getViewport()!;
    expect(after.priceMax - after.priceMin).not.toBeCloseTo(before.priceMax - before.priceMin);
    expect(after.startTime).toBe(before.startTime);
    expect(after.endTime).toBe(before.endTime);
    expect(onMove).not.toHaveBeenCalled();
  });

  it.each([0, 1, 5, 10])('scales instead of amending a docked order handle at axis offset %i', async (offset) => {
    const { core, mouse, probe, onMove, point } = await harness(1, 0);
    const axisLeft = (core as unknown as { margins: { right: number } }).margins.right;
    const x = 800 - axisLeft + offset;
    const before = core.getViewport()!;
    mouse('mousedown', x, point.y);
    mouse('mousemove', x, point.y + 40);
    mouse('mouseup', x, point.y + 40);
    expect(core.getViewport()!.priceMax - core.getViewport()!.priceMin).not.toBeCloseTo(
      before.priceMax - before.priceMin,
    );
    expect(onMove).not.toHaveBeenCalled();
    expect(probe.stage.getIntersection({ x, y: point.y })?.draggable()).not.toBe(true);
  });

  it.each([true, false])('scales a web touch axis drag without amending (flush moves: %s)', async (flushMoves) => {
    const { core, touch, point, onMove } = await harness();
    const before = core.getViewport()!;
    touch('touchstart', point.x, point.y);
    touch('touchmove', point.x, point.y + 40, flushMoves);
    touch('touchend', point.x, point.y + 40);
    expect(core.getViewport()!.priceMax - core.getViewport()!.priceMin).not.toBeCloseTo(
      before.priceMax - before.priceMin,
    );
    expect(onMove).not.toHaveBeenCalled();
  });

  it.each([0, 4, 12])('cancels a pending axis long press only after scale movement (%i px)', async (delta) => {
    const { core, touch, point, onMove } = await harness();
    const manager = (
      core as unknown as {
        eventManager: { openTouchHoldMenu: (x: number, y: number) => void };
      }
    ).eventManager;
    const menu = vi.spyOn(manager, 'openTouchHoldMenu').mockImplementation(() => {});
    const before = core.getViewport();
    touch('touchstart', point.x, point.y, false);
    vi.advanceTimersByTime(495);
    if (delta) touch('touchmove', point.x, point.y + delta, false);
    vi.advanceTimersByTime(5);
    expect(menu.mock.calls.length).toBe(delta > 10 ? 0 : 1);
    if (delta > 10) {
      vi.advanceTimersByTime(16);
      expect(core.getViewport()).not.toEqual(before);
    }
    touch('touchend', point.x, point.y + delta);
    expect(onMove).not.toHaveBeenCalled();
  });

  it.each([false, true])('preserves an accepted axis range when both pinch fingers lift (zoom: %s)', async (zoom) => {
    const { core, probe, point, onMove } = await harness();
    const target = probe.chartContainer.querySelector('.konvajs-content')!;
    const initial = { identifier: 1, clientX: point.x, clientY: 300 };
    const first = { ...initial, clientY: 320 };
    const second = { identifier: 2, clientX: point.x, clientY: 360 };
    const send = (type: string, touches: (typeof first)[], changedTouches: (typeof first)[]) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperties(event, { touches: { value: touches }, changedTouches: { value: changedTouches } });
      target.dispatchEvent(event);
      vi.advanceTimersByTime(20);
      return event;
    };
    send('touchstart', [initial], [initial]);
    send('touchmove', [first], [first]);
    const scaled = core.getViewport()!;
    expect(scaled.priceMax - scaled.priceMin).not.toBeCloseTo(100);
    send('touchstart', [first, second], [second]);
    const movedFirst = { ...first, clientY: 300 };
    const movedSecond = { ...second, clientY: zoom ? 380 : 340 };
    send('touchmove', [movedFirst, movedSecond], [movedFirst, movedSecond]);
    const accepted = core.getViewport()!;
    if (zoom) expect(accepted).not.toEqual(scaled);
    else expect(accepted).toEqual(scaled);
    const tap = vi.fn();
    probe.stage.on('touchend.axisPinchRelease', tap);
    send('touchend', [], [movedFirst, movedSecond]);
    expect(core.getViewport()).toEqual(accepted);
    expect(tap).not.toHaveBeenCalled();
    expect(onMove).not.toHaveBeenCalled();
  });

  it.each([
    { scaledBeforePinch: false, resumedDelta: 0 },
    { scaledBeforePinch: true, resumedDelta: 0 },
    { scaledBeforePinch: false, resumedDelta: 20 },
    { scaledBeforePinch: true, resumedDelta: 20 },
  ])('rebases axis scale geometry after a pinch: %j', async ({ scaledBeforePinch, resumedDelta }) => {
    const { core, probe, point, onMove } = await harness();
    const target = probe.chartContainer.querySelector('.konvajs-content')!;
    const initial = { identifier: 1, clientX: point.x, clientY: 300 };
    const first = { ...initial, clientY: scaledBeforePinch ? 320 : 300 };
    const second = { identifier: 2, clientX: point.x, clientY: 340 };
    const send = (type: string, touches: (typeof first)[], changedTouches: (typeof first)[]) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperties(event, { touches: { value: touches }, changedTouches: { value: changedTouches } });
      target.dispatchEvent(event);
      vi.advanceTimersByTime(20);
    };
    send('touchstart', [initial], [initial]);
    if (scaledBeforePinch) send('touchmove', [first], [first]);
    send('touchstart', [first, second], [second]);
    const movedFirst = { ...first, clientY: first.clientY - 20 };
    const movedSecond = { ...second, clientY: 320 };
    send('touchmove', [movedFirst, movedSecond], [movedFirst, movedSecond]);
    send('touchend', [movedFirst], [movedSecond]);
    const beforeRelease = core.getViewport()!;
    const resumed = { ...movedFirst, clientY: movedFirst.clientY + resumedDelta };
    if (resumedDelta) send('touchmove', [resumed], [resumed]);
    send('touchend', [], [resumed]);
    const after = core.getViewport()!;
    expect(after.startTime).toBe(beforeRelease.startTime);
    expect(after.endTime).toBe(beforeRelease.endTime);
    if (resumedDelta === 0) {
      expect(after.priceMin).toBeCloseTo(beforeRelease.priceMin, 10);
      expect(after.priceMax).toBeCloseTo(beforeRelease.priceMax, 10);
    } else {
      expect((after.priceMax - after.priceMin) / (beforeRelease.priceMax - beforeRelease.priceMin)).toBeCloseTo(
        Math.exp(resumedDelta * 0.005),
      );
    }
    expect(onMove).not.toHaveBeenCalled();
  });

  it.each(['tap', 'drag', 'release-before-frame', 'out-and-back'])(
    'keeps web touch overflow taps but consumes scale releases (%s)',
    async (action) => {
      const { core, touch, probe, onMove, onAutoScaleDisabled } = await harness(80);
      const group = [...probe.priceLineManager.cachedLineGroups.values()].find(
        (candidate) => candidate.getAttr('boundData').axisTagOverflowCount !== undefined,
      )!;
      const tag = (group.getAttr('contentRefs') as { priceAxisRect: Konva.Rect }).priceAxisRect;
      const box = tag.getClientRect();
      const x = Math.round(box.x + box.width / 2);
      const y = Math.ceil(box.y) + 1;
      const before = core.getViewport();
      touch('touchstart', x, y);
      if (action !== 'tap') touch('touchmove', x, y + 12, action === 'drag');
      if (action === 'out-and-back') touch('touchmove', x, y, false);
      touch('touchend', x, y + (action === 'tap' || action === 'out-and-back' ? 0 : 12));
      expect(document.querySelector(`[aria-label="${TRADE_AXIS_TAG_OVERFLOW_MENU_LABEL}"]`) !== null).toBe(
        action === 'tap',
      );
      expect(onAutoScaleDisabled.mock.calls.length).toBe(action === 'tap' ? 0 : 1);
      expect(onMove).not.toHaveBeenCalled();
      if (action === 'drag' || action === 'release-before-frame') expect(core.getViewport()).not.toEqual(before);
      if (action !== 'tap') {
        touch('touchstart', x, y);
        touch('touchend', x, y);
        expect(document.querySelector(`[aria-label="${TRADE_AXIS_TAG_OVERFLOW_MENU_LABEL}"]`)).not.toBeNull();
      }
    },
  );

  it('keeps double-click reset on bare price axis', async () => {
    const { core, mouse, point } = await harness();
    const reset = vi.spyOn(core, 'resetViewport');
    for (let index = 0; index < 2; index++) {
      mouse('mousedown', point.x, 100);
      mouse('mouseup', point.x, 100);
    }
    expect(reset).toHaveBeenCalledOnce();
  });

  it.each([true, false])('scales on bare axis (flush moves: %s)', async (flushMoves) => {
    const { core, mouse, point } = await harness();
    const before = core.getViewport()!;
    mouse('mousedown', point.x, 100);
    mouse('mousemove', point.x, 140, 0, flushMoves);
    mouse('mouseup', point.x, 140);
    expect(core.getViewport()!.priceMax - core.getViewport()!.priceMin).not.toBeCloseTo(
      before.priceMax - before.priceMin,
    );
  });

  it('keeps a tag click and sub-threshold drift from changing auto scale or the viewport', async () => {
    const { core, mouse, point, onAutoScaleDisabled, probe } = await harness();
    const before = core.getViewport();
    const manager = probe.priceLineManager as unknown as { selectLine: (id: string) => void };
    const select = vi.spyOn(manager, 'selectLine');
    mouse('mousedown', point.x, point.y);
    mouse('mousemove', point.x, point.y + 4);
    mouse('mouseup', point.x, point.y + 4);
    expect(select).toHaveBeenCalledOnce();
    expect(core.getViewport()).toEqual(before);
    expect(onAutoScaleDisabled).not.toHaveBeenCalled();
  });

  it('keeps an order context menu on its axis tag without starting a scale', async () => {
    const { core, mouse, point, onAutoScaleDisabled } = await harness();
    const before = core.getViewport();
    mouse('mousedown', point.x, point.y, 2);
    mouse('contextmenu', point.x, point.y, 2);
    mouse('mouseup', point.x, point.y, 2);
    expect(document.body.textContent).toContain('Chase this order');
    expect(core.getViewport()).toEqual(before);
    expect(onAutoScaleDisabled).not.toHaveBeenCalled();
  });

  it.each(['click', 'drag', 'escape', 'blur', 'out-and-back'])(
    'keeps overflow clicks but consumes scale releases (%s)',
    async (action) => {
      const { core, mouse, probe, onAutoScaleDisabled, onMove } = await harness(80);
      const group = [...probe.priceLineManager.cachedLineGroups.values()].find(
        (candidate) => candidate.getAttr('boundData').axisTagOverflowCount !== undefined,
      )!;
      const tag = (group.getAttr('contentRefs') as { priceAxisRect: Konva.Rect }).priceAxisRect;
      const box = tag.getClientRect();
      const x = Math.round(box.x + box.width / 2);
      const y = Math.round(box.y + box.height / 2);
      const before = core.getViewport()!;
      mouse('mousedown', x, y);
      if (action === 'out-and-back') {
        mouse('mousemove', x, y + 6, 0, false);
        mouse('mousemove', x, y, 0, false);
      }
      if (action !== 'click' && action !== 'out-and-back') mouse('mousemove', x, y + 6);
      if (action === 'escape') document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      if (action === 'blur') window.dispatchEvent(new Event('blur'));
      mouse('mouseup', x, y + (action === 'drag' ? 6 : 0));
      expect(document.querySelector(`[aria-label="${TRADE_AXIS_TAG_OVERFLOW_MENU_LABEL}"]`) !== null).toBe(
        action === 'click',
      );
      expect(onAutoScaleDisabled.mock.calls.length).toBe(action === 'click' ? 0 : 1);
      expect(onMove).not.toHaveBeenCalled();
      if (action === 'drag') expect(core.getViewport()).not.toEqual(before);
    },
  );

  it('keeps a chart-area order handle draggable for amendment', async () => {
    const { core, probe, onMove } = await harness();
    const group = [...probe.priceLineManager.cachedLineGroups.values()][0];
    const handle = group.findOne((node: Konva.Node) => node.draggable())!;
    const pointer = vi.spyOn(probe.stage, 'getPointerPosition');
    const before = core.getViewport();
    pointer.mockReturnValue({ x: 100, y: 300 });
    handle.fire('dragstart');
    pointer.mockReturnValue({ x: 100, y: 340 });
    handle.fire('dragmove');
    handle.fire('dragend', { evt: new MouseEvent('mouseup') });
    expect(onMove).toHaveBeenCalledOnce();
    expect(core.getViewport()).toEqual(before);
  });

  it('scales from the mouseup position when movement precedes the next animation frame', async () => {
    const { core, point, mouse, onAutoScaleDisabled } = await harness();
    const before = core.getViewport();
    mouse('mousedown', point.x, point.y);
    mouse('mouseup', point.x, point.y + 5);
    expect(core.getViewport()).not.toEqual(before);
    expect(onAutoScaleDisabled).toHaveBeenCalledOnce();
  });

  it('lets another chart receive a new click after an axis release is lost outside the window', async () => {
    const first = await harness();
    const second = await harness();
    const release = vi.fn();
    const secondTag = second.tag;
    secondTag.on('mouseup', release);
    first.mouse('mousedown', first.point.x, first.point.y);
    first.mouse('mousemove', first.point.x, first.point.y + 6);
    window.dispatchEvent(new Event('blur'));
    second.mouse('mousedown', second.point.x, second.point.y);
    second.mouse('mouseup', second.point.x, second.point.y);
    expect(release).toHaveBeenCalledOnce();
    expect(second.onAutoScaleDisabled).not.toHaveBeenCalled();
  });

  it('applies order and position snapshots received during a pending tag click', async () => {
    const { core, api, probe, mouse, onAutoScaleDisabled } = await harness();
    const position = await api.createPositionLine();
    position.setPrice(25).setText('Position').setQuantity('1');
    core.setPositionLines(getTealchartApiLineRenderSnapshot(api).positionLines);
    core.paint(DIRTY.LINES);
    const snapshot = getTealchartApiLineRenderSnapshot(api);
    probe.stage.getLayers().forEach((layer) => layer.draw());
    const group = probe.priceLineManager.cachedLineGroups.get(snapshot.orderLines[0].id)!;
    const box = (group.getAttr('contentRefs') as { priceAxisRect: Konva.Rect }).priceAxisRect.getClientRect();
    const point = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
    expect(probe.stage.getIntersection(point)).not.toBeNull();
    mouse('mousedown', point.x, point.y);
    expect(onAutoScaleDisabled).not.toHaveBeenCalled();
    core.setOrderLines(snapshot.orderLines.map((line) => ({ ...line, price: 55 })));
    core.setPositionLines(snapshot.positionLines.map((line) => ({ ...line, price: 30 })));
    core.paint(DIRTY.LINES);
    mouse('mouseup', point.x, point.y);
    expect(probe.priceLineManager.cachedLineGroups.get(snapshot.orderLines[0].id)!.getAttr('boundData').price).toBe(55);
    expect(probe.priceLineManager.cachedLineGroups.get(snapshot.positionLines[0].id)!.getAttr('boundData').price).toBe(
      30,
    );
  });

  it.each(['release', 'move', 'active'])(
    'uses client displacement when the chart moves during a tag press (%s)',
    async (phase) => {
      const { core, mouse, point, probe, onAutoScaleDisabled } = await harness();
      mouse('mousedown', point.x, point.y);
      const delta = phase === 'active' ? 10 : 0;
      if (delta) mouse('mousemove', point.x, point.y + delta);
      const before = core.getViewport();
      const box = probe.chartContainer.getBoundingClientRect();
      vi.spyOn(probe.chartContainer, 'getBoundingClientRect').mockReturnValue({ ...box, top: box.top - 20 });
      if (phase !== 'release') mouse('mousemove', point.x, point.y + delta);
      mouse('mouseup', point.x, point.y + delta);
      expect(core.getViewport()).toEqual(before);
      expect(onAutoScaleDisabled.mock.calls.length).toBe(delta ? 1 : 0);
    },
  );

  it.each([false, true])(
    'balances host press/release when Escape cancels a tag gesture (active: %s)',
    async (active) => {
      const { mouse, point, onMouseDown, onMouseUp } = await harness();
      mouse('mousedown', point.x, point.y);
      if (active) mouse('mousemove', point.x, point.y + 6);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(onMouseDown).toHaveBeenCalledOnce();
      expect(onMouseUp).toHaveBeenCalledOnce();
      mouse('mouseup', point.x, point.y);
      expect(onMouseUp).toHaveBeenCalledOnce();
    },
  );
});
