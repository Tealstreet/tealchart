import type { SharedValue } from 'react-native-reanimated';
import type { PartialBracketScaleButton, PartialBracketScaleMarker } from '../../interaction/partialBrackets';
import type { NativeBracketDragSharedValues } from '../interaction/nativeOemsDragState';
import type { NativeResolvedPriceAxisTag } from '../utils/priceAxisTagLayout';
import type { NativeChartFrame } from './nativeChartFrame';
import type { NativeViewportSharedValues } from './nativeSharedViewport';

import { DashPathEffect, Group, RoundedRect, Skia, Line as SkiaLine } from '@shopify/react-native-skia';
import { useDerivedValue } from 'react-native-reanimated';

import { DEFAULT_TRADE_LINE_FILLED_SEGMENT_TEXT_COLOR } from '../../constants';
import {
  partialBracketScalePercents,
  partialBracketScaleRowPitch,
  resolvePartialBracketScaleMarkers,
} from '../../interaction/partialBrackets';
import {
  NATIVE_PARTIAL_PREVIEW_INSET_X,
  resolveNativePartialBracketZone,
} from '../interaction/nativePartialBracketZone';
import { getNativeDarkLabelBackgroundColor, NATIVE_PRICE_AXIS_TAG_TEXT_COLOR } from '../utils/nativeColor';
import { NATIVE_PRICE_AXIS_TAG_MIN_WIDTH, NATIVE_PRICE_AXIS_TAG_PADDING_X } from '../utils/nativePriceAxisLane';
import {
  clampNativePriceAxisTagCenterY,
  getNativePriceAxisSingleLineTextBaselineOffset,
} from '../utils/priceAxisTagLayout';
import { createNativeAxisLaneTagLayout, PRICE_AXIS_TAG_HEIGHT } from './nativeAxisTagLayout';
import { NativePriceAxisTagAnimatedText, NativePriceAxisTagBox } from './NativePriceAxisTag';
import { formatNativeTradeLinePriceWorklet } from './nativePriceFormat';
import { getNativePriceAxisTagFloor, isNativeMainPaneVisible, sharedPriceToNativeY } from './nativeSharedViewport';
import { measureNativeSkiaAxisCharacterWidth, NativeAnimatedSkiaText } from './nativeSkiaText';

const PARTIAL_MARKER_HEIGHT = 18;
const PARTIAL_MARKER_PADDING_X = 6;
const PARTIAL_MAIN_LABEL_HEIGHT = 22;
// The selected chip is drawn this much larger, filled with the bracket colour,
// while the rest dim, so the choice reads at a glance under a moving finger.
export const NATIVE_PARTIAL_ACTIVE_MARKER_SCALE = 1.3;
export const NATIVE_PARTIAL_INACTIVE_MARKER_OPACITY = 0.45;
// Roughly a fingertip above the touch point, and the thumb's half width at it.
// The thumb covers everything below the touch, so the chips and the pill sit
// above it, and anything forced level with or below it moves sideways clear.
export const NATIVE_PARTIAL_THUMB_CLEARANCE = 44;
export const NATIVE_PARTIAL_THUMB_HALF_WIDTH = 30;
const PARTIAL_SURFACE_GAP = 6;
const PARTIAL_PANE_EDGE = 2;
// Two rows are for a chart with no width to spare, so they give up some of both.
const PARTIAL_STACKED_PADDING_X = 4;
const PARTIAL_STACKED_OUTSET = NATIVE_PARTIAL_PREVIEW_INSET_X - PARTIAL_PANE_EDGE;
export const NATIVE_BRACKET_PARTIAL_SCALE_PERCENTS = partialBracketScalePercents();
export const NATIVE_BRACKET_PARTIAL_MARKER_TEXTS = NATIVE_BRACKET_PARTIAL_SCALE_PERCENTS.map(
  (percent) => `${percent}%`,
);

function clampWorklet(value: number, min: number, max: number): number {
  'worklet';
  return Math.min(Math.max(value, min), max);
}

function formatNativeSignedFixed(value: number, decimals: number): string {
  'worklet';
  if (!Number.isFinite(value)) return '0.00';
  return Math.abs(value).toFixed(decimals);
}

export function formatNativeBracketPartialPreviewLabel({
  bracketType,
  entryPrice,
  isLong,
  notional,
  partialPercent,
  price,
  scaleText,
}: {
  bracketType: string;
  entryPrice: number;
  isLong: boolean;
  notional: number;
  partialPercent: number;
  price: number;
  /** Set while the Scale button is selected. */
  scaleText?: string;
}): string {
  'worklet';
  const normalizedPercent = Math.round(partialPercent);
  const bracketLabel = bracketType.toUpperCase();
  const typeLabel = scaleText
    ? `${bracketLabel} ${scaleText}`
    : normalizedPercent < 100
      ? `${normalizedPercent}% Partial ${bracketLabel}`
      : bracketLabel;
  if (!Number.isFinite(entryPrice) || entryPrice === 0 || !Number.isFinite(price)) return typeLabel;

  const percentDistance = ((price - entryPrice) / entryPrice) * 100;
  const percentSign = percentDistance >= 0 ? '+' : '-';
  const percentText = `${percentSign}${formatNativeSignedFixed(percentDistance, 2)}%`;
  if (!Number.isFinite(notional) || notional <= 0) return `${typeLabel} | ${percentText}`;

  const priceDiff = isLong ? price - entryPrice : entryPrice - price;
  const pnl = ((priceDiff * notional) / entryPrice) * (normalizedPercent / 100);
  const pnlSign = pnl >= 0 ? '+' : '-';
  return `${pnlSign}$${formatNativeSignedFixed(pnl, 2)} | ${typeLabel} | ${percentText}`;
}

export interface NativePartialScaleLayout {
  /** Left to right, smallest first, at their final drawn centres. */
  markers: PartialBracketScaleMarker[];
  /** Top of the scale row at its normal chip height; the selected chip grows
   *  around the row's centre line. */
  markerTop: number;
  /** How far below the first row the second one sits, when there are two. */
  rowPitch: number;
  labelTop: number;
  labelX: number;
}

/**
 * Where the scale row and the summary pill sit relative to the finger.
 *
 * Both stack above the touch point, the selected chip nearest it, because the
 * thumb covers everything below. The old placement put the chips below the
 * finger whenever the drag went down, straight under the thumb.
 *
 * Near the pane top there is not room for both: the row keeps the space above
 * and the pill drops below the finger, moved sideways off the thumb. With no
 * room even for the row it is pinned to the top and slid along so the selected
 * chip lands beside the finger instead of under it. Anything still level with
 * or below the touch point clears the thumb's width.
 *
 * Two rows on a narrow chart follow the same rules as one block, except that the
 * whole block stays on the chart when it slides, over the price axis if need be.
 * With the finger too near the pane top for that to clear the thumb completely,
 * it goes where the thumb covers least of the selected chip.
 */
export function resolveNativePartialScaleLayout({
  boundsLeft,
  boundsRight,
  characterWidth,
  chartRight,
  dragStartX,
  fingerX,
  fingerY,
  labelWidth,
  paneBottom,
  paneTop,
  scaleButton,
  scaleStep,
  zoneLeft,
  zoneRight,
}: {
  boundsLeft: number;
  boundsRight: number;
  characterWidth: number;
  /** The chart's outer edge, past the price axis. */
  chartRight: number;
  dragStartX: number;
  fingerX: number;
  fingerY: number;
  labelWidth: number;
  paneBottom: number;
  paneTop: number;
  scaleButton?: PartialBracketScaleButton | null;
  scaleStep: number;
  zoneLeft: number;
  zoneRight: number;
}): NativePartialScaleLayout {
  'worklet';
  const markers = resolvePartialBracketScaleMarkers({
    dragStartX,
    currentX: fingerX,
    zoneLeft,
    zoneRight,
    boundsLeft,
    boundsRight,
    characterWidth,
    paddingX: PARTIAL_MARKER_PADDING_X,
    stackedPaddingX: PARTIAL_STACKED_PADDING_X,
    stackedOutset: PARTIAL_STACKED_OUTSET,
    activeScale: NATIVE_PARTIAL_ACTIVE_MARKER_SCALE,
    scaleStep,
    scaleButton,
  });
  const top = paneTop + PARTIAL_PANE_EDGE;
  const bottom = paneBottom - PARTIAL_PANE_EDGE;
  const thumbTop = fingerY - NATIVE_PARTIAL_THUMB_CLEARANCE;
  let active = markers[0];
  for (const marker of markers) if (marker.isActive) active = marker;
  const activeHeight = PARTIAL_MARKER_HEIGHT * active.scale;
  const rowPitch = partialBracketScaleRowPitch(
    PARTIAL_MARKER_HEIGHT,
    NATIVE_PARTIAL_ACTIVE_MARKER_SCALE,
    active.scale / NATIVE_PARTIAL_ACTIVE_MARKER_SCALE,
  );
  const stacked = markers[markers.length - 1].row > 0;
  const blockHeight = activeHeight + (stacked ? rowPitch : 0);
  const labelHeight = PARTIAL_MAIN_LABEL_HEIGHT;

  let rowTop = thumbTop - blockHeight;
  let labelTop = rowTop - PARTIAL_SURFACE_GAP - labelHeight;
  if (labelTop < top) {
    if (rowTop < top) rowTop = top;
    const below = Math.max(fingerY + NATIVE_PARTIAL_THUMB_CLEARANCE, rowTop + blockHeight + PARTIAL_SURFACE_GAP);
    labelTop = below + labelHeight <= bottom ? below : rowTop + blockHeight + PARTIAL_SURFACE_GAP;
    // A pane too short for both still never draws them on top of each other.
    const overflow = labelTop + labelHeight - bottom;
    if (overflow > 0) {
      labelTop -= overflow;
      rowTop -= overflow;
    }
  }

  // Slide the row only while it shares height with the thumb.
  if (rowTop + activeHeight + active.row * rowPitch > thumbTop) {
    const half = (active.width * active.scale) / 2;
    const reach = NATIVE_PARTIAL_THUMB_HALF_WIDTH + half;
    if (Math.abs(active.centerX - fingerX) < reach) {
      const toLeft = fingerX - reach - active.centerX;
      const toRight = fingerX + reach - active.centerX;
      if (stacked) {
        let blockLeft = Infinity;
        let blockRight = -Infinity;
        for (const marker of markers) {
          const reachX = (marker.width * active.scale) / 2;
          blockLeft = Math.min(blockLeft, marker.centerX - reachX);
          blockRight = Math.max(blockRight, marker.centerX + reachX);
        }
        const minShift = boundsLeft - PARTIAL_STACKED_OUTSET - blockLeft;
        const maxShift = Math.max(minShift, chartRight - PARTIAL_PANE_EDGE - blockRight);
        const left = clampWorklet(toLeft, minShift, maxShift);
        const right = clampWorklet(toRight, minShift, maxShift);
        const leftClear = Math.min(reach, Math.abs(active.centerX + left - fingerX));
        const rightClear = Math.min(reach, Math.abs(active.centerX + right - fingerX));
        const goLeft = leftClear === rightClear ? Math.abs(left) <= Math.abs(right) : leftClear > rightClear;
        for (const marker of markers) marker.centerX += goLeft ? left : right;
      } else {
        const leftFits = active.centerX + toLeft - half >= boundsLeft;
        const rightFits = active.centerX + toRight + half <= boundsRight;
        const shift =
          leftFits && (!rightFits || -toLeft <= toRight)
            ? toLeft
            : rightFits
              ? toRight
              : -toLeft <= toRight
                ? toLeft
                : toRight;
        for (const marker of markers) marker.centerX += shift;
      }
    }
  }

  let labelX = clampWorklet(fingerX - labelWidth / 2, zoneLeft, Math.max(zoneLeft, zoneRight - labelWidth));
  if (labelTop + labelHeight > thumbTop) {
    const leftX = fingerX - NATIVE_PARTIAL_THUMB_HALF_WIDTH - labelWidth;
    const rightX = fingerX + NATIVE_PARTIAL_THUMB_HALF_WIDTH;
    if (leftX >= boundsLeft) labelX = leftX;
    else if (rightX + labelWidth <= boundsRight) labelX = rightX;
  }

  return {
    markers,
    markerTop: rowTop + (activeHeight - PARTIAL_MARKER_HEIGHT) / 2,
    rowPitch,
    labelTop,
    labelX,
  };
}

function isNativeBracketPreviewYVisible(value: number, frame: NativeChartFrame): boolean {
  'worklet';
  return isNativeMainPaneVisible(frame) && value >= frame.mainPane.top && value <= frame.mainPane.bottom;
}

export function NativePartialMarker({
  activeColor,
  axisCharacterWidth,
  dragState,
  layout,
  markerIndex,
  axisFont,
}: {
  activeColor: SharedValue<string>;
  axisCharacterWidth: number;
  dragState: NativeBracketDragSharedValues;
  layout: SharedValue<NativePartialScaleLayout>;
  markerIndex: number;
  axisFont: ReturnType<typeof Skia.Font>;
}) {
  // The slot after the percentages is the Scale button, empty unless the line offers it.
  const inactiveMarkerFill = getNativeDarkLabelBackgroundColor();
  const text = useDerivedValue(() => layout.value.markers[markerIndex]?.text ?? '');
  const markerWidth = useDerivedValue(() => layout.value.markers[markerIndex]?.width ?? 0);
  const markerCenterX = useDerivedValue(() => layout.value.markers[markerIndex]?.centerX ?? -1000);
  const markerTop = useDerivedValue(
    () => layout.value.markerTop + (layout.value.markers[markerIndex]?.row ?? 0) * layout.value.rowPitch,
  );
  const markerX = useDerivedValue(() => markerCenterX.value - markerWidth.value / 2);
  const markerTextX = useDerivedValue(
    () => markerCenterX.value - Math.ceil(text.value.length * axisCharacterWidth) / 2,
  );
  const markerBaselineY = useDerivedValue(() => markerTop.value + 13);
  const isActive = useDerivedValue(
    () => dragState.activePartialEnabled.value && layout.value.markers[markerIndex]?.isActive === true,
  );
  // Solid bracket colour with dark text, the drag's own axis tag styling, so
  // the selected chip and the price it applies to read as one thing.
  const markerFill = useDerivedValue(() => (isActive.value ? activeColor.value : inactiveMarkerFill));
  const markerBorderColor = useDerivedValue(() => (isActive.value ? activeColor.value : 'rgba(160, 166, 176, 0.45)'));
  const markerTextColor = useDerivedValue<string>(() =>
    isActive.value ? DEFAULT_TRADE_LINE_FILLED_SEGMENT_TEXT_COLOR : NATIVE_PRICE_AXIS_TAG_TEXT_COLOR,
  );
  const markerTransform = useDerivedValue(() => {
    const scale = layout.value.markers[markerIndex]?.scale ?? 1;
    const centerY = markerTop.value + PARTIAL_MARKER_HEIGHT / 2;
    return [
      { translateX: markerCenterX.value },
      { translateY: centerY },
      { scale },
      { translateX: -markerCenterX.value },
      { translateY: -centerY },
    ];
  });
  const markerOpacity = useDerivedValue(() => {
    if (!dragState.activeObjectId.value || !dragState.activePartialEnabled.value || !text.value) return 0;
    return isActive.value ? 1 : NATIVE_PARTIAL_INACTIVE_MARKER_OPACITY;
  });

  return (
    <Group opacity={markerOpacity} transform={markerTransform}>
      <RoundedRect
        x={markerX}
        y={markerTop}
        width={markerWidth}
        height={PARTIAL_MARKER_HEIGHT}
        r={4}
        color={markerFill}
      />
      <RoundedRect
        x={markerX}
        y={markerTop}
        width={markerWidth}
        height={PARTIAL_MARKER_HEIGHT}
        r={4}
        color={markerBorderColor}
        style="stroke"
        strokeWidth={1}
      />
      <NativeAnimatedSkiaText x={markerTextX} y={markerBaselineY} text={text} font={axisFont} color={markerTextColor} />
    </Group>
  );
}

export function NativePartialBoundaryLine({
  layout,
  markerIndex,
  zoneBottom,
  zoneTop,
}: {
  layout: SharedValue<NativePartialScaleLayout>;
  markerIndex: number;
  zoneBottom: SharedValue<number>;
  zoneTop: SharedValue<number>;
}) {
  // Same layout as the chips, so a boundary line cannot sit anywhere its chip
  // does not.
  const markerX = useDerivedValue(() => {
    const marker = layout.value.markers[markerIndex];
    // A second row shares the first one's columns, and so its lines.
    return marker.row > 0 ? -1000 : marker.centerX;
  });
  const markerLineStart = useDerivedValue(() => ({ x: markerX.value, y: zoneTop.value }));
  const markerLineEnd = useDerivedValue(() => ({ x: markerX.value, y: zoneBottom.value }));

  return (
    <SkiaLine p1={markerLineStart} p2={markerLineEnd} color="rgba(200, 204, 212, 0.35)" strokeWidth={1}>
      <DashPathEffect intervals={[3, 5]} />
    </SkiaLine>
  );
}

export function AnimatedBracketDragPreview({
  dragState,
  frame,
  pricePrecision,
  resolvedPriceAxisTags,
  sharedViewport,
  axisFont,
}: {
  dragState: NativeBracketDragSharedValues;
  frame: NativeChartFrame;
  pricePrecision: number;
  resolvedPriceAxisTags: SharedValue<NativeResolvedPriceAxisTag[]>;
  sharedViewport: NativeViewportSharedValues;
  axisFont: ReturnType<typeof Skia.Font>;
}) {
  const y = useDerivedValue(() => {
    if (!dragState.activeObjectId.value) return -1000;
    return sharedPriceToNativeY(dragState.activePrice.value, sharedViewport, frame);
  });
  const color = useDerivedValue(() => dragState.activeColor.value || DEFAULT_TRADE_LINE_FILLED_SEGMENT_TEXT_COLOR);
  // The tag and zone fills sit behind text so they use the tinted button colour.
  // The price line is a hairline on a dark canvas and needs the bracket's own
  // colour, or it reads as no line at all - which is how it looked outside
  // partial mode, where the zone gave no other clue where the price was.
  const lineColor = useDerivedValue(
    () =>
      dragState.activeLineColor.value || dragState.activeColor.value || DEFAULT_TRADE_LINE_FILLED_SEGMENT_TEXT_COLOR,
  );
  const labelBackgroundColor = getNativeDarkLabelBackgroundColor();
  const lineStart = useDerivedValue(() => ({ x: frame.contentLeft, y: y.value }));
  const tagLayout = createNativeAxisLaneTagLayout(frame);
  const tagRight = tagLayout.x + tagLayout.width;
  const axisCharacterWidth = measureNativeSkiaAxisCharacterWidth(axisFont);
  // Bare price, like every other axis tag on either platform. The bracket type
  // was spelled out here and nowhere else: the line is already the bracket's
  // colour and the button that started the drag is still on screen, so the
  // prefix only bought width - the tag is the widest thing on the axis and it
  // pushed the price itself out of alignment with the tags above and below.
  const tagText = useDerivedValue(() => formatNativeTradeLinePriceWorklet(dragState.activePrice.value, pricePrecision));
  const tagWidth = useDerivedValue(() =>
    Math.max(
      tagLayout.width,
      NATIVE_PRICE_AXIS_TAG_MIN_WIDTH,
      Math.ceil(tagText.value.length * axisCharacterWidth) + NATIVE_PRICE_AXIS_TAG_PADDING_X * 2,
    ),
  );
  const tagX = useDerivedValue(() => tagRight - tagWidth.value);
  const tagTextX = useDerivedValue(() => tagX.value + (tagWidth.value - tagText.value.length * axisCharacterWidth) / 2);
  // Pinned to the drag price rather than de-overlapped against the other tags:
  // a dragged tag that drifts off the price it reports is worse than one that
  // overlaps a neighbour for the length of a drag. Still floor-clamped, so it
  // cannot ride down into the time axis - which is the one case the connector
  // below still has to draw for.
  const labelCenterY = useDerivedValue(() => {
    if (!dragState.activeObjectId.value) return -1000;
    return clampNativePriceAxisTagCenterY(
      y.value,
      PRICE_AXIS_TAG_HEIGHT,
      frame.mainPane.top,
      getNativePriceAxisTagFloor(frame),
    );
  });
  const lineEnd = useDerivedValue(() => ({ x: tagX.value, y: y.value }));
  const connectorStart = useDerivedValue(() => ({ x: tagX.value, y: y.value }));
  const connectorEnd = useDerivedValue(() => ({ x: tagX.value, y: labelCenterY.value }));
  // Only draws when the floor clamp has pulled the tag off its price.
  const connectorOpacity = useDerivedValue(() => (Math.abs(labelCenterY.value - y.value) > 2 ? 0.5 : 0));
  const labelY = useDerivedValue(() => labelCenterY.value - PRICE_AXIS_TAG_HEIGHT / 2);
  const textBaselineOffset = getNativePriceAxisSingleLineTextBaselineOffset(PRICE_AXIS_TAG_HEIGHT);
  const textY = useDerivedValue(() => labelY.value + textBaselineOffset);
  const partialPreviewOpacity = useDerivedValue(() => {
    if (!dragState.activeObjectId.value || !dragState.activePartialEnabled.value) return 0;
    if (!Number.isFinite(dragState.activeEntryPrice.value) || dragState.activeEntryPrice.value === 0) return 0;
    return isNativeBracketPreviewYVisible(y.value, frame) ? 1 : 0;
  });
  const entryY = useDerivedValue(() => sharedPriceToNativeY(dragState.activeEntryPrice.value, sharedViewport, frame));
  const zoneTop = useDerivedValue(() =>
    clampWorklet(Math.min(entryY.value, y.value), frame.mainPane.top, frame.mainPane.bottom),
  );
  const zoneBottom = useDerivedValue(() =>
    clampWorklet(Math.max(entryY.value, y.value), frame.mainPane.top, frame.mainPane.bottom),
  );
  const zoneHeight = useDerivedValue(() => Math.max(1, zoneBottom.value - zoneTop.value));
  const partialZone = useDerivedValue(() => resolveNativePartialBracketZone(frame, dragState.activeDragStartX.value));
  const zoneLeft = useDerivedValue(() => partialZone.value.zoneLeft);
  const zoneRight = useDerivedValue(() => partialZone.value.zoneRight);
  const zoneWidth = useDerivedValue(() => Math.max(1, zoneRight.value - zoneLeft.value));
  const dragOrigin = useDerivedValue(() => ({
    x: clampWorklet(dragState.activeDragStartX.value, partialZone.value.boundsLeft, partialZone.value.boundsRight),
    y: entryY.value,
  }));
  const partialLabelText = useDerivedValue(() =>
    formatNativeBracketPartialPreviewLabel({
      bracketType: dragState.activeBracketType.value,
      entryPrice: dragState.activeEntryPrice.value,
      isLong: dragState.activePositionIsLong.value,
      notional: dragState.activePositionNotional.value,
      partialPercent: dragState.activePartialPercent.value,
      price: dragState.activePrice.value,
      scaleText: dragState.activeScaleButton?.value?.selected ? dragState.activeScaleButton.value.text : undefined,
    }),
  );
  const partialLabelWidth = useDerivedValue(
    () => Math.ceil(partialLabelText.value.length * axisCharacterWidth) + PARTIAL_MARKER_PADDING_X * 2,
  );
  const partialLayout = useDerivedValue(() =>
    resolveNativePartialScaleLayout({
      boundsLeft: partialZone.value.boundsLeft,
      boundsRight: partialZone.value.boundsRight,
      characterWidth: axisCharacterWidth,
      chartRight: partialZone.value.chartRight,
      dragStartX: dragState.activeDragStartX.value,
      fingerX: dragState.activeDragCurrentX.value,
      fingerY: dragState.activeDragCurrentY.value,
      labelWidth: partialLabelWidth.value,
      paneBottom: frame.mainPane.bottom,
      paneTop: frame.mainPane.top,
      scaleButton: dragState.activeScaleButton?.value,
      scaleStep: dragState.activeScaleStep.value,
      zoneLeft: zoneLeft.value,
      zoneRight: zoneRight.value,
    }),
  );
  // The drawn zone spans the scale, smallest chip to largest.
  const armLeft = useDerivedValue(() => partialLayout.value.markers[0].centerX);
  const armRight = useDerivedValue(() => {
    let right = armLeft.value;
    for (const marker of partialLayout.value.markers) right = Math.max(right, marker.centerX);
    return right;
  });
  const armWidth = useDerivedValue(() => Math.max(1, armRight.value - armLeft.value));
  const zoneLeftOnBracket = useDerivedValue(() => ({ x: armLeft.value, y: y.value }));
  const zoneRightOnBracket = useDerivedValue(() => ({ x: armRight.value, y: y.value }));
  const partialLabelX = useDerivedValue(() => partialLayout.value.labelX);
  const partialLabelY = useDerivedValue(() => partialLayout.value.labelTop);
  const partialLabelBaselineY = useDerivedValue(() => partialLabelY.value + 15);
  const partialLabelTextX = useDerivedValue(() => partialLabelX.value + PARTIAL_MARKER_PADDING_X);
  const previewOpacity = useDerivedValue(() =>
    dragState.activeObjectId.value && isNativeBracketPreviewYVisible(y.value, frame) ? 1 : 0,
  );

  return (
    <Group opacity={previewOpacity}>
      <SkiaLine p1={lineStart} p2={lineEnd} color={lineColor} strokeWidth={1.5} style="stroke">
        <DashPathEffect intervals={[4, 4]} />
      </SkiaLine>
      <Group opacity={partialPreviewOpacity}>
        <RoundedRect x={armLeft} y={zoneTop} width={armWidth} height={zoneHeight} r={4} color={color} opacity={0.08} />
        <RoundedRect
          x={armLeft}
          y={zoneTop}
          width={armWidth}
          height={zoneHeight}
          r={4}
          color={color}
          opacity={0.5}
          style="stroke"
          strokeWidth={1}
        >
          <DashPathEffect intervals={[5, 4]} />
        </RoundedRect>
        <SkiaLine p1={dragOrigin} p2={zoneLeftOnBracket} color={color} strokeWidth={1} opacity={0.6} />
        <SkiaLine p1={dragOrigin} p2={zoneRightOnBracket} color={color} strokeWidth={1} opacity={0.6} />
        {NATIVE_BRACKET_PARTIAL_MARKER_TEXTS.slice(0, -1).map((text, index) => (
          <NativePartialBoundaryLine
            key={`partial-line-${index}-${text}`}
            layout={partialLayout}
            markerIndex={index}
            zoneBottom={zoneBottom}
            zoneTop={zoneTop}
          />
        ))}
        {(dragState.activeScaleButton
          ? [...NATIVE_BRACKET_PARTIAL_MARKER_TEXTS, 'scale']
          : NATIVE_BRACKET_PARTIAL_MARKER_TEXTS
        ).map((slot, index) => (
          <NativePartialMarker
            key={`partial-marker-${index}-${slot}`}
            activeColor={lineColor}
            axisCharacterWidth={axisCharacterWidth}
            dragState={dragState}
            layout={partialLayout}
            markerIndex={index}
            axisFont={axisFont}
          />
        ))}
        <RoundedRect
          x={partialLabelX}
          y={partialLabelY}
          width={partialLabelWidth}
          height={PARTIAL_MAIN_LABEL_HEIGHT}
          r={4}
          color={labelBackgroundColor}
        />
        <RoundedRect
          x={partialLabelX}
          y={partialLabelY}
          width={partialLabelWidth}
          height={PARTIAL_MAIN_LABEL_HEIGHT}
          r={4}
          color={color}
          style="stroke"
          strokeWidth={1}
        />
        <NativeAnimatedSkiaText
          x={partialLabelTextX}
          y={partialLabelBaselineY}
          text={partialLabelText}
          font={axisFont}
          color={NATIVE_PRICE_AXIS_TAG_TEXT_COLOR}
        />
      </Group>
      <SkiaLine p1={connectorStart} p2={connectorEnd} color={color} strokeWidth={1} opacity={connectorOpacity} />
      {/* Solid in the bracket's own colour with dark text, which is what web's
          preview tag does (ChartCore._drawBracketPreviewPriceAxisLabel) and what
          the real bracket line's tag does through `label.filled`. This drew a
          dark box with a coloured outline instead, so the one tag the user is
          actually looking at was the only one styled differently. Border and
          fill share a colour rather than dropping the border, so the box keeps
          its exact footprint. */}
      <NativePriceAxisTagBox
        x={tagX}
        y={labelY}
        width={tagWidth}
        height={PRICE_AXIS_TAG_HEIGHT}
        backgroundColor={lineColor}
        borderColor={lineColor}
      />
      <NativePriceAxisTagAnimatedText
        x={tagTextX}
        y={textY}
        text={tagText}
        maxCharacters={Number.MAX_SAFE_INTEGER}
        characterWidth={axisCharacterWidth}
        font={axisFont}
        color={DEFAULT_TRADE_LINE_FILLED_SEGMENT_TEXT_COLOR}
        characterSet="0123456789,.-:+"
      />
    </Group>
  );
}
