/**
 * PriceLineManager - Vanilla Konva class for rendering price lines
 *
 * Handles rendering and interaction for:
 * - Order lines (draggable)
 * - Position lines with TP/SL buttons
 * - Crosshair horizontal/vertical lines
 * - Price axis labels
 */
import type { BracketDragScale } from '../rendering/bracketDragPreview';
import type { ChartLabelButton, ChartMargins, PriceLineLabelBounds, RenderOptions } from '../types';
import type { WebOverlayHostFactory } from '../ui/OverlayHost';
import { ContextMenu } from '../ui/ContextMenu';
import { isTradeAxisTag, placeHeldAxisTag } from '../rendering/tradeAxisTagLayout';
import { buildTradeAxisTagPickerItems, TRADE_AXIS_TAG_OVERFLOW_MENU_LABEL } from './tradeAxisTagPicker';

import Konva from 'konva';

import { TRADE_LINE_ACCENT_RAIL_WIDTH, TRADE_LINE_DOTTED_DASH_PATTERN } from '../constants';
import { PRICE_AXIS_RIGHT_PADDING } from '../types';
import { countdownTargetMs } from '../utils/countdownTarget';
import { resolvePriceLineAxisTagDomain, WEB_PRICE_AXIS_TAG_SIZING } from '../utils/priceAxisTagSizing';
import { resolvePriceAxisTagStyle } from '../utils/priceAxisTagStyle';
import { getTradeLineCheckIconPoints, isTradeLineSubmitIcon } from '../utils/tradeLineButtonIcon';
import { getTradeLineLabelHeight, resolveTradeLineFont } from '../utils/tradeLineFont';
import { splitTradeLineButtonsForDisplay } from '../utils/tradeLineLabel';
import { isBracketScaleSelected } from './bracketScale';
import {
  calculatePartialBracketPercent,
  calculatePartialBracketScalePercent,
  normalizePartialBracketPercents,
  resolvePartialBracketScaleStep,
} from './partialBrackets';
import { isDragRelease, isLonePress, isMultiTouch, isSecondaryMousePress } from './lonePress';
import { resolveTradingLineRowHitRect } from './tradingLineHitGeometry';

// ============================================================================
// Types
// ============================================================================

export type PriceLineHoverHitKind = 'interactive' | 'passive' | null;

export interface PriceLineManagerOptions {
  /** Konva layer to render on */
  layer: Konva.Layer;
  renderOptions?: Partial<RenderOptions>;
  overlayHost?: WebOverlayHostFactory;
  /** Chart dimensions */
  width: number;
  height: number;
  /** Chart margins */
  margins: ChartMargins;
  /** Convert Y coordinate to price */
  yToPrice: (y: number) => number;
  /** Convert price to Y coordinate */
  priceToY: (price: number) => number;
  /** Render a price the way the axis tags render it, at the tick's decimals. */
  formatPrice?: (price: number) => string;
  /**
   * Widen a line's axis tag to fit text and report the width to use. Grow-only,
   * and shared with the render pass, so a tag never narrows again.
   */
  growPriceAxisTagWidth?: (bound: PriceLineLabelBounds, text: string) => number;
  /** Optional hosted input ownership gate; ordinary hosts retain existing behavior. */
  acceptPointerEvent?: (
    event: Event | undefined,
    node: Konva.Node,
    phase: 'down' | 'start' | 'move' | 'end',
  ) => boolean;
  /** The visible price scale in layer y, or null while it is hidden. A drag dropped off it moves nothing. */
  getPriceScaleBounds?: () => { top: number; bottom: number } | null;
  /** Callback when order is moved via drag (final) */
  onOrderMove?: (orderId: string, newPrice: number) => void;
  /** Fires after every order drag, including unchanged or cancelled releases. */
  onOrderMoveEnd?: (orderId: string, committed: boolean) => void;
  /** Where the order and position labels are painted now; called only when that changed. */
  onTradeLabelsPainted?: (pieces: HitPiece[]) => void;
  /** Callback while order is being dragged */
  onOrderMoving?: (orderId: string, newPrice: number) => void;
  /** Callback when order cancel button is clicked */
  onOrderCancel?: (orderId: string) => void;
  /** Callback when position close button is clicked */
  onPositionClose?: (positionId: string) => void;
  /** Callback when position reverse button is clicked */
  onPositionReverse?: (positionId: string) => void;
  /** Callback when TP button drag ends */
  onTPDragEnd?: (bound: PriceLineLabelBounds, price: number, partialPercent?: number) => void;
  /** Callback when SL button drag ends */
  onSLDragEnd?: (bound: PriceLineLabelBounds, price: number, partialPercent?: number) => void;
  /** Callback when TP button is clicked (without drag) */
  onTPClick?: (bound: PriceLineLabelBounds) => void;
  /** Callback when SL button is clicked (without drag) */
  onSLClick?: (bound: PriceLineLabelBounds) => void;
  /** Preview callback for TP drag */
  onTPMovePreview?: (
    positionId: string,
    price: number,
    partialPercent: number,
    dragStartX: number,
    dragCurrentX: number,
    scale?: BracketDragScale,
  ) => void;
  /** Preview callback for SL drag */
  onSLMovePreview?: (
    positionId: string,
    price: number,
    partialPercent: number,
    dragStartX: number,
    dragCurrentX: number,
    scale?: BracketDragScale,
  ) => void;
  /** Text of a line's Scale button, or null when it offers none. */
  getBracketScaleButton?: (lineId: string) => string | null;
  /** A TP/SL drag was released on Scale. Nothing is sent. */
  onBracketScaleStart?: (side: 'tp' | 'sl', lineId: string, price: number, x: number) => void;
  /** Called when any TP/SL drag ends */
  onTPSLDragEnd?: () => void;
  /** Called when any TP/SL drag is cancelled */
  onTPSLDragCancel?: () => void;
  /** Callback when cursor should change */
  onCursorChange?: (cursor: 'crosshair' | 'pointer' | 'grab' | 'grabbing') => void;
  /** Callback when context menu button is clicked */
  onContextMenuButtonClick?: (price: number, screenX: number, screenY: number) => void;
  /** Font family for Konva label rendering */
  fontFamily?: string;
  /** Minimum X for trading labels and line segments, including overlaid chrome such as the left drawing rail. */
  chartLabelMinX?: number;
}

export interface CrosshairState {
  x: number;
  y: number;
  visible: boolean;
  color: string;
}

// ============================================================================
// Constants
// ============================================================================

const TOUCH_TARGET_HEIGHT = 44; // Minimum 44px for touch-friendly hit area
const DRAG_THRESHOLD = 5;
// A TP/SL line is grabbed along its dashes, so its band is thin: a full touch
// target would swallow chart pans for 44px around every bracket.
const BRACKET_LINE_HIT_HEIGHT = 12;
/** Pointer travel before a TP/SL line band starts its drag; a shorter press is a chart click. */
const BRACKET_LINE_DRAG_DISTANCE = 3;
const SEGMENT_HORIZONTAL_PADDING = 14;
const ACTION_ICON_STROKE_WIDTH = 2;

/**
 * Base draw tier: a position label covers an order label it overlaps, and a
 * fixed line — the last trade — covers both. Only hover, selection or an
 * active drag lifts a line out of its tier, and `applyFloatingLineOrder`
 * restores this order the moment that ends.
 */
const TRADE_LINE_BASE_DRAW_TIER: Record<string, number> = { order: 1, position: 2 };

function baseDrawRank(bound: PriceLineLabelBounds): number {
  const tier = bound.fixed ? 3 : (TRADE_LINE_BASE_DRAW_TIER[bound.type ?? 'price'] ?? 0);
  return (bound.floatingLabel ? 10 : 0) + tier;
}

function compareBaseDrawOrder(a: PriceLineLabelBounds, b: PriceLineLabelBounds): number {
  const tierDifference = baseDrawRank(a) - baseDrawRank(b);
  if (tierDifference || a.type !== 'order' || b.type !== 'order') return tierDifference;
  return (a.priority ?? 50) - (b.priority ?? 50);
}

interface CachedLineContentRefs {
  priceAxisRect?: Konva.Rect;
  priceAxisPrimaryText?: Konva.Text;
  priceAxisSecondaryText?: Konva.Text;
  segmentRects?: Konva.Rect[];
  segmentAccents?: Array<Konva.Rect | undefined>;
  segmentTexts?: Konva.Text[];
  buttonRects?: Konva.Rect[];
  buttonTexts?: Array<Konva.Text | undefined>;
  buttonIcons?: Array<Konva.Shape[] | undefined>;
  chartLabelGroup?: Konva.Group;
}

interface CountdownTextNodeRef {
  text: Konva.Text;
  targetTime: number;
  thenTime?: number;
}

interface TradingLineChartLabelLayout {
  chartLabelWidth: number;
  chartLabelX: number;
  segmentsWidth: number;
  lineStartX: number;
  useNarrowText: boolean;
  inlineButtons: ReturnType<typeof splitTradeLineButtonsForDisplay>['inlineButtons'];
  tpslButtons: ReturnType<typeof splitTradeLineButtonsForDisplay>['tpslButtons'];
  orderedButtons: ReturnType<typeof splitTradeLineButtonsForDisplay>['orderedButtons'];
  hasInlineButtons: boolean;
  tpslGap: number;
  rightLineStartX: number;
  rightLineEndX: number;
}

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Format a countdown to a target timestamp, or to `thenTimeMs` once that has passed.
 */
function formatCountdown(targetTimeMs: number, thenTimeMs: number | undefined): string {
  const now = Date.now();
  const remaining = Math.max(0, countdownTargetMs(targetTimeMs, thenTimeMs, now) - now);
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

let textMeasureContext: CanvasRenderingContext2D | null = null;

function resolveFontFamily(fontFamily?: string): string {
  const trimmed = fontFamily?.trim();
  if (!trimmed || trimmed === 'inherit' || trimmed.includes('var(')) {
    return 'sans-serif';
  }
  return trimmed;
}

function measureLabelTextWidth(text: string, fontSize = 11, fontFamily = 'sans-serif', fontStyle = ''): number {
  if (typeof document === 'undefined') {
    return text.length * 6;
  }

  if (!textMeasureContext) {
    textMeasureContext = document.createElement('canvas').getContext('2d');
  }

  if (!textMeasureContext) {
    return text.length * 6;
  }

  textMeasureContext.font = `${fontStyle ? `${fontStyle} ` : ''}${fontSize}px ${fontFamily}`;
  return textMeasureContext.measureText(text).width;
}

function getSegmentWidth(text: string, fontFamily: string, font?: string): number {
  const resolved = resolveTradeLineFont(font, fontFamily);
  return (
    Math.ceil(measureLabelTextWidth(text, resolved.fontSize, resolved.fontFamily, resolved.fontStyle)) +
    SEGMENT_HORIZONTAL_PADDING
  );
}

function getPriceAxisTagFontSize(bound: PriceLineLabelBounds): number {
  return WEB_PRICE_AXIS_TAG_SIZING[resolvePriceLineAxisTagDomain(bound)].fontSize;
}

function getPriceAxisTagPaddingX(bound: PriceLineLabelBounds): number {
  return WEB_PRICE_AXIS_TAG_SIZING[resolvePriceLineAxisTagDomain(bound)].paddingX;
}

function createCloseIcon(x: number, centerY: number, width: number, color: string): Konva.Line[] {
  const centerX = x + width / 2;
  const radius = 4;
  const common = {
    stroke: color,
    strokeWidth: ACTION_ICON_STROKE_WIDTH,
    lineCap: 'round' as const,
    lineJoin: 'round' as const,
    listening: false,
  };

  return [
    new Konva.Line({
      ...common,
      points: [centerX - radius, centerY - radius, centerX + radius, centerY + radius],
    }),
    new Konva.Line({
      ...common,
      points: [centerX + radius, centerY - radius, centerX - radius, centerY + radius],
    }),
  ];
}

function createCheckIcon(x: number, centerY: number, width: number, color: string): Konva.Line[] {
  const centerX = x + width / 2;
  return [
    new Konva.Line({
      points: getTradeLineCheckIconPoints(centerX, centerY),
      stroke: color,
      strokeWidth: ACTION_ICON_STROKE_WIDTH,
      lineCap: 'round',
      lineJoin: 'round',
      listening: false,
    }),
  ];
}

function createReverseIcon(x: number, centerY: number, width: number, color: string): Konva.Arrow[] {
  const left = x + 4;
  const right = x + width - 4;
  const common = {
    stroke: color,
    fill: color,
    strokeWidth: ACTION_ICON_STROKE_WIDTH,
    pointerLength: 3,
    pointerWidth: 3,
    listening: false,
  };

  return [
    new Konva.Arrow({
      ...common,
      points: [left, centerY - 3, right, centerY - 3],
    }),
    new Konva.Arrow({
      ...common,
      points: [right, centerY + 3, left, centerY + 3],
    }),
  ];
}

function getTradingLineMinX(options: PriceLineManagerOptions): number {
  return Math.max(options.margins.left, options.chartLabelMinX ?? options.margins.left);
}

function getPillCornerRadius(isFirst: boolean, isLast: boolean): number | [number, number, number, number] {
  if (isFirst && isLast) return 2;
  if (isFirst) return [2, 0, 0, 2];
  if (isLast) return [0, 2, 2, 0];
  return 0;
}

// ============================================================================
// PriceLineManager Class
// ============================================================================

/** How far a label's control hit rects reach past its drawn left and right edges. */
const LABEL_SLOT_X_OVERHANG = 4;
/** How far each 44 px control (the drag handle, ✕, close, reverse) overhangs the box it is drawn on. */
const CONTROL_HIT_X_OVERHANG = 2;

interface TradeLabelButtonPlacement {
  x: number;
  width: number;
  /** A line bridges the TP/SL gap into this button, so the bracket pill reads as part of the label. */
  bridged: boolean;
}

/** One hit target a trade label draws, and how far it reaches above and below the label's centre. */
interface TradeLabelTarget {
  key: string;
  left: number;
  right: number;
  half: number;
}

/** Names one 44 px control of a trade label: its drag handle, or a button by its drawn index. */
function tradeLabelControlKey(lineId: string, control: 'drag' | number): string {
  return `${lineId}:${control}`;
}

/** Each chart-label button's drawn x and width, after the segments and any TP/SL gap. */
function resolveTradeLabelButtonPlacements({
  chartLabelX,
  segmentsWidth,
  orderedButtons,
  tpslGap,
}: Pick<
  TradingLineChartLabelLayout,
  'chartLabelX' | 'segmentsWidth' | 'orderedButtons' | 'tpslGap'
>): TradeLabelButtonPlacement[] {
  const isTPSL = (button: (typeof orderedButtons)[number] | undefined) =>
    button?.type === 'tp' || button?.type === 'sl';
  let x = chartLabelX + segmentsWidth;
  return orderedButtons.map((button, index) => {
    const bridged = isTPSL(button) && !isTPSL(orderedButtons[index - 1]);
    if (bridged) x += tpslGap;
    const placement = { x, width: isTPSL(button) ? 24 : 16, bridged };
    x += placement.width;
    if (button.type === 'tp' && orderedButtons[index + 1]?.type === 'sl') x += 1;
    return placement;
  });
}

export interface HitPiece {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Snap in chart space before cancelling fractional node/group translations (TEAL-227). */
function snapHitPiece(piece: HitPiece): HitPiece {
  return { x0: Math.round(piece.x0), y0: Math.round(piece.y0), x1: Math.round(piece.x1), y1: Math.round(piece.y1) };
}

/** The part of `piece` inside `box`, if any. */
function intersectHitPiece(piece: HitPiece, box: HitPiece): HitPiece[] {
  const x0 = Math.max(piece.x0, box.x0);
  const y0 = Math.max(piece.y0, box.y0);
  const x1 = Math.min(piece.x1, box.x1);
  const y1 = Math.min(piece.y1, box.y1);
  return x1 > x0 && y1 > y0 ? [{ x0, y0, x1, y1 }] : [];
}

/** `piece` minus `cut`, as up to four rects (above, below, left of, right of the cut). */
export function subtractHitPiece(piece: HitPiece, cut: HitPiece): HitPiece[] {
  if (cut.x1 <= piece.x0 || cut.x0 >= piece.x1 || cut.y1 <= piece.y0 || cut.y0 >= piece.y1) return [piece];
  const kept: HitPiece[] = [];
  const midY0 = Math.max(piece.y0, cut.y0);
  const midY1 = Math.min(piece.y1, cut.y1);
  if (cut.y0 > piece.y0) kept.push({ ...piece, y1: cut.y0 });
  if (cut.y1 < piece.y1) kept.push({ ...piece, y0: cut.y1 });
  if (cut.x0 > piece.x0) kept.push({ x0: piece.x0, y0: midY0, x1: cut.x0, y1: midY1 });
  if (cut.x1 < piece.x1) kept.push({ x0: cut.x1, y0: midY0, x1: piece.x1, y1: midY1 });
  return kept;
}

export class PriceLineManager {
  readonly supportsOrderMoveEnd = true;
  private layer: Konva.Layer;
  private options: PriceLineManagerOptions;

  // Main container group
  private group: Konva.Group;

  // Crosshair elements
  private crosshairVertical: Konva.Line | null = null;
  private crosshairHorizontal: Konva.Line | null = null;

  // Current state
  private labelBounds: PriceLineLabelBounds[] = [];
  private paintedTradeLabelsKey = '[]';
  private overflowMenu: ContextMenu | null = null;
  private overflowMenuId: string | null = null;
  private overflowMenuKey = '';
  /** Trade labels in `tradeLabels`: every one drawn on its line but floating or dragged ones. */
  private slottedTradeLabelIds = new Set<string>();
  /**
   * Each slotted label as drawn: its line Y, the pieces it paints on whole pixels (its body and
   * inline buttons, then its TP/SL chips past the gap), and its x range with the controls'
   * overhang. The label drawn on top owns its pieces outright.
   */
  private tradeLabels: Array<{ lineId: string; y: number; pieces: HitPiece[]; left: number; right: number }> = [];
  /** Each slotted label's 44 px controls (drag handle, ✕/close/reverse) and TP/SL chips. */
  private tradeLabelControls: Array<TradeLabelTarget & { lineId: string }> = [];
  /** Bumped whenever the slotted labels are rebuilt; the hit geometry cache keys on it. */
  private tradeLabelSlotsRevision = 0;
  /** Which labels are hidden and how far each control reaches, for one slot build and draw order. */
  private tradeLabelHitGeometry: {
    key: string;
    hidden: Set<string>;
    reach: Map<string, { up: number; down: number }>;
    targets: Array<{ lineId: string; x0: number; y0: number; x1: number; y1: number }>;
  } | null = null;
  /** Dragged orders leave the label slots with their lines, until the next rebuild takes their amends. */
  private unslottedOrderLineIds = new Set<string>();
  private crosshair: CrosshairState = { x: 0, y: 0, visible: false, color: '#787b86' };

  // Drag state
  private activeDrag: {
    node: Konva.Rect;
    group?: Konva.Group;
    type: 'order' | 'tpsl';
    lineId: string;
    positionId?: string;
    buttonType?: 'tp' | 'sl';
    originalY: number;
    originalX?: number;
    originalGroupY?: number;
    originalNodeY?: number;
    originalAbsoluteY?: number;
    originalPointerX?: number;
    originalPointerY?: number;
    originalPrice: number;
    /** The price last shown for the drag, and the only one a release sends: the axis can move after it. */
    drawnPrice?: number;
    /** How far off its line an order's axis tag stood when the drag began. */
    axisTagOffset?: number;
    /** How far the pointer has carried an order. */
    movedY?: number;
    startCenterX?: number;
    partialEnabled?: boolean;
    /** Set when the line offers Scale: the drag then reads native's one-row scale. */
    scale?: { step: number; travelRight: number; text: string };
    /** The order was already out of the slots, by a drop still waiting for its rebuild. */
    heldBeforeDrag?: boolean;
    onCancel?: () => void;
  } | null = null;
  private dragCancelled = false;

  // Countdown timer
  private countdownTimer: ReturnType<typeof setInterval> | null = null;

  // Map of lineId -> countdown Konva.Text nodes for efficient text-only updates
  private countdownTextNodes: Map<string, CountdownTextNodeRef[]> = new Map();

  // Cached element groups by lineId for efficient updates
  private cachedLineGroups: Map<string, Konva.Group> = new Map();
  private lastLabelBoundsSignature: string = '';
  private needsFullRebuild: boolean = true;
  /** Ends the hold a pressed TP/SL line band has on rebuilds; null while none is pressed. */
  private endBracketPress: ((options?: { rebuild: boolean }) => void) | null = null;
  /** The cancel, close or reverse button a press is held on. Rebuilds wait, so a tick cannot move it. */
  private pressedButton: Konva.Node | null = null;
  private pressedByTouch = false;
  /** The handle last pressed: Konva may hold a drag armed on it. */
  private armedHandle: Konva.Node | null = null;
  private endButtonPress: ((options?: { rebuild: boolean }) => void) | null = null;
  private selectedLineId: string | null = null;
  private hoveredLineIds: Set<string> = new Set();
  /**
   * The line last brought forward from its axis tag. It stays forward while the pointer
   * crosses empty chart to its label, until another line is hovered (TEAL-272): that is how
   * an order covered at the same price is reached on web.
   */
  private axisTagHoveredLineId: string | null = null;

  constructor(options: PriceLineManagerOptions) {
    this.layer = options.layer;
    this.options = options;

    // Create main container group
    this.group = new Konva.Group();
    this.layer.add(this.group);

    // Setup escape key handler
    this.setupCancelHandlers();
  }

  // ============================================================================
  // Public API
  // ============================================================================

  /**
   * Update the price line data
   */
  update(labelBounds: PriceLineLabelBounds[], crosshair?: CrosshairState): void {
    // Check if we need a full rebuild or can do incremental update
    const newSignature = this.computeSignature(labelBounds);
    const structureChanged = newSignature !== this.lastLabelBoundsSignature;

    if (this.overflowMenuId && this.getOverflowMenuKey(this.overflowMenuId, labelBounds) !== this.overflowMenuKey) {
      this.overflowMenu?.close();
    }
    this.labelBounds = labelBounds;

    if (crosshair) {
      this.crosshair = crosshair;
    }

    if (structureChanged || this.needsFullRebuild) {
      this.lastLabelBoundsSignature = newSignature;
      this.needsFullRebuild = false;
      this.render();
    } else {
      // Fast path: only update positions via priceToY transform
      this.updatePositions();
    }
    this.reportPaintedTradeLabels();
  }

  private reportPaintedTradeLabels(): void {
    if (!this.options.onTradeLabelsPainted) return;
    const pieces = this.getPaintedTradeLabels().flatMap((label) => label.pieces);
    const key = JSON.stringify(pieces);
    if (key === this.paintedTradeLabelsKey) return;
    this.paintedTradeLabelsKey = key;
    this.options.onTradeLabelsPainted(pieces);
  }

  selectLine(lineId: string | null): void {
    if (this.selectedLineId === lineId) return;
    this.selectedLineId = lineId;
    this.pruneFloatingLineIds();
    this.applyFloatingLineOrder();
  }

  clearSelectedLine(): void {
    this.selectLine(null);
  }

  updateHoverAt(x: number, y: number): PriceLineHoverHitKind {
    let hoveredLineId = this.findTradingLineAtPoint(x, y);
    const tagLineId = this.findTradeLineAxisTagAt(x, y);
    if (tagLineId) this.axisTagHoveredLineId = tagLineId;
    else if (this.isOnVisiblePriceAxisTag(x, y) || (hoveredLineId && hoveredLineId !== this.axisTagHoveredLineId))
      this.axisTagHoveredLineId = null;
    if (!hoveredLineId && this.axisTagHoveredLineId && this.cachedLineGroups.has(this.axisTagHoveredLineId)) {
      hoveredLineId = this.axisTagHoveredLineId;
    }
    let changed = false;

    for (const lineId of [...this.hoveredLineIds]) {
      if (lineId !== hoveredLineId) {
        this.hoveredLineIds.delete(lineId);
        changed = true;
      }
    }

    if (hoveredLineId && !this.hoveredLineIds.has(hoveredLineId)) {
      this.hoveredLineIds.add(hoveredLineId);
      changed = true;
    }

    if (changed) {
      this.applyFloatingLineOrder();
    }

    return hoveredLineId ? 'passive' : null;
  }

  /**
   * Context menus belong only to painted labels and axis tags (TEAL-318).
   * Keep the same painted ownership as hover, without its line bands or control reach.
   */
  getOrderLineIdAtPoint(x: number, y: number): string | null {
    const lineId = this.findTradingLineAtPoint(x, y, true);
    if (!lineId) return null;
    // A position drawn over the order owns the point, as it does for hover.
    return this.labelBounds.some((bound) => bound.lineId === lineId && bound.type === 'order') ? lineId : null;
  }

  /** Painted ownership for order and position context menus. */
  getTradingLineIdAtPoint(x: number, y: number): string | null {
    const lineId = this.findTradingLineAtPoint(x, y, true);
    return lineId && this.labelBounds.some(
      (bound) => bound.lineId === lineId && (bound.type === 'order' || bound.type === 'position'),
    ) ? lineId : null;
  }

  /**
   * Only a drawn label or axis tag is a trade-layer target; a bare line is the canvas's (TEAL-667).
   * Clicks, the cursor and the crosshair all ask this, so a label counts edge to edge, its gaps included.
   */
  isTradeLayerTargetAtPoint(x: number, y: number): boolean {
    return this.getTradingLineIdAtPoint(x, y) !== null || this.isInTradeLabelBounds(x, y);
  }

  private isInTradeLabelBounds(x: number, y: number): boolean {
    if (x >= this.options.width - this.options.margins.right || this.isOnVisiblePriceAxisTag(x, y)) return false;
    x = Math.floor(x);
    y = Math.floor(y);
    return this.getPaintedTradeLabels().some(({ pieces }) =>
      x >= Math.min(...pieces.map((piece) => piece.x0)) && x < Math.max(...pieces.map((piece) => piece.x1)) &&
      y >= Math.min(...pieces.map((piece) => piece.y0)) && y < Math.max(...pieces.map((piece) => piece.y1)));
  }

  clearHover(): void {
    this.axisTagHoveredLineId = null;
    if (this.hoveredLineIds.size === 0) return;
    this.hoveredLineIds.clear();
    this.applyFloatingLineOrder();
  }

  /**
   * Compute a signature for the label bounds structure
   * If this changes, we need a full rebuild
   * Excludes position-only properties
   */
  private computeSignature(bounds: PriceLineLabelBounds[]): string {
    // Only include properties that require element rebuild when changed
    // Exclude: price, originalY, adjustedY (handled by position updates)
    return bounds
      .map((b) => {
        const segmentSignature =
          b.chartLabel?.segments
            ?.map((segment) =>
              [
                segment.text,
                segment.textShort ?? '',
                segment.font ?? '',
                segment.textColor,
                segment.backgroundColor,
                segment.borderColor,
                // Presence only: the rail's color is repainted on the fast path,
                // but gaining or losing one needs the node rebuilt.
                segment.accentColor ? '1' : '0',
              ].join('~'),
            )
            .join('|') ?? '';
        const buttonSignature =
          b.chartLabel?.buttons
            ?.map((button) =>
              [button.type, button.icon, button.backgroundColor, button.borderColor, button.iconColor].join('~'),
            )
            .join('|') ?? '';
        return [
          b.lineId,
          b.type,
          b.priority ?? '',
          b.color,
          b.lineStyle,
          b.draggable ? '1' : '0',
          b.bracketsEditable === undefined ? '-' : b.bracketsEditable ? '1' : '0',
          b.bracketOf ? `${b.bracketOf.lineId}:${b.bracketOf.bracketType}` : '',
          b.width,
          b.height,
          b.axisTagHidden ? 1 : 0,
          b.axisTagCollapsedInto ?? '',
          b.axisTagOverflowCount ?? '',
          b.lineLength ?? '',
          b.lineLengthUnit ?? '',
          b.countdownToTime !== undefined ? '1' : '0',
          b.label?.primaryText ?? '',
          b.label?.secondaryText ?? '',
          b.label?.backgroundColor ?? '',
          b.label?.textColor ?? '',
          b.label?.filled ? '1' : '0',
          segmentSignature,
          buttonSignature,
        ].join('|');
      })
      .sort()
      .join(';');
  }

  /**
   * Fast position update - only updates Y positions without recreating elements
   */
  private updatePositions(): void {
    const { priceToY } = this.options;
    this.resolveTradeLabelSlots();

    for (const bound of this.labelBounds) {
      const cachedGroup = this.cachedLineGroups.get(bound.lineId);
      if (cachedGroup && cachedGroup === this.activeDrag?.group) {
        // The trader holds this one: only its own price places it until the drag ends.
        this.setCurrentBound(cachedGroup, bound);
        this.redrawDrag();
      } else if (cachedGroup) {
        const newY = priceToY(bound.price);

        // Update the group's Y position
        // We store the lineY as a custom attribute
        const oldLineY = cachedGroup.getAttr('lineY') ?? 0;
        const deltaY = newY - oldLineY;

        if (Math.abs(deltaY) > 0.1) {
          cachedGroup.y(cachedGroup.y() + deltaY);
          cachedGroup.setAttr('lineY', newY);
        }

        cachedGroup.opacity(bound.actionState?.isAwaitingCallback ? 0.5 : 1);
        this.setCurrentBound(cachedGroup, bound);
        this.updateLineContent(cachedGroup, bound);
      }
    }

    this.placeDraggedAxisTag();

    // Update crosshair
    this.updateCrosshair();
    this.pruneFloatingLineIds();
    this.applyFloatingLineOrder();
  }

  /**
   * Update dimensions
   */
  setDimensions(width: number, height: number, margins: ChartMargins): void {
    // A resize can move the prices under the pointer, for a handle only pressed too. A wider price axis
    // moves none, so a drag outlives it.
    const resized = width !== this.options.width || height !== this.options.height;
    this.options.width = width;
    this.options.height = height;
    this.options.margins = margins;
    // After the new size is stored: the host hears of the cancelled drag and may resize again.
    if (resized) this.dropHandle();
    this.needsFullRebuild = true;
    this.render();
  }

  setChartLabelMinX(chartLabelMinX: number | undefined): void {
    if (this.options.chartLabelMinX === chartLabelMinX) return;
    this.options.chartLabelMinX = chartLabelMinX;
    this.needsFullRebuild = true;
    this.render();
  }

  /**
   * Update crosshair state
   */
  setCrosshair(crosshair: CrosshairState): void {
    this.crosshair = crosshair;
    this.updateCrosshair();
  }

  isDragging(): boolean {
    return this.activeDrag !== null;
  }

  /** The order or position whose line, TP or SL is being dragged. */
  getDragOwnerId(): string | null {
    return this.activeDrag ? (this.activeDrag.positionId ?? this.activeDrag.lineId) : null;
  }

  /** Puts a held order back on its price once the axis has moved. The host draws a TP/SL preview from its price. */
  redrawDrag(): void {
    if (!this.activeDrag?.group) return;
    const { group, drawnPrice, originalPrice } = this.activeDrag;
    const y = this.options.priceToY(drawnPrice ?? originalPrice);
    const shift = y - (group.getAttr('lineY') as number);
    if (!Number.isFinite(shift) || Math.abs(shift) <= 0.1) return;
    group.y(group.y() + shift);
    group.setAttr('lineY', y);
    this.placeDraggedAxisTag();
    this.layer.batchDraw();
  }

  private resolveBracketDragScale(
    bound: PriceLineLabelBounds,
    dragStartX: number,
  ): NonNullable<NonNullable<typeof this.activeDrag>['scale']> | undefined {
    const text = bound.partialEnabled ? this.options.getBracketScaleButton?.(bound.lineId) : null;
    if (!text) return undefined;
    const { width, margins } = this.options;
    const step = resolvePartialBracketScaleStep({
      dragStartX,
      travelLeft: margins.left,
      bandCount: normalizePartialBracketPercents(bound.partialPercents).length,
    });
    return {
      step,
      travelRight: width - dragStartX,
      text,
    };
  }

  private resolveDragPartialPercent(
    drag: NonNullable<typeof this.activeDrag>,
    fallbackStartX: number,
    currentX: number,
    percents: readonly number[] | undefined,
  ): number {
    if (!drag.partialEnabled) return 100;
    const startX = drag.startCenterX ?? fallbackStartX;
    return drag.scale
      ? calculatePartialBracketScalePercent(currentX - startX, drag.scale.step, percents)
      : calculatePartialBracketPercent(startX, currentX, percents);
  }

  private isDragOnScale(
    drag: NonNullable<typeof this.activeDrag>,
    fallbackStartX: number,
    currentX: number,
    currentY: number,
  ): boolean {
    if (!drag.scale) return false;
    const deltaY = currentY - (drag.originalPointerY ?? drag.originalAbsoluteY ?? currentY);
    return isBracketScaleSelected(currentX - (drag.startCenterX ?? fallbackStartX), deltaY, drag.scale.travelRight);
  }

  /** Cancel a transient gesture when its chart binding or presentation disappears. Never commits an action. */
  cancelDrag(): void {
    this.endButtonPress?.();
    if (!this.activeDrag) return;
    const activeDrag = this.activeDrag;
    this.dragCancelled = true;
    // stopDrag can synchronously fire dragend. Retire the drag first so only this
    // cancellation path notifies the host, after all old-drag cleanup finishes.
    this.activeDrag = null;
    activeDrag.node.stopDrag();
    if (activeDrag.type === 'order') {
      this.restoreDraggedOrder(activeDrag);
      activeDrag.node.y(activeDrag.originalNodeY ?? activeDrag.originalY - TOUCH_TARGET_HEIGHT / 2);
    } else {
      if (activeDrag.originalX !== undefined) {
        activeDrag.node.x(activeDrag.originalX);
      }
      activeDrag.node.y(activeDrag.originalY);
    }
    activeDrag.onCancel?.();
    if (activeDrag.type === 'order' && !activeDrag.heldBeforeDrag) this.reslotOrderLine(activeDrag.lineId);
    this.layer.batchDraw();
    this.options.onCursorChange?.('crosshair');
    if (activeDrag.type === 'order') this.options.onOrderMoveEnd?.(activeDrag.lineId, false);
  }

  /** The host refused the event that ended this drag: nothing was dropped, and the drag must not stay open. */
  private cancelRefusedDrag(node: Konva.Node): void {
    if (this.activeDrag?.node === node) this.cancelDrag();
  }

  /** Puts back what an order drag moved: its line, and the price it wrote into its axis tag. */
  private restoreDraggedOrder({ group, originalGroupY, originalY }: NonNullable<typeof this.activeDrag>): void {
    if (!group) return;
    group.y(originalGroupY ?? 0);
    group.setAttr('lineY', originalY);
    this.updateLineContent(group, group.getAttr('boundData') as PriceLineLabelBounds);
  }

  getDragType(): 'order' | 'tpsl' | null {
    return this.activeDrag?.type ?? null;
  }

  getDragLineId(): string | null {
    return this.activeDrag?.lineId ?? null;
  }

  /** Current painted tag occupancy, including a translated in-flight order.
   * External hosts can de-overlap other labels without moving drag hit targets. */
  getRenderedPriceAxisLabelBounds(): PriceLineLabelBounds[] {
    const bounds: PriceLineLabelBounds[] = [];
    for (const group of this.cachedLineGroups.values()) {
      const bound = group.getAttr('boundData') as PriceLineLabelBounds | undefined;
      const refs = group.getAttr('contentRefs') as CachedLineContentRefs | undefined;
      const rect = refs?.priceAxisRect;
      if (!bound || !rect || !rect.isVisible()) continue;
      const center = rect.getAbsolutePosition().y + rect.height() / 2;
      if (!Number.isFinite(center)) continue;
      bounds.push({ ...bound, originalY: center, adjustedY: center, height: rect.height(), fixed: true });
    }
    return bounds;
  }

  setFontFamily(fontFamily?: string): void {
    const nextFontFamily = resolveFontFamily(fontFamily);
    if (nextFontFamily === this.getTextFontFamily()) return;
    this.options.fontFamily = nextFontFamily;
    this.needsFullRebuild = true;
    this.render();
  }

  private getTextFontFamily(): string {
    return resolveFontFamily(this.options.fontFamily);
  }

  private setCurrentBound(group: Konva.Group, bound: PriceLineLabelBounds): void {
    group.setAttr('boundData', bound);
    this.syncCountdownTargets(bound);
  }

  private getCurrentBound(group: Konva.Group, fallback: PriceLineLabelBounds): PriceLineLabelBounds {
    return (group.getAttr('boundData') as PriceLineLabelBounds | undefined) ?? fallback;
  }

  private syncCountdownTargets(bound: PriceLineLabelBounds): void {
    if (bound.countdownToTime === undefined) return;
    const refs = this.countdownTextNodes.get(bound.lineId);
    if (!refs) return;
    for (const ref of refs) {
      ref.targetTime = bound.countdownToTime;
      ref.thenTime = bound.countdownThenTime;
    }
  }

  private updateLineContent(group: Konva.Group, bound: PriceLineLabelBounds): void {
    const refs = group.getAttr('contentRefs') as CachedLineContentRefs | undefined;
    if (!refs) return;

    this.updatePriceAxisLabelPosition(group, bound, refs);

    // Unfilled keeps the dark backing rather than going transparent, so the
    // grid cannot read straight through a tag that overlaps it.
    const tagStyle = resolvePriceAxisTagStyle({ type: bound.type, label: bound.label, color: bound.color });
    refs.priceAxisRect?.fill(tagStyle.backgroundColor);
    refs.priceAxisRect?.fillEnabled(true);
    refs.priceAxisRect?.stroke(tagStyle.borderColor);

    refs.priceAxisPrimaryText?.text(bound.label.primaryText);
    refs.priceAxisPrimaryText?.fill(tagStyle.textColor);

    if (refs.priceAxisSecondaryText) {
      if (bound.countdownToTime !== undefined) {
        refs.priceAxisSecondaryText.text(formatCountdown(bound.countdownToTime, bound.countdownThenTime));
      } else {
        refs.priceAxisSecondaryText.text(bound.label.secondaryText || '');
      }
      refs.priceAxisSecondaryText.fill(tagStyle.textColor);
    }

    const useNarrowText = this.options.width < 400;
    bound.chartLabel?.segments.forEach((segment, index) => {
      const text = useNarrowText && segment.textShort ? segment.textShort : segment.text;
      refs.segmentRects?.[index]?.fill(segment.backgroundColor);
      refs.segmentRects?.[index]?.stroke(segment.borderColor);
      if (segment.accentColor) refs.segmentAccents?.[index]?.fill(segment.accentColor);
      refs.segmentTexts?.[index]?.text(text);
      refs.segmentTexts?.[index]?.fill(segment.textColor);
    });

    const { orderedButtons } = splitTradeLineButtonsForDisplay(bound.chartLabel?.buttons || []);
    orderedButtons.forEach((button, index) => {
      refs.buttonRects?.[index]?.fill(button.backgroundColor);
      refs.buttonRects?.[index]?.stroke(button.borderColor);
      refs.buttonTexts?.[index]?.fill(button.iconColor);
      refs.buttonIcons?.[index]?.forEach((icon) => icon.stroke(button.iconColor));
    });
  }

  /**
   * Nothing may rebuild the layer while a line is being dragged - a rebuild
   * destroys the node Konva is dragging - so the drag writes its own price into
   * its tag. The width goes through the shared grow-only cache, which both
   * widens the tag now and keeps it wide once the amend lands and the render
   * pass takes the tag back.
   */
  private updateDragPriceAxisLabel(group: Konva.Group, bound: PriceLineLabelBounds, price: number): void {
    const formatPrice = this.options.formatPrice;
    if (!formatPrice) return;
    const refs = group.getAttr('contentRefs') as CachedLineContentRefs | undefined;
    if (!refs?.priceAxisPrimaryText) return;

    const text = formatPrice(price);
    if (refs.priceAxisPrimaryText.text() === text) return;
    refs.priceAxisPrimaryText.text(text);

    const width = Math.max(bound.width, this.options.growPriceAxisTagWidth?.(bound, text) ?? 0);
    this.setPriceAxisLabelWidth(refs, bound, width);
  }

  private setPriceAxisLabelWidth(refs: CachedLineContentRefs, bound: PriceLineLabelBounds, width: number): void {
    const textWidth = Math.max(0, width - getPriceAxisTagPaddingX(bound) * 2);
    refs.priceAxisRect?.width(width);
    refs.priceAxisPrimaryText?.width(textWidth);
    refs.priceAxisSecondaryText?.width(textWidth);
  }

  private setPriceAxisLabelX(refs: CachedLineContentRefs, bound: PriceLineLabelBounds, x: number): void {
    const textX = x + getPriceAxisTagPaddingX(bound);
    refs.priceAxisRect?.x(x);
    refs.priceAxisPrimaryText?.x(textX);
    refs.priceAxisSecondaryText?.x(textX);
  }

  private setAxisTagVisible(refs: CachedLineContentRefs, visible: boolean): void {
    for (const node of [refs.priceAxisRect, refs.priceAxisPrimaryText, refs.priceAxisSecondaryText]) node?.visible(visible);
  }

  /** Keeps a held order's axis tag off the last-price tag, wherever either has moved. */
  private placeDraggedAxisTag(): void {
    const { group, axisTagOffset } = this.activeDrag ?? {};
    const refs = group?.getAttr('contentRefs') as CachedLineContentRefs | undefined;
    if (!group || axisTagOffset === undefined || !refs) return;
    const { height } = group.getAttr('boundData') as PriceLineLabelBounds;
    const lineY = group.getAttr('lineY') as number;
    const last = this.labelBounds.find((bound) => bound.fixed && !bound.axisTagHidden);
    const lastLineY = last && (this.cachedLineGroups.get(last.lineId)?.getAttr('lineY') as number | undefined);
    const centerY = placeHeldAxisTag(
      { lineY, centerY: lineY + axisTagOffset, height },
      last && lastLineY !== undefined
        ? { lineY: lastLineY, centerY: lastLineY + last.adjustedY - last.originalY, height: last.height }
        : null,
      this.options.getPriceScaleBounds?.() ?? null,
    );
    this.setPriceAxisLabelCenterY(group, refs, height, centerY);
  }

  private updatePriceAxisLabelPosition(
    group: Konva.Group,
    bound: PriceLineLabelBounds,
    refs: CachedLineContentRefs,
  ): void {
    const lineY = group.getAttr('lineY') ?? this.options.priceToY(bound.price);
    const collisionOffset = bound.adjustedY - bound.originalY;
    this.setPriceAxisLabelCenterY(group, refs, bound.height, lineY + collisionOffset);
  }

  private setPriceAxisLabelCenterY(
    group: Konva.Group,
    refs: CachedLineContentRefs,
    height: number,
    centerY: number,
  ): void {
    const localLabelTopY = centerY - height / 2 - group.y();

    refs.priceAxisRect?.y(localLabelTopY);
    if (refs.priceAxisSecondaryText) {
      refs.priceAxisPrimaryText?.y(localLabelTopY + 1);
      refs.priceAxisSecondaryText.y(localLabelTopY + height / 2 - 1);
    } else {
      refs.priceAxisPrimaryText?.y(localLabelTopY);
    }
  }

  /**
   * Dispose and clean up
   */
  dispose(): void {
    document.removeEventListener('keydown', this.handleKeyDown, true);
    for (const type of ['mousedown', 'touchstart']) window.removeEventListener(type, this.dropHandle, true);
    this.endBracketPress?.({ rebuild: false });
    this.endButtonPress?.({ rebuild: false });
    this.overflowMenu?.close();
    this.cancelDrag();
    if (this.countdownTimer) {
      clearInterval(this.countdownTimer);
      this.countdownTimer = null;
    }
    this.group.destroy();
  }

  // ============================================================================
  // Private: Countdown Updates
  // ============================================================================

  /**
   * Efficiently update only countdown text nodes without rebuilding the entire layer.
   * This is called every 1000ms by the countdown timer.
   */
  private updateCountdownTexts(): void {
    let hasUpdates = false;

    for (const [, nodes] of this.countdownTextNodes) {
      for (const { text, targetTime, thenTime } of nodes) {
        const newText = formatCountdown(targetTime, thenTime);
        if (text.text() !== newText) {
          text.text(newText);
          hasUpdates = true;
        }
      }
    }

    // Only redraw if there were actual changes
    if (hasUpdates) {
      this.layer.batchDraw();
    }
  }

  // ============================================================================
  // Private: Render
  // ============================================================================

  /**
   * Every chart label is drawn at its own line's price and never de-overlapped: only the
   * axis tags de-overlap (TEAL-272, undoing GLYDE-462's label stack). Labels a few ticks
   * apart overlap, so each label's box and controls get a slot, and each 44 px control stops
   * halfway to the next label drawn across its own x: past that, a click on one order's ✕
   * would hit the order beside it. A label elsewhere along the row never competes for the
   * press, so it leaves that control's reach whole (TEAL-224).
   */
  private resolveTradeLabelSlots(): void {
    const { priceToY, margins } = this.options;
    const labels: typeof this.tradeLabels = [];
    const controls: typeof this.tradeLabelControls = [];
    const priceAxisLabelX = this.options.width - margins.right;
    for (const bound of this.labelBounds) {
      if ((bound.type !== 'order' && bound.type !== 'position') || !bound.chartLabel?.segments.length) continue;
      if (bound.floatingLabel || this.unslottedOrderLineIds.has(bound.lineId)) continue;
      const lineY = priceToY(bound.price);
      if (!Number.isFinite(lineY)) continue;
      const layout = this.resolveTradingLineChartLabelLayout(bound, priceAxisLabelX);
      const { chartLabelX, chartLabelWidth } = layout;
      const height = getTradeLineLabelHeight(bound.chartLabel);
      const y0 = Math.round(lineY - height / 2);
      const y1 = Math.round(lineY + height / 2);
      // What is painted: the body with its inline buttons, then the TP/SL chips past the gap
      // (their 1 px spacer included). The gap itself shows the label underneath.
      let bodyRight = chartLabelX + layout.segmentsWidth;
      let chips: { x0: number; x1: number } | null = null;
      resolveTradeLabelButtonPlacements(layout).forEach((placement, index) => {
        const type = layout.orderedButtons[index].type;
        const right = placement.x + placement.width;
        if (type === 'tp' || type === 'sl') {
          chips = chips
            ? { x0: Math.min(chips.x0, placement.x), x1: Math.max(chips.x1, right) }
            : { x0: placement.x, x1: right };
        } else {
          bodyRight = Math.max(bodyRight, right);
        }
      });
      const pieces: HitPiece[] = [snapHitPiece({ x0: chartLabelX, x1: bodyRight, y0, y1 })];
      if (chips) pieces.push(snapHitPiece({ ...(chips as { x0: number; x1: number }), y0, y1 }));
      labels.push({
        lineId: bound.lineId,
        y: lineY,
        pieces,
        // The controls' hit rects overhang the drawn label by a couple of pixels.
        left: Math.round(chartLabelX - LABEL_SLOT_X_OVERHANG),
        right: Math.round(chartLabelX + chartLabelWidth + LABEL_SLOT_X_OVERHANG),
      });
      for (const control of this.resolveTradeLabelTargets(bound, layout))
        controls.push({ ...control, lineId: bound.lineId });
    }
    this.slottedTradeLabelIds = new Set(labels.map((label) => label.lineId));
    this.tradeLabels = labels;
    this.tradeLabelControls = controls;
    this.tradeLabelSlotsRevision += 1;
  }

  private getTradeLineZIndex(lineId: string): number {
    return this.cachedLineGroups.get(lineId)?.zIndex() ?? -1;
  }

  /**
   * Which labels are hidden and how far each control reaches, read with the current draw order.
   * Every hit shape asks during one hit redraw, so it is built once per slot build and draw order.
   */
  private getTradeLabelHitGeometry(): NonNullable<typeof this.tradeLabelHitGeometry> {
    const key = `${this.tradeLabelSlotsRevision}|${this.tradeLabels.map((label) => this.getTradeLineZIndex(label.lineId)).join(',')}`;
    if (this.tradeLabelHitGeometry?.key === key) return this.tradeLabelHitGeometry;
    const hidden = new Set<string>();
    for (const label of this.tradeLabels) {
      if (this.isTradeLabelCovered(label)) hidden.add(label.lineId);
    }
    const reach = new Map<string, { up: number; down: number }>();
    const targets: NonNullable<typeof this.tradeLabelHitGeometry>['targets'] = [];
    for (const control of this.tradeLabelControls) {
      const label = this.tradeLabels.find((candidate) => candidate.lineId === control.lineId)!;
      const controlReach = this.measureTradeLabelControlReach(control, label, hidden);
      reach.set(control.key, controlReach);
      if (controlReach.up + controlReach.down > 0) {
        targets.push({
          lineId: control.lineId,
          x0: control.left,
          x1: control.right,
          y0: label.y - controlReach.up,
          y1: label.y + controlReach.down,
        });
      }
    }
    this.tradeLabelHitGeometry = { key, hidden, reach, targets };
    return this.tradeLabelHitGeometry;
  }

  /** Every piece of the label is under labels drawn above it: nothing of it can be seen. */
  private isTradeLabelCovered(label: (typeof this.tradeLabels)[number]): boolean {
    const z = this.getTradeLineZIndex(label.lineId);
    let visible = label.pieces;
    for (const other of this.tradeLabels) {
      if (other.lineId === label.lineId || this.getTradeLineZIndex(other.lineId) <= z) continue;
      for (const piece of other.pieces) visible = visible.flatMap((rest) => subtractHitPiece(rest, piece));
      if (visible.length === 0) return true;
    }
    return false;
  }

  /**
   * How far a control's invisible 44 px reaches above and below its label's line, off the drawn
   * labels: halfway to the next visible label drawn across its own x (TEAL-224). Read with the
   * current draw order, since a hover or selection promotion changes it: a hidden label reaches
   * nowhere and limits no one, and on the same row the label drawn on top takes the whole reach.
   * Edges snap to whole pixels, so the hit canvas and the slot test split a pixel row alike.
   */
  private measureTradeLabelControlReach(
    control: (typeof this.tradeLabelControls)[number],
    label: (typeof this.tradeLabels)[number],
    hidden: ReadonlySet<string>,
  ): { up: number; down: number } {
    if (hidden.has(label.lineId)) return { up: 0, down: 0 };
    const z = this.getTradeLineZIndex(label.lineId);
    let up = control.half;
    let down = control.half;
    for (const other of this.tradeLabels) {
      if (other.lineId === label.lineId || hidden.has(other.lineId)) continue;
      if (!(control.left < other.right && other.left < control.right)) continue;
      const dy = other.y - label.y;
      if (Math.abs(dy) < 0.5) {
        if (this.getTradeLineZIndex(other.lineId) > z) return { up: 0, down: 0 };
        continue;
      }
      if (dy < 0) up = Math.min(up, -dy / 2);
      else down = Math.min(down, dy / 2);
    }
    return { up: label.y - Math.round(label.y - up), down: Math.round(label.y + down) - label.y };
  }

  /**
   * A line's own hit band (its passive hover row, a TP/SL line's drag band) runs the
   * width of the chart at its price, so it can lie over another line's label
   * and swallow a click on that label's ✕. It yields every other label's slot (that
   * label's box, widened to its controls' reach), as on native, where the label under
   * the finger owns the touch (#1586). Elsewhere along its length the band is whole.
   */
  private yieldLineHitToOtherLabels(target: Konva.Rect, ownerLineId: string): void {
    target.hitFunc((context, shape) => {
      const origin = this.getPositionInManagerGroup(shape);
      let pieces: HitPiece[] = [
        snapHitPiece({
          x0: origin.x,
          y0: origin.y,
          x1: origin.x + shape.width(),
          y1: origin.y + shape.height(),
        }),
      ];
      for (const tag of this.getPriceAxisTagHitPieces())
        pieces = pieces.flatMap((piece) => subtractHitPiece(piece, tag));
      const cuts = [
        ...this.getPaintedTradeLabels().flatMap((label) =>
          label.pieces.map((piece) => ({ lineId: label.lineId, ...piece })),
        ),
        ...this.getTradeLabelHitGeometry().targets,
      ];
      for (const slot of cuts) {
        if (slot.lineId === ownerLineId) continue;
        pieces = pieces.flatMap((piece) => subtractHitPiece(piece, slot));
      }
      context.save();
      context.translate(-origin.x, -origin.y);
      context.beginPath();
      for (const piece of pieces) {
        const right = Math.min(piece.x1, this.options.width - this.options.margins.right);
        if (right > piece.x0) context.rect(piece.x0, piece.y0, right - piece.x0, piece.y1 - piece.y0);
      }
      context.closePath();
      context.fillStrokeShape(shape);
      context.restore();
    });
  }

  /**
   * Clips a control's hit region to what its label owns on screen (TEAL-272). Labels sit on
   * their lines and overlap, so the label drawn on top owns its whole drawn box: a control
   * keeps the part of its own box no label drawn above it covers. Its invisible 44 px reach
   * never enters another label's box, and splits halfway with neighbouring reaches. Read at
   * hit-draw time, so a hover or selection promotion and the fast path apply at once. Floating
   * and dragged labels keep their reach only outside other labels' painted pieces (TEAL-328).
   */
  private clipTouchTargetToLabelSlot(target: Konva.Rect, lineId: string, control: 'drag' | number): void {
    const controlKey = tradeLabelControlKey(lineId, control);
    target.hitFunc((context, shape) => {
      const width = shape.width();
      const height = shape.height();
      const half = height / 2;
      const origin = this.getPositionInManagerGroup(shape);
      const box = snapHitPiece({ x0: origin.x, y0: origin.y, x1: origin.x + width, y1: origin.y + height });
      const labels = this.getPaintedTradeLabels();
      const label = labels.find((candidate) => candidate.lineId === lineId);
      const slotted = this.tradeLabels.find((candidate) => candidate.lineId === lineId);
      const control = this.tradeLabelControls.find((candidate) => candidate.key === controlKey);
      let extent: HitPiece[] = [box];
      if (slotted && control) {
        const reach = this.getTradeLabelHitGeometry().reach.get(control.key) ?? { up: half, down: half };
        extent = reach.up + reach.down > 0 ? [{ ...box, y0: slotted.y - reach.up, y1: slotted.y + reach.down }] : [];
      }
      const ownZ = this.getTradeLineZIndex(lineId);
      let owned = label?.pieces.flatMap((piece) => intersectHitPiece(box, piece)) ?? [];
      for (const other of labels) {
        if (other.lineId === lineId) continue;
        const above = this.getTradeLineZIndex(other.lineId) > ownZ;
        for (const piece of other.pieces) {
          extent = extent.flatMap((rest) => subtractHitPiece(rest, piece));
          if (above) owned = owned.flatMap((rest) => subtractHitPiece(rest, piece));
        }
      }
      let pieces = [...extent, ...owned];
      // Axis tags own their pixels, including a docked neighbour's control overhang.
      for (const tag of this.getPriceAxisTagHitPieces())
        pieces = pieces.flatMap((piece) => subtractHitPiece(piece, tag));
      context.save();
      context.translate(-origin.x, -origin.y);
      context.beginPath();
      for (const piece of pieces) {
        const right = Math.min(piece.x1, this.options.width - this.options.margins.right);
        if (right > piece.x0) context.rect(piece.x0, piece.y0, right - piece.x0, piece.y1 - piece.y0);
      }
      context.closePath();
      context.fillStrokeShape(shape);
      context.restore();
    });
  }

  private getPaintedTradeLabels(): Array<{ lineId: string; pieces: HitPiece[] }> {
    const labels: Array<{ lineId: string; pieces: HitPiece[] }> = [...this.tradeLabels];
    for (const bound of this.labelBounds) {
      if ((bound.type !== 'order' && bound.type !== 'position') || this.slottedTradeLabelIds.has(bound.lineId)) continue;
      const group = this.cachedLineGroups.get(bound.lineId);
      const refs = group?.getAttr('contentRefs') as CachedLineContentRefs | undefined;
      const pieces = [...(refs?.segmentRects ?? []), ...(refs?.buttonRects ?? [])]
        .filter((rect) => rect.isVisible())
        .map((rect) => {
          const origin = this.getPositionInManagerGroup(rect);
          return snapHitPiece({
            x0: origin.x, y0: origin.y, x1: origin.x + rect.width(), y1: origin.y + rect.height(),
          });
        });
      if (pieces.length) labels.push({ lineId: bound.lineId, pieces });
    }
    return labels;
  }

  private getPriceAxisTagHitPieces(): HitPiece[] {
    const pieces: HitPiece[] = [];
    for (const group of this.cachedLineGroups.values()) {
      const rect = (group.getAttr('contentRefs') as CachedLineContentRefs | undefined)?.priceAxisRect;
      if (!rect?.isVisible()) continue;
      const origin = this.getPositionInManagerGroup(rect);
      pieces.push(snapHitPiece({
        x0: origin.x, y0: origin.y, x1: origin.x + rect.width(), y1: origin.y + rect.height(),
      }));
    }
    return pieces;
  }

  private isOnVisiblePriceAxisTag(x: number, y: number): boolean {
    return this.getPriceAxisTagHitPieces().some((box) => x >= box.x0 && x < box.x1 && y >= box.y0 && y < box.y1);
  }

  /** A node's offset from this manager's group, through every parent group it sits in. */
  private getPositionInManagerGroup(node: Konva.Node): { x: number; y: number } {
    let x = 0;
    let y = 0;
    for (let current: Konva.Node | null = node; current && current !== this.group; current = current.getParent()) {
      x += current.x();
      y += current.y();
    }
    return { x, y };
  }

  /** Takes a dragged order's label out of the slots: it follows the pointer, not its line. */
  private unslotOrderLine(lineId: string): void {
    this.unslottedOrderLineIds.add(lineId);
    this.resolveTradeLabelSlots();
  }

  /** Puts back an order whose drag ended where it began. A committed one waits for the rebuild. */
  private reslotOrderLine(lineId: string): void {
    this.unslottedOrderLineIds.delete(lineId);
    this.resolveTradeLabelSlots();
  }

  /**
   * A rebuild destroys the nodes the hit canvas points at, so it draws at once (TEAL-1007). Left to Konva's
   * next frame, hovers and presses until then miss; refreshing the hit canvas alone would let a press act
   * on a control the screen does not show yet. Konva's automatic draw would only repeat this one.
   */
  private render(): void {
    // Konva arms a pressed band and drags it only once the pointer moves. A rebuild in between
    // would destroy it, so the pull would do nothing. The release rebuilds instead.
    // A pressed button waits too: a new label width would slide it out from under a click.
    // A drag waits for its end: destroying the dragged node would end it unreleased.
    if (this.endBracketPress || this.pressedButton || this.activeDrag) {
      this.needsFullRebuild = true;
      this.followHeldRebuild();
      return;
    }
    const autoDraw = Konva.autoDrawEnabled;
    Konva.autoDrawEnabled = false;
    try {
      this.rebuildLines();
    } finally {
      Konva.autoDrawEnabled = autoDraw;
    }
    this.layer.draw();
    this.reportPaintedTradeLabels();
  }

  /**
   * What still moves while a rebuild waits: the held order's own line, and the tags of lines nobody can
   * hold, the last price above all. Other tags make room for them where they can; their lines and texts wait.
   */
  private followHeldRebuild(): void {
    this.redrawDrag();
    const { priceToY } = this.options;
    for (const bound of this.labelBounds) {
      const group = this.cachedLineGroups.get(bound.lineId);
      const refs = group?.getAttr('contentRefs') as CachedLineContentRefs | undefined;
      if (!group || !refs?.priceAxisRect || group === this.activeDrag?.group) continue;
      const lineY = priceToY(bound.price);
      const shift = lineY - (group.getAttr('lineY') as number);
      if (bound.axisTagOverflowCount === undefined && !isTradeAxisTag(bound)) {
        group.y(group.y() + shift);
        group.setAttr('lineY', lineY);
        this.setCurrentBound(group, bound);
        this.updateLineContent(group, bound);
        this.setPriceAxisLabelWidth(refs, bound, bound.width);
        this.setPriceAxisLabelX(refs, bound, this.options.width - this.options.margins.right);
        this.setAxisTagVisible(refs, !bound.axisTagHidden);
      } else if (Math.abs(shift) <= 0.1 && refs.priceAxisRect.visible() === !bound.axisTagHidden) {
        this.updatePriceAxisLabelPosition(group, bound, refs);
      }
    }
    this.placeDraggedAxisTag();
    this.layer.batchDraw();
  }

  private rebuildLines(): void {
    // `render` never rebuilds mid-drag, so this carries every committed amend, even one from
    // inside onOrderMove.
    this.unslottedOrderLineIds.clear();
    this.resolveTradeLabelSlots();
    // Clear existing elements and cache
    this.group.destroyChildren();
    this.cachedLineGroups.clear();
    this.countdownTextNodes.clear(); // Clear countdown text node references
    this.crosshairVertical = null;
    this.crosshairHorizontal = null;

    // Check if we need countdown timer
    const hasCountdown = this.labelBounds.some((b) => b.countdownToTime !== undefined);
    if (hasCountdown && !this.countdownTimer) {
      // Use lightweight text-only update instead of full rebuild
      this.countdownTimer = setInterval(() => {
        this.updateCountdownTexts();
      }, 1000);
    } else if (!hasCountdown && this.countdownTimer) {
      clearInterval(this.countdownTimer);
      this.countdownTimer = null;
    }

    // Plain price lines, then orders, then positions; floating labels above
    // their own tier. The rendered index is stored so a promoted line can be
    // put back exactly where it belongs when the hover or selection ends.
    const ordered = [...this.labelBounds].sort(compareBaseDrawOrder);

    let baseOrder = 0;
    for (const bound of ordered) {
      this.renderPriceLine(bound);
      const group = this.cachedLineGroups.get(bound.lineId)!;
      const refs = group.getAttr('contentRefs') as CachedLineContentRefs | undefined;
      if (refs?.priceAxisRect) this.bindAxisTag(group, bound, refs);
      this.cachedLineGroups.get(bound.lineId)?.setAttr('baseOrder', baseOrder++);
    }

    // Render crosshair vertical line
    this.updateCrosshair();
    this.pruneFloatingLineIds();
    this.orderFloatingLines();
  }

  private pruneFloatingLineIds(): void {
    if (this.selectedLineId && !this.cachedLineGroups.has(this.selectedLineId)) {
      this.selectedLineId = null;
    }
    if (this.axisTagHoveredLineId && !this.cachedLineGroups.has(this.axisTagHoveredLineId)) {
      this.axisTagHoveredLineId = null;
    }
    for (const lineId of this.hoveredLineIds) {
      if (!this.cachedLineGroups.has(lineId)) {
        this.hoveredLineIds.delete(lineId);
      }
    }
  }

  private findTradingLineAtPoint(x: number, y: number, labelOnly = false): string | null {
    // Konva floors DOM pointers when reading its 1x hit canvas.
    x = Math.floor(x);
    y = Math.floor(y);
    // The label drawn on top owns its whole box, as on the hit canvas (TEAL-272); a floating or
    // dragged label drawn above it takes its own targets. Hover and the menu pick the order a
    // press there acts on (TEAL-222). Half-open, as the hit canvas fills pixels.
    // A trade line's axis tag is its own: tags de-overlap, so a covered order is found there,
    // and hovering it brings that order's label on top.
    const tagLineId = this.findTradeLineAxisTagAt(x, y);
    if (tagLineId) return tagLineId;
    if (x >= this.options.width - this.options.margins.right || this.isOnVisiblePriceAxisTag(x, y)) return null;
    let topBox: { lineId: string; zIndex: number } | null = null;
    for (const label of this.getPaintedTradeLabels()) {
      if (!label.pieces.some((box) => x >= box.x0 && x < box.x1 && y >= box.y0 && y < box.y1)) continue;
      const zIndex = this.getTradeLineZIndex(label.lineId);
      if (!topBox || zIndex > topBox.zIndex) topBox = { lineId: label.lineId, zIndex };
    }
    if (topBox) return topBox.lineId;
    if (labelOnly) return null;
    // Off every label: a control's reach owns its slot, where every other line's band yields to it.
    const slots = this.getTradeLabelHitGeometry().targets.filter(
      (candidate) => x >= candidate.x0 && x < candidate.x1 && y >= candidate.y0 && y < candidate.y1,
    );
    // A press hits the topmost target; their reaches split halfway. A floating label's target
    // drawn above every slotted target there takes the press.
    let slotted: { lineId: string; zIndex: number } | null = null;
    for (const slot of slots) {
      const zIndex = this.getTradeLineZIndex(slot.lineId);
      if (!slotted || zIndex > slotted.zIndex) slotted = { lineId: slot.lineId, zIndex };
    }
    const unslotted = this.findUnslottedTradeLabelTargetAt(x, y);
    if (unslotted && (!slotted || unslotted.zIndex > slotted.zIndex)) return unslotted.lineId;
    if (slotted) return slotted.lineId;

    type Hit = { distance: number; lineId: string; zIndex: number };
    let nearestLabel: Hit | null = null;
    let nearestLine: Hit | null = null;

    for (const bound of this.labelBounds) {
      if ((bound.type !== 'order' && bound.type !== 'position') || !bound.chartLabel?.segments.length) continue;
      const group = this.cachedLineGroups.get(bound.lineId);
      const lineY = group?.getAttr('lineY') ?? this.options.priceToY(bound.price);
      const priceAxisLabelX = this.options.width - this.options.margins.right;
      const { chartLabelWidth, chartLabelX, lineStartX, rightLineEndX } = this.resolveTradingLineChartLabelLayout(
        bound,
        priceAxisLabelX,
      );
      const labelHeight = getTradeLineLabelHeight(bound.chartLabel);
      const rowHitRect = resolveTradingLineRowHitRect({
        chartLabelWidth,
        chartLabelX,
        interactionKind: 'mouseHover',
        labelHeight,
        lineStartX,
        lineY,
        rightLineEndX,
      });
      const labelCenterY = lineY;
      const labelHitRect = rowHitRect;
      const inRect = (rect: typeof rowHitRect) =>
        x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height;
      const onLine = inRect(rowHitRect);
      // A slotted label's box is in its slot, already tested; only a floating label's is left.
      const onLabel =
        !this.slottedTradeLabelIds.has(bound.lineId) &&
        x >= chartLabelX &&
        x <= chartLabelX + chartLabelWidth &&
        inRect(labelHitRect);
      if (!onLine && !onLabel) continue;

      // A label drawn under the pointer owns it over any line band, as its controls do:
      // a nearer foreign line opened the menu for the order beside the label.
      // Only the visible box counts; the pointer-tip bias above it competes by distance.
      const onVisibleLabel = onLabel && Math.abs(y - labelCenterY) <= labelHeight / 2;
      const distance = Math.min(
        onLine ? Math.abs(y - lineY) : Infinity,
        onLabel ? Math.abs(y - labelCenterY) : Infinity,
      );
      const candidate = { distance, lineId: bound.lineId, zIndex: group?.zIndex() ?? -1 };
      const best = onVisibleLabel ? nearestLabel : nearestLine;
      if (!best || distance < best.distance || (distance === best.distance && candidate.zIndex > best.zIndex)) {
        if (onVisibleLabel) nearestLabel = candidate;
        else nearestLine = candidate;
      }
    }

    return (nearestLabel ?? nearestLine)?.lineId ?? null;
  }

  /**
   * Every hit target a trade label draws: the drag handle and ✕/close/reverse reach past the
   * box with their 44 px; a TP/SL chip takes presses on its own box only.
   */
  private resolveTradeLabelTargets(
    bound: PriceLineLabelBounds,
    layout: TradingLineChartLabelLayout,
  ): TradeLabelTarget[] {
    const { chartLabelX, segmentsWidth } = layout;
    const targets: TradeLabelTarget[] = [];
    if (bound.draggable && segmentsWidth > 0) {
      targets.push({
        key: tradeLabelControlKey(bound.lineId, 'drag'),
        left: Math.round(chartLabelX - CONTROL_HIT_X_OVERHANG),
        right: Math.round(chartLabelX + segmentsWidth + CONTROL_HIT_X_OVERHANG),
        half: TOUCH_TARGET_HEIGHT / 2,
      });
    }
    resolveTradeLabelButtonPlacements(layout).forEach((placement, index) => {
      const type = layout.orderedButtons[index].type;
      const key = tradeLabelControlKey(bound.lineId, index);
      if (type === 'tp' || type === 'sl') {
        const half = getTradeLineLabelHeight(bound.chartLabel) / 2;
        targets.push({ key, left: Math.round(placement.x), right: Math.round(placement.x + placement.width), half });
      } else if (type === 'cancel' || type === 'close' || type === 'reverse') {
        targets.push({
          key,
          left: Math.round(placement.x - CONTROL_HIT_X_OVERHANG),
          right: Math.round(placement.x + placement.width + CONTROL_HIT_X_OVERHANG),
          half: TOUCH_TARGET_HEIGHT / 2,
        });
      }
    });
    return targets;
  }

  /** The order or position whose axis tag is under the point, as drawn. */
  private findTradeLineAxisTagAt(x: number, y: number): string | null {
    let top: { lineId: string; zIndex: number } | null = null;
    for (const bound of this.labelBounds) {
      if (!isTradeAxisTag(bound) || bound.axisTagHidden) continue;
      const group = this.cachedLineGroups.get(bound.lineId);
      const rect = (group?.getAttr('contentRefs') as CachedLineContentRefs | undefined)?.priceAxisRect;
      if (!group || !rect) continue;
      const origin = this.getPositionInManagerGroup(rect);
      const box = snapHitPiece({
        x0: origin.x, y0: origin.y, x1: origin.x + rect.width(), y1: origin.y + rect.height(),
      });
      if (x < box.x0 || x >= box.x1 || y < box.y0 || y >= box.y1) continue;
      const zIndex = group.zIndex();
      if (!top || zIndex > top.zIndex) top = { lineId: bound.lineId, zIndex };
    }
    if (!top) return null;
    return this.labelBounds.find((bound) => bound.lineId === top.lineId)?.bracketOf?.lineId ?? top.lineId;
  }

  /**
   * The topmost label outside the slots (floating, or a dragged or held order) with a hit target under the point.
   * Painted boxes are resolved first; only invisible reach outside every label remains here.
   */
  private findUnslottedTradeLabelTargetAt(
    x: number,
    y: number,
  ): { lineId: string; zIndex: number } | null {
    const priceAxisLabelX = this.options.width - this.options.margins.right;
    let topmost: { lineId: string; zIndex: number } | null = null;
    for (const bound of this.labelBounds) {
      if ((bound.type !== 'order' && bound.type !== 'position') || !bound.chartLabel?.segments.length) continue;
      if (this.slottedTradeLabelIds.has(bound.lineId)) continue;
      const group = this.cachedLineGroups.get(bound.lineId);
      if (!group) continue;
      const centre = (group.getAttr('lineY') as number | undefined) ?? this.options.priceToY(bound.price);
      const layout = this.resolveTradingLineChartLabelLayout(bound, priceAxisLabelX);
      const hit = this.resolveTradeLabelTargets(bound, layout).some(
        (target) => x >= target.left && x < target.right &&
          y >= Math.round(centre - target.half) && y < Math.round(centre + target.half),
      );
      if (hit && (!topmost || group.zIndex() > topmost.zIndex)) {
        topmost = { lineId: bound.lineId, zIndex: group.zIndex() };
      }
    }
    return topmost;
  }

  private resolveTradingLineChartLabelLayout(
    bound: PriceLineLabelBounds,
    priceAxisLabelX: number,
  ): TradingLineChartLabelLayout {
    const { width, margins } = this.options;
    const fontFamily = this.getTextFontFamily();
    const chartLabel = bound.chartLabel;
    let chartLabelWidth = 0;
    let segmentsWidth = 0;
    const lineStartX = getTradingLineMinX(this.options);
    let chartLabelX = lineStartX;
    const useNarrowText = width < 400;
    const buttons = chartLabel?.buttons || [];
    const { inlineButtons, tpslButtons, orderedButtons } = splitTradeLineButtonsForDisplay(buttons);
    const hasInlineButtons = inlineButtons.length > 0;
    const tpslGap = tpslButtons.length > 0 ? 6 : 0;

    if (chartLabel && chartLabel.segments.length > 0) {
      for (const segment of chartLabel.segments) {
        const text = useNarrowText && segment.textShort ? segment.textShort : segment.text;
        segmentsWidth += getSegmentWidth(text, fontFamily, segment.font);
      }
      chartLabelWidth = segmentsWidth + tpslGap;
      for (const button of orderedButtons) {
        chartLabelWidth += button.type === 'tp' || button.type === 'sl' ? 24 : 16;
      }

      const lineLength = bound.lineLength ?? 100;
      const lineLengthUnit = bound.lineLengthUnit ?? 'percentage';
      const maxLabelX = width - margins.right - chartLabelWidth;
      const minLabelX = lineStartX;
      chartLabelX =
        lineLengthUnit === 'pixel'
          ? maxLabelX - Math.max(0, lineLength)
          : minLabelX + ((maxLabelX - minLabelX) * (100 - lineLength)) / 100;
      chartLabelX = Math.max(minLabelX, Math.min(maxLabelX, chartLabelX));
    }

    return {
      chartLabelWidth,
      chartLabelX,
      segmentsWidth,
      lineStartX,
      useNarrowText,
      inlineButtons,
      tpslButtons,
      orderedButtons,
      hasInlineButtons,
      tpslGap,
      rightLineStartX: chartLabelX + chartLabelWidth + 2,
      rightLineEndX: priceAxisLabelX - PRICE_AXIS_RIGHT_PADDING,
    };
  }

  private applyFloatingLineOrder(): void {
    this.orderFloatingLines();
    this.layer.batchDraw();
  }

  private orderFloatingLines(): void {
    // Rebuilt from the base order every time rather than stacking moveToTop
    // calls: a hover used to leave the order permanently above the positions
    // it had covered, because nothing ever moved it back down.
    const promoted: Konva.Group[] = [];
    const promote = (lineId: string | null | undefined) => {
      if (!lineId) return;
      const group = this.cachedLineGroups.get(lineId);
      if (group && !promoted.includes(group)) promoted.push(group);
    };

    promote(this.selectedLineId);
    for (const lineId of this.hoveredLineIds) promote(lineId);
    promote(this.activeDrag?.lineId);

    const base = [...this.cachedLineGroups.values()]
      .filter((group) => !promoted.includes(group))
      .sort((a, b) => ((a.getAttr('baseOrder') as number) ?? 0) - ((b.getAttr('baseOrder') as number) ?? 0));

    let index = 0;
    for (const group of [...base, ...promoted]) {
      group.zIndex(index++);
    }

    this.crosshairVertical?.moveToTop();
    this.crosshairHorizontal?.moveToTop();
  }

  private getStagePointerPosition(node: Konva.Node): { x: number; y: number } | null {
    return node.getStage()?.getPointerPosition() ?? null;
  }

  // The hover cursor is ChartCore's plot hover, so a target binds only its press.
  private bindLineSelectOnPress(node: Konva.Node, lineId: string): void {
    node.on('mousedown touchstart', () => {
      this.selectLine(lineId);
    });
  }

  private renderPriceLine(bound: PriceLineLabelBounds): void {
    const { width, margins, priceToY } = this.options;
    const lineY = priceToY(bound.price);
    const lineType = bound.type || 'price';
    const opacity = bound.actionState?.isAwaitingCallback ? 0.5 : 1;

    // Collision offset for label
    const collisionOffset = bound.adjustedY - bound.originalY;
    const labelCenterY = lineY + collisionOffset;

    // Price axis label position
    const priceAxisLabelX = width - margins.right;
    const priceAxisLabelY = labelCenterY - bound.height / 2;

    // Line dash pattern
    const lineDash =
      bound.lineStyle === 'dashed' ? [4, 4] : bound.lineStyle === 'dotted' ? TRADE_LINE_DOTTED_DASH_PATTERN : [];

    // Create group for this price line
    const lineGroup = new Konva.Group({ opacity });
    lineGroup.setAttr('lineY', lineY); // Store for fast position updates
    this.setCurrentBound(lineGroup, bound);
    this.group.add(lineGroup);
    this.cachedLineGroups.set(bound.lineId, lineGroup);

    if (lineType === 'price') {
      // Simple price line
      const lineEndX = priceAxisLabelX;

      // Skip line if rendered on canvas
      if (!bound.renderLineOnCanvas) {
        lineGroup.add(
          new Konva.Line({
            points: [margins.left, lineY, lineEndX, lineY],
            stroke: bound.color,
            strokeWidth: bound.lineWidth || 1,
            dash: lineDash,
            // Drawn only: the hit rects own every touch, and a stroke over a neighbouring
            // label would swallow its controls.
            listening: false,
          }),
        );
      }

      // Price axis label
      this.renderPriceAxisLabel(lineGroup, bound, priceAxisLabelX, priceAxisLabelY);
      if (bound.bracketOf && bound.draggable) {
        this.renderBracketLineDragHandle(lineGroup, bound, lineY, priceAxisLabelX + bound.width);
      }
    } else {
      // Trading line (order/position) with chart label
      this.renderTradingLine(lineGroup, bound, lineY, priceAxisLabelX, priceAxisLabelY, lineDash);
    }
  }

  /** Holds rebuilds until the press is over, wherever it is released. */
  private beginBracketPress(): void {
    // A press whose release never arrived: rebuilding now would destroy the band just pressed.
    this.endBracketPress?.({ rebuild: false });
    const releases = ['mouseup', 'touchend', 'touchcancel', 'blur'] as const;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onRelease = (event: Event) => {
      // Capture also hears every element's blur, and another finger's touchend.
      if (event.type === 'blur' && event.target !== window) return;
      if ('touches' in event && (event as TouchEvent).touches.length > 0) return;
      // After the event, so a drag it ends has committed before its node goes. A drag still going
      // keeps the hold: destroying its node would end it unreleased.
      timer ??= setTimeout(() => {
        timer = undefined;
        if (!this.activeDrag) end();
      });
    };
    const end = ({ rebuild } = { rebuild: true }) => {
      clearTimeout(timer);
      for (const type of releases) window.removeEventListener(type, onRelease, true);
      this.endBracketPress = null;
      if (!rebuild || !this.needsFullRebuild) return;
      this.needsFullRebuild = false;
      this.render();
    };
    for (const type of releases) window.addEventListener(type, onRelease, true);
    this.endBracketPress = end;
  }

  /** Holds the pressed button, and rebuilds, until the press is over, wherever it is released. */
  private beginButtonPress(button: Konva.Node, byTouch: boolean): void {
    this.endButtonPress?.({ rebuild: false });
    this.pressedButton = button;
    this.pressedByTouch = byTouch;
    // Another press (a second finger, another mouse button) or a menu takes the pointer at once.
    const interruptions = ['mousedown', 'touchstart', 'contextmenu'] as const;
    const releases = ['mouseup', 'touchend', 'touchcancel', 'blur'] as const;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onInterrupted = () => end();
    const onRelease = (event: Event) => {
      // Capture also hears every element's blur; only the window's ends the press.
      if (event.type === 'blur' && event.target instanceof Node) return;
      // After the event, so a release on the button still finds its press.
      timer ??= setTimeout(end);
    };
    const end = ({ rebuild } = { rebuild: true }) => {
      clearTimeout(timer);
      for (const type of interruptions) window.removeEventListener(type, onInterrupted, true);
      for (const type of releases) window.removeEventListener(type, onRelease, true);
      this.pressedButton = null;
      this.endButtonPress = null;
      // A drag another finger holds would lose its node; the next update rebuilds instead.
      if (!rebuild || !this.needsFullRebuild || this.activeDrag) return;
      this.needsFullRebuild = false;
      this.render();
    };
    for (const type of interruptions) window.addEventListener(type, onInterrupted, true);
    for (const type of releases) window.addEventListener(type, onRelease, true);
    this.endButtonPress = end;
  }

  /** A button acts when its press is released on it, so sliding off first backs out. */
  private bindButtonPress(
    hitRect: Konva.Rect,
    group: Konva.Group,
    bound: PriceLineLabelBounds,
    button: ChartLabelButton,
  ): void {
    hitRect.on('mousedown touchstart', (e) => {
      if (isSecondaryMousePress(e.evt)) return;
      if (this.options.acceptPointerEvent && !this.options.acceptPointerEvent(e.evt, hitRect, 'down')) return;
      e.cancelBubble = true;
      // The press a second finger just ended must not start again under that finger.
      if (isMultiTouch(e.evt)) return;
      this.selectLine(this.getCurrentBound(group, bound).lineId);
      this.beginButtonPress(hitRect, e.evt?.type === 'touchstart');
    });
    hitRect.on('mouseup touchend', (e) => {
      if (this.pressedButton !== hitRect || isSecondaryMousePress(e.evt)) return;
      if (this.pressedByTouch !== (e.evt?.type === 'touchend')) return;
      this.pressedButton = null;
      if (this.options.acceptPointerEvent && !this.options.acceptPointerEvent(e.evt, hitRect, 'end')) return;
      // Read from the newest lines: the drawn ones can be older while this press holds a rebuild.
      const { lineId } = this.getCurrentBound(group, bound);
      const line = this.labelBounds.find((candidate) => candidate.lineId === lineId);
      const offered = line?.chartLabel?.buttons?.some(({ type, icon }) => type === button.type && icon === button.icon);
      // Unlike a drag, a button has nothing to supersede: the action sits unconfirmed until the
      // line leaves the feed, and a second click would submit the same one again.
      if (!offered || line?.actionState?.isPending) return;
      if (button.type === 'cancel') this.options.onOrderCancel?.(lineId);
      else if (button.type === 'close') this.options.onPositionClose?.(lineId);
      else if (button.type === 'reverse') this.options.onPositionReverse?.(lineId);
      this.options.onCursorChange?.('crosshair');
    });
  }

  /** Off the visible price scale a drop has a price nobody saw, so it cancels the drag. */
  private isOnPriceScale(price: number): boolean {
    if (!this.options.getPriceScaleBounds) return true;
    const scale = this.options.getPriceScaleBounds();
    const y = this.options.priceToY(price);
    return scale !== null && y >= scale.top && y <= scale.bottom;
  }

  /**
   * A TP/SL line its host declared editable drags like the tag's TP/SL handle:
   * the drag belongs to the parent line, resolved at gesture time, and previews
   * and commits through the same options. There is no click; a line is not a button, so a
   * click on it is the chart surface's (`tealchartDragOnly`) and selects nothing (TEAL-667).
   */
  private renderBracketLineDragHandle(
    group: Konva.Group,
    bound: PriceLineLabelBounds,
    lineY: number,
    rightX: number,
  ): void {
    const bracketOf = bound.bracketOf;
    if (!bracketOf) return;
    const { yToPrice } = this.options;
    const left = this.options.margins.left;
    const hitRect = new Konva.Rect({
      x: left,
      y: lineY - BRACKET_LINE_HIT_HEIGHT / 2,
      width: Math.max(0, rightX - left),
      height: BRACKET_LINE_HIT_HEIGHT,
      fill: 'rgba(0, 0, 0, 0.01)',
      draggable: true,
      listening: true,
    });
    hitRect.setAttr('tealchartCursor', 'pointer');
    hitRect.setAttr('tealchartDragOnly', true);
    // Konva starts the drag once the pointer moves, so a press in place claims nothing.
    hitRect.dragDistance(BRACKET_LINE_DRAG_DISTANCE);
    // Hover can promote the bracket above the trade labels, so the tier alone does not keep it off them.
    this.yieldLineHitToOtherLabels(hitRect, bracketOf.lineId);
    const originalX = hitRect.x();
    const originalY = hitRect.y();
    // Read from the newest lines: the drawn ones can be older while this press holds a rebuild.
    const parentBound = () => this.labelBounds.find((line) => line.lineId === bracketOf.lineId) ?? null;
    // The parent's current state decides, not this line's creation-time copy.
    const draggableParent = () => {
      if (!this.labelBounds.some((line) => line.lineId === bound.lineId && line.draggable)) return null;
      const parent = parentBound();
      return parent && parent.bracketsEditable === true && !parent.actionState?.isAwaitingCallback ? parent : null;
    };
    const pointerY = () =>
      this.getStagePointerPosition(hitRect)?.y ?? hitRect.getAbsolutePosition().y + BRACKET_LINE_HIT_HEIGHT / 2;
    // Konva starts the drag 3 px in, so the drag measures from the press, not from where it started.
    let pressPointer: { x: number; y: number } | null = null;
    hitRect.on('mousedown touchstart', () => {
      this.armedHandle = hitRect;
      pressPointer = this.getStagePointerPosition(hitRect);
      this.beginBracketPress();
    });

    hitRect.on('dragstart', (e) => {
      if (this.options.acceptPointerEvent && !this.options.acceptPointerEvent(e.evt, hitRect, 'start')) return;
      const parent = draggableParent();
      if (!parent || !isLonePress(e.evt)) {
        this.dragCancelled = true;
        hitRect.stopDrag();
        return;
      }
      if (this.activeDrag) {
        hitRect.stopDrag();
        return;
      }
      this.selectLine(bracketOf.lineId);
      const startPointer = pressPointer ?? this.getStagePointerPosition(hitRect);
      pressPointer = null;
      this.activeDrag = {
        node: hitRect,
        type: 'tpsl',
        // The bracket line's own id: the canvas leaves it undrawn while the preview carries it.
        lineId: bound.lineId,
        positionId: parent.lineId,
        buttonType: bracketOf.bracketType,
        originalX,
        originalY,
        originalPrice: bound.price,
        originalAbsoluteY: hitRect.getAbsolutePosition().y + BRACKET_LINE_HIT_HEIGHT / 2,
        originalPointerX: startPointer?.x,
        originalPointerY: startPointer?.y,
        partialEnabled: false,
        onCancel: () => {
          this.options.onTPSLDragCancel?.();
        },
      };
      this.dragCancelled = false;
      this.options.onCursorChange?.('grabbing');
    });

    hitRect.on('dragmove', (e) => {
      if (this.options.acceptPointerEvent && !this.options.acceptPointerEvent(e.evt, hitRect, 'move')) return;
      hitRect.x(originalX);
      const activeDrag = this.activeDrag;
      if (!activeDrag || activeDrag.type !== 'tpsl' || activeDrag.node !== hitRect) return;
      const parent = parentBound();
      if (!parent) return;
      const price = yToPrice(pointerY());
      activeDrag.drawnPrice = price;
      const startX = activeDrag.originalPointerX ?? 0;
      // The host's callback can end the drag, by a resize for one. It then gets no preview.
      if (bracketOf.bracketType === 'tp') {
        parent.callbacks?.onTPMove?.(price, 100);
        if (this.activeDrag !== activeDrag) return;
        this.options.onTPMovePreview?.(parent.lineId, price, 100, startX, startX);
      } else {
        parent.callbacks?.onSLMove?.(price, 100);
        if (this.activeDrag !== activeDrag) return;
        this.options.onSLMovePreview?.(parent.lineId, price, 100, startX, startX);
      }
    });

    hitRect.on('dragend', (e) => {
      if (this.options.acceptPointerEvent && !this.options.acceptPointerEvent(e.evt, hitRect, 'end')) {
        this.cancelRefusedDrag(hitRect);
        return;
      }
      const activeDrag = this.activeDrag;
      hitRect.x(originalX);
      if (!activeDrag || activeDrag.type !== 'tpsl' || activeDrag.node !== hitRect) {
        hitRect.y(originalY);
        // A band stopped because another drag owns the pointer leaves that drag's state alone.
        if (activeDrag) return;
        this.dragCancelled = false;
        this.options.onCursorChange?.('crosshair');
        return;
      }
      const finalY = pointerY();
      const startY = activeDrag.originalPointerY ?? activeDrag.originalAbsoluteY ?? finalY;
      const price = activeDrag.drawnPrice;
      hitRect.y(originalY);
      this.activeDrag = null;
      const parent = parentBound();
      const released = !this.dragCancelled && isDragRelease(e.evt) && Math.abs(finalY - startY) > DRAG_THRESHOLD;
      if (released && parent && price !== undefined && this.isOnPriceScale(price)) {
        if (bracketOf.bracketType === 'tp') {
          this.options.onTPDragEnd?.(parent, price, undefined);
        } else {
          this.options.onSLDragEnd?.(parent, price, undefined);
        }
        this.options.onTPSLDragEnd?.();
      } else {
        this.options.onTPSLDragCancel?.();
      }
      this.dragCancelled = false;
      this.options.onCursorChange?.('crosshair');
    });

    group.add(hitRect);
  }

  private bindAxisTag(group: Konva.Group, bound: PriceLineLabelBounds, refs: CachedLineContentRefs): void {
    const rect = refs.priceAxisRect!;
    this.setAxisTagVisible(refs, !bound.axisTagHidden);
    if ((!isTradeAxisTag(bound) && bound.axisTagOverflowCount === undefined) || bound.axisTagHidden) return;
    rect.listening(true);
    rect.hitFunc((context, shape) => {
      const origin = this.getPositionInManagerGroup(shape);
      const box = snapHitPiece({
        x0: origin.x, y0: origin.y, x1: origin.x + shape.width(), y1: origin.y + shape.height(),
      });
      context.save();
      context.translate(-origin.x, -origin.y);
      context.beginPath();
      context.rect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0);
      context.closePath();
      context.fillShape(shape);
      context.restore();
    });
    rect.setAttr('tealchartCursor', 'pointer');
    rect.on('mousedown touchstart', (event) => {
      if (isSecondaryMousePress(event.evt)) return;
      if (this.options.acceptPointerEvent && !this.options.acceptPointerEvent(event.evt, rect, 'down')) return;
      event.cancelBubble = true;
      if (bound.axisTagOverflowCount === undefined) {
        this.clearHover();
        this.selectLine(bound.bracketOf?.lineId ?? bound.lineId);
      }
    });
    rect.on('mouseenter', () => {
      if (bound.axisTagOverflowCount !== undefined) return;
      const current = this.getCurrentBound(group, bound);
      this.updateHoverAt(rect.x() + 1, current.adjustedY);
    });
    rect.on('click tap', (event) => {
      if (bound.axisTagOverflowCount === undefined || isSecondaryMousePress(event.evt)) return;
      if (this.options.acceptPointerEvent && !this.options.acceptPointerEvent(event.evt, rect, 'down')) return;
      event.cancelBubble = true;
      this.openAxisTagPicker(bound.lineId, rect);
    });
  }

  private getOverflowMenuKey(overflowId: string, bounds: PriceLineLabelBounds[]): string {
    return JSON.stringify(bounds.filter((bound) => bound.axisTagCollapsedInto === overflowId).map((bound) => {
      const ownerId = bound.bracketOf?.lineId;
      return [bound.lineId, bound.type, ownerId, !ownerId || bounds.some((candidate) => candidate.lineId === ownerId)];
    }));
  }

  private openAxisTagPicker(overflowId: string, rect: Konva.Rect): void {
    const hidden = this.labelBounds.filter((bound) => bound.axisTagCollapsedInto === overflowId);
    const labelOf = (bound: PriceLineLabelBounds) =>
      bound.chartLabel?.segments.map((segment) => segment.text).filter(Boolean).join(' ') || bound.type || 'Price line';
    const items = buildTradeAxisTagPickerItems(hidden.map((bound) => bound.lineId), hidden.map((bound) => {
      const owner = this.labelBounds.find((candidate) => candidate.lineId === bound.bracketOf?.lineId);
      return {
        id: bound.lineId,
        label: bound.bracketOf ? `${bound.bracketOf.bracketType.toUpperCase()}${owner ? ` of ${labelOf(owner)}` : ''}`
          : bound.type === 'liquidation' ? 'Liquidation' : labelOf(bound),
        priceText: bound.label.primaryText,
        ownerId: bound.bracketOf?.lineId,
        disabled: bound.type === 'liquidation' || (!!bound.bracketOf && !owner),
      };
    }), (id) => {
      if (!this.cachedLineGroups.has(id)) return;
      this.clearHover();
      this.selectLine(id);
    });
    if (!items.length) return;
    this.overflowMenu?.close();
    this.overflowMenuId = overflowId;
    this.overflowMenuKey = this.getOverflowMenuKey(overflowId, this.labelBounds);
    const container = this.layer.getStage()?.container();
    const box = container?.getBoundingClientRect();
    const origin = this.getPositionInManagerGroup(rect);
    this.overflowMenu = new ContextMenu({
      items, x: (box?.left ?? 0) + origin.x, y: (box?.top ?? 0) + origin.y,
      openDirection: 'left', ariaLabel: TRADE_AXIS_TAG_OVERFLOW_MENU_LABEL, autoFocus: true,
      renderOptions: this.options.renderOptions, overlayHost: this.options.overlayHost, source: container,
      onClose: () => { this.overflowMenu = null; this.overflowMenuId = null; this.overflowMenuKey = ''; },
    });
    Object.assign(this.overflowMenu.getElement().style, {
      maxHeight: `${Math.max(0, this.options.height - 16)}px`, overflowY: 'auto',
    });
  }

  private renderPriceAxisLabel(group: Konva.Group, bound: PriceLineLabelBounds, x: number, y: number): void {
    const secondaryText = bound.countdownToTime
      ? formatCountdown(bound.countdownToTime, bound.countdownThenTime)
      : bound.label.secondaryText;
    const refs = (group.getAttr('contentRefs') as CachedLineContentRefs | undefined) || {};
    const fontFamily = this.getTextFontFamily();
    const fontSize = getPriceAxisTagFontSize(bound);
    const paddingX = getPriceAxisTagPaddingX(bound);

    // Unfilled keeps the dark backing rather than going transparent, matching
    // updateLineContent - creating the node with the old filled-only rule is
    // what made the tag flicker between the two every time it was rebuilt.
    const tagStyle = resolvePriceAxisTagStyle({ type: bound.type, label: bound.label, color: bound.color });
    const priceAxisRect = new Konva.Rect({
      x,
      y,
      width: bound.width,
      height: bound.height,
      fill: tagStyle.backgroundColor,
      stroke: tagStyle.borderColor,
      strokeWidth: 1,
      cornerRadius: 2,
      listening: false,
    });
    group.add(priceAxisRect);
    refs.priceAxisRect = priceAxisRect;

    if (secondaryText) {
      // Two-line label
      const primaryTextNode = new Konva.Text({
        x: x + paddingX,
        y: y + 1,
        width: Math.max(0, bound.width - paddingX * 2),
        height: bound.height / 2,
        text: bound.label.primaryText,
        fontSize,
        fontFamily,
        fill: tagStyle.textColor,
        align: 'center',
        verticalAlign: 'middle',
        listening: false,
      });
      group.add(primaryTextNode);
      refs.priceAxisPrimaryText = primaryTextNode;
      const secondaryTextNode = new Konva.Text({
        x: x + paddingX,
        y: y + bound.height / 2 - 1,
        width: Math.max(0, bound.width - paddingX * 2),
        height: bound.height / 2,
        text: secondaryText,
        fontSize,
        fontFamily,
        fill: tagStyle.textColor,
        align: 'center',
        verticalAlign: 'middle',
        listening: false,
      });
      group.add(secondaryTextNode);
      refs.priceAxisSecondaryText = secondaryTextNode;

      // Store reference for efficient countdown updates
      if (bound.countdownToTime !== undefined) {
        const existing = this.countdownTextNodes.get(bound.lineId) || [];
        existing.push({
          text: secondaryTextNode,
          targetTime: bound.countdownToTime,
          thenTime: bound.countdownThenTime,
        });
        this.countdownTextNodes.set(bound.lineId, existing);
      }
    } else {
      const primaryTextNode = new Konva.Text({
        x: x + paddingX,
        y,
        width: Math.max(0, bound.width - paddingX * 2),
        height: bound.height,
        text: bound.label.primaryText,
        fontSize,
        fontFamily,
        fill: tagStyle.textColor,
        align: 'center',
        verticalAlign: 'middle',
        listening: false,
      });
      group.add(primaryTextNode);
      refs.priceAxisPrimaryText = primaryTextNode;
    }

    group.setAttr('contentRefs', refs);
  }

  private renderTradingLine(
    group: Konva.Group,
    bound: PriceLineLabelBounds,
    lineY: number,
    priceAxisLabelX: number,
    priceAxisLabelY: number,
    lineDash: number[],
  ): void {
    const { yToPrice } = this.options;
    const fontFamily = this.getTextFontFamily();
    const chartLabel = bound.chartLabel;
    const labelHeight = getTradeLineLabelHeight(chartLabel);
    const isDraggable = bound.draggable ?? false;
    const {
      chartLabelWidth,
      chartLabelX,
      segmentsWidth,
      lineStartX,
      useNarrowText,
      orderedButtons,
      hasInlineButtons,
      tpslGap,
      rightLineStartX,
      rightLineEndX,
    } = this.resolveTradingLineChartLabelLayout(bound, priceAxisLabelX);

    // Left line segment
    if (chartLabel && chartLabel.segments.length > 0 && bound.extendLeft !== false) {
      if (chartLabelX - 1 > lineStartX) {
        group.add(
          new Konva.Line({
            points: [lineStartX, lineY, chartLabelX - 1, lineY],
            stroke: bound.color,
            strokeWidth: bound.lineWidth || 1,
            dash: lineDash,
            listening: false,
          }),
        );
      }
    }

    // Right line segment (from end of full chart label to price axis)
    if (chartLabel && chartLabel.segments.length > 0) {
      if (rightLineEndX > rightLineStartX) {
        group.add(
          new Konva.Line({
            points: [rightLineStartX, lineY, rightLineEndX, lineY],
            stroke: bound.color,
            strokeWidth: bound.lineWidth || 1,
            dash: lineDash,
            listening: false,
          }),
        );
      }
    }

    if (chartLabel && chartLabel.segments.length > 0) {
      const rowHitRect = resolveTradingLineRowHitRect({
        chartLabelWidth,
        chartLabelX,
        interactionKind: 'mouseHover',
        labelHeight,
        lineStartX,
        lineY,
        rightLineEndX,
      });
      const lineHitRect = new Konva.Rect({
        x: rowHitRect.x,
        y: rowHitRect.y,
        width: rowHitRect.width,
        height: rowHitRect.height,
        fill: 'rgba(0, 0, 0, 0.01)',
        listening: true,
      });
      lineHitRect.setAttr('tealchartPassiveCrosshairHit', true);
      this.yieldLineHitToOtherLabels(lineHitRect, bound.lineId);
      group.add(lineHitRect);
    }

    const labelGroup = new Konva.Group();
    group.add(labelGroup);

    // Invisible drag handle for segments
    if (isDraggable && chartLabel && chartLabel.segments.length > 0 && segmentsWidth > 0) {
      const dragRectX = chartLabelX - CONTROL_HIT_X_OVERHANG;
      const dragRect = new Konva.Rect({
        x: dragRectX,
        y: lineY - TOUCH_TARGET_HEIGHT / 2,
        width: segmentsWidth + CONTROL_HIT_X_OVERHANG * 2,
        height: TOUCH_TARGET_HEIGHT,
        // Use rgba with very low alpha for hit detection - 'transparent' may not work in all cases
        fill: 'rgba(0, 0, 0, 0.01)',
        draggable: true,
        listening: true, // Explicitly enable listening
      });
      dragRect.setAttr('tealchartCursor', 'pointer');
      dragRect.dragDistance(0);
      this.clipTouchTargetToLabelSlot(dragRect, bound.lineId, 'drag');

      // Its own place from the start: a press refused before any drag puts the handle back here.
      let dragStartY = dragRect.y();

      // Only a round trip still in the air blocks a drag. Blocking on the whole
      // pending window meant a confirmation that never matched - a host that
      // retires the adapter on an amend, a venue that echoes a different shape -
      // left the line un-draggable until the action timed out.
      dragRect.on('mousedown touchstart', (e) => {
        this.armedHandle = dragRect;
        if (isSecondaryMousePress(e.evt)) return;
        if (this.options.acceptPointerEvent && !this.options.acceptPointerEvent(e.evt, dragRect, 'down')) return;
        const currentBound = this.getCurrentBound(group, bound);
        if (currentBound.actionState?.isAwaitingCallback) return;
        this.selectLine(currentBound.lineId);
        if (!this.activeDrag) {
          dragRect.startDrag(e);
        }
      });

      dragRect.on('dragstart', (e) => {
        if (this.options.acceptPointerEvent && !this.options.acceptPointerEvent(e.evt, dragRect, 'start')) return;
        const currentBound = this.getCurrentBound(group, bound);
        if (currentBound.actionState?.isAwaitingCallback || !isLonePress(e.evt)) {
          this.dragCancelled = true;
          dragRect.stopDrag();
          return;
        }
        dragStartY = dragRect.y();
        const startPointer = this.getStagePointerPosition(dragRect);
        const axisTag = (group.getAttr('contentRefs') as CachedLineContentRefs | undefined)?.priceAxisRect;
        // Cached groups move during scale/pan updates without rebuilding these
        // listeners. The creation-time lineY is no longer their projected Y.
        this.activeDrag = {
          node: dragRect,
          group,
          type: 'order',
          lineId: currentBound.lineId,
          originalY: group.getAttr('lineY') ?? this.options.priceToY(currentBound.price),
          originalGroupY: group.y(),
          originalNodeY: dragStartY,
          originalAbsoluteY: dragRect.getAbsolutePosition().y + TOUCH_TARGET_HEIGHT / 2,
          originalPointerY: startPointer?.y,
          originalPrice: currentBound.price,
          axisTagOffset: axisTag && group.y() + axisTag.y() + axisTag.height() / 2 - (group.getAttr('lineY') as number),
          heldBeforeDrag: this.unslottedOrderLineIds.has(currentBound.lineId),
        };
        this.dragCancelled = false;
        this.unslotOrderLine(currentBound.lineId);
        this.selectLine(currentBound.lineId);
        this.applyFloatingLineOrder();
        this.options.onCursorChange?.('grabbing');
      });

      dragRect.on('dragmove', (e) => {
        if (this.options.acceptPointerEvent && !this.options.acceptPointerEvent(e.evt, dragRect, 'move')) return;
        // Constrain to vertical only
        dragRect.x(dragRectX);
        const activeDrag = this.activeDrag;
        if (!activeDrag || activeDrag.type !== 'order' || activeDrag.node !== dragRect || !activeDrag.group) return;

        const currentAbsoluteY = dragRect.getAbsolutePosition().y + TOUCH_TARGET_HEIGHT / 2;
        const currentPointerY = this.getStagePointerPosition(dragRect)?.y;
        const dragCurrentY = currentPointerY ?? currentAbsoluteY;
        const dragStartYValue = activeDrag.originalPointerY ?? activeDrag.originalAbsoluteY ?? activeDrag.originalY;
        const deltaY = dragCurrentY - dragStartYValue;
        activeDrag.group.y((activeDrag.originalGroupY ?? 0) + deltaY);
        const movingY = activeDrag.originalY + deltaY;
        activeDrag.group.setAttr('lineY', movingY);
        dragRect.y(dragStartY);
        const currentBound = this.getCurrentBound(activeDrag.group, bound);
        const movingPrice = yToPrice(movingY);
        activeDrag.drawnPrice = movingPrice;
        activeDrag.movedY = deltaY;
        this.updateDragPriceAxisLabel(activeDrag.group, currentBound, movingPrice);
        this.placeDraggedAxisTag();
        this.options.onOrderMoving?.(currentBound.lineId, movingPrice);
        this.reportPaintedTradeLabels();
        this.applyFloatingLineOrder();
        this.layer.batchDraw();
      });

      dragRect.on('dragend', (e) => {
        if (this.options.acceptPointerEvent && !this.options.acceptPointerEvent(e.evt, dragRect, 'end')) {
          this.cancelRefusedDrag(dragRect);
          return;
        }
        const activeDrag = this.activeDrag;
        if (!activeDrag || activeDrag.type !== 'order' || activeDrag.node !== dragRect || !activeDrag.group) {
          dragRect.y(dragStartY);
          this.dragCancelled = false;
          this.options.onCursorChange?.('crosshair');
          return;
        }
        const finalPrice = activeDrag.drawnPrice;
        const currentBound = this.getCurrentBound(activeDrag.group, bound);

        dragRect.y(dragStartY);

        const committed =
          !this.dragCancelled &&
          isDragRelease(e.evt) &&
          finalPrice !== undefined &&
          Math.abs(activeDrag.movedY ?? 0) > 1 &&
          this.isOnPriceScale(finalPrice);
        if (committed) {
          // Dragging translates the whole group for smooth motion. The next
          // data-driven update must rebuild against the final price geometry
          // instead of reusing that temporary group transform.
          this.needsFullRebuild = true;
        } else {
          this.restoreDraggedOrder(activeDrag);
        }
        this.dragCancelled = false;
        this.activeDrag = null;
        if (!committed && !activeDrag.heldBeforeDrag) this.reslotOrderLine(currentBound.lineId);
        try {
          if (committed) this.options.onOrderMove?.(currentBound.lineId, finalPrice);
        } finally {
          this.options.onOrderMoveEnd?.(currentBound.lineId, committed);
        }
        this.layer.batchDraw();
        // Reset to crosshair - the mouse position may have changed during drag
        // and the rect position was reset, so we can't assume mouse is still over it
        this.options.onCursorChange?.('crosshair');
      });

      this.bindLineSelectOnPress(dragRect, bound.lineId);

      labelGroup.add(dragRect);
    }

    // Render chart label segments
    if (chartLabel && chartLabel.segments.length > 0) {
      let currentX = chartLabelX;
      const segmentGroup = new Konva.Group({ listening: false });
      const refs = (group.getAttr('contentRefs') as CachedLineContentRefs | undefined) || {};
      refs.segmentRects = [];
      refs.segmentAccents = [];
      refs.segmentTexts = [];

      for (let i = 0; i < chartLabel.segments.length; i++) {
        const segment = chartLabel.segments[i];
        const text = useNarrowText && segment.textShort ? segment.textShort : segment.text;
        const textWidth = getSegmentWidth(text, fontFamily, segment.font);
        const segmentFont = resolveTradeLineFont(segment.font, fontFamily);
        const isFirst = i === 0;
        const isLast = i === chartLabel.segments.length - 1;
        const isLastInMainPill = isLast && !hasInlineButtons;

        const segmentRect = new Konva.Rect({
          x: currentX,
          y: lineY - labelHeight / 2,
          width: textWidth,
          height: labelHeight,
          fill: segment.backgroundColor,
          stroke: segment.borderColor,
          strokeWidth: 1,
          cornerRadius: getPillCornerRadius(isFirst, isLastInMainPill),
        });
        const segmentText = new Konva.Text({
          x: currentX,
          y: lineY - labelHeight / 2,
          width: textWidth,
          height: labelHeight,
          text,
          ...segmentFont,
          fill: segment.textColor,
          align: 'center',
          verticalAlign: 'middle',
        });
        // Inset by half the stroke so the rail sits inside the hairline rather
        // than painting over its inner half.
        const accentRect = segment.accentColor
          ? new Konva.Rect({
              x: currentX + 0.5,
              y: lineY - labelHeight / 2 + 0.5,
              width: TRADE_LINE_ACCENT_RAIL_WIDTH,
              height: labelHeight - 1,
              fill: segment.accentColor,
              cornerRadius: isFirst ? [2, 0, 0, 2] : 0,
              listening: false,
            })
          : undefined;

        segmentGroup.add(segmentRect);
        if (accentRect) segmentGroup.add(accentRect);
        segmentGroup.add(segmentText);
        refs.segmentRects.push(segmentRect);
        refs.segmentAccents.push(accentRect);
        refs.segmentTexts.push(segmentText);

        currentX += textWidth;
      }

      labelGroup.add(segmentGroup);

      refs.buttonRects = [];
      refs.buttonTexts = [];
      refs.buttonIcons = [];

      const buttonPlacements = resolveTradeLabelButtonPlacements({
        chartLabelX,
        segmentsWidth,
        orderedButtons,
        tpslGap,
      });
      for (let i = 0; i < orderedButtons.length; i++) {
        const button = orderedButtons[i];
        const isTPSL = button.type === 'tp' || button.type === 'sl';
        const { x: buttonX, width: buttonWidth, bridged } = buttonPlacements[i];
        const prevButton = orderedButtons[i - 1];
        const nextButton = orderedButtons[i + 1];
        const isFirstInline = !isTPSL && (!prevButton || prevButton.type === 'tp' || prevButton.type === 'sl');
        const isLastInline = !isTPSL && (!nextButton || nextButton.type === 'tp' || nextButton.type === 'sl');
        const isFirstTPSL = isTPSL && (!prevButton || (prevButton.type !== 'tp' && prevButton.type !== 'sl'));
        const isLastTPSL = isTPSL && (!nextButton || (nextButton.type !== 'tp' && nextButton.type !== 'sl'));
        const isFirstInlinePill = isFirstInline && chartLabel.segments.length === 0;

        if (bridged) {
          // Bridge the gap so the bracket pill reads as part of the same label
          // rather than a chip floating beside it.
          segmentGroup.add(
            new Konva.Line({
              points: [buttonX - tpslGap, lineY, buttonX, lineY],
              stroke: bound.color,
              strokeWidth: 1,
              listening: false,
            }),
          );
        }
        currentX = buttonX;

        const buttonGroup = new Konva.Group();
        const buttonRect = new Konva.Rect({
          x: currentX,
          y: lineY - labelHeight / 2,
          width: buttonWidth,
          height: labelHeight,
          fill: button.backgroundColor,
          stroke: button.borderColor,
          strokeWidth: 1,
          // Drawn only: the button's clipped hit rect takes its presses, and a squeezed
          // neighbour's background must not cover it.
          listening: false,
          cornerRadius: isTPSL
            ? getPillCornerRadius(isFirstTPSL, isLastTPSL)
            : getPillCornerRadius(isFirstInlinePill, isLastInline),
        });

        buttonGroup.add(buttonRect);
        refs.buttonRects.push(buttonRect);

        if (button.type === 'tp' || button.type === 'sl') {
          const buttonText = new Konva.Text({
            x: currentX,
            y: lineY - labelHeight / 2,
            width: buttonWidth,
            height: labelHeight,
            text: button.type === 'tp' ? 'TP' : 'SL',
            fontSize: 10,
            fontFamily,
            fontStyle: 'bold',
            fill: button.iconColor,
            align: 'center',
            verticalAlign: 'middle',
            listening: false,
          });
          buttonGroup.add(buttonText);
          refs.buttonTexts.push(buttonText);

          // A host that declared the brackets non-editable gets a display-only chip.
          const bracketsEditable = bound.bracketsEditable !== false;
          const hitRect = new Konva.Rect({
            x: currentX,
            y: lineY - labelHeight / 2,
            width: buttonWidth,
            height: labelHeight,
            fill: 'rgba(0, 0, 0, 0.01)',
            draggable: bracketsEditable,
            listening: true,
          });
          if (bracketsEditable) hitRect.setAttr('tealchartCursor', 'pointer');
          hitRect.dragDistance(0);
          this.clipTouchTargetToLabelSlot(hitRect, bound.lineId, i);
          const buttonType = button.type;
          const originalX = currentX;
          const originalY = lineY - labelHeight / 2;
          const startCenterX = originalX + buttonWidth / 2;

          hitRect.on('mousedown touchstart', (e) => {
            this.armedHandle = hitRect;
            if (isSecondaryMousePress(e.evt)) return;
            if (this.options.acceptPointerEvent && !this.options.acceptPointerEvent(e.evt, hitRect, 'down')) return;
            const currentBound = this.getCurrentBound(group, bound);
            if (currentBound.actionState?.isAwaitingCallback) return;
            this.selectLine(currentBound.lineId);
            if (currentBound.bracketsEditable === false) return;
            if (!this.activeDrag) {
              hitRect.startDrag(e);
            }
          });

          hitRect.on('dragstart', (e) => {
            if (this.options.acceptPointerEvent && !this.options.acceptPointerEvent(e.evt, hitRect, 'start')) return;
            const currentBound = this.getCurrentBound(group, bound);
            if (
              currentBound.actionState?.isAwaitingCallback ||
              currentBound.bracketsEditable === false ||
              !isLonePress(e.evt)
            ) {
              this.dragCancelled = true;
              hitRect.stopDrag();
              return;
            }
            const startPosition = hitRect.getAbsolutePosition();
            const startPointer = this.getStagePointerPosition(hitRect);
            this.activeDrag = {
              node: hitRect,
              type: 'tpsl',
              lineId: currentBound.lineId,
              positionId: currentBound.lineId,
              buttonType,
              originalX,
              originalY,
              originalPrice: currentBound.price,
              originalAbsoluteY: startPosition.y + labelHeight / 2,
              originalPointerX: startPointer?.x,
              originalPointerY: startPointer?.y,
              startCenterX: startPosition.x + buttonWidth / 2,
              partialEnabled: currentBound.partialEnabled ?? false,
              scale: this.resolveBracketDragScale(currentBound, startPosition.x + buttonWidth / 2),
              onCancel: () => {
                this.options.onTPSLDragCancel?.();
              },
            };
            this.dragCancelled = false;
            this.options.onCursorChange?.('grabbing');
          });

          hitRect.on('dragmove', (e) => {
            if (this.options.acceptPointerEvent && !this.options.acceptPointerEvent(e.evt, hitRect, 'move')) return;
            const activeDrag = this.activeDrag;
            if (!activeDrag || activeDrag.type !== 'tpsl' || activeDrag.node !== hitRect) return;

            const currentPosition = hitRect.getAbsolutePosition();
            const currentPointer = this.getStagePointerPosition(hitRect);
            const currentCenterX = currentPointer?.x ?? currentPosition.x + buttonWidth / 2;
            const currentCenterY = currentPointer?.y ?? currentPosition.y + labelHeight / 2;
            const price = yToPrice(currentCenterY);
            activeDrag.drawnPrice = price;
            const currentBound = this.getCurrentBound(group, bound);
            const partialPercent = this.resolveDragPartialPercent(
              activeDrag,
              startCenterX,
              currentCenterX,
              currentBound.partialPercents,
            );
            const scale = activeDrag.scale && {
              step: activeDrag.scale.step,
              text: activeDrag.scale.text,
              selected: this.isDragOnScale(activeDrag, startCenterX, currentCenterX, currentCenterY),
            };

            if (buttonType === 'tp') {
              currentBound.callbacks?.onTPMove?.(price, partialPercent);
              if (this.activeDrag !== activeDrag) return;
              this.options.onTPMovePreview?.(
                currentBound.lineId,
                price,
                partialPercent,
                activeDrag.startCenterX ?? startCenterX,
                currentCenterX,
                scale,
              );
            } else {
              currentBound.callbacks?.onSLMove?.(price, partialPercent);
              if (this.activeDrag !== activeDrag) return;
              this.options.onSLMovePreview?.(
                currentBound.lineId,
                price,
                partialPercent,
                activeDrag.startCenterX ?? startCenterX,
                currentCenterX,
                scale,
              );
            }
          });

          hitRect.on('dragend', (e) => {
            if (this.options.acceptPointerEvent && !this.options.acceptPointerEvent(e.evt, hitRect, 'end')) {
              this.cancelRefusedDrag(hitRect);
              return;
            }
            const activeDrag = this.activeDrag;
            if (!activeDrag || activeDrag.type !== 'tpsl' || activeDrag.node !== hitRect) {
              hitRect.x(originalX);
              hitRect.y(originalY);
              this.dragCancelled = false;
              this.options.onCursorChange?.('crosshair');
              return;
            }

            const currentPosition = hitRect.getAbsolutePosition();
            const currentPointer = this.getStagePointerPosition(hitRect);
            const currentCenterX = currentPointer?.x ?? currentPosition.x + buttonWidth / 2;
            const currentCenterY = currentPointer?.y ?? currentPosition.y + labelHeight / 2;
            const dragStartX = activeDrag.originalPointerX ?? activeDrag.startCenterX ?? startCenterX;
            const dragStartY =
              activeDrag.originalPointerY ?? activeDrag.originalAbsoluteY ?? activeDrag.originalY + labelHeight / 2;
            const deltaX = Math.abs(currentCenterX - dragStartX);
            const deltaY = Math.abs(currentCenterY - dragStartY);
            const price = activeDrag.drawnPrice;
            const currentBound = this.getCurrentBound(group, bound);
            const partialPercent = activeDrag.partialEnabled
              ? this.resolveDragPartialPercent(activeDrag, startCenterX, currentCenterX, currentBound.partialPercents)
              : undefined;
            // ChartCore re-checks the offer, so a host that withdrew Scale mid-drag gets nothing from this release.
            const onScale = this.isDragOnScale(activeDrag, startCenterX, currentCenterX, currentCenterY);
            const moved = deltaX > DRAG_THRESHOLD || deltaY > DRAG_THRESHOLD;

            hitRect.x(activeDrag.originalX ?? originalX);
            hitRect.y(activeDrag.originalY);
            this.activeDrag = null;

            const released = !this.dragCancelled && isDragRelease(e.evt);
            const dropped = released && (onScale || moved) && price !== undefined && this.isOnPriceScale(price);
            if (dropped && onScale) {
              this.options.onTPSLDragEnd?.();
              this.options.onBracketScaleStart?.(buttonType, currentBound.lineId, price, currentCenterX);
            } else if (dropped) {
              if (buttonType === 'tp') {
                this.options.onTPDragEnd?.(currentBound, price, partialPercent);
              } else {
                this.options.onSLDragEnd?.(currentBound, price, partialPercent);
              }
              this.options.onTPSLDragEnd?.();
            } else {
              // The click shares this hit rect with the drag, but not its rule:
              // a drag supersedes an unconfirmed action, a click would simply
              // submit the same one twice.
              if (released && !onScale && !moved && !currentBound.actionState?.isPending) {
                if (buttonType === 'tp') {
                  this.options.onTPClick?.(currentBound);
                } else {
                  this.options.onSLClick?.(currentBound);
                }
              }
              this.options.onTPSLDragCancel?.();
            }

            this.dragCancelled = false;
            this.options.onCursorChange?.('crosshair');
          });

          this.bindLineSelectOnPress(hitRect, bound.lineId);

          buttonGroup.add(hitRect);
          refs.buttonIcons.push(undefined);
        } else if (button.type === 'cancel' || button.type === 'close') {
          const icons =
            isTradeLineSubmitIcon(button.icon)
              ? createCheckIcon(currentX, lineY, buttonWidth, button.iconColor)
              : createCloseIcon(currentX, lineY, buttonWidth, button.iconColor);
          icons.forEach((icon) => buttonGroup.add(icon));
          refs.buttonTexts.push(undefined);
          refs.buttonIcons.push(icons);

          const hitRect = new Konva.Rect({
            x: currentX - CONTROL_HIT_X_OVERHANG,
            y: lineY - TOUCH_TARGET_HEIGHT / 2,
            width: buttonWidth + CONTROL_HIT_X_OVERHANG * 2,
            height: TOUCH_TARGET_HEIGHT,
            fill: 'rgba(0, 0, 0, 0.01)',
            listening: true,
          });
          hitRect.setAttr('tealchartCursor', 'pointer');
          this.clipTouchTargetToLabelSlot(hitRect, bound.lineId, i);

          this.bindButtonPress(hitRect, group, bound, button);
          this.bindLineSelectOnPress(hitRect, bound.lineId);
          buttonGroup.add(hitRect);
        } else if (button.type === 'reverse') {
          const icons = createReverseIcon(currentX, lineY, buttonWidth, button.iconColor);
          icons.forEach((icon) => buttonGroup.add(icon));
          refs.buttonTexts.push(undefined);
          refs.buttonIcons.push(icons);

          const hitRect = new Konva.Rect({
            x: currentX - CONTROL_HIT_X_OVERHANG,
            y: lineY - TOUCH_TARGET_HEIGHT / 2,
            width: buttonWidth + CONTROL_HIT_X_OVERHANG * 2,
            height: TOUCH_TARGET_HEIGHT,
            fill: 'rgba(0, 0, 0, 0.01)',
            listening: true,
          });
          hitRect.setAttr('tealchartCursor', 'pointer');
          this.clipTouchTargetToLabelSlot(hitRect, bound.lineId, i);

          this.bindButtonPress(hitRect, group, bound, button);
          this.bindLineSelectOnPress(hitRect, bound.lineId);
          buttonGroup.add(hitRect);
        } else {
          refs.buttonTexts.push(undefined);
          refs.buttonIcons.push(undefined);
        }

        labelGroup.add(buttonGroup);
      }

      refs.chartLabelGroup = labelGroup;
      group.setAttr('contentRefs', refs);
    }

    // Line all the way across if no chart label
    if (!chartLabel || chartLabel.segments.length === 0) {
      group.add(
        new Konva.Line({
          points: [lineStartX, lineY, priceAxisLabelX - PRICE_AXIS_RIGHT_PADDING, lineY],
          stroke: bound.color,
          strokeWidth: bound.lineWidth || 1,
          dash: lineDash,
          listening: false,
        }),
      );
    }

    const secondaryText = bound.countdownToTime
      ? formatCountdown(bound.countdownToTime, bound.countdownThenTime)
      : bound.label.secondaryText;
    const tagStyle = resolvePriceAxisTagStyle({ type: bound.type, label: bound.label, color: bound.color });
    const fontSize = getPriceAxisTagFontSize(bound);
    const paddingX = getPriceAxisTagPaddingX(bound);

    const refs = (group.getAttr('contentRefs') as CachedLineContentRefs | undefined) || {};
    const priceAxisRect = new Konva.Rect({
      x: priceAxisLabelX,
      y: priceAxisLabelY,
      width: bound.width,
      height: bound.height,
      fill: tagStyle.backgroundColor,
      stroke: tagStyle.borderColor,
      strokeWidth: 1,
      cornerRadius: 2,
      listening: false,
    });
    group.add(priceAxisRect);
    refs.priceAxisRect = priceAxisRect;

    if (secondaryText) {
      const fontFamily = this.getTextFontFamily();
      const primaryTextNode = new Konva.Text({
        x: priceAxisLabelX + paddingX,
        y: priceAxisLabelY + 1,
        width: Math.max(0, bound.width - paddingX * 2),
        height: bound.height / 2,
        text: bound.label.primaryText,
        fontSize,
        fontFamily,
        fill: tagStyle.textColor,
        align: 'center',
        verticalAlign: 'middle',
        listening: false,
      });
      group.add(primaryTextNode);
      refs.priceAxisPrimaryText = primaryTextNode;
      const tradingSecondaryTextNode = new Konva.Text({
        x: priceAxisLabelX + paddingX,
        y: priceAxisLabelY + bound.height / 2 - 1,
        width: Math.max(0, bound.width - paddingX * 2),
        height: bound.height / 2,
        text: secondaryText,
        fontSize,
        fontFamily,
        fill: tagStyle.textColor,
        align: 'center',
        verticalAlign: 'middle',
        listening: false,
      });
      group.add(tradingSecondaryTextNode);
      refs.priceAxisSecondaryText = tradingSecondaryTextNode;

      // Store reference for efficient countdown updates
      if (bound.countdownToTime !== undefined) {
        const existing = this.countdownTextNodes.get(bound.lineId) || [];
        existing.push({
          text: tradingSecondaryTextNode,
          targetTime: bound.countdownToTime,
          thenTime: bound.countdownThenTime,
        });
        this.countdownTextNodes.set(bound.lineId, existing);
      }
    } else {
      const fontFamily = this.getTextFontFamily();
      const primaryTextNode = new Konva.Text({
        x: priceAxisLabelX + paddingX,
        y: priceAxisLabelY,
        width: Math.max(0, bound.width - paddingX * 2),
        height: bound.height,
        text: bound.label.primaryText,
        fontSize,
        fontFamily,
        fill: tagStyle.textColor,
        align: 'center',
        verticalAlign: 'middle',
        listening: false,
      });
      group.add(primaryTextNode);
      refs.priceAxisPrimaryText = primaryTextNode;
    }

    group.setAttr('contentRefs', refs);
  }

  // ============================================================================
  // Private: Crosshair
  // ============================================================================

  private updateCrosshair(): void {
    const { height } = this.options;

    // Remove old crosshair lines (recreated each frame — lightweight, no interactions)
    this.crosshairVertical?.destroy();
    this.crosshairHorizontal?.destroy();
    this.crosshairVertical = null;
    this.crosshairHorizontal = null;

    if (!this.crosshair.visible) return;

    // Vertical line (on Konva layer)
    this.crosshairVertical = new Konva.Line({
      points: [this.crosshair.x, 0, this.crosshair.x, height],
      stroke: this.crosshair.color,
      strokeWidth: 1,
      dash: [4, 4],
      listening: false,
    });
    this.group.add(this.crosshairVertical);

    // Note: Horizontal crosshair line is drawn on canvas (renderLineOnCanvas: true)
    // Label is rendered by Konva through the price line system (floatingLabel: true)
    // Context menu "+" button is drawn by ChartCore on the crosshair canvas (not Konva)
  }

  // ============================================================================
  // Private: Keyboard Handler
  // ============================================================================

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') this.cancelDrag();
  };

  /** Ends the drag of a trade line, or the press that would start one, unsent. A held label button stays held. */
  private dropHandle = (): void => {
    if (this.activeDrag) this.cancelDrag();
    const handle = this.armedHandle;
    this.armedHandle = null;
    // Konva arms a drag on press and may start it moves later. This drops it without the redraw of `stopDrag`.
    if (handle?.draggable()) handle.draggable(false).draggable(true);
  };

  private setupCancelHandlers(): void {
    document.addEventListener('keydown', this.handleKeyDown, true);
    // Capture hears a drag's own press before the drag exists, so a press heard during one is another.
    for (const type of ['mousedown', 'touchstart']) window.addEventListener(type, this.dropHandle, true);
  }
}
