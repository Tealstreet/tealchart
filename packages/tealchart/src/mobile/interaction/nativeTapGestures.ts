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
import { resolveNativeCanvasTap, resolveNativeLabelTapAction, type NativeLabelTapAction } from './nativeCanvasTapResolver';
import { hideNativeCrosshair } from './nativeCrosshair';
import {
  isNativeCrosshairContextMenuButtonTap,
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
  isNativeResetViewRevealTap,
  NATIVE_RESET_VIEW_HIT_SIZE,
  resolveNativeResetViewButtonLayout,
} from './nativeResetViewButton';
import { findNativeBracketDragZone, isNativeTradeLabelLayoutSettling } from './nativeTradeLineHitTest';
import { canBeginNativePriceScaleGesture, getNativePriceScaleHitGeometry } from './nativeViewportGestureState';

/** A canvas tap's press: one `sequence` per touch-down, and the lift in window coordinates. */
export interface NativeCanvasPress {
  sequence: number;
  x: number;
  y: number;
}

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
  onCanvasClick: (time: number, price: number, press: NativeCanvasPress) => void;
  /** A canvas tap in the reset button's reveal strip, which shows the button. */
  onResetViewReveal: () => void;
  onContextMenuTap: (time: number, price: number, anchorX: number, anchorY: number) => void;
  onDrawingPlacementTap: (x: number, y: number) => void;
  /** Whether a select-tool tap here belongs to the drawings layer (`userDrawingsClaimTapAtPoint`). */
  drawingsClaimTapAt: (x: number, y: number) => boolean;
  /** Selects the drawing under the point, or dismisses the selection. */
  onDrawingSelectionTap: (x: number, y: number) => void;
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
  /** The trade-line control at touch-down, 'resetView' for the visible reset button, '' otherwise. */
  tradeLineTapTarget: SharedValue<string>;
  /** The TP/SL line band (`objectType|objectId|tp`) under the finger when this tap went down, '' when none. */
  tradeLineTapBand: SharedValue<string>;
  /** The preview sequence already present at this tap's touch-down. */
  tradeLineTapBandStartSequence: SharedValue<number>;
  /** Counts canvas touch-downs, so a tap delivered twice still reads as one press. */
  canvasPressSequence: SharedValue<number>;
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
  callbacks: { onPlotTap },
  chartInteractionEnabled,
  tradeLinesInFront,
  onTradeLayerTap,
  candleHitBars,
  liveTail,
  commitTradeLineAction,
  controlZones,
  resetViewVisible,
  crosshair,
  frame,
  hasContextMenu,
  barSlotGrid,
  onContextMenuTap,
  onSelectTradeLine,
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
  tradeLineTapBandStartSequence,
  canvasPressSequence,
  bracketDragState,
}: NativeCanvasTapGestureInput) {
  if (!frame) return Gesture.Tap().enabled(false);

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
    if (band === '' || `${state.activeObjectType.value}|${state.activeObjectId.value}|${state.activeBracketType.value}` !== band) {
      return false;
    }
    // A preview left by an earlier touch's drag is not this touch's: a still tap on it is a tap.
    return !state.activeTouchSequence || state.activeTouchSequence.value !== tradeLineTapBandStartSequence.value;
  };
  const bandDragOwnsLift = () => {
    'worklet';
    return isTapBandDragged() && (!bracketDragState.active.value || hasNativeBracketDragPassedCommit(bracketDragState));
  };
  const contextAt = (atTouchDown: boolean) => {
    'worklet';
    const snappedCrosshairY = resolveNativeCrosshairSnappedY(frame, sharedViewport, crosshair.y.value, pricePrecision);
    return {
      bracketDragActive: atTouchDown ? false : hasNativeBracketDragPassedCommit(bracketDragState) || bandDragOwnsLift(),
      chartInteractionEnabled,
      tradeLinesInFront,
      candles: candleHitBars ? { ...candleHitBars.value, liveTail: liveTail?.value ?? null } : undefined,
      controlZones,
      resetViewVisible,
      crosshairVisible: crosshair.visible.value,
      crosshairY: snappedCrosshairY,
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
    };
  };
  const resolveAt = (x: number, y: number) => {
    'worklet';
    return resolveNativeCanvasTap({ x, y }, contextAt(false));
  };
  const tradeLineActionKey = (action: NativeLabelTapAction) => {
    'worklet';
    return action.kind === 'tradeLineAction' ? `${action.objectType}|${action.objectId}|${action.actionType}` : '';
  };

  return Gesture.Tap()
    .maxDistance(NATIVE_TAP_MAX_DISTANCE)
    .onTouchesDown((event) => {
      canvasPressSequence.value += 1;
      const touch = event.allTouches[0];
      const single = event.allTouches.length === 1 && !!touch;
      tradeLineTapBandStartSequence.value = bracketDragState.activeTouchSequence?.value ?? -1;
      // The label's own geometry at touch-down, so a control the drag's lift brings under the finger
      // is not mistaken for the one pressed. The layers are resolved once, at lift.
      const resetButtonOwnsTouch = single && resetViewVisible?.value === true &&
        isNativeResetViewButtonTap(resolveNativeResetViewButtonLayout(frame), touch.x, touch.y) &&
        !(chartInteractionEnabled && hasContextMenu && crosshair.visible.value &&
          isNativeCrosshairContextMenuButtonTap({
            frame, crosshairY: crosshair.y.value, pricePrecision, sharedViewport, x: touch.x, y: touch.y,
          }));
      tradeLineTapTarget.value = resetButtonOwnsTouch
        ? 'resetView'
        : single ? tradeLineActionKey(resolveNativeLabelTapAction(touch, contextAt(true))) : '';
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
      if (!success || tradeLineTapTarget.value === 'resetView') return;
      const outcome = resolveAt(event.x, event.y);

      if (outcome.kind === 'none') return;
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
      // The tap owns its touch from here. A band drag of this touch short of its commit is retired,
      // so its own onEnd, which may follow, cannot commit as well.
      if (bracketDragState.active.value && isTapBandDragged()) clearNativeBracketDragState(bracketDragState);
      if (outcome.kind === 'plot') {
        runOnJS(onPlotTap)(event.x, event.y, outcome.candle, {
          sequence: canvasPressSequence.value,
          x: event.absoluteX,
          y: event.absoluteY,
        });
        return;
      }

      const { tap, action } = outcome;
      if (onTradeLayerTap && tap.tradeLinesInFront !== (tradeLinesInFront !== false)) {
        runOnJS(onTradeLayerTap)(tap.tradeLinesInFront);
      }
      if (action.kind === 'tradeLineAction') {
        // The pan claims an order 2 pt in and lifts its label out of the stack, inside the tap's
        // own 8 pt: a control the lift brought under the finger is not the one it pressed.
        if (tradeLineActionKey(action) !== tradeLineTapTarget.value) return;
        // A drag that committed and released first still previews this line; its buttons wait.
        if (isNativeBracketPreviewOf(bracketDragState, action.objectType, action.objectId)) return;
        // The tap heard the lift first, so it owns the touch: Android's up event can carry the
        // pan past its commit distance in onEnd alone, and the bracket must not move as well.
        if (bracketDragState.active.value) clearNativeBracketDragState(bracketDragState);
        runOnJS(onSelectTradeLine)(action.objectType, action.objectId);
        runOnJS(commitTradeLineAction)(action.objectType, action.objectId, action.actionType);
        return;
      }
      if (action.kind === 'tradeLineSelect') {
        runOnJS(onSelectTradeLine)(action.objectType, action.objectId);
        return;
      }
      if (action.kind === 'tradeAxisTagOverflow') {
        runOnJS(onTradeAxisTagOverflowTap)(action.tagIds, frame.priceAxisLeft, action.centerY);
      }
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
        // A plot tap with no label under it arms the double tap. If pane maximize wins, onEnd
        // below briefly suppresses the canvas tap's JS-thread crosshair so it cannot repaint
        // the crosshair after the pane has been maximized.
        // The reset reveal strip is the canvas's own affordance, so the double tap stays out of it.
        if (outcome.kind !== 'plot' || isNativeResetViewRevealTap(frame, touch.x, touch.y)) {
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
      // The visible button only. A tap in the hidden button's reveal strip is the canvas tap's, which
      // reveals it after every layer above has declined (PLOT_INPUT_LAYERS.md).
      .maxDistance(NATIVE_RESET_VIEW_HIT_SIZE / 2)
      .onTouchesDown((event) => {
        const touch = event.changedTouches?.[0] ?? event.allTouches?.[0];
        if (!touch) {
          resetTapGestureState.blockedByContextMenuButton.value = false;
          resetTapGestureState.startedOnButton.value = false;
          return;
        }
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
      .onEnd((event, success) => {
        if (!success) return;
        if (resetTapGestureState.blockedByContextMenuButton.value || !resetTapGestureState.startedOnButton.value) return;
        if (!isNativeResetViewButtonTap(resolveNativeResetViewButtonLayout(frame), event.x, event.y)) return;
        runOnJS(onResetViewTap)(event.x, event.y);
      })
  );
}
