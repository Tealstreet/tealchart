import type { SharedValue } from 'react-native-reanimated';
import type { NativePriceAxisTagSource } from '../utils/priceAxisTagSources';
import type {
  NativeOrderDragZone,
  NativeTradeLineActionZone,
  NativeTradeLineGeometry,
  NativeTradeLineRow,
} from '../utils/tradeLineLayout';

import { createNativeOrderDragZones, createNativeTradeLineRows } from '../utils/tradeLineLayout';

function areNativeOrderDragZonesEqual(
  left: readonly NativeOrderDragZone[],
  right: readonly NativeOrderDragZone[],
): boolean {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  return left.every((zone, index) => {
    const other = right[index];
    return (
      other &&
      zone.objectId === other.objectId &&
      zone.price === other.price &&
      zone.x1 === other.x1 &&
      zone.x2 === other.x2
    );
  });
}

function areNativeTradeLineActionZonesEqual(
  left: readonly NativeTradeLineActionZone[],
  right: readonly NativeTradeLineActionZone[],
): boolean {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  return left.every((zone, index) => {
    const other = right[index];
    return (
      other &&
      zone.objectType === other.objectType &&
      zone.objectId === other.objectId &&
      zone.actionType === other.actionType &&
      zone.price === other.price &&
      zone.entryPrice === other.entryPrice &&
      zone.dragPrice === other.dragPrice &&
      zone.partialEnabled === other.partialEnabled &&
      zone.positionNotional === other.positionNotional &&
      zone.positionIsLong === other.positionIsLong &&
      zone.color === other.color &&
      zone.lineColor === other.lineColor &&
      zone.x1 === other.x1 &&
      zone.x2 === other.x2 &&
      zone.lineDrag === other.lineDrag
    );
  });
}

function areNativeTradeLineRowsEqual(
  left: readonly NativeTradeLineRow[],
  right: readonly NativeTradeLineRow[],
): boolean {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  return left.every((row, index) => {
    const other = right[index];
    return (
      other &&
      row.objectType === other.objectType &&
      row.objectId === other.objectId &&
      row.price === other.price &&
      row.x1 === other.x1 &&
      row.x2 === other.x2 &&
      row.contextMenu === other.contextMenu &&
      row.contextMenuX1 === other.contextMenuX1 &&
      row.contextMenuX2 === other.contextMenuX2
    );
  });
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
      const nextOrderDragZones = createNativeOrderDragZones(geometries);
      const nextActionZones = geometries.flatMap((geometry) => geometry.actionZones);
      const nextRows = createNativeTradeLineRows(geometries);
      if (!previousOrderDragZones || !areNativeOrderDragZonesEqual(previousOrderDragZones, nextOrderDragZones)) {
        orderDragZones.value = nextOrderDragZones;
        previousOrderDragZones = nextOrderDragZones;
      }
      if (!previousActionZones || !areNativeTradeLineActionZonesEqual(previousActionZones, nextActionZones)) {
        const snapshot = nextActionZones.map((zone) => ({ ...zone }));
        actionZones.value = snapshot;
        previousActionZones = snapshot;
      }
      if (!previousRows || !areNativeTradeLineRowsEqual(previousRows, nextRows)) {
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
