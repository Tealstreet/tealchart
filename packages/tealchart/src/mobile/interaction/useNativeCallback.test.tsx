import React from 'react';

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useNativeCallback } from './useNativeCallback';

afterEach(cleanup);

describe('native callback lifetime', () => {
  it('forwards arguments to the active callback', () => {
    const callback = vi.fn();
    const { result } = renderHook(() => useNativeCallback(callback));
    act(() => result.current(4, 'price'));
    expect(callback).toHaveBeenCalledWith(4, 'price');
  });

  it('keeps bridge identity while using the latest callback', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { result, rerender } = renderHook(({ callback }) => useNativeCallback(callback), {
      initialProps: { callback: first },
    });
    const bridge = result.current;
    rerender({ callback: second });
    expect(result.current).toBe(bridge);
    act(() => bridge());
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledOnce();
  });

  it('ignores late native calls after unmount', () => {
    const callback = vi.fn();
    const { result, unmount } = renderHook(() => useNativeCallback(callback));
    const bridge = result.current;
    unmount();
    act(() => bridge());
    expect(callback).not.toHaveBeenCalled();
  });

  it('restores the callback after StrictMode effect replay', () => {
    const callback = vi.fn();
    const { result, unmount } = renderHook(() => useNativeCallback(callback), {
      wrapper: ({ children }) => <React.StrictMode>{children}</React.StrictMode>,
    });
    const bridge = result.current;
    act(() => bridge());
    expect(callback).toHaveBeenCalledOnce();
    unmount();
    act(() => bridge());
    expect(callback).toHaveBeenCalledOnce();
  });

  it('leaves twenty detached bridges unable to invoke former callbacks', () => {
    const callback = vi.fn();
    const bridges: Array<() => void> = [];
    for (let visit = 0; visit < 20; visit++) {
      const { result, unmount } = renderHook(() => useNativeCallback(callback));
      bridges.push(result.current);
      unmount();
    }
    act(() => bridges.forEach((bridge) => bridge()));
    expect(callback).not.toHaveBeenCalled();
  });
});
