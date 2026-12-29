import type { PriceLineLabelBounds } from '../types';

import { describe, expect, it } from 'vitest';

import { computeProjectedPriceLineLabelBounds } from './priceLineLayout';
import { layoutTradeAxisTags, placeHeldAxisTag } from './tradeAxisTagLayout';

function tag(lineId: string, y: number, type: PriceLineLabelBounds['type'] = 'order'): PriceLineLabelBounds {
  return {
    lineId,
    price: y,
    originalY: y,
    adjustedY: y,
    width: 80,
    height: 17,
    color: '#fff',
    label: { primaryText: lineId },
    type,
    lineStyle: 'solid',
  };
}

describe('web trade axis layout', () => {
  it('packs prices behind the top bar into the visible band without admitting off-pane prices', () => {
    const lines = Array.from({ length: 12 }, (_, index) => ({
      id: `order-${index}`,
      price: 10 + index / 10,
      type: 'order' as const,
      color: '#fff',
      label: { primaryText: 'Buy' },
      lineStyle: 'solid' as const,
    }));
    lines.push({ ...lines[0], id: 'off-pane', price: -100 });
    const bounds = computeProjectedPriceLineLabelBounds(
      lines,
      {
        panes: [
          {
            id: 'main',
            type: 'main',
            heightRatio: 1,
            yMin: 0,
            yMax: 200,
            fixedRange: false,
            top: 0,
            bottom: 200,
            height: 200,
          },
        ],
        mainPaneTop: 24,
        priceToY: (price) => price,
      },
      { font: () => '11px Arial', width: () => 80, height: () => 17 },
    );
    expect(bounds.some((bound) => bound.lineId === 'off-pane')).toBe(false);
    const visible = bounds.filter((bound) => !bound.axisTagHidden).sort((a, b) => a.adjustedY - b.adjustedY);
    expect(visible.some((bound) => bound.axisTagOverflowCount !== undefined)).toBe(true);
    for (let index = 0; index < visible.length; index++) {
      expect(visible[index].adjustedY - visible[index].height / 2).toBeGreaterThanOrEqual(24);
      expect(visible[index].adjustedY + visible[index].height / 2).toBeLessThanOrEqual(200);
      if (index)
        expect(visible[index].adjustedY - visible[index].height / 2).toBeGreaterThanOrEqual(
          visible[index - 1].adjustedY + visible[index - 1].height / 2,
        );
    }
    const represented = bounds.filter((bound) => bound.type === 'order');
    expect(represented).toHaveLength(12);
    expect(represented.filter((bound) => !bound.axisTagHidden).map((bound) => bound.price)).toEqual(
      represented
        .filter((bound) => !bound.axisTagHidden)
        .map((bound) => bound.price)
        .sort((a, b) => a - b),
    );
  });

  it('packs each trade kind and collapses once per edge around the last trade', () => {
    const bounds = [
      ...Array.from({ length: 12 }, (_, index) => tag(`upper-${index}`, 30)),
      { ...tag('last-trade', 100, 'price'), fixed: true, height: 20 },
      ...Array.from({ length: 12 }, (_, index) => tag(`lower-${index}`, 160)),
      tag('position', 32, 'position'),
      tag('liquidation', 33, 'liquidation'),
      tag('alert', 165, 'alert'),
      { ...tag('tp', 167, 'price'), bracketOf: { lineId: 'position', bracketType: 'tp' as const } },
    ];
    const originals = bounds.map((bound) => [bound.lineId, bound.price, bound.originalY]);
    const resolved = layoutTradeAxisTags(bounds, 20, 180, [
      { id: 'readout-top', originalY: 30, height: 12, role: 'readout' },
      { id: 'readout-bottom', originalY: 160, height: 12, role: 'readout' },
    ]);
    const readouts = resolved.filter((bound) => bound.id.startsWith('readout'));
    expect(readouts).toHaveLength(2);
    expect(readouts.every((bound) => bound.hidden)).toBe(true);
    expect(bounds.filter((bound) => bound.axisTagOverflowCount !== undefined)).toHaveLength(2);
    for (const [id, price, originalY] of originals) {
      const bound = bounds.find((bound) => bound.lineId === id)!;
      expect([bound.price, bound.originalY]).toEqual([price, originalY]);
      if (bound.axisTagHidden) expect(bound.axisTagCollapsedInto).toBeDefined();
    }
    const visible = bounds.filter((bound) => !bound.axisTagHidden).sort((a, b) => a.adjustedY - b.adjustedY);
    expect(visible[0].adjustedY - visible[0].height / 2).toBeGreaterThanOrEqual(20);
    expect(visible.at(-1)!.adjustedY + visible.at(-1)!.height / 2).toBeLessThanOrEqual(180);
    for (let index = 1; index < visible.length; index++) {
      expect(visible[index].adjustedY - visible[index].height / 2).toBeGreaterThanOrEqual(
        visible[index - 1].adjustedY + visible[index - 1].height / 2,
      );
    }
    expect(resolved.find((bound) => bound.id === 'tp')?.ownerTagId).toBe('position');
  });

  it('drops readouts and removes gaps before collapsing any trade tag', () => {
    const bounds = Array.from({ length: 5 }, (_, index) => tag(`order-${index}`, 50));
    const resolved = layoutTradeAxisTags(
      bounds,
      0,
      85,
      Array.from({ length: 5 }, (_, index) => ({
        id: `readout-${index}`,
        originalY: 50,
        height: 12,
        role: 'readout' as const,
      })),
    );
    expect(bounds.every((bound) => !bound.axisTagHidden && bound.axisTagOverflowCount === undefined)).toBe(true);
    const readouts = resolved.filter((bound) => bound.id.startsWith('readout'));
    expect(readouts).toHaveLength(5);
    expect(readouts.every((bound) => bound.hidden)).toBe(true);
    expect(bounds.map((bound) => bound.adjustedY)).toEqual([8.5, 25.5, 42.5, 59.5, 76.5]);
  });
  it('scopes overflow membership to the resolved pane, including fallback pane IDs', () => {
    const panes = [
      {
        id: 'main',
        type: 'main' as const,
        heightRatio: 0.5,
        yMin: 0,
        yMax: 100,
        fixedRange: false,
        top: 0,
        bottom: 60,
        height: 60,
      },
      {
        id: 'study',
        type: 'indicator' as const,
        heightRatio: 0.5,
        yMin: 0,
        yMax: 100,
        fixedRange: false,
        top: 60,
        bottom: 120,
        height: 60,
      },
    ];
    const lines = ['main', 'study', 'missing'].flatMap((targetPaneId) =>
      Array.from({ length: 8 }, (_, index) => ({
        id: `${targetPaneId}-${index}`,
        price: 50,
        type: 'order' as const,
        targetPaneId,
        color: '#fff',
        label: { primaryText: `${index}` },
        lineStyle: 'solid' as const,
      })),
    );
    const bounds = computeProjectedPriceLineLabelBounds(
      lines,
      {
        panes,
        priceToY: (_price, pane) => pane.top + 30,
      },
      { font: () => '11px Arial', width: () => 80, height: () => 17 },
    );
    const triggers = bounds.filter((bound) => bound.axisTagOverflowCount !== undefined);
    expect(triggers).toHaveLength(2);
    expect(new Set(triggers.map((bound) => bound.lineId)).size).toBe(2);
    for (const trigger of triggers) {
      const members = bounds.filter((bound) => bound.axisTagCollapsedInto === trigger.lineId);
      expect(members).toHaveLength(trigger.axisTagOverflowCount!);
      expect(members.every((member) => member.targetPaneId === trigger.targetPaneId)).toBe(true);
      expect(trigger.targetPaneId).toBe(trigger.lineId.includes('study') ? 'study' : 'main');
    }
    const originalIds = triggers.map((bound) => bound.lineId).sort();
    for (const pane of panes) {
      const paneBounds = bounds.filter((bound) => bound.targetPaneId === pane.id);
      layoutTradeAxisTags(paneBounds, pane.top, pane.bottom, [], pane.top, pane.id);
      expect(
        paneBounds.filter((bound) => bound.axisTagOverflowCount !== undefined).map((bound) => bound.lineId),
      ).toEqual(originalIds.filter((id) => id.includes(pane.id)));
    }
  });
});

// The last-price tag is 26 px high, the held one 18 px, and they keep 2 px between them.
const LAST = { lineY: 100, centerY: 100, height: 26 };
const SCALE = { top: 0, bottom: 400 };
const held = (lineY: number, offset = 0) => ({ lineY, centerY: lineY + offset, height: 18 });

describe('placeHeldAxisTag', () => {
  it.each([
    ['clear above', 70, 70],
    ['just clear above', 76, 76],
    ['just touching above', 77, 76],
    ['above', 99, 76],
    ['at the same price', 100, 124],
    ['below', 101, 124],
    ['clear below', 125, 125],
  ])('%s', (_name, lineY, expected) => {
    expect(placeHeldAxisTag(held(lineY), LAST, SCALE)).toBe(expected);
  });

  it('goes to the side of its line, wherever the tag stood when the drag began', () => {
    expect(placeHeldAxisTag(held(98, -22), LAST, SCALE)).toBe(76);
    expect(placeHeldAxisTag(held(110, -22), LAST, SCALE)).toBe(124);
  });

  it.each([
    ['top', { top: 70, bottom: 400 }, 99, 124],
    ['bottom', { top: 0, bottom: 130 }, 101, 76],
  ])('takes the other side at the %s of the scale', (_edge, edge, lineY, expected) => {
    expect(placeHeldAxisTag(held(lineY), LAST, edge)).toBe(expected);
  });

  it('keeps its own side on a scale with room for neither', () => {
    expect(placeHeldAxisTag(held(99), LAST, { top: 80, bottom: 120 })).toBe(76);
  });

  it('stays put with no last-price tag, and needs no scale', () => {
    expect(placeHeldAxisTag(held(100, 5), null, SCALE)).toBe(105);
    expect(placeHeldAxisTag(held(99), LAST, null)).toBe(76);
  });
});
