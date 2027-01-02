/** "Save a copy" of a shared chart. Web and native use the same. */

import type { UserDrawing } from '../drawings/types';
import type { IndicatorInstance } from '../state/chartState';

import { createUserDrawingId } from '../drawings/drawingId';
import { createIndicatorPaneId, isUndrawnIndicator } from '../indicators/indicatorPanes';
import { generateIndicatorId, UNLISTED_INDICATOR_ID } from '../state/indicatorActions';
import { SHARED_SESSION_PANE_ID } from './protocol';

export interface SharedChartCopy {
  drawings: UserDrawing[];
  indicators: IndicatorInstance[];
}

/**
 * The drawings and indicators of a chart under ids of their own, so adding them to another chart replaces nothing there.
 * An indicator this chart could not draw stays out, and so does a drawing whose pane has no other.
 */
export const copySharedChart = (
  drawings: readonly UserDrawing[],
  indicators: readonly Readonly<IndicatorInstance>[],
): SharedChartCopy => {
  const panes = new Map([[SHARED_SESSION_PANE_ID, SHARED_SESSION_PANE_ID]]);
  const now = Date.now();
  const copied = indicators
    .filter((indicator) => !isUndrawnIndicator(indicator))
    .map(({ sharedNotice: _sharedNotice, paneId, ...indicator }, index): IndicatorInstance => {
      const isCustom = indicator.sourceKind === 'custom_tealchart_study';
      const id = generateIndicatorId(isCustom ? UNLISTED_INDICATOR_ID : indicator.builtinId);
      if (paneId !== undefined && !panes.has(paneId)) panes.set(paneId, createIndicatorPaneId(id));
      const place = paneId === undefined ? {} : { paneId: panes.get(paneId) };
      // The saved format sorts by this time.
      return { ...structuredCopy(indicator), ...place, id, createdAt: now + index };
    });
  return {
    indicators: copied,
    drawings: drawings.flatMap((drawing) => {
      const paneId = panes.get(drawing.paneId);
      return paneId === undefined ? [] : { ...structuredCopy(drawing), id: createUserDrawingId(), paneId };
    }),
  };
};

/** Both are plain data, and not every native runtime has `structuredClone`. */
const structuredCopy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
