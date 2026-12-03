import type { SharedValue } from 'react-native-reanimated';
import type { OrderLineRenderData } from '../../types';
import type { NativeViewportSharedValues } from '../render/nativeSharedViewport';
import type { NativePriceAxisTagSource } from '../utils/priceAxisTagSources';
import type { NativeBracketDragInteractionState, NativeOrderDragInteractionState } from './nativeOemsDragState';
import type { NativeTradeLabelLayout } from './nativeTradeLineHitTest';

import { describe, expect, it, vi } from 'vitest';

import { getTealchartApiLineRenderSnapshot, TealchartApi } from '../../TealchartApi';
import { createNativeChartFrameFromPanes } from '../render/nativeChartFrame';
import { createNativeChartProjection } from '../render/nativeProjection';
import { getNativePriceAxisTagFloor } from '../render/nativeSharedViewport';
import { createNativePriceAxisLane } from '../utils/nativePriceAxisLane';
import { NATIVE_TRADE_TAG_OVERFLOW_ID } from '../utils/priceAxisTagLayout';
import { createNativePriceAxisTagSources, getNativeTradeLineTagId } from '../utils/priceAxisTagSources';
import {
  buildNativeTradeLineGeometries,
  createNativeOrderDragZones,
  createNativeTradeLineRows,
  getNativeOrderObjectId,
  promoteNativeSelectedTradeLineGeometry,
} from '../utils/tradeLineLayout';
import {
  findNativeOrderDragZone,
  findNativeTradeLineActionZone,
  findNativeTradeLineRow,
  findNativeTradeTagOverflowAt,
  getNativeTradeLinePriceScale,
  resolveHeldNativePriceAxisTagCenters,
  resolveNativePriceAxisTagCenters,
} from './nativeTradeLineHitTest';

// TEAL-272, the lead's bar for #1601: chart labels overlap on their lines, and the axis tags
// are the guaranteed route to every order. Every trade tag stays on the plot, readouts go
// first, and a tap on an order's tag selects it, which draws its label on top, so its own ✕
// and drag act on it. When even packed tags cannot fit, the rest collapse into a "+N" tag.

function shared<T>(value: T): SharedValue<T> {
  return { value } as SharedValue<T>;
}

const TAG_HEIGHT = 17;
const LABEL_HEIGHT = 18;
const frame = createNativeChartFrameFromPanes({
  dimensions: { width: 390, height: 420, margins: { bottom: 32, left: 62, right: 76, top: 24 } },
  panes: [{ id: 'main', type: 'main', top: 24, height: 364, yMin: 63000, yMax: 64000 }],
});
const viewport = { startTime: 0, endTime: 100, priceMin: 63000, priceMax: 64000 };
const sharedViewport: NativeViewportSharedValues = {
  startTime: shared(viewport.startTime),
  endTime: shared(viewport.endTime),
  priceMin: shared(viewport.priceMin),
  priceMax: shared(viewport.priceMax),
};
const idleOrderDrag = {
  activeObjectId: shared(''),
  activePrice: shared(0),
  active: shared(false),
  startPrice: shared(0),
  pricePerPixel: shared(0),
} as NativeOrderDragInteractionState;
const idleBracketDrag = {
  activeObjectId: shared(''),
  activeObjectType: shared(''),
  activeBracketType: shared(''),
  activePrice: shared(0),
  active: shared(false),
  startPrice: shared(0),
  pricePerPixel: shared(0),
} as unknown as NativeBracketDragInteractionState;
const priceAtY = (y: number) => viewport.priceMax - ((y - 24) / 364) * 1000;

async function sameOrders(count: number, y: number): Promise<OrderLineRenderData[]> {
  const api = new TealchartApi('BTCUSDT', '60');
  for (let index = 0; index < count; index += 1) {
    const line = await api.createOrderLine();
    line
      .setPrice(priceAtY(y))
      .setText('L')
      .setQuantity(`0.${index + 1}`)
      .setEditable(true)
      .setCancellable(true);
    line.onMove(vi.fn());
    line.onCancel(vi.fn());
  }
  const orders = getTealchartApiLineRenderSnapshot(api).orderLines;
  api.dispose();
  return orders;
}

const geometriesFor = (orders: OrderLineRenderData[]) =>
  buildNativeTradeLineGeometries(orders, [], {
    dimensions: frame.dimensions,
    priceLabelLane: createNativePriceAxisLane(frame),
    pricePrecision: 0.1,
    textWidth: (text) => text.length * 6.5,
    smallTextWidth: (text) => text.length * 5.5,
    positiveColor: '#00ff00',
    negativeColor: '#ff0000',
  });

const readouts = (count: number, y: number): NativePriceAxisTagSource[] =>
  Array.from({ length: count }, (_, index) => ({
    sourceType: 'indicatorOutput',
    tagId: `readout:${index}`,
    objectId: `readout:${index}`,
    price: priceAtY(y),
    height: 11,
  }));

function sourcesFor(orders: OrderLineRenderData[], extra: NativePriceAxisTagSource[] = []) {
  return [
    ...extra,
    ...createNativePriceAxisTagSources({
      extraPriceLines: [],
      bracketPriceLines: [],
      orderLines: orders,
      positionLines: [],
      tradeLineTagHeight: TAG_HEIGHT,
    }),
  ];
}

const liveLayout = (sources: NativePriceAxisTagSource[]): NativeTradeLabelLayout => ({
  axisTags: resolveNativePriceAxisTagCenters({
    priceAxisTagSources: sources,
    sharedViewport,
    frame,
    orderDragState: idleOrderDrag,
    bracketDragState: idleBracketDrag,
    priceAxisTagHeight: TAG_HEIGHT,
  }),
  staticPriceScale: null,
});

const heldLayout = (sources: NativePriceAxisTagSource[]): NativeTradeLabelLayout => {
  const staticPriceScale = getNativeTradeLinePriceScale(createNativeChartProjection({ frame, viewport }));
  return {
    axisTags: resolveHeldNativePriceAxisTagCenters({
      priceAxisTagSources: sources,
      staticPriceScale,
      sharedViewport,
      frame,
    }),
    staticPriceScale,
  };
};

const tagCentre = (layout: NativeTradeLabelLayout, order: OrderLineRenderData) =>
  layout.axisTags.find(
    (tag) => tag.id === getNativeTradeLineTagId('order', getNativeOrderObjectId(order)) && !tag.hidden,
  )?.centerY;

/** Tap the order's tag, select what it finds, then press its ✕ and drag its body. */
function routeThroughTag(layout: NativeTradeLabelLayout, orders: OrderLineRenderData[], order: OrderLineRenderData) {
  const geometries = geometriesFor(orders);
  const objectId = getNativeOrderObjectId(order);
  const own = geometries.find((geometry) => geometry.objectId === objectId)!;
  const hit = (geometryList: typeof geometries, x: number, y: number) => ({
    rows: createNativeTradeLineRows(geometryList),
    zones: geometryList.flatMap((geometry) => geometry.actionZones),
    tradeLabelLayout: layout,
    x,
    y,
    sharedViewport,
    frame,
    tradeLabelHeight: LABEL_HEIGHT,
  });
  const tag = findNativeTradeLineRow(hit(geometries, own.priceLabelX + 4, tagCentre(layout, order)!));
  if (!tag) return { tag: null };
  const selected = promoteNativeSelectedTradeLineGeometry(geometries, {
    objectType: tag.objectType,
    objectId: tag.objectId,
  });
  const lineY = own.price === order.price ? frame.mainPane.top + ((viewport.priceMax - order.price) / 1000) * 364 : NaN;
  const cancel = own.actionZones.find((zone) => zone.actionType === 'cancel')!;
  const cancelHit = findNativeTradeLineActionZone(hit(selected, (cancel.x1 + cancel.x2) / 2, lineY));
  const dragHit = findNativeOrderDragZone({
    ...hit(selected, (own.dragZone!.x1 + own.dragZone!.x2) / 2, lineY),
    zones: createNativeOrderDragZones(selected),
  });
  return {
    tag: tag.objectId,
    cancel: cancelHit && `${cancelHit.objectId}:${cancelHit.actionType}`,
    drag: dragHit?.objectId,
  };
}

describe('every trade tag is a route to its own order (TEAL-272)', () => {
  // Codex review of #1601 at d7330f40: 31 readouts at y=199 beside two orders at y=200
  // stacked both order tags past the bottom of the canvas, live and held.
  describe.each([
    ['live', liveLayout],
    ['held', heldLayout],
  ])('31 readouts beside two orders at one price (%s)', (_case, layoutFor) => {
    it('keeps both order tags on the plot, and each routes cancel and drag to its own order', async () => {
      const orders = await sameOrders(2, 200);
      const layout = layoutFor(sourcesFor(orders, readouts(31, 199)));
      const floor = getNativePriceAxisTagFloor(frame);
      for (const order of orders) {
        const centre = tagCentre(layout, order)!;
        expect(centre - TAG_HEIGHT / 2).toBeGreaterThanOrEqual(frame.mainPane.top - 0.5);
        expect(centre + TAG_HEIGHT / 2).toBeLessThanOrEqual(floor + 0.5);
        const objectId = getNativeOrderObjectId(order);
        expect(routeThroughTag(layout, orders, order)).toEqual({
          tag: objectId,
          cancel: `${objectId}:cancel`,
          drag: objectId,
        });
      }
      expect(layout.axisTags.some((tag) => tag.id === NATIVE_TRADE_TAG_OVERFLOW_ID)).toBe(false);
    });
  });

  it('collapses the orders the axis cannot hold into a "+N" tag that lists them', async () => {
    const orders = await sameOrders(30, 200);
    const layout = liveLayout(sourcesFor(orders));
    const overflow = layout.axisTags.find((tag) => tag.id === NATIVE_TRADE_TAG_OVERFLOW_ID)!;
    expect(overflow.overflowIds!.length).toBeGreaterThan(0);
    const listed = findNativeTradeTagOverflowAt(layout, frame, frame.priceAxisLeft + 10, overflow.centerY);
    expect(listed).toEqual(overflow.overflowIds);
    const shown = orders.filter((order) => tagCentre(layout, order) !== undefined);
    expect(shown.length + overflow.overflowIds!.length).toBe(orders.length);
    // Each tag still on the axis routes to its own order; the collapsed ones take no tag tap.
    for (const order of [shown[0], shown[shown.length - 1]]) {
      expect(routeThroughTag(layout, orders, order).tag).toBe(getNativeOrderObjectId(order));
    }
    expect(findNativeTradeTagOverflowAt(layout, frame, frame.priceAxisLeft + 10, frame.mainPane.top + 5)).toBeNull();
  });
});
