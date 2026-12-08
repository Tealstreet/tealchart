import type { SkCanvas, SkFont } from '@shopify/react-native-skia';
import type { DrawingCoordinateSpace, DrawingScreenFibLevels } from '../../drawings/coordinates';
import type { FibExtensionDrawing, FibRetracementDrawing, UserDrawing } from '../../drawings/types';
import type { NativeChartFrame } from './nativeChartFrame';
import type { NativeViewportSharedValues } from './nativeSharedViewport';

import { resolveFibExtensionFromAnchors, resolveFibRetracementFromAnchors } from '../../drawings/coordinates';
import { paintUserDrawingFibLevels } from '../../drawings/fibLevelPaint';
import { createNativeDrawingContext } from './nativeDrawingContext';

export type NativeFibLevelDrawing = FibRetracementDrawing | FibExtensionDrawing;

export function isNativeFibLevelDrawing(drawing: UserDrawing): drawing is NativeFibLevelDrawing {
  return drawing.kind === 'fibRetracement' || drawing.kind === 'fibExtension';
}

/** The web drawing space over the live viewport: projects exactly as `sharedPriceToNativeY`/`sharedTimeToNativeX`. */
function createNativeMainPaneDrawingSpace(
  frame: NativeChartFrame,
  sharedViewport: NativeViewportSharedValues,
): DrawingCoordinateSpace {
  'worklet';
  return {
    viewport: {
      startTime: sharedViewport.startTime.value,
      endTime: sharedViewport.endTime.value,
      priceMin: sharedViewport.priceMin.value,
      priceMax: sharedViewport.priceMax.value,
    },
    pane: {
      id: frame.mainPane.id,
      top: frame.mainPane.top,
      height: frame.mainPane.height,
      bottom: frame.mainPane.bottom,
      yMin: sharedViewport.priceMin.value,
      yMax: sharedViewport.priceMax.value,
    },
    chartLeft: frame.contentLeft,
    chartRight: frame.contentLeft + frame.contentWidth,
  };
}

export function resolveNativeFibLevels(
  drawing: NativeFibLevelDrawing,
  frame: NativeChartFrame,
  sharedViewport: NativeViewportSharedValues,
): DrawingScreenFibLevels {
  'worklet';
  const space = createNativeMainPaneDrawingSpace(frame, sharedViewport);
  return drawing.kind === 'fibExtension'
    ? resolveFibExtensionFromAnchors(drawing.points[0], drawing.points[1], space)
    : resolveFibRetracementFromAnchors(drawing.points[0], drawing.points[1], space);
}

export function paintNativeFibLevelDrawing(
  canvas: SkCanvas,
  drawing: NativeFibLevelDrawing,
  frame: NativeChartFrame,
  sharedViewport: NativeViewportSharedValues,
  fonts: Readonly<Record<string, SkFont>>,
  font: string,
): void {
  'worklet';
  if (!drawing.visible) return;
  paintUserDrawingFibLevels(
    createNativeDrawingContext(canvas, fonts),
    drawing,
    resolveNativeFibLevels(drawing, frame, sharedViewport),
    font,
  );
}
