/**
 * The form in which the app stores things. Visitors rely on it: whoever changes the form raises the version and teaches
 * `unpack` to read the earlier ones, so that nobody loses what they have drawn.
 */
const VERSION = 1;

export const pack = (value: unknown): string => JSON.stringify({ version: VERSION, value });

/** Fails for a later form, as an old tab can meet it. Then nothing may be written over it. */
export function unpack<T>(text: string): T {
  const { version, value } = JSON.parse(text);
  if (version !== VERSION) throw new Error('This was saved by another version of Tealchart. Reload the page.');
  return value;
}

/** The value, or nothing where nothing is stored. */
export const unpackStored = <T>(text: string | null): T | undefined => (text === null ? undefined : unpack<T>(text));
