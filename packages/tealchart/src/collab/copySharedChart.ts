/** "Save a copy" of a shared chart. Web and native use the same. */

import type { UserDrawing } from '../drawings/types';
import type { IndicatorInstance } from '../state/chartState';
import type { SharedDrawingSession } from './SharedDrawingSession';

import { createUserDrawingId } from '../drawings/drawingId';
import { getIndicatorById } from '../indicators/builtinIndicators';
import { assignIndicatorPanes, createIndicatorPaneId, isUndrawnIndicator } from '../indicators/indicatorPanes';
import { generateIndicatorId, UNLISTED_INDICATOR_ID } from '../state/indicatorActions';
import { createPaneNaming, isSameIndicator, toSharedIndicator } from './chartIndicators';
import { isSameSharedValue, SHARED_SESSION_PANE_ID } from './protocol';

export interface SharedChartCopy {
  drawings: UserDrawing[];
  indicators: IndicatorInstance[];
}

/**
 * The drawings and indicators of a chart under ids of their own, so adding them to another chart replaces nothing there.
 * An indicator this chart could not draw stays out, and so does a drawing whose pane has no other. `chartPanes` are the
 * panes the other chart has already, by their names here.
 */
export const copySharedChart = (
  drawings: readonly UserDrawing[],
  indicators: readonly Readonly<IndicatorInstance>[],
  chartPanes?: ReadonlyMap<string, string>,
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
      const paneId = panes.get(drawing.paneId) ?? chartPanes?.get(drawing.paneId);
      return paneId === undefined ? [] : { ...structuredCopy(drawing), id: createUserDrawingId(), paneId };
    }),
  };
};

export interface SharedChartEnd {
  /** What the owner drew in the session, on the price and on panes their chart has. Add it to what is on that. */
  kept: UserDrawing[];
  /** What else the session made, which is gone unless they take a copy. */
  offered: SharedChartCopy;
}

/** Whether the session left this indicator of the owner's own as it was. Nobody wants a copy just because it was hidden. */
const isUnchanged = (own: IndicatorInstance, shown: Readonly<IndicatorInstance>, namePane: (paneId: string) => string) => {
  const [before, after] = [own, shown].map((instance) => toSharedIndicator(instance, {}, namePane));
  // One that is never shared is the owner's own all along, its edits too.
  if (!before || !after) return true;
  const isSamePlace = before.paneId === after.paneId;
  if (before.source.type !== 'builtin') {
    const settings = [own, shown].map(({ inputs, styleOverrides }) => ({ inputs, styles: styleOverrides ?? [] }));
    return isSamePlace && isSameSharedValue(settings[0], settings[1]);
  }
  return isSamePlace && isSameSharedValue(before.inputs, after.inputs) && isSameSharedValue(before.styles, after.styles);
};

/** The same for a drawing. Hiding or locking it is no reason for a copy either. */
const isSameDrawing = (own: UserDrawing, shown: UserDrawing, paneId: string | undefined): boolean => {
  const [before, after] = [own, { ...shown, paneId }].map((drawing) => ({
    ...drawing,
    visible: undefined,
    locked: undefined,
    updatedAt: undefined,
  }));
  return isSameSharedValue(before, after);
};

/**
 * What an owner has of a session when it is over. A session never changes what somebody had saved: their own indicators
 * and drawings come back as they were, also those somebody else deleted. What they drew themselves stays where their
 * chart has its pane. All else is only offered as a copy: what others drew or changed, new indicators, and changed own
 * ones. Call it while the session still runs.
 */
export const splitSharedChart = (
  drawings: readonly UserDrawing[],
  indicators: readonly Readonly<IndicatorInstance>[],
  session: Pick<SharedDrawingSession, 'isOwnWork' | 'ownDrawings' | 'ownIndicators' | 'sharesIndicators'>,
): SharedChartEnd => {
  // A room that shares no indicators has left the owner's own ones on the chart.
  const ownIndicators = session.sharesIndicators ? session.ownIndicators : indicators;
  // A layout whose numbered panes cannot be read yet does not say them, and the chart has those indicators in one.
  const placed = assignIndicatorPanes(ownIndicators, getIndicatorById);
  const namePane = createPaneNaming(placed, new Set());
  const ownPanes = new Map([[SHARED_SESSION_PANE_ID, SHARED_SESSION_PANE_ID]]);
  for (const { paneId } of placed) if (paneId !== undefined) ownPanes.set(namePane(paneId), paneId);
  const isMade = (shown: Readonly<IndicatorInstance>): boolean => {
    const own = placed.find((candidate) => isSameIndicator(candidate, shown.id));
    return !own || !isUnchanged(own, shown, namePane);
  };
  const kept: UserDrawing[] = [];
  const others: UserDrawing[] = [];
  const ownById = new Map(session.ownDrawings.map((drawing) => [drawing.id, drawing]));
  for (const drawing of drawings) {
    const paneId = ownPanes.get(drawing.paneId);
    const own = ownById.get(drawing.id);
    // One on a pane that was never shared has no other name here.
    if (own && (own === drawing || isSameDrawing(own, drawing, paneId))) continue;
    if (own || paneId === undefined || !session.isOwnWork(drawing.id)) others.push(drawing);
    else kept.push(paneId === drawing.paneId ? drawing : { ...drawing, paneId });
  }
  return { kept, offered: copySharedChart(others, indicators.filter(isMade), ownPanes) };
};

/** Both are plain data, and not every native runtime has `structuredClone`. */
const structuredCopy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
