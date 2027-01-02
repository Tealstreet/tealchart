import type { Skia } from '@shopify/react-native-skia';
import type { PlotOutput } from '@tealstreet/tealscript';
import type { SharedValue } from 'react-native-reanimated';
import type { ChartChromeTheme } from '../../chromeTheme';
import type { UserDrawingCommandAvailability, UserDrawingRecentToolByCategory, UserDrawingTool } from '../../drawings';
import type { IndicatorOutputPaneInfo } from '../../rendering/indicatorOutputAxisLabels';
import type {
  Bar,
  OrderLineRenderData,
  PositionLineRenderData,
  PriceLine,
  RenderOptions,
  ResolutionString,
} from '../../types';
import type { NativeLeftToolRailLayout } from '../utils/leftToolRailLayout';
import type { NativeRenderablePriceLine } from '../utils/nativeBracketPriceLines';
import type { NativePriceAxisTagSource } from '../utils/priceAxisTagSources';
import type { NativeTopBarLayout } from '../utils/topBarLayout';
import type { NativeSelectedTradeLine, NativeTradeLineGeometry } from '../utils/tradeLineLayout';
import type { NativeChartFrame } from './nativeChartFrame';
import type { NativeLiveTailChannel } from './nativeLiveTail';
import type { NativePrimitiveClip } from './nativePrimitiveClip';
import type { NativeChartProjection } from './nativeProjection';
import type { NativeVisibleBar } from './nativeVisibleBars';

import { useLayoutEffect, useMemo, useRef } from 'react';

import { useDerivedValue } from 'react-native-reanimated';

import { resolveChartChromeTheme } from '../../chromeTheme';
import { AVAILABLE_TIMEFRAMES, filterTimeframesBySupportedResolutions } from '../../state/chartState';
import { buildLastTradePriceLine } from '../../utils/buildLastTradePriceLine';
import { secondsIntervalMs } from '../../utils/intervalMs';
import { NATIVE_PRICE_AXIS_TAG_SIZING, PriceAxisTagWidthCache } from '../../utils/priceAxisTagSizing';
import { paintOutlinePriceTag } from '../../utils/tradingPriceLines';
import { createNativeLeftToolRailLayout } from '../utils/leftToolRailLayout';
import { createNativeBracketPriceLines } from '../utils/nativeBracketPriceLines';
import { reuseNativeRenderList } from '../utils/nativeLineSnapshotReuse';
import {
  createNativePriceAxisLane,
  createNativePriceAxisLaneWidth,
  measureNativePriceAxisTagWidth,
  NATIVE_PRICE_AXIS_TAG_PADDING_X,
} from '../utils/nativePriceAxisLane';
import { getNativeCountdownLayoutText, getNativePriceLineMeasurementText } from '../utils/priceAxisTagLayout';
import {
  createNativeIndicatorOutputTagSources,
  createNativePriceAxisTagSources,
  getNativePriceLineTagId,
} from '../utils/priceAxisTagSources';
import { createNativeTopBarLayout, createNativeTopBarTimeframes } from '../utils/topBarLayout';
import {
  buildNativeTradeLineGeometry,
  getNativeOrderObjectId,
  getNativePositionObjectId,
  promoteNativeSelectedTradeLineGeometry,
} from '../utils/tradeLineLayout';
import { formatNativeCountdown } from './nativeAxisTagLayout';
import { getNativePriceGridSlot, getNativePriceGridSlotCount } from './nativeGridSlots';
import { createNativeRaisedSeriesClip } from './nativePrimitiveClip';
import {
  formatNativePriceAxisTickWithPrecisionWorklet,
  normalizeNativePricePrecisionToTickSizeWorklet,
} from './nativePriceFormat';
import { getSharedNativeSkiaFont, measureNativeSkiaTextWidth } from './nativeSkiaText';
import { getNativeVisibleBars } from './nativeVisibleBars';

const EMPTY_NATIVE_PRICE_LINES: readonly PriceLine[] = [];

function collectNativePriceGridMeasurementTexts(
  frame: NativeChartFrame | null,
  projection: NativeChartProjection | null,
  pricePrecision: number,
): string[] {
  if (!frame || !projection) return [];

  const texts: string[] = [];
  const slotCount = getNativePriceGridSlotCount(frame.mainPane.height);
  for (let index = 0; index < slotCount; index += 1) {
    const slot = getNativePriceGridSlot({
      index,
      priceMin: projection.viewport.priceMin,
      priceMax: projection.viewport.priceMax,
      priceHeight: frame.mainPane.height,
    });
    if (!slot.visible) continue;
    texts.push(formatNativePriceAxisTickWithPrecisionWorklet(slot.price, slot.spacing, pricePrecision));
  }
  return texts;
}

function collectNativePriceLineMeasurementTexts(priceLines: readonly NativeRenderablePriceLine[]): string[] {
  return priceLines.flatMap((line) => {
    const primaryLabel = line.label.primaryText;
    const secondaryLabel =
      line.countdownToTime !== undefined
        ? getNativeCountdownLayoutText(formatNativeCountdown(line.countdownToTime))
        : line.label.secondaryText;
    return secondaryLabel ? [primaryLabel, secondaryLabel] : [primaryLabel];
  });
}

function measureNativePriceLineAxisTagWidth(
  line: NativeRenderablePriceLine,
  axisFont: ReturnType<typeof Skia.Font>,
): number {
  const secondaryLabel =
    line.countdownToTime !== undefined
      ? getNativeCountdownLayoutText(formatNativeCountdown(line.countdownToTime))
      : line.label.secondaryText;
  const textWidth = (text: string) => measureNativeSkiaTextWidth(axisFont, text);
  const measurementText = getNativePriceLineMeasurementText(line.label.primaryText, secondaryLabel, textWidth);
  return measureNativePriceAxisTagWidth(measurementText, textWidth);
}

export interface NativeSkiaRenderModelInput {
  bars: readonly Bar[];
  clockOffsetMs?: number;
  frame: NativeChartFrame | null;
  interval: string;
  leftToolRailCollapsed?: boolean;
  /** Market of `bars`, which a live tail must match before it replaces their last bar. */
  liveMarket?: string;
  liveTail?: NativeLiveTailChannel;
  lineSnapshot: {
    orderLines: readonly OrderLineRenderData[];
    positionLines: readonly PositionLineRenderData[];
  };
  layoutName?: string | null;
  layoutSelectorEnabled?: boolean;
  symbolEnabled?: boolean;
  marginsBottom: number;
  indicatorsEnabled?: boolean;
  indicatorPaneInfo?: Readonly<Record<string, IndicatorOutputPaneInfo>>;
  indicatorPlots?: readonly PlotOutput[];
  options: RenderOptions;
  priceAxisTagHeight: number;
  priceLines?: PriceLine[];
  pricePrecision: number;
  projection: NativeChartProjection | null;
  selectedTradeLine?: NativeSelectedTradeLine | null;
  showTopBar: boolean;
  supportedResolutions?: ResolutionString[];
  symbol: string;
  topBarInterval?: string;
  topBarDefaultVisibleValues: ReadonlySet<ResolutionString>;
  topBarHeight: number;
  tradeAxisTagHeight?: number;
  /** @deprecated Trade chart-label height no longer controls order/position price-axis tags. */
  tradeLabelHeight?: number;
  userDrawingActiveTool?: UserDrawingTool;
  userDrawingCommandAvailability?: UserDrawingCommandAvailability;
  userDrawingRecentToolsByCategory?: UserDrawingRecentToolByCategory;
  volumeHeightRatio: number;
}

export interface NativeSkiaRenderModel {
  axisFont: ReturnType<typeof Skia.Font>;
  backgroundColor: string;
  chromeTheme: ChartChromeTheme;
  gridColor: string;
  leftToolRailLayout: NativeLeftToolRailLayout | null;
  measuredPriceAxisWidth: number;
  /** The last-trade line as drawn, carrying the live match its tag was sized for. */
  nativeLastTradeLine: NativeRenderablePriceLine | null;
  growTradeLineDragPriceLabelWidth: (objectId: string, width: number) => void;
  nativeMutedTextColor: string;
  nativePriceLines: readonly NativeRenderablePriceLine[];
  plotPrimitiveClip: SharedValue<NativePrimitiveClip>;
  raisedSeriesClip: SharedValue<NativePrimitiveClip>;
  priceAxisTagSources: NativePriceAxisTagSource[];
  smallFont: ReturnType<typeof Skia.Font>;
  textColor: string;
  textFont: ReturnType<typeof Skia.Font>;
  topBarLayout: NativeTopBarLayout | null;
  tradeAxisFont: ReturnType<typeof Skia.Font>;
  tradeLineGeometries: readonly NativeTradeLineGeometry[];
  /** One line's geometry against the committed projection; null without one. */
  buildTradeLineGeometry: (line: OrderLineRenderData | PositionLineRenderData) => NativeTradeLineGeometry | null;
  visibleBars: readonly NativeVisibleBar[];
  volumeHeight: number;
}

export function useNativeSkiaRenderModel({
  bars,
  clockOffsetMs,
  frame,
  interval,
  indicatorsEnabled,
  indicatorPaneInfo,
  indicatorPlots,
  leftToolRailCollapsed,
  layoutName,
  layoutSelectorEnabled,
  symbolEnabled,
  liveMarket,
  liveTail,
  lineSnapshot,
  marginsBottom,
  options,
  priceAxisTagHeight,
  priceLines,
  pricePrecision,
  projection,
  selectedTradeLine,
  showTopBar,
  supportedResolutions,
  symbol,
  topBarInterval,
  topBarDefaultVisibleValues,
  topBarHeight,
  tradeAxisTagHeight,
  userDrawingActiveTool,
  userDrawingCommandAvailability,
  userDrawingRecentToolsByCategory,
  volumeHeightRatio,
}: NativeSkiaRenderModelInput): NativeSkiaRenderModel {
  const resolvedTradeAxisTagHeight = tradeAxisTagHeight ?? NATIVE_PRICE_AXIS_TAG_SIZING.trade.height;
  const textFont = getSharedNativeSkiaFont('text', NATIVE_PRICE_AXIS_TAG_SIZING.other.fontSize);
  const smallFont = getSharedNativeSkiaFont('text', NATIVE_PRICE_AXIS_TAG_SIZING.indicatorOutput.fontSize);
  const titleFont = getSharedNativeSkiaFont('text', 13);
  const axisFont = getSharedNativeSkiaFont('axis', NATIVE_PRICE_AXIS_TAG_SIZING.other.fontSize);
  const tradeAxisFont = getSharedNativeSkiaFont('axis', NATIVE_PRICE_AXIS_TAG_SIZING.trade.fontSize);
  const priceLineAxisTagWidthCache = useRef(new PriceAxisTagWidthCache()).current;
  const tradeLineAxisTagWidthCache = useRef(new PriceAxisTagWidthCache()).current;
  const priceTickSize = useMemo(() => normalizeNativePricePrecisionToTickSizeWorklet(pricePrecision), [pricePrecision]);
  const chromeTheme = useMemo(() => resolveChartChromeTheme(options), [options]);
  const nativeMutedTextColor = chromeTheme.mutedTextColor;
  const selectedTopBarInterval = topBarInterval ?? interval;
  const nativeTopBarMenuTimeframes = useMemo(
    () => filterTimeframesBySupportedResolutions(supportedResolutions, AVAILABLE_TIMEFRAMES),
    [supportedResolutions],
  );
  const nativeTopBarTimeframes = useMemo(() => {
    return createNativeTopBarTimeframes({
      timeframes: nativeTopBarMenuTimeframes,
      interval: selectedTopBarInterval,
      supportedResolutions,
      defaultVisibleValues: topBarDefaultVisibleValues,
    });
  }, [nativeTopBarMenuTimeframes, selectedTopBarInterval, supportedResolutions, topBarDefaultVisibleValues]);
  const topBarLayout = useMemo(
    () =>
      showTopBar && frame
        ? createNativeTopBarLayout({
            width: frame.dimensions.width,
            height: topBarHeight,
            symbol,
            interval: selectedTopBarInterval,
            timeframes: nativeTopBarTimeframes,
            textWidth: (text) => measureNativeSkiaTextWidth(textFont, text),
            titleTextWidth: (text) => measureNativeSkiaTextWidth(titleFont, text),
            textColor: options.textColor,
            mutedTextColor: nativeMutedTextColor,
            activeTextColor: options.upColor,
            activeBackgroundColor: chromeTheme.activeBackgroundColor,
            indicatorsEnabled,
            layoutName,
            layoutSelectorEnabled,
            symbolEnabled,
            timeframeMenuEnabled: nativeTopBarMenuTimeframes.length > 1,
            undoEnabled: userDrawingCommandAvailability?.canUndo === true,
            redoEnabled: userDrawingCommandAvailability?.canRedo === true,
          })
        : null,
    [
      frame,
      layoutName,
      layoutSelectorEnabled,
      symbolEnabled,
      nativeMutedTextColor,
      nativeTopBarMenuTimeframes.length,
      nativeTopBarTimeframes,
      chromeTheme.activeBackgroundColor,
      indicatorsEnabled,
      options.textColor,
      options.upColor,
      showTopBar,
      selectedTopBarInterval,
      symbol,
      textFont,
      titleFont,
      topBarHeight,
      userDrawingCommandAvailability?.canRedo,
      userDrawingCommandAvailability?.canUndo,
    ],
  );
  const leftToolRailLayout = useMemo(
    () =>
      frame
        ? createNativeLeftToolRailLayout({
            height: frame.dimensions.height,
            bottomInset: marginsBottom,
            activeTool: userDrawingActiveTool,
            collapsed: leftToolRailCollapsed,
            topBarHeight: showTopBar ? topBarHeight : 0,
            userDrawingRecentToolsByCategory,
          })
        : null,
    [
      frame,
      leftToolRailCollapsed,
      marginsBottom,
      showTopBar,
      topBarHeight,
      userDrawingActiveTool,
      userDrawingRecentToolsByCategory,
    ],
  );
  // Also handed out, so a label-only line change can lay itself out without a render (TEAL-402).
  // Render data keeps its identity until the line changes, so each line is laid out once per
  // change and these inputs, not once per line change anywhere on the chart (TEAL-453). The
  // grow-only tag width is the one input outside the line, so a cached layout is checked against it.
  const buildTradeLineGeometry = useMemo(() => {
    const laidOut = new WeakMap<
      OrderLineRenderData | PositionLineRenderData,
      { geometry: NativeTradeLineGeometry; tagKey: string; tagWidth: number | undefined }
    >();
    return (line: OrderLineRenderData | PositionLineRenderData): NativeTradeLineGeometry | null => {
      if (!projection) return null;
      const cached = laidOut.get(line);
      if (cached && tradeLineAxisTagWidthCache.get(cached.tagKey) === cached.tagWidth) return cached.geometry;
      const geometry = buildNativeTradeLineGeometry({
        line,
        dimensions: projection.frame.dimensions,
        priceLabelLane: createNativePriceAxisLane(projection.frame),
        pricePrecision,
        chartLabelMinX: options.chartLabelMinX,
        textWidth: (text) => measureNativeSkiaTextWidth(textFont, text),
        smallTextWidth: (text) => measureNativeSkiaTextWidth(smallFont, text),
        priceTextWidth: (text) => measureNativeSkiaTextWidth(tradeAxisFont, text),
        priceAxisTagWidthCache: tradeLineAxisTagWidthCache,
        positiveColor: options.upColor,
        negativeColor: options.downColor,
        chartBackgroundColor: options.backgroundColor,
      });
      const tagKey = `${geometry.objectType}:${geometry.objectId}`;
      laidOut.set(line, { geometry, tagKey, tagWidth: tradeLineAxisTagWidthCache.get(tagKey) });
      return geometry;
    };
  }, [
    options.backgroundColor,
    options.downColor,
    options.chartLabelMinX,
    options.upColor,
    pricePrecision,
    projection,
    smallFont,
    textFont,
    tradeAxisFont,
    tradeLineAxisTagWidthCache,
  ]);
  const tradeLineGeometries = useMemo(
    () =>
      promoteNativeSelectedTradeLineGeometry(
        projection
          ? [...lineSnapshot.orderLines, ...lineSnapshot.positionLines].map((line) => buildTradeLineGeometry(line)!)
          : [],
        selectedTradeLine,
      ),
    [buildTradeLineGeometry, lineSnapshot.orderLines, lineSnapshot.positionLines, projection, selectedTradeLine],
  );
  const slotMs = useMemo(() => secondsIntervalMs(interval), [interval]);
  const visibleBars = useMemo(
    () => (projection ? getNativeVisibleBars(bars, projection, slotMs) : []),
    [bars, projection, slotMs],
  );
  // User drawings are drawn entirely from derived values, so their clip has to
  // be one too - a plain rect would land a propagation ahead of what it clips.
  const plotPrimitiveClip = useDerivedValue<NativePrimitiveClip>(() =>
    frame
      ? {
          x: frame.contentLeft,
          y: frame.mainPane.top,
          width: Math.max(0, frame.priceAxisRight - frame.contentLeft),
          height: frame.mainPane.height,
        }
      : { x: 0, y: 0, width: 0, height: 0 },
  );
  const raisedSeriesClip = useDerivedValue<NativePrimitiveClip>(() =>
    frame ? createNativeRaisedSeriesClip(frame) : { x: 0, y: 0, width: 0, height: 0 },
  );
  const lastBar = bars[bars.length - 1] ?? null;
  const lastTradeLine = useMemo((): NativeRenderablePriceLine | null => {
    const line = buildLastTradePriceLine({
      latestBar: lastBar,
      interval,
      clockOffsetMs,
      pricePrecision: priceTickSize,
      upColor: options.upColor,
      downColor: options.downColor,
      renderLineOnCanvas: true,
      showAxisTag: true,
    });
    return line && lastBar && liveMarket ? { ...line, nativeLive: { market: liveMarket, time: lastBar.time } } : line;
  }, [clockOffsetMs, interval, lastBar, liveMarket, options.downColor, options.upColor, priceTickSize]);
  const setLiveTailFormat = liveTail?.setFormat;
  useLayoutEffect(() => {
    setLiveTailFormat?.({
      axisFont,
      chartBackgroundColor: options.backgroundColor,
      downColor: options.downColor,
      pricePrecision: priceTickSize,
      upColor: options.upColor,
    });
  }, [axisFont, options.backgroundColor, options.downColor, options.upColor, priceTickSize, setLiveTailFormat]);
  const extraPriceLines = useMemo(() => priceLines ?? EMPTY_NATIVE_PRICE_LINES, [priceLines]);
  const bracketPriceLines = useMemo(
    () => [
      ...lineSnapshot.orderLines.flatMap((line) =>
        createNativeBracketPriceLines({
          objectType: 'order',
          objectId: getNativeOrderObjectId(line),
          line,
          pricePrecision,
          positiveColor: options.upColor,
        }),
      ),
      ...lineSnapshot.positionLines.flatMap((line) =>
        createNativeBracketPriceLines({
          objectType: 'position',
          objectId: getNativePositionObjectId(line),
          line,
          pricePrecision,
          positiveColor: options.upColor,
          orderLines: lineSnapshot.orderLines,
          priceTolerance: priceTickSize,
        }),
      ),
    ],
    [lineSnapshot.orderLines, lineSnapshot.positionLines, options.upColor, pricePrecision, priceTickSize],
  );
  // Bracket lines are rebuilt on every order-line change. Handing back the previous
  // list when nothing in it moved keeps the canvas from re-rendering (TEAL-279).
  const previousNativePriceLinesRef = useRef<readonly NativeRenderablePriceLine[] | undefined>(undefined);
  const nativePriceLines = useMemo(() => {
    const lines = [...extraPriceLines, ...bracketPriceLines, ...(lastTradeLine ? [lastTradeLine] : [])].map(
      (unpainted: NativeRenderablePriceLine): NativeRenderablePriceLine => {
        const line = paintOutlinePriceTag(unpainted, options.backgroundColor);
        const nativeAxisTagWidth = priceLineAxisTagWidthCache.resolve(
          getNativePriceLineTagId(line.id),
          measureNativePriceLineAxisTagWidth(line, axisFont),
        );
        const nativeLive = line.nativeLive;
        return {
          ...line,
          nativeAxisTagWidth,
          ...(nativeLive
            ? {
                nativeLive: {
                  ...nativeLive,
                  maxTextWidth: Math.max(0, nativeAxisTagWidth - NATIVE_PRICE_AXIS_TAG_PADDING_X * 2),
                },
              }
            : {}),
        };
      },
    );
    return reuseNativeRenderList(previousNativePriceLinesRef.current, lines);
  }, [
    axisFont,
    bracketPriceLines,
    extraPriceLines,
    lastTradeLine,
    options.backgroundColor,
    priceLineAxisTagWidthCache,
  ]);
  previousNativePriceLinesRef.current = nativePriceLines;
  const nativeLastTradeLine = useMemo(
    () => nativePriceLines.find((line) => line.nativeLive) ?? lastTradeLine,
    [lastTradeLine, nativePriceLines],
  );
  const showIndicatorOutputAxisLabels = options.showIndicatorOutputAxisLabels;
  const priceAxisTagSources = useMemo<NativePriceAxisTagSource[]>(
    () => [
      ...createNativePriceAxisTagSources({
        extraPriceLines,
        bracketPriceLines,
        lastTradeLine: nativeLastTradeLine,
        orderLines: lineSnapshot.orderLines,
        positionLines: lineSnapshot.positionLines,
        priceLineTagHeight: priceAxisTagHeight,
        selectedTradeLine,
        tradeLineTagHeight: resolvedTradeAxisTagHeight,
      }),
      // Only while the readouts are actually drawn. Publishing them with the
      // setting off would have the trade tags de-overlapping around tags
      // nobody can see.
      ...(showIndicatorOutputAxisLabels === false
        ? []
        : createNativeIndicatorOutputTagSources({
            panes: frame?.panes ?? [],
            indicatorPaneInfo,
            plots: indicatorPlots,
            totalBarCount: bars.length,
          })),
    ],
    [
      bars.length,
      bracketPriceLines,
      extraPriceLines,
      frame,
      indicatorPaneInfo,
      indicatorPlots,
      nativeLastTradeLine,
      lineSnapshot.orderLines,
      lineSnapshot.positionLines,
      priceAxisTagHeight,
      selectedTradeLine,
      showIndicatorOutputAxisLabels,
      resolvedTradeAxisTagHeight,
    ],
  );
  const gridColor = options.gridColor;
  const textColor = options.textColor;
  const backgroundColor = options.backgroundColor;
  const volumeHeight = frame && options.showVolume ? Math.max(24, frame.mainPane.height * volumeHeightRatio) : 0;
  const measuredPriceAxisWidth = useMemo(() => {
    const measurementTexts = [
      ...collectNativePriceGridMeasurementTexts(frame, projection, pricePrecision),
      ...collectNativePriceLineMeasurementTexts(nativePriceLines),
      ...tradeLineGeometries.map((geometry) => geometry.priceLabelText),
    ];

    return createNativePriceAxisLaneWidth({
      pricePrecision,
      measurementTexts,
      textWidth: (text) => measureNativeSkiaTextWidth(axisFont, text),
    });
  }, [axisFont, frame, nativePriceLines, pricePrecision, projection, tradeLineGeometries]);

  // A drag reports the widest price it reached, once, when it ends. Feeding it
  // to the same grow-only cache the committed layout measures through is what
  // stops the tag narrowing again after the amend lands.
  const growTradeLineDragPriceLabelWidth = useRef((objectId: string, width: number) => {
    tradeLineAxisTagWidthCache.resolve(`order:${objectId}`, width);
  }).current;

  return {
    axisFont,
    backgroundColor,
    chromeTheme,
    gridColor,
    growTradeLineDragPriceLabelWidth,
    leftToolRailLayout,
    measuredPriceAxisWidth,
    nativeLastTradeLine,
    nativeMutedTextColor,
    nativePriceLines,
    plotPrimitiveClip,
    raisedSeriesClip,
    priceAxisTagSources,
    smallFont,
    textColor,
    textFont,
    topBarLayout,
    tradeAxisFont,
    buildTradeLineGeometry,
    tradeLineGeometries,
    visibleBars,
    volumeHeight,
  };
}
