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

const PRICE_AXIS = 60;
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

/** The painted edges of every chip, read off the Skia nodes with the group's own scale applied. */
function drawRow(width: number, startX: number, selected: number, text: string, characterWidth: number, fingerY: number) {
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
    const [origin, , { scale }] = group.props.transform.value as [
      { translateX: number },
      unknown,
      { scale: number },
    ];
    const x = fill.props.x.value as number;
    const w = fill.props.width.value as number;
    const at = (edge: number) => origin.translateX + (edge - origin.translateX) * scale;
    return { center: at(x + w / 2), left: at(x), right: at(x + w), scale };
  });
  const activeHeight = 18 * chips[selected].scale;
  return { bottom: layout.markerTop + 9 + activeHeight / 2, chips, fingerX, frame };
}

// Full-width phones, a tablet, and split view down to a third of a tablet.
describe.each([900, 430, 390, 375, 320, 260, 220])('chips on a %ipx chart', (width) => {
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
            for (let index = 1; index < chips.length; index += 1) {
              const gap = chips[index].left - chips[index - 1].right;
              expect({ ...sample, index, gap, clear: gap >= 4 - 1e-6 }).toMatchObject({ clear: true });
            }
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
          expect(chips[5].right).toBeLessThanOrEqual(frame.priceAxisLeft);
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
          const { bottom, chips, fingerX } = drawRow(width, width - PRICE_AXIS - fromAxis, selected, 'Scale', 7, fingerY);
          const covered =
            bottom > fingerY - NATIVE_PARTIAL_THUMB_CLEARANCE + 1e-6 &&
            chips[selected].left < fingerX + NATIVE_PARTIAL_THUMB_HALF_WIDTH - 1e-6 &&
            chips[selected].right > fingerX - NATIVE_PARTIAL_THUMB_HALF_WIDTH + 1e-6;
          expect({ width, fromAxis, fingerY, selected, covered }).toMatchObject({ covered: false });
        }
      }
    }
  }
});
