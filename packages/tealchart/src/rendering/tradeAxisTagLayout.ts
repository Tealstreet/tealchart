import type { PriceLineLabelBounds } from '../types';
import type { NativePriceAxisTagCollisionSource } from '../utils/priceAxisTagLayout';

import { resolveNativePriceAxisTagStackKeepingTradeTags } from '../utils/priceAxisTagLayout';

export function isTradeAxisTag(bound: PriceLineLabelBounds): boolean {
  return !!bound.bracketOf || ['order', 'position', 'liquidation', 'alert'].includes(bound.type ?? '');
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
  const resolved = resolveNativePriceAxisTagStackKeepingTradeTags([...sources, ...readouts], minY, maxY, 2, {
    minY: sourceMinY,
    maxY,
  });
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
