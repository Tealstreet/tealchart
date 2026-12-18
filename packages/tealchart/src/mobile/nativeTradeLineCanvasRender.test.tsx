import type { SkiaTealchartHandle } from '../SkiaTealchart';
import type { DatafeedBar, FullOrderLineAdapter, IBasicDataFeed, LibrarySymbolInfo } from '../types';
import type { NativeChartCanvasProps } from './render/NativeChartCanvasLayers';

import React, { memo, Profiler } from 'react';

import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { SkiaTealchart } from '../SkiaTealchart';

// TEAL-279: an order-line change re-rendered the chart canvas, and a Skia canvas
// re-records its whole scene graph on every render. Lines now reach it through one
// shared value, so the memoised canvas must hold through any line change.

const canvas = vi.hoisted(() => ({
  renders: 0,
  props: null as null | NativeChartCanvasProps,
}));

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
  // Identity-stable like Reanimated's: the package mock mints one per render.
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

// The api batches line changes onto the next frame.
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 50)));

function scenePrices() {
  return canvas.props!.tradeLineScene.value.lines.map((line) => line.price);
}

it('changes an order line without re-rendering the chart canvas', async () => {
  const ref = React.createRef<SkiaTealchartHandle>();
  render(
    <SkiaTealchart
      ref={ref}
      chartKey="teal-279"
      symbol="BTCUSDT"
      interval="1"
      width={800}
      height={500}
      hideLegend
      showTopBar={false}
      datafeed={feed()}
    />,
  );
  await waitFor(() => expect(canvas.props?.hasDataViewport).toBe(true));
  const lines = await act(async () =>
    Promise.all(
      [59_950, 59_960, 59_970].map((price) => ref.current!.activeChart().createOrderLine({ price, quantity: 1 })),
    ),
  );
  await settle();
  await waitFor(() => expect(scenePrices()).toEqual([59_950, 59_960, 59_970]));
  const rendersWithLines = canvas.renders;

  await act(async () => {
    lines[1].setPrice(59_965);
  });
  await settle();
  expect(scenePrices()).toEqual([59_950, 59_965, 59_970]);

  await act(async () => {
    lines[0].setQuantity('2');
    lines[2].setText('Chase');
  });
  await settle();
  expect(canvas.props!.tradeLineScene.value.lines[2].body.segments.map((segment) => segment.displayText)).toContain(
    'Chase',
  );

  expect(canvas.renders).toBe(rendersWithLines);
});

it('moves a bracketed order without re-rendering the canvas while its TP/SL lines stay put', async () => {
  const ref = React.createRef<SkiaTealchartHandle>();
  render(
    <SkiaTealchart
      ref={ref}
      chartKey="teal-279-brackets"
      symbol="BTCUSDT"
      interval="1"
      width={800}
      height={500}
      hideLegend
      showTopBar={false}
      datafeed={feed()}
    />,
  );
  await waitFor(() => expect(canvas.props?.hasDataViewport).toBe(true));
  const line = await act(async () => {
    const created = await ref.current!.activeChart().createOrderLine({ price: 59_950, quantity: 1 });
    created.setBrackets({ takeProfit: 60_050, stopLoss: 59_910 });
    return created;
  });
  await settle();
  await waitFor(() => expect(canvas.props!.extraPriceLines.some((priceLine) => priceLine.nativeBracketRef)).toBe(true));
  const rendersWithBrackets = canvas.renders;
  const bracketLines = canvas.props!.extraPriceLines;

  await act(async () => {
    line.setPrice(59_955);
  });
  await settle();

  expect(scenePrices()).toEqual([59_955]);
  expect(canvas.props!.extraPriceLines).toBe(bracketLines);
  expect(canvas.renders).toBe(rendersWithBrackets);

  await act(async () => {
    line.setBrackets({ takeProfit: 60_070, stopLoss: 59_910 });
  });
  await settle();
  // A bracket that moved is a price line that moved: that one still renders.
  expect(canvas.renders).toBeGreaterThan(rendersWithBrackets);
});

it('publishes a whole account price update in the existing line-change frame', async () => {
  const ref = React.createRef<SkiaTealchartHandle>();
  const onRender = vi.fn();
  render(
    <Profiler id="account-lines" onRender={onRender}>
      <SkiaTealchart
        ref={ref}
        chartKey="teal-329-account-lines"
        symbol="BTCUSDT"
        interval="1"
        width={800}
        height={500}
        hideLegend
        showTopBar={false}
        datafeed={feed()}
      />
    </Profiler>,
  );
  await waitFor(() => expect(canvas.props?.hasDataViewport).toBe(true));
  const prices = Array.from({ length: 200 }, (_, index) => 59_900 + index);
  const lines = await act(async () =>
    Promise.all(prices.map((price) => ref.current!.activeChart().createOrderLine({ price, quantity: 1 }))),
  );
  await settle();
  await waitFor(() => expect(scenePrices()).toEqual(prices));

  const frames: FrameRequestCallback[] = [];
  vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((callback) => frames.push(callback));
  onRender.mockClear();
  const canvasRenders = canvas.renders;

  act(() => {
    for (let pass = 1; pass <= 2; pass++) {
      lines.forEach((line, index) => line.setPrice(prices[index] + pass));
    }
  });

  expect(onRender).not.toHaveBeenCalled();
  expect(frames).toHaveLength(1);
  expect(scenePrices()).toEqual(prices);

  act(() => frames.shift()!(0));
  expect(onRender).toHaveBeenCalledOnce();
  expect(scenePrices()).toEqual(prices.map((price) => price + 2));
  expect(canvas.renders).toBe(canvasRenders);
});

it('does not render unchanged order visuals when an account risk refresh reapplies setters', async () => {
  const ref = React.createRef<SkiaTealchartHandle>();
  const onRender = vi.fn();
  render(
    <Profiler id="unchanged-account-lines" onRender={onRender}>
      <SkiaTealchart
        ref={ref}
        chartKey="teal-329-unchanged-account-lines"
        symbol="BTCUSDT"
        interval="1"
        width={800}
        height={500}
        hideLegend
        showTopBar={false}
        datafeed={feed()}
      />
    </Profiler>,
  );
  await waitFor(() => expect(canvas.props?.hasDataViewport).toBe(true));
  const apply = (line: FullOrderLineAdapter, price: number) => {
    line
      .setPrice(price)
      .setQuantity('1')
      .setText('Limit [P]')
      .setTextShort('L [P]')
      .setQuantityShort('1')
      .setBodyFont('12px sans-serif')
      .setQuantityFont('12px sans-serif')
      .setLineColor('#00ff00')
      .setLineStyle(4)
      .setLineWidth(1)
      .setLineLength(50)
      .setExtendLeft(false)
      .setEditable(true)
      .setCancellable(true)
      .setBodyTextColor('#00ff00')
      .setBodyBackgroundColor('#111111')
      .setBodyBorderColor('#00ff00')
      .setQuantityTextColor('#00ff00')
      .setQuantityBackgroundColor('#111111')
      .setQuantityBorderColor('#00ff00')
      .setCancelButtonIconColor('#00ff00')
      .setCancelButtonBackgroundColor('#111111')
      .setCancelButtonBorderColor('#00ff00')
      .setCancelTooltip('Cancel')
      .setModifyTooltip('Drag to modify')
      .setBrackets({})
      .setPartialEnabled(false)
      .setPartialPercents([25, 50, 100])
      .setContextMenuItems([{ id: 'chase', text: 'Chase limit' }]);
  };
  const prices = Array.from({ length: 200 }, (_, index) => 59_900 + index);
  const lines = await act(async () =>
    Promise.all(
      prices.map(async (price) => {
        const line = await ref.current!.activeChart().createOrderLine();
        apply(line, price);
        return line;
      }),
    ),
  );
  await settle();
  await waitFor(() => expect(scenePrices()).toEqual(prices));
  const scene = canvas.props!.tradeLineScene.value;
  const frames: FrameRequestCallback[] = [];
  vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((callback) => frames.push(callback));
  onRender.mockClear();

  act(() => {
    for (let pass = 0; pass < 3; pass++) lines.forEach((line, index) => apply(line, prices[index]));
  });
  expect(frames).toHaveLength(0);
  expect(onRender).not.toHaveBeenCalled();
  expect(canvas.props!.tradeLineScene.value).toBe(scene);

  act(() => lines[0].setPrice(59_800).setQuantity('2').setText('Limit [P] updated'));
  expect(frames).toHaveLength(1);
  act(() => frames.shift()!(0));
  expect(onRender).toHaveBeenCalledOnce();
  expect(scenePrices()[0]).toBe(59_800);
});
