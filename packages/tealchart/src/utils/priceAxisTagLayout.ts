/** A host may project prices under chrome while packing their tags in a smaller visible band. */
export interface PriceAxisTagSourceRange {
  minY: number;
  maxY: number;
}

export interface NativePriceAxisTagCollisionSource {
  id: string;
  originalY: number;
  height: number;
  priority?: number;
  fixed?: boolean;
  /** Trade tags (orders, positions and their TP/SL) are guaranteed a place on the canvas; readouts give way first. */
  role?: 'trade' | 'readout';
  /** A TP/SL tag's order or position tag: the order its "+N" picker row selects. */
  ownerTagId?: string;
}

export interface NativeResolvedPriceAxisTag {
  id: string;
  originalY: number;
  centerY: number;
  height: number;
  fixed?: boolean;
  /** Not drawn and not hit: a readout or price-line tag dropped for an overflowing stack, or a collapsed trade tag. */
  hidden?: true;
  /** A trade tag collapsed into the "+N" tag with this id. */
  collapsedInto?: string;
  /** A trade tag: an order's or position's, or one of their TP/SL. A drawn one selects its order. */
  trade?: true;
  /** A TP/SL tag's order or position tag. */
  ownerTagId?: string;
  /** Set on a "+N" tag: how many trade tags it collapses. */
  overflowCount?: number;
}

/** The "+N" tag that collapses the trade tags an overflowing axis cannot hold. */
export const NATIVE_TRADE_AXIS_TAG_OVERFLOW_ID_PREFIX = 'tradeTagOverflow:';

/**
 * Keep a tag's whole box inside the plot, whatever its priority.
 *
 * `fixed` means the other tags give way to this one - the last-trade tag holds
 * the price while the rest stack around it. It has never meant the tag may
 * leave the chart, but it was reading that way: a two-line countdown tag near
 * the low of the range spilled past the plot into the time axis, where the
 * settings gear then drew over its countdown.
 *
 * Web bounds every label this way already, in
 * `TealchartRenderer.calculatePriceLineLabelBounds`.
 */
export function clampNativePriceAxisTagCenterY(centerY: number, height: number, minY: number, maxY: number): number {
  'worklet';
  return Math.max(minY + height / 2, Math.min(maxY - height / 2, centerY));
}

/**
 * The floor only. Deliberately not the ceiling: a stack that cannot fit above a
 * fixed tag is allowed to run past the top, and the existing overflow passes
 * depend on that to avoid overlapping the tag they are stacking around. Below
 * is different - that is where the time axis is.
 */
export function clampNativePriceAxisTagBottom(centerY: number, height: number, maxY: number): number {
  'worklet';
  return Math.min(centerY, maxY - height / 2);
}

/**
 * Two tags are in the same run when the lower one is already sitting on the
 * upper one's edge, which is what the stacking passes leave behind.
 */
function isNativePriceAxisTagPackedAgainst(
  previous: { centerY: number; height: number },
  current: { centerY: number; height: number },
  gap: number,
): boolean {
  'worklet';
  return current.centerY - current.height / 2 <= previous.centerY + previous.height / 2 + gap + 0.001;
}

interface NativeStackedPriceAxisTag {
  id: string;
  originalY: number;
  centerY: number;
  height: number;
  priority: number;
  fixed: boolean;
}

function compareNativeStackedPriceAxisTags(a: NativeStackedPriceAxisTag, b: NativeStackedPriceAxisTag): number {
  'worklet';
  return a.centerY - b.centerY || a.originalY - b.originalY || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

export function resolveNativePriceAxisTagStack(
  sources: readonly NativePriceAxisTagCollisionSource[],
  minY: number,
  maxY: number,
  gap = 2,
  sourceRange?: PriceAxisTagSourceRange,
): NativeResolvedPriceAxisTag[] {
  'worklet';
  if (sources.length === 0) return [];

  const sorted: NativeStackedPriceAxisTag[] = sources
    .filter(
      (source) => source.originalY >= (sourceRange?.minY ?? minY) && source.originalY <= (sourceRange?.maxY ?? maxY),
    )
    .map((source) => ({
      id: source.id,
      originalY: source.originalY,
      centerY:
        source.fixed === true && !sourceRange
          ? clampNativePriceAxisTagBottom(source.originalY, source.height, maxY)
          : clampNativePriceAxisTagCenterY(source.originalY, source.height, minY, maxY),
      height: source.height,
      priority: source.priority ?? 0,
      fixed: source.fixed === true,
    }))
    .sort((a, b) => {
      if (sourceRange && a.originalY !== b.originalY) return a.originalY - b.originalY;
      if (a.centerY !== b.centerY) return a.centerY - b.centerY;
      if (a.originalY !== b.originalY) return a.originalY - b.originalY;
      if (a.priority !== b.priority) return b.priority - a.priority;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
  if (sorted.length === 0) return [];

  const resolved: NativeStackedPriceAxisTag[] = [];
  let cluster: NativeStackedPriceAxisTag[] = [];
  // The lowest bottom edge of the tags gathered so far, kept as they join.
  let clusterBottom = 0;

  const flushCluster = () => {
    if (cluster.length === 0) return;
    if (cluster.length === 1) {
      resolved.push(cluster[0]);
      cluster = [];
      return;
    }

    let anchorIndex = 0;
    for (let index = 1; index < cluster.length; index += 1) {
      const anchor = cluster[anchorIndex];
      const candidate = cluster[index];
      if (
        (candidate.fixed && !anchor.fixed) ||
        (candidate.fixed === anchor.fixed &&
          (candidate.priority > anchor.priority ||
            (candidate.priority === anchor.priority && candidate.centerY < anchor.centerY)))
      ) {
        anchorIndex = index;
      }
    }

    const anchor = cluster[anchorIndex];
    const above = cluster.slice(0, anchorIndex).reverse();
    const below = cluster.slice(anchorIndex + 1);

    let currentTop = anchor.centerY - anchor.height / 2;
    for (let index = 0; index < above.length; index += 1) {
      const tag = above[index];
      if (!tag.fixed) tag.centerY = currentTop - gap - tag.height / 2;
      currentTop = tag.centerY - tag.height / 2;
    }

    let currentBottom = anchor.centerY + anchor.height / 2;
    for (let index = 0; index < below.length; index += 1) {
      const tag = below[index];
      if (!tag.fixed) tag.centerY = currentBottom + gap + tag.height / 2;
      currentBottom = tag.centerY + tag.height / 2;
    }

    resolved.push(...cluster);
    cluster = [];
  };

  for (let index = 0; index < sorted.length; index += 1) {
    const tag = sorted[index];
    const tagBottom = tag.originalY + tag.height / 2;
    if (cluster.length === 0) {
      cluster.push(tag);
      clusterBottom = tagBottom;
      continue;
    }

    const tagTop = tag.originalY - tag.height / 2;
    if (tagTop <= clusterBottom + gap) {
      cluster.push(tag);
      clusterBottom = Math.max(clusterBottom, tagBottom);
    } else {
      flushCluster();
      cluster.push(tag);
      clusterBottom = tagBottom;
    }
  }
  flushCluster();

  resolved.sort(compareNativeStackedPriceAxisTags);

  for (let index = 1; index < resolved.length; index += 1) {
    const previous = resolved[index - 1];
    const current = resolved[index];
    const minCenter = previous.centerY + previous.height / 2 + current.height / 2 + gap;
    if (current.centerY < minCenter && !current.fixed) current.centerY = minCenter;
  }

  // Each movable tag stays between the fixed tags either side of it. This pass moves only
  // movable tags, so one walk can carry the fixed tag above and look ahead to the one below.
  let segmentTop = minY;
  let nextFixedIndex = -1;
  for (let index = 0; index < resolved.length; index += 1) {
    if (resolved[index].fixed) {
      segmentTop = resolved[index].centerY + resolved[index].height / 2 + gap;
      continue;
    }

    if (nextFixedIndex < index) {
      nextFixedIndex = index + 1;
      while (nextFixedIndex < resolved.length && !resolved[nextFixedIndex].fixed) nextFixedIndex += 1;
    }
    const segmentBottom =
      nextFixedIndex < resolved.length
        ? resolved[nextFixedIndex].centerY - resolved[nextFixedIndex].height / 2 - gap
        : maxY;

    const minCenter = segmentTop + resolved[index].height / 2;
    const maxCenter = segmentBottom - resolved[index].height / 2;
    resolved[index].centerY = Math.min(Math.max(resolved[index].centerY, minCenter), maxCenter);
  }

  // Only the run packed against the overflowing edge gives way. Shifting every
  // tag moved ones that had the axis to themselves, so a lone order tag ended
  // up a slot below its own line because something else was crowded elsewhere.
  const last = resolved[resolved.length - 1];
  const bottomOverflow = last.centerY + last.height / 2 - maxY;
  if (bottomOverflow > 0) {
    for (let index = resolved.length - 1; index >= 0; index -= 1) {
      if (index < resolved.length - 1 && !isNativePriceAxisTagPackedAgainst(resolved[index], resolved[index + 1], gap))
        break;
      if (!resolved[index].fixed) resolved[index].centerY -= bottomOverflow;
    }
  }

  for (let index = resolved.length - 2; index >= 0; index -= 1) {
    const next = resolved[index + 1];
    const current = resolved[index];
    const maxCenter = next.centerY - next.height / 2 - current.height / 2 - gap;
    if (current.centerY > maxCenter && !current.fixed) current.centerY = maxCenter;
  }

  const first = resolved[0];
  const topOverflow = minY - (first.centerY - first.height / 2);
  if (topOverflow > 0) {
    for (let index = 0; index < resolved.length; index += 1) {
      if (index > 0 && !isNativePriceAxisTagPackedAgainst(resolved[index - 1], resolved[index], gap)) break;
      if (!resolved[index].fixed) resolved[index].centerY += topOverflow;
    }
  }

  for (let index = 1; index < resolved.length; index += 1) {
    const previous = resolved[index - 1];
    const current = resolved[index];
    const minCenter = previous.centerY + previous.height / 2 + current.height / 2 + gap;
    if (current.centerY < minCenter && !current.fixed) {
      current.centerY = minCenter;
    }
  }

  // A pass reads nothing but the tags' order and centres. An overflowing stack can move
  // tags and move them back, reporting a change while landing where it began; every pass
  // after that would repeat it, so the loop stops there (TEAL-388).
  const passStartTags: NativeStackedPriceAxisTag[] = [];
  const passStartCenters: number[] = [];
  for (let pass = 0; pass < resolved.length; pass += 1) {
    let changed = false;
    for (let index = 0; index < resolved.length; index += 1) {
      passStartTags[index] = resolved[index];
      passStartCenters[index] = resolved[index].centerY;
    }

    resolved.sort(compareNativeStackedPriceAxisTags);

    for (let index = 1; index < resolved.length; index += 1) {
      const previous = resolved[index - 1];
      const current = resolved[index];
      const minCurrentCenter = previous.centerY + previous.height / 2 + current.height / 2 + gap;
      if (current.centerY >= minCurrentCenter) continue;

      if (!current.fixed) {
        current.centerY = minCurrentCenter;
        changed = true;
      } else if (!previous.fixed) {
        previous.centerY = current.centerY - current.height / 2 - gap - previous.height / 2;
        changed = true;
      }
    }

    resolved.sort(compareNativeStackedPriceAxisTags);

    for (let index = resolved.length - 2; index >= 0; index -= 1) {
      const current = resolved[index];
      const next = resolved[index + 1];
      const maxCurrentCenter = next.centerY - next.height / 2 - gap - current.height / 2;
      if (current.centerY <= maxCurrentCenter) continue;

      if (!current.fixed) {
        current.centerY = maxCurrentCenter;
        changed = true;
      } else if (!next.fixed) {
        next.centerY = current.centerY + current.height / 2 + gap + next.height / 2;
        changed = true;
      }
    }

    if (!changed) break;
    let repeated = true;
    for (let index = 0; index < resolved.length && repeated; index += 1) {
      const centerY = resolved[index].centerY;
      const startCenterY = passStartCenters[index];
      repeated =
        resolved[index] === passStartTags[index] &&
        centerY === startCenterY &&
        (centerY !== 0 || 1 / centerY === 1 / startCenterY);
    }
    if (repeated) break;
  }

  // Deliberately not floor-clamped here. A movable tag stacked under a fixed
  // one can need a few pixels more than the plot has, and clamping it would
  // close the gap that keeps the two readable. Pinning the fixed tag at the
  // source is what keeps the common case off the time axis; the rest is a
  // crowded-stack trade-off the tests below pin down.
  return resolved.map((source) => ({
    id: source.id,
    originalY: source.originalY,
    centerY: source.centerY,
    height: source.height,
    ...(source.fixed ? { fixed: true } : {}),
  }));
}

function isNativeTradeAxisTagOnCanvas(tag: NativeResolvedPriceAxisTag, minY: number, maxY: number): boolean {
  'worklet';
  return tag.centerY - tag.height / 2 >= minY - 0.5 && tag.centerY + tag.height / 2 <= maxY + 0.5;
}

function areNativeTradeAxisTagsOnCanvas(
  resolved: readonly NativeResolvedPriceAxisTag[],
  tradeIds: ReadonlySet<string>,
  minY: number,
  maxY: number,
): boolean {
  'worklet';
  for (let index = 0; index < resolved.length; index += 1) {
    const tag = resolved[index];
    if (tradeIds.has(tag.id) && !isNativeTradeAxisTagOnCanvas(tag, minY, maxY)) return false;
  }
  return true;
}

function hideNativePriceAxisTagSources(
  sources: readonly NativePriceAxisTagCollisionSource[],
  minY: number,
  maxY: number,
): NativeResolvedPriceAxisTag[] {
  'worklet';
  return sources.map((source) => ({
    id: source.id,
    originalY: source.originalY,
    centerY: clampNativePriceAxisTagCenterY(source.originalY, source.height, minY, maxY),
    height: source.height,
    hidden: true as const,
  }));
}

/**
 * Trade tags packed into one run of the axis, `top` to `bottom`, in price order and at
 * least a tag apart: the minimum tap height. Those that cannot fit collapse into one "+N"
 * tag at `collapseAtTop ? top : bottom`, taking the tags nearest that edge.
 */
function packNativeTradeAxisTagRun(
  tags: NativePriceAxisTagCollisionSource[],
  top: number,
  bottom: number,
  collapseAtTop: boolean,
  overflowId: string,
): NativeResolvedPriceAxisTag[] {
  'worklet';
  if (tags.length === 0) return [];
  const space = Math.max(0, bottom - top);
  const overflowHeight = Math.min(tags[0].height, space);
  let total = 0;
  for (let index = 0; index < tags.length; index += 1) total += tags[index].height;
  let kept = tags;
  let collapsed: NativePriceAxisTagCollisionSource[] = [];
  if (total > space) {
    // Keep the tags nearest the inner edge, leaving a slot for the "+N" tag.
    const inner = collapseAtTop ? [...tags].reverse() : tags;
    let used = overflowHeight;
    let keepCount = 0;
    while (keepCount < inner.length && used + inner[keepCount].height <= space) {
      used += inner[keepCount].height;
      keepCount += 1;
    }
    const keptInner = inner.slice(0, keepCount);
    const collapsedInner = inner.slice(keepCount);
    kept = collapseAtTop ? keptInner.reverse() : keptInner;
    collapsed = collapseAtTop ? collapsedInner.reverse() : collapsedInner;
  }
  const run: { id: string; originalY: number; centerY: number; height: number; overflow: boolean }[] = kept.map(
    (tag) => ({ id: tag.id, originalY: tag.originalY, centerY: tag.originalY, height: tag.height, overflow: false }),
  );
  if (collapsed.length > 0) {
    const edge = collapseAtTop ? top : bottom;
    const overflowTag = { id: overflowId, originalY: edge, centerY: edge, height: overflowHeight, overflow: true };
    if (collapseAtTop) run.unshift(overflowTag);
    else run.push(overflowTag);
  }
  // Down from the top edge, then up from the bottom one: the run fits, so both hold.
  let floor = top;
  for (let index = 0; index < run.length; index += 1) {
    const tag = run[index];
    tag.centerY = Math.max(tag.centerY, floor + tag.height / 2);
    floor = tag.centerY + tag.height / 2;
  }
  let ceiling = bottom;
  for (let index = run.length - 1; index >= 0; index -= 1) {
    const tag = run[index];
    tag.centerY = Math.min(tag.centerY, ceiling - tag.height / 2);
    ceiling = tag.centerY - tag.height / 2;
  }
  const resolved: NativeResolvedPriceAxisTag[] = [];
  let overflowCenterY = 0;
  for (let index = 0; index < run.length; index += 1) {
    const tag = run[index];
    if (tag.overflow) {
      overflowCenterY = tag.centerY;
      resolved.push({
        id: tag.id,
        originalY: tag.originalY,
        centerY: tag.centerY,
        height: tag.height,
        overflowCount: collapsed.length,
      });
    } else {
      resolved.push({ id: tag.id, originalY: tag.originalY, centerY: tag.centerY, height: tag.height });
    }
  }
  for (let index = 0; index < collapsed.length; index += 1) {
    const tag = collapsed[index];
    resolved.push({
      id: tag.id,
      originalY: tag.originalY,
      centerY: overflowCenterY,
      height: tag.height,
      hidden: true,
      collapsedInto: overflowId,
      ...(tag.ownerTagId !== undefined ? { ownerTagId: tag.ownerTagId } : {}),
    });
  }
  return resolved;
}

function resolveNativeAxisTagsKeepingTradeTags(
  sources: readonly NativePriceAxisTagCollisionSource[],
  minY: number,
  maxY: number,
  gap: number,
  sourceRange?: PriceAxisTagSourceRange,
): NativeResolvedPriceAxisTag[] {
  'worklet';
  const stacked = resolveNativePriceAxisTagStack(sources, minY, maxY, gap, sourceRange);
  const tradeIds = new Set<string>();
  for (let index = 0; index < sources.length; index += 1) {
    if (sources[index].role === 'trade') tradeIds.add(sources[index].id);
  }
  if (tradeIds.size === 0 || areNativeTradeAxisTagsOnCanvas(stacked, tradeIds, minY, maxY)) return stacked;

  const inPane = sources.filter(
    (source) => source.originalY >= (sourceRange?.minY ?? minY) && source.originalY <= (sourceRange?.maxY ?? maxY),
  );
  const readouts = inPane.filter((source) => source.role === 'readout');
  // With no readouts to drop, this stack would be the one above, which already overflowed.
  if (readouts.length > 0) {
    const withoutReadouts = resolveNativePriceAxisTagStack(
      inPane.filter((source) => source.role !== 'readout'),
      minY,
      maxY,
      gap,
      sourceRange,
    );
    if (areNativeTradeAxisTagsOnCanvas(withoutReadouts, tradeIds, minY, maxY)) {
      return [...withoutReadouts, ...hideNativePriceAxisTagSources(readouts, minY, maxY)];
    }
  }

  const fixed = inPane
    .filter((source) => source.fixed === true && source.role !== 'trade')
    .map((source) => ({
      id: source.id,
      originalY: source.originalY,
      centerY: clampNativePriceAxisTagCenterY(source.originalY, source.height, minY, maxY),
      height: source.height,
      fixed: true as const,
    }))
    .sort((a, b) => a.centerY - b.centerY);
  const trade = inPane
    .filter((source) => source.role === 'trade')
    .sort((a, b) => {
      if (a.originalY !== b.originalY) return a.originalY - b.originalY;
      const priorityA = a.priority ?? 0;
      const priorityB = b.priority ?? 0;
      if (priorityA !== priorityB) return priorityB - priorityA;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
  const dropped = inPane.filter((source) => source.role !== 'trade' && source.fixed !== true);

  const runs: { top: number; bottom: number; tags: NativePriceAxisTagCollisionSource[] }[] = [];
  let tradeIndex = 0;
  for (let segment = 0; segment <= fixed.length; segment += 1) {
    const tags: NativePriceAxisTagCollisionSource[] = [];
    while (
      tradeIndex < trade.length &&
      (segment === fixed.length || trade[tradeIndex].originalY < fixed[segment].centerY)
    ) {
      tags.push(trade[tradeIndex]);
      tradeIndex += 1;
    }
    runs.push({
      top: segment === 0 ? minY : fixed[segment - 1].centerY + fixed[segment - 1].height / 2,
      bottom: segment === fixed.length ? maxY : fixed[segment].centerY - fixed[segment].height / 2,
      tags,
    });
  }
  // If every gap is too short, reserve a full trade slot before packing.
  // Non-actionable fixed readouts yield only when they prevent any trade access.
  const slotHeight = trade.reduce((height, tag) => Math.max(height, tag.height), 0);
  if (trade.length > 0 && runs.every((run) => run.bottom - run.top < slotHeight)) {
    const retainedFixed = fixed.filter((tag) => tag.height <= maxY - minY - slotHeight);
    let floor = minY + slotHeight;
    for (const tag of retainedFixed) {
      tag.centerY = Math.max(tag.centerY, floor + tag.height / 2);
      floor = tag.centerY + tag.height / 2;
    }
    if (floor <= maxY) {
      runs.splice(0, runs.length, {
        top: minY,
        bottom: retainedFixed.length ? retainedFixed[0].centerY - retainedFixed[0].height / 2 : maxY,
        tags: trade,
      });
      for (const tag of fixed)
        if (!retainedFixed.includes(tag)) dropped.push(inPane.find((source) => source.id === tag.id)!);
      fixed.splice(0, fixed.length, ...retainedFixed);
    } else {
      for (const tag of fixed) dropped.push(inPane.find((source) => source.id === tag.id)!);
      fixed.splice(0, fixed.length);
      runs.splice(0, runs.length, { top: minY, bottom: maxY, tags: trade });
    }
  } else {
    // Send undersized runs directly to a gap that can hold their overflow tag.
    for (let index = 0; index < runs.length; index += 1) {
      const run = runs[index];
      if (run.tags.length === 0 || run.bottom - run.top >= slotHeight) continue;
      const target = runs.find((candidate) => candidate.bottom - candidate.top >= slotHeight)!;
      target.tags = [...target.tags, ...run.tags].sort(
        (a, b) =>
          a.originalY - b.originalY ||
          (b.priority ?? 0) - (a.priority ?? 0) ||
          (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
      );
      run.tags = [];
    }
  }

  const resolved: NativeResolvedPriceAxisTag[] = [...fixed];
  for (let index = 0; index < runs.length; index += 1) {
    const run = runs[index];
    // Above the last-trade tag a run collapses at the top edge, below it at the bottom.
    const collapseAtTop = index === 0 && runs.length > 1;
    resolved.push(
      ...packNativeTradeAxisTagRun(
        run.tags,
        run.top,
        run.bottom,
        collapseAtTop,
        `${NATIVE_TRADE_AXIS_TAG_OVERFLOW_ID_PREFIX}${index}`,
      ),
    );
  }
  return [...resolved, ...hideNativePriceAxisTagSources(dropped, minY, maxY)];
}

/**
 * The axis-tag stack, with every trade tag (order, position, liquidation, alert, TP/SL) kept on
 * the canvas so each stays a way to its order however its label is covered (TEAL-272).
 *
 * The ordinary stack lets an overflowing run leave the canvas. When that would take a
 * trade tag with it, indicator readouts are dropped first. If trade tags still overflow,
 * only they and the fixed last-trade tag keep the axis: trade tags in price order, packed
 * down to their own height, each run between the fixed tag and an edge on its side of it.
 * A run that cannot hold all of its tags collapses the rest into one "+N" tag at that edge,
 * whose tap lists them.
 */
export function resolveNativePriceAxisTagStackKeepingTradeTags(
  sources: readonly NativePriceAxisTagCollisionSource[],
  minY: number,
  maxY: number,
  gap = 2,
  sourceRange?: PriceAxisTagSourceRange,
): NativeResolvedPriceAxisTag[] {
  'worklet';
  const resolved = resolveNativeAxisTagsKeepingTradeTags(sources, minY, maxY, gap, sourceRange);
  // A tag answers to the first source with its id; any source with its id can make it a readout.
  const firstSourceById = new Map<string, NativePriceAxisTagCollisionSource>();
  const readoutIds = new Set<string>();
  for (let index = 0; index < sources.length; index += 1) {
    const source = sources[index];
    if (!firstSourceById.has(source.id)) firstSourceById.set(source.id, source);
    if (source.role === 'readout') readoutIds.add(source.id);
  }
  for (const tag of resolved) {
    if (readoutIds.has(tag.id) && (tag.centerY - tag.height / 2 < minY || tag.centerY + tag.height / 2 > maxY))
      tag.hidden = true;
  }
  // Mark each trade tag, and a TP/SL tag's order, so a tap on a drawn one selects that order.
  for (let index = 0; index < resolved.length; index += 1) {
    const tag = resolved[index];
    const source = firstSourceById.get(tag.id);
    if (source?.role === 'trade') {
      tag.trade = true;
      if (source.ownerTagId !== undefined) tag.ownerTagId = source.ownerTagId;
    }
  }
  return resolved;
}

/** True when the stack dropped this tag or collapsed it into a "+N" tag: it is neither drawn nor hit. */
export function isNativeResolvedPriceAxisTagHidden(
  resolved: readonly NativeResolvedPriceAxisTag[],
  id: string,
): boolean {
  'worklet';
  for (let index = 0; index < resolved.length; index += 1) {
    if (resolved[index].id === id) return resolved[index].hidden === true;
  }
  return false;
}

export function findNativeResolvedPriceAxisTagHeight(
  resolved: readonly NativeResolvedPriceAxisTag[],
  id: string,
  fallbackHeight: number,
): number {
  'worklet';
  for (let index = 0; index < resolved.length; index += 1) {
    if (resolved[index].id === id) return resolved[index].height;
  }
  return fallbackHeight;
}

export function findNativeResolvedPriceAxisTagCenterY(
  resolved: readonly NativeResolvedPriceAxisTag[],
  id: string,
  fallbackCenterY: number,
): number {
  'worklet';
  for (let index = 0; index < resolved.length; index += 1) {
    if (resolved[index].id === id) return resolved[index].centerY;
  }
  return fallbackCenterY;
}

/**
 * Each id's first resolved tag, the one the lookups above answer with, so a pass over every
 * line reads its tag in one step rather than a scan of the stack (TEAL-388).
 */
export function indexNativeResolvedPriceAxisTags(
  resolved: readonly NativeResolvedPriceAxisTag[],
): Map<string, NativeResolvedPriceAxisTag> {
  'worklet';
  const byId = new Map<string, NativeResolvedPriceAxisTag>();
  for (let index = 0; index < resolved.length; index += 1) {
    if (!byId.has(resolved[index].id)) byId.set(resolved[index].id, resolved[index]);
  }
  return byId;
}
