import type { SharedValue } from 'react-native-reanimated';
import type { NativePriceAxisTagSource } from '../utils/priceAxisTagSources';
import type {
  NativeOrderDragZone,
  NativeTradeLineActionZone,
  NativeTradeLineGeometry,
  NativeTradeLineRow,
} from '../utils/tradeLineLayout';

import { describe, expect, it } from 'vitest';

import {
  createNativeInteractionGeometryPublisher,
  publishNativePriceAxisTagSources,
  syncNativePriceAxisTagSources,
} from './nativeInteractionSharedValues';

function shared<T>(value: T): SharedValue<T> {
  return { value } as SharedValue<T>;
}

function fixture() {
  const orderDragZones = shared<NativeOrderDragZone[]>([]);
  const actionZones = shared<NativeTradeLineActionZone[]>([]);
  const rows = shared<NativeTradeLineRow[]>([]);
  return {
    orderDragZones,
    actionZones,
    rows,
    publisher: createNativeInteractionGeometryPublisher({ orderDragZones, actionZones, rows }),
  };
}

function writeOnlyShared<T>() {
  const writes: T[] = [];
  const target = {
    get value(): T {
      throw new Error('Unexpected synchronous read from the UI runtime');
    },
    set value(value: T) {
      writes.push(value);
    },
  } as SharedValue<T>;
  return { target, writes };
}

describe('native interaction shared values', () => {
  it('syncs trade-line drag, action, and row shared values from geometries', () => {
    const { orderDragZones, actionZones, rows, publisher } = fixture();
    const geometries = [
      {
        objectType: 'order',
        objectId: 'order-1',
        price: 100,
        leftLineStartX: 10,
        labelX: 20,
        labelWidth: 60,
        priceLabelX: 90,
        priceLabelWidth: 50,
        dragZone: { objectId: 'order-1', price: 100, x1: 10, x2: 80 },
        actionZones: [
          {
            objectType: 'order',
            objectId: 'order-1',
            actionType: 'cancel',
            price: 100,
            entryPrice: 100,
            partialEnabled: false,
            positionNotional: 0,
            positionIsLong: true,
            color: '#00a',
            lineColor: '#00a',
            x1: 82,
            x2: 102,
          },
        ],
      },
      {
        objectType: 'position',
        objectId: 'position-1',
        price: 110,
        leftLineStartX: 12,
        labelX: 22,
        labelWidth: 60,
        priceLabelX: 92,
        priceLabelWidth: 50,
        actionZones: [],
      },
    ] as NativeTradeLineGeometry[];

    publisher.syncGeometry(geometries);

    expect(orderDragZones.value).toEqual([{ objectId: 'order-1', price: 100, x1: 10, x2: 80 }]);
    expect(actionZones.value).toHaveLength(1);
    expect(rows.value).toEqual([
      { objectType: 'order', objectId: 'order-1', price: 100, x1: 20, x2: 80, leftLineStartX: 10 },
      { objectType: 'order', objectId: 'order-1', price: 100, x1: 90, x2: 140, axisTag: true },
      { objectType: 'position', objectId: 'position-1', price: 110, x1: 22, x2: 82, leftLineStartX: 12 },
      { objectType: 'position', objectId: 'position-1', price: 110, x1: 92, x2: 142, axisTag: true },
    ]);
  });

  it('refreshes row hit boxes when layout x bounds change without a price change', () => {
    const { rows, publisher } = fixture();
    const baseGeometry = {
      objectType: 'order',
      objectId: 'order-1',
      price: 100,
      leftLineStartX: 10,
      labelX: 20,
      labelWidth: 60,
      priceLabelX: 90,
      priceLabelWidth: 50,
      dragZone: { objectId: 'order-1', price: 100, x1: 40, x2: 80 },
      actionZones: [],
    } as NativeTradeLineGeometry;

    publisher.syncGeometry([baseGeometry]);
    const firstRows = rows.value;

    publisher.syncGeometry([{ ...baseGeometry, leftLineStartX: 24, labelX: 34, priceLabelX: 104 }]);

    expect(rows.value).not.toBe(firstRows);
    expect(rows.value).toEqual([
      { objectType: 'order', objectId: 'order-1', price: 100, x1: 34, x2: 94, leftLineStartX: 24 },
      { objectType: 'order', objectId: 'order-1', price: 100, x1: 104, x2: 154, axisTag: true },
    ]);
  });

  // The long-press reads the flag on the UI thread; an equality that ignored it
  // left a line that just gained its menu unable to open it.
  it('refreshes rows when a line gains or loses its context menu', () => {
    const { rows, publisher } = fixture();
    const baseGeometry = {
      objectType: 'order',
      objectId: 'order-1',
      price: 100,
      leftLineStartX: 10,
      labelX: 20,
      labelWidth: 60,
      priceLabelX: 90,
      priceLabelWidth: 50,
      dragZone: null,
      actionZones: [],
    } as NativeTradeLineGeometry;

    publisher.syncGeometry([baseGeometry]);
    publisher.syncGeometry([{ ...baseGeometry, contextMenu: true }]);
    expect(rows.value[0].contextMenu).toBe(true);

    publisher.syncGeometry([baseGeometry]);
    expect(rows.value[0].contextMenu).toBeUndefined();
  });

  it("refreshes a menu line's long-press span when only the line's ends move", () => {
    const { rows, publisher } = fixture();
    const geometry = {
      objectType: 'order',
      objectId: 'order-1',
      price: 100,
      leftLineStartX: 10,
      rightLineEndX: 85,
      labelX: 20,
      labelWidth: 60,
      priceLabelX: 90,
      priceLabelWidth: 50,
      dragZone: null,
      actionZones: [],
      contextMenu: true,
    } as NativeTradeLineGeometry;

    publisher.syncGeometry([geometry]);
    // The left tool rail opening moves where the line starts; the label stays put.
    publisher.syncGeometry([{ ...geometry, leftLineStartX: 15 }]);
    expect(rows.value[0].contextMenuX1).toBe(15);
    publisher.syncGeometry([{ ...geometry, leftLineStartX: 15, rightLineEndX: 84 }]);
    expect(rows.value[0].contextMenuX2).toBe(84);
  });

  it('publishes bare-line hit ranges when their painted endpoints move without a label change', () => {
    const { rows, publisher } = fixture();
    const geometry = { objectType: 'order', objectId: 'o1', price: 100, labelX: 50, labelWidth: 60,
      priceLabelX: 150, priceLabelWidth: 40, leftLineStartX: 20, leftLineEndX: 48,
      rightLineStartX: 112, rightLineEndX: 148, dragZone: null, actionZones: [] } as NativeTradeLineGeometry;
    publisher.syncGeometry([geometry]);
    const previous = rows.value;
    publisher.syncGeometry([{ ...geometry, leftLineEndX: 45, rightLineStartX: 115 }]);
    expect(rows.value).not.toBe(previous);
    expect(rows.value[0]).toMatchObject({ leftLineStartX: 20, leftLineEndX: 45, rightLineStartX: 115, rightLineEndX: 148 });
  });

  it('refreshes action zones when bracket preview metadata changes', () => {
    const { actionZones, publisher } = fixture();
    const actionZone = {
      objectType: 'position',
      objectId: 'position-1',
      actionType: 'tp',
      price: 110,
      entryPrice: 100,
      dragPrice: 125,
      partialEnabled: true,
      positionNotional: 1_000,
      positionIsLong: true,
      color: '#00a',
      lineColor: '#00a',
      x1: 82,
      x2: 108,
    } satisfies NativeTradeLineActionZone;
    const geometries = [
      {
        objectType: 'position',
        objectId: 'position-1',
        price: 110,
        actionZones: [actionZone],
      },
    ] as NativeTradeLineGeometry[];

    publisher.syncGeometry(geometries);
    const firstZones = actionZones.value;
    publisher.syncGeometry([
      {
        ...geometries[0],
        actionZones: [{ ...actionZone, entryPrice: 101 }],
      },
    ] as NativeTradeLineGeometry[]);

    expect(actionZones.value).not.toBe(firstZones);
    expect(actionZones.value[0]?.entryPrice).toBe(101);
  });

  // An indicator readout's value moves every bar tick. The stack has to see
  // that as a change or the tag freezes at the price it first published.
  it('treats an indicator output value change as a source change', () => {
    const target = shared<NativePriceAxisTagSource[]>([]);
    const source = {
      sourceType: 'indicatorOutput',
      tagId: 'main:indicator-output:bb:basis',
      objectId: 'main:indicator-output:bb:basis',
      price: 63_500,
      height: 11,
    } satisfies NativePriceAxisTagSource;

    syncNativePriceAxisTagSources({ target, sources: [source] });
    const first = target.value;

    syncNativePriceAxisTagSources({ target, sources: [{ ...source }] });
    expect(target.value).toBe(first);

    syncNativePriceAxisTagSources({ target, sources: [{ ...source, price: 63_501 }] });
    expect(target.value).not.toBe(first);
    expect(target.value[0]?.price).toBe(63_501);
  });

  it('syncs price-axis tag sources without rebuilding unchanged sources', () => {
    const target = shared<NativePriceAxisTagSource[]>([]);
    const sources = [
      {
        sourceType: 'order',
        tagId: 'order:order-1',
        objectId: 'order-1',
        price: 100,
        height: 22,
        priority: 90,
      },
    ] satisfies NativePriceAxisTagSource[];

    syncNativePriceAxisTagSources({ target, sources });

    expect(target.value).toEqual(sources);

    const syncedSources = target.value;
    syncNativePriceAxisTagSources({ target, sources: [...sources] });

    expect(target.value).toBe(syncedSources);

    syncNativePriceAxisTagSources({
      target,
      sources: [{ ...sources[0], fixed: true }],
    });

    expect(target.value).not.toBe(syncedSources);
    expect(target.value[0].fixed).toBe(true);
  });

  it('publishes 200 lines without reading UI values or republishing identical frames', () => {
    const drag = writeOnlyShared<NativeOrderDragZone[]>();
    const actions = writeOnlyShared<NativeTradeLineActionZone[]>();
    const rows = writeOnlyShared<NativeTradeLineRow[]>();
    const publisher = createNativeInteractionGeometryPublisher({
      orderDragZones: drag.target,
      actionZones: actions.target,
      rows: rows.target,
    });
    const geometries = Array.from({ length: 200 }, (_, index) => ({
      objectType: 'order',
      objectId: `order-${index}`,
      price: 100 + index,
      labelX: 20,
      labelWidth: 60,
      priceLabelX: 90,
      priceLabelWidth: 50,
      dragZone: { objectId: `order-${index}`, price: 100 + index, x1: 20, x2: 80 },
      actionZones: [],
    })) as NativeTradeLineGeometry[];
    for (let frame = 0; frame < 120; frame++) {
      publisher.syncGeometry(geometries.map((line) => ({ ...line })));
    }
    expect(drag.writes).toHaveLength(1);
    expect(actions.writes).toHaveLength(1);
    expect(rows.writes).toHaveLength(1);
    expect(rows.writes[0]).toHaveLength(400);
    publisher.syncGeometry([]);
    publisher.syncGeometry([]);
    expect(drag.writes).toEqual([expect.any(Array), []]);
    expect(rows.writes).toEqual([expect.any(Array), []]);
    expect(actions.writes).toEqual([[]]);
  });

  it('retains its action snapshot when the caller later mutates an input', () => {
    const { actionZones, publisher } = fixture();
    const action = {
      objectType: 'position',
      objectId: 'position-1',
      actionType: 'tp',
      price: 110,
      entryPrice: 100,
      partialEnabled: true,
      positionNotional: 1000,
      positionIsLong: true,
      color: '#00a',
      lineColor: '#00a',
      x1: 82,
      x2: 108,
    } satisfies NativeTradeLineActionZone;
    const geometry = {
      objectType: 'position',
      objectId: 'position-1',
      price: 110,
      actionZones: [action],
    } as NativeTradeLineGeometry;
    publisher.syncGeometry([geometry]);
    action.entryPrice = 101;
    expect(actionZones.value[0].entryPrice).toBe(100);
    publisher.syncGeometry([geometry]);
    expect(actionZones.value[0].entryPrice).toBe(101);
  });

  it('clears a previous owner when a new publisher receives the same targets', () => {
    const targets = fixture();
    targets.publisher.syncGeometry([
      {
        objectType: 'order',
        objectId: 'old',
        price: 100,
        labelX: 20,
        labelWidth: 60,
        priceLabelX: 90,
        priceLabelWidth: 50,
        dragZone: { objectId: 'old', price: 100, x1: 20, x2: 80 },
        actionZones: [],
      },
    ] as NativeTradeLineGeometry[]);
    expect(targets.rows.value.length).toBeGreaterThan(0);
    const next = createNativeInteractionGeometryPublisher(targets);
    next.syncGeometry([]);
    expect(targets.orderDragZones.value).toEqual([]);
    expect(targets.actionZones.value).toEqual([]);
    expect(targets.rows.value).toEqual([]);
  });

  it('restores committed tag sources after the live indicator tail publishes between commits', () => {
    const target = shared<NativePriceAxisTagSource[]>([]);
    const sources = [
      {
        sourceType: 'indicatorOutput',
        tagId: 'indicator',
        objectId: 'indicator',
        price: 100,
        height: 22,
      },
    ] satisfies NativePriceAxisTagSource[];
    syncNativePriceAxisTagSources({ target, sources });
    publishNativePriceAxisTagSources(target, [{ ...sources[0], price: 101 }]);
    syncNativePriceAxisTagSources({ target, sources });
    expect(target.value[0].price).toBe(100);
  });

  it('syncs tag sources without reading the UI value back (TEAL-447)', () => {
    const { target, writes } = writeOnlyShared<NativePriceAxisTagSource[]>();
    const sources = [
      { sourceType: 'order', tagId: 'order:1', objectId: '1', price: 100, height: 22 },
    ] satisfies NativePriceAxisTagSource[];
    syncNativePriceAxisTagSources({ target, sources });
    syncNativePriceAxisTagSources({ target, sources: [...sources] });
    expect(writes).toEqual([sources]);
    publishNativePriceAxisTagSources(target, [{ ...sources[0], price: 101 }]);
    syncNativePriceAxisTagSources({ target, sources });
    expect(writes.map((write) => write[0]!.price)).toEqual([100, 101, 100]);
  });
});
