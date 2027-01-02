/** Which pane each indicator is in, by ids that survive a rebuild, a reload and another device. */

import type { UserDrawing } from '../drawings/types';
import type { ChartSettings, IndicatorInstance } from '../state/chartState';
import type { BuiltinIndicator } from './builtinIndicators';

/** A pane is named after the indicator that opened it, and keeps that name when the opener leaves. */
export const createIndicatorPaneId = (indicatorId: string): string => `pane:${indicatorId}`;

/** One that somebody else in a shared session has and this chart cannot draw. Its pane is there, and the legend says why. */
export const isUndrawnIndicator = ({ sharedNotice }: Pick<IndicatorInstance, 'sharedNotice'>): boolean =>
  sharedNotice === 'private' || sharedNotice === 'notAvailable';

const hasPane =(definition: BuiltinIndicator): boolean => !definition.overlay && !definition.jailbreak;

/**
 * Gives every indicator that has a pane its `paneId`. One saved without it opens the pane it did before: its own, or
 * the first of its fixed range when it was saved while those shared (`ownPane`).
 */
export const assignIndicatorPanes = (
  indicators: readonly IndicatorInstance[],
  getDefinition: (builtinId: string) => BuiltinIndicator | undefined,
): IndicatorInstance[] => {
  const sharedPanes = new Map<string, string>();
  return indicators.map((indicator) => {
    const definition = getDefinition(indicator.builtinId);
    // One this chart does not know keeps its place for a chart that does.
    if (!definition) return indicator;
    const { paneId: saved, ...rest } = indicator;
    if (!hasPane(definition)) return saved === undefined ? indicator : rest;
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

type GetDefinition = (builtinId: string) => BuiltinIndicator | undefined;

export const findNumberedPanes = (
  indicators: readonly IndicatorInstance[],
  getDefinition: GetDefinition,
): NumberedPanes => {
  const definitions = indicators.map(({ builtinId }) => getDefinition(builtinId));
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
  indicators: readonly IndicatorInstance[],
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

/**
 * A saved layout with its panes named. Its drawings move only out of a layout that still has numbered panes, and only
 * when every number can be read. Later a number means nothing, so a drawing left on one stays there. A layout whose
 * numbers cannot be read stays as it was saved, for a chart that can. Until then `assignIndicatorPanes` says where its
 * indicators go, and nothing of that is saved.
 */
export const nameLayoutPanes = <T extends Pick<ChartSettings, 'indicators' | 'marketDrawings' | 'userDrawingState'>>(
  settings: T,
  getDefinition: GetDefinition,
): T => {
  const saved = settings.indicators ?? [];
  const numbered = findNumberedPanes(saved, getDefinition);
  if (numbered === 'unknown') return settings;
  const indicators = assignIndicatorPanes(saved, getDefinition);
  const named = { ...settings, indicators };
  if (numbered === 'no') return named;
  const { marketDrawings, userDrawingState } = settings;
  // What a store hands back is not checked yet at this point.
  const move = (drawings: UserDrawing[]) =>
    Array.isArray(drawings) ? moveDrawingsToNamedPanes(drawings, indicators) : drawings;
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
