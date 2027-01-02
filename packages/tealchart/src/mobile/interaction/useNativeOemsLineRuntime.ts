import type { OemsActionFailure, OemsActionSettlement } from '../../interaction/oemsActionManager';
import type { TealchartApi } from '../../TealchartApi';
import type { ExecutionLineRenderData, OrderLineRenderData, PositionLineRenderData } from '../../types';
import type { NativeLiveTailChannel } from '../render/nativeLiveTail';
import type { NativeTradeLineActionType, NativeTradeLineObjectType } from '../utils/tradeLineLayout';
import type {
  NativeBracketDragInteractionState,
  NativeOrderDragInteractionState,
  NativeTradeLineBracketType,
} from './nativeOemsDragState';
import type { NativeOemsTradingLineState } from './nativeOemsLineState';
import type { NativeOrderMoveGesture } from './nativeOrderMoveLease';
import type { NativeBracketScaleRuntime } from './useNativeBracketScale';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';

import { useAnimatedReaction } from 'react-native-reanimated';
import { runOnJS } from 'react-native-worklets';

import { OemsActionManager } from '../../interaction/oemsActionManager';
import { hasBracketPrice } from '../../interaction/oemsLineState';
import { getTealchartApiLineRenderSnapshot } from '../../TealchartApi';
import { reuseNativeRenderList } from '../utils/nativeLineSnapshotReuse';
import { getNativeOrderObjectId, getNativePositionObjectId } from '../utils/tradeLineLayout';
import {
  clearNativeBracketDragState,
  clearNativeOrderDragPreview,
  clearNativeOrderDragState,
  hasNativeBracketTouchState,
  hasNativeOrderTouchState,
  NATIVE_BRACKET_DRAG_BUSY,
  NATIVE_ORDER_DRAG_BUSY,
  resolveNativeDragBusyMask,
  shouldClearNativeBracketDragForSnapshot,
  shouldClearNativeOrderDragForSnapshot,
  shouldRetireActiveNativeBracketDrag,
} from './nativeOemsDragState';
import {
  NATIVE_MOVE_BEFORE_SCALE,
  NATIVE_MOVE_LINE_CHANGED,
  nativeBracketMoveKind,
  nativeMissedMoveMessage,
  startNativeBracketMoveAction,
  startNativeOrderMoveAction,
  startNativeTradeLineAction,
} from './nativeOemsLineActions';
import {
  applyNativeOrderActionState,
  applyNativePositionActionState,
  confirmNativeOrderLineSnapshots,
  confirmNativePositionLineSnapshots,
} from './nativeOemsLineState';
import { createNativeOrderMoveLease } from './nativeOrderMoveLease';
import { useNativeBracketScale } from './useNativeBracketScale';
import { useNativeCallback } from './useNativeCallback';

/** Long enough that a normal venue round trip never hits it, short enough that a
 *  stranded preview is not left on the chart. */
const NATIVE_BRACKET_PREVIEW_HANDOFF_TIMEOUT_MS = 6000;

export interface NativeOemsDragHandoff {
  objectId: string;
  seq: number;
}

export interface NativeOemsBracketDragHandoff {
  objectId: string;
  objectType: NativeTradeLineObjectType;
  seq: number;
}

/**
 * Decides when a committed drag lets go of its line.
 *
 * Three states, and the third is the one that gets forgotten. A live gesture
 * owns its line outright. A pending action means the optimistic price is drawn,
 * so the preview has somewhere to hand off to. And an action that is simply
 * *gone* - a rejected callback, a `false`, a timeout - has to release too, or
 * the preview keeps drawing where the user dropped it while its drag zone stays
 * at the price the venue still holds. The line then looks solid and untouchable:
 * every tap lands on empty chart, because the line is not where it appears.
 *
 * `handoff` is set only between a commit and the projection catching up, which
 * is what stops the gone-action branch from retiring a preview whose action has
 * not been started yet - the commit reaches JS a frame after the finger lifts.
 */
export function shouldReleaseNativeOrderDragForSnapshot({
  dragActive,
  handoff,
  hasAction,
  pendingObserved,
}: {
  dragActive: boolean;
  handoff: NativeOemsDragHandoff | null;
  hasAction: (objectId: string) => boolean;
  pendingObserved: boolean;
}): boolean {
  if (dragActive) return false;
  if (pendingObserved) return true;
  return handoff !== null && !hasAction(handoff.objectId);
}

/**
 * The same retirement, decided from a settle rather than a snapshot.
 *
 * A settle fires for a confirm, a `false`, a rejection and a timeout alike, so
 * it is the deterministic signal; a snapshot is not, because a cancelled move
 * rolls the price back to what it already was and the snapshot never changes.
 */
export function shouldReleaseNativeOrderDragOnSettle({
  dragActive,
  handoff,
  objectId,
  objectType,
}: {
  dragActive: boolean;
  handoff: NativeOemsDragHandoff | null;
  objectId: string;
  objectType: string;
}): boolean {
  if (objectType !== 'order') return false;
  if (handoff === null || handoff.objectId !== objectId) return false;
  // Nothing retires a live gesture - see shouldReleaseNativeOrderDragForSnapshot.
  return !dragActive;
}

export function shouldApplyNativeOrderPreviewRelease({
  activeObjectId,
  dragActive,
  handoff,
  latestSeq,
}: {
  activeObjectId: string;
  dragActive: boolean;
  handoff: NativeOemsDragHandoff;
  latestSeq: number;
}): boolean {
  return !dragActive && latestSeq === handoff.seq && activeObjectId === handoff.objectId;
}

export function shouldApplyNativeBracketPreviewRelease({
  activeObjectId,
  activeObjectType,
  dragActive,
  handoff,
  latestSeq,
}: {
  activeObjectId: string;
  activeObjectType: NativeTradeLineObjectType | '';
  dragActive: boolean;
  handoff: NativeOemsBracketDragHandoff;
  latestSeq: number;
}): boolean {
  return (
    !dragActive &&
    latestSeq === handoff.seq &&
    activeObjectId === handoff.objectId &&
    activeObjectType === handoff.objectType
  );
}

function findNativeBracketLine(
  orderLines: readonly OrderLineRenderData[],
  positionLines: readonly PositionLineRenderData[],
  objectType: NativeTradeLineObjectType,
  objectId: string,
): OrderLineRenderData | PositionLineRenderData | undefined {
  return objectType === 'order'
    ? orderLines.find((line) => getNativeOrderObjectId(line) === objectId)
    : positionLines.find((line) => getNativePositionObjectId(line) === objectId);
}

function nativeBracketMoveCallback(
  line: OrderLineRenderData | PositionLineRenderData | undefined,
  bracketType: NativeTradeLineBracketType,
) {
  return bracketType === 'tp' ? line?.callbacks?.onTPMoveEnd : line?.callbacks?.onSLMoveEnd;
}

function nativeBracketField(bracketType: NativeTradeLineBracketType) {
  return bracketType === 'tp' ? 'takeProfit' : 'stopLoss';
}

/**
 * Whether the preview on screen is of a released drag that JS has not handled yet. Nothing else may take it down:
 * its queued begin would find the line gone and refuse, and the move would be lost without a word.
 */
function isNativePreviewUnhandled(state: { activeTouchSequence?: { value: number } }, handledTouch: number): boolean {
  return !!state.activeTouchSequence && state.activeTouchSequence.value > handledTouch;
}

/**
 * Whether a drag's start may still capture its line when it reaches JS. A busy JS thread gets it after the next
 * finger has landed, and the state is that touch's by then. Refused, the finished move would be lost.
 */
function canBeginNativeMove(
  state: { touchSequence: { value: number }; touchStartedAt: { value: number } },
  gesture: NativeOrderMoveGesture,
  showsLine: boolean,
): boolean {
  if (!gesture) return false;
  const sequence = state.touchSequence.value;
  if (sequence !== gesture.sequence) return sequence > gesture.sequence;
  return state.touchStartedAt.value === gesture.startedAt && showsLine;
}

/** Whether a captured, released move may go out. Its touch either still owns the drag state, or a newer one does. */
function canCommitNativeMove(
  state: {
    active: { value: boolean };
    activeObjectId: { value: string };
    touchSequence: { value: number };
  },
  objectId: string,
  gesture: NativeOrderMoveGesture,
  ownsState: boolean,
): boolean {
  if (!ownsState) return state.touchSequence.value > gesture.sequence;
  // An earlier move's answer can have cleared the preview since the release.
  const shown = state.activeObjectId.value;
  return !state.active.value && (!shown || shown === objectId);
}

function nativeBracketLeaseKey(
  objectType: NativeTradeLineObjectType,
  objectId: string,
  bracketType: NativeTradeLineBracketType,
) {
  return `${objectType}\n${objectId}\n${bracketType}`;
}

export interface NativeOemsLineSnapshot {
  orderLines: readonly OrderLineRenderData[];
  positionLines: readonly PositionLineRenderData[];
  executionLines: readonly ExecutionLineRenderData[];
}

export interface NativeOemsLineRuntimeInput {
  bracketDragInteractionState: NativeBracketDragInteractionState;
  chartApi: TealchartApi;
  forceUpdate: () => void;
  liveTail: Pick<NativeLiveTailChannel, 'latestPrice' | 'tail'>;
  /** A refused or failed line action the chart caught before the host could report it (TEAL-232). */
  onOemsActionFailed?: (failure: OemsActionFailure) => void;
  orderDragState: NativeOrderDragInteractionState;
  pricePrecision: number;
  /** The market on screen: a held Scale line belongs to one. */
  symbol?: string;
}

export interface NativeOemsLineRuntime {
  bracketScale: NativeBracketScaleRuntime;
  holdBracketScale: (
    objectId: string,
    bracketType: NativeTradeLineBracketType,
    price: number,
    x: number,
    gesture: NativeOrderMoveGesture,
  ) => void;
  beginBracketMove: (
    objectType: NativeTradeLineObjectType,
    objectId: string,
    bracketType: NativeTradeLineBracketType,
    gesture: NativeOrderMoveGesture,
    /** The drag took hold of the TP or SL line itself, so one must exist. Its chip can also place a first one. */
    lineDrag?: boolean,
  ) => void;
  beginOrderMove: (objectId: string, gesture: NativeOrderMoveGesture) => void;
  clearNativeBracketDrag: () => void;
  clearNativeOrderDrag: () => void;
  commitBracketMove: (
    objectType: NativeTradeLineObjectType,
    objectId: string,
    bracketType: NativeTradeLineBracketType,
    price: number,
    partialPercent: number | undefined,
    gesture: NativeOrderMoveGesture,
  ) => void;
  commitOrderMove: (objectId: string, nextPrice: number, gesture: NativeOrderMoveGesture) => void;
  commitTradeLineAction: (
    objectType: NativeTradeLineObjectType,
    objectId: string,
    actionType: NativeTradeLineActionType,
  ) => void;
  lineSnapshot: NativeOemsLineSnapshot;
  /**
   * The lines as the next render would read them, or null while an action or drag hand-off
   * is in flight, when only a render may decide what the lines show (TEAL-402).
   */
  readSettledLineSnapshot: () => NativeOemsLineSnapshot | null;
  syncNativeOemsDragStateForSnapshot: () => void;
}

export function useNativeOemsLineRuntime({
  bracketDragInteractionState,
  chartApi,
  forceUpdate,
  liveTail,
  onOemsActionFailed,
  orderDragState,
  pricePrecision,
  symbol = '',
}: NativeOemsLineRuntimeInput): NativeOemsLineRuntime {
  // The manager is built once but the tick follows the symbol, so it reads a ref.
  const pricePrecisionRef = useRef(pricePrecision);
  pricePrecisionRef.current = pricePrecision;
  const oemsActionsRef = useRef<OemsActionManager<NativeOemsTradingLineState> | null>(null);
  // Built once, so the settle handler is reached through a ref that each render
  // refreshes - see where it is assigned for why the settle is load-bearing.
  const onOemsActionSettledRef = useRef<
    ((settlement: OemsActionSettlement<NativeOemsTradingLineState>) => void) | null
  >(null);
  // Held only while committed: neither a suspended render nor an unmounted chart hears a failure.
  const onOemsActionFailedRef = useRef<typeof onOemsActionFailed>(undefined);
  useLayoutEffect(() => {
    onOemsActionFailedRef.current = onOemsActionFailed;
    return () => {
      onOemsActionFailedRef.current = undefined;
    };
  }, [onOemsActionFailed]);
  if (!oemsActionsRef.current) {
    oemsActionsRef.current = new OemsActionManager<NativeOemsTradingLineState>({
      priceTolerance: () => pricePrecisionRef.current,
      onChange: forceUpdate,
      onSettle: (settlement) => onOemsActionSettledRef.current?.(settlement),
      onActionFailed: (failure) => onOemsActionFailedRef.current?.(failure),
    });
  }
  const oemsActions = oemsActionsRef.current;
  const latestOrderLinesRef = useRef<OrderLineRenderData[]>([]);
  const latestPositionLinesRef = useRef<PositionLineRenderData[]>([]);
  const orderMoveLease = useMemo(
    () => createNativeOrderMoveLease<OrderLineRenderData>(() => Date.now(), orderDragState.touchSequence?.value ?? 0),
    [chartApi, orderDragState],
  );
  // A first queued begin has not advanced the lease's sequence floor yet.
  // Fence callbacks by this chart/state lifetime as well as by the touch lease.
  const orderMoveLifetime = useMemo(() => ({ active: false }), [orderMoveLease]);
  useLayoutEffect(() => {
    orderMoveLifetime.active = true;
    return () => {
      orderMoveLifetime.active = false;
      orderMoveLease.retire();
    };
  }, [orderMoveLease, orderMoveLifetime]);
  // A TP/SL drag holds the same touch lease and lifetime fence as an order move.
  const bracketMoveLease = useMemo(
    () =>
      createNativeOrderMoveLease<OrderLineRenderData | PositionLineRenderData>(
        () => Date.now(),
        bracketDragInteractionState.touchSequence?.value ?? 0,
      ),
    [chartApi, bracketDragInteractionState],
  );
  const bracketMoveLifetime = useMemo(() => ({ active: false }), [bracketMoveLease]);
  useLayoutEffect(() => {
    bracketMoveLifetime.active = true;
    return () => {
      bracketMoveLifetime.active = false;
      bracketMoveLease.retire();
    };
  }, [bracketMoveLease, bracketMoveLifetime]);
  // Set only between an order commit and the projection carrying its price.
  const orderHandoffRef = useRef<NativeOemsDragHandoff | null>(null);
  // Set only between a bracket commit and the projection carrying its price.
  const bracketHandoffRef = useRef<{
    objectId: string;
    objectType: NativeTradeLineObjectType;
    seq: number;
  } | null>(null);
  const orderHandoffSeqRef = useRef(0);
  // The newest touch whose release reached JS, for `isNativePreviewUnhandled`.
  const handledOrderTouchRef = useRef(0);
  const handledBracketTouchRef = useRef(0);
  /** A released TP/SL move left to a later drag of its line, whose release is the next one to reach JS. */
  const heldBackBracketMoveRef = useRef<Parameters<typeof oemsActions.reportRefusedMove>[0] | null>(null);
  const bracketHandoffSeqRef = useRef(0);
  // `resolveNativeDragBusyMask` as the UI thread last reported it. Idle drags with no
  // hand-off are skipped by the snapshot sync without reading their shared values.
  const dragBusyMaskRef = useRef(0);
  const rawLineSnapshot = getTealchartApiLineRenderSnapshot(chartApi);

  useEffect(() => {
    confirmNativeOrderLineSnapshots(oemsActions, rawLineSnapshot.orderLines);
    confirmNativePositionLineSnapshots(oemsActions, rawLineSnapshot.positionLines);
  }, [oemsActions, rawLineSnapshot.orderLines, rawLineSnapshot.positionLines]);

  // Rebuilt every render on purpose: the action-state pass reads live manager
  // state, and memoising the build would strand a pending order at its old
  // price. Only the identities are held, so the geometry memos downstream -
  // which measure Skia text - stop recomputing on renders that changed no line.
  const previousLineSnapshotRef = useRef<NativeOemsLineSnapshot | null>(null);
  const previousLineSnapshot = previousLineSnapshotRef.current;
  const orderLines = reuseNativeRenderList(
    previousLineSnapshot?.orderLines,
    rawLineSnapshot.orderLines.map((line) => applyNativeOrderActionState(line, oemsActions)),
  );
  const positionLines = reuseNativeRenderList(
    previousLineSnapshot?.positionLines,
    rawLineSnapshot.positionLines.map((line) => applyNativePositionActionState(line, oemsActions)),
  );
  const executionLines = reuseNativeRenderList(previousLineSnapshot?.executionLines, rawLineSnapshot.executionLines);
  const lineSnapshot = useMemo<NativeOemsLineSnapshot>(
    () => ({ orderLines, positionLines, executionLines }),
    [executionLines, orderLines, positionLines],
  );
  previousLineSnapshotRef.current = lineSnapshot;

  useEffect(() => {
    latestOrderLinesRef.current = rawLineSnapshot.orderLines;
    latestPositionLinesRef.current = rawLineSnapshot.positionLines;
  }, [rawLineSnapshot.orderLines, rawLineSnapshot.positionLines]);

  const {
    hold: holdBracketScaleLine,
    isHeld: isBracketScaleHeld,
    ...bracketScale
  } = useNativeBracketScale({
    forceUpdate,
    latestPositionLinesRef,
    liveTail,
    oemsActions,
    positionLines: lineSnapshot.positionLines,
    symbol,
  });
  const cancelBracketScale = bracketScale.cancel;

  const clearNativeOrderDrag = useCallback(() => {
    orderMoveLease.retire();
    orderHandoffRef.current = null;
    orderHandoffSeqRef.current += 1;
    clearNativeOrderDragState(orderDragState);
  }, [orderDragState, orderMoveLease]);

  /** A newer finger may be on its way to a drag of its own, which `clearNativeOrderDrag` would end. */
  const clearCommittedOrderPreview = useCallback(
    (sameTouch: boolean) => {
      if (sameTouch) return clearNativeOrderDrag();
      orderHandoffRef.current = null;
      orderHandoffSeqRef.current += 1;
      clearNativeOrderDragPreview(orderDragState);
    },
    [clearNativeOrderDrag, orderDragState],
  );

  /**
   * Hands the line back a frame late, on purpose.
   *
   * `livePrice` mixes a shared value with a captured one: it reads the drag off
   * `dragState` but falls back to `line.price` from its closure. Clearing the
   * drag re-evaluates that worklet on the UI thread immediately, while the
   * closure carrying the optimistic price only reaches the UI thread on
   * Reanimated's next propagation - so the line drew one frame at its ORIGINAL
   * price before the new one landed. That is the flap on release.
   *
   * `requestAnimationFrame` fires after the paint, and that is the point: the
   * canvas is a separate Skia reconciler which commits after the host tree, so
   * a wait counted in React renders lets go one commit before the committed
   * line is drawn.
   */
  const releaseNativeOrderDragAfterCommit = useCallback(
    (handoff: NativeOemsDragHandoff | null) => {
      const release = () => {
        if (!isNativePreviewUnhandled(orderDragState, handledOrderTouchRef.current))
          clearNativeOrderDragPreview(orderDragState);
      };
      if (!handoff) return release();
      orderHandoffSeqRef.current = handoff.seq;
      requestAnimationFrame(() => {
        if (
          shouldApplyNativeOrderPreviewRelease({
            activeObjectId: orderDragState.activeObjectId.value,
            dragActive: orderDragState.active.value,
            handoff,
            latestSeq: orderHandoffSeqRef.current,
          })
        ) {
          release();
        }
      });
    },
    [orderDragState],
  );

  /** The bracket preview's version of the same hand-off, for the same reason:
   *  the line's optimistic bracket arrives by closure, the preview goes away by
   *  shared value, and the release-hold controller owns the timing seam. */
  const releaseNativeBracketDragAfterCommit = useCallback(
    (handoff: NativeOemsBracketDragHandoff | null) => {
      const release = () => {
        if (!isNativePreviewUnhandled(bracketDragInteractionState, handledBracketTouchRef.current))
          clearNativeBracketDragState(bracketDragInteractionState);
      };
      if (!handoff) return release();
      requestAnimationFrame(() => {
        if (
          shouldApplyNativeBracketPreviewRelease({
            activeObjectId: bracketDragInteractionState.activeObjectId.value,
            activeObjectType: bracketDragInteractionState.activeObjectType.value,
            dragActive: bracketDragInteractionState.active.value,
            handoff,
            latestSeq: bracketHandoffSeqRef.current,
          })
        ) {
          release();
        }
      });
    },
    [bracketDragInteractionState],
  );

  const clearNativeBracketDrag = useCallback(() => {
    bracketMoveLease.retire();
    bracketHandoffSeqRef.current += 1;
    clearNativeBracketDragState(bracketDragInteractionState);
  }, [bracketDragInteractionState, bracketMoveLease]);

  const beginBracketMove = useCallback(
    (
      objectType: NativeTradeLineObjectType,
      objectId: string,
      bracketType: NativeTradeLineBracketType,
      gesture: NativeOrderMoveGesture,
      lineDrag?: boolean,
    ) => {
      if (!bracketMoveLifetime.active) return;
      if (!hasNativeBracketTouchState(bracketDragInteractionState)) return;
      const showsLine =
        bracketDragInteractionState.activeObjectId.value === objectId &&
        bracketDragInteractionState.activeObjectType.value === objectType;
      const key = nativeBracketLeaseKey(objectType, objectId, bracketType);
      if (!canBeginNativeMove(bracketDragInteractionState, gesture, showsLine)) {
        bracketMoveLease.begin(key, gesture, undefined);
        return;
      }
      const line = findNativeBracketLine(
        latestOrderLinesRef.current,
        latestPositionLinesRef.current,
        objectType,
        objectId,
      );
      // A new TP/SL drag replaces a held Scale line.
      cancelBracketScale();
      // The host may have removed the line's TP or SL while the touch was on its way here.
      const removed = lineDrag && !hasBracketPrice(line?.brackets?.[nativeBracketField(bracketType)]);
      const captured =
        !removed && nativeBracketMoveCallback(line, bracketType)
          ? { ...line!, callbacks: { ...line!.callbacks } }
          : undefined;
      bracketMoveLease.begin(key, gesture, captured);
    },
    [bracketDragInteractionState, bracketMoveLease, bracketMoveLifetime, cancelBracketScale],
  );

  const beginOrderMove = useCallback(
    (objectId: string, gesture: NativeOrderMoveGesture) => {
      if (!orderMoveLifetime.active) return;
      if (!hasNativeOrderTouchState(orderDragState)) return;
      const showsLine = orderDragState.activeObjectId.value === objectId && !orderDragState.touchArmed.value;
      if (!canBeginNativeMove(orderDragState, gesture, showsLine)) {
        orderMoveLease.begin(objectId, gesture, undefined);
        return;
      }
      const line = latestOrderLinesRef.current.find((candidate) => getNativeOrderObjectId(candidate) === objectId);
      const captured = line?.callbacks?.onMove ? { ...line, callbacks: { ...line.callbacks } } : undefined;
      orderMoveLease.begin(objectId, gesture, captured);
    },
    [orderMoveLease, orderMoveLifetime, orderDragState],
  );

  const commitOrderMove = useCallback(
    (objectId: string, nextPrice: number, gesture: NativeOrderMoveGesture) => {
      if (!orderMoveLifetime.active) return;
      if (!hasNativeOrderTouchState(orderDragState)) {
        orderMoveLease.retire();
        return;
      }
      if (gesture) handledOrderTouchRef.current = Math.max(handledOrderTouchRef.current, gesture.sequence);
      const captured = orderMoveLease.consume(objectId, gesture);
      const sameTouch =
        !!gesture &&
        orderDragState.touchSequence.value === gesture.sequence &&
        orderDragState.touchStartedAt.value === gesture.startedAt;
      // The next finger can land before this release is delivered. The move still goes out, and only that finger's
      // own drag is left alone: this move's preview has to go, or the line stays drawn where nothing rests.
      const ownsPreview =
        !orderDragState.active.value &&
        orderDragState.activeObjectId.value === objectId &&
        !isNativePreviewUnhandled(orderDragState, handledOrderTouchRef.current);
      if (!captured) {
        const missed = orderMoveLease.takeMissed(objectId, gesture);
        if (sameTouch || ownsPreview) clearCommittedOrderPreview(sameTouch);
        if (missed)
          oemsActions.reportRefusedMove(
            { objectType: 'order', objectId, kind: 'orderMove' },
            nativeMissedMoveMessage(missed),
          );
        return;
      }
      if (!canCommitNativeMove(orderDragState, objectId, gesture, sameTouch)) return;
      // The same line was dragged and let go again already, and that release is on its way: the later price counts.
      // Sent, this one would only get the later one refused.
      if (
        !orderDragState.active.value &&
        orderDragState.activeObjectId.value === objectId &&
        isNativePreviewUnhandled(orderDragState, handledOrderTouchRef.current)
      )
        return;
      const current = latestOrderLinesRef.current.find((line) => getNativeOrderObjectId(line) === objectId);
      if (!current || current.callbacks?.onMove !== captured.callbacks?.onMove) {
        if (sameTouch || ownsPreview) clearCommittedOrderPreview(sameTouch);
        oemsActions.reportRefusedMove({ objectType: 'order', objectId, kind: 'orderMove' }, NATIVE_MOVE_LINE_CHANGED);
        return;
      }
      const result = startNativeOrderMoveAction({
        manager: oemsActions,
        orderLines: [{ ...current, callbacks: captured.callbacks }],
        objectId,
        nextPrice,
      });
      if (!sameTouch && !ownsPreview) {
        // A newer drag draws now.
      } else if (result.clearDrag) {
        clearCommittedOrderPreview(sameTouch);
      } else {
        const seq = orderHandoffSeqRef.current + 1;
        orderHandoffSeqRef.current = seq;
        orderHandoffRef.current = { objectId, seq };
      }
      if (result.forceUpdate) {
        forceUpdate();
      }
    },
    [clearCommittedOrderPreview, forceUpdate, oemsActions, orderMoveLease, orderMoveLifetime, orderDragState],
  );

  const commitBracketMove = useCallback(
    (
      objectType: NativeTradeLineObjectType,
      objectId: string,
      bracketType: NativeTradeLineBracketType,
      price: number,
      partialPercent: number | undefined,
      gesture: NativeOrderMoveGesture,
    ) => {
      if (!bracketMoveLifetime.active) return;
      const sameTouch = () =>
        !!gesture &&
        hasNativeBracketTouchState(bracketDragInteractionState) &&
        bracketDragInteractionState.touchSequence.value === gesture.sequence &&
        bracketDragInteractionState.touchStartedAt.value === gesture.startedAt;
      if (!hasNativeBracketTouchState(bracketDragInteractionState)) {
        bracketMoveLease.retire();
        return;
      }
      if (gesture) handledBracketTouchRef.current = Math.max(handledBracketTouchRef.current, gesture.sequence);
      const key = nativeBracketLeaseKey(objectType, objectId, bracketType);
      const captured = bracketMoveLease.consume(key, gesture);
      heldBackBracketMoveRef.current = null;
      const ownsTouch = sameTouch();
      const { active, activeBracketType, activeObjectId, activeObjectType } = bracketDragInteractionState;
      // As for an order move: after a tap elsewhere the preview is still this move's.
      const showsReleasedLine =
        !active.value &&
        activeObjectId.value === objectId &&
        activeObjectType.value === objectType &&
        activeBracketType.value === bracketType;
      const unhandled = isNativePreviewUnhandled(bracketDragInteractionState, handledBracketTouchRef.current);
      const ownsState = ownsTouch || (showsReleasedLine && !unhandled);
      if (!captured) {
        const missed = bracketMoveLease.takeMissed(key, gesture);
        if (ownsState) clearNativeBracketDrag();
        if (missed)
          oemsActions.reportRefusedMove(
            { objectType, objectId, kind: nativeBracketMoveKind(objectType, bracketType) },
            nativeMissedMoveMessage(missed),
          );
        return;
      }
      if (!canCommitNativeMove(bracketDragInteractionState, objectId, gesture, ownsTouch)) return;
      // As for an order move: a later drag of this line is on its way. It may end on Scale, which sends nothing.
      if (showsReleasedLine && unhandled) {
        heldBackBracketMoveRef.current = { objectType, objectId, kind: nativeBracketMoveKind(objectType, bracketType) };
        return;
      }
      const current = findNativeBracketLine(
        latestOrderLinesRef.current,
        latestPositionLinesRef.current,
        objectType,
        objectId,
      );
      const bracketField = nativeBracketField(bracketType);
      const removedUnderDrag =
        hasBracketPrice(captured.brackets?.[bracketField]) && !hasBracketPrice(current?.brackets?.[bracketField]);
      if (
        !current ||
        removedUnderDrag ||
        nativeBracketMoveCallback(current, bracketType) !== nativeBracketMoveCallback(captured, bracketType)
      ) {
        if (ownsState) clearNativeBracketDrag();
        oemsActions.reportRefusedMove(
          { objectType, objectId, kind: nativeBracketMoveKind(objectType, bracketType) },
          NATIVE_MOVE_LINE_CHANGED,
        );
        return;
      }
      // Current line state with the captured callbacks: a TP/SL update during the
      // drag is not rolled back by the optimistic preview.
      const leased = { ...current, callbacks: captured.callbacks } as typeof current;
      const result = startNativeBracketMoveAction({
        manager: oemsActions,
        orderLines: objectType === 'order' ? [leased as OrderLineRenderData] : [],
        positionLines: objectType === 'position' ? [leased as PositionLineRenderData] : [],
        objectType,
        objectId,
        bracketType,
        price,
        partialPercent,
      });
      if (ownsState && result.clearDrag) {
        bracketHandoffRef.current = null;
        clearNativeBracketDrag();
      } else if (ownsState) {
        // Sequenced so a second drag voids the first drag's timeout: without it
        // a re-drag of the same object inherits a timer that fires mid-gesture
        // and drops the edit.
        const seq = bracketHandoffSeqRef.current + 1;
        bracketHandoffSeqRef.current = seq;
        bracketHandoffRef.current = { objectId, objectType, seq };
        setTimeout(() => {
          if (bracketHandoffRef.current?.seq !== seq) return;
          bracketHandoffRef.current = null;
          if (isNativePreviewUnhandled(bracketDragInteractionState, handledBracketTouchRef.current)) return;
          clearNativeBracketDrag();
        }, NATIVE_BRACKET_PREVIEW_HANDOFF_TIMEOUT_MS);
      }
      if (result.forceUpdate) {
        forceUpdate();
      }
    },
    [
      bracketDragInteractionState,
      bracketMoveLease,
      bracketMoveLifetime,
      clearNativeBracketDrag,
      forceUpdate,
      oemsActions,
    ],
  );

  /** A TP/SL drag released on Scale: spends the touch's lease like a commit, but only holds the price. */
  const holdBracketScale = useCallback(
    (
      objectId: string,
      bracketType: NativeTradeLineBracketType,
      price: number,
      x: number,
      gesture: NativeOrderMoveGesture,
    ) => {
      if (!bracketMoveLifetime.active) return;
      if (gesture) handledBracketTouchRef.current = Math.max(handledBracketTouchRef.current, gesture.sequence);
      const key = nativeBracketLeaseKey('position', objectId, bracketType);
      const captured = bracketMoveLease.consume(key, gesture);
      const missed = bracketMoveLease.takeMissed(key, gesture);
      const heldBack = heldBackBracketMoveRef.current;
      heldBackBracketMoveRef.current = null;
      const color = bracketDragInteractionState.activeLineColor.value;
      const line = latestPositionLinesRef.current.find((candidate) => getNativePositionObjectId(candidate) === objectId);
      if (!captured || !line || !holdBracketScaleLine(line, bracketType, price, x, color)) {
        clearNativeBracketDrag();
        if (captured || missed || heldBack)
          oemsActions.reportRefusedMove(
            { objectType: 'position', objectId, kind: nativeBracketMoveKind('position', bracketType) },
            nativeMissedMoveMessage(missed ?? 'changed'),
          );
        return;
      }
      if (heldBack) oemsActions.reportRefusedMove(heldBack, NATIVE_MOVE_BEFORE_SCALE);
      // The drag preview goes a frame late, once the held line is drawn over it.
      releaseNativeBracketDragAfterCommit({ objectId, objectType: 'position', seq: bracketHandoffSeqRef.current });
    },
    [
      bracketDragInteractionState,
      bracketMoveLease,
      bracketMoveLifetime,
      clearNativeBracketDrag,
      holdBracketScaleLine,
      oemsActions,
      releaseNativeBracketDragAfterCommit,
    ],
  );

  const commitTradeLineAction = useCallback(
    (objectType: NativeTradeLineObjectType, objectId: string, actionType: NativeTradeLineActionType) => {
      const result = startNativeTradeLineAction({
        manager: oemsActions,
        orderLines: latestOrderLinesRef.current,
        positionLines: latestPositionLinesRef.current,
        objectType,
        objectId,
        actionType,
      });
      if (result.forceUpdate) forceUpdate();
    },
    [forceUpdate, oemsActions],
  );

  const syncNativeOrderDragStateForSnapshot = useCallback(() => {
    if ((dragBusyMaskRef.current & NATIVE_ORDER_DRAG_BUSY) === 0 && !orderHandoffRef.current) return;
    const release = shouldReleaseNativeOrderDragForSnapshot({
      dragActive: orderDragState.active.value,
      handoff: orderHandoffRef.current,
      hasAction: (objectId) => oemsActions.getAction('order', objectId) !== null,
      pendingObserved: shouldClearNativeOrderDragForSnapshot({
        state: orderDragState,
        orderLines: lineSnapshot.orderLines,
        getOrderObjectId: getNativeOrderObjectId,
      }),
    });
    if (!release) return;

    const handoff = orderHandoffRef.current;
    orderHandoffRef.current = null;
    releaseNativeOrderDragAfterCommit(handoff);
  }, [lineSnapshot.orderLines, oemsActions, orderDragState, releaseNativeOrderDragAfterCommit]);

  /**
   * The preview also has to retire on the settle, not only on a snapshot.
   *
   * `syncNativeOrderDragStateForSnapshot` is the only caller of the release
   * predicate, and it runs from a layout effect keyed on the snapshot's order
   * lines. A cancelled move settles by rolling the optimistic price back, so the
   * snapshot comes back byte-identical, `reuseNativeRenderList` hands back the
   * previous array, the effect never re-runs and the predicate is never asked.
   * The preview then keeps drawing at the dropped price until some unrelated
   * tick changes the snapshot - there is no timeout on it, unlike the bracket's.
   *
   * Settling is the deterministic signal: it fires for a confirm, a `false`, a
   * rejection and a timeout alike. The live-gesture guard stays, because nothing
   * may retire a drag the finger is still in.
   *
   * A TP/SL preview goes the same way, once nothing is pending on its line: an
   * overtaken move that settles says nothing about the one just dropped. A first
   * TP or SL the host accepted keeps its preview until the host's line has it.
   */
  onOemsActionSettledRef.current = (settlement) => {
    if (oemsActions.getAction(settlement.action.objectType, settlement.action.objectId)) return;
    const isPlacedBracket = settlement.action.settleOnCallback && settlement.status === 'confirmed';
    const bracketHandoff = bracketHandoffRef.current;
    if (
      bracketHandoff &&
      settlement.status !== 'superseded' &&
      !isPlacedBracket &&
      !bracketDragInteractionState.active.value &&
      settlement.action.objectType === bracketHandoff.objectType &&
      settlement.action.objectId === bracketHandoff.objectId
    ) {
      bracketHandoffRef.current = null;
      releaseNativeBracketDragAfterCommit(bracketHandoff);
    }
    if (!orderHandoffRef.current) return;
    const release = shouldReleaseNativeOrderDragOnSettle({
      dragActive: orderDragState.active.value,
      handoff: orderHandoffRef.current,
      objectId: settlement.action.objectId,
      objectType: settlement.action.objectType,
    });
    if (!release) return;

    const handoff = orderHandoffRef.current;
    orderHandoffRef.current = null;
    releaseNativeOrderDragAfterCommit(handoff);
  };

  const syncNativeBracketDragStateForSnapshot = useCallback(() => {
    if ((dragBusyMaskRef.current & NATIVE_BRACKET_DRAG_BUSY) === 0 && !bracketHandoffRef.current) return;
    // Nothing retires a live gesture - see `shouldClearNativeOrderDragForSnapshot` -
    // except one whose own line has gone, see `shouldRetireActiveNativeBracketDrag`.
    if (bracketDragInteractionState.active.value) {
      if (
        shouldRetireActiveNativeBracketDrag({
          state: bracketDragInteractionState,
          orderLines: lineSnapshot.orderLines,
          positionLines: lineSnapshot.positionLines,
          getOrderObjectId: getNativeOrderObjectId,
          getPositionObjectId: getNativePositionObjectId,
        })
      ) {
        bracketHandoffRef.current = null;
        clearNativeBracketDrag();
      }
      return;
    }

    const pendingObserved = shouldClearNativeBracketDragForSnapshot({
      state: bracketDragInteractionState,
      orderLines: lineSnapshot.orderLines,
      positionLines: lineSnapshot.positionLines,
      getOrderObjectId: getNativeOrderObjectId,
      getPositionObjectId: getNativePositionObjectId,
    });
    // `handoff` is set only between a commit and the projection catching up, so
    // this cannot retire a preview whose action has not been started yet. Within
    // that window a bracket action settles on its callback rather than on the
    // feed, so it can be gone before any render sees it pending - retiring on
    // "no action either" is what keeps that case off the timeout.
    const handoff = bracketHandoffRef.current;
    const settled = handoff ? !oemsActions.getAction(handoff.objectType, handoff.objectId) : false;
    if (!pendingObserved && !settled) return;

    const handoffToRelease = bracketHandoffRef.current;
    bracketHandoffRef.current = null;
    releaseNativeBracketDragAfterCommit(handoffToRelease);
  }, [
    bracketDragInteractionState,
    clearNativeBracketDrag,
    releaseNativeBracketDragAfterCommit,
    lineSnapshot.orderLines,
    lineSnapshot.positionLines,
    oemsActions,
  ]);

  const readSettledLineSnapshot = useCallback((): NativeOemsLineSnapshot | null => {
    if (oemsActions.getActions().length > 0 || orderHandoffRef.current || bracketHandoffRef.current) return null;
    // A held Scale line is checked against its position in the render.
    if (isBracketScaleHeld()) return null;
    const raw = getTealchartApiLineRenderSnapshot(chartApi);
    latestOrderLinesRef.current = raw.orderLines;
    latestPositionLinesRef.current = raw.positionLines;
    return {
      orderLines: raw.orderLines.map((line) => applyNativeOrderActionState(line, oemsActions)),
      positionLines: raw.positionLines.map((line) => applyNativePositionActionState(line, oemsActions)),
      executionLines: raw.executionLines,
    };
  }, [chartApi, isBracketScaleHeld, oemsActions]);

  const syncNativeOemsDragStateForSnapshot = useCallback(() => {
    syncNativeOrderDragStateForSnapshot();
    syncNativeBracketDragStateForSnapshot();
  }, [syncNativeBracketDragStateForSnapshot, syncNativeOrderDragStateForSnapshot]);
  const syncNativeOemsDragStateForSnapshotRef = useRef(syncNativeOemsDragStateForSnapshot);
  syncNativeOemsDragStateForSnapshotRef.current = syncNativeOemsDragStateForSnapshot;
  const onNativeDragBusyChange = useNativeCallback((busy: number) => {
    const becameBusy = (busy & ~dragBusyMaskRef.current) !== 0;
    dragBusyMaskRef.current = busy;
    // A snapshot that landed before this news was skipped as idle; decide it now.
    if (becameBusy) syncNativeOemsDragStateForSnapshotRef.current();
  });
  useAnimatedReaction(
    () => resolveNativeDragBusyMask(orderDragState, bracketDragInteractionState),
    (busy, previous) => {
      if (busy !== previous) runOnJS(onNativeDragBusyChange)(busy);
    },
    [bracketDragInteractionState, onNativeDragBusyChange, orderDragState],
  );

  return {
    beginBracketMove,
    bracketScale,
    holdBracketScale,
    clearNativeBracketDrag,
    clearNativeOrderDrag,
    commitBracketMove,
    beginOrderMove,
    commitOrderMove,
    commitTradeLineAction,
    lineSnapshot,
    readSettledLineSnapshot,
    syncNativeOemsDragStateForSnapshot,
  };
}
