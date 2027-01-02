/** What the merge needs to know about a drawing. */
export interface StoredDrawing {
  id: string;
  updatedAt?: number;
  [field: string]: unknown;
}

/** The same text for the same content, in whatever order the fields are. */
export const fingerprint = (value: unknown): string =>
  JSON.stringify(value, (_key, part) =>
    part && typeof part === 'object' && !Array.isArray(part)
      ? Object.fromEntries(Object.entries(part).sort(([a], [b]) => (a < b ? -1 : 1)))
      : part,
  );

/**
 * Joins the drawings of one market that were changed in two places. `base` is what this place knew before its changes.
 * New drawings of both stay. A change or a deletion on one side counts if the other side did not touch the drawing.
 * Of two changes the later one wins, and a change wins over a deletion.
 */
export function mergeDrawings<T extends StoredDrawing>(
  base: readonly T[],
  mine: readonly T[],
  theirs: readonly T[],
): T[] {
  const before = byId(base);
  const own = byId(mine);
  const other = byId(theirs);
  const isChanged = (drawing: T) => fingerprint(drawing) !== fingerprint(before.get(drawing.id));

  const pick = (id: string): T | undefined => {
    const a = own.get(id);
    const b = other.get(id);
    if (a && b) {
      if (!isChanged(a)) return b;
      if (!isChanged(b)) return a;
      return (b.updatedAt ?? 0) > (a.updatedAt ?? 0) ? b : a;
    }
    // One side does not have it. It is new, or was deleted there, and then only a change keeps it.
    const only = (a ?? b)!;
    return !before.has(id) || isChanged(only) ? only : undefined;
  };

  // The order says what lies on top. Theirs counts only if this side left its own as it was.
  const [first, second] = isSameOrder(base, mine) ? [theirs, mine] : [mine, theirs];
  const ids = new Set([...first, ...second].map(({ id }) => id));
  return [...ids].flatMap((id) => pick(id) ?? []);
}

const byId = <T extends StoredDrawing>(drawings: readonly T[]) =>
  new Map(drawings.map((drawing) => [drawing.id, drawing]));

/** Whether the drawings that are in both lists have the same order. */
function isSameOrder(a: readonly StoredDrawing[], b: readonly StoredDrawing[]): boolean {
  const inA = new Set(a.map(({ id }) => id));
  const inB = new Set(b.map(({ id }) => id));
  const left = a.filter(({ id }) => inB.has(id));
  const right = b.filter(({ id }) => inA.has(id));
  return left.every(({ id }, index) => id === right[index].id);
}
