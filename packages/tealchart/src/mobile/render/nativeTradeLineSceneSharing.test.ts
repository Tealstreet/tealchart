import type { NativeTradeLineScene, NativeTradeLineSceneLine } from './nativeTradeLineScene';

import { describe, expect, it } from 'vitest';

import { shareEqualStructure, shareNativeTradeLineScene } from './nativeTradeLineScene';

const corners = { topLeft: true, topRight: false, bottomLeft: true, bottomRight: false };

function line(tagId: string, text: string): NativeTradeLineSceneLine {
  return {
    objectType: 'order',
    objectId: tagId,
    tagId,
    price: 100,
    opacity: 1,
    lineColor: '#0af',
    lineStrokeWidth: 1,
    dash: [4, 2],
    leftLineStartX: 0,
    leftLineEndX: 10,
    rightLineStartX: 50,
    rightLineEndX: 300,
    priceLabelText: '100.00',
    priceLabelX: 300,
    priceLabelWidth: 40,
    priceLabelTextX: 304,
    liveTagX: 300,
    liveTagWidth: 40,
    liveTagTextX: 304,
    tagBackgroundColor: '#000',
    tagBorderColor: '#0af',
    tagTextColor: '#fff',
    connector: null,
    segments: [
      { x: 10, width: 30, textX: 12, displayText: 'LMT', backgroundColor: '#000', borderColor: '#0af', textColor: '#fff', accentColor: null, corners },
      { x: 40, width: 40, textX: 42, displayText: text, backgroundColor: '#000', borderColor: '#0af', textColor: '#fff', accentColor: null, corners },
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
    expect(after.segments[1]!.displayText).toBe('+2.50');
    expect(after.segments[0]).toBe(before.segments[0]);
    expect(after.buttons).toBe(before.buttons);
    expect(after.dash).toBe(before.dash);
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
  });
});
