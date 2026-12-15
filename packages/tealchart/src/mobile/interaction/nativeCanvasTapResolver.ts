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
import type { PlotTap } from '../../interaction/plotInputLayers';
import type { NativeCandleHitSource } from './nativeCandleHitTest';
import type { NativeGestureControlZone } from './nativeGestureControlZones';

import { resolvePlotTap } from '../../interaction/plotInputLayers';
import { isNativeCandleAt } from './nativeCandleHitTest';
import { isNativeCrosshairContextMenuButtonTap } from './nativeCrosshairContextMenu';
import { isNativeReservedControlPoint } from './nativeGestureControlZones';
import {
  findNativeTradeAxisTagAt,
  getNativeTradeAxisTagOverflowIds,
  getNativeTradeAxisTagOwner,
  findNativeTradeLineActionZone,
  findNativeTradeLineRow,
  isNativeTradeLineTarget,
} from './nativeTradeLineHitTest';

/**
 * The native entry point of the plot input layer engine (PLOT_INPUT_LAYERS.md).
 *
 * Chrome is resolved here first and never reaches the plot layers. The plot layers are then decided
 * once, by the shared `resolvePlotTap`. A label under the finger is resolved here, on the UI thread:
 * labels outrank drawings in both layer orders, so the drawing hit cannot change the result, and the
 * label's action must retire a live TP/SL drag before the pan's own onEnd. Any other plot tap goes to
 * JS whole (`plot`), where drawings are hit-tested, and is resolved there by the same function.
 */

/** What a label that claims a tap does with it. */
export type NativeLabelTapAction =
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
  /** The label claims the tap and does nothing: a liquidation tag, or a raise-only tap. */
  | { kind: 'none' };

export type NativeCanvasTapOutcome =
  /** Chrome owns the point, a TP/SL drag owns the lift, or the label layout has not caught up. */
  | { kind: 'none' }
  | { kind: 'crosshairContextMenu' }
  /** A trade label or tag is under the finger: the layers are resolved, and the label's action. */
  | { kind: 'label'; tap: PlotTap; action: NativeLabelTapAction }
  /** No label: drawings, candles and the canvas are resolved on JS, where drawings hit-test. */
  | { kind: 'plot'; candle: boolean };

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

/** What the label under the point would do: its own geometry, before any layer is resolved. */
export function resolveNativeLabelTapAction(
  point: { x: number; y: number },
  ctx: NativeCanvasTapContext,
): NativeLabelTapAction {
  'worklet';
  const zone = findNativeTradeLineActionZone({
    zones: ctx.tradeLineActionZones,
    rows: ctx.tradeLineRows,
    tradeLabelLayout: ctx.tradeLabelLayout,
    x: point.x,
    y: point.y,
    sharedViewport: ctx.sharedViewport,
    frame: ctx.frame,
    tradeLabelHeight: ctx.tradeLabelHeight,
    purpose: 'tap',
  });
  if (zone) {
    return { kind: 'tradeLineAction', objectType: zone.objectType, objectId: zone.objectId, actionType: zone.actionType };
  }
  // A drawn axis tag selects its own order, a TP/SL tag its owner, and "+N" lists those it holds.
  const tag = findNativeTradeAxisTagAt({ tradeLabelLayout: ctx.tradeLabelLayout, x: point.x, y: point.y, frame: ctx.frame });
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
  const row = findNativeTradeLineRow({
    rows: ctx.tradeLineRows,
    tradeLabelLayout: ctx.tradeLabelLayout,
    x: point.x,
    y: point.y,
    sharedViewport: ctx.sharedViewport,
    frame: ctx.frame,
    tradeLabelHeight: ctx.tradeLabelHeight,
  });
  return row ? { kind: 'tradeLineSelect', objectType: row.objectType, objectId: row.objectId } : { kind: 'none' };
}

export function resolveNativeCanvasTap(
  point: { x: number; y: number },
  ctx: NativeCanvasTapContext,
): NativeCanvasTapOutcome {
  'worklet';
  // Chrome first: a tap on a bar, rail or overlay never belonged to the plot.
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

  // A TP/SL drag that moved past its commit distance owns this touch: the lift is its release.
  if (ctx.bracketDragActive) return { kind: 'none' };

  // The crosshair's "+" floats above the plot. Geometry only, like the button it is: gating it
  // on control zones would suppress legitimate taps near chrome.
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

  const candle = isNativeCandleAt({
    candles: ctx.candles,
    frame: ctx.frame,
    sharedViewport: ctx.sharedViewport,
    x: point.x,
    y: point.y,
  });
  // An armed drawing tool suspends trade-line interaction: JS hands the tap to the tool.
  if (!ctx.chartInteractionEnabled) return { kind: 'plot', candle };

  const label = isNativeTradeLineTarget({
    actionZones: ctx.tradeLineActionZones,
    orderDragZones: ctx.orderDragZones,
    rows: ctx.tradeLineRows,
    tradeLabelLayout: ctx.tradeLabelLayout,
    x: point.x,
    y: point.y,
    sharedViewport: ctx.sharedViewport,
    frame: ctx.frame,
    tradeLabelHeight: ctx.tradeLabelHeight,
    purpose: 'tap',
  });
  // The price and time axes are chrome below their own trade tags: a tap there that no tag claimed
  // reaches no plot layer, as on web.
  if (!label) {
    return point.x >= ctx.frame.priceAxisLeft || point.y >= ctx.frame.timeAxisTop ? { kind: 'none' } : { kind: 'plot', candle };
  }
  // For the frame the gesture-side layout trails a held/live switch, a label under the finger may
  // be its neighbour in this layout, and its ✕ would cancel the wrong order: nothing acts until it
  // catches up.
  if (ctx.tradeLabelLayoutSettling) return { kind: 'none' };

  const tap = resolvePlotTap(
    { drawingTool: false, label: true, drawing: false, candle },
    ctx.tradeLinesInFront !== false,
  );
  return { kind: 'label', tap, action: tap.labelActs ? resolveNativeLabelTapAction(point, ctx) : { kind: 'none' } };
}
