import type { UserDrawingCommand } from './commands';
import type { DuplicateUserDrawingOptions, UpdateUserDrawingOptions, UserDrawingZOrderAction } from './input';
import type { UserDrawing, UserDrawingKind, UserDrawingState, UserDrawingTool } from './types';

import { getUserDrawingSelectionIds } from './input';
import { getUserDrawingToolDescriptor } from './toolbar';

export type UserDrawingObjectTreeOrder = 'frontToBack' | 'backToFront';

export interface UserDrawingObjectTreeOptions {
  order?: UserDrawingObjectTreeOrder;
  /** The chart's indicator panes from top to bottom, also those without drawings. Without it, those with drawings. */
  paneIds?: readonly string[];
}

export interface UserDrawingObjectTreeRow {
  id: string;
  drawingId: string;
  kind: UserDrawingKind;
  tool: UserDrawingTool;
  label: string;
  defaultLabel: string;
  customName: string | null;
  icon: string;
  paneId: string;
  visible: boolean;
  locked: boolean;
  selected: boolean;
  editable: boolean;
  zIndex: number;
  orderIndex: number;
  groupIds: readonly string[];
  actions?: readonly UserDrawingObjectTreeRowAction[];
}

export type UserDrawingObjectTreeRowActionType =
  | 'rename'
  | 'duplicate'
  | 'delete'
  | 'hide'
  | 'show'
  | 'lock'
  | 'unlock'
  | 'bringForward'
  | 'sendBackward'
  | 'bringToFront'
  | 'sendToBack';

export interface UserDrawingObjectTreeRowAction {
  type: UserDrawingObjectTreeRowActionType;
  label: string;
  enabled: boolean;
  destructive?: boolean;
}

export const USER_DRAWING_OBJECT_TREE_RENDERED_ROW_ACTIONS: readonly UserDrawingObjectTreeRowActionType[] = [
  'hide',
  'show',
  'lock',
  'unlock',
  'duplicate',
  'delete',
  'bringForward',
  'sendBackward',
  'bringToFront',
  'sendToBack',
] as const;

export const USER_DRAWING_OBJECT_TREE_BUILT_IN_ROW_ACTIONS: readonly UserDrawingObjectTreeRowActionType[] = [
  'rename',
  ...USER_DRAWING_OBJECT_TREE_RENDERED_ROW_ACTIONS,
] as const;

export const USER_DRAWING_OBJECT_TREE_COMPACT_ACTION_LABELS: Readonly<
  Partial<Record<UserDrawingObjectTreeRowActionType, string>>
> = {
  rename: 'Name',
  hide: 'Hide',
  show: 'Show',
  lock: 'Lock',
  unlock: 'Unlock',
  duplicate: 'Copy',
  delete: 'Del',
  bringForward: 'Up',
  sendBackward: 'Down',
  bringToFront: 'Top',
  sendToBack: 'Back',
} as const;

export type UserDrawingObjectTreeSelectionActionType = Exclude<UserDrawingObjectTreeRowActionType, 'rename'>;

export interface UserDrawingObjectTreeSelectionActionDescriptor {
  type: UserDrawingObjectTreeSelectionActionType;
  label: string;
  enabled: boolean;
  selectedCount: number;
  destructive?: boolean;
}

export interface ResolveUserDrawingObjectTreeRowDispatchActionOptions {
  name?: string | null;
  includeLocked?: boolean;
}

export interface UserDrawingObjectTreeGroup {
  id: string;
  label: string;
  paneId: string;
  rowIds: readonly string[];
  drawingIds: readonly string[];
  orderIndex: number;
  drawingCount: number;
}

export interface UserDrawingObjectTreeModel {
  rows: readonly UserDrawingObjectTreeRow[];
  groups?: readonly UserDrawingObjectTreeGroup[];
  selectionActions?: readonly UserDrawingObjectTreeSelectionActionDescriptor[];
  selectedIds: readonly string[];
  drawingCount: number;
}

export type UserDrawingObjectTreeSelectionAction =
  | { type: 'select'; drawingId: string; additive?: boolean }
  | { type: 'selectRange'; anchorDrawingId: string; targetDrawingId: string; order?: UserDrawingObjectTreeOrder };

export type UserDrawingObjectTreeMutationAction =
  | { type: 'delete'; drawingIds?: readonly string[]; includeLocked?: boolean }
  | {
      type: 'duplicate';
      createId: DuplicateUserDrawingOptions['createId'];
      drawingIds?: readonly string[];
      includeLocked?: boolean;
    }
  | { type: 'hide'; drawingIds?: readonly string[]; includeLocked?: boolean }
  | { type: 'show'; drawingIds?: readonly string[]; includeLocked?: boolean }
  | { type: 'lock'; drawingIds?: readonly string[]; includeLocked?: boolean }
  | { type: 'unlock'; drawingIds?: readonly string[]; includeLocked?: boolean }
  | { type: 'bringForward'; drawingIds?: readonly string[]; includeLocked?: boolean }
  | { type: 'sendBackward'; drawingIds?: readonly string[]; includeLocked?: boolean }
  | { type: 'bringToFront'; drawingIds?: readonly string[]; includeLocked?: boolean }
  | { type: 'sendToBack'; drawingIds?: readonly string[]; includeLocked?: boolean }
  | { type: 'rename'; drawingId: string; name: string | null; includeLocked?: boolean };

export type UserDrawingObjectTreeAction = UserDrawingObjectTreeSelectionAction | UserDrawingObjectTreeMutationAction;
export type UserDrawingObjectTreeDispatchAction =
  | UserDrawingObjectTreeSelectionAction
  | Exclude<UserDrawingObjectTreeMutationAction, { type: 'duplicate' }>
  | (Omit<Extract<UserDrawingObjectTreeMutationAction, { type: 'duplicate' }>, 'createId'> & {
      createId?: DuplicateUserDrawingOptions['createId'];
    });

export interface UserDrawingObjectTreeCommandOptions {
  now?: UpdateUserDrawingOptions['now'];
}

export interface UserDrawingObjectTreeDispatchCommandOptions extends UserDrawingObjectTreeCommandOptions {
  createId: DuplicateUserDrawingOptions['createId'];
}

function resolveUserDrawingObjectTreeRow(
  drawing: UserDrawing,
  drawingIndex: number,
  orderIndex: number,
  selectedIds: ReadonlySet<string>,
  drawingCount: number,
): UserDrawingObjectTreeRow {
  const descriptor = getUserDrawingToolDescriptor(drawing.kind);
  const customName = drawing.name?.trim() || null;

  return {
    id: drawing.id,
    drawingId: drawing.id,
    kind: drawing.kind,
    tool: drawing.kind,
    label: customName ?? descriptor.label,
    defaultLabel: descriptor.label,
    customName,
    icon: descriptor.icon,
    paneId: drawing.paneId,
    visible: drawing.visible,
    locked: drawing.locked,
    selected: selectedIds.has(drawing.id),
    editable: !drawing.locked,
    zIndex: drawingIndex,
    orderIndex,
    groupIds: [getUserDrawingObjectTreePaneGroupId(drawing.paneId)],
    actions: resolveUserDrawingObjectTreeRowActions(drawing, drawingIndex, drawingCount),
  };
}

function resolveUserDrawingObjectTreeRowActions(
  drawing: UserDrawing,
  drawingIndex: number,
  drawingCount: number,
): readonly UserDrawingObjectTreeRowAction[] {
  const editable = !drawing.locked;
  return [
    { type: 'rename', label: 'Rename drawing', enabled: editable },
    { type: 'duplicate', label: 'Duplicate drawing', enabled: editable },
    { type: 'delete', label: 'Delete drawing', enabled: editable, destructive: true },
    { type: drawing.visible ? 'hide' : 'show', label: drawing.visible ? 'Hide drawing' : 'Show drawing', enabled: true },
    { type: drawing.locked ? 'unlock' : 'lock', label: drawing.locked ? 'Unlock drawing' : 'Lock drawing', enabled: true },
    { type: 'bringForward', label: 'Bring drawing forward', enabled: editable && drawingIndex < drawingCount - 1 },
    { type: 'sendBackward', label: 'Send drawing backward', enabled: editable && drawingIndex > 0 },
    { type: 'bringToFront', label: 'Bring drawing to front', enabled: editable && drawingIndex < drawingCount - 1 },
    { type: 'sendToBack', label: 'Send drawing to back', enabled: editable && drawingIndex > 0 },
  ];
}

function resolveUserDrawingObjectTreeSelectionActions(
  rows: readonly UserDrawingObjectTreeRow[],
  drawingCount: number,
): readonly UserDrawingObjectTreeSelectionActionDescriptor[] {
  const selectedRows = rows.filter((row) => row.selected);
  const selectedCount = selectedRows.length;
  const editableRows = selectedRows.filter((row) => row.editable);
  const hasEditable = editableRows.length > 0;
  const hasLocked = selectedRows.some((row) => row.locked);
  // Visibility is lock-independent: a locked drawing can still be hidden/shown.
  const hasVisible = selectedRows.some((row) => row.visible);
  const hasHidden = selectedRows.some((row) => !row.visible);
  const canBringForward = editableRows.some((row) => row.zIndex < drawingCount - 1);
  const canSendBackward = editableRows.some((row) => row.zIndex > 0);

  return [
    { type: 'duplicate', label: 'Duplicate selected drawings', enabled: hasEditable, selectedCount },
    { type: 'delete', label: 'Delete selected drawings', enabled: hasEditable, selectedCount, destructive: true },
    { type: 'hide', label: 'Hide selected drawings', enabled: hasVisible, selectedCount },
    { type: 'show', label: 'Show selected drawings', enabled: hasHidden, selectedCount },
    { type: 'lock', label: 'Lock selected drawings', enabled: hasEditable, selectedCount },
    { type: 'unlock', label: 'Unlock selected drawings', enabled: hasLocked, selectedCount },
    { type: 'bringForward', label: 'Bring selected drawings forward', enabled: canBringForward, selectedCount },
    { type: 'sendBackward', label: 'Send selected drawings backward', enabled: canSendBackward, selectedCount },
    { type: 'bringToFront', label: 'Bring selected drawings to front', enabled: canBringForward, selectedCount },
    { type: 'sendToBack', label: 'Send selected drawings to back', enabled: canSendBackward, selectedCount },
  ];
}

function getUserDrawingObjectTreePaneGroupId(paneId: string): string {
  return `pane:${paneId}`;
}

function getUserDrawingObjectTreePaneGroupLabel(paneId: string, paneIds: readonly string[]): string {
  if (paneId === 'main') return 'Main chart';
  const index = paneIds.indexOf(paneId);
  return index < 0 ? 'Closed pane' : `Indicator pane ${index + 1}`;
}

/** From top to bottom, and the panes that are gone last. */
function compareUserDrawingObjectTreePaneIds(a: string, b: string, paneIds: readonly string[]): number {
  if (a === b) return 0;
  if (a === 'main') return -1;
  if (b === 'main') return 1;
  const [first, second] = [a, b].map((paneId) => paneIds.indexOf(paneId) >>> 0);
  return first! - second! || a.localeCompare(b);
}

function resolveUserDrawingObjectTreeGroups(
  rows: readonly UserDrawingObjectTreeRow[],
  paneIds: readonly string[],
): readonly UserDrawingObjectTreeGroup[] {
  const groupRows = new Map<string, UserDrawingObjectTreeRow[]>();
  for (const row of rows) {
    const groupId = getUserDrawingObjectTreePaneGroupId(row.paneId);
    const rowsForGroup = groupRows.get(groupId);
    if (rowsForGroup) rowsForGroup.push(row);
    else groupRows.set(groupId, [row]);
  }

  return [...groupRows.entries()].sort(([, aRows], [, bRows]) =>
    compareUserDrawingObjectTreePaneIds(aRows[0]?.paneId ?? '', bRows[0]?.paneId ?? '', paneIds),
  ).map(([id, rowsForGroup], orderIndex) => {
    const paneId = rowsForGroup[0]?.paneId ?? '';
    return {
      id,
      label: getUserDrawingObjectTreePaneGroupLabel(paneId, paneIds),
      paneId,
      rowIds: rowsForGroup.map((row) => row.id),
      drawingIds: rowsForGroup.map((row) => row.drawingId),
      orderIndex,
      drawingCount: rowsForGroup.length,
    };
  });
}

/** For a caller that does not say which panes there are, so none of them can be called closed. */
function listUserDrawingPaneIds(drawings: readonly UserDrawing[]): readonly string[] {
  const paneIds = new Set(drawings.map(({ paneId }) => paneId).filter((paneId) => paneId !== 'main'));
  return [...paneIds].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

export function resolveUserDrawingObjectTreeModel(
  state: UserDrawingState,
  options: UserDrawingObjectTreeOptions = {},
): UserDrawingObjectTreeModel {
  const selectedIds = getUserDrawingSelectionIds(state.selection);
  const selectedIdSet = new Set(selectedIds);
  const indexedDrawings = state.drawings.map((drawing, drawingIndex) => ({ drawing, drawingIndex }));
  const orderedDrawings = options.order === 'backToFront' ? indexedDrawings : [...indexedDrawings].reverse();
  const rows = orderedDrawings.map(({ drawing, drawingIndex }, orderIndex) =>
    resolveUserDrawingObjectTreeRow(drawing, drawingIndex, orderIndex, selectedIdSet, state.drawings.length),
  );

  return {
    rows,
    groups: resolveUserDrawingObjectTreeGroups(rows, options.paneIds ?? listUserDrawingPaneIds(state.drawings)),
    selectionActions: resolveUserDrawingObjectTreeSelectionActions(rows, state.drawings.length),
    selectedIds,
    drawingCount: state.drawings.length,
  };
}

// Actions that are independent of a drawing's lock: they must still apply when a
// drawing is locked (lock freezes geometry/style, not visibility or lock itself).
function resolvesIncludeLocked(actionType: string, requested: boolean | undefined): boolean | undefined {
  return actionType === 'unlock' || actionType === 'hide' || actionType === 'show' ? true : requested;
}

export function resolveUserDrawingObjectTreeSelectionDispatchAction(
  model: UserDrawingObjectTreeModel,
  actionType: UserDrawingObjectTreeSelectionActionType,
  options: Pick<ResolveUserDrawingObjectTreeRowDispatchActionOptions, 'includeLocked'> = {},
): UserDrawingObjectTreeDispatchAction | null {
  const action = model.selectionActions?.find((candidate) => candidate.type === actionType);
  if (!action?.enabled || model.selectedIds.length === 0) return null;

  return {
    type: actionType,
    drawingIds: model.selectedIds,
    includeLocked: resolvesIncludeLocked(actionType, options.includeLocked),
  };
}

export function resolveUserDrawingObjectTreeDrawingDispatchAction(
  model: UserDrawingObjectTreeModel,
  drawingId: string,
  actionType: UserDrawingObjectTreeRowActionType,
  options: ResolveUserDrawingObjectTreeRowDispatchActionOptions = {},
): UserDrawingObjectTreeDispatchAction | null {
  const row = model.rows.find((candidate) => candidate.drawingId === drawingId);
  return row ? resolveUserDrawingObjectTreeRowDispatchAction(row, actionType, options) : null;
}

export function resolveUserDrawingObjectTreeRowDispatchAction(
  row: UserDrawingObjectTreeRow,
  actionType: UserDrawingObjectTreeRowActionType,
  options: ResolveUserDrawingObjectTreeRowDispatchActionOptions = {},
): UserDrawingObjectTreeDispatchAction | null {
  const action = row.actions?.find((candidate) => candidate.type === actionType);
  if (!action?.enabled) return null;

  if (actionType === 'rename') {
    if (options.name === undefined) return null;
    return {
      type: 'rename',
      drawingId: row.drawingId,
      name: options.name,
      includeLocked: options.includeLocked,
    };
  }

  return {
    type: actionType,
    drawingIds: [row.drawingId],
    includeLocked: resolvesIncludeLocked(actionType, options.includeLocked),
  };
}

function getObjectTreeActionDrawingIds(state: UserDrawingState, drawingIds?: readonly string[]): readonly string[] {
  return drawingIds !== undefined ? [...new Set(drawingIds)] : getUserDrawingSelectionIds(state.selection);
}

function getObjectTreeSelectionCommands(
  state: UserDrawingState,
  drawingIds: readonly string[],
): readonly UserDrawingCommand[] {
  if (drawingIds.length === 0) return [];
  const selectedIds = getUserDrawingSelectionIds(state.selection);
  if (selectedIds.length === drawingIds.length && selectedIds.every((drawingId, index) => drawingId === drawingIds[index])) return [];
  return drawingIds.length === 1
    ? [{ type: 'select', drawingId: drawingIds[0]!, meta: { source: 'objectTree' } }]
    : [{ type: 'selectMany', drawingIds, meta: { source: 'objectTree' } }];
}

function getObjectTreeUpdateOptions(
  action: Extract<UserDrawingObjectTreeMutationAction, { drawingIds?: readonly string[]; includeLocked?: boolean }>,
  drawingIds: readonly string[],
  now?: UpdateUserDrawingOptions['now'],
): UpdateUserDrawingOptions {
  const options: UpdateUserDrawingOptions = {};
  if (drawingIds.length === 1) options.drawingId = drawingIds[0];
  else options.drawingIds = drawingIds;
  if (action.includeLocked !== undefined) options.includeLocked = action.includeLocked;
  if (now) options.now = now;
  return options;
}

function getObjectTreeZOrderAction(action: UserDrawingObjectTreeMutationAction['type']): UserDrawingZOrderAction | null {
  switch (action) {
    case 'bringForward':
    case 'sendBackward':
    case 'bringToFront':
    case 'sendToBack':
      return action;
    default:
      return null;
  }
}

function resolveUserDrawingObjectTreeRangeSelection(
  state: UserDrawingState,
  action: Extract<UserDrawingObjectTreeSelectionAction, { type: 'selectRange' }>,
): readonly string[] {
  const rows = resolveUserDrawingObjectTreeModel(state, { order: action.order }).rows;
  const anchorIndex = rows.findIndex((row) => row.drawingId === action.anchorDrawingId);
  const targetIndex = rows.findIndex((row) => row.drawingId === action.targetDrawingId);
  if (anchorIndex < 0 || targetIndex < 0) return [];

  const start = Math.min(anchorIndex, targetIndex);
  const end = Math.max(anchorIndex, targetIndex);
  return rows.slice(start, end + 1).map((row) => row.drawingId);
}

export function resolveUserDrawingObjectTreeActionCommands(
  state: UserDrawingState,
  action: UserDrawingObjectTreeAction,
  options: UserDrawingObjectTreeCommandOptions = {},
): readonly UserDrawingCommand[] {
  if (action.type === 'select') {
    const selectedIds = action.additive
      ? [...new Set([...getUserDrawingSelectionIds(state.selection), action.drawingId])]
      : [action.drawingId];
    return getObjectTreeSelectionCommands(state, selectedIds);
  }

  if (action.type === 'selectRange') {
    return getObjectTreeSelectionCommands(state, resolveUserDrawingObjectTreeRangeSelection(state, action));
  }

  if (action.type === 'rename') {
    const commandOptions: UpdateUserDrawingOptions = {};
    if (action.includeLocked !== undefined) commandOptions.includeLocked = action.includeLocked;
    if (options.now) commandOptions.now = options.now;
    return [
      {
        type: 'setName',
        drawingId: action.drawingId,
        name: action.name,
        options: commandOptions,
        meta: { source: 'objectTree', affectedIds: [action.drawingId] },
      },
    ];
  }

  const drawingIds = getObjectTreeActionDrawingIds(state, action.drawingIds);
  if (drawingIds.length === 0) return [];

  const updateOptions = getObjectTreeUpdateOptions(action, drawingIds, options.now);
  const meta = { source: 'objectTree' as const, affectedIds: drawingIds };
  const zOrderAction = getObjectTreeZOrderAction(action.type);

  if (zOrderAction) {
    return [{ type: 'reorder', action: zOrderAction, options: updateOptions, meta }];
  }

  switch (action.type) {
    case 'delete':
      return [{ type: 'delete', options: updateOptions, meta }];
    case 'duplicate':
      return [{ type: 'duplicate', options: { ...updateOptions, createId: action.createId }, meta }];
    case 'hide':
    case 'show':
      return [{ type: 'setVisibility', visible: action.type === 'show', options: updateOptions, meta }];
    case 'lock':
    case 'unlock':
      return [{ type: 'setLocked', locked: action.type === 'lock', options: updateOptions, meta }];
    default:
      return [];
  }
}

export function resolveUserDrawingObjectTreeDispatchActionCommands(
  state: UserDrawingState,
  action: UserDrawingObjectTreeDispatchAction,
  options: UserDrawingObjectTreeDispatchCommandOptions,
): readonly UserDrawingCommand[] {
  const resolvedAction: UserDrawingObjectTreeAction =
    action.type === 'duplicate' ? { ...action, createId: action.createId ?? options.createId } : action;
  return resolveUserDrawingObjectTreeActionCommands(state, resolvedAction, options);
}
