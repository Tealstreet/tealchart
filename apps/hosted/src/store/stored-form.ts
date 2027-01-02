/**
 * The form in which the app stores things. Visitors rely on it: whoever changes the form raises the version and teaches
 * `unpack` to read the earlier ones, so that nobody loses what they have drawn.
 */
const VERSION = 1;

export const pack = (value: unknown): string => JSON.stringify({ version: VERSION, value });

/** Something is stored, but this page cannot read it. It may be worth something to a later version, so it has to stay. */
export class UnreadableError extends Error {}

/** Fails for a later form, as an old tab can meet it, and for a text that is damaged. */
export function unpack<T>(text: string): T {
  let stored: { version?: unknown; value?: unknown } | null;
  try {
    stored = JSON.parse(text);
  } catch {
    throw new UnreadableError('This is damaged.');
  }
  if (stored?.version !== VERSION) throw new UnreadableError('This was saved by another version of Tealchart.');
  return stored.value as T;
}

/** The value, or nothing where nothing is stored. */
export const unpackStored = <T>(text: string | null): T | undefined => (text === null ? undefined : unpack<T>(text));

/** Whether a newer page has written this. */
export function isLaterForm(text: string | null): boolean {
  try {
    return JSON.parse(text ?? 'null')?.version > VERSION;
  } catch {
    return false;
  }
}
