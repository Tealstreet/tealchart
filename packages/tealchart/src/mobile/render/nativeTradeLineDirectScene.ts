import type { ExecutionLineRenderData, OrderLineRenderData, PositionLineRenderData } from '../../types';
import type { NativeTradeLineGeometry } from '../utils/tradeLineLayout';
import type { NativeTradeLineScene } from './nativeTradeLineScene';

import { areNativeRenderEntriesEqual } from '../utils/nativeLineSnapshotReuse';

/**
 * TEAL-402: a position's PnL and notional move on every price frame, and each move used to
 * render the whole chart owner just to rebuild the trade-line scene. When a line change
 * touches only what a label says (and the notional its TP/SL drag preview prices from), and
 * every box lays out exactly as committed, the scene and zones are rebuilt here and written
 * straight to the shared values the canvas and gestures read; React is not involved.
 *
 * Anything else (a price, a bracket, a callback, a new or removed line, a label that grew
 * or shrank) returns null and the chart renders as before.
 */

/** Line fields that change what a label says or what a drag preview prices, never where anything is. */
const DIRECT_LINE_KEYS: ReadonlySet<string> = new Set([
  'text',
  'textShort',
  'quantity',
  'quantityShort',
  'pnl',
  'pnlShort',
  'profitState',
  'positionData',
]);

/** Geometry fields that are paint only: the scene carries them, nothing hit-tests on them. */
const GEOMETRY_PAINT_KEYS: ReadonlySet<string> = new Set([
  'text',
  'textShort',
  'displayText',
  'backgroundColor',
  'textColor',
  'borderColor',
  'accentColor',
]);

/** Action-zone fields a drag preview reads to price PnL; republished with the zones, never hit-tested. */
const ZONE_PRICING_KEYS: ReadonlySet<string> = new Set(['entryPrice', 'positionNotional', 'positionIsLong']);

export interface NativeTradeLineDirectLines {
  orderLines: readonly OrderLineRenderData[];
  positionLines: readonly PositionLineRenderData[];
  executionLines: readonly ExecutionLineRenderData[];
}

export interface NativeTradeLineDirectCommit extends NativeTradeLineDirectLines {
  geometries: readonly NativeTradeLineGeometry[];
  scene: NativeTradeLineScene;
}

export interface NativeTradeLineDirectSceneInput {
  committed: NativeTradeLineDirectCommit;
  next: NativeTradeLineDirectLines;
  buildGeometry: (line: OrderLineRenderData | PositionLineRenderData) => NativeTradeLineGeometry | null;
  getOrderObjectId: (line: OrderLineRenderData) => string;
  getPositionObjectId: (line: PositionLineRenderData) => string;
  buildScene: (
    geometries: readonly NativeTradeLineGeometry[],
    orderLines: readonly OrderLineRenderData[],
    positionLines: readonly PositionLineRenderData[],
  ) => NativeTradeLineScene;
}

function differsOnlyInDirectKeys(committed: object, next: object): boolean {
  const left = committed as Record<string, unknown>;
  const right = next as Record<string, unknown>;
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  for (const key of keys) {
    if (DIRECT_LINE_KEYS.has(key)) continue;
    if (!areNativeRenderEntriesEqual({ value: left[key] }, { value: right[key] })) return false;
  }
  return true;
}

/** Committed entries kept by identity, direct-only changes taken; null for any other change. */
function mergeLabelChanges<T extends object>(
  committed: readonly T[],
  next: readonly T[],
  changed: T[],
): readonly T[] | null {
  if (committed.length !== next.length) return null;
  const changedBefore = changed.length;
  const merged: T[] = [];
  for (let index = 0; index < next.length; index++) {
    const previous = committed[index]!;
    const entry = next[index]!;
    if (areNativeRenderEntriesEqual(previous, entry)) {
      merged.push(previous);
    } else if (differsOnlyInDirectKeys(previous, entry)) {
      merged.push(entry);
      changed.push(entry);
    } else {
      return null;
    }
  }
  return changed.length > changedBefore ? merged : committed;
}

function isLayoutEqual(left: unknown, right: unknown, key?: string, ignored = GEOMETRY_PAINT_KEYS): boolean {
  if (key !== undefined && ignored.has(key)) return true;
  if (Object.is(left, right)) return true;
  if (typeof left !== 'object' || typeof right !== 'object' || left === null || right === null) return false;
  if (Array.isArray(left) !== Array.isArray(right)) return false;
  if (Array.isArray(left)) {
    const rightArray = right as unknown[];
    return (
      left.length === rightArray.length &&
      left.every((value, index) => isLayoutEqual(value, rightArray[index], undefined, ignored))
    );
  }
  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  const keys = Object.keys(leftRecord);
  if (keys.length !== Object.keys(rightRecord).length) return false;
  return keys.every(
    (field) => field in rightRecord && isLayoutEqual(leftRecord[field], rightRecord[field], field, ignored),
  );
}

/**
 * Two geometries that put every box, zone and tag in the same place. Segment and button
 * colours and text differ freely, and so does what a zone prices from; zone colours do not,
 * because the drag preview reads them and they are not republished on their own.
 */
export function isNativeTradeLineLayoutEqual(
  geometry: NativeTradeLineGeometry,
  other: NativeTradeLineGeometry,
): boolean {
  const withoutPaint = (value: NativeTradeLineGeometry) => ({
    ...value,
    actionZones: null,
    bracketConnector: value.bracketConnector && { ...value.bracketConnector, color: '' },
  });
  return (
    isLayoutEqual(geometry.actionZones, other.actionZones, undefined, ZONE_PRICING_KEYS) &&
    isLayoutEqual(withoutPaint(geometry), withoutPaint(other))
  );
}

/**
 * The commit a label-only change leads to, or null when the chart has to render.
 * Returns `committed` itself when nothing about the lines changed.
 */
export function resolveNativeTradeLineDirectScene({
  committed,
  next,
  buildGeometry,
  getOrderObjectId,
  getPositionObjectId,
  buildScene,
}: NativeTradeLineDirectSceneInput): NativeTradeLineDirectCommit | null {
  if (
    next.executionLines.length !== committed.executionLines.length ||
    next.executionLines.some((line, index) => !areNativeRenderEntriesEqual(committed.executionLines[index], line))
  ) {
    return null;
  }
  const changedOrders: OrderLineRenderData[] = [];
  const changedPositions: PositionLineRenderData[] = [];
  const orderLines = mergeLabelChanges(committed.orderLines, next.orderLines, changedOrders);
  const positionLines = orderLines && mergeLabelChanges(committed.positionLines, next.positionLines, changedPositions);
  if (!orderLines || !positionLines) return null;
  if (orderLines === committed.orderLines && positionLines === committed.positionLines) return committed;

  // Only the changed lines are measured; the rest keep the geometry they were committed with.
  const geometries = [...committed.geometries];
  const replace = (
    objectType: NativeTradeLineGeometry['objectType'],
    objectId: string,
    line: OrderLineRenderData | PositionLineRenderData,
  ) => {
    const index = geometries.findIndex(
      (geometry) => geometry.objectType === objectType && geometry.objectId === objectId,
    );
    const geometry = index < 0 ? null : buildGeometry(line);
    if (!geometry || !isNativeTradeLineLayoutEqual(geometries[index]!, geometry)) return false;
    geometries[index] = geometry;
    return true;
  };
  for (const line of changedOrders) if (!replace('order', getOrderObjectId(line), line)) return null;
  for (const line of changedPositions) if (!replace('position', getPositionObjectId(line), line)) return null;
  return {
    orderLines,
    positionLines,
    executionLines: committed.executionLines,
    geometries,
    scene: buildScene(geometries, orderLines, positionLines),
  };
}
