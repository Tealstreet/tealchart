/** Where the app keeps what a visitor makes. Today that is the browser. An account can take its place behind this interface. */
export interface DataStore {
  get(key: string): Promise<string | null>;
  /**
   * Stores what `change` makes of the value that is stored now, and returns it. Nothing else can write in between, so a
   * store on a server may have to call `change` again with a newer value. It must only calculate.
   */
  update(key: string, change: (current: string | null) => string): Promise<string>;
  /** The same at once, for a page that goes away. Nothing may take time then, not even waiting for another tab. */
  updateNow(key: string, change: (current: string | null) => string): string;
  remove(key: string): Promise<void>;
  /** All keys that start with this. */
  keys(prefix: string): Promise<string[]>;
}

const PREFIX = 'tealchart:';

/** `onProblem` is called when the browser does not keep something, for example because its space is full. */
export function createBrowserStore(onProblem: (problem: string) => void): DataStore {
  const attempt = <T>(action: () => T): T => {
    try {
      return action();
    } catch (error) {
      // What `change` refuses is not a problem of the browser.
      if (error instanceof DOMException) onProblem(error.message);
      throw error;
    }
  };
  const updateNow = (key: string, change: (current: string | null) => string) =>
    attempt(() => {
      const value = change(localStorage.getItem(PREFIX + key));
      localStorage.setItem(PREFIX + key, value);
      return value;
    });
  removeFirstLayouts();
  return {
    get: async (key) => attempt(() => localStorage.getItem(PREFIX + key)),
    update: (key, change) => alone(key, () => updateNow(key, change)),
    updateNow,
    remove: (key) => alone(key, () => attempt(() => localStorage.removeItem(PREFIX + key))),
    keys: async (prefix) =>
      attempt(() =>
        allKeys()
          .filter((key) => key.startsWith(PREFIX + prefix))
          .map((key) => key.slice(PREFIX.length)),
      ),
  };
}

/** Another tab can run at the same moment, and then it could write between the reading and the writing here. */
async function alone<T>(key: string, action: () => T): Promise<T> {
  // Only a page without https does not have it.
  return navigator.locks ? navigator.locks.request(PREFIX + key, async () => action()) : action();
}

const allKeys = () => Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)!);

/** The app was online for some hours with another form of layouts. They are of no use any more. */
function removeFirstLayouts(): void {
  for (const key of allKeys()) if (key.startsWith('tealchart:layouts:')) localStorage.removeItem(key);
}
