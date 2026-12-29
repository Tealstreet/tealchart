import type { ReactElement, ReactNode } from 'react';
import type { NativeBracketDragSharedValues } from '../interaction/nativeOemsDragState';

import { matchFont, Line as SkiaLine } from '@shopify/react-native-skia';
import { describe, expect, it } from 'vitest';

import { PARTIAL_BRACKET_MARKER_INTERVAL } from '../../interaction/partialBrackets';
import {
  resolveNativePartialBracketScaleStep,
  resolveNativePartialBracketZone,
} from '../interaction/nativePartialBracketZone';

import {
  AnimatedBracketDragPreview,
  formatNativeBracketPartialPreviewLabel,
  NativePartialBoundaryLine,
  NativePartialMarker,
  NATIVE_BRACKET_PARTIAL_MARKER_TEXTS,
  NATIVE_BRACKET_PARTIAL_SCALE_PERCENTS,
  NATIVE_PARTIAL_ACTIVE_MARKER_SCALE,
  NATIVE_PARTIAL_INACTIVE_MARKER_OPACITY,
  NATIVE_PARTIAL_THUMB_CLEARANCE,
  NATIVE_PARTIAL_THUMB_HALF_WIDTH,
  resolveNativePartialScaleLayout,
} from './NativeBracketDragPreviewLayer';
import { createNativeChartFrameFromPanes } from './nativeChartFrame';
import { NativePriceAxisTagAnimatedText, NativePriceAxisTagBox } from './NativePriceAxisTag';
import { DEFAULT_TRADE_LINE_FILLED_SEGMENT_TEXT_COLOR } from '../../constants';

function shared<T>(value: T) {
  return { value };
}

function walkElements(node: ReactNode, visitor: (element: ReactElement) => void): void {
  if (node === null || node === undefined || typeof node === 'boolean') return;
  if (Array.isArray(node)) {
    for (const child of node) walkElements(child, visitor);
    return;
  }
  if (typeof node !== 'object' || !('props' in node)) return;

  const element = node as ReactElement;
  visitor(element);
  walkElements(element.props.children as ReactNode, visitor);
}

function collectElementsByType(root: ReactNode, type: unknown): ReactElement[] {
  const elements: ReactElement[] = [];
  walkElements(root, (element) => {
    if (element.type === type) elements.push(element);
  });
  return elements;
}

const frame = createNativeChartFrameFromPanes({
  dimensions: {
    width: 390,
    height: 420,
    margins: { bottom: 32, left: 62, right: 90, top: 24 },
  },
  panes: [{ id: 'main', type: 'main', top: 24, height: 364, yMin: 63000, yMax: 64000 }],
});

const wideFrame = createNativeChartFrameFromPanes({
  dimensions: {
    width: 560,
    height: 420,
    margins: { bottom: 32, left: 62, right: 160, top: 24 },
  },
  panes: [{ id: 'main', type: 'main', top: 24, height: 364, yMin: 63000, yMax: 64000 }],
});

const sharedViewport = {
  startTime: shared(0),
  endTime: shared(100),
  priceMin: shared(63000),
  priceMax: shared(64000),
};

function bracketDragState(): NativeBracketDragSharedValues {
  return {
    activeObjectId: shared('position-btc'),
    activeObjectType: shared('position'),
    activeBracketType: shared('tp'),
    activePrice: shared(63777),
    activeEntryPrice: shared(63500),
    activeDragStartX: shared(270),
    activeDragCurrentX: shared(270),
    activeDragStartY: shared(200),
    activeDragCurrentY: shared(200),
    activePositionNotional: shared(2500),
    activePositionIsLong: shared(true),
    activePartialPercent: shared(100),
    activePartialEnabled: shared(false),
    activeScaleStep: shared(55),
    activeColor: shared('#12c48b'),
    activeLineColor: shared('#f97316'),
  };
}

describe('partial scale layout', () => {
  const CHAR = 6.6;
  const MARKER_HEIGHT = 18;
  const LABEL_HEIGHT = 22;
  const activeHeight = MARKER_HEIGHT * NATIVE_PARTIAL_ACTIVE_MARKER_SCALE;

  function layoutFor(fingerX: number, fingerY: number, dragStartX: number, labelWidth = 170, layoutFrame = frame) {
    const zone = resolveNativePartialBracketZone(layoutFrame, dragStartX);
    return {
      zone,
      layout: resolveNativePartialScaleLayout({
        ...zone,
        characterWidth: CHAR,
        dragStartX,
        fingerX,
        fingerY,
        labelWidth,
        paneBottom: layoutFrame.mainPane.bottom,
        paneTop: layoutFrame.mainPane.top,
        scaleStep: resolveNativePartialBracketScaleStep(layoutFrame, dragStartX),
      }),
    };
  }

  function activeChipRect(layout: ReturnType<typeof resolveNativePartialScaleLayout>) {
    const active = layout.markers.find((marker) => marker.isActive)!;
    const width = active.width * NATIVE_PARTIAL_ACTIVE_MARKER_SCALE;
    const top = layout.markerTop + MARKER_HEIGHT / 2 - activeHeight / 2;
    return { left: active.centerX - width / 2, right: active.centerX + width / 2, top, bottom: top + activeHeight };
  }

  // The thumb covers the touch point and everything below it.
  function underThumb(rect: { left: number; right: number; bottom: number }, fingerX: number, fingerY: number) {
    return (
      rect.bottom > fingerY - NATIVE_PARTIAL_THUMB_CLEARANCE &&
      rect.left < fingerX + NATIVE_PARTIAL_THUMB_HALF_WIDTH &&
      rect.right > fingerX - NATIVE_PARTIAL_THUMB_HALF_WIDTH
    );
  }

  it('stacks the selected chip and the pill above the finger, the chip nearest it', () => {
    const { layout } = layoutFor(270, 250, 270);
    const chip = activeChipRect(layout);

    expect(chip.bottom).toBeLessThanOrEqual(250 - NATIVE_PARTIAL_THUMB_CLEARANCE);
    expect(layout.labelTop + LABEL_HEIGHT).toBeLessThanOrEqual(chip.top);
  });

  // The chips used to go below the finger on a downward drag, under the thumb.
  it('stays above the finger whichever way the drag goes', () => {
    for (const fingerY of [140, 250, 380]) {
      expect(activeChipRect(layoutFor(270, fingerY, 270).layout).bottom).toBeLessThanOrEqual(
        fingerY - NATIVE_PARTIAL_THUMB_CLEARANCE,
      );
    }
  });

  it('sits the selected chip directly above the finger at both ends of the scale', () => {
    // Room for the whole row left of the start, as on a phone's open chart.
    const start = 330;
    for (const fingerX of [start, start - 4 * PARTIAL_BRACKET_MARKER_INTERVAL]) {
      const active = layoutFor(fingerX, 250, start, 170, wideFrame).layout.markers.find((marker) => marker.isActive)!;
      expect(active.centerX).toBe(fingerX);
    }
  });

  it('never puts the selected chip under the thumb, at any finger position', () => {
    for (const layoutFrame of [frame, wideFrame]) {
      const { mainPane } = layoutFrame;
      for (const dragStartX of [layoutFrame.contentLeft + 20, 160, layoutFrame.priceAxisLeft - 12]) {
        const step = resolveNativePartialBracketScaleStep(layoutFrame, dragStartX);
        // Both ends of the scale, between bands, and past either end.
        const fingerXs = [dragStartX + 60, dragStartX, dragStartX - step / 2, dragStartX - 2 * step, dragStartX - 4 * step];
        for (const rawX of fingerXs) {
          const fingerX = Math.max(0, rawX);
          for (let fingerY = mainPane.top; fingerY <= mainPane.bottom; fingerY += 4) {
            const { layout, zone } = layoutFor(fingerX, fingerY, dragStartX, 170, layoutFrame);
            const chip = activeChipRect(layout);
            const sample = { dragStartX, fingerX, fingerY };

            expect({ ...sample, covered: underThumb(chip, fingerX, fingerY) }).toEqual({ ...sample, covered: false });
            expect(chip.top).toBeGreaterThanOrEqual(mainPane.top);
            expect(chip.bottom).toBeLessThanOrEqual(mainPane.bottom);
            expect(chip.left).toBeGreaterThanOrEqual(zone.boundsLeft - 8);
            expect(chip.right).toBeLessThanOrEqual(zone.boundsRight + 8);
          }
        }
      }
    }
  });

  it('moves the pill off the thumb when it has to drop below the finger', () => {
    const fingerY = frame.mainPane.top + 50;
    for (const fingerX of [160, 260]) {
      const { layout } = layoutFor(fingerX, fingerY, 260, 90);
      expect(layout.labelTop).toBeGreaterThan(fingerY);
      expect(
        underThumb({ left: layout.labelX, right: layout.labelX + 90, bottom: layout.labelTop + LABEL_HEIGHT }, fingerX, fingerY),
      ).toBe(false);
    }
  });

  it('never draws the chips and the pill on top of each other, at any pane height', () => {
    for (let paneBottom = 60; paneBottom <= 420; paneBottom += 20) {
      for (let fingerY = 0; fingerY <= paneBottom; fingerY += 10) {
        const layout = resolveNativePartialScaleLayout({
          boundsLeft: 8,
          boundsRight: 380,
          chartRight: 440,
          characterWidth: CHAR,
          dragStartX: 300,
          fingerX: 300,
          fingerY,
          labelWidth: 170,
          paneBottom,
          paneTop: 0,
          scaleStep: PARTIAL_BRACKET_MARKER_INTERVAL,
          zoneLeft: 80,
          zoneRight: 380,
        });
        const chip = activeChipRect(layout);
        const overlaps = chip.top < layout.labelTop + LABEL_HEIGHT && layout.labelTop < chip.bottom;
        expect({ fingerY, overlaps, paneBottom }).toEqual({ fingerY, overlaps: false, paneBottom });
      }
    }
  });
});

describe('AnimatedBracketDragPreview', () => {
  it('formats position partial previews with PnL and distance context', () => {
    expect(
      formatNativeBracketPartialPreviewLabel({
        bracketType: 'tp',
        entryPrice: 100,
        isLong: true,
        notional: 1_000,
        partialPercent: 50,
        price: 110,
      }),
    ).toBe('+$50.00 | 50% Partial TP | +10.00%');
  });

  it('formats order partial previews without fake PnL', () => {
    expect(
      formatNativeBracketPartialPreviewLabel({
        bracketType: 'sl',
        entryPrice: 100,
        isLong: true,
        notional: 0,
        partialPercent: 75,
        price: 90,
      }),
    ).toBe('75% Partial SL | -10.00%');
  });

  it('emits a live bracket price-axis tag label while dragging TP or SL', () => {
    const layer = AnimatedBracketDragPreview({
      axisFont: matchFont({ fontSize: 11 }),
      dragState: bracketDragState(),
      frame,
      pricePrecision: 0,
      resolvedPriceAxisTags: shared([]),
      sharedViewport,
    });
    const labels = collectElementsByType(layer, NativePriceAxisTagAnimatedText);

    expect(labels).toHaveLength(1);
    expect(labels[0].props.text.value).toBe('63,777');
    expect(labels[0].props.maxCharacters).toBeGreaterThanOrEqual('63,777'.length);
  });

  // Web's preview tag fills solid with the bracket colour and writes dark text
  // on it (ChartCore._drawBracketPreviewPriceAxisLabel), and so does the real
  // bracket line's tag via `label.filled`. This one drew a dark box with a
  // coloured outline, which made the tag the user is actually watching the only
  // one styled differently.
  it('fills the drag tag with the bracket colour rather than outlining a dark box', () => {
    const layer = AnimatedBracketDragPreview({
      axisFont: matchFont({ fontSize: 11 }),
      dragState: bracketDragState(),
      frame,
      pricePrecision: 0,
      resolvedPriceAxisTags: shared([]),
      sharedViewport,
    });
    const boxes = collectElementsByType(layer, NativePriceAxisTagBox);
    const labels = collectElementsByType(layer, NativePriceAxisTagAnimatedText);

    expect(boxes).toHaveLength(1);
    expect(boxes[0].props.backgroundColor.value).toBe('#f97316');
    expect(boxes[0].props.borderColor.value).toBe('#f97316');
    expect(labels[0].props.color).toBe(DEFAULT_TRADE_LINE_FILLED_SEGMENT_TEXT_COLOR);
  });

  // The button fill is tinted down to sit behind label text, so stroking the
  // price line with it left the drag with no visible line at all.
  it('strokes the drag price line with the bracket colour, not the tinted button fill', () => {
    const layer = AnimatedBracketDragPreview({
      axisFont: matchFont({ fontSize: 11 }),
      dragState: bracketDragState(),
      frame,
      pricePrecision: 0,
      resolvedPriceAxisTags: shared([]),
      sharedViewport,
    });
    const lines = collectElementsByType(layer, SkiaLine);
    const priceLine = lines[0];

    expect(priceLine.props.color.value).toBe('#f97316');
    expect(priceLine.props.strokeWidth).toBeGreaterThan(1);
  });

  it('includes partial bracket context in the live drag preview label', () => {
    const dragState = bracketDragState();
    dragState.activePartialEnabled.value = true;
    dragState.activePartialPercent.value = 75;
    dragState.activeDragCurrentX.value = 325;

    const layer = AnimatedBracketDragPreview({
      axisFont: matchFont({ fontSize: 11 }),
      dragState,
      frame: wideFrame,
      pricePrecision: 0,
      resolvedPriceAxisTags: shared([]),
      sharedViewport,
    });
    const labels = collectElementsByType(layer, NativePriceAxisTagAnimatedText);
    const markers = collectElementsByType(layer, NativePartialMarker);
    const boundaries = collectElementsByType(layer, NativePartialBoundaryLine);

    expect(labels).toHaveLength(1);
    expect(labels[0].props.text.value).toBe('63,777');
    expect(labels[0].props.maxCharacters).toBe(Number.MAX_SAFE_INTEGER);
    expect(labels[0].props.characterSet).not.toContain('%');
    expect(markers).toHaveLength(NATIVE_BRACKET_PARTIAL_MARKER_TEXTS.length);
    expect(markers.map((marker) => `${NATIVE_BRACKET_PARTIAL_SCALE_PERCENTS[marker.props.markerIndex]}%`)).toEqual([
      '10%',
      '25%',
      '50%',
      '75%',
      '100%',
    ]);
    expect(boundaries).toHaveLength(NATIVE_BRACKET_PARTIAL_MARKER_TEXTS.length - 1);
  });

  describe('partial chips', () => {
    function renderChips(layerFrame: typeof frame, dragState: NativeBracketDragSharedValues) {
      const layer = AnimatedBracketDragPreview({
        axisFont: matchFont({ fontSize: 11 }),
        dragState,
        frame: layerFrame,
        pricePrecision: 0,
        resolvedPriceAxisTags: shared([]),
        sharedViewport,
      });
      const markers = collectElementsByType(layer, NativePartialMarker);
      const boundaries = collectElementsByType(layer, NativePartialBoundaryLine);
      return () => ({
        boundaries: boundaries.map((boundary) => {
          const line = NativePartialBoundaryLine(boundary.props as Parameters<typeof NativePartialBoundaryLine>[0]);
          return line.props.p1.value.x as number;
        }),
        chips: markers.map((marker) => {
          const group = NativePartialMarker(marker.props as Parameters<typeof NativePartialMarker>[0]);
          const [fill, , text] = group.props.children as ReactElement[];
          return {
            x: fill.props.x.value as number,
            fill: fill.props.color.value as string,
            opacity: group.props.opacity.value as number,
            scale: (group.props.transform.value as Array<Record<string, number>>)[2].scale,
            textColor: text.props.color.value as string,
          };
        }),
      });
    }

    function startedPartialDrag(layerFrame = frame) {
      const dragState = bracketDragState();
      dragState.activePartialEnabled.value = true;
      dragState.activeScaleStep.value = resolveNativePartialBracketScaleStep(
        layerFrame,
        dragState.activeDragStartX.value,
      );
      return dragState;
    }

    it('run left to right, smallest first, and hold still while the finger moves', () => {
      const dragState = startedPartialDrag();
      const read = renderChips(frame, dragState);
      const startX = dragState.activeDragStartX.value;
      const samples = [-160, -60, -10, 0, 10, 60, 160].map((offset) => {
        dragState.activeDragCurrentX.value = startX + offset;
        return read();
      });

      for (const sample of samples) {
        expect(sample.chips.map((chip) => chip.x)).toEqual(samples[0].chips.map((chip) => chip.x));
        expect(sample.boundaries).toEqual(samples[0].boundaries);
      }
      for (let index = 1; index < samples[0].chips.length; index += 1) {
        expect(samples[0].chips[index].x).toBeGreaterThan(samples[0].chips[index - 1].x);
      }
    });

    it('fill, enlarge and darken the text of the selected chip and dim the rest', () => {
      const dragState = startedPartialDrag(wideFrame);
      dragState.activeDragCurrentX.value = dragState.activeDragStartX.value - 2 * PARTIAL_BRACKET_MARKER_INTERVAL;
      const { chips } = renderChips(wideFrame, dragState)();

      expect(chips.map((chip) => chip.scale)).toEqual([1, 1, NATIVE_PARTIAL_ACTIVE_MARKER_SCALE, 1, 1]);
      expect(chips[2]).toMatchObject({ fill: '#f97316', opacity: 1, textColor: DEFAULT_TRADE_LINE_FILLED_SEGMENT_TEXT_COLOR });
      for (const index of [0, 1, 3, 4]) {
        expect(chips[index].opacity).toBe(NATIVE_PARTIAL_INACTIVE_MARKER_OPACITY);
        expect(chips[index].fill).not.toBe('#f97316');
      }
    });

    it('adds Scale right of 100% while the line offers it, and selects only one chip', () => {
      const dragState = startedPartialDrag(wideFrame);
      dragState.activeScaleButton = shared({ text: 'Scale', travelRight: 100, selected: true });
      dragState.activeDragCurrentX.value = dragState.activeDragStartX.value + PARTIAL_BRACKET_MARKER_INTERVAL;
      const { chips } = renderChips(wideFrame, dragState)();
      expect(chips.map((chip) => chip.scale)).toEqual([1, 1, 1, 1, 1, NATIVE_PARTIAL_ACTIVE_MARKER_SCALE]);
      expect(chips[5].x).toBeGreaterThan(chips[4].x);

      dragState.activeScaleButton = shared(null);
      expect(renderChips(wideFrame, dragState)().chips[5].opacity).toBe(0);
    });

    // Deriving the bands in the preview re-read the live frame, so a resize
    // mid-drag could move them under a still finger.
    it('keep the step the drag began with when the frame changes', () => {
      const dragState = startedPartialDrag();
      const heldStep = dragState.activeScaleStep.value;
      const resizedFrame = createNativeChartFrameFromPanes({
        dimensions: { width: 900, height: 420, margins: { bottom: 32, left: 62, right: 90, top: 24 } },
        panes: [{ id: 'main', type: 'main', top: 24, height: 364, yMin: 63000, yMax: 64000 }],
      });
      dragState.activeDragCurrentX.value = dragState.activeDragStartX.value - heldStep;
      const { chips } = renderChips(resizedFrame, dragState)();

      expect(dragState.activeScaleStep.value).toBe(heldStep);
      expect(chips.map((chip) => chip.scale)).toEqual([1, 1, 1, NATIVE_PARTIAL_ACTIVE_MARKER_SCALE, 1]);
    });
  });

  it('uses the compact bracket label when partial mode is full size', () => {
    const dragState = bracketDragState();
    dragState.activePartialEnabled.value = true;
    dragState.activePartialPercent.value = 100;

    const layer = AnimatedBracketDragPreview({
      axisFont: matchFont({ fontSize: 11 }),
      dragState,
      frame,
      pricePrecision: 0,
      resolvedPriceAxisTags: shared([]),
      sharedViewport,
    });
    const labels = collectElementsByType(layer, NativePriceAxisTagAnimatedText);

    expect(labels).toHaveLength(1);
    expect(labels[0].props.text.value).toBe('63,777');
  });
});
