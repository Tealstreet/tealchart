import type { OrderLineRenderData, PositionLineRenderData } from '../../types';
import type { NativeTradeLineButtonIconLine } from '../utils/tradeLineButtonIconLayout';
import type {
  NativeTradeLineBracketConnector,
  NativeTradeLineCornerStyle,
  NativeTradeLineGeometry,
  NativeTradeLineObjectType,
} from '../utils/tradeLineLayout';

import { resolvePriceAxisTagStyle } from '../../utils/priceAxisTagStyle';
import { isTradeLineSubmitIcon } from '../../utils/tradeLineButtonIcon';
import { getNativeTradeLineTagId } from '../utils/priceAxisTagSources';
import {
  createNativeCheckButtonIconLines,
  createNativeCloseButtonIconLines,
  createNativeReverseButtonIconLines,
} from '../utils/tradeLineButtonIconLayout';
import { NATIVE_TRADE_LINE_PRICE_LABEL_PADDING_X, nativeTradeLineDashArray } from '../utils/tradeLineLayout';

export interface NativeTradeLineSceneSegment {
  x: number;
  width: number;
  textX: number;
  displayText: string;
  backgroundColor: string;
  borderColor: string;
  textColor: string;
  accentColor: string | null;
  corners: NativeTradeLineCornerStyle;
}

export interface NativeTradeLineSceneButton {
  x: number;
  width: number;
  backgroundColor: string;
  borderColor: string;
  iconColor: string;
  corners: NativeTradeLineCornerStyle;
  /** Submit, close, cancel and reverse draw strokes; every other button draws `iconText`. */
  iconLines: NativeTradeLineButtonIconLine[];
  iconText: string | null;
  textX: number;
}

/**
 * What a trading line draws that a move of its price leaves alone: its stroke, label, tag colours
 * and layout. A line split this way keeps this object's identity while it only moves, so Worklets,
 * which serializes by identity, sends the line's price and text again and not this (TEAL-388).
 */
export interface NativeTradeLineSceneBody {
  /** An awaiting-callback line draws at 0.55. */
  opacity: number;
  lineColor: string;
  lineStrokeWidth: number;
  dash: number[] | null;
  leftLineStartX: number;
  leftLineEndX: number;
  rightLineStartX: number;
  rightLineEndX: number;
  priceLabelX: number;
  priceLabelWidth: number;
  tagBackgroundColor: string;
  tagBorderColor: string;
  tagTextColor: string;
  connector: NativeTradeLineBracketConnector | null;
  segments: NativeTradeLineSceneSegment[];
  buttons: NativeTradeLineSceneButton[];
  /** Drawn at the plot edge while the line is off it (TEAL-632); null when the host asked for none. */
  edgeMarker: NativeTradeLineSceneEdgeMarker | null;
}

export interface NativeTradeLineSceneEdgeMarker {
  text: string;
  width: number;
  backgroundColor: string;
  borderColor: string;
  textColor: string;
}

/** Where the price text sits in its tag: it changes only when the text's length does. */
export interface NativeTradeLineScenePriceTag {
  /** The held (committed) tag's text x, inside `priceLabelX`/`priceLabelWidth`. */
  heldTextX: number;
  /** The tag the live branch draws: grown to fit its text, right-aligned with the lane. */
  liveX: number;
  liveWidth: number;
  liveTextX: number;
}

/**
 * Everything the trade-line painter draws for one line, as plain data. The
 * canvas reads the whole set through one shared value, so a line change is a
 * shared-value write rather than a React commit that re-records the chart
 * (TEAL-279).
 */
export interface NativeTradeLineSceneLine {
  objectType: NativeTradeLineObjectType;
  objectId: string;
  tagId: string;
  price: number;
  priceLabelText: string;
  priceTag: NativeTradeLineScenePriceTag;
  body: NativeTradeLineSceneBody;
}

export interface NativeTradeLineScene {
  lines: NativeTradeLineSceneLine[];
}

export const EMPTY_NATIVE_TRADE_LINE_SCENE: NativeTradeLineScene = { lines: [] };

function toSceneButton(
  button: NativeTradeLineGeometry['buttons'][number],
  tradeLabelHeight: number,
): NativeTradeLineSceneButton {
  const box = { x: button.x, y: 0, width: button.width, height: tradeLabelHeight };
  const iconLines =
    button.type === 'reverse'
      ? createNativeReverseButtonIconLines(box)
      : button.type === 'close' || button.type === 'cancel'
        ? isTradeLineSubmitIcon(button.icon)
          ? createNativeCheckButtonIconLines(box)
          : createNativeCloseButtonIconLines(box)
        : [];
  return {
    x: button.x,
    width: button.width,
    backgroundColor: button.backgroundColor,
    borderColor: button.borderColor,
    iconColor: button.iconColor,
    corners: button.corners,
    iconLines,
    iconText: iconLines.length > 0 ? null : button.displayIcon,
    textX: button.textX,
  };
}

function toSceneLine(
  geometry: NativeTradeLineGeometry,
  line: OrderLineRenderData | PositionLineRenderData,
  priceCharacterWidth: number,
  tradeLabelHeight: number,
): NativeTradeLineSceneLine {
  const dash = nativeTradeLineDashArray(line.lineStyle);
  // A trading line's tag fills with its own colour, the same rule web applies.
  const tagStyle = resolvePriceAxisTagStyle({
    type: 'order',
    label: { backgroundColor: line.bodyBackgroundColor, textColor: line.bodyTextColor },
    color: line.lineColor,
  });
  const priceTextWidth = geometry.priceLabelText.length * priceCharacterWidth;
  const liveTagWidth = Math.max(
    geometry.priceLabelWidth,
    Math.ceil(priceTextWidth) + NATIVE_TRADE_LINE_PRICE_LABEL_PADDING_X * 2,
  );
  const liveTagX = geometry.priceLabelX + geometry.priceLabelWidth - liveTagWidth;
  return {
    objectType: geometry.objectType,
    objectId: geometry.objectId,
    tagId: getNativeTradeLineTagId(geometry.objectType, geometry.objectId),
    price: line.price,
    priceLabelText: geometry.priceLabelText,
    priceTag: {
      heldTextX: geometry.priceLabelTextX,
      liveX: liveTagX,
      liveWidth: liveTagWidth,
      liveTextX: liveTagX + Math.max(0, (liveTagWidth - priceTextWidth) / 2),
    },
    body: {
      opacity: line.actionState?.isAwaitingCallback ? 0.55 : 1,
      lineColor: line.lineColor,
      lineStrokeWidth: Math.max(1, line.lineWidth),
      dash: dash ? [...dash] : null,
      leftLineStartX: geometry.leftLineStartX,
      leftLineEndX: geometry.leftLineEndX,
      rightLineStartX: geometry.rightLineStartX,
      rightLineEndX: geometry.rightLineEndX,
      priceLabelX: geometry.priceLabelX,
      priceLabelWidth: geometry.priceLabelWidth,
      tagBackgroundColor: tagStyle.backgroundColor,
      tagBorderColor: tagStyle.borderColor,
      tagTextColor: tagStyle.textColor,
      connector: geometry.bracketConnector ? { ...geometry.bracketConnector } : null,
      segments: geometry.segments.map((segment) => ({
        x: segment.x,
        width: segment.width,
        textX: segment.textX,
        displayText: segment.displayText,
        backgroundColor: segment.backgroundColor,
        borderColor: segment.borderColor,
        textColor: segment.textColor,
        accentColor: segment.accentColor ?? null,
        corners: segment.corners,
      })),
      buttons: geometry.buttons.map((button) => toSceneButton(button, tradeLabelHeight)),
      edgeMarker: geometry.edgeMarker
        ? {
            text: geometry.edgeMarker.text,
            width: geometry.edgeMarker.width,
            backgroundColor: line.bodyBackgroundColor,
            borderColor: line.lineColor,
            textColor: line.bodyTextColor,
          }
        : null,
    },
  };
}

/**
 * The scene line last built for a geometry. Geometry and render data keep their identity until
 * their line changes, so an unchanged line reuses its scene line, which Worklets has already
 * serialized and `shareEqualStructure` passes over at the identity check (TEAL-453).
 */
const sceneLineByGeometry = new WeakMap<
  NativeTradeLineGeometry,
  {
    line: OrderLineRenderData | PositionLineRenderData;
    priceCharacterWidth: number;
    tradeLabelHeight: number;
    sceneLine: NativeTradeLineSceneLine;
  }
>();

function sceneLineFor(
  geometry: NativeTradeLineGeometry,
  line: OrderLineRenderData | PositionLineRenderData,
  priceCharacterWidth: number,
  tradeLabelHeight: number,
): NativeTradeLineSceneLine {
  const cached = sceneLineByGeometry.get(geometry);
  if (
    cached &&
    cached.line === line &&
    cached.priceCharacterWidth === priceCharacterWidth &&
    cached.tradeLabelHeight === tradeLabelHeight
  ) {
    return cached.sceneLine;
  }
  const sceneLine = toSceneLine(geometry, line, priceCharacterWidth, tradeLabelHeight);
  sceneLineByGeometry.set(geometry, { line, priceCharacterWidth, tradeLabelHeight, sceneLine });
  return sceneLine;
}

function firstById<T>(lines: readonly T[], getId: (line: T) => string): Map<string, T> {
  const byId = new Map<string, T>();
  for (const line of lines) {
    const id = getId(line);
    if (!byId.has(id)) byId.set(id, line);
  }
  return byId;
}

/** Lines are drawn in geometry order, which carries the selection promotion. */
export function buildNativeTradeLineScene({
  geometries,
  getOrderObjectId,
  getPositionObjectId,
  orderLines,
  positionLines,
  priceCharacterWidth,
  tradeLabelHeight,
}: {
  geometries: readonly NativeTradeLineGeometry[];
  getOrderObjectId: (line: OrderLineRenderData) => string;
  getPositionObjectId: (line: PositionLineRenderData) => string;
  orderLines: readonly OrderLineRenderData[];
  positionLines: readonly PositionLineRenderData[];
  priceCharacterWidth: number;
  tradeLabelHeight: number;
}): NativeTradeLineScene {
  const orders = firstById(orderLines, getOrderObjectId);
  const positions = firstById(positionLines, getPositionObjectId);
  const lines: NativeTradeLineSceneLine[] = [];
  for (const geometry of geometries) {
    const line = geometry.objectType === 'order' ? orders.get(geometry.objectId) : positions.get(geometry.objectId);
    if (line) lines.push(sceneLineFor(geometry, line, priceCharacterWidth, tradeLabelHeight));
  }
  return { lines };
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype;

/**
 * `next`, with every subtree equal to the one at the same place in `previous` replaced by
 * `previous`'s own object. Worklets caches a serialized value by object identity, so an
 * unchanged subtree costs nothing when the scene is written again (TEAL-388). A copy is made
 * only once a difference is found, so an equal subtree allocates nothing (TEAL-453).
 */
export function shareEqualStructure<T>(previous: T, next: T): T {
  if (Object.is(previous, next)) return previous;
  if (Array.isArray(previous) && Array.isArray(next)) {
    let shared: unknown[] | null = previous.length === next.length ? null : new Array(next.length);
    for (let i = 0; i < next.length; i++) {
      const before = previous[i];
      const value = next[i];
      // Leaves are compared here rather than in a call per field: a scene line has hundreds.
      const result =
        typeof value === 'object' && value !== null
          ? shareEqualStructure(before, value)
          : Object.is(before, value)
            ? before
            : value;
      if (!shared && result !== before) {
        shared = new Array(next.length);
        for (let j = 0; j < i; j++) shared[j] = previous[j];
      }
      if (shared) shared[i] = result;
    }
    return (shared ?? previous) as T;
  }
  if (isPlainObject(previous) && isPlainObject(next)) {
    const keys = Object.keys(next);
    let previousKeyCount = 0;
    // Counted without Object.keys: no array per node.
    for (const _key in previous) previousKeyCount++;
    let shared: Record<string, unknown> | null = keys.length === previousKeyCount ? null : {};
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i]!;
      const before = previous[key];
      const value = next[key];
      const result =
        typeof value === 'object' && value !== null
          ? shareEqualStructure(before, value)
          : Object.is(before, value)
            ? before
            : value;
      if (!shared && (result !== before || !(key in previous))) {
        shared = {};
        for (let j = 0; j < i; j++) shared[keys[j]!] = previous[keys[j]!];
      }
      if (shared) shared[key] = result;
    }
    return (shared ?? previous) as T;
  }
  return next;
}

/** The new scene, keeping every line (and part of a line) unchanged since `previous` as it was. */
export function shareNativeTradeLineScene(
  previous: NativeTradeLineScene | null,
  next: NativeTradeLineScene,
): NativeTradeLineScene {
  if (!previous) return next;
  if (previous.lines.length === next.lines.length && next.lines.every((line, i) => line === previous.lines[i])) {
    return previous;
  }
  const before = new Map(previous.lines.map((line) => [line.tagId, line]));
  let same = previous.lines.length === next.lines.length;
  const lines = next.lines.map((line, i) => {
    const earlier = before.get(line.tagId);
    const shared = earlier ? shareEqualStructure(earlier, line) : line;
    if (shared !== previous.lines[i]) same = false;
    return shared;
  });
  return same ? previous : { lines };
}
