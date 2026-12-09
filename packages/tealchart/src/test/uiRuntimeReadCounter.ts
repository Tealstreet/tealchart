import React from 'react';

/**
 * Counts the shared-value reads the JS thread makes. On device each one is a
 * synchronous `executeOnUIRuntimeSync`: the JS thread blocks until the UI runtime
 * is free and copies the value back (TEAL-447). Reads made inside a worklet body
 * (derived values, animated reactions) run on the UI runtime and are not counted.
 *
 * Use with `vi.mock('react-native-reanimated', ...)`, spreading `reanimatedHooks`.
 */
export interface UiRuntimeReadCounter {
  /** Synchronous UI-runtime reads since the last reset. */
  reads: number;
  /** Call sites of those reads, recorded only while `trace` is true. */
  sites: Map<string, number>;
  trace: boolean;
  reset(): void;
}

export const uiRuntimeReads: UiRuntimeReadCounter = {
  reads: 0,
  sites: new Map(),
  trace: false,
  reset() {
    this.reads = 0;
    this.sites.clear();
  },
};

let workletDepth = 0;

function inWorklet<T>(body: () => T): T {
  workletDepth += 1;
  try {
    return body();
  } finally {
    workletDepth -= 1;
  }
}

function countRead() {
  if (workletDepth > 0) return;
  uiRuntimeReads.reads += 1;
  if (!uiRuntimeReads.trace) return;
  const site =
    new Error().stack
      ?.split('\n')
      .slice(3)
      .find((line) => line.includes('/src/') && !line.includes('/src/test/'))
      ?.trim() ?? 'unknown';
  uiRuntimeReads.sites.set(site, (uiRuntimeReads.sites.get(site) ?? 0) + 1);
}

export function createCountedSharedValue<T>(initial: T): { value: T } {
  let current = initial;
  return {
    get value() {
      countRead();
      return current;
    },
    set value(next: T) {
      current = next;
    },
  };
}

/** Runs a worklet-bound callback (gesture handler, UI-thread mapper) without counting its reads. */
export function runAsWorklet<T>(body: () => T): T {
  return inWorklet(body);
}

export const reanimatedHooks = {
  useSharedValue: <T>(value: T) => React.useRef(createCountedSharedValue(value)).current,
  useDerivedValue: <T>(factory: () => T) => {
    const latest = React.useRef(factory);
    latest.current = factory;
    return React.useRef(
      Object.defineProperty({}, 'value', {
        enumerable: true,
        get: () => {
          countRead();
          return inWorklet(() => latest.current());
        },
      }),
    ).current as { readonly value: T };
  },
  useAnimatedReaction: <T>(prepare: () => T, react: (next: T, previous: T | null) => void) => {
    const value = inWorklet(prepare);
    React.useEffect(() => inWorklet(() => react(value, null)), [value]);
  },
  useAnimatedStyle: <T>(factory: () => T) => inWorklet(factory),
};
