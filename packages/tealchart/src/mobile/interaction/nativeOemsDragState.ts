import type { SharedValue } from 'react-native-reanimated';
import type { OrderLineRenderData, PositionLineRenderData } from '../../types';
import type {
  NativeOrderDragZone,
  NativeTradeLineActionZone,
  NativeTradeLineObjectType,
} from '../utils/tradeLineLayout';

import { calculatePartialBracketPercentFromDelta } from '../../interaction/partialBrackets';

export type NativeTradeLineBracketType = 'tp' | 'sl';

export interface NativeOrderDragSharedValues {
  activeObjectId: SharedValue<string>;
  activePrice: SharedValue<number>;
}

export interface NativeOrderDragInteractionState extends NativeOrderDragSharedValues {
  // Optional only for retained pre-upgrade state during Fast Refresh. It never
  // grants a new gesture: the financial handlers require all four fields.
  touchArmed?: SharedValue<boolean>;
  /** The order drag zone the armed touch went down on; the drag claims it when the pan activates. */
  touchObjectId?: SharedValue<string>;
  touchSequence?: SharedValue<number>;
  touchStartedAt?: SharedValue<number>;
  active: SharedValue<boolean>;
  startPrice: SharedValue<number>;
  pricePerPixel: SharedValue<number>;
}

export function hasNativeOrderTouchState(
  state: NativeOrderDragInteractionState,
): state is NativeOrderDragInteractionState & {
  touchArmed: SharedValue<boolean>;
  touchObjectId: SharedValue<string>;
  touchSequence: SharedValue<number>;
  touchStartedAt: SharedValue<number>;
} {
  'worklet';
  return !!state.touchArmed && !!state.touchObjectId && !!state.touchSequence && !!state.touchStartedAt;
}

export interface NativeBracketDragSharedValues {
  activeObjectId: SharedValue<string>;
  activeObjectType: SharedValue<NativeTradeLineObjectType | ''>;
  activeBracketType: SharedValue<NativeTradeLineBracketType | ''>;
  activePrice: SharedValue<number>;
  activeEntryPrice: SharedValue<number>;
  activeDragStartX: SharedValue<number>;
  /** Where the finger actually is. The dragged price is the bracket's, which
   *  sits wherever the existing TP/SL is - not under the touch. */
  activeDragStartY: SharedValue<number>;
  activeDragCurrentY: SharedValue<number>;
  activeDragCurrentX: SharedValue<number>;
  activePositionNotional: SharedValue<number>;
  activePositionIsLong: SharedValue<boolean>;
  activePartialPercent: SharedValue<number>;
  activePartialEnabled: SharedValue<boolean>;
  /** Side the partial ladder is drawn on (1 right, -1 left), fixed when the
   *  drag begins so neither the finger nor a frame change can flip it. */
  activeLadderDirection: SharedValue<number>;
  activeColor: SharedValue<string>;
  /** The bracket's own colour, for the preview's price line stroke. */
  activeLineColor: SharedValue<string>;
}

export interface NativeBracketDragInteractionState extends NativeBracketDragSharedValues {
  // Optional only for retained pre-upgrade state during Fast Refresh, as for
  // order drags: without both, a bracket drag never begins.
  touchSequence?: SharedValue<number>;
  touchStartedAt?: SharedValue<number>;
  active: SharedValue<boolean>;
  startPrice: SharedValue<number>;
  pricePerPixel: SharedValue<number>;
}

export function hasNativeBracketTouchState(
  state: NativeBracketDragInteractionState,
): state is NativeBracketDragInteractionState & {
  touchSequence: SharedValue<number>;
  touchStartedAt: SharedValue<number>;
} {
  'worklet';
  return !!state.touchSequence && !!state.touchStartedAt;
}

export const NATIVE_BRACKET_DRAG_THRESHOLD = 5;
/** The order drag's pan activates this far from touch-down; its translation starts there. */
export const NATIVE_ORDER_DRAG_ACTIVATION_DISTANCE = 2;
/**
 * Vertical travel a held finger may drift and still open the menu (TEAL-62). UIKit's long-press
 * `allowableMovement` defaults to 10 pt and Android's touch slop is about 8 dp: a resting fingertip
 * drifts a few points over half a second, while a drag crosses 10 pt within a few frames. Vertical
 * only, because the order drag is vertical; the old 8 pt in any direction almost never held.
 * Mobile's shared hold helper (TEAL-63) should reuse these numbers. Defined beside the order drag
 * state, which reports its move only past it (TEAL-211).
 */
export const NATIVE_ORDER_LINE_MENU_MAX_Y_TRAVEL = 10;
/** Past this a hold can no longer open a menu, so the drag reports its move to the host. */
export const NATIVE_ORDER_MOVE_REPORT_DISTANCE = NATIVE_ORDER_LINE_MENU_MAX_Y_TRAVEL + NATIVE_ORDER_DRAG_ACTIVATION_DISTANCE;

/** A touch armed on a drag zone that has not activated yet will not claim it when it does. */
export function disarmNativeOrderDragTouch(state: NativeOrderDragInteractionState): void {
  'worklet';
  if (state.touchArmed) state.touchArmed.value = false;
  if (state.touchObjectId) state.touchObjectId.value = '';
}

export function clearNativeOrderDragState(state: NativeOrderDragInteractionState): void {
  'worklet';
  disarmNativeOrderDragTouch(state);
  if (!state.active.value && !state.activeObjectId.value) return;
  state.activeObjectId.value = '';
  state.active.value = false;
}

/**
 * A menu opened on this touch: an active drag snaps back, and one still pending never
 * claims its line, so nothing the finger does afterwards can amend the order. A preview
 * left over from an earlier drag's hand-off is not this touch's and stays. Declared below
 * clearNativeOrderDragState: a worklet captures what it calls where it is declared.
 */
export function retireNativeOrderDragTouch(state: NativeOrderDragInteractionState): void {
  'worklet';
  if (state.active.value) clearNativeOrderDragState(state);
  else disarmNativeOrderDragTouch(state);
}

export function beginNativeOrderDragState(
  state: NativeOrderDragInteractionState,
  zone: NativeOrderDragZone,
  pricePerPixel: number,
): void {
  'worklet';
  state.active.value = true;
  state.activeObjectId.value = zone.objectId;
  state.activePrice.value = zone.price;
  state.startPrice.value = zone.price;
  state.pricePerPixel.value = pricePerPixel;
}

export function updateNativeOrderDragState(state: NativeOrderDragInteractionState, translationY: number): boolean {
  'worklet';
  if (!state.active.value) return false;
  state.activePrice.value = state.startPrice.value - translationY * state.pricePerPixel.value;
  return true;
}

export function hasNativeOrderDragReachedReportDistance(state: NativeOrderDragInteractionState): boolean {
  'worklet';
  if (!state.active.value) return false;
  const pricePerPixel = state.pricePerPixel.value;
  // A degenerate scale reports on every update; the lease refuses all but the first.
  if (!(pricePerPixel > 0)) return true;
  return Math.abs(state.activePrice.value - state.startPrice.value) / pricePerPixel > NATIVE_ORDER_MOVE_REPORT_DISTANCE;
}

export interface NativeOrderDragCommitPayload {
  objectId: string;
  price: number;
}

export function getNativeOrderDragCommit(
  state: NativeOrderDragInteractionState,
  translationY = 0,
): NativeOrderDragCommitPayload | null {
  'worklet';
  if (!state.active.value) return null;
  if (Math.abs(translationY) <= NATIVE_BRACKET_DRAG_THRESHOLD) return null;
  return {
    objectId: state.activeObjectId.value,
    price: state.activePrice.value,
  };
}

/**
 * Ends the gesture without ending the preview - the order-line mirror of
 * `releaseNativeBracketDragGesture`, and for the same reason.
 *
 * `active` is what the other gestures arbitrate on: the axis pinch fails
 * outright while it is true, and this gesture's own touch guard skips its
 * checks. So it has to fall on the frame the finger lifts. Leaving it up until
 * the projection caught up meant a commit whose line never came back - a host
 * that removes its adapter instead of re-pointing it - stranded the whole
 * gesture layer: no axis pinch, and the next touch resumed the dead drag
 * instead of starting a new one.
 *
 * The preview draws off `activeObjectId`, which survives until
 * `shouldClearNativeOrderDragForSnapshot` retires it.
 */
export function releaseNativeOrderDragGesture(state: NativeOrderDragInteractionState): void {
  'worklet';
  state.active.value = false;
}

export function finalizeNativeOrderDragState(state: NativeOrderDragInteractionState, success: boolean): boolean {
  'worklet';
  if (!state.active.value || success) return false;
  clearNativeOrderDragState(state);
  return true;
}

export function clearNativeBracketDragState(state: NativeBracketDragInteractionState): void {
  'worklet';
  if (!state.active.value && !state.activeObjectId.value) return;
  state.activeObjectId.value = '';
  state.activeObjectType.value = '';
  state.activeBracketType.value = '';
  state.activeEntryPrice.value = 0;
  state.activeDragStartX.value = 0;
  state.activeDragCurrentX.value = 0;
  state.activeDragStartY.value = 0;
  state.activeDragCurrentY.value = 0;
  state.activePositionNotional.value = 0;
  state.activePositionIsLong.value = true;
  state.activePartialPercent.value = 100;
  state.activePartialEnabled.value = false;
  state.activeLadderDirection.value = 1;
  state.activeColor.value = '';
  state.activeLineColor.value = '';
  state.active.value = false;
}

export function beginNativeBracketDragState(
  state: NativeBracketDragInteractionState,
  zone: NativeTradeLineActionZone,
  pricePerPixel: number,
  dragStartX = 0,
  dragStartY = 0,
  ladderDirection = 1,
): boolean {
  'worklet';
  if (zone.actionType !== 'tp' && zone.actionType !== 'sl') return false;
  state.active.value = true;
  state.activeObjectId.value = zone.objectId;
  state.activeObjectType.value = zone.objectType;
  state.activeBracketType.value = zone.actionType;
  state.activePrice.value = zone.dragPrice ?? zone.price;
  state.activeEntryPrice.value = zone.entryPrice;
  state.activeDragStartX.value = dragStartX;
  state.activeDragCurrentX.value = dragStartX;
  state.activeDragStartY.value = dragStartY;
  state.activeDragCurrentY.value = dragStartY;
  state.activePositionNotional.value = zone.positionNotional;
  state.activePositionIsLong.value = zone.positionIsLong;
  state.activePartialPercent.value = 100;
  state.activePartialEnabled.value = zone.partialEnabled;
  state.activeLadderDirection.value = ladderDirection;
  state.activeColor.value = zone.color;
  state.activeLineColor.value = zone.lineColor;
  state.startPrice.value = zone.dragPrice ?? zone.price;
  state.pricePerPixel.value = pricePerPixel;
  return true;
}

export function updateNativeBracketDragState(
  state: NativeBracketDragInteractionState,
  translationX: number,
  translationY: number,
): boolean {
  'worklet';
  if (!state.active.value) return false;
  state.activePrice.value = state.startPrice.value - translationY * state.pricePerPixel.value;
  state.activeDragCurrentX.value = state.activeDragStartX.value + translationX;
  state.activeDragCurrentY.value = state.activeDragStartY.value + translationY;
  state.activePartialPercent.value = state.activePartialEnabled.value
    ? calculatePartialBracketPercentFromDelta(translationX)
    : 100;
  return true;
}

export function hasNativeBracketDragMoved(
  translationX: number,
  translationY: number,
  threshold = NATIVE_BRACKET_DRAG_THRESHOLD,
): boolean {
  'worklet';
  return Math.abs(translationX) > threshold || Math.abs(translationY) > threshold;
}

export interface NativeBracketDragCommitPayload {
  objectType: NativeTradeLineObjectType;
  objectId: string;
  bracketType: NativeTradeLineBracketType;
  price: number;
  partialPercent?: number;
}

export function getNativeBracketDragCommit(
  state: NativeBracketDragInteractionState,
  translationX: number,
  translationY: number,
): NativeBracketDragCommitPayload | 'clear' | null {
  'worklet';
  if (!state.active.value) return null;
  if (!hasNativeBracketDragMoved(translationX, translationY)) return null;
  const objectType = state.activeObjectType.value;
  const bracketType = state.activeBracketType.value;
  if ((objectType !== 'order' && objectType !== 'position') || (bracketType !== 'tp' && bracketType !== 'sl')) {
    return 'clear';
  }
  return {
    objectType,
    objectId: state.activeObjectId.value,
    bracketType,
    price: state.activePrice.value,
    partialPercent: state.activePartialEnabled.value ? state.activePartialPercent.value : undefined,
  };
}

/**
 * Ends the gesture without ending the preview.
 *
 * `active` is what the other gestures arbitrate on - axis pinch, the TP/SL tap
 * targets and this gesture's own touch guard all refuse to start while it is
 * true - so it has to fall on the frame the finger lifts. The preview draws off
 * `activeObjectId` instead, which survives until the projection carries the
 * optimistic price and `shouldClearNativeBracketDragForSnapshot` retires it.
 *
 * Clearing both here is what put a blank frame between the preview vanishing on
 * the UI thread and `runOnJS(commitBracketMove)` landing on the JS thread.
 */
export function releaseNativeBracketDragGesture(state: NativeBracketDragInteractionState): void {
  'worklet';
  state.active.value = false;
}

export function finalizeNativeBracketDragState(state: NativeBracketDragInteractionState, success: boolean): boolean {
  'worklet';
  if (!state.active.value || success) return false;
  clearNativeBracketDragState(state);
  return true;
}

export function shouldClearNativeOrderDragForSnapshot({
  state,
  orderLines,
  getOrderObjectId,
}: {
  state: NativeOrderDragInteractionState;
  orderLines: readonly OrderLineRenderData[];
  getOrderObjectId: (line: OrderLineRenderData) => string;
}): boolean {
  // Only a released gesture hands off. While the finger is down the gesture
  // owns the line: a snapshot landing before the first movement matches the
  // drag price exactly, and one landing mid-amend may not carry the line at
  // all - either would have yanked the drag away mid-gesture and dropped the
  // line back where it started, with nothing left to move it.
  if (state.active.value) return false;

  const objectId = state.activeObjectId.value;
  if (!objectId) return false;

  const line = orderLines.find((candidate) => getOrderObjectId(candidate) === objectId);
  // Gone means there is nothing left to hand the drag to. Holding on was how a
  // drag outlived its own line, and it never recovered: the hand-off only ever
  // runs off a line that is still there.
  if (!line) return true;

  return line.actionState?.isPending === true || Math.abs(line.price - state.activePrice.value) <= 1e-9;
}

export function shouldClearNativeBracketDragForSnapshot({
  state,
  orderLines,
  positionLines,
  getOrderObjectId,
  getPositionObjectId,
}: {
  state: NativeBracketDragInteractionState;
  orderLines: readonly OrderLineRenderData[];
  positionLines: readonly PositionLineRenderData[];
  getOrderObjectId: (line: OrderLineRenderData) => string;
  getPositionObjectId: (line: PositionLineRenderData) => string;
}): boolean {
  // Same rule as the order drag: the hand-off is what happens after the finger
  // lifts, never during.
  if (state.active.value) return false;

  const objectId = state.activeObjectId.value;
  if (!objectId) return false;

  // A preview whose line has gone has nothing left to hand off to, and retiring
  // it beats waiting out the handoff timeout.
  if (state.activeObjectType.value === 'order') {
    const line = orderLines.find((candidate) => getOrderObjectId(candidate) === objectId);
    return !line || line.actionState?.isPending === true;
  }

  if (state.activeObjectType.value === 'position') {
    const line = positionLines.find((candidate) => getPositionObjectId(candidate) === objectId);
    return !line || line.actionState?.isPending === true;
  }

  return false;
}

/**
 * The one exception to "nothing retires a live gesture" (AGT-123).
 *
 * A bracket drag whose finalize never arrived stays `active` with no finger
 * down, so the rule above kept its picker and dashed preview line on the chart
 * for minutes, outliving the order it belonged to. A drag whose own line has
 * gone has nothing left to commit to, so that retires it even mid-gesture.
 * Other lines coming and going never do: retiring on any change to the set
 * killed a live TP/SL drag whenever an unrelated order filled (#1557 review).
 */
export function shouldRetireActiveNativeBracketDrag({
  state,
  orderLines,
  positionLines,
  getOrderObjectId,
  getPositionObjectId,
}: {
  state: NativeBracketDragInteractionState;
  orderLines: readonly OrderLineRenderData[];
  positionLines: readonly PositionLineRenderData[];
  getOrderObjectId: (line: OrderLineRenderData) => string;
  getPositionObjectId: (line: PositionLineRenderData) => string;
}): boolean {
  if (!state.active.value) return false;
  const objectId = state.activeObjectId.value;
  if (!objectId) return false;
  if (state.activeObjectType.value === 'order') {
    return !orderLines.some((line) => getOrderObjectId(line) === objectId);
  }
  if (state.activeObjectType.value === 'position') {
    return !positionLines.some((line) => getPositionObjectId(line) === objectId);
  }
  return false;
}
