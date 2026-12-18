import type { OrderLineRenderData } from '../../types';
import type { NativeTradeLineGeometry } from '../utils/tradeLineLayout';
import type { NativeTradeLineScene, NativeTradeLineSceneLine } from './nativeTradeLineScene';

import { describe, expect, it } from 'vitest';

import { buildNativeTradeLineScene, shareEqualStructure, shareNativeTradeLineScene } from './nativeTradeLineScene';

const corners = { topLeft: true, topRight: false, bottomLeft: true, bottomRight: false };

function line(tagId: string, text: string): NativeTradeLineSceneLine {
  return {
    objectType: 'order',
    objectId: tagId,
    tagId,
    price: 100,
    priceLabelText: '100.00',
    priceTag: { heldTextX: 304, liveX: 300, liveWidth: 40, liveTextX: 304 },
    body: {
      opacity: 1,
      lineColor: '#0af',
      lineStrokeWidth: 1,
      dash: [4, 2],
      leftLineStartX: 0,
      leftLineEndX: 10,
      rightLineStartX: 50,
      rightLineEndX: 300,
      priceLabelX: 300,
      priceLabelWidth: 40,
      tagBackgroundColor: '#000',
      tagBorderColor: '#0af',
      tagTextColor: '#fff',
      connector: null,
      segments: [
        {
          x: 10,
          width: 30,
          textX: 12,
          displayText: 'LMT',
          backgroundColor: '#000',
          borderColor: '#0af',
          textColor: '#fff',
          accentColor: null,
          corners,
        },
        {
          x: 40,
          width: 40,
          textX: 42,
          displayText: text,
          backgroundColor: '#000',
          borderColor: '#0af',
          textColor: '#fff',
          accentColor: null,
          corners,
        },
      ],
      buttons: [
        {
          x: 80,
          width: 16,
          backgroundColor: '#000',
          borderColor: '#0af',
          iconColor: '#fff',
          corners,
          iconLines: [{ x1: 84, y1: 4, x2: 92, y2: 12 }] as never,
          iconText: null,
          textX: 84,
        },
      ],
    },
  } as NativeTradeLineSceneLine;
}

describe('trade-line scene sharing (TEAL-388)', () => {
  it('returns the previous scene when nothing changed, so nothing is written again', () => {
    const previous: NativeTradeLineScene = { lines: [line('a', '+1.00'), line('b', '+2.00')] };
    const next: NativeTradeLineScene = { lines: [line('a', '+1.00'), line('b', '+2.00')] };

    expect(shareNativeTradeLineScene(previous, next)).toBe(previous);
  });

  it('keeps unchanged lines and the unchanged parts of a changed line', () => {
    const previous: NativeTradeLineScene = { lines: [line('a', '+1.00'), line('b', '+2.00')] };
    const shared = shareNativeTradeLineScene(previous, { lines: [line('a', '+1.00'), line('b', '+2.50')] });

    expect(shared).not.toBe(previous);
    expect(shared.lines[0]).toBe(previous.lines[0]);
    const [before, after] = [previous.lines[1]!, shared.lines[1]!];
    expect(after).not.toBe(before);
    expect(after.body.segments[1]!.displayText).toBe('+2.50');
    expect(after.body.segments[0]).toBe(before.body.segments[0]);
    expect(after.body.buttons).toBe(before.body.buttons);
    expect(after.body.dash).toBe(before.body.dash);
    expect(after.priceTag).toBe(before.priceTag);
  });

  it("keeps a moved line's body and tag fit, so only its price and text are sent again", () => {
    const previous: NativeTradeLineScene = { lines: [line('a', '+1.00')] };
    const moved = { ...line('a', '+1.00'), price: 101, priceLabelText: '101.00' };
    const shared = shareNativeTradeLineScene(previous, { lines: [moved] });

    const [before, after] = [previous.lines[0]!, shared.lines[0]!];
    expect(after).not.toBe(before);
    expect(after.price).toBe(101);
    expect(after.priceLabelText).toBe('101.00');
    expect(after.body).toBe(before.body);
    expect(after.priceTag).toBe(before.priceTag);
  });

  it('matches lines by tag, not position, and drops lines that left', () => {
    const previous: NativeTradeLineScene = { lines: [line('a', '+1.00'), line('b', '+2.00')] };
    const shared = shareNativeTradeLineScene(previous, { lines: [line('b', '+2.00')] });

    expect(shared.lines).toHaveLength(1);
    expect(shared.lines[0]).toBe(previous.lines[1]);
  });

  it('never reuses a value that differs', () => {
    expect(shareEqualStructure({ a: 1, b: [1, 2] }, { a: 1, b: [1, 3] })).toEqual({ a: 1, b: [1, 3] });
    expect(shareEqualStructure({ a: 1 }, { a: 1, b: undefined })).toEqual({ a: 1, b: undefined });
    expect(shareEqualStructure([1, 2], [1, 2, 3])).toEqual([1, 2, 3]);
    expect(shareEqualStructure<unknown>({ a: 1 }, null)).toBeNull();
    expect(shareEqualStructure<unknown>({ a: 1, b: 2 }, { a: 1, c: 2 })).toEqual({ a: 1, c: 2 });
    expect(shareEqualStructure<unknown>({ a: 1, b: undefined }, { a: 1 })).toEqual({ a: 1 });
    expect(shareEqualStructure([1, 2, 3], [1, 2])).toEqual([1, 2]);
  });

  // TEAL-453: equal parts are handed back without a copy, and inputs are never written.
  it('copies only along the path to a change and leaves both inputs untouched', () => {
    const shared = { kept: { x: 1 } };
    const previous = { a: 1, nested: { list: [shared, { y: 2 }] }, other: { z: 3 } };
    const next = { a: 1, nested: { list: [{ kept: { x: 1 } }, { y: 4 }] }, other: { z: 3 } };
    const previousJson = JSON.stringify(previous);
    const nextJson = JSON.stringify(next);

    const result = shareEqualStructure(previous, next);

    expect(result).toEqual(next);
    expect(result).not.toBe(previous);
    expect(result.other).toBe(previous.other);
    expect(result.nested.list[0]).toBe(shared);
    expect(result.nested.list[1]).toEqual({ y: 4 });
    expect(result.nested).not.toBe(previous.nested);
    expect(JSON.stringify(previous)).toBe(previousJson);
    expect(JSON.stringify(next)).toBe(nextJson);
    expect(shareEqualStructure(previous, JSON.parse(previousJson))).toBe(previous);
  });
});

describe('trade-line scene line reuse (TEAL-453)', () => {
  const geometry = (objectId: string) =>
    ({
      objectType: 'order',
      objectId,
      price: 100,
      leftLineStartX: 0,
      leftLineEndX: 10,
      rightLineStartX: 50,
      rightLineEndX: 300,
      priceLabelText: '100.0',
      priceLabelX: 300,
      priceLabelWidth: 40,
      priceLabelTextX: 304,
      bracketConnector: null,
      segments: [],
      buttons: [],
    }) as unknown as NativeTradeLineGeometry;
  const renderData = (id: string, price = 100) =>
    ({
      id,
      price,
      lineStyle: 2,
      lineWidth: 1,
      lineColor: '#0af',
      bodyBackgroundColor: '#000',
      bodyTextColor: '#fff',
    }) as unknown as OrderLineRenderData;
  const build = (geometries: NativeTradeLineGeometry[], orderLines: OrderLineRenderData[], width = 7) =>
    buildNativeTradeLineScene({
      geometries,
      getOrderObjectId: (line) => line.id,
      getPositionObjectId: (line) => line.id,
      orderLines,
      positionLines: [],
      priceCharacterWidth: width,
      tradeLabelHeight: 18,
    });

  it('reuses a scene line while its geometry, line and measurements are unchanged', () => {
    const geometries = [geometry('a'), geometry('b')];
    const lines = [renderData('a'), renderData('b')];
    const first = build(geometries, lines);

    const again = build(geometries, lines);
    expect(again.lines[0]).toBe(first.lines[0]);
    expect(again.lines[1]).toBe(first.lines[1]);

    const moved = build(geometries, [renderData('a', 101), lines[1]!]);
    expect(moved.lines[0]).not.toBe(first.lines[0]);
    expect(moved.lines[0]!.price).toBe(101);
    expect(moved.lines[1]).toBe(first.lines[1]);

    const remeasured = build(geometries, lines, 8);
    expect(remeasured.lines[1]).not.toBe(first.lines[1]);
    expect(remeasured.lines[1]).toEqual({
      ...first.lines[1],
      priceTag: {
        ...first.lines[1]!.priceTag,
        liveWidth: expect.any(Number),
        liveX: expect.any(Number),
        liveTextX: expect.any(Number),
      },
    });
  });
});
