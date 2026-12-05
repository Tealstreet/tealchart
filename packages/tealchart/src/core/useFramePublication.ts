import { useCallback, useLayoutEffect, useReducer, useRef } from 'react';

export type ScheduleFramePublication = (publish?: () => void) => void;

/** Publishes pending view snapshots together, then invalidates React once. */
export function useFramePublication(): ScheduleFramePublication {
  const [, forceUpdate] = useReducer((value: number) => value + 1, 0);
  const frame = useRef<number | null>(null);
  const active = useRef(true);
  const pending = useRef(new Set<() => void>());

  useLayoutEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
      pending.current.clear();
    };
  }, []);

  return useCallback((publish?: () => void) => {
    if (!active.current) return;
    if (publish) pending.current.add(publish);
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      const publications = [...pending.current];
      pending.current.clear();
      for (const publication of publications) publication();
      forceUpdate();
    });
  }, []);
}
