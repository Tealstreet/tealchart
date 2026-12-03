import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { transformNativeWorklet } from '../test/transformNativeWorklet';

// The native trade-label stack and leaders run these on the UI thread (TEAL-272). Vitest skips
// the Worklets plugin, so this loads the module through it and runs the serialized bodies.
interface Worklet {
  (...args: unknown[]): unknown;
  __initData?: { code: string };
  __closure?: unknown[] | Record<string, unknown>;
}

const file = resolve(__dirname, 'labelAttachment.ts');

function loadLabelAttachment(): Record<string, unknown> {
  const exports: Record<string, unknown> = {};
  const code = transformNativeWorklet(readFileSync(file, 'utf8'), file);
  new Function('require', 'exports', code)((name: string) => {
    throw new Error(`Unexpected runtime dependency ${name}`);
  }, exports);
  return exports;
}

function onUI(worklet: Worklet): (...args: unknown[]) => unknown {
  const fn = new Function(`return (${worklet.__initData!.code})`)() as Worklet;
  const materialize = (item: unknown) =>
    typeof item === 'function' && (item as Worklet).__initData ? onUI(item as Worklet) : item;
  const source = worklet.__closure ?? [];
  const closure = Array.isArray(source)
    ? source.map(materialize)
    : Object.fromEntries(Object.entries(source).map(([key, item]) => [key, materialize(item)]));
  return (...args: unknown[]) => fn.apply({ __closure: closure }, args);
}

describe('label attachment as serialized worklets', () => {
  it('groups labels that share an x on the UI thread', () => {
    const groupOf = onUI(loadLabelAttachment().groupLabelsByXOverlap as Worklet);
    // Group ids are root indices; only which labels share one matters.
    const group = (ranges: { left: number; right: number }[]) => {
      const ids = groupOf(ranges) as number[];
      return ids.map((id) => ids.indexOf(id));
    };
    expect(
      group([
        { left: 0, right: 10 },
        { left: 50, right: 60 },
        { left: 8, right: 20 },
        { left: 18, right: 30 },
        { left: -Infinity, right: Infinity },
      ]),
    ).toEqual([0, 0, 0, 0, 0]);
    expect(
      group([
        { left: 0, right: 10 },
        { left: 50, right: 60 },
        { left: 8, right: 20 },
      ]),
    ).toEqual([0, 1, 0]);
  });

  it('places a leader from its captured constants on the UI thread', () => {
    const module = loadLabelAttachment();
    const leader = onUI(module.resolveLabelLeader as Worklet);
    expect(leader(100, 100.5, 10, 20)).toBeNull();
    expect(leader(100, 120, 10, 20)).toEqual({ x: 10, lineY: 100, labelY: 120, labelX: 20 });
    const anchor = onUI(module.resolveTradeLabelLeaderAnchor as Worklet);
    expect(
      anchor({
        labelLeft: 80,
        labelRight: 200,
        leftLineStart: 62,
        leftLineEnd: 78,
        rightLineStart: 202,
        rightLineEnd: 300,
      }),
    ).toEqual({ x: 72, labelX: 80 });
    expect(
      anchor({
        labelLeft: 62,
        labelRight: 200,
        leftLineStart: 62,
        leftLineEnd: 62,
        rightLineStart: 202,
        rightLineEnd: 300,
      }),
    ).toEqual({ x: 208, labelX: 200 });
  });
});
