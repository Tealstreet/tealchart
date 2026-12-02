import { useLayoutEffect } from 'react';

/**
 * Whether any native chart overlay (a React Native `Modal`) is open. A host that draws its own
 * UI under the chart's overlays, such as in-app notifications, subscribes to learn when that UI
 * is hidden. Counted, so one overlay closing while another is open still reports open.
 */
type NativeOverlayPresenceListener = (open: boolean) => void;

const listeners = new Set<NativeOverlayPresenceListener>();
let openCount = 0;

function setOpenCount(next: number) {
  const wasOpen = openCount > 0;
  openCount = next;
  const isOpen = openCount > 0;
  if (wasOpen !== isOpen) listeners.forEach((listener) => listener(isOpen));
}

/** Calls `listener` on every change and once now if an overlay is already open; returns the unsubscribe. */
export function subscribeNativeOverlayPresence(listener: NativeOverlayPresenceListener): () => void {
  listeners.add(listener);
  if (openCount > 0) listener(true);
  return () => {
    listeners.delete(listener);
  };
}

export function isNativeOverlayOpen(): boolean {
  return openCount > 0;
}

/** Counts this overlay as open while `visible`, from its own commit, before anything paints under it. */
export function useNativeOverlayPresence(visible: boolean): void {
  useLayoutEffect(() => {
    if (!visible) return;
    setOpenCount(openCount + 1);
    return () => setOpenCount(openCount - 1);
  }, [visible]);
}
