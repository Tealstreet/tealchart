import type { TealchartApi } from '../TealchartApi';
import type { NativeCrosshairSharedValues } from './interaction/nativeCrosshair';
import type { NativeChartFrame } from './render/nativeChartFrame';
import type { NativeViewportSharedValues } from './render/nativeSharedViewport';

import { useCallback, useEffect, useRef } from 'react';

import { useAnimatedReaction, useSharedValue } from 'react-native-reanimated';
import { runOnJS } from 'react-native-worklets';

import {
  isNativeCrosshairOverMainPane,
  nativeCrosshairXToTime,
  nativeCrosshairYToPrice,
} from './interaction/nativeCrosshairContextMenu';
import { useNativeCallback } from './interaction/useNativeCallback';

/**
 * A finger has no hover, so on native the own cursor is the crosshair while it shows over the price pane, or a finger
 * that draws: the returned function takes its place. A lifted finger leaves the cursor at its last place.
 */
export function useNativeOwnCursor({
  chartApi,
  crosshair,
  frame,
  sharedViewport,
}: {
  chartApi: TealchartApi;
  crosshair: NativeCrosshairSharedValues;
  frame: NativeChartFrame | null;
  sharedViewport: NativeViewportSharedValues;
}): (x: number, y: number) => void {
  const wanted = useSharedValue(false);
  useEffect(
    () =>
      chartApi.onOwnCursorWanted((active) => {
        wanted.value = active;
      }),
    [chartApi, wanted],
  );
  const isCrosshairRef = useRef(false);
  const report = useNativeCallback((place: { time: number; price: number } | null) => {
    // A hidden crosshair says nothing about a place that came from a finger.
    if (!place && !isCrosshairRef.current) return;
    isCrosshairRef.current = place !== null;
    chartApi.reportOwnCursor(place);
  });

  useAnimatedReaction(
    () => {
      if (!wanted.value) return undefined;
      if (!frame || !crosshair.visible.value || !isNativeCrosshairOverMainPane(frame, crosshair.y.value)) return null;
      return {
        time: nativeCrosshairXToTime(crosshair.x.value, sharedViewport, frame),
        price: nativeCrosshairYToPrice(crosshair.y.value, sharedViewport, frame),
      };
    },
    // No comparing with the previous place: a rebuilt reaction has none, and the reporter drops repeats.
    (place) => {
      if (place !== undefined) runOnJS(report)(place);
    },
    [crosshair, frame, report, sharedViewport, wanted],
  );

  return useCallback(
    (x, y) => {
      if (!frame || !chartApi.isOwnCursorWanted()) return;
      isCrosshairRef.current = false;
      const isOnPricePane = x >= frame.contentLeft && x < frame.priceAxisLeft && isNativeCrosshairOverMainPane(frame, y);
      chartApi.reportOwnCursor(
        isOnPricePane
          ? { time: nativeCrosshairXToTime(x, sharedViewport, frame), price: nativeCrosshairYToPrice(y, sharedViewport, frame) }
          : null,
      );
    },
    [chartApi, frame, sharedViewport],
  );
}
