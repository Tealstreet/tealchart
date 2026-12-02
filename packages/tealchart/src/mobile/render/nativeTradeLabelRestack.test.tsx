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
import { findNativeTradeLineRow } from '../interaction/nativeTradeLineHitTest';
import { useNativeSkiaSharedValueBridge } from '../interaction/useNativeSkiaSharedValueBridge';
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

// TEAL-211 item 3: an order placed beside a resting one drew over it at its own price,
// unstacked, until a pan. That is the held static branch (a data load holds the canvas,
// and a pan is what releases it); since TEAL-220 the held layout is resolved on JS from the
// current sources, so the stack takes in a new order on the render that adds it. Live, the
// sources reach the shared value in a layout effect and the UI-thread layout follows.
const upper = positionLine('upper', 63501);
const lower = positionLine('lower', 63500);

function sourceFor(line: PositionLineRenderData): NativePriceAxisTagSource {
  return {
    sourceType: 'position',
    tagId: getNativeTradeLineTagId('position', line.id),
    objectId: line.id,
    price: line.price,
    height: NATIVE_PRICE_AXIS_TAG_SIZING.trade.height,
  };
}

function renderBridge(staticProjection: ReturnType<typeof createNativeChartProjection> | null) {
  const sharedViewport: NativeViewportSharedValues = {
    startTime: shared(liveViewport.startTime),
    endTime: shared(liveViewport.endTime),
    priceMin: shared(liveViewport.priceMin),
    priceMax: shared(liveViewport.priceMax),
  };
  const tradeLineRows = shared<NativeTradeLineRow[]>([]);
  const sharedPriceAxisTagSources = shared<NativePriceAxisTagSource[]>([]);
  const hook = renderHook(
    ({ lines }: { lines: PositionLineRenderData[] }) =>
      useNativeSkiaSharedValueBridge({
        bracketDragState: idleBracketDrag,
        frame,
        hasDataViewport: true,
        orderDragState: idleOrderDrag,
        orderDragZones: shared<NativeOrderDragZone[]>([]),
        priceAxisTagHeight: NATIVE_PRICE_AXIS_TAG_SIZING.trade.height,
        priceAxisTagSources: lines.map(sourceFor),
        sharedPriceAxisTagSources,
        sharedViewport,
        staticProjection,
        syncNativeOemsDragStateForSnapshot: () => {},
        tradeLabelHeight: TRADE_LABEL_HEIGHT,
        tradeLineActionZones: shared<NativeTradeLineActionZone[]>([]),
        tradeLineGeometries: lines.map((line) => geometryFor(line.id, line.price)),
        tradeLineRows,
      }),
    { initialProps: { lines: [upper] } },
  );
  const tapLabelAt = (y: number) =>
    findNativeTradeLineRow({
      rows: tradeLineRows.value,
      tradeLabelLayout: hook.result.current.tradeLabelLayout.value,
      x: 140,
      y,
      sharedViewport,
      frame,
      tradeLabelHeight: TRADE_LABEL_HEIGHT,
    })?.objectId;
  return { hook, sharedViewport, tapLabelAt };
}

function centerOf(layout: { labels: { id: string; centerY: number }[] }, line: PositionLineRenderData) {
  return layout.labels.find((label) => label.id === getNativeTradeLineTagId('position', line.id))?.centerY;
}

describe('a trade label added beside a resting one', () => {
  it('stacks on the render that adds it while a data load holds the canvas', () => {
    const staticProjection = createNativeChartProjection({ frame, viewport: liveViewport });
    const { hook, sharedViewport, tapLabelAt } = renderBridge(staticProjection);
    hook.rerender({ lines: [upper, lower] });
    const { staticTradeLabelLayout, tradeLabelLayout } = hook.result.current;

    const drawnCenters = [upper, lower].map((line) => {
      const layer = AnimatedTradeLine({
        axisFont: matchFont({ fontSize: 11 }),
        frame,
        geometry: geometryFor(line.id, line.price),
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

    expect(drawnCenters[1] - drawnCenters[0]).toBeGreaterThanOrEqual(TRADE_LABEL_HEIGHT);
    expect(tapLabelAt(drawnCenters[0])).toBe('upper');
    expect(tapLabelAt(drawnCenters[1])).toBe('lower');
  });

  it('stacks once the live sources carry it', () => {
    const { hook } = renderBridge(null);
    expect(centerOf(hook.result.current.tradeLabelLayout.value, lower)).toBeUndefined();
    hook.rerender({ lines: [upper, lower] });
    const layout = hook.result.current.tradeLabelLayout.value;
    expect(centerOf(layout, lower)! - centerOf(layout, upper)!).toBeGreaterThanOrEqual(TRADE_LABEL_HEIGHT);
  });
});
