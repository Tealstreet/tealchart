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
  NativeTradeLineObjectType,
  NativeTradeLineRow,
} from '../utils/tradeLineLayout';
import type {
  NativeBracketDragSharedValues,
  NativeOrderDragSharedValues,
  NativeTradeLineBracketType,
} from './nativeOemsDragState';

import { isNativeLiveLastTradeCurrent } from '../render/nativeLiveTail';
import {
  getNativePriceAxisTagFloor,
  isNativeMainPaneVisible,
  isNativeYInMainPane,
  sharedPriceToNativeY,
} from '../render/nativeSharedViewport';
import { isNativeBracketPriceLineRefActive } from '../utils/nativeBracketPriceLines';
import {
  findNativeResolvedPriceAxisTagCenterY,
  findNativeResolvedPriceAxisTagHeight,
  isNativeResolvedPriceAxisTagHidden,
  resolveNativePriceAxisTagStackKeepingTradeTags,
} from '../utils/priceAxisTagLayout';
import { getNativePriceLineTagId, getNativeTradeLineTagId } from '../utils/priceAxisTagSources';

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
 * Where the canvas draws trade labels and their axis tags. Labels sit on their own lines,
 * never de-overlapped (TEAL-272); only the axis tags de-overlap, and their hit rows follow
 * them. Every hit test reads this one value, so a tap lands where a label or tag is drawn,
 * even while a data load holds the canvas on a static projection (TEAL-220).
 */
export interface NativeTradeLabelLayout {
  /** The de-overlapped axis tags as drawn, on the held scale while one is drawn; hidden tags are neither drawn nor hit. */
  axisTags: NativeResolvedPriceAxisTag[];
  /** Set while a held static projection draws the canvas; null while it draws from the shared viewport. */
  staticPriceScale: NativeTradeLinePriceScale | null;
  /** The bridge's revision of the held/live layout this was built for; see isNativeTradeLabelLayoutSettling. */
  revision?: number;
}

export const EMPTY_NATIVE_TRADE_LABEL_LAYOUT: NativeTradeLabelLayout = { axisTags: [], staticPriceScale: null };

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

/** A row's centre as drawn: a label on its line, an axis tag where the tag de-overlap put it. */
export function getNativeTradeLineRowCenterY(
  tradeLabelLayout: NativeTradeLabelLayout | undefined,
  row: Pick<NativeTradeLineRow, 'objectType' | 'objectId' | 'axisTag'>,
  priceY: number,
): number {
  'worklet';
  if (!row.axisTag || !tradeLabelLayout) return priceY;
  return findNativeResolvedPriceAxisTagCenterY(
    tradeLabelLayout.axisTags,
    getNativeTradeLineTagId(row.objectType, row.objectId),
    priceY,
  );
}

/**
 * The drawn trade tag whose painted box holds the point: an order's or position's, one of
 * their TP/SL, or a "+N" tag. Tags pack edge to edge, so the box is the tag's own height,
 * never the label band; on a shared edge the nearer centre wins.
 */
export function findNativeTradeAxisTagAt({
  tradeLabelLayout,
  x,
  y,
  frame,
}: {
  tradeLabelLayout?: NativeTradeLabelLayout;
  x: number;
  y: number;
  frame: NativeChartFrame;
}): NativeResolvedPriceAxisTag | null {
  'worklet';
  if (!tradeLabelLayout || x < frame.priceAxisHitLeft || x > frame.priceAxisRight) return null;
  let best: NativeResolvedPriceAxisTag | null = null;
  let bestDistance = Infinity;
  const tags = tradeLabelLayout.axisTags;
  for (let index = 0; index < tags.length; index += 1) {
    const tag = tags[index];
    if (tag.hidden || (!tag.trade && tag.overflowCount === undefined)) continue;
    const distance = Math.abs(y - tag.centerY);
    if (distance <= tag.height / 2 && distance < bestDistance) {
      best = tag;
      bestDistance = distance;
    }
  }
  return best;
}

/** The order or position a drawn trade tag selects: its own, or a TP/SL tag's owner. */
export function getNativeTradeAxisTagOwner(
  tag: NativeResolvedPriceAxisTag,
): { objectType: NativeTradeLineObjectType; objectId: string } | null {
  'worklet';
  const ownerTagId = tag.ownerTagId ?? tag.id;
  const separator = ownerTagId.indexOf(':');
  const objectType = ownerTagId.slice(0, separator);
  if (objectType !== 'order' && objectType !== 'position') return null;
  return { objectType, objectId: ownerTagId.slice(separator + 1) };
}

/** The tag ids a "+N" tag collapses, in stack order. */
export function getNativeTradeAxisTagOverflowIds(
  tradeLabelLayout: NativeTradeLabelLayout,
  overflow: NativeResolvedPriceAxisTag,
): string[] {
  'worklet';
  const tagIds: string[] = [];
  const tags = tradeLabelLayout.axisTags;
  for (let index = 0; index < tags.length; index += 1) {
    if (tags[index].collapsedInto === overflow.id) tagIds.push(tags[index].id);
  }
  return tagIds;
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

function getNativePriceAxisTagSourceRole(source: NativePriceAxisTagSource): 'trade' | 'readout' | undefined {
  'worklet';
  // An order's TP/SL tag is an order tag too: it is never dropped, only collapsed into "+N".
  if (source.sourceType === 'order' || source.sourceType === 'position' || source.bracketRef || source.tradeTag) {
    return 'trade';
  }
  if (source.sourceType === 'indicatorOutput') return 'readout';
  return undefined;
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
      role: getNativePriceAxisTagSourceRole(source),
      ownerTagId: source.bracketRef
        ? getNativeTradeLineTagId(source.bracketRef.objectType, source.bracketRef.objectId)
        : undefined,
    });
  }

  return resolveNativePriceAxisTagStackKeepingTradeTags(sources, frame.mainPane.top, getNativePriceAxisTagFloor(frame));
}

/**
 * The axis-tag stack on a held static projection: the same sources and de-overlap as the
 * live stack, priced on the held scale, with no drag or live tick (the static branch draws
 * every line at its own price). The static branch draws tags here and the hit tests read the
 * same values, so an order covered at the same price stays reachable from its tag (TEAL-272).
 */
export function resolveHeldNativePriceAxisTagCenters({
  priceAxisTagSources,
  staticPriceScale,
  sharedViewport,
  frame,
}: {
  priceAxisTagSources: readonly NativePriceAxisTagSource[];
  staticPriceScale: NativeTradeLinePriceScale;
  sharedViewport: NativeViewportSharedValues;
  frame: NativeChartFrame;
}): NativeResolvedPriceAxisTag[] {
  if (!isNativeMainPaneVisible(frame)) return [];
  const sources: NativePriceAxisTagCollisionSource[] = [];
  for (const source of priceAxisTagSources) {
    const priceY = nativeTradeLinePriceToY(source.price, staticPriceScale, sharedViewport, frame);
    if (!source.clampToPane && !isNativeYInMainPane(priceY, frame)) continue;
    sources.push({
      id: source.tagId,
      originalY: clampNativePriceAxisSourceY(source, priceY, frame),
      height: source.height,
      priority: source.priority,
      fixed: source.fixed,
      role: getNativePriceAxisTagSourceRole(source),
      ownerTagId: source.bracketRef
        ? getNativeTradeLineTagId(source.bracketRef.objectType, source.bracketRef.objectId)
        : undefined,
    });
  }
  return resolveNativePriceAxisTagStackKeepingTradeTags(sources, frame.mainPane.top, getNativePriceAxisTagFloor(frame));
}

export function findNativeTradeLineRowIndex({
  rows,
  tradeLabelLayout,
  x,
  y,
  sharedViewport,
  frame,
  tradeLabelHeight,
  hitSlop = NATIVE_TRADE_LABEL_HIT_SLOP,
}: {
  rows: readonly NativeTradeLineRow[];
  tradeLabelLayout?: NativeTradeLabelLayout;
  x: number;
  y: number;
  sharedViewport: NativeViewportSharedValues;
  frame: NativeChartFrame;
  tradeLabelHeight: number;
  hitSlop?: number;
}): number {
  'worklet';
  // Labels sit on their lines and overlap (TEAL-272), so a touch on a drawn label belongs to
  // the label drawn on top there: rows are in draw order, the last drawn last. Only in the
  // slop around the drawn boxes does the nearest centre win, as in the drag and action-zone
  // lookups, so a long-press beside a label opens that label's own order.
  let best = -1;
  let bestDistance = Infinity;
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const row = rows[index];
    const x1 = row.x1 ?? frame.contentLeft;
    const x2 = row.x2 ?? frame.priceAxisHitLeft;
    const priceY = nativeTradeLinePriceToY(row.price, tradeLabelLayout?.staticPriceScale, sharedViewport, frame);
    if (!isNativeYInMainPane(priceY, frame)) continue;
    // A tag collapsed into a "+N" tag is not drawn, so it is not hit either.
    if (
      row.axisTag &&
      tradeLabelLayout &&
      isNativeResolvedPriceAxisTagHidden(
        tradeLabelLayout.axisTags,
        getNativeTradeLineTagId(row.objectType, row.objectId),
      )
    ) {
      continue;
    }
    const centerY = getNativeTradeLineRowCenterY(tradeLabelLayout, row, priceY);
    if (x < x1 || x > x2) continue;
    // A tag row is its painted tag, packed edge to edge with its neighbours; a label row is the label.
    const halfHeight =
      row.axisTag && tradeLabelLayout
        ? findNativeResolvedPriceAxisTagHeight(
            tradeLabelLayout.axisTags,
            getNativeTradeLineTagId(row.objectType, row.objectId),
            tradeLabelHeight,
          ) / 2
        : tradeLabelHeight / 2;
    if (Math.abs(y - centerY) <= halfHeight) return index;
    if (Math.abs(y - centerY) <= halfHeight + hitSlop) {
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
  // The label a tap or long-press here would pick owns the touch, ties included: on a drawn
  // label that is the one drawn on top (TEAL-272), so only its own drag zone may take it, and
  // a position drawn over an order refuses the order underneath. Off every label, close
  // labels' slop bands overlap and the nearest centre wins; equal distance keeps the later zone.
  const tag = findNativeTradeAxisTagAt({ tradeLabelLayout, x, y, frame });
  if (tag) {
    const owner = getNativeTradeAxisTagOwner(tag);
    if (
      !owner ||
      owner.objectType !== 'order' ||
      tag.overflowCount !== undefined ||
      tag.id !== getNativeTradeLineTagId('order', owner.objectId)
    )
      return -1;
    // Only the order's own tag can borrow its existing editable label handle.
    // Attached brackets and liquidation tags never move their parent order.
    let match = -1;
    for (let index = 0; index < zones.length; index += 1) {
      if (zones[index].objectId !== owner.objectId) continue;
      if (match !== -1) return -1;
      match = index;
    }
    return match;
  }
  const rowIndex = findNativeTradeLineRowIndex({
    rows,
    tradeLabelLayout,
    x,
    y,
    sharedViewport,
    frame,
    tradeLabelHeight,
  });
  const owner = rowIndex >= 0 ? rows[rowIndex] : null;
  if (owner && owner.objectType !== 'order') return -1;
  let best = -1;
  let bestDistance = Infinity;
  for (let index = zones.length - 1; index >= 0; index -= 1) {
    const zone = zones[index];
    if (owner && zone.objectId !== owner.objectId) continue;
    const priceY = nativeTradeLinePriceToY(zone.price, tradeLabelLayout?.staticPriceScale, sharedViewport, frame);
    if (!isNativeYInMainPane(priceY, frame)) continue;
    const zoneTop = priceY - tradeLabelHeight / 2;
    if (
      x >= zone.x1 &&
      x <= zone.x2 &&
      y >= zoneTop - NATIVE_TRADE_LABEL_HIT_SLOP &&
      y <= zoneTop + tradeLabelHeight + NATIVE_TRADE_LABEL_HIT_SLOP
    ) {
      const distance = Math.abs(y - priceY);
      if (distance < bestDistance) {
        best = index;
        bestDistance = distance;
      }
    }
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
  // label beside it. The label a tap would pick owns the touch: only its own controls
  // compete, so a tap on one order's text never cancels the next order and a foreign line
  // never shadows the touched label's own ✕. Off every label, all controls compete.
  // A drawn axis tag owns its own pixels: no TP/SL line or control reaching under it takes them.
  if (findNativeTradeAxisTagAt({ tradeLabelLayout, x, y, frame })) return -1;
  const rowIndex = findNativeTradeLineRowIndex({
    rows,
    tradeLabelLayout,
    x,
    y,
    sharedViewport,
    frame,
    tradeLabelHeight,
  });
  const owner = rowIndex >= 0 ? rows[rowIndex] : null;
  let best = -1;
  let bestDistance = Infinity;
  for (let index = zones.length - 1; index >= 0; index -= 1) {
    const zone = zones[index];
    if (owner && (zone.objectType !== owner.objectType || zone.objectId !== owner.objectId)) continue;
    const priceY = nativeTradeLinePriceToY(zone.price, tradeLabelLayout?.staticPriceScale, sharedViewport, frame);
    if (!isNativeYInMainPane(priceY, frame)) continue;
    // Labels and their controls sit on their lines, as the TP/SL line bands do.
    const centerY = priceY;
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

export function findNativeTradeLineRow(
  args: Parameters<typeof findNativeTradeLineRowIndex>[0],
): NativeTradeLineRow | null {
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
  // A TP/SL tag can drag only its unique editable bracket line. Other tags
  // (including liquidations and overflow) keep blocking every underlying zone.
  const tag = findNativeTradeAxisTagAt(args);
  if (tag) {
    const owner = getNativeTradeAxisTagOwner(tag);
    if (!owner || tag.overflowCount !== undefined) return -1;
    let match = -1;
    for (let index = 0; index < args.zones.length; index += 1) {
      const zone = args.zones[index];
      if (
        zone.lineDrag &&
        isNativeBracketActionType(zone.actionType) &&
        zone.objectType === owner.objectType &&
        zone.objectId === owner.objectId &&
        tag.id === getNativePriceLineTagId(`${zone.objectId}-${zone.actionType}`)
      ) {
        if (match !== -1) return -1;
        match = index;
      }
    }
    return match;
  }
  // Else a bracket drag starts only from the control the tap resolver would choose.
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
    findNativeTradeAxisTagAt({ tradeLabelLayout, x, y, frame }) ||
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
