import type { SharedValue } from 'react-native-reanimated';
import type { NativeViewportSharedValues } from '../render/nativeSharedViewport';
import type { NativeTradeLineActionZone, NativeTradeLineRow } from '../utils/tradeLineLayout';
import type { NativeOrderDragInteractionState } from './nativeOemsDragState';

import { describe, expect, it, vi } from 'vitest';

import { createNativeChartFrameFromPanes } from '../render/nativeChartFrame';
import { NATIVE_TAP_MAX_DISTANCE } from './nativeGestureThresholds';
import { createNativeOrderDragGesture } from './nativeOemsDragGestures';
import {
  createNativeOrderLineContextMenuGesture,
  findNativeOrderLineContextMenuRow,
  NATIVE_ORDER_LINE_CONTEXT_MENU_LONG_PRESS_MS,
} from './nativeOrderLineContextMenuGesture';

vi.mock('react-native-worklets', () => ({
  runOnJS: (callback: (...args: unknown[]) => unknown) => callback,
}));

function shared<T>(value: T): SharedValue<T> {
  return { value } as SharedValue<T>;
}

const frame = createNativeChartFrameFromPanes({
  dimensions: { width: 220, height: 180, margins: { top: 0, right: 50, bottom: 40, left: 20 } },
  panes: [{ id: 'main', type: 'main', top: 36, height: 104, yMin: 62_000, yMax: 64_000 }],
});
const viewport: NativeViewportSharedValues = {
  startTime: shared(1_000),
  endTime: shared(2_000),
  priceMin: shared(62_000),
  priceMax: shared(64_000),
};
const centerY = 88;
const price = 64_000 - ((centerY - frame.mainPane.top) / frame.mainPane.height) * 2_000;

function stateManager() {
  return {
    failed: false,
    fail() {
      this.failed = true;
    },
  };
}

function touch(x: number, y: number) {
  return { changedTouches: [{ x, y }], allTouches: [{ x, y }] };
}

function createOrderDragState(): NativeOrderDragInteractionState {
  return {
    touchArmed: shared(false),
    touchSequence: shared(0),
    touchStartedAt: shared(0),
    active: shared(false),
    activeObjectId: shared(''),
    activePrice: shared(0),
    startPrice: shared(0),
    pricePerPixel: shared(0),
  };
}

function setup({
  rows = [{ objectType: 'order', objectId: 'order-1', price, x1: 40, x2: 120, contextMenu: true }],
  actionZones = [],
}: {
  rows?: NativeTradeLineRow[];
  actionZones?: NativeTradeLineActionZone[];
} = {}) {
  const onOpen = vi.fn();
  const orderDragState = createOrderDragState();
  const tradeLineRows = shared(rows);
  const tradeLineActionZones = shared(actionZones);
  const gesture = createNativeOrderLineContextMenuGesture({
    frame,
    menuTouchObjectId: shared(''),
    onOpen,
    orderDragState,
    sharedViewport: viewport,
    tradeLabelHeight: 18,
    tradeLineActionZones,
    tradeLineRows,
  }) as any;
  return { gesture, onOpen, orderDragState, tradeLineActionZones, tradeLineRows };
}

/** A menu line: label at 40-120, the line itself from 20 to 170. */
function lineRow(overrides: Partial<NativeTradeLineRow> = {}): NativeTradeLineRow {
  return {
    objectType: 'order',
    objectId: 'order-1',
    price,
    x1: 40,
    x2: 120,
    contextMenu: true,
    contextMenuX1: 20,
    contextMenuX2: 170,
    ...overrides,
  };
}

function hitAt(rows: NativeTradeLineRow[], x: number, y: number) {
  return findNativeOrderLineContextMenuRow({
    frame,
    controlZones: [],
    rows,
    sharedViewport: viewport,
    tradeLabelHeight: 18,
    tradeLineActionZones: [],
    x,
    y,
  });
}

const cancelZone: NativeTradeLineActionZone = {
  objectType: 'order',
  objectId: 'order-1',
  actionType: 'cancel',
  price,
  entryPrice: price,
  partialEnabled: false,
  positionNotional: 0,
  positionIsLong: true,
  color: '#000',
  lineColor: '#000',
  x1: 100,
  x2: 120,
};

describe('native order-line context menu long-press', () => {
  it('holds for the platform long-press and tolerates only tap-sized movement', () => {
    const { gesture } = setup();
    expect(gesture.config.minDuration).toBe(NATIVE_ORDER_LINE_CONTEXT_MENU_LONG_PRESS_MS);
    expect(gesture.config.maxDistance).toBe(NATIVE_TAP_MAX_DISTANCE);
  });

  // Sam's rule: a long-press acts when the hold threshold is reached, finger still down, never on release.
  it('opens at activation, with the finger still down, and has nothing that waits for the lift', () => {
    const { gesture, onOpen } = setup();
    gesture.handlers.onTouchesDown(touch(60, centerY), stateManager());
    gesture.handlers.onStart({ x: 60, y: centerY });
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(gesture.handlers.onEnd).toBeUndefined();
    expect(gesture.handlers.onTouchesUp).toBeUndefined();
    gesture.handlers.onFinalize();
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('opens the menu for a long-press on a limit line label, at the press point', () => {
    const { gesture, onOpen } = setup();
    const accepted = stateManager();
    gesture.handlers.onTouchesDown(touch(60, centerY), accepted);
    expect(accepted.failed).toBe(false);

    gesture.handlers.onStart({ x: 60, y: centerY });
    expect(onOpen).toHaveBeenCalledWith('order-1', 60, centerY);
  });

  it('never arms on a line without menu items, on a position, off the line, or on the cancel button', () => {
    const cases: { rows?: NativeTradeLineRow[]; actionZones?: NativeTradeLineActionZone[]; x: number; y: number }[] = [
      { rows: [{ objectType: 'order', objectId: 'order-1', price, x1: 40, x2: 120 }], x: 60, y: centerY },
      {
        rows: [{ objectType: 'position', objectId: 'pos-1', price, x1: 40, x2: 120, contextMenu: true }],
        x: 60,
        y: centerY,
      },
      { x: 160, y: centerY },
      { x: 60, y: centerY + 40 },
      { actionZones: [cancelZone], x: 110, y: centerY },
      // Past the line's span, and off its band.
      { rows: [lineRow()], x: 175, y: centerY },
      { rows: [lineRow()], x: 140, y: centerY + 20 },
      // A position's label, or the order's own axis tag, owns the point over the dashes.
      {
        rows: [lineRow(), { objectType: 'position', objectId: 'pos-1', price, x1: 130, x2: 150 }],
        x: 140,
        y: centerY,
      },
      { rows: [lineRow(), { objectType: 'order', objectId: 'order-1', price, x1: 150, x2: 170 }], x: 160, y: centerY },
      // Only an order's line has a menu, whatever a row claims.
      { rows: [lineRow({ objectType: 'position' })], x: 140, y: centerY },
      // Below the main pane: a line at its bottom edge is not under a finger on the time axis.
      {
        rows: [lineRow({ price: 64_000 - (2_000 * (frame.mainPane.height - 4)) / frame.mainPane.height })],
        x: 140,
        y: frame.mainPane.top + frame.mainPane.height + 10,
      },
      // A line priced just above the main pane is not under a finger at the pane's top edge.
      { rows: [lineRow({ price: 64_000 + (2_000 * 4) / frame.mainPane.height })], x: 140, y: frame.mainPane.top + 2 },
    ];
    for (const { rows, actionZones, x, y } of cases) {
      const { gesture, onOpen } = setup({ rows, actionZones });
      const manager = stateManager();
      gesture.handlers.onTouchesDown(touch(x, y), manager);
      expect(manager.failed, JSON.stringify({ rows, x, y })).toBe(true);
      gesture.handlers.onStart({ x, y });
      expect(onOpen).not.toHaveBeenCalled();
    }
  });

  // TEAL-41 live bug: a long-press on the line itself did nothing; only the label box opened it.
  it('opens the menu for a long-press anywhere on the line, not only its label', () => {
    for (const x of [24, 130, 160]) {
      const { gesture, onOpen } = setup({ rows: [lineRow()] });
      const manager = stateManager();
      gesture.handlers.onTouchesDown(touch(x, centerY + 6), manager);
      expect(manager.failed, String(x)).toBe(false);
      gesture.handlers.onStart({ x, y: centerY + 6 });
      expect(onOpen).toHaveBeenCalledWith('order-1', x, centerY + 6);
    }
  });

  it('picks the nearest line where two bands overlap, and the one drawn on top on a tie', () => {
    const near = 64_000 - ((centerY + 10 - frame.mainPane.top) / frame.mainPane.height) * 2_000;
    const rows = [lineRow({ objectId: 'order-far' }), lineRow({ objectId: 'order-near', price: near })];
    expect(hitAt(rows, 140, centerY + 8)?.objectId).toBe('order-near');
    expect(hitAt(rows, 140, centerY + 1)?.objectId).toBe('order-far');
    const tie = [lineRow({ objectId: 'order-under' }), lineRow({ objectId: 'order-over' })];
    expect(hitAt(tie, 140, centerY)?.objectId).toBe('order-over');
  });

  it('fails a second finger, so a pinch over a label never opens the menu', () => {
    const { gesture } = setup();
    const manager = stateManager();
    gesture.handlers.onTouchesDown(
      {
        changedTouches: [{ x: 60, y: centerY }],
        allTouches: [
          { x: 60, y: centerY },
          { x: 150, y: 120 },
        ],
      },
      manager,
    );
    expect(manager.failed).toBe(true);
  });

  it('re-hits at start, so a line that lost its menu during the hold opens nothing', () => {
    const { gesture, onOpen, tradeLineRows } = setup();
    gesture.handlers.onTouchesDown(touch(60, centerY), stateManager());
    tradeLineRows.value = [{ objectType: 'order', objectId: 'order-1', price, x1: 40, x2: 120 }];
    gesture.handlers.onStart({ x: 60, y: centerY });
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('opens nothing when another order took the spot during the hold', () => {
    const { gesture, onOpen, tradeLineRows } = setup();
    gesture.handlers.onTouchesDown(touch(60, centerY), stateManager());
    tradeLineRows.value = [{ objectType: 'order', objectId: 'order-2', price, x1: 40, x2: 120, contextMenu: true }];
    gesture.handlers.onStart({ x: 60, y: centerY });
    expect(onOpen).not.toHaveBeenCalled();

    // The next press on the new order is its own.
    gesture.handlers.onFinalize();
    gesture.handlers.onTouchesDown(touch(60, centerY), stateManager());
    gesture.handlers.onStart({ x: 60, y: centerY });
    expect(onOpen).toHaveBeenCalledWith('order-2', 60, centerY);
  });

  it('retires the drag the same touch armed, so moving after the menu opens cannot move the order', () => {
    const { gesture: menuGesture, onOpen, orderDragState, tradeLineActionZones, tradeLineRows } = setup();
    const beginOrderMove = vi.fn();
    const commitOrderMove = vi.fn();
    const dragGesture = createNativeOrderDragGesture({
      beginOrderMove,
      commitOrderMove,
      frame,
      orderDragState,
      orderDragZones: shared([{ objectId: 'order-1', price, x1: 40, x2: 100 }]),
      sharedViewport: viewport,
      tradeLabelHeight: 18,
      tradeLineActionZones,
      tradeLineRows,
    }) as any;

    // One finger: both gestures see it go down; the drag claims the line.
    dragGesture.handlers.onTouchesDown(touch(60, centerY), stateManager());
    menuGesture.handlers.onTouchesDown(touch(60, centerY), stateManager());
    dragGesture.handlers.onBegin({ x: 60, y: centerY });
    expect(orderDragState.active.value).toBe(true);
    // A little jitter while holding is still a hold.
    dragGesture.handlers.onUpdate({ translationY: 3 });

    menuGesture.handlers.onStart({ x: 60, y: centerY });
    expect(onOpen).toHaveBeenCalledWith('order-1', 60, centerY);
    expect(orderDragState.active.value).toBe(false);
    expect(orderDragState.activeObjectId.value).toBe('');

    // The finger now travels well past the commit threshold and lifts.
    dragGesture.handlers.onUpdate({ translationY: 40 });
    dragGesture.handlers.onEnd({ translationX: 0, translationY: 40 });
    dragGesture.handlers.onFinalize({}, true);
    expect(commitOrderMove).not.toHaveBeenCalled();
    expect(orderDragState.activeObjectId.value).toBe('');
  });

  it('leaves an ordinary drag alone: the long-press never starts once the finger has travelled', () => {
    const { orderDragState, tradeLineActionZones, tradeLineRows } = setup();
    const commitOrderMove = vi.fn();
    const dragGesture = createNativeOrderDragGesture({
      beginOrderMove: vi.fn(),
      commitOrderMove,
      frame,
      orderDragState,
      orderDragZones: shared([{ objectId: 'order-1', price, x1: 40, x2: 100 }]),
      sharedViewport: viewport,
      tradeLabelHeight: 18,
      tradeLineActionZones,
      tradeLineRows,
    }) as any;

    dragGesture.handlers.onTouchesDown(touch(60, centerY), stateManager());
    dragGesture.handlers.onBegin({ x: 60, y: centerY });
    dragGesture.handlers.onUpdate({ translationY: 20 });
    dragGesture.handlers.onEnd({ translationX: 0, translationY: 20 });
    expect(commitOrderMove).toHaveBeenCalledWith('order-1', expect.any(Number), expect.any(Object));
  });

  it('is disabled without a frame', () => {
    const gesture = createNativeOrderLineContextMenuGesture({
      frame: null,
      menuTouchObjectId: shared(''),
      onOpen: vi.fn(),
      orderDragState: createOrderDragState(),
      sharedViewport: viewport,
      tradeLabelHeight: 18,
      tradeLineActionZones: shared([]),
      tradeLineRows: shared([]),
    }) as any;
    expect(gesture.config.enabled).toBe(false);
  });

  it('finds the row under reserved chrome as nothing', () => {
    expect(
      findNativeOrderLineContextMenuRow({
        controlZones: [{ x1: 50, x2: 90, y1: centerY - 20, y2: centerY + 20 }],
        frame,
        rows: [{ objectType: 'order', objectId: 'order-1', price, x1: 40, x2: 120, contextMenu: true }],
        sharedViewport: viewport,
        tradeLabelHeight: 18,
        tradeLineActionZones: [],
        x: 60,
        y: centerY,
      }),
    ).toBeNull();
  });
});
