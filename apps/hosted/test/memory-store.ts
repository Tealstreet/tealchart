import type { DataStore } from '../src/store/data-store';

/** A store for tests. `problem` makes every request fail, as without a connection. */
export class MemoryStore implements DataStore {
  entries = new Map<string, string>();
  writes: string[] = [];
  problem?: string;

  async get(key: string) {
    this.check();
    return this.entries.get(key) ?? null;
  }

  async update(key: string, change: (current: string | null) => string) {
    this.check();
    const value = change(this.entries.get(key) ?? null);
    this.writes.push(key);
    this.entries.set(key, value);
    return value;
  }

  async remove(key: string) {
    this.check();
    this.writes.push(key);
    this.entries.delete(key);
  }

  async keys(prefix: string) {
    this.check();
    return [...this.entries.keys()].filter((key) => key.startsWith(prefix));
  }

  private check() {
    if (this.problem) throw Object.assign(new Error(this.problem), { code: this.problem });
  }
}
