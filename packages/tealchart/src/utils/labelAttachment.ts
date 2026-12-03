import type { ChartLineLabel, OrderLineRenderData, PositionLineRenderData, PriceLine } from '../types';

/**
 * Keeping a chart label attached to its own line (TEAL-272), shared by web and native.
 *
 * A trade label is stacked off its price only when it would otherwise cover a neighbour's
 * controls, and then a leader joins it back to its line. Position labels and labels with
 * nothing to press or drag (a liquidation line, a read-only order) hold their line: order
 * labels with controls give way around them.
 */

/** A label drawn further than this off its line gets a leader back to it. */
export const LABEL_LEADER_MIN_OFFSET = 1;
/** How far along its line a leader leaves it before turning towards the label. */
export const LABEL_LEADER_RUN = 6;

/** No drag handle and no buttons: the label is only ever read, never pressed. */
export function isPassiveTradeLabel(chartLabel: ChartLineLabel | undefined, draggable: boolean | undefined): boolean {
  return !draggable && !(chartLabel?.buttons?.length ?? 0);
}

/** Position labels and passive labels hold their line; order labels with controls stack around them. */
export function holdsItsLine(
  type: PriceLine['type'],
  chartLabel: ChartLineLabel | undefined,
  draggable: boolean | undefined,
): boolean {
  return type === 'position' || isPassiveTradeLabel(chartLabel, draggable);
}

/** A trade line whose label is passive. Its axis tag anchors the tag stack the same way. */
export function isPassiveTradeLine(line: Pick<PriceLine, 'type' | 'chartLabel' | 'draggable'>): boolean {
  return (line.type === 'order' || line.type === 'position') && isPassiveTradeLabel(line.chartLabel, line.draggable);
}

/**
 * The same rule on render data, for native, which builds its label geometry later. It reads
 * what the label offers, never a pending action, so a label does not unpin while one is in flight.
 */
export function isPassiveTradeLineRenderData(line: OrderLineRenderData | PositionLineRenderData): boolean {
  if (line.brackets !== null) return false;
  if ('cancellable' in line) return !line.cancellable && !(line.editable && line.callbacks?.onMove);
  return !line.closeable && !line.reversible;
}

export interface LabelXRange {
  left: number;
  right: number;
}

/**
 * Splits labels into groups that can cover each other: a label shares a group with every label
 * whose x range overlaps its own, directly or through others. Labels in different groups never
 * share an x, so stacking one group never needs to move another. Returns a group index per label.
 */
export function groupLabelsByXOverlap(ranges: readonly LabelXRange[]): number[] {
  'worklet';
  const group: number[] = [];
  for (let index = 0; index < ranges.length; index += 1) group.push(index);
  const root = (index: number): number => {
    let current = index;
    while (group[current] !== current) current = group[current];
    return current;
  };
  for (let a = 0; a < ranges.length; a += 1) {
    for (let b = a + 1; b < ranges.length; b += 1) {
      if (ranges[a].left < ranges[b].right && ranges[b].left < ranges[a].right) {
        const rootA = root(a);
        const rootB = root(b);
        if (rootA !== rootB) group[rootB] = rootA;
      }
    }
  }
  for (let index = 0; index < ranges.length; index += 1) group[index] = root(index);
  return group;
}

export interface LabelLeader {
  /** Where the leader leaves the line, at the line's own price. */
  x: number;
  lineY: number;
  /** The label's centre height, and the label edge the leader runs into. */
  labelY: number;
  labelX: number;
}

/**
 * An elbow from the line at `x` to the label's edge at `labelX`: down (or up) to the label's
 * centre, then across into it. Null while the label sits on its line.
 */
export function resolveLabelLeader(lineY: number, labelY: number, x: number, labelX: number): LabelLeader | null {
  'worklet';
  if (!(Math.abs(labelY - lineY) > LABEL_LEADER_MIN_OFFSET)) return null;
  return { x, lineY, labelY, labelX };
}

/** The drawn line segments either side of a chart label. An empty one has end <= start. */
export interface TradeLabelLineSides {
  labelLeft: number;
  labelRight: number;
  leftLineStart: number;
  leftLineEnd: number;
  rightLineStart: number;
  rightLineEnd: number;
}

/**
 * Where a chart label's leader leaves its line and which label edge it enters: from the line
 * segment left of the label when there is one, else from the one on its right.
 */
export function resolveTradeLabelLeaderAnchor(sides: TradeLabelLineSides): { x: number; labelX: number } {
  'worklet';
  if (sides.leftLineEnd > sides.leftLineStart) {
    return { x: Math.max(sides.leftLineStart, sides.leftLineEnd - LABEL_LEADER_RUN), labelX: sides.labelLeft };
  }
  if (sides.rightLineEnd > sides.rightLineStart) {
    return { x: Math.min(sides.rightLineEnd, sides.rightLineStart + LABEL_LEADER_RUN), labelX: sides.labelRight };
  }
  return { x: sides.labelLeft - LABEL_LEADER_RUN, labelX: sides.labelLeft };
}

/** The leader as a flat polyline, `[x0, y0, x1, y1, x2, y2]`. */
export function labelLeaderPoints(leader: LabelLeader): number[] {
  return [leader.x, leader.lineY, leader.x, leader.labelY, leader.labelX, leader.labelY];
}
