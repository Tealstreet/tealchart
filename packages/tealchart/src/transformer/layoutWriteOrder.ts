import type { ISaveLoadAdapter } from './saveLoadIntegration';

import { LAYOUT_ANSWER_LIMIT_MS, LAYOUT_PICK_PASSES } from '../layoutDefaults';
import { withTimeLimit } from '../utils/timeLimit';

/** An update stands in for the updates before it, and a rename for the renames before it. */
type LayoutWriteKind = 'update' | 'rename';

interface LayoutWrite {
  kind: LayoutWriteKind;
  /** Goes up with every write asked for. One that is sent again keeps its own. */
  place: number;
  write: () => Promise<unknown>;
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
  /** The newest write sent of each kind, for as long as an older one may still land on top of it. */
  sent: Map<LayoutWriteKind, LayoutWrite>;
  unanswered: Set<{ place: number; overtake: () => void }>;
}

/** A newer write was sent before this one was answered, so its answer no longer says what is stored. */
export class LayoutWriteOvertakenError extends Error {
  constructor() {
    super('A newer save of this layout was sent before this one was answered');
    this.name = 'LayoutWriteOvertakenError';
  }
}

// By adapter, so every chart that shares a store shares the order.
const writesByAdapter = new WeakMap<ISaveLoadAdapter, Map<string, LayoutWrites>>();

function writesTo(adapter: ISaveLoadAdapter, layoutId: string | number): LayoutWrites | undefined {
  return writesByAdapter.get(adapter)?.get(String(layoutId));
}

/**
 * Sends the writes to one saved layout one after another. One without an answer after `LAYOUT_ANSWER_LIMIT_MS`
 * lets the next go. It may still land on top of those, so they are sent again once it has been answered.
 */
export function inLayoutWriteOrder<T>(
  adapter: ISaveLoadAdapter,
  layoutId: string | number,
  kind: LayoutWriteKind,
  write: () => Promise<T>,
): Promise<T> {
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
    sent: new Map(),
    unanswered: new Set(),
  };
  layouts.set(id, writes);
  writes.lastPlace += 1;
  const entry = { kind, place: writes.lastPlace, write };
  return takeTurn(writes, entry.place, () => {
    writes.sent.set(kind, entry);
    return write();
  });
}

function takeTurn<T>(writes: LayoutWrites, place: number, send: () => Promise<T>): Promise<T> {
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

  let overtaken = false;
  let giveUp = (_error: Error) => undefined as void;
  const own = {
    place,
    overtake: () => {
      overtaken = true;
      giveUp(new LayoutWriteOvertakenError());
    },
  };
  const run = async (): Promise<T> => {
    if (previous) await previous;
    if (writes.deletions !== deletions) throw new Error('Saved layout no longer exists');
    for (const older of writes.unanswered) if (older.place < place) older.overtake();
    writes.unanswered.add(own);
    const answer = send();
    withTimeLimit(answer, LAYOUT_ANSWER_LIMIT_MS).then(endTurn, endTurn);
    return answer;
  };
  const running = run();
  const end = () => {
    endTurn();
    writes.unanswered.delete(own);
    writes.revision += 1;
    if (overtaken && writes.deletions === deletions) sendAgainAfter(writes, place);
    writes.open -= 1;
    if (writes.open === 0) writes.sent.clear();
  };
  writes.answered = withTimeLimit(running.then(end, end), LAYOUT_ANSWER_LIMIT_MS).catch(() => undefined);
  return new Promise<T>((resolve, reject) => {
    giveUp = reject;
    running.then(resolve, reject);
  });
}

/** Sends the writes after `place` again, up to the newest one sent by now, as an older one may cover them. */
function sendAgainAfter(
  writes: LayoutWrites,
  place: number,
  upTo = Math.max(...[...writes.sent.values()].map((write) => write.place)),
): void {
  const [next] = [...writes.sent.values()]
    .filter((write) => write.place > place && write.place <= upTo)
    .sort((a, b) => a.place - b.place);
  if (!next) return;
  takeTurn(writes, next.place, async () => {
    const isNewest = writes.sent.get(next.kind) === next;
    // Sent again, it covers in turn whatever was sent after it.
    sendAgainAfter(writes, next.place, isNewest ? undefined : upTo);
    if (isNewest) await next.write();
  }).catch((error) => console.warn('[tealchart] A layout save could not be repeated over an older one:', error));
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

/** Drops the writes still waiting their turn, so none brings back a layout that is being deleted. */
export function dropWaitingLayoutWrites(adapter: ISaveLoadAdapter, layoutId: string | number): void {
  const writes = writesTo(adapter, layoutId);
  if (writes) writes.deletions += 1;
}
