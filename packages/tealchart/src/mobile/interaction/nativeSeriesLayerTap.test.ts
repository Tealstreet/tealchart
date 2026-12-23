import type { SharedValue } from 'react-native-reanimated';
import type { NativeViewportSharedValues } from '../render/nativeSharedViewport';
import type { NativeVisibleBar } from '../render/nativeVisibleBars';
import type { NativeTradeLineActionZone, NativeTradeLineRow } from '../utils/tradeLineLayout';
import type { NativeBracketDragInteractionState } from './nativeOemsDragState';

import { describe, expect, it, vi } from 'vitest';

import { createBarSlotGrid } from '../../interaction/crosshairSnap';
import { createNativeChartFrameFromPanes } from '../render/nativeChartFrame';
import { isNativeCandleAt } from './nativeCandleHitTest';
import { createNativeCanvasTapCallbacks } from './nativeCanvasTapCallbacks';
import { createNativeCanvasTapGesture } from './nativeTapGestures';

vi.mock('react-native-worklets', () => ({
  runOnJS: (callback: (...args: unknown[]) => unknown) => callback,
}));

function shared<T>(value: T): SharedValue<T> {
  return { value } as SharedValue<T>;
}

// Tall enough that the reset-view reveal band near the bottom stays clear of every tap here.
const frame = createNativeChartFrameFromPanes({
  dimensions: { width: 220, height: 400, margins: { top: 0, right: 50, bottom: 40, left: 20 } },
  panes: [{ id: 'main', type: 'main', top: 36, height: 104, yMin: 62_000, yMax: 64_000 }],
});
const VIEWPORT = { startTime: 1_000, endTime: 2_000, priceMin: 62_000, priceMax: 64_000 };

function sharedViewport(): NativeViewportSharedValues {
  return {
    startTime: shared(VIEWPORT.startTime),
    endTime: shared(VIEWPORT.endTime),
    priceMin: shared(VIEWPORT.priceMin),
    priceMax: shared(VIEWPORT.priceMax),
  };
}

const priceAt = (y: number) =>
  VIEWPORT.priceMax - ((y - frame.mainPane.top) / frame.mainPane.height) * (VIEWPORT.priceMax - VIEWPORT.priceMin);
const timeAt = (x: number) =>
  VIEWPORT.startTime + ((x - frame.contentLeft) / frame.contentWidth) * (VIEWPORT.endTime - VIEWPORT.startTime);

/** A 10 pt wide candle centred on `x`, its wick from `topY` to `bottomY` and its body between. */
function candle(x: number, topY: number, bottomY: number): NativeVisibleBar {
  const time = timeAt(x);
  return {
    time,
    open: priceAt(topY + 4),
    high: priceAt(topY),
    low: priceAt(bottomY),
    close: priceAt(bottomY - 4),
    volume: 1,
    interval: 100,
    sourceIndex: 0,
    x,
  };
}

const LABEL_Y = 88;
const cancelZone: NativeTradeLineActionZone = {
  objectType: 'order',
  objectId: 'o1',
  actionType: 'cancel',
  price: priceAt(LABEL_Y),
  entryPrice: priceAt(LABEL_Y),
  partialEnabled: false,
  positionNotional: 0,
  positionIsLong: true,
  color: '#00f',
  lineColor: '#00f',
  x1: 120,
  x2: 160,
};
const ON_LABEL = { x: 140, y: LABEL_Y };
const CANDLE_ALONE = candle(60, 46, 80);
const CANDLE_UNDER_LABEL = candle(ON_LABEL.x, 70, 106);
// CANDLE_ALONE's own column, below its low: nothing is drawn there.
const EMPTY = { x: 60, y: 120 };

function bracketDragState(): NativeBracketDragInteractionState {
  const values = {
    active: false,
    activeObjectId: '',
    activeObjectType: '',
    activeBracketType: '',
    activePrice: 0,
    activeEntryPrice: 0,
    activeDragStartX: 0,
    activeDragCurrentX: 0,
    activeDragStartY: 0,
    activeDragCurrentY: 0,
    activePositionNotional: 0,
    activePositionIsLong: true,
    activePartialPercent: 100,
    activePartialEnabled: false,
    activeScaleStep: 55,
    activeColor: '',
    activeLineColor: '',
    startPrice: 0,
    pricePerPixel: 0,
    touchSequence: 0,
    touchStartedAt: 0,
  };
  return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, shared(value)])) as never;
}

function chart(
  tradeLinesInFront: boolean,
  bars: NativeVisibleBar[],
  {
    actionZones = [cancelZone],
    rows = [],
  }: { actionZones?: NativeTradeLineActionZone[]; rows?: NativeTradeLineRow[] } = {},
) {
  const onTradeLayerTap = vi.fn();
  const commitTradeLineAction = vi.fn();
  const onCanvasClick = vi.fn();
  const onSelectTradeLine = vi.fn();
  const input = {
    barSlotGrid: createBarSlotGrid('1'),
    candleHitBars: shared({ bars, liveMarket: '' }),
    chartInteractionEnabled: true,
    commitTradeLineAction,
    controlZones: [],
    crosshair: { visible: shared(false), x: shared(90), y: shared(80), dragOriginX: shared(0), dragOriginY: shared(0) },
    drawingCrosshairFallbackSuppressedUntilMs: shared(0),
    drawingPlacementEnabled: false,
    drawingSelectionEnabled: false,
    frame,
    hasContextMenu: false,
    onCanvasClick,
    onResetViewReveal: vi.fn(),
    onContextMenuTap: () => {},
    onClearTradeLineSelection: () => {},
    onDrawingPlacementTap: () => {},
    onDrawingSelectionTap: () => {},
    drawingsClaimTapAt: () => false,
    onSelectTradeLine,
    onTradeLayerTap,
    orderDragZones: shared([]),
    pricePrecision: 2,
    resetViewVisible: shared(false),
    sharedViewport: sharedViewport(),
    tradeLabelHeight: 18,
    tradeLineActionZones: shared(actionZones),
    tradeLineRows: shared(rows),
    tradeLineTapTarget: shared(''),
    tradeLineTapBand: shared(''),
    tradeLineTapBandStartSequence: shared(-1),
    canvasPressSequence: shared(0),
    tradeLinesInFront,
    bracketDragState: bracketDragState(),
  } as unknown as Parameters<typeof createNativeCanvasTapCallbacks>[0];
  const gesture = createNativeCanvasTapGesture({
    ...input,
    callbacks: createNativeCanvasTapCallbacks(input),
  } as never) as any;
  const tap = ({ x, y }: { x: number; y: number }) => {
    gesture.handlers.onTouchesDown({ allTouches: [{ x, y }] });
    gesture.handlers.onEnd({ x, y }, true);
  };
  return { tap, onTradeLayerTap, commitTradeLineAction, onCanvasClick, onSelectTradeLine };
}

describe('native candle hit-test', () => {
  const at = (x: number, y: number, bars: NativeVisibleBar[] = [CANDLE_ALONE]) =>
    isNativeCandleAt({
      candles: { bars, liveMarket: '', liveTail: null },
      frame,
      sharedViewport: sharedViewport(),
      x,
      y,
    });

  it('hits the body and the wick, and nothing beside or beyond them', () => {
    expect(at(60, 63)).toBe(true);
    expect(at(60, 47)).toBe(true);
    expect(at(64, 79)).toBe(true);
    expect(at(60, 44)).toBe(false);
    expect(at(60, 82)).toBe(false);
    expect(at(67, 63)).toBe(false);
  });

  it('hits the live tail where the canvas draws it, not the committed bar', () => {
    const bars = [CANDLE_ALONE];
    const liveTail = {
      market: 'BTC\n1',
      time: CANDLE_ALONE.time,
      open: CANDLE_ALONE.open,
      high: priceAt(40),
      low: CANDLE_ALONE.low,
      close: CANDLE_ALONE.close,
      volume: 1,
    };
    const live = (y: number) =>
      isNativeCandleAt({
        candles: { bars, liveMarket: 'BTC\n1', liveTail },
        frame,
        sharedViewport: sharedViewport(),
        x: 60,
        y,
      });
    expect(at(60, 42, bars)).toBe(false);
    expect(live(42)).toBe(true);
  });
});

describe('native plot tap layering', () => {
  it.each([true, false])('rule 1: an empty-canvas tap leaves the order alone (trades in front: %s)', (inFront) => {
    const { tap, onTradeLayerTap, onCanvasClick } = chart(inFront, [CANDLE_ALONE, CANDLE_UNDER_LABEL]);
    tap(EMPTY);
    expect(onTradeLayerTap).not.toHaveBeenCalled();
    expect(onCanvasClick).toHaveBeenCalledTimes(1);
  });

  it('rule 2: a tap on a candle alone raises candles, and the candle consumes it', () => {
    const { tap, onTradeLayerTap, onCanvasClick } = chart(true, [CANDLE_ALONE]);
    tap({ x: 60, y: 63 });
    expect(onTradeLayerTap).toHaveBeenCalledWith(false);
    expect(onCanvasClick).not.toHaveBeenCalled();
  });

  it('rule 3: a tap on a label alone raises labels and is consumed, then the label acts', () => {
    const behind = chart(false, [CANDLE_ALONE]);
    behind.tap(ON_LABEL);
    expect(behind.onTradeLayerTap).toHaveBeenCalledWith(true);
    expect(behind.commitTradeLineAction).not.toHaveBeenCalled();
    expect(behind.onCanvasClick).not.toHaveBeenCalled();
    const front = chart(true, [CANDLE_ALONE]);
    front.tap(ON_LABEL);
    expect(front.commitTradeLineAction).toHaveBeenCalledWith('order', 'o1', 'cancel');
    expect(front.onTradeLayerTap).not.toHaveBeenCalled();
  });

  it('rule 4: a label drawn over a candle keeps the order and takes the tap', () => {
    const { tap, onTradeLayerTap, commitTradeLineAction, onCanvasClick } = chart(true, [CANDLE_UNDER_LABEL]);
    tap(ON_LABEL);
    expect(commitTradeLineAction).toHaveBeenCalledWith('order', 'o1', 'cancel');
    expect(onTradeLayerTap).not.toHaveBeenCalled();
    expect(onCanvasClick).not.toHaveBeenCalled();
  });

  it('rule 4: a candle drawn over a label keeps the order and takes the tap', () => {
    const { tap, onTradeLayerTap, commitTradeLineAction, onCanvasClick } = chart(false, [CANDLE_UNDER_LABEL]);
    tap(ON_LABEL);
    expect(onTradeLayerTap).not.toHaveBeenCalled();
    expect(commitTradeLineAction).not.toHaveBeenCalled();
    expect(onCanvasClick).not.toHaveBeenCalled();
  });
});

// TEAL-667: a trade line's body is drawn, not a control. A tap on it is the canvas's, exactly as
// if the line were not there; only the label and the axis tag claim a tap.
describe('a tap on a bare trade line is a canvas tap', () => {
  const lineRow = (y: number): NativeTradeLineRow => ({
    objectType: 'order',
    objectId: 'o1',
    price: priceAt(y),
    x1: 120,
    x2: 160,
    leftLineStartX: 20,
    leftLineEndX: 118,
    rightLineStartX: 162,
    rightLineEndX: 170,
  });
  const tpLineBand: NativeTradeLineActionZone = {
    ...cancelZone,
    actionType: 'tp',
    price: priceAt(110),
    dragPrice: priceAt(110),
    x1: 20,
    x2: 170,
    lineDrag: true,
  };

  it.each([true, false])('changes no order and selects nothing (trades in front: %s)', (inFront) => {
    const { tap, onTradeLayerTap, commitTradeLineAction, onCanvasClick, onSelectTradeLine } = chart(
      inFront,
      [CANDLE_UNDER_LABEL],
      { rows: [lineRow(LABEL_Y)] },
    );
    tap({ x: 40, y: LABEL_Y });
    expect(onTradeLayerTap).not.toHaveBeenCalled();
    expect(onSelectTradeLine).not.toHaveBeenCalled();
    expect(commitTradeLineAction).not.toHaveBeenCalled();
    expect(onCanvasClick).toHaveBeenCalledTimes(1);
  });

  it('raises candles where the line crosses a candle, as with no line there', () => {
    const { tap, onTradeLayerTap, onCanvasClick, onSelectTradeLine } = chart(true, [CANDLE_ALONE], {
      rows: [lineRow(63)],
    });
    tap({ x: 60, y: 63 });
    expect(onTradeLayerTap).toHaveBeenCalledWith(false);
    expect(onSelectTradeLine).not.toHaveBeenCalled();
    expect(onCanvasClick).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    'gives a tap on an editable TP/SL line band to the canvas (trades in front: %s)',
    (inFront) => {
      const { tap, onTradeLayerTap, commitTradeLineAction, onCanvasClick, onSelectTradeLine } = chart(inFront, [], {
        actionZones: [cancelZone, tpLineBand],
      });
      tap({ x: 60, y: 110 });
      expect(onTradeLayerTap).not.toHaveBeenCalled();
      expect(onSelectTradeLine).not.toHaveBeenCalled();
      expect(commitTradeLineAction).not.toHaveBeenCalled();
      expect(onCanvasClick).toHaveBeenCalledTimes(1);
    },
  );

  it('still lets the label claim its tap', () => {
    const { tap, commitTradeLineAction, onCanvasClick } = chart(true, [], { rows: [lineRow(LABEL_Y)] });
    tap(ON_LABEL);
    expect(commitTradeLineAction).toHaveBeenCalledWith('order', 'o1', 'cancel');
    expect(onCanvasClick).not.toHaveBeenCalled();
  });
});
