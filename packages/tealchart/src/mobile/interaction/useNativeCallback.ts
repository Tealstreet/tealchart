import { useLayoutEffect, useMemo, useRef } from 'react';

type NativeCallback = (...args: never[]) => void;

// Keep the native-owned bridge outside the hook scope that holds the chart callback.
function createNativeCallbackBridge<T extends NativeCallback>(callbackRef: { current: T | undefined }): T {
  return ((...args: Parameters<T>) => callbackRef.current?.(...args)) as T;
}

export function useNativeCallback<T extends NativeCallback>(callback: T): T {
  const callbackRef = useRef<T | undefined>(callback);
  callbackRef.current = callback;
  const bridge = useMemo(() => createNativeCallbackBridge(callbackRef), []);

  useLayoutEffect(() => {
    callbackRef.current = callback;
    return () => {
      callbackRef.current = undefined;
    };
  }, [callback]);

  return bridge;
}
