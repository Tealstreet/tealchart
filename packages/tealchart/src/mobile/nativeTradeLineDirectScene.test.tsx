import type { SkiaTealchartHandle } from '../SkiaTealchart';
import type { DatafeedBar, FullPositionLineAdapter, IBasicDataFeed, LibrarySymbolInfo } from '../types';
import type { NativeChartCanvasProps } from './render/NativeChartCanvasLayers';
import type { NativeTradeLineActionZone } from './utils/tradeLineLayout';

import React, { memo, Profiler } from 'react';

import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { SkiaTealchart } from '../SkiaTealchart';
import { clearChartStoreCache } from '../state/chartState';

// TEAL-402: a position's PnL moves on every price frame. A change that only rewrites label
// text, and lays out exactly as committed, reaches the canvas's scene without rendering the chart.

const canvas = vi.hoisted(() => ({ renders: 0, props: null as null | NativeChartCanvasProps }));
// The TP/SL action zones the gestures read, as the bridge publishes them.
const published = vi.hoisted(() => ({ actionZones: null as null | { value: NativeTradeLineActionZone[] } }));

vi.mock('./interaction/nativeInteractionSharedValues', async (original) => {
  const runtime = await original<typeof import('./interaction/nativeInteractionSharedValues')>();
  return {
    ...runtime,
    createNativeInteractionGeometryPublisher: (
      args: Parameters<typeof runtime.createNativeInteractionGeometryPublisher>[0],
    ) => {
      published.actionZones = args.actionZones;
      return runtime.createNativeInteractionGeometryPublisher(args);
    },
  };
});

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
vi.mock('./TealscriptWebViewWorkerHost', () => ({
  useTealscriptWebViewWorkerBridge: () => ({ createWorker: undefined, hostElement: null }),
}));

afterEach(() => {
  cleanup();
  clearChartStoreCache();
  vi.restoreAllMocks();
  canvas.renders = 0;
  canvas.props = null;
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

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 50)));

function sceneTexts(): string[] {
  return canvas.props!.tradeLineScene.value.lines.flatMap((line) =>
    line.body.segments.map((segment) => segment.displayText),
  );
}

async function mountWithPosition() {
  const ref = React.createRef<SkiaTealchartHandle>();
  const onRender = vi.fn();
  const datafeed = feed();
  const chart = () => (
    <Profiler id="chart" onRender={onRender}>
      <SkiaTealchart
        ref={ref}
        chartKey="teal-402-direct"
        symbol="BTCUSDT"
        interval="1"
        width={800}
        height={500}
        hideLegend
        showTopBar={false}
        datafeed={datafeed}
      />
    </Profiler>
  );
  const view = render(chart());
  await waitFor(() => expect(canvas.props?.hasDataViewport).toBe(true));
  const position = (await act(async () => {
    const line = (await ref.current!.activeChart().createPositionLine()) as FullPositionLineAdapter;
    line.setPrice(59_950).setQuantity('0.25').setText('Long').setPnl('+$12.50').setProfitState('positive');
    return line;
  })) as FullPositionLineAdapter;
  await settle();
  await waitFor(() => expect(sceneTexts()).toContain('+$12.50'));
  const frames: FrameRequestCallback[] = [];
  vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((callback) => frames.push(callback));
  onRender.mockClear();
  return { frames, onRender, position, ref, rerender: () => act(() => view.rerender(chart())) };
}

it('writes a same-width PnL change to the scene without rendering the chart', async () => {
  const { frames, onRender, position } = await mountWithPosition();
  const canvasRenders = canvas.renders;

  act(() => {
    position.setPnl('+$13.75');
  });
  act(() => frames.shift()!(0));

  expect(sceneTexts()).toContain('+$13.75');
  expect(sceneTexts()).not.toContain('+$12.50');
  expect(onRender).not.toHaveBeenCalled();
  expect(canvas.renders).toBe(canvasRenders);
});

it('republishes the TP/SL zones when only the notional moves, without rendering the chart', async () => {
  const { frames, onRender, position } = await mountWithPosition();
  act(() => {
    position
      .setBrackets({ takeProfit: null, stopLoss: null })
      .setPositionData({ entryPrice: 59_950, notional: 15_000, isLong: true });
  });
  act(() => frames.shift()!(0));
  await settle();
  onRender.mockClear();
  const zones = () => published.actionZones!.value.filter((zone) => zone.objectType === 'position');
  expect(zones().length).toBeGreaterThan(0);
  expect(zones().every((zone) => zone.positionNotional === 15_000)).toBe(true);

  act(() => {
    position.setPositionData({ entryPrice: 59_950, notional: 15_010, isLong: true }).setPnl('+$15.00');
  });
  act(() => frames.shift()!(0));

  expect(onRender).not.toHaveBeenCalled();
  expect(zones().every((zone) => zone.positionNotional === 15_010)).toBe(true);
  expect(sceneTexts()).toContain('+$15.00');
});

it('keeps the scene and skips the write when a setter re-applies the same text', async () => {
  const { frames, onRender, position } = await mountWithPosition();
  const scene = canvas.props!.tradeLineScene.value;

  act(() => {
    position.setPnl('+$12.50').setText('Long');
  });
  act(() => frames.shift()?.(0));

  expect(canvas.props!.tradeLineScene.value).toBe(scene);
  expect(onRender).not.toHaveBeenCalled();
});

it('renders the chart when the PnL label changes width', async () => {
  const { frames, onRender, position } = await mountWithPosition();

  act(() => {
    position.setPnl('+$1,234,567.89');
  });
  act(() => frames.shift()!(0));

  expect(onRender).toHaveBeenCalled();
  expect(sceneTexts()).toContain('+$1,234,567.89');
});

it('renders the chart when a line moves', async () => {
  const { frames, onRender, position } = await mountWithPosition();

  act(() => {
    position.setPrice(59_960).setPnl('+$13.75');
  });
  act(() => frames.shift()!(0));

  expect(onRender).toHaveBeenCalled();
  expect(canvas.props!.tradeLineScene.value.lines[0]!.price).toBe(59_960);
  expect(sceneTexts()).toContain('+$13.75');
});

it('folds a direct write into the next render without a second scene write', async () => {
  const { frames, onRender, position } = await mountWithPosition();

  act(() => {
    position.setPnl('+$13.75');
  });
  act(() => frames.shift()!(0));
  expect(onRender).not.toHaveBeenCalled();
  const directScene = canvas.props!.tradeLineScene.value;

  // A move renders; the label it reads is the one already written directly.
  act(() => {
    position.setPrice(59_960);
  });
  act(() => frames.shift()!(0));

  expect(onRender).toHaveBeenCalled();
  const rendered = canvas.props!.tradeLineScene.value.lines[0]!;
  expect(rendered.price).toBe(59_960);
  expect(rendered.body.segments).toBe(directScene.lines[0]!.body.segments);
});

it('puts the committed label back when a render follows a direct write and the PnL returns', async () => {
  const { frames, position, rerender } = await mountWithPosition();

  act(() => {
    position.setPnl('+$13.75');
  });
  act(() => frames.shift()!(0));
  expect(sceneTexts()).toContain('+$13.75');

  // Back to the committed value, and an unrelated render lands before the notification.
  act(() => {
    position.setPnl('+$12.50');
  });
  rerender();
  act(() => frames.shift()?.(0));

  expect(sceneTexts()).toContain('+$12.50');
  expect(sceneTexts()).not.toContain('+$13.75');
});

it('writes a same-width order amend directly, and a cancel drops the label', async () => {
  const { frames, onRender, ref } = await mountWithPosition();
  const order = await act(async () =>
    (await ref.current!.activeChart().createOrderLine()).setPrice(60_050).setQuantity('0.40').setText('Limit'),
  );
  act(() => frames.shift()!(0));
  expect(onRender).toHaveBeenCalled();
  expect(sceneTexts()).toContain('0.40');
  onRender.mockClear();

  act(() => {
    order.setQuantity('0.45');
  });
  act(() => frames.shift()!(0));
  expect(onRender).not.toHaveBeenCalled();
  expect(sceneTexts()).toContain('0.45');
  expect(sceneTexts()).not.toContain('0.40');

  act(() => {
    order.remove();
  });
  await waitFor(
    () => {
      while (frames.length > 0) act(() => frames.shift()!(0));
      expect(sceneTexts()).not.toContain('0.45');
    },
    { timeout: 3_000 },
  );
  expect(onRender).toHaveBeenCalled();
  expect(sceneTexts()).toContain('+$12.50');
});
