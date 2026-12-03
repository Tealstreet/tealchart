import type { SkiaTealchartHandle } from '../SkiaTealchart';
import type { DatafeedBar, IBasicDataFeed, LibrarySymbolInfo } from '../types';

import React from 'react';

import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { SkiaTealchart } from '../SkiaTealchart';

// TEAL-272, the lead's ruling on #1601: when more trade tags exist than the axis holds at
// their own height, the rest collapse into one "+N" tag at the edge, and tapping it lists
// those orders in a React Native picker. Picking one selects it, which draws its label on
// top, so its own ✕ and drag take the next press. Driven through the real native host.

type Handlers = Record<string, (...args: unknown[]) => void>;

const captured = vi.hoisted(() => ({
  tap: null as null | { handlers: Handlers },
  input: null as null | Parameters<typeof import('./interaction/nativeTapGestures').createNativeCanvasTapGesture>[0],
}));

vi.mock('./interaction/nativeTapGestures', async (original) => {
  const actual = await original<typeof import('./interaction/nativeTapGestures')>();
  return {
    ...actual,
    createNativeCanvasTapGesture: (input: Parameters<typeof actual.createNativeCanvasTapGesture>[0]) => {
      const gesture = actual.createNativeCanvasTapGesture(input);
      captured.tap = gesture as unknown as typeof captured.tap;
      captured.input = input;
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

it('lists the orders a "+N" axis tag collapses, and picking one selects it on top', async () => {
  const ref = React.createRef<SkiaTealchartHandle>();
  render(
    <SkiaTealchart
      ref={ref}
      chartKey="teal-272-overflow"
      symbol="BTCUSDT"
      interval="1"
      width={400}
      height={420}
      hideLegend
      showTopBar={false}
      datafeed={feed()}
    />,
  );
  await waitFor(() => expect(captured.input?.frame).toBeTruthy());

  // Forty limits a tick apart: far more tags than the axis holds at their own height.
  await act(async () => {
    for (let index = 0; index < 40; index += 1) {
      const line = await ref.current!.activeChart().createOrderLine();
      line
        .setPrice(60_000 + index * 0.1)
        .setQuantity(`${index + 1}`)
        .setText(`Limit ${index + 1}`)
        .setEditable(true)
        .setCancellable(true)
        .onMove(() => undefined)
        .onCancel(() => undefined);
    }
  });
  await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));

  const input = captured.input!;
  const frame = input.frame!;
  const axisTags = input.tradeLabelLayout!.value.axisTags;
  const overflow = axisTags.find((tag) => tag.overflowCount !== undefined);
  expect(overflow).toBeDefined();
  const collapsed = axisTags.filter((tag) => tag.collapsedInto === overflow!.id);
  expect(collapsed.length).toBe(overflow!.overflowCount);
  const visible = axisTags.filter((tag) => tag.id.startsWith('order:') && !tag.hidden);
  expect(visible.length + collapsed.length).toBe(40);

  // The real tap, on the "+N" tag in the price axis.
  const x = frame.priceAxisLeft + 10;
  const y = overflow!.centerY;
  act(() => {
    captured.tap!.handlers.onTouchesDown({ changedTouches: [{ x, y }], allTouches: [{ x, y }] });
    captured.tap!.handlers.onEnd({ x, y }, true);
  });

  await screen.findByLabelText('Orders at the axis edge');
  const items = screen.getAllByRole('button', { name: / · / });
  expect(items).toHaveLength(collapsed.length);
  const pickedTagId = collapsed[0].id;
  const pickedId = pickedTagId.slice('order:'.length);
  // Each row names its order and its price.
  expect(items[0].getAttribute('aria-label') ?? items[0].textContent).toMatch(/^Limit \d+ \d+ · 60,00\d\.\d+$/);

  act(() => items[0].click());
  expect(screen.queryByLabelText('Orders at the axis edge')).toBeNull();

  // Selected: its label is drawn last, on top, so its own ✕ and drag take the next press.
  await waitFor(() => {
    const rows = captured.input!.tradeLineRows.value;
    expect(rows[rows.length - 1].objectId).toBe(pickedId);
  });
});
