import type { ReactNode } from 'react';
import type { SkiaRedrawHarness } from '../../test/skiaRedrawHarness';
import type { OrderLineRenderData } from '../../types';

import { createElement, useLayoutEffect, useMemo, useState } from 'react';

import { act, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createSkiaRedrawHarness } from '../../test/skiaRedrawHarness';
import { createNativePriceAxisLane } from '../utils/nativePriceAxisLane';
import { buildNativeTradeLineGeometries } from '../utils/tradeLineLayout';
import { createNativeChartFrameFromPanes } from './nativeChartFrame';
import { buildNativeTradeLineScene } from './nativeTradeLineScene';

const active = vi.hoisted(() => ({ harness: null as SkiaRedrawHarness | null }));

vi.mock('@shopify/react-native-skia', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('@shopify/react-native-skia');
  const { createSkiaHostComponents } = await import('../../test/skiaRedrawHarness');
  const { createElement: create } = await import('react');
  return {
    ...actual,
    ...createSkiaHostComponents(create),
    Canvas: (canvasProps: { children: ReactNode }) => active.harness!.Canvas(canvasProps),
  };
});
vi.mock('react-native-reanimated', async () => {
  const actual = await vi.importActual<Record<string, unknown>>('react-native-reanimated');
  const { createCountingReanimated } = await import('../../test/skiaRedrawHarness');
  const { useDerivedValue, useSharedValue } = createCountingReanimated();
  return { ...actual, useDerivedValue, useSharedValue };
});

const { createCountingReanimated } = await import('../../test/skiaRedrawHarness');
const { makeShared, useSharedValue } = createCountingReanimated();
const { matchFont } = await import('@shopify/react-native-skia');
const { NativeChartCanvas } = await import('./NativeChartCanvasLayers');
const { createBarSlotGrid } = await import('../../interaction/crosshairSnap');

const frame = createNativeChartFrameFromPanes({
  dimensions: { width: 390, height: 640, margins: { bottom: 32, left: 8, right: 76, top: 24 } },
  panes: [{ id: 'main', type: 'main', top: 24, height: 584, yMin: 60_000, yMax: 70_000 }],
});
const font = matchFont({ fontSize: 11 });
const measureText = (text: string) => text.length * 7;

function orderLine(index: number, price: number): OrderLineRenderData {
  return {
    id: `order_${index}`,
    price,
    quantity: '0.0034',
    quantityShort: '0.0034',
    text: index % 2 === 0 ? 'Buy Limit' : 'Sell Limit',
    textShort: index % 2 === 0 ? 'Buy' : 'Sell',
    lineColor: index % 2 === 0 ? '#18aee8' : '#e8505b',
    lineStyle: 2,
    lineWidth: 1,
    lineLength: 0,
    lineLengthUnit: 'percentage',
    extendLeft: false,
    editable: true,
    cancellable: true,
    cancelAsSubmit: false,
    bodyBackgroundColor: '#20242a',
    bodyTextColor: '#18aee8',
    bodyBorderColor: '#18aee8',
    bodyFont: '11px Arial',
    quantityBackgroundColor: '#18aee8',
    quantityTextColor: '#101418',
    quantityBorderColor: '#18aee8',
    quantityFont: '11px Arial',
    cancelButtonBackgroundColor: '#20242a',
    cancelButtonIconColor: '#18aee8',
    cancelButtonBorderColor: '#18aee8',
    tooltip: '',
    cancelTooltip: '',
    modifyTooltip: '',
    brackets: { takeProfit: price + 500, stopLoss: price - 500 },
    partialEnabled: false,
    callbacks: { onMove: () => undefined },
  };
}

function restingBook(count: number): OrderLineRenderData[] {
  return Array.from({ length: count }, (_, index) => orderLine(index, 60_500 + index * 220));
}

const sharedViewport = {
  startTime: makeShared(() => 0),
  endTime: makeShared(() => 100),
  priceMin: makeShared(() => 60_000),
  priceMax: makeShared(() => 70_000),
};
const props = {
  axisFont: font,
  backgroundColor: '#101418',
  bars: [],
  barSlotGrid: createBarSlotGrid('1'),
  crosshair: {
    visible: makeShared(() => false),
    x: makeShared(() => 0),
    y: makeShared(() => 0),
    dragOriginX: makeShared(() => 0),
    dragOriginY: makeShared(() => 0),
  },
  gridColor: '#222831',
  hasContextMenu: false,
  hasDataViewport: true,
  indicatorPaneInfo: {},
  indicatorPlots: [],
  indicatorTotalBarCount: 0,
  options: { downColor: '#ef5350', upColor: '#26a69a', textColor: '#d1d4dc', gridColor: '#222831' },
  plotOpacity: 1,
  plotPrimitiveClip: makeShared(() => ({ x: 0, y: 0, width: 0, height: 0 })),
  textColor: '#d1d4dc',
  userDrawingDraftAnchors: [],
  userDrawingRenderEntries: [],
  visibleBars: [],
  volumeHeight: 80,
  bracketDragState: {
    activeObjectId: makeShared(() => ''),
    activeObjectType: makeShared(() => ''),
    activeBracketType: makeShared(() => ''),
    activePrice: makeShared(() => 0),
    activeEntryPrice: makeShared(() => 0),
    activeDragStartX: makeShared(() => 0),
    activeDragStartY: makeShared(() => 0),
    activeDragCurrentY: makeShared(() => 0),
    activeDragCurrentX: makeShared(() => 0),
    activePositionNotional: makeShared(() => 0),
    activePositionIsLong: makeShared(() => true),
    activePartialPercent: makeShared(() => 100),
    activePartialEnabled: makeShared(() => false),
    activeLadderDirection: makeShared(() => 1),
    activeColor: makeShared(() => ''),
    activeLineColor: makeShared(() => ''),
  },
  extraPriceLines: [],
  getOrderObjectId: (line: OrderLineRenderData) => line.id,
  getPositionObjectId: (line: { id: string }) => line.id,
  orderDragState: { activeObjectId: makeShared(() => ''), activePrice: makeShared(() => 0) },
  pricePrecision: 1,
  nowMs: makeShared(() => 0),
  resolvedPriceAxisTags: makeShared(() => []),
  tradeLabelLayout: makeShared(() => ({ labels: [], staticPriceScale: null })),
  sharedViewport,
  smallFont: font,
  textFont: font,
  tradeLabelHeight: 18,
};

/**
 * The canvas owner, wired as `SkiaTealchart` wires it: a line change re-renders the
 * owner, rebuilds geometry and scene, and writes the scene's shared value.
 */
function mountOwner(initial: OrderLineRenderData[]) {
  let setLines: (lines: OrderLineRenderData[]) => void = () => undefined;
  let setVolumeHeight: (height: number) => void = () => undefined;
  function Owner() {
    const [lines, set] = useState(initial);
    const [volumeHeight, setVolume] = useState(80);
    setLines = set;
    setVolumeHeight = setVolume;
    const tradeLineGeometries = useMemo(
      () =>
        buildNativeTradeLineGeometries(lines, [], {
          dimensions: frame.dimensions,
          priceLabelLane: createNativePriceAxisLane(frame),
          pricePrecision: 1,
          textWidth: measureText,
          smallTextWidth: measureText,
          positiveColor: '#26a69a',
          negativeColor: '#ef5350',
        }),
      [lines],
    );
    const scene = useMemo(
      () =>
        buildNativeTradeLineScene({
          geometries: tradeLineGeometries,
          getOrderObjectId: (line) => line.id,
          getPositionObjectId: (line) => line.id,
          orderLines: lines,
          positionLines: [],
          priceCharacterWidth: 7,
          tradeLabelHeight: 18,
        }),
      [lines, tradeLineGeometries],
    );
    const tradeLineScene = useSharedValue(scene);
    useLayoutEffect(() => {
      tradeLineScene.value = scene;
    }, [scene, tradeLineScene]);
    return createElement(NativeChartCanvas as never, {
      ...props,
      canvasRef,
      frame,
      style: canvasStyle,
      tradeLineScene,
      volumeHeight,
    });
  }
  render(createElement(Owner));
  return {
    setLines: (lines: OrderLineRenderData[]) => setLines(lines),
    setVolumeHeight: (height: number) => setVolumeHeight(height),
  };
}

const canvasRef = { current: null };
const canvasStyle = { flex: 1 };

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function measureBook(restingLines: number) {
  const harness = await createSkiaRedrawHarness();
  active.harness = harness;
  const book = restingBook(restingLines + 1);
  const owner = mountOwner(book);
  await settle();

  harness.reset();
  const started = performance.now();
  act(() => owner.setLines(book.map((line, index) => (index === 0 ? { ...line, price: line.price + 10 } : line))));
  await settle();
  const lineChange = { ...harness.stats, jsMs: performance.now() - started };

  // Anything else that does re-record the canvas - a new bar, a layout change.
  harness.reset();
  act(() => owner.setVolumeHeight(60));
  await settle();
  const fullRecord = { ...harness.stats };

  await harness.unmount();
  active.harness = null;
  return { restingLines, lineChange, fullRecord };
}

describe('an order-line change on the native chart canvas (TEAL-279)', () => {
  afterEach(() => vi.clearAllMocks());

  it('re-records nothing, and a full re-record no longer reads every line, at 0/10/20/40 resting lines', async () => {
    const rows = [];
    for (const resting of [0, 10, 20, 40]) rows.push(await measureBook(resting));
    if (process.env.TEAL_279_BENCH) process.stdout.write(`${JSON.stringify(rows)}\n`);

    for (const row of rows) {
      expect(row.lineChange).toMatchObject({ redraws: 0, sharedValueReads: 0, commands: 0 });
      expect(row.fullRecord.redraws).toBeGreaterThan(0);
    }
    // The lines are one picture: a re-record reads the same shared values at any book size.
    expect(new Set(rows.map((row) => row.fullRecord.sharedValueReads)).size).toBe(1);
  });
});
