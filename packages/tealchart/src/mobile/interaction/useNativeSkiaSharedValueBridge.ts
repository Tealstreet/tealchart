import type { DerivedValue, SharedValue } from 'react-native-reanimated';
import type { NativeBracketDragInteractionState, NativeOrderDragInteractionState } from './nativeOemsDragState';
import type { NativeChartFrame } from '../render/nativeChartFrame';
import type { NativeLiveLastTradeSharedValue } from '../render/nativeLiveTail';
import type { NativeChartProjection } from '../render/nativeProjection';
import type { NativeViewportSharedValues } from '../render/nativeSharedViewport';
import type { NativeResolvedPriceAxisTag } from '../utils/priceAxisTagLayout';
import type { NativePriceAxisTagSource } from '../utils/priceAxisTagSources';
import type {
  NativeOrderDragZone,
  NativeTradeLineActionZone,
  NativeTradeLineGeometry,
  NativeTradeLineRow,
} from '../utils/tradeLineLayout';
import type { NativeTradeLabelLayout } from './nativeTradeLineHitTest';

import { useLayoutEffect, useMemo } from 'react';
import { useDerivedValue, useSharedValue } from 'react-native-reanimated';

import {
  clearNativeBracketDragState,
  clearNativeOrderDragState,
} from './nativeOemsDragState';
import {
  syncNativePriceAxisTagSources,
  syncNativeTradeLineInteractionGeometry,
} from './nativeInteractionSharedValues';
import {
  EMPTY_NATIVE_TRADE_LABEL_LAYOUT,
  getNativeTradeLinePriceScale,
  resolveNativePriceAxisTagCenters,
  resolveNativeTradeLabelLayout,
} from './nativeTradeLineHitTest';

export interface NativeSkiaSharedValueBridgeInput {
  bracketDragState: NativeBracketDragInteractionState;
  frame: NativeChartFrame | null;
  hasDataViewport: boolean;
  liveLastTrade?: NativeLiveLastTradeSharedValue;
  orderDragState: NativeOrderDragInteractionState;
  orderDragZones: SharedValue<NativeOrderDragZone[]>;
  priceAxisTagHeight: number;
  priceAxisTagSources: NativePriceAxisTagSource[];
  sharedPriceAxisTagSources: SharedValue<NativePriceAxisTagSource[]>;
  sharedViewport: NativeViewportSharedValues;
  /** The projection a data load holds the canvas on, or null while it draws from the shared viewport. */
  staticProjection: NativeChartProjection | null;
  syncNativeOemsDragStateForSnapshot: () => void;
  tradeLabelHeight: number;
  tradeLineActionZones: SharedValue<NativeTradeLineActionZone[]>;
  tradeLineGeometries: readonly NativeTradeLineGeometry[];
  tradeLineRows: SharedValue<NativeTradeLineRow[]>;
}

export interface NativeSkiaSharedValueBridge {
  resolvedPriceAxisTags: DerivedValue<NativeResolvedPriceAxisTag[]>;
  /** Trade labels de-overlapped among themselves, on the scale being drawn; every label hit test reads this. */
  tradeLabelLayout: DerivedValue<NativeTradeLabelLayout>;
  /** The same layout as a plain value while a static projection holds, for the static draw branch. */
  staticTradeLabelLayout: NativeTradeLabelLayout | null;
  /** The layout revision the canvas draws, written in a layout effect; see isNativeTradeLabelLayoutSettling. */
  drawnTradeLabelLayoutRevision: SharedValue<number>;
}

let nextNativeTradeLabelLayoutRevision = 0;

export function useNativeSkiaSharedValueBridge({
  bracketDragState,
  frame,
  hasDataViewport,
  liveLastTrade,
  orderDragState,
  orderDragZones,
  priceAxisTagHeight,
  priceAxisTagSources,
  sharedPriceAxisTagSources,
  sharedViewport,
  staticProjection,
  syncNativeOemsDragStateForSnapshot,
  tradeLabelHeight,
  tradeLineActionZones,
  tradeLineGeometries,
  tradeLineRows,
}: NativeSkiaSharedValueBridgeInput): NativeSkiaSharedValueBridge {
  const resolvedPriceAxisTags = useDerivedValue(() =>
    hasDataViewport && frame
      ? resolveNativePriceAxisTagCenters({
          priceAxisTagSources: sharedPriceAxisTagSources.value,
          sharedViewport,
          frame,
          orderDragState,
          bracketDragState,
          liveLastTrade: liveLastTrade?.value,
          priceAxisTagHeight,
        })
      : [],
  );
  // The static draw branch is all plain values, so a held layout is resolved here
  // on JS and handed to the hit tests unchanged: both read the same values.
  const staticTradeLabelLayout = useMemo(
    () =>
      staticProjection && frame
        ? resolveNativeTradeLabelLayout({
            priceAxisTagSources,
            sharedViewport,
            staticPriceScale: getNativeTradeLinePriceScale(staticProjection),
            frame,
            tradeLabelHeight,
          })
        : null,
    [frame, priceAxisTagSources, sharedViewport, staticProjection, tradeLabelHeight],
  );
  // A new revision each time the canvas switches layout: held to live, live to held,
  // or one held layout to the next. Live frames between switches share one.
  const layoutRevision = useMemo(() => {
    nextNativeTradeLabelLayoutRevision += 1;
    return nextNativeTradeLabelLayoutRevision;
  }, [staticTradeLabelLayout]);
  const drawnTradeLabelLayoutRevision = useSharedValue(layoutRevision);
  useLayoutEffect(() => {
    drawnTradeLabelLayoutRevision.value = layoutRevision;
  }, [drawnTradeLabelLayoutRevision, layoutRevision]);
  const tradeLabelLayout = useDerivedValue((): NativeTradeLabelLayout => {
    if (staticTradeLabelLayout) return { ...staticTradeLabelLayout, revision: layoutRevision };
    const live =
      hasDataViewport && frame
        ? resolveNativeTradeLabelLayout({
            priceAxisTagSources: sharedPriceAxisTagSources.value,
            sharedViewport,
            staticPriceScale: null,
            frame,
            orderDragState,
            tradeLabelHeight,
          })
        : EMPTY_NATIVE_TRADE_LABEL_LAYOUT;
    return { ...live, revision: layoutRevision };
  });

  useLayoutEffect(() => {
    if (!hasDataViewport) {
      syncNativeTradeLineInteractionGeometry({
        orderDragZones,
        actionZones: tradeLineActionZones,
        rows: tradeLineRows,
        geometries: [],
      });
      syncNativePriceAxisTagSources({ target: sharedPriceAxisTagSources, sources: [] });
      clearNativeOrderDragState(orderDragState);
      clearNativeBracketDragState(bracketDragState);
      return;
    }
    syncNativeTradeLineInteractionGeometry({
      orderDragZones,
      actionZones: tradeLineActionZones,
      rows: tradeLineRows,
      geometries: tradeLineGeometries,
    });
    syncNativeOemsDragStateForSnapshot();
  }, [
    hasDataViewport,
    bracketDragState,
    orderDragState,
    orderDragZones,
    sharedPriceAxisTagSources,
    syncNativeOemsDragStateForSnapshot,
    tradeLineActionZones,
    tradeLineGeometries,
    tradeLineRows,
  ]);

  useLayoutEffect(() => {
    if (!hasDataViewport) return;
    syncNativePriceAxisTagSources({ target: sharedPriceAxisTagSources, sources: priceAxisTagSources });
  }, [hasDataViewport, priceAxisTagSources, sharedPriceAxisTagSources]);

  return { resolvedPriceAxisTags, tradeLabelLayout, staticTradeLabelLayout, drawnTradeLabelLayoutRevision };
}
