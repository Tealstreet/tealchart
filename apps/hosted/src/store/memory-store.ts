import type { DataStore } from './data-store';

/** For tests. */
export class MemoryStore implements DataStore {
  entries = new Map<string, string>();
  /** The keys of all writes, also of those that changed nothing. */
  written: string[] = [];
  /** A write to such a key fails. */
  isFull = (_key: string) => false;

  get = async (key: string) => this.entries.get(key) ?? null;
  update = async (key: string, change: (current: string | null) => string) => this.updateNow(key, change);
  updateNow = (key: string, change: (current: string | null) => string) => {
    this.written.push(key);
    const value = change(this.entries.get(key) ?? null);
    if (this.isFull(key)) throw new Error('There is no room.');
    this.entries.set(key, value);
    return value;
  };
  remove = async (key: string) => void this.entries.delete(key);
  keys = async (prefix: string) => [...this.entries.keys()].filter((key) => key.startsWith(prefix));
}
