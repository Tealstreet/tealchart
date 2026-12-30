import { createOrderKeyBetween, SHARED_SESSION_LIMITS } from './protocol';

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

/** The fewest new keys that make the room's order match the given one, back to front. */
export const assignOrderKeys = (drawings: readonly OrderedDrawing[]): Map<string, string> => {
  const kept = findOrderedRun(drawings);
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
  if ([...assigned.values()].every((key) => key.length <= SHARED_SESSION_LIMITS.orderKeyLength)) return assigned;
  return new Map(createKeys(null, null, drawings.length).map((key, index) => [drawings[index]!.id, key]));
};
