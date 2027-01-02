import type { DrawingOutput, PlotOutput, PlotStyle } from '@tealstreet/tealscript';
import type { PlacedFillMarker } from './fills/fillMarkerPaint';
import type { JailbreakIndicatorManager } from './jailbreak/JailbreakIndicatorManager';
import type { CrossHairTooltip } from './jailbreak/types';
import type { TimeAxisMarker } from './rendering/axisMarkers';
import type { CanvasContext } from './rendering/CanvasContext';
import type {
  ExternalAxisDescriptor,
  ExternalAxisLabel,
  ExternalAxisLabelLayout,
  ExternalAxisObstacle,
} from './rendering/externalAxisLabels';
import type { IndicatorOutputAxisLabelSource } from './rendering/indicatorOutputAxisLabels';
import type { PaneOffset } from './rendering/PaneManager';
import type { PriceLineLayoutProjection } from './rendering/priceLineLayout';
import type { DrawingCoordinateResolvers } from './rendering/TealScriptDrawingCoordinates';
import type { TealScriptDrawingPartition } from './rendering/TealScriptDrawingPartition';
import type { LabelBounds } from './utils/labelCollision';
import type { TradeLineEdgeMarkerSource } from './utils/tradeLineEdgeMarker';

import {
  DEFAULT_SELL_CANDLE_COLOR,
  DEFAULT_TRADE_LINE_FILLED_SEGMENT_TEXT_COLOR,
  TRADE_LINE_DOTTED_DASH_PATTERN,
} from './constants';
import { isTealchartPlotDebugEnabled, summarizePlotsForDebug } from './debug/plotDebug';
import { orderTealScriptPlots } from './rendering/tealScriptPlotOrder';
import { drawCaret, drawFillCount, drawFillMarker, hitFillMarkers } from './fills/fillMarkerPaint';
import { findFillBar, placeFillMarker } from './fills/fillMarkerPlacement';
import { fitFillMarkers, getFillArrowCenterY } from './fills/fillMarkerSizing';
import { getFillTooltip } from './fills/fillMarkerTooltip';
import { computeCandleCoordinates } from './jailbreak/computeCandleCoordinates';
import { computeTradingLineLabelMinX, WEB_CHART_CHROME_METRICS } from './layout/chartGeometry';
import {
  formatTimeAxisLabel,
  generatePriceMarkers as generateAxisPriceMarkers,
  generateTimeMarkers as generateAxisTimeMarkers,
} from './rendering/axisMarkers';
import { layoutExternalAxisLabels, renderExternalAxisLabels } from './rendering/externalAxisLabels';
import {
  formatIndicatorOutputAxisValue,
  getIndicatorOutputAxisLabelSources,
  resolveIndicatorOutputSourceTime,
} from './rendering/indicatorOutputAxisLabels';
import { appendPlotFillQuad, getPlotFillIndexBounds, getPlotFillSample } from './rendering/plotFillGeometry';
import { pineLineDash } from './rendering/pineLineDash';
import { appendPlotAreaBaseline } from './rendering/plotGeometry';
import {
  getPlotMarkerGeometry,
  plotArrowHeight,
  plotMarkerSize,
  plotMarkerTextLineOffset,
} from './rendering/plotMarkerGeometry';
import { getPlotOhlcGeometry } from './rendering/plotOhlcGeometry';
import { computeProjectedPriceLineLabelBounds } from './rendering/priceLineLayout';
import { isTradeAxisTag, layoutTradeAxisTags } from './rendering/tradeAxisTagLayout';
import { routeTealScriptDrawings } from './rendering/TealScriptDrawingPaneRouting';
import { partitionTealScriptDrawings } from './rendering/TealScriptDrawingPartition';
import { TealScriptDrawingRenderer } from './rendering/TealScriptDrawingRenderer';
import { getDecimalPlacesFromPrecision, PlotStyleOverride } from './state/chartState';
import {
  Bar,
  ChartMargins,
  // New unified pane types
  ChartPane,
  ComputedPane,
  CrosshairState,
  DEFAULT_MARGINS,
  DEFAULT_RENDER_OPTIONS,
  // Legacy types for backward compatibility
  ExecutionLineRenderData,
  IndicatorPane,
  OrderLineRenderData,
  PaneLayout,
  PositionLineRenderData,
  PRICE_AXIS_RIGHT_PADDING,
  PriceLine,
  PriceLineLabelBounds,
  RenderOptions,
  TIME_AXIS_HEIGHT,
  UnifiedPaneLayout,
  Viewport,
} from './types';
import { CANDLE_TARGET_MIN_SPACING, isPointOnCandle } from './interaction/plotInputLayers';
import { countdownTargetMs } from './utils/countdownTarget';
import { resolveLabelCollisionsWithinBounds } from './utils/labelCollision';
import {
  PriceAxisTagDomain,
  PriceAxisTagWidthCache,
  resolvePriceLineAxisTagDomain,
  WEB_PLOT_TRACK_PRICE_AXIS_TAG_SIZING,
  WEB_PRICE_AXIS_TAG_SECONDARY_TEXT_EXTRA_HEIGHT,
  WEB_PRICE_AXIS_TAG_SIZING,
} from './utils/priceAxisTagSizing';
import { resolvePriceAxisTagStyle, withPriceAxisTagBackgroundAlpha } from './utils/priceAxisTagStyle';
import {
  getTradeLineCheckIconPoints,
  isTradeLineSubmitIcon,
  resolveOrderLineButtonAction,
  TRADE_LINE_ACTION_ICONS,
} from './utils/tradeLineButtonIcon';
import {
  layoutTradeLineEdgeMarkers,
  TRADE_LINE_EDGE_MARKER_HEIGHT,
  TRADE_LINE_EDGE_MARKER_RADIUS,
  tradeLineEdgeMarkerArrow,
  tradeLineEdgeMarkerTextX,
} from './utils/tradeLineEdgeMarker';
import { getMaxVolumeInWindow } from './utils/visibleVolume';

/**
 * TealchartRenderer - Pure canvas rendering for OHLCV data
 * No React, no state - just rendering functions
 */

/** Info about an indicator for pane assignment (matches ChartContainer) */
export interface IndicatorPaneInfo {
  overlay: boolean;
  yAxisRange?: { min: number; max: number };
  explicitPlotZOrder?: boolean;
  format?: string;
  /** Indicator name for pane label */
  name?: string;
  precision?: number;
  scale?: string;
  /** Input values for pane label display */
  inputs?: Record<string, unknown>;
}

export type TealchartRenderPass =
  | 'background'
  | 'pane-chrome'
  | 'main-price-grid'
  | 'main-time-grid'
  | 'main-price-base'
  | 'main-volume-content'
  | 'main-price-overlay-content'
  | 'main-overlay-content'
  | 'main-axis'
  | 'main-price-line-content'
  | 'main-price-line-labels'
  | 'indicator-price-grid'
  | 'indicator-time-grid'
  | 'indicator-price-content'
  | 'indicator-content'
  | 'indicator-axis'
  | 'indicator-price-lines'
  | 'time-axis';

export interface TealchartRenderPassOptions {
  suppressMainSeries?: boolean;
  /** Order lines that asked for an edge marker (TEAL-632); drawn in the main price-line label pass. */
  tradeLineEdgeMarkers?: readonly TradeLineEdgeMarkerSource[];
  paneIds?: readonly string[];
  timeAxisOverscanPx?: number;
  timeContentOverscanPx?: number;
  valueAxisOverscanPx?: number;
}

export interface TealchartRenderPassInput {
  bars: Bar[];
  viewport: Viewport;
  layout: UnifiedPaneLayout;
  priceLines?: PriceLine[];
  plots?: PlotOutput[];
  indicatorPaneInfo?: Record<string, IndicatorPaneInfo>;
  crosshair?: CrosshairState;
  plotStyleOverrides?: Map<string, PlotStyleOverride>;
  precomputedPriceLineBounds?: PriceLineLabelBounds[];
  executionLines?: ExecutionLineRenderData[];
  drawings?: DrawingOutput[];
  passes: readonly TealchartRenderPass[];
  passOptions?: TealchartRenderPassOptions;
}

export type TealchartRenderFrameInput = Omit<TealchartRenderPassInput, 'passes'>;

/** Native host projection in CSS pixels. Indices are relative to the supplied bar array. */
export interface ExternalOverlayProjection {
  panes: readonly ComputedPane[];
  timeToX: (timeMs: number) => number;
  barIndexToX: (index: number) => number;
  valueToY: (value: number, pane: ComputedPane) => number;
  barSpacingPx: number;
}

export interface ExternalOverlayRenderInput {
  /** Axes for Tealchart-owned study panes; the native main axis stays host-owned. */
  ownedPaneAxes?: boolean;
  bars: Bar[];
  viewport: Viewport;
  projection: ExternalOverlayProjection;
  plots?: PlotOutput[];
  drawings?: DrawingOutput[];
  executionLines?: ExecutionLineRenderData[];
  indicatorPaneInfo?: Record<string, IndicatorPaneInfo>;
  plotStyleOverrides?: Map<string, PlotStyleOverride>;
}

export interface TealchartPreparedRenderFrame extends TealchartRenderFrameInput {
  computedPanes: ComputedPane[];
  labelBoundsByPane: Map<string, PriceLineLabelBounds[]>;
  routedDrawings?: ReturnType<typeof routeTealScriptDrawings>;
}

interface ValueAxisLabelLayout {
  collapseTradeTags?: boolean;
  commonLabelWidth: number;
  indicatorOutputLabelsByPane: Map<string, IndicatorOutputAxisLabelSource[]>;
  paneLabelWidths: Map<string, number>;
}

export interface ValueAxisLabelRenderData {
  id: string;
  paneId: string;
  value: number;
  text: string;
  x: number;
  labelX: number;
  labelWidth: number;
  kind: 'tick' | 'indicator-output';
  backgroundColor?: string;
  borderColor?: string;
  height?: number;
  textAlign: 'center' | 'left' | 'right';
  valueY: number;
  y: number;
  color: string;
  fontSize: number;
  sourceX?: number;
}

interface MeasuredValueAxisLabel {
  id: string;
  paneId: string;
  value: number;
  text: string;
  textWidth: number;
  kind: 'tick' | 'indicator-output';
  backgroundColor?: string;
  borderColor?: string;
  height?: number;
  valueY: number;
  y: number;
  color: string;
  fontSize: number;
  sourceX?: number;
}

export const MAIN_VOLUME_OVERLAY_RATIO = 0.15;

export const TEALCHART_RENDER_PASSES: readonly TealchartRenderPass[] = [
  'background',
  'pane-chrome',
  'main-price-grid',
  'main-time-grid',
  'main-price-base',
  'main-volume-content',
  'main-price-overlay-content',
  'main-overlay-content',
  'main-axis',
  'main-price-line-content',
  'main-price-line-labels',
  'indicator-price-grid',
  'indicator-time-grid',
  'indicator-price-content',
  'indicator-content',
  'indicator-axis',
  'indicator-price-lines',
  'time-axis',
];

type PriceLineRenderPart = 'all' | 'content' | 'labels';

const PRICE_AXIS_LABEL_TEXT_MEASUREMENT_SLACK_X = 4;
const INDICATOR_OUTPUT_AXIS_TAG_HEIGHT = WEB_PRICE_AXIS_TAG_SIZING.indicatorOutput.height;
const INDICATOR_OUTPUT_AXIS_TAG_GAP = 1;
const INDICATOR_OUTPUT_AXIS_TAG_MIN_WIDTH = 34;

// Cached number formatters by decimal places
const numberFormatterCache = new Map<number, Intl.NumberFormat>();

function getNumberFormatter(decimals: number): Intl.NumberFormat {
  let formatter = numberFormatterCache.get(decimals);
  if (!formatter) {
    formatter = new Intl.NumberFormat('en-US', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
      useGrouping: true,
    });
    numberFormatterCache.set(decimals, formatter);
  }
  return formatter;
}

function formatCountdown(targetTimeMs: number): string {
  const now = Date.now();
  const remaining = Math.max(0, targetTimeMs - now);
  const totalSeconds = Math.floor(remaining / 1000);
  const totalMinutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  if (totalMinutes >= 60) {
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    return `${hours}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
  }

  return `${totalMinutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
}

function getPriceLineSecondaryLabelText(line: PriceLine): string {
  if (line.countdownToTime !== undefined)
    return formatCountdown(countdownTargetMs(line.countdownToTime, line.countdownThenTime, Date.now()));
  return line.label.secondaryText ?? '';
}

export interface PriceAxisTagWidthCacheKeySource {
  id: string;
  type?: PriceLine['type'];
  targetPaneId?: string;
}

function getWebPriceLineAxisTagFont(
  line: PriceLine | PriceLineLabelBounds | PriceAxisTagWidthCacheKeySource,
  fontFamily: string,
): string {
  const domain = resolvePriceLineAxisTagDomain(line);
  return `${WEB_PRICE_AXIS_TAG_SIZING[domain].fontSize}px ${fontFamily}`;
}

function getWebPriceLineAxisTagHeight(line: PriceLine | PriceLineLabelBounds, hasSecondaryText: unknown): number {
  const domain = resolvePriceLineAxisTagDomain(line);
  return (
    WEB_PRICE_AXIS_TAG_SIZING[domain].height + (hasSecondaryText ? WEB_PRICE_AXIS_TAG_SECONDARY_TEXT_EXTRA_HEIGHT : 0)
  );
}

function getWebPriceLineAxisTagPaddingX(
  line: PriceLine | PriceLineLabelBounds | PriceAxisTagWidthCacheKeySource,
): number {
  return WEB_PRICE_AXIS_TAG_SIZING[resolvePriceLineAxisTagDomain(line)].paddingX;
}

function measurePriceLineAxisLabelWidth(ctx: CanvasContext, line: PriceLine, font: string): number {
  const primaryWidth = getCachedTextWidth(ctx, line.label.primaryText, font);
  const secondaryText = getPriceLineSecondaryLabelText(line);
  const secondaryWidth = secondaryText ? getCachedTextWidth(ctx, secondaryText, font) : 0;
  return Math.ceil(
    Math.max(primaryWidth, secondaryWidth) +
      getWebPriceLineAxisTagPaddingX(line) * 2 +
      PRICE_AXIS_LABEL_TEXT_MEASUREMENT_SLACK_X,
  );
}

function getTradingLineMinX(margins: ChartMargins, chartLabelMinX?: number): number {
  return Math.max(chartLabelMinX ?? computeTradingLineLabelMinX(WEB_CHART_CHROME_METRICS, margins), margins.left);
}

// Text width cache - avoids expensive ctx.measureText calls
// Key format: "font|text", value: width in pixels
const textWidthCache = new Map<string, number>();
const TEXT_WIDTH_CACHE_MAX_SIZE = 500;

function getCachedTextWidth(ctx: CanvasContext, text: string, font: string): number {
  const cacheKey = `${font}|${text}`;
  const cached = textWidthCache.get(cacheKey);
  if (cached !== undefined) {
    return cached;
  }

  // Prune cache if too large
  if (textWidthCache.size >= TEXT_WIDTH_CACHE_MAX_SIZE) {
    // Delete oldest entries (first 100)
    const keys = Array.from(textWidthCache.keys()).slice(0, 100);
    for (const key of keys) {
      textWidthCache.delete(key);
    }
  }

  // Ensure font is set before measuring
  if (ctx.font !== font) {
    ctx.font = font;
  }
  const width = ctx.measureText(text).width;
  textWidthCache.set(cacheKey, width);
  return width;
}

const isFillMarker = (line: ExecutionLineRenderData): boolean => line.markerShape === 'caret' && !!line.fill;

export class TealchartRenderer {
  private ctx: CanvasContext;
  private options: RenderOptions;
  private margins: ChartMargins;
  private readonly scriptDrawingRenderers = new Map<string, TealScriptDrawingRenderer>();
  private jailbreakManager: JailbreakIndicatorManager | null = null;
  /** Hover targets, replaced on every content draw. */
  private placedFillMarkers: PlacedFillMarker[] = [];
  private readonly priceLineAxisTagWidthCache = new PriceAxisTagWidthCache();
  private readonly indicatorOutputAxisTagWidthCache = new PriceAxisTagWidthCache();
  private valueAxisCommonLabelWidth = 0;
  private valueAxisPaneLabelWidths = new Map<string, number>();

  private externalProjection?: ExternalOverlayProjection;
  private secondsIntervalMs?: number;
  private useUtcDates = false;

  constructor(ctx: CanvasContext, options: Partial<RenderOptions> = {}, margins: Partial<ChartMargins> = {}) {
    this.ctx = ctx;
    this.options = { ...DEFAULT_RENDER_OPTIONS, ...options };
    this.margins = { ...DEFAULT_MARGINS, ...margins };
  }

  /**
   * Set the jailbreak indicator manager for custom indicator rendering.
   * If null, no custom indicators are drawn.
   */
  setJailbreakManager(manager: JailbreakIndicatorManager | null): void {
    this.jailbreakManager = manager;
  }

  /**
   * Get the jailbreak indicator manager (if set).
   */
  getJailbreakManager(): JailbreakIndicatorManager | null {
    return this.jailbreakManager;
  }

  /**
   * Update options (e.g., on theme change)
   */
  setOptions(options: Partial<RenderOptions>): void {
    this.options = { ...this.options, ...options };
    // Update margins if provided in options
    if (options.margins) {
      this.margins = { ...DEFAULT_MARGINS, ...options.margins };
    }
  }

  /**
   * Get current render options (for external validation)
   */
  getOptions(): RenderOptions & { margins: ChartMargins } {
    return { ...this.options, margins: this.margins };
  }

  /**
   * Get the configured font family string for canvas ctx.font usage.
   * Falls back to 'sans-serif' if not set (canvas requires a concrete font, not 'inherit').
   */
  get font(): string {
    const fontFamily = this.options.fontFamily?.trim();
    if (!fontFamily || fontFamily === 'inherit' || fontFamily.includes('var(')) {
      return 'sans-serif';
    }
    return fontFamily;
  }

  private getDrawingCoordinateResolvers(): DrawingCoordinateResolvers {
    return {
      timeToX: (time, viewport, chartWidth) => this.timeToX(time, viewport, chartWidth),
      valueToY: (value, pane) => this.valueToY(value, pane),
      ...(this.externalProjection ? { barIndexToX: this.externalProjection.barIndexToX } : {}),
      slotMs: this.secondsIntervalMs,
    };
  }

  private priceLineAxisTagWidthCacheKey(line: PriceAxisTagWidthCacheKeySource): string {
    return `${line.targetPaneId ?? 'main'}:${resolvePriceLineAxisTagDomain(line)}:${line.id}`;
  }

  private measureGrowOnlyPriceLineAxisLabelWidth(line: PriceLine, font: string): number {
    return this.priceLineAxisTagWidthCache.resolve(
      this.priceLineAxisTagWidthCacheKey(line),
      measurePriceLineAxisLabelWidth(this.ctx, line, font),
    );
  }

  /**
   * Grow a line's axis tag to fit text the line does not carry yet - the price
   * under a finger mid-drag. It goes through the same cache the render pass
   * reads, so the tag the drag settles into is never narrower than the widest
   * price it passed through.
   */
  growPriceLineAxisLabelWidth(line: PriceAxisTagWidthCacheKeySource, text: string): number {
    const width = Math.ceil(
      getCachedTextWidth(this.ctx, text, getWebPriceLineAxisTagFont(line, this.font)) +
        getWebPriceLineAxisTagPaddingX(line) * 2 +
        PRICE_AXIS_LABEL_TEXT_MEASUREMENT_SLACK_X,
    );
    return this.priceLineAxisTagWidthCache.resolve(this.priceLineAxisTagWidthCacheKey(line), width);
  }

  /**
   * Convert legacy PaneLayout to UnifiedPaneLayout
   */
  private convertToUnifiedLayout(paneLayout?: PaneLayout): UnifiedPaneLayout {
    const timeAxisHeight = TIME_AXIS_HEIGHT;

    if (!paneLayout) {
      // Default: main pane takes all space
      return {
        panes: [
          {
            id: 'main',
            type: 'main',
            heightRatio: 1.0,
            yMin: 0,
            yMax: 0,
            fixedRange: false,
          },
        ],
        timeAxisHeight,
      };
    }

    const panes: ChartPane[] = [];

    // Main pane - combines mainPaneHeight and volumePaneHeight since volume is now overlay
    const mainRatio = paneLayout.mainPaneHeight + paneLayout.volumePaneHeight;
    panes.push({
      id: 'main',
      type: 'main',
      heightRatio: mainRatio,
      yMin: 0,
      yMax: 0,
      fixedRange: false,
    });

    // Indicator panes
    for (const indicatorPane of paneLayout.indicatorPanes) {
      panes.push({
        id: indicatorPane.id,
        type: 'indicator',
        heightRatio: indicatorPane.heightRatio,
        yMin: indicatorPane.yMin,
        yMax: indicatorPane.yMax,
        fixedRange: indicatorPane.fixedRange,
        indicatorIds: indicatorPane.indicatorIds,
      });
    }

    return { panes, timeAxisHeight };
  }

  /**
   * Unified render entry point - renders all panes using the unified pane system
   * This is the preferred method for new code.
   */
  renderWithLayout(
    bars: Bar[],
    viewport: Viewport,
    layout: UnifiedPaneLayout,
    priceLines?: PriceLine[],
    plots?: PlotOutput[],
    indicatorPaneInfo?: Record<string, IndicatorPaneInfo>,
    crosshair?: CrosshairState,
    plotStyleOverrides?: Map<string, PlotStyleOverride>,
    precomputedPriceLineBounds?: PriceLineLabelBounds[],
    executionLines?: ExecutionLineRenderData[],
    drawings?: DrawingOutput[],
    passOptions?: TealchartRenderPassOptions,
  ): void {
    this.renderWithLayoutPasses({
      bars,
      viewport,
      layout,
      priceLines,
      plots,
      indicatorPaneInfo,
      crosshair,
      plotStyleOverrides,
      precomputedPriceLineBounds,
      executionLines,
      drawings,
      passes: TEALCHART_RENDER_PASSES,
      passOptions,
    });
  }

  renderSeriesOnContext(
    context: CanvasContext,
    bars: Bar[],
    viewport: Viewport,
    layout: UnifiedPaneLayout,
    plots?: PlotOutput[],
  ): void {
    if (this.jailbreakManager?.hasSettingEnabled('hideCandles')) return;
    const pane = this.computePanesLayout(layout, this.options.height).find((candidate) => candidate.type === 'main');
    if (!pane || pane.height <= 0 || bars.length === 0) return;
    pane.yMin = viewport.priceMin;
    pane.yMax = viewport.priceMax;
    const previousContext = this.ctx;
    context.save();
    try {
      context.beginPath();
      context.rect(
        this.margins.left,
        pane.top,
        this.options.width - this.margins.left - this.margins.right,
        pane.height,
      );
      context.clip();
      this.ctx = context;
      this.drawCandlesInPane(bars, viewport, pane, plots);
    } finally {
      this.ctx = previousContext;
      context.restore();
    }
  }

  /** The pixels one candle takes on the time axis: its body and the gap beside it. */
  candleSlotWidth(bars: Bar[], viewport: Viewport): number {
    return this.getSlotWidth(bars, viewport, this.getTimeContentWidth());
  }

  /**
   * Whether a candle's column is under the point, where `renderSeriesOnContext` paints it. With
   * `fillSlot` the column also covers the gap beside the body, once candles are wide enough to aim at.
   */
  isCandleAtPoint(
    bars: Bar[],
    viewport: Viewport,
    layout: UnifiedPaneLayout,
    x: number,
    y: number,
    fillSlot = false,
  ): boolean {
    if (this.jailbreakManager?.hasSettingEnabled('hideCandles')) return false;
    const pane = this.computePanesLayout(layout, this.options.height).find((candidate) => candidate.type === 'main');
    if (!pane || pane.height <= 0 || bars.length === 0) return false;
    if (x < this.margins.left || x >= this.options.width - this.margins.right) return false;
    if (y < pane.top || y >= pane.top + pane.height) return false;
    pane.yMin = viewport.priceMin;
    pane.yMax = viewport.priceMax;
    const slotWidth = this.candleSlotWidth(bars, viewport);
    // Slots overlap by a hair, or rounding leaves a point on the seam between two in neither.
    const bodyWidth =
      fillSlot && slotWidth >= CANDLE_TARGET_MIN_SPACING ? slotWidth + 0.01 : this.candleBodyWidth(bars, viewport);
    // Bars are sorted by time and x rises with it, so only the columns near x are tested: hover
    // asks this every frame (TEAL-752). The pixel of margin keeps the edge to `isPointOnCandle`.
    const reach = bodyWidth / 2 + 1;
    let index = lowerBoundBarCentre(bars, x - reach, (time) => this.barCentreX(time, viewport));
    for (; index < bars.length; index += 1) {
      const bar = bars[index];
      const centerX = this.barCentreX(bar.time, viewport);
      if (centerX > x + reach) return false;
      if (bar.time < viewport.startTime || bar.time > viewport.endTime) continue;
      const lowY = this.valueToY(bar.low, pane);
      if (isPointOnCandle(x, y, { centerX, bodyWidth, highY: this.valueToY(bar.high, pane), lowY })) return true;
    }
    return false;
  }

  renderWithLayoutPasses({
    bars,
    viewport,
    layout,
    priceLines,
    plots,
    indicatorPaneInfo,
    crosshair,
    plotStyleOverrides,
    precomputedPriceLineBounds,
    executionLines,
    drawings,
    passes,
    passOptions,
  }: TealchartRenderPassInput): void {
    const frame = this.prepareRenderFrame({
      bars,
      viewport,
      layout,
      priceLines,
      plots,
      indicatorPaneInfo,
      crosshair,
      plotStyleOverrides,
      precomputedPriceLineBounds,
      executionLines,
      drawings,
    });
    this.renderPreparedWithLayoutPasses(frame, passes, passOptions);
  }

  renderPreparedWithLayoutPasses(
    frame: TealchartPreparedRenderFrame,
    passes: readonly TealchartRenderPass[],
    passOptions?: TealchartRenderPassOptions,
  ): void {
    const { ctx, options } = this;
    const { width, height, devicePixelRatio } = options;
    const passSet = new Set(passes);

    ctx.save();
    ctx.scale(devicePixelRatio, devicePixelRatio);
    if (passSet.has('background')) {
      ctx.fillStyle = options.backgroundColor;
      ctx.fillRect(0, 0, width, height);
    }

    if (frame.bars.length === 0) {
      this.scriptDrawingRenderers.clear();
      this.placedFillMarkers = [];
      if (passSet.has('background')) {
        this.drawNoDataMessage();
      }
      ctx.restore();
      return;
    }

    // Pass all bars to renderUnifiedPanes - filtering happens inside each render function
    // Note: We render even if no bars are visible (scrolled off screen) - only show "no data" when bars.length === 0
    // This is critical for indicators where plot.values is indexed to the full bars array
    this.renderPreparedFramePasses(frame, passSet, passOptions);

    ctx.restore();
  }

  /**
   * Main render entry point (legacy)
   * @deprecated Use renderWithLayout() for unified pane rendering
   */
  render(bars: Bar[], viewport: Viewport, priceLines?: PriceLine[], paneLayout?: PaneLayout): void {
    const { ctx, options } = this;
    const { width, height, devicePixelRatio } = options;

    // Clear canvas
    ctx.save();
    ctx.scale(devicePixelRatio, devicePixelRatio);
    ctx.fillStyle = options.backgroundColor;
    ctx.fillRect(0, 0, width, height);

    if (bars.length === 0) {
      this.drawNoDataMessage();
      ctx.restore();
      return;
    }

    // Filter bars within viewport
    // Note: We render even if no bars are visible (scrolled off screen) - only show "no data" when bars.length === 0
    const visibleBars = bars.filter((bar) => bar.time >= viewport.startTime && bar.time <= viewport.endTime);

    // Calculate price line label bounds with conflict resolution
    const labelBounds = priceLines ? this.calculatePriceLineLabelBounds(priceLines, viewport) : [];

    // Draw components - candles first, then volume on top
    this.drawGrid(viewport, paneLayout);
    this.drawCandles(visibleBars, viewport, paneLayout);
    if (options.showVolume) {
      this.drawVolume(visibleBars, viewport, paneLayout);
    }
    this.drawPriceAxis(viewport, labelBounds, paneLayout);
    this.drawTimeAxis(viewport);

    // Draw price lines on top
    if (labelBounds.length > 0) {
      this.drawPriceLines(labelBounds, viewport);
    }

    ctx.restore();
  }

  /**
   * Draw grid lines
   */
  private drawGrid(viewport: Viewport, paneLayout?: PaneLayout): void {
    const { ctx, options, margins } = this;
    const chartWidth = options.width - margins.left - margins.right;
    // Extended width for horizontal lines that go under price axis
    const extendedWidth = options.width - margins.left;
    const chartHeight = options.height - margins.top - margins.bottom;

    // Use pane layout if available, otherwise fall back to default ratios
    const mainPaneRatio = paneLayout?.mainPaneHeight ?? 1 - (options.showVolume ? options.volumeHeight : 0);
    const priceHeight = chartHeight * mainPaneRatio;

    ctx.strokeStyle = options.gridColor;
    ctx.lineWidth = 1;

    // Horizontal grid lines (price levels) - extend under price axis for transparency
    const priceMarkers = this.generatePriceMarkers(viewport, priceHeight);
    for (const price of priceMarkers) {
      const y = this.priceToY(price, viewport, priceHeight);
      ctx.beginPath();
      ctx.moveTo(margins.left, y);
      ctx.lineTo(margins.left + extendedWidth, y);
      ctx.stroke();
    }

    // Vertical grid lines (time intervals) - based on available width
    const timeMarkers = this.generateTimeMarkers(viewport, chartWidth);
    for (const { time } of timeMarkers) {
      const x = this.timeToX(time, viewport, chartWidth);
      ctx.beginPath();
      ctx.moveTo(x, margins.top);
      ctx.lineTo(x, margins.top + chartHeight);
      ctx.stroke();
    }
  }

  /**
   * Draw candlesticks
   */
  private drawCandles(bars: Bar[], viewport: Viewport, paneLayout?: PaneLayout): void {
    const { ctx, options, margins } = this;
    // Use extended width that goes under the price axis for transparency effect
    const chartWidth = options.width - margins.left;
    const chartHeight = options.height - margins.top - margins.bottom;

    // Use pane layout if available, otherwise fall back to default ratios
    // With pane layout, mainPaneHeight is already the ratio for price area
    // Without pane layout, we subtract volume height
    let priceHeight: number;
    if (paneLayout) {
      priceHeight = chartHeight * paneLayout.mainPaneHeight;
    } else {
      const volumeHeight = options.showVolume ? chartHeight * options.volumeHeight : 0;
      priceHeight = chartHeight - volumeHeight;
    }

    // Calculate candle width based on actual time interval between bars
    // This ensures candles don't overlap regardless of viewport padding
    const viewportTimeRange = viewport.endTime - viewport.startTime;
    const barInterval = this.barIntervalMs(bars, viewportTimeRange);

    // Convert time interval to pixel width
    const pixelsPerMs = chartWidth / viewportTimeRange;
    const slotWidth = this.externalProjection?.barSpacingPx ?? barInterval * pixelsPerMs;
    const spacingRatio = 0.2; // 20% spacing, 80% candle
    const candleWidth = Math.max(options.minCandleWidth, slotWidth * (1 - spacingRatio));

    bars.forEach((bar) => {
      const x = this.timeToX(bar.time, viewport, chartWidth);
      const isUp = bar.close >= bar.open;
      const color = isUp ? options.upColor : options.downColor;

      // Wick (high-low line)
      const highY = this.priceToY(bar.high, viewport, priceHeight);
      const lowY = this.priceToY(bar.low, viewport, priceHeight);

      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, highY);
      ctx.lineTo(x, lowY);
      ctx.stroke();

      // Body (open-close rectangle)
      const openY = this.priceToY(bar.open, viewport, priceHeight);
      const closeY = this.priceToY(bar.close, viewport, priceHeight);
      const bodyTop = Math.min(openY, closeY);
      const bodyHeight = Math.max(1, Math.abs(closeY - openY));

      ctx.fillStyle = color;
      ctx.fillRect(x - candleWidth / 2, bodyTop, candleWidth, bodyHeight);
    });
  }

  /**
   * Draw volume bars
   */
  private drawVolume(bars: Bar[], viewport: Viewport, paneLayout?: PaneLayout): void {
    const { ctx, options, margins } = this;
    // Use extended width that goes under the price axis for transparency effect
    const chartWidth = options.width - margins.left;
    const chartHeight = options.height - margins.top - margins.bottom;

    // Use pane layout if available
    // With pane layout, volume pane is positioned after the main pane
    let volumeHeight: number;
    let volumeTop: number;
    if (paneLayout) {
      const mainPaneHeight = chartHeight * paneLayout.mainPaneHeight;
      volumeHeight = chartHeight * paneLayout.volumePaneHeight;
      volumeTop = margins.top + mainPaneHeight;
    } else {
      volumeHeight = chartHeight * options.volumeHeight;
      volumeTop = margins.top + chartHeight - volumeHeight;
    }

    // Find max volume for scaling
    const maxVolume = Math.max(...bars.map((b) => b.volume));
    if (maxVolume === 0) return;

    // Calculate bar width based on actual time interval (same as candles)
    const viewportTimeRange = viewport.endTime - viewport.startTime;
    const barInterval = this.barIntervalMs(bars, viewportTimeRange);

    const pixelsPerMs = chartWidth / viewportTimeRange;
    const slotWidth = this.externalProjection?.barSpacingPx ?? barInterval * pixelsPerMs;
    const spacingRatio = 0.2; // 20% spacing, 80% bar
    const barWidth = Math.max(options.minCandleWidth, slotWidth * (1 - spacingRatio));

    bars.forEach((bar) => {
      const x = this.timeToX(bar.time, viewport, chartWidth);
      const isUp = bar.close >= bar.open;
      const color = isUp ? options.upColor : options.downColor;
      const barHeight = (bar.volume / maxVolume) * volumeHeight * 0.8;

      ctx.fillStyle = color;
      ctx.globalAlpha = 0.7;
      ctx.fillRect(x - barWidth / 2, volumeTop + volumeHeight - barHeight, barWidth, barHeight);
      ctx.globalAlpha = 1;
    });
  }

  /**
   * Draw price axis on the right
   */
  private drawPriceAxis(viewport: Viewport, priceLineBounds: PriceLineLabelBounds[], paneLayout?: PaneLayout): void {
    const { ctx, options, margins } = this;
    const chartHeight = options.height - margins.top - margins.bottom;

    // Use pane layout if available
    let priceHeight: number;
    if (paneLayout) {
      priceHeight = chartHeight * paneLayout.mainPaneHeight;
    } else {
      const volumeHeight = options.showVolume ? chartHeight * options.volumeHeight : 0;
      priceHeight = chartHeight - volumeHeight;
    }

    // Price axis labels should align with the price area (not volume area)
    // Use priceHeight to match priceToY() calculation
    const priceMarkers = this.generatePriceMarkers(viewport, priceHeight);

    // Use market precision if available, otherwise fall back to range-based calculation
    let decimals: number;
    if (options.pricePrecision && options.pricePrecision > 0) {
      decimals = getDecimalPlacesFromPrecision(options.pricePrecision);
    } else {
      const priceRange = viewport.priceMax - viewport.priceMin;
      decimals = this.getDecimalPlaces(priceRange / Math.max(priceMarkers.length, 1));
    }

    ctx.fillStyle = options.textColor;
    ctx.font = `11px ${this.font}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    // Draw price markers, skipping those that would overlap with price line labels
    const formatter = getNumberFormatter(decimals);
    const labelRightEdge = options.width - 4; // 4px padding from right edge
    // Bottom safe zone - don't draw price labels that would overlap with time axis
    const bottomSafeZone = options.height - margins.bottom;

    for (const price of priceMarkers) {
      // Map price to Y using same calculation as priceToY()
      // priceMax → margins.top, priceMin → margins.top + priceHeight
      const y = this.priceToY(price, viewport, priceHeight);

      // Skip labels above the top bar (safe zone)
      if (y < margins.top) {
        continue;
      }

      // Skip labels that would overlap with time axis (bottom safe zone)
      if (y > bottomSafeZone - 8) {
        continue;
      }

      // Check if this label would overlap with any price line label
      const wouldOverlap = priceLineBounds.some((bound) => {
        const labelTop = bound.adjustedY - bound.height / 2;
        const labelBottom = bound.adjustedY + bound.height / 2;
        // Add some padding (8px) around the price axis label
        return y >= labelTop - 8 && y <= labelBottom + 8;
      });

      if (wouldOverlap) {
        continue;
      }

      const label = formatter.format(price);
      ctx.fillText(label, labelRightEdge, y);
    }
  }

  /**
   * Draw time axis on the bottom
   */
  private drawTimeAxis(viewport: Viewport, timeAxisOverscanPx = 0): void {
    const { ctx, options, margins } = this;
    // Use full width minus left margin so time labels extend under price axis (like TradingView)
    const chartWidth = options.width - margins.left;
    if (chartWidth <= 0) return;
    const overscanPx = Math.max(0, timeAxisOverscanPx);
    const timePerPixel = (viewport.endTime - viewport.startTime) / chartWidth;
    const markerViewport = {
      ...viewport,
      startTime: viewport.startTime - timePerPixel * overscanPx,
      endTime: viewport.endTime + timePerPixel * overscanPx,
    };
    const axisY = options.height - margins.bottom / 2;

    const timeMarkers = this.generateTimeMarkers(markerViewport, chartWidth + overscanPx * 2);

    ctx.fillStyle = options.textColor;
    ctx.font = `11px ${this.font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const { time, startsPeriod, step } of timeMarkers) {
      const x = this.timeToX(time, viewport, chartWidth);
      if (x < margins.left - overscanPx || x > options.width + overscanPx) continue;
      const label = this.formatTimeLabel(time, step, startsPeriod);
      // No label rather than part of one. The settings button fills the corner, a square as high as the axis.
      const halfWidth = ctx.measureText(label).width / 2;
      if (x - halfWidth < -overscanPx || x + halfWidth > options.width - margins.bottom + overscanPx) continue;
      ctx.fillText(label, x, axisY);
    }
  }

  /**
   * Draw "No Data" message
   */
  private drawNoDataMessage(): void {
    const { ctx, options } = this;
    ctx.fillStyle = options.textColor;
    ctx.font = `14px ${this.font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('No data available', options.width / 2, options.height / 2);
  }

  /**
   * Calculate price line label bounds with conflict resolution
   * Returns labels with adjusted Y positions to prevent overlap
   */
  private calculatePriceLineLabelBounds(priceLines: PriceLine[], viewport: Viewport): PriceLineLabelBounds[] {
    const { options, margins } = this;
    const chartHeight = options.height - margins.top - margins.bottom;
    const volumeHeight = options.showVolume ? chartHeight * options.volumeHeight : 0;
    const priceHeight = chartHeight - volumeHeight;

    // Calculate initial bounds for each label
    const bounds: PriceLineLabelBounds[] = priceLines.map((line) => {
      const labelFont = getWebPriceLineAxisTagFont(line, this.font);
      const originalY = this.priceToY(line.price, viewport, priceHeight);
      // Check for secondary text or countdown (countdown renders as secondary text)
      const hasSecondaryText = line.label.secondaryText || line.countdownToTime;
      const width = this.measureGrowOnlyPriceLineAxisLabelWidth(line, labelFont);
      const height = getWebPriceLineAxisTagHeight(line, hasSecondaryText);

      return {
        lineId: line.id,
        price: line.price,
        originalY,
        adjustedY: originalY,
        width,
        height,
        color: line.color,
        label: line.label,
        lineStyle: line.lineStyle,
        // Extended fields for unified line system
        type: line.type,
        chartLabel: line.chartLabel,
        lineLength: line.lineLength,
        lineLengthUnit: line.lineLengthUnit,
        extendLeft: line.extendLeft,
        lineWidth: line.lineWidth,
        floatingLabel: line.floatingLabel,
        priority: line.priority,
        fixed: line.id === 'last-trade',
        renderLineOnCanvas: line.renderLineOnCanvas,
        countdownToTime: line.countdownToTime,
        countdownThenTime: line.countdownThenTime,
        draggable: line.draggable,
        bracketsEditable: line.bracketsEditable,
        bracketOf: line.bracketOf,
        actionState: line.actionState,
        targetPaneId: line.targetPaneId,
        // Trading object identity for OEMS callbacks
        orderId: line.orderId,
        positionId: line.positionId,
        partialEnabled: line.partialEnabled,
        positionData: line.positionData,
      };
    });

    // Separate floating labels (they don't participate in collision detection)
    const floatingBounds = bounds.filter((b) => b.floatingLabel);
    const staticBounds = bounds.filter((b) => !b.floatingLabel);

    // Resolve collisions using cluster-based stacking (gap-free by construction)
    resolveLabelCollisionsWithinBounds(staticBounds, margins.top, options.height - margins.bottom);

    // Sort by Y position for consistent rendering order
    staticBounds.sort((a, b) => a.adjustedY - b.adjustedY);

    // Merge back: static bounds first, floating bounds last (so they render on top)
    const allBounds = [...staticBounds, ...floatingBounds];

    // Filter out labels that are completely off the visible area
    // Top: below top bar (margins.top) - labels should not render in the top bar area
    // Bottom: just above time axis (can go into volume area but not time axis)
    const visibleTop = margins.top;
    const visibleBottom = options.height - margins.bottom;

    // Floating labels bypass collision, so keep only those inside the visible bounds here.
    for (const bound of floatingBounds) {
      const labelTop = bound.adjustedY - bound.height / 2;
      const labelBottom = bound.adjustedY + bound.height / 2;

      // Clamp to stay below top bar
      if (labelTop < visibleTop) {
        bound.adjustedY = visibleTop + bound.height / 2;
      }
      // Clamp to stay above time axis
      if (labelBottom > visibleBottom) {
        bound.adjustedY = visibleBottom - bound.height / 2;
      }
    }

    return allBounds
      .filter((b) => {
        // Hide if line is completely outside visible area
        return b.originalY >= visibleTop && b.originalY <= visibleBottom;
      })
      .map((b) => {
        return {
          ...b,
          isOffScreen: false, // If we got here, it's on screen
        };
      });
  }

  /**
   * Draw price lines with their labels
   * Handles different line types: 'price' (default), 'order', 'position', 'liquidation'
   */
  private drawPriceLines(bounds: PriceLineLabelBounds[], viewport: Viewport): void {
    const { options, margins } = this;
    const chartHeight = options.height - margins.top - margins.bottom;
    const volumeHeight = options.showVolume ? chartHeight * options.volumeHeight : 0;
    const priceHeight = chartHeight - volumeHeight;

    for (const bound of bounds) {
      if (bound.axisTagOverflowCount !== undefined) continue;
      const lineType = bound.type || 'price';

      if (lineType === 'price') {
        // Simple price line (last price, countdown timer, etc.)
        this.drawSimplePriceLine(bound, viewport, priceHeight);
      } else if (lineType === 'order' || lineType === 'position') {
        // Direct canvas renderers have no Konva picker; retain each price label.
        this.drawSimplePriceLine(bound, viewport, priceHeight);
      } else {
        // Liquidation or other trading lines with chart label
        this.drawTradingLine2(bound, viewport, priceHeight);
      }
    }
  }

  /**
   * Draw a simple price line (type: 'price') with price axis label
   */
  private drawSimplePriceLine(bound: PriceLineLabelBounds, viewport: Viewport, priceHeight: number): void {
    const { ctx, options, margins } = this;

    const rawLineY = this.priceToY(bound.price, viewport, priceHeight);
    const color = bound.color;
    const labelCenterY = bound.adjustedY;

    // Clamp lineY: can go to top (0) and into volume area, but not below time axis
    const lineY = Math.max(0, Math.min(options.height - margins.bottom, rawLineY));

    // Keep tag boxes content-sized, but align them to the left edge of the axis lane.
    const labelX = options.width - margins.right;
    const labelY = labelCenterY - bound.height / 2;

    // Draw horizontal line - stop before label with gap (always draw, clamped to visible area)
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = bound.lineWidth || 1;
    if (bound.lineStyle === 'dashed') {
      ctx.setLineDash([4, 4]);
    } else if (bound.lineStyle === 'dotted') {
      ctx.setLineDash(TRADE_LINE_DOTTED_DASH_PATTERN);
    }
    ctx.beginPath();
    ctx.moveTo(margins.left, lineY);
    ctx.lineTo(labelX - PRICE_AXIS_RIGHT_PADDING, lineY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // For lines with renderLineOnCanvas, skip connector and label
    // (Konva handles these for collision resolution with order/position labels)
    if (bound.renderLineOnCanvas || bound.axisTagHidden) {
      return;
    }

    // Draw label border with rounded corners. Unfilled keeps the dark backing
    // rather than going transparent, so the grid cannot read through the tag.
    const tagStyle = resolvePriceAxisTagStyle({ type: bound.type, label: bound.label, color });
    ctx.fillStyle = tagStyle.backgroundColor;
    ctx.beginPath();
    ctx.roundRect(labelX, labelY, bound.width, bound.height, 2);
    ctx.fill();
    ctx.strokeStyle = tagStyle.borderColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(labelX, labelY, bound.width, bound.height, 2);
    ctx.stroke();

    // Draw text
    ctx.fillStyle = tagStyle.textColor;
    ctx.font = getWebPriceLineAxisTagFont(bound, this.font);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const secondaryText = bound.countdownToTime
      ? formatCountdown(countdownTargetMs(bound.countdownToTime, bound.countdownThenTime, Date.now()))
      : bound.label.secondaryText;
    const labelTextX = labelX + bound.width / 2;

    if (secondaryText) {
      // Two lines of text with minimal padding
      ctx.fillText(bound.label.primaryText, labelTextX, labelY + 7);
      ctx.fillText(secondaryText, labelTextX, labelY + 19);
    } else {
      ctx.fillText(bound.label.primaryText, labelTextX, labelCenterY);
    }
  }

  /**
   * Draw a trading line (order/position/liquidation) with chart label and price axis label
   */
  private drawTradingLine2(bound: PriceLineLabelBounds, viewport: Viewport, priceHeight: number): void {
    const { ctx, options, margins } = this;

    const rawLineY = this.priceToY(bound.price, viewport, priceHeight);
    const color = bound.color;
    const lineWidth = bound.lineWidth || 1;
    const lineLength = bound.lineLength ?? 100;
    const lineLengthUnit = bound.lineLengthUnit ?? 'percentage';
    const extendLeft = bound.extendLeft ?? true;
    const labelCenterY = bound.adjustedY;

    // Clamp lineY: can go to top (0) and into volume area, but not below time axis
    const lineY = Math.max(0, Math.min(options.height - margins.bottom, rawLineY));

    // Calculate chart label dimensions if present
    const chartLabel = bound.chartLabel;
    let chartLabelWidth = 0;
    const lineStartX = getTradingLineMinX(margins, options.chartLabelMinX);
    let chartLabelX = lineStartX;
    const labelHeight = 16;

    if (chartLabel && chartLabel.segments.length > 0) {
      ctx.font = `11px ${this.font}`;

      // Calculate total width of chart label (no gaps between segments)
      for (const segment of chartLabel.segments) {
        const text = segment.textShort || segment.text;
        chartLabelWidth += ctx.measureText(text).width + 8; // padding only, no gap
      }
      for (const _button of chartLabel.buttons || []) {
        chartLabelWidth += 16; // button width, no gap
      }

      // Calculate chart label X position based on lineLength
      // lineLength=100 means line extends full width, label at LEFT edge
      // lineLength=0 means no line extension, label at RIGHT edge (near price axis)
      const maxLabelX = options.width - margins.right - chartLabelWidth;
      const minLabelX = lineStartX;
      chartLabelX =
        lineLengthUnit === 'pixel'
          ? maxLabelX - Math.max(0, lineLength)
          : minLabelX + ((maxLabelX - minLabelX) * (100 - lineLength)) / 100;
      chartLabelX = Math.max(minLabelX, Math.min(maxLabelX, chartLabelX));
    }

    // Set line style
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    if (bound.lineStyle === 'dashed') {
      ctx.setLineDash([4, 4]);
    } else if (bound.lineStyle === 'dotted') {
      ctx.setLineDash(TRADE_LINE_DOTTED_DASH_PATTERN);
    }

    // Draw line from left margin to chart label (if chartLabel exists)
    if (chartLabel && chartLabel.segments.length > 0) {
      const lineEndX = chartLabelX - 4;
      if (extendLeft && lineEndX > lineStartX) {
        ctx.beginPath();
        ctx.moveTo(lineStartX, lineY);
        ctx.lineTo(lineEndX, lineY);
        ctx.stroke();
      }
    } else {
      // No chart label - draw line all the way to price axis label
      const priceAxisLabelX = options.width - margins.right;
      ctx.beginPath();
      ctx.moveTo(lineStartX, lineY);
      ctx.lineTo(priceAxisLabelX, lineY);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();

    // Draw chart label if present
    if (chartLabel && chartLabel.segments.length > 0) {
      const chartLabelY = lineY - labelHeight / 2;
      let currentX = chartLabelX;

      // Calculate item counts for corner rounding
      const segmentCount = chartLabel.segments.length;
      const buttonCount = (chartLabel.buttons || []).length;

      // Draw segments with appropriate corner rounding
      chartLabel.segments.forEach((segment, index) => {
        const text = segment.textShort || segment.text;
        const textWidth = ctx.measureText(text).width + 8;
        const isFirst = index === 0;
        const isLast = index === segmentCount - 1 && buttonCount === 0;
        const corners = isFirst && isLast ? 'all' : isFirst ? 'left' : isLast ? 'right' : 'none';
        this.drawLabelBox(
          currentX,
          chartLabelY,
          textWidth,
          labelHeight,
          segment.backgroundColor,
          segment.borderColor,
          text,
          segment.textColor,
          corners,
        );
        currentX += textWidth; // No gap between segments
      });

      // Draw buttons with appropriate corner rounding (no gaps)
      const buttons = chartLabel.buttons || [];
      buttons.forEach((button, index) => {
        const isLastItem = index === buttonCount - 1;
        const corners: 'left' | 'right' | 'none' = isLastItem ? 'right' : 'none';
        if (button.type === 'cancel' || button.type === 'close') {
          this.drawCancelButton(
            currentX,
            chartLabelY,
            16,
            labelHeight,
            button.backgroundColor,
            button.borderColor,
            button.icon,
            button.iconColor,
            corners,
          );
        } else if (button.type === 'reverse') {
          this.drawIconButton(
            currentX,
            chartLabelY,
            16,
            labelHeight,
            button.backgroundColor,
            button.borderColor,
            button.icon,
            button.iconColor,
            corners,
          );
        }
        currentX += 16; // No gap between buttons
      });

      // Draw line from right side of chart label to price axis label
      const chartLabelRightX = currentX;
      const priceAxisLabelX = options.width - margins.right;
      if (chartLabelRightX < priceAxisLabelX) {
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = lineWidth;
        if (bound.lineStyle === 'dashed') {
          ctx.setLineDash([4, 4]);
        } else if (bound.lineStyle === 'dotted') {
          ctx.setLineDash(TRADE_LINE_DOTTED_DASH_PATTERN);
        }
        ctx.beginPath();
        ctx.moveTo(chartLabelRightX + 4, lineY);
        ctx.lineTo(priceAxisLabelX, lineY);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
    }

    // Draw price axis label.
    if (bound.axisTagHidden) return;
    const priceAxisLabelX = options.width - margins.right;
    const priceAxisLabelY = labelCenterY - bound.height / 2;

    // Draw price axis label with background (for trading lines)
    const bgColor = bound.label.backgroundColor || color;
    ctx.fillStyle = bgColor;
    ctx.beginPath();
    ctx.roundRect(priceAxisLabelX, priceAxisLabelY, bound.width, bound.height, 2);
    ctx.fill();

    // Draw border
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(priceAxisLabelX, priceAxisLabelY, bound.width, bound.height, 2);
    ctx.stroke();

    // Draw text
    const textColor = bound.label.textColor || '#ffffff';
    ctx.fillStyle = textColor;
    ctx.font = getWebPriceLineAxisTagFont(bound, this.font);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const priceAxisTextX = priceAxisLabelX + bound.width / 2;

    if (bound.label.secondaryText) {
      ctx.fillText(bound.label.primaryText, priceAxisTextX, priceAxisLabelY + 7);
      ctx.fillText(bound.label.secondaryText, priceAxisTextX, priceAxisLabelY + 19);
    } else {
      ctx.fillText(bound.label.primaryText, priceAxisTextX, labelCenterY);
    }
  }

  // =========================================================================
  // Order and Position Line Rendering
  // =========================================================================

  /**
   * Draw order lines (limit orders, stop losses, take profits)
   * TradingView-compatible rendering with TEALSTREET extensions
   */
  drawOrderLines(orderLines: OrderLineRenderData[], viewport: Viewport): void {
    if (orderLines.length === 0) return;

    const { ctx, options, margins } = this;
    const chartHeight = options.height - margins.top - margins.bottom;
    const volumeHeight = options.showVolume ? chartHeight * options.volumeHeight : 0;
    const priceHeight = chartHeight - volumeHeight;

    ctx.save();
    ctx.scale(options.devicePixelRatio, options.devicePixelRatio);

    for (const line of orderLines) {
      this.drawOrderLine(line, viewport, priceHeight);
    }

    ctx.restore();
  }

  /**
   * Draw a single order line with its label
   */
  private drawOrderLine(line: OrderLineRenderData, viewport: Viewport, priceHeight: number): void {
    const { ctx, options, margins } = this;

    // Calculate Y position
    const rawY = this.priceToY(line.price, viewport, priceHeight);
    // Clamp to visible area (can go to top, but not below time axis)
    const lineY = Math.max(0, Math.min(options.height - margins.bottom, rawY));

    // Check if line is outside visible price area (for future use)
    const _isOutsidePrice = line.price < viewport.priceMin || line.price > viewport.priceMax;

    // Calculate label dimensions
    ctx.font = `11px ${this.font}`;
    const text = line.textShort || line.text || '';
    const quantity = line.quantityShort || line.quantity || '';

    const textWidth = text ? ctx.measureText(text).width + 8 : 0;
    const quantityWidth = quantity ? ctx.measureText(quantity).width + 8 : 0;
    const cancelButtonWidth = line.cancellable ? 18 : 0;
    const labelHeight = 16;
    const totalLabelWidth = textWidth + quantityWidth + cancelButtonWidth + 4; // gaps

    // Label position based on lineLength percentage
    // lineLength=100 means line extends full width, label at LEFT edge
    // lineLength=0 means no line extension, label at RIGHT edge (near price axis)
    const maxLabelX = options.width - margins.right - totalLabelWidth; // rightmost position
    const lineStartX = getTradingLineMinX(margins, options.chartLabelMinX);
    const minLabelX = lineStartX; // leftmost position after overlaid chart chrome
    const labelX = minLabelX + ((maxLabelX - minLabelX) * (100 - line.lineLength)) / 100;
    const labelY = lineY - labelHeight / 2;

    // Draw horizontal line from left margin to label
    const lineEndX = labelX - 4;
    ctx.save();
    ctx.strokeStyle = line.lineColor;
    ctx.lineWidth = line.lineWidth;
    if (line.lineStyle === 1)
      ctx.setLineDash(TRADE_LINE_DOTTED_DASH_PATTERN); // dotted
    else if (line.lineStyle === 2)
      ctx.setLineDash([4, 4]); // dashed
    else if (line.lineStyle === 4) ctx.setLineDash([6, 3]); // long dashed
    ctx.beginPath();
    if (line.extendLeft && lineEndX > lineStartX) {
      ctx.moveTo(lineStartX, lineY);
      ctx.lineTo(lineEndX, lineY);
    } else if (!line.extendLeft) {
      ctx.moveTo(lineEndX, lineY);
      ctx.lineTo(options.width - margins.right, lineY);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Skip label rendering if completely outside visible area
    if (labelY + labelHeight < 0 || labelY > options.height - margins.bottom) {
      return;
    }

    // Draw label boxes
    let currentX = labelX;

    // Text box (order type: Limit, Stop, etc.)
    if (text) {
      this.drawLabelBox(
        currentX,
        labelY,
        textWidth,
        labelHeight,
        line.bodyBackgroundColor,
        line.bodyBorderColor,
        text,
        line.bodyTextColor,
      );
      currentX += textWidth + 2;
    }

    // Quantity box
    if (quantity) {
      this.drawLabelBox(
        currentX,
        labelY,
        quantityWidth,
        labelHeight,
        line.quantityBackgroundColor,
        line.quantityBorderColor,
        quantity,
        line.quantityTextColor,
      );
      currentX += quantityWidth + 2;
    }

    // Cancel button
    if (line.cancellable) {
      this.drawCancelButton(
        currentX,
        labelY,
        16,
        labelHeight,
        line.cancelButtonBackgroundColor,
        line.cancelButtonBorderColor,
        TRADE_LINE_ACTION_ICONS[resolveOrderLineButtonAction(line)],
        line.cancelButtonIconColor,
      );
      currentX += 16 + 2;
    }

    // Draw line from right side of label to price axis
    const labelRightX = currentX;
    const priceAxisX = options.width - margins.right;
    if (labelRightX < priceAxisX) {
      ctx.save();
      ctx.strokeStyle = line.lineColor;
      ctx.lineWidth = line.lineWidth;
      if (line.lineStyle === 1) ctx.setLineDash(TRADE_LINE_DOTTED_DASH_PATTERN);
      else if (line.lineStyle === 2) ctx.setLineDash([4, 4]);
      else if (line.lineStyle === 4) ctx.setLineDash([6, 3]);
      ctx.beginPath();
      ctx.moveTo(labelRightX + 4, lineY);
      ctx.lineTo(priceAxisX, lineY);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Draw price label in the price axis area
    this.drawTradingPriceLabel(
      lineY,
      line.price,
      line.lineColor,
      line.bodyBackgroundColor,
      line.bodyTextColor,
      viewport,
      priceHeight,
      'trade',
    );
  }

  /**
   * Draw position lines (open positions with entry price, PnL)
   * TradingView-compatible rendering with TEALSTREET extensions
   */
  drawPositionLines(positionLines: PositionLineRenderData[], viewport: Viewport): void {
    if (positionLines.length === 0) return;

    const { ctx, options, margins } = this;
    const chartHeight = options.height - margins.top - margins.bottom;
    const volumeHeight = options.showVolume ? chartHeight * options.volumeHeight : 0;
    const priceHeight = chartHeight - volumeHeight;

    ctx.save();
    ctx.scale(options.devicePixelRatio, options.devicePixelRatio);

    for (const line of positionLines) {
      this.drawPositionLine(line, viewport, priceHeight);
    }

    ctx.restore();
  }

  /**
   * Draw a single position line with its label
   */
  private drawPositionLine(line: PositionLineRenderData, viewport: Viewport, priceHeight: number): void {
    const { ctx, options, margins } = this;

    // Calculate Y position
    const rawY = this.priceToY(line.price, viewport, priceHeight);
    // Clamp to visible area
    const lineY = Math.max(0, Math.min(options.height - margins.bottom, rawY));

    // Calculate label dimensions
    ctx.font = `11px ${this.font}`;
    const text = line.textShort || line.text || '';
    const quantity = line.quantityShort || line.quantity || '';
    const pnl = line.pnlShort || line.pnl || '';

    // Calculate widths for each segment
    const textWidth = text ? ctx.measureText(text).width + 14 : 0;
    const pnlWidth = pnl ? ctx.measureText(pnl).width + 14 : 0;
    const quantityWidth = quantity ? ctx.measureText(quantity).width + 14 : 0;
    const reverseButtonWidth = line.reversible ? 18 : 0; // ↩ button (only if callback provided)
    const closeButtonWidth = line.closeable ? 18 : 0; // X button (only if callback provided)
    const labelHeight = 16;
    const totalLabelWidth = textWidth + pnlWidth + quantityWidth + reverseButtonWidth + closeButtonWidth + 8; // gaps

    // Label position based on lineLength percentage
    // lineLength=100 means line extends full width, label at LEFT edge
    // lineLength=0 means no line extension, label at RIGHT edge (near price axis)
    const maxLabelX = options.width - margins.right - totalLabelWidth; // rightmost position
    const lineStartX = getTradingLineMinX(margins, options.chartLabelMinX);
    const minLabelX = lineStartX; // leftmost position after overlaid chart chrome
    const labelX = minLabelX + ((maxLabelX - minLabelX) * (100 - line.lineLength)) / 100;
    const labelY = lineY - labelHeight / 2;

    // Draw horizontal line from left margin to label
    const lineEndX = labelX - 4;
    ctx.save();
    ctx.strokeStyle = line.lineColor;
    ctx.lineWidth = line.lineWidth;
    if (line.lineStyle === 1)
      ctx.setLineDash(TRADE_LINE_DOTTED_DASH_PATTERN); // dotted
    else if (line.lineStyle === 2)
      ctx.setLineDash([4, 4]); // dashed
    else if (line.lineStyle === 4) ctx.setLineDash([6, 3]); // long dashed
    ctx.beginPath();
    if (line.extendLeft && lineEndX > lineStartX) {
      ctx.moveTo(lineStartX, lineY);
      ctx.lineTo(lineEndX, lineY);
    } else if (!line.extendLeft) {
      ctx.moveTo(lineEndX, lineY);
      ctx.lineTo(options.width - margins.right, lineY);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Skip label rendering if completely outside visible area
    if (labelY + labelHeight < 0 || labelY > options.height - margins.bottom) {
      return;
    }

    // Determine PnL segment color based on profit state
    let pnlStateColor: string | undefined;
    if (line.profitState === 'positive') {
      pnlStateColor = options.upColor;
    } else if (line.profitState === 'negative') {
      pnlStateColor = options.downColor ?? DEFAULT_SELL_CANDLE_COLOR;
    }

    // Draw label boxes
    let currentX = labelX;

    // Text box (Long/Short)
    if (text) {
      this.drawLabelBox(
        currentX,
        labelY,
        textWidth,
        labelHeight,
        line.bodyBackgroundColor,
        line.bodyBorderColor,
        text,
        line.bodyTextColor,
      );
      currentX += textWidth + 2;
    }

    // PnL box (with colored text)
    if (pnl) {
      this.drawLabelBox(
        currentX,
        labelY,
        pnlWidth,
        labelHeight,
        pnlStateColor ?? line.lineColor,
        line.bodyBorderColor,
        pnl,
        pnlStateColor ? DEFAULT_TRADE_LINE_FILLED_SEGMENT_TEXT_COLOR : line.bodyTextColor,
      );
      currentX += pnlWidth + 2;
    }

    // Quantity box
    if (quantity) {
      this.drawLabelBox(
        currentX,
        labelY,
        quantityWidth,
        labelHeight,
        line.quantityBackgroundColor,
        line.quantityBorderColor,
        quantity,
        line.quantityTextColor,
      );
      currentX += quantityWidth + 2;
    }

    // Reverse button (↩) - only if onReverse callback was provided
    if (line.reversible) {
      this.drawIconButton(
        currentX,
        labelY,
        16,
        labelHeight,
        line.reverseButtonBackgroundColor,
        line.reverseButtonBorderColor,
        TRADE_LINE_ACTION_ICONS.reverse,
        line.reverseButtonIconColor,
      );
      currentX += reverseButtonWidth + 2;
    }

    // Close button (X) - only if onClose callback was provided
    if (line.closeable) {
      this.drawCancelButton(
        currentX,
        labelY,
        16,
        labelHeight,
        line.closeButtonBackgroundColor,
        line.closeButtonBorderColor,
        TRADE_LINE_ACTION_ICONS.close,
        line.closeButtonIconColor,
      );
      currentX += closeButtonWidth + 2;
    }

    // Draw line from right side of label to price axis
    const labelRightX = currentX;
    const priceAxisX = options.width - margins.right;
    if (labelRightX < priceAxisX) {
      ctx.save();
      ctx.strokeStyle = line.lineColor;
      ctx.lineWidth = line.lineWidth;
      if (line.lineStyle === 1) ctx.setLineDash(TRADE_LINE_DOTTED_DASH_PATTERN);
      else if (line.lineStyle === 2) ctx.setLineDash([4, 4]);
      else if (line.lineStyle === 4) ctx.setLineDash([6, 3]);
      ctx.beginPath();
      ctx.moveTo(labelRightX + 4, lineY);
      ctx.lineTo(priceAxisX, lineY);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Draw price label in the price axis area
    this.drawTradingPriceLabel(
      lineY,
      line.price,
      line.lineColor,
      line.bodyBackgroundColor,
      line.bodyTextColor,
      viewport,
      priceHeight,
      'trade',
    );
  }

  /**
   * Helper: Draw a price label in the price axis area for trading lines
   */
  private drawTradingPriceLabel(
    lineY: number,
    price: number,
    lineColor: string,
    backgroundColor: string,
    textColor: string,
    viewport: Viewport,
    _priceHeight: number,
    domain?: PriceAxisTagDomain,
  ): void {
    const { ctx, options, margins } = this;

    // Format price
    const priceText = this.formatPrice(price, viewport);
    const sizing = domain ? WEB_PRICE_AXIS_TAG_SIZING[domain] : WEB_PLOT_TRACK_PRICE_AXIS_TAG_SIZING;

    // Calculate label dimensions
    ctx.font = `${sizing.fontSize}px ${this.font}`;
    const textWidth = ctx.measureText(priceText).width;
    const labelWidth = textWidth + sizing.paddingX * 2;
    const labelHeight = sizing.height;

    // Position label in the price axis area
    const labelX = options.width - margins.right;
    const labelY = lineY - labelHeight / 2;

    // Clamp label to visible area
    const clampedLabelY = Math.max(margins.top, Math.min(options.height - margins.bottom - labelHeight, labelY));

    // Draw background
    ctx.fillStyle = backgroundColor;
    ctx.beginPath();
    ctx.roundRect(labelX, clampedLabelY, labelWidth, labelHeight, 2);
    ctx.fill();

    // Draw border
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(labelX, clampedLabelY, labelWidth, labelHeight, 2);
    ctx.stroke();

    // Draw text
    ctx.fillStyle = textColor;
    ctx.font = `11px ${this.font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(priceText, labelX + labelWidth / 2, clampedLabelY + labelHeight / 2);
  }

  /**
   * Helper: Draw a label box with text
   * @param corners - Which corners to round: 'all', 'left', 'right', 'none'
   */
  private drawLabelBox(
    x: number,
    y: number,
    width: number,
    height: number,
    backgroundColor: string,
    borderColor: string,
    text: string,
    textColor: string,
    corners: 'all' | 'left' | 'right' | 'none' = 'all',
  ): void {
    const { ctx } = this;
    const r = 2; // border radius

    // Determine corner radii: [top-left, top-right, bottom-right, bottom-left]
    let radii: number[];
    switch (corners) {
      case 'left':
        radii = [r, 0, 0, r];
        break;
      case 'right':
        radii = [0, r, r, 0];
        break;
      case 'none':
        radii = [0, 0, 0, 0];
        break;
      default:
        radii = [r, r, r, r];
    }

    // Background
    ctx.fillStyle = backgroundColor;
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, radii);
    ctx.fill();

    // Border
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, radii);
    ctx.stroke();

    // Text
    ctx.fillStyle = textColor;
    ctx.font = `11px ${this.font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + width / 2, y + height / 2);
  }

  /**
   * Helper: Draw an order's or position's inline button: a check when it submits, else a cross
   * @param corners - Which corners to round: 'all', 'left', 'right', 'none'
   */
  private drawCancelButton(
    x: number,
    y: number,
    width: number,
    height: number,
    backgroundColor: string,
    borderColor: string,
    icon: string,
    iconColor: string,
    corners: 'all' | 'left' | 'right' | 'none' = 'all',
  ): void {
    const { ctx } = this;
    const r = 2;

    // Determine corner radii: [top-left, top-right, bottom-right, bottom-left]
    let radii: number[];
    switch (corners) {
      case 'left':
        radii = [r, 0, 0, r];
        break;
      case 'right':
        radii = [0, r, r, 0];
        break;
      case 'none':
        radii = [0, 0, 0, 0];
        break;
      default:
        radii = [r, r, r, r];
    }

    // Background
    ctx.fillStyle = backgroundColor;
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, radii);
    ctx.fill();

    // Border
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, radii);
    ctx.stroke();

    const centerX = x + width / 2;
    const centerY = y + height / 2;
    const iconSize = 4;

    ctx.strokeStyle = iconColor;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    if (isTradeLineSubmitIcon(icon)) {
      const [x1, y1, x2, y2, x3, y3] = getTradeLineCheckIconPoints(centerX, centerY);
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.lineTo(x3, y3);
    } else {
      ctx.moveTo(centerX - iconSize, centerY - iconSize);
      ctx.lineTo(centerX + iconSize, centerY + iconSize);
      ctx.moveTo(centerX + iconSize, centerY - iconSize);
      ctx.lineTo(centerX - iconSize, centerY + iconSize);
    }
    ctx.stroke();
  }

  /**
   * Helper: Draw icon button with text icon (e.g., ↩ for reverse)
   * @param corners - Which corners to round: 'all', 'left', 'right', 'none'
   */
  private drawIconButton(
    x: number,
    y: number,
    width: number,
    height: number,
    backgroundColor: string,
    borderColor: string,
    icon: string,
    iconColor: string,
    corners: 'all' | 'left' | 'right' | 'none' = 'all',
  ): void {
    const { ctx } = this;
    const r = 2;

    // Determine corner radii: [top-left, top-right, bottom-right, bottom-left]
    let radii: number[];
    switch (corners) {
      case 'left':
        radii = [r, 0, 0, r];
        break;
      case 'right':
        radii = [0, r, r, 0];
        break;
      case 'none':
        radii = [0, 0, 0, 0];
        break;
      default:
        radii = [r, r, r, r];
    }

    // Background
    ctx.fillStyle = backgroundColor;
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, radii);
    ctx.fill();

    // Border
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, radii);
    ctx.stroke();

    // Icon text
    ctx.fillStyle = iconColor;
    ctx.font = `11px ${this.font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(icon, x + width / 2, y + height / 2);
  }

  /**
   * Draw crosshair vertical line, horizontal lines on all panes, and time label
   * Note: Price label for main pane is rendered through the unified PriceLine system
   */
  drawCrosshair(crosshair: CrosshairState, viewport: Viewport, _layout?: UnifiedPaneLayout): void {
    if (!crosshair.visible) return;

    const { ctx, options, margins } = this;
    const chartWidth = options.width - margins.left - margins.right;

    const { x, y } = crosshair;

    // Check if cursor is in chart area (horizontally)
    if (x < margins.left || x > options.width - margins.right) return;

    ctx.save();
    ctx.scale(options.devicePixelRatio, options.devicePixelRatio);

    // Draw vertical crosshair line
    ctx.strokeStyle = options.crosshairColor;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(x, margins.top);
    ctx.lineTo(x, options.height - margins.bottom);
    ctx.stroke();

    // Draw horizontal crosshair line across chart area
    // Stop short of the + context menu button (18px wide + 2px offset + 2px gap)
    if (y >= margins.top && y <= options.height - margins.bottom) {
      const rightStop = options.width - margins.right - 22;
      ctx.beginPath();
      ctx.moveTo(margins.left, y);
      ctx.lineTo(rightStop, y);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Calculate time from position for time label
    const time = this.xToTime(x, viewport, chartWidth);

    // Draw time label on bottom axis (centered vertically in time axis area)
    const timeLabel = this.formatCrosshairTime(time);
    ctx.font = `11px ${this.font}`;
    const timeLabelWidth = ctx.measureText(timeLabel).width + 8;
    const timeLabelHeight = 18;
    const timeLabelX = x - timeLabelWidth / 2;
    const timeAxisTop = options.height - margins.bottom;
    const timeLabelY = timeAxisTop + (margins.bottom - timeLabelHeight) / 2;

    // Background
    ctx.fillStyle = options.crosshairColor;
    ctx.beginPath();
    ctx.roundRect(timeLabelX, timeLabelY, timeLabelWidth, timeLabelHeight, 2);
    ctx.fill();

    // Text
    ctx.fillStyle = options.backgroundColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(timeLabel, x, timeLabelY + timeLabelHeight / 2);

    ctx.restore();
  }

  // =========================================================================
  // Tealscript Plot Rendering
  // =========================================================================

  /**
   * Render Tealscript indicator plots
   * Call this after rendering candles and before rendering crosshair
   */
  renderPlots(
    plots: PlotOutput[],
    bars: Bar[],
    viewport: Viewport,
    paneLayout?: PaneLayout,
    indicatorPaneInfo?: Record<string, IndicatorPaneInfo>,
  ): void {
    if (isTealchartPlotDebugEnabled()) {
      console.info('[tealchart:plots] renderer renderPlots', {
        plotCount: plots.length,
        barCount: bars.length,
        hasPaneLayout: Boolean(paneLayout),
        panes: paneLayout?.indicatorPanes.map((pane) => ({
          id: pane.id,
          indicatorIds: pane.indicatorIds,
          yMin: pane.yMin,
          yMax: pane.yMax,
        })),
        indicatorPaneInfo,
        plots: summarizePlotsForDebug(plots),
      });
    }
    if (plots.length === 0 || bars.length === 0) return;

    const { ctx, options, margins } = this;
    const chartHeight = options.height - margins.top - margins.bottom;

    ctx.save();
    ctx.scale(options.devicePixelRatio, options.devicePixelRatio);

    // Group plots by scriptId
    const plotsByScript = new Map<string, PlotOutput[]>();
    for (const plot of plots) {
      const scriptId = plot.scriptId ?? 'unknown';
      const existing = plotsByScript.get(scriptId) ?? [];
      existing.push(plot);
      plotsByScript.set(scriptId, existing);
    }

    // Calculate pane offsets if we have indicator panes
    const paneOffsets = new Map<string, PaneOffset>();
    if (paneLayout && paneLayout.indicatorPanes.length > 0) {
      let currentTop = margins.top;

      // Main pane
      const mainHeight = chartHeight * paneLayout.mainPaneHeight;
      paneOffsets.set('main', {
        top: currentTop,
        height: mainHeight,
        yMin: viewport.priceMin,
        yMax: viewport.priceMax,
      });
      currentTop += mainHeight;

      // Volume pane
      const volumeHeight = chartHeight * paneLayout.volumePaneHeight;
      paneOffsets.set('volume', {
        top: currentTop,
        height: volumeHeight,
        yMin: 0,
        yMax: 0,
      });
      currentTop += volumeHeight;

      // Indicator panes
      for (const pane of paneLayout.indicatorPanes) {
        const paneHeight = chartHeight * pane.heightRatio;
        paneOffsets.set(pane.id, {
          top: currentTop,
          height: paneHeight,
          yMin: pane.yMin,
          yMax: pane.yMax,
        });
        currentTop += paneHeight;
      }
    }

    // Render each script's plots
    for (const [scriptId, scriptPlots] of plotsByScript) {
      // Check if this script is an overlay indicator
      const info = indicatorPaneInfo?.[scriptId];
      const isOverlay = info?.overlay !== false; // Default to overlay if unknown

      if (isOverlay || !paneLayout || paneLayout.indicatorPanes.length === 0) {
        if (isTealchartPlotDebugEnabled()) {
          console.info('[tealchart:plots] renderer route main', {
            scriptId,
            isOverlay,
            plotCount: scriptPlots.length,
            plots: summarizePlotsForDebug(scriptPlots),
          });
        }
        this.renderPlotsInMainPane(scriptPlots, bars, viewport, info?.explicitPlotZOrder);
      } else {
        const forceOverlayPlots = scriptPlots.filter((plot) => plot.forceOverlay);
        if (forceOverlayPlots.length > 0) {
          this.renderPlotsInMainPane(forceOverlayPlots, bars, viewport, info?.explicitPlotZOrder);
        }

        const panePlots = scriptPlots.filter((plot) => !plot.forceOverlay);

        // Find the pane for this indicator
        const pane = paneLayout.indicatorPanes.find((p) => p.indicatorIds.includes(scriptId));

        if (pane && panePlots.length > 0) {
          const paneOffset = paneOffsets.get(pane.id);
          if (paneOffset) {
            if (isTealchartPlotDebugEnabled()) {
              console.info('[tealchart:plots] renderer route indicator', {
                scriptId,
                pane: {
                  id: pane.id,
                  indicatorIds: pane.indicatorIds,
                  yMin: pane.yMin,
                  yMax: pane.yMax,
                },
                paneOffset,
                plotCount: panePlots.length,
                plots: summarizePlotsForDebug(panePlots),
              });
            }
            // Y ranges are now computed by AutoScaleManager in TealchartWidget
            // and applied via ChartCore.setPaneYRanges() before rendering.

            // Render the indicator pane background and axis
            this.renderIndicatorPane(pane, paneOffset, viewport);

            // Render plots in this pane
            this.renderPlotsInPane(panePlots, bars, viewport, paneOffset, info?.explicitPlotZOrder);
          }
        } else if (isTealchartPlotDebugEnabled()) {
          console.warn('[tealchart:plots] renderer route skipped', {
            scriptId,
            hasPane: Boolean(pane),
            panePlotCount: panePlots.length,
            layoutPanes: paneLayout.indicatorPanes.map((p) => ({ id: p.id, indicatorIds: p.indicatorIds })),
            plots: summarizePlotsForDebug(scriptPlots),
          });
        }
      }
    }

    ctx.restore();
  }

  private renderPlotsInMainPane(
    scriptPlots: PlotOutput[],
    bars: Bar[],
    viewport: Viewport,
    explicitPlotZOrder = false,
  ): void {
    for (const plot of orderTealScriptPlots(scriptPlots, explicitPlotZOrder)) {
      if (this.shouldRenderPlot(plot)) this.renderPlotInMainPane(plot, scriptPlots, bars, viewport);
    }
  }

  private renderPlotInMainPane(plot: PlotOutput, scriptPlots: PlotOutput[], bars: Bar[], viewport: Viewport): void {
    switch (plot.type) {
      case 'plot':
        this.renderLinePlot(plot, bars, viewport);
        this.renderPlotTrackPriceInMainPane(plot, bars, viewport);
        break;
      case 'plotbar':
      case 'plotcandle':
        this.renderOhlcPlotInLegacyMainPane(plot, bars, viewport);
        break;
      case 'hline':
        this.renderHline(plot, viewport);
        break;
      case 'bgcolor':
        this.renderBgcolor(plot, bars, viewport);
        break;
      case 'plotshape':
      case 'plotchar':
      case 'plotarrow':
        this.renderPlotShape(plot, bars, viewport);
        break;
      case 'fill':
        this.renderFill(plot, scriptPlots, bars, viewport, (value, paneHeight) =>
          this.priceToY(value, viewport, paneHeight),
        );
        break;
    }
  }

  /**
   * Render a line plot series
   */
  private renderLinePlot(plot: PlotOutput, bars: Bar[], viewport: Viewport): void {
    const { ctx, options, margins } = this;
    const chartWidth = options.width - margins.left;
    const chartHeight = options.height - margins.top - margins.bottom;
    const volumeHeight = options.showVolume ? chartHeight * options.volumeHeight : 0;
    const priceHeight = chartHeight - volumeHeight;

    const { values, color, linewidth = 1, style = 'line' } = plot;

    // Handle histogram style differently
    if (style === 'histogram' || style === 'columns') {
      this.renderHistogramPlot(plot, bars, viewport);
      return;
    }

    const baseColor = this.getPlotBaseColor(color, '#2196F3');

    ctx.strokeStyle = baseColor;
    ctx.lineWidth = linewidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const isStepLine = this.plotStyleUsesStepLine(style);
    const breaksOnNa = this.plotStyleBreaksOnNa(style);

    // Set line style
    if (isStepLine) {
      // Step line will be handled in the drawing loop
    } else if (style === 'cross' || style === 'circles') {
      // These are point markers, not lines
      this.renderPointMarkers(plot, bars, viewport, style);
      return;
    }

    ctx.setLineDash(pineLineDash(plot.lineStyle ?? 'solid', ctx.lineWidth));

    // Draw the line
    ctx.beginPath();
    let isDrawing = false;
    let lastX = 0;
    let lastY = 0;

    for (let i = 0; i < bars.length && i < values.length; i++) {
      const value = values[i];
      const plotTime = this.getPlotTime(plot, bars, i);

      if (!this.shouldRenderPlotBar(plot, bars, i)) continue;

      // Skip bars outside viewport
      if (this.isPlotOutsideViewport(plot, bars, i, viewport, plotTime)) {
        continue;
      }

      // Skip null/NaN values
      if (value === null || value === undefined || isNaN(value)) {
        if (breaksOnNa && isDrawing) {
          ctx.stroke();
          ctx.beginPath();
          isDrawing = false;
        }
        continue;
      }

      const barColor = this.getVisiblePlotColorAt(color, i, baseColor);
      if (barColor === null) {
        if (isDrawing) {
          ctx.stroke();
          ctx.beginPath();
          isDrawing = false;
        }
        continue;
      }

      const x = this.getPlotX(plot, bars, i, viewport, chartWidth, plotTime);
      const y = this.priceToY(value, viewport, priceHeight);

      // Handle per-bar color if available
      if (Array.isArray(color)) {
        // Stroke previous segment and start new with different color
        if (isDrawing) {
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(lastX, lastY);
        }
        ctx.strokeStyle = barColor;
      }

      if (!isDrawing) {
        ctx.moveTo(x, y);
        isDrawing = true;
      } else {
        if (isStepLine) {
          const turnX = style === 'stepline' && i > 0
            ? (this.getPlotX(plot, bars, i - 1, viewport, chartWidth, this.getPlotTime(plot, bars, i - 1)) + x) / 2
            : x;
          ctx.lineTo(turnX, lastY);
          ctx.lineTo(turnX, y);
          if (style === 'stepline') ctx.lineTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      }

      lastX = x;
      lastY = y;
    }

    if (isDrawing) {
      ctx.stroke();
    }

    if (style === 'stepline_diamond') {
      this.renderStepLineDiamondMarkers(plot, bars, viewport, (value) => this.priceToY(value, viewport, priceHeight));
    }

    // Draw area fill if style is 'area' or 'areabr'
    if (style === 'area' || style === 'areabr') {
      this.renderAreaFill(plot, bars, viewport, style === 'areabr');
    }

    ctx.setLineDash([]);
  }

  private plotStyleBreaksOnNa(style: PlotStyle): boolean {
    return style === 'linebr' || style === 'areabr' || style === 'steplinebr';
  }

  private plotStyleUsesStepLine(style: PlotStyle): boolean {
    return style === 'stepline' || style === 'steplinebr' || style === 'stepline_diamond';
  }

  private renderStepLineDiamondMarkers(
    plot: PlotOutput,
    bars: Bar[],
    viewport: Viewport,
    valueToY: (value: number) => number,
    markerOptions?: { color?: string; linewidth?: number },
  ): void {
    const { ctx, options, margins } = this;
    const chartWidth = options.width - margins.left;
    const { values, color, linewidth = 1 } = plot;
    const baseColor = markerOptions?.color ?? this.getPlotBaseColor(color, '#2196F3');
    const markerLinewidth = markerOptions?.linewidth ?? linewidth;
    const markerSize = Math.max(3, markerLinewidth * 2);

    for (let i = 0; i < bars.length && i < values.length; i++) {
      const value = values[i];
      const plotTime = this.getPlotTime(plot, bars, i);

      if (!this.shouldRenderPlotBar(plot, bars, i)) continue;
      if (this.isPlotOutsideViewport(plot, bars, i, viewport, plotTime)) continue;
      if (value === null || value === undefined || isNaN(value)) continue;

      const markerColor =
        markerOptions?.color === undefined ? this.getVisiblePlotColorAt(color, i, baseColor) : baseColor;
      if (!markerColor) continue;

      ctx.fillStyle = markerColor as string;
      ctx.strokeStyle = markerColor as string;
      ctx.lineWidth = markerLinewidth;
      this.drawShape(
        this.getPlotX(plot, bars, i, viewport, chartWidth, plotTime),
        valueToY(value),
        'diamond',
        markerSize,
      );
    }
  }

  /**
   * Render histogram/columns plot style
   */
  private renderHistogramPlot(plot: PlotOutput, bars: Bar[], viewport: Viewport): void {
    const { ctx, options, margins } = this;
    const chartWidth = options.width - margins.left;
    const chartHeight = options.height - margins.top - margins.bottom;
    const volumeHeight = options.showVolume ? chartHeight * options.volumeHeight : 0;
    const priceHeight = chartHeight - volumeHeight;

    const { values, color, linewidth = 1, style = 'histogram' } = plot;
    const baseColor = this.getPlotBaseColor(color, '#2196F3');

    // Calculate bar width
    const viewportTimeRange = viewport.endTime - viewport.startTime;
    const barInterval = this.barIntervalMs(bars, viewportTimeRange);
    const pixelsPerMs = chartWidth / viewportTimeRange;
    const slotWidth = this.externalProjection?.barSpacingPx ?? barInterval * pixelsPerMs;
    const barWidth = style === 'columns' ? Math.max(1, slotWidth * 0.6) : Math.max(1, linewidth);

    const baselineY = this.priceToY(this.getPlotHistbase(plot), viewport, priceHeight);

    for (let i = 0; i < bars.length && i < values.length; i++) {
      const value = values[i];
      const plotTime = this.getPlotTime(plot, bars, i);

      if (!this.shouldRenderPlotBar(plot, bars, i)) continue;

      if (this.isPlotOutsideViewport(plot, bars, i, viewport, plotTime)) {
        continue;
      }

      if (value === null || value === undefined || isNaN(value)) {
        continue;
      }

      const x = this.getPlotX(plot, bars, i, viewport, chartWidth, plotTime);
      const y = this.priceToY(value, viewport, priceHeight);

      const barColor = this.getVisiblePlotColorAt(color, i, baseColor);
      if (barColor === null) continue;
      ctx.fillStyle = barColor as string;

      const barTop = Math.min(y, baselineY);
      const barHeight = Math.abs(y - baselineY);
      ctx.fillRect(x - barWidth / 2, barTop, barWidth, Math.max(1, barHeight));
    }
  }

  /**
   * Render point markers (cross or circle style)
   */
  private renderPointMarkers(plot: PlotOutput, bars: Bar[], viewport: Viewport, style: PlotStyle): void {
    const { options, margins } = this;
    const chartHeight = options.height - margins.top - margins.bottom;
    const volumeHeight = options.showVolume ? chartHeight * options.volumeHeight : 0;
    const priceHeight = chartHeight - volumeHeight;

    this.renderPointMarkersWithY(plot, bars, viewport, style, (value) => this.priceToY(value, viewport, priceHeight));
  }

  private renderPointMarkersWithY(
    plot: PlotOutput,
    bars: Bar[],
    viewport: Viewport,
    style: PlotStyle,
    valueToY: (value: number) => number,
  ): void {
    const { ctx, options, margins } = this;
    const chartWidth = options.width - margins.left;

    const { values, color, linewidth = 1 } = plot;
    const baseColor = this.getPlotBaseColor(color, '#2196F3');
    const markerSize = Math.max(3, linewidth * 2);

    this.renderJoinedPointLine(plot, bars, viewport, valueToY, baseColor);

    for (let i = 0; i < bars.length && i < values.length; i++) {
      const value = values[i];
      const plotTime = this.getPlotTime(plot, bars, i);

      if (!this.shouldRenderPlotBar(plot, bars, i)) continue;

      if (this.isPlotOutsideViewport(plot, bars, i, viewport, plotTime)) {
        continue;
      }

      if (value === null || value === undefined || isNaN(value)) {
        continue;
      }

      const x = this.getPlotX(plot, bars, i, viewport, chartWidth, plotTime);
      const y = valueToY(value);
      const markerColor = this.getVisiblePlotColorAt(color, i, baseColor);
      if (markerColor === null) continue;

      ctx.strokeStyle = markerColor as string;
      ctx.fillStyle = markerColor as string;
      ctx.lineWidth = linewidth;

      if (style === 'cross') {
        // Draw X marker
        ctx.beginPath();
        ctx.moveTo(x - markerSize, y - markerSize);
        ctx.lineTo(x + markerSize, y + markerSize);
        ctx.moveTo(x + markerSize, y - markerSize);
        ctx.lineTo(x - markerSize, y + markerSize);
        ctx.stroke();
      } else {
        // Draw circle
        ctx.beginPath();
        ctx.arc(x, y, markerSize, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  private renderJoinedPointLine(
    plot: PlotOutput,
    bars: Bar[],
    viewport: Viewport,
    valueToY: (value: number) => number,
    baseColor: string,
  ): void {
    if (!plot.join) return;

    const { ctx, options, margins } = this;
    const chartWidth = options.width - margins.left;
    const { values, color } = plot;

    ctx.strokeStyle = baseColor;
    ctx.lineWidth = 1;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash(pineLineDash(plot.lineStyle ?? 'solid', ctx.lineWidth));
    ctx.beginPath();

    let isDrawing = false;
    let lastX = 0;
    let lastY = 0;

    for (let i = 0; i < bars.length && i < values.length; i++) {
      const value = values[i];
      const plotTime = this.getPlotTime(plot, bars, i);

      if (!this.shouldRenderPlotBar(plot, bars, i) || this.isPlotOutsideViewport(plot, bars, i, viewport, plotTime)) {
        continue;
      }

      if (value === null || value === undefined || isNaN(value)) {
        if (isDrawing) {
          ctx.stroke();
          ctx.beginPath();
          isDrawing = false;
        }
        continue;
      }

      const x = this.getPlotX(plot, bars, i, viewport, chartWidth, plotTime);
      const y = valueToY(value);

      const barColor = this.getVisiblePlotColorAt(color, i, baseColor);
      if (barColor === null) {
        if (isDrawing) {
          ctx.stroke();
          ctx.beginPath();
          isDrawing = false;
        }
        continue;
      }

      if (Array.isArray(color)) {
        if (isDrawing) {
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(lastX, lastY);
        }
        ctx.strokeStyle = barColor;
      }

      if (!isDrawing) {
        ctx.moveTo(x, y);
        isDrawing = true;
      } else {
        ctx.lineTo(x, y);
      }

      lastX = x;
      lastY = y;
    }

    if (isDrawing) {
      ctx.stroke();
    }

    ctx.setLineDash([]);
  }

  private getPlotBaseColor(color: string | (string | null)[] | undefined, fallback: string): string {
    if (Array.isArray(color)) {
      return color.find((value): value is string => Boolean(value)) ?? fallback;
    }
    return color || fallback;
  }

  private getVisiblePlotColorAt(
    color: string | (string | null)[] | undefined,
    barIndex: number,
    fallback: string,
  ): string | null {
    if (Array.isArray(color)) {
      return color[barIndex] ?? null;
    }
    return color || fallback;
  }

  private getPerBarColor(
    color: string | (string | null)[] | undefined,
    barIndex: number,
    fallback: string,
  ): string | null {
    if (Array.isArray(color)) {
      return color[barIndex] ?? null;
    }
    return color || fallback;
  }

  private applyColorOpacity(color: string, opacity: number): string {
    if (opacity >= 100) return color;

    const alphaHex = Math.round(opacity * 2.55)
      .toString(16)
      .padStart(2, '0');
    if (color.length === 9) {
      return color.slice(0, 7) + alphaHex;
    }
    if (color.length === 7) {
      return color + alphaHex;
    }
    return color;
  }

  /**
   * Seconds bars are built from trades, so a second with no trade has no bar (TEAL-847):
   * the gap between the first two bars, or the window over one bar, is not a slot.
   */
  setSecondsIntervalMs(intervalMs: number | undefined): void {
    this.secondsIntervalMs = intervalMs;
  }

  /** Names times by their UTC date, for bars of a day or more. */
  setUseUtcDates(useUtcDates: boolean): void {
    this.useUtcDates = useUtcDates;
  }

  private barIntervalMs(bars: Bar[], viewportTimeRange: number): number {
    if (this.secondsIntervalMs !== undefined) return this.secondsIntervalMs;
    return bars.length >= 2 ? bars[1].time - bars[0].time : viewportTimeRange / Math.max(bars.length, 1);
  }

  private getSlotWidth(bars: Bar[], viewport: Viewport, chartWidth: number): number {
    if (this.externalProjection) return this.externalProjection.barSpacingPx;
    const viewportTimeRange = viewport.endTime - viewport.startTime;
    const fallbackWidth = Math.max(this.options.minCandleWidth, 1);
    if (viewportTimeRange <= 0 || chartWidth <= 0) {
      return fallbackWidth;
    }
    const barInterval = this.barIntervalMs(bars, viewportTimeRange);
    const slotWidth = barInterval * (chartWidth / viewportTimeRange);
    return Number.isFinite(slotWidth) && slotWidth > 0 ? slotWidth : fallbackWidth;
  }

  private getPlotTime(plot: Pick<PlotOutput, 'offset'>, bars: Bar[], index: number): number {
    return resolveIndicatorOutputSourceTime({ bars, sourceIndex: index, plotOffset: plot.offset }) ?? NaN;
  }

  private getPlotX(
    plot: Pick<PlotOutput, 'offset'>,
    _bars: Bar[],
    index: number,
    viewport: Viewport,
    chartWidth: number,
    plotTime: number,
  ): number {
    return this.externalProjection
      ? this.externalProjection.barIndexToX(index + (plot.offset ?? 0))
      : this.timeToX(plotTime, viewport, chartWidth);
  }

  private isPlotOutsideViewport(
    plot: Pick<PlotOutput, 'offset'>,
    _bars: Bar[],
    index: number,
    viewport: Viewport,
    plotTime: number,
  ): boolean {
    if (!this.externalProjection) return plotTime < viewport.startTime || plotTime > viewport.endTime;
    const x = this.externalProjection.barIndexToX(index + (plot.offset ?? 0));
    return !Number.isFinite(x) || x < this.margins.left || x > this.options.width - this.margins.right;
  }

  private getPlotHistbase(plot: Pick<PlotOutput, 'histbase'>): number {
    return Number.isFinite(plot.histbase) ? plot.histbase! : 0;
  }

  private hasPlotHistbase(plot: Pick<PlotOutput, 'histbase'>): boolean {
    return Number.isFinite(plot.histbase);
  }

  private getLatestRenderablePlotValue(plot: PlotOutput, bars: Bar[]): { index: number; value: number } | null {
    const scanEnd = Math.min(bars.length, plot.values.length);
    for (let i = scanEnd - 1; i >= 0; i--) {
      const value = plot.values[i];
      if (!this.shouldRenderPlotBar(plot, bars, i)) continue;
      if (typeof value === 'number' && Number.isFinite(value)) {
        return { index: i, value };
      }
    }
    return null;
  }

  private renderPlotTrackPrice(
    plot: PlotOutput,
    bars: Bar[],
    yMin: number,
    yMax: number,
    valueToY: (value: number) => number,
  ): void {
    if (plot.type !== 'plot' || !plot.trackprice) return;

    const latest = this.getLatestRenderablePlotValue(plot, bars);
    if (!latest || latest.value < yMin || latest.value > yMax) return;

    const { ctx, options, margins } = this;
    const fallbackColor = this.getPlotBaseColor(plot.color, '#2196F3');
    const color = this.getVisiblePlotColorAt(plot.color, latest.index, fallbackColor);
    if (color === null) return;
    const y = valueToY(latest.value);

    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.setLineDash(pineLineDash('dotted', ctx.lineWidth));
    ctx.beginPath();
    ctx.moveTo(margins.left, y);
    ctx.lineTo(options.width - margins.right, y);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  private renderPlotTrackPriceInMainPane(plot: PlotOutput, bars: Bar[], viewport: Viewport): void {
    const { options, margins } = this;
    const chartHeight = options.height - margins.top - margins.bottom;
    const volumeHeight = options.showVolume ? chartHeight * options.volumeHeight : 0;
    const priceHeight = chartHeight - volumeHeight;
    this.renderPlotTrackPrice(plot, bars, viewport.priceMin, viewport.priceMax, (value) =>
      this.priceToY(value, viewport, priceHeight),
    );
  }

  private renderPlotTrackPriceInComputedPane(plot: PlotOutput, bars: Bar[], pane: ComputedPane): void {
    this.renderPlotTrackPrice(plot, bars, pane.yMin, pane.yMax, (value) => this.valueToY(value, pane));
  }

  private renderPlotTrackPriceInPaneOffset(plot: PlotOutput, bars: Bar[], paneOffset: PaneOffset): void {
    this.renderPlotTrackPrice(plot, bars, paneOffset.yMin, paneOffset.yMax, (value) =>
      this.valueToPaneY(value, paneOffset),
    );
  }

  private renderOhlcPlotInLegacyMainPane(plot: PlotOutput, bars: Bar[], viewport: Viewport): void {
    const { options, margins } = this;
    const chartWidth = options.width - margins.left;
    const chartHeight = options.height - margins.top - margins.bottom;
    const volumeHeight = options.showVolume ? chartHeight * options.volumeHeight : 0;
    const priceHeight = chartHeight - volumeHeight;

    this.renderOhlcPlot(plot, bars, viewport, chartWidth, (value) => this.priceToY(value, viewport, priceHeight));
  }

  private renderOhlcPlot(
    plot: PlotOutput,
    bars: Bar[],
    viewport: Viewport,
    chartWidth: number,
    valueToY: (value: number) => number,
  ): void {
    const { ctx } = this;
    const { openValues, highValues, lowValues, closeValues } = plot;
    if (!openValues || !highValues || !lowValues || !closeValues) return;

    const slotWidth = this.getSlotWidth(bars, viewport, chartWidth);
    const bodyWidth = Math.max(1, slotWidth * 0.6);
    // Legibility floor, but never wider than the body it marks - which is what
    // a bare Math.max would give once the body reaches its own floor.
    const tickWidth = Math.min(bodyWidth, Math.max(3, bodyWidth * 0.45));
    const fallbackColor = Array.isArray(plot.color) ? plot.color.find(Boolean) || '#2196F3' : plot.color || '#2196F3';

    const scanEnd = Math.min(bars.length, openValues.length, highValues.length, lowValues.length, closeValues.length);
    for (let i = 0; i < scanEnd; i++) {
      const bar = bars[i];
      if (!this.shouldRenderPlotBar(plot, bars, i)) continue;
      if (bar.time < viewport.startTime || bar.time > viewport.endTime) continue;

      const geometry = getPlotOhlcGeometry(plot, i);
      if (!geometry) continue;
      const { open, high, low, close } = geometry;

      const x = this.timeToX(bar.time, viewport, chartWidth);
      const openY = valueToY(open);
      const highY = valueToY(high);
      const lowY = valueToY(low);
      const closeY = valueToY(close);
      const bodyColor = this.getPerBarColor(plot.color, i, fallbackColor);
      if (bodyColor === null) continue;

      if (plot.type === 'plotbar') {
        ctx.strokeStyle = bodyColor;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, highY);
        ctx.lineTo(x, lowY);
        ctx.moveTo(x - tickWidth, openY);
        ctx.lineTo(x, openY);
        ctx.moveTo(x, closeY);
        ctx.lineTo(x + tickWidth, closeY);
        ctx.stroke();
        continue;
      }

      const wickColor = this.getPerBarColor(plot.wickColor, i, bodyColor);
      const borderColor = this.getPerBarColor(plot.borderColor, i, bodyColor);
      const bodyTop = Math.min(openY, closeY);
      const bodyHeight = Math.max(1, Math.abs(closeY - openY));

      if (wickColor !== null) {
        ctx.strokeStyle = wickColor;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, highY);
        ctx.lineTo(x, lowY);
        ctx.stroke();
      }

      ctx.fillStyle = bodyColor;
      ctx.fillRect(x - bodyWidth / 2, bodyTop, bodyWidth, bodyHeight);

      if (borderColor !== null) {
        ctx.strokeStyle = borderColor;
        ctx.strokeRect(x - bodyWidth / 2, bodyTop, bodyWidth, bodyHeight);
      }
    }
  }

  /**
   * Render area fill under/over a line
   */
  private renderAreaFill(plot: PlotOutput, bars: Bar[], viewport: Viewport, fillFromTop: boolean): void {
    const { options, margins } = this;
    const chartHeight = options.height - margins.top - margins.bottom;
    const volumeHeight = options.showVolume ? chartHeight * options.volumeHeight : 0;
    const priceHeight = chartHeight - volumeHeight;

    this.renderAreaFillWithY(
      plot,
      bars,
      viewport,
      (value) => this.priceToY(value, viewport, priceHeight),
      this.getAreaFillBaselineY(plot, fillFromTop, margins.top, priceHeight, (value) =>
        this.priceToY(value, viewport, priceHeight),
      ),
      fillFromTop,
    );
  }

  private getAreaFillBaselineY(
    plot: PlotOutput,
    _fillFromTop: boolean,
    _top: number,
    _height: number,
    valueToY: (value: number) => number,
  ): number {
    return valueToY(this.getPlotHistbase(plot));
  }

  private renderAreaFillWithY(
    plot: PlotOutput,
    bars: Bar[],
    viewport: Viewport,
    valueToY: (value: number) => number,
    baselineY: number,
    breaksOnNa = false,
  ): void {
    const { ctx, options, margins } = this;
    const chartWidth = options.width - margins.left;
    const { values, color } = plot;
    const baseColor = this.getPlotBaseColor(color, '#2196F3');
    const hasPerBarColor = Array.isArray(color);

    if (hasPerBarColor) {
      this.renderAreaFillPerBar(plot, bars, viewport, valueToY, baselineY, breaksOnNa);
      return;
    }

    ctx.fillStyle = this.areaFillColor(baseColor);

    ctx.beginPath();
    let started = false;
    let firstX = 0;
    let lastX = 0;

    for (let i = 0; i < bars.length && i < values.length; i++) {
      const value = values[i];
      const plotTime = this.getPlotTime(plot, bars, i);

      if (!this.shouldRenderPlotBar(plot, bars, i)) continue;

      if (this.isPlotOutsideViewport(plot, bars, i, viewport, plotTime)) {
        continue;
      }

      if (value === null || value === undefined || isNaN(value)) {
        if (breaksOnNa && started) {
          this.closeAreaFillPath(firstX, lastX, baselineY);
          started = false;
        }
        continue;
      }

      const x = this.getPlotX(plot, bars, i, viewport, chartWidth, plotTime);
      const y = valueToY(value);

      if (!started) {
        ctx.moveTo(x, baselineY);
        ctx.lineTo(x, y);
        firstX = x;
        started = true;
      } else {
        ctx.lineTo(x, y);
      }
      lastX = x;
    }

    if (started) {
      this.closeAreaFillPath(firstX, lastX, baselineY);
    }
  }

  private renderAreaFillPerBar(
    plot: PlotOutput,
    bars: Bar[],
    viewport: Viewport,
    valueToY: (value: number) => number,
    baselineY: number,
    breaksOnNa: boolean,
  ): void {
    const { ctx, options, margins } = this;
    const chartWidth = options.width - margins.left;
    const { values, color } = plot;
    const colors = Array.isArray(color) ? color : [];
    const baseColor = this.getPlotBaseColor(colors, '#2196F3');

    let prevX: number | null = null;
    let prevY: number | null = null;

    for (let i = 0; i < bars.length && i < values.length; i++) {
      const value = values[i];
      const plotTime = this.getPlotTime(plot, bars, i);

      if (!this.shouldRenderPlotBar(plot, bars, i)) continue;

      if (this.isPlotOutsideViewport(plot, bars, i, viewport, plotTime)) {
        prevX = null;
        prevY = null;
        continue;
      }

      if (value === null || value === undefined || isNaN(value)) {
        if (breaksOnNa) {
          prevX = null;
          prevY = null;
        }
        continue;
      }

      const x = this.getPlotX(plot, bars, i, viewport, chartWidth, plotTime);
      const y = valueToY(value);
      const barColor = this.getVisiblePlotColorAt(colors, i, baseColor);
      if (barColor === null) {
        prevX = null;
        prevY = null;
        continue;
      }

      if (prevX !== null && prevY !== null) {
        ctx.fillStyle = this.areaFillColor(barColor);
        ctx.beginPath();
        ctx.moveTo(prevX, baselineY);
        ctx.lineTo(prevX, prevY);
        ctx.lineTo(x, y);
        ctx.lineTo(x, baselineY);
        ctx.closePath();
        ctx.fill();
      }

      prevX = x;
      prevY = y;
    }
  }

  private areaFillColor(color: string): string {
    if (this.colorHasAlpha(color)) return color;
    return color.length === 7 ? color + '33' : color;
  }

  private colorHasAlpha(color: string): boolean {
    return color.length === 9 && color.startsWith('#');
  }

  private closeAreaFillPath(firstX: number, lastX: number, baselineY: number): void {
    const { ctx } = this;

    appendPlotAreaBaseline(ctx, firstX, lastX, baselineY);
    ctx.closePath();
    ctx.fill();
  }

  private renderFill(
    fill: PlotOutput,
    plots: PlotOutput[],
    bars: Bar[],
    viewport: Viewport,
    valueToY: (value: number, priceHeight: number) => number,
  ): void {
    const { ctx, options, margins } = this;
    const plot1 = plots.find((plot) => plot.id === fill.plot1Id),
      plot2 = plots.find((plot) => plot.id === fill.plot2Id);
    if (!plot1 || !plot2 || (fill.gradient && !ctx.createLinearGradient)) return;
    const chartWidth = options.width - margins.left;
    const chartHeight = options.height - margins.top - margins.bottom;
    const priceHeight = chartHeight - (options.showVolume ? chartHeight * options.volumeHeight : 0);
    const [firstIndex, lastIndex] = getPlotFillIndexBounds(plot1, plot2, bars.length);
    let previous: { x: number; y1: number; y2: number } | null = null;
    for (let index = firstIndex; index <= lastIndex; index++) {
      const time = resolveIndicatorOutputSourceTime({ bars, sourceIndex: 0, plotOffset: index });
      if (time === undefined || time < viewport.startTime || time > viewport.endTime) {
        previous = null;
        continue;
      }
      const sample = getPlotFillSample(fill, plot1, plot2, index, bars.length);
      if (sample.kind === 'break') {
        previous = null;
        continue;
      }
      if (sample.kind === 'gap') {
        if (!fill.fillgaps) previous = null;
        continue;
      }
      const current = {
        x: this.timeToX(time, viewport, chartWidth),
        y1: valueToY(sample.value1, priceHeight),
        y2: valueToY(sample.value2, priceHeight),
      };
      if (previous) {
        if (sample.gradient) {
          const gradient = sample.gradient;
          const paint = ctx.createLinearGradient!(
            0,
            valueToY(gradient.topValue, priceHeight),
            0,
            valueToY(gradient.bottomValue, priceHeight),
          );
          paint.addColorStop(0, gradient.topColor);
          paint.addColorStop(1, gradient.bottomColor);
          ctx.fillStyle = paint;
        } else ctx.fillStyle = sample.color!;
        ctx.beginPath();
        appendPlotFillQuad(ctx, previous, current);
        ctx.closePath();
        ctx.fill();
      }
      previous = current;
    }
  }

  /**
   * Render horizontal line (hline)
   */
  private renderHline(plot: PlotOutput, viewport: Viewport): void {
    const { ctx, options, margins } = this;
    const chartHeight = options.height - margins.top - margins.bottom;
    const volumeHeight = options.showVolume ? chartHeight * options.volumeHeight : 0;
    const priceHeight = chartHeight - volumeHeight;

    const price = plot.price;
    if (price === undefined || !Number.isFinite(price) || this.getVisiblePlotColorAt(plot.color, 0, '#787B86') === null)
      return;

    // Skip if outside visible price range
    if (price < viewport.priceMin || price > viewport.priceMax) {
      return;
    }

    const y = this.priceToY(price, viewport, priceHeight);
    const color = this.getPlotBaseColor(plot.color, '#787B86');

    ctx.strokeStyle = color;
    ctx.lineWidth = plot.linewidth || 1;
    ctx.setLineDash(pineLineDash(plot.lineStyle ?? 'dashed', ctx.lineWidth));

    ctx.beginPath();
    ctx.moveTo(margins.left, y);
    ctx.lineTo(options.width - margins.right, y);
    ctx.stroke();

    ctx.setLineDash([]);
  }

  /**
   * Render background color regions
   */
  private renderBgcolor(plot: PlotOutput, bars: Bar[], viewport: Viewport): void {
    const { options, margins } = this;
    const chartHeight = options.height - margins.top - margins.bottom;

    this.renderBgcolorInRegion(plot, bars, viewport, margins.top, chartHeight);
  }

  private renderBgcolorInRegion(
    plot: PlotOutput,
    bars: Bar[],
    viewport: Viewport,
    regionTop: number,
    regionHeight: number,
  ): void {
    const { ctx, options, margins } = this;
    const chartWidth = options.width - margins.left;

    const { values, color } = plot;

    // Calculate bar width
    const viewportTimeRange = viewport.endTime - viewport.startTime;
    const barInterval = this.barIntervalMs(bars, viewportTimeRange);
    const pixelsPerMs = chartWidth / viewportTimeRange;
    const slotWidth = this.externalProjection?.barSpacingPx ?? barInterval * pixelsPerMs;

    for (let i = 0; i < bars.length && i < values.length; i++) {
      const plotTime = this.getPlotTime(plot, bars, i);
      const value = values[i];

      if (!this.shouldRenderPlotBar(plot, bars, i)) continue;

      if (!Number.isFinite(plotTime) || plotTime < viewport.startTime || plotTime > viewport.endTime) {
        continue;
      }

      // value is used as a boolean (non-null means draw background)
      if (value === null || value === undefined) {
        continue;
      }

      const x = this.timeToX(plotTime, viewport, chartWidth);
      const fallbackColor = this.getPlotBaseColor(color, 'rgba(33, 150, 243, 0.2)');
      const barColor = this.getVisiblePlotColorAt(color, i, fallbackColor);
      if (barColor === null) continue;

      ctx.fillStyle = barColor as string;
      ctx.fillRect(x - slotWidth / 2, regionTop, slotWidth, regionHeight);
    }
  }

  /**
   * Render shape markers (plotshape, plotchar, plotarrow)
   */
  private renderPlotShape(plot: PlotOutput, bars: Bar[], viewport: Viewport): void {
    const { options, margins } = this;
    const chartHeight = options.height - margins.top - margins.bottom;
    const volumeHeight = options.showVolume ? chartHeight * options.volumeHeight : 0;
    const priceHeight = chartHeight - volumeHeight;

    this.renderPlotShapeWithY(plot, bars, viewport, margins.top, priceHeight, (value) =>
      this.priceToY(value, viewport, priceHeight),
    );
  }

  private renderPlotShapeWithY(
    plot: PlotOutput,
    bars: Bar[],
    viewport: Viewport,
    paneTop: number,
    paneHeight: number,
    valueToY: (value: number) => number,
  ): void {
    const { ctx, options, margins } = this;
    const chartWidth = options.width - margins.left;

    const { values, color, location = 'abovebar', shape = 'circle', size = 'small' } = plot;
    const baseColor = this.getPlotBaseColor(color, '#2196F3');
    const textColor = Array.isArray(plot.textColor) ? plot.textColor[0] || '#FFFFFF' : plot.textColor || '#FFFFFF';

    const baseMarkerSize = plotMarkerSize(size);
    const arrowMaxMagnitude =
      plot.type === 'plotarrow' ? this.getVisiblePlotArrowMaxMagnitude(plot, bars, viewport) : 0;

    for (let i = 0; i < bars.length && i < values.length; i++) {
      const bar = bars[i];
      const value = values[i];
      const plotTime = this.getPlotTime(plot, bars, i);

      if (!this.shouldRenderPlotBar(plot, bars, i)) continue;

      if (this.isPlotOutsideViewport(plot, bars, i, viewport, plotTime)) {
        continue;
      }

      // Skip null values (no shape at this bar)
      if (value === null || value === undefined) {
        continue;
      }

      if (plot.type === 'plotarrow' && (typeof value !== 'number' || !Number.isFinite(value) || value === 0)) {
        continue;
      }

      const markerSize =
        plot.type === 'plotarrow'
          ? plotArrowHeight(plot, Math.abs(value as number), arrowMaxMagnitude, baseMarkerSize)
          : baseMarkerSize;

      const x = this.getPlotX(plot, bars, i, viewport, chartWidth, plotTime);
      const effectiveLocation = plot.type === 'plotarrow' ? (value > 0 ? 'belowbar' : 'abovebar') : location;

      // Determine Y position based on location
      let y: number;
      switch (effectiveLocation) {
        case 'abovebar':
          y = valueToY(bar.high) - markerSize - 4;
          break;
        case 'belowbar':
          y = valueToY(bar.low) + markerSize + 4;
          break;
        case 'top':
          y = paneTop + markerSize + 4;
          break;
        case 'bottom':
          y = paneTop + paneHeight - markerSize - 4;
          break;
        case 'absolute':
          y = valueToY(value as number);
          break;
        default:
          y = valueToY(bar.close);
      }

      const shapeColor = this.getVisiblePlotColorAt(color, i, baseColor);
      if (shapeColor !== null) {
        ctx.fillStyle = shapeColor as string;
        ctx.strokeStyle = shapeColor as string;

        if (plot.type === 'plotchar') {
          ctx.font = `${Math.max(10, markerSize * 2)}px sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(plot.char ?? '●', x, y);
        } else {
          const markerShape = plot.type === 'plotarrow' ? (value > 0 ? 'plotarrowup' : 'plotarrowdown') : shape || 'circle';
          this.drawShape(x, y, markerShape, markerSize);
        }
      }

      const markerText = Array.isArray(plot.textValues) ? plot.textValues[i] : plot.text;
      if (markerText) {
        ctx.fillStyle = Array.isArray(plot.textColor) && plot.textColor[i] ? (plot.textColor[i] as string) : textColor;
        ctx.font = `${Math.max(10, markerSize * 1.5)}px sans-serif`;
        ctx.textAlign = 'center';
        this.drawPlotMarkerText(
          markerText,
          x,
          effectiveLocation === 'belowbar' ? y + markerSize : y - markerSize,
          markerSize,
          effectiveLocation,
        );
      }
    }
  }

  private drawPlotMarkerText(text: string, x: number, y: number, markerSize: number, location: string): void {
    const { ctx } = this;
    const lines = text.split(/\r?\n/);
    ctx.textBaseline = location === 'belowbar' ? 'top' : 'bottom';
    for (let index = 0; index < lines.length; index++) {
      ctx.fillText(lines[index], x, y + plotMarkerTextLineOffset(location, markerSize, index, lines.length));
    }
  }

  private getVisiblePlotArrowMaxMagnitude(plot: PlotOutput, bars: Bar[], viewport: Viewport): number {
    let maxMagnitude = 0;
    const baseColor = this.getPlotBaseColor(plot.color, '#2196F3');

    for (let i = 0; i < bars.length && i < plot.values.length; i++) {
      if (!this.shouldRenderPlotBar(plot, bars, i)) continue;
      const plotTime = this.getPlotTime(plot, bars, i);
      if (this.isPlotOutsideViewport(plot, bars, i, viewport, plotTime)) continue;
      if (this.getVisiblePlotColorAt(plot.color, i, baseColor) === null) continue;

      const value = plot.values[i];
      if (typeof value === 'number' && Number.isFinite(value)) {
        maxMagnitude = Math.max(maxMagnitude, Math.abs(value));
      }
    }

    return maxMagnitude;
  }

  /**
   * Draw a shape at the specified position
   */
  private drawShape(x: number, y: number, shape: string, size: number): void {
    const { ctx } = this;
    const geometry = getPlotMarkerGeometry(x, y, shape, size);
    if (geometry.lines.length) {
      ctx.lineWidth = geometry.strokeWidth;
      ctx.beginPath();
      for (const line of geometry.lines) {
        ctx.moveTo(line[0][0], line[0][1]);
        for (const point of line.slice(1)) ctx.lineTo(point[0], point[1]);
      }
      ctx.stroke();
    }
    for (const box of geometry.boxes) {
      if (box.radius === undefined) ctx.fillRect(box.x, box.y, box.width, box.height);
      else {
        ctx.beginPath();
        this.drawRoundedRectPath(box.x, box.y, box.width, box.height, box.radius);
        ctx.fill();
      }
    }
    for (const polygon of geometry.polygons) {
      ctx.beginPath();
      ctx.moveTo(polygon[0][0], polygon[0][1]);
      for (const point of polygon.slice(1)) ctx.lineTo(point[0], point[1]);
      ctx.closePath();
      ctx.fill();
    }
    if (geometry.circle) {
      ctx.beginPath();
      ctx.arc(geometry.circle.x, geometry.circle.y, geometry.circle.radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawRoundedRectPath(x: number, y: number, width: number, height: number, radius: number): void {
    const { ctx } = this;
    const maybeRoundRect = (ctx as CanvasRenderingContext2D & { roundRect?: CanvasRenderingContext2D['roundRect'] })
      .roundRect;

    if (typeof maybeRoundRect === 'function') {
      maybeRoundRect.call(ctx, x, y, width, height, radius);
      return;
    }

    ctx.rect(x, y, width, height);
  }

  /**
   * Convert Y coordinate to price
   */
  yToPrice(y: number, viewport: Viewport, priceHeight: number): number {
    const { margins } = this;
    const ratio = (y - margins.top) / priceHeight;
    return viewport.priceMax - ratio * (viewport.priceMax - viewport.priceMin);
  }

  /**
   * Convert X coordinate to time
   */
  xToTime(x: number, viewport: Viewport, chartWidth: number): number {
    const { margins } = this;
    const ratio = (x - margins.left) / chartWidth;
    return viewport.startTime + ratio * (viewport.endTime - viewport.startTime);
  }

  /**
   * Format price for crosshair label
   */
  private formatPrice(price: number, viewport: Viewport): string {
    // Use market precision if available, otherwise fall back to range-based calculation
    const { options } = this;
    if (options.pricePrecision && options.pricePrecision > 0) {
      const decimals = getDecimalPlacesFromPrecision(options.pricePrecision);
      return getNumberFormatter(decimals).format(price);
    }
    const range = viewport.priceMax - viewport.priceMin;
    const decimals = this.getDecimalPlaces(range / 10);
    return getNumberFormatter(decimals).format(price);
  }

  /**
   * Format time for crosshair label (more detailed than axis)
   */
  private formatCrosshairTime(time: number): string {
    const date = new Date(time);
    const utc = this.useUtcDates;
    const month = ((utc ? date.getUTCMonth() : date.getMonth()) + 1).toString().padStart(2, '0');
    const day = (utc ? date.getUTCDate() : date.getDate()).toString().padStart(2, '0');
    const hours = (utc ? date.getUTCHours() : date.getHours()).toString().padStart(2, '0');
    const minutes = (utc ? date.getUTCMinutes() : date.getMinutes()).toString().padStart(2, '0');
    if (this.secondsIntervalMs === undefined) return `${month}/${day} ${hours}:${minutes}`;
    return `${month}/${day} ${hours}:${minutes}:${date.getSeconds().toString().padStart(2, '0')}`;
  }

  /**
   * Convert price to Y coordinate (internal use)
   */
  private priceToY(price: number, viewport: Viewport, priceHeight: number): number {
    const { margins } = this;
    const range = viewport.priceMax - viewport.priceMin;
    if (range === 0) return margins.top + priceHeight / 2;
    const ratio = (viewport.priceMax - price) / range;
    return margins.top + ratio * priceHeight;
  }

  /**
   * Get the price chart height (excluding volume area)
   */
  getPriceHeight(): number {
    const { options, margins } = this;
    const chartHeight = options.height - margins.top - margins.bottom;
    const volumeHeight = options.showVolume ? chartHeight * options.volumeHeight : 0;
    return chartHeight - volumeHeight;
  }

  /**
   * Public method to convert price to Y coordinate
   * @deprecated Use publicPriceToYWithLayout for pane-aware coordinates
   */
  publicPriceToY(price: number, viewport: Viewport): number {
    return this.priceToY(price, viewport, this.getPriceHeight());
  }

  /**
   * Public method to convert Y coordinate to price
   * @deprecated Use publicYToPriceWithLayout for pane-aware coordinates
   */
  publicYToPrice(y: number, viewport: Viewport): number {
    return this.yToPrice(y, viewport, this.getPriceHeight());
  }

  /**
   * Convert price to Y coordinate using pane-based coordinate system
   * This matches the coordinate system used by canvas rendering (panes start at Y=0)
   */
  publicPriceToYWithLayout(price: number, viewport: Viewport, layout: UnifiedPaneLayout): number {
    const computedPanes = this.computePanesLayout(layout, this.options.height);
    const mainPane = computedPanes.find((p) => p.type === 'main');
    if (!mainPane) return 0;

    // Set Y range from viewport
    mainPane.yMin = viewport.priceMin;
    mainPane.yMax = viewport.priceMax;

    return this.valueToY(price, mainPane);
  }

  /**
   * Convert Y coordinate to price using pane-based coordinate system
   * This matches the coordinate system used by canvas rendering (panes start at Y=0)
   */
  publicYToPriceWithLayout(y: number, viewport: Viewport, layout: UnifiedPaneLayout): number {
    const computedPanes = this.computePanesLayout(layout, this.options.height);
    const mainPane = computedPanes.find((p) => p.type === 'main');
    if (!mainPane) return 0;

    // Set Y range from viewport
    mainPane.yMin = viewport.priceMin;
    mainPane.yMax = viewport.priceMax;

    return this.yToValue(y, mainPane);
  }

  /**
   * The value under a y in whichever pane it lands in, with the decimals that
   * pane's own axis would use.
   *
   * Deliberately separate from `publicYToPriceWithLayout`: that one is asked for
   * a PRICE by order drags, the public crosshair event and context menus, and
   * must keep answering against the main pane wherever the cursor is. Only a
   * label that reads the pane under the cursor wants this.
   */
  publicYToPaneValueWithLayout(
    y: number,
    viewport: Viewport,
    layout: UnifiedPaneLayout,
    pricePrecision?: number,
  ): { value: number; decimals: number } {
    const computedPanes = this.computePanesLayout(layout, this.options.height);
    const pane =
      computedPanes.find((candidate) => candidate.height > 0 && y >= candidate.top && y < candidate.bottom) ??
      computedPanes.find((candidate) => candidate.type === 'main');
    if (!pane) return { value: 0, decimals: 2 };

    if (pane.type === 'main') {
      pane.yMin = viewport.priceMin;
      pane.yMax = viewport.priceMax;
    }

    const range = pane.yMax - pane.yMin;
    // Same ladder the pane's axis ticks use, so the two agree.
    const decimals =
      pane.type === 'main' && pricePrecision && pricePrecision > 0
        ? getDecimalPlacesFromPrecision(pricePrecision)
        : range >= 10
          ? 0
          : range >= 1
            ? 1
            : range >= 0.01
              ? 2
              : 3;

    return { value: this.yToValue(y, pane), decimals };
  }

  /**
   * Convert X coordinate to time
   * Used for crosshair time display and event emission
   */
  publicXToTime(x: number, viewport: Viewport): number {
    return this.xToTime(x, viewport, this.getTimeContentWidth());
  }

  /**
   * Convert time to X coordinate.
   * Used by interaction code that needs the same bar-center projection as candles.
   */
  publicTimeToX(time: number, viewport: Viewport): number {
    return this.barCentreX(time, viewport);
  }

  /**
   * The time axis spans the plot AND the price axis: candles extend under it.
   * Excluding the axis here put the crosshair a growing fraction of its width
   * left of each candle centre towards the right edge (AGT-417).
   */
  private getTimeContentWidth(): number {
    return this.options.width - this.margins.left;
  }

  /** Where the bar opening at `time` is centred: its wick, its body and the crosshair snapped to it. */
  private barCentreX(time: number, viewport: Viewport): number {
    return this.timeToX(time, viewport, this.getTimeContentWidth());
  }

  /**
   * Public accessor for formatCrosshairTime — used by ChartCore crosshair overlay
   */
  formatCrosshairTimePublic(time: number): string {
    return this.formatCrosshairTime(time);
  }

  /**
   * Public accessor for font string — used by ChartCore crosshair overlay
   */
  getFont(): string {
    return this.font;
  }

  getMeasuredValueAxisWidth(): number {
    return Math.ceil(this.valueAxisCommonLabelWidth + 4);
  }

  /**
   * Compute label bounds for price lines without rendering
   * Used by Konva layer for interactive elements
   * @deprecated Use computePriceLineLabelBoundsWithLayout for pane-aware coordinates
   */
  computePriceLineLabelBounds(priceLines: PriceLine[], viewport: Viewport): PriceLineLabelBounds[] {
    return this.calculatePriceLineLabelBounds(priceLines, viewport);
  }

  /**
   * Compute label bounds for price lines using pane-based coordinate system
   * This matches the coordinate system used by canvas rendering (panes start at Y=0)
   * Used by Konva layer for interactive elements
   */
  computePriceLineLabelBoundsWithLayout(
    priceLines: PriceLine[],
    viewport: Viewport,
    layout: UnifiedPaneLayout,
    _plots?: PlotOutput[],
    _crosshair?: { y: number; visible: boolean; color: string },
  ): PriceLineLabelBounds[] {
    const { options } = this;

    // Compute pane positions (same as canvas rendering)
    const computedPanes = this.computePanesLayout(layout, options.height);
    const mainPane = computedPanes.find((p) => p.type === 'main');

    if (!mainPane) {
      // Fallback to legacy method
      return this.calculatePriceLineLabelBounds(priceLines, viewport);
    }

    // Update main pane Y range from viewport
    mainPane.yMin = viewport.priceMin;
    mainPane.yMax = viewport.priceMax;

    // Indicator pane Y ranges are now computed by AutoScaleManager in TealchartWidget
    // and applied via ChartCore.setPaneYRanges() / getUnifiedLayout() before rendering.
    // The panes already have correct yMin/yMax values set.

    return this.computeExternalPriceLineLabelBounds(priceLines, {
      panes: computedPanes,
      priceToY: (price, pane) => this.valueToY(price, pane),
      mainPaneTop: this.margins.top,
    });
  }

  /** Render existing overlay passes against native coordinates, without candles, grids or chart chrome.
   * Behind-candle outputs and candle recoloring require a separate host draw-order capability.
   * Caller owns canvas DPR transform; every projection coordinate here is in CSS pixels. */
  renderExternalOverlayContent(input: ExternalOverlayRenderInput): void {
    if (!Number.isFinite(input.projection.barSpacingPx) || input.projection.barSpacingPx <= 0) {
      throw new Error('External overlay projection requires a positive native bar spacing');
    }
    const previous = this.externalProjection;
    this.externalProjection = input.projection;
    const passes = new Set<TealchartRenderPass>([
      'main-price-overlay-content',
      'main-overlay-content',
      'indicator-price-content',
      'indicator-content',
    ]);
    if (input.ownedPaneAxes) passes.add('indicator-axis');
    const indicatorPaneInfo =
      input.indicatorPaneInfo ??
      Object.fromEntries((input.plots ?? []).map((plot) => [plot.scriptId ?? 'unknown', { overlay: true }]));
    const routedDrawings = routeTealScriptDrawings(input.drawings ?? [], input.projection.panes);
    try {
      this.retireHiddenPaneHoverTargets(input.projection.panes);
      for (const pane of input.projection.panes) {
        if (pane.height <= 0) continue;
        this.scriptDrawingRenderers.delete(pane.id);
        this.ctx.save();
        try {
          this.ctx.beginPath();
          this.ctx.rect(0, pane.top, this.options.width, pane.height);
          this.ctx.clip();
          this.renderPaneUnified(
            pane,
            input.bars,
            input.viewport,
            undefined,
            input.executionLines,
            input.plots,
            indicatorPaneInfo,
            undefined,
            input.plotStyleOverrides,
            pane.type === 'main' ? routedDrawings.main : routedDrawings.byPaneId.get(pane.id),
            passes,
          );
        } finally {
          this.ctx.restore();
        }
      }
    } finally {
      this.externalProjection = previous;
    }
  }

  /** Existing Tealscript output tag eligibility/formatting with a native host projection.
   * These tags join native value tags and OEMS in one collision pass. */
  computeExternalIndicatorAxisLabels(
    input: Pick<ExternalOverlayRenderInput, 'bars' | 'plots' | 'indicatorPaneInfo' | 'projection'>,
    axisByPane: ReadonlyMap<string, string>,
  ): ExternalAxisLabel[] {
    if (this.options.showIndicatorOutputAxisLabels === false) return [];
    const sources = getIndicatorOutputAxisLabelSources({
      panes: input.projection.panes,
      plots: input.plots,
      indicatorPaneInfo: input.indicatorPaneInfo,
      totalBarCount: input.bars.length,
    });
    return sources.flatMap((source) => {
      const pane = input.projection.panes.find((candidate) => candidate.id === source.paneId);
      const axisId = axisByPane.get(source.paneId);
      if (!pane || !axisId) return [];
      const valueY = input.projection.valueToY(source.value, pane);
      if (!Number.isFinite(valueY) || valueY < pane.top || valueY > pane.bottom) return [];
      const text = formatIndicatorOutputAxisValue(
        source.value,
        pane.yMax - pane.yMin,
        source.precision,
        source.format,
        {
          paneType: pane.type,
          pricePrecision: this.options.pricePrecision,
        },
      );
      const font = `11px ${this.font}`;
      const measuredWidth = Math.max(
        INDICATOR_OUTPUT_AXIS_TAG_MIN_WIDTH,
        getCachedTextWidth(this.ctx, text, font) + WEB_PRICE_AXIS_TAG_SIZING.indicatorOutput.paddingX * 2,
      );
      return [
        {
          id: source.id,
          axisId,
          valueY,
          textLines: [text],
          color: source.color,
          borderColor: source.color,
          font,
          fontSize: 11,
          width: Math.ceil(this.indicatorOutputAxisTagWidthCache.resolve(source.id, measuredWidth)),
          backgroundColor: withPriceAxisTagBackgroundAlpha(this.options.backgroundColor),
          height: INDICATOR_OUTPUT_AXIS_TAG_HEIGHT,
        },
      ];
    });
  }

  /** The original output guide style with exact host bar-index anchors. */
  renderExternalIndicatorAxisGuides(
    input: Pick<ExternalOverlayRenderInput, 'bars' | 'plots' | 'indicatorPaneInfo' | 'projection'>,
    labels: readonly ExternalAxisLabel[],
  ): void {
    if (!labels.length) return;
    const owned = new Map(labels.map((label) => [label.id, label]));
    const sources = getIndicatorOutputAxisLabelSources({
      panes: input.projection.panes,
      plots: input.plots,
      indicatorPaneInfo: input.indicatorPaneInfo,
      totalBarCount: input.bars.length,
    });
    for (const source of sources) {
      const label = owned.get(source.id);
      const pane = input.projection.panes.find((candidate) => candidate.id === source.paneId);
      if (!label || !pane) continue;
      const offset = Number.isFinite(source.plotOffset ?? NaN) ? source.plotOffset! : 0;
      const sourceX = input.projection.barIndexToX(source.sourceIndex + offset);
      this.drawIndicatorOutputAxisGuide(pane, {
        sourceX,
        labelX: this.options.width - this.margins.right,
        valueY: label.valueY,
        color: label.color,
        borderColor: label.borderColor,
      });
    }
  }

  /** Host-native value tags share the existing axis collision engine with OEMS tags.
   * Host supplies exact native coordinates and formatting; scale ticks stay native. */
  layoutExternalAxisLabels(
    axes: readonly ExternalAxisDescriptor[],
    labels: readonly ExternalAxisLabel[],
    obstacles: readonly ExternalAxisObstacle[] = [],
  ): ExternalAxisLabelLayout[] {
    return layoutExternalAxisLabels(axes, labels, obstacles);
  }

  renderExternalAxisLabels(labels: readonly ExternalAxisLabelLayout[]): void {
    renderExternalAxisLabels(this.ctx, labels);
  }

  /** Use the same bounds and collision pass against an external chart's actual projection. */
  computeExternalPriceLineLabelBounds(
    priceLines: PriceLine[],
    projection: PriceLineLayoutProjection,
  ): PriceLineLabelBounds[] {
    return computeProjectedPriceLineLabelBounds(priceLines, projection, {
      font: (line) => getWebPriceLineAxisTagFont(line, this.font),
      width: (line, font) => this.measureGrowOnlyPriceLineAxisLabelWidth(line, font),
      height: (line, secondaryText) => getWebPriceLineAxisTagHeight(line, secondaryText),
    });
  }

  /** Transparent pass for the horizontal primitives the Konva manager deliberately leaves to canvas. */
  renderExternalCanvasPriceLines(bounds: PriceLineLabelBounds[], projection: PriceLineLayoutProjection): void {
    const mainPane = projection.panes.find((pane) => pane.type === 'main');
    if (!mainPane) return;
    for (const bound of bounds) {
      if (bound.axisTagOverflowCount !== undefined || !bound.renderLineOnCanvas || bound.type === 'order' || bound.type === 'position') continue;
      const pane = projection.panes.find((candidate) => candidate.id === (bound.targetPaneId ?? 'main')) ?? mainPane;
      this.drawSimplePriceLineInPane(bound, pane, 'content', bound.originalY);
    }
  }

  /**
   * Convert time to X coordinate
   */
  private timeToX(time: number, viewport: Viewport, chartWidth: number): number {
    if (this.externalProjection) return this.externalProjection.timeToX(time);
    const { margins } = this;
    const ratio = (time - viewport.startTime) / (viewport.endTime - viewport.startTime);
    return margins.left + ratio * chartWidth;
  }

  /**
   * Generate price markers that fit nicely in the available height
   * Ensures minimum pixel spacing between labels to avoid overlap
   */
  private generatePriceMarkers(viewport: Viewport, priceHeight: number): number[] {
    return generateAxisPriceMarkers(viewport, priceHeight);
  }

  /**
   * Generate time markers that fit nicely in the available width
   * Returns markers with metadata for formatting
   * Supports any zoom level - from seconds to decades
   */
  private generateTimeMarkers(viewport: Viewport, chartWidth: number): TimeAxisMarker[] {
    return generateAxisTimeMarkers(viewport, chartWidth, this.useUtcDates);
  }

  /**
   * Calculate a "nice" step value for axis labels
   */
  private calculateNiceStep(range: number, targetSteps: number): number {
    const roughStep = range / targetSteps;
    const magnitude = Math.pow(10, Math.floor(Math.log10(roughStep)));
    const normalized = roughStep / magnitude;

    let niceStep: number;
    if (normalized <= 1) niceStep = 1;
    else if (normalized <= 2) niceStep = 2;
    else if (normalized <= 5) niceStep = 5;
    else niceStep = 10;

    return niceStep * magnitude;
  }

  /**
   * Calculate nice time step for axis labels
   */
  private calculateNiceTimeStep(rangeMs: number, targetSteps: number): number {
    const roughStep = rangeMs / targetSteps;

    // Common time intervals in ms
    const intervals = [
      1000, // 1 second
      5000, // 5 seconds
      10000, // 10 seconds
      30000, // 30 seconds
      60000, // 1 minute
      300000, // 5 minutes
      600000, // 10 minutes
      900000, // 15 minutes
      1800000, // 30 minutes
      3600000, // 1 hour
      14400000, // 4 hours
      86400000, // 1 day
      604800000, // 1 week
    ];

    // Find closest interval
    for (const interval of intervals) {
      if (interval >= roughStep) {
        return interval;
      }
    }
    return intervals[intervals.length - 1];
  }

  /**
   * Format time label based on step size (TradingView style)
   * Adapts format based on zoom level - from HH:MM to just year
   */
  private formatTimeLabel(time: number, step: number, startsPeriod = false): string {
    return formatTimeAxisLabel(time, step, startsPeriod, this.useUtcDates);
  }

  /**
   * Get appropriate decimal places for a number
   */
  private getDecimalPlaces(value: number): number {
    if (value >= 1) return 0;
    if (value >= 0.1) return 1;
    if (value >= 0.01) return 2;
    if (value >= 0.001) return 3;
    if (value >= 0.0001) return 4;
    return 5;
  }

  // =========================================================================
  // Unified Pane System - New pane-aware coordinate transforms
  // =========================================================================

  /**
   * Compute pixel positions for all panes from a UnifiedPaneLayout
   */
  computePanesLayout(layout: UnifiedPaneLayout, totalHeight: number): ComputedPane[] {
    // Main pane starts at 0 so candles can draw behind the transparent top bar
    // Available height is full height minus time axis at bottom
    const availableHeight = totalHeight - layout.timeAxisHeight;
    let currentTop = 0;

    return layout.panes.map((pane) => {
      const height = availableHeight * pane.heightRatio;
      const computed: ComputedPane = {
        ...pane,
        top: currentTop,
        height,
        bottom: currentTop + height,
      };
      currentTop += height;
      return computed;
    });
  }

  /**
   * Convert a value to Y coordinate within a computed pane
   * This is the unified coordinate transform for all pane types
   */
  valueToY(value: number, pane: ComputedPane): number {
    if (this.externalProjection) return this.externalProjection.valueToY(value, pane);
    const range = pane.yMax - pane.yMin;
    if (range === 0) return pane.top + pane.height / 2;

    const ratio = (pane.yMax - value) / range;
    return pane.top + ratio * pane.height;
  }

  /**
   * Convert Y pixel position to value within a computed pane
   */
  yToValue(y: number, pane: ComputedPane): number {
    const ratio = (y - pane.top) / pane.height;
    return pane.yMax - ratio * (pane.yMax - pane.yMin);
  }

  /**
   * Find which pane contains a given Y coordinate
   */
  getPaneAtY(y: number, computedPanes: ComputedPane[]): ComputedPane | null {
    for (const pane of computedPanes) {
      if (y >= pane.top && y < pane.bottom) {
        return pane;
      }
    }
    return null;
  }

  /**
   * Render the unified pane layout - iterates through all panes and renders each
   */
  prepareRenderFrame(input: TealchartRenderFrameInput): TealchartPreparedRenderFrame {
    const { bars, viewport, layout, priceLines, precomputedPriceLineBounds, drawings } = input;
    const { options } = this;

    // Compute pixel positions for all panes
    const computedPanes = this.computePanesLayout(layout, options.height);

    // Get the main pane and update its Y range from viewport
    const mainPane = computedPanes.find((p) => p.type === 'main');
    if (mainPane) {
      mainPane.yMin = viewport.priceMin;
      mainPane.yMax = viewport.priceMax;
    }

    // Indicator pane Y ranges are now computed by AutoScaleManager in TealchartWidget
    // and applied via ChartCore.setPaneYRanges() / getUnifiedLayout() before rendering.

    // Pre-calculate label bounds for each pane (filter lines by targetPaneId)
    const allPriceLines = priceLines ? [...priceLines] : [];
    const labelBoundsByPane = new Map<string, PriceLineLabelBounds[]>();
    if (precomputedPriceLineBounds && precomputedPriceLineBounds.length > 0) {
      for (const pane of computedPanes) {
        const paneBounds = precomputedPriceLineBounds.filter((bound) => (bound.targetPaneId || 'main') === pane.id);
        if (paneBounds.length > 0) {
          labelBoundsByPane.set(pane.id, paneBounds);
        }
      }
    } else if (allPriceLines.length > 0) {
      for (const pane of computedPanes) {
        // Filter lines targeting this pane (default to 'main' if not specified)
        const paneLines = allPriceLines.filter((line) => (line.targetPaneId || 'main') === pane.id);
        if (paneLines.length > 0) {
          const bounds = this.calculatePriceLineLabelBoundsForPane(paneLines, viewport, pane);
          labelBoundsByPane.set(pane.id, bounds);
        }
      }
    }

    const routedDrawings =
      drawings && drawings.length > 0 ? routeTealScriptDrawings(drawings, computedPanes) : undefined;

    return {
      ...input,
      computedPanes,
      labelBoundsByPane,
      routedDrawings,
    };
  }

  renderPreparedFramePasses(
    frame: TealchartPreparedRenderFrame,
    passes: ReadonlySet<TealchartRenderPass> = new Set(TEALCHART_RENDER_PASSES),
    passOptions?: TealchartRenderPassOptions,
  ): void {
    const {
      bars,
      viewport,
      priceLines,
      plots,
      indicatorPaneInfo,
      plotStyleOverrides,
      executionLines,
      computedPanes,
      labelBoundsByPane,
      routedDrawings,
    } = frame;
    const paneIdFilter = passOptions?.paneIds ? new Set(passOptions.paneIds) : null;
    const valueAxisLabelLayout = this.prepareValueAxisLabelLayout(
      computedPanes,
      labelBoundsByPane,
      passOptions?.valueAxisOverscanPx,
      plots,
      indicatorPaneInfo,
      bars.length,
      bars,
      viewport,
      !!frame.precomputedPriceLineBounds,
    );

    this.retireHiddenPaneHoverTargets(computedPanes);

    // Render each pane with its specific price lines and TealScript drawings
    for (const pane of computedPanes) {
      if (paneIdFilter && !paneIdFilter.has(pane.id)) continue;
      // Maximising another pane collapses this one to zero height. The main
      // pane is deliberately unclipped, so without this its candles, markers
      // and lines smear along the seam across the pane that was maximised.
      if (pane.height <= 0) continue;
      if (passes.has(pane.type === 'main' ? 'main-overlay-content' : 'indicator-content')) {
        this.scriptDrawingRenderers.delete(pane.id);
      }
      const paneLabelBounds = labelBoundsByPane.get(pane.id) || [];
      const paneDrawings = pane.type === 'main' ? routedDrawings?.main : routedDrawings?.byPaneId.get(pane.id);
      this.renderPaneUnified(
        pane,
        bars,
        viewport,
        priceLines,
        executionLines,
        plots,
        indicatorPaneInfo,
        paneLabelBounds,
        plotStyleOverrides,
        paneDrawings,
        passes,
        passOptions,
        valueAxisLabelLayout,
      );
    }

    if (!paneIdFilter && passes.has('time-axis')) {
      this.drawTimeAxis(viewport, passOptions?.timeAxisOverscanPx);
    }
  }

  renderUnifiedPanes(
    bars: Bar[],
    viewport: Viewport,
    layout: UnifiedPaneLayout,
    priceLines?: PriceLine[],
    plots?: PlotOutput[],
    indicatorPaneInfo?: Record<string, IndicatorPaneInfo>,
    crosshair?: CrosshairState,
    plotStyleOverrides?: Map<string, PlotStyleOverride>,
    precomputedPriceLineBounds?: PriceLineLabelBounds[],
    executionLines?: ExecutionLineRenderData[],
    drawings?: DrawingOutput[],
    passes: ReadonlySet<TealchartRenderPass> = new Set(TEALCHART_RENDER_PASSES),
  ): void {
    const frame = this.prepareRenderFrame({
      bars,
      viewport,
      layout,
      priceLines,
      plots,
      indicatorPaneInfo,
      crosshair,
      plotStyleOverrides,
      precomputedPriceLineBounds,
      executionLines,
      drawings,
    });
    this.renderPreparedFramePasses(frame, passes);
  }

  /**
   * Render a single pane (dispatches based on type)
   */
  private renderPaneUnified(
    pane: ComputedPane,
    bars: Bar[],
    viewport: Viewport,
    priceLines?: PriceLine[],
    executionLines?: ExecutionLineRenderData[],
    plots?: PlotOutput[],
    indicatorPaneInfo?: Record<string, IndicatorPaneInfo>,
    labelBounds?: PriceLineLabelBounds[],
    plotStyleOverrides?: Map<string, PlotStyleOverride>,
    drawings?: DrawingOutput[],
    passes: ReadonlySet<TealchartRenderPass> = new Set(TEALCHART_RENDER_PASSES),
    passOptions?: TealchartRenderPassOptions,
    valueAxisLabelLayout?: ValueAxisLabelLayout,
  ): void {
    const { ctx, options } = this;

    // Clip to pane bounds for indicator panes only
    // Main pane is NOT clipped so candles can render under the top bar (transparent overlay)
    ctx.save();
    if (pane.type !== 'main') {
      ctx.beginPath();
      ctx.rect(0, pane.top, options.width, pane.height);
      ctx.clip();
    }

    try {
      if (pane.type === 'main') {
        this.renderMainPaneContent(
          pane,
          bars,
          viewport,
          priceLines,
          executionLines,
          plots,
          indicatorPaneInfo,
          labelBounds,
          plotStyleOverrides,
          drawings,
          passes,
          passOptions,
          valueAxisLabelLayout,
        );
      } else {
        this.renderIndicatorPaneContent(
          pane,
          bars,
          viewport,
          plots,
          indicatorPaneInfo,
          labelBounds,
          plotStyleOverrides,
          drawings,
          passes,
          passOptions,
          valueAxisLabelLayout,
        );
      }
    } finally {
      ctx.restore();
    }
  }

  /**
   * Render main pane content (candles, volume overlay, price lines, overlay plots)
   */
  private renderMainPaneContent(
    pane: ComputedPane,
    bars: Bar[],
    viewport: Viewport,
    priceLines?: PriceLine[],
    executionLines?: ExecutionLineRenderData[],
    plots?: PlotOutput[],
    indicatorPaneInfo?: Record<string, IndicatorPaneInfo>,
    labelBounds?: PriceLineLabelBounds[],
    plotStyleOverrides?: Map<string, PlotStyleOverride>,
    drawings?: DrawingOutput[],
    passes: ReadonlySet<TealchartRenderPass> = new Set(TEALCHART_RENDER_PASSES),
    passOptions?: TealchartRenderPassOptions,
    valueAxisLabelLayout?: ValueAxisLabelLayout,
  ): void {
    const { options } = this;

    if (passes.has('main-price-grid')) {
      this.renderPanePriceGrid(pane, passOptions?.valueAxisOverscanPx);
    }

    if (passes.has('main-time-grid')) {
      this.renderPaneTimeGrid(pane, viewport, passOptions?.timeAxisOverscanPx);
    }

    // Open at the top, where candles run under the transparent top bar, and at the sides, for overscan.
    const { ctx } = this;
    ctx.save();
    ctx.beginPath();
    ctx.rect(-options.width, 0, options.width * 3, pane.bottom);
    ctx.clip();

    try {
      const hideCandles = this.jailbreakManager?.hasSettingEnabled('hideCandles') ?? false;

      if (passes.has('main-price-base')) {
        // Jailbreak indicators: draw behind candles
        if (this.jailbreakManager && this.jailbreakManager.size > 0 && bars.length > 0) {
          const jailbreakArgs = this.buildJailbreakDrawArgs(bars, viewport, pane);
          if (jailbreakArgs) {
            this.jailbreakManager.drawBehindCandles(jailbreakArgs);
          }
        }

        // Draw candles (skip if a jailbreak indicator has hideCandles enabled)
        if (!hideCandles && !passOptions?.suppressMainSeries) {
          this.drawCandlesInPane(bars, viewport, pane, plots, passOptions?.timeContentOverscanPx);
        }
      }

      if (passes.has('main-volume-content') && options.showVolume && !hideCandles) {
        this.drawVolumeInPane(bars, viewport, pane, passOptions?.timeContentOverscanPx);
      }

      if (passes.has('main-price-overlay-content')) {
        this.renderOverlayIndicatorPlots(plots, indicatorPaneInfo, bars, viewport, pane, plotStyleOverrides, 'price');
      }

      if (passes.has('main-overlay-content')) {
        // Jailbreak indicators: draw after candles
        if (this.jailbreakManager && this.jailbreakManager.size > 0 && bars.length > 0) {
          const jailbreakArgs = this.buildJailbreakDrawArgs(bars, viewport, pane);
          if (jailbreakArgs) {
            this.jailbreakManager.drawAfterCandles(jailbreakArgs);
          }
        }

        // Draw overlay indicator plots (plots that share main pane Y-axis)
        this.renderOverlayIndicatorPlots(plots, indicatorPaneInfo, bars, viewport, pane, plotStyleOverrides, 'time');

        this.placedFillMarkers = [];
        if (executionLines && executionLines.length > 0) {
          this.drawExecutionMarkersInPane(executionLines, viewport, pane, hideCandles ? [] : bars);
        }

        if (drawings && drawings.length > 0) {
          const drawingPartition = partitionTealScriptDrawings(drawings);
          this.renderTealScriptDrawings(drawingPartition, bars, viewport, pane);
        }
      }
    } finally {
      ctx.restore();
    }

    if (passes.has('main-axis')) {
      this.renderPaneYAxis(pane, labelBounds, passOptions?.valueAxisOverscanPx, valueAxisLabelLayout);
    }

    const drawableLabelBounds = this.getDrawablePriceLineLabelBounds(labelBounds, priceLines);
    if (drawableLabelBounds.length > 0) {
      if (passes.has('main-price-line-content') && passes.has('main-price-line-labels')) {
        this.drawPriceLinesInPane(drawableLabelBounds, viewport, pane);
      } else {
        if (passes.has('main-price-line-content')) {
          this.drawPriceLinesInPane(drawableLabelBounds, viewport, pane, 'content');
        }
        if (passes.has('main-price-line-labels')) {
          this.drawPriceLinesInPane(drawableLabelBounds, viewport, pane, 'labels');
        }
      }
    }

    const edgeMarkers = passOptions?.tradeLineEdgeMarkers;
    if (passes.has('main-price-line-labels') && edgeMarkers && edgeMarkers.length > 0) {
      this.drawTradeLineEdgeMarkersInPane(edgeMarkers, pane);
    }
  }

  /**
   * Off-range order lines as pills at the main pane's top or bottom edge (TEAL-632). The top
   * edge starts below the overlaid top bar, as the analysis frame does.
   */
  private drawTradeLineEdgeMarkersInPane(markers: readonly TradeLineEdgeMarkerSource[], pane: ComputedPane): void {
    const { ctx, options, margins } = this;
    const font = `11px ${this.font}`;
    ctx.font = font;
    const placements = layoutTradeLineEdgeMarkers(markers, {
      top: Math.max(pane.top, margins.top),
      bottom: pane.bottom,
      right: options.width - margins.right,
      priceToY: (price) => this.valueToY(price, pane),
      measureText: (text) => ctx.measureText(text).width,
    });
    if (placements.length === 0) return;
    ctx.save();
    for (const { marker, edge, x, y, width } of placements) {
      ctx.beginPath();
      ctx.roundRect(x, y, width, TRADE_LINE_EDGE_MARKER_HEIGHT, TRADE_LINE_EDGE_MARKER_RADIUS);
      ctx.fillStyle = marker.backgroundColor;
      ctx.fill();
      ctx.strokeStyle = marker.lineColor;
      ctx.lineWidth = 1;
      ctx.stroke();
      const [x1, y1, x2, y2, x3, y3] = tradeLineEdgeMarkerArrow(edge, x, y);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.lineTo(x3, y3);
      ctx.closePath();
      ctx.fillStyle = marker.lineColor;
      ctx.fill();
      ctx.font = font;
      ctx.fillStyle = marker.textColor;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(marker.text, tradeLineEdgeMarkerTextX(x), y + TRADE_LINE_EDGE_MARKER_HEIGHT / 2);
    }
    ctx.restore();
  }

  private getDrawablePriceLineLabelBounds(
    labelBounds: readonly PriceLineLabelBounds[] | undefined,
    priceLines: readonly PriceLine[] | undefined,
  ): PriceLineLabelBounds[] {
    if (!labelBounds || labelBounds.length === 0) return [];
    if (!priceLines) return [...labelBounds];
    if (priceLines.length === 0) return [];

    const drawableLineIds = new Set(priceLines.map((line) => line.id));
    return labelBounds.filter((bound) => drawableLineIds.has(bound.lineId));
  }

  private renderOverlayIndicatorPlots(
    plots: PlotOutput[] | undefined,
    indicatorPaneInfo: Record<string, IndicatorPaneInfo> | undefined,
    bars: Bar[],
    viewport: Viewport,
    pane: ComputedPane,
    plotStyleOverrides: Map<string, PlotStyleOverride> | undefined,
    domain: 'price' | 'time',
  ): void {
    if (!plots || !indicatorPaneInfo) return;

    const overlayPlotsByScript = new Map<string, PlotOutput[]>();
    for (const plot of plots) {
      const scriptId = plot.scriptId ?? 'unknown';
      const info = indicatorPaneInfo[scriptId];
      if (info?.overlay !== false) {
        const scriptPlots = overlayPlotsByScript.get(scriptId) ?? [];
        scriptPlots.push(plot);
        overlayPlotsByScript.set(scriptId, scriptPlots);
      }
    }

    for (const [scriptId, scriptPlots] of overlayPlotsByScript) {
      const explicitPlotZOrder = indicatorPaneInfo[scriptId]?.explicitPlotZOrder;
      // Keep each script's fills, plots and levels together. An earlier price
      // pass would put default hlines beneath plots and split explicit order.
      const renderPlots = domain === 'time' ? scriptPlots : [];
      if (renderPlots.length === 0) continue;

      this.renderPlotsInComputedPane(
        renderPlots,
        scriptPlots,
        bars,
        viewport,
        pane,
        explicitPlotZOrder,
        plotStyleOverrides,
      );
    }
  }

  private retireHiddenPaneHoverTargets(panes: readonly ComputedPane[]): void {
    const visiblePaneIds = new Set(panes.filter((pane) => pane.height > 0).map((pane) => pane.id));
    for (const paneId of this.scriptDrawingRenderers.keys()) {
      if (!visiblePaneIds.has(paneId)) this.scriptDrawingRenderers.delete(paneId);
    }
    if (!panes.some((pane) => pane.type === 'main' && pane.height > 0)) this.placedFillMarkers = [];
  }

  /** Script drawing hover belongs on the crosshair canvas, without repainting plots. */
  renderTealScriptDrawingTooltip(ctx: CanvasContext, x: number, y: number): void {
    for (const renderer of [...this.scriptDrawingRenderers.values()].reverse()) {
      if (renderer.renderTooltip(ctx, x, y)) return;
    }
  }

  private renderTealScriptDrawings(
    drawingPartition: TealScriptDrawingPartition,
    bars: Bar[],
    viewport: Viewport,
    pane: ComputedPane,
  ): void {
    const renderer = new TealScriptDrawingRenderer({
      ctx: this.ctx,
      options: this.options,
      margins: this.margins,
      font: this.font,
      coordinateResolvers: this.getDrawingCoordinateResolvers(),
      getTextWidth: getCachedTextWidth,
    });
    renderer.render(drawingPartition, bars, viewport, pane);
    this.scriptDrawingRenderers.set(pane.id, renderer);
  }

  /**
   * Draw execution markers (filled orders/trades) in the main pane.
   * Markers are anchored by candle time and price, matching TradingView's
   * createExecutionShape() semantics rather than horizontal price lines.
   */
  private drawExecutionMarkersInPane(
    executionLines: ExecutionLineRenderData[],
    viewport: Viewport,
    pane: ComputedPane,
    candles: Bar[] = [],
  ): void {
    const { ctx, options, margins } = this;
    // Match candle rendering X-space, which extends under the price axis.
    // Using a narrower width here causes markers to drift proportionally when
    // the visible time range changes.
    const chartWidth = options.width - margins.left;
    if (chartWidth <= 0 || viewport.endTime <= viewport.startTime) {
      return;
    }

    this.drawFillMarkersInPane(executionLines, viewport, pane, chartWidth, candles);

    for (const execution of executionLines) {
      if (isFillMarker(execution)) continue;
      const timeMs = execution.time < 1_000_000_000_000 ? execution.time * 1000 : execution.time;
      if (timeMs < viewport.startTime || timeMs > viewport.endTime) {
        continue;
      }
      if (execution.price < pane.yMin || execution.price > pane.yMax) {
        continue;
      }

      const x = this.timeToX(timeMs, viewport, chartWidth);
      const anchorY = this.valueToY(execution.price, pane);
      const isBuy = execution.direction === 'buy';
      const arrowHeight = Math.max(8, execution.arrowHeight || 20);
      const arrowSpacing = Math.max(0, execution.arrowSpacing || 0);
      const markerCenterY = anchorY + (isBuy ? arrowSpacing : -arrowSpacing);

      if (execution.markerShape === 'caret') {
        drawCaret(ctx, { x, y: anchorY, size: arrowHeight, direction: execution.direction, color: execution.arrowColor });
        continue;
      }

      const tipY = isBuy ? markerCenterY - arrowHeight / 2 : markerCenterY + arrowHeight / 2;
      const tailY = isBuy ? markerCenterY + arrowHeight / 2 : markerCenterY - arrowHeight / 2;
      const headBaseY = isBuy ? markerCenterY - arrowHeight / 8 : markerCenterY + arrowHeight / 8;
      const headHalfWidth = Math.max(4, arrowHeight * 0.28);
      const stemHalfWidth = Math.max(1.5, arrowHeight * 0.09);

      ctx.save();
      ctx.fillStyle = execution.arrowColor;
      ctx.beginPath();
      ctx.moveTo(x, tipY);
      ctx.lineTo(x + headHalfWidth, headBaseY);
      ctx.lineTo(x + stemHalfWidth, headBaseY);
      ctx.lineTo(x + stemHalfWidth, tailY);
      ctx.lineTo(x - stemHalfWidth, tailY);
      ctx.lineTo(x - stemHalfWidth, headBaseY);
      ctx.lineTo(x - headHalfWidth, headBaseY);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      if (!execution.text) {
        continue;
      }

      const labelOffset = arrowHeight / 2 + 10;
      const textY = isBuy ? markerCenterY + labelOffset : markerCenterY - labelOffset;
      const font = execution.font?.trim() ? execution.font : `11px ${this.font}`;

      ctx.save();
      ctx.fillStyle = execution.textColor || execution.arrowColor;
      ctx.font = font;
      ctx.textAlign = 'center';
      ctx.textBaseline = isBuy ? 'top' : 'bottom';
      ctx.fillText(execution.text, x, textY);
      ctx.restore();
    }
  }

  /** Fill arrows are sized against each other on every paint, so any zoom, resize or price scale is covered. */
  private drawFillMarkersInPane(
    executionLines: ExecutionLineRenderData[],
    viewport: Viewport,
    pane: ComputedPane,
    chartWidth: number,
    candles: Bar[],
  ): void {
    const barIntervalMs = this.barIntervalMs(candles, viewport.endTime - viewport.startTime);
    const markers = executionLines.flatMap((line) => {
      if (!isFillMarker(line)) return [];
      const timeMs = line.time < 1_000_000_000_000 ? line.time * 1000 : line.time;
      const bar = line.fill?.outsideCandle && findFillBar(candles, timeMs, barIntervalMs);
      return [{ line, timeMs, bar }];
    });
    const sidesByBar = new Map<Bar, Set<string>>();
    for (const { line, bar } of markers)
      if (bar) sidesByBar.set(bar, (sidesByBar.get(bar) ?? new Set()).add(line.direction));
    const candleWidth = this.candleBodyWidth(candles, viewport);

    const placed = markers.flatMap(({ line, timeMs, bar }) => {
      const maxSize = line.arrowHeight || 20;
      const position = placeFillMarker(
        line.direction,
        this.timeToX(timeMs, viewport, chartWidth),
        this.valueToY(line.price, pane),
        bar && {
          candle: {
            center: this.barCentreX(bar.time, viewport),
            width: candleWidth,
            high: this.valueToY(bar.high, pane),
            low: this.valueToY(bar.low, pane),
          },
          sharesCandle: sidesByBar.get(bar)!.size > 1,
          maxSize,
          pane,
        },
      );
      return Number.isFinite(position.x) && Number.isFinite(position.tipY)
        ? [{ ...position, line, maxSize, shownAt: position.dash && bar ? bar.time : timeMs }]
        : [];
    });
    if (placed.length === 0) return;
    const fits = fitFillMarkers(
      placed.map(({ line, maxSize, x, tipY }) => ({
        side: line.direction,
        orderCount: line.fill?.orderCount ?? 1,
        maxSize,
        x,
        y: tipY,
      })),
    );
    this.placedFillMarkers = placed.flatMap(({ line, shownAt, x, tipY, dash }, index) => {
      if (shownAt < viewport.startTime || shownAt > viewport.endTime) return [];
      const isPriceInView = line.price >= pane.yMin && line.price <= pane.yMax;
      if (!isPriceInView && !(dash && tipY >= pane.top && tipY <= pane.bottom)) return [];
      const fit = fits[index];
      return [{ line, fit, x, y: fit.isDot ? tipY : getFillArrowCenterY(tipY, line.direction, fit.size), dash }];
    });
    for (const marker of this.placedFillMarkers) drawFillMarker(this.ctx, marker, this.options.backgroundColor);
    for (const marker of this.placedFillMarkers) drawFillCount(this.ctx, marker, this.options.backgroundColor);
  }

  /**
   * Tooltip groups for the fill arrows under the pointer, as last painted. Pass the pointer
   * itself, not the crosshair, which snaps to a bar. Hosts draw them with `drawJailbreakTooltipGroups`.
   */
  getFillTooltips(x: number, y: number): CrossHairTooltip[][] {
    return hitFillMarkers(this.placedFillMarkers, x, y).flatMap(({ line }) =>
      line.fill
        ? [
            getFillTooltip({ ...line.fill, side: line.direction, price: line.price }, line.arrowColor, {
              pricePrecision: this.options.pricePrecision,
              ...this.options.fillTooltip,
            }),
          ]
        : [],
    );
  }

  /**
   * Build IndicatorDrawArgs for jailbreak indicators from current render state.
   * Returns null if data is insufficient.
   */
  private buildJailbreakDrawArgs(
    bars: Bar[],
    viewport: Viewport,
    pane: ComputedPane,
  ): Omit<import('./jailbreak/types').IndicatorDrawArgs, 'settings'> | null {
    const { ctx, options, margins } = this;
    const priceHeight = pane.height;
    // Use same extended width as drawCandlesInPane — goes under price axis
    const chartWidth = options.width - margins.left;

    const priceToCoord = (price: number): number => {
      const ratio = (pane.yMax - price) / (pane.yMax - pane.yMin);
      return pane.top + ratio * priceHeight;
    };
    const coordToPrice = (coord: number): number => {
      const ratio = (coord - pane.top) / priceHeight;
      return pane.yMax - ratio * (pane.yMax - pane.yMin);
    };
    const timeToX = (time: number): number => {
      const ratio = (time - viewport.startTime) / (viewport.endTime - viewport.startTime);
      return margins.left + ratio * chartWidth;
    };

    const candleCoords = computeCandleCoordinates(
      bars,
      viewport,
      chartWidth,
      priceToCoord,
      timeToX,
      options.minCandleWidth,
      // Indicators must get the slots the candles were drawn in (TEAL-847).
      this.secondsIntervalMs === undefined ? undefined : this.getSlotWidth(bars, viewport, chartWidth),
    );

    // Convert bar timestamps from ms to seconds for indicator compatibility
    const barsInSeconds: Bar[] = bars.map((b) => ({
      ...b,
      time: Math.floor(b.time / 1000),
    }));

    // Get native CanvasRenderingContext2D for jailbreak indicators
    // (they need full canvas API including createLinearGradient, drawImage etc.)
    const nativeCtx =
      'getNativeContext' in ctx
        ? ((ctx as any).getNativeContext() as CanvasRenderingContext2D)
        : (ctx as unknown as CanvasRenderingContext2D);

    return {
      ctx: nativeCtx,
      bars: barsInSeconds,
      candleCoords,
      exchange: options.exchange ?? '',
      symbol: options.symbol ?? '',
      resolutionString: options.resolutionString ?? '',
      chartWidth: options.width,
      chartHeight: options.height,
      priceToCoord,
      coordToPrice,
    };
  }

  /**
   * Horizontal divider at the top edge of a pane. Rendered brighter than the
   * grid (textColor at low alpha) so it reads as the draggable pane boundary
   * without competing with grid lines.
   */
  private drawPaneSeparatorLine(topY: number): void {
    const { ctx, options } = this;
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = options.textColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, topY);
    ctx.lineTo(options.width, topY);
    ctx.stroke();
    ctx.restore();
  }

  /**
   * Render indicator pane content
   */
  private renderIndicatorPaneContent(
    pane: ComputedPane,
    bars: Bar[],
    viewport: Viewport,
    plots?: PlotOutput[],
    indicatorPaneInfo?: Record<string, IndicatorPaneInfo>,
    labelBounds?: PriceLineLabelBounds[],
    plotStyleOverrides?: Map<string, PlotStyleOverride>,
    drawings?: DrawingOutput[],
    passes: ReadonlySet<TealchartRenderPass> = new Set(TEALCHART_RENDER_PASSES),
    passOptions?: TealchartRenderPassOptions,
    valueAxisLabelLayout?: ValueAxisLabelLayout,
  ): void {
    const { ctx, options } = this;

    if (passes.has('pane-chrome')) {
      ctx.fillStyle = options.backgroundColor;
      ctx.fillRect(0, pane.top, options.width, pane.height);

      // Draw pane separator at top (draggable resize boundary)
      this.drawPaneSeparatorLine(pane.top);
    }

    // Note: Indicator legend is now rendered as React overlay in ChartContainer
    // for proper hover/click interactions (eye, settings, trash buttons)

    if (passes.has('indicator-price-grid')) {
      this.renderPanePriceGrid(pane, passOptions?.valueAxisOverscanPx);
    }

    if (passes.has('indicator-time-grid')) {
      this.renderPaneTimeGrid(pane, viewport, passOptions?.timeAxisOverscanPx);
    }

    if (passes.has('indicator-price-content')) {
      this.renderIndicatorPanePlots(pane, bars, viewport, plots, indicatorPaneInfo, plotStyleOverrides, 'price');
    }

    if (passes.has('indicator-content')) {
      this.renderIndicatorPanePlots(pane, bars, viewport, plots, indicatorPaneInfo, plotStyleOverrides, 'time');

      if (drawings && drawings.length > 0) {
        const drawingPartition = partitionTealScriptDrawings(drawings);
        this.renderTealScriptDrawings(drawingPartition, bars, viewport, pane);
      }
    }

    if (passes.has('indicator-axis')) {
      this.renderPaneYAxis(pane, labelBounds, passOptions?.valueAxisOverscanPx, valueAxisLabelLayout);
    }

    const drawableLabelBounds = this.getDrawablePriceLineLabelBounds(labelBounds, undefined);
    if (passes.has('indicator-price-lines') && drawableLabelBounds.length > 0) {
      this.drawPriceLinesInPane(drawableLabelBounds, viewport, pane);
    }
  }

  /**
   * Render grid lines within a pane
   */
  private renderPaneGrid(pane: ComputedPane, viewport: Viewport): void {
    this.renderPanePriceGrid(pane);
    this.renderPaneTimeGrid(pane, viewport);
  }

  private renderIndicatorPanePlots(
    pane: ComputedPane,
    bars: Bar[],
    viewport: Viewport,
    plots: PlotOutput[] | undefined,
    indicatorPaneInfo: Record<string, IndicatorPaneInfo> | undefined,
    plotStyleOverrides: Map<string, PlotStyleOverride> | undefined,
    domain: 'price' | 'time',
  ): void {
    if (!plots || !pane.indicatorIds) return;

    if (isTealchartPlotDebugEnabled()) {
      console.info('[tealchart:plots] renderer indicatorPanePlots', {
        domain,
        pane: {
          id: pane.id,
          type: pane.type,
          indicatorIds: pane.indicatorIds,
          yMin: pane.yMin,
          yMax: pane.yMax,
          top: pane.top,
          height: pane.height,
        },
        inputPlotCount: plots.length,
        plots: summarizePlotsForDebug(plots.filter((plot) => pane.indicatorIds?.includes(plot.scriptId ?? 'unknown'))),
      });
    }

    const plotsByScript = new Map<string, PlotOutput[]>();
    for (const plot of plots) {
      const scriptId = plot.scriptId ?? 'unknown';
      if (pane.indicatorIds.includes(scriptId)) {
        const scriptPlots = plotsByScript.get(scriptId) ?? [];
        scriptPlots.push(plot);
        plotsByScript.set(scriptId, scriptPlots);
      }
    }

    for (const [scriptId, scriptPlots] of plotsByScript) {
      // Plot-group precedence is independent of the price/time cache split.
      const renderPlots = domain === 'time' ? scriptPlots : [];
      if (renderPlots.length === 0) continue;

      if (isTealchartPlotDebugEnabled()) {
        console.info('[tealchart:plots] renderer indicatorPaneRenderPlots', {
          domain,
          scriptId,
          paneId: pane.id,
          yMin: pane.yMin,
          yMax: pane.yMax,
          renderPlotCount: renderPlots.length,
          renderPlots: summarizePlotsForDebug(renderPlots),
        });
      }

      this.renderPlotsInComputedPane(
        renderPlots,
        scriptPlots,
        bars,
        viewport,
        pane,
        indicatorPaneInfo?.[scriptId]?.explicitPlotZOrder,
        plotStyleOverrides,
      );
    }
  }

  /**
   * Render horizontal value grid lines within a pane.
   */
  private renderPanePriceGrid(pane: ComputedPane, valueAxisOverscanPx = 0): void {
    const { ctx, options, margins } = this;

    ctx.strokeStyle = options.gridColor;
    ctx.lineWidth = 1;

    if (pane.height <= 0) return;

    const overscanPx = Math.max(0, valueAxisOverscanPx);
    const valuePerPixel = (pane.yMax - pane.yMin) / pane.height;
    const yMin = pane.yMin - valuePerPixel * overscanPx;
    const yMax = pane.yMax + valuePerPixel * overscanPx;
    const gridLines = this.generatePaneGridLines(yMin, yMax, pane.height + overscanPx * 2);
    for (const value of gridLines) {
      const y = this.valueToY(value, pane);
      if (y >= pane.top - overscanPx && y <= pane.bottom + overscanPx) {
        ctx.beginPath();
        ctx.moveTo(margins.left, y);
        ctx.lineTo(options.width, y); // Extend under Y-axis for transparency
        ctx.stroke();
      }
    }
  }

  /**
   * Render vertical time grid lines within a pane.
   */
  private renderPaneTimeGrid(pane: ComputedPane, viewport: Viewport, timeAxisOverscanPx = 0): void {
    const { ctx, options, margins } = this;
    const chartWidth = options.width - margins.left;
    if (chartWidth <= 0) return;
    const overscanPx = Math.max(0, timeAxisOverscanPx);
    const timePerPixel = (viewport.endTime - viewport.startTime) / chartWidth;
    const markerViewport = {
      ...viewport,
      startTime: viewport.startTime - timePerPixel * overscanPx,
      endTime: viewport.endTime + timePerPixel * overscanPx,
    };

    ctx.strokeStyle = options.gridColor;
    ctx.lineWidth = 1;

    const timeMarkers = this.generateTimeMarkers(markerViewport, chartWidth + overscanPx * 2);
    for (const { time } of timeMarkers) {
      const x = this.timeToX(time, viewport, chartWidth);
      if (x < margins.left - overscanPx || x > options.width + overscanPx) continue;
      ctx.beginPath();
      ctx.moveTo(x, pane.top);
      ctx.lineTo(x, pane.bottom);
      ctx.stroke();
    }
  }

  /**
   * Render Y-axis labels for a pane
   */
  private renderPaneYAxis(
    pane: ComputedPane,
    priceLineBounds?: PriceLineLabelBounds[],
    valueAxisOverscanPx = 0,
    valueAxisLabelLayout?: ValueAxisLabelLayout,
  ): void {
    const { ctx, options } = this;

    const labels = this.computePaneYAxisLabels(pane, priceLineBounds, valueAxisOverscanPx, valueAxisLabelLayout);

    ctx.font = `11px ${this.font}`;
    ctx.textBaseline = 'middle';

    for (const label of labels) {
      if (label.kind === 'indicator-output') {
        const height = label.height ?? INDICATOR_OUTPUT_AXIS_TAG_HEIGHT;
        const tagY = label.y - height / 2;
        this.drawIndicatorOutputAxisGuide(pane, label);
        ctx.beginPath();
        ctx.fillStyle = label.backgroundColor ?? options.backgroundColor;
        ctx.roundRect(label.labelX, tagY, label.labelWidth, height, 2);
        ctx.fill();
        ctx.beginPath();
        ctx.strokeStyle = label.borderColor ?? label.color;
        ctx.lineWidth = 1;
        ctx.roundRect(label.labelX, tagY, label.labelWidth, height, 2);
        ctx.stroke();
      }
      ctx.fillStyle = label.color;
      ctx.textAlign = label.textAlign;
      ctx.fillText(label.text, label.x, label.y);
    }
  }

  private drawIndicatorOutputAxisGuide(
    pane: ComputedPane,
    label: Pick<ValueAxisLabelRenderData, 'sourceX' | 'labelX' | 'valueY' | 'color' | 'borderColor'>,
  ): void {
    const { ctx, margins } = this;
    const endX = label.labelX;
    const sourceX = Number.isFinite(label.sourceX ?? NaN) ? label.sourceX! : undefined;
    if (sourceX == null) return;
    if (sourceX >= endX) return;

    const startX = Math.max(margins.left, sourceX);
    if (endX <= startX) return;

    const y = Math.round(label.valueY) + 0.5;
    if (y < pane.top || y > pane.bottom) return;

    ctx.save();
    ctx.beginPath();
    ctx.rect(startX, pane.top, endX - startX, pane.height);
    ctx.clip();
    ctx.globalAlpha = 0.65;
    ctx.strokeStyle = label.borderColor ?? label.color;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(startX, y);
    ctx.lineTo(endX, y);
    ctx.stroke();
    ctx.restore();
  }

  computeYAxisLabelsForPreparedFrame(
    frame: TealchartPreparedRenderFrame,
    paneId = 'main',
    valueAxisOverscanPx = 0,
  ): ValueAxisLabelRenderData[] {
    const pane = frame.computedPanes.find((computedPane) => computedPane.id === paneId);
    if (!pane) return [];
    const valueAxisLabelLayout = this.prepareValueAxisLabelLayout(
      frame.computedPanes,
      frame.labelBoundsByPane,
      valueAxisOverscanPx,
      frame.plots,
      frame.indicatorPaneInfo,
      frame.bars?.length,
      frame.bars,
      frame.viewport,
    );
    return this.computePaneYAxisLabels(
      pane,
      frame.labelBoundsByPane.get(pane.id),
      valueAxisOverscanPx,
      valueAxisLabelLayout,
    );
  }

  private prepareValueAxisLabelLayout(
    computedPanes: ComputedPane[],
    labelBoundsByPane: Map<string, PriceLineLabelBounds[]>,
    valueAxisOverscanPx = 0,
    plots?: PlotOutput[],
    indicatorPaneInfo?: Record<string, IndicatorPaneInfo>,
    totalBarCount?: number,
    bars?: readonly Bar[],
    viewport?: Viewport,
    collapseTradeTags = true,
  ): ValueAxisLabelLayout {
    const paneLabelWidths = new Map<string, number>();
    const indicatorOutputLabelsByPane = this.getIndicatorOutputLabelsByPane(
      computedPanes,
      plots,
      indicatorPaneInfo,
      totalBarCount,
      bars,
      viewport,
    );
    let commonLabelWidth = this.valueAxisCommonLabelWidth;

    for (const pane of computedPanes) {
      const measuredLabels = this.measurePaneYAxisLabels(
        pane,
        labelBoundsByPane.get(pane.id),
        valueAxisOverscanPx,
        indicatorOutputLabelsByPane.get(pane.id),
        collapseTradeTags,
      );
      const measuredWidth =
        measuredLabels.length > 0 ? Math.ceil(Math.max(...measuredLabels.map((label) => label.textWidth))) : 0;
      const previousPaneWidth = this.valueAxisPaneLabelWidths.get(pane.id) ?? 0;
      const paneLabelWidth = Math.max(previousPaneWidth, measuredWidth);

      this.valueAxisPaneLabelWidths.set(pane.id, paneLabelWidth);
      paneLabelWidths.set(pane.id, paneLabelWidth);
      commonLabelWidth = Math.max(commonLabelWidth, paneLabelWidth);
    }

    this.valueAxisCommonLabelWidth = commonLabelWidth;

    return {
      collapseTradeTags,
      commonLabelWidth,
      indicatorOutputLabelsByPane,
      paneLabelWidths,
    };
  }

  private getIndicatorOutputLabelsByPane(
    computedPanes: ComputedPane[],
    plots?: PlotOutput[],
    indicatorPaneInfo?: Record<string, IndicatorPaneInfo>,
    totalBarCount?: number,
    bars?: readonly Bar[],
    viewport?: Viewport,
  ): Map<string, IndicatorOutputAxisLabelSource[]> {
    const labelsByPane = new Map<string, IndicatorOutputAxisLabelSource[]>();
    if (this.options.showIndicatorOutputAxisLabels === false) return labelsByPane;

    const outputLabels = getIndicatorOutputAxisLabelSources({
      indicatorPaneInfo,
      panes: computedPanes,
      plots,
      totalBarCount,
    });

    for (const label of outputLabels) {
      const sourceX = this.resolveIndicatorOutputSourceX(label, bars, viewport);
      const paneLabels = labelsByPane.get(label.paneId) ?? [];
      paneLabels.push({ ...label, sourceX });
      labelsByPane.set(label.paneId, paneLabels);
    }

    return labelsByPane;
  }

  private resolveIndicatorOutputSourceX(
    label: Pick<IndicatorOutputAxisLabelSource, 'plotOffset' | 'sourceIndex'>,
    bars: readonly Bar[] | undefined,
    viewport: Viewport | undefined,
  ): number | undefined {
    if (!bars || !viewport) return undefined;
    const sourceTime = resolveIndicatorOutputSourceTime({
      bars,
      plotOffset: label.plotOffset,
      sourceIndex: label.sourceIndex,
    });
    if (!Number.isFinite(sourceTime ?? NaN)) return undefined;

    const chartWidth = this.options.width - this.margins.left;
    return this.timeToX(sourceTime!, viewport, chartWidth);
  }

  private measurePaneYAxisLabels(
    pane: ComputedPane,
    priceLineBounds?: PriceLineLabelBounds[],
    valueAxisOverscanPx = 0,
    indicatorOutputLabels: readonly IndicatorOutputAxisLabelSource[] = [],
    collapseTradeTags = true,
  ): MeasuredValueAxisLabel[] {
    const { options, margins } = this;

    if (pane.height <= 0) return [];

    const overscanPx = Math.max(0, valueAxisOverscanPx);
    const valuePerPixel = (pane.yMax - pane.yMin) / pane.height;
    const yMin = pane.yMin - valuePerPixel * overscanPx;
    const yMax = pane.yMax + valuePerPixel * overscanPx;
    const gridLines = this.generatePaneGridLines(yMin, yMax, pane.height + overscanPx * 2);

    // Calculate decimals based on range
    const range = pane.yMax - pane.yMin;
    let decimals: number;
    if (pane.type === 'main' && options.pricePrecision && options.pricePrecision > 0) {
      decimals = getDecimalPlacesFromPrecision(options.pricePrecision);
    } else {
      decimals = range >= 10 ? 0 : range >= 1 ? 1 : range >= 0.01 ? 2 : 3;
    }
    const formatter = getNumberFormatter(decimals);

    const textFont = `11px ${this.font}`;
    const measuredLabels: MeasuredValueAxisLabel[] = [];
    // For main pane, labels should stay below the transparent top bar (safe zone)
    const visibleTop = pane.type === 'main' ? margins.top : pane.top;
    const outputLabels = this.measureIndicatorOutputYAxisLabels(
      pane,
      indicatorOutputLabels,
      visibleTop,
      textFont,
      priceLineBounds,
      collapseTradeTags,
    );
    const outputAvoidanceRanges = outputLabels.map((label) => ({
      bottom: label.y + (label.height ?? INDICATOR_OUTPUT_AXIS_TAG_HEIGHT) / 2 + 3,
      top: label.y - (label.height ?? INDICATOR_OUTPUT_AXIS_TAG_HEIGHT) / 2 - 3,
    }));

    for (const value of gridLines) {
      const y = this.valueToY(value, pane);

      // Skip if outside visible bounds (respecting top bar safe zone for main pane)
      if (y < visibleTop - overscanPx || y > pane.bottom + overscanPx) continue;

      // Skip if would overlap with price line labels (main pane only)
      if (priceLineBounds) {
        const wouldOverlap = priceLineBounds.some((bound) => {
          if (bound.axisTagHidden) return false;
          const labelTop = bound.adjustedY - bound.height / 2;
          const labelBottom = bound.adjustedY + bound.height / 2;
          return y >= labelTop - 8 && y <= labelBottom + 8;
        });
        if (wouldOverlap) continue;
      }

      if (outputAvoidanceRanges.some((range) => y >= range.top && y <= range.bottom)) continue;

      const text = formatter.format(value);
      measuredLabels.push({
        id: `${pane.id}:value-axis:${value}`,
        paneId: pane.id,
        value,
        text,
        textWidth: getCachedTextWidth(this.ctx, text, textFont),
        kind: 'tick',
        valueY: y,
        y,
        color: options.textColor,
        fontSize: WEB_PRICE_AXIS_TAG_SIZING.other.fontSize,
      });
    }

    return [...measuredLabels, ...outputLabels];
  }

  private measureIndicatorOutputYAxisLabels(
    pane: ComputedPane,
    outputLabels: readonly IndicatorOutputAxisLabelSource[],
    visibleTop: number,
    textFont: string,
    priceLineBounds: PriceLineLabelBounds[] = [],
    collapseTradeTags = true,
  ): MeasuredValueAxisLabel[] {
    if (outputLabels.length === 0) return [];

    const range = pane.yMax - pane.yMin;
    const measured: MeasuredValueAxisLabel[] = [];
    for (const output of outputLabels) {
      if (output.value < pane.yMin || output.value > pane.yMax) continue;

      const y = this.valueToY(output.value, pane);
      if (y < visibleTop || y > pane.bottom) continue;

      const valueText = formatIndicatorOutputAxisValue(output.value, range, output.precision, output.format, {
        paneType: pane.type,
        pricePrecision: this.options.pricePrecision,
      });
      const text = this.options.showIndicatorOutputAxisLabelTitles && output.title ? `${output.title} ${valueText}` : valueText;
      const measuredTagWidth = Math.max(
        INDICATOR_OUTPUT_AXIS_TAG_MIN_WIDTH,
        getCachedTextWidth(this.ctx, text, textFont) + WEB_PRICE_AXIS_TAG_SIZING.indicatorOutput.paddingX * 2,
      );
      const tagWidth = this.indicatorOutputAxisTagWidthCache.resolve(output.id, measuredTagWidth);
      measured.push({
        id: output.id,
        paneId: pane.id,
        value: output.value,
        text,
        textWidth: tagWidth,
        kind: 'indicator-output',
        backgroundColor: withPriceAxisTagBackgroundAlpha(this.options.backgroundColor),
        borderColor: output.color,
        valueY: y,
        y,
        color: output.color,
        fontSize: WEB_PRICE_AXIS_TAG_SIZING.indicatorOutput.fontSize,
        height: INDICATOR_OUTPUT_AXIS_TAG_HEIGHT,
        sourceX: output.sourceX,
      });
    }

    return this.resolveIndicatorOutputYAxisLabelCollisions(measured, pane, visibleTop, priceLineBounds, collapseTradeTags);
  }

  private resolveIndicatorOutputYAxisLabelCollisions(
    labels: MeasuredValueAxisLabel[],
    pane: ComputedPane,
    visibleTop: number,
    priceLineBounds: PriceLineLabelBounds[] = [],
    collapseTradeTags = true,
  ): MeasuredValueAxisLabel[] {
    if (labels.length === 0 && priceLineBounds.length === 0) return labels;
    if (collapseTradeTags && priceLineBounds.some(isTradeAxisTag)) {
      const resolved = layoutTradeAxisTags(priceLineBounds, visibleTop, pane.bottom, labels.map((label) => ({
        id: `indicator-output:${label.id}`, originalY: label.valueY ?? label.y,
        height: label.height ?? INDICATOR_OUTPUT_AXIS_TAG_HEIGHT, role: 'readout',
      })), pane.top, pane.id);
      const byId = new Map(resolved.map((tag) => [tag.id, tag]));
      return labels.filter((label) => {
        const tag = byId.get(`indicator-output:${label.id}`);
        if (!tag || tag.hidden) return false;
        label.y = tag.centerY;
        return true;
      }).sort((a, b) => a.y - b.y);
    }


    type OutputCollisionBounds = LabelBounds & {
      outputLabel?: MeasuredValueAxisLabel;
      priceLineBound?: PriceLineLabelBounds;
    };

    const outputBounds: OutputCollisionBounds[] = labels.map((label) => {
      const height = label.height ?? INDICATOR_OUTPUT_AXIS_TAG_HEIGHT;
      return {
        id: `indicator-output:${label.id}`,
        originalY: label.y,
        adjustedY: label.y,
        height: height + INDICATOR_OUTPUT_AXIS_TAG_GAP,
        outputLabel: label,
      };
    });

    const priceLineCollisionBounds: OutputCollisionBounds[] = priceLineBounds
      .filter((bound) => !bound.floatingLabel)
      .map((bound) => ({
        id: `price-line:${bound.lineId}`,
        originalY: bound.originalY,
        adjustedY: bound.adjustedY,
        height: bound.height + INDICATOR_OUTPUT_AXIS_TAG_GAP,
        priority: bound.fixed === true ? 10_000 : 0,
        fixed: bound.fixed === true,
        priceLineBound: bound,
      }));

    const collisionBounds = [...priceLineCollisionBounds, ...outputBounds];
    resolveLabelCollisionsWithinBounds(collisionBounds, visibleTop, pane.bottom);

    for (const bound of priceLineCollisionBounds) {
      if (!bound.priceLineBound) continue;
      if (bound.priceLineBound.fixed === true) continue;
      bound.priceLineBound.adjustedY = bound.adjustedY;
    }

    for (const bound of outputBounds) {
      if (!bound.outputLabel) continue;
      bound.outputLabel.y = bound.adjustedY;
    }

    return [...labels].sort((a, b) => a.y - b.y);
  }

  private computePaneYAxisLabels(
    pane: ComputedPane,
    priceLineBounds?: PriceLineLabelBounds[],
    valueAxisOverscanPx = 0,
    valueAxisLabelLayout?: ValueAxisLabelLayout,
  ): ValueAxisLabelRenderData[] {
    const { options } = this;
    const measuredLabels = this.measurePaneYAxisLabels(
      pane,
      priceLineBounds,
      valueAxisOverscanPx,
      valueAxisLabelLayout?.indicatorOutputLabelsByPane.get(pane.id),
      valueAxisLabelLayout?.collapseTradeTags,
    );

    if (measuredLabels.length === 0) return [];

    let labelLayout = valueAxisLabelLayout;
    if (!labelLayout) {
      const measuredWidth = Math.ceil(Math.max(...measuredLabels.map((label) => label.textWidth)));
      const paneLabelWidth = Math.max(this.valueAxisPaneLabelWidths.get(pane.id) ?? 0, measuredWidth);
      this.valueAxisPaneLabelWidths.set(pane.id, paneLabelWidth);
      this.valueAxisCommonLabelWidth = Math.max(this.valueAxisCommonLabelWidth, paneLabelWidth);
      labelLayout = {
        commonLabelWidth: this.valueAxisCommonLabelWidth,
        indicatorOutputLabelsByPane: new Map(),
        paneLabelWidths: new Map([[pane.id, paneLabelWidth]]),
      };
    }

    const commonLabelWidth = labelLayout.commonLabelWidth;
    const labelRightEdge = options.width - 4;
    const axisLabelX = Math.min(options.width - this.margins.right, labelRightEdge - commonLabelWidth);
    const axisLabelWidth = Math.max(0, labelRightEdge - axisLabelX);

    return measuredLabels.map((label) => {
      const labelWidth = label.kind === 'indicator-output' ? Math.ceil(label.textWidth) : axisLabelWidth;
      const labelX = axisLabelX;
      const textAlign = label.kind === 'indicator-output' ? 'center' : 'left';
      return {
        id: label.id,
        paneId: label.paneId,
        value: label.value,
        text: label.text,
        x: textAlign === 'center' ? labelX + labelWidth / 2 : labelX,
        labelX,
        labelWidth,
        kind: label.kind,
        backgroundColor: label.backgroundColor,
        borderColor: label.borderColor,
        height: label.height,
        textAlign,
        valueY: label.valueY,
        y: label.y,
        color: label.color,
        fontSize: label.fontSize,
        sourceX: label.sourceX,
      };
    });
  }

  /**
   * Draw candles within a specific pane
   */
  private resolveBarColorOverride(plots: PlotOutput[] | undefined, barIndex: number, barCount: number): string | null {
    if (!plots) return null;

    let override: string | null = null;
    for (const plot of plots) {
      if (plot.type !== 'barcolor' || !Array.isArray(plot.color)) continue;
      const sourceIndex = barIndex - (Number.isFinite(plot.offset) ? plot.offset! : 0);
      if (sourceIndex < 0 || sourceIndex >= barCount) continue;
      if (!this.shouldRenderPlot(plot) || !this.shouldRenderPlotBar(plot, { length: barCount }, sourceIndex)) continue;
      const color = plot.color[sourceIndex];
      if (color) {
        override = color;
      }
    }
    return override;
  }

  /** Native hosts use the same barcolor visibility/precedence rules to style their candles. */
  getExternalBarColors(plots: PlotOutput[] | undefined, barCount: number): Array<{ index: number; color: string }> {
    const colors: Array<{ index: number; color: string }> = [];
    for (let index = 0; index < barCount; index++) {
      const color = this.resolveBarColorOverride(plots, index, barCount);
      if (color) colors.push({ index, color });
    }
    return colors;
  }

  private drawCandlesInPane(
    bars: Bar[],
    viewport: Viewport,
    pane: ComputedPane,
    plots?: PlotOutput[],
    timeContentOverscanPx = 0,
  ): void {
    const { ctx, options } = this;
    // Use extended width that goes under the price axis for transparency effect
    const chartWidth = this.getTimeContentWidth();
    if (chartWidth <= 0) return;

    const pixelsPerMs = chartWidth / (viewport.endTime - viewport.startTime);
    const candleWidth = this.candleBodyWidth(bars, viewport);
    const overscanTime = Math.max(0, timeContentOverscanPx) / pixelsPerMs;
    const minVisibleTime = viewport.startTime - overscanTime;
    const maxVisibleTime = viewport.endTime + overscanTime;

    for (const [barIndex, bar] of bars.entries()) {
      if (bar.time < minVisibleTime || bar.time > maxVisibleTime) continue;

      const x = this.barCentreX(bar.time, viewport);
      const isUp = bar.close >= bar.open;
      const color =
        this.resolveBarColorOverride(plots, barIndex, bars.length) ?? (isUp ? options.upColor : options.downColor);

      // Wick
      const highY = this.valueToY(bar.high, pane);
      const lowY = this.valueToY(bar.low, pane);

      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, highY);
      ctx.lineTo(x, lowY);
      ctx.stroke();

      // Body
      const openY = this.valueToY(bar.open, pane);
      const closeY = this.valueToY(bar.close, pane);
      const bodyTop = Math.min(openY, closeY);
      const bodyHeight = Math.max(1, Math.abs(closeY - openY));

      ctx.fillStyle = color;
      ctx.fillRect(x - candleWidth / 2, bodyTop, candleWidth, bodyHeight);
    }
  }

  private candleBodyWidth(bars: Bar[], viewport: Viewport): number {
    const viewportTimeRange = viewport.endTime - viewport.startTime;
    const barInterval = this.barIntervalMs(bars, viewportTimeRange);
    const slotWidth =
      this.externalProjection?.barSpacingPx ?? barInterval * (this.getTimeContentWidth() / viewportTimeRange);
    const spacingRatio = 0.2;
    return Math.max(this.options.minCandleWidth, slotWidth * (1 - spacingRatio));
  }

  /**
   * Draw volume overlay within the main pane (bottom portion)
   */
  private drawVolumeInPane(bars: Bar[], viewport: Viewport, pane: ComputedPane, timeContentOverscanPx = 0): void {
    const { ctx, options, margins } = this;
    // Use extended width that goes under the price axis for transparency effect
    const chartWidth = options.width - margins.left;
    if (chartWidth <= 0) return;

    const volumeHeight = pane.height * MAIN_VOLUME_OVERLAY_RATIO;

    const maxVolume = getMaxVolumeInWindow(bars, viewport.startTime, viewport.endTime, 0);
    if (maxVolume === 0) return;

    // Calculate bar width
    const viewportTimeRange = viewport.endTime - viewport.startTime;
    const barInterval = this.barIntervalMs(bars, viewportTimeRange);

    const pixelsPerMs = chartWidth / viewportTimeRange;
    const slotWidth = this.externalProjection?.barSpacingPx ?? barInterval * pixelsPerMs;
    const spacingRatio = 0.2;
    const barWidth = Math.max(options.minCandleWidth, slotWidth * (1 - spacingRatio));
    const overscanTime = Math.max(0, timeContentOverscanPx) / pixelsPerMs;
    const minVisibleTime = viewport.startTime - overscanTime;
    const maxVisibleTime = viewport.endTime + overscanTime;

    for (const bar of bars) {
      if (bar.time < minVisibleTime || bar.time > maxVisibleTime) continue;

      const x = this.timeToX(bar.time, viewport, chartWidth);
      const isUp = bar.close >= bar.open;
      const color = isUp ? options.upColor : options.downColor;
      // Overscanned bars are outside the scale, so they stop at the top of the strip.
      const barHeight = Math.min(1, bar.volume / maxVolume) * volumeHeight * 0.8;

      ctx.fillStyle = color;
      ctx.globalAlpha = 0.5;
      ctx.fillRect(x - barWidth / 2, pane.bottom - barHeight, barWidth, barHeight);
      ctx.globalAlpha = 1;
    }
  }

  private shouldRenderPlot(plot: Pick<PlotOutput, 'display'>): boolean {
    return plot.display === undefined || (plot.display & 1) !== 0;
  }

  private shouldRenderPlotBar(plot: Pick<PlotOutput, 'showLast'>, bars: { length: number }, index: number): boolean {
    if (plot.showLast === undefined) return true;
    if (plot.showLast <= 0) return false;
    return index >= Math.max(0, bars.length - plot.showLast);
  }

  /**
   * Render a single plot within a pane (used for both main and indicator panes)
   */
  private renderPlotsInComputedPane(
    plots: PlotOutput[],
    referencePlots: PlotOutput[],
    bars: Bar[],
    viewport: Viewport,
    pane: ComputedPane,
    explicitPlotZOrder = false,
    plotStyleOverrides?: Map<string, PlotStyleOverride>,
  ): void {
    for (const plot of orderTealScriptPlots(plots, explicitPlotZOrder)) {
      if (!this.shouldRenderPlot(plot)) continue;
      if (plot.type === 'fill') {
        this.renderFill(plot, referencePlots, bars, viewport, (value) => this.valueToY(value, pane));
        continue;
      }
      this.renderPlotInPane(plot, bars, viewport, pane, plotStyleOverrides);
    }
  }

  private renderHlineInComputedPane(plot: PlotOutput, pane: ComputedPane): void {
    const { ctx, options, margins } = this;

    const price = plot.price;
    if (price === undefined || !Number.isFinite(price) || this.getVisiblePlotColorAt(plot.color, 0, '#787B86') === null)
      return;

    if (price < pane.yMin || price > pane.yMax) {
      return;
    }

    const y = this.valueToY(price, pane);
    const color = this.getPlotBaseColor(plot.color, '#787B86');

    ctx.strokeStyle = color;
    ctx.lineWidth = plot.linewidth || 1;
    ctx.setLineDash(pineLineDash(plot.lineStyle ?? 'dashed', ctx.lineWidth));

    ctx.beginPath();
    ctx.moveTo(margins.left, y);
    ctx.lineTo(options.width - margins.right, y);
    ctx.stroke();

    ctx.setLineDash([]);
  }

  private renderPlotInPane(
    plot: PlotOutput,
    bars: Bar[],
    viewport: Viewport,
    pane: ComputedPane,
    plotStyleOverrides?: Map<string, PlotStyleOverride>,
  ): void {
    const { ctx, options, margins } = this;
    // Use extended width that goes under the price axis for transparency effect
    const chartWidth = options.width - margins.left;

    const { values, color, linewidth = 1, style = 'line' } = plot;

    if (plot.type === 'bgcolor') {
      this.renderBgcolorInRegion(plot, bars, viewport, pane.top, pane.height);
      return;
    }

    if (plot.type === 'hline') {
      this.renderHlineInComputedPane(plot, pane);
      return;
    }

    if (plot.type === 'plotshape' || plot.type === 'plotchar' || plot.type === 'plotarrow') {
      this.renderPlotShapeWithY(plot, bars, viewport, pane.top, pane.height, (value) => this.valueToY(value, pane));
      return;
    }

    if (plot.type === 'plotbar' || plot.type === 'plotcandle') {
      this.renderOhlcPlot(plot, bars, viewport, chartWidth, (value) => this.valueToY(value, pane));
      return;
    }

    // Handle histogram style
    if (style === 'histogram' || style === 'columns') {
      this.renderHistogramInPaneUnified(plot, bars, viewport, pane, plotStyleOverrides);
      this.renderPlotTrackPriceInComputedPane(plot, bars, pane);
      return;
    }

    if (style === 'cross' || style === 'circles') {
      this.renderPointMarkersWithY(plot, bars, viewport, style, (value) => this.valueToY(value, pane));
      this.renderPlotTrackPriceInComputedPane(plot, bars, pane);
      return;
    }

    // Get base color from plot
    const plotBaseColor = this.getPlotBaseColor(color, '#2196F3');

    // Check for style overrides
    const override = plotStyleOverrides?.get(plot.id);
    const effectiveColor = override?.color ?? plotBaseColor;
    const effectiveLinewidth = override?.linewidth ?? linewidth;
    const effectiveLineStyle = override?.lineStyle ?? plot.lineStyle ?? 'solid';
    const effectiveOpacity = override?.opacity ?? 100;

    const renderColor = this.applyColorOpacity(effectiveColor, effectiveOpacity);

    ctx.strokeStyle = renderColor;
    ctx.lineWidth = effectiveLinewidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash(pineLineDash(effectiveLineStyle, ctx.lineWidth));

    const isStepLine = this.plotStyleUsesStepLine(style);

    ctx.beginPath();
    let isDrawing = false;
    let lastX = 0;
    let lastY = 0;
    let runColor: string | null = null;

    for (let i = 0; i < bars.length && i < values.length; i++) {
      const value = values[i];
      const plotTime = this.getPlotTime(plot, bars, i);

      if (!this.shouldRenderPlotBar(plot, bars, i)) continue;

      if (this.isPlotOutsideViewport(plot, bars, i, viewport, plotTime)) continue;

      if (value === null || value === undefined || isNaN(value)) {
        if (this.plotStyleBreaksOnNa(style) && isDrawing) {
          ctx.stroke();
          ctx.beginPath();
          isDrawing = false;
        }
        continue;
      }

      const rawBarColor = override?.color ? effectiveColor : this.getVisiblePlotColorAt(color, i, plotBaseColor);
      if (rawBarColor === null) {
        if (isDrawing) {
          ctx.stroke();
          ctx.beginPath();
          isDrawing = false;
        }
        continue;
      }

      const x = this.getPlotX(plot, bars, i, viewport, chartWidth, plotTime);
      const y = this.valueToY(value, pane);

      // Per-bar colors, unless one is set. A dash starts over with each path, so a run of one color is
      // one; a solid line keeps a path for each bar, as TradingView paints it.
      const ownPath = !isDrawing || rawBarColor !== runColor || effectiveLineStyle === 'solid';
      if (!override?.color && Array.isArray(color) && ownPath) {
        if (isDrawing) {
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(lastX, lastY);
        }
        runColor = rawBarColor;
        ctx.strokeStyle = this.applyColorOpacity(rawBarColor, effectiveOpacity);
      }

      if (!isDrawing) {
        ctx.moveTo(x, y);
        isDrawing = true;
      } else {
        if (isStepLine) {
          const turnX = style === 'stepline' && i > 0
            ? (this.getPlotX(plot, bars, i - 1, viewport, chartWidth, this.getPlotTime(plot, bars, i - 1)) + x) / 2
            : x;
          ctx.lineTo(turnX, lastY);
          ctx.lineTo(turnX, y);
          if (style === 'stepline') ctx.lineTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      }

      lastX = x;
      lastY = y;
    }

    if (isDrawing) {
      ctx.stroke();
    }

    if (style === 'stepline_diamond') {
      this.renderStepLineDiamondMarkers(plot, bars, viewport, (value) => this.valueToY(value, pane), {
        color: override?.color ? renderColor : undefined,
        linewidth: effectiveLinewidth,
      });
    }

    if (style === 'area' || style === 'areabr') {
      this.renderAreaFillWithY(
        plot,
        bars,
        viewport,
        (value) => this.valueToY(value, pane),
        this.getAreaFillBaselineY(plot, style === 'areabr', pane.top, pane.height, (value) =>
          this.valueToY(value, pane),
        ),
        style === 'areabr',
      );
    }

    this.renderPlotTrackPriceInComputedPane(plot, bars, pane);

    // Reset line dash
    ctx.setLineDash([]);
  }

  /**
   * Render histogram in a pane (unified version)
   */
  private renderHistogramInPaneUnified(
    plot: PlotOutput,
    bars: Bar[],
    viewport: Viewport,
    pane: ComputedPane,
    plotStyleOverrides?: Map<string, PlotStyleOverride>,
  ): void {
    const { ctx, options, margins } = this;
    // Use extended width that goes under the price axis for transparency effect
    const chartWidth = options.width - margins.left;

    const { values, color, linewidth = 1, style = 'histogram' } = plot;
    const plotBaseColor = this.getPlotBaseColor(color, '#2196F3');

    // Check for style overrides
    const override = plotStyleOverrides?.get(plot.id);
    const effectiveColor = override?.color ?? plotBaseColor;
    const effectiveOpacity = override?.opacity ?? 100;

    // Calculate bar width
    const viewportTimeRange = viewport.endTime - viewport.startTime;
    const barInterval = this.barIntervalMs(bars, viewportTimeRange);

    const pixelsPerMs = chartWidth / viewportTimeRange;
    const slotWidth = this.externalProjection?.barSpacingPx ?? barInterval * pixelsPerMs;
    const barWidth = style === 'columns' ? Math.max(1, slotWidth * 0.6) : Math.max(1, override?.linewidth ?? linewidth);

    const baselineY = this.valueToY(this.getPlotHistbase(plot), pane);

    for (let i = 0; i < bars.length && i < values.length; i++) {
      const value = values[i];
      const plotTime = this.getPlotTime(plot, bars, i);

      if (!this.shouldRenderPlotBar(plot, bars, i)) continue;

      if (this.isPlotOutsideViewport(plot, bars, i, viewport, plotTime)) continue;
      if (value === null || value === undefined || isNaN(value)) continue;

      const x = this.getPlotX(plot, bars, i, viewport, chartWidth, plotTime);
      const y = this.valueToY(value, pane);

      // Get color - prefer override, then per-bar color, then base color
      let barColor: string | null;
      if (override?.color) {
        barColor = override.color;
      } else {
        barColor = this.getVisiblePlotColorAt(color, i, plotBaseColor);
      }
      if (barColor === null) continue;

      barColor = this.applyColorOpacity(barColor, effectiveOpacity);

      ctx.fillStyle = barColor;
      if (value >= this.getPlotHistbase(plot)) {
        ctx.fillRect(x - barWidth / 2, y, barWidth, baselineY - y);
      } else {
        ctx.fillRect(x - barWidth / 2, baselineY, barWidth, y - baselineY);
      }
    }
  }

  /**
   * Calculate price line label bounds for a specific pane
   */
  private calculatePriceLineLabelBoundsForPane(
    priceLines: PriceLine[],
    viewport: Viewport,
    pane: ComputedPane,
  ): PriceLineLabelBounds[] {
    const { margins } = this;

    // Calculate initial bounds for each label
    const bounds: PriceLineLabelBounds[] = priceLines.map((line) => {
      const labelFont = getWebPriceLineAxisTagFont(line, this.font);
      const originalY = this.valueToY(line.price, pane);
      // Check for secondary text or countdown (countdown renders as secondary text)
      const hasSecondaryText = line.label.secondaryText || line.countdownToTime;
      const width = this.measureGrowOnlyPriceLineAxisLabelWidth(line, labelFont);
      const height = getWebPriceLineAxisTagHeight(line, hasSecondaryText);

      return {
        lineId: line.id,
        price: line.price,
        originalY,
        adjustedY: originalY,
        width,
        height,
        color: line.color,
        label: line.label,
        lineStyle: line.lineStyle,
        type: line.type,
        chartLabel: line.chartLabel,
        lineLength: line.lineLength,
        lineLengthUnit: line.lineLengthUnit,
        extendLeft: line.extendLeft,
        lineWidth: line.lineWidth,
        floatingLabel: line.floatingLabel,
        priority: line.priority,
        fixed: line.id === 'last-trade',
        renderLineOnCanvas: line.renderLineOnCanvas,
        countdownToTime: line.countdownToTime,
        countdownThenTime: line.countdownThenTime,
        draggable: line.draggable,
        bracketsEditable: line.bracketsEditable,
        bracketOf: line.bracketOf,
        actionState: line.actionState,
        // Trading object identity for OEMS callbacks
        orderId: line.orderId,
        positionId: line.positionId,
        partialEnabled: line.partialEnabled,
        positionData: line.positionData,
        brackets: line.brackets,
      };
    });

    // Separate floating labels (they don't participate in collision detection)
    const floatingBounds = bounds.filter((b) => b.floatingLabel);
    const staticBounds = bounds.filter((b) => !b.floatingLabel);

    // Resolve collisions using cluster-based stacking (gap-free by construction)
    resolveLabelCollisionsWithinBounds(staticBounds, pane.type === 'main' ? margins.top : pane.top, pane.bottom);

    // Sort by Y for rendering order
    staticBounds.sort((a, b) => a.adjustedY - b.adjustedY);

    const allBounds = [...staticBounds, ...floatingBounds];

    // Floating labels bypass collision, so keep only those inside the visible bounds here.
    const visibleTop = pane.type === 'main' ? margins.top : pane.top;
    for (const bound of floatingBounds) {
      const labelTop = bound.adjustedY - bound.height / 2;
      const labelBottom = bound.adjustedY + bound.height / 2;

      // Clamp to stay within visible area (respecting top bar safe zone)
      if (labelTop < visibleTop) {
        bound.adjustedY = visibleTop + bound.height / 2;
      }
      if (labelBottom > pane.bottom) {
        bound.adjustedY = pane.bottom - bound.height / 2;
      }
    }

    // Filter to visible area (labels with original Y in top bar should still render, just clamped)
    return allBounds.filter((b) => b.originalY >= pane.top && b.originalY <= pane.bottom);
  }

  /**
   * Draw price lines within a specific pane
   */
  private drawPriceLinesInPane(
    bounds: PriceLineLabelBounds[],
    viewport: Viewport,
    pane: ComputedPane,
    part: PriceLineRenderPart = 'all',
  ): void {
    for (const bound of bounds) {
      if (bound.axisTagOverflowCount !== undefined) continue;
      const lineType = bound.type || 'price';

      if (lineType === 'price') {
        this.drawSimplePriceLineInPane(bound, pane, part);
      } else if (lineType === 'order' || lineType === 'position') {
        // Order/position labels and controls are handled by PriceLineManager via Konva.
        // ChartCore filters these bounds out of the main canvas render path, so this is
        // effectively a fallback if order/position bounds are ever passed through again.
        this.drawTradingLineOnCanvas(bound, viewport, pane, part);
      } else {
        this.drawTradingLineInPane(bound, viewport, pane, part);
      }
    }
  }

  /**
   * Draw a simple price line within a pane
   */
  private drawSimplePriceLineInPane(
    bound: PriceLineLabelBounds,
    pane: ComputedPane,
    part: PriceLineRenderPart = 'all',
    projectedY?: number,
  ): void {
    const { ctx, options, margins } = this;
    const drawContent = part !== 'labels' && bound.axisTagOverflowCount === undefined;
    const drawLabels = part !== 'content' && !bound.axisTagHidden;

    const lineY = Math.max(pane.top, Math.min(pane.bottom, projectedY ?? this.valueToY(bound.price, pane)));
    const color = bound.color;
    const labelCenterY = Math.max(pane.top, Math.min(pane.bottom, bound.adjustedY));

    // Keep tag boxes content-sized, but align them to the left edge of the axis lane.
    const labelX = options.width - margins.right;
    const labelY = labelCenterY - bound.height / 2;

    if (drawContent) {
      // Draw horizontal line - stop before label with gap
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = bound.lineWidth || 1;
      if (bound.lineStyle === 'dashed') ctx.setLineDash([4, 4]);
      else if (bound.lineStyle === 'dotted') ctx.setLineDash(TRADE_LINE_DOTTED_DASH_PATTERN);

      ctx.beginPath();
      ctx.moveTo(margins.left, lineY);
      ctx.lineTo(labelX - PRICE_AXIS_RIGHT_PADDING, lineY);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // For lines with renderLineOnCanvas, skip connector and label
    // (Konva handles these for collision resolution with order/position labels)
    if (bound.renderLineOnCanvas || !drawLabels) {
      return;
    }

    // Label border. Unfilled keeps the dark backing rather than going
    // transparent, so the grid cannot read through the tag.
    const tagStyle = resolvePriceAxisTagStyle({ type: bound.type, label: bound.label, color });
    ctx.fillStyle = tagStyle.backgroundColor;
    ctx.beginPath();
    ctx.roundRect(labelX, labelY, bound.width, bound.height, 2);
    ctx.fill();
    ctx.strokeStyle = tagStyle.borderColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(labelX, labelY, bound.width, bound.height, 2);
    ctx.stroke();

    // Label text
    ctx.fillStyle = tagStyle.textColor;
    ctx.font = getWebPriceLineAxisTagFont(bound, this.font);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const secondaryText = bound.countdownToTime
      ? formatCountdown(countdownTargetMs(bound.countdownToTime, bound.countdownThenTime, Date.now()))
      : bound.label.secondaryText;
    const labelTextX = labelX + bound.width / 2;

    if (secondaryText) {
      ctx.fillText(bound.label.primaryText, labelTextX, labelY + 7);
      ctx.fillText(secondaryText, labelTextX, labelY + 19);
    } else {
      ctx.fillText(bound.label.primaryText, labelTextX, labelCenterY);
    }
  }

  /**
   * Draw only the horizontal line for an order/position on canvas.
   * Labels and buttons are rendered by PriceLineManager on the Konva overlay.
   */
  private drawTradingLineOnCanvas(
    bound: PriceLineLabelBounds,
    _viewport: Viewport,
    pane: ComputedPane,
    part: PriceLineRenderPart = 'all',
  ): void {
    if (part !== 'content') this.drawSimplePriceLineInPane(bound, pane, 'labels');
    if (part === 'labels') return;

    const { ctx, options, margins } = this;

    const lineY = Math.max(pane.top, Math.min(pane.bottom, this.valueToY(bound.price, pane)));
    const color = bound.color;
    const lineWidth = bound.lineWidth || 1;
    const priceAxisLabelX = options.width - margins.right;

    // Draw one continuous line as a fallback path.
    // In the current pipeline, interactive order/position lines are rendered by
    // PriceLineManager on the Konva overlay and are filtered out before canvas render.
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    if (bound.lineStyle === 'dashed') ctx.setLineDash([4, 4]);
    else if (bound.lineStyle === 'dotted') ctx.setLineDash(TRADE_LINE_DOTTED_DASH_PATTERN);

    ctx.beginPath();
    ctx.moveTo(getTradingLineMinX(margins, options.chartLabelMinX), lineY);
    ctx.lineTo(priceAxisLabelX - PRICE_AXIS_RIGHT_PADDING, lineY);
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.restore();
  }

  /**
   * Draw trading line (order/position/liquidation) within a pane
   */
  private drawTradingLineInPane(
    bound: PriceLineLabelBounds,
    viewport: Viewport,
    pane: ComputedPane,
    part: PriceLineRenderPart = 'all',
  ): void {
    const { ctx, options, margins } = this;
    const drawContent = part !== 'labels' && bound.axisTagOverflowCount === undefined;
    const drawLabels = part !== 'content' && !bound.axisTagHidden;

    const lineY = Math.max(pane.top, Math.min(pane.bottom, this.valueToY(bound.price, pane)));
    const color = bound.color;
    const lineWidth = bound.lineWidth || 1;
    const lineLength = bound.lineLength ?? 100;
    const extendLeft = bound.extendLeft ?? true;
    const labelCenterY = bound.adjustedY;

    // Calculate chart label dimensions
    const chartLabel = bound.chartLabel;
    let chartLabelWidth = 0;
    const lineStartX = getTradingLineMinX(margins, options.chartLabelMinX);
    let chartLabelX = lineStartX;
    const labelHeight = 16;

    if (chartLabel && chartLabel.segments.length > 0) {
      ctx.font = `11px ${this.font}`;
      for (const segment of chartLabel.segments) {
        const text = segment.textShort || segment.text;
        chartLabelWidth += ctx.measureText(text).width + 8; // padding only, no gap
      }
      for (const _button of chartLabel.buttons || []) {
        chartLabelWidth += 16; // button width, no gap
      }

      // lineLength=100 means line extends full width, label at LEFT edge
      // lineLength=0 means no line extension, label at RIGHT edge (near price axis)
      const maxLabelX = options.width - margins.right - chartLabelWidth;
      const minLabelX = lineStartX;
      chartLabelX = minLabelX + ((maxLabelX - minLabelX) * (100 - lineLength)) / 100;
    }

    if (drawContent) {
      // Draw line segments
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      if (bound.lineStyle === 'dashed') ctx.setLineDash([4, 4]);
      else if (bound.lineStyle === 'dotted') ctx.setLineDash(TRADE_LINE_DOTTED_DASH_PATTERN);

      if (chartLabel && chartLabel.segments.length > 0) {
        const lineEndX = chartLabelX - 4;
        if (extendLeft && lineEndX > lineStartX) {
          ctx.beginPath();
          ctx.moveTo(lineStartX, lineY);
          ctx.lineTo(lineEndX, lineY);
          ctx.stroke();
        }
      } else {
        const priceAxisLabelX = options.width - margins.right;
        ctx.beginPath();
        ctx.moveTo(lineStartX, lineY);
        ctx.lineTo(priceAxisLabelX, lineY);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Draw chart label if present
    if (drawContent && chartLabel && chartLabel.segments.length > 0) {
      const chartLabelY = lineY - labelHeight / 2;
      let currentX = chartLabelX;

      // Calculate total item count for corner rounding
      const segmentCount = chartLabel.segments.length;
      const buttonCount = (chartLabel.buttons || []).length;

      // Draw segments with appropriate corner rounding
      chartLabel.segments.forEach((segment, index) => {
        const text = segment.textShort || segment.text;
        const textWidth = ctx.measureText(text).width + 8;
        const isFirst = index === 0;
        const isLast = index === segmentCount - 1 && buttonCount === 0;
        const corners = isFirst && isLast ? 'all' : isFirst ? 'left' : isLast ? 'right' : 'none';
        this.drawLabelBox(
          currentX,
          chartLabelY,
          textWidth,
          labelHeight,
          segment.backgroundColor,
          segment.borderColor,
          text,
          segment.textColor,
          corners,
        );
        currentX += textWidth; // No gap between segments
      });

      // Draw buttons with appropriate corner rounding (no gaps)
      const buttons = chartLabel.buttons || [];
      buttons.forEach((button, index) => {
        const isLastItem = index === buttonCount - 1;
        const corners: 'left' | 'right' | 'none' = isLastItem ? 'right' : 'none';
        if (button.type === 'cancel' || button.type === 'close') {
          this.drawCancelButton(
            currentX,
            chartLabelY,
            16,
            labelHeight,
            button.backgroundColor,
            button.borderColor,
            button.icon,
            button.iconColor,
            corners,
          );
        } else if (button.type === 'reverse') {
          this.drawIconButton(
            currentX,
            chartLabelY,
            16,
            labelHeight,
            button.backgroundColor,
            button.borderColor,
            button.icon,
            button.iconColor,
            corners,
          );
        }
        currentX += 16; // No gap between buttons
      });

      // Line to price axis label
      const chartLabelRightX = currentX;
      const priceAxisLabelX = options.width - margins.right;
      if (chartLabelRightX < priceAxisLabelX) {
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = lineWidth;
        if (bound.lineStyle === 'dashed') ctx.setLineDash([4, 4]);
        else if (bound.lineStyle === 'dotted') ctx.setLineDash(TRADE_LINE_DOTTED_DASH_PATTERN);
        ctx.beginPath();
        ctx.moveTo(chartLabelRightX + 4, lineY);
        ctx.lineTo(priceAxisLabelX, lineY);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
    }

    if (!drawLabels) return;

    // Price axis label
    const priceAxisLabelX = options.width - margins.right;
    const priceAxisLabelY = labelCenterY - bound.height / 2;

    // Connector
    if (drawLabels && Math.abs(labelCenterY - lineY) > 2) {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.globalAlpha = 0.5;
      ctx.beginPath();
      ctx.moveTo(priceAxisLabelX, lineY);
      ctx.lineTo(priceAxisLabelX, labelCenterY);
      ctx.stroke();
      ctx.restore();
    }

    // Filled label
    const bgColor = bound.label.backgroundColor || color;
    ctx.fillStyle = bgColor;
    ctx.beginPath();
    ctx.roundRect(priceAxisLabelX, priceAxisLabelY, bound.width, bound.height, 2);
    ctx.fill();

    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(priceAxisLabelX, priceAxisLabelY, bound.width, bound.height, 2);
    ctx.stroke();

    ctx.fillStyle = bound.label.textColor || '#ffffff';
    ctx.font = getWebPriceLineAxisTagFont(bound, this.font);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const priceAxisTextX = priceAxisLabelX + bound.width / 2;

    if (bound.label.secondaryText) {
      ctx.fillText(bound.label.primaryText, priceAxisTextX, priceAxisLabelY + 7);
      ctx.fillText(bound.label.secondaryText, priceAxisTextX, priceAxisLabelY + 19);
    } else {
      ctx.fillText(bound.label.primaryText, priceAxisTextX, labelCenterY);
    }
  }

  // =========================================================================
  // Multi-Pane Rendering (for non-overlay indicators like RSI, MACD)
  // =========================================================================

  /**
   * Render an indicator pane (background, Y-axis, separator)
   */
  renderIndicatorPane(pane: IndicatorPane, paneOffset: PaneOffset, _viewport: Viewport): void {
    const { ctx, options, margins } = this;

    // Note: Do NOT call ctx.scale() here - parent renderPlots() already did
    ctx.save();

    // Draw pane background (same as main chart for consistency)
    ctx.fillStyle = options.backgroundColor;
    ctx.fillRect(0, paneOffset.top, options.width, paneOffset.height);

    // Draw pane separator line at top (draggable resize boundary)
    this.drawPaneSeparatorLine(paneOffset.top);

    // Draw horizontal grid lines in the pane
    const gridLines = this.generatePaneGridLines(paneOffset.yMin, paneOffset.yMax, paneOffset.height);
    ctx.strokeStyle = options.gridColor;
    ctx.lineWidth = 1;

    for (const value of gridLines) {
      const y = this.valueToPaneY(value, paneOffset);
      ctx.beginPath();
      ctx.moveTo(margins.left, y);
      ctx.lineTo(options.width, y);
      ctx.stroke();
    }

    // Draw Y-axis labels for this pane
    ctx.fillStyle = options.textColor;
    ctx.font = `10px ${this.font}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    const decimals = paneOffset.yMax - paneOffset.yMin >= 10 ? 0 : paneOffset.yMax - paneOffset.yMin >= 1 ? 1 : 2;
    const formatter = getNumberFormatter(decimals);

    for (const value of gridLines) {
      const y = this.valueToPaneY(value, paneOffset);
      // Only draw if within pane bounds
      if (y >= paneOffset.top && y <= paneOffset.top + paneOffset.height) {
        ctx.fillText(formatter.format(value), options.width - 4, y);
      }
    }

    ctx.restore();
  }

  /**
   * Render plots into a specific indicator pane
   */
  renderPlotsInPane(
    plots: PlotOutput[],
    bars: Bar[],
    viewport: Viewport,
    paneOffset: PaneOffset,
    explicitPlotZOrder = false,
  ): void {
    if (plots.length === 0 || bars.length === 0) return;

    const { ctx, options, margins } = this;

    // Note: Do NOT call ctx.scale() here - parent renderPlots() already did
    ctx.save();

    // Clip to pane bounds
    ctx.beginPath();
    ctx.rect(margins.left, paneOffset.top, options.width - margins.left, paneOffset.height);
    ctx.clip();

    for (const plot of orderTealScriptPlots(plots, explicitPlotZOrder)) {
      if (!this.shouldRenderPlot(plot)) continue;

      switch (plot.type) {
        case 'plot':
          this.renderLinePlotInPane(plot, bars, viewport, paneOffset);
          this.renderPlotTrackPriceInPaneOffset(plot, bars, paneOffset);
          break;
        case 'plotbar':
        case 'plotcandle':
          this.renderOhlcPlot(plot, bars, viewport, options.width - margins.left, (value) =>
            this.valueToPaneY(value, paneOffset),
          );
          break;
        case 'hline':
          this.renderHlineInPane(plot, paneOffset);
          break;
        case 'bgcolor':
          this.renderBgcolorInRegion(plot, bars, viewport, paneOffset.top, paneOffset.height);
          break;
        case 'plotshape':
        case 'plotchar':
        case 'plotarrow':
          this.renderPlotShapeWithY(plot, bars, viewport, paneOffset.top, paneOffset.height, (value) =>
            this.valueToPaneY(value, paneOffset),
          );
          break;
        case 'fill':
          this.renderFill(plot, plots, bars, viewport, (value) => this.valueToPaneY(value, paneOffset));
          break;
      }
    }

    ctx.restore();
  }

  /**
   * Render a line plot in a specific pane
   */
  private renderLinePlotInPane(plot: PlotOutput, bars: Bar[], viewport: Viewport, paneOffset: PaneOffset): void {
    const { ctx, options, margins } = this;
    const chartWidth = options.width - margins.left;

    const { values, color, linewidth = 1, style = 'line' } = plot;

    // Handle histogram style
    if (style === 'histogram' || style === 'columns') {
      this.renderHistogramInPane(plot, bars, viewport, paneOffset);
      return;
    }

    if (style === 'cross' || style === 'circles') {
      this.renderPointMarkersWithY(plot, bars, viewport, style, (value) => this.valueToPaneY(value, paneOffset));
      return;
    }

    const baseColor = this.getPlotBaseColor(color, '#2196F3');

    ctx.strokeStyle = baseColor;
    ctx.lineWidth = linewidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash(pineLineDash(plot.lineStyle ?? 'solid', ctx.lineWidth));

    const isStepLine = this.plotStyleUsesStepLine(style);

    ctx.beginPath();
    let isDrawing = false;
    let lastX = 0;
    let lastY = 0;

    for (let i = 0; i < bars.length && i < values.length; i++) {
      const value = values[i];
      const plotTime = this.getPlotTime(plot, bars, i);

      if (!this.shouldRenderPlotBar(plot, bars, i)) continue;

      if (this.isPlotOutsideViewport(plot, bars, i, viewport, plotTime)) {
        continue;
      }

      if (value === null || value === undefined || isNaN(value)) {
        if (this.plotStyleBreaksOnNa(style) && isDrawing) {
          ctx.stroke();
          ctx.beginPath();
          isDrawing = false;
        }
        continue;
      }

      const barColor = this.getVisiblePlotColorAt(color, i, baseColor);
      if (barColor === null) {
        if (isDrawing) {
          ctx.stroke();
          ctx.beginPath();
          isDrawing = false;
        }
        continue;
      }

      const x = this.getPlotX(plot, bars, i, viewport, chartWidth, plotTime);
      const y = this.valueToPaneY(value, paneOffset);

      if (Array.isArray(color)) {
        if (isDrawing) {
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(lastX, lastY);
        }
        ctx.strokeStyle = barColor;
      }

      if (!isDrawing) {
        ctx.moveTo(x, y);
        isDrawing = true;
      } else {
        if (isStepLine) {
          const turnX = style === 'stepline' && i > 0
            ? (this.getPlotX(plot, bars, i - 1, viewport, chartWidth, this.getPlotTime(plot, bars, i - 1)) + x) / 2
            : x;
          ctx.lineTo(turnX, lastY);
          ctx.lineTo(turnX, y);
          if (style === 'stepline') ctx.lineTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      }

      lastX = x;
      lastY = y;
    }

    if (isDrawing) {
      ctx.stroke();
    }

    if (style === 'stepline_diamond') {
      this.renderStepLineDiamondMarkers(plot, bars, viewport, (value) => this.valueToPaneY(value, paneOffset));
    }

    if (style === 'area' || style === 'areabr') {
      this.renderAreaFillWithY(
        plot,
        bars,
        viewport,
        (value) => this.valueToPaneY(value, paneOffset),
        this.getAreaFillBaselineY(plot, style === 'areabr', paneOffset.top, paneOffset.height, (value) =>
          this.valueToPaneY(value, paneOffset),
        ),
        style === 'areabr',
      );
    }

    ctx.setLineDash([]);
  }

  /**
   * Render histogram in a specific pane
   */
  private renderHistogramInPane(plot: PlotOutput, bars: Bar[], viewport: Viewport, paneOffset: PaneOffset): void {
    const { ctx, options, margins } = this;
    const chartWidth = options.width - margins.left;

    const { values, color, linewidth = 1, style = 'histogram' } = plot;
    const baseColor = this.getPlotBaseColor(color, '#2196F3');

    // Calculate bar width
    const viewportTimeRange = viewport.endTime - viewport.startTime;
    const barInterval = this.barIntervalMs(bars, viewportTimeRange);
    const pixelsPerMs = chartWidth / viewportTimeRange;
    const slotWidth = this.externalProjection?.barSpacingPx ?? barInterval * pixelsPerMs;
    const barWidth = style === 'columns' ? Math.max(1, slotWidth * 0.6) : Math.max(1, linewidth);

    const baselineY = this.valueToPaneY(this.getPlotHistbase(plot), paneOffset);

    for (let i = 0; i < bars.length && i < values.length; i++) {
      const value = values[i];
      const plotTime = this.getPlotTime(plot, bars, i);

      if (!this.shouldRenderPlotBar(plot, bars, i)) continue;

      if (this.isPlotOutsideViewport(plot, bars, i, viewport, plotTime)) {
        continue;
      }

      if (value === null || value === undefined || isNaN(value)) {
        continue;
      }

      const x = this.getPlotX(plot, bars, i, viewport, chartWidth, plotTime);
      const y = this.valueToPaneY(value, paneOffset);

      const barColor = this.getVisiblePlotColorAt(color, i, baseColor);
      if (barColor === null) continue;
      ctx.fillStyle = barColor as string;

      const barTop = Math.min(y, baselineY);
      const barHeight = Math.abs(y - baselineY);
      ctx.fillRect(x - barWidth / 2, barTop, barWidth, Math.max(1, barHeight));
    }
  }

  /**
   * Render hline in a specific pane
   */
  private renderHlineInPane(plot: PlotOutput, paneOffset: PaneOffset): void {
    const { ctx, options, margins } = this;

    const price = plot.price;
    if (price === undefined || !Number.isFinite(price) || this.getVisiblePlotColorAt(plot.color, 0, '#787B86') === null)
      return;

    // Skip if outside pane range
    if (price < paneOffset.yMin || price > paneOffset.yMax) {
      return;
    }

    const y = this.valueToPaneY(price, paneOffset);
    const color = this.getPlotBaseColor(plot.color, '#787B86');

    ctx.strokeStyle = color;
    ctx.lineWidth = plot.linewidth || 1;
    ctx.setLineDash(pineLineDash(plot.lineStyle ?? 'dashed', ctx.lineWidth));

    ctx.beginPath();
    ctx.moveTo(margins.left, y);
    ctx.lineTo(options.width - margins.right, y);
    ctx.stroke();

    ctx.setLineDash([]);
  }

  /**
   * Convert a value to Y coordinate within a pane
   */
  private valueToPaneY(value: number, paneOffset: PaneOffset): number {
    const range = paneOffset.yMax - paneOffset.yMin;
    if (range === 0) return paneOffset.top + paneOffset.height / 2;

    const ratio = (paneOffset.yMax - value) / range;
    return paneOffset.top + ratio * paneOffset.height;
  }

  /**
   * Generate nice grid line values for a pane
   */
  private generatePaneGridLines(yMin: number, yMax: number, height: number): number[] {
    const range = yMax - yMin;
    if (range <= 0) return [];

    const targetLines = Math.max(2, Math.floor(height / 30)); // ~30px per grid line

    // Find nice step
    const roughStep = range / targetLines;
    const magnitude = Math.pow(10, Math.floor(Math.log10(roughStep)));
    const normalized = roughStep / magnitude;

    let niceStep: number;
    if (normalized <= 1) niceStep = 1 * magnitude;
    else if (normalized <= 2) niceStep = 2 * magnitude;
    else if (normalized <= 5) niceStep = 5 * magnitude;
    else niceStep = 10 * magnitude;

    const lines: number[] = [];
    const firstLine = Math.ceil(yMin / niceStep) * niceStep;

    for (let value = firstLine; value <= yMax; value += niceStep) {
      lines.push(value);
    }

    return lines;
  }

  /**
   * Calculate Y-axis range for indicator values (auto-scale)
   */
  static calculateIndicatorRange(values: (number | null)[], padding = 0.1): { min: number; max: number } {
    const validValues = values.filter((v): v is number => v !== null && !isNaN(v));
    if (validValues.length === 0) {
      return { min: 0, max: 100 };
    }

    const min = Math.min(...validValues);
    const max = Math.max(...validValues);
    const range = max - min;
    const pad = range * padding;

    return {
      min: min - pad,
      max: max + pad,
    };
  }

  /**
   * Default number of visible bars for consistent candle width across timeframes
   * This ensures switching between 1m, 5m, 1h, etc. shows similar candle widths
   */
  static readonly DEFAULT_VISIBLE_BARS = 100;

  /**
   * Calculate viewport from bars (auto-fit)
   * Shows a fixed number of recent bars for consistent candle width across timeframes
   * Plus right padding (space after last candle for live price movement)
   */
  static calculateViewport(bars: Bar[], padding = 0.05): Viewport {
    if (bars.length === 0) {
      const now = Date.now();
      return {
        startTime: now - 3600000,
        endTime: now,
        priceMin: 0,
        priceMax: 100,
      };
    }

    // Show a fixed number of bars for consistent candle width across all timeframes
    const visibleBarCount = Math.min(bars.length, TealchartRenderer.DEFAULT_VISIBLE_BARS);
    const visibleBars = bars.slice(-visibleBarCount);

    const times = visibleBars.map((b) => b.time);
    const prices = visibleBars.flatMap((b) => [b.high, b.low]);

    const minTime = Math.min(...times);
    const maxTime = Math.max(...times);
    const minPrice = Math.min(...prices);
    const maxPrice = Math.max(...prices);

    const priceRange = maxPrice - minPrice;
    const pricePadding = priceRange * padding;

    // Calculate a "nice" grid spacing for this price range
    const magnitude = Math.floor(Math.log10(priceRange));
    const niceSpacings = [1, 2, 5, 10, 20, 50, 100, 200, 500].map((n) => n * Math.pow(10, magnitude - 2));
    const targetGridLines = 6;
    let gridSpacing =
      niceSpacings.find((s) => priceRange / s <= targetGridLines) || niceSpacings[niceSpacings.length - 1];

    // Snap priceMin/priceMax to grid values for clean edge labels
    const rawPriceMin = minPrice - pricePadding;
    const rawPriceMax = maxPrice + pricePadding;
    const snappedPriceMin = Math.floor(rawPriceMin / gridSpacing) * gridSpacing;
    const snappedPriceMax = Math.ceil(rawPriceMax / gridSpacing) * gridSpacing;

    // Calculate time range for visible bars
    const timeRange = maxTime - minTime;

    // Add right padding: 15% of visible range as empty space after last candle
    const rightPadding = timeRange * 0.15;

    // No left margin on initial load - start exactly at first visible bar
    // User can pan left to see more historical data
    // A single bar — or bars sharing a timestamp — leaves timeRange at 0, so
    // rightPadding is 0 too and endTime lands exactly on startTime. Every
    // viewport assert downstream then throws forever, and the chart-pan gesture
    // has no guard around it, so the throw aborts the process. Fall back to the
    // same one-hour window the empty-bars branch above uses.
    const paddedEndTime = maxTime + rightPadding;

    return {
      startTime: minTime,
      endTime: paddedEndTime > minTime ? paddedEndTime : minTime + 3600000,
      priceMin: snappedPriceMin,
      priceMax: snappedPriceMax,
    };
  }
}

/** The first bar whose centre is at or right of `minX`; bars are in time order and x rises with time. */
function lowerBoundBarCentre(bars: Bar[], minX: number, centreX: (time: number) => number): number {
  let low = 0;
  let high = bars.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (centreX(bars[mid].time) < minX) low = mid + 1;
    else high = mid;
  }
  return low;
}
