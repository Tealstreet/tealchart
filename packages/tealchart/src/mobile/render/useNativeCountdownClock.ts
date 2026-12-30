import type { SharedValue } from 'react-native-reanimated';

import { useEffect, useRef, useState } from 'react';

import { useSharedValue } from 'react-native-reanimated';

import { readClockOffsetMs } from '../../utils/clockOffset';

const NATIVE_COUNTDOWN_TICK_MS = 1000;

export function getNativeCountdownNextTickDelay(nowMs: number, tickMs = NATIVE_COUNTDOWN_TICK_MS): number {
  if (!Number.isFinite(nowMs) || !Number.isFinite(tickMs) || tickMs <= 0) return NATIVE_COUNTDOWN_TICK_MS;
  const elapsed = nowMs % tickMs;
  return elapsed === 0 ? tickMs : tickMs - elapsed;
}

/**
 * The host's clock offset, asked for every second: it can be learnt after the first draw, and an
 * ordinary tick skips React. A change under a second is jitter and redraws nothing.
 */
export function useNativeClockOffset(read: (() => number) | undefined): number {
  const [offsetMs, setOffsetMs] = useState(() => readClockOffsetMs(read));
  const drawnMs = useRef(offsetMs);

  useEffect(() => {
    const refresh = () => {
      const next = readClockOffsetMs(read);
      if (Math.abs(next - drawnMs.current) < NATIVE_COUNTDOWN_TICK_MS) return;
      drawnMs.current = next;
      setOffsetMs(next);
    };
    refresh();
    if (!read) return undefined;
    const timer = setInterval(refresh, NATIVE_COUNTDOWN_TICK_MS);
    return () => clearInterval(timer);
  }, [read]);

  return offsetMs;
}

export function useNativeCountdownClock(enabled: boolean): SharedValue<number> {
  const nowMs = useSharedValue(Date.now());

  useEffect(() => {
    if (!enabled) return undefined;

    let cancelled = false;
    let timeout: ReturnType<typeof setTimeout> | null = null;

    const scheduleNextTick = () => {
      if (cancelled) return;
      const nextNowMs = Date.now();
      nowMs.value = nextNowMs;
      timeout = setTimeout(scheduleNextTick, getNativeCountdownNextTickDelay(nextNowMs));
    };

    scheduleNextTick();

    return () => {
      cancelled = true;
      if (timeout) clearTimeout(timeout);
    };
  }, [enabled, nowMs]);

  return nowMs;
}
