import type { OemsActionManager } from '../../interaction/oemsActionManager';
import type { OrderLineRenderData, PositionLineRenderData } from '../../types';
import type { NativeTradeLineActionType, NativeTradeLineObjectType } from '../utils/tradeLineLayout';
import type { NativeTradeLineBracketType } from './nativeOemsDragState';
import type { NativeOemsTradingLineState } from './nativeOemsLineState';
import type { NativeMissedMove } from './nativeOrderMoveLease';

import { isPromiseLike, OemsActionRefusedError } from '../../interaction/oemsActionManager';
import { getNativeOrderObjectId, getNativePositionObjectId } from '../utils/tradeLineLayout';
import {
  getNativeOrderLineState,
  getNativePositionLineState,
  isNativeOrderLineRenderData,
} from './nativeOemsLineState';

export interface NativeOemsCommitResult {
  forceUpdate: boolean;
}

export interface NativeOemsDragCommitResult extends NativeOemsCommitResult {
  clearDrag: boolean;
}

export const NATIVE_MOVE_UNANSWERED =
  'The last change to this order has no answer yet, so this move was not made. Try again in a moment.';
export const NATIVE_MOVE_LINE_CHANGED = 'The order changed while you were moving it, so it was not moved.';
export const NATIVE_MOVE_TOO_LATE = 'The app was busy for too long, so this move was not made. Try again.';
export const NATIVE_MOVE_BEFORE_SCALE =
  'The line went to Scale before its first move was sent, so that move was not made. Drag the line again to move it.';
export const nativeMissedMoveMessage = (why: NativeMissedMove) =>
  why === 'late' ? NATIVE_MOVE_TOO_LATE : NATIVE_MOVE_LINE_CHANGED;

export function startNativeOrderMoveAction({
  manager,
  orderLines,
  objectId,
  nextPrice,
}: {
  manager: OemsActionManager<NativeOemsTradingLineState>;
  orderLines: readonly OrderLineRenderData[];
  objectId: string;
  nextPrice: number;
}): NativeOemsDragCommitResult {
  const order = orderLines.find((line) => getNativeOrderObjectId(line) === objectId);
  if (!order?.callbacks?.onMove) {
    return { clearDrag: true, forceUpdate: false };
  }

  const originalState = getNativeOrderLineState(order);
  const result = manager.startAction({
    objectType: 'order',
    objectId,
    kind: 'orderMove',
    originalState,
    optimisticState: {
      ...originalState,
      price: nextPrice,
    },
    // onMoving cues the onMove that follows (TEAL-211), sent only from the admitted action, so a
    // refused or abandoned move leaves no amend intent. It must be synchronous, as TradingView's is:
    // a deferred amend could outlive its reservation or line. Refusals reach onActionFailed (TEAL-232).
    callback: () => {
      const moving = order.callbacks?.onMoving?.(nextPrice);
      if (isPromiseLike(moving)) {
        console.warn('[tealchart] Order move refused: onMoving returned a promise; it must be synchronous.');
        Promise.resolve(moving).then(undefined, (error: unknown) => {
          console.warn('[tealchart] The refused move\'s onMoving rejected:', error);
        });
        throw new OemsActionRefusedError('onMoving returned a promise; it must be synchronous.');
      }
      return order.callbacks?.onMove?.(nextPrice);
    },
  });

  // The manager refuses a second click quietly; a move is seen to jump back, so the trader is told.
  if (result.reason === 'conflicting-action')
    manager.reportRefusedMove({ objectType: 'order', objectId, kind: 'orderMove' }, NATIVE_MOVE_UNANSWERED);

  return {
    clearDrag: !result.accepted || result.completedSynchronously,
    forceUpdate: !result.accepted || result.completedSynchronously,
  };
}

export const nativeBracketMoveKind = (objectType: NativeTradeLineObjectType, bracketType: NativeTradeLineBracketType) =>
  objectType === 'order'
    ? bracketType === 'tp'
      ? ('orderTpMove' as const)
      : ('orderSlMove' as const)
    : bracketType === 'tp'
      ? ('positionTpMove' as const)
      : ('positionSlMove' as const);

export function startNativeBracketMoveAction({
  manager,
  orderLines,
  positionLines,
  objectType,
  objectId,
  bracketType,
  price,
  partialPercent,
}: {
  manager: OemsActionManager<NativeOemsTradingLineState>;
  orderLines: readonly OrderLineRenderData[];
  positionLines: readonly PositionLineRenderData[];
  objectType: NativeTradeLineObjectType;
  objectId: string;
  bracketType: NativeTradeLineBracketType;
  price: number;
  partialPercent?: number;
}): NativeOemsDragCommitResult {
  const line =
    objectType === 'order'
      ? orderLines.find((candidate) => getNativeOrderObjectId(candidate) === objectId)
      : positionLines.find((candidate) => getNativePositionObjectId(candidate) === objectId);
  if (!line) {
    return { clearDrag: true, forceUpdate: false };
  }

  const originalState = isNativeOrderLineRenderData(line)
    ? getNativeOrderLineState(line)
    : getNativePositionLineState(line);
  const existingBracketPrice = bracketType === 'tp' ? originalState.takeProfit : originalState.stopLoss;
  const callback = bracketType === 'tp' ? line.callbacks?.onTPMoveEnd : line.callbacks?.onSLMoveEnd;
  const kind = nativeBracketMoveKind(objectType, bracketType);
  const result = manager.startAction({
    objectType,
    objectId,
    kind,
    originalState,
    optimisticState: {
      ...originalState,
      ...(bracketType === 'tp' ? { takeProfit: price } : { stopLoss: price }),
    },
    settleOnCallback: typeof existingBracketPrice !== 'number',
    callback: () => callback?.(price, partialPercent),
  });
  if (result.reason === 'conflicting-action')
    manager.reportRefusedMove({ objectType, objectId, kind }, NATIVE_MOVE_UNANSWERED);

  return {
    clearDrag: !result.accepted || result.completedSynchronously,
    forceUpdate: !result.accepted || result.completedSynchronously,
  };
}

export function startNativeTradeLineAction({
  manager,
  orderLines,
  positionLines,
  objectType,
  objectId,
  actionType,
}: {
  manager: OemsActionManager<NativeOemsTradingLineState>;
  orderLines: readonly OrderLineRenderData[];
  positionLines: readonly PositionLineRenderData[];
  objectType: NativeTradeLineObjectType;
  objectId: string;
  actionType: NativeTradeLineActionType;
}): NativeOemsCommitResult {
  if (objectType === 'order') {
    const order = orderLines.find((line) => getNativeOrderObjectId(line) === objectId);
    if (!order || order.actionState?.isPending) return { forceUpdate: false };
    const originalState = getNativeOrderLineState(order);
    const callback =
      actionType === 'cancel'
        ? order.callbacks?.onCancel
        : actionType === 'tp'
          ? order.callbacks?.onTPClick
          : actionType === 'sl'
            ? order.callbacks?.onSLClick
            : undefined;
    if (!callback) return { forceUpdate: false };
    const result = manager.startAction({
      objectType,
      objectId,
      kind: actionType === 'cancel' ? 'orderCancel' : actionType === 'tp' ? 'tpClick' : 'slClick',
      originalState,
      optimisticState: originalState,
      confirmsRemoved: actionType === 'cancel',
      callback,
    });
    return { forceUpdate: result.completedSynchronously };
  }

  const position = positionLines.find((line) => getNativePositionObjectId(line) === objectId);
  if (!position || position.actionState?.isPending) return { forceUpdate: false };
  const originalState = getNativePositionLineState(position);
  const callback =
    actionType === 'close'
      ? position.callbacks?.onClose
      : actionType === 'reverse'
        ? position.callbacks?.onReverse
        : actionType === 'tp'
          ? position.callbacks?.onTPClick
          : actionType === 'sl'
            ? position.callbacks?.onSLClick
            : undefined;
  if (!callback) return { forceUpdate: false };
  const result = manager.startAction({
    objectType,
    objectId,
    kind:
      actionType === 'close'
        ? 'positionClose'
        : actionType === 'reverse'
          ? 'positionReverse'
          : actionType === 'tp'
            ? 'tpClick'
            : 'slClick',
    originalState,
    optimisticState: originalState,
    confirmsRemoved: actionType === 'close' || actionType === 'reverse',
    callback,
  });
  return { forceUpdate: result.completedSynchronously };
}
