import type { MutableRefObject } from 'react';
import type { BracketScaleConfig } from '../../interaction/bracketScale';
import type { OemsActionManager } from '../../interaction/oemsActionManager';
import type { PositionLineRenderData } from '../../types';
import type { NativeBracketScaleView } from '../render/NativeBracketScaleLayer';
import type { NativeLiveTailChannel } from '../render/nativeLiveTail';
import type { NativeBracketScaleSharedValues, NativeHeldBracketScale } from './nativeBracketScale';
import type { NativeOemsTradingLineState } from './nativeOemsLineState';
import type { NativeOrderMoveGesture } from './nativeOrderMoveLease';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { useSharedValue } from 'react-native-reanimated';

import { STOP_LOSS_COLOR } from '../../constants';
import { buildBracketScaleLadder, getOfferedBracketScale, isSameBracketScale } from '../../interaction/bracketScale';
import { getNativePositionObjectId } from '../utils/tradeLineLayout';
import { getNativePositionLineState } from './nativeOemsLineState';
import { createNativeOrderMoveLease } from './nativeOrderMoveLease';

interface HeldLine {
  id: number;
  side: 'tp' | 'sl';
  objectId: string;
  symbol: string;
  isLong: boolean;
  firstPrice: number;
  anchorX: number;
  color: string;
}

export interface NativeBracketScaleRuntime {
  held: NativeHeldBracketScale | null;
  /** What the canvas draws; null while nothing is held. */
  view: NativeBracketScaleView | null;
  state: NativeBracketScaleSharedValues;
  begin: (heldId: number, gesture: NativeOrderMoveGesture) => void;
  commit: (heldId: number, count: number, secondPrice: number, gesture: NativeOrderMoveGesture) => void;
  cancel: () => void;
}

/**
 * Native's held Scale line. It lives in React state, never in the line projection, and each
 * render re-reads its position: a line whose position closed, flipped, changed market or lost
 * its offer is already gone in the render that says so.
 */
export function useNativeBracketScale({
  forceUpdate,
  latestPositionLinesRef,
  liveTail,
  oemsActions,
  positionLines,
  symbol,
}: {
  forceUpdate: () => void;
  latestPositionLinesRef: MutableRefObject<PositionLineRenderData[]>;
  /** The market price: the canvas reads the shared value, a release reads the newest bar on JS. */
  liveTail: Pick<NativeLiveTailChannel, 'latestPrice' | 'tail'>;
  oemsActions: OemsActionManager<NativeOemsTradingLineState>;
  positionLines: readonly PositionLineRenderData[];
  symbol: string;
}): NativeBracketScaleRuntime & {
  hold: (line: PositionLineRenderData, side: 'tp' | 'sl', firstPrice: number, anchorX: number, color: string) => boolean;
  isHeld: () => boolean;
} {
  const [line, setLineState] = useState<HeldLine | null>(null);
  const lineRef = useRef<HeldLine | null>(null);
  const nextId = useRef(0);
  const { latestPrice, tail } = liveTail;
  const setLine = useCallback((next: HeldLine | null) => {
    lineRef.current = next;
    setLineState(next);
  }, []);

  const grab = useSharedValue<NativeBracketScaleSharedValues['grab']['value']>(null);
  const drag = useSharedValue<NativeBracketScaleSharedValues['drag']['value']>(null);
  const sequence = useSharedValue(0);
  const state = useMemo(() => ({ grab, drag, sequence }), [drag, grab, sequence]);
  const lease = useMemo(() => createNativeOrderMoveLease<PositionLineRenderData>(), []);
  const lifetime = useMemo(() => ({ active: false }), []);
  useLayoutEffect(() => {
    lifetime.active = true;
    return () => {
      lifetime.active = false;
      lease.retire();
    };
  }, [lease, lifetime]);

  const cancel = useCallback(() => {
    lease.retire();
    if (lineRef.current) setLine(null);
  }, [lease, setLine]);

  const position = line && positionLines.find((candidate) => getNativePositionObjectId(candidate) === line.objectId);
  const offered = getOfferedBracketScale(position ?? undefined);
  const live = !!line && !!offered && line.symbol === symbol && position?.positionData?.isLong === line.isLong;
  // One identity per value: the drag gesture is rebuilt when this changes, and the position ticks.
  const configRef = useRef<BracketScaleConfig | null>(null);
  if (!isSameBracketScale(configRef.current, offered)) configRef.current = offered;
  const config = configRef.current;
  useEffect(() => {
    if (line && !live) cancel();
  }, [cancel, line, live]);

  const held = useMemo<NativeHeldBracketScale | null>(
    () =>
      live && line && config
        ? {
            id: line.id,
            side: line.side,
            firstPrice: line.firstPrice,
            anchorX: line.anchorX,
            color: line.color,
            config,
          }
        : null,
    [config, line, live],
  );

  // The drag detaches with its line and never finalizes, and a leftover grab refuses every axis pinch.
  useEffect(() => {
    if (held) return;
    grab.value = null;
    drag.value = null;
  }, [drag, grab, held]);

  const positionData = position?.positionData;
  const view = useMemo(
    () => (held && positionData ? { held, positionData, drag, symbol, tail } : null),
    [drag, held, positionData, symbol, tail],
  );

  const hold = useCallback(
    (source: PositionLineRenderData, side: 'tp' | 'sl', firstPrice: number, anchorX: number, color: string) => {
      if (!lifetime.active || !getOfferedBracketScale(source) || !source.positionData) return false;
      lease.retire();
      nextId.current += 1;
      setLine({
        id: nextId.current,
        side,
        objectId: getNativePositionObjectId(source),
        symbol,
        isLong: source.positionData.isLong,
        firstPrice,
        anchorX,
        color: color || (side === 'sl' ? STOP_LOSS_COLOR : source.lineColor),
      });
      return true;
    },
    [lease, lifetime, setLine, symbol],
  );

  /** The held line's position as the host last gave it, or undefined once it may no longer be scaled. */
  const readPosition = useCallback(
    (heldId: number) => {
      const current = lineRef.current;
      if (!lifetime.active || !current || current.id !== heldId || current.symbol !== symbol) return undefined;
      const source = latestPositionLinesRef.current.find(
        (candidate) => getNativePositionObjectId(candidate) === current.objectId,
      );
      return source && getOfferedBracketScale(source) && source.positionData?.isLong === current.isLong
        ? { current, source }
        : undefined;
    },
    [latestPositionLinesRef, lifetime, symbol],
  );

  const begin = useCallback(
    (heldId: number, gesture: NativeOrderMoveGesture) => {
      const found = readPosition(heldId);
      lease.begin(
        String(heldId),
        gesture,
        found && { ...found.source, callbacks: { ...found.source.callbacks } },
      );
    },
    [lease, readPosition],
  );

  const commit = useCallback(
    (heldId: number, count: number, secondPrice: number, gesture: NativeOrderMoveGesture) => {
      const captured = lease.consume(String(heldId), gesture);
      const found = readPosition(heldId);
      const callback = captured?.callbacks?.onBracketScale;
      if (!found || !callback || callback !== found.source.callbacks?.onBracketScale) return;
      const { current, source } = found;
      // A round trip still in the air owns the position and would refuse this one.
      if (oemsActions.getAction('position', current.objectId)?.phase === 'awaitingCallback') return;
      const offer = getOfferedBracketScale(source);
      // A refused range keeps the line for another try, as on web.
      if (!offer) return;
      const { refusal } = buildBracketScaleLadder(offer, count, current.firstPrice, secondPrice, {
        side: current.side,
        isLong: current.isLong,
        price: latestPrice(symbol),
      });
      if (refusal) return;
      cancel();
      const originalState = getNativePositionLineState(source);
      const result = oemsActions.startAction({
        objectType: 'position',
        objectId: current.objectId,
        kind: 'positionScale',
        originalState,
        optimisticState: originalState,
        settleOnCallback: true,
        callback: () => callback({ side: current.side, count, firstPrice: current.firstPrice, secondPrice }),
      });
      if (result.completedSynchronously) forceUpdate();
    },
    [cancel, forceUpdate, latestPrice, lease, oemsActions, readPosition, symbol],
  );
  const isHeld = useCallback(() => lineRef.current !== null, []);

  return {
    held,
    view,
    state,
    begin,
    commit,
    cancel,
    hold,
    isHeld,
  };
}
