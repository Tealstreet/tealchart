/** Keeps what a visitor set up in this browser. An account could keep it behind the same interface. */
import type { TealchartKeyValueStorage } from '../chart';

/** `onProblem` is called when the browser refuses to keep something, for example because its space is full. */
export function createBrowserStore(onProblem: (problem: string) => void): TealchartKeyValueStorage {
  const attempt = <T>(action: () => T, otherwise: T): T => {
    try {
      return action();
    } catch (error) {
      onProblem(error instanceof Error ? error.message : String(error));
      return otherwise;
    }
  };
  return {
    getItem: (key) => attempt(() => localStorage.getItem(key), null),
    setItem: (key, value) => attempt(() => localStorage.setItem(key, value), undefined),
    removeItem: (key) => attempt(() => localStorage.removeItem(key), undefined),
  };
}
