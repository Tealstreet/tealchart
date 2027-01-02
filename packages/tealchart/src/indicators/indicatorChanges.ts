/** What happened to a chart's indicators, the same on web and native (`TealchartApi.indicatorsChanged`). */

import type { IndicatorInstance } from '../state/chartState';

import { isSameSharedValue } from '../collab/protocol';

/**
 * `settings` are the inputs and the plot styles, `moved` is another pane. One edit can be several of these, and each
 * has the indicator as it is now; `removed` has it as it was.
 */
export type IndicatorChangeType = 'added' | 'settings' | 'visibility' | 'moved' | 'removed';

export interface IndicatorChange {
  type: IndicatorChangeType;
  indicator: Readonly<IndicatorInstance>;
}

/** Compares two lists by indicator id. The removed ones come first, as what replaces them can take their pane. */
export const findIndicatorChanges = (
  before: readonly IndicatorInstance[],
  after: readonly IndicatorInstance[],
): IndicatorChange[] => {
  const known = new Map(before.map((indicator) => [indicator.id, indicator]));
  const kept = new Set(after.map(({ id }) => id));
  const removed = before.flatMap((indicator): IndicatorChange[] =>
    kept.has(indicator.id) ? [] : [{ type: 'removed', indicator }],
  );
  const changed = after.flatMap((indicator): IndicatorChange[] => {
    const old = known.get(indicator.id);
    if (old === indicator) return [];
    if (!old) return [{ type: 'added', indicator }];
    const types: IndicatorChangeType[] = [];
    const isSameStyle = isSameSharedValue(old.styleOverrides ?? [], indicator.styleOverrides ?? []);
    if (!isSameStyle || !isSameSharedValue(old.inputs, indicator.inputs)) types.push('settings');
    if (old.isVisible !== indicator.isVisible) types.push('visibility');
    if (old.paneId !== indicator.paneId) types.push('moved');
    return types.map((type) => ({ type, indicator }));
  });
  return [...removed, ...changed];
};

/** Reports what changed since the last report, once per task, so a layout load is one report and not one per step. */
export class IndicatorChangeReporter {
  private _read: (() => readonly IndicatorInstance[]) | null = null;
  private _reported: readonly IndicatorInstance[] = [];
  private _isScheduled = false;
  /** Work that changes the indicators in several steps. */
  private _held = 0;

  constructor(private readonly _report: (changes: readonly IndicatorChange[]) => void) {}

  get indicators(): readonly IndicatorInstance[] {
    return this._read?.() ?? [];
  }

  /** The owner of the indicators says where to read them. Null when it goes. */
  setSource(read: (() => readonly IndicatorInstance[]) | null): void {
    this._read = read;
    this.handleChange();
  }

  handleChange(): void {
    if (this._isScheduled || this._held > 0 || !this._read) return;
    this._isScheduled = true;
    queueMicrotask(() => {
      this._isScheduled = false;
      if (this._held > 0 || !this._read) return;
      const before = this._reported;
      this._reported = this._read();
      const changes = findIndicatorChanges(before, this._reported);
      if (changes.length > 0) this._report(changes);
    });
  }

  /** Runs `update`, and reports what came of it once it is done. */
  async runAsOne<T>(update: () => Promise<T>): Promise<T> {
    this._held++;
    try {
      return await update();
    } finally {
      this._held--;
      this.handleChange();
    }
  }
}
