import type { SharedValue } from 'react-native-reanimated';
import type { TealchartApi } from '../TealchartApi';
import type { ChartView, ChartViewPublisher, ChartViewTarget } from '../viewport/chartView';
import type { NativeViewportSharedValues } from './render/nativeSharedViewport';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';

import { useAnimatedReaction, useSharedValue } from 'react-native-reanimated';
import { runOnJS } from 'react-native-worklets';

import { createLatestThrottle } from '../utils/latestThrottle';
import { normalizeChartViewTarget } from '../viewport/chartView';
import { intervalToMs } from '../viewport/viewScale';
import { useNativeCallback } from './interaction/useNativeCallback';
import { getNativeSharedViewport } from './interaction/nativeViewportSync';

/** A drag is reported at most this often; its release always reports where it ended. */
const NATIVE_VIEW_EMIT_MS = 50;

export interface NativeChartViewInput {
  chartApi: TealchartApi;
  gestures: readonly SharedValue<boolean>[];
  interval: string;
  isTradeLineHeld: () => boolean;
  publisher: ChartViewPublisher;
  setNativeView: (target: ChartViewTarget) => boolean;
  sharedViewport: NativeViewportSharedValues;
  symbol: string;
}

/** The public view API (`TealchartApi.getView`, `setView`, `viewChanged`) on the native chart. */
export function useNativeChartView({
  chartApi,
  gestures,
  interval,
  isTradeLineHeld,
  publisher,
  setNativeView,
  sharedViewport,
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

  const stateRef = useRef({ interval, isTradeLineHeld, setNativeView, symbol });
  useLayoutEffect(() => {
    stateRef.current = { interval, isTradeLineHeld, setNativeView, symbol };
  });

  const isRequestedMarket = useCallback(
    () => chartApi.symbol() === stateRef.current.symbol && chartApi.resolution() === stateRef.current.interval,
    [chartApi],
  );

  useLayoutEffect(() => {
    chartApi.setViewController({
      getView: () =>
        gestures.some((gesture) => gesture.value) ? getNativeSharedViewport(sharedViewport) : publisher.last,
      onListenersChange: (active) => {
        hasListeners.value = active;
      },
      setView: (target) => {
        if (stateRef.current.isTradeLineHeld()) return false;
        if (isRequestedMarket()) {
          nextMarketViewRef.current = null;
          return stateRef.current.setNativeView(target);
        }
        if (!normalizeChartViewTarget(target, intervalToMs(chartApi.resolution()))) return false;
        nextMarketViewRef.current = target;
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
    setNativeView(target);
  }, [interval, isRequestedMarket, setNativeView, symbol]);

  return { cancelPendingMove };
}
