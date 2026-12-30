export interface LatestThrottle<Args extends unknown[]> {
  push(...args: Args): void;
  cancel(): void;
}

/**
 * Leading and trailing: the first call emits at once, and the last one of a burst still
 * lands, so a crosshair that stops mid-window reports where it stopped.
 */
export function createLatestThrottle<Args extends unknown[]>(
  emit: (...args: Args) => void,
  intervalMs: number,
  now: () => number = Date.now,
): LatestThrottle<Args> {
  let lastEmitAt = -Infinity;
  let pending: Args | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const flush = () => {
    timer = null;
    if (!pending) return;
    const args = pending;
    pending = null;
    lastEmitAt = now();
    emit(...args);
  };

  return {
    push(...args) {
      pending = args;
      const wait = intervalMs - (now() - lastEmitAt);
      if (wait <= 0) {
        if (timer) clearTimeout(timer);
        flush();
        return;
      }
      if (!timer) timer = setTimeout(flush, wait);
    },
    cancel() {
      if (timer) clearTimeout(timer);
      timer = null;
      pending = null;
    },
  };
}
