import type { SharedValue } from 'react-native-reanimated';
import type { NativeOrderDragSharedValues } from '../interaction/nativeOemsDragState';
import type { NativeTradeLabelLayout } from '../interaction/nativeTradeLineHitTest';
import type { NativeResolvedPriceAxisTag } from '../utils/priceAxisTagLayout';
import type { NativeViewportSharedValues } from './nativeSharedViewport';
import type { NativeTradeLineFonts, NativeTradeLinePaintConfig } from './nativeTradeLinePainter';
import type { NativeTradeLineScene } from './nativeTradeLineScene';

import { Picture, Skia } from '@shopify/react-native-skia';
import { useDerivedValue } from 'react-native-reanimated';

import {
  findNativeTradeLineDragTarget,
  paintNativeTradeLines,
  recordNativeTradeLineAssets,
  resolveHeldNativeTradeLinePlacement,
  resolveLiveNativeTradeLinePlacement,
  resolveNativeTradeLineDragTag,
} from './nativeTradeLinePainter';

/**
 * Every order and position line as one picture, read from one shared value.
 *
 * A line used to be about twenty derived values bound to Skia props, so any
 * line change re-rendered the canvas and its re-record read each of them back
 * from the JS thread with a synchronous UI-runtime call (TEAL-279). Now a line
 * change only writes `scene`: its labels and tags are re-recorded on the UI
 * thread, and every frame translates them to their stacked positions.
 *
 * `heldTradeLabelLayout` is set while a data load holds the canvas on a static
 * projection. Mount this keyed on each held layout, so a switch lands on the commit
 * that makes it: a fresh derived value computes its first picture during that render.
 */
export function NativeTradeLinesPicture({
  config,
  draggedMaxWidth,
  fonts,
  heldTradeLabelLayout,
  orderDragState,
  resolvedPriceAxisTags,
  scene,
  sharedViewport,
  tradeLabelLayout,
}: {
  config: NativeTradeLinePaintConfig;
  draggedMaxWidth: SharedValue<number>;
  fonts: NativeTradeLineFonts;
  heldTradeLabelLayout: NativeTradeLabelLayout | null;
  orderDragState: NativeOrderDragSharedValues;
  resolvedPriceAxisTags: SharedValue<NativeResolvedPriceAxisTag[]>;
  scene: SharedValue<NativeTradeLineScene>;
  sharedViewport: NativeViewportSharedValues;
  tradeLabelLayout: SharedValue<NativeTradeLabelLayout>;
}) {
  const held = heldTradeLabelLayout !== null;
  const assets = useDerivedValue(() => recordNativeTradeLineAssets(scene.value, fonts, config, held));
  const picture = useDerivedValue(() => {
    const recorded = assets.value;
    const dragObjectId = orderDragState.activeObjectId.value;
    const dragPrice = orderDragState.activePrice.value;
    const placements = recorded.scene.lines.map((line) =>
      heldTradeLabelLayout
        ? resolveHeldNativeTradeLinePlacement(line, { config, dragObjectId, heldTradeLabelLayout, sharedViewport })
        : resolveLiveNativeTradeLinePlacement(line, {
            config,
            dragObjectId,
            dragPrice,
            resolvedPriceAxisTags: resolvedPriceAxisTags.value,
            sharedViewport,
            tradeLabelLayout: tradeLabelLayout.value,
          }),
    );
    const dragged = findNativeTradeLineDragTarget(recorded.scene, dragObjectId);
    const dragTag = dragged
      ? {
          line: dragged,
          tag: resolveNativeTradeLineDragTag(dragged, {
            config,
            dragPrice,
            draggedMaxWidth: draggedMaxWidth.value,
            sharedViewport,
          }),
        }
      : null;
    const recorder = Skia.PictureRecorder();
    try {
      paintNativeTradeLines(recorder.beginRecording(), recorded, placements, dragTag, fonts, config);
      return recorder.finishRecordingAsPicture();
    } finally {
      recorder.dispose();
    }
  });

  return <Picture picture={picture} />;
}
