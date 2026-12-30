/** Turns the order of a chart's drawings into order keys. */

import { createOrderKeyBetween } from './protocol';

/** Keys longer than this come from a gap that got too tight, long before the room's limit on a key. */
const COMFORTABLE_KEY_LENGTH = 24;

export interface OrderedDrawing {
  id: string;
  /** Null for a drawing the room does not have yet. */
  z: string | null;
}

/** The longest run of drawings, back to front, whose keys are already in order. */
const findOrderedRun = (drawings: readonly OrderedDrawing[]): Set<number> => {
  const tails: number[] = [];
  const previous: number[] = [];
  const isAfter = (a: OrderedDrawing, b: OrderedDrawing): boolean => a.z! > b.z! || (a.z === b.z && a.id > b.id);
  drawings.forEach((drawing, index) => {
    if (drawing.z === null) return;
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (isAfter(drawing, drawings[tails[middle]!]!)) low = middle + 1;
      else high = middle;
    }
    previous[index] = low > 0 ? tails[low - 1]! : -1;
    tails[low] = index;
  });
  const run = new Set<number>();
  for (let index = tails.at(-1) ?? -1; index >= 0; index = previous[index]!) run.add(index);
  return run;
};

const createKeys = (before: string | null, after: string | null, count: number): string[] => {
  if (count === 0) return [];
  if (before !== null && after !== null) {
    // Halving keeps the keys of a long run short.
    const middle = createOrderKeyBetween(before, after);
    const left = (count - 1) >> 1;
    return [...createKeys(before, middle, left), middle, ...createKeys(middle, after, count - 1 - left)];
  }
  const keys: string[] = [];
  if (after !== null) {
    for (let next = after; keys.length < count;) keys.unshift((next = createOrderKeyBetween(null, next)));
  } else {
    for (let last = before; keys.length < count;) keys.push((last = createOrderKeyBetween(last, null)));
  }
  return keys;
};

/** New keys for every drawing that is not kept. A kept one whose key leaves no room gets a new key too. */
const createMissingKeys = (drawings: readonly OrderedDrawing[], kept: ReadonlySet<number>): Map<string, string> => {
  const assigned = new Map<string, string>();
  let before: string | null = null;
  let waiting: string[] = [];
  const place = (after: string | null): void => {
    createKeys(before, after, waiting.length).forEach((key, index) => assigned.set(waiting[index]!, key));
    waiting = [];
  };
  drawings.forEach(({ id, z }, index) => {
    // Nothing fits between two equal keys, so then the next one gets a new key too.
    if (!kept.has(index) || (waiting.length > 0 && before !== null && z! <= before)) {
      waiting.push(id);
      return;
    }
    if (waiting.length > 0) place(z);
    before = z;
  });
  place(null);
  return assigned;
};

/**
 * The fewest new keys that make the room's order match the given one, back to front. Where a gap got too tight,
 * the neighbours get new keys as well, more of them until there is room.
 */
export const assignOrderKeys = (drawings: readonly OrderedDrawing[]): Map<string, string> => {
  const kept = findOrderedRun(drawings);
  let assigned = createMissingKeys(drawings, kept);
  for (let reach = 4; kept.size > 0; reach *= 2) {
    const tight = drawings.flatMap(({ id }, index) =>
      (assigned.get(id)?.length ?? 0) > COMFORTABLE_KEY_LENGTH ? index : [],
    );
    if (tight.length === 0) break;
    for (const index of tight) {
      for (let near = index - reach; near <= index + reach; near++) kept.delete(near);
    }
    assigned = createMissingKeys(drawings, kept);
  }
  return assigned;
};
