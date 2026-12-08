import type { SkiaTealchartHandle } from '../SkiaTealchart';
import type {
  Bar,
  DatafeedBar,
  FullOrderLineAdapter,
  FullPositionLineAdapter,
  IBasicDataFeed,
  LibrarySymbolInfo,
} from '../types';
import type { NativeChartCanvasProps } from './render/NativeChartCanvasLayers';

import React, { memo, Profiler } from 'react';

import { act, cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { SkiaTealchart } from '../SkiaTealchart';
import { clearChartStoreCache } from '../state/chartState';

// TEAL-402: what the host costs the JS thread to feed the native chart under a market move.
// The server publishes candles and the account every 60 ms, so each frame carries one live
// bar tick and a new PnL on every position line. `TEAL_402_BENCH=1` prints the numbers.

const canvas = vi.hoisted(() => ({ renders: 0, props: null as null | NativeChartCanvasProps }));

vi.mock('./render/NativeChartCanvasLayers', () => ({
  NativeChartCanvas: memo((props: NativeChartCanvasProps) => {
    canvas.renders += 1;
    canvas.props = props;
    return null;
  }),
}));
vi.mock('react-native-reanimated', async (original) => ({
  ...(await original<typeof import('react-native-reanimated')>()),
  useSharedValue: (value: unknown) => React.useRef({ value }).current,
  useDerivedValue: (factory: () => unknown) => {
    const latest = React.useRef(factory);
    latest.current = factory;
    return React.useRef(Object.defineProperty({}, 'value', { enumerable: true, get: () => latest.current() })).current;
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
// On device the hidden WebView supplies a worker factory, which keeps a live tick from
// notifying the indicator manager; no study is added, so nothing is ever created.
vi.mock('./TealscriptWebViewWorkerHost', () => ({
  useTealscriptWebViewWorkerBridge: () => ({
    createWorker: () => {
      throw new Error('no TealScript study in this benchmark');
    },
    hostElement: null,
  }),
}));

afterEach(() => {
  cleanup();
  clearChartStoreCache();
  vi.useRealTimers();
  vi.restoreAllMocks();
  canvas.renders = 0;
  canvas.props = null;
});

const FRAME_MS = 60;
const FRAMES = Number(process.env.TEAL_402_FRAMES ?? 200);
const ORDERS = 20;
const start = Date.UTC(2026, 11, 8, 12, 0);

function feed(onTick: { current: ((bar: Bar) => void) | null }): IBasicDataFeed {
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
  const bars: DatafeedBar[] = Array.from({ length: 300 }, (_, index) => ({
    time: start - (299 - index) * 60_000,
    open: 60_000,
    high: 60_400,
    low: 59_600,
    close: 60_000 + ((index * 37) % 200) - 100,
    volume: 10,
  }));
  return {
    onReady: (callback) => callback({ supported_resolutions: ['1'] }),
    searchSymbols: (_query, _exchange, _type, callback) => callback([]),
    resolveSymbol: (_name, callback) => setTimeout(() => callback(info), 0),
    getBars: (_info, _interval, _period, onResult) => setTimeout(() => onResult(bars), 0),
    subscribeBars: (_info, _resolution, tick) => {
      onTick.current = tick as (bar: Bar) => void;
    },
    unsubscribeBars() {},
  };
}

interface BurstResult {
  frames: number;
  jsMsPerFrame: number;
  ownerRendersPerFrame: number;
  ownerRenderMsPerFrame: number;
  canvasRendersPerFrame: number;
}

interface BurstLoad {
  ticks: boolean;
  pnl: boolean;
}

async function runBurst(load: BurstLoad): Promise<BurstResult> {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'requestAnimationFrame'],
  });
  vi.setSystemTime(start + 30_000);
  const onTick: { current: ((bar: Bar) => void) | null } = { current: null };
  const ref = React.createRef<SkiaTealchartHandle>();
  const owner = { renders: 0, ms: 0 };
  render(
    <Profiler
      id="chart"
      onRender={(_id, _phase, actualDuration) => {
        owner.renders += 1;
        owner.ms += actualDuration;
      }}
    >
      <SkiaTealchart
        ref={ref}
        chartKey="teal-402-burst"
        symbol="BTCUSDT"
        interval="1"
        width={390}
        height={420}
        hideLegend
        showTopBar={false}
        datafeed={feed(onTick)}
        // What tealstreet-mobile's NativeTealchart passes.
        realtimeUpdateThrottleMs={250}
      />
    </Profiler>,
  );
  // testing-library's waitFor polls on the faked timers, so advance them by hand.
  for (let step = 0; step < 100 && !canvas.props?.hasDataViewport; step++) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
  }
  expect(canvas.props?.hasDataViewport).toBe(true);
  expect(onTick.current).not.toBeNull();

  const chart = ref.current!.activeChart();
  const orders: FullOrderLineAdapter[] = [];
  const positions: FullPositionLineAdapter[] = [];
  await act(async () => {
    for (let index = 0; index < ORDERS; index++) {
      const line = (await chart.createOrderLine()) as FullOrderLineAdapter;
      line
        .setPrice(59_700 + index * 30)
        .setQuantity('0.01')
        .setText('Limit')
        .setLineColor('#26a69a');
      orders.push(line);
    }
    const position = (await chart.createPositionLine()) as FullPositionLineAdapter;
    position.setPrice(59_950).setQuantity('0.25 BTC').setText('Long').setPnl('+$0.00');
    positions.push(position);
    await vi.advanceTimersByTimeAsync(100);
  });

  owner.renders = 0;
  owner.ms = 0;
  const canvasBefore = canvas.renders;
  let liveTime = start;
  let jsMs = 0;
  for (let frame = 0; frame < FRAMES; frame++) {
    // A rollover every minute of simulated time, a new high now and then: the slow paths too.
    const now = start + 30_000 + frame * FRAME_MS;
    if (now - liveTime >= 60_000) liveTime += 60_000;
    const close = 60_000 + Math.sin(frame / 7) * 150 + (frame % 97 === 0 ? 450 : 0);
    const began = performance.now();
    act(() => {
      if (load.ticks)
        onTick.current!({
          time: liveTime,
          open: 60_000,
          high: Math.max(60_400, close),
          low: 59_600,
          close,
          volume: 10 + frame,
        });
      const pnl = (close - 59_950) * 0.25;
      if (load.pnl)
        for (const position of positions) {
          position
            .setProfitState(pnl >= 0 ? 'positive' : 'negative')
            .setPnl(`${pnl >= 0 ? '+' : '-'}$${Math.abs(pnl).toFixed(2)}`)
            .setPrice(59_950)
            .setQuantity('0.25 BTC')
            .setText('Long');
        }
      vi.advanceTimersByTime(FRAME_MS);
    });
    jsMs += performance.now() - began;
  }

  return {
    frames: FRAMES,
    jsMsPerFrame: jsMs / FRAMES,
    ownerRendersPerFrame: owner.renders / FRAMES,
    ownerRenderMsPerFrame: owner.ms / FRAMES,
    canvasRendersPerFrame: (canvas.renders - canvasBefore) / FRAMES,
  };
}

it.each([
  ['ticks + pnl', { ticks: true, pnl: true }],
  ['ticks only', { ticks: true, pnl: false }],
  ['pnl only', { ticks: false, pnl: true }],
  ['idle', { ticks: false, pnl: false }],
])(
  'feeds a 60 ms burst to the native chart: %s',
  async (name, load) => {
    const result = await runBurst(load);
    if (process.env.TEAL_402_BENCH) process.stdout.write(`TEAL_402_BENCH ${name} ${JSON.stringify(result)}\n`);
    expect(result.frames).toBe(FRAMES);
  },
  120_000,
);
