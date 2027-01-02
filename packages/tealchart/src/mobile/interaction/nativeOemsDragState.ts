import type { SharedValue } from 'react-native-reanimated';
import type { OrderLineRenderData, PositionLineRenderData } from '../../types';
import type {
  NativeOrderDragZone,
  NativeTradeLineActionZone,
  NativeTradeLineObjectType,
} from '../utils/tradeLineLayout';

import { isBracketScaleSelected } from '../../interaction/bracketScale';
import {
  calculatePartialBracketScalePercent,
  PARTIAL_BRACKET_MARKER_INTERVAL,
} from '../../interaction/partialBrackets';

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
  /** The `touchSequence` of the drag on screen, as for brackets: a second drag of one line has the same object id. */
  activeTouchSequence?: SharedValue<number>;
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

export interface NativeBracketScaleButton {
  text: string;
  /** Room from the start to the chart's right edge, fixed when the drag begins. */
  travelRight: number;
  selected: boolean;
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
  /** Finger travel per partial-scale band, fixed when the drag begins so a
   *  frame change mid-drag cannot move the bands under the finger. */
  activeScaleStep: SharedValue<number>;
  /** The Scale button right of 100%, while the line offers it. Optional for retained Fast Refresh state. */
  activeScaleButton?: SharedValue<NativeBracketScaleButton | null>;
  activeColor: SharedValue<string>;
  /** The bracket's own colour, for the preview's price line stroke. */
  activeLineColor: SharedValue<string>;
}

export interface NativeBracketDragInteractionState extends NativeBracketDragSharedValues {
  // Optional only for retained pre-upgrade state during Fast Refresh, as for
  // order drags: without both, a bracket drag never begins.
  touchSequence?: SharedValue<number>;
  touchStartedAt?: SharedValue<number>;
  /**
   * The TP/SL line band a touch went down on (`objectType|objectId|actionType`), claimed by
   * identity when the pan activates (TEAL-667). Optional for retained Fast Refresh state,
   * where a band drag never begins.
   */
  touchLineDragKey?: SharedValue<string>;
  /**
   * The `touchSequence` the active or previewing drag began under, so a later touch on the same
   * band can tell an old preview from its own drag. Optional for retained Fast Refresh state.
   */
  activeTouchSequence?: SharedValue<number>;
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

export const NATIVE_ORDER_DRAG_BUSY = 1;
export const NATIVE_BRACKET_DRAG_BUSY = 2;

/**
 * Which drags hold any state: a live gesture or a preview waiting for its hand-off.
 * The UI thread mirrors this to JS, so the snapshot sync can skip an idle drag without
 * a synchronous UI-runtime read on every line update (TEAL-447).
 */
export function resolveNativeDragBusyMask(
  order: NativeOrderDragInteractionState,
  bracket: NativeBracketDragInteractionState,
): number {
  'worklet';
  return (
    (order.active.value || order.activeObjectId.value ? NATIVE_ORDER_DRAG_BUSY : 0) |
    (bracket.active.value || bracket.activeObjectId.value ? NATIVE_BRACKET_DRAG_BUSY : 0)
  );
}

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
 * Takes down the preview of a finished drag and nothing else: a live drag keeps drawing, and a finger that has
 * landed since stays armed. Disarmed, its drag would never start, and its move would be lost without a word.
 */
export function clearNativeOrderDragPreview(state: NativeOrderDragInteractionState): void {
  'worklet';
  if (!state.active.value) state.activeObjectId.value = '';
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
  state.activeScaleStep.value = PARTIAL_BRACKET_MARKER_INTERVAL;
  if (state.activeScaleButton) state.activeScaleButton.value = null;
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
  partialScaleStep?: number,
  travelRight = Infinity,
): boolean {
  'worklet';
  const scaleStep = partialScaleStep ?? PARTIAL_BRACKET_MARKER_INTERVAL;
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
  state.activeScaleStep.value = scaleStep;
  if (state.activeScaleButton) {
    state.activeScaleButton.value =
      zone.partialEnabled && zone.bracketScaleText
        ? {
            text: zone.bracketScaleText,
            travelRight,
            selected: false,
          }
        : null;
  }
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
    ? calculatePartialBracketScalePercent(translationX, state.activeScaleStep.value)
    : 100;
  const button = state.activeScaleButton?.value;
  if (state.activeScaleButton && button) {
    const selected = isBracketScaleSelected(translationX, translationY, button.travelRight);
    if (selected !== button.selected) state.activeScaleButton.value = { ...button, selected };
  }
  return true;
}

export function hasNativeBracketDragMoved(translationX: number, translationY: number, dragThreshold?: number): boolean {
  'worklet';
  const threshold = dragThreshold ?? NATIVE_BRACKET_DRAG_THRESHOLD;
  return Math.abs(translationX) > threshold || Math.abs(translationY) > threshold;
}

/**
 * A TP/SL drag that moved past its commit distance owns the touch that is lifting, so the button
 * under it does not also press (TEAL-211). A still press's own claim does not: that button taps.
 * Declared below hasNativeBracketDragMoved, which it captures.
 */
export function hasNativeBracketDragPassedCommit(state: NativeBracketDragInteractionState): boolean {
  'worklet';
  return (
    state.active.value &&
    hasNativeBracketDragMoved(
      state.activeDragCurrentX.value - state.activeDragStartX.value,
      state.activeDragCurrentY.value - state.activeDragStartY.value,
    )
  );
}

/** A committed TP/SL drag still previewing this line: its buttons wait for the hand-off. */
export function isNativeBracketPreviewOf(
  state: NativeBracketDragInteractionState,
  objectType: NativeTradeLineObjectType,
  objectId: string,
): boolean {
  'worklet';
  return !state.active.value && state.activeObjectId.value === objectId && state.activeObjectType.value === objectType;
}

export interface NativeBracketDragCommitPayload {
  objectType: NativeTradeLineObjectType;
  objectId: string;
  bracketType: NativeTradeLineBracketType;
  price: number;
  partialPercent?: number;
  /** Released on Scale: nothing is sent, and the price is held for a grabber drag. */
  onScale?: boolean;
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
    ...(state.activeScaleButton?.value?.selected ? { onScale: true } : null),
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
