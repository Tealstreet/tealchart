import type { SharedValue } from 'react-native-reanimated';
import type { NativeBracketDragSharedValues, NativeOrderDragSharedValues } from '../interaction/nativeOemsDragState';
import type { NativeTradeLabelLayout } from '../interaction/nativeTradeLineHitTest';
import type { NativeRenderablePriceLine } from '../utils/nativeBracketPriceLines';
import type { NativeResolvedPriceAxisTag } from '../utils/priceAxisTagLayout';
import type { NativeBracketScaleView } from './NativeBracketScaleLayer';
import type { NativeChartFrame } from './nativeChartFrame';
import type { NativeLiveLastTradeSharedValue } from './nativeLiveTail';
import type { NativeChartProjection } from './nativeProjection';
import type { NativeViewportSharedValues } from './nativeSharedViewport';
import type { NativeTradeLineFonts, NativeTradeLinePaintConfig } from './nativeTradeLinePainter';
import type { NativeTradeLineScene } from './nativeTradeLineScene';

import { memo, useMemo } from 'react';

import { Skia } from '@shopify/react-native-skia';
import { runOnJS, useAnimatedReaction, useSharedValue } from 'react-native-reanimated';

import { NATIVE_PRICE_AXIS_TAG_SIZING } from '../../utils/priceAxisTagSizing';
import { useNativeCallback } from '../interaction/useNativeCallback';
import { getNativePriceAxisSingleLineTextBaselineOffset } from '../utils/priceAxisTagLayout';
import { NATIVE_TRADE_LINE_PRICE_LABEL_PADDING_X } from '../utils/tradeLineLayout';
import { AnimatedBracketDragPreview } from './NativeBracketDragPreviewLayer';
import { NativeBracketScaleLayer } from './NativeBracketScaleLayer';
import { formatNativeTradeLinePriceWorklet } from './nativePriceFormat';
import { AnimatedPriceLine } from './NativePriceLineLayer';
import { measureNativeSkiaAxisCharacterWidth } from './nativeSkiaText';
import { NativeTradeLinesPicture } from './NativeTradeLineLayer';
import { findNativeTradeLineDragTarget } from './nativeTradeLinePainter';

let nextHeldTradeLinesPictureKey = 0;

export function NativeChartTradeLinesLayerImpl({
  axisFont,
  bracketDragState,
  bracketScale,
  extraPriceLines,
  frame,
  heldTradeLineScene,
  liveLastTrade,
  onDragPriceLabelWidth,
  orderDragState,
  pricePrecision,
  nowMs,
  resolvedPriceAxisTags,
  sharedViewport,
  smallFont,
  staticProjection,
  staticTradeLabelLayout,
  textFont,
  tradeAxisFont,
  tradeAxisTagHeight,
  tradeLabelHeight,
  tradeLineScene,
}: {
  axisFont: ReturnType<typeof Skia.Font>;
  bracketDragState: NativeBracketDragSharedValues;
  bracketScale?: NativeBracketScaleView | null;
  extraPriceLines: readonly NativeRenderablePriceLine[];
  frame: NativeChartFrame;
  /** The scene as a plain value while a data load holds the canvas; null when live. */
  heldTradeLineScene?: NativeTradeLineScene | null;
  liveLastTrade?: NativeLiveLastTradeSharedValue;
  onDragPriceLabelWidth?: (objectId: string, width: number) => void;
  orderDragState: NativeOrderDragSharedValues;
  pricePrecision: number;
  nowMs: SharedValue<number>;
  resolvedPriceAxisTags: SharedValue<NativeResolvedPriceAxisTag[]>;
  sharedViewport: NativeViewportSharedValues;
  smallFont: ReturnType<typeof Skia.Font>;
  staticProjection?: NativeChartProjection | null;
  staticTradeLabelLayout?: NativeTradeLabelLayout | null;
  textFont: ReturnType<typeof Skia.Font>;
  tradeAxisFont?: ReturnType<typeof Skia.Font>;
  tradeAxisTagHeight?: number;
  tradeLabelHeight: number;
  /** Order and position lines. A line change writes this and renders nothing here (TEAL-279). */
  tradeLineScene: SharedValue<NativeTradeLineScene>;
}) {
  const resolvedTradeAxisFont = tradeAxisFont ?? axisFont;
  const resolvedTradeAxisTagHeight = tradeAxisTagHeight ?? NATIVE_PRICE_AXIS_TAG_SIZING.trade.height;
  const priceCharacterWidth = measureNativeSkiaAxisCharacterWidth(resolvedTradeAxisFont);
  const config = useMemo<NativeTradeLinePaintConfig>(
    () => ({
      frame,
      pricePrecision,
      priceCharacterWidth,
      tradeAxisTagHeight: resolvedTradeAxisTagHeight,
      tradeAxisTagTextBaselineOffset: getNativePriceAxisSingleLineTextBaselineOffset(resolvedTradeAxisTagHeight),
      tradeLabelHeight,
    }),
    [frame, priceCharacterWidth, pricePrecision, resolvedTradeAxisTagHeight, tradeLabelHeight],
  );
  const fonts = useMemo<NativeTradeLineFonts>(
    () => ({ axisFont: resolvedTradeAxisFont, smallFont, textFont }),
    [resolvedTradeAxisFont, smallFont, textFont],
  );
  // The dragged tag grows to the widest price the drag has reached and stays there,
  // and reports that width once, on release, so it outlives the drag in the cache
  // the committed layout measures through.
  const draggedMaxWidth = useSharedValue(0);
  const reportDragPriceLabelWidth = useNativeCallback((objectId: string, width: number) =>
    onDragPriceLabelWidth?.(objectId, width),
  );
  useAnimatedReaction(
    () => {
      const dragged = findNativeTradeLineDragTarget(tradeLineScene.value, orderDragState.activeObjectId.value);
      if (!dragged) return null;
      const text = formatNativeTradeLinePriceWorklet(orderDragState.activePrice.value, pricePrecision);
      return {
        objectId: dragged.objectId,
        width: Math.ceil(text.length * priceCharacterWidth) + NATIVE_TRADE_LINE_PRICE_LABEL_PADDING_X * 2,
      };
    },
    (current, previous) => {
      if (previous && previous.objectId !== current?.objectId) {
        if (draggedMaxWidth.value > 0) {
          runOnJS(reportDragPriceLabelWidth)(previous.objectId, draggedMaxWidth.value);
        }
        draggedMaxWidth.value = 0;
      }
      if (current && current.width > draggedMaxWidth.value) draggedMaxWidth.value = current.width;
    },
  );
  // Every held layout or scene is a plain value on the commit channel, so each one
  // re-mounts the picture: its first picture is then computed in the render that brings it.
  const held = useMemo(
    () =>
      staticTradeLabelLayout && heldTradeLineScene
        ? { layout: staticTradeLabelLayout, scene: heldTradeLineScene }
        : null,
    [heldTradeLineScene, staticTradeLabelLayout],
  );
  const pictureKey = useMemo(() => {
    if (!held) return 'live';
    nextHeldTradeLinesPictureKey += 1;
    return `held-${nextHeldTradeLinesPictureKey}`;
  }, [held]);

  return (
    <>
      {extraPriceLines.map((line) => (
        <AnimatedPriceLine
          key={line.id}
          axisFont={axisFont}
          bracketDragState={bracketDragState}
          frame={frame}
          line={line}
          liveLastTrade={line.nativeLive ? liveLastTrade : undefined}
          pricePrecision={pricePrecision}
          nowMs={nowMs}
          resolvedPriceAxisTags={resolvedPriceAxisTags}
          sharedViewport={sharedViewport}
          staticProjection={staticProjection}
          staticAxisTags={staticTradeLabelLayout?.axisTags}
        />
      ))}

      <NativeTradeLinesPicture
        key={pictureKey}
        config={config}
        draggedMaxWidth={draggedMaxWidth}
        fonts={fonts}
        held={held}
        orderDragState={orderDragState}
        resolvedPriceAxisTags={resolvedPriceAxisTags}
        scene={tradeLineScene}
        sharedViewport={sharedViewport}
      />

      <AnimatedBracketDragPreview
        axisFont={axisFont}
        dragState={bracketDragState}
        frame={frame}
        pricePrecision={pricePrecision}
        resolvedPriceAxisTags={resolvedPriceAxisTags}
        sharedViewport={sharedViewport}
      />

      {bracketScale ? (
        <NativeBracketScaleLayer
          axisFont={axisFont}
          frame={frame}
          pricePrecision={pricePrecision}
          sharedViewport={sharedViewport}
          view={bracketScale}
        />
      ) : null}
    </>
  );
}

// Memoised: the chart owner re-renders on every unrelated UI state change, and
// reconciling this subtree each time was the cost behind the laggy transitions.
export const NativeChartTradeLinesLayer = memo(NativeChartTradeLinesLayerImpl);
NativeChartTradeLinesLayer.displayName = 'NativeChartTradeLinesLayer';
