import { useLayoutEffect, useMemo, useSyncExternalStore } from 'react';

export interface NativeLegendLiveSource<T> {
  read: () => T | undefined;
  subscribe: (listener: () => void) => () => void;
}

/** Retain the latest publication for value cells mounted after a tick (the Data Window). */
export function useNativeLegendLiveSource<T>(
  subscribe: ((listener: (value: T) => void) => () => void) | undefined,
  base?: unknown,
): NativeLegendLiveSource<T> {
  const source = useMemo(() => {
    let current: T | undefined;
    const listeners = new Set<() => void>();
    return {
      read: () => current,
      publish(value: T) {
        current = value;
        listeners.forEach((listener) => listener());
      },
      subscribe(listener: () => void) {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    };
  }, [subscribe, base]);
  useLayoutEffect(() => {
    let active = true;
    const unsubscribe = subscribe?.((value) => {
      if (active) source.publish(value);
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
): V {
  const getSnapshot = useMemo(() => {
    let snapshot = select(source.read());
    return () => {
      const next = select(source.read());
      if (!equal(snapshot, next)) snapshot = next;
      return snapshot;
    };
  }, [equal, select, source]);
  return useSyncExternalStore(source.subscribe, getSnapshot, getSnapshot);
}
