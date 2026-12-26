import type { NativeChartFrame } from '../render/nativeChartFrame';

import { resolveBracketScaleButtonStep } from '../../interaction/bracketScale';
import {
  PARTIAL_BRACKET_MARKER_INTERVAL,
  PARTIAL_BRACKET_ZONE_HALF_WIDTH,
  partialBracketScalePercents,
  resolvePartialBracketScaleStep,
} from '../../interaction/partialBrackets';

export const NATIVE_PARTIAL_PREVIEW_INSET_X = 8;
// The scale's span plus room for its end chips, so a start with space to its
// left keeps the largest chip exactly under the finger.
const NATIVE_PARTIAL_ZONE_HALF_WIDTH = PARTIAL_BRACKET_ZONE_HALF_WIDTH + PARTIAL_BRACKET_MARKER_INTERVAL / 2;

function clampWorklet(value: number, min: number, max: number): number {
  'worklet';
  return Math.min(Math.max(value, min), max);
}

/** The span a native partial ladder is clamped inside, for a drag started at `dragStartX`. */
export function resolveNativePartialBracketZone(
  frame: NativeChartFrame,
  dragStartX: number,
): { boundsLeft: number; boundsRight: number; zoneLeft: number; zoneRight: number } {
  'worklet';
  const boundsLeft = frame.contentLeft + NATIVE_PARTIAL_PREVIEW_INSET_X;
  const boundsRight = Math.max(boundsLeft, frame.priceAxisLeft - NATIVE_PARTIAL_PREVIEW_INSET_X);
  const zoneLeft = clampWorklet(
    dragStartX - NATIVE_PARTIAL_ZONE_HALF_WIDTH,
    boundsLeft,
    Math.max(boundsLeft, boundsRight - PARTIAL_BRACKET_MARKER_INTERVAL),
  );
  const zoneRight = clampWorklet(
    dragStartX + NATIVE_PARTIAL_ZONE_HALF_WIDTH,
    Math.min(boundsRight, zoneLeft + PARTIAL_BRACKET_MARKER_INTERVAL),
    boundsRight,
  );
  return { boundsLeft, boundsRight, zoneLeft, zoneRight };
}

/** Travel to the Scale button, resolved once like the step below. */
export function resolveNativeBracketScaleButtonStep(frame: NativeChartFrame, dragStartX: number): number {
  'worklet';
  return resolveBracketScaleButtonStep(
    dragStartX,
    frame.priceAxisLeft - NATIVE_PARTIAL_PREVIEW_INSET_X,
    PARTIAL_BRACKET_MARKER_INTERVAL,
  );
}

/**
 * Resolved once, when the drag begins, and held in the drag state. Deriving it
 * in the preview instead re-read the live frame, so a resize mid-drag could
 * move the bands with the finger at rest.
 */
export function resolveNativePartialBracketScaleStep(frame: NativeChartFrame, dragStartX: number): number {
  'worklet';
  return resolvePartialBracketScaleStep({
    dragStartX,
    travelLeft: frame.contentLeft + NATIVE_PARTIAL_PREVIEW_INSET_X,
    bandCount: partialBracketScalePercents().length,
  });
}
