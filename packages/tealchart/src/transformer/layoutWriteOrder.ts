import type { ISaveLoadAdapter } from './saveLoadIntegration';

interface LayoutWrites {
  last: Promise<unknown>;
  deletions: number;
}

// By adapter, so every chart that shares a store shares the order.
const writesByAdapter = new WeakMap<ISaveLoadAdapter, Map<string, LayoutWrites>>();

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
  const earlier = layouts.get(id);
  const writes = earlier ?? { last: Promise.resolve(), deletions: 0 };
  const { deletions } = writes;
  const send = () => {
    if (writes.deletions !== deletions) throw new Error('Saved layout no longer exists');
    return write();
  };
  const running = earlier ? earlier.last.then(send, send) : write();
  writes.last = running;
  layouts.set(id, writes);
  const end = () => {
    if (writes.last === running) layouts.delete(id);
  };
  void running.then(end, end);
  return running;
}

/** True while a write to this layout is waiting or has not been answered. */
export function isLayoutWritePending(adapter: ISaveLoadAdapter, layoutId: string | number | null): boolean {
  return layoutId != null && Boolean(writesByAdapter.get(adapter)?.has(String(layoutId)));
}

/** Drops the writes still waiting their turn, so none brings back a layout that is being deleted. */
export function dropWaitingLayoutWrites(adapter: ISaveLoadAdapter, layoutId: string | number): void {
  const writes = writesByAdapter.get(adapter)?.get(String(layoutId));
  if (writes) writes.deletions += 1;
}
