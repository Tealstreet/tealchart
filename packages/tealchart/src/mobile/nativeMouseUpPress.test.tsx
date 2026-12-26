import type { SkiaTealchartHandle } from '../SkiaTealchart';
import type { DatafeedBar, IBasicDataFeed, LibrarySymbolInfo, MouseEventParams } from '../types';

import React from 'react';

import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { SkiaTealchart } from '../SkiaTealchart';

// TEAL-91: `mouse_up` names the press it came from. Driven through the real native host.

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

it('passes one object for a tap delivered twice, and another for the next tap', async () => {
  const ref = React.createRef<SkiaTealchartHandle>();
  render(
    <SkiaTealchart
      ref={ref}
      chartKey="teal-91-press"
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

  const received: Array<MouseEventParams | undefined> = [];
  ref.current!.subscribe('mouse_up', (event) => received.push(event));
  const x = 100;
  const y = 120;
  const lift = { x, y, absoluteX: x + 10, absoluteY: y + 50 };
  const touchDown = () =>
    act(() => captured.tap!.handlers.onTouchesDown({ changedTouches: [{ x, y }], allTouches: [{ x, y }] }));
  const tapEnd = () => act(() => captured.tap!.handlers.onEnd(lift, true));

  touchDown();
  tapEnd();
  tapEnd();
  expect(received).toHaveLength(2);
  expect(received[0]).toEqual({ clientX: 110, clientY: 170, pageX: 110, pageY: 170, screenX: 110, screenY: 170 });
  expect(received[1]).toBe(received[0]);

  // The same spot again is a new press.
  touchDown();
  tapEnd();
  expect(received).toHaveLength(3);
  expect(received[2]).toEqual(received[0]);
  expect(received[2]).not.toBe(received[0]);
});
