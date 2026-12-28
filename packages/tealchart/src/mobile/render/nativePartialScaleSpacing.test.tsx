import type { ReactElement } from 'react';
import type { NativeBracketDragSharedValues } from '../interaction/nativeOemsDragState';

import { describe, expect, it } from 'vitest';

import { PARTIAL_BRACKET_MARKER_INTERVAL } from '../../interaction/partialBrackets';
import {
  resolveNativePartialBracketScaleStep,
  resolveNativePartialBracketZone,
} from '../interaction/nativePartialBracketZone';
import {
  NATIVE_PARTIAL_ACTIVE_MARKER_SCALE,
  NATIVE_PARTIAL_THUMB_CLEARANCE,
  NATIVE_PARTIAL_THUMB_HALF_WIDTH,
  NativePartialMarker,
  resolveNativePartialScaleLayout,
} from './NativeBracketDragPreviewLayer';
import { createNativeChartFrameFromPanes } from './nativeChartFrame';

const PRICE_AXIS = 68;
const PANE_BOTTOM = 388;
const PILL_HEIGHT = 22;
const FINGER_Y = 300;
const CHIPS = [0, 1, 2, 3, 4, 5];

function shared<T>(value: T) {
  return { value };
}

function frameOf(width: number) {
  return createNativeChartFrameFromPanes({
    dimensions: { width, height: 420, margins: { bottom: 32, left: 0, right: PRICE_AXIS, top: 0 } },
    panes: [{ id: 'main', type: 'main', top: 0, height: 388, yMin: 1, yMax: 2 }],
  });
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Clear space between two boxes, sideways or up and down; negative where they overlap. */
function gapBetween(a: Box, b: Box): number {
  return Math.max(a.left - b.right, b.left - a.right, a.top - b.bottom, b.top - a.bottom);
}

function smallestGap(boxes: Box[]): number {
  let smallest = Infinity;
  boxes.forEach((a, index) => {
    for (const b of boxes.slice(index + 1)) smallest = Math.min(smallest, gapBetween(a, b));
  });
  return smallest;
}

/** The painted edges of every chip, read off the Skia nodes with the group's own scale applied. */
function drawRow(
  width: number,
  startX: number,
  selected: number,
  text: string,
  characterWidth: number,
  fingerY: number,
) {
  const frame = frameOf(width);
  const scaleStep = resolveNativePartialBracketScaleStep(frame, startX);
  const isScale = selected === 5;
  const fingerX = isScale ? startX + PARTIAL_BRACKET_MARKER_INTERVAL / 2 : startX - (4 - selected) * scaleStep;
  const layout = resolveNativePartialScaleLayout({
    ...resolveNativePartialBracketZone(frame, startX),
    characterWidth,
    dragStartX: startX,
    fingerX,
    fingerY,
    labelWidth: 150,
    paneBottom: frame.mainPane.bottom,
    paneTop: frame.mainPane.top,
    scaleButton: { text, selected: isScale },
    scaleStep,
  });
  const dragState = {
    activeObjectId: shared('position'),
    activePartialEnabled: shared(true),
  } as unknown as NativeBracketDragSharedValues;
  const chips = CHIPS.map((markerIndex) => {
    const group = NativePartialMarker({
      activeColor: shared('#f97316') as never,
      axisCharacterWidth: characterWidth,
      axisFont: {} as never,
      dragState,
      layout: shared(layout) as never,
      markerIndex,
    });
    const fill = (group.props.children as ReactElement[])[0];
    const [origin, { translateY }, { scale }] = group.props.transform.value as [
      { translateX: number },
      { translateY: number },
      { scale: number },
    ];
    const y = fill.props.y.value as number;
    const atY = (edge: number) => translateY + (edge - translateY) * scale;
    const x = fill.props.x.value as number;
    const w = fill.props.width.value as number;
    const at = (edge: number) => origin.translateX + (edge - origin.translateX) * scale;
    return {
      center: at(x + w / 2),
      left: at(x),
      right: at(x + w),
      top: atY(y),
      bottom: atY(y + (fill.props.height as number)),
      scale,
    };
  });
  return { chips, fingerX, frame, labelTop: layout.labelTop };
}

// A tablet, full-width phones, narrow windows, and a phone split side by side (half its width).
describe.each([900, 430, 390, 375, 320, 300, 260, 220, 195, 187.5, 180])('chips on a %fpx chart', (width) => {
  const plotRight = width - PRICE_AXIS;
  const starts = [10, plotRight / 2, plotRight - 60, plotRight - 20, plotRight - 4];

  describe.each(['Scale', 'Skalieren', 'Масштабировать'])('with "%s"', (text) => {
    it.each([6, 6.6, 7.2])('never touch, whichever is selected, at %f px per character', (characterWidth) => {
      for (const startX of starts) {
        for (const fingerY of [FINGER_Y, 20]) {
          for (const selected of CHIPS) {
            const { chips } = drawRow(width, startX, selected, text, characterWidth, fingerY);
            const sample = { startX, fingerY, selected };
            const base = chips[selected === 0 ? 1 : 0].scale;
            expect({ ...sample, growth: chips[selected].scale / base }).toEqual({
              ...sample,
              growth: expect.closeTo(NATIVE_PARTIAL_ACTIVE_MARKER_SCALE, 6),
            });
            const gap = smallestGap(chips);
            expect({ ...sample, gap, clear: gap >= 4 - 1e-6 }).toMatchObject({ clear: true });
          }
        }
      }
    });

    it('stay on the plot and hold still while the selection moves', () => {
      for (const startX of starts) {
        const rows = CHIPS.map((selected) => drawRow(width, startX, selected, text, 6.6, FINGER_Y));
        const centers = rows[0].chips.map((chip) => chip.center);
        for (const { chips, frame } of rows) {
          chips.forEach((chip, index) => expect(chip.center).toBeCloseTo(centers[index], 6));
          expect(chips[0].left).toBeGreaterThanOrEqual(frame.contentLeft);
          expect(Math.max(...chips.map((chip) => chip.right))).toBeLessThanOrEqual(frame.priceAxisLeft);
        }
      }
    });
  });
});

it('keeps the chips full size on a full-width phone', () => {
  for (const width of [375, 390, 430]) {
    for (const startX of [10, 160, width - PRICE_AXIS - 4]) {
      const { chips } = drawRow(width, startX, 4, 'Scale', 6.6, FINGER_Y);
      chips.forEach((chip, index) =>
        expect(chip.scale).toBeCloseTo(index === 4 ? NATIVE_PARTIAL_ACTIVE_MARKER_SCALE : 1, 6),
      );
    }
  }
});

it('keeps the selected chip off the thumb beside the price axis, at any height', () => {
  for (const width of [375, 390, 430]) {
    for (const fromAxis of [4, 20, 40, 60]) {
      for (let fingerY = 0; fingerY <= 388; fingerY += 4) {
        for (const selected of CHIPS) {
          const { chips, fingerX } = drawRow(width, width - PRICE_AXIS - fromAxis, selected, 'Scale', 7, fingerY);
          const covered =
            chips[selected].bottom > fingerY - NATIVE_PARTIAL_THUMB_CLEARANCE + 1e-6 &&
            chips[selected].left < fingerX + NATIVE_PARTIAL_THUMB_HALF_WIDTH - 1e-6 &&
            chips[selected].right > fingerX - NATIVE_PARTIAL_THUMB_HALF_WIDTH + 1e-6;
          expect({ width, fromAxis, fingerY, selected, covered }).toMatchObject({ covered: false });
        }
      }
    }
  }
});

describe('two rows on a chart too narrow for one', () => {
  const rowsOf = (chips: Box[]) => new Set(chips.map((chip) => Math.round((chip.top + chip.bottom) / 2))).size;
  const drawNarrow = (width: number, selected: number, fingerY: number, fromAxis = 20) =>
    drawRow(width, width - PRICE_AXIS - fromAxis, selected, 'Scale', 7, fingerY);

  it('keeps one row while its text stays at 80% or more, and is never smaller than that down to 187px', () => {
    for (let width = 187; width <= 430; width += 1) {
      const { chips } = drawNarrow(width, 4, FINGER_Y);
      expect({ width, readable: chips[0].scale >= 0.8 }).toEqual({ width, readable: true });
      if (width >= 320) expect({ width, rows: rowsOf(chips) }).toEqual({ width, rows: 1 });
      if (width <= 300) expect({ width, rows: rowsOf(chips) }).toEqual({ width, rows: 2 });
    }
  });

  it('puts 10, 25 and 50 over 75, 100 and Scale', () => {
    const { chips } = drawNarrow(195, 4, FINGER_Y);
    for (const column of [0, 1, 2]) {
      expect(chips[column].center).toBeCloseTo(chips[column + 3].center, 6);
      expect(chips[column].bottom).toBeLessThan(chips[column + 3].top);
    }
  });

  it('stays on the chart and off the pill at every finger height', () => {
    for (const width of [180, 187.5, 195, 260]) {
      for (const fromAxis of [4, 20, 60]) {
        for (let fingerY = 0; fingerY <= PANE_BOTTOM; fingerY += 4) {
          for (const selected of CHIPS) {
            const { chips, fingerX, labelTop } = drawNarrow(width, selected, fingerY, fromAxis);
            // Too near the top there is no clear spot for the block, only a least covered one.
            const chip = chips[selected];
            const under =
              Math.min(chip.right, fingerX + NATIVE_PARTIAL_THUMB_HALF_WIDTH) -
              Math.max(chip.left, fingerX - NATIVE_PARTIAL_THUMB_HALF_WIDTH);
            const readable =
              chip.bottom <= fingerY - NATIVE_PARTIAL_THUMB_CLEARANCE + 1e-6 || under < (chip.right - chip.left) / 2;
            const onPill = chips.some((chip) => chip.top < labelTop + PILL_HEIGHT && chip.bottom > labelTop);
            const inside = chips.every(
              (chip) => chip.left >= 0 && chip.right <= width && chip.top >= 0 && chip.bottom <= PANE_BOTTOM,
            );
            const pillInside = labelTop >= 0 && labelTop + PILL_HEIGHT <= PANE_BOTTOM;
            const touching = smallestGap(chips) < 4 - 1e-6;
            expect({
              width,
              fromAxis,
              fingerY,
              selected,
              inside,
              onPill,
              pillInside,
              readable,
              touching,
            }).toMatchObject({
              inside: true,
              onPill: false,
              pillInside: true,
              readable: true,
              touching: false,
            });
          }
        }
      }
    }
  });

  it('clears the thumb wherever the block fits above it', () => {
    for (const width of [180, 187.5, 195, 260]) {
      for (let fingerY = 100; fingerY <= PANE_BOTTOM; fingerY += 2) {
        for (const selected of CHIPS) {
          const { chips } = drawNarrow(width, selected, fingerY);
          const lowest = Math.max(...chips.map((chip) => chip.bottom));
          expect(lowest).toBeLessThanOrEqual(fingerY - NATIVE_PARTIAL_THUMB_CLEARANCE + 1e-6);
        }
      }
    }
  });
});
