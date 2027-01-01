// @vitest-environment jsdom
import type { Canvas } from '@napi-rs/canvas';
import type Konva from 'konva';
import type { UserDrawing } from '../drawings';

import { createCanvas } from '@napi-rs/canvas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_USER_DRAWING_STYLE } from '../drawings';
import { createUserDrawingState } from '../drawings/input';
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
  onTradeLabelsPainted.mockClear();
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

const onTradeLabelsPainted = vi.fn();

async function harness(kind: 'order' | 'position', { brackets = false, bracketsEditable = false, linePrice = 50 } = {}) {
  const container = document.createElement('div');
  document.body.append(container);
  const action = vi.fn();
  core = new ChartCore({ container, width: 390, height: 480, margins: { left: 8, top: 0, right: 76, bottom: 32 },
    renderOptions: { showVolume: false, upColor: '#00ff00' }, isAutoScale: () => false,
    onOrderCancel: action, onOrderMove: action, onPositionClose: action, onTradeLabelsPainted });
  core.setBars(Array.from({ length: 30 }, (_, i) => ({ time: i * HOUR, open: 40, high: 80, low: 20, close: 60, volume: 1 })));
  core.setViewport(VIEWPORT);
  api = new TealchartApi('BTCUSD', '60');
  const line = kind === 'order' ? await api.createOrderLine() : await api.createPositionLine();
  if (kind === 'order') (line as Awaited<ReturnType<TealchartApi['createOrderLine']>>).setCancellable(true).onCancel(action).onMove(action);
  else (line as Awaited<ReturnType<TealchartApi['createPositionLine']>>).onClose(action);
  if (brackets) line.setBrackets({ takeProfit: 70, stopLoss: 30 }).onTPClick(action);
  if (bracketsEditable && kind === 'order') {
    (line as Awaited<ReturnType<TealchartApi['createOrderLine']>>)
      .setBrackets({ takeProfit: 95, stopLoss: 30 })
      .setBracketsEditable(true)
      .onTPMoveEnd(action)
      .onSLMoveEnd(action);
  }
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

  // TEAL-1393 reversed this for a mouse on candles at least 5 px apart: the gap counts as its candle, so
  // the hover does not switch there. A finger, and candles closer together, keep the body-wide hit.
  it.each([
    ['mouse', 30, false],
    ['mouse', 100, true],
    ['touch', 30, true],
  ] as const)('gap between two candles, %s tap, %i bars across: trades stay in front %s', async (source, count, inFront) => {
    const { probe, tap, touch, onCandle } = await harness('order', { linePrice: CLEAR_OF_CANDLES });
    const viewport = { ...VIEWPORT, endTime: count * HOUR };
    core.setViewport(viewport);
    core.paint(DIRTY.FULL);
    const x = (index: number) => probe.renderer.publicTimeToX(index * HOUR, viewport);
    const gap = (x(20) + x(21)) / 2;
    if (source === 'mouse') tap(gap, onCandle.y);
    else { touch('touchstart', gap, onCandle.y); touch('touchend', gap, onCandle.y); }
    expect(probe.tradeLinesInFront).toBe(inFront);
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

// TEAL-667: an order's dotted line is drawn, not a control. A tap on it is the chart's, exactly
// as if the line were not there; only the label and the axis tag claim a tap.
describe('a tap on a bare trade line is a canvas tap', () => {
  // Konva drags are driven through its own events, as jsdom has no pointer geometry for them.
  const drag = (stage: Konva.Stage, handle: Konva.Node, dy: number) => {
    const start = handle.getClientRect({ skipStroke: true });
    const x = start.x + start.width / 2;
    const y = start.y + start.height / 2;
    const pointer = vi.spyOn(stage, 'getPointerPosition').mockReturnValue({ x, y });
    handle.fire('dragstart');
    pointer.mockReturnValue({ x, y: y + dy });
    handle.fire('dragmove');
    handle.fire('dragend', { evt: new MouseEvent('mouseup') });
    pointer.mockRestore();
  };
  const selectedLineId = (probe: { priceLineManager: unknown }) =>
    (probe.priceLineManager as unknown as { selectedLineId: string | null }).selectedLineId;
  const touchCrosshairLocked = () => (core as unknown as { eventManager: { touchCrosshairLocked: boolean } }).eventManager
    .touchCrosshairLocked;

  it.each(['mouse', 'touch'] as const)('leaves raised candles on top and selects nothing on a %s tap', async (source) => {
    const { action, probe, tap, touch, onCandle, labelGroup } = await harness('order', { linePrice: CLEAR_OF_CANDLES });
    tap(onCandle.x, onCandle.y);
    expect(probe.tradeLinesInFront).toBe(false);
    // Past the double-tap window, so the next tap is a single one.
    vi.advanceTimersByTime(400);
    const y = labelGroup().getAttr('lineY') as number;
    if (source === 'mouse') tap(290, y);
    else { touch('touchstart', 290, y); touch('touchend', 290, y); }
    expect(probe.tradeLinesInFront).toBe(false);
    expect(selectedLineId(probe)).toBeNull();
    expect(action).not.toHaveBeenCalled();
    if (source === 'touch') expect(touchCrosshairLocked()).toBe(true);
  });

  it('raises candles from a tap where the line crosses a candle, as with no line there', async () => {
    const { probe, tap, candleX, labelGroup } = await harness('order');
    tap(candleX(2), labelGroup().getAttr('lineY') as number);
    expect(probe.tradeLinesInFront).toBe(false);
  });

  it('still drags the order from its label', async () => {
    const { action, probe, labelGroup } = await harness('order', { linePrice: CLEAR_OF_CANDLES });
    const handle = labelGroup().findOne((node: Konva.Node) => node.draggable())!;
    drag(probe.stage, handle, 40);
    expect(action).toHaveBeenCalledTimes(1);
  });

  describe('an editable TP/SL line band', () => {
    const tpBandNode = (probe: { stage: Konva.Stage; priceLineManager: { cachedLineGroups: Map<string, Konva.Group> } }) => {
      // Konva hit-tests its drawn hit canvas, so the band must be drawn before the first press.
      probe.stage.getLayers().forEach((layer) => layer.draw());
      for (const group of probe.priceLineManager.cachedLineGroups.values()) {
        const band = group.findOne((node: Konva.Node) => node.getAttr('tealchartDragOnly') === true) as Konva.Rect | undefined;
        if (band && (group.getAttr('boundData') as { bracketOf?: { bracketType: string } }).bracketOf?.bracketType === 'tp')
          return band;
      }
      throw new Error('no TP line band');
    };
    const tpBand = (probe: Parameters<typeof tpBandNode>[0]) => tpBandNode(probe).getClientRect({ skipStroke: true });

    it.each(['mouse', 'touch'] as const)('gives a %s tap to the chart and selects nothing', async (source) => {
      const { action, probe, tap, touch } = await harness('order', { bracketsEditable: true, linePrice: CLEAR_OF_CANDLES });
      const band = tpBand(probe);
      // Left of the order's label row, which sits over the band beside it; candles are far below.
      const x = 30;
      const y = band.y + band.height / 2;
      expect((core as unknown as { isOverKonvaDragOnlyElement(x: number, y: number): boolean }).isOverKonvaDragOnlyElement(x, y)).toBe(true);
      if (source === 'mouse') tap(x, y);
      else { touch('touchstart', x, y); touch('touchend', x, y); }
      expect(selectedLineId(probe)).toBeNull();
      expect(probe.tradeLinesInFront).toBe(true);
      expect((probe.priceLineManager as unknown as { isDragging(): boolean }).isDragging()).toBe(false);
      expect(action).not.toHaveBeenCalled();
      if (source === 'touch') expect(touchCrosshairLocked()).toBe(true);
    });

    it('gives a touch that travels its commit distance to the drag, not the chart', async () => {
      const { probe, touch } = await harness('order', { bracketsEditable: true, linePrice: CLEAR_OF_CANDLES });
      const band = tpBand(probe);
      // Left of the order's label row, which sits over the band beside it; candles are far below.
      const x = 30;
      const y = band.y + band.height / 2;
      touch('touchstart', x, y);
      touch('touchend', x, y + 6);
      expect(touchCrosshairLocked()).toBe(false);
    });

    it('still drags the TP from the band', async () => {
      const { probe } = await harness('order', { bracketsEditable: true, linePrice: CLEAR_OF_CANDLES });
      const moveEnd = vi.spyOn(core as unknown as { handleBracketMoveEnd: (...args: unknown[]) => void }, 'handleBracketMoveEnd');
      drag(probe.stage, tpBandNode(probe), 40);
      expect(moveEnd).toHaveBeenCalledTimes(1);
      expect(moveEnd.mock.calls[0][0]).toBe('tp');
    });

    it('drags nothing when the order closes between the press and the pull, and draws the change on release', async () => {
      const { probe, mouse } = await harness('order', { bracketsEditable: true, linePrice: CLEAR_OF_CANDLES });
      const moveEnd = vi.spyOn(core as unknown as { handleBracketMoveEnd: (...args: unknown[]) => void }, 'handleBracketMoveEnd');
      const band = tpBand(probe);
      const x = 30;
      const y = band.y + band.height / 2;
      mouse('mousedown', x, y);
      core.setOrderLines([]);
      core.paint(DIRTY.LINES);
      mouse('mousemove', x, y + 20);
      mouse('mousemove', x, y + 40);
      mouse('mouseup', x, y + 40);
      expect(moveEnd).not.toHaveBeenCalled();
      expect(probe.priceLineManager.cachedLineGroups.size).toBe(0);
    });

    const lastTrade = (price: number) => {
      core.setPriceLines([
        { id: 'last', price, color: '#00ff00', lineStyle: 'dotted', label: { primaryText: String(price), backgroundColor: '#00ff00', textColor: '#000000' } },
      ]);
      core.paint(DIRTY.LINES);
    };

    it.each([
      ['the window loses focus', () => window.dispatchEvent(new Event('blur'))],
      ['another element loses focus', () => document.body.dispatchEvent(new FocusEvent('blur'))],
    ] as const)('commits only at the release when %s during a drag with a rebuild owed', async (_name, interrupt) => {
      const { probe, mouse } = await harness('order', { bracketsEditable: true, linePrice: CLEAR_OF_CANDLES });
      lastTrade(60);
      const moveEnd = vi.spyOn(core as unknown as { handleBracketMoveEnd: (...args: unknown[]) => void }, 'handleBracketMoveEnd');
      const band = tpBand(probe);
      const x = 30;
      const y = band.y + band.height / 2;
      const priceAt = (py: number) => (probe.priceLineManager as unknown as { options: { yToPrice(y: number): number } }).options.yToPrice(py);
      mouse('mousedown', x, y);
      lastTrade(61);
      mouse('mousemove', x, y + 20);
      interrupt();
      vi.advanceTimersByTime(20);
      expect(moveEnd).not.toHaveBeenCalled();
      mouse('mousemove', x, y + 40);
      mouse('mouseup', x, y + 40);
      expect(moveEnd).toHaveBeenCalledTimes(1);
      expect(moveEnd.mock.calls[0]).toContainEqual(expect.closeTo(priceAt(y + 40), 5));
    });

    it('keeps a touch drag going when a second finger lifts with a rebuild owed', async () => {
      const { probe, touch } = await harness('order', { bracketsEditable: true, linePrice: CLEAR_OF_CANDLES });
      lastTrade(60);
      const moveEnd = vi.spyOn(core as unknown as { handleBracketMoveEnd: (...args: unknown[]) => void }, 'handleBracketMoveEnd');
      const band = tpBand(probe);
      const x = 30;
      const y = band.y + band.height / 2;
      touch('touchstart', x, y);
      lastTrade(61);
      touch('touchmove', x, y + 20);
      const lift = new Event('touchend', { bubbles: true });
      Object.defineProperties(lift, { touches: { value: [{ identifier: 1, clientX: x, clientY: y + 20 }] },
        changedTouches: { value: [{ identifier: 2, clientX: 200, clientY: 300 }] } });
      document.body.dispatchEvent(lift);
      vi.advanceTimersByTime(20);
      expect(moveEnd).not.toHaveBeenCalled();
      touch('touchmove', x, y + 40);
      touch('touchend', x, y + 40);
      expect(moveEnd).toHaveBeenCalledTimes(1);
    });

    it('drags nothing when the TP goes between the press and the pull but its order stays', async () => {
      const { probe, mouse } = await harness('order', { bracketsEditable: true, linePrice: CLEAR_OF_CANDLES });
      const moveEnd = vi.spyOn(core as unknown as { handleBracketMoveEnd: (...args: unknown[]) => void }, 'handleBracketMoveEnd');
      const band = tpBand(probe);
      const x = 30;
      const y = band.y + band.height / 2;
      mouse('mousedown', x, y);
      const [order] = getTealchartApiLineRenderSnapshot(api).orderLines;
      core.setOrderLines([{ ...order, brackets: { stopLoss: 30 } }]);
      core.paint(DIRTY.LINES);
      mouse('mousemove', x, y + 20);
      mouse('mousemove', x, y + 40);
      mouse('mouseup', x, y + 40);
      expect(moveEnd).not.toHaveBeenCalled();
      expect(() => tpBandNode(probe)).toThrow('no TP line band');
    });

    // A tick rewrites the last-trade tag, which rebuilds every line; the press must keep its band.
    it.each(['mouse', 'touch'] as const)('still drags the TP when a tick lands between a %s press and the pull', async (source) => {
      const { probe, mouse, touch } = await harness('order', { bracketsEditable: true, linePrice: CLEAR_OF_CANDLES });
      lastTrade(60);
      const moveEnd = vi.spyOn(core as unknown as { handleBracketMoveEnd: (...args: unknown[]) => void }, 'handleBracketMoveEnd');
      const band = tpBand(probe);
      const x = 30;
      const y = band.y + band.height / 2;
      const [press, move, release] =
        source === 'mouse' ? (['mousedown', 'mousemove', 'mouseup'] as const) : (['touchstart', 'touchmove', 'touchend'] as const);
      const send = source === 'mouse' ? mouse : touch;
      send(press, x, y);
      lastTrade(61);
      send(move, x, y + 20);
      send(move, x, y + 40);
      send(release, x, y + 40);
      expect(moveEnd).toHaveBeenCalledTimes(1);
      expect(moveEnd.mock.calls[0][0]).toBe('tp');
    });
  });
});

// TEAL-752: the hover cursor is the click routing at the point (PLOT_INPUT_LAYERS.md), resolved once a
// frame. The layer table's cursors are pinned in plotInputLayers.parity.test.ts; these are the pieces
// it does not mount.
describe('hover cursor', () => {
  const hoverAt = (target: Element, x: number, y: number) => {
    target.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: x, clientY: y }));
    vi.advanceTimersByTime(20);
  };
  const centre = (rect: { x: number; y: number; width: number; height: number }) => ({
    x: rect.x + rect.width / 2,
    y: rect.y + rect.height / 2,
  });

  it.each(['order', 'position'] as const)('shows the pointer over a %s label and its action button', async (kind) => {
    const { probe, labelGroup, actionButton, emptyPlot } = await harness(kind, { linePrice: CLEAR_OF_CANDLES });
    probe.stage.getLayers().forEach((layer) => layer.draw());
    const target = probe.chartContainer.querySelector('.konvajs-content')!;
    const refs = labelGroup().getAttr('contentRefs') as { segmentRects: Konva.Rect[] };
    // A position's body is no Konva target, yet a click there selects it.
    const body = centre(refs.segmentRects[0].getClientRect({ skipStroke: true }));
    hoverAt(target, body.x, body.y);
    expect(probe.chartContainer.style.cursor).toBe('pointer');
    hoverAt(target, emptyPlot.x, emptyPlot.y);
    expect(probe.chartContainer.style.cursor).toBe('crosshair');
    const button = centre(actionButton());
    hoverAt(target, button.x, button.y);
    expect(probe.chartContainer.style.cursor).toBe('pointer');
  });

  it('keeps the pointer over an order label after a click on it ends its eager drag', async () => {
    const { probe, tap, labelGroup } = await harness('order', { linePrice: CLEAR_OF_CANDLES });
    probe.stage.getLayers().forEach((layer) => layer.draw());
    const target = probe.chartContainer.querySelector('.konvajs-content')!;
    const refs = labelGroup().getAttr('contentRefs') as { segmentRects: Konva.Rect[] };
    const body = centre(refs.segmentRects[0].getClientRect({ skipStroke: true }));
    const dragEnds = vi.fn();
    labelGroup().find((node: Konva.Node) => node.draggable()).forEach((node) => node.on('dragend', dragEnds));
    hoverAt(target, body.x, body.y);
    tap(body.x, body.y);
    expect(dragEnds).toHaveBeenCalled();
    expect(probe.chartContainer.style.cursor).toBe('pointer');
  });

  it('keeps the pointer over a position label after a click that EventManager holds', async () => {
    const { probe, tap, labelGroup } = await harness('position', { linePrice: CLEAR_OF_CANDLES });
    probe.stage.getLayers().forEach((layer) => layer.draw());
    const target = probe.chartContainer.querySelector('.konvajs-content')!;
    const refs = labelGroup().getAttr('contentRefs') as { segmentRects: Konva.Rect[] };
    const body = centre(refs.segmentRects[0].getClientRect({ skipStroke: true }));
    hoverAt(target, body.x, body.y);
    tap(body.x, body.y);
    expect(probe.chartContainer.style.cursor).toBe('pointer');
  });

  it('keeps the resize cursor when a press on the price axis ends there', async () => {
    const { probe, tap } = await harness('order', { linePrice: CLEAR_OF_CANDLES });
    const target = probe.chartContainer.querySelector('.konvajs-content')!;
    hoverAt(target, 350, 20);
    tap(350, 20);
    expect(probe.chartContainer.style.cursor).toBe('ns-resize');
  });

  it('shows the pointer over a TP/SL chip and an editable TP/SL band', async () => {
    const { probe } = await harness('order', { bracketsEditable: true, linePrice: CLEAR_OF_CANDLES });
    probe.stage.getLayers().forEach((layer) => layer.draw());
    const target = probe.chartContainer.querySelector('.konvajs-content')!;
    const orderGroup = [...probe.priceLineManager.cachedLineGroups.values()].find(
      (group) => (group.getAttr('contentRefs') as { buttonRects?: Konva.Rect[] } | undefined)?.buttonRects?.length === 3,
    )!;
    const chip = centre((orderGroup.getAttr('contentRefs') as { buttonRects: Konva.Rect[] }).buttonRects[1].getClientRect({ skipStroke: true }));
    hoverAt(target, chip.x, chip.y);
    expect(probe.chartContainer.style.cursor).toBe('pointer');
    const band = [...probe.priceLineManager.cachedLineGroups.values()]
      .map((group) => group.findOne((node: Konva.Node) => node.getAttr('tealchartDragOnly') === true) as Konva.Rect | undefined)
      .find(Boolean)!
      .getClientRect({ skipStroke: true });
    hoverAt(target, 30, band.y + band.height / 2);
    expect(probe.chartContainer.style.cursor).toBe('pointer');
    hoverAt(target, 30, band.y + band.height / 2 + 40);
    expect(probe.chartContainer.style.cursor).toBe('crosshair');
  });

  it('keeps the price axis its resize cursor, a trade tag there included', async () => {
    const { probe, labelGroup } = await harness('order', { linePrice: CLEAR_OF_CANDLES });
    const target = probe.chartContainer.querySelector('.konvajs-content')!;
    hoverAt(target, 350, labelGroup().getAttr('lineY') as number);
    expect(probe.chartContainer.style.cursor).toBe('ns-resize');
  });

  it('runs one Konva hit test a frame however many moves arrive', async () => {
    const { probe, actionButton, emptyPlot, onCandle } = await harness('order', { linePrice: CLEAR_OF_CANDLES });
    probe.stage.getLayers().forEach((layer) => layer.draw());
    const intersections = vi.spyOn(probe.stage, 'getIntersection');
    const candleHits = vi.spyOn(core as unknown as { isCandleAtPoint(x: number, y: number): boolean }, 'isCandleAtPoint');
    const button = centre(actionButton());
    for (const point of [emptyPlot, button, onCandle]) {
      intersections.mockClear();
      candleHits.mockClear();
      // Straight to the chart container: Konva's own content listener is not the hover path.
      for (let move = 0; move < 5; move += 1) {
        probe.chartContainer.dispatchEvent(
          new MouseEvent('mousemove', { bubbles: true, clientX: point.x + move * 0.1, clientY: point.y }),
        );
      }
      vi.advanceTimersByTime(20);
      expect(intersections).toHaveBeenCalledTimes(1);
      expect(candleHits).toHaveBeenCalledTimes(1);
    }
  });

  it('writes style.cursor only when the cursor changes', async () => {
    const { probe, actionButton, emptyPlot } = await harness('order', { linePrice: CLEAR_OF_CANDLES });
    probe.stage.getLayers().forEach((layer) => layer.draw());
    const target = probe.chartContainer.querySelector('.konvajs-content')!;
    const writes: string[] = [];
    for (const style of [probe.chartContainer.style, probe.stage.container().style]) {
      let value = style.cursor;
      Object.defineProperty(style, 'cursor', {
        configurable: true,
        get: () => value,
        set: (next: string) => {
          writes.push(next);
          value = next;
        },
      });
    }
    const button = centre(actionButton());
    for (const point of [emptyPlot, emptyPlot, button, button, button, emptyPlot, emptyPlot]) hoverAt(target, point.x, point.y);
    // Two elements carry the cursor, so each change is two writes.
    expect(writes).toEqual(['pointer', 'pointer', 'crosshair', 'crosshair']);
  });
});

// TEAL-1393: a candle is clickable, so it hovers like a label wherever its click can re-order something.
describe('hovering a candle', () => {
  type Harness = Awaited<ReturnType<typeof harness>>;
  const inner = () => core as unknown as {
    crosshair: { visible: boolean };
    options: { onIndicatorReadoutTimeChange?: (time?: number) => void };
    viewport: typeof VIEWPORT;
  };
  const hover = ({ mouse, probe }: Harness, x: number, y: number) => {
    mouse('mousemove', x, y);
    return { visible: inner().crosshair.visible, cursor: probe.chartContainer.style.cursor };
  };
  const HIDDEN = { visible: false, cursor: 'pointer' };
  const SHOWN = { visible: true, cursor: 'crosshair' };
  const removeLines = () => {
    core.setOrderLines([]);
    core.paint(DIRTY.FULL);
  };
  const drawings = (overrides: object) =>
    core.setUserDrawingState({
      ...createUserDrawingState({ activeTool: 'select' }),
      drawings: [{
        id: 'trend', kind: 'trendLine', paneId: 'main', extend: 'none', visible: true, locked: false,
        points: [{ time: HOUR, price: 97 }, { time: 3 * HOUR, price: 97 }],
        createdAt: 0, updatedAt: 0, style: { ...DEFAULT_USER_DRAWING_STYLE }, ...overrides,
      } as UserDrawing],
    });
  /** The bar the study readouts are on: undefined is the latest one, as with no crosshair. */
  const trackReadout = () => {
    const readout: { bar?: number } = {};
    inner().options.onIndicatorReadoutTimeChange = (time) => {
      readout.bar = time === undefined ? undefined : Math.round(time / HOUR);
    };
    return readout;
  };

  it.each([true, false])('shows the pointer and no crosshair, trades in front: %s', async (inFront) => {
    const chart = await harness('order', { linePrice: CLEAR_OF_CANDLES });
    chart.probe.tradeLinesInFront = inFront;
    expect(hover(chart, chart.emptyPlot.x, chart.emptyPlot.y)).toEqual(SHOWN);
    expect(hover(chart, chart.onCandle.x, chart.onCandle.y)).toEqual(HIDDEN);
    expect(hover(chart, (chart.candleX(20) + chart.candleX(21)) / 2, chart.onCandle.y)).toEqual(HIDDEN);
  });

  it('never switches across neighbours from 5 px a bar, and keeps the crosshair below that', async () => {
    const chart = await harness('order', { linePrice: CLEAR_OF_CANDLES });
    core.setBars(Array.from({ length: 80 }, (_, i) => ({ time: i * HOUR, open: 40, high: 80, low: 20, close: 60, volume: 1 })));
    const sweep = (count: number) => {
      core.setViewport({ ...VIEWPORT, endTime: count * HOUR });
      core.paint(DIRTY.FULL);
      return new Set(Array.from({ length: 60 }, (_, i) => hover(chart, 100 + i, chart.onCandle.y).cursor));
    };
    // The time axis is 382 px wide: 5.03 and 4.90 px a bar.
    expect([...sweep(76)]).toEqual(['pointer']);
    expect([...sweep(78)]).toEqual(['crosshair']);
  });

  it('leaves a label seen between raised candles its click, and stays a pointer across both', async () => {
    const chart = await harness('order');
    chart.probe.stage.getLayers().forEach((layer) => layer.draw());
    chart.probe.tradeLinesInFront = false;
    const button = chart.actionButton();
    const y = button.y + button.height / 2;
    const gap = Array.from({ length: 29 }, (_, i) => (chart.candleX(i) + chart.candleX(i + 1)) / 2)
      .find((x) => x > button.x + 1 && x < button.x + button.width - 1)!;
    expect(gap).toBeDefined();
    for (let x = Math.ceil(button.x) + 1; x < button.x + button.width - 1; x += 1)
      expect(hover(chart, x, y)).toEqual(HIDDEN);
    chart.tap(gap, y);
    expect(chart.probe.tradeLinesInFront).toBe(true);
    expect(chart.action).not.toHaveBeenCalled();
  });


  it('keeps the crosshair while the chart has no trade line or drawing to re-order', async () => {
    const chart = await harness('order');
    removeLines();
    const { x, y } = chart.onCandle;
    expect(hover(chart, x, y)).toEqual(SHOWN);
    drawings({ visible: false });
    expect(hover(chart, x, y)).toEqual(SHOWN);
    drawings({ paneId: 'rsi' });
    expect(hover(chart, x, y)).toEqual(SHOWN);
    drawings({});
    expect(hover(chart, x, y)).toEqual(HIDDEN);
  });

  it('keeps the crosshair over a candle while a drawing tool is armed', async () => {
    const chart = await harness('order', { linePrice: CLEAR_OF_CANDLES });
    core.setUserDrawingState(createUserDrawingState({ activeTool: 'trendLine' }));
    expect(hover(chart, chart.onCandle.x, chart.onCandle.y)).toEqual(SHOWN);
  });

  it('keeps the study readouts on the hovered candle, and lets go of it on a label and on leaving', async () => {
    const chart = await harness('order', { linePrice: CLEAR_OF_CANDLES });
    chart.probe.stage.getLayers().forEach((layer) => layer.draw());
    const readout = trackReadout();
    const { y } = chart.onCandle;
    for (const bar of [12, 13, 20]) {
      expect(hover(chart, chart.candleX(bar), y)).toEqual(HIDDEN);
      expect(readout.bar).toBe(bar);
    }
    // From a candle straight to the label: the crosshair was hidden already.
    const button = chart.actionButton();
    expect(hover(chart, button.x + button.width / 2, button.y + button.height / 2)).toEqual(HIDDEN);
    expect(readout.bar).toBeUndefined();
    hover(chart, chart.candleX(12), y);
    expect(readout.bar).toBe(12);
    chart.probe.chartContainer.dispatchEvent(new MouseEvent('mouseleave'));
    vi.advanceTimersByTime(20);
    expect(readout.bar).toBeUndefined();
    // A fast exit the container never hears.
    hover(chart, chart.candleX(12), y);
    vi.spyOn(chart.probe.chartContainer, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 390, 480));
    document.dispatchEvent(new MouseEvent('mousemove', { clientX: 900, clientY: 100 }));
    vi.advanceTimersByTime(20);
    expect(readout.bar).toBeUndefined();
  });

  it('still pans from a press on a candle, with the grabbing cursor', async () => {
    const chart = await harness('order', { linePrice: CLEAR_OF_CANDLES });
    const { mouse, probe, onCandle } = chart;
    hover(chart, onCandle.x, onCandle.y);
    const before = inner().viewport.startTime;
    mouse('mousedown', onCandle.x, onCandle.y);
    mouse('mousemove', onCandle.x - 40, onCandle.y);
    expect(probe.chartContainer.style.cursor).toBe('grabbing');
    expect(inner().viewport.startTime).toBeGreaterThan(before);
    // The candle moved with the pointer, so the release is on it again.
    mouse('mouseup', onCandle.x - 40, onCandle.y);
    expect({ visible: inner().crosshair.visible, cursor: probe.chartContainer.style.cursor }).toEqual(HIDDEN);
    expect(probe.tradeLinesInFront).toBe(true);
  });
});

// The legend, a DOM layer above the canvases, leaves these places free (GLYDE-1289).
describe('telling where trade labels are painted', () => {
  const painted = () => onTradeLabelsPainted.mock.lastCall![0] as { x0: number; y0: number; x1: number; y1: number }[];
  const centre = () => (painted()[0].y0 + painted()[0].y1) / 2;

  it.each(['order', 'position'] as const)('covers the whole %s label, its button too', async (kind) => {
    const { actionButton } = await harness(kind, { linePrice: CLEAR_OF_CANDLES });
    const button = actionButton();
    expect(painted()).toHaveLength(1);
    const [box] = painted();
    expect(box.x0).toBeLessThan(button.x);
    expect(box.x1).toBeGreaterThanOrEqual(Math.floor(button.x + button.width));
    expect(box.y0).toBeLessThanOrEqual(Math.ceil(button.y));
    expect(box.y1).toBeGreaterThanOrEqual(Math.floor(button.y + button.height));
  });

  it('follows the label as the chart moves and as the order is dragged, and says nothing when nothing moved', async () => {
    const { probe, labelGroup } = await harness('order', { linePrice: CLEAR_OF_CANDLES });
    const before = centre();
    const calls = onTradeLabelsPainted.mock.calls.length;
    core.paint(DIRTY.FULL);
    expect(onTradeLabelsPainted.mock.calls.length).toBe(calls);
    core.setViewport({ ...VIEWPORT, priceMax: 120 });
    core.paint(DIRTY.FULL);
    expect(centre()).toBeGreaterThan(before + 20);

    const resting = centre();
    const handle = labelGroup().findOne((node: Konva.Node) => node.draggable())!;
    const start = handle.getClientRect();
    const at = { x: start.x + 5, y: start.y + start.height / 2 };
    probe.stage.setPointersPositions({ clientX: at.x, clientY: at.y });
    handle.startDrag();
    probe.stage.setPointersPositions({ clientX: at.x, clientY: at.y + 60 });
    handle.y(handle.y() + 60);
    handle.fire('dragmove', { evt: new MouseEvent('mousemove') });
    expect(centre()).toBeCloseTo(resting + 60, -1);
    handle.stopDrag();
  });

  it('tells again when a rebuild that waited for a held button is done', async () => {
    const { mouse, actionButton } = await harness('order', { linePrice: CLEAR_OF_CANDLES });
    const width = () => painted()[0].x1 - painted()[0].x0;
    const before = width();
    const button = actionButton();
    mouse('mousedown', button.x + button.width / 2, button.y + button.height / 2);
    const [line] = getTealchartApiLineRenderSnapshot(api).orderLines;
    core.setOrderLines([{ ...line, text: 'Long and now much longer' }]);
    core.paint(DIRTY.FULL);
    expect(width()).toBe(before);
    window.dispatchEvent(new MouseEvent('mouseup', { clientX: 300, clientY: 20 }));
    vi.advanceTimersByTime(20);
    expect(width()).toBeGreaterThan(before + 20);
  });

  it('reports none once the order is gone', async () => {
    await harness('order', { linePrice: CLEAR_OF_CANDLES });
    core.setOrderLines([]);
    core.paint(DIRTY.FULL);
    expect(painted()).toEqual([]);
  });
});
