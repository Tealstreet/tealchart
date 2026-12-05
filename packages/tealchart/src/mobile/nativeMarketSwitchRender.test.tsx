import type { Bar, DatafeedBar, IBasicDataFeed, LibrarySymbolInfo } from '../types';

import React, { createRef } from 'react';

import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { SkiaTealchart, type SkiaTealchartHandle } from '../SkiaTealchart';

// AGT-127, end to end through the native host: woo-t's BTCUSDT chart showed
// okx-t's BTCUSD candles while its history loaded, and kept them once the load
// failed with a 403.

const drawn = vi.hoisted(() => ({ frames: [] as Array<{ bars: readonly Bar[]; hasDataViewport: boolean; plotOpacity: number }> }));

vi.mock('./render/NativeChartCanvasLayers', () => ({
  NativeChartCanvas: (props: { bars: readonly Bar[]; hasDataViewport: boolean; plotOpacity: number }) => {
    drawn.frames.push({ bars: props.bars, hasDataViewport: props.hasDataViewport, plotOpacity: props.plotOpacity });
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
  drawn.frames.length = 0;
});

const OKX_PRICE = 58_093;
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

function okxBars(): DatafeedBar[] {
  return [0, 1, 2].map((index) => ({
    time: start + index * 60_000,
    open: OKX_PRICE,
    high: OKX_PRICE + 5,
    low: OKX_PRICE - 5,
    close: OKX_PRICE,
    volume: 5,
  }));
}

function switchingFeed() {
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
    getBars(info, interval, _period, onResult, onError) {
      if (info.name === 'BTCUSD' && interval === '1') onResult(okxBars());
      else pending.push({ onError, onResult });
    },
    subscribeBars() {},
    unsubscribeBars() {},
  };
  return { datafeed, pending };
}

function chart(datafeed: IBasicDataFeed, symbol: string, ref?: React.Ref<SkiaTealchartHandle>, interval = '1') {
  return (
    <SkiaTealchart
      ref={ref}
      chartKey="agt-127"
      symbol={symbol}
      interval={interval}
      width={800}
      height={500}
      hideLegend
      showTopBar={false}
      datafeed={datafeed}
    />
  );
}

const lastFrame = () => drawn.frames.at(-1)!;
const drawsOkx = () => lastFrame().hasDataViewport && lastFrame().bars.some((bar) => bar.close === OKX_PRICE);

it('clears an imperative market when a replacement feed restores the requested market before RAF', async () => {
  const { datafeed, pending } = switchingFeed();
  const ref = createRef<SkiaTealchartHandle>();
  const mounted = render(chart(datafeed, 'BTCUSD', ref));
  await waitFor(() => expect(drawsOkx()).toBe(true));
  act(() => ref.current!.activeChart().setSymbol('BTC-PERP'));
  await waitFor(() => expect(pending).toHaveLength(1));
  const imperativePrice = 60_000;
  act(() => pending[0]!.onResult(okxBars().map((bar) => ({ ...bar, close: imperativePrice }))));
  await waitFor(() => expect(lastFrame().hasDataViewport &&
    lastFrame().bars.some((bar) => bar.close === imperativePrice)).toBe(true));
  vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  try {
    mounted.rerender(chart(switchingFeed().datafeed, 'BTCUSD', ref));
    expect(ref.current!.activeChart().symbol()).toBe('BTCUSD');
    expect(lastFrame().hasDataViewport &&
      lastFrame().bars.some((bar) => bar.close === imperativePrice)).toBe(false);
    expect(screen.queryByLabelText('Loading chart')).toBeTruthy();
  } finally {
    mounted.unmount();
    vi.unstubAllGlobals();
  }
});

it.each(['success', 'failure'])('keeps a prop interval through a pre-RAF rerender and %s', async (outcome) => {
  const { datafeed, pending } = switchingFeed();
  const ref = createRef<SkiaTealchartHandle>();
  const mounted = render(chart(datafeed, 'BTCUSD', ref));
  await waitFor(() => expect(drawsOkx()).toBe(true));
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  try {
    mounted.rerender(chart(datafeed, 'BTCUSD', ref, '5'));
    mounted.rerender(chart(datafeed, 'BTCUSD', ref, '5'));
    expect(ref.current!.activeChart().resolution()).toBe('5');
    expect(lastFrame().plotOpacity).toBeLessThan(1);
    await waitFor(() => expect(pending).toHaveLength(1));
    vi.unstubAllGlobals();
    await act(async () => {
      if (outcome === 'success') pending[0]!.onResult(okxBars().map((bar) => ({ ...bar, close: 60_000 })));
      else pending[0]!.onError('interval unavailable');
      for (const callback of frames.splice(0)) callback(0);
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    });
    if (outcome === 'success') {
      await waitFor(() => expect(lastFrame().bars.some((bar) => bar.close === 60_000)).toBe(true));
      expect(lastFrame().plotOpacity).toBe(1);
    } else {
      expect(drawsOkx()).toBe(false);
      expect(screen.getByText('Chart data unavailable')).toBeTruthy();
    }
  } finally {
    mounted.unmount();
    vi.unstubAllGlobals();
  }
});

it('rejects old-market bars on a parent render after an imperative switch before RAF', async () => {
  const { datafeed } = switchingFeed();
  const ref = createRef<SkiaTealchartHandle>();
  const mounted = render(chart(datafeed, 'BTCUSD', ref));
  await waitFor(() => expect(drawsOkx()).toBe(true));
  vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  try {
    act(() => ref.current!.activeChart().setSymbol('BTCUSDT'));
    mounted.rerender(chart(datafeed, 'BTCUSD', ref));
    expect(ref.current!.activeChart().symbol()).toBe('BTCUSDT');
    expect(drawsOkx()).toBe(false);
    expect(screen.queryByLabelText('Loading chart')).toBeTruthy();
  } finally {
    mounted.unmount();
    vi.unstubAllGlobals();
  }
});

it('shows failure for an imperative market that superseded a prop switch before RAF', async () => {
  const { datafeed, pending } = switchingFeed();
  const ref = createRef<SkiaTealchartHandle>();
  const mounted = render(chart(datafeed, 'BTCUSD', ref));
  await waitFor(() => expect(drawsOkx()).toBe(true));
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  try {
    mounted.rerender(chart(datafeed, 'BTCUSDT', ref));
    act(() => ref.current!.activeChart().setSymbol('BTC-PERP'));
    await waitFor(() => expect(pending).toHaveLength(2));
    vi.unstubAllGlobals();
    await act(async () => {
      pending[1]!.onError('latest market unavailable');
      for (const callback of frames.splice(0)) callback(0);
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    });
    expect(ref.current!.activeChart().symbol()).toBe('BTC-PERP');
    expect(drawsOkx()).toBe(false);
    expect(screen.getByText('Chart data unavailable')).toBeTruthy();
    expect(screen.queryByLabelText('Loading chart')).toBeNull();
  } finally {
    mounted.unmount();
    vi.unstubAllGlobals();
  }
});

it('clears the previous symbol at once and shows the failure explicitly', async () => {
  const { datafeed, pending } = switchingFeed();
  const mounted = render(chart(datafeed, 'BTCUSD'));
  await waitFor(() => expect(drawsOkx()).toBe(true));

  mounted.rerender(chart(datafeed, 'BTCUSDT'));
  expect(drawsOkx()).toBe(false);
  expect(screen.queryByLabelText('Loading chart')).toBeTruthy();
  await waitFor(() => expect(pending).toHaveLength(1));
  expect(drawsOkx()).toBe(false);
  expect(screen.queryByText('Chart data unavailable')).toBeNull();

  await act(async () => {
    pending[0]!.onError('[woo] GET /v1/kline failed with 403 Forbidden');
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  });

  expect(drawsOkx()).toBe(false);
  expect(screen.getByText('Chart data unavailable')).toBeTruthy();

  mounted.rerender(chart(datafeed, 'ETHUSDT'));
  expect(drawsOkx()).toBe(false);
  expect(screen.queryByLabelText('Loading chart')).toBeTruthy();
  expect(screen.queryByText('Chart data unavailable')).toBeNull();
});

it('draws nothing of the previous symbol through a slow load, then the new market', async () => {
  const { datafeed, pending } = switchingFeed();
  const mounted = render(chart(datafeed, 'BTCUSD'));
  await waitFor(() => expect(drawsOkx()).toBe(true));

  mounted.rerender(chart(datafeed, 'BTC-PERP'));
  expect(drawsOkx()).toBe(false);
  expect(screen.queryByLabelText('Loading chart')).toBeTruthy();
  await waitFor(() => expect(pending).toHaveLength(1));
  expect(drawsOkx()).toBe(false);

  const hlPrice = 56_280;
  act(() => pending[0]!.onResult(okxBars().map((bar) => ({ ...bar, close: hlPrice }))));

  await waitFor(() =>
    expect(lastFrame().hasDataViewport && lastFrame().bars.some((bar) => bar.close === hlPrice)).toBe(true),
  );
  expect(drawsOkx()).toBe(false);
  expect(screen.queryByText('Chart data unavailable')).toBeNull();
});
