import type { PriceLineLabelBounds } from '../types';
import type { NativePriceAxisTagCollisionSource } from '../utils/priceAxisTagLayout';

import { resolveNativePriceAxisTagStackKeepingTradeTags } from '../utils/priceAxisTagLayout';

export function isTradeAxisTag(bound: PriceLineLabelBounds): boolean {
  return !!bound.bracketOf || ['order', 'position', 'liquidation', 'alert'].includes(bound.type ?? '');
}

const TRADE_AXIS_TAG_GAP = 2;

interface AxisTagPlace {
  /** The price's own row, which decides the side the tag goes to. */
  lineY: number;
  centerY: number;
  height: number;
}

/**
 * The centre of a held line's tag. The layout knows only the price the line left, so the tag steps aside
 * here: next to the last-price tag, on its own line's side unless only the other one fits the scale.
 */
export function placeHeldAxisTag(
  held: AxisTagPlace,
  lastPrice: AxisTagPlace | null,
  scale: { top: number; bottom: number } | null,
): number {
  if (!lastPrice) return held.centerY;
  const reach = (held.height + lastPrice.height) / 2 + TRADE_AXIS_TAG_GAP;
  if (Math.abs(held.centerY - lastPrice.centerY) >= reach) return held.centerY;
  const above = lastPrice.centerY - reach;
  const below = lastPrice.centerY + reach;
  const fitsAbove = !scale || above - held.height / 2 >= scale.top;
  const fitsBelow = !scale || below + held.height / 2 <= scale.bottom;
  if (held.lineY < lastPrice.lineY) return fitsAbove || !fitsBelow ? above : below;
  return fitsBelow || !fitsAbove ? below : above;
}

/** Shares native's bounded packing; only axis geometry changes, never chart-label geometry. */
export function layoutTradeAxisTags(
  bounds: PriceLineLabelBounds[],
  minY: number,
  maxY: number,
  readouts: readonly NativePriceAxisTagCollisionSource[] = [],
  sourceMinY = minY,
  paneId = bounds[0]?.targetPaneId ?? 'main',
) {
  const lines = bounds.filter((bound) => bound.axisTagOverflowCount === undefined);
  const sources: NativePriceAxisTagCollisionSource[] = lines
    .filter((bound) => !bound.floatingLabel)
    .map((bound) => ({
      id: bound.lineId,
      originalY: bound.originalY,
      height: bound.height,
      fixed: bound.fixed,
      priority: bound.priority,
      role: isTradeAxisTag(bound) ? 'trade' : undefined,
      ownerTagId: bound.bracketOf?.lineId,
    }));
  const resolved = resolveNativePriceAxisTagStackKeepingTradeTags(
    [...sources, ...readouts],
    minY,
    maxY,
    TRADE_AXIS_TAG_GAP,
    {
      minY: sourceMinY,
      maxY,
    },
  );
  const scopedOverflowIds = new Map(
    resolved
      .filter((tag) => tag.overflowCount !== undefined)
      .map((tag) => [tag.id, `${tag.id}:${JSON.stringify(paneId)}`]),
  );
  for (const tag of resolved) {
    if (tag.collapsedInto) tag.collapsedInto = scopedOverflowIds.get(tag.collapsedInto)!;
    tag.id = scopedOverflowIds.get(tag.id) ?? tag.id;
  }
  const byId = new Map(resolved.map((tag) => [tag.id, tag]));
  for (const bound of lines) {
    const tag = byId.get(bound.lineId);
    if (!tag) continue;
    bound.adjustedY = tag.centerY;
    bound.axisTagHidden = tag.hidden;
    bound.axisTagCollapsedInto = tag.collapsedInto;
  }
  const overflowBounds: PriceLineLabelBounds[] = [];
  for (const tag of resolved) {
    if (tag.overflowCount === undefined) continue;
    const first = lines.find((bound) => bound.axisTagCollapsedInto === tag.id);
    if (!first) continue;
    const overflow: PriceLineLabelBounds = {
      lineId: tag.id,
      price: first.price,
      originalY: first.originalY,
      adjustedY: tag.centerY,
      height: tag.height,
      width: Math.max(...lines.filter((bound) => bound.axisTagCollapsedInto === tag.id).map((bound) => bound.width)),
      color: first.color,
      label: { ...first.label, primaryText: `+${tag.overflowCount}`, secondaryText: undefined },
      lineStyle: 'solid',
      type: 'price',
      renderLineOnCanvas: true,
      targetPaneId: paneId,
      axisTagOverflowCount: tag.overflowCount,
    };
    const existing = bounds.find((bound) => bound.lineId === tag.id && bound.axisTagOverflowCount !== undefined);
    overflowBounds.push(existing ? Object.assign(existing, overflow) : overflow);
  }
  bounds.splice(0, bounds.length, ...lines, ...overflowBounds);
  return resolved;
}
