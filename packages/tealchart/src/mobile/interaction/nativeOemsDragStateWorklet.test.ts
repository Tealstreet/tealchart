import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { transformNativeWorklet } from '../../test/transformNativeWorklet';

// The Worklets plugin turns each worklet declaration into a constant whose closure is
// captured where it is declared, so a worklet that calls one declared below it captures
// undefined and throws on the UI thread (TEAL-211: a drifting hold crashed the app).
// Vitest skips the plugin, so this loads the module through it.
interface Worklet {
  (...args: unknown[]): unknown;
  __initData?: { code: string };
  __closure?: unknown[] | Record<string, unknown>;
}

const file = resolve(__dirname, 'nativeOemsDragState.ts');

function loadDragState(): Record<string, unknown> {
  const exports: Record<string, unknown> = {};
  const code = transformNativeWorklet(readFileSync(file, 'utf8'), file);
  new Function('require', 'exports', code)((name: string) => {
    // Only the bracket worklets reach it, and none runs here.
    if (name === '../../interaction/partialBrackets') {
      return { calculatePartialBracketScalePercent: () => 100, PARTIAL_BRACKET_MARKER_INTERVAL: 55 };
    }
    if (name === '../../interaction/bracketScale') return { isBracketScaleSelected: () => false };
    throw new Error(`Unexpected runtime dependency ${name}`);
  }, exports);
  return exports;
}

function onUI(worklet: Worklet): (...args: unknown[]) => unknown {
  const fn = new Function(`return (${worklet.__initData!.code})`)() as Worklet;
  const materialize = (item: unknown) =>
    typeof item === 'function' && (item as Worklet).__initData ? onUI(item as Worklet) : item;
  // Worklets 0.13 serializes closures as arrays; older plugins use named objects. Keep the shape.
  const source = worklet.__closure ?? [];
  const closure = Array.isArray(source)
    ? source.map(materialize)
    : Object.fromEntries(Object.entries(source).map(([key, item]) => [key, materialize(item)]));
  return (...args: unknown[]) => fn.apply({ __closure: closure }, args);
}

const shared = <T>(value: T) => ({ value });

describe('native OEMS drag state as serialized worklets', () => {
  it('captures every worklet it calls', () => {
    const module = loadDragState();
    // The snapshot hand-off predicates are plain functions that run on the JS thread.
    const worklets = Object.entries(module).filter(
      ([, value]) => typeof value === 'function' && (value as Worklet).__initData,
    );
    expect(worklets.map(([name]) => name)).toContain('retireNativeOrderDragTouch');
    for (const [name, worklet] of worklets) {
      for (const captured of Object.values((worklet as Worklet).__closure ?? {})) {
        expect(captured, name).toBeDefined();
      }
    }
  });

  it('retires an active drag on the UI thread', () => {
    const retire = onUI(loadDragState().retireNativeOrderDragTouch as Worklet);
    const state = {
      active: shared(true),
      activeObjectId: shared('order-1'),
      touchArmed: shared(true),
      touchObjectId: shared('order-1'),
    };
    retire(state);
    expect(state.active.value).toBe(false);
    expect(state.activeObjectId.value).toBe('');
    expect(state.touchArmed.value).toBe(false);
    expect(state.touchObjectId.value).toBe('');
  });
});
