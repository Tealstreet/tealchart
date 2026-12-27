import type { PlotOutput } from '@tealstreet/tealscript';
import type { ReactElement, ReactNode } from 'react';
import type { Bar, RenderOptions, Viewport } from '../types';
import type { NativeViewportRuntimeInput } from './interaction/useNativeViewportRuntime';

import { matchFont, Path, Rect, Skia } from '@shopify/react-native-skia';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { createBarSlotGrid } from '../interaction/crosshairSnap';
import { TealchartRenderer } from '../TealchartRenderer';
import { nativePrimitives, resolved } from '../test/nativePlotPaintHarness';
import { DEFAULT_RENDER_OPTIONS } from '../types';
import { intervalToMs, secondsIntervalMs } from '../utils/intervalMs';
import { useNativeViewportRuntime } from './interaction/useNativeViewportRuntime';
import { getNativeProjectedVolumeGeometry } from './render/NativeCandleVolumeLayer';
import { createNativeChartFrameFromPanes } from './render/nativeChartFrame';
import { NativeChartPrimitiveLayerImpl } from './render/NativeChartPrimitiveLayer';
import { NativeCrosshairLayerImpl } from './render/NativeCrosshairLayer';
import { getNativeIndicatorPlotPoints, NativeIndicatorPlotLayerImpl } from './render/NativeIndicatorPlotLayer';
import { createNativeChartProjection } from './render/nativeProjection';
import { NativeAnimatedSkiaText } from './render/nativeSkiaText';
import { NativeTimeGridLayer } from './render/NativeTimeGridLayer';
import { getNativeCandleWidth } from './render/nativeVisibleBars';
import { useNativeSkiaRenderModel } from './render/useNativeSkiaRenderModel';

vi.mock('react-native-worklets', () => ({
  runOnJS: (callback: (...args: unknown[]) => unknown) => callback,
  runOnUI: (callback: (...args: unknown[]) => unknown) => callback,
}));

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const NOW = new Date(2026, 10, 21, 16, 40, 30).getTime();
const MINUTE_AND_LONGER = ['1', '5', '60', '240', '1D', '1W'];

const frame = createNativeChartFrameFromPanes({
  dimensions: { width: 390, height: 420, margins: { bottom: 32, left: 0, right: 0, top: 24 } },
  panes: [{ id: 'main', type: 'main', top: 24, height: 364, yMin: 0, yMax: 100 }],
});

function barsAt(times: number[]): Bar[] {
  return times.map((time, index) => ({ time, open: 50, high: 60 + index, low: 40, close: 55, volume: 10 }));
}

/** `count` bars ending at NOW, with every seventh slot missing. */
function gappedBars(count: number, intervalMs: number): Bar[] {
  const times = Array.from({ length: count }, (_, index) => NOW - (count - 1 - index) * intervalMs);
  return barsAt(times.filter((_, index) => index % 7 !== 3));
}

function shared<T>(value: T) {
  return { value };
}

function sharedViewportOf(viewport: { startTime: number; endTime: number }) {
  return {
    startTime: shared(viewport.startTime),
    endTime: shared(viewport.endTime),
    priceMin: shared(0),
    priceMax: shared(100),
  };
}

interface ViewportProps {
  bars: Bar[];
  interval: string;
  liveEdgeRightMargin?: number;
}

function renderViewport(initial: ViewportProps) {
  return renderHook(
    (props: ViewportProps) =>
      useNativeViewportRuntime({
        autoScaleEnabled: true,
        bars: props.bars,
        barsMatchRequestedData: props.bars.length > 0,
        frame,
        interval: props.interval,
        isLoading: false,
        liveEdgeRightMargin: props.liveEdgeRightMargin,
        loadedBarsInterval: props.interval,
        onViewportChange: vi.fn(),
        onRequestMoreBars: vi.fn(),
        panActive: shared(false),
        panMetrics: {
          intervalMs: shared(MINUTE),
          contentWidth: shared(390),
          timePerPixel: shared(1),
          pricePerPixel: shared(1),
        },
        panStartViewport: sharedViewportOf({ startTime: 0, endTime: 1 }),
        pinchActive: shared(false),
        priceAutoScale: { active: shared(true), bars: shared([]) },
        priceScaleActive: shared(false),
        sharedViewport: sharedViewportOf({ startTime: 0, endTime: 1 }),
        symbol: 'BTC-PERP',
        timeScaleActive: shared(false),
        viewportSyncEpoch: shared(0),
      } as unknown as NativeViewportRuntimeInput),
    { initialProps: initial },
  );
}

const slotsIn = (viewport: Viewport, interval: string) =>
  (viewport.endTime - viewport.startTime) / intervalToMs(interval);

function projectionFor(startTime: number, endTime: number) {
  return createNativeChartProjection({ frame, viewport: { startTime, endTime, priceMin: 0, priceMax: 100 } });
}

function renderVisibleBars(bars: Bar[], interval: string, viewport: { startTime: number; endTime: number }) {
  const projection = projectionFor(viewport.startTime, viewport.endTime);
  const { result } = renderHook(() =>
    useNativeSkiaRenderModel({
      bars,
      frame,
      interval,
      lineSnapshot: { orderLines: [], positionLines: [] },
      marginsBottom: 32,
      options: DEFAULT_RENDER_OPTIONS,
      priceAxisTagHeight: 18,
      pricePrecision: 0.1,
      projection,
      showTopBar: false,
      symbol: 'BTC-PERP',
      topBarDefaultVisibleValues: new Set(),
      topBarHeight: 0,
      volumeHeightRatio: 0.2,
    }),
  );
  return { projection, visibleBars: result.current.visibleBars };
}

/** Rects painted for a one-bar-ahead plot: the columns' bars, or the background stripes. */
function offsetPlotRects(
  type: 'columns' | 'bgcolor',
  bars: Bar[],
  interval: string,
  viewport: { startTime: number; endTime: number },
): { x: number; width: number }[] {
  const { projection, visibleBars } = renderVisibleBars(bars, interval, viewport);
  const values = bars.map(() => 50);
  const plot = (
    type === 'columns'
      ? { type: 'plot', id: 'p', title: 'P', style: 'columns', values, color: '#123456', offset: 1 }
      : { type: 'bgcolor', id: 'b', title: 'B', values, color: '#123456', offset: 1 }
  ) as PlotOutput;
  const primitives = renderHook(() =>
    nativePrimitives(
      NativeIndicatorPlotLayerImpl({
        bars,
        frame,
        indicatorPaneInfo: {},
        plots: [plot],
        sharedViewport: sharedViewportOf(viewport) as never,
        slotMs: secondsIntervalMs(interval),
        staticProjection: projection,
        textFont: Skia.Font(undefined, 12),
        totalBarCount: bars.length,
        visibleBars,
      }),
    ),
  ).result.current;
  if (type === 'bgcolor') {
    return primitives.filter((item) => item.type === Rect).map((item) => item.props as { x: number; width: number });
  }
  return primitives
    .filter((item) => item.type === Path)
    .flatMap((item) => vi.mocked(resolved<any>(item.props.path).addRect).mock.calls.map(([rect]: any[]) => rect));
}

/** Text drawn by a layer, rendering intermediate components as it goes; hidden groups are skipped. */
function drawnTexts(node: ReactNode): string[] {
  if (Array.isArray(node)) return node.flatMap(drawnTexts);
  if (!node || typeof node !== 'object' || !('props' in node)) return [];
  const element = node as ReactElement<Record<string, any>>;
  if (element.props.opacity?.value === 0) return [];
  if (element.type === NativeAnimatedSkiaText) return [element.props.text.value ?? element.props.text];
  if (typeof element.type === 'function') {
    return drawnTexts((element.type as (props: unknown) => ReactNode)(element.props));
  }
  return drawnTexts(element.props.children as ReactNode);
}

function crosshairTimeText(interval: string, viewport: { startTime: number; endTime: number }): string {
  return renderHook(() =>
    drawnTexts(
      NativeCrosshairLayerImpl({
        axisFont: matchFont({ fontSize: 11 }),
        crosshair: {
          visible: shared(true),
          x: shared(200),
          y: shared(180),
          dragOriginX: shared(200),
          dragOriginY: shared(180),
        },
        frame,
        hasContextMenu: false,
        barSlotGrid: createBarSlotGrid(interval, NOW),
        options: { crosshairColor: '#888888', backgroundColor: '#131722' } as RenderOptions,
        pricePrecision: 0.1,
        sharedViewport: sharedViewportOf(viewport),
      } as unknown as Parameters<typeof NativeCrosshairLayerImpl>[0]),
    ),
  ).result.current.at(-1)!;
}

function timeAxisTexts(interval: string, viewport: { startTime: number; endTime: number }): string[] {
  return renderHook(() => {
    const layer = NativeChartPrimitiveLayerImpl({
      axisFont: matchFont({ fontSize: 11 }),
      showSeconds: intervalToMs(interval) < MINUTE,
      frame,
      gridColor: '#222',
      pricePrecision: 0.1,
      sharedViewport: sharedViewportOf(viewport),
      showGridLines: false,
      textColor: '#fff',
    } as unknown as Parameters<typeof NativeChartPrimitiveLayerImpl>[0]) as ReactElement<{ children: ReactElement[] }>;
    return drawnTexts(layer.props.children.find((child) => child.type === NativeTimeGridLayer));
  }).result.current;
}

describe('native seconds timeframes (TEAL-847)', () => {
  it.each([
    ['1S', 'one bar', [NOW]],
    ['5S', 'sparse bars', [NOW - 3_000 * SECOND, NOW - 1_500 * SECOND, NOW]],
    ['30S', 'one bar', [NOW]],
  ])('opens and resets a %s chart with %s on 100 slots', (interval, _label, times) => {
    const { result, rerender } = renderViewport({ bars: [], interval });
    act(() => rerender({ bars: barsAt(times), interval }));
    expect(slotsIn(result.current.viewport, interval)).toBeCloseTo(100, 4);

    act(() => result.current.commitPanViewport({ ...result.current.viewport, startTime: NOW - 5 * SECOND }));
    act(() => result.current.resetNativeViewport());
    const reset = result.current.viewport;
    expect(slotsIn(reset, interval)).toBeCloseTo(100, 4);
    expect(reset.startTime).toBeLessThan(NOW);
    expect(reset.endTime).toBeGreaterThan(NOW);
  });

  it.each([
    ['1S', undefined, 0.5],
    ['30S', undefined, 0.5],
    ['1S', 0.15, 0.15],
    ['30S', 0.15, 0.15],
  ])('opens %s with a right margin of %s: newest candle %s from the right', (interval, liveEdgeRightMargin, share) => {
    for (const bars of [barsAt([NOW]), gappedBars(400, intervalToMs(interval))]) {
      const { result, rerender } = renderViewport({ bars: [], interval, liveEdgeRightMargin });
      act(() => rerender({ bars, interval, liveEdgeRightMargin }));
      const { startTime, endTime } = result.current.viewport;
      expect((endTime - NOW) / (endTime - startTime)).toBeCloseTo(share, 6);
      expect(slotsIn(result.current.viewport, interval)).toBeCloseTo(100, 4);
    }
  });

  it.each([
    ['columns', 0.6],
    ['bgcolor', 1],
  ] as const)('sizes offset %s by the interval, not by the first quiet gap', (type, share) => {
    const slotWidth = frame.contentWidth / 60;
    // The oldest gap is 9 s wide; the bars after it are a second apart.
    const bars = barsAt([NOW - 20 * SECOND, NOW - 11 * SECOND, NOW - 10 * SECOND, NOW - 9 * SECOND, NOW]);
    const rects = offsetPlotRects(type, bars, '1S', { startTime: NOW - 40 * SECOND, endTime: NOW + 20 * SECOND });
    expect(rects).toHaveLength(bars.length - 1);
    for (const rect of rects) expect(rect.width).toBeCloseTo(slotWidth * share, 6);
    const sorted = [...rects].sort((a, b) => a.x - b.x);
    for (let index = 1; index < sorted.length; index += 1) {
      expect(sorted[index]!.x).toBeGreaterThanOrEqual(sorted[index - 1]!.x + sorted[index - 1]!.width - 1e-6);
    }

    // Only the shifted bar is in view: no candle is there to take the interval from.
    const ahead = offsetPlotRects(type, bars, '1S', { startTime: NOW + 8.5 * SECOND, endTime: NOW + 9.5 * SECOND });
    expect(ahead.map((rect) => rect.width)).toEqual([expect.closeTo(frame.contentWidth * share, 6)]);

    const single = offsetPlotRects(type, barsAt([NOW]), '1S', { startTime: NOW - 40_000, endTime: NOW + 20_000 });
    expect(single.map((rect) => rect.width)).toEqual([expect.closeTo(slotWidth * share, 6)]);
  });

  it.each([
    ['one bar', [NOW]],
    ['bars with quiet seconds between them', [NOW - 9 * SECOND, NOW - 4 * SECOND, NOW]],
  ])('sizes candles, volume and histograms by the interval with %s', (_label, times) => {
    const viewport = { startTime: NOW - 40 * SECOND, endTime: NOW + 20 * SECOND };
    const { projection, visibleBars } = renderVisibleBars(barsAt(times), '1S', viewport);
    const width = (frame.contentWidth / 60) * 0.7;

    expect(visibleBars).toHaveLength(times.length);
    for (const bar of visibleBars) {
      expect(getNativeCandleWidth(bar.interval, 60 * SECOND, frame.contentWidth)).toBeCloseTo(width, 6);
      const volume = getNativeProjectedVolumeGeometry({ bar, frame, maxVolume: 10, projection, volumeHeight: 50 });
      expect(volume.bodyWidth).toBeCloseTo(width, 6);
    }
    const plot = { type: 'plot', id: 'p', title: 'P', style: 'columns', values: times.map(() => 1) } as never;
    const points = getNativeIndicatorPlotPoints({ plot, totalBarCount: times.length, visibleBars });
    expect(points.map((point) => point.interval)).toEqual(times.map(() => SECOND));
  });

  it('keeps the bar width across a switch from minutes to one live seconds bar, and back', () => {
    const minuteBars = gappedBars(300, MINUTE);
    const { result, rerender } = renderViewport({ bars: minuteBars, interval: '1' });
    act(() => result.current.commitPanViewport({ ...result.current.viewport, startTime: NOW - 40 * MINUTE }));
    const slots = slotsIn(result.current.viewport, '1');

    act(() => rerender({ bars: [], interval: '30S' }));
    act(() => rerender({ bars: barsAt([NOW]), interval: '30S' }));
    expect(slotsIn(result.current.viewport, '30S')).toBeCloseTo(slots, 4);

    act(() => rerender({ bars: [], interval: '1' }));
    act(() => rerender({ bars: [...minuteBars], interval: '1' }));
    expect(slotsIn(result.current.viewport, '1')).toBeCloseTo(slots, 4);
  });

  it('shows seconds on the time axis', () => {
    const texts = timeAxisTexts('1S', { startTime: NOW, endTime: NOW + 40 * SECOND });
    expect(texts.slice(0, 3)).toEqual(['16:40:30', '16:40:40', '16:40:50']);
  });

  it.each([
    [60, '16:40:31'],
    [3_000, '16:41:08'],
  ])('shows the snapped second in the crosshair with %i s in view', (range, text) => {
    const half = (range / 2) * SECOND;
    expect(crosshairTimeText('1S', { startTime: NOW - half, endTime: NOW + half })).toBe(text);
  });

  it('names every slot of a seconds chart, never the second before it', () => {
    const texts = Array.from({ length: 60 }, (_, second) =>
      crosshairTimeText('1S', { startTime: NOW + second * SECOND + 0.37, endTime: NOW + (second + 97) * SECOND }),
    );
    expect(new Set(texts).size).toBe(60);
  });
});

// Every expectation here also held before the seconds rules reached native.
describe('native minute and longer timeframes are unchanged by the seconds rules', () => {
  it.each(MINUTE_AND_LONGER)('%s opens, resets and sizes bars from the bars', (interval) => {
    const intervalMs = intervalToMs(interval);
    for (const bars of [barsAt([NOW]), gappedBars(40, intervalMs), gappedBars(400, intervalMs)]) {
      const calculated = TealchartRenderer.calculateViewport([...bars]);
      const { result, rerender } = renderViewport({ bars: [], interval });
      act(() => rerender({ bars, interval }));
      const opened = result.current.viewport;
      expect(opened.endTime - opened.startTime).toBeCloseTo(calculated.endTime - calculated.startTime, 0);
      act(() => result.current.resetNativeViewport());
      expect(result.current.viewport).toEqual(calculated);

      const { visibleBars } = renderVisibleBars(bars, interval, calculated);
      const gaps = bars.slice(1).map((bar, index) => bar.time - bars[index]!.time);
      const expected = Math.min(calculated.endTime - calculated.startTime, ...gaps);
      expect(new Set(visibleBars.map((bar) => bar.interval))).toEqual(new Set([expected]));
    }
  });

  it.each(MINUTE_AND_LONGER)('%s offset plots keep the width of the first gap', (interval) => {
    const intervalMs = intervalToMs(interval);
    const bars = barsAt([NOW - 5 * intervalMs, NOW - 3 * intervalMs, NOW - 2 * intervalMs, NOW - intervalMs, NOW]);
    const viewport = { startTime: NOW - 40 * intervalMs, endTime: NOW + 20 * intervalMs };
    const width = (2 * frame.contentWidth) / 60;
    for (const [type, share] of [
      ['columns', 0.6],
      ['bgcolor', 1],
    ] as const) {
      const rects = offsetPlotRects(type, bars, interval, viewport);
      expect(rects.map((rect) => rect.width)).toEqual(bars.slice(1).map(() => expect.closeTo(width * share, 6)));
    }
  });

  it('keeps minute labels on a minute chart, zoomed in under a minute per mark included', () => {
    const zoomedIn = { startTime: NOW, endTime: NOW + 2 * MINUTE };
    expect(timeAxisTexts('1', zoomedIn)).toEqual(['16:40', '16:41', '16:41', '16:42', '16:42']);
    expect(crosshairTimeText('1', zoomedIn)).toMatch(/^16:4\d$/);
    const hour = { startTime: NOW, endTime: NOW + 60 * MINUTE };
    expect(timeAxisTexts('1', hour)).toEqual(['16:45', '17:00', '17:15', '17:30']);
    expect(crosshairTimeText('1', hour)).toBe('17:11');
  });
});
