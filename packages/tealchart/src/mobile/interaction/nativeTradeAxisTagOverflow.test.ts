import type { SharedValue } from 'react-native-reanimated';
import type { NativeViewportSharedValues } from '../render/nativeSharedViewport';
import type { NativeResolvedPriceAxisTag } from '../utils/priceAxisTagLayout';
import type { NativePriceAxisTagSource } from '../utils/priceAxisTagSources';
import type { NativeTradeLineActionZone, NativeTradeLineRow } from '../utils/tradeLineLayout';
import type {
  NativeBracketDragInteractionState,
  NativeBracketDragSharedValues,
  NativeOrderDragInteractionState,
  NativeOrderDragSharedValues,
} from './nativeOemsDragState';
import type { NativeTradeLabelLayout } from './nativeTradeLineHitTest';

import { describe, expect, it, vi } from 'vitest';

import { NATIVE_PRICE_AXIS_TAG_SIZING } from '../../utils/priceAxisTagSizing';
import { createNativeChartFrameFromPanes } from '../render/nativeChartFrame';
import { getNativePriceAxisTagFloor } from '../render/nativeSharedViewport';
import { createNativeBracketPriceLines } from '../utils/nativeBracketPriceLines';
import {
  createNativePriceAxisTagSources,
  getNativeTradeLineTagId,
  NATIVE_TRADE_LINE_AXIS_TAG_PRIORITY,
} from '../utils/priceAxisTagSources';
import { resolveNativeCanvasTap } from './nativeCanvasTapResolver';
import { createNativeBracketDragGesture, createNativeOrderDragGesture } from './nativeOemsDragGestures';
import {
  findNativeBracketDragZone,
  findNativeOrderDragZone,
  findNativeTradeLineActionZone,
  findNativeTradeLineRow,
  resolveHeldNativePriceAxisTagCenters,
  resolveNativePriceAxisTagCenters,
} from './nativeTradeLineHitTest';

// The bar for native covered-order reachability (TEAL-272, the lead's ruling on #1601):
// every trade tag stays on the canvas, live and held; indicator readouts give way first;
// trade tags keep price order and compress down to their own height; what still cannot
// fit collapses into one "+N" tag at the edge, whose tap lists those orders.

const TRADE_TAG_HEIGHT = NATIVE_PRICE_AXIS_TAG_SIZING.trade.height;
const READOUT_TAG_HEIGHT = NATIVE_PRICE_AXIS_TAG_SIZING.indicatorOutput.height;
const TRADE_LABEL_HEIGHT = 18;

// The fixture of Codex's review at d7330f40: 390 x 420, main pane 24-388.
const frame = createNativeChartFrameFromPanes({
  dimensions: { width: 390, height: 420, margins: { bottom: 32, left: 62, right: 76, top: 24 } },
  panes: [{ id: 'main', type: 'main', top: 24, height: 364, yMin: 63000, yMax: 64000 }],
});
const floor = getNativePriceAxisTagFloor(frame);

function shared<T>(value: T): SharedValue<T> {
  return { value } as SharedValue<T>;
}

const sharedViewport: NativeViewportSharedValues = {
  startTime: shared(0),
  endTime: shared(100),
  priceMin: shared(63000),
  priceMax: shared(64000),
};
const idleOrderDrag = { activeObjectId: shared(''), activePrice: shared(0) } as unknown as NativeOrderDragSharedValues;
const idleBracketDrag = {
  activeObjectId: shared(''),
  activeObjectType: shared(''),
  activeBracketType: shared(''),
} as unknown as NativeBracketDragSharedValues;
const staticPriceScale = { top: 24, height: 364, priceMin: 63000, priceMax: 64000 };

const priceAtY = (y: number) => 64000 - ((y - 24) / 364) * 1000;

function orderSource(id: string, y: number): NativePriceAxisTagSource {
  return {
    sourceType: 'order',
    tagId: getNativeTradeLineTagId('order', id),
    objectId: id,
    price: priceAtY(y),
    height: TRADE_TAG_HEIGHT,
    priority: NATIVE_TRADE_LINE_AXIS_TAG_PRIORITY,
  };
}

function readoutSource(index: number, y: number): NativePriceAxisTagSource {
  return {
    sourceType: 'indicatorOutput',
    tagId: `readout-${index}`,
    objectId: `readout-${index}`,
    price: priceAtY(y),
    height: READOUT_TAG_HEIGHT,
  };
}

function lastTradeSource(y: number): NativePriceAxisTagSource {
  return {
    sourceType: 'priceLine',
    tagId: 'priceLine:last-trade',
    objectId: 'last-trade',
    price: priceAtY(y),
    height: NATIVE_PRICE_AXIS_TAG_SIZING.lastTrade.height,
    fixed: true,
    clampToPane: true,
  };
}

function bracketSource(owner: string, bracketType: 'tp' | 'sl', y: number): NativePriceAxisTagSource {
  return {
    sourceType: 'priceLine',
    tagId: `priceLine:${owner}-${bracketType}`,
    objectId: `${owner}-${bracketType}`,
    price: priceAtY(y),
    height: NATIVE_PRICE_AXIS_TAG_SIZING.other.height,
    bracketRef: { objectType: 'order', objectId: owner, bracketType },
  };
}

/** Each order's label row and its axis-tag row, as createNativeTradeLineRows builds them. */
function rowsFor(sources: readonly NativePriceAxisTagSource[]): NativeTradeLineRow[] {
  return sources
    .filter((source) => source.sourceType === 'order')
    .flatMap((source) => [
      { objectType: 'order' as const, objectId: source.objectId, price: source.price, x1: 80, x2: 220 },
      {
        objectType: 'order' as const,
        objectId: source.objectId,
        price: source.price,
        x1: frame.priceAxisLeft,
        x2: frame.priceAxisLeft + 70,
        axisTag: true as const,
      },
    ]);
}

function resolveLive(sources: readonly NativePriceAxisTagSource[]) {
  return resolveNativePriceAxisTagCenters({
    priceAxisTagSources: sources,
    sharedViewport,
    frame,
    orderDragState: idleOrderDrag,
    bracketDragState: idleBracketDrag,
    priceAxisTagHeight: TRADE_TAG_HEIGHT,
  });
}

function resolveHeld(sources: readonly NativePriceAxisTagSource[]) {
  return resolveHeldNativePriceAxisTagCenters({
    priceAxisTagSources: sources,
    staticPriceScale,
    sharedViewport,
    frame,
  });
}

function tagOf(axisTags: readonly NativeResolvedPriceAxisTag[], id: string) {
  return axisTags.find((tag) => tag.id === getNativeTradeLineTagId('order', id));
}

function expectOnCanvas(tag: NativeResolvedPriceAxisTag | undefined) {
  expect(tag).toBeDefined();
  expect(tag!.hidden).toBeUndefined();
  expect(tag!.centerY - tag!.height / 2).toBeGreaterThanOrEqual(frame.mainPane.top - 0.5);
  expect(tag!.centerY + tag!.height / 2).toBeLessThanOrEqual(floor + 0.5);
}

function tapAxisAt(layout: NativeTradeLabelLayout, rows: NativeTradeLineRow[], y: number) {
  return findNativeTradeLineRow({
    rows,
    tradeLabelLayout: layout,
    x: frame.priceAxisLeft + 10,
    y,
    sharedViewport,
    frame,
    tradeLabelHeight: TRADE_LABEL_HEIGHT,
  });
}

function tapCanvasAt(
  layout: NativeTradeLabelLayout,
  rows: NativeTradeLineRow[],
  y: number,
  settling = false,
  actionZones: NativeTradeLineActionZone[] = [],
) {
  return resolveNativeCanvasTap(
    { x: frame.priceAxisLeft + 10, y },
    {
      bracketDragActive: false,
      chartInteractionEnabled: true,
      controlZones: [],
      crosshairVisible: false,
      crosshairY: 0,
      drawingTapEnabled: false,
      frame,
      hasContextMenu: false,
      orderDragZones: [],
      pricePrecision: 0.1,
      sharedViewport,
      tradeLabelHeight: TRADE_LABEL_HEIGHT,
      tradeLineActionZones: actionZones,
      tradeLineRows: rows,
      tradeLabelLayout: layout,
      tradeLabelLayoutSettling: settling,
    },
  );
}

describe('two identical-price orders under 31 indicator readouts (Codex P1 at d7330f40)', () => {
  const sources = [
    orderSource('covered', 200),
    orderSource('top', 200),
    ...Array.from({ length: 31 }, (_, index) => readoutSource(index, 199)),
  ];
  const rows = rowsFor(sources);

  it.each([
    ['live', () => ({ axisTags: resolveLive(sources), staticPriceScale: null })],
    ['held', () => ({ axisTags: resolveHeld(sources), staticPriceScale })],
  ])('keeps both order tags on the canvas, each tapping its own order, when %s', (_case, layoutOf) => {
    const layout: NativeTradeLabelLayout = layoutOf();
    const covered = tagOf(layout.axisTags, 'covered');
    const top = tagOf(layout.axisTags, 'top');

    expectOnCanvas(covered);
    expectOnCanvas(top);
    expect(Math.abs(covered!.centerY - top!.centerY)).toBeGreaterThanOrEqual(TRADE_TAG_HEIGHT);
    expect(tapAxisAt(layout, rows, covered!.centerY)).toMatchObject({ objectId: 'covered', axisTag: true });
    expect(tapAxisAt(layout, rows, top!.centerY)).toMatchObject({ objectId: 'top', axisTag: true });
  });

  it('drops the readouts, not the order tags, to make the room', () => {
    const axisTags = resolveLive(sources);
    const readouts = axisTags.filter((tag) => tag.id.startsWith('readout-'));

    expect(readouts).toHaveLength(31);
    expect(readouts.every((tag) => tag.hidden === true)).toBe(true);
    expect(axisTags.some((tag) => tag.overflowCount !== undefined)).toBe(false);
  });

  it('leaves readouts alone when the stack already fits', () => {
    const fitting = [orderSource('a', 200), orderSource('b', 200), readoutSource(0, 199), readoutSource(1, 260)];
    const axisTags = resolveLive(fitting);

    expect(axisTags.some((tag) => tag.hidden)).toBe(false);
  });
});

describe('more trade tags than the axis holds at their own height', () => {
  // 364 pt of axis holds 21 tags of 17 pt; with one slot for the "+N" tag, 20 stay.
  const orders = Array.from({ length: 30 }, (_, index) =>
    orderSource(`o${String(index).padStart(2, '0')}`, 150 + index),
  );
  const sources = [...orders, ...Array.from({ length: 5 }, (_, index) => readoutSource(index, 150))];
  const rows = rowsFor(sources);

  it.each([
    ['live', () => ({ axisTags: resolveLive(sources), staticPriceScale: null })],
    ['held', () => ({ axisTags: resolveHeld(sources), staticPriceScale })],
  ])('collapses the rest into one "+N" tag at the edge, %s', (_case, layoutOf) => {
    const layout: NativeTradeLabelLayout = layoutOf();
    const overflows = layout.axisTags.filter((tag) => tag.overflowCount !== undefined);
    expect(overflows).toHaveLength(1);
    const [overflow] = overflows;
    // No last-trade tag: the run collapses at the bottom edge, below every visible tag.
    expect(overflow.centerY + overflow.height / 2).toBeCloseTo(floor, 5);

    const visible = orders.map((source) => tagOf(layout.axisTags, source.objectId)!).filter((tag) => !tag.hidden);
    const collapsed = orders.map((source) => tagOf(layout.axisTags, source.objectId)!).filter((tag) => tag.hidden);
    expect(visible.length + collapsed.length).toBe(orders.length);
    expect(overflow.overflowCount).toBe(collapsed.length);
    expect(collapsed.length).toBeGreaterThan(0);
    expect(collapsed.every((tag) => tag.collapsedInto === overflow.id)).toBe(true);

    // In price order, each fully on the canvas, a tag's own height apart at least.
    for (const tag of visible) expectOnCanvas(tag);
    for (let index = 1; index < visible.length; index += 1) {
      expect(visible[index].centerY - visible[index - 1].centerY).toBeGreaterThanOrEqual(TRADE_TAG_HEIGHT - 1e-6);
    }
    expect(overflow.centerY - visible[visible.length - 1].centerY).toBeGreaterThanOrEqual(TRADE_TAG_HEIGHT - 1e-6);
    // The collapsed ones are the lowest prices, nearest the edge their "+N" tag sits on.
    expect(collapsed.map((tag) => tag.id)).toEqual(orders.slice(visible.length).map((source) => source.tagId));

    // Every visible tag taps its own order; a collapsed one is not hit anywhere.
    for (const tag of visible) {
      expect(tapAxisAt(layout, rows, tag.centerY)?.objectId).toBe(tag.id.slice('order:'.length));
    }
    // The "+N" tag's tap lists exactly the collapsed orders.
    expect(tapCanvasAt(layout, rows, overflow.centerY)).toEqual({
      kind: 'tradeAxisTagOverflow',
      tagIds: collapsed.map((tag) => tag.id),
      centerY: overflow.centerY,
    });
  });

  it('collapses above the last-trade tag at the top edge, keeping the last-trade tag in place', () => {
    const above = Array.from({ length: 30 }, (_, index) =>
      orderSource(`a${String(index).padStart(2, '0')}`, 300 + index * 0.1),
    );
    const axisTags = resolveLive([...above, lastTradeSource(340)]);
    const lastTrade = axisTags.find((tag) => tag.id === 'priceLine:last-trade')!;
    const overflow = axisTags.find((tag) => tag.overflowCount !== undefined)!;

    expect(lastTrade.centerY).toBeCloseTo(340, 5);
    expect(overflow.centerY - overflow.height / 2).toBeCloseTo(frame.mainPane.top, 5);
    const visible = above.map((source) => tagOf(axisTags, source.objectId)!).filter((tag) => !tag.hidden);
    for (const tag of visible) {
      expectOnCanvas(tag);
      expect(tag.centerY + tag.height / 2).toBeLessThanOrEqual(lastTrade.centerY - lastTrade.height / 2 + 1e-6);
    }
    // The highest prices collapse, next to the top edge.
    expect(axisTags.filter((tag) => tag.collapsedInto === overflow.id).map((tag) => tag.id)).toEqual(
      above.slice(0, overflow.overflowCount).map((source) => source.tagId),
    );
  });
});

// The lead's correction on #1601: an order's TP/SL tag is an order tag. It is packed with the
// other trade tags and collapses into "+N" like them, never dropped and never off the canvas.
// Only tags that are not orders' (readouts, plain price lines) may be dropped.
describe('TP/SL tags are trade tags', () => {
  const plainPriceLine: NativePriceAxisTagSource = {
    sourceType: 'priceLine',
    tagId: 'priceLine:drawing-alert',
    objectId: 'drawing-alert',
    price: priceAtY(200),
    height: NATIVE_PRICE_AXIS_TAG_SIZING.other.height,
  };

  it.each([
    ['live', resolveLive],
    ['held', resolveHeld],
  ])('keeps TP/SL tags on the canvas beside their orders under the readouts, %s', (_case, resolve) => {
    const sources = [
      orderSource('covered', 200),
      orderSource('top', 200),
      bracketSource('covered', 'tp', 199),
      bracketSource('top', 'sl', 201),
      ...Array.from({ length: 31 }, (_, index) => readoutSource(index, 199)),
    ];
    const axisTags = resolve(sources);
    for (const id of ['priceLine:covered-tp', 'priceLine:top-sl'])
      expectOnCanvas(axisTags.find((tag) => tag.id === id));
    expectOnCanvas(tagOf(axisTags, 'covered'));
    expectOnCanvas(tagOf(axisTags, 'top'));
  });

  it.each([
    ['live', resolveLive],
    ['held', resolveHeld],
  ])('collapses TP/SL tags into "+N" with the orders, dropping only the plain price line, %s', (_case, resolve) => {
    const orders = Array.from({ length: 20 }, (_, index) =>
      orderSource(`o${String(index).padStart(2, '0')}`, 150 + index),
    );
    const brackets = orders.map((source, index) => bracketSource(source.objectId, 'tp', 150.5 + index));
    const axisTags = resolve([...orders, ...brackets, plainPriceLine]);
    const overflow = axisTags.find((tag) => tag.overflowCount !== undefined)!;
    expect(overflow).toBeDefined();

    for (const source of brackets) {
      const tag = axisTags.find((candidate) => candidate.id === source.tagId)!;
      if (tag.hidden) {
        expect(tag.collapsedInto).toBe(overflow.id);
        expect(tag.ownerTagId).toBe(getNativeTradeLineTagId('order', source.bracketRef!.objectId));
      } else {
        expectOnCanvas(tag);
      }
    }
    const collapsedBrackets = axisTags.filter((tag) => tag.collapsedInto && tag.id.startsWith('priceLine:'));
    expect(collapsedBrackets.length).toBeGreaterThan(0);
    expect(overflow.overflowCount).toBe(axisTags.filter((tag) => tag.collapsedInto === overflow.id).length);
    // The one tag that is no order's is dropped outright, not collapsed.
    expect(axisTags.find((tag) => tag.id === plainPriceLine.tagId)).toMatchObject({ hidden: true });
    expect(axisTags.find((tag) => tag.id === plainPriceLine.tagId)?.collapsedInto).toBeUndefined();
  });
});

// Codex's review of cb0fe5df, and CodeRabbit r4782580397 / r4782580404.
describe('a tap on a drawn axis tag', () => {
  const orders = Array.from({ length: 30 }, (_, index) =>
    orderSource(`o${String(index).padStart(2, '0')}`, 150 + index),
  );
  const rows = rowsFor(orders);

  it.each([
    ['live', () => ({ axisTags: resolveLive(orders), staticPriceScale: null })],
    ['held', () => ({ axisTags: resolveHeld(orders), staticPriceScale })],
  ])('selects the tag painted there, even packed edge to edge, %s', (_case, layoutOf) => {
    const layout: NativeTradeLabelLayout = layoutOf();
    // Codex's repro: inside o00's painted box (31..48), where o01's 18 pt label band began.
    const o00 = tagOf(layout.axisTags, 'o00')!;
    expect(o00.centerY).toBeCloseTo(39.5, 5);
    expect(tapAxisAt(layout, rows, 47.75)?.objectId).toBe('o00');
    expect(tapCanvasAt(layout, rows, 47.75)).toMatchObject({ kind: 'tradeLineSelect', objectId: 'o00' });
    for (const tag of layout.axisTags.filter((candidate) => candidate.id.startsWith('order:') && !candidate.hidden)) {
      const id = tag.id.slice('order:'.length);
      for (const offset of [-(tag.height / 2) + 0.25, 0, tag.height / 2 - 0.25]) {
        expect(tapAxisAt(layout, rows, tag.centerY + offset)?.objectId).toBe(id);
        expect(tapCanvasAt(layout, rows, tag.centerY + offset)).toMatchObject({
          kind: 'tradeLineSelect',
          objectId: id,
        });
      }
    }
  });

  it.each([
    [
      'live',
      () => resolveLive([orderSource('limit', 200), bracketSource('limit', 'tp', 100), orderSource('other', 108)]),
    ],
    [
      'held',
      () => resolveHeld([orderSource('limit', 200), bracketSource('limit', 'tp', 100), orderSource('other', 108)]),
    ],
  ])("selects a TP/SL tag's own order, %s", (_case, axisTagsOf) => {
    const axisTags = axisTagsOf();
    const layout: NativeTradeLabelLayout = { axisTags, staticPriceScale: _case === 'held' ? staticPriceScale : null };
    const tp = axisTags.find((tag) => tag.id === 'priceLine:limit-tp')!;
    const rowsWithOther = rowsFor([orderSource('limit', 200), orderSource('other', 108)]);
    for (const offset of [-(tp.height / 2) + 0.25, 0, tp.height / 2 - 0.25]) {
      expect(tapCanvasAt(layout, rowsWithOther, tp.centerY + offset)).toMatchObject({
        kind: 'tradeLineSelect',
        objectType: 'order',
        objectId: 'limit',
      });
    }
  });

  it('does nothing on a "+N" tag while the layout settles', () => {
    const many = Array.from({ length: 30 }, (_, index) => orderSource(`m${index}`, 150 + index));
    const layout: NativeTradeLabelLayout = { axisTags: resolveLive(many), staticPriceScale: null };
    const overflow = layout.axisTags.find((tag) => tag.overflowCount !== undefined)!;
    // No row reaches it: the guard must see the "+N" tag itself.
    expect(tapCanvasAt(layout, [], overflow.centerY, true)).toEqual({ kind: 'none' });
    expect(tapCanvasAt(layout, [], overflow.centerY)).toMatchObject({ kind: 'tradeAxisTagOverflow' });
  });
});

// Claude's review of cb0fe5df: an editable SL line's band reached onto the axis, so a tap on
// the "+N" tag's lower half selected o00 and a drag there moved o00's SL.
describe('a drawn axis tag owns its own pixels', () => {
  const orders = Array.from({ length: 30 }, (_, index) =>
    orderSource(`o${String(index).padStart(2, '0')}`, 150 + index),
  );
  const layout: NativeTradeLabelLayout = { axisTags: resolveLive(orders), staticPriceScale: null };
  const overflow = layout.axisTags.find((tag) => tag.overflowCount !== undefined)!;
  const slLine: NativeTradeLineActionZone = {
    objectType: 'order',
    objectId: 'o00',
    actionType: 'sl',
    price: priceAtY(overflow.centerY + 4),
    entryPrice: priceAtY(200),
    partialEnabled: false,
    positionNotional: 0,
    positionIsLong: true,
    color: '#f7525f',
    lineColor: '#f7525f',
    x1: frame.contentLeft,
    x2: frame.dimensions.width,
    lineDrag: true,
  };

  it('opens the picker, not an SL line reaching under the "+N" tag', () => {
    for (const offset of [-(overflow.height / 2) + 0.25, 0, overflow.height / 2 - 0.25]) {
      expect(tapCanvasAt(layout, [], overflow.centerY + offset, false, [slLine])).toMatchObject({
        kind: 'tradeAxisTagOverflow',
      });
      expect(
        findNativeBracketDragZone({
          zones: [slLine],
          rows: [],
          tradeLabelLayout: layout,
          x: frame.priceAxisLeft + 10,
          y: overflow.centerY + offset,
          sharedViewport,
          frame,
          tradeLabelHeight: TRADE_LABEL_HEIGHT,
        }),
      ).toBeNull();
    }
    // Off the tag, in the plot, the SL line is still dragged.
    expect(
      findNativeBracketDragZone({
        zones: [slLine],
        rows: [],
        tradeLabelLayout: layout,
        x: 200,
        y: overflow.centerY + 4,
        sharedViewport,
        frame,
        tradeLabelHeight: TRADE_LABEL_HEIGHT,
      }),
    ).toMatchObject({ objectId: 'o00', actionType: 'sl' });
  });
});

// The final review of 0f0f52ad (Codex and Claude): bar item 1 names liquidation tags, which
// reach native as price lines of type 'liquidation'. On overflow one was hidden outright: not
// drawn, not counted in "+N", not in the picker.
describe('a liquidation price-line tag is a trade tag', () => {
  const liquidation = createNativePriceAxisTagSources({
    extraPriceLines: [
      {
        id: 'long-liq',
        price: priceAtY(200),
        lineStyle: 'dashed',
        color: '#f7525f',
        label: { primaryText: '63,450.5' },
        type: 'liquidation',
      },
    ],
    bracketPriceLines: [],
    orderLines: [],
    positionLines: [],
    tradeLineTagHeight: TRADE_TAG_HEIGHT,
  });
  const orders = Array.from({ length: 30 }, (_, index) =>
    orderSource(`o${String(index).padStart(2, '0')}`, 150 + index),
  );

  it.each([
    ['live', resolveLive],
    ['held', resolveHeld],
  ])('is drawn on the canvas or collapsed into "+N", never dropped, %s', (_case, resolve) => {
    expect(liquidation).toHaveLength(1);
    const axisTags = resolve([...orders, ...liquidation]);
    const tag = axisTags.find((candidate) => candidate.id === liquidation[0].tagId)!;
    const overflow = axisTags.find((candidate) => candidate.overflowCount !== undefined)!;

    if (tag.hidden) expect(tag.collapsedInto).toBe(overflow.id);
    else expectOnCanvas(tag);
    expect(overflow.overflowCount).toBe(axisTags.filter((candidate) => candidate.collapsedInto === overflow.id).length);
  });

  it('keeps its tag on the canvas under the readouts', () => {
    const readouts = Array.from({ length: 31 }, (_, index) => readoutSource(index, 199));
    expectOnCanvas(resolveLive([...liquidation, ...readouts]).find((tag) => tag.id === liquidation[0].tagId));
  });
});

describe('liquidation tag ownership (TEAL-297)', () => {
  const sources = [
    ...createNativePriceAxisTagSources({
      extraPriceLines: [
        {
          id: 'liq',
          type: 'liquidation',
          price: priceAtY(200),
          color: '#f7525f',
          lineStyle: 'dashed',
          label: { primaryText: 'Liquidation' },
        },
      ],
      bracketPriceLines: [],
      orderLines: [],
      positionLines: [],
      tradeLineTagHeight: TRADE_TAG_HEIGHT,
    }),
    orderSource('neighbour', 201),
    ...createNativePriceAxisTagSources({
      extraPriceLines: [],
      bracketPriceLines: createNativeBracketPriceLines({
        objectType: 'order',
        objectId: 'stop-owner',
        pricePrecision: 0.1,
        positiveColor: '#0ecb81',
        line: {
          id: 'stop-owner',
          price: priceAtY(250),
          quantity: '1',
          quantityShort: '1',
          text: 'Buy',
          textShort: 'Buy',
          lineColor: '#0ba7da',
          lineStyle: 0,
          lineWidth: 1,
          lineLength: 100,
          lineLengthUnit: 'percentage',
          extendLeft: true,
          editable: true,
          cancellable: true,
          cancelAsSubmit: false,
          bodyBackgroundColor: '#20212a',
          bodyTextColor: '#ffffff',
          bodyBorderColor: '#0ba7da',
          bodyFont: '11px Arial',
          quantityBackgroundColor: '#0ba7da',
          quantityTextColor: '#ffffff',
          quantityBorderColor: '#0ba7da',
          quantityFont: '11px Arial',
          cancelButtonBackgroundColor: '#20212a',
          cancelButtonIconColor: '#ffffff',
          cancelButtonBorderColor: '#0ba7da',
          tooltip: '',
          cancelTooltip: '',
          modifyTooltip: '',
          partialEnabled: false,
          bracketsEditable: true,
          brackets: { stopLoss: priceAtY(200), takeProfit: priceAtY(260) },
          callbacks: { onSLMoveEnd: () => {}, onTPMoveEnd: () => {} },
        },
      }),
      orderLines: [],
      positionLines: [],
      tradeLineTagHeight: TRADE_TAG_HEIGHT,
    }),
  ];
  const sl: NativeTradeLineActionZone = {
    objectType: 'order',
    objectId: 'stop-owner',
    actionType: 'sl',
    price: priceAtY(200),
    entryPrice: priceAtY(250),
    partialEnabled: false,
    positionNotional: 0,
    positionIsLong: true,
    color: '#f7525f',
    lineColor: '#f7525f',
    x1: frame.contentLeft,
    x2: frame.dimensions.width,
    lineDrag: true,
  };

  it.each([
    ['live', resolveLive],
    ['held', resolveHeld],
  ] as const)('never selects or drags through the liquidation tag, %s', (mode, resolve) => {
    const layout: NativeTradeLabelLayout = {
      axisTags: resolve(sources.slice(0, 2)),
      staticPriceScale: mode === 'held' ? staticPriceScale : null,
    };
    const liq = layout.axisTags.find((tag) => tag.id === 'priceLine:liq')!;
    const rows = rowsFor(sources);
    const zones = [sl];
    for (const offset of [-liq.height / 2 + 0.25, 0, liq.height / 2 - 0.25]) {
      const y = liq.centerY + offset;
      expect(tapCanvasAt(layout, rows, y, false, zones)).toEqual({ kind: 'none' });
      const point = {
        rows,
        zones,
        tradeLabelLayout: layout,
        x: frame.priceAxisLeft + 10,
        y,
        sharedViewport,
        frame,
        tradeLabelHeight: TRADE_LABEL_HEIGHT,
      };
      expect(findNativeTradeLineActionZone(point)).toBeNull();
      expect(findNativeBracketDragZone(point)).toBeNull();
      expect(
        findNativeOrderDragZone({
          ...point,
          zones: [{ objectId: 'neighbour', price: priceAtY(y), x1: frame.contentLeft, x2: frame.dimensions.width }],
        }),
      ).toBeNull();
    }
    const neighbour = tagOf(layout.axisTags, 'neighbour')!;
    expect(tapCanvasAt(layout, rows, neighbour.centerY)).toEqual({
      kind: 'tradeLineSelect',
      objectType: 'order',
      objectId: 'neighbour',
    });
  });

  it('drags only the exact SL from its displaced tag, leaving liquidation pixels inert', () => {
    const layout: NativeTradeLabelLayout = { axisTags: resolveLive(sources), staticPriceScale: null };
    const tag = layout.axisTags.find((tag) => tag.id === 'priceLine:stop-owner-sl')!;
    expect(tag.centerY).not.toBeCloseTo(200);
    const foreign = { ...sl, objectId: 'foreign' };
    const tp = { ...sl, actionType: 'tp' as const };
    const cancel = { ...sl, actionType: 'cancel' as const, lineDrag: undefined };
    const point = {
      rows: rowsFor(sources),
      zones: [sl, foreign, tp, cancel],
      tradeLabelLayout: layout,
      x: frame.priceAxisLeft + 10,
      y: tag.centerY,
      sharedViewport,
      frame,
      tradeLabelHeight: TRADE_LABEL_HEIGHT,
    };
    expect(findNativeBracketDragZone(point)).toBe(sl);
    expect(findNativeBracketDragZone({ ...point, zones: [foreign, tp, cancel] })).toBeNull();
    expect(findNativeTradeLineActionZone(point)).toBeNull();
    expect(tapCanvasAt(layout, point.rows, tag.centerY, false, point.zones)).toEqual({
      kind: 'tradeLineSelect',
      objectType: 'order',
      objectId: 'stop-owner',
    });
    expect(findNativeBracketDragZone({ ...point, x: 280, y: 200, zones: [sl] })).toBe(sl);
    expect(findNativeBracketDragZone({ ...point, zones: [{ ...sl, lineDrag: undefined }] })).toBeNull();
    expect(
      findNativeBracketDragZone({
        ...point,
        tradeLabelLayout: {
          ...layout,
          axisTags: layout.axisTags.map((item) => (item === tag ? { ...item, hidden: true as const } : item)),
        },
      }),
    ).toBeNull();
  });

  it('refuses ambiguous same-owner SL zones regardless of price or array order', () => {
    const layout: NativeTradeLabelLayout = { axisTags: resolveLive(sources), staticPriceScale: null };
    const tag = layout.axisTags.find((tag) => tag.id === 'priceLine:stop-owner-sl')!;
    const duplicate = { ...sl, price: priceAtY(280) };
    for (const zones of [
      [sl, duplicate],
      [duplicate, sl],
      [sl, { ...sl }],
    ]) {
      expect(
        findNativeBracketDragZone({
          rows: rowsFor(sources),
          zones,
          tradeLabelLayout: layout,
          x: frame.priceAxisLeft + 10,
          y: tag.centerY,
          sharedViewport,
          frame,
          tradeLabelHeight: TRADE_LABEL_HEIGHT,
        }),
      ).toBeNull();
    }
  });

  it.each(['live', 'held', 'settling', 'liquidation'] as const)(
    'admits and commits only the live SL tag gesture (%s)',
    (mode) => {
      const layout: NativeTradeLabelLayout = {
        axisTags: resolveLive(sources),
        staticPriceScale: mode === 'held' ? staticPriceScale : null,
        revision: 1,
      };
      const tag = layout.axisTags.find(
        (tag) => tag.id === (mode === 'liquidation' ? 'priceLine:liq' : 'priceLine:stop-owner-sl'),
      )!;
      const state: NativeBracketDragInteractionState = {
        active: shared(false),
        activeObjectId: shared(''),
        activeObjectType: shared(''),
        activeBracketType: shared(''),
        activePrice: shared(0),
        activeEntryPrice: shared(0),
        activeDragStartX: shared(0),
        activeDragStartY: shared(0),
        activeDragCurrentX: shared(0),
        activeDragCurrentY: shared(0),
        activePositionNotional: shared(0),
        activePositionIsLong: shared(true),
        activePartialPercent: shared(100),
        activePartialEnabled: shared(false),
        activeLadderDirection: shared(1),
        activeColor: shared(''),
        activeLineColor: shared(''),
        startPrice: shared(0),
        pricePerPixel: shared(0),
        touchSequence: shared(0),
        touchStartedAt: shared(0),
      };
      const beginBracketMove = vi.fn();
      const commitBracketMove = vi.fn();
      const gesture = createNativeBracketDragGesture({
        beginBracketMove,
        commitBracketMove,
        clearNativeBracketDrag: vi.fn(),
        bracketDragInteractionState: state,
        frame,
        sharedViewport,
        tradeLabelHeight: TRADE_LABEL_HEIGHT,
        tradeLineActionZones: shared([sl]),
        tradeLineRows: shared(rowsFor(sources)),
        tradeLabelLayout: shared(layout),
        drawnTradeLabelLayoutRevision: shared(mode === 'settling' ? 2 : 1),
      }) as unknown as { handlers: Record<string, (...args: any[]) => void> };
      const point = { x: frame.priceAxisLeft + 10, y: tag.centerY };
      const fail = vi.fn();
      gesture.handlers.onTouchesDown({ allTouches: [point], changedTouches: [point] }, { fail });
      gesture.handlers.onBegin(point);
      if (mode !== 'live') {
        expect(fail).toHaveBeenCalledOnce();
        expect(state.active.value).toBe(false);
        expect(beginBracketMove).not.toHaveBeenCalled();
        expect(commitBracketMove).not.toHaveBeenCalled();
        return;
      }
      expect(fail).not.toHaveBeenCalled();
      expect(state.activeObjectId.value).toBe('stop-owner');
      expect(state.activeBracketType.value).toBe('sl');
      expect(state.activePrice.value).toBe(sl.price);
      gesture.handlers.onUpdate({ translationX: 0, translationY: 20 });
      gesture.handlers.onEnd({ translationX: 0, translationY: 20 }, true);
      expect(beginBracketMove).toHaveBeenCalledOnce();
      expect(commitBracketMove).toHaveBeenCalledExactlyOnceWith(
        'order',
        'stop-owner',
        'sl',
        sl.price - 20 * (1000 / 364),
        undefined,
        expect.objectContaining({ sequence: 1 }),
      );
    },
  );
});

describe('order drag touch-down on drawn axis tags (TEAL-295)', () => {
  /** Every source order is editable, so only the drawn tag keeps a neighbour's handle from arming. */
  function orderDragGesture(sources: readonly NativePriceAxisTagSource[], rows = rowsFor(sources), editable = true) {
    const layout: NativeTradeLabelLayout = { axisTags: resolveLive(sources), staticPriceScale: null };
    const state: NativeOrderDragInteractionState = {
      active: shared(false),
      activeObjectId: shared(''),
      activePrice: shared(0),
      startPrice: shared(0),
      pricePerPixel: shared(0),
      touchArmed: shared(false),
      touchObjectId: shared(''),
      touchSequence: shared(0),
      touchStartedAt: shared(0),
    };
    const onSelectTradeLine = vi.fn();
    const beginOrderMove = vi.fn();
    const commitOrderMove = vi.fn();
    const gesture = createNativeOrderDragGesture({
      beginOrderMove,
      commitOrderMove,
      onSelectTradeLine,
      orderDragState: state,
      frame,
      sharedViewport,
      tradeLabelHeight: TRADE_LABEL_HEIGHT,
      orderDragZones: shared(
        sources
          .filter((source) => editable && source.sourceType === 'order')
          .map((source) => ({ objectId: source.objectId, price: source.price, x1: 80, x2: 220 })),
      ),
      tradeLineActionZones: shared([]),
      tradeLineRows: shared(rows),
      tradeLabelLayout: shared(layout),
    }) as unknown as { handlers: Record<string, (...args: any[]) => void> };
    const touchDown = (point: { x: number; y: number }) => {
      const fail = vi.fn();
      gesture.handlers.onTouchesDown({ allTouches: [point], changedTouches: [point] }, { fail });
      return fail;
    };
    return { layout, state, gesture, touchDown, onSelectTradeLine, beginOrderMove, commitOrderMove };
  }

  it.each(['overflow', 'tp', 'sl', 'body'] as const)(
    'leaves %s pixels to their owner before the row slop can select a neighbour',
    (kind) => {
      const sources =
        kind === 'overflow'
          ? Array.from({ length: 30 }, (_, index) => orderSource(`o${index}`, 150 + index))
          : [
              orderSource('owner', 200),
              bracketSource('owner', kind === 'sl' ? 'sl' : 'tp', 100),
              orderSource('neighbour', 108),
            ];
      const { layout: probe } = orderDragGesture(sources);
      const tag = probe.axisTags.find((tag) =>
        kind === 'overflow'
          ? tag.overflowCount !== undefined
          : tag.id === `priceLine:owner-${kind === 'sl' ? 'sl' : 'tp'}`,
      )!;
      // Just inside the painted tag, within the neighbouring row's 8 pt slop.
      const point = {
        x: kind === 'body' ? 150 : frame.priceAxisLeft + 10,
        y: tag.centerY + (kind === 'overflow' ? -1 : 1) * (tag.height / 2 - 0.25),
      };
      const rows = kind === 'body' ? rowsFor([orderSource('body-owner', point.y)]) : rowsFor(sources);
      // The body control has no editable handle, so its row selects its owner.
      const { state, touchDown, onSelectTradeLine, beginOrderMove, commitOrderMove } = orderDragGesture(
        sources,
        rows,
        kind !== 'body',
      );
      expect(touchDown(point)).toHaveBeenCalledOnce();
      if (kind === 'body') expect(onSelectTradeLine).toHaveBeenCalledExactlyOnceWith('order', 'body-owner');
      else expect(onSelectTradeLine).not.toHaveBeenCalled();
      expect(state.touchArmed.value).toBe(false);
      expect(state.touchObjectId.value).toBe('');
      expect(state.touchSequence.value).toBe(0);
      expect(state.active.value).toBe(false);
      expect(beginOrderMove).not.toHaveBeenCalled();
      expect(commitOrderMove).not.toHaveBeenCalled();
    },
  );

  // Codex's combined regression on #1611 against #1612: the TEAL-295 guard must not refuse an
  // order's own tag, even with a neighbour's row slop reaching under the finger (TEAL-296).
  it('still drags an order by its own tag when it is drawn over a neighbour row', () => {
    // The fixed last-trade tag displaces the owner's tag down onto the neighbour's line.
    const sources = [lastTradeSource(195), orderSource('owner', 196), orderSource('neighbour', 215)];
    const { layout, state, gesture, touchDown, onSelectTradeLine, beginOrderMove, commitOrderMove } =
      orderDragGesture(sources);
    const tag = layout.axisTags.find((tag) => tag.id === getNativeTradeLineTagId('order', 'owner'))!;
    const point = { x: frame.priceAxisLeft + 10, y: Math.min(215, tag.centerY + tag.height / 2 - 0.25) };
    expect(Math.abs(point.y - tag.centerY)).toBeLessThan(tag.height / 2);
    // Without the drawn tag, the row under the finger is the neighbour's.
    expect(
      findNativeTradeLineRow({
        rows: rowsFor(sources),
        tradeLabelLayout: { axisTags: [], staticPriceScale: null },
        x: point.x,
        y: point.y,
        sharedViewport,
        frame,
        tradeLabelHeight: TRADE_LABEL_HEIGHT,
      })?.objectId,
    ).toBe('neighbour');
    expect(touchDown(point)).not.toHaveBeenCalled();
    expect(state.touchArmed.value).toBe(true);
    expect(state.touchObjectId.value).toBe('owner');
    expect(onSelectTradeLine).not.toHaveBeenCalled();
    gesture.handlers.onStart(point);
    gesture.handlers.onUpdate({ translationY: 20 });
    gesture.handlers.onEnd({ translationX: 0, translationY: 20 }, true);
    expect(onSelectTradeLine).toHaveBeenCalledExactlyOnceWith('order', 'owner');
    expect(beginOrderMove).toHaveBeenCalledExactlyOnceWith('owner', expect.any(Object));
    expect(commitOrderMove).toHaveBeenCalledExactlyOnceWith(
      'owner',
      expect.any(Number),
      expect.objectContaining({ sequence: 1 }),
    );
    expect(commitOrderMove.mock.calls[0][1]).toBeLessThan(sources[0].price);
  });
});
