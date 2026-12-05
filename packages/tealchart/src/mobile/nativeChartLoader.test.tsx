import type { Bar, DatafeedBar, IBasicDataFeed, LibrarySymbolInfo } from '../types';

import React from 'react';

import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { SkiaTealchart } from '../SkiaTealchart';
import { clearChartStoreCache } from '../state/chartState';

// TEAL-78: the native chart shows tealchart's loader while its first history is
// in flight, drops it on the first drawn bars, and shows the failure notice in
// its place when the load fails.

const drawn = vi.hoisted(() => ({ frames: [] as Array<{ bars: readonly Bar[] }> }));

vi.mock('./render/NativeChartCanvasLayers', () => ({
  NativeChartCanvas: (props: { bars: readonly Bar[] }) => {
    drawn.frames.push({ bars: props.bars });
    return null;
  },
}));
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
  clearChartStoreCache();
  drawn.frames.length = 0;
});

const start = 1_700_000_000_000;

function symbolInfo(name: string): LibrarySymbolInfo {
  return {
    name,
    full_name: name,
    description: name,
    type: 'crypto',
    session: '24x7',
    exchange: 'Fixture',
    pricescale: 10,
    minmov: 1,
    supported_resolutions: ['1'],
  };
}

function bars(): DatafeedBar[] {
  return [0, 1, 2].map((index) => ({
    time: start + index * 60_000,
    open: 100,
    high: 105,
    low: 95,
    close: 101,
    volume: 5,
  }));
}

function pendingFeed() {
  const pending: Array<{ onError: (reason: string) => void; onResult: (bars: DatafeedBar[]) => void }> = [];
  const datafeed: IBasicDataFeed = {
    onReady(callback) {
      callback({ supported_resolutions: ['1'] });
    },
    searchSymbols(_query, _exchange, _type, callback) {
      callback([]);
    },
    resolveSymbol(name, callback) {
      callback(symbolInfo(name));
    },
    getBars(_info, _interval, _period, onResult, onError) {
      pending.push({ onError, onResult });
    },
    subscribeBars() {},
    unsubscribeBars() {},
  };
  return { datafeed, pending };
}

function chart(datafeed: IBasicDataFeed) {
  return (
    <SkiaTealchart
      chartKey="teal-78"
      symbol="BTCUSDT"
      interval="1"
      width={800}
      height={500}
      hideLegend
      showTopBar={false}
      datafeed={datafeed}
    />
  );
}

const loader = () => screen.queryByLabelText('Loading chart');

it('shows the loader through the first load and drops it on the first drawn bars', async () => {
  const { datafeed, pending } = pendingFeed();
  render(chart(datafeed));
  await waitFor(() => expect(pending).toHaveLength(1));

  expect(loader()).toBeTruthy();
  expect(screen.queryByText('Chart data unavailable')).toBeNull();

  act(() => pending[0]!.onResult(bars()));

  await waitFor(() => expect(drawn.frames.at(-1)!.bars.length).toBeGreaterThan(0));
  expect(loader()).toBeNull();
  expect(screen.queryByText('Chart data unavailable')).toBeNull();
});

it('replaces the loader with the failure notice when the load fails', async () => {
  const { datafeed, pending } = pendingFeed();
  render(chart(datafeed));
  await waitFor(() => expect(pending).toHaveLength(1));
  expect(loader()).toBeTruthy();

  await act(async () => {
    pending[0]!.onError('[venue] GET /kline failed with 403 Forbidden');
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  });

  expect(screen.getByText('Chart data unavailable')).toBeTruthy();
  expect(loader()).toBeNull();
});
