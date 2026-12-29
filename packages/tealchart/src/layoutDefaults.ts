export const DEFAULT_LAYOUT_NAME = 'Default';

/** How long picking a layout waits for each save or read before it gives up on it. */
export const LAYOUT_ANSWER_LIMIT_MS = 10_000;

/** How often picking a layout saves and reads again, for edits made while it was reading, before it asks. */
export const LAYOUT_PICK_PASSES = 3;
