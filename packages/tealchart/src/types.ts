/**
 * Custom Chart Types
 * Designed to be compatible with existing TradingView datafeed infrastructure
 */

import type {
  FromWorkerMessage,
  Program,
  RuntimeProfile,
  TealscriptBackendSelectionSource,
  TealscriptExecutionBackend,
  ToWorkerMessage,
  WorkerError,
} from '@tealstreet/tealscript';
import type { ReactNode } from 'react';
import type { AnalysisRequestIntent } from './analysis/analysisSelection';
import type { FillMarkerData } from './fills/fillGrouping';
import type { FillTooltipOptions } from './fills/fillMarkerTooltip';
import type { BracketScaleConfig } from './interaction/bracketScale';
import type {
  UserDrawingCommandEvent,
  UserDrawingCommandEventListener,
  UserDrawingObjectTreeModel,
  UserDrawingPropertiesIntent,
  UserDrawingState,
} from './drawings';
import type { ChartFailureNoticeTranslations } from './i18n/types';
import type { BuiltinIndicator, IndicatorCategory } from './indicators/builtinIndicators';
import type { ChartThemeInput } from './theme';
import type { WebOverlayHostFactory } from './ui/OverlayHost';

import { DEFAULT_BUY_CANDLE_COLOR, DEFAULT_SELL_CANDLE_COLOR } from './constants';

// Reuse Bar type from existing codebase
export interface Bar {
  time: number; // Unix timestamp in milliseconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface DatafeedBar extends Omit<Bar, 'volume'> {
  volume?: number;
}

export type TealscriptRequestDataMessage = Extract<FromWorkerMessage, { type: 'requestData' }>;
export type TealscriptRequestDataResultPayload =
  | Pick<Extract<ToWorkerMessage, { type: 'requestDataResult'; ok: true }>, 'ok' | 'value'>
  | Pick<Extract<ToWorkerMessage, { type: 'requestDataResult'; ok: false }>, 'ok' | 'error'>;
export type TealscriptRequestDataResolver = (
  request: TealscriptRequestDataMessage,
) => TealscriptRequestDataResultPayload | Promise<TealscriptRequestDataResultPayload>;

export type TealscriptExecutionTelemetryStatus = 'ok' | 'empty-output' | 'runtime-error';
export type TealscriptExecutionTelemetryOutputKind = 'visual' | 'side-effect' | 'empty';
export type TealscriptExecutionTelemetryFallbackKind =
  'none' | 'request-data' | 'realtime-safety' | 'runtime-error' | 'other';

export interface TealscriptExecutionTelemetry {
  scriptId: string;
  status: TealscriptExecutionTelemetryStatus;
  outputKind: TealscriptExecutionTelemetryOutputKind;
  executionMode?: RuntimeProfile['executionMode'];
  selectedBackend?: TealscriptExecutionBackend;
  backendSelectionSource?: TealscriptBackendSelectionSource;
  fallbackKind: TealscriptExecutionTelemetryFallbackKind;
  elapsedMs?: number;
  bars?: number;
  requestKind?: 'full' | 'incremental';
  generation?: number;
  plots: number;
  drawings: number;
  alerts: number;
  logs: number;
  runtimeErrors: number;
}

// Viewport defines the visible area of the chart
export interface Viewport {
  startTime: number; // Left edge timestamp (ms)
  endTime: number; // Right edge timestamp (ms)
  priceMin: number; // Bottom price
  priceMax: number; // Top price
}

// ViewScaleState captures the proportional view state for viewport preservation
// across symbol/interval/account changes. Time axis is bar-count-based so that
// switching intervals preserves the number of visible candles (matching TradingView).
// Price axis is proportional (works across symbols with different price ranges).
export interface ViewScaleState {
  visibleBarCount: number; // number of candles visible (fractional OK)
  rightOffsetBars: number; // bars past last bar to right edge (negative = scrolled left)
  pricePaddingTop: number; // (priceMax - highestWick) / dataRange
  pricePaddingBottom: number; // (lowestWick - priceMin) / dataRange
}

// Rendering options
export interface ChartChromeThemeOptions {
  accentBackgroundColor: string;
  accentColor: string;
  activeBackgroundColor: string;
  backdropColor: string;
  borderColor: string;
  buyColor: string;
  canvasBackgroundColor: string;
  hoverBackgroundColor: string;
  inputBackgroundColor: string;
  leftToolRailBackgroundColor: string;
  menuBackgroundColor: string;
  modalBackgroundColor: string;
  mutedTextColor: string;
  popoverBackgroundColor: string;
  sellColor: string;
  tertiaryTextColor: string;
  textColor: string;
  tooltipBackgroundColor: string;
  topBarBackgroundColor: string;
  warningColor: string;
}

export type ChartChromeThemeOverrides = Partial<ChartChromeThemeOptions>;

export interface RenderOptions {
  width: number;
  height: number;
  upColor: string;
  downColor: string;
  backgroundColor: string;
  textColor: string;
  gridColor: string;
  crosshairColor: string;
  showVolume: boolean;
  showIndicatorOutputAxisLabels: boolean;
  /** Mirrors scalesProperties.showStudyPlotLabels. */
  showIndicatorOutputAxisLabelTitles?: boolean;
  volumeHeight: number; // Percentage of chart height for volume (0-1)
  devicePixelRatio: number;
  candleSpacing: number; // Gap between candles in pixels
  minCandleWidth: number;
  maxCandleWidth: number;
  margins?: ChartMargins; // Custom margins override
  /** Minimum x for chart-area trading labels after overlay chrome such as the left drawing rail. */
  chartLabelMinX?: number;
  pricePrecision?: number; // Market price precision (e.g., 0.00001 for 5 decimal places)
  fontFamily?: string; // Font family for all chart text. Defaults to 'sans-serif' for canvas rendering.
  /** Optional chrome surface overrides. Defaults are derived from the canvas render colors. */
  chromeTheme?: ChartChromeThemeOverrides;
  // Metadata for jailbreak indicators
  exchange?: string;
  symbol?: string;
  resolutionString?: string;
  /** Formatting and wording of the hover tooltip on fill arrows that carry `fill`. */
  fillTooltip?: FillTooltipOptions;
}

// Last trade info for rendering the current price line (legacy - use PriceLine instead)
export interface LastTradeInfo {
  price: number;
  barCloseTime: number; // Unix timestamp (ms) when the current bar closes
  isUp: boolean; // Whether current bar is up (green) or down (red)
}

// ============================================================================
// Price Line System - General purpose price lines with labels
// ============================================================================

/**
 * Line type for unified rendering
 */
export type PriceLineType = 'price' | 'order' | 'position' | 'liquidation' | 'alert' | 'crosshair';
export type Awaitable<T> = T | PromiseLike<T>;
export type OemsActionResult = void | boolean;
export type OemsActionCallback = () => Awaitable<OemsActionResult>;
export type OemsPriceActionCallback = (price: number, partialPercent?: number) => Awaitable<OemsActionResult>;

/**
 * A scaled exit chosen on the chart. The host rebuilds the orders with `buildBracketScaleLadder` from its
 * live position, and must itself refuse them all when one would trigger or fill at once: the chart only
 * checks the prices against its newest bar, and not at all when it has none.
 */
export interface BracketScaleRequest {
  side: 'tp' | 'sl';
  count: number;
  firstPrice: number;
  secondPrice: number;
}
export type BracketScaleActionCallback = (request: BracketScaleRequest) => Awaitable<OemsActionResult>;

export interface OemsLineActionState {
  kind: string;
  isPending: boolean;
  isAwaitingCallback: boolean;
  isAwaitingConfirmation: boolean;
  /** Drawn where the trader moved it, but gone from the host's own line: it can't be dragged. */
  removedBrackets?: readonly ('tp' | 'sl')[];
}

/**
 * A price line that renders horizontally across the chart with a label.
 * Extended to support order, position, and liquidation lines with chart-area labels.
 */
export interface PriceLine {
  /** Unique identifier for this line */
  id: string;
  /** Price level where the line should be drawn */
  price: number;
  /** Line style */
  lineStyle: 'solid' | 'dashed' | 'dotted';
  /** Line and label border color */
  color: string;
  /** Price axis label configuration */
  label: PriceLineLabel;
  /** Priority for conflict resolution - higher priority lines keep their position */
  priority?: number;

  // === Extended fields for unified line system ===

  /** Line type for rendering logic (default: 'price') */
  type?: PriceLineType;
  /** Chart area label (multi-box label for orders/positions) */
  chartLabel?: ChartLineLabel;
  /** Line length percentage 0-100 (default: 100) */
  lineLength?: number;
  /** Unit for lineLength (default: percentage) */
  lineLengthUnit?: OrderLineLengthUnit | PositionLineLengthUnit;
  /** Whether line extends from left edge (default: true) */
  extendLeft?: boolean;
  /** Line thickness in pixels (default: 1) */
  lineWidth?: number;
  /** If true, label floats on top of other labels without collision detection */
  floatingLabel?: boolean;
  /** Target pane ID for this line (default: 'main'). Use for indicator pane crosshairs. */
  targetPaneId?: string;
  /**
   * If true, the line is drawn on canvas (for high-speed updates synced with candles)
   * while the label is rendered in Konva for collision resolution.
   * Use this for frequently-updating lines like last trade price.
   */
  renderLineOnCanvas?: boolean;
  /** Native/Skia-only: keep the price-axis tag visible when the line itself is rendered by the primitive layer. */
  showAxisTag?: boolean;
  /**
   * If set, the label's secondaryText will be computed as a countdown to this timestamp (ms).
   * The countdown is computed in the RAF loop, avoiding React re-renders every second.
   * Format: MM:SS or HH:MM:SS for times >= 1 hour.
   */
  countdownToTime?: number;
  /** The following bar's close: the countdown runs to it once `countdownToTime` has passed. */
  countdownThenTime?: number;
  /**
   * Whether this line is draggable (has onMove callback).
   * Only order lines with an onMove callback should be draggable.
   */
  draggable?: boolean;
  /** Current OEMS action lifecycle state for presentation and input blocking. */
  actionState?: OemsLineActionState;

  // === TEALSTREET: Trading-object fields for OEMS interactions ===

  /** External order ID (for order callbacks) */
  orderId?: string;
  /** External position ID (for bracket callbacks) */
  positionId?: string;
  /** Whether partial percentage is enabled for this position */
  partialEnabled?: boolean;
  /** Five partial TP/SL percentages, stored user-facing and normalized by the renderer. */
  partialPercents?: number[];
  /** Position data for PnL calculations during drag */
  positionData?: PositionData;
  /**
   * Whether the host declared this line's TP/SL editable. Undefined keeps the
   * original behaviour (tag handles drag, bracket lines do not); true also makes
   * the bracket lines draggable; false makes both display-only.
   */
  bracketsEditable?: boolean;
  /** Set on a TP/SL bracket line: the order or position line it belongs to. */
  bracketOf?: { lineId: string; bracketType: 'tp' | 'sl' };
  /** Current bracket configuration (TP/SL prices if already set) */
  brackets?: BracketConfig | null;
  /** Adapter callbacks carried through render data for direct invocation */
  callbacks?: {
    onMove?: OemsPriceActionCallback;
    onMoveEnd?: (committed: boolean) => void;
    onMoving?: OemsPriceActionCallback;
    onTPClick?: OemsActionCallback;
    onSLClick?: OemsActionCallback;
    onTPMove?: OemsPriceActionCallback;
    onSLMove?: OemsPriceActionCallback;
    onTPMoveEnd?: OemsPriceActionCallback;
    onSLMoveEnd?: OemsPriceActionCallback;
    onClose?: OemsActionCallback;
    onReverse?: OemsActionCallback;
    onCancel?: OemsActionCallback;
  };
}

/**
 * Chart area label with multiple text segments and buttons
 * Used for order/position lines that need complex labels in the chart area
 */
export interface ChartLineLabel {
  /** Position as percentage 0-100 of chart width where label sits */
  offsetPercent: number;
  /** Text segments rendered as separate styled boxes */
  segments: ChartLabelSegment[];
  /** Interactive buttons (cancel, close, reverse) */
  buttons?: ChartLabelButton[];
}

/**
 * A single text segment in a chart area label
 */
export interface ChartLabelSegment {
  /** Main text to display */
  text: string;
  /** Compact version for narrow displays */
  textShort?: string;
  /** CSS font shorthand supplied by the trading adapter. */
  font?: string;
  /** Background color of the segment box */
  backgroundColor: string;
  /** Text color */
  textColor: string;
  /** Border color of the segment box */
  borderColor: string;
  /**
   * Draws a rail of TRADE_LINE_ACCENT_RAIL_WIDTH inside this segment's leading
   * edge. Set on the first segment to carry the line's side color without
   * filling anything.
   */
  accentColor?: string;
}

/**
 * An interactive button in a chart area label
 */
export interface ChartLabelButton {
  /** Button type for click handling */
  type: 'cancel' | 'close' | 'reverse' | 'tp' | 'sl';
  /** Symbol for what the press does, from `TRADE_LINE_ACTION_ICONS`: ✓ places orders, × only cancels or removes. */
  icon: string;
  /** Background color */
  backgroundColor: string;
  /** Icon color */
  iconColor: string;
  /** Border color */
  borderColor: string;
  /**
   * The button's colour before it was tinted down to sit behind label text.
   * TP/SL buttons carry the bracket's own green/red here, which is what the
   * drag preview strokes its price line with - the tinted `backgroundColor`
   * is near-invisible as a hairline on a dark canvas.
   */
  accentColor?: string;
  /** Tooltip text on hover */
  tooltip?: string;
}

/**
 * Label configuration for a price line
 */
export interface PriceLineLabel {
  /** Primary text (usually the price) */
  primaryText: string;
  /** Optional secondary text (countdown, quantity, side, etc.) */
  secondaryText?: string;
  /** Background color (default: semi-transparent dark) */
  backgroundColor?: string;
  /** Text color (default: inherits from line color) */
  textColor?: string;
  /** Render simple price-axis labels as filled tags instead of outline-only tags. */
  filled?: boolean;
  /** @internal Set by the chart on a light background: how an outlined tag is painted there. */
  outlineBackgroundColor?: string;
  /** @internal */
  outlineTextColor?: string;
}

/**
 * Internal representation of a price line label with computed position
 */
export interface PriceLineLabelBounds {
  /** Axis-only visibility: the chart label and line keep their original price. */
  axisTagHidden?: boolean;
  axisTagCollapsedInto?: string;
  axisTagOverflowCount?: number;
  lineId: string;
  price: number;
  originalY: number;
  adjustedY: number;
  width: number;
  height: number;
  color: string;
  label: PriceLineLabel;
  lineStyle: 'solid' | 'dashed' | 'dotted';
  /** True when the price is outside the visible viewport */
  isOffScreen?: boolean;

  // === Extended fields for unified line system ===

  /** Line type for rendering logic */
  type?: PriceLineType;
  /** Chart area label (multi-box label for orders/positions) */
  chartLabel?: ChartLineLabel;
  /** Line length percentage 0-100 */
  lineLength?: number;
  /** Unit for lineLength */
  lineLengthUnit?: OrderLineLengthUnit | PositionLineLengthUnit;
  /** Whether line extends from left edge */
  extendLeft?: boolean;
  /** Line thickness in pixels */
  lineWidth?: number;
  /** If true, label floats on top without collision detection */
  floatingLabel?: boolean;
  /** Priority for conflict resolution - higher priority labels keep their position */
  priority?: number;
  /** If true, lower priority labels de-overlap around this label's projected Y. */
  fixed?: boolean;
  /** If true, line is drawn on canvas, only label in Konva (for high-speed lines) */
  renderLineOnCanvas?: boolean;
  /** Countdown target time (ms) - PriceLineLayer computes secondaryText from this */
  countdownToTime?: number;
  /** The following bar's close, counted to once `countdownToTime` has passed */
  countdownThenTime?: number;
  /** Whether this line is draggable (has onMove callback) */
  draggable?: boolean;
  /** Current OEMS action lifecycle state for presentation and input blocking. */
  actionState?: OemsLineActionState;

  // === TEALSTREET: Trading-object fields for OEMS interactions ===

  /** External order ID (for order callbacks) */
  orderId?: string;
  /** External position ID (for bracket callbacks) */
  positionId?: string;
  /** Whether partial percentage is enabled for this position */
  partialEnabled?: boolean;
  /** Five partial TP/SL percentages, stored user-facing and normalized by the renderer. */
  partialPercents?: number[];
  /** Position data for PnL calculations during drag */
  positionData?: PositionData;
  /**
   * Whether the host declared this line's TP/SL editable. Undefined keeps the
   * original behaviour (tag handles drag, bracket lines do not); true also makes
   * the bracket lines draggable; false makes both display-only.
   */
  bracketsEditable?: boolean;
  /** Set on a TP/SL bracket line: the order or position line it belongs to. */
  bracketOf?: { lineId: string; bracketType: 'tp' | 'sl' };
  /** Current bracket configuration (TP/SL prices if already set) */
  brackets?: BracketConfig | null;
  /** Adapter callbacks carried through render data for direct invocation */
  callbacks?: {
    onMove?: OemsPriceActionCallback;
    onMoveEnd?: (committed: boolean) => void;
    onMoving?: OemsPriceActionCallback;
    onTPClick?: OemsActionCallback;
    onSLClick?: OemsActionCallback;
    onTPMove?: OemsPriceActionCallback;
    onSLMove?: OemsPriceActionCallback;
    onTPMoveEnd?: OemsPriceActionCallback;
    onSLMoveEnd?: OemsPriceActionCallback;
    onClose?: OemsActionCallback;
    onReverse?: OemsActionCallback;
    onCancel?: OemsActionCallback;
  };

  // === Pane targeting for multi-pane support ===

  /** Target pane ID for this line (default: 'main') */
  targetPaneId?: string;
}

/**
 * TradingView-style overrides using dot-notation paths
 * Allows customization similar to TradingView's applyOverrides API
 */
export interface ChartOverrides {
  // Candle style
  'mainSeriesProperties.candleStyle.upColor'?: string;
  'mainSeriesProperties.candleStyle.downColor'?: string;
  'mainSeriesProperties.candleStyle.wickUpColor'?: string;
  'mainSeriesProperties.candleStyle.wickDownColor'?: string;
  // Pane properties
  'paneProperties.background'?: string;
  'paneProperties.vertGridProperties.color'?: string;
  'paneProperties.horzGridProperties.color'?: string;
  // Scale properties
  'scalesProperties.textColor'?: string;
  'scalesProperties.showStudyPlotLabels'?: boolean;
  // Crosshair properties
  'paneProperties.crossHairProperties.color'?: string;
  // Volume properties.
  //
  // Tealchart extensions, NOT TradingView paths — no `volumePaneProperties`
  // family exists in the charting library. TradingView models volume as a
  // Volume study source in the layout, which is what ChartSettings.showVolume
  // and volumeHeight serialize to. These remain because applyOverrides is the
  // only imperative way to toggle native volume rendering; prefer the settings
  // fields for anything persisted.
  'volumePaneProperties.showVolume'?: boolean;
  'volumePaneProperties.volumeHeight'?: number;
  // Allow arbitrary string keys for extensibility
  [key: string]: string | number | boolean | undefined;
}

/**
 * The chart property paths Tealchart persists into a saved layout.
 *
 * Deliberately a literal union rather than `Partial<ChartOverrides>`: that type
 * carries an index signature, so every key is already optional and a typo'd
 * path would type-check and then silently never apply. Persisted data has to be
 * stricter than the runtime override API.
 *
 * Every member must be a real TradingView override path — verified against the
 * vendored charting_library.d.ts. Add a path here only when a control writes it
 * and `applyChartOverridesToRenderOptions` renders it, so we never persist keys
 * that do nothing.
 */
export type ChartPropertyKey =
  | 'mainSeriesProperties.candleStyle.upColor'
  | 'mainSeriesProperties.candleStyle.downColor'
  | 'paneProperties.background'
  | 'paneProperties.vertGridProperties.color'
  | 'paneProperties.horzGridProperties.color'
  | 'paneProperties.crossHairProperties.color'
  | 'scalesProperties.textColor'
  | 'scalesProperties.showStudyPlotLabels';

/**
 * Sparse map of persisted chart properties. Only values the user actually
 * changed are stored, so defaults stay free to evolve.
 *
 * Color paths store strings; the study-name-label path stores a boolean.
 */
export type ChartProperties = {
  [K in ChartPropertyKey]?: K extends 'scalesProperties.showStudyPlotLabels' ? boolean : string;
};

/**
 * TradingView property objects carried through untouched from an imported layout.
 *
 * Tealchart models seven properties; a real TradingView layout carries dozens
 * (gradient backgrounds, legend toggles, wick and border colors, scale label
 * options). Saving rebuilds layout content from scratch, so without stashing
 * the originals an import-then-save silently deletes everything we do not
 * model. These blobs are re-seeded on export and then overwritten with the
 * user's Tealchart values, so ours win and theirs survive.
 */
export interface PreservedTvProperties {
  /** charts[0].chartProperties as imported. */
  chartProperties?: Record<string, unknown>;
  /** The main series source's candleStyle as imported. */
  candleStyle?: Record<string, unknown>;
}

// Chart margins
export interface ChartMargins {
  top: number;
  right: number; // Space for price axis
  bottom: number; // Space for time axis
  left: number;
}

export const TIME_AXIS_HEIGHT = 26;

// Drag mode types
export type DragMode = 'none' | 'pan' | 'priceAxisZoom';

// Mouse/interaction state
export interface InteractionState {
  isDragging: boolean;
  dragMode: DragMode;
  dragStartX: number;
  dragStartY: number;
  dragStartViewport: Viewport | null;
  hoveredBar: Bar | null;
  hoveredX: number;
  hoveredY: number;
  isOverPriceAxis: boolean;
  /** ID of the pane being Y-axis zoomed (null = main pane uses viewport) */
  draggedPaneId: string | null;
  /** Starting Y range of the pane being zoomed */
  dragStartPaneYRange: { yMin: number; yMax: number } | null;
}

// Crosshair state
export interface CrosshairState {
  visible: boolean;
  x: number;
  y: number;
  price: number;
  time: number;
  /** ID of the pane the crosshair is currently in (null = main pane) */
  paneId: string | null;
  /** Value in the current pane's Y coordinate system (for indicator panes) */
  paneValue: number | null;
}

// Default render options
export const DEFAULT_RENDER_OPTIONS: RenderOptions = {
  width: 800,
  height: 400,
  upColor: DEFAULT_BUY_CANDLE_COLOR,
  downColor: DEFAULT_SELL_CANDLE_COLOR,
  backgroundColor: '#16171a',
  textColor: '#adb1b8',
  gridColor: '#202124',
  crosshairColor: '#71757a',
  showVolume: true,
  showIndicatorOutputAxisLabels: true,
  showIndicatorOutputAxisLabelTitles: false,
  volumeHeight: 0.2,
  devicePixelRatio: 1,
  candleSpacing: 2,
  minCandleWidth: 1.5,
  maxCandleWidth: 30,
};

// Default margins
export const DEFAULT_MARGINS: ChartMargins = {
  top: 10,
  right: 58, // Price axis (tightened to match label width)
  bottom: TIME_AXIS_HEIGHT, // Time axis
  left: 5,
};

// ============================================================================
// TradingView-Compatible Types
// These mirror TradingView's charting library types for drop-in replacement
// ============================================================================

/**
 * Widget events that can be subscribed to
 */
export type WidgetEvent =
  | 'onAutoSaveNeeded'
  | 'layout_about_to_be_changed'
  | 'chart_loaded'
  | 'layout_changed'
  | 'mouse_down'
  | 'mouse_up'
  | 'user_drawing_command';

/**
 * TradingView's `mouse_up` params. The object's identity names the press: one press
 * delivered twice passes the same object, two presses never do. Pass it on, never a copy.
 */
export interface MouseEventParams {
  clientX: number;
  clientY: number;
  pageX: number;
  pageY: number;
  screenX: number;
  screenY: number;
}

export interface WidgetEventMap {
  onAutoSaveNeeded: [];
  layout_about_to_be_changed: [];
  chart_loaded: [];
  layout_changed: [];
  mouse_down: [];
  mouse_up: [event?: MouseEventParams];
  user_drawing_command: [UserDrawingCommandEvent];
}

export type WidgetEventCallback<TEvent extends WidgetEvent = WidgetEvent> = (...args: WidgetEventMap[TEvent]) => void;

/**
 * Resolution string type (matches TradingView's nominal type)
 */
export type ResolutionString = string;

/**
 * CrossHair event params (matches TradingView's interface)
 */
export interface CrossHairMovedEventParams {
  price: number;
  time: number;
}

/**
 * Enhanced crosshair state with symbol/account (Tealstreet extension)
 */
export interface EnhancedCrossHairState extends CrossHairMovedEventParams {
  symbol?: string;
  account?: string;
}

/**
 * TradingView-style subscription interface
 */

export interface ISubscription<T extends (...args: any[]) => void> {
  subscribe(obj: object | null, callback: T): void;
  unsubscribe(obj: object | null, callback: T): void;
  unsubscribeAll(obj: object | null): void;
}

/**
 * Context menu item (matches TradingView's interface)
 */
export interface ContextMenuItem {
  /** Above ('top') or below ('bottom') the rows the chart adds itself. Order within each group is kept. */
  position: 'top' | 'bottom';
  text: string;
  click: () => void;
  enabled?: boolean;
  /** A toggle: set, the item is a checkbox shown with or without a check mark. */
  checked?: boolean;
}

/**
 * Context menu callback
 */
export type ContextMenuCallback = (unixTime: number, price: number) => ContextMenuItem[];

/**
 * Where the chart opened its context menu, and how to close it again.
 *
 * A host that renders its own widget there gets the anchor in the same space
 * the chart placed the menu in - page coordinates on web, chart coordinates on
 * native - and owns everything inside it.
 */
/**
 * `retainCrosshair` is for a host menu that completed its action rather than
 * being dismissed - submitting a quick order leaves the crosshair, and its "+"
 * button, exactly where it was so the next order is one tap away.
 */
export interface ContextMenuCloseOptions {
  retainCrosshair?: boolean;
}

export interface ContextMenuRenderContext {
  unixTime: number;
  price: number;
  anchorX: number;
  anchorY: number;
  viewportWidth?: number;
  viewportHeight?: number;
  close: (options?: ContextMenuCloseOptions) => void;
}

/**
 * Native hosts can return this from renderContextMenu when the menu content has
 * a known first-frame size. The native overlay uses the hint before layout
 * measurement so custom menus do not jump after the first render.
 */
export interface NativeContextMenuRenderResult {
  content: ReactNode;
  width?: number;
  height?: number;
}

/**
 * Time scale API (subset of TradingView's ITimeScaleApi)
 */
export interface ITimeScaleApi {
  defaultRightOffset(): {
    value(): number;
    setValue(value: number): void;
    subscribe(callback: (value: number) => void): void;
  };
  setBarSpacing(value: number): void;
  setRightOffset(value: number): void;
  barSpacingChanged(): ISubscription<(value: number) => void>;
  rightOffsetChanged(): ISubscription<(value: number) => void>;
}

export type OrderLineLengthUnit = 'pixel' | 'percentage';
export type PositionLineLengthUnit = 'pixel' | 'percentage';

/**
 * Order line options
 */
export interface OrderLineOptions {
  orderId?: string;
  price?: number;
  quantity?: number;
  text?: string;
  lineColor?: string;
  bodyBackgroundColor?: string;
  bodyTextColor?: string;
  bodyBorderColor?: string;
  quantityBackgroundColor?: string;
  quantityTextColor?: string;
  quantityBorderColor?: string;
  cancelButtonBackgroundColor?: string;
  cancelButtonIconColor?: string;
  cancelButtonBorderColor?: string;
  editable?: boolean;
  cancellable?: boolean;
}

/**
 * Order line adapter (matches TradingView's IOrderLineAdapter)
 */
export interface IOrderLineAdapter {
  remove(): void;
  onModify(callback: OemsActionCallback): this;
  onModify<T>(data: T, callback: (data: T) => Awaitable<OemsActionResult>): this;
  onMove(callback: OemsPriceActionCallback): this;
  onMove<T>(data: T, callback: (data: T) => Awaitable<OemsActionResult>): this;
  /** Fires after onMove (if committed), or alone when a web drag ends without a move. */
  onMoveEnd?(callback: (committed: boolean) => void): this;
  onMoving(callback: OemsPriceActionCallback): this;
  onMoving<T>(data: T, callback: (data: T) => Awaitable<OemsActionResult>): this;
  onCancel(callback: OemsActionCallback): this;
  onCancel<T>(data: T, callback: (data: T) => Awaitable<OemsActionResult>): this;
  getPrice(): number;
  setPrice(value: number): this;
  getText(): string;
  setText(value: string): this;
  getTooltip(): string;
  setTooltip(value: string): this;
  getModifyTooltip(): string;
  setModifyTooltip(value: string): this;
  getCancelTooltip(): string;
  setCancelTooltip(value: string): this;
  getQuantity(): string;
  setQuantity(value: string): this;
  getEditable(): boolean;
  setEditable(value: boolean): this;
  getCancellable(): boolean;
  setCancellable(value: boolean): this;
  getExtendLeft(): boolean;
  setExtendLeft(value: boolean): this;
  getLineLength(): number;
  getLineLengthUnit(): OrderLineLengthUnit;
  setLineLength(value: number, unit?: OrderLineLengthUnit): this;
  getLineStyle(): number;
  setLineStyle(value: number): this;
  getLineWidth(): number;
  setLineWidth(value: number): this;
  getBodyFont(): string;
  setBodyFont(value: string): this;
  getQuantityFont(): string;
  setQuantityFont(value: string): this;
  getLineColor(): string;
  setLineColor(value: string): this;
  getBodyBorderColor(): string;
  setBodyBorderColor(value: string): this;
  getBodyBackgroundColor(): string;
  setBodyBackgroundColor(value: string): this;
  getBodyTextColor(): string;
  setBodyTextColor(value: string): this;
  getQuantityBorderColor(): string;
  setQuantityBorderColor(value: string): this;
  getQuantityBackgroundColor(): string;
  setQuantityBackgroundColor(value: string): this;
  getQuantityTextColor(): string;
  setQuantityTextColor(value: string): this;
  getCancelButtonBorderColor(): string;
  setCancelButtonBorderColor(value: string): this;
  getCancelButtonBackgroundColor(): string;
  setCancelButtonBackgroundColor(value: string): this;
  getCancelButtonIconColor(): string;
  setCancelButtonIconColor(value: string): this;
}

/**
 * Position line options
 */
export interface PositionLineOptions {
  positionId?: string;
  price?: number;
  quantity?: number;
  text?: string;
  lineColor?: string;
  bodyBackgroundColor?: string;
  bodyTextColor?: string;
  bodyBorderColor?: string;
  quantityBackgroundColor?: string;
  quantityTextColor?: string;
  quantityBorderColor?: string;
  reverseButtonBackgroundColor?: string;
  reverseButtonIconColor?: string;
  reverseButtonBorderColor?: string;
  closeButtonBackgroundColor?: string;
  closeButtonIconColor?: string;
  closeButtonBorderColor?: string;
  protectTooltipText?: string;
}

/**
 * Position line adapter (matches TradingView's IPositionLineAdapter)
 */
export interface IPositionLineAdapter {
  remove(): void;
  onClose(callback: OemsActionCallback): this;
  onClose<T>(data: T, callback: (data: T) => Awaitable<OemsActionResult>): this;
  onModify(callback: OemsActionCallback): this;
  onModify<T>(data: T, callback: (data: T) => Awaitable<OemsActionResult>): this;
  onReverse(callback: OemsActionCallback): this;
  onReverse<T>(data: T, callback: (data: T) => Awaitable<OemsActionResult>): this;
  getPrice(): number;
  setPrice(value: number): this;
  getText(): string;
  setText(value: string): this;
  getTooltip(): string;
  setTooltip(value: string): this;
  getProtectTooltip(): string;
  setProtectTooltip(value: string): this;
  getCloseTooltip(): string;
  setCloseTooltip(value: string): this;
  getReverseTooltip(): string;
  setReverseTooltip(value: string): this;
  getQuantity(): string;
  setQuantity(value: string): this;
  getExtendLeft(): boolean;
  setExtendLeft(value: boolean): this;
  getLineLengthUnit(): PositionLineLengthUnit;
  getLineLength(): number;
  setLineLength(value: number, unit?: PositionLineLengthUnit): this;
  getLineStyle(): number;
  setLineStyle(value: number): this;
  getLineWidth(): number;
  setLineWidth(value: number): this;
  getBodyFont(): string;
  setBodyFont(value: string): this;
  getQuantityFont(): string;
  setQuantityFont(value: string): this;
  getLineColor(): string;
  setLineColor(value: string): this;
  getBodyBorderColor(): string;
  setBodyBorderColor(value: string): this;
  getBodyBackgroundColor(): string;
  setBodyBackgroundColor(value: string): this;
  getBodyTextColor(): string;
  setBodyTextColor(value: string): this;
  getQuantityBorderColor(): string;
  setQuantityBorderColor(value: string): this;
  getQuantityBackgroundColor(): string;
  setQuantityBackgroundColor(value: string): this;
  getQuantityTextColor(): string;
  setQuantityTextColor(value: string): this;
  getReverseButtonBorderColor(): string;
  setReverseButtonBorderColor(value: string): this;
  getReverseButtonBackgroundColor(): string;
  setReverseButtonBackgroundColor(value: string): this;
  getReverseButtonIconColor(): string;
  setReverseButtonIconColor(value: string): this;
  getCloseButtonBorderColor(): string;
  setCloseButtonBorderColor(value: string): this;
  getCloseButtonBackgroundColor(): string;
  setCloseButtonBackgroundColor(value: string): this;
  getCloseButtonIconColor(): string;
  setCloseButtonIconColor(value: string): this;
}

export interface Mark {
  id: string | number;
  time: number;
  color: string;
  text: string;
  label: string;
  labelFontColor?: string;
  minSize?: number;
}

export interface TimescaleMark {
  id: string | number;
  time: number;
  color: string;
  label: string;
  tooltip?: string[];
}

export interface SearchSymbolResultItem {
  symbol: string;
  full_name?: string;
  description: string;
  exchange: string;
  ticker?: string;
  type: string;
}

export interface SymbolResolveExtension {
  currencyCode?: string;
  unitId?: string;
}

export interface HistoryMetadata {
  noData?: boolean;
  nextTime?: number | null;
}

export interface DOMData {
  snapshot: boolean;
  asks: Array<[number, number]>;
  bids: Array<[number, number]>;
}

export interface TradingQuotes {
  s: 'ok' | 'error';
  n: string;
  v?: Record<string, string | number>;
}

export type SearchInitiationPoint = string;
export type SearchSymbolsCallback = (items: SearchSymbolResultItem[]) => void;
export type ResolveCallback = (symbolInfo: LibrarySymbolInfo) => void;
export type DatafeedErrorCallback = (reason: string) => void;
export type HistoryCallback = (bars: DatafeedBar[], meta?: HistoryMetadata) => void;
export type SubscribeBarsCallback = (bar: DatafeedBar) => void;
export type GetMarksCallback<T> = (marks: T[]) => void;
export type ServerTimeCallback = (serverTime: number) => void;
export type DOMCallback = (data: DOMData) => void;
export type QuotesCallback = (data: TradingQuotes[]) => void;
export type QuotesErrorCallback = (reason: string) => void;

export interface IDatafeedChartApi {
  getMarks?(
    symbolInfo: LibrarySymbolInfo,
    from: number,
    to: number,
    onDataCallback: GetMarksCallback<Mark>,
    resolution: ResolutionString,
  ): void;
  getTimescaleMarks?(
    symbolInfo: LibrarySymbolInfo,
    from: number,
    to: number,
    onDataCallback: GetMarksCallback<TimescaleMark>,
    resolution: ResolutionString,
  ): void;
  getServerTime?(callback: ServerTimeCallback): void;
  searchSymbols(
    userInput: string,
    exchange: string,
    symbolType: string,
    onResult: SearchSymbolsCallback,
    searchSource?: SearchInitiationPoint,
  ): void;
  resolveSymbol(
    symbolName: string,
    onResolve: ResolveCallback,
    onError: DatafeedErrorCallback,
    extension?: SymbolResolveExtension,
  ): void;
  getBars(
    symbolInfo: LibrarySymbolInfo,
    resolution: ResolutionString,
    periodParams: PeriodParams,
    onResult: HistoryCallback,
    onError: DatafeedErrorCallback,
  ): void;
  /**
   * Bars a datafeed already holds, returned synchronously, for painting while
   * the live request is in flight. Takes a raw symbol rather than a
   * LibrarySymbolInfo precisely so it can be asked before resolveSymbol — which
   * on a cold exchange blocks for as long as its market list takes to load,
   * though candles themselves need nothing from that list.
   *
   * Implementations must return a contiguous run ending at the most recent
   * closed bar, or nothing. A set with a hole in it would render as a chart
   * with missing history. A qualified symbol must only read that market's cache.
   *
   * Additive: this is not part of the TradingView datafeed interface.
   */
  getCachedBars?(symbol: string, resolution: ResolutionString, periodParams: PeriodParams): DatafeedBar[];
  /**
   * Which data source (venue) the feed currently serves. A feed re-pointed at
   * another venue under the same symbol reports it only through
   * `onResetCacheNeededCallback`, exactly like a reconnect; a changed identity
   * at that reset is what tells the core to treat it as a market switch
   * (AGT-136). It must stay the same across a reconnect to the same venue.
   * The web widget also uses the venue to qualify bare symbols. Use a venue code
   * or a venue code followed by `:live` or `:testnet`.
   *
   * Additive: this is not part of the TradingView datafeed interface. Without
   * it, every reset is read as a reconnect.
   */
  getSourceIdentity?(): string;
  subscribeBars(
    symbolInfo: LibrarySymbolInfo,
    resolution: ResolutionString,
    onTick: SubscribeBarsCallback,
    listenerGuid: string,
    onResetCacheNeededCallback: () => void,
  ): void;
  unsubscribeBars(listenerGuid: string): void;
  subscribeDepth?(symbol: string, callback: DOMCallback): string;
  unsubscribeDepth?(subscriberUID: string): void;
  getVolumeProfileResolutionForPeriod?(
    currentResolution: ResolutionString,
    from: number,
    to: number,
    symbolInfo: LibrarySymbolInfo,
  ): ResolutionString;
}

export interface IDatafeedQuotesApi {
  getQuotes(symbols: string[], onDataCallback: QuotesCallback, onErrorCallback: QuotesErrorCallback): void;
  subscribeQuotes(
    symbols: string[],
    fastSymbols: string[],
    onRealtimeCallback: QuotesCallback,
    listenerGUID: string,
  ): void;
  unsubscribeQuotes(listenerGUID: string): void;
}

export interface IExternalDatafeed {
  onReady(callback: (configuration: DatafeedConfiguration) => void): void;
}

/**
 * TradingView-compatible datafeed interface.
 */
export interface IBasicDataFeed extends IDatafeedChartApi, IExternalDatafeed {}

/**
 * Execution line direction (matches TradingView's Direction type)
 */
export type ExecutionDirection = 'buy' | 'sell';

/**
 * Execution line adapter (matches TradingView's IExecutionLineAdapter)
 */
export interface IExecutionLineAdapter {
  remove(): void;
  getPrice(): number;
  setPrice(price: number): this;
  getTime(): number;
  setTime(time: number): this;
  getDirection(): ExecutionDirection;
  setDirection(direction: ExecutionDirection): this;
  getText(): string;
  setText(text: string): this;
  getTooltip(): string;
  setTooltip(tooltip: string): this;
  getArrowHeight(): number;
  setArrowHeight(height: number): this;
  getArrowSpacing(): number;
  setArrowSpacing(spacing: number): this;
  getFont(): string;
  setFont(font: string): this;
  getTextColor(): string;
  setTextColor(color: string): this;
  getArrowColor(): string;
  setArrowColor(color: string): this;
}

/**
 * Study info (for getAllStudies)
 */
export interface StudyInfo {
  id: string;
  name: string;
  isVisible: boolean;
  inputs: Record<string, unknown>;
}

/**
 * Study API for controlling indicators
 */
export interface IStudyApi {
  /** Apply style overrides to the study */
  applyOverrides(overrides: Record<string, unknown>): void;
  /** Remove the study from the chart */
  remove(): void;
  /** Update input values */
  setInputs(inputs: Record<string, unknown>): void;
  /** Get current input values */
  getInputs(): Record<string, unknown>;
  /** Get the study ID */
  getId(): string;
  /** Get the study name */
  getName(): string;
}

/**
 * Datafeed configuration
 */
export interface DatafeedConfiguration {
  supported_resolutions?: ResolutionString[];
  supports_marks?: boolean;
  supports_time?: boolean;
  supports_timescale_marks?: boolean;
}

/**
 * Library symbol info (subset of TradingView's)
 */
export interface LibrarySymbolInfo {
  name: string;
  ticker?: string;
  exchange?: string;
  full_name?: string;
  description?: string;
  type?: string;
  session?: string;
  timezone?: string;
  minmov?: number;
  pricescale?: number;
  has_intraday?: boolean;
  has_seconds?: boolean;
  has_daily?: boolean;
  has_weekly_and_monthly?: boolean;
  intraday_multipliers?: string[];
  seconds_multipliers?: string[];
  supported_resolutions?: ResolutionString[];
}

export interface SymbolExt extends LibrarySymbolInfo {
  symbol: string;
}

/**
 * Period params for getBars
 */
export interface PeriodParams {
  from: number;
  to: number;
  countBack?: number;
  firstDataRequest?: boolean;
}

/**
 * Widget options (mirrors TradingView's TradingTerminalWidgetOptions)
 */
export interface TealchartWidgetOptions {
  container: HTMLElement;
  overlayHost?: WebOverlayHostFactory;
  symbol: string;
  /** Initial interval. Numeric legacy values are stringified; null/empty values use the persisted/default interval. */
  interval?: ResolutionString | number | null;
  datafeed: IBasicDataFeed;
  /**
   * How far the host's time is ahead of the device's clock, in ms. Bar countdowns go by it, so they
   * stay right where that clock is wrong. Asked again whenever the last bar changes.
   */
  clockOffsetMs?: () => number;
  /** Initial render options applied before overrides and symbol metadata. */
  renderOptions?: Partial<RenderOptions>;
  /**
   * Whether a view the chart places itself (first load, reload, reset) keeps the newest candle clear of
   * the price axis, which candles are drawn under. On a phone-width chart the usual gap is narrower than
   * the axis. Default: false, the usual gap. Native has `liveEdgeRightMargin` instead.
   */
  keepNewestCandleClearOfPriceAxis?: boolean;
  /** Localized web chart failure notice and Retry labels. Omitted entries use English defaults. */
  translations?: ChartFailureNoticeTranslations;
  /** Initial user drawing state. */
  userDrawingState?: UserDrawingState;
  /** Called when the widget updates user drawing state through input or its public API. */
  onUserDrawingStateChange?: (state: UserDrawingState) => void;
  /**
   * Called after a user drawing command changes state. Direct API state
   * replacement and layout import emit a non-undoable `replaceState` command
   * event when the committed drawing layout changes.
   */
  onUserDrawingCommand?: UserDrawingCommandEventListener;
  /** Called when app or widget code asks to open the user drawing object tree. */
  onUserDrawingObjectTreeOpen?: (model: UserDrawingObjectTreeModel) => void;
  /** Called when app or widget code asks to open selected drawing properties. */
  onUserDrawingPropertiesOpen?: (intent: UserDrawingPropertiesIntent) => void;
  locale?: string;
  autosize?: boolean;
  fullscreen?: boolean;
  theme?: ChartThemeInput;
  overrides?: ChartOverrides;
  // Additional Tealstreet-specific options
  account?: string;
  /** Unique key for per-chart state persistence (e.g., panelId or tabId) */
  chartKey?: string;
  /** Start of every browser storage key the chart writes, so it does not meet another app's keys. */
  storagePrefix?: string;
  /** Whether to show the built-in top bar with timeframe selector (default: true) */
  showTopBar?: boolean;
  /** Hides the legend of every pane, as native's option does. A failed load and its Retry still show. */
  hideLegend?: boolean;
  /** Hides the gear in the bottom right corner. */
  hideSettingsButton?: boolean;
  /** Enable the expandable indicator Data Window (default: false). */
  showDataWindow?: boolean;
  onAnalysisRequest?: (intent: AnalysisRequestIntent) => void;
  /** Called when the built-in top bar symbol control is clicked. */
  onSymbolClick?: () => void;
  /**
   * SaveLoadAdapter for loading/saving layouts (same pattern as TradingView's save_load_adapter)
   * When provided, enables layout selector UI in the top bar.
   * When omitted, the widget falls back to a localStorage-backed adapter so
   * layouts persist by default (see disable_default_layout_persistence).
   */
  save_load_adapter?: import('./transformer').ISaveLoadAdapter;
  /**
   * Opt out of the default localStorage-backed layout persistence used when no
   * save_load_adapter is supplied. Set true for fully ephemeral charts.
   */
  disable_default_layout_persistence?: boolean;
  /**
   * Auto-save delay in seconds (same pattern as TradingView's auto_save_delay)
   * When set, automatically saves the layout after this many seconds of inactivity
   * following a change. Set to 0 or omit to disable auto-save.
   * Defaults to a short delay only when the default localStorage adapter is used.
   */
  auto_save_delay?: number;
  /**
   * Factory function to create a Tealscript Web Worker.
   * Required to enable Tealscript indicators.
   *
   * For Vite/Turbopack:
   * ```typescript
   * createTealscriptWorker: () => new Worker(
   *   new URL('@tealstreet/tealscript/src/worker/worker.ts', import.meta.url),
   *   { type: 'module' }
   * )
   * ```
   */
  createTealscriptWorker?: () => Worker;
  /** Explicit TealScript backend override. Intended for tests, CLI harnesses and controlled cutover. */
  tealscriptExecutionBackend?: TealscriptExecutionBackend;
  /**
   * Host-registered Pine libraries available to TealScript imports.
   */
  getTealscriptLibraries?: () => Map<string, Program>;
  /**
   * Resolves serializable request.* data misses emitted by TealScript workers.
   */
  resolveTealscriptRequestData?: TealscriptRequestDataResolver;
  /**
   * Host-supplied Tealscript indicators, such as user-authored Tealchart studies.
   * These use the normal Tealscript worker runtime and are never jailbreak indicators.
   */
  customTealscriptIndicators?: BuiltinIndicator[];
  /**
   * These are all the host has, so one that a saved layout names and the list lacks is gone for good. Leave it out
   * while the list is still loading: old drawings could move to another pane. Later lists say it for themselves.
   */
  customTealscriptIndicatorsComplete?: boolean;
  /**
   * Host-supplied indicator categories for custom indicator catalogs.
   * Tealchart renders them only when matching indicators are available.
   */
  additionalIndicatorCategories?: IndicatorCategory[];
  /**
   * Called when a TealScript study emits a parse/runtime error after creation.
   * The script id is the study id returned by createStudy().
   */
  onTealscriptError?: (scriptId: string, error: WorkerError) => void;
  /**
   * Called with a compact, non-source execution summary for every accepted
   * TealScript worker result and runtime halt.
   */
  onTealscriptExecution?: (summary: TealscriptExecutionTelemetry) => void;
  /**
   * Gap detection configuration for automatic bar recovery.
   * When enabled, the chart will detect gaps in bar data (from network issues,
   * tab visibility changes, laptop sleep, etc.) and automatically refetch.
   */
  gapDetection?: GapDetectionOptions;
  /** Recovery decisions for host diagnostics; hosts control reporting volume. */
  onDatafeedRecovery?: (event: {
    decision: string;
    reason: string;
    symbol: string;
    resolution: string;
    guid?: string;
    retryInMs?: number;
  }) => void;
  /**
   * Whether to show TP/SL bracket buttons on position lines.
   * When enabled, position lines show draggable TP (take profit) and SL (stop loss) buttons.
   * Default: true
   */
  showBracketButtons?: boolean;
  /**
   * Whether to enable debug logging for this chart instance.
   * When enabled, logs are captured to a ring buffer and can be displayed in the UI.
   * Console output is also enabled when true.
   * Default: false
   */
  debugLoggingEnabled?: boolean;
  /**
   * Completely disable the debug overlay and logger (for performance profiling).
   * When true, no logger is created and no debug UI is shown.
   * Default: false
   */
  disableDebugOverlay?: boolean;
  /**
   * Factory map for jailbreak (canvas-drawing) indicators.
   * Keys are builtin indicator IDs (e.g., 'dwmo').
   * Values are factory functions that return a BarsIndicator instance.
   *
   * When an IndicatorInstance references a jailbreak builtin, the widget
   * uses this map to instantiate the BarsIndicator and register it with
   * the JailbreakIndicatorManager.
   */
  jailbreakIndicatorFactories?: Record<string, () => import('./jailbreak/BarsIndicator').BarsIndicator>;
}

// ============================================================================
// Order/Position Line Render Data (Internal)
// These types extract displayable properties from line adapters for rendering
// ============================================================================

/**
 * Profit state for position line PnL coloring
 */
export type ProfitState = 'positive' | 'negative' | 'neutral';

/**
 * Bracket configuration for TP/SL
 */
export interface BracketConfig {
  takeProfit?: number;
  stopLoss?: number;
  takeProfitColor?: string;
  takeProfitTextColor?: string;
  stopLossColor?: string;
  stopLossTextColor?: string;
}

/**
 * Position data for TEALSTREET extensions
 */
export interface PositionData {
  entryPrice: number;
  notional: number;
  isLong: boolean;
}

export interface BracketPnlCalculatorResult {
  pnl: number;
  percentDistance: number;
  label?: string;
}

export type BracketPnlCalculator = (
  price: number,
  type: 'tp' | 'sl',
  partialPercent?: number,
) => BracketPnlCalculatorResult;

/**
 * Internal render data extracted from order line adapter
 * Contains all properties needed to draw an order line on canvas
 */
export interface OrderLineRenderData {
  id: string;
  /** External order ID (e.g., exchange order ID) for deduplication */
  orderId?: string;
  price: number;
  quantity: string;
  quantityShort: string; // TEALSTREET: compact display
  text: string;
  textShort: string; // TEALSTREET: compact display
  /** Set through `setEdgeMarkerText`: drawn at the plot's top or bottom edge while the price is off it. */
  edgeMarkerText?: string;
  // Line styling
  lineColor: string;
  lineStyle: number; // 0=solid, 1=dotted, 2=dashed, 4=long-dashed
  lineWidth: number;
  lineLength: number;
  lineLengthUnit: OrderLineLengthUnit;
  extendLeft: boolean;
  // State
  editable: boolean;
  cancellable: boolean;
  cancelAsSubmit: boolean;
  // Body styling
  bodyBackgroundColor: string;
  bodyTextColor: string;
  bodyBorderColor: string;
  bodyFont: string;
  // Quantity box styling
  quantityBackgroundColor: string;
  quantityTextColor: string;
  quantityBorderColor: string;
  quantityFont: string;
  // Cancel button styling
  cancelButtonBackgroundColor: string;
  cancelButtonIconColor: string;
  cancelButtonBorderColor: string;
  // Tooltips
  tooltip: string;
  cancelTooltip: string;
  modifyTooltip: string;
  // TEALSTREET: Bracket state
  brackets: BracketConfig | null;
  /** See `PriceLine.bracketsEditable`; set through `setBracketsEditable`. */
  bracketsEditable?: boolean;
  partialEnabled: boolean;
  partialPercents?: number[];
  /** Current OEMS action lifecycle state for presentation and input blocking. */
  actionState?: OemsLineActionState;
  /** Set through `setContextMenuItems`; see `OrderLineContextMenuItem`. */
  contextMenuItems?: readonly OrderLineContextMenuItem[];
  /** Adapter callbacks carried through render data for direct invocation */
  callbacks?: {
    onMove?: OemsPriceActionCallback;
    onMoveEnd?: (committed: boolean) => void;
    onMoving?: OemsPriceActionCallback;
    onTPClick?: OemsActionCallback;
    onSLClick?: OemsActionCallback;
    onTPMove?: OemsPriceActionCallback;
    onSLMove?: OemsPriceActionCallback;
    onTPMoveEnd?: OemsPriceActionCallback;
    onSLMoveEnd?: OemsPriceActionCallback;
    onCancel?: OemsActionCallback;
    onContextMenuItemClick?: OrderLineContextMenuItemClickCallback;
  };
}

/**
 * Internal render data extracted from position line adapter
 * Contains all properties needed to draw a position line on canvas
 */
export interface PositionLineRenderData {
  id: string;
  /** External position ID for deduplication */
  positionId?: string;
  price: number;
  quantity: string;
  quantityShort: string; // TEALSTREET: compact display
  text: string;
  textShort: string; // TEALSTREET: compact display
  // Line styling
  lineColor: string;
  lineStyle: number; // 0=solid, 1=dotted, 2=dashed, 4=long-dashed
  lineWidth: number;
  lineLength: number;
  lineLengthUnit: PositionLineLengthUnit;
  extendLeft: boolean;
  // Body styling
  bodyBackgroundColor: string;
  bodyTextColor: string;
  bodyBorderColor: string;
  bodyFont: string;
  // Quantity box styling
  quantityBackgroundColor: string;
  quantityTextColor: string;
  quantityBorderColor: string;
  quantityFont: string;
  // Close button styling
  closeable: boolean; // Whether close button is shown (set when onClose callback is provided)
  closeButtonBackgroundColor: string;
  closeButtonIconColor: string;
  closeButtonBorderColor: string;
  // Reverse button styling
  reversible: boolean; // Whether reverse button is shown (set when onReverse callback is provided)
  reverseButtonBackgroundColor: string;
  reverseButtonIconColor: string;
  reverseButtonBorderColor: string;
  // Tooltips
  tooltip: string;
  closeTooltip: string;
  reverseTooltip: string;
  protectTooltipText: string;
  // TEALSTREET extensions
  pnl: string;
  pnlShort: string;
  profitState: ProfitState;
  /** Set through `setStopLossText`: a chip naming the position's live stop, e.g. "SL 93,414". */
  stopLossText?: string;
  brackets: BracketConfig | null;
  partialEnabled: boolean;
  partialPercents?: number[];
  /** Set through `setBracketScale`: what a TP/SL drag released on Scale splits. */
  bracketScale?: BracketScaleConfig | null;
  positionData: PositionData | null;
  /** Current OEMS action lifecycle state for presentation and input blocking. */
  actionState?: OemsLineActionState;
  /** Optional menu, with the same item shape and interaction as order lines. */
  contextMenuItems?: readonly OrderLineContextMenuItem[];
  /** Adapter callbacks carried through render data for direct invocation */
  callbacks?: {
    onTPClick?: OemsActionCallback;
    onSLClick?: OemsActionCallback;
    onTPMove?: OemsPriceActionCallback;
    onSLMove?: OemsPriceActionCallback;
    onTPMoveEnd?: OemsPriceActionCallback;
    onSLMoveEnd?: OemsPriceActionCallback;
    onClose?: OemsActionCallback;
    onBracketScale?: BracketScaleActionCallback;
    onReverse?: OemsActionCallback;
    onContextMenuItemClick?: OrderLineContextMenuItemClickCallback;
  };
}

/**
 * Internal render data extracted from execution line adapter.
 * Contains all properties needed to draw execution markers on canvas.
 */
export interface ExecutionLineRenderData {
  id: string;
  price: number;
  /** Unix timestamp in seconds for TradingView compatibility */
  time: number;
  direction: ExecutionDirection;
  text: string;
  tooltip: string;
  arrowHeight: number;
  arrowSpacing: number;
  font: string;
  textColor: string;
  arrowColor: string;
  /**
   * `arrow` is TradingView's execution glyph: a tall stem-and-head marker drawn
   * `arrowSpacing` px beside the bar. `caret` is the squat triangle planted ON
   * the price that `createMultipointShape({ shape: 'icon' })` produces, which is
   * what the web app's fill markers use. Defaults to `arrow`.
   */
  markerShape?: ExecutionMarkerShape;
  /**
   * The orders behind a caret. Carets that have it get the order-count badge and
   * the hover tooltip, and shrink where they would overlap; `arrowHeight` is then a maximum.
   */
  fill?: FillMarkerData;
}

export type ExecutionMarkerShape = 'arrow' | 'caret';

/**
 * One entry in an order line's context menu: right-click on web, long-press on
 * native. The menu opens only on a line with at least one item and a click
 * callback, so a host decides per line - by order type, say - which lines get it.
 */
export interface OrderLineContextMenuItem {
  /** Stable key handed back to `onContextMenuItemClick`. */
  id: string;
  text: string;
  /** Defaults to true. A disabled item is shown but cannot be chosen. */
  enabled?: boolean;
}

/**
 * The anchor is where the menu opened, in the same space as
 * `ContextMenuRenderContext`: page coordinates on web, chart coordinates on
 * native. A host can open its own confirmation there.
 */
export interface OrderLineContextMenuItemClickEvent {
  itemId: string;
  anchorX: number;
  anchorY: number;
}

export type OrderLineContextMenuItemClickCallback = (event: OrderLineContextMenuItemClickEvent) => void;

// ============================================================================
// TEALSTREET Extension Interfaces
// Custom methods added via patches to TradingView library
// ============================================================================

/**
 * TEALSTREET extensions for order line adapter
 * These methods are available in the patched TradingView library
 */
export interface TealstreetOrderLineExtensions {
  /** Stable external order identity used to match callbacks and external snapshots. */
  setOrderId(orderId: string): this;
  /** Render the cancel button as a submit action while preserving onCancel semantics. */
  setCancelAsSubmit(enabled: boolean): this;
  /**
   * Text for a marker at the top or bottom edge of the price pane, drawn while the order's price
   * is outside the visible range, with an arrow toward it (TEAL-632). Null or empty removes it.
   * A Tealchart-only extension: hosts call it with optional chaining.
   */
  setEdgeMarkerText(text: string | null): this;
  // Compact display for mobile
  setTextShort(text: string): this;
  setQuantityShort(quantity: string): this;
  // Bracket TP/SL controls
  setBrackets(brackets: BracketConfig | null): this;
  setPartialEnabled(enabled: boolean): this;
  /**
   * Whether this order's TP/SL may be dragged. Leave it unset for the original
   * behaviour; true also lets the TP and SL lines themselves be dragged; false
   * makes the tag handles and lines display-only. A Tealchart-only extension.
   */
  setBracketsEditable(editable: boolean): this;
  /**
   * Five-slot custom partial ladder for the TP/SL magnet. Both Tealchart and
   * the patched TradingView bundles implement this; the call site keeps the
   * optional-chaining guard so a stale cached bundle on the user's machine
   * degrades silently instead of throwing.
   */
  setPartialPercents(percents: number[]): this;
  setPnlCalculator(calculator: BracketPnlCalculator): this;
  // Bracket callbacks
  onTPClick(callback: OemsActionCallback): this;
  onSLClick(callback: OemsActionCallback): this;
  onTPMove(callback: OemsPriceActionCallback): this;
  onSLMove(callback: OemsPriceActionCallback): this;
  onTPMoveEnd(callback: OemsPriceActionCallback): this;
  onSLMoveEnd(callback: OemsPriceActionCallback): this;
  /**
   * Replace the line's context-menu items. An empty list removes the menu.
   * Re-set them as the order changes; the adapter keeps its identity.
   */
  setContextMenuItems(items: readonly OrderLineContextMenuItem[]): this;
  getContextMenuItems(): readonly OrderLineContextMenuItem[];
  /** Register once; read the host's current order at call time. */
  onContextMenuItemClick(callback: OrderLineContextMenuItemClickCallback): this;
}

/**
 * TEALSTREET extensions for position line adapter
 * These methods are available in the patched TradingView library
 */
export interface TealstreetPositionLineExtensions {
  /** Stable external position identity used to match callbacks and external snapshots. */
  setPositionId(positionId: string): this;
  // PnL display
  setPnl(pnl: string): this;
  setPnlShort(pnl: string): this;
  setProfitState(state: ProfitState): this;
  /**
   * A label chip naming the position's live stop (TEAL-632), so a stop the chart cannot show is
   * still visible on the line. Null or empty removes it. A Tealchart-only extension.
   */
  setStopLossText(text: string | null): this;
  setQuantityShort(quantity: string): this;
  // Position data for calculations
  setPositionData(data: PositionData): this;
  // Bracket TP/SL controls
  setBrackets(brackets: BracketConfig | null): this;
  setPartialEnabled(enabled: boolean): this;
  /**
   * Five-slot custom partial ladder for the TP/SL magnet. Both Tealchart and
   * the patched TradingView bundles implement this; the call site keeps the
   * optional-chaining guard so a stale cached bundle on the user's machine
   * degrades silently instead of throwing.
   */
  setPartialPercents(percents: number[]): this;
  /**
   * Adds the Scale button to the right of 100% while partials are on. Null
   * takes it away and drops a held Scale line, so a host clears it whenever
   * the position can no longer be traded. Optional: a TradingView line cast to
   * this type has neither method, so call both with `?.`.
   */
  setBracketScale?(config: BracketScaleConfig | null): this;
  setPnlCalculator(calculator: BracketPnlCalculator): this;
  // Bracket callbacks
  onTPClick(callback: OemsActionCallback): this;
  onSLClick(callback: OemsActionCallback): this;
  onTPMove(callback: OemsPriceActionCallback): this;
  onSLMove(callback: OemsPriceActionCallback): this;
  onTPMoveEnd(callback: OemsPriceActionCallback): this;
  onSLMoveEnd(callback: OemsPriceActionCallback): this;
  onBracketScale?(callback: BracketScaleActionCallback): this;
  /** Opt in to the line menu; an empty list removes it. */
  setContextMenuItems(items: readonly OrderLineContextMenuItem[]): this;
  getContextMenuItems(): readonly OrderLineContextMenuItem[];
  onContextMenuItemClick(callback: OrderLineContextMenuItemClickCallback): this;
}

/**
 * Combined order line adapter with TEALSTREET extensions
 */
export type FullOrderLineAdapter = IOrderLineAdapter & TealstreetOrderLineExtensions;

/**
 * Combined position line adapter with TEALSTREET extensions
 */
export type FullPositionLineAdapter = IPositionLineAdapter & TealstreetPositionLineExtensions;

/**
 * Internal order line callbacks (used for interaction handling)
 * @internal
 */
export interface OrderLineCallbacks {
  onMove: OemsPriceActionCallback | null;
  onMoveEnd?: ((committed: boolean) => void) | null;
  onMoving: OemsPriceActionCallback | null;
  onCancel: OemsActionCallback | null;
  onModify: OemsActionCallback | null;
  pnlCalculator: BracketPnlCalculator | null;
  onTPClick: OemsActionCallback | null;
  onSLClick: OemsActionCallback | null;
  onTPMove: OemsPriceActionCallback | null;
  onSLMove: OemsPriceActionCallback | null;
  onTPMoveEnd: OemsPriceActionCallback | null;
  onSLMoveEnd: OemsPriceActionCallback | null;
  onContextMenuItemClick: OrderLineContextMenuItemClickCallback | null;
}

/**
 * Internal position line callbacks (used for interaction handling)
 * @internal
 */
export interface PositionLineCallbacks {
  onClose: OemsActionCallback | null;
  onReverse: OemsActionCallback | null;
  onModify: OemsActionCallback | null;
  pnlCalculator: BracketPnlCalculator | null;
  onTPClick: OemsActionCallback | null;
  onSLClick: OemsActionCallback | null;
  onTPMove: OemsPriceActionCallback | null;
  onSLMove: OemsPriceActionCallback | null;
  onTPMoveEnd: OemsPriceActionCallback | null;
  onSLMoveEnd: OemsPriceActionCallback | null;
  onContextMenuItemClick: OrderLineContextMenuItemClickCallback | null;
}

/**
 * Internal order line adapter with render data getter (used by TealchartApi)
 * @internal
 */
export interface InternalOrderLineAdapter extends FullOrderLineAdapter {
  _getRenderData(): OrderLineRenderData;
  _getCallbacks(): OrderLineCallbacks;
  /** Creation order, so a removal can tell a replacement from an unrelated
   *  line already on the book. */
  _getCreatedSeq(): number;
  // TradingView API compatibility (no-op)
  setBodyFont(font: string): this;
  setQuantityFont(font: string): this;
}

/**
 * Internal position line adapter with render data getter (used by TealchartApi)
 * @internal
 */
export interface InternalPositionLineAdapter extends FullPositionLineAdapter {
  _getRenderData(): PositionLineRenderData;
  _getCallbacks(): PositionLineCallbacks;
  // TradingView API compatibility (no-op)
  setBodyFont(font: string): this;
  setQuantityFont(font: string): this;
}

/**
 * Internal execution line adapter with render data getter (used by TealchartApi)
 * @internal
 */
export interface InternalExecutionLineAdapter extends IExecutionLineAdapter {
  _getRenderData(): ExecutionLineRenderData;
}

// ============================================================================
// Unified Pane System
// All chart regions (main, indicators) are represented as panes with shared interface
// ============================================================================

/**
 * Pane type discriminator
 */
export type ChartPaneType = 'main' | 'indicator';

/**
 * Unified chart pane - main chart and indicator panes use the same interface
 * The main chart is "just another pane" with type: 'main'
 */
export interface ChartPane {
  /** Unique pane ID ('main' for main pane, `createIndicatorPaneId` for indicators) */
  id: string;
  /** Pane type - 'main' renders candles/volume, 'indicator' renders plots */
  type: ChartPaneType;
  /** Pane height as ratio of available space (0-1) */
  heightRatio: number;
  /** Current Y-axis minimum (set from viewport for main, auto-scaled or fixed for indicators) */
  yMin: number;
  /** Current Y-axis maximum */
  yMax: number;
  /** Whether the Y-axis range is fixed (false for main, true for RSI 0-100, etc.) */
  fixedRange: boolean;
  /**
   * Set false once the user scales this pane's axis by hand, which pins the
   * range against auto-scale. Distinct from `fixedRange`: that one declares a
   * range the indicator was authored with, and also makes the pane a merge
   * target for other indicators sharing it.
   */
  autoScale?: boolean;
  /** Indicator instance IDs rendered in this pane (only for type: 'indicator') */
  indicatorIds?: string[];
}

/**
 * Computed pane with pixel positions - calculated at render time from ChartPane
 */
export interface ComputedPane extends ChartPane {
  /** Pixel offset from canvas top */
  top: number;
  /** Pixel height of this pane */
  height: number;
  /** Bottom edge (top + height) */
  bottom: number;
}

/**
 * Layout configuration for all panes (new unified format)
 */
export interface UnifiedPaneLayout {
  /** All panes in render order (main first, then indicators) */
  panes: ChartPane[];
  /** Pixels reserved for time axis at bottom */
  timeAxisHeight: number;
}

/**
 * Default unified pane layout - just the main pane
 */
export const DEFAULT_UNIFIED_PANE_LAYOUT: UnifiedPaneLayout = {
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
  timeAxisHeight: TIME_AXIS_HEIGHT,
};

// ============================================================================
// Legacy Pane Types (for backward compatibility during migration)
// ============================================================================

/**
 * An indicator pane for non-overlay indicators
 * @deprecated Use ChartPane with type: 'indicator' instead
 */
export interface IndicatorPane {
  /** Unique pane ID (auto-generated) */
  id: string;
  /** Indicator instance IDs rendered in this pane */
  indicatorIds: string[];
  /** Pane height as ratio of total chart height (0-1) */
  heightRatio: number;
  /** Current Y-axis minimum */
  yMin: number;
  /** Current Y-axis maximum */
  yMax: number;
  /** Whether the Y-axis range is fixed (e.g., RSI: 0-100) */
  fixedRange: boolean;
}

/**
 * Layout configuration for all panes
 * @deprecated Use UnifiedPaneLayout instead
 */
export interface PaneLayout {
  /** Main price pane height ratio (e.g., 0.6) */
  mainPaneHeight: number;
  /** Volume pane height ratio (e.g., 0.1) */
  volumePaneHeight: number;
  /** Indicator panes (in order from top to bottom below volume) */
  indicatorPanes: IndicatorPane[];
}

/**
 * Default pane layout
 * @deprecated Use DEFAULT_UNIFIED_PANE_LAYOUT instead
 */
export const DEFAULT_PANE_LAYOUT: PaneLayout = {
  mainPaneHeight: 0.7,
  volumePaneHeight: 0.1,
  indicatorPanes: [],
};

/**
 * Default height for new indicator panes
 */
export const DEFAULT_INDICATOR_PANE_HEIGHT = 0.15;

/**
 * Minimum pane height ratio
 */
export const MIN_PANE_HEIGHT = 0.05;

/**
 * Right padding for price axis labels (pixels from canvas edge)
 */
export const PRICE_AXIS_RIGHT_PADDING = 2;

/**
 * Horizontal text padding inside boxed price-axis/y-axis tags.
 * Shared by web canvas, web Konva overlays, and native Skia tag layout.
 */
export const PRICE_AXIS_TAG_HORIZONTAL_PADDING = 4;

// ============================================================================
// Gap Detection & Recovery
// ============================================================================

/**
 * Reason for triggering a gap detection recovery
 */
export type GapDetectionReason = 'network-reconnect' | 'visibility-change' | 'bar-timeout' | 'bar-gap';

/**
 * Configuration options for gap detection
 */
export interface GapDetectionOptions {
  /** Multiplier for bar timeout (default: 2 = wait 2x the interval) */
  barTimeoutMultiplier?: number;
  /** Debounce delay for visibility changes in ms (default: 1000) */
  visibilityDebounceMs?: number;
  /** Debounce delay for network reconnection in ms (default: 2000) */
  networkDebounceMs?: number;
  /** Minimum bar timeout in ms (default: 30000) */
  minBarTimeoutMs?: number;
  /** Gap threshold multiplier - gap detected if time > interval * this (default: 1.5) */
  gapThresholdMultiplier?: number;
  /** Whether gap detection is enabled (default: true) */
  enabled?: boolean;
  /** Maximum number of recovery retries before giving up (default: 3) */
  maxRetries?: number;
  /** Base backoff time in ms, doubles each retry (default: 5000) */
  baseBackoffMs?: number;
}

/**
 * Event emitted when gap detection triggers a recovery
 */
export interface GapDetectionEvent {
  /** Reason for the recovery */
  reason: GapDetectionReason;
  /** Timestamp when the event was triggered */
  timestamp: number;
  /** Additional details about the gap */
  details?: {
    expectedBarTime?: number;
    actualBarTime?: number;
    gapMs?: number;
  };
}

/**
 * Error state from gap detection when max retries exceeded
 */
export interface GapDetectionErrorState {
  /** Whether there is an active error */
  hasError: boolean;
  /** Number of retries attempted */
  retryCount: number;
  /** Maximum retries allowed */
  maxRetries: number;
  /** The reason that caused the error */
  reason?: GapDetectionReason;
}
