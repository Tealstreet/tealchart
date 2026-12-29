// @vitest-environment jsdom

import type { NativeOemsTradingLineState } from '../mobile/interaction/nativeOemsLineState';
import type { OrderLineRenderData, PositionLineRenderData, PriceLine, PriceLineLabelBounds } from '../types';
import type { TradeLineButtonAction } from './tradeLineButtonIcon';

import { createCanvas } from '@napi-rs/canvas';
import Konva from 'konva';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { OemsActionManager } from '../interaction/oemsActionManager';
import { PriceLineManager } from '../interaction/PriceLineManager';
import { startNativeTradeLineAction } from '../mobile/interaction/nativeOemsLineActions';
import { createNativeChartFrameFromPanes } from '../mobile/render/nativeChartFrame';
import { buildNativeTradeLineScene } from '../mobile/render/nativeTradeLineScene';
import { createNativePriceAxisLane } from '../mobile/utils/nativePriceAxisLane';
import { buildNativeTradeLineGeometries } from '../mobile/utils/tradeLineLayout';
import { getTealchartApiLineRenderSnapshot, TealchartApi } from '../TealchartApi';
import { TealchartRenderer } from '../TealchartRenderer';
import { installRasterCanvas } from '../test/rasterCanvas';
import { TRADE_LINE_ACTION_ICONS } from './tradeLineButtonIcon';
import { splitTradeLineButtonsForDisplay } from './tradeLineLabel';
import { orderLineToPriceLine, positionLineToPriceLine } from './tradingPriceLines';

// TEAL-1186: the phone drew every order-line button as a cross, so the × on a scaled
// preview's Average Fill line placed the whole ladder.

type Drawn = 'check' | 'cross' | 'arrows' | 'TP' | 'SL';
type Stroke = [x1: number, y1: number, x2: number, y2: number];
/** What the host's own handler did when the button was pressed. */
type Effect = 'places' | 'removes' | 'reverses' | 'takeProfit' | 'stopLoss';

const SYMBOL_FOR_EFFECT: Record<Effect, Drawn> = {
  places: 'check',
  removes: 'cross',
  reverses: 'arrows',
  takeProfit: 'TP',
  stopLoss: 'SL',
};

interface LineKind {
  name: string;
  kind: 'order' | 'position';
  buttons: Partial<Record<TradeLineButtonAction, Effect>>;
}

const LINE_KINDS: LineKind[] = [
  { name: 'scaled preview Average Fill', kind: 'order', buttons: { submit: 'places' } },
  { name: 'scaled preview edge order', kind: 'order', buttons: { cancel: 'removes' } },
  { name: 'single order preview entry', kind: 'order', buttons: { submit: 'places' } },
  { name: 'TP/SL preview leg', kind: 'order', buttons: { cancel: 'removes' } },
  {
    name: 'submit preview with brackets',
    kind: 'order',
    buttons: { submit: 'places', tp: 'takeProfit', sl: 'stopLoss' },
  },
  { name: 'open order', kind: 'order', buttons: { cancel: 'removes', tp: 'takeProfit', sl: 'stopLoss' } },
  {
    name: 'open position',
    kind: 'position',
    buttons: { reverse: 'reverses', close: 'removes', tp: 'takeProfit', sl: 'stopLoss' },
  },
];

async function createLine({ kind, buttons }: LineKind) {
  vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(() => 0);
  const effects: Effect[] = [];
  const press = (effect: Effect | undefined) => () => {
    if (effect) effects.push(effect);
  };
  const api = new TealchartApi('BTCUSDT', '15');
  if (kind === 'order') {
    const line = await api.createOrderLine();
    line.setPrice(300).setText('Line').setQuantity('1').setLineLength(50);
    line.onCancel(press(buttons.submit ?? buttons.cancel));
    if (buttons.submit) line.setCancelAsSubmit(true);
    if (buttons.tp) line.setBrackets({}).onTPClick(press(buttons.tp)).onSLClick(press(buttons.sl));
  } else {
    const line = await api.createPositionLine();
    line.setPrice(300).setText('Line').setQuantity('1').setLineLength(50);
    line.onClose(press(buttons.close)).onReverse(press(buttons.reverse));
    line.setBrackets({}).onTPClick(press(buttons.tp)).onSLClick(press(buttons.sl));
  }
  const { orderLines, positionLines } = getTealchartApiLineRenderSnapshot(api);
  return { orderLines, positionLines, effects };
}

function nameStrokes(strokes: Stroke[]): Drawn {
  if (strokes.length > 2) return 'arrows';
  const [a, b] = strokes;
  if (a[2] === b[0] && a[3] === b[1]) return 'check';
  const center = ([x1, y1, x2, y2]: Stroke) => [(x1 + x2) / 2, (y1 + y2) / 2];
  expect(center(a)).toEqual(center(b));
  return 'cross';
}

function pathStrokes(points: readonly number[]): Stroke[] {
  const strokes: Stroke[] = [];
  for (let i = 0; i + 3 < points.length; i += 2) strokes.push([points[i], points[i + 1], points[i + 2], points[i + 3]]);
  return strokes;
}

function expectedSymbols(line: LineKind): Drawn[] {
  return Object.values(line.buttons).map((effect) => SYMBOL_FOR_EFFECT[effect]);
}

const NATIVE_FRAME = createNativeChartFrameFromPanes({
  dimensions: { width: 390, height: 640, margins: { bottom: 32, left: 8, right: 76, top: 24 } },
  panes: [{ id: 'main', type: 'main', top: 24, height: 584, yMin: 0, yMax: 600 }],
});

function buildNative(orderLines: readonly OrderLineRenderData[], positionLines: readonly PositionLineRenderData[]) {
  const textWidth = (text: string) => text.length * 7;
  const geometries = buildNativeTradeLineGeometries(orderLines, positionLines, {
    dimensions: NATIVE_FRAME.dimensions,
    priceLabelLane: createNativePriceAxisLane(NATIVE_FRAME),
    pricePrecision: 1,
    textWidth,
    smallTextWidth: textWidth,
    positiveColor: '#26a69a',
    negativeColor: '#ef5350',
  });
  const scene = buildNativeTradeLineScene({
    geometries,
    getOrderObjectId: (line) => line.id,
    getPositionObjectId: (line) => line.id,
    orderLines,
    positionLines,
    priceCharacterWidth: 7,
    tradeLabelHeight: 18,
  });
  return { geometry: geometries[0], buttons: scene.lines[0].body.buttons };
}

function toBound(line: PriceLine): PriceLineLabelBounds {
  return { ...line, lineId: line.id, originalY: 300, adjustedY: 300, width: 80, height: 17 } as PriceLineLabelBounds;
}

function toBounds(
  orderLines: readonly OrderLineRenderData[],
  positionLines: readonly PositionLineRenderData[],
): PriceLineLabelBounds[] {
  return [
    ...orderLines.map((line) => orderLineToPriceLine(line, String, '#26a69a')),
    ...positionLines.map((line) => positionLineToPriceLine(line, String, '#26a69a', '#ef5350')),
  ].map((line) => toBound(line as PriceLine));
}

function mountWeb(bounds: PriceLineLabelBounds[], lines: readonly (OrderLineRenderData | PositionLineRenderData)[]) {
  installRasterCanvas();
  const container = document.createElement('div');
  document.body.appendChild(container);
  const stage = new Konva.Stage({ container, width: 800, height: 600 });
  const layer = new Konva.Layer();
  stage.add(layer);
  const callbacks = lines[0].callbacks as Record<string, (() => unknown) | undefined>;
  const manager = new PriceLineManager({
    layer,
    width: 800,
    height: 600,
    margins: { top: 0, right: 80, bottom: 0, left: 0 },
    priceToY: (price) => price,
    yToPrice: (y) => y,
    onOrderCancel: () => void callbacks.onCancel?.(),
    onPositionClose: () => void callbacks.onClose?.(),
    onPositionReverse: () => void callbacks.onReverse?.(),
    onTPClick: () => void callbacks.onTPClick?.(),
    onSLClick: () => void callbacks.onSLClick?.(),
  });
  manager.update(bounds);
  layer.draw();
  const group = (manager as unknown as { cachedLineGroups: Map<string, Konva.Group> }).cachedLineGroups.get(
    bounds[0].lineId,
  )!;
  const refs = group.getAttr('contentRefs') as {
    buttonRects: Konva.Rect[];
    buttonTexts: Array<Konva.Text | undefined>;
    buttonIcons: Array<Konva.Line[] | undefined>;
  };
  const buttons = refs.buttonRects.map((rect, i) => {
    const box = rect.getClientRect({ skipStroke: true });
    const icons = refs.buttonIcons[i];
    const symbol = icons
      ? icons[0] instanceof Konva.Arrow
        ? 'arrows'
        : nameStrokes(icons.flatMap((icon) => pathStrokes(icon.points())))
      : (refs.buttonTexts[i]!.text() as Drawn);
    return { symbol, hit: stage.getIntersection({ x: box.x + box.width / 2, y: box.y + box.height / 2 })! };
  });
  return { buttons, dispose: () => (manager.dispose(), stage.destroy(), container.remove()) };
}

/** The symbols a canvas pass paints, read back from the strokes and glyphs it issues. */
function paintedByCanvas(draw: (renderer: Record<string, (...args: unknown[]) => void>) => void): Drawn[] {
  const drawn: Drawn[] = [];
  let strokes: Stroke[] = [];
  let at = [0, 0];
  const ink = createCanvas(800, 600).getContext('2d');
  const ctx = new Proxy(ink, {
    get(target, key) {
      const value = Reflect.get(target, key);
      if (typeof value !== 'function') return value;
      return (...args: never[]) => {
        if (key === 'beginPath') strokes = [];
        if (key === 'lineTo') strokes.push([at[0], at[1], args[0], args[1]]);
        if (key === 'moveTo' || key === 'lineTo') at = [args[0], args[1]];
        // Rules are one horizontal stroke; an icon is two.
        if (key === 'stroke' && strokes.length === 2) drawn.push(nameStrokes(strokes));
        if (key === 'fillText' && args[0] === TRADE_LINE_ACTION_ICONS.reverse) drawn.push('arrows');
        return value.apply(target, args);
      };
    },
    set: (target, key, value) => Reflect.set(target, key, value),
  });
  const renderer = new TealchartRenderer(ctx as never, { width: 800, height: 600, showVolume: false });
  draw(renderer as unknown as Record<string, (...args: unknown[]) => void>);
  return drawn;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('trade-line button symbols match what the press does (TEAL-1186)', () => {
  it('covers every button action a trade line can carry', () => {
    const covered = new Set(LINE_KINDS.flatMap((line) => Object.keys(line.buttons)));
    expect([...covered].sort()).toEqual(Object.keys(TRADE_LINE_ACTION_ICONS).sort());
  });

  it.each(LINE_KINDS)('phone: $name', async (line) => {
    const { orderLines, positionLines, effects } = await createLine(line);
    const { geometry, buttons } = buildNative(orderLines, positionLines);

    const pressed = buttons.map((button, i) => {
      const symbol = button.iconText ?? nameStrokes(button.iconLines.map(({ x1, y1, x2, y2 }) => [x1, y1, x2, y2]));
      startNativeTradeLineAction({
        manager: new OemsActionManager<NativeOemsTradingLineState>({}),
        orderLines,
        positionLines,
        objectType: geometry.objectType,
        objectId: geometry.objectId,
        actionType: geometry.buttons[i].type,
      });
      return symbol;
    });

    expect(effects).toHaveLength(pressed.length);
    expect(pressed).toEqual(effects.map((effect) => SYMBOL_FOR_EFFECT[effect]));
    expect([...pressed].sort()).toEqual(expectedSymbols(line).sort());
  });

  it.each(LINE_KINDS)('web: $name', async (line) => {
    const { orderLines, positionLines, effects } = await createLine(line);
    const web = mountWeb(toBounds(orderLines, positionLines), [...orderLines, ...positionLines]);
    vi.spyOn(Konva.Node.prototype, 'startDrag').mockImplementation(() => undefined);
    try {
      for (const { hit } of web.buttons) {
        // TP/SL act when their drag ends where it began; the others act on the release.
        for (const type of ['mousedown', 'dragstart']) hit.fire(type, { evt: new MouseEvent('mousedown') });
        for (const type of ['dragend', 'mouseup']) hit.fire(type, { evt: new MouseEvent('mouseup') });
      }
      const symbols = web.buttons.map((button) => button.symbol);
      expect(effects).toHaveLength(symbols.length);
      expect(symbols).toEqual(effects.map((effect) => SYMBOL_FOR_EFFECT[effect]));
      expect([...symbols].sort()).toEqual(expectedSymbols(line).sort());
    } finally {
      web.dispose();
    }
  });

  it.each(LINE_KINDS)('canvas fallbacks: $name', async (line) => {
    const { orderLines, positionLines } = await createLine(line);
    const [bound] = toBounds(orderLines, positionLines);
    // These passes draw no TP/SL chips.
    const expected = expectedSymbols(line).filter((symbol) => symbol !== 'TP' && symbol !== 'SL');
    const viewport = { startTime: 0, endTime: 100, priceMin: 0, priceMax: 600 };
    const pane = { id: 'main', type: 'main', top: 0, bottom: 600, height: 600, yMin: 0, yMax: 600 };

    expect(paintedByCanvas((renderer) => renderer.drawTradingLineInPane(bound, viewport, pane, 'content'))).toEqual(
      expected,
    );
    expect(paintedByCanvas((renderer) => renderer.drawTradingLine2(bound, viewport, 600))).toEqual(expected);
    expect(
      paintedByCanvas((renderer) =>
        line.kind === 'order'
          ? renderer.drawOrderLines(orderLines, viewport)
          : renderer.drawPositionLines(positionLines, viewport),
      ),
    ).toEqual(expected);
  });

  it('keeps the phone check inside its button and its touch area the size of the cross', async () => {
    const [submit, cancel] = await Promise.all([createLine(LINE_KINDS[0]), createLine(LINE_KINDS[1])]);
    const check = buildNative(submit.orderLines, []);
    const cross = buildNative(cancel.orderLines, []);
    const touch = ({ geometry }: typeof check) => geometry.actionZones.map(({ x1, x2 }) => x2 - x1);

    expect(touch(check)).toEqual(touch(cross));
    const [button] = check.buttons;
    const xs = button.iconLines.flatMap((stroke) => [stroke.x1, stroke.x2]);
    const ys = button.iconLines.flatMap((stroke) => [stroke.y1, stroke.y2]);
    expect(Math.min(...xs)).toBeGreaterThan(button.x);
    expect(Math.max(...xs)).toBeLessThan(button.x + button.width);
    // At least as large as the 8 px cross across, and nearly as tall.
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThanOrEqual(8);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThanOrEqual(7);
  });

  it('drops the check for a cross when a line stops being a submit preview', () => {
    const buttons = (cancelAsSubmit: boolean) =>
      splitTradeLineButtonsForDisplay(
        orderLineToPriceLine(
          { cancellable: true, cancelAsSubmit, brackets: null, text: 'Line', quantity: '' } as OrderLineRenderData,
          String,
          '#26a69a',
        ).chartLabel!.buttons,
      ).inlineButtons.map((button) => button.icon);
    expect(buttons(true)).toEqual(['✓']);
    expect(buttons(false)).toEqual(['×']);
  });
});
