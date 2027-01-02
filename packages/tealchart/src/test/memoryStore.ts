import type { ItemToSave, StoredItem, StoredKind, TealchartStore } from '../standalone/store';

import { StoreConflictError } from '../transformer/storeConflict';

/** A store as a server would keep it, shared by the charts of several devices. */
export function createMemoryStore() {
  const items = new Map<string, StoredItem & { kind: StoredKind }>();
  const listeners = new Set<(change: { kind: StoredKind; id: string; version: string }) => void>();
  let versions = 0;
  const calls: string[] = [];
  const store: TealchartStore = {
    async list(kind) {
      calls.push(`list ${kind}`);
      return [...items.values()].filter((item) => item.kind === kind);
    },
    async load(kind, id) {
      calls.push(`load ${id}`);
      return items.get(`${kind}:${id}`) ?? null;
    },
    async save(kind, { version, id: savedId, ...item }: ItemToSave) {
      calls.push(`save ${savedId}`);
      versions += 1;
      const id = savedId ?? `${kind}-${versions}`;
      if ((items.get(`${kind}:${id}`)?.version ?? null) !== version) throw new StoreConflictError();
      const saved = { ...item, kind, id, version: `v${versions}` };
      items.set(`${kind}:${id}`, saved);
      for (const listener of listeners) listener({ kind, id, version: saved.version });
      return { id, version: saved.version };
    },
    async delete(kind, id) {
      items.delete(`${kind}:${id}`);
    },
    onChange(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  return { store, items, calls, listeners };
}
