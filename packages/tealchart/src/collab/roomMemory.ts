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

interface Holder {
  person: string;
  count: number;
  /** The `seq` of their oldest entry. No two people share one, as each `seq` is one person's change. */
  oldest: number;
}

/** People in order, the first at hand. A change moves one of them a few places, however many there are. */
class HolderQueue {
  private readonly _heap: Holder[] = [];
  private readonly _placeOf = new Map<string, number>();

  constructor(private readonly _isBefore: (a: Holder, b: Holder) => boolean) {}

  get first(): Holder | undefined {
    return this._heap[0];
  }

  set(holder: Holder): void {
    const place = this._placeOf.get(holder.person) ?? this._heap.length;
    this._put(holder, place);
    this._settle(place);
  }

  delete(person: string): void {
    const place = this._placeOf.get(person);
    if (place === undefined) return;
    this._placeOf.delete(person);
    const last = this._heap.pop()!;
    if (last.person === person) return;
    this._put(last, place);
    this._settle(place);
  }

  private _put(holder: Holder, place: number): void {
    this._heap[place] = holder;
    this._placeOf.set(holder.person, place);
  }

  private _settle(start: number): void {
    const holder = this._heap[start]!;
    let place = start;
    for (let parent = (place - 1) >> 1; place > 0 && this._isBefore(holder, this._heap[parent]!);) {
      this._put(this._heap[parent]!, place);
      place = parent;
      parent = (place - 1) >> 1;
    }
    for (;;) {
      const [left, right] = [2 * place + 1, 2 * place + 2];
      if (left >= this._heap.length) break;
      const isRight = right < this._heap.length && this._isBefore(this._heap[right]!, this._heap[left]!);
      const child = isRight ? right : left;
      if (!this._isBefore(this._heap[child]!, holder)) break;
      this._put(this._heap[child]!, place);
      place = child;
    }
    this._put(holder, place);
  }
}

/** The newest version's entries. Every step on it is a few map operations, however much it holds. */
class LiveEntries<T extends RememberedEntry> {
  /** Oldest first. */
  readonly byKey = new Map<string, T>();
  /** Each person's keys, oldest first. */
  private readonly _keysOf = new Map<string, Set<string>>();
  // Both orders can be read from the entries alone, so a room read back from storage forgets the same ones.
  /** Whoever has the most first, and of those whoever has the oldest entry. */
  private readonly _holders = new HolderQueue(
    (a, b) => a.count > b.count || (a.count === b.count && a.oldest < b.oldest),
  );
  /** People who left and have entries to give up, whoever has the oldest entry first. */
  private readonly _left = new HolderQueue((a, b) => a.oldest < b.oldest);
  private readonly _leftPeople = new Set<string>();

  constructor(private readonly _limits: RoomMemoryLimits) {}

  /** Adds an entry and returns what had to go for it. */
  add(key: string, entry: T): [key: string, entry: T][] {
    const removed = this.remove(key);
    this.byKey.set(key, entry);
    const keys = this._keysOf.get(entry.by) ?? new Set();
    this._keysOf.set(entry.by, keys.add(key));
    this._place(entry.by);
    if (keys.size > this._limits.perPerson) removed.push(...this._removeOldestOf(entry.by));
    if (this.byKey.size > this._limits.total) {
      const holder = this._left.first ?? this._holders.first!;
      if (holder.count > this._limits.kept) removed.push(...this._removeOldestOf(holder.person));
    }
    return removed;
  }

  remove(key: string): [key: string, entry: T][] {
    const entry = this.byKey.get(key);
    if (!entry) return [];
    this.byKey.delete(key);
    const keys = this._keysOf.get(entry.by)!;
    keys.delete(key);
    if (keys.size === 0) this._keysOf.delete(entry.by);
    this._place(entry.by);
    return [[key, entry]];
  }

  notePresence(person: string, isPresent: boolean): void {
    if (isPresent) this._leftPeople.delete(person);
    else if (this._keysOf.has(person)) this._leftPeople.add(person);
    this._place(person);
  }

  private _removeOldestOf(person: string): [key: string, entry: T][] {
    const [oldest] = this._keysOf.get(person)!;
    return this.remove(oldest!);
  }

  /** Puts a person where they now belong in both orders. */
  private _place(person: string): void {
    const keys = this._keysOf.get(person);
    if (!keys) {
      this._holders.delete(person);
      this._left.delete(person);
      this._leftPeople.delete(person);
      return;
    }
    const [oldest] = keys;
    const holder = { person, count: keys.size, oldest: this.byKey.get(oldest!)!.seq };
    this._holders.set(holder);
    if (this._leftPeople.has(person) && keys.size > this._limits.kept) this._left.set(holder);
    else this._left.delete(person);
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
