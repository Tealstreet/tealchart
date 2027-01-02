/**
 * TealchartApi - Per-chart API that mirrors TradingView's IChartWidgetApi
 * Provides access to chart-specific functionality like subscriptions, trading lines, etc.
 */
import type {
  AnalysisContextReader,
  AnalysisContextReadOptions,
  AnalysisContextReadResult,
  AnalysisSnapshotRequest,
  AnalysisSnapshotResult,
  LoadedAnalysisContext,
  SimilarPatternsRequest,
  SimilarPatternsResult,
} from './analysis/types';
import type { FillMarkerData } from './fills/fillGrouping';
import type { BracketScaleConfig } from './interaction/bracketScale';
import type { CreateStudyTemplateOptions } from './transformer/studyTemplate';
import type { IndicatorChange } from './indicators/indicatorChanges';
import type { ChartCursor } from './interaction/ownCursor';
import type { PeerCursor, PeerCursorTrack } from './rendering/peerCursors';
import type { IndicatorInstance } from './state/chartState';
import type { ResolutionInput } from './utils/normalizeResolution';
import type {
  ChartView,
  ChartViewChange,
  ChartViewController,
  ChartViewFollowEnd,
  ChartViewMarket,
  ChartViewMove,
  ChartViewTarget,
} from './viewport/chartView';

import { getLoadedAnalysisSnapshot } from './analysis/loadedBars';
import { findLoadedSimilarPatterns } from './analysis/similarPatterns';
import {
  DEFAULT_BUY_CANDLE_COLOR,
  DEFAULT_TRADE_LINE_COLOR,
  DEFAULT_TRADE_LINE_FILLED_SEGMENT_LIGHT_TEXT_COLOR,
  DEFAULT_TRADE_LINE_FILLED_SEGMENT_TEXT_COLOR,
  DEFAULT_TRADE_LINE_LABEL_COLOR,
  DEFAULT_TRADE_LINE_LABEL_FONT,
} from './constants';
import { Subscription } from './events/EventEmitter';
import { IndicatorChangeReporter } from './indicators/indicatorChanges';
import { isSameBracketScale } from './interaction/bracketScale';
import {
  Awaitable,
  BracketConfig,
  BracketPnlCalculator,
  BracketScaleActionCallback,
  CrossHairMovedEventParams,
  EnhancedCrossHairState,
  ExecutionDirection,
  ExecutionLineRenderData,
  ExecutionMarkerShape,
  FullOrderLineAdapter,
  FullPositionLineAdapter,
  IExecutionLineAdapter,
  InternalExecutionLineAdapter,
  InternalOrderLineAdapter,
  InternalPositionLineAdapter,
  IStudyApi,
  ISubscription,
  ITimeScaleApi,
  LibrarySymbolInfo,
  OemsActionCallback,
  OemsActionResult,
  OemsPriceActionCallback,
  OrderLineContextMenuItem,
  OrderLineContextMenuItemClickCallback,
  OrderLineLengthUnit,
  OrderLineOptions,
  OrderLineRenderData,
  PositionData,
  PositionLineLengthUnit,
  PositionLineOptions,
  PositionLineRenderData,
  ProfitState,
  ResolutionString,
  StudyInfo,
  SymbolExt,
} from './types';
import { pickReadableTextColor } from './utils/colorAlpha';
import { normalizeResolution } from './utils/normalizeResolution';
import { OwnCursorReporter } from './interaction/ownCursor';
import { updatePeerCursorTracks } from './rendering/peerCursors';
import { createSyncPromise } from './utils/syncPromise';
import { intervalToMs } from './utils/intervalMs';
import { normalizeChartViewTarget } from './viewport/chartView';
import { NO_CHART_VIEW_INSETS, ViewFollower, visiblePartOfView } from './viewport/viewFollower';

const isNonEmptyString = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;

const getCleanSymbol = (symbol: unknown): string | null => {
  if (!isNonEmptyString(symbol)) {
    return null;
  }
  const parts = symbol.split(':');
  return parts.length > 1 ? parts[1] : symbol;
};

const getSymbolInfoValue = (
  symbolInfo: (LibrarySymbolInfo & { symbol?: string }) | null,
  key: 'symbol' | 'name' | 'full_name' | 'ticker',
): string | null => {
  const value = symbolInfo?.[key];
  return isNonEmptyString(value) ? value : null;
};

const getSymbolExtSymbol = (
  symbolInfo: (LibrarySymbolInfo & { symbol?: string }) | null,
  fallbackSymbol: string,
): string => {
  return (
    getSymbolInfoValue(symbolInfo, 'symbol') ??
    getSymbolInfoValue(symbolInfo, 'name') ??
    getCleanSymbol(getSymbolInfoValue(symbolInfo, 'full_name')) ??
    getCleanSymbol(getSymbolInfoValue(symbolInfo, 'ticker')) ??
    getCleanSymbol(fallbackSymbol) ??
    ''
  );
};

/**
 * Internal study state
 */
interface ManagedStudy {
  id: string;
  name: string;
  inputs: Record<string, unknown>;
  overrides: Record<string, unknown>;
  isOverlay: boolean;
  isLocked: boolean;
  isVisible: boolean;
}

/**
 * Callback for study creation (implemented by widget)
 */
interface StudyCreateOptions {
  checkLimit?: boolean;
  priceScale?: string;
  displayName?: string;
  disableSave?: boolean;
  /** The indicator's id in the saved layout. */
  indicatorId?: string;
  /** The pane it opens or joins (`IndicatorInstance.paneId`). */
  paneId?: string;
}

export interface StudyCreateRequest {
  studyId: string;
  name: string;
  displayName: string;
  forceOverlay: boolean;
  lock: boolean;
  inputs: Record<string, unknown>;
  overrides: Record<string, unknown>;
  options?: StudyCreateOptions;
}

export type StudyCreateCallback = (request: StudyCreateRequest) => Promise<boolean>;
export type StudyVisibilityCallback = (studyId: string, isVisible: boolean) => void;
export interface StudyTemplateHandler {
  create(options: CreateStudyTemplateOptions): object;
  apply(template: object): void;
}

export interface TealchartApiLineRenderSnapshot {
  orderLines: OrderLineRenderData[];
  positionLines: PositionLineRenderData[];
  executionLines: ExecutionLineRenderData[];
}

const tealchartApiLineRenderSnapshotReaders = new WeakMap<TealchartApi, () => TealchartApiLineRenderSnapshot>();

type AdapterCallback = OemsActionCallback;

const DEFAULT_TRADE_ORDER_LINE_STYLE = 4;
const DEFAULT_TRADE_POSITION_LINE_STYLE = 0;
const DEFAULT_TRADE_LINE_WIDTH = 1;
const DEFAULT_TRADE_LINE_LENGTH = 50;

interface OrderLineStyleDefaults {
  bodyBackgroundColor: string;
  bodyTextColor: string;
  bodyBorderColor: string;
  bodyFont: string;
  quantityBackgroundColor: string;
  quantityTextColor: string;
  quantityBorderColor: string;
  quantityFont: string;
  cancelButtonBackgroundColor: string;
  cancelButtonIconColor: string;
  cancelButtonBorderColor: string;
}

interface PositionLineStyleDefaults {
  bodyBackgroundColor: string;
  bodyTextColor: string;
  bodyBorderColor: string;
  bodyFont: string;
  quantityBackgroundColor: string;
  quantityTextColor: string;
  quantityBorderColor: string;
  quantityFont: string;
  closeButtonBackgroundColor: string;
  closeButtonIconColor: string;
  closeButtonBorderColor: string;
  reverseButtonBackgroundColor: string;
  reverseButtonIconColor: string;
  reverseButtonBorderColor: string;
}

/**
 * Seams and the label outline carry the side color rather than a hairline: with
 * only the 3px rail and the body text tinted, an order label reads as a grey
 * chip and the side has to be hunted for.
 */
function getOrderLineStyleDefaults(lineColor: string): OrderLineStyleDefaults {
  return {
    bodyBackgroundColor: DEFAULT_TRADE_LINE_LABEL_COLOR,
    bodyTextColor: lineColor,
    bodyBorderColor: lineColor,
    bodyFont: DEFAULT_TRADE_LINE_LABEL_FONT,
    quantityBackgroundColor: DEFAULT_TRADE_LINE_LABEL_COLOR,
    quantityTextColor: lineColor,
    quantityBorderColor: lineColor,
    quantityFont: DEFAULT_TRADE_LINE_LABEL_FONT,
    cancelButtonBackgroundColor: DEFAULT_TRADE_LINE_LABEL_COLOR,
    cancelButtonIconColor: lineColor,
    cancelButtonBorderColor: lineColor,
  };
}

/**
 * A position's size is the one segment that gets a solid fill of the side
 * color, so the label has a single loud element and the rest — PnL, TP/SL —
 * stays tinted underneath it. The ink on that fill is measured against the
 * side color rather than fixed, since consumers theme it freely.
 */
function getPositionLineStyleDefaults(lineColor: string): PositionLineStyleDefaults {
  return {
    bodyBackgroundColor: DEFAULT_TRADE_LINE_LABEL_COLOR,
    bodyTextColor: lineColor,
    bodyBorderColor: lineColor,
    bodyFont: DEFAULT_TRADE_LINE_LABEL_FONT,
    quantityBackgroundColor: lineColor,
    quantityTextColor: pickReadableTextColor(
      lineColor,
      DEFAULT_TRADE_LINE_FILLED_SEGMENT_TEXT_COLOR,
      DEFAULT_TRADE_LINE_FILLED_SEGMENT_LIGHT_TEXT_COLOR,
    ),
    quantityBorderColor: lineColor,
    quantityFont: DEFAULT_TRADE_LINE_LABEL_FONT,
    closeButtonBackgroundColor: DEFAULT_TRADE_LINE_LABEL_COLOR,
    closeButtonIconColor: lineColor,
    closeButtonBorderColor: lineColor,
    reverseButtonBackgroundColor: DEFAULT_TRADE_LINE_LABEL_COLOR,
    reverseButtonIconColor: lineColor,
    reverseButtonBorderColor: lineColor,
  };
}

function retargetDefaultStyle<TData, TKey extends keyof TData>(
  data: TData,
  property: TKey,
  previousValue: TData[TKey],
  nextValue: TData[TKey],
): void {
  if (data[property] === previousValue) {
    data[property] = nextValue;
  }
}

function retargetOrderLineColor(data: OrderLineRenderData, color: string): void {
  const previous = data.lineColor;
  const previousDefaults = getOrderLineStyleDefaults(previous);
  const nextDefaults = getOrderLineStyleDefaults(color);
  data.lineColor = color;

  retargetDefaultStyle(
    data,
    'bodyBackgroundColor',
    previousDefaults.bodyBackgroundColor,
    nextDefaults.bodyBackgroundColor,
  );
  retargetDefaultStyle(data, 'bodyTextColor', previousDefaults.bodyTextColor, nextDefaults.bodyTextColor);
  retargetDefaultStyle(data, 'bodyBorderColor', previousDefaults.bodyBorderColor, nextDefaults.bodyBorderColor);
  retargetDefaultStyle(
    data,
    'quantityBackgroundColor',
    previousDefaults.quantityBackgroundColor,
    nextDefaults.quantityBackgroundColor,
  );
  retargetDefaultStyle(data, 'quantityTextColor', previousDefaults.quantityTextColor, nextDefaults.quantityTextColor);
  retargetDefaultStyle(
    data,
    'quantityBorderColor',
    previousDefaults.quantityBorderColor,
    nextDefaults.quantityBorderColor,
  );
  retargetDefaultStyle(
    data,
    'cancelButtonBackgroundColor',
    previousDefaults.cancelButtonBackgroundColor,
    nextDefaults.cancelButtonBackgroundColor,
  );
  retargetDefaultStyle(
    data,
    'cancelButtonIconColor',
    previousDefaults.cancelButtonIconColor,
    nextDefaults.cancelButtonIconColor,
  );
  retargetDefaultStyle(
    data,
    'cancelButtonBorderColor',
    previousDefaults.cancelButtonBorderColor,
    nextDefaults.cancelButtonBorderColor,
  );
}

function retargetPositionLineColor(data: PositionLineRenderData, color: string): void {
  const previous = data.lineColor;
  const previousDefaults = getPositionLineStyleDefaults(previous);
  const nextDefaults = getPositionLineStyleDefaults(color);
  data.lineColor = color;

  retargetDefaultStyle(
    data,
    'bodyBackgroundColor',
    previousDefaults.bodyBackgroundColor,
    nextDefaults.bodyBackgroundColor,
  );
  retargetDefaultStyle(data, 'bodyTextColor', previousDefaults.bodyTextColor, nextDefaults.bodyTextColor);
  retargetDefaultStyle(data, 'bodyBorderColor', previousDefaults.bodyBorderColor, nextDefaults.bodyBorderColor);
  retargetDefaultStyle(
    data,
    'quantityBackgroundColor',
    previousDefaults.quantityBackgroundColor,
    nextDefaults.quantityBackgroundColor,
  );
  retargetDefaultStyle(data, 'quantityTextColor', previousDefaults.quantityTextColor, nextDefaults.quantityTextColor);
  retargetDefaultStyle(
    data,
    'quantityBorderColor',
    previousDefaults.quantityBorderColor,
    nextDefaults.quantityBorderColor,
  );
  retargetDefaultStyle(
    data,
    'closeButtonBackgroundColor',
    previousDefaults.closeButtonBackgroundColor,
    nextDefaults.closeButtonBackgroundColor,
  );
  retargetDefaultStyle(
    data,
    'closeButtonIconColor',
    previousDefaults.closeButtonIconColor,
    nextDefaults.closeButtonIconColor,
  );
  retargetDefaultStyle(
    data,
    'closeButtonBorderColor',
    previousDefaults.closeButtonBorderColor,
    nextDefaults.closeButtonBorderColor,
  );
  retargetDefaultStyle(
    data,
    'reverseButtonBackgroundColor',
    previousDefaults.reverseButtonBackgroundColor,
    nextDefaults.reverseButtonBackgroundColor,
  );
  retargetDefaultStyle(
    data,
    'reverseButtonIconColor',
    previousDefaults.reverseButtonIconColor,
    nextDefaults.reverseButtonIconColor,
  );
  retargetDefaultStyle(
    data,
    'reverseButtonBorderColor',
    previousDefaults.reverseButtonBorderColor,
    nextDefaults.reverseButtonBorderColor,
  );
}

function createAdapterCallback<TAdapter>(
  adapter: TAdapter,
  callbackOrData: unknown,
  callback?: unknown,
): AdapterCallback {
  if (typeof callbackOrData === 'function') {
    const handler = callbackOrData as (this: TAdapter) => ReturnType<AdapterCallback>;
    return () => handler.call(adapter);
  }

  if (typeof callback === 'function') {
    const handler = callback as (this: TAdapter, data: unknown) => ReturnType<AdapterCallback>;
    const data = callbackOrData;
    return () => handler.call(adapter, data);
  }

  throw new TypeError('Expected a callback');
}

function createAdapterPriceCallback<TAdapter>(
  adapter: TAdapter,
  callbackOrData: unknown,
  callback?: unknown,
): OemsPriceActionCallback {
  if (typeof callbackOrData === 'function') {
    const handler = callbackOrData as (
      this: TAdapter,
      price: number,
      partialPercent?: number,
    ) => Awaitable<OemsActionResult>;
    return (price, partialPercent) => handler.call(adapter, price, partialPercent);
  }

  if (typeof callback === 'function') {
    const handler = callback as (this: TAdapter, data: unknown) => Awaitable<OemsActionResult>;
    const data = callbackOrData;
    return () => handler.call(adapter, data);
  }

  throw new TypeError('Expected a callback');
}

/**
 * @internal Friend API for renderers. Consumers should use TradingView-style line adapters instead.
 */
export function getTealchartApiLineRenderSnapshot(api: TealchartApi): TealchartApiLineRenderSnapshot {
  const readSnapshot = tealchartApiLineRenderSnapshotReaders.get(api);
  if (!readSnapshot) {
    throw new TypeError('Unknown TealchartApi instance');
  }
  return readSnapshot();
}

/**
 * Per-chart API (equivalent to TradingView's IChartWidgetApi)
 */
/**
 * Long enough to cover a host's async reconcile - it removes the stale line and
 * creates the replacement either side of an await - and short enough that a
 * genuine cancel still feels immediate.
 */
const LINE_REMOVAL_COALESCE_MS = 250;

/** FontAwesome caret-down / caret-up, as TradingView addresses its icons. */
const CARET_DOWN_CODE_POINT = 0xf0d7;

const isDownwardIcon = (icon: number | string | undefined): boolean => Number(icon) === CARET_DOWN_CODE_POINT;

/** The `createMultipointShape` argument shapes we accept, mirroring TradingView. */
export interface ShapePoint {
  time: number;
  price: number;
}

export interface CreateMultipointShapeOptions<TOverrides extends object> {
  shape?: string;
  text?: string;
  lock?: boolean;
  disableSelection?: boolean;
  disableSave?: boolean;
  disableUndo?: boolean;
  showInObjectsTree?: boolean;
  zOrder?: string;
  icon?: number;
  overrides?: TOverrides;
  /** Tealchart only: the orders behind a fill arrow, for its count badge, tooltip and crowding. */
  fill?: FillMarkerData;
}

export type EntityId = string & { __entityId?: never };

export class TealchartApi {
  private _analysisContextReader?: AnalysisContextReader;
  private _analysisContextRevision = 0;
  private _analysisOwnerRevision?: number;
  private _analysisDisposed = false;
  private _symbol: string;
  private _interval: ResolutionString;
  private _account?: string;
  private _symbolInfo: LibrarySymbolInfo | null = null;

  // Subscriptions
  private _crossHairMovedSubscription: Subscription<(params: CrossHairMovedEventParams) => void>;
  private _symbolChangedSubscription: Subscription<() => void>;
  private _intervalChangedSubscription: Subscription<(interval: ResolutionString) => void>;
  private _dataLoadedSubscription: Subscription<() => void>;
  private readonly _viewChangedSubscription = new Subscription<(change: ChartViewChange) => void>(() =>
    this._updateViewListening(),
  );
  private _onOwnCursorWanted?: (wanted: boolean) => void;
  private readonly _ownCursorSubscription = new Subscription<(cursor: ChartCursor) => void>(() => {
    if (!this.isOwnCursorWanted()) this._ownCursorReporter.reset();
    this._onOwnCursorWanted?.(this.isOwnCursorWanted());
  });
  private readonly _ownCursorReporter = new OwnCursorReporter((cursor) => this._ownCursorSubscription.emit(cursor));
  private _onSavedIndicatorsAdd?: (indicators: readonly IndicatorInstance[]) => void;
  private readonly _indicatorsChangedSubscription = new Subscription<(changes: readonly IndicatorChange[]) => void>();
  private readonly _indicatorReporter = new IndicatorChangeReporter((changes) =>
    this._indicatorsChangedSubscription.emit(changes),
  );
  private _peerCursorTracks: readonly PeerCursorTrack[] = [];
  private readonly _peerCursorListeners = new Set<() => void>();
  private readonly _viewFollowEndedSubscription = new Subscription<(reason: ChartViewFollowEnd) => void>();
  private readonly _viewFollower = new ViewFollower({
    getInsets: () => this._viewController?.getInsets() ?? NO_CHART_VIEW_INSETS,
    getView: () => this._viewController?.getView() ?? null,
    placeView: (view, settled) => this._viewController?.placeView(view, settled) ?? false,
    releasePrice: () => this._viewController?.releasePrice(),
    onEnd: (reason) => {
      this._updateViewListening();
      this._viewFollowEndedSubscription.emit(reason);
    },
  });
  private _viewController?: ChartViewController;
  private _barSpacingChangedSubscription: Subscription<(value: number) => void>;
  private _rightOffsetChangedSubscription: Subscription<(value: number) => void>;
  private _defaultRightOffsetSubscribers = new Set<(value: number) => void>();
  private _defaultRightOffset = 10;
  private _barSpacing = 6;
  private _rightOffset = 10;

  // Trading lines
  private _orderLines: Map<string, InternalOrderLineAdapter> = new Map();
  private _positionLines: Map<string, InternalPositionLineAdapter> = new Map();
  private _executionLines: Map<string, InternalExecutionLineAdapter> = new Map();
  private _lineIdCounter = 0;
  // Called with true when a line was added or dropped, which no label-only update can carry.
  private _onLinesChanged?: (membershipChanged?: boolean) => void;
  private _lineChangeFrame: ReturnType<typeof requestAnimationFrame> | null = null;
  private _lineRemovalTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly _pendingLineRemovals = new Map<string, () => void>();
  private _lineCreateSeq = 0;

  /**
   * Coalesce line changes to a frame, the way TradingView repaints.
   *
   * A host reconciling its feed removes stale lines and creates replacements in
   * one pass, and that pass is async - it awaits between the two. Notifying on a
   * microtask let a render land in that gap and paint a frame with the line
   * missing, which is the flap you see when dragging an order: the line is
   * deleted and recreated by the host, and only this chart was fast enough to
   * draw the hole. TradingView repaints on its own frame and never sees it.
   *
   * Costs at most one frame of latency on a line update, which is what the
   * renderer would have waited for anyway.
   */
  private _notifyLinesChanged(): void {
    if (this._lineChangeFrame !== null) return;
    this._lineChangeFrame = requestAnimationFrame(() => {
      this._lineChangeFrame = null;
      this._onLinesChanged?.();
    });
  }

  /**
   * Defers a line's DELETION, not its notification.
   *
   * A host reconciling its feed removes a stale line and creates its
   * replacement in two different passes - the optimistic row expires in one
   * store update, the replacement arrives in the next - so they are real time
   * apart. Painting between them draws a frame with no line, which is the flap
   * when dragging an order. Web never shows it because the browser's animation
   * frame collapses the paint; Skia commits per notification and draws it.
   *
   * Deferring the NOTIFICATION does not work: any unrelated line ticking
   * triggers one, and with live orders that happens constantly - the removal
   * gets painted by the next price update long before the replacement lands.
   * So the line stays in the snapshot instead, and creating any line flushes
   * the pending removals first, collapsing remove-then-create into a single
   * paint of the replacement alone. No hole, and no duplicate either.
   *
   * A removal with nothing behind it simply lands a beat later.
   */
  private _flushPendingLineRemovals(): void {
    if (this._pendingLineRemovals.size === 0) return;
    for (const drop of this._pendingLineRemovals.values()) drop();
    this._pendingLineRemovals.clear();
    if (this._lineRemovalTimer !== null) {
      clearTimeout(this._lineRemovalTimer);
      this._lineRemovalTimer = null;
    }
  }

  /**
   * `replacementArrived` covers the other ordering. A create flushes pending
   * removals because a replacement landing is what they were waiting for - but
   * an amend is a cancel and a place, and the place can reach us first. Then the
   * create flushes an empty map and the line it replaced sits here for the whole
   * coalesce window, drawn on top of its own replacement: one line to look at,
   * two sets of axis tags and two hit zones.
   */
  private _deferLineRemoval(key: string, drop: () => void, replacementArrived?: () => boolean): void {
    if (replacementArrived?.()) {
      drop();
      return;
    }
    this._pendingLineRemovals.set(key, drop);
    if (this._lineRemovalTimer !== null) return;
    this._lineRemovalTimer = setTimeout(() => {
      this._lineRemovalTimer = null;
      this._flushPendingLineRemovals();
      this._notifyLinesChanged();
    }, LINE_REMOVAL_COALESCE_MS);
  }
  private _onOrderPriceChanged?: (orderId: string, newPrice: number) => void;

  // Studies
  private _studies: Map<string, ManagedStudy> = new Map();
  private _studyIdCounter = 0;
  private _onBuiltinIndicatorAdd?: (indicatorId: string) => Promise<IStudyApi | null>;
  private _onStudyCreate?: StudyCreateCallback;
  private _onStudyAdded?: (studyId: string) => void;
  private _onStudyRemove?: (studyId: string) => void;
  private _onStudyVisibilityChange?: StudyVisibilityCallback;
  private _onStudyInputsChange?: (studyId: string, inputs: Record<string, unknown>) => void;
  private _studyTemplateHandler?: StudyTemplateHandler;

  // Callback for when symbol/interval changes need to propagate to widget
  private _onSymbolChange?: (symbol: string) => void;
  private _onIntervalChange?: (interval: ResolutionString) => void;
  private _onResetData?: () => void;

  constructor(symbol: string, interval: ResolutionInput, account?: string) {
    this._symbol = symbol;
    this._interval = normalizeResolution(interval);
    this._account = account;

    this._crossHairMovedSubscription = new Subscription();
    this._symbolChangedSubscription = new Subscription();
    this._intervalChangedSubscription = new Subscription();
    this._dataLoadedSubscription = new Subscription();
    this._barSpacingChangedSubscription = new Subscription();
    this._rightOffsetChangedSubscription = new Subscription();
    tealchartApiLineRenderSnapshotReaders.set(this, () => ({
      orderLines: this._getOrderLinesRenderData(),
      positionLines: this._getPositionLinesRenderData(),
      executionLines: this._getExecutionLinesRenderData(),
    }));
  }

  // ============================================================================
  // Symbol/Resolution
  // ============================================================================

  /**
   * Get current symbol
   */
  symbol(): string {
    return this._symbol;
  }

  /**
   * Get extended symbol info (TradingView compatibility).
   */
  symbolExt(): SymbolExt {
    const symbolInfo = this._symbolInfo as (LibrarySymbolInfo & { symbol?: string }) | null;
    const symbol = getSymbolExtSymbol(symbolInfo, this._symbol);
    const name = getSymbolInfoValue(symbolInfo, 'name') ?? symbol;

    return {
      ...symbolInfo,
      name,
      symbol,
    };
  }

  /**
   * Update resolved symbol metadata.
   */
  setSymbolInfo(symbolInfo: LibrarySymbolInfo | null): void {
    this._symbolInfo = symbolInfo;
  }

  /**
   * Set symbol (triggers onSymbolChanged subscription)
   */
  setSymbol(symbol: string): void {
    if (this._symbol !== symbol) {
      this._analysisContextRevision++;
      this._symbol = symbol;
      this._symbolInfo = null;
      this.handleMarketChange();
      this._symbolChangedSubscription.emit();
    }
    // The widget decides whether an identical request retries a failed load.
    this._onSymbolChange?.(symbol);
  }

  /**
   * Get current interval/resolution
   */
  resolution(): ResolutionString {
    return this._interval;
  }

  /**
   * Set interval (triggers onIntervalChanged subscription)
   */
  setResolution(interval: ResolutionInput): void {
    const normalizedInterval = normalizeResolution(interval, this._interval);
    if (this._interval !== normalizedInterval) {
      this._analysisContextRevision++;
      this._interval = normalizedInterval;
      this.handleMarketChange();
      this._intervalChangedSubscription.emit(normalizedInterval);
      this._onIntervalChange?.(normalizedInterval);
    }
  }

  // ============================================================================
  // Subscriptions (TradingView-style)
  // ============================================================================

  /**
   * Subscribe to crosshair movement events
   */
  crossHairMoved(): ISubscription<(params: CrossHairMovedEventParams) => void> {
    return this._crossHairMovedSubscription;
  }

  /**
   * Subscribe to symbol change events
   */
  onSymbolChanged(): ISubscription<() => void> {
    return this._symbolChangedSubscription;
  }

  /**
   * Subscribe to interval change events
   */
  onIntervalChanged(): ISubscription<(interval: ResolutionString) => void> {
    return this._intervalChangedSubscription;
  }

  /**
   * Subscribe to data load events.
   */
  onDataLoaded(): ISubscription<() => void> {
    return this._dataLoadedSubscription;
  }

  // ============================================================================
  // View (Tealchart extension; TradingView has no getter or setter for both axes)
  // ============================================================================

  /** The time and price range on screen, or null before the chart has one. */
  getView(): ChartView | null {
    const view = this._viewController?.getView();
    return view ? { ...view } : null;
  }

  /**
   * Shows a time range and, when given, a price range, which is then held. Never marks the layout
   * edited. False for an invalid range, or while the user moves the chart or holds a trading line.
   */
  setView(target: ChartViewTarget): boolean {
    const wasFollowing = this._viewFollower.isFollowing;
    this._viewFollower.stop('program', { keepsPrice: true });
    const placed = this._viewController?.setView(target) ?? false;
    if (wasFollowing && !placed) this._viewController?.releasePrice();
    return placed;
  }

  /** Every change of the view, during a drag too, with who made it. */
  viewChanged(): ISubscription<(change: ChartViewChange) => void> {
    return this._viewChangedSubscription;
  }

  /** The part of the view that the price axis and top bar leave uncovered. */
  getVisibleView(): ChartView | null {
    const view = this.getView();
    return view && visiblePartOfView(view, this._viewController?.getInsets() ?? NO_CHART_VIEW_INSETS);
  }

  /**
   * Follow mode: moves smoothly to `view`, all of it uncovered whatever this chart's shape. Call it for
   * each view of a stream, `visible` of the followed chart's `viewChanged`. The user's own pan, zoom or
   * scale ends it, as does another market. False for an invalid range, a view of any `market` but this
   * chart's, or when it would start under the user's hand.
   */
  followView(view: ChartViewTarget, market: ChartViewMarket): boolean {
    if (!this._isShowingMarket(market)) return false;
    const controller = this._viewController;
    const target = controller && normalizeChartViewTarget(view, intervalToMs(this._interval));
    if (!controller || !target) return false;
    if (!this._viewFollower.isFollowing && controller.isUserMoving()) return false;
    if (!this._viewFollower.follow(target)) return false;
    this._updateViewListening();
    return true;
  }

  stopFollowingView(): void {
    this._viewFollower.stop();
  }

  isFollowingView(): boolean {
    return this._viewFollower.isFollowing;
  }

  /** Following ended: `user` moved or scaled the chart, the `program` stopped it, or the `market` changed. */
  viewFollowEnded(): ISubscription<(reason: ChartViewFollowEnd) => void> {
    return this._viewFollowEndedSubscription;
  }

  /**
   * This chart's own cursor, for others to see: where it is over the price pane, at most 20 times a
   * second and always where it stops, and `left` once when it goes. On touch it is the crosshair.
   */
  ownCursorChanged(): ISubscription<(cursor: ChartCursor) => void> {
    return this._ownCursorSubscription;
  }

  /** The indicators the chart's layout saves, in the order they were added. */
  getIndicators(): readonly Readonly<IndicatorInstance>[] {
    return this._indicatorReporter.indicators;
  }

  /**
   * Indicators were added, removed, hidden, shown, moved to another pane or given other settings, by the user or
   * a layout. What one action did comes as one list, just after it.
   */
  indicatorsChanged(): ISubscription<(changes: readonly IndicatorChange[]) => void> {
    return this._indicatorsChangedSubscription;
  }

  /** @internal The owner of the indicators sets where they are read, and calls `handleChange` after each edit. */
  get indicatorReporter(): IndicatorChangeReporter {
    return this._indicatorReporter;
  }

  /** @internal */
  isOwnCursorWanted(): boolean {
    return this._ownCursorSubscription.hasListeners();
  }

  /** @internal Told now, and again whenever it changes. */
  onOwnCursorWanted(listener: (wanted: boolean) => void): () => void {
    this._onOwnCursorWanted = listener;
    listener(this.isOwnCursorWanted());
    return () => {
      if (this._onOwnCursorWanted === listener) this._onOwnCursorWanted = undefined;
    };
  }

  /** @internal Null when the cursor is not over the price pane. */
  reportOwnCursor(place: { time: number; price: number } | null): void {
    if (this.isOwnCursorWanted()) this._ownCursorReporter.report(place);
  }

  /**
   * Everyone else's cursors on this chart, the whole list each time; one left out is gone. They glide
   * between updates, fade when they rest, and point from the edge when they are outside the view.
   */
  setPeerCursors(cursors: readonly PeerCursor[]): void {
    this._peerCursorTracks = updatePeerCursorTracks(this._peerCursorTracks, cursors, Date.now());
    for (const listener of [...this._peerCursorListeners]) listener();
  }

  /** @internal */
  getPeerCursorTracks(): readonly PeerCursorTrack[] {
    return this._peerCursorTracks;
  }

  /** @internal */
  onPeerCursorsChange(listener: () => void): () => void {
    this._peerCursorListeners.add(listener);
    return () => this._peerCursorListeners.delete(listener);
  }

  private _isShowingMarket(market: ChartViewMarket): boolean {
    // Not `normalizeResolution`, which takes an interval it cannot read for this chart's own.
    if (typeof market?.interval !== 'string') return false;
    return market.symbol === this._symbol && market.interval.trim() === this._interval;
  }

  /** @internal The user turned auto scale on or off, a move of the scale that may leave the view as it is. */
  handleUserScaleChange(): void {
    this._viewFollower.stop('user');
  }

  /** @internal Another symbol, venue or timeframe: a view of the old one means nothing here. */
  handleMarketChange(): void {
    this._viewFollower.stop('market');
  }

  private _updateViewListening(): void {
    this._viewController?.onListenersChange?.(
      this._viewChangedSubscription.hasListeners() || this._viewFollower.isFollowing,
    );
  }

  /** @internal The uncovered part of the plot changed size. */
  handleViewInsetsChange(): void {
    this._viewFollower.handleInsetsChange();
  }

  /** @internal The owner that reads and moves the view. */
  setViewController(controller: ChartViewController | undefined): void {
    this._viewController = controller;
    // A native chart that unmounts takes only its controller away: nothing is left to place a frame.
    if (!controller) this._viewFollower.stop();
    this._updateViewListening();
  }

  /** @internal */
  emitViewChanged({ origin, view }: ChartViewMove): void {
    if (this._viewChangedSubscription.hasListeners()) {
      const insets = this._viewController?.getInsets() ?? NO_CHART_VIEW_INSETS;
      const market = { interval: this._interval, symbol: this._symbol };
      this._viewChangedSubscription.emit({ market, origin, view, visible: visiblePartOfView(view, insets) });
    }
    this._viewFollower.handleViewChange(origin);
  }

  // ============================================================================
  // Internal methods for emitting events (called by widget/renderer)
  // ============================================================================

  /**
   * @internal Emit crosshair moved event
   */
  emitCrossHairMoved(params: CrossHairMovedEventParams): void {
    this._crossHairMovedSubscription.emit(params);
  }

  /**
   * @internal Emit data loaded event.
   */
  emitDataLoaded(): void {
    this._dataLoadedSubscription.emit();
  }

  /**
   * @internal Emit enhanced crosshair state (Tealstreet extension)
   */
  getEnhancedCrossHairState(params: CrossHairMovedEventParams): EnhancedCrossHairState {
    return {
      ...params,
      symbol: this._symbol,
      account: this._account,
    };
  }

  /**
   * @internal Emit current interval to subscribers (used for initialization)
   * This allows the parent to sync its state without triggering a data reload
   */
  emitCurrentInterval(): void {
    this._intervalChangedSubscription.emit(this._interval);
  }

  // ============================================================================
  // Data Management
  // ============================================================================

  /**
   * Check if chart data is ready.
   * Returns a boolean directly (TradingView direct mode compatible).
   * Note: In our implementation, we always return true since we don't load data
   * until onChartReady fires, by which point bars are already loaded.
   */
  dataReady(): boolean {
    // For custom chart, data is ready as soon as onChartReady fires
    // The ChartLineCoordinator can safely proceed with creating lines
    return true;
  }

  /**
   * Reset chart data and request fresh data from datafeed.
   * Mirrors TradingView's resetData() — clears cached bars, unsubscribes
   * from real-time feed, and triggers a full reload cycle.
   */
  resetData(): void {
    this._analysisContextRevision++;
    this._onResetData?.();
  }

  getAnalysisSnapshot(request: AnalysisSnapshotRequest = {}): AnalysisSnapshotResult {
    const result = this._readAnalysisContext({ includeVisibleRange: request.range === undefined });
    return result.status === 'unavailable' ? result : getLoadedAnalysisSnapshot(result.context, request);
  }

  /** @internal Reads owner readiness and identity without traversing loaded bars. */
  getAnalysisContextIdentity(): string | null {
    const result = this._readAnalysisContext({ includeVisibleRange: false });
    return result.status === 'ready'
      ? `${result.context.symbol}\n${result.context.interval}\n${result.context.contextRevision}`
      : null;
  }

  findSimilarPatterns(request: SimilarPatternsRequest): SimilarPatternsResult {
    const result = this._readAnalysisContext({ includeVisibleRange: false });
    return result.status === 'unavailable' ? result : findLoadedSimilarPatterns(result.context, request);
  }

  /** @internal Owners supply loaded data; this reader must never request history. */
  setAnalysisContextReader(reader: AnalysisContextReader | undefined): void {
    if (this._analysisContextReader !== reader) this._analysisContextRevision++;
    this._analysisContextReader = reader;
    this._analysisOwnerRevision = undefined;
  }

  private _readAnalysisContext(options: AnalysisContextReadOptions): AnalysisContextReadResult {
    if (this._analysisDisposed) return { status: 'unavailable', reason: 'disposed' };
    const result = this._analysisContextReader?.(options) ?? { status: 'unavailable', reason: 'unsupported' };
    if (result.status === 'unavailable') return result;
    if (result.context.contextRevision !== this._analysisOwnerRevision) {
      this._analysisOwnerRevision = result.context.contextRevision;
      this._analysisContextRevision++;
    }
    const context: LoadedAnalysisContext = { ...result.context, contextRevision: this._analysisContextRevision };
    return { status: 'ready', context };
  }

  // ============================================================================
  // Time Scale
  // ============================================================================

  /**
   * Get time scale API
   */
  getTimeScale(): ITimeScaleApi {
    return {
      defaultRightOffset: () => ({
        value: () => this._defaultRightOffset,
        setValue: (value: number) => {
          if (!Number.isFinite(value)) return;
          if (this._defaultRightOffset === value) return;
          this._defaultRightOffset = value;
          for (const callback of this._defaultRightOffsetSubscribers) {
            try {
              callback(value);
            } catch (e) {
              console.error('[Tealchart] Error in defaultRightOffset subscription handler:', e);
            }
          }
        },
        subscribe: (callback: (value: number) => void) => {
          this._defaultRightOffsetSubscribers.add(callback);
        },
      }),
      setBarSpacing: (value: number) => {
        if (!Number.isFinite(value) || value <= 0) return;
        if (this._barSpacing === value) return;
        this._barSpacing = value;
        this._barSpacingChangedSubscription.emit(value);
      },
      setRightOffset: (value: number) => {
        if (!Number.isFinite(value)) return;
        if (this._rightOffset === value) return;
        this._rightOffset = value;
        this._rightOffsetChangedSubscription.emit(value);
      },
      barSpacingChanged: () => this._barSpacingChangedSubscription,
      rightOffsetChanged: () => this._rightOffsetChangedSubscription,
    };
  }

  // ============================================================================
  // Trading Lines
  // ============================================================================

  /**
   * Create an order line on the chart
   * Returns a Promise for TradingView API compatibility
   *
   * Each call creates a new stateful adapter (like TradingView).
   * The caller is responsible for storing the adapter reference
   * and calling remove() when done.
   */
  createOrderLine(options?: OrderLineOptions): Promise<FullOrderLineAdapter> {
    const id = `order_${++this._lineIdCounter}`;
    // A replacement arriving is what the deferred removals were waiting for.
    this._flushPendingLineRemovals();
    const adapter = this._createOrderLineAdapter(id, options);
    this._orderLines.set(id, adapter);
    this._onLinesChanged?.(true);
    // Return a sync promise - .then() executes immediately to match TradingView behavior
    return createSyncPromise(adapter);
  }

  /**
   * Create a position line on the chart
   * Returns a Promise for TradingView API compatibility
   *
   * Each call creates a new stateful adapter (like TradingView).
   * The caller is responsible for storing the adapter reference
   * and calling remove() when done.
   */
  createPositionLine(options?: PositionLineOptions): Promise<FullPositionLineAdapter> {
    const id = `position_${++this._lineIdCounter}`;
    const adapter = this._createPositionLineAdapter(id, options);
    this._positionLines.set(id, adapter);
    this._onLinesChanged?.(true);
    // Return a sync promise - .then() executes immediately to match TradingView behavior
    return createSyncPromise(adapter);
  }

  /**
   * Create an execution marker on the chart.
   * Returns a Promise for TradingView API compatibility.
   */
  createExecutionShape(): Promise<IExecutionLineAdapter> {
    const id = `execution_${++this._lineIdCounter}`;
    const adapter = this._createExecutionLineAdapter(id);
    this._executionLines.set(id, adapter);
    this._onLinesChanged?.(true);
    return createSyncPromise(adapter);
  }

  /**
   * TradingView-compatible drawing creation, for the `shape: 'icon'` subset.
   *
   * Exists because the web app draws its fill markers with this call and not
   * `createExecutionShape`, and a chart that silently lacks a method the caller
   * assumes fails as an unhandled rejection with nothing on screen. Anything
   * that runs against both chart engines has to find the same method here.
   *
   * Only `icon` is implemented. Anything else rejects by NAME rather than
   * returning a handle to a drawing that was never made — a caller checking for
   * a shape we do not draw should find out immediately.
   */
  createMultipointShape<TOverrides extends object>(
    points: ShapePoint[],
    options: CreateMultipointShapeOptions<TOverrides>,
  ): Promise<EntityId> {
    if (options?.shape !== 'icon') {
      return Promise.reject(
        new Error(`[tealchart] createMultipointShape supports shape 'icon', received '${String(options?.shape)}'`),
      );
    }

    const point = points?.[0];
    if (!point || typeof point.price !== 'number' || typeof point.time !== 'number') {
      return Promise.reject(new Error('[tealchart] createMultipointShape requires one point with a time and a price'));
    }

    const overrides = (options.overrides ?? {}) as { size?: number; color?: string; icon?: number | string };
    const icon = typeof overrides.icon === 'string' ? Number(overrides.icon) : (overrides.icon ?? options.icon);
    const id = `shape_${++this._lineIdCounter}`;
    // Passed at construction, not assigned afterwards: `_getRenderData()`
    // returns a COPY, so mutating its result is silently discarded and the
    // caret never reaches the renderer.
    const adapter = this._createExecutionLineAdapter(id, 'caret', options.fill);

    adapter
      .setPrice(point.price)
      .setTime(point.time)
      .setDirection(isDownwardIcon(icon) ? 'sell' : 'buy')
      .setText('')
      .setArrowColor(overrides.color ?? DEFAULT_BUY_CANDLE_COLOR)
      .setArrowHeight(overrides.size ?? 22)
      // Planted ON the price. The stem-and-head arrow is offset beside the bar;
      // an icon is not.
      .setArrowSpacing(0);

    this._executionLines.set(id, adapter);
    this._onLinesChanged?.(true);
    return createSyncPromise(id as EntityId);
  }

  /**
   * TradingView-compatible removal. `createMultipointShape` hands back an id
   * rather than an adapter, so its caller needs this to clean up.
   */
  removeEntity(entityId: EntityId): void {
    const id = String(entityId);
    if (this._executionLines.delete(id)) {
      this._onLinesChanged?.(true);
    }
  }

  /**
   * @internal Create order line adapter with full TradingView + TEALSTREET compatibility
   */
  private _createOrderLineAdapter(id: string, options?: OrderLineOptions): InternalOrderLineAdapter {
    const createdSeq = ++this._lineCreateSeq;
    const lineColor = options?.lineColor ?? DEFAULT_TRADE_LINE_COLOR;
    const styleDefaults = getOrderLineStyleDefaults(lineColor);
    // Store all render data in a structured object
    const data: OrderLineRenderData = {
      id,
      orderId: options?.orderId, // External order ID for deduplication
      price: options?.price ?? 0,
      quantity: String(options?.quantity ?? ''),
      quantityShort: '',
      text: options?.text ?? '',
      textShort: '',
      lineColor,
      lineStyle: DEFAULT_TRADE_ORDER_LINE_STYLE,
      lineWidth: DEFAULT_TRADE_LINE_WIDTH,
      lineLength: DEFAULT_TRADE_LINE_LENGTH,
      lineLengthUnit: 'percentage',
      extendLeft: false,
      editable: options?.editable ?? true,
      cancellable: options?.cancellable ?? false, // Set to true when onCancel callback is provided
      cancelAsSubmit: false,
      bodyBackgroundColor: options?.bodyBackgroundColor ?? styleDefaults.bodyBackgroundColor,
      bodyTextColor: options?.bodyTextColor ?? styleDefaults.bodyTextColor,
      bodyBorderColor: options?.bodyBorderColor ?? styleDefaults.bodyBorderColor,
      bodyFont: styleDefaults.bodyFont,
      quantityBackgroundColor: options?.quantityBackgroundColor ?? styleDefaults.quantityBackgroundColor,
      quantityTextColor: options?.quantityTextColor ?? styleDefaults.quantityTextColor,
      quantityBorderColor: options?.quantityBorderColor ?? styleDefaults.quantityBorderColor,
      quantityFont: styleDefaults.quantityFont,
      cancelButtonBackgroundColor: options?.cancelButtonBackgroundColor ?? styleDefaults.cancelButtonBackgroundColor,
      cancelButtonIconColor: options?.cancelButtonIconColor ?? styleDefaults.cancelButtonIconColor,
      cancelButtonBorderColor: options?.cancelButtonBorderColor ?? styleDefaults.cancelButtonBorderColor,
      tooltip: '',
      cancelTooltip: 'Cancel',
      modifyTooltip: 'Modify',
      brackets: null,
      partialEnabled: false,
      contextMenuItems: [],
    };

    // Callbacks (not part of render data)
    let _onMoveCallback: OemsPriceActionCallback | null = null;
    let _onMovingCallback: OemsPriceActionCallback | null = null;
    let _onMoveEndCallback: ((committed: boolean) => void) | null = null;
    let _onCancelCallback: OemsActionCallback | null = null;
    let _onModifyCallback: OemsActionCallback | null = null;
    let _pnlCalculator: BracketPnlCalculator | null = null;
    // TEALSTREET bracket callbacks
    let _onTPClick: OemsActionCallback | null = null;
    let _onSLClick: OemsActionCallback | null = null;
    let _onTPMove: OemsPriceActionCallback | null = null;
    let _onSLMove: OemsPriceActionCallback | null = null;
    let _onTPMoveEnd: OemsPriceActionCallback | null = null;
    let _onSLMoveEnd: OemsPriceActionCallback | null = null;
    let _onContextMenuItemClick: OrderLineContextMenuItemClickCallback | null = null;

    // Minted once, not per render-data read: they delegate through the mutable
    // `let` above, so a stable wrapper still calls whatever is assigned now, and
    // a fresh one per read made every snapshot look changed to its consumers.
    const moveWrapper: OemsPriceActionCallback = (price: number) => _onMoveCallback?.(price);
    const movingWrapper: OemsPriceActionCallback = (price: number) => _onMovingCallback?.(price);
    const moveEndWrapper = (committed: boolean) => _onMoveEndCallback?.call(adapter, committed);

    // Stable references for snapshot callbacks.
    const orderLines = this._orderLines;
    const onOrderPriceChanged = () => this._onOrderPriceChanged;
    // Account risk refreshes reapply all setters; unchanged visuals need no frame.
    // Same-price callbacks still acknowledge external snapshots below.
    // Every render-data write goes through here, so it also retires the cached snapshot.
    let renderData: OrderLineRenderData | null = null;
    const notifyChange = () => {
      renderData = null;
      this._notifyLinesChanged();
    };
    const deferRemoval = (key: string, drop: () => void, replacementArrived?: () => boolean) => {
      this._deferLineRemoval(key, drop, replacementArrived);
      this._notifyLinesChanged();
    };

    const adapter: InternalOrderLineAdapter = {
      // Lifecycle
      remove() {
        deferRemoval(
          `order:${id}`,
          () => orderLines.delete(id),
          // An amend is a cancel and a place, and the place can reach us first;
          // then the create flushes an empty map and this line sits out the
          // whole coalesce window drawn over its own replacement. Matching on
          // price only caught a replacement that landed at the SAME price,
          // which an amend never is - the whole point of an amend is the new
          // price. A line created after this one is the replacement whatever
          // price it took. Older lines still defer, or every cancel flashes.
          () => {
            for (const [otherId, other] of orderLines) {
              if (otherId === id) continue;
              if (other._getCreatedSeq() > createdSeq) return true;
            }
            return false;
          },
        );
      },

      // Price
      setPrice(p: number) {
        if (!Object.is(data.price, p)) {
          data.price = p;
          notifyChange();
        }
        // Notify when price is set externally (for clearing pending drag state)
        onOrderPriceChanged()?.(data.orderId ?? id, p);
        return this;
      },
      getPrice() {
        return data.price;
      },

      setOrderId(orderId: string) {
        if (Object.is(data.orderId, orderId)) return this;
        data.orderId = orderId;
        notifyChange();
        return this;
      },

      setCancelAsSubmit(enabled: boolean) {
        if (Object.is(data.cancelAsSubmit, enabled)) return this;
        data.cancelAsSubmit = enabled;
        notifyChange();
        return this;
      },

      // Text and quantity
      setQuantity(q: string) {
        if (Object.is(data.quantity, q)) return this;
        data.quantity = q;
        notifyChange();
        return this;
      },
      getQuantity() {
        return data.quantity;
      },
      setText(t: string) {
        if (Object.is(data.text, t)) return this;
        data.text = t;
        notifyChange();
        return this;
      },
      getText() {
        return data.text;
      },

      // Line styling
      setLineColor(color: string) {
        if (data.lineColor === color) return this;
        retargetOrderLineColor(data, color);
        notifyChange();
        return this;
      },
      getLineColor() {
        return data.lineColor;
      },
      setLineStyle(style: number) {
        if (Object.is(data.lineStyle, style)) return this;
        data.lineStyle = style;
        notifyChange();
        return this;
      },
      getLineStyle() {
        return data.lineStyle;
      },
      setLineWidth(width: number) {
        if (Object.is(data.lineWidth, width)) return this;
        data.lineWidth = width;
        notifyChange();
        return this;
      },
      getLineWidth() {
        return data.lineWidth;
      },
      setLineLength(length: number, unit: OrderLineLengthUnit = 'percentage') {
        if (Object.is(data.lineLength, length) && data.lineLengthUnit === unit) return this;
        data.lineLength = length;
        data.lineLengthUnit = unit;
        notifyChange();
        return this;
      },
      getLineLength() {
        return data.lineLength;
      },
      getLineLengthUnit() {
        return data.lineLengthUnit;
      },
      setExtendLeft(extend: boolean) {
        if (Object.is(data.extendLeft, extend)) return this;
        data.extendLeft = extend;
        notifyChange();
        return this;
      },
      getExtendLeft() {
        return data.extendLeft;
      },

      // Body styling
      setBodyBackgroundColor(color: string) {
        if (Object.is(data.bodyBackgroundColor, color)) return this;
        data.bodyBackgroundColor = color;
        notifyChange();
        return this;
      },
      getBodyBackgroundColor() {
        return data.bodyBackgroundColor;
      },
      setBodyTextColor(color: string) {
        if (Object.is(data.bodyTextColor, color)) return this;
        data.bodyTextColor = color;
        notifyChange();
        return this;
      },
      getBodyTextColor() {
        return data.bodyTextColor;
      },
      setBodyBorderColor(color: string) {
        if (Object.is(data.bodyBorderColor, color)) return this;
        data.bodyBorderColor = color;
        notifyChange();
        return this;
      },
      getBodyBorderColor() {
        return data.bodyBorderColor;
      },

      setBodyFont(font: string) {
        if (Object.is(data.bodyFont, font)) return this;
        data.bodyFont = font;
        notifyChange();
        return this;
      },
      getBodyFont() {
        return data.bodyFont;
      },
      setQuantityFont(font: string) {
        if (Object.is(data.quantityFont, font)) return this;
        data.quantityFont = font;
        notifyChange();
        return this;
      },
      getQuantityFont() {
        return data.quantityFont;
      },

      // Quantity styling
      setQuantityBackgroundColor(color: string) {
        if (Object.is(data.quantityBackgroundColor, color)) return this;
        data.quantityBackgroundColor = color;
        notifyChange();
        return this;
      },
      getQuantityBackgroundColor() {
        return data.quantityBackgroundColor;
      },
      setQuantityTextColor(color: string) {
        if (Object.is(data.quantityTextColor, color)) return this;
        data.quantityTextColor = color;
        notifyChange();
        return this;
      },
      getQuantityTextColor() {
        return data.quantityTextColor;
      },
      setQuantityBorderColor(color: string) {
        if (Object.is(data.quantityBorderColor, color)) return this;
        data.quantityBorderColor = color;
        notifyChange();
        return this;
      },
      getQuantityBorderColor() {
        return data.quantityBorderColor;
      },

      // Cancel button styling
      setCancelButtonBackgroundColor(color: string) {
        if (Object.is(data.cancelButtonBackgroundColor, color)) return this;
        data.cancelButtonBackgroundColor = color;
        notifyChange();
        return this;
      },
      getCancelButtonBackgroundColor() {
        return data.cancelButtonBackgroundColor;
      },
      setCancelButtonIconColor(color: string) {
        if (Object.is(data.cancelButtonIconColor, color)) return this;
        data.cancelButtonIconColor = color;
        notifyChange();
        return this;
      },
      getCancelButtonIconColor() {
        return data.cancelButtonIconColor;
      },
      setCancelButtonBorderColor(color: string) {
        if (Object.is(data.cancelButtonBorderColor, color)) return this;
        data.cancelButtonBorderColor = color;
        notifyChange();
        return this;
      },
      getCancelButtonBorderColor() {
        return data.cancelButtonBorderColor;
      },

      // Tooltips
      setTooltip(tooltip: string) {
        if (Object.is(data.tooltip, tooltip)) return this;
        data.tooltip = tooltip;
        notifyChange();
        return this;
      },
      getTooltip() {
        return data.tooltip;
      },
      setCancelTooltip(tooltip: string) {
        if (Object.is(data.cancelTooltip, tooltip)) return this;
        data.cancelTooltip = tooltip;
        notifyChange();
        return this;
      },
      getCancelTooltip() {
        return data.cancelTooltip;
      },
      setModifyTooltip(tooltip: string) {
        if (Object.is(data.modifyTooltip, tooltip)) return this;
        data.modifyTooltip = tooltip;
        notifyChange();
        return this;
      },
      getModifyTooltip() {
        return data.modifyTooltip;
      },

      // State
      setEditable(e: boolean) {
        if (Object.is(data.editable, e)) return this;
        data.editable = e;
        notifyChange();
        return this;
      },
      getEditable() {
        return data.editable;
      },
      setCancellable(c: boolean) {
        if (Object.is(data.cancellable, c)) return this;
        data.cancellable = c;
        notifyChange();
        return this;
      },
      getCancellable() {
        return data.cancellable;
      },

      // Callbacks
      onMove(callbackOrData: unknown, callback?: unknown) {
        _onMoveCallback = createAdapterPriceCallback(adapter, callbackOrData, callback);
        notifyChange();
        return this;
      },
      onMoveEnd(callback: (committed: boolean) => void) {
        _onMoveEndCallback = callback;
        notifyChange();
        return this;
      },
      onMoving(callbackOrData: unknown, callback?: unknown) {
        _onMovingCallback = createAdapterPriceCallback(adapter, callbackOrData, callback);
        notifyChange();
        return this;
      },
      onCancel(callbackOrData: unknown, callback?: unknown) {
        _onCancelCallback = createAdapterCallback(adapter, callbackOrData, callback);
        // Show cancel button when callback is provided
        data.cancellable = true;
        notifyChange();
        return this;
      },
      onModify(callbackOrData: unknown, callback?: unknown) {
        _onModifyCallback = createAdapterCallback(adapter, callbackOrData, callback);
        return this;
      },

      // TEALSTREET: Compact display for mobile
      setTextShort(text: string) {
        if (Object.is(data.textShort, text)) return this;
        data.textShort = text;
        notifyChange();
        return this;
      },
      setEdgeMarkerText(text: string | null) {
        const next = text || undefined;
        if (Object.is(data.edgeMarkerText, next)) return this;
        data.edgeMarkerText = next;
        notifyChange();
        return this;
      },
      setQuantityShort(quantity: string) {
        if (Object.is(data.quantityShort, quantity)) return this;
        data.quantityShort = quantity;
        notifyChange();
        return this;
      },

      // TEALSTREET: Bracket TP/SL controls
      setBrackets(brackets: BracketConfig | null) {
        const previous = data.brackets;
        if (previous === null && brackets === null) return this;
        if (
          previous &&
          brackets &&
          Object.is(previous.takeProfit, brackets.takeProfit) &&
          Object.is(previous.stopLoss, brackets.stopLoss) &&
          previous.takeProfitColor === brackets.takeProfitColor &&
          previous.takeProfitTextColor === brackets.takeProfitTextColor &&
          previous.stopLossColor === brackets.stopLossColor &&
          previous.stopLossTextColor === brackets.stopLossTextColor
        )
          return this;
        data.brackets = brackets ? { ...brackets } : null;
        notifyChange();
        return this;
      },
      setPartialEnabled(enabled: boolean) {
        if (Object.is(data.partialEnabled, enabled)) return this;
        data.partialEnabled = enabled;
        notifyChange();
        return this;
      },
      setBracketsEditable(editable: boolean) {
        if (Object.is(data.bracketsEditable, editable)) return this;
        data.bracketsEditable = editable;
        notifyChange();
        return this;
      },
      setPartialPercents(percents: number[]) {
        const previous = data.partialPercents;
        if (
          previous &&
          previous.length === percents.length &&
          previous.every((value, index) => Object.is(value, percents[index]))
        )
          return this;
        data.partialPercents = [...percents];
        notifyChange();
        return this;
      },
      setPnlCalculator(calculator: BracketPnlCalculator) {
        _pnlCalculator = calculator;
        return this;
      },

      // TEALSTREET: Bracket callbacks
      onTPClick(callback: OemsActionCallback) {
        _onTPClick = callback;
        notifyChange();
        return this;
      },
      onSLClick(callback: OemsActionCallback) {
        _onSLClick = callback;
        notifyChange();
        return this;
      },
      onTPMove(callback: OemsPriceActionCallback) {
        _onTPMove = callback;
        notifyChange();
        return this;
      },
      onSLMove(callback: OemsPriceActionCallback) {
        _onSLMove = callback;
        notifyChange();
        return this;
      },
      onTPMoveEnd(callback: OemsPriceActionCallback) {
        _onTPMoveEnd = callback;
        notifyChange();
        return this;
      },
      onSLMoveEnd(callback: OemsPriceActionCallback) {
        _onSLMoveEnd = callback;
        notifyChange();
        return this;
      },

      // TEALSTREET: Context menu (right-click / long-press)
      setContextMenuItems(items: readonly OrderLineContextMenuItem[]) {
        const previous = data.contextMenuItems ?? [];
        if (
          previous.length === items.length &&
          previous.every(
            (item, index) =>
              item.id === items[index].id && item.text === items[index].text && item.enabled === items[index].enabled,
          )
        )
          return this;
        // Frozen copies, so a host mutating its array or items cannot change an open menu's rows.
        data.contextMenuItems = items.map((item) => Object.freeze({ ...item }));
        notifyChange();
        return this;
      },
      getContextMenuItems(): readonly OrderLineContextMenuItem[] {
        return data.contextMenuItems ?? [];
      },
      onContextMenuItemClick(callback: OrderLineContextMenuItemClickCallback) {
        _onContextMenuItemClick = callback;
        notifyChange();
        return this;
      },

      // @internal: Get render data for canvas drawing
      _getCreatedSeq(): number {
        return createdSeq;
      },

      // One frozen object per change, not per read: the snapshot is read for every line on
      // every line change, and an unchanged line keeps its identity downstream (TEAL-453).
      _getRenderData(): OrderLineRenderData {
        if (renderData) return renderData;
        // editable should only be true if there's an onMove callback to handle the drag
        renderData = Object.freeze({
          ...data,
          editable: data.editable && !!_onMoveCallback,
          callbacks: {
            onMove: _onMoveCallback ? moveWrapper : undefined,
            onMoving: _onMovingCallback ? movingWrapper : undefined,
            onMoveEnd: _onMoveEndCallback ? moveEndWrapper : undefined,
            onTPClick: _onTPClick ?? undefined,
            onSLClick: _onSLClick ?? undefined,
            onTPMove: _onTPMove ?? undefined,
            onSLMove: _onSLMove ?? undefined,
            onTPMoveEnd: _onTPMoveEnd ?? undefined,
            onSLMoveEnd: _onSLMoveEnd ?? undefined,
            onCancel: _onCancelCallback ?? undefined,
            onContextMenuItemClick: _onContextMenuItemClick ?? undefined,
          },
        });
        return renderData;
      },

      // @internal: Get callbacks for interaction handling
      _getCallbacks() {
        return {
          onMove: _onMoveCallback,
          onMoving: _onMovingCallback,
          onMoveEnd: _onMoveEndCallback ? moveEndWrapper : null,
          onCancel: _onCancelCallback,
          onModify: _onModifyCallback,
          pnlCalculator: _pnlCalculator,
          onTPClick: _onTPClick,
          onSLClick: _onSLClick,
          onTPMove: _onTPMove,
          onSLMove: _onSLMove,
          onTPMoveEnd: _onTPMoveEnd,
          onSLMoveEnd: _onSLMoveEnd,
          onContextMenuItemClick: _onContextMenuItemClick,
        };
      },
    };

    return adapter;
  }

  /**
   * @internal Create position line adapter with full TradingView + TEALSTREET compatibility
   */
  private _createPositionLineAdapter(id: string, options?: PositionLineOptions): InternalPositionLineAdapter {
    const lineColor = options?.lineColor ?? DEFAULT_TRADE_LINE_COLOR;
    const styleDefaults = getPositionLineStyleDefaults(lineColor);
    // Store all render data in a structured object
    const data: PositionLineRenderData = {
      id,
      positionId: options?.positionId, // External position ID for deduplication
      price: options?.price ?? 0,
      quantity: String(options?.quantity ?? ''),
      quantityShort: '',
      text: options?.text ?? '',
      textShort: '',
      lineColor,
      lineStyle: DEFAULT_TRADE_POSITION_LINE_STYLE,
      lineWidth: DEFAULT_TRADE_LINE_WIDTH,
      lineLength: DEFAULT_TRADE_LINE_LENGTH,
      lineLengthUnit: 'percentage',
      extendLeft: false,
      bodyBackgroundColor: options?.bodyBackgroundColor ?? styleDefaults.bodyBackgroundColor,
      bodyTextColor: options?.bodyTextColor ?? styleDefaults.bodyTextColor,
      bodyBorderColor: options?.bodyBorderColor ?? styleDefaults.bodyBorderColor,
      bodyFont: styleDefaults.bodyFont,
      quantityBackgroundColor: options?.quantityBackgroundColor ?? styleDefaults.quantityBackgroundColor,
      quantityTextColor: options?.quantityTextColor ?? styleDefaults.quantityTextColor,
      quantityBorderColor: options?.quantityBorderColor ?? styleDefaults.quantityBorderColor,
      quantityFont: styleDefaults.quantityFont,
      closeable: false, // Set to true when onClose callback is provided
      closeButtonBackgroundColor: options?.closeButtonBackgroundColor ?? styleDefaults.closeButtonBackgroundColor,
      closeButtonIconColor: options?.closeButtonIconColor ?? styleDefaults.closeButtonIconColor,
      closeButtonBorderColor: options?.closeButtonBorderColor ?? styleDefaults.closeButtonBorderColor,
      reversible: false, // Set to true when onReverse callback is provided
      reverseButtonBackgroundColor: options?.reverseButtonBackgroundColor ?? styleDefaults.reverseButtonBackgroundColor,
      reverseButtonIconColor: options?.reverseButtonIconColor ?? styleDefaults.reverseButtonIconColor,
      reverseButtonBorderColor: options?.reverseButtonBorderColor ?? styleDefaults.reverseButtonBorderColor,
      tooltip: '',
      closeTooltip: 'Close position',
      reverseTooltip: 'Reverse position',
      protectTooltipText: options?.protectTooltipText ?? '',
      // TEALSTREET extensions
      pnl: '',
      pnlShort: '',
      profitState: 'neutral',
      brackets: null,
      partialEnabled: false,
      positionData: null,
      contextMenuItems: [],
    };

    // Callbacks (not part of render data)
    let _onCloseCallback: OemsActionCallback | null = null;
    let _onReverseCallback: OemsActionCallback | null = null;
    let _onModifyCallback: OemsActionCallback | null = null;
    let _pnlCalculator: BracketPnlCalculator | null = null;
    // TEALSTREET bracket callbacks
    let _onTPClick: OemsActionCallback | null = null;
    let _onSLClick: OemsActionCallback | null = null;
    let _onTPMove: OemsPriceActionCallback | null = null;
    let _onSLMove: OemsPriceActionCallback | null = null;
    let _onTPMoveEnd: OemsPriceActionCallback | null = null;
    let _onSLMoveEnd: OemsPriceActionCallback | null = null;
    let _onBracketScale: BracketScaleActionCallback | null = null;

    let _onContextMenuItemClick: OrderLineContextMenuItemClickCallback | null = null;

    // Stable references for snapshot callbacks.
    const positionLines = this._positionLines;
    // Debounce notifyChange to batch multiple setter calls (e.g., during initial line setup)
    // Every render-data write goes through here, so it also retires the cached snapshot.
    let renderData: PositionLineRenderData | null = null;
    const notifyChange = () => {
      renderData = null;
      this._notifyLinesChanged();
    };

    const adapter: InternalPositionLineAdapter = {
      // Lifecycle
      remove() {
        positionLines.delete(id);
        notifyChange();
      },

      // Price
      setPrice(p: number) {
        data.price = p;
        notifyChange();
        return this;
      },
      getPrice() {
        return data.price;
      },

      setPositionId(positionId: string) {
        data.positionId = positionId;
        notifyChange();
        return this;
      },

      // Text and quantity
      setQuantity(q: string) {
        data.quantity = q;
        notifyChange();
        return this;
      },
      getQuantity() {
        return data.quantity;
      },
      setText(t: string) {
        data.text = t;
        notifyChange();
        return this;
      },
      getText() {
        return data.text;
      },

      // Line styling
      setLineColor(color: string) {
        retargetPositionLineColor(data, color);
        notifyChange();
        return this;
      },
      getLineColor() {
        return data.lineColor;
      },
      setLineStyle(style: number) {
        data.lineStyle = style;
        notifyChange();
        return this;
      },
      getLineStyle() {
        return data.lineStyle;
      },
      setLineWidth(width: number) {
        data.lineWidth = width;
        notifyChange();
        return this;
      },
      getLineWidth() {
        return data.lineWidth;
      },
      setLineLength(length: number, unit: PositionLineLengthUnit = 'percentage') {
        data.lineLength = length;
        data.lineLengthUnit = unit;
        notifyChange();
        return this;
      },
      getLineLength() {
        return data.lineLength;
      },
      getLineLengthUnit() {
        return data.lineLengthUnit;
      },
      setExtendLeft(extend: boolean) {
        data.extendLeft = extend;
        notifyChange();
        return this;
      },
      getExtendLeft() {
        return data.extendLeft;
      },

      // Body styling
      setBodyBackgroundColor(color: string) {
        data.bodyBackgroundColor = color;
        notifyChange();
        return this;
      },
      getBodyBackgroundColor() {
        return data.bodyBackgroundColor;
      },
      setBodyTextColor(color: string) {
        data.bodyTextColor = color;
        notifyChange();
        return this;
      },
      getBodyTextColor() {
        return data.bodyTextColor;
      },
      setBodyBorderColor(color: string) {
        data.bodyBorderColor = color;
        notifyChange();
        return this;
      },
      getBodyBorderColor() {
        return data.bodyBorderColor;
      },

      setBodyFont(font: string) {
        data.bodyFont = font;
        notifyChange();
        return this;
      },
      getBodyFont() {
        return data.bodyFont;
      },
      setQuantityFont(font: string) {
        data.quantityFont = font;
        notifyChange();
        return this;
      },
      getQuantityFont() {
        return data.quantityFont;
      },

      // Quantity styling
      setQuantityBackgroundColor(color: string) {
        data.quantityBackgroundColor = color;
        notifyChange();
        return this;
      },
      getQuantityBackgroundColor() {
        return data.quantityBackgroundColor;
      },
      setQuantityTextColor(color: string) {
        data.quantityTextColor = color;
        notifyChange();
        return this;
      },
      getQuantityTextColor() {
        return data.quantityTextColor;
      },
      setQuantityBorderColor(color: string) {
        data.quantityBorderColor = color;
        notifyChange();
        return this;
      },
      getQuantityBorderColor() {
        return data.quantityBorderColor;
      },

      // Reverse button styling
      setReverseButtonBackgroundColor(color: string) {
        data.reverseButtonBackgroundColor = color;
        notifyChange();
        return this;
      },
      getReverseButtonBackgroundColor() {
        return data.reverseButtonBackgroundColor;
      },
      setReverseButtonIconColor(color: string) {
        data.reverseButtonIconColor = color;
        notifyChange();
        return this;
      },
      getReverseButtonIconColor() {
        return data.reverseButtonIconColor;
      },
      setReverseButtonBorderColor(color: string) {
        data.reverseButtonBorderColor = color;
        notifyChange();
        return this;
      },
      getReverseButtonBorderColor() {
        return data.reverseButtonBorderColor;
      },

      // Close button styling
      setCloseButtonBackgroundColor(color: string) {
        data.closeButtonBackgroundColor = color;
        notifyChange();
        return this;
      },
      getCloseButtonBackgroundColor() {
        return data.closeButtonBackgroundColor;
      },
      setCloseButtonIconColor(color: string) {
        data.closeButtonIconColor = color;
        notifyChange();
        return this;
      },
      getCloseButtonIconColor() {
        return data.closeButtonIconColor;
      },
      setCloseButtonBorderColor(color: string) {
        data.closeButtonBorderColor = color;
        notifyChange();
        return this;
      },
      getCloseButtonBorderColor() {
        return data.closeButtonBorderColor;
      },

      // Tooltips
      setTooltip(tooltip: string) {
        data.tooltip = tooltip;
        notifyChange();
        return this;
      },
      getTooltip() {
        return data.tooltip;
      },
      setCloseTooltip(tooltip: string) {
        data.closeTooltip = tooltip;
        notifyChange();
        return this;
      },
      getCloseTooltip() {
        return data.closeTooltip;
      },
      setProtectTooltip(text: string) {
        data.protectTooltipText = text;
        notifyChange();
        return this;
      },
      getProtectTooltip() {
        return data.protectTooltipText;
      },
      setReverseTooltip(tooltip: string) {
        data.reverseTooltip = tooltip;
        notifyChange();
        return this;
      },
      getReverseTooltip() {
        return data.reverseTooltip;
      },

      // Callbacks
      onClose(callbackOrData: unknown, callback?: unknown) {
        _onCloseCallback = createAdapterCallback(adapter, callbackOrData, callback);
        // Show close button when callback is provided
        data.closeable = true;
        notifyChange();
        return this;
      },
      onReverse(callbackOrData: unknown, callback?: unknown) {
        _onReverseCallback = createAdapterCallback(adapter, callbackOrData, callback);
        // Show reverse button when callback is provided
        data.reversible = true;
        notifyChange();
        return this;
      },
      onModify(callbackOrData: unknown, callback?: unknown) {
        _onModifyCallback = createAdapterCallback(adapter, callbackOrData, callback);
        return this;
      },

      // TEALSTREET: PnL display
      setPnl(pnl: string) {
        data.pnl = pnl;
        notifyChange();
        return this;
      },
      setPnlShort(pnl: string) {
        data.pnlShort = pnl;
        notifyChange();
        return this;
      },
      setStopLossText(text: string | null) {
        const next = text || undefined;
        if (Object.is(data.stopLossText, next)) return this;
        data.stopLossText = next;
        notifyChange();
        return this;
      },
      setProfitState(state: ProfitState) {
        data.profitState = state;
        notifyChange();
        return this;
      },

      // TEALSTREET: Compact display for mobile
      setQuantityShort(quantity: string) {
        data.quantityShort = quantity;
        notifyChange();
        return this;
      },

      // TEALSTREET: Position data for calculations
      setPositionData(posData: PositionData) {
        data.positionData = posData;
        notifyChange();
        return this;
      },

      // TEALSTREET: Bracket TP/SL controls
      setBrackets(brackets: BracketConfig | null) {
        data.brackets = brackets;
        notifyChange();
        return this;
      },
      setPartialEnabled(enabled: boolean) {
        data.partialEnabled = enabled;
        notifyChange();
        return this;
      },
      setPartialPercents(percents: number[]) {
        data.partialPercents = percents;
        notifyChange();
        return this;
      },
      setBracketScale(config: BracketScaleConfig | null) {
        if (isSameBracketScale(data.bracketScale ?? null, config)) return this;
        data.bracketScale = config ? { ...config, labels: { ...config.labels } } : null;
        notifyChange();
        return this;
      },
      setPnlCalculator(calculator: BracketPnlCalculator) {
        _pnlCalculator = calculator;
        return this;
      },

      // TEALSTREET: Bracket callbacks
      onTPClick(callback: OemsActionCallback) {
        _onTPClick = callback;
        notifyChange();
        return this;
      },
      onSLClick(callback: OemsActionCallback) {
        _onSLClick = callback;
        notifyChange();
        return this;
      },
      onTPMove(callback: OemsPriceActionCallback) {
        _onTPMove = callback;
        notifyChange();
        return this;
      },
      onSLMove(callback: OemsPriceActionCallback) {
        _onSLMove = callback;
        notifyChange();
        return this;
      },
      onTPMoveEnd(callback: OemsPriceActionCallback) {
        _onTPMoveEnd = callback;
        notifyChange();
        return this;
      },
      onSLMoveEnd(callback: OemsPriceActionCallback) {
        _onSLMoveEnd = callback;
        notifyChange();
        return this;
      },
      onBracketScale(callback: BracketScaleActionCallback) {
        _onBracketScale = callback;
        notifyChange();
        return this;
      },

      // TEALSTREET: Context menu (right-click / long-press)
      setContextMenuItems(items: readonly OrderLineContextMenuItem[]) {
        const previous = data.contextMenuItems ?? [];
        if (
          previous.length === items.length &&
          previous.every(
            (item, index) =>
              item.id === items[index].id && item.text === items[index].text && item.enabled === items[index].enabled,
          )
        )
          return this;
        // Frozen copies, so a host mutating its array or items cannot change an open menu's rows.
        data.contextMenuItems = items.map((item) => Object.freeze({ ...item }));
        notifyChange();
        return this;
      },
      getContextMenuItems(): readonly OrderLineContextMenuItem[] {
        return data.contextMenuItems ?? [];
      },
      onContextMenuItemClick(callback: OrderLineContextMenuItemClickCallback) {
        _onContextMenuItemClick = callback;
        notifyChange();
        return this;
      },

      // @internal: Get render data for canvas drawing
      // Cached until the next change, as for order lines.
      _getRenderData(): PositionLineRenderData {
        if (renderData) return renderData;
        renderData = Object.freeze({
          ...data,
          callbacks: {
            onTPClick: _onTPClick ?? undefined,
            onSLClick: _onSLClick ?? undefined,
            onTPMove: _onTPMove ?? undefined,
            onSLMove: _onSLMove ?? undefined,
            onTPMoveEnd: _onTPMoveEnd ?? undefined,
            onSLMoveEnd: _onSLMoveEnd ?? undefined,
            onBracketScale: _onBracketScale ?? undefined,
            onClose: _onCloseCallback ?? undefined,
            onReverse: _onReverseCallback ?? undefined,
            onContextMenuItemClick: _onContextMenuItemClick ?? undefined,
          },
        });
        return renderData;
      },

      // @internal: Get callbacks for interaction handling
      _getCallbacks() {
        return {
          onClose: _onCloseCallback,
          onReverse: _onReverseCallback,
          onContextMenuItemClick: _onContextMenuItemClick,
          onModify: _onModifyCallback,
          pnlCalculator: _pnlCalculator,
          onTPClick: _onTPClick,
          onSLClick: _onSLClick,
          onTPMove: _onTPMove,
          onSLMove: _onSLMove,
          onTPMoveEnd: _onTPMoveEnd,
          onSLMoveEnd: _onSLMoveEnd,
        };
      },
    };

    return adapter;
  }

  /**
   * @internal Create execution line adapter with TradingView-compatible chaining
   */
  private _createExecutionLineAdapter(
    id: string,
    markerShape: ExecutionMarkerShape = 'arrow',
    fill?: FillMarkerData,
  ): InternalExecutionLineAdapter {
    const data: ExecutionLineRenderData = {
      id,
      markerShape,
      price: 0,
      time: 0,
      direction: 'buy',
      text: '',
      tooltip: '',
      arrowHeight: 20,
      arrowSpacing: 20,
      font: `11px sans-serif`,
      textColor: '#ffffff',
      arrowColor: DEFAULT_BUY_CANDLE_COLOR,
      ...(fill ? { fill: { ...fill } } : {}),
    };

    const executionLines = this._executionLines;
    const notifyChange = () => {
      this._notifyLinesChanged();
    };

    const adapter: InternalExecutionLineAdapter = {
      remove() {
        executionLines.delete(id);
        notifyChange();
      },
      getPrice() {
        return data.price;
      },
      setPrice(price: number) {
        data.price = price;
        notifyChange();
        return this;
      },
      getTime() {
        return data.time;
      },
      setTime(time: number) {
        data.time = time;
        notifyChange();
        return this;
      },
      getDirection() {
        return data.direction;
      },
      setDirection(direction: ExecutionDirection) {
        data.direction = direction;
        notifyChange();
        return this;
      },
      getText() {
        return data.text;
      },
      setText(text: string) {
        data.text = text;
        notifyChange();
        return this;
      },
      getTooltip() {
        return data.tooltip;
      },
      setTooltip(tooltip: string) {
        data.tooltip = tooltip;
        notifyChange();
        return this;
      },
      getArrowHeight() {
        return data.arrowHeight;
      },
      setArrowHeight(height: number) {
        data.arrowHeight = height;
        notifyChange();
        return this;
      },
      getArrowSpacing() {
        return data.arrowSpacing;
      },
      setArrowSpacing(spacing: number) {
        data.arrowSpacing = spacing;
        notifyChange();
        return this;
      },
      getFont() {
        return data.font;
      },
      setFont(font: string) {
        data.font = font;
        notifyChange();
        return this;
      },
      getTextColor() {
        return data.textColor;
      },
      setTextColor(color: string) {
        data.textColor = color;
        notifyChange();
        return this;
      },
      getArrowColor() {
        return data.arrowColor;
      },
      setArrowColor(color: string) {
        data.arrowColor = color;
        notifyChange();
        return this;
      },
      _getRenderData(): ExecutionLineRenderData {
        return { ...data };
      },
    };

    return adapter;
  }

  // ============================================================================
  // Studies
  // ============================================================================

  /** Add a built-in through the owner's saved indicator path. */
  async addBuiltinIndicator(indicatorId: string): Promise<IStudyApi | null> {
    if (this._analysisDisposed) throw new Error('The chart is no longer available.');
    if (!this._onBuiltinIndicatorAdd)
      throw new Error('This chart does not support saved built-in indicator additions.');
    return this._onBuiltinIndicatorAdd(indicatorId);
  }

  /**
   * Adds indicators with their settings and panes to those on the chart, as `copySharedChart` or another chart's
   * `getIndicators()` gives them. One whose id is taken, or that this chart cannot draw, is left out.
   */
  addSavedIndicators(indicators: readonly Readonly<IndicatorInstance>[]): void {
    if (!this._onSavedIndicatorsAdd) throw new Error('This chart does not support saved indicator additions.');
    const taken = new Set(this.getIndicators().map(({ id }) => id));
    this._onSavedIndicatorsAdd(indicators.filter(({ id }) => !taken.has(id)));
  }

  /** @internal */
  setOnSavedIndicatorsAdd(callback: ((indicators: readonly IndicatorInstance[]) => void) | undefined): void {
    this._onSavedIndicatorsAdd = callback;
  }

  /**
   * Create a study on the chart.
   *
   * The `name` parameter can be:
   * - A built-in indicator name (e.g., "Moving Average", "RSI")
   * - A Tealscript code string (starting with `//@version`)
   *
   * @param name - Indicator name or Tealscript code
   * @param forceOverlay - Force rendering on main price pane
   * @param lock - Lock the study from user edits
   * @param inputs - Initial input values
   * @param overrides - Style overrides
   * @param options - Additional options
   */
  async createStudy(
    name: string,
    forceOverlay?: boolean,
    lock?: boolean,
    inputs?: Record<string, unknown>,
    overrides?: Record<string, unknown>,
    options?: StudyCreateOptions,
  ): Promise<IStudyApi | null> {
    const studyId = `study_${++this._studyIdCounter}`;

    // Use displayName if provided, otherwise fall back to name
    const displayName = options?.displayName ?? name;

    // Create managed study state
    const study: ManagedStudy = {
      id: studyId,
      name: displayName,
      inputs: inputs ?? {},
      overrides: overrides ?? {},
      isOverlay: forceOverlay ?? false,
      isLocked: lock ?? false,
      isVisible: true,
    };

    // If a creation callback is set, delegate to the widget
    if (this._onStudyCreate) {
      const success = await this._onStudyCreate({
        studyId,
        name,
        displayName,
        forceOverlay: forceOverlay ?? false,
        lock: lock ?? false,
        inputs: inputs ?? {},
        overrides: overrides ?? {},
        options,
      });
      if (!success) {
        return null;
      }
    }

    // Store the study
    this._studies.set(studyId, study);
    this._onStudyAdded?.(studyId);

    // Return a study API for controlling this study
    return this._createStudyApi(studyId);
  }

  /**
   * Get all studies on the chart
   */
  getAllStudies(): StudyInfo[] {
    return Array.from(this._studies.values()).map((study) => ({
      id: study.id,
      name: study.name,
      isVisible: study.isVisible,
      inputs: study.inputs,
    }));
  }

  /**
   * Get a study by its ID
   */
  getStudyById(id: string): IStudyApi | null {
    if (!this._studies.has(id)) {
      return null;
    }
    return this._createStudyApi(id);
  }

  /**
   * Remove a study from the chart
   */
  removeStudy(studyId: string): void {
    if (this._studies.has(studyId)) {
      this._studies.delete(studyId);
      this._onStudyRemove?.(studyId);
    }
  }

  /**
   * Save the chart's current indicators as a study template — TradingView's
   * `createStudyTemplate`, returning TradingView study-template JSON.
   */
  createStudyTemplate(options: CreateStudyTemplateOptions): object {
    if (!this._studyTemplateHandler) throw new Error('Study templates are not available on this chart.');
    return this._studyTemplateHandler.create(options);
  }

  /**
   * Apply a study template — TradingView's `applyStudyTemplate`. Replaces every
   * indicator on the chart; the price series and drawings are untouched.
   */
  applyStudyTemplate(template: object): void {
    if (!this._studyTemplateHandler) throw new Error('Study templates are not available on this chart.');
    this._studyTemplateHandler.apply(template);
  }

  /** @internal The widget owns the indicator store templates read and replace. */
  setStudyTemplateHandler(handler: StudyTemplateHandler | undefined): void {
    this._studyTemplateHandler = handler;
  }

  /**
   * Toggle visibility of a study
   */
  toggleStudyVisibility(studyId: string): void {
    const study = this._studies.get(studyId);
    if (study) {
      study.isVisible = !study.isVisible;
      this._onStudyVisibilityChange?.(studyId, study.isVisible);
    }
  }

  /**
   * @internal Create a study API adapter for a given study
   */
  private _createStudyApi(studyId: string): IStudyApi {
    const studies = this._studies;
    // Arrow keeps `this` on the instance; the returned object's method shorthand
    // would otherwise rebind it, which is why this used to alias `this`.
    const notifyStudyRemoved = () => this._onStudyRemove?.(studyId);
    const notifyInputsChanged = (inputs: Record<string, unknown>) => this._onStudyInputsChange?.(studyId, inputs);

    return {
      applyOverrides(overrides: Record<string, unknown>): void {
        const study = studies.get(studyId);
        if (study) {
          study.overrides = { ...study.overrides, ...overrides };
          // TODO: Trigger re-render with new overrides
        }
      },

      // Extended methods for full control
      remove(): void {
        if (studies.delete(studyId)) {
          notifyStudyRemoved();
        }
      },

      setInputs(inputs: Record<string, unknown>): void {
        const study = studies.get(studyId);
        if (study) {
          study.inputs = { ...study.inputs, ...inputs };
          notifyInputsChanged(study.inputs);
        }
      },

      getInputs(): Record<string, unknown> {
        return studies.get(studyId)?.inputs ?? {};
      },

      getId(): string {
        return studyId;
      },

      getName(): string {
        return studies.get(studyId)?.name ?? '';
      },
    };
  }

  /**
   * @internal Set callback for study creation (called by widget)
   */
  setOnStudyCreate(callback: StudyCreateCallback): void {
    this._onStudyCreate = callback;
  }

  /** @internal Called once a created study can be looked up: its script may have answered before. */
  setOnStudyAdded(callback: (studyId: string) => void): void {
    this._onStudyAdded = callback;
  }

  /** @internal Owners provide their normal persisted indicator creation path. */
  setOnBuiltinIndicatorAdd(callback: ((indicatorId: string) => Promise<IStudyApi | null>) | undefined): void {
    this._onBuiltinIndicatorAdd = callback;
  }

  /**
   * @internal Set callback for study removal (called by widget)
   */
  setOnStudyRemove(callback: (studyId: string) => void): void {
    this._onStudyRemove = callback;
  }

  /**
   * @internal Set callback for study visibility changes (called by widget)
   */
  setOnStudyVisibilityChange(callback: StudyVisibilityCallback): void {
    this._onStudyVisibilityChange = callback;
  }

  /** @internal Hosts execute input changes through their existing script manager. */
  setOnStudyInputsChange(callback: (studyId: string, inputs: Record<string, unknown>) => void): void {
    this._onStudyInputsChange = callback;
  }

  /**
   * @internal Get all studies for the widget to render
   */
  getStudies(): Map<string, ManagedStudy> {
    return this._studies;
  }

  // ============================================================================
  // Cleanup
  // ============================================================================

  /**
   * Clear all order lines without calling individual remove() callbacks
   * Use this during chart reset/recreation to avoid orphaned line references
   */
  clearAllOrderLines(): void {
    this._orderLines.clear();
    this._onLinesChanged?.(true);
  }

  /**
   * Clear all position lines without calling individual remove() callbacks
   * Use this during chart reset/recreation to avoid orphaned line references
   */
  clearAllPositionLines(): void {
    this._positionLines.clear();
    this._onLinesChanged?.(true);
  }

  /**
   * Clear all execution markers without calling individual remove() callbacks
   */
  clearAllExecutionLines(): void {
    this._executionLines.clear();
    this._onLinesChanged?.(true);
  }

  /**
   * @internal Clean up all subscriptions, lines, and studies
   */
  dispose(): void {
    this._analysisDisposed = true;
    this._analysisContextReader = undefined;
    this._onBuiltinIndicatorAdd = undefined;
    this._onSavedIndicatorsAdd = undefined;
    if (this._lineRemovalTimer !== null) {
      clearTimeout(this._lineRemovalTimer);
      this._lineRemovalTimer = null;
    }
    this._pendingLineRemovals.clear();
    if (this._lineChangeFrame !== null) {
      cancelAnimationFrame(this._lineChangeFrame);
      this._lineChangeFrame = null;
    }
    this._crossHairMovedSubscription.clear();
    this._symbolChangedSubscription.clear();
    this._intervalChangedSubscription.clear();
    this._viewFollower.dispose();
    this._ownCursorSubscription.clear();
    this._indicatorReporter.setSource(null);
    this._indicatorsChangedSubscription.clear();
    this._ownCursorReporter.reset();
    this._peerCursorListeners.clear();
    this._peerCursorTracks = [];
    this._viewFollowEndedSubscription.clear();
    this._viewChangedSubscription.clear();
    this._viewController = undefined;
    this._orderLines.clear();
    this._positionLines.clear();
    this._executionLines.clear();
    this._studies.clear();
  }

  // ============================================================================
  // Internal setters for widget integration
  // ============================================================================

  /**
   * @internal Set callback for symbol changes
   */
  setOnSymbolChange(callback: (symbol: string) => void): void {
    this._onSymbolChange = callback;
  }

  /**
   * @internal Set callback for interval changes
   */
  setOnIntervalChange(callback: (interval: ResolutionString) => void): void {
    this._onIntervalChange = callback;
  }

  /**
   * @internal Set callback for resetData
   */
  setOnResetData(callback: () => void): void {
    this._onResetData = callback;
  }

  /**
   * @internal Set account for enhanced crosshair state
   */
  setAccount(account: string): void {
    if (this._account !== account) this._analysisContextRevision++;
    this._account = account;
  }

  /**
   * @internal Get all order lines for rendering
   */
  getOrderLines(): Map<string, InternalOrderLineAdapter> {
    return this._orderLines;
  }

  /**
   * @internal Get all position lines for rendering
   */
  getPositionLines(): Map<string, InternalPositionLineAdapter> {
    return this._positionLines;
  }

  /**
   * @internal Get all execution markers for rendering
   */
  getExecutionLines(): Map<string, InternalExecutionLineAdapter> {
    return this._executionLines;
  }

  private _getOrderLinesRenderData(): OrderLineRenderData[] {
    // Deduplicate by orderId - keep last occurrence (Map overwrites earlier entries)
    const seenOrderIds = new Map<string, OrderLineRenderData>();
    const result: OrderLineRenderData[] = [];

    for (const adapter of this._orderLines.values()) {
      const line = adapter._getRenderData();
      if (line.orderId) {
        // Has external orderId - dedupe by it
        seenOrderIds.set(line.orderId, line);
      } else {
        // No orderId - include directly
        result.push(line);
      }
    }

    // Add deduplicated lines (last occurrence of each orderId)
    for (const line of seenOrderIds.values()) result.push(line);
    return result;
  }

  private _getPositionLinesRenderData(): PositionLineRenderData[] {
    // Deduplicate by positionId - keep last occurrence (Map overwrites earlier entries)
    const seenPositionIds = new Map<string, PositionLineRenderData>();
    const result: PositionLineRenderData[] = [];

    for (const adapter of this._positionLines.values()) {
      const line = adapter._getRenderData();
      if (line.positionId) {
        // Has external positionId - dedupe by it
        seenPositionIds.set(line.positionId, line);
      } else {
        // No positionId - include directly
        result.push(line);
      }
    }

    // Add deduplicated lines (last occurrence of each positionId)
    for (const line of seenPositionIds.values()) result.push(line);
    return result;
  }

  private _getExecutionLinesRenderData(): ExecutionLineRenderData[] {
    return Array.from(this._executionLines.values()).map((adapter) => adapter._getRenderData());
  }

  private _getOrderLineAdapter(lineIdOrOrderId: string): InternalOrderLineAdapter | undefined {
    const adapter = this._orderLines.get(lineIdOrOrderId);
    if (adapter) return adapter;

    for (const candidate of this._orderLines.values()) {
      if (candidate._getRenderData().orderId === lineIdOrOrderId) {
        return candidate;
      }
    }

    return undefined;
  }

  private _getPositionLineAdapter(lineIdOrPositionId: string): InternalPositionLineAdapter | undefined {
    const adapter = this._positionLines.get(lineIdOrPositionId);
    if (adapter) return adapter;

    for (const candidate of this._positionLines.values()) {
      if (candidate._getRenderData().positionId === lineIdOrPositionId) {
        return candidate;
      }
    }

    return undefined;
  }

  /**
   * @internal Trigger onCancel callback for an order line
   * Called when cancel button is clicked in the Konva layer
   */
  triggerOrderCancel(orderId: string): Awaitable<OemsActionResult> | undefined {
    const adapter = this._getOrderLineAdapter(orderId);
    if (adapter) {
      const callbacks = adapter._getCallbacks();
      if (callbacks.onCancel) {
        return callbacks.onCancel();
      }
    }

    return undefined;
  }

  /**
   * @internal Trigger onMove callback for an order line
   * Called when order line is dragged to a new price in the Konva layer
   */
  triggerOrderMove(orderId: string, newPrice: number): Awaitable<OemsActionResult> | undefined {
    const adapter = this._getOrderLineAdapter(orderId);
    if (adapter) {
      return adapter._getCallbacks().onMove?.(newPrice);
    }

    return undefined;
  }

  /** @internal End notification only; does not create an OEMS action. */
  triggerOrderMoveEnd(orderId: string, committed: boolean): void {
    this._getOrderLineAdapter(orderId)?._getCallbacks().onMoveEnd?.(committed);
  }

  /** @internal Trigger onMoving callback for an order line during drag. */
  triggerOrderMoving(orderId: string, newPrice: number): Awaitable<OemsActionResult> | undefined {
    const adapter = this._getOrderLineAdapter(orderId);
    if (adapter) {
      return adapter._getCallbacks().onMoving?.(newPrice);
    }

    return undefined;
  }

  /**
   * @internal Trigger onClose callback for a position line
   * Called when close button is clicked in the Konva layer
   */
  triggerPositionClose(positionId: string): Awaitable<OemsActionResult> | undefined {
    const adapter = this._getPositionLineAdapter(positionId);
    if (adapter) {
      const callbacks = adapter._getCallbacks();
      if (callbacks.onClose) {
        return callbacks.onClose();
      }
    }

    return undefined;
  }

  /**
   * @internal Trigger onReverse callback for a position line
   * Called when reverse button is clicked in the Konva layer
   */
  triggerPositionReverse(positionId: string): Awaitable<OemsActionResult> | undefined {
    const adapter = this._getPositionLineAdapter(positionId);
    if (adapter) {
      const callbacks = adapter._getCallbacks();
      if (callbacks.onReverse) {
        return callbacks.onReverse();
      }
    }

    return undefined;
  }

  /**
   * @internal Get position line adapter by ID for callback access
   * Used by PriceLineLayer to get pnlCalculator during drag
   */
  getPositionAdapter(positionId: string): InternalPositionLineAdapter | undefined {
    return this._positionLines.get(positionId);
  }

  /**
   * @internal Set callback for when lines are changed (triggers re-render)
   */
  setOnLinesChanged(callback: (membershipChanged?: boolean) => void): void {
    this._onLinesChanged = callback;
  }

  /**
   * @internal Set callback for when an order's price is changed via setPrice()
   * Used to detect when external updates complete (clearing pending drag state)
   */
  setOnOrderPriceChanged(callback: (orderId: string, newPrice: number) => void): void {
    this._onOrderPriceChanged = callback;
  }
}
