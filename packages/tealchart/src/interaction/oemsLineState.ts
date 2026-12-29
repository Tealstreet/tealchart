import type { OrderLineRenderData, PositionLineRenderData } from '../types';
import type { OemsAction, OemsActionManager, OemsActionObjectType, OemsActionState } from './oemsActionManager';

/**
 * The adapter between trade-line render data and the optimistic action engine.
 *
 * Shared because it was written twice. `ChartCore` and the native runtime each
 * carried their own copy of every function here, character-identical apart from
 * `private method` versus `exported function` - so a fix to one silently left
 * the other behind, which is exactly what happened to the bracket case below.
 */

export interface OemsTradingLineState extends OemsActionState {
  price?: number;
  takeProfit?: number;
  stopLoss?: number;
  visible?: boolean;
}

/**
 * A line's identity is the adapter it was drawn from, never the venue's id.
 *
 * `createOrderLine()` mints `order_1`, `order_2`... and hands back an adapter
 * that lives until the host removes it. That id survives everything the venue
 * does, which is the whole point: on most venues an amend is a cancel and a
 * place, so `orderId` changes mid-action. Keying on it orphaned the pending
 * action the moment the host re-pointed its adapter at the replacement, and the
 * chart then redrew a line the host had already retired - two lines on screen.
 *
 * This is TradingView's model. Its line adapter has no order identity at all;
 * it is a line at a price, and the host decides what it represents. The venue
 * id is payload we carry for the host, not a name we answer to.
 */
export function getOemsOrderObjectId(line: OrderLineRenderData): string {
  return line.id;
}

export function getOemsPositionObjectId(line: PositionLineRenderData): string {
  return line.id;
}

export function getOemsOrderLineState(line: OrderLineRenderData): OemsTradingLineState {
  return {
    price: line.price,
    takeProfit: line.brackets?.takeProfit,
    stopLoss: line.brackets?.stopLoss,
    visible: true,
  };
}

export function getOemsPositionLineState(line: PositionLineRenderData): OemsTradingLineState {
  return {
    price: line.price,
    takeProfit: line.brackets?.takeProfit,
    stopLoss: line.brackets?.stopLoss,
    visible: true,
  };
}

/**
 * Merges an optimistic TP/SL into a line's brackets.
 *
 * A line whose brackets are null still gets them, because a bracket the user
 * has just dragged into existence has nowhere else to live: the native copy
 * returned early on null and dropped the optimistic price entirely, so dragging
 * a stop onto a position with no stop drew nothing at all until the exchange
 * echoed back. Only the no-brackets-and-nothing-optimistic case passes through
 * untouched.
 */
export function applyOemsBracketActionState<
  TBracket extends OrderLineRenderData['brackets'] | PositionLineRenderData['brackets'],
>(brackets: TBracket, state: OemsTradingLineState): TBracket {
  if (!brackets && typeof state.takeProfit !== 'number' && typeof state.stopLoss !== 'number') return brackets;
  const nextBrackets = { ...(brackets ?? {}) };
  if (typeof state.takeProfit === 'number') {
    nextBrackets.takeProfit = state.takeProfit;
  }
  if (typeof state.stopLoss === 'number') {
    nextBrackets.stopLoss = state.stopLoss;
  }
  return { ...nextBrackets } as TBracket;
}

const BRACKET_FIELDS = { tp: 'takeProfit', sl: 'stopLoss' } as const;
type BracketSide = keyof typeof BRACKET_FIELDS;

/** A price of 0 draws no TP or SL line, so it is none. */
export function hasBracketPrice(price: number | undefined): price is number {
  return typeof price === 'number' && price > 0;
}

/**
 * The TP and SL an action began with that the host's line has since lost: the one it `moved`, and any
 * it only carried along (`kept`). The host is right about both, but a moved one may be mid-amend.
 */
function getRemovedBrackets(
  action: OemsAction<OemsTradingLineState>,
  hostState: OemsTradingLineState,
): { moved?: BracketSide; kept: BracketSide[] } {
  const removed: { moved?: BracketSide; kept: BracketSide[] } = { kept: [] };
  for (const side of ['tp', 'sl'] as const) {
    const field = BRACKET_FIELDS[side];
    const before = action.originalState[field];
    if (!hasBracketPrice(before) || hasBracketPrice(hostState[field])) continue;
    if (action.optimisticState[field] === before) removed.kept.push(side);
    else removed.moved = side;
  }
  return removed;
}

/** `state` with the carried-along brackets the host removed set to `value`. */
function withKeptBrackets(
  state: OemsTradingLineState,
  kept: readonly BracketSide[],
  value: (field: 'takeProfit' | 'stopLoss') => number | undefined,
): OemsTradingLineState {
  if (kept.length === 0) return state;
  const next = { ...state };
  for (const side of kept) next[BRACKET_FIELDS[side]] = value(BRACKET_FIELDS[side]);
  return next;
}

/** Holds one line's action against what the host shows now. */
function confirmOemsLineState(
  manager: OemsActionManager<OemsTradingLineState>,
  objectType: OemsActionObjectType,
  objectId: string,
  hostState: OemsTradingLineState,
): void {
  const action = manager.getAction(objectType, objectId);
  if (!action) return;
  const { moved, kept } = getRemovedBrackets(action, hostState);
  manager.setBracketRemoved(objectType, objectId, moved !== undefined);
  // A bracket the action never touched, and the host has removed, is nothing to wait for.
  const actual = withKeptBrackets(hostState, kept, (field) => action.optimisticState[field]);
  manager.confirmState(objectType, objectId, actual);
}

export function applyOemsOrderActionState(
  line: OrderLineRenderData,
  manager: OemsActionManager<OemsTradingLineState>,
): OrderLineRenderData {
  const objectId = getOemsOrderObjectId(line);
  // Most lines have no action: hand them back as they are, so an unchanged line keeps
  // its identity and its geometry and scene memos (TEAL-453).
  if (!manager.getAction('order', objectId)) {
    return line.actionState === undefined ? line : { ...line, actionState: undefined };
  }
  const hostState = getOemsOrderLineState(line);
  const status = manager.getObjectStatus('order', objectId, hostState);
  if (!status.action) return { ...line, actionState: undefined };
  const { moved, kept } = getRemovedBrackets(status.action, hostState);

  return {
    ...line,
    price: typeof status.state.price === 'number' ? status.state.price : line.price,
    brackets: applyOemsBracketActionState(
      line.brackets,
      withKeptBrackets(status.state, kept, () => undefined),
    ),
    actionState: {
      kind: status.action.kind,
      isPending: status.isPending,
      isAwaitingCallback: status.isAwaitingCallback,
      isAwaitingConfirmation: status.isAwaitingConfirmation,
      ...(moved && { removedBracket: moved }),
    },
  };
}

export function applyOemsPositionActionState(
  line: PositionLineRenderData,
  manager: OemsActionManager<OemsTradingLineState>,
): PositionLineRenderData {
  const objectId = getOemsPositionObjectId(line);
  // Most lines have no action: hand them back as they are, so an unchanged line keeps
  // its identity and its geometry and scene memos (TEAL-453).
  if (!manager.getAction('position', objectId)) {
    return line.actionState === undefined ? line : { ...line, actionState: undefined };
  }
  const hostState = getOemsPositionLineState(line);
  const status = manager.getObjectStatus('position', objectId, hostState);
  if (!status.action) return { ...line, actionState: undefined };
  const { moved, kept } = getRemovedBrackets(status.action, hostState);

  return {
    ...line,
    price: typeof status.state.price === 'number' ? status.state.price : line.price,
    brackets: applyOemsBracketActionState(
      line.brackets,
      withKeptBrackets(status.state, kept, () => undefined),
    ),
    actionState: {
      kind: status.action.kind,
      isPending: status.isPending,
      isAwaitingCallback: status.isAwaitingCallback,
      isAwaitingConfirmation: status.isAwaitingConfirmation,
      ...(moved && { removedBracket: moved }),
    },
  };
}

export function confirmOemsOrderLineSnapshots(
  manager: OemsActionManager<OemsTradingLineState>,
  lines: readonly OrderLineRenderData[],
): void {
  const seen = new Set(lines.map((line) => getOemsOrderObjectId(line)));
  for (const line of lines) {
    confirmOemsLineState(manager, 'order', getOemsOrderObjectId(line), getOemsOrderLineState(line));
  }

  // An object that left the snapshot can never be confirmed against it. A
  // removal-confirming action reads that departure as its confirmation; every
  // other kind is dropped, because holding it to the timeout latches the line's
  // pending state onto an object the chart no longer draws.
  for (const action of manager.getActions()) {
    if (action.objectType !== 'order' || seen.has(action.objectId)) continue;
    if (action.confirmsRemoved) {
      manager.confirmRemoved('order', action.objectId);
    } else {
      manager.abandon('order', action.objectId);
    }
  }
}

export function confirmOemsPositionLineSnapshots(
  manager: OemsActionManager<OemsTradingLineState>,
  lines: readonly PositionLineRenderData[],
): void {
  const seen = new Set(lines.map((line) => getOemsPositionObjectId(line)));
  for (const line of lines) {
    confirmOemsLineState(manager, 'position', getOemsPositionObjectId(line), getOemsPositionLineState(line));
  }

  // An object that left the snapshot can never be confirmed against it. A
  // removal-confirming action reads that departure as its confirmation; every
  // other kind is dropped, because holding it to the timeout latches the line's
  // pending state onto an object the chart no longer draws.
  for (const action of manager.getActions()) {
    if (action.objectType !== 'position' || seen.has(action.objectId)) continue;
    if (action.confirmsRemoved) {
      manager.confirmRemoved('position', action.objectId);
    } else {
      manager.abandon('position', action.objectId);
    }
  }
}
