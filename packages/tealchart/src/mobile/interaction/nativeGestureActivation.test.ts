import type { SharedValue } from 'react-native-reanimated';
import type { Viewport } from '../../types';
import type { NativeViewportSharedValues } from '../render/nativeSharedViewport';
import type {
  NativeOrderDragZone,
  NativeTradeLineActionZone,
  NativeTradeLineObjectType,
  NativeTradeLineRow,
} from '../utils/tradeLineLayout';
import type {
  NativeBracketDragInteractionState,
  NativeOrderDragInteractionState,
  NativeTradeLineBracketType,
} from './nativeOemsDragState';
import type {
  NativePriceAutoScaleSharedValues,
  NativeViewportGestureMetrics,
  NativeViewportGestureOwnerState,
} from './nativeViewportGestureState';

import { createCanvas } from '@napi-rs/canvas';
import { describe, expect, it, vi } from 'vitest';

import { TealchartRenderer } from '../../TealchartRenderer';
import { computePaneGeometry } from '../../layout/chartGeometry';
import { PaneManager } from '../../rendering/PaneManager';
import { IDLE_PANE_MAXIMIZE_STATE, togglePaneMaximize } from '../../utils/paneMaximize';
import { resolveNativeIndicatorPaneAxisSlots } from '../render/NativeIndicatorPaneAxisLayer';
import { applyNativePaneHeightOverrides } from '../utils/nativePaneLayoutOverrides';
import { createBarSlotGrid } from '../../interaction/crosshairSnap';
import { createNativeChartFrameFromPanes } from '../render/nativeChartFrame';
import { createNativeLeftToolRailLayout, resolveNativeLeftToolRailToggleHitRect } from '../utils/leftToolRailLayout';
import { createNativeCanvasTapCallbacks } from './nativeCanvasTapCallbacks';
import { createNativeChartGesture } from './nativeChartGestures';
import {
  resolveNativeCrosshairContextMenuButtonLayout,
  resolveNativeCrosshairPriceLabelText,
} from './nativeCrosshairContextMenu';
import { createNativeCrosshairLongPressGesture, createNativeCrosshairPanGesture } from './nativeCrosshairGestures';
import { NATIVE_TAP_MAX_DISTANCE } from './nativeGestureThresholds';
import { createNativeBracketDragGesture, createNativeOrderDragGesture } from './nativeOemsDragGestures';
import { createNativeOverlayActionTapGesture } from './nativeOverlayActionGestures';
import {
  NATIVE_RESET_VIEW_HIT_SIZE,
  resolveNativeResetViewButtonLayout,
} from './nativeResetViewButton';
import { createNativeSelectedDrawingActionTapGesture } from './nativeSelectedDrawingActionGestures';
import {
  createNativeCanvasTapGesture,
  createNativeLeftToolRailToggleTapGesture,
  createNativePaneMaximizeTapGesture,
  createNativePriceAxisResetTapGesture,
  createNativeResetViewTapGesture,
} from './nativeTapGestures';
import { createNativeUserDrawingEditDragGesture } from './nativeUserDrawingEditGestures';
import {
  createNativeChartAxisPinchGesture,
  createNativeChartPanGesture,
  createNativePriceScaleGesture,
  createNativeTimeScaleGesture,
} from './nativeViewportGestures';

vi.mock('react-native-worklets', () => ({
  runOnJS: (callback: (...args: unknown[]) => unknown) => callback,
}));

function shared<T>(value: T): SharedValue<T> {
  return { value } as SharedValue<T>;
}

function drawingEditTradeLines({
  actionZones = [],
  rows = [],
}: { actionZones?: NativeTradeLineActionZone[]; rows?: NativeTradeLineRow[] } = {}) {
  return {
    orderDragZones: shared<NativeOrderDragZone[]>([]),
    sharedViewport: sharedViewport(viewportValue),
    tradeLabelHeight: 18,
    tradeLineActionZones: shared(actionZones),
    tradeLineRows: shared(rows),
  };
}

function sharedViewport(viewport: Viewport): NativeViewportSharedValues {
  return {
    startTime: shared(viewport.startTime),
    endTime: shared(viewport.endTime),
    priceMin: shared(viewport.priceMin),
    priceMax: shared(viewport.priceMax),
  };
}

function priceAutoScale(active = false): NativePriceAutoScaleSharedValues {
  return {
    active: shared(active),
    bars: shared([]),
  };
}

function readViewport(viewport: NativeViewportSharedValues): Viewport {
  return {
    startTime: viewport.startTime.value,
    endTime: viewport.endTime.value,
    priceMin: viewport.priceMin.value,
    priceMax: viewport.priceMax.value,
  };
}

function gestureMetrics(): NativeViewportGestureMetrics {
  return {
    intervalMs: shared(1),
    contentWidth: shared(10_000),
    timePerPixel: shared(999),
    pricePerPixel: shared(999),
  };
}

function viewportGestureOwner(
  owner: NativeViewportGestureOwnerState['owner']['value'] = 'none',
): NativeViewportGestureOwnerState {
  return {
    owner: shared(owner),
  };
}

function mockStateManager() {
  return {
    activated: false,
    ended: false,
    failed: false,
    activate() {
      this.activated = true;
    },
    end() {
      this.ended = true;
    },
    fail() {
      this.failed = true;
    },
  };
}

function createOrderDragState(active = false): NativeOrderDragInteractionState {
  return {
    touchArmed: shared(false),
    touchObjectId: shared(''),
    touchSequence: shared(0),
    touchStartedAt: shared(0),
    active: shared(active),
    activeObjectId: shared(''),
    activePrice: shared(0),
    startPrice: shared(0),
    pricePerPixel: shared(0),
  };
}

function createBracketDragState(active = false): NativeBracketDragInteractionState {
  return {
    active: shared(active),
    activeObjectId: shared(''),
    activeObjectType: shared<NativeTradeLineObjectType | ''>(''),
    activeBracketType: shared<NativeTradeLineBracketType | ''>(''),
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
    activeScaleStep: shared(55),
    activeColor: shared(''),
    activeLineColor: shared(''),
    startPrice: shared(0),
    pricePerPixel: shared(0),
    touchSequence: shared(0),
    touchStartedAt: shared(0),
    touchLineDragKey: shared(''),
    activeTouchSequence: shared(0),
  };
}

function createCrosshair(visible = false) {
  return {
    visible: shared(visible),
    x: shared(90),
    y: shared(80),
    dragOriginX: shared(0),
    dragOriginY: shared(0),
  };
}

function resetTapState() {
  return {
    blockedByContextMenuButton: shared(false),
    startedOnButton: shared(false),
  };
}

function tapClaimState() {
  return {
    claimedSequence: shared(0),
    sequence: shared(0),
  };
}

const frame = createNativeChartFrameFromPanes({
  dimensions: { width: 220, height: 180, margins: { top: 0, right: 50, bottom: 40, left: 20 } },
  panes: [{ id: 'main', type: 'main', top: 36, height: 104, yMin: 62_000, yMax: 64_000 }],
});

const multiPaneFrame = createNativeChartFrameFromPanes({
  dimensions: { width: 220, height: 220, margins: { top: 0, right: 50, bottom: 40, left: 20 } },
  panes: [
    { id: 'main', type: 'main', top: 36, height: 84, yMin: 62_000, yMax: 64_000 },
    { id: 'pane_1', type: 'indicator', top: 120, height: 60, yMin: 0, yMax: 100 },
  ],
});

const viewportValue: Viewport = {
  startTime: 1_000,
  endTime: 2_000,
  priceMin: 62_000,
  priceMax: 64_000,
};

function paneMaximizeInput(overrides: Record<string, unknown> = {}) {
  return {
    bracketDragActive: shared(false),
    chartInteractionEnabled: true,
    crosshair: createCrosshair(false),
    drawingCrosshairFallbackSuppressedUntilMs: shared(0),
    paneMaximizeCrosshairSnapshotActive: shared(false),
    paneMaximizeCrosshairSnapshotVisible: shared(false),
    paneMaximizeCrosshairSnapshotX: shared(0),
    paneMaximizeCrosshairSnapshotY: shared(0),
    frame: multiPaneFrame,
    hasContextMenu: false,
    onTogglePaneMaximize: () => {},
    orderDragZones: shared([]),
    pricePrecision: 2,
    sharedViewport: sharedViewport(viewportValue),
    tradeLabelHeight: 18,
    tradeLineActionZones: shared([]),
    tradeLineRows: shared([]),
    ...overrides,
  } as never;
}

function canvasTapInput(overrides: Record<string, unknown> = {}) {
  const input = {
    barSlotGrid: createBarSlotGrid('1'),
    chartInteractionEnabled: true,
    commitTradeLineAction: () => {},
    controlZones: [],
    crosshair: createCrosshair(false),
    drawingCrosshairFallbackSuppressedUntilMs: shared(0),
    drawingPlacementEnabled: false,
    drawingSelectionEnabled: false,
    frame: multiPaneFrame,
    hasContextMenu: false,
    onCanvasClick: () => {},
    onContextMenuTap: () => {},
    onClearTradeLineSelection: () => {},
    onDrawingPlacementTap: () => {},
    onDrawingSelectionTap: () => {},
    onSelectTradeLine: () => {},
    orderDragZones: shared([]),
    pricePrecision: 2,
    resetViewVisible: shared(false),
    sharedViewport: sharedViewport(viewportValue),
    tradeLabelHeight: 18,
    tradeLineActionZones: shared([]),
    tradeLineRows: shared([]),
    tradeLineTapTarget: shared(''),
    tradeLineTapBand: shared(''),
    tradeLineTapBandStartSequence: shared(-1),
    canvasPressSequence: shared(0),
    drawingsClaimTapAt: () => false,
    onResetViewReveal: vi.fn(),
    bracketDragState: createBracketDragState(),
    ...overrides,
  } as Parameters<typeof createNativeCanvasTapCallbacks>[0];
  return { ...input, callbacks: createNativeCanvasTapCallbacks(input), ...overrides } as never;
}

describe('native gesture activation', () => {
  it('prioritizes crosshair drags over generic chart pan but after drawing edit drags', () => {
    const chartPanGesture = { id: 'chartPanGesture' };
    const crosshairPanGesture = { id: 'crosshairPanGesture' };
    const drawingEditDragGesture = { id: 'drawingEditDragGesture' };
    const orderDragGesture = { id: 'orderDragGesture' };
    const orderLineContextMenuGesture = { id: 'orderLineContextMenuGesture' };
    const orderLineMenuDoubleTapGesture = { id: 'orderLineMenuDoubleTapGesture' };
    const input = {
      bracketDragGesture: { id: 'bracketDragGesture' },
      bracketScaleGestures: null,
      canvasTapGesture: { id: 'canvasTapGesture' },
      chartAxisPinchGesture: { id: 'chartAxisPinchGesture' },
      chartPanGesture,
      crosshairLongPressGesture: { id: 'crosshairLongPressGesture' },
      crosshairPanGesture,
      drawingEditDragGesture,
      leftToolRailToggleTapGesture: { id: 'leftToolRailToggleTapGesture' },
      orderDragGesture,
      orderLineContextMenuGesture,
      orderLineMenuDoubleTapGesture,
      overlayActionTapGesture: { id: 'overlayActionTapGesture' },
      paneMaximizeTapGesture: { id: 'paneMaximizeTapGesture' },
      priceAxisResetTapGesture: { id: 'priceAxisResetTapGesture' },
      priceScaleGesture: { id: 'priceScaleGesture' },
      resetViewTapGesture: { id: 'resetViewTapGesture' },
      selectedDrawingActionTapGesture: { id: 'selectedDrawingActionTapGesture' },
      timeScaleGesture: { id: 'timeScaleGesture' },
    };
    const gesture = createNativeChartGesture(input as never) as any;
    expect(gesture.type).toBe('Simultaneous');
    expect(gesture.gestures.map((item: { id?: string; type?: string }) => item.id ?? item.type)).toEqual([
      'bracketDragGesture',
      'canvasTapGesture',
      'selectedDrawingActionTapGesture',
      'overlayActionTapGesture',
      'orderDragGesture',
      'orderLineContextMenuGesture',
      'orderLineMenuDoubleTapGesture',
      'leftToolRailToggleTapGesture',
      'chartAxisPinchGesture',
      'crosshairLongPressGesture',
      'Exclusive',
      'resetViewTapGesture',
      'paneMaximizeTapGesture',
      'priceAxisResetTapGesture',
      'priceScaleGesture',
      'timeScaleGesture',
    ]);

    // Only a held Scale line puts anything ahead of the chart's gestures or beside them.
    const scale = { drag: { id: 'scaleDrag' }, dismissTap: { id: 'scaleDismissTap' } };
    const held = createNativeChartGesture({ ...input, bracketScaleGestures: scale } as never) as any;
    // The pinch is manual and never ends by itself. UIKit resets linked recognizers together, so a pinch that waited
    // on the Scale drag would leave the whole app deaf to touch after one pan.
    const { chartAxisPinchGesture, ...linked } = input;
    expect(held.type).toBe('Simultaneous');
    expect(held.gestures[0]).toBe(chartAxisPinchGesture);
    const waiting = held.gestures[1];
    expect(waiting.type).toBe('Exclusive');
    expect(waiting.gestures[0]).toBe(scale.drag);
    expect(waiting.gestures[1].type).toBe('Simultaneous');
    expect(waiting.gestures[1].gestures[0]).toBe(scale.dismissTap);
    const flatten = (item: any): any[] => (item.gestures ? item.gestures.flatMap(flatten) : [item]);
    expect(new Set(flatten(waiting.gestures[1]))).toEqual(
      new Set([scale.dismissTap, ...Object.values(linked).filter(Boolean)]),
    );
    const exclusive = gesture.gestures.find((candidate: { type?: string }) => candidate.type === 'Exclusive');
    expect(exclusive?.gestures).toEqual([drawingEditDragGesture, crosshairPanGesture, chartPanGesture]);
    expect(gesture.gestures).not.toContain(crosshairPanGesture);
    // Simultaneous with the drag: a race would let a 2px jitter kill the menu.
    expect(gesture.gestures).toContain(orderDragGesture);
    expect(gesture.gestures).toContain(orderLineContextMenuGesture);
    // Beside the single tap, which still acts at once (TEAL-62).
    expect(gesture.gestures).toContain(orderLineMenuDoubleTapGesture);
  });

  // TEAL-690: drawings rank below trade labels and TP/SL bands for drags too (PLOT_INPUT_LAYERS.md),
  // so one touch never edits a selected drawing and drags an order at once.
  describe('a selected drawing under a trade line yields the drag', () => {
    const lineY = 85;
    const linePrice =
      viewportValue.priceMax -
      ((lineY - frame.mainPane.top) / frame.mainPane.height) * (viewportValue.priceMax - viewportValue.priceMin);
    const labelRow = { objectType: 'order' as const, objectId: 'order-1', price: linePrice, x1: 60, x2: 110 };
    const tpBand = {
      objectType: 'order' as const,
      objectId: 'order-1',
      actionType: 'tp' as const,
      price: linePrice,
      entryPrice: linePrice - 100,
      dragPrice: linePrice,
      partialEnabled: false,
      positionNotional: 0,
      positionIsLong: true,
      color: '#00c878',
      lineColor: '#00c878',
      x1: 20,
      x2: 170,
      lineDrag: true as const,
    };
    const startsDrawingDrag = (lines: Parameters<typeof drawingEditTradeLines>[0]) => {
      const onBeginDrag = vi.fn();
      const gesture = createNativeUserDrawingEditDragGesture({
        ...drawingEditTradeLines(lines),
        dragActive: shared(false),
        dragZones: shared([{ x1: 70, x2: 100, y1: 70, y2: 100 }]),
        enabled: true,
        frame,
        onBeginDrag,
        onEndDrag: () => undefined,
        onMoveDrag: () => undefined,
      }) as any;
      const state = mockStateManager();
      gesture.handlers.onTouchesDown({ changedTouches: [{ x: 80, y: lineY }], allTouches: [{ x: 80, y: lineY }] }, state);
      return !state.failed;
    };

    it('drags the drawing when no trade line is under the touch', () => {
      expect(startsDrawingDrag({})).toBe(true);
    });

    it("yields to an order label, whose drag is the order's", () => {
      expect(startsDrawingDrag({ rows: [labelRow] })).toBe(false);
    });

    it("yields to an editable TP/SL line band, whose drag is the bracket's", () => {
      expect(startsDrawingDrag({ actionZones: [tpBand] })).toBe(false);
    });
  });

  it('routes selected drawing drags only after the start point is accepted', () => {
    const began: [number, number][] = [];
    const moved: [number, number][] = [];
    let ended = 0;
    const gesture = createNativeUserDrawingEditDragGesture({
      ...drawingEditTradeLines(),
      controlZones: [{ x1: 0, x2: 30, y1: 0, y2: 30 }],
      dragActive: shared(false),
      dragZones: shared([{ x1: 70, x2: 100, y1: 70, y2: 100 }]),
      enabled: true,
      frame,
      onBeginDrag: (x, y) => {
        began.push([x, y]);
      },
      onEndDrag: () => {
        ended += 1;
      },
      onMoveDrag: (x, y) => {
        moved.push([x, y]);
      },
    }) as any;

    const blockedByControl = mockStateManager();
    gesture.handlers.onTouchesDown(
      { changedTouches: [{ x: 20, y: 20 }], allTouches: [{ x: 20, y: 20 }] },
      blockedByControl,
    );
    expect(blockedByControl.failed).toBe(true);

    const rejected = mockStateManager();
    gesture.handlers.onTouchesDown({ changedTouches: [{ x: 60, y: 80 }], allTouches: [{ x: 60, y: 80 }] }, rejected);
    expect(rejected.failed).toBe(true);

    const accepted = mockStateManager();
    gesture.handlers.onTouchesDown({ changedTouches: [{ x: 80, y: 80 }], allTouches: [{ x: 80, y: 80 }] }, accepted);
    expect(accepted.failed).toBe(false);

    gesture.handlers.onBegin({ x: 80, y: 80 });
    gesture.handlers.onUpdate({ x: 90, y: 72 });
    gesture.handlers.onFinalize({}, true);

    expect(began).toEqual([[80, 80]]);
    expect(moved).toEqual([[90, 72]]);
    expect(ended).toBe(1);
  });

  it('reads drag zones from the shared value so moving them does not rebuild the gesture', () => {
    // Drag zones are derived from bar data and change on every tick. If the
    // gesture captured them by value it had to be rebuilt to follow them, which
    // reconfigured every native handler on the main thread several times a
    // second and raced Fabric's mounting transaction.
    const dragZones = shared<readonly { x1: number; x2: number; y1: number; y2: number }[]>([
      { x1: 70, x2: 100, y1: 70, y2: 100 },
    ]);
    const gesture = createNativeUserDrawingEditDragGesture({
      ...drawingEditTradeLines(),
      dragActive: shared(false),
      dragZones,
      enabled: true,
      frame,
      onBeginDrag: () => undefined,
      onEndDrag: () => undefined,
      onMoveDrag: () => undefined,
    }) as any;

    const insideOriginal = mockStateManager();
    gesture.handlers.onTouchesDown(
      { changedTouches: [{ x: 80, y: 80 }], allTouches: [{ x: 80, y: 80 }] },
      insideOriginal,
    );
    expect(insideOriginal.failed).toBe(false);

    // Same gesture object, zones moved out from under it.
    dragZones.value = [{ x1: 0, x2: 20, y1: 0, y2: 20 }];

    const nowOutside = mockStateManager();
    gesture.handlers.onTouchesDown({ changedTouches: [{ x: 80, y: 80 }], allTouches: [{ x: 80, y: 80 }] }, nowOutside);
    expect(nowOutside.failed).toBe(true);

    const nowInside = mockStateManager();
    gesture.handlers.onTouchesDown({ changedTouches: [{ x: 10, y: 10 }], allTouches: [{ x: 10, y: 10 }] }, nowInside);
    expect(nowInside.failed).toBe(false);
  });

  it('routes selected drawing action taps through native hit targets', () => {
    const onAction = vi.fn();
    const onPopoverGroupChange = vi.fn();
    const gesture = createNativeSelectedDrawingActionTapGesture({
      enabled: true,
      onAction,
      onPopoverGroupChange,
      targets: [
        {
          command: { type: 'command', command: { type: 'toolbarAction', action: 'deleteSelected' } },
          enabled: true,
          x1: 40,
          x2: 80,
          y1: 20,
          y2: 60,
        },
      ],
    }) as any;

    gesture.handlers.onEnd({ x: 60, y: 40 }, true);
    expect(onAction).toHaveBeenCalledWith({ type: 'toolbarAction', action: 'deleteSelected' });

    gesture.handlers.onEnd({ x: 10, y: 40 }, true);
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('routes generic overlay action taps through native hit targets', () => {
    const onAction = vi.fn();
    const command = { indicatorId: 'study_1', type: 'removeIndicator' };
    const gesture = createNativeOverlayActionTapGesture({
      enabled: true,
      onAction,
      targets: [{ command, enabled: true, x1: 40, x2: 80, y1: 20, y2: 60 }],
    }) as any;

    gesture.handlers.onEnd({ x: 60, y: 40 }, true);
    expect(onAction).toHaveBeenCalledWith(command);

    gesture.handlers.onEnd({ x: 10, y: 40 }, true);
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('toggles crosshair after a stationary long press using the tap interaction rules', () => {
    const crosshair = createCrosshair();
    const viewport = sharedViewport(viewportValue);
    const tradeLineRows = shared([]);
    const tradeLineActionZones = shared([]);
    const orderDragZones = shared([]);
    const crosshairLongPressGesture = createNativeCrosshairLongPressGesture({
      crosshair,
      frame,
      orderDragZones,
      sharedViewport: viewport,
      tradeLabelHeight: 18,
      tradeLineActionZones,
      tradeLineRows,
    }) as any;

    expect(crosshairLongPressGesture.config.minDuration).toBe(2_000);
    expect(crosshairLongPressGesture.config.maxDistance).toBe(NATIVE_TAP_MAX_DISTANCE);

    crosshairLongPressGesture.handlers.onStart({ x: 80, y: 60 });
    expect(crosshair.visible.value).toBe(true);
    expect(crosshair.x.value).toBe(80);
    expect(crosshair.y.value).toBe(60);

    crosshairLongPressGesture.handlers.onStart({ x: 80, y: 60 });
    expect(crosshair.visible.value).toBe(false);
  });

  it('leaves reset and overlay zones to their owners on long press', () => {
    const crosshair = createCrosshair();
    const viewport = sharedViewport(viewportValue);
    const tradeLineRows = shared([]);
    const tradeLineActionZones = shared([]);
    const orderDragZones = shared([]);
    const controlZones = [{ x1: 70, x2: 130, y1: 70, y2: 120 }];
    const crosshairLongPressGesture = createNativeCrosshairLongPressGesture({
      controlZones,
      crosshair,
      frame,
      orderDragZones,
      sharedViewport: viewport,
      tradeLabelHeight: 18,
      tradeLineActionZones,
      tradeLineRows,
    }) as any;

    crosshairLongPressGesture.handlers.onStart({ x: 150, y: 100 });
    expect(crosshair.visible.value).toBe(false);

    crosshairLongPressGesture.handlers.onStart({ x: 90, y: 90 });
    expect(crosshair.visible.value).toBe(false);
  });

  it('keeps chart pan enabled while crosshair is hidden and blocks it while crosshair is visible', () => {
    const panActive = shared(false);
    const viewport = sharedViewport(viewportValue);
    const tradeLineRows = shared([]);
    const tradeLineActionZones = shared([]);
    const orderDragZones = shared([]);
    const crosshair = createCrosshair(false);
    const chartPanGesture = createNativeChartPanGesture({
      beginNativeViewportInteraction: () => {},
      cancelNativeViewportInteraction: () => {},
      chartPanGestureState: {
        active: panActive,
        indicatorPaneTarget: shared(null),
        paneDividerTarget: shared(null),
        paneDividerReleaseLocked: shared(false),
        sharedViewport: viewport,
        startViewport: sharedViewport({ startTime: 0, endTime: 1, priceMin: 0, priceMax: 1 }),
        metrics: gestureMetrics(),
        priceAutoScale: priceAutoScale(),
        activeTimePerPixel: shared(0),
        activePricePerPixel: shared(0),
      },
      commitPanViewport: () => {},
      crosshair,
      frame,
      orderDragZones,
      panActive,
      sharedViewport: viewport,
      tradeLabelHeight: 18,
      tradeLineActionZones,
      tradeLineRows,
    }) as any;

    const hiddenCrosshair = mockStateManager();
    chartPanGesture.handlers.onTouchesDown(
      { changedTouches: [{ x: 80, y: 60 }], allTouches: [{ x: 80, y: 60 }] },
      hiddenCrosshair,
    );
    expect(hiddenCrosshair.failed).toBe(false);

    crosshair.visible.value = true;
    const visibleCrosshair = mockStateManager();
    chartPanGesture.handlers.onTouchesDown(
      { changedTouches: [{ x: 80, y: 60 }], allTouches: [{ x: 80, y: 60 }] },
      visibleCrosshair,
    );
    expect(visibleCrosshair.failed).toBe(true);

    panActive.value = true;
    const alreadyActive = mockStateManager();
    chartPanGesture.handlers.onTouchesDown(
      { changedTouches: [{ x: 80, y: 60 }], allTouches: [{ x: 80, y: 60 }] },
      alreadyActive,
    );
    expect(alreadyActive.failed).toBe(true);
  });

  it('does not move the viewport if crosshair becomes visible before a recognized pan updates', () => {
    const panActive = shared(false);
    const viewport = sharedViewport(viewportValue);
    const tradeLineRows = shared([]);
    const tradeLineActionZones = shared([]);
    const orderDragZones = shared([]);
    const crosshair = createCrosshair(false);
    const chartPanGesture = createNativeChartPanGesture({
      beginNativeViewportInteraction: () => {},
      cancelNativeViewportInteraction: () => {},
      chartPanGestureState: {
        active: panActive,
        indicatorPaneTarget: shared(null),
        paneDividerTarget: shared(null),
        paneDividerReleaseLocked: shared(false),
        sharedViewport: viewport,
        startViewport: sharedViewport({ startTime: 0, endTime: 1, priceMin: 0, priceMax: 1 }),
        metrics: gestureMetrics(),
        priceAutoScale: priceAutoScale(),
        activeTimePerPixel: shared(0),
        activePricePerPixel: shared(0),
      },
      commitPanViewport: () => {},
      crosshair,
      frame,
      orderDragZones,
      panActive,
      sharedViewport: viewport,
      tradeLabelHeight: 18,
      tradeLineActionZones,
      tradeLineRows,
    }) as any;

    const accepted = mockStateManager();
    chartPanGesture.handlers.onTouchesDown(
      { changedTouches: [{ x: 80, y: 60 }], allTouches: [{ x: 80, y: 60 }] },
      accepted,
    );
    expect(accepted.failed).toBe(false);

    chartPanGesture.handlers.onBegin({ x: 80, y: 60 });
    expect(panActive.value).toBe(true);

    crosshair.visible.value = true;
    chartPanGesture.handlers.onUpdate({ translationX: 30, translationY: 10 });
    expect(readViewport(viewport)).toEqual(viewportValue);
  });

  it('leaves overlay control zones to overlay gesture owners instead of chart pan', () => {
    const panActive = shared(false);
    const viewport = sharedViewport(viewportValue);
    const tradeLineRows = shared([]);
    const tradeLineActionZones = shared([]);
    const orderDragZones = shared([]);
    const chartPanGesture = createNativeChartPanGesture({
      beginNativeViewportInteraction: () => {},
      cancelNativeViewportInteraction: () => {},
      chartPanGestureState: {
        active: panActive,
        indicatorPaneTarget: shared(null),
        paneDividerTarget: shared(null),
        paneDividerReleaseLocked: shared(false),
        sharedViewport: viewport,
        startViewport: sharedViewport({ startTime: 0, endTime: 1, priceMin: 0, priceMax: 1 }),
        metrics: gestureMetrics(),
        priceAutoScale: priceAutoScale(),
        activeTimePerPixel: shared(0),
        activePricePerPixel: shared(0),
      },
      commitPanViewport: () => {},
      controlZones: [{ x1: 70, x2: 130, y1: 70, y2: 120 }],
      frame,
      orderDragZones,
      panActive,
      sharedViewport: viewport,
      tradeLabelHeight: 18,
      tradeLineActionZones,
      tradeLineRows,
    }) as any;

    const blocked = mockStateManager();
    chartPanGesture.handlers.onTouchesDown(
      { changedTouches: [{ x: 90, y: 90 }], allTouches: [{ x: 90, y: 90 }] },
      blocked,
    );
    expect(blocked.failed).toBe(true);
  });

  it.each(['canvasFirst', 'resetFirst'])('a button hidden mid-press cannot reveal again (%s)', (order) => {
    const layout = resolveNativeResetViewButtonLayout(frame);
    const point = { x: layout.centerX, y: layout.centerY };
    const resetViewVisible = shared(true);
    const onResetViewReveal = vi.fn();
    const onResetViewTap = vi.fn();
    const tap = createNativeCanvasTapGesture(canvasTapInput({ frame, resetViewVisible, onResetViewReveal })) as any;
    const reset = createNativeResetViewTapGesture({ frame, resetViewVisible, onResetViewTap, resetTapGestureState: resetTapState() }) as any;
    const down = { changedTouches: [point], allTouches: [point] };
    tap.handlers.onTouchesDown(down);
    reset.handlers.onTouchesDown(down);
    resetViewVisible.value = false;
    for (const gesture of order === 'canvasFirst' ? [tap, reset] : [reset, tap]) gesture.handlers.onEnd(point, true);
    expect(onResetViewTap).toHaveBeenCalledOnce();
    expect(onResetViewReveal).not.toHaveBeenCalled();
  });

  it('keeps an overlapping crosshair menu press when reset expires', () => {
    const resetLayout = resolveNativeResetViewButtonLayout(frame);
    const crosshair = createCrosshair(true);
    crosshair.y.value = resetLayout.centerY;
    const viewport = sharedViewport(viewportValue);
    const menu = resolveNativeCrosshairContextMenuButtonLayout(frame, crosshair.y.value, 2);
    const point = { x: menu.centerX - 5, y: menu.centerY };
    expect(Math.hypot(point.x - resetLayout.centerX, point.y - resetLayout.centerY)).toBeLessThan(resetLayout.hitRadius);
    const resetViewVisible = shared(true);
    const onContextMenuTap = vi.fn();
    const onResetViewTap = vi.fn();
    const tap = createNativeCanvasTapGesture(canvasTapInput({ frame, crosshair, sharedViewport: viewport, resetViewVisible, hasContextMenu: true, onContextMenuTap })) as any;
    const reset = createNativeResetViewTapGesture({ frame, crosshair, sharedViewport: viewport, resetViewVisible, hasContextMenu: true, onResetViewTap, resetTapGestureState: resetTapState() }) as any;
    const down = { changedTouches: [point], allTouches: [point] };
    tap.handlers.onTouchesDown(down);
    reset.handlers.onTouchesDown(down);
    resetViewVisible.value = false;
    reset.handlers.onEnd(point, true);
    tap.handlers.onEnd(point, true);
    expect(onContextMenuTap).toHaveBeenCalledOnce();
    expect(onResetViewTap).not.toHaveBeenCalled();
  });

  it('makes the visible button forgiving, and a hidden one never fires', () => {
    const visibleReset = vi.fn();
    const layout = resolveNativeResetViewButtonLayout(frame);
    const visibleResetTapGesture = createNativeResetViewTapGesture({
      frame,
      onResetViewTap: visibleReset,
      resetTapGestureState: resetTapState(),
      resetViewVisible: shared(true),
    }) as any;

    expect(visibleResetTapGesture.config.maxDistance).toBe(NATIVE_RESET_VIEW_HIT_SIZE / 2);
    // The reveal strip is the canvas tap's (nativeCanvasTapCallbacks.test.tsx), never this gesture's.
    const hiddenReset = vi.fn();
    const hidden = createNativeResetViewTapGesture({
      frame,
      onResetViewTap: hiddenReset,
      resetTapGestureState: resetTapState(),
      resetViewVisible: shared(false),
    }) as any;
    hidden.handlers.onTouchesDown({
      changedTouches: [{ x: layout.centerX, y: layout.centerY }],
      allTouches: [{ x: layout.centerX, y: layout.centerY }],
    });
    hidden.handlers.onEnd({ x: layout.centerX, y: layout.centerY }, true);
    expect(hiddenReset).not.toHaveBeenCalled();

    visibleResetTapGesture.handlers.onTouchesDown({
      changedTouches: [{ x: layout.centerX, y: layout.centerY }],
      allTouches: [{ x: layout.centerX, y: layout.centerY }],
    });
    visibleResetTapGesture.handlers.onEnd({ x: layout.centerX + 12, y: layout.centerY }, true);
    expect(visibleReset).toHaveBeenCalledTimes(1);

    visibleResetTapGesture.handlers.onTouchesDown({
      changedTouches: [{ x: layout.centerX - layout.hitRadius - 5, y: layout.centerY }],
      allTouches: [{ x: layout.centerX - layout.hitRadius - 5, y: layout.centerY }],
    });
    visibleResetTapGesture.handlers.onEnd({ x: layout.centerX, y: layout.centerY }, true);
    expect(visibleReset).toHaveBeenCalledTimes(1);

    visibleResetTapGesture.handlers.onTouchesDown({
      changedTouches: [{ x: layout.centerX, y: layout.centerY }],
      allTouches: [{ x: layout.centerX, y: layout.centerY }],
    });
    visibleResetTapGesture.handlers.onEnd({ x: layout.centerX + layout.hitRadius + 1, y: layout.centerY }, true);
    expect(visibleReset).toHaveBeenCalledTimes(1);
  });

  it('resets the view on a double tap of the price axis', () => {
    const onResetView = vi.fn();
    const priceAxisResetTapGesture = createNativePriceAxisResetTapGesture({ frame, onResetView }) as any;

    expect(priceAxisResetTapGesture.config.numberOfTaps).toBe(2);

    // Inside the axis: right of priceAxisHitLeft, within the main pane.
    priceAxisResetTapGesture.handlers.onEnd({ x: frame.priceAxisHitLeft + 10, y: 80 }, true);
    expect(onResetView).toHaveBeenCalledTimes(1);
  });

  it('leaves double taps outside the price axis alone', () => {
    const onResetView = vi.fn();
    const priceAxisResetTapGesture = createNativePriceAxisResetTapGesture({ frame, onResetView }) as any;

    // Left of the axis — the plot, where double tap must not reset.
    priceAxisResetTapGesture.handlers.onEnd({ x: frame.priceAxisHitLeft - 10, y: 80 }, true);
    // Below the main pane — the time axis.
    priceAxisResetTapGesture.handlers.onEnd({ x: frame.priceAxisHitLeft + 10, y: frame.mainPane.bottom + 10 }, true);
    // A failed tap sequence.
    priceAxisResetTapGesture.handlers.onEnd({ x: frame.priceAxisHitLeft + 10, y: 80 }, false);

    expect(onResetView).not.toHaveBeenCalled();
  });

  it('maximizes the pane a double tap lands in when there is more than one', () => {
    const onTogglePaneMaximize = vi.fn();
    const crosshair = createCrosshair(true);
    const gesture = createNativePaneMaximizeTapGesture(paneMaximizeInput({ crosshair, onTogglePaneMaximize })) as any;

    expect(gesture.config.numberOfTaps).toBe(2);

    const manager = mockStateManager();
    gesture.handlers.onTouchesDown(
      {
        changedTouches: [{ x: multiPaneFrame.contentLeft + 10, y: 60 }],
        allTouches: [{ x: multiPaneFrame.contentLeft + 10, y: 60 }],
      },
      manager,
    );
    expect(manager.failed).toBe(false);

    gesture.handlers.onEnd({ x: multiPaneFrame.contentLeft + 10, y: 60 }, true);
    expect(onTogglePaneMaximize).toHaveBeenCalledWith('main');
    expect(crosshair.visible.value).toBe(true);

    gesture.handlers.onFinalize({}, true);
    crosshair.visible.value = false;
    gesture.handlers.onTouchesDown(
      {
        changedTouches: [{ x: multiPaneFrame.contentLeft + 10, y: 150 }],
        allTouches: [{ x: multiPaneFrame.contentLeft + 10, y: 150 }],
      },
      mockStateManager(),
    );
    gesture.handlers.onEnd({ x: multiPaneFrame.contentLeft + 10, y: 150 }, true);
    expect(onTogglePaneMaximize).toHaveBeenLastCalledWith('pane_1');
    expect(crosshair.visible.value).toBe(false);
  });

  it('leaves pane-maximize double taps outside the plot alone', () => {
    const onTogglePaneMaximize = vi.fn();
    const gesture = createNativePaneMaximizeTapGesture(
      paneMaximizeInput({ controlZones: [{ x1: 0, x2: 40, y1: 50, y2: 70 }], onTogglePaneMaximize }),
    ) as any;

    // The price axis, which owns its own double tap.
    gesture.handlers.onEnd({ x: multiPaneFrame.priceAxisHitLeft + 5, y: 60 }, true);
    // The time axis, below every pane.
    gesture.handlers.onEnd({ x: multiPaneFrame.contentLeft + 10, y: multiPaneFrame.timeAxisTop + 10 }, true);
    // A control zone belonging to some other gesture.
    gesture.handlers.onEnd({ x: 10, y: 60 }, true);
    // A failed tap sequence.
    gesture.handlers.onEnd({ x: multiPaneFrame.contentLeft + 10, y: 60 }, false);

    expect(onTogglePaneMaximize).not.toHaveBeenCalled();
  });

  // TEAL-62: a double-tap on an order line with a menu opens the menu; the pane keeps every other.
  it("stands down on an order line's menu band, and arms just off it", () => {
    const lineY = 70;
    const linePrice = 64_000 - ((lineY - multiPaneFrame.mainPane.top) / multiPaneFrame.mainPane.height) * 2_000;
    const row = {
      objectType: 'order' as const,
      objectId: 'order-1',
      price: linePrice,
      x1: 30,
      x2: 60,
      contextMenu: true as const,
      contextMenuX1: 25,
      contextMenuX2: 160,
    };
    const onTheLine = mockStateManager();
    createNativePaneMaximizeTapGesture(paneMaximizeInput({ tradeLineRows: shared([row]) })).handlers.onTouchesDown(
      { changedTouches: [{ x: 120, y: lineY }], allTouches: [{ x: 120, y: lineY }] },
      onTheLine,
    );
    expect(onTheLine.failed).toBe(true);

    const withoutMenu = mockStateManager();
    createNativePaneMaximizeTapGesture(
      paneMaximizeInput({ tradeLineRows: shared([{ ...row, contextMenu: undefined }]) }),
    ).handlers.onTouchesDown(
      { changedTouches: [{ x: 120, y: lineY }], allTouches: [{ x: 120, y: lineY }] },
      withoutMenu,
    );
    expect(withoutMenu.failed).toBe(false);

    const offTheLine = mockStateManager();
    createNativePaneMaximizeTapGesture(paneMaximizeInput({ tradeLineRows: shared([row]) })).handlers.onTouchesDown(
      // Main pane, clear of the line's band.
      { changedTouches: [{ x: 120, y: 108 }], allTouches: [{ x: 120, y: 108 }] },
      offTheLine,
    );
    expect(offTheLine.failed).toBe(false);
  });

  it('stays disabled on a single-pane chart so the crosshair keeps its taps', () => {
    const onTogglePaneMaximize = vi.fn();
    const gesture = createNativePaneMaximizeTapGesture(paneMaximizeInput({ frame, onTogglePaneMaximize })) as any;

    expect(gesture.config.enabled).toBe(false);
  });

  it('leaves price-axis double taps that land on a control zone to their owner', () => {
    const onResetView = vi.fn();
    const priceAxisResetTapGesture = createNativePriceAxisResetTapGesture({
      controlZones: [{ x1: frame.priceAxisHitLeft, x2: frame.priceAxisHitLeft + 40, y1: 70, y2: 90 }],
      frame,
      onResetView,
    }) as any;

    priceAxisResetTapGesture.handlers.onEnd({ x: frame.priceAxisHitLeft + 10, y: 80 }, true);

    expect(onResetView).not.toHaveBeenCalled();
  });

  it('does not route crosshair context-menu button taps to reset gestures', () => {
    const crosshair = createCrosshair(true);
    crosshair.y.value = resolveNativeResetViewButtonLayout(frame).centerY;
    const layout = resolveNativeCrosshairContextMenuButtonLayout(frame, crosshair.y.value);
    const onResetViewTap = vi.fn();
    const resetTapGesture = createNativeResetViewTapGesture({
      crosshair,
      frame,
      hasContextMenu: true,
      onResetViewTap,
      resetTapGestureState: resetTapState(),
      resetViewVisible: shared(true),
    }) as any;

    resetTapGesture.handlers.onTouchesDown({
      changedTouches: [{ x: layout.centerX, y: layout.centerY }],
      allTouches: [{ x: layout.centerX, y: layout.centerY }],
    });
    resetTapGesture.handlers.onEnd({ x: layout.centerX, y: layout.centerY }, true);

    expect(onResetViewTap).not.toHaveBeenCalled();
  });

  it('leaves overlay control zones to overlay gesture owners instead of reset gestures', () => {
    const onResetViewTap = vi.fn();
    const resetTapGesture = createNativeResetViewTapGesture({
      controlZones: [{ x1: 70, x2: 130, y1: 70, y2: 120 }],
      frame,
      onResetViewTap,
      resetTapGestureState: resetTapState(),
      resetViewVisible: shared(true),
    }) as any;

    resetTapGesture.handlers.onTouchesDown({
      changedTouches: [{ x: 90, y: 90 }],
      allTouches: [{ x: 90, y: 90 }],
    });
    resetTapGesture.handlers.onEnd({ x: 90, y: 90 }, true);

    expect(onResetViewTap).not.toHaveBeenCalled();
  });

  it('yields the visible reset button to its own gesture and keeps the pan off it', () => {
    const layout = resolveNativeResetViewButtonLayout(frame);
    const resetViewVisible = shared(false);
    const panActive = shared(false);
    const viewport = sharedViewport(viewportValue);
    const panGesture = createNativeChartPanGesture({
      beginNativeViewportInteraction: () => {},
      cancelNativeViewportInteraction: () => {},
      chartPanGestureState: {
        active: panActive,
        indicatorPaneTarget: shared(null),
        paneDividerTarget: shared(null),
        paneDividerReleaseLocked: shared(false),
        sharedViewport: viewport,
        startViewport: sharedViewport({ startTime: 0, endTime: 1, priceMin: 0, priceMax: 1 }),
        metrics: gestureMetrics(),
        priceAutoScale: priceAutoScale(),
        activeTimePerPixel: shared(0),
        activePricePerPixel: shared(0),
      },
      commitPanViewport: () => {},
      crosshair: createCrosshair(false),
      frame,
      orderDragZones: shared([]),
      panActive,
      resetViewVisible,
      sharedViewport: viewport,
      tradeLabelHeight: 18,
      tradeLineActionZones: shared([]),
      tradeLineRows: shared([]),
    }) as any;

    // Hidden, the button reserves nothing and the strip pans as usual.
    const hidden = mockStateManager();
    panGesture.handlers.onTouchesDown(
      {
        changedTouches: [{ x: layout.centerX, y: layout.centerY }],
        allTouches: [{ x: layout.centerX, y: layout.centerY }],
      },
      hidden,
    );
    expect(hidden.failed).toBe(false);

    // Visible, its circle is reserved even though no control zone publishes it.
    resetViewVisible.value = true;
    const visible = mockStateManager();
    panGesture.handlers.onTouchesDown(
      {
        changedTouches: [{ x: layout.centerX, y: layout.centerY }],
        allTouches: [{ x: layout.centerX, y: layout.centerY }],
      },
      visible,
    );
    expect(visible.failed).toBe(true);
  });

  it('resets from its own button without reserving a control zone for it', () => {
    const layout = resolveNativeResetViewButtonLayout(frame);
    const onResetViewTap = vi.fn();
    // The button's circle is resolved from the frame at touch time rather than
    // published as a zone, so the gesture that owns it cannot block itself.
    const resetTapGesture = createNativeResetViewTapGesture({
      frame,
      onResetViewTap,
      resetTapGestureState: resetTapState(),
      resetViewVisible: shared(true),
    }) as any;

    resetTapGesture.handlers.onTouchesDown({
      changedTouches: [{ x: layout.centerX, y: layout.centerY }],
      allTouches: [{ x: layout.centerX, y: layout.centerY }],
    });
    resetTapGesture.handlers.onEnd({ x: layout.centerX, y: layout.centerY }, true);

    expect(onResetViewTap).toHaveBeenCalledTimes(1);
  });

  it('commits left tool rail toggle taps through the chart gesture layer', () => {
    const expandedLayout = createNativeLeftToolRailLayout({ height: 520, bottomInset: 32, topBarHeight: 36 });
    const collapsedLayout = createNativeLeftToolRailLayout({
      height: 520,
      bottomInset: 32,
      collapsed: true,
      topBarHeight: 36,
    });
    expect(expandedLayout).not.toBeNull();
    expect(collapsedLayout).not.toBeNull();
    const expandedRect = resolveNativeLeftToolRailToggleHitRect(expandedLayout!);
    const collapsedRect = resolveNativeLeftToolRailToggleHitRect(collapsedLayout!);
    const onToggle = vi.fn();
    const expandedGesture = createNativeLeftToolRailToggleTapGesture({
      leftToolRailLayout: expandedLayout,
      onToggleCollapsed: onToggle,
    }) as any;
    const collapsedGesture = createNativeLeftToolRailToggleTapGesture({
      leftToolRailLayout: collapsedLayout,
      onToggleCollapsed: onToggle,
    }) as any;

    expandedGesture.handlers.onEnd({ x: expandedRect!.x + 1, y: expandedRect!.y + 1 }, true);
    collapsedGesture.handlers.onEnd({ x: Math.max(0, collapsedRect!.x) + 1, y: collapsedRect!.y + 1 }, true);
    expandedGesture.handlers.onEnd({ x: collapsedRect!.x + 1, y: expandedRect!.y + 1 }, true);

    expect(onToggle).toHaveBeenCalledTimes(2);
  });

  it('leaves overlay control zones to overlay gesture owners instead of price and time scale drags', () => {
    const priceScaleActive = shared(false);
    const timeScaleActive = shared(false);
    const viewport = sharedViewport(viewportValue);
    const controlZones = [
      {
        x1: frame.dimensions.width - frame.dimensions.margins.right,
        x2: frame.dimensions.width,
        y1: frame.mainPane.top,
        y2: frame.mainPane.top + 20,
      },
      {
        x1: frame.dimensions.margins.left,
        x2: frame.dimensions.margins.left + 30,
        y1: frame.dimensions.height - frame.dimensions.margins.bottom,
        y2: frame.dimensions.height,
      },
    ];
    const priceScaleGesture = createNativePriceScaleGesture({
      beginNativeViewportInteraction: () => {},
      cancelNativeViewportInteraction: () => {},
      commitPanViewport: () => {},
      controlZones,
      frame,
      priceScaleActive,
      priceScaleGestureState: {
        active: priceScaleActive,
        sharedViewport: viewport,
        startViewport: sharedViewport({ startTime: 0, endTime: 1, priceMin: 0, priceMax: 1 }),
        priceAutoScale: priceAutoScale(),
        activeAnchorPrice: shared(0),
      },
      sharedViewport: viewport,
    }) as any;
    const timeScaleGesture = createNativeTimeScaleGesture({
      beginNativeViewportInteraction: () => {},
      cancelNativeViewportInteraction: () => {},
      commitPanViewport: () => {},
      controlZones,
      frame,
      sharedViewport: viewport,
      timeScaleActive,
      timeScaleGestureState: {
        active: timeScaleActive,
        sharedViewport: viewport,
        startViewport: sharedViewport({ startTime: 0, endTime: 1, priceMin: 0, priceMax: 1 }),
        metrics: gestureMetrics(),
        priceAutoScale: priceAutoScale(),
        activeAnchorTime: shared(0),
      },
    }) as any;

    const priceBlocked = mockStateManager();
    priceScaleGesture.handlers.onTouchesDown(
      {
        changedTouches: [{ x: frame.dimensions.width - 10, y: frame.mainPane.top + 10 }],
        allTouches: [{ x: frame.dimensions.width - 10, y: frame.mainPane.top + 10 }],
      },
      priceBlocked,
    );
    expect(priceBlocked.failed).toBe(true);

    const timeBlocked = mockStateManager();
    timeScaleGesture.handlers.onTouchesDown(
      {
        changedTouches: [{ x: frame.dimensions.margins.left + 10, y: frame.dimensions.height - 10 }],
        allTouches: [{ x: frame.dimensions.margins.left + 10, y: frame.dimensions.height - 10 }],
      },
      timeBlocked,
    );
    expect(timeBlocked.failed).toBe(true);
  });

  it('leaves overlay control zones to overlay gesture owners instead of order and bracket drags', () => {
    const viewport = sharedViewport(viewportValue);
    const centerY = 88;
    const price =
      viewportValue.priceMax -
      ((centerY - frame.mainPane.top) / frame.mainPane.height) * (viewportValue.priceMax - viewportValue.priceMin);
    const tradeLineRows = shared([{ objectType: 'order' as const, objectId: 'order-1', price }]);
    const orderDragZones = shared([{ objectId: 'order-1', price, x1: 40, x2: 120 }]);
    const tradeLineActionZones = shared([
      {
        objectType: 'order' as const,
        objectId: 'order-1',
        actionType: 'tp' as const,
        price,
        entryPrice: price,
        dragPrice: price + 10,
        partialEnabled: false,
        positionNotional: 0,
        positionIsLong: true,
        color: '#00a8d8',
        x1: 130,
        x2: 156,
      },
    ]);
    const controlZones = [
      { x1: 40, x2: 120, y1: centerY - 10, y2: centerY + 10 },
      { x1: 130, x2: 156, y1: centerY - 10, y2: centerY + 10 },
    ];
    const orderDragGesture = createNativeOrderDragGesture({
      beginOrderMove: () => {},
      commitOrderMove: () => {},
      controlZones,
      frame,
      orderDragState: createOrderDragState(),
      orderDragZones,
      sharedViewport: viewport,
      tradeLabelHeight: 18,
      tradeLineActionZones,
      tradeLineRows,
    }) as any;
    const bracketDragGesture = createNativeBracketDragGesture({
      beginBracketMove: vi.fn(),
      bracketDragInteractionState: createBracketDragState(),
      clearNativeBracketDrag: () => {},
      commitBracketMove: () => {},
      controlZones,
      frame,
      sharedViewport: viewport,
      tradeLabelHeight: 18,
      tradeLineActionZones,
      tradeLineRows,
    }) as any;

    const orderBlocked = mockStateManager();
    orderDragGesture.handlers.onTouchesDown(
      { changedTouches: [{ x: 80, y: centerY }], allTouches: [{ x: 80, y: centerY }] },
      orderBlocked,
    );
    expect(orderBlocked.failed).toBe(true);

    const bracketBlocked = mockStateManager();
    bracketDragGesture.handlers.onTouchesDown(
      { changedTouches: [{ x: 140, y: centerY }], allTouches: [{ x: 140, y: centerY }] },
      bracketBlocked,
    );
    expect(bracketBlocked.failed).toBe(true);
  });

  it('filters viewport gesture ownership at touch-down but begins after pan recognition', () => {
    const panActive = shared(false);
    const priceScaleActive = shared(false);
    const timeScaleActive = shared(false);
    const viewport = sharedViewport(viewportValue);
    const tradeLineRows = shared([]);
    const tradeLineActionZones = shared([]);
    const orderDragZones = shared([]);
    const chartPanGesture = createNativeChartPanGesture({
      beginNativeViewportInteraction: () => {},
      cancelNativeViewportInteraction: () => {},
      chartPanGestureState: {
        active: panActive,
        indicatorPaneTarget: shared(null),
        paneDividerTarget: shared(null),
        paneDividerReleaseLocked: shared(false),
        sharedViewport: viewport,
        startViewport: sharedViewport({ startTime: 0, endTime: 1, priceMin: 0, priceMax: 1 }),
        metrics: gestureMetrics(),
        priceAutoScale: priceAutoScale(),
        activeTimePerPixel: shared(0),
        activePricePerPixel: shared(0),
      },
      commitPanViewport: () => {},
      frame,
      orderDragZones,
      panActive,
      sharedViewport: viewport,
      tradeLabelHeight: 18,
      tradeLineActionZones,
      tradeLineRows,
    }) as any;
    const priceScaleGesture = createNativePriceScaleGesture({
      beginNativeViewportInteraction: () => {},
      cancelNativeViewportInteraction: () => {},
      commitPanViewport: () => {},
      frame,
      priceScaleActive,
      priceScaleGestureState: {
        active: priceScaleActive,
        sharedViewport: viewport,
        startViewport: sharedViewport({ startTime: 0, endTime: 1, priceMin: 0, priceMax: 1 }),
        priceAutoScale: priceAutoScale(),
        activeAnchorPrice: shared(0),
      },
      sharedViewport: viewport,
    }) as any;
    const timeScaleGesture = createNativeTimeScaleGesture({
      beginNativeViewportInteraction: () => {},
      cancelNativeViewportInteraction: () => {},
      commitPanViewport: () => {},
      frame,
      sharedViewport: viewport,
      timeScaleActive,
      timeScaleGestureState: {
        active: timeScaleActive,
        sharedViewport: viewport,
        startViewport: sharedViewport({ startTime: 0, endTime: 1, priceMin: 0, priceMax: 1 }),
        metrics: gestureMetrics(),
        priceAutoScale: priceAutoScale(),
        activeAnchorTime: shared(0),
      },
    }) as any;

    for (const gesture of [chartPanGesture, priceScaleGesture, timeScaleGesture]) {
      expect(gesture.config.manualActivation).toBeUndefined();
      expect(gesture.config.minDistance).toBe(2);
      expect(typeof gesture.handlers.onTouchesDown).toBe('function');
      expect(typeof gesture.handlers.onBegin).toBe('function');
    }

    const rejected = mockStateManager();
    chartPanGesture.handlers.onTouchesDown(
      { changedTouches: [{ x: 10, y: 60 }], allTouches: [{ x: 10, y: 60 }] },
      rejected,
    );
    expect(rejected.failed).toBe(true);

    const accepted = mockStateManager();
    chartPanGesture.handlers.onTouchesDown(
      { changedTouches: [{ x: 80, y: 60 }], allTouches: [{ x: 80, y: 60 }] },
      accepted,
    );
    expect(accepted.failed).toBe(false);
    expect(panActive.value).toBe(false);

    const secondTouch = mockStateManager();
    chartPanGesture.handlers.onTouchesDown(
      {
        changedTouches: [{ x: 10, y: 10 }],
        allTouches: [
          { x: 80, y: 60 },
          { x: 10, y: 10 },
        ],
      },
      secondTouch,
    );
    expect(secondTouch.failed).toBe(true);

    chartPanGesture.handlers.onBegin({ x: 80, y: 60 });
    expect(panActive.value).toBe(true);
    chartPanGesture.handlers.onUpdate({ translationX: 0, translationY: 10 });
    expect(readViewport(viewport)).toEqual({
      ...viewportValue,
      priceMin:
        viewportValue.priceMin + 10 * ((viewportValue.priceMax - viewportValue.priceMin) / frame.mainPane.height),
      priceMax:
        viewportValue.priceMax + 10 * ((viewportValue.priceMax - viewportValue.priceMin) / frame.mainPane.height),
    });
  });

  it('initializes owned viewport gestures from update when a platform delivers update before begin', () => {
    const owner = viewportGestureOwner();
    const panActive = shared(false);
    const priceScaleActive = shared(false);
    const timeScaleActive = shared(false);
    const panViewport = sharedViewport(viewportValue);
    const priceViewport = sharedViewport(viewportValue);
    const timeViewport = sharedViewport(viewportValue);
    const tradeLineRows = shared([]);
    const tradeLineActionZones = shared([]);
    const orderDragZones = shared([]);
    const beginPanInteraction = vi.fn();
    const beginPriceInteraction = vi.fn();
    const beginTimeInteraction = vi.fn();

    const chartPanGesture = createNativeChartPanGesture({
      beginNativeViewportInteraction: beginPanInteraction,
      cancelNativeViewportInteraction: () => {},
      chartPanGestureState: {
        active: panActive,
        indicatorPaneTarget: shared(null),
        paneDividerTarget: shared(null),
        paneDividerReleaseLocked: shared(false),
        sharedViewport: panViewport,
        startViewport: sharedViewport({ startTime: 0, endTime: 1, priceMin: 0, priceMax: 1 }),
        metrics: gestureMetrics(),
        priceAutoScale: priceAutoScale(),
        activeTimePerPixel: shared(0),
        activePricePerPixel: shared(0),
      },
      commitPanViewport: () => {},
      frame,
      orderDragZones,
      panActive,
      sharedViewport: panViewport,
      tradeLabelHeight: 18,
      tradeLineActionZones,
      tradeLineRows,
      viewportGestureOwner: owner,
    }) as any;

    const panDown = mockStateManager();
    chartPanGesture.handlers.onTouchesDown(
      { changedTouches: [{ x: 80, y: 60 }], allTouches: [{ x: 80, y: 60 }] },
      panDown,
    );
    expect(panDown.failed).toBe(false);
    expect(owner.owner.value).toBe('pan');
    chartPanGesture.handlers.onUpdate({ translationX: 0, translationY: 10 });
    expect(panActive.value).toBe(true);
    expect(beginPanInteraction).toHaveBeenCalledTimes(1);
    expect(readViewport(panViewport).priceMin).not.toBe(viewportValue.priceMin);
    chartPanGesture.handlers.onBegin({ x: 80, y: 60 });
    expect(beginPanInteraction).toHaveBeenCalledTimes(1);
    chartPanGesture.handlers.onEnd({ translationX: 0, translationY: 10 });
    chartPanGesture.handlers.onFinalize({}, true);

    const priceScaleGesture = createNativePriceScaleGesture({
      beginNativeViewportInteraction: beginPriceInteraction,
      cancelNativeViewportInteraction: () => {},
      commitPanViewport: () => {},
      frame,
      priceScaleActive,
      priceScaleGestureState: {
        active: priceScaleActive,
        sharedViewport: priceViewport,
        startViewport: sharedViewport({ startTime: 0, endTime: 1, priceMin: 0, priceMax: 1 }),
        priceAutoScale: priceAutoScale(),
        activeAnchorPrice: shared(0),
        indicatorPaneTarget: shared(null),
      },
      sharedViewport: priceViewport,
      viewportGestureOwner: owner,
    }) as any;
    const priceDown = mockStateManager();
    priceScaleGesture.handlers.onTouchesDown(
      {
        changedTouches: [{ x: frame.priceAxisHitLeft + 10, y: 80 }],
        allTouches: [{ x: frame.priceAxisHitLeft + 10, y: 80 }],
      },
      priceDown,
    );
    expect(priceDown.failed).toBe(false);
    expect(owner.owner.value).toBe('priceScale');
    priceScaleGesture.handlers.onUpdate({ y: 80, translationY: 10 });
    expect(priceScaleActive.value).toBe(true);
    expect(beginPriceInteraction).toHaveBeenCalledTimes(1);
    expect(readViewport(priceViewport).priceMin).not.toBe(viewportValue.priceMin);
    priceScaleGesture.handlers.onBegin({ y: 80 });
    expect(beginPriceInteraction).toHaveBeenCalledTimes(1);
    priceScaleGesture.handlers.onEnd({ translationY: 10 });
    priceScaleGesture.handlers.onFinalize({}, true);

    const timeScaleGesture = createNativeTimeScaleGesture({
      beginNativeViewportInteraction: beginTimeInteraction,
      cancelNativeViewportInteraction: () => {},
      commitPanViewport: () => {},
      frame,
      sharedViewport: timeViewport,
      timeScaleActive,
      timeScaleGestureState: {
        active: timeScaleActive,
        sharedViewport: timeViewport,
        startViewport: sharedViewport({ startTime: 0, endTime: 1, priceMin: 0, priceMax: 1 }),
        metrics: gestureMetrics(),
        priceAutoScale: priceAutoScale(),
        activeAnchorTime: shared(0),
      },
      viewportGestureOwner: owner,
    }) as any;
    const timeDown = mockStateManager();
    timeScaleGesture.handlers.onTouchesDown(
      { changedTouches: [{ x: 80, y: frame.timeAxisTop + 10 }], allTouches: [{ x: 80, y: frame.timeAxisTop + 10 }] },
      timeDown,
    );
    expect(timeDown.failed).toBe(false);
    expect(owner.owner.value).toBe('timeScale');
    timeScaleGesture.handlers.onUpdate({ translationX: 10 });
    expect(timeScaleActive.value).toBe(true);
    expect(beginTimeInteraction).toHaveBeenCalledTimes(1);
    expect(readViewport(timeViewport).startTime).not.toBe(viewportValue.startTime);
    timeScaleGesture.handlers.onBegin({});
    expect(beginTimeInteraction).toHaveBeenCalledTimes(1);
  });

  it('updates chart viewport from independent two-finger axis components', () => {
    const panActive = shared(false);
    const pinchActive = shared(false);
    const priceScaleActive = shared(false);
    const timeScaleActive = shared(false);
    const viewport = sharedViewport(viewportValue);
    const tradeLineRows = shared([]);
    const tradeLineActionZones = shared([]);
    const orderDragZones = shared([]);
    const commitPanViewport = vi.fn();
    const beginNativeViewportInteraction = vi.fn();
    const chartAxisPinchGesture = createNativeChartAxisPinchGesture({
      beginNativeViewportInteraction,
      bracketDragActive: shared(false),
      bracketDragInteractionState: createBracketDragState(),
      cancelNativeViewportInteraction: () => {},
      chartAxisPinchGestureState: {
        active: pinchActive,
        sharedViewport: viewport,
        startViewport: sharedViewport({ startTime: 0, endTime: 1, priceMin: 0, priceMax: 1 }),
        metrics: gestureMetrics(),
        priceAutoScale: priceAutoScale(),
        activeAnchorTime: shared(0),
        activeAnchorPrice: shared(0),
        activeStartSpanX: shared(0),
        activeStartSpanY: shared(0),
      },
      commitPanViewport,
      frame,
      orderDragState: createOrderDragState(),
      orderDragZones,
      panActive,
      pinchActive,
      priceScaleActive,
      sharedViewport: viewport,
      timeScaleActive,
      tradeLabelHeight: 18,
      tradeLineActionZones,
      tradeLineRows,
    }) as any;

    const initialTouch = mockStateManager();
    chartAxisPinchGesture.handlers.onTouchesDown(
      { changedTouches: [{ x: 60, y: 60 }], allTouches: [{ x: 60, y: 60 }] },
      initialTouch,
    );
    expect(initialTouch.activated).toBe(false);
    expect(pinchActive.value).toBe(false);

    const twoTouch = mockStateManager();
    chartAxisPinchGesture.handlers.onTouchesDown(
      {
        changedTouches: [{ x: 120, y: 100 }],
        allTouches: [
          { x: 60, y: 60 },
          { x: 120, y: 100 },
        ],
      },
      twoTouch,
    );
    expect(twoTouch.activated).toBe(true);
    expect(beginNativeViewportInteraction).toHaveBeenCalledTimes(1);
    expect(pinchActive.value).toBe(true);

    chartAxisPinchGesture.handlers.onTouchesMove({
      changedTouches: [{ x: 150, y: 90 }],
      allTouches: [
        { x: 30, y: 70 },
        { x: 150, y: 90 },
      ],
    });
    expect(readViewport(viewport).startTime).toBeCloseTo(1_175);
    expect(readViewport(viewport).endTime).toBeCloseTo(1_675);
    expect(readViewport(viewport).priceMin).toBeCloseTo(60_846.153846);
    expect(readViewport(viewport).priceMax).toBeCloseTo(64_846.153846);

    chartAxisPinchGesture.handlers.onTouchesUp(
      {
        numberOfTouches: 1,
        changedTouches: [{ x: 150, y: 90 }],
        allTouches: [{ x: 30, y: 70 }],
      },
      twoTouch,
    );
    expect(twoTouch.ended).toBe(true);
    expect(commitPanViewport).toHaveBeenCalledWith(
      expect.objectContaining({
        startTime: expect.any(Number),
        endTime: expect.any(Number),
        priceMin: expect.any(Number),
        priceMax: expect.any(Number),
      }),
    );
  });

  it('starts no axis pinch while a Scale grabber is held, and pinches again once it is let go', () => {
    const bracketScaleGrab = shared<unknown>({ count: 5 });
    const panActive = shared(false);
    const pinchActive = shared(false);
    const priceScaleActive = shared(false);
    const timeScaleActive = shared(false);
    const viewport = sharedViewport(viewportValue);
    const tradeLineRows = shared([]);
    const tradeLineActionZones = shared([]);
    const orderDragZones = shared([]);
    const commitPanViewport = vi.fn();
    const beginNativeViewportInteraction = vi.fn();
    const chartAxisPinchGesture = createNativeChartAxisPinchGesture({
      beginNativeViewportInteraction,
      bracketDragActive: shared(false),
      bracketDragInteractionState: createBracketDragState(),
      bracketScaleGrab: bracketScaleGrab as never,
      cancelNativeViewportInteraction: () => {},
      chartAxisPinchGestureState: {
        active: pinchActive,
        sharedViewport: viewport,
        startViewport: sharedViewport({ startTime: 0, endTime: 1, priceMin: 0, priceMax: 1 }),
        metrics: gestureMetrics(),
        priceAutoScale: priceAutoScale(),
        activeAnchorTime: shared(0),
        activeAnchorPrice: shared(0),
        activeStartSpanX: shared(0),
        activeStartSpanY: shared(0),
      },
      commitPanViewport,
      frame,
      orderDragState: createOrderDragState(),
      orderDragZones,
      panActive,
      pinchActive,
      priceScaleActive,
      sharedViewport: viewport,
      timeScaleActive,
      tradeLabelHeight: 18,
      tradeLineActionZones,
      tradeLineRows,
    }) as any;

    const touches = [
      { x: 60, y: 60 },
      { x: 120, y: 100 },
    ];
    const stateManager = mockStateManager();
    chartAxisPinchGesture.handlers.onTouchesDown({ changedTouches: [touches[1]], allTouches: touches }, stateManager);
    expect(stateManager.failed).toBe(true);
    expect(stateManager.activated).toBe(false);
    expect(beginNativeViewportInteraction).not.toHaveBeenCalled();

    bracketScaleGrab.value = null;
    const next = mockStateManager();
    chartAxisPinchGesture.handlers.onTouchesDown({ changedTouches: [touches[1]], allTouches: touches }, next);
    expect(next.failed).toBe(false);
    expect(next.activated).toBe(true);
  });

  it('leaves overlay control zones to overlay gesture owners instead of axis pinch touch starts', () => {
    const panActive = shared(false);
    const pinchActive = shared(false);
    const priceScaleActive = shared(false);
    const timeScaleActive = shared(false);
    const viewport = sharedViewport(viewportValue);
    const chartAxisPinchGesture = createNativeChartAxisPinchGesture({
      beginNativeViewportInteraction: () => {},
      bracketDragActive: shared(false),
      bracketDragInteractionState: createBracketDragState(),
      cancelNativeViewportInteraction: () => {},
      chartAxisPinchGestureState: {
        active: pinchActive,
        sharedViewport: viewport,
        startViewport: sharedViewport({ startTime: 0, endTime: 1, priceMin: 0, priceMax: 1 }),
        metrics: gestureMetrics(),
        priceAutoScale: priceAutoScale(),
        activeAnchorTime: shared(0),
        activeAnchorPrice: shared(0),
        activeStartSpanX: shared(0),
        activeStartSpanY: shared(0),
      },
      commitPanViewport: () => {},
      controlZones: [{ x1: 50, x2: 70, y1: 50, y2: 70 }],
      frame,
      orderDragState: createOrderDragState(),
      orderDragZones: shared([]),
      panActive,
      pinchActive,
      priceScaleActive,
      sharedViewport: viewport,
      timeScaleActive,
      tradeLabelHeight: 18,
      tradeLineActionZones: shared([]),
      tradeLineRows: shared([]),
    }) as any;

    const blocked = mockStateManager();
    chartAxisPinchGesture.handlers.onTouchesDown(
      {
        changedTouches: [{ x: 120, y: 100 }],
        allTouches: [
          { x: 60, y: 60 },
          { x: 120, y: 100 },
        ],
      },
      blocked,
    );

    expect(blocked.failed).toBe(true);
    expect(pinchActive.value).toBe(false);

    const centerOverlapAllowed = mockStateManager();
    chartAxisPinchGesture.handlers.onTouchesDown(
      {
        changedTouches: [{ x: 80, y: 80 }],
        allTouches: [
          { x: 30, y: 60 },
          { x: 90, y: 60 },
        ],
      },
      centerOverlapAllowed,
    );

    expect(centerOverlapAllowed.failed).toBe(false);
  });

  it('transitions an active chart pan into axis pinch when a second finger joins', () => {
    const panActive = shared(false);
    const pinchActive = shared(false);
    const priceScaleActive = shared(false);
    const timeScaleActive = shared(false);
    const viewport = sharedViewport(viewportValue);
    const panStartViewport = sharedViewport({ startTime: 0, endTime: 1, priceMin: 0, priceMax: 1 });
    const tradeLineRows = shared([]);
    const tradeLineActionZones = shared([]);
    const orderDragZones = shared([]);
    const beginNativeViewportInteraction = vi.fn();
    const chartPanGesture = createNativeChartPanGesture({
      beginNativeViewportInteraction,
      cancelNativeViewportInteraction: () => {},
      chartPanGestureState: {
        active: panActive,
        indicatorPaneTarget: shared(null),
        paneDividerTarget: shared(null),
        paneDividerReleaseLocked: shared(false),
        sharedViewport: viewport,
        startViewport: panStartViewport,
        metrics: gestureMetrics(),
        priceAutoScale: priceAutoScale(),
        activeTimePerPixel: shared(0),
        activePricePerPixel: shared(0),
      },
      commitPanViewport: () => {},
      frame,
      orderDragZones,
      panActive,
      sharedViewport: viewport,
      tradeLabelHeight: 18,
      tradeLineActionZones,
      tradeLineRows,
    }) as any;
    const chartAxisPinchGesture = createNativeChartAxisPinchGesture({
      beginNativeViewportInteraction,
      bracketDragActive: shared(false),
      bracketDragInteractionState: createBracketDragState(),
      cancelNativeViewportInteraction: () => {},
      chartAxisPinchGestureState: {
        active: pinchActive,
        sharedViewport: viewport,
        startViewport: panStartViewport,
        metrics: gestureMetrics(),
        priceAutoScale: priceAutoScale(),
        activeAnchorTime: shared(0),
        activeAnchorPrice: shared(0),
        activeStartSpanX: shared(0),
        activeStartSpanY: shared(0),
      },
      commitPanViewport: () => {},
      frame,
      orderDragState: createOrderDragState(),
      orderDragZones,
      panActive,
      pinchActive,
      priceScaleActive,
      sharedViewport: viewport,
      timeScaleActive,
      tradeLabelHeight: 18,
      tradeLineActionZones,
      tradeLineRows,
    }) as any;

    chartPanGesture.handlers.onBegin({ x: 80, y: 60 });
    chartPanGesture.handlers.onUpdate({ translationX: 10, translationY: 10 });
    const panViewport = readViewport(viewport);

    const secondTouch = mockStateManager();
    chartAxisPinchGesture.handlers.onTouchesDown(
      {
        changedTouches: [{ x: 120, y: 100 }],
        allTouches: [
          { x: 60, y: 60 },
          { x: 120, y: 100 },
        ],
      },
      secondTouch,
    );
    expect(secondTouch.activated).toBe(true);
    expect(panActive.value).toBe(false);
    expect(pinchActive.value).toBe(true);
    expect(readViewport(panStartViewport)).toEqual(panViewport);
    expect(beginNativeViewportInteraction).toHaveBeenCalledTimes(1);

    chartPanGesture.handlers.onFinalize({}, false);
    expect(readViewport(viewport)).toEqual(panViewport);
  });

  it('does not start axis pinch while trade-line drags are active', () => {
    const panActive = shared(false);
    const pinchActive = shared(false);
    const priceScaleActive = shared(false);
    const timeScaleActive = shared(false);
    const viewport = sharedViewport(viewportValue);
    const bracketDragActive = shared(true);
    const chartAxisPinchGesture = createNativeChartAxisPinchGesture({
      beginNativeViewportInteraction: () => {},
      bracketDragActive,
      bracketDragInteractionState: createBracketDragState(),
      cancelNativeViewportInteraction: () => {},
      chartAxisPinchGestureState: {
        active: pinchActive,
        sharedViewport: viewport,
        startViewport: sharedViewport({ startTime: 0, endTime: 1, priceMin: 0, priceMax: 1 }),
        metrics: gestureMetrics(),
        priceAutoScale: priceAutoScale(),
        activeAnchorTime: shared(0),
        activeAnchorPrice: shared(0),
        activeStartSpanX: shared(0),
        activeStartSpanY: shared(0),
      },
      commitPanViewport: () => {},
      frame,
      orderDragState: createOrderDragState(),
      orderDragZones: shared([]),
      panActive,
      pinchActive,
      priceScaleActive,
      sharedViewport: viewport,
      timeScaleActive,
      tradeLabelHeight: 18,
      tradeLineActionZones: shared([]),
      tradeLineRows: shared([]),
    }) as any;

    const bracketBlocked = mockStateManager();
    chartAxisPinchGesture.handlers.onTouchesDown(
      {
        changedTouches: [{ x: 120, y: 100 }],
        allTouches: [
          { x: 60, y: 60 },
          { x: 120, y: 100 },
        ],
      },
      bracketBlocked,
    );
    expect(bracketBlocked.failed).toBe(true);
    expect(pinchActive.value).toBe(false);

    bracketDragActive.value = false;
    const orderDragState = createOrderDragState(true);
    const orderBlockedGesture = createNativeChartAxisPinchGesture({
      beginNativeViewportInteraction: () => {},
      bracketDragActive,
      bracketDragInteractionState: createBracketDragState(),
      cancelNativeViewportInteraction: () => {},
      chartAxisPinchGestureState: {
        active: pinchActive,
        sharedViewport: viewport,
        startViewport: sharedViewport({ startTime: 0, endTime: 1, priceMin: 0, priceMax: 1 }),
        metrics: gestureMetrics(),
        priceAutoScale: priceAutoScale(),
        activeAnchorTime: shared(0),
        activeAnchorPrice: shared(0),
        activeStartSpanX: shared(0),
        activeStartSpanY: shared(0),
      },
      commitPanViewport: () => {},
      frame,
      orderDragState,
      orderDragZones: shared([]),
      panActive,
      pinchActive,
      priceScaleActive,
      sharedViewport: viewport,
      timeScaleActive,
      tradeLabelHeight: 18,
      tradeLineActionZones: shared([]),
      tradeLineRows: shared([]),
    }) as any;
    const orderBlocked = mockStateManager();
    orderBlockedGesture.handlers.onTouchesDown(
      {
        changedTouches: [{ x: 120, y: 100 }],
        allTouches: [
          { x: 60, y: 60 },
          { x: 120, y: 100 },
        ],
      },
      orderBlocked,
    );
    expect(orderBlocked.failed).toBe(true);
    expect(pinchActive.value).toBe(false);
  });

  it.each([
    'order:tp',
    'order:sl',
    'order:limit',
    'position:position',
    'priceLine:parent-tp',
    'priceLine:parent-sl',
    'overflow',
    'bare',
  ])('scales an axis drag over %s without amending an order', (tagId) => {
    const viewport = sharedViewport(viewportValue);
    const price = (viewportValue.priceMin + viewportValue.priceMax) / 2;
    const beginOrderMove = vi.fn();
    const commitOrderMove = vi.fn();
    const orderDragState = createOrderDragState();
    const gesture = createNativeOrderDragGesture({
      beginOrderMove,
      commitOrderMove,
      frame,
      orderDragState,
      orderDragZones: shared([
        { objectId: tagId.replace('order:', ''), price, x1: 40, x2: 220 },
        { objectId: 'neighbor', price, x1: 40, x2: 120 },
      ]),
      sharedViewport: viewport,
      tradeLabelHeight: 18,
      tradeLineActionZones: shared([]),
      tradeLineRows: shared([]),
      tradeLabelLayout: shared({
        axisTags: tagId === 'bare' ? [] : [{ id: tagId, centerY: 88, height: 18, trade: true }],
        staticPriceScale: null,
      }),
    }) as any;
    const touch = { x: frame.priceAxisRight - 5, y: 88 };
    const accepted = mockStateManager();
    gesture.handlers.onTouchesDown({ changedTouches: [touch], allTouches: [touch] }, accepted);
    // Even a stray activation callback must not acquire an order lease.
    gesture.handlers.onStart(touch);
    gesture.handlers.onUpdate({ translationY: 20 });
    gesture.handlers.onEnd({ translationX: 0, translationY: 20 }, true);
    expect(beginOrderMove).not.toHaveBeenCalled();
    expect(commitOrderMove).not.toHaveBeenCalled();
    expect(accepted.failed).toBe(true);

    const active = shared(false);
    const scale = createNativePriceScaleGesture({
      beginNativeViewportInteraction: vi.fn(),
      cancelNativeViewportInteraction: vi.fn(),
      commitPanViewport: vi.fn(),
      frame,
      priceScaleActive: active,
      priceScaleGestureState: {
        active,
        sharedViewport: viewport,
        startViewport: sharedViewport(viewportValue),
        priceAutoScale: priceAutoScale(),
        activeAnchorPrice: shared(0),
        indicatorPaneTarget: shared(null),
      },
      sharedViewport: viewport,
      viewportGestureOwner: viewportGestureOwner(),
    }) as any;
    const scaling = mockStateManager();
    scale.handlers.onTouchesDown({ changedTouches: [touch], allTouches: [touch] }, scaling);
    expect(scaling.failed).toBe(false);
    scale.handlers.onBegin(touch);
    scale.handlers.onUpdate({ y: touch.y + 20, translationY: 20 });
    scale.handlers.onEnd({ translationY: 20 });
    expect(readViewport(viewport).priceMax - readViewport(viewport).priceMin).not.toBeCloseTo(
      viewportValue.priceMax - viewportValue.priceMin,
    );
    expect(commitOrderMove).not.toHaveBeenCalled();
  });

  it.each(['tp', 'sl'] as const)('never amends an attached %s from its axis tag', (actionType) => {
    const viewport = sharedViewport(viewportValue);
    const beginBracketMove = vi.fn();
    const commitBracketMove = vi.fn();
    const touch = { x: frame.priceAxisHitLeft, y: 88 };
    const gesture = createNativeBracketDragGesture({
      beginBracketMove,
      commitBracketMove,
      clearNativeBracketDrag: vi.fn(),
      bracketDragInteractionState: createBracketDragState(),
      frame,
      sharedViewport: viewport,
      tradeLabelHeight: 18,
      tradeLineRows: shared([]),
      tradeLineActionZones: shared([
        {
          objectType: 'order',
          objectId: 'parent',
          actionType,
          price: 63000,
          entryPrice: 62500,
          dragPrice: 63000,
          partialEnabled: false,
          positionNotional: 0,
          positionIsLong: true,
          color: '#00c878',
          lineColor: '#00c878',
          x1: 0,
          x2: 220,
          lineDrag: true,
        },
      ]),
      tradeLabelLayout: shared({
        axisTags: [
          {
            id: `priceLine:parent-${actionType}`,
            ownerTagId: 'order:parent',
            centerY: 88,
            height: 18,
            trade: true,
          },
        ],
        staticPriceScale: null,
      }),
    }) as any;
    const admitted = mockStateManager();
    gesture.handlers.onTouchesDown({ changedTouches: [touch], allTouches: [touch] }, admitted);
    gesture.handlers.onBegin(touch);
    gesture.handlers.onUpdate({ translationX: 0, translationY: 20 });
    gesture.handlers.onEnd({ translationX: 0, translationY: 20 }, true);
    expect(beginBracketMove).not.toHaveBeenCalled();
    expect(commitBracketMove).not.toHaveBeenCalled();
    expect(admitted.failed).toBe(true);
  });

  it('does not commit an order move from touch-down without pan activation', () => {
    const viewport = sharedViewport(viewportValue);
    const centerY = 88;
    const price =
      viewportValue.priceMax -
      ((centerY - frame.mainPane.top) / frame.mainPane.height) * (viewportValue.priceMax - viewportValue.priceMin);
    const tradeLineRows = shared([{ objectType: 'order' as const, objectId: 'order-1', price }]);
    const orderDragZones = shared([{ objectId: 'order-1', price, x1: 40, x2: 120 }]);
    const tradeLineActionZones = shared([]);
    const commitOrderMove = vi.fn();
    const beginOrderMove = vi.fn();
    const orderDragState = createOrderDragState();
    const orderDragGesture = createNativeOrderDragGesture({
      commitOrderMove,
      beginOrderMove,
      frame,
      orderDragState,
      orderDragZones,
      sharedViewport: viewport,
      tradeLabelHeight: 18,
      tradeLineActionZones,
      tradeLineRows,
    }) as any;

    const accepted = mockStateManager();
    orderDragGesture.handlers.onTouchesDown(
      { changedTouches: [{ x: 80, y: centerY }], allTouches: [{ x: 80, y: centerY }] },
      accepted,
    );
    expect(accepted.failed).toBe(false);
    expect(beginOrderMove).not.toHaveBeenCalled();

    orderDragGesture.handlers.onEnd({ translationX: 0, translationY: 0 }, true);
    expect(commitOrderMove).not.toHaveBeenCalled();

    orderDragGesture.handlers.onTouchesDown(
      { changedTouches: [{ x: 80, y: centerY }], allTouches: [{ x: 80, y: centerY }] },
      mockStateManager(),
    );
    orderDragGesture.handlers.onStart({ x: 80, y: centerY });
    expect(beginOrderMove).toHaveBeenCalledWith('order-1', expect.objectContaining({ sequence: 2 }));
    orderDragGesture.handlers.onUpdate({ translationY: 3 });
    orderDragGesture.handlers.onEnd({ translationX: 0, translationY: 3 }, true);
    expect(commitOrderMove).not.toHaveBeenCalled();
    expect(orderDragState.active.value).toBe(false);
    expect(orderDragState.activeObjectId.value).toBe('');

    orderDragGesture.handlers.onTouchesDown(
      { changedTouches: [{ x: 80, y: centerY }], allTouches: [{ x: 80, y: centerY }] },
      mockStateManager(),
    );
    orderDragGesture.handlers.onStart({ x: 80, y: centerY });
    orderDragGesture.handlers.onUpdate({ translationY: 8 });
    orderDragGesture.handlers.onEnd({ translationX: 0, translationY: 8 }, true);
    expect(commitOrderMove).toHaveBeenCalledWith(
      'order-1',
      expect.any(Number),
      expect.objectContaining({ sequence: 3 }),
    );
    expect(beginOrderMove.mock.invocationCallOrder[0]).toBeLessThan(commitOrderMove.mock.invocationCallOrder[0]);
  });

  // Past the pane the drag still has a price, one beyond the scale the trader sees.
  it.each([
    ['above', -1],
    ['below', 1],
  ])('moves no order or TP/SL dropped %s the visible price scale', (_name, direction) => {
    const viewport = sharedViewport(viewportValue);
    const centerY = frame.mainPane.top + frame.mainPane.height / 2;
    const price = (viewportValue.priceMin + viewportValue.priceMax) / 2;
    const touch = { x: 80, y: centerY };
    const onScale = direction * (frame.mainPane.height / 2 - 4);
    const offScale = direction * (frame.mainPane.height / 2 + 4);
    const commitOrderMove = vi.fn();
    const orderDragState = createOrderDragState();
    const order = createNativeOrderDragGesture({
      beginOrderMove: vi.fn(),
      commitOrderMove,
      frame,
      orderDragState,
      orderDragZones: shared([{ objectId: 'order-1', price, x1: 40, x2: 120 }]),
      sharedViewport: viewport,
      tradeLabelHeight: 18,
      tradeLineActionZones: shared([]),
      tradeLineRows: shared([{ objectType: 'order' as const, objectId: 'order-1', price }]),
    }) as any;
    const commitBracketMove = vi.fn();
    const holdBracketScale = vi.fn();
    const bracketDragInteractionState = createBracketDragState();
    const bracket = createNativeBracketDragGesture({
      beginBracketMove: vi.fn(),
      bracketDragInteractionState,
      clearNativeBracketDrag: vi.fn(),
      commitBracketMove,
      holdBracketScale,
      frame,
      sharedViewport: viewport,
      tradeLabelHeight: 18,
      tradeLineActionZones: shared([
        {
          objectType: 'position' as const,
          objectId: 'position-1',
          actionType: 'tp' as const,
          price,
          entryPrice: price,
          dragPrice: price,
          partialEnabled: false,
          positionNotional: 0,
          positionIsLong: true,
          color: '#00a8d8',
          lineColor: '#00a8d8',
          x1: 40,
          x2: 120,
        },
      ]),
      tradeLineRows: shared([{ objectType: 'position' as const, objectId: 'position-1', price }]),
    }) as any;
    const drop = (gesture: any, translationY: number) => {
      gesture.handlers.onTouchesDown({ changedTouches: [touch], allTouches: [touch] }, mockStateManager());
      gesture.handlers.onBegin?.(touch);
      gesture.handlers.onStart(touch);
      gesture.handlers.onUpdate({ translationX: 0, translationY });
      gesture.handlers.onEnd({ translationX: 0, translationY }, true);
      gesture.handlers.onFinalize({}, true);
    };

    drop(order, offScale);
    expect(commitOrderMove).not.toHaveBeenCalled();
    expect(orderDragState.active.value).toBe(false);
    expect(orderDragState.activeObjectId.value).toBe('');
    drop(order, onScale);
    expect(commitOrderMove).toHaveBeenCalledTimes(1);

    drop(bracket, offScale);
    expect(commitBracketMove).not.toHaveBeenCalled();
    expect(holdBracketScale).not.toHaveBeenCalled();
    expect(bracketDragInteractionState.active.value).toBe(false);
    expect(bracketDragInteractionState.activeObjectId.value).toBe('');
    drop(bracket, onScale);
    expect(commitBracketMove).toHaveBeenCalledTimes(1);
  });

  // Review B on #1573: a second finger cancels an active pan, and RNGH delivers onEnd(success=false)
  // before onFinalize(false). The end used to ignore success and commit the travelled distance.
  it('never commits an order move from a cancelled pan', () => {
    const viewport = sharedViewport(viewportValue);
    const centerY = 88;
    const price =
      viewportValue.priceMax -
      ((centerY - frame.mainPane.top) / frame.mainPane.height) * (viewportValue.priceMax - viewportValue.priceMin);
    const commitOrderMove = vi.fn();
    const orderDragState = createOrderDragState();
    const orderDragGesture = createNativeOrderDragGesture({
      commitOrderMove,
      beginOrderMove: vi.fn(),
      frame,
      orderDragState,
      orderDragZones: shared([{ objectId: 'order-1', price, x1: 40, x2: 120 }]),
      sharedViewport: viewport,
      tradeLabelHeight: 18,
      tradeLineActionZones: shared([]),
      tradeLineRows: shared([{ objectType: 'order' as const, objectId: 'order-1', price }]),
    }) as any;
    const drag = (success: boolean) => {
      orderDragGesture.handlers.onTouchesDown(
        { changedTouches: [{ x: 80, y: centerY }], allTouches: [{ x: 80, y: centerY }] },
        mockStateManager(),
      );
      orderDragGesture.handlers.onStart({ x: 80, y: centerY });
      orderDragGesture.handlers.onUpdate({ translationY: 20 });
      orderDragGesture.handlers.onEnd({ translationX: 0, translationY: 20 }, success);
      orderDragGesture.handlers.onFinalize({}, success);
    };

    drag(false);
    expect(commitOrderMove).not.toHaveBeenCalled();
    expect(orderDragState.active.value).toBe(false);
    expect(orderDragState.activeObjectId.value).toBe('');

    drag(true);
    expect(commitOrderMove).toHaveBeenCalledTimes(1);
  });

  it('refuses retained pre-upgrade state without throwing or issuing an edit', () => {
    const state = createOrderDragState(true);
    delete state.touchArmed;
    delete state.touchObjectId;
    delete state.touchSequence;
    delete state.touchStartedAt;
    const begin = vi.fn(),
      commit = vi.fn(),
      manager = mockStateManager();
    const gesture = createNativeOrderDragGesture({
      beginOrderMove: begin,
      commitOrderMove: commit,
      frame,
      orderDragState: state,
      sharedViewport: sharedViewport(viewportValue),
      orderDragZones: shared([]),
      tradeLineRows: shared([]),
      tradeLineActionZones: shared([]),
      tradeLabelHeight: 18,
    }) as any;
    expect(() => {
      gesture.handlers.onTouchesDown({ changedTouches: [{ x: 80, y: 88 }], allTouches: [{ x: 80, y: 88 }] }, manager);
      gesture.handlers.onStart({ x: 80, y: 88 });
      gesture.handlers.onUpdate({ translationY: 8 });
      gesture.handlers.onEnd({ translationY: 8 }, true);
      gesture.handlers.onFinalize({}, false);
    }).not.toThrow();
    expect(manager.failed).toBe(true);
    expect(begin).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
    expect(state.active.value).toBe(false);
  });

  it('selects row-only order touches without starting an order move', () => {
    const viewport = sharedViewport(viewportValue);
    const centerY = 88;
    const price =
      viewportValue.priceMax -
      ((centerY - frame.mainPane.top) / frame.mainPane.height) * (viewportValue.priceMax - viewportValue.priceMin);
    const tradeLineRows = shared([{ objectType: 'order' as const, objectId: 'order-1', price, x1: 20, x2: 220 }]);
    const orderDragZones = shared([{ objectId: 'order-1', price, x1: 40, x2: 120 }]);
    const tradeLineActionZones = shared([]);
    const commitOrderMove = vi.fn();
    const onSelectTradeLine = vi.fn();
    const orderDragState = createOrderDragState();
    const orderDragGesture = createNativeOrderDragGesture({
      beginOrderMove: () => {},
      commitOrderMove,
      frame,
      onSelectTradeLine,
      orderDragState,
      orderDragZones,
      sharedViewport: viewport,
      tradeLabelHeight: 18,
      tradeLineActionZones,
      tradeLineRows,
    }) as any;

    const rowOnly = mockStateManager();
    orderDragGesture.handlers.onTouchesDown(
      { changedTouches: [{ x: 160, y: centerY }], allTouches: [{ x: 160, y: centerY }] },
      rowOnly,
    );

    expect(onSelectTradeLine).toHaveBeenCalledWith('order', 'order-1');
    expect(rowOnly.failed).toBe(true);
    expect(orderDragState.active.value).toBe(false);
    expect(commitOrderMove).not.toHaveBeenCalled();
  });

  it('refuses a bracket drag on retained state without its touch lease values', () => {
    const viewport = sharedViewport(viewportValue);
    const centerY = 88;
    const price =
      viewportValue.priceMax -
      ((centerY - frame.mainPane.top) / frame.mainPane.height) * (viewportValue.priceMax - viewportValue.priceMin);
    const state = createBracketDragState();
    delete state.touchSequence;
    delete state.touchStartedAt;
    const begin = vi.fn(),
      commit = vi.fn(),
      manager = mockStateManager();
    const gesture = createNativeBracketDragGesture({
      beginBracketMove: begin,
      bracketDragInteractionState: state,
      clearNativeBracketDrag: vi.fn(),
      commitBracketMove: commit,
      frame,
      sharedViewport: viewport,
      tradeLabelHeight: 18,
      tradeLineActionZones: shared([
        {
          objectType: 'order' as const,
          objectId: 'order-1',
          actionType: 'tp' as const,
          price,
          entryPrice: price,
          dragPrice: price + 10,
          partialEnabled: false,
          positionNotional: 0,
          positionIsLong: true,
          color: '#00bcd4',
          lineColor: '#00bcd4',
          x1: 130,
          x2: 156,
        },
      ]),
      tradeLineRows: shared([{ objectType: 'order' as const, objectId: 'order-1', price }]),
    }) as any;
    expect(() => {
      gesture.handlers.onTouchesDown(
        { changedTouches: [{ x: 140, y: centerY }], allTouches: [{ x: 140, y: centerY }] },
        manager,
      );
      gesture.handlers.onBegin({ x: 140, y: centerY });
      gesture.handlers.onUpdate({ translationX: 0, translationY: -8 });
      gesture.handlers.onEnd({ translationX: 0, translationY: -8 }, true);
      gesture.handlers.onFinalize({}, false);
    }).not.toThrow();
    expect(manager.failed).toBe(true);
    expect(begin).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
  });

  // #1594 review: the TP/SL drag claims its bracket at touch-down, and when it hears the touch
  // before the canvas tap, the tap's touch-down target must not read that claim as a drag in
  // progress, or the button resolves differently at lift and the press does nothing.
  it.each([
    ['bracketFirst', 'bracketEndFirst'],
    ['bracketFirst', 'tapEndFirst'],
    ['tapFirst', 'bracketEndFirst'],
    ['tapFirst', 'tapEndFirst'],
  ] as const)('a still tap on a TP button reaches its action (down %s, lift %s)', (order, liftOrder) => {
    const viewport = sharedViewport(viewportValue);
    const centerY = 88;
    const price =
      viewportValue.priceMax -
      ((centerY - frame.mainPane.top) / frame.mainPane.height) * (viewportValue.priceMax - viewportValue.priceMin);
    const tradeLineRows = shared([{ objectType: 'position' as const, objectId: 'position-1', price }]);
    const tradeLineActionZones = shared([
      {
        objectType: 'position' as const,
        objectId: 'position-1',
        actionType: 'tp' as const,
        price,
        entryPrice: price,
        dragPrice: price + 10,
        partialEnabled: false,
        positionNotional: 0,
        positionIsLong: true,
        color: '#00bcd4',
        lineColor: '#00bcd4',
        x1: 130,
        x2: 156,
      },
    ]);
    const bracketDragInteractionState = createBracketDragState();
    const bracketDragGesture = createNativeBracketDragGesture({
      beginBracketMove: vi.fn(),
      bracketDragInteractionState,
      clearNativeBracketDrag: vi.fn(),
      commitBracketMove: vi.fn(),
      frame,
      sharedViewport: viewport,
      tradeLabelHeight: 18,
      tradeLineActionZones,
      tradeLineRows,
    }) as any;
    const commitTradeLineAction = vi.fn();
    const canvasTapGesture = createNativeCanvasTapGesture(
      canvasTapInput({
        bracketDragState: bracketDragInteractionState,
        commitTradeLineAction,
        frame,
        sharedViewport: viewport,
        tradeLineActionZones,
        tradeLineRows,
      }),
    ) as any;
    const touch = { changedTouches: [{ x: 140, y: centerY }], allTouches: [{ x: 140, y: centerY }] };
    const bracketDown = () => {
      bracketDragGesture.handlers.onTouchesDown(touch, mockStateManager());
      bracketDragGesture.handlers.onBegin({ x: 140, y: centerY });
    };
    if (order === 'bracketFirst') {
      bracketDown();
      canvasTapGesture.handlers.onTouchesDown(touch, mockStateManager());
    } else {
      canvasTapGesture.handlers.onTouchesDown(touch, mockStateManager());
      bracketDown();
    }
    // A still press: the pan never activates, and finalizes as the finger lifts.
    const bracketFinalize = () => bracketDragGesture.handlers.onFinalize({}, false);
    const tapEnd = () => canvasTapGesture.handlers.onEnd({ x: 140, y: centerY }, true);
    if (liftOrder === 'bracketEndFirst') {
      bracketFinalize();
      tapEnd();
    } else {
      tapEnd();
      bracketFinalize();
    }

    expect(commitTradeLineAction).toHaveBeenCalledWith('position', 'position-1', 'tp');
  });

  // #1594 review: the tap allows 8 pt, the bracket drag commits past 5. A 7 pt TP drag is a
  // move, and its tap must not also fire the button, whichever gesture hears the lift first.
  it.each(['bracketEndFirst', 'tapEndFirst'] as const)('a 7 pt TP drag moves the bracket and presses nothing (%s)', (order) => {
    const viewport = sharedViewport(viewportValue);
    const centerY = 88;
    const price =
      viewportValue.priceMax -
      ((centerY - frame.mainPane.top) / frame.mainPane.height) * (viewportValue.priceMax - viewportValue.priceMin);
    const tradeLineRows = shared([{ objectType: 'position' as const, objectId: 'position-1', price }]);
    const tradeLineActionZones = shared([
      {
        objectType: 'position' as const,
        objectId: 'position-1',
        actionType: 'tp' as const,
        price,
        entryPrice: price,
        dragPrice: price + 10,
        partialEnabled: false,
        positionNotional: 0,
        positionIsLong: true,
        color: '#00bcd4',
        lineColor: '#00bcd4',
        x1: 130,
        x2: 156,
      },
    ]);
    const bracketDragInteractionState = createBracketDragState();
    const commitBracketMove = vi.fn();
    const bracketDragGesture = createNativeBracketDragGesture({
      beginBracketMove: vi.fn(),
      bracketDragInteractionState,
      clearNativeBracketDrag: vi.fn(),
      commitBracketMove,
      frame,
      sharedViewport: viewport,
      tradeLabelHeight: 18,
      tradeLineActionZones,
      tradeLineRows,
    }) as any;
    const commitTradeLineAction = vi.fn();
    const canvasTapGesture = createNativeCanvasTapGesture(
      canvasTapInput({
        bracketDragState: bracketDragInteractionState,
        commitTradeLineAction,
        frame,
        sharedViewport: viewport,
        tradeLineActionZones,
        tradeLineRows,
      }),
    ) as any;
    const touch = { changedTouches: [{ x: 140, y: centerY }], allTouches: [{ x: 140, y: centerY }] };
    bracketDragGesture.handlers.onTouchesDown(touch, mockStateManager());
    bracketDragGesture.handlers.onBegin({ x: 140, y: centerY });
    canvasTapGesture.handlers.onTouchesDown(touch, mockStateManager());
    bracketDragGesture.handlers.onStart?.({ x: 140, y: centerY - 2 });
    bracketDragGesture.handlers.onUpdate({ translationX: 0, translationY: -7 });
    const bracketEnd = () => {
      bracketDragGesture.handlers.onEnd({ translationX: 0, translationY: -7 }, true);
      bracketDragGesture.handlers.onFinalize({}, true);
    };
    const tapEnd = () => canvasTapGesture.handlers.onEnd({ x: 140, y: centerY - 7 }, true);
    if (order === 'bracketEndFirst') {
      bracketEnd();
      tapEnd();
    } else {
      tapEnd();
      bracketEnd();
    }

    expect(commitBracketMove).toHaveBeenCalledTimes(1);
    expect(commitTradeLineAction).not.toHaveBeenCalled();
  });

  // #1594 review: on Android the lift's own travel reaches the pan's onEnd translation but no
  // onUpdate, so a drag whose last update sat under the commit distance can still commit at lift.
  // Whichever gesture hears the lift first owns the touch: exactly one action, never both.
  it.each(['bracketEndFirst', 'tapEndFirst'] as const)(
    'a TP drag that crosses the commit distance only at lift does one thing (%s)',
    (order) => {
      const viewport = sharedViewport(viewportValue);
      const centerY = 88;
      const price =
        viewportValue.priceMax -
        ((centerY - frame.mainPane.top) / frame.mainPane.height) * (viewportValue.priceMax - viewportValue.priceMin);
      const tradeLineRows = shared([{ objectType: 'position' as const, objectId: 'position-1', price }]);
      const tradeLineActionZones = shared([
        {
          objectType: 'position' as const,
          objectId: 'position-1',
          actionType: 'tp' as const,
          price,
          entryPrice: price,
          dragPrice: price + 10,
          partialEnabled: false,
          positionNotional: 0,
          positionIsLong: true,
          color: '#00bcd4',
          lineColor: '#00bcd4',
          x1: 130,
          x2: 156,
        },
      ]);
      const bracketDragInteractionState = createBracketDragState();
      const commitBracketMove = vi.fn();
      const bracketDragGesture = createNativeBracketDragGesture({
        beginBracketMove: vi.fn(),
        bracketDragInteractionState,
        clearNativeBracketDrag: vi.fn(),
        commitBracketMove,
        frame,
        sharedViewport: viewport,
        tradeLabelHeight: 18,
        tradeLineActionZones,
        tradeLineRows,
      }) as any;
      const commitTradeLineAction = vi.fn();
      const canvasTapGesture = createNativeCanvasTapGesture(
        canvasTapInput({
          bracketDragState: bracketDragInteractionState,
          commitTradeLineAction,
          frame,
          sharedViewport: viewport,
          tradeLineActionZones,
          tradeLineRows,
        }),
      ) as any;
      const touch = { changedTouches: [{ x: 140, y: centerY }], allTouches: [{ x: 140, y: centerY }] };
      bracketDragGesture.handlers.onTouchesDown(touch, mockStateManager());
      bracketDragGesture.handlers.onBegin({ x: 140, y: centerY });
      canvasTapGesture.handlers.onTouchesDown(touch, mockStateManager());
      bracketDragGesture.handlers.onStart?.({ x: 140, y: centerY - 2 });
      bracketDragGesture.handlers.onUpdate({ translationX: 0, translationY: -4.5 });
      const bracketEnd = () => {
        bracketDragGesture.handlers.onEnd({ translationX: 0, translationY: -6 }, true);
        bracketDragGesture.handlers.onFinalize({}, true);
      };
      const tapEnd = () => canvasTapGesture.handlers.onEnd({ x: 140, y: centerY - 6 }, true);
      if (order === 'bracketEndFirst') {
        bracketEnd();
        tapEnd();
      } else {
        tapEnd();
        bracketEnd();
      }

      expect(commitBracketMove.mock.calls.length + commitTradeLineAction.mock.calls.length).toBe(1);
    },
  );

  // A committed TP/SL drag's preview holds its own line's buttons, not every line's.
  it('a TP preview on one line leaves another line\'s button pressable', () => {
    const viewport = sharedViewport(viewportValue);
    const centerY = 88;
    const price =
      viewportValue.priceMax -
      ((centerY - frame.mainPane.top) / frame.mainPane.height) * (viewportValue.priceMax - viewportValue.priceMin);
    const tradeLineRows = shared([{ objectType: 'position' as const, objectId: 'position-1', price }]);
    const tradeLineActionZones = shared([
      {
        objectType: 'position' as const,
        objectId: 'position-1',
        actionType: 'tp' as const,
        price,
        entryPrice: price,
        dragPrice: price + 10,
        partialEnabled: false,
        positionNotional: 0,
        positionIsLong: true,
        color: '#00bcd4',
        lineColor: '#00bcd4',
        x1: 130,
        x2: 156,
      },
    ]);
    const bracketDragInteractionState = createBracketDragState();
    bracketDragInteractionState.activeObjectId.value = 'order-9';
    bracketDragInteractionState.activeObjectType.value = 'order';
    const commitTradeLineAction = vi.fn();
    const canvasTapGesture = createNativeCanvasTapGesture(
      canvasTapInput({
        bracketDragState: bracketDragInteractionState,
        commitTradeLineAction,
        frame,
        sharedViewport: viewport,
        tradeLineActionZones,
        tradeLineRows,
      }),
    ) as any;
    const touch = { changedTouches: [{ x: 140, y: centerY }], allTouches: [{ x: 140, y: centerY }] };
    canvasTapGesture.handlers.onTouchesDown(touch, mockStateManager());
    canvasTapGesture.handlers.onEnd({ x: 140, y: centerY }, true);

    expect(commitTradeLineAction).toHaveBeenCalledWith('position', 'position-1', 'tp');
  });

  it('does not clear bracket drag state from a TP or SL tap without pan begin', () => {
    const viewport = sharedViewport(viewportValue);
    const centerY = 88;
    const price =
      viewportValue.priceMax -
      ((centerY - frame.mainPane.top) / frame.mainPane.height) * (viewportValue.priceMax - viewportValue.priceMin);
    const tradeLineRows = shared([{ objectType: 'position' as const, objectId: 'position-1', price }]);
    const tradeLineActionZones = shared([
      {
        objectType: 'position' as const,
        objectId: 'position-1',
        actionType: 'tp' as const,
        price,
        entryPrice: price,
        dragPrice: price + 10,
        partialEnabled: false,
        positionNotional: 0,
        positionIsLong: true,
        color: '#00bcd4',
        x1: 130,
        x2: 156,
      },
    ]);
    const clearNativeBracketDrag = vi.fn();
    const commitBracketMove = vi.fn();
    const bracketDragInteractionState = createBracketDragState();
    const bracketDragGesture = createNativeBracketDragGesture({
      beginBracketMove: vi.fn(),
      bracketDragInteractionState,
      clearNativeBracketDrag,
      commitBracketMove,
      frame,
      sharedViewport: viewport,
      tradeLabelHeight: 18,
      tradeLineActionZones,
      tradeLineRows,
    }) as any;

    const accepted = mockStateManager();
    bracketDragGesture.handlers.onTouchesDown(
      { changedTouches: [{ x: 140, y: centerY }], allTouches: [{ x: 140, y: centerY }] },
      accepted,
    );
    expect(accepted.failed).toBe(false);

    bracketDragGesture.handlers.onEnd({ translationX: 0, translationY: 0 }, true);
    expect(clearNativeBracketDrag).not.toHaveBeenCalled();
    expect(commitBracketMove).not.toHaveBeenCalled();

    bracketDragGesture.handlers.onBegin({ x: 140, y: centerY });
    bracketDragGesture.handlers.onUpdate({ translationX: 3, translationY: 3 });
    bracketDragGesture.handlers.onEnd({ translationX: 3, translationY: 3 }, true);
    expect(clearNativeBracketDrag).not.toHaveBeenCalled();
    expect(commitBracketMove).not.toHaveBeenCalled();
    expect(bracketDragInteractionState.active.value).toBe(false);
    expect(bracketDragInteractionState.activeObjectId.value).toBe('');

    bracketDragGesture.handlers.onBegin({ x: 140, y: centerY });
    bracketDragGesture.handlers.onUpdate({ translationX: 0, translationY: -8 });
    bracketDragGesture.handlers.onEnd({ translationX: 0, translationY: -8 }, true);
    expect(clearNativeBracketDrag).not.toHaveBeenCalled();
    expect(commitBracketMove).toHaveBeenCalledWith('position', 'position-1', 'tp', expect.any(Number), undefined, {
      sequence: bracketDragInteractionState.touchSequence!.value,
      startedAt: bracketDragInteractionState.touchStartedAt!.value,
    });
    // The gesture ends, the preview does not. `active` falls so axis pinch, the
    // TP/SL tap targets and this gesture's own touch guard are free again, while
    // `activeObjectId` keeps the preview on screen until the projection carries
    // the optimistic price. Clearing both here left a blank frame between the
    // preview dying on the UI thread and commitBracketMove landing on the JS one.
    expect(bracketDragInteractionState.active.value).toBe(false);
    expect(bracketDragInteractionState.activeObjectId.value).toBe('position-1');
  });

  // TEAL-220 review: a held static projection draws every trade line at its own price and
  // nothing moves it, and a drag would price itself off the live scale. A drag that begins
  // there commits a price the user never saw, so neither drag starts while one is held.
  it('starts no order or TP/SL drag while a data load holds a static projection', () => {
    const viewport = sharedViewport(viewportValue);
    const centerY = 88;
    const price =
      viewportValue.priceMax -
      ((centerY - frame.mainPane.top) / frame.mainPane.height) * (viewportValue.priceMax - viewportValue.priceMin);
    const tradeLabelLayout = shared({
      labels: [],
      staticPriceScale: {
        top: frame.mainPane.top,
        height: frame.mainPane.height,
        priceMin: viewportValue.priceMin,
        priceMax: viewportValue.priceMax,
      },
    });
    const beginOrderMove = vi.fn();
    const onSelectTradeLine = vi.fn();
    const orderDragGesture = createNativeOrderDragGesture({
      beginOrderMove,
      commitOrderMove: vi.fn(),
      frame,
      onSelectTradeLine,
      orderDragState: createOrderDragState(),
      orderDragZones: shared([{ objectId: 'order-1', price, x1: 40, x2: 120 }]),
      sharedViewport: viewport,
      tradeLabelHeight: 18,
      tradeLabelLayout,
      tradeLineActionZones: shared([]),
      tradeLineRows: shared([{ objectType: 'order' as const, objectId: 'order-1', price, x1: 40, x2: 120 }]),
    }) as any;
    const orderTouch = mockStateManager();
    orderDragGesture.handlers.onTouchesDown(
      { changedTouches: [{ x: 80, y: centerY }], allTouches: [{ x: 80, y: centerY }] },
      orderTouch,
    );
    orderDragGesture.handlers.onStart({ x: 80, y: centerY });
    expect(orderTouch.failed).toBe(true);
    expect(beginOrderMove).not.toHaveBeenCalled();
    // The label still answers to a touch: it selects the line it is drawn on.
    expect(onSelectTradeLine).toHaveBeenCalledWith('order', 'order-1');

    const beginBracketMove = vi.fn();
    const bracketDragGesture = createNativeBracketDragGesture({
      beginBracketMove,
      bracketDragInteractionState: createBracketDragState(),
      clearNativeBracketDrag: vi.fn(),
      commitBracketMove: vi.fn(),
      frame,
      sharedViewport: viewport,
      tradeLabelHeight: 18,
      tradeLabelLayout,
      tradeLineActionZones: shared([
        {
          objectType: 'position' as const,
          objectId: 'position-1',
          actionType: 'tp' as const,
          price,
          entryPrice: price,
          dragPrice: price + 10,
          partialEnabled: false,
          positionNotional: 0,
          positionIsLong: true,
          color: '#00bcd4',
          x1: 130,
          x2: 156,
        },
      ]),
      tradeLineRows: shared([{ objectType: 'position' as const, objectId: 'position-1', price }]),
    }) as any;
    const bracketTouch = mockStateManager();
    bracketDragGesture.handlers.onTouchesDown(
      { changedTouches: [{ x: 140, y: centerY }], allTouches: [{ x: 140, y: centerY }] },
      bracketTouch,
    );
    bracketDragGesture.handlers.onBegin({ x: 140, y: centerY });
    expect(bracketTouch.failed).toBe(true);
    expect(beginBracketMove).not.toHaveBeenCalled();
  });

  it('never commits a TP/SL move from a cancelled pan', () => {
    const viewport = sharedViewport(viewportValue);
    const centerY = 88;
    const price =
      viewportValue.priceMax -
      ((centerY - frame.mainPane.top) / frame.mainPane.height) * (viewportValue.priceMax - viewportValue.priceMin);
    const commitBracketMove = vi.fn();
    const bracketDragInteractionState = createBracketDragState();
    const bracketDragGesture = createNativeBracketDragGesture({
      beginBracketMove: vi.fn(),
      bracketDragInteractionState,
      clearNativeBracketDrag: vi.fn(),
      commitBracketMove,
      frame,
      sharedViewport: viewport,
      tradeLabelHeight: 18,
      tradeLineActionZones: shared([
        {
          objectType: 'position' as const,
          objectId: 'position-1',
          actionType: 'tp' as const,
          price,
          entryPrice: price,
          dragPrice: price + 10,
          partialEnabled: false,
          positionNotional: 0,
          positionIsLong: true,
          color: '#00bcd4',
          x1: 130,
          x2: 156,
        },
      ]),
      tradeLineRows: shared([{ objectType: 'position' as const, objectId: 'position-1', price }]),
    }) as any;
    const drag = (success: boolean) => {
      bracketDragGesture.handlers.onTouchesDown(
        { changedTouches: [{ x: 140, y: centerY }], allTouches: [{ x: 140, y: centerY }] },
        mockStateManager(),
      );
      bracketDragGesture.handlers.onBegin({ x: 140, y: centerY });
      bracketDragGesture.handlers.onUpdate({ translationX: 0, translationY: -8 });
      bracketDragGesture.handlers.onEnd({ translationX: 0, translationY: -8 }, success);
      bracketDragGesture.handlers.onFinalize({}, success);
    };

    drag(false);
    expect(commitBracketMove).not.toHaveBeenCalled();
    expect(bracketDragInteractionState.active.value).toBe(false);
    expect(bracketDragInteractionState.activeObjectId.value).toBe('');

    drag(true);
    expect(commitBracketMove).toHaveBeenCalledTimes(1);
  });

  // AGT-123: a TP drag whose finalize never arrived (a tap as the app came back to
  // the foreground) stayed `active` with no finger down. The picker stuck open, a
  // tap elsewhere did nothing, and the next pan anywhere on the chart resumed the
  // dead drag and committed a TP at wherever that pan ended.
  it('drops a stranded bracket drag on the next first touch instead of resuming it', () => {
    const viewport = sharedViewport(viewportValue);
    const clearNativeBracketDrag = vi.fn();
    const commitBracketMove = vi.fn();
    const bracketDragInteractionState = createBracketDragState(true);
    bracketDragInteractionState.activeObjectId.value = 'order_1';
    bracketDragInteractionState.activeObjectType.value = 'order';
    bracketDragInteractionState.activeBracketType.value = 'tp';
    bracketDragInteractionState.activePrice.value = 63_000;
    bracketDragInteractionState.startPrice.value = 63_000;
    bracketDragInteractionState.pricePerPixel.value = 10;
    const bracketDragGesture = createNativeBracketDragGesture({
      beginBracketMove: vi.fn(),
      bracketDragInteractionState,
      clearNativeBracketDrag,
      commitBracketMove,
      frame,
      sharedViewport: viewport,
      tradeLabelHeight: 18,
      tradeLineActionZones: shared([]),
      tradeLineRows: shared([]),
    }) as any;

    // A pan on empty chart, nowhere near a TP/SL chip.
    const emptyChart = mockStateManager();
    bracketDragGesture.handlers.onTouchesDown(
      { changedTouches: [{ x: 60, y: 60 }], allTouches: [{ x: 60, y: 60 }] },
      emptyChart,
    );
    expect(emptyChart.failed).toBe(true);
    expect(bracketDragInteractionState.active.value).toBe(false);
    expect(bracketDragInteractionState.activeObjectId.value).toBe('');

    bracketDragGesture.handlers.onBegin({ x: 60, y: 60 });
    bracketDragGesture.handlers.onUpdate({ translationX: 40, translationY: 30 });
    bracketDragGesture.handlers.onEnd({ translationX: 40, translationY: 30 }, true);
    expect(commitBracketMove).not.toHaveBeenCalled();
  });

  it('keeps a live bracket drag when a second finger joins it', () => {
    const viewport = sharedViewport(viewportValue);
    const bracketDragInteractionState = createBracketDragState(true);
    bracketDragInteractionState.activeObjectId.value = 'order_1';
    const bracketDragGesture = createNativeBracketDragGesture({
      beginBracketMove: vi.fn(),
      bracketDragInteractionState,
      clearNativeBracketDrag: () => {},
      commitBracketMove: () => {},
      frame,
      sharedViewport: viewport,
      tradeLabelHeight: 18,
      tradeLineActionZones: shared([]),
      tradeLineRows: shared([]),
    }) as any;

    const secondFinger = mockStateManager();
    bracketDragGesture.handlers.onTouchesDown(
      {
        changedTouches: [{ x: 60, y: 60 }],
        allTouches: [
          { x: 140, y: 88 },
          { x: 60, y: 60 },
        ],
      },
      secondFinger,
    );
    expect(secondFinger.failed).toBe(false);
    expect(bracketDragInteractionState.active.value).toBe(true);
    expect(bracketDragInteractionState.activeObjectId.value).toBe('order_1');
  });
});

describe('canvas tap vs pane maximize double tap', () => {
  it('stands down where the single tap owns an action, so the double tap cannot eat it', () => {
    const zone = {
      objectType: 'order' as const,
      objectId: 'order-1',
      actionType: 'cancel' as const,
      price: 63_000,
      x1: 80,
      x2: 110,
    };
    const gesture = createNativePaneMaximizeTapGesture(
      paneMaximizeInput({ tradeLineActionZones: shared([zone]) }),
    ) as any;

    // On a cancel button: double-tap maximize must stand down so chrome keeps
    // the tap sequence.
    const onButton = mockStateManager();
    gesture.handlers.onTouchesDown({ changedTouches: [{ x: 95, y: 78 }], allTouches: [{ x: 95, y: 78 }] }, onButton);
    expect(onButton.failed).toBe(true);

    // On open plot, where the single tap would only toggle the crosshair, the
    // double tap stays armed.
    const onPlot = mockStateManager();
    gesture.handlers.onTouchesDown({ changedTouches: [{ x: 150, y: 100 }], allTouches: [{ x: 150, y: 100 }] }, onPlot);
    expect(onPlot.failed).toBe(false);
  });

  it('stays armed wherever no label takes the tap', () => {
    // With no label under the finger the tap goes to JS as a plot tap, where a drawing or the
    // canvas takes it; pane maximize stays available and suppresses the crosshair if it wins.
    const gesture = createNativePaneMaximizeTapGesture(paneMaximizeInput()) as any;
    const manager = mockStateManager();

    gesture.handlers.onTouchesDown({ changedTouches: [{ x: 150, y: 100 }], allTouches: [{ x: 150, y: 100 }] }, manager);

    expect(manager.failed).toBe(false);
  });

  it('resets pane-maximize crosshair snapshots after failed tap sequences', () => {
    const paneMaximizeCrosshairSnapshotActive = shared(false);
    const gesture = createNativePaneMaximizeTapGesture(
      paneMaximizeInput({ paneMaximizeCrosshairSnapshotActive }),
    ) as any;

    gesture.handlers.onTouchesDown(
      { changedTouches: [{ x: 150, y: 100 }], allTouches: [{ x: 150, y: 100 }] },
      mockStateManager(),
    );
    expect(paneMaximizeCrosshairSnapshotActive.value).toBe(true);

    gesture.handlers.onFinalize({}, false);
    expect(paneMaximizeCrosshairSnapshotActive.value).toBe(false);
  });

  it('stands down on the crosshair context-menu button', () => {
    const crosshair = createCrosshair(true);
    crosshair.y.value = 78;
    const gesture = createNativePaneMaximizeTapGesture(paneMaximizeInput({ crosshair, hasContextMenu: true })) as any;
    const button = resolveNativeCrosshairContextMenuButtonLayout(multiPaneFrame, crosshair.y.value, 2);
    const manager = mockStateManager();

    gesture.handlers.onTouchesDown(
      {
        changedTouches: [{ x: button.centerX, y: button.centerY }],
        allTouches: [{ x: button.centerX, y: button.centerY }],
      },
      manager,
    );

    expect(manager.failed).toBe(true);
  });

  it('leaves the canvas tap immediate when a second pane exists', () => {
    const canvasTapGesture = createNativeCanvasTapGesture(canvasTapInput()) as any;

    expect(canvasTapGesture.config.requireToFail).toBeUndefined();
  });

  it('reports a plain canvas tap over the price pane as a chart click', () => {
    const onCanvasClick = vi.fn();
    const canvasGesture = createNativeCanvasTapGesture(canvasTapInput({ onCanvasClick })) as any;

    canvasGesture.handlers.onEnd({ x: 150, y: 60 }, true);

    expect(onCanvasClick).toHaveBeenCalledTimes(1);
    const [, price] = onCanvasClick.mock.calls[0];
    expect(price).toBeGreaterThanOrEqual(62_000);
    expect(price).toBeLessThanOrEqual(64_000);
  });

  it('uses the owning hook callbacks instead of capturing a fresh chart in local JS helpers', () => {
    const callbacks = { onPlotTap: vi.fn() };
    const plain = createNativeCanvasTapGesture(canvasTapInput({ callbacks })) as any;
    plain.handlers.onEnd({ x: 150, y: 60 }, true);
    expect(callbacks.onPlotTap).toHaveBeenCalledWith(150, 60, false, expect.objectContaining({ sequence: 0 }));
    const drawing = createNativeCanvasTapGesture(canvasTapInput({ callbacks, drawingSelectionEnabled: true })) as any;
    drawing.handlers.onEnd({ x: 150, y: 60 }, true);
    expect(callbacks.onPlotTap).toHaveBeenCalledTimes(2);
  });

  it('does not report a tap outside the price pane as a chart click', () => {
    const onCanvasClick = vi.fn();
    const canvasGesture = createNativeCanvasTapGesture(canvasTapInput({ onCanvasClick })) as any;

    canvasGesture.handlers.onEnd({ x: 150, y: 150 }, true);

    expect(onCanvasClick).not.toHaveBeenCalled();
  });

  it('falls through from drawing selection to crosshair when no drawing claims the tap', async () => {
    const crosshair = createCrosshair(false);
    const canvasGesture = createNativeCanvasTapGesture(
      canvasTapInput({
        crosshair,
        drawingSelectionEnabled: true,
        onDrawingSelectionTap: () => {},
      }),
    ) as any;

    canvasGesture.handlers.onEnd({ x: 150, y: 100 }, true);

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(crosshair.visible.value).toBe(true);
  });

  it('suppresses drawing fallback when pane maximize resolves after the canvas tap', async () => {
    const crosshair = createCrosshair(false);
    const drawingCrosshairFallbackSuppressedUntilMs = shared(0);
    const paneMaximizeCrosshairSnapshotActive = shared(false);
    const paneMaximizeCrosshairSnapshotVisible = shared(false);
    const paneMaximizeCrosshairSnapshotX = shared(0);
    const paneMaximizeCrosshairSnapshotY = shared(0);
    const canvasGesture = createNativeCanvasTapGesture(
      canvasTapInput({
        crosshair,
        drawingCrosshairFallbackSuppressedUntilMs,
        drawingSelectionEnabled: true,
        onDrawingSelectionTap: () => {},
      }),
    ) as any;
    const paneGesture = createNativePaneMaximizeTapGesture(
      paneMaximizeInput({
        crosshair,
        drawingCrosshairFallbackSuppressedUntilMs,
        paneMaximizeCrosshairSnapshotActive,
        paneMaximizeCrosshairSnapshotVisible,
        paneMaximizeCrosshairSnapshotX,
        paneMaximizeCrosshairSnapshotY,
      }),
    ) as any;

    paneGesture.handlers.onTouchesDown(
      { changedTouches: [{ x: 150, y: 100 }], allTouches: [{ x: 150, y: 100 }] },
      mockStateManager(),
    );
    canvasGesture.handlers.onEnd({ x: 150, y: 100 }, true);
    paneGesture.handlers.onEnd({ x: 150, y: 100 }, true);

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(crosshair.visible.value).toBe(false);
  });

  it('restores the pre-tap crosshair state when first-tap drawing fallback already ran', async () => {
    const crosshair = createCrosshair(false);
    const drawingCrosshairFallbackSuppressedUntilMs = shared(0);
    const paneMaximizeCrosshairSnapshotActive = shared(false);
    const paneMaximizeCrosshairSnapshotVisible = shared(false);
    const paneMaximizeCrosshairSnapshotX = shared(0);
    const paneMaximizeCrosshairSnapshotY = shared(0);
    const canvasGesture = createNativeCanvasTapGesture(
      canvasTapInput({
        crosshair,
        drawingCrosshairFallbackSuppressedUntilMs,
        drawingSelectionEnabled: true,
        onDrawingSelectionTap: () => {},
      }),
    ) as any;
    const paneGesture = createNativePaneMaximizeTapGesture(
      paneMaximizeInput({
        crosshair,
        drawingCrosshairFallbackSuppressedUntilMs,
        paneMaximizeCrosshairSnapshotActive,
        paneMaximizeCrosshairSnapshotVisible,
        paneMaximizeCrosshairSnapshotX,
        paneMaximizeCrosshairSnapshotY,
      }),
    ) as any;

    paneGesture.handlers.onTouchesDown(
      { changedTouches: [{ x: 150, y: 100 }], allTouches: [{ x: 150, y: 100 }] },
      mockStateManager(),
    );
    canvasGesture.handlers.onEnd({ x: 150, y: 100 }, true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(crosshair.visible.value).toBe(true);

    paneGesture.handlers.onEnd({ x: 150, y: 100 }, true);
    expect(crosshair.visible.value).toBe(false);
  });

  it('suppresses drawing fallback when pane maximize resolves before the canvas tap', async () => {
    const crosshair = createCrosshair(false);
    const drawingCrosshairFallbackSuppressedUntilMs = shared(0);
    const paneMaximizeCrosshairSnapshotActive = shared(false);
    const paneMaximizeCrosshairSnapshotVisible = shared(false);
    const paneMaximizeCrosshairSnapshotX = shared(0);
    const paneMaximizeCrosshairSnapshotY = shared(0);
    const canvasGesture = createNativeCanvasTapGesture(
      canvasTapInput({
        crosshair,
        drawingCrosshairFallbackSuppressedUntilMs,
        drawingSelectionEnabled: true,
        onDrawingSelectionTap: () => {},
      }),
    ) as any;
    const paneGesture = createNativePaneMaximizeTapGesture(
      paneMaximizeInput({
        crosshair,
        drawingCrosshairFallbackSuppressedUntilMs,
        paneMaximizeCrosshairSnapshotActive,
        paneMaximizeCrosshairSnapshotVisible,
        paneMaximizeCrosshairSnapshotX,
        paneMaximizeCrosshairSnapshotY,
      }),
    ) as any;

    paneGesture.handlers.onTouchesDown(
      { changedTouches: [{ x: 150, y: 100 }], allTouches: [{ x: 150, y: 100 }] },
      mockStateManager(),
    );
    paneGesture.handlers.onEnd({ x: 150, y: 100 }, true);
    canvasGesture.handlers.onEnd({ x: 150, y: 100 }, true);

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(crosshair.visible.value).toBe(false);
  });

  it('stops an active price-axis scale when Android adds a second touch to the stream', () => {
    const owner = viewportGestureOwner('priceScale');
    const priceScaleActive = shared(true);
    const gesture = createNativePriceScaleGesture({
      beginNativeViewportInteraction: () => {},
      cancelNativeViewportInteraction: () => {},
      commitPanViewport: () => {},
      frame,
      priceScaleActive,
      priceScaleGestureState: {
        active: priceScaleActive,
        sharedViewport: sharedViewport(viewportValue),
        startViewport: sharedViewport(viewportValue),
        priceAutoScale: priceAutoScale(),
        activeAnchorPrice: shared(0),
        indicatorPaneTarget: shared(null),
      },
      sharedViewport: sharedViewport(viewportValue),
      viewportGestureOwner: owner,
    }) as any;
    const manager = mockStateManager();

    gesture.handlers.onTouchesDown(
      {
        changedTouches: [{ x: 90, y: 80 }],
        allTouches: [
          { x: frame.priceAxisHitLeft + 5, y: 80 },
          { x: 90, y: 80 },
        ],
      },
      manager,
    );

    expect(manager.failed).toBe(true);
    expect(priceScaleActive.value).toBe(false);
    expect(owner.owner.value).toBe('none');
  });

  it('stops an active time-axis scale when Android adds a second touch to the stream', () => {
    const owner = viewportGestureOwner('timeScale');
    const timeScaleActive = shared(true);
    const gesture = createNativeTimeScaleGesture({
      beginNativeViewportInteraction: () => {},
      cancelNativeViewportInteraction: () => {},
      commitPanViewport: () => {},
      frame,
      sharedViewport: sharedViewport(viewportValue),
      timeScaleActive,
      timeScaleGestureState: {
        active: timeScaleActive,
        sharedViewport: sharedViewport(viewportValue),
        startViewport: sharedViewport(viewportValue),
        metrics: gestureMetrics(),
        priceAutoScale: priceAutoScale(),
        activeAnchorTime: shared(0),
      },
      viewportGestureOwner: owner,
    }) as any;
    const manager = mockStateManager();

    gesture.handlers.onTouchesDown(
      {
        changedTouches: [{ x: 100, y: 80 }],
        allTouches: [
          { x: 100, y: frame.timeAxisTop + 5 },
          { x: 100, y: 80 },
        ],
      },
      manager,
    );

    expect(manager.failed).toBe(true);
    expect(timeScaleActive.value).toBe(false);
    expect(owner.owner.value).toBe('none');
  });

  it('lets two-finger pinch take ownership from an active one-finger axis gesture', () => {
    const owner = viewportGestureOwner('priceScale');
    const priceScaleActive = shared(true);
    const pinchActive = shared(false);
    const beginNativeViewportInteraction = vi.fn();
    const gesture = createNativeChartAxisPinchGesture({
      beginNativeViewportInteraction,
      bracketDragActive: shared(false),
      bracketDragInteractionState: createBracketDragState(),
      cancelNativeViewportInteraction: () => {},
      chartAxisPinchGestureState: {
        active: pinchActive,
        sharedViewport: sharedViewport(viewportValue),
        startViewport: sharedViewport(viewportValue),
        metrics: gestureMetrics(),
        priceAutoScale: priceAutoScale(),
        activeAnchorTime: shared(0),
        activeAnchorPrice: shared(0),
        activeStartSpanX: shared(0),
        activeStartSpanY: shared(0),
      },
      commitPanViewport: () => {},
      frame,
      orderDragState: createOrderDragState(),
      orderDragZones: shared([]),
      panActive: shared(false),
      pinchActive,
      priceScaleActive,
      sharedViewport: sharedViewport(viewportValue),
      timeScaleActive: shared(false),
      tradeLabelHeight: 18,
      tradeLineActionZones: shared([]),
      tradeLineRows: shared([]),
      viewportGestureOwner: owner,
    }) as any;
    const manager = mockStateManager();

    gesture.handlers.onTouchesDown(
      {
        changedTouches: [{ x: 130, y: 90 }],
        allTouches: [
          { x: 70, y: 70 },
          { x: 130, y: 90 },
        ],
      },
      manager,
    );

    expect(manager.activated).toBe(true);
    expect(priceScaleActive.value).toBe(false);
    expect(pinchActive.value).toBe(true);
    expect(owner.owner.value).toBe('axisPinch');
    expect(beginNativeViewportInteraction).not.toHaveBeenCalled();
  });

  it.each([false, true])('gives a pane-divider crossing to its origin column (axis: %s)', (axis) => {
    const owner = viewportGestureOwner();
    const panActive = shared(false);
    const priceScaleActive = shared(false);
    const viewport = sharedViewport(viewportValue);
    const panGesture = createNativeChartPanGesture({
      beginNativeViewportInteraction: () => {},
      cancelNativeViewportInteraction: () => {},
      chartPanGestureState: {
        active: panActive,
        indicatorPaneTarget: shared(null),
        paneDividerTarget: shared(null),
        paneDividerReleaseLocked: shared(false),
        sharedViewport: viewport,
        startViewport: sharedViewport(viewportValue),
        metrics: gestureMetrics(),
        priceAutoScale: priceAutoScale(),
        activeTimePerPixel: shared(0),
        activePricePerPixel: shared(0),
      },
      commitPanViewport: () => {},
      frame: multiPaneFrame,
      onPaneHeightsChange: () => {},
      orderDragZones: shared([]),
      panActive,
      sharedViewport: viewport,
      tradeLabelHeight: 18,
      tradeLineActionZones: shared([]),
      tradeLineRows: shared([]),
      viewportGestureOwner: owner,
    }) as any;
    const priceScaleGesture = createNativePriceScaleGesture({
      beginNativeViewportInteraction: () => {},
      cancelNativeViewportInteraction: () => {},
      commitPanViewport: () => {},
      frame: multiPaneFrame,
      priceScaleActive,
      priceScaleGestureState: {
        active: priceScaleActive,
        sharedViewport: viewport,
        startViewport: sharedViewport(viewportValue),
        priceAutoScale: priceAutoScale(),
        activeAnchorPrice: shared(0),
        indicatorPaneTarget: shared(null),
      },
      sharedViewport: viewport,
      viewportGestureOwner: owner,
    }) as any;

    panGesture.handlers.onTouchesDown(
      {
        changedTouches: [{ x: axis ? multiPaneFrame.priceAxisHitLeft : 100, y: multiPaneFrame.mainPane.bottom }],
        allTouches: [{ x: axis ? multiPaneFrame.priceAxisHitLeft : 100, y: multiPaneFrame.mainPane.bottom }],
      },
      mockStateManager(),
    );
    expect(owner.owner.value).toBe(axis ? 'none' : 'paneDivider');

    const manager = mockStateManager();
    priceScaleGesture.handlers.onTouchesDown(
      {
        changedTouches: [{ x: multiPaneFrame.priceAxisHitLeft + 5, y: multiPaneFrame.mainPane.bottom }],
        allTouches: [{ x: multiPaneFrame.priceAxisHitLeft + 5, y: multiPaneFrame.mainPane.bottom }],
      },
      manager,
    );

    expect(manager.failed).toBe(!axis);
    expect(owner.owner.value).toBe(axis ? 'priceScale' : 'paneDivider');
    if (axis) {
      priceScaleGesture.handlers.onBegin({ y: multiPaneFrame.mainPane.bottom });
      priceScaleGesture.handlers.onUpdate({ y: multiPaneFrame.mainPane.bottom + 20, translationY: 20 });
      expect(readViewport(viewport).priceMax - readViewport(viewport).priceMin).not.toBeCloseTo(2000);
    }
  });

  it('resizes a visible divider before generic pan and retains its committed preview', () => {
    const owner = viewportGestureOwner();
    const panActive = shared(false);
    const viewport = sharedViewport(viewportValue);
    const onPaneDividerResizeStart = vi.fn();
    const onPaneHeightsChange = vi.fn();
    const paneDividerBands = shared([]);
    const gesture = createNativeChartPanGesture({
      beginNativeViewportInteraction: () => {},
      cancelNativeViewportInteraction: () => {},
      chartPanGestureState: {
        active: panActive,
        indicatorPaneTarget: shared(null),
        paneDividerTarget: shared(null),
        paneDividerReleaseLocked: shared(false),
        sharedViewport: viewport,
        startViewport: sharedViewport(viewportValue),
        metrics: gestureMetrics(),
        priceAutoScale: priceAutoScale(),
        activeTimePerPixel: shared(0),
        activePricePerPixel: shared(0),
      },
      commitPanViewport: () => {},
      frame: multiPaneFrame,
      onPaneDividerResizeStart,
      onPaneHeightsChange,
      orderDragZones: shared([]),
      paneDividerBands,
      panActive,
      sharedViewport: viewport,
      tradeLabelHeight: 18,
      tradeLineActionZones: shared([]),
      tradeLineRows: shared([]),
      viewportGestureOwner: owner,
    }) as any;
    const manager = mockStateManager();
    const y = multiPaneFrame.mainPane.bottom + 6;

    gesture.handlers.onTouchesDown({ changedTouches: [{ x: 128, y }], allTouches: [{ x: 128, y }] }, manager);
    gesture.handlers.onBegin({ x: 128, y });
    gesture.handlers.onUpdate({ translationX: -55, translationY: -112 });
    gesture.handlers.onEnd({ translationX: -55, translationY: -112 });

    expect(manager.failed).toBe(false);
    expect(owner.owner.value).toBe('paneDivider');
    expect(onPaneDividerResizeStart).toHaveBeenCalledTimes(1);
    expect(onPaneHeightsChange).toHaveBeenCalledTimes(1);
    expect(onPaneHeightsChange.mock.calls[0]?.[0]).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ paneId: 'main' }),
        expect.objectContaining({ paneId: 'pane_1' }),
      ]),
    );
    const committedHeights = onPaneHeightsChange.mock.calls[0]![0];
    expect(committedHeights[0].paneId).toBe('main');
    expect(committedHeights[0].heightRatio).toBeCloseTo(0.1);
    expect(committedHeights[1].paneId).toBe('pane_1');
    expect(committedHeights[1].heightRatio).toBeCloseTo(0.9);
    expect(panActive.value).toBe(false);
    const releaseBands = paneDividerBands.value;
    expect(releaseBands).toHaveLength(2);
    expect(releaseBands[0]!.height).toBeCloseTo(14.4);
    expect(releaseBands[1]!.height).toBeCloseTo(129.6);
    expect(releaseBands[1]!.top).toBeCloseTo(releaseBands[0]!.top + releaseBands[0]!.height);

    // Android can deliver extra pan updates around release. Once onEnd freezes
    // the final preview bands, those late updates must not yank the bitmap
    // layer away from the committed pane-height target.
    gesture.handlers.onUpdate({ translationX: -55, translationY: 40 });
    expect(paneDividerBands.value).toBe(releaseBands);

    gesture.handlers.onFinalize({}, true);
    expect(owner.owner.value).toBe('none');
  });
});

describe.each([1, 3])('maximized panes through native viewport gestures (TEAL-334, %i secondary panes)', (secondaryCount) => {
  it.each(['scrub left', 'scrub right', 'pan', 'pinch'])(
    '%s preserves collapsed layout and raster until double tap',
    (kind) => {
      const manager = new PaneManager();
      manager.addIndicator({ indicatorId: 'volume', overlay: false, yAxisRange: { min: 0, max: 100 } });
      for (let index = 1; index < secondaryCount; index += 1) {
        manager.addIndicator({ indicatorId: `study_${index}`, overlay: false, yAxisRange: { min: 0, max: 100 * (index + 1) } });
      }
      const dimensions = multiPaneFrame.dimensions;
      const base = { ...manager.getUnifiedLayout(), timeAxisHeight: dimensions.margins.bottom };
      let layout = base;
      let maximizeState = IDLE_PANE_MAXIMIZE_STATE;
      const toggle = (paneId: string) => {
        const result = togglePaneMaximize(maximizeState, layout.panes, paneId)!;
        maximizeState = result.state;
        layout = applyNativePaneHeightOverrides(base, result.heightRatios);
      };
      const makeFrame = () =>
        createNativeChartFrameFromPanes({
          dimensions,
          panes: computePaneGeometry({
            paneLayout: layout,
            height: dimensions.height,
            topOffset: dimensions.margins.top,
          }),
        });
      const doubleTap = () => {
        const gesture = createNativePaneMaximizeTapGesture(
          paneMaximizeInput({ frame: makeFrame(), onTogglePaneMaximize: toggle }),
        ) as any;
        gesture.handlers.onEnd({ x: 80, y: 60 }, true);
        gesture.handlers.onFinalize();
      };
      const raster = () => {
        const canvas = createCanvas(dimensions.width, dimensions.height);
        const renderer = new TealchartRenderer(canvas.getContext('2d') as never, {
          ...dimensions,
          devicePixelRatio: 1,
          showVolume: true,
        });
        const bars = [{ time: 1_000, open: 63_000, high: 63_500, low: 62_500, close: 63_200, volume: 50 }];
        renderer.renderWithLayout(
          bars,
          viewportValue,
          layout,
          [],
          [
            {
              id: 'volume',
              scriptId: 'volume',
              title: 'Volume',
              type: 'histogram',
              values: [50],
              color: '#00ff00',
              linewidth: 3,
            },
          ] as never,
          { volume: { overlay: false, name: 'Volume' } },
        );
        return canvas.toBuffer('image/png');
      };
      const expandedGeometry = makeFrame().panes;
      const expandedRaster = raster();
      doubleTap();
      const collapsedFrame = makeFrame();
      const collapsedGeometry = collapsedFrame.panes;
      const collapsedRaster = raster();
      expect(collapsedRaster.equals(expandedRaster)).toBe(false);
      expect(collapsedGeometry.map((pane) => pane.height)).toEqual([180, ...Array(secondaryCount).fill(0)]);

      const viewport = sharedViewport(viewportValue);
      const owner = viewportGestureOwner();
      const panActive = shared(false);
      const timeScaleActive = shared(false);
      const pinchActive = shared(false);
      const onPaneHeightsChange = vi.fn((heights: { paneId: string; heightRatio: number }[]) => {
        layout = applyNativePaneHeightOverrides(
          layout,
          Object.fromEntries(heights.map((pane) => [pane.paneId, pane.heightRatio])),
        );
      });
      const paneDividerBands = shared([]);
      const commitPanViewport = vi.fn();
      const common = {
        beginNativeViewportInteraction: () => {},
        cancelNativeViewportInteraction: () => {},
        commitPanViewport,
        frame: collapsedFrame,
        sharedViewport: viewport,
        viewportGestureOwner: owner,
      };
      const pan = createNativeChartPanGesture({
        ...common,
        onPaneHeightsChange,
        paneDividerBands,
        panActive,
        chartPanGestureState: {
          active: panActive,
          indicatorPaneTarget: shared(null),
          paneDividerTarget: shared(null),
          paneDividerReleaseLocked: shared(false),
          sharedViewport: viewport,
          startViewport: sharedViewport(viewportValue),
          metrics: gestureMetrics(),
          priceAutoScale: priceAutoScale(),
          activeTimePerPixel: shared(0),
          activePricePerPixel: shared(0),
        },
        orderDragZones: shared([]),
        tradeLabelHeight: 18,
        tradeLineActionZones: shared([]),
        tradeLineRows: shared([]),
      }) as any;
      if (kind === 'pinch') {
        const gesture = createNativeChartAxisPinchGesture({
          ...common,
          bracketDragActive: shared(false),
          bracketDragInteractionState: createBracketDragState(),
          orderDragState: createOrderDragState(),
          orderDragZones: shared([]),
          panActive,
          pinchActive,
          priceScaleActive: shared(false),
          timeScaleActive,
          tradeLabelHeight: 18,
          tradeLineActionZones: shared([]),
          tradeLineRows: shared([]),
          chartAxisPinchGestureState: {
            active: pinchActive,
            sharedViewport: viewport,
            startViewport: sharedViewport(viewportValue),
            metrics: gestureMetrics(),
            priceAutoScale: priceAutoScale(),
            activeAnchorTime: shared(0),
            activeAnchorPrice: shared(0),
            activeStartSpanX: shared(0),
            activeStartSpanY: shared(0),
          },
        }) as any;
        const state = mockStateManager();
        gesture.handlers.onTouchesDown(
          {
            allTouches: [
              { x: 60, y: 60 },
              { x: 120, y: 100 },
            ],
          },
          state,
        );
        expect(state.activated).toBe(true);
        gesture.handlers.onTouchesMove({
          allTouches: [
            { x: 30, y: 70 },
            { x: 150, y: 90 },
          ],
        });
        gesture.handlers.onTouchesUp({ numberOfTouches: 1, allTouches: [{ x: 30, y: 70 }] }, state);
        gesture.handlers.onFinalize({}, true);
      } else {
        const scrub = kind !== 'pan';
        const y = scrub ? collapsedFrame.timeAxisTop + 5 : collapsedFrame.mainPane.bottom - 5;
        const touch = { changedTouches: [{ x: 80, y }], allTouches: [{ x: 80, y }] };
        const panState = mockStateManager();
        pan.handlers.onTouchesDown(touch, panState);
        let gesture = pan;
        if (scrub) {
          gesture = createNativeTimeScaleGesture({
            ...common,
            timeScaleActive,
            timeScaleGestureState: {
              active: timeScaleActive,
              sharedViewport: viewport,
              startViewport: sharedViewport(viewportValue),
              metrics: gestureMetrics(),
              priceAutoScale: priceAutoScale(),
              activeAnchorTime: shared(0),
            },
          }) as any;
          const state = mockStateManager();
          gesture.handlers.onTouchesDown(touch, state);
          expect(state.failed).toBe(false);
        } else {
          expect(panState.failed).toBe(false);
        }
        const movement = { translationX: kind === 'scrub left' ? -35 : 35, translationY: 0 };
        // Generic pan receives the same rail stream and must never claim its collapsed boundary.
        if (scrub && !panState.failed) {
          pan.handlers.onBegin();
          pan.handlers.onUpdate(movement);
          pan.handlers.onEnd(movement);
        }
        gesture.handlers.onBegin();
        gesture.handlers.onUpdate(movement);
        gesture.handlers.onEnd(movement);
        gesture.handlers.onFinalize({}, true);
        if (scrub) pan.handlers.onFinalize({}, false);
      }
      expect(commitPanViewport).toHaveBeenCalled();
      expect(readViewport(viewport)).not.toEqual(viewportValue);
      expect(onPaneHeightsChange).not.toHaveBeenCalled();
      expect(paneDividerBands.value).toEqual([]);
      expect(makeFrame().panes).toEqual(collapsedGeometry);
      for (const pane of makeFrame().panes.slice(1)) {
        expect(resolveNativeIndicatorPaneAxisSlots({ frame: makeFrame(), glyphMetrics: {}, pane, labelLeft: 180, labelMaxWidth: 63 })).toEqual([]);
      }
      // Hold the data viewport fixed: only pane/axis/volume geometry may affect this raster.
      expect(raster().equals(collapsedRaster)).toBe(true);
      doubleTap();
      expect(makeFrame().panes).toEqual(expandedGeometry);
      expect(raster().equals(expandedRaster)).toBe(true);
    },
  );
});

// TEAL-667: an editable TP/SL line's band starts a drag but claims nothing from a still touch,
// so the canvas tap beside it receives a tap there. The order label still drags at once.
describe('trade line bodies start drags but claim no tap', () => {
  const centerY = 88;
  const price =
    viewportValue.priceMax -
    ((centerY - frame.mainPane.top) / frame.mainPane.height) * (viewportValue.priceMax - viewportValue.priceMin);
  const tpLineBand = {
    objectType: 'order' as const,
    objectId: 'order-1',
    actionType: 'tp' as const,
    price,
    entryPrice: price - 100,
    dragPrice: price,
    partialEnabled: false,
    positionNotional: 0,
    positionIsLong: true,
    color: '#00c878',
    lineColor: '#00c878',
    x1: 20,
    x2: 170,
    lineDrag: true as const,
  };
  const bracketGesture = (bands = [tpLineBand]) => {
    const beginBracketMove = vi.fn();
    const commitBracketMove = vi.fn();
    const onSelectTradeLine = vi.fn();
    const state = createBracketDragState();
    const gesture = createNativeBracketDragGesture({
      beginBracketMove,
      commitBracketMove,
      clearNativeBracketDrag: vi.fn(),
      bracketDragInteractionState: state,
      frame,
      onSelectTradeLine,
      sharedViewport: sharedViewport(viewportValue),
      tradeLabelHeight: 18,
      tradeLineActionZones: shared(bands),
      tradeLineRows: shared([]),
    }) as any;
    return { gesture, state, beginBracketMove, commitBracketMove, onSelectTradeLine };
  };
  const touch = { x: 60, y: centerY };

  it('claims nothing from a still touch on a TP/SL line band', () => {
    const { gesture, state, beginBracketMove, commitBracketMove, onSelectTradeLine } = bracketGesture();
    const admitted = mockStateManager();
    gesture.handlers.onTouchesDown({ changedTouches: [touch], allTouches: [touch] }, admitted);
    expect(admitted.failed).toBe(false);
    gesture.handlers.onBegin(touch);
    expect(state.active.value).toBe(false);
    gesture.handlers.onEnd({ ...touch, translationX: 0, translationY: 0 }, false);
    gesture.handlers.onFinalize({}, false);
    expect(state.touchLineDragKey!.value).toBe('');
    expect(onSelectTradeLine).not.toHaveBeenCalled();
    expect(beginBracketMove).not.toHaveBeenCalled();
    expect(commitBracketMove).not.toHaveBeenCalled();
  });

  it('drags the TP from its line band once the pan activates', () => {
    const { gesture, state, beginBracketMove, commitBracketMove, onSelectTradeLine } = bracketGesture();
    gesture.handlers.onTouchesDown({ changedTouches: [touch], allTouches: [touch] }, mockStateManager());
    gesture.handlers.onBegin(touch);
    // RNGH restarts translation where the pan activates, 2 pt in.
    const activation = { x: touch.x, y: touch.y + 2, translationX: 0, translationY: 0 };
    gesture.handlers.onStart(activation);
    expect(onSelectTradeLine).toHaveBeenCalledWith('order', 'order-1');
    expect(beginBracketMove).toHaveBeenCalledWith('order', 'order-1', 'tp', expect.objectContaining({ sequence: 1 }));
    expect(state.activeDragStartY.value).toBe(activation.y);
    gesture.handlers.onUpdate({ translationX: 0, translationY: 20 });
    gesture.handlers.onEnd({ translationX: 0, translationY: 20 }, true);
    expect(commitBracketMove).toHaveBeenCalledWith(
      'order',
      'order-1',
      'tp',
      expect.any(Number),
      undefined,
      expect.objectContaining({ sequence: 1 }),
    );
    expect(commitBracketMove.mock.calls[0][3]).toBeLessThan(price);
  });

  it('drags the band the touch went down on, not the one the pan activates nearer', () => {
    // Two editable TP lines 6 pt apart: the touch lands nearer A, and the pan activates nearer B.
    const priceAtY = (y: number) =>
      viewportValue.priceMax - ((y - frame.mainPane.top) / frame.mainPane.height) * (viewportValue.priceMax - viewportValue.priceMin);
    const bandA = { ...tpLineBand, objectId: 'order-a', price: priceAtY(centerY), dragPrice: priceAtY(centerY) };
    const bandB = { ...tpLineBand, objectId: 'order-b', price: priceAtY(centerY + 6), dragPrice: priceAtY(centerY + 6) };
    const { gesture, beginBracketMove, commitBracketMove, onSelectTradeLine } = bracketGesture([bandA, bandB]);
    const down = { x: 60, y: centerY + 2.5 };
    gesture.handlers.onTouchesDown({ changedTouches: [down], allTouches: [down] }, mockStateManager());
    gesture.handlers.onBegin(down);
    gesture.handlers.onStart({ x: 60, y: centerY + 4.5, translationX: 0, translationY: 0 });
    gesture.handlers.onUpdate({ translationX: 0, translationY: 20 });
    gesture.handlers.onEnd({ translationX: 0, translationY: 20 }, true);
    expect(onSelectTradeLine).toHaveBeenCalledWith('order', 'order-a');
    expect(onSelectTradeLine).not.toHaveBeenCalledWith('order', 'order-b');
    expect(beginBracketMove).toHaveBeenCalledWith('order', 'order-a', 'tp', expect.anything());
    expect(commitBracketMove).toHaveBeenCalledWith('order', 'order-a', 'tp', expect.any(Number), undefined, expect.anything());
  });

  // Review on #1645 (Opus): either gesture may hear the lift first, and the pan's commit clears
  // `active` in its own onEnd, so the tap cannot read the drag from `active` alone.
  describe('a lift shared by a band drag and the canvas tap does one thing', () => {
    const both = () => {
      const tradeLabelLayout = shared<any>({ axisTags: [], staticPriceScale: null, revision: 0 });
      const drawnTradeLabelLayoutRevision = shared(0);
      const state = createBracketDragState();
      const commitBracketMove = vi.fn();
      const onCanvasClick = vi.fn();
      const bracket = createNativeBracketDragGesture({
        beginBracketMove: vi.fn(),
        commitBracketMove,
        clearNativeBracketDrag: vi.fn(),
        bracketDragInteractionState: state,
        frame,
        sharedViewport: sharedViewport(viewportValue),
        tradeLabelHeight: 18,
        tradeLabelLayout,
        drawnTradeLabelLayoutRevision,
        tradeLineActionZones: shared([tpLineBand]),
        tradeLineRows: shared([]),
      }) as any;
      const tap = createNativeCanvasTapGesture(
        canvasTapInput({
          bracketDragState: state,
          tradeLabelLayout,
          drawnTradeLabelLayoutRevision,
          frame,
          onCanvasClick,
          sharedViewport: sharedViewport(viewportValue),
          tradeLineActionZones: shared([tpLineBand]),
        }),
      ) as any;
      const down = { changedTouches: [touch], allTouches: [touch] };
      bracket.handlers.onTouchesDown(down, mockStateManager());
      tap.handlers.onTouchesDown(down, mockStateManager());
      bracket.handlers.onBegin(touch);
      bracket.handlers.onStart({ x: touch.x, y: touch.y + 2, translationX: 0, translationY: 0 });
      return { state, bracket, tap, commitBracketMove, onCanvasClick, tradeLabelLayout };
    };
    const bracketEnd = (g: ReturnType<typeof both>, translationY: number) => {
      g.bracket.handlers.onEnd({ translationX: 0, translationY }, true);
      g.bracket.handlers.onFinalize({}, true);
    };
    const tapEnd = (g: ReturnType<typeof both>, travel: number) =>
      g.tap.handlers.onEnd({ x: touch.x, y: touch.y + travel }, true);

    it.each(['bracketEndFirst', 'tapEndFirst'] as const)('a drag past its commit only commits (%s)', (order) => {
      const g = both();
      g.bracket.handlers.onUpdate({ translationX: 0, translationY: 5.5 });
      if (order === 'bracketEndFirst') {
        bracketEnd(g, 5.5);
        tapEnd(g, 7.5);
      } else {
        tapEnd(g, 7.5);
        bracketEnd(g, 5.5);
      }
      expect(g.commitBracketMove).toHaveBeenCalledTimes(1);
      expect(g.onCanvasClick).not.toHaveBeenCalled();
    });

    it('a wobble the tap hears first is only a tap, even when the up event carries the pan past its commit', () => {
      const g = both();
      g.bracket.handlers.onUpdate({ translationX: 0, translationY: 2 });
      tapEnd(g, 4);
      bracketEnd(g, 6);
      expect(g.onCanvasClick).toHaveBeenCalledTimes(1);
      expect(g.commitBracketMove).not.toHaveBeenCalled();
    });

    // CodeRabbit on #1646: a committed drag keeps previewing until the projection carries it, and
    // that preview belongs to its own touch. A still tap on the band afterwards is a tap.
    it("a still tap after a committed drag is a tap, not that drag's lift", () => {
      const g = both();
      g.bracket.handlers.onUpdate({ translationX: 0, translationY: 20 });
      bracketEnd(g, 20);
      expect(g.commitBracketMove).toHaveBeenCalledTimes(1);
      expect(g.state.active.value).toBe(false);
      expect(g.state.activeObjectId.value).toBe('order-1');
      const down = { changedTouches: [touch], allTouches: [touch] };
      g.bracket.handlers.onTouchesDown(down, mockStateManager());
      g.tap.handlers.onTouchesDown(down, mockStateManager());
      tapEnd(g, 0);
      expect(g.onCanvasClick).toHaveBeenCalledTimes(1);
      expect(g.commitBracketMove).toHaveBeenCalledTimes(1);
    });

    it.each(['static', 'settling'])('a refused band touch does not inherit an older preview (%s)', (reason) => {
      const g = both();
      g.bracket.handlers.onUpdate({ translationX: 0, translationY: 20 });
      bracketEnd(g, 20);
      g.tradeLabelLayout.value = reason === 'settling' ? { axisTags: [], staticPriceScale: null, revision: 1 } : { axisTags: [], staticPriceScale: {
        top: frame.mainPane.top, height: frame.mainPane.height,
        priceMin: viewportValue.priceMin, priceMax: viewportValue.priceMax,
      } };
      const down = { changedTouches: [touch], allTouches: [touch] };
      const manager = mockStateManager();
      const releasedSequence = g.state.touchSequence.value;
      const releasedStartedAt = g.state.touchStartedAt.value;
      g.tap.handlers.onTouchesDown(down, mockStateManager());
      g.bracket.handlers.onTouchesDown(down, manager);
      expect(manager.failed).toBe(true);
      expect(g.state.touchSequence.value).toBe(releasedSequence);
      expect(g.state.touchStartedAt.value).toBe(releasedStartedAt);
      expect(g.state.activeObjectId.value).toBe('order-1');
      tapEnd(g, 0);
      expect(g.onCanvasClick).toHaveBeenCalledOnce();
      expect(g.commitBracketMove).toHaveBeenCalledTimes(1);
    });

    it('retained state without touch identity refuses edits without throwing', () => {
      const g = both();
      g.bracket.handlers.onUpdate({ translationX: 0, translationY: 20 });
      bracketEnd(g, 20);
      delete (g.state as any).touchSequence;
      delete (g.state as any).activeTouchSequence;
      const down = { changedTouches: [touch], allTouches: [touch] };
      const manager = mockStateManager();
      expect(() => {
        g.bracket.handlers.onTouchesDown(down, manager);
        g.tap.handlers.onTouchesDown(down, mockStateManager());
        tapEnd(g, 0);
      }).not.toThrow();
      expect(manager.failed).toBe(true);
      expect(g.commitBracketMove).toHaveBeenCalledTimes(1);
    });

    it('a wobble the pan hears first is only a tap', () => {
      const g = both();
      g.bracket.handlers.onUpdate({ translationX: 0, translationY: 2 });
      bracketEnd(g, 2);
      tapEnd(g, 4);
      expect(g.commitBracketMove).not.toHaveBeenCalled();
      expect(g.onCanvasClick).toHaveBeenCalledTimes(1);
    });
  });

  it('still drags the order from its label', () => {
    const commitOrderMove = vi.fn();
    const beginOrderMove = vi.fn();
    const gesture = createNativeOrderDragGesture({
      commitOrderMove,
      beginOrderMove,
      frame,
      orderDragState: createOrderDragState(),
      orderDragZones: shared([{ objectId: 'order-1', price, x1: 120, x2: 160 }]),
      sharedViewport: sharedViewport(viewportValue),
      tradeLabelHeight: 18,
      tradeLineActionZones: shared([]),
      tradeLineRows: shared([{ objectType: 'order' as const, objectId: 'order-1', price, x1: 120, x2: 160 }]),
    }) as any;
    const onLabel = { x: 140, y: centerY };
    gesture.handlers.onTouchesDown({ changedTouches: [onLabel], allTouches: [onLabel] }, mockStateManager());
    gesture.handlers.onStart(onLabel);
    gesture.handlers.onUpdate({ translationY: 20 });
    gesture.handlers.onEnd({ translationX: 0, translationY: 20 }, true);
    expect(beginOrderMove).toHaveBeenCalledWith('order-1', expect.objectContaining({ sequence: 1 }));
    expect(commitOrderMove).toHaveBeenCalledWith('order-1', expect.any(Number), expect.objectContaining({ sequence: 1 }));
  });
});
