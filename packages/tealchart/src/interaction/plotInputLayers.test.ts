import { describe, expect, it } from 'vitest';

import { isPointOnCandle, plotHoverShowsPointer, plotTapLayerOrder, resolvePlotDragStart, resolvePlotTap } from './plotInputLayers';

const none = { drawingTool: false, label: false, drawing: false, candle: false };

describe('resolvePlotTap', () => {
  it.each([
    // hits, tradeLinesInFront -> target, tradeLinesInFront, labelActs
    ['empty canvas, trades in front', {}, true, 'canvas', true, false],
    ['empty canvas, candles on top', {}, false, 'canvas', false, false],
    ['a candle alone raises candles', { candle: true }, true, 'candle', false, false],
    ['a candle alone, already on top', { candle: true }, false, 'candle', false, false],
    ['a label alone raises labels without acting', { label: true }, false, 'label', true, false],
    ['a label alone, in front, acts', { label: true }, true, 'label', true, true],
    ['overlap, label on top: it acts, order kept', { label: true, candle: true }, true, 'label', true, true],
    ['overlap, candle on top: it claims, order kept', { label: true, candle: true }, false, 'candle', false, false],
    ['a drawing over a candle claims it', { drawing: true, candle: true }, true, 'drawing', true, false],
    ['raised candles cover a drawing', { drawing: true, candle: true }, false, 'candle', false, false],
    ['a label covers a drawing', { label: true, drawing: true }, true, 'label', true, true],
    ['an armed tool takes every tap', { drawingTool: true, label: true, candle: true }, true, 'drawingTool', true, false],
  ] as const)('%s', (_rule, hits, inFront, target, nextInFront, labelActs) => {
    expect(resolvePlotTap({ ...none, ...hits }, inFront)).toEqual({ target, tradeLinesInFront: nextInFront, labelActs });
  });

  it('orders the claiming layers by the layer selection, as they paint', () => {
    expect(plotTapLayerOrder(true)).toEqual(['drawingTool', 'label', 'drawing', 'candle']);
    expect(plotTapLayerOrder(false)).toEqual(['drawingTool', 'candle', 'label', 'drawing']);
  });
});

describe('resolvePlotDragStart', () => {
  const noDrag = { drawingTool: false, label: false, lineBody: false, drawing: false };
  it.each([
    ['nothing under the press pans the canvas', {}, 'canvas'],
    ['a label drags its order, over a drawing', { label: true, drawing: true }, 'label'],
    ['a label outranks a TP/SL band', { label: true, lineBody: true }, 'label'],
    ['a TP/SL band outranks a drawing', { lineBody: true, drawing: true }, 'lineBody'],
    ['a drawing alone starts its edit', { drawing: true }, 'drawing'],
    ['an armed tool draws from every press', { drawingTool: true, label: true }, 'drawingTool'],
  ] as const)('%s', (_rule, hits, target) => {
    expect(resolvePlotDragStart({ ...noDrag, ...hits })).toBe(target);
  });
});

describe('plotHoverShowsPointer', () => {
  it.each([
    ['a label', 'label', 'label', false, true],
    ['a drawing', 'drawing', 'canvas', false, true],
    ['a TP/SL band over canvas', 'canvas', 'lineBody', false, true],
    ['a candle to aim at, with something to re-order', 'candle', 'canvas', true, true],
    ['a candle on a plain or zoomed-out chart', 'candle', 'canvas', false, false],
    ['empty canvas', 'canvas', 'canvas', true, false],
    ['an armed tool', 'drawingTool', 'drawingTool', true, false],
  ] as const)('%s', (_rule, tap, drag, candlesAreTargets, pointer) => {
    expect(plotHoverShowsPointer(tap, drag, candlesAreTargets)).toBe(pointer);
  });
});

describe('isPointOnCandle', () => {
  const candle = { centerX: 50, bodyWidth: 8, highY: 20, lowY: 80 };

  it('covers the candle column from high to low and nothing outside it', () => {
    expect(isPointOnCandle(50, 20, candle)).toBe(true);
    expect(isPointOnCandle(54, 80, candle)).toBe(true);
    expect(isPointOnCandle(50, 19, candle)).toBe(false);
    expect(isPointOnCandle(50, 81, candle)).toBe(false);
    expect(isPointOnCandle(55, 50, candle)).toBe(false);
  });

  it('keeps one pixel of a flat candle', () => {
    expect(isPointOnCandle(50, 41, { ...candle, highY: 40, lowY: 40 })).toBe(true);
  });
});
