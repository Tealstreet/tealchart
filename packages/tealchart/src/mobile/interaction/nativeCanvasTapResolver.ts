import type { NativeTradeLabelLayout } from './nativeTradeLineHitTest';
import type { SharedValue } from 'react-native-reanimated';
import type { NativeChartFrame } from '../render/nativeChartFrame';
import type { NativeViewportSharedValues } from '../render/nativeSharedViewport';
import type {
  NativeOrderDragZone,
  NativeTradeLineActionType,
  NativeTradeLineActionZone,
  NativeTradeLineObjectType,
  NativeTradeLineRow,
} from '../utils/tradeLineLayout';
import type { NativeCandleHitSource } from './nativeCandleHitTest';
import type { NativeGestureControlZone } from './nativeGestureControlZones';

import { resolveSeriesLayerTap } from '../../interaction/seriesLayerTap';
import { isNativeCandleAt } from './nativeCandleHitTest';
import { isNativeCrosshairContextMenuButtonTap } from './nativeCrosshairContextMenu';
import { isNativeReservedControlPoint } from './nativeGestureControlZones';
import { isNativeResetViewRevealTap } from './nativeResetViewButton';
import {
  nativeTradeLinePriceToY,
  canBeginNativeChartPan,
  findNativeTradeAxisTagAt,
  getNativeTradeAxisTagOverflowIds,
  getNativeTradeAxisTagOwner,
  findNativeTradeLineActionZone,
  findNativeTradeLineRow,
  isNativeTradeLineTarget,
} from './nativeTradeLineHitTest';

/**
 * The single owner of a canvas tap.
 *
 * Every canvas gesture used to decide for itself whether a tap was its own, and
 * `createNativeChartGesture` says so in its own comment: "Ordering is not
 * ownership. Each broad canvas gesture must reject reserved control zones
 * before it can compete." Under `Gesture.Simultaneous` they all fire, and none
 * of them declines in its recognizer - each accepts every tap and filters
 * inside `onEnd`. The crosshair could not see what the others concluded, so it
 * deferred its toggle a tick and skipped only if somebody called
 * `claimNativeTap`.
 *
 * Claiming was opt-in, which makes leaking the default. Exactly one caller ever
 * claimed, so tapping an order's cancel button toggled the crosshair too. Any
 * tap consumer added later would have done the same.
 *
 * So the point is resolved once, here, and the caller dispatches the single
 * outcome. Crosshair is the else-branch rather than a competitor, and there is
 * nothing left to opt into.
 */

export type NativeCanvasTapOutcome =
  /** Chrome owns the point - a bar, rail or overlay floating above the canvas. */
  | { kind: 'none' }
  | { kind: 'raiseTradeLines' }
  | {
      kind: 'tradeLineAction';
      objectType: NativeTradeLineObjectType;
      objectId: string;
      actionType: NativeTradeLineActionType;
    }
  | {
      kind: 'tradeLineSelect';
      objectType: NativeTradeLineObjectType;
      objectId: string;
    }
  /** A "+N" tag collapsing trade tags the axis cannot hold: its tap lists their orders. */
  | { kind: 'tradeAxisTagOverflow'; tagIds: string[]; centerY: number }
  | { kind: 'crosshairContextMenu' }
  /**
   * Drawings hit-test on the JS thread inside their own callback, so their
   * ownership cannot be settled here with the rest. The caller offers the tap
   * to the drawing system and falls through to the crosshair when it declines.
   * A returned outcome rather than an opt-in claim, so it cannot be forgotten.
   */
  | { kind: 'drawingThenCrosshair'; raiseSeries: boolean }
  /** `raiseSeries`: a candle alone was under the point, so candles go above the trade lines. */
  | { kind: 'crosshair'; raiseSeries: boolean };

export interface NativeCanvasTapContext {
  tradeLinesInFront?: boolean;
  candles?: NativeCandleHitSource;
  bracketDragActive: boolean;
  /**
   * False while a drawing is being placed, which suspends trade-line actions,
   * the crosshair and its context menu.
   *
   * This arrived as three separate nullable frames - `chartInteractionFrame`,
   * `crosshairInteractionFrame` and `dataFrame` - where the first two were the
   * same expression written twice. There is one frame and one flag.
   */
  chartInteractionEnabled: boolean;
  controlZones: readonly NativeGestureControlZone[];
  crosshairVisible: boolean;
  resetViewVisible?: SharedValue<boolean>;
  crosshairY: number;
  drawingTapEnabled: boolean;
  frame: NativeChartFrame;
  hasContextMenu: boolean;
  orderDragZones: readonly NativeOrderDragZone[];
  pricePrecision: number;
  sharedViewport: NativeViewportSharedValues;
  tradeLabelHeight: number;
  tradeLineActionZones: readonly NativeTradeLineActionZone[];
  tradeLineRows: readonly NativeTradeLineRow[];
  tradeLabelLayout?: NativeTradeLabelLayout;
  /** The layout trails what the canvas draws (isNativeTradeLabelLayoutSettling): trade-line taps wait. */
  tradeLabelLayoutSettling?: boolean;
}

/**
 * Most-specific-first, matching the geometric nesting: an action button sits
 * inside a trade-line row, which sits inside the plot area the crosshair claims.
 */
export function resolveNativeCanvasTap(
  point: { x: number; y: number },
  ctx: NativeCanvasTapContext,
): NativeCanvasTapOutcome {
  'worklet';
  // Chrome first, and it is the only gate that returns `none`: a tap that lands
  // on a bar or rail never belonged to the canvas at all.
  if (
    isNativeReservedControlPoint({
      controlZones: ctx.controlZones,
      frame: ctx.frame,
      resetViewVisible: ctx.resetViewVisible,
      x: point.x,
      y: point.y,
    })
  ) {
    return { kind: 'none' };
  }

  // For the frame the gesture-side layout trails a held/live switch, a label under
  // the finger may be its neighbour in this layout, and its ✕ would cancel the wrong
  // order: a tap on any trade-line target does nothing until the layout catches up.
  if (
    ctx.chartInteractionEnabled &&
    ctx.tradeLabelLayoutSettling &&
    isNativeTradeLineTarget({
      actionZones: ctx.tradeLineActionZones,
      orderDragZones: ctx.orderDragZones,
      rows: ctx.tradeLineRows,
      tradeLabelLayout: ctx.tradeLabelLayout,
      x: point.x,
      y: point.y,
      sharedViewport: ctx.sharedViewport,
      frame: ctx.frame,
      tradeLabelHeight: ctx.tradeLabelHeight,
    })
  ) {
    return { kind: 'none' };
  }

  // Candles drawn over a trade line own the tap there, so its label and line do not act.
  let seriesOwnsTap = false;
  let raiseSeries = false;
  if (ctx.chartInteractionEnabled) {
    const onLabel =
      !ctx.bracketDragActive &&
      isNativeTradeLineTarget({
        actionZones: ctx.tradeLineActionZones,
        orderDragZones: ctx.orderDragZones,
        rows: ctx.tradeLineRows,
        tradeLabelLayout: ctx.tradeLabelLayout,
        x: point.x,
        y: point.y,
        sharedViewport: ctx.sharedViewport,
        frame: ctx.frame,
        tradeLabelHeight: ctx.tradeLabelHeight,
      });
    const onLine =
      !ctx.bracketDragActive &&
      point.x >= ctx.frame.contentLeft &&
      point.x < ctx.frame.priceAxisLeft &&
      point.y >= ctx.frame.mainPane.top && point.y < ctx.frame.mainPane.top + ctx.frame.mainPane.height &&
      ctx.tradeLineRows.some(
        (row) =>
          !row.axisTag &&
          ((point.x >= (row.leftLineStartX ?? Infinity) && point.x < (row.leftLineEndX ?? -Infinity)) ||
           (point.x >= (row.rightLineStartX ?? Infinity) && point.x < (row.rightLineEndX ?? -Infinity))) &&
          Math.abs(
            point.y -
              nativeTradeLinePriceToY(row.price, ctx.tradeLabelLayout?.staticPriceScale, ctx.sharedViewport, ctx.frame),
          ) <= 3,
      );
    const tradeLinesInFront = ctx.tradeLinesInFront !== false;
    const onCandle = isNativeCandleAt({
      candles: ctx.candles,
      frame: ctx.frame,
      sharedViewport: ctx.sharedViewport,
      x: point.x,
      y: point.y,
    });
    const layer = resolveSeriesLayerTap(onLabel || onLine, onCandle, tradeLinesInFront);
    // Raising trades consumes the tap, and a bare line has no action to take.
    if (layer.owner === 'trades' && (!tradeLinesInFront || !onLabel)) return { kind: 'raiseTradeLines' };
    seriesOwnsTap = layer.owner === 'series';
    raiseSeries = tradeLinesInFront && !layer.tradeLinesInFront;
  }

  // Mid-bracket-drag the action buttons are not live, matching the gate the
  // trade-line tap applied for itself.
  if (ctx.chartInteractionEnabled && !ctx.bracketDragActive && !seriesOwnsTap) {
    const zone = findNativeTradeLineActionZone({
      zones: ctx.tradeLineActionZones,
      rows: ctx.tradeLineRows,
      tradeLabelLayout: ctx.tradeLabelLayout,
      x: point.x,
      y: point.y,
      sharedViewport: ctx.sharedViewport,
      frame: ctx.frame,
      tradeLabelHeight: ctx.tradeLabelHeight,
    });
    // A TP/SL line is dragged, not pressed: a tap on it selects its order.
    if (zone?.lineDrag) {
      return { kind: 'tradeLineSelect', objectType: zone.objectType, objectId: zone.objectId };
    }
    if (zone) {
      return {
        kind: 'tradeLineAction',
        objectType: zone.objectType,
        objectId: zone.objectId,
        actionType: zone.actionType,
      };
    }
  }

  // Deliberately geometry-only, like the gesture it replaces: the button floats
  // beside the crosshair and gating it on control zones would suppress
  // legitimate taps near chrome.
  if (
    ctx.chartInteractionEnabled &&
    ctx.hasContextMenu &&
    ctx.crosshairVisible &&
    isNativeCrosshairContextMenuButtonTap({
      frame: ctx.frame,
      crosshairY: ctx.crosshairY,
      pricePrecision: ctx.pricePrecision,
      sharedViewport: ctx.sharedViewport,
      x: point.x,
      y: point.y,
    })
  ) {
    return { kind: 'crosshairContextMenu' };
  }

  // The reveal target is not a control zone; it is a frame-relative affordance
  // centered on the reset button, and the crosshair yields only to that target.
  if (isNativeResetViewRevealTap(ctx.frame, point.x, point.y)) return { kind: 'none' };

  if (ctx.chartInteractionEnabled) {
    // A drawn axis tag selects its own order, a TP/SL tag its owner, and "+N" lists those it holds.
    const tag = findNativeTradeAxisTagAt({
      tradeLabelLayout: ctx.tradeLabelLayout,
      x: point.x,
      y: point.y,
      frame: ctx.frame,
    });
    if (tag && ctx.tradeLabelLayout && tag.overflowCount !== undefined) {
      return {
        kind: 'tradeAxisTagOverflow',
        tagIds: getNativeTradeAxisTagOverflowIds(ctx.tradeLabelLayout, tag),
        centerY: tag.centerY,
      };
    }
    const owner = tag ? getNativeTradeAxisTagOwner(tag) : null;
    if (owner) return { kind: 'tradeLineSelect', objectType: owner.objectType, objectId: owner.objectId };
    if (tag) return { kind: 'none' };
    const tradeLineRow = seriesOwnsTap ? null : findNativeTradeLineRow({
      rows: ctx.tradeLineRows,
      tradeLabelLayout: ctx.tradeLabelLayout,
      x: point.x,
      y: point.y,
      sharedViewport: ctx.sharedViewport,
      frame: ctx.frame,
      tradeLabelHeight: ctx.tradeLabelHeight,
    });
    if (tradeLineRow) {
      return {
        kind: 'tradeLineSelect',
        objectType: tradeLineRow.objectType,
        objectId: tradeLineRow.objectId,
      };
    }
  }

  if (ctx.drawingTapEnabled) return { kind: 'drawingThenCrosshair', raiseSeries };
  if (!ctx.chartInteractionEnabled) return { kind: 'none' };

  // A tap on a trade-line row or order drag zone belongs to that line even when
  // it misses an action button, so the crosshair must not swallow it.
  if (
    !seriesOwnsTap &&
    !canBeginNativeChartPan({
      actionZones: ctx.tradeLineActionZones,
      orderDragZones: ctx.orderDragZones,
      rows: ctx.tradeLineRows,
      tradeLabelLayout: ctx.tradeLabelLayout,
      x: point.x,
      y: point.y,
      sharedViewport: ctx.sharedViewport,
      frame: ctx.frame,
      tradeLabelHeight: ctx.tradeLabelHeight,
    })
  ) {
    return { kind: 'none' };
  }

  return { kind: 'crosshair', raiseSeries };
}
