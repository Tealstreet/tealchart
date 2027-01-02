import type { DrawingOutput, PlotOutput } from '@tealstreet/tealscript';
import type { MutableRefObject, ReactNode, RefObject } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';
import type { UserDrawingAnchor, UserDrawingRenderEntry } from '../../drawings';
import type { BarSlotGrid } from '../../interaction/crosshairSnap';
import type { Bar, RenderOptions } from '../../types';
import type { NativeCrosshairSharedValues } from '../interaction/nativeCrosshair';
import type { NativeBracketDragSharedValues, NativeOrderDragSharedValues } from '../interaction/nativeOemsDragState';
import type { NativeTradeLabelLayout } from '../interaction/nativeTradeLineHitTest';
import type { NativeRenderablePriceLine } from '../utils/nativeBracketPriceLines';
import type { NativeResolvedPriceAxisTag } from '../utils/priceAxisTagLayout';
import type { NativeBracketScaleView } from './NativeBracketScaleLayer';
import type { NativeChartFrame } from './nativeChartFrame';
import type {
  NativeIndicatorOutputLiveLabelRegistration,
  NativeIndicatorOutputLiveLabelsSharedValue,
} from './NativeIndicatorOutputAxisLabelLayer';
import type { NativeIndicatorPaneInfo } from './NativeIndicatorPlotLayer';
import type { NativeIndicatorTailSharedValue } from './nativeIndicatorTail';
import type { NativeLiveLastTradeSharedValue, NativeLiveTailSharedValue } from './nativeLiveTail';
import type { NativePaneRange, NativePaneRangeOverrides } from './nativePaneRangeOverride';
import type { NativePrimitiveClip } from './nativePrimitiveClip';
import type { NativeChartProjection } from './nativeProjection';
import type { NativeViewportSharedValues } from './nativeSharedViewport';
import type { NativeTradeLineScene } from './nativeTradeLineScene';
import type { NativeVisibleBar } from './nativeVisibleBars';

import { memo } from 'react';

import { Canvas, Group, Skia } from '@shopify/react-native-skia';

import { isSubMinuteIntervalMs, usesUtcDates } from '../../utils/intervalMs';
import { NATIVE_PRICE_AXIS_TAG_SIZING } from '../../utils/priceAxisTagSizing';
import { createNativeRaisedSeriesClip } from './nativePrimitiveClip';
import { NativeCandleVolumeLayer } from './NativeCandleVolumeLayer';
import { NativeChartChromeLayer } from './NativeChartChromeLayer';
import { NativeChartPrimitiveLayer } from './NativeChartPrimitiveLayer';
import { NativeChartTradeLinesLayer } from './NativeChartTradeLinesLayer';
import { NativeCrosshairLayer } from './NativeCrosshairLayer';
import { NativeIndicatorOutputAxisLabelLayer } from './NativeIndicatorOutputAxisLabelLayer';
import { NativeIndicatorPaneAxisLayer } from './NativeIndicatorPaneAxisLayer';
import { NativeIndicatorPlotLayer } from './NativeIndicatorPlotLayer';
import { NativeTealScriptDrawingLayer } from './NativeTealScriptDrawingLayer';
import { NativeUserDrawingLayer } from './NativeUserDrawingLayer';

export interface NativeChartCanvasLayersProps {
  axisFont: ReturnType<typeof Skia.Font>;
  backgroundColor: string;
  bars: readonly Bar[];
  bracketDragState: NativeBracketDragSharedValues;
  bracketScale?: NativeBracketScaleView | null;
  crosshair: NativeCrosshairSharedValues;
  extraPriceLines: readonly NativeRenderablePriceLine[];
  frame: NativeChartFrame;
  gridColor: string;
  hasDataViewport: boolean;
  hasContextMenu: boolean;
  /** The trade-line scene as a plain value while a data load holds the canvas; null when live. */
  heldTradeLineScene?: NativeTradeLineScene | null;
  barSlotGrid: BarSlotGrid;
  indicatorPaneInfo: Readonly<Record<string, NativeIndicatorPaneInfo>>;
  indicatorPlots: readonly PlotOutput[];
  indicatorDrawings?: readonly DrawingOutput[];
  paneRangeOverrides?: SharedValue<NativePaneRangeOverrides>;
  indicatorTotalBarCount: number;
  liveIndicatorTail?: NativeIndicatorTailSharedValue;
  liveIndicatorOutputLabelRegistry?: MutableRefObject<NativeIndicatorOutputLiveLabelRegistration | null>;
  liveIndicatorOutputLabels?: NativeIndicatorOutputLiveLabelsSharedValue;
  liveLastTrade?: NativeLiveLastTradeSharedValue;
  /** Market of `visibleBars`; the live tail only replaces a bar from the same one. */
  liveMarket?: string;
  liveTail?: NativeLiveTailSharedValue;
  onDragPriceLabelWidth?: (objectId: string, width: number) => void;
  /** The price scale, which the main pane's own frame does not carry. */
  mainPaneRange?: NativePaneRange | null;
  options: RenderOptions;
  plotOpacity: number;
  orderDragState: NativeOrderDragSharedValues;
  plotPrimitiveClip: SharedValue<NativePrimitiveClip>;
  raisedSeriesClip: SharedValue<NativePrimitiveClip>;
  pricePrecision: number;
  nowMs: SharedValue<number>;
  resolvedPriceAxisTags: SharedValue<NativeResolvedPriceAxisTag[]>;
  sharedViewport: NativeViewportSharedValues;
  smallFont: ReturnType<typeof Skia.Font>;
  staticProjection?: NativeChartProjection | null;
  staticTradeLabelLayout?: NativeTradeLabelLayout | null;
  textColor: string;
  textFont: ReturnType<typeof Skia.Font>;
  tradeAxisFont?: ReturnType<typeof Skia.Font>;
  tradeAxisTagHeight?: number;
  tradeLinesInFront?: boolean;
  tradeLabelHeight: number;
  tradeLineScene: SharedValue<NativeTradeLineScene>;
  userDrawingDraftAnchorColor?: string;
  userDrawingDraftAnchors: readonly UserDrawingAnchor[];
  userDrawingRenderEntries: readonly UserDrawingRenderEntry[];
  visibleBars: readonly NativeVisibleBar[];
  volumeHeight: number;
}

export function NativeChartCanvasLayersImpl({
  axisFont,
  backgroundColor,
  bars,
  bracketDragState,
  bracketScale,
  crosshair,
  extraPriceLines,
  frame,
  gridColor,
  hasDataViewport,
  hasContextMenu,
  heldTradeLineScene,
  barSlotGrid,
  indicatorPaneInfo,
  indicatorPlots,
  indicatorDrawings = [],
  paneRangeOverrides,
  indicatorTotalBarCount,
  liveIndicatorTail,
  liveIndicatorOutputLabelRegistry,
  liveIndicatorOutputLabels,
  liveLastTrade,
  liveMarket,
  liveTail,
  mainPaneRange,
  onDragPriceLabelWidth,
  options,
  plotOpacity,
  orderDragState,
  plotPrimitiveClip,
  raisedSeriesClip,
  pricePrecision,
  nowMs,
  resolvedPriceAxisTags,
  sharedViewport,
  smallFont,
  staticProjection,
  staticTradeLabelLayout,
  textColor,
  textFont,
  tradeAxisFont,
  tradeAxisTagHeight,
  tradeLabelHeight,
  tradeLinesInFront = true,
  tradeLineScene,
  userDrawingDraftAnchorColor,
  userDrawingDraftAnchors,
  userDrawingRenderEntries,
  visibleBars,
  volumeHeight,
}: NativeChartCanvasLayersProps) {
  const resolvedTradeAxisFont = tradeAxisFont ?? axisFont;
  const slotMs = isSubMinuteIntervalMs(barSlotGrid.intervalMs) ? barSlotGrid.intervalMs : undefined;
  const useUtcDates = usesUtcDates(barSlotGrid.intervalMs);
  const resolvedTradeAxisTagHeight = tradeAxisTagHeight ?? NATIVE_PRICE_AXIS_TAG_SIZING.trade.height;

  return (
    <>
      <NativeChartChromeLayer
        backgroundColor={backgroundColor}
        frame={frame}
        gridColor={gridColor}
        separatorColor={textColor}
      />

      {hasDataViewport && (
        <Group opacity={plotOpacity}>
          <NativeChartPrimitiveLayer
            axisFont={axisFont}
            frame={frame}
            gridColor={gridColor}
            pricePrecision={pricePrecision}
            showAxisLabels={false}
            showGridLines={true}
            useUtcDates={useUtcDates}
            staticProjection={staticProjection}
            sharedViewport={sharedViewport}
            textColor={textColor}
          />

          <NativeIndicatorPaneAxisLayer
            axisFont={axisFont}
            frame={frame}
            gridColor={gridColor}
            paneRangeOverrides={paneRangeOverrides}
            showAxisLabels={false}
            showGridLines={true}
            textColor={textColor}
          />

          <NativeCandleVolumeLayer
            showCandles={tradeLinesInFront}
            totalBarCount={indicatorTotalBarCount}
            barColorPlots={indicatorPlots.filter((plot) => plot.type === 'barcolor')}
            frame={frame}
            liveMarket={liveMarket}
            liveTail={liveTail}
            options={options}
            sharedViewport={sharedViewport}
            staticProjection={staticProjection}
            visibleBars={visibleBars}
            volumeHeight={volumeHeight}
          />

          <NativeIndicatorPlotLayer
            bars={bars}
            frame={frame}
            indicatorPaneInfo={indicatorPaneInfo}
            liveMarket={liveMarket}
            liveTail={liveIndicatorTail}
            paneRangeOverrides={paneRangeOverrides}
            plots={indicatorPlots}
            sharedViewport={sharedViewport}
            slotMs={slotMs}
            staticProjection={staticProjection}
            textFont={textFont}
            totalBarCount={indicatorTotalBarCount}
            visibleBars={visibleBars}
          />

          {indicatorDrawings.length > 0 && (
            <NativeTealScriptDrawingLayer
              drawings={indicatorDrawings}
              bars={bars}
              frame={frame}
              indicatorPaneInfo={indicatorPaneInfo}
              paneRangeOverrides={paneRangeOverrides}
              sharedViewport={sharedViewport}
              slotMs={slotMs}
              staticProjection={staticProjection}
            />
          )}

          <NativeChartPrimitiveLayer
            axisFont={axisFont}
            frame={frame}
            gridColor={gridColor}
            pricePrecision={pricePrecision}
            showAxisLabels={true}
            showGridLines={false}
            showSeconds={slotMs !== undefined}
            useUtcDates={useUtcDates}
            staticProjection={staticProjection}
            sharedViewport={sharedViewport}
            textColor={textColor}
          />

          <NativeIndicatorPaneAxisLayer
            axisFont={axisFont}
            frame={frame}
            gridColor={gridColor}
            paneRangeOverrides={paneRangeOverrides}
            showAxisLabels={true}
            showGridLines={false}
            textColor={textColor}
          />

          {options.showIndicatorOutputAxisLabels !== false ? (
            <NativeIndicatorOutputAxisLabelLayer
              backgroundColor={backgroundColor}
              bars={bars}
              frame={frame}
              indicatorPaneInfo={indicatorPaneInfo}
              liveLabelRegistry={liveIndicatorOutputLabelRegistry}
              liveLabels={liveIndicatorOutputLabels}
              liveMarket={liveMarket}
              mainPaneRange={mainPaneRange}
              paneRangeOverrides={paneRangeOverrides}
              plots={indicatorPlots}
              pricePrecision={pricePrecision}
              resolvedPriceAxisTags={resolvedPriceAxisTags}
              sharedViewport={sharedViewport}
              showIndicatorOutputAxisLabelTitles={options.showIndicatorOutputAxisLabelTitles}
              smallFont={smallFont}
              totalBarCount={indicatorTotalBarCount}
            />
          ) : null}

          <NativeUserDrawingLayer
            draftAnchorColor={userDrawingDraftAnchorColor}
            draftAnchors={userDrawingDraftAnchors}
            entries={userDrawingRenderEntries}
            frame={frame}
            plotPrimitiveClip={plotPrimitiveClip}
            pricePrecision={pricePrecision}
            sharedViewport={sharedViewport}
          />

          <NativeChartTradeLinesLayer
            axisFont={axisFont}
            bracketDragState={bracketDragState}
            bracketScale={bracketScale}
            extraPriceLines={extraPriceLines}
            frame={frame}
            heldTradeLineScene={heldTradeLineScene}
            liveLastTrade={liveLastTrade}
            onDragPriceLabelWidth={onDragPriceLabelWidth}
            orderDragState={orderDragState}
            pricePrecision={pricePrecision}
            nowMs={nowMs}
            resolvedPriceAxisTags={resolvedPriceAxisTags}
            sharedViewport={sharedViewport}
            smallFont={smallFont}
            staticProjection={staticProjection}
            staticTradeLabelLayout={staticTradeLabelLayout}
            textFont={textFont}
            tradeAxisFont={resolvedTradeAxisFont}
            tradeAxisTagHeight={resolvedTradeAxisTagHeight}
            tradeLabelHeight={tradeLabelHeight}
            tradeLineScene={tradeLineScene}
          />

          {!tradeLinesInFront && (
            // A held projection draws its candles on the commit channel, so its clip is a plain rect
            // from the same frame; live candles ride the derived clip (One commit, two channels).
            <Group clip={staticProjection ? createNativeRaisedSeriesClip(frame) : raisedSeriesClip}>
              <NativeCandleVolumeLayer
                totalBarCount={indicatorTotalBarCount}
                barColorPlots={indicatorPlots.filter((plot) => plot.type === 'barcolor')}
                frame={frame}
                liveMarket={liveMarket}
                liveTail={liveTail}
                options={options}
                sharedViewport={sharedViewport}
                staticProjection={staticProjection}
                visibleBars={visibleBars}
                volumeHeight={0}
              />
            </Group>
          )}

          <NativeCrosshairLayer
            axisFont={axisFont}
            crosshair={crosshair}
            frame={frame}
            hasContextMenu={hasContextMenu}
            barSlotGrid={barSlotGrid}
            options={options}
            paneRangeOverrides={paneRangeOverrides}
            pricePrecision={pricePrecision}
            sharedViewport={sharedViewport}
          />
        </Group>
      )}
    </>
  );
}

export interface NativeChartCanvasProps extends NativeChartCanvasLayersProps {
  canvasRef: RefObject<unknown>;
  /** Drawn above the chart layers in the same canvas; pass a stable (memoised) element. */
  overlay?: ReactNode;
  style: StyleProp<ViewStyle>;
}

/**
 * The chart's `<Canvas>`, memoised with everything in it. A Canvas re-records its
 * whole scene graph - twice - whenever it renders with a new children element, and
 * the chart owner re-renders on every order-line change and unrelated UI state, so
 * the Canvas itself must bail out, not only the layers inside it (TEAL-279).
 */
export const NativeChartCanvas = memo(function NativeChartCanvas({
  canvasRef,
  overlay,
  style,
  ...layers
}: NativeChartCanvasProps) {
  return (
    <Canvas ref={canvasRef as never} style={style}>
      <NativeChartCanvasLayersImpl {...layers} />
      {overlay}
    </Canvas>
  );
});
NativeChartCanvas.displayName = 'NativeChartCanvas';
