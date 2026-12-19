import type { SkFont } from '@shopify/react-native-skia';
import type { SharedValue } from 'react-native-reanimated';
import type { NativeOrderDragSharedValues } from '../interaction/nativeOemsDragState';
import type { NativeTradeLabelLayout } from '../interaction/nativeTradeLineHitTest';
import type { NativeResolvedPriceAxisTag } from '../utils/priceAxisTagLayout';
import type { NativeViewportSharedValues } from './nativeSharedViewport';
import type { NativeTradeLineFonts, NativeTradeLinePaintConfig } from './nativeTradeLinePainter';
import type { NativeTradeLineScene } from './nativeTradeLineScene';

import { useMemo } from 'react';

import { Picture, Skia } from '@shopify/react-native-skia';
import { useDerivedValue } from 'react-native-reanimated';

import { indexNativeResolvedPriceAxisTags } from '../utils/priceAxisTagLayout';
import {
  findNativeTradeLineDragTarget,
  getNativeTradeLineArtCache,
  paintNativeTradeLines,
  recordNativeTradeLineAssets,
  resolveHeldNativeTradeLinePlacement,
  resolveLiveNativeTradeLinePlacement,
  resolveNativeTradeAxisTagOverflows,
  resolveNativeTradeLineDragTag,
} from './nativeTradeLinePainter';

const nativeTradeLineFontIds = new WeakMap<SkFont, number>();
let nextNativeTradeLineFontId = 0;

function getNativeTradeLineFontId(font: SkFont): number {
  let id = nativeTradeLineFontIds.get(font);
  if (id === undefined) {
    nextNativeTradeLineFontId += 1;
    id = nextNativeTradeLineFontId;
    nativeTradeLineFontIds.set(font, id);
  }
  return id;
}

/**
 * Names the fonts as a plain string, which reaches the UI runtime unchanged: the font objects
 * themselves arrive there as new wrappers each time a mapper starts.
 */
export function getNativeTradeLineFontsKey(fonts: NativeTradeLineFonts): string {
  return [fonts.axisFont, fonts.smallFont, fonts.textFont].map(getNativeTradeLineFontId).join(':');
}

/**
 * Every order and position line as one picture, read from one shared value.
 *
 * A line used to be about twenty derived values bound to Skia props, so any
 * line change re-rendered the canvas and its re-record read each of them back
 * from the JS thread with a synchronous UI-runtime call (TEAL-279). Now a line
 * change only writes `scene`: its labels and tags are re-recorded on the UI
 * thread, and every frame translates them to their lines and axis tags.
 *
 * `held` is set while a data load holds the canvas on a static projection. It is
 * all plain values on the commit channel, like the static plots beside it: mount
 * this keyed on each one, so a fresh derived value computes its first picture in
 * the render that brings it, and that picture lands on the same commit.
 *
 * That first picture is recorded on the JS thread, and the later ones on the UI thread. Each
 * runtime keeps the art it last recorded per line, so a remount, a new chart or a scene write
 * re-records only the lines whose art changed (TEAL-909).
 */
export function NativeTradeLinesPicture({
  config,
  draggedMaxWidth,
  fonts,
  held,
  orderDragState,
  resolvedPriceAxisTags,
  scene,
  sharedViewport,
}: {
  config: NativeTradeLinePaintConfig;
  draggedMaxWidth: SharedValue<number>;
  fonts: NativeTradeLineFonts;
  held: { layout: NativeTradeLabelLayout; scene: NativeTradeLineScene } | null;
  orderDragState: NativeOrderDragSharedValues;
  resolvedPriceAxisTags: SharedValue<NativeResolvedPriceAxisTag[]>;
  scene: SharedValue<NativeTradeLineScene>;
  sharedViewport: NativeViewportSharedValues;
}) {
  const fontsKey = useMemo(() => getNativeTradeLineFontsKey(fonts), [fonts]);
  const assets = useDerivedValue(() =>
    recordNativeTradeLineAssets(
      held ? held.scene : scene.value,
      fonts,
      config,
      held !== null,
      getNativeTradeLineArtCache(fontsKey),
    ),
  );
  const picture = useDerivedValue(() => {
    const recorded = assets.value;
    const dragObjectId = orderDragState.activeObjectId.value;
    const dragPrice = orderDragState.activePrice.value;
    const axisTags = held ? held.layout.axisTags : resolvedPriceAxisTags.value;
    const axisTagsById = indexNativeResolvedPriceAxisTags(axisTags);
    const placements = recorded.scene.lines.map((line) =>
      held
        ? resolveHeldNativeTradeLinePlacement(line, {
            config,
            dragObjectId,
            heldPriceScale: held.layout.staticPriceScale,
            axisTagsById,
            sharedViewport,
          })
        : resolveLiveNativeTradeLinePlacement(line, {
            config,
            dragObjectId,
            dragPrice,
            axisTagsById,
            sharedViewport,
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
    const overflows = resolveNativeTradeAxisTagOverflows(recorded.scene, axisTags, config, held !== null);
    const recorder = Skia.PictureRecorder();
    try {
      paintNativeTradeLines(recorder.beginRecording(), recorded, placements, dragTag, fonts, config, overflows);
      return recorder.finishRecordingAsPicture();
    } finally {
      recorder.dispose();
    }
  });

  return <Picture picture={picture} />;
}
