import type { BracketDragPreviewState } from './bracketDragPreview';

import { describe, expect, it } from 'vitest';

import { drawBracketDragPreview } from './bracketDragPreview';

const CHIP_TEXTS = ['10%', '25%', '50%', '75%', '100%'];
const PANE = { top: 0, bottom: 300 };

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function gapBetween(a: Box, b: Box): number {
  return Math.max(a.left - b.right, b.left - a.right, a.top - b.bottom, b.top - a.bottom);
}

/** The chip boxes the web preview strokes, in order, and the pill's box. */
function draw(chartWidth: number, dragStartX: number, selected: number, text: string, price = 90, entryPrice = 100) {
  const chips: (Box & { text: string; fontSize: number })[] = [];
  const strokes: Box[] = [];
  const texts = [...CHIP_TEXTS, text];
  const target = {
    font: '',
    measureText: (value: string) => ({ width: value.length * 0.6 * parseFloat(target.font) }),
    strokeRect: (x: number, y: number, width: number, height: number) =>
      strokes.push({ left: x, right: x + width, top: y, bottom: y + height }),
    fillText: (value: string) => {
      if (chips.length < texts.length && value === texts[chips.length]) {
        chips.push({ ...strokes[strokes.length - 1], text: value, fontSize: parseFloat(target.font) });
      }
    },
  };
  const ctx = new Proxy(target, {
    get: (object, key) => Reflect.get(object, key) ?? (() => undefined),
  }) as unknown as CanvasRenderingContext2D;
  const isScale = selected === 5;
  const state: BracketDragPreviewState = {
    type: 'sl',
    positionId: 'position',
    price,
    entryPrice,
    partialPercent: 100,
    partialEnabled: true,
    dragStartX,
    dragCurrentX: isScale ? dragStartX + 30 : dragStartX - (4 - selected) * 55,
    positionData: { notional: 0, isLong: true } as BracketDragPreviewState['positionData'],
    color: '#f97316',
    scale: { step: 55, text, selected: isScale },
  };
  drawBracketDragPreview(ctx, state, {
    chartWidth,
    font: 'sans-serif',
    mainPane: PANE,
    priceToY: (value) => (110 - value) * 10,
  });
  return { chips, pill: strokes[strokes.length - 1] };
}

describe.each([1200, 390, 260, 140, 110])('web TP/SL chips on a %ipx plot', (chartWidth) => {
  it.each(['Scale', 'Skalieren', 'Масштабировать'])('keep a gap and stay on the chart with "%s"', (text) => {
    for (const startX of [10, chartWidth / 2, chartWidth - 10]) {
      for (let selected = 0; selected <= 5; selected += 1) {
        const { chips } = draw(chartWidth, startX, selected, text);
        expect(chips.map((chip) => chip.text)).toEqual([...CHIP_TEXTS, text]);
        chips.forEach((chip, index) => {
          for (const other of chips.slice(index + 1)) expect(gapBetween(chip, other)).toBeGreaterThanOrEqual(4 - 1e-6);
          expect(chip.left).toBeGreaterThanOrEqual(-1e-6);
          expect(chip.right).toBeLessThanOrEqual(chartWidth + 1e-6);
        });
      }
    }
  });
});

it('stacks web chips only when one row would be too small, inside the pane and off the pill', () => {
  const rows = (chips: Box[]) => new Set(chips.map((chip) => Math.round((chip.top + chip.bottom) / 2))).size;
  expect(rows(draw(200, 150, 4, 'Scale').chips)).toBe(1);
  for (let price = 80.5; price <= 109.5; price += 0.5) {
    if (price === 95) continue;
    const { chips, pill } = draw(130, 100, 4, 'Scale', price, 95);
    expect(rows(chips)).toBe(2);
    for (const chip of chips) {
      expect(chip.fontSize).toBeGreaterThanOrEqual(8);
      expect(chip.top).toBeGreaterThanOrEqual(PANE.top);
      expect(chip.bottom).toBeLessThanOrEqual(PANE.bottom);
      expect({ price, gap: gapBetween(chip, pill) >= 0 }).toEqual({ price, gap: true });
    }
  }
});
