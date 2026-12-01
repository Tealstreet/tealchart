import type { DatafeedBar, IBasicDataFeed, LibrarySymbolInfo } from '../types';
import type { NativeChartFrame } from './utils/coordinates';

import React from 'react';

import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { SkiaTealchart } from '../SkiaTealchart';

// TEAL-145: the price axis only grows within a market, so a digit change does not
// shift it. A market switch must not inherit the previous market's width: spot PEPE's
// nine-decimal labels kept 1000PEPE, BTC and ETH wide for the rest of the session.

const drawn = vi.hoisted(() => ({ frames: [] as Array<{ frame: NativeChartFrame | null; hasDataViewport: boolean }> }));

vi.mock('./render/NativeChartCanvasLayers', () => ({
  NativeChartCanvasLayers: (props: { frame: NativeChartFrame | null; hasDataViewport: boolean }) => {
    drawn.frames.push({ frame: props.frame, hasDataViewport: props.hasDataViewport });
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

const start = 1_700_000_000_000;
const MARKETS = {
  PEPEUSDT: { price: 0.000003646, tick: 0.000000001 },
  BTCUSDT: { price: 58_093, tick: 0.1 },
} as const;
type MarketSymbol = keyof typeof MARKETS;

function symbolInfo(name: string): LibrarySymbolInfo {
  return {
    name,
    full_name: name,
    description: name,
    type: 'crypto',
    session: '24x7',
    exchange: 'Fixture',
    pricescale: Math.round(1 / MARKETS[name as MarketSymbol].tick),
    minmov: 1,
    supported_resolutions: ['1'],
  };
}

function bars(price: number): DatafeedBar[] {
  return Array.from({ length: 40 }, (_, index) => ({
    time: start + index * 60_000,
    open: price,
    high: price * (1 + 0.002 * Math.sin(index)),
    low: price * (1 - 0.002 * Math.cos(index)),
    close: price,
    volume: 5,
  }));
}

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
  getBars(info, _interval, _period, onResult) {
    onResult(bars(MARKETS[info.name as MarketSymbol].price));
  },
  subscribeBars() {},
  unsubscribeBars() {},
};

function chart(symbol: MarketSymbol) {
  return (
    <SkiaTealchart
      chartKey="teal-145"
      symbol={symbol}
      interval="1"
      width={800}
      height={500}
      hideLegend
      showTopBar={false}
      datafeed={datafeed}
      pricePrecision={MARKETS[symbol].tick}
    />
  );
}

function settledAxisWidth(): number {
  const frame = drawn.frames.at(-1)?.frame;
  if (!frame) return Number.NaN;
  return frame.dimensions.width - frame.priceAxisLeft;
}

async function settleOn(expected: (width: number) => boolean): Promise<number> {
  await waitFor(() => {
    expect(drawn.frames.at(-1)?.hasDataViewport).toBe(true);
    expect(expected(settledAxisWidth())).toBe(true);
  });
  return settledAxisWidth();
}

it('sizes the axis to the new market after a switch from a wider one', async () => {
  const fresh = render(chart('BTCUSDT'));
  const btcWidth = await settleOn(Number.isFinite);
  fresh.unmount();
  drawn.frames.length = 0;

  const mounted = render(chart('PEPEUSDT'));
  const pepeWidth = await settleOn((width) => width > btcWidth);
  expect(pepeWidth).toBeGreaterThan(btcWidth);

  mounted.rerender(chart('BTCUSDT'));
  await settleOn((width) => width === btcWidth);
  expect(settledAxisWidth()).toBe(btcWidth);
});
