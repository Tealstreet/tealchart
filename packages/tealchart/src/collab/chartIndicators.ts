/** Turns a chart's indicators into what a shared session passes on, and back. Web and native use the same. */

import type { BuiltinIndicator } from '../indicators/builtinIndicators';
import type { IndicatorInstance } from '../state/chartState';
import type { SharedIndicator, SharedIndicatorSource } from './protocol';
import type { SharedInputValue } from './sharedIndicators';

import { getIndicatorById, getNewIndicatorState, resolveSavedIndicatorInputs } from '../indicators/builtinIndicators';
import { cleanSharedIndicator, isSameSharedValue, parseSharedIndicator, SHARED_SESSION_PANE_ID } from './protocol';
import { getSharedIndicatorFields } from './sharedIndicators';

/** What only the host knows about indicators that are not built in. Without it they are all private. */
export interface SharedIndicatorHost {
  /** The public listing of one, by its public id and name. Null for any other, such as one the user wrote. */
  getListing?(indicator: IndicatorInstance): { ref: string; name: string } | null;
  /** The `BuiltinIndicator.id` of a listed one this user may run, among the indicators given to this chart. */
  findListed?(ref: string): string | null;
}

/** Finds an indicator this chart can draw. */
export type FindIndicator = (builtinId: string) => BuiltinIndicator | undefined;

const isBuiltin = ({ builtinId, sourceKind }: IndicatorInstance): boolean =>
  sourceKind !== 'custom_tealchart_study' && getIndicatorById(builtinId) !== undefined;

/** Inputs by the names the script gives them. Older layouts go by position. */
const nameInputs = (builtinId: string, inputs: Record<string, unknown>): Record<string, unknown> => {
  const ids = [...(getSharedIndicatorFields(builtinId)?.inputs.keys() ?? [])];
  const byPosition = ids.flatMap((id, index) => (`input_${index}` in inputs ? [[id, inputs[`input_${index}`]]] : []));
  return { ...Object.fromEntries(byPosition), ...inputs };
};

/**
 * Null for one that stays on this chart only, as it shows the user's account. `known` is what the room has of it: what
 * is not built in keeps its source, which a chart that only shows a placeholder could not tell.
 */
export const toSharedIndicator = (
  instance: IndicatorInstance,
  host: SharedIndicatorHost,
  known?: SharedIndicator,
): SharedIndicator | null => {
  const { id, builtinId, isVisible: visible, paneId = SHARED_SESSION_PANE_ID, styleOverrides } = instance;
  if (known && known.source.type !== 'builtin') return { id, source: known.source, paneId, visible };
  let source: SharedIndicatorSource = { type: 'private' };
  if (isBuiltin(instance)) source = { type: 'builtin', id: builtinId };
  else {
    const listing = host.getListing?.(instance);
    if (listing) source = { type: 'listed', ref: listing.ref, name: listing.name };
  }
  const shared: SharedIndicator = { id, source, paneId, visible };
  if (source.type !== 'builtin') return parseSharedIndicator(shared);
  const saved = resolveSavedIndicatorInputs(getIndicatorById(builtinId)!, nameInputs(builtinId, instance.inputs));
  const inputs = saved as Record<string, SharedInputValue>;
  const cleaned = cleanSharedIndicator({ ...shared, inputs, styles: styleOverrides ?? [] });
  return cleaned && parseSharedIndicator(cleaned);
};

/** The room's indicator as this chart shows it. `local` is this user's own copy of one that is not built in. */
export const toChartIndicator = (
  { id, source, paneId, visible, inputs, styles }: SharedIndicator,
  host: SharedIndicatorHost,
  findIndicator: FindIndicator,
  local?: IndicatorInstance,
): IndicatorInstance => {
  const place = { id, isVisible: visible, paneId: paneId === SHARED_SESSION_PANE_ID ? undefined : paneId };
  const empty = { ...place, builtinId: '', inputs: {}, createdAt: 0 };
  if (source.type === 'builtin') {
    const name = getIndicatorById(source.id)?.name ?? source.id;
    if (!findIndicator(source.id)) return { ...empty, builtinId: source.id, name, sharedNotice: 'notAvailable' };
    const settings = { inputs: { ...inputs }, ...(styles?.length && { styleOverrides: styles.map((style) => ({ ...style })) }) };
    return { ...place, ...settings, name: local?.name ?? name, builtinId: source.id, sourceKind: 'builtin', createdAt: 0 };
  }
  if (local && !local.sharedNotice) return { ...local, ...place };
  if (source.type === 'private') return { ...empty, name: '', sharedNotice: 'private' };
  const ownId = host.findListed?.(source.ref);
  const definition = ownId ? findIndicator(ownId) : undefined;
  if (!definition) return { ...empty, name: source.name, sharedNotice: 'notAvailable' };
  return {
    ...place,
    ...getNewIndicatorState(definition),
    name: definition.name,
    builtinId: definition.id,
    sourceKind: definition.sourceKind,
    sourceId: definition.sourceId,
    sourceHash: definition.sourceHash,
    sharedNotice: 'defaultSettings',
    createdAt: 0,
  };
};

/** Puts what `edited` changed on `original` onto `newest`, setting by setting. */
export const mergeIndicatorEdit = (
  original: SharedIndicator,
  edited: SharedIndicator,
  newest: SharedIndicator,
): SharedIndicator => {
  const pick = <T>(from: T, mine: T, theirs: T): T => (isSameSharedValue(from, mine) ? theirs : mine);
  const merged: SharedIndicator = {
    ...newest,
    paneId: pick(original.paneId, edited.paneId, newest.paneId),
    visible: pick(original.visible, edited.visible, newest.visible),
  };
  if (newest.source.type !== 'builtin') return merged;
  const inputs: Record<string, SharedInputValue> = { ...newest.inputs };
  for (const key of new Set([...Object.keys(original.inputs ?? {}), ...Object.keys(edited.inputs ?? {})])) {
    const [from, mine] = [original.inputs?.[key], edited.inputs?.[key]];
    if (from === mine) continue;
    if (mine === undefined) delete inputs[key];
    else inputs[key] = mine;
  }
  return { ...merged, inputs, styles: pick(original.styles ?? [], edited.styles ?? [], newest.styles ?? []) };
};
