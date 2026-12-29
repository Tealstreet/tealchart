// @vitest-environment jsdom
import type { Canvas } from '@napi-rs/canvas';

import { createCanvas } from '@napi-rs/canvas';
import Konva from 'konva';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createUserDrawingState } from '../drawings/input';
import { DIRTY } from '../rendering/RenderScheduler';
import { clearChartStoreCache } from '../state/chartState';
import { getTealchartApiLineRenderSnapshot, TealchartApi } from '../TealchartApi';
import { TIME_AXIS_HEIGHT } from '../types';
import { ChartCore } from './ChartCore';

// A press that can cancel, close or move an order must be one the trader can back out of: an armed
// drawing tool takes it, a button acts only on a release over it, and a drop off the visible price
// scale moves nothing. Driven through real DOM events on a mounted chart.

const HOUR = 3_600_000;
const WIDTH = 600;
const HEIGHT = 480;
const MARGINS = { left: 8, top: 36, right: 76, bottom: TIME_AXIS_HEIGHT };
const VIEWPORT = { startTime: 0, endTime: 30 * HOUR, priceMin: 0, priceMax: 100 };
type Point = { x: number; y: number };
let backing: WeakMap<HTMLCanvasElement, Canvas>;
let core: ChartCore;
let api: TealchartApi;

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
  core.dispose();
  api.dispose();
  // Konva queues draws in one module-wide frame: left owed, no later test would draw again.
  vi.advanceTimersByTime(20);
  clearChartStoreCache();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function mountChart(kind: 'order' | 'position' = 'order') {
  const container = document.createElement('div');
  document.body.append(container);
  const cancel = vi.fn();
  const close = vi.fn();
  const reverse = vi.fn();
  const move = vi.fn();
  const moveEnd = vi.fn();
  const bracketEnd = vi.fn();
  core = new ChartCore({
    container,
    width: WIDTH,
    height: HEIGHT,
    margins: MARGINS,
    renderOptions: { showVolume: false },
    isAutoScale: () => false,
    onOrderCancel: cancel,
    onOrderMove: move,
    onOrderMoveEnd: moveEnd,
    onPositionClose: close,
    onPositionReverse: reverse,
  });
  core.setBars(Array.from({ length: 30 }, (_, i) => ({ time: i * HOUR, open: 14, high: 16, low: 12, close: 15, volume: 1 })));
  core.setViewport(VIEWPORT);
  api = new TealchartApi('BTCUSD', '60');
  let line: { setLineLength(length: number): unknown };
  if (kind === 'order') {
    const order = await api.createOrderLine();
    line = order;
    order.setCancellable(true).onCancel(cancel).onMove(move).setBrackets({ takeProfit: 75, stopLoss: 40 })
      .setBracketsEditable(true).onTPMoveEnd(bracketEnd).onSLMoveEnd(bracketEnd);
    order.setPrice(60).setText('Limit').setQuantity('370').setLineLength(50);
  } else {
    const position = await api.createPositionLine();
    line = position;
    position.onClose(close).onReverse(reverse).setBrackets({}).onTPMoveEnd(bracketEnd).onSLMoveEnd(bracketEnd);
    position.setPrice(60).setText('Long').setQuantity('370').setLineLength(50);
    position.setPositionData({ entryPrice: 60, notional: 60, isLong: true });
  }
  const redraw = () => {
    core.setOrderLines(getTealchartApiLineRenderSnapshot(api).orderLines);
    core.setPositionLines(getTealchartApiLineRenderSnapshot(api).positionLines);
    core.paint(DIRTY.FULL);
    probe.stage.getLayers().forEach((layer) => layer.draw());
  };
  const probe = core as unknown as {
    stage: Konva.Stage;
    priceLineManager: {
      cachedLineGroups: Map<string, Konva.Group>;
      isDragging(): boolean;
      options: { priceToY(price: number): number };
    };
  };
  redraw();

  const main = () => [...probe.priceLineManager.cachedLineGroups.values()]
    .find((group) => ['order', 'position'].includes(group.getAttr('boundData').type))!;
  const centre = (node: Konva.Node): Point => {
    const rect = node.getClientRect({ skipStroke: true });
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  };
  /** The drawn button of one type: TP and SL are found by their text, the icon buttons by their order. */
  const button = (type: string): Point => {
    const refs = main().getAttr('contentRefs') as { buttonRects: Konva.Rect[]; buttonTexts: (Konva.Text | undefined)[] };
    const chips = refs.buttonTexts.map((node) => node?.text().toLowerCase());
    if (chips.includes(type)) return centre(refs.buttonRects[chips.indexOf(type)]);
    const icons = (main().getAttr('boundData').chartLabel.buttons as { type: string }[]).map((entry) => entry.type)
      .filter((entry) => entry !== 'tp' && entry !== 'sl');
    return centre(refs.buttonRects.filter((_, index) => !chips[index])[icons.indexOf(type)]);
  };
  const text = (): Point => {
    const [first] = (main().getAttr('contentRefs') as { segmentRects: Konva.Rect[] }).segmentRects;
    return centre(first);
  };
  const band = (): Point => {
    for (const group of probe.priceLineManager.cachedLineGroups.values()) {
      if (group.getAttr('boundData').bracketOf?.bracketType !== 'tp') continue;
      const node = group.findOne((candidate: Konva.Node) => candidate.getAttr('tealchartDragOnly') === true);
      if (node) return { x: 30, y: centre(node).y };
    }
    throw new Error('no TP line band');
  };
  const canvas = container.querySelector('.konvajs-content')!;
  /** A pointer event where the browser sends it: the chart, or the page once the pointer has left. */
  const targetAt = ({ x, y }: Point): EventTarget => (x >= 0 && x <= WIDTH && y >= 0 && y <= HEIGHT ? canvas : document.body);
  const mouse = (type: string, at: Point, options: MouseEventInit = {}) => {
    targetAt(at).dispatchEvent(
      new MouseEvent(type, { bubbles: true, cancelable: true, clientX: at.x, clientY: at.y, button: 0, ...options }),
    );
    vi.advanceTimersByTime(20);
  };
  const touch = (type: string, at: Point, { id = 1, others = [] as (Point & { id: number })[] } = {}) => {
    const point = { identifier: id, clientX: at.x, clientY: at.y, target: canvas };
    const rest = others.map((other) => ({ identifier: other.id, clientX: other.x, clientY: other.y, target: canvas }));
    const event = new Event(type, { bubbles: true, cancelable: true });
    const down = type === 'touchend' || type === 'touchcancel' ? rest : [...rest, point];
    Object.defineProperties(event, { touches: { value: down }, changedTouches: { value: [point] } });
    // A touch keeps the element it began on, wherever the finger goes.
    canvas.dispatchEvent(event);
    vi.advanceTimersByTime(20);
  };
  const send = { mouse: ['mousedown', 'mousemove', 'mouseup'], touch: ['touchstart', 'touchmove', 'touchend'] } as const;
  const slide = (source: 'mouse' | 'touch', from: Point, to: Point) => {
    const [press, step, release] = send[source];
    const fire = source === 'mouse' ? mouse : touch;
    fire(press, from);
    for (let i = 1; i <= 4; i += 1) fire(step, { x: from.x + ((to.x - from.x) * i) / 4, y: from.y + ((to.y - from.y) * i) / 4 });
    fire(release, to);
  };
  const click = (at: Point) => { mouse('mousedown', at); mouse('mouseup', at); };
  return {
    band, bracketEnd, button, cancel, click, close, line, main, mouse, move, moveEnd, probe, redraw, reverse, slide, text, touch,
    priceToY: (price: number) => probe.priceLineManager.options.priceToY(price),
  };
}

type Chart = Awaited<ReturnType<typeof mountChart>>;

const arm = () => {
  core.setUserDrawingState(createUserDrawingState({ activeTool: 'trendLine' }));
  core.paint(DIRTY.FULL);
  vi.advanceTimersByTime(20);
};

describe('an armed drawing tool takes the press from the trade labels', () => {
  it('neither cancels from the ✕ nor drags the label', async () => {
    const { button, cancel, click, move, moveEnd, slide, text } = await mountChart();
    arm();
    click(button('cancel'));
    slide('mouse', text(), { x: text().x, y: text().y + 80 });
    expect(cancel).not.toHaveBeenCalled();
    expect(move).not.toHaveBeenCalled();
    expect(moveEnd).not.toHaveBeenCalled();
  });

  it('takes the whole press when the tool is put away before the release', async () => {
    const { button, cancel, mouse } = await mountChart();
    const at = button('cancel');
    arm();
    mouse('mousedown', at);
    core.setUserDrawingState(createUserDrawingState());
    vi.advanceTimersByTime(20);
    mouse('mouseup', at);
    expect(cancel).not.toHaveBeenCalled();
  });
});

describe('a label button acts on release', () => {
  const buttons = [
    ['order', 'cancel'],
    ['position', 'close'],
    ['position', 'reverse'],
  ] as const;

  describe.each(buttons)('%s %s', (kind, type) => {
    it.each(['mouse', 'touch'] as const)('acts once, when a %s press is released on it', async (source) => {
      const chart = await mountChart(kind);
      const at = chart.button(type);
      const act = chart[type];
      if (source === 'mouse') chart.mouse('mousedown', at);
      else chart.touch('touchstart', at);
      expect(act).not.toHaveBeenCalled();
      if (source === 'mouse') chart.mouse('mouseup', at);
      else chart.touch('touchend', at);
      expect(act).toHaveBeenCalledTimes(1);
    });

    it.each(['mouse', 'touch'] as const)('does nothing when a %s press slides off first', async (source) => {
      const chart = await mountChart(kind);
      const at = chart.button(type);
      chart.slide(source, at, { x: at.x - 200, y: at.y + 120 });
      expect(chart[type]).not.toHaveBeenCalled();
    });
  });

  it('does nothing when the press slides onto another button of the label', async () => {
    const { button, close, reverse, slide } = await mountChart('position');
    slide('mouse', button('reverse'), button('close'));
    expect(reverse).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
  });

  it('does nothing on a release whose press began elsewhere', async () => {
    const { button, cancel, slide } = await mountChart();
    slide('mouse', { x: 200, y: 400 }, button('cancel'));
    expect(cancel).not.toHaveBeenCalled();
  });

  it('forgets a press released outside the window', async () => {
    const { button, cancel, mouse } = await mountChart();
    const at = button('cancel');
    mouse('mousedown', at);
    window.dispatchEvent(new Event('blur'));
    vi.advanceTimersByTime(20);
    mouse('mouseup', at);
    expect(cancel).not.toHaveBeenCalled();
  });

  it('forgets a press that opened a menu', async () => {
    const { button, cancel, mouse } = await mountChart();
    const at = button('cancel');
    // macOS sends a Control-click as a primary press, then a contextmenu, then its release.
    mouse('mousedown', at, { ctrlKey: true });
    mouse('contextmenu', at, { ctrlKey: true });
    mouse('mouseup', at, { ctrlKey: true });
    expect(cancel).not.toHaveBeenCalled();
  });

  it('forgets a press a second finger joins', async () => {
    const { button, cancel, touch } = await mountChart();
    const at = button('cancel');
    const second = { x: 200, y: 400 };
    touch('touchstart', at);
    touch('touchstart', second, { id: 2, others: [{ ...at, id: 1 }] });
    touch('touchend', at, { others: [{ ...second, id: 2 }] });
    touch('touchend', second, { id: 2 });
    expect(cancel).not.toHaveBeenCalled();
  });

  it('forgets a press Escape ended', async () => {
    const { button, cancel, click, mouse } = await mountChart();
    const at = button('cancel');
    mouse('mousedown', at);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    mouse('mouseup', at);
    expect(cancel).not.toHaveBeenCalled();
    click(at);
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('keeps the button under a click while an update moves the label, then draws the move', async () => {
    const { button, close, main, mouse, line, redraw, reverse } = await mountChart('position');
    const held = main();
    const at = { x: button('close').x + 7, y: button('close').y };
    mouse('mousedown', at);
    // The line length places the label by the plot's width, whatever fonts the machine has.
    line.setLineLength(20);
    redraw();
    expect(main()).toBe(held);
    mouse('mouseup', at);
    expect(close).toHaveBeenCalledTimes(1);
    expect(reverse).not.toHaveBeenCalled();
    expect(main()).not.toBe(held);
    // The control: without the hold this click would have landed outside the ✕.
    expect(Math.abs(button('close').x - at.x)).toBeGreaterThan(50);
  });

  it('does nothing when the line left while its button was held', async () => {
    const { button, cancel, mouse, probe } = await mountChart();
    const at = button('cancel');
    mouse('mousedown', at);
    core.setOrderLines([]);
    core.paint(DIRTY.FULL);
    mouse('mouseup', at);
    expect(cancel).not.toHaveBeenCalled();
    expect(probe.priceLineManager.cachedLineGroups.size).toBe(0);
  });
});

describe('a drop off the visible price scale', () => {
  // Above the plot (the page, then the opaque top bar) and below it (the time axis, then the page).
  const offScale = [
    ['above the chart', -60],
    ['on the top bar', MARGINS.top - 6],
    ['on the time axis', HEIGHT - TIME_AXIS_HEIGHT + 6],
    ['below the chart', HEIGHT + 60],
  ] as const;

  it.each(offScale)('moves no order when released %s', async (_name, y) => {
    const { main, move, moveEnd, probe, slide, text } = await mountChart();
    const at = text();
    const lineY = main().getAttr('lineY');
    slide('mouse', at, { x: at.x, y });
    expect(move).not.toHaveBeenCalled();
    expect(moveEnd.mock.calls).toEqual([[expect.any(String), false]]);
    expect(probe.priceLineManager.isDragging()).toBe(false);
    expect(main().getAttr('lineY')).toBeCloseTo(lineY, 5);
    expect(text().y).toBeCloseTo(at.y, 5);
  });

  it('moves an order for a finger that ends on the scale, never below the chart', async () => {
    const { move, priceToY, slide, text } = await mountChart();
    slide('touch', text(), { x: text().x, y: HEIGHT + 60 });
    expect(move).not.toHaveBeenCalled();
    slide('touch', text(), { x: text().x, y: priceToY(80) });
    expect(move).toHaveBeenCalledTimes(1);
  });

  it('moves no order dropped on an indicator pane', async () => {
    const { move, redraw, slide, text } = await mountChart();
    core.setUnifiedPaneLayout({
      panes: [
        { id: 'main', type: 'main', heightRatio: 0.7, yMin: 0, yMax: 0, fixedRange: false },
        { id: 'pane_1', type: 'indicator', heightRatio: 0.3, yMin: 0, yMax: 100, fixedRange: true },
      ],
      timeAxisHeight: TIME_AXIS_HEIGHT,
    });
    redraw();
    slide('mouse', text(), { x: text().x, y: HEIGHT * 0.85 });
    expect(move).not.toHaveBeenCalled();
  });

  it('puts the old price back in the axis tag', async () => {
    const { main, slide, text } = await mountChart();
    const tag = () => (main().getAttr('contentRefs') as { priceAxisPrimaryText: Konva.Text }).priceAxisPrimaryText.text();
    const before = tag();
    const group = main();
    slide('mouse', text(), { x: text().x, y: -60 });
    expect(main()).toBe(group);
    expect(tag()).toBe(before);
  });

  it.each(offScale)('sets no TP from the chip or the TP line when released %s', async (_name, y) => {
    for (const grab of ['chip', 'band'] as const) {
      const chart = await mountChart(grab === 'chip' ? 'position' : 'order');
      const at = grab === 'chip' ? chart.button('tp') : chart.band();
      chart.slide('mouse', at, { x: at.x, y });
      expect(chart.bracketEnd, grab).not.toHaveBeenCalled();
      expect((core as unknown as { _bracketDragState: unknown })._bracketDragState, grab).toBeNull();
      core.dispose();
      api.dispose();
    }
  });

  // Konva reads the first finger of the list, which after a lift is the one still down.
  describe.each([
    ['order label', 'order', (chart: Chart) => chart.text()],
    ['TP line', 'order', (chart: Chart) => chart.band()],
    ['TP chip', 'position', (chart: Chart) => chart.button('tp')],
  ] as const)('%s with two fingers down', (_name, kind, grab) => {
    const other = { x: 200, y: 400, id: 2 };
    const ends = [
      ['off the scale', -40],
      ['on the scale', 150],
    ] as const;

    it.each(ends)('sends nothing once a second finger lands, released %s', async (_end, y) => {
      const chart = await mountChart(kind);
      const from = grab(chart);
      const mid = { x: from.x, y: from.y - 30 };
      const to = { x: from.x, y };
      chart.touch('touchstart', from);
      chart.touch('touchmove', mid);
      expect(chart.probe.priceLineManager.isDragging()).toBe(true);
      chart.touch('touchstart', other, { id: 2, others: [{ ...mid, id: 1 }] });
      expect(chart.probe.priceLineManager.isDragging()).toBe(false);
      chart.touch('touchmove', to, { others: [other] });
      chart.touch('touchend', to, { others: [other] });
      chart.touch('touchend', other, { id: 2 });
      expect(chart.move).not.toHaveBeenCalled();
      expect(chart.bracketEnd).not.toHaveBeenCalled();
      expect((core as unknown as { _bracketDragState: unknown })._bracketDragState).toBeNull();
    });

    it.each(ends)('sends nothing when the second finger lands before the first moves, released %s', async (_end, y) => {
      const chart = await mountChart(kind);
      const from = grab(chart);
      const to = { x: from.x, y };
      chart.touch('touchstart', from);
      chart.touch('touchstart', other, { id: 2, others: [{ ...from, id: 1 }] });
      chart.touch('touchmove', { x: from.x, y: from.y - 30 }, { others: [other] });
      expect(chart.probe.priceLineManager.isDragging()).toBe(false);
      chart.touch('touchmove', to, { others: [other] });
      chart.touch('touchend', to, { others: [other] });
      chart.touch('touchend', other, { id: 2 });
      expect(chart.move).not.toHaveBeenCalled();
      expect(chart.bracketEnd).not.toHaveBeenCalled();
      chart.slide('touch', grab(chart), { x: from.x, y: 150 });
      expect(chart.move.mock.calls.length + chart.bracketEnd.mock.calls.length).toBe(1);
    });

    const secondButtons = [
      ['right', { button: 2, buttons: 3 }],
      ['middle', { button: 1, buttons: 5 }],
    ] as const;

    it.each(secondButtons)('sends nothing once the %s button joins, before or after the drag begins', async (_button, press) => {
      const chart = await mountChart(kind);
      for (const begun of [false, true]) {
        const from = grab(chart);
        const mid = { x: from.x, y: from.y - 30 };
        chart.mouse('mousedown', from, { buttons: 1 });
        if (begun) chart.mouse('mousemove', mid, { buttons: 1 });
        chart.mouse('mousedown', begun ? mid : from, press);
        chart.mouse('mousemove', { x: from.x, y: 170 }, { buttons: press.buttons });
        chart.mouse('mousemove', { x: from.x, y: 150 }, { buttons: press.buttons });
        chart.mouse('mouseup', { x: from.x, y: 150 }, { button: 0, buttons: press.buttons - 1 });
        chart.mouse('mouseup', { x: from.x, y: 150 }, { button: press.button });
      }
      expect(chart.move).not.toHaveBeenCalled();
      expect(chart.bracketEnd).not.toHaveBeenCalled();
      chart.slide('mouse', grab(chart), { x: grab(chart).x, y: 150 });
      expect(chart.move.mock.calls.length + chart.bracketEnd.mock.calls.length).toBe(1);
    });

    it('keeps a refused finger refused when the mouse clicks the same handle', async () => {
      const chart = await mountChart(kind);
      const from = grab(chart);
      const to = { x: from.x, y: 150 };
      chart.touch('touchstart', other, { id: 2 });
      chart.touch('touchstart', from, { others: [other] });
      chart.mouse('mousedown', from, { buttons: 1 });
      chart.touch('touchmove', { x: from.x, y: from.y - 30 }, { others: [other] });
      chart.touch('touchmove', to, { others: [other] });
      chart.touch('touchend', to, { others: [other] });
      chart.touch('touchend', other, { id: 2 });
      expect(chart.move).not.toHaveBeenCalled();
      expect(chart.bracketEnd).not.toHaveBeenCalled();
    });

    it.each(ends)('starts no drag under a resting finger, released %s', async (_end, y) => {
      const chart = await mountChart(kind);
      const from = grab(chart);
      const to = { x: from.x, y };
      chart.touch('touchstart', other, { id: 2 });
      chart.touch('touchstart', from, { others: [other] });
      chart.touch('touchmove', { x: from.x, y: from.y - 30 }, { others: [other] });
      expect(chart.probe.priceLineManager.isDragging()).toBe(false);
      chart.touch('touchmove', to, { others: [other] });
      chart.touch('touchend', to, { others: [other] });
      chart.touch('touchend', other, { id: 2 });
      expect(chart.move).not.toHaveBeenCalled();
      expect(chart.bracketEnd).not.toHaveBeenCalled();
      // One finger still works afterwards.
      chart.slide('touch', grab(chart), { x: from.x, y: 150 });
      expect(chart.move.mock.calls.length + chart.bracketEnd.mock.calls.length).toBe(1);
    });
  });

  it.each([
    ['a tap under a resting finger', (chart: Chart, at: Point) => {
      const other = { x: 200, y: 400, id: 2 };
      chart.touch('touchstart', other, { id: 2 });
      chart.touch('touchstart', at, { others: [other] });
      chart.touch('touchend', at, { others: [other] });
      chart.touch('touchend', other, { id: 2 });
    }],
    ['a middle-button press', (chart: Chart, at: Point) => {
      chart.mouse('mousedown', at, { button: 1, buttons: 4 });
      chart.mouse('mousemove', { x: at.x, y: at.y - 30 }, { buttons: 4 });
      chart.mouse('mouseup', { x: at.x, y: at.y - 30 }, { button: 1 });
    }],
    ['a left press with the middle button held', (chart: Chart, at: Point) => {
      chart.mouse('mousedown', at, { button: 0, buttons: 5 });
      chart.mouse('mousemove', { x: at.x, y: at.y - 30 }, { buttons: 5 });
      chart.mouse('mouseup', { x: at.x, y: at.y - 30 }, { button: 0, buttons: 4 });
    }],
  ] as const)('keeps a label beside a close neighbour draggable after %s', async (_name, refusedPress) => {
    const chart = await mountChart();
    const neighbour = await api.createOrderLine();
    neighbour.setCancellable(true).onCancel(chart.cancel).onMove(chart.move);
    neighbour.setPrice(60.5).setText('Limit').setQuantity('370').setLineLength(50);
    chart.redraw();
    refusedPress(chart, chart.text());
    expect(chart.move).not.toHaveBeenCalled();
    chart.slide('mouse', chart.text(), { x: chart.text().x, y: 150 });
    expect(chart.move).toHaveBeenCalledTimes(1);
  });

  it('still moves an order, a TP chip and a TP line dropped on the scale, past the price axis included', async () => {
    const order = await mountChart();
    const at = order.text();
    order.slide('mouse', at, { x: WIDTH + 80, y: order.priceToY(80) });
    expect(order.move).toHaveBeenCalledTimes(1);
    expect(order.moveEnd).toHaveBeenCalledWith(expect.any(String), true);
    core.dispose();
    api.dispose();

    const line = await mountChart();
    line.slide('mouse', line.band(), { x: 30, y: line.priceToY(85) });
    expect(line.bracketEnd).toHaveBeenCalledTimes(1);
    core.dispose();
    api.dispose();

    const chip = await mountChart('position');
    chip.slide('mouse', chip.button('tp'), { x: chip.button('tp').x, y: chip.priceToY(85) });
    expect(chip.bracketEnd).toHaveBeenCalledTimes(1);
  });
});

describe('an interrupted drag', () => {
  const previewState = () => (core as unknown as { _bracketDragState: unknown })._bracketDragState;
  const interruptions = [
    ['the phone cancels the touch', (chart: Chart, at: Point) => chart.touch('touchcancel', at)],
    ['the chart is resized', () => core.resize(HEIGHT, WIDTH)],
    ['the chart is removed', () => core.dispose()],
  ] as const;

  describe.each([
    ['an order', 'order', (chart: Chart) => chart.text()],
    ['a TP line', 'order', (chart: Chart) => chart.band()],
    ['a TP chip', 'position', (chart: Chart) => chart.button('tp')],
  ] as const)('of %s', (name, kind, grab) => {
    it.each(interruptions)('sends nothing when %s', async (_interruption, interrupt) => {
      const chart = await mountChart(kind);
      const from = grab(chart);
      const mid = { x: from.x, y: 150 };
      chart.touch('touchstart', from);
      chart.touch('touchmove', { x: from.x, y: from.y - 30 });
      chart.touch('touchmove', mid);
      expect(chart.probe.priceLineManager.isDragging()).toBe(true);
      if (name !== 'an order') expect(previewState()).not.toBeNull();
      interrupt(chart, mid);
      expect(chart.probe.priceLineManager.isDragging()).toBe(false);
      expect(previewState()).toBeNull();
      chart.touch('touchmove', { x: from.x, y: 170 });
      chart.touch('touchend', { x: from.x, y: 170 });
      expect(chart.move).not.toHaveBeenCalled();
      expect(chart.bracketEnd).not.toHaveBeenCalled();
      expect(chart.moveEnd.mock.calls).toEqual(name === 'an order' ? [[expect.any(String), false]] : []);
    });
  });

  it.each([
    ['the phone cancels the touch', (chart: Chart) => chart.touch('touchcancel', { x: 60, y: 150 })],
    ['the chart is resized', () => core.resize(WIDTH, HEIGHT - 100)],
  ] as const)('puts an order back on its price when %s, and it still drags', async (_name, interrupt) => {
    const chart = await mountChart();
    const from = chart.text();
    chart.touch('touchstart', from);
    chart.touch('touchmove', { x: from.x, y: 150 });
    interrupt(chart);
    expect(chart.main().getAttr('lineY')).toBeCloseTo(chart.priceToY(60), 5);
    expect(chart.text().y).toBeCloseTo(chart.priceToY(60), 5);
    chart.slide('touch', chart.text(), { x: from.x, y: 150 });
    expect(chart.move).toHaveBeenCalledTimes(1);
  });
});

describe('a drag while the price axis grows wider', () => {
  it.each([
    ['an order', 'order', (chart: Chart) => chart.text()],
    ['a TP line', 'order', (chart: Chart) => chart.band()],
    ['a TP chip', 'position', (chart: Chart) => chart.button('tp')],
  ] as const)('goes on, and sends %s once, where it is dropped', async (_name, kind, grab) => {
    const chart = await mountChart(kind);
    const from = grab(chart);
    chart.mouse('mousedown', from);
    chart.mouse('mousemove', { x: from.x, y: 150 });
    const before = core.getPriceAxisWidth();
    core.setRenderOptions({ pricePrecision: 1e-10 });
    chart.redraw();
    expect(core.getPriceAxisWidth()).toBeGreaterThan(before);
    expect(chart.probe.priceLineManager.isDragging()).toBe(true);
    expect(chart.move).not.toHaveBeenCalled();
    expect(chart.bracketEnd).not.toHaveBeenCalled();
    const drop = { x: from.x, y: chart.priceToY(80) };
    chart.mouse('mousemove', drop);
    chart.mouse('mouseup', drop);
    const sent = [...chart.move.mock.calls, ...chart.bracketEnd.mock.calls];
    expect(sent).toHaveLength(1);
    expect(kind === 'order' && chart.move.mock.calls.length ? sent[0][1] : sent[0][0]).toBeCloseTo(80, 1);
  });
});

it.each([
  ['smaller', 6, () => core.resize(WIDTH, HEIGHT - 160)],
  ['the same size again', 60, () => core.resize(WIDTH, HEIGHT)],
] as const)('a TP line only pressed when the chart becomes %s', async (size, pull, resize) => {
  const chart = await mountChart();
  const at = chart.band();
  chart.touch('touchstart', at);
  resize();
  vi.advanceTimersByTime(100);
  for (const dy of [pull / 2, pull]) chart.touch('touchmove', { x: at.x, y: at.y - dy });
  chart.touch('touchend', { x: at.x, y: at.y - pull });
  expect(chart.bracketEnd).toHaveBeenCalledTimes(size === 'smaller' ? 0 : 1);
  vi.advanceTimersByTime(100);
  const again = chart.band();
  chart.slide('touch', again, { x: again.x, y: again.y + 25 });
  expect(chart.bracketEnd).toHaveBeenCalledTimes(size === 'smaller' ? 1 : 2);
});

it('keeps the size a host sets while a resize cancels its drag', async () => {
  const chart = await mountChart();
  const from = chart.text();
  chart.touch('touchstart', from);
  chart.touch('touchmove', { x: from.x, y: 150 });
  chart.moveEnd.mockImplementationOnce(() => core.resize(WIDTH - 100, HEIGHT - 80));
  core.resize(WIDTH, HEIGHT - 40);
  expect(chart.moveEnd).toHaveBeenCalledExactlyOnceWith(expect.any(String), false);
  expect(chart.probe.priceLineManager.options).toMatchObject({ width: WIDTH - 100, height: HEIGHT - 80 });
  expect(chart.move).not.toHaveBeenCalled();
});

it.each([
  ['TP line', 'order', (chart: Chart) => chart.band()],
  ['TP chip', 'position', (chart: Chart) => chart.button('tp')],
] as const)('draws no %s preview once the host ends the drag from its move callback', async (_name, kind, grab) => {
  const chart = await mountChart(kind);
  const onTPMove = vi.fn(() => core.resize(WIDTH, HEIGHT - 40));
  (chart.line as unknown as { onTPMove(callback: () => void): void }).onTPMove(onTPMove);
  chart.redraw();
  const from = grab(chart);
  chart.mouse('mousedown', from);
  for (const dy of [20, 40]) chart.mouse('mousemove', { x: from.x, y: from.y - dy });
  expect(onTPMove).toHaveBeenCalled();
  expect((core as unknown as { _bracketDragState: unknown })._bracketDragState).toBeNull();
  chart.mouse('mouseup', { x: from.x, y: from.y - 40 });
  expect(chart.bracketEnd).not.toHaveBeenCalled();
});

describe('a drag that brings no price of its own', () => {
  const tagLeft = (chart: Chart) =>
    (chart.main().getAttr('contentRefs') as { priceAxisRect: Konva.Rect }).priceAxisRect.getClientRect({ skipStroke: true }).x;

  it.each([
    ['an order', 'order', (chart: Chart) => chart.text()],
    ['a TP chip', 'position', (chart: Chart) => chart.button('tp')],
  ] as const)('draws the rebuild it held back once %s goes back', async (_name, kind, grab) => {
    const chart = await mountChart(kind);
    const from = grab(chart);
    chart.mouse('mousedown', from);
    chart.mouse('mousemove', { x: from.x, y: 150 });
    core.setRenderOptions({ pricePrecision: 1e-10 });
    chart.redraw();
    vi.advanceTimersByTime(100);
    const before = tagLeft(chart);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(chart.probe.priceLineManager.isDragging()).toBe(false);
    vi.advanceTimersByTime(100);
    expect(tagLeft(chart)).toBeLessThan(before - 5);
  });

  it('puts an order back that is dropped while its accepted cancel is unconfirmed', async () => {
    const chart = await mountChart();
    chart.cancel.mockResolvedValue(undefined);
    chart.click(chart.button('cancel'));
    await vi.advanceTimersByTimeAsync(0);
    chart.redraw();
    vi.advanceTimersByTime(100);
    const from = chart.text();
    const drop = { x: from.x, y: 150 };
    chart.mouse('mousedown', from);
    chart.mouse('mousemove', drop);
    core.setRenderOptions({ pricePrecision: 1e-10 });
    chart.redraw();
    vi.advanceTimersByTime(100);
    const before = tagLeft(chart);
    chart.mouse('mouseup', drop);
    vi.advanceTimersByTime(100);
    expect(chart.move).not.toHaveBeenCalled();
    expect(chart.main().getAttr('lineY')).toBeCloseTo(chart.priceToY(60), 5);
    expect(tagLeft(chart)).toBeLessThan(before - 5);
  });

  it('draws it after a TP chip is dropped on Scale', async () => {
    const chart = await mountChart('position');
    const position = chart.line as unknown as {
      setPartialEnabled(enabled: boolean): void;
      setBracketScale(config: object): { onBracketScale(callback: () => boolean): void };
    };
    position.setPartialEnabled(true);
    position.setBracketScale({ size: 370, lotSize: 1, tickSize: 0.5, minSize: 1 }).onBracketScale(() => true);
    chart.redraw();
    const from = chart.button('tp');
    chart.mouse('mousedown', from);
    chart.mouse('mousemove', { x: from.x + 20, y: from.y - 40 });
    chart.mouse('mousemove', { x: from.x + 55, y: from.y - 60 });
    core.setRenderOptions({ pricePrecision: 1e-10 });
    chart.redraw();
    vi.advanceTimersByTime(100);
    const before = tagLeft(chart);
    chart.mouse('mouseup', { x: from.x + 55, y: from.y - 60 });
    vi.advanceTimersByTime(100);
    expect((core as unknown as { bracketScale: { getPending(): unknown } }).bracketScale.getPending()).not.toBeNull();
    expect(tagLeft(chart)).toBeLessThan(before - 5);
    expect(chart.bracketEnd).not.toHaveBeenCalled();
  });

  it('asks for no frame once the chart is gone', async () => {
    const chart = await mountChart();
    const from = chart.text();
    chart.touch('touchstart', from);
    chart.touch('touchmove', { x: from.x, y: 150 });
    vi.advanceTimersByTime(100);
    const draw = vi.spyOn(core as unknown as { renderMainCanvas(): void }, 'renderMainCanvas');
    core.dispose();
    vi.advanceTimersByTime(100);
    expect(chart.moveEnd).toHaveBeenCalledExactlyOnceWith(expect.any(String), false);
    expect(draw).not.toHaveBeenCalled();
  });
});

it('still cancels an order when the chart is resized while its ✕ is held', async () => {
  const chart = await mountChart();
  const at = chart.button('cancel');
  chart.mouse('mousedown', at);
  core.resize(WIDTH + 1, HEIGHT);
  chart.mouse('mouseup', at);
  expect(chart.cancel).toHaveBeenCalledTimes(1);
});

it('clears the TP preview when a chip is pressed in place while its last change is unconfirmed', async () => {
  const chart = await mountChart('position');
  (chart.line as unknown as { setBrackets(brackets: object): void }).setBrackets({ takeProfit: 75 });
  chart.bracketEnd.mockResolvedValue(undefined);
  chart.redraw();
  const chip = chart.button('tp');
  const drop = { x: chip.x, y: chart.priceToY(85) };
  chart.mouse('mousedown', chip);
  chart.mouse('mousemove', drop);
  // Answered before the next frame: the raster here cannot draw the dimmed label of a call in flight.
  document.querySelector('.konvajs-content')!.dispatchEvent(
    new MouseEvent('mouseup', { bubbles: true, clientX: drop.x, clientY: drop.y, button: 0 }),
  );
  expect(chart.bracketEnd).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(0);
  chart.redraw();
  expect(chart.main().getAttr('boundData').actionState).toMatchObject({ isPending: true, isAwaitingCallback: false });
  const at = chart.button('tp');
  chart.mouse('mousedown', at);
  chart.mouse('mousemove', { x: at.x, y: at.y - 3 });
  expect((core as unknown as { _bracketDragState: unknown })._bracketDragState).not.toBeNull();
  chart.mouse('mouseup', { x: at.x, y: at.y - 3 });
  expect((core as unknown as { _bracketDragState: unknown })._bracketDragState).toBeNull();
  expect(chart.bracketEnd).toHaveBeenCalledTimes(1);
});

const HANDLES = [
  ['an order', 'order', (chart: Chart) => chart.text()],
  ['a TP line', 'order', (chart: Chart) => chart.band()],
  ['a TP chip', 'position', (chart: Chart) => chart.button('tp')],
] as const;

describe('a price axis that moves under a held line', () => {
  /** The price on screen for the held line: an order's own tag, or the TP preview's. */
  const drawnPrice = (chart: Chart) => {
    const preview = (core as unknown as { _bracketDragState: { price: number } | null })._bracketDragState;
    if (preview) return preview.price;
    const refs = chart.main().getAttr('contentRefs') as { priceAxisPrimaryText: Konva.Text };
    return Number(refs.priceAxisPrimaryText.text().replace(/,/g, ''));
  };
  const moves = [
    ['its range changes', () => core.setViewport({ ...VIEWPORT, priceMin: 10, priceMax: 130 })],
    ['an indicator pane shortens it', () => core.setUnifiedPaneLayout({
      panes: [
        { id: 'main', type: 'main', heightRatio: 0.7, yMin: 0, yMax: 0, fixedRange: false },
        { id: 'pane_1', type: 'indicator', heightRatio: 0.3, yMin: 0, yMax: 100, fixedRange: true },
      ],
      timeAxisHeight: TIME_AXIS_HEIGHT,
    })],
  ] as const;

  describe.each(HANDLES)('%s', (_name, kind, grab) => {
    it.each(moves)('sends the price last drawn when %s', async (_move, moveAxis) => {
      const chart = await mountChart(kind);
      core.setRenderOptions({ pricePrecision: 1e-6 });
      chart.redraw();
      const from = grab(chart);
      const held = { x: from.x, y: chart.priceToY(80) };
      chart.mouse('mousedown', from);
      chart.mouse('mousemove', { x: from.x, y: from.y - 10 });
      chart.mouse('mousemove', held);
      moveAxis();
      chart.redraw();
      vi.advanceTimersByTime(100);
      const drawn = drawnPrice(chart);
      if (_name === 'an order') expect(chart.main().getAttr('lineY')).toBeCloseTo(chart.priceToY(drawn), 2);
      chart.mouse('mouseup', held);
      const sent = [...chart.move.mock.calls.map((call) => call[1]), ...chart.bracketEnd.mock.calls.map((call) => call[0])];
      expect(sent).toHaveLength(1);
      expect(sent[0]).toBeCloseTo(drawn, 5);
      expect(sent[0]).toBeCloseTo(80, 0);
    });
  });

  it('keeps a held order on its price in a frame that only changes the panes', async () => {
    const chart = await mountChart();
    const from = chart.text();
    chart.mouse('mousedown', from);
    chart.mouse('mousemove', { x: from.x, y: chart.priceToY(80) });
    moves[1][1]();
    core.paint(DIRTY.LAYOUT);
    expect(chart.main().getAttr('lineY')).toBeCloseTo(chart.priceToY(drawnPrice(chart)), 2);
  });

  it('sends nothing for an order only pressed while the axis moves', async () => {
    const chart = await mountChart();
    const from = chart.text();
    chart.mouse('mousedown', from);
    moves[0][1]();
    chart.redraw();
    chart.mouse('mouseup', from);
    expect(chart.move).not.toHaveBeenCalled();
    expect(chart.moveEnd.mock.calls).toEqual([[expect.any(String), false]]);
    vi.advanceTimersByTime(100);
    expect(chart.main().getAttr('lineY')).toBeCloseTo(chart.priceToY(60), 5);
  });

  it('sends nothing when the price drawn has left the visible scale', async () => {
    const chart = await mountChart();
    const from = chart.text();
    const held = { x: from.x, y: chart.priceToY(80) };
    chart.mouse('mousedown', from);
    chart.mouse('mousemove', held);
    core.setViewport({ ...VIEWPORT, priceMin: 0, priceMax: 70 });
    chart.redraw();
    chart.mouse('mouseup', held);
    expect(chart.move).not.toHaveBeenCalled();
  });
});

describe('line updates that arrive during a drag', () => {
  it('draws an order at the price it moved to once the drag is cancelled', async () => {
    const chart = await mountChart();
    const from = chart.text();
    chart.mouse('mousedown', from);
    chart.mouse('mousemove', { x: from.x, y: 150 });
    (chart.line as unknown as { setPrice(price: number): void }).setPrice(50);
    chart.redraw();
    expect(chart.probe.priceLineManager.isDragging()).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    vi.advanceTimersByTime(100);
    expect(chart.main().getAttr('lineY')).toBeCloseTo(chart.priceToY(50), 5);
    expect(chart.move).not.toHaveBeenCalled();
  });

  it('draws what a chart pan held back', async () => {
    const chart = await mountChart();
    chart.mouse('mousedown', { x: 300, y: 300 });
    chart.mouse('mousemove', { x: 260, y: 300 });
    (chart.line as unknown as { setPrice(price: number): void }).setPrice(50);
    chart.redraw();
    chart.mouse('mouseup', { x: 260, y: 300 });
    vi.advanceTimersByTime(100);
    expect(chart.main().getAttr('lineY')).toBeCloseTo(chart.priceToY(50), 5);
  });

  it.each(HANDLES)('ends the drag of %s unsent once its line has left', async (name, kind, grab) => {
    const chart = await mountChart(kind);
    const from = grab(chart);
    chart.mouse('mousedown', from);
    chart.mouse('mousemove', { x: from.x, y: from.y - 10 });
    chart.mouse('mousemove', { x: from.x, y: 150 });
    core.setOrderLines([]);
    core.setPositionLines([]);
    core.paint(DIRTY.FULL);
    expect(chart.probe.priceLineManager.isDragging()).toBe(false);
    chart.mouse('mouseup', { x: from.x, y: 150 });
    vi.advanceTimersByTime(100);
    expect(chart.move).not.toHaveBeenCalled();
    expect(chart.bracketEnd).not.toHaveBeenCalled();
    expect(chart.moveEnd.mock.calls).toEqual(name === 'an order' ? [[expect.any(String), false]] : []);
    expect(chart.probe.priceLineManager.cachedLineGroups.size).toBe(0);
  });

  type Line = {
    setEditable(on: boolean): void;
    setBrackets(brackets: object): void;
    setBracketsEditable(on: boolean): void;
    setPartialEnabled(on: boolean): void;
    setPositionData(data: object): void;
  };
  it.each([
    ['an order made read-only', 0, (line: Line) => line.setEditable(false)],
    ['a TP that was removed', 1, (line: Line) => line.setBrackets({ stopLoss: 40 })],
    ['a TP line made read-only', 1, (line: Line) => line.setBracketsEditable(false)],
    ['a TP chip whose position flipped', 2, (line: Line) => line.setPositionData({ entryPrice: 60, notional: 60, isLong: false })],
    ['a TP chip whose partial sizes changed', 2, (line: Line) => line.setPartialEnabled(true)],
  ] as const)('ends the drag of %s unsent', async (_name, handle, change) => {
    const [, kind, grab] = HANDLES[handle];
    const chart = await mountChart(kind);
    const from = grab(chart);
    chart.mouse('mousedown', from);
    chart.mouse('mousemove', { x: from.x, y: from.y - 10 });
    chart.mouse('mousemove', { x: from.x, y: 150 });
    expect(chart.probe.priceLineManager.isDragging()).toBe(true);
    change(chart.line as unknown as Line);
    chart.redraw();
    expect(chart.probe.priceLineManager.isDragging()).toBe(false);
    chart.mouse('mouseup', { x: from.x, y: 150 });
    expect(chart.move).not.toHaveBeenCalled();
    expect(chart.bracketEnd).not.toHaveBeenCalled();
  });

  describe('of a TP line whose last move is unconfirmed', () => {
    const drag = (chart: Chart, y: number) => {
      const from = chart.band();
      chart.mouse('mousedown', from);
      chart.mouse('mousemove', { x: from.x, y: from.y - 10 });
      chart.mouse('mousemove', { x: from.x, y });
    };
    const moveOnce = async () => {
      const chart = await mountChart();
      chart.bracketEnd.mockResolvedValue(undefined);
      drag(chart, 100);
      // Answered before the next frame: the raster here cannot draw the dimmed label of a call in flight.
      document.querySelector('.konvajs-content')!.dispatchEvent(
        new MouseEvent('mouseup', { bubbles: true, clientX: 30, clientY: 100, button: 0 }),
      );
      await vi.advanceTimersByTimeAsync(0);
      chart.redraw();
      expect(chart.bracketEnd).toHaveBeenCalledTimes(1);
      const update = (brackets: object) => {
        (chart.line as unknown as { setBrackets(next: object): void }).setBrackets(brackets);
        chart.redraw();
      };
      return { chart, update };
    };
    /** Moves the TP line once, then holds it again while the host has yet to show the first move. */
    const holdAgain = async () => {
      const { chart, update } = await moveOnce();
      drag(chart, 60);
      expect(chart.probe.priceLineManager.isDragging()).toBe(true);
      return { chart, update };
    };
    const isTakeProfitDrawn = (chart: Chart) =>
      [...chart.probe.priceLineManager.cachedLineGroups.values()].some(
        (group) => group.getAttr('boundData').bracketOf?.bracketType === 'tp',
      );

    it('starts no drag of a TP the host has removed, and stops drawing it', async () => {
      const { chart, update } = await moveOnce();
      const at = chart.band();
      update({ stopLoss: 40 });
      expect(isTakeProfitDrawn(chart)).toBe(true);
      chart.mouse('mousedown', at);
      chart.mouse('mousemove', { x: at.x, y: at.y - 10 });
      expect(chart.probe.priceLineManager.isDragging()).toBe(false);
      chart.mouse('mousemove', { x: at.x, y: 60 });
      chart.mouse('mouseup', { x: at.x, y: 60 });
      expect(chart.bracketEnd).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(3_000);
      chart.redraw();
      expect(isTakeProfitDrawn(chart)).toBe(false);
    });

    it('starts no drag when the TP leaves between the press and the pull', async () => {
      const { chart, update } = await moveOnce();
      const at = chart.band();
      chart.mouse('mousedown', at);
      update({ stopLoss: 40 });
      chart.mouse('mousemove', { x: at.x, y: at.y - 10 });
      chart.mouse('mousemove', { x: at.x, y: 60 });
      chart.mouse('mouseup', { x: at.x, y: 60 });
      expect(chart.bracketEnd).toHaveBeenCalledTimes(1);
    });

    it('ends the drag unsent when the host removes the TP', async () => {
      const { chart, update } = await holdAgain();
      update({ stopLoss: 40 });
      expect(chart.probe.priceLineManager.isDragging()).toBe(false);
      chart.mouse('mouseup', { x: 30, y: 60 });
      expect(chart.bracketEnd).toHaveBeenCalledTimes(1);
    });

    it('lets the order be cancelled once a later move is confirmed', async () => {
      const { chart } = await moveOnce();
      chart.move.mockResolvedValue(undefined);
      const from = chart.text();
      chart.mouse('mousedown', from);
      chart.mouse('mousemove', { x: from.x, y: from.y + 20 });
      chart.mouse('mousemove', { x: from.x, y: from.y + 40 });
      document.querySelector('.konvajs-content')!.dispatchEvent(
        new MouseEvent('mouseup', { bubbles: true, clientX: from.x, clientY: from.y + 40, button: 0 }),
      );
      await vi.advanceTimersByTimeAsync(0);
      chart.redraw();
      chart.click(chart.button('cancel'));
      expect(chart.cancel).not.toHaveBeenCalled();
      (chart.line as unknown as { setPrice(price: number): void }).setPrice(chart.move.mock.lastCall![1] as number);
      chart.redraw();
      expect(isTakeProfitDrawn(chart)).toBe(true);
      chart.click(chart.button('cancel'));
      expect(chart.cancel).toHaveBeenCalledTimes(1);
    });

    it('goes on with the drag when the host shows the first move', async () => {
      const { chart, update } = await holdAgain();
      update({ takeProfit: chart.bracketEnd.mock.calls[0]![0] as number, stopLoss: 40 });
      expect(chart.probe.priceLineManager.isDragging()).toBe(true);
    });
  });

  it.each(HANDLES)('goes on with the drag of %s when its size, PnL or price changes', async (_name, kind, grab) => {
    const chart = await mountChart(kind);
    const from = grab(chart);
    chart.mouse('mousedown', from);
    chart.mouse('mousemove', { x: from.x, y: from.y - 10 });
    chart.mouse('mousemove', { x: from.x, y: 150 });
    const line = chart.line as unknown as { setPrice(price: number): void; setQuantity(size: string): void };
    line.setQuantity('120');
    line.setPrice(55);
    chart.redraw();
    chart.mouse('mouseup', { x: from.x, y: 150 });
    expect(chart.move.mock.calls.length + chart.bracketEnd.mock.calls.length).toBe(1);
  });

  it('goes on with a drag while another line comes and goes', async () => {
    const chart = await mountChart();
    const from = chart.text();
    chart.mouse('mousedown', from);
    chart.mouse('mousemove', { x: from.x, y: 150 });
    const other = await api.createOrderLine();
    other.setPrice(20).setText('Limit').setQuantity('1');
    chart.redraw();
    other.remove();
    chart.redraw();
    chart.mouse('mouseup', { x: from.x, y: 150 });
    expect(chart.move).toHaveBeenCalledTimes(1);
  });
});
