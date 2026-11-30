import type { SkiaTealchartHandle } from '../SkiaTealchart';
import type { DatafeedBar, IBasicDataFeed, LibrarySymbolInfo } from '../types';

import React from 'react';

import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { SkiaTealchart } from '../SkiaTealchart';

// TEAL-41 end to end through the native host: a long-press on a limit line opens
// the chart's own order-line menu, and the host hears which item was chosen.

const captured = vi.hoisted(() => ({
  onOpen: null as null | ((objectId: string, anchorX: number, anchorY: number) => void),
}));

vi.mock('./interaction/nativeOrderLineContextMenuGesture', async (original) => {
  const actual = await original<typeof import('./interaction/nativeOrderLineContextMenuGesture')>();
  return {
    ...actual,
    createNativeOrderLineContextMenuGesture: (
      input: Parameters<typeof actual.createNativeOrderLineContextMenuGesture>[0],
    ) => {
      captured.onOpen = input.onOpen;
      return actual.createNativeOrderLineContextMenuGesture(input);
    },
  };
});
vi.mock('./render/NativeChartCanvasLayers', () => ({ NativeChartCanvasLayers: () => null }));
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

async function mountWithLimit() {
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
    const created = await ref.current!.activeChart().createOrderLine({ price: 59_950, quantity: 1 });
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
