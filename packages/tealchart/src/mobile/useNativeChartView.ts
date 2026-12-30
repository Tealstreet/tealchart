import type { SharedValue } from 'react-native-reanimated';
import type { TealchartApi } from '../TealchartApi';
import type { ChartView, ChartViewPublisher, ChartViewTarget } from '../viewport/chartView';
import type { ChartViewInsets } from '../viewport/viewFollower';
import type { NativeViewportRuntime } from './interaction/useNativeViewportRuntime';
import type { NativeChartFrame } from './render/nativeChartFrame';
import type { NativeViewportSharedValues } from './render/nativeSharedViewport';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';

import { useAnimatedReaction, useSharedValue } from 'react-native-reanimated';
import { runOnJS } from 'react-native-worklets';

import { createLatestThrottle } from '../utils/latestThrottle';
import { normalizeChartViewTarget } from '../viewport/chartView';
import { createChartViewInsets, NO_CHART_VIEW_INSETS } from '../viewport/viewFollower';
import { intervalToMs } from '../viewport/viewScale';
import { useNativeCallback } from './interaction/useNativeCallback';
import { getNativeSharedViewport } from './interaction/nativeViewportSync';

/** A drag is reported at most this often; its release always reports where it ended. */
const NATIVE_VIEW_EMIT_MS = 50;

export interface NativeChartViewInput {
  autoScaleEnabled: boolean;
  /** Counts the times the auto-scale setting itself was switched, which loading a layout does not do. */
  autoScaleSwitches: number;
  chartApi: TealchartApi;
  frame: NativeChartFrame | null;
  gestures: readonly SharedValue<boolean>[];
  interval: string;
  isTradeLineHeld: () => boolean;
  publisher: ChartViewPublisher;
  runtime: Pick<
    NativeViewportRuntime,
    'getNativeGlideView' | 'placeNativeView' | 'releaseNativeHeldPrice' | 'setNativeView'
  >;
  sharedViewport: NativeViewportSharedValues;
  sourceIdentity: string | undefined;
  symbol: string;
}

/** Candles run on under the price axis. Nothing covers the top of the native price pane. */
function getNativeViewInsets(frame: NativeChartFrame | null): ChartViewInsets {
  if (!frame || frame.contentWidth <= 0) return NO_CHART_VIEW_INSETS;
  return createChartViewInsets((frame.contentRight - frame.priceAxisLeft) / frame.contentWidth, 0);
}

/** The public view API (`TealchartApi.getView`, `setView`, `viewChanged`) on the native chart. */
export function useNativeChartView({
  autoScaleEnabled,
  autoScaleSwitches,
  chartApi,
  frame,
  gestures,
  interval,
  isTradeLineHeld,
  publisher,
  runtime,
  sharedViewport,
  sourceIdentity,
  symbol,
}: NativeChartViewInput): { cancelPendingMove: () => void } {
  const hasListeners = useSharedValue(false);
  /** Set right after a market change on the API, before the render that brings that market here. */
  const nextMarketViewRef = useRef<ChartViewTarget | null>(null);

  const throttle = useMemo(
    () => createLatestThrottle((view: ChartView) => publisher.publish(view, 'user'), NATIVE_VIEW_EMIT_MS),
    [publisher],
  );
  useEffect(() => () => throttle.cancel(), [throttle]);
  const pushMove = useNativeCallback((view: ChartView) => throttle.push(view));
  const cancelPendingMove = useCallback(() => throttle.cancel(), [throttle]);

  useAnimatedReaction(
    () => {
      if (!hasListeners.value) return null;
      for (let index = 0; index < gestures.length; index += 1) {
        if (gestures[index].value) return getNativeSharedViewport(sharedViewport);
      }
      return null;
    },
    (view) => {
      if (view) runOnJS(pushMove)(view);
    },
    [gestures, hasListeners, pushMove, sharedViewport],
  );

  const stateRef = useRef({ frame, interval, isTradeLineHeld, runtime, symbol });
  useLayoutEffect(() => {
    stateRef.current = { frame, interval, isTradeLineHeld, runtime, symbol };
  });

  const isRequestedMarket = useCallback(
    () => chartApi.symbol() === stateRef.current.symbol && chartApi.resolution() === stateRef.current.interval,
    [chartApi],
  );

  useLayoutEffect(() => {
    chartApi.setViewController({
      getView: () =>
        gestures.some((gesture) => gesture.value)
          ? getNativeSharedViewport(sharedViewport)
          : (stateRef.current.runtime.getNativeGlideView() ?? publisher.last),
      getInsets: () => getNativeViewInsets(stateRef.current.frame),
      isUserMoving: () => gestures.some((gesture) => gesture.value) || stateRef.current.isTradeLineHeld(),
      placeView: (target, settled) => {
        if (settled && stateRef.current.isTradeLineHeld()) return false;
        if (isRequestedMarket()) return stateRef.current.runtime.placeNativeView(target, settled);
        nextMarketViewRef.current = target;
        return true;
      },
      releasePrice: () => stateRef.current.runtime.releaseNativeHeldPrice(),
      onListenersChange: (active) => {
        hasListeners.value = active;
      },
      setView: (target) => {
        if (stateRef.current.isTradeLineHeld()) return false;
        if (isRequestedMarket()) {
          nextMarketViewRef.current = null;
          return stateRef.current.runtime.setNativeView(target);
        }
        const next = normalizeChartViewTarget(target, intervalToMs(chartApi.resolution()));
        if (!next) return false;
        nextMarketViewRef.current = next;
        return true;
      },
    });
    return () => chartApi.setViewController(undefined);
  }, [chartApi, gestures, hasListeners, isRequestedMarket, publisher, sharedViewport]);

  // After the viewport runtime's own market-change effect, which would otherwise replace it.
  useEffect(() => {
    const target = nextMarketViewRef.current;
    if (!target || !isRequestedMarket()) return;
    nextMarketViewRef.current = null;
    runtime.placeNativeView(target, true);
  }, [interval, isRequestedMarket, runtime, symbol]);

  // After the viewport runtime's own effect, which has taken the new setting in.
  const seenAutoScaleRef = useRef({ autoScaleEnabled, autoScaleSwitches });
  useEffect(() => {
    const seen = seenAutoScaleRef.current;
    seenAutoScaleRef.current = { autoScaleEnabled, autoScaleSwitches };
    if (seen.autoScaleSwitches !== autoScaleSwitches) chartApi.handleUserScaleChange();
    else if (seen.autoScaleEnabled === autoScaleEnabled) return;
    // Following goes on under a layout's setting, and hands the axis back to it when it ends.
    if (!chartApi.isFollowingView()) stateRef.current.runtime.releaseNativeHeldPrice();
  }, [autoScaleEnabled, autoScaleSwitches, chartApi]);

  // The first source the feed names is the one the chart opened on.
  const seenSourceRef = useRef(sourceIdentity);
  useEffect(() => {
    const previous = seenSourceRef.current;
    seenSourceRef.current = sourceIdentity;
    if (previous !== undefined && previous !== sourceIdentity) chartApi.handleMarketChange();
  }, [chartApi, sourceIdentity]);

  const insets = getNativeViewInsets(frame);
  useEffect(() => {
    chartApi.handleViewInsetsChange();
  }, [chartApi, insets.right, insets.top]);

  return { cancelPendingMove };
}
