import type { SharedValue } from 'react-native-reanimated';
import type { PositionData } from '../../types';
import type { NativeBracketScaleDrag, NativeHeldBracketScale } from '../interaction/nativeBracketScale';
import type { NativeChartFrame } from './nativeChartFrame';
import type { NativeLiveTailSharedValue } from './nativeLiveTail';
import type { NativeViewportSharedValues } from './nativeSharedViewport';

import { Circle, DashPathEffect, Group, RoundedRect, Skia, Line as SkiaLine } from '@shopify/react-native-skia';
import { useDerivedValue } from 'react-native-reanimated';

import { DEFAULT_TRADE_LINE_FILLED_SEGMENT_TEXT_COLOR } from '../../constants';
import { BRACKET_SCALE_COUNTS, getBracketScaleCountRefusal } from '../../interaction/bracketScale';
import { describeBracketScaleRefusal, resolveBracketScaleSummary } from '../../rendering/bracketScalePreview';
import { resolveNativeBracketScaleGrabbers } from '../interaction/nativeBracketScale';
import { getNativeDarkLabelBackgroundColor, NATIVE_PRICE_AXIS_TAG_TEXT_COLOR } from '../utils/nativeColor';
import { getNativePriceAxisSingleLineTextBaselineOffset } from '../utils/priceAxisTagLayout';
import { createNativeAxisLaneTagLayout, PRICE_AXIS_TAG_HEIGHT } from './nativeAxisTagLayout';
import { NATIVE_PARTIAL_THUMB_CLEARANCE, NATIVE_PARTIAL_THUMB_HALF_WIDTH } from './NativeBracketDragPreviewLayer';
import { getNativeLiveTailPrice } from './nativeLiveTail';
import { NativePriceAxisTagAnimatedText, NativePriceAxisTagBox } from './NativePriceAxisTag';
import { formatNativeTradeLinePriceWorklet } from './nativePriceFormat';
import { isNativeMainPaneVisible, sharedPriceToNativeY } from './nativeSharedViewport';
import { measureNativeSkiaAxisCharacterWidth, NativeAnimatedSkiaText } from './nativeSkiaText';

const GRABBER_RADIUS = 15;
const PILL_HEIGHT = 22;
const PILL_PADDING_X = 6;
const PANE_EDGE = 2;
const OFFSCREEN = -1000;
const LINE_SLOTS = Array.from({ length: BRACKET_SCALE_COUNTS[BRACKET_SCALE_COUNTS.length - 1] }, (_, index) => index);

type AxisFont = ReturnType<typeof Skia.Font>;

export interface NativeBracketScaleView {
  held: NativeHeldBracketScale;
  positionData: PositionData;
  drag: SharedValue<NativeBracketScaleDrag | null>;
  symbol: string;
  /** Read live, so a tick mid-drag updates the refusal. */
  tail: NativeLiveTailSharedValue;
}

/** A price's height in the main pane, or offscreen while it is out of view or the pane is collapsed. */
function resolveVisibleY(price: number | null, sharedViewport: NativeViewportSharedValues, frame: NativeChartFrame) {
  'worklet';
  if (price === null || !isNativeMainPaneVisible(frame)) return OFFSCREEN;
  const y = sharedPriceToNativeY(price, sharedViewport, frame);
  return y >= frame.mainPane.top && y <= frame.mainPane.bottom ? y : OFFSCREEN;
}

/** Keeps the pill off the thumb: above it when there is room, otherwise beside it. */
export function resolveNativeBracketScalePill({
  boundsLeft,
  boundsRight,
  drag,
  lineY,
  paneBottom,
  paneTop,
  rowCenterX,
  width,
}: {
  boundsLeft: number;
  boundsRight: number;
  drag: { x: number; y: number } | null;
  lineY: number;
  paneBottom: number;
  paneTop: number;
  rowCenterX: number;
  width: number;
}): { x: number; y: number } {
  'worklet';
  const clampX = (x: number) => Math.max(boundsLeft, Math.min(boundsRight - width, x));
  const top = paneTop + PANE_EDGE;
  if (!drag) {
    const above = lineY - GRABBER_RADIUS - 8 - PILL_HEIGHT;
    const below = Math.min(lineY + GRABBER_RADIUS + 8, paneBottom - PANE_EDGE - PILL_HEIGHT);
    return { x: clampX(rowCenterX - width / 2), y: above >= top ? above : below };
  }
  const thumbTop = drag.y - NATIVE_PARTIAL_THUMB_CLEARANCE;
  const y = thumbTop - PILL_HEIGHT;
  if (y >= top) return { x: clampX(drag.x - width / 2), y };
  const left = drag.x - NATIVE_PARTIAL_THUMB_HALF_WIDTH - width;
  return { x: left >= boundsLeft ? left : clampX(drag.x + NATIVE_PARTIAL_THUMB_HALF_WIDTH), y: top };
}

function PriceTag({
  axisFont,
  characterWidth,
  color,
  frame,
  price,
  pricePrecision,
  sharedViewport,
}: {
  axisFont: AxisFont;
  characterWidth: number;
  color: string;
  frame: NativeChartFrame;
  price: SharedValue<number | null>;
  pricePrecision: number;
  sharedViewport: NativeViewportSharedValues;
}) {
  const lane = createNativeAxisLaneTagLayout(frame);
  const y = useDerivedValue(() => {
    const lineY = resolveVisibleY(price.value, sharedViewport, frame);
    return lineY === OFFSCREEN ? OFFSCREEN : lineY - PRICE_AXIS_TAG_HEIGHT / 2;
  });
  const text = useDerivedValue(() =>
    price.value === null ? '' : formatNativeTradeLinePriceWorklet(price.value, pricePrecision),
  );
  const textX = useDerivedValue(() => lane.x + (lane.width - text.value.length * characterWidth) / 2);
  const baselineOffset = getNativePriceAxisSingleLineTextBaselineOffset(PRICE_AXIS_TAG_HEIGHT);
  const textY = useDerivedValue(() => y.value + baselineOffset);
  return (
    <>
      <NativePriceAxisTagBox
        x={lane.x}
        y={y}
        width={lane.width}
        height={PRICE_AXIS_TAG_HEIGHT}
        backgroundColor={color}
        borderColor={color}
      />
      <NativePriceAxisTagAnimatedText
        x={textX}
        y={textY}
        text={text}
        maxCharacters={Number.MAX_SAFE_INTEGER}
        characterWidth={characterWidth}
        font={axisFont}
        color={DEFAULT_TRADE_LINE_FILLED_SEGMENT_TEXT_COLOR}
      />
    </>
  );
}

function PriceLine({
  color,
  frame,
  opacity,
  price,
  sharedViewport,
}: {
  color: string;
  frame: NativeChartFrame;
  opacity: number | SharedValue<number>;
  price: SharedValue<number | null>;
  sharedViewport: NativeViewportSharedValues;
}) {
  const y = useDerivedValue(() => resolveVisibleY(price.value, sharedViewport, frame));
  const start = useDerivedValue(() => ({ x: frame.contentLeft, y: y.value }));
  const end = useDerivedValue(() => ({ x: frame.priceAxisLeft, y: y.value }));
  return (
    <SkiaLine p1={start} p2={end} color={color} strokeWidth={1.5} style="stroke" opacity={opacity}>
      <DashPathEffect intervals={[4, 4]} />
    </SkiaLine>
  );
}

function LadderLine({
  index,
  prices,
  ...line
}: {
  color: string;
  frame: NativeChartFrame;
  index: number;
  opacity: SharedValue<number>;
  prices: SharedValue<number[]>;
  sharedViewport: NativeViewportSharedValues;
}) {
  const price = useDerivedValue<number | null>(() => prices.value[index] ?? null);
  return <PriceLine {...line} price={price} />;
}

function Grabber({
  axisFont,
  centerX,
  characterWidth,
  color,
  count,
  drag,
  lineY,
  refused,
}: {
  axisFont: AxisFont;
  centerX: number;
  characterWidth: number;
  color: string;
  count: number;
  drag: SharedValue<NativeBracketScaleDrag | null>;
  lineY: SharedValue<number>;
  refused: boolean;
}) {
  const text = String(count);
  const active = useDerivedValue(() => drag.value?.count === count);
  const background = getNativeDarkLabelBackgroundColor();
  const fill = useDerivedValue(() => (active.value ? color : background));
  const textColor = useDerivedValue<string>(() =>
    active.value ? DEFAULT_TRADE_LINE_FILLED_SEGMENT_TEXT_COLOR : NATIVE_PRICE_AXIS_TAG_TEXT_COLOR,
  );
  const baseline = useDerivedValue(() => lineY.value + 4);
  return (
    <Group opacity={refused ? 0.4 : 1}>
      <Circle cx={centerX} cy={lineY} r={GRABBER_RADIUS} color={fill} />
      <Circle cx={centerX} cy={lineY} r={GRABBER_RADIUS} color={color} style="stroke" strokeWidth={1.5} />
      <NativeAnimatedSkiaText
        x={centerX - (text.length * characterWidth) / 2}
        y={baseline}
        text={text}
        font={axisFont}
        color={textColor}
      />
    </Group>
  );
}

function Pill({
  axisFont,
  borderColor,
  text,
  width,
  x,
  y,
}: {
  axisFont: AxisFont;
  borderColor: string;
  text: SharedValue<string>;
  width: SharedValue<number>;
  x: SharedValue<number>;
  y: SharedValue<number>;
}) {
  const textX = useDerivedValue(() => x.value + PILL_PADDING_X);
  const textY = useDerivedValue(() => y.value + 15);
  return (
    <>
      <RoundedRect x={x} y={y} width={width} height={PILL_HEIGHT} r={4} color={getNativeDarkLabelBackgroundColor()} />
      <RoundedRect
        x={x}
        y={y}
        width={width}
        height={PILL_HEIGHT}
        r={4}
        color={borderColor}
        style="stroke"
        strokeWidth={1}
      />
      <NativeAnimatedSkiaText
        x={textX}
        y={textY}
        text={text}
        font={axisFont}
        color={NATIVE_PRICE_AXIS_TAG_TEXT_COLOR}
      />
    </>
  );
}

/** Native's held Scale line: the first price, its count grabbers, and the ladder while one is dragged. */
export function NativeBracketScaleLayer({
  axisFont,
  frame,
  pricePrecision,
  sharedViewport,
  view: { drag, held, positionData, symbol, tail },
}: {
  axisFont: AxisFont;
  frame: NativeChartFrame;
  pricePrecision: number;
  sharedViewport: NativeViewportSharedValues;
  view: NativeBracketScaleView;
}) {
  const { anchorX, color, config, firstPrice, side } = held;
  const characterWidth = measureNativeSkiaAxisCharacterWidth(axisFont);
  const grabbers = resolveNativeBracketScaleGrabbers(frame, anchorX);
  const rowCenterX = (grabbers[0].centerX + grabbers[grabbers.length - 1].centerX) / 2;
  const boundsLeft = frame.contentLeft + PANE_EDGE;
  const boundsRight = frame.priceAxisLeft - PANE_EDGE;

  const lineY = useDerivedValue(() => resolveVisibleY(firstPrice, sharedViewport, frame));
  const visible = useDerivedValue(() => (lineY.value === OFFSCREEN && !drag.value ? 0 : 1));
  const heldPrice = useDerivedValue<number | null>(() => firstPrice);
  const summary = useDerivedValue(() =>
    resolveBracketScaleSummary({
      side,
      config,
      positionData,
      firstPrice,
      drag: drag.value,
      marketPrice: getNativeLiveTailPrice(tail.value, symbol),
    }),
  );
  const prices = useDerivedValue(() => summary.value.prices);
  const ladderOpacity = useDerivedValue<number>(() => (summary.value.refused ? 0.4 : 0.8));
  const lastPrice = useDerivedValue<number | null>(() => {
    const ladder = summary.value.prices;
    return ladder.length > 0 ? ladder[ladder.length - 1] : null;
  });

  const pillText = useDerivedValue(() => summary.value.sections.join(' | '));
  const pillWidth = useDerivedValue(() => Math.ceil(pillText.value.length * characterWidth) + PILL_PADDING_X * 2);
  const pill = useDerivedValue(() =>
    resolveNativeBracketScalePill({
      boundsLeft,
      boundsRight,
      drag: drag.value,
      lineY: lineY.value,
      paneBottom: frame.mainPane.bottom,
      paneTop: frame.mainPane.top,
      rowCenterX,
      width: pillWidth.value,
    }),
  );
  const pillX = useDerivedValue(() => pill.value.x);
  const pillY = useDerivedValue(() => pill.value.y);

  // Names the counts it covers, since only part of the row may be dimmed.
  const blocked = BRACKET_SCALE_COUNTS.filter((count) => getBracketScaleCountRefusal(config, count) !== null);
  const reason = blocked.length > 0 ? getBracketScaleCountRefusal(config, blocked[0]) : null;
  const reasonLabel = reason ? `${blocked.join(', ')} | ${describeBracketScaleRefusal(reason, config.labels)}` : '';
  const reasonText = useDerivedValue(() => reasonLabel);
  const reasonWidth = useDerivedValue(() => Math.ceil(reasonLabel.length * characterWidth) + PILL_PADDING_X * 2);
  const reasonX = useDerivedValue(() =>
    Math.max(boundsLeft, Math.min(boundsRight - reasonWidth.value, rowCenterX - reasonWidth.value / 2)),
  );
  // Beyond the first pill when that one had to drop below the line.
  const reasonY = useDerivedValue(() => {
    const below = lineY.value + GRABBER_RADIUS + 8;
    return pill.value.y > lineY.value ? below + PILL_HEIGHT + 4 : below;
  });
  const reasonOpacity = useDerivedValue(() => (drag.value || lineY.value === OFFSCREEN ? 0 : 1));

  return (
    <Group opacity={visible}>
      <PriceLine color={color} frame={frame} opacity={1} price={heldPrice} sharedViewport={sharedViewport} />
      {LINE_SLOTS.map((index) => (
        <LadderLine
          key={index}
          color={color}
          frame={frame}
          index={index}
          opacity={ladderOpacity}
          prices={prices}
          sharedViewport={sharedViewport}
        />
      ))}
      {grabbers.map(({ count, centerX }) => (
        <Grabber
          key={count}
          axisFont={axisFont}
          centerX={centerX}
          characterWidth={characterWidth}
          color={color}
          count={count}
          drag={drag}
          lineY={lineY}
          refused={getBracketScaleCountRefusal(config, count) !== null}
        />
      ))}
      <Pill axisFont={axisFont} borderColor={color} text={pillText} width={pillWidth} x={pillX} y={pillY} />
      {reasonLabel ? (
        <Group opacity={reasonOpacity}>
          <Pill axisFont={axisFont} borderColor={color} text={reasonText} width={reasonWidth} x={reasonX} y={reasonY} />
        </Group>
      ) : null}
      {[heldPrice, lastPrice].map((price, index) => (
        <PriceTag
          key={index}
          axisFont={axisFont}
          characterWidth={characterWidth}
          color={color}
          frame={frame}
          price={price}
          pricePrecision={pricePrecision}
          sharedViewport={sharedViewport}
        />
      ))}
    </Group>
  );
}
