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
  if (kind === 'order') {
    const line = await api.createOrderLine();
    line.setCancellable(true).onCancel(cancel).onMove(move).setBrackets({ takeProfit: 75, stopLoss: 40 })
      .setBracketsEditable(true).onTPMoveEnd(bracketEnd).onSLMoveEnd(bracketEnd);
    line.setPrice(60).setText('Limit').setQuantity('370').setLineLength(50);
  } else {
    const line = await api.createPositionLine();
    line.onClose(close).onReverse(reverse).setBrackets({}).onTPMoveEnd(bracketEnd).onSLMoveEnd(bracketEnd);
    line.setPrice(60).setText('Long').setQuantity('370').setLineLength(50);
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
    band, bracketEnd, button, cancel, click, close, main, mouse, move, moveEnd, probe, redraw, reverse, slide, text, touch,
    priceToY: (price: number) => probe.priceLineManager.options.priceToY(price),
  };
}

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

  it('acts when a tick rebuilt the label between the press and the release', async () => {
    const { button, cancel, main, mouse, redraw } = await mountChart();
    const at = button('cancel');
    mouse('mousedown', at);
    const pressed = main();
    core.setPriceLines([
      { id: 'last', price: 20, color: '#00ff00', lineStyle: 'dotted', label: { primaryText: '20', backgroundColor: '#00ff00', textColor: '#000000' } },
    ]);
    redraw();
    expect(main()).not.toBe(pressed);
    mouse('mouseup', at);
    expect(cancel).toHaveBeenCalledTimes(1);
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

  it('moves no order for a finger that ends below the chart', async () => {
    const { move, slide, text } = await mountChart();
    slide('touch', text(), { x: text().x, y: HEIGHT + 60 });
    expect(move).not.toHaveBeenCalled();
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
