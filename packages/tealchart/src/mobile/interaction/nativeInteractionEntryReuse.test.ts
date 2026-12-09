import type { SharedValue } from 'react-native-reanimated';
import type {
  NativeOrderDragZone,
  NativeTradeLineActionZone,
  NativeTradeLineGeometry,
  NativeTradeLineRow,
} from '../utils/tradeLineLayout';

import { describe, expect, it } from 'vitest';

import {
  createNativeInteractionGeometryPublisher,
  reuseNativeInteractionEntries,
} from './nativeInteractionSharedValues';

// TEAL-453: Worklets serializes by identity, so a republish keeps every unchanged zone object.
interface Entry {
  id: string;
  value: number;
}
const isEqual = (entry: Entry, other: Entry) => entry.id === other.id && entry.value === other.value;
const keyOf = (entry: Entry) => entry.id;

describe('reuseNativeInteractionEntries', () => {
  it('returns the previous list when every entry is equal', () => {
    const previous = [
      { id: 'a', value: 1 },
      { id: 'b', value: 2 },
    ];
    expect(
      reuseNativeInteractionEntries(
        previous,
        [
          { id: 'a', value: 1 },
          { id: 'b', value: 2 },
        ],
        isEqual,
        keyOf,
      ),
    ).toBe(previous);
  });

  it('keeps unchanged entries, including ones that moved, and copies changed ones', () => {
    const previous = [
      { id: 'a', value: 1 },
      { id: 'b', value: 2 },
      { id: 'c', value: 3 },
    ];
    const changed = { id: 'b', value: 5 };
    const copied: Entry[] = [];
    const result = reuseNativeInteractionEntries(
      previous,
      [{ id: 'new', value: 0 }, { id: 'a', value: 1 }, changed, { id: 'c', value: 3 }],
      isEqual,
      keyOf,
      (entry) => {
        const copy = { ...entry };
        copied.push(copy);
        return copy;
      },
    );
    expect(result).toEqual([{ id: 'new', value: 0 }, { id: 'a', value: 1 }, changed, { id: 'c', value: 3 }]);
    expect(result[1]).toBe(previous[0]);
    expect(result[3]).toBe(previous[2]);
    expect(result[2]).not.toBe(changed);
    expect(copied).toHaveLength(2);
  });

  it('copies everything on the first publication and returns a new list when one entry left', () => {
    const next = [{ id: 'a', value: 1 }];
    const first = reuseNativeInteractionEntries(undefined, next, isEqual, keyOf, (entry) => ({ ...entry }));
    expect(first).toEqual(next);
    expect(first[0]).not.toBe(next[0]);

    const previous = [
      { id: 'a', value: 1 },
      { id: 'b', value: 2 },
    ];
    const shorter = reuseNativeInteractionEntries(previous, [{ id: 'a', value: 1 }], isEqual, keyOf);
    expect(shorter).not.toBe(previous);
    expect(shorter).toEqual([{ id: 'a', value: 1 }]);
    expect(shorter[0]).toBe(previous[0]);
  });
});

describe('interaction geometry publisher reuse', () => {
  function shared<T>(value: T): SharedValue<T> {
    return { value } as SharedValue<T>;
  }
  const geometry = (objectId: string, price: number) =>
    ({
      objectType: 'order',
      objectId,
      price,
      leftLineStartX: 10,
      rightLineEndX: 300,
      labelX: 20,
      labelWidth: 60,
      priceLabelX: 90,
      priceLabelWidth: 50,
      dragZone: { objectId, price, x1: 10, x2: 80 },
      actionZones: [
        {
          objectType: 'order',
          objectId,
          actionType: 'cancel',
          price,
          entryPrice: price,
          partialEnabled: false,
          positionNotional: 0,
          positionIsLong: true,
          color: '#00a',
          lineColor: '#00a',
          x1: 82,
          x2: 102,
        },
      ],
    }) as unknown as NativeTradeLineGeometry;

  it('republishes only the zones and rows of the line that moved', () => {
    const orderDragZones = shared<NativeOrderDragZone[]>([]);
    const actionZones = shared<NativeTradeLineActionZone[]>([]);
    const rows = shared<NativeTradeLineRow[]>([]);
    const publisher = createNativeInteractionGeometryPublisher({ orderDragZones, actionZones, rows });

    publisher.syncGeometry([geometry('a', 100), geometry('b', 110)]);
    const before = { drag: orderDragZones.value, action: actionZones.value, rows: rows.value };

    publisher.syncGeometry([geometry('a', 100), geometry('b', 111)]);
    expect(orderDragZones.value).not.toBe(before.drag);
    expect(orderDragZones.value[0]).toBe(before.drag[0]);
    expect(orderDragZones.value[1]!.price).toBe(111);
    expect(actionZones.value[0]).toBe(before.action[0]);
    expect(actionZones.value[1]!.price).toBe(111);
    expect(rows.value.filter((row) => row.objectId === 'a')).toEqual(before.rows.filter((row) => row.objectId === 'a'));
    rows.value.filter((row) => row.objectId === 'a').forEach((row) => expect(before.rows).toContain(row));
    expect(rows.value.filter((row) => row.objectId === 'b').every((row) => row.price === 111)).toBe(true);

    const published = { drag: orderDragZones.value, action: actionZones.value, rows: rows.value };
    publisher.syncGeometry([geometry('a', 100), geometry('b', 111)]);
    expect(orderDragZones.value).toBe(published.drag);
    expect(actionZones.value).toBe(published.action);
    expect(rows.value).toBe(published.rows);
  });
});
