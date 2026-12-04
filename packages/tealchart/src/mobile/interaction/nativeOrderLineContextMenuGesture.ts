import type { NativeTradeLabelLayout } from './nativeTradeLineHitTest';
import type { SharedValue } from 'react-native-reanimated';
import type { NativeChartFrame } from '../render/nativeChartFrame';
import type { NativeViewportSharedValues } from '../render/nativeSharedViewport';
import type { NativeTradeLineActionZone, NativeTradeLineRow } from '../utils/tradeLineLayout';
import type { NativeGestureControlZone } from './nativeGestureControlZones';
import type { NativeOrderDragInteractionState } from './nativeOemsDragState';

import { Gesture } from 'react-native-gesture-handler';
import { runOnJS } from 'react-native-worklets';

import { isNativeYInMainPane } from '../render/nativeSharedViewport';
import { isNativeReservedControlPoint } from './nativeGestureControlZones';
import {
  hasNativeOrderTouchState,
  NATIVE_BRACKET_DRAG_THRESHOLD,
  retireNativeOrderDragTouch,
} from './nativeOemsDragState';
import {
  findNativeTradeAxisTagAt,
  findNativeTradeLineActionZone,
  findNativeTradeLineRow,
  getNativeTradeAxisTagOwner,
  isNativeTradeLabelLayoutSettling,
  NATIVE_TRADE_LABEL_HIT_SLOP,
  nativeTradeLinePriceToY,
} from './nativeTradeLineHitTest';

/** The platform's usual hold; well under the crosshair's 2s long-press. */
export const NATIVE_ORDER_LINE_CONTEXT_MENU_LONG_PRESS_MS = 500;
/**
 * Vertical travel a held finger may drift and still open the menu (TEAL-62). UIKit's long-press
 * `allowableMovement` defaults to 10 pt and Android's touch slop is about 8 dp: a resting fingertip
 * drifts a few points over half a second, while a drag crosses 10 pt within a few frames. Vertical
 * only, because the order drag is vertical; the old 8 pt in any direction almost never held.
 * Mobile's shared hold helper (TEAL-63) should reuse these numbers.
 */
export const NATIVE_ORDER_LINE_MENU_MAX_Y_TRAVEL = 10;
/** Sideways drift moves no order, so it gets more room; past this the press is a pan, not a hold. */
export const NATIVE_ORDER_LINE_MENU_MAX_TRAVEL = 24;
/**
 * A double-tap's taps may travel no further than the drag commits from, so a double-tap that opens
 * the menu cannot also have moved the order (`getNativeOrderDragCommit` refuses under it).
 */
export const NATIVE_ORDER_LINE_MENU_DOUBLE_TAP_MAX_TRAVEL = NATIVE_BRACKET_DRAG_THRESHOLD;

export interface NativeOrderLineContextMenuHitInput {
  controlZones: readonly NativeGestureControlZone[];
  frame: NativeChartFrame;
  resetViewVisible?: SharedValue<boolean>;
  rows: readonly NativeTradeLineRow[];
  tradeLabelLayout?: NativeTradeLabelLayout;
  sharedViewport: NativeViewportSharedValues;
  tradeLabelHeight: number;
  tradeLineActionZones: readonly NativeTradeLineActionZone[];
  x: number;
  y: number;
  /** Long-press uses painted labels/tags; double-tap retains its line target. */
  labelOnly?: boolean;
}

/**
 * Resolve menu ownership from the current drawn labels and tags. Long-press excludes
 * bare lines and hit slop; double-tap keeps its existing line span. Buttons keep taps.
 */
export function findNativeOrderLineContextMenuRow({
  controlZones,
  frame,
  resetViewVisible,
  rows,
  tradeLabelLayout,
  sharedViewport,
  tradeLabelHeight,
  tradeLineActionZones,
  x,
  y,
  labelOnly = false,
}: NativeOrderLineContextMenuHitInput): NativeTradeLineRow | null {
  'worklet';
  if (isNativeReservedControlPoint({ controlZones, frame, resetViewVisible, x, y })) return null;
  const tag = findNativeTradeAxisTagAt({ tradeLabelLayout, x, y, frame });
  if (tag) {
    if (!labelOnly) return null;
    const owner = getNativeTradeAxisTagOwner(tag);
    if (!owner || owner.objectType !== 'order' || tag.overflowCount !== undefined) return null;
    return (
      rows.find((row) => row.objectType === 'order' && row.objectId === owner.objectId && row.contextMenu) ?? null
    );
  }
  const hitArgs = {
    rows, tradeLabelLayout, x, y, sharedViewport, frame, tradeLabelHeight,
    hitSlop: labelOnly ? 0 : undefined,
  };
  if (findNativeTradeLineActionZone({ ...hitArgs, zones: tradeLineActionZones })) return null;
  const labelOrTag = findNativeTradeLineRow(hitArgs);
  if (labelOrTag) return labelOrTag.objectType === 'order' && labelOrTag.contextMenu ? labelOrTag : null;
  if (labelOnly) return null;

  // Off every label: the nearest menu line whose band holds the point; on a tie, the one drawn on top.
  // A press outside the main pane (a study pane, the time axis) is never on a main-pane line.
  if (!isNativeYInMainPane(y, frame)) return null;
  let nearest: NativeTradeLineRow | null = null;
  let nearestDistance = Infinity;
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    if (row.objectType !== 'order' || !row.contextMenu) continue;
    if (
      x < (row.contextMenuX1 ?? row.x1 ?? frame.contentLeft) ||
      x > (row.contextMenuX2 ?? row.x2 ?? frame.priceAxisHitLeft)
    )
      continue;
    const lineY = nativeTradeLinePriceToY(row.price, tradeLabelLayout?.staticPriceScale, sharedViewport, frame);
    if (!isNativeYInMainPane(lineY, frame)) continue;
    const distance = Math.abs(y - lineY);
    if (distance > tradeLabelHeight / 2 + NATIVE_TRADE_LABEL_HIT_SLOP || distance > nearestDistance) continue;
    nearest = row;
    nearestDistance = distance;
  }
  return nearest;
}

export interface NativeOrderLineContextMenuGestureInput {
  controlZones?: readonly NativeGestureControlZone[];
  frame: NativeChartFrame | null;
  /** The order the press began on; activation must still find that same order. */
  menuTouchObjectId: SharedValue<string>;
  /** Where the press began, for its vertical drift. */
  menuTouchStartY: SharedValue<number>;
  onOpen: (objectId: string, anchorX: number, anchorY: number) => void;
  orderDragState: NativeOrderDragInteractionState;
  resetViewVisible?: SharedValue<boolean>;
  sharedViewport: NativeViewportSharedValues;
  tradeLabelHeight: number;
  tradeLineActionZones: SharedValue<NativeTradeLineActionZone[]>;
  tradeLineRows: SharedValue<NativeTradeLineRow[]>;
  tradeLabelLayout?: SharedValue<NativeTradeLabelLayout>;
  drawnTradeLabelLayoutRevision?: SharedValue<number>;
}

/**
 * Long-press on an order's painted label or axis tag opens its context menu.
 *
 * It runs beside the order drag rather than racing it: the drag starts as soon as
 * the pan activates, 2 pt in, so a deliberate small drag feels instant, and a
 * still hold never lifts its label out of the stack (TEAL-211). Vertical drift past
 * `NATIVE_ORDER_LINE_MENU_MAX_Y_TRAVEL` before the hold completes fails the
 * long-press and the press is an ordinary drag. A hold within it opens the menu
 * at the threshold, finger still down, and retires that touch's drag on the
 * spot: an active one snaps back, a pending one never activates, and nothing the
 * finger does afterwards can amend the order (`getNativeOrderDragCommit` needs an
 * active drag).
 */
export function createNativeOrderLineContextMenuGesture({
  controlZones = [],
  frame,
  menuTouchObjectId,
  menuTouchStartY,
  onOpen,
  orderDragState,
  resetViewVisible,
  sharedViewport,
  tradeLabelHeight,
  tradeLineActionZones,
  tradeLineRows,
  tradeLabelLayout,
  drawnTradeLabelLayoutRevision,
}: NativeOrderLineContextMenuGestureInput) {
  if (!frame) return Gesture.LongPress().enabled(false);
  const findRow = (x: number, y: number) => {
    'worklet';
    // A menu binds its actions to the order it opens on, and while the layout trails a
    // held/live switch the row found may be the neighbour of the label drawn here.
    if (isNativeTradeLabelLayoutSettling(tradeLabelLayout?.value, drawnTradeLabelLayoutRevision)) return null;
    return findNativeOrderLineContextMenuRow({
      controlZones,
      frame,
      resetViewVisible,
      rows: tradeLineRows.value,
      tradeLabelLayout: tradeLabelLayout?.value,
      sharedViewport,
      tradeLabelHeight,
      tradeLineActionZones: tradeLineActionZones.value,
      labelOnly: true,
      x,
      y,
    });
  };
  const findDraggedRow = (objectId: string, startPrice: number) => {
    'worklet';
    if (isNativeTradeLabelLayoutSettling(tradeLabelLayout?.value, drawnTradeLabelLayoutRevision)) return null;
    const rows = tradeLineRows.value;
    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index];
      if (row.objectType === 'order' && row.objectId === objectId && row.contextMenu && row.price === startPrice) {
        return row;
      }
    }
    return null;
  };
  return Gesture.LongPress()
    .minDuration(NATIVE_ORDER_LINE_CONTEXT_MENU_LONG_PRESS_MS)
    .maxDistance(NATIVE_ORDER_LINE_MENU_MAX_TRAVEL)
    .onTouchesDown((event, stateManager) => {
      const touch = event.allTouches[0];
      const row = event.allTouches.length === 1 && touch ? findRow(touch.x, touch.y) : null;
      menuTouchObjectId.value = row?.objectId ?? '';
      if (touch) menuTouchStartY.value = touch.y;
      if (!row) stateManager.fail();
    })
    .onTouchesMove((event, stateManager) => {
      const touch = event.allTouches[0];
      if (touch && Math.abs(touch.y - menuTouchStartY.value) > NATIVE_ORDER_LINE_MENU_MAX_Y_TRAVEL) {
        stateManager.fail();
      }
    })
    .onStart((event) => {
      // A drift past the pan's activation distance claimed this press's own line for a drag,
      // which draws it at its price and out of the stack: no longer under the finger, but
      // still the line the press began on, unless it moved or lost its menu mid-press.
      const dragged =
        hasNativeOrderTouchState(orderDragState) && orderDragState.active.value
          ? findDraggedRow(orderDragState.activeObjectId.value, orderDragState.startPrice.value)
          : null;
      // Retire the drag before the live line is re-read: a hold whose line moved or lost
      // its menu mid-press opens nothing, and its drift must not become an amend on lift.
      if (hasNativeOrderTouchState(orderDragState)) retireNativeOrderDragTouch(orderDragState);
      const row = dragged ?? findRow(event.x, event.y);
      // An order that left during the hold may have another under the finger now.
      if (!row || row.objectId !== menuTouchObjectId.value) return;
      // One open per touch, so the host's feedback (a haptic) fires once.
      menuTouchObjectId.value = '';
      runOnJS(onOpen)(row.objectId, event.x, event.y);
    })
    .onFinalize(() => {
      menuTouchObjectId.value = '';
    });
}

export interface NativeOrderLineMenuDoubleTapGestureInput {
  controlZones?: readonly NativeGestureControlZone[];
  frame: NativeChartFrame | null;
  /** The order the first tap landed on; the second must land on the same one. */
  doubleTapObjectId: SharedValue<string>;
  /** Where the current tap went down: each tap's own travel is measured from it. */
  doubleTapStartX: SharedValue<number>;
  doubleTapStartY: SharedValue<number>;
  /** Shared with the order drag, which never commits on the line named here. */
  menuTapClaim: SharedValue<string>;
  onOpen: (objectId: string, anchorX: number, anchorY: number) => void;
  orderDragState: NativeOrderDragInteractionState;
  resetViewVisible?: SharedValue<boolean>;
  sharedViewport: NativeViewportSharedValues;
  tradeLabelHeight: number;
  tradeLineActionZones: SharedValue<NativeTradeLineActionZone[]>;
  tradeLineRows: SharedValue<NativeTradeLineRow[]>;
  tradeLabelLayout?: SharedValue<NativeTradeLabelLayout>;
  drawnTradeLabelLayoutRevision?: SharedValue<number>;
}

/**
 * A double-tap on an order line, label or line, opens the same menu (TEAL-62).
 *
 * It runs beside the single tap rather than delaying it: the first tap still
 * selects the line or toggles the crosshair at once, and the second completes
 * this. Each tap may travel at most `NATIVE_ORDER_LINE_MENU_DOUBLE_TAP_MAX_TRAVEL`
 * from its OWN touch-down (`maxDistance` runs from the first tap's, in RNGH).
 *
 * That alone does not stop an amend: the pan restarts its translation where it
 * activates, so a tap that wobbles within 5 pt can still report more. So while
 * the touches are a candidate, the line is claimed (`menuTapClaim`) and the
 * order drag refuses to commit on it; the claim drops the moment the candidate
 * fails, so a real drag - which travels further - commits as before. A
 * recognized double-tap retires the touch's drag even when the line has since
 * moved or lost its menu, for an `onEnd` that runs after this one. It arms only
 * on a menu line, where the pane-maximize double-tap stands down.
 */
export function createNativeOrderLineMenuDoubleTapGesture({
  controlZones = [],
  frame,
  doubleTapObjectId,
  doubleTapStartX,
  doubleTapStartY,
  menuTapClaim,
  onOpen,
  orderDragState,
  resetViewVisible,
  sharedViewport,
  tradeLabelHeight,
  tradeLineActionZones,
  tradeLineRows,
  tradeLabelLayout,
  drawnTradeLabelLayoutRevision,
}: NativeOrderLineMenuDoubleTapGestureInput) {
  if (!frame) return Gesture.Tap().enabled(false);
  const findRow = (x: number, y: number) => {
    'worklet';
    // A menu binds its actions to the order it opens on, and while the layout trails a
    // held/live switch the row found may be the neighbour of the label drawn here.
    if (isNativeTradeLabelLayoutSettling(tradeLabelLayout?.value, drawnTradeLabelLayoutRevision)) return null;
    return findNativeOrderLineContextMenuRow({
      controlZones,
      frame,
      resetViewVisible,
      rows: tradeLineRows.value,
      tradeLabelLayout: tradeLabelLayout?.value,
      sharedViewport,
      tradeLabelHeight,
      tradeLineActionZones: tradeLineActionZones.value,
      x,
      y,
    });
  };
  return Gesture.Tap()
    .numberOfTaps(2)
    .maxDistance(NATIVE_ORDER_LINE_MENU_DOUBLE_TAP_MAX_TRAVEL)
    .onTouchesDown((event, stateManager) => {
      const touch = event.allTouches[0];
      const row = event.allTouches.length === 1 && touch ? findRow(touch.x, touch.y) : null;
      if (!row || (doubleTapObjectId.value !== '' && doubleTapObjectId.value !== row.objectId)) {
        menuTapClaim.value = '';
        stateManager.fail();
        return;
      }
      doubleTapObjectId.value = row.objectId;
      doubleTapStartX.value = touch!.x;
      doubleTapStartY.value = touch!.y;
      menuTapClaim.value = row.objectId;
    })
    .onTouchesMove((event, stateManager) => {
      const touch = event.allTouches[0];
      if (!touch) return;
      const dx = touch.x - doubleTapStartX.value;
      const dy = touch.y - doubleTapStartY.value;
      if (Math.sqrt(dx * dx + dy * dy) > NATIVE_ORDER_LINE_MENU_DOUBLE_TAP_MAX_TRAVEL) {
        // No longer a tap: the drag it may be is the user's, and commits as before.
        menuTapClaim.value = '';
        stateManager.fail();
      }
    })
    .onEnd((event, success) => {
      if (!success) return;
      // Retire the drag before the live line is re-read: finalize drops the claim next,
      // and a line that moved or lost its menu mid-press must not free the wobble to amend.
      if (hasNativeOrderTouchState(orderDragState)) retireNativeOrderDragTouch(orderDragState);
      const row = findRow(event.x, event.y);
      if (!row || row.objectId !== doubleTapObjectId.value) return;
      runOnJS(onOpen)(row.objectId, event.x, event.y);
    })
    .onFinalize(() => {
      doubleTapObjectId.value = '';
      menuTapClaim.value = '';
    });
}
