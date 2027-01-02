/** Where the app keeps what a visitor makes. Today that is the browser. An account can take its place behind this interface. */
export interface DataStore {
  get(key: string): Promise<string | null>;
  /**
   * Stores what `change` makes of the value that is stored now. Nothing else can write in between, so a store on a server
   * may have to call `change` again with a newer value.
   */
  update(key: string, change: (current: string | null) => string): Promise<void>;
  remove(key: string): Promise<void>;
  /** All keys that start with this. */
  keys(prefix: string): Promise<string[]>;
}

const PREFIX = 'tealchart:';

/** `onProblem` is called when the browser does not keep something, for example because its space is full. */
export function createBrowserStore(onProblem: (problem: string) => void): DataStore {
  const attempt = async <T>(action: () => T): Promise<T> => {
    try {
      return action();
    } catch (error) {
      onProblem(error instanceof Error ? error.message : String(error));
      throw error;
    }
  };
  return {
    get: (key) => attempt(() => localStorage.getItem(PREFIX + key)),
    // Reading and writing in one go: no other tab gets in between.
    update: (key, change) =>
      attempt(() => localStorage.setItem(PREFIX + key, change(localStorage.getItem(PREFIX + key)))),
    remove: (key) => attempt(() => localStorage.removeItem(PREFIX + key)),
    keys: (prefix) =>
      attempt(() =>
        Object.keys(localStorage).filter((key) => key.startsWith(PREFIX + prefix)).map((key) => key.slice(PREFIX.length)),
      ), // prettier-ignore
  };
}
