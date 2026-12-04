import type { SharedValue } from 'react-native-reanimated';
import type { NativeViewportSharedValues } from '../render/nativeSharedViewport';
import type { NativePriceAxisTagSource } from '../utils/priceAxisTagSources';
import type { NativeOrderDragZone, NativeTradeLineActionZone, NativeTradeLineRow } from '../utils/tradeLineLayout';
import type { NativeBracketDragSharedValues, NativeOrderDragSharedValues } from './nativeOemsDragState';

import { describe, expect, it } from 'vitest';

import { createNativeChartFrameFromPanes } from '../render/nativeChartFrame';
import { getNativePriceAxisTagFloor } from '../render/nativeSharedViewport';
import { getNativeTradeLineTagId } from '../utils/priceAxisTagSources';
import {
  canBeginNativeChartPan,
  findNativeBracketDragZone,
  findNativeBracketDragZoneIndex,
  findNativeOrderDragZone,
  findNativeOrderDragZoneIndex,
  findNativeTradeLineActionZone,
  findNativeTradeLineActionZoneIndex,
  findNativeTradeLineRow,
  isNativePriceAxisTagSourceSuppressedByBracketDrag,
  resolveNativePriceAxisTagCenters,
} from './nativeTradeLineHitTest';

const frame = createNativeChartFrameFromPanes({
  dimensions: {
    width: 160,
    height: 120,
    margins: {
      top: 0,
      right: 40,
      bottom: 20,
      left: 0,
    },
  },
  panes: [
    {
      id: 'main',
      type: 'main',
      top: 0,
      height: 100,
      yMin: 0,
      yMax: 100,
    },
  ],
});

function shared<T>(value: T): SharedValue<T> {
  return { value } as SharedValue<T>;
}

const sharedViewport: NativeViewportSharedValues = {
  startTime: shared(0),
  endTime: shared(1),
  priceMin: shared(0),
  priceMax: shared(100),
};

function orderDragState(objectId = '', price = 0): NativeOrderDragSharedValues {
  return {
    activeObjectId: shared(objectId),
    activePrice: shared(price),
    activeLabelText: shared(''),
    activePriceLabelText: shared(''),
  };
}

function bracketDragState(objectId = '', price = 0): NativeBracketDragSharedValues {
  return {
    activeObjectId: shared(objectId),
    activeObjectType: shared(objectId ? 'order' : ''),
    activeBracketType: shared('tp'),
    activePrice: shared(price),
    activeEntryPrice: shared(price),
    activeDragStartX: shared(0),
    activeDragCurrentX: shared(0),
    activeDragStartY: shared(0),
    activeDragCurrentY: shared(0),
    activePositionNotional: shared(0),
    activePositionIsLong: shared(true),
    activePartialPercent: shared(100),
    activePartialEnabled: shared(false),
    activeColor: shared('#00a8d8'),
  };
}

describe('native trade-line controls on lines closer than a label (AGT-162)', () => {
  // A resting limit at price 65 carries a TP chip; a reduce-only SL line sits 15 pt below
  // at 50. With an 18 pt label and 8 pt slop their hit bands overlap, and the chip comes
  // later in array order, which used to win any tap in the overlap.
  const rows: NativeTradeLineRow[] = [
    { objectType: 'order', objectId: 'sl', price: 50 },
    { objectType: 'order', objectId: 'limit', price: 65 },
  ];
  const zones: NativeTradeLineActionZone[] = [
    { objectType: 'order', objectId: 'sl', actionType: 'cancel', price: 50, x1: 60, x2: 80 },
    { objectType: 'order', objectId: 'limit', actionType: 'tp', price: 65, x1: 55, x2: 75 },
  ];
  const at = (y: number) => ({ zones, rows, x: 70, y, sharedViewport, frame, tradeLabelHeight: 18 });

  it('gives a tap the control on the nearest line, not the later one in array order', () => {
    // y=46 is 4 pt from the SL line and 11 pt from the limit's: the ✕ wins.
    expect(findNativeTradeLineActionZone(at(46))).toMatchObject({ objectId: 'sl', actionType: 'cancel' });
    // y=39 is 4 pt from the limit's line: its TP chip wins.
    expect(findNativeTradeLineActionZone(at(39))).toMatchObject({ objectId: 'limit', actionType: 'tp' });
  });

  it("never starts a bracket drag from a press nearest another line's ✕", () => {
    expect(findNativeBracketDragZoneIndex(at(46))).toBe(-1);
    expect(findNativeBracketDragZone(at(39))).toMatchObject({ objectId: 'limit', actionType: 'tp' });
  });

  it('keeps the topmost zone when two lines are equally near', () => {
    const tied: NativeTradeLineActionZone[] = [
      { objectType: 'order', objectId: 'older', actionType: 'cancel', price: 50, x1: 60, x2: 80 },
      { objectType: 'order', objectId: 'newer', actionType: 'cancel', price: 50, x1: 60, x2: 80 },
    ];
    const tiedRows: NativeTradeLineRow[] = [
      { objectType: 'order', objectId: 'older', price: 50 },
      { objectType: 'order', objectId: 'newer', price: 50 },
    ];
    expect(findNativeTradeLineActionZoneIndex({ ...at(50), zones: tied, rows: tiedRows })).toBe(1);
  });
});

describe('native trade-line hit testing', () => {
  it('finds the topmost matching order drag zone using live label y positions', () => {
    const rows: NativeTradeLineRow[] = [
      { objectType: 'order', objectId: 'older', price: 50 },
      { objectType: 'order', objectId: 'newer', price: 50 },
    ];
    const zones: NativeOrderDragZone[] = [
      { objectId: 'older', price: 50, x1: 10, x2: 80 },
      { objectId: 'newer', price: 50, x1: 10, x2: 80 },
    ];

    expect(
      findNativeOrderDragZoneIndex({
        zones,
        rows,
        x: 30,
        y: 60,
        sharedViewport,
        frame,
        tradeLabelHeight: 18,
      }),
    ).toBe(1);
    expect(
      findNativeOrderDragZone({
        zones,
        rows,
        x: 30,
        y: 60,
        sharedViewport,
        frame,
        tradeLabelHeight: 18,
      })?.objectId,
    ).toBe('newer');
    expect(
      findNativeOrderDragZone({
        zones,
        rows,
        x: 90,
        y: 60,
        sharedViewport,
        frame,
        tradeLabelHeight: 18,
      }),
    ).toBeNull();
  });

  it('distinguishes action zones from bracket drag zones', () => {
    const rows: NativeTradeLineRow[] = [{ objectType: 'position', objectId: 'position-1', price: 50 }];
    const zones: NativeTradeLineActionZone[] = [
      {
        objectType: 'position',
        objectId: 'position-1',
        actionType: 'close',
        price: 50,
        entryPrice: 50,
        partialEnabled: false,
        positionNotional: 0,
        positionIsLong: true,
        color: '#00a8d8',
        lineColor: '#00a8d8',
        x1: 10,
        x2: 30,
      },
      {
        objectType: 'position',
        objectId: 'position-1',
        actionType: 'tp',
        price: 50,
        entryPrice: 50,
        partialEnabled: true,
        positionNotional: 0,
        positionIsLong: true,
        color: '#00c878',
        lineColor: '#00c878',
        x1: 40,
        x2: 70,
      },
    ];

    expect(
      findNativeTradeLineActionZoneIndex({
        zones,
        rows,
        x: 20,
        y: 50,
        sharedViewport,
        frame,
        tradeLabelHeight: 18,
      }),
    ).toBe(0);
    expect(
      findNativeBracketDragZoneIndex({
        zones,
        rows,
        x: 20,
        y: 50,
        sharedViewport,
        frame,
        tradeLabelHeight: 18,
      }),
    ).toBe(-1);
    expect(
      findNativeBracketDragZoneIndex({
        zones,
        rows,
        x: 50,
        y: 50,
        sharedViewport,
        frame,
        tradeLabelHeight: 18,
      }),
    ).toBe(1);
    expect(
      findNativeTradeLineActionZone({
        zones,
        rows,
        x: 20,
        y: 50,
        sharedViewport,
        frame,
        tradeLabelHeight: 18,
      })?.actionType,
    ).toBe('close');
    expect(
      findNativeBracketDragZone({
        zones,
        rows,
        x: 50,
        y: 50,
        sharedViewport,
        frame,
        tradeLabelHeight: 18,
      })?.actionType,
    ).toBe('tp');
    expect(
      findNativeTradeLineActionZone({
        zones,
        rows,
        x: 90,
        y: 50,
        sharedViewport,
        frame,
        tradeLabelHeight: 18,
      }),
    ).toBeNull();
    expect(
      findNativeBracketDragZone({
        zones,
        rows,
        x: 20,
        y: 50,
        sharedViewport,
        frame,
        tradeLabelHeight: 18,
      }),
    ).toBeNull();
  });

  it('drags an editable TP line from a thin band along its own price, yielding to label controls', () => {
    const rows: NativeTradeLineRow[] = [{ objectType: 'order', objectId: 'order-1', price: 50 }];
    const lineZone: NativeTradeLineActionZone = {
      objectType: 'order',
      objectId: 'order-1',
      actionType: 'tp',
      price: 80,
      entryPrice: 50,
      dragPrice: 80,
      partialEnabled: false,
      positionNotional: 0,
      positionIsLong: true,
      color: '#00c878',
      lineColor: '#00c878',
      x1: 0,
      x2: 120,
      lineDrag: true,
    };
    const find = (zones: NativeTradeLineActionZone[], y: number, x = 60) =>
      findNativeBracketDragZoneIndex({ zones, rows, x, y, sharedViewport, frame, tradeLabelHeight: 18 });
    // Price 80 sits at y 20 in this 0-100 pane.
    expect(find([lineZone], 20)).toBe(0);
    expect(find([lineZone], 28)).toBe(0);
    expect(find([lineZone], 32)).toBe(-1);
    expect(find([lineZone], 20, 130)).toBe(-1);
    const chip: NativeTradeLineActionZone = { ...lineZone, price: 80, lineDrag: undefined, x1: 50, x2: 70 };
    expect(find([lineZone, chip], 20)).toBe(1);
  });

  it('blocks chart panning over OEMS labels and outside the plot', () => {
    const rows: NativeTradeLineRow[] = [{ objectType: 'order', objectId: 'order-1', price: 50 }];
    const orderZones: NativeOrderDragZone[] = [{ objectId: 'order-1', price: 50, x1: 10, x2: 80 }];
    const actionZones: NativeTradeLineActionZone[] = [
      {
        objectType: 'order',
        objectId: 'order-1',
        actionType: 'cancel',
        price: 50,
        entryPrice: 50,
        partialEnabled: false,
        positionNotional: 0,
        positionIsLong: true,
        color: '#00a8d8',
        lineColor: '#00a8d8',
        x1: 82,
        x2: 102,
      },
    ];

    expect(
      canBeginNativeChartPan({
        actionZones,
        orderDragZones: orderZones,
        rows,
        x: 40,
        y: 50,
        sharedViewport,
        frame,
        tradeLabelHeight: 18,
      }),
    ).toBe(false);
    expect(
      canBeginNativeChartPan({
        actionZones,
        orderDragZones: orderZones,
        rows,
        x: 90,
        y: 50,
        sharedViewport,
        frame,
        tradeLabelHeight: 18,
      }),
    ).toBe(false);
    expect(
      canBeginNativeChartPan({
        actionZones,
        orderDragZones: orderZones,
        rows,
        x: 150,
        y: 50,
        sharedViewport,
        frame,
        tradeLabelHeight: 18,
      }),
    ).toBe(false);
    expect(
      canBeginNativeChartPan({
        actionZones,
        orderDragZones: orderZones,
        rows,
        x: 110,
        y: 20,
        sharedViewport,
        frame,
        tradeLabelHeight: 18,
      }),
    ).toBe(true);
  });

  it('hits trade-line rows across the visible line span when label bounds are absent', () => {
    const rows: NativeTradeLineRow[] = [{ objectType: 'order', objectId: 'order-1', price: 50 }];

    expect(
      findNativeTradeLineRow({
        rows,
        x: 80,
        y: 50,
        sharedViewport,
        frame,
        tradeLabelHeight: 18,
      }),
    ).toEqual({ objectType: 'order', objectId: 'order-1', price: 50 });
    expect(
      canBeginNativeChartPan({
        actionZones: [],
        orderDragZones: [],
        rows,
        x: 80,
        y: 50,
        sharedViewport,
        frame,
        tradeLabelHeight: 18,
      }),
    ).toBe(false);
  });

  it('keeps OEMS hit zones on true chart-space trade-line centers', () => {
    const rows: NativeTradeLineRow[] = [{ objectType: 'order', objectId: 'order-1', price: 50 }];
    const orderZones: NativeOrderDragZone[] = [{ objectId: 'order-1', price: 50, x1: 10, x2: 80 }];
    const actionZones: NativeTradeLineActionZone[] = [
      {
        objectType: 'order',
        objectId: 'order-1',
        actionType: 'cancel',
        price: 50,
        entryPrice: 50,
        partialEnabled: false,
        positionNotional: 0,
        positionIsLong: true,
        color: '#00a8d8',
        lineColor: '#00a8d8',
        x1: 82,
        x2: 102,
      },
    ];

    expect(
      findNativeOrderDragZoneIndex({
        zones: orderZones,
        rows,
        x: 40,
        y: 50,
        sharedViewport,
        frame,
        tradeLabelHeight: 18,
      }),
    ).toBe(0);
    expect(
      findNativeOrderDragZoneIndex({
        zones: orderZones,
        rows,
        x: 40,
        y: 85,
        sharedViewport,
        frame,
        tradeLabelHeight: 18,
      }),
    ).toBe(-1);
    expect(
      findNativeTradeLineActionZoneIndex({
        zones: actionZones,
        rows,
        x: 90,
        y: 50,
        sharedViewport,
        frame,
        tradeLabelHeight: 18,
      }),
    ).toBe(0);
    expect(
      canBeginNativeChartPan({
        actionZones,
        orderDragZones: orderZones,
        rows,
        x: 40,
        y: 50,
        sharedViewport,
        frame,
        tradeLabelHeight: 18,
      }),
    ).toBe(false);
    expect(
      canBeginNativeChartPan({
        actionZones,
        orderDragZones: orderZones,
        rows,
        x: 40,
        y: 85,
        sharedViewport,
        frame,
        tradeLabelHeight: 18,
      }),
    ).toBe(true);
  });

  // A dragged tag leaves the stack: in it, neighbours displaced it while it
  // shoved them back, and the whole axis re-resolved every frame of the drag.
  it('drops the dragged order from the tag stack and leaves the rest resolved', () => {
    const sources: NativePriceAxisTagSource[] = [
      {
        sourceType: 'order',
        tagId: 'order:order-1',
        objectId: 'order-1',
        price: 25,
        height: 18,
        priority: 90,
      },
      {
        sourceType: 'order',
        tagId: 'order:order-2',
        objectId: 'order-2',
        price: 25,
        height: 18,
        priority: 90,
      },
    ];
    const resolveWith = (dragged?: string) =>
      resolveNativePriceAxisTagCenters({
        priceAxisTagSources: sources,
        sharedViewport,
        frame,
        orderDragState: dragged ? orderDragState(dragged, 80) : orderDragState(),
        bracketDragState: bracketDragState(),
        priceAxisTagHeight: 22,
      });

    expect(
      resolveWith()
        .map((tag) => tag.id)
        .sort(),
    ).toEqual(['order:order-1', 'order:order-2']);
    expect(resolveWith('order-1').map((tag) => tag.id)).toEqual(['order:order-2']);
  });

  it('places the last-trade tag at a live price from its own market and bar', () => {
    const source: NativePriceAxisTagSource = {
      sourceType: 'priceLine',
      tagId: 'priceLine:last-trade',
      objectId: 'last-trade',
      price: 25,
      height: 18,
      fixed: true,
      live: { market: 'BTCUSDT\n1', time: 1000, maxTextWidth: 40 },
    };
    const centerFor = (liveLastTrade: Parameters<typeof resolveNativePriceAxisTagCenters>[0]['liveLastTrade']) =>
      resolveNativePriceAxisTagCenters({
        priceAxisTagSources: [source],
        sharedViewport,
        frame,
        orderDragState: orderDragState(),
        bracketDragState: bracketDragState(),
        liveLastTrade,
        priceAxisTagHeight: 22,
      })[0];
    const live = { market: 'BTCUSDT\n1', time: 1000, price: 75, color: '#fff', text: '75', textWidth: 10 };
    const atPrice = (price: number) =>
      resolveNativePriceAxisTagCenters({
        priceAxisTagSources: [{ ...source, price }],
        sharedViewport,
        frame,
        orderDragState: orderDragState(),
        bracketDragState: bracketDragState(),
        priceAxisTagHeight: 22,
      })[0];

    expect(centerFor(live)).toEqual(atPrice(75));
    expect(centerFor({ ...live, market: 'ETHUSDT\n1' })).toEqual(atPrice(25));
    expect(centerFor({ ...live, time: 999 })).toEqual(atPrice(25));
    expect(centerFor({ ...live, textWidth: 60 })).toEqual(atPrice(25));
    expect(centerFor(null)).toEqual(atPrice(25));
  });

  // Native resolved indicator readouts in a second stack that never saw this
  // one, so a Bollinger tag and an order tag at the same price simply overlapped.
  // Web has shared the pass since 0f25f98a.
  describe('main-pane indicator readouts', () => {
    const outputSource = (id: string, price: number) => ({
      sourceType: 'indicatorOutput' as const,
      tagId: id,
      objectId: id,
      price,
      height: 11,
    });
    const lastTradeSource = (price: number) => ({
      sourceType: 'priceLine' as const,
      tagId: 'priceLine:last-trade',
      objectId: 'last-trade',
      price,
      height: 18,
      fixed: true,
    });
    const resolve = (sources: NativePriceAxisTagSource[]) =>
      resolveNativePriceAxisTagCenters({
        priceAxisTagSources: sources,
        sharedViewport,
        frame,
        orderDragState: orderDragState(),
        bracketDragState: bracketDragState(),
        priceAxisTagHeight: 22,
      });
    const centerOf = (resolved: ReturnType<typeof resolve>, id: string) =>
      resolved.find((tag) => tag.id === id)?.centerY;

    it('moves a readout off a fixed last-trade tag without moving the anchor', () => {
      const alone = resolve([lastTradeSource(50)]);
      const together = resolve([lastTradeSource(50), outputSource('main:indicator-output:bb:basis', 50)]);

      expect(centerOf(together, 'priceLine:last-trade')).toBe(centerOf(alone, 'priceLine:last-trade'));
      expect(centerOf(together, 'main:indicator-output:bb:basis')).not.toBe(centerOf(alone, 'priceLine:last-trade'));
    });

    // An order outranks a readout - priority 90 against 0 - so the order holds
    // its line and the readout gives way. Web flattens every non-fixed tag to
    // one priority and lets either move; native is deliberately stricter.
    it('gives way to an order tag at the same price rather than moving it', () => {
      const order = {
        sourceType: 'order' as const,
        tagId: 'order:order-1',
        objectId: 'order-1',
        price: 50,
        height: 17,
        priority: 90,
      };
      const alone = resolve([order]);
      const together = resolve([order, outputSource('main:indicator-output:bb:basis', 50)]);

      const orderCenter = centerOf(together, 'order:order-1');
      const outputCenter = centerOf(together, 'main:indicator-output:bb:basis');

      expect(orderCenter).toBe(centerOf(alone, 'order:order-1'));
      expect(outputCenter).toBeDefined();
      expect(Math.abs(outputCenter! - orderCenter!)).toBeGreaterThanOrEqual(17 / 2 + 11 / 2);
    });

    // The stack's floor is the time axis, not the pane's bottom edge, so a
    // readout at the low of the range cannot ride down onto the axis.
    it('keeps a readout off the time axis', () => {
      const resolved = resolve([outputSource('main:indicator-output:bb:lower', 0)]);
      const centerY = centerOf(resolved, 'main:indicator-output:bb:lower');

      expect(centerY).toBeDefined();
      expect(centerY! + 11 / 2).toBeLessThanOrEqual(getNativePriceAxisTagFloor(frame));
    });

    it('drops a readout whose value has left the viewport', () => {
      expect(resolve([outputSource('main:indicator-output:bb:upper', 400)])).toEqual([]);
    });
  });

  it('never adds a bracket drag source to the stack', () => {
    const resolved = resolveNativePriceAxisTagCenters({
      priceAxisTagSources: [],
      sharedViewport,
      frame,
      orderDragState: orderDragState(),
      bracketDragState: bracketDragState('order-1', 40),
      priceAxisTagHeight: 22,
    });

    expect(resolved).toEqual([]);
  });

  it('suppresses the stale static bracket tag source while the matching bracket drag preview is active', () => {
    const source: NativePriceAxisTagSource = {
      sourceType: 'priceLine',
      tagId: 'priceLine:order-1-tp',
      objectId: 'order-1-tp',
      price: 25,
      height: 22,
      priority: 70,
      bracketRef: {
        objectType: 'order',
        objectId: 'order-1',
        bracketType: 'tp',
      },
    };
    const activeBracketDragState = bracketDragState('order-1', 40);

    expect(isNativePriceAxisTagSourceSuppressedByBracketDrag(source, bracketDragState())).toBe(false);
    expect(isNativePriceAxisTagSourceSuppressedByBracketDrag(source, activeBracketDragState)).toBe(true);
    expect(
      resolveNativePriceAxisTagCenters({
        priceAxisTagSources: [source],
        sharedViewport,
        frame,
        orderDragState: orderDragState(),
        bracketDragState: activeBracketDragState,
        priceAxisTagHeight: 22,
      }),
      // The drag preview draws its own tag, pinned to the price, so nothing is
      // left in the stack for this bracket while the drag is live.
    ).toEqual([]);
  });

  it('clamps explicit offscreen price-line axis tags without stacking ordinary offscreen sources', () => {
    const sources: NativePriceAxisTagSource[] = [
      {
        sourceType: 'priceLine',
        tagId: 'priceLine:last',
        objectId: 'last',
        price: 200,
        height: 22,
        priority: 100,
        clampToPane: true,
      },
      {
        sourceType: 'priceLine',
        tagId: 'priceLine:canvas-only',
        objectId: 'canvas-only',
        price: -100,
        height: 22,
        priority: 10,
      },
    ];

    const resolved = resolveNativePriceAxisTagCenters({
      priceAxisTagSources: sources,
      sharedViewport,
      frame,
      orderDragState: orderDragState(),
      bracketDragState: bracketDragState(),
      priceAxisTagHeight: 22,
    });

    expect(resolved).toEqual([
      expect.objectContaining({
        id: 'priceLine:last',
        centerY: frame.mainPane.top + 11,
      }),
    ]);
  });

  it('does not hit or stack offscreen trade lines', () => {
    const rows: NativeTradeLineRow[] = [
      { objectType: 'order', objectId: 'offscreen-order', price: 200 },
      { objectType: 'position', objectId: 'offscreen-position', price: 200 },
    ];
    const orderZones: NativeOrderDragZone[] = [{ objectId: 'offscreen-order', price: 200, x1: 10, x2: 80 }];
    const actionZones: NativeTradeLineActionZone[] = [
      {
        objectType: 'order',
        objectId: 'offscreen-order',
        actionType: 'cancel',
        price: 200,
        entryPrice: 200,
        partialEnabled: false,
        positionNotional: 0,
        positionIsLong: true,
        color: '#00a8d8',
        lineColor: '#00a8d8',
        x1: 82,
        x2: 102,
      },
      {
        objectType: 'position',
        objectId: 'offscreen-position',
        actionType: 'tp',
        price: 200,
        entryPrice: 200,
        partialEnabled: true,
        positionNotional: 0,
        positionIsLong: true,
        color: '#00c878',
        lineColor: '#00c878',
        x1: 40,
        x2: 70,
      },
    ];
    const sources: NativePriceAxisTagSource[] = [
      {
        sourceType: 'order',
        tagId: 'order:offscreen-order',
        objectId: 'offscreen-order',
        price: 200,
        height: 18,
        priority: 90,
      },
      {
        sourceType: 'position',
        tagId: 'position:offscreen-position',
        objectId: 'offscreen-position',
        price: 200,
        height: 18,
        priority: 90,
      },
    ];

    expect(
      findNativeOrderDragZoneIndex({
        zones: orderZones,
        rows,
        x: 40,
        y: 50,
        sharedViewport,
        frame,
        tradeLabelHeight: 18,
      }),
    ).toBe(-1);
    expect(
      findNativeTradeLineActionZoneIndex({
        zones: actionZones,
        rows,
        x: 90,
        y: 9,
        sharedViewport,
        frame,
        tradeLabelHeight: 18,
      }),
    ).toBe(-1);
    expect(
      findNativeBracketDragZoneIndex({
        zones: actionZones,
        rows,
        x: 50,
        y: 9,
        sharedViewport,
        frame,
        tradeLabelHeight: 18,
      }),
    ).toBe(-1);
    expect(
      canBeginNativeChartPan({
        actionZones,
        orderDragZones: orderZones,
        rows,
        x: 40,
        y: 9,
        sharedViewport,
        frame,
        tradeLabelHeight: 18,
      }),
    ).toBe(true);
    expect(
      resolveNativePriceAxisTagCenters({
        priceAxisTagSources: sources,
        sharedViewport,
        frame,
        orderDragState: orderDragState(),
        bracketDragState: bracketDragState('offscreen-order', 200),
        priceAxisTagHeight: 22,
      }),
    ).toEqual([]);
  });
});

// TEAL-272: labels are drawn on their own lines and overlap; only the axis tags de-overlap.
// A touch on a drawn label belongs to the label drawn on top there, so a press never acts on
// an order hidden under the label the finger is on. Rows are in draw order, last on top.
describe('native hits on overlapping trade labels (TEAL-272)', () => {
  // Two quotes four points apart, on their lines at y=48 and y=52: their 18 pt labels overlap.
  const rows: NativeTradeLineRow[] = [
    { objectType: 'order', objectId: 'sell', price: 52, x1: 50, x2: 90 },
    { objectType: 'order', objectId: 'buy', price: 48, x1: 50, x2: 90 },
  ];
  const zones: NativeTradeLineActionZone[] = [
    { objectType: 'order', objectId: 'sell', actionType: 'cancel', price: 52, x1: 80, x2: 90 },
    { objectType: 'order', objectId: 'buy', actionType: 'cancel', price: 48, x1: 80, x2: 90 },
  ];
  const dragZones: NativeOrderDragZone[] = [
    { objectId: 'sell', price: 52, x1: 50, x2: 80 },
    { objectId: 'buy', price: 48, x1: 50, x2: 80 },
  ];
  const tradeLabelLayout = { axisTags: [], staticPriceScale: null };
  const touch = (x: number, y: number, topFirst: boolean) => {
    const order = <T>(list: readonly T[]) => (topFirst ? [...list].reverse() : [...list]);
    return {
      zones: order(zones),
      rows: order(rows),
      tradeLabelLayout,
      x,
      y,
      sharedViewport,
      frame,
      tradeLabelHeight: 18,
    };
  };

  describe.each([
    ['buy drawn on top', false, 'buy', 'sell'],
    ['sell drawn on top', true, 'sell', 'buy'],
  ])('%s', (_case, topFirst, top, covered) => {
    const coveredY = covered === 'sell' ? 40 : 60;

    it('gives a touch inside both labels to the label drawn on top, for tap, drag and long-press', () => {
      expect(findNativeTradeLineRow(touch(60, 50, topFirst))).toMatchObject({ objectId: top });
      expect(findNativeTradeLineActionZone(touch(85, 50, topFirst))).toMatchObject({
        objectId: top,
        actionType: 'cancel',
      });
      expect(findNativeOrderDragZone({ ...touch(60, 50, topFirst), zones: dragZones })).toMatchObject({
        objectId: top,
      });
    });

    it('gives the uncovered part of the label underneath to that label', () => {
      expect(findNativeTradeLineRow(touch(60, coveredY, topFirst))).toMatchObject({ objectId: covered });
      expect(findNativeTradeLineActionZone(touch(85, coveredY, topFirst))).toMatchObject({
        objectId: covered,
        actionType: 'cancel',
      });
    });
  });

  // Off every drawn box, in the slop around them, the nearest label still wins (AGT-162).
  it('gives the slop above and below the labels to the nearest one', () => {
    expect(findNativeTradeLineRow(touch(60, 35, false))).toMatchObject({ objectId: 'sell' });
    expect(findNativeTradeLineRow(touch(60, 65, false))).toMatchObject({ objectId: 'buy' });
    expect(findNativeTradeLineRow(touch(60, 75, false))).toBeNull();
  });

  // The way to a covered order: its axis tag. Tags de-overlap, and a tag row is hit where
  // the tag is drawn, so a tap there selects that order and brings its label on top.
  it('finds each order from its own de-overlapped axis tag', () => {
    const tagRows: NativeTradeLineRow[] = [
      ...rows,
      { objectType: 'order', objectId: 'sell', price: 52, x1: 100, x2: 120, axisTag: true },
      { objectType: 'order', objectId: 'buy', price: 48, x1: 100, x2: 120, axisTag: true },
    ];
    const axisTags = [
      { id: getNativeTradeLineTagId('order', 'buy'), originalY: 52, centerY: 40, height: 18 },
      { id: getNativeTradeLineTagId('order', 'sell'), originalY: 48, centerY: 60, height: 18 },
    ];
    const tap = (y: number) => ({
      rows: tagRows,
      tradeLabelLayout: { axisTags, staticPriceScale: null },
      x: 110,
      y,
      sharedViewport,
      frame,
      tradeLabelHeight: 18,
    });
    expect(findNativeTradeLineRow(tap(40))).toMatchObject({ objectId: 'buy', axisTag: true });
    expect(findNativeTradeLineRow(tap(60))).toMatchObject({ objectId: 'sell', axisTag: true });
  });

  // A position drawn over an order (positions draw after orders): the position has no drag
  // zone, and the order's drag must not take a touch on the position drawn over it.
  it('refuses the order drag on a position label drawn over it, and drags from the uncovered order', () => {
    const mixedRows: NativeTradeLineRow[] = [
      { objectType: 'order', objectId: 'buy', price: 48, x1: 50, x2: 90 },
      { objectType: 'position', objectId: 'pos', price: 52, x1: 50, x2: 90 },
    ];
    const press = (y: number) => ({
      zones: [dragZones[1]],
      rows: mixedRows,
      tradeLabelLayout,
      x: 60,
      y,
      sharedViewport,
      frame,
      tradeLabelHeight: 18,
    });
    expect(findNativeOrderDragZone(press(50))).toBeNull();
    expect(findNativeTradeLineRow(press(50))).toMatchObject({ objectType: 'position', objectId: 'pos' });
    expect(findNativeOrderDragZone(press(60))).toMatchObject({ objectId: 'buy' });
  });

  // A foreign TP/SL line through a label never takes a touch on that label.
  it("never takes another order's TP/SL line from a label drawn over it", () => {
    const sellTp = {
      ...zones[0],
      actionType: 'tp',
      price: 40,
      x1: 0,
      x2: 120,
      lineDrag: true,
    } as NativeTradeLineActionZone;
    const withTp = (x: number, y: number) => ({ ...touch(x, y, false), zones: [...zones, sellTp] });
    // y=60: on buy's label only, which the sell TP line runs through.
    expect(findNativeTradeLineActionZone(withTp(60, 60))).toBeNull();
    expect(findNativeBracketDragZoneIndex(withTp(60, 60))).toBe(-1);
    // Clear of every label, the line is still its own order's.
    const below = { ...sellTp, price: 15 } as NativeTradeLineActionZone;
    expect(findNativeTradeLineActionZone({ ...touch(60, 85, false), zones: [...zones, below] })).toMatchObject({
      objectId: 'sell',
      actionType: 'tp',
    });
  });
});

describe('a trade label stays on its price when its tag gives way to last trade', () => {
  // Sam's BTCUSDT chart: last trade 59,910.8 with its two-line countdown tag, and a
  // resting chase buy at 59,910.7. The buy's tag stacks under last trade's, which is
  // fine on the axis, but its label rode that tag 26 pt down and read as an order
  // tens of dollars under the market.
  const phoneFrame = createNativeChartFrameFromPanes({
    dimensions: { width: 390, height: 420, margins: { top: 24, right: 76, bottom: 32, left: 0 } },
    panes: [{ id: 'main', type: 'main', top: 24, height: 364, yMin: 59800, yMax: 60000 }],
  });
  const phoneViewport: NativeViewportSharedValues = {
    startTime: shared(0),
    endTime: shared(1),
    priceMin: shared(59800),
    priceMax: shared(60000),
  };
  const priceToY = (price: number) => 24 + ((60000 - price) / 200) * 364;
  const yToPrice = (y: number) => 60000 - ((y - 24) / 364) * 200;
  const lastTrade: NativePriceAxisTagSource = {
    sourceType: 'priceLine',
    tagId: 'priceLine:last-trade',
    objectId: 'last-trade',
    price: 59910.8,
    height: 30,
    fixed: true,
  };
  const order = (objectId: string, price: number): NativePriceAxisTagSource => ({
    sourceType: 'order',
    tagId: getNativeTradeLineTagId('order', objectId),
    objectId,
    price,
    height: 18,
    priority: 90,
  });
  const resolve = (sources: NativePriceAxisTagSource[]) => {
    const tags = resolveNativePriceAxisTagCenters({
      priceAxisTagSources: sources,
      sharedViewport: phoneViewport,
      frame: phoneFrame,
      orderDragState: orderDragState(),
      bracketDragState: bracketDragState(),
      priceAxisTagHeight: 18,
    });
    return { tags, layout: { axisTags: tags, staticPriceScale: null } };
  };

  it('hits the label at 59,910.7 while its tag stacks under last trade', () => {
    const { tags, layout } = resolve([lastTrade, order('chase', 59910.7)]);
    const priceY = priceToY(59910.7);
    const tagY = tags.find((tag) => tag.id === 'order:chase')?.centerY ?? NaN;
    // The axis tag may give way; the label may not.
    expect(tagY - priceY).toBeGreaterThan(20);
    expect(yToPrice(priceY)).toBeCloseTo(59910.7, 5);

    const zones: NativeTradeLineActionZone[] = [
      { objectType: 'order', objectId: 'chase', actionType: 'cancel', price: 59910.7, x1: 200, x2: 220 },
    ];
    const rows: NativeTradeLineRow[] = [{ objectType: 'order', objectId: 'chase', price: 59910.7, x1: 80, x2: 314 }];
    const hit = (y: number) => ({
      zones,
      rows,
      tradeLabelLayout: layout,
      x: 210,
      y,
      sharedViewport: phoneViewport,
      frame: phoneFrame,
      tradeLabelHeight: 18,
    });
    expect(findNativeTradeLineActionZone(hit(priceY))).toMatchObject({ objectId: 'chase', actionType: 'cancel' });
    expect(findNativeTradeLineRow(hit(priceY))).toMatchObject({ objectId: 'chase' });
    // Nothing is drawn where the label used to land, so nothing is hit there.
    expect(findNativeTradeLineActionZone(hit(tagY))).toBeNull();
    expect(findNativeTradeLineRow(hit(tagY))).toBeNull();
  });

  it('hits two near-price labels each on its own line, the later drawn on top', () => {
    const { layout } = resolve([lastTrade, order('upper', 59910.7), order('lower', 59910.6)]);
    const rows: NativeTradeLineRow[] = [
      { objectType: 'order', objectId: 'upper', price: 59910.7, x1: 80, x2: 314 },
      { objectType: 'order', objectId: 'lower', price: 59910.6, x1: 80, x2: 314 },
    ];
    const row = (y: number) =>
      findNativeTradeLineRow({
        rows,
        tradeLabelLayout: layout,
        x: 120,
        y,
        sharedViewport: phoneViewport,
        frame: phoneFrame,
        tradeLabelHeight: 18,
      });
    expect(row(priceToY(59910.7))).toMatchObject({ objectId: 'lower' });
    expect(row(priceToY(59910.7) - 8.9)).toMatchObject({ objectId: 'upper' });
  });
});

describe('a position label stays on its entry when indicator tags push its axis tag', () => {
  // Sam's BTCUSDT chart (OTA v27): Long 0.966 at 60,372.0 under a Bollinger basis
  // readout at 60,394.8 and last trade at 60,459.3. Its axis tag stacked below both,
  // and the label rode it about 25 pt under the position line.
  const phoneFrame = createNativeChartFrameFromPanes({
    dimensions: { width: 390, height: 420, margins: { top: 24, right: 76, bottom: 32, left: 0 } },
    panes: [{ id: 'main', type: 'main', top: 24, height: 364, yMin: 59900, yMax: 61100 }],
  });
  const phoneViewport: NativeViewportSharedValues = {
    startTime: shared(0),
    endTime: shared(1),
    priceMin: shared(59900),
    priceMax: shared(61100),
  };
  const priceToY = (price: number) => 24 + ((61100 - price) / 1200) * 364;
  const yToPrice = (y: number) => 61100 - ((y - 24) / 364) * 1200;
  const sources: NativePriceAxisTagSource[] = [
    {
      sourceType: 'priceLine',
      tagId: 'priceLine:last-trade',
      objectId: 'last-trade',
      price: 60459.3,
      height: 30,
      fixed: true,
    },
    { sourceType: 'indicatorOutput', tagId: 'bb:upper', objectId: 'bb:upper', price: 60629.3, height: 18 },
    { sourceType: 'indicatorOutput', tagId: 'bb:basis', objectId: 'bb:basis', price: 60394.8, height: 18 },
    {
      sourceType: 'position',
      tagId: getNativeTradeLineTagId('position', 'long'),
      objectId: 'long',
      price: 60372,
      height: 18,
      priority: 90,
    },
  ];

  it('hits the label at 60,372.0 while its tag stacks under the readouts', () => {
    const tags = resolveNativePriceAxisTagCenters({
      priceAxisTagSources: sources,
      sharedViewport: phoneViewport,
      frame: phoneFrame,
      orderDragState: orderDragState(),
      bracketDragState: bracketDragState(),
      priceAxisTagHeight: 18,
    });
    const layout = { axisTags: tags, staticPriceScale: null };
    const priceY = priceToY(60372);
    const tagY = tags.find((tag) => tag.id === 'position:long')?.centerY ?? NaN;
    expect(tagY - priceY).toBeGreaterThan(9);
    expect(yToPrice(priceY)).toBeCloseTo(60372, 5);

    const rows: NativeTradeLineRow[] = [{ objectType: 'position', objectId: 'long', price: 60372, x1: 80, x2: 314 }];
    const hit = (y: number) => ({
      rows,
      tradeLabelLayout: layout,
      x: 120,
      y,
      sharedViewport: phoneViewport,
      frame: phoneFrame,
      tradeLabelHeight: 18,
    });
    expect(findNativeTradeLineRow(hit(priceY))).toMatchObject({ objectId: 'long' });
    expect(findNativeTradeLineRow(hit(priceY + 25))).toBeNull();
  });
});

describe('standalone closing-order axis drag (TEAL-296)', () => {
  const zones: NativeOrderDragZone[] = [
    { objectId: 'tp', price: 80, x1: 10, x2: 60 },
    { objectId: 'other', price: 50, x1: 10, x2: 60 },
  ];
  const tag = { id: 'order:tp', centerY: 50, height: 18, trade: true };
  const at = (axisTag = tag, dragZones = zones) => ({
    zones: dragZones,
    rows: [] as NativeTradeLineRow[],
    tradeLabelLayout: { axisTags: [axisTag], staticPriceScale: null },
    x: 140,
    y: 50,
    sharedViewport,
    frame,
    tradeLabelHeight: 18,
  });

  it('uses the displaced tag owner instead of the order underneath its painted position', () => {
    expect(findNativeOrderDragZone(at())).toBe(zones[0]);
    expect(findNativeOrderDragZone(at(tag, [...zones].reverse()))).toBe(zones[0]);
  });

  it('requires exactly one editable handle for the owner', () => {
    expect(findNativeOrderDragZone(at(tag, [zones[1]]))).toBeNull();
    expect(findNativeOrderDragZone(at(tag, [...zones, { ...zones[0] }]))).toBeNull();
  });

  it.each([
    { ...tag, id: 'position:tp' },
    { ...tag, id: 'priceLine:tp-tp', ownerTagId: 'order:tp' },
    { ...tag, id: 'priceLine:tp-sl', ownerTagId: 'order:tp' },
    { ...tag, id: 'priceLine:liquidation', ownerTagId: 'order:tp' },
    { ...tag, overflowCount: 2 },
    { ...tag, hidden: true },
  ])('refuses non-order, hidden or overflow tags: %j', (axisTag) => {
    expect(findNativeOrderDragZone(at(axisTag))).toBeNull();
  });

  it('does not borrow a nearby tag outside its painted bounds', () => {
    expect(findNativeOrderDragZone({ ...at(), y: 60 })).toBeNull();
  });

  it('keeps the label handle and bare line behavior', () => {
    expect(findNativeOrderDragZone({ ...at(), x: 30, y: 20 })).toBe(zones[0]);
    expect(findNativeOrderDragZone({ ...at(), x: 90, y: 20 })).toBeNull();
  });
});
