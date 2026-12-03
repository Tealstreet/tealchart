import { useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';

export interface NativeLegendLiveSource<T> {
  read: (base: unknown) => T | undefined;
  subscribe: (listener: () => void) => () => void;
}

/** Retain the latest publication for value cells mounted after a tick (the Data Window). */
export function useNativeLegendLiveSource<T>(
  subscribe: ((listener: (value: T) => void) => () => void) | undefined,
  base?: unknown,
): NativeLegendLiveSource<T> {
  const committedBase = useRef(base);
  useLayoutEffect(() => {
    committedBase.current = base;
  }, [base]);
  // Retire values by their base, without resubscribing and replaying an old result
  // as though it belonged to the new committed plots.
  const source = useMemo(() => {
    let current: { base: unknown; value: T } | undefined;
    const listeners = new Set<() => void>();
    return {
      read: (readBase: unknown) => (current?.base === readBase ? current?.value : undefined),
      publish(value: T, publishedBase: unknown) {
        current = { base: publishedBase, value };
        listeners.forEach((listener) => listener());
      },
      subscribe(listener: () => void) {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    };
  }, [subscribe]);
  useLayoutEffect(() => {
    let active = true;
    const unsubscribe = subscribe?.((value) => {
      if (active) source.publish(value, committedBase.current);
    });
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [source, subscribe]);
  return source;
}

/** Publish React updates only when the selected text or color changes. */
export function useNativeLegendLiveValue<T, V>(
  source: NativeLegendLiveSource<T>,
  select: (value: T | undefined) => V,
  equal: (left: V, right: V) => boolean,
  base?: unknown,
): V {
  const getSnapshot = useMemo(() => {
    let snapshot = select(source.read(base));
    return () => {
      const next = select(source.read(base));
      if (!equal(snapshot, next)) snapshot = next;
      return snapshot;
    };
  }, [base, equal, select, source]);
  return useSyncExternalStore(source.subscribe, getSnapshot, getSnapshot);
}
