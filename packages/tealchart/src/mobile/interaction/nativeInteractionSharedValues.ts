import type { SharedValue } from 'react-native-reanimated';
import type { NativePriceAxisTagSource } from '../utils/priceAxisTagSources';
import type {
  NativeOrderDragZone,
  NativeTradeLineActionZone,
  NativeTradeLineGeometry,
  NativeTradeLineRow,
} from '../utils/tradeLineLayout';

import { createNativeOrderDragZones, createNativeTradeLineRows } from '../utils/tradeLineLayout';

function isNativeOrderDragZoneEqual(zone: NativeOrderDragZone, other: NativeOrderDragZone): boolean {
  return zone.objectId === other.objectId && zone.price === other.price && zone.x1 === other.x1 && zone.x2 === other.x2;
}

function isNativeTradeLineActionZoneEqual(zone: NativeTradeLineActionZone, other: NativeTradeLineActionZone): boolean {
  return (
    zone.objectType === other.objectType &&
    zone.objectId === other.objectId &&
    zone.actionType === other.actionType &&
    zone.price === other.price &&
    zone.entryPrice === other.entryPrice &&
    zone.dragPrice === other.dragPrice &&
    zone.partialEnabled === other.partialEnabled &&
    zone.bracketScaleText === other.bracketScaleText &&
    zone.positionNotional === other.positionNotional &&
    zone.positionIsLong === other.positionIsLong &&
    zone.color === other.color &&
    zone.lineColor === other.lineColor &&
    zone.x1 === other.x1 &&
    zone.x2 === other.x2 &&
    zone.lineDrag === other.lineDrag
  );
}

function isNativeTradeLineRowEqual(row: NativeTradeLineRow, other: NativeTradeLineRow): boolean {
  return (
    row.objectType === other.objectType &&
    row.objectId === other.objectId &&
    row.price === other.price &&
    row.x1 === other.x1 &&
    row.x2 === other.x2 &&
    row.axisTag === other.axisTag &&
    row.contextMenu === other.contextMenu &&
    row.leftLineStartX === other.leftLineStartX &&
    row.leftLineEndX === other.leftLineEndX &&
    row.rightLineStartX === other.rightLineStartX &&
    row.rightLineEndX === other.rightLineEndX &&
    row.contextMenuX1 === other.contextMenuX1 &&
    row.contextMenuX2 === other.contextMenuX2
  );
}

/**
 * `previous` when every entry is equal, otherwise `next` with each entry equal to the
 * previous one at its index, or failing that the previous one of the same key, replaced by
 * that previous object. Worklets serializes by identity, so only entries that moved are
 * serialized again (TEAL-453). `copy` makes the published copy of a changed entry.
 */
export function reuseNativeInteractionEntries<T>(
  previous: readonly T[] | undefined,
  next: readonly T[],
  isEqual: (entry: T, other: T) => boolean,
  keyOf: (entry: T) => string,
  copy: (entry: T) => T = (entry) => entry,
): T[] {
  if (!previous) return next.map(copy);
  let byKey: Map<string, T> | null = null;
  let changed = previous.length !== next.length;
  const reused = next.map((entry, index) => {
    const atIndex = previous[index];
    if (atIndex !== undefined && isEqual(atIndex, entry)) return atIndex;
    changed = true;
    // Same key at the same index: the entry changed rather than moved, so skip the lookup.
    if (atIndex !== undefined && keyOf(atIndex) === keyOf(entry)) return copy(entry);
    if (!byKey) {
      byKey = new Map();
      for (const earlier of previous) byKey.set(keyOf(earlier), earlier);
    }
    const sameKey = byKey.get(keyOf(entry));
    return sameKey !== undefined && isEqual(sameKey, entry) ? sameKey : copy(entry);
  });
  return changed ? reused : (previous as T[]);
}

function areNativePriceAxisTagSourcesEqual(
  left: readonly NativePriceAxisTagSource[],
  right: readonly NativePriceAxisTagSource[],
): boolean {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  return left.every((source, index) => {
    const other = right[index];
    return (
      other &&
      source.sourceType === other.sourceType &&
      source.tagId === other.tagId &&
      source.objectId === other.objectId &&
      source.price === other.price &&
      source.height === other.height &&
      source.clampToPane === other.clampToPane &&
      source.priority === other.priority &&
      source.fixed === other.fixed &&
      source.bracketRef?.objectId === other.bracketRef?.objectId &&
      source.bracketRef?.objectType === other.bracketRef?.objectType &&
      source.bracketRef?.bracketType === other.bracketRef?.bracketType
    );
  });
}

export function createNativeInteractionGeometryPublisher({
  orderDragZones,
  actionZones,
  rows,
}: {
  orderDragZones: SharedValue<NativeOrderDragZone[]>;
  actionZones: SharedValue<NativeTradeLineActionZone[]>;
  rows: SharedValue<NativeTradeLineRow[]>;
}) {
  // These inputs are written only by JS. Reading their UI copies synchronously
  // blocks every chart commit, so compare against the last published JS snapshot.
  let previousOrderDragZones: NativeOrderDragZone[] | undefined;
  let previousActionZones: NativeTradeLineActionZone[] | undefined;
  let previousRows: NativeTradeLineRow[] | undefined;

  return {
    syncGeometry(geometries: readonly NativeTradeLineGeometry[]): void {
      const nextOrderDragZones = reuseNativeInteractionEntries(
        previousOrderDragZones,
        createNativeOrderDragZones(geometries),
        isNativeOrderDragZoneEqual,
        (zone) => zone.objectId,
      );
      const nextActionZones = reuseNativeInteractionEntries(
        previousActionZones,
        geometries.flatMap((geometry) => geometry.actionZones),
        isNativeTradeLineActionZoneEqual,
        (zone) => `${zone.objectType}:${zone.objectId}:${zone.actionType}:${zone.lineDrag === true}`,
        (zone) => ({ ...zone }),
      );
      const nextRows = reuseNativeInteractionEntries(
        previousRows,
        createNativeTradeLineRows(geometries),
        isNativeTradeLineRowEqual,
        (row) => `${row.objectType}:${row.objectId}:${row.x1}`,
      );
      if (nextOrderDragZones !== previousOrderDragZones) {
        orderDragZones.value = nextOrderDragZones;
        previousOrderDragZones = nextOrderDragZones;
      }
      if (nextActionZones !== previousActionZones) {
        actionZones.value = nextActionZones;
        previousActionZones = nextActionZones;
      }
      if (nextRows !== previousRows) {
        rows.value = nextRows;
        previousRows = nextRows;
      }
    },
  };
}

// Only the JS thread writes tag sources: the committed list and the live indicator tail.
// Equality runs against the last list written, because reading the shared value back is
// a synchronous UI-runtime call on every render (TEAL-447).
const publishedNativePriceAxisTagSources = new WeakMap<object, readonly NativePriceAxisTagSource[]>();

export function publishNativePriceAxisTagSources(
  target: SharedValue<NativePriceAxisTagSource[]>,
  sources: NativePriceAxisTagSource[],
): void {
  target.value = sources;
  publishedNativePriceAxisTagSources.set(target, sources);
}

export function syncNativePriceAxisTagSources({
  target,
  sources,
}: {
  target: SharedValue<NativePriceAxisTagSource[]>;
  sources: NativePriceAxisTagSource[];
}): void {
  const published = publishedNativePriceAxisTagSources.get(target);
  if (!published || !areNativePriceAxisTagSourcesEqual(published, sources)) {
    publishNativePriceAxisTagSources(target, [...sources]);
  }
}
