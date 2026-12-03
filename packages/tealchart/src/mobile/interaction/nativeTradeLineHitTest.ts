import type { LabelXRange } from '../../utils/labelAttachment';
import type { NativeChartFrame } from '../render/nativeChartFrame';
import type { NativeLiveLastTrade } from '../render/nativeLiveTail';
import type { NativeChartProjection } from '../render/nativeProjection';
import type { NativeViewportSharedValues } from '../render/nativeSharedViewport';
import type { NativePriceAxisTagCollisionSource, NativeResolvedPriceAxisTag } from '../utils/priceAxisTagLayout';
import type { NativePriceAxisTagSource } from '../utils/priceAxisTagSources';
import type {
  NativeOrderDragZone,
  NativeTradeLineActionType,
  NativeTradeLineActionZone,
  NativeTradeLineRow,
} from '../utils/tradeLineLayout';
import type {
  NativeBracketDragSharedValues,
  NativeOrderDragSharedValues,
  NativeTradeLineBracketType,
} from './nativeOemsDragState';

import {
  getNativePriceAxisTagFloor,
  isNativeMainPaneVisible,
  isNativeYInMainPane,
  sharedPriceToNativeY,
} from '../render/nativeSharedViewport';
import { isNativeLiveLastTradeCurrent } from '../render/nativeLiveTail';
import { groupLabelsByXOverlap } from '../../utils/labelAttachment';
import { isNativeBracketPriceLineRefActive } from '../utils/nativeBracketPriceLines';
import { findNativeResolvedPriceAxisTagCenterY, resolveNativePriceAxisTagStack } from '../utils/priceAxisTagLayout';
import { getNativeBracketDragTagId, getNativeTradeLineTagId } from '../utils/priceAxisTagSources';

export const NATIVE_TRADE_LABEL_HIT_SLOP = 8;
/** Half-height of the band along an editable TP/SL line: thin, so pans across the line still pan. */
export const NATIVE_BRACKET_LINE_HIT_SLOP = 10;

/** The main-pane price scale a held static projection draws trade lines on, as plain numbers a worklet can read. */
export interface NativeTradeLinePriceScale {
  top: number;
  height: number;
  priceMin: number;
  priceMax: number;
}

/**
 * The trade-label stack and the price scale it was resolved on. Drawing and every
 * label hit test read this one value, so a tap lands where the label is drawn even
 * while a data load holds the canvas on a static projection (TEAL-220).
 */
export interface NativeTradeLabelLayout {
  labels: NativeResolvedPriceAxisTag[];
  /** Set while a held static projection draws the canvas; null while it draws from the shared viewport. */
  staticPriceScale: NativeTradeLinePriceScale | null;
  /** The bridge's revision of the held/live layout this was built for; see isNativeTradeLabelLayoutSettling. */
  revision?: number;
}

export const EMPTY_NATIVE_TRADE_LABEL_LAYOUT: NativeTradeLabelLayout = { labels: [], staticPriceScale: null };

/**
 * The canvas swaps between its held and live branches on the React commit, while
 * gestures read a derived layout whose mapper restarts a frame later. Until it does,
 * the layout's revision trails the drawn one written in a layout effect, and a label
 * under the finger may be another label in this layout: destructive touches wait.
 */
export function isNativeTradeLabelLayoutSettling(
  tradeLabelLayout: NativeTradeLabelLayout | undefined,
  drawnRevision: { value: number } | undefined,
): boolean {
  'worklet';
  if (!tradeLabelLayout || !drawnRevision || tradeLabelLayout.revision === undefined) return false;
  return tradeLabelLayout.revision !== drawnRevision.value;
}

export function getNativeTradeLinePriceScale(projection: NativeChartProjection): NativeTradeLinePriceScale {
  const { mainPane } = projection;
  return { top: mainPane.top, height: mainPane.height, priceMin: mainPane.yMin, priceMax: mainPane.yMax };
}

/** Where a trade line, its label and its TP/SL band sit: on the held scale while one is drawn, else the shared viewport. */
export function nativeTradeLinePriceToY(
  price: number,
  staticPriceScale: NativeTradeLinePriceScale | null | undefined,
  sharedViewport: NativeViewportSharedValues,
  frame: NativeChartFrame,
): number {
  'worklet';
  if (!staticPriceScale) return sharedPriceToNativeY(price, sharedViewport, frame);
  const { top, height, priceMin, priceMax } = staticPriceScale;
  const range = priceMax - priceMin;
  if (range === 0) return top + height / 2;
  return top + ((priceMax - price) / range) * height;
}

/**
 * A trade label is drawn at its centre in the trade-label stack, so labels a few
 * ticks apart stack instead of covering each other's controls (GLYDE-462). Hits
 * on a label follow it there; without the stack they fall back to the price.
 */
export function getNativeTradeLabelCenterY(
  tradeLabelLayout: NativeTradeLabelLayout | undefined,
  objectType: 'order' | 'position',
  objectId: string,
  priceY: number,
): number {
  'worklet';
  if (!tradeLabelLayout) return priceY;
  return findNativeResolvedPriceAxisTagCenterY(
    tradeLabelLayout.labels,
    getNativeTradeLineTagId(objectType, objectId),
    priceY,
  );
}

export function sharedPriceToNativeLineY(
  price: number,
  sharedViewport: NativeViewportSharedValues,
  frame: NativeChartFrame,
): number {
  'worklet';
  return sharedPriceToNativeY(price, sharedViewport, frame);
}

export function getNativePriceAxisSourcePrice(
  source: NativePriceAxisTagSource,
  orderDragState: NativeOrderDragSharedValues,
  liveLastTrade?: NativeLiveLastTrade | null,
): number {
  'worklet';
  if (source.sourceType === 'order' && orderDragState.activeObjectId.value === source.objectId) {
    return orderDragState.activePrice.value;
  }
  const live = liveLastTrade ?? null;
  if (isNativeLiveLastTradeCurrent(live, source.live)) return live.price;
  return source.price;
}

/**
 * A dragged line's tag leaves the de-overlap stack.
 *
 * While it was in, it was displaced by its neighbours and shoved them back, and
 * the whole stack re-resolved every frame of the drag - so dragging one order
 * made every other tag on the axis jitter. Out of the stack it pins to the drag
 * price and draws above, which is how the crosshair tag has always behaved.
 */
export function isNativePriceAxisTagSourceSuppressedByOrderDrag(
  source: NativePriceAxisTagSource,
  orderDragState: NativeOrderDragSharedValues,
): boolean {
  'worklet';
  return source.sourceType === 'order' && orderDragState.activeObjectId.value === source.objectId;
}

export function isNativePriceAxisTagSourceSuppressedByBracketDrag(
  source: NativePriceAxisTagSource,
  bracketDragState: NativeBracketDragSharedValues,
): boolean {
  'worklet';
  return isNativeBracketPriceLineRefActive(source.bracketRef, bracketDragState);
}

export function getNativePriceAxisSourceCenterY({
  source,
  sharedViewport,
  frame,
  liveLastTrade,
  orderDragState,
}: {
  source: NativePriceAxisTagSource;
  sharedViewport: NativeViewportSharedValues;
  frame: NativeChartFrame;
  liveLastTrade?: NativeLiveLastTrade | null;
  orderDragState: NativeOrderDragSharedValues;
}): number {
  'worklet';
  return sharedPriceToNativeLineY(
    getNativePriceAxisSourcePrice(source, orderDragState, liveLastTrade),
    sharedViewport,
    frame,
  );
}

function clampNativePriceAxisSourceY(source: NativePriceAxisTagSource, y: number, frame: NativeChartFrame): number {
  'worklet';
  if (!source.clampToPane) return y;
  return Math.min(Math.max(y, frame.mainPane.top), frame.mainPane.bottom);
}

export function resolveNativePriceAxisTagCenters({
  priceAxisTagSources,
  sharedViewport,
  frame,
  orderDragState,
  bracketDragState,
  liveLastTrade,
  priceAxisTagHeight,
}: {
  priceAxisTagSources: readonly NativePriceAxisTagSource[];
  sharedViewport: NativeViewportSharedValues;
  frame: NativeChartFrame;
  orderDragState: NativeOrderDragSharedValues;
  bracketDragState: NativeBracketDragSharedValues;
  liveLastTrade?: NativeLiveLastTrade | null;
  priceAxisTagHeight: number;
}) {
  'worklet';
  // A collapsed pane gives the stack a degenerate range to place tags in, and
  // nothing it belongs to is on screen anyway.
  if (!isNativeMainPaneVisible(frame)) return [];

  const sources: NativePriceAxisTagCollisionSource[] = [];

  for (let index = 0; index < priceAxisTagSources.length; index += 1) {
    const source = priceAxisTagSources[index];
    if (isNativePriceAxisTagSourceSuppressedByBracketDrag(source, bracketDragState)) continue;
    if (isNativePriceAxisTagSourceSuppressedByOrderDrag(source, orderDragState)) continue;
    const priceY = sharedPriceToNativeLineY(
      getNativePriceAxisSourcePrice(source, orderDragState, liveLastTrade),
      sharedViewport,
      frame,
    );
    if (!source.clampToPane && !isNativeYInMainPane(priceY, frame)) continue;
    sources.push({
      id: source.tagId,
      originalY: clampNativePriceAxisSourceY(
        source,
        getNativePriceAxisSourceCenterY({
          source,
          sharedViewport,
          frame,
          liveLastTrade,
          orderDragState,
        }),
        frame,
      ),
      height: source.height,
      priority: source.priority,
      fixed: source.fixed,
    });
  }

  return resolveNativePriceAxisTagStack(sources, frame.mainPane.top, getNativePriceAxisTagFloor(frame));
}

/**
 * One group of trade labels that share an x (TEAL-272). Labels that hold their line (positions
 * and passive labels) stack among themselves, then anchor the stack while order labels with
 * controls stack around them. If that drops a label from the stack, leaves any two labels
 * overlapping, or puts an order label past the pane, a press could act on the wrong label or reach
 * no control, so the group stacks as it did before, every label free to move; the drawn leaders
 * keep each joined to its line.
 */
function resolveNativeTradeLabelGroup(
  sources: readonly NativePriceAxisTagCollisionSource[],
  held: readonly boolean[],
  top: number,
  floor: number,
): NativeResolvedPriceAxisTag[] {
  'worklet';
  const holding: NativePriceAxisTagCollisionSource[] = [];
  for (let index = 0; index < sources.length; index += 1) {
    if (held[index]) holding.push(sources[index]);
  }
  if (holding.length === 0) return resolveNativePriceAxisTagStack(sources, top, floor);
  const heldAt = resolveNativePriceAxisTagStack(holding, top, floor);
  // A crowded held stack can run a label past the pane, where the pinned pass would drop it and
  // it would fall back to its price over a neighbour (#1600 review): every label must resolve.
  if (heldAt.length !== holding.length) return resolveNativePriceAxisTagStack(sources, top, floor);
  const pinned: NativePriceAxisTagCollisionSource[] = [];
  for (let index = 0; index < sources.length; index += 1) {
    const source = sources[index];
    if (!held[index]) {
      pinned.push(source);
      continue;
    }
    const centerY = findNativeResolvedPriceAxisTagCenterY(heldAt, source.id, source.originalY);
    pinned.push({ id: source.id, originalY: centerY, height: source.height, priority: source.priority, fixed: true });
  }
  const resolved = resolveNativePriceAxisTagStack(pinned, top, floor);
  if (resolved.length !== sources.length) return resolveNativePriceAxisTagStack(sources, top, floor);
  const byCentre = resolved.slice().sort((a, b) => a.centerY - b.centerY);
  for (let index = 0; index < byCentre.length; index += 1) {
    const label = byCentre[index];
    const next = byCentre[index + 1];
    // An order label clamped between held labels overlaps them, and the press on the label
    // drawn there would act on the order under it (#1600 review): stack as before instead.
    const overlapsNext = next !== undefined && next.centerY - label.centerY < (label.height + next.height) / 2 - 0.5;
    const leavesPane =
      !label.fixed && (label.centerY - label.height / 2 < top - 0.5 || label.centerY + label.height / 2 > floor + 0.5);
    if (overlapsNext || leavesPane) return resolveNativePriceAxisTagStack(sources, top, floor);
  }
  return resolved;
}

/**
 * The trade-label stack: order and position labels de-overlapped against each
 * other only. Riding the axis-tag stack moved a label off its price whenever its
 * tag gave way to a tag with no label, such as last trade: a buy 0.1 under last
 * was drawn a tag's height lower, reading tens of dollars under the market.
 *
 * Only labels that share an x can cover each other, so only they stack, and position
 * labels and passive labels (a liquidation line) keep their line while order labels with
 * controls give way (TEAL-272). A label the stack still moves is joined back to its line by a leader.
 *
 * A held static projection resolves on its own scale with no drag state, since
 * its static branch draws every line at its own price whether dragged or not.
 */
export function resolveNativeTradeLabelLayout({
  priceAxisTagSources,
  sharedViewport,
  staticPriceScale,
  frame,
  orderDragState,
  tradeLabelHeight,
}: {
  priceAxisTagSources: readonly NativePriceAxisTagSource[];
  sharedViewport: NativeViewportSharedValues;
  staticPriceScale: NativeTradeLinePriceScale | null;
  frame: NativeChartFrame;
  orderDragState?: NativeOrderDragSharedValues;
  tradeLabelHeight: number;
}): NativeTradeLabelLayout {
  'worklet';
  if (!isNativeMainPaneVisible(frame)) return { labels: [], staticPriceScale };

  const sources: NativePriceAxisTagCollisionSource[] = [];
  const held: boolean[] = [];
  const xRanges: LabelXRange[] = [];
  for (let index = 0; index < priceAxisTagSources.length; index += 1) {
    const source = priceAxisTagSources[index];
    if (source.sourceType !== 'order' && source.sourceType !== 'position') continue;
    // A dragged label follows the drag price, out of the stack like its tag.
    if (orderDragState && isNativePriceAxisTagSourceSuppressedByOrderDrag(source, orderDragState)) continue;
    const priceY = nativeTradeLinePriceToY(source.price, staticPriceScale, sharedViewport, frame);
    if (!isNativeYInMainPane(priceY, frame)) continue;
    sources.push({ id: source.tagId, originalY: priceY, height: tradeLabelHeight, priority: source.priority });
    held.push(source.sourceType === 'position' || source.passive === true);
    // A label whose x is not known yet shares every x, as before.
    xRanges.push({ left: source.labelLeft ?? -Infinity, right: source.labelRight ?? Infinity });
  }

  const top = frame.mainPane.top;
  const floor = getNativePriceAxisTagFloor(frame);
  const groups = groupLabelsByXOverlap(xRanges);
  const labels: NativeResolvedPriceAxisTag[] = [];
  for (let group = 0; group < sources.length; group += 1) {
    const groupSources: NativePriceAxisTagCollisionSource[] = [];
    const groupHeld: boolean[] = [];
    for (let index = 0; index < sources.length; index += 1) {
      if (groups[index] !== group) continue;
      groupSources.push(sources[index]);
      groupHeld.push(held[index]);
    }
    if (groupSources.length === 0) continue;
    const resolved = resolveNativeTradeLabelGroup(groupSources, groupHeld, top, floor);
    for (let index = 0; index < resolved.length; index += 1) labels.push(resolved[index]);
  }

  return { labels, staticPriceScale };
}

export function findNativeTradeLineRowIndex({
  rows,
  tradeLabelLayout,
  x,
  y,
  sharedViewport,
  frame,
  tradeLabelHeight,
}: {
  rows: readonly NativeTradeLineRow[];
  tradeLabelLayout?: NativeTradeLabelLayout;
  x: number;
  y: number;
  sharedViewport: NativeViewportSharedValues;
  frame: NativeChartFrame;
  tradeLabelHeight: number;
}): number {
  'worklet';
  // Nearest label centre wins over array order, as in the drag and action-zone lookups,
  // so a long-press on a stacked label opens that label's own order.
  let best = -1;
  let bestDistance = Infinity;
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const row = rows[index];
    const x1 = row.x1 ?? frame.contentLeft;
    const x2 = row.x2 ?? frame.priceAxisHitLeft;
    const priceY = nativeTradeLinePriceToY(row.price, tradeLabelLayout?.staticPriceScale, sharedViewport, frame);
    if (!isNativeYInMainPane(priceY, frame)) continue;
    const centerY = getNativeTradeLabelCenterY(tradeLabelLayout, row.objectType, row.objectId, priceY);
    const zoneTop = centerY - tradeLabelHeight / 2;
    if (
      x >= x1 &&
      x <= x2 &&
      y >= zoneTop - NATIVE_TRADE_LABEL_HIT_SLOP &&
      y <= zoneTop + tradeLabelHeight + NATIVE_TRADE_LABEL_HIT_SLOP
    ) {
      const distance = Math.abs(y - centerY);
      if (distance < bestDistance) {
        best = index;
        bestDistance = distance;
      }
    }
  }
  return best;
}

export function findNativeOrderDragZoneIndex({
  zones,
  rows,
  tradeLabelLayout,
  x,
  y,
  sharedViewport,
  frame,
  tradeLabelHeight,
}: {
  zones: readonly NativeOrderDragZone[];
  rows: readonly NativeTradeLineRow[];
  tradeLabelLayout?: NativeTradeLabelLayout;
  x: number;
  y: number;
  sharedViewport: NativeViewportSharedValues;
  frame: NativeChartFrame;
  tradeLabelHeight: number;
}): number {
  'worklet';
  // Stacked labels' slop bands overlap, so the label whose centre is nearest the finger
  // wins, as in the action-zone lookup; equal distance keeps the topmost (later) zone.
  let best = -1;
  let bestDistance = Infinity;
  for (let index = zones.length - 1; index >= 0; index -= 1) {
    const zone = zones[index];
    const priceY = nativeTradeLinePriceToY(zone.price, tradeLabelLayout?.staticPriceScale, sharedViewport, frame);
    if (!isNativeYInMainPane(priceY, frame)) continue;
    const centerY = getNativeTradeLabelCenterY(tradeLabelLayout, 'order', zone.objectId, priceY);
    const zoneTop = centerY - tradeLabelHeight / 2;
    if (
      x >= zone.x1 &&
      x <= zone.x2 &&
      y >= zoneTop - NATIVE_TRADE_LABEL_HIT_SLOP &&
      y <= zoneTop + tradeLabelHeight + NATIVE_TRADE_LABEL_HIT_SLOP
    ) {
      const distance = Math.abs(y - centerY);
      if (distance < bestDistance) {
        best = index;
        bestDistance = distance;
      }
    }
  }
  if (best < 0) return -1;
  // The label a tap or long-press here would pick owns the touch, ties included: when that is
  // another label (a position stacked on this order), no drag may move the order underneath.
  const rowIndex = findNativeTradeLineRowIndex({ rows, tradeLabelLayout, x, y, sharedViewport, frame, tradeLabelHeight });
  if (rowIndex >= 0) {
    const row = rows[rowIndex];
    if (row.objectType !== 'order' || row.objectId !== zones[best].objectId) return -1;
  }
  return best;
}

export function findNativeOrderDragZone(
  args: Parameters<typeof findNativeOrderDragZoneIndex>[0],
): NativeOrderDragZone | null {
  'worklet';
  const index = findNativeOrderDragZoneIndex(args);
  return index >= 0 ? args.zones[index] : null;
}

export function findNativeOrderDragZoneByObjectId(
  zones: readonly NativeOrderDragZone[],
  objectId: string,
): NativeOrderDragZone | null {
  'worklet';
  if (objectId === '') return null;
  for (let index = 0; index < zones.length; index += 1) {
    if (zones[index].objectId === objectId) return zones[index];
  }
  return null;
}

export function findNativeTradeLineActionZoneIndex({
  zones,
  rows,
  tradeLabelLayout,
  x,
  y,
  sharedViewport,
  frame,
  tradeLabelHeight,
}: {
  zones: readonly NativeTradeLineActionZone[];
  rows: readonly NativeTradeLineRow[];
  tradeLabelLayout?: NativeTradeLabelLayout;
  x: number;
  y: number;
  sharedViewport: NativeViewportSharedValues;
  frame: NativeChartFrame;
  tradeLabelHeight: number;
}): number {
  'worklet';
  // Lines closer than a label plus its slop share a band, so the line nearest the finger
  // wins rather than array order: an SL's ✕ 15 pt under a limit's TP chip opened the
  // chip's picker (AGT-162). Equal distance keeps the topmost (later) zone.
  // A TP/SL line band yields to any label control at the same distance.
  // A short label's ✕ slop, or another order's TP/SL line, can reach over a neighbouring
  // label stacked beside it. The label a tap would pick owns the touch: only its own controls
  // compete, so a tap on one order's text never cancels the next order and a foreign line
  // never shadows the touched label's own ✕. Off every label, all controls compete.
  const rowIndex = findNativeTradeLineRowIndex({ rows, tradeLabelLayout, x, y, sharedViewport, frame, tradeLabelHeight });
  const owner = rowIndex >= 0 ? rows[rowIndex] : null;
  let best = -1;
  let bestDistance = Infinity;
  for (let index = zones.length - 1; index >= 0; index -= 1) {
    const zone = zones[index];
    if (owner && (zone.objectType !== owner.objectType || zone.objectId !== owner.objectId)) continue;
    const priceY = nativeTradeLinePriceToY(zone.price, tradeLabelLayout?.staticPriceScale, sharedViewport, frame);
    if (!isNativeYInMainPane(priceY, frame)) continue;
    // A TP/SL line band stays on its line; label controls follow the stacked label.
    const centerY = zone.lineDrag
      ? priceY
      : getNativeTradeLabelCenterY(tradeLabelLayout, zone.objectType, zone.objectId, priceY);
    const zoneTop = centerY - tradeLabelHeight / 2;
    const inBand = zone.lineDrag
      ? Math.abs(y - priceY) <= NATIVE_BRACKET_LINE_HIT_SLOP
      : y >= zoneTop - NATIVE_TRADE_LABEL_HIT_SLOP && y <= zoneTop + tradeLabelHeight + NATIVE_TRADE_LABEL_HIT_SLOP;
    if (x >= zone.x1 && x <= zone.x2 && inBand) {
      const distance = Math.abs(y - centerY) + (zone.lineDrag ? 0.5 : 0);
      if (distance < bestDistance) {
        best = index;
        bestDistance = distance;
      }
    }
  }
  return best;
}

export function findNativeTradeLineActionZone(
  args: Parameters<typeof findNativeTradeLineActionZoneIndex>[0],
): NativeTradeLineActionZone | null {
  'worklet';
  const index = findNativeTradeLineActionZoneIndex(args);
  return index >= 0 ? args.zones[index] : null;
}

export function findNativeTradeLineRow(args: Parameters<typeof findNativeTradeLineRowIndex>[0]): NativeTradeLineRow | null {
  'worklet';
  const index = findNativeTradeLineRowIndex(args);
  return index >= 0 ? args.rows[index] : null;
}

export function isNativeBracketActionType(
  actionType: NativeTradeLineActionType,
): actionType is NativeTradeLineBracketType {
  'worklet';
  return actionType === 'tp' || actionType === 'sl';
}

export function findNativeBracketDragZoneIndex(args: Parameters<typeof findNativeTradeLineActionZoneIndex>[0]): number {
  'worklet';
  // A bracket drag starts only from the control the tap resolver would choose, so a
  // press aimed at a neighbouring line's ✕ can never begin a TP/SL drag (AGT-162).
  const index = findNativeTradeLineActionZoneIndex(args);
  return index >= 0 && isNativeBracketActionType(args.zones[index].actionType) ? index : -1;
}

export function findNativeBracketDragZone(
  args: Parameters<typeof findNativeBracketDragZoneIndex>[0],
): NativeTradeLineActionZone | null {
  'worklet';
  const index = findNativeBracketDragZoneIndex(args);
  return index >= 0 ? args.zones[index] : null;
}

type NativeTradeLineTargetInput = {
  actionZones: readonly NativeTradeLineActionZone[];
  orderDragZones: readonly NativeOrderDragZone[];
  rows: readonly NativeTradeLineRow[];
  tradeLabelLayout?: NativeTradeLabelLayout;
  x: number;
  y: number;
  sharedViewport: NativeViewportSharedValues;
  frame: NativeChartFrame;
  tradeLabelHeight: number;
};

/** Whether the point is on any trade-line label, control, drag body or TP/SL band. */
export function isNativeTradeLineTarget({
  actionZones,
  orderDragZones,
  rows,
  tradeLabelLayout,
  x,
  y,
  sharedViewport,
  frame,
  tradeLabelHeight,
}: NativeTradeLineTargetInput): boolean {
  'worklet';
  return Boolean(
    findNativeTradeLineRow({ rows, tradeLabelLayout, x, y, sharedViewport, frame, tradeLabelHeight }) ||
      findNativeTradeLineActionZone({
        zones: actionZones,
        rows,
        tradeLabelLayout,
        x,
        y,
        sharedViewport,
        frame,
        tradeLabelHeight,
      }) ||
      findNativeOrderDragZone({
        zones: orderDragZones,
        rows,
        tradeLabelLayout,
        x,
        y,
        sharedViewport,
        frame,
        tradeLabelHeight,
      }),
  );
}

export function canBeginNativeChartPan(args: NativeTradeLineTargetInput): boolean {
  'worklet';
  if (isNativeTradeLineTarget(args)) return false;
  const { frame, x, y } = args;
  // Any pane, not just the main one. Bounding this to mainPane meant a drag
  // starting inside an indicator pane began no gesture at all, so those panes
  // could not be panned or scrolled through time.
  return (
    x >= frame.contentLeft &&
    x < frame.priceAxisHitLeft &&
    frame.panes.some((pane) => y >= pane.top && y <= pane.bottom)
  );
}
