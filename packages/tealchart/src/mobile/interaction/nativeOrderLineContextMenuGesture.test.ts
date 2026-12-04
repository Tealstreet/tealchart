import type { NativeTradeLabelLayout } from './nativeTradeLineHitTest';
import type { SharedValue } from 'react-native-reanimated';
import type { NativeViewportSharedValues } from '../render/nativeSharedViewport';
import type { NativeTradeLineActionZone, NativeTradeLineRow } from '../utils/tradeLineLayout';
import type { NativeOrderDragInteractionState } from './nativeOemsDragState';

import { describe, expect, it, vi } from 'vitest';

import { createNativeChartFrameFromPanes } from '../render/nativeChartFrame';
import { createNativeOrderDragGesture } from './nativeOemsDragGestures';
import { NATIVE_BRACKET_DRAG_THRESHOLD } from './nativeOemsDragState';
import {
  createNativeOrderLineContextMenuGesture,
  createNativeOrderLineMenuDoubleTapGesture,
  findNativeOrderLineContextMenuRow,
  NATIVE_ORDER_LINE_CONTEXT_MENU_LONG_PRESS_MS,
  NATIVE_ORDER_LINE_MENU_DOUBLE_TAP_MAX_TRAVEL,
  NATIVE_ORDER_LINE_MENU_MAX_TRAVEL,
  NATIVE_ORDER_LINE_MENU_MAX_Y_TRAVEL,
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
    touchObjectId: shared(''),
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
  layout,
}: {
  rows?: NativeTradeLineRow[];
  actionZones?: NativeTradeLineActionZone[];
  layout?: NativeTradeLabelLayout;
} = {}) {
  const onOpen = vi.fn();
  const orderDragState = createOrderDragState();
  const tradeLineRows = shared(rows);
  const tradeLineActionZones = shared(actionZones);
  const gesture = createNativeOrderLineContextMenuGesture({
    frame,
    menuTouchObjectId: shared(''),
    menuTouchStartY: shared(0),
    onOpen,
    orderDragState,
    sharedViewport: viewport,
    tradeLabelHeight: 18,
    tradeLineActionZones,
    tradeLineRows,
    tradeLabelLayout: layout ? shared(layout) : undefined,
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
    labelOnly: true,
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
  // Review A (P2): the numbers themselves, not the exports compared with themselves.
  it('holds for 500 ms, with 24 pt for sideways drift and 10 pt vertical', () => {
    const { gesture } = setup();
    expect(gesture.config.minDuration).toBe(500);
    expect(gesture.config.maxDistance).toBe(24);
    expect(NATIVE_ORDER_LINE_CONTEXT_MENU_LONG_PRESS_MS).toBe(500);
    expect(NATIVE_ORDER_LINE_MENU_MAX_TRAVEL).toBe(24);
    expect(NATIVE_ORDER_LINE_MENU_MAX_Y_TRAVEL).toBe(10);
  });

  it('holds at exactly 10 pt of vertical drift and fails just past it, either way', () => {
    for (const [dy, fails] of [
      [10, false],
      [-10, false],
      [10.01, true],
      [-10.01, true],
    ] as const) {
      const { gesture } = setup();
      const manager = stateManager();
      gesture.handlers.onTouchesDown(touch(60, centerY), manager);
      gesture.handlers.onTouchesMove(touch(60, centerY + dy), manager);
      expect(manager.failed, String(dy)).toBe(fails);
    }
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

  it('refuses a long-press on the bare line or outside the painted label (TEAL-318)', () => {
    for (const x of [24, 130, 160]) {
      const { gesture, onOpen } = setup({ rows: [lineRow()] });
      const manager = stateManager();
      gesture.handlers.onTouchesDown(touch(x, centerY + 6), manager);
      expect(manager.failed, String(x)).toBe(true);
      gesture.handlers.onStart({ x, y: centerY + 6 });
      expect(onOpen).not.toHaveBeenCalled();
    }
  });

  it('picks only the painted label under the pointer, in either draw order', () => {
    const near = 64_000 - ((centerY + 10 - frame.mainPane.top) / frame.mainPane.height) * 2_000;
    const rows = [lineRow({ objectId: 'order-far' }), lineRow({ objectId: 'order-near', price: near })];
    expect(hitAt(rows, 60, centerY + 8)?.objectId).toBe('order-near');
    expect(hitAt(rows, 60, centerY + 3)?.objectId).toBe('order-near');
    expect(hitAt([...rows].reverse(), 60, centerY + 3)?.objectId).toBe('order-far');
    expect(hitAt(rows, 140, centerY + 8)).toBeNull();
    expect(hitAt([lineRow()], 60, centerY + 10)).toBeNull();
    const tie = [lineRow({ objectId: 'order-under' }), lineRow({ objectId: 'order-over' })];
    expect(hitAt(tie, 60, centerY)?.objectId).toBe('order-over');
  });

  it('holds only the exact visible axis-tag owner, including a held scale', () => {
    const layout: NativeTradeLabelLayout = {
      staticPriceScale: { top: frame.mainPane.top, height: frame.mainPane.height, priceMin: 1, priceMax: 2 },
      axisTags: [
        { id: 'order:order-1', originalY: centerY, centerY, height: 14, trade: true },
        { id: 'order:order-2', originalY: centerY, centerY: centerY + 14, height: 14, trade: true },
        { id: 'liquidation', originalY: centerY, centerY: centerY + 28, height: 14, trade: true },
        { id: 'overflow', originalY: centerY, centerY: centerY - 14, height: 14, overflowCount: 2 },
      ],
    };
    const rows = [lineRow(), lineRow({ objectId: 'order-2' })];
    for (const [y, owner] of [[centerY, 'order-1'], [centerY + 14, 'order-2'], [centerY + 28, null], [centerY - 14, null]] as const) {
      const { gesture, onOpen } = setup({ rows, layout });
      const manager = stateManager();
      const x = frame.priceAxisHitLeft + 4;
      gesture.handlers.onTouchesDown(touch(x, y), manager);
      expect(manager.failed).toBe(owner === null);
      gesture.handlers.onStart({ x, y });
      if (owner) expect(onOpen).toHaveBeenCalledExactlyOnceWith(owner, x, y);
      else expect(onOpen).not.toHaveBeenCalled();
    }
    layout.axisTags[0].hidden = true;
    const { gesture, onOpen } = setup({ rows, layout });
    const manager = stateManager();
    const x = frame.priceAxisHitLeft + 4;
    gesture.handlers.onTouchesDown(touch(x, centerY), manager);
    expect(manager.failed).toBe(true);
    gesture.handlers.onStart({ x, y: centerY });
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('lets a bare-line drag commit after the order hold declines it', () => {
    const { gesture, onOpen, orderDragState, tradeLineActionZones, tradeLineRows } = setup({ rows: [lineRow()] });
    const commitOrderMove = vi.fn();
    const drag = createNativeOrderDragGesture({
      beginOrderMove: vi.fn(), commitOrderMove, frame, orderDragState,
      orderDragZones: shared([{ objectId: 'order-1', price, x1: 20, x2: 170 }]),
      sharedViewport: viewport, tradeLabelHeight: 18, tradeLineActionZones, tradeLineRows,
    }) as any;
    const x = 140;
    const menuManager = stateManager();
    gesture.handlers.onTouchesDown(touch(x, centerY), menuManager);
    expect(menuManager.failed).toBe(true);
    const dragManager = stateManager();
    drag.handlers.onTouchesDown(touch(x, centerY), dragManager);
    expect(dragManager.failed).toBe(false);
    drag.handlers.onStart({ x, y: centerY });
    drag.handlers.onUpdate({ translationY: 30 });
    drag.handlers.onEnd({ translationX: 0, translationY: 30 }, true);
    expect(commitOrderMove).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();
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

    // One finger: both gestures see it go down; the drag claims the line as the pan activates.
    dragGesture.handlers.onTouchesDown(touch(60, centerY), stateManager());
    menuGesture.handlers.onTouchesDown(touch(60, centerY), stateManager());
    dragGesture.handlers.onStart({ x: 60, y: centerY });
    expect(orderDragState.active.value).toBe(true);
    // A little jitter while holding is still a hold.
    dragGesture.handlers.onUpdate({ translationY: 3 });

    menuGesture.handlers.onStart({ x: 60, y: centerY });
    expect(onOpen).toHaveBeenCalledWith('order-1', 60, centerY);
    expect(orderDragState.active.value).toBe(false);
    expect(orderDragState.activeObjectId.value).toBe('');

    // The finger now travels well past the commit threshold and lifts.
    dragGesture.handlers.onUpdate({ translationY: 40 });
    dragGesture.handlers.onEnd({ translationX: 0, translationY: 40 }, true);
    dragGesture.handlers.onFinalize({}, true);
    expect(commitOrderMove).not.toHaveBeenCalled();
    expect(orderDragState.activeObjectId.value).toBe('');
  });

  // TEAL-211: a still hold leaves the drag pending, and its label in the stack. The menu disarms
  // it, so a finger that moves after the menu opens never activates a drag on the order.
  it('disarms a drag still pending when the menu opens, so it never claims the line afterwards', () => {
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

    dragGesture.handlers.onTouchesDown(touch(60, centerY), stateManager());
    menuGesture.handlers.onTouchesDown(touch(60, centerY), stateManager());
    expect(orderDragState.touchArmed!.value).toBe(true);
    expect(orderDragState.activeObjectId.value).toBe('');

    menuGesture.handlers.onStart({ x: 60, y: centerY });
    expect(onOpen).toHaveBeenCalledWith('order-1', 60, centerY);
    expect(orderDragState.touchArmed!.value).toBe(false);

    // The finger moves on with the menu open: the pan activates, travels and lifts.
    dragGesture.handlers.onStart({ x: 60, y: centerY + 2 });
    dragGesture.handlers.onUpdate({ translationY: 40 });
    dragGesture.handlers.onEnd({ translationX: 0, translationY: 40 }, true);
    dragGesture.handlers.onFinalize({}, true);
    expect(orderDragState.activeObjectId.value).toBe('');
    expect(beginOrderMove).not.toHaveBeenCalled();
    expect(commitOrderMove).not.toHaveBeenCalled();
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
    dragGesture.handlers.onStart({ x: 60, y: centerY });
    dragGesture.handlers.onUpdate({ translationY: 20 });
    dragGesture.handlers.onEnd({ translationX: 0, translationY: 20 }, true);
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

// TEAL-62: a held finger drifts. The drag starts as the pan activates, 2 pt in; the hold still
// wins inside 10 pt of vertical drift, and a menu never amends. A real drag amends as before.
describe('a hold that drifts, beside the order drag', () => {
  const dragTouchSequence = () => ({ sequence: expect.any(Number), startedAt: expect.any(Number) });
  const withDrag = () => {
    const menu = setup();
    const commitOrderMove = vi.fn();
    const drag = createNativeOrderDragGesture({
      beginOrderMove: vi.fn(),
      commitOrderMove,
      frame,
      orderDragState: menu.orderDragState,
      orderDragZones: shared([{ objectId: 'order-1', price, x1: 40, x2: 100 }]),
      sharedViewport: viewport,
      tradeLabelHeight: 18,
      tradeLineActionZones: menu.tradeLineActionZones,
      tradeLineRows: menu.tradeLineRows,
    }) as any;
    const down = () => {
      drag.handlers.onTouchesDown(touch(60, centerY), stateManager());
      const manager = stateManager();
      menu.gesture.handlers.onTouchesDown(touch(60, centerY), manager);
      drag.handlers.onStart({ x: 60, y: centerY });
      return manager;
    };
    /** The finger, `dy` points from where it went down; the drag follows it. */
    const move = (manager: ReturnType<typeof stateManager>, dy: number, dx = 0) => {
      menu.gesture.handlers.onTouchesMove(touch(60 + dx, centerY + dy), manager);
      drag.handlers.onUpdate({ translationY: dy });
    };
    const lift = (dy: number) => {
      drag.handlers.onEnd({ translationX: 0, translationY: dy }, true);
      drag.handlers.onFinalize({}, true);
      menu.gesture.handlers.onFinalize();
    };
    return { ...menu, drag, commitOrderMove, down, move, lift };
  };

  it('opens the menu after 9 pt of vertical drift, snaps the line back and sends no amend', () => {
    const f = withDrag();
    const manager = f.down();
    f.move(manager, 9);
    // The preview moved past the drag's own commit distance: a real 1-tick move, were it a drag.
    expect(9).toBeGreaterThan(NATIVE_BRACKET_DRAG_THRESHOLD);
    expect(f.orderDragState.activePrice.value).not.toBe(price);
    expect(manager.failed).toBe(false);

    f.gesture.handlers.onStart({ x: 60, y: centerY + 9 });
    expect(f.onOpen).toHaveBeenCalledTimes(1);
    expect(f.orderDragState.active.value).toBe(false);
    expect(f.orderDragState.activeObjectId.value).toBe('');

    f.move(manager, 9);
    f.lift(9);
    expect(f.commitOrderMove).not.toHaveBeenCalled();
  });

  it('fails the hold past 10 pt of vertical drift, and the drag amends as before', () => {
    const f = withDrag();
    const manager = f.down();
    f.move(manager, 11);
    expect(manager.failed).toBe(true);
    f.lift(11);
    expect(f.onOpen).not.toHaveBeenCalled();
    expect(f.commitOrderMove).toHaveBeenCalledTimes(1);
    expect(f.commitOrderMove).toHaveBeenCalledWith('order-1', expect.any(Number), dragTouchSequence());
    expect(f.commitOrderMove.mock.calls[0][1]).not.toBe(price);
  });

  it('rides out jitter under the threshold, then opens the menu with no amend', () => {
    const f = withDrag();
    const manager = f.down();
    for (const dy of [3, -6, 7, -9, 10, -4]) f.move(manager, dy);
    expect(manager.failed).toBe(false);
    f.gesture.handlers.onStart({ x: 60, y: centerY - 4 });
    expect(f.onOpen).toHaveBeenCalledTimes(1);
    f.lift(-4);
    expect(f.commitOrderMove).not.toHaveBeenCalled();
  });

  it('a slow drag that crosses the threshold at 400 ms is a drag', () => {
    const f = withDrag();
    const manager = f.down();
    for (const dy of [2, 4, 6, 8, 10]) f.move(manager, dy);
    expect(manager.failed).toBe(false);
    f.move(manager, 12);
    expect(manager.failed).toBe(true);
    for (const dy of [20, 30]) f.move(manager, dy);
    f.lift(30);
    expect(f.onOpen).not.toHaveBeenCalled();
    expect(f.commitOrderMove).toHaveBeenCalledTimes(1);
  });

  it('a release at 300 ms with sub-threshold movement is an ordinary drag end, no menu', () => {
    const f = withDrag();
    const manager = f.down();
    f.move(manager, 8);
    // The hold never reached its threshold, so onStart never runs.
    f.lift(8);
    expect(manager.failed).toBe(false);
    expect(f.onOpen).not.toHaveBeenCalled();
    expect(f.commitOrderMove).toHaveBeenCalledTimes(1);
  });

  it('ignores sideways drift within the hold, which moves no order', () => {
    const f = withDrag();
    const manager = f.down();
    f.move(manager, 0, 20);
    expect(manager.failed).toBe(false);
  });

  it('opens once per touch, so the host feedback fires once', () => {
    const f = withDrag();
    f.down();
    f.gesture.handlers.onStart({ x: 60, y: centerY });
    f.gesture.handlers.onStart({ x: 60, y: centerY });
    expect(f.onOpen).toHaveBeenCalledTimes(1);
  });

  // Review B on #1573 at 425f0b29: a recognized hold whose line moved or lost its menu mid-press
  // returned before retiring the drag, so the lift committed the drift as an amend.
  it.each([
    ['moved', () => lineRow({ price: price + 500 })],
    ['lost its menu', () => lineRow({ contextMenu: undefined })],
  ] as const)('never amends when the line %s during a drifting hold', (_change, changed) => {
    const f = withDrag();
    const manager = f.down();
    f.move(manager, 9);
    expect(manager.failed).toBe(false);
    f.tradeLineRows.value = [changed()];
    f.gesture.handlers.onStart({ x: 60, y: centerY + 9 });
    expect(f.onOpen).not.toHaveBeenCalled();
    expect(f.orderDragState.active.value).toBe(false);
    f.lift(9);
    expect(f.commitOrderMove).not.toHaveBeenCalled();
  });
});

describe('native order-line menu double-tap (TEAL-62)', () => {
  const doubleTapSetup = (rows: NativeTradeLineRow[] = [lineRow()]) => {
    const onOpen = vi.fn();
    const orderDragState = createOrderDragState();
    const tradeLineRows = shared(rows);
    const tradeLineActionZones = shared<NativeTradeLineActionZone[]>([]);
    const menuTapClaim = shared('');
    const gesture = createNativeOrderLineMenuDoubleTapGesture({
      frame,
      doubleTapObjectId: shared(''),
      doubleTapStartX: shared(0),
      doubleTapStartY: shared(0),
      menuTapClaim,
      onOpen,
      orderDragState,
      sharedViewport: viewport,
      tradeLabelHeight: 18,
      tradeLineActionZones,
      tradeLineRows,
    }) as any;
    const commitOrderMove = vi.fn();
    // The real order drag on the same label, sharing the claim as the runtime wires it.
    const drag = createNativeOrderDragGesture({
      beginOrderMove: vi.fn(),
      commitOrderMove,
      frame,
      orderDragState,
      orderDragZones: shared([{ objectId: 'order-1', price, x1: 40, x2: 100 }]),
      menuTapClaim,
      sharedViewport: viewport,
      tradeLabelHeight: 18,
      tradeLineActionZones,
      tradeLineRows,
    }) as any;
    return {
      gesture,
      onOpen,
      orderDragState,
      tradeLineRows,
      tradeLineActionZones,
      drag,
      commitOrderMove,
      menuTapClaim,
    };
  };
  const tapTwice = (gesture: any, x: number, y: number) => {
    const first = stateManager();
    gesture.handlers.onTouchesDown(touch(x, y), first);
    const second = stateManager();
    if (!first.failed) gesture.handlers.onTouchesDown(touch(x, y), second);
    return { failed: first.failed || second.failed };
  };

  it('is two taps, each held to the drag commit distance of 5 pt', () => {
    const { gesture } = doubleTapSetup();
    expect(gesture.config.numberOfTaps).toBe(2);
    expect(gesture.config.maxDistance).toBe(5);
    expect(NATIVE_ORDER_LINE_MENU_DOUBLE_TAP_MAX_TRAVEL).toBe(5);
    expect(NATIVE_ORDER_LINE_MENU_DOUBLE_TAP_MAX_TRAVEL).toBe(NATIVE_BRACKET_DRAG_THRESHOLD);
  });

  it('keeps a tap at exactly 5 pt from its own touch-down and fails one just past it', () => {
    for (const [dy, fails] of [
      [5, false],
      [5.01, true],
    ] as const) {
      const { gesture, menuTapClaim } = doubleTapSetup();
      const manager = stateManager();
      gesture.handlers.onTouchesDown(touch(60, centerY), manager);
      gesture.handlers.onTouchesMove(touch(60, centerY + dy), manager);
      expect(manager.failed, String(dy)).toBe(fails);
      expect(menuTapClaim.value, String(dy)).toBe(fails ? '' : 'order-1');
    }
  });

  it('opens the menu once on the label or the line, with no amend and no drag left behind', () => {
    for (const x of [60, 150]) {
      const f = doubleTapSetup();
      const { drag, commitOrderMove } = f;
      // Each tap arms the drag on the label; a tap moves less than it commits from.
      drag.handlers.onTouchesDown(touch(x, centerY), stateManager());
      drag.handlers.onFinalize({}, false);
      expect(tapTwice(f.gesture, x, centerY).failed).toBe(false);
      drag.handlers.onTouchesDown(touch(x, centerY), stateManager());
      drag.handlers.onStart({ x, y: centerY });
      f.gesture.handlers.onEnd({ x, y: centerY }, true);
      drag.handlers.onEnd({ translationX: 0, translationY: NATIVE_ORDER_LINE_MENU_DOUBLE_TAP_MAX_TRAVEL }, true);
      drag.handlers.onFinalize({}, true);
      f.gesture.handlers.onFinalize();
      expect(f.onOpen).toHaveBeenCalledTimes(1);
      expect(f.onOpen).toHaveBeenCalledWith('order-1', x, centerY);
      expect(commitOrderMove).not.toHaveBeenCalled();
      expect(f.orderDragState.activeObjectId.value).toBe('');
    }
  });

  it('arms nowhere else: off a line, on a line without menu items, or across two orders', () => {
    expect(tapTwice(doubleTapSetup().gesture, 140, centerY + 40).failed).toBe(true);
    expect(tapTwice(doubleTapSetup([lineRow({ contextMenu: undefined })]).gesture, 60, centerY).failed).toBe(true);

    const near = 64_000 - ((centerY + 30 - frame.mainPane.top) / frame.mainPane.height) * 2_000;
    const two = doubleTapSetup([lineRow(), lineRow({ objectId: 'order-2', price: near })]);
    two.gesture.handlers.onTouchesDown(touch(60, centerY), stateManager());
    const second = stateManager();
    two.gesture.handlers.onTouchesDown(touch(60, centerY + 30), second);
    expect(second.failed).toBe(true);
  });

  // CodeRabbit on #1573: RNGH's maxDistance runs from the FIRST tap's touch-down, so a second tap
  // landing off it could travel up to twice the commit distance. Each tap is measured from its own.
  it("fails a tap that travels past the drag's commit distance from its own touch-down", () => {
    const f = doubleTapSetup();
    f.gesture.handlers.onTouchesDown(touch(60, centerY), stateManager());
    f.gesture.handlers.onTouchesMove(touch(60, centerY + 4), stateManager());
    // The second tap lands 4 pt above the first and travels 6 pt down: 2 pt from the first start.
    const second = stateManager();
    f.gesture.handlers.onTouchesDown(touch(60, centerY - 4), second);
    f.gesture.handlers.onTouchesMove(touch(60, centerY + 2), second);
    expect(second.failed).toBe(true);

    const within = doubleTapSetup();
    const tap = stateManager();
    within.gesture.handlers.onTouchesDown(touch(60, centerY), tap);
    within.gesture.handlers.onTouchesMove(touch(63, centerY + 4), tap);
    expect(tap.failed).toBe(false);
  });

  // Review A on #1573 (P1): the pan restarts its translation where it activates, so a tap that stays
  // within 5 pt of its own touch-down can still report more and commit. While the touches are a
  // candidate the line is claimed and the drag refuses to commit, in either callback order.
  describe('a wobbling tap that carries the pan past the commit distance', () => {
    /** A tap at `centerY`: up 5 (the pan activates 2 pt in), then down to 4.9 below. */
    const wobble = (f: ReturnType<typeof doubleTapSetup>, manager: ReturnType<typeof stateManager>) => {
      f.drag.handlers.onTouchesDown(touch(60, centerY), stateManager());
      f.gesture.handlers.onTouchesDown(touch(60, centerY), manager);
      f.drag.handlers.onStart({ x: 60, y: centerY });
      f.gesture.handlers.onTouchesMove(touch(60, centerY - 5), manager);
      // Translation restarts at activation (2 pt up), so 4.9 below the touch-down is 6.9 of travel.
      f.drag.handlers.onUpdate({ translationY: 6.9 });
      f.gesture.handlers.onTouchesMove(touch(60, centerY + 4.9), manager);
      expect(manager.failed).toBe(false);
    };
    const secondTapOpens = (f: ReturnType<typeof doubleTapSetup>, order: 'dragFirst' | 'tapFirst') => {
      const second = stateManager();
      wobble(f, second);
      const dragEnd = () => {
        f.drag.handlers.onEnd({ translationX: 0, translationY: 6.9 }, true);
        f.drag.handlers.onFinalize({}, true);
      };
      const tapEnd = () => {
        f.gesture.handlers.onEnd({ x: 60, y: centerY + 4.9 }, true);
        f.gesture.handlers.onFinalize();
      };
      if (order === 'dragFirst') {
        dragEnd();
        tapEnd();
      } else {
        tapEnd();
        dragEnd();
      }
    };

    it.each(['dragFirst', 'tapFirst'] as const)('opens the menu and never amends (%s)', (order) => {
      const f = doubleTapSetup();
      // The first tap: a still one.
      f.drag.handlers.onTouchesDown(touch(60, centerY), stateManager());
      f.gesture.handlers.onTouchesDown(touch(60, centerY), stateManager());
      f.drag.handlers.onFinalize({}, false);
      secondTapOpens(f, order);
      expect(f.onOpen).toHaveBeenCalledTimes(1);
      expect(f.commitOrderMove).not.toHaveBeenCalled();
      expect(f.menuTapClaim.value).toBe('');
    });

    it('never amends from a wobbling first tap either, while the double-tap waits', () => {
      const f = doubleTapSetup();
      wobble(f, stateManager());
      f.drag.handlers.onEnd({ translationX: 0, translationY: 6.9 }, true);
      f.drag.handlers.onFinalize({}, true);
      expect(f.commitOrderMove).not.toHaveBeenCalled();
    });

    // Review B on #1573: a successful double-tap whose line moved or lost its menu mid-press opened
    // nothing and returned before retiring the drag; its finalize then dropped the claim, and the
    // pan's wobble committed. Recognition retires the drag before the live line is re-read.
    it.each([
      ['moved', () => lineRow({ price: price + 500 })],
      ['lost its menu', () => lineRow({ contextMenu: undefined })],
    ] as const)('never amends when the line %s mid-press, in either callback order', (_change, changed) => {
      for (const order of ['tapFirst', 'dragFirst'] as const) {
        const f = doubleTapSetup();
        f.drag.handlers.onTouchesDown(touch(60, centerY), stateManager());
        f.gesture.handlers.onTouchesDown(touch(60, centerY), stateManager());
        f.drag.handlers.onFinalize({}, false);
        const second = stateManager();
        wobble(f, second);
        f.tradeLineRows.value = [changed()];
        const dragEnd = () => {
          f.drag.handlers.onEnd({ translationX: 0, translationY: 6.9 }, true);
          f.drag.handlers.onFinalize({}, true);
        };
        const tapEnd = () => {
          f.gesture.handlers.onEnd({ x: 60, y: centerY + 4.9 }, true);
          f.gesture.handlers.onFinalize();
        };
        if (order === 'tapFirst') {
          tapEnd();
          dragEnd();
        } else {
          dragEnd();
          tapEnd();
        }
        expect(f.onOpen).not.toHaveBeenCalled();
        expect(f.commitOrderMove).not.toHaveBeenCalled();
        expect(f.orderDragState.active.value).toBe(false);
      }
    });

    // Review B on #1573 at c61f5640: the double-tap claims the menu row on top, the drag the editable
    // order with a drag zone. Where a menu-only order overlaps an editable one they differ, and a
    // claim on the other order must still stop the commit.
    it('never amends an editable order under a double-tap that claimed the menu-only order on top', () => {
      for (const order of ['tapFirst', 'dragFirst'] as const) {
        const f = doubleTapSetup([lineRow(), lineRow({ objectId: 'order-2' })]);
        f.drag.handlers.onTouchesDown(touch(60, centerY), stateManager());
        f.gesture.handlers.onTouchesDown(touch(60, centerY), stateManager());
        f.drag.handlers.onFinalize({}, false);
        const second = stateManager();
        wobble(f, second);
        expect(f.menuTapClaim.value).toBe('order-2');
        const dragEnd = () => {
          f.drag.handlers.onEnd({ translationX: 0, translationY: 6.9 }, true);
          f.drag.handlers.onFinalize({}, true);
        };
        const tapEnd = () => {
          f.gesture.handlers.onEnd({ x: 60, y: centerY + 4.9 }, true);
          f.gesture.handlers.onFinalize();
        };
        if (order === 'tapFirst') {
          tapEnd();
          dragEnd();
        } else {
          dragEnd();
          tapEnd();
        }
        expect(f.commitOrderMove, order).not.toHaveBeenCalled();
        expect(f.onOpen).toHaveBeenCalledWith('order-2', expect.any(Number), expect.any(Number));
      }
    });

    it('lets a real drag after a tap commit: it travels past the tap bound and drops the claim', () => {
      const f = doubleTapSetup();
      f.gesture.handlers.onTouchesDown(touch(60, centerY), stateManager());
      const second = stateManager();
      f.drag.handlers.onTouchesDown(touch(60, centerY), stateManager());
      f.gesture.handlers.onTouchesDown(touch(60, centerY), second);
      f.drag.handlers.onStart({ x: 60, y: centerY });
      f.gesture.handlers.onTouchesMove(touch(60, centerY + 20), second);
      expect(second.failed).toBe(true);
      expect(f.menuTapClaim.value).toBe('');
      f.drag.handlers.onUpdate({ translationY: 20 });
      f.drag.handlers.onEnd({ translationX: 0, translationY: 20 }, true);
      expect(f.commitOrderMove).toHaveBeenCalledTimes(1);
      expect(f.onOpen).not.toHaveBeenCalled();
    });
  });

  it('opens nothing when the second tap ends on another order than the taps began on', () => {
    const near = 64_000 - ((centerY + 30 - frame.mainPane.top) / frame.mainPane.height) * 2_000;
    const f = doubleTapSetup([lineRow(), lineRow({ objectId: 'order-2', price: near })]);
    expect(tapTwice(f.gesture, 60, centerY).failed).toBe(false);
    f.gesture.handlers.onEnd({ x: 60, y: centerY + 30 }, true);
    expect(f.onOpen).not.toHaveBeenCalled();
  });

  it('opens nothing when the line lost its menu between the taps', () => {
    const f = doubleTapSetup();
    expect(tapTwice(f.gesture, 60, centerY).failed).toBe(false);
    f.tradeLineRows.value = [lineRow({ contextMenu: undefined })];
    f.gesture.handlers.onEnd({ x: 60, y: centerY }, true);
    expect(f.onOpen).not.toHaveBeenCalled();
  });
});
