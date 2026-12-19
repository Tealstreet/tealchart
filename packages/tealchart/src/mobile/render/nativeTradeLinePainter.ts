import type { SkCanvas, SkFont, SkPaint, SkPicture } from '@shopify/react-native-skia';
import type { NativeTradeLabelLayout } from '../interaction/nativeTradeLineHitTest';
import type { NativeResolvedPriceAxisTag } from '../utils/priceAxisTagLayout';
import type { NativeTradeLineCornerStyle } from '../utils/tradeLineLayout';
import type { NativeChartFrame } from './nativeChartFrame';
import type { NativeViewportSharedValues } from './nativeSharedViewport';
import type { NativeTradeLineScene, NativeTradeLineSceneLine } from './nativeTradeLineScene';

import { Skia } from '@shopify/react-native-skia';

import { TRADE_LINE_ACCENT_RAIL_WIDTH } from '../../constants';
import { nativeTradeLinePriceToY } from '../interaction/nativeTradeLineHitTest';
import {
  clampNativePriceAxisTagCenterY,
  findNativeResolvedPriceAxisTagCenterY,
  isNativeResolvedPriceAxisTagShown,
  NATIVE_TRADE_TAG_OVERFLOW_ID,
} from '../utils/priceAxisTagLayout';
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
  /** A dragged line's tag is drawn by the floating drag tag instead. */
  tagVisible: boolean;
  rightLineEndX: number;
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
    resolvedPriceAxisTags: readonly NativeResolvedPriceAxisTag[];
    sharedViewport: NativeViewportSharedValues;
  },
): NativeTradeLinePlacement {
  'worklet';
  const { config } = input;
  const dragged = isNativeTradeLineDragged(line, input.dragObjectId);
  const rawY = sharedPriceToNativeY(dragged ? input.dragPrice : line.price, input.sharedViewport, config.frame);
  const lineY = clampNativeTradeLineY(rawY, config.frame);
  const tagCenterY = findNativeResolvedPriceAxisTagCenterY(input.resolvedPriceAxisTags, line.tagId, lineY);
  const tagX = dragged
    ? line.priceLabelX +
      line.priceLabelWidth -
      Math.max(
        line.priceLabelWidth,
        measureNativeTradeLineTagWidth(
          formatNativeTradeLinePriceWorklet(input.dragPrice, config.pricePrecision),
          config,
        ),
      )
    : line.liveTagX;
  return {
    visible: isNativeYInMainPane(rawY, config.frame),
    lineY,
    // The label sits on its own line, never de-overlapped; only the tag moves (TEAL-272).
    labelY: lineY - config.tradeLabelHeight / 2,
    tagY: tagCenterY - config.tradeAxisTagHeight / 2,
    // A tag collapsed into the "+N" tag is not drawn.
    tagVisible: !dragged && isNativeResolvedPriceAxisTagShown(input.resolvedPriceAxisTags, line.tagId),
    rightLineEndX: Math.min(line.rightLineEndX, tagX - 2),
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
    heldTradeLabelLayout: NativeTradeLabelLayout;
    sharedViewport: NativeViewportSharedValues;
  },
): NativeTradeLinePlacement {
  'worklet';
  const { config } = input;
  const layout = input.heldTradeLabelLayout;
  const rawY = nativeTradeLinePriceToY(line.price, layout.staticPriceScale, input.sharedViewport, config.frame);
  const lineY = clampNativeTradeLineY(rawY, config.frame);
  return {
    visible: isNativeYInMainPane(rawY, config.frame),
    lineY,
    labelY: lineY - config.tradeLabelHeight / 2,
    tagY: findNativeResolvedPriceAxisTagCenterY(layout.axisTags, line.tagId, lineY) - config.tradeAxisTagHeight / 2,
    // A drag can be in flight while a data load holds the canvas.
    tagVisible:
      !isNativeTradeLineDragged(line, input.dragObjectId) &&
      isNativeResolvedPriceAxisTagShown(layout.axisTags, line.tagId),
    rightLineEndX: line.rightLineEndX,
  };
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
  const width = Math.max(line.priceLabelWidth, input.draggedMaxWidth, measureNativeTradeLineTagWidth(text, config));
  const x = line.priceLabelX + line.priceLabelWidth - width;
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
  const { opacity } = line;
  const textY = tradeLabelHeight / 2 + 4;
  if (line.connector) {
    const { connector } = line;
    canvas.drawLine(
      connector.x1,
      tradeLabelHeight / 2,
      connector.x2,
      tradeLabelHeight / 2,
      createNativeTradeLinePaint(connector.color, opacity, false, 1),
    );
  }
  for (let index = 0; index < line.segments.length; index += 1) {
    const segment = line.segments[index];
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
  for (const button of line.buttons) {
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

const NATIVE_TRADE_TAG_OVERFLOW_COLORS = { backgroundColor: '#2a2e39', borderColor: '#787b86', textColor: '#d1d4dc' };

function getNativeTradeLineTagColors(line: NativeTradeLineSceneLine) {
  'worklet';
  return { backgroundColor: line.tagBackgroundColor, borderColor: line.tagBorderColor, textColor: line.tagTextColor };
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
      const stroke = createNativeTradeLinePaint(line.lineColor, line.opacity, true, line.lineStrokeWidth);
      if (line.dash) stroke.setPathEffect(Skia.PathEffect.MakeDash(line.dash, 0));
      const tag = held
        ? { x: line.priceLabelX, width: line.priceLabelWidth, text: line.priceLabelText, textX: line.priceLabelTextX }
        : { x: line.liveTagX, width: line.liveTagWidth, text: line.priceLabelText, textX: line.liveTagTextX };
      return {
        body: recordNativeTradeLinePicture((canvas) =>
          paintNativeTradeLineBody(canvas, line, fonts, config.tradeLabelHeight),
        ),
        tag: recordNativeTradeLinePicture((canvas) =>
          paintNativeTradeLineTag(canvas, tag, getNativeTradeLineTagColors(line), fonts.axisFont, config, line.opacity),
        ),
        stroke,
      };
    }),
  };
}

/** The "+N" tag in a resolved stack, as its top and the number of trade tags it stands for. */
export function findNativeTradeTagOverflow(
  tags: readonly NativeResolvedPriceAxisTag[],
): { y: number; height: number; count: number } | null {
  'worklet';
  for (let index = 0; index < tags.length; index += 1) {
    const tag = tags[index];
    if (tag.id !== NATIVE_TRADE_TAG_OVERFLOW_ID || !tag.overflowIds || tag.overflowIds.length === 0) continue;
    return { y: tag.centerY - tag.height / 2, height: tag.height, count: tag.overflowIds.length };
  }
  return null;
}

function drawNativeTradeLinePictureAt(canvas: SkCanvas, picture: SkPicture, y: number) {
  'worklet';
  canvas.save();
  canvas.translate(0, y);
  canvas.drawPicture(picture);
  canvas.restore();
}

/**
 * Every trade line in scene order - line, label, tag per line - then the dragged
 * order's floating tag above them all.
 */
export function paintNativeTradeLines(
  canvas: SkCanvas,
  assets: NativeTradeLineAssets,
  placements: readonly NativeTradeLinePlacement[],
  dragTag: { line: NativeTradeLineSceneLine; tag: NativeTradeLineDragTag } | null,
  fonts: NativeTradeLineFonts,
  config: NativeTradeLinePaintConfig,
  overflow: { y: number; height: number; count: number } | null = null,
) {
  'worklet';
  const { lines } = assets.scene;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const placement = placements[index];
    const recorded = assets.lines[index];
    if (!placement.visible) continue;
    if (line.leftLineEndX > line.leftLineStartX) {
      canvas.drawLine(line.leftLineStartX, placement.lineY, line.leftLineEndX, placement.lineY, recorded.stroke);
    }
    if (line.rightLineEndX > line.rightLineStartX) {
      canvas.drawLine(line.rightLineStartX, placement.lineY, placement.rightLineEndX, placement.lineY, recorded.stroke);
    }
    drawNativeTradeLinePictureAt(canvas, recorded.body, placement.labelY);
    if (placement.tagVisible) drawNativeTradeLinePictureAt(canvas, recorded.tag, placement.tagY);
  }
  // The trade tags the axis cannot hold, as one "+N" tag at its edge; its tap lists them (TEAL-272).
  if (overflow && lines.length > 0) {
    let x = lines[0].priceLabelX;
    let right = lines[0].priceLabelX + lines[0].priceLabelWidth;
    for (const line of lines) {
      x = Math.min(x, line.priceLabelX);
      right = Math.max(right, line.priceLabelX + line.priceLabelWidth);
    }
    const text = `+${overflow.count}`;
    const width = right - x;
    canvas.save();
    canvas.translate(0, overflow.y);
    paintNativeTradeLineTag(
      canvas,
      { x, width, text, textX: x + Math.max(0, (width - text.length * config.priceCharacterWidth) / 2) },
      NATIVE_TRADE_TAG_OVERFLOW_COLORS,
      fonts.axisFont,
      config,
      1,
    );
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
