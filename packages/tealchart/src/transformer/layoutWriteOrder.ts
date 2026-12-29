import type { ISaveLoadAdapter } from './saveLoadIntegration';

import { LAYOUT_ANSWER_LIMIT_MS, LAYOUT_PICK_PASSES } from '../layoutDefaults';
import { withTimeLimit } from '../utils/timeLimit';

interface LayoutUpdate {
  write: () => Promise<unknown>;
  /** Told when the update is sent again. Until that is answered, an older one may have replaced it. */
  onRepeat?: (answer: Promise<unknown>) => void;
}

interface LayoutWrite {
  /** Goes up with every write asked for. One that is sent again keeps its own. */
  place: number;
  isRename: boolean;
  write: () => Promise<string>;
  /** The newest update this write holds, which a rename that goes past an unanswered write needs. */
  update?: LayoutUpdate;
}

interface LayoutWrites {
  /** The newest turn: until its write is answered, or has gone `LAYOUT_ANSWER_LIMIT_MS` without an answer. */
  turn: Promise<void> | null;
  /** Ends when the newest write does, or `LAYOUT_ANSWER_LIMIT_MS` after it was asked for. */
  answered: Promise<unknown>;
  /** Goes up when a write begins and when it ends. */
  revision: number;
  /** The deletes that run or have succeeded. Writes up to the place each began at are not sent any more. */
  deletes: { upTo: number }[];
  lastPlace: number;
  lastSent: number;
  /** Writes that are waiting or have not been answered. */
  open: number;
  /** The newest write sent, for as long as an older one may still land on top of it. */
  newest: LayoutWrite | null;
  /** The write that already waits for its turn to be sent again. */
  repeat: LayoutWrite | null;
  /** Ends when the turn of that `repeat` comes, whether it is then sent or not. */
  repeatTurn: Promise<void>;
  /** The write a delete kept from being sent again, in case the layout stays. */
  heldRepeat: LayoutWrite | null;
  /** Includes a write that was answered while its own repeat waits, as only that tells whether it is stored. */
  unanswered: Set<UnansweredWrite>;
}

interface UnansweredWrite {
  place: number;
  /** Gives the caller of this write the outcome of the newer one that goes past it. */
  follow: (newer: Promise<string>, byRename: boolean) => void;
}

// By adapter, so every chart that shares a store shares the order.
const writesByAdapter = new WeakMap<ISaveLoadAdapter, Map<string, LayoutWrites>>();

function writesTo(adapter: ISaveLoadAdapter, layoutId: string | number): LayoutWrites | undefined {
  return writesByAdapter.get(adapter)?.get(String(layoutId));
}

function openWrites(adapter: ISaveLoadAdapter, layoutId: string | number): LayoutWrites {
  const layouts = writesByAdapter.get(adapter) ?? new Map<string, LayoutWrites>();
  writesByAdapter.set(adapter, layouts);
  const id = String(layoutId);
  const writes: LayoutWrites = layouts.get(id) ?? {
    turn: null,
    answered: Promise.resolve(),
    revision: 0,
    deletes: [],
    lastPlace: 0,
    lastSent: 0,
    open: 0,
    newest: null,
    repeat: null,
    repeatTurn: Promise.resolve(),
    heldRepeat: null,
    unanswered: new Set(),
  };
  layouts.set(id, writes);
  return writes;
}

function isDeleted(writes: LayoutWrites, place: number): boolean {
  return writes.deletes.some(({ upTo }) => place <= upTo);
}

/**
 * Sends the writes to one saved layout one after another. One without an answer after `LAYOUT_ANSWER_LIMIT_MS`
 * lets the next go. It may still land on top of that one, which is sent again once the older has been answered.
 */
export function updateInLayoutWriteOrder(
  adapter: ISaveLoadAdapter,
  layoutId: string | number,
  update: { write: () => Promise<string>; onRepeat?: (answer: Promise<unknown>) => void },
): Promise<string> {
  return sendInOrder(openWrites(adapter, layoutId), false, () => ({ write: update.write, update }));
}

/** As `updateInLayoutWriteOrder`. A rename has none of the edits of the update it goes past, so it sends that first. */
export function renameInLayoutWriteOrder(
  adapter: ISaveLoadAdapter,
  layoutId: string | number,
  rename: () => Promise<string>,
): Promise<string> {
  const writes = openWrites(adapter, layoutId);
  return sendInOrder(writes, true, () => {
    // One that a delete holds counts only while nothing newer was sent, or it would replace that.
    const held = writes.heldRepeat?.place === writes.lastSent ? writes.heldRepeat : null;
    const mayBeCovered = writes.unanswered.size > 0 || writes.repeat || held;
    const update = mayBeCovered ? (writes.newest ?? held)?.update : undefined;
    if (!update) return { write: rename };
    return { update, write: () => update.write().then(rename) };
  });
}

/** `build` makes the write when its turn comes. */
function sendInOrder(
  writes: LayoutWrites,
  isRename: boolean,
  build: () => Pick<LayoutWrite, 'write' | 'update'>,
): Promise<string> {
  writes.lastPlace += 1;
  const place = writes.lastPlace;
  const { follow, outcome, settle } = trackOutcome(isRename);
  const answer = takeTurn(writes, { place, follow }, () => {
    const newest = { place, isRename, ...build() };
    writes.newest = newest;
    writes.lastSent = place;
    for (const older of writes.unanswered) older.follow(outcome, isRename);
    return newest.write();
  });
  settle(answer);
  return outcome;
}

/** The outcome of a write is its own answer or, once a newer write goes past it, the outcome of that one. */
function trackOutcome(isRename: boolean) {
  let resolve = (_outcome: Promise<string>) => undefined as void;
  const outcome = new Promise<string>((settled) => (resolve = settled));
  return {
    outcome,
    settle: (answer: Promise<string>) => {
      const own = () => resolve(answer);
      answer.then(own, own);
    },
    // An update that goes past a rename may not hold the new name, so that rename waits for its own answer.
    follow: (newer: Promise<string>, byRename: boolean) => {
      if (byRename || !isRename) resolve(newer);
    },
  };
}

function takeTurn(writes: LayoutWrites, own: UnansweredWrite, send: () => Promise<string>): Promise<string> {
  const { turn: previous } = writes;
  let passOn = () => undefined as void;
  const turn = new Promise<void>((resolve) => (passOn = resolve));
  const endTurn = () => {
    if (writes.turn === turn) writes.turn = null;
    passOn();
  };
  writes.turn = turn;
  writes.revision += 1;
  writes.open += 1;

  const settle = (): Promise<void> | void => {
    if (writes.repeat?.place === own.place) return writes.repeatTurn.then(() => void writes.unanswered.delete(own));
    writes.unanswered.delete(own);
  };
  const end = () => {
    const hasOlder = [...writes.unanswered].some(({ place }) => place < own.place);
    // A store may answer several at once, and an older one that comes right after this has it sent again.
    const decided = hasOlder ? new Promise((resolve) => setTimeout(resolve, 0)).then(settle) : settle();
    endTurn();
    writes.revision += 1;
    if (writes.newest && writes.newest.place > own.place) sendNewestAgain(writes);
    writes.open -= 1;
    if (writes.open === 0) writes.newest = null;
    return decided;
  };
  const run = async (): Promise<string> => {
    if (previous) await previous;
    if (isDeleted(writes, own.place)) {
      own.place = writes.lastPlace;
      end();
      throw new Error('Saved layout no longer exists');
    }
    const answer = send();
    writes.unanswered.add(own);
    // Before the next write is let go, which must not find this one unanswered.
    const decided = answer.then(end, end);
    withTimeLimit(answer, LAYOUT_ANSWER_LIMIT_MS).then(endTurn, endTurn);
    await decided;
    return answer;
  };
  const running = run();
  writes.answered = withTimeLimit(running, LAYOUT_ANSWER_LIMIT_MS).catch(() => undefined);
  return running;
}

/** An older write has been answered, also when with an error, and may have landed on top of the newest one. */
function sendNewestAgain(writes: LayoutWrites): void {
  const { newest } = writes;
  if (!newest || writes.repeat === newest) return;
  if (isDeleted(writes, newest.place)) {
    writes.heldRepeat = newest;
    return;
  }
  writes.repeat = newest;
  writes.repeatTurn = writes.turn ?? Promise.resolve();
  const { follow, outcome, settle } = trackOutcome(newest.isRename);
  const own = { place: newest.place, follow };
  const answer = takeTurn(writes, own, async () => {
    if (writes.repeat === newest) writes.repeat = null;
    if (writes.newest !== newest) {
      // Nothing is sent, so nothing can land on top of the newer one.
      own.place = writes.lastPlace;
      return '';
    }
    // From now on only this answer tells whether the write is stored.
    for (const earlier of writes.unanswered) if (earlier.place === newest.place) earlier.follow(outcome, true);
    newest.update?.onRepeat?.(outcome);
    return newest.write();
  });
  settle(answer);
  outcome.catch((error) => {
    if (isDeleted(writes, newest.place)) return;
    console.warn('[tealchart] A layout save could not be repeated over an older one:', error);
  });
}

/** True while a write to this layout is waiting, or may still be answered in time. */
export function isLayoutWritePending(adapter: ISaveLoadAdapter, layoutId: string | number | null): boolean {
  return layoutId != null && Boolean(writesTo(adapter, layoutId)?.turn);
}

/**
 * Waits for the writes to this layout, those begun meanwhile included, and gives the revision it then has.
 * Each is waited for until `LAYOUT_ANSWER_LIMIT_MS` after it was asked for, `LAYOUT_PICK_PASSES` in a row at most.
 */
async function layoutWritesAnswered(adapter: ISaveLoadAdapter, layoutId: string | number): Promise<number> {
  let waitedFor: Promise<unknown> | undefined;
  for (let wait = 1; ; wait += 1) {
    const writes = writesTo(adapter, layoutId);
    if (!writes || writes.answered === waitedFor || wait > LAYOUT_PICK_PASSES) return writes?.revision ?? 0;
    waitedFor = writes.answered;
    await waitedFor;
  }
}

/**
 * Reads a layout once the writes to it have been answered, and again when one began or ended meanwhile,
 * as the copy read may be the older one. `LAYOUT_PICK_PASSES` keeps constant writes from holding it for ever.
 */
export async function readAfterLayoutWrites<T>(
  adapter: ISaveLoadAdapter,
  layoutId: string | number | null,
  read: () => Promise<T>,
): Promise<T> {
  if (layoutId == null) return read();
  for (let pass = 1; ; pass += 1) {
    const revision = await layoutWritesAnswered(adapter, layoutId);
    const layout = await read();
    if (pass === LAYOUT_PICK_PASSES || revision === (writesTo(adapter, layoutId)?.revision ?? 0)) return layout;
  }
}

/**
 * Drops the writes still waiting their turn, so none brings back a layout that is being deleted, and holds those
 * to be sent again. Called with the outcome of the delete, the result sends them after all if the layout stays.
 */
export function dropLayoutWrites(adapter: ISaveLoadAdapter, layoutId: string | number): (deleted: boolean) => void {
  const writes = writesTo(adapter, layoutId);
  if (!writes) return () => undefined;
  const own = { upTo: writes.lastPlace };
  writes.deletes.push(own);
  if (writes.repeat) writes.heldRepeat = writes.repeat;
  writes.repeat = null;
  return (deleted) => {
    if (!deleted) writes.deletes = writes.deletes.filter((other) => other !== own);
    const { heldRepeat } = writes;
    // Another delete covers it, which still runs or has succeeded.
    if (!heldRepeat || (deleted ? heldRepeat.place > own.upTo : isDeleted(writes, heldRepeat.place))) return;
    writes.heldRepeat = null;
    // A newer write may have covered it since.
    if (deleted || heldRepeat.place !== writes.lastSent) return;
    writes.newest = heldRepeat;
    sendNewestAgain(writes);
  };
}
