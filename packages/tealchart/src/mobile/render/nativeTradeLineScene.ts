import type { OrderLineRenderData, PositionLineRenderData } from '../../types';
import type { NativeTradeLineButtonIconLine } from '../utils/tradeLineButtonIconLayout';
import type {
  NativeTradeLineBracketConnector,
  NativeTradeLineCornerStyle,
  NativeTradeLineGeometry,
  NativeTradeLineObjectType,
} from '../utils/tradeLineLayout';

import { resolvePriceAxisTagStyle } from '../../utils/priceAxisTagStyle';
import { getNativeTradeLineTagId } from '../utils/priceAxisTagSources';
import {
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
  /** Close, cancel and reverse draw strokes; every other button draws `iconText`. */
  iconLines: NativeTradeLineButtonIconLine[];
  iconText: string | null;
  textX: number;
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
  /** An awaiting-callback line draws at 0.55. */
  opacity: number;
  lineColor: string;
  lineStrokeWidth: number;
  dash: number[] | null;
  leftLineStartX: number;
  leftLineEndX: number;
  rightLineStartX: number;
  rightLineEndX: number;
  priceLabelText: string;
  priceLabelX: number;
  priceLabelWidth: number;
  priceLabelTextX: number;
  /** The tag the live branch draws: grown to fit its text, right-aligned with the lane. */
  liveTagX: number;
  liveTagWidth: number;
  liveTagTextX: number;
  tagBackgroundColor: string;
  tagBorderColor: string;
  tagTextColor: string;
  connector: NativeTradeLineBracketConnector | null;
  segments: NativeTradeLineSceneSegment[];
  buttons: NativeTradeLineSceneButton[];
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
        ? createNativeCloseButtonIconLines(box)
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
    opacity: line.actionState?.isAwaitingCallback ? 0.55 : 1,
    lineColor: line.lineColor,
    lineStrokeWidth: Math.max(1, line.lineWidth),
    dash: dash ? [...dash] : null,
    leftLineStartX: geometry.leftLineStartX,
    leftLineEndX: geometry.leftLineEndX,
    rightLineStartX: geometry.rightLineStartX,
    rightLineEndX: geometry.rightLineEndX,
    priceLabelText: geometry.priceLabelText,
    priceLabelX: geometry.priceLabelX,
    priceLabelWidth: geometry.priceLabelWidth,
    priceLabelTextX: geometry.priceLabelTextX,
    liveTagX,
    liveTagWidth,
    liveTagTextX: liveTagX + Math.max(0, (liveTagWidth - priceTextWidth) / 2),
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
  };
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
    if (line) lines.push(toSceneLine(geometry, line, priceCharacterWidth, tradeLabelHeight));
  }
  return { lines };
}
