import type { BracketDragPreviewState } from './bracketDragPreview';

import { describe, expect, it } from 'vitest';

import { drawBracketDragPreview } from './bracketDragPreview';

const CHIP_TEXTS = ['10%', '25%', '50%', '75%', '100%'];

/** The chip boxes the web preview strokes, left to right, with the label each one holds. */
function drawnChips(chartWidth: number, dragStartX: number, selected: number, text: string) {
  const boxes: { left: number; right: number; text: string }[] = [];
  let box = { left: 0, right: 0 };
  const texts = [...CHIP_TEXTS, text];
  const target = {
    font: '',
    measureText: (value: string) => ({ width: value.length * 0.6 * parseFloat(target.font) }),
    strokeRect: (x: number, _y: number, width: number) => (box = { left: x, right: x + width }),
    fillText: (value: string) => {
      if (boxes.length < texts.length && value === texts[boxes.length]) boxes.push({ ...box, text: value });
    },
  };
  const ctx = new Proxy(target, {
    get: (object, key) => Reflect.get(object, key) ?? (() => undefined),
  }) as unknown as CanvasRenderingContext2D;
  const isScale = selected === 5;
  const state: BracketDragPreviewState = {
    type: 'sl',
    positionId: 'position',
    price: 90,
    entryPrice: 100,
    partialPercent: 100,
    partialEnabled: true,
    dragStartX,
    dragCurrentX: isScale ? dragStartX + 30 : dragStartX - (4 - selected) * 55,
    positionData: { notional: 0, isLong: true } as BracketDragPreviewState['positionData'],
    color: '#f97316',
    scale: { step: 55, text, selected: isScale },
  };
  drawBracketDragPreview(ctx, state, { chartWidth, font: 'sans-serif', priceToY: (price) => (100 - price) * 10 });
  return boxes;
}

describe.each([1200, 390, 260])('web TP/SL chips on a %ipx chart', (chartWidth) => {
  it.each(['Scale', 'Skalieren', 'Масштабировать'])('keep a gap and stay on the chart with "%s"', (text) => {
    for (const startX of [10, chartWidth / 2, chartWidth - 10]) {
      for (let selected = 0; selected <= 5; selected += 1) {
        const boxes = drawnChips(chartWidth, startX, selected, text);
        expect(boxes.map((box) => box.text)).toEqual([...CHIP_TEXTS, text]);
        for (let index = 1; index < boxes.length; index += 1) {
          expect(boxes[index].left - boxes[index - 1].right).toBeGreaterThanOrEqual(4 - 1e-6);
        }
        expect(boxes[0].left).toBeGreaterThanOrEqual(-1e-6);
        expect(boxes[5].right).toBeLessThanOrEqual(chartWidth + 1e-6);
      }
    }
  });
});
