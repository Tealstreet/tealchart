import type { SharedValue } from 'react-native-reanimated';
import type { BarSlotGrid } from '../../interaction/crosshairSnap';
import type { NativeChartFrame } from '../render/nativeChartFrame';
import type { NativeLiveTailSharedValue } from '../render/nativeLiveTail';
import type { NativeViewportSharedValues } from '../render/nativeSharedViewport';
import type { NativeLeftToolRailLayout } from '../utils/leftToolRailLayout';
import type {
  NativeOrderDragZone,
  NativeTradeLineActionType,
  NativeTradeLineActionZone,
  NativeTradeLineObjectType,
  NativeTradeLineRow,
} from '../utils/tradeLineLayout';
import type { NativeCandleHitBars } from './nativeCandleHitTest';
import type { NativeCanvasTapCallbacks } from './nativeCanvasTapCallbacks';
import type { NativeCrosshairSharedValues } from './nativeCrosshair';
import type { NativeGestureControlZone } from './nativeGestureControlZones';
import type { NativeBracketDragInteractionState } from './nativeOemsDragState';
import type { NativeTradeLabelLayout } from './nativeTradeLineHitTest';

import { Gesture } from 'react-native-gesture-handler';
import { runOnJS } from 'react-native-worklets';

import { snapPriceToTick } from '../../interaction/crosshairSnap';
import { getNativePaneAtY } from '../render/nativeChartFrame';
import { isNativeLeftToolRailToggleTap } from '../utils/leftToolRailLayout';
import { resolveNativeCanvasTap } from './nativeCanvasTapResolver';
import { hideNativeCrosshair } from './nativeCrosshair';
import {
  isNativeCrosshairContextMenuButtonTap,
  isNativeCrosshairOverMainPane,
  nativeCrosshairYToPrice,
  resolveNativeCrosshairContextMenuButtonLayout,
  resolveNativeCrosshairPriceLabelText,
  resolveNativeCrosshairSnappedTime,
  resolveNativeCrosshairSnappedY,
} from './nativeCrosshairContextMenu';
import { isNativeGestureControlPoint, isNativeReservedControlPoint } from './nativeGestureControlZones';
import { NATIVE_TAP_MAX_DISTANCE } from './nativeGestureThresholds';
import {
  clearNativeBracketDragState,
  hasNativeBracketDragPassedCommit,
  isNativeBracketPreviewOf,
} from './nativeOemsDragState';
import { findNativeOrderLineContextMenuRow } from './nativeOrderLineContextMenuGesture';
import {
  isNativeResetViewButtonTap,
  isNativeResetViewTapWithinTolerance,
  NATIVE_RESET_VIEW_HIT_SIZE,
  resolveNativeResetViewButtonLayout,
} from './nativeResetViewButton';
import { findNativeBracketDragZone, isNativeTradeLabelLayoutSettling } from './nativeTradeLineHitTest';
import { canBeginNativePriceScaleGesture, getNativePriceScaleHitGeometry } from './nativeViewportGestureState';

export interface NativeCanvasTapGestureInput {
  callbacks: NativeCanvasTapCallbacks;
  tradeLinesInFront?: boolean;
  onTradeLayerTap?: (inFront: boolean) => void;
  candleHitBars?: SharedValue<NativeCandleHitBars>;
  liveTail?: NativeLiveTailSharedValue;
  chartInteractionEnabled: boolean;
  commitTradeLineAction: (
    objectType: NativeTradeLineObjectType,
    objectId: string,
    actionType: NativeTradeLineActionType,
  ) => void;
  controlZones: readonly NativeGestureControlZone[];
  crosshair: NativeCrosshairSharedValues;
  drawingCrosshairFallbackSuppressedUntilMs: SharedValue<number>;
  resetViewVisible?: SharedValue<boolean>;
  drawingPlacementEnabled: boolean;
  drawingSelectionEnabled: boolean;
  frame: NativeChartFrame | null;
  hasContextMenu: boolean;
  barSlotGrid: BarSlotGrid;
  /** A plain chart click over the price pane - the native `mouse_down`/`mouse_up`. */
  onCanvasClick: (time: number, price: number) => void;
  onContextMenuTap: (time: number, price: number, anchorX: number, anchorY: number) => void;
  onDrawingPlacementTap: (x: number, y: number) => void;
  /** Calls `claim` when it takes the tap; otherwise the crosshair gets it. */
  onDrawingSelectionTap: (x: number, y: number, claim: () => void) => void;
  onSelectTradeLine: (objectType: NativeTradeLineObjectType, objectId: string) => void;
  onClearTradeLineSelection: () => void;
  /** A tap on a "+N" axis tag: the tag ids it collapses, and where to anchor their picker. */
  onTradeAxisTagOverflowTap: (tagIds: string[], anchorX: number, anchorY: number) => void;
  orderDragZones: SharedValue<NativeOrderDragZone[]>;
  pricePrecision: number;
  sharedViewport: NativeViewportSharedValues;
  tradeLabelHeight: number;
  tradeLineActionZones: SharedValue<NativeTradeLineActionZone[]>;
  tradeLineRows: SharedValue<NativeTradeLineRow[]>;
  tradeLabelLayout?: SharedValue<NativeTradeLabelLayout>;
  drawnTradeLabelLayoutRevision?: SharedValue<number>;
  /** The trade-line control under the finger when this tap went down, '' when none. */
  tradeLineTapTarget: SharedValue<string>;
  /** The TP/SL line band (`objectType|objectId|tp`) under the finger when this tap went down, '' when none. */
  tradeLineTapBand: SharedValue<string>;
  bracketDragState: NativeBracketDragInteractionState;
}

/**
 * The one gesture that owns a tap on the canvas.
 *
 * It replaces five that raced under `Gesture.Simultaneous`, each accepting
 * every tap and filtering inside its own `onEnd`. The point is resolved once
 * and exactly one outcome is dispatched, so the crosshair is the else-branch
 * rather than a competitor that has to be told to stand down.
 */
export function createNativeCanvasTapGesture({
  callbacks: { toggleCrosshairAt, offerToDrawings },
  chartInteractionEnabled,
  tradeLinesInFront,
  onTradeLayerTap,
  candleHitBars,
  liveTail,
  commitTradeLineAction,
  controlZones,
  resetViewVisible,
  crosshair,
  drawingPlacementEnabled,
  drawingSelectionEnabled,
  frame,
  hasContextMenu,
  barSlotGrid,
  onCanvasClick,
  onContextMenuTap,
  onSelectTradeLine,
  onClearTradeLineSelection,
  onTradeAxisTagOverflowTap,
  orderDragZones,
  pricePrecision,
  sharedViewport,
  tradeLabelHeight,
  tradeLineActionZones,
  tradeLineRows,
  tradeLabelLayout,
  drawnTradeLabelLayoutRevision,
  tradeLineTapTarget,
  tradeLineTapBand,
  bracketDragState,
}: NativeCanvasTapGestureInput) {
  if (!frame) return Gesture.Tap().enabled(false);

  // Fires whether the tap shows or hides the crosshair: web emits on every click.
  const clickAt = (x: number, y: number) => {
    'worklet';
    if (!isNativeCrosshairOverMainPane(frame, y)) return;
    const time = resolveNativeCrosshairSnappedTime(frame, sharedViewport, x, barSlotGrid);
    const price = snapPriceToTick(nativeCrosshairYToPrice(y, sharedViewport, frame), pricePrecision);
    runOnJS(onCanvasClick)(time, price);
  };

  // At touch-down a bracket claim is this same touch's (a TP/SL chip's drag claims in onBegin,
  // maybe first), so the target ignores it. At lift a TP/SL drag that moved past its commit
  // distance owns the touch: neither the button under it nor the canvas hears the lift.
  // A tap that went down on an editable TP/SL line band shares that touch with the band's drag
  // (TEAL-667), and either gesture may hear the lift first: the pan's commit clears `active`
  // in its own onEnd, and Android ends the active pan first. So the band's drag state for this
  // touch decides: past its commit distance, or committed and previewing, the lift is the drag's.
  const isTapBandDragged = () => {
    'worklet';
    const band = tradeLineTapBand.value;
    const state = bracketDragState;
    return band !== '' && `${state.activeObjectType.value}|${state.activeObjectId.value}|${state.activeBracketType.value}` === band;
  };
  const bandDragOwnsLift = () => {
    'worklet';
    return isTapBandDragged() && (!bracketDragState.active.value || hasNativeBracketDragPassedCommit(bracketDragState));
  };
  const resolveAt = (x: number, y: number, atTouchDown = false) => {
    'worklet';
    const snappedCrosshairY = resolveNativeCrosshairSnappedY(frame, sharedViewport, crosshair.y.value, pricePrecision);
    return resolveNativeCanvasTap(
      { x, y },
      {
        bracketDragActive: atTouchDown ? false : hasNativeBracketDragPassedCommit(bracketDragState) || bandDragOwnsLift(),
        chartInteractionEnabled,
        tradeLinesInFront,
        candles: candleHitBars ? { ...candleHitBars.value, liveTail: liveTail?.value ?? null } : undefined,
        controlZones,
        resetViewVisible,
        crosshairVisible: crosshair.visible.value,
        crosshairY: snappedCrosshairY,
        drawingTapEnabled: drawingPlacementEnabled || drawingSelectionEnabled,
        frame,
        hasContextMenu,
        orderDragZones: orderDragZones.value,
        pricePrecision,
        sharedViewport,
        tradeLabelHeight,
        tradeLineActionZones: tradeLineActionZones.value,
        tradeLineRows: tradeLineRows.value,
        tradeLabelLayout: tradeLabelLayout?.value,
        tradeLabelLayoutSettling: isNativeTradeLabelLayoutSettling(
          tradeLabelLayout?.value,
          drawnTradeLabelLayoutRevision,
        ),
      },
    );
  };
  const tradeLineActionKey = (outcome: ReturnType<typeof resolveNativeCanvasTap>) => {
    'worklet';
    return outcome.kind === 'tradeLineAction' ? `${outcome.objectType}|${outcome.objectId}|${outcome.actionType}` : '';
  };

  return Gesture.Tap()
    .maxDistance(NATIVE_TAP_MAX_DISTANCE)
    .onTouchesDown((event) => {
      const touch = event.allTouches[0];
      const single = event.allTouches.length === 1 && !!touch;
      tradeLineTapTarget.value = single ? tradeLineActionKey(resolveAt(touch.x, touch.y, true)) : '';
      const band = single
        ? findNativeBracketDragZone({
            zones: tradeLineActionZones.value,
            rows: tradeLineRows.value,
            tradeLabelLayout: tradeLabelLayout?.value,
            x: touch.x,
            y: touch.y,
            sharedViewport,
            frame,
            tradeLabelHeight,
          })
        : null;
      tradeLineTapBand.value = band?.lineDrag ? `${band.objectType}|${band.objectId}|${band.actionType}` : '';
    })
    .onEnd((event, success) => {
      if (!success) return;
      const outcome = resolveAt(event.x, event.y);

      if (outcome.kind === 'none') return;
      if (outcome.kind === 'raiseTradeLines') {
        if (onTradeLayerTap) runOnJS(onTradeLayerTap)(true);
        return;
      }
      if (outcome.kind === 'tradeLineAction') {
        // The pan claims an order 2 pt in and lifts its label out of the stack, inside the tap's
        // own 8 pt: a control the lift brought under the finger is not the one it pressed.
        if (tradeLineActionKey(outcome) !== tradeLineTapTarget.value) return;
        // A drag that committed and released first still previews this line; its buttons wait.
        if (isNativeBracketPreviewOf(bracketDragState, outcome.objectType, outcome.objectId)) return;
        // The tap heard the lift first, so it owns the touch: Android's up event can carry the
        // pan past its commit distance in onEnd alone, and the bracket must not move as well.
        if (bracketDragState.active.value) clearNativeBracketDragState(bracketDragState);
        runOnJS(onSelectTradeLine)(outcome.objectType, outcome.objectId);
        runOnJS(commitTradeLineAction)(outcome.objectType, outcome.objectId, outcome.actionType);
        return;
      }
      if (outcome.kind === 'tradeLineSelect') {
        runOnJS(onSelectTradeLine)(outcome.objectType, outcome.objectId);
        return;
      }
      if (outcome.kind === 'tradeAxisTagOverflow') {
        runOnJS(onTradeAxisTagOverflowTap)(outcome.tagIds, frame.priceAxisLeft, outcome.centerY);
        return;
      }
      if (outcome.kind === 'crosshairContextMenu') {
        // The menu opens at the crosshair, not at the finger.
        const time = resolveNativeCrosshairSnappedTime(frame, sharedViewport, crosshair.x.value, barSlotGrid);
        const price = snapPriceToTick(
          nativeCrosshairYToPrice(crosshair.y.value, sharedViewport, frame),
          pricePrecision,
        );
        const snappedY = resolveNativeCrosshairSnappedY(frame, sharedViewport, crosshair.y.value, pricePrecision);
        const layout = resolveNativeCrosshairContextMenuButtonLayout(
          frame,
          snappedY,
          pricePrecision,
          resolveNativeCrosshairPriceLabelText(frame, sharedViewport, crosshair.y.value, pricePrecision),
        );
        runOnJS(onContextMenuTap)(time, price, layout.centerX, layout.centerY);
        return;
      }
      // The tap heard the lift first and the band's drag is short of its commit: the tap owns the
      // touch, so the drag is retired and cannot commit when its own onEnd follows.
      if (bracketDragState.active.value && isTapBandDragged()) clearNativeBracketDragState(bracketDragState);
      if (outcome.kind === 'drawingThenCrosshair') {
        runOnJS(offerToDrawings)(event.x, event.y, outcome.raiseSeries);
        return;
      }
      if (onTradeLayerTap && outcome.raiseSeries) runOnJS(onTradeLayerTap)(false);
      runOnJS(onClearTradeLineSelection)();
      runOnJS(toggleCrosshairAt)(event.x, event.y);
      clickAt(event.x, event.y);
    });
}

export interface NativeLeftToolRailToggleTapGestureInput {
  leftToolRailLayout: NativeLeftToolRailLayout | null;
  onToggleCollapsed: () => void;
}

export function createNativeLeftToolRailToggleTapGesture({
  leftToolRailLayout,
  onToggleCollapsed,
}: NativeLeftToolRailToggleTapGestureInput) {
  if (!leftToolRailLayout) return Gesture.Tap().enabled(false);
  return Gesture.Tap()
    .maxDistance(NATIVE_TAP_MAX_DISTANCE)
    .onEnd((event, success) => {
      if (!success) return;
      if (!isNativeLeftToolRailToggleTap(leftToolRailLayout, event.x, event.y)) return;
      runOnJS(onToggleCollapsed)();
    });
}

export interface NativePriceAxisResetTapGestureInput {
  controlZones?: readonly NativeGestureControlZone[];
  resetViewVisible?: SharedValue<boolean>;
  frame: NativeChartFrame | null;
  onResetView: () => void;
}

/**
 * Double tap the price axis to reset the view — the same outcome as the reset
 * button, reached from the axis the user was just scaling.
 *
 * Deliberately the same hit geometry the price-scale drag uses, so the two
 * cannot disagree about where the axis is. The drag itself needs movement to
 * activate, and the axis is outside the crosshair's region, so nothing else
 * claims these taps.
 */
export function createNativePriceAxisResetTapGesture({
  controlZones = [],
  resetViewVisible,
  frame,
  onResetView,
}: NativePriceAxisResetTapGestureInput) {
  if (!frame) return Gesture.Tap().enabled(false);
  const geometry = getNativePriceScaleHitGeometry(frame);

  return Gesture.Tap()
    .numberOfTaps(2)
    .maxDistance(NATIVE_TAP_MAX_DISTANCE)
    .onEnd((event, success) => {
      if (!success) return;
      if (isNativeReservedControlPoint({ controlZones, frame, resetViewVisible, x: event.x, y: event.y })) return;
      if (!canBeginNativePriceScaleGesture(geometry, event.x, event.y)) return;
      runOnJS(onResetView)();
    });
}

export interface NativePaneMaximizeTapGestureInput {
  /**
   * The canvas tap's own context. The double tap arms exactly where the single
   * tap would toggle the crosshair, so the two only ever contend over that one
   * outcome - see the `onTouchesDown` below.
   */
  bracketDragActive: SharedValue<boolean>;
  chartInteractionEnabled: boolean;
  crosshair: NativeCrosshairSharedValues;
  drawingCrosshairFallbackSuppressedUntilMs: SharedValue<number>;
  paneMaximizeCrosshairSnapshotActive: SharedValue<boolean>;
  paneMaximizeCrosshairSnapshotVisible: SharedValue<boolean>;
  paneMaximizeCrosshairSnapshotX: SharedValue<number>;
  paneMaximizeCrosshairSnapshotY: SharedValue<number>;
  drawingTapEnabled: boolean;
  hasContextMenu: boolean;
  orderDragZones: SharedValue<NativeOrderDragZone[]>;
  pricePrecision: number;
  sharedViewport: NativeViewportSharedValues;
  tradeLabelHeight: number;
  tradeLineActionZones: SharedValue<NativeTradeLineActionZone[]>;
  tradeLineRows: SharedValue<NativeTradeLineRow[]>;
  tradeLabelLayout?: SharedValue<NativeTradeLabelLayout>;
  controlZones?: readonly NativeGestureControlZone[];
  resetViewVisible?: SharedValue<boolean>;
  frame: NativeChartFrame | null;
  onTogglePaneMaximize: (paneId: string) => void;
}

/**
 * Double tap a pane to blow it up to the whole canvas, tap again to put the
 * panes back - web's `onPaneDoubleClick`, which native never had.
 *
 * Only armed with a second pane on screen, so a plain chart's taps are left
 * entirely to the crosshair.
 */
export function createNativePaneMaximizeTapGesture({
  bracketDragActive,
  chartInteractionEnabled,
  controlZones = [],
  crosshair,
  drawingCrosshairFallbackSuppressedUntilMs,
  paneMaximizeCrosshairSnapshotActive,
  paneMaximizeCrosshairSnapshotVisible,
  paneMaximizeCrosshairSnapshotX,
  paneMaximizeCrosshairSnapshotY,
  drawingTapEnabled,
  hasContextMenu,
  orderDragZones,
  pricePrecision,
  resetViewVisible,
  frame,
  onTogglePaneMaximize,
  sharedViewport,
  tradeLabelHeight,
  tradeLineActionZones,
  tradeLineRows,
  tradeLabelLayout,
}: NativePaneMaximizeTapGestureInput) {
  if (!frame || frame.panes.length <= 1) return Gesture.Tap().enabled(false);

  return (
    Gesture.Tap()
      .numberOfTaps(2)
      .maxDistance(NATIVE_TAP_MAX_DISTANCE)
      // Armed only where the canvas tap would toggle the crosshair. Anywhere the
      // single tap owns an action - a cancel button, the context-menu button, a
      // drawing - this stands down at touch-down so an impatient double tap on
      // chrome cannot maximize the pane instead of activating that chrome.
      .onTouchesDown((event, stateManager) => {
        const touch = event.changedTouches?.[0] ?? event.allTouches?.[0];
        if (!touch) {
          stateManager.fail();
          return;
        }
        const outcome = resolveNativeCanvasTap(
          { x: touch.x, y: touch.y },
          {
            bracketDragActive: bracketDragActive.value,
            chartInteractionEnabled,
            controlZones,
            resetViewVisible,
            crosshairVisible: crosshair.visible.value,
            crosshairY: crosshair.y.value,
            drawingTapEnabled,
            frame,
            hasContextMenu,
            orderDragZones: orderDragZones.value,
            pricePrecision,
            sharedViewport,
            tradeLabelHeight,
            tradeLineActionZones: tradeLineActionZones.value,
            tradeLineRows: tradeLineRows.value,
            tradeLabelLayout: tradeLabelLayout?.value,
          },
        );
        // `drawingThenCrosshair` still arms the double tap. If pane maximize wins,
        // onEnd below briefly suppresses that JS-thread fallback so it cannot
        // repaint the crosshair after the pane has been maximized.
        if (outcome.kind !== 'crosshair' && outcome.kind !== 'drawingThenCrosshair') {
          stateManager.fail();
          return;
        }
        // A double-tap on an order line with a menu opens the menu (TEAL-62); off one, this keeps it.
        if (
          findNativeOrderLineContextMenuRow({
            controlZones,
            frame,
            resetViewVisible,
            rows: tradeLineRows.value,
            tradeLabelLayout: tradeLabelLayout?.value,
            sharedViewport,
            tradeLabelHeight,
            tradeLineActionZones: tradeLineActionZones.value,
            x: touch.x,
            y: touch.y,
          })
        ) {
          stateManager.fail();
          return;
        }
        if (!paneMaximizeCrosshairSnapshotActive.value) {
          paneMaximizeCrosshairSnapshotActive.value = true;
          paneMaximizeCrosshairSnapshotVisible.value = crosshair.visible.value;
          paneMaximizeCrosshairSnapshotX.value = crosshair.x.value;
          paneMaximizeCrosshairSnapshotY.value = crosshair.y.value;
        }
      })
      .onEnd((event, success) => {
        if (!success) return;
        if (isNativeReservedControlPoint({ controlZones, frame, resetViewVisible, x: event.x, y: event.y })) return;
        if (event.x < frame.contentLeft || event.x >= frame.priceAxisHitLeft) return;
        const pane = getNativePaneAtY(frame, event.y);
        if (!pane) return;
        drawingCrosshairFallbackSuppressedUntilMs.value = Date.now() + 120;
        if (paneMaximizeCrosshairSnapshotActive.value) {
          if (paneMaximizeCrosshairSnapshotVisible.value) {
            crosshair.visible.value = true;
            crosshair.x.value = paneMaximizeCrosshairSnapshotX.value;
            crosshair.y.value = paneMaximizeCrosshairSnapshotY.value;
          } else {
            hideNativeCrosshair(crosshair);
          }
        }
        runOnJS(onTogglePaneMaximize)(pane.id);
      })
      .onFinalize(() => {
        paneMaximizeCrosshairSnapshotActive.value = false;
      })
  );
}

export interface NativeResetViewTapGestureState {
  blockedByContextMenuButton: SharedValue<boolean>;
  maxTravel: SharedValue<number>;
  startX: SharedValue<number>;
  startY: SharedValue<number>;
  startedOnButton: SharedValue<boolean>;
}

export interface NativeResetViewTapGestureInput {
  controlZones?: readonly NativeGestureControlZone[];
  resetViewVisible?: SharedValue<boolean>;
  crosshair?: NativeCrosshairSharedValues;
  frame: NativeChartFrame | null;
  hasContextMenu?: boolean;
  onResetViewTap: (x: number, y: number) => void;
  pricePrecision?: number;
  resetTapGestureState: NativeResetViewTapGestureState;
  sharedViewport?: NativeViewportSharedValues;
}

export function createNativeResetViewTapGesture({
  controlZones = [],
  resetViewVisible,
  crosshair,
  frame,
  hasContextMenu = false,
  onResetViewTap,
  pricePrecision = 2,
  resetTapGestureState,
  sharedViewport,
}: NativeResetViewTapGestureInput) {
  if (!frame) return Gesture.Tap().enabled(false);
  return (
    Gesture.Tap()
      // Visibility is a shared value, and `maxDistance` is gesture config that
      // cannot read one, so the permissive bound is always in force and the
      // travel a hidden button demands is enforced in the handlers instead.
      .maxDistance(NATIVE_RESET_VIEW_HIT_SIZE / 2)
      .onTouchesDown((event) => {
        const touch = event.changedTouches?.[0] ?? event.allTouches?.[0];
        resetTapGestureState.maxTravel.value = 0;
        if (!touch) {
          resetTapGestureState.blockedByContextMenuButton.value = false;
          resetTapGestureState.startedOnButton.value = false;
          return;
        }
        resetTapGestureState.startX.value = touch.x;
        resetTapGestureState.startY.value = touch.y;
        const buttonVisible = resetViewVisible?.value === true;
        // The button's own circle is resolved from the frame by the gestures that
        // must yield to it, so this gesture only has to check foreign zones.
        if (isNativeGestureControlPoint(controlZones, touch.x, touch.y)) {
          resetTapGestureState.blockedByContextMenuButton.value = true;
          resetTapGestureState.startedOnButton.value = false;
          return;
        }
        resetTapGestureState.blockedByContextMenuButton.value = Boolean(
          hasContextMenu &&
          crosshair?.visible.value &&
          isNativeCrosshairContextMenuButtonTap({
            frame,
            crosshairY: crosshair.y.value,
            pricePrecision,
            sharedViewport,
            x: touch.x,
            y: touch.y,
          }),
        );
        resetTapGestureState.startedOnButton.value =
          !resetTapGestureState.blockedByContextMenuButton.value &&
          buttonVisible &&
          isNativeResetViewButtonTap(resolveNativeResetViewButtonLayout(frame), touch.x, touch.y);
      })
      // `maxDistance` used to enforce this continuously. It measures travel, not
      // displacement, so without it a flick that returns to where it started
      // would read as a tap and reveal the button.
      .onTouchesMove((event) => {
        const touch = event.changedTouches?.[0] ?? event.allTouches?.[0];
        if (!touch) return;
        const dx = touch.x - resetTapGestureState.startX.value;
        const dy = touch.y - resetTapGestureState.startY.value;
        resetTapGestureState.maxTravel.value = Math.max(
          resetTapGestureState.maxTravel.value,
          Math.sqrt(dx * dx + dy * dy),
        );
      })
      .onEnd((event, success) => {
        if (!success) return;
        if (resetTapGestureState.blockedByContextMenuButton.value) return;
        if (resetTapGestureState.startedOnButton.value) {
          if (!isNativeResetViewButtonTap(resolveNativeResetViewButtonLayout(frame), event.x, event.y)) return;
        } else if (
          resetTapGestureState.maxTravel.value > NATIVE_TAP_MAX_DISTANCE ||
          !isNativeResetViewTapWithinTolerance(
            resetTapGestureState.startX.value,
            resetTapGestureState.startY.value,
            event.x,
            event.y,
            NATIVE_TAP_MAX_DISTANCE,
          )
        ) {
          return;
        }
        runOnJS(onResetViewTap)(event.x, event.y);
      })
  );
}
