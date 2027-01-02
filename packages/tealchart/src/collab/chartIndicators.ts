/** Turns a chart's indicators into what a shared session passes on, and back. Web and native use the same. */

import type { BuiltinIndicator } from '../indicators/builtinIndicators';
import type { IndicatorInstance } from '../state/chartState';
import type { SharedIndicator, SharedIndicatorSource } from './protocol';
import type { SharedInputValue } from './sharedIndicators';

import {
  getIndicatorById,
  getIndicatorInstanceName,
  getNewIndicatorState,
  resolveSavedIndicatorInputs,
} from '../indicators/builtinIndicators';
import { createIndicatorPaneId, isUndrawnIndicator } from '../indicators/indicatorPanes';
import { UNLISTED_INDICATOR_ID } from '../state/indicatorActions';
import { cleanSharedIndicator, parseSharedIndicator, SHARED_SESSION_PANE_ID } from './protocol';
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
 * The id of an indicator that is not built in, for a room. Its own id starts with the id of its catalog, which says too
 * much. The same each time, so its owner's chart knows it again after a reload. It is this short on purpose: many ids
 * give the same one, so nobody can try ids until one fits.
 */
const hideId = (id: string): string => {
  if (id.startsWith(HIDDEN_ID_PREFIX)) return id;
  let hash = 0x811c9dc5;
  for (let index = 0; index < id.length; index++) hash = Math.imul(hash ^ id.charCodeAt(index), 0x01000193);
  return `${HIDDEN_ID_PREFIX}${(hash >>> 0).toString(36)}`;
};
const HIDDEN_ID_PREFIX = `${UNLISTED_INDICATOR_ID}_`;

/** Whether the room's `id` stands for this indicator of the user's own. */
export const isSameIndicator = (own: IndicatorInstance, id: string): boolean =>
  own.id === id || (!isBuiltin(own) && hideId(own.id) === id);

/** Names a chart's panes for a room. One that is named after an indicator that is not built in gets a name without it. */
export const createPaneNaming = (instances: readonly IndicatorInstance[], known: ReadonlySet<string>) => {
  const open = new Set(instances.filter(isBuiltin).map(({ id }) => createIndicatorPaneId(id)));
  const prefix = createIndicatorPaneId('');
  return (paneId: string): string =>
    paneId === SHARED_SESSION_PANE_ID || known.has(paneId) || open.has(paneId)
      ? paneId
      : createIndicatorPaneId(hideId(paneId.startsWith(prefix) ? paneId.slice(prefix.length) : paneId));
};

/**
 * Null for one that stays on this chart only, as it shows the user's account. `known` is what the room has of it. What
 * this chart cannot tell stays as the room has it: the source of one that is not built in, and the settings of a
 * built-in one that it only shows a placeholder for.
 */
export const toSharedIndicator = (
  instance: IndicatorInstance,
  host: SharedIndicatorHost,
  namePane: (paneId: string) => string,
  known?: SharedIndicator,
): SharedIndicator | null => {
  const { builtinId, isVisible: visible, styleOverrides } = instance;
  const id = known || isBuiltin(instance) ? instance.id : hideId(instance.id);
  const paneId = namePane(instance.paneId ?? SHARED_SESSION_PANE_ID);
  if (known && (known.source.type !== 'builtin' || isUndrawnIndicator(instance))) return { ...known, id, paneId, visible };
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
    const name = getIndicatorInstanceName(source.id);
    if (!findIndicator(source.id)) return { ...empty, builtinId: source.id, name, sharedNotice: 'notAvailable' };
    const settings = { inputs: { ...inputs }, ...(styles?.length && { styleOverrides: styles.map((style) => ({ ...style })) }) };
    return { ...place, ...settings, name: local?.name ?? name, builtinId: source.id, sourceKind: 'builtin', createdAt: 0 };
  }
  if (local && !isUndrawnIndicator(local)) {
    // With its settings, which are on this chart only, also for a listed one that began with the default ones.
    if (findIndicator(local.builtinId)) return { ...local, ...place };
    if (!local.sharedNotice) return { ...empty, name: local.name, sharedNotice: 'notAvailable' };
  }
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
