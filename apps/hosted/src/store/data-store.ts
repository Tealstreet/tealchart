/** Where the app keeps what a visitor makes. Today that is the browser. An account can take its place behind this interface. */
export interface DataStore {
  get(key: string): Promise<string | null>;
  /**
   * Stores what `change` makes of the value that is stored now, and returns it. Nothing else can write in between, so a
   * store on a server may have to call `change` again with a newer value. It must only calculate.
   */
  update(key: string, change: (current: string | null) => string): Promise<string>;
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
  removeFirstLayouts();
  return {
    get: (key) => attempt(() => localStorage.getItem(PREFIX + key)),
    // Reading and writing in one go: no other tab gets in between.
    update: (key, change) =>
      attempt(() => {
        const value = change(localStorage.getItem(PREFIX + key));
        localStorage.setItem(PREFIX + key, value);
        return value;
      }),
    remove: (key) => attempt(() => localStorage.removeItem(PREFIX + key)),
    keys: (prefix) =>
      attempt(() =>
        allKeys()
          .filter((key) => key.startsWith(PREFIX + prefix))
          .map((key) => key.slice(PREFIX.length)),
      ),
  };
}

const allKeys = () => Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)!);

/** The app was online for some hours with another form of layouts. They are of no use any more. */
function removeFirstLayouts(): void {
  for (const key of allKeys()) if (key.startsWith('tealchart:layouts:')) localStorage.removeItem(key);
}
