import type { ISaveLoadAdapter } from './saveLoadIntegration';

import { LAYOUT_ANSWER_LIMIT_MS, LAYOUT_PICK_PASSES } from '../layoutDefaults';
import { withTimeLimit } from '../utils/timeLimit';

interface LayoutWrites {
  /** The newest write, while it is waiting or has not been answered. */
  last: Promise<unknown> | null;
  /** Ends when `last` does, or once that has gone `LAYOUT_ANSWER_LIMIT_MS` without an answer. */
  answered: Promise<unknown>;
  /** Goes up when a write begins and when it ends. */
  revision: number;
  deletions: number;
}

// By adapter, so every chart that shares a store shares the order.
const writesByAdapter = new WeakMap<ISaveLoadAdapter, Map<string, LayoutWrites>>();

function writesTo(adapter: ISaveLoadAdapter, layoutId: string | number): LayoutWrites | undefined {
  return writesByAdapter.get(adapter)?.get(String(layoutId));
}

/**
 * Sends the writes to one saved layout one after another, so an older one can never land last.
 * A write that never ends holds back only its own layout.
 */
export function inLayoutWriteOrder<T>(
  adapter: ISaveLoadAdapter,
  layoutId: string | number,
  write: () => Promise<T>,
): Promise<T> {
  const layouts = writesByAdapter.get(adapter) ?? new Map<string, LayoutWrites>();
  writesByAdapter.set(adapter, layouts);
  const id = String(layoutId);
  const writes = layouts.get(id) ?? { last: null, answered: Promise.resolve(), revision: 0, deletions: 0 };
  layouts.set(id, writes);
  const { deletions } = writes;
  const send = () => {
    if (writes.deletions !== deletions) throw new Error('Saved layout no longer exists');
    return write();
  };
  const running = writes.last ? writes.last.then(send, send) : write();
  writes.last = running;
  writes.revision += 1;
  const end = () => {
    writes.revision += 1;
    if (writes.last === running) writes.last = null;
  };
  writes.answered = withTimeLimit(running.then(end, end), LAYOUT_ANSWER_LIMIT_MS).catch(() => undefined);
  return running;
}

/** True while a write to this layout is waiting or has not been answered. */
export function isLayoutWritePending(adapter: ISaveLoadAdapter, layoutId: string | number | null): boolean {
  return layoutId != null && Boolean(writesTo(adapter, layoutId)?.last);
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
