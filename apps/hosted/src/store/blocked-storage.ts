/**
 * Some private windows and strict settings forbid `localStorage`, and then even looking at it throws. The chart does look,
 * so the page would stay empty. It gets one that forgets everything with the page, and the visitor is told.
 */
export function replaceBlockedStorage(onBlocked: () => void): void {
  try {
    void window.localStorage.length;
  } catch {
    const entries = new Map<string, string>();
    const storage = {
      get length() {
        return entries.size;
      },
      key: (index: number) => [...entries.keys()][index] ?? null,
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => void entries.set(key, value),
      removeItem: (key: string) => void entries.delete(key),
      clear: () => entries.clear(),
    } satisfies Storage;
    Object.defineProperty(window, 'localStorage', { value: storage, configurable: true });
    onBlocked();
  }
}
