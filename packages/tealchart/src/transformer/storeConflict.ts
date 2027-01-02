/** A store refuses a save with this when what it holds is newer than what the chart last read or saved. */
export class StoreConflictError extends Error {
  override name = 'StoreConflictError';

  constructor(message = 'Changed elsewhere since it was last read') {
    super(message);
  }
}

/** By name, as an app can bundle a second copy of the class. */
export function isStoreConflict(error: unknown): boolean {
  return error instanceof Error && error.name === 'StoreConflictError';
}
