import type { GestureType } from 'react-native-gesture-handler';

import { Gesture } from 'react-native-gesture-handler';

export type NativeChartGesture = ReturnType<typeof Gesture.Simultaneous | typeof Gesture.Exclusive>;

interface NativeChartGestureInput {
  chartAxisPinchGesture: GestureType;
  bracketDragGesture: GestureType;
  /** Only while a Scale line is held; null leaves the chart's own gestures untouched. */
  bracketScaleGestures: { dismissTap: GestureType; drag: GestureType } | null;
  canvasTapGesture: GestureType;
  chartPanGesture: GestureType;
  crosshairLongPressGesture: GestureType;
  crosshairPanGesture: GestureType;
  drawingEditDragGesture: GestureType;
  leftToolRailToggleTapGesture: GestureType;
  orderDragGesture: GestureType;
  orderLineContextMenuGesture: GestureType;
  orderLineMenuDoubleTapGesture: GestureType;
  overlayActionTapGesture: GestureType;
  paneMaximizeTapGesture: GestureType;
  priceAxisResetTapGesture: GestureType;
  priceScaleGesture: GestureType;
  resetViewTapGesture: GestureType;
  selectedDrawingActionTapGesture: GestureType;
  timeScaleGesture: GestureType;
}

export function createNativeChartGesture({
  chartAxisPinchGesture,
  bracketDragGesture,
  bracketScaleGestures,
  canvasTapGesture,
  chartPanGesture,
  crosshairLongPressGesture,
  crosshairPanGesture,
  drawingEditDragGesture,
  leftToolRailToggleTapGesture,
  orderDragGesture,
  orderLineContextMenuGesture,
  orderLineMenuDoubleTapGesture,
  overlayActionTapGesture,
  paneMaximizeTapGesture,
  priceAxisResetTapGesture,
  priceScaleGesture,
  resetViewTapGesture,
  selectedDrawingActionTapGesture,
  timeScaleGesture,
}: NativeChartGestureInput): NativeChartGesture {
  // Canvas taps are owned by canvasTapGesture, which resolves the point once
  // and dispatches a single outcome. The gestures listed alongside it are drags,
  // pinches and chrome - none of them competes for a plain tap on the plot.
  const beforePinch = [
    bracketDragGesture,
    canvasTapGesture,
    selectedDrawingActionTapGesture,
    overlayActionTapGesture,
    orderDragGesture,
    // Beside the drag, not racing it: see createNativeOrderLineContextMenuGesture.
    orderLineContextMenuGesture,
    // Beside the single tap, which still acts at once: see createNativeOrderLineMenuDoubleTapGesture.
    orderLineMenuDoubleTapGesture,
    leftToolRailToggleTapGesture,
  ];
  const afterPinch = [
    crosshairLongPressGesture,
    Gesture.Exclusive(drawingEditDragGesture, crosshairPanGesture, chartPanGesture),
    resetViewTapGesture,
    paneMaximizeTapGesture,
    priceAxisResetTapGesture,
    priceScaleGesture,
    timeScaleGesture,
  ];
  if (!bracketScaleGestures) return Gesture.Simultaneous(...beforePinch, chartAxisPinchGesture, ...afterPinch);
  // The drag fails at touch-down off its grabbers, so only a touch on one keeps the rest of the chart waiting.
  // The pinch must not wait: a manual gesture never ends by itself, and UIKit resets linked recognizers together,
  // so an unfinished one stops the whole app's touches. It stands down on a held grabber instead.
  return Gesture.Simultaneous(
    chartAxisPinchGesture,
    Gesture.Exclusive(
      bracketScaleGestures.drag,
      Gesture.Simultaneous(bracketScaleGestures.dismissTap, ...beforePinch, ...afterPinch),
    ),
  );
}
