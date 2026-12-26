import type { GestureType } from 'react-native-gesture-handler';
import type { SharedValue } from 'react-native-reanimated';
import type { BracketScaleConfig } from '../../interaction/bracketScale';
import type { NativeChartFrame } from '../render/nativeChartFrame';
import type { NativeViewportSharedValues } from '../render/nativeSharedViewport';
import type { NativeGestureControlZone } from './nativeGestureControlZones';
import type { NativeOrderMoveGesture } from './nativeOrderMoveLease';

import { Gesture } from 'react-native-gesture-handler';
import { runOnJS } from 'react-native-worklets';

import { getBracketScaleCountRefusal, resolveBracketScaleGrabbers } from '../../interaction/bracketScale';
import { isNativeMainPaneVisible, sharedPriceToNativeY } from '../render/nativeSharedViewport';
import { getNativeTouchPoint, isNativeInitialSingleTouch } from './nativeOemsDragGestures';
import { isNativeReservedControlPoint } from './nativeGestureControlZones';
import { NATIVE_TAP_MAX_DISTANCE } from './nativeGestureThresholds';
import { NATIVE_BRACKET_DRAG_THRESHOLD } from './nativeOemsDragState';

export const NATIVE_BRACKET_SCALE_GRABBER_SPACING = 44;
const GRABBER_INSET_X = 8;

/** A TP/SL released on Scale: the held line, re-read from its position on every render. */
export interface NativeHeldBracketScale {
  id: number;
  side: 'tp' | 'sl';
  firstPrice: number;
  anchorX: number;
  config: BracketScaleConfig;
  color: string;
}

/** The grabber under the finger once it has moved. */
export interface NativeBracketScaleDrag {
  count: number;
  price: number;
  x: number;
  y: number;
  inPlot: boolean;
}

interface NativeBracketScaleGrab extends NativeOrderMoveGesture {
  count: number;
  lineY: number;
  refused: boolean;
}

export interface NativeBracketScaleSharedValues {
  grab: SharedValue<NativeBracketScaleGrab | null>;
  drag: SharedValue<NativeBracketScaleDrag | null>;
  sequence: SharedValue<number>;
}

export function resolveNativeBracketScaleGrabbers(frame: NativeChartFrame, anchorX: number) {
  'worklet';
  return resolveBracketScaleGrabbers(
    anchorX,
    frame.contentLeft + GRABBER_INSET_X,
    frame.priceAxisLeft - GRABBER_INSET_X,
    NATIVE_BRACKET_SCALE_GRABBER_SPACING,
  );
}

/** The count of the grabber at a point, or 0. The line follows the live scale, so its height is read here. */
export function findNativeBracketScaleGrabber({
  anchorX,
  firstPrice,
  frame,
  sharedViewport,
  x,
  y,
}: {
  anchorX: number;
  firstPrice: number;
  frame: NativeChartFrame;
  sharedViewport: NativeViewportSharedValues;
  x: number;
  y: number;
}): number {
  'worklet';
  if (!isNativeMainPaneVisible(frame)) return 0;
  const lineY = sharedPriceToNativeY(firstPrice, sharedViewport, frame);
  if (!(lineY >= frame.mainPane.top && lineY <= frame.mainPane.bottom)) return 0;
  const reach = NATIVE_BRACKET_SCALE_GRABBER_SPACING / 2;
  if (Math.abs(y - lineY) > reach) return 0;
  for (const { count, centerX } of resolveNativeBracketScaleGrabbers(frame, anchorX)) {
    if (Math.abs(x - centerX) <= reach) return count;
  }
  return 0;
}

export interface NativeBracketScaleGestureInput {
  held: NativeHeldBracketScale | null;
  state: NativeBracketScaleSharedValues;
  frame: NativeChartFrame | null;
  sharedViewport: NativeViewportSharedValues;
  controlZones?: readonly NativeGestureControlZone[];
  resetViewVisible?: SharedValue<boolean>;
  beginBracketScale: (heldId: number, gesture: NativeOrderMoveGesture) => void;
  commitBracketScale: (heldId: number, count: number, secondPrice: number, gesture: NativeOrderMoveGesture) => void;
}

/** Drags a count grabber to the second price. It owns only a touch that lands on a grabber. */
export function createNativeBracketScaleDragGesture({
  held,
  state,
  frame,
  sharedViewport,
  controlZones = [],
  resetViewVisible,
  beginBracketScale,
  commitBracketScale,
}: NativeBracketScaleGestureInput): GestureType {
  if (!held || !frame) return Gesture.Pan().enabled(false);
  const { id, anchorX, config, firstPrice } = held;
  return Gesture.Pan()
    .maxPointers(1)
    .minDistance(2)
    .onTouchesDown((event, stateManager) => {
      // Another finger joining the drag in progress.
      if (!isNativeInitialSingleTouch(event) && state.grab.value) return;
      state.grab.value = null;
      state.drag.value = null;
      const point = getNativeTouchPoint(event);
      const count =
        isNativeInitialSingleTouch(event) &&
        point &&
        !isNativeReservedControlPoint({ controlZones, frame, resetViewVisible, x: point.x, y: point.y })
          ? findNativeBracketScaleGrabber({ anchorX, firstPrice, frame, sharedViewport, x: point.x, y: point.y })
          : 0;
      if (count === 0) {
        stateManager.fail();
        return;
      }
      // An unavailable grabber still owns its touch, so pressing it does not pan the chart.
      const refused = getBracketScaleCountRefusal(config, count) !== null;
      state.sequence.value += 1;
      const gesture = { sequence: state.sequence.value, startedAt: Date.now() };
      state.grab.value = {
        ...gesture,
        count,
        refused,
        lineY: sharedPriceToNativeY(firstPrice, sharedViewport, frame),
      };
      if (!refused) runOnJS(beginBracketScale)(id, gesture);
    })
    .onUpdate((event) => {
      const grab = state.grab.value;
      if (!grab || grab.refused) return;
      if (
        !state.drag.value &&
        Math.hypot(event.translationX, event.translationY) <= NATIVE_BRACKET_DRAG_THRESHOLD
      ) {
        return;
      }
      // The line's own height plus the travel: the finger may have landed anywhere on the grabber.
      const y = grab.lineY + event.translationY;
      const range = sharedViewport.priceMax.value - sharedViewport.priceMin.value;
      const ratio = frame.mainPane.height > 0 ? (y - frame.mainPane.top) / frame.mainPane.height : 0;
      state.drag.value = {
        count: grab.count,
        price: sharedViewport.priceMax.value - ratio * range,
        x: event.x,
        y,
        inPlot:
          y >= frame.mainPane.top &&
          y <= frame.mainPane.bottom &&
          event.x >= frame.contentLeft &&
          event.x <= frame.priceAxisLeft,
      };
    })
    .onEnd((event, success) => {
      const grab = state.grab.value;
      const drag = state.drag.value;
      const returned = Math.hypot(event.translationX, event.translationY) <= NATIVE_BRACKET_DRAG_THRESHOLD;
      if (!success || !grab || !drag?.inPlot || returned) return;
      runOnJS(commitBracketScale)(id, grab.count, drag.price, { sequence: grab.sequence, startedAt: grab.startedAt });
    })
    .onFinalize(() => {
      state.grab.value = null;
      state.drag.value = null;
    });
}

/** A tap anywhere but on a grabber drops the held line. */
export function createNativeBracketScaleDismissTapGesture({
  held,
  frame,
  sharedViewport,
  cancelBracketScale,
}: Pick<NativeBracketScaleGestureInput, 'held' | 'frame' | 'sharedViewport'> & { cancelBracketScale: () => void }): GestureType {
  if (!held || !frame) return Gesture.Tap().enabled(false);
  const { anchorX, firstPrice } = held;
  return Gesture.Tap()
    .maxDistance(NATIVE_TAP_MAX_DISTANCE)
    .onEnd((event, success) => {
      if (!success) return;
      if (findNativeBracketScaleGrabber({ anchorX, firstPrice, frame, sharedViewport, x: event.x, y: event.y }) > 0) {
        return;
      }
      runOnJS(cancelBracketScale)();
    });
}
