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
import { uiRuntimeReads } from '../test/uiRuntimeReadCounter';

// TEAL-447: every shared-value `.value` read on the JS thread is a synchronous
// `executeOnUIRuntimeSync` on device. Under the 1x crash replay those reads were
// 19.5% of the JS thread, nearly all of it the chart rendering and syncing its
// drag state. A market move must render the chart without making any.
// `TEAL_447_BENCH=1` prints the numbers, `TEAL_447_TRACE=1` the call sites.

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
  ...(await import('../test/uiRuntimeReadCounter')).reanimatedHooks,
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
  useTealscriptWebViewWorkerBridge: () => ({
    createWorker: () => {
      throw new Error('no TealScript study in this test');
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
  uiRuntimeReads.reset();
  uiRuntimeReads.trace = false;
});

const FRAME_MS = 60;
const FRAMES = Number(process.env.TEAL_447_FRAMES ?? 60);
const ORDERS = 200;
const start = Date.UTC(2026, 11, 9, 12, 0);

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

async function mountChart() {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'requestAnimationFrame'],
  });
  vi.setSystemTime(start + 30_000);
  const onTick: { current: ((bar: Bar) => void) | null } = { current: null };
  const ref = React.createRef<SkiaTealchartHandle>();
  const owner = { renders: 0 };
  render(
    <Profiler id="chart" onRender={() => (owner.renders += 1)}>
      <SkiaTealchart
        ref={ref}
        chartKey="teal-447-reads"
        symbol="BTCUSDT"
        interval="1"
        width={390}
        height={420}
        hideLegend
        showTopBar={false}
        datafeed={feed(onTick)}
        realtimeUpdateThrottleMs={250}
        onAnalysisRequest={() => {}}
      />
    </Profiler>,
  );
  for (let step = 0; step < 100 && !canvas.props?.hasDataViewport; step++) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
  }
  expect(canvas.props?.hasDataViewport).toBe(true);
  const chart = ref.current!.activeChart();
  const orders: FullOrderLineAdapter[] = [];
  let position: FullPositionLineAdapter | null = null;
  await act(async () => {
    for (let index = 0; index < ORDERS; index++) {
      const line = (await chart.createOrderLine()) as FullOrderLineAdapter;
      line
        .setPrice(59_700 + index * 3)
        .setQuantity('0.01')
        .setText('Limit')
        .setLineColor('#26a69a');
      orders.push(line);
    }
    position = (await chart.createPositionLine()) as FullPositionLineAdapter;
    position.setPrice(59_950).setQuantity('0.25 BTC').setText('Long').setPnl('+$0.00');
    await vi.advanceTimersByTimeAsync(500);
  });
  return { chart, onTick, orders, owner, position: position!, ref };
}

interface ReadResult {
  frames: number;
  ownerRenders: number;
  reads: number;
  readsPerOwnerRender: number;
  /** Reads made outside the viewport follow/auto-scale sync, which a render that moves the viewport still pays. */
  readsOutsideViewportSync: number;
}

const VIEWPORT_SYNC_SITE = /\/mobile\/interaction\/(nativeViewportSync|useNativeViewportRuntime)\.ts:/;

/**
 * 60 ms frames, each carrying a live tick, a new PnL and an order amend. A steady
 * market stays inside the fitted range; a crash prints a new low every frame, so
 * auto scale moves the viewport on every render.
 */
async function runMarketMove(market: 'steady' | 'crash'): Promise<ReadResult> {
  const { onTick, orders, owner, position } = await mountChart();
  owner.renders = 0;
  uiRuntimeReads.reset();
  uiRuntimeReads.trace = true;
  for (let frame = 0; frame < FRAMES; frame++) {
    const close = market === 'crash' ? 59_500 - frame * 25 : 60_000 + Math.sin(frame / 7) * 150;
    act(() => {
      onTick.current!({
        time: start,
        open: 60_000,
        high: Math.max(60_400, close),
        low: Math.min(59_600, close),
        close,
        volume: 10 + frame,
      });
      const pnl = (close - 59_950) * 0.25;
      position.setPnl(`${pnl >= 0 ? '+' : '-'}$${Math.abs(pnl).toFixed(2)}`);
      orders[frame % ORDERS]!.setPrice(59_700 + (frame % ORDERS) * 3 + 1.5);
      vi.advanceTimersByTime(FRAME_MS);
    });
  }
  let readsOutsideViewportSync = 0;
  for (const [site, count] of uiRuntimeReads.sites)
    if (!VIEWPORT_SYNC_SITE.test(site)) readsOutsideViewportSync += count;
  return {
    frames: FRAMES,
    ownerRenders: owner.renders,
    reads: uiRuntimeReads.reads,
    readsPerOwnerRender: owner.renders > 0 ? uiRuntimeReads.reads / owner.renders : 0,
    readsOutsideViewportSync,
  };
}

function report(name: string, result: ReadResult) {
  if (process.env.TEAL_447_BENCH) process.stdout.write(`TEAL_447_BENCH ${name} ${JSON.stringify(result)}\n`);
  if (process.env.TEAL_447_TRACE)
    process.stdout.write(
      `TEAL_447_TRACE ${name}\n${[...uiRuntimeReads.sites]
        .sort((a, b) => b[1] - a[1])
        .map(([site, count]) => `${count}\t${site}`)
        .join('\n')}\n`,
    );
}

it('renders a steady market without a synchronous UI-runtime read', async () => {
  const result = await runMarketMove('steady');
  report('steady', result);
  expect(result.ownerRenders).toBeGreaterThanOrEqual(FRAMES);
  expect(result.reads).toBe(0);
}, 120_000);

it('reads UI-thread values in a crash only to sync a viewport the render moved', async () => {
  const result = await runMarketMove('crash');
  report('crash', result);
  expect(result.ownerRenders).toBeGreaterThanOrEqual(FRAMES);
  expect(result.readsOutsideViewportSync).toBe(0);
}, 120_000);

it('answers an analysis request from the live viewport, reading it only then', async () => {
  const { chart } = await mountChart();
  const viewport = canvas.props!.sharedViewport;
  // A pan moved the window on the UI thread without rendering the chart.
  const from = viewport.startTime.value + 60_000;
  const to = viewport.endTime.value - 60_000;
  viewport.startTime.value = from;
  viewport.endTime.value = to;
  uiRuntimeReads.reset();
  expect(chart.getAnalysisContextIdentity()).not.toBeNull();
  expect(uiRuntimeReads.reads).toBe(0);

  const result = chart.getAnalysisSnapshot();
  expect(result.status).toBe('ready');
  expect(result.status === 'ready' && result.snapshot.requestedRange).toEqual({ from, to });
  expect(uiRuntimeReads.reads).toBe(2);
}, 120_000);
