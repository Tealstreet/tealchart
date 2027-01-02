import type { DrawingOutput, InputDefinition, PlotOutput } from '@tealstreet/tealscript';
import type { AnalysisRequestIntent } from '../analysis/analysisSelection';
import type { HistoryBackfillDirection, HistoryBackfillRequestHint } from '../core/historyBackfill';
import type {
  DrawingCoordinateSpace,
  DrawingScreenPoint,
  UpdateUserDrawingOptions,
  UserDrawing,
  UserDrawingAnchor,
  UserDrawingCommandAvailability,
  UserDrawingFavoriteToolbarPosition,
  UserDrawingHitTestOptions,
  UserDrawingIconName,
  UserDrawingInputPoint,
  UserDrawingMagnetMode,
  UserDrawingSelectionAtPointResult,
  UserDrawingSelectionInputOptions,
  UserDrawingState,
  UserDrawingStyle,
  UserDrawingTextAlign,
  UserDrawingTool,
  UserDrawingTrendLineExtend,
  UserDrawingZOrderAction,
} from '../drawings';
import type { ChartFailureNoticeTranslations, ChartLoadFailureReason } from '../i18n/types';
import type { BuiltinIndicator, IndicatorCategory } from '../indicators/builtinIndicators';
import type { DrawingDragEventOptions } from '../interaction/EventManager';
import type { ChartChromeMetrics } from '../layout/chartGeometry';
import type { IndicatorOutputReadout } from '../rendering/indicatorOutputReadouts';
import type { PeerCursorTrack } from '../rendering/peerCursors';
import type { DirtyFlags } from '../rendering/RenderScheduler';
import type { ChartSettingsControlContext } from '../settings/chartSettingsControls';
import type { ChartStore, PlotStyleOverride } from '../state/chartState';
import type {
  Awaitable,
  Bar,
  ContextMenuItem,
  ContextMenuRenderContext,
  ExecutionLineRenderData,
  OemsActionResult,
  OrderLineRenderData,
  PaneLayout,
  PositionLineRenderData,
  PriceLine,
  RenderOptions,
  ResolutionString,
  Viewport,
} from '../types';
import type { ChartViewInsets } from '../viewport/viewFollower';
import type { PaneCover } from '../viewport/viewScale';
import type { IndicatorPaneInfo } from './ChartCore';
import type { ActiveIndicator } from './ChartLegend';
import type { CustomIndicatorEditorActions } from './IndicatorsModal';
import type { IndicatorTemplateCallbacks } from './IndicatorTemplateSelector';
import type { LayoutSelectorCallbacks } from './LayoutSelector';
import type { WebOverlayHostFactory } from './OverlayHost';
import type { TextInputRequest } from './TextInputDialog';

import {
  LOADING_DOT_COUNT,
  LOADING_DOT_MAX_OPACITY,
  LOADING_DOT_MIN_OPACITY,
  LOADING_DOT_PERIOD_MS,
  LOADING_DOT_STAGGER_MS,
} from '../constants';
import {
  anchorToScreenPoint,
  getUserDrawingTextAnnotationPoint,
  getUserDrawingToolbarStateKey,
  isUserDrawingTextAnnotation,
  panePositionToScreenPoint,
  resolveUserDrawingSelectionActionAnchor,
  resolveUserDrawingTextEditMetrics,
} from '../drawings';
import {
  computeTradingLineLabelMinX,
  LEFT_TOOL_RAIL_ANIMATION_DURATION_MS,
  LEFT_TOOL_RAIL_ANIMATION_EASING,
  resolveLeftToolRailMetrics,
  WEB_CHART_CHROME_METRICS,
} from '../layout/chartGeometry';
import { getIndicatorOutputReadouts, resolveIndicatorReadoutSourceIndex } from '../rendering/indicatorOutputReadouts';
import { getChartStore } from '../state/chartState';
import { DEFAULT_MARGINS, TIME_AXIS_HEIGHT } from '../types';
import { AnalysisSelector } from './AnalysisSelector';
import { ChartCore } from './ChartCore';
import { ChartLegend } from './ChartLegend';
import { ChartSettingsModal } from './ChartSettingsModal';
import { ChoiceDialog, type ChoiceRequest } from './ChoiceDialog';
import { ChartTopBar } from './ChartTopBar';
import { applyChromeThemeVars } from './chromeTheme';
import { div, icons, span } from './dom';
import { IndicatorDataWindow } from './IndicatorOutputReadouts';
import { IndicatorPaneLegend } from './IndicatorPaneLegend';
import { IndicatorSettingsModal } from './IndicatorSettingsModal';
import { IndicatorsModal } from './IndicatorsModal';
import { appendTouchHitArea } from './touchHitArea';

function resolveUserDrawingTextDecorationLine(style: { textUnderline?: boolean; textLineThrough?: boolean }): string {
  if (style.textUnderline && style.textLineThrough) return 'underline line-through';
  if (style.textUnderline) return 'underline';
  if (style.textLineThrough) return 'line-through';
  return 'none';
}

/**
 * TealchartWidgetUI - Vanilla DOM UI layer for TealchartWidget
 *
 * This class handles the UI rendering that was previously done by React's ChartContainer.
 * It orchestrates:
 * - ChartCore (canvas + Konva layer)
 * - ChartTopBar (timeframe selector, indicators button)
 * - ChartLegend (OHLC display, indicator list)
 * - IndicatorsModal (indicator picker)
 * - IndicatorSettingsModal (indicator settings)
 * - Loading overlay
 * - Context menu
 */

// Top bar height - used to offset chart rendering so labels don't appear under the top bar
const TOP_BAR_HEIGHT = WEB_CHART_CHROME_METRICS.topBarHeight;

// ============================================================================
// Types
// ============================================================================

export interface TealchartWidgetUIOptions {
  onAnalysisRequest?: (intent: AnalysisRequestIntent) => void;
  getAnalysisIdentity?: () => string | null;
  /** Container element */
  container: HTMLElement;
  overlayHost?: WebOverlayHostFactory;
  /** Chart key for state persistence */
  chartKey: string;
  /** Initial symbol */
  symbol: string;
  /** Initial interval */
  interval: ResolutionString;
  /** Show top bar */
  showTopBar?: boolean;
  /** Enable the expandable indicator Data Window (default: false). */
  showDataWindow?: boolean;
  /** Render options */
  renderOptions?: Partial<RenderOptions>;
  translations?: ChartFailureNoticeTranslations;
  onRetry?: () => void;
  /** Callback when interval changes */
  onIntervalChange?: (interval: ResolutionString) => void;
  /** Callback when the symbol control is clicked */
  onSymbolClick?: () => void;
  /** Supplies the chart settings modal. Omitted hosts get no gear. */
  chartSettingsContext?: ChartSettingsControlContext;
  /** Callback when indicator is added */
  onAddIndicator?: (indicator: BuiltinIndicator) => void;
  /** Indicators available in this chart runtime */
  availableIndicators?: BuiltinIndicator[];
  /** Host-supplied categories for available custom indicators */
  additionalIndicatorCategories?: IndicatorCategory[];
  customIndicatorEditor?: CustomIndicatorEditorActions;
  keepNewestCandleClearOfPriceAxis?: boolean;
  onPriceAxisWidthChange?: () => void;
  /** Callback when indicator visibility is toggled */
  onToggleIndicator?: (indicatorId: string) => void;
  /** Callback when indicator settings are requested */
  onSettingsIndicator?: (indicatorId: string) => void;
  /** Callback when indicator is removed */
  onRemoveIndicator?: (indicatorId: string) => void;
  /** Whether volume bars are currently shown */
  showVolume?: boolean;
  /** Callback when volume visibility is toggled */
  onToggleVolume?: () => void;
  /** Get study input definitions */
  getStudyInputDefinitions?: (studyId: string) => InputDefinition[];
  getStudySourceOptions?: (studyId: string) => { value: string; label: string }[];
  /** Callback when indicator settings are saved */
  onSaveIndicatorSettings?: (
    indicatorId: string,
    inputs: Record<string, unknown>,
    styleOverrides?: PlotStyleOverride[],
  ) => void;
  /** Callback when viewport changes */
  onViewportChange?: (viewport: Viewport) => void;
  onViewportMove?: (viewport: Viewport) => void;
  onViewInsetsChange?: () => void;
  onOwnCursor?: (place: { time: number; price: number } | null) => void;
  isOwnCursorWanted?: () => boolean;
  /** Callback when more bars are needed */
  onRequestMoreBars?: (direction: HistoryBackfillDirection, hint?: HistoryBackfillRequestHint) => void;
  /** Callback when order is moved */
  onOrderMove?: (orderId: string, newPrice: number) => Awaitable<OemsActionResult>;
  onOrderMoveEnd?: (orderId: string, committed: boolean) => void;
  /** Any trade line drag ended, sent or not */
  onTradeLineDragEnd?: () => void;
  onOrderMoving?: (orderId: string, newPrice: number) => Awaitable<OemsActionResult>;
  /** Callback when order is cancelled */
  onOrderCancel?: (orderId: string) => Awaitable<OemsActionResult>;
  /** Callback when position is closed */
  onPositionClose?: (positionId: string) => Awaitable<OemsActionResult>;
  /** Callback when position is reversed */
  onPositionReverse?: (positionId: string) => Awaitable<OemsActionResult>;
  /** Context menu callback */
  onContextMenu?: (unixTime: number, price: number) => ContextMenuItem[];
  renderContextMenu?: (context: ContextMenuRenderContext) => HTMLElement | null;
  onContextMenuClose?: () => void;
  /** Mouse down callback */
  onMouseDown?: () => void;
  /** Mouse up callback */
  onMouseUp?: (event?: MouseEvent) => void;
  /** Crosshair moved callback */
  onCrossHairMoved?: (price: number, time: number) => void;
  /** Called when a chart-surface click/tap resolves to a user drawing input point */
  onUserDrawingInput?: (point: UserDrawingInputPoint) => boolean;
  onUserDrawingDraftMove?: () => void;
  /** How the host's selection hit-tests drawings; see ChartCore's option of the same name. */
  userDrawingHitTest?: UserDrawingHitTestOptions;
  /** Called when select-mode chart-surface input should select or clear a user drawing */
  onUserDrawingSelection?: (
    point: DrawingScreenPoint,
    spacesByPaneId: ReadonlyMap<string, DrawingCoordinateSpace>,
    options?: Pick<UserDrawingSelectionInputOptions, 'additive'> & { source?: 'mouse' | 'touch' },
  ) => UserDrawingSelectionAtPointResult;
  /** Called when select-mode pointer down may start editing a user drawing */
  onUserDrawingEditStart?: (
    point: DrawingScreenPoint,
    spacesByPaneId: ReadonlyMap<string, DrawingCoordinateSpace>,
    options?: DrawingDragEventOptions,
  ) => boolean;
  /** Called when select-mode context menu input may target a user drawing */
  onUserDrawingContextMenu?: (
    point: DrawingScreenPoint,
    spacesByPaneId: ReadonlyMap<string, DrawingCoordinateSpace>,
  ) => ContextMenuItem[];
  /** Called while an active user drawing edit drag moves */
  onUserDrawingEditMove?: (point: DrawingScreenPoint) => boolean;
  /** Called when an active user drawing edit drag ends */
  onUserDrawingEditEnd?: () => void;
  /** Called when temporary measure drag starts */
  onUserDrawingMeasureStart?: (point: UserDrawingInputPoint) => boolean;
  /** Called while temporary measure drag moves */
  onUserDrawingMeasureMove?: (point: UserDrawingInputPoint) => boolean;
  /** Called when temporary measure drag ends */
  onUserDrawingMeasureEnd?: () => void;
  /** Called for a click or tap on the plot while measuring */
  onUserDrawingMeasureTap?: (point: UserDrawingInputPoint) => boolean;
  /** Called when path-tool pointer down starts collecting freehand samples */
  onUserDrawingPathDragStart?: (point: UserDrawingInputPoint) => boolean;
  /** Called while an active path-tool drag collects freehand samples */
  onUserDrawingPathDragMove?: (point: UserDrawingInputPoint) => boolean;
  /** Called when an active path-tool drag ends */
  onUserDrawingPathDragEnd?: () => void;
  /** Initial/current user drawing state for top-bar controls */
  userDrawingState?: UserDrawingState;
  /** Initial/current drawing command history availability for undo/redo toolbar actions */
  userDrawingCommandAvailability?: UserDrawingCommandAvailability;
  /** Whether selected drawing edit drags should duplicate before moving. */
  userDrawingDuplicateEditDragEnabled?: boolean;
  /** Called when a drawing tool is selected from the top bar */
  onUserDrawingToolSelect?: (tool: UserDrawingTool) => void;
  /** Called when a drawing tool's favorite (starred) status is toggled from the top bar */
  onUserDrawingToggleFavoriteTool?: (tool: UserDrawingTool) => void;
  /** Called when the floating favorites toolbar is dragged to a new position */
  onUserDrawingFavoriteToolbarMove?: (position: UserDrawingFavoriteToolbarPosition) => void;
  /** Called when the top bar should undo the last drawing command */
  onUserDrawingUndo?: () => void;
  /** Called when the top bar should redo the last undone drawing command */
  onUserDrawingRedo?: () => void;
  /** Called when the top bar should duplicate the selected user drawing */
  onUserDrawingDuplicateSelected?: () => void;
  /** Called when selected drawing duplicate-drag mode should change */
  onUserDrawingDuplicateEditDragChange?: (enabled: boolean) => void;
  /** Called to save the selected drawing's style as its kind's default */
  onUserDrawingSaveSelectedStyleAsDefault?: () => void;
  /** Called when the top bar should copy the selected user drawing */
  onUserDrawingCopySelected?: () => void;
  /** Called when the top bar should delete the selected user drawing */
  onUserDrawingDeleteSelected?: () => void;
  /** Called when the top bar should cancel the active user drawing draft */
  onUserDrawingCancelDraft?: () => void;
  /** Called when the top bar should clear all user drawings */
  onUserDrawingClearAll?: () => void;
  /** Called when the top bar should toggle temporary measure mode */
  onUserDrawingMeasureModeChange?: (enabled: boolean) => void;
  /** Called when the rail should change magnet (snap) mode */
  onUserDrawingMagnetModeChange?: (magnetMode: UserDrawingMagnetMode) => void;
  /** Called when the rail should toggle keep-drawing (stay in drawing) mode */
  onUserDrawingStayInDrawingModeChange?: (stayInDrawingMode: boolean) => void;
  /** Called when the top bar should zoom the chart time range in */
  onUserDrawingZoomIn?: () => void;
  /** Called when the top bar should reorder selected user drawings */
  onUserDrawingZOrderChange?: (action: UserDrawingZOrderAction) => void;
  /** Called when the top bar should update selected drawing style */
  onUserDrawingStyleChange?: (style: Partial<UserDrawingStyle>) => void;
  /** Called when the top bar should update selected text-label alignment */
  onUserDrawingTextAlignChange?: (textAlign: UserDrawingTextAlign) => void;
  /** Called when the top bar should update selected trend-line extension */
  onUserDrawingTrendLineExtendChange?: (extend: UserDrawingTrendLineExtend) => void;
  /** Called when the top bar should update selected icon marker shape */
  onUserDrawingIconNameChange?: (iconName: UserDrawingIconName) => void;
  /** Called when the top bar should update selected drawing visibility */
  onUserDrawingVisibilityChange?: (visible: boolean, options?: UpdateUserDrawingOptions) => void;
  /** Called when the top bar should update selected drawing locked state */
  onUserDrawingLockedChange?: (locked: boolean, options?: UpdateUserDrawingOptions) => void;
  /** Called when the selected drawing properties should open */
  onUserDrawingPropertiesOpen?: () => void;
  /** Called when the drawing object tree should open */
  onUserDrawingObjectTreeOpen?: () => void;
  /** Called when the selected drawing text editor should open */
  onUserDrawingTextEditOpen?: (drawingId: string) => void;
  /** Called when the active user drawing text editor changes */
  onUserDrawingTextEditChange?: (value: string) => void;
  /** Called when the active user drawing text editor should commit */
  onUserDrawingTextEditCommit?: () => void;
  /** Called when the active user drawing text editor should cancel */
  onUserDrawingTextEditCancel?: () => void;
  /** Called when auto-scale should be disabled (user starts price axis zoom) */
  onAutoScaleDisabled?: (paneId: string) => void;
  /** Called when the price-scale menu turns auto-scale back on for a pane */
  onAutoScaleEnabled?: (paneId: string) => void;
  /** Called when viewport is reset (re-enables auto-scale) */
  onResetViewport?: () => void;
  /** Returns whether auto-scale is active for a given pane */
  isAutoScale?: (paneId: string) => boolean;
  /** Called on double-click/double-tap on a pane */
  onPaneDoubleClick?: (
    paneId: string,
    point: DrawingScreenPoint,
    spacesByPaneId: ReadonlyMap<string, DrawingCoordinateSpace>,
    source?: 'mouse' | 'touch',
  ) => void;
  /** Called while a pane divider is dragged, with the ratios it produced */
  onPaneHeightsChange?: (heights: { paneId: string; heightRatio: number }[]) => void;
  /** Layout selector callbacks — if provided, layout selector is shown in the top bar */
  layoutCallbacks?: LayoutSelectorCallbacks;
  /** Indicator template callbacks — if provided, the templates menu sits beside Indicators */
  indicatorTemplateCallbacks?: IndicatorTemplateCallbacks;
}

// ============================================================================
// TealchartWidgetUI Class
// ============================================================================

export class TealchartWidgetUI {
  private options: TealchartWidgetUIOptions;
  private container: HTMLElement;

  // DOM elements
  private rootEl: HTMLDivElement;
  private chartArea: HTMLDivElement;
  private overlayRoot: HTMLDivElement;
  private loadingDots: HTMLDivElement | null = null;
  private userDrawingTextEditor: HTMLTextAreaElement | null = null;
  private userDrawingTextEditorDrawingId: string | null = null;

  // Components
  private chartCore: ChartCore | null = null;
  private analysisSelector: AnalysisSelector | null = null;
  private topBar: ChartTopBar | null = null;
  private legend: ChartLegend | null = null;
  private dataWindow: IndicatorDataWindow | null = null;
  private indicatorReadouts: readonly IndicatorOutputReadout[] = [];
  private readoutTime: number | undefined;
  private readoutSourceIndex: number | undefined;
  private indicatorsModal: IndicatorsModal | null = null;
  private settingsModal: IndicatorSettingsModal | null = null;
  private readonly choiceDialog = new ChoiceDialog();
  private chartSettingsModal: ChartSettingsModal | null = null;

  // State (not used for rendering, just for API access)
  private isLoading = false;
  private activeIndicators: ActiveIndicator[] = [];
  private currentPlots: PlotOutput[] = [];
  private currentPaneLayout: PaneLayout | null = null;
  private currentIndicatorPaneInfo: Record<string, IndicatorPaneInfo> = {};
  private currentUserDrawingToolbarStateKey: string | null = null;
  private userDrawingsViewOnly = false;
  private chartStore: ChartStore;
  private uiPreferencesUnsubscribe: (() => void) | null = null;

  // Indicator pane legends (one per non-overlay indicator pane)
  private indicatorPaneLegends: Map<string, IndicatorPaneLegend> = new Map();

  constructor(options: TealchartWidgetUIOptions) {
    this.options = options;
    this.container = options.container;
    this.chartStore = getChartStore(options.chartKey);

    // Create root element - chart renders at full size, top bar overlays
    this.rootEl = div({
      style: {
        position: 'relative',
        width: '100%',
        height: '100%',
        fontFamily: 'var(--tc-font-family, inherit)',
        overflow: 'hidden',
      },
    });
    this.rootEl.setAttribute('data-tealchart-root', 'true');
    // Theme the DOM chrome (rail, flyout, tooltip, modals) to match the chart.
    applyChromeThemeVars(this.rootEl, this.options.renderOptions);

    // Create chart area - takes full size of container (behind top bar)
    this.chartArea = div({
      style: {
        position: 'absolute',
        top: '0',
        left: '0',
        right: '0',
        bottom: '0',
      },
    });
    this.rootEl.appendChild(this.chartArea);

    this.overlayRoot = div({
      style: {
        position: 'absolute',
        top: '0',
        left: '0',
        right: '0',
        bottom: '0',
        zIndex: '6',
        pointerEvents: 'none',
      },
    });
    this.overlayRoot.setAttribute('data-tealchart-overlay-root', 'true');
    this.rootEl.appendChild(this.overlayRoot);

    // Create top bar - positioned absolutely over the chart
    if (options.showTopBar !== false) {
      this.currentUserDrawingToolbarStateKey = options.userDrawingState
        ? this.getUserDrawingToolbarStateKey(options.userDrawingState)
        : null;
      const topBarWrapper = div({
        style: {
          position: 'absolute',
          top: '0',
          left: '0',
          right: '0',
          zIndex: '5',
        },
      });

      this.topBar = new ChartTopBar({
        overlayHost: options.overlayHost,
        chartKey: options.chartKey,
        symbol: options.symbol,
        onSymbolClick: options.onSymbolClick,
        onIntervalChange: (interval) => {
          options.onIntervalChange?.(interval);
        },
        onIndicatorsClick: () => {
          this.indicatorsModal?.toggle();
        },
        userDrawingState: options.userDrawingState,
        userDrawingCommandAvailability: options.userDrawingCommandAvailability,
        userDrawingDuplicateEditDragEnabled: options.userDrawingDuplicateEditDragEnabled,
        onUserDrawingToolSelect: options.onUserDrawingToolSelect,
        onUserDrawingToggleFavoriteTool: options.onUserDrawingToggleFavoriteTool,
        onUserDrawingFavoriteToolbarMove: options.onUserDrawingFavoriteToolbarMove,
        onUserDrawingUndo: options.onUserDrawingUndo,
        onUserDrawingRedo: options.onUserDrawingRedo,
        onUserDrawingDuplicateSelected: options.onUserDrawingDuplicateSelected,
        onUserDrawingDuplicateEditDragChange: options.onUserDrawingDuplicateEditDragChange,
        onUserDrawingSaveSelectedStyleAsDefault: options.onUserDrawingSaveSelectedStyleAsDefault,
        onUserDrawingCopySelected: options.onUserDrawingCopySelected,
        onUserDrawingDeleteSelected: options.onUserDrawingDeleteSelected,
        onUserDrawingCancelDraft: options.onUserDrawingCancelDraft,
        onUserDrawingClearAll: options.onUserDrawingClearAll,
        onUserDrawingMeasureModeChange: options.onUserDrawingMeasureModeChange,
        onUserDrawingMagnetModeChange: options.onUserDrawingMagnetModeChange,
        onUserDrawingStayInDrawingModeChange: options.onUserDrawingStayInDrawingModeChange,
        onUserDrawingZoomIn: options.onUserDrawingZoomIn,
        onUserDrawingZOrderChange: options.onUserDrawingZOrderChange,
        onUserDrawingStyleChange: options.onUserDrawingStyleChange,
        onUserDrawingTextAlignChange: options.onUserDrawingTextAlignChange,
        onUserDrawingTrendLineExtendChange: options.onUserDrawingTrendLineExtendChange,
        onUserDrawingIconNameChange: options.onUserDrawingIconNameChange,
        onUserDrawingVisibilityChange: options.onUserDrawingVisibilityChange,
        onUserDrawingLockedChange: options.onUserDrawingLockedChange,
        onUserDrawingPropertiesOpen: options.onUserDrawingPropertiesOpen,
        onUserDrawingObjectTreeOpen: options.onUserDrawingObjectTreeOpen,
        onUserDrawingTextEditOpen: options.onUserDrawingTextEditOpen,
        renderOptions: options.renderOptions,
        drawingOverlayParent: this.overlayRoot,
        layoutCallbacks: options.layoutCallbacks,
        indicatorTemplateCallbacks: options.indicatorTemplateCallbacks,
      });
      this.topBar.mount(topBarWrapper);
      this.rootEl.appendChild(topBarWrapper);
    }

    // Mount to container — don't clear old children yet.
    // The old widget's DOM stays visible until we paint the first frame with bars,
    // preventing a blank flash during HMR / theme switch / widget recreation.
    this.container.appendChild(this.rootEl);

    // Initialize chart core after getting dimensions
    this.initChartCore();
    if (options.onAnalysisRequest) this.ensureAnalysisSelector();
    this.uiPreferencesUnsubscribe = this.chartStore.uiPreferences.listen(() => {
      this.updateUiPreferenceGeometry();
    });

    // Create legend
    this.legend = new ChartLegend({
      symbol: options.symbol,
      interval: options.interval,
      pricePrecision: options.renderOptions?.pricePrecision,
      avoidLeftTools: this.shouldAvoidLegendLeftTools(),
      chromeMetrics: this.getLeftToolRailMetrics(),
      translations: options.translations,
      onRetry: options.onRetry,
      onToggleIndicator: options.onToggleIndicator,
      onSettingsIndicator: (indicatorId) => this.openIndicatorSettings(indicatorId),
      onRemoveIndicator: options.onRemoveIndicator,
      showVolume: options.showVolume,
      onToggleVolume: options.onToggleVolume,
    });
    // Use mount() instead of getElement() to trigger onMount/render
    this.legend.mount(this.chartArea);
    this.legend.setPriceAxisWidth(this.chartCore?.getPriceAxisWidth() ?? DEFAULT_MARGINS.right);
    if (options.showDataWindow === true) {
      this.dataWindow = new IndicatorDataWindow();
      this.chartArea.appendChild(this.dataWindow.getElement());
    }

    // Create loading dots indicator (shown when loading with no candles)
    // Appended to the legend so it appears below the OHLC/indicator info
    this.loadingDots = div({
      style: {
        display: 'none',
        fontSize: '20px',
        color: 'rgba(255, 255, 255, 0.5)',
        letterSpacing: '1px',
        padding: '2px 0 0 4px',
      },
    });
    for (let i = 0; i < LOADING_DOT_COUNT; i++) {
      const dot = span({ text: '•' });
      dot.animate?.(
        { opacity: [LOADING_DOT_MIN_OPACITY, LOADING_DOT_MAX_OPACITY, LOADING_DOT_MIN_OPACITY], easing: 'ease-in-out' },
        { duration: LOADING_DOT_PERIOD_MS, delay: i * LOADING_DOT_STAGGER_MS, iterations: Infinity },
      );
      this.loadingDots.appendChild(dot);
    }
    this.legend?.getElement()?.appendChild(this.loadingDots);

    // Create modals (mounted to rootEl so they're positioned within the chart)
    this.indicatorsModal = new IndicatorsModal({
      indicators: options.availableIndicators,
      additionalCategories: options.additionalIndicatorCategories,
      customIndicatorEditor: options.customIndicatorEditor,
      onSelectIndicator: (indicator) => {
        options.onAddIndicator?.(indicator);
      },
    });
    this.indicatorsModal.setOverlayHost(options.overlayHost);
    this.indicatorsModal.mount(this.rootEl);

    this.settingsModal = new IndicatorSettingsModal();
    this.settingsModal.setOverlayHost(options.overlayHost);
    this.settingsModal.mount(this.rootEl);

    if (this.options.chartSettingsContext) {
      this.chartSettingsModal = new ChartSettingsModal(this.options.chartSettingsContext);
      this.chartSettingsModal.setOverlayHost(options.overlayHost);
      this.chartSettingsModal.mount(this.rootEl);
      this.chartArea.appendChild(this.createChartSettingsButton());
    }

    // Mount layout selector modal to rootEl (if layout callbacks are provided)
    this.topBar?.getLayoutSelector()?.setOverlayHost(options.overlayHost);
    this.topBar?.getLayoutSelector()?.mount(this.rootEl);
    this.topBar?.getIndicatorTemplateSelector()?.setOverlayHost(options.overlayHost);
    this.topBar?.getIndicatorTemplateSelector()?.mount(this.rootEl);
    this.topBar?.getTextInputDialog().setOverlayHost(options.overlayHost);
    this.topBar?.getTextInputDialog().mount(this.rootEl);
    this.choiceDialog.setOverlayHost(options.overlayHost);
    this.choiceDialog.mount(this.rootEl);

    // No loading overlay — empty canvas grid renders while bars load
  }

  /** Asks for text in the chart-contained dialog; null when cancelled or there is no top bar. */
  requestText(request: TextInputRequest): Promise<string | null> {
    return this.topBar?.getTextInputDialog().request(request) ?? Promise.resolve(null);
  }

  /** Asks which of a few things to do; null when the dialog is closed. */
  requestChoice<T extends string>(request: ChoiceRequest<T>): Promise<T | null> {
    return this.choiceDialog.request(request);
  }

  private openChartSettings(tabId?: string): void {
    if (tabId) this.chartSettingsModal?.setActiveTab(tabId);
    this.chartSettingsModal?.open();
  }

  /**
   * The settings gear. Bottom-right, matching where TradingView puts it.
   * Native keeps its reset-view affordance bottom-centre, so this corner is free
   * on both platforms.
   */
  private createChartSettingsButton(): HTMLElement {
    // Sits on the intersection of the time and price axis rails rather than
    // floating over the candles. Square on the time-axis height so the glyph
    // lands on the corner itself: sizing it to the full price-axis width would
    // centre the glyph half an axis in from the edge.
    const margins = { ...DEFAULT_MARGINS, ...this.options.renderOptions?.margins };
    const cell = margins.bottom;
    const button = div({
      style: {
        position: 'absolute',
        right: '0',
        bottom: '0',
        width: `${cell}px`,
        height: `${cell}px`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'pointer',
        zIndex: '4',
        color: 'var(--tc-text2, var(--tealchart-chrome-text, #b2b5be))',
        background: 'var(--tc-canvas-bg, var(--tealchart-chrome-bg, #131722))',
        borderTop: '1px solid var(--tc-border, rgba(255, 255, 255, 0.08))',
        borderLeft: '1px solid var(--tc-border, rgba(255, 255, 255, 0.08))',
      },
    });
    button.setAttribute('data-tealchart-chart-settings-button', 'true');
    button.setAttribute('role', 'button');
    button.setAttribute('tabindex', '0');
    button.setAttribute('aria-label', 'Chart settings');
    button.title = 'Chart settings';
    // Shared icon set rather than a bespoke inline SVG, so the gear matches the
    // rest of the chrome.
    button.appendChild(icons.gear(14, 'currentColor'));
    // On touch the corner cell grows inward over the axes to a 44 px target (GLYDE-484).
    appendTouchHitArea(button, { right: '0', bottom: '0' });

    const open = () => this.openChartSettings();
    button.addEventListener('click', open);
    button.addEventListener('keydown', (event) => {
      const key = (event as KeyboardEvent).key;
      if (key === 'Enter' || key === ' ') {
        event.preventDefault();
        open();
      }
    });
    return button;
  }

  // ============================================================================
  // Initialization
  // ============================================================================

  private initChartCore(): void {
    const rect = this.chartArea.getBoundingClientRect();
    const width = rect.width || 800;
    const height = rect.height || 600;

    // When top bar is shown, add top margin so price labels don't render under it
    const margins = this.options.showTopBar !== false ? { top: TOP_BAR_HEIGHT } : undefined;

    this.chartCore = new ChartCore({
      container: this.chartArea,
      overlayHost: this.options.overlayHost,
      width,
      height,
      interval: this.options.interval,
      margins,
      chartLabelMinX: this.getChartLabelMinX(),
      renderOptions: this.options.renderOptions,
      onViewportChange: this.options.onViewportChange,
      onViewportMove: this.options.onViewportMove,
      onViewInsetsChange: this.options.onViewInsetsChange,
      onOwnCursor: this.options.onOwnCursor,
      isOwnCursorWanted: this.options.isOwnCursorWanted,
      onRequestMoreBars: this.options.onRequestMoreBars,
      onOrderMove: this.options.onOrderMove,
      onOrderMoving: this.options.onOrderMoving,
      onOrderMoveEnd: this.options.onOrderMoveEnd,
      onTradeLineDragEnd: this.options.onTradeLineDragEnd,
      onOrderCancel: this.options.onOrderCancel,
      onPositionClose: this.options.onPositionClose,
      onPositionReverse: this.options.onPositionReverse,
      onContextMenu: this.options.onContextMenu,
      renderContextMenu: this.options.renderContextMenu,
      onContextMenuClose: this.options.onContextMenuClose,
      onMouseDown: this.options.onMouseDown,
      onMouseUp: this.options.onMouseUp,
      onCrossHairMoved: this.options.onCrossHairMoved,
      keepNewestCandleClearOfPriceAxis: this.options.keepNewestCandleClearOfPriceAxis,
      onPriceAxisWidthChange: (priceAxisWidth) => {
        this.legend?.setPriceAxisWidth(priceAxisWidth);
        this.options.onPriceAxisWidthChange?.();
      },
      onTradeLabelsPainted: (pieces) => this.legend?.setTradeLabels(pieces),
      onIndicatorReadoutTimeChange: (time) => {
        this.readoutTime = time;
        const index = resolveIndicatorReadoutSourceIndex(this.chartCore?.getBars() ?? [], time);
        if (index !== this.readoutSourceIndex) this.refreshIndicatorReadouts();
      },
      onUserDrawingInput: this.options.onUserDrawingInput,
      onUserDrawingDraftMove: this.options.onUserDrawingDraftMove,
      onUserDrawingSelection: this.options.onUserDrawingSelection,
      userDrawingHitTest: this.options.userDrawingHitTest,
      onUserDrawingEditStart: (point, spacesByPaneId, options) => {
        const started = this.options.onUserDrawingEditStart?.(point, spacesByPaneId, options) === true;
        this.setUserDrawingEditDragActive(started);
        return started;
      },
      onUserDrawingContextMenu: this.options.onUserDrawingContextMenu,
      onUserDrawingEditMove: this.options.onUserDrawingEditMove,
      onUserDrawingEditEnd: () => {
        this.options.onUserDrawingEditEnd?.();
        this.setUserDrawingEditDragActive(false);
      },
      onUserDrawingMeasureStart: this.options.onUserDrawingMeasureStart,
      onUserDrawingMeasureMove: this.options.onUserDrawingMeasureMove,
      onUserDrawingMeasureEnd: this.options.onUserDrawingMeasureEnd,
      onUserDrawingMeasureTap: this.options.onUserDrawingMeasureTap,
      onUserDrawingPathDragStart: this.options.onUserDrawingPathDragStart,
      onUserDrawingPathDragMove: this.options.onUserDrawingPathDragMove,
      onUserDrawingPathDragEnd: this.options.onUserDrawingPathDragEnd,
      onAutoScaleDisabled: this.options.onAutoScaleDisabled,
      onAutoScaleEnabled: this.options.onAutoScaleEnabled,
      onResetViewport: this.options.onResetViewport,
      isAutoScale: this.options.isAutoScale,
      onOpenScaleSettings: this.options.chartSettingsContext ? () => this.openChartSettings('scales') : undefined,
      onPaneDoubleClick: this.options.onPaneDoubleClick,
      onPaneHeightsChange: (heights) => {
        this.options.onPaneHeightsChange?.(heights);
        this.updateIndicatorPaneLegends();
      },
    });
  }

  private getLeftToolRailMetrics(): ChartChromeMetrics {
    return resolveLeftToolRailMetrics(
      WEB_CHART_CHROME_METRICS,
      this.userDrawingsViewOnly || this.chartStore.uiPreferences.get().leftToolRailCollapsed,
    );
  }

  /** Hides the drawing tools and lets presses go through the drawings to the chart. */
  setUserDrawingsViewOnly(viewOnly: boolean): void {
    if (viewOnly === this.userDrawingsViewOnly) return;
    this.userDrawingsViewOnly = viewOnly;
    this.topBar?.setUserDrawingsViewOnly(viewOnly);
    this.chartCore?.setUserDrawingsViewOnly(viewOnly);
    this.updateUiPreferenceGeometry();
  }

  private getChartLabelMinX(): number {
    return computeTradingLineLabelMinX(this.getLeftToolRailMetrics(), { left: 0 });
  }

  private updateUiPreferenceGeometry(): void {
    const railMetrics = this.getLeftToolRailMetrics();
    this.analysisSelector?.update();
    this.chartCore?.setChartLabelMinX(this.getChartLabelMinX());
    this.legend?.setChromeMetrics(railMetrics);
    for (const legend of this.indicatorPaneLegends.values()) {
      legend.setChromeMetrics(railMetrics);
    }
  }

  // ============================================================================
  // Public API
  // ============================================================================

  /**
   * Update bars (full replacement) - calls ChartCore directly
   */
  setBars(bars: Bar[]): void {
    this.chartCore?.setBars(bars);

    // Update legend with latest bar; no bars leaves no OHLC of another market behind.
    const latestBar = bars.at(-1) ?? null;
    this.legend?.setBars(latestBar, bars.length > 1 ? bars[bars.length - 2] : null);
    this.refreshIndicatorReadouts();
  }

  /**
   * Set viewport directly - used by TealchartWidget to restore viewport
   * from ViewScaleState after symbol/interval/account changes.
   */
  setViewport(viewport: Viewport): void {
    this.chartCore?.setViewport(viewport);
    this.updateUserDrawingSelectionActionAnchor();
    this.renderUserDrawingTextEditor(this.options.userDrawingState);
  }

  isViewportGestureActive(): boolean {
    return this.chartCore?.isViewportGestureActive() ?? false;
  }

  setPeerCursors(tracks: readonly PeerCursorTrack[]): void {
    this.chartCore?.setPeerCursors(tracks);
  }

  getViewInsets(): ChartViewInsets | null {
    return this.chartCore?.getViewInsets() ?? null;
  }

  getViewport(): Viewport | null {
    return this.chartCore?.getViewport() ?? null;
  }

  isUserMovingViewport(): boolean {
    return this.chartCore?.isUserMovingViewport() ?? false;
  }

  isTradeLineDragging(): boolean {
    return this.chartCore?.isTradeLineDragging() ?? false;
  }

  getPriceAxisClearShare(): number | undefined {
    return this.chartCore?.getPriceAxisClearShare();
  }

  getMainPaneCover(): PaneCover | null {
    return this.chartCore?.getMainPaneCover() ?? null;
  }

  /**
   * Update the legend for a real-time tick. The candle itself repaints via the
   * widget's DIRTY.BARS render (ChartCore reads the shared bar array), so this
   * only refreshes the legend's latest-bar readout.
   */
  updateBar(bar: Bar, bars: Bar[]): void {
    const previousBar = bars.length > 1 ? bars[bars.length - 2] : null;
    this.legend?.setBars(bar, previousBar);
    this.refreshIndicatorReadouts();
  }

  /**
   * Update order lines - calls ChartCore directly
   */
  setOrderLines(lines: OrderLineRenderData[]): void {
    this.chartCore?.setOrderLines(lines);
  }

  /**
   * Update position lines - calls ChartCore directly
   */
  setPositionLines(lines: PositionLineRenderData[]): void {
    this.chartCore?.setPositionLines(lines);
  }

  /**
   * Update execution markers - calls ChartCore directly
   */
  setExecutionLines(lines: ExecutionLineRenderData[]): void {
    this.chartCore?.setExecutionLines(lines);
  }

  /**
   * Update price lines (including last trade line) - calls ChartCore directly
   */
  setPriceLines(lines: PriceLine[]): void {
    this.chartCore?.setPriceLines(lines);
  }

  /**
   * Update indicator plots - calls ChartCore directly
   */
  setPlots(plots: PlotOutput[]): void {
    this.currentPlots = plots; // Store for openIndicatorSettings
    this.chartCore?.setPlots(plots);
    this.refreshIndicatorReadouts();
  }

  private refreshIndicatorReadouts(): void {
    const bars = this.chartCore?.getBars() ?? [];
    this.readoutSourceIndex = resolveIndicatorReadoutSourceIndex(bars, this.readoutTime);
    const readouts = getIndicatorOutputReadouts({
      plots: this.chartCore?.getPlots() ?? [],
      totalBarCount: bars.length,
      sourceIndex: this.readoutSourceIndex,
      indicatorPaneInfo: this.currentIndicatorPaneInfo,
      pricePrecision: this.options.renderOptions?.pricePrecision,
    });
    if (
      readouts.length === this.indicatorReadouts.length &&
      readouts.every((entry, index) => {
        const previous = this.indicatorReadouts[index];
        return (
          entry.plotId === previous.plotId &&
          entry.scriptId === previous.scriptId &&
          entry.title === previous.title &&
          entry.color === previous.color &&
          entry.statusLine === previous.statusLine &&
          entry.dataWindow === previous.dataWindow &&
          entry.values.length === previous.values.length &&
          entry.values.every((value, valueIndex) => value === previous.values[valueIndex])
        );
      })
    )
      return;
    this.indicatorReadouts = readouts;
    this.legend?.setPlotReadouts(this.indicatorReadouts);
    for (const legend of this.indicatorPaneLegends.values()) legend.setPlotReadouts(this.indicatorReadouts);
    this.dataWindow?.setReadouts(this.indicatorReadouts);
  }

  /**
   * Update indicator drawings - calls ChartCore directly
   */
  setDrawings(drawings: DrawingOutput[]): void {
    this.chartCore?.setDrawings(drawings);
  }

  /**
   * Update user drawing state - calls ChartCore directly
   */
  setUserDrawingState(state: UserDrawingState): void {
    this.options.userDrawingState = state;
    this.updateLegendLeftToolAvoidance();
    const toolbarStateKey = this.getUserDrawingToolbarStateKey(state);
    if (toolbarStateKey !== this.currentUserDrawingToolbarStateKey) {
      this.currentUserDrawingToolbarStateKey = toolbarStateKey;
      this.topBar?.setUserDrawingState(state);
    } else {
      this.topBar?.setUserDrawingState(state, { render: false });
    }
    this.chartCore?.setUserDrawingState(state);
    this.updateUserDrawingSelectionActionAnchor();
    this.renderUserDrawingTextEditor(state);
  }

  getUserDrawingDraftPreviewAnchor(): UserDrawingAnchor | null {
    return this.chartCore?.getUserDrawingDraftPreviewAnchor() ?? null;
  }

  setOthersUserDrawingDrafts(drawings: readonly UserDrawing[]): void {
    this.chartCore?.setOthersUserDrawingDrafts(drawings);
  }

  setUserDrawingCommandAvailability(availability: UserDrawingCommandAvailability): void {
    this.options.userDrawingCommandAvailability = availability;
    const state = this.options.userDrawingState;
    if (!state) {
      this.topBar?.setUserDrawingCommandAvailability(availability);
      return;
    }
    const toolbarStateKey = this.getUserDrawingToolbarStateKey(state);
    if (toolbarStateKey !== this.currentUserDrawingToolbarStateKey) {
      this.currentUserDrawingToolbarStateKey = toolbarStateKey;
      this.topBar?.setUserDrawingCommandAvailability(availability);
    } else {
      this.topBar?.setUserDrawingCommandAvailability(availability, { render: false });
    }
  }

  setUserDrawingDuplicateEditDragEnabled(enabled: boolean): void {
    this.options.userDrawingDuplicateEditDragEnabled = enabled;
    this.topBar?.setUserDrawingDuplicateEditDragEnabled(enabled);
  }

  private getUserDrawingToolbarStateKey(state: UserDrawingState): string {
    const availability = this.options.userDrawingCommandAvailability;
    return [
      getUserDrawingToolbarStateKey(state),
      availability?.canUndo === true ? 'undo' : 'no-undo',
      availability?.canRedo === true ? 'redo' : 'no-redo',
    ].join('|');
  }

  private setUserDrawingEditDragActive(active: boolean): void {
    this.topBar?.setUserDrawingEditDragActive(active);
  }

  private updateUserDrawingSelectionActionAnchor(): void {
    const state = this.options.userDrawingState;
    const spacesByPaneId = this.chartCore?.getUserDrawingSpacesForCurrentViewport();
    const anchor = state && spacesByPaneId ? resolveUserDrawingSelectionActionAnchor(state, spacesByPaneId) : null;
    this.topBar?.setUserDrawingSelectionActionAnchor(anchor);
  }

  private shouldAvoidLegendLeftTools(): boolean {
    return this.options.showTopBar !== false && Boolean(this.options.userDrawingState);
  }

  private updateLegendLeftToolAvoidance(): void {
    const avoidLeftTools = this.shouldAvoidLegendLeftTools();
    const railMetrics = this.getLeftToolRailMetrics();
    this.legend?.setAvoidLeftTools(avoidLeftTools);
    this.legend?.setChromeMetrics(railMetrics);
    for (const legend of this.indicatorPaneLegends.values()) {
      legend.setAvoidLeftTools(avoidLeftTools);
      legend.setChromeMetrics(railMetrics);
    }
  }

  private removeUserDrawingTextEditor(): void {
    this.userDrawingTextEditor?.remove();
    this.userDrawingTextEditor = null;
  }

  private renderUserDrawingTextEditor(state: UserDrawingState | undefined): void {
    const textEdit = state?.textEdit;
    if (!state || !textEdit) {
      this.removeUserDrawingTextEditor();
      return;
    }

    const drawing = state.drawings.find((candidate) => candidate.id === textEdit.drawingId);
    if (!drawing || !isUserDrawingTextAnnotation(drawing)) {
      this.removeUserDrawingTextEditor();
      return;
    }

    const spacesByPaneId = this.chartCore?.getUserDrawingSpacesForCurrentViewport();
    const space = spacesByPaneId?.get(drawing.paneId);
    if (!space) {
      this.removeUserDrawingTextEditor();
      return;
    }

    const textAnchor = getUserDrawingTextAnnotationPoint(drawing);
    const point =
      drawing.kind === 'anchoredText' || drawing.kind === 'anchoredNote'
        ? panePositionToScreenPoint(drawing.position, space)
        : textAnchor
          ? anchorToScreenPoint(textAnchor, space)
          : null;
    if (!point) {
      this.removeUserDrawingTextEditor();
      return;
    }
    const editMetrics = resolveUserDrawingTextEditMetrics(textEdit.value);
    const configuredWidth =
      drawing.style.textWrap && drawing.style.textMaxWidth ? drawing.style.textMaxWidth : undefined;
    const width = configuredWidth ?? Math.max(120, Math.min(260, editMetrics.longestLineLength * 7 + 32));
    const height = Math.max(28, Math.min(160, editMetrics.lines.length * 18 + 10));
    const chartWidth = this.chartArea.clientWidth || this.rootEl.clientWidth || 0;
    const left = Math.max(
      space.chartLeft,
      Math.min(point.x - width / 2, Math.max(space.chartLeft, chartWidth - width - 8)),
    );
    const top = Math.max(space.pane.top, point.y - height / 2);

    if (!this.userDrawingTextEditor) {
      const editor = document.createElement('textarea');
      editor.setAttribute('aria-label', 'Edit drawing text');
      editor.dataset.tealchartUserDrawingTextEditor = 'true';
      editor.rows = 1;
      Object.assign(editor.style, {
        position: 'absolute',
        zIndex: '6',
        minHeight: '28px',
        maxHeight: '160px',
        resize: 'none',
        overflowY: 'auto',
        padding: '4px 6px',
        border: '1px solid rgba(245, 197, 66, 0.9)',
        borderRadius: '4px',
        outline: 'none',
        background: 'rgba(9, 12, 18, 0.92)',
        color: drawing.style.textColor ?? drawing.style.lineColor,
        fontSize: `${drawing.style.fontSize ?? 12}px`,
        fontFamily: drawing.style.fontFamily ?? 'var(--tc-font-family, inherit)',
        fontWeight: drawing.style.fontWeight === 'bold' ? '700' : '400',
        fontStyle: drawing.style.fontStyle === 'italic' ? 'italic' : 'normal',
        textDecorationLine: resolveUserDrawingTextDecorationLine(drawing.style),
        lineHeight: '18px',
        boxShadow: '0 2px 8px rgba(0, 0, 0, 0.28)',
        pointerEvents: 'auto',
      });
      editor.addEventListener('mousedown', (event) => event.stopPropagation());
      editor.addEventListener('mouseup', (event) => event.stopPropagation());
      editor.addEventListener('click', (event) => event.stopPropagation());
      editor.addEventListener('input', () => this.options.onUserDrawingTextEditChange?.(editor.value));
      editor.addEventListener('keydown', (event) => {
        event.stopPropagation();
        if (event.key === 'Escape') {
          event.preventDefault();
          this.options.onUserDrawingTextEditCancel?.();
        } else if (event.key === 'Enter' && !event.shiftKey) {
          event.preventDefault();
          this.options.onUserDrawingTextEditCommit?.();
        }
      });
      editor.addEventListener('blur', () => this.options.onUserDrawingTextEditCommit?.());
      this.rootEl.appendChild(editor);
      this.userDrawingTextEditor = editor;
      this.userDrawingTextEditorDrawingId = null;
    }

    const editor = this.userDrawingTextEditor;
    if (editor.value !== textEdit.value) editor.value = textEdit.value;
    editor.rows = Math.max(1, Math.min(8, editMetrics.lines.length));
    Object.assign(editor.style, {
      left: `${left}px`,
      top: `${top}px`,
      width: `${width}px`,
      height: `${height}px`,
      color: drawing.style.textColor ?? drawing.style.lineColor,
      fontSize: `${drawing.style.fontSize ?? 12}px`,
      fontFamily: drawing.style.fontFamily ?? 'var(--tc-font-family, inherit)',
      fontWeight: drawing.style.fontWeight === 'bold' ? '700' : '400',
      fontStyle: drawing.style.fontStyle === 'italic' ? 'italic' : 'normal',
      textDecorationLine: resolveUserDrawingTextDecorationLine(drawing.style),
    });
    // The next label can be placed before a frame closes the last one's editor, which has lost focus by then.
    if (this.userDrawingTextEditorDrawingId !== drawing.id) {
      this.userDrawingTextEditorDrawingId = drawing.id;
      editor.focus();
      editor.select();
    }
  }

  /**
   * Set auto-scale computed Y ranges for indicator panes
   */
  setPaneYRanges(ranges: Map<string, { yMin: number; yMax: number }>): void {
    this.chartCore?.setPaneYRanges(ranges);
  }

  clearPaneYOverrides(): void {
    this.chartCore?.clearPaneYOverrides();
  }

  renamePane(paneId: string, newId: string): void {
    this.chartCore?.renamePane(paneId, newId);
  }

  /**
   * Update pane layout - calls ChartCore directly
   */
  setPaneLayout(layout: PaneLayout): void {
    this.currentPaneLayout = layout;
    this.chartCore?.setPaneLayout(layout);
    // Update indicator pane legend positions
    this.updateIndicatorPaneLegends();
    this.updateUserDrawingSelectionActionAnchor();
    this.renderUserDrawingTextEditor(this.options.userDrawingState);
  }

  /**
   * Update active indicators for legend - calls ChartCore directly
   */
  setActiveIndicators(indicators: ActiveIndicator[], paneInfo: Record<string, IndicatorPaneInfo>): void {
    this.activeIndicators = indicators;
    this.currentIndicatorPaneInfo = paneInfo;

    // Update ChartCore with indicator pane info
    this.chartCore?.setIndicatorPaneInfo(paneInfo);

    // Build plotStyleOverrides map from activeIndicators
    // (React equivalent: ChartContainer.tsx:550-560)
    const map = new Map<string, PlotStyleOverride>();
    for (const indicator of indicators) {
      if (indicator.styleOverrides) {
        for (const override of indicator.styleOverrides) {
          map.set(override.plotId, override);
        }
      }
    }
    this.chartCore?.setPlotStyleOverrides(map);

    // Update main legend (overlay indicators)
    this.legend?.setIndicators(indicators, paneInfo);

    // Update indicator pane legends (non-overlay indicators)
    this.updateIndicatorPaneLegends();
    this.refreshIndicatorReadouts();
  }

  setAvailableIndicators(indicators: BuiltinIndicator[]): void {
    this.options.availableIndicators = indicators;
    this.indicatorsModal?.setIndicators(indicators);
  }

  setCustomIndicatorEditor(actions: CustomIndicatorEditorActions | undefined): void {
    this.options.customIndicatorEditor = actions;
    this.indicatorsModal?.setCustomIndicatorEditor(actions);
  }

  setAdditionalIndicatorCategories(categories: IndicatorCategory[]): void {
    this.options.additionalIndicatorCategories = categories;
    this.indicatorsModal?.setAdditionalCategories(categories);
  }

  /**
   * Set the jailbreak indicator manager for custom indicator rendering on the canvas.
   */
  setJailbreakManager(
    manager: import('../jailbreak/JailbreakIndicatorManager').JailbreakIndicatorManager | null,
  ): void {
    this.chartCore?.setJailbreakManager(manager);
  }

  /**
   * Update symbol display
   */
  setSymbol(symbol: string, exchangeName?: string): void {
    this.topBar?.setSymbol(symbol, exchangeName);
    this.legend?.setSymbol(symbol, exchangeName);
    this.analysisSelector?.update();
  }

  /**
   * The toolbar shows the selection while the chart labels the bars in view.
   */
  setInterval(interval: ResolutionString, displayedInterval = interval): void {
    this.topBar?.setInterval(interval);
    this.legend?.setInterval(displayedInterval);
    this.chartCore?.setInterval(displayedInterval);
    this.analysisSelector?.update();
  }

  /**
   * Update supported resolutions (filters timeframe buttons in top bar)
   */
  setSupportedResolutions(resolutions: string[] | null): void {
    this.topBar?.setSupportedResolutions(resolutions);
  }

  /**
   * Update the current layout shown in the layout selector
   */
  setCurrentLayout(layoutId: string | number | null, layoutName: string | null): void {
    this.topBar?.setCurrentLayout(layoutId, layoutName);
  }

  /**
   * Update the context menu callback (called when onContextMenu is registered after init)
   */
  setContextMenuCallback(callback: (unixTime: number, price: number) => ContextMenuItem[]): void {
    this.chartCore?.setContextMenuCallback(callback);
  }

  setContextMenuRenderer(renderer: (context: ContextMenuRenderContext) => HTMLElement | null): void {
    this.chartCore?.setContextMenuRenderer(renderer);
  }

  setContextMenuCloseHandler(handler: () => void): void {
    this.chartCore?.setContextMenuCloseHandler(handler);
  }

  /**
   * Set loading state
   */
  setLoading(_loading: boolean): void {
    // No-op — empty canvas grid renders while bars load (no overlay needed)
  }

  /**
   * Set canvas opacity while loading + show loading dots if no candles
   */
  setCanvasOpacity(opacity: number, hasBars: boolean = true): void {
    this.chartCore?.setCanvasOpacity(opacity);
    // Show loading dots only when loading AND no candles visible
    if (this.loadingDots) {
      this.loadingDots.style.display = opacity < 1 && !hasBars ? 'block' : 'none';
    }
  }

  setDataLive(live: boolean): void {
    this.legend?.setDataLive(live);
  }

  /** A failed history load left nothing to draw (TEAL-848). */
  setDataUnavailable(reason: ChartLoadFailureReason | null, loading = false): void {
    this.legend?.setDataUnavailable(reason, loading);
  }

  /**
   * Update render options (colors, styles) - calls ChartCore directly
   */
  setRenderOptions(options: Partial<RenderOptions>): void {
    this.options.renderOptions = { ...this.options.renderOptions, ...options };
    applyChromeThemeVars(this.rootEl, this.options.renderOptions);
    this.topBar?.setRenderOptions(this.options.renderOptions);
    this.chartCore?.setRenderOptions(options);
    this.legend?.setPricePrecision(this.options.renderOptions.pricePrecision);
    if ('showVolume' in options) {
      this.legend?.setShowVolume(this.options.renderOptions.showVolume !== false);
    }
    this.refreshIndicatorReadouts();
  }

  /**
   * Resize the chart
   */
  /** In-chart overlay layer. Chart-contained panels mount here, not on document.body. */
  getOverlayRoot(): HTMLElement {
    return this.overlayRoot;
  }

  setAnalysisRequestHandler(handler: ((intent: AnalysisRequestIntent) => void) | undefined): void {
    this.options.onAnalysisRequest = handler;
    if (handler) this.ensureAnalysisSelector();
    this.analysisSelector?.setHandler(handler);
  }

  startAnalysisSelection(): boolean {
    return this.analysisSelector?.start() ?? false;
  }
  cancelAnalysisSelection(): void {
    this.analysisSelector?.cancel();
  }

  private ensureAnalysisSelector(): void {
    if (this.analysisSelector) return;
    this.analysisSelector = new AnalysisSelector({
      container: this.overlayRoot,
      controlsLeftTransition: `left ${LEFT_TOOL_RAIL_ANIMATION_DURATION_MS}ms ${LEFT_TOOL_RAIL_ANIMATION_EASING}`,
      getControlsLeft: () => {
        const rail = this.getLeftToolRailMetrics();
        return rail.leftToolRailInset + rail.leftToolRailWidth + 20;
      },
      getFrame: () => this.chartCore?.getAnalysisSelectionFrame(this.options.getAnalysisIdentity?.() ?? null) ?? null,
      canStart: () =>
        Boolean(this.chartCore?.canStartAnalysisSelection()) &&
        !this.options.userDrawingState?.draft &&
        !this.options.userDrawingState?.textEdit,
      onAnalysisRequest: this.options.onAnalysisRequest,
    });
    this.analysisSelector.setColors(
      'var(--tc-popover-bg, #131722)',
      'var(--tc-text, #d1d4dc)',
      'var(--tc-border, #2a2e39)',
    );
  }

  resize(width?: number, height?: number): void {
    const rect = this.chartArea.getBoundingClientRect();
    const w = width ?? rect.width;
    const h = height ?? rect.height;
    this.chartCore?.resize(w, h);
    this.analysisSelector?.update();
    this.updateUserDrawingSelectionActionAnchor();
  }

  /**
   * Open indicator settings modal
   */
  openIndicatorSettings(indicatorId: string): void {
    const indicator = this.activeIndicators.find((i) => i.id === indicatorId);
    if (!indicator) return;

    const inputDefinitions = this.options.getStudyInputDefinitions?.(indicatorId) ?? [];
    // Use current plots for this indicator (filter by scriptId)
    const indicatorPlots = this.currentPlots.filter((p: PlotOutput) => p.scriptId === indicatorId);

    this.settingsModal?.openWith(
      indicator,
      inputDefinitions,
      indicatorPlots,
      indicator.styleOverrides ?? [],
      (inputs, styleOverrides) => {
        this.options.onSaveIndicatorSettings?.(indicatorId, inputs, styleOverrides);
      },
      this.options.getStudySourceOptions?.(indicatorId) ?? [],
    );
  }

  /**
   * Get the underlying ChartCore
   */
  getChartCore(): ChartCore | null {
    return this.chartCore;
  }

  /**
   * Update indicator pane legends - creates, updates positions, and removes as needed
   */
  private updateIndicatorPaneLegends(): void {
    const paneLayout = this.currentPaneLayout;
    const paneInfo = this.currentIndicatorPaneInfo;
    const indicators = this.activeIndicators;

    // If no pane layout or no indicator panes, remove all legends
    if (!paneLayout || !paneLayout.indicatorPanes || paneLayout.indicatorPanes.length === 0) {
      for (const legend of this.indicatorPaneLegends.values()) {
        legend.unmount();
      }
      this.indicatorPaneLegends.clear();
      return;
    }

    // Get chart height from chartArea
    const chartHeight = this.chartArea.clientHeight;
    if (chartHeight <= 0) return;

    // Constants matching the renderer
    const availableHeight = chartHeight - TIME_AXIS_HEIGHT;

    // Calculate main pane height
    const mainPanePixelHeight = availableHeight * paneLayout.mainPaneHeight;

    // Live pixel tops from ChartCore's rendered geometry (height overrides applied),
    // so legends track panes while the user drags a divider to resize. Falls back to
    // the ratio-accumulated position if geometry is unavailable.
    const paneTops = new Map((this.chartCore?.getIndicatorPaneTops() ?? []).map((p) => [p.paneId, p.top]));

    // The mirror case: maximising an indicator pane collapses the price pane,
    // and its legend would sit at the seam over whatever took its place.
    const mainLegendElement = this.legend?.getElement();
    if (mainLegendElement) mainLegendElement.style.display = mainPanePixelHeight > 0 ? '' : 'none';

    // Track which pane IDs we've seen (to remove stale legends)
    const currentPaneIds = new Set<string>();

    // Calculate positions and update legends for each indicator pane
    let currentTop = mainPanePixelHeight;
    for (const pane of paneLayout.indicatorPanes) {
      const paneHeight = availableHeight * pane.heightRatio;
      const legendTop = paneTops.get(pane.id) ?? currentTop;
      currentPaneIds.add(pane.id);

      // Get indicators for this pane
      const paneIndicators = indicators.filter((ind) => {
        const info = paneInfo[ind.id];
        return info?.overlay === false && pane.indicatorIds.includes(ind.id);
      });

      // A pane maximised away has no height, and its legend would otherwise sit
      // at the seam over the pane that took its place - so it goes with it, the
      // same way an emptied pane's does.
      if (paneIndicators.length === 0 || paneHeight <= 0) {
        const existing = this.indicatorPaneLegends.get(pane.id);
        if (existing) {
          existing.unmount();
          this.indicatorPaneLegends.delete(pane.id);
        }
        currentTop += paneHeight;
        continue;
      }

      // Create or update legend for this pane
      let legend = this.indicatorPaneLegends.get(pane.id);
      if (!legend) {
        // Create new legend
        legend = new IndicatorPaneLegend({
          paneId: pane.id,
          top: legendTop,
          avoidLeftTools: this.shouldAvoidLegendLeftTools(),
          chromeMetrics: this.getLeftToolRailMetrics(),
          translations: this.options.translations,
          onToggleIndicator: this.options.onToggleIndicator,
          onSettingsIndicator: (indicatorId) => this.openIndicatorSettings(indicatorId),
          onRemoveIndicator: this.options.onRemoveIndicator,
        });
        legend.mount(this.chartArea);
        this.indicatorPaneLegends.set(pane.id, legend);
      } else {
        // Update position
        legend.setPosition(legendTop);
        legend.setAvoidLeftTools(this.shouldAvoidLegendLeftTools());
        legend.setChromeMetrics(this.getLeftToolRailMetrics());
      }

      // Update indicators
      legend.setIndicators(paneIndicators, paneInfo);
      legend.setPlotReadouts(this.indicatorReadouts);

      currentTop += paneHeight;
    }

    // Remove legends for panes that no longer exist
    for (const [paneId, legend] of this.indicatorPaneLegends) {
      if (!currentPaneIds.has(paneId)) {
        legend.unmount();
        this.indicatorPaneLegends.delete(paneId);
      }
    }
  }

  /**
   * Paint the chart — passthrough to ChartCore.
   * Called synchronously by TealchartWidget._render() after pushing state.
   * The dirty flags tell ChartCore what needs repainting.
   */
  paint(dirty: DirtyFlags): void {
    this.chartCore?.paint(dirty);
    this.analysisSelector?.update();
  }

  /**
   * Dispose and clean up
   */
  dispose(preserveDom = false): void {
    this.uiPreferencesUnsubscribe?.();
    this.uiPreferencesUnsubscribe = null;
    this.removeUserDrawingTextEditor();
    this.analysisSelector?.dispose();
    this.chartCore?.dispose(preserveDom);
    this.topBar?.unmount();
    this.legend?.unmount();
    this.dataWindow?.getElement().remove();
    // Clean up indicator pane legends
    for (const legend of this.indicatorPaneLegends.values()) {
      legend.unmount();
    }
    this.indicatorPaneLegends.clear();
    this.indicatorsModal?.unmount();
    this.settingsModal?.unmount();
    this.chartSettingsModal?.unmount();
    this.choiceDialog.unmount();
    if (!preserveDom) {
      this.rootEl.remove();
    }
    // Preserved DOM stays visible while the replacement widget loads.
  }

  /**
   * Remove old chart roots after the replacement's load succeeds or fails.
   */
  cleanupStaleSiblings(): void {
    const children = Array.from(this.container.children);
    for (const child of children) {
      if (child !== this.rootEl && child.hasAttribute('data-tealchart-root')) {
        child.remove();
      }
    }
  }
}
