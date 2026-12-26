import type { SkiaTealchartHandle } from '../SkiaTealchart';
import type { DatafeedBar, IBasicDataFeed, IOrderLineAdapter, LibrarySymbolInfo } from '../types';

import React from 'react';

import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterAll, afterEach, expect, it, vi } from 'vitest';

import { SkiaTealchart } from '../SkiaTealchart';

// TEAL-41 end to end through the native host: a long-press on a limit line opens
// the chart's own order-line menu, and the host hears which item was chosen.

const captured = vi.hoisted(() => ({
  onOpen: null as null | ((objectId: string, anchorX: number, anchorY: number) => void),
  /** The latest real gesture and the input it was built from: rows, frame and viewport as rendered. */
  gesture: null as null | { handlers: Record<string, (...args: unknown[]) => void> },
  doubleTap: null as null | { handlers: Record<string, (...args: unknown[]) => void> },
  /** The real order drag the chart composed beside the long-press, and its shared drag state. */
  drag: null as null | { handlers: Record<string, (...args: unknown[]) => void> },
  dragState: null as null | { activePrice: { value: number }; activeObjectId: { value: string } },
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
      captured.onOpen = input.onOpen;
      captured.input = input;
      const gesture = actual.createNativeOrderLineContextMenuGesture(input);
      captured.gesture = gesture as unknown as typeof captured.gesture;
      return gesture;
    },
    createNativeOrderLineMenuDoubleTapGesture: (
      input: Parameters<typeof actual.createNativeOrderLineMenuDoubleTapGesture>[0],
    ) => {
      const gesture = actual.createNativeOrderLineMenuDoubleTapGesture(input);
      captured.doubleTap = gesture as unknown as typeof captured.doubleTap;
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
vi.mock('./render/NativeChartCanvasLayers', () => ({ NativeChartCanvas: () => null }));
vi.mock('react-native-reanimated', async (original) => ({
  ...(await original<typeof import('react-native-reanimated')>()),
  useSharedValue: (value: unknown) => React.useRef({ value }).current,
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
  captured.onOpen = null;
  captured.gesture = null;
  captured.input = null;
});

// Unmounting does not cancel the api's 250ms line-removal timer; let the last test's fire
// while jsdom still provides requestAnimationFrame.
afterAll(async () => {
  await new Promise((resolve) => setTimeout(resolve, 300));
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
  const bars: DatafeedBar[] = [0, 1, 2].map((index) => ({
    time: start + index * 60_000,
    open: 60_000,
    high: 60_100,
    low: 59_900,
    close: 60_000,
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

async function mountWithLimit(position = false) {
  const ref = React.createRef<SkiaTealchartHandle>();
  render(
    <SkiaTealchart
      ref={ref}
      chartKey="teal-41"
      symbol="BTCUSDT"
      interval="1"
      width={800}
      height={500}
      hideLegend
      showTopBar={false}
      datafeed={feed()}
    />,
  );
  await waitFor(() => expect(captured.onOpen).not.toBeNull());
  const onContextMenuItemClick = vi.fn();
  const line = await act(async () => {
    const chart = ref.current!.activeChart();
    const created = position
      ? await chart.createPositionLine({ price: 59_950, quantity: 1 })
      : await chart.createOrderLine({ price: 59_950, quantity: 1 });
    created
      .setContextMenuItems([{ id: 'chase', text: 'Chase this order' }])
      .onContextMenuItemClick(onContextMenuItemClick);
    return created;
  });
  // The api batches line changes onto the next frame.
  await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
  return { line, onContextMenuItemClick };
}

it('opens the line menu on long-press and reports the chosen item with its anchor', async () => {
  const { line, onContextMenuItemClick } = await mountWithLimit();

  act(() => captured.onOpen!('order_1', 140, 220));
  const item = await screen.findByRole('button', { name: 'Chase this order' });
  expect(screen.getByLabelText('Order actions')).toBeTruthy();

  act(() => item.click());
  expect(onContextMenuItemClick).toHaveBeenCalledWith({ itemId: 'chase', anchorX: 140, anchorY: 220 });
  expect(screen.queryByRole('button', { name: 'Chase this order' })).toBeNull();
  line.remove();
});

it('opens nothing for a line whose menu was taken away, and closes an open menu when the line goes', async () => {
  const { line } = await mountWithLimit();

  act(() => captured.onOpen!('order_1', 140, 220));
  await screen.findByRole('button', { name: 'Chase this order' });

  await act(async () => {
    line.remove();
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Chase this order' })).toBeNull());

  act(() => captured.onOpen!('order_1', 140, 220));
  expect(screen.queryByRole('button', { name: 'Chase this order' })).toBeNull();
});

// TEAL-318: exercise the real host, gesture and menu with the rendered row geometry.
it('opens on the label while a bare-line hold leaves the order alone', async () => {
  const ref = React.createRef<SkiaTealchartHandle>();
  const onOrderLineContextMenuOpen = vi.fn();
  render(
    <SkiaTealchart
      ref={ref}
      chartKey="teal-41-line"
      symbol="BTCUSDT"
      interval="1"
      width={400}
      height={700}
      hideLegend
      showTopBar={false}
      datafeed={feed()}
      onOrderLineContextMenuOpen={onOrderLineContextMenuOpen}
    />,
  );
  await waitFor(() => expect(captured.onOpen).not.toBeNull());
  const onContextMenuItemClick = vi.fn();
  const line = await act(async () => {
    const created = await ref.current!.activeChart().createOrderLine();
    created.setPrice(59_950).setQuantity('1').setText('Limit').setEditable(true).setCancellable(true);
    created.setContextMenuItems([{ id: 'chase', text: 'Chase this order' }]);
    created
      .onMove(() => undefined)
      .onCancel(() => undefined)
      .onContextMenuItemClick(onContextMenuItemClick);
    return created;
  });
  await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));

  const { sharedPriceToNativeLineY } = await import('./interaction/nativeTradeLineHitTest');
  const input = captured.input!;
  const label = input.tradeLineRows.value.find((row) => row.contextMenu)!;
  expect(label.contextMenuX1).toBeLessThan(label.x1!);
  const y = sharedPriceToNativeLineY(label.price, input.sharedViewport, input.frame!);
  const longPress = (x: number, hitY = y) => {
    const manager = {
      failed: false,
      fail() {
        this.failed = true;
      },
    };
    const handlers = captured.gesture!.handlers;
    handlers.onTouchesDown({ changedTouches: [{ x, y: hitY }], allTouches: [{ x, y: hitY }] }, manager);
    // The hold reaches its threshold (onStart) with the finger still down: the open is heard then.
    if (!manager.failed) act(() => handlers.onStart({ x, y: hitY }));
    const heardBeforeLift = onOrderLineContextMenuOpen.mock.calls.length;
    handlers.onFinalize();
    expect(onOrderLineContextMenuOpen.mock.calls.length).toBe(heardBeforeLift);
    return !manager.failed;
  };

  // Off the line: no menu, and nothing for the host to buzz about.
  expect(longPress(input.frame!.priceAxisRight + 8)).toBe(false);
  expect(onOrderLineContextMenuOpen).not.toHaveBeenCalled();

  // Neither side of the chip opens order actions or notifies the host.
  const dashX = (label.contextMenuX1! + label.x1!) / 2;
  expect(longPress(dashX)).toBe(false);
  expect(longPress(label.x2! + 8)).toBe(false);
  expect(onOrderLineContextMenuOpen).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Chase this order' })).toBeNull();

  expect(longPress(label.x1! + 4)).toBe(true);
  const item = await screen.findByRole('button', { name: 'Chase this order' });
  expect(onOrderLineContextMenuOpen).toHaveBeenCalledExactlyOnceWith(label.objectId);
  act(() => item.click());
  expect(onContextMenuItemClick).toHaveBeenCalledWith(expect.objectContaining({ itemId: 'chase' }));

  const tag = input.tradeLabelLayout!.value.axisTags.find((entry) => entry.id === `order:${label.objectId}`)!;
  expect(longPress(input.frame!.priceAxisHitLeft + 4, tag.centerY)).toBe(true);
  expect(onOrderLineContextMenuOpen).toHaveBeenCalledTimes(2);
  act(() => screen.getByRole('button', { name: 'Chase this order' }).click());

  // A line whose menu went away during the hold opens nothing and is not heard.
  act(() => void line.setContextMenuItems([]));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
  act(() => captured.onOpen!(label.objectId, label.x1! + 4, y));
  expect(onOrderLineContextMenuOpen).toHaveBeenCalledTimes(2);
  line.remove();
});

// TEAL-62: the hold survives a drifting finger, and a double-tap opens the same menu. Both through
// the real hit-test and handlers of the full chart; the host hears each open once.
it('opens the menu from a drifting hold and from a double-tap, each heard once', async () => {
  const ref = React.createRef<SkiaTealchartHandle>();
  const onOrderLineContextMenuOpen = vi.fn();
  render(
    <SkiaTealchart
      ref={ref}
      chartKey="teal-62"
      symbol="BTCUSDT"
      interval="1"
      width={400}
      height={700}
      hideLegend
      showTopBar={false}
      datafeed={feed()}
      onOrderLineContextMenuOpen={onOrderLineContextMenuOpen}
    />,
  );
  await waitFor(() => expect(captured.onOpen).not.toBeNull());
  const line = await act(async () => {
    const created = await ref.current!.activeChart().createOrderLine();
    created.setPrice(59_950).setQuantity('1').setText('Limit').setEditable(true).setCancellable(true);
    created.setContextMenuItems([{ id: 'chase', text: 'Chase this order' }]);
    created
      .onMove(() => undefined)
      .onCancel(() => undefined)
      .onContextMenuItemClick(() => undefined);
    return created;
  });
  await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
  const { sharedPriceToNativeLineY } = await import('./interaction/nativeTradeLineHitTest');
  const input = captured.input!;
  const label = input.tradeLineRows.value.find((row) => row.contextMenu)!;
  const y = sharedPriceToNativeLineY(label.price, input.sharedViewport, input.frame!);
  const x = label.x1! + 4;
  const manager = () => ({
    failed: false,
    fail() {
      this.failed = true;
    },
  });

  // A hold that drifts 9 pt down and back before the threshold.
  const hold = captured.gesture!.handlers;
  const holdManager = manager();
  hold.onTouchesDown({ changedTouches: [{ x, y }], allTouches: [{ x, y }] }, holdManager);
  for (const dy of [4, 9, 2])
    hold.onTouchesMove({ changedTouches: [{ x, y: y + dy }], allTouches: [{ x, y: y + dy }] }, holdManager);
  expect(holdManager.failed).toBe(false);
  act(() => hold.onStart({ x, y: y + 2 }));
  hold.onFinalize();
  expect(await screen.findByRole('button', { name: 'Chase this order' })).toBeTruthy();
  expect(onOrderLineContextMenuOpen).toHaveBeenCalledTimes(1);

  // A double-tap on the line.
  const doubleTap = captured.doubleTap!.handlers;
  for (let tap = 0; tap < 2; tap += 1) {
    const tapManager = manager();
    doubleTap.onTouchesDown({ changedTouches: [{ x, y }], allTouches: [{ x, y }] }, tapManager);
    expect(tapManager.failed).toBe(false);
  }
  act(() => doubleTap.onEnd({ x, y }, true));
  doubleTap.onFinalize();
  expect(screen.getByRole('button', { name: 'Chase this order' })).toBeTruthy();
  expect(onOrderLineContextMenuOpen).toHaveBeenCalledTimes(2);
  line.remove();
});

// Review B on #1573: through the chart's own order drag and OEMS move runtime, not the menu
// callbacks alone. A held press whose drag preview moved past the commit distance opens the menu
// and never reaches the host's onMove; an 11 pt drag reaches it once, as before.
it('a held label press opens the menu and never amends; an 11 pt drag amends once', async () => {
  const ref = React.createRef<SkiaTealchartHandle>();
  const onOrderLineContextMenuOpen = vi.fn();
  render(
    <SkiaTealchart
      ref={ref}
      chartKey="teal-62-amend"
      symbol="BTCUSDT"
      interval="1"
      width={400}
      height={700}
      hideLegend
      showTopBar={false}
      datafeed={feed()}
      onOrderLineContextMenuOpen={onOrderLineContextMenuOpen}
    />,
  );
  await waitFor(() => expect(captured.onOpen).not.toBeNull());
  const onMove = vi.fn();
  const line = await act(async () => {
    const created = await ref.current!.activeChart().createOrderLine();
    created.setPrice(59_950).setQuantity('1').setText('Limit').setEditable(true).setCancellable(true);
    created.setContextMenuItems([{ id: 'chase', text: 'Chase this order' }]);
    created
      .onMove(onMove)
      .onCancel(() => undefined)
      .onContextMenuItemClick(() => undefined);
    return created;
  });
  await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
  const { sharedPriceToNativeLineY } = await import('./interaction/nativeTradeLineHitTest');
  const input = captured.input!;
  const label = input.tradeLineRows.value.find((row) => row.contextMenu)!;
  const y = sharedPriceToNativeLineY(label.price, input.sharedViewport, input.frame!);
  // The label's left end: inside the drag zone, clear of the cancel button.
  const x = label.x1! + 4;
  const at = (dy: number) => ({ changedTouches: [{ x, y: y + dy }], allTouches: [{ x, y: y + dy }] });
  const manager = () => ({
    failed: false,
    fail() {
      this.failed = true;
    },
  });
  const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 20)));

  // Held, drifting 9 pt: the drag preview moves, then the hold opens the menu at its threshold.
  const drag = captured.drag!.handlers;
  const hold = captured.gesture!.handlers;
  const dragTouch = manager();
  drag.onTouchesDown(at(0), dragTouch);
  expect(dragTouch.failed).toBe(false);
  const holdTouch = manager();
  hold.onTouchesDown(at(0), holdTouch);
  act(() => drag.onStart({ x, y }));
  drag.onUpdate({ translationY: 9 });
  hold.onTouchesMove(at(9), holdTouch);
  expect(captured.dragState!.activeObjectId.value).not.toBe('');
  expect(captured.dragState!.activePrice.value).not.toBe(label.price);
  expect(holdTouch.failed).toBe(false);
  act(() => hold.onStart({ x, y: y + 9 }));
  expect(await screen.findByRole('button', { name: 'Chase this order' })).toBeTruthy();
  expect(onOrderLineContextMenuOpen).toHaveBeenCalledTimes(1);
  // Snapped back; the finger keeps moving and lifts well past the commit distance.
  expect(captured.dragState!.activeObjectId.value).toBe('');
  drag.onUpdate({ translationY: 30 });
  act(() => drag.onEnd({ translationX: 0, translationY: 30 }, true));
  drag.onFinalize({}, true);
  hold.onFinalize();
  await settle();
  expect(onMove).not.toHaveBeenCalled();

  // An 11 pt drag: the hold fails before its threshold, and the drag amends once.
  const dragAgain = manager();
  drag.onTouchesDown(at(0), dragAgain);
  const holdAgain = manager();
  hold.onTouchesDown(at(0), holdAgain);
  act(() => drag.onStart({ x, y }));
  drag.onUpdate({ translationY: 11 });
  hold.onTouchesMove(at(11), holdAgain);
  expect(holdAgain.failed).toBe(true);
  act(() => drag.onEnd({ translationX: 0, translationY: 11 }, true));
  drag.onFinalize({}, true);
  hold.onFinalize();
  await settle();
  expect(onMove).toHaveBeenCalledTimes(1);
  expect(onOrderLineContextMenuOpen).toHaveBeenCalledTimes(1);
  line.remove();
});

// Review B on #1573: a double-tap whose line moved or lost its menu while the second tap was down
// opened nothing, and returned before retiring the drag. Its finalize dropped the claim, so the
// pan's wobble (6.9 pt of translation, inside the tap's own 5 pt) reached the host's onMove.
it.each([
  ['moves', (line: IOrderLineAdapter) => void line.setPrice(60_050)],
  ['loses its menu', (line: IOrderLineAdapter) => void line.setContextMenuItems([])],
] as const)('a double-tap never amends when its line %s mid-press', async (_change, change) => {
  const ref = React.createRef<SkiaTealchartHandle>();
  const onOrderLineContextMenuOpen = vi.fn();
  render(
    <SkiaTealchart
      ref={ref}
      chartKey="teal-62-live-line"
      symbol="BTCUSDT"
      interval="1"
      width={400}
      height={700}
      hideLegend
      showTopBar={false}
      datafeed={feed()}
      onOrderLineContextMenuOpen={onOrderLineContextMenuOpen}
    />,
  );
  await waitFor(() => expect(captured.onOpen).not.toBeNull());
  const onMove = vi.fn();
  const line = await act(async () => {
    const created = await ref.current!.activeChart().createOrderLine();
    created.setPrice(59_950).setQuantity('1').setText('Limit').setEditable(true).setCancellable(true);
    created.setContextMenuItems([{ id: 'chase', text: 'Chase this order' }]);
    created
      .onMove(onMove)
      .onCancel(() => undefined)
      .onContextMenuItemClick(() => undefined);
    return created;
  });
  await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
  const { sharedPriceToNativeLineY } = await import('./interaction/nativeTradeLineHitTest');
  const input = captured.input!;
  const label = input.tradeLineRows.value.find((row) => row.contextMenu)!;
  const y = sharedPriceToNativeLineY(label.price, input.sharedViewport, input.frame!);
  const x = label.x1! + 4;
  const at = (dy: number) => ({ changedTouches: [{ x, y: y + dy }], allTouches: [{ x, y: y + dy }] });
  const manager = () => ({
    failed: false,
    fail() {
      this.failed = true;
    },
  });
  const drag = captured.drag!.handlers;
  const doubleTap = captured.doubleTap!.handlers;

  // The first tap: a still one.
  drag.onTouchesDown(at(0), manager());
  doubleTap.onTouchesDown(at(0), manager());
  drag.onFinalize({}, false);
  // The second: up 5 (the pan activates 2 pt in), then down to 4.9 below its touch-down.
  const second = manager();
  drag.onTouchesDown(at(0), manager());
  doubleTap.onTouchesDown(at(0), second);
  act(() => drag.onStart({ x, y }));
  doubleTap.onTouchesMove(at(-5), second);
  drag.onUpdate({ translationY: 6.9 });
  doubleTap.onTouchesMove(at(4.9), second);
  expect(second.failed).toBe(false);

  // Still pressed, the live line changes and the shared rows carry it.
  await act(async () => {
    change(line);
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
  await waitFor(() =>
    expect(input.tradeLineRows.value.find((row) => row.contextMenu && row.price === label.price)).toBeUndefined(),
  );

  // The tap is recognized first, then the pan ends.
  act(() => captured.doubleTap!.handlers.onEnd({ x, y: y + 4.9 }, true));
  captured.doubleTap!.handlers.onFinalize();
  act(() => captured.drag!.handlers.onEnd({ translationX: 0, translationY: 6.9 }, true));
  captured.drag!.handlers.onFinalize({}, true);
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));

  expect(onMove).not.toHaveBeenCalled();
  expect(onOrderLineContextMenuOpen).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Chase this order' })).toBeNull();
  line.remove();
});

it('opens a position menu from its painted label, axis tag and double-tap, then retires it on removal', async () => {
  const { line, onContextMenuItemClick } = await mountWithLimit(true);
  const { sharedPriceToNativeLineY } = await import('./interaction/nativeTradeLineHitTest');
  const input = captured.input!;
  const row = input.tradeLineRows.value.find((entry) => entry.objectType === 'position' && entry.contextMenu)!;
  expect(row).toBeDefined();
  const y = sharedPriceToNativeLineY(row.price, input.sharedViewport, input.frame!);
  const x = row.x1! + 4;
  const hold = (hitX: number, hitY: number) => {
    const manager = {
      failed: false,
      fail() {
        this.failed = true;
      },
    };
    const handlers = captured.gesture!.handlers;
    handlers.onTouchesDown({ allTouches: [{ x: hitX, y: hitY }] }, manager);
    if (!manager.failed) act(() => handlers.onStart({ x: hitX, y: hitY }));
    handlers.onFinalize();
    return !manager.failed;
  };
  expect(hold(row.x1! - 8, y)).toBe(false);
  expect(hold(x, y)).toBe(true);
  expect(screen.getByLabelText('Position actions')).toBeTruthy();
  act(() => screen.getByRole('button', { name: 'Chase this order' }).click());
  expect(onContextMenuItemClick).toHaveBeenCalledWith({ itemId: 'chase', anchorX: x, anchorY: y });

  const tag = input.tradeLabelLayout!.value.axisTags.find((entry) => entry.id === `position:${row.objectId}`)!;
  expect(tag).toBeDefined();
  expect(hold(input.frame!.priceAxisHitLeft + 4, tag.centerY)).toBe(true);
  act(() => screen.getByRole('button', { name: 'Chase this order' }).click());

  const manager = { fail: vi.fn() };
  const doubleTap = captured.doubleTap!.handlers;
  act(() => {
    doubleTap.onTouchesDown({ allTouches: [{ x, y }] }, manager);
    doubleTap.onTouchesDown({ allTouches: [{ x, y }] }, manager);
    doubleTap.onEnd({ x, y }, true);
    doubleTap.onFinalize();
  });
  expect(manager.fail).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Position actions')).toBeTruthy();
  await act(async () => {
    line.remove();
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
  expect(screen.queryByLabelText('Position actions')).toBeNull();
  act(() => captured.onOpen!(row.objectId, x, y));
  expect(screen.queryByLabelText('Position actions')).toBeNull();
});
