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

import { writeFileSync } from 'node:fs';
import { Session } from 'node:inspector/promises';

import React, { memo } from 'react';

import { act, cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { SkiaTealchart } from '../SkiaTealchart';
import { clearChartStoreCache } from '../state/chartState';
import { indexNativeResolvedPriceAxisTags } from '../utils/priceAxisTagLayout';
import { NATIVE_PRICE_AXIS_TAG_SIZING } from '../utils/priceAxisTagSizing';
import {
  getNativeTradeLineArtCache,
  recordNativeTradeLineAssets,
  resolveLiveNativeTradeLinePlacement,
  resolveNativeTradeAxisTagOverflows,
} from './render/nativeTradeLinePainter';

// TEAL-453: allocation churn on the trade-line path under the crash replay's account load.
// 200 resting orders and 25 positions; every 60 ms frame the host re-applies every line's
// setters (as NX OrderLineManager does on each store update), two orders amend, every
// position's PnL moves, and every tenth frame one order is cancelled and another placed.
// `TEAL_453_BENCH=1` prints JS ms per frame, the objects a frame hands to Worklets that it
// has not serialized before, and V8's sampled allocation per frame with its top sites.
// TEAL-388: each frame then runs what the UI runtime's per-frame mappers compute from it - the
// axis-tag stack, every line's placement and the "+N" tags - timed as `uiMsPerFrame`;
// `TEAL_453_BENCH=ui-alloc` samples allocation inside that work alone, and `TEAL_388_DUMP=<file>`
// writes every frame's result. `--pool=forks --execArgv=--jitless` runs it interpreted, as the
// UI runtime's Hermes does.
// TEAL-909: each scene write is also recorded as the UI runtime receives it (new objects), with and
// without the line-art cache, counting the Skia objects each recording creates.

const canvas = vi.hoisted(() => ({ props: null as null | NativeChartCanvasProps }));
// Worklets caches a serialized object by identity: an object it has seen costs nothing, its
// subtree included. This counts what a shared-value write would serialize afresh.
const serialized = vi.hoisted(() => ({ seen: new WeakSet<object>(), objects: 0, leaves: 0 }));

function countSerialization(value: unknown): void {
  if (typeof value !== 'object' || value === null) {
    serialized.leaves += 1;
    return;
  }
  if (serialized.seen.has(value)) return;
  serialized.seen.add(value);
  serialized.objects += 1;
  for (const entry of Array.isArray(value) ? value : Object.values(value)) {
    if (typeof entry !== 'function') countSerialization(entry);
  }
}

vi.mock('./render/NativeChartCanvasLayers', () => ({
  NativeChartCanvas: memo((props: NativeChartCanvasProps) => {
    canvas.props = props;
    return null;
  }),
}));
vi.mock('react-native-reanimated', async (original) => ({
  ...(await original<typeof import('react-native-reanimated')>()),
  useSharedValue: (initial: unknown) =>
    React.useRef(
      (() => {
        let current = initial;
        return {
          get value() {
            return current;
          },
          set value(next: unknown) {
            countSerialization(next);
            current = next;
          },
        };
      })(),
    ).current,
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
// While line art is recorded, every Skia factory returns a plain object and counts it: each is a
// host object on device. The package mock's vi.fn objects are registered for good, and run out of heap.
const skiaObjects = vi.hoisted(() => ({ counting: false, created: 0, pictures: 0 }));
vi.mock('@shopify/react-native-skia', async (original) => {
  const runtime = await original<typeof import('@shopify/react-native-skia')>();
  const counted =
    <Args extends unknown[], Result>(factory: (...args: Args) => Result, plain: () => unknown) =>
    (...args: Args) => {
      if (!skiaObjects.counting) return factory(...args);
      skiaObjects.created += 1;
      return plain() as Result;
    };
  const noop = () => undefined;
  const canvas = new Proxy({}, { get: () => noop });
  const skia = runtime.Skia;
  return {
    ...runtime,
    useCanvasRef: () => React.useRef(null),
    RoundedRect: runtime.Rect,
    Skia: {
      ...skia,
      Color: counted(skia.Color, () => new Float32Array(4)),
      Paint: counted(skia.Paint, () => ({
        setAntiAlias: noop,
        setColor: noop,
        getAlphaf: () => 1,
        setAlphaf: noop,
        setStyle: noop,
        setStrokeWidth: noop,
        setPathEffect: noop,
      })),
      PathEffect: { ...skia.PathEffect, MakeDash: counted(skia.PathEffect.MakeDash, () => ({})) },
      Path: {
        ...skia.Path,
        Make: counted(skia.Path.Make, () => ({ moveTo: noop, lineTo: noop, quadTo: noop, close: noop })),
      },
      PictureRecorder: counted(skia.PictureRecorder, () => {
        skiaObjects.pictures += 1;
        return { beginRecording: () => canvas, finishRecordingAsPicture: () => ({}), dispose: noop };
      }),
      RRectXY: counted(skia.RRectXY, () => ({})),
      XYWHRect: counted(skia.XYWHRect, () => ({})),
    },
  };
});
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
  canvas.props = null;
});

const FRAME_MS = 60;
const FRAMES = Number(process.env.TEAL_453_FRAMES ?? 150);
const ORDERS = 200;
const POSITIONS = 25;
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
    high: 62_000,
    low: 58_000,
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

interface Order {
  line: FullOrderLineAdapter;
  price: number;
  quantity: string;
}

function applyOrder(order: Order): void {
  order.line
    .setPrice(order.price)
    .setQuantity(order.quantity)
    .setText('Limit')
    .setLineColor(order.price < 60_000 ? '#26a69a' : '#ef5350')
    .setEditable(true)
    .setCancellable(true);
}

interface HeapNode {
  selfSize: number;
  callFrame: { functionName: string; url: string; lineNumber: number };
  children: HeapNode[];
}

// The live branch of NativeTradeLinesPicture's per-frame mapper, minus the Skia recording.
function runUiFrame(props: NativeChartCanvasProps): unknown {
  const axisTags = props.resolvedPriceAxisTags.value;
  const scene = props.tradeLineScene.value;
  const tradeAxisTagHeight = props.tradeAxisTagHeight ?? NATIVE_PRICE_AXIS_TAG_SIZING.trade.height;
  const config = {
    frame: props.frame,
    pricePrecision: props.pricePrecision,
    priceCharacterWidth: 7,
    tradeAxisTagHeight,
    tradeAxisTagTextBaselineOffset: 0,
    tradeLabelHeight: props.tradeLabelHeight,
  };
  const axisTagsById = indexNativeResolvedPriceAxisTags(axisTags);
  const placements = scene.lines.map((line) =>
    resolveLiveNativeTradeLinePlacement(line, {
      config,
      dragObjectId: props.orderDragState.activeObjectId.value,
      dragPrice: props.orderDragState.activePrice.value,
      axisTagsById,
      sharedViewport: props.sharedViewport,
    }),
  );
  const overflows = resolveNativeTradeAxisTagOverflows(scene, axisTags, config, false);
  return { axisTags, placements, overflows };
}

function recordLineArt(props: NativeChartCanvasProps, cache: ReturnType<typeof getNativeTradeLineArtCache> | null) {
  const config = {
    frame: props.frame,
    pricePrecision: props.pricePrecision,
    priceCharacterWidth: 7,
    tradeAxisTagHeight: props.tradeAxisTagHeight ?? NATIVE_PRICE_AXIS_TAG_SIZING.trade.height,
    tradeAxisTagTextBaselineOffset: 0,
    tradeLabelHeight: props.tradeLabelHeight,
  };
  const fonts = { axisFont: {}, smallFont: {}, textFont: {} } as never;
  skiaObjects.counting = true;
  skiaObjects.created = 0;
  skiaObjects.pictures = 0;
  try {
    recordNativeTradeLineAssets(structuredClone(props.tradeLineScene.value), fonts, config, false, cache);
  } finally {
    skiaObjects.counting = false;
  }
  return { skiaObjects: skiaObjects.created, pictures: skiaObjects.pictures };
}

// V8 scales each node's selfSize to an unbiased estimate of the bytes allocated there.
function collectAllocationSites(head: HeapNode, bySite: Map<string, number>): number {
  let total = 0;
  const walk = (node: HeapNode) => {
    total += node.selfSize;
    const site = `${node.callFrame.functionName || '(anonymous)'} ${node.callFrame.url.split('/src/').pop()}:${node.callFrame.lineNumber + 1}`;
    bySite.set(site, (bySite.get(site) ?? 0) + node.selfSize);
    node.children.forEach(walk);
  };
  walk(head);
  return total;
}

function topAllocationSites(bySite: Map<string, number>, frames: number): string[] {
  return [...bySite]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 15)
    .map(([site, bytes]) => `${(bytes / 1024 / frames).toFixed(1)} KB ${site}`);
}

async function runChurn(): Promise<Record<string, unknown>> {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'requestAnimationFrame'],
  });
  vi.setSystemTime(start + 30_000);
  const onTick: { current: ((bar: Bar) => void) | null } = { current: null };
  const ref = React.createRef<SkiaTealchartHandle>();
  render(
    <SkiaTealchart
      ref={ref}
      chartKey="teal-453-churn"
      symbol="BTCUSDT"
      interval="1"
      width={390}
      height={720}
      hideLegend
      showTopBar={false}
      datafeed={feed(onTick)}
      realtimeUpdateThrottleMs={250}
    />,
  );
  for (let step = 0; step < 100 && !canvas.props?.hasDataViewport; step++) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
  }
  expect(canvas.props?.hasDataViewport).toBe(true);

  const chart = ref.current!.activeChart();
  const orders: Order[] = [];
  const positions: FullPositionLineAdapter[] = [];
  const place = async (index: number) => {
    const order: Order = {
      line: (await chart.createOrderLine()) as FullOrderLineAdapter,
      price: 58_100 + index * 19,
      quantity: `0.0${(index % 9) + 1}`,
    };
    order.line.onMove(() => true).onCancel(() => true);
    applyOrder(order);
    return order;
  };
  await act(async () => {
    for (let index = 0; index < ORDERS; index++) orders.push(await place(index));
    for (let index = 0; index < POSITIONS; index++) {
      const position = (await chart.createPositionLine()) as FullPositionLineAdapter;
      position
        .setPrice(59_000 + index * 80)
        .setQuantity('0.25 BTC')
        .setText('Long')
        .setPnl('+$0.00');
      positions.push(position);
    }
    await vi.advanceTimersByTimeAsync(300);
  });

  const profiling = process.env.TEAL_453_BENCH === 'alloc';
  const uiProfiling = process.env.TEAL_453_BENCH === 'ui-alloc';
  // The host allocation sample covers only the account updates, as it did before the UI work.
  const runsUi = !profiling;
  const uiSession = uiProfiling ? new Session() : null;
  uiSession?.connect();
  const uiBySite = new Map<string, number>();
  let uiAllocated = 0;
  const uiFrames: unknown[] = [];
  const session = profiling ? new Session() : null;
  if (session) {
    session.connect();
    await session.post('HeapProfiler.startSampling', {
      samplingInterval: 1024,
      includeObjectsCollectedByMajorGC: true,
      includeObjectsCollectedByMinorGC: true,
    });
  }
  serialized.objects = 0;
  serialized.leaves = 0;
  let placed = ORDERS;
  let jsMs = 0;
  let uiMs = 0;
  const artCache = getNativeTradeLineArtCache('teal-909-bench');
  // Line art is recorded only in the UI modes, so host allocation sampling never counts it.
  if (runsUi) recordLineArt(canvas.props!, artCache);
  let lastScene = canvas.props!.tradeLineScene.value;
  const art = {
    sceneWrites: 0,
    lines: 0,
    freshPictures: 0,
    freshSkiaObjects: 0,
    cachedPictures: 0,
    cachedSkiaObjects: 0,
  };
  for (let frame = 0; frame < FRAMES; frame++) {
    const close = 60_000 + Math.sin(frame / 7) * 150;
    if (frame % 10 === 5) {
      orders.shift()!.line.remove();
      orders.push(await place(placed++ % ORDERS));
    }
    const began = performance.now();
    act(() => {
      onTick.current!({ time: start, open: 60_000, high: 62_000, low: 58_000, close, volume: 10 + frame });
      orders[(frame * 7) % orders.length]!.price += 19;
      orders[(frame * 13 + 3) % orders.length]!.price -= 19;
      for (const order of orders) applyOrder(order);
      positions.forEach((position, index) => {
        const pnl = (close - (59_000 + index * 80)) * 0.25;
        position
          .setPrice(59_000 + index * 80)
          .setQuantity('0.25 BTC')
          .setText('Long')
          .setProfitState(pnl >= 0 ? 'positive' : 'negative')
          .setPnl(`${pnl >= 0 ? '+' : '-'}$${Math.abs(pnl).toFixed(2)}`);
      });
      vi.advanceTimersByTime(FRAME_MS);
    });
    jsMs += performance.now() - began;

    if (runsUi) {
      if (uiSession) {
        await uiSession.post('HeapProfiler.startSampling', {
          samplingInterval: 256,
          includeObjectsCollectedByMajorGC: true,
          includeObjectsCollectedByMinorGC: true,
        });
      }
      const uiBegan = performance.now();
      const uiFrame = runUiFrame(canvas.props!);
      uiMs += performance.now() - uiBegan;
      if (uiSession) {
        const { profile } = (await uiSession.post('HeapProfiler.stopSampling')) as unknown as {
          profile: { head: HeapNode };
        };
        uiAllocated += collectAllocationSites(profile.head, uiBySite);
      }
      if (process.env.TEAL_388_DUMP) uiFrames.push(uiFrame);
    }
    const scene = canvas.props!.tradeLineScene.value;
    if (runsUi && scene !== lastScene) {
      lastScene = scene;
      art.sceneWrites += 1;
      art.lines += scene.lines.length;
      const fresh = recordLineArt(canvas.props!, null);
      const cached = recordLineArt(canvas.props!, artCache);
      art.freshPictures += fresh.pictures;
      art.freshSkiaObjects += fresh.skiaObjects;
      art.cachedPictures += cached.pictures;
      art.cachedSkiaObjects += cached.skiaObjects;
    }
  }
  uiSession?.disconnect();

  const result: Record<string, unknown> = {
    frames: FRAMES,
    jsMsPerFrame: +(jsMs / FRAMES).toFixed(2),
    serializedObjectsPerFrame: Math.round(serialized.objects / FRAMES),
    serializedLeavesPerFrame: Math.round(serialized.leaves / FRAMES),
  };
  if (runsUi) {
    result.uiMsPerFrame = +(uiMs / FRAMES).toFixed(3);
    result.axisTagsPerFrame = (runUiFrame(canvas.props!) as { axisTags: unknown[] }).axisTags.length;
    const perWrite = (count: number) => +(count / Math.max(1, art.sceneWrites)).toFixed(1);
    result.lineArt = {
      sceneWrites: art.sceneWrites,
      linesPerWrite: perWrite(art.lines),
      picturesPerWrite: { fresh: perWrite(art.freshPictures), cached: perWrite(art.cachedPictures) },
      skiaObjectsPerWrite: { fresh: perWrite(art.freshSkiaObjects), cached: perWrite(art.cachedSkiaObjects) },
    };
  }
  if (uiSession) {
    result.uiAllocatedKbPerFrame = +(uiAllocated / 1024 / FRAMES).toFixed(1);
    result.uiTopSites = topAllocationSites(uiBySite, FRAMES);
  }
  if (runsUi && process.env.TEAL_388_DUMP) writeFileSync(process.env.TEAL_388_DUMP, JSON.stringify(uiFrames));
  if (session) {
    const { profile } = (await session.post('HeapProfiler.stopSampling')) as unknown as {
      profile: { head: HeapNode };
    };
    session.disconnect();
    const bySite = new Map<string, number>();
    const total = collectAllocationSites(profile.head, bySite);
    result.allocatedKbPerFrame = +(total / 1024 / FRAMES).toFixed(1);
    result.topSites = topAllocationSites(bySite, FRAMES);
  }
  return result;
}

it('feeds 200 order lines and 25 positions a 60 ms account burst', async () => {
  const result = await runChurn();
  if (process.env.TEAL_453_BENCH) process.stdout.write(`TEAL_453_BENCH ${JSON.stringify(result, null, 1)}\n`);
  expect(result.frames).toBe(FRAMES);
}, 180_000);
