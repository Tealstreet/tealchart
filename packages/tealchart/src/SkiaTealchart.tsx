import { buildTradeAxisTagPickerItems, TRADE_AXIS_TAG_OVERFLOW_MENU_LABEL, type TradeAxisTagPickerRow } from './interaction/tradeAxisTagPicker';
import type { SharedDrawingSession, SharedSessionOptions } from './collab/SharedDrawingSession';
import type { NativeViewportChangeSource } from './mobile/interaction/useNativeViewportRuntime';
import type { SkImage } from '@shopify/react-native-skia';
import type {
  DrawingOutput,
  PlotOutput,
  Program,
  RequestDatafeed,
  TealscriptExecutionBackend,
  WorkerError,
} from '@tealstreet/tealscript';
import type { ReactNode } from 'react';
import type { LayoutRectangle } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';
import type { AnalysisRequestIntent } from './analysis/analysisSelection';
import type {
  UserDrawingCommandEventListener,
  UserDrawingSelectedActionSurfaceCommand,
  UserDrawingSelectedActionSurfaceGroupId,
  UserDrawingState,
  UserDrawingTool,
} from './drawings';
import type { ChartWidgetBarsChangedContext } from './core/ChartWidgetCore';
import type { BuiltinIndicator } from './indicators/builtinIndicators';
import { assignIndicatorPanes, nameLayoutPanes } from './indicators/indicatorPanes';
import type { BarSlotGrid } from './interaction/crosshairSnap';
import type { OemsActionFailure } from './interaction/oemsActionManager';
import type { NativeCandleHitBars } from './mobile/interaction/nativeCandleHitTest';
import type { NativeGestureControlZone } from './mobile/interaction/nativeGestureControlZones';
import type { NativeCanvasPress } from './mobile/interaction/nativeTapGestures';
import type { NativePaneDividerBand } from './mobile/interaction/nativePaneDivider';
import type {
  NativeAnalysisSelectionLayout,
  NativeAnalysisSelectorHandle,
} from './mobile/render/NativeAnalysisSelectorOverlay';
import type { NativeChartFrame } from './mobile/render/nativeChartFrame';
import type {
  NativeLegendActionCommand,
  NativeLegendActionHitTarget,
  NativeLegendIndicator,
  NativeLegendIndicatorPaneInfo,
} from './mobile/render/NativeChartLegendOverlay';
import type { NativeChartSettingsActionCommand } from './mobile/render/NativeChartSettingsOverlay';
import type { NativeCrosshairContextMenuState } from './mobile/render/NativeCrosshairContextMenuOverlay';
import type { NativeIndicatorPaneInfo } from './mobile/render/NativeIndicatorPlotLayer';
import type { NativeIndicatorPlotTailDiff, NativeIndicatorTail } from './mobile/render/nativeIndicatorTail';
import type {
  NativeIndicatorOutputLiveLabelRegistration,
  NativeIndicatorOutputLiveLabels,
} from './mobile/render/NativeIndicatorOutputAxisLabelLayer';
import type { NativeIndicatorTailCommit } from './mobile/render/nativeIndicatorTailResolver';
import type { NativePriceAxisTagSource } from './mobile/utils/priceAxisTagSources';
import type { NativeLiveTailCommit } from './mobile/render/nativeLiveTail';
import type { NativePaneSnapshot } from './mobile/render/NativePaneDividerResizeLayer';
import type { NativeTradeLineDirectCommit } from './mobile/render/nativeTradeLineDirectScene';
import type { NativeTradeLineScene } from './mobile/render/nativeTradeLineScene';
import type { NativeReleaseHold } from './mobile/interaction/nativeReleaseHold';
import type {
  NativeSelectedTradeLine,
  NativeTradeLineGeometry,
  NativeTradeLineObjectType,
} from './mobile/utils/tradeLineLayout';
import type { NativeLayoutApplyContext } from './mobile/useNativeLayoutPersistence';
import type { ChartSettingsControlContext } from './settings/chartSettingsControls';
import type {
  ChartSettings,
  CurrentLayoutState,
  IndicatorInstance,
  PlotStyleOverride,
  SaveStatus,
} from './state/chartState';
import type { ChartThemeInput } from './theme';
import type { ISaveLoadAdapter, LayoutMetadata } from './transformer/saveLoadIntegration';
import type { TealchartKeyValueStorage } from './transformer/storageSaveLoadAdapter';
import type {
  Bar,
  ContextMenuCallback,
  ContextMenuCloseOptions,
  ContextMenuRenderContext,
  IBasicDataFeed,
  NativeContextMenuRenderResult,
  OrderLineRenderData,
  PositionLineRenderData,
  PriceLine,
  RenderOptions,
  ResolutionString,
  Viewport,
} from './types';
import type { PaneMaximizeState } from './utils/paneMaximize';
import type { ITealchartWidget, SaveChartErrorInfo } from './widgetContract';

import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { Canvas, Skia, Image as SkiaImage, useCanvasRef } from '@shopify/react-native-skia';
import { StyleSheet, View } from 'react-native';
import { useFrameCallback, useSharedValue } from 'react-native-reanimated';

import { LOADING_OPACITY } from './constants';
import {
  isUserDrawingLayoutStateEqual,
  resolveUserDrawingObjectTreeModel,
  resolveUserDrawingRenderEntriesFromSlices,
  resolveUserDrawingSelectionActionAnchorFromDrawings,
  userDrawingsClaimTapAtPoint,
} from './drawings';
import { EventEmitter } from './events/EventEmitter';
import {
  getIndicatorById,
  getIndicatorInstanceName,
  resolveSavedIndicatorInputs,
} from './indicators/builtinIndicators';
import { getSourceMarketSymbol, normalizeMarketSymbol } from './drawings/marketDrawings';
import { NativeTealchartLoader } from './loader/NativeTealchartLoader';
import { resolveNativeTealchartLoaderRect, resolveTealchartLoaderPhase } from './loader/tealchartLoaderModel';
import { createBarSlotGrid } from './interaction/crosshairSnap';
import {
  buildOrderLineContextMenuItems,
  hasOrderLineContextMenu,
  ORDER_LINE_CONTEXT_MENU_LABEL,
  POSITION_LINE_CONTEXT_MENU_LABEL,
} from './interaction/orderLineContextMenu';
import { createNativePressEvents } from './mobile/interaction/nativeCanvasTapCallbacks';
import { publishNativePriceAxisTagSources } from './mobile/interaction/nativeInteractionSharedValues';
import {
  createNativePaneGeometrySignature,
  createNativeReleaseHold,
  nativePaneDividerBandsCaughtUp,
  nativePaneRatiosCaughtUp,
  resolveNativeReleaseHold,
} from './mobile/interaction/nativeReleaseHold';
import {
  NATIVE_RESET_VIEW_DISMISS_MS,
  resolveNativeResetViewButtonLayout,
} from './mobile/interaction/nativeResetViewButton';
import { resolveNativeUserDrawingEditDragZones } from './mobile/interaction/nativeUserDrawingEditDragZones';
import { useNativeChartGestureRuntime } from './mobile/interaction/useNativeChartGestureRuntime';
import { useNativeCrossHairEvents } from './mobile/interaction/useNativeCrossHairEvents';
import { useNativeOemsLineRuntime } from './mobile/interaction/useNativeOemsLineRuntime';
import { NativeStableGestureDetector } from './mobile/interaction/NativeStableGestureDetector';
import { useNativeSkiaInteractionRuntime } from './mobile/interaction/useNativeSkiaInteractionRuntime';
import { useNativeSkiaSharedValueBridge } from './mobile/interaction/useNativeSkiaSharedValueBridge';
import { useNativeTopBarActionRuntime } from './mobile/interaction/useNativeTopBarActionRuntime';
import {
  NATIVE_USER_DRAWING_SELECTION_HIT_TEST,
  useNativeUserDrawingRuntime,
} from './mobile/interaction/useNativeUserDrawingRuntime';
import { nativeViewportMarket, useNativeViewportRuntime } from './mobile/interaction/useNativeViewportRuntime';
import { NativePeerCursorOverlay } from './mobile/render/NativePeerCursorOverlay';
import { useNativeChartView } from './mobile/useNativeChartView';
import { useNativeOwnCursor } from './mobile/useNativeOwnCursor';
import { ChartViewPublisher } from './viewport/chartView';
import { PRICE_AXIS_TAG_HEIGHT } from './mobile/render/nativeAxisTagLayout';
import { NativeChartCanvas } from './mobile/render/NativeChartCanvasLayers';
import { NativeAnalysisSelectorOverlay } from './mobile/render/NativeAnalysisSelectorOverlay';
import {
  createNativeSharedIndicators,
  removeNativeIndicator,
  toggleNativeIndicator,
  type NativeSharedIndicators,
} from './mobile/nativeSharedIndicators';
import { NativeChartLegendOverlay } from './mobile/render/NativeChartLegendOverlay';
import {
  NativeChartSettingsButton,
  NativeChartSettingsOverlay,
  resolveNativeChartSettingsActionTargets,
} from './mobile/render/NativeChartSettingsOverlay';
import { NativeCrosshairContextMenuOverlay } from './mobile/render/NativeCrosshairContextMenuOverlay';
import { NativeDrawingCategoryDismissOverlay } from './mobile/render/NativeDrawingCategoryDismissOverlay';
import { NativeIndicatorsOverlay } from './mobile/render/NativeIndicatorsOverlay';
import { NativeLayoutSelectorOverlay } from './mobile/render/NativeLayoutSelectorOverlay';
import {
  getNativeIndicatorPlotKey,
  hasNativeMarkerOnLastBar,
  mergeNativeIndicatorTail,
} from './mobile/render/nativeIndicatorTail';
import { resolveNativeIndicatorPlotsTailUpdate } from './mobile/render/nativeIndicatorTailResolver';
import {
  getNativeLiveTailFittedRange,
  getNativeLiveTailMarket,
  routeNativeLatestBar,
  useNativeLiveTailChannel,
} from './mobile/render/nativeLiveTail';
import {
  NATIVE_LEFT_TOOL_RAIL_DRAWER_WIDTH,
  NativeLeftToolRailOverlay,
} from './mobile/render/NativeLeftToolRailOverlay';
import { NativePaneDividerResizeLayer } from './mobile/render/NativePaneDividerResizeLayer';
import { normalizeNativePricePrecisionToTickSizeWorklet } from './mobile/render/nativePriceFormat';
import {
  isNativeMarketKnownEmpty,
  nativeBarsBelongToOtherMarket,
  nativeBarsMatchRequestedData,
  shouldDimNativeRenderForTransition,
  shouldHoldNativeRenderSnapshotForTransition,
  shouldUseNativeStaticRenderProjectionForTransition,
} from './mobile/render/nativeRenderTransition';
import { NativeResetViewButtonOverlay } from './mobile/render/NativeResetViewButtonOverlay';
import { measureNativeSkiaAxisCharacterWidth } from './mobile/render/nativeSkiaText';
import { NativeTopBarOverlay } from './mobile/render/NativeTopBarOverlay';
import { resolveNativeTradeLineDirectScene } from './mobile/render/nativeTradeLineDirectScene';
import { buildNativeTradeLineScene, shareNativeTradeLineScene } from './mobile/render/nativeTradeLineScene';
import { NativeUserDrawingObjectTreePanel } from './mobile/render/NativeUserDrawingObjectTreePanel';
import {
  NativeUserDrawingSelectionActionOverlay,
  resolveNativeSelectedDrawingActionHitTargets,
  resolveNativeSelectedDrawingActionOverlayModel,
} from './mobile/render/NativeUserDrawingSelectionActionOverlay';
import { useTealscriptWebViewWorkerBridge } from './mobile/TealscriptWebViewWorkerHost';
import { useNativeClockOffset, useNativeCountdownClock } from './mobile/render/useNativeCountdownClock';
import { useNativeSkiaLayoutRuntime } from './mobile/render/useNativeSkiaLayoutRuntime';
import { useNativeSkiaRenderModel } from './mobile/render/useNativeSkiaRenderModel';
import { readNativeAnalysisContext } from './mobile/nativeAnalysisContext';
import {
  createNativeChartLayoutSettings,
  resolveNativeDefaultLayoutPersistence,
  shouldRestoreNativeLayoutViewport,
  useNativeLayoutPersistence,
} from './mobile/useNativeLayoutPersistence';
import { useNativeMarketDrawings } from './mobile/useNativeMarketDrawings';
import { useNativeTealchartCoreRuntime } from './mobile/useNativeTealchartCoreRuntime';
import { resolveNativeLeftToolRailToggleHitRect } from './mobile/utils/leftToolRailLayout';
import {
  applyNativePaneHeightOverrides,
  createNativePaneLayoutSignature,
  pruneNativePaneHeightOverrides,
} from './mobile/utils/nativePaneLayoutOverrides';
import { createNativePriceAxisLaneWidth } from './mobile/utils/nativePriceAxisLane';
import { getNativePriceLineTagId } from './mobile/utils/priceAxisTagSources';
import {
  createNativeUserDrawingCoordinateSpaces,
  resolveNativeUserDrawingInputPoint,
  resolveNativeUserDrawingSelectionPoint,
} from './mobile/utils/nativeUserDrawingGeometry';
import {
  getNativeOrderObjectId as getOrderObjectId,
  getNativePositionObjectId as getPositionObjectId,
} from './mobile/utils/tradeLineLayout';
import { applyChartOverridesToRenderOptions } from './overrides';
import { AVAILABLE_TIMEFRAMES, filterTimeframesBySupportedResolutions, getChartStore, setMapStoreKey } from './state/chartState';
import { TealchartApi } from './TealchartApi';
import { DEFAULT_MARGINS } from './types';
import { normalizeResolution } from './utils/normalizeResolution';
import { NATIVE_PRICE_AXIS_TAG_SIZING } from './utils/priceAxisTagSizing';
import { IDLE_PANE_MAXIMIZE_STATE, togglePaneMaximize } from './utils/paneMaximize';

const STATIC_TOP_BAR_HEIGHT = 36;
const TRADE_LABEL_HEIGHT = 18;
/** Read as the "+N" axis tag picker's name by screen readers. */

const TRADE_AXIS_TAG_HEIGHT = NATIVE_PRICE_AXIS_TAG_SIZING.trade.height;
const VOLUME_HEIGHT_RATIO = 0.15;
const NATIVE_CHART_UI_DEFAULTS = { leftToolRailCollapsed: true };
const EMPTY_NATIVE_USER_DRAWING_ANCHORS: NonNullable<UserDrawingState['draft']>['anchors'] = [];
const EMPTY_NATIVE_PRICE_LINES: PriceLine[] = [];
const EMPTY_NATIVE_RENDER_BARS: Bar[] = [];
const EMPTY_NATIVE_INDICATOR_PLOTS: readonly PlotOutput[] = [];
const RESIZE_SNAPSHOT_RELEASE_HOLD_MS = 30;
const NATIVE_PANE_MAXIMIZE_HOLD_CEILING_MS = 250;
// Ceiling for a divider preview whose committed bands never arrive. Without it
// a pane that disappears mid-release freezes its stretched bitmap over the
// chart. It must outlast the settle fence, or it becomes the release path.
const NATIVE_PANE_DIVIDER_HOLD_CEILING_MS = 1200;
// Freeing the bitmaps trails the settle fence, so disposal can never uncover a
// preview that is still drawing.
const NATIVE_PANE_DIVIDER_DISPOSE_MS = 600;

interface NativeResizeSnapshot {
  height: number;
  image: SkImage;
  /** The symbol on screen when the bitmap was taken; another market's must not cover the chart (AGT-127). */
  symbol: string;
  width: number;
}

function disposeNativeResizeSnapshot(snapshot: NativeResizeSnapshot | null): void {
  snapshot?.image.dispose();
}

/**
 * Satisfies the same widget contract as the web `TealchartWidget`, so one host
 * lifecycle can drive either platform. The members below have no TradingView
 * counterpart; the web widget has them under the same names.
 */
export interface SkiaTealchartHandle extends ITealchartWidget {
  chart(index?: number): TealchartApi;
  activeChart(): TealchartApi;
  changeTheme(theme: ChartThemeInput): void;
  /** Joins a shared session. It replaces one that is still running. */
  startSharedSession(options: SharedSessionOptions): SharedDrawingSession;
  /** What the chart shows: in a shared session the room's drawings, not the user's own. */
  getUserDrawingState(): UserDrawingState;
  /** An edit by the host: saved like the user's own, and shared in a session. False when it changes nothing. */
  setUserDrawingState(state: UserDrawingState): boolean;
}

export interface SkiaTealchartProps {
  chartKey?: string;
  width?: number;
  height?: number;
  datafeed?: IBasicDataFeed;
  /**
   * How far the host's time is ahead of the device's clock, in ms. Bar countdowns go by it, so they
   * stay right where that clock is wrong. Asked again every second, so pass one stable function.
   */
  clockOffsetMs?: () => number;
  /** Whether the host's data is live, shown as a dot in the legend (web: `setDataLive`). Without it there is none. */
  dataLive?: boolean;
  symbol: string;
  interval?: string;
  renderOptions?: Partial<RenderOptions>;
  theme?: ChartThemeInput;
  margins?: Partial<typeof DEFAULT_MARGINS>;
  priceLines?: PriceLine[];
  pricePrecision?: number;
  showTopBar?: boolean;
  /** Hides the OHLC and indicator legend, like TradingView's `legend_widget` feature. */
  hideLegend?: boolean;
  /** Hides the gear in the bottom right corner. */
  hideSettingsButton?: boolean;
  supportedResolutions?: ResolutionString[];
  uiPreferencesStorage?: TealchartKeyValueStorage | null;
  save_load_adapter?: ISaveLoadAdapter | null;
  disable_default_layout_persistence?: boolean;
  auto_save_delay?: number;
  userDrawingState?: UserDrawingState;
  onIndicatorsClick?: () => void;
  onContextMenu?: ContextMenuCallback;
  onAnalysisRequest?: (intent: AnalysisRequestIntent) => void;
  /**
   * Renders the whole menu instead of a list of items. Given one, the chart
   * places and dismisses it exactly as it would its own menu and draws nothing
   * inside it. What it returns is captured at the tap and held until the menu
   * closes, so anything live inside it has to subscribe for itself.
   */
  renderContextMenu?: (context: ContextMenuRenderContext) => ReactNode | NativeContextMenuRenderResult;
  /** Called when anything but the host dismisses a host-rendered menu. */
  onContextMenuClose?: () => void;
  /**
   * Called once, as a long-press opens an order line's menu: at activation, the
   * finger still down - the moment a host gives feedback, such as a haptic. A
   * long-press on no menu line never calls it.
   */
  onOrderLineContextMenuOpen?: (orderLineId: string) => void;
  /**
   * Called when the chart refuses an order or position line action, or a line callback throws
   * synchronously: failures only the chart saw, which the host shows the trader (TEAL-232).
   * A callback's own `false` or rejected promise is the host's answer and is not reported here.
   */
  onOemsActionFailed?: (failure: OemsActionFailure) => void;
  onViewportChange?: (viewport: Viewport) => void;
  onIntervalChange?: (interval: string) => void;
  onSymbolClick?: () => void;
  onSymbolChange?: (symbol: string) => void;
  onTealscriptError?: (scriptId: string, error: WorkerError) => void;
  tealscriptExecutionBackend?: TealscriptExecutionBackend;
  getTealscriptLibraries?: () => Map<string, Program> | undefined;
  getTealscriptRequestDatafeed?: () => RequestDatafeed | undefined;
  onUserDrawingCommand?: UserDrawingCommandEventListener;
  onUserDrawingStateChange?: (state: UserDrawingState) => void;
  realtimeUpdateThrottleMs?: number;
  resizeFreeze?: boolean;
  /**
   * Share of the plot left empty right of the newest candle when the chart places it:
   * first load, a return from the background, a cold launch's layout. 0.5 (centred)
   * when unset; clamped to [0, 0.9] (TEAL-145).
   */
  liveEdgeRightMargin?: number;
}

function resolveNativeContextMenuRenderResult(
  value: ReactNode | NativeContextMenuRenderResult | null | undefined,
): NativeContextMenuRenderResult | null {
  if (!value) return null;
  if (typeof value === 'object' && 'content' in value) return value as NativeContextMenuRenderResult;
  return { content: value };
}

export const SkiaTealchart = forwardRef<SkiaTealchartHandle, SkiaTealchartProps>(function SkiaTealchart(
  {
    width: propWidth,
    height: propHeight,
    datafeed,
    clockOffsetMs,
    dataLive,
    symbol: propSymbol,
    interval: propInterval = '15',
    renderOptions,
    theme = 'Dark',
    margins: marginsProp,
    priceLines,
    pricePrecision,
    showTopBar = true,
    hideLegend = false,
    hideSettingsButton = false,
    supportedResolutions,
    userDrawingState,
    onContextMenu,
    onAnalysisRequest,
    renderContextMenu,
    onContextMenuClose,
    onOrderLineContextMenuOpen,
    onOemsActionFailed,
    onViewportChange,
    onIntervalChange,
    onSymbolClick,
    onSymbolChange,
    onTealscriptError,
    tealscriptExecutionBackend,
    getTealscriptLibraries,
    getTealscriptRequestDatafeed,
    onUserDrawingCommand,
    onUserDrawingStateChange,
    realtimeUpdateThrottleMs,
    resizeFreeze = false,
    liveEdgeRightMargin,
    chartKey: propChartKey,
    uiPreferencesStorage,
    save_load_adapter,
    disable_default_layout_persistence,
    auto_save_delay,
  },
  ref,
) {
  const canvasRef = useCanvasRef();
  const resizeSnapshotRef = useRef<NativeResizeSnapshot | null>(null);
  const resizeSnapshotClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [resizeSnapshot, setResizeSnapshotState] = useState<NativeResizeSnapshot | null>(null);
  const setResizeSnapshot = useCallback((nextSnapshot: NativeResizeSnapshot | null) => {
    setResizeSnapshotState((currentSnapshot) => {
      if (currentSnapshot?.image !== nextSnapshot?.image) {
        disposeNativeResizeSnapshot(currentSnapshot);
      }
      resizeSnapshotRef.current = nextSnapshot;
      return nextSnapshot;
    });
  }, []);
  const resizeSnapshotVisible = resizeSnapshot !== null;
  const resizeLayoutFrozen = resizeFreeze && resizeSnapshotVisible;
  const layoutPropHeight = resizeLayoutFrozen ? resizeSnapshot.height : propHeight;
  const layoutPropWidth = resizeLayoutFrozen ? resizeSnapshot.width : propWidth;
  const chartKey = propChartKey ?? propSymbol;
  const nativeLayoutDirtyRef = useRef<() => void>(() => undefined);
  const markNativeLayoutDirtyIfReady = useCallback(() => {
    nativeLayoutDirtyRef.current();
  }, []);
  const handleNativeIntervalChangeForLayout = useCallback(
    (nextInterval: string) => {
      onIntervalChange?.(nextInterval);
      markNativeLayoutDirtyIfReady();
    },
    [markNativeLayoutDirtyIfReady, onIntervalChange],
  );
  const handleNativeSymbolChangeForLayout = useCallback(
    (nextSymbol: string) => {
      onSymbolChange?.(nextSymbol);
      markNativeLayoutDirtyIfReady();
    },
    [markNativeLayoutDirtyIfReady, onSymbolChange],
  );
  const sharedSessionRef = useRef<SharedDrawingSession | null>(null);
  const sharedIndicatorsRef = useRef<NativeSharedIndicators | null>(null);
  const [nativeOwnIndicators, setNativeOwnIndicators] = useState<readonly IndicatorInstance[] | null>(null);
  const [nativeUnreadPanes, setNativeUnreadPanes] = useState<ChartSettings['unreadPanes']>();
  // In a shared session the indicators are the room's, so the layout has nothing to save.
  const markNativeIndicatorsDirty = useCallback(() => {
    const isShared = sharedSessionRef.current?.sharesIndicators || sharedIndicatorsRef.current?.isShowing();
    if (!isShared) markNativeLayoutDirtyIfReady();
  }, [markNativeLayoutDirtyIfReady]);
  const handleNativeUserDrawingCommandForLayout: UserDrawingCommandEventListener = useCallback(
    (event) => {
      onUserDrawingCommand?.(event);
      if (event.source === 'layout') return;
      // In a shared session the drawings are the room's, so only the user's preferences are theirs to save.
      const isShared = sharedSessionRef.current?.isActive;
      const preferences = (state: UserDrawingState) => ({ ...state, drawings: [] });
      if (isShared && isUserDrawingLayoutStateEqual(preferences(event.previousState), preferences(event.state))) return;
      markNativeLayoutDirtyIfReady();
    },
    [markNativeLayoutDirtyIfReady, onUserDrawingCommand],
  );
  const nativeLayoutPersistence = useMemo(
    () =>
      resolveNativeDefaultLayoutPersistence({
        autoSaveDelay: auto_save_delay,
        chartKey,
        disableDefaultLayoutPersistence: disable_default_layout_persistence,
        saveLoadAdapter: save_load_adapter,
        storage: uiPreferencesStorage,
      }),
    [auto_save_delay, chartKey, disable_default_layout_persistence, save_load_adapter, uiPreferencesStorage],
  );
  const chartStore = useMemo(
    () =>
      getChartStore(chartKey, {
        uiPreferencesStorage,
        defaultUiPreferences: NATIVE_CHART_UI_DEFAULTS,
      }),
    [chartKey, uiPreferencesStorage],
  );
  const [uiPreferences, setUiPreferences] = useState(() => chartStore.uiPreferences.get());
  const [nativeCurrentLayout, setNativeCurrentLayout] = useState<CurrentLayoutState>(() =>
    chartStore.currentLayout.get(),
  );
  const [nativeSaveStatus, setNativeSaveStatus] = useState<SaveStatus>(() => chartStore.saveStatus.get());
  const [nativeAutoScaleSwitches, setNativeAutoScaleSwitches] = useState(0);
  const [nativeAutoScaleEnabled, setNativeAutoScaleEnabled] = useState(() => chartStore.settings.get().autoScale);
  useEffect(() => {
    setUiPreferences(chartStore.uiPreferences.get());
    return chartStore.uiPreferences.listen((nextPreferences) => {
      setUiPreferences(nextPreferences);
    });
  }, [chartStore]);
  const [nativeChartProperties, setNativeChartProperties] = useState(() => chartStore.settings.get().chartProperties);
  const [nativePreservedTvProperties, setNativePreservedTvProperties] = useState(
    () => chartStore.settings.get().preservedTvProperties,
  );
  const [nativeShowVolume, setNativeShowVolume] = useState(() => chartStore.settings.get().showVolume);
  const [nativeShowIndicatorOutputAxisLabels, setNativeShowIndicatorOutputAxisLabels] = useState(
    () => chartStore.settings.get().showIndicatorOutputAxisLabels,
  );
  const [nativeChartSettingsOpen, setNativeChartSettingsOpen] = useState(false);
  const [nativeIndicatorsOpen, setNativeIndicatorsOpen] = useState(false);
  const nativeTealscriptWebViewWorker = useTealscriptWebViewWorkerBridge();
  useEffect(() => {
    setNativeAutoScaleEnabled(chartStore.settings.get().autoScale);
    setNativeChartProperties(chartStore.settings.get().chartProperties);
    setNativePreservedTvProperties(chartStore.settings.get().preservedTvProperties);
    setNativeShowVolume(chartStore.settings.get().showVolume);
    setNativeShowIndicatorOutputAxisLabels(chartStore.settings.get().showIndicatorOutputAxisLabels);
    return chartStore.settings.listen((nextSettings, _previousSettings, changedKey) => {
      setNativeAutoScaleEnabled(nextSettings.autoScale);
      // A switch sets the one key; a layout replaces all settings at once.
      if (changedKey === 'autoScale') setNativeAutoScaleSwitches((count) => count + 1);
      setNativeChartProperties(nextSettings.chartProperties);
      setNativePreservedTvProperties(nextSettings.preservedTvProperties);
      setNativeShowVolume(nextSettings.showVolume);
      setNativeShowIndicatorOutputAxisLabels(nextSettings.showIndicatorOutputAxisLabels);
    });
  }, [chartStore]);
  useEffect(() => {
    setNativeCurrentLayout(chartStore.currentLayout.get());
    return chartStore.currentLayout.listen((nextLayout) => {
      setNativeCurrentLayout(nextLayout);
    });
  }, [chartStore]);
  useEffect(() => {
    setNativeSaveStatus(chartStore.saveStatus.get());
    return chartStore.saveStatus.listen((nextStatus) => {
      setNativeSaveStatus(nextStatus);
    });
  }, [chartStore]);
  const [userDrawingsViewOnly, setUserDrawingsViewOnly] = useState(false);
  const leftToolRailCollapsed = userDrawingsViewOnly || uiPreferences.leftToolRailCollapsed;
  const nativeTopBarTimeframeValues = useMemo(
    () => new Set<ResolutionString>(uiPreferences.favoriteTimeframeValues),
    [uiPreferences.favoriteTimeframeValues],
  );
  const nativeTopBarMenuTimeframes = useMemo(
    () => filterTimeframesBySupportedResolutions(supportedResolutions, AVAILABLE_TIMEFRAMES),
    [supportedResolutions],
  );
  const [nativeOpenDrawingCategoryId, setNativeOpenDrawingCategoryId] = useState<string | null>(null);
  const toggleLeftToolRailCollapsed = useCallback(() => {
    chartStore.uiPreferences.setKey('leftToolRailCollapsed', !chartStore.uiPreferences.get().leftToolRailCollapsed);
  }, [chartStore]);
  const toggleNativeFavoriteTimeframe = useCallback(
    (timeframe: ResolutionString) => {
      const current = new Set(chartStore.uiPreferences.get().favoriteTimeframeValues);
      if (current.has(timeframe)) {
        current.delete(timeframe);
      } else {
        current.add(timeframe);
      }
      const nextFavorites = AVAILABLE_TIMEFRAMES.map((option) => option.value).filter((value) => current.has(value));
      chartStore.uiPreferences.setKey('favoriteTimeframeValues', nextFavorites);
    },
    [chartStore],
  );
  const dismissNativeOpenDrawingCategory = useCallback(() => {
    setNativeOpenDrawingCategoryId(null);
  }, []);
  useEffect(() => {
    if (leftToolRailCollapsed) setNativeOpenDrawingCategoryId(null);
  }, [leftToolRailCollapsed]);

  const nativeLiveTail = useNativeLiveTailChannel();
  const nativeLiveTailCommitRef = useRef<NativeLiveTailCommit | null>(null);
  const publishNativeLatestBar = nativeLiveTail.onLatestBar;
  // A rollover waits for its commit (AGT-90); the commit-ref layout effect flushes it.
  const handleNativeLatestBar = useCallback(
    (bar: Bar | null, context: ChartWidgetBarsChangedContext) =>
      routeNativeLatestBar({
        bar,
        channel: { onLatestBar: publishNativeLatestBar },
        commit: nativeLiveTailCommitRef.current,
        context,
      }),
    [publishNativeLatestBar],
  );
  // Set by the commit: a label-only line change publishes straight to the canvas (TEAL-402).
  const nativeDirectLinesRef = useRef<(() => boolean) | null>(null);
  const handleNativeLinesChanged = useCallback(() => nativeDirectLinesRef.current?.() === true, []);
  const {
    bars,
    barsContext,
    chartApi,
    core: analysisCore,
    forceUpdate,
    imperativeTheme,
    indicatorManager,
    interval,
    isLoading,
    isLoadingMoreBars,
    loadFailed,
    requestMoreBars,
    setImperativeTheme,
    sourceIdentity,
    symbol,
  } = useNativeTealchartCoreRuntime({
    datafeed,
    onLatestBar: handleNativeLatestBar,
    onLinesChanged: handleNativeLinesChanged,
    onIntervalChange: handleNativeIntervalChangeForLayout,
    onLayoutDirty: markNativeIndicatorsDirty,
    onSymbolChange: handleNativeSymbolChangeForLayout,
    onTealscriptError,
    createTealscriptWorker: nativeTealscriptWebViewWorker.createWorker,
    tealscriptExecutionBackend,
    getTealscriptLibraries,
    getTealscriptRequestDatafeed,
    propInterval,
    propSymbol,
    realtimeUpdateThrottleMs,
    theme,
  });
  const [nativeDisplayedInterval, setNativeDisplayedInterval] = useState(interval);
  const [nativeLegendActionTargets, setNativeLegendActionTargets] = useState<readonly NativeLegendActionHitTarget[]>(
    [],
  );
  // A hidden legend reports no targets; stale ones would keep swallowing taps where it was.
  useEffect(() => {
    if (hideLegend) setNativeLegendActionTargets([]);
  }, [hideLegend]);
  const [nativeChartSettingsButtonLayout, setNativeChartSettingsButtonLayout] = useState<LayoutRectangle | null>(null);
  const handleNativeChartSettingsButtonLayout = useCallback((layout: LayoutRectangle) => {
    setNativeChartSettingsButtonLayout((previous) =>
      previous &&
      previous.x === layout.x &&
      previous.y === layout.y &&
      previous.width === layout.width &&
      previous.height === layout.height
        ? previous
        : layout,
    );
  }, []);
  // Dropped while the sheet is open so the scrim tap that dismisses it cannot
  // also land on the gear underneath and reopen it.
  const nativeChartSettingsActionTargets = useMemo(
    () => (nativeChartSettingsOpen ? [] : resolveNativeChartSettingsActionTargets(nativeChartSettingsButtonLayout)),
    [nativeChartSettingsButtonLayout, nativeChartSettingsOpen],
  );
  useEffect(() => {
    setNativeDisplayedInterval(interval);
  }, [interval]);
  const nativePricePrecision = useMemo(
    () => normalizeNativePricePrecisionToTickSizeWorklet(pricePrecision ?? Number.NaN),
    [pricePrecision],
  );
  const createNativeInitialPriceAxisWidth = useCallback(
    () => createNativePriceAxisLaneWidth({ pricePrecision: nativePricePrecision, measurementTexts: [] }),
    [nativePricePrecision],
  );
  const [grownNativePriceAxisWidth, setGrownNativePriceAxisWidth] = useState<{
    marketKey: string;
    settlingViewport: Viewport | null;
    width: number;
  }>();
  const nativePriceAxisWidth = grownNativePriceAxisWidth?.width ?? createNativeInitialPriceAxisWidth();
  const nativeReleaseHoldTokenRef = useRef(0);
  const createNextNativeReleaseHoldToken = useCallback(() => {
    nativeReleaseHoldTokenRef.current += 1;
    return nativeReleaseHoldTokenRef.current;
  }, []);
  const [nativePaneDividerReleaseHold, setNativePaneDividerReleaseHold] =
    useState<NativeReleaseHold<readonly NativePaneDividerBand[]> | null>(null);
  // Pane geometry the divider preview is waiting to see painted, not merely
  // committed. Null once the canvas has echoed it back.
  const [nativePaneDividerPresentationTarget, setNativePaneDividerPresentationTarget] = useState<string | null>(null);
  const [nativeMaximizeReleaseHold, setNativeMaximizeReleaseHold] =
    useState<NativeReleaseHold<Readonly<Record<string, number>>> | null>(null);
  // Pane heights the user set by dragging a divider. Chart-owned, exactly as web
  // keeps them in ChartCore rather than pushing them back into the manager.
  const [nativePaneHeightOverrides, setNativePaneHeightOverrides] = useState<Readonly<Record<string, number>>>({});
  const handleNativePaneHeightsChange = useCallback(
    (heights: readonly { heightRatio: number; paneId: string }[], bands: readonly NativePaneDividerBand[]) => {
      if (heights.length > 0) {
        setNativePaneDividerReleaseHold(
          createNativeReleaseHold({
            kind: 'paneDividerResize',
            releaseFrames: 0,
            target: bands,
            token: createNextNativeReleaseHoldToken(),
          }),
        );
      }
      setNativePaneHeightOverrides((current) => {
        let changed = false;
        const next = { ...current };
        for (const { heightRatio, paneId } of heights) {
          if (next[paneId] === heightRatio) continue;
          next[paneId] = heightRatio;
          changed = true;
        }
        return changed ? next : current;
      });
    },
    [createNextNativeReleaseHoldToken],
  );

  const nativePaneMaximizeStateRef = useRef<PaneMaximizeState>(IDLE_PANE_MAXIMIZE_STATE);
  // Inside the canvas a maximize is atomic now: every consumer of pane geometry
  // reads it through a derived value, so the commit paints all-old and the
  // propagation after it paints all-new, both self-consistent. The legend cannot
  // join that channel - it is a React Native view outside the canvas, and it
  // drops a pane's rows the moment the pane's height reaches zero - so it uses
  // the same release-hold controller as divider/range gestures.
  const nativeMaximizeHolding = nativeMaximizeReleaseHold !== null;
  const nativeMaximizeFrameRef = useRef<NativeChartFrame | null>(null);
  const nativeMaximizeHoldTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelNativeMaximizeHoldTimeout = useCallback(() => {
    if (nativeMaximizeHoldTimeoutRef.current === null) return;
    clearTimeout(nativeMaximizeHoldTimeoutRef.current);
    nativeMaximizeHoldTimeoutRef.current = null;
  }, []);

  const handleNativeTogglePaneMaximize = useCallback(
    (paneId: string) => {
      const panes = nativePaneLayoutRef.current?.panes;
      if (!panes) return;
      const toggled = togglePaneMaximize(nativePaneMaximizeStateRef.current, panes, paneId);
      if (!toggled) return;
      nativePaneMaximizeStateRef.current = toggled.state;

      cancelNativeMaximizeHoldTimeout();
      setNativeMaximizeReleaseHold(
        createNativeReleaseHold({
          kind: 'paneMaximizeLegend',
          target: toggled.heightRatios,
          token: createNextNativeReleaseHoldToken(),
        }),
      );
      setNativePaneHeightOverrides((current) => ({ ...current, ...toggled.heightRatios }));
    },
    [cancelNativeMaximizeHoldTimeout, createNextNativeReleaseHoldToken],
  );

  const nativeIndicatorPaneLayoutBase = indicatorManager?.getUnifiedLayout();
  const nativePaneLayoutBaseIds = (nativeIndicatorPaneLayoutBase?.panes ?? []).map((pane) => pane.id).join('|');
  // Deleting the indicator under a dragged divider used to leave its half of the
  // ratio behind, and pane heights are absolute shares - the main pane laid out
  // at 15% of the plot with the rest blank.
  useEffect(() => {
    const paneIds = nativePaneLayoutBaseIds === '' ? [] : nativePaneLayoutBaseIds.split('|');
    setNativePaneHeightOverrides((current) => pruneNativePaneHeightOverrides(current, paneIds));
  }, [nativePaneLayoutBaseIds]);
  // Keyed on the signature, never on the layout object: the manager mints a new
  // wrapper per call, so once a divider drag leaves height overrides behind an
  // object-keyed memo hands back a new layout every render, and the frame and
  // every gesture rebuild with it.
  const nativePaneLayoutSignature = createNativePaneLayoutSignature(
    nativeIndicatorPaneLayoutBase,
    nativePaneHeightOverrides,
  );
  const nativePaneLayoutInputRef = useRef({
    base: nativeIndicatorPaneLayoutBase,
    overrides: nativePaneHeightOverrides,
  });
  nativePaneLayoutInputRef.current.base = nativeIndicatorPaneLayoutBase;
  nativePaneLayoutInputRef.current.overrides = nativePaneHeightOverrides;
  const nativeIndicatorPaneLayout = useMemo(() => {
    const { base, overrides } = nativePaneLayoutInputRef.current;
    return base ? applyNativePaneHeightOverrides(base, overrides) : base;
  }, [nativePaneLayoutSignature]);
  // The maximize toggle runs off a gesture callback, so it reads the panes from
  // a ref rather than closing over a layout that re-renders under it.
  const nativePaneLayoutRef = useRef(nativeIndicatorPaneLayout);
  nativePaneLayoutRef.current = nativeIndicatorPaneLayout;
  // Panes added or removed while maximized restore first, the way web's
  // PaneManager does - otherwise the survivors keep the 0 ratios that the
  // vanished pane's maximize gave them and the chart renders empty.
  useEffect(() => {
    const { maximizedPaneId, savedHeightRatios } = nativePaneMaximizeStateRef.current;
    if (!maximizedPaneId || !savedHeightRatios) return;
    const panes = nativeIndicatorPaneLayoutBase?.panes ?? [];
    const samePanes =
      panes.length === Object.keys(savedHeightRatios).length &&
      panes.every((pane) => savedHeightRatios[pane.id] !== undefined);
    if (samePanes) return;
    nativePaneMaximizeStateRef.current = IDLE_PANE_MAXIMIZE_STATE;
    cancelNativeMaximizeHoldTimeout();
    setNativeMaximizeReleaseHold(
      createNativeReleaseHold({
        kind: 'paneMaximizeLegend',
        target: savedHeightRatios,
        token: createNextNativeReleaseHoldToken(),
      }),
    );
    setNativePaneHeightOverrides((current) => ({ ...current, ...savedHeightRatios }));
    // Keyed on the signature: the layout object itself is minted fresh per call.
  }, [cancelNativeMaximizeHoldTimeout, createNextNativeReleaseHoldToken, nativePaneLayoutSignature]);

  // Both counters are read every render; the manager advances them only when
  // the thing each memo actually reads has moved.
  const nativeIndicatorPlotsRevision = indicatorManager?.getPlotsRevision() ?? 0;
  const nativeIndicatorsRevision = indicatorManager?.getIndicatorsRevision() ?? 0;
  const nativeIndicatorPlots = useMemo<readonly PlotOutput[]>(
    () => indicatorManager?.getPlots() ?? EMPTY_NATIVE_INDICATOR_PLOTS,
    [indicatorManager, nativeIndicatorPlotsRevision],
  );
  const nativeIndicatorPlotsByKey = useMemo(
    () => new Map(nativeIndicatorPlots.map((plot) => [getNativeIndicatorPlotKey(plot), plot])),
    [nativeIndicatorPlots],
  );
  const nativeIndicatorTail = useSharedValue<NativeIndicatorTail | null>(null);
  const nativeIndicatorTailRef = useRef<NativeIndicatorTail | null>(null);
  const nativeIndicatorTailCommitRef = useRef<NativeIndicatorTailCommit | null>(null);
  const nativeIndicatorTailListenersRef = useRef(new Set<(plots: readonly PlotOutput[]) => void>());
  const nativeIndicatorOutputLabels = useSharedValue<NativeIndicatorOutputLiveLabels | null>(null);
  const nativeIndicatorOutputLabelRegistryRef = useRef<NativeIndicatorOutputLiveLabelRegistration | null>(null);
  const nativeSharedPriceAxisTagSourcesRef = useRef<SharedValue<NativePriceAxisTagSource[]> | null>(null);
  const handleNativeIndicatorPlotsTail = useCallback(
    (styledPlots: readonly PlotOutput[], diff: NativeIndicatorPlotTailDiff | null) => {
      const update = resolveNativeIndicatorPlotsTailUpdate({
        commit: nativeIndicatorTailCommitRef.current,
        diff,
        registration: nativeIndicatorOutputLabelRegistryRef.current,
        styledPlots,
      });
      if (update.painted && update.tail) {
        nativeIndicatorTailRef.current = mergeNativeIndicatorTail(nativeIndicatorTailRef.current, update.tail);
        nativeIndicatorTail.value = nativeIndicatorTailRef.current;
        nativeIndicatorOutputLabels.value = update.labels;
        if (update.tagSources && nativeSharedPriceAxisTagSourcesRef.current) {
          publishNativePriceAxisTagSources(nativeSharedPriceAxisTagSourcesRef.current, update.tagSources);
        }
      } else if (!diff) {
        // A result that renders anyway replaces what was published outright, so nothing
        // from an earlier result of this bar can override what React is about to commit.
        nativeIndicatorTailRef.current = update.tail;
        nativeIndicatorTail.value = update.tail;
        nativeIndicatorOutputLabels.value = update.labels;
      }
      if (update.painted) nativeIndicatorTailListenersRef.current.forEach((listener) => listener(styledPlots));
      return update.painted;
    },
    [nativeIndicatorOutputLabels, nativeIndicatorTail],
  );
  const subscribeNativeIndicatorTail = useCallback((listener: (plots: readonly PlotOutput[]) => void) => {
    const listeners = nativeIndicatorTailListenersRef.current;
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  useLayoutEffect(() => {
    if (!indicatorManager) return;
    indicatorManager.setOnPlotsTail(handleNativeIndicatorPlotsTail);
    return () => indicatorManager.setOnPlotsTail(null);
  }, [handleNativeIndicatorPlotsTail, indicatorManager]);
  const nativeIndicatorDrawings = useMemo<readonly DrawingOutput[]>(
    () => indicatorManager?.getDrawings() ?? [],
    [indicatorManager, nativeIndicatorPlotsRevision],
  );
  const nativeIndicatorPaneInfo = useMemo<Readonly<Record<string, NativeIndicatorPaneInfo>>>(() => {
    const paneInfo = indicatorManager?.getIndicatorPaneInfo() ?? {};
    const panes = nativeIndicatorPaneLayout?.panes ?? [];
    const result: Record<string, NativeIndicatorPaneInfo> = {};

    for (const [scriptId, info] of Object.entries(paneInfo)) {
      const pane = panes.find(
        (candidate) => candidate.type === 'indicator' && candidate.indicatorIds?.includes(scriptId),
      );
      result[scriptId] = {
        overlay: info.overlay,
        paneId: pane?.id,
        format: info.format,
        precision: info.precision,
        scale: info.scale,
        explicitPlotZOrder: info.explicitPlotZOrder,
      };
    }

    return result;
  }, [indicatorManager, nativeIndicatorsRevision, nativeIndicatorPaneLayout]);
  // Keyed on the indicator revision, never on the pane layout: hiding the only
  // indicator in a pane leaves the layout untouched, so the eye icon and the
  // dimmed row stayed on the value from before the tap.
  const nativeLegendIndicators = useMemo<readonly NativeLegendIndicator[]>(
    () =>
      indicatorManager?.getIndicators().map((indicator) => ({
        id: indicator.instanceId,
        inputs: indicator.inputs ?? {},
        isVisible: indicator.isVisible,
        name: indicator.indicator.name,
      }))
        .concat(indicatorManager.getUndrawnIndicators()) ?? [],
    [indicatorManager, nativeIndicatorsRevision],
  );
  const nativeLegendIndicatorPaneInfo = useMemo<Readonly<Record<string, NativeLegendIndicatorPaneInfo>>>(() => {
    const paneInfo = indicatorManager?.getIndicatorPaneInfo() ?? {};
    const panes = nativeIndicatorPaneLayout?.panes ?? [];
    const result: Record<string, NativeLegendIndicatorPaneInfo> = {};

    for (const [scriptId, info] of Object.entries(paneInfo)) {
      const pane = panes.find(
        (candidate) => candidate.type === 'indicator' && candidate.indicatorIds?.includes(scriptId),
      );
      result[scriptId] = {
        inputs: info.inputs,
        name: info.name,
        format: info.format,
        precision: info.precision,
        scale: info.scale,
        overlay: info.overlay,
        paneId: pane?.id,
      };
    }

    return result;
  }, [indicatorManager, nativeIndicatorsRevision, nativeIndicatorPaneLayout]);
  const nativeIndicatorStyleOverrides = useMemo(
    () => Object.fromEntries((indicatorManager?.getIndicators() ?? []).map((indicator) => [indicator.instanceId, indicator.styleOverrides ?? []])),
    [indicatorManager, nativeIndicatorsRevision],
  );
  const handleNativeSaveIndicatorStyle = useCallback(
    (id: string, overrides: PlotStyleOverride[]) => {
      indicatorManager?.updateStyleOverrides(id, overrides);
      markNativeIndicatorsDirty();
    },
    [indicatorManager, markNativeIndicatorsDirty],
  );
  const handleNativeToggleIndicator = useCallback(
    (indicatorId: string) => toggleNativeIndicator(chartApi, indicatorManager, indicatorId),
    [chartApi, indicatorManager],
  );
  const handleNativeRemoveIndicator = useCallback(
    (indicatorId: string) => removeNativeIndicator(chartApi, indicatorManager, indicatorId),
    [chartApi, indicatorManager],
  );
  const nativeSharedIndicators = useMemo(
    () => (indicatorManager ? createNativeSharedIndicators(chartApi, indicatorManager) : undefined),
    [chartApi, indicatorManager],
  );
  sharedIndicatorsRef.current = nativeSharedIndicators ?? null;
  useEffect(() => {
    const changes = chartApi.indicatorsChanged();
    const handleChange = () => sharedSessionRef.current?.handleIndicatorChange();
    changes.subscribe(null, handleChange);
    chartApi.setOnSavedIndicatorsAdd(nativeSharedIndicators?.add);
    return () => {
      changes.unsubscribe(null, handleChange);
      chartApi.setOnSavedIndicatorsAdd(undefined);
    };
  }, [chartApi, nativeSharedIndicators]);
  const nativeViewPublisher = useMemo(
    () => new ChartViewPublisher((change) => chartApi.emitViewChanged(change)),
    [chartApi],
  );
  const cancelPendingNativeViewMoveRef = useRef<() => void>(() => undefined);
  const handleNativeViewportChangeForLayout = useCallback(
    (nextViewport: Viewport, { fromSetView, origin }: NativeViewportChangeSource) => {
      onViewportChange?.(nextViewport);
      cancelPendingNativeViewMoveRef.current();
      nativeViewPublisher.publish(nextViewport, origin);
      if (!fromSetView) markNativeLayoutDirtyIfReady();
    },
    [markNativeLayoutDirtyIfReady, nativeViewPublisher, onViewportChange],
  );
  const loadedBarsInterval = bars.length > 0 ? (barsContext?.interval ?? interval) : interval;
  const {
    bracketDragActive,
    bracketDragInteractionState,
    bracketDragState,
    chartAxisPinchGestureState,
    chartPanGestureState,
    crosshair,
    orderDragState,
    orderDragZones,
    panActive,
    panMetrics,
    panStartViewport,
    pinchActive,
    priceAutoScale,
    priceScaleActive,
    priceScaleGestureState,
    paneDividerBands,
    paneRangeOverrides,
    sharedPriceAxisTagSources,
    sharedViewport,
    timeScaleActive,
    timeScaleGestureState,
    tradeLineActionZones,
    tradeLineRows,
    viewportGestureOwner,
    viewportSyncEpoch,
  } = useNativeSkiaInteractionRuntime({ autoScaleEnabled: nativeAutoScaleEnabled, liveTail: nativeLiveTail.tail });
  const nativeTradeLineActive = useMemo(
    () => [orderDragState.active, bracketDragActive],
    [bracketDragActive, orderDragState],
  );

  // One bitmap per pane, captured when a divider drag starts. The drag stretches
  // these instead of re-laying-out the chart every frame; committing the real
  // heights per frame is correct and unusably slow.
  const [nativePaneSnapshots, setNativePaneSnapshots] = useState<readonly NativePaneSnapshot[]>([]);
  const [nativeSelectedTradeLine, setNativeSelectedTradeLine] = useState<NativeSelectedTradeLine | null>(null);
  const handleNativeSelectTradeLine = useCallback((objectType: NativeTradeLineObjectType, objectId: string) => {
    setNativeSelectedTradeLine({ objectType, objectId });
  }, []);
  const handleNativeClearTradeLineSelection = useCallback(() => {
    setNativeSelectedTradeLine(null);
  }, []);
  const nativePaneSnapshotsRef = useRef<readonly NativePaneSnapshot[]>([]);
  const replaceNativePaneSnapshots = useCallback((next: readonly NativePaneSnapshot[]) => {
    for (const snapshot of nativePaneSnapshotsRef.current) snapshot.image.dispose();
    nativePaneSnapshotsRef.current = next;
    setNativePaneSnapshots(next);
  }, []);
  const nativePaneSnapshotFrameRef = useRef<NativeChartFrame | null>(null);
  const clearNativePaneDividerReleaseHold = useCallback(() => {
    setNativePaneDividerReleaseHold(null);
    setNativePaneDividerPresentationTarget(null);
    paneDividerBands.value = [];
    replaceNativePaneSnapshots([]);
  }, [paneDividerBands, replaceNativePaneSnapshots]);

  const handleNativePaneDividerResizeStart = useCallback(() => {
    // Grabbing again before the last release landed must not let that release
    // wipe the bitmaps this drag just captured.
    setNativePaneDividerReleaseHold(null);
    setNativePaneDividerPresentationTarget(null);
    const canvas = canvasRef.current;
    const currentFrame = nativePaneSnapshotFrameRef.current;
    if (!canvas || !currentFrame) return;
    try {
      const captured: NativePaneSnapshot[] = [];
      for (const pane of currentFrame.panes) {
        if (pane.height <= 0) continue;
        const image = canvas.makeImageSnapshot(Skia.XYWHRect(0, pane.top, currentFrame.dimensions.width, pane.height));
        if (!image) continue;
        captured.push({ height: pane.height, image, paneId: pane.id, top: pane.top });
      }
      replaceNativePaneSnapshots(captured);
    } catch {
      replaceNativePaneSnapshots([]);
    }
  }, [canvasRef, replaceNativePaneSnapshots]);

  // Success releases through nativePaneDividerReleaseHold, after the committed
  // frame confirms the dragged bands. Failed/cancelled gestures have no commit
  // to wait for, so the preview can disappear immediately.
  const handleNativePaneDividerResizeEnd = useCallback(
    (success = true) => {
      if (success) return;
      clearNativePaneDividerReleaseHold();
    },
    [clearNativePaneDividerReleaseHold],
  );

  useEffect(
    () => () => {
      clearNativePaneDividerReleaseHold();
    },
    [clearNativePaneDividerReleaseHold],
  );

  // Imperative overrides layer over the prop, mirroring imperativeTheme. Reset
  // when the prop changes so a host that later drives renderOptions by prop is
  // not permanently clobbered by one applyOverrides call.
  const [imperativeRenderOptions, setImperativeRenderOptions] = useState<Partial<RenderOptions> | null>(null);
  useEffect(() => {
    setImperativeRenderOptions(null);
  }, [renderOptions]);
  // Volume comes from persisted settings so the layout and what is drawn cannot
  // disagree. An imperative applyOverrides still wins, matching the widget
  // contract where explicit calls beat stored state.
  const effectiveRenderOptions = useMemo(
    () => ({
      ...applyChartOverridesToRenderOptions(renderOptions ?? {}, nativeChartProperties ?? {}),
      showVolume: nativeShowVolume,
      showIndicatorOutputAxisLabels: nativeShowIndicatorOutputAxisLabels,
      ...(imperativeRenderOptions ?? {}),
    }),
    [
      imperativeRenderOptions,
      nativeChartProperties,
      nativeShowIndicatorOutputAxisLabels,
      nativeShowVolume,
      renderOptions,
    ],
  );

  const widgetEmitterRef = useRef<EventEmitter | null>(null);
  if (!widgetEmitterRef.current) widgetEmitterRef.current = new EventEmitter();
  const widgetEmitter = widgetEmitterRef.current;
  const widgetMountedRef = useRef(true);
  const widgetRemovedRef = useRef(false);
  const isWidgetDisposed = useCallback(() => widgetRemovedRef.current || !widgetMountedRef.current, []);
  const nativeAnalysisSelectorRef = useRef<NativeAnalysisSelectorHandle | null>(null);
  const [nativeAnalysisSelectionActive, setNativeAnalysisSelectionActive] = useState(false);
  const [nativeAnalysisControlZones, setNativeAnalysisControlZones] = useState<readonly NativeGestureControlZone[]>([]);
  useLayoutEffect(() => {
    widgetMountedRef.current = true;
    return () => {
      widgetMountedRef.current = false;
      widgetEmitter.removeAllListeners();
    };
  }, [widgetEmitter]);

  // Handle members read through refs: useImperativeHandle deps stay narrow, so a
  // member closing over props or state directly would freeze at first render.
  const effectiveRenderOptionsRef = useRef(effectiveRenderOptions);
  effectiveRenderOptionsRef.current = effectiveRenderOptions;

  // Mirrors the web widget, which emits chart_loaded once the first bars land.
  const chartReadyRef = useRef(false);
  useEffect(() => {
    if (chartReadyRef.current || isLoading || bars.length === 0) return;
    chartReadyRef.current = true;
    chartApi.emitDataLoaded();
    widgetEmitter.emit('chart_loaded');
  }, [bars.length, chartApi, isLoading, widgetEmitter]);

  useImperativeHandle(
    ref,
    () => ({
      chart(index = 0): TealchartApi {
        if (index !== 0) {
          throw new RangeError(`SkiaTealchart only has one chart; received index ${index}`);
        }
        return chartApi;
      },
      activeChart(): TealchartApi {
        return chartApi;
      },
      activeChartIndex(): number {
        return 0;
      },
      chartsCount(): number {
        return 1;
      },
      changeTheme(nextTheme: ChartThemeInput): void {
        setImperativeTheme(nextTheme);
      },
      applyOverrides(overrides): void {
        // Accumulate the overrides alone, never a snapshot of the merged result.
        // Snapshotting props here would pin them for the render between a prop
        // change and the reset effect, flashing the previous theme.
        setImperativeRenderOptions((current) => applyChartOverridesToRenderOptions(current ?? {}, overrides));
      },
      /** @stub Accepted and dropped — study overrides are not applied yet. */
      applyStudiesOverrides(): void {},
      headerReady(): Promise<void> {
        return Promise.resolve();
      },
      onChartReady(callback: () => void): void {
        if (isWidgetDisposed()) return;
        if (chartReadyRef.current) {
          callback();
          return;
        }
        // One-shot, matching the web widget, which clears its ready callbacks
        // after firing. Leaving them subscribed would re-run them on reload.
        const once = () => {
          widgetEmitter.unsubscribe('chart_loaded', once);
          callback();
        };
        widgetEmitter.subscribe('chart_loaded', once);
      },
      onContextMenu(callback: ContextMenuCallback): void {
        setImperativeContextMenu(() => callback);
      },
      setAnalysisRequestHandler(handler): void {
        if (isWidgetDisposed()) return;
        nativeAnalysisSelectorRef.current?.setHandler(
          handler
            ? (intent) => {
                if (!isWidgetDisposed()) handler(intent);
              }
            : undefined,
        );
      },
      startSharedSession(options: SharedSessionOptions): SharedDrawingSession {
        const session = startSharedSessionRef.current(options);
        sharedSessionRef.current = session;
        return session;
      },
      getUserDrawingState(): UserDrawingState {
        return userDrawingStateAccessRef.current.get();
      },
      setUserDrawingState(state: UserDrawingState): boolean {
        return !isWidgetDisposed() && userDrawingStateAccessRef.current.set(state);
      },
      startAnalysisSelection(): boolean {
        return !isWidgetDisposed() && (nativeAnalysisSelectorRef.current?.start() ?? false);
      },
      cancelAnalysisSelection(): void {
        nativeAnalysisSelectorRef.current?.cancel();
      },
      /**
       * React owns this component's teardown — unmount effects dispose Skia
       * images, timers and subscriptions. Tearing those down while still mounted
       * would render freed Skia resources, so this only marks the widget dead.
       */
      remove(): void {
        widgetRemovedRef.current = true;
        nativeAnalysisSelectorRef.current?.setHandler(undefined);
        widgetEmitter.removeAllListeners();
      },
      /** @stub Accepted and dropped — native persists through its save/load adapter. */
      saveChartToServer(_onComplete?: () => void, onFail?: (error: SaveChartErrorInfo) => void): void {
        onFail?.({ message: 'Method not implemented: saveChartToServer' });
      },
      /** @stub Accepted and dropped — there is no CSS surface to target. */
      setCSSCustomProperty(): void {},
      subscribe(event, callback): void {
        if (isWidgetDisposed()) return;
        widgetEmitter.subscribe(event, callback as (...args: unknown[]) => void);
      },
      unsubscribe(event, callback): void {
        widgetEmitter.unsubscribe(event, callback as (...args: unknown[]) => void);
      },
    }),
    [chartApi, isWidgetDisposed, setImperativeTheme, widgetEmitter],
  );

  const { frame, margins, onLayout, options } = useNativeSkiaLayoutRuntime({
    imperativeTheme,
    leftToolRailCollapsed,
    marginsProp,
    paneLayout: nativeIndicatorPaneLayout,
    priceAxisWidth: nativePriceAxisWidth,
    pricePrecision: nativePricePrecision,
    propHeight: layoutPropHeight,
    propWidth: layoutPropWidth,
    renderOptions: effectiveRenderOptions,
    showTopBar,
    theme,
    topBarHeight: STATIC_TOP_BAR_HEIGHT,
  });

  nativePaneSnapshotFrameRef.current = frame;

  // Signature of the geometry the committed frame paints. The divider preview
  // reads it inside the canvas, where hiding the bitmap rides the same mapper
  // run as the plot paths rebuilding. Nothing here decides when the preview
  // disappears - the draw pass does.
  const nativePaneGeometrySignature = frame ? createNativePaneGeometrySignature(frame.panes) : '';
  // Presented frames since the release settled. The preview counts these on the
  // UI thread to outlive the path rebuild; see the fence in
  // NativePaneDividerResizeLayer for why it is a count and not a signal.
  const nativePaneDividerSettleFrames = useSharedValue(0);
  const nativePaneDividerSettling = nativePaneDividerPresentationTarget !== null;
  const nativePaneDividerFrameCallback = useFrameCallback(() => {
    nativePaneDividerSettleFrames.value += 1;
  }, false);
  useEffect(() => {
    // The mock in src/test has no handle; the counter is a device concern.
    if (!nativePaneDividerFrameCallback?.setActive) return;
    nativePaneDividerFrameCallback.setActive(nativePaneDividerSettling);
  }, [nativePaneDividerFrameCallback, nativePaneDividerSettling]);

  // Committed-state gate: the frame's pane pixels now match the final dragged
  // bands. That is the commit, not the paint, so it hands the preview a
  // retirement condition rather than retiring it.
  useEffect(() => {
    if (!frame || !nativePaneDividerReleaseHold) return;
    const caughtUp = nativePaneDividerBandsCaughtUp({
      bands: nativePaneDividerReleaseHold.target,
      panes: frame.panes,
    });
    const resolution = resolveNativeReleaseHold({
      caughtUp,
      hold: nativePaneDividerReleaseHold,
    });
    if (resolution.hold === nativePaneDividerReleaseHold) return;
    setNativePaneDividerReleaseHold(resolution.hold);
    if (!resolution.released) return;
    nativePaneDividerSettleFrames.value = 0;
    setNativePaneDividerPresentationTarget(nativePaneGeometrySignature);
  }, [frame, nativePaneDividerReleaseHold, nativePaneGeometrySignature]);

  // Disposal only, and deliberately later than the hide: the images are freed a
  // whole settle after the bitmap stopped drawing, so this can never uncover it.
  useEffect(() => {
    if (nativePaneDividerPresentationTarget === null) return;
    if (nativePaneDividerPresentationTarget !== nativePaneGeometrySignature) return;
    const timeout = setTimeout(() => {
      setNativePaneDividerPresentationTarget(null);
      replaceNativePaneSnapshots([]);
    }, NATIVE_PANE_DIVIDER_DISPOSE_MS);
    return () => clearTimeout(timeout);
  }, [
    nativePaneDividerPresentationTarget,
    nativePaneGeometrySignature,
    replaceNativePaneSnapshots,
  ]);

  // Documented ceiling, not the release path: a pane that vanishes mid-release
  // never lands its bands, and the stretched bitmap would cover the chart forever.
  useEffect(() => {
    if (!nativePaneDividerReleaseHold && nativePaneDividerPresentationTarget === null) return;
    const timeout = setTimeout(() => {
      clearNativePaneDividerReleaseHold();
    }, NATIVE_PANE_DIVIDER_HOLD_CEILING_MS);
    return () => clearTimeout(timeout);
  }, [
    clearNativePaneDividerReleaseHold,
    nativePaneDividerPresentationTarget,
    nativePaneDividerReleaseHold,
  ]);

  // Held while the transition runs, so the legend stays on the geometry it was
  // last drawn at rather than dropping a collapsing pane's rows a commit early.
  if (!nativeMaximizeHolding && frame) nativeMaximizeFrameRef.current = frame;
  const nativeLegendFrame = nativeMaximizeHolding ? (nativeMaximizeFrameRef.current ?? frame) : frame;

  useLayoutEffect(() => {
    if (!frame || !nativeMaximizeReleaseHold) return;
    const resolution = resolveNativeReleaseHold({
      caughtUp: nativePaneRatiosCaughtUp({
        panes: frame.panes,
        ratios: nativeMaximizeReleaseHold.target,
      }),
      hold: nativeMaximizeReleaseHold,
    });
    if (resolution.hold === nativeMaximizeReleaseHold) return;
    if (resolution.released) cancelNativeMaximizeHoldTimeout();
    setNativeMaximizeReleaseHold(resolution.hold);
  }, [cancelNativeMaximizeHoldTimeout, frame, nativeMaximizeReleaseHold]);

  useEffect(() => {
    if (!nativeMaximizeReleaseHold) {
      cancelNativeMaximizeHoldTimeout();
      return;
    }
    cancelNativeMaximizeHoldTimeout();
    const token = nativeMaximizeReleaseHold.token;
    const timeout = setTimeout(() => {
      if (nativeMaximizeHoldTimeoutRef.current === timeout) nativeMaximizeHoldTimeoutRef.current = null;
      setNativeMaximizeReleaseHold((current) => (current?.token === token ? null : current));
    }, NATIVE_PANE_MAXIMIZE_HOLD_CEILING_MS);
    nativeMaximizeHoldTimeoutRef.current = timeout;
    return () => {
      if (nativeMaximizeHoldTimeoutRef.current === timeout) nativeMaximizeHoldTimeoutRef.current = null;
      clearTimeout(timeout);
    };
  }, [cancelNativeMaximizeHoldTimeout, nativeMaximizeReleaseHold]);

  const nativeBarsReadyForRequestedData = nativeBarsMatchRequestedData({
    barsContext,
    barsLength: bars.length,
    interval,
    symbol,
  });

  const {
    beginNativeViewportInteraction,
    cancelNativeViewportInteraction,
    commitPanViewport,
    applyNativeViewport,
    dataLoadRenderBlocked,
    hasDataViewport,
    hasPendingRestorePriceFit,
    projection,
    resetNativeViewport,
    getNativeGlideView,
    placeNativeView,
    releaseNativeHeldPrice,
    setNativeView,
    viewport,
    viewportGestureActive: nativeViewportGestureActive,
  } = useNativeViewportRuntime({
    autoScaleEnabled: nativeAutoScaleEnabled,
    bars,
    barsMarket: getNativeLiveTailMarket(barsContext),
    barsMatchRequestedData: nativeBarsReadyForRequestedData,
    frame,
    interval,
    isLoading,
    liveEdgeRightMargin,
    loadedBarsInterval,
    onRequestMoreBars: requestMoreBars,
    onViewportChange: handleNativeViewportChangeForLayout,
    panActive,
    panMetrics,
    panStartViewport,
    pinchActive,
    priceAutoScale,
    priceScaleActive,
    sharedViewport,
    symbol: nativeViewportMarket(symbol, sourceIdentity),
    timeScaleActive,
    tradeLineActive: nativeTradeLineActive,
    viewportGestureOwner,
    viewportSyncEpoch,
  });
  const nativeViewRuntime = useMemo(
    () => ({ getNativeGlideView, placeNativeView, releaseNativeHeldPrice, setNativeView }),
    [getNativeGlideView, placeNativeView, releaseNativeHeldPrice, setNativeView],
  );
  const nativeViewGestures = useMemo(
    () => [panActive, pinchActive, priceScaleActive, timeScaleActive],
    [panActive, pinchActive, priceScaleActive, timeScaleActive],
  );
  const nativeScaleGrabberHeldRef = useRef<() => boolean>(() => false);
  const isNativeTradeLineHeld = useCallback(
    () => orderDragState.active.value || bracketDragActive.value || nativeScaleGrabberHeldRef.current(),
    [bracketDragActive, orderDragState],
  );
  const { cancelPendingMove: cancelPendingNativeViewMove } = useNativeChartView({
    autoScaleEnabled: nativeAutoScaleEnabled,
    autoScaleSwitches: nativeAutoScaleSwitches,
    chartApi,
    frame,
    gestures: nativeViewGestures,
    interval,
    isTradeLineHeld: isNativeTradeLineHeld,
    publisher: nativeViewPublisher,
    runtime: nativeViewRuntime,
    sharedViewport,
    sourceIdentity,
    symbol,
  });
  cancelPendingNativeViewMoveRef.current = cancelPendingNativeViewMove;
  const liveNativeRenderSnapshot = useMemo(
    () => ({
      bars,
      barsContext,
      hasDataViewport,
      interval: loadedBarsInterval,
      liveMarket: getNativeLiveTailMarket(barsContext),
      priceLines: priceLines ?? EMPTY_NATIVE_PRICE_LINES,
      projection,
      viewport,
    }),
    [bars, barsContext, hasDataViewport, loadedBarsInterval, priceLines, projection, viewport],
  );
  const nativeRenderSnapshotRef = useRef(liveNativeRenderSnapshot);
  const nativeRenderTransitionPending = shouldDimNativeRenderForTransition({
    barsContext,
    barsLength: bars.length,
    interval,
    isLoading,
    loadFailed,
    symbol,
  });
  const shouldHoldNativeRenderSnapshot = shouldHoldNativeRenderSnapshotForTransition({
    barsContext,
    barsLength: bars.length,
    hasDataViewport,
    interval,
    isLoading,
    loadFailed,
    previousBarsContext: nativeRenderSnapshotRef.current.barsContext,
    previousBarsLength: nativeRenderSnapshotRef.current.bars.length,
    previousHasDataViewport: nativeRenderSnapshotRef.current.hasDataViewport,
    previousProjectionReady: Boolean(nativeRenderSnapshotRef.current.projection),
    projectionReady: Boolean(projection),
    symbol,
    viewportGestureActive: nativeViewportGestureActive,
  });
  // The core keeps the previous market's bars until the new ones land; drawing
  // them, even faded, put okx-t's candles under woo-t's symbol (AGT-127).
  const nativeLiveBarsBelongToOtherMarket = nativeBarsBelongToOtherMarket({
    barsContext,
    interval,
    loadFailed,
    symbol,
  });
  const clearedNativeRenderSnapshot = useMemo(
    () => ({ ...liveNativeRenderSnapshot, bars: EMPTY_NATIVE_RENDER_BARS, hasDataViewport: false, liveMarket: '' }),
    [liveNativeRenderSnapshot],
  );
  const nativeRenderSnapshot = shouldHoldNativeRenderSnapshot
    ? nativeRenderSnapshotRef.current
    : nativeLiveBarsBelongToOtherMarket
      ? clearedNativeRenderSnapshot
      : liveNativeRenderSnapshot;
  const nativeMarketKnownEmpty = isNativeMarketKnownEmpty({ barsContext, barsLength: bars.length, interval, symbol });
  useEffect(() => {
    // Candles once cleared for this market must not come back at the next switch either.
    if (nativeMarketKnownEmpty) {
      nativeRenderSnapshotRef.current = liveNativeRenderSnapshot;
      return;
    }
    if (shouldHoldNativeRenderSnapshot || bars.length === 0 || !hasDataViewport || !projection) return;
    nativeRenderSnapshotRef.current = liveNativeRenderSnapshot;
  }, [
    bars.length,
    hasDataViewport,
    liveNativeRenderSnapshot,
    nativeMarketKnownEmpty,
    projection,
    shouldHoldNativeRenderSnapshot,
  ]);
  const nativeRenderBars = nativeRenderSnapshot.bars;
  const nativeRenderHasDataViewport = nativeRenderSnapshot.hasDataViewport;
  const nativeRenderInterval = nativeRenderSnapshot.interval;
  const {
    intervalMs: barSlotIntervalMs,
    months: barSlotMonths,
    anchorTime: barSlotAnchorTime,
  } = createBarSlotGrid(nativeRenderInterval, nativeRenderBars.at(-1)?.time);
  const nativeBarSlotGrid = useMemo<BarSlotGrid>(
    () => ({ intervalMs: barSlotIntervalMs, months: barSlotMonths, anchorTime: barSlotAnchorTime }),
    [barSlotAnchorTime, barSlotIntervalMs, barSlotMonths],
  );
  const nativeRenderLiveMarket = nativeRenderSnapshot.liveMarket;
  const nativeRenderPriceLines = nativeRenderSnapshot.priceLines;
  const nativeRenderProjection = nativeRenderSnapshot.projection;
  // The main pane's frame carries the unified layout's placeholder range; the
  // price scale is the viewport. Anything measuring a value against the main
  // pane needs this, not `pane.yMin`/`yMax`.
  const nativeRenderMainPaneRange = useMemo(
    () =>
      nativeRenderProjection
        ? { yMin: nativeRenderProjection.viewport.priceMin, yMax: nativeRenderProjection.viewport.priceMax }
        : null,
    [nativeRenderProjection],
  );
  const nativeRenderViewport = nativeRenderSnapshot.viewport;
  const analysisPropKey = `${propSymbol}\n${normalizeResolution(propInterval)}`;
  const analysisPropsRef = useRef({ key: analysisPropKey, pending: false });
  if (analysisPropsRef.current.key !== analysisPropKey)
    analysisPropsRef.current = { key: analysisPropKey, pending: true };
  if (analysisPropKey === `${symbol}\n${interval}`) analysisPropsRef.current.pending = false;
  const analysisRenderBlocked =
    nativeRenderTransitionPending || dataLoadRenderBlocked ||
    shouldHoldNativeRenderSnapshot || !hasDataViewport;
  const analysisStateRef = useRef({ analysisCore, interval, symbol, renderBlocked: analysisRenderBlocked });
  analysisStateRef.current = { analysisCore, interval, symbol, renderBlocked: analysisRenderBlocked };
  useLayoutEffect(() => {
    chartApi.setAnalysisContextReader(({ includeVisibleRange }) => {
      const state = analysisStateRef.current;
      return readNativeAnalysisContext({
        core: state.analysisCore,
        disposed: isWidgetDisposed(),
        currentSymbol: state.symbol,
        currentInterval: state.interval,
        requestedSymbol: chartApi.symbol(),
        requestedInterval: chartApi.resolution(),
        pendingProps: analysisPropsRef.current.pending,
        renderBlocked: state.renderBlocked,
        readVisibleRange: includeVisibleRange
          ? () => ({ from: sharedViewport.startTime.value, to: sharedViewport.endTime.value })
          : undefined,
      });
    });
    return () => chartApi.setAnalysisContextReader(undefined);
  }, [analysisCore, chartApi, isWidgetDisposed, sharedViewport]);
  const useStaticNativeRenderProjection = shouldUseNativeStaticRenderProjectionForTransition({
    dataLoadRenderBlocked,
    holdingSnapshot: shouldHoldNativeRenderSnapshot,
    viewportGestureActive: nativeViewportGestureActive,
  });
  const staticNativeRenderProjection = useStaticNativeRenderProjection ? nativeRenderProjection : null;
  // Shared, not React state: revealing the button and dismissing it 2.5s later
  // used to re-render the whole chart and, because visibility was a control-zone
  // dependency, rebuild every gesture with it.
  const nativeResetViewButtonVisible = useSharedValue(false);
  const setNativeResetViewButtonVisible = useCallback(
    (visible: boolean) => {
      nativeResetViewButtonVisible.value = visible;
    },
    [nativeResetViewButtonVisible],
  );
  const [nativeContextMenu, setNativeContextMenu] = useState<NativeCrosshairContextMenuState | null>(null);
  const nativeResetViewButtonTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The callback can arrive as a prop or through the imperative widget contract.
  // Both must feed one source, or gesture gating reads a different value than the
  // handler and the "+" menu never opens.
  const [imperativeContextMenu, setImperativeContextMenu] = useState<ContextMenuCallback | null>(null);
  const activeContextMenu = imperativeContextMenu ?? onContextMenu ?? null;
  const hasNativeContextMenu = Boolean(activeContextMenu) || Boolean(renderContextMenu);
  const contextMenuViewportWidth = frame?.dimensions.width;
  const contextMenuViewportHeight = frame?.dimensions.height;
  const closeNativeContextMenu = useCallback(
    (options?: ContextMenuCloseOptions) => {
      setNativeContextMenu((current) => {
        if (current?.content) onContextMenuClose?.();
        return null;
      });
      if (!options?.retainCrosshair) crosshair.visible.value = false;
    },
    [crosshair, onContextMenuClose],
  );
  const handleNativeContextMenuTap = useCallback(
    (time: number, price: number, anchorX: number, anchorY: number) => {
      const hostMenu = resolveNativeContextMenuRenderResult(
        renderContextMenu?.({
          anchorX,
          anchorY,
          close: closeNativeContextMenu,
          price,
          unixTime: time,
          viewportHeight: contextMenuViewportHeight,
          viewportWidth: contextMenuViewportWidth,
        }),
      );
      if (hostMenu) {
        setNativeContextMenu({
          anchorX,
          anchorY,
          content: hostMenu.content,
          contentHeight: hostMenu.height,
          contentWidth: hostMenu.width,
          items: [],
        });
        return;
      }
      const items = activeContextMenu?.(time, price) ?? [];
      setNativeContextMenu(items.length > 0 ? { anchorX, anchorY, items } : null);
    },
    [activeContextMenu, closeNativeContextMenu, contextMenuViewportHeight, contextMenuViewportWidth, renderContextMenu],
  );
  useEffect(() => {
    // An order line's menu does not depend on the chart's menu callbacks.
    if (!activeContextMenu && !renderContextMenu) {
      setNativeContextMenu((current) => (current?.orderLineId ? current : null));
    }
  }, [activeContextMenu, renderContextMenu]);
  const clearNativeResetViewButtonTimer = useCallback(() => {
    if (nativeResetViewButtonTimerRef.current) {
      clearTimeout(nativeResetViewButtonTimerRef.current);
      nativeResetViewButtonTimerRef.current = null;
    }
  }, []);
  const hideNativeResetViewButton = useCallback(() => {
    clearNativeResetViewButtonTimer();
    setNativeResetViewButtonVisible(false);
  }, [clearNativeResetViewButtonTimer, setNativeResetViewButtonVisible]);
  const showNativeResetViewButton = useCallback(() => {
    clearNativeResetViewButtonTimer();
    setNativeResetViewButtonVisible(true);
    nativeResetViewButtonTimerRef.current = setTimeout(() => {
      setNativeResetViewButtonVisible(false);
      nativeResetViewButtonTimerRef.current = null;
    }, NATIVE_RESET_VIEW_DISMISS_MS);
  }, [clearNativeResetViewButtonTimer, setNativeResetViewButtonVisible]);

  useEffect(
    () => () => {
      clearNativeResetViewButtonTimer();
    },
    [clearNativeResetViewButtonTimer],
  );

  useEffect(() => {
    if (hasDataViewport) return;
    clearNativeResetViewButtonTimer();
    setNativeResetViewButtonVisible(false);
  }, [clearNativeResetViewButtonTimer, hasDataViewport, setNativeResetViewButtonVisible]);

  const [nativeObjectTreeOpen, setNativeObjectTreeOpen] = useState(false);
  const openNativeObjectTree = useCallback(() => setNativeObjectTreeOpen(true), []);
  const handleUserDrawingsViewOnlyChange = useCallback((viewOnly: boolean) => {
    setUserDrawingsViewOnly(viewOnly);
    setNativeObjectTreeOpen(false);
    setNativeOpenDrawingCategoryId(null);
  }, []);

  const {
    beginNativeUserDrawingEditDragAtPoint,
    dispatchNativeUserDrawingObjectTreeAction,
    dispatchNativeUserDrawingSelectedAction,
    endNativeUserDrawingEditDrag,
    getNativeUserDrawingState,
    handleNativeUserDrawingInput,
    othersUserDrawingDrafts,
    ownUserDrawingState,
    redoNativeUserDrawingCommand,
    replaceNativeUserDrawingState,
    selectNativeUserDrawingAtPoint,
    selectNativeUserDrawingTool,
    setNativeUserDrawingStateFromHost,
    startNativeSharedSession,
    undoNativeUserDrawingCommand,
    updateNativeUserDrawingEditDrag,
    userDrawingCommandAvailability,
    userDrawingEditDragActive: nativeUserDrawingEditDragActive,
    userDrawingRecentToolsByCategory,
    userDrawingState: nativeUserDrawingState,
  } = useNativeUserDrawingRuntime({
    initialUserDrawingState: userDrawingState,
    market: getSourceMarketSymbol(symbol, sourceIdentity) ?? normalizeMarketSymbol(symbol),
    onOwnUserDrawingsChange: markNativeLayoutDirtyIfReady,
    onViewOnlyChange: handleUserDrawingsViewOnlyChange,
    onUserDrawingCommand: handleNativeUserDrawingCommandForLayout,
    onUserDrawingObjectTreeOpen: openNativeObjectTree,
    onUserDrawingStateChange,
    sharedIndicators: nativeSharedIndicators,
    onOwnIndicators: setNativeOwnIndicators,
  });
  const startSharedSessionRef = useRef(startNativeSharedSession);
  startSharedSessionRef.current = startNativeSharedSession;
  const userDrawingStateAccessRef = useRef({ get: getNativeUserDrawingState, set: setNativeUserDrawingStateFromHost });
  userDrawingStateAccessRef.current = { get: getNativeUserDrawingState, set: setNativeUserDrawingStateFromHost };
  const { applyLayoutDrawings, layoutDrawings: nativeLayoutDrawings } = useNativeMarketDrawings({
    replaceUserDrawingState: replaceNativeUserDrawingState,
    symbol,
    userDrawingState: ownUserDrawingState,
  });
  const nativeObjectTreeModel = useMemo(
    () =>
      resolveUserDrawingObjectTreeModel(nativeUserDrawingState, {
        paneIds: nativeIndicatorPaneLayout?.panes.flatMap(({ id, type }) => (type === 'indicator' ? id : [])),
      }),
    [nativeIndicatorPaneLayout, nativeUserDrawingState],
  );
  const nativeUserDrawingDrawings = nativeUserDrawingState.drawings;
  const nativeUserDrawingSelection = nativeUserDrawingState.selection;
  const nativeUserDrawingDraft = nativeUserDrawingState.draft;
  const nativeUserDrawingMeasure = nativeUserDrawingState.measure;
  const nativeUserDrawingTextEdit = nativeUserDrawingState.textEdit;
  const nativeUserDrawingDefaultStylesByKind = nativeUserDrawingState.defaultStylesByKind;
  const applyNativeLayoutSettings = useCallback(
    async (savedSettings: ChartSettings, { coldLaunch = false }: NativeLayoutApplyContext = {}) => {
      const settings = nameLayoutPanes(savedSettings, getIndicatorById);
      // The native chart is a controlled component: `symbol` is owned by the
      // host, so a layout restores everything except which market to show.
      // Honouring the saved symbol would push a market from whenever the layout
      // was saved back into the host — usually from another exchange — and the
      // host then corrects itself while the chart stays on a symbol its account
      // cannot resolve, which reads as a chart that never loads.
      const nextSymbol = propSymbol || symbol;
      if (nextSymbol && nextSymbol !== chartApi.symbol()) {
        chartApi.setSymbol(nextSymbol);
      }

      if (settings.interval && settings.interval !== chartApi.resolution()) {
        setNativeDisplayedInterval(settings.interval);
        chartApi.setResolution(settings.interval);
      }

      // In a shared session the chart keeps showing the room's. The layout's come back at its end.
      const session = sharedSessionRef.current;
      if (session?.sharesIndicators) {
        session.replaceOwnIndicators(settings.indicators ?? []);
        setNativeOwnIndicators(session.ownIndicators);
      } else await chartApi.indicatorReporter.runAsOne(async () => {
        for (const study of chartApi.getAllStudies()) {
          chartApi.removeStudy(study.id);
        }
        const savedIndicators = settings.indicators ?? [];
        indicatorManager?.setLoadedLayout(savedIndicators, settings.unreadPanes !== undefined);
        for (const indicator of assignIndicatorPanes(savedIndicators, getIndicatorById)) {
          const builtinIndicator = getIndicatorById(indicator.builtinId);
          if (!builtinIndicator) continue;
          const studyApi = await chartApi.createStudy(
            builtinIndicator.id,
            builtinIndicator.overlay,
            false,
            resolveSavedIndicatorInputs(builtinIndicator, indicator.inputs ?? {}),
            {},
            { displayName: indicator.name, indicatorId: indicator.id, paneId: indicator.paneId },
          );
          if (indicator.isVisible === false && studyApi) {
            chartApi.toggleStudyVisibility(studyApi.getId());
          }
        }
      });

      setNativeUnreadPanes(settings.unreadPanes);
      const layoutDrawingState = applyLayoutDrawings(settings, nextSymbol);
      chartStore.settings.set({
        ...chartStore.settings.get(),
        autoScale: settings.autoScale ?? true,
        chartProperties: settings.chartProperties,
        preservedTvProperties: settings.preservedTvProperties,
        chartType: settings.chartType || 'candle',
        indicators: settings.indicators || [],
        unreadPanes: settings.unreadPanes,
        interval: settings.interval || interval,
        showIndicatorOutputAxisLabels: settings.showIndicatorOutputAxisLabels,
        showVolume: settings.showVolume,
        symbol: nextSymbol,
        userDrawingState: layoutDrawingState,
        viewport: settings.viewport,
        volumeHeight: settings.volumeHeight,
      });
      const restoreViewport =
        settings.viewport && shouldRestoreNativeLayoutViewport({ layoutSymbol: settings.symbol, symbol: nextSymbol });
      if (restoreViewport) {
        applyNativeViewport(settings.viewport, {
          // A cold launch opens on the newest candle at the saved zoom; the saved
          // window is hours stale by then (AGT-104, AGT-148). A layout picked later
          // restores where it was left.
          centreNewestBar: coldLaunch ? { interval: settings.interval || interval } : undefined,
          windowInterval: settings.interval || interval,
          // The store has not applied the layout's own auto-scale yet, so the
          // restore has to carry it rather than read the previous chart's.
          autoScaleEnabled: settings.autoScale !== false,
          fitPriceToBars: true,
        });
      }
    },
    [applyLayoutDrawings, applyNativeViewport, chartApi, chartStore, indicatorManager, interval, propSymbol, symbol],
  );
  // Writes go straight to the store; the store listener above pushes the value
  // into effectiveRenderOptions, so the sheet does not touch rendering itself.
  const nativeChartSettingsContext = useMemo<ChartSettingsControlContext>(
    () => ({
      getSettings: () => chartStore.settings.get(),
      setSetting: (key, value) => setMapStoreKey(chartStore.settings, key, value),
      setChartProperties: (properties) => chartStore.settings.setKey('chartProperties', properties),
      markLayoutDirty: markNativeLayoutDirtyIfReady,
    }),
    [chartStore, markNativeLayoutDirtyIfReady],
  );

  const nativeLayoutSettings = useMemo(
    () =>
      createNativeChartLayoutSettings({
        autoScale: nativeAutoScaleEnabled,
        chartProperties: nativeChartProperties,
        preservedTvProperties: nativePreservedTvProperties,
        chartType: 'candle',
        indicators: [...(nativeOwnIndicators ?? indicatorManager?.getLayoutIndicators() ?? [])],
        interval: interval as ResolutionString,
        showIndicatorOutputAxisLabels: nativeShowIndicatorOutputAxisLabels,
        showVolume: nativeShowVolume,
        symbol,
        ...nativeLayoutDrawings,
        unreadPanes: nativeUnreadPanes,
        viewport: hasDataViewport ? viewport : undefined,
        // The native renderer sizes the volume pane from VOLUME_HEIGHT_RATIO, so
        // persisting anything else would save a height that is never drawn.
        volumeHeight: VOLUME_HEIGHT_RATIO,
      }),
    // Every input, or a save quietly persists a stale snapshot.
    [
      hasDataViewport,
      indicatorManager,
      interval,
      nativeAutoScaleEnabled,
      nativeChartProperties,
      nativeIndicatorsRevision,
      nativeLayoutDrawings,
      nativeOwnIndicators,
      nativePreservedTvProperties,
      nativeShowIndicatorOutputAxisLabels,
      nativeShowVolume,
      nativeUnreadPanes,
      symbol,
      viewport,
    ],
  );
  const {
    deleteNativeLayout,
    getNativeLayouts,
    loadNativeLayout,
    markNativeLayoutDirty,
    renameNativeLayout,
    saveNativeLayoutAs,
    saveNativeLayoutNow,
  } = useNativeLayoutPersistence({
    autoSaveDelay: nativeLayoutPersistence.autoSaveDelay,
    chartStore,
    currentLayoutStorage: nativeLayoutPersistence.currentLayoutStorage,
    currentLayoutStorageKey: nativeLayoutPersistence.currentLayoutStorageKey,
    currentSettings: nativeLayoutSettings,
    onApplyLayout: applyNativeLayoutSettings,
    readyToCreateDefaultLayout: hasDataViewport,
    saveLoadAdapter: nativeLayoutPersistence.saveLoadAdapter,
  });
  useEffect(() => {
    nativeLayoutDirtyRef.current = markNativeLayoutDirty;
    return () => {
      if (nativeLayoutDirtyRef.current === markNativeLayoutDirty) {
        nativeLayoutDirtyRef.current = () => undefined;
      }
    };
  }, [markNativeLayoutDirty]);
  const nativeLayoutSelectorEnabled = nativeLayoutPersistence.saveLoadAdapter !== null;
  const [nativeLayoutSelectorOpen, setNativeLayoutSelectorOpen] = useState(false);
  const [nativeLayoutSelectorLayouts, setNativeLayoutSelectorLayouts] = useState<LayoutMetadata[]>([]);
  const [nativeLayoutSelectorLoading, setNativeLayoutSelectorLoading] = useState(false);
  const [nativeLayoutSelectorError, setNativeLayoutSelectorError] = useState<string | null>(null);
  const refreshNativeLayoutSelector = useCallback(async () => {
    if (!nativeLayoutSelectorEnabled) return;
    setNativeLayoutSelectorLoading(true);
    setNativeLayoutSelectorError(null);
    try {
      setNativeLayoutSelectorLayouts(await getNativeLayouts());
    } catch {
      setNativeLayoutSelectorError('Could not load layouts');
    } finally {
      setNativeLayoutSelectorLoading(false);
    }
  }, [getNativeLayouts, nativeLayoutSelectorEnabled]);
  useEffect(() => {
    if (!nativeLayoutSelectorOpen) return;
    void refreshNativeLayoutSelector();
  }, [nativeLayoutSelectorOpen, refreshNativeLayoutSelector]);
  useEffect(() => {
    if (!nativeLayoutSelectorEnabled) {
      setNativeLayoutSelectorOpen(false);
      setNativeLayoutSelectorLayouts([]);
    }
  }, [nativeLayoutSelectorEnabled]);
  const openNativeLayoutSelector = useCallback(() => {
    if (!nativeLayoutSelectorEnabled) return;
    setNativeLayoutSelectorOpen(true);
  }, [nativeLayoutSelectorEnabled]);
  const handleNativeLayoutSelectorLoad = useCallback(
    (layoutId: string | number) => {
      setNativeLayoutSelectorLoading(true);
      setNativeLayoutSelectorError(null);
      void loadNativeLayout(layoutId)
        .then((loaded) => {
          if (loaded) setNativeLayoutSelectorOpen(false);
          else setNativeLayoutSelectorError('Could not save layout');
        })
        .catch(() => {
          setNativeLayoutSelectorError('Could not load layout');
        })
        .finally(() => {
          setNativeLayoutSelectorLoading(false);
        });
    },
    [loadNativeLayout],
  );
  const handleNativeLayoutSelectorSave = useCallback(() => {
    setNativeLayoutSelectorLoading(true);
    setNativeLayoutSelectorError(null);
    void saveNativeLayoutNow()
      .then(refreshNativeLayoutSelector)
      .catch(() => {
        setNativeLayoutSelectorError('Could not save layout');
      })
      .finally(() => {
        setNativeLayoutSelectorLoading(false);
      });
  }, [refreshNativeLayoutSelector, saveNativeLayoutNow]);
  const handleNativeLayoutSelectorSaveAs = useCallback(
    (layoutName: string) => {
      setNativeLayoutSelectorLoading(true);
      setNativeLayoutSelectorError(null);
      void saveNativeLayoutAs(layoutName)
        .then(refreshNativeLayoutSelector)
        .catch(() => {
          setNativeLayoutSelectorError('Could not save layout');
        })
        .finally(() => {
          setNativeLayoutSelectorLoading(false);
        });
    },
    [refreshNativeLayoutSelector, saveNativeLayoutAs],
  );
  const handleNativeLayoutSelectorRename = useCallback(
    (layoutId: string | number, nextName: string) => {
      setNativeLayoutSelectorLoading(true);
      setNativeLayoutSelectorError(null);
      void renameNativeLayout(layoutId, nextName)
        .then(refreshNativeLayoutSelector)
        .catch(() => {
          setNativeLayoutSelectorError('Could not rename layout');
        })
        .finally(() => {
          setNativeLayoutSelectorLoading(false);
        });
    },
    [refreshNativeLayoutSelector, renameNativeLayout],
  );
  const handleNativeLayoutSelectorDelete = useCallback(
    (layoutId: string | number) => {
      setNativeLayoutSelectorLoading(true);
      setNativeLayoutSelectorError(null);
      void deleteNativeLayout(layoutId)
        .then(refreshNativeLayoutSelector)
        .catch(() => {
          setNativeLayoutSelectorError('Could not delete layout');
        })
        .finally(() => {
          setNativeLayoutSelectorLoading(false);
        });
    },
    [deleteNativeLayout, refreshNativeLayoutSelector],
  );
  const [nativeSelectedActionPopoverGroupId, setNativeSelectedActionPopoverGroupId] =
    useState<UserDrawingSelectedActionSurfaceGroupId | null>(null);
  const nativeSelectedDrawingId = nativeUserDrawingState.selection?.drawingId ?? null;
  const nativeUserDrawingCoordinateSpaces = useMemo(
    () =>
      frame && nativeRenderViewport && nativeRenderHasDataViewport
        ? createNativeUserDrawingCoordinateSpaces({ bars: nativeRenderBars, frame, viewport: nativeRenderViewport })
        : null,
    [frame, nativeRenderBars, nativeRenderHasDataViewport, nativeRenderViewport],
  );
  useEffect(() => {
    setNativeSelectedActionPopoverGroupId(null);
  }, [nativeSelectedDrawingId]);
  const handleNativeUserDrawingToolSelect = useCallback(
    (tool: UserDrawingTool) => {
      selectNativeUserDrawingTool(tool);
      setNativeOpenDrawingCategoryId(null);
      setNativeSelectedActionPopoverGroupId(null);
    },
    [selectNativeUserDrawingTool],
  );
  const nativeDrawingInputEnabled = nativeUserDrawingState.activeTool !== 'select';
  const nativeDrawingSelectionEnabled = nativeUserDrawingState.activeTool === 'select' && !userDrawingsViewOnly;
  const reportDrawingFinger = useNativeOwnCursor({
    chartApi,
    crosshair,
    frame: hasDataViewport ? frame : null,
    sharedViewport,
  });
  const handleNativeUserDrawingTap = useCallback(
    (x: number, y: number) => {
      if (!frame || !nativeUserDrawingCoordinateSpaces || !nativeDrawingInputEnabled) return;
      const point = resolveNativeUserDrawingInputPoint({
        bars: nativeRenderBars,
        frame,
        spacesByPaneId: nativeUserDrawingCoordinateSpaces,
        state: nativeUserDrawingState,
        viewport: nativeRenderViewport,
        x,
        y,
      });
      if (!point) return;
      reportDrawingFinger(x, y);
      handleNativeUserDrawingInput(point);
    },
    [
      frame,
      handleNativeUserDrawingInput,
      nativeDrawingInputEnabled,
      nativeRenderBars,
      nativeRenderViewport,
      nativeUserDrawingCoordinateSpaces,
      nativeUserDrawingState,
      reportDrawingFinger,
    ],
  );
  const handleNativeUserDrawingSelectionTap = useCallback(
    (x: number, y: number) => {
      if (!frame || !nativeUserDrawingCoordinateSpaces || !nativeDrawingSelectionEnabled) return;
      const selectionPoint = resolveNativeUserDrawingSelectionPoint({
        bars: nativeRenderBars,
        frame,
        spacesByPaneId: nativeUserDrawingCoordinateSpaces,
        viewport: nativeRenderViewport,
        x,
        y,
      });
      if (!selectionPoint) return;
      selectNativeUserDrawingAtPoint(selectionPoint.point, selectionPoint.spacesByPaneId);
    },
    [
      frame,
      nativeDrawingSelectionEnabled,
      nativeRenderBars,
      nativeRenderViewport,
      nativeUserDrawingCoordinateSpaces,
      selectNativeUserDrawingAtPoint,
    ],
  );
  const nativeDrawingsClaimTapAt = useCallback(
    (x: number, y: number) => {
      if (!frame || !nativeUserDrawingCoordinateSpaces || !nativeDrawingSelectionEnabled) return false;
      const selectionPoint = resolveNativeUserDrawingSelectionPoint({
        bars: nativeRenderBars,
        frame,
        spacesByPaneId: nativeUserDrawingCoordinateSpaces,
        viewport: nativeRenderViewport,
        x,
        y,
      });
      return (
        !!selectionPoint &&
        userDrawingsClaimTapAtPoint(
          nativeUserDrawingState,
          selectionPoint.point,
          selectionPoint.spacesByPaneId,
          { hitTest: NATIVE_USER_DRAWING_SELECTION_HIT_TEST },
        )
      );
    },
    [
      frame,
      nativeDrawingSelectionEnabled,
      nativeRenderBars,
      nativeRenderViewport,
      nativeUserDrawingCoordinateSpaces,
      nativeUserDrawingState,
    ],
  );
  const resolveNativeUserDrawingEditDragPoint = useCallback(
    (x: number, y: number) => {
      if (!frame || !nativeUserDrawingCoordinateSpaces || !nativeDrawingSelectionEnabled) return null;
      return resolveNativeUserDrawingSelectionPoint({
        bars: nativeRenderBars,
        frame,
        spacesByPaneId: nativeUserDrawingCoordinateSpaces,
        viewport: nativeRenderViewport,
        x,
        y,
      });
    },
    [frame, nativeDrawingSelectionEnabled, nativeRenderBars, nativeRenderViewport, nativeUserDrawingCoordinateSpaces],
  );
  const handleNativeUserDrawingEditDragBegin = useCallback(
    (x: number, y: number) => {
      const dragPoint = resolveNativeUserDrawingEditDragPoint(x, y);
      if (!dragPoint) return;
      if (beginNativeUserDrawingEditDragAtPoint(dragPoint.point, dragPoint.spacesByPaneId)) reportDrawingFinger(x, y);
    },
    [beginNativeUserDrawingEditDragAtPoint, reportDrawingFinger, resolveNativeUserDrawingEditDragPoint],
  );
  const handleNativeUserDrawingEditDragMove = useCallback(
    (x: number, y: number) => {
      if (updateNativeUserDrawingEditDrag({ x, y })) reportDrawingFinger(x, y);
    },
    [reportDrawingFinger, updateNativeUserDrawingEditDrag],
  );
  const handleNativeSelectedDrawingAction = useCallback(
    (command: UserDrawingSelectedActionSurfaceCommand) => {
      dispatchNativeUserDrawingSelectedAction(command);
      setNativeSelectedActionPopoverGroupId(null);
    },
    [dispatchNativeUserDrawingSelectedAction],
  );

  const { commitNativeTopBarRuntimeAction } = useNativeTopBarActionRuntime({
    chartApi,
    onLayoutClick: nativeLayoutSelectorEnabled ? openNativeLayoutSelector : undefined,
    onSymbolClick,
    onIndicatorsClick: () => setNativeIndicatorsOpen(true),
    redoUserDrawingCommand: redoNativeUserDrawingCommand,
    undoUserDrawingCommand: undoNativeUserDrawingCommand,
  });
  const handleNativeIndicatorSelect = useCallback(
    (indicator: BuiltinIndicator) => {
      const displayName = getIndicatorInstanceName(indicator.id);
      void chartApi.createStudy(indicator.id, indicator.overlay, false, {}, {}, { displayName });
    },
    [chartApi],
  );
  const handleNativeTopBarAction = useCallback(
    (action: Parameters<typeof commitNativeTopBarRuntimeAction>[0]) => {
      if (action.type === 'timeframe' && action.interval) {
        setNativeDisplayedInterval(action.interval);
      }
      commitNativeTopBarRuntimeAction(action);
    },
    [commitNativeTopBarRuntimeAction],
  );
  const handleNativeOverlayAction = useCallback(
    (command: unknown) => {
      const overlayCommand = command as NativeChartSettingsActionCommand | NativeLegendActionCommand | null;
      if (!overlayCommand) return;
      if (!('indicatorId' in overlayCommand) || typeof overlayCommand.indicatorId !== 'string') return;
      if (overlayCommand.type === 'toggleIndicator') handleNativeToggleIndicator(overlayCommand.indicatorId);
      if (overlayCommand.type === 'removeIndicator') handleNativeRemoveIndicator(overlayCommand.indicatorId);
    },
    [handleNativeRemoveIndicator, handleNativeToggleIndicator],
  );

  const {
    clearNativeBracketDrag,
    beginBracketMove,
    commitBracketMove,
    beginOrderMove,
    commitOrderMove,
    commitTradeLineAction,
    bracketScale,
    holdBracketScale,
    lineSnapshot,
    readSettledLineSnapshot,
    syncNativeOemsDragStateForSnapshot,
  } = useNativeOemsLineRuntime({
    bracketDragInteractionState,
    chartApi,
    forceUpdate,
    liveTail: nativeLiveTail,
    onOemsActionFailed,
    orderDragState,
    pricePrecision: nativePricePrecision,
    symbol,
  });
  nativeScaleGrabberHeldRef.current = () => Boolean(bracketScale.view?.drag.value);
  const latestNativeMenuLinesRef = useRef([...lineSnapshot.orderLines, ...lineSnapshot.positionLines]);
  latestNativeMenuLinesRef.current = [...lineSnapshot.orderLines, ...lineSnapshot.positionLines];
  const findNativeContextMenuLine = useCallback(
    (objectId: string) => latestNativeMenuLinesRef.current.find(
      (line) => ('closeable' in line ? getPositionObjectId(line) : getOrderObjectId(line)) === objectId,
    ),
    [],
  );
  const handleNativeOrderLineContextMenu = useCallback(
    (objectId: string, anchorX: number, anchorY: number) => {
      const line = findNativeContextMenuLine(objectId);
      if (!line || !hasOrderLineContextMenu(line)) return;
      const items = buildOrderLineContextMenuItems(line, { anchorX, anchorY }, () => findNativeContextMenuLine(objectId));
      const isPosition = 'closeable' in line;
      setNativeSelectedTradeLine({ objectType: isPosition ? 'position' : 'order', objectId });
      setNativeContextMenu({
        accessibilityLabel: isPosition ? POSITION_LINE_CONTEXT_MENU_LABEL : ORDER_LINE_CONTEXT_MENU_LABEL,
        anchorX,
        anchorY,
        items,
        orderLineId: objectId,
      });
      if (!isPosition) onOrderLineContextMenuOpen?.(objectId);
    },
    [findNativeContextMenuLine, onOrderLineContextMenuOpen],
  );
  // An order that filled or went pending under its open menu takes the menu with it.
  useEffect(() => {
    const orderLineId = nativeContextMenu?.orderLineId;
    if (orderLineId && !hasOrderLineContextMenu(findNativeContextMenuLine(orderLineId))) setNativeContextMenu(null);
  }, [findNativeContextMenuLine, lineSnapshot.orderLines, lineSnapshot.positionLines, nativeContextMenu?.orderLineId]);

  useEffect(() => {
    if (!nativeSelectedTradeLine) return;
    const stillPresent =
      nativeSelectedTradeLine.objectType === 'order'
        ? lineSnapshot.orderLines.some((line) => getOrderObjectId(line) === nativeSelectedTradeLine.objectId)
        : lineSnapshot.positionLines.some((line) => getPositionObjectId(line) === nativeSelectedTradeLine.objectId);
    if (!stillPresent) {
      setNativeSelectedTradeLine(null);
    }
  }, [lineSnapshot.orderLines, lineSnapshot.positionLines, nativeSelectedTradeLine]);

  const nativeClockOffsetMs = useNativeClockOffset(clockOffsetMs);
  const {
    axisFont,
    backgroundColor,
    buildTradeLineGeometry,
    chromeTheme,
    gridColor,
    growTradeLineDragPriceLabelWidth,
    leftToolRailLayout: drawingToolRailLayout,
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
    tradeLineGeometries,
    visibleBars,
    volumeHeight,
  } = useNativeSkiaRenderModel({
    bars: nativeRenderBars,
    clockOffsetMs: nativeClockOffsetMs,
    frame,
    interval: nativeRenderInterval,
    indicatorsEnabled: true,
    indicatorPaneInfo: nativeIndicatorPaneInfo,
    indicatorPlots: nativeIndicatorPlots,
    layoutName: nativeCurrentLayout.layoutName,
    layoutSelectorEnabled: nativeLayoutSelectorEnabled,
    symbolEnabled: onSymbolClick !== undefined,
    leftToolRailCollapsed,
    liveMarket: nativeRenderLiveMarket,
    liveTail: nativeLiveTail,
    lineSnapshot,
    marginsBottom: margins.bottom,
    options,
    priceAxisTagHeight: PRICE_AXIS_TAG_HEIGHT,
    priceLines: nativeRenderPriceLines,
    pricePrecision: nativePricePrecision,
    projection: nativeRenderProjection,
    selectedTradeLine: nativeSelectedTradeLine,
    showTopBar,
    supportedResolutions,
    symbol,
    topBarInterval: nativeDisplayedInterval,
    topBarDefaultVisibleValues: nativeTopBarTimeframeValues,
    topBarHeight: STATIC_TOP_BAR_HEIGHT,
    tradeAxisTagHeight: TRADE_AXIS_TAG_HEIGHT,
    userDrawingActiveTool: nativeUserDrawingState.activeTool,
    userDrawingCommandAvailability,
    userDrawingRecentToolsByCategory,
    volumeHeightRatio: VOLUME_HEIGHT_RATIO,
  });
  // Without its rail a viewer's chart has no toggle to hit either.
  const leftToolRailLayout = userDrawingsViewOnly ? null : drawingToolRailLayout;
  useLayoutEffect(() => {
    nativeLiveTailCommitRef.current = {
      drawingLive:
        !staticNativeRenderProjection &&
        !shouldHoldNativeRenderSnapshot &&
        nativeRenderHasDataViewport &&
        !hasPendingRestorePriceFit(),
      fittedRange: getNativeLiveTailFittedRange(nativeRenderBars, nativeRenderProjection?.viewport),
      markerOnLastBar: hasNativeMarkerOnLastBar(nativeIndicatorPlots, nativeRenderBars.length - 1),
      lastTradeMatch: nativeLastTradeLine?.nativeLive,
      market: nativeRenderLiveMarket,
      time: nativeRenderBars[nativeRenderBars.length - 1]?.time,
    };
    nativeLiveTail.flushDeferred(nativeLiveTailCommitRef.current);
    nativeIndicatorTailCommitRef.current = {
      bars: nativeRenderBars,
      drawingLive: nativeLiveTailCommitRef.current.drawingLive,
      market: nativeRenderLiveMarket,
      indicatorPaneInfo: nativeIndicatorPaneInfo,
      panes: frame?.panes ?? [],
      plotsByKey: nativeIndicatorPlotsByKey,
      priceAxisTagSources,
    };
    nativeSharedPriceAxisTagSourcesRef.current = sharedPriceAxisTagSources;
    // The readout layer registers while it renders; when it is not mounted, nothing may
    // stand in for it, and nothing it published may outlive it.
    const readoutLayerMounted =
      Boolean(!resizeLayoutFrozen && frame && nativeRenderProjection) &&
      nativeRenderHasDataViewport &&
      options.showIndicatorOutputAxisLabels !== false;
    if (!readoutLayerMounted && nativeIndicatorOutputLabelRegistryRef.current) {
      nativeIndicatorOutputLabelRegistryRef.current = null;
      nativeIndicatorOutputLabels.value = null;
    }
  });
  // Grow-only within a market. A new market or tick size first measures the viewport
  // still on screen, often the previous market's, so the width follows the
  // measurement until that viewport is replaced.
  const nativePriceAxisMarketKey = `${nativeRenderSnapshot.barsContext?.symbol ?? ''}|${nativePricePrecision}`;
  const nativePriceAxisViewport = nativeRenderProjection?.viewport ?? null;
  useLayoutEffect(() => {
    const nextWidth = Math.ceil(measuredPriceAxisWidth);
    if (!Number.isFinite(nextWidth)) return;
    const current = grownNativePriceAxisWidth;
    const fittedWidth = Math.max(createNativeInitialPriceAxisWidth(), nextWidth);
    if (current?.marketKey !== nativePriceAxisMarketKey) {
      setGrownNativePriceAxisWidth({
        marketKey: nativePriceAxisMarketKey,
        settlingViewport: nativePriceAxisViewport,
        width: fittedWidth,
      });
    } else if (current.settlingViewport !== null) {
      const settlingViewport = current.settlingViewport === nativePriceAxisViewport ? nativePriceAxisViewport : null;
      if (settlingViewport !== current.settlingViewport || fittedWidth !== current.width) {
        setGrownNativePriceAxisWidth({ ...current, settlingViewport, width: fittedWidth });
      }
    } else if (nextWidth > current.width) {
      setGrownNativePriceAxisWidth({ ...current, width: nextWidth });
    }
  }, [
    createNativeInitialPriceAxisWidth,
    grownNativePriceAxisWidth,
    measuredPriceAxisWidth,
    nativePriceAxisMarketKey,
    nativePriceAxisViewport,
  ]);

  const nativeSkiaBridge = useNativeSkiaSharedValueBridge({
    bracketDragState: bracketDragInteractionState,
    frame,
    hasDataViewport: nativeRenderHasDataViewport,
    liveLastTrade: nativeLiveTail.lastTrade,
    orderDragState,
    orderDragZones,
    priceAxisTagHeight: PRICE_AXIS_TAG_HEIGHT,
    priceAxisTagSources,
    sharedPriceAxisTagSources,
    sharedViewport,
    staticProjection: staticNativeRenderProjection,
    syncNativeOemsDragStateForSnapshot,
    tradeLineActionZones,
    tradeLineGeometries,
    tradeLineRows,
  });
  const {
    resolvedPriceAxisTags,
    tradeLabelLayout,
    staticTradeLabelLayout,
    drawnTradeLabelLayoutRevision,
    syncInteractionGeometry,
  } = nativeSkiaBridge;
  const previousTradeLineSceneRef = useRef<NativeTradeLineScene | null>(null);
  const buildTradeLineScene = useCallback(
    (
      geometries: readonly NativeTradeLineGeometry[],
      orderLines: readonly OrderLineRenderData[],
      positionLines: readonly PositionLineRenderData[],
    ) =>
      buildNativeTradeLineScene({
        geometries,
        getOrderObjectId,
        getPositionObjectId,
        orderLines,
        positionLines,
        priceCharacterWidth: measureNativeSkiaAxisCharacterWidth(tradeAxisFont),
        tradeLabelHeight: TRADE_LABEL_HEIGHT,
      }),
    [tradeAxisFont],
  );
  const tradeLineScene = useMemo(() => {
    const scene = shareNativeTradeLineScene(
      previousTradeLineSceneRef.current,
      buildTradeLineScene(tradeLineGeometries, lineSnapshot.orderLines, lineSnapshot.positionLines),
    );
    previousTradeLineSceneRef.current = scene;
    return scene;
  }, [buildTradeLineScene, lineSnapshot.orderLines, lineSnapshot.positionLines, tradeLineGeometries]);
  // The "+N" axis tag's picker (TEAL-272): the only way to an order whose tag the axis cannot
  // hold. Picking one selects it, which draws its label on top for its own ✕ and drag.
  const latestTradeLineSceneRef = useRef(tradeLineScene);
  latestTradeLineSceneRef.current = tradeLineScene;
  const latestNativePriceLinesRef = useRef(nativePriceLines);
  latestNativePriceLinesRef.current = nativePriceLines;
  const handleNativeTradeAxisTagOverflowTap = useCallback(
    (tagIds: string[], anchorX: number, anchorY: number) => {
      const lines = latestTradeLineSceneRef.current.lines;
      const labelOf = (line: (typeof lines)[number]) =>
        line.body.segments.map((segment) => segment.displayText).filter(Boolean).join(' ');
      const rows: TradeAxisTagPickerRow[] = lines.map((line) => ({
        id: line.tagId, label: labelOf(line), priceText: line.priceLabelText,
      }));
      for (const line of latestNativePriceLinesRef.current) {
        const bracket = line.nativeBracketRef;
        const owner = bracket && lines.find((candidate) =>
          candidate.objectType === bracket.objectType && candidate.objectId === bracket.objectId);
        rows.push({
          id: getNativePriceLineTagId(line.id),
          label: bracket ? `${bracket.bracketType.toUpperCase()}${owner ? ` of ${labelOf(owner)}` : ''}`
            : line.type === 'liquidation' ? 'Liquidation' : 'Price line',
          priceText: line.label.primaryText,
          ownerId: owner?.tagId,
          disabled: !bracket,
        });
      }
      const items = buildTradeAxisTagPickerItems(tagIds, rows, (id) => {
        const line = lines.find((candidate) => candidate.tagId === id);
        if (line) handleNativeSelectTradeLine(line.objectType, line.objectId);
        else {
          const bracket = latestNativePriceLinesRef.current.find((candidate) =>
            getNativePriceLineTagId(candidate.id) === id)?.nativeBracketRef;
          if (bracket) handleNativeSelectTradeLine(bracket.objectType, bracket.objectId);
        }
      });
      if (items.length === 0) return;
      setNativeContextMenu({ accessibilityLabel: TRADE_AXIS_TAG_OVERFLOW_MENU_LABEL, anchorX, anchorY, items });
    },
    [handleNativeSelectTradeLine],
  );
  // Order and position lines reach the canvas only through this shared value, so a
  // line change re-records the lines and nothing else (TEAL-279).
  const tradeLineSceneShared = useSharedValue(tradeLineScene);
  // Compared with what was last written, not keyed on the memo: after a direct write below,
  // a render whose lines went back to the committed ones keeps the memo's old scene, which
  // must still replace the newer one on the canvas.
  const writtenTradeLineSceneRef = useRef(tradeLineScene);
  useLayoutEffect(() => {
    if (writtenTradeLineSceneRef.current === tradeLineScene) return;
    writtenTradeLineSceneRef.current = tradeLineScene;
    tradeLineSceneShared.value = tradeLineScene;
  });
  // A position's PnL and notional move on every price frame. When a line change only rewrites
  // label text (and what a TP/SL drag prices from) and lays out exactly as committed, the scene
  // and zones are written to the same shared values here, without rendering the chart
  // (TEAL-402). A held projection draws the scene from a prop, so it always renders.
  const nativeTradeLineCommitRef = useRef<NativeTradeLineDirectCommit | null>(null);
  // Zones a direct write published; the next commit republishes its own for the same reason.
  const nativeDirectZonesWrittenRef = useRef(false);
  const nativeTradeLinesDirectEligible =
    nativeRenderHasDataViewport && !staticNativeRenderProjection && !staticTradeLabelLayout;
  useLayoutEffect(() => {
    if (nativeDirectZonesWrittenRef.current && nativeRenderHasDataViewport) {
      syncInteractionGeometry(tradeLineGeometries);
    }
    nativeDirectZonesWrittenRef.current = false;
    nativeTradeLineCommitRef.current = nativeTradeLinesDirectEligible
      ? { ...lineSnapshot, geometries: tradeLineGeometries, scene: tradeLineScene }
      : null;
    nativeDirectLinesRef.current = () => {
      const committed = nativeTradeLineCommitRef.current;
      const next = committed && readSettledLineSnapshot();
      const resolved =
        next &&
        resolveNativeTradeLineDirectScene({
          committed,
          next,
          buildGeometry: buildTradeLineGeometry,
          buildScene: buildTradeLineScene,
          getOrderObjectId,
          getPositionObjectId,
        });
      if (!resolved) return false;
      if (resolved === committed) return true;
      const scene = shareNativeTradeLineScene(previousTradeLineSceneRef.current, resolved.scene);
      previousTradeLineSceneRef.current = scene;
      latestTradeLineSceneRef.current = scene;
      nativeTradeLineCommitRef.current = { ...resolved, scene };
      if (scene !== writtenTradeLineSceneRef.current) {
        writtenTradeLineSceneRef.current = scene;
        tradeLineSceneShared.value = scene;
      }
      syncInteractionGeometry(resolved.geometries);
      nativeDirectZonesWrittenRef.current = true;
      return true;
    };
  });
  useLayoutEffect(
    () => () => {
      nativeDirectLinesRef.current = null;
    },
    [],
  );
  // A memoised element, so the memoised canvas is not handed a new child each render.
  const paneDividerTarget = chartPanGestureState.paneDividerTarget;
  const nativePaneDividerOverlay = useMemo(
    () =>
      nativePaneSnapshots.length > 0 && frame ? (
        <NativePaneDividerResizeLayer
          backgroundColor={backgroundColor}
          bands={paneDividerBands}
          paneGeometry={nativePaneGeometrySignature}
          settleFrames={nativePaneDividerSettleFrames}
          settledGeometry={nativePaneDividerPresentationTarget}
          snapshots={nativePaneSnapshots}
          target={paneDividerTarget}
          width={frame.dimensions.width}
        />
      ) : null,
    [
      backgroundColor,
      frame,
      nativePaneDividerPresentationTarget,
      nativePaneDividerSettleFrames,
      nativePaneGeometrySignature,
      nativePaneSnapshots,
      paneDividerBands,
      paneDividerTarget,
    ],
  );
  const nativeCountdownEnabled = useMemo(
    () => nativePriceLines.some((line) => line.countdownToTime !== undefined),
    [nativePriceLines],
  );
  const nativeCountdownNowMs = useNativeCountdownClock(nativeCountdownEnabled);

  const nativeResetViewButtonLayout = useMemo(
    () => (frame ? resolveNativeResetViewButtonLayout(frame) : null),
    [frame],
  );
  const nativeUserDrawingSelectionActionAnchor = useMemo(() => {
    if (!nativeUserDrawingCoordinateSpaces || !nativeUserDrawingSelection) return null;
    return resolveUserDrawingSelectionActionAnchorFromDrawings({
      drawings: nativeUserDrawingDrawings,
      selection: nativeUserDrawingSelection,
      spacesByPaneId: nativeUserDrawingCoordinateSpaces,
    });
  }, [nativeUserDrawingCoordinateSpaces, nativeUserDrawingDrawings, nativeUserDrawingSelection]);
  const nativeSelectionActionLeftInset = leftToolRailLayout?.collapsed
    ? 16
    : (leftToolRailLayout?.railRect.width ?? 0) + 8;
  const nativeSelectionActionTopInset = showTopBar ? STATIC_TOP_BAR_HEIGHT + 8 : 8;
  const nativeUserDrawingSelectionActionOverlayModel = useMemo(
    () =>
      frame
        ? resolveNativeSelectedDrawingActionOverlayModel({
            activeBackgroundColor: chromeTheme.activeBackgroundColor,
            activeTextColor: options.upColor,
            anchor: nativeUserDrawingSelectionActionAnchor,
            backgroundColor: chromeTheme.popoverBackgroundColor,
            bottomInset: 8,
            gridColor: chromeTheme.borderColor,
            leftInset: nativeSelectionActionLeftInset,
            mutedTextColor: chromeTheme.mutedTextColor,
            onAction: handleNativeSelectedDrawingAction,
            onPopoverGroupChange: setNativeSelectedActionPopoverGroupId,
            openPopoverGroupId: nativeSelectedActionPopoverGroupId,
            rightInset: 8,
            textColor: chromeTheme.textColor,
            topInset: nativeSelectionActionTopInset,
            userDrawingDefaultStylesByKind: nativeUserDrawingDefaultStylesByKind,
            userDrawingDraft: nativeUserDrawingDraft,
            userDrawingDrawings: nativeUserDrawingDrawings,
            userDrawingSelection: nativeUserDrawingSelection,
            userDrawingTextEdit: nativeUserDrawingTextEdit,
            viewportHeight: frame.dimensions.height,
            viewportWidth: frame.dimensions.width,
          })
        : null,
    [
      chromeTheme.activeBackgroundColor,
      chromeTheme.borderColor,
      chromeTheme.mutedTextColor,
      chromeTheme.popoverBackgroundColor,
      chromeTheme.textColor,
      frame,
      handleNativeSelectedDrawingAction,
      nativeSelectedActionPopoverGroupId,
      nativeSelectionActionLeftInset,
      nativeSelectionActionTopInset,
      nativeUserDrawingDefaultStylesByKind,
      nativeUserDrawingDraft,
      nativeUserDrawingDrawings,
      nativeUserDrawingSelection,
      nativeUserDrawingSelectionActionAnchor,
      nativeUserDrawingTextEdit,
      options.upColor,
    ],
  );
  // Hidden for the drag, so its buttons stop taking taps and stop suppressing
  // gestures underneath where they used to be.
  const nativeUserDrawingSelectionActionTargets = useMemo(
    () =>
      nativeUserDrawingEditDragActive
        ? []
        : resolveNativeSelectedDrawingActionHitTargets(nativeUserDrawingSelectionActionOverlayModel),
    [nativeUserDrawingEditDragActive, nativeUserDrawingSelectionActionOverlayModel],
  );
  const nativeUserDrawingEditDragZones = useMemo(
    () =>
      nativeDrawingSelectionEnabled
        ? resolveNativeUserDrawingEditDragZones({
            anchor: nativeUserDrawingSelectionActionAnchor,
            drawings: nativeUserDrawingDrawings,
            selection: nativeUserDrawingSelection,
            spacesByPaneId: nativeUserDrawingCoordinateSpaces,
          })
        : [],
    [
      nativeDrawingSelectionEnabled,
      nativeUserDrawingCoordinateSpaces,
      nativeUserDrawingDrawings,
      nativeUserDrawingSelection,
      nativeUserDrawingSelectionActionAnchor,
    ],
  );
  const nativeGestureControlZones = useMemo<readonly NativeGestureControlZone[]>(() => {
    const zones: NativeGestureControlZone[] = [];
    if (frame && topBarLayout) {
      zones.push({
        x1: 0,
        x2: frame.dimensions.width,
        y1: 0,
        y2: topBarLayout.height,
      });
    }

    if (leftToolRailLayout) {
      const toggleHitRect = resolveNativeLeftToolRailToggleHitRect(leftToolRailLayout);
      if (leftToolRailLayout.collapsed) {
        // Collapsed, the toggle is the only thing here that can be pressed.
        // Reserving the rail's whole column anyway made a full-height strip
        // down the left edge fail the chart pan, so the drag fell through to
        // whatever contains the chart instead of panning it.
        if (toggleHitRect) {
          zones.push({
            x1: toggleHitRect.x,
            x2: toggleHitRect.x + toggleHitRect.width,
            y1: toggleHitRect.y,
            y2: toggleHitRect.y + toggleHitRect.height,
          });
        }
      } else {
        const drawerWidth = nativeOpenDrawingCategoryId ? NATIVE_LEFT_TOOL_RAIL_DRAWER_WIDTH : 0;
        zones.push({
          x1: leftToolRailLayout.x,
          x2: Math.max(
            leftToolRailLayout.x + leftToolRailLayout.width + drawerWidth,
            toggleHitRect ? toggleHitRect.x + toggleHitRect.width : 0,
          ),
          y1: leftToolRailLayout.y,
          y2: leftToolRailLayout.y + leftToolRailLayout.height,
        });
      }
    }

    if (nativeUserDrawingSelectionActionOverlayModel) {
      zones.push({
        x1: nativeUserDrawingSelectionActionOverlayModel.position.left,
        x2:
          nativeUserDrawingSelectionActionOverlayModel.position.left +
          nativeUserDrawingSelectionActionOverlayModel.surfaceWidth,
        y1: nativeUserDrawingSelectionActionOverlayModel.position.top,
        y2:
          nativeUserDrawingSelectionActionOverlayModel.position.top +
          nativeUserDrawingSelectionActionOverlayModel.surfaceHeight,
      });
    }

    zones.push(...nativeLegendActionTargets);
    zones.push(...nativeChartSettingsActionTargets);
    zones.push(...nativeAnalysisControlZones);

    return zones;
  }, [
    frame,
    leftToolRailLayout,
    nativeChartSettingsActionTargets,
    nativeLegendActionTargets,
    nativeOpenDrawingCategoryId,
    nativeUserDrawingSelectionActionOverlayModel,
    topBarLayout,
    nativeAnalysisControlZones,
  ]);
  const nativeOverlayActionTargets = useMemo(() => [], []);
  // Same outcome as the reset button, different input. The button also hides
  // itself on use; do that here too so a reveal from an earlier tap does not
  // linger over an already-reset chart.
  // Dragging an indicator pane's axis pins that pane's range, the same trade as
  // web: the user has said what they want to see, so auto-scale stops moving it.
  // A new drag on a pane simply overwrites its override on the next update;
  // nothing needs clearing first, and clearing would be the flap.
  const handleNativeIndicatorPaneScaleStart = useCallback(() => {}, []);
  const handleNativeIndicatorPaneScale = useCallback(
    (paneId: string, yMin: number, yMax: number) => {
      indicatorManager?.setIndicatorPaneManualRange(paneId, yMin, yMax);
    },
    [indicatorManager],
  );

  const handleNativePriceAxisResetTap = useCallback(() => {
    if (!hasDataViewport) return;
    resetNativeViewport();
    hideNativeResetViewButton();
  }, [hasDataViewport, hideNativeResetViewButton, resetNativeViewport]);

  // The reset gesture fires only on the visible button; the reveal strip is the canvas tap's.
  const handleNativeResetViewTap = useCallback(() => {
    if (!hasDataViewport) return;
    resetNativeViewport();
    hideNativeResetViewButton();
  }, [hasDataViewport, hideNativeResetViewButton, resetNativeViewport]);

  // The crosshair lands first so a click consumer reads the tapped price, as
  // web's mouse_up does after its crosshair move.
  const [nativePressEvent] = useState(createNativePressEvents);
  const handleNativeCanvasClick = useCallback(
    (time: number, price: number, press: NativeCanvasPress) => {
      chartApi.emitCrossHairMoved({ time, price });
      widgetEmitter.emit('mouse_down');
      widgetEmitter.emit('mouse_up', nativePressEvent(press));
    },
    [chartApi, nativePressEvent, widgetEmitter],
  );
  const handleNativeCrossHairMoved = useCallback(
    (time: number, price: number) => chartApi.emitCrossHairMoved({ time, price }),
    [chartApi],
  );
  useNativeCrossHairEvents({
    crosshair,
    frame: hasDataViewport ? frame : null,
    barSlotGrid: nativeBarSlotGrid,
    onCrossHairMoved: handleNativeCrossHairMoved,
    pricePrecision: nativePricePrecision,
    sharedViewport,
  });

  const [tradeLinesInFront, setTradeLinesInFront] = useState(true);
  // A shared value, so the tap gesture reads the drawn candles without rebuilding per bars change.
  const candleHitBars = useSharedValue<NativeCandleHitBars>({ bars: [], liveMarket: '' });
  useLayoutEffect(() => {
    candleHitBars.value = { bars: visibleBars, liveMarket: nativeRenderLiveMarket };
  }, [candleHitBars, nativeRenderLiveMarket, visibleBars]);
  const { nativeChartGesture } = useNativeChartGestureRuntime({
    tradeLinesInFront,
    onTradeLayerTap: setTradeLinesInFront,
    candleHitBars,
    liveTail: nativeLiveTail.tail,
    beginNativeViewportInteraction,
    bracketDragActive,
    bracketDragInteractionState,
    cancelNativeViewportInteraction,
    chartAxisPinchGestureState,
    chartPanGestureState,
    clearNativeBracketDrag,
    beginBracketMove,
    commitBracketMove,
    bracketScale,
    holdBracketScale,
    beginOrderMove,
    commitOrderMove,
    commitPanViewport,
    commitTradeLineAction,
    controlZones: nativeGestureControlZones,
    crosshair,
    drawingEditDragZones: nativeUserDrawingEditDragZones,
    drawingInputEnabled: nativeDrawingInputEnabled,
    drawingSelectionEnabled: nativeDrawingSelectionEnabled,
    frame,
    hasContextMenu: hasNativeContextMenu,
    hasDataViewport: hasDataViewport && !nativeAnalysisSelectionActive,
    barSlotGrid: nativeBarSlotGrid,
    leftToolRailLayout,
    orderDragState,
    orderDragZones,
    overlayActionTargets: nativeOverlayActionTargets,
    onDrawingTap: handleNativeUserDrawingTap,
    onIndicatorPaneScale: handleNativeIndicatorPaneScale,
    onIndicatorPaneScaleStart: handleNativeIndicatorPaneScaleStart,
    onPaneHeightsChange: handleNativePaneHeightsChange,
    onTogglePaneMaximize: handleNativeTogglePaneMaximize,
    onPaneDividerResizeStart: handleNativePaneDividerResizeStart,
    onPaneDividerResizeEnd: handleNativePaneDividerResizeEnd,
    paneDividerBands,
    paneRangeOverrides,
    onDrawingEditDragBegin: handleNativeUserDrawingEditDragBegin,
    onDrawingEditDragEnd: endNativeUserDrawingEditDrag,
    onDrawingEditDragMove: handleNativeUserDrawingEditDragMove,
    onDrawingSelectionTap: handleNativeUserDrawingSelectionTap,
    drawingsClaimTapAt: nativeDrawingsClaimTapAt,
    onLeftToolRailToggleTap: toggleLeftToolRailCollapsed,
    onCanvasClick: handleNativeCanvasClick,
    onContextMenuTap: handleNativeContextMenuTap,
    onOrderLineContextMenu: handleNativeOrderLineContextMenu,
    onSelectTradeLine: handleNativeSelectTradeLine,
    onClearTradeLineSelection: handleNativeClearTradeLineSelection,
    onTradeAxisTagOverflowTap: handleNativeTradeAxisTagOverflowTap,
    onOverlayAction: handleNativeOverlayAction,
    onSelectedDrawingAction: handleNativeSelectedDrawingAction,
    onSelectedDrawingActionPopoverGroupChange: setNativeSelectedActionPopoverGroupId,
    onPriceAxisResetTap: handleNativePriceAxisResetTap,
    onResetViewTap: handleNativeResetViewTap,
    onResetViewReveal: showNativeResetViewButton,
    panActive,
    pinchActive,
    pricePrecision: nativePricePrecision,
    priceScaleActive,
    resetViewVisible: nativeResetViewButtonVisible,
    selectedDrawingActionTargets: nativeUserDrawingSelectionActionTargets,
    priceScaleGestureState,
    sharedViewport,
    timeScaleActive,
    timeScaleGestureState,
    tradeLabelHeight: TRADE_LABEL_HEIGHT,
    tradeLineActionZones,
    tradeLineRows,
    tradeLabelLayout,
    drawnTradeLabelLayoutRevision,
    viewportGestureOwner,
  });
  const nativeUserDrawingRenderEntries = useMemo(
    () =>
      resolveUserDrawingRenderEntriesFromSlices({
        draft: nativeUserDrawingDraft,
        drawings: nativeUserDrawingDrawings,
        measure: nativeUserDrawingMeasure,
        selection: nativeUserDrawingSelection,
        options: { othersDrafts: othersUserDrawingDrafts },
      }),
    [
      nativeUserDrawingDraft,
      nativeUserDrawingDrawings,
      nativeUserDrawingMeasure,
      nativeUserDrawingSelection,
      othersUserDrawingDrafts,
    ],
  );
  const nativeUserDrawingDraftAnchors = nativeUserDrawingDraft?.anchors ?? EMPTY_NATIVE_USER_DRAWING_ANCHORS;
  const nativeUserDrawingDraftAnchorColor = nativeUserDrawingDraft?.style.lineColor;
  const nativeCanvasLoading = nativeRenderTransitionPending && nativeRenderBars.length > 0;
  const nativeAnalysisIdentity = analysisRenderBlocked ? null : chartApi.getAnalysisContextIdentity();
  const nativeAnalysisScaleIdentity = JSON.stringify(options);
  const nativeAnalysisContentLeft = frame?.contentLeft;
  const nativeAnalysisContentRight = frame?.contentRight;
  const nativeAnalysisPriceAxisLeft = frame?.priceAxisLeft;
  const nativeAnalysisPlotTop = frame?.mainPane.top;
  const nativeAnalysisPlotHeight = frame?.mainPane.height ?? 0;
  // No viewport ranges here: the overlay reads them when a selection starts (TEAL-447).
  const nativeAnalysisFrame = useMemo<NativeAnalysisSelectionLayout | null>(
    () =>
      nativeAnalysisIdentity &&
      nativeAnalysisContentLeft !== undefined &&
      nativeAnalysisContentRight !== undefined &&
      nativeAnalysisPriceAxisLeft !== undefined &&
      nativeAnalysisPlotTop !== undefined &&
      nativeAnalysisPlotHeight > 0
        ? {
            identity: nativeAnalysisIdentity,
            scaleIdentity: nativeAnalysisScaleIdentity,
            projectionLeft: nativeAnalysisContentLeft,
            projectionRight: nativeAnalysisContentRight,
            plot: {
              left: nativeAnalysisContentLeft,
              top: nativeAnalysisPlotTop,
              width: nativeAnalysisPriceAxisLeft - nativeAnalysisContentLeft,
              height: nativeAnalysisPlotHeight,
            },
          }
        : null,
    [
      nativeAnalysisContentLeft,
      nativeAnalysisContentRight,
      nativeAnalysisIdentity,
      nativeAnalysisPlotHeight,
      nativeAnalysisPlotTop,
      nativeAnalysisPriceAxisLeft,
      nativeAnalysisScaleIdentity,
    ],
  );
  const nativeLegendLoading = nativeRenderTransitionPending || isLoadingMoreBars;
  // A held snapshot keeps its bars through a same-market reload, so the loader
  // only covers a chart with nothing to draw: first load, or another market's
  // bars cleared away (AGT-127). Failure replaces it with the explicit notice.
  const nativeLoaderPhase = resolveTealchartLoaderPhase({
    failed: loadFailed,
    hasBars: nativeRenderBars.length > 0,
    loading: isLoading,
  });
  // The frozen layout keeps its size either way; only the bitmap is withheld.
  const resizeSnapshotDrawn = resizeSnapshotVisible && resizeSnapshot.symbol === symbol;

  useLayoutEffect(() => {
    if (!resizeFreeze) {
      return;
    }

    if (resizeSnapshotClearTimerRef.current !== null) {
      clearTimeout(resizeSnapshotClearTimerRef.current);
      resizeSnapshotClearTimerRef.current = null;
    }

    if (resizeSnapshotRef.current || !frame || !canvasRef.current) return;

    try {
      const image = canvasRef.current.makeImageSnapshot();
      if (!image) return;
      setResizeSnapshot({
        image,
        symbol,
        width: frame.dimensions.width,
        height: frame.dimensions.height,
      });
    } catch {
      setResizeSnapshot(null);
    }
  }, [canvasRef, frame, resizeFreeze, setResizeSnapshot, symbol]);

  useEffect(() => {
    if (resizeFreeze || !resizeSnapshotRef.current || resizeSnapshotClearTimerRef.current !== null) return;

    resizeSnapshotClearTimerRef.current = setTimeout(() => {
      resizeSnapshotClearTimerRef.current = null;
      setResizeSnapshot(null);
    }, RESIZE_SNAPSHOT_RELEASE_HOLD_MS);
  }, [resizeFreeze, setResizeSnapshot]);

  useEffect(() => {
    return () => {
      if (resizeSnapshotClearTimerRef.current !== null) {
        clearTimeout(resizeSnapshotClearTimerRef.current);
      }
      disposeNativeResizeSnapshot(resizeSnapshotRef.current);
      resizeSnapshotRef.current = null;
    };
  }, []);

  const liveChartMounted = !resizeLayoutFrozen && frame && nativeRenderProjection;

  return (
    <View style={[styles.container, { backgroundColor }]} onLayout={onLayout}>
      <NativeAnalysisSelectorOverlay
        ref={nativeAnalysisSelectorRef}
        frame={nativeAnalysisFrame}
        canStart={() =>
          !isWidgetDisposed() &&
          !analysisRenderBlocked &&
          !panActive.value &&
          !pinchActive.value &&
          !priceScaleActive.value &&
          !timeScaleActive.value &&
          !orderDragState.active.value &&
          !bracketDragActive.value &&
          viewportGestureOwner.owner.value === 'none' &&
          !nativeUserDrawingEditDragActive &&
          !nativeUserDrawingDraft &&
          !nativeUserDrawingTextEdit
        }
        onAnalysisRequest={isWidgetDisposed() ? undefined : onAnalysisRequest}
        onActiveChange={setNativeAnalysisSelectionActive}
        onControlZonesChange={setNativeAnalysisControlZones}
        liveViewport={sharedViewport}
        backgroundColor={chromeTheme.popoverBackgroundColor}
        textColor={chromeTheme.textColor}
        borderColor={chromeTheme.borderColor}
      />
      {liveChartMounted ? (
        <View
          pointerEvents={resizeSnapshotDrawn ? 'none' : 'auto'}
          style={styles.liveChartLayer}
        >
          <NativeStableGestureDetector gesture={nativeChartGesture}>
            <NativeChartCanvas
              canvasRef={canvasRef}
              overlay={nativePaneDividerOverlay}
              style={styles.canvas}
              axisFont={axisFont}
              backgroundColor={backgroundColor}
              bars={nativeRenderBars}
              bracketDragState={bracketDragState}
              bracketScale={bracketScale.view}
              crosshair={crosshair}
              extraPriceLines={nativePriceLines}
              frame={frame}
              gridColor={gridColor}
              hasDataViewport={nativeRenderHasDataViewport}
              hasContextMenu={hasNativeContextMenu}
              heldTradeLineScene={staticTradeLabelLayout ? tradeLineScene : null}
              barSlotGrid={nativeBarSlotGrid}
              indicatorPaneInfo={nativeIndicatorPaneInfo}
              indicatorPlots={nativeIndicatorPlots}
              indicatorDrawings={nativeIndicatorDrawings}
              paneRangeOverrides={paneRangeOverrides}
              indicatorTotalBarCount={nativeRenderBars.length}
              liveIndicatorOutputLabelRegistry={nativeIndicatorOutputLabelRegistryRef}
              liveIndicatorOutputLabels={nativeIndicatorOutputLabels}
              liveIndicatorTail={nativeIndicatorTail}
              liveLastTrade={nativeLiveTail.lastTrade}
              liveMarket={nativeRenderLiveMarket}
              liveTail={nativeLiveTail.tail}
              mainPaneRange={nativeRenderMainPaneRange}
              onDragPriceLabelWidth={growTradeLineDragPriceLabelWidth}
              options={options}
              plotOpacity={nativeCanvasLoading ? LOADING_OPACITY : 1}
              orderDragState={orderDragState}
              plotPrimitiveClip={plotPrimitiveClip}
              raisedSeriesClip={raisedSeriesClip}
              pricePrecision={nativePricePrecision}
              nowMs={nativeCountdownNowMs}
              resolvedPriceAxisTags={resolvedPriceAxisTags}
              sharedViewport={sharedViewport}
              smallFont={smallFont}
              staticProjection={staticNativeRenderProjection}
              staticTradeLabelLayout={staticTradeLabelLayout}
              textColor={textColor}
              textFont={textFont}
              tradeAxisFont={tradeAxisFont}
              tradeAxisTagHeight={TRADE_AXIS_TAG_HEIGHT}
              tradeLinesInFront={tradeLinesInFront}
              tradeLabelHeight={TRADE_LABEL_HEIGHT}
              tradeLineScene={tradeLineSceneShared}
              userDrawingDraftAnchorColor={nativeUserDrawingDraftAnchorColor}
              userDrawingDraftAnchors={nativeUserDrawingDraftAnchors}
              userDrawingRenderEntries={nativeUserDrawingRenderEntries}
              visibleBars={visibleBars}
              volumeHeight={volumeHeight}
            />
          </NativeStableGestureDetector>
          {hasDataViewport ? (
            <NativePeerCursorOverlay
              chartApi={chartApi}
              frame={frame}
              outlineColor={backgroundColor}
              sharedViewport={sharedViewport}
            />
          ) : null}
        </View>
      ) : null}
      {frame && nativeLoaderPhase !== 'hidden' ? (
        <View
          pointerEvents="none"
          style={[
            styles.statusOverlay,
            resolveNativeTealchartLoaderRect({
              contentLeft: frame.contentLeft,
              contentRight: frame.contentRight,
              paneTop: frame.mainPane.top,
              paneHeight: frame.mainPane.height,
              leftToolRailRight:
                leftToolRailLayout && !leftToolRailLayout.collapsed
                  ? leftToolRailLayout.railRect.x + leftToolRailLayout.railRect.width
                  : undefined,
            }),
          ]}
        >
          <NativeTealchartLoader
            chromeTheme={chromeTheme}
            errorMessage={nativeLoaderPhase === 'error' ? 'Chart data unavailable' : undefined}
          />
        </View>
      ) : null}
      <Canvas style={[styles.snapshotLayer, !resizeSnapshotDrawn && styles.hiddenSnapshotLayer]} pointerEvents="none">
        {resizeSnapshotDrawn ? (
          <SkiaImage
            fit="fill"
            height={Math.max(propHeight ?? resizeSnapshot.height, 1)}
            image={resizeSnapshot.image}
            width={Math.max(propWidth ?? resizeSnapshot.width, 1)}
            x={0}
            y={0}
          />
        ) : null}
      </Canvas>
      {topBarLayout && (
        <NativeTopBarOverlay
          activeBackgroundColor={chromeTheme.activeBackgroundColor}
          backgroundColor={chromeTheme.topBarBackgroundColor}
          favoriteTimeframeValues={uiPreferences.favoriteTimeframeValues}
          gridColor={chromeTheme.borderColor}
          menuBackgroundColor={chromeTheme.menuBackgroundColor}
          menuTimeframes={nativeTopBarMenuTimeframes}
          mutedTextColor={chromeTheme.mutedTextColor}
          onAction={handleNativeTopBarAction}
          onFavoriteTimeframeToggle={toggleNativeFavoriteTimeframe}
          textColor={chromeTheme.textColor}
          topBarLayout={topBarLayout}
        />
      )}
      {frame && !hideLegend && (
        <NativeChartLegendOverlay
          bars={nativeRenderBars}
          dataLive={dataLive}
          liveMarket={nativeRenderLiveMarket}
          subscribeLivePlots={subscribeNativeIndicatorTail}
          subscribeLiveTail={nativeLiveTail.subscribe}
          plots={nativeIndicatorPlots}
          crosshair={crosshair}
          sharedViewport={sharedViewport}
          backgroundColor={backgroundColor}
          downColor={options.downColor}
          frame={nativeLegendFrame ?? frame}
          gridColor={gridColor}
          activeIndicators={nativeLegendIndicators}
          indicatorPaneInfo={nativeLegendIndicatorPaneInfo}
          interval={nativeRenderInterval}
          isLoading={nativeLegendLoading}
          leftToolRailLayout={leftToolRailLayout}
          mutedTextColor={nativeMutedTextColor}
          onActionTargetsChange={setNativeLegendActionTargets}
          onRemoveIndicator={handleNativeRemoveIndicator}
          onSaveStyle={handleNativeSaveIndicatorStyle}
          styleOverrides={nativeIndicatorStyleOverrides}
          onToggleIndicator={handleNativeToggleIndicator}
          pricePrecision={nativePricePrecision}
          symbol={symbol}
          textColor={textColor}
          upColor={options.upColor}
        />
      )}
      {frame && nativeOpenDrawingCategoryId && leftToolRailLayout && !leftToolRailLayout.collapsed && (
        <NativeDrawingCategoryDismissOverlay
          height={Math.max(0, frame.dimensions.height - (topBarLayout?.height ?? 0))}
          onDismiss={dismissNativeOpenDrawingCategory}
          top={topBarLayout?.height ?? 0}
          width={frame.dimensions.width}
        />
      )}
      {leftToolRailLayout && (
        <NativeLeftToolRailOverlay
          backgroundColor={chromeTheme.leftToolRailBackgroundColor}
          gridColor={chromeTheme.borderColor}
          leftToolRailLayout={leftToolRailLayout}
          mutedTextColor={chromeTheme.mutedTextColor}
          activeBackgroundColor={chromeTheme.activeBackgroundColor}
          activeTextColor={options.upColor}
          openCategoryId={nativeOpenDrawingCategoryId}
          onCategoryOpenChange={setNativeOpenDrawingCategoryId}
          onToolSelect={handleNativeUserDrawingToolSelect}
          onToggleCollapsed={toggleLeftToolRailCollapsed}
          toggleBackgroundColor={chromeTheme.textColor}
        />
      )}
      {frame && nativeUserDrawingSelectionActionAnchor && !nativeUserDrawingEditDragActive && (
        <NativeUserDrawingSelectionActionOverlay
          activeBackgroundColor={chromeTheme.activeBackgroundColor}
          activeTextColor={options.upColor}
          anchor={nativeUserDrawingSelectionActionAnchor}
          backgroundColor={chromeTheme.popoverBackgroundColor}
          bottomInset={8}
          gridColor={chromeTheme.borderColor}
          leftInset={nativeSelectionActionLeftInset}
          mutedTextColor={chromeTheme.mutedTextColor}
          onAction={handleNativeSelectedDrawingAction}
          onPopoverGroupChange={setNativeSelectedActionPopoverGroupId}
          openPopoverGroupId={nativeSelectedActionPopoverGroupId}
          rightInset={8}
          textColor={chromeTheme.textColor}
          topInset={nativeSelectionActionTopInset}
          userDrawingDefaultStylesByKind={nativeUserDrawingDefaultStylesByKind}
          userDrawingDraft={nativeUserDrawingDraft}
          userDrawingDrawings={nativeUserDrawingDrawings}
          userDrawingSelection={nativeUserDrawingSelection}
          userDrawingTextEdit={nativeUserDrawingTextEdit}
          viewportHeight={frame.dimensions.height}
          viewportWidth={frame.dimensions.width}
        />
      )}
      {nativeResetViewButtonLayout && hasDataViewport && (
        <NativeResetViewButtonOverlay layout={nativeResetViewButtonLayout} visible={nativeResetViewButtonVisible} />
      )}
      {frame && nativeContextMenu ? (
        <NativeCrosshairContextMenuOverlay
          backgroundColor={backgroundColor}
          dimensions={frame.dimensions}
          menu={nativeContextMenu}
          onClose={closeNativeContextMenu}
          renderOptions={options}
          textColor={textColor}
        />
      ) : null}
      {!hideSettingsButton && (
        <NativeChartSettingsButton
          backgroundColor={chromeTheme.canvasBackgroundColor}
          axisHeight={frame?.dimensions.margins.bottom ?? 0}
          onLayoutRectChange={handleNativeChartSettingsButtonLayout}
          onPress={() => setNativeChartSettingsOpen(true)}
          textColor={chromeTheme.mutedTextColor}
        />
      )}
      {nativeChartSettingsOpen ? (
        <NativeChartSettingsOverlay
          activeBackgroundColor={chromeTheme.activeBackgroundColor}
          backgroundColor={chromeTheme.modalBackgroundColor}
          context={nativeChartSettingsContext}
          gridColor={chromeTheme.borderColor}
          mutedTextColor={chromeTheme.mutedTextColor}
          onClose={() => setNativeChartSettingsOpen(false)}
          textColor={chromeTheme.textColor}
        />
      ) : null}
      {nativeIndicatorsOpen ? (
        <NativeIndicatorsOverlay
          activeBackgroundColor={chromeTheme.activeBackgroundColor}
          backgroundColor={chromeTheme.modalBackgroundColor}
          gridColor={chromeTheme.borderColor}
          mutedTextColor={chromeTheme.mutedTextColor}
          onClose={() => setNativeIndicatorsOpen(false)}
          onSelect={handleNativeIndicatorSelect}
          textColor={chromeTheme.textColor}
        />
      ) : null}
      {nativeLayoutSelectorOpen ? (
        <NativeLayoutSelectorOverlay
          backgroundColor={chromeTheme.modalBackgroundColor}
          currentLayout={nativeCurrentLayout}
          errorText={nativeLayoutSelectorError}
          gridColor={chromeTheme.borderColor}
          layouts={nativeLayoutSelectorLayouts}
          loading={nativeLayoutSelectorLoading}
          mutedTextColor={chromeTheme.mutedTextColor}
          onClose={() => setNativeLayoutSelectorOpen(false)}
          onDelete={handleNativeLayoutSelectorDelete}
          onLoad={handleNativeLayoutSelectorLoad}
          onRefresh={refreshNativeLayoutSelector}
          onRename={handleNativeLayoutSelectorRename}
          onSave={handleNativeLayoutSelectorSave}
          onSaveAs={handleNativeLayoutSelectorSaveAs}
          saveStatus={nativeSaveStatus}
          textColor={chromeTheme.textColor}
        />
      ) : null}
      {nativeObjectTreeOpen ? (
        <NativeUserDrawingObjectTreePanel
          backgroundColor={chromeTheme.modalBackgroundColor}
          gridColor={chromeTheme.borderColor}
          model={nativeObjectTreeModel}
          mutedTextColor={chromeTheme.mutedTextColor}
          onClose={() => setNativeObjectTreeOpen(false)}
          onDispatch={dispatchNativeUserDrawingObjectTreeAction}
          textColor={chromeTheme.textColor}
        />
      ) : null}
      {nativeTealscriptWebViewWorker.hostElement}
    </View>
  );
});

SkiaTealchart.displayName = 'SkiaTealchart';

const styles = StyleSheet.create({
  container: {
    flex: 1,
    overflow: 'hidden',
    position: 'relative',
  },
  canvas: {
    flex: 1,
  },
  liveChartLayer: {
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  snapshotLayer: {
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  hiddenSnapshotLayer: {
    opacity: 0,
  },
  statusOverlay: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'absolute',
  },
});
