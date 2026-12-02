import type { ReactElement, ReactNode } from 'react';
import type { SharedValue } from 'react-native-reanimated';
import type { PositionLineRenderData } from '../../types';
import type { NativeOrderDragSharedValues } from '../interaction/nativeOemsDragState';
import type { NativePriceAxisTagSource } from '../utils/priceAxisTagSources';
import type { NativeTradeLineGeometry, NativeTradeLineRow } from '../utils/tradeLineLayout';
import type { NativeViewportSharedValues } from './nativeSharedViewport';

import { matchFont } from '@shopify/react-native-skia';
import { describe, expect, it } from 'vitest';

import { NATIVE_PRICE_AXIS_TAG_SIZING } from '../../utils/priceAxisTagSizing';
import { findNativeTradeLineRow, resolveNativeTradeLabelCenters } from '../interaction/nativeTradeLineHitTest';
import { getNativeTradeLineTagId } from '../utils/priceAxisTagSources';
import { createNativeChartFrameFromPanes } from './nativeChartFrame';
import { createNativeChartProjection } from './nativeProjection';
import { NativeStaticTradeLineLabelBody } from './NativeTradeLineLabelBody';
import { AnimatedTradeLine } from './NativeTradeLineLayer';

function shared<T>(value: T): SharedValue<T> {
  return { value } as SharedValue<T>;
}

function collectElementsByType(node: ReactNode, type: unknown, found: ReactElement[] = []): ReactElement[] {
  if (node === null || node === undefined || typeof node === 'boolean') return found;
  if (Array.isArray(node)) {
    for (const child of node) collectElementsByType(child, type, found);
    return found;
  }
  if (typeof node !== 'object' || !('props' in node)) return found;
  const element = node as ReactElement<{ children?: ReactNode }>;
  if (element.type === type) found.push(element);
  return collectElementsByType(element.props.children, type, found);
}

const TRADE_LABEL_HEIGHT = 18;

const frame = createNativeChartFrameFromPanes({
  dimensions: { width: 390, height: 420, margins: { bottom: 32, left: 62, right: 76, top: 24 } },
  panes: [{ id: 'main', type: 'main', top: 24, height: 364, yMin: 63000, yMax: 64000 }],
});

const liveViewport = { startTime: 0, endTime: 100, priceMin: 63000, priceMax: 64000 };

const idleOrderDrag: NativeOrderDragSharedValues = {
  activeObjectId: shared(''),
  activePrice: shared(0),
  activeLabelText: shared(''),
  activePriceLabelText: shared(''),
};

function positionLine(id: string, price: number): PositionLineRenderData {
  return {
    id,
    positionId: id,
    price,
    quantity: '0.01',
    quantityShort: '0.01',
    text: 'Long',
    textShort: 'Long',
    lineColor: '#18aee8',
    lineStyle: 0,
    lineWidth: 1,
    lineLength: 90,
    lineLengthUnit: 'percentage',
    extendLeft: true,
    bodyBackgroundColor: '#20242a',
    bodyTextColor: '#18aee8',
    bodyBorderColor: '#18aee8',
    bodyFont: '11px sans-serif',
    quantityBackgroundColor: '#18aee8',
    quantityTextColor: '#101418',
    quantityBorderColor: '#18aee8',
    quantityFont: '11px sans-serif',
    closeable: false,
    closeButtonBackgroundColor: '#20242a',
    closeButtonIconColor: '#18aee8',
    closeButtonBorderColor: '#18aee8',
    reversible: false,
    reverseButtonBackgroundColor: '#20242a',
    reverseButtonIconColor: '#18aee8',
    reverseButtonBorderColor: '#18aee8',
    tooltip: '',
    closeTooltip: '',
    reverseTooltip: '',
    protectTooltipText: '',
    pnl: '',
    pnlShort: '',
    profitState: 'profit',
    brackets: {},
    partialEnabled: false,
    positionData: null,
  };
}

function geometryFor(id: string, price: number): NativeTradeLineGeometry {
  return {
    objectType: 'position',
    objectId: id,
    price,
    fitting: { mode: 'full', hiddenActionTypes: [], hiddenSegmentIndexes: [], truncatedSegmentIndexes: [] },
    priceLabelText: String(price),
    priceLabelTextX: 302,
    labelX: 80,
    labelWidth: 120,
    leftLineStartX: 62,
    leftLineEndX: 78,
    rightLineStartX: 202,
    rightLineEndX: 300,
    priceLabelX: 302,
    priceLabelWidth: 84,
    segments: [],
    buttons: [],
    dragZone: null,
    actionZones: [],
  };
}

// Two positions a tick apart: their labels overlap at their prices, so the trade-label
// stack pulls them apart, and each must be tappable where it is drawn.
const lines = [positionLine('upper', 63501), positionLine('lower', 63500)];
const rows: NativeTradeLineRow[] = lines.map((line) => ({
  objectType: 'position',
  objectId: line.id,
  price: line.price,
  x1: 80,
  x2: 200,
}));
const sources: NativePriceAxisTagSource[] = lines.map((line) => ({
  sourceType: 'position',
  tagId: getNativeTradeLineTagId('position', line.id),
  objectId: line.id,
  price: line.price,
  height: NATIVE_PRICE_AXIS_TAG_SIZING.trade.height,
}));

/** A data load holds the canvas on a static projection while the shared viewport drifts. */
function renderHeldChart(heldViewport: typeof liveViewport) {
  const sharedViewport: NativeViewportSharedValues = {
    startTime: shared(liveViewport.startTime),
    endTime: shared(liveViewport.endTime),
    priceMin: shared(liveViewport.priceMin),
    priceMax: shared(liveViewport.priceMax),
  };
  const staticProjection = createNativeChartProjection({ frame, viewport: heldViewport });
  // What SkiaTealchart wires today: one label stack, read by both the drawing and the taps.
  const resolvedTradeLabels = resolveNativeTradeLabelCenters({
    priceAxisTagSources: sources,
    sharedViewport,
    frame,
    orderDragState: idleOrderDrag,
    tradeLabelHeight: TRADE_LABEL_HEIGHT,
  });
  const drawnLabelCenters = lines.map((line) => {
    const layer = AnimatedTradeLine({
      axisFont: matchFont({ fontSize: 11 }),
      frame,
      geometry: geometryFor(line.id, line.price),
      line,
      pricePrecision: 0.1,
      resolvedPriceAxisTags: shared([]),
      resolvedTradeLabels: shared(resolvedTradeLabels),
      sharedViewport,
      smallFont: matchFont({ fontSize: 10 }),
      staticProjection,
      textFont: matchFont({ fontSize: 11 }),
      tradeAxisTagHeight: NATIVE_PRICE_AXIS_TAG_SIZING.trade.height,
      tradeLabelHeight: TRADE_LABEL_HEIGHT,
    });
    const body = collectElementsByType(layer, NativeStaticTradeLineLabelBody)[0];
    return (body.props as { labelY: number }).labelY + TRADE_LABEL_HEIGHT / 2;
  });
  const tapLabelAt = (y: number) =>
    findNativeTradeLineRow({
      rows,
      resolvedTradeLabels,
      x: 140,
      y,
      sharedViewport,
      frame,
      tradeLabelHeight: TRADE_LABEL_HEIGHT,
    })?.objectId;
  return { drawnLabelCenters, tapLabelAt };
}

describe('native trade labels drawn on a held static projection', () => {
  it.each([
    ['the held viewport matches the live one', liveViewport],
    ['live autoscale has moved the price range under the hold', { ...liveViewport, priceMin: 62900, priceMax: 63900 }],
  ])('draws stacked labels where a tap finds them when %s', (_case, heldViewport) => {
    const { drawnLabelCenters, tapLabelAt } = renderHeldChart(heldViewport);

    expect.soft(Math.abs(drawnLabelCenters[0] - drawnLabelCenters[1])).toBeGreaterThanOrEqual(TRADE_LABEL_HEIGHT);
    expect.soft(tapLabelAt(drawnLabelCenters[0])).toBe('upper');
    expect.soft(tapLabelAt(drawnLabelCenters[1])).toBe('lower');
  });
});
