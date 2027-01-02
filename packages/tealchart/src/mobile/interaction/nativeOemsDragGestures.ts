import type { NativeTradeLabelLayout } from './nativeTradeLineHitTest';
import type { SharedValue } from 'react-native-reanimated';
import type { NativeChartFrame } from '../render/nativeChartFrame';
import type { NativeViewportSharedValues } from '../render/nativeSharedViewport';
import type {
  NativeOrderDragZone,
  NativeTradeLineActionZone,
  NativeTradeLineObjectType,
  NativeTradeLineRow,
} from '../utils/tradeLineLayout';
import type { NativeGestureControlZone } from './nativeGestureControlZones';
import type {
  NativeBracketDragInteractionState,
  NativeOrderDragInteractionState,
  NativeTradeLineBracketType,
} from './nativeOemsDragState';
import type { NativeOrderMoveGesture } from './nativeOrderMoveLease';

import { Gesture } from 'react-native-gesture-handler';
import { runOnJS } from 'react-native-worklets';

import { isNativeReservedControlPoint } from './nativeGestureControlZones';
import {
  beginNativeBracketDragState,
  beginNativeOrderDragState,
  clearNativeBracketDragState,
  clearNativeOrderDragState,
  disarmNativeOrderDragTouch,
  finalizeNativeBracketDragState,
  finalizeNativeOrderDragState,
  getNativeBracketDragCommit,
  getNativeOrderDragCommit,
  hasNativeBracketTouchState,
  hasNativeOrderTouchState,
  releaseNativeBracketDragGesture,
  releaseNativeOrderDragGesture,
  updateNativeBracketDragState,
  updateNativeOrderDragState,
} from './nativeOemsDragState';
import { resolveNativePartialBracketScaleStep } from './nativePartialBracketZone';
import {
  findNativeBracketDragZone,
  findNativeOrderDragZone,
  findNativeOrderDragZoneByObjectId,
  findNativeTradeAxisTagAt,
  findNativeTradeLineActionZone,
  findNativeTradeLineRow,
  isNativeTradeLabelLayoutSettling,
} from './nativeTradeLineHitTest';

interface NativeGestureTouchEvent {
  allTouches: { x: number; y: number }[];
  changedTouches: { x: number; y: number }[];
}

export function getNativeTouchPoint(event: NativeGestureTouchEvent): { x: number; y: number } | null {
  'worklet';
  const touch = event.changedTouches[0] ?? event.allTouches[0];
  return touch ? { x: touch.x, y: touch.y } : null;
}

export function isNativeInitialSingleTouch(event: NativeGestureTouchEvent): boolean {
  'worklet';
  return event.allTouches.length === 1;
}

function getLiveNativePricePerPixel(sharedViewport: NativeViewportSharedValues, frame: NativeChartFrame): number {
  'worklet';
  const range = sharedViewport.priceMax.value - sharedViewport.priceMin.value;
  return frame.mainPane.height > 0 ? range / frame.mainPane.height : 0;
}

/** Off the visible price scale a drop has a price nobody saw, so it cancels the drag, as on web. */
function isPriceOnLiveNativeScale(price: number, sharedViewport: NativeViewportSharedValues): boolean {
  'worklet';
  return price >= sharedViewport.priceMin.value && price <= sharedViewport.priceMax.value;
}

/**
 * A held static projection draws every trade line at its own price and nothing moves
 * it, while a drag prices itself off the live scale: one begun there would commit a
 * price the user never saw (#1591 review). Nor does one begin for the frame the
 * gesture-side layout trails a held/live switch, when the line under the finger may
 * be its neighbour. Taps and the menu still work while held.
 */
function isNativeTradeLineMoveRefused(
  tradeLabelLayout: SharedValue<NativeTradeLabelLayout> | undefined,
  drawnTradeLabelLayoutRevision: SharedValue<number> | undefined,
): boolean {
  'worklet';
  const layout = tradeLabelLayout?.value;
  return Boolean(layout?.staticPriceScale) || isNativeTradeLabelLayoutSettling(layout, drawnTradeLabelLayoutRevision);
}

export interface NativeOrderDragGestureInput {
  beginOrderMove: (objectId: string, gesture: NativeOrderMoveGesture) => void;
  commitOrderMove: (objectId: string, nextPrice: number, gesture: NativeOrderMoveGesture) => void;
  onSelectTradeLine?: (objectType: NativeTradeLineObjectType, objectId: string) => void;
  controlZones?: readonly NativeGestureControlZone[];
  resetViewVisible?: SharedValue<boolean>;
  frame: NativeChartFrame | null;
  orderDragState: NativeOrderDragInteractionState;
  orderDragZones: SharedValue<NativeOrderDragZone[]>;
  /**
   * The order line a menu double-tap is still a candidate on (TEAL-62), '' when none. While it
   * is set, on this drag's order or a menu-only one drawn over it, the drag never commits: a
   * tap's wobble can carry the pan's translation, which restarts at activation, past the
   * commit distance.
   */
  menuTapClaim?: SharedValue<string>;
  sharedViewport: NativeViewportSharedValues;
  tradeLabelHeight: number;
  tradeLineActionZones: SharedValue<NativeTradeLineActionZone[]>;
  tradeLineRows: SharedValue<NativeTradeLineRow[]>;
  tradeLabelLayout?: SharedValue<NativeTradeLabelLayout>;
  drawnTradeLabelLayoutRevision?: SharedValue<number>;
}

export function createNativeOrderDragGesture({
  beginOrderMove,
  commitOrderMove,
  onSelectTradeLine,
  controlZones = [],
  resetViewVisible,
  frame,
  orderDragState,
  orderDragZones,
  menuTapClaim,
  sharedViewport,
  tradeLabelHeight,
  tradeLineActionZones,
  tradeLineRows,
  tradeLabelLayout,
  drawnTradeLabelLayoutRevision,
}: NativeOrderDragGestureInput) {
  if (!frame) return Gesture.Pan().enabled(false);
  return Gesture.Pan()
    .maxPointers(1)
    .minDistance(2)
    .onTouchesDown((event, stateManager) => {
      if (!hasNativeOrderTouchState(orderDragState)) {
        stateManager.fail();
        return;
      }
      if (orderDragState.active.value) return;
      disarmNativeOrderDragTouch(orderDragState);
      if (!isNativeInitialSingleTouch(event)) {
        stateManager.fail();
        return;
      }
      const point = getNativeTouchPoint(event);
      if (
        !point ||
        point.x >= frame.priceAxisHitLeft ||
        isNativeReservedControlPoint({ controlZones, frame, resetViewVisible, x: point.x, y: point.y }) ||
        findNativeTradeLineActionZone({
          zones: tradeLineActionZones.value,
          rows: tradeLineRows.value,
          tradeLabelLayout: tradeLabelLayout?.value,
          x: point.x,
          y: point.y,
          sharedViewport,
          frame,
          tradeLabelHeight,
        })
      ) {
        stateManager.fail();
        return;
      }
      const zone = isNativeTradeLineMoveRefused(tradeLabelLayout, drawnTradeLabelLayoutRevision)
        ? null
        : findNativeOrderDragZone({
            zones: orderDragZones.value,
            rows: tradeLineRows.value,
            tradeLabelLayout: tradeLabelLayout?.value,
            x: point.x,
            y: point.y,
            sharedViewport,
            frame,
            tradeLabelHeight,
          });
      // Selection fallback belongs to chart-area rows; axis tags are handled by taps.
      // While the layout trails a switch, select nothing either.
      if (
        !zone &&
        onSelectTradeLine &&
        !findNativeTradeAxisTagAt({ tradeLabelLayout: tradeLabelLayout?.value, x: point.x, y: point.y, frame }) &&
        !isNativeTradeLabelLayoutSettling(tradeLabelLayout?.value, drawnTradeLabelLayoutRevision)
      ) {
        const row = findNativeTradeLineRow({
          rows: tradeLineRows.value,
          tradeLabelLayout: tradeLabelLayout?.value,
          x: point.x,
          y: point.y,
          sharedViewport,
          frame,
          tradeLabelHeight,
        });
        if (row) {
          runOnJS(onSelectTradeLine)(row.objectType, row.objectId);
        }
      }
      if (!zone) {
        stateManager.fail();
        return;
      }
      if (orderDragState.touchSequence.value >= Number.MAX_SAFE_INTEGER) {
        stateManager.fail();
        return;
      }
      orderDragState.touchSequence.value += 1;
      orderDragState.touchStartedAt.value = Date.now();
      orderDragState.touchArmed.value = true;
      orderDragState.touchObjectId.value = zone.objectId;
    })
    // Claimed when the pan activates, not on touch-down (TEAL-211): a claim changes what a
    // still finger rests on, so a still tap hit its neighbour's ✕, and a press that never
    // moves fired onMoving with no onMove to follow. See CLAUDE.md.
    .onStart(() => {
      if (!hasNativeOrderTouchState(orderDragState)) return;
      if (!orderDragState.touchArmed.value || orderDragState.active.value) return;
      const objectId = orderDragState.touchObjectId.value;
      disarmNativeOrderDragTouch(orderDragState);
      if (isNativeTradeLineMoveRefused(tradeLabelLayout, drawnTradeLabelLayoutRevision)) return;
      // The zone the finger went down on: the few points the pan travels to activate
      // must not carry the touch onto an overlapping label beside it.
      const zone = findNativeOrderDragZoneByObjectId(orderDragZones.value, objectId);
      if (!zone) return;
      // Claim the native state before either JS notification can rerender the chart.
      beginNativeOrderDragState(orderDragState, zone, getLiveNativePricePerPixel(sharedViewport, frame));
      if (orderDragState.activeTouchSequence)
        orderDragState.activeTouchSequence.value = orderDragState.touchSequence.value;
      if (onSelectTradeLine) {
        runOnJS(onSelectTradeLine)('order', zone.objectId);
      }
      runOnJS(beginOrderMove)(zone.objectId, {
        sequence: orderDragState.touchSequence.value,
        startedAt: orderDragState.touchStartedAt.value,
      });
    })
    .onUpdate((event) => {
      if (!hasNativeOrderTouchState(orderDragState)) return;
      updateNativeOrderDragState(orderDragState, event.translationY);
    })
    .onEnd((event, success) => {
      // A cancelled pan (a second finger, the system) ends with success false and never moves the order.
      if (!success || !hasNativeOrderTouchState(orderDragState)) {
        clearNativeOrderDragState(orderDragState);
        return;
      }
      const payload = getNativeOrderDragCommit(orderDragState, event.translationY);
      // Any claim stops the commit: the drag is one finger, so the claim is this touch's, and the
      // double-tap may have claimed a menu-only order drawn over the editable one dragged here.
      if (
        !payload ||
        (menuTapClaim && menuTapClaim.value !== '') ||
        !isPriceOnLiveNativeScale(payload.price, sharedViewport)
      ) {
        clearNativeOrderDragState(orderDragState);
        return;
      }
      // Gesture over, preview not - see `releaseNativeOrderDragGesture`.
      releaseNativeOrderDragGesture(orderDragState);
      runOnJS(commitOrderMove)(payload.objectId, payload.price, {
        sequence: orderDragState.touchSequence.value,
        startedAt: orderDragState.touchStartedAt.value,
      });
    })
    .onFinalize((_event, success) => {
      disarmNativeOrderDragTouch(orderDragState);
      finalizeNativeOrderDragState(orderDragState, success);
    });
}

export interface NativeBracketDragGestureInput {
  beginBracketMove: (
    objectType: NativeTradeLineObjectType,
    objectId: string,
    bracketType: NativeTradeLineBracketType,
    gesture: NativeOrderMoveGesture,
    lineDrag?: boolean,
  ) => void;
  bracketDragInteractionState: NativeBracketDragInteractionState;
  clearNativeBracketDrag: () => void;
  commitBracketMove: (
    objectType: NativeTradeLineObjectType,
    objectId: string,
    bracketType: NativeTradeLineBracketType,
    price: number,
    partialPercent: number | undefined,
    gesture: NativeOrderMoveGesture,
  ) => void;
  /** A release on the Scale button. */
  holdBracketScale: (
    objectId: string,
    bracketType: NativeTradeLineBracketType,
    price: number,
    x: number,
    gesture: NativeOrderMoveGesture,
  ) => void;
  onSelectTradeLine?: (objectType: NativeTradeLineObjectType, objectId: string) => void;
  controlZones?: readonly NativeGestureControlZone[];
  resetViewVisible?: SharedValue<boolean>;
  frame: NativeChartFrame | null;
  sharedViewport: NativeViewportSharedValues;
  tradeLabelHeight: number;
  tradeLineActionZones: SharedValue<NativeTradeLineActionZone[]>;
  tradeLineRows: SharedValue<NativeTradeLineRow[]>;
  tradeLabelLayout?: SharedValue<NativeTradeLabelLayout>;
  drawnTradeLabelLayoutRevision?: SharedValue<number>;
}

export function createNativeBracketDragGesture({
  beginBracketMove,
  bracketDragInteractionState,
  clearNativeBracketDrag,
  commitBracketMove,
  holdBracketScale,
  onSelectTradeLine,
  controlZones = [],
  resetViewVisible,
  frame,
  sharedViewport,
  tradeLabelHeight,
  tradeLineActionZones,
  tradeLineRows,
  tradeLabelLayout,
  drawnTradeLabelLayoutRevision,
}: NativeBracketDragGestureInput) {
  if (!frame) return Gesture.Pan().enabled(false);
  const findBracketZoneAt = (x: number, y: number) => {
    'worklet';
    if (isNativeTradeLineMoveRefused(tradeLabelLayout, drawnTradeLabelLayoutRevision)) return null;
    return findNativeBracketDragZone({
      zones: tradeLineActionZones.value,
      rows: tradeLineRows.value,
      tradeLabelLayout: tradeLabelLayout?.value,
      x,
      y,
      sharedViewport,
      frame,
      tradeLabelHeight,
    });
  };
  const bracketZoneKey = (zone: NativeTradeLineActionZone) => {
    'worklet';
    return `${zone.objectType}|${zone.objectId}|${zone.actionType}`;
  };
  const beginBracketDrag = (zone: NativeTradeLineActionZone, x: number, y: number) => {
    'worklet';
    if (onSelectTradeLine) {
      runOnJS(onSelectTradeLine)(zone.objectType, zone.objectId);
    }
    beginNativeBracketDragState(
      bracketDragInteractionState,
      zone,
      getLiveNativePricePerPixel(sharedViewport, frame),
      x,
      y,
      resolveNativePartialBracketScaleStep(frame, x),
      frame.priceAxisRight - x,
    );
    if (hasNativeBracketTouchState(bracketDragInteractionState)) {
      if (bracketDragInteractionState.activeTouchSequence) {
        bracketDragInteractionState.activeTouchSequence.value = bracketDragInteractionState.touchSequence.value;
      }
      const gesture = {
        sequence: bracketDragInteractionState.touchSequence.value,
        startedAt: bracketDragInteractionState.touchStartedAt.value,
      };
      const bracketType = zone.actionType as NativeTradeLineBracketType;
      runOnJS(beginBracketMove)(zone.objectType, zone.objectId, bracketType, gesture, zone.lineDrag === true);
    }
  };
  return Gesture.Pan()
    .minDistance(2)
    .onTouchesDown((event, stateManager) => {
      if (bracketDragInteractionState.active.value) {
        // A second finger joining the drag in progress.
        if (!isNativeInitialSingleTouch(event)) return;
        // A FIRST finger while still active: the last drag never finalized, so
        // nothing is holding it. Resuming it committed a TP wherever the next pan
        // ended, and a tap could never dismiss its picker (AGT-123).
        clearNativeBracketDragState(bracketDragInteractionState);
      }
      if (!isNativeInitialSingleTouch(event)) {
        stateManager.fail();
        return;
      }
      const point = getNativeTouchPoint(event);
      if (!point || isNativeReservedControlPoint({ controlZones, frame, resetViewVisible, x: point.x, y: point.y })) {
        stateManager.fail();
        return;
      }
      const zone = findNativeBracketDragZone({
        zones: tradeLineActionZones.value,
        rows: tradeLineRows.value,
        tradeLabelLayout: tradeLabelLayout?.value,
        x: point.x,
        y: point.y,
        sharedViewport,
        frame,
        tradeLabelHeight,
      });
      if (
        !zone ||
        isNativeTradeLineMoveRefused(tradeLabelLayout, drawnTradeLabelLayoutRevision) ||
        !hasNativeBracketTouchState(bracketDragInteractionState) ||
        bracketDragInteractionState.touchSequence.value >= Number.MAX_SAFE_INTEGER
      ) {
        stateManager.fail();
        return;
      }
      // Issued here, at the admitted touch, like an order drag's: the commit is
      // leased to this touch alone.
      bracketDragInteractionState.touchSequence.value += 1;
      bracketDragInteractionState.touchStartedAt.value = Date.now();
      if (bracketDragInteractionState.touchLineDragKey) {
        bracketDragInteractionState.touchLineDragKey.value = zone.lineDrag ? bracketZoneKey(zone) : '';
      }
    })
    .onBegin((event) => {
      const zone = findBracketZoneAt(event.x, event.y);
      // A TP/SL line band claims nothing until the pan activates: a still tap on the line
      // is the canvas's (TEAL-667). Its chip on the label still claims at touch-down.
      if (!zone || zone.lineDrag) return;
      beginBracketDrag(zone, event.x, event.y);
    })
    // The pan restarts its translation where it activates, so the activation point cannot
    // be walked back to the touch-down one: the band is claimed by the identity recorded there.
    .onStart((event) => {
      const key = bracketDragInteractionState.touchLineDragKey?.value ?? '';
      if (bracketDragInteractionState.touchLineDragKey) bracketDragInteractionState.touchLineDragKey.value = '';
      if (key === '' || bracketDragInteractionState.active.value) return;
      if (isNativeTradeLineMoveRefused(tradeLabelLayout, drawnTradeLabelLayoutRevision)) return;
      const zone = tradeLineActionZones.value.find((candidate) => candidate.lineDrag && bracketZoneKey(candidate) === key);
      if (!zone) return;
      beginBracketDrag(zone, event.x, event.y);
    })
    .onUpdate((event) => {
      updateNativeBracketDragState(bracketDragInteractionState, event.translationX, event.translationY);
    })
    .onEnd((event, success) => {
      const payload = success
        ? getNativeBracketDragCommit(bracketDragInteractionState, event.translationX, event.translationY)
        : null;
      if (!payload || (payload !== 'clear' && !isPriceOnLiveNativeScale(payload.price, sharedViewport))) {
        clearNativeBracketDragState(bracketDragInteractionState);
        return;
      }
      if (payload === 'clear') {
        clearNativeBracketDragState(bracketDragInteractionState);
        runOnJS(clearNativeBracketDrag)();
        return;
      }
      // Gesture over, preview not. Only the commit branch hands off - the two
      // branches above have no JS-side path that could ever retire a preview,
      // so they must keep clearing outright.
      releaseNativeBracketDragGesture(bracketDragInteractionState);
      if (!hasNativeBracketTouchState(bracketDragInteractionState)) {
        clearNativeBracketDragState(bracketDragInteractionState);
        runOnJS(clearNativeBracketDrag)();
        return;
      }
      if (payload.onScale) {
        runOnJS(holdBracketScale)(
          payload.objectId,
          payload.bracketType,
          payload.price,
          bracketDragInteractionState.activeDragCurrentX.value,
          {
            sequence: bracketDragInteractionState.touchSequence.value,
            startedAt: bracketDragInteractionState.touchStartedAt.value,
          },
        );
        return;
      }
      runOnJS(commitBracketMove)(
        payload.objectType,
        payload.objectId,
        payload.bracketType,
        payload.price,
        payload.partialPercent,
        {
          sequence: bracketDragInteractionState.touchSequence.value,
          startedAt: bracketDragInteractionState.touchStartedAt.value,
        },
      );
    })
    .onFinalize((_event, success) => {
      if (bracketDragInteractionState.touchLineDragKey) bracketDragInteractionState.touchLineDragKey.value = '';
      finalizeNativeBracketDragState(bracketDragInteractionState, success);
    });
}
