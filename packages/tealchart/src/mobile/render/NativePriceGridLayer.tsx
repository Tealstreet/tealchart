import type { NativeAxisGlyph, NativeAxisGlyphMetric } from './nativeAxisLabelGlyphs';
import type { NativeChartFrame } from './nativeChartFrame';
import type { NativeChartProjection } from './nativeProjection';
import type { NativeViewportSharedValues } from './nativeSharedViewport';

import { useMemo } from 'react';

import { Glyphs, Group, Skia, Line as SkiaLine, Path as SkiaPath } from '@shopify/react-native-skia';
import { useDerivedValue } from 'react-native-reanimated';

import { clampNativePriceAxisTickLabelY, createNativeLeftAlignedAxisTextX } from '../utils/axisTickLayout';
import { createNativePriceAxisLane } from '../utils/nativePriceAxisLane';
import {
  appendNativeAxisLabelGlyphs,
  createNativeAxisGlyphMetrics,
  fitNativeAxisTextToGlyphWidthWorklet,
} from './nativeAxisLabelGlyphs';
import { getNativePriceGridSlot, getNativePriceGridSlotCount } from './nativeGridSlots';
import { formatNativePriceAxisTickWithPrecisionWorklet } from './nativePriceFormat';
import { isNativeMainPaneVisible } from './nativeSharedViewport';
import { NATIVE_ANIMATED_TEXT_CHARACTERS, NativeAnimatedSkiaText } from './nativeSkiaText';

interface NativeStaticPriceGridSlot {
  labelText: string;
  labelX: number;
  labelY: number;
  lineEnd: { x: number; y: number };
  lineStart: { x: number; y: number };
  visible: boolean;
  y: number;
}

type NativePriceGridSlotModel = NativeStaticPriceGridSlot;

function nativePriceToYFromViewport({
  frame,
  price,
  priceMax,
  priceMin,
}: {
  frame: NativeChartFrame;
  price: number;
  priceMax: number;
  priceMin: number;
}): number {
  'worklet';
  const range = priceMax - priceMin;
  if (range === 0) return frame.mainPane.top + frame.mainPane.height / 2;
  const ratio = (priceMax - price) / range;
  return frame.mainPane.top + ratio * frame.mainPane.height;
}

export function resolveNativePriceGridSlotModel({
  frame,
  glyphMetrics,
  index,
  labelLeft,
  labelMaxWidth,
  priceMax,
  priceMin,
  pricePrecision,
}: {
  frame: NativeChartFrame;
  glyphMetrics: Record<string, NativeAxisGlyphMetric>;
  index: number;
  labelLeft: number;
  labelMaxWidth: number;
  priceMax: number;
  priceMin: number;
  pricePrecision: number;
}): NativePriceGridSlotModel {
  'worklet';
  const slot = getNativePriceGridSlot({
    index,
    priceMin,
    priceMax,
    priceHeight: frame.mainPane.height,
  });
  const y = nativePriceToYFromViewport({ frame, price: slot.price, priceMax, priceMin });
  const labelText = fitNativeAxisTextToGlyphWidthWorklet(
    formatNativePriceAxisTickWithPrecisionWorklet(slot.price, slot.spacing, pricePrecision),
    labelMaxWidth,
    glyphMetrics,
  );

  return {
    labelText,
    labelX: createNativeLeftAlignedAxisTextX(labelLeft),
    labelY: clampNativePriceAxisTickLabelY(frame, y),
    lineEnd: { x: frame.priceAxisRight, y },
    lineStart: { x: frame.contentLeft, y },
    visible: isNativeMainPaneVisible(frame) && slot.visible && y >= frame.mainPane.top && y <= frame.mainPane.bottom,
    y,
  };
}

function NativeAnimatedPriceGrid({
  axisFont,
  frame,
  gridColor,
  index,
  labelLeft,
  glyphMetrics,
  labelMaxWidth,
  pricePrecision,
  sharedViewport,
  showAxisLabels,
  showGridLines,
  textColor,
}: {
  axisFont: ReturnType<typeof Skia.Font>;
  frame: NativeChartFrame;
  gridColor: string;
  index: number;
  labelLeft: number;
  glyphMetrics: Record<string, NativeAxisGlyphMetric>;
  labelMaxWidth: number;
  pricePrecision: number;
  sharedViewport: NativeViewportSharedValues;
  showAxisLabels: boolean;
  showGridLines: boolean;
  textColor: string;
}) {
  const model = useDerivedValue(() =>
    resolveNativePriceGridSlotModel({
      frame,
      index,
      labelLeft,
      glyphMetrics,
      labelMaxWidth,
      priceMax: sharedViewport.priceMax.value,
      priceMin: sharedViewport.priceMin.value,
      pricePrecision,
    }),
  );
  const opacity = useDerivedValue(() => (model.value.visible ? 1 : 0));
  const labelText = useDerivedValue(() => model.value.labelText);
  const labelX = useDerivedValue(() => model.value.labelX);
  const labelY = useDerivedValue(() => model.value.labelY);
  const lineStart = useDerivedValue(() => model.value.lineStart);
  const lineEnd = useDerivedValue(() => model.value.lineEnd);

  return (
    <Group opacity={opacity}>
      {showGridLines && <SkiaLine p1={lineStart} p2={lineEnd} color={gridColor} strokeWidth={1} />}
      {showAxisLabels && (
        <NativeAnimatedSkiaText x={labelX} y={labelY} text={labelText} font={axisFont} color={textColor} />
      )}
    </Group>
  );
}

function getNativeStaticPriceGridSlots({
  frame,
  labelLeft,
  glyphMetrics,
  labelMaxWidth,
  projection,
  pricePrecision,
  slotCount,
}: {
  frame: NativeChartFrame;
  labelLeft: number;
  glyphMetrics: Record<string, NativeAxisGlyphMetric>;
  labelMaxWidth: number;
  projection: NativeChartProjection;
  pricePrecision: number;
  slotCount: number;
}): NativeStaticPriceGridSlot[] {
  return Array.from({ length: slotCount }, (_, index) => {
    const slot = getNativePriceGridSlot({
      index,
      priceMin: projection.viewport.priceMin,
      priceMax: projection.viewport.priceMax,
      priceHeight: frame.mainPane.height,
    });
    const y = projection.priceToY(slot.price);
    const labelText = fitNativeAxisTextToGlyphWidthWorklet(
      formatNativePriceAxisTickWithPrecisionWorklet(slot.price, slot.spacing, pricePrecision),
      labelMaxWidth,
      glyphMetrics,
    );

    return {
      labelText,
      labelX: createNativeLeftAlignedAxisTextX(labelLeft),
      labelY: clampNativePriceAxisTickLabelY(frame, y),
      lineEnd: { x: frame.priceAxisRight, y },
      lineStart: { x: frame.contentLeft, y },
      visible: isNativeMainPaneVisible(frame) && slot.visible && y >= frame.mainPane.top && y <= frame.mainPane.bottom,
      y,
    };
  });
}

export function NativePriceGridLayer({
  axisFont,
  frame,
  gridColor,
  showAxisLabels = true,
  showGridLines = true,
  staticProjection,
  pricePrecision,
  sharedViewport,
  textColor,
}: {
  axisFont: ReturnType<typeof Skia.Font>;
  frame: NativeChartFrame;
  gridColor: string;
  showAxisLabels?: boolean;
  showGridLines?: boolean;
  staticProjection?: NativeChartProjection | null;
  pricePrecision: number;
  sharedViewport: NativeViewportSharedValues;
  textColor: string;
}) {
  if (!showAxisLabels && !showGridLines) return null;

  const priceAxisLane = createNativePriceAxisLane(frame);
  const labelLeft = priceAxisLane.left;
  const labelMaxWidth = priceAxisLane.width;
  const glyphMetrics = useMemo(
    () => createNativeAxisGlyphMetrics(axisFont, NATIVE_ANIMATED_TEXT_CHARACTERS),
    [axisFont],
  );
  const slotCount = getNativePriceGridSlotCount(frame.mainPane.height);
  const staticSlots = useMemo(
    () =>
      staticProjection
        ? getNativeStaticPriceGridSlots({
            frame,
            labelLeft,
            glyphMetrics,
            labelMaxWidth,
            pricePrecision,
            projection: staticProjection,
            slotCount,
          })
        : null,
    [frame, glyphMetrics, labelLeft, labelMaxWidth, pricePrecision, staticProjection, slotCount],
  );

  if (staticSlots) {
    return (
      <>
        {staticSlots.map((slot, index) => (
          <Group key={`price-grid-${index}`} opacity={slot.visible ? 1 : 0}>
            {showGridLines && <SkiaLine p1={slot.lineStart} p2={slot.lineEnd} color={gridColor} strokeWidth={1} />}
            {showAxisLabels && (
              <NativeAnimatedSkiaText
                x={slot.labelX}
                y={slot.labelY}
                text={slot.labelText}
                font={axisFont}
                color={textColor}
              />
            )}
          </Group>
        ))}
      </>
    );
  }

  // Lines carry no text, so the whole grid merges into one path built in one
  // derived value: a node per layer instead of a node per slot, and an element
  // count that no longer depends on the main pane's height. The static branch
  // above stays per-slot - being all-plain, its mount and its geometry already
  // land in the same commit.
  // Labels merge the same way the lines did, into one Glyphs node. Text cannot
  // join a path, but a fixed alphabet can be resolved to glyphs and advances
  // once, so the whole axis is one node whose element count never moves.
  if (showAxisLabels && !showGridLines) {
    return (
      <NativePriceGridLabelGlyphs
        axisFont={axisFont}
        frame={frame}
        labelLeft={labelLeft}
        glyphMetrics={glyphMetrics}
        labelMaxWidth={labelMaxWidth}
        pricePrecision={pricePrecision}
        sharedViewport={sharedViewport}
        slotCount={slotCount}
        textColor={textColor}
      />
    );
  }

  if (showGridLines && !showAxisLabels) {
    return (
      <NativePriceGridLinePath
        frame={frame}
        gridColor={gridColor}
        labelLeft={labelLeft}
        glyphMetrics={glyphMetrics}
        labelMaxWidth={labelMaxWidth}
        pricePrecision={pricePrecision}
        sharedViewport={sharedViewport}
        slotCount={slotCount}
      />
    );
  }

  return (
    <>
      {Array.from({ length: slotCount }, (_, index) => (
        <NativeAnimatedPriceGrid
          key={`price-grid-${index}`}
          axisFont={axisFont}
          frame={frame}
          gridColor={gridColor}
          index={index}
          labelLeft={labelLeft}
          glyphMetrics={glyphMetrics}
          labelMaxWidth={labelMaxWidth}
          pricePrecision={pricePrecision}
          sharedViewport={sharedViewport}
          showAxisLabels={showAxisLabels}
          showGridLines={showGridLines}
          textColor={textColor}
        />
      ))}
    </>
  );
}

/** The live price grid's lines as one stroked path. */
function NativePriceGridLinePath({
  frame,
  gridColor,
  labelLeft,
  glyphMetrics,
  labelMaxWidth,
  pricePrecision,
  sharedViewport,
  slotCount,
}: {
  frame: NativeChartFrame;
  gridColor: string;
  labelLeft: number;
  glyphMetrics: Record<string, NativeAxisGlyphMetric>;
  labelMaxWidth: number;
  pricePrecision: number;
  sharedViewport: NativeViewportSharedValues;
  slotCount: number;
}) {
  const path = useDerivedValue(() => {
    const built = Skia.Path.Make();
    for (let index = 0; index < slotCount; index += 1) {
      const model = resolveNativePriceGridSlotModel({
        frame,
        index,
        labelLeft,
        glyphMetrics,
        labelMaxWidth,
        priceMax: sharedViewport.priceMax.value,
        priceMin: sharedViewport.priceMin.value,
        pricePrecision,
      });
      if (!model.visible) continue;
      built.moveTo(model.lineStart.x, model.lineStart.y);
      built.lineTo(model.lineEnd.x, model.lineEnd.y);
    }
    return built;
  });

  return <SkiaPath path={path} color={gridColor} style="stroke" strokeWidth={1} />;
}

/** The live price axis's labels as one Glyphs node. */
function NativePriceGridLabelGlyphs({
  axisFont,
  frame,
  labelLeft,
  glyphMetrics,
  labelMaxWidth,
  pricePrecision,
  sharedViewport,
  slotCount,
  textColor,
}: {
  axisFont: ReturnType<typeof Skia.Font>;
  frame: NativeChartFrame;
  labelLeft: number;
  glyphMetrics: Record<string, NativeAxisGlyphMetric>;
  labelMaxWidth: number;
  pricePrecision: number;
  sharedViewport: NativeViewportSharedValues;
  slotCount: number;
  textColor: string;
}) {
  const glyphs = useDerivedValue(() => {
    const out: NativeAxisGlyph[] = [];
    for (let index = 0; index < slotCount; index += 1) {
      const model = resolveNativePriceGridSlotModel({
        frame,
        index,
        labelLeft,
        glyphMetrics,
        labelMaxWidth,
        priceMax: sharedViewport.priceMax.value,
        priceMin: sharedViewport.priceMin.value,
        pricePrecision,
      });
      if (!model.visible) continue;
      appendNativeAxisLabelGlyphs({
        glyphMetrics,
        out,
        text: model.labelText,
        x: model.labelX,
        y: model.labelY,
      });
    }
    return out;
  });

  return <Glyphs font={axisFont} x={0} y={0} glyphs={glyphs} color={textColor} />;
}
