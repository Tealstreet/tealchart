import type { ReactElement, ReactNode } from 'react';
import type { SharedValue } from 'react-native-reanimated';
import type { PositionLineRenderData } from '../../types';
import type {
  NativeBracketDragInteractionState,
  NativeOrderDragInteractionState,
} from '../interaction/nativeOemsDragState';
import type { NativePriceAxisTagSource } from '../utils/priceAxisTagSources';
import type {
  NativeOrderDragZone,
  NativeTradeLineActionZone,
  NativeTradeLineGeometry,
  NativeTradeLineRow,
} from '../utils/tradeLineLayout';
import type { NativeViewportSharedValues } from './nativeSharedViewport';

import { matchFont } from '@shopify/react-native-skia';
import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { NATIVE_PRICE_AXIS_TAG_SIZING } from '../../utils/priceAxisTagSizing';
import { findNativeOrderLineContextMenuRow } from '../interaction/nativeOrderLineContextMenuGesture';
import {
  canBeginNativeChartPan,
  findNativeTradeLineActionZone,
  findNativeTradeLineRow,
} from '../interaction/nativeTradeLineHitTest';
import { useNativeSkiaSharedValueBridge } from '../interaction/useNativeSkiaSharedValueBridge';
import { getNativeTradeLineTagId } from '../utils/priceAxisTagSources';
import { createNativeChartFrameFromPanes } from './nativeChartFrame';
import { createNativeChartProjection } from './nativeProjection';
import { NativeStaticTradeLineLabelBody, NativeTradeLineLabelBody } from './NativeTradeLineLabelBody';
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

const idleOrderDrag = {
  activeObjectId: shared(''),
  activePrice: shared(0),
  active: shared(false),
  startPrice: shared(0),
  pricePerPixel: shared(0),
} as NativeOrderDragInteractionState;

const idleBracketDrag = {
  activeObjectId: shared(''),
  activeObjectType: shared(''),
  activeBracketType: shared(''),
  activePrice: shared(0),
  active: shared(false),
  startPrice: shared(0),
  pricePerPixel: shared(0),
} as unknown as NativeBracketDragInteractionState;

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
const geometries = lines.map((line) => geometryFor(line.id, line.price));
const sources: NativePriceAxisTagSource[] = lines.map((line) => ({
  sourceType: 'position',
  tagId: getNativeTradeLineTagId('position', line.id),
  objectId: line.id,
  price: line.price,
  height: NATIVE_PRICE_AXIS_TAG_SIZING.trade.height,
}));

/** A data load holds the canvas on a static projection while the shared viewport drifts. */
function renderHeldChart(heldViewport: typeof liveViewport) {
  const staticProjection = createNativeChartProjection({ frame, viewport: heldViewport });
  const sharedViewport: NativeViewportSharedValues = {
    startTime: shared(liveViewport.startTime),
    endTime: shared(liveViewport.endTime),
    priceMin: shared(liveViewport.priceMin),
    priceMax: shared(liveViewport.priceMax),
  };
  const tradeLineRows = shared<NativeTradeLineRow[]>([]);
  // The bridge SkiaTealchart wires: one layout for the drawing and for every hit test.
  const { result } = renderHook(() =>
    useNativeSkiaSharedValueBridge({
      bracketDragState: idleBracketDrag,
      frame,
      hasDataViewport: true,
      orderDragState: idleOrderDrag,
      orderDragZones: shared<NativeOrderDragZone[]>([]),
      priceAxisTagHeight: NATIVE_PRICE_AXIS_TAG_SIZING.trade.height,
      priceAxisTagSources: sources,
      sharedPriceAxisTagSources: shared<NativePriceAxisTagSource[]>([]),
      sharedViewport,
      staticProjection,
      syncNativeOemsDragStateForSnapshot: () => {},
      tradeLabelHeight: TRADE_LABEL_HEIGHT,
      tradeLineActionZones: shared<NativeTradeLineActionZone[]>([]),
      tradeLineGeometries: geometries,
      tradeLineRows,
    }),
  );
  const { staticTradeLabelLayout, tradeLabelLayout } = result.current;
  const drawnLabelCenters = lines.map((line, index) => {
    const layer = AnimatedTradeLine({
      axisFont: matchFont({ fontSize: 11 }),
      frame,
      geometry: geometries[index],
      line,
      pricePrecision: 0.1,
      resolvedPriceAxisTags: shared([]),
      tradeLabelLayout,
      sharedViewport,
      smallFont: matchFont({ fontSize: 10 }),
      staticTradeLabelLayout,
      textFont: matchFont({ fontSize: 11 }),
      tradeAxisTagHeight: NATIVE_PRICE_AXIS_TAG_SIZING.trade.height,
      tradeLabelHeight: TRADE_LABEL_HEIGHT,
    });
    const body = collectElementsByType(layer, NativeStaticTradeLineLabelBody)[0];
    return (body.props as { labelY: number }).labelY + TRADE_LABEL_HEIGHT / 2;
  });
  const tapLabelAt = (y: number) =>
    findNativeTradeLineRow({
      rows: tradeLineRows.value,
      tradeLabelLayout: tradeLabelLayout.value,
      x: 140,
      y,
      sharedViewport,
      frame,
      tradeLabelHeight: TRADE_LABEL_HEIGHT,
    })?.objectId;
  const canPanAt = (y: number) =>
    canBeginNativeChartPan({
      actionZones: [],
      orderDragZones: [],
      rows: tradeLineRows.value,
      tradeLabelLayout: tradeLabelLayout.value,
      x: 140,
      y,
      sharedViewport,
      frame,
      tradeLabelHeight: TRADE_LABEL_HEIGHT,
    });
  return {
    canPanAt,
    drawnLabelCenters,
    sharedViewport,
    staticProjection,
    tapLabelAt,
    tradeLabelLayout: tradeLabelLayout.value,
  };
}

describe('native trade labels drawn on a held static projection', () => {
  it.each([
    ['the held viewport matches the live one', liveViewport],
    ['live autoscale has moved the price range under the hold', { ...liveViewport, priceMin: 62900, priceMax: 63900 }],
  ])('draws stacked labels where a tap finds them when %s', (_case, heldViewport) => {
    const { canPanAt, drawnLabelCenters, tapLabelAt } = renderHeldChart(heldViewport);

    expect.soft(Math.abs(drawnLabelCenters[0] - drawnLabelCenters[1])).toBeGreaterThanOrEqual(TRADE_LABEL_HEIGHT);
    expect.soft(tapLabelAt(drawnLabelCenters[0])).toBe('upper');
    expect.soft(tapLabelAt(drawnLabelCenters[1])).toBe('lower');
    // A pan starting on a drawn label stays the label's.
    expect.soft(canPanAt(drawnLabelCenters[1])).toBe(false);
  });

  // The UI-thread layout catches up a frame after the hold ends. Until it does, the live
  // branch's line is already on the live scale, so the label must not sit in the held stack.
  it('keeps a live label on its line while the layout still carries the held stack', () => {
    const { sharedViewport, tradeLabelLayout } = renderHeldChart({ ...liveViewport, priceMin: 62900, priceMax: 63900 });
    const layer = AnimatedTradeLine({
      axisFont: matchFont({ fontSize: 11 }),
      frame,
      geometry: geometries[1],
      line: lines[1],
      pricePrecision: 0.1,
      resolvedPriceAxisTags: shared([]),
      tradeLabelLayout: shared(tradeLabelLayout),
      sharedViewport,
      smallFont: matchFont({ fontSize: 10 }),
      staticTradeLabelLayout: null,
      textFont: matchFont({ fontSize: 11 }),
      tradeAxisTagHeight: NATIVE_PRICE_AXIS_TAG_SIZING.trade.height,
      tradeLabelHeight: TRADE_LABEL_HEIGHT,
    });
    const body = collectElementsByType(layer, NativeTradeLineLabelBody)[0];
    const liveLineY = frame.mainPane.top + ((liveViewport.priceMax - lines[1].price) / 1000) * frame.mainPane.height;
    expect((body.props as { labelY: SharedValue<number> }).labelY.value + TRADE_LABEL_HEIGHT / 2).toBeCloseTo(
      liveLineY,
      5,
    );
  });
});

describe('native trade-line bands on a held static projection', () => {
  const heldViewport = { ...liveViewport, priceMin: 62900, priceMax: 63900 };

  // The static price-line branch draws a TP/SL line at staticProjection.priceToY.
  it('finds a TP/SL line where the held projection draws it, not on the live scale', () => {
    const { sharedViewport, staticProjection, tradeLabelLayout } = renderHeldChart(heldViewport);
    const zones: NativeTradeLineActionZone[] = [
      { objectType: 'position', objectId: 'upper', actionType: 'tp', price: 63800, x1: 62, x2: 300, lineDrag: true },
    ];
    const touch = (y: number) =>
      findNativeTradeLineActionZone({
        zones,
        rows: [],
        tradeLabelLayout,
        x: 250,
        y,
        sharedViewport,
        frame,
        tradeLabelHeight: TRADE_LABEL_HEIGHT,
      });
    const heldY = staticProjection.priceToY(63800);
    expect(touch(heldY)).toMatchObject({ objectId: 'upper', actionType: 'tp' });
    expect(touch(heldY - 0.364 * 100)).toBeNull();
  });

  it('opens an order line menu from the line the held projection draws', () => {
    const { sharedViewport, staticProjection, tradeLabelLayout } = renderHeldChart(heldViewport);
    const rows: NativeTradeLineRow[] = [
      {
        objectType: 'order',
        objectId: 'limit',
        price: 63200,
        x1: 80,
        x2: 200,
        contextMenu: true,
        contextMenuX1: 62,
        contextMenuX2: 300,
      },
    ];
    const press = (y: number) =>
      findNativeOrderLineContextMenuRow({
        controlZones: [],
        frame,
        rows,
        tradeLabelLayout,
        sharedViewport,
        tradeLabelHeight: TRADE_LABEL_HEIGHT,
        tradeLineActionZones: [],
        x: 250,
        y,
      });
    const heldY = staticProjection.priceToY(63200);
    expect(press(heldY)?.objectId).toBe('limit');
    expect(press(heldY - 0.364 * 100)).toBeNull();
  });
});
