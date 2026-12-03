import type { SharedValue } from 'react-native-reanimated';
import type { OrderLineRenderData, PositionLineRenderData } from '../../types';
import type { NativeOrderDragSharedValues } from '../interaction/nativeOemsDragState';
import type { NativeTradeLabelLayout } from '../interaction/nativeTradeLineHitTest';
import type { NativeResolvedPriceAxisTag } from '../utils/priceAxisTagLayout';
import type { NativeTradeLineGeometry } from '../utils/tradeLineLayout';
import type { NativeChartFrame } from './nativeChartFrame';
import type { NativeViewportSharedValues } from './nativeSharedViewport';

import { DashPathEffect, Group, Skia, Line as SkiaLine } from '@shopify/react-native-skia';
import { runOnJS, useAnimatedReaction, useDerivedValue, useSharedValue } from 'react-native-reanimated';

import { LABEL_LEADER_RUN, resolveLabelLeader, resolveTradeLabelLeaderAnchor } from '../../utils/labelAttachment';
import { resolvePriceAxisTagStyle } from '../../utils/priceAxisTagStyle';
import { getNativeTradeLabelCenterY, nativeTradeLinePriceToY } from '../interaction/nativeTradeLineHitTest';
import {
  clampNativePriceAxisTagCenterY,
  findNativeResolvedPriceAxisTagCenterY,
  getNativePriceAxisSingleLineTextBaselineOffset,
} from '../utils/priceAxisTagLayout';
import { getNativeTradeLineTagId } from '../utils/priceAxisTagSources';
import {
  NATIVE_TRADE_LINE_PRICE_LABEL_PADDING_X,
  nativeTradeLineDashArray,
} from '../utils/tradeLineLayout';
import { NativeAnimatedLabelLeader, NativeStaticLabelLeader } from './NativeLabelLeader';
import { NativePriceAxisTagAnimatedText, NativePriceAxisTagBox } from './NativePriceAxisTag';
import { formatNativeTradeLinePriceWorklet } from './nativePriceFormat';
import { getNativePriceAxisTagFloor, isNativeYInMainPane, sharedPriceToNativeY } from './nativeSharedViewport';
import { measureNativeSkiaAxisCharacterWidth } from './nativeSkiaText';
import { NativeStaticTradeLineLabelBody, NativeTradeLineLabelBody } from './NativeTradeLineLabelBody';

function resolveNativePriceAxisTagCenterY(
  resolvedPriceAxisTags: readonly NativeResolvedPriceAxisTag[],
  targetId: string,
  fallbackCenterY: number,
): number {
  'worklet';
  return findNativeResolvedPriceAxisTagCenterY(resolvedPriceAxisTags, targetId, fallbackCenterY);
}

function clampNativeTradeLineY(value: number, frame: NativeChartFrame): number {
  'worklet';
  return Math.min(Math.max(value, frame.mainPane.top), frame.mainPane.bottom);
}

export function AnimatedTradeLine({
  dragState,
  frame,
  geometry,
  line,
  pricePrecision,
  resolvedPriceAxisTags,
  tradeLabelLayout,
  sharedViewport,
  staticTradeLabelLayout,
  axisFont,
  textFont,
  smallFont,
  tradeAxisTagHeight,
  tradeLabelHeight,
}: {
  dragState?: NativeOrderDragSharedValues;
  frame: NativeChartFrame;
  geometry: NativeTradeLineGeometry;
  line: OrderLineRenderData | PositionLineRenderData;
  pricePrecision: number;
  resolvedPriceAxisTags: SharedValue<NativeResolvedPriceAxisTag[]>;
  tradeLabelLayout: SharedValue<NativeTradeLabelLayout>;
  sharedViewport: NativeViewportSharedValues;
  /** Set while a data load holds the canvas on a static projection; the hit tests read this same layout. */
  staticTradeLabelLayout?: NativeTradeLabelLayout | null;
  axisFont: ReturnType<typeof Skia.Font>;
  textFont: ReturnType<typeof Skia.Font>;
  smallFont: ReturnType<typeof Skia.Font>;
  tradeAxisTagHeight: number;
  tradeLabelHeight: number;
}) {
  const livePrice = useDerivedValue(() => {
    if (dragState && dragState.activeObjectId.value === geometry.objectId) {
      return dragState.activePrice.value;
    }
    return line.price;
  });
  const rawY = useDerivedValue(() => sharedPriceToNativeY(livePrice.value, sharedViewport, frame));
  const lineY = useDerivedValue(() => clampNativeTradeLineY(rawY.value, frame));
  const color = line.lineColor;
  const dash = nativeTradeLineDashArray(line.lineStyle);
  const tagId = getNativeTradeLineTagId(geometry.objectType, geometry.objectId);
  const axisTagCenterY = useDerivedValue(() =>
    resolveNativePriceAxisTagCenterY(resolvedPriceAxisTags.value, tagId, lineY.value),
  );
  // The label has its own stack, against other trade labels only, so labels a few
  // ticks apart stack and every control stays tappable (GLYDE-462) while a tag that
  // gives way to last trade leaves its label on the price. The hit tests read the
  // same stack through getNativeTradeLabelCenterY. For the frame after a hold ends the
  // layout is still the held one, whose stack sits on another scale: keep to the line.
  const labelCenterY = useDerivedValue(() => {
    const layout = tradeLabelLayout.value;
    if (layout.staticPriceScale) return lineY.value;
    return resolveNativePriceAxisTagCenterY(layout.labels, tagId, lineY.value);
  });
  const labelY = useDerivedValue(() => labelCenterY.value - tradeLabelHeight / 2);
  // A label or tag the stacks hold off the line is joined back to it (TEAL-272).
  const labelLeaderAnchor = resolveTradeLabelLeaderAnchor({
    labelLeft: geometry.labelX,
    labelRight: geometry.labelX + geometry.labelWidth,
    leftLineStart: geometry.leftLineStartX,
    leftLineEnd: geometry.leftLineEndX,
    rightLineStart: geometry.rightLineStartX,
    rightLineEnd: geometry.rightLineEndX,
  });
  const labelLeader = useDerivedValue(() =>
    geometry.labelWidth > 0
      ? resolveLabelLeader(lineY.value, labelCenterY.value, labelLeaderAnchor.x, labelLeaderAnchor.labelX)
      : null,
  );
  const leaderStroke = { color, strokeWidth: Math.max(1, line.lineWidth), dash };
  const priceTagTextBaselineOffset = getNativePriceAxisSingleLineTextBaselineOffset(tradeAxisTagHeight);
  const priceLabelY = useDerivedValue(() => axisTagCenterY.value - tradeAxisTagHeight / 2);
  const priceTextY = useDerivedValue(() => axisTagCenterY.value - tradeAxisTagHeight / 2 + priceTagTextBaselineOffset);
  const priceLabelCharacterWidth = measureNativeSkiaAxisCharacterWidth(axisFont);
  const priceLabelRight = geometry.priceLabelX + geometry.priceLabelWidth;
  const priceLabelText = useDerivedValue(() => {
    return dragState && dragState.activeObjectId.value === geometry.objectId
      ? formatNativeTradeLinePriceWorklet(livePrice.value, pricePrecision)
      : geometry.priceLabelText;
  });
  const priceLabelWidth = useDerivedValue(() =>
    Math.max(
      geometry.priceLabelWidth,
      Math.ceil(priceLabelText.value.length * priceLabelCharacterWidth) + NATIVE_TRADE_LINE_PRICE_LABEL_PADDING_X * 2,
    ),
  );
  const priceLabelX = useDerivedValue(() => priceLabelRight - priceLabelWidth.value);
  const axisTagLeader = useDerivedValue(() =>
    resolveLabelLeader(lineY.value, axisTagCenterY.value, priceLabelX.value - LABEL_LEADER_RUN, priceLabelX.value),
  );
  const priceLabelTextX = useDerivedValue(
    () =>
      priceLabelX.value +
      Math.max(0, (priceLabelWidth.value - priceLabelText.value.length * priceLabelCharacterWidth) / 2),
  );
  const leftLineStart = useDerivedValue(() => ({ x: geometry.leftLineStartX, y: lineY.value }));
  const leftLineEnd = useDerivedValue(() => ({ x: geometry.leftLineEndX, y: lineY.value }));
  const rightLineStart = useDerivedValue(() => ({ x: geometry.rightLineStartX, y: lineY.value }));
  const rightLineEnd = useDerivedValue(() => ({
    x: Math.min(geometry.rightLineEndX, priceLabelX.value - 2),
    y: lineY.value,
  }));
  // A trading line's tag fills with its own colour, the same rule web applies.
  // These three tags were hardcoded dark with a coloured border, which is what
  // made native's order and position tags read differently from every other
  // runtime.
  const tagStyle = resolvePriceAxisTagStyle({
    type: 'order',
    label: { backgroundColor: line.bodyBackgroundColor, textColor: line.bodyTextColor },
    color,
  });
  const pendingOpacity = line.actionState?.isAwaitingCallback ? 0.55 : 1;
  const groupOpacity = useDerivedValue(() => (isNativeYInMainPane(rawY.value, frame) ? pendingOpacity : 0));
  // While this line is being dragged its tag is drawn by the floating overlay
  // above every other tag, so the in-place one stands down rather than drawing
  // the same tag twice at the same price.
  const axisTagOpacity = useDerivedValue(() =>
    dragState && dragState.activeObjectId.value === geometry.objectId ? 0 : 1,
  );

  if (staticTradeLabelLayout) {
    // The held scale and stack, exactly as the hit tests read them, so a tap lands
    // on the label it sees while a data load holds the canvas (TEAL-220).
    const staticRawY = nativeTradeLinePriceToY(
      line.price,
      staticTradeLabelLayout.staticPriceScale,
      sharedViewport,
      frame,
    );
    const staticLineY = clampNativeTradeLineY(staticRawY, frame);
    const staticLabelCenterY = getNativeTradeLabelCenterY(
      staticTradeLabelLayout,
      geometry.objectType,
      geometry.objectId,
      staticLineY,
    );
    const staticLabelY = staticLabelCenterY - tradeLabelHeight / 2;
    const staticLabelLeader =
      geometry.labelWidth > 0
        ? resolveLabelLeader(staticLineY, staticLabelCenterY, labelLeaderAnchor.x, labelLeaderAnchor.labelX)
        : null;
    const staticAxisTagCenterY = staticLineY;
    const staticPriceLabelY = staticAxisTagCenterY - tradeAxisTagHeight / 2;
    const staticPriceTextY = staticPriceLabelY + priceTagTextBaselineOffset;
    const staticPriceLabelText = geometry.priceLabelText;
    const staticPriceLabelTextX = geometry.priceLabelTextX;
    const staticOpacity = isNativeYInMainPane(staticRawY, frame) ? pendingOpacity : 0;
    const staticLeftLineStart = { x: geometry.leftLineStartX, y: staticLineY };
    const staticLeftLineEnd = { x: geometry.leftLineEndX, y: staticLineY };
    const staticRightLineStart = { x: geometry.rightLineStartX, y: staticLineY };
    const staticRightLineEnd = { x: geometry.rightLineEndX, y: staticLineY };

    return (
      <Group opacity={staticOpacity}>
        {geometry.leftLineEndX > geometry.leftLineStartX && (
          <SkiaLine
            p1={staticLeftLineStart}
            p2={staticLeftLineEnd}
            color={color}
            strokeWidth={Math.max(1, line.lineWidth)}
            style="stroke"
          >
            {dash && <DashPathEffect intervals={[...dash]} />}
          </SkiaLine>
        )}
        {geometry.rightLineEndX > geometry.rightLineStartX && (
          <SkiaLine
            p1={staticRightLineStart}
            p2={staticRightLineEnd}
            color={color}
            strokeWidth={Math.max(1, line.lineWidth)}
            style="stroke"
          >
            {dash && <DashPathEffect intervals={[...dash]} />}
          </SkiaLine>
        )}
        <NativeStaticLabelLeader leader={staticLabelLeader} {...leaderStroke} />
        <NativeStaticTradeLineLabelBody
          geometry={geometry}
          labelY={staticLabelY}
          smallFont={smallFont}
          textFont={textFont}
          tradeLabelHeight={tradeLabelHeight}
        />
        {/* Stands down for a dragged line exactly as the live branch does. A
            drag can be in flight while a data load holds this projection, and
            without the gate its tag draws under the floating one. */}
        <Group opacity={axisTagOpacity}>
          <NativePriceAxisTagBox
            x={geometry.priceLabelX}
            y={staticPriceLabelY}
            width={geometry.priceLabelWidth}
            height={tradeAxisTagHeight}
            backgroundColor={tagStyle.backgroundColor}
            borderColor={tagStyle.borderColor}
          />
          <NativePriceAxisTagAnimatedText
            x={staticPriceLabelTextX}
            y={staticPriceTextY}
            text={staticPriceLabelText}
            maxCharacters={Number.MAX_SAFE_INTEGER}
            characterWidth={priceLabelCharacterWidth}
            font={axisFont}
            color={tagStyle.textColor}
          />
        </Group>
      </Group>
    );
  }

  return (
    <Group opacity={groupOpacity}>
      {geometry.leftLineEndX > geometry.leftLineStartX && (
        <SkiaLine
          p1={leftLineStart}
          p2={leftLineEnd}
          color={color}
          strokeWidth={Math.max(1, line.lineWidth)}
          style="stroke"
        >
          {dash && <DashPathEffect intervals={[...dash]} />}
        </SkiaLine>
      )}
      {geometry.rightLineEndX > geometry.rightLineStartX && (
        <SkiaLine
          p1={rightLineStart}
          p2={rightLineEnd}
          color={color}
          strokeWidth={Math.max(1, line.lineWidth)}
          style="stroke"
        >
          {dash && <DashPathEffect intervals={[...dash]} />}
        </SkiaLine>
      )}
      <NativeAnimatedLabelLeader leader={labelLeader} {...leaderStroke} />
      <NativeTradeLineLabelBody
        geometry={geometry}
        labelY={labelY}
        smallFont={smallFont}
        textFont={textFont}
        tradeLabelHeight={tradeLabelHeight}
      />
      <Group opacity={axisTagOpacity}>
        <NativeAnimatedLabelLeader leader={axisTagLeader} {...leaderStroke} />
        <NativePriceAxisTagBox
          x={priceLabelX}
          y={priceLabelY}
          width={priceLabelWidth}
          height={tradeAxisTagHeight}
          backgroundColor={tagStyle.backgroundColor}
          borderColor={tagStyle.borderColor}
        />
        <NativePriceAxisTagAnimatedText
          x={priceLabelTextX}
          y={priceTextY}
          text={priceLabelText}
          maxCharacters={Number.MAX_SAFE_INTEGER}
          characterWidth={priceLabelCharacterWidth}
          font={axisFont}
          color={tagStyle.textColor}
        />
      </Group>
    </Group>
  );
}

/**
 * The dragged line's price-axis tag, drawn after every other trade line so it
 * floats above them.
 *
 * One of these per line, gated to the one being dragged - the same shape as
 * AnimatedTradeLine, so colour and geometry stay static per instance instead of
 * being looked up per frame.
 *
 * It reuses the line's own geometry rather than the axis lane, so it lands
 * exactly where the in-place tag was and does not jump sideways when a drag
 * starts. Pinned to the drag price and floor-clamped: out of the de-overlap
 * stack, but still not allowed into the time axis.
 */
export function AnimatedTradeLineDragTag({
  axisFont,
  color,
  backgroundColor,
  textColor,
  dragState,
  frame,
  geometry,
  onDragPriceLabelWidth,
  pricePrecision,
  sharedViewport,
  tradeAxisTagHeight,
}: {
  axisFont: ReturnType<typeof Skia.Font>;
  color: string;
  /** The dragged line's own body colours, so the floating tag matches the tag it
   *  stands in for rather than inventing its own look. */
  backgroundColor?: string;
  textColor?: string;
  dragState: NativeOrderDragSharedValues;
  frame: NativeChartFrame;
  geometry: NativeTradeLineGeometry;
  /** Reports the widest price the drag passed through, once, when it ends. */
  onDragPriceLabelWidth?: (objectId: string, width: number) => void;
  pricePrecision: number;
  sharedViewport: NativeViewportSharedValues;
  tradeAxisTagHeight: number;
}) {
  const tagStyle = resolvePriceAxisTagStyle({ type: 'order', label: { backgroundColor, textColor }, color });
  const characterWidth = measureNativeSkiaAxisCharacterWidth(axisFont);
  const tagHeight = tradeAxisTagHeight;
  const baselineOffset = getNativePriceAxisSingleLineTextBaselineOffset(tagHeight);
  const right = geometry.priceLabelX + geometry.priceLabelWidth;
  const opacity = useDerivedValue(() => (dragState.activeObjectId.value === geometry.objectId ? 1 : 0));
  const centerY = useDerivedValue(() =>
    clampNativePriceAxisTagCenterY(
      sharedPriceToNativeY(dragState.activePrice.value, sharedViewport, frame),
      tagHeight,
      frame.mainPane.top,
      getNativePriceAxisTagFloor(frame),
    ),
  );
  const text = useDerivedValue(() => formatNativeTradeLinePriceWorklet(dragState.activePrice.value, pricePrecision));
  // The tag grows to the widest price the drag has reached and stays there.
  // Measured per frame it shrank whenever a digit dropped, so the tag pumped
  // in and out under the finger.
  const draggedMaxWidth = useSharedValue(0);
  useAnimatedReaction(
    () => (dragState.activeObjectId.value === geometry.objectId ? text.value : null),
    (current, previous) => {
      if (current === null) {
        // One report per drag, on release, so the width the drag reached
        // outlives it in the cache the committed layout measures through.
        if (previous !== null && draggedMaxWidth.value > 0 && onDragPriceLabelWidth) {
          runOnJS(onDragPriceLabelWidth)(geometry.objectId, draggedMaxWidth.value);
        }
        draggedMaxWidth.value = 0;
        return;
      }
      const measured = Math.ceil(current.length * characterWidth) + NATIVE_TRADE_LINE_PRICE_LABEL_PADDING_X * 2;
      if (measured > draggedMaxWidth.value) draggedMaxWidth.value = measured;
    },
  );
  const width = useDerivedValue(() =>
    Math.max(
      geometry.priceLabelWidth,
      draggedMaxWidth.value,
      Math.ceil(text.value.length * characterWidth) + NATIVE_TRADE_LINE_PRICE_LABEL_PADDING_X * 2,
    ),
  );
  const x = useDerivedValue(() => right - width.value);
  const y = useDerivedValue(() => centerY.value - tagHeight / 2);
  const textX = useDerivedValue(() => x.value + Math.max(0, (width.value - text.value.length * characterWidth) / 2));
  const textY = useDerivedValue(() => y.value + baselineOffset);

  return (
    <Group opacity={opacity}>
      <NativePriceAxisTagBox
        x={x}
        y={y}
        width={width}
        height={tagHeight}
        backgroundColor={tagStyle.backgroundColor}
        borderColor={tagStyle.borderColor}
      />
      <NativePriceAxisTagAnimatedText
        x={textX}
        y={textY}
        text={text}
        maxCharacters={Number.MAX_SAFE_INTEGER}
        characterWidth={characterWidth}
        font={axisFont}
        color={tagStyle.textColor}
      />
    </Group>
  );
}
