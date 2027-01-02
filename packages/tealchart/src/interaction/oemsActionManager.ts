import type { Awaitable, OemsActionResult } from '../types';

export type OemsActionObjectType = 'order' | 'position';

export type OemsActionKind =
  | 'orderMove'
  | 'orderCancel'
  | 'positionClose'
  | 'positionReverse'
  | 'orderTpMove'
  | 'orderSlMove'
  | 'positionTpMove'
  | 'positionSlMove'
  | 'positionScale'
  | 'tpClick'
  | 'slClick';

export type OemsActionPhase = 'awaitingCallback' | 'awaitingConfirmation';

export interface OemsActionState {
  [key: string]: unknown;
  price?: number;
  takeProfit?: number;
  stopLoss?: number;
  partialPercent?: number;
  visible?: boolean;
}

export interface OemsAction<TState extends OemsActionState = OemsActionState> {
  sequence: number;
  objectType: OemsActionObjectType;
  objectId: string;
  kind: OemsActionKind;
  phase: OemsActionPhase;
  originalState: TState;
  optimisticState: TState;
  /** What the action changes. Only these are drawn from it and waited for; the rest is the host's. */
  changes: ReadonlySet<keyof TState>;
  startedAt: number;
  expiresAt: number;
  timeoutId: ReturnType<typeof setTimeout> | null;
  confirmsRemoved: boolean;
  settleOnCallback: boolean;
  /** The host's line no longer has the TP or SL this action moved. */
  bracketRemoved: boolean;
  /** A later action took the line. This one only waits for its echo: the line is not pending on it. */
  overtaken: boolean;
  /** What the host shows, then the earlier moves it has yet to show. None of these is this action's echo. */
  behind: readonly TState[];
}

export interface OemsActionStartArgs<TState extends OemsActionState = OemsActionState> {
  objectType: OemsActionObjectType;
  objectId: string;
  kind: OemsActionKind;
  originalState: TState;
  optimisticState?: TState;
  confirmsRemoved?: boolean;
  settleOnCallback?: boolean;
  callback?: () => Awaitable<OemsActionResult>;
}

export interface OemsActionStartResult<TState extends OemsActionState = OemsActionState> {
  accepted: boolean;
  completedSynchronously: boolean;
  action: OemsAction<TState> | null;
  reason?: 'conflicting-action' | 'callback-failed';
  error?: unknown;
}

export interface OemsActionObjectStatus<TState extends OemsActionState = OemsActionState> {
  action: OemsAction<TState> | null;
  state: TState;
  isPending: boolean;
  isAwaitingCallback: boolean;
  isAwaitingConfirmation: boolean;
}

export interface OemsActionSettlement<TState extends OemsActionState = OemsActionState> {
  action: OemsAction<TState>;
  /**
   * `superseded` is a second action changing the same field, accepted or shown by the host while
   * the first was only waiting for the venue's echo; `abandoned` is the object, or the TP or SL it
   * moved, leaving the chart before that echo arrived. Neither says anything went wrong.
   */
  status: 'confirmed' | 'failed' | 'timedOut' | 'superseded' | 'abandoned';
  error?: unknown;
}

/**
 * Thrown from inside an action's callback by chart code, never a host, to refuse the action
 * before the host's sending callback runs. Reported as `refused`.
 */
export class OemsActionRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OemsActionRefusedError';
  }
}

/**
 * A failure only the chart saw (TEAL-232). `refused`: the chart refused the action and called no
 * further host callback, though one that already ran may have started work. `threw`: a host
 * callback threw synchronously. A host's `false` or rejection is its own answer, never reported.
 */
export interface OemsActionFailure {
  objectType: OemsActionObjectType;
  objectId: string;
  kind: OemsActionKind;
  reason: 'refused' | 'threw';
  error: unknown;
}

export interface OemsActionManagerOptions<TState extends OemsActionState = OemsActionState> {
  timeoutMs?: number;
  now?: () => number;
  setTimeout?: (callback: () => void, delay: number) => ReturnType<typeof setTimeout>;
  clearTimeout?: (timeoutId: ReturnType<typeof setTimeout>) => void;
  onChange?: () => void;
  onSettle?: (settlement: OemsActionSettlement<TState>) => void;
  onActionFailed?: (failure: OemsActionFailure) => void;
  stateEquals?: (expected: TState, actual: TState) => boolean;
  /**
   * Current price tick, read fresh so a symbol change is picked up. Confirming
   * a price-bearing action against an exchange fill needs slack: see
   * `createOemsStateEquals`.
   */
  priceTolerance?: () => number;
}

const DEFAULT_OEMS_ACTION_TIMEOUT_MS = 30000;
const NO_ACTIONS: readonly never[] = [];

/** How long a moved TP or SL may be missing from the host's line: an amend can be a cancel and a place. */
export const OEMS_REMOVED_BRACKET_WAIT_MS = 2000;

/** How long an accepted move waits for its echo when the host already shows its price from before it. */
export const OEMS_STALE_ECHO_WAIT_MS = 2000;

export function isPromiseLike<T>(value: unknown): value is PromiseLike<T> {
  return typeof value === 'object' && value !== null && 'then' in value && typeof value.then === 'function';
}

function getObjectKey(objectType: OemsActionObjectType, objectId: string): string {
  return `${objectType}:${objectId}`;
}

// Typed against the state so adding a price-bearing field without listing it
// here fails the build rather than silently keeping the exact comparison.
const OEMS_PRICE_STATE_KEYS = new Set<keyof OemsActionState>(['price', 'takeProfit', 'stopLoss']);

/** The price a move sets. It is waited for even when the line already shows it. */
const OEMS_MOVED_FIELDS: Partial<Record<OemsActionKind, keyof OemsActionState>> = {
  orderMove: 'price',
  orderTpMove: 'takeProfit',
  orderSlMove: 'stopLoss',
  positionTpMove: 'takeProfit',
  positionSlMove: 'stopLoss',
};

function getActionChanges<TState extends OemsActionState>(
  kind: OemsActionKind,
  originalState: TState,
  optimisticState: TState,
): Set<keyof TState> {
  const changes = new Set<keyof TState>(
    Object.keys(optimisticState).filter((key) => !Object.is(optimisticState[key], originalState[key])),
  );
  const moved = OEMS_MOVED_FIELDS[kind];
  if (moved !== undefined) changes.add(moved);
  return changes;
}

/**
 * Compares an optimistic action against what the exchange came back with.
 *
 * Prices need a tolerance. We send the price the user dragged to, the exchange
 * rounds it to its own tick, and the confirmation comes back a fraction away -
 * so an exact comparison never confirms, and the optimistic overlay sits on the
 * chart beside the real order until the action times out. Everything else still
 * compares exactly.
 *
 * Where no tick is known, a small relative figure stands in for it.
 */
export function createOemsStateEquals<TState extends OemsActionState>(
  getPriceTolerance?: () => number,
): (expected: TState, actual: TState) => boolean {
  return (expected, actual) => {
    const reportedTick = getPriceTolerance?.() ?? 0;
    const tick = Number.isFinite(reportedTick) && reportedTick > 0 ? reportedTick : 0;
    for (const [key, expectedValue] of Object.entries(expected)) {
      if (expectedValue === undefined) continue;
      const actualValue = actual[key as keyof TState];
      if (OEMS_PRICE_STATE_KEYS.has(key) && typeof expectedValue === 'number' && typeof actualValue === 'number') {
        // The relative figure is a fallback for an unknown tick, not a floor
        // under a known one: on a high-priced market it is many ticks wide, and
        // it would confirm a nudge the exchange has not acted on yet.
        // Widened by a hair: subtracting two large doubles a single tick apart
        // lands just over the tick (120000.1 - 120000 is 0.1000000000058), and
        // an exact-tick difference must always confirm.
        const tolerance = (tick > 0 ? tick : Math.abs(expectedValue) * 1e-5) * (1 + 1e-9);
        if (Math.abs(actualValue - expectedValue) <= tolerance) continue;
        return false;
      }
      if (!Object.is(actualValue, expectedValue)) {
        return false;
      }
    }
    return true;
  };
}

export class OemsActionManager<TState extends OemsActionState = OemsActionState> {
  private readonly timeoutMs: number;
  private readonly now: () => number;
  private readonly setTimer: (callback: () => void, delay: number) => ReturnType<typeof setTimeout>;
  private readonly clearTimer: (timeoutId: ReturnType<typeof setTimeout>) => void;
  private readonly onChange?: () => void;
  private readonly onSettle?: (settlement: OemsActionSettlement<TState>) => void;
  private readonly onActionFailed?: (failure: OemsActionFailure) => void;
  private readonly stateEquals: (expected: TState, actual: TState) => boolean;
  /** Oldest first. All but the last started are `overtaken`. */
  private readonly actionsByObject = new Map<string, OemsAction<TState>[]>();
  private nextSequence = 0;

  constructor(options: OemsActionManagerOptions<TState> = {}) {
    this.timeoutMs = options.timeoutMs ?? DEFAULT_OEMS_ACTION_TIMEOUT_MS;
    this.now = options.now ?? (() => Date.now());
    this.setTimer = options.setTimeout ?? ((callback, delay) => setTimeout(callback, delay));
    this.clearTimer = options.clearTimeout ?? ((timeoutId) => clearTimeout(timeoutId));
    this.onChange = options.onChange;
    this.onSettle = options.onSettle;
    this.onActionFailed = options.onActionFailed;
    this.stateEquals = options.stateEquals ?? createOemsStateEquals(options.priceTolerance);
  }

  startAction(args: OemsActionStartArgs<TState>): OemsActionStartResult<TState> {
    const objectKey = getObjectKey(args.objectType, args.objectId);
    const existing = this.actionsByObject.get(objectKey) ?? [];
    const newest = existing[existing.length - 1];
    // Only a round trip still in the air owns the object. Once the venue has
    // answered we are merely waiting for a snapshot to echo the new state, and
    // that wait must never cost the user their next drag - an echo that never
    // matches would otherwise hold the object for the whole timeout.
    //
    // A removal is the exception and holds the object outright: it is confirmed
    // by the line leaving the feed, so there is no echo to give up waiting for,
    // and letting a second click through would submit the same cancel twice.
    if (newest && (newest.phase === 'awaitingCallback' || newest.confirmsRemoved)) {
      return {
        accepted: false,
        completedSynchronously: false,
        action: newest,
        reason: 'conflicting-action',
      };
    }
    // A change keeps its wait: dropped, the line would jump back until its echo. One to the same field
    // is given up once the new one is accepted or shown, so a refusal goes back to it, not to an older price.
    const changes = getActionChanges(args.kind, args.originalState, args.optimisticState ?? args.originalState);
    for (const action of existing) {
      if (action.changes.size === 0) this.settleAction(action, 'superseded');
      else action.overtaken = true;
    }
    // The callback may answer at once and start nothing, so the line is told here that it is free.
    if (newest?.overtaken) this.onChange?.();

    let callbackResult: Awaitable<OemsActionResult>;
    try {
      callbackResult = args.callback?.();
    } catch (error) {
      this.reportFailure({
        objectType: args.objectType,
        objectId: args.objectId,
        kind: args.kind,
        reason: error instanceof OemsActionRefusedError ? 'refused' : 'threw',
        error,
      });
      return {
        accepted: false,
        completedSynchronously: true,
        action: null,
        reason: 'callback-failed',
        error,
      };
    }

    if (callbackResult === false) {
      return {
        accepted: false,
        completedSynchronously: true,
        action: null,
        reason: 'callback-failed',
      };
    }

    if (!isPromiseLike<OemsActionResult>(callbackResult)) {
      this.supersede(existing, changes);
      return {
        accepted: true,
        completedSynchronously: true,
        action: null,
      };
    }

    const action = this.createAction(args, changes);
    this.actionsByObject.set(objectKey, [...(this.actionsByObject.get(objectKey) ?? []), action]);
    this.onChange?.();

    void Promise.resolve(callbackResult).then(
      (result) => {
        if (result === false) {
          this.failAction(action, undefined);
          return;
        }
        this.supersedeBefore(action);
        if (action.settleOnCallback) {
          this.settleAction(action, 'confirmed');
          return;
        }
        this.advancePastCallback(action);
      },
      (error) => {
        this.failAction(action, error);
      },
    );

    return {
      accepted: true,
      completedSynchronously: false,
      action,
    };
  }

  /** The action the object is pending on: the last one started, until it settles. */
  getAction(objectType: OemsActionObjectType, objectId: string): OemsAction<TState> | null {
    const actions = this.getObjectActions(objectType, objectId);
    const last = actions[actions.length - 1];
    return last && !last.overtaken ? last : null;
  }

  /** That action, after any it has overtaken. Where two change the same field, the later one is drawn. */
  getObjectActions(objectType: OemsActionObjectType, objectId: string): readonly OemsAction<TState>[] {
    // Asked once per line per snapshot; with no actions, skip building the key.
    if (this.actionsByObject.size === 0) return NO_ACTIONS;
    return this.actionsByObject.get(getObjectKey(objectType, objectId)) ?? NO_ACTIONS;
  }

  getActions(): OemsAction<TState>[] {
    return Array.from(this.actionsByObject.values()).flat();
  }

  getObjectStatus(
    objectType: OemsActionObjectType,
    objectId: string,
    currentState: TState,
  ): OemsActionObjectStatus<TState> {
    const action = this.getAction(objectType, objectId);
    let state = currentState;
    for (const { changes, optimisticState } of this.getObjectActions(objectType, objectId)) {
      state = { ...state };
      for (const key of changes) state[key] = optimisticState[key];
    }

    return {
      action,
      state,
      isPending: action !== null,
      isAwaitingCallback: action?.phase === 'awaitingCallback',
      isAwaitingConfirmation: action?.phase === 'awaitingConfirmation',
    };
  }

  /** Confirms every action whose changes `confirmedState` shows. */
  confirmState(objectType: OemsActionObjectType, objectId: string, confirmedState: TState): boolean {
    return this.settleMatching(objectType, objectId, 'confirmed', (action) => {
      if (action.confirmsRemoved) return false;
      // A click or a scaled exit changes nothing, so once answered it has no echo to wait for.
      if (action.changes.size === 0) {
        return action.phase === 'awaitingConfirmation' || this.stateEquals(action.optimisticState, confirmedState);
      }
      if (!this.showsChanges(action, confirmedState)) {
        // A price that is only missing, mid-amend, is not another one.
        if ([...action.changes].some((key) => !confirmedState[key])) return false;
      }
      // The first that fits, as an echo skipped costs a short wait and one taken too early moves the line back.
      const shown = action.behind.findIndex((earlier) => this.isEarlierPrice(action, earlier, confirmedState));
      this.setBehind(action, shown < 0 ? [] : action.behind.slice(shown));
      return shown < 0 && this.showsChanges(action, confirmedState);
    });
  }

  /**
   * The object left the chart before its confirmation arrived - a host that
   * retires an adapter on an amend rather than re-pointing it, a symbol change,
   * a line cleared and rebuilt. There is nothing left to confirm against, so
   * the action is dropped rather than held to the timeout.
   *
   * Restricted to `awaitingConfirmation`: a callback still in flight owns the
   * object, and a host that clears and re-adds its lines in one pass must not
   * be able to cancel it. A removal is confirmed by the departure instead.
   */
  abandon(objectType: OemsActionObjectType, objectId: string): boolean {
    return this.settleMatching(
      objectType,
      objectId,
      'abandoned',
      (action) => action.phase === 'awaitingConfirmation' && !action.confirmsRemoved,
    );
  }

  /** Whether the host's line still has the TP or SL the action moved. Missing, the action soon gives it up. */
  setBracketRemoved(action: OemsAction<TState>, removed: boolean): void {
    if (!this.isCurrent(action) || action.bracketRemoved === removed) return;
    action.bracketRemoved = removed;
    if (action.phase === 'awaitingConfirmation') this.rearmTimeout(action);
  }

  confirmRemoved(objectType: OemsActionObjectType, objectId: string): boolean {
    const action = this.getAction(objectType, objectId);
    if (!action || !action.confirmsRemoved) return false;

    this.settleAction(action, 'confirmed');
    return true;
  }

  fail(objectType: OemsActionObjectType, objectId: string, error?: unknown): boolean {
    const action = this.getAction(objectType, objectId);
    if (!action) return false;

    this.failAction(action, error);
    return true;
  }

  dispose(): void {
    for (const action of this.getActions()) {
      if (action.timeoutId) this.clearTimer(action.timeoutId);
    }
    this.actionsByObject.clear();
  }

  private createAction(args: OemsActionStartArgs<TState>, changes: ReadonlySet<keyof TState>): OemsAction<TState> {
    const startedAt = this.now();
    const sequence = ++this.nextSequence;
    // Create the timer before the action so its id is set by the time any
    // callback can run. Assigning `action.timeoutId` after `setTimer` leaves it
    // null for a timer that fires synchronously — fake timers in tests, or a
    // zero timeout — and the settle path then has no id to clear.
    const actionRef: { current?: OemsAction<TState> } = {};
    const timeoutId = this.setTimer(() => {
      const pending = actionRef.current;
      if (pending) this.timeOutAction(pending);
    }, this.timeoutMs);
    const action: OemsAction<TState> = {
      sequence,
      objectType: args.objectType,
      objectId: args.objectId,
      kind: args.kind,
      phase: 'awaitingCallback',
      originalState: args.originalState,
      optimisticState: args.optimisticState ?? args.originalState,
      changes,
      startedAt,
      expiresAt: startedAt + this.timeoutMs,
      timeoutId,
      confirmsRemoved: Boolean(args.confirmsRemoved),
      settleOnCallback: Boolean(args.settleOnCallback),
      bracketRemoved: false,
      overtaken: false,
      behind: [args.originalState],
    };
    const earlier = this.getObjectActions(args.objectType, args.objectId).filter((other) =>
      [...other.changes].some((key) => changes.has(key)),
    );
    const last = earlier[earlier.length - 1];
    if (last) action.behind = [...(last.behind.length > 0 ? last.behind : action.behind), last.optimisticState];
    actionRef.current = action;
    return action;
  }

  private advancePastCallback(action: OemsAction<TState>): void {
    if (!this.isCurrent(action)) return;
    action.phase = 'awaitingConfirmation';
    // Dropped where it was, so there is nothing to wait for.
    if (action.changes.size > 0 && action.behind.length === 1 && this.changesNothing(action)) {
      this.settleAction(action, 'confirmed');
      return;
    }
    if (action.bracketRemoved || this.matchesStaleHost(action)) this.rearmTimeout(action);
    this.onChange?.();
  }

  /** Gives up the earlier waits for what an action changes, once it is accepted or the host shows it. */
  private supersedeBefore(action: OemsAction<TState>): void {
    const actions = this.getObjectActions(action.objectType, action.objectId);
    this.supersede(actions.slice(0, Math.max(0, actions.indexOf(action))), action.changes);
  }

  private supersede(earlier: readonly OemsAction<TState>[], changes: ReadonlySet<keyof TState>): void {
    for (const action of earlier) {
      if (this.isCurrent(action) && [...action.changes].some((key) => changes.has(key))) {
        this.settleAction(action, 'superseded');
      }
    }
  }

  private showsChanges(action: OemsAction<TState>, state: TState): boolean {
    const expected = {} as TState;
    for (const key of action.changes) expected[key] = action.optimisticState[key];
    return this.stateEquals(expected, state);
  }

  /** Whether `state` shows an earlier price rather than this action's, where the two are close. */
  private isEarlierPrice(action: OemsAction<TState>, earlier: TState, state: TState): boolean {
    return [...action.changes].every((key) => {
      const [was, next, now] = [earlier[key], action.optimisticState[key], state[key]];
      if (typeof was !== 'number' || typeof next !== 'number' || typeof now !== 'number') return Object.is(was, now);
      return this.stateEquals({ [key]: was } as TState, state) && Math.abs(now - was) <= Math.abs(now - next);
    });
  }

  /** The host shows this action's price, but from before it. */
  private matchesStaleHost(action: OemsAction<TState>): boolean {
    return action.behind.length > 0 && this.showsChanges(action, action.behind[0]);
  }

  private changesNothing(action: OemsAction<TState>): boolean {
    return [...action.changes].every((key) => Object.is(action.optimisticState[key], action.behind[0][key]));
  }

  private setBehind(action: OemsAction<TState>, behind: readonly TState[]): void {
    if (behind.length === action.behind.length) return;
    const matched = this.matchesStaleHost(action);
    action.behind = behind;
    if (action.phase === 'awaitingConfirmation' && matched !== this.matchesStaleHost(action)) this.rearmTimeout(action);
  }

  private rearmTimeout(action: OemsAction<TState>): void {
    if (action.timeoutId) this.clearTimer(action.timeoutId);
    const left = Math.max(0, action.expiresAt - this.now());
    const wait = Math.min(
      left,
      action.bracketRemoved ? OEMS_REMOVED_BRACKET_WAIT_MS : Infinity,
      this.matchesStaleHost(action) ? OEMS_STALE_ECHO_WAIT_MS : Infinity,
    );
    action.timeoutId = this.setTimer(() => this.timeOutAction(action), wait);
  }

  private failAction(action: OemsAction<TState>, error: unknown): void {
    if (!this.isCurrent(action)) return;
    this.settleAction(action, 'failed', error);
  }

  private timeOutAction(action: OemsAction<TState>): void {
    if (!this.isCurrent(action)) return;
    if (action.phase !== 'awaitingConfirmation') this.settleAction(action, 'timedOut');
    else if (action.bracketRemoved) this.settleAction(action, 'abandoned');
    // Accepted, and the host shows its price: the earlier move's echo was skipped.
    else this.settleAction(action, this.matchesStaleHost(action) ? 'confirmed' : 'timedOut');
  }

  private settleMatching(
    objectType: OemsActionObjectType,
    objectId: string,
    status: OemsActionSettlement<TState>['status'],
    matches: (action: OemsAction<TState>) => boolean,
  ): boolean {
    let settled = false;
    for (const action of this.getObjectActions(objectType, objectId)) {
      // Settling calls the host, which may have settled the rest.
      if (!this.isCurrent(action) || !matches(action)) continue;
      if (status === 'confirmed') this.supersedeBefore(action);
      this.settleAction(action, status);
      settled = true;
    }
    return settled;
  }

  private settleAction(
    action: OemsAction<TState>,
    status: OemsActionSettlement<TState>['status'],
    error?: unknown,
  ): void {
    if (action.timeoutId) this.clearTimer(action.timeoutId);
    const objectKey = getObjectKey(action.objectType, action.objectId);
    const left = (this.actionsByObject.get(objectKey) ?? []).filter((other) => other !== action);
    if (left.length > 0) this.actionsByObject.set(objectKey, left);
    else this.actionsByObject.delete(objectKey);
    this.onSettle?.({ action, status, error });
    this.onChange?.();
  }

  /** Tells the host that the chart dropped a move the trader made. Nothing was sent for it. */
  reportRefusedMove(move: Pick<OemsActionFailure, 'objectType' | 'objectId' | 'kind'>, message: string): void {
    this.reportFailure({
      objectType: move.objectType,
      objectId: move.objectId,
      kind: move.kind,
      reason: 'refused',
      error: new OemsActionRefusedError(message),
    });
  }

  // A host listener that throws must not turn a refused action into a broken gesture.
  private reportFailure(failure: OemsActionFailure): void {
    try {
      this.onActionFailed?.(failure);
    } catch (listenerError) {
      console.error('[tealchart] onActionFailed threw:', listenerError);
    }
  }

  private isCurrent(action: OemsAction<TState>): boolean {
    return this.getObjectActions(action.objectType, action.objectId).includes(action);
  }
}
