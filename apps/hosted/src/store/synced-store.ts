/**
 * Keeps everything in the browser at once, and brings it to an account with some delay. The page reads and writes only the
 * browser's store, so it works the same without a connection. What did not reach the account goes there later.
 */
import type { DataStore } from './data-store';
import { mergeDrawings } from './merge-drawings';

/** `waiting`: the account does not have everything yet, for example without a connection. Nothing is lost. */
export type SyncState = 'synced' | 'waiting';

/** What is known about an item at the account. */
interface Note {
  /** What the account had when this browser last saw it. */
  base: string | null;
  isUnsaved: boolean;
}

const NOTES = 'sync/';
/** An account allows only so many writes a day, and one save costs several. */
const QUIET_BEFORE_SAVE = 10_000;
const BETWEEN_SAVES = 60_000;

/** Drawings are joined one by one. Of anything else, what was changed here stays. */
export function mergeItem(key: string, base: string | null, mine: string, theirs: string | null): string {
  if (theirs === null || theirs === base) return mine;
  if (mine === base) return theirs;
  if (!key.includes('/drawings/')) return mine;
  return JSON.stringify(mergeDrawings(JSON.parse(base ?? '[]'), JSON.parse(mine), JSON.parse(theirs)));
}

export class SyncedStore implements DataStore {
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private lastSaves = new Map<string, number>();
  /** One item is saved only once at a time. */
  private running = new Map<string, Promise<void>>();

  constructor(
    private browser: DataStore,
    private account: DataStore,
    private onState: (state: SyncState) => void = () => {},
  ) {}

  get(key: string): Promise<string | null> {
    return this.browser.get(key);
  }

  async update(key: string, change: (current: string | null) => string): Promise<string> {
    let isChanged = false;
    const value = await this.browser.update(key, (current) => {
      const next = change(current);
      isChanged = next !== current;
      return next;
    });
    if (isChanged) await this.markUnsaved(key);
    return value;
  }

  async remove(key: string): Promise<void> {
    await this.browser.remove(key);
    await this.markUnsaved(key);
  }

  async keys(prefix: string): Promise<string[]> {
    return (await this.browser.keys(prefix)).filter((key) => !key.startsWith(NOTES));
  }

  /** At the start of a visit: takes what is new at the account, and brings there what it does not have. */
  async syncAll(): Promise<void> {
    let remote: string[];
    try {
      remote = await this.account.keys('');
    } catch {
      return this.onState('waiting');
    }
    const noted = (await this.browser.keys(NOTES)).map((key) => key.slice(NOTES.length));
    const keys = new Set([...remote, ...noted, ...(await this.keys(''))]);
    await Promise.all([...keys].map((key) => this.save(key)));
  }

  private async markUnsaved(key: string): Promise<void> {
    const note = await this.noteOf(key);
    if (!note.isUnsaved) await this.write(key, { ...note, isUnsaved: true });
    this.schedule(key);
  }

  /** Waits until nothing changes any more, but never saves an item twice within a minute. */
  private schedule(key: string): void {
    clearTimeout(this.timers.get(key));
    const sinceLast = Date.now() - (this.lastSaves.get(key) ?? -Infinity);
    const delay = Math.max(QUIET_BEFORE_SAVE, BETWEEN_SAVES - sinceLast);
    this.timers.set(key, setTimeout(() => void this.save(key), delay)); // prettier-ignore
  }

  private save(key: string): Promise<void> {
    clearTimeout(this.timers.get(key));
    this.timers.delete(key);
    const before = this.running.get(key) ?? Promise.resolve();
    const run = before.then(() => this.exchange(key)).catch(() => this.onState('waiting')); // prettier-ignore
    this.running.set(key, run);
    return run;
  }

  /** Brings one item of browser and account to the same value. Throws if the account cannot be reached or is full. */
  private async exchange(key: string): Promise<void> {
    const { base } = await this.noteOf(key);
    const mine = await this.browser.get(key);
    this.lastSaves.set(key, Date.now());
    const saved = mine === null ? await this.exchangeDeleted(key, base) : await this.exchangeValue(key, base, mine);

    if (saved === null) {
      // Unless it was changed here in the meantime, and then it is there again.
      if ((await this.browser.get(key)) === mine) {
        await this.browser.remove(key);
        await this.browser.remove(NOTES + key);
        return this.report();
      }
    } else if (saved !== mine) {
      // `mine` was sent, so only what changed here after that is still news.
      await this.browser.update(key, (current) => (current === null ? saved : mergeItem(key, mine, current, saved)));
    }
    const isUnsaved = (await this.browser.get(key)) !== saved;
    await this.write(key, { base: saved, isUnsaved });
    if (isUnsaved) this.schedule(key);
    await this.report();
  }

  /** Something that was deleted here goes at the account too, unless it was changed there. */
  private async exchangeDeleted(key: string, base: string | null): Promise<string | null> {
    const theirs = await this.account.get(key);
    if (theirs !== null && theirs !== base) return theirs;
    if (theirs !== null) await this.account.remove(key);
    return null;
  }

  private async exchangeValue(key: string, base: string | null, mine: string): Promise<string | null> {
    const theirs = await this.account.get(key);
    // It was deleted at another device, and nobody changed it here.
    if (theirs === null && base !== null && mine === base) return null;
    if (mergeItem(key, base, mine, theirs) === theirs) return theirs;
    return this.account.update(key, (current) => mergeItem(key, base, mine, current));
  }

  private async report(): Promise<void> {
    const notes = await Promise.all((await this.browser.keys(NOTES)).map((key) => this.browser.get(key)));
    this.onState(notes.some((note) => note && (JSON.parse(note) as Note).isUnsaved) ? 'waiting' : 'synced');
  }

  private async noteOf(key: string): Promise<Note> {
    const text = await this.browser.get(NOTES + key);
    return text ? JSON.parse(text) : { base: null, isUnsaved: false };
  }

  private async write(key: string, note: Note): Promise<void> {
    await this.browser.update(NOTES + key, () => JSON.stringify(note));
  }
}
