import type { SkiaTealchartHandle } from '../SkiaTealchart';
import type { DatafeedBar, IBasicDataFeed, IOrderLineAdapter, LibrarySymbolInfo } from '../types';

import React from 'react';

import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { SkiaTealchart } from '../SkiaTealchart';

// TEAL-211, found on the iOS Simulator: a post-only buy of 0.010 at 59,050 stacked over a
// buy of 0.001 at 59,000. Through the full native host, its real hit tests and handlers,
// and the trade-label layout the bridge resolves, in the order gesture-handler fires them.

type Handlers = Record<string, (...args: unknown[]) => void>;

// Reanimated runs a derived value's mapper on the next frame, so a gesture callback reads what
// the last frame resolved. Here they recompute once per `nextFrame()` and after a render; the
// package mock recomputes on every read, which hides a layout the same callback invalidated.
const frames = vi.hoisted(() => ({ epoch: 0 }));
const nextFrame = () => {
  frames.epoch += 1;
};

const captured = vi.hoisted(() => ({
  drag: null as null | { handlers: Handlers },
  dragState: null as null | { active: { value: boolean }; activeObjectId: { value: string } },
  hold: null as null | { handlers: Handlers },
  tap: null as null | { handlers: Handlers },
  input: null as
    | null
    | Parameters<
        typeof import('./interaction/nativeOrderLineContextMenuGesture').createNativeOrderLineContextMenuGesture
      >[0],
}));

vi.mock('./interaction/nativeOrderLineContextMenuGesture', async (original) => {
  const actual = await original<typeof import('./interaction/nativeOrderLineContextMenuGesture')>();
  return {
    ...actual,
    createNativeOrderLineContextMenuGesture: (
      input: Parameters<typeof actual.createNativeOrderLineContextMenuGesture>[0],
    ) => {
      captured.input = input;
      const gesture = actual.createNativeOrderLineContextMenuGesture(input);
      captured.hold = gesture as unknown as typeof captured.hold;
      return gesture;
    },
  };
});
vi.mock('./interaction/nativeOemsDragGestures', async (original) => {
  const actual = await original<typeof import('./interaction/nativeOemsDragGestures')>();
  return {
    ...actual,
    createNativeOrderDragGesture: (input: Parameters<typeof actual.createNativeOrderDragGesture>[0]) => {
      const gesture = actual.createNativeOrderDragGesture(input);
      captured.drag = gesture as unknown as typeof captured.drag;
      captured.dragState = input.orderDragState as unknown as typeof captured.dragState;
      return gesture;
    },
  };
});
vi.mock('./interaction/nativeTapGestures', async (original) => {
  const actual = await original<typeof import('./interaction/nativeTapGestures')>();
  return {
    ...actual,
    createNativeCanvasTapGesture: (input: Parameters<typeof actual.createNativeCanvasTapGesture>[0]) => {
      const gesture = actual.createNativeCanvasTapGesture(input);
      captured.tap = gesture as unknown as typeof captured.tap;
      return gesture;
    },
  };
});
vi.mock('./render/NativeChartCanvasLayers', () => ({ NativeChartCanvasLayers: () => null }));
vi.mock('react-native-reanimated', async (original) => ({
  ...(await original<typeof import('react-native-reanimated')>()),
  useSharedValue: (value: unknown) => React.useRef({ value }).current,
  useDerivedValue: (factory: () => unknown) => {
    const holder = React.useRef({ factory, epoch: -1, value: undefined as unknown });
    if (holder.current.factory !== factory) holder.current = { factory, epoch: -1, value: undefined };
    return React.useMemo(
      () =>
        Object.defineProperty({}, 'value', {
          enumerable: true,
          get() {
            const current = holder.current;
            if (current.epoch !== frames.epoch) {
              current.value = current.factory();
              current.epoch = frames.epoch;
            }
            return current.value;
          },
        }),
      [],
    );
  },
  useAnimatedReaction: (prepare: () => unknown, react: (next: unknown, previous: null) => void) => {
    const value = prepare();
    React.useEffect(() => react(value, null), [value]);
  },
}));
vi.mock('react-native', async (original) => ({
  ...(await original<typeof import('react-native')>()),
  AppState: { addEventListener: () => ({ remove() {} }) },
}));
vi.mock('@shopify/react-native-skia', async (original) => {
  const runtime = await original<typeof import('@shopify/react-native-skia')>();
  return { ...runtime, useCanvasRef: () => React.useRef(null), RoundedRect: runtime.Rect };
});
vi.mock('./TealscriptWebViewWorkerHost', () => ({
  useTealscriptWebViewWorkerBridge: () => ({ createWorker: undefined, hostElement: null }),
}));

afterEach(() => {
  cleanup();
  captured.drag = null;
  captured.dragState = null;
  captured.hold = null;
  captured.tap = null;
  captured.input = null;
});

const start = 1_700_000_000_000;

function feed(): IBasicDataFeed {
  const info: LibrarySymbolInfo = {
    name: 'BTCUSDT',
    full_name: 'BTCUSDT',
    description: 'BTCUSDT',
    type: 'crypto',
    session: '24x7',
    exchange: 'Fixture',
    pricescale: 10,
    minmov: 1,
    supported_resolutions: ['1'],
  };
  // The simulator's range: 58,000 to 61,000, so 50 apart is a couple of points.
  const bars: DatafeedBar[] = [0, 1, 2].map((index) => ({
    time: start + index * 60_000,
    open: 59_800,
    high: 61_000,
    low: 58_000,
    close: 59_800,
    volume: 1,
  }));
  return {
    onReady: (callback) => callback({ supported_resolutions: ['1'] }),
    searchSymbols: (_query, _exchange, _type, callback) => callback([]),
    resolveSymbol: (_name, callback) => callback(info),
    getBars: (_info, _interval, _period, onResult) => onResult(bars),
    subscribeBars() {},
    unsubscribeBars() {},
  };
}

const settle = async () => {
  nextFrame();
  await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
  nextFrame();
};

function manager() {
  return {
    failed: false,
    fail() {
      this.failed = true;
    },
  };
}

async function mountStack() {
  const ref = React.createRef<SkiaTealchartHandle>();
  const onOrderLineContextMenuOpen = vi.fn();
  render(
    <SkiaTealchart
      ref={ref}
      chartKey="teal-211"
      symbol="BTCUSDT"
      interval="1"
      width={402}
      height={700}
      hideLegend
      showTopBar={false}
      datafeed={feed()}
      onOrderLineContextMenuOpen={onOrderLineContextMenuOpen}
    />,
  );
  await waitFor(() => expect(captured.input).not.toBeNull());
  const make = async (price: number, text: string, quantity: string) => {
    const spies = { onCancel: vi.fn(), onMove: vi.fn(), onMoving: vi.fn(), line: null as IOrderLineAdapter | null };
    await act(async () => {
      const line = await ref.current!.activeChart().createOrderLine();
      line.setPrice(price).setQuantity(quantity).setText(text).setEditable(true).setCancellable(true);
      line.setContextMenuItems([{ id: 'chase', text: 'Chase this order' }]);
      line
        .onMove(spies.onMove)
        .onMoving(spies.onMoving)
        .onCancel(spies.onCancel)
        .onContextMenuItemClick(() => {});
      spies.line = line;
    });
    return spies;
  };
  const wide = await make(59_050, 'L [P]', '0.010');
  const narrow = await make(59_000, 'L', '0.001');
  await settle();
  return { ref, onOrderLineContextMenuOpen, wide, narrow };
}

/** The drawn label boxes and the narrow order's ✕, read from the chart's own layout. */
async function readStack() {
  const { sharedPriceToNativeLineY } = await import('./interaction/nativeTradeLineHitTest');
  const input = captured.input!;
  const rows = input.tradeLineRows.value.filter((row) => row.objectType === 'order' && row.contextMenu);
  expect(rows).toHaveLength(2);
  const [wideRow, narrowRow] = [...rows].sort((left, right) => right.price - left.price);
  // Every label is drawn on its own line (TEAL-272).
  const centerOf = (row: typeof wideRow) => sharedPriceToNativeLineY(row.price, input.sharedViewport, input.frame!);
  const narrowCancel = input.tradeLineActionZones.value.find(
    (zone) => zone.objectId === narrowRow.objectId && zone.actionType === 'cancel',
  )!;
  const wideCancel = input.tradeLineActionZones.value.find(
    (zone) => zone.objectId === wideRow.objectId && zone.actionType === 'cancel',
  )!;
  return {
    wideRow,
    narrowRow,
    wideCenter: centerOf(wideRow),
    narrowCenter: centerOf(narrowRow),
    narrowCancel,
    wideCancel,
    labelHeight: input.tradeLabelHeight,
  };
}

const at = (x: number, y: number) => ({ changedTouches: [{ x, y }], allTouches: [{ x, y }] });

it('the fixture draws the narrow label on its line, overlapping the wide one, its ✕ reaching under the wide label', async () => {
  await mountStack();
  const stack = await readStack();
  // Labels sit on their lines and overlap (TEAL-272); the narrow order, made last, is drawn on top.
  expect(stack.narrowCenter - stack.wideCenter).toBeGreaterThan(0);
  expect(stack.narrowCenter - stack.wideCenter).toBeLessThan(stack.labelHeight);
  expect(stack.narrowCancel.x1).toBeLessThan(stack.wideCancel.x1);
  expect(stack.narrowCancel.x1).toBeGreaterThan(stack.wideRow.x1!);
});

// Item 1 (P1): the tap at (185, 343) was inside the wide label and outside its own ✕, and
// cancelled the narrow order beneath it.
it('a tap on an overlapping label text cancels no order, the neighbour beneath it included', async () => {
  const { wide, narrow } = await mountStack();
  const stack = await readStack();
  const x = stack.narrowCancel.x1 + 2;
  // On the wide label's text, just above where the narrow label is drawn: within the narrow ✕'s slop.
  const y = stack.narrowCenter - stack.labelHeight / 2 - 1;
  expect(x).toBeLessThan(stack.wideCancel.x1);

  const drag = captured.drag!.handlers;
  const hold = captured.hold!.handlers;
  const tap = captured.tap!.handlers;
  // A still tap: every gesture sees the touch go down and the pan begin, and it never activates.
  drag.onTouchesDown(at(x, y), manager());
  hold.onTouchesDown(at(x, y), manager());
  tap.onTouchesDown?.(at(x, y), manager());
  act(() => drag.onBegin?.({ x, y }));
  nextFrame();
  act(() => tap.onEnd({ x, y }, true));
  drag.onFinalize({}, false);
  hold.onFinalize();
  await settle();

  expect(narrow.onCancel).not.toHaveBeenCalled();
  expect(wide.onCancel).not.toHaveBeenCalled();
});

// Review on #1594: a tap may travel 8 pt and the pan activates at 2, so a tap that wobbles
// claims the wide label's drag and lifts it out of the stack before the tap ends. The tap acts
// only on the control that was under the finger when it went down.
it.each(['tapFirst', 'dragFirst'] as const)('a wobbling tap on an overlapping label text cancels no order (%s)', async (order) => {
  const { wide, narrow } = await mountStack();
  const stack = await readStack();
  const x = stack.narrowCancel.x1 + 2;
  // On the wide label's text, just above where the narrow label is drawn: within the narrow ✕'s slop.
  const y = stack.narrowCenter - stack.labelHeight / 2 - 1;
  const drag = captured.drag!.handlers;
  const tap = captured.tap!.handlers;

  drag.onTouchesDown(at(x, y), manager());
  tap.onTouchesDown?.(at(x, y), manager());
  act(() => drag.onBegin?.({ x, y }));
  act(() => drag.onStart?.({ x, y: y + 3, translationY: 0 }));
  drag.onUpdate({ translationY: 2 });
  nextFrame();
  // Either may hear the lift first; the layout the tap reads is the last frame's either way.
  const tapEnd = () => act(() => tap.onEnd({ x, y: y + 4 }, true));
  const dragEnd = () => {
    act(() => drag.onEnd({ translationX: 0, translationY: 2 }, true));
    drag.onFinalize({}, true);
  };
  if (order === 'tapFirst') {
    tapEnd();
    dragEnd();
  } else {
    dragEnd();
    tapEnd();
  }
  await settle();

  expect(narrow.onCancel).not.toHaveBeenCalled();
  expect(wide.onCancel).not.toHaveBeenCalled();
  expect(wide.onMove).not.toHaveBeenCalled();
});

// A tap on a ✕ itself still cancels that order.
it('a tap on the narrow label’s ✕ cancels the narrow order', async () => {
  const { wide, narrow } = await mountStack();
  const stack = await readStack();
  const x = (stack.narrowCancel.x1 + stack.narrowCancel.x2) / 2;
  const y = stack.narrowCenter;
  const drag = captured.drag!.handlers;
  const tap = captured.tap!.handlers;

  drag.onTouchesDown(at(x, y), manager());
  tap.onTouchesDown?.(at(x, y), manager());
  act(() => drag.onBegin?.({ x, y }));
  nextFrame();
  act(() => tap.onEnd({ x, y }, true));
  drag.onFinalize({}, false);
  await settle();

  expect(narrow.onCancel).toHaveBeenCalledTimes(1);
  expect(wide.onCancel).not.toHaveBeenCalled();
});

// Item 2: a long-press on the lower label opened no menu.
it('a still long-press on the lower overlapping label opens that label’s menu', async () => {
  const { onOrderLineContextMenuOpen } = await mountStack();
  const stack = await readStack();
  // The label's lower edge, where a finger as easily lands as on its middle.
  const x = stack.narrowRow.x1! + 4;
  const y = stack.narrowCenter + stack.labelHeight / 2 - 1;

  const drag = captured.drag!.handlers;
  const hold = captured.hold!.handlers;
  drag.onTouchesDown(at(x, y), manager());
  const holdTouch = manager();
  hold.onTouchesDown(at(x, y), holdTouch);
  expect(holdTouch.failed).toBe(false);
  act(() => drag.onBegin?.({ x, y }));
  nextFrame();
  // Nothing lifted the label out of the stack while the finger rested on it.
  expect(captured.dragState!.activeObjectId.value).toBe('');
  act(() => hold.onStart({ x, y }));
  hold.onFinalize();
  drag.onFinalize({}, false);

  expect(onOrderLineContextMenuOpen).toHaveBeenCalledWith(stack.narrowRow.objectId);
  expect(await screen.findByRole('button', { name: 'Chase this order' })).toBeTruthy();
  const after = await readStack();
  expect(after.narrowCenter).toBe(stack.narrowCenter);
  expect(after.wideCenter).toBe(stack.wideCenter);
});

// Item 2, a resting finger's drift: the drag activates, then the hold completes on the same label.
it('a drifting long-press on the lower overlapping label still opens that label’s menu', async () => {
  const { onOrderLineContextMenuOpen, narrow } = await mountStack();
  const stack = await readStack();
  // Low on the label, where a finger as easily lands.
  const x = stack.narrowRow.x1! + 4;
  const y = stack.narrowCenter + 4;

  const drag = captured.drag!.handlers;
  const hold = captured.hold!.handlers;
  drag.onTouchesDown(at(x, y), manager());
  const holdTouch = manager();
  hold.onTouchesDown(at(x, y), holdTouch);
  act(() => drag.onBegin?.({ x, y }));
  nextFrame();
  act(() => drag.onStart?.({ x, y: y + 3, translationY: 0 }));
  drag.onUpdate({ translationY: 4 });
  hold.onTouchesMove(at(x, y + 7), holdTouch);
  nextFrame();
  expect(holdTouch.failed).toBe(false);
  act(() => hold.onStart({ x, y: y + 7 }));
  hold.onFinalize();
  act(() => drag.onEnd({ translationX: 0, translationY: 4 }, true));
  drag.onFinalize({}, true);
  await settle();

  expect(onOrderLineContextMenuOpen).toHaveBeenCalledWith(stack.narrowRow.objectId);
  expect(narrow.onMove).not.toHaveBeenCalled();
});

// Items 2 and 4: a touch that never moves claims no drag. It leaves the stack alone, and tells
// the host nothing moved, since no onMove will follow.
it('a still press neither lifts its label nor reports a move', async () => {
  const { wide, narrow } = await mountStack();
  const stack = await readStack();
  const x = stack.narrowRow.x1! + 4;
  const y = stack.narrowCenter;

  const drag = captured.drag!.handlers;
  drag.onTouchesDown(at(x, y), manager());
  act(() => drag.onBegin?.({ x, y }));
  nextFrame();
  expect(captured.dragState!.activeObjectId.value).toBe('');
  expect((await readStack()).narrowCenter).toBe(stack.narrowCenter);
  drag.onFinalize({}, false);
  await settle();

  expect(narrow.onMoving).not.toHaveBeenCalled();
  expect(wide.onMoving).not.toHaveBeenCalled();
});

// Item 4: the host captures its amend intent on onMoving and spends it on onMove, so an
// onMoving no onMove follows left a stale intent that failed the next drag's age check.
it('a long-press then a drag reports one move with one moving, for the dragged order', async () => {
  const { narrow, wide } = await mountStack();
  const stack = await readStack();
  const x = stack.narrowRow.x1! + 4;
  const y = stack.narrowCenter;
  const drag = captured.drag!.handlers;
  const hold = captured.hold!.handlers;

  // The still hold that opens the menu.
  drag.onTouchesDown(at(x, y), manager());
  hold.onTouchesDown(at(x, y), manager());
  act(() => drag.onBegin?.({ x, y }));
  nextFrame();
  act(() => hold.onStart({ x, y }));
  hold.onFinalize();
  drag.onFinalize({}, false);
  await settle();
  expect(narrow.onMoving).not.toHaveBeenCalled();

  // Then a 20 pt drag.
  drag.onTouchesDown(at(x, y), manager());
  const holdAgain = manager();
  hold.onTouchesDown(at(x, y), holdAgain);
  act(() => drag.onBegin?.({ x, y }));
  act(() => drag.onStart?.({ x, y: y + 2, translationY: 0 }));
  drag.onUpdate({ translationY: 20 });
  hold.onTouchesMove(at(x, y + 20), holdAgain);
  nextFrame();
  act(() => drag.onEnd({ translationX: 0, translationY: 20 }, true));
  drag.onFinalize({}, true);
  hold.onFinalize();
  await settle();

  expect(narrow.onMoving).toHaveBeenCalledTimes(1);
  expect(narrow.onMove).toHaveBeenCalledTimes(1);
  expect(narrow.onMoving.mock.invocationCallOrder[0]).toBeLessThan(narrow.onMove.mock.invocationCallOrder[0]);
  expect(wide.onMoving).not.toHaveBeenCalled();
  expect(wide.onMove).not.toHaveBeenCalled();
});

// The pan activates 2 pt from the touch-down; near the seam between two overlapping labels those
// points can cross onto the neighbour, and the drag must still move the label touched.
it('a drag that activates over the neighbouring label moves the label it went down on', async () => {
  const { narrow, wide } = await mountStack();
  const stack = await readStack();
  // Over both labels' bodies, so either drag zone could take the touch.
  const x = Math.max(stack.wideRow.x1!, stack.narrowRow.x1!) + 4;
  // On the wide label's text, just above where the narrow label is drawn: within the narrow ✕'s slop.
  const y = stack.narrowCenter - stack.labelHeight / 2 - 1;
  // Where the narrow label's drawn box begins, over the wide one.
  const seam = stack.narrowCenter - stack.labelHeight / 2;
  expect(y).toBeLessThan(seam);
  expect(y + 3).toBeGreaterThan(seam);
  const drag = captured.drag!.handlers;

  drag.onTouchesDown(at(x, y), manager());
  act(() => drag.onBegin?.({ x, y }));
  act(() => drag.onStart?.({ x, y: y + 3, translationY: 0 }));
  expect(captured.dragState!.activeObjectId.value).toBe(stack.wideRow.objectId);
  drag.onUpdate({ translationY: 20 });
  nextFrame();
  act(() => drag.onEnd({ translationX: 0, translationY: 20 }, true));
  drag.onFinalize({}, true);
  await settle();

  expect(wide.onMove).toHaveBeenCalledTimes(1);
  expect(narrow.onMove).not.toHaveBeenCalled();
});

// Review on #1594: onMoving is the host's cue that an onMove will follow. A drag that activates
// but never commits must not send it: a short drag released under the commit distance, or a
// drifting hold whose menu opens and retires the drag.
it('a drag released under the commit distance reports no move', async () => {
  const { narrow } = await mountStack();
  const stack = await readStack();
  const x = stack.narrowRow.x1! + 4;
  const y = stack.narrowCenter;
  const drag = captured.drag!.handlers;

  drag.onTouchesDown(at(x, y), manager());
  act(() => drag.onBegin?.({ x, y }));
  act(() => drag.onStart?.({ x, y: y + 2, translationY: 0 }));
  act(() => drag.onUpdate({ translationY: 4 }));
  act(() => drag.onEnd({ translationX: 0, translationY: 4 }, true));
  drag.onFinalize({}, true);
  await settle();

  expect(narrow.onMoving).not.toHaveBeenCalled();
  expect(narrow.onMove).not.toHaveBeenCalled();
});

it('a drifting hold whose menu opens reports no move', async () => {
  const { narrow, onOrderLineContextMenuOpen } = await mountStack();
  const stack = await readStack();
  const x = stack.narrowRow.x1! + 4;
  const y = stack.narrowCenter;
  const drag = captured.drag!.handlers;
  const hold = captured.hold!.handlers;

  drag.onTouchesDown(at(x, y), manager());
  const holdTouch = manager();
  hold.onTouchesDown(at(x, y), holdTouch);
  act(() => drag.onBegin?.({ x, y }));
  act(() => drag.onStart?.({ x, y: y + 2, translationY: 0 }));
  act(() => drag.onUpdate({ translationY: 7 }));
  hold.onTouchesMove(at(x, y + 9), holdTouch);
  nextFrame();
  act(() => hold.onStart({ x, y: y + 9 }));
  hold.onFinalize();
  act(() => drag.onEnd({ translationX: 0, translationY: 7 }, true));
  drag.onFinalize({}, true);
  await settle();

  expect(onOrderLineContextMenuOpen).toHaveBeenCalledWith(stack.narrowRow.objectId);
  expect(narrow.onMoving).not.toHaveBeenCalled();
  expect(narrow.onMove).not.toHaveBeenCalled();
});

// A quick flick can commit inside the hold's tolerance, before any update crossed it.
it('a drag that commits reports one moving before its move, however short', async () => {
  const { narrow } = await mountStack();
  const stack = await readStack();
  const x = stack.narrowRow.x1! + 4;
  const y = stack.narrowCenter;
  const drag = captured.drag!.handlers;

  drag.onTouchesDown(at(x, y), manager());
  act(() => drag.onBegin?.({ x, y }));
  act(() => drag.onStart?.({ x, y: y + 2, translationY: 0 }));
  act(() => drag.onUpdate({ translationY: 7 }));
  act(() => drag.onEnd({ translationX: 0, translationY: 7 }, true));
  drag.onFinalize({}, true);
  await settle();

  expect(narrow.onMoving).toHaveBeenCalledTimes(1);
  expect(narrow.onMove).toHaveBeenCalledTimes(1);
  expect(narrow.onMoving.mock.invocationCallOrder[0]).toBeLessThan(narrow.onMove.mock.invocationCallOrder[0]);
});

it('a drag out past the hold and back under the commit distance reports no move', async () => {
  const { narrow } = await mountStack();
  const stack = await readStack();
  const x = stack.narrowRow.x1! + 4;
  const y = stack.narrowCenter;
  const drag = captured.drag!.handlers;

  drag.onTouchesDown(at(x, y), manager());
  act(() => drag.onBegin?.({ x, y }));
  act(() => drag.onStart?.({ x, y: y + 2, translationY: 0 }));
  act(() => drag.onUpdate({ translationY: 20 }));
  act(() => drag.onUpdate({ translationY: 3 }));
  act(() => drag.onEnd({ translationX: 0, translationY: 3 }, true));
  drag.onFinalize({}, true);
  await settle();

  expect(narrow.onMoving).not.toHaveBeenCalled();
  expect(narrow.onMove).not.toHaveBeenCalled();
});

// The adapter's onMove delegates to whatever the host set last, so a callback swapped mid-drag
// takes the move, and the host still hears one onMoving right before it. A refused commit is
// covered where the render data's callbacks are replaced (nativeOrderMoveRuntime.test.tsx).
it('a drag whose line takes a new onMove mid-drag reports one move, to the new callback', async () => {
  const { narrow } = await mountStack();
  const stack = await readStack();
  const x = stack.narrowRow.x1! + 4;
  const y = stack.narrowCenter;
  const drag = captured.drag!.handlers;
  const replacement = vi.fn();

  drag.onTouchesDown(at(x, y), manager());
  act(() => drag.onBegin?.({ x, y }));
  act(() => drag.onStart?.({ x, y: y + 2, translationY: 0 }));
  act(() => drag.onUpdate({ translationY: 30 }));
  await act(async () => {
    narrow.line!.onMove(replacement);
  });
  await settle();
  act(() => drag.onEnd({ translationX: 0, translationY: 30 }, true));
  drag.onFinalize({}, true);
  await settle();

  expect(narrow.onMove).not.toHaveBeenCalled();
  expect(replacement).toHaveBeenCalledTimes(1);
  expect(narrow.onMoving).toHaveBeenCalledTimes(1);
  expect(narrow.onMoving.mock.invocationCallOrder[0]).toBeLessThan(replacement.mock.invocationCallOrder[0]);
});
