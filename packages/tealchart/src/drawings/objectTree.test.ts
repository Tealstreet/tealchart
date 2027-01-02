import { afterEach, describe, expect, it } from 'vitest';

import { reduceUserDrawingCommand } from './commands';
import { createUserDrawingCommandHistory, dispatchUserDrawingCommandWithHistory, undoUserDrawingCommand } from './history';
import { createUserDrawingState } from './input';
import {
  resolveUserDrawingObjectTreeActionCommands,
  resolveUserDrawingObjectTreeDispatchActionCommands,
  resolveUserDrawingObjectTreeDrawingDispatchAction,
  resolveUserDrawingObjectTreeModel,
  resolveUserDrawingObjectTreeRowDispatchAction,
  resolveUserDrawingObjectTreeSelectionDispatchAction,
  USER_DRAWING_OBJECT_TREE_BUILT_IN_ROW_ACTIONS,
  USER_DRAWING_OBJECT_TREE_RENDERED_ROW_ACTIONS,
} from './objectTree';
import { deserializeUserDrawingStateFromLayout, serializeUserDrawingStateForLayout } from './serialization';
import { clearChartStoreCache } from '../state/chartState';
import type { UserDrawing, UserDrawingStyle } from './types';

const style: UserDrawingStyle = {
  lineColor: '#fff',
  lineWidth: 1,
  lineStyle: 'solid',
};

const anchorA = { time: 1_000, price: 100 };
const anchorB = { time: 2_000, price: 110 };

function createTrendLine(overrides: Partial<Extract<UserDrawing, { kind: 'trendLine' }>> = {}): UserDrawing {
  return {
    id: 'trend',
    kind: 'trendLine',
    paneId: 'main',
    visible: true,
    locked: false,
    createdAt: 1,
    updatedAt: 1,
    style,
    points: [anchorA, anchorB],
    extend: 'none',
    ...overrides,
  };
}

function createRectangle(overrides: Partial<Extract<UserDrawing, { kind: 'rectangle' }>> = {}): UserDrawing {
  return {
    id: 'rect',
    kind: 'rectangle',
    paneId: 'main',
    visible: true,
    locked: false,
    createdAt: 1,
    updatedAt: 1,
    style,
    points: [anchorA, anchorB],
    ...overrides,
  };
}

function createHorizontalLine(overrides: Partial<Extract<UserDrawing, { kind: 'horizontalLine' }>> = {}): UserDrawing {
  return {
    id: 'hline',
    kind: 'horizontalLine',
    paneId: 'volume',
    visible: true,
    locked: false,
    createdAt: 1,
    updatedAt: 1,
    style,
    price: 105,
    ...overrides,
  };
}

describe('user drawing object tree model', () => {
  afterEach(() => {
    clearChartStoreCache();
  });

  it('resolves committed drawings in front-to-back order by default', () => {
    const state = createUserDrawingState({
      drawings: [createTrendLine(), createRectangle(), createHorizontalLine()],
    });

    const model = resolveUserDrawingObjectTreeModel(state);

    expect(model.drawingCount).toBe(3);
    expect(model.rows.map((row) => row.drawingId)).toEqual(['hline', 'rect', 'trend']);
    expect(model.rows.map((row) => row.zIndex)).toEqual([2, 1, 0]);
    expect(model.rows.map((row) => row.orderIndex)).toEqual([0, 1, 2]);
    expect(model.rows[0]).toMatchObject({
      id: 'hline',
      kind: 'horizontalLine',
      tool: 'horizontalLine',
      label: 'Horizontal line',
      defaultLabel: 'Horizontal line',
      customName: null,
      paneId: 'volume',
      visible: true,
      locked: false,
      selected: false,
      editable: true,
    });
    expect(model.rows[0]?.actions?.map((action) => [action.type, action.enabled])).toEqual([
      ['rename', true],
      ['duplicate', true],
      ['delete', true],
      ['hide', true],
      ['lock', true],
      ['bringForward', false],
      ['sendBackward', true],
      ['bringToFront', false],
      ['sendToBack', true],
    ]);
    expect(model.rows.map((row) => row.groupIds)).toEqual([['pane:volume'], ['pane:main'], ['pane:main']]);
    expect(model.groups).toEqual([
      {
        id: 'pane:main',
        label: 'Main chart',
        paneId: 'main',
        rowIds: ['rect', 'trend'],
        drawingIds: ['rect', 'trend'],
        orderIndex: 0,
        drawingCount: 2,
      },
      {
        id: 'pane:volume',
        label: 'Indicator pane 1',
        paneId: 'volume',
        rowIds: ['hline'],
        drawingIds: ['hline'],
        orderIndex: 1,
        drawingCount: 1,
      },
    ]);
  });

  it('numbers indicator panes as the chart shows them, also past one without drawings', () => {
    const on = (id: string, paneId: string) => ({ ...createHorizontalLine(), id, paneId });
    const state = createUserDrawingState({
      drawings: [on('gone', 'pane:a'), on('low', 'pane:b'), on('high', 'pane:z'), on('price', 'main')],
    });
    const model = resolveUserDrawingObjectTreeModel(state, { paneIds: ['pane:y', 'pane:z', 'pane:b'] });
    expect(model.groups?.map(({ label, drawingIds }) => [label, drawingIds])).toEqual([
      ['Main chart', ['price']],
      ['Indicator pane 2', ['high']],
      ['Indicator pane 3', ['low']],
      ['Closed pane', ['gone']],
    ]);
  });

  it('can resolve drawings in back-to-front order', () => {
    const state = createUserDrawingState({
      drawings: [createTrendLine(), createRectangle(), createHorizontalLine()],
    });

    const model = resolveUserDrawingObjectTreeModel(state, { order: 'backToFront' });

    expect(model.rows.map((row) => row.drawingId)).toEqual(['trend', 'rect', 'hline']);
    expect(model.rows.map((row) => row.zIndex)).toEqual([0, 1, 2]);
    expect(model.groups?.map((group) => [group.id, group.rowIds])).toEqual([
      ['pane:main', ['trend', 'rect']],
      ['pane:volume', ['hline']],
    ]);
  });

  it('includes selection, visibility, lock, and editability metadata', () => {
    const state = createUserDrawingState({
      drawings: [
        createTrendLine({ id: 'trend', visible: false }),
        createRectangle({ id: 'rect', locked: true }),
        createHorizontalLine({ id: 'hline' }),
      ],
      selection: { drawingId: 'trend', drawingIds: ['trend', 'rect'] },
    });

    const model = resolveUserDrawingObjectTreeModel(state);

    expect(model.selectedIds).toEqual(['trend', 'rect']);
    expect(model.rows.map((row) => [row.drawingId, row.selected, row.visible, row.locked, row.editable])).toEqual([
      ['hline', false, true, false, true],
      ['rect', true, true, true, false],
      ['trend', true, false, false, true],
    ]);
    expect(model.rows.find((row) => row.drawingId === 'trend')?.actions?.map((action) => [action.type, action.enabled])).toEqual([
      ['rename', true],
      ['duplicate', true],
      ['delete', true],
      ['show', true],
      ['lock', true],
      ['bringForward', true],
      ['sendBackward', false],
      ['bringToFront', true],
      ['sendToBack', false],
    ]);
    expect(model.rows.find((row) => row.drawingId === 'rect')?.actions?.map((action) => [action.type, action.enabled])).toEqual([
      ['rename', false],
      ['duplicate', false],
      ['delete', false],
      ['hide', true],
      ['unlock', true],
      ['bringForward', false],
      ['sendBackward', false],
      ['bringToFront', false],
      ['sendToBack', false],
    ]);
    expect(model.selectionActions?.map((action) => [action.type, action.enabled, action.selectedCount])).toEqual([
      ['duplicate', true, 2],
      ['delete', true, 2],
      ['hide', true, 2],
      ['show', true, 2],
      ['lock', true, 2],
      ['unlock', true, 2],
      ['bringForward', true, 2],
      ['sendBackward', false, 2],
      ['bringToFront', true, 2],
      ['sendToBack', false, 2],
    ]);
    expect(resolveUserDrawingObjectTreeSelectionDispatchAction(model, 'show')).toEqual({
      type: 'show',
      drawingIds: ['trend', 'rect'],
      includeLocked: true,
    });
    expect(resolveUserDrawingObjectTreeSelectionDispatchAction(model, 'unlock')).toEqual({
      type: 'unlock',
      drawingIds: ['trend', 'rect'],
      includeLocked: true,
    });
    // Visibility is lock-independent, so hiding a selection that includes a
    // locked drawing is allowed and forces includeLocked on the dispatch.
    expect(resolveUserDrawingObjectTreeSelectionDispatchAction(model, 'hide')).toEqual({
      type: 'hide',
      drawingIds: ['trend', 'rect'],
      includeLocked: true,
    });
  });

  it('resolves row action descriptors to app-dispatchable object-tree actions', () => {
    const state = createUserDrawingState({
      drawings: [
        createTrendLine({ id: 'trend', visible: false }),
        createRectangle({ id: 'rect', locked: true }),
        createHorizontalLine({ id: 'hline' }),
      ],
    });
    const model = resolveUserDrawingObjectTreeModel(state);
    const hiddenTrend = model.rows.find((row) => row.drawingId === 'trend')!;
    const lockedRect = model.rows.find((row) => row.drawingId === 'rect')!;
    const frontHline = model.rows.find((row) => row.drawingId === 'hline')!;

    expect(resolveUserDrawingObjectTreeRowDispatchAction(hiddenTrend, 'show')).toEqual({
      type: 'show',
      drawingIds: ['trend'],
      includeLocked: true,
    });
    expect(resolveUserDrawingObjectTreeRowDispatchAction(hiddenTrend, 'rename', { name: 'Support' })).toEqual({
      type: 'rename',
      drawingId: 'trend',
      name: 'Support',
      includeLocked: undefined,
    });
    expect(resolveUserDrawingObjectTreeRowDispatchAction(hiddenTrend, 'rename')).toBeNull();
    expect(resolveUserDrawingObjectTreeRowDispatchAction(lockedRect, 'unlock')).toEqual({
      type: 'unlock',
      drawingIds: ['rect'],
      includeLocked: true,
    });
    expect(resolveUserDrawingObjectTreeRowDispatchAction(lockedRect, 'delete')).toBeNull();
    expect(resolveUserDrawingObjectTreeRowDispatchAction(frontHline, 'bringToFront')).toBeNull();
    expect(resolveUserDrawingObjectTreeRowDispatchAction(frontHline, 'sendToBack', { includeLocked: true })).toEqual({
      type: 'sendToBack',
      drawingIds: ['hline'],
      includeLocked: true,
    });
  });

  it('keeps the Epic C object-tree checklist in the shared row and selection model', () => {
    const state = createUserDrawingState({
      drawings: [
        createTrendLine({ id: 'trend', visible: false }),
        createRectangle({ id: 'rect', name: 'Range box' }),
        createHorizontalLine({ id: 'locked', locked: true }),
      ],
      selection: { drawingId: 'trend', drawingIds: ['trend', 'locked'] },
    });
    const model = resolveUserDrawingObjectTreeModel(state);
    const rowById = new Map(model.rows.map((row) => [row.drawingId, row]));
    const selectionActionByType = new Map(model.selectionActions?.map((action) => [action.type, action]) ?? []);

    expect(model.groups?.map((group) => [group.id, group.drawingCount])).toEqual([
      ['pane:main', 2],
      ['pane:volume', 1],
    ]);
    expect(rowById.get('rect')).toMatchObject({
      label: 'Range box',
      defaultLabel: 'Rectangle',
      customName: 'Range box',
      editable: true,
      selected: false,
    });
    expect(rowById.get('locked')).toMatchObject({
      editable: false,
      locked: true,
      selected: true,
    });
    expect(rowById.get('trend')?.actions?.map((action) => [action.type, action.enabled, action.destructive ?? false])).toEqual([
      ['rename', true, false],
      ['duplicate', true, false],
      ['delete', true, true],
      ['show', true, false],
      ['lock', true, false],
      ['bringForward', true, false],
      ['sendBackward', false, false],
      ['bringToFront', true, false],
      ['sendToBack', false, false],
    ]);
    expect(rowById.get('locked')?.actions?.map((action) => [action.type, action.enabled])).toEqual([
      ['rename', false],
      ['duplicate', false],
      ['delete', false],
      ['hide', true],
      ['unlock', true],
      ['bringForward', false],
      ['sendBackward', false],
      ['bringToFront', false],
      ['sendToBack', false],
    ]);
    expect(selectionActionByType.get('duplicate')).toMatchObject({ enabled: true, selectedCount: 2 });
    expect(selectionActionByType.get('delete')).toMatchObject({ enabled: true, selectedCount: 2, destructive: true });
    expect(selectionActionByType.get('unlock')).toMatchObject({ enabled: true, selectedCount: 2 });
    expect(resolveUserDrawingObjectTreeSelectionDispatchAction(model, 'unlock')).toEqual({
      type: 'unlock',
      drawingIds: ['trend', 'locked'],
      includeLocked: true,
    });
    expect(resolveUserDrawingObjectTreeRowDispatchAction(rowById.get('rect')!, 'rename', { name: 'Supply' })).toEqual({
      type: 'rename',
      drawingId: 'rect',
      name: 'Supply',
      includeLocked: undefined,
    });
    expect(resolveUserDrawingObjectTreeRowDispatchAction(rowById.get('locked')!, 'delete')).toBeNull();
  });

  it('routes row unlock actions through locked drawing command protection', () => {
    const state = createUserDrawingState({
      drawings: [createRectangle({ id: 'rect', locked: true })],
    });
    const lockedRect = resolveUserDrawingObjectTreeModel(state).rows.find((row) => row.drawingId === 'rect')!;
    const unlockAction = resolveUserDrawingObjectTreeRowDispatchAction(lockedRect, 'unlock');

    expect(unlockAction).toEqual({
      type: 'unlock',
      drawingIds: ['rect'],
      includeLocked: true,
    });

    const commands = resolveUserDrawingObjectTreeDispatchActionCommands(state, unlockAction!, {
      createId: () => 'unused',
      now: () => 51,
    });
    const next = reduceUserDrawingCommand(state, commands[0]!);

    expect(next.drawings[0]).toMatchObject({ id: 'rect', locked: false, updatedAt: 51 });
  });

  it('hides a locked drawing through the object-tree command path', () => {
    const state = createUserDrawingState({
      drawings: [createRectangle({ id: 'rect', locked: true })],
    });
    const lockedRect = resolveUserDrawingObjectTreeModel(state).rows.find((row) => row.drawingId === 'rect')!;
    const hideAction = resolveUserDrawingObjectTreeRowDispatchAction(lockedRect, 'hide');

    expect(hideAction).toEqual({ type: 'hide', drawingIds: ['rect'], includeLocked: true });

    const commands = resolveUserDrawingObjectTreeDispatchActionCommands(state, hideAction!, {
      createId: () => 'unused',
      now: () => 71,
    });
    const next = reduceUserDrawingCommand(state, commands[0]!);

    // Lock freezes geometry/style but visibility is independent: the locked
    // drawing is hidden and stays locked.
    expect(next.drawings[0]).toMatchObject({ id: 'rect', locked: true, visible: false, updatedAt: 71 });
  });

  it('routes selected bulk actions through app-dispatchable object-tree commands', () => {
    const state = createUserDrawingState({
      drawings: [
        createTrendLine({ id: 'trend', visible: false }),
        createRectangle({ id: 'rect', locked: true }),
      ],
      selection: { drawingId: 'trend', drawingIds: ['trend', 'rect'] },
    });
    const unlockAction = resolveUserDrawingObjectTreeSelectionDispatchAction(resolveUserDrawingObjectTreeModel(state), 'unlock');

    const commands = resolveUserDrawingObjectTreeDispatchActionCommands(state, unlockAction!, {
      createId: () => 'unused',
      now: () => 52,
    });
    const next = reduceUserDrawingCommand(state, commands[0]!);

    expect(next.drawings).toEqual([
      expect.objectContaining({ id: 'trend', locked: false }),
      expect.objectContaining({ id: 'rect', locked: false, updatedAt: 52 }),
    ]);
  });

  it('uses optional drawing names as row labels', () => {
    const state = createUserDrawingState({
      drawings: [createTrendLine({ id: 'trend', name: 'Support break' })],
    });

    expect(resolveUserDrawingObjectTreeModel(state).rows[0]).toMatchObject({
      drawingId: 'trend',
      label: 'Support break',
      defaultLabel: 'Trend line',
      customName: 'Support break',
    });
  });

  it('resolves row selection and range selection commands', () => {
    const state = createUserDrawingState({
      drawings: [createTrendLine(), createRectangle(), createHorizontalLine()],
      selection: { drawingId: 'trend' },
    });

    expect(resolveUserDrawingObjectTreeActionCommands(state, { type: 'select', drawingId: 'rect', additive: true })).toEqual([
      { type: 'selectMany', drawingIds: ['trend', 'rect'], meta: { source: 'objectTree' } },
    ]);
    expect(
      resolveUserDrawingObjectTreeActionCommands(state, {
        type: 'selectRange',
        anchorDrawingId: 'hline',
        targetDrawingId: 'rect',
      }),
    ).toEqual([{ type: 'selectMany', drawingIds: ['hline', 'rect'], meta: { source: 'objectTree' } }]);
  });

  it('resolves row mutation actions to shared drawing commands', () => {
    const state = createUserDrawingState({
      drawings: [createTrendLine(), createRectangle(), createHorizontalLine()],
      selection: { drawingId: 'trend' },
    });

    expect(resolveUserDrawingObjectTreeActionCommands(state, { type: 'hide', drawingIds: ['rect'] })).toEqual([
      {
        type: 'setVisibility',
        visible: false,
        options: { drawingId: 'rect' },
        meta: { source: 'objectTree', affectedIds: ['rect'] },
      },
    ]);
    expect(
      resolveUserDrawingObjectTreeActionCommands(
        state,
        { type: 'duplicate', drawingIds: ['trend', 'rect'], includeLocked: true, createId: () => 'copy' },
        { now: () => 10 },
      ),
    ).toEqual([
      {
        type: 'duplicate',
        options: { drawingIds: ['trend', 'rect'], includeLocked: true, now: expect.any(Function), createId: expect.any(Function) },
        meta: { source: 'objectTree', affectedIds: ['trend', 'rect'] },
      },
    ]);
    expect(resolveUserDrawingObjectTreeActionCommands(state, { type: 'sendToBack', drawingIds: ['rect'] })).toEqual([
      {
        type: 'reorder',
        action: 'sendToBack',
        options: { drawingId: 'rect' },
        meta: { source: 'objectTree', affectedIds: ['rect'] },
      },
    ]);
    expect(resolveUserDrawingObjectTreeActionCommands(state, { type: 'delete', drawingIds: [] })).toEqual([]);
  });

  it('resolves app-dispatchable duplicate actions with a default id factory', () => {
    const state = createUserDrawingState({
      drawings: [createTrendLine(), createRectangle()],
      selection: { drawingId: 'trend' },
    });

    const commands = resolveUserDrawingObjectTreeDispatchActionCommands(
      state,
      { type: 'duplicate', drawingIds: ['trend'] },
      { createId: () => 'copy', now: () => 30 },
    );

    expect(commands).toEqual([
      {
        type: 'duplicate',
        options: { drawingId: 'trend', now: expect.any(Function), createId: expect.any(Function) },
        meta: { source: 'objectTree', affectedIds: ['trend'] },
      },
    ]);

    const next = reduceUserDrawingCommand(state, commands[0]!);
    expect(next.drawings.map((drawing) => drawing.id)).toEqual(['trend', 'copy', 'rect']);
    expect(next.selection).toEqual({ drawingId: 'copy' });
  });

  it('preserves selection snapshots when object-tree mutations target multiple ids', () => {
    const state = createUserDrawingState({
      drawings: [createTrendLine(), createRectangle(), createHorizontalLine()],
      selection: { drawingId: 'hline' },
    });
    const [command] = resolveUserDrawingObjectTreeActionCommands(state, {
      type: 'hide',
      drawingIds: ['trend', 'rect'],
    });

    const dispatched = dispatchUserDrawingCommandWithHistory(state, createUserDrawingCommandHistory(), command!);
    expect(dispatched.state.selection).toEqual({ drawingId: 'hline' });
    expect(dispatched.state.drawings.map((drawing) => [drawing.id, drawing.visible])).toEqual([
      ['trend', false],
      ['rect', false],
      ['hline', true],
    ]);

    const undone = undoUserDrawingCommand(dispatched.state, dispatched.history);
    expect(undone.state.selection).toEqual({ drawingId: 'hline' });
    expect(undone.state.drawings.map((drawing) => [drawing.id, drawing.visible])).toEqual([
      ['trend', true],
      ['rect', true],
      ['hline', true],
    ]);
  });

  it('updates object-tree z-order without rewriting drawing IDs or selection', () => {
    const state = createUserDrawingState({
      drawings: [createTrendLine(), createRectangle(), createHorizontalLine()],
      selection: { drawingId: 'rect' },
    });
    const command = resolveUserDrawingObjectTreeActionCommands(state, {
      type: 'bringToFront',
      drawingIds: ['trend'],
    })[0]!;

    const next = reduceUserDrawingCommand(state, command);

    expect(next.selection).toEqual({ drawingId: 'rect' });
    expect(next.drawings.map((drawing) => drawing.id)).toEqual(['rect', 'hline', 'trend']);
    expect(resolveUserDrawingObjectTreeModel(next).rows.map((row) => [row.drawingId, row.zIndex])).toEqual([
      ['trend', 2],
      ['hline', 1],
      ['rect', 0],
    ]);
  });

  it('renames drawings through shared commands and layout serialization', () => {
    const state = createUserDrawingState({
      drawings: [createTrendLine({ id: 'trend' })],
    });
    const command = resolveUserDrawingObjectTreeActionCommands(
      state,
      { type: 'rename', drawingId: 'trend', name: 'Breakout line' },
      { now: () => 20 },
    )[0]!;

    const renamed = reduceUserDrawingCommand(state, command);
    expect(renamed.drawings[0]).toMatchObject({ id: 'trend', name: 'Breakout line', updatedAt: 20 });

    const restored = deserializeUserDrawingStateFromLayout(serializeUserDrawingStateForLayout(renamed));
    expect(restored?.drawings[0]).toMatchObject({ id: 'trend', name: 'Breakout line' });

    const cleared = reduceUserDrawingCommand(renamed, { type: 'setName', drawingId: 'trend', name: '   ' });
    expect(cleared.drawings[0]?.name).toBeUndefined();
  });

  it('resolves drawing-id rename actions from the object-tree model', () => {
    const state = createUserDrawingState({
      drawings: [createTrendLine({ id: 'trend', name: 'Breakout line' }), createRectangle({ id: 'locked', locked: true })],
    });
    const model = resolveUserDrawingObjectTreeModel(state);

    expect(resolveUserDrawingObjectTreeDrawingDispatchAction(model, 'trend', 'rename', { name: ' Support ' })).toEqual({
      type: 'rename',
      drawingId: 'trend',
      name: ' Support ',
      includeLocked: undefined,
    });
    expect(resolveUserDrawingObjectTreeDrawingDispatchAction(model, 'trend', 'rename', { name: null })).toEqual({
      type: 'rename',
      drawingId: 'trend',
      name: null,
      includeLocked: undefined,
    });
    expect(resolveUserDrawingObjectTreeDrawingDispatchAction(model, 'trend', 'rename')).toBeNull();
    expect(resolveUserDrawingObjectTreeDrawingDispatchAction(model, 'locked', 'rename', { name: 'Locked' })).toBeNull();
    expect(resolveUserDrawingObjectTreeDrawingDispatchAction(model, 'missing', 'rename', { name: 'Missing' })).toBeNull();
  });

  it('keeps direct row actions separate from built-in rename workflow actions', () => {
    expect(USER_DRAWING_OBJECT_TREE_RENDERED_ROW_ACTIONS).not.toContain('rename');
    expect(USER_DRAWING_OBJECT_TREE_BUILT_IN_ROW_ACTIONS[0]).toBe('rename');
    expect(USER_DRAWING_OBJECT_TREE_BUILT_IN_ROW_ACTIONS.slice(1)).toEqual(USER_DRAWING_OBJECT_TREE_RENDERED_ROW_ACTIONS);
  });

  it('returns stable empty metadata for an empty drawing state', () => {
    const model = resolveUserDrawingObjectTreeModel(createUserDrawingState());

    expect(model).toEqual({
      rows: [],
      groups: [],
      selectionActions: expect.arrayContaining([
        expect.objectContaining({ type: 'duplicate', enabled: false, selectedCount: 0 }),
        expect.objectContaining({ type: 'delete', enabled: false, selectedCount: 0 }),
        expect.objectContaining({ type: 'unlock', enabled: false, selectedCount: 0 }),
      ]),
      selectedIds: [],
      drawingCount: 0,
    });
    expect(model.selectionActions).toHaveLength(10);
  });
});
