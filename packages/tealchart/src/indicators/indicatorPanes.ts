/** Which pane each indicator is in, by ids that survive a rebuild, a reload and another device. */

import type { UserDrawing } from '../drawings/types';
import type { ChartSettings, IndicatorInstance, IndicatorPlace } from '../state/chartState';
import type { BuiltinIndicator } from './builtinIndicators';

/** A pane is named after the indicator that opened it, and keeps that name when the opener leaves. */
export const createIndicatorPaneId = (indicatorId: string): string => `pane:${indicatorId}`;

/** One that somebody else in a shared session has and this chart cannot draw. Its pane is there, and the legend says why. */
export const isUndrawnIndicator = ({ sharedNotice }: Pick<IndicatorInstance, 'sharedNotice'>): boolean =>
  sharedNotice === 'private' || sharedNotice === 'notAvailable';

/** A catalog can give the same script another id later, so a host's own one can be found by its `sourceId` too. */
export type GetDefinition = (builtinId: string, sourceId?: string) => BuiltinIndicator | undefined;

const hasPane = (definition: BuiltinIndicator): boolean => !definition.overlay && !definition.jailbreak;

/**
 * Gives every indicator that has a pane its `paneId`. One saved without it opens the pane it did before: its own, or
 * the first of its fixed range when it was saved while those shared (`ownPane`).
 */
export const assignIndicatorPanes = <T extends IndicatorPlace>(
  indicators: readonly T[],
  getDefinition: GetDefinition,
): T[] => {
  const sharedPanes = new Map<string, string>();
  return indicators.map((indicator) => {
    const definition = getDefinition(indicator.builtinId, indicator.sourceId);
    // One this chart does not know keeps its place for a chart that does.
    if (!definition) return indicator;
    const { paneId: saved, ...rest } = indicator;
    if (!hasPane(definition)) return saved === undefined ? indicator : (rest as T);
    const range = definition.yAxisRange;
    const shared = range && !indicator.ownPane ? `${range.min}:${range.max}` : null;
    const paneId = saved ?? (shared && sharedPanes.get(shared)) ?? createIndicatorPaneId(indicator.id);
    if (shared && !sharedPanes.has(shared)) sharedPanes.set(shared, paneId);
    return saved === paneId ? indicator : { ...indicator, paneId };
  });
};

/** Panes used to be numbered in the order a load opened them. */
const NUMBERED_PANE = /^pane_([1-9]\d*)$/;

/**
 * Whether a layout's drawings can be on numbered panes, which is when an indicator has no `paneId` yet. `unknown` is
 * yes, but the numbers cannot be read: an indicator this chart does not know may have had one of them.
 */
export type NumberedPanes = 'no' | 'yes' | 'unknown';

export const findNumberedPanes = (
  indicators: readonly IndicatorPlace[],
  getDefinition: GetDefinition,
): NumberedPanes => {
  const definitions = indicators.map(({ builtinId, sourceId }) => getDefinition(builtinId, sourceId));
  const isUnnamed = indicators.some(({ paneId }, index) => {
    const definition = definitions[index];
    return paneId === undefined && (!definition || hasPane(definition));
  });
  if (!isUnnamed) return 'no';
  return definitions.every(Boolean) ? 'yes' : 'unknown';
};

/**
 * Moves drawings on a numbered pane to the pane that had that number, and one drawn while the numbers could not be read
 * from the pane its indicator was guessed to have. Others keep their own objects.
 */
export const moveDrawingsToNamedPanes = <T extends Pick<UserDrawing, 'paneId'>>(
  drawings: readonly T[],
  indicators: readonly IndicatorPlace[],
): T[] => {
  const paneIds = [...new Set(indicators.flatMap(({ paneId }) => paneId ?? []))];
  const guessed = new Map(
    indicators.map(({ id, paneId }) => [createIndicatorPaneId(id), paneId] as const).filter(([id]) => !paneIds.includes(id)),
  );
  return drawings.map((drawing) => {
    const number = NUMBERED_PANE.exec(drawing?.paneId)?.[1];
    const paneId = number ? paneIds[Number(number) - 1] : guessed.get(drawing?.paneId);
    return paneId ? { ...drawing, paneId } : drawing;
  });
};

/** The places to read the numbers by, or null while one of them may still become known. See `nameLayoutPanes`. */
export const findReadablePlaces = (
  numberedFor: readonly IndicatorPlace[],
  onChart: readonly IndicatorPlace[],
  getDefinition: GetDefinition,
  isComplete: boolean,
): readonly IndicatorPlace[] | null => {
  const isKnown = ({ builtinId, sourceId }: IndicatorPlace): boolean => getDefinition(builtinId, sourceId) !== undefined;
  if (numberedFor.every(isKnown)) return numberedFor;
  return isComplete && onChart.every(isKnown) ? numberedFor.filter(isKnown) : null;
};

const toPlace = ({ id, builtinId, sourceId, ownPane, paneId }: IndicatorInstance): IndicatorPlace => ({
  id,
  builtinId,
  ...(sourceId === undefined ? {} : { sourceId }),
  ...(ownPane ? { ownPane } : {}),
  ...(paneId === undefined ? {} : { paneId }),
});

/**
 * A saved layout with its panes named. Its drawings move only out of a layout that still has numbered panes, and only
 * when every number can be read. Later a number means nothing, so a drawing left on one stays there. A layout whose
 * numbers cannot be read stays as it was saved, for a chart that can. Until then `assignIndicatorPanes` says where its
 * indicators go, and nothing of that is saved. `unreadPanes` keeps the indicators the numbers stand for, so they still
 * mean the same after one was removed.
 *
 * With `isComplete` the host has said that these are all its indicators. One that is removed and still unknown then never comes back,
 * so it is passed over, or its layout could never be read. The numbers after it can be off by its pane.
 */
export const nameLayoutPanes = <
  T extends Pick<ChartSettings, 'indicators' | 'marketDrawings' | 'unreadPanes' | 'userDrawingState'>,
>(
  settings: T,
  getDefinition: GetDefinition,
  isComplete = false,
): T => {
  const saved = settings.indicators ?? [];
  const numberedFor = Array.isArray(settings.unreadPanes)
    ? settings.unreadPanes.filter((place) => typeof place?.id === 'string' && typeof place.builtinId === 'string')
    : saved.map(toPlace);
  const numbered = findNumberedPanes(numberedFor, getDefinition);
  const readable = findReadablePlaces(numberedFor, saved, getDefinition, isComplete);
  if (numbered === 'unknown' && !readable) return { ...settings, unreadPanes: numberedFor };
  const places = assignIndicatorPanes(readable ?? numberedFor, getDefinition);
  const paneIds = new Map(places.map(({ id, paneId }) => [id, paneId]));
  const placed = saved.map((indicator) => {
    const paneId = indicator.paneId ?? paneIds.get(indicator.id);
    return paneId === indicator.paneId ? indicator : { ...indicator, paneId };
  });
  const named = { ...settings, indicators: assignIndicatorPanes(placed, getDefinition), unreadPanes: undefined };
  if (numbered === 'no') return named;
  const { marketDrawings, userDrawingState } = settings;
  // What a store hands back is not checked yet at this point.
  const move = (drawings: UserDrawing[]) =>
    Array.isArray(drawings) ? moveDrawingsToNamedPanes(drawings, places) : drawings;
  return {
    ...named,
    ...(userDrawingState && {
      userDrawingState: { ...userDrawingState, drawings: move(userDrawingState.drawings as UserDrawing[]) },
    }),
    ...(marketDrawings && {
      marketDrawings: Object.fromEntries(
        Object.entries(marketDrawings).map(([market, drawings]) => [market, move(drawings)]),
      ),
    }),
  };
};
