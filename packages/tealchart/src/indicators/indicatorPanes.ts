/** Which pane each indicator is in, by ids that survive a rebuild, a reload and another device. */

import type { UserDrawing } from '../drawings/types';
import type { ChartSettings, IndicatorInstance } from '../state/chartState';
import type { BuiltinIndicator } from './builtinIndicators';

/** A pane is named after the indicator that opened it, and keeps that name when the opener leaves. */
export const createIndicatorPaneId = (indicatorId: string): string => `pane:${indicatorId}`;

const hasPane = (definition: BuiltinIndicator): boolean => !definition.overlay && !definition.jailbreak;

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

/** Moves drawings on a numbered pane to the pane that had that number. Others keep their own objects. */
export const moveDrawingsToNamedPanes = <T extends Pick<UserDrawing, 'paneId'>>(
  drawings: readonly T[],
  indicators: readonly IndicatorInstance[],
): T[] => {
  const paneIds = [...new Set(indicators.flatMap(({ paneId }) => paneId ?? []))];
  return drawings.map((drawing) => {
    const number = NUMBERED_PANE.exec(drawing.paneId)?.[1];
    const paneId = number && paneIds[Number(number) - 1];
    return paneId ? { ...drawing, paneId } : drawing;
  });
};

/** A saved layout with every pane named, in its indicators and its drawings. */
export const nameLayoutPanes = <
  T extends Pick<ChartSettings, 'indicators' | 'marketDrawings' | 'userDrawingState'>,
>(
  settings: T,
  getDefinition: (builtinId: string) => BuiltinIndicator | undefined,
): T => {
  const indicators = assignIndicatorPanes(settings.indicators ?? [], getDefinition);
  const { marketDrawings, userDrawingState } = settings;
  // What a store hands back is not checked yet at this point.
  const move = (drawings: readonly UserDrawing[]) =>
    Array.isArray(drawings)
      ? drawings.map((drawing) =>
          typeof drawing?.paneId === 'string' ? moveDrawingsToNamedPanes([drawing], indicators)[0]! : drawing,
        )
      : drawings;
  return {
    ...settings,
    indicators,
    ...(userDrawingState && { userDrawingState: { ...userDrawingState, drawings: move(userDrawingState.drawings) } }),
    ...(marketDrawings && {
      marketDrawings: Object.fromEntries(
        Object.entries(marketDrawings).map(([market, drawings]) => [market, move(drawings)]),
      ),
    }),
  };
};
