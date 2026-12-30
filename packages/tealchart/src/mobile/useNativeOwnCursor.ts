import type { TealchartApi } from '../TealchartApi';
import type { NativeCrosshairSharedValues } from './interaction/nativeCrosshair';
import type { NativeChartFrame } from './render/nativeChartFrame';
import type { NativeViewportSharedValues } from './render/nativeSharedViewport';

import { useEffect } from 'react';

import { useAnimatedReaction, useSharedValue } from 'react-native-reanimated';
import { runOnJS } from 'react-native-worklets';

import {
  isNativeCrosshairOverMainPane,
  nativeCrosshairXToTime,
  nativeCrosshairYToPrice,
} from './interaction/nativeCrosshairContextMenu';
import { useNativeCallback } from './interaction/useNativeCallback';

/** A finger has no hover, so on native the own cursor is the crosshair while it shows over the price pane. */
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
}): void {
  const wanted = useSharedValue(false);
  useEffect(
    () =>
      chartApi.onOwnCursorWanted((active) => {
        wanted.value = active;
      }),
    [chartApi, wanted],
  );
  const report = useNativeCallback((place: { time: number; price: number } | null) => chartApi.reportOwnCursor(place));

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
}
