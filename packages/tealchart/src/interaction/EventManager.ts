/**
 * EventManager - Vanilla JS event handling for chart interactions
 *
 * Handles mouse, touch, wheel, and keyboard events for:
 * - Pan and zoom
 * - Price axis zoom
 * - Crosshair tracking
 * - Pinch-to-zoom (touch)
 * - Context menu (right-click and long-press)
 */

import type { HistoryBackfillDirection, HistoryBackfillRequestHint } from '../core/historyBackfill';
import type { Viewport } from '../types';
import type { PlotTapTarget } from './plotInputLayers';

import { isChartChromeTarget } from './chartChrome';
import { scaleViewportPricesFromAxisDrag } from '../viewport/priceScaleTransform';
import { clampViewportTimeRange } from '../viewport/timeRangeConstraints';

// ============================================================================
// Types
// ============================================================================

export interface PaneInfo {
  paneId: string;
  yMin: number;
  yMax: number;
  /** Actual pixel height of this pane */
  paneHeight: number;
}

export interface EventManagerCallbacks {
  /** Called when viewport changes (pan, zoom, etc.) - triggers external callbacks */
  onViewportChange?: (viewport: Viewport) => void;
  /** Called during drag for internal viewport updates only (no external callback) */
  onViewportChangeInternal?: (viewport: Viewport) => void;
  /** Called when an indicator pane Y range changes (for price axis zoom) */
  onPaneYRangeChange?: (paneId: string, yMin: number, yMax: number) => void;
  /** Called when more historical bars are needed */
  onRequestMoreBars?: (direction: HistoryBackfillDirection, hint?: HistoryBackfillRequestHint) => void;
  /** Called when crosshair position updates */
  onCrossHairMoved?: (x: number, y: number, options?: DrawingInputEventOptions) => void;
  /** Called when crosshair visibility changes */
  onCrossHairVisibilityChange?: (visible: boolean) => void;
  /** Each hover frame on a candle that hides the crosshair. A visibility change of `false` ends it. */
  onCandleReadout?: (x: number, y: number) => void;
  /** Snap a raw crosshair point to canonical render/callback coordinates. */
  snapCrosshairPoint?: (x: number, y: number) => { x: number; y: number };
  /** Called on mouse down (for hotkey integration) */
  onMouseDown?: () => void;
  /** Called on mouse up with the release's own event; none when Escape, blur or a cancel ends the press. */
  onMouseUp?: (event?: MouseEvent) => void;
  /** Raw chart and client points for the menu, with snapped price and time for its actions. */
  onContextMenu?: (x: number, y: number, price: number, time: number, client: { x: number; y: number }) => void;
  /**
   * Offered a right-click first, at the raw (unsnapped) container point plus
   * its client point. Returning true claims it and suppresses `onContextMenu`.
   */
  onTradingLineContextMenu?: (x: number, y: number, clientX: number, clientY: number) => boolean;
  /**
   * Offered an unclaimed right-click over the price axis, before `onContextMenu`.
   * Returning true claims it (the price-scale menu, TEAL-852).
   */
  onPriceAxisContextMenu?: (x: number, y: number, clientX: number, clientY: number) => boolean;
  /** Called on an unclaimed chart-surface click/tap */
  /**
   * A click or tap on the plot that no element took: the plot input layer engine
   * (PLOT_INPUT_LAYERS.md) gives it one target. Only a `canvas` target toggles the touch crosshair.
   */
  onPlotTap?: (x: number, y: number, source: 'mouse' | 'touch', options?: DrawingInputEventOptions) => PlotTapResult;
  /** The pointer moved over the plot: hover is the only thing it changes. */
  onPlotHover?: (x: number, y: number) => void;
  /** The pointer left the chart. */
  onPlotLeave?: () => void;
  /**
   * Where the pointer is over the panes, whatever it covers, holds or draws. On touch: the crosshair, or a finger that
   * draws. Null when it goes. `lifted`: nothing points there any more, so the chart moving under it means nothing.
   */
  onOwnCursor?: (point: { x: number; y: number } | null, lifted?: boolean) => void;
  /** Called when render is needed */
  onRender?: () => void;
  /** Called when cursor should change */
  onCursorChange?: (cursor: string) => void;
  /** Get current viewport */
  getViewport: () => Viewport;
  /** Get chart dimensions */
  getDimensions: () => {
    width: number;
    height: number;
    priceAxisWidth: number;
    timeAxisHeight: number;
    topMargin: number;
    leftMargin: number;
  };
  /** Get the active bar interval in milliseconds */
  getIntervalMs?: () => number;
  /** Get pane at Y position (for price-axis zoom) */
  getPaneAtY?: (y: number) => PaneInfo | null;
  /** Get divider at Y position (for pane resizing) */
  getDividerAtY?: (y: number) => PaneDividerInfo | null;
  /** Called when the hovered pane divider changes (for the resize highlight) */
  onPaneDividerHover?: (divider: PaneDividerInfo | null) => void;
  /** Called when pane heights change via divider drag */
  onPaneHeightsChange?: (heights: { paneId: string; heightRatio: number }[]) => void;
  /** Called when auto-scale should be disabled (user starts price axis zoom) */
  onAutoScaleDisabled?: (paneId: string) => void;
  /** Returns whether auto-scale is active for a given pane (pan should skip vertical movement) */
  isAutoScale?: (paneId: string) => boolean;
  /** Check if position is over interactive Konva element */
  isOverInteractiveElement?: (x: number, y: number) => boolean;
  /**
   * The press belongs to a plot layer that no EventManager gesture may start from
   * (PLOT_INPUT_LAYERS.md): Konva drags an editable TP/SL band itself, and a trade label Konva does
   * not own (a position's or a non-editable order's body) takes the press and moves nothing. A
   * release in place is still a plot tap. Only a band's press is reported as the chart's (`onMouseDown`,
   * `onMouseUp`): a click on a label is not a click on the chart (TEAL-1434).
   */
  holdsPlotPress?: (x: number, y: number) => 'label' | 'lineBody' | null;
  /** The price-axis column retains tag clicks but exclusively owns vertical scale drags. */
  isOverPriceAxisScaleTarget?: (x: number, y: number) => boolean;
  /** The pointer moved over the price axis: trade-line axis tags take hover there (TEAL-272). */
  onPriceAxisHover?: (x: number, y: number) => void;
  /** Interactive, but drawn by the crosshair - so it must not stand it down. */
  isOverCrosshairChrome?: (x: number, y: number) => boolean;
  /**
   * The plot under a hovering pointer, resolved by the layer engine once per hover frame: whether a
   * press there goes to a layer other than the canvas, and the cursor that shows it.
   */
  resolvePlotHover?: (x: number, y: number) => PlotHover;
  /** Get price from Y coordinate */
  getPriceFromY?: (y: number) => number;
  /** Get time from X coordinate */
  getTimeFromX?: (x: number) => number;
  /** Called on double-click/double-tap on a pane */
  onPaneDoubleClick?: (paneId: string, point: { x: number; y: number }, source?: 'mouse' | 'touch') => void;
  /** Called on a double-click on the time axis */
  onTimeAxisDoubleClick?: () => void;
  /** Called before drag starts when drawing mode may need to preserve click input */
  onDrawingDragPending?: (
    x: number,
    y: number,
    source: 'mouse' | 'touch',
    options?: DrawingDragEventOptions,
  ) => boolean;
  /** Called before pan starts so selected drawing edits can claim the drag */
  onDrawingDragStart?: (x: number, y: number, source: 'mouse' | 'touch', options?: DrawingDragEventOptions) => boolean;
  /** Called while an active drawing edit drag moves */
  onDrawingDragMove?: (x: number, y: number, source: 'mouse' | 'touch', options?: DrawingDragEventOptions) => boolean;
  /** Called when an active drawing edit drag ends */
  onDrawingDragEnd?: (source: 'mouse' | 'touch') => void;
  /** Called when an active drawing drag is cancelled before normal completion */
  onDrawingDragCancel?: (source: 'mouse' | 'touch') => void;
  /** Crosshair-only render (skips main canvas repaint) */
  onCrosshairRender?: () => void;
}

export interface PlotHover {
  /** A label, drawing, candle or TP/SL band takes the press: the crosshair stands down. */
  pointer: boolean;
  /** The pointer layer is a candle: the study readouts stay on it while the crosshair is hidden. */
  candle?: boolean;
  cursor: string;
}

export interface PlotTapResult {
  target: PlotTapTarget;
  /** Whether this click counts toward a pane double-click. */
  allowPaneDoubleClick: boolean;
}

export interface DrawingInputEventOptions {
  additiveSelection?: boolean;
  constrainedPlacement?: boolean;
}

export interface DrawingDragEventOptions {
  constrainedPlacement?: boolean;
  duplicateOnDrag?: boolean;
  pressure?: number;
}


function normalizeDrawingPressure(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.max(0, Math.min(1, value));
}

function createDrawingDragOptions({
  constrainedPlacement,
  duplicateOnDrag,
  pressure,
}: DrawingDragEventOptions): DrawingDragEventOptions | undefined {
  const options: DrawingDragEventOptions = {};
  if (constrainedPlacement) options.constrainedPlacement = true;
  if (duplicateOnDrag) options.duplicateOnDrag = true;
  if (pressure !== undefined) options.pressure = pressure;
  return Object.keys(options).length > 0 ? options : undefined;
}

// Shift constrains placement (angle/axis); Alt/Ctrl/Cmd-drag drops a styled clone,
// matching TradingView. The two are decoupled so a constrained drag never clones.
function getMouseDrawingDragOptions(e: MouseEvent): DrawingDragEventOptions | undefined {
  return createDrawingDragOptions({
    constrainedPlacement: e.shiftKey,
    duplicateOnDrag: !e.shiftKey && (e.altKey || e.ctrlKey || e.metaKey),
    pressure: normalizeDrawingPressure((e as MouseEvent & { pressure?: number }).pressure),
  });
}

function getTouchDrawingDragOptions(touch: Touch): DrawingDragEventOptions | undefined {
  return createDrawingDragOptions({
    pressure: normalizeDrawingPressure(touch.force),
  });
}

function getPointerDrawingDragOptions(e: PointerEvent): DrawingDragEventOptions | undefined {
  return createDrawingDragOptions({
    constrainedPlacement: e.shiftKey,
    duplicateOnDrag: !e.shiftKey && (e.altKey || e.ctrlKey || e.metaKey),
    pressure: normalizeDrawingPressure(e.pressure),
  });
}

function invokeDrawingDragCallback(
  callback:
    | ((x: number, y: number, source: 'mouse' | 'touch', options?: DrawingDragEventOptions) => boolean)
    | undefined,
  x: number,
  y: number,
  source: 'mouse' | 'touch',
  options?: DrawingDragEventOptions,
): boolean {
  return options ? callback?.(x, y, source, options) === true : callback?.(x, y, source) === true;
}

export type DragMode =
  | 'none'
  | 'pan'
  | 'priceAxisZoom'
  /** A press on the time axis: a horizontal drag scales bars about the right edge. */
  | 'timeAxisZoom'
  | 'paneDivider'
  | 'drawing'
  | 'pendingDrawing'
  /** A held press (`holdsPlotPress`): nothing pans, and a release in place is a plot tap. */
  | 'heldPress';

export interface PaneDividerInfo {
  /** Index of the divider (0 = between pane 0 and 1, etc.) */
  dividerIndex: number;
  /** Y position of the divider */
  y: number;
  /** ID of the pane above the divider */
  paneAboveId: string;
  /** ID of the pane below the divider */
  paneBelowId: string;
  /** Height ratio of pane above at drag start */
  paneAboveRatio: number;
  /** Height ratio of pane below at drag start */
  paneBelowRatio: number;
}

export interface InteractionState {
  isDragging: boolean;
  dragMode: DragMode;
  dragStartX: number;
  dragStartY: number;
  dragStartViewport: Viewport | null;
  draggedPaneId: string | null;
  dragStartPaneYRange: { yMin: number; yMax: number } | null;
  dragStartPaneHeight: number;
  dragStartAnchorPrice: number | null;
  isOverPriceAxis: boolean;
  isOverPaneDivider: boolean;
  isOverInteractive: boolean;
  hoveredDividerIndex: number;
  hoveredX: number;
  hoveredY: number;
  // Crosshair position at drag start (for tracking during drag)
  dragStartCrosshairX: number;
  dragStartCrosshairY: number;
  // Pane divider drag state
  draggedDivider: PaneDividerInfo | null;
}

export interface CrosshairState {
  visible: boolean;
  x: number;
  y: number;
}

// ============================================================================
// Constants
// ============================================================================

const PRICE_AXIS_MOUSE_DRAG_THRESHOLD = 5; // Vertical pixels before a mouse press on the axis scales it
const TOUCH_TAP_THRESHOLD = 10; // Max movement in pixels for a touch to be considered a tap
/**
 * A held press never pans. Konva starts a TP/SL band's drag past 3 px (`BRACKET_LINE_DRAG_DISTANCE`),
 * so a held press that ever travelled that far is not a plot tap either.
 */
const HELD_PRESS_TAP_MAX_TRAVEL = 3;
const TOUCH_TAP_TIMEOUT = 300; // Max duration in ms for a touch to be considered a tap
const LONG_PRESS_DURATION = 500; // Duration for long-press context menu
/** The time axis has no pane, so its double-click is recorded under this id. */
const TIME_AXIS_CLICK_ID = '__timeAxis';

// Wheel-zoom inertia — tune for feel. Wheel input adds velocity (in log range-units)
// that decays each frame, so a scroll flick starts fast and then eases out, and
// rapid ticks accumulate into a faster glide.
const WHEEL_ZOOM_IMPULSE = 0.00015; // velocity added per unit of wheel deltaY
const ZOOM_FRICTION = 0.83; // per-frame velocity decay (higher = longer glide)
const MAX_ZOOM_VELOCITY = 0.03; // clamp so a fast flick can't explode
const MIN_ZOOM_VELOCITY = 0.00025; // below this the glide stops

// ============================================================================
// EventManager Class
// ============================================================================

export class EventManager {
  private container: HTMLElement;
  private callbacks: EventManagerCallbacks;
  private priceAxisTagDrag: 'none' | 'pending' | 'active' = 'none';
  private priceAxisTagStartClientY = 0;
  private priceAxisTagPassedThreshold = false;
  /** A plain mouse press on the price axis that has not yet moved far enough to scale it. */
  private priceAxisMouseZoomPending = false;
  private readonly boundCancelledAxisTagRelease = (event: MouseEvent): void => {
    this.clearCancelledAxisTagRelease();
    event.stopPropagation();
  };
  private readonly boundNewMousePress = (): void => this.clearCancelledAxisTagRelease();

  // Interaction state
  private state: InteractionState = {
    isDragging: false,
    dragMode: 'none',
    dragStartX: 0,
    dragStartY: 0,
    dragStartViewport: null,
    draggedPaneId: null,
    dragStartPaneYRange: null,
    dragStartPaneHeight: 0,
    dragStartAnchorPrice: null,
    isOverPriceAxis: false,
    isOverPaneDivider: false,
    isOverInteractive: false,
    hoveredDividerIndex: -1,
    hoveredX: 0,
    hoveredY: 0,
    dragStartCrosshairX: 0,
    dragStartCrosshairY: 0,
    draggedDivider: null,
  };

  // Crosshair state
  private crosshair: CrosshairState = {
    visible: false,
    x: 0,
    y: 0,
  };

  // Touch tracking
  private activeTouches = new Map<number, { x: number; y: number }>();
  /** A touch the plot holds (a label Konva does not drag, or a TP/SL band): no pan, and a still release is a tap. */
  private heldTouchStart: { x: number; y: number; time: number; maxTravel: number } | null = null;
  /** How far a held mouse press has travelled from its start, at most. */
  private heldPressMaxTravel = 0;
  /** `onMouseDown` was sent for the current press, so exactly one `onMouseUp` is owed. */
  private pressReported = false;
  private konvaTouchOwned = false;
  private touchStart: {
    x: number;
    y: number;
    time: number;
    drawingDragOptions?: DrawingDragEventOptions;
    /** A second finger joined: however quick and still, the release is no tap. */
    pinched?: boolean;
  } | null = null;
  private isTouchDragging = false;
  private touchAxisScaleStartClientY = 0;
  private touchAxisScalePassedThreshold = false;
  private touchPanIntent: 'pending' | 'chart' | 'page' = 'pending';
  private touchCrosshairLocked = false;
  private hasOwnCursor = false;
  /** The readouts follow a hovered candle with the crosshair hidden. */
  private candleReadout = false;
  private crosshairPinned = false;
  private touchCrosshairPosition = { x: 0, y: 0 };
  private pinchStartDistance = 0;
  private pinchStartViewport: Viewport | null = null;
  private touchYPanUnlocked = false;
  private longPressTimer: ReturnType<typeof setTimeout> | null = null;

  // Double-click/double-tap tracking
  private _lastClickTime = 0;
  private _lastClickPaneId: string | null = null;

  // RAF batching
  private renderScheduled = false;

  // Bound handlers for cleanup
  private boundMouseDown: (e: MouseEvent) => void;
  private boundMouseMove: (e: MouseEvent) => void;
  private boundMouseUp: (e: MouseEvent) => void;
  private boundMouseLeave: (e: MouseEvent) => void;
  private boundPointerDown: (e: PointerEvent) => void;
  private boundWheel: (e: WheelEvent) => void;
  private boundContextMenu: (e: MouseEvent) => void;
  private boundTouchStart: (e: TouchEvent) => void;
  private boundTouchMove: (e: TouchEvent) => void;
  private boundTouchEnd: (e: TouchEvent) => void;
  private boundKeyDown: (e: KeyboardEvent) => void;
  private boundWindowMouseMove: (e: MouseEvent) => void;
  private boundWindowMouseUp: (e: MouseEvent) => void;
  private boundWindowPointerMove: (e: PointerEvent) => void;
  private boundWindowPointerUp: (e: PointerEvent) => void;
  private boundWindowPointerCancel: (e: PointerEvent) => void;
  private boundWindowBlur: () => void;
  private boundDocumentMouseMove: (e: MouseEvent) => void;
  private activeDrawingPointerId: number | null = null;

  constructor(container: HTMLElement, callbacks: EventManagerCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    // Bind handlers
    this.boundMouseDown = this.handleMouseDown.bind(this);
    this.boundMouseMove = this.handleMouseMove.bind(this);
    this.boundMouseUp = this.handleMouseUp.bind(this);
    this.boundMouseLeave = this.handleMouseLeave.bind(this);
    this.boundPointerDown = this.handlePointerDown.bind(this);
    this.boundWheel = this.handleWheel.bind(this);
    this.boundContextMenu = this.handleContextMenu.bind(this);
    this.boundTouchStart = this.handleTouchStart.bind(this);
    this.boundTouchMove = this.handleTouchMove.bind(this);
    this.boundTouchEnd = this.handleTouchEnd.bind(this);
    this.boundKeyDown = this.handleKeyDown.bind(this);
    this.boundWindowMouseMove = this.handleWindowMouseMove.bind(this);
    this.boundWindowMouseUp = this.handleWindowMouseUp.bind(this);
    this.boundWindowPointerMove = this.handleWindowPointerMove.bind(this);
    this.boundWindowPointerUp = this.handleWindowPointerUp.bind(this);
    this.boundWindowPointerCancel = this.handleWindowPointerCancel.bind(this);
    this.boundWindowBlur = this.handleWindowBlur.bind(this);
    this.boundDocumentMouseMove = this.handleDocumentMouseMove.bind(this);

    this.attach();
  }

  // ============================================================================
  // Public API
  // ============================================================================

  /**
   * Get current interaction state
   */
  getState(): Readonly<InteractionState> {
    return { ...this.state };
  }

  /**
   * Get current crosshair state
   */
  getCrosshair(): Readonly<CrosshairState> {
    return { ...this.crosshair };
  }

  /**
   * Hold the crosshair where it is while a host-rendered menu covers the chart.
   * The quick-order popover is portaled to the body, so reaching it is a mouse
   * leave - and hiding the crosshair takes the "+" button that opened it with
   * it. Pinned, the button is still there when the menu closes.
   */
  setCrosshairPinned(pinned: boolean): void {
    this.crosshairPinned = pinned;
  }

  hideCrosshair(): void {
    this.reportOwnCursor(null);
    if (!this.crosshair.visible && !this.candleReadout) return;
    this.crosshair.visible = false;
    this.candleReadout = false;
    this.touchCrosshairLocked = false;
    this.callbacks.onCrossHairVisibilityChange?.(false);
    this.scheduleRender();
  }

  /**
   * Check if currently dragging (panning or zooming)
   * Used by ChartCore to skip expensive updates during drag
   */
  getIsDragging(): boolean {
    // A pending tag click or a held press monitors the press without holding incoming line snapshots.
    return this.state.isDragging && this.priceAxisTagDrag !== 'pending' && this.state.dragMode !== 'heldPress';
  }

  /**
   * A drag or pinch is moving the chart, so the widget must not write the viewport under it.
   * A pane divider drag only resizes panes: auto scale keeps fitting the new height under it.
   */
  isViewportGestureActive(): boolean {
    const { isDragging, dragMode } = this.state;
    return (isDragging && dragMode !== 'heldPress' && dragMode !== 'paneDivider') || this.pinchStartViewport !== null;
  }

  /** A gesture, or the zoom glide a wheel leaves running after it. */
  isUserMovingViewport(): boolean {
    return this.isViewportGestureActive() || this.zoomMomentumRafId !== null;
  }

  /**
   * Cursor intent owned by the active gesture. While this returns a cursor,
   * hover/crosshair layers must not override it.
   */
  getActiveCursor(): string | null {
    return this.state.isDragging ? this.getActiveDragCursor() : null;
  }

  private getActiveDragCursor(): string | null {
    switch (this.state.dragMode) {
      case 'pan':
      case 'drawing':
        return 'grabbing';
      case 'priceAxisZoom':
      case 'paneDivider':
        return 'ns-resize';
      case 'timeAxisZoom':
        return 'ew-resize';
      default:
        return null;
    }
  }

  private applyActiveDragCursor(): void {
    const cursor = this.getActiveDragCursor();
    if (cursor) {
      this.callbacks.onCursorChange?.(cursor);
    }
  }

  /** The time-axis band below the panes, left of the price axis. */
  private isOverTimeAxis(x: number, y: number, dims = this.callbacks.getDimensions()): boolean {
    return x < dims.width - dims.priceAxisWidth && y > dims.height - dims.timeAxisHeight;
  }

  private resolveChromeAt(x: number, y: number, dims: ReturnType<EventManagerCallbacks['getDimensions']>) {
    return {
      isOverPriceAxis: x >= dims.width - dims.priceAxisWidth,
      inDeadZone: y < dims.topMargin || y > dims.height - dims.timeAxisHeight,
    };
  }

  private resolveCrosshairHitState(
    x: number,
    y: number,
    dims = this.callbacks.getDimensions(),
  ): {
    isOverPriceAxis: boolean;
    isOverPaneDivider: boolean;
    isOverCrosshairChrome: boolean;
    inDeadZone: boolean;
    shouldShowCrosshair: boolean;
    plotHover: PlotHover | null;
    divider: ReturnType<NonNullable<EventManagerCallbacks['getDividerAtY']>> | null;
  } {
    const { isOverPriceAxis, inDeadZone } = this.resolveChromeAt(x, y, dims);
    const divider = this.callbacks.getDividerAtY?.(y) ?? null;
    const isOverPaneDivider = divider !== null && divider !== undefined;
    const isOverChrome = isOverPriceAxis || isOverPaneDivider || inDeadZone;
    // Anything that would take the click owns the pointer while it is under it,
    // so the crosshair stands down rather than drawing itself over the thing
    // being aimed at - the hover counterpart of native's tap dead zones. The
    // layer engine decides that, as it decides the click (`resolvePlotHover`).
    // Chrome the crosshair draws itself is excluded. It follows the cursor, so
    // it would hide the crosshair, and hiding it takes the chrome away again.
    const isOverCrosshairChrome = !isOverChrome && !!this.callbacks.isOverCrosshairChrome?.(x, y);
    const plotHover = isOverChrome || isOverCrosshairChrome ? null : (this.callbacks.resolvePlotHover?.(x, y) ?? null);

    return {
      isOverPriceAxis,
      isOverPaneDivider,
      isOverCrosshairChrome,
      inDeadZone,
      shouldShowCrosshair: !isOverChrome && !plotHover?.pointer,
      plotHover,
      divider,
    };
  }

  /** The cursor a hover frame shows: chrome first, then the layer engine's answer for the plot. */
  private hoverCursorFor(
    x: number,
    y: number,
    dims: ReturnType<EventManagerCallbacks['getDimensions']>,
    hitState: ReturnType<EventManager['resolveCrosshairHitState']>,
  ): string {
    if (hitState.isOverPaneDivider || hitState.isOverPriceAxis) return 'ns-resize';
    if (this.isOverTimeAxis(x, y, dims)) return 'ew-resize';
    if (hitState.isOverCrosshairChrome) return 'pointer';
    return hitState.plotHover?.cursor ?? 'crosshair';
  }

  /** The hover cursor at the pointer's last point, for a gesture that ended without a move. */
  getHoverCursor(): string {
    const { hoveredX: x, hoveredY: y } = this.state;
    if (!this.pointerOverPlot) return 'crosshair';
    const dims = this.callbacks.getDimensions();
    return this.hoverCursorFor(x, y, dims, this.resolveCrosshairHitState(x, y, dims));
  }

  /** A mouse gesture ended at the point: what is under it may be a target again before any move. */
  private restoreHoverCursorAt(x: number, y: number): void {
    this.state.hoveredX = x;
    this.state.hoveredY = y;
    if (!this.pointerOverPlot) {
      this.callbacks.onCursorChange?.('crosshair');
      return;
    }
    const dims = this.callbacks.getDimensions();
    const hitState = this.resolveCrosshairHitState(x, y, dims);
    // A pan shows the crosshair under the grabbing cursor; one that ends on a candle hides it again.
    if (hitState.plotHover?.candle) this.updateCrosshairForMousePoint(x, y, undefined, hitState);
    this.callbacks.onCursorChange?.(this.hoverCursorFor(x, y, dims, hitState));
  }

  private updateCrosshairForMousePoint(
    x: number,
    y: number,
    options?: DrawingInputEventOptions,
    hitState = this.resolveCrosshairHitState(x, y),
  ): void {
    this.reportOwnCursor(hitState.isOverPriceAxis || hitState.inDeadZone ? null : { x, y });
    const { shouldShowCrosshair } = hitState;
    const wasVisible = this.crosshair.visible;
    const point = shouldShowCrosshair ? (this.callbacks.snapCrosshairPoint?.(x, y) ?? { x, y }) : { x, y };

    this.crosshair.visible = shouldShowCrosshair;
    this.crosshair.x = point.x;
    this.crosshair.y = point.y;

    if (shouldShowCrosshair) {
      this.callbacks.onCrossHairMoved?.(point.x, point.y, options);
    }
    const onCandle = !shouldShowCrosshair && (hitState.plotHover?.candle ?? false);
    const leftCandle = this.candleReadout && !onCandle && !shouldShowCrosshair;
    this.candleReadout = onCandle;
    if (wasVisible !== shouldShowCrosshair || leftCandle) {
      this.callbacks.onCrossHairVisibilityChange?.(shouldShowCrosshair);
    }
    if (onCandle) this.callbacks.onCandleReadout?.(x, y);
  }

  private reportOwnCursor(point: { x: number; y: number } | null, lifted = false): void {
    if (!point && !this.hasOwnCursor) return;
    this.hasOwnCursor = point !== null && !lifted;
    this.callbacks.onOwnCursor?.(point, lifted);
  }

  /** A press that draws, edits or holds something: no hover move is handled until it ends. */
  private reportPressedCursor(x: number, y: number, lifted = false): void {
    const dims = this.callbacks.getDimensions();
    const { isOverPriceAxis, inDeadZone } = this.resolveChromeAt(x, y, dims);
    this.reportOwnCursor(x < dims.leftMargin || isOverPriceAxis || inDeadZone ? null : { x, y }, lifted);
  }

  private isPressOnPlotContent(): boolean {
    const { dragMode } = this.state;
    return dragMode === 'drawing' || dragMode === 'pendingDrawing' || dragMode === 'heldPress';
  }

  private updateCrosshairForPanDrag(x: number, y: number, options?: DrawingInputEventOptions): void {
    const dims = this.callbacks.getDimensions();
    const clampedX = Math.max(dims.leftMargin, Math.min(x, dims.width - dims.priceAxisWidth - 1));
    const clampedY = Math.max(dims.topMargin, Math.min(y, dims.height - dims.timeAxisHeight));
    const wasVisible = this.crosshair.visible;
    const point = this.callbacks.snapCrosshairPoint?.(clampedX, clampedY) ?? { x: clampedX, y: clampedY };

    this.crosshair.visible = true;
    this.crosshair.x = point.x;
    this.crosshair.y = point.y;

    this.reportOwnCursor({ x: clampedX, y: clampedY });
    this.callbacks.onCrossHairMoved?.(point.x, point.y, options);
    if (!wasVisible) {
      this.callbacks.onCrossHairVisibilityChange?.(true);
    }
    this.callbacks.onCrosshairRender?.();
  }

  /**
   * Dispose and remove all event listeners
   */
  dispose(): void {
    this.detach();
    this.clearLongPressTimer();
    this.cancelZoomMomentum();
    if (this._inputRafId !== null) {
      cancelAnimationFrame(this._inputRafId);
      this._inputRafId = null;
    }
  }

  // ============================================================================
  // Private: Attach/Detach
  // ============================================================================

  private attach(): void {
    // Detach first to prevent duplicate listeners on HMR remount
    this.detach();

    // Mouse events (capture phase for priority)
    this.container.addEventListener('mousedown', this.boundMouseDown, { capture: true });
    this.container.addEventListener('mousemove', this.boundMouseMove, { capture: true });
    this.container.addEventListener('mouseleave', this.boundMouseLeave);
    this.container.addEventListener('pointerdown', this.boundPointerDown, { capture: true });
    this.container.addEventListener('contextmenu', this.boundContextMenu, { capture: true });

    // Wheel event (capture, passive: false for preventDefault)
    this.container.addEventListener('wheel', this.boundWheel, { capture: true, passive: false });

    // Touch events (capture, passive: false for preventDefault)
    this.container.addEventListener('touchstart', this.boundTouchStart, { capture: true, passive: false });
    this.container.addEventListener('touchmove', this.boundTouchMove, { capture: true, passive: false });
    this.container.addEventListener('touchend', this.boundTouchEnd, { capture: true, passive: false });
    this.container.addEventListener('touchcancel', this.boundTouchEnd, { capture: true, passive: false });

    // Keyboard events
    document.addEventListener('keydown', this.boundKeyDown);

    // Document-level mousemove to catch fast mouse exits
    document.addEventListener('mousemove', this.boundDocumentMouseMove);
  }

  private detach(): void {
    this.clearCancelledAxisTagRelease();
    // Container events
    this.container.removeEventListener('mousedown', this.boundMouseDown, { capture: true });
    this.container.removeEventListener('mousemove', this.boundMouseMove, { capture: true });
    this.container.removeEventListener('mouseleave', this.boundMouseLeave);
    this.container.removeEventListener('pointerdown', this.boundPointerDown, { capture: true });
    this.container.removeEventListener('contextmenu', this.boundContextMenu, { capture: true });
    this.container.removeEventListener('wheel', this.boundWheel, { capture: true });
    this.container.removeEventListener('touchstart', this.boundTouchStart, { capture: true });
    this.container.removeEventListener('touchmove', this.boundTouchMove, { capture: true });
    this.container.removeEventListener('touchend', this.boundTouchEnd, { capture: true });
    this.container.removeEventListener('touchcancel', this.boundTouchEnd, { capture: true });

    // Window events (only if dragging was active)
    this.detachWindowDragListeners();
    this.detachPointerDragListeners();

    // Document events
    document.removeEventListener('keydown', this.boundKeyDown);
    document.removeEventListener('mousemove', this.boundDocumentMouseMove);
  }

  // ============================================================================
  // Private: Mouse Events
  // ============================================================================

  private handleMouseDown(e: MouseEvent): void {
    // Unless the main button is still held, nothing is left over from an earlier press. Cleared without a call:
    // a host would read this new press as the release.
    if (e.button === 0 || !(e.buttons & 1)) this.pressReported = false;
    // The main button's gesture goes on until that button is released, whatever joins it.
    if (e.button !== 0 && e.buttons & 1 && this.state.isDragging) return;
    if (isChartChromeTarget(e.target)) return;
    // Skip if over interactive element (like order lines)
    const rect = this.container.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const axisTag = this.callbacks.isOverPriceAxisScaleTarget?.(x, y) ?? false;
    if (axisTag && e.button !== 0) return;
    const interactive = this.callbacks.isOverInteractiveElement?.(x, y) ?? false;
    const held = axisTag ? null : (this.callbacks.holdsPlotPress?.(x, y) ?? null);
    if ((interactive || held) && !axisTag) {
      if (e.button === 0 && held) {
        if (held !== 'label') this.reportMouseDown();
        this.state.isDragging = true;
        this.state.dragMode = 'heldPress';
        this.heldPressMaxTravel = 0;
        this.state.dragStartX = x;
        this.state.dragStartY = y;
        this.attachWindowDragListeners();
      }
      return;
    }
    this.priceAxisTagDrag = axisTag && interactive ? 'pending' : 'none';
    this.priceAxisTagStartClientY = e.clientY;
    this.priceAxisTagPassedThreshold = false;

    // A new interaction interrupts an in-flight zoom glide.
    this.cancelZoomMomentum();

    if (e.button === 0) this.reportMouseDown();

    const dims = this.callbacks.getDimensions();

    // Check if over a pane divider first
    const divider = axisTag ? null : this.callbacks.getDividerAtY?.(y);
    if (divider) {
      this.state.isDragging = true;
      this.state.dragMode = 'paneDivider';
      this.state.dragStartX = x;
      this.state.dragStartY = y;
      this.state.draggedDivider = divider;
      this.callbacks.onCursorChange?.('ns-resize');

      this.attachWindowDragListeners();
      return;
    }

    // The time axis is chrome: it is resolved before drawings, and it has no pane to pan.
    if (!axisTag && this.isOverTimeAxis(x, y, dims)) {
      this.state.isDragging = true;
      this.state.dragMode = 'timeAxisZoom';
      this.state.dragStartX = x;
      this.state.dragStartY = y;
      this.state.dragStartViewport = { ...this.callbacks.getViewport() };
      this.applyActiveDragCursor();
      this.attachWindowDragListeners();
      e.preventDefault();
      return;
    }

    const drawingDragOptions = getMouseDrawingDragOptions(e);
    if (
      !axisTag &&
      e.button === 0 &&
      invokeDrawingDragCallback(this.callbacks.onDrawingDragPending, x, y, 'mouse', drawingDragOptions)
    ) {
      this.state.isDragging = true;
      this.state.dragMode = 'pendingDrawing';
      this.state.dragStartX = x;
      this.state.dragStartY = y;
      this._pendingMouseDrawingDragStartOptions = drawingDragOptions;
      this.attachWindowDragListeners();
      // Suppress the browser's Alt-drag text selection during a drawing drag.
      e.preventDefault();
      return;
    }

    if (
      !axisTag &&
      e.button === 0 &&
      invokeDrawingDragCallback(this.callbacks.onDrawingDragStart, x, y, 'mouse', drawingDragOptions)
    ) {
      this.state.isDragging = true;
      this.state.dragMode = 'drawing';
      this.state.dragStartX = x;
      this.state.dragStartY = y;
      this.applyActiveDragCursor();
      this.attachWindowDragListeners();
      this.scheduleRender();
      e.preventDefault();
      return;
    }

    const isOverPriceAxis = x >= dims.width - dims.priceAxisWidth;

    const viewport = this.callbacks.getViewport();
    this.state.isDragging = true;
    this.state.dragMode = isOverPriceAxis ? 'priceAxisZoom' : 'pan';
    this.state.dragStartX = x;
    this.state.dragStartY = y;
    this.state.dragStartViewport = { ...viewport };
    // Save crosshair position at drag start for tracking during drag
    this.state.dragStartCrosshairX = this.crosshair.x;
    this.state.dragStartCrosshairY = this.crosshair.y;

    // Track which pane the drag started in (for both pan and price-axis zoom)
    if (this.callbacks.getPaneAtY) {
      const pane = this.callbacks.getPaneAtY(y);
      if (pane) {
        this.state.draggedPaneId = pane.paneId;
        this.state.dragStartPaneYRange = { yMin: pane.yMin, yMax: pane.yMax };
        this.state.dragStartPaneHeight = pane.paneHeight;
        this.state.dragStartAnchorPrice =
          isOverPriceAxis && pane.paneId === 'main'
            ? (this.callbacks.getPriceFromY?.(y) ?? (pane.yMin + pane.yMax) / 2)
            : (pane.yMin + pane.yMax) / 2;
      }
    }

    // Auto scale turns off once the press moves (handlePriceAxisZoom): a bare click must not save it off.
    this.priceAxisMouseZoomPending = isOverPriceAxis && this.priceAxisTagDrag === 'none';

    // Add window listeners for off-canvas drag
    this.attachWindowDragListeners();

    // Set cursor based on drag mode
    if (this.state.dragMode === 'pan') {
      this.callbacks.onCursorChange?.('grabbing');
    } else if (this.state.dragMode === 'priceAxisZoom') {
      this.callbacks.onCursorChange?.('ns-resize');
    }

    this.scheduleRender();
  }

  private handlePointerDown(e: PointerEvent): void {
    if (isChartChromeTarget(e.target)) return;
    if (e.pointerType === 'mouse' || e.button !== 0) return;

    const rect = this.container.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (this.callbacks.isOverInteractiveElement?.(x, y)) {
      return;
    }
    // A label takes the press from a drawing under it; its own touch or mouse events carry on from here.
    if (this.callbacks.holdsPlotPress?.(x, y)) return;

    const drawingDragOptions = getPointerDrawingDragOptions(e);
    const drawingDragPending = invokeDrawingDragCallback(
      this.callbacks.onDrawingDragPending,
      x,
      y,
      'mouse',
      drawingDragOptions,
    );
    const drawingDragStarted =
      !drawingDragPending &&
      invokeDrawingDragCallback(this.callbacks.onDrawingDragStart, x, y, 'mouse', drawingDragOptions);

    if (!drawingDragPending && !drawingDragStarted) return;

    // From here the press is the drawing's alone, so neither end of it is reported.
    this.activeDrawingPointerId = e.pointerId;
    this.state.isDragging = true;
    this.state.dragMode = drawingDragPending ? 'pendingDrawing' : 'drawing';
    this.state.dragStartX = x;
    this.state.dragStartY = y;
    this._pendingMouseDrawingDragStartOptions = drawingDragOptions;
    this._pendingMouseDrawingDragOptions = drawingDragOptions;
    this.attachPointerDragListeners();
    if (drawingDragStarted) {
      this.applyActiveDragCursor();
      this.scheduleRender();
    }
    e.preventDefault();
  }

  // Unified pending input state — all high-frequency handlers store data and defer to RAF
  private _pendingEventType: 'none' | 'move' | 'drag' | 'touchmove' | 'leave' | 'docmove' = 'none';
  private _pendingMouseClientX = 0;
  private _pendingMouseClientY = 0;
  /** False until the first hover move and after a leave: `hoveredX`/`hoveredY` are then stale. */
  private pointerOverPlot = false;
  private _pendingMouseShift = false;
  private _pendingMouseDrawingDragStartOptions: DrawingDragEventOptions | undefined;
  private _pendingMouseDrawingDragOptions: DrawingDragEventOptions | undefined;
  private _pendingTouchEvent: TouchEvent | null = null;
  private _inputRafId: number | null = null;
  private zoomVelocity = 0;
  private zoomMomentumRafId: number | null = null;

  /**
   * Schedule deferred input processing in next RAF frame.
   * All high-frequency handlers (mousemove, drag, touchmove, leave, docmove)
   * store their data and call this instead of processing inline.
   */
  private scheduleInputProcessing(): void {
    if (this._inputRafId !== null) return; // Already scheduled
    this._inputRafId = requestAnimationFrame(() => {
      this._inputRafId = null;
      this.processInput();
    });
  }

  /**
   * Process the pending input event based on type.
   */
  private processInput(): void {
    const type = this._pendingEventType;
    this._pendingEventType = 'none';

    switch (type) {
      case 'move':
        this.processMouseMove();
        break;
      case 'drag':
        this.processDrag();
        break;
      case 'touchmove':
        if (this._pendingTouchEvent) {
          this.processTouchMove(this._pendingTouchEvent);
          this._pendingTouchEvent = null;
        }
        break;
      case 'leave':
        this.processMouseLeave();
        break;
      case 'docmove':
        this.processDocumentMouseMove();
        break;
    }
  }

  private handleMouseMove(e: MouseEvent): void {
    // Moving the mouse dead-stops an in-flight zoom glide immediately.
    if (this.zoomMomentumRafId !== null) this.cancelZoomMomentum();
    // Store raw coordinates and defer ALL processing to RAF.
    this._pendingMouseClientX = e.clientX;
    this._pendingMouseClientY = e.clientY;
    this._pendingMouseShift = e.shiftKey;
    this._pendingEventType = 'move';
    this.scheduleInputProcessing();
  }

  private processMouseMove(): void {
    const rect = this.container.getBoundingClientRect();
    const x = this._pendingMouseClientX - rect.left;
    const y = this._pendingMouseClientY - rect.top;

    this.state.hoveredX = x;
    this.state.hoveredY = y;
    this.pointerOverPlot = true;
    if (!this.state.isDragging) this.callbacks.onPlotHover?.(x, y);

    const dims = this.callbacks.getDimensions();
    const crosshairHitState = this.resolveCrosshairHitState(x, y, dims);
    this.state.isOverPriceAxis = crosshairHitState.isOverPriceAxis;

    // Check for pane divider hover
    this.state.isOverPaneDivider = crosshairHitState.isOverPaneDivider;
    this.state.hoveredDividerIndex = crosshairHitState.divider?.dividerIndex ?? -1;
    if (!this.state.isDragging) {
      this.callbacks.onPaneDividerHover?.(crosshairHitState.divider);
    }

    this.state.isOverInteractive = crosshairHitState.plotHover?.pointer ?? false;
    if (!this.state.isDragging && crosshairHitState.isOverPriceAxis) this.callbacks.onPriceAxisHover?.(x, y);

    // Update crosshair - hide over the price axis, a divider, a dead zone, or
    // anything clickable.
    if (!this.state.isDragging) {
      this.updateCrosshairForMousePoint(
        x,
        y,
        { constrainedPlacement: this._pendingMouseShift },
        crosshairHitState,
      );
      // Re-assert the cursor on every hover frame, from this frame's one hit test: a
      // drag's end requests the crosshair without knowing what is under the pointer.
      this.callbacks.onCursorChange?.(this.hoverCursorFor(x, y, dims, crosshairHitState));
      // Render crosshair overlay directly (we're already in RAF)
      this.callbacks.onCrosshairRender?.();
    }
    // Note: During drag, we don't call scheduleRender here because
    // handleWindowMouseMove → handlePan → onViewportChange already does it
  }

  private handleWindowMouseMove(e: MouseEvent): void {
    if (!this.state.isDragging) return;
    if (this.state.dragMode === 'heldPress') {
      const rect = this.container.getBoundingClientRect();
      const travel = Math.hypot(e.clientX - rect.left - this.state.dragStartX, e.clientY - rect.top - this.state.dragStartY);
      this.heldPressMaxTravel = Math.max(this.heldPressMaxTravel, travel);
    }
    if (this.priceAxisTagDrag === 'pending' && Math.abs(e.clientY - this.priceAxisTagStartClientY) >= 5) {
      this.priceAxisTagPassedThreshold = true;
    }
    // Store coordinates and defer to RAF
    this._pendingMouseClientX = e.clientX;
    this._pendingMouseClientY = e.clientY;
    this._pendingMouseShift = e.shiftKey;
    this._pendingMouseDrawingDragOptions = getMouseDrawingDragOptions(e);
    this._pendingEventType = 'drag';
    this.scheduleInputProcessing();
  }

  /**
   * A release can arrive before the frame that applies its last move, which would end the
   * drawing drag (or measurement) one move behind. Apply the release point in its place.
   */
  private applyQueuedDrawingDragAt(
    x: number,
    y: number,
    source: 'mouse' | 'touch',
    options: DrawingDragEventOptions | undefined,
  ): void {
    if (this.state.dragMode !== 'drawing') return;
    if (this._pendingEventType !== (source === 'touch' ? 'touchmove' : 'drag')) return;
    this._pendingEventType = 'none';
    this._pendingTouchEvent = null;
    invokeDrawingDragCallback(this.callbacks.onDrawingDragMove, x, y, source, options);
  }

  private processDrag(): void {
    if (!this.state.isDragging) return;

    const rect = this.container.getBoundingClientRect();
    const x = this._pendingMouseClientX - rect.left;
    const y = this._pendingMouseClientY - rect.top;

    // Handle pane divider dragging
    if (this.state.dragMode === 'paneDivider') {
      this.applyActiveDragCursor();
      this.handlePaneDividerDrag(y);
      return;
    }

    if (this.isPressOnPlotContent()) this.reportPressedCursor(x, y);

    if (this.state.dragMode === 'pendingDrawing') {
      const distance = Math.hypot(x - this.state.dragStartX, y - this.state.dragStartY);
      if (distance < 5) return;

      const startOptions = this._pendingMouseDrawingDragStartOptions ?? this._pendingMouseDrawingDragOptions;
      const moveOptions = this._pendingMouseDrawingDragOptions;
      if (
        invokeDrawingDragCallback(
          this.callbacks.onDrawingDragStart,
          this.state.dragStartX,
          this.state.dragStartY,
          'mouse',
          startOptions,
        )
      ) {
        this.state.dragMode = 'drawing';
        this.applyActiveDragCursor();
        invokeDrawingDragCallback(this.callbacks.onDrawingDragMove, x, y, 'mouse', moveOptions);
        this.scheduleRender();
      }
      return;
    }

    if (this.state.dragMode === 'drawing') {
      this.applyActiveDragCursor();
      invokeDrawingDragCallback(this.callbacks.onDrawingDragMove, x, y, 'mouse', this._pendingMouseDrawingDragOptions);
      this.scheduleRender();
      return;
    }

    if (!this.state.dragStartViewport) return;

    const dx = x - this.state.dragStartX;
    const dy =
      this.priceAxisTagDrag === 'none'
        ? y - this.state.dragStartY
        : this._pendingMouseClientY - this.priceAxisTagStartClientY;

    if (this.state.dragMode === 'pan') {
      this.applyActiveDragCursor();
      this.handlePan(dx, dy);
      this.updateCrosshairForPanDrag(x, y, { constrainedPlacement: this._pendingMouseShift });
    } else if (this.state.dragMode === 'priceAxisZoom') {
      this.applyActiveDragCursor();
      this.handlePriceAxisZoom(dy);
    } else if (this.state.dragMode === 'timeAxisZoom') {
      this.applyActiveDragCursor();
      this.handleTimeAxisZoom(x);
    }
    // handlePan/handlePriceAxisZoom/handleTimeAxisZoom call onViewportChange(Internal) which schedules render
  }

  private handleMouseUp(e: MouseEvent): void {
    this.handleWindowMouseUp(e);
  }

  private handleWindowPointerMove(e: PointerEvent): void {
    if (!this.state.isDragging || e.pointerId !== this.activeDrawingPointerId) return;
    this._pendingMouseClientX = e.clientX;
    this._pendingMouseClientY = e.clientY;
    this._pendingMouseDrawingDragOptions = getPointerDrawingDragOptions(e);
    this._pendingEventType = 'drag';
    this.scheduleInputProcessing();
  }

  private handleWindowPointerUp(e: PointerEvent): void {
    if (e.pointerId !== this.activeDrawingPointerId) return;

    const rect = this.container.getBoundingClientRect();
    const pointerX = e.clientX - rect.left;
    const pointerY = e.clientY - rect.top;
    const dx = Math.abs(pointerX - this.state.dragStartX);
    const dy = Math.abs(pointerY - this.state.dragStartY);
    const wasClick = dx < 5 && dy < 5;
    const drawingDragOptions = getPointerDrawingDragOptions(e);

    let wasDrawingDrag = this.state.dragMode === 'drawing';
    this.applyQueuedDrawingDragAt(pointerX, pointerY, 'mouse', drawingDragOptions);
    if (!wasClick && this.state.dragMode === 'pendingDrawing') {
      wasDrawingDrag = invokeDrawingDragCallback(
        this.callbacks.onDrawingDragStart,
        this.state.dragStartX,
        this.state.dragStartY,
        'mouse',
        this._pendingMouseDrawingDragStartOptions ?? this._pendingMouseDrawingDragOptions,
      );
      if (wasDrawingDrag) {
        invokeDrawingDragCallback(this.callbacks.onDrawingDragMove, pointerX, pointerY, 'mouse', drawingDragOptions);
      }
    }

    if (wasClick && !wasDrawingDrag) {
      this.dispatchPlotTap(pointerX, pointerY, 'mouse', {
        additiveSelection: e.shiftKey || e.metaKey || e.ctrlKey,
        constrainedPlacement: e.shiftKey,
      });
    }

    this.reportPressedCursor(pointerX, pointerY, true);
    if (this.state.isDragging) {
      if (wasDrawingDrag) {
        this.callbacks.onDrawingDragEnd?.('mouse');
      }
      this.state.isDragging = false;
      this.state.dragMode = 'none';
      this.callbacks.onCursorChange?.('crosshair');
    }

    this.state.dragStartViewport = null;
    this.state.draggedPaneId = null;
    this.state.dragStartPaneYRange = null;
    this.state.dragStartPaneHeight = 0;
    this.state.dragStartAnchorPrice = null;
    this.state.draggedDivider = null;
    this._pendingMouseDrawingDragOptions = undefined;
    this._pendingMouseDrawingDragStartOptions = undefined;
    this.activeDrawingPointerId = null;
    this.detachPointerDragListeners();
    this.scheduleRender();
    e.preventDefault();
  }

  private handleWindowPointerCancel(e: PointerEvent): void {
    if (e.pointerId !== this.activeDrawingPointerId) return;
    if (this.state.dragMode === 'drawing') {
      this.callbacks.onDrawingDragCancel?.('mouse');
    }
    this.reportOwnCursor(null);
    this.resetDragState();
    this.detachPointerDragListeners();
    this.callbacks.onCursorChange?.('crosshair');
    this.scheduleRender();
    e.preventDefault();
  }

  private reportMouseDown(): void {
    this.pressReported = true;
    this.callbacks.onMouseDown?.();
  }

  private reportMouseUp(e?: MouseEvent): void {
    if (!this.pressReported) return;
    this.pressReported = false;
    this.callbacks.onMouseUp?.(e);
  }

  private handleWindowMouseUp(e: MouseEvent): void {
    if (e.button !== 0 && e.buttons & 1) return;
    if (this.priceAxisTagDrag !== 'none') {
      this.handlePriceAxisZoom(e.clientY - this.priceAxisTagStartClientY);
      if (this.priceAxisTagDrag === 'active') {
        // Konva synthesizes its click from mouseup; a completed scale must not open a picker.
        e.stopPropagation();
        this.callbacks.onViewportChange?.(this.callbacks.getViewport());
      }
      this.reportMouseUp(e);
      this.priceAxisTagDrag = 'none';
      this.resetDragState();
      this.detachWindowDragListeners();
      const bounds = this.container.getBoundingClientRect();
      this.restoreHoverCursorAt(e.clientX - bounds.left, e.clientY - bounds.top);
      this.scheduleRender();
      return;
    }
    this.reportMouseUp(e);

    // Double-click detection — only if mouse didn't move (click, not drag)
    const rect = this.container.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;
    const dx = Math.abs(mouseX - this.state.dragStartX);
    const dy = Math.abs(mouseY - this.state.dragStartY);
    const wasClick = dx < 5 && dy < 5;
    if (this.state.dragMode === 'priceAxisZoom') {
      this.handlePriceAxisZoom(e.clientY - this.priceAxisTagStartClientY);
    } else if (this.state.dragMode === 'timeAxisZoom') {
      this.handleTimeAxisZoom(mouseX);
    }

    // `pointerOverPlot` is false after a drag that left the chart and came back, and after a press before any hover.
    const releasedOverChart = this.pointerOverPlot || (e.target instanceof Node && this.container.contains(e.target));
    if (releasedOverChart && this.isPressOnPlotContent()) this.reportPressedCursor(mouseX, mouseY);

    let wasDrawingDrag = this.state.dragMode === 'drawing';
    this.applyQueuedDrawingDragAt(mouseX, mouseY, 'mouse', getMouseDrawingDragOptions(e));
    if (!wasClick && this.state.dragMode === 'pendingDrawing') {
      const drawingDragOptions = getMouseDrawingDragOptions(e);
      wasDrawingDrag = invokeDrawingDragCallback(
        this.callbacks.onDrawingDragStart,
        this.state.dragStartX,
        this.state.dragStartY,
        'mouse',
        this._pendingMouseDrawingDragStartOptions ?? drawingDragOptions,
      );
      if (wasDrawingDrag) {
        invokeDrawingDragCallback(this.callbacks.onDrawingDragMove, mouseX, mouseY, 'mouse', drawingDragOptions);
      }
    }
    const heldPressDragged =
      this.state.dragMode === 'heldPress' &&
      Math.max(this.heldPressMaxTravel, Math.hypot(dx, dy)) >= HELD_PRESS_TAP_MAX_TRAVEL;
    const plotTap =
      wasClick && !wasDrawingDrag && !heldPressDragged && e.button === 0
        ? this.dispatchPlotTap(mouseX, mouseY, 'mouse', {
            additiveSelection: e.shiftKey || e.metaKey || e.ctrlKey,
            constrainedPlacement: e.shiftKey,
          })
        : null;

    if (this.state.dragMode === 'timeAxisZoom') {
      const now = Date.now();
      const leftClick = wasClick && e.button === 0;
      const doubleClick =
        leftClick && this._lastClickPaneId === TIME_AXIS_CLICK_ID && now - this._lastClickTime < 300;
      if (doubleClick) this.callbacks.onTimeAxisDoubleClick?.();
      this._lastClickTime = leftClick && !doubleClick ? now : 0;
      this._lastClickPaneId = leftClick && !doubleClick ? TIME_AXIS_CLICK_ID : null;
    } else if (
      wasClick &&
      !heldPressDragged &&
      (plotTap?.allowPaneDoubleClick ?? true) &&
      e.button === 0 &&
      this.callbacks.onPaneDoubleClick &&
      this.callbacks.getPaneAtY
    ) {
      const y = mouseY;
      const pane = this.callbacks.getPaneAtY(y);
      if (pane) {
        const now = Date.now();
        if (this._lastClickPaneId === pane.paneId && now - this._lastClickTime < 300) {
          this.callbacks.onPaneDoubleClick(pane.paneId, { x: mouseX, y: mouseY });
          this._lastClickTime = 0;
          this._lastClickPaneId = null;
        } else {
          this._lastClickTime = now;
          this._lastClickPaneId = pane.paneId;
        }
      }
    } else if (!wasClick || heldPressDragged) {
      this._lastClickTime = 0;
      this._lastClickPaneId = null;
    }

    if (this.state.isDragging) {
      if (wasDrawingDrag) {
        this.callbacks.onDrawingDragEnd?.('mouse');
      }
      // Clear the resize highlight when a divider drag ends (the hover mousemove
      // path only clears it if the cursor is still inside the chart).
      if (this.state.dragMode === 'paneDivider') {
        this.callbacks.onPaneDividerHover?.(null);
      }
      const wasHeldPress = this.state.dragMode === 'heldPress';
      this.state.isDragging = false;
      this.state.dragMode = 'none';

      this.restoreHoverCursorAt(mouseX, mouseY);

      // Sync viewport change
      if (!wasDrawingDrag && !wasHeldPress) {
        this.callbacks.onViewportChange?.(this.callbacks.getViewport());
      }
    }

    this.state.dragStartViewport = null;
    this.state.draggedPaneId = null;
    this.state.dragStartPaneYRange = null;
    this.state.dragStartPaneHeight = 0;
    this.state.dragStartAnchorPrice = null;
    this.state.draggedDivider = null;
    this.priceAxisMouseZoomPending = false;
    this._pendingMouseDrawingDragOptions = undefined;
    this._pendingMouseDrawingDragStartOptions = undefined;

    // Remove window listeners
    this.detachWindowDragListeners();
    if (!releasedOverChart) this.reportOwnCursor(null);

    this.scheduleRender();
  }

  private handleMouseLeave(_e: MouseEvent): void {
    if (this.state.isDragging) {
      this.pointerOverPlot = false;
      this.callbacks.onPlotLeave?.();
    } else {
      this._pendingEventType = 'leave';
      this.scheduleInputProcessing();
    }
  }

  private attachWindowDragListeners(): void {
    window.addEventListener('mousemove', this.boundWindowMouseMove);
    window.addEventListener('mouseup', this.boundWindowMouseUp, { capture: true });
    window.addEventListener('blur', this.boundWindowBlur);
  }

  private detachWindowDragListeners(): void {
    window.removeEventListener('mousemove', this.boundWindowMouseMove);
    window.removeEventListener('mouseup', this.boundWindowMouseUp, { capture: true });
    window.removeEventListener('blur', this.boundWindowBlur);
  }

  private attachPointerDragListeners(): void {
    window.addEventListener('pointermove', this.boundWindowPointerMove);
    window.addEventListener('pointerup', this.boundWindowPointerUp);
    window.addEventListener('pointercancel', this.boundWindowPointerCancel);
    window.addEventListener('blur', this.boundWindowBlur);
  }

  private detachPointerDragListeners(): void {
    window.removeEventListener('pointermove', this.boundWindowPointerMove);
    window.removeEventListener('pointerup', this.boundWindowPointerUp);
    window.removeEventListener('pointercancel', this.boundWindowPointerCancel);
    window.removeEventListener('blur', this.boundWindowBlur);
  }

  private resetDragState(): void {
    if (this.priceAxisTagDrag !== 'none') {
      // Escape/blur retires the gesture, but its later release still belongs to it.
      window.addEventListener('mouseup', this.boundCancelledAxisTagRelease, { capture: true, once: true });
      window.addEventListener('mousedown', this.boundNewMousePress, { capture: true, once: true });
    }
    this.priceAxisTagDrag = 'none';
    this.priceAxisTagPassedThreshold = false;
    this.priceAxisMouseZoomPending = false;
    this.state.isDragging = false;
    this.state.dragMode = 'none';
    this.state.dragStartViewport = null;
    this.state.draggedPaneId = null;
    this.state.dragStartPaneYRange = null;
    this.state.dragStartPaneHeight = 0;
    this.state.dragStartAnchorPrice = null;
    this.state.draggedDivider = null;
    this._pendingMouseDrawingDragOptions = undefined;
    this._pendingMouseDrawingDragStartOptions = undefined;
    this.activeDrawingPointerId = null;
  }

  private clearCancelledAxisTagRelease(): void {
    window.removeEventListener('mouseup', this.boundCancelledAxisTagRelease, { capture: true });
    window.removeEventListener('mousedown', this.boundNewMousePress, { capture: true });
  }

  private handleWindowBlur(): void {
    // A zoom glide runs without isDragging — stop it so it doesn't survive the blur.
    this.cancelZoomMomentum();
    if (!this.state.isDragging) return;

    this.reportMouseUp();

    if (this.state.dragMode === 'drawing') {
      this.callbacks.onDrawingDragCancel?.('mouse');
    } else if (
      this.state.dragMode === 'pan' ||
      this.state.dragMode === 'priceAxisZoom' ||
      this.state.dragMode === 'timeAxisZoom'
    ) {
      this.callbacks.onViewportChange?.(this.callbacks.getViewport());
    } else if (this.state.dragMode === 'paneDivider') {
      this.callbacks.onPaneDividerHover?.(null);
    }

    this.resetDragState();
    this.detachWindowDragListeners();
    this.detachPointerDragListeners();
    this.callbacks.onCursorChange?.('crosshair');
    this.scheduleRender();
  }

  private processMouseLeave(): void {
    this.pointerOverPlot = false;
    this.reportOwnCursor(null);
    this.callbacks.onPlotLeave?.();
    if (this.crosshairPinned) return;
    if (!this.state.isDragging) {
      const wasVisible = this.crosshair.visible || this.candleReadout;
      this.crosshair.visible = false;
      this.candleReadout = false;
      if (wasVisible) {
        this.callbacks.onCrossHairVisibilityChange?.(false);
      }
      this.callbacks.onPaneDividerHover?.(null);
      this.scheduleRender();
    }
  }

  /**
   * Document-level mousemove listener to catch fast mouse exits
   * The container's onMouseLeave can miss events when the mouse moves quickly
   */
  private handleDocumentMouseMove(e: MouseEvent): void {
    // Skip if dragging (drag continues via window listeners)
    if (this.state.isDragging) return;
    // A fast exit can skip `mouseleave`, also from a label or candle that hid the crosshair.
    if (this.hasOwnCursor && !(e.target instanceof Node && this.container.contains(e.target))) this.reportOwnCursor(null);
    if (this.crosshairPinned) return;
    // Skip if there is no crosshair or candle readout to clear
    if (!this.crosshair.visible && !this.candleReadout) return;
    // Don't overwrite a higher-priority pending event (move, drag, touchmove)
    // Both container mousemove and document mousemove fire for the same event —
    // container handler sets 'move', we must not clobber it with 'docmove'
    if (this._pendingEventType !== 'none') return;

    this._pendingMouseClientX = e.clientX;
    this._pendingMouseClientY = e.clientY;
    this._pendingEventType = 'docmove';
    this.scheduleInputProcessing();
  }

  private processDocumentMouseMove(): void {
    if (this.state.isDragging) return;
    if (this.crosshairPinned) return;
    if (!this.crosshair.visible && !this.candleReadout) return;

    const rect = this.container.getBoundingClientRect();
    const isInside =
      this._pendingMouseClientX >= rect.left &&
      this._pendingMouseClientX <= rect.right &&
      this._pendingMouseClientY >= rect.top &&
      this._pendingMouseClientY <= rect.bottom;

    if (!isInside) {
      // Mouse is outside container - hide crosshair
      this.crosshair.visible = false;
      this.candleReadout = false;
      this.state.isOverPriceAxis = false;
      this.callbacks.onCrossHairVisibilityChange?.(false);
      this.scheduleRender();
      this.callbacks.onCursorChange?.('crosshair');
    }
  }

  // ============================================================================
  // Private: Wheel Event
  // ============================================================================

  private handleWheel(e: WheelEvent): void {
    e.preventDefault();

    const viewport = this.callbacks.getViewport();
    const dims = this.callbacks.getDimensions();

    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      // Horizontal scroll = pan
      const panAmount = e.deltaX * 0.5;
      const newViewport = this.panViewport(viewport, panAmount, dims.width);
      this.callbacks.onViewportChange?.(newViewport);
      this.scheduleRender();
    } else {
      // Vertical scroll = zoom with inertia: add velocity and let the glide apply it.
      this.zoomVelocity += e.deltaY * WHEEL_ZOOM_IMPULSE;
      this.zoomVelocity = Math.max(-MAX_ZOOM_VELOCITY, Math.min(MAX_ZOOM_VELOCITY, this.zoomVelocity));
      this.startZoomMomentum();
    }
  }

  private startZoomMomentum(): void {
    if (this.zoomMomentumRafId !== null) return; // already gliding

    const step = () => {
      if (Math.abs(this.zoomVelocity) < MIN_ZOOM_VELOCITY) {
        this.zoomVelocity = 0;
        this.zoomMomentumRafId = null;
        // Commit the settled viewport through the external callback.
        this.callbacks.onViewportChange?.(this.callbacks.getViewport());
        this.scheduleRender();
        return;
      }

      const dims = this.callbacks.getDimensions();
      const factor = Math.exp(this.zoomVelocity);
      const newViewport = this.zoomViewport(this.callbacks.getViewport(), factor, dims.width);
      // Fire the external change each frame so the price axis auto-scale refits in real
      // time (the internal path leaves the widget's auto-scale stale during the glide).
      this.callbacks.onViewportChange?.(newViewport);
      this.scheduleRender();

      this.zoomVelocity *= ZOOM_FRICTION;
      // Skip re-scheduling if onViewportChange re-entrantly cancelled the glide.
      if (this.zoomMomentumRafId !== null) {
        this.zoomMomentumRafId = requestAnimationFrame(step);
      }
    };

    this.zoomMomentumRafId = requestAnimationFrame(step);
  }

  private cancelZoomMomentum(): void {
    if (this.zoomMomentumRafId !== null) {
      cancelAnimationFrame(this.zoomMomentumRafId);
      this.zoomMomentumRafId = null;
    }
    this.zoomVelocity = 0;
  }

  // ============================================================================
  // Private: Touch Events
  // ============================================================================

  private handleTouchStart(e: TouchEvent): void {
    if (isChartChromeTarget(e.target)) return;
    // A new touch interrupts an in-flight zoom glide.
    this.cancelZoomMomentum();

    // Track all touches
    for (const touch of Array.from(e.changedTouches)) {
      this.activeTouches.set(touch.identifier, {
        x: touch.clientX,
        y: touch.clientY,
      });
    }

    const rect = this.container.getBoundingClientRect();
    const firstTouch = e.touches[0];
    const x = firstTouch.clientX - rect.left;
    const y = firstTouch.clientY - rect.top;

    const axisTarget = this.callbacks.isOverPriceAxisScaleTarget?.(x, y) ?? false;
    const held = axisTarget ? null : (this.callbacks.holdsPlotPress?.(x, y) ?? null);
    const chartOwnsTouch = this.touchStart !== null &&
      (this.state.dragMode === 'drawing' || this.state.dragMode === 'pendingDrawing' ||
        this.state.dragMode === 'priceAxisZoom' || this.state.dragMode === 'timeAxisZoom' ||
        this.touchPanIntent === 'page');
    this.konvaTouchOwned ||= !chartOwnsTouch && Array.from(e.touches).some((touch) => {
      const tx = touch.clientX - rect.left;
      const ty = touch.clientY - rect.top;
      return (
        !this.callbacks.isOverPriceAxisScaleTarget?.(tx, ty) &&
        (this.callbacks.isOverInteractiveElement?.(tx, ty) ?? false)
      );
    });
    const konvaOwned = this.konvaTouchOwned;
    if (konvaOwned) this.clearLongPressTimer();
    if (held && e.touches.length === 1) {
      this.heldTouchStart = { x, y, time: Date.now(), maxTravel: 0 };
      // A held label still opens its menu on a long press, as it did before it held the press.
      this.clearLongPressTimer();
      if (!konvaOwned) {
        if (e.cancelable) e.preventDefault();
        this.longPressTimer = setTimeout(() => {
          const heldTouch = this.heldTouchStart;
          if (!heldTouch || heldTouch.maxTravel >= TOUCH_TAP_THRESHOLD) return;
          this.heldTouchStart = null;
          this.openTouchHoldMenu(heldTouch.x, heldTouch.y);
        }, LONG_PRESS_DURATION);
      }
      return;
    }
    this.heldTouchStart = null;
    // A second finger joining a held label pinches; one joining a Konva drag (a TP/SL band) does not.
    if (konvaOwned) return;

    if (e.touches.length === 1) {
      // Single touch - start potential drag or long-press
      const drawingDragOptions = getTouchDrawingDragOptions(firstTouch);
      this.touchStart = { x, y, time: Date.now(), drawingDragOptions };
      this.isTouchDragging = false;
      this.touchAxisScaleStartClientY = firstTouch.clientY;
      this.touchAxisScalePassedThreshold = false;
      this.touchPanIntent = 'pending';
      this.touchYPanUnlocked = false;

      const dims = this.callbacks.getDimensions();
      const isOverPriceAxis = x >= dims.width - dims.priceAxisWidth;
      const overTimeAxis = !axisTarget && this.isOverTimeAxis(x, y, dims);

      const drawingDragPending =
        !axisTarget &&
        !overTimeAxis &&
        invokeDrawingDragCallback(this.callbacks.onDrawingDragPending, x, y, 'touch', drawingDragOptions);
      const drawingDragStarted =
        !axisTarget &&
        !overTimeAxis &&
        !drawingDragPending &&
        invokeDrawingDragCallback(this.callbacks.onDrawingDragStart, x, y, 'touch', drawingDragOptions);

      const viewport = this.callbacks.getViewport();
      this.state.dragStartX = x;
      this.state.dragStartY = y;
      this.state.dragStartViewport = { ...viewport };
      this.state.dragMode = drawingDragPending
        ? 'pendingDrawing'
        : drawingDragStarted
          ? 'drawing'
          : isOverPriceAxis
            ? 'priceAxisZoom'
            : overTimeAxis
              ? 'timeAxisZoom'
              : 'pan';
      // Hit-tested drawing and axis gestures already have an explicit owner.
      if (this.state.dragMode !== 'pan') this.touchPanIntent = 'chart';
      // Save crosshair position at touch start for tracking during drag
      this.state.dragStartCrosshairX = this.crosshair.x;
      this.state.dragStartCrosshairY = this.crosshair.y;

      // Track which pane the touch started in (for both pan and price-axis zoom)
      if (this.callbacks.getPaneAtY) {
        const pane = this.callbacks.getPaneAtY(y);
        if (pane) {
          this.state.draggedPaneId = pane.paneId;
          this.state.dragStartPaneYRange = { yMin: pane.yMin, yMax: pane.yMax };
          this.state.dragStartPaneHeight = pane.paneHeight;
          this.state.dragStartAnchorPrice =
            isOverPriceAxis && pane.paneId === 'main'
              ? (this.callbacks.getPriceFromY?.(y) ?? (pane.yMin + pane.yMax) / 2)
              : (pane.yMin + pane.yMax) / 2;
          if (isOverPriceAxis && !drawingDragStarted) {
            this.touchYPanUnlocked = true; // Allow Y-axis zooming immediately for price axis drag
          }
        }
      }

      // Start long-press timer for context menu
      this.clearLongPressTimer();
      if (!drawingDragStarted) {
        this.longPressTimer = setTimeout(() => {
          if (!this.isTouchDragging && this.touchStart) {
            this.openTouchHoldMenu(x, y);
          }
        }, LONG_PRESS_DURATION);
      }
    } else if (
      e.touches.length === 2 &&
      this.touchPanIntent !== 'page' &&
      this.state.dragMode !== 'drawing' &&
      this.state.dragMode !== 'pendingDrawing'
    ) {
      // Two touches - prepare for pinch zoom
      this.clearLongPressTimer();
      const touch1 = e.touches[0];
      const touch2 = e.touches[1];
      this.pinchStartDistance = Math.hypot(touch2.clientX - touch1.clientX, touch2.clientY - touch1.clientY);
      this.pinchStartViewport = { ...this.callbacks.getViewport() };
      if (this.touchStart) this.touchStart.pinched = true;
      this.touchPanIntent = 'chart';
    }
    if (this.touchPanIntent === 'chart' && e.cancelable) e.preventDefault();
  }

  private handleTouchMove(e: TouchEvent): void {
    const heldTouch = this.heldTouchStart;
    const movedTouch = e.touches[0];
    if (heldTouch && movedTouch) {
      const rect = this.container.getBoundingClientRect();
      heldTouch.maxTravel = Math.max(
        heldTouch.maxTravel,
        Math.hypot(movedTouch.clientX - rect.left - heldTouch.x, movedTouch.clientY - rect.top - heldTouch.y),
      );
    }
    // Update tracked touches synchronously (needed for state consistency)
    for (const touch of Array.from(e.changedTouches)) {
      this.activeTouches.set(touch.identifier, {
        x: touch.clientX,
        y: touch.clientY,
      });
    }

    if (this.touchPanIntent === 'page') return;
    if (e.touches.length === 1 && this.touchStart) {
      if (
        this.state.dragMode === 'priceAxisZoom' &&
        Math.abs(e.touches[0].clientY - this.touchAxisScaleStartClientY) > TOUCH_TAP_THRESHOLD
      ) {
        this.touchAxisScalePassedThreshold = true;
        this.clearLongPressTimer();
      }
      if (this.state.dragMode === 'pan' && this.touchPanIntent === 'pending') {
        const rect = this.container.getBoundingClientRect();
        const dx = e.touches[0].clientX - rect.left - this.touchStart.x;
        const dy = e.touches[0].clientY - rect.top - this.touchStart.y;
        if (Math.hypot(dx, dy) <= TOUCH_TAP_THRESHOLD) return;
        this.clearLongPressTimer();
        // Latch ownership before RAF: vertical intent belongs to the page.
        this.touchPanIntent = e.cancelable && Math.abs(dx) > Math.abs(dy) ? 'chart' : 'page';
        if (this.touchPanIntent === 'page') {
          this.isTouchDragging = true;
          return;
        }
      }
    } else if ((e.touches.length !== 2 || !this.pinchStartViewport) && this.touchPanIntent !== 'chart') {
      return;
    }

    // Claimed drawing/axis gestures, horizontal pans and pinches cancel synchronously.
    if (e.cancelable) e.preventDefault();

    // Store touch event data and defer heavy processing to RAF
    this._pendingTouchEvent = e;
    this._pendingEventType = 'touchmove';
    this.scheduleInputProcessing();
  }

  private processTouchMove(e: TouchEvent): void {
    if (this.konvaTouchOwned || this.touchPanIntent === 'page') return;
    const rect = this.container.getBoundingClientRect();

    if (e.touches.length === 1 && this.touchStart) {
      // Single touch drag
      const touch = e.touches[0];
      const x = touch.clientX - rect.left;
      const y = touch.clientY - rect.top;
      const drawingDragOptions = getTouchDrawingDragOptions(touch);

      const dx = x - this.state.dragStartX;
      const axisScale = this.state.dragMode === 'priceAxisZoom';
      const dy = axisScale ? touch.clientY - this.touchAxisScaleStartClientY : y - this.state.dragStartY;
      const distance = Math.hypot(x - this.touchStart.x, y - this.touchStart.y);

      const moved = axisScale
        ? this.touchAxisScalePassedThreshold || Math.abs(dy) > TOUCH_TAP_THRESHOLD
        : distance > TOUCH_TAP_THRESHOLD;
      if (moved) {
        if (!this.isTouchDragging && this.state.dragMode === 'priceAxisZoom') {
          this.callbacks.onAutoScaleDisabled?.(this.state.draggedPaneId ?? 'main');
        }
        this.isTouchDragging = true;
        this.clearLongPressTimer();
        this.state.isDragging = true;
        if (this.isPressOnPlotContent()) this.reportPressedCursor(x, y);

        if (this.state.dragMode === 'pendingDrawing') {
          if (
            invokeDrawingDragCallback(
              this.callbacks.onDrawingDragStart,
              this.state.dragStartX,
              this.state.dragStartY,
              'touch',
              this.touchStart.drawingDragOptions,
            )
          ) {
            this.state.dragMode = 'drawing';
            invokeDrawingDragCallback(this.callbacks.onDrawingDragMove, x, y, 'touch', drawingDragOptions);
            this.scheduleRender();
          }
        } else if (this.state.dragMode === 'drawing') {
          invokeDrawingDragCallback(this.callbacks.onDrawingDragMove, x, y, 'touch', drawingDragOptions);
          this.scheduleRender();
        } else if (this.state.dragMode === 'priceAxisZoom') {
          this.handlePriceAxisZoom(dy);
        } else if (this.state.dragMode === 'timeAxisZoom') {
          this.handleTimeAxisZoom(x);
        } else if (this.touchCrosshairLocked) {
          // Move crosshair proportionally
          const rawX = this.touchCrosshairPosition.x + dx;
          const rawY = this.touchCrosshairPosition.y + dy;
          const point = this.callbacks.snapCrosshairPoint?.(rawX, rawY) ?? { x: rawX, y: rawY };
          this.crosshair.x = point.x;
          this.crosshair.y = point.y;
          this.reportOwnCursor(point);
          this.callbacks.onCrossHairMoved?.(point.x, point.y);
        } else {
          this.handlePan(dx, dy);
          // Update crosshair to follow data during touch pan
          this.crosshair.x = this.state.dragStartCrosshairX + dx;
          this.crosshair.y = this.state.dragStartCrosshairY + dy;
          if (this.crosshair.visible) this.reportOwnCursor(this.crosshair);
          this.callbacks.onCrossHairMoved?.(this.crosshair.x, this.crosshair.y);
        }
      }
    } else if (
      e.touches.length === 2 &&
      this.pinchStartViewport &&
      this.state.dragMode !== 'drawing' &&
      this.state.dragMode !== 'pendingDrawing'
    ) {
      // Pinch zoom
      this.clearLongPressTimer();
      const touch1 = e.touches[0];
      const touch2 = e.touches[1];
      const currentDistance = Math.hypot(touch2.clientX - touch1.clientX, touch2.clientY - touch1.clientY);

      if (this.pinchStartDistance > 0) {
        // Scale inverted: spreading fingers zooms out (shows more data)
        const scale = this.pinchStartDistance / currentDistance;
        const dims = this.callbacks.getDimensions();
        const newViewport = this.zoomViewport(this.pinchStartViewport, scale, dims.width, 'center');
        const updateViewport = this.callbacks.onViewportChangeInternal ?? this.callbacks.onViewportChange;
        updateViewport?.(newViewport);
      }
    }
    // handlePan/handlePriceAxisZoom/onViewportChange/onCrossHairMoved schedule render
  }

  private handleTouchEnd(e: TouchEvent): void {
    const cancelDefault =
      e.type === 'touchend' &&
      this.touchPanIntent !== 'page' &&
      (this.touchStart !== null || this.pinchStartViewport !== null);
    const endedTouches = Array.from(e.changedTouches);
    // Remove ended touches
    for (const touch of endedTouches) {
      this.activeTouches.delete(touch.identifier);
    }

    this.clearLongPressTimer();

    const heldTouchStart = this.heldTouchStart;
    this.heldTouchStart = null;
    if (e.touches.length === 0 && heldTouchStart && e.type === 'touchend') {
      const changedTouch = endedTouches[0];
      const rect = this.container.getBoundingClientRect();
      const endX = changedTouch ? changedTouch.clientX - rect.left : heldTouchStart.x;
      const endY = changedTouch ? changedTouch.clientY - rect.top : heldTouchStart.y;
      const travelled = Math.max(heldTouchStart.maxTravel, Math.hypot(endX - heldTouchStart.x, endY - heldTouchStart.y));
      if (travelled >= HELD_PRESS_TAP_MAX_TRAVEL) {
        this._lastClickTime = 0;
        this._lastClickPaneId = null;
      }
      if (Date.now() - heldTouchStart.time < TOUCH_TAP_TIMEOUT && travelled < HELD_PRESS_TAP_MAX_TRAVEL) {
        this.handleTap(heldTouchStart.x, heldTouchStart.y);
      }
    }

    if (e.touches.length === 0 && this.touchStart) {
      const endTime = Date.now();
      const duration = endTime - this.touchStart.time;
      const changedTouch = endedTouches[0];
      const rect = this.container.getBoundingClientRect();
      const endX = changedTouch ? changedTouch.clientX - rect.left : this.touchStart.x;
      const endY = changedTouch ? changedTouch.clientY - rect.top : this.touchStart.y;
      const drawingDragOptions = changedTouch ? getTouchDrawingDragOptions(changedTouch) : undefined;
      const endDistance = Math.hypot(endX - this.touchStart.x, endY - this.touchStart.y);

      const axisDeltaY = changedTouch ? changedTouch.clientY - this.touchAxisScaleStartClientY : 0;
      if (
        this.state.dragMode === 'priceAxisZoom' &&
        (this.isTouchDragging || this.touchAxisScalePassedThreshold || Math.abs(axisDeltaY) > TOUCH_TAP_THRESHOLD)
      ) {
        if (!this.isTouchDragging) this.callbacks.onAutoScaleDisabled?.(this.state.draggedPaneId ?? 'main');
        this.isTouchDragging = true;
        this.state.isDragging = true;
        if (e.type === 'touchend' && this.pinchStartViewport === null) this.handlePriceAxisZoom(axisDeltaY);
        // Konva synthesizes tap from touchend even after movement on a non-draggable tag.
        e.stopPropagation();
      }

      if (e.type === 'touchend' && changedTouch) this.applyQueuedDrawingDragAt(endX, endY, 'touch', drawingDragOptions);

      if (
        !this.isTouchDragging &&
        e.type === 'touchend' &&
        endDistance > TOUCH_TAP_THRESHOLD &&
        this.state.dragMode === 'pendingDrawing' &&
        invokeDrawingDragCallback(
          this.callbacks.onDrawingDragStart,
          this.state.dragStartX,
          this.state.dragStartY,
          'touch',
          this.touchStart.drawingDragOptions,
        )
      ) {
        this.isTouchDragging = true;
        this.state.isDragging = true;
        this.state.dragMode = 'drawing';
        invokeDrawingDragCallback(this.callbacks.onDrawingDragMove, endX, endY, 'touch', drawingDragOptions);
      }

      if (
        !this.isTouchDragging &&
        !this.touchStart.pinched &&
        e.type === 'touchend' &&
        duration < TOUCH_TAP_TIMEOUT &&
        !this.konvaTouchOwned &&
        endDistance <= TOUCH_TAP_THRESHOLD
      ) {
        // This was a tap, not a drag
        if (!this.callbacks.isOverInteractiveElement?.(this.touchStart.x, this.touchStart.y)) {
          this.handleTap(this.touchStart.x, this.touchStart.y);
        }
      } else if (this.state.isDragging) {
        if (this.state.dragMode === 'drawing') {
          if (e.type === 'touchcancel') {
            this.reportOwnCursor(null);
            this.callbacks.onDrawingDragCancel?.('touch');
          } else {
            this.reportPressedCursor(endX, endY, true);
            this.callbacks.onDrawingDragEnd?.('touch');
          }
        } else {
          // Drag ended - sync viewport
          this.callbacks.onViewportChange?.(this.callbacks.getViewport());
        }
      }

      this.touchStart = null;

      this.state.isDragging = false;
      this.state.dragMode = 'none';
      this.state.dragStartViewport = null;
      this.state.draggedPaneId = null;
      this.state.dragStartPaneYRange = null;
      this.state.dragStartPaneHeight = 0;
      this.state.dragStartAnchorPrice = null;
      this.state.draggedDivider = null;
    }

    // A pinch zooms through the internal callback only; its release publishes the result
    // so the widget's next write does not snap the zoom back (AGT-416).
    if (e.touches.length < 2 && this.pinchStartViewport) {
      this.callbacks.onViewportChange?.(this.callbacks.getViewport());
    }

    // Reset pinch state when going from 2 to 1 touch
    if (e.touches.length === 1) {
      this.pinchStartDistance = 0;
      this.pinchStartViewport = null;
      // Re-initialize drag from current position
      const touch = e.touches[0];
      const rect = this.container.getBoundingClientRect();
      const pane = this.callbacks.getPaneAtY?.(this.touchStart?.y ?? this.state.dragStartY);
      const viewport = this.callbacks.getViewport();
      if (this.state.dragMode === 'priceAxisZoom') {
        const range =
          this.state.draggedPaneId === 'main'
            ? { yMin: viewport.priceMin, yMax: viewport.priceMax }
            : pane?.paneId === this.state.draggedPaneId ? pane : null;
        if (range) {
          this.state.dragStartPaneYRange = { yMin: range.yMin, yMax: range.yMax };
          this.state.dragStartAnchorPrice =
            this.state.draggedPaneId === 'main'
              ? (this.callbacks.getPriceFromY?.(touch.clientY - rect.top) ?? (range.yMin + range.yMax) / 2)
              : (range.yMin + range.yMax) / 2;
        }
      }
      this.state.dragStartX = touch.clientX - rect.left;
      this.state.dragStartY = touch.clientY - rect.top;
      this.touchAxisScaleStartClientY = touch.clientY;
      this.touchAxisScalePassedThreshold = false;
      this.state.dragStartViewport = { ...this.callbacks.getViewport() };
    }

    if (e.touches.length === 0) {
      this.konvaTouchOwned = false;
      this.touchPanIntent = 'pending';
      this.pinchStartDistance = 0;
      this.pinchStartViewport = null;
      if (this._pendingEventType === 'touchmove') {
        this._pendingTouchEvent = null;
        this._pendingEventType = 'none';
      }
    }
    if (cancelDefault && e.cancelable) e.preventDefault();
    this.scheduleRender();
  }

  /**
   * Hands a click or tap on the plot to the layer engine. Chrome (the price and time axes, a pane
   * divider, the crosshair's "+") is resolved first and never reaches it: null. The top bar is a
   * DOM element and takes its own events, so the band under it is plot here (TEAL-417).
   */
  private dispatchPlotTap(
    x: number,
    y: number,
    source: 'mouse' | 'touch',
    options?: DrawingInputEventOptions,
  ): PlotTapResult | null {
    const dims = this.callbacks.getDimensions();
    const overPriceAxis = x >= dims.width - dims.priceAxisWidth;
    const overTimeAxis = y > dims.height - dims.timeAxisHeight;
    if (overPriceAxis || overTimeAxis || this.callbacks.getDividerAtY?.(y) || this.callbacks.isOverCrosshairChrome?.(x, y)) {
      return null;
    }
    return this.callbacks.onPlotTap?.(x, y, source, options) ?? null;
  }

  private handleTap(x: number, y: number): void {
    const plotTap = this.dispatchPlotTap(x, y, 'touch');
    if (plotTap?.target === 'drawingTool') this.reportPressedCursor(x, y, true);
    if (plotTap && !plotTap.allowPaneDoubleClick) {
      this.scheduleRender();
      return;
    }

    // Double-tap detection for touch
    if (this.callbacks.onPaneDoubleClick && this.callbacks.getPaneAtY) {
      const pane = this.callbacks.getPaneAtY(y);
      if (pane) {
        const now = Date.now();
        if (this._lastClickPaneId === pane.paneId && now - this._lastClickTime < 300) {
          this.callbacks.onPaneDoubleClick(pane.paneId, { x, y }, 'touch');
          // Reset to prevent triple-tap
          this._lastClickTime = 0;
          this._lastClickPaneId = null;
          this.scheduleRender();
          return;
        }
        this._lastClickTime = now;
        this._lastClickPaneId = pane.paneId;
      }
    }

    // Chrome, or a label, drawing or candle that took the tap, keeps it: the crosshair is the canvas's.
    if (!plotTap || plotTap.target !== 'canvas') {
      this.scheduleRender();
      return;
    }

    // The canvas's tap: toggle the locked crosshair.
    if (this.touchCrosshairLocked) {
      this.touchCrosshairLocked = false;
      this.crosshair.visible = false;
      this.reportOwnCursor(null);
    } else {
      const point = this.callbacks.snapCrosshairPoint?.(x, y) ?? { x, y };
      this.touchCrosshairLocked = true;
      this.crosshair.visible = true;
      this.crosshair.x = point.x;
      this.crosshair.y = point.y;
      this.touchCrosshairPosition = { x, y };
      this.reportOwnCursor(point);
      this.callbacks.onCrossHairMoved?.(point.x, point.y);
    }

    this.scheduleRender();
  }

  // ============================================================================
  // Private: Context Menu
  // ============================================================================

  private handleContextMenu(e: MouseEvent): void {
    e.preventDefault();
    e.stopPropagation();

    const rect = this.container.getBoundingClientRect();
    const dims = this.callbacks.getDimensions();
    // CSS scaling changes the client bounds, while pane and axis geometry stays in chart pixels.
    const x = (e.clientX - rect.left) * (rect.width > 0 ? dims.width / rect.width : 1);
    const y = (e.clientY - rect.top) * (rect.height > 0 ? dims.height / rect.height : 1);

    // A touch hold the browser reports itself: this menu replaces the long-press timer's.
    if (this.activeTouches.size > 0) this.clearLongPressTimer();
    if (this.callbacks.onTradingLineContextMenu?.(x, y, e.clientX, e.clientY)) return;
    this.openContextMenuAt(x, y, e.clientX, e.clientY, dims);
  }

  private openTouchHoldMenu(x: number, y: number): void {
    const rect = this.container.getBoundingClientRect();
    this.openContextMenuAt(x, y, rect.left + x, rect.top + y);
  }

  /** Right-click and long-press share this: the price axis gets its scale menu (TEAL-852). */
  private openContextMenuAt(
    x: number,
    y: number,
    clientX: number,
    clientY: number,
    dims = this.callbacks.getDimensions(),
  ): void {
    if (
      x >= dims.width - dims.priceAxisWidth &&
      x <= dims.width &&
      this.callbacks.onPriceAxisContextMenu?.(x, y, clientX, clientY)
    ) {
      return;
    }
    const point = this.callbacks.snapCrosshairPoint?.(x, y) ?? { x, y };
    const price = this.callbacks.getPriceFromY?.(point.y) ?? 0;
    const time = this.callbacks.getTimeFromX?.(point.x) ?? 0;

    this.callbacks.onContextMenu?.(x, y, price, time, { x: clientX, y: clientY });
  }

  // ============================================================================
  // Private: Keyboard Events
  // ============================================================================

  private handleKeyDown(e: KeyboardEvent): void {
    if (e.key === 'Escape' && this.state.isDragging) {
      // Cancel drag and revert viewport
      if (this.state.dragMode === 'drawing') {
        this.callbacks.onDrawingDragCancel?.('mouse');
      } else if (this.state.dragMode === 'paneDivider') {
        this.callbacks.onPaneDividerHover?.(null);
      }

      if (this.state.dragStartViewport) {
        this.callbacks.onViewportChange?.(this.state.dragStartViewport);
      }

      this.reportMouseUp();
      this.resetDragState();
      this.detachWindowDragListeners();

      this.scheduleRender();
    }
  }

  // ============================================================================
  // Private: Pan & Zoom Helpers
  // ============================================================================

  private handlePan(dx: number, dy: number): void {
    if (!this.state.dragStartViewport || !this.state.dragStartPaneYRange || !this.state.draggedPaneId) return;

    const viewport = this.callbacks.getViewport();
    const dims = this.callbacks.getDimensions();

    // Calculate time per pixel (horizontal)
    const timeRange = this.state.dragStartViewport.endTime - this.state.dragStartViewport.startTime;
    const msPerPixel = timeRange / dims.width;

    // Pan by time delta (horizontal) - affects all panes
    const timePanned = -dx * msPerPixel;
    const newStartTime = this.state.dragStartViewport.startTime + timePanned;
    const newEndTime = this.state.dragStartViewport.endTime + timePanned;

    // Calculate price per pixel using the actual pane height (not full chart height)
    const { yMin: startYMin, yMax: startYMax } = this.state.dragStartPaneYRange;
    const priceRange = startYMax - startYMin;
    // Panes are laid out from y=0, under the transparent top bar, so topMargin is not subtracted.
    const paneHeight = this.state.dragStartPaneHeight || dims.height - dims.timeAxisHeight;
    const pricePerPixel = priceRange / paneHeight;

    // Pan by price delta (vertical) - inverted because Y increases downward
    const pricePanned = dy * pricePerPixel;
    const newPriceMin = startYMin + pricePanned;
    const newPriceMax = startYMax + pricePanned;

    // Use internal callback during drag to avoid triggering external callbacks
    // This matches React version behavior - viewport ref is updated directly during drag,
    // external callback is only called at drag end
    const updateViewport = this.callbacks.onViewportChangeInternal ?? this.callbacks.onViewportChange;

    let nextViewport: Viewport;
    if (this.state.draggedPaneId === 'main' && !this.callbacks.isAutoScale?.('main')) {
      // Update viewport for main pane (horizontal + vertical)
      // When auto-scale is active, skip vertical — auto-scale will recalculate price axis
      nextViewport = {
        ...viewport,
        startTime: newStartTime,
        endTime: newEndTime,
        priceMin: newPriceMin,
        priceMax: newPriceMax,
      };
    } else {
      // Time is a property of the whole chart, so it moves here whatever pane the
      // drag started in.
      nextViewport = {
        ...viewport,
        startTime: newStartTime,
        endTime: newEndTime,
      };

      // The vertical half belongs to the pane the drag started in, and to that
      // pane alone. Dropping it — which is what used to happen — left an
      // indicator pane unable to be moved through its own values at all.
      // Only on real vertical movement: a sideways pan must not pin the pane
      // against auto-scale as a side effect.
      if (this.state.draggedPaneId !== 'main' && dy !== 0) {
        this.callbacks.onAutoScaleDisabled?.(this.state.draggedPaneId);
        this.callbacks.onPaneYRangeChange?.(this.state.draggedPaneId, newPriceMin, newPriceMax);
      }
    }

    // Request more bars for the viewport we are moving toward, not the previous committed viewport.
    if (newStartTime < this.state.dragStartViewport.startTime) {
      this.callbacks.onRequestMoreBars?.('left', { viewport: nextViewport });
    }

    updateViewport?.(nextViewport);
  }

  private handlePriceAxisZoom(dy: number): void {
    if (!this.state.dragStartViewport || !this.state.dragStartPaneYRange || !this.state.draggedPaneId) return;
    if (this.priceAxisTagDrag === 'pending') {
      if (!this.priceAxisTagPassedThreshold && Math.abs(dy) < 5) return;
      this.priceAxisTagDrag = 'active';
      this.callbacks.onAutoScaleDisabled?.(this.state.draggedPaneId);
    }
    if (this.priceAxisMouseZoomPending) {
      if (Math.abs(dy) < PRICE_AXIS_MOUSE_DRAG_THRESHOLD) return;
      this.priceAxisMouseZoomPending = false;
      this.callbacks.onAutoScaleDisabled?.(this.state.draggedPaneId);
    }

    const { yMin: startPriceMin, yMax: startPriceMax } = this.state.dragStartPaneYRange;
    const scaledViewport = scaleViewportPricesFromAxisDrag(
      {
        startTime: this.state.dragStartViewport.startTime,
        endTime: this.state.dragStartViewport.endTime,
        priceMin: startPriceMin,
        priceMax: startPriceMax,
      },
      {
        deltaY: dy,
        anchorPrice: this.state.dragStartAnchorPrice ?? (startPriceMin + startPriceMax) / 2,
      },
    );
    const newPriceMin = scaledViewport.priceMin;
    const newPriceMax = scaledViewport.priceMax;

    // Use internal callback during drag to avoid triggering external callbacks
    const updateViewport = this.callbacks.onViewportChangeInternal ?? this.callbacks.onViewportChange;

    if (this.state.draggedPaneId === 'main') {
      // Update viewport for main pane
      const viewport = this.callbacks.getViewport();
      updateViewport?.({
        ...viewport,
        priceMin: newPriceMin,
        priceMax: newPriceMax,
      });
    } else {
      // Update pane Y overrides for indicator panes
      this.callbacks.onPaneYRangeChange?.(this.state.draggedPaneId, newPriceMin, newPriceMax);
    }
  }

  /**
   * Scales bars about the right edge, where `endTime` sits: the time axis runs under the price
   * axis, so that is the container's right edge. The time under the press stays under the pointer,
   * as in TradingView, so dragging right compresses bars and dragging left stretches them.
   */
  private handleTimeAxisZoom(x: number): void {
    const startViewport = this.state.dragStartViewport;
    if (!startViewport) return;

    const dims = this.callbacks.getDimensions();
    const contentWidth = dims.width - dims.leftMargin;
    const startDistance = Math.min(contentWidth, dims.width - this.state.dragStartX);
    const distance = Math.min(contentWidth, dims.width - x);
    if (startDistance <= 0 || distance <= 0) return;

    const timeRange = ((startViewport.endTime - startViewport.startTime) * startDistance) / distance;
    const nextViewport = this.clampZoomTimeRange(
      {
        ...this.callbacks.getViewport(),
        startTime: startViewport.endTime - timeRange,
        endTime: startViewport.endTime,
      },
      dims.width,
      'right',
    );

    if (nextViewport.startTime < startViewport.startTime) {
      this.callbacks.onRequestMoreBars?.('left', { viewport: nextViewport });
    }

    const updateViewport = this.callbacks.onViewportChangeInternal ?? this.callbacks.onViewportChange;
    updateViewport?.(nextViewport);
  }

  private handlePaneDividerDrag(y: number): void {
    const divider = this.state.draggedDivider;
    if (!divider) return;

    const dims = this.callbacks.getDimensions();
    // Panes are laid out over height - timeAxisHeight (computePaneGeometry topOffset: 0,
    // matching the renderer), so the drag ratio + highlight advance on that same basis.
    const availableHeight = dims.height - dims.timeAxisHeight;

    // Calculate the delta in pixels from drag start
    const dy = y - this.state.dragStartY;

    // Convert to ratio change (positive dy = move divider down = pane above gets bigger)
    const ratioChange = dy / availableHeight;

    // Calculate combined ratio of both panes (they share the space)
    const combinedRatio = divider.paneAboveRatio + divider.paneBelowRatio;

    // Calculate new ratios ensuring minimum pane height (10% of combined)
    const minRatio = combinedRatio * 0.1;
    let newAboveRatio = divider.paneAboveRatio + ratioChange;
    let newBelowRatio = divider.paneBelowRatio - ratioChange;

    // Clamp to minimum
    if (newAboveRatio < minRatio) {
      newAboveRatio = minRatio;
      newBelowRatio = combinedRatio - minRatio;
    }
    if (newBelowRatio < minRatio) {
      newBelowRatio = minRatio;
      newAboveRatio = combinedRatio - minRatio;
    }

    // Notify of height change
    this.callbacks.onPaneHeightsChange?.([
      { paneId: divider.paneAboveId, heightRatio: newAboveRatio },
      { paneId: divider.paneBelowId, heightRatio: newBelowRatio },
    ]);

    // Keep the resize highlight on the divider as it moves (clamped by min ratios).
    const newDividerY = divider.y + (newAboveRatio - divider.paneAboveRatio) * availableHeight;
    this.callbacks.onPaneDividerHover?.({ ...divider, y: newDividerY });
  }

  private panViewport(viewport: Viewport, pixelDelta: number, width: number): Viewport {
    const timeRange = viewport.endTime - viewport.startTime;
    const msPerPixel = timeRange / width;
    const timePanned = pixelDelta * msPerPixel;

    const newStartTime = viewport.startTime + timePanned;
    const newEndTime = viewport.endTime + timePanned;

    const nextViewport = {
      ...viewport,
      startTime: newStartTime,
      endTime: newEndTime,
    };

    // Request more bars if panning left
    if (timePanned < 0) {
      this.callbacks.onRequestMoreBars?.('left', { viewport: nextViewport });
    }

    return nextViewport;
  }

  private zoomViewport(
    viewport: Viewport,
    factor: number,
    width: number,
    anchor: 'right' | 'center' = 'right',
  ): Viewport {
    const newTimeRange = (viewport.endTime - viewport.startTime) * factor;
    // Wheel/momentum anchor on the far right edge (endTime fixed); pinch stays centered.
    let newStartTime: number;
    let newEndTime: number;
    if (anchor === 'center') {
      const center = (viewport.startTime + viewport.endTime) / 2;
      newStartTime = center - newTimeRange / 2;
      newEndTime = center + newTimeRange / 2;
    } else {
      newEndTime = viewport.endTime;
      newStartTime = newEndTime - newTimeRange;
    }

    const nextViewport = {
      ...viewport,
      startTime: newStartTime,
      endTime: newEndTime,
    };
    const constrainedViewport = this.clampZoomTimeRange(nextViewport, width, anchor);

    // Request more bars if zooming out left
    if (constrainedViewport.startTime < viewport.startTime) {
      this.callbacks.onRequestMoreBars?.('left', { viewport: constrainedViewport });
    }

    return constrainedViewport;
  }

  // ============================================================================
  // Private: Helpers
  // ============================================================================

  private clampZoomTimeRange(viewport: Viewport, width: number, anchor: 'right' | 'center'): Viewport {
    const intervalMs = this.callbacks.getIntervalMs?.();
    if (!intervalMs) return viewport;

    const dims = this.callbacks.getDimensions();
    const plotWidth = Math.max(1, (width || dims.width) - dims.leftMargin - dims.priceAxisWidth);
    return clampViewportTimeRange({
      viewport,
      intervalMs,
      plotWidth,
      anchor,
    });
  }

  private clearLongPressTimer(): void {
    if (this.longPressTimer) {
      clearTimeout(this.longPressTimer);
      this.longPressTimer = null;
    }
  }

  private scheduleRender(): void {
    if (this.renderScheduled) return;
    this.renderScheduled = true;

    requestAnimationFrame(() => {
      this.renderScheduled = false;
      this.callbacks.onRender?.();
    });
  }
}
