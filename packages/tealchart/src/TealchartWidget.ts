/**
 * TealchartWidget - TradingView-compatible widget class
 * Mirrors TradingView's IChartingLibraryWidget for drop-in replacement
 */

import type {
  DrawingOutput,
  IndicatorDeclarationMetadata,
  InputDefinition,
  PlotOutput,
  TealscriptRuntimeOptions,
} from '@tealstreet/tealscript';
import type { FillTooltipOptions } from './fills/fillMarkerTooltip';
import type { AnalysisRequestIntent } from './analysis/analysisSelection';
import type { SharedSessionOptions } from './collab/SharedDrawingSession';
import type { HistoryBackfillDirection, HistoryBackfillRequestHint } from './core/historyBackfill';
import type {
  DrawingCoordinateSpace,
  DrawingScreenPoint,
  ResolveUserDrawingPropertiesSurfaceCommandOptions,
  UpdateUserDrawingOptions,
  UserDrawing,
  UserDrawingClipboard,
  UserDrawingCommand,
  UserDrawingCommandDispatchResult,
  UserDrawingCommandEvent,
  UserDrawingCommandHistory,
  UserDrawingCommandSource,
  UserDrawingContextActionItem,
  UserDrawingEditDrag,
  UserDrawingFavoriteToolbarPosition,
  UserDrawingHandleRole,
  UserDrawingHitTestOptions,
  UserDrawingIconName,
  UserDrawingImageSourceInput,
  UserDrawingInputPoint,
  UserDrawingKeyboardFocusOwner,
  UserDrawingKeyboardInput,
  UserDrawingMagnetMode,
  UserDrawingMeasureMode,
  UserDrawingObjectTreeDispatchAction,
  UserDrawingObjectTreeModel,
  UserDrawingObjectTreeOptions,
  UserDrawingPropertiesIntent,
  UserDrawingPropertiesSurface,
  UserDrawingPropertiesSurfaceCommand,
  UserDrawingSelectionAtPointResult,
  UserDrawingSelectionInputOptions,
  UserDrawingState,
  UserDrawingStyle,
  UserDrawingTableCellInput,
  UserDrawingTableCellsInput,
  UserDrawingTableColumnInput,
  UserDrawingTableRowInput,
  UserDrawingTextAlign,
  UserDrawingTextAnnotation,
  UserDrawingTool,
  UserDrawingTrendLineExtend,
  UserDrawingZOrderAction,
} from './drawings';
import type { ChartLoadFailureReason } from './i18n/types';
import type { BuiltinIndicator, IndicatorCategory } from './indicators/builtinIndicators';
import {
  assignIndicatorPanes,
  createIndicatorPaneId,
  findReadablePlaces,
  isUndrawnIndicator,
  moveDrawingsToNamedPanes,
  nameLayoutPanes,
} from './indicators/indicatorPanes';
import type { GetDefinition } from './indicators/indicatorPanes';
import type { BuiltInContextMenuItem, BuiltInContextMenuItemProvider } from './interaction/contextMenuItems';
import type { DrawingDragEventOptions } from './interaction/EventManager';
import type { DirtyFlags } from './rendering/RenderScheduler';
import type { ChartSettingsControlContext } from './settings/chartSettingsControls';
import type {
  ChartSettings,
  ChartStore,
  ChartUiPreferences,
  IndicatorInstance,
  IndicatorPlace,
  PlotStyleOverride,
} from './state/chartState';
import type { ChartThemeInput } from './theme';
import type { ChangedLayout, ISaveLoadAdapter, StudyTemplateSaveLoadAdapter } from './transformer/saveLoadIntegration';
import type { CreateStudyTemplateOptions, ReadStudyTemplateResult, TvStudyTemplate } from './transformer/studyTemplate';
import type { IStudyApi } from './types';
import type { CustomIndicatorEditorActions } from './ui/IndicatorsModal';
import type { IndicatorTemplateCallbacks } from './ui/IndicatorTemplateSelector';
import type { ResolutionInput } from './utils/normalizeResolution';
import type { ChartView, ChartViewOrigin, ChartViewTarget } from './viewport/chartView';
import type { MarketSwitchPlacement } from './viewport/liveEdge';
import type { ITealchartWebWidget, SaveChartErrorInfo, SaveChartToServerOptions } from './widgetContract';

import { LOADING_OPACITY } from './constants';
import {
  DEFAULT_HISTORY_BACKFILL_BAR_COUNT,
  mergeLeftHistoryBackfillRequestHints,
  resolveLeftHistoryBackfillContinuationHint,
  resolveLeftHistoryBackfillRequest,
  resolveViewportHistoryBackfillHint,
} from './core/historyBackfill';
import {
  resolveIndicatorWarmupBars,
  resolveInitialHistoryBarCount,
  resolveWarmupHistoryStartTime,
  trimBarsToHistoryAnchor,
} from './core/historyWarmup';
import { isSameSharedValue } from './collab/protocol';
import { SharedDrawingSession } from './collab/SharedDrawingSession';
import { ResolutionResampler, resolveOfferedResolutions } from './core/ResolutionResampler';
import {
  isTealchartIndicatorAuditEnabled,
  isTealchartPlotDebugEnabled,
  summarizePlotsForDebug,
} from './debug/plotDebug';
import { LogCategory, TealchartLogger } from './debug/TealchartLogger';
import {
  canRedoUserDrawingCommand as canRedoUserDrawingCommandHistory,
  canUndoUserDrawingCommand as canUndoUserDrawingCommandHistory,
  clearUserDrawingCommandHistory,
  createUserDrawingClipboard,
  createUserDrawingCommandEvent,
  createUserDrawingCommandHistory,
  createUserDrawingHistoryCommandEvent,
  createUserDrawingReplaceStateCommandEvent,
  createUserDrawingState,
  deserializeUserDrawingStateFromLayout,
  dispatchUserDrawingCommand,
  dispatchUserDrawingCommandWithHistory,
  getSelectedUserDrawing,
  getUserDrawingAllDrawingsUpdateOptions,
  getUserDrawingSelectionIds,
  isUserDrawingLayoutStateEqual,
  isUserDrawingPathFamilyTool,
  isUserDrawingTextAnnotation,
  normalizeUserDrawingFontFamily,
  normalizeUserDrawingFontSize,
  redoUserDrawingCommand as redoUserDrawingCommandHistory,
  resolveUserDrawingContextActionsAtPoint,
  resolveUserDrawingDraft,
  resolveUserDrawingEditIntentAtPoint,
  resolveUserDrawingKeyboardAction,
  resolveUserDrawingObjectTreeDispatchActionCommands,
  resolveUserDrawingObjectTreeModel,
  resolveUserDrawingPropertiesIntent,
  resolveUserDrawingPropertiesSurface,
  resolveUserDrawingPropertiesSurfaceCommand,
  serializeUserDrawingStateForLayout,
  undoUserDrawingCommand as undoUserDrawingCommandHistory,
} from './drawings';
import { createUserDrawingId } from './drawings/drawingId';
import { replaceShownDrawings } from './drawings/shownDrawings';
import { withFingerReach } from './drawings/hitTesting';
import { clearUserDrawingInput, isUserDrawingCommandAllowedInViewOnly } from './drawings/viewOnly';
import {
  getSourceMarketSymbol,
  getSourceVenue,
  addMarketDrawings,
  getDrawingKey,
  mergeDrawings,
  normalizeMarketSymbol,
  readLayoutDrawings,
  renewTakenIds,
  takeMarketDrawings,
} from './drawings/marketDrawings';
import { EventEmitter } from './events/EventEmitter';
import { GapDetectionManager } from './GapDetectionManager';
import {
  BUILTIN_INDICATORS,
  getIndicatorById,
  getIndicatorInstanceName,
  getNewIndicatorState,
  resolveSavedIndicatorInputs,
  isJailbreakIndicator,
  jailbreakInputsToInputDefinitions,
} from './indicators/builtinIndicators';
import { withBuiltInContextMenuItems } from './interaction/contextMenuItems';
import { JailbreakIndicatorManager } from './jailbreak/JailbreakIndicatorManager';
import { DEFAULT_LAYOUT_NAME, LAYOUT_ANSWER_LIMIT_MS, LAYOUT_PICK_PASSES } from './layoutDefaults';
import { applyChartOverridesToRenderOptions } from './overrides';
import { PaneManager } from './rendering/PaneManager';
import { DIRTY, RenderScheduler } from './rendering/RenderScheduler';
import { getChartStore, hasChartStore, setMapStoreKey } from './state/chartState';
import { generateIndicatorId, UNLISTED_INDICATOR_ID } from './state/indicatorActions';
import { getTealchartApiLineRenderSnapshot, TealchartApi } from './TealchartApi';
import { TealscriptManager } from './tealscript/TealscriptManager';
import { createTealscriptTimeframeInfo } from './tealscript/timeframeInfo';
import { chartThemeToRenderOptions, mergeChartThemeRenderOptions } from './theme';
import { isLayoutWritePending, readAfterLayoutWrites } from './transformer/layoutWriteOrder';
import { supportsStudyTemplates } from './transformer/saveLoadIntegration';
import { isStoreConflict } from './transformer/storeConflict';
import { createLocalStorageSaveLoadAdapter } from './transformer/storageSaveLoadAdapter';
import { buildTvStudyTemplate, readTvStudyTemplate } from './transformer/studyTemplate';
import {
  Bar,
  ChartOverrides,
  ContextMenuCallback,
  ContextMenuItem,
  ContextMenuRenderContext,
  DEFAULT_RENDER_OPTIONS,
  GapDetectionErrorState,
  GapDetectionEvent,
  IBasicDataFeed,
  LibrarySymbolInfo,
  PeriodParams,
  RenderOptions,
  ResolutionString,
  TealchartWidgetOptions,
  Viewport,
  WidgetEvent,
  WidgetEventCallback,
} from './types';
import { TealchartWidgetUI } from './ui/TealchartWidgetUI';
import { UserDrawingObjectTreePanel } from './ui/UserDrawingObjectTreePanel';
import { UserDrawingPropertiesPanel } from './ui/UserDrawingPropertiesPanel';
import { buildLastTradePriceLine } from './utils/buildLastTradePriceLine';
import { readClockOffsetMs } from './utils/clockOffset';
import { barValuesEqual, dedupeBarsByTime } from './utils/dedupeBars';
import { normalizeDatafeedBar, normalizeDatafeedBars } from './utils/normalizeDatafeedBars';
import { normalizeResolution } from './utils/normalizeResolution';
import { withTimeLimit } from './utils/timeLimit';
import { ChartViewPublisher, hasChartViewPrice, isSameChartView, normalizeChartViewTarget } from './viewport/chartView';
import { captureMarketSwitchPlacement, createLayoutPlacement, followLiveEdge } from './viewport/liveEdge';
import { NO_CHART_VIEW_INSETS } from './viewport/viewFollower';
import { ViewportController } from './viewport/ViewportController';
import { intervalToMs, VIEWPORT_ZOOM_IN_FACTOR, zoomViewportTimeRange } from './viewport/viewScale';

type EventCallback = (...args: unknown[]) => void;

/** Auto-save debounce applied only when the default localStorage adapter is used. */
const DEFAULT_AUTO_SAVE_DELAY_SECONDS = 1;

/** How soon a layout changed elsewhere is tried again while this chart has edits to save or a drawing in hand. */
const CHANGED_LAYOUT_RETRY_MS = 500;

/**
 * Fall back to a localStorage-backed layout adapter (with a short auto-save delay)
 * when no save_load_adapter is supplied and persistence is not opted out. Returns
 * a shallow clone so the caller's options object is never mutated.
 */
export function resolveDefaultLayoutPersistence(options: TealchartWidgetOptions): TealchartWidgetOptions {
  if (options.save_load_adapter || options.disable_default_layout_persistence) return options;
  const defaultAdapter = createLocalStorageSaveLoadAdapter(
    options.storagePrefix ? { namespace: `${options.storagePrefix}:layouts` } : undefined,
  );
  if (!defaultAdapter) return options;
  return {
    ...options,
    save_load_adapter: defaultAdapter,
    auto_save_delay: options.auto_save_delay ?? DEFAULT_AUTO_SAVE_DELAY_SECONDS,
  };
}

/** Below this viewport width the web chart is on a phone. */
export const PHONE_VIEWPORT_MAX_WIDTH = 640;

/**
 * A phone-width page starts with the drawing rail collapsed, as native always
 * does (`NATIVE_CHART_UI_DEFAULTS`); a stored preference still wins.
 */
export function resolveWebChartUiDefaults(
  view: Pick<Window, 'innerWidth'> | null | undefined,
): Partial<ChartUiPreferences> | undefined {
  const width = view?.innerWidth ?? 0;
  return width > 0 && width < PHONE_VIEWPORT_MAX_WIDTH ? { leftToolRailCollapsed: true } : undefined;
}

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

const getResolveSymbolName = (
  symbolInfo: (LibrarySymbolInfo & { symbol?: string }) | null,
  fallbackSymbol: string,
  initialResolveSymbol: string,
): string | null => {
  return (
    getSymbolInfoValue(symbolInfo, 'full_name') ??
    getSymbolInfoValue(symbolInfo, 'ticker') ??
    getSymbolInfoValue(symbolInfo, 'name') ??
    (isNonEmptyString(fallbackSymbol) ? fallbackSymbol : null) ??
    (isNonEmptyString(initialResolveSymbol) ? initialResolveSymbol : null)
  );
};

type DataLoadReason = 'initial' | 'symbol' | 'interval' | 'reset';

/** A text drawing just placed, whose undo step its first text edit joins. */
interface TextPlacement {
  drawingId: string;
  transactionKey: string;
  /** False during the placement's own event, when the label is not yet waiting for text. */
  editorOpened: boolean;
}

interface MarketRequest {
  readonly generation: number;
  readonly symbol: string;
  readonly marketSymbol: string;
  readonly resolution: ResolutionString;
  readonly source: string | undefined;
}

/** The widget each retained chart store belongs to now. */
const chartStoreOwners = new WeakMap<ChartStore, TealchartWidget>();

/**
 * Main widget class (equivalent to TradingView's IChartingLibraryWidget)
 */
export class TealchartWidget implements ITealchartWebWidget {
  private static _nextWidgetId = 0;

  private _container: HTMLElement;
  private _options: TealchartWidgetOptions;
  private _datafeed: IBasicDataFeed;
  /** Bar reads and subscriptions; builds resolutions the datafeed lacks (TEAL-850). */
  private _barSource: ResolutionResampler;
  private _chartApi: TealchartApi;
  private _eventEmitter: EventEmitter;
  private _ui: TealchartWidgetUI | null = null;

  // Chart key for per-chart state persistence
  private _chartKey: string;

  // Chart state
  private _symbol: string;
  private _initialResolveSymbol: string;
  /**
   * The symbol the chart was last asked for, exchange prefix included. It names the
   * market (`_currentMarketKey`), and `_symbolInfo` is reused only when it resolved
   * for it: after a failed BTC -> ETH resolve, a retry must not load BTC as ETH.
   */
  private _requestedSymbol: string;
  private _symbolInfoMarket: string | null = null;
  private _symbolInfoSource: string | undefined;
  /** Qualified markets for bare requests, taken from the feed's source or symbol metadata. */
  private _resolvedSymbolNames = new Map<string, string>();
  /** The user panned or zoomed an empty chart with a retained viewport. */
  private _placedEmptyViewport = false;
  private _interval: ResolutionString;
  private _symbolInfo: LibrarySymbolInfo | null = null;
  private _bars: Bar[] = [];
  private _viewport: Viewport | null = null;
  private readonly _viewPublisher = new ChartViewPublisher((change) => this._chartApi.emitViewChanged(change));
  /** Nobody listens to most charts, so those do no work for it per frame. */
  private _reportsView = false;
  /** `_viewport` as last reported: another object there is a program change still to report. */
  private _reportedViewport: Viewport | null = null;
  private _isReady = false;
  private _readyCallbacks: Array<() => void> = [];

  // Render options derived from overrides
  private _renderOptions: Partial<RenderOptions> = {};
  /** What the market decides, kept apart so that rebuilding the options for a layout or theme never drops it. */
  private _resolvedRenderMetadata: Partial<
    Pick<RenderOptions, 'exchange' | 'pricePrecision' | 'resolutionString' | 'symbol'>
  > = {};

  // Context menu
  private _contextMenuCallback: ContextMenuCallback | null = null;
  /** The chart's own rows in the chart menu, in display order. Add a row by adding a provider. */
  private readonly _builtInContextMenuItems: BuiltInContextMenuItemProvider[] = [() => this._volumeContextMenuItem()];
  private _contextMenuRenderer: ((context: ContextMenuRenderContext) => HTMLElement | null) | null = null;
  private _contextMenuCloseHandler: (() => void) | null = null;
  private _userDrawingObjectTreePanel: UserDrawingObjectTreePanel | null = null;
  private _userDrawingPropertiesPanel: UserDrawingPropertiesPanel | null = null;
  private _userDrawingPropertiesPanelDrawingId: string | undefined;

  // Keyboard shortcuts
  private _shortcuts: Map<string, (e: KeyboardEvent) => void> = new Map();

  // Subscription tracking
  private readonly _widgetId = ++TealchartWidget._nextWidgetId;
  private _barSubscriptionGeneration = 0;
  private _barSubscriptionGuid: string | null = null;
  private _barGapRepair: {
    guid: string;
    firstLiveTime: number;
    target: number;
    historyTime: number;
    failures: number;
    inFlight: boolean;
    timer?: ReturnType<typeof setTimeout>;
  } | null = null;

  // Historical data loading
  private _isLoadingMoreBars = false;
  private _hasQueuedLeftHistoryBackfill = false;
  // Left pages launched; lets a continuation tell whether it requested another.
  private _leftHistoryRequestSeq = 0;
  // Paging back for indicator warm-up: studies get the bars once, when it ends.
  private _warmupBackfillPending = false;
  private _queuedLeftHistoryBackfillHint: HistoryBackfillRequestHint | undefined;
  private _hasMoreHistoricalData = true;

  // Loading state for timeframe changes
  private _isLoadingBars = false;
  private _loadFailure: ChartLoadFailureReason | null = null;
  /** A first live bar into empty history arrived while a load was in flight (TEAL-847). */
  private _liveBarPlacementOwed = false;
  /** `_bars` began with a live bar into empty history, so an empty page does not replace them. */
  private _barsAreLiveOnly = false;
  // The market `_bars` were loaded for. The fade means "these candles are not
  // the market you asked for", not "a request is in flight" — cached history
  // for the requested market is real data and must render at full strength.
  private _barsMarketKey: string | null = null;
  private _barsSource: string | undefined;
  /** The interval of the bars that framed the viewport (AGT-416). */
  private _barsInterval: ResolutionString | null = null;
  /** Keep the bucket alignment with the displayed bars during market switches. */
  private _resampledBarCloseTime: ((barOpenMs: number) => number) | undefined;
  private _wasLoadingBars = false;
  /** The value `_symbol` had when `_symbolInfo` was resolved. `ChartWidgetCore`
   *  carries the same field for the same reason: it is the only exact way to ask
   *  "does the resolved market still belong to the requested symbol?". Comparing the
   *  two STRINGS cannot do it — `_symbol` comes from `getCleanSymbol`, which returns
   *  `parts[1]`, so a three-part symbol (`hyperliquid:xyz:NQ`) yields the MIDDLE
   *  segment while the ticker's own clean form is the last one. They differ for a
   *  market that never changed, and no amount of normalising reconciles that. */
  private _symbolInfoSymbol: string | null = null;
  private _loadBarsRequestId = 0;
  private _resolveSymbolRequestId = 0;
  private _initialLayoutLoaded = false;
  /** True until a storage that answers later has said which layout was open. */
  private _awaitsCurrentLayout = false;
  private _initialLayoutRequest:
    | { layoutId: string | number; generation: number; marketSymbol: string; ownerMarket: string }
    | undefined;
  private _layoutSelectionRequestId = 0;
  /** Counts changes of which layout the chart holds, so a save begun before one cannot undo it. */
  private _layoutSelectionRevision = 0;
  /** Counts unsaved edits, so a finished save clears only the ones it wrote. */
  private _layoutEditRevision = 0;
  private _layoutSelectionPending = false;
  private _disposed = false;

  // Tealscript indicator support
  private _tealScriptManager: TealscriptManager | null = null;
  private _plots: PlotOutput[] = [];
  private _drawings: DrawingOutput[] = [];
  private _userDrawingState: UserDrawingState;
  /** Other markets' drawings. Preferences are not per market: they stay in `_userDrawingState`. */
  private _marketDrawings = new Map<string, UserDrawing[]>();
  /** Drawings present before the startup layout loads. Any others were added by the user meanwhile. */
  private _startupDrawingKeys = new Set<string>();
  private _userDrawingHistory: UserDrawingCommandHistory = createUserDrawingCommandHistory();
  private _userDrawingClipboard: UserDrawingClipboard | null = null;
  private _userDrawingEditDrag: UserDrawingEditDrag | null = null;
  private _userDrawingEditDragTransactionKey = 'edit-drag';
  private _userDrawingEditDragTransactionCounter = 0;
  private _userDrawingPlacementCounter = 0;
  private _textPlacement: TextPlacement | null = null;
  private _sharedSession: SharedDrawingSession | null = null;
  /** The layout whose stored copy is newer than what this chart holds. */
  private _layoutConflict: string | null = null;
  private _stopListeningToStore?: () => void;
  /** The newest change reported; the answer to an older one is not taken in any more. */
  private _changedElsewhere: ChangedLayout | null = null;
  private _changedElsewhereTimer: ReturnType<typeof setTimeout> | null = null;
  /** Drawings are shown but take no input, and every command that would change one is refused. */
  private _userDrawingsViewOnly = false;
  private _textPlacementPressed = false;
  private _userDrawingDuplicateEditDragEnabled = false;
  private _userDrawingTextMeasureCtx: CanvasRenderingContext2D | null = null;

  // Jailbreak (canvas-drawing) indicator support
  private _jailbreakManager: JailbreakIndicatorManager | null = null;
  // Set of indicator instance IDs that are jailbreak indicators (for routing toggle/remove/settings)
  private _jailbreakInstanceIds = new Set<string>();

  // Nanostores for imperative state access
  private _chartStore: ChartStore | null = null;
  /** The newest bar time `_viewport` was last carried to by `_followLiveEdge`. */
  private _liveEdgeBarTime: number | undefined;

  // Unified viewport controller for all panes (main + indicator)
  private _viewportController = new ViewportController();

  // Map from indicator instance ID to study ID (used for persistence tracking)
  private _indicatorStudyMap = new Map<string, string>();
  // Reverse map from study ID to indicator instance ID
  private _studyInstanceMap = new Map<string, string>();
  private _indicatorRestoreGeneration = 0;

  // Pane management for non-overlay indicators
  private _paneManager: PaneManager;
  private _stopReportingIndicators: () => void;
  /** The indicators of a loaded layout whose numbered panes this chart cannot read yet. */
  private _unreadLayoutPanes: readonly IndicatorPlace[] | null = null;
  /** When each indicator added in this chart was asked for. No two have the same time. */
  private _indicatorAddTimes = new Map<string, number>();
  /** Saved indicators whose script is still loading, each with its latest start. */
  private _indicatorStarts = new Map<string, object>();
  // Map from study ID to indicator config (for pane lookup)
  private _indicatorConfigMap = new Map<string, BuiltinIndicator>();
  private _indicatorDeclarationMap = new Map<string, IndicatorDeclarationMetadata>();
  private _customTealscriptIndicators: BuiltinIndicator[];
  /** The host has given its own indicators, if only an empty list. */
  /** The host said that its list is complete, so an indicator it lacks never comes. */
  private _hasAllHostIndicators: boolean;
  private _customIndicatorEditor?: CustomIndicatorEditorActions;
  // Auto-save timer ID
  private _autoSaveTimer: ReturnType<typeof setTimeout> | null = null;
  /** The layout save still running. Resolves false when it failed. */
  private _layoutSave: Promise<boolean> | null = null;
  /** The new layout being created for this selection. `first` when autosave makes it, not a Save As. */
  private _layoutCreation: {
    selection: number;
    first: boolean;
    startedAt: number;
    answered?: Promise<unknown>;
  } | null = null;
  /** Names still being written, by layout, so that a save queued behind one does not put the old name back. */
  private _layoutRenames = new Map<string, string>();
  private _lastRename = 0;
  /** By layout, the newest rename that has reached the chart. */
  private readonly _shownRenames = new Map<string, number>();
  /** The newest edit known to be stored, and in which layout. */
  private _savedLayoutEdit: { layoutId: string; edit: number } | null = null;
  /** `_layoutEditRevision` when the layout on the chart was deleted: what it still shows was thrown away. */
  private _deletedLayoutEdit: number | null = null;
  // Throttled crosshair emission (50ms matches the chart session's crosshair throttle)
  private _lastCrossHairEmit = 0;
  private _crossHairEmitThrottleMs = 50;

  // Gap detection for automatic bar recovery
  private _gapDetectionManager: GapDetectionManager | null = null;
  private _gapDetectionError: GapDetectionErrorState | null = null;
  private _gapDetectionErrorCallback: ((error: GapDetectionErrorState | null) => void) | null = null;

  // Supported resolutions from datafeed config (for filtering timeframe selector)
  private _supportedResolutions: ResolutionString[] | null = null;

  // Track if interval was explicitly provided (for controlled vs uncontrolled behavior)
  private _intervalWasProvided: boolean;

  // Resize observer for container auto-sizing
  private _resizeObserver: ResizeObserver | null = null;
  private _lastContainerWidth = 0;
  private _lastContainerHeight = 0;

  // Debug logger for this chart instance (null if disabled)
  private _logger: TealchartLogger | null = null;

  // ============================================================================
  // Unified Render Scheduler (dirty bitmask + single RAF)
  // ============================================================================
  // All state updates call _scheduler.markDirty(DIRTY.XXX) with the appropriate flag.
  // Multiple calls within the same frame coalesce into one RAF callback.
  // The _render(dirty) method pushes only what changed to ChartCore, then calls paint().
  private _scheduler = new RenderScheduler((dirty) => this._render(dirty));

  private _setRenderOptions(options: Partial<RenderOptions>): void {
    this._renderOptions = {
      ...options,
      ...this._resolvedRenderMetadata,
    };
  }

  private _mergeRenderOptions(options: Partial<RenderOptions>): void {
    this._setRenderOptions({
      ...this._renderOptions,
      ...options,
    });
  }

  private _setResolvedRenderMetadata(symbolInfo: LibrarySymbolInfo): void {
    this._resolvedRenderMetadata = {
      symbol: this._symbol,
      resolutionString: this._interval,
      exchange: ((symbolInfo as any).exchange || '').toLowerCase(),
      // pricescale 100 is a price step of 0.01, 100000 one of 0.00001.
      ...(symbolInfo.pricescale && symbolInfo.pricescale > 0 ? { pricePrecision: 1 / symbolInfo.pricescale } : {}),
    };
    this._setRenderOptions(this._renderOptions);
  }

  constructor(container: HTMLElement, options: TealchartWidgetOptions) {
    this._container = container;
    this._options = resolveDefaultLayoutPersistence(options);
    this._customTealscriptIndicators = this._normalizeCustomTealscriptIndicators(options.customTealscriptIndicators);
    this._hasAllHostIndicators = options.customTealscriptIndicatorsComplete ?? false;
    this._datafeed = options.datafeed;
    this._barSource = new ResolutionResampler(options.datafeed, () => this._nativeResolutions());
    this._viewportController.setMainPaneCoverSource(() => this._ui?.getMainPaneCover() ?? null);
    if (options.keepNewestCandleClearOfPriceAxis) {
      this._viewportController.setClearShareSource(() => this._ui?.getPriceAxisClearShare());
    }
    this._symbol = getCleanSymbol(options.symbol) ?? '';
    this._initialResolveSymbol = options.symbol;
    this._requestedSymbol = options.symbol;
    const sourceMarket = getSourceMarketSymbol(this._requestedSymbol, this._datafeed.getSourceIdentity?.());
    if (sourceMarket) this._resolvedSymbolNames.set(this._requestedSymbol, sourceMarket);

    const providedInterval = normalizeResolution(options.interval, '');
    // Track if interval was explicitly provided (for controlled vs uncontrolled behavior)
    this._intervalWasProvided = providedInterval !== '';

    // Generate chart key for per-chart state persistence
    // Use provided chartKey, or derive from account/panelId, or generate unique ID
    this._chartKey = options.chartKey || `chart_${options.account || ''}_${Date.now()}_${this._widgetId}`;

    // Did a prior widget with this chartKey already create a store? If so, its
    // persisted interval should be restored when no explicit interval is given.
    const hadPersistedStore = hasChartStore(this._chartKey);

    // Initialize Nanostores for this chart (in-memory settings, layout ID from localStorage)
    this._chartStore = getChartStore(this._chartKey, {
      defaultUiPreferences: resolveWebChartUiDefaults(container.ownerDocument?.defaultView),
      storagePrefix: options.storagePrefix,
      ...(options.settingsStorage && {
        currentLayoutStorage: options.settingsStorage,
        uiPreferencesStorage: options.settingsStorage,
      }),
    });
    this._waitForCurrentLayout();
    chartStoreOwners.set(this._chartStore, this);
    const retainedSettings = this._chartStore.settings.get();
    let retainedDrawingState = retainedSettings.userDrawingState;
    if (hadPersistedStore) {
      const named = this._nameLayoutPanes(retainedSettings);
      this._chartStore.settings.setKey('indicators', named.indicators);
      this._marketDrawings = readLayoutDrawings(named);
      retainedDrawingState = createUserDrawingState({
        ...retainedDrawingState,
        drawings: this._takeMarketDrawings(),
      });
    }

    // Interval resolution: explicit option wins; otherwise restore the interval
    // a prior widget persisted for this chartKey; otherwise default to '60' (1h).
    // Settings store is in-memory only — layout from adapter may override later.
    if (this._intervalWasProvided) {
      this._interval = providedInterval;
    } else if (hadPersistedStore) {
      this._interval = normalizeResolution(this._chartStore.settings.get().interval, '60');
    } else {
      this._interval = '60' as ResolutionString;
    }
    // Sync the resolved interval back to the in-memory store
    this._chartStore.settings.setKey('interval', this._interval);

    // Initialize pane manager for multi-pane indicator support
    this._paneManager = new PaneManager();

    // Initialize debug logger (skip if disabled for performance profiling)
    if (!options.disableDebugOverlay) {
      this._logger = new TealchartLogger({
        consoleOutput: options.debugLoggingEnabled === true,
        consolePrefix: `[Tealchart:${this._chartKey}]`,
      });
      this._logger.info(LogCategory.Widget, 'Widget initializing', {
        chartKey: this._chartKey,
        symbol: this._symbol,
        interval: this._interval,
      });
    }

    this._eventEmitter = new EventEmitter();
    this._chartApi = new TealchartApi(this._requestedSymbol, this._interval, options.account);
    const { settings } = this._chartStore;
    this._chartApi.indicatorReporter.setSource(() => settings.get().indicators);
    let indicators = settings.get().indicators;
    this._stopReportingIndicators = settings.listen((next) => {
      if (next.indicators === indicators) return;
      indicators = next.indicators;
      this._chartApi.indicatorReporter.handleChange();
    });
    this._chartApi.setViewController({
      getView: () => this._getView(),
      setView: (target) => this._setView(target),
      getInsets: () => this._ui?.getViewInsets() ?? NO_CHART_VIEW_INSETS,
      isUserMoving: () => this._isUserMovingView(),
      placeView: (target) => this._placeView(target),
      releasePrice: () => this._releaseHeldPrice(),
      onListenersChange: (active) => {
        if (active && !this._reportsView) {
          this._reportedViewport = this._viewport;
          this._viewPublisher.startFrom(this._getView());
        }
        this._reportsView = active;
      },
    });
    this._chartApi.setAnalysisContextReader(() => {
      if (this._disposed) return { status: 'unavailable', reason: 'disposed' };
      if (this._isLoadingBars) return { status: 'unavailable', reason: 'loading' };
      if (!this._bars.length) return { status: 'unavailable', reason: 'no-data' };
      if (
        !this._barsAreForRequestedMarket() ||
        getCleanSymbol(this._chartApi.symbol()) !== this._symbol ||
        this._chartApi.resolution() !== this._interval
      )
        return { status: 'unavailable', reason: 'stale-market' };
      return {
        status: 'ready',
        context: {
          bars: this._bars,
          symbol: this._symbol,
          interval: this._interval,
          contextRevision: this._resolveSymbolRequestId + this._loadBarsRequestId,
          visibleRange: this._viewport ? { from: this._viewport.startTime, to: this._viewport.endTime } : undefined,
        },
      };
    });
    this._setRenderOptions(mergeChartThemeRenderOptions(options.theme, options.renderOptions));
    this._userDrawingState = createUserDrawingState(options.userDrawingState ?? retainedDrawingState);
    this._storeMarketDrawings(this._userDrawingState);
    const startupDrawings = [this._userDrawingState.drawings, ...this._marketDrawings.values()].flat();
    this._startupDrawingKeys = new Set(startupDrawings.map(getDrawingKey));

    // Apply initial overrides if provided
    if (options.overrides) {
      this.applyOverrides(options.overrides);
    }

    this._stopListeningToStore = this._options.save_load_adapter?.onChartChanged?.((change) =>
      this._handleLayoutChangedElsewhere(change),
    );

    // Set up chart API callbacks
    this._chartApi.setOnSymbolChange((symbol) => this._handleSymbolChange(symbol));
    this._chartApi.setOnIntervalChange((interval) => this._handleIntervalChange(interval));
    this._chartApi.setOnResetData(() => this._handleResetData());
    this._chartApi.setOnSavedIndicatorsAdd((indicators) => {
      const known = indicators.filter(({ builtinId }) => this._getIndicatorById(builtinId));
      const added = this._assignPanes(known);
      this._saveIndicators([...this._chartStore!.settings.get().indicators, ...added]);
      for (const instance of added) this._startRuntimeIndicator(instance);
      this._scheduler.markDirty(DIRTY.FULL);
    });
    this._chartApi.setOnBuiltinIndicatorAdd((indicatorId) => {
      const indicator = getIndicatorById(indicatorId);
      if (!indicator || isJailbreakIndicator(indicator)) throw new Error('Unsupported built-in Tealscript indicator.');
      return this._handleAddIndicator(indicator);
    });
    this._chartApi.setStudyTemplateHandler({
      create: (templateOptions) => this._createStudyTemplate(templateOptions),
      apply: (template) => {
        this._applyStudyTemplate(template);
      },
    });

    // Subscribe to order/position line changes to trigger re-renders
    this._chartApi.setOnLinesChanged(() => {
      this._scheduler.markDirty(DIRTY.LINES);
    });

    // Initialize Tealscript manager if worker factory is provided
    if (options.createTealscriptWorker) {
      this._tealScriptManager = new TealscriptManager({
        createWorker: options.createTealscriptWorker,
        onScriptRemoved: (scriptId) => this._handleRemoveIndicator(scriptId),
        onPlotsUpdated: (plots) => {
          if (isTealchartPlotDebugEnabled()) {
            console.info('[tealchart:plots] widget onPlotsUpdated', {
              plotCount: plots.length,
              bars: this._bars.length,
              plots: summarizePlotsForDebug(plots),
            });
          }
          this._plots = plots;
          this._scheduler.markDirty(DIRTY.PLOTS);
        },
        onDrawingsUpdated: (drawings) => {
          this._drawings = drawings;
          this._scheduler.markDirty(DIRTY.DRAWINGS);
        },
        onError: (scriptId, error) => {
          this._logger?.error(LogCategory.Indicators, `Tealscript error in ${scriptId}`, error);
          // Isolate the consumer callback from the widget's error path.
          try {
            this._options.onTealscriptError?.(scriptId, error);
          } catch (cbErr) {
            this._logger?.error(LogCategory.Indicators, `onTealscriptError callback threw for ${scriptId}`, cbErr);
          }
        },
        onExecution: (summary) => {
          try {
            this._options.onTealscriptExecution?.(summary);
          } catch (cbErr) {
            this._logger?.error(LogCategory.Indicators, `onTealscriptExecution callback threw`, cbErr);
          }
        },
        onInputsDiscovered: (scriptId, inputDefs) => this._fillDefaultInputs(scriptId, inputDefs),
        onDeclarationDiscovered: (scriptId, declaration) => {
          this._indicatorDeclarationMap.set(scriptId, declaration);
          this._scheduler.markDirty(DIRTY.PLOTS);
          this._syncIndicatorHistoryWarmup();
        },
        getRuntimeOptions: () => this._getTealscriptRuntimeOptions(options),
        getLibraries: options.getTealscriptLibraries,
        resolveRequestData: options.resolveTealscriptRequestData,
      });

      // Set up study creation callback
      this._chartApi.setOnStudyCreate(async (request) => {
        if (!this._tealScriptManager) return false;
        try {
          // `name` carries either Tealscript source or a built-in id, and the
          // registry has resolved ids for a while - only this call site still
          // assumed source, so ids compiled as literal code and plotted nothing.
          // The native host already resolves them; this is that same lookup.
          const definition = this._getIndicatorForStudyRequest(request.name);
          const code = definition?.code || request.name;
          if (isTealchartIndicatorAuditEnabled()) {
            console.info('[tealchart:indicator-audit] study create requested', {
              studyId: request.studyId,
              requestName: request.name,
              displayName: request.displayName,
              resolvedDefinitionId: definition?.id ?? null,
              resolvedDefinitionName: definition?.name ?? null,
              category: definition?.category ?? null,
              forceOverlay: request.forceOverlay,
              inputKeys: Object.keys(request.inputs ?? {}),
              codeLength: code.length,
              codePreview: code.slice(0, 120),
              barCount: this._bars.length,
            });
          }
          // The single place a Tealscript study claims a pane. Callers that go
          // on to await createStudy must not add one too, or every non-overlay
          // indicator lands in two panes. Before the script loads, so that the
          // order of the panes is that of the calls and not of the loading.
          this._paneManager.addIndicator({
            indicatorId: request.studyId,
            overlay: request.forceOverlay,
            yAxisRange: definition?.yAxisRange,
            paneId: request.options?.paneId,
          });
          await this._tealScriptManager.addScript(request.studyId, code, request.inputs);
          this._indicatorConfigMap.set(request.studyId, {
            id: request.studyId,
            name: request.displayName,
            category: definition?.category ?? 'other',
            overlay: request.forceOverlay,
            code,
            yAxisRange: definition?.yAxisRange,
          });
          // Push current bars to the new script
          if (this._bars.length > 0) {
            this._tealScriptManager.setBars(this._bars);
          }
          this._scheduler.markDirty(DIRTY.FULL);
          if (isTealchartIndicatorAuditEnabled()) {
            console.info('[tealchart:indicator-audit] study create succeeded', {
              studyId: request.studyId,
              displayName: request.displayName,
              resolvedDefinitionId: definition?.id ?? null,
              panes: this._paneManager.getPanes().map((pane) => ({
                id: pane.id,
                type: pane.type,
                indicatorIds: pane.indicatorIds,
                heightRatio: pane.heightRatio,
              })),
            });
          }
          return true;
        } catch (error) {
          if (isTealchartIndicatorAuditEnabled()) {
            console.error('[tealchart:indicator-audit] study create failed', {
              studyId: request.studyId,
              requestName: request.name,
              displayName: request.displayName,
              error,
            });
          }
          this._logger?.error(LogCategory.Indicators, `Failed to create study ${request.studyId}`, error);
          this._paneManager.removeIndicator(request.studyId);
          this._scheduler.markDirty(DIRTY.FULL);
          return false;
        }
      });

      // A worker on the page's own thread answers before the study it is for can be looked up.
      this._chartApi.setOnStudyAdded((studyId) => {
        try {
          this._fillDefaultInputs(studyId, this._tealScriptManager?.getInputDefinitions(studyId) ?? []);
        } catch (error) {
          // The study is there and runs: its caller still has to map it, hide it or save it.
          this._logger?.error(LogCategory.Indicators, `Failed to fill default inputs of ${studyId}`, error);
        }
      });

      // Set up study removal callback
      this._chartApi.setOnStudyRemove((studyId) => {
        if (this._tealScriptManager) {
          this._tealScriptManager.removeScript(studyId);
        }
        this._indicatorConfigMap.delete(studyId);
        this._indicatorDeclarationMap.delete(studyId);
        this._paneManager.removeIndicator(studyId);
        this._scheduler.markDirty(DIRTY.FULL);
      });
    }

    // Initialize JailbreakIndicatorManager if factories are provided
    if (options.jailbreakIndicatorFactories && Object.keys(options.jailbreakIndicatorFactories).length > 0) {
      this._jailbreakManager = new JailbreakIndicatorManager();
      // Indicator data that arrives between frames (order-flow websocket
      // frames on a quiet market) repaints the main canvas only.
      this._jailbreakManager.setRepaintHandler(() => {
        if (!this._disposed) this._scheduler.markDirty(DIRTY.REPAINT);
      });
    }

    // Set up keyboard event listeners
    this._setupKeyboardListeners();

    // Set up resize observer for autosize mode
    if (options.autosize || options.fullscreen) {
      const target = options.fullscreen ? document.documentElement : container;
      this._resizeObserver = new ResizeObserver(() => {
        const { width, height } = this._getContainerSize();
        if (width !== this._lastContainerWidth || height !== this._lastContainerHeight) {
          this._lastContainerWidth = width;
          this._lastContainerHeight = height;
          if (this._ui) {
            this._ui.resize(width, height);
            this._keepNewestCandleClear();
            this._refitUnderTopBar();
          }
        }
      });
      this._resizeObserver.observe(target);
    }

    // Initialize gap detection manager (enabled by default)
    if (options.gapDetection?.enabled !== false) {
      this._gapDetectionManager = new GapDetectionManager(
        (event) => this._handleRecoveryNeeded(event),
        options.gapDetection,
      );
      // Pass logger to gap detection manager
      this._gapDetectionManager.setLogger(this._logger);
      // Wire up error state change callback
      this._gapDetectionManager.setOnErrorStateChange((error) => {
        this._gapDetectionError = error;
        // Notify UI if callback is set
        if (this._gapDetectionErrorCallback) {
          this._gapDetectionErrorCallback(error);
        }
      });
    }

    // Create UI synchronously so the canvas exists immediately.
    // Without this, there's a blank gap between remove() and first bars arriving
    // because _ensureUI() was deferred until first _render() call.
    // This prevents blank canvas on HMR, theme switch, or any widget recreation.
    this._ensureUI();
    this._chartApi.onPeerCursorsChange(() => this._ui?.setPeerCursors(this._chartApi.getPeerCursorTracks()));

    // Initialize (async: onReady → resolveSymbol → loadBars)
    this._initialize();
  }

  // ============================================================================
  // Initialization
  // ============================================================================

  private _initialize(): void {
    // The config filters the timeframe selector and tells the resampler which
    // resolutions are native (TEAL-850), but the first bar load still runs in
    // parallel rather than queueing behind this callback: a symbol's own list wins,
    // and a late config reloads only a load it changes. A datafeed's onReady is
    // typically a setTimeout(0) returning a literal, and that hop cost 0.7-1.1s
    // on a mobile warm start, where the main thread is saturated by account
    // restore at exactly the moment the chart mounts.
    this._datafeed.onReady((config) => {
      if (this._disposed) return;
      const wasResampled = this._barSource.isResampled(this._interval);
      this._supportedResolutions = config.supported_resolutions ?? null;
      this._ui?.setSupportedResolutions(resolveOfferedResolutions(this._nativeResolutions()));
      if (this._symbolInfoIsRequested() && this._barSource.isResampled(this._interval) !== wasResampled) this._loadBars();
    });

    ++this._resolveSymbolRequestId;
    const source = this._datafeed.getSourceIdentity?.();
    const sourceMarket = getSourceMarketSymbol(this._requestedSymbol, source);
    if (sourceMarket) this._adoptMarketSymbol(sourceMarket);
    const request = this._captureMarketRequest(source);
    this._paintCachedBars();
    this._resolveAndLoad(this._initialResolveSymbol, request, 'initial');
  }

  private _resolveAndLoad(symbolToResolve: string, request: MarketRequest, reason: DataLoadReason): void {
    if (!this._acceptMarketRequest(request)) return;
    this._datafeed.resolveSymbol(
      symbolToResolve,
      (symbolInfo) => {
        if (!this._acceptMarketRequest(request)) return;
        this._symbolInfo = symbolInfo;
        this._symbolInfoSymbol = getCleanSymbol(request.symbol) ?? '';
        const marketSymbol = this._adoptResolvedSymbolInfo(symbolInfo, request);
        const resolvedRequest = { ...request, marketSymbol };
        if (!this._acceptMarketRequest(resolvedRequest)) return;
        this._chartApi.setSymbolInfo(symbolInfo);
        this._setResolvedRenderMetadata(symbolInfo);
        this._ui?.setRenderOptions(this._renderOptions);
        this._ui?.setSupportedResolutions(resolveOfferedResolutions(this._nativeResolutions()));
        if (!this._isReady && !this._barsAreForRequestedMarket()) this._paintCachedBars();
        // Start loading bars immediately (don't wait for layout)
        if (!this._acceptMarketRequest(resolvedRequest)) return;
        this._loadBars(reason === 'reset');
        // Load active layout from adapter async (races with bar load)
        this._loadLayoutFromAdapter(resolvedRequest);
      },
      (error) => {
        if (!this._acceptMarketRequest(request)) return;
        this._logger?.error(LogCategory.Datafeed, `Failed to resolve symbol (${reason})`, error);
        this._settleFailedLoad('symbolResolutionFailed');
        if (reason !== 'initial') this._restoreSubscriptionAfterFailedReset(reason);
        this._setReady();
      },
    );
  }

  /**
   * Load the active layout from the SaveLoadAdapter on startup.
   * Runs async — races with bar loading. Layout applies when it arrives.
   * If no layoutId stored or adapter unavailable, chart starts with defaults.
   */
  private _loadLayoutFromAdapter(request: MarketRequest): void {
    if (this._initialLayoutLoaded || this._layoutSelectionPending || this._awaitsCurrentLayout) return;
    const adapter = this._options.save_load_adapter;
    const layoutStore = this._chartStore?.currentLayout;
    if (!adapter || !layoutStore || !this._isCurrentLayoutMarket(request)) return;

    const { layoutId } = layoutStore.get();
    if (!layoutId) {
      this._initialLayoutLoaded = true;
      return;
    }
    const previous = this._initialLayoutRequest;
    if (
      previous?.layoutId === layoutId &&
      previous.generation === request.generation &&
      previous.marketSymbol === request.marketSymbol
    )
      return;
    // A retry can reread the same legacy bytes on another venue. Keep their original owner.
    const ownerMarket = previous?.layoutId === layoutId ? previous.ownerMarket : request.marketSymbol;
    const { generation, marketSymbol } = request;
    const layoutRequest = { layoutId, generation, marketSymbol, ownerMarket };
    this._initialLayoutRequest = layoutRequest;
    const isCurrent = () =>
      !this._initialLayoutLoaded &&
      this._initialLayoutRequest === layoutRequest &&
      layoutStore.get().layoutId === layoutId &&
      this._isCurrentLayoutMarket(request);

    import('./transformer').then(({ loadAsTealchart }) => {
      if (!isCurrent()) return;
      const read = async () => {
        for (;;) {
          // A Save As takes the chart when it lands. When it fails, this layout may have been written since.
          for (let saveAs = this._pendingSaveAs(); saveAs && isCurrent(); saveAs = this._pendingSaveAs())
            await withTimeLimit(Promise.resolve(saveAs.answered), saveAs.timeLeft).catch(() => undefined);
          if (!isCurrent()) return null;
          const result = await readAfterLayoutWrites(adapter, layoutId, () => loadAsTealchart(layoutId, adapter));
          if (!isCurrent() || !this._pendingSaveAs()) return result;
        }
      };
      read()
        .then((result) => {
          if (!result || !isCurrent()) return;
          // Letting go of an unreadable layout makes the next save a new one, never a write over it.
          if (result.contentUnavailable) throw new Error(result.warnings.join('; '));
          this._initialLayoutLoaded = true;
          this._layoutSelectionRevision += 1;
          const name = layoutStore.get().layoutName || DEFAULT_LAYOUT_NAME;
          this._handleLoadLayout(result.data, result.warnings, layoutId, name, { coldStart: true, ownerMarket });
          this._ui?.setCurrentLayout(layoutId, name);
        })
        .catch((error) => {
          if (!isCurrent()) return;
          this._initialLayoutLoaded = true;
          this._logger?.warn(LogCategory.Layout, 'Failed to load saved layout, starting fresh', error);
          layoutStore.set({ layoutId: null, layoutName: null });
          this._ui?.setCurrentLayout(null, null);
          if (this._chartStore?.isDirty.get()) this._scheduleAutoSave();
        });
    });
  }

  private _isStartupLayoutOwed(): boolean {
    if (this._initialLayoutLoaded) return false;
    return this._awaitsCurrentLayout || Boolean(this._chartStore?.currentLayout.get().layoutId);
  }

  /** Nothing is loaded or saved before it is known which layout was open, or a save would start a second one. */
  private _waitForCurrentLayout(): void {
    const read = this._chartStore?.currentLayoutRead;
    if (!read) return;
    this._awaitsCurrentLayout = true;
    void read.then(() => {
      this._awaitsCurrentLayout = false;
      if (this._disposed) return;
      const { layoutId, layoutName } = this._chartStore!.currentLayout.get();
      this._ui?.setCurrentLayout(layoutId, layoutName);
      if (this._symbolInfoIsRequested()) this._loadLayoutFromAdapter(this._captureMarketRequest(this._symbolInfoSource));
      if (this._chartStore?.isDirty.get()) this._scheduleAutoSave();
    });
  }

  // Number of bars to request initially - enough to fill viewport with buffer
  private static readonly INITIAL_BAR_COUNT = DEFAULT_HISTORY_BACKFILL_BAR_COUNT;

  /** The symbol's own list when it declares one, else the datafeed config's. */
  private _nativeResolutions(): ResolutionString[] | null {
    const symbolResolutions = this._symbolInfo?.supported_resolutions;
    return symbolResolutions?.length ? symbolResolutions : this._supportedResolutions;
  }

  private _currentMarketKey(): string {
    return `${this._currentMarketSymbol()}\n${this._interval}`;
  }

  private _currentMarketSymbol(): string {
    return this._resolvedSymbolNames.get(this._requestedSymbol) ?? normalizeMarketSymbol(this._requestedSymbol);
  }

  private _captureMarketRequest(source: string | undefined): MarketRequest {
    return {
      generation: this._resolveSymbolRequestId,
      symbol: this._requestedSymbol,
      marketSymbol: this._currentMarketSymbol(),
      resolution: this._interval,
      source,
    };
  }

  private _isCurrentMarketSelection(request: MarketRequest): boolean {
    return (
      !this._disposed &&
      request.generation === this._resolveSymbolRequestId &&
      request.symbol === this._requestedSymbol &&
      request.marketSymbol === this._currentMarketSymbol() &&
      request.resolution === this._interval
    );
  }

  private _isCurrentLayoutMarket(request: MarketRequest): boolean {
    return this._isCurrentMarketSelection(request) && request.source === this._datafeed.getSourceIdentity?.();
  }

  private _acceptMarketRequest(request: MarketRequest): boolean {
    if (!this._isCurrentMarketSelection(request)) return false;
    if (request.source === this._datafeed.getSourceIdentity?.()) return true;
    // The source can rebind before a live listener exists to report the reset.
    this._handleResetData();
    return false;
  }

  /** Whether `_symbolInfo` resolved for the market requested now (TEAL-848). */
  private _symbolInfoIsRequested(): boolean {
    return this._symbolInfoMarket === this._currentMarketSymbol();
  }

  /** Binds resolved metadata to its market before history and subscriptions use it. */
  private _adoptResolvedSymbolInfo(symbolInfo: LibrarySymbolInfo, request: MarketRequest): string {
    const { symbol, source } = request;
    this._symbolInfoSource = source;
    if (symbol.includes(':')) {
      this._symbolInfoMarket = request.marketSymbol;
      return request.marketSymbol;
    }
    const resolved =
      getSourceMarketSymbol(symbol, source) ??
      [symbolInfo.full_name, symbolInfo.ticker, symbolInfo.name].find((name) => name?.includes(':')) ??
      (isNonEmptyString(symbolInfo.exchange) ? `${symbolInfo.exchange}:${symbol}` : null);
    const marketSymbol = resolved ? normalizeMarketSymbol(resolved) : request.marketSymbol;
    this._symbolInfoMarket = marketSymbol;
    this._adoptMarketSymbol(marketSymbol);
    return marketSymbol;
  }

  private _adoptMarketSymbol(resolved: string): void {
    const previousMarket = this._currentMarketSymbol();
    if (resolved === previousMarket) return;
    this._settleUserDrawingText();
    this._resolvedSymbolNames.set(this._requestedSymbol, resolved);
    this._sharedSession?.handleMarketChange(resolved);
    if (previousMarket.includes(':')) {
      this._switchMarketDrawings(previousMarket);
      return;
    }
    // The first venue identity promotes the provisional bare slot, with anything drawn on it.
    if (this._barsMarketKey === `${previousMarket}\n${this._interval}`) this._barsMarketKey = this._currentMarketKey();
    this._runWithOwnDrawings(() => this._claimMarketDrawings());
  }

  private _claimMarketDrawings(): void {
    const stored = this._takeMarketDrawings();
    const early = this._renewTakenIds(this._userDrawingState, [stored, ...this._marketDrawings.values()].flat());
    const state = stored.length > 0 ? { ...early, drawings: mergeDrawings(stored, early.drawings) } : early;
    this._storeMarketDrawings(state);
    this.setUserDrawingState(state, { markLayoutDirty: false, notifyCommand: false, source: 'layout' });
  }

  private _barsAreForRequestedMarket(): boolean {
    return this._bars.length > 0 && this._barsMarketKey === this._currentMarketKey();
  }

  private _displayedInterval(): ResolutionString {
    return (this._bars.length > 0 ? this._barsInterval : null) ?? this._interval;
  }

  private _buildInitialPeriodParams(): PeriodParams {
    const now = Date.now();
    const fromTime = now - TealchartWidget.INITIAL_BAR_COUNT * intervalToMs(this._interval);

    return {
      countBack: TealchartWidget.INITIAL_BAR_COUNT,
      from: Math.floor(fromTime / 1000),
      to: Math.floor(now / 1000),
      firstDataRequest: true,
    };
  }

  /**
   * Paints cached history before the symbol resolves.
   *
   * Loading stays on: these bars are one request behind, and the live response
   * replaces them.
   */
  private _paintCachedBars(): void {
    if (!this._barSource.hasCachedBars()) return;
    const request = this._captureMarketRequest(this._datafeed.getSourceIdentity?.());
    const market = request.marketSymbol;
    const separator = market.indexOf(':');
    const sourceVenue = getSourceVenue(request.source);
    // A feed that reports its source paints only that market. Without one, a bare symbol
    // still previews at once, and the resolved venue then claims those bars.
    if (separator === -1 ? request.source !== undefined : sourceVenue && sourceVenue !== market.slice(0, separator)) {
      return;
    }
    const resampledBarCloseTime = this._barSource.getResampledBarCloseTime(request.resolution);
    const cached = this._barSource.getCachedBars(
      market,
      request.resolution,
      this._buildInitialPeriodParams(),
    );
    if (!this._acceptMarketRequest(request) || !cached?.length) return;

    const normalizedBars = dedupeBarsByTime(normalizeDatafeedBars(cached, request.resolution), 'cache load');
    if (!normalizedBars.length) return;

    this._bars = normalizedBars;
    this._barsAreLiveOnly = false;
    this._barsMarketKey = `${market}\n${request.resolution}`;
    this._barsSource = request.source;
    this._barsInterval = request.resolution;
    this._resampledBarCloseTime = resampledBarCloseTime;
    this._placedEmptyViewport = false;
    this._plots = [];
    this._drawings = [];
    this._viewport = this._viewportController.handleBarsLoaded(normalizedBars, intervalToMs(request.resolution), {
      cachedPreview: true,
    });
    this._liveEdgeBarTime = normalizedBars.at(-1)?.time;
    this._scheduler.markDirty(DIRTY.DATA_LOAD);
    this._tealScriptManager?.setBars(normalizedBars);
  }

  /**
   * @param resubscribeOnError Re-subscribe to bars even if the history load
   * fails. Only the datafeed's cache-reset callback passes this, and only it
   * needs to: see the error handler below.
   */
  private _loadBars(resubscribeOnError = false, repair: typeof this._barGapRepair = null): void {
    if (!repair) this._cancelBarGapRepair();
    else repair.inFlight = true;
    if (!this._symbolInfo || !this._symbolInfoIsRequested()) return;
    const request = this._captureMarketRequest(this._symbolInfoSource);
    const requestId = ++this._loadBarsRequestId;
    const isCurrent = () =>
      requestId === this._loadBarsRequestId &&
      (!repair || (this._barGapRepair === repair && repair.inFlight)) &&
      this._acceptMarketRequest(request);
    // A fresh page is a fresh paging state. Leaving these behind stranded the
    // backfill below: a request in flight from the last page never clears its
    // own flag once its response is discarded as stale, and a market that had
    // run out of history keeps saying so for the market that replaced it.
    this._clearQueuedLeftHistoryBackfill();
    this._isLoadingMoreBars = false;
    this._hasMoreHistoricalData = true;
    if (!repair) {
      this._isLoadingBars = true;
      if (this._loadFailure && this._barsMarketKey !== this._currentMarketKey()) this._loadFailure = null;
    }
    this._scheduler.markDirty(DIRTY.CROSSHAIR); // Re-render to show faded/loading state

    if (!repair) this._warmupBackfillPending = false;
    const now = Date.now();
    const intervalMs = intervalToMs(request.resolution);
    // Gap repair keeps the default page: it merges into bars already trimmed.
    const countBack = repair
      ? TealchartWidget.INITIAL_BAR_COUNT
      : resolveInitialHistoryBarCount({ intervalMs, now, warmupBars: this._indicatorWarmupBars() });

    // Calculate from time: go back countBack bars from now
    const fromTime = now - countBack * intervalMs;

    const periodParams = {
      countBack,
      from: Math.floor(fromTime / 1000), // Convert to seconds
      to: Math.floor(now / 1000),
      firstDataRequest: true,
    };

    const resampledBarCloseTime = this._barSource.getResampledBarCloseTime(request.resolution);
    this._barSource.getBars(
      this._symbolInfo,
      request.resolution,
      periodParams,
      (bars, _meta) => {
        // Normalize on ingest — drop duplicate/out-of-order timestamps so candles
        // don't render as overlapping bodies (feeds occasionally emit dupes).
        const loaded = dedupeBarsByTime(normalizeDatafeedBars(bars, request.resolution), 'history load');
        const history = repair
          ? loaded
          : trimBarsToHistoryAnchor(loaded, intervalMs, this._warmupHistoryStartTime(loaded));
        const historyTime = history.at(-1)?.time ?? 0;
        // An empty page for the market whose live bars are its only bars replaces nothing (TEAL-867).
        const keepsLiveBars =
          !repair &&
          history.length === 0 &&
          this._barsAreLiveOnly &&
          this._barsAreForRequestedMarket() &&
          this._barsSource === request.source;
        // Repair history may lag live candles that arrived while it was in flight.
        const normalizedBars = repair
          ? dedupeBarsByTime([
              ...this._bars,
              ...history,
              ...this._bars.filter((bar) => bar.time >= repair.firstLiveTime),
            ])
          : keepsLiveBars
            ? this._bars
            : history;

        // Atomic data transition: set all state before markDirty so it renders in one frame
        this._bars = normalizedBars;
        this._barsMarketKey = `${request.marketSymbol}\n${request.resolution}`;
        this._barsSource = request.source;
        this._resampledBarCloseTime = resampledBarCloseTime;

        // Clear old plots — they belong to the old symbol/interval.
        // New visual outputs will arrive async via Tealscript callbacks.
        this._plots = [];
        this._drawings = [];

        // Restore viewport from viewScale or calculate default (first load)
        if (keepsLiveBars) {
          if (this._liveBarPlacementOwed || this._viewportController.hasPendingPlacement()) this._placeFirstLiveBar();
        } else if (!repair) {
          this._liveBarPlacementOwed = false;
          this._barsAreLiveOnly = false;
          if (normalizedBars.length > 0) {
            this._barsInterval = request.resolution;
            this._placedEmptyViewport = false;
            const vp = this._viewportController.handleBarsLoaded(normalizedBars, intervalMs);
            this._viewport = vp;
            this._liveEdgeBarTime = normalizedBars.at(-1)?.time;
          }
        }
        // Repair history can run past the live bar; a following view moves with it.
        if (repair) {
          if (history.length > 0) this._barsAreLiveOnly = false;
          this._followLiveEdge();
        }

        this._isLoadingBars = false;
        if (!repair) this._loadFailure = null;
        // Single dirty flag triggers atomic render of viewport + bars + empty plots
        this._scheduler.markDirty(DIRTY.DATA_LOAD);
        if (!isCurrent()) return;
        this._chartApi.emitDataLoaded();
        if (!isCurrent()) return;

        // Notify Tealscript AFTER markDirty. If the worker callback lands before
        // the RAF, the DATA_LOAD render snapshot carries PLOTS/DRAWINGS too and
        // _render preserves those fresh outputs instead of blanking them.
        if (this._tealScriptManager) {
          this._tealScriptManager.setBars(normalizedBars);
        }

        if (repair) this._settleBarGapRepair(repair, historyTime);
        else this._subscribeToBars();
        this._setReady();
        if (!this._acceptMarketRequest(request)) return;

        // Clean up old widget DOM now that we have bars to paint.
        // Old DOM stayed visible to prevent blank flash during widget recreation.
        this._ui?.cleanupStaleSiblings?.();

        // Last, so the subscription is live and `_isLoadingBars` is already
        // down: the page we just loaded is a fixed bar count, but the viewport
        // came back from a view scale measured in bars, and a chart zoomed out
        // past that count shows a range none of its own bars cover.
        this._requestHistoryForViewport();
        if (!repair) this._syncIndicatorHistoryWarmup();
      },
      (error) => {
        this._logger?.error(LogCategory.Datafeed, 'Failed to load bars', error);
        if (repair) {
          this._isLoadingBars = false;
          this._scheduler.markDirty(DIRTY.FULL); // Re-render to hide loading state
        } else {
          this._settleFailedLoad('candleHistoryLoadFailed');
        }
        this._setReady();
        if (!this._acceptMarketRequest(request)) return;

        // Re-subscribe even though the history load failed, but ONLY for the
        // cache-reset caller. `_subscribeToBars` is what calls
        // `unsubscribeBars(oldGuid)` and registers a FRESH
        // `onResetCacheNeededCallback`, and the datafeed's reset is one-shot per
        // subscription: skip it and the old guid keeps `hasResetCache === true`
        // forever, so every later `forceResetCacheCallbacks()` — the host's
        // reconnect path — is a silent no-op for this chart and its kline
        // listener stays bound to the exchange the account reload disposed. A
        // failed load is exactly when that matters.
        //
        // Scoped to that one caller deliberately. The reset callback bails unless
        // its subscription is still the current one, so the symbol and interval
        // are unchanged and `_bars` belongs to the market being re-subscribed.
        // The other callers either null the guid first (so they strand nothing)
        // or would re-subscribe under a CHANGED symbol — and `_handleNewBar` has
        // no market-key guard, so the new symbol's ticks would land on the old
        // symbol's series. Gap repair retains its existing subscription instead.
        if (repair) this._settleBarGapRepair(repair);
        else if (resubscribeOnError) this._subscribeToBars();
      },
      { marketSymbol: request.marketSymbol, isCurrent },
    );
  }

  /**
   * Backfill was only ever asked for by a gesture, so a chart that came back
   * showing more than it had loaded stayed empty on the left until the user
   * touched it. The paging loop already knows how to reach a required start
   * time; it just had to be told the viewport needs one.
   */
  private _requestHistoryForViewport(): void {
    const hint = resolveViewportHistoryBackfillHint({
      earliestBarTime: this._bars[0]?.time,
      hasMoreHistoricalData: this._hasMoreHistoricalData,
      viewport: this._viewport,
    });
    if (!hint) return;

    this._loadMoreBars('left', hint);
  }

  private _subscribeToBars(): void {
    this._cancelBarGapRepair();
    if (!this._symbolInfo || !this._symbolInfoIsRequested()) return;
    const request = this._captureMarketRequest(this._symbolInfoSource);
    if (!this._acceptMarketRequest(request)) return;

    // Unsubscribe from previous subscription
    if (this._barSubscriptionGuid) {
      this._barSource.unsubscribeBars(this._barSubscriptionGuid);
    }

    const generation = ++this._barSubscriptionGeneration;
    this._barSubscriptionGuid = `custom_chart_${this._symbol}_${this._interval}_${this._widgetId}_${generation}`;

    // Configure gap detection with the current interval
    const intervalMs = intervalToMs(this._interval);
    if (this._gapDetectionManager) {
      this._gapDetectionManager.setInterval(intervalMs);
      // Record the last bar time if we have bars
      if (this._bars.length > 0) {
        const lastBar = this._bars[this._bars.length - 1];
        this._gapDetectionManager.recordBar(lastBar.time);
      }
      this._gapDetectionManager.start();
    }

    // Capture guid for stale-check in the callback — if the subscription
    // is replaced before the datafeed fully unsubscribes, late ticks are discarded.
    const subscriptionGuid = this._barSubscriptionGuid;
    const resampledBarCloseTime = this._barSource.getResampledBarCloseTime(request.resolution);

    this._barSource.subscribeBars(
      this._symbolInfo,
      request.resolution,
      (bar) => {
        if (this._disposed || subscriptionGuid !== this._barSubscriptionGuid) {
          return;
        }
        if (this._bars.length === 0) this._resampledBarCloseTime = resampledBarCloseTime;
        this._handleNewBar(normalizeDatafeedBar(bar, request.resolution));
      },
      this._barSubscriptionGuid,
      () => {
        if (this._disposed || subscriptionGuid !== this._barSubscriptionGuid) {
          return;
        }
        const source = this._datafeed.getSourceIdentity?.();
        if (!this._requestedSymbol.includes(':') && source !== undefined && source !== this._symbolInfoSource) {
          this._handleResetData();
          return;
        }
        // Reset cache callback - reload bars, and re-subscribe even if that
        // fails: honouring this callback spends the datafeed's one-shot reset,
        // so only a fresh `subscribeBars` can re-arm it.
        //
        // On the host's reconnect this request IS superseded: the host calls
        // `forceResetCacheCallbacks()` and then `resetData()`, whose
        // `_startDataLoad({reason:'reset'})` bumps `_resolveSymbolRequestId` —
        // which `_loadBars` captures alongside `_loadBarsRequestId` precisely so
        // this request is discarded while the new resolve is still in flight.
        // That is why `_startDataLoad` passes the same flag for
        // `reason === 'reset'`: this call alone does not cover the reconnect.
        this._reportDatafeedRecovery('reset', 'cache-reset');
        this._loadBars(true);
      },
      {
        marketSymbol: request.marketSymbol,
        isCurrent: () => subscriptionGuid === this._barSubscriptionGuid && this._acceptMarketRequest(request),
      },
    );
  }

  private _handleNewBar(bar: Bar): void {
    const historyWasEmpty = this._bars.length === 0;
    const gapEvent = this._bars.length > 0 ? this._gapDetectionManager?.checkBarGap(bar.time) : null;
    const previousBarTime = this._bars.at(-1)?.time ?? 0;

    if (this._bars.length === 0) {
      this._bars.push(bar);
      this._barsAreLiveOnly = true;
      this._barsSource = this._symbolInfoSource;
      this._barsInterval = this._interval;
      this._placedEmptyViewport = false;
    } else {
      const lastBar = this._bars[this._bars.length - 1];
      if (bar.time === lastBar.time) {
        // Skip no-op ticks — an identical bar recomputes indicators and repaints
        // for zero visible change (feeds re-send unchanged bars as heartbeats).
        // Still record it so the gap-detection watchdog stays armed on quiet feeds.
        if (barValuesEqual(bar, lastBar)) {
          this._gapDetectionManager?.recordBar(bar.time);
          this._gapDetectionManager?.resetRetryState();
          return;
        }
        // Update existing bar
        this._bars[this._bars.length - 1] = bar;
      } else if (bar.time > lastBar.time) {
        // New bar
        this._bars.push(bar);
      } else {
        this._gapDetectionManager?.recordBar(lastBar.time);
        this._gapDetectionManager?.resetRetryState();
        return;
      }
    }

    // Record the bar time for gap detection and reset retry state on successful bar
    if (this._gapDetectionManager) {
      this._gapDetectionManager.recordBar(bar.time);
      // Live-feed recovery does not spend the separate history-repair budget.
      this._gapDetectionManager.resetRetryState();
    }

    // Notify Tealscript manager of bar update
    if (this._tealScriptManager) {
      this._tealScriptManager.updateBar(bar);
    }

    // Lightweight real-time update — mutates ChartCore's bar array in place.
    // The DIRTY.BARS mark below drives the single render for this tick.
    this._ui?.updateBar(bar, this._bars);

    if (historyWasEmpty && this._isLoadingBars) this._liveBarPlacementOwed = true;
    if (historyWasEmpty && !this._isLoadingBars && this._barsAreForRequestedMarket()) {
      this._placeFirstLiveBar();
    } else {
      this._followLiveEdge();
    }

    // Single render for this tick: BARS repaints the candle, LINES refreshes
    // the last-trade / order / position lines. The worker's PLOTS callback (if
    // any) coalesces into the same RAF, so indicators repaint here too.
    this._scheduler.markDirty(DIRTY.BARS | DIRTY.LINES);
    if (gapEvent && this._barGapRepair) {
      this._barGapRepair.target = Math.max(this._barGapRepair.target, bar.time - intervalToMs(this._interval));
    }
    // A cache-reset load must settle and re-arm its one-shot subscription.
    // Live ticks still publish while that load owns the history request.
    if (gapEvent && !this._isLoadingBars && !this._barGapRepair && this._barSubscriptionGuid) {
      this._barGapRepair = {
        guid: this._barSubscriptionGuid,
        firstLiveTime: bar.time,
        target: bar.time - intervalToMs(this._interval),
        historyTime: previousBarTime,
        failures: 0,
        inFlight: false,
      };
      this._reportDatafeedRecovery('repair-start', gapEvent.reason);
      this._loadBars(false, this._barGapRepair);
    }
  }

  /**
   * A failed load for another symbol or interval drops the bars on screen (TEAL-848):
   * they are the previous market's, and unfaded they read as the new interval's
   * candles. A failed reset of the same market and source keeps its bars.
   */
  private _settleFailedLoad(reason: ChartLoadFailureReason): void {
    this._isLoadingBars = false;
    this._loadFailure = reason;
    if (this._bars.length === 0) {
      this._barsMarketKey = this._currentMarketKey();
    } else if (!this._barsAreForRequestedMarket() || this._barsSource !== this._datafeed.getSourceIdentity?.()) {
      this._discardStaleMarketBars();
    } else if (this._liveBarPlacementOwed) {
      // Live bars that arrived during the failed load are the market's only bars.
      this._placeFirstLiveBar();
    }
    this._ui?.cleanupStaleSiblings?.();
    this._scheduler.markDirty(DIRTY.FULL);
  }

  private _discardStaleMarketBars(): void {
    this._bars = [];
    this._barsAreLiveOnly = false;
    this._liveBarPlacementOwed = false;
    this._plots = [];
    this._drawings = [];
    this._barsMarketKey = this._currentMarketKey();
    this._barsSource = undefined;
    this._liveEdgeBarTime = undefined;
    this._tealScriptManager?.setBars([]);
    // A history page still in flight for the dropped bars must not refill the chart.
    this._loadBarsRequestId += 1;
    this._isLoadingMoreBars = false;
    this._clearQueuedLeftHistoryBackfill();
    this._scheduler.markDirty(DIRTY.DATA_LOAD);
  }

  private _captureMarketSwitchPlacement(): MarketSwitchPlacement | null {
    if (!this._viewport || !this._barsInterval) return null;
    // The window on screen is still the one the pending switch left, on its interval's scale,
    // not the unplaced live bar's: the controller carries that placement on (TEAL-867).
    if (this._liveBarPlacementOwed && this._viewportController.hasPendingPlacement()) return null;
    const intervalMs = intervalToMs(this._barsInterval);
    // A failed load dropped the bars (TEAL-848). Untouched, the switch that failed keeps its
    // placement; a pan or zoom since is measured on the dropped bars' scale, which it still is.
    if (this._bars.length === 0 && this._placedEmptyViewport) {
      const { startTime, endTime } = this._viewport;
      return { rightEdge: { kind: 'time', time: endTime }, visibleBarCount: (endTime - startTime) / intervalMs };
    }
    return captureMarketSwitchPlacement(this._viewport, this._bars, intervalMs);
  }

  /**
   * Under a drag or pinch the widget's copy is the pre-gesture window, and the
   * chart owns the live one until the release publishes it (AGT-416).
   */
  private _pushViewportToUi(): void {
    if (this._viewport && !this._ui?.isViewportGestureActive()) this._ui?.setViewport(this._viewport);
  }

  /**
   * AGT-416: the live-edge rule (`viewport/liveEdge.ts`) for every change to the
   * bars in view, not only a live tick. In auto scale mode a following view shifts
   * by the newest bar's advance and the axis refits. Never under a drag or pinch:
   * writing the widget's pre-gesture window there snapped the chart back, and the
   * gesture's release re-bases `_liveEdgeBarTime` instead.
   * Nor under a held order, TP/SL or Scale line, whose drop would then land on another
   * price than the one drawn. Its release runs this again.
   */
  private _followLiveEdge(): void {
    if (!this._viewport || this._ui?.isViewportGestureActive() || this._ui?.isTradeLineDragging()) return;
    const newestTime = this._bars.at(-1)?.time;
    const previousNewestTime = this._liveEdgeBarTime;
    this._liveEdgeBarTime = newestTime;
    if (!this._viewportController.isAutoScale('main')) return;
    const viewport = followLiveEdge(this._viewport, previousNewestTime, newestTime) ?? this._viewport;
    const fitted = this._viewportController.handleViewportChange(viewport, this._bars, intervalToMs(this._interval));
    if (
      fitted.startTime === this._viewport.startTime &&
      fitted.priceMin === this._viewport.priceMin &&
      fitted.priceMax === this._viewport.priceMax
    ) {
      return;
    }
    this._viewport = fitted;
    this._ui?.setViewport(fitted);
  }

  /** The view on screen: the chart's own copy during a drag, whose release has yet to reach `_viewport`. */
  private _getView(): ChartView | null {
    return (this._ui?.isViewportGestureActive() ? this._ui.getViewport() : null) ?? this._viewport;
  }

  private _setView(target: ChartViewTarget): boolean {
    const next = normalizeChartViewTarget(target, intervalToMs(this._interval));
    return next !== null && this._placeView(next);
  }

  private _isUserMovingView(): boolean {
    return Boolean(this._ui?.isUserMovingViewport() || this._ui?.isTradeLineDragging());
  }

  private _placeView(next: ChartViewTarget): boolean {
    if (this._disposed || this._isUserMovingView()) return false;
    const intervalMs = intervalToMs(this._interval);
    const holdsPrice = hasChartViewPrice(next);
    this._viewportController.setMainPriceHeld(holdsPrice);

    // Bars on their way re-place the window when they land, so it is queued for them too.
    const shown = this._viewport !== null && this._bars.length > 0 && this._barsAreForRequestedMarket();
    if (this._isLoadingBars || !shown) {
      const queued = holdsPrice ? next : { priceMin: 0, priceMax: 1, ...next };
      this._viewportController.placeViewOnNextLoad(
        createLayoutPlacement(queued, intervalMs, { keepPrice: holdsPrice }),
        shown,
      );
    } else {
      this._viewportController.clearPendingPlacement();
    }
    if (!shown || !this._viewport) return true;

    this._viewport = this._viewportController.handleViewportChange(
      { ...this._viewport, ...next },
      this._bars,
      intervalMs,
    );
    this._liveEdgeBarTime = this._bars.at(-1)?.time;
    this._ui?.setViewport(this._viewport);
    this._scheduler.markDirty(DIRTY.VIEWPORT);
    this._requestHistoryForViewport();
    this._publishView('program');
    return true;
  }

  /** Auto scale takes the axis back at once, or with the next frame of a gesture that is running. */
  private _releaseHeldPrice(): void {
    this._viewportController.setMainPriceHeld(false);
    if (this._isUserMovingView() || !this._viewport || !this._barsAreForRequestedMarket()) return;
    this._viewport = this._viewportController.handleViewportChange(
      this._viewport,
      this._bars,
      intervalToMs(this._interval),
    );
    this._ui?.setViewport(this._viewport);
    this._scheduler.markDirty(DIRTY.VIEWPORT);
    this._publishView('program');
  }

  private _publishView(origin: ChartViewOrigin): void {
    if (!this._reportsView) return;
    this._reportedViewport = this._viewport;
    if (this._viewport) this._viewPublisher.publish(this._viewport, origin);
  }

  /** Moves the chart made itself (live edge, a load, a layout) are reported from the frame that shows them. */
  private _publishProgramView(): void {
    if (!this._reportsView || this._viewport === this._reportedViewport || this._ui?.isViewportGestureActive()) return;
    this._publishView('program');
  }

  /** Moves a view the chart placed itself off a price axis that grew, or that a resize brought closer. */
  private _keepNewestCandleClear(): void {
    if (!this._viewport || !this._barsAreForRequestedMarket()) return;
    if (this._ui?.isViewportGestureActive() || this._ui?.isTradeLineDragging()) return;
    const moved = this._viewportController.keepNewestCandleClear(
      this._viewport,
      this._bars,
      intervalToMs(this._interval),
    );
    if (!moved) return;
    this._viewport = moved;
    this._ui?.setViewport(moved);
    this._scheduler.markDirty(DIRTY.VIEWPORT);
  }

  /** A new main pane height changes how much of it the top bar covers. Bars still to load fit when they land. */
  private _refitUnderTopBar(): void {
    this._chartApi.handleViewInsetsChange();
    if (this._barsAreForRequestedMarket()) this._followLiveEdge();
  }

  /**
   * A market whose history came back empty (seconds on a fresh load, TEAL-847) is
   * placed by its first live bar, as a history page would be. Until then the window
   * on screen is the previous market's, and the next switch would measure it.
   */
  private _placeFirstLiveBar(): void {
    this._liveBarPlacementOwed = false;
    this._viewport = this._viewportController.handleBarsLoaded(this._bars, intervalToMs(this._interval), {
      withoutHistory: true,
    });
    // The window is now on these bars' scale, which the next switch measures.
    this._barsInterval = this._interval;
    this._liveEdgeBarTime = this._bars.at(-1)?.time;
    this._scheduler.markDirty(DIRTY.VIEWPORT);
  }

  private _loadMoreBars(direction: HistoryBackfillDirection, hint?: HistoryBackfillRequestHint): void {
    // Only support loading older data (left) for now
    if (direction !== 'left') return;
    // Never page another market's bars, or into a chart a failed load emptied (TEAL-848).
    if (!this._symbolInfo || !this._barsAreForRequestedMarket() || !this._symbolInfoIsRequested()) return;
    if (this._isLoadingMoreBars) {
      this._queueLeftHistoryBackfill(hint);
      return;
    }
    if (!this._hasMoreHistoricalData) return;

    // Find the earliest bar we have
    const earliestBar = this._bars[0];
    if (!earliestBar) return;
    const previousEarliestBarTime = earliestBar.time;

    const market = this._captureMarketRequest(this._symbolInfoSource);
    const requestId = this._loadBarsRequestId;
    const isCurrent = () => requestId === this._loadBarsRequestId && this._acceptMarketRequest(market);

    const intervalMs = intervalToMs(market.resolution);
    const request = resolveLeftHistoryBackfillRequest({
      defaultCount: TealchartWidget.INITIAL_BAR_COUNT,
      earliestBarTime: earliestBar.time,
      hint,
      intervalMs,
    });
    if (!request) return;

    this._isLoadingMoreBars = true;
    this._leftHistoryRequestSeq += 1;

    this._barSource.getBars(
      this._symbolInfo,
      market.resolution,
      {
        countBack: request.countBack,
        from: request.from,
        to: request.to,
        firstDataRequest: false,
      },
      (bars, _meta) => {
        this._isLoadingMoreBars = false;

        if (bars.length === 0) {
          this._hasMoreHistoricalData = false;
          this._clearQueuedLeftHistoryBackfill();
          this._finishWarmupBackfill();
          return;
        }

        // Prepend new bars to existing bars (avoid duplicates)
        const existingTimes = new Set(this._bars.map((b) => b.time));
        const newBars = normalizeDatafeedBars(bars, market.resolution).filter((b) => !existingTimes.has(b.time));

        if (newBars.length > 0) {
          this._barsAreLiveOnly = false;
          const merged = dedupeBarsByTime([...newBars, ...this._bars], 'history prepend');
          this._bars = trimBarsToHistoryAnchor(
            merged,
            intervalMs,
            this._warmupHistoryStartTime(merged),
            previousEarliestBarTime,
          );

          // Render prepended bars immediately; Tealscript plots realign on the
          // next worker callback. Gating the bar render on onPlotsUpdated means a
          // chart with no active indicator (manager present, no scripts) never
          // repaints after scrollback, so its callback never fires.
          this._scheduler.markDirty(DIRTY.BARS);
          // The window stays put; bars that land inside it refit the axis (AGT-416).
          this._followLiveEdge();
        }
        const continued = this._loadNextLeftHistoryBackfill(hint, previousEarliestBarTime);
        // A warm-up hands studies its bars once, at the end, not per page.
        if (!continued && this._warmupBackfillPending) this._finishWarmupBackfill();
        else if (newBars.length > 0 && !this._warmupBackfillPending) this._tealScriptManager?.setBars(this._bars);
      },
      (error) => {
        this._isLoadingMoreBars = false;
        this._clearQueuedLeftHistoryBackfill();
        this._finishWarmupBackfill();
        this._logger?.error(LogCategory.Datafeed, 'Failed to load more bars', error);
      },
      { marketSymbol: market.marketSymbol, isCurrent },
    );
  }

  private _queueLeftHistoryBackfill(hint?: HistoryBackfillRequestHint): void {
    this._hasQueuedLeftHistoryBackfill = true;
    this._queuedLeftHistoryBackfillHint = mergeLeftHistoryBackfillRequestHints(
      this._queuedLeftHistoryBackfillHint,
      hint,
    );
  }

  private _clearQueuedLeftHistoryBackfill(): void {
    this._hasQueuedLeftHistoryBackfill = false;
    this._queuedLeftHistoryBackfillHint = undefined;
  }

  private _consumeQueuedLeftHistoryBackfill(): HistoryBackfillRequestHint | undefined | null {
    if (!this._hasQueuedLeftHistoryBackfill) return null;
    const hint = this._queuedLeftHistoryBackfillHint;
    this._clearQueuedLeftHistoryBackfill();
    return hint;
  }

  /** @returns whether another page was requested */
  private _loadNextLeftHistoryBackfill(
    activeHint: HistoryBackfillRequestHint | undefined,
    previousEarliestBarTime: number,
  ): boolean {
    const hint = resolveLeftHistoryBackfillContinuationHint({
      activeHint,
      currentEarliestBarTime: this._bars[0]?.time,
      previousEarliestBarTime,
      queuedHint: this._consumeQueuedLeftHistoryBackfill(),
    });
    if (hint === null) return false;
    const seq = this._leftHistoryRequestSeq;
    this._loadMoreBars('left', hint);
    return this._leftHistoryRequestSeq !== seq;
  }

  private _indicatorWarmupBars(): number {
    return resolveIndicatorWarmupBars(this._indicatorDeclarationMap.values());
  }

  private _warmupHistoryStartTime(bars: Bar[]): number | null {
    return resolveWarmupHistoryStartTime({
      intervalMs: intervalToMs(this._interval),
      latestTime: bars.at(-1)?.time,
      warmupBars: this._indicatorWarmupBars(),
    });
  }

  /**
   * Pages left until the loaded history covers the active studies' warm-up.
   * A declaration arrives after its study compiles, usually after the first
   * page has landed, so this runs then as well as after each fresh load.
   */
  private _syncIndicatorHistoryWarmup(): void {
    if (this._isLoadingBars || !this._hasMoreHistoricalData) return;
    const earliest = this._bars[0]?.time;
    const startTime = this._warmupHistoryStartTime(this._bars);
    if (startTime === null || earliest === undefined || earliest <= startTime) return;
    this._warmupBackfillPending = true;
    const seq = this._leftHistoryRequestSeq;
    this._loadMoreBars('left', { requiredStartTime: startTime });
    // A busy pager queues the hint; the page in flight finishes the warm-up.
    if (this._leftHistoryRequestSeq === seq && !this._isLoadingMoreBars) this._warmupBackfillPending = false;
  }

  private _finishWarmupBackfill(): void {
    if (!this._warmupBackfillPending) return;
    this._warmupBackfillPending = false;
    if (this._bars.length > 0) this._tealScriptManager?.setBars(this._bars);
  }

  private _reportDatafeedRecovery(decision: string, reason: string, retryInMs?: number): void {
    try {
      this._options.onDatafeedRecovery?.({
        decision,
        reason,
        symbol: this._symbol,
        resolution: this._interval,
        guid: this._barSubscriptionGuid ?? undefined,
        retryInMs,
      });
    } catch {
      // Diagnostics cannot interrupt live bars or repair.
    }
  }

  private _cancelBarGapRepair(): void {
    if (this._barGapRepair?.timer !== undefined) clearTimeout(this._barGapRepair.timer);
    this._barGapRepair = null;
  }

  private _settleBarGapRepair(repair: NonNullable<typeof this._barGapRepair>, historyTime?: number): void {
    if (
      this._barGapRepair !== repair ||
      this._barSubscriptionGuid !== repair.guid ||
      this._disposed ||
      !repair.inFlight
    )
      return;
    repair.inFlight = false;
    if (historyTime !== undefined && historyTime >= repair.target) {
      this._reportDatafeedRecovery('repair-complete', 'history-caught-up');
      this._cancelBarGapRepair();
      return;
    }
    if (historyTime !== undefined && historyTime > repair.historyTime) {
      repair.historyTime = historyTime;
      repair.failures = 0;
    }
    const delay = Math.min(5_000 * 2 ** Math.min(repair.failures++, 4), 60_000);
    this._reportDatafeedRecovery('repair-retry', historyTime === undefined ? 'history-failed' : 'history-stale', delay);
    repair.timer = setTimeout(() => {
      repair.timer = undefined;
      if (!this._disposed && this._barGapRepair === repair && this._barSubscriptionGuid === repair.guid) {
        this._loadBars(false, repair);
      }
    }, delay);
  }

  /**
   * Handle recovery needed from gap detection
   * Clears bars and refetches the visible region
   */
  private _handleRecoveryNeeded(event: GapDetectionEvent): void {
    this._logger?.info(LogCategory.GapDetection, `Recovery triggered: ${event.reason}`, event.details);
    this._reportDatafeedRecovery('reset', event.reason);

    // Stop gap detection while recovering
    this._gapDetectionManager?.stop();

    // Unsubscribe from real-time updates
    if (this._barSubscriptionGuid) {
      this._barSource.unsubscribeBars(this._barSubscriptionGuid);
      this._barSubscriptionGuid = null;
    }

    // Don't clear bars — keep old candles visible (faded) until new data arrives
    this._hasMoreHistoricalData = true;
    this._isLoadingMoreBars = false;
    this._isLoadingBars = true;

    // Reload bars (this will also re-subscribe)
    this._loadBars();
  }

  private _setReady(): void {
    if (this._isReady) return;
    this._isReady = true;

    // Emit initial interval to external listeners if not controlled
    // This allows the host's chart session to sync its state
    if (!this._intervalWasProvided) {
      this._chartApi.emitCurrentInterval();
    }

    // Restore persisted indicators
    this._restorePersistedIndicators();

    // Call all pending ready callbacks
    this._readyCallbacks.forEach((cb) => {
      try {
        cb();
      } catch (e) {
        this._logger?.error(LogCategory.Widget, 'Error in onChartReady callback', e);
      }
    });
    this._readyCallbacks = [];

    // Emit chart_loaded event
    this._eventEmitter.emit('chart_loaded');
  }

  /**
   * Restore indicators from persisted state
   */
  private _restorePersistedIndicators(): void {
    if (!this._chartStore) return;

    const { indicators } = this._nameLayoutPanes(this._chartStore.settings.get());
    this._chartStore.settings.setKey('indicators', indicators);
    this._replaceRuntimeIndicators(indicators);
  }

  private _nameLayoutPanes<
    T extends Pick<ChartSettings, 'indicators' | 'marketDrawings' | 'unreadPanes' | 'userDrawingState'>,
  >(settings: T): T {
    const named = nameLayoutPanes(settings, this._createPlaceLookup(), this._hasAllHostIndicators);
    this._setUnreadPanes(named.unreadPanes);
    return named;
  }

  /** In the store too, for a chart built again on it. */
  private _setUnreadPanes(unreadPanes: readonly IndicatorPlace[] | undefined): void {
    this._unreadLayoutPanes = unreadPanes ?? null;
    this._chartStore?.settings.setKey('unreadPanes', unreadPanes);
  }

  private _assignPanes(indicators: readonly IndicatorInstance[]): IndicatorInstance[] {
    return assignIndicatorPanes(indicators, this._createPlaceLookup());
  }

  /**
   * The host's own indicators can come after the layout. Then the panes it was saved with are known at last, as it was
   * loaded: the user can have added and removed indicators since.
   */
  private _readPaneNumbers(): void {
    const unread = this._unreadLayoutPanes;
    if (!unread) return;
    const { settings } = this._chartStore!;
    const getDefinition = this._createPlaceLookup();
    const layout = findReadablePlaces(unread, settings.get().indicators, getDefinition, this._hasAllHostIndicators);
    if (!layout) return;
    this._setUnreadPanes(undefined);
    const indicators = assignIndicatorPanes(layout, getDefinition);
    const paneIds = new Map(indicators.map(({ id, paneId }) => [id, paneId]));
    const placed = settings.get().indicators.map((instance) => {
      const paneId = instance.paneId ?? paneIds.get(instance.id);
      return instance.paneId === paneId ? instance : { ...instance, paneId };
    });
    settings.setKey('indicators', placed);
    for (const instance of placed) if (instance.paneId !== undefined) this._movePane(instance, instance.paneId);
    this._markDirty();
    for (const [market, drawings] of this._marketDrawings) {
      this._marketDrawings.set(market, moveDrawingsToNamedPanes(drawings, indicators));
    }
    this._runWithOwnDrawings(() => {
      const state = this._userDrawingState;
      const drag = this._userDrawingEditDrag;
      // The user can be in the middle of a drag or a stroke, which would bring the old pane back.
      if (drag) {
        const [startDrawing] = moveDrawingsToNamedPanes([drag.startDrawing], indicators);
        const startDrawings = drag.startDrawings && moveDrawingsToNamedPanes(drag.startDrawings, indicators);
        this._userDrawingEditDrag = { ...drag, startDrawing: startDrawing!, startDrawings };
      }
      const draft = state.draft && moveDrawingsToNamedPanes([state.draft], indicators)[0]!;
      const drawings = moveDrawingsToNamedPanes(state.drawings, indicators);
      if (draft === state.draft && drawings.every((drawing, index) => drawing === state.drawings[index])) return;
      const moved = { ...state, draft, drawings };
      this.setUserDrawingState(moved, { markLayoutDirty: true, notifyCommand: false, source: 'layout' });
    });
  }

  private _movePane({ id }: IndicatorInstance, paneId: string): void {
    const studyId = this._indicatorStudyMap.get(id);
    const config = studyId ? this._indicatorConfigMap.get(studyId) : undefined;
    const pane = studyId ? this._paneManager.getPaneForIndicator(studyId) : null;
    if (!studyId || !config || pane?.id === paneId) return;
    const isTaken = this._paneManager.getIndicatorPanes().some(({ id: open }) => open === paneId);
    const saved = this._chartStore?.settings.get().indicators;
    const goesAlong = (member: string): boolean =>
      saved?.find((instance) => instance.id === this._studyInstanceMap.get(member))?.paneId === paneId;
    if (pane && !isTaken && pane.indicatorIds?.every(goesAlong)) {
      const guessedId = pane.id;
      this._paneManager.renamePane(guessedId, paneId);
      this._viewportController.renamePane(guessedId, paneId);
      this._ui?.renamePane(guessedId, paneId);
    } else {
      this._paneManager.removeIndicator(studyId);
      this._paneManager.addIndicator({ indicatorId: studyId, overlay: false, yAxisRange: config.yAxisRange, paneId });
    }
    this._scheduler.markDirty(DIRTY.FULL);
  }

  private _clearRuntimeIndicators(): void {
    this._indicatorStudyMap.clear();
    this._studyInstanceMap.clear();
    for (const study of this._chartApi.getAllStudies()) {
      this._chartApi.removeStudy(study.id);
    }

    for (const instanceId of this._jailbreakInstanceIds) {
      this._jailbreakManager?.unregister(instanceId);
    }
    this._jailbreakInstanceIds.clear();

    this._indicatorConfigMap.clear();
    this._indicatorDeclarationMap.clear();
    this._paneManager.reset();
    // A replacement pane can have the id of an old one, so their manual ranges must not carry over.
    this._viewportController.resetIndicatorPaneAutoScale();
    this._ui?.clearPaneYOverrides();
    this._plots = [];
    this._drawings = [];
  }

  private _replaceRuntimeIndicators(indicators: IndicatorInstance[] | undefined): void {
    this._indicatorRestoreGeneration++;
    this._clearRuntimeIndicators();
    for (const instance of this._assignPanes(indicators ?? [])) this._startRuntimeIndicator(instance);
    this._scheduler.markDirty(DIRTY.FULL);
  }

  /** Runs a saved indicator, or only opens its pane when a shared session says that it is not drawn here. */
  private _startRuntimeIndicator(instance: IndicatorInstance): void {
    if (isUndrawnIndicator(instance)) {
      const { id, paneId } = instance;
      this._paneManager.addIndicator({ indicatorId: id, overlay: paneId === undefined, paneId });
      this._indicatorStudyMap.set(id, id);
      this._studyInstanceMap.set(id, id);
      return;
    }

    // Look up the built-in indicator by ID
    const builtinIndicator = this._getIndicatorById(instance.builtinId);
    if (!builtinIndicator) {
      this._logger?.warn(LogCategory.Indicators, `Unknown indicator ID: ${instance.builtinId}, skipping`);
      return;
    }

    // Handle jailbreak indicators separately
    if (isJailbreakIndicator(builtinIndicator)) {
      this._restoreJailbreakIndicator(instance, builtinIndicator);
      return;
    }

    // Tealscript indicators require the manager
    if (!this._tealScriptManager) return;

    const restoreGeneration = this._indicatorRestoreGeneration;
    const start = {};
    this._indicatorStarts.set(instance.id, start);
    // Create the study with persisted inputs
    this._chartApi
      .createStudy(
        builtinIndicator.code,
        builtinIndicator.overlay,
        false,
        resolveSavedIndicatorInputs(builtinIndicator, instance.inputs),
        {},
        { displayName: instance.name, indicatorId: instance.id, paneId: instance.paneId },
      )
      .then((studyApi) => {
        const isCurrent = this._indicatorStarts.get(instance.id) === start;
        if (isCurrent) this._indicatorStarts.delete(instance.id);
        if (studyApi) {
          const studyId = studyApi.getId();
          if (this._disposed || !isCurrent || restoreGeneration !== this._indicatorRestoreGeneration) {
            this._chartApi.removeStudy(studyId);
            return;
          }

          // Track the mapping from instance ID to study ID
          this._indicatorStudyMap.set(instance.id, studyId);
          this._studyInstanceMap.set(studyId, instance.id);

          // Store indicator config for pane lookup
          this._indicatorConfigMap.set(studyId, builtinIndicator);
          // The layout's panes may have been read while the script was loading.
          const latest = this._chartStore?.settings.get().indicators.find(({ id }) => id === instance.id);
          if (latest?.paneId) this._movePane(latest, latest.paneId);

          // Apply visibility state
          if (!instance.isVisible) {
            this._chartApi.toggleStudyVisibility(studyId);
            this._tealScriptManager?.toggleScriptVisibility(studyId);
          }
          // Somebody in a shared session can have changed it while its script was loading.
          if (latest && this.sharesIndicators) this._updateRuntimeIndicator(instance, latest);
          if (builtinIndicator.sourceKind === 'custom_tealchart_study') {
            this.setCustomTealscriptIndicators(this._customTealscriptIndicators);
          }
          this._scheduler.markDirty(DIRTY.FULL);
        }
      })
      .catch((error) => {
        this._logger?.error(LogCategory.Indicators, `Failed to restore indicator ${instance.name}`, error);
      });
  }

  /** Stops an indicator and leaves the saved ones as they are. */
  private _stopRuntimeIndicator(instanceId: string): void {
    this._indicatorStarts.delete(instanceId);
    if (this._jailbreakInstanceIds.delete(instanceId)) {
      this._jailbreakManager?.unregister(instanceId);
      this._indicatorConfigMap.delete(instanceId);
      return;
    }
    const studyId = this._indicatorStudyMap.get(instanceId);
    if (studyId === undefined) return;
    // First, as the removal of a script reports back and would take it out of the saved ones.
    this._indicatorStudyMap.delete(instanceId);
    this._studyInstanceMap.delete(studyId);
    this._paneManager.removeIndicator(studyId);
    this._chartApi.removeStudy(studyId);
  }

  /** Brings a running indicator from one version to the next, without a new start where that is possible. */
  private _updateRuntimeIndicator(before: IndicatorInstance, after: IndicatorInstance): void {
    const isOther = before.builtinId !== after.builtinId || isUndrawnIndicator(before) !== isUndrawnIndicator(after);
    // A script keeps a value it was given, so going back to a default takes a new start.
    const isReset = Object.keys(before.inputs).some((key) => !(key in after.inputs));
    if (isOther || isReset) {
      this._stopRuntimeIndicator(after.id);
      this._startRuntimeIndicator(after);
      return;
    }
    const areInputsSame = isSameSharedValue(before.inputs, after.inputs);
    if (this._jailbreakInstanceIds.has(after.id)) {
      if (areInputsSame && before.isVisible === after.isVisible) return;
      this._stopRuntimeIndicator(after.id);
      this._startRuntimeIndicator(after);
      return;
    }
    // One whose script is still loading is brought up to date when it is there.
    const studyId = this._indicatorStudyMap.get(after.id);
    if (studyId === undefined) return;
    if (before.paneId !== after.paneId) {
      const { overlay = after.paneId === undefined, yAxisRange } = this._indicatorConfigMap.get(studyId) ?? {};
      this._paneManager.removeIndicator(studyId);
      this._paneManager.addIndicator({ indicatorId: studyId, overlay, yAxisRange, paneId: after.paneId });
    }
    if (isUndrawnIndicator(after)) return;
    if (!areInputsSame) this._applyStudyInputs(studyId, after.inputs);
    if (before.isVisible !== after.isVisible) {
      this._chartApi.toggleStudyVisibility(studyId);
      this._tealScriptManager?.toggleScriptVisibility(studyId);
    }
  }

  /** The chart shows the room's indicators, and its layout keeps saving the user's own. */
  get sharesIndicators(): boolean {
    return this._sharedSession?.sharesIndicators ?? false;
  }

  /** Shows these indicators without an unsaved edit. Ones that stay keep running. */
  private _showSharedIndicators(indicators: readonly IndicatorInstance[]): void {
    const { settings } = this._chartStore!;
    const before = new Map(this._assignPanes(settings.get().indicators).map((instance) => [instance.id, instance]));
    const shown = new Set(indicators.map(({ id }) => id));
    settings.setKey('indicators', [...indicators]);
    for (const id of before.keys()) if (!shown.has(id)) this._stopRuntimeIndicator(id);
    // Of a layout whose panes cannot be read the chart has a guess, which is not the user's to save.
    const placed = this._assignPanes(indicators);
    for (const instance of placed) {
      const known = before.get(instance.id);
      if (!known) this._startRuntimeIndicator(instance);
      else if (known !== instance) this._updateRuntimeIndicator(known, instance);
    }
    this._paneManager.orderPanes(placed.flatMap(({ paneId }) => paneId ?? []));
    this._scheduler.markDirty(DIRTY.FULL);
  }

  /**
   * Restore a jailbreak indicator from persisted state
   */
  private _restoreJailbreakIndicator(instance: IndicatorInstance, builtin: BuiltinIndicator): void {
    if (!this._jailbreakManager || !builtin.jailbreak) return;

    const factory = this._options.jailbreakIndicatorFactories?.[builtin.id];
    if (!factory) {
      this._logger?.warn(LogCategory.Indicators, `No factory for jailbreak indicator: ${builtin.id}`);
      return;
    }

    const barsIndicator = factory();
    // Merge defaults with persisted inputs, then palette colors
    const settings = this._buildJailbreakSettings(builtin, instance.inputs);
    const behindCandles =
      (instance.inputs.behindCandles as boolean | undefined) ?? builtin.jailbreak.behindCandles ?? false;

    this._jailbreakManager.register(instance.id, barsIndicator, settings, behindCandles);
    this._jailbreakInstanceIds.add(instance.id);

    // Store indicator config for pane lookup
    this._indicatorConfigMap.set(instance.id, builtin);

    // Apply visibility: use internal visibility on the BarsIndicator
    if (!instance.isVisible) {
      // BarsIndicator.isVisible() returns true by default; we need to make the manager skip it.
      // We'll store visibility in the settings and check it during draw.
      // For now, unregister to hide (toggle will re-register).
      this._jailbreakManager.unregister(instance.id);
    }

    // Notify UI to propagate the jailbreak manager
    this._ui?.setJailbreakManager(this._jailbreakManager);
    this._scheduler.markDirty(DIRTY.FULL);
  }

  /**
   * Build combined settings object for a jailbreak indicator.
   * Merges builtin defaults, palette colors, and user-provided input overrides.
   */
  private _buildJailbreakSettings(builtin: BuiltinIndicator, inputs: Record<string, unknown>): Record<string, unknown> {
    const jb = builtin.jailbreak!;
    const settings: Record<string, unknown> = { ...jb.defaults };

    // Add palette defaults as palette_<key> entries
    if (jb.palette) {
      for (const [key, value] of Object.entries(jb.palette)) {
        settings[`palette_${key}`] = value.defaultColor;
      }
    }

    // Override with user inputs
    Object.assign(settings, inputs);

    return settings;
  }

  /**
   * Initialize the UI (called once on first render).
   * Separated from _render() for clarity.
   */
  private _ensureUI(): void {
    if (this._ui) return;

    const showTopBar = this._options.showTopBar !== false; // Default to true
    this._ui = new TealchartWidgetUI({
      overlayHost: this._options.overlayHost,
      container: this._container,
      chartKey: this._chartKey,
      symbol: this._symbol,
      interval: this._interval,
      showTopBar,
      showDataWindow: this._options.showDataWindow,
      onAnalysisRequest: this._options.onAnalysisRequest,
      getAnalysisIdentity: () => this._chartApi.getAnalysisContextIdentity(),
      renderOptions: this._renderOptions,
      translations: this._options.translations,
      onRetry: () => {
        if (this._isLoadingBars) return;
        this._handleResetData();
      },
      availableIndicators: this._getAvailableIndicators(),
      additionalIndicatorCategories: this._getAdditionalIndicatorCategories(),
      customIndicatorEditor: this._customIndicatorEditor,
      keepNewestCandleClearOfPriceAxis: this._options.keepNewestCandleClearOfPriceAxis,
      onPriceAxisWidthChange: () => this._keepNewestCandleClear(),
      onSymbolClick: this._options.onSymbolClick,
      chartSettingsContext: this._createChartSettingsContext(),
      onIntervalChange: (interval) => {
        const previous = this._interval;
        this._chartApi.setResolution(interval);
        if (this._interval !== previous) this._markDirty();
      },
      onAddIndicator: (indicator) => {
        this._handleAddIndicator(indicator);
      },
      onToggleIndicator: (indicatorId) => {
        this._handleToggleIndicator(indicatorId);
      },
      onSettingsIndicator: (indicatorId) => {
        this._ui?.openIndicatorSettings(indicatorId);
      },
      onRemoveIndicator: (indicatorId) => {
        this._handleRemoveIndicator(indicatorId);
      },
      showVolume: this._renderOptions.showVolume !== false,
      onToggleVolume: () => {
        this._setVolumeVisible(this._renderOptions.showVolume === false);
      },
      getStudySourceOptions: (studyId) => this._tealScriptManager?.getSourceOptions(studyId) ?? [],
      getStudyInputDefinitions: (studyId) => {
        return this.getStudyInputDefinitions(studyId);
      },
      onSaveIndicatorSettings: (indicatorId, inputs, styleOverrides) => {
        this.setStudyInputs(indicatorId, inputs);
        if (styleOverrides) {
          this.setStudyStyleOverrides(indicatorId, styleOverrides);
        }
      },
      onViewInsetsChange: () => this._chartApi.handleViewInsetsChange(),
      onOwnCursor: (place) => this._chartApi.reportOwnCursor(place),
      isOwnCursorWanted: () => this._chartApi.isOwnCursorWanted(),
      onViewportMove: (viewport) => {
        if (this._reportsView) this._viewPublisher.publish(viewport, 'user');
      },
      onViewportChange: (viewport) => {
        // A press that moved nothing is released here too, over the view it found.
        const moved =
          !isSameChartView(viewport, this._viewPublisher.last) &&
          (this._viewport === this._reportedViewport || !isSameChartView(viewport, this._viewport));
        const fitted = this._viewportController.handleViewportChange(
          viewport,
          this._bars,
          intervalToMs(this._interval),
        );
        this._viewport = fitted;
        // The user placed this window against the bars on screen now (AGT-416).
        this._liveEdgeBarTime = this._bars.at(-1)?.time;
        this._viewportController.handleUserPlacement();
        if (this._bars.length === 0 && this._barsInterval !== null) this._placedEmptyViewport = true;
        if (fitted.priceMin !== viewport.priceMin || fitted.priceMax !== viewport.priceMax) {
          this._ui?.setViewport(fitted);
        }
        this._publishView(moved ? 'user' : 'program');
      },
      onAutoScaleDisabled: (paneId: string) => {
        this._viewportController.disableAutoScale(paneId);
        if (this._syncAutoScaleSetting()) this._markDirty();
        if (paneId === 'main') this._chartApi.handleUserScaleChange();
      },
      onAutoScaleEnabled: (paneId: string) => {
        this._viewportController.enableAutoScale(paneId);
        // Indicator pane ranges are refitted only on a viewport-dirty frame.
        this._scheduler.markDirty(DIRTY.VIEWPORT);
        if (this._syncAutoScaleSetting()) this._markDirty();
        if (paneId === 'main') this._chartApi.handleUserScaleChange();
      },
      onResetViewport: () => {
        this._viewportController.handleReset(this._bars, intervalToMs(this._interval));
        if (this._syncAutoScaleSetting()) this._markDirty();
      },
      isAutoScale: (paneId: string) => this._viewportController.isAutoScale(paneId),
      onRequestMoreBars: (direction, hint) => {
        this._loadMoreBars(direction, hint);
      },
      onOrderMove: (orderId, newPrice) => this._chartApi.triggerOrderMove(orderId, newPrice),
      onOrderMoving: (orderId, newPrice) => this._chartApi.triggerOrderMoving(orderId, newPrice),
      onOrderMoveEnd: (orderId, committed) => this._chartApi.triggerOrderMoveEnd(orderId, committed),
      onTradeLineDragEnd: () => {
        if (this._disposed) return;
        this._followLiveEdge();
        this._keepNewestCandleClear();
        this._scheduler.markDirty(DIRTY.VIEWPORT);
      },
      onOrderCancel: (orderId) => this._chartApi.triggerOrderCancel(orderId),
      onPositionClose: (positionId) => this._chartApi.triggerPositionClose(positionId),
      onPositionReverse: (positionId) => this._chartApi.triggerPositionReverse(positionId),
      onContextMenu: withBuiltInContextMenuItems(this._contextMenuCallback, this._builtInContextMenuItems),
      renderContextMenu: this._contextMenuRenderer || undefined,
      onContextMenuClose: this._contextMenuCloseHandler || undefined,
      onMouseDown: () => {
        this._eventEmitter.emit('mouse_down');
      },
      onMouseUp: (event) => {
        this._eventEmitter.emit('mouse_up', event);
      },
      onCrossHairMoved: (price, time) => {
        const now = Date.now();
        if (now - this._lastCrossHairEmit >= this._crossHairEmitThrottleMs) {
          this._lastCrossHairEmit = now;
          this._chartApi.emitCrossHairMoved({ price, time });
        }
      },
      onUserDrawingInput: (point) => this._handleUserDrawingInput(point),
      onUserDrawingDraftMove: () => this._sharedSession?.handleUnfinishedChange(),
      onUserDrawingSelection: (point, spacesByPaneId, options) =>
        this._handleUserDrawingSelection(point, spacesByPaneId, options),
      userDrawingHitTest: this._getUserDrawingHitTestOptions(),
      onUserDrawingEditStart: (point, spacesByPaneId, options) =>
        this._handleUserDrawingEditStart(point, spacesByPaneId, options),
      onUserDrawingContextMenu: (point, spacesByPaneId) => this._handleUserDrawingContextMenu(point, spacesByPaneId),
      onUserDrawingEditMove: (point) => this._handleUserDrawingEditMove(point),
      onUserDrawingEditEnd: () => this._handleUserDrawingEditEnd(),
      onUserDrawingMeasureStart: (point) => this._handleUserDrawingMeasureStart(point),
      onUserDrawingMeasureMove: (point) => this._handleUserDrawingMeasureMove(point),
      onUserDrawingMeasureEnd: () => this._handleUserDrawingMeasureEnd(),
      onUserDrawingMeasureTap: (point) => this._handleUserDrawingMeasureTap(point),
      onUserDrawingPathDragStart: (point) => this._handleUserDrawingPathDragStart(point),
      onUserDrawingPathDragMove: (point) => this._handleUserDrawingPathDragMove(point),
      onUserDrawingPathDragEnd: () => this._handleUserDrawingPathDragEnd(),
      userDrawingState: this._userDrawingState,
      userDrawingCommandAvailability: this._getUserDrawingCommandAvailability(),
      onUserDrawingToolSelect: (tool) => this._setActiveUserDrawingToolFromToolbar(tool),
      onUserDrawingToggleFavoriteTool: (tool) => this._toggleUserDrawingFavoriteToolFromToolbar(tool),
      onUserDrawingFavoriteToolbarMove: (position) => this._setUserDrawingFavoriteToolbarPositionFromToolbar(position),
      onUserDrawingUndo: () => this._undoUserDrawingCommand('toolbar'),
      onUserDrawingRedo: () => this._redoUserDrawingCommand('toolbar'),
      onUserDrawingDuplicateSelected: () => {
        this.duplicateSelectedUserDrawing();
      },
      onUserDrawingCopySelected: () => {
        this.copySelectedUserDrawing();
      },
      userDrawingDuplicateEditDragEnabled: this._userDrawingDuplicateEditDragEnabled,
      onUserDrawingDuplicateEditDragChange: (enabled) => {
        this._setUserDrawingDuplicateEditDragEnabled(enabled);
      },
      onUserDrawingSaveSelectedStyleAsDefault: () => {
        this.saveSelectedUserDrawingStyleAsDefault();
      },
      onUserDrawingDeleteSelected: () => {
        this.deleteSelectedUserDrawing();
      },
      onUserDrawingCancelDraft: () => this.cancelUserDrawingDraft(),
      onUserDrawingClearAll: () => this.clearUserDrawings(),
      onUserDrawingMeasureModeChange: (enabled) => this.setUserDrawingMeasureMode(enabled ? 'on' : 'off'),
      onUserDrawingMagnetModeChange: (magnetMode) => this.setUserDrawingMagnetMode(magnetMode),
      onUserDrawingStayInDrawingModeChange: (stayInDrawingMode) =>
        this.setUserDrawingStayInDrawingMode(stayInDrawingMode),
      onUserDrawingZoomIn: () => this._handleUserDrawingZoomIn(),
      onUserDrawingZOrderChange: (action) => {
        this.reorderUserDrawings(action);
      },
      onUserDrawingStyleChange: (style) => {
        this.updateUserDrawingStyle(style);
      },
      onUserDrawingTextAlignChange: (textAlign) => {
        this.setUserDrawingTextAlign(textAlign);
      },
      onUserDrawingTrendLineExtendChange: (extend) => {
        this.setUserDrawingTrendLineExtend(extend);
      },
      onUserDrawingIconNameChange: (iconName) => {
        this.setUserDrawingIconName(iconName);
      },
      onUserDrawingVisibilityChange: (visible, options) => {
        this.setUserDrawingVisibility(visible, options);
      },
      onUserDrawingLockedChange: (locked, options) => {
        this.setUserDrawingLocked(locked, options);
      },
      onUserDrawingPropertiesOpen: () => {
        this.openUserDrawingProperties();
      },
      onUserDrawingObjectTreeOpen: () => {
        this.openUserDrawingObjectTree();
      },
      onUserDrawingTextEditOpen: (drawingId) => {
        this.beginUserDrawingTextEdit(drawingId);
      },
      onUserDrawingTextEditChange: (value) => this.updateUserDrawingTextEdit(value),
      onUserDrawingTextEditCommit: () => this.commitUserDrawingTextEdit(),
      onUserDrawingTextEditCancel: () => this.cancelUserDrawingTextEdit(),
      onPaneDoubleClick: (paneId, point, spacesByPaneId, source) =>
        this._handlePaneDoubleClick(paneId, point, spacesByPaneId, source),
      onPaneHeightsChange: (heights) => {
        this._paneManager.setPaneHeightRatios(heights);
        this._scheduler.markDirty(DIRTY.LAYOUT);
      },
      layoutCallbacks: this._options.save_load_adapter
        ? {
            getAllLayouts: () => {
              return import('./transformer').then(({ getAllLayouts }) =>
                getAllLayouts(this._options.save_load_adapter!),
              );
            },
            onSave: () => {
              this._handleSaveCurrentLayout();
            },
            onSaveAs: (name: string) => {
              this._handleSaveAsLayout(name);
            },
            onLoad: (id: string | number) => {
              this._handleLoadLayoutById(id);
            },
            onDelete: (id: string | number) => {
              this._handleDeleteLayout(id);
            },
            onRename: (id: string | number, newName: string) => {
              this._handleRenameLayout(id, newName);
            },
          }
        : undefined,
      indicatorTemplateCallbacks: supportsStudyTemplates(this._options.save_load_adapter)
        ? this._createIndicatorTemplateCallbacks(this._options.save_load_adapter)
        : undefined,
    });

    // Sync the layout selector with the current layout state
    if (this._chartStore && this._options.save_load_adapter) {
      const current = this._chartStore.currentLayout.get();
      this._ui.setCurrentLayout(current.layoutId, current.layoutName);
    }
  }

  /**
   * Unified render method — called by RenderScheduler with accumulated dirty flags.
   * Only pushes what changed to ChartCore, then calls paint() synchronously.
   */
  private _render(dirty: DirtyFlags): void {
    // A late call can still schedule a frame after remove(), which must not build the UI again.
    if (this._disposed) return;
    // Initialize UI on first render
    this._ensureUI();
    if (!this._ui) return;

    // Atomic data transition: push viewport + bars with a clean indicator slate,
    // unless a fresh worker PLOTS/DRAWINGS update is already coalesced into this
    // same RAF snapshot. Without this guard, fast first-load worker output
    // (notably MACD) can be cleared by DATA_LOAD with no follow-up render.
    if (dirty & DIRTY.DATA_LOAD) {
      const nextPlots = dirty & DIRTY.PLOTS ? this._plots : [];
      const nextDrawings = dirty & DIRTY.DRAWINGS ? this._drawings : [];
      if (isTealchartPlotDebugEnabled()) {
        console.info('[tealchart:plots] widget dataLoad', {
          dirty,
          hadPlotsDirty: Boolean(dirty & DIRTY.PLOTS),
          currentPlotCount: this._plots.length,
          nextPlotCount: nextPlots.length,
          bars: this._bars.length,
          plots: summarizePlotsForDebug(nextPlots),
        });
      }
      this._plots = nextPlots;
      this._drawings = nextDrawings;
      this._pushViewportToUi();
      this._ui.setBars(this._bars);
      this._ui.setPlots(nextPlots);
      this._ui.setDrawings(nextDrawings);
      // Force full repaint of everything, but avoid re-pushing plots/drawings
      // already handled by this DATA_LOAD transition.
      dirty = DIRTY.FULL & ~DIRTY.PLOTS & ~DIRTY.DRAWINGS;
    }

    // Viewport changed (pan/zoom)
    if (dirty & DIRTY.VIEWPORT) {
      this._pushViewportToUi();
    }

    // Bars changed (historical data prepend)
    if (dirty & DIRTY.BARS) {
      this._ui.setBars(this._bars);
    }

    // Plots changed (worker callback with new indicator data)
    if (dirty & DIRTY.PLOTS) {
      if (isTealchartPlotDebugEnabled()) {
        console.info('[tealchart:plots] widget pushPlotsToUi', {
          dirty,
          plotCount: this._plots.length,
          bars: this._bars.length,
          plots: summarizePlotsForDebug(this._plots),
        });
      }
      this._ui.setPlots(this._plots);
    }

    // Drawings changed (worker callback with new drawing data)
    if (dirty & DIRTY.DRAWINGS) {
      this._ui.setDrawings(this._drawings);
    }

    // User drawings changed (public state API)
    if (dirty & DIRTY.USER_DRAWINGS) {
      this._ui.setUserDrawingState(this._userDrawingState);
    }

    // Lines changed (order/position updates, last-trade line)
    if (dirty & DIRTY.LINES) {
      const lineRenderSnapshot = getTealchartApiLineRenderSnapshot(this._chartApi);
      // Either update may end a drag, and the host may remove the chart when it hears of that.
      this._ui.setOrderLines(lineRenderSnapshot.orderLines);
      if (this._disposed) return;
      this._ui.setPositionLines(lineRenderSnapshot.positionLines);
      if (this._disposed) return;
      this._ui.setExecutionLines(lineRenderSnapshot.executionLines);
      this._updateLastTradeLine();
    }

    // Layout changed (indicator pane added/removed)
    if (dirty & DIRTY.LAYOUT) {
      const paneLayout = this._paneManager.getLayout();
      this._ui.setPaneLayout(paneLayout);
    }

    // Options changed (colors, styles)
    if (dirty & DIRTY.OPTIONS) {
      this._ui.setRenderOptions(this._renderOptions);
      this._ui.setSymbol(this._symbol);
      this._ui.setInterval(this._interval, this._displayedInterval());
      // Portaled panels can't inherit the root's live var changes — re-theme them.
      this._userDrawingObjectTreePanel?.setRenderOptions(this._renderOptions);
    }

    // Always update opacity + loading dots
    const showFaded = this._isLoadingBars && !this._barsAreForRequestedMarket();
    this._ui.setCanvasOpacity(showFaded ? LOADING_OPACITY : 1, this._bars.length > 0);
    this._ui.setDataUnavailable(this._bars.length === 0 ? this._loadFailure : null, this._isLoadingBars);

    // Compute indicator pane Y ranges when plots have data
    if (dirty & (DIRTY.PLOTS | DIRTY.VIEWPORT | DIRTY.BARS | DIRTY.DATA_LOAD) && this._plots.length > 0) {
      const paneLayout = this._paneManager.getLayout();
      if (this._viewport && paneLayout) {
        const autoScaleRanges = this._viewportController.computePaneYRanges(
          paneLayout.indicatorPanes,
          this._plots,
          this._bars,
          this._viewport.startTime,
          this._viewport.endTime,
        );
        if (isTealchartPlotDebugEnabled()) {
          console.info('[tealchart:plots] widget paneYRanges', {
            dirty,
            viewport: { startTime: this._viewport.startTime, endTime: this._viewport.endTime },
            panes: paneLayout.indicatorPanes.map((pane) => ({
              id: pane.id,
              indicatorIds: pane.indicatorIds,
              yMin: pane.yMin,
              yMax: pane.yMax,
            })),
            autoScaleRanges: Array.from(autoScaleRanges.entries()),
            plots: summarizePlotsForDebug(this._plots),
          });
        }
        this._ui.setPaneYRanges(autoScaleRanges);
      }
    }

    // Update active indicators + pane info only when indicator/layout metadata changes.
    // Real-time bar and price-line ticks should not reapply render options or rebuild this UI state.
    if (dirty & (DIRTY.LAYOUT | DIRTY.PLOTS | DIRTY.OPTIONS | DIRTY.DATA_LOAD)) {
      // Update pane layout (in case not already done by LAYOUT flag)
      if (!(dirty & DIRTY.LAYOUT)) {
        const paneLayout = this._paneManager.getLayout();
        this._ui.setPaneLayout(paneLayout);
      }

      const studyInfos = this._chartApi.getAllStudies();
      const persistedIndicators = this._chartStore ? this._chartStore.settings.get().indicators : [];

      const activeIndicators = studyInfos.map((study) => {
        const instanceId = this._studyInstanceMap.get(study.id);
        const persisted = instanceId ? persistedIndicators.find((ind) => ind.id === instanceId) : undefined;
        return {
          ...study,
          styleOverrides: persisted?.styleOverrides,
          sharedNotice: persisted?.sharedNotice,
        };
      });

      // Add jailbreak indicators to active list
      for (const instanceId of this._jailbreakInstanceIds) {
        const persisted = persistedIndicators.find((ind) => ind.id === instanceId);
        if (persisted) {
          activeIndicators.push({
            id: instanceId,
            name: persisted.name,
            isVisible: persisted.isVisible,
            inputs: persisted.inputs,
            styleOverrides: persisted.styleOverrides,
            sharedNotice: persisted.sharedNotice,
          });
        }
      }
      const undrawn = persistedIndicators.filter(isUndrawnIndicator);
      for (const { id, name, isVisible, sharedNotice } of undrawn) {
        activeIndicators.push({ id, name, isVisible, inputs: {}, styleOverrides: undefined, sharedNotice });
      }

      // Build indicator pane info
      const indicatorPaneInfo: Record<
        string,
        {
          overlay: boolean;
          yAxisRange?: { min: number; max: number };
          explicitPlotZOrder?: boolean;
          format?: string;
          name?: string;
          precision?: number;
          scale?: string;
          inputs?: Record<string, unknown>;
        }
      > = {};
      for (const { id, paneId } of undrawn) indicatorPaneInfo[id] = { overlay: paneId === undefined };
      for (const [studyId, config] of this._indicatorConfigMap) {
        const declaration = this._indicatorDeclarationMap.get(studyId);
        // For jailbreak indicators, get inputs from persisted state
        if (this._jailbreakInstanceIds.has(studyId)) {
          const persisted = persistedIndicators.find((ind) => ind.id === studyId);
          indicatorPaneInfo[studyId] = {
            overlay: config.overlay,
            yAxisRange: config.yAxisRange,
            explicitPlotZOrder: declaration?.explicitPlotZOrder,
            format: declaration?.format,
            name: config.name,
            precision: declaration?.precision,
            scale: declaration?.scale,
            inputs: persisted?.inputs ?? {},
          };
        } else {
          const study = this._chartApi.getStudyById(studyId);
          const inputs = study?.getInputs() ?? {};
          indicatorPaneInfo[studyId] = {
            overlay: config.overlay,
            yAxisRange: config.yAxisRange,
            explicitPlotZOrder: declaration?.explicitPlotZOrder,
            format: declaration?.format,
            name: config.name,
            precision: declaration?.precision,
            scale: declaration?.scale,
            inputs,
          };
        }
      }

      this._ui.setActiveIndicators(activeIndicators, indicatorPaneInfo);
    }

    if (dirty & DIRTY.LAYOUT) this._refitUnderTopBar();

    // Tell ChartCore to paint — synchronous, no second RAF
    this._ui.paint(dirty);
    this._publishProgramView();
  }

  private _getAvailableIndicators(): BuiltinIndicator[] {
    const builtins = BUILTIN_INDICATORS.filter((indicator) => {
      if (isJailbreakIndicator(indicator)) {
        return Boolean(this._options.jailbreakIndicatorFactories?.[indicator.id]);
      }

      return Boolean(this._tealScriptManager);
    });
    if (!this._tealScriptManager) return builtins;

    const builtinIds = new Set(builtins.map((indicator) => indicator.id));
    const custom = this._customTealscriptIndicators.filter((indicator) => !builtinIds.has(indicator.id));
    return [...builtins, ...custom];
  }

  private _getAdditionalIndicatorCategories(): IndicatorCategory[] {
    return this._options.additionalIndicatorCategories ?? [];
  }

  private _normalizeCustomTealscriptIndicators(indicators: BuiltinIndicator[] | undefined): BuiltinIndicator[] {
    return (indicators ?? [])
      .filter((indicator) => indicator.code.trim() && !indicator.jailbreak)
      .map((indicator) => ({
        ...indicator,
        sourceKind: indicator.sourceKind ?? 'custom_tealchart_study',
      }));
  }

  private _getIndicatorById(id: string): BuiltinIndicator | undefined {
    return getIndicatorById(id) ?? this._customTealscriptIndicators.find((indicator) => indicator.id === id);
  }

  /**
   * A study create request carries the Tealscript source in `name`, so the only
   * way back to the definition — and to its yAxisRange — is to match on code.
   */
  private _getIndicatorForStudyRequest(name: string): BuiltinIndicator | undefined {
    return this._getIndicatorById(name) ?? this._getAvailableIndicators().find((entry) => entry.code === name);
  }

  /** For the panes of a saved layout. The load and a late list of the host have to read its numbers alike. */
  private _createPlaceLookup(): GetDefinition {
    const findBySource = (sourceId: string) => this._customTealscriptIndicators.find((custom) => custom.sourceId === sourceId);
    return (id, sourceId) => this._getIndicatorById(id) ?? (sourceId ? findBySource(sourceId) : undefined);
  }

  /** Say `isComplete` only when no other indicator of the host can come later. See `nameLayoutPanes`. */
  setCustomTealscriptIndicators(indicators: BuiltinIndicator[], { isComplete = false } = {}): void {
    if (this._disposed) return;
    const previous = this._customTealscriptIndicators;
    // The widget calls this with its own list too.
    if (indicators !== previous) this._hasAllHostIndicators = isComplete;
    this._customTealscriptIndicators = this._normalizeCustomTealscriptIndicators(indicators);
    this._ui?.setAvailableIndicators(this._getAvailableIndicators());
    this._ui?.setAdditionalIndicatorCategories?.(this._getAdditionalIndicatorCategories());
    if (!this._chartStore) return;

    let changed = false;
    const instances = this._chartStore.settings.get().indicators.map((instance) => {
      if (instance.sourceKind === 'builtin') return instance;
      if (
        instance.sourceKind !== 'custom_tealchart_study' &&
        !previous.some((entry) => entry.id === instance.builtinId)
      )
        return instance;
      const definition = this._customTealscriptIndicators.find((entry) =>
        instance.sourceId ? entry.sourceId === instance.sourceId : entry.id === instance.builtinId,
      );
      if (!definition) return instance;

      let { paneId } = instance;
      const studyId = this._indicatorStudyMap.get(instance.id);
      const config = studyId ? this._indicatorConfigMap.get(studyId) : undefined;
      if (studyId && config) {
        const study = this._chartApi.getStudies().get(studyId);
        if (study) {
          study.name = definition.name;
          study.isOverlay = definition.overlay;
        }
        this._indicatorConfigMap.set(studyId, definition);
        if (config.overlay !== definition.overlay) {
          this._paneManager.removeIndicator(studyId);
          this._paneManager.addIndicator({
            indicatorId: studyId,
            overlay: definition.overlay,
            yAxisRange: definition.yAxisRange,
            paneId: paneId ?? createIndicatorPaneId(instance.id),
          });
          changed = true;
        }
        // While the layout's panes cannot be read, where it runs is a guess that must not be saved.
        if (!this._unreadLayoutPanes) paneId = this._paneManager.getPaneForIndicator(studyId)?.id;
        if (config.code !== definition.code && this._tealScriptManager) {
          const inputs = this._chartApi.getStudyById(studyId)?.getInputs() ?? instance.inputs;
          this._indicatorDeclarationMap.delete(studyId);
          void this._tealScriptManager.addScript(studyId, definition.code, inputs).catch((error) => {
            if (this._disposed || this._indicatorConfigMap.get(studyId)?.code !== definition.code) return;
            console.error(`Failed to update indicator ${definition.name}`, error);
          });
          this._tealScriptManager.setScriptVisibility(studyId, instance.isVisible);
          changed = true;
        }
      }

      if (
        instance.paneId === paneId &&
        instance.name === definition.name &&
        instance.builtinId === definition.id &&
        instance.sourceKind === definition.sourceKind &&
        instance.sourceId === definition.sourceId &&
        instance.sourceHash === definition.sourceHash
      )
        return instance;
      changed = true;
      return {
        ...instance,
        name: definition.name,
        builtinId: definition.id,
        sourceKind: definition.sourceKind,
        sourceId: definition.sourceId,
        sourceHash: definition.sourceHash,
        paneId,
      };
    });
    const placed = this._unreadLayoutPanes ? instances : this._assignPanes(instances);
    if (changed || placed.some((instance, index) => instance !== instances[index])) {
      this._saveIndicators(placed);
      this._scheduler.markDirty(DIRTY.FULL);
    }
    if (!this.sharesIndicators) this._readPaneNumbers();
    this._sharedSession?.handleAvailableIndicators();
  }

  setCustomIndicatorEditor(actions: CustomIndicatorEditorActions | undefined): void {
    this._customIndicatorEditor = actions;
    this._ui?.setCustomIndicatorEditor(actions);
  }

  /** Says whether the chart's data is live, which the legend's status dot shows. True until told otherwise. */
  setDataLive(live: boolean): void {
    this._ui?.setDataLive(live);
  }

  /**
   * Update the last-trade price line from latest bar data
   */
  private _updateLastTradeLine(): void {
    if (!this._ui) return;
    const latestBar = this._bars.length > 0 ? this._bars[this._bars.length - 1] : null;
    const lastTradeLine = buildLastTradePriceLine({
      latestBar,
      interval: this._displayedInterval(),
      resampledBarCloseTime: this._resampledBarCloseTime,
      clockOffsetMs: readClockOffsetMs(this._options.clockOffsetMs),
      pricePrecision: this._renderOptions?.pricePrecision,
      upColor: this._renderOptions?.upColor,
      downColor: this._renderOptions?.downColor,
      renderLineOnCanvas: true,
    });
    this._ui.setPriceLines(lastTradeLine ? [lastTradeLine] : []);
  }

  /**
   * Handle adding a built-in indicator
   */
  private async _handleAddIndicator(indicator: BuiltinIndicator): Promise<IStudyApi | null> {
    if (this._disposed) return null;
    if (isTealchartIndicatorAuditEnabled()) {
      console.info('[tealchart:indicator-audit] picker add requested', {
        id: indicator.id,
        name: indicator.name,
        sourceKind: indicator.sourceKind ?? 'builtin',
        category: indicator.category,
        overlay: indicator.overlay,
        isJailbreak: isJailbreakIndicator(indicator),
        hasCode: indicator.code.length > 0,
        codeLength: indicator.code.length,
      });
    }

    // Handle jailbreak indicators
    if (isJailbreakIndicator(indicator)) {
      this._handleAddJailbreakIndicator(indicator);
      return null;
    }

    if (!this._tealScriptManager) {
      this._logger?.warn(LogCategory.Indicators, 'Tealscript not available - cannot add indicator');
      return null;
    }

    // Generate a persistent instance ID
    const isCustom = indicator.sourceKind === 'custom_tealchart_study';
    const instanceId = generateIndicatorId(isCustom ? UNLISTED_INDICATOR_ID : indicator.id);
    this._noteIndicatorRequest(instanceId);
    const restoreGeneration = this._indicatorRestoreGeneration;

    try {
      const studyApi = await this._chartApi.createStudy(
        indicator.code,
        indicator.overlay,
        false,
        getNewIndicatorState(indicator).inputs,
        {},
        {
          displayName: this._getInstanceName(indicator),
          indicatorId: instanceId,
          paneId: createIndicatorPaneId(instanceId),
        },
      );
      if (!studyApi) return null;
      const studyId = studyApi.getId();
      if (this._disposed || restoreGeneration !== this._indicatorRestoreGeneration) {
        this._chartApi.removeStudy(studyId);
        return null;
      }

      this._indicatorStudyMap.set(instanceId, studyId);
      this._studyInstanceMap.set(studyId, instanceId);
      this._indicatorConfigMap.set(studyId, indicator);
      this._persistAddIndicator(instanceId, indicator);
      if (indicator.sourceKind === 'custom_tealchart_study') {
        this.setCustomTealscriptIndicators(this._customTealscriptIndicators);
      }
      this._scheduler.markDirty(DIRTY.FULL);
      if (isTealchartIndicatorAuditEnabled()) {
        console.info('[tealchart:indicator-audit] picker add study resolved', {
          requestedId: indicator.id,
          instanceId,
          studyId,
          name: indicator.name,
        });
      }
      return { ...studyApi, remove: () => this._handleRemoveIndicator(studyId) };
    } catch (error) {
      if (isTealchartIndicatorAuditEnabled()) {
        console.error('[tealchart:indicator-audit] picker add study failed', {
          requestedId: indicator.id,
          instanceId,
          name: indicator.name,
          error,
        });
      }
      this._logger?.error(LogCategory.Indicators, `Failed to add indicator ${indicator.name}`, error);
      return null;
    }
  }

  /**
   * Handle adding a jailbreak (canvas-drawing) indicator
   */
  private _handleAddJailbreakIndicator(indicator: BuiltinIndicator): void {
    if (!this._jailbreakManager || !indicator.jailbreak) {
      this._logger?.warn(LogCategory.Indicators, 'Jailbreak manager not available or indicator not jailbreak');
      return;
    }

    const factory = this._options.jailbreakIndicatorFactories?.[indicator.id];
    if (!factory) {
      this._logger?.warn(LogCategory.Indicators, `No factory for jailbreak indicator: ${indicator.id}`);
      return;
    }

    const instanceId = generateIndicatorId(indicator.id);
    this._noteIndicatorRequest(instanceId);
    const barsIndicator = factory();
    const settings = this._buildJailbreakSettings(indicator, {});
    const behindCandles = indicator.jailbreak.behindCandles ?? false;

    if (isTealchartIndicatorAuditEnabled()) {
      console.info('[tealchart:indicator-audit] jailbreak register requested', {
        id: indicator.id,
        instanceId,
        name: indicator.name,
        className: barsIndicator.constructor?.name ?? null,
        behindCandles,
        settingKeys: Object.keys(settings),
        barCount: this._bars.length,
      });
    }

    this._jailbreakManager.register(instanceId, barsIndicator, settings, behindCandles);
    this._jailbreakInstanceIds.add(instanceId);

    // Store indicator config for pane lookup
    this._indicatorConfigMap.set(instanceId, indicator);

    // Persist to settings (inputs get the defaults)
    this._persistAddIndicator(instanceId, indicator);

    // Propagate jailbreak manager to rendering pipeline
    this._ui?.setJailbreakManager(this._jailbreakManager);

    this._scheduler.markDirty(DIRTY.FULL);

    if (isTealchartIndicatorAuditEnabled()) {
      console.info('[tealchart:indicator-audit] jailbreak register succeeded', {
        id: indicator.id,
        instanceId,
        managerSize: this._jailbreakManager.size,
      });
    }
  }

  /**
   * Mark the layout as having unsaved changes and schedule auto-save
   */
  /**
   * Context the settings modal writes through.
   *
   * Built here rather than in the UI layer because two of the four operations
   * are private to the widget: marking the layout dirty, and pushing a changed
   * setting into _renderOptions so it actually draws. A modal that only wrote
   * to the store would persist a setting the chart never applied.
   */
  private _createChartSettingsContext(): ChartSettingsControlContext {
    return {
      getSettings: () => this._getCurrentSettings(),
      setSetting: (key, value) => {
        setMapStoreKey(this._chartStore?.settings, key, value);
        if (key === 'showVolume') {
          this._mergeRenderOptions({ showVolume: Boolean(value) });
          this._scheduler.markDirty(DIRTY.OPTIONS | DIRTY.FULL);
        }
        if (key === 'showIndicatorOutputAxisLabels') {
          this._mergeRenderOptions({ showIndicatorOutputAxisLabels: Boolean(value) });
          this._scheduler.markDirty(DIRTY.OPTIONS | DIRTY.FULL);
        }
      },
      setChartProperties: (properties) => {
        this._chartStore?.settings.setKey('chartProperties', properties);
        if (properties) {
          this._setRenderOptions(applyChartOverridesToRenderOptions(this._renderOptions, properties));
          this._scheduler.markDirty(DIRTY.OPTIONS | DIRTY.FULL);
        }
      },
      markLayoutDirty: () => this._markDirty(),
    };
  }

  /** Theme + host options, before any persisted or imperative overrides. */
  private _baseRenderOptions(): Partial<RenderOptions> {
    return {
      showIndicatorOutputAxisLabelTitles: false,
      ...mergeChartThemeRenderOptions(this._options.theme, this._options.renderOptions),
    };
  }

  /**
   * The layout saves the main pane's auto scale from the store; the viewport controller
   * is what the chart does. Copies the controller's state over, true when it changed.
   */
  private _syncAutoScaleSetting(): boolean {
    const autoScale = this._viewportController.isAutoScaleSetting('main');
    if (!this._chartStore || this._chartStore.settings.get().autoScale === autoScale) return false;
    this._chartStore.settings.setKey('autoScale', autoScale);
    return true;
  }

  private _markDirty(): void {
    if (!this._chartStore) return;
    this._layoutEditRevision += 1;
    this._chartStore.isDirty.set(true);
    this._scheduleAutoSave();
  }

  /**
   * Schedule auto-save after the configured delay.
   * Always fires when adapter is available — creates a new default layout
   * for fresh clients, or updates the existing layout.
   */
  private _scheduleAutoSave(): void {
    // Clear any existing timer
    if (this._autoSaveTimer) {
      clearTimeout(this._autoSaveTimer);
      this._autoSaveTimer = null;
    }

    // Only auto-save if enabled and we have an adapter
    const delay = this._options.auto_save_delay;
    if (!delay || delay <= 0 || !this._options.save_load_adapter) {
      return;
    }

    if (!this._chartStore) return;

    // Schedule auto-save (works for both existing and fresh layouts)
    this._autoSaveTimer = setTimeout(() => {
      this._handleAutoSave();
    }, delay * 1000);
  }

  /**
   * Auto-save the current layout
   */
  private _handleAutoSave(): void {
    this._autoSaveTimer = null;

    if (!this._chartStore || !this._options.save_load_adapter) return;

    // Check if still dirty
    const isDirty = this._chartStore.isDirty.get();
    if (!isDirty) {
      return;
    }
    // Saving now would replace a layout this chart has not read yet. Its load saves afterwards.
    if (this._isStartupLayoutOwed()) return;
    // Asked already: only a choice or the Save button tries again.
    if (this._layoutConflict === String(this._chartStore.currentLayout.get().layoutId)) return;
    // A pick writes these edits itself, and schedules this again if it leaves any.
    if (this._layoutSelectionPending) return;
    // Waits for the write still running, then saves everything edited since in one go.
    if (this._awaitsLayoutWrite(this._options.save_load_adapter)) {
      if (this._chartStore.saveStatus.get() === 'idle') {
        this._chartStore.saveStatus.set('saving');
        this._scheduler.markDirty(DIRTY.FULL);
      }
      this._scheduleAutoSave();
      return;
    }
    void this._saveChartToItsLayout();
  }

  private _saveChartToItsLayout(): Promise<boolean> {
    const { layoutId, layoutName } = this._chartStore?.currentLayout.get() ?? {};
    if (layoutId && layoutName) return this._updateSavedLayout(String(layoutId), layoutName);
    return this._createSavedLayout(DEFAULT_LAYOUT_NAME, true);
  }

  /** The Save As that takes the chart once it lands, for as long as it may still be answered in time. */
  private _pendingSaveAs(): { answered?: Promise<unknown>; timeLeft: number } | null {
    const creation = this._layoutCreation;
    if (!creation || creation.first || creation.selection !== this._layoutSelectionRevision) return null;
    const timeLeft = creation.startedAt + LAYOUT_ANSWER_LIMIT_MS - Date.now();
    return timeLeft > 0 ? { answered: creation.answered, timeLeft } : null;
  }

  /** True while a running write decides what the next autosave should hold, or where it goes. */
  private _awaitsLayoutWrite(adapter: ISaveLoadAdapter): boolean {
    const layoutId = this._chartStore?.currentLayout.get().layoutId ?? null;
    if (isLayoutWritePending(adapter, layoutId)) return true;
    // A Save As that never ends must not stop autosave. A second first layout would be a duplicate.
    if (this._pendingSaveAs()) return true;
    const creation = this._layoutCreation;
    return creation?.selection === this._layoutSelectionRevision && creation.first && layoutId === null;
  }

  private _autoSaves(): boolean {
    const { auto_save_delay: delay, save_load_adapter: adapter } = this._options;
    return Boolean(adapter && delay && delay > 0);
  }

  /** Edits autosave has still to write, an open text edit included. */
  private _hasEditsToAutoSave(): boolean {
    if (!this._autoSaves() || this._isStartupLayoutOwed()) return false;
    this._settleUserDrawingText();
    if (!this._chartStore?.isDirty.get()) return false;
    return (
      Boolean(this._chartStore.currentLayout.get().layoutId) || this._deletedLayoutEdit !== this._layoutEditRevision
    );
  }

  /** Autosaves now rather than after the delay. False when the edits could not be saved. */
  private async _autoSaveNow(): Promise<boolean> {
    if (!this._hasEditsToAutoSave()) return true;
    try {
      // An older write must not land on top of this one, for as long as it may still be answered in time.
      const { save_load_adapter: adapter } = this._options;
      while (this._layoutSave && this._awaitsLayoutWrite(adapter!))
        await withTimeLimit(this._layoutSave, LAYOUT_ANSWER_LIMIT_MS);
      if (this._disposed || !this._hasEditsToAutoSave()) return true;
      if (this._autoSaveTimer) clearTimeout(this._autoSaveTimer);
      this._autoSaveTimer = null;
      return await withTimeLimit(this._saveChartToItsLayout(), LAYOUT_ANSWER_LIMIT_MS);
    } catch {
      if (this._disposed) return false;
      // It may still land. Until then nobody knows what is stored.
      this._chartStore?.saveStatus.set('error');
      this._scheduler.markDirty(DIRTY.FULL);
      return false;
    }
  }

  private _updateSavedLayout(layoutId: string, currentName: string): Promise<boolean> {
    const settings = this._getCurrentSettings();
    const layoutName = this._layoutRenames.get(layoutId) ?? currentName;
    const edit = this._layoutEditRevision;
    const onRepeat = (answer: Promise<unknown>) => this._trackRepeatedSave(layoutId, edit, answer);
    return this._trackLayoutSave(layoutName, layoutId, async (adapter) => {
      const { updateTealchartLayout } = await import('./transformer');
      return updateTealchartLayout(layoutId, settings, layoutName, adapter, onRepeat);
    });
  }

  /** An older save may have replaced this one, so its edits are unsaved until it has been stored once more. */
  private _trackRepeatedSave(layoutId: string, edit: number, answer: Promise<unknown>): void {
    const { layoutId: held, layoutName } = this._chartStore?.currentLayout.get() ?? {};
    if (this._disposed || held == null || String(held) !== layoutId) return;
    this._savedLayoutEdit = null;
    this._chartStore!.isDirty.set(true);
    void this._trackLayoutSave(layoutName ?? DEFAULT_LAYOUT_NAME, layoutId, () => answer.then(() => layoutId), edit);
  }

  private _createSavedLayout(layoutName: string, first: boolean): Promise<boolean> {
    const settings = this._getCurrentSettings();
    const creation = { selection: this._layoutSelectionRevision, first, startedAt: Date.now() };
    this._layoutCreation = creation;
    const saving = this._trackLayoutSave(layoutName, first ? null : undefined, async (adapter) => {
      const { saveTealchartLayout } = await import('./transformer');
      return saveTealchartLayout(settings, layoutName, adapter);
    }).finally(() => {
      if (this._layoutCreation === creation) this._layoutCreation = null;
    });
    this._layoutCreation.answered = saving;
    return saving;
  }

  /**
   * A finished save reports on the chart only while it still holds the layout that was saved: `savedOver`,
   * null for none. Undefined is a Save As, which takes the chart from whatever layout it holds.
   */
  private _trackLayoutSave(
    layoutName: string,
    savedOver: string | null | undefined,
    save: (adapter: ISaveLoadAdapter) => Promise<string>,
    edit = this._layoutEditRevision,
  ): Promise<boolean> {
    const adapter = this._options.save_load_adapter;
    if (!this._chartStore || !adapter) return Promise.resolve(false);
    const selection = this._layoutSelectionRevision;
    const nameBefore = this._chartStore.currentLayout.get().layoutName;
    const heldLayout = () => {
      const { layoutId } = this._chartStore?.currentLayout.get() ?? {};
      return layoutId == null ? null : String(layoutId);
    };
    const before = heldLayout();
    this._chartStore.saveStatus.set('saving');
    this._scheduler.markDirty(DIRTY.FULL);

    // After the chart is removed, its store belongs to the chart that replaces it.
    const isCurrent = () => {
      if (this._disposed) return false;
      const sameLayout = savedOver === undefined || savedOver === heldLayout();
      if (sameLayout && selection === this._layoutSelectionRevision) return true;
      if (this._layoutSave === running && this._chartStore?.saveStatus.get() === 'saving') {
        this._chartStore.saveStatus.set('idle');
        this._scheduler.markDirty(DIRTY.FULL);
      }
      return false;
    };
    const running: Promise<boolean> = save(adapter)
      .then((layoutId) => {
        if (!this._chartStore) return true;
        // An overtaken save ends with the newer one, which has reported its later edits already.
        const saved = this._savedLayoutEdit;
        const newest = saved?.layoutId === String(layoutId) ? Math.max(saved.edit, edit) : edit;
        this._savedLayoutEdit = { layoutId: String(layoutId), edit: newest };
        // Edits made since are not in this layout, even when a save has put them in the one before it.
        const edited = newest !== this._layoutEditRevision;
        // A layout saved as the chart went away is still the one to open next, unless another chart took over.
        const untouched = before === heldLayout() && selection === this._layoutSelectionRevision;
        if (this._disposed && untouched && this._ownsChartStore()) {
          this._chartStore.currentLayout.set({ layoutId, layoutName });
          if (!edited) this._chartStore.isDirty.set(false);
        }
        if (!isCurrent()) return true;
        this._initialLayoutLoaded = true;
        // A rename may have gone past this save.
        const { layoutName: nameNow } = this._chartStore.currentLayout.get();
        const shownName = savedOver != null && nameNow && nameNow !== nameBefore ? nameNow : layoutName;
        this._chartStore.currentLayout.set({ layoutId, layoutName: shownName });
        this._chartStore.isDirty.set(edited);
        if (edited && !this._autoSaveTimer) this._scheduleAutoSave();
        this._showSaveSuccess();
        this._ui?.setCurrentLayout(layoutId, shownName);
        return true;
      })
      .catch((error) => {
        this._logger?.error(LogCategory.Layout, 'Failed to save layout', error);
        if (!this._chartStore || !isCurrent()) return false;
        this._chartStore.saveStatus.set('error');
        this._scheduler.markDirty(DIRTY.FULL);
        if (savedOver != null && isStoreConflict(error)) void this._settleLayoutConflict(savedOver, layoutName);
        return false;
      })
      .finally(() => {
        if (this._layoutSave === running) this._layoutSave = null;
      });
    this._layoutSave = running;
    return running;
  }

  /** The stored layout is newer than the one on the chart. Nothing is written over it until the user has chosen. */
  private async _settleLayoutConflict(layoutId: string, layoutName: string): Promise<void> {
    this._layoutConflict = layoutId;
    const choice = await this._ui?.requestChoice({
      title: 'This layout was changed elsewhere',
      message: `"${layoutName}" was saved from another window or device after you opened it here. Your changes here are not saved yet.`,
      choices: [
        { id: 'load', label: 'Load the newer one' },
        { id: 'copy', label: 'Save mine as a copy' },
      ],
    });
    const held = this._chartStore?.currentLayout.get().layoutId;
    if (this._disposed || held == null || String(held) !== layoutId) return;
    if (choice === 'copy') this._handleSaveAsLayout(`${layoutName} (copy)`);
    if (choice === 'load') {
      this._settleUserDrawingText();
      this._chartStore!.isDirty.set(false);
      this._handleLoadLayoutById(layoutId);
    }
  }

  /**
   * Another window or device saved a layout. This chart takes it in when nothing here is unsaved or in hand, and
   * tries again until then. Unsaved edits that the store refuses ask the user instead.
   */
  private _handleLayoutChangedElsewhere(change: ChangedLayout): void {
    if (this._disposed || !this._holdsLayout(change.chartId)) return;
    if (this._changedElsewhereTimer) clearTimeout(this._changedElsewhereTimer);
    this._changedElsewhereTimer = null;
    this._changedElsewhere = change;
    const revision = this._layoutSelectionRevision;
    const canTakeIn = () =>
      !this._disposed &&
      this._changedElsewhere === change &&
      this._holdsLayout(change.chartId) &&
      revision === this._layoutSelectionRevision;
    const again = () => {
      if (!canTakeIn() || this._changedElsewhereTimer) return;
      this._changedElsewhereTimer = setTimeout(() => this._handleLayoutChangedElsewhere(change), CHANGED_LAYOUT_RETRY_MS);
    };
    if (this._isLayoutInUse()) return again();

    Promise.all([change.read(), import('./transformer')])
      .then(([stored, { parseLayout }]) => {
        if (!stored || !canTakeIn()) return;
        if (this._isLayoutInUse()) return again();
        const { data, warnings, contentUnavailable } = parseLayout(stored.content);
        if (contentUnavailable) throw new Error(warnings.join('; '));
        stored.accept();
        this._takeInLayout(data);
      })
      .catch((error) => this._logger?.error(LogCategory.Layout, 'Failed to read a layout changed elsewhere', error));
  }

  private _holdsLayout(layoutId: string): boolean {
    const held = this._chartStore?.currentLayout.get().layoutId;
    return held != null && String(held) === layoutId;
  }

  /** Whether taking in another copy of the layout now could lose an edit or pull a drawing out of the user's hand. */
  private _isLayoutInUse(): boolean {
    return Boolean(
      this._isStartupLayoutOwed() ||
        this._layoutSelectionPending ||
        this._layoutSave ||
        this._chartStore?.isDirty.get() ||
        this._userDrawingEditDrag ||
        this._userDrawingState.textEdit ||
        this._sharedSession?.isActive,
    );
  }

  /** Shows what another device changed in this layout. The view, the timeframe and the selection stay. */
  private _takeInLayout(saved: ChartSettings): void {
    const settings = this._nameLayoutPanes(saved);
    const before = this._chartStore!.settings.get().indicators;
    this._applyLayoutSettings(settings);
    if (!isSameSharedValue(before, settings.indicators)) this._replaceRuntimeIndicators(settings.indicators);
    this._marketDrawings = readLayoutDrawings(settings);
    const state = replaceShownDrawings(this._userDrawingState, this._takeMarketDrawings());
    this._storeMarketDrawings(state);
    if (!isUserDrawingLayoutStateEqual(this._userDrawingState, state)) {
      this.setUserDrawingState(state, { markLayoutDirty: false, notifyCommand: true, source: 'layout' });
    }
    this._scheduler.markDirty(DIRTY.FULL);
  }

  private _ownsChartStore(): boolean {
    return Boolean(this._chartStore) && chartStoreOwners.get(this._chartStore!) === this;
  }

  /** Writes the defaults of the settings a study has no value for into its inputs, which its legend row lists. */
  private _fillDefaultInputs(studyId: string, inputDefs: InputDefinition[]): void {
    const study = this._chartApi.getStudyById(studyId);
    if (!study) return;
    const currentInputs = study.getInputs();
    const defaultInputs: Record<string, unknown> = {};
    for (const def of inputDefs) {
      // A source's default comes as its price, not its name, so there is nothing to show.
      if (def.type === 'source' && typeof def.defval !== 'string') continue;
      if (!(def.id in currentInputs)) defaultInputs[def.id] = def.defval;
    }
    if (Object.keys(defaultInputs).length === 0) return;
    study.setInputs({ ...currentInputs, ...defaultInputs });
    this._scheduler.markDirty(DIRTY.PLOTS);
  }

  private _getInstanceName(indicator: BuiltinIndicator): string {
    return getIndicatorById(indicator.id) === indicator ? getIndicatorInstanceName(indicator.id) : indicator.name;
  }

  /** The saved format sorts by this time, so it has to follow the requests and not the loading of the scripts. */
  private _noteIndicatorRequest(instanceId: string): void {
    const last = Math.max(0, ...this._indicatorAddTimes.values());
    this._indicatorAddTimes.set(instanceId, Math.max(Date.now(), last + 1));
  }

  /**
   * Persist a new indicator to settings
   */
  private _persistAddIndicator(instanceId: string, indicator: BuiltinIndicator): void {
    if (!this._chartStore) return;

    // For jailbreak indicators, persist the defaults so the settings modal shows correct values
    const newState = getNewIndicatorState(indicator);

    const currentIndicators = this._chartStore.settings.get().indicators;
    const newInstance: IndicatorInstance = {
      id: instanceId,
      name: this._getInstanceName(indicator),
      builtinId: indicator.id,
      sourceKind: indicator.sourceKind ?? 'builtin',
      sourceId: indicator.sourceId,
      sourceHash: indicator.sourceHash,
      ...newState,
      inputs: { ...newState.inputs, ...indicator.jailbreak?.defaults },
      isVisible: true,
      createdAt: this._indicatorAddTimes.get(instanceId) ?? Date.now(),
    };
    const [placed] = assignIndicatorPanes([newInstance], () => indicator);

    // In the order they were asked for, as their panes are, whichever script loads first.
    const later = currentIndicators.findIndex(
      ({ id }) => (this._indicatorAddTimes.get(id) ?? -Infinity) > newInstance.createdAt,
    );
    const indicators = [...currentIndicators];
    indicators.splice(later < 0 ? indicators.length : later, 0, placed!);
    this._saveIndicators(indicators);
  }

  /** In a shared session the indicators are the room's, so the layout has nothing to save. */
  private _saveIndicators(indicators: IndicatorInstance[]): void {
    this._chartStore!.settings.setKey('indicators', indicators);
    if (!this.sharesIndicators) this._markDirty();
  }

  /**
   * Handle toggling indicator visibility
   */
  private _handleToggleIndicator(indicatorId: string): void {
    // Check if this is a jailbreak indicator (indicatorId IS the instanceId)
    if (this._jailbreakInstanceIds.has(indicatorId)) {
      this._handleToggleJailbreakIndicator(indicatorId);
      return;
    }

    // Toggle visibility on both the API (for UI state) and TealscriptManager (for plot rendering)
    this._chartApi.toggleStudyVisibility(indicatorId);
    this._tealScriptManager?.toggleScriptVisibility(indicatorId);

    // Persist visibility change
    this._persistToggleIndicatorVisibility(indicatorId);

    // Re-render to update the legend
    this._scheduler.markDirty(DIRTY.FULL);
  }

  /**
   * Toggle visibility for a jailbreak indicator
   */
  private _handleToggleJailbreakIndicator(instanceId: string): void {
    if (!this._jailbreakManager || !this._chartStore) return;

    const currentIndicators = this._chartStore.settings.get().indicators;
    const instance = currentIndicators.find((ind) => ind.id === instanceId);
    if (!instance) return;

    const newVisible = !instance.isVisible;

    if (newVisible) {
      // Re-register the indicator if it was hidden
      const builtin = this._getIndicatorById(instance.builtinId);
      if (builtin?.jailbreak) {
        const factory = this._options.jailbreakIndicatorFactories?.[builtin.id];
        if (factory) {
          const barsIndicator = factory();
          const settings = this._buildJailbreakSettings(builtin, instance.inputs);
          const behindCandles =
            (instance.inputs.behindCandles as boolean | undefined) ?? builtin.jailbreak.behindCandles ?? false;
          this._jailbreakManager.register(instanceId, barsIndicator, settings, behindCandles);
        }
      }
    } else {
      // Unregister to hide
      this._jailbreakManager.unregister(instanceId);
    }

    // Persist
    const updatedIndicators = currentIndicators.map((ind) =>
      ind.id === instanceId ? { ...ind, isVisible: newVisible } : ind,
    );
    this._saveIndicators(updatedIndicators);
    this._scheduler.markDirty(DIRTY.FULL);
  }

  /**
   * Persist indicator visibility toggle
   */
  private _persistToggleIndicatorVisibility(studyId: string): void {
    if (!this._chartStore) return;

    const instanceId = this._studyInstanceMap.get(studyId);
    if (!instanceId) return;

    const currentIndicators = this._chartStore.settings.get().indicators;
    const updatedIndicators = currentIndicators.map((ind) =>
      ind.id === instanceId ? { ...ind, isVisible: !ind.isVisible } : ind,
    );

    this._saveIndicators(updatedIndicators);
  }

  /**
   * Handle removing an indicator
   */
  private _handleRemoveIndicator(indicatorId: string): void {
    // Check if this is a jailbreak indicator
    if (this._jailbreakInstanceIds.has(indicatorId)) {
      this._handleRemoveJailbreakIndicator(indicatorId);
      return;
    }

    // Persist removal
    this._persistRemoveIndicator(indicatorId);

    // Clean up tracking maps
    const instanceId = this._studyInstanceMap.get(indicatorId);
    if (instanceId) {
      this._indicatorStudyMap.delete(instanceId);
    }
    this._studyInstanceMap.delete(indicatorId);
    this._indicatorConfigMap.delete(indicatorId);
    this._indicatorDeclarationMap.delete(indicatorId);

    // Remove from pane manager
    this._paneManager.removeIndicator(indicatorId);

    // Remove the study via the API
    this._chartApi.removeStudy(indicatorId);
    // Re-render to update the legend
    this._scheduler.markDirty(DIRTY.FULL);
  }

  /**
   * Handle removing a jailbreak indicator
   */
  private _handleRemoveJailbreakIndicator(instanceId: string): void {
    if (!this._chartStore) return;

    // Unregister from jailbreak manager
    this._jailbreakManager?.unregister(instanceId);
    this._jailbreakInstanceIds.delete(instanceId);
    this._indicatorConfigMap.delete(instanceId);
    this._indicatorDeclarationMap.delete(instanceId);

    // Remove from persisted settings
    const currentIndicators = this._chartStore.settings.get().indicators;
    const updatedIndicators = currentIndicators.filter((ind) => ind.id !== instanceId);
    this._saveIndicators(updatedIndicators);
    this._scheduler.markDirty(DIRTY.FULL);
  }

  /**
   * Persist indicator removal
   */
  private _persistRemoveIndicator(studyId: string): void {
    if (!this._chartStore) return;

    const instanceId = this._studyInstanceMap.get(studyId);
    if (!instanceId) return;

    const currentIndicators = this._chartStore.settings.get().indicators;
    const updatedIndicators = currentIndicators.filter((ind) => ind.id !== instanceId);

    this._saveIndicators(updatedIndicators);
  }

  /**
   * Get input definitions for a study (or jailbreak indicator instance)
   */
  getStudyInputDefinitions(studyId: string): import('@tealstreet/tealscript').InputDefinition[] {
    // Check if this is a jailbreak indicator
    if (this._jailbreakInstanceIds.has(studyId)) {
      return this._getJailbreakInputDefinitions(studyId);
    }
    return this._tealScriptManager?.getInputDefinitions(studyId) ?? [];
  }

  /**
   * Get input definitions for a jailbreak indicator instance
   */
  private _getJailbreakInputDefinitions(instanceId: string): import('@tealstreet/tealscript').InputDefinition[] {
    if (!this._chartStore) return [];

    const instance = this._chartStore.settings.get().indicators.find((ind) => ind.id === instanceId);
    if (!instance) return [];

    const builtin = this._getIndicatorById(instance.builtinId);
    if (!builtin?.jailbreak) return [];

    return jailbreakInputsToInputDefinitions(builtin.jailbreak.inputs);
  }

  private _getTealscriptRuntimeOptions(options?: TealchartWidgetOptions): TealscriptRuntimeOptions {
    const symbolInfo = this._symbolInfo;
    const pricescale = symbolInfo?.pricescale && symbolInfo.pricescale > 0 ? symbolInfo.pricescale : undefined;
    const minmov = symbolInfo?.minmov && symbolInfo.minmov > 0 ? symbolInfo.minmov : 1;

    return {
      backend: {
        executionBackendOverride: options?.tealscriptExecutionBackend,
      },
      syminfo: {
        ticker: symbolInfo?.ticker ?? symbolInfo?.name ?? this._symbol,
        description: symbolInfo?.description ?? symbolInfo?.name ?? this._symbol,
        type: symbolInfo?.type ?? undefined,
        timezone: symbolInfo?.timezone ?? 'UTC',
        ...(pricescale !== undefined
          ? {
              pricescale,
              mintick: minmov / pricescale,
            }
          : {}),
      },
      timeframe: createTealscriptTimeframeInfo(this._interval),
    };
  }

  /**
   * Set input values for a study (or jailbreak indicator instance)
   */
  setStudyInputs(studyId: string, inputs: Record<string, unknown>): void {
    // Check if this is a jailbreak indicator
    if (this._jailbreakInstanceIds.has(studyId)) {
      this._setJailbreakInputs(studyId, inputs);
      return;
    }

    if (this._tealScriptManager) {
      this._applyStudyInputs(studyId, inputs);

      // Persist inputs change
      this._persistUpdateIndicatorInputs(studyId, inputs);

      // Re-render to update the legend
      this._scheduler.markDirty(DIRTY.FULL);
    }
  }

  private _applyStudyInputs(studyId: string, inputs: Record<string, unknown>): void {
    const study = this._chartApi.getStudyById(studyId);
    // The study and its save merge these in, so the script has to run with the same set.
    this._tealScriptManager?.setInputs(studyId, { ...study?.getInputs(), ...inputs });
    // Also update the API's study state
    study?.setInputs(inputs);
  }

  /**
   * Set inputs for a jailbreak indicator and update its registration
   */
  private _setJailbreakInputs(instanceId: string, inputs: Record<string, unknown>): void {
    if (!this._jailbreakManager || !this._chartStore) return;

    const instance = this._chartStore.settings.get().indicators.find((ind) => ind.id === instanceId);
    if (!instance) return;

    const builtin = this._getIndicatorById(instance.builtinId);
    if (!builtin?.jailbreak) return;

    // Merge new inputs with existing
    const mergedInputs = { ...instance.inputs, ...inputs };

    // Rebuild settings and update the jailbreak manager
    const settings = this._buildJailbreakSettings(builtin, mergedInputs);
    this._jailbreakManager.updateSettings(instanceId, settings);

    // Handle behindCandles change: need to re-register since behindCandles is set at register time
    const newBehindCandles =
      (mergedInputs.behindCandles as boolean | undefined) ?? builtin.jailbreak.behindCandles ?? false;
    const factory = this._options.jailbreakIndicatorFactories?.[builtin.id];
    if (factory && instance.isVisible) {
      const barsIndicator = factory();
      this._jailbreakManager.unregister(instanceId);
      this._jailbreakManager.register(instanceId, barsIndicator, settings, newBehindCandles);
    }

    // Persist
    const currentIndicators = this._chartStore.settings.get().indicators;
    const updatedIndicators = currentIndicators.map((ind) =>
      ind.id === instanceId ? { ...ind, inputs: mergedInputs } : ind,
    );
    this._saveIndicators(updatedIndicators);
    this._scheduler.markDirty(DIRTY.FULL);
  }

  /**
   * Persist indicator inputs update
   */
  private _persistUpdateIndicatorInputs(studyId: string, inputs: Record<string, unknown>): void {
    if (!this._chartStore) return;

    const instanceId = this._studyInstanceMap.get(studyId);
    if (!instanceId) return;

    const currentIndicators = this._chartStore.settings.get().indicators;
    const updatedIndicators = currentIndicators.map((ind) =>
      ind.id === instanceId ? { ...ind, inputs: { ...ind.inputs, ...inputs } } : ind,
    );

    this._saveIndicators(updatedIndicators);
  }

  /**
   * Set style overrides for a study's plots
   */
  setStudyStyleOverrides(studyId: string, styleOverrides: PlotStyleOverride[]): void {
    // Persist style overrides
    this._persistUpdateIndicatorStyles(studyId, styleOverrides);

    // Re-render to apply the new styles
    this._scheduler.markDirty(DIRTY.FULL);
  }

  /**
   * Persist indicator style overrides
   */
  private _persistUpdateIndicatorStyles(studyId: string, styleOverrides: PlotStyleOverride[]): void {
    if (!this._chartStore) return;

    const instanceId = this._studyInstanceMap.get(studyId);
    if (!instanceId) return;

    const currentIndicators = this._chartStore.settings.get().indicators;
    const updatedIndicators = currentIndicators.map((ind) =>
      ind.id === instanceId ? { ...ind, styleOverrides } : ind,
    );

    this._saveIndicators(updatedIndicators);
  }

  /**
   * Handle opening indicator settings modal
   */
  private _handleSettingsIndicator(_indicatorId: string): void {
    // This is handled by ChartContainer state, which will call getStudyInputDefinitions
    // and render the modal. The settings save callback will call setStudyInputs.
  }

  private _getContainerSize(): { width: number; height: number } {
    if (this._options.fullscreen) {
      return {
        width: window.innerWidth,
        height: window.innerHeight,
      };
    }

    if (this._options.autosize) {
      const rect = this._container.getBoundingClientRect();
      return {
        width: rect.width || DEFAULT_RENDER_OPTIONS.width,
        height: rect.height || DEFAULT_RENDER_OPTIONS.height,
      };
    }

    return {
      width: DEFAULT_RENDER_OPTIONS.width,
      height: DEFAULT_RENDER_OPTIONS.height,
    };
  }

  // ============================================================================
  // Symbol/Interval Change Handlers
  // ============================================================================

  /**
   * Shared transition logic for symbol change, interval change, and resetData.
   * Handles the common pattern: stop gap detection → unsubscribe → set loading →
   * update state → schedule render (faded) → resolve symbol → load bars.
   *
   * Market and interval selections retain faded bars until the replacement
   * arrives. A venue rebind retires the previous source's bars immediately.
   */
  private _startDataLoad(options: {
    newSymbol?: string;
    newInterval?: ResolutionString;
    resolveSymbolName?: string; // The symbol name to pass to resolveSymbol (may include exchange prefix)
    reason: 'symbol' | 'interval' | 'reset';
  }): void {
    // While the drawings on the chart still belong to the market being left.
    if (options.newSymbol !== undefined) this._settleUserDrawingText();
    const resolveRequestId = ++this._resolveSymbolRequestId;
    this._cancelBarGapRepair();
    if (options.reason === 'reset') this._reportDatafeedRecovery('reset', 'reset-data');
    // Stop gap detection during transition
    this._gapDetectionManager?.stop();

    // Retire the listener before handing control to the datafeed.
    const previousSubscription = this._barSubscriptionGuid;
    this._barSubscriptionGuid = null;
    if (previousSubscription) this._barSource.unsubscribeBars(previousSubscription);

    // Measured on the bars still on screen, before the market changes under them (AGT-416).
    if (options.reason !== 'reset') {
      this._viewportController.handleMarketSwitch(this._captureMarketSwitchPlacement());
      this._placedEmptyViewport = false;
      // A hand-set indicator range belongs to the market it was set on, like the auto-scale flags.
      this._ui?.clearPaneYOverrides();
      this._syncAutoScaleSetting();
    }

    // Set loading state — old data stays visible but faded
    this._isLoadingBars = true;
    this._hasMoreHistoricalData = true;
    this._isLoadingMoreBars = false;
    this._clearQueuedLeftHistoryBackfill();

    const source = this._datafeed.getSourceIdentity?.();
    // The same symbol on another venue reaches the chart only as a reset.
    if (this._symbolInfo && source !== this._symbolInfoSource) this._chartApi.handleMarketChange();
    const previousMarket = this._currentMarketSymbol();
    const request = options.resolveSymbolName ?? options.newSymbol ?? this._requestedSymbol;
    const sourceMarket = getSourceMarketSymbol(request, source);
    if (options.newSymbol !== undefined) {
      this._symbol = options.newSymbol;
      this._requestedSymbol = request;
      if (sourceMarket) this._resolvedSymbolNames.set(request, sourceMarket);
      this._switchMarketDrawings(previousMarket);
      this._ui?.setSymbol(options.newSymbol);
    } else if (sourceMarket) {
      this._adoptMarketSymbol(sourceMarket);
    }

    // Update interval if changed
    if (options.newInterval !== undefined) {
      this._interval = options.newInterval;
      this._ui?.setInterval(options.newInterval, this._displayedInterval());
      // Sync interval to in-memory store (for auto-save via _getCurrentSettings)
      this._chartStore?.settings.setKey('interval', options.newInterval);
    }

    // Compared before stale bars are discarded, which rekeys the chart to the new market.
    if (this._loadFailure && this._barsMarketKey !== this._currentMarketKey()) this._loadFailure = null;

    if (sourceMarket && source !== this._symbolInfoSource && previousMarket !== this._currentMarketSymbol()) {
      if (this._bars.length > 0 && !this._barsAreForRequestedMarket()) this._discardStaleMarketBars();
      this._paintCachedBars();
    }

    // Schedule render for the new loading state
    this._scheduler.markDirty(DIRTY.CROSSHAIR);

    if (resolveRequestId !== this._resolveSymbolRequestId) return;
    const marketRequest = this._captureMarketRequest(source);
    const symbolInfoIsRequested = this._symbolInfoIsRequested();
    const symbolToResolve =
      (isNonEmptyString(this._requestedSymbol) ? this._requestedSymbol : null) ??
      getResolveSymbolName(
        symbolInfoIsRequested ? (this._symbolInfo as (LibrarySymbolInfo & { symbol?: string }) | null) : null,
        symbolInfoIsRequested ? this._symbol : this._requestedSymbol,
        this._initialResolveSymbol,
      );

    if (!symbolToResolve) {
      this._logger?.error(LogCategory.Datafeed, `Cannot resolve symbol (${options.reason})`, {
        symbol: this._symbol,
        initialResolveSymbol: this._initialResolveSymbol,
        symbolInfo: this._symbolInfo,
      });
      this._settleFailedLoad('symbolResolutionFailed');
      this._restoreSubscriptionAfterFailedReset(options.reason);
      return;
    }

    this._resolveAndLoad(symbolToResolve, marketRequest, options.reason);
  }

  /**
   * A `reset` that fails BEFORE `_loadBars` must still leave the chart
   * subscribed.
   *
   * `_startDataLoad` unsubscribes and nulls `_barSubscriptionGuid` at the top,
   * so both of its own failure exits — no symbol to resolve, and a
   * `resolveSymbol` that errors — leave the chart with nothing: no kline
   * listener, no re-armable one-shot reset, and no `DefaultDatafeed` watchdog,
   * since that lives inside `subscribeBars`. On a reconnect the replacement
   * exchange has an empty market list and `resolveSymbol` is exactly what fails,
   * so this is at least as likely as the getBars failure `_loadBars` covers.
   *
   * Only for `reason === 'reset'`. A symbol or interval change has already
   * written the NEW market into `_symbolInfo` while `_bars` still holds the old
   * one, and `_handleNewBar` has no market-key guard — re-subscribing there
   * would append the new symbol's ticks to the old symbol's series. A reset
   * re-subscribes the same symbol and interval it already had.
   */
  private _restoreSubscriptionAfterFailedReset(reason: 'symbol' | 'interval' | 'reset'): void {
    if (reason !== 'reset' || this._disposed || this._barSubscriptionGuid || !this._symbolInfo) return;
    // Retained metadata from a disconnected source cannot re-arm its subscription.
    if (this._symbolInfoSource !== this._datafeed.getSourceIdentity?.()) return;
    // `reason === 'reset'` is not on its own enough, because a reset can land ON TOP
    // of a symbol change that is still resolving: `setSymbol('ETH')` sets `_symbol`
    // and starts a resolve, then the host's reconnect calls `resetData()` whose own
    // resolve fails — and `_symbolInfo` is still BTC. Re-subscribing there binds BTC
    // ticks under an ETH guid, and `_handleNewBar` has no market-key guard, so they
    // append to a chart labelled ETH. The symbol must match before anything is bound.
    // Compared by PROVENANCE, not by string. `_symbolInfoSymbol` is the `_symbol` that
    // was in hand when this `_symbolInfo` resolved, so an inequality means `_symbol`
    // has moved on since — which is exactly the case this guard exists for: a reset
    // landing on top of a symbol change that is still resolving, where `_symbolInfo` is
    // still the previous market and re-subscribing would bind its ticks under the new
    // symbol's guid. Comparing the two strings was tried and is unsound in both
    // directions: `getCleanSymbol` returns `parts[1]`, so a three-part symbol yields the
    // middle segment while the ticker's clean form yields the last, and the guard then
    // refused on markets that had not changed at all.
    // Same check by request (TEAL-848): after a failed Bybit -> Binance switch both clean
    // symbols are BTCUSDT, and the retained `_symbolInfo` is still Bybit's.
    if (
      (this._symbolInfoSymbol !== null && this._symbolInfoSymbol !== this._symbol) ||
      !this._symbolInfoIsRequested()
    ) {
      this._logger?.warn(LogCategory.Datafeed, 'Reset failed while a symbol change was in flight; not re-subscribing', {
        resolvedFor: this._symbolInfoSymbol,
        requested: this._symbol,
      });
      return;
    }
    this._logger?.warn(LogCategory.Datafeed, 'Reset failed before loading bars; re-subscribing to keep live candles');
    this._subscribeToBars();
  }

  private _handleSymbolChange(symbol: string): void {
    // Strip exchange prefix if present (e.g., "bybit:BTCUSDT" → "BTCUSDT")
    // The datafeed resolveSymbol receives the full string including prefix,
    // but our internal _symbol should be the clean symbol for comparisons.
    const cleanSymbol = getCleanSymbol(symbol) ?? '';

    // Skip if symbol hasn't actually changed — prevents reload on click. A settled
    // failure is retried as a reset, so bars it kept get their subscription back.
    if (this._requestedSymbol === symbol) {
      if (this._loadFailure && !this._isLoadingBars) this._handleResetData();
      return;
    }

    this._startDataLoad({
      newSymbol: cleanSymbol,
      resolveSymbolName: symbol, // Pass original with exchange prefix
      reason: 'symbol',
    });
  }

  private _handleIntervalChange(interval: ResolutionString): void {
    if (this._interval === interval) {
      return;
    }

    // _startDataLoad persists newInterval to the per-chart store, so a later
    // widget with the same chartKey (and no explicit interval) restores it.
    this._startDataLoad({
      newInterval: interval,
      reason: 'interval',
    });
  }

  /**
   * Handle resetData() — full data reload without symbol/interval change.
   * Called when the exchange changes, reconnection happens, or the datafeed
   * cache is invalidated. Mirrors TradingView's resetData() behavior:
   * unsubscribe → clear bars → re-resolve symbol → reload → resubscribe.
   */
  private _handleResetData(): void {
    this._startDataLoad({
      reason: 'reset',
    });
  }

  // ============================================================================
  // Lifecycle
  // ============================================================================

  /**
   * Register callback for when chart is ready
   */
  onChartReady(callback: () => void): void {
    if (this._isReady) {
      try {
        callback();
      } catch (e) {
        this._logger?.error(LogCategory.Widget, 'Error in onChartReady callback', e);
      }
    } else {
      this._readyCallbacks.push(callback);
    }
  }

  /**
   * Returns a promise that resolves when header UI is ready
   */
  headerReady(): Promise<void> {
    // We don't have a header UI, so resolve immediately
    return Promise.resolve();
  }

  // ============================================================================
  // Gap Detection Error State
  // ============================================================================

  /**
   * Get current gap detection error state.
   * Returns null if no error, or error state if max retries exceeded.
   */
  getGapDetectionError(): GapDetectionErrorState | null {
    return this._gapDetectionError;
  }

  /**
   * Set callback for gap detection error updates.
   * Used by UI components to receive error state changes.
   */
  setGapDetectionErrorCallback(callback: ((error: GapDetectionErrorState | null) => void) | null): void {
    this._gapDetectionErrorCallback = callback;
  }

  /**
   * Get the debug logger for this chart instance.
   * Used by React components to display logs in the UI.
   * Returns null if debug overlay is disabled.
   */
  getLogger(): TealchartLogger | null {
    return this._logger;
  }

  /**
   * Set the jailbreak indicator manager for custom indicator rendering.
   * Delegates to the UI / ChartCore / Renderer chain.
   */
  setJailbreakManager(manager: import('./jailbreak/JailbreakIndicatorManager').JailbreakIndicatorManager | null): void {
    this._ui?.setJailbreakManager(manager);
  }

  /**
   * Set extra tooltip context for jailbreak indicators (e.g., exchange object).
   * Merged into tooltip args when collecting crosshair tooltips.
   */
  setJailbreakTooltipContext(context: Record<string, unknown>): void {
    this._jailbreakManager?.setTooltipContext(context);
  }

  /**
   * Update the hover tooltip on fill arrows, e.g. when privacy mode or the market's size step changes.
   * Merged into the current values; pass a field as undefined to clear it.
   */
  setFillTooltip(options: FillTooltipOptions): void {
    if (this._disposed) return;
    const fillTooltip = { ...this._renderOptions.fillTooltip, ...options };
    // Kept with the host's options, which theme changes and layout loads rebuild from.
    this._options = { ...this._options, renderOptions: { ...this._options.renderOptions, fillTooltip } };
    this._mergeRenderOptions({ fillTooltip });
    if (this._ui) this._scheduler.markDirty(DIRTY.OPTIONS | DIRTY.FULL);
  }

  /**
   * Remove the widget and clean up
   */
  remove(): void {
    this._settleUserDrawingText();
    this._sharedSession?.leave();
    this._endTextPlacement();
    this._cancelBarGapRepair();
    if (this._chartStore?.settings.get().symbol === this._currentMarketSymbol()) {
      this._chartStore.settings.setKey('userDrawingState', this.exportUserDrawingStateForLayout());
    }
    // A save still running shows no status once the chart is gone. Its edits stay unsaved until it lands.
    if (this._ownsChartStore() && this._chartStore?.saveStatus.get() === 'saving') {
      this._chartStore.saveStatus.set('idle');
    }
    // Mark as disposed to invalidate all in-flight async callbacks
    this._disposed = true;
    this._stopListeningToStore?.();
    if (this._changedElsewhereTimer) clearTimeout(this._changedElsewhereTimer);
    this._clearQueuedLeftHistoryBackfill();

    // Unsubscribe from bars
    if (this._barSubscriptionGuid) {
      this._barSource.unsubscribeBars(this._barSubscriptionGuid);
    }

    // Clean up keyboard event listeners (document-level)
    if (this._boundHandleKeyDown) {
      document.removeEventListener('keydown', this._boundHandleKeyDown);
      this._boundHandleKeyDown = null;
    }
    if (this._boundHandleKeyUp) {
      document.removeEventListener('keyup', this._boundHandleKeyUp);
      this._boundHandleKeyUp = null;
    }
    // Clean up hover tracking listeners
    if (this._boundHandleMouseEnter) {
      this._container.removeEventListener('mouseenter', this._boundHandleMouseEnter);
      this._boundHandleMouseEnter = null;
    }
    if (this._boundHandleMouseLeave) {
      this._container.removeEventListener('mouseleave', this._boundHandleMouseLeave);
      this._boundHandleMouseLeave = null;
    }

    // Cancel pending auto-save
    if (this._autoSaveTimer) {
      clearTimeout(this._autoSaveTimer);
      this._autoSaveTimer = null;
    }

    // Cancel pending render scheduler
    this._scheduler.dispose();

    // Clean up resize observer
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }

    // Clean up gap detection manager
    if (this._gapDetectionManager) {
      this._gapDetectionManager.dispose();
      this._gapDetectionManager = null;
    }

    // Clean up Tealscript manager
    if (this._tealScriptManager) {
      this._tealScriptManager.dispose();
      this._tealScriptManager = null;
    }

    // Clean up jailbreak indicator state
    this._jailbreakManager?.setRepaintHandler(null);
    this._jailbreakManager = null;
    this._jailbreakInstanceIds.clear();

    // Clean up chart API
    this._stopReportingIndicators();
    this._chartApi.dispose();

    // Clean up event emitter
    this._eventEmitter.removeAllListeners();

    if (this._userDrawingObjectTreePanel) {
      this._userDrawingObjectTreePanel.close();
      this._userDrawingObjectTreePanel = null;
    }
    if (this._userDrawingPropertiesPanel) {
      this._userDrawingPropertiesPanel.close();
      this._userDrawingPropertiesPanel = null;
      this._userDrawingPropertiesPanelDrawingId = undefined;
    }

    // Preserve old content until the replacement widget finishes loading.
    this._customIndicatorEditor = undefined;
    if (this._ui) {
      this._ui.dispose(true);
      this._ui = null;
    }
  }

  // ============================================================================
  // Multi-Chart Support (Single chart for now)
  // ============================================================================

  /**
   * Get number of charts (synchronous - TradingView compatible)
   */
  chartsCount(): number {
    return 1;
  }

  /**
   * Get chart API by index
   */
  chart(_index?: number): TealchartApi {
    // Only support single chart for now
    return this._chartApi;
  }

  /**
   * Get active chart API
   */
  activeChart(): TealchartApi {
    return this._chartApi;
  }

  getUserDrawingState(): UserDrawingState {
    return this._userDrawingState;
  }

  exportUserDrawingStateForLayout(): UserDrawingState | undefined {
    // A label still waiting for its text is not saved: reloaded, it would be an empty box.
    const pendingId = this._findTextPlacement()?.id;
    const state = this._getOwnUserDrawingState();
    return serializeUserDrawingStateForLayout(
      pendingId ? { ...state, drawings: state.drawings.filter(({ id }) => id !== pendingId) } : state,
    );
  }

  /** The state a layout keeps: in a shared session the user's own drawings, never the room's. */
  private _getOwnUserDrawingState(): UserDrawingState {
    const session = this._sharedSession;
    return session?.isActive ? { ...this._userDrawingState, drawings: session.ownDrawings } : this._userDrawingState;
  }

  /** Replaces this market's own drawings, also while a shared session shows the room's. */
  private _runWithOwnDrawings<T>(update: () => T): T {
    return this._sharedSession ? this._sharedSession.runWithOwnDrawings(update) : update();
  }

  /** Joins a shared session. It replaces one that is still running. */
  startSharedSession(options: SharedSessionOptions): SharedDrawingSession {
    this._settleUserDrawingText();
    this._sharedSession?.leave();
    const session = new SharedDrawingSession(
      {
        getMarket: () => this._currentMarketSymbol(),
        getUnfinishedDrawing: () => {
          const { draft } = this._userDrawingState;
          const draftPreviewAnchor = this._ui?.getUserDrawingDraftPreviewAnchor() ?? undefined;
          return draft && resolveUserDrawingDraft(draft, { draftPreviewAnchor });
        },
        showUnfinishedDrawings: (drawings) => this._ui?.setOthersUserDrawingDrafts(drawings),
        getDrawings: () => this._userDrawingState.drawings,
        getHeldDrawingIds: () => this._getHeldUserDrawingIds(),
        getSelectedDrawingIds: () => getUserDrawingSelectionIds(this._userDrawingState.selection),
        showDrawings: (drawings) => this._showSharedDrawings(drawings),
        onActiveChange: (active) => {
          const indicatorChanges = this._chartApi.indicatorsChanged();
          indicatorChanges.unsubscribeAll(this);
          if (active) indicatorChanges.subscribe(this, () => session.handleIndicatorChange());
          this._userDrawingHistory = clearUserDrawingCommandHistory(this._userDrawingHistory);
          this._ui?.setUserDrawingCommandAvailability(this._getUserDrawingCommandAvailability());
        },
        onOwnDrawingsChange: () => this._markDirty(),
        onViewOnlyChange: (viewOnly) => this._setUserDrawingsViewOnly(viewOnly),
        onUndoChange: () => this._ui?.setUserDrawingCommandAvailability(this._getUserDrawingCommandAvailability()),
        indicators: {
          // With the panes they run in, also where the layout does not name them yet.
          getIndicators: () => this._assignPanes(this._chartStore!.settings.get().indicators),
          showIndicators: (indicators) => this._showSharedIndicators(indicators),
          findIndicator: (id) => this._getAvailableIndicators().find((indicator) => indicator.id === id),
          onOwnIndicatorsChange: () => this._markDirty(),
        },
      },
      options,
    );
    this._sharedSession = session;
    return session.connect();
  }

  private _setUserDrawingsViewOnly(viewOnly: boolean): void {
    this._userDrawingsViewOnly = viewOnly;
    if (viewOnly) {
      this._endTextPlacement();
      this._handleUserDrawingEditEnd();
      this._userDrawingObjectTreePanel?.close();
      this._userDrawingPropertiesPanel?.close();
      this.setUserDrawingState(clearUserDrawingInput(this._userDrawingState), {
        markLayoutDirty: false,
        preserveHistory: true,
      });
    }
    this._ui?.setUserDrawingsViewOnly(viewOnly);
  }

  private _getHeldUserDrawingIds(): string[] {
    const drag = this._userDrawingEditDrag;
    const dragged = drag ? [drag.startDrawing, ...(drag.startDrawings ?? [])].map(({ id }) => id) : [];
    const placed = this._findTextPlacement();
    return placed ? [...dragged, placed.id] : dragged;
  }

  private _showSharedDrawings(drawings: readonly UserDrawing[]): void {
    const ids = new Set(drawings.map(({ id }) => id));
    if (this._userDrawingEditDrag && this._getHeldUserDrawingIds().some((id) => !ids.has(id))) {
      this._handleUserDrawingEditEnd();
    }
    this.setUserDrawingState(replaceShownDrawings(this._userDrawingState, drawings), {
      markLayoutDirty: false,
      preserveHistory: true,
    });
  }

  importUserDrawingStateFromLayout(state?: UserDrawingState | null): boolean {
    return this._runWithOwnDrawings(() => this._importUserDrawingState(state));
  }

  private _importUserDrawingState(state?: UserDrawingState | null): boolean {
    this._userDrawingHistory = clearUserDrawingCommandHistory(this._userDrawingHistory);
    const previousState = this._userDrawingState;
    const nextState = deserializeUserDrawingStateFromLayout(state) ?? createUserDrawingState();
    this.setUserDrawingState(nextState, {
      markLayoutDirty: false,
      notifyCommand: true,
      source: 'layout',
    });
    return !isUserDrawingLayoutStateEqual(previousState, nextState);
  }

  setUserDrawingState(
    state: UserDrawingState,
    options: {
      markLayoutDirty?: boolean;
      preserveHistory?: boolean;
      notifyCommand?: boolean;
      source?: UserDrawingCommandSource;
    } = {},
  ): boolean {
    if (state === this._userDrawingState) return false;
    const previousState = this._userDrawingState;
    if (!options.preserveHistory) {
      this._userDrawingHistory = clearUserDrawingCommandHistory(this._userDrawingHistory);
    }
    this._userDrawingState = state;
    if (this._textPlacement && !this._findTextPlacement()) this._endTextPlacement();
    this._ui?.setUserDrawingCommandAvailability(this._getUserDrawingCommandAvailability());
    this._options.onUserDrawingStateChange?.(state);
    this._refreshUserDrawingObjectTreePanel();
    this._refreshUserDrawingPropertiesPanel();
    this._scheduler.markDirty(DIRTY.USER_DRAWINGS);
    // iOS Safari shows the keyboard only for focus taken inside the tap's own event, so do not wait for the frame.
    if (state.textEdit && state.textEdit.drawingId !== previousState.textEdit?.drawingId) {
      this._ui?.setUserDrawingState(this._userDrawingState);
    }
    // In a shared session the drawings are the room's, so only the user's preferences are theirs to save.
    const saved = (candidate: UserDrawingState) =>
      this._sharedSession?.isActive ? { ...candidate, drawings: [] } : candidate;
    if (options.markLayoutDirty !== false && !isUserDrawingLayoutStateEqual(saved(previousState), saved(state))) {
      this._markDirty();
    }
    const shouldNotifyReplacement = options.notifyCommand ?? !options.preserveHistory;
    if (shouldNotifyReplacement && !isUserDrawingLayoutStateEqual(previousState, state)) {
      this._emitUserDrawingReplaceStateCommandEvent(previousState, state, options.source ?? 'api');
    }
    this._sharedSession?.handleChartChange();
    return true;
  }

  setActiveUserDrawingTool(tool: UserDrawingTool): boolean {
    return this.dispatchUserDrawingCommand({ type: 'setActiveTool', tool, meta: { source: 'api' } });
  }

  private _setActiveUserDrawingToolFromToolbar(tool: UserDrawingTool): boolean {
    return this.dispatchUserDrawingCommand({ type: 'setActiveTool', tool, meta: { source: 'toolbar' } });
  }

  private _toggleUserDrawingFavoriteToolFromToolbar(tool: UserDrawingTool): boolean {
    return this.dispatchUserDrawingCommand({ type: 'toggleFavoriteTool', tool, meta: { source: 'toolbar' } });
  }

  private _setUserDrawingFavoriteToolbarPositionFromToolbar(position: UserDrawingFavoriteToolbarPosition): boolean {
    return this.dispatchUserDrawingCommand({
      type: 'setFavoriteToolbarPosition',
      position,
      meta: { source: 'toolbar' },
    });
  }

  setUserDrawingFavoriteTools(favoriteTools: readonly UserDrawingTool[]): boolean {
    return this.dispatchUserDrawingCommand({ type: 'setFavoriteTools', favoriteTools, meta: { source: 'api' } });
  }

  getUserDrawingFavoriteTools(): readonly UserDrawingTool[] {
    return this._userDrawingState.favoriteTools ?? [];
  }

  setUserDrawingStayInDrawingMode(stayInDrawingMode: boolean): boolean {
    return this.dispatchUserDrawingCommand({
      type: 'setStayInDrawingMode',
      stayInDrawingMode,
      meta: { source: 'api' },
    });
  }

  isUserDrawingStayInDrawingMode(): boolean {
    return this._userDrawingState.stayInDrawingMode !== false;
  }

  setUserDrawingMagnetMode(magnetMode: UserDrawingMagnetMode): boolean {
    return this.dispatchUserDrawingCommand({
      type: 'setMagnetMode',
      magnetMode,
      meta: { source: 'api' },
    });
  }

  getUserDrawingMagnetMode(): UserDrawingMagnetMode {
    return this._userDrawingState.magnetMode ?? 'off';
  }

  private _handleUserDrawingZoomIn(): void {
    if (!this._viewport) return;

    const nextViewport = zoomViewportTimeRange(this._viewport, VIEWPORT_ZOOM_IN_FACTOR);
    if (nextViewport === this._viewport) return;

    const fitted = this._viewportController.handleViewportChange(
      nextViewport,
      this._bars,
      intervalToMs(this._interval),
    );
    this._viewport = fitted;
    this._viewportController.handleUserPlacement();
    this._ui?.setViewport(fitted);
    this._scheduler.markDirty(DIRTY.VIEWPORT);
    this._publishView('user');
  }

  setUserDrawingMeasureMode(measureMode: UserDrawingMeasureMode): boolean {
    return this.dispatchUserDrawingCommand({
      type: 'setMeasureMode',
      measureMode,
      meta: { source: 'api' },
    });
  }

  getUserDrawingMeasureMode(): UserDrawingMeasureMode {
    return this._userDrawingState.measureMode ?? 'off';
  }

  canUndoUserDrawingCommand(): boolean {
    if (this._sharedSession?.isActive) return this._sharedSession.canUndo;
    return canUndoUserDrawingCommandHistory(this._userDrawingHistory);
  }

  canRedoUserDrawingCommand(): boolean {
    if (this._sharedSession?.isActive) return this._sharedSession.canRedo;
    return canRedoUserDrawingCommandHistory(this._userDrawingHistory);
  }

  private _getUserDrawingCommandAvailability() {
    return {
      canUndo: this.canUndoUserDrawingCommand(),
      canRedo: this.canRedoUserDrawingCommand(),
    };
  }

  undoUserDrawingCommand(): boolean {
    return this._undoUserDrawingCommand('api');
  }

  private _stepSharedDrawings(type: 'undo' | 'redo', source: UserDrawingCommandSource): boolean {
    const previousState = this._userDrawingState;
    if (!this._sharedSession?.[type]()) return false;
    this._emitUserDrawingHistoryCommandEvent(previousState, this._userDrawingState, { type, meta: { source } });
    return true;
  }

  private _undoUserDrawingCommand(source: UserDrawingCommandSource): boolean {
    if (this._isTextPlacementEmpty()) return this._removeTextPlacement();
    this._settleUserDrawingText();
    if (this._sharedSession?.isActive) return this._stepSharedDrawings('undo', source);
    const previousState = this._userDrawingState;
    const result = undoUserDrawingCommandHistory(previousState, this._userDrawingHistory);
    this._userDrawingHistory = result.history;
    if (result.changed) {
      this.setUserDrawingState(result.state, { preserveHistory: true });
      this._emitUserDrawingHistoryCommandEvent(previousState, result.state, {
        type: 'undo',
        meta: { source },
      });
    }
    return result.changed;
  }

  redoUserDrawingCommand(): boolean {
    return this._redoUserDrawingCommand('api');
  }

  private _redoUserDrawingCommand(source: UserDrawingCommandSource): boolean {
    this._settleUserDrawingText();
    if (this._sharedSession?.isActive) return this._stepSharedDrawings('redo', source);
    const previousState = this._userDrawingState;
    const result = redoUserDrawingCommandHistory(previousState, this._userDrawingHistory);
    this._userDrawingHistory = result.history;
    if (result.changed) {
      this.setUserDrawingState(result.state, { preserveHistory: true });
      this._emitUserDrawingHistoryCommandEvent(previousState, result.state, {
        type: 'redo',
        meta: { source },
      });
    }
    return result.changed;
  }

  dispatchUserDrawingKeyboardAction(input: UserDrawingKeyboardInput): boolean {
    const action = resolveUserDrawingKeyboardAction(this._userDrawingState, input);
    if (!action) return false;

    if (action.type === 'undo') return this._undoUserDrawingCommand('keyboard');
    if (action.type === 'redo') return this._redoUserDrawingCommand('keyboard');
    if (action.type === 'copySelected') return this.copySelectedUserDrawing();
    if (action.type === 'duplicateSelected') return this.duplicateSelectedUserDrawing();
    if (action.type === 'paste') return this.pasteUserDrawingClipboard();
    if (action.type === 'selectAll') {
      return this.dispatchUserDrawingCommand({
        type: 'selectMany',
        drawingIds: this._userDrawingState.drawings.map((drawing) => drawing.id),
        meta: { source: 'keyboard' },
      });
    }
    if (action.type === 'clearSelection') {
      return this.dispatchUserDrawingCommand({ type: 'selectMany', drawingIds: [], meta: { source: 'keyboard' } });
    }
    if (action.type === 'nudge') {
      const spacesByPaneId = this._ui?.getChartCore()?.getUserDrawingSpacesForCurrentViewport();
      if (!action.delta || !spacesByPaneId) return false;
      return this.dispatchUserDrawingCommand({
        type: 'nudge',
        spacesByPaneId,
        options: { delta: action.delta },
        meta: { source: 'keyboard' },
      });
    }
    if (action.type === 'deleteSelected')
      return this.dispatchUserDrawingCommand({ type: 'delete', meta: { source: 'keyboard' } });
    if (action.type === 'exitMeasure') {
      return this.dispatchUserDrawingCommand({ type: 'setMeasureMode', measureMode: 'off', meta: { source: 'keyboard' } });
    }
    if (action.type === 'selectTool') {
      if (!action.tool) return false;
      return this.dispatchUserDrawingCommand({
        type: 'setActiveTool',
        tool: action.tool,
        meta: { source: 'keyboard' },
      });
    }
    return this.dispatchUserDrawingCommand({ type: 'cancelDraft', meta: { source: 'keyboard' } });
  }

  selectUserDrawing(drawingId: string | null, handle?: UserDrawingHandleRole): boolean {
    return this.dispatchUserDrawingCommand({ type: 'select', drawingId, handle, meta: { source: 'api' } });
  }

  selectUserDrawings(drawingIds: readonly string[]): boolean {
    return this.dispatchUserDrawingCommand({ type: 'selectMany', drawingIds, meta: { source: 'api' } });
  }

  addUserDrawing(drawing: UserDrawing, options: { select?: boolean } = {}): boolean {
    return this.dispatchUserDrawingCommand({
      type: 'add',
      drawing,
      options,
      meta: { source: 'api' },
    });
  }

  deleteUserDrawing(drawingId?: string): boolean {
    const { selection } = this._userDrawingState;
    const targetIds = drawingId ? [drawingId] : getUserDrawingSelectionIds(selection);
    if (this._isTextPlacementEmpty() && targetIds.length === 1 && targetIds[0] === this._textPlacement?.drawingId) {
      return this._removeTextPlacement();
    }
    return this.dispatchUserDrawingCommand({ type: 'delete', options: { drawingId }, meta: { source: 'api' } });
  }

  deleteSelectedUserDrawing(): boolean {
    return this.deleteUserDrawing();
  }

  duplicateUserDrawing(drawingId?: string): boolean {
    return this.dispatchUserDrawingCommand({
      type: 'duplicate',
      options: {
        drawingId,
        createId: createUserDrawingId,
      },
      meta: { source: 'api' },
    });
  }

  duplicateSelectedUserDrawing(): boolean {
    return this.duplicateUserDrawing();
  }

  copySelectedUserDrawing(): boolean {
    const clipboard = createUserDrawingClipboard(this._userDrawingState);
    if (!clipboard) return false;
    this._userDrawingClipboard = clipboard;
    return true;
  }

  saveSelectedUserDrawingStyleAsDefault(): boolean {
    const selected = getSelectedUserDrawing(this._userDrawingState);
    if (!selected) return false;
    return this.dispatchUserDrawingCommand({
      type: 'setDefaultStyleByKind',
      kind: selected.kind,
      style: selected.style,
      meta: { source: 'toolbar' },
    });
  }

  pasteUserDrawingClipboard(): boolean {
    return this.dispatchUserDrawingCommand({
      type: 'paste',
      clipboard: this._userDrawingClipboard,
      options: {
        createId: createUserDrawingId,
      },
      meta: { source: 'keyboard' },
    });
  }

  clearUserDrawingClipboard(): boolean {
    if (!this._userDrawingClipboard) return false;
    this._userDrawingClipboard = null;
    return true;
  }

  clearUserDrawings(): boolean {
    return this.dispatchUserDrawingCommand({ type: 'clear', meta: { source: 'api' } });
  }

  hideAllUserDrawings(): boolean {
    return this.setUserDrawingVisibility(
      false,
      getUserDrawingAllDrawingsUpdateOptions(this._userDrawingState, { includeLocked: true }),
    );
  }

  showAllUserDrawings(): boolean {
    return this.setUserDrawingVisibility(
      true,
      getUserDrawingAllDrawingsUpdateOptions(this._userDrawingState, { includeLocked: true }),
    );
  }

  lockAllUserDrawings(): boolean {
    return this.setUserDrawingLocked(true, getUserDrawingAllDrawingsUpdateOptions(this._userDrawingState));
  }

  unlockAllUserDrawings(): boolean {
    return this.setUserDrawingLocked(
      false,
      getUserDrawingAllDrawingsUpdateOptions(this._userDrawingState, { includeLocked: true }),
    );
  }

  cancelUserDrawingDraft(): boolean {
    return this.dispatchUserDrawingCommand({ type: 'cancelDraft', meta: { source: 'api' } });
  }

  beginUserDrawingTextEdit(drawingId = this._userDrawingState.selection?.drawingId): boolean {
    return this.dispatchUserDrawingCommand({ type: 'beginTextEdit', drawingId, meta: { source: 'api' } });
  }

  updateUserDrawingTextEdit(value: string): boolean {
    return this.dispatchUserDrawingCommand({ type: 'updateTextEdit', value, meta: { source: 'textEditor' } });
  }

  commitUserDrawingTextEdit(): boolean {
    const placement = this._textPlacement;
    if (this._isTextPlacementEmpty()) {
      // Removing the label re-renders the toolbar, which would drop the click of a press in progress.
      if (this._textPlacementPressed) {
        return this.dispatchUserDrawingCommand({ type: 'cancelTextEdit', meta: { source: 'textEditor' } });
      }
      return this._removeTextPlacement();
    }
    const joinsPlacement = placement?.drawingId === this._userDrawingState.textEdit?.drawingId;
    this._endTextPlacement();
    return this.dispatchUserDrawingCommand({
      type: 'commitTextEdit',
      meta: { source: 'textEditor', transactionKey: joinsPlacement ? placement?.transactionKey : undefined },
    });
  }

  cancelUserDrawingTextEdit(): boolean {
    const { textEdit } = this._userDrawingState;
    if (textEdit && textEdit.drawingId === this._textPlacement?.drawingId) return this._removeTextPlacement();
    return this.dispatchUserDrawingCommand({ type: 'cancelTextEdit', meta: { source: 'textEditor' } });
  }

  private _beginTextPlacement(placement: TextPlacement): void {
    this._textPlacement = placement;
    window.addEventListener('mousedown', this._handleTextPlacementPress, true);
    window.addEventListener('mouseup', this._handleTextPlacementRelease, true);
  }

  private _endTextPlacement(): void {
    this._textPlacement = null;
    this._textPlacementPressed = false;
    window.removeEventListener('mousedown', this._handleTextPlacementPress, true);
    window.removeEventListener('mouseup', this._handleTextPlacementRelease, true);
  }

  private _handleTextPlacementPress = (): void => {
    this._textPlacementPressed = true;
  };

  private _handleTextPlacementRelease = (): void => {
    this._textPlacementPressed = false;
    // After the click this release ends.
    setTimeout(() => {
      if (!this._userDrawingState.textEdit && this._isTextPlacementEmpty()) this._removeTextPlacement();
    }, 0);
  };

  /** The placed drawing while no text is saved in it, whatever its editor holds. */
  private _findTextPlacement(): UserDrawingTextAnnotation | null {
    const id = this._textPlacement?.drawingId;
    const drawing = id && this._userDrawingState.drawings.find((candidate) => candidate.id === id);
    return drawing && isUserDrawingTextAnnotation(drawing) && !drawing.text.trim() ? drawing : null;
  }

  private _isTextPlacementEmpty(): boolean {
    const placed = this._textPlacement?.editorOpened ? this._findTextPlacement() : null;
    const { textEdit } = this._userDrawingState;
    return placed !== null && !(textEdit?.drawingId === placed.id && textEdit.value.trim());
  }

  /** Drops the placed label together with its undo step. */
  private _removeTextPlacement(): boolean {
    const placement = this._textPlacement;
    this._endTextPlacement();
    if (!placement) return false;
    const { drawingId, transactionKey } = placement;
    const previousState = this._userDrawingState;
    const result = dispatchUserDrawingCommandWithHistory(previousState, this._userDrawingHistory, {
      type: 'delete',
      options: { drawingId, includeLocked: true },
      meta: { source: 'textEditor', transactionKey },
    });
    const { undoStack } = result.history;
    const step = undoStack.at(-1);
    const isNoOp =
      step?.transactionKey === transactionKey &&
      isUserDrawingLayoutStateEqual({ ...step.after, drawings: step.before.drawings }, step.after);
    this._userDrawingHistory = isNoOp ? { ...result.history, undoStack: undoStack.slice(0, -1) } : result.history;
    this.setUserDrawingState(result.state, { preserveHistory: true });
    this._emitUserDrawingCommandEvent(previousState, result);
    return result.changed;
  }

  /** Saves an open text edit, or drops a label left empty. Touch and drags end an edit without a blur. */
  private _settleUserDrawingText(): void {
    if (this._isTextPlacementEmpty()) this._removeTextPlacement();
    else if (this._userDrawingState.textEdit) this.commitUserDrawingTextEdit();
  }

  /**
   * Settles the open edit when `command` would end it, unless the command itself sets that text. Until a new
   * label's first edit ends, what else is done shares the placement's undo step, so one undo never leaves it empty.
   */
  private _settleUserDrawingTextBefore(command: UserDrawingCommand): UserDrawingCommand {
    if (command.type === 'updateTextEdit' || command.type === 'commitTextEdit' || command.type === 'cancelTextEdit') {
      return command;
    }
    const state = this._userDrawingState;
    const editedId = state.textEdit?.drawingId ?? this._findTextPlacement()?.id;
    if (!editedId) return command;
    const next = dispatchUserDrawingCommand(state, command).state;
    const placement = this._textPlacement?.drawingId === editedId ? this._textPlacement : null;
    const joined: UserDrawingCommand = placement
      ? { ...command, meta: { source: 'api', ...command.meta, transactionKey: placement.transactionKey } }
      : command;
    if (next.textEdit?.drawingId === editedId) return joined;
    const textIn = ({ drawings }: UserDrawingState) => {
      const drawing = drawings.find(({ id }) => id === editedId);
      return drawing && isUserDrawingTextAnnotation(drawing) ? drawing.text : undefined;
    };
    const nextText = textIn(next);
    if (nextText !== undefined && nextText !== textIn(state)) {
      if (placement) this._endTextPlacement();
      return joined;
    }
    if (placement && !placement.editorOpened) return joined;
    this._settleUserDrawingText();
    return command;
  }

  setUserDrawingText(drawingId: string, text: string): boolean {
    return this.dispatchUserDrawingCommand({ type: 'setText', drawingId, text, meta: { source: 'api' } });
  }

  setUserDrawingTextContent(text: string, options: UpdateUserDrawingOptions = {}): boolean {
    return this.dispatchUserDrawingCommand({ type: 'setTextContent', text, options, meta: { source: 'api' } });
  }

  updateUserDrawingStyle(style: Partial<UserDrawingStyle>, options: UpdateUserDrawingOptions = {}): boolean {
    return this.dispatchUserDrawingCommand({ type: 'updateStyle', style, options, meta: { source: 'api' } });
  }

  setUserDrawingName(drawingId: string, name: string | null, options: UpdateUserDrawingOptions = {}): boolean {
    return this.dispatchUserDrawingCommand({ type: 'setName', drawingId, name, options, meta: { source: 'api' } });
  }

  setUserDrawingTextAlign(textAlign: UserDrawingTextAlign, options: UpdateUserDrawingOptions = {}): boolean {
    return this.dispatchUserDrawingCommand({ type: 'setTextAlign', textAlign, options, meta: { source: 'api' } });
  }

  setUserDrawingTrendLineExtend(extend: UserDrawingTrendLineExtend, options: UpdateUserDrawingOptions = {}): boolean {
    return this.dispatchUserDrawingCommand({ type: 'setTrendLineExtend', extend, options, meta: { source: 'api' } });
  }

  setUserDrawingIconName(iconName: UserDrawingIconName, options: UpdateUserDrawingOptions = {}): boolean {
    return this.dispatchUserDrawingCommand({ type: 'setIconName', iconName, options, meta: { source: 'api' } });
  }

  setUserDrawingImageSource(source: UserDrawingImageSourceInput, options: UpdateUserDrawingOptions = {}): boolean {
    return this.dispatchUserDrawingCommand({ type: 'setImageSource', source, options, meta: { source: 'api' } });
  }

  setUserDrawingTableCells(cells: UserDrawingTableCellsInput, options: UpdateUserDrawingOptions = {}): boolean {
    return this.dispatchUserDrawingCommand({ type: 'setTableCells', cells, options, meta: { source: 'api' } });
  }

  setUserDrawingTableCell(
    row: number,
    column: number,
    value: UserDrawingTableCellInput,
    options: UpdateUserDrawingOptions = {},
  ): boolean {
    return this.dispatchUserDrawingCommand({
      type: 'setTableCell',
      row,
      column,
      value,
      options,
      meta: { source: 'api' },
    });
  }

  setUserDrawingTableDimensions(rows: number, columns: number, options: UpdateUserDrawingOptions = {}): boolean {
    return this.dispatchUserDrawingCommand({
      type: 'setTableDimensions',
      rows,
      columns,
      options,
      meta: { source: 'api' },
    });
  }

  insertUserDrawingTableRow(
    row: number,
    values?: UserDrawingTableRowInput,
    options: UpdateUserDrawingOptions = {},
  ): boolean {
    return this.dispatchUserDrawingCommand({ type: 'insertTableRow', row, values, options, meta: { source: 'api' } });
  }

  deleteUserDrawingTableRow(row: number, options: UpdateUserDrawingOptions = {}): boolean {
    return this.dispatchUserDrawingCommand({ type: 'deleteTableRow', row, options, meta: { source: 'api' } });
  }

  insertUserDrawingTableColumn(
    column: number,
    values?: UserDrawingTableColumnInput,
    options: UpdateUserDrawingOptions = {},
  ): boolean {
    return this.dispatchUserDrawingCommand({
      type: 'insertTableColumn',
      column,
      values,
      options,
      meta: { source: 'api' },
    });
  }

  deleteUserDrawingTableColumn(column: number, options: UpdateUserDrawingOptions = {}): boolean {
    return this.dispatchUserDrawingCommand({ type: 'deleteTableColumn', column, options, meta: { source: 'api' } });
  }

  setUserDrawingVisibility(visible: boolean, options: UpdateUserDrawingOptions = {}): boolean {
    return this.dispatchUserDrawingCommand({ type: 'setVisibility', visible, options, meta: { source: 'api' } });
  }

  setUserDrawingLocked(locked: boolean, options: UpdateUserDrawingOptions = {}): boolean {
    return this.dispatchUserDrawingCommand({ type: 'setLocked', locked, options, meta: { source: 'api' } });
  }

  reorderUserDrawings(action: UserDrawingZOrderAction, options: UpdateUserDrawingOptions = {}): boolean {
    return this.dispatchUserDrawingCommand({ type: 'reorder', action, options, meta: { source: 'api' } });
  }

  bringUserDrawingForward(options: UpdateUserDrawingOptions = {}): boolean {
    return this.reorderUserDrawings('bringForward', options);
  }

  sendUserDrawingBackward(options: UpdateUserDrawingOptions = {}): boolean {
    return this.reorderUserDrawings('sendBackward', options);
  }

  bringUserDrawingToFront(options: UpdateUserDrawingOptions = {}): boolean {
    return this.reorderUserDrawings('bringToFront', options);
  }

  sendUserDrawingToBack(options: UpdateUserDrawingOptions = {}): boolean {
    return this.reorderUserDrawings('sendToBack', options);
  }

  getUserDrawingObjectTreeModel(options: UserDrawingObjectTreeOptions = {}): UserDrawingObjectTreeModel {
    const paneIds = this._paneManager.getIndicatorPanes().map(({ id }) => id);
    return resolveUserDrawingObjectTreeModel(this._userDrawingState, { paneIds, ...options });
  }

  openUserDrawingObjectTree(options: UserDrawingObjectTreeOptions = {}): UserDrawingObjectTreeModel {
    const model = this.getUserDrawingObjectTreeModel(options);
    if (this._options.onUserDrawingObjectTreeOpen) {
      this._options.onUserDrawingObjectTreeOpen(model);
    } else {
      this._openUserDrawingObjectTreePanel(model);
    }
    return model;
  }

  dispatchUserDrawingObjectTreeAction(action: UserDrawingObjectTreeDispatchAction): boolean {
    const commands = resolveUserDrawingObjectTreeDispatchActionCommands(this._userDrawingState, action, {
      createId: createUserDrawingId,
      now: () => Date.now(),
    });
    let changed = false;
    for (const command of commands) {
      changed = this.dispatchUserDrawingCommand(command) || changed;
    }
    return changed;
  }

  getUserDrawingPropertiesIntent(drawingId?: string): UserDrawingPropertiesIntent | null {
    return resolveUserDrawingPropertiesIntent(this._userDrawingState, { drawingId });
  }

  getUserDrawingPropertiesSurface(drawingId?: string): UserDrawingPropertiesSurface {
    return resolveUserDrawingPropertiesSurface(this._userDrawingState, drawingId);
  }

  dispatchUserDrawingPropertiesSurfaceCommand(
    command: UserDrawingPropertiesSurfaceCommand,
    options: ResolveUserDrawingPropertiesSurfaceCommandOptions = {},
  ): boolean {
    return this.dispatchUserDrawingCommand(resolveUserDrawingPropertiesSurfaceCommand(command, options));
  }

  openUserDrawingProperties(drawingId?: string): UserDrawingPropertiesIntent | null {
    const intent = this.getUserDrawingPropertiesIntent(drawingId);
    if (intent) {
      if (this._options.onUserDrawingPropertiesOpen) {
        this._options.onUserDrawingPropertiesOpen(intent);
      } else {
        this._openUserDrawingPropertiesPanel(this.getUserDrawingPropertiesSurface(intent.drawingId), intent.drawingId);
      }
    }
    return intent;
  }

  private _openUserDrawingPropertiesPanel(
    surface = this.getUserDrawingPropertiesSurface(),
    drawingId = surface.drawing?.id,
  ): void {
    this._userDrawingPropertiesPanelDrawingId = drawingId;
    if (this._userDrawingsViewOnly) return;
    if (this._userDrawingPropertiesPanel) {
      this._userDrawingPropertiesPanel.updateSurface(surface);
      return;
    }

    const overlayRoot = this._ui?.getOverlayRoot();
    if (!overlayRoot) return;

    this._userDrawingPropertiesPanel = new UserDrawingPropertiesPanel({
      overlayHost: this._options.overlayHost,
      parent: overlayRoot,
      surface,
      onDispatch: (command) =>
        this.dispatchUserDrawingPropertiesSurfaceCommand(command, {
          drawingId: this._userDrawingPropertiesPanelDrawingId,
        }),
      onClose: () => {
        this._userDrawingPropertiesPanel = null;
        this._userDrawingPropertiesPanelDrawingId = undefined;
      },
      renderOptions: this._renderOptions,
    });
  }

  private _refreshUserDrawingPropertiesPanel(): void {
    this._userDrawingPropertiesPanel?.updateSurface(
      this.getUserDrawingPropertiesSurface(this._userDrawingPropertiesPanelDrawingId),
    );
  }

  private _openUserDrawingObjectTreePanel(model = this.getUserDrawingObjectTreeModel()): void {
    if (this._userDrawingObjectTreePanel) {
      this._userDrawingObjectTreePanel.updateModel(model);
      return;
    }

    const overlayRoot = this._ui?.getOverlayRoot();
    if (!overlayRoot || this._userDrawingsViewOnly) return;

    this._userDrawingObjectTreePanel = new UserDrawingObjectTreePanel({
      overlayHost: this._options.overlayHost,
      model,
      parent: overlayRoot,
      renderOptions: this._renderOptions,
      onDispatch: (action) => this.dispatchUserDrawingObjectTreeAction(action),
      onClose: () => {
        this._userDrawingObjectTreePanel = null;
      },
    });
  }

  private _refreshUserDrawingObjectTreePanel(): void {
    this._userDrawingObjectTreePanel?.updateModel(this.getUserDrawingObjectTreeModel());
  }

  private dispatchUserDrawingCommand(command: Parameters<typeof dispatchUserDrawingCommand>[1]): boolean {
    return this.dispatchUserDrawingCommandWithResult(command).changed;
  }

  private dispatchUserDrawingCommandWithResult(
    command: Parameters<typeof dispatchUserDrawingCommand>[1],
  ): ReturnType<typeof dispatchUserDrawingCommandWithHistory> {
    if (this._userDrawingsViewOnly && !isUserDrawingCommandAllowedInViewOnly(command)) {
      this._sharedSession?.reportViewOnly();
      return { state: this._userDrawingState, history: this._userDrawingHistory, changed: false, command };
    }
    const settledCommand = this._settleUserDrawingTextBefore(command);
    const previousState = this._userDrawingState;
    const result = dispatchUserDrawingCommandWithHistory(previousState, this._userDrawingHistory, settledCommand);
    this._userDrawingHistory = result.history;
    // A measurement is never saved, and its per-frame moves skip the layout comparison's serialization.
    this.setUserDrawingState(result.state, {
      preserveHistory: true,
      markLayoutDirty: command.type !== 'updateMeasure',
    });
    this._emitUserDrawingCommandEvent(previousState, result);
    return result;
  }

  private _emitUserDrawingCommandEvent(
    previousState: UserDrawingState,
    result: UserDrawingCommandDispatchResult,
  ): UserDrawingCommandEvent | null {
    const event = createUserDrawingCommandEvent(previousState, result);
    if (!event) return null;
    try {
      this._options.onUserDrawingCommand?.(event);
    } catch (error) {
      this._logger?.error(LogCategory.Widget, 'onUserDrawingCommand callback threw', error);
    }
    this._eventEmitter.emit('user_drawing_command', event);
    return event;
  }

  private _emitUserDrawingHistoryCommandEvent(
    previousState: UserDrawingState,
    state: UserDrawingState,
    command: Parameters<typeof createUserDrawingHistoryCommandEvent>[2],
  ): UserDrawingCommandEvent | null {
    const event = createUserDrawingHistoryCommandEvent(previousState, state, command, previousState !== state);
    if (!event) return null;
    try {
      this._options.onUserDrawingCommand?.(event);
    } catch (error) {
      this._logger?.error(LogCategory.Widget, 'onUserDrawingCommand callback threw', error);
    }
    this._eventEmitter.emit('user_drawing_command', event);
    return event;
  }

  private _emitUserDrawingReplaceStateCommandEvent(
    previousState: UserDrawingState,
    state: UserDrawingState,
    source: UserDrawingCommandSource,
  ): UserDrawingCommandEvent | null {
    const event = createUserDrawingReplaceStateCommandEvent(previousState, state, {
      type: 'replaceState',
      meta: { source },
    });
    if (!event) return null;
    try {
      this._options.onUserDrawingCommand?.(event);
    } catch (error) {
      this._logger?.error(LogCategory.Widget, 'onUserDrawingCommand callback threw', error);
    }
    this._eventEmitter.emit('user_drawing_command', event);
    return event;
  }

  private _measureUserDrawingTextLabelLine = (drawing: UserDrawingTextAnnotation, line: string): number => {
    this._userDrawingTextMeasureCtx ??= document.createElement('canvas').getContext('2d');
    const ctx = this._userDrawingTextMeasureCtx;
    if (!ctx) return line.length * 6;

    const fontSize = normalizeUserDrawingFontSize(drawing.style.fontSize ?? 12);
    const fontFamily = normalizeUserDrawingFontFamily(drawing.style.fontFamily ?? 'sans-serif');
    ctx.font = `${fontSize}px ${fontFamily}`;
    return ctx.measureText(line).width;
  };

  private _getUserDrawingHitTestOptions(): UserDrawingHitTestOptions {
    return {
      labelHeight: 20,
      measureTextLabelLine: this._measureUserDrawingTextLabelLine,
    };
  }

  private _handleUserDrawingInput(point: UserDrawingInputPoint): boolean {
    if (this._userDrawingState.activeTool === 'select') return false;

    this._settleUserDrawingText();
    let drawingId: string | undefined;
    const transactionKey = `place-${++this._userDrawingPlacementCounter}`;
    const changed = this.dispatchUserDrawingCommand({
      type: 'handleInput',
      point,
      options: {
        createId: () => {
          drawingId = createUserDrawingId();
          // Before the first event, so a host that exports from its handler does not save the empty label.
          this._beginTextPlacement({ drawingId, transactionKey, editorOpened: false });
          return drawingId;
        },
      },
      meta: { source: 'pointer', transactionKey },
    });
    if (!drawingId || this._textPlacement?.drawingId !== drawingId) return changed;
    if (this._findTextPlacement()) {
      this._textPlacement.editorOpened = true;
      this.dispatchUserDrawingCommand({
        type: 'beginTextEdit',
        drawingId,
        options: { keepActiveTool: true },
        meta: { source: 'pointer' },
      });
    } else {
      this._endTextPlacement();
    }
    return changed;
  }

  private _handleUserDrawingMeasureStart(point: UserDrawingInputPoint): boolean {
    return this.dispatchUserDrawingCommand({
      type: 'beginMeasure',
      point,
      meta: { source: 'pointer' },
    });
  }

  private _handleUserDrawingMeasureMove(point: UserDrawingInputPoint): boolean {
    return this.dispatchUserDrawingCommand({
      type: 'updateMeasure',
      point,
      meta: { source: 'pointer' },
    });
  }

  private _handleUserDrawingMeasureEnd(): void {
    this.dispatchUserDrawingCommand({
      type: 'endMeasure',
      meta: { source: 'pointer' },
    });
  }

  private _handleUserDrawingMeasureTap(point: UserDrawingInputPoint): boolean {
    return this.dispatchUserDrawingCommand({
      type: 'tapMeasure',
      point,
      meta: { source: 'pointer' },
    });
  }

  private _handleUserDrawingPathDragStart(point: UserDrawingInputPoint): boolean {
    if (!isUserDrawingPathFamilyTool(this._userDrawingState.activeTool)) return false;

    return this.dispatchUserDrawingCommand({
      type: 'beginPathDrag',
      point,
      meta: { source: 'pointer', transactionKey: 'path-drag' },
    });
  }

  private _handleUserDrawingPathDragMove(point: UserDrawingInputPoint): boolean {
    if (!isUserDrawingPathFamilyTool(this._userDrawingState.activeTool)) return false;

    return this.dispatchUserDrawingCommand({
      type: 'appendPathDragPoint',
      point,
      meta: { source: 'pointer', transactionKey: 'path-drag' },
    });
  }

  private _handleUserDrawingPathDragEnd(): void {
    if (!isUserDrawingPathFamilyTool(this._userDrawingState.activeTool)) return;

    this.dispatchUserDrawingCommand({
      type: 'commitPathDrag',
      options: {
        createId: createUserDrawingId,
      },
      meta: { source: 'pointer' },
    });
  }

  private _handleUserDrawingSelection(
    point: DrawingScreenPoint,
    spacesByPaneId: ReadonlyMap<string, DrawingCoordinateSpace>,
    options: Pick<UserDrawingSelectionInputOptions, 'additive'> & { source?: 'mouse' | 'touch' } = {},
  ): UserDrawingSelectionAtPointResult {
    if (this._userDrawingsViewOnly || this._userDrawingState.activeTool !== 'select') {
      return { state: this._userDrawingState, hit: false, changed: false };
    }

    this._settleUserDrawingText();
    const previousState = this._userDrawingState;
    const result = dispatchUserDrawingCommand(previousState, {
      type: 'selectAtPoint',
      point,
      spacesByPaneId,
      options: {
        additive: options.additive,
        hitTest: withFingerReach(this._getUserDrawingHitTestOptions(), options.source),
      },
      meta: { source: 'pointer' },
    });
    this.setUserDrawingState(result.state, { preserveHistory: true });
    this._emitUserDrawingCommandEvent(previousState, result);
    return {
      state: result.state,
      hit: result.hit ?? false,
      changed: result.changed,
    };
  }

  private _handleUserDrawingEditStart(
    point: DrawingScreenPoint,
    spacesByPaneId: ReadonlyMap<string, DrawingCoordinateSpace>,
    options?: DrawingDragEventOptions,
  ): boolean {
    if (this._userDrawingsViewOnly || this._userDrawingState.activeTool !== 'select') return false;

    this._settleUserDrawingText();
    const duplicateOnDrag = options?.duplicateOnDrag === true || this._userDrawingDuplicateEditDragEnabled;
    const transactionKey = `${duplicateOnDrag ? 'duplicate-drag' : 'edit-drag'}-${++this._userDrawingEditDragTransactionCounter}`;
    const previousState = this._userDrawingState;
    const beginDuplicateDrag = () =>
      this.dispatchUserDrawingCommandWithResult({
        type: 'beginDuplicateEditDragAtPoint',
        point,
        spacesByPaneId,
        options: {
          createId: createUserDrawingId,
          hitTest: this._getUserDrawingHitTestOptions(),
        },
        meta: { source: 'pointer', transactionKey },
      });
    const result = duplicateOnDrag
      ? (this._sharedSession?.runBeforeDrag(beginDuplicateDrag) ?? beginDuplicateDrag())
      : dispatchUserDrawingCommand(previousState, {
          type: 'beginEditDragAtPoint',
          point,
          spacesByPaneId,
          options: {
            hitTest: this._getUserDrawingHitTestOptions(),
          },
          meta: { source: 'pointer', transactionKey },
        });
    if (!result.hit || !result.editDrag) return false;

    this._userDrawingEditDrag = result.editDrag;
    this._userDrawingEditDragTransactionKey = transactionKey;
    this.setUserDrawingState(result.state, { preserveHistory: true });
    if (!duplicateOnDrag) {
      this._emitUserDrawingCommandEvent(previousState, result);
    }
    return true;
  }

  private _setUserDrawingDuplicateEditDragEnabled(enabled: boolean): void {
    this._userDrawingDuplicateEditDragEnabled = enabled;
    this._ui?.setUserDrawingDuplicateEditDragEnabled?.(enabled);
  }

  private _handleUserDrawingContextMenu(
    point: DrawingScreenPoint,
    spacesByPaneId: ReadonlyMap<string, DrawingCoordinateSpace>,
  ): ContextMenuItem[] {
    if (this._userDrawingsViewOnly || this._userDrawingState.activeTool !== 'select') return [];

    const hitTest = this._getUserDrawingHitTestOptions();
    const previousState = this._userDrawingState;
    const result = resolveUserDrawingContextActionsAtPoint(previousState, point, spacesByPaneId, { hitTest });
    if (!result.hit) return [];
    if (result.changed) {
      this.setUserDrawingState(result.state, { preserveHistory: true });
      this._emitUserDrawingCommandEvent(previousState, {
        state: result.state,
        changed: true,
        command: {
          type: 'selectAtPoint',
          point,
          spacesByPaneId,
          options: { hitTest },
          meta: { source: 'contextMenu' },
        },
        meta: { source: 'contextMenu' },
        hit: true,
      });
    }

    return result.items.map((item) => ({
      position: item.groupId === 'visibility' ? 'bottom' : 'top',
      text: item.label,
      enabled: item.enabled,
      click: () => this._dispatchUserDrawingContextAction(item),
    }));
  }

  private _dispatchUserDrawingContextAction(item: UserDrawingContextActionItem): void {
    if (!item.enabled) return;
    const { command } = item;
    if (command.type === 'styleAction') {
      if (command.visible !== undefined) {
        this.setUserDrawingVisibility(command.visible);
      }
      if (command.locked !== undefined) {
        this.setUserDrawingLocked(command.locked, { includeLocked: command.includeLocked });
      }
      return;
    }

    if (command.type === 'openProperties') {
      this.openUserDrawingProperties();
      return;
    }

    if (command.type === 'openObjectTree') {
      this.openUserDrawingObjectTree();
      return;
    }

    if (command.type === 'editText') {
      this.beginUserDrawingTextEdit(command.drawingId);
      return;
    }

    if (command.type === 'copySelected') {
      this.copySelectedUserDrawing();
      return;
    }

    if (command.type === 'updateStyle') {
      this.updateUserDrawingStyle(command.style);
      return;
    }

    if (command.type === 'setTextAlign') {
      this.setUserDrawingTextAlign(command.textAlign);
      return;
    }

    if (command.type === 'setTrendLineExtend') {
      this.setUserDrawingTrendLineExtend(command.extend);
      return;
    }

    if (command.type === 'setIconName') {
      this.setUserDrawingIconName(command.iconName);
      return;
    }

    if (command.type === 'toolbarAction') {
      if (command.action === 'duplicateSelected') {
        this.dispatchUserDrawingCommand({
          type: 'duplicate',
          options: {
            createId: createUserDrawingId,
          },
          meta: { source: 'contextMenu' },
        });
      } else if (command.action === 'deleteSelected') {
        this.dispatchUserDrawingCommand({ type: 'delete', meta: { source: 'contextMenu' } });
      } else {
        this.dispatchUserDrawingCommand({
          type: 'reorder',
          action: command.action,
          meta: { source: 'contextMenu' },
        });
      }
    }
  }

  private _handleUserDrawingEditMove(point: DrawingScreenPoint): boolean {
    if (!this._userDrawingEditDrag) return false;

    return this.dispatchUserDrawingCommand({
      type: 'applyEditDrag',
      drag: this._userDrawingEditDrag,
      point,
      meta: { source: 'pointer', transactionKey: this._userDrawingEditDragTransactionKey },
    });
  }

  private _handleUserDrawingEditEnd(): void {
    this._userDrawingEditDrag = null;
    this._userDrawingEditDragTransactionKey = 'edit-drag';
    this._sharedSession?.handleChartChange();
  }

  private _handlePaneDoubleClick(
    paneId: string,
    point: DrawingScreenPoint,
    spacesByPaneId: ReadonlyMap<string, DrawingCoordinateSpace>,
    source?: 'mouse' | 'touch',
  ): void {
    const intent = this._userDrawingsViewOnly
      ? null
      : resolveUserDrawingEditIntentAtPoint(this._userDrawingState, point, spacesByPaneId, {
          source: 'pointer',
          hitTest: withFingerReach(this._getUserDrawingHitTestOptions(), source),
        });

    if (intent && intent.type !== 'pane') {
      let nextState = this._userDrawingState;
      let changed = false;
      const commandResults: Array<{ previousState: UserDrawingState; result: UserDrawingCommandDispatchResult }> = [];
      for (const command of intent.commands) {
        const previousState = nextState;
        const result = dispatchUserDrawingCommand(nextState, command);
        nextState = result.state;
        changed = result.changed || changed;
        commandResults.push({ previousState, result });
      }
      if (changed) {
        this.setUserDrawingState(nextState, { preserveHistory: true });
        for (const { previousState, result } of commandResults) {
          this._emitUserDrawingCommandEvent(previousState, result);
        }
      }
      if (intent.type === 'properties') {
        this.openUserDrawingProperties(intent.drawingId);
      }
      return;
    }

    this._paneManager.toggleMaximizePane(paneId);
    this._scheduler.markDirty(DIRTY.LAYOUT | DIRTY.VIEWPORT);
  }

  /**
   * Get active chart index (synchronous - TradingView compatible)
   */
  activeChartIndex(): number {
    return 0;
  }

  // ============================================================================
  // Styling
  // ============================================================================

  /**
   * Apply style overrides (TradingView-style dot-notation paths)
   */
  applyOverrides(overrides: ChartOverrides): void {
    const newOptions = applyChartOverridesToRenderOptions(this._renderOptions, overrides);

    this._setRenderOptions(newOptions);

    // Keep the persisted toggle in step, or an override-hidden volume still
    // saves as visible and comes back on the next load.
    if (overrides['volumePaneProperties.showVolume'] !== undefined && this._chartStore) {
      this._chartStore.settings.setKey('showVolume', newOptions.showVolume ?? true);
    }

    // Re-render if already mounted. OPTIONS so color overrides also re-theme the
    // renderer and the DOM chrome (CSS vars), matching changeTheme().
    if (this._ui && this._bars.length > 0) {
      this._scheduler.markDirty(DIRTY.OPTIONS | DIRTY.FULL);
    }
  }

  /**
   * Apply study overrides
   * @stub Not yet implemented
   */
  applyStudiesOverrides(_overrides: Record<string, unknown>): void {
    // TODO: Implement when study support is added
  }

  /**
   * Set CSS custom property
   * @stub Not yet implemented
   */
  setCSSCustomProperty(_key: string, _value: string): void {
    // TODO: Implement CSS custom properties support
  }

  // ============================================================================
  // Events
  // ============================================================================

  /**
   * Subscribe to widget events
   */
  subscribe<TEvent extends WidgetEvent>(event: TEvent, callback: WidgetEventCallback<TEvent>): void;
  subscribe(event: WidgetEvent, callback: EventCallback): void {
    this._eventEmitter.subscribe(event, callback);
  }

  /**
   * Unsubscribe from widget events
   */
  unsubscribe<TEvent extends WidgetEvent>(event: TEvent, callback: WidgetEventCallback<TEvent>): void;
  unsubscribe(event: WidgetEvent, callback: EventCallback): void {
    this._eventEmitter.unsubscribe(event, callback);
  }

  // ============================================================================
  // Keyboard Shortcuts
  // ============================================================================

  // Bound event handlers for cleanup
  private _boundHandleKeyDown: ((e: KeyboardEvent) => void) | null = null;
  private _boundHandleKeyUp: ((e: KeyboardEvent) => void) | null = null;
  private _boundHandleMouseEnter: (() => void) | null = null;
  private _boundHandleMouseLeave: (() => void) | null = null;

  // Track if mouse is over the container (for keyboard event handling)
  private _isHovered = false;

  /**
   * Set up keyboard event listeners
   * Uses document-level listeners with hover tracking for robust keyboard handling
   * This matches TradingView's behavior where shortcuts work when mouse is over chart
   */
  private _setupKeyboardListeners(): void {
    // Make container focusable (tabIndex -1 = focusable but not in tab order)
    this._container.tabIndex = -1;
    // Remove focus outline since we're using hover-based activation
    this._container.style.outline = 'none';

    // Store bound handlers for cleanup
    this._boundHandleKeyDown = this._handleKeyDown.bind(this);
    this._boundHandleKeyUp = this._handleKeyUp.bind(this);
    this._boundHandleMouseEnter = () => {
      this._isHovered = true;
      // Taking focus from the drawing text editor would end the edit.
      if (this._userDrawingState.textEdit) return;
      // Focus the container so keyboard events have it as target
      // This is important for useHotkeyHandlers' isValidHotkeyPress check
      this._container.focus();
    };
    this._boundHandleMouseLeave = () => {
      this._isHovered = false;
    };

    // Use document-level listeners so we can receive keyboard events regardless of focus
    document.addEventListener('keydown', this._boundHandleKeyDown);
    document.addEventListener('keyup', this._boundHandleKeyUp);

    // Track mouse hover state and manage focus
    this._container.addEventListener('mouseenter', this._boundHandleMouseEnter);
    this._container.addEventListener('mouseleave', this._boundHandleMouseLeave);
  }

  /**
   * Create a synthetic KeyboardEvent with the chart container as target
   * This is necessary because document-level events have arbitrary targets,
   * but useHotkeyHandlers checks if target is an input element to reject events
   */
  private _createSyntheticKeyboardEvent(original: KeyboardEvent): KeyboardEvent {
    // Create a new event that will be dispatched on our container
    // This way, e.target will be our container instead of some random focused element
    const syntheticEvent = new KeyboardEvent(original.type, {
      key: original.key,
      code: original.code,
      keyCode: original.keyCode,
      charCode: original.charCode,
      which: original.which,
      ctrlKey: original.ctrlKey,
      shiftKey: original.shiftKey,
      altKey: original.altKey,
      metaKey: original.metaKey,
      repeat: original.repeat,
      bubbles: false, // Don't bubble to prevent double-handling
      cancelable: true,
    });
    return syntheticEvent;
  }

  /**
   * Check if keyboard event originated from an input element
   * If so, we should not process it as a hotkey
   */
  private _isInputElement(e: KeyboardEvent): boolean {
    const target = e.target;
    if (!(target instanceof HTMLElement)) return false;

    const tagName = target.tagName?.toUpperCase();
    if (tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT') {
      return true;
    }

    // Also check for contenteditable elements
    if (target.isContentEditable) {
      return true;
    }

    return false;
  }

  private _getKeyboardFocusOwner(e: KeyboardEvent): UserDrawingKeyboardFocusOwner {
    const target = e.target;
    if (!(target instanceof HTMLElement)) return 'chart';
    if (this._isInputElement(e)) return 'textInput';

    const appControl = target.closest(
      'button,a,[role="button"],[role="checkbox"],[role="menuitem"],[role="option"],[role="radio"],[role="slider"],[role="switch"],[role="tab"],[aria-haspopup]',
    );
    return appControl ? 'appControl' : 'chart';
  }

  /**
   * Handle keyboard down event
   */
  private _handleKeyDown(e: KeyboardEvent): void {
    if (this._disposed) {
      return;
    }

    if (this._userDrawingObjectTreePanel) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this._userDrawingObjectTreePanel.close();
      }
      return;
    }

    if (this._userDrawingPropertiesPanel) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this._userDrawingPropertiesPanel.close();
      }
      return;
    }

    // Only process keyboard events when mouse is over the chart
    if (!this._isHovered) {
      return;
    }

    const focusOwner = this._getKeyboardFocusOwner(e);

    // Don't capture events when user is typing or focused in app-owned controls.
    if (focusOwner !== 'chart') {
      return;
    }

    if (
      this.dispatchUserDrawingKeyboardAction({
        key: e.key,
        code: e.code,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
        shiftKey: e.shiftKey,
        focusOwner,
      })
    ) {
      e.stopPropagation();
      e.preventDefault();
      return;
    }

    for (const [shortcut, callback] of this._shortcuts) {
      if (this._matchShortcut(e, shortcut)) {
        callback(e);
        // Stop propagation to prevent other listeners from handling the same event
        // This prevents double-triggering of hotkey actions
        e.stopPropagation();
        e.preventDefault();
      }
    }
  }

  /**
   * Handle keyboard up event
   */
  private _handleKeyUp(e: KeyboardEvent): void {
    // Only process keyboard events when mouse is over the chart
    if (!this._isHovered) {
      return;
    }

    // Don't capture events when user is typing in an input (e.g., modal search)
    if (this._isInputElement(e)) {
      return;
    }

    for (const [shortcut, callback] of this._shortcuts) {
      if (this._matchShortcut(e, shortcut)) {
        callback(e);
        // Stop propagation to prevent other listeners from handling the same event
        e.stopPropagation();
        e.preventDefault();
      }
    }
  }

  /**
   * Match a keyboard event against a shortcut string
   * Supports formats: "b", "ctrl+b", "shift+a", "Escape", "ctrl+shift+c"
   */
  private _matchShortcut(e: KeyboardEvent, shortcut: string): boolean {
    const parts = shortcut.toLowerCase().split('+');
    const key = parts.pop()!;
    const modifiers = new Set(parts);

    // Check key - match against both key and code (for special keys)
    const eventKey = e.key.toLowerCase();
    const eventCode = e.code.toLowerCase();
    if (eventKey !== key && eventCode !== key) {
      return false;
    }

    // Check modifiers
    if (modifiers.has('ctrl') !== e.ctrlKey) return false;
    if (modifiers.has('alt') !== e.altKey) return false;
    if (modifiers.has('shift') !== e.shiftKey) return false;
    if (modifiers.has('meta') !== e.metaKey) return false;

    return true;
  }

  /**
   * Register keyboard shortcut handler
   */
  onShortcut(shortcut: string, callback: (e: KeyboardEvent) => void): void {
    this._shortcuts.set(shortcut, callback);
  }

  // ============================================================================
  // Context Menu
  // ============================================================================

  /**
   * Register a renderer for the whole menu, in place of a list of items.
   * Applies to the "+" button only; the chart places and dismisses what it
   * returns and draws nothing inside it.
   */
  renderContextMenu(renderer: (context: ContextMenuRenderContext) => HTMLElement | null): void {
    this._contextMenuRenderer = renderer;
    this._ui?.setContextMenuRenderer(renderer);
  }

  /** Called when anything but the host dismisses a host-rendered menu. */
  onContextMenuClose(handler: () => void): void {
    this._contextMenuCloseHandler = handler;
    this._ui?.setContextMenuCloseHandler(handler);
  }

  setAnalysisRequestHandler(handler: ((intent: AnalysisRequestIntent) => void) | undefined): void {
    if (this._disposed) return;
    this._options.onAnalysisRequest = handler;
    this._ui?.setAnalysisRequestHandler(handler);
  }

  startAnalysisSelection(): boolean {
    if (this._disposed || !this._options.onAnalysisRequest) return false;
    this._ensureUI();
    return this._ui?.startAnalysisSelection() ?? false;
  }

  cancelAnalysisSelection(): void {
    this._ui?.cancelAnalysisSelection();
  }

  /** Register the context menu callback for right-click or the "+" button. */
  onContextMenu(callback: ContextMenuCallback): void {
    this._contextMenuCallback = callback;
    const menu = withBuiltInContextMenuItems(callback, this._builtInContextMenuItems);
    if (this._ui && menu) {
      this._ui.setContextMenuCallback(menu);
    }
  }

  private _volumeContextMenuItem(): BuiltInContextMenuItem {
    const showVolume = this._renderOptions.showVolume !== false;
    return {
      text: showVolume ? 'Hide Volume' : 'Show Volume',
      click: () => this._setVolumeVisible(!showVolume),
    };
  }

  /** A user edit. Loading a layout writes the setting itself, so it does not count as an unsaved change. */
  private _setVolumeVisible(showVolume: boolean): void {
    if (showVolume === (this._renderOptions.showVolume !== false)) return;
    this._mergeRenderOptions({ showVolume });
    this._chartStore?.settings.setKey('showVolume', showVolume);
    this._markDirty();
    this._scheduler.markDirty(DIRTY.OPTIONS | DIRTY.FULL);
  }

  // ============================================================================
  // Save/Load (Stubs)
  // ============================================================================

  /**
   * Save chart state
   * @stub Not yet implemented
   */
  save(callback: (state: object) => void): void {
    this._logger?.warn(LogCategory.Layout, 'Method not implemented: save');
    // Return minimal state
    callback({
      symbol: this._symbol,
      interval: this._interval,
      viewport: this._viewport,
    });
  }

  /**
   * Load chart state
   * @stub Not yet implemented
   */
  load(_state: object): Promise<void> {
    this._logger?.warn(LogCategory.Layout, 'Method not implemented: load');
    // TODO: Implement state restoration
    return Promise.resolve();
  }

  /**
   * Save chart to server
   * @stub Not yet implemented
   */
  saveChartToServer(
    _onComplete?: () => void,
    onFail?: (error: SaveChartErrorInfo) => void,
    _options?: SaveChartToServerOptions,
  ): void {
    this._logger?.warn(LogCategory.Layout, 'Method not implemented: saveChartToServer');
    onFail?.({ message: 'Method not implemented: saveChartToServer' });
  }

  // ============================================================================
  // Layout Selector Handlers
  // ============================================================================

  private _takeMarketDrawings(): UserDrawing[] {
    return takeMarketDrawings(this._marketDrawings, this._currentMarketSymbol());
  }

  private _switchMarketDrawings(previousMarket: string): void {
    if (previousMarket === this._currentMarketSymbol()) return;
    this._sharedSession?.handleMarketChange(this._currentMarketSymbol());
    addMarketDrawings(this._marketDrawings, previousMarket, this._getOwnUserDrawingState().drawings);
    this._replaceMarketDrawings(this._userDrawingState, { notifyCommand: false });
  }

  /** `renewTakenIds` for a whole state, with everything outside the undo history that names a renewed drawing. */
  private _renewTakenIds(state: UserDrawingState, held: readonly UserDrawing[]): UserDrawingState {
    const { drawings, renewed } = renewTakenIds(state.drawings, held);
    if (renewed.size === 0) return drawings.length === state.drawings.length ? state : { ...state, drawings };
    const renew = (id: string) => renewed.get(id) ?? id;
    if (this._userDrawingPropertiesPanelDrawingId)
      this._userDrawingPropertiesPanelDrawingId = renew(this._userDrawingPropertiesPanelDrawingId);
    this._handleUserDrawingEditEnd();
    const { selection } = state;
    return {
      ...state,
      drawings,
      selection: selection && {
        ...selection,
        drawingId: renew(selection.drawingId),
        ...(selection.drawingIds && { drawingIds: selection.drawingIds.map(renew) }),
      },
    };
  }

  private _drawingsAddedSinceStartup(): Array<[string, UserDrawing[]]> {
    return [...this._marketDrawings, [this._currentMarketSymbol(), this._getOwnUserDrawingState().drawings] as const]
      .map(([market, drawings]): [string, UserDrawing[]] => [
        market,
        drawings.filter((drawing) => !this._startupDrawingKeys.has(getDrawingKey(drawing))),
      ])
      .filter(([, drawings]) => drawings.length > 0);
  }

  private _storeMarketDrawings(state: UserDrawingState): void {
    const store = this._chartStore?.settings;
    if (!store) return;
    store.set({
      ...store.get(),
      symbol: this._currentMarketSymbol(),
      marketDrawings: Object.fromEntries(this._marketDrawings),
      userDrawingState: serializeUserDrawingStateForLayout(state),
    });
  }

  /** Shows the current market's drawings with the given state's preferences. */
  private _replaceMarketDrawings(preferences: UserDrawingState, { notifyCommand }: { notifyCommand: boolean }): void {
    const state = createUserDrawingState({
      ...preferences,
      drawings: this._takeMarketDrawings(),
      selection: null,
      draft: null,
      textEdit: null,
      measure: null,
    });
    this._storeMarketDrawings(state);
    this._runWithOwnDrawings(() => {
      this._handleUserDrawingEditEnd();
      this.setUserDrawingState(state, { markLayoutDirty: false, notifyCommand, source: 'layout' });
    });
  }

  /** What a layout says about the chart, apart from its indicators at work, its drawings and its view. */
  private _applyLayoutSettings(settings: ChartSettings): void {
    // Apply loaded settings to the in-memory store so auto-save can read them
    if (this._chartStore) {
      this._chartStore.settings.setKey('showVolume', settings.showVolume);
      this._chartStore.settings.setKey('showIndicatorOutputAxisLabels', settings.showIndicatorOutputAxisLabels);
      this._chartStore.settings.setKey('volumeHeight', settings.volumeHeight);
      this._chartStore.settings.setKey('chartType', settings.chartType || 'candle');
      this._chartStore.settings.setKey('chartProperties', settings.chartProperties);
      this._chartStore.settings.setKey('preservedTvProperties', settings.preservedTvProperties);
      if (!this.sharesIndicators) this._chartStore.settings.setKey('indicators', settings.indicators || []);
      this._chartStore.settings.setKey('preservedTradingViewStudies', settings.preservedTradingViewStudies);
    }

    // The store alone does not render. Volume is drawn from _renderOptions, so a
    // loaded layout has to reach it or the chart shows the previous layout's
    // volume while claiming the new one's on the next save.
    // Rebuilt from the base rather than merged into the current options.
    // _renderOptions is cumulative: merging would leave the previous layout's
    // colours in place for any property the new layout does not set, so the
    // chart would draw layout A while saving layout B.
    this._setRenderOptions({
      ...applyChartOverridesToRenderOptions(this._baseRenderOptions(), settings.chartProperties ?? {}),
      showVolume: settings.showVolume,
      showIndicatorOutputAxisLabels: settings.showIndicatorOutputAxisLabels,
    });
  }

  /**
   * Handle loading a layout from the LayoutSelector
   */
  private _handleLoadLayout(
    savedSettings: ChartSettings,
    warnings: string[],
    _layoutId: string | number,
    _layoutName: string,
    { coldStart = false, ownerMarket = this._currentMarketSymbol() }: { coldStart?: boolean; ownerMarket?: string } = {},
  ): void {
    if (warnings.length > 0) {
      this._logger?.warn(LogCategory.Layout, 'Layout load warnings', warnings);
    }
    this._settleUserDrawingText();
    const settings = this._nameLayoutPanes(savedSettings);

    // Claim bare content for the matching market that initiated the load.
    const savedMarket =
      settings.symbol === getCleanSymbol(ownerMarket) ? ownerMarket : normalizeMarketSymbol(settings.symbol);
    const legacyUnqualified = !savedMarket.includes(':');
    const early = coldStart ? this._drawingsAddedSinceStartup() : [];
    const savedDrawingState = deserializeUserDrawingStateFromLayout(settings.userDrawingState);
    this._marketDrawings = readLayoutDrawings(settings, savedMarket);
    for (const [market, drawings] of early) {
      const held = [...this._marketDrawings.values()].flat();
      const added = this._renewTakenIds(createUserDrawingState({ drawings }), held);
      addMarketDrawings(this._marketDrawings, market, added.drawings);
    }

    // Update interval if different
    if (settings.interval && settings.interval !== this._interval) {
      this._chartApi.setResolution(settings.interval);
    }

    this._applyLayoutSettings(settings);
    this._chartStore?.settings.setKey('autoScale', settings.autoScale);
    this._chartStore?.settings.setKey('interval', settings.interval || this._interval);
    // In a shared session the chart keeps showing the room's. The layout's come back at its end.
    if (this.sharesIndicators) this._sharedSession!.replaceOwnIndicators(settings.indicators || []);
    else this._replaceRuntimeIndicators(settings.indicators || []);
    this._replaceMarketDrawings(savedDrawingState ?? createUserDrawingState(), { notifyCommand: true });
    // The mark can come from the chart this one replaced, whose edits this read has just replaced too.
    const ownEdits = this._layoutEditRevision > 0 && this._chartStore?.isDirty.get();
    if (early.length > 0 || (coldStart && ownEdits)) this._markDirty();
    else if (coldStart) this._chartStore?.isDirty.set(false);

    // Both ways: the chart may be on the other setting from before this layout.
    if (settings.autoScale) this._viewportController.enableAutoScale('main');
    else this._viewportController.disableAutoScale('main');

    // AGT-416: a startup restore keeps only the saved zoom and opens at the newest
    // bar, as native does (AGT-148). The auto-saved window is absolute, so a reload
    // hours later opened that far behind the market and never followed it.
    const viewportMatchesMarket =
      savedMarket === this._currentMarketSymbol() || (legacyUnqualified && savedMarket === this._symbol);
    if (coldStart && settings.viewport && viewportMatchesMarket) {
      const layoutIntervalMs = intervalToMs(settings.interval || this._interval);
      this._viewportController.restoreAtLiveEdge(
        (settings.viewport.endTime - settings.viewport.startTime) / layoutIntervalMs,
      );
      // Bars not loaded yet, or for an interval the layout just switched away from:
      // their load restores from the view scale.
      if (this._barsAreForRequestedMarket()) {
        this._viewport = this._viewportController.handleBarsLoaded(this._bars, intervalToMs(this._interval));
        this._liveEdgeBarTime = this._bars.at(-1)?.time;
        this._ui?.setViewport(this._viewport);
        this._requestHistoryForViewport();
      }
    } else if (settings.viewport && viewportMatchesMarket) {
      const vp = {
        startTime: settings.viewport.startTime,
        endTime: settings.viewport.endTime,
        priceMin: settings.viewport.priceMin,
        priceMax: settings.viewport.priceMax,
      };
      if (this._chartStore) {
        this._chartStore.settings.setKey('viewport', settings.viewport);
      }
      if (this._isLoadingBars || !this._barsAreForRequestedMarket()) {
        // The bars on screen are not the layout's (its timeframe is loading, or a load
        // failed and left the previous timeframe's). Its window belongs to the next load:
        // written into `_viewport` now, it sat over bars it does not describe, and a
        // switch measured it in them (60x the zoom).
        this._viewportController.placeNextLoad(
          createLayoutPlacement(vp, intervalToMs(settings.interval || this._interval), {
            keepPrice: settings.autoScale === false,
          }),
        );
      } else {
        this._viewportController.clearPendingPlacement();
        this._viewport = vp;
        this._ui?.setViewport(vp);
        // A saved layout carries absolute times rather than a bar count, so it can
        // outrun the loaded page by even more than a restored view scale does.
        this._requestHistoryForViewport();
      }
    }

    // Re-render to reflect the loaded layout
    this._scheduler.markDirty(DIRTY.FULL);
  }

  /**
   * Save the current layout (update in place).
   * Called from the layout selector "Save" action.
   */
  private _handleSaveCurrentLayout(): void {
    if (!this._chartStore || !this._options.save_load_adapter) return;

    const currentLayout = this._chartStore.currentLayout.get();
    if (!currentLayout.layoutId || !currentLayout.layoutName) {
      // No layout loaded — treat as "Save As"
      void this._ui
        ?.requestText({ title: 'Save layout as', placeholder: 'Layout name', submitLabel: 'Save' })
        .then((name) => {
          if (name && this._chartStore) this._handleSaveAsLayout(name);
        });
      return;
    }

    // The startup layout has not been read yet, so writing would replace content nobody has seen.
    if (this._isStartupLayoutOwed()) {
      this._logger?.warn(LogCategory.Layout, 'Layout not saved: it is still loading');
      this._chartStore.saveStatus.set('error');
      this._scheduler.markDirty(DIRTY.FULL);
      return;
    }
    this._updateSavedLayout(String(currentLayout.layoutId), currentLayout.layoutName);
  }

  /**
   * Save as a new layout with the given name.
   * Called from the layout selector "Save As" action.
   */
  private _handleSaveAsLayout(layoutName: string): void {
    if (!this._chartStore || !this._options.save_load_adapter) return;

    this._layoutSelectionRevision += 1;
    this._createSavedLayout(layoutName, false);
  }

  /**
   * Load a layout by ID, once autosave has written what the pick would replace.
   * Called from the layout selector list items.
   */
  private _handleLoadLayoutById(layoutId: string | number): void {
    const adapter = this._options.save_load_adapter;
    if (!adapter) return;
    const selectionId = ++this._layoutSelectionRequestId;
    const request = this._captureMarketRequest(this._datafeed.getSourceIdentity?.());
    const isCurrent = () => {
      // Within one generation, a bare market only gains the venue its own resolve reported.
      const marketSymbol = request.marketSymbol.includes(':') ? request.marketSymbol : this._currentMarketSymbol();
      return (
        selectionId === this._layoutSelectionRequestId && this._isCurrentLayoutMarket({ ...request, marketSymbol })
      );
    };
    // The pick outranks a pending startup restore, which could change the interval under it.
    this._layoutSelectionPending = true;
    if (this._initialLayoutRequest) this._initialLayoutRequest = { ...this._initialLayoutRequest, generation: -1 };

    const read = async () => {
      const { readPickedLayout } = await import('./transformer');
      // Autosave waits for the pick, so only then must the pick end.
      return readPickedLayout(layoutId, adapter, this._autoSaves() ? LAYOUT_ANSWER_LIMIT_MS : undefined);
    };
    const saveThenRead = async () => {
      // Reads again after an edit made while it was reading: the pick may be the layout on the chart.
      // A host that keeps updating drawings must not hold the pick back for ever.
      const discards = () => confirm('Your last changes could not be saved. Load the layout and lose them?');
      for (let pass = 1; ; pass += 1) {
        const saved = await this._autoSaveNow();
        if (!isCurrent()) return null;
        if (!saved && !discards()) return null;
        const layout = await read();
        if (!isCurrent()) return null;
        if (!saved || !this._hasEditsToAutoSave()) return layout;
        if (pass === LAYOUT_PICK_PASSES) return discards() ? layout : null;
      }
    };
    saveThenRead()
      .then((layout) => {
        if (!layout) return;
        const { layoutName, result } = layout;
        if (result.contentUnavailable) throw new Error(result.warnings.join('; '));
        this._initialLayoutLoaded = true;
        this._layoutSelectionRevision += 1;
        this._layoutConflict = null;
        this._handleLoadLayout(result.data, result.warnings, layoutId, layoutName);

        // Update layout selector state
        if (this._chartStore) {
          this._chartStore.currentLayout.set({ layoutId: String(layoutId), layoutName });
          this._chartStore.isDirty.set(false);
          // A failed or unanswered save belongs to the layout just left.
          if (['error', 'saving'].includes(this._chartStore.saveStatus.get())) this._chartStore.saveStatus.set('idle');
        }
        this._layoutSave = null;
        this._ui?.setCurrentLayout(layoutId, layoutName);
      })
      .catch((error) => {
        if (isCurrent()) this._logger?.error(LogCategory.Layout, 'Failed to load layout', error);
      })
      .then(() => {
        if (this._disposed || selectionId !== this._layoutSelectionRequestId) return;
        this._layoutSelectionPending = false;
        if (this._chartStore?.isDirty.get()) this._scheduleAutoSave();
        // A pick that never applied leaves the startup layout owed. A pending resolve restores it itself.
        if (this._symbolInfoIsRequested()) {
          this._loadLayoutFromAdapter(this._captureMarketRequest(this._symbolInfoSource));
        }
      });
  }

  /**
   * Delete a layout by ID.
   * Called from the layout selector delete action.
   */
  private _handleDeleteLayout(layoutId: string | number): void {
    if (!this._options.save_load_adapter) return;

    import('./transformer').then(({ deleteLayout }) => {
      deleteLayout(layoutId, this._options.save_load_adapter!)
        .then(() => {
          // If we deleted the currently loaded layout, clear it
          if (this._chartStore) {
            const current = this._chartStore.currentLayout.get();
            if (current.layoutId && String(current.layoutId) === String(layoutId)) {
              this._layoutSelectionRevision += 1;
              this._deletedLayoutEdit = this._layoutEditRevision;
              // A save still running belongs to the layout that is gone.
              this._layoutSave = null;
              if (this._chartStore.saveStatus.get() === 'saving') this._chartStore.saveStatus.set('idle');
              this._chartStore.currentLayout.set({ layoutId: null, layoutName: null });
              this._ui?.setCurrentLayout(null, null);
            }
          }
        })
        .catch((error) => {
          this._logger?.error(LogCategory.Layout, 'Failed to delete layout', error);
        });
    });
  }

  /**
   * Rename a layout.
   * Called from the layout selector rename action.
   */
  private _handleRenameLayout(layoutId: string | number, newName: string): void {
    if (!this._options.save_load_adapter) return;
    this._layoutRenames.set(String(layoutId), newName);
    this._lastRename += 1;
    const rename = this._lastRename;

    import('./transformer')
      .then(({ renameTealchartLayout }) =>
        renameTealchartLayout(String(layoutId), newName, this._options.save_load_adapter!),
      )
      .then(() => {
        // A rename that a newer one went past ends after it.
        if (rename < (this._shownRenames.get(String(layoutId)) ?? 0)) return;
        this._shownRenames.set(String(layoutId), rename);
        // If this is the current layout, update state
        if (this._chartStore) {
          const current = this._chartStore.currentLayout.get();
          if (current.layoutId && String(current.layoutId) === String(layoutId)) {
            this._chartStore.currentLayout.set({ layoutId: current.layoutId, layoutName: newName });
            this._ui?.setCurrentLayout(current.layoutId, newName);
          }
        }
      })
      .catch((error) => {
        this._logger?.error(LogCategory.Layout, 'Failed to rename layout', error);
      })
      .finally(() => {
        if (this._layoutRenames.get(String(layoutId)) === newName) this._layoutRenames.delete(String(layoutId));
      });
  }

  /**
   * Show save success status with auto-fade
   */
  private _showSaveSuccess(): void {
    if (!this._chartStore) return;
    this._chartStore.saveStatus.set('success');
    this._scheduler.markDirty(DIRTY.FULL);

    // Another save may show its own status by then.
    setTimeout(() => {
      if (this._chartStore?.saveStatus.get() !== 'success') return;
      this._chartStore.saveStatus.set('success-fading');
      this._scheduler.markDirty(DIRTY.FULL);
      setTimeout(() => {
        if (this._chartStore?.saveStatus.get() !== 'success-fading') return;
        this._chartStore.saveStatus.set('idle');
        this._scheduler.markDirty(DIRTY.FULL);
      }, 500);
    }, 500);
  }

  // ============================================================================
  // Study (indicator) templates
  // ============================================================================

  /** TradingView-format template of the chart's current indicators. */
  private _createStudyTemplate(options: CreateStudyTemplateOptions): TvStudyTemplate {
    return buildTvStudyTemplate(this._getCurrentSettings(), options);
  }

  /**
   * Replace every indicator with the template's, as TradingView does. The price
   * series and drawings stay. Indicators have no undo stack here, so this is one
   * store write followed by one runtime rebuild — the same path a layout load
   * takes for indicators.
   */
  private _applyStudyTemplate(template: unknown): ReadStudyTemplateResult {
    const read = readTvStudyTemplate(template, this._customTealscriptIndicators);
    if (!read) throw new Error('This is not an indicator template.');
    const result = { ...read, indicators: this._assignPanes(read.indicators) };

    // A template saved with its interval switches to it, like TradingView. The
    // symbol is not applied: the host owns which market a chart shows.
    if (result.interval && result.interval !== this._interval) {
      this._chartApi.setResolution(result.interval as ResolutionString);
    }
    if (this._chartStore) {
      this._chartStore.settings.setKey('indicators', result.indicators);
      this._chartStore.settings.setKey(
        'preservedTradingViewStudies',
        result.preservedTradingViewStudies.length > 0 ? result.preservedTradingViewStudies : undefined,
      );
    }
    this._replaceRuntimeIndicators(result.indicators);
    this._markDirty();
    return result;
  }

  /** The host save/load adapter's four study-template methods, behind the toolbar menu. */
  private _createIndicatorTemplateCallbacks(adapter: StudyTemplateSaveLoadAdapter): IndicatorTemplateCallbacks {
    return {
      getAll: () => adapter.getAllStudyTemplates().then((templates) => templates.map((template) => template.name)),
      save: (name) => adapter.saveStudyTemplate({ name, content: JSON.stringify(this._createStudyTemplate({})) }),
      apply: (name) =>
        adapter.getStudyTemplateContent({ name }).then((content) => {
          if (this._disposed) return { missingStudies: [], unsupportedStudies: [] };
          const result = this._applyStudyTemplate(content);
          return {
            missingStudies: result.missingTealscriptStudies.map((study) => study.name),
            unsupportedStudies: result.unsupportedStudies,
          };
        }),
      remove: (name) => adapter.removeStudyTemplate({ name }),
    };
  }

  /**
   * Get current chart settings for saving
   */
  private _getCurrentSettings(): ChartSettings {
    // Gather settings from persisted state
    const storeSettings = this._chartStore?.settings.get();
    return {
      userDrawingState: this.exportUserDrawingStateForLayout(),
      indicators: this.sharesIndicators ? [...this._sharedSession!.ownIndicators] : (storeSettings?.indicators ?? []),
      preservedTradingViewStudies: storeSettings?.preservedTradingViewStudies,
      symbol: this._currentMarketSymbol(),
      interval: this._interval,
      showVolume: storeSettings?.showVolume ?? this._renderOptions.showVolume ?? true,
      showIndicatorOutputAxisLabels:
        storeSettings?.showIndicatorOutputAxisLabels ?? this._renderOptions.showIndicatorOutputAxisLabels ?? true,
      // Height stays sourced from what actually renders. The settings store is
      // seeded from DEFAULT_CHART_SETTINGS, not from the host's renderOptions,
      // so reading height from it would save a value the chart never drew.
      volumeHeight: this._renderOptions.volumeHeight ?? 0.2,
      chartType: storeSettings?.chartType ?? 'candle',
      autoScale: storeSettings?.autoScale ?? true,
      viewport: this._viewport && this._barsMarketKey === this._currentMarketKey()
        ? {
            startTime: this._viewport.startTime,
            endTime: this._viewport.endTime,
            priceMin: this._viewport.priceMin,
            priceMax: this._viewport.priceMax,
          }
        : undefined,
      marketDrawings: Object.fromEntries(this._marketDrawings),
      unreadPanes: this._unreadLayoutPanes ?? undefined,
      chartProperties: storeSettings?.chartProperties,
      preservedTvProperties: storeSettings?.preservedTvProperties,
      version: 1,
    };
  }

  // ============================================================================
  // Additional TradingView-compatible methods
  // ============================================================================

  /**
   * Get current symbol
   */
  symbol(): string {
    return this._symbol;
  }

  /**
   * Set symbol
   */
  setSymbol(symbol: string, interval?: ResolutionInput, callback?: () => void): void {
    this._chartApi.setSymbol(symbol);
    const normalizedInterval = normalizeResolution(interval, '');
    if (normalizedInterval) {
      this._chartApi.setResolution(normalizedInterval);
    }
    // Call callback after symbol change completes
    if (callback) {
      // Use setTimeout to ensure async behavior
      setTimeout(callback, 0);
    }
  }

  /**
   * Get current interval
   */
  resolution(): ResolutionString {
    return this._interval;
  }

  /**
   * Change theme
   */
  changeTheme(theme: ChartThemeInput): void {
    // Persisted chart properties are re-applied on top: a theme change rebuilds
    // from theme + host options, which would otherwise silently drop the user's
    // saved colours while the store kept saving them.
    this._setRenderOptions(
      applyChartOverridesToRenderOptions(
        {
          ...this._renderOptions,
          ...chartThemeToRenderOptions(theme),
          ...this._options.renderOptions,
        },
        this._chartStore?.settings.get().chartProperties ?? {},
      ),
    );

    if (this._ui) {
      this._scheduler.markDirty(DIRTY.OPTIONS | DIRTY.FULL);
    }
  }
}

/**
 * Factory function to create a TealchartWidget
 * Matches TradingView's widget creation pattern
 */
export function createTealchartWidget(options: TealchartWidgetOptions): TealchartWidget {
  return new TealchartWidget(options.container, options);
}
