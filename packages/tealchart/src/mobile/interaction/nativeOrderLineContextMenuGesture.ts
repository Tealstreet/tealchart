import type { SharedValue } from 'react-native-reanimated';
import type { NativeChartFrame } from '../render/nativeChartFrame';
import type { NativeViewportSharedValues } from '../render/nativeSharedViewport';
import type { NativeTradeLineActionZone, NativeTradeLineRow } from '../utils/tradeLineLayout';
import type { NativeGestureControlZone } from './nativeGestureControlZones';
import type { NativeOrderDragInteractionState } from './nativeOemsDragState';

import { Gesture } from 'react-native-gesture-handler';
import { runOnJS } from 'react-native-worklets';

import { isNativeReservedControlPoint } from './nativeGestureControlZones';
import { NATIVE_TAP_MAX_DISTANCE } from './nativeGestureThresholds';
import { clearNativeOrderDragState, hasNativeOrderTouchState } from './nativeOemsDragState';
import { findNativeTradeLineActionZone, findNativeTradeLineRow } from './nativeTradeLineHitTest';

/** The platform's usual hold; well under the crosshair's 2s long-press. */
export const NATIVE_ORDER_LINE_CONTEXT_MENU_LONG_PRESS_MS = 500;

export interface NativeOrderLineContextMenuHitInput {
  controlZones: readonly NativeGestureControlZone[];
  frame: NativeChartFrame;
  resetViewVisible?: SharedValue<boolean>;
  rows: readonly NativeTradeLineRow[];
  sharedViewport: NativeViewportSharedValues;
  tradeLabelHeight: number;
  tradeLineActionZones: readonly NativeTradeLineActionZone[];
  x: number;
  y: number;
}

/**
 * The order line whose menu a press at this point would open. The label's own
 * buttons (cancel, TP, SL) keep their taps, and chrome keeps its own.
 */
export function findNativeOrderLineContextMenuRow({
  controlZones,
  frame,
  resetViewVisible,
  rows,
  sharedViewport,
  tradeLabelHeight,
  tradeLineActionZones,
  x,
  y,
}: NativeOrderLineContextMenuHitInput): NativeTradeLineRow | null {
  'worklet';
  if (isNativeReservedControlPoint({ controlZones, frame, resetViewVisible, x, y })) return null;
  const hitArgs = { rows, x, y, sharedViewport, frame, tradeLabelHeight };
  if (findNativeTradeLineActionZone({ ...hitArgs, zones: tradeLineActionZones })) return null;
  const row = findNativeTradeLineRow(hitArgs);
  return row?.objectType === 'order' && row.contextMenu ? row : null;
}

export interface NativeOrderLineContextMenuGestureInput {
  controlZones?: readonly NativeGestureControlZone[];
  frame: NativeChartFrame | null;
  /** The order the press began on; activation must still find that same order. */
  menuTouchObjectId: SharedValue<string>;
  onOpen: (objectId: string, anchorX: number, anchorY: number) => void;
  orderDragState: NativeOrderDragInteractionState;
  resetViewVisible?: SharedValue<boolean>;
  sharedViewport: NativeViewportSharedValues;
  tradeLabelHeight: number;
  tradeLineActionZones: SharedValue<NativeTradeLineActionZone[]>;
  tradeLineRows: SharedValue<NativeTradeLineRow[]>;
}

/**
 * Long-press on an order line's label opens its context menu.
 *
 * It runs beside the order drag rather than racing it. A finger that travels
 * past the tap distance fails the long-press, so a drag is untouched; a finger
 * that holds still opens the menu, and that same touch's drag is retired on the
 * spot - nothing it does after the menu appears can move the order.
 */
export function createNativeOrderLineContextMenuGesture({
  controlZones = [],
  frame,
  menuTouchObjectId,
  onOpen,
  orderDragState,
  resetViewVisible,
  sharedViewport,
  tradeLabelHeight,
  tradeLineActionZones,
  tradeLineRows,
}: NativeOrderLineContextMenuGestureInput) {
  if (!frame) return Gesture.LongPress().enabled(false);
  const findRow = (x: number, y: number) => {
    'worklet';
    return findNativeOrderLineContextMenuRow({
      controlZones,
      frame,
      resetViewVisible,
      rows: tradeLineRows.value,
      sharedViewport,
      tradeLabelHeight,
      tradeLineActionZones: tradeLineActionZones.value,
      x,
      y,
    });
  };
  return Gesture.LongPress()
    .minDuration(NATIVE_ORDER_LINE_CONTEXT_MENU_LONG_PRESS_MS)
    .maxDistance(NATIVE_TAP_MAX_DISTANCE)
    .onTouchesDown((event, stateManager) => {
      const touch = event.allTouches[0];
      const row = event.allTouches.length === 1 && touch ? findRow(touch.x, touch.y) : null;
      menuTouchObjectId.value = row?.objectId ?? '';
      if (!row) stateManager.fail();
    })
    .onStart((event) => {
      const row = findRow(event.x, event.y);
      // An order that left during the hold may have another under the finger now.
      if (!row || row.objectId !== menuTouchObjectId.value) return;
      if (hasNativeOrderTouchState(orderDragState) && orderDragState.active.value) {
        clearNativeOrderDragState(orderDragState);
      }
      runOnJS(onOpen)(row.objectId, event.x, event.y);
    })
    .onFinalize(() => {
      menuTouchObjectId.value = '';
    });
}
