import type { SkCanvas, SkFont, SkPaint, SkPicture } from '@shopify/react-native-skia';
import type { NativeTradeLabelLayout } from '../interaction/nativeTradeLineHitTest';
import type { NativeResolvedPriceAxisTag } from '../utils/priceAxisTagLayout';
import type { NativeTradeLineCornerStyle } from '../utils/tradeLineLayout';
import type { NativeChartFrame } from './nativeChartFrame';
import type { NativeViewportSharedValues } from './nativeSharedViewport';
import type { NativeTradeLineScene, NativeTradeLineSceneLine } from './nativeTradeLineScene';

import { Skia } from '@shopify/react-native-skia';

import {
  DEFAULT_TRADE_LINE_FILLED_SEGMENT_LIGHT_TEXT_COLOR,
  DEFAULT_TRADE_LINE_LABEL_COLOR,
  DEFAULT_TRADE_LINE_SEGMENT_BORDER_COLOR,
  TRADE_LINE_ACCENT_RAIL_WIDTH,
} from '../../constants';
import { nativeTradeLinePriceToY } from '../interaction/nativeTradeLineHitTest';
import { NATIVE_PRICE_AXIS_LANE_LEFT_INSET, NATIVE_PRICE_AXIS_LANE_RIGHT_INSET } from '../utils/nativePriceAxisLane';
import { clampNativePriceAxisTagCenterY } from '../utils/priceAxisTagLayout';
import { NATIVE_TRADE_LINE_PRICE_LABEL_PADDING_X } from '../utils/tradeLineLayout';
import { formatNativeTradeLinePriceWorklet } from './nativePriceFormat';
import { getNativePriceAxisTagFloor, isNativeYInMainPane, sharedPriceToNativeY } from './nativeSharedViewport';
import { createNativeTradeLineBoxPath } from './NativeTradeLineBox';

// Worklets do not hoist: every function here is declared above its callers.

export interface NativeTradeLineFonts {
  axisFont: SkFont;
  smallFont: SkFont;
  textFont: SkFont;
}

export interface NativeTradeLinePaintConfig {
  frame: NativeChartFrame;
  pricePrecision: number;
  /** The axis font's widest digit; tags are sized from it. */
  priceCharacterWidth: number;
  tradeAxisTagHeight: number;
  tradeAxisTagTextBaselineOffset: number;
  tradeLabelHeight: number;
}

/** Where one line draws this frame. */
export interface NativeTradeLinePlacement {
  /** Off the main pane the whole line stands down. */
  visible: boolean;
  lineY: number;
  /** Top of the label body. */
  labelY: number;
  /** Top of the price-axis tag. */
  tagY: number;
  /** A dragged line's tag is drawn by the floating drag tag instead, and a collapsed one by its "+N" tag. */
  tagVisible: boolean;
  rightLineEndX: number;
}

/** A "+N" axis tag standing in for the trade tags the axis cannot hold (TEAL-272). */
export interface NativeTradeAxisTagOverflow {
  colors: { backgroundColor: string; borderColor: string; textColor: string };
  y: number;
  tag: { x: number; width: number; text: string; textX: number };
}

export interface NativeTradeLineDragTag {
  x: number;
  y: number;
  width: number;
  text: string;
  textX: number;
}

/** A line's label and tag recorded once per scene, then only translated each frame. */
export interface NativeTradeLineAssets {
  scene: NativeTradeLineScene;
  lines: { body: SkPicture; tag: SkPicture; stroke: SkPaint }[];
}

export function createNativeTradeLinePaint(color: string, opacity: number, stroke: boolean, strokeWidth?: number) {
  'worklet';
  const paint = Skia.Paint();
  paint.setAntiAlias(true);
  paint.setColor(Skia.Color(color));
  // A group's opacity in the declarative tree multiplies each paint's alpha.
  if (opacity !== 1) paint.setAlphaf(paint.getAlphaf() * opacity);
  if (stroke) paint.setStyle(1);
  if (strokeWidth !== undefined) paint.setStrokeWidth(strokeWidth);
  return paint;
}

function clampNativeTradeLineY(value: number, frame: NativeChartFrame): number {
  'worklet';
  return Math.min(Math.max(value, frame.mainPane.top), frame.mainPane.bottom);
}

function measureNativeTradeLineTagWidth(text: string, config: NativeTradeLinePaintConfig): number {
  'worklet';
  return Math.ceil(text.length * config.priceCharacterWidth) + NATIVE_TRADE_LINE_PRICE_LABEL_PADDING_X * 2;
}

function isNativeTradeLineDragged(line: NativeTradeLineSceneLine, dragObjectId: string): boolean {
  'worklet';
  return line.objectType === 'order' && dragObjectId !== '' && dragObjectId === line.objectId;
}

export function resolveLiveNativeTradeLinePlacement(
  line: NativeTradeLineSceneLine,
  input: {
    config: NativeTradeLinePaintConfig;
    dragObjectId: string;
    dragPrice: number;
    /** The live tag stack, by tag id (`indexNativeResolvedPriceAxisTags`). */
    axisTagsById: ReadonlyMap<string, NativeResolvedPriceAxisTag>;
    sharedViewport: NativeViewportSharedValues;
  },
): NativeTradeLinePlacement {
  'worklet';
  const { config } = input;
  const dragged = isNativeTradeLineDragged(line, input.dragObjectId);
  const rawY = sharedPriceToNativeY(dragged ? input.dragPrice : line.price, input.sharedViewport, config.frame);
  const lineY = clampNativeTradeLineY(rawY, config.frame);
  const axisTag = input.axisTagsById.get(line.tagId);
  const tagCenterY = axisTag ? axisTag.centerY : lineY;
  const tagX = dragged
    ? line.body.priceLabelX +
      line.body.priceLabelWidth -
      Math.max(
        line.body.priceLabelWidth,
        measureNativeTradeLineTagWidth(
          formatNativeTradeLinePriceWorklet(input.dragPrice, config.pricePrecision),
          config,
        ),
      )
    : line.priceTag.liveX;
  return {
    visible: isNativeYInMainPane(rawY, config.frame),
    lineY,
    // The label sits on its own line, however close another is (TEAL-272): only the tag de-overlaps.
    labelY: lineY - config.tradeLabelHeight / 2,
    tagY: tagCenterY - config.tradeAxisTagHeight / 2,
    tagVisible: !dragged && axisTag?.hidden !== true,
    rightLineEndX: Math.min(line.body.rightLineEndX, tagX - 2),
  };
}

/**
 * The held scale and tag stack, exactly as the hit tests read them, so a tap lands on
 * the label or tag it sees while a data load holds the canvas (TEAL-220, TEAL-272).
 */
export function resolveHeldNativeTradeLinePlacement(
  line: NativeTradeLineSceneLine,
  input: {
    config: NativeTradeLinePaintConfig;
    dragObjectId: string;
    /** The held layout's scale; its tag stack comes by tag id, as `axisTagsById`. */
    heldPriceScale: NativeTradeLabelLayout['staticPriceScale'];
    axisTagsById: ReadonlyMap<string, NativeResolvedPriceAxisTag>;
    sharedViewport: NativeViewportSharedValues;
  },
): NativeTradeLinePlacement {
  'worklet';
  const { config } = input;
  const rawY = nativeTradeLinePriceToY(line.price, input.heldPriceScale, input.sharedViewport, config.frame);
  const lineY = clampNativeTradeLineY(rawY, config.frame);
  const axisTag = input.axisTagsById.get(line.tagId);
  return {
    visible: isNativeYInMainPane(rawY, config.frame),
    lineY,
    labelY: lineY - config.tradeLabelHeight / 2,
    tagY: (axisTag ? axisTag.centerY : lineY) - config.tradeAxisTagHeight / 2,
    // A drag can be in flight while a data load holds the canvas.
    tagVisible: !isNativeTradeLineDragged(line, input.dragObjectId) && axisTag?.hidden !== true,
    rightLineEndX: line.body.rightLineEndX,
  };
}

function getNativeTradeLineTagColors(line: NativeTradeLineSceneLine) {
  'worklet';
  const { body } = line;
  return { backgroundColor: body.tagBackgroundColor, borderColor: body.tagBorderColor, textColor: body.tagTextColor };
}

/**
 * The "+N" tags in the resolved stack, each sized and coloured like the tags it collapses:
 * the committed tag geometry on a held canvas, the grown live tag otherwise.
 * A liquidation-only scene uses the axis lane and neutral colours without inventing an order.
 */
export function resolveNativeTradeAxisTagOverflows(
  scene: NativeTradeLineScene,
  axisTags: readonly NativeResolvedPriceAxisTag[],
  config: NativeTradeLinePaintConfig,
  held: boolean,
): NativeTradeAxisTagOverflow[] {
  'worklet';
  const overflows: NativeTradeAxisTagOverflow[] = [];
  // Built on the first "+N" tag: the tags each one collapses, in stack order, and each tag id's
  // first scene line with the widest tag among its lines.
  let collapsedByOverflowId: Map<string, NativeResolvedPriceAxisTag[]> | null = null;
  let tagLinesByTagId: Map<string, { line: NativeTradeLineSceneLine; right: number; width: number }> | null = null;
  for (let index = 0; index < axisTags.length; index += 1) {
    const overflow = axisTags[index];
    if (overflow.overflowCount === undefined) continue;
    if (collapsedByOverflowId === null || tagLinesByTagId === null) {
      collapsedByOverflowId = new Map();
      for (let tagIndex = 0; tagIndex < axisTags.length; tagIndex += 1) {
        const collapsedInto = axisTags[tagIndex].collapsedInto;
        if (collapsedInto === undefined) continue;
        const collapsed = collapsedByOverflowId.get(collapsedInto);
        if (collapsed) collapsed.push(axisTags[tagIndex]);
        else collapsedByOverflowId.set(collapsedInto, [axisTags[tagIndex]]);
      }
      tagLinesByTagId = new Map();
      for (const candidate of scene.lines) {
        const tagWidth = held ? candidate.body.priceLabelWidth : candidate.priceTag.liveWidth;
        const entry = tagLinesByTagId.get(candidate.tagId);
        if (entry) {
          entry.width = Math.max(entry.width, tagWidth);
        } else {
          tagLinesByTagId.set(candidate.tagId, {
            line: candidate,
            right: held
              ? candidate.body.priceLabelX + candidate.body.priceLabelWidth
              : candidate.priceTag.liveX + candidate.priceTag.liveWidth,
            width: tagWidth,
          });
        }
      }
    }
    let line: NativeTradeLineSceneLine | null = null;
    let right = 0;
    let width = 0;
    const collapsed = collapsedByOverflowId.get(overflow.id) ?? [];
    for (let collapsedIndex = 0; collapsedIndex < collapsed.length; collapsedIndex += 1) {
      // A collapsed TP/SL tag is sized and coloured from its order's tag.
      const entry = tagLinesByTagId.get(collapsed[collapsedIndex].ownerTagId ?? collapsed[collapsedIndex].id);
      if (!entry) continue;
      if (line === null) {
        line = entry.line;
        right = entry.right;
      }
      width = Math.max(width, entry.width);
    }
    // Only price-line trade tags (a liquidation) collapsed: borrow any trade line's tag geometry.
    if (line === null && scene.lines.length > 0) {
      line = scene.lines[0];
      width = held ? line.body.priceLabelWidth : line.priceTag.liveWidth;
      right = held ? line.body.priceLabelX + line.body.priceLabelWidth : line.priceTag.liveX + line.priceTag.liveWidth;
    }
    if (line === null) {
      right = config.frame.priceAxisRight - NATIVE_PRICE_AXIS_LANE_RIGHT_INSET;
      width = Math.max(0, right - config.frame.priceAxisLeft - NATIVE_PRICE_AXIS_LANE_LEFT_INSET);
    }
    const text = `+${overflow.overflowCount}`;
    const x = right - width;
    overflows.push({
      colors: line
        ? getNativeTradeLineTagColors(line)
        : {
            backgroundColor: DEFAULT_TRADE_LINE_LABEL_COLOR,
            borderColor: DEFAULT_TRADE_LINE_SEGMENT_BORDER_COLOR,
            textColor: DEFAULT_TRADE_LINE_FILLED_SEGMENT_LIGHT_TEXT_COLOR,
          },
      y: overflow.centerY - config.tradeAxisTagHeight / 2,
      tag: { x, width, text, textX: x + Math.max(0, (width - text.length * config.priceCharacterWidth) / 2) },
    });
  }
  return overflows;
}

/**
 * The dragged order's tag: pinned to the drag price and floor-clamped, out of the
 * de-overlap stack, but still not allowed into the time axis. It keeps the line's
 * own right edge so it lands where the in-place tag was.
 */
export function resolveNativeTradeLineDragTag(
  line: NativeTradeLineSceneLine,
  input: {
    config: NativeTradeLinePaintConfig;
    dragPrice: number;
    /** The widest the tag has been this drag: measured per frame it pumped as digits dropped. */
    draggedMaxWidth: number;
    sharedViewport: NativeViewportSharedValues;
  },
): NativeTradeLineDragTag {
  'worklet';
  const { config } = input;
  const text = formatNativeTradeLinePriceWorklet(input.dragPrice, config.pricePrecision);
  const { priceLabelX, priceLabelWidth } = line.body;
  const width = Math.max(priceLabelWidth, input.draggedMaxWidth, measureNativeTradeLineTagWidth(text, config));
  const x = priceLabelX + priceLabelWidth - width;
  const centerY = clampNativePriceAxisTagCenterY(
    sharedPriceToNativeY(input.dragPrice, input.sharedViewport, config.frame),
    config.tradeAxisTagHeight,
    config.frame.mainPane.top,
    getNativePriceAxisTagFloor(config.frame),
  );
  const y = centerY - config.tradeAxisTagHeight / 2;
  return {
    x,
    y,
    width,
    text,
    textX: x + Math.max(0, (width - text.length * config.priceCharacterWidth) / 2),
  };
}

function paintNativeTradeLineBox(
  canvas: SkCanvas,
  box: { x: number; width: number; backgroundColor: string; borderColor: string; corners: NativeTradeLineCornerStyle },
  height: number,
  opacity: number,
) {
  'worklet';
  const path = createNativeTradeLineBoxPath(box.x, 0, box.width, height, box.corners);
  canvas.drawPath(path, createNativeTradeLinePaint(box.backgroundColor, opacity, false));
  canvas.drawPath(path, createNativeTradeLinePaint(box.borderColor, opacity, true, 1));
}

/** The label body at y = 0: connector, segments, then buttons. */
export function paintNativeTradeLineBody(
  canvas: SkCanvas,
  line: NativeTradeLineSceneLine,
  fonts: NativeTradeLineFonts,
  tradeLabelHeight: number,
) {
  'worklet';
  const { opacity, connector, segments, buttons } = line.body;
  const textY = tradeLabelHeight / 2 + 4;
  if (connector) {
    canvas.drawLine(
      connector.x1,
      tradeLabelHeight / 2,
      connector.x2,
      tradeLabelHeight / 2,
      createNativeTradeLinePaint(connector.color, opacity, false, 1),
    );
  }
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index];
    paintNativeTradeLineBox(canvas, segment, tradeLabelHeight, opacity);
    if (segment.accentColor) {
      // Inset by half a stroke so the rail sits inside the segment's hairline.
      const rail = createNativeTradeLineBoxPath(
        segment.x + 0.5,
        0.5,
        TRADE_LINE_ACCENT_RAIL_WIDTH,
        Math.max(0, tradeLabelHeight - 1),
        index === 0 ? 'left' : 'none',
      );
      canvas.drawPath(rail, createNativeTradeLinePaint(segment.accentColor, opacity, false));
    }
    canvas.drawText(
      segment.displayText,
      segment.textX,
      textY,
      createNativeTradeLinePaint(segment.textColor, opacity, false),
      fonts.textFont,
    );
  }
  for (const button of buttons) {
    paintNativeTradeLineBox(canvas, button, tradeLabelHeight, opacity);
    if (button.iconText !== null) {
      canvas.drawText(
        button.iconText,
        button.textX,
        textY,
        createNativeTradeLinePaint(button.iconColor, opacity, false),
        fonts.smallFont,
      );
    }
    for (const stroke of button.iconLines) {
      canvas.drawLine(
        stroke.x1,
        stroke.y1,
        stroke.x2,
        stroke.y2,
        createNativeTradeLinePaint(button.iconColor, opacity, false, stroke.strokeWidth),
      );
    }
  }
}

/** A price-axis tag at y = 0: fill, hairline, then the price. */
export function paintNativeTradeLineTag(
  canvas: SkCanvas,
  tag: { x: number; width: number; text: string; textX: number },
  colors: { backgroundColor: string; borderColor: string; textColor: string },
  font: SkFont,
  config: NativeTradeLinePaintConfig,
  opacity: number,
) {
  'worklet';
  const rect = Skia.RRectXY(Skia.XYWHRect(tag.x, 0, tag.width, config.tradeAxisTagHeight), 2, 2);
  canvas.drawRRect(rect, createNativeTradeLinePaint(colors.backgroundColor, opacity, false));
  canvas.drawRRect(rect, createNativeTradeLinePaint(colors.borderColor, opacity, true, 1));
  canvas.drawText(
    tag.text,
    tag.textX,
    config.tradeAxisTagTextBaselineOffset,
    createNativeTradeLinePaint(colors.textColor, opacity, false),
    font,
  );
}

function recordNativeTradeLinePicture(paint: (canvas: SkCanvas) => void): SkPicture {
  'worklet';
  const recorder = Skia.PictureRecorder();
  try {
    paint(recorder.beginRecording());
    return recorder.finishRecordingAsPicture();
  } finally {
    recorder.dispose();
  }
}

/**
 * Records each line's label and tag. Runs when the scene changes, not per frame:
 * a pan only moves them. A held canvas draws the committed tag geometry; the live
 * one draws the tag grown to fit its text.
 */
export function recordNativeTradeLineAssets(
  scene: NativeTradeLineScene,
  fonts: NativeTradeLineFonts,
  config: NativeTradeLinePaintConfig,
  held: boolean,
): NativeTradeLineAssets {
  'worklet';
  return {
    scene,
    lines: scene.lines.map((line) => {
      const { body, priceTag } = line;
      const stroke = createNativeTradeLinePaint(body.lineColor, body.opacity, true, body.lineStrokeWidth);
      if (body.dash) stroke.setPathEffect(Skia.PathEffect.MakeDash(body.dash, 0));
      const tag = held
        ? { x: body.priceLabelX, width: body.priceLabelWidth, text: line.priceLabelText, textX: priceTag.heldTextX }
        : { x: priceTag.liveX, width: priceTag.liveWidth, text: line.priceLabelText, textX: priceTag.liveTextX };
      return {
        body: recordNativeTradeLinePicture((canvas) =>
          paintNativeTradeLineBody(canvas, line, fonts, config.tradeLabelHeight),
        ),
        tag: recordNativeTradeLinePicture((canvas) =>
          paintNativeTradeLineTag(canvas, tag, getNativeTradeLineTagColors(line), fonts.axisFont, config, body.opacity),
        ),
        stroke,
      };
    }),
  };
}

function drawNativeTradeLinePictureAt(canvas: SkCanvas, picture: SkPicture, y: number) {
  'worklet';
  canvas.save();
  canvas.translate(0, y);
  canvas.drawPicture(picture);
  canvas.restore();
}

/**
 * Every trade line in scene order - line, label, tag per line - then the "+N" tags,
 * then the dragged order's floating tag above them all.
 */
export function paintNativeTradeLines(
  canvas: SkCanvas,
  assets: NativeTradeLineAssets,
  placements: readonly NativeTradeLinePlacement[],
  dragTag: { line: NativeTradeLineSceneLine; tag: NativeTradeLineDragTag } | null,
  fonts: NativeTradeLineFonts,
  config: NativeTradeLinePaintConfig,
  overflows: readonly NativeTradeAxisTagOverflow[] = [],
) {
  'worklet';
  const { lines } = assets.scene;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const placement = placements[index];
    const recorded = assets.lines[index];
    if (!placement.visible) continue;
    const { body } = line;
    if (body.leftLineEndX > body.leftLineStartX) {
      canvas.drawLine(body.leftLineStartX, placement.lineY, body.leftLineEndX, placement.lineY, recorded.stroke);
    }
    if (body.rightLineEndX > body.rightLineStartX) {
      canvas.drawLine(body.rightLineStartX, placement.lineY, placement.rightLineEndX, placement.lineY, recorded.stroke);
    }
    drawNativeTradeLinePictureAt(canvas, recorded.body, placement.labelY);
    if (placement.tagVisible) drawNativeTradeLinePictureAt(canvas, recorded.tag, placement.tagY);
  }
  for (const overflow of overflows) {
    canvas.save();
    canvas.translate(0, overflow.y);
    paintNativeTradeLineTag(canvas, overflow.tag, overflow.colors, fonts.axisFont, config, 1);
    canvas.restore();
  }
  if (dragTag) {
    canvas.save();
    canvas.translate(0, dragTag.tag.y);
    paintNativeTradeLineTag(canvas, dragTag.tag, getNativeTradeLineTagColors(dragTag.line), fonts.axisFont, config, 1);
    canvas.restore();
  }
}

export function findNativeTradeLineDragTarget(
  scene: NativeTradeLineScene,
  dragObjectId: string,
): NativeTradeLineSceneLine | null {
  'worklet';
  if (dragObjectId === '') return null;
  for (const line of scene.lines) {
    if (isNativeTradeLineDragged(line, dragObjectId)) return line;
  }
  return null;
}
