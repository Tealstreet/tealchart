// @vitest-environment jsdom

import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getNativeCountdownNextTickDelay, useNativeClockOffset } from './useNativeCountdownClock';

describe('native countdown clock', () => {
  it('aligns ticks to wall-clock second boundaries', () => {
    expect(getNativeCountdownNextTickDelay(1_000)).toBe(1_000);
    expect(getNativeCountdownNextTickDelay(1_001)).toBe(999);
    expect(getNativeCountdownNextTickDelay(1_999)).toBe(1);
  });

  it('falls back to one second for invalid inputs', () => {
    expect(getNativeCountdownNextTickDelay(Number.NaN)).toBe(1_000);
    expect(getNativeCountdownNextTickDelay(1_000, 0)).toBe(1_000);
  });
});

describe("the host's clock offset", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('follows an offset learnt after the first draw, with no new bar, and ignores jitter', () => {
    let offsetMs = 0;
    let renders = 0;
    const { result, unmount } = renderHook(() => {
      renders += 1;
      return useNativeClockOffset(readOffset);
    });
    function readOffset() {
      return offsetMs;
    }
    expect(result.current).toBe(0);

    offsetMs = 3_000_000;
    act(() => vi.advanceTimersByTime(1_000));
    expect(result.current).toBe(3_000_000);

    const settled = renders;
    offsetMs = 3_000_400;
    act(() => vi.advanceTimersByTime(5_000));
    expect(result.current).toBe(3_000_000);
    expect(renders).toBe(settled);

    offsetMs = Number.NaN;
    act(() => vi.advanceTimersByTime(1_000));
    expect(result.current).toBe(0);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('drops a small offset too once the host has none to give', () => {
    let offsetMs = 500;
    const read = () => offsetMs;
    const { result, rerender } = renderHook(({ reader }) => useNativeClockOffset(reader), {
      initialProps: { reader: read as (() => number) | undefined },
    });
    expect(result.current).toBe(500);
    offsetMs = Number.NaN;
    act(() => vi.advanceTimersByTime(1_000));
    expect(result.current).toBe(0);

    offsetMs = 500;
    act(() => vi.advanceTimersByTime(1_000));
    offsetMs = 2_000;
    act(() => vi.advanceTimersByTime(1_000));
    expect(result.current).toBe(2_000);
    rerender({ reader: undefined });
    expect(result.current).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('asks nothing and keeps no timer where the host gives no clock', () => {
    const { result } = renderHook(() => useNativeClockOffset(undefined));
    expect(result.current).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});
