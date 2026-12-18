import type { PlotOutput } from '@tealstreet/tealscript';
import type { ReactElement, ReactNode } from 'react';
import type { RenderOptions } from '../../types';
import type { NativeVisibleBar } from './nativeVisibleBars';

import { Group, Path as SkiaPath } from '@shopify/react-native-skia';
import { describe, expect, it, vi } from 'vitest';

import {
  getNativeLiveCandleGeometry,
  getNativeLiveCandlesPath,
  getNativeLiveVolumeGeometry,
  getNativeLiveVolumePath,
  getNativeProjectedCandlesPath,
  getNativeProjectedVolumePath,
  NativeCandleVolumeLayerImpl,
} from './NativeCandleVolumeLayer';
import { createNativeChartFrameFromPanes } from './nativeChartFrame';
import { createNativeChartProjection } from './nativeProjection';

function shared<T>(value: T) {
  return { value };
}

function walkElements(node: ReactNode, visitor: (element: ReactElement) => void): void {
  if (node === null || node === undefined || typeof node === 'boolean') return;
  if (Array.isArray(node)) {
    for (const child of node) walkElements(child, visitor);
    return;
  }
  if (typeof node !== 'object' || !('props' in node)) return;

  const element = node as ReactElement;
  visitor(element);
  walkElements(element.props.children as ReactNode, visitor);
}

function collectElementsByType(root: ReactNode, type: unknown): ReactElement[] {
  const elements: ReactElement[] = [];
  walkElements(root, (element) => {
    if (element.type === type) elements.push(element);
  });
  return elements;
}

function renderFunctionChildren(root: ReactNode): ReactNode[] {
  const children: ReactElement[] = [];
  walkElements(root, (element) => {
    if (typeof element.type === 'function' && element.type !== Group && element.type !== SkiaPath) {
      children.push(element);
    }
  });
  return children.map((child) => (child.type as (props: unknown) => ReactNode)(child.props));
}

function valueOf(prop: { value: number } | number): number {
  return typeof prop === 'number' ? prop : prop.value;
}

const frame = createNativeChartFrameFromPanes({
  dimensions: {
    width: 390,
    height: 420,
    margins: { bottom: 32, left: 62, right: 76, top: 24 },
  },
  panes: [{ id: 'main', type: 'main', top: 24, height: 364, yMin: 63000, yMax: 64000 }],
});

const collapsedMainFrame = createNativeChartFrameFromPanes({
  dimensions: {
    width: 390,
    height: 420,
    margins: { bottom: 32, left: 62, right: 76, top: 24 },
  },
  panes: [
    { id: 'main', type: 'main', top: 24, height: 0, yMin: 63000, yMax: 64000 },
    { id: 'macd', type: 'indicator', top: 24, height: 364, yMin: -1, yMax: 1 },
  ],
});

const options = {
  upColor: '#12c48b',
  downColor: '#f04465',
} as RenderOptions;

const sharedViewport = {
  startTime: shared(0),
  endTime: shared(60_000),
  priceMin: shared(63000),
  priceMax: shared(64000),
};
const bars: NativeVisibleBar[] = [
  {
    time: 15_000,
    interval: 15_000,
    sourceIndex: 0,
    x: 0,
    open: 63300,
    high: 63600,
    low: 63200,
    close: 63500,
    volume: 100,
  },
  {
    time: 30_000,
    interval: 15_000,
    sourceIndex: 1,
    x: 0,
    open: 63600,
    high: 63700,
    low: 63350,
    close: 63400,
    volume: 200,
  },
];

describe('NativeCandleVolumeLayer', () => {
  function renderFirstCandle(startTime: number, endTime: number) {
    return getNativeLiveCandleGeometry({
      bar: bars[0],
      frame,
      sharedViewport: {
        ...sharedViewport,
        startTime: shared(startTime),
        endTime: shared(endTime),
      },
    });
  }

  it('emits wick, body, and volume primitives for visible candles', () => {
    const layer = NativeCandleVolumeLayerImpl({
      frame,
      options,
      sharedViewport,
      visibleBars: bars,
      volumeHeight: 80,
    });
    const clipGroups = collectElementsByType(layer, Group).filter((element) => element.props.clip);
    const renderedCandles = renderFunctionChildren(layer);
    const upPaths = collectElementsByType(renderedCandles[0], SkiaPath);
    const downPaths = collectElementsByType(renderedCandles[1], SkiaPath);
    const upVolumePaths = collectElementsByType(renderedCandles[2], SkiaPath);
    const downVolumePaths = collectElementsByType(renderedCandles[3], SkiaPath);
    const upGeometry = getNativeLiveCandleGeometry({ bar: bars[0], frame, sharedViewport });
    const downGeometry = getNativeLiveCandleGeometry({ bar: bars[1], frame, sharedViewport });
    const upVolumeGeometry = getNativeLiveVolumeGeometry({
      bar: bars[0],
      frame,
      maxVolume: 200,
      sharedViewport,
      volumeHeight: 80,
    });
    const downVolumeGeometry = getNativeLiveVolumeGeometry({
      bar: bars[1],
      frame,
      maxVolume: 200,
      sharedViewport,
      volumeHeight: 80,
    });

    expect(clipGroups).toHaveLength(1);
    // The live branch clips through a shared value, matching its paths.
    expect(clipGroups[0]?.props.clip.value).toEqual({
      x: frame.contentLeft,
      y: frame.mainPane.top,
      width: frame.priceAxisRight - frame.contentLeft,
      height: frame.timeAxisBottom - frame.mainPane.top,
    });
    expect(upPaths).toHaveLength(1);
    expect(downPaths).toHaveLength(1);
    expect(upPaths[0].props.color).toBe('#12c48b');
    expect(downPaths[0].props.color).toBe('#f04465');
    expect(upVolumePaths).toHaveLength(1);
    expect(downVolumePaths).toHaveLength(1);
    expect(upGeometry.visible).toBe(true);
    expect(upGeometry.bodyHeight).toBeGreaterThan(0);
    expect(upGeometry.bodyX + upGeometry.bodyWidth / 2).toBe(upGeometry.x);
    expect(downGeometry.visible).toBe(true);
    expect(downGeometry.bodyHeight).toBeGreaterThan(0);
    expect(downGeometry.bodyX + downGeometry.bodyWidth / 2).toBe(downGeometry.x);
    expect(valueOf(upVolumePaths[0].props.opacity)).toBe(0.55);
    expect(upVolumeGeometry.bodyX).toBe(upGeometry.bodyX);
    expect(upVolumeGeometry.bodyWidth).toBe(upGeometry.bodyWidth);
    expect(upVolumeGeometry.bodyY + upVolumeGeometry.bodyHeight).toBe(frame.mainPane.bottom);
    expect(upVolumeGeometry.bodyHeight).toBe(40);
    expect(valueOf(downVolumePaths[0].props.opacity)).toBe(0.55);
    expect(downVolumeGeometry.bodyX).toBe(downGeometry.bodyX);
    expect(downVolumeGeometry.bodyWidth).toBe(downGeometry.bodyWidth);
    expect(downVolumeGeometry.bodyY + downVolumeGeometry.bodyHeight).toBe(frame.mainPane.bottom);
    expect(downVolumeGeometry.bodyHeight).toBe(80);
  });

  // Each SkPath registers with Skia's runtime lifecycle monitor and is later
  // finalized by Hermes' GC, so a path per candle scaled that traffic with the
  // bar count on every animated frame. These pin the batching in place.
  it('batches candles into one path per side however many bars are visible', () => {
    const manyBars: NativeVisibleBar[] = Array.from({ length: 24 }, (_, index) => ({
      ...bars[index % 2],
      time: 15_000 * (index + 1),
      sourceIndex: index,
    }));
    const wideViewport = { ...sharedViewport, endTime: shared(400_000) };
    const rendered = renderFunctionChildren(
      NativeCandleVolumeLayerImpl({
        frame,
        options,
        sharedViewport: wideViewport,
        visibleBars: manyBars,
        volumeHeight: 80,
      }),
    );

    expect(collectElementsByType(rendered[0], SkiaPath)).toHaveLength(1);
    expect(collectElementsByType(rendered[1], SkiaPath)).toHaveLength(1);
    expect(collectElementsByType(rendered[0], SkiaPath)[0].props.color).toBe('#12c48b');
    expect(collectElementsByType(rendered[1], SkiaPath)[0].props.color).toBe('#f04465');
  });

  it('batches projected candles into one path per side as well', () => {
    const projection = createNativeChartProjection({
      frame,
      paneRanges: { main: { yMin: 63000, yMax: 64000 } },
      viewport: { startTime: 0, endTime: 60_000 },
    });
    const rendered = renderFunctionChildren(
      NativeCandleVolumeLayerImpl({
        frame,
        options,
        sharedViewport,
        staticProjection: projection,
        visibleBars: bars,
        volumeHeight: 80,
      }),
    );

    expect(collectElementsByType(rendered[0], SkiaPath)).toHaveLength(1);
    expect(collectElementsByType(rendered[1], SkiaPath)).toHaveLength(1);
  });

  it('overlays TealScript barcolor candles on native OHLC paths', () => {
    const barColorPlots: PlotOutput[] = [
      {
        color: [null, '#7c3aed'],
        id: 'barcolor_override',
        title: 'Override',
        type: 'barcolor',
        values: [null, 1],
      },
    ];
    const rendered = renderFunctionChildren(
      NativeCandleVolumeLayerImpl({
        barColorPlots,
        frame,
        options,
        sharedViewport,
        visibleBars: bars,
        volumeHeight: 0,
      }),
    );
    const downLayer = renderFunctionChildren(rendered[1]);
    const paths = collectElementsByType([rendered[0], rendered[1], ...downLayer], SkiaPath);

    expect(paths.map((path) => path.props.color)).toContain('#7c3aed');
  });

  it('honors the Pine display pane bit before applying barcolor overrides', () => {
    const barColorPlots: PlotOutput[] = [
      {
        color: [null, '#7c3aed'],
        display: 2,
        id: 'data_window_only',
        title: 'Data Window Only',
        type: 'barcolor',
        values: [null, 1],
      },
    ];
    const rendered = renderFunctionChildren(
      NativeCandleVolumeLayerImpl({
        barColorPlots,
        frame,
        options,
        sharedViewport,
        visibleBars: bars,
        volumeHeight: 0,
      }),
    );
    const downLayer = renderFunctionChildren(rendered[1]);
    const paths = collectElementsByType([rendered[0], rendered[1], ...downLayer], SkiaPath);

    expect(paths.map((path) => path.props.color)).not.toContain('#7c3aed');
  });

  it('routes each bar into the path for its own side', () => {
    // appendNativeRectPath closes once per rect: a visible candle is wick + body.
    const upPath = getNativeLiveCandlesPath({ bars, frame, sharedViewport, side: 'up' });
    const downPath = getNativeLiveCandlesPath({ bars, frame, sharedViewport, side: 'down' });

    expect(vi.mocked(upPath.close).mock.calls).toHaveLength(2);
    expect(vi.mocked(downPath.close).mock.calls).toHaveLength(2);
  });

  it('reads each viewport shared value once per path, however many bars it draws (TEAL-332)', () => {
    // A derived value's first run is on the JS thread, where each read is a synchronous UI-runtime call.
    let reads = 0;
    const counted = (value: number) => ({
      get value() {
        reads += 1;
        return value;
      },
    });
    const countedViewport = {
      startTime: counted(0),
      endTime: counted(400_000),
      priceMin: counted(63000),
      priceMax: counted(64000),
    };
    const manyBars: NativeVisibleBar[] = Array.from({ length: 24 }, (_, index) => ({
      ...bars[index % 2],
      time: 15_000 * (index + 1),
      sourceIndex: index,
    }));

    const candles = getNativeLiveCandlesPath({ bars: manyBars, frame, sharedViewport: countedViewport, side: 'up' });
    expect(reads).toBe(4);
    expect(vi.mocked(candles.close).mock.calls).toHaveLength(24);

    reads = 0;
    const volume = getNativeLiveVolumePath({
      bars: manyBars,
      frame,
      sharedViewport: countedViewport,
      side: 'up',
      volumeHeight: 80,
    });
    expect(reads).toBe(4);
    expect(vi.mocked(volume.close).mock.calls).toHaveLength(12);
  });

  it('draws the last bar from a live tail of the same market without a new closure', () => {
    const market = 'BTCUSDT\n15S';
    const liveTail = { market, time: 30_000, open: 63600, high: 63800, low: 63350, close: 63750, volume: 900 };
    const closes = (tail: typeof liveTail | null, liveMarket: string) =>
      (['up', 'down'] as const).map(
        (side) =>
          vi.mocked(getNativeLiveCandlesPath({ bars, frame, liveMarket, liveTail: tail, sharedViewport, side }).close)
            .mock.calls.length,
      );

    expect(closes(null, market)).toEqual([2, 2]);
    expect(closes(liveTail, market)).toEqual([4, 0]);
    expect(closes(liveTail, 'ETHUSDT\n15S')).toEqual([2, 2]);
    expect(closes({ ...liveTail, time: 45_000 }, market)).toEqual([2, 2]);
  });

  it('builds empty OHLCV paths when another pane has maximized the main pane away', () => {
    const projection = createNativeChartProjection({
      frame: collapsedMainFrame,
      paneRanges: { main: { yMin: 63000, yMax: 64000 } },
      viewport: { startTime: 0, endTime: 60_000 },
    });
    const liveCandlePath = getNativeLiveCandlesPath({
      bars,
      frame: collapsedMainFrame,
      sharedViewport,
      side: 'up',
    });
    const liveVolumePath = getNativeLiveVolumePath({
      bars,
      frame: collapsedMainFrame,
      sharedViewport,
      side: 'up',
      volumeHeight: 80,
    });
    const projectedCandlePath = getNativeProjectedCandlesPath({
      bars,
      frame: collapsedMainFrame,
      projection,
      side: 'up',
    });
    const projectedVolumePath = getNativeProjectedVolumePath({
      bars,
      frame: collapsedMainFrame,
      projection,
      side: 'up',
      volumeHeight: 80,
    });
    const candleGeometry = getNativeLiveCandleGeometry({ bar: bars[0], frame: collapsedMainFrame, sharedViewport });
    const volumeGeometry = getNativeLiveVolumeGeometry({
      bar: bars[0],
      frame: collapsedMainFrame,
      maxVolume: 200,
      sharedViewport,
      volumeHeight: 80,
    });

    expect(candleGeometry.visible).toBe(false);
    expect(candleGeometry.bodyVisible).toBe(false);
    expect(volumeGeometry.opacity).toBe(0);
    expect(vi.mocked(liveCandlePath.close).mock.calls).toHaveLength(0);
    expect(vi.mocked(liveVolumePath.close).mock.calls).toHaveLength(0);
    expect(vi.mocked(projectedCandlePath.close).mock.calls).toHaveLength(0);
    expect(vi.mocked(projectedVolumePath.close).mock.calls).toHaveLength(0);
  });

  it('keeps OHLCV visible when paint extends into the right price-axis lane', () => {
    const axisLaneBar = {
      ...bars[0],
      time: 50_000,
    };
    const axisLaneVolumeGeometry = getNativeLiveVolumeGeometry({
      bar: axisLaneBar,
      frame,
      maxVolume: 200,
      sharedViewport,
      volumeHeight: 80,
    });

    expect(axisLaneVolumeGeometry.bodyX).toBeGreaterThan(frame.priceAxisLeft);
    expect(axisLaneVolumeGeometry.bodyX).toBeLessThan(frame.priceAxisRight);
    expect(axisLaneVolumeGeometry.opacity).toBe(0.55);
  });

  it('derives candle x and width from the shared viewport at render time', () => {
    const narrow = renderFirstCandle(0, 1_200_000);
    const wide = renderFirstCandle(0, 2_400_000);

    expect(narrow.x).toBeGreaterThan(wide.x);
    expect(narrow.bodyWidth).toBeGreaterThan(wide.bodyWidth);
  });

  it('derives candle y and body height from the shared price viewport at render time', () => {
    const normal = getNativeLiveCandleGeometry({ bar: bars[0], frame, sharedViewport });
    const scrunched = getNativeLiveCandleGeometry({
      bar: bars[0],
      frame,
      sharedViewport: {
        ...sharedViewport,
        priceMin: shared(63200),
        priceMax: shared(63600),
      },
    });

    expect(scrunched.bodyHeight).toBeGreaterThan(normal.bodyHeight);
    expect(scrunched.bodyY).not.toBe(normal.bodyY);
  });

  // The bug this shape exists for: a plain-prop clip lands on the React commit
  // while a derived path lands a propagation later, so a pane whose height just
  // changed paints clipped to the new geometry and drawn at the old one. Each
  // branch has to keep its clip on whichever channel its own paths use.
  it('keeps the clip on the same channel as the paths it clips', () => {
    const layerProps = { frame, options, sharedViewport, visibleBars: bars, volumeHeight: 80 };

    const live = NativeCandleVolumeLayerImpl({ ...layerProps, staticProjection: null });
    const liveClip = collectElementsByType(live, Group).find((element) => element.props.clip)?.props.clip;

    expect(liveClip).toHaveProperty('value');
    expect(liveClip.value).toEqual(expect.objectContaining({ x: expect.any(Number) }));

    const projected = NativeCandleVolumeLayerImpl({
      ...layerProps,
      staticProjection: createNativeChartProjection({
        frame,
        paneRanges: { main: { yMin: 63000, yMax: 64000 } },
        viewport: { startTime: 0, endTime: 60_000 },
      }),
    });
    const projectedClip = collectElementsByType(projected, Group).find((element) => element.props.clip)?.props.clip;

    expect(projectedClip).not.toHaveProperty('value');
    expect(projectedClip).toEqual(expect.objectContaining({ x: expect.any(Number) }));

    // Assert the paths too, or converting a path back to useMemo would leave
    // the clip stranded on the other channel and this test would not notice.
    const livePath = collectElementsByType(renderFunctionChildren(live), SkiaPath)[0]?.props.path;
    const projectedPath = collectElementsByType(renderFunctionChildren(projected), SkiaPath)[0]?.props.path;

    expect(livePath).toHaveProperty('value');
    expect(projectedPath).not.toHaveProperty('value');
  });
});
