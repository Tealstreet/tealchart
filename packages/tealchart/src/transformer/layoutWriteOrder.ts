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
  write: () => Promise<unknown>;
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
  deletions: number;
  lastPlace: number;
  /** Writes that are waiting or have not been answered. */
  open: number;
  /** The newest write sent, for as long as an older one may still land on top of it. */
  newest: LayoutWrite | null;
  /** The write that already waits for its turn to be sent again. */
  repeat: LayoutWrite | null;
  unanswered: Set<UnansweredWrite>;
}

interface UnansweredWrite {
  place: number;
  /** Gives the caller of this write the outcome of the newer one that goes past it. */
  follow?: (newer: Promise<string>, isRename: boolean) => void;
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
    deletions: 0,
    lastPlace: 0,
    open: 0,
    newest: null,
    repeat: null,
    unanswered: new Set(),
  };
  layouts.set(id, writes);
  return writes;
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
    const update = writes.unanswered.size > 0 ? writes.newest?.update : undefined;
    if (!update) return { write: rename };
    return { update, write: () => update.write().then(rename) };
  });
}

/** `build` makes the write when its turn comes. Its answer is that of the newer write if one goes past it. */
function sendInOrder(
  writes: LayoutWrites,
  isRename: boolean,
  build: () => { write: () => Promise<string>; update?: LayoutUpdate },
): Promise<string> {
  writes.lastPlace += 1;
  const place = writes.lastPlace;
  let settle = (_outcome: Promise<string>) => undefined as void;
  const outcome = new Promise<string>((resolve) => (settle = resolve));
  // An update that goes past a rename may not hold the new name, so that rename waits for its own answer.
  const follow = (newer: Promise<string>, byRename: boolean) => {
    if (byRename || !isRename) settle(newer);
  };
  const answer = takeTurn(writes, { place, follow }, () => {
    const newest = { place, ...build() };
    writes.newest = newest;
    for (const older of writes.unanswered) older.follow?.(outcome, isRename);
    return newest.write();
  });
  const settleOwn = () => settle(answer);
  answer.then(settleOwn, settleOwn);
  return outcome;
}

function takeTurn<T>(writes: LayoutWrites, own: UnansweredWrite, send: () => Promise<T>): Promise<T> {
  const { deletions, turn: previous } = writes;
  let passOn = () => undefined as void;
  const turn = new Promise<void>((resolve) => (passOn = resolve));
  const endTurn = () => {
    if (writes.turn === turn) writes.turn = null;
    passOn();
  };
  writes.turn = turn;
  writes.revision += 1;
  writes.open += 1;

  const run = async (): Promise<T> => {
    if (previous) await previous;
    if (writes.deletions !== deletions) throw new Error('Saved layout no longer exists');
    const answer = send();
    writes.unanswered.add(own);
    withTimeLimit(answer, LAYOUT_ANSWER_LIMIT_MS).then(endTurn, endTurn);
    return answer;
  };
  const running = run();
  const end = () => {
    writes.unanswered.delete(own);
    endTurn();
    writes.revision += 1;
    if (writes.newest && writes.newest.place > own.place) sendNewestAgain(writes);
    writes.open -= 1;
    if (writes.open === 0) writes.newest = null;
  };
  writes.answered = withTimeLimit(running.then(end, end), LAYOUT_ANSWER_LIMIT_MS).catch(() => undefined);
  return running;
}

/** An older write has been answered, also when with an error, and may have landed on top of the newest one. */
function sendNewestAgain(writes: LayoutWrites): void {
  const { deletions, newest } = writes;
  if (!newest || writes.repeat === newest) return;
  writes.repeat = newest;
  const own = { place: newest.place };
  takeTurn(writes, own, async () => {
    if (writes.repeat === newest) writes.repeat = null;
    if (writes.newest !== newest) {
      // Nothing is sent, so nothing can land on top of the newer one.
      own.place = writes.lastPlace;
      return;
    }
    const answer = newest.write();
    newest.update?.onRepeat?.(answer);
    await answer;
  }).catch((error) => {
    if (writes.deletions !== deletions) return;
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
 * Drops the writes still waiting their turn, and those to be sent again, so none brings back a layout that is
 * being deleted. The result puts the latter back, for when the layout could not be deleted.
 */
export function dropLayoutWrites(adapter: ISaveLoadAdapter, layoutId: string | number): () => void {
  const writes = writesTo(adapter, layoutId);
  if (!writes) return () => undefined;
  const { newest } = writes;
  const mayBeCovered = newest !== null && [...writes.unanswered].some(({ place }) => place < newest.place);
  writes.deletions += 1;
  writes.newest = null;
  writes.repeat = null;
  return () => {
    if (!mayBeCovered || writes.newest) return;
    writes.newest = newest;
    sendNewestAgain(writes);
  };
}
