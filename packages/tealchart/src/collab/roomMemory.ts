/** What a room remembers: which changes it applied and which drawings were deleted. Pure, as the server runs it. */

export interface RememberedEntry {
  /** The person it belongs to. */
  by: string;
  /** The room's `seq` when it happened. */
  seq: number;
}

export interface RoomMemoryLimits {
  perPerson: number;
  /** Exceeded only when nobody has more than their `kept` entries. */
  total: number;
  /** How many of a person's newest entries are never forgotten. */
  kept: number;
}

/** The newest version's entries. Every step on it is a few map operations, however much it holds. */
class LiveEntries<T extends RememberedEntry> {
  /** Oldest first. */
  readonly byKey = new Map<string, T>();
  /** Each person's keys, oldest first. */
  private readonly _keysOf = new Map<string, Set<string>>();
  /** People by how many entries they have. */
  private readonly _peopleWith = new Map<number, Set<string>>();
  private _most = 0;
  /** People who left and have entries to give up, whoever left first in front. */
  private readonly _left = new Set<string>();

  constructor(private readonly _limits: RoomMemoryLimits) {}

  /** Adds an entry and returns what had to go for it. */
  add(key: string, entry: T): [key: string, entry: T][] {
    const removed = this.remove(key);
    this.byKey.set(key, entry);
    const keys = this._keysOf.get(entry.by) ?? new Set();
    this._keysOf.set(entry.by, keys.add(key));
    this._recount(entry.by, keys.size - 1, keys.size);
    if (keys.size > this._limits.perPerson) removed.push(...this._removeOldestOf(entry.by));
    if (this.byKey.size > this._limits.total) {
      const [gone] = this._left;
      const [holder] = this._most > this._limits.kept ? this._peopleWith.get(this._most)! : [];
      const person = gone ?? holder;
      if (person !== undefined) removed.push(...this._removeOldestOf(person));
    }
    return removed;
  }

  remove(key: string): [key: string, entry: T][] {
    const entry = this.byKey.get(key);
    if (!entry) return [];
    this.byKey.delete(key);
    const keys = this._keysOf.get(entry.by)!;
    keys.delete(key);
    this._recount(entry.by, keys.size + 1, keys.size);
    if (keys.size === 0) this._keysOf.delete(entry.by);
    if (keys.size <= this._limits.kept) this._left.delete(entry.by);
    return [[key, entry]];
  }

  notePresence(person: string, isPresent: boolean): void {
    if (isPresent) this._left.delete(person);
    else if ((this._keysOf.get(person)?.size ?? 0) > this._limits.kept) this._left.add(person);
  }

  private _removeOldestOf(person: string): [key: string, entry: T][] {
    const [oldest] = this._keysOf.get(person)!;
    return this.remove(oldest!);
  }

  private _recount(person: string, before: number, after: number): void {
    const old = this._peopleWith.get(before);
    old?.delete(person);
    if (old?.size === 0) this._peopleWith.delete(before);
    if (after > 0) {
      const people = this._peopleWith.get(after) ?? new Set();
      this._peopleWith.set(after, people.add(person));
    }
    // A count changes by one, so the most does too.
    if (after > this._most) this._most = after;
    else if (before === this._most && !this._peopleWith.has(before)) this._most = after;
  }
}

/**
 * An immutable list of entries. The newest version holds them, and an older one only how the next differs from it.
 * So adding to the newest copies nothing, while an older version still reads as it was: it is then rebuilt once.
 */
export class RoomMemory<T extends RememberedEntry> {
  private _live: LiveEntries<T> | null = null;
  private _next: { memory: RoomMemory<T>; added: string[]; removed: [key: string, entry: T][] } | null = null;

  private constructor(
    private readonly _getKey: (entry: T) => string,
    private readonly _limits: RoomMemoryLimits,
  ) {}

  /** Entries oldest first. Nobody counts as present until `notePresence` or a new entry says so. */
  static from<T extends RememberedEntry>(
    entries: Iterable<T>,
    getKey: (entry: T) => string,
    limits: RoomMemoryLimits,
  ): RoomMemory<T> {
    const memory = new RoomMemory<T>(getKey, limits);
    memory._live = memory._build(entries);
    return memory;
  }

  get(key: string): T | undefined {
    return this._getLive().byKey.get(key);
  }

  has(key: string): boolean {
    return this._getLive().byKey.has(key);
  }

  get size(): number {
    return this._getLive().byKey.size;
  }

  /** Oldest first. */
  values(): IterableIterator<T> {
    return this._getLive().byKey.values();
  }

  /** The next version: without `dropped`, then with `entries`. Over a limit the oldest entries go. */
  update(entries: readonly T[], dropped: readonly string[] = []): RoomMemory<T> {
    if (entries.length + dropped.length === 0) return this;
    const live = this._getLive();
    const added = new Set<string>();
    const removed: [string, T][] = dropped.flatMap((key) => live.remove(key));
    for (const entry of entries) {
      const key = this._getKey(entry);
      live.notePresence(entry.by, true);
      for (const gone of live.add(key, entry)) if (!added.has(gone[0])) removed.push(gone);
      added.add(key);
    }
    const memory = new RoomMemory<T>(this._getKey, this._limits);
    memory._live = live;
    this._live = null;
    this._next = { memory, added: [...added], removed };
    return memory;
  }

  /** Whose entries go first when the memory is full. It changes nothing else. */
  notePresence(person: string, isPresent: boolean): void {
    this._getLive().notePresence(person, isPresent);
  }

  private _build(entries: Iterable<T>): LiveEntries<T> {
    const live = new LiveEntries<T>(this._limits);
    const people = new Set<string>();
    for (const entry of entries) {
      live.add(this._getKey(entry), entry);
      people.add(entry.by);
    }
    for (const person of people) live.notePresence(person, false);
    return live;
  }

  private _getLive(): LiveEntries<T> {
    if (this._live) return this._live;
    const steps: NonNullable<RoomMemory<T>['_next']>[] = [];
    for (let next = this._next; next; next = next.memory._next) steps.push(next);
    const entries = new Map(steps.at(-1)!.memory._live!.byKey);
    for (const { added, removed } of steps.reverse()) {
      for (const key of added) entries.delete(key);
      for (const [key, entry] of removed) entries.set(key, entry);
    }
    this._live = this._build([...entries.values()].sort((a, b) => a.seq - b.seq));
    this._next = null;
    return this._live;
  }
}
