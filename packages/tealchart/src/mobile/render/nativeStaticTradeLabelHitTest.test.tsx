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
import { describe, expect, it, vi } from 'vitest';

import { createBarSlotGrid } from '../../interaction/crosshairSnap';
import { NATIVE_PRICE_AXIS_TAG_SIZING } from '../../utils/priceAxisTagSizing';
import { createNativeBracketDragGesture, createNativeOrderDragGesture } from '../interaction/nativeOemsDragGestures';
import {
  createNativeOrderLineContextMenuGesture,
  createNativeOrderLineMenuDoubleTapGesture,
  findNativeOrderLineContextMenuRow,
} from '../interaction/nativeOrderLineContextMenuGesture';
import { createNativeCanvasTapGesture } from '../interaction/nativeTapGestures';
import {
  canBeginNativeChartPan,
  findNativeTradeLineActionZone,
  findNativeTradeLineRow,
} from '../interaction/nativeTradeLineHitTest';
import { useNativeSkiaSharedValueBridge } from '../interaction/useNativeSkiaSharedValueBridge';
import { getNativeTradeLineTagId } from '../utils/priceAxisTagSources';
import { createNativeChartFrameFromPanes } from './nativeChartFrame';
import { NativePriceAxisTagBox } from './NativePriceAxisTag';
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

// Two positions a label apart, each drawn on its own line (TEAL-272); each must be tappable
// where it is drawn, on the held scale.
const lines = [positionLine('upper', 63560), positionLine('lower', 63500)];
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
  ])('draws labels on their held lines, where a tap finds them, when %s', (_case, heldViewport) => {
    const { canPanAt, drawnLabelCenters, staticProjection, tapLabelAt } = renderHeldChart(heldViewport);

    expect.soft(drawnLabelCenters[0]).toBeCloseTo(staticProjection.priceToY(lines[0].price), 5);
    expect.soft(drawnLabelCenters[1]).toBeCloseTo(staticProjection.priceToY(lines[1].price), 5);
    expect.soft(tapLabelAt(drawnLabelCenters[0])).toBe('upper');
    expect.soft(tapLabelAt(drawnLabelCenters[1])).toBe('lower');
    // A pan starting on a drawn label stays the label's.
    expect.soft(canPanAt(drawnLabelCenters[1])).toBe(false);
  });

  // The UI-thread layout catches up a frame after the hold ends. Until it does, the live
  // branch's line is already on the live scale, and its label must be drawn on it.
  it('keeps a live label on its line while the layout still carries the held scale', () => {
    const { sharedViewport } = renderHeldChart({ ...liveViewport, priceMin: 62900, priceMax: 63900 });
    const layer = AnimatedTradeLine({
      axisFont: matchFont({ fontSize: 11 }),
      frame,
      geometry: geometries[1],
      line: lines[1],
      pricePrecision: 0.1,
      resolvedPriceAxisTags: shared([]),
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

// Codex review of #1601 at 9904a634: the held branch drew every axis tag on its line, so two
// orders at the same price shared one tag spot and the covered one could not be selected for
// the whole data-load hold. The held tag stack de-overlaps them, drawn and hit alike.
describe('an order covered at the same price on a held static projection', () => {
  it('is reached from its own held axis tag, drawn and hit at the same place', () => {
    const sameLines = [positionLine('covered', 63500), positionLine('top', 63500)];
    const sameGeometries = sameLines.map((line) => geometryFor(line.id, line.price));
    const sameSources: NativePriceAxisTagSource[] = sameLines.map((line) => ({
      sourceType: 'position',
      tagId: getNativeTradeLineTagId('position', line.id),
      objectId: line.id,
      price: line.price,
      height: NATIVE_PRICE_AXIS_TAG_SIZING.trade.height,
    }));
    const sharedViewport: NativeViewportSharedValues = {
      startTime: shared(liveViewport.startTime),
      endTime: shared(liveViewport.endTime),
      priceMin: shared(liveViewport.priceMin),
      priceMax: shared(liveViewport.priceMax),
    };
    const tradeLineRows = shared<NativeTradeLineRow[]>([]);
    const { result } = renderHook(() =>
      useNativeSkiaSharedValueBridge({
        bracketDragState: idleBracketDrag,
        frame,
        hasDataViewport: true,
        orderDragState: idleOrderDrag,
        orderDragZones: shared<NativeOrderDragZone[]>([]),
        priceAxisTagHeight: NATIVE_PRICE_AXIS_TAG_SIZING.trade.height,
        priceAxisTagSources: sameSources,
        sharedPriceAxisTagSources: shared<NativePriceAxisTagSource[]>([]),
        sharedViewport,
        staticProjection: createNativeChartProjection({ frame, viewport: liveViewport }),
        syncNativeOemsDragStateForSnapshot: () => {},
        tradeLineActionZones: shared<NativeTradeLineActionZone[]>([]),
        tradeLineGeometries: sameGeometries,
        tradeLineRows,
      }),
    );
    const { staticTradeLabelLayout, tradeLabelLayout } = result.current;
    const drawnTagCentre = (index: number) => {
      const layer = AnimatedTradeLine({
        axisFont: matchFont({ fontSize: 11 }),
        frame,
        geometry: sameGeometries[index],
        line: sameLines[index],
        pricePrecision: 0.1,
        resolvedPriceAxisTags: shared([]),
        sharedViewport,
        smallFont: matchFont({ fontSize: 10 }),
        staticTradeLabelLayout,
        textFont: matchFont({ fontSize: 11 }),
        tradeAxisTagHeight: NATIVE_PRICE_AXIS_TAG_SIZING.trade.height,
        tradeLabelHeight: TRADE_LABEL_HEIGHT,
      });
      const box = collectElementsByType(layer, NativePriceAxisTagBox)[0];
      return (box.props as { y: number }).y + NATIVE_PRICE_AXIS_TAG_SIZING.trade.height / 2;
    };
    const coveredTag = drawnTagCentre(0);
    const topTag = drawnTagCentre(1);
    expect(Math.abs(coveredTag - topTag)).toBeGreaterThanOrEqual(NATIVE_PRICE_AXIS_TAG_SIZING.trade.height);

    const tapAt = (y: number) =>
      findNativeTradeLineRow({
        rows: tradeLineRows.value,
        tradeLabelLayout: tradeLabelLayout.value,
        x: sameGeometries[0].priceLabelX + 10,
        y,
        sharedViewport,
        frame,
        tradeLabelHeight: TRADE_LABEL_HEIGHT,
      });
    expect(tapAt(coveredTag)).toMatchObject({ objectId: 'covered', axisTag: true });
    expect(tapAt(topTag)).toMatchObject({ objectId: 'top', axisTag: true });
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

function freshOrderDrag(): NativeOrderDragInteractionState {
  return {
    touchArmed: shared(false),
    touchObjectId: shared(''),
    touchSequence: shared(0),
    touchStartedAt: shared(0),
    active: shared(false),
    activeObjectId: shared(''),
    activePrice: shared(0),
    startPrice: shared(0),
    pricePerPixel: shared(0),
  };
}

function freshBracketDrag(): NativeBracketDragInteractionState {
  return {
    active: shared(false),
    activeObjectId: shared(''),
    activeObjectType: shared<'order' | 'position' | ''>(''),
    activeBracketType: shared<'tp' | 'sl' | ''>(''),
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
    activeLadderDirection: shared(1),
    activeColor: shared(''),
    activeLineColor: shared(''),
    startPrice: shared(0),
    pricePerPixel: shared(0),
    touchSequence: shared(0),
    touchStartedAt: shared(0),
  };
}

describe('a destructive touch while the held/live switch is mid-transition', () => {
  // Two order labels a label apart, and a held scale shifted by their pitch, so the label
  // drawn under the finger sits exactly where the OTHER layout draws its neighbour. Until the gesture-side layout catches up, a cancel there would cancel the
  // order underneath (TEAL-220, the lead's ruling on Codex's P2).
  const orders = [positionLine('upper', 63560), positionLine('lower', 63500)];
  const cancelZone = (id: string, price: number): NativeTradeLineActionZone => ({
    objectType: 'order',
    objectId: id,
    actionType: 'cancel',
    price,
    entryPrice: price,
    partialEnabled: false,
    positionNotional: 0,
    positionIsLong: true,
    color: '#18aee8',
    lineColor: '#18aee8',
    x1: 180,
    x2: 200,
  });
  const orderGeometries: NativeTradeLineGeometry[] = orders.map((line) => ({
    ...geometryFor(line.id, line.price),
    objectType: 'order',
    dragZone: { objectId: line.id, price: line.price, x1: 80, x2: 180 },
    actionZones: [cancelZone(line.id, line.price)],
    contextMenu: true,
  }));
  const orderSources: NativePriceAxisTagSource[] = orders.map((line) => ({
    sourceType: 'order',
    tagId: getNativeTradeLineTagId('order', line.id),
    objectId: line.id,
    price: line.price,
    height: NATIVE_PRICE_AXIS_TAG_SIZING.trade.height,
  }));
  // The two lines' pitch, in price: the held scale moves by this much.
  const labelShift = orders[0].price - orders[1].price;

  function renderSwitch(from: typeof liveViewport | null, to: typeof liveViewport | null) {
    const sharedViewport: NativeViewportSharedValues = {
      startTime: shared(liveViewport.startTime),
      endTime: shared(liveViewport.endTime),
      priceMin: shared(liveViewport.priceMin),
      priceMax: shared(liveViewport.priceMax),
    };
    const zones = {
      orderDragZones: shared<NativeOrderDragZone[]>([]),
      tradeLineActionZones: shared<NativeTradeLineActionZone[]>([]),
      tradeLineRows: shared<NativeTradeLineRow[]>([]),
    };
    const props = (held: typeof liveViewport | null) => ({
      bracketDragState: idleBracketDrag,
      frame,
      hasDataViewport: true,
      orderDragState: idleOrderDrag,
      priceAxisTagHeight: NATIVE_PRICE_AXIS_TAG_SIZING.trade.height,
      priceAxisTagSources: orderSources,
      sharedPriceAxisTagSources: shared<NativePriceAxisTagSource[]>([]),
      sharedViewport,
      staticProjection: held ? createNativeChartProjection({ frame, viewport: held }) : null,
      syncNativeOemsDragStateForSnapshot: () => {},
      tradeLineGeometries: orderGeometries,
      ...zones,
    });
    const { result, rerender } = renderHook(
      (held: typeof liveViewport | null) => useNativeSkiaSharedValueBridge(props(held)),
      {
        initialProps: from,
      },
    );
    // The reanimated mock binds a derived value to the render that made it, so this is the
    // gesture-side layout before its mapper restarts: still the one from before the switch.
    const staleLayout = result.current.tradeLabelLayout;
    rerender(to);
    const drawn = result.current;
    // Where the canvas now draws the upper label.
    const layer = AnimatedTradeLine({
      axisFont: matchFont({ fontSize: 11 }),
      frame,
      geometry: orderGeometries[0],
      line: orders[0],
      pricePrecision: 0.1,
      resolvedPriceAxisTags: shared([]),
      sharedViewport,
      smallFont: matchFont({ fontSize: 10 }),
      staticTradeLabelLayout: drawn.staticTradeLabelLayout,
      textFont: matchFont({ fontSize: 11 }),
      tradeAxisTagHeight: NATIVE_PRICE_AXIS_TAG_SIZING.trade.height,
      tradeLabelHeight: TRADE_LABEL_HEIGHT,
    });
    const body =
      collectElementsByType(layer, NativeStaticTradeLineLabelBody)[0] ??
      collectElementsByType(layer, NativeTradeLineLabelBody)[0];
    const labelY = (body.props as { labelY: number | { value: number } }).labelY;
    const upperY = (typeof labelY === 'number' ? labelY : labelY.value) + TRADE_LABEL_HEIGHT / 2;
    const gestureInput = {
      frame,
      sharedViewport,
      tradeLabelHeight: TRADE_LABEL_HEIGHT,
      tradeLabelLayout: staleLayout,
      drawnTradeLabelLayoutRevision: (drawn as { drawnTradeLabelLayoutRevision?: unknown })
        .drawnTradeLabelLayoutRevision,
      ...zones,
    };
    return { gestureInput, staleLayout, upperY };
  }

  function touchUpperCancel(gestureInput: ReturnType<typeof renderSwitch>['gestureInput'], upperY: number) {
    const commitTradeLineAction = vi.fn();
    const tap = createNativeCanvasTapGesture({
      ...gestureInput,
      barSlotGrid: createBarSlotGrid('1'),
      chartInteractionEnabled: true,
      commitTradeLineAction,
      controlZones: [],
      crosshair: { visible: shared(false), x: shared(0), y: shared(0), dragOriginX: shared(0), dragOriginY: shared(0) },
      drawingCrosshairFallbackSuppressedUntilMs: shared(0),
      drawingPlacementEnabled: false,
      drawingSelectionEnabled: false,
      hasContextMenu: false,
      onCanvasClick: () => {},
      onContextMenuTap: () => {},
      onClearTradeLineSelection: () => {},
      onDrawingPlacementTap: () => {},
      onDrawingSelectionTap: () => {},
      onSelectTradeLine: () => {},
      pricePrecision: 0.1,
      tradeLineTapTarget: shared(''),
      bracketDragState: freshBracketDrag(),
    } as never) as unknown as { handlers: Record<string, (...args: unknown[]) => void> };
    tap.handlers.onTouchesDown({ changedTouches: [{ x: 190, y: upperY }], allTouches: [{ x: 190, y: upperY }] });
    tap.handlers.onEnd({ x: 190, y: upperY }, true);

    const beginOrderMove = vi.fn();
    const orderDrag = createNativeOrderDragGesture({
      ...gestureInput,
      beginOrderMove,
      commitOrderMove: vi.fn(),
      orderDragState: freshOrderDrag(),
    } as never) as unknown as {
      handlers: Record<string, (...args: unknown[]) => void>;
    };
    const stateManager = {
      failed: false,
      fail() {
        this.failed = true;
      },
    };
    orderDrag.handlers.onTouchesDown(
      { changedTouches: [{ x: 120, y: upperY }], allTouches: [{ x: 120, y: upperY }] },
      stateManager,
    );
    orderDrag.handlers.onStart({ x: 120, y: upperY });

    const beginBracketMove = vi.fn();
    const bracketDrag = createNativeBracketDragGesture({
      ...gestureInput,
      beginBracketMove,
      bracketDragInteractionState: freshBracketDrag(),
      clearNativeBracketDrag: vi.fn(),
      commitBracketMove: vi.fn(),
      tradeLineActionZones: shared([{ ...cancelZone('lower', 63500), actionType: 'tp' as const }]),
    } as never) as unknown as { handlers: Record<string, (...args: unknown[]) => void> };
    bracketDrag.handlers.onTouchesDown(
      { changedTouches: [{ x: 190, y: upperY }], allTouches: [{ x: 190, y: upperY }] },
      { fail() {} },
    );
    bracketDrag.handlers.onBegin({ x: 190, y: upperY });

    return {
      cancelled: commitTradeLineAction.mock.calls,
      orderMoves: beginOrderMove.mock.calls,
      bracketMoves: beginBracketMove.mock.calls,
    };
  }

  // An order's menu binds its actions to the order it opened on, so opening the neighbour's
  // is as wrong as cancelling it.
  function openUpperMenu(gestureInput: ReturnType<typeof renderSwitch>['gestureInput'], upperY: number) {
    const opened: string[] = [];
    const onOpen = (objectId: string) => opened.push(objectId);
    const touch = { changedTouches: [{ x: 120, y: upperY }], allTouches: [{ x: 120, y: upperY }] };
    const longPress = createNativeOrderLineContextMenuGesture({
      ...gestureInput,
      menuTouchObjectId: shared(''),
      menuTouchStartY: shared(0),
      onOpen,
      orderDragState: freshOrderDrag(),
    } as never) as unknown as { handlers: Record<string, (...args: unknown[]) => void> };
    longPress.handlers.onTouchesDown(touch, { fail() {} });
    longPress.handlers.onStart({ x: 120, y: upperY });

    const doubleTap = createNativeOrderLineMenuDoubleTapGesture({
      ...gestureInput,
      doubleTapObjectId: shared(''),
      doubleTapStartX: shared(0),
      doubleTapStartY: shared(0),
      menuTapClaim: shared(''),
      onOpen,
      orderDragState: freshOrderDrag(),
    } as never) as unknown as { handlers: Record<string, (...args: unknown[]) => void> };
    doubleTap.handlers.onTouchesDown(touch, { fail() {} });
    doubleTap.handlers.onTouchesDown(touch, { fail() {} });
    doubleTap.handlers.onEnd({ x: 120, y: upperY }, true);
    return opened;
  }

  it.each([
    [
      'a hold starts',
      null,
      { ...liveViewport, priceMin: liveViewport.priceMin + labelShift, priceMax: liveViewport.priceMax + labelShift },
    ],
    [
      'a hold ends',
      { ...liveViewport, priceMin: liveViewport.priceMin - labelShift, priceMax: liveViewport.priceMax - labelShift },
      null,
    ],
  ])('opens no order menu from a long-press or double-tap on the drawn label in the frame %s', (_case, from, to) => {
    const { gestureInput, upperY } = renderSwitch(from, to);
    expect(openUpperMenu(gestureInput, upperY)).toEqual([]);
  });

  it.each([
    [
      'a hold starts',
      null,
      { ...liveViewport, priceMin: liveViewport.priceMin + labelShift, priceMax: liveViewport.priceMax + labelShift },
    ],
    [
      'a hold ends',
      { ...liveViewport, priceMin: liveViewport.priceMin - labelShift, priceMax: liveViewport.priceMax - labelShift },
      null,
    ],
  ])('refuses a cancel, an order drag and a TP/SL drag on the drawn label in the frame %s', (_case, from, to) => {
    const { gestureInput, staleLayout, upperY } = renderSwitch(from, to);
    // The precondition that makes this dangerous: the stale layout puts the LOWER label's
    // cancel under the finger that is on the drawn upper label.
    expect(
      findNativeTradeLineActionZone({
        ...gestureInput,
        zones: gestureInput.tradeLineActionZones.value,
        rows: gestureInput.tradeLineRows.value,
        tradeLabelLayout: staleLayout.value,
        x: 190,
        y: upperY,
      }),
    ).toMatchObject({ objectId: 'lower', actionType: 'cancel' });

    const { cancelled, orderMoves, bracketMoves } = touchUpperCancel(gestureInput, upperY);
    expect.soft(cancelled).toEqual([]);
    expect.soft(orderMoves).toEqual([]);
    expect.soft(bracketMoves).toEqual([]);
  });
});
