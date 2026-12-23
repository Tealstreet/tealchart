/** Unique across markets, charts and devices, because a layout and its store tell drawings apart by id alone. */
export const createUserDrawingId = (): string =>
  `drawing_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
