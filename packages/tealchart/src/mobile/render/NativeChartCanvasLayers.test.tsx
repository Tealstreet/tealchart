import type { ReactElement } from 'react';
import type { RenderOptions } from '../../types';
import type { NativeChartCanvasLayersProps } from './NativeChartCanvasLayers';

import { Group, matchFont } from '@shopify/react-native-skia';
import { describe, expect, it } from 'vitest';

import { createBarSlotGrid } from '../../interaction/crosshairSnap';
import { NativeCandleVolumeLayer } from './NativeCandleVolumeLayer';
import { NativeChartCanvasLayersImpl } from './NativeChartCanvasLayers';
import { EMPTY_NATIVE_TRADE_LINE_SCENE } from './nativeTradeLineScene';
import { NativeChartChromeLayer } from './NativeChartChromeLayer';
import { createNativeChartFrameFromPanes } from './nativeChartFrame';
import { NativeChartPrimitiveLayer } from './NativeChartPrimitiveLayer';
import { NativeChartTradeLinesLayer } from './NativeChartTradeLinesLayer';
import { NativeCrosshairLayer } from './NativeCrosshairLayer';
import { NativeIndicatorOutputAxisLabelLayer } from './NativeIndicatorOutputAxisLabelLayer';
import { NativeIndicatorPaneAxisLayer } from './NativeIndicatorPaneAxisLayer';
import { NativeIndicatorPlotLayer } from './NativeIndicatorPlotLayer';
import { NativeTealScriptDrawingLayer } from './NativeTealScriptDrawingLayer';
import { NativeUserDrawingLayer } from './NativeUserDrawingLayer';

function shared<T>(value: T) {
  return { value };
}

const frame = createNativeChartFrameFromPanes({
  dimensions: {
    width: 390,
    height: 480,
    margins: { bottom: 32, left: 62, right: 76, top: 36 },
  },
  panes: [{ id: 'main', type: 'main', top: 36, height: 412, yMin: 62000, yMax: 66000 }],
});

const sharedViewport = {
  startTime: shared(0),
  endTime: shared(100),
  priceMin: shared(62000),
  priceMax: shared(66000),
};

describe('NativeChartCanvasLayers', () => {
  function createLayerProps(hasDataViewport: boolean): NativeChartCanvasLayersProps {
    const axisFont = matchFont({ fontSize: 11 });
    const textFont = matchFont({ fontSize: 11 });
    const smallFont = matchFont({ fontSize: 10 });

    return {
      axisFont,
      backgroundColor: '#101418',
      bars: [],
      bracketDragState: {
        activeObjectId: shared(''),
        activeObjectType: shared(''),
        activeBracketType: shared(''),
        activePrice: shared(0),
        activeEntryPrice: shared(0),
        activeDragStartX: shared(0),
        activeDragCurrentX: shared(0),
        activeDragStartY: shared(0),
        activeDragCurrentY: shared(0),
        activePositionNotional: shared(0),
        activePositionIsLong: shared(true),
        activePartialPercent: shared(100),
        activePartialEnabled: shared(false),
        activeColor: shared(''),
      },
      crosshair: {
        visible: shared(false),
        x: shared(0),
        y: shared(0),
        dragOriginX: shared(0),
        dragOriginY: shared(0),
      },
      extraPriceLines: [],
      frame,
      gridColor: '#222831',
      hasDataViewport,
      hasContextMenu: false,
      barSlotGrid: createBarSlotGrid('1'),
      indicatorPaneInfo: {},
      indicatorPlots: [],
      indicatorTotalBarCount: 0,
      options: { upColor: '#12c48b', downColor: '#f04465' } as RenderOptions,
      plotOpacity: 1,
      orderDragState: {
        activeObjectId: shared(''),
        activePrice: shared(0),
      },
      plotPrimitiveClip: shared({
        x: frame.contentLeft,
        y: frame.mainPane.top,
        width: frame.contentWidth,
        height: frame.mainPane.height,
      }),
      raisedSeriesClip: shared({
        x: frame.contentLeft,
        y: frame.mainPane.top,
        width: frame.priceAxisLeft - frame.contentLeft,
        height: frame.mainPane.height,
      }),
      pricePrecision: 0.1,
      nowMs: shared(0),
      resolvedPriceAxisTags: shared([]),
      sharedViewport,
      smallFont,
      textColor: '#f0f3fa',
      textFont,
      tradeLabelHeight: 18,
      tradeLineScene: shared(EMPTY_NATIVE_TRADE_LINE_SCENE),
      userDrawingDraftAnchors: [],
      userDrawingRenderEntries: [],
      visibleBars: [],
      volumeHeight: 80,
    };
  }

  it('keeps native chart surfaces in deterministic back-to-front order', () => {
    const layer = NativeChartCanvasLayersImpl({
      ...createLayerProps(true),
      indicatorDrawings: [
        {
          type: 'line',
          id: 'line-1',
          barIndex: 0,
          x1: 0,
          y1: 1,
          x2: 1,
          y2: 2,
          xloc: 'bar_index',
          extend: 'none',
          color: '#fff',
          width: 1,
          style: 'solid',
        },
      ],
    }) as ReactElement;
    const children = layer.props.children as ReactElement[];
    const plotGroup = children[1] as ReactElement;

    expect(children.map((child) => child.type)).toEqual([NativeChartChromeLayer, Group]);
    expect((plotGroup.props.children as ReactElement[]).filter(Boolean).map((child) => child.type)).toEqual([
      NativeChartPrimitiveLayer,
      NativeIndicatorPaneAxisLayer,
      NativeCandleVolumeLayer,
      NativeIndicatorPlotLayer,
      NativeTealScriptDrawingLayer,
      NativeChartPrimitiveLayer,
      NativeIndicatorPaneAxisLayer,
      NativeIndicatorOutputAxisLabelLayer,
      NativeUserDrawingLayer,
      NativeChartTradeLinesLayer,
      NativeCrosshairLayer,
    ]);

    const plotChildren = (plotGroup.props.children as ReactElement[]).filter(Boolean);
    expect(plotChildren.find((child) => child.type === NativeUserDrawingLayer)?.props).toMatchObject({
      pricePrecision: 0.1,
    });
    // Both axis layers are split the same way as the main pane's: grid lines
    // under the plots, value labels over them.
    expect(plotChildren[0]?.props).toMatchObject({ showAxisLabels: false, showGridLines: true });
    expect(plotChildren[1]?.props).toMatchObject({ showAxisLabels: false, showGridLines: true });
    expect(plotChildren[3]?.props).toMatchObject({
      indicatorPaneInfo: {},
      plots: [],
      totalBarCount: 0,
      visibleBars: [],
    });
    expect(plotChildren[4]?.props).toMatchObject({ drawings: [{ id: 'line-1' }], bars: [], frame, sharedViewport });
    expect(plotChildren[5]?.props).toMatchObject({ showAxisLabels: true, showGridLines: false });
    expect(plotChildren[6]?.props).toMatchObject({ showAxisLabels: true, showGridLines: false });
    expect(plotChildren[7]?.props).toMatchObject({
      bars: [],
      indicatorPaneInfo: {},
      plots: [],
      sharedViewport,
      totalBarCount: 0,
    });
    expect(plotChildren[10]?.props).toMatchObject({ hasContextMenu: false });
  });

  it.each([
    ['1S', true],
    ['30S', true],
    ['1', false],
    ['1D', false],
  ])('asks the time axis for seconds on %s: %s', (interval, showSeconds) => {
    const layer = NativeChartCanvasLayersImpl({
      ...createLayerProps(true),
      barSlotGrid: createBarSlotGrid(interval),
    }) as ReactElement;
    const children = ((layer.props.children[1] as ReactElement).props.children as ReactElement[]).filter(Boolean);
    const labels = children.find((child) => child.type === NativeChartPrimitiveLayer && child.props.showAxisLabels);
    expect(labels?.props.showSeconds).toBe(showSeconds);
  });

  it.each([
    ['1S', 1_000],
    ['30S', 30_000],
    ['1', undefined],
    ['1D', undefined],
  ])('gives indicator plots and script drawings on %s a slot of %s ms', (interval, slotMs) => {
    const layer = NativeChartCanvasLayersImpl({
      ...createLayerProps(true),
      barSlotGrid: createBarSlotGrid(interval),
      indicatorDrawings: [{ type: 'line', id: 'line-1' } as never],
    }) as ReactElement;
    const children = ((layer.props.children[1] as ReactElement).props.children as ReactElement[]).filter(Boolean);
    const plots = children.find((child) => child.type === NativeIndicatorPlotLayer);
    expect(plots?.props.slotMs).toBe(slotMs);
    const drawings = children.find((child) => child.type === NativeTealScriptDrawingLayer);
    expect(drawings).toBeDefined();
    expect(drawings?.props.slotMs).toBe(slotMs);
  });

  it('raises one candle paint above trades while keeping volume below them at phone width', () => {
    const layer = NativeChartCanvasLayersImpl({ ...createLayerProps(true), tradeLinesInFront: false }) as ReactElement;
    const group = layer.props.children[1] as ReactElement;
    const children = (group.props.children as ReactElement[]).filter(Boolean);
    const background = children.find((child) => child.type === NativeCandleVolumeLayer)!;
    const tradeIndex = children.findIndex((child) => child.type === NativeChartTradeLinesLayer);
    const foreground = children[tradeIndex + 1];
    expect(background.props).toMatchObject({ showCandles: false, volumeHeight: 80 });
    expect(foreground.type).toBe(Group);
    // Raised candles paint only where a tap on them hits: the plot, before the price axis.
    expect(foreground.props.clip.value).toEqual({
      x: frame.contentLeft,
      y: frame.mainPane.top,
      width: frame.priceAxisLeft - frame.contentLeft,
      height: frame.mainPane.height,
    });
    expect(foreground.props.children.type).toBe(NativeCandleVolumeLayer);
    expect(foreground.props.children.props).toMatchObject({ volumeHeight: 0, frame });
    expect(foreground.props.children.props.frame).toBe(frame);
  });

  // One commit, two channels: held candles draw from the commit, so their clip is a plain rect from the
  // same frame, never the derived clip that lags it by a propagation (CodeRabbit on #1646).
  it('clips held raised candles with a plain rect from the committed frame', () => {
    const layer = NativeChartCanvasLayersImpl({
      ...createLayerProps(true),
      tradeLinesInFront: false,
      staticProjection: { frame } as never,
    }) as ReactElement;
    const group = layer.props.children[1] as ReactElement;
    const children = (group.props.children as ReactElement[]).filter(Boolean);
    const tradeIndex = children.findIndex((child) => child.type === NativeChartTradeLinesLayer);
    expect(children[tradeIndex + 1].props.clip).toEqual({
      x: frame.contentLeft,
      y: frame.mainPane.top,
      width: frame.priceAxisLeft - frame.contentLeft,
      height: frame.mainPane.height,
    });
  });

  it('applies loading opacity inside the Skia plot layer', () => {
    const layer = NativeChartCanvasLayersImpl({ ...createLayerProps(true), plotOpacity: 0.7 }) as ReactElement;
    const children = layer.props.children as ReactElement[];
    const plotGroup = children[1] as ReactElement;

    expect(plotGroup.type).toBe(Group);
    expect(plotGroup.props.opacity).toBe(0.7);
  });

  it('renders chrome only before a data viewport exists', () => {
    const layer = NativeChartCanvasLayersImpl(createLayerProps(false)) as ReactElement;

    expect((layer.props.children as ReactElement[]).filter(Boolean).map((child) => child.type)).toEqual([
      NativeChartChromeLayer,
    ]);
  });
});
