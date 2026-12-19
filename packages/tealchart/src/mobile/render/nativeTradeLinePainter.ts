import type { SkCanvas, SkFont, SkPaint, SkPicture } from '@shopify/react-native-skia';
import type { TradeLineEdge } from '../../utils/tradeLineEdgeMarker';
import type { NativeTradeLabelLayout } from '../interaction/nativeTradeLineHitTest';
import type { NativeResolvedPriceAxisTag } from '../utils/priceAxisTagLayout';
import type { NativeTradeLineCornerStyle } from '../utils/tradeLineLayout';
import type { NativeChartFrame } from './nativeChartFrame';
import type { NativeViewportSharedValues } from './nativeSharedViewport';
import type { NativeTradeLineScene, NativeTradeLineSceneBody, NativeTradeLineSceneLine } from './nativeTradeLineScene';

import { Skia } from '@shopify/react-native-skia';

import {
  DEFAULT_TRADE_LINE_FILLED_SEGMENT_LIGHT_TEXT_COLOR,
  DEFAULT_TRADE_LINE_LABEL_COLOR,
  DEFAULT_TRADE_LINE_SEGMENT_BORDER_COLOR,
  TRADE_LINE_ACCENT_RAIL_WIDTH,
} from '../../constants';
import {
  resolveTradeLineEdge,
  TRADE_LINE_EDGE_MARKER_HEIGHT,
  TRADE_LINE_EDGE_MARKER_INSET,
  TRADE_LINE_EDGE_MARKER_RADIUS,
  tradeLineEdgeMarkerArrow,
  tradeLineEdgeMarkerTextX,
  tradeLineEdgeMarkerTop,
} from '../../utils/tradeLineEdgeMarker';
import { nativeTradeLinePriceToY } from '../interaction/nativeTradeLineHitTest';
import { NATIVE_PRICE_AXIS_LANE_LEFT_INSET, NATIVE_PRICE_AXIS_LANE_RIGHT_INSET } from '../utils/nativePriceAxisLane';
import { clampNativePriceAxisTagCenterY } from '../utils/priceAxisTagLayout';
import { NATIVE_TRADE_LINE_PRICE_LABEL_PADDING_X } from '../utils/tradeLineLayout';
import { formatNativeTradeLinePriceWorklet } from './nativePriceFormat';
import {
  getNativePriceAxisTagFloor,
  isNativeMainPaneVisible,
  isNativeYInMainPane,
  sharedPriceToNativeY,
} from './nativeSharedViewport';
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
  /** The plot edge an off-range line's marker sits at (TEAL-632), or null for none. */
  edge: TradeLineEdge | null;
  /** The line's unclamped y: markers at one edge stack nearest-price first. */
  rawY: number;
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

/** What a line's art was recorded from. A later line whose values match reuses that art (TEAL-909). */
export interface NativeTradeLineArtSource {
  body: NativeTradeLineSceneBody;
  tag: { x: number; width: number; text: string; textX: number };
  tradeLabelHeight: number;
  tradeAxisTagHeight: number;
  tradeAxisTagTextBaselineOffset: number;
  priceAxisLeft: number;
}

export interface NativeTradeLineRecordedLine {
  body: SkPicture;
  tag: SkPicture;
  stroke: SkPaint;
  /** The edge marker at y = 0, its arrow pointing up or down; null when the line has none. */
  edgeMarker: { above: SkPicture; below: SkPicture } | null;
  source: NativeTradeLineArtSource;
}

/** A line's label and tag recorded once per scene, then only translated each frame. */
export interface NativeTradeLineAssets {
  scene: NativeTradeLineScene;
  lines: NativeTradeLineRecordedLine[];
}

/**
 * The art last recorded for each tag id on this runtime, for one set of fonts. A scene write or a
 * new chart records only the lines whose art changed: a price move re-records its tag alone, and a
 * neighbour's change nothing (TEAL-909). Two generations of at most
 * NATIVE_TRADE_LINE_ART_GENERATION_SIZE lines each bound it; a line unseen for a generation goes.
 */
export interface NativeTradeLineArtCache {
  fontsKey: string;
  recent: Map<string, NativeTradeLineRecordedLine>;
  older: Map<string, NativeTradeLineRecordedLine>;
}

export const NATIVE_TRADE_LINE_ART_GENERATION_SIZE = 512;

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

/** Only a line that asked for a marker, is off a visible main pane and is not being dragged has one. */
function resolveNativeTradeLineEdge(
  line: NativeTradeLineSceneLine,
  rawY: number,
  dragged: boolean,
  frame: NativeChartFrame,
): TradeLineEdge | null {
  'worklet';
  if (dragged || line.body.edgeMarker === null || !isNativeMainPaneVisible(frame)) return null;
  return resolveTradeLineEdge(rawY, frame.mainPane.top, frame.mainPane.bottom);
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
    edge: resolveNativeTradeLineEdge(line, rawY, dragged, config.frame),
    rawY,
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
    edge: resolveNativeTradeLineEdge(line, rawY, isNativeTradeLineDragged(line, input.dragObjectId), config.frame),
    rawY,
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

/** An edge marker at y = 0, right-aligned to the plot: box, arrow toward the price, text. */
export function paintNativeTradeLineEdgeMarker(
  canvas: SkCanvas,
  marker: NonNullable<NativeTradeLineSceneLine['body']['edgeMarker']>,
  edge: TradeLineEdge,
  font: SkFont,
  config: NativeTradeLinePaintConfig,
  opacity: number,
) {
  'worklet';
  const x = config.frame.priceAxisLeft - TRADE_LINE_EDGE_MARKER_INSET - marker.width;
  const rect = Skia.RRectXY(
    Skia.XYWHRect(x, 0, marker.width, TRADE_LINE_EDGE_MARKER_HEIGHT),
    TRADE_LINE_EDGE_MARKER_RADIUS,
    TRADE_LINE_EDGE_MARKER_RADIUS,
  );
  canvas.drawRRect(rect, createNativeTradeLinePaint(marker.backgroundColor, opacity, false));
  canvas.drawRRect(rect, createNativeTradeLinePaint(marker.borderColor, opacity, true, 1));
  const [x1, y1, x2, y2, x3, y3] = tradeLineEdgeMarkerArrow(edge, x, 0);
  const arrow = Skia.Path.Make();
  arrow.moveTo(x1, y1);
  arrow.lineTo(x2, y2);
  arrow.lineTo(x3, y3);
  arrow.close();
  canvas.drawPath(arrow, createNativeTradeLinePaint(marker.borderColor, opacity, false));
  canvas.drawText(
    marker.text,
    tradeLineEdgeMarkerTextX(x),
    TRADE_LINE_EDGE_MARKER_HEIGHT / 2 + 4,
    createNativeTradeLinePaint(marker.textColor, opacity, false),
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
 * Plain scene data (primitives, arrays, plain objects) compared by value. Iterative: a serialized
 * worklet cannot call itself, since its closure is captured before it exists.
 */
export function isSameNativeTradeLineArtValue(a: unknown, b: unknown): boolean {
  'worklet';
  const left: unknown[] = [a];
  const right: unknown[] = [b];
  while (left.length > 0) {
    const x = left.pop();
    const y = right.pop();
    if (x === y) continue;
    if (typeof x !== 'object' || typeof y !== 'object' || x === null || y === null) return false;
    if (Array.isArray(x) || Array.isArray(y)) {
      if (!Array.isArray(x) || !Array.isArray(y) || x.length !== y.length) return false;
      for (let index = 0; index < x.length; index += 1) {
        left.push(x[index]);
        right.push(y[index]);
      }
      continue;
    }
    const xFields = x as Record<string, unknown>;
    const yFields = y as Record<string, unknown>;
    let keys = 0;
    for (const key in xFields) {
      if (!(key in yFields)) return false;
      left.push(xFields[key]);
      right.push(yFields[key]);
      keys += 1;
    }
    for (const _key in yFields) keys -= 1;
    if (keys !== 0) return false;
  }
  return true;
}

/** This runtime's art cache for `fontsKey`: a different set of fonts starts it afresh. */
export function getNativeTradeLineArtCache(fontsKey: string): NativeTradeLineArtCache {
  'worklet';
  const runtime = globalThis as { __tealchartNativeTradeLineArt?: NativeTradeLineArtCache };
  const cache = runtime.__tealchartNativeTradeLineArt;
  if (cache && cache.fontsKey === fontsKey) return cache;
  const fresh: NativeTradeLineArtCache = { fontsKey, recent: new Map(), older: new Map() };
  runtime.__tealchartNativeTradeLineArt = fresh;
  return fresh;
}

function readNativeTradeLineArt(
  cache: NativeTradeLineArtCache,
  tagId: string,
): NativeTradeLineRecordedLine | undefined {
  'worklet';
  return cache.recent.get(tagId) ?? cache.older.get(tagId);
}

function storeNativeTradeLineArt(cache: NativeTradeLineArtCache, tagId: string, line: NativeTradeLineRecordedLine) {
  'worklet';
  if (!cache.recent.has(tagId) && cache.recent.size >= NATIVE_TRADE_LINE_ART_GENERATION_SIZE) {
    cache.older = cache.recent;
    cache.recent = new Map();
  }
  cache.recent.set(tagId, line);
}

function recordNativeTradeLine(
  line: NativeTradeLineSceneLine,
  fonts: NativeTradeLineFonts,
  config: NativeTradeLinePaintConfig,
  held: boolean,
  previous: NativeTradeLineRecordedLine | undefined,
): NativeTradeLineRecordedLine {
  'worklet';
  const { body, priceTag } = line;
  const tag = held
    ? { x: body.priceLabelX, width: body.priceLabelWidth, text: line.priceLabelText, textX: priceTag.heldTextX }
    : { x: priceTag.liveX, width: priceTag.liveWidth, text: line.priceLabelText, textX: priceTag.liveTextX };
  const source: NativeTradeLineArtSource = {
    body,
    tag,
    tradeLabelHeight: config.tradeLabelHeight,
    tradeAxisTagHeight: config.tradeAxisTagHeight,
    tradeAxisTagTextBaselineOffset: config.tradeAxisTagTextBaselineOffset,
    priceAxisLeft: config.frame.priceAxisLeft,
  };
  const was = previous?.source;
  const sameOpacity = was !== undefined && was.body.opacity === body.opacity;
  const sameBody =
    sameOpacity &&
    was.tradeLabelHeight === source.tradeLabelHeight &&
    isSameNativeTradeLineArtValue(was.body.connector, body.connector) &&
    isSameNativeTradeLineArtValue(was.body.segments, body.segments) &&
    isSameNativeTradeLineArtValue(was.body.buttons, body.buttons);
  const sameStroke =
    sameOpacity &&
    was.body.lineColor === body.lineColor &&
    was.body.lineStrokeWidth === body.lineStrokeWidth &&
    isSameNativeTradeLineArtValue(was.body.dash, body.dash);
  const sameTag =
    sameOpacity &&
    was.tradeAxisTagHeight === source.tradeAxisTagHeight &&
    was.tradeAxisTagTextBaselineOffset === source.tradeAxisTagTextBaselineOffset &&
    was.body.tagBackgroundColor === body.tagBackgroundColor &&
    was.body.tagBorderColor === body.tagBorderColor &&
    was.body.tagTextColor === body.tagTextColor &&
    isSameNativeTradeLineArtValue(was.tag, tag);
  const sameEdgeMarker =
    sameOpacity &&
    was.priceAxisLeft === source.priceAxisLeft &&
    isSameNativeTradeLineArtValue(was.body.edgeMarker, body.edgeMarker);
  if (previous && sameBody && sameStroke && sameTag && sameEdgeMarker) return previous;

  let stroke: SkPaint;
  if (previous && sameStroke) {
    stroke = previous.stroke;
  } else {
    stroke = createNativeTradeLinePaint(body.lineColor, body.opacity, true, body.lineStrokeWidth);
    if (body.dash) stroke.setPathEffect(Skia.PathEffect.MakeDash(body.dash, 0));
  }
  return {
    body:
      previous && sameBody
        ? previous.body
        : recordNativeTradeLinePicture((canvas) =>
            paintNativeTradeLineBody(canvas, line, fonts, config.tradeLabelHeight),
          ),
    tag:
      previous && sameTag
        ? previous.tag
        : recordNativeTradeLinePicture((canvas) =>
            paintNativeTradeLineTag(
              canvas,
              tag,
              getNativeTradeLineTagColors(line),
              fonts.axisFont,
              config,
              body.opacity,
            ),
          ),
    stroke,
    edgeMarker:
      previous && sameEdgeMarker
        ? previous.edgeMarker
        : body.edgeMarker
          ? {
              above: recordNativeTradeLinePicture((canvas) =>
                paintNativeTradeLineEdgeMarker(canvas, body.edgeMarker!, 'above', fonts.textFont, config, body.opacity),
              ),
              below: recordNativeTradeLinePicture((canvas) =>
                paintNativeTradeLineEdgeMarker(canvas, body.edgeMarker!, 'below', fonts.textFont, config, body.opacity),
              ),
            }
          : null,
    source,
  };
}

/**
 * Records each line's label and tag. Runs when the scene changes, not per frame:
 * a pan only moves them. A held canvas draws the committed tag geometry; the live
 * one draws the tag grown to fit its text. With a cache, a line reuses whatever
 * art it last recorded that its values still match.
 */
export function recordNativeTradeLineAssets(
  scene: NativeTradeLineScene,
  fonts: NativeTradeLineFonts,
  config: NativeTradeLinePaintConfig,
  held: boolean,
  cache: NativeTradeLineArtCache | null = null,
): NativeTradeLineAssets {
  'worklet';
  return {
    scene,
    lines: scene.lines.map((line) => {
      if (!cache) return recordNativeTradeLine(line, fonts, config, held, undefined);
      const recorded = recordNativeTradeLine(line, fonts, config, held, readNativeTradeLineArt(cache, line.tagId));
      storeNativeTradeLineArt(cache, line.tagId, recorded);
      return recorded;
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

/** Off-range lines' markers, stacked at each edge nearest-price first, as web stacks them. */
function paintNativeTradeLineEdgeMarkers(
  canvas: SkCanvas,
  assets: NativeTradeLineAssets,
  placements: readonly NativeTradeLinePlacement[],
  config: NativeTradeLinePaintConfig,
) {
  'worklet';
  const above: number[] = [];
  const below: number[] = [];
  for (let index = 0; index < placements.length; index += 1) {
    const { edge } = placements[index];
    if (edge === null || assets.lines[index].edgeMarker === null) continue;
    if (edge === 'above') above.push(index);
    else below.push(index);
  }
  if (above.length === 0 && below.length === 0) return;
  above.sort((a, b) => placements[b].rawY - placements[a].rawY);
  below.sort((a, b) => placements[a].rawY - placements[b].rawY);
  const { top, bottom } = config.frame.mainPane;
  for (let slot = 0; slot < above.length; slot += 1) {
    const marker = assets.lines[above[slot]].edgeMarker!;
    drawNativeTradeLinePictureAt(canvas, marker.above, tradeLineEdgeMarkerTop('above', slot, top, bottom));
  }
  for (let slot = 0; slot < below.length; slot += 1) {
    const marker = assets.lines[below[slot]].edgeMarker!;
    drawNativeTradeLinePictureAt(canvas, marker.below, tradeLineEdgeMarkerTop('below', slot, top, bottom));
  }
}

/**
 * The off-range edge markers, then every trade line in scene order - line, label, tag per line - then the "+N" tags,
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
  // Beneath every line, as web draws them on the canvas under its labels: a marker never covers a
  // label's buttons, whose taps the hit tests still give to the label (TEAL-632).
  paintNativeTradeLineEdgeMarkers(canvas, assets, placements, config);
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
