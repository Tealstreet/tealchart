import type { SharedIndicatorChart, SharedSessionOptions } from '../../collab/SharedDrawingSession';
import type { IndicatorInstance } from '../../state/chartState';
import type {
  DrawingCoordinateSpace,
  DrawingScreenPoint,
  UserDrawing,
  UserDrawingAnchor,
  UserDrawingCommand,
  UserDrawingCommandAvailability,
  UserDrawingCommandDispatchResult,
  UserDrawingCommandEventListener,
  UserDrawingCommandMetadata,
  UserDrawingDraft,
  UserDrawingEditDrag,
  UserDrawingInputPoint,
  UserDrawingMeasure,
  UserDrawingObjectTreeDispatchAction,
  UserDrawingPanePosition,
  UserDrawingRecentToolByCategory,
  UserDrawingSelectedActionSurfaceCommand,
  UserDrawingSelection,
  UserDrawingSelectionAtPointResult,
  UserDrawingState,
  UserDrawingStyle,
  UserDrawingTextEdit,
  UserDrawingTool,
  UserDrawingZOrderAction,
} from '../../drawings';

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';

import {
  canRedoUserDrawingCommand,
  canUndoUserDrawingCommand,
  createUserDrawingClipboard,
  createUserDrawingCommandEvent,
  createUserDrawingCommandHistory,
  createUserDrawingHistoryCommandEvent,
  createUserDrawingReplaceStateCommandEvent,
  createUserDrawingState,
  dispatchUserDrawingCommandWithHistory,
  getSelectedUserDrawing,
  getUserDrawingSelectionIds,
  getUserDrawingToolCategoryDescriptorForTool,
  hitTestUserDrawings,
  isUserDrawingLayoutStateEqual,
  redoUserDrawingCommand,
  resolveUserDrawingDraft,
  resolveUserDrawingObjectTreeDispatchActionCommands,
  undoUserDrawingCommand,
} from '../../drawings';
import { SharedDrawingSession } from '../../collab/SharedDrawingSession';
import { replaceShownDrawings } from '../../drawings/shownDrawings';
import { createUserDrawingId } from '../../drawings/drawingId';
import { USER_DRAWING_FINGER_REACH } from '../../drawings/hitTesting';
import { clearUserDrawingInput, isUserDrawingCommandAllowedInViewOnly } from '../../drawings/viewOnly';

const EMPTY_NATIVE_USER_DRAWING_AFFECTED_IDS: readonly string[] = [];

/** What a native select-tool tap hits: both whether drawings claim it and what it selects. */
export const NATIVE_USER_DRAWING_SELECTION_HIT_TEST = { ...USER_DRAWING_FINGER_REACH, labelHeight: 20 };
export const NATIVE_USER_DRAWING_EDIT_DRAG_HIT_TEST = {
  handleTolerance: 16,
  labelHeight: 20,
  tolerance: 14,
};

interface NativeUserDrawingEditDragSession {
  drag: UserDrawingEditDrag;
  transactionKey: string;
}

export interface NativeUserDrawingRuntimeInput {
  initialUserDrawingState?: UserDrawingState | null;
  onUserDrawingCommand?: UserDrawingCommandEventListener;
  /** Host opens the object tree panel; the runtime owns no chrome of its own. */
  onUserDrawingObjectTreeOpen?: () => void;
  onUserDrawingStateChange?: (state: UserDrawingState) => void;
  /** The market on the chart, which a shared session must match. */
  market?: string;
  /** The user's own drawings changed in a shared session, where edits of the room's are not theirs to save. */
  onOwnUserDrawingsChange?: () => void;
  /** Drawings are shown but take no input, and every command that would change one is refused. */
  onViewOnlyChange?: (viewOnly: boolean) => void;
  /** The chart's indicators, for a shared session that shares them too. */
  sharedIndicators?: SharedIndicatorChart;
  /** The user's own indicators, which a layout keeps while the chart shows a room's. Null when it does not. */
  onOwnIndicators?: (indicators: readonly IndicatorInstance[] | null) => void;
}

export interface NativeUserDrawingRuntime {
  beginNativeUserDrawingEditDragAtPoint: (
    point: DrawingScreenPoint,
    spacesByPaneId: ReadonlyMap<string, DrawingCoordinateSpace>,
  ) => boolean;
  canBeginNativeUserDrawingEditDragAtPoint: (
    point: DrawingScreenPoint,
    spacesByPaneId: ReadonlyMap<string, DrawingCoordinateSpace>,
  ) => boolean;
  dispatchNativeUserDrawingCommand: (command: UserDrawingCommand) => boolean;
  dispatchNativeUserDrawingObjectTreeAction: (action: UserDrawingObjectTreeDispatchAction) => boolean;
  dispatchNativeUserDrawingSelectedAction: (command: UserDrawingSelectedActionSurfaceCommand) => boolean;
  endNativeUserDrawingEditDrag: () => void;
  /** What the chart shows right now, also before the render that brings it. */
  getNativeUserDrawingState: () => UserDrawingState;
  handleNativeUserDrawingInput: (point: UserDrawingInputPoint) => boolean;
  redoNativeUserDrawingCommand: () => boolean;
  /** A layout's own drawings. In a shared session they wait behind the room's. */
  replaceNativeUserDrawingState: (nextState?: UserDrawingState | null) => boolean;
  /** The host's edit of what the chart shows: saved like the user's own, and shared in a session. */
  setNativeUserDrawingStateFromHost: (nextState: UserDrawingState) => boolean;
  selectNativeUserDrawingAtPoint: (
    point: DrawingScreenPoint,
    spacesByPaneId: ReadonlyMap<string, DrawingCoordinateSpace>,
  ) => UserDrawingSelectionAtPointResult;
  selectNativeUserDrawingTool: (tool: UserDrawingTool) => boolean;
  undoNativeUserDrawingCommand: () => boolean;
  updateNativeUserDrawingEditDrag: (point: DrawingScreenPoint) => boolean;
  userDrawingCommandAvailability: UserDrawingCommandAvailability;
  /** What others in a shared session are still drawing. */
  othersUserDrawingDrafts: readonly UserDrawing[];
  startNativeSharedSession: (options: SharedSessionOptions) => SharedDrawingSession;
  /** What a layout keeps: in a shared session the user's own drawings, never the room's. */
  ownUserDrawingState: UserDrawingState;
  /** True between an edit drag starting and ending, for chrome that must stand down. */
  userDrawingEditDragActive: boolean;
  userDrawingRecentToolsByCategory: UserDrawingRecentToolByCategory;
  userDrawingState: UserDrawingState;
}

export interface NativeUserDrawingExternalStateResolution {
  changed: boolean;
  layoutChanged: boolean;
  state: UserDrawingState;
}

function isNativeUserDrawingRuntimeStateEqual(previousState: UserDrawingState, nextState: UserDrawingState): boolean {
  if (Object.is(previousState, nextState)) return true;
  return (
    !isNativeUserDrawingTransientStateChanged(previousState, nextState) &&
    isUserDrawingLayoutStateEqual(previousState, nextState)
  );
}

function isNativeUserDrawingTransientStateChanged(
  previousState: UserDrawingState,
  nextState: UserDrawingState,
): boolean {
  return (
    previousState.activeTool !== nextState.activeTool ||
    (previousState.measureMode ?? 'off') !== (nextState.measureMode ?? 'off') ||
    !areNativeUserDrawingMeasuresEqual(previousState.measure ?? null, nextState.measure ?? null) ||
    !areNativeUserDrawingSelectionsEqual(previousState.selection, nextState.selection) ||
    !areNativeUserDrawingDraftsEqual(previousState.draft, nextState.draft) ||
    !areNativeUserDrawingTextEditsEqual(previousState.textEdit, nextState.textEdit)
  );
}

function areNativeUserDrawingSelectionsEqual(
  previousSelection: UserDrawingSelection | null,
  nextSelection: UserDrawingSelection | null,
): boolean {
  if (Object.is(previousSelection, nextSelection)) return true;
  if (!previousSelection || !nextSelection) return false;
  return (
    previousSelection.drawingId === nextSelection.drawingId &&
    previousSelection.handle === nextSelection.handle &&
    previousSelection.pointIndex === nextSelection.pointIndex &&
    areNativeReadonlyArraysEqual(previousSelection.drawingIds ?? [], nextSelection.drawingIds ?? [], Object.is)
  );
}

function areNativeUserDrawingDraftsEqual(
  previousDraft: UserDrawingDraft | null,
  nextDraft: UserDrawingDraft | null,
): boolean {
  if (Object.is(previousDraft, nextDraft)) return true;
  if (!previousDraft || !nextDraft) return false;
  return (
    previousDraft.tool === nextDraft.tool &&
    previousDraft.paneId === nextDraft.paneId &&
    previousDraft.startedAt === nextDraft.startedAt &&
    previousDraft.text === nextDraft.text &&
    areNativeUserDrawingAnchorsEqual(previousDraft.anchors, nextDraft.anchors) &&
    areNativeUserDrawingPanePositionsEqual(previousDraft.positions ?? [], nextDraft.positions ?? []) &&
    areNativeUserDrawingBarsPatternBarsEqual(previousDraft.barsPatternBars ?? [], nextDraft.barsPatternBars ?? []) &&
    areNativeUserDrawingStylesEqual(previousDraft.style, nextDraft.style)
  );
}

function areNativeUserDrawingMeasuresEqual(
  previousMeasure: UserDrawingMeasure | null,
  nextMeasure: UserDrawingMeasure | null,
): boolean {
  if (Object.is(previousMeasure, nextMeasure)) return true;
  if (!previousMeasure || !nextMeasure) return false;
  return (
    previousMeasure.paneId === nextMeasure.paneId &&
    previousMeasure.startedAt === nextMeasure.startedAt &&
    areNativeUserDrawingAnchorsEqual(previousMeasure.anchors, nextMeasure.anchors) &&
    areNativeUserDrawingStylesEqual(previousMeasure.style, nextMeasure.style)
  );
}

function areNativeUserDrawingTextEditsEqual(
  previousTextEdit: UserDrawingTextEdit | null,
  nextTextEdit: UserDrawingTextEdit | null,
): boolean {
  if (Object.is(previousTextEdit, nextTextEdit)) return true;
  if (!previousTextEdit || !nextTextEdit) return false;
  return (
    previousTextEdit.drawingId === nextTextEdit.drawingId &&
    previousTextEdit.value === nextTextEdit.value &&
    previousTextEdit.originalValue === nextTextEdit.originalValue &&
    previousTextEdit.startedAt === nextTextEdit.startedAt
  );
}

function areNativeUserDrawingAnchorsEqual(
  previousAnchors: readonly UserDrawingAnchor[],
  nextAnchors: readonly UserDrawingAnchor[],
): boolean {
  return areNativeReadonlyArraysEqual(
    previousAnchors,
    nextAnchors,
    (previousAnchor, nextAnchor) =>
      Object.is(previousAnchor, nextAnchor) ||
      (previousAnchor.time === nextAnchor.time &&
        previousAnchor.price === nextAnchor.price &&
        previousAnchor.pressure === nextAnchor.pressure),
  );
}

function areNativeUserDrawingPanePositionsEqual(
  previousPositions: readonly UserDrawingPanePosition[],
  nextPositions: readonly UserDrawingPanePosition[],
): boolean {
  return areNativeReadonlyArraysEqual(
    previousPositions,
    nextPositions,
    (previousPosition, nextPosition) =>
      Object.is(previousPosition, nextPosition) ||
      (previousPosition.x === nextPosition.x && previousPosition.y === nextPosition.y),
  );
}

function areNativeUserDrawingBarsPatternBarsEqual(
  previousBars: NonNullable<UserDrawingDraft['barsPatternBars']>,
  nextBars: NonNullable<UserDrawingDraft['barsPatternBars']>,
): boolean {
  return areNativeReadonlyArraysEqual(
    previousBars,
    nextBars,
    (previousBar, nextBar) =>
      Object.is(previousBar, nextBar) ||
      (previousBar.time === nextBar.time &&
        previousBar.open === nextBar.open &&
        previousBar.high === nextBar.high &&
        previousBar.low === nextBar.low &&
        previousBar.close === nextBar.close),
  );
}

function areNativeUserDrawingStylesEqual(previousStyle: UserDrawingStyle, nextStyle: UserDrawingStyle): boolean {
  if (Object.is(previousStyle, nextStyle)) return true;
  const previousKeys = getNativeUserDrawingDefinedStyleKeys(previousStyle);
  const nextKeys = getNativeUserDrawingDefinedStyleKeys(nextStyle);
  if (previousKeys.length !== nextKeys.length) return false;
  return previousKeys.every((key) => Object.is(previousStyle[key], nextStyle[key]));
}

function getNativeUserDrawingDefinedStyleKeys(style: UserDrawingStyle): (keyof UserDrawingStyle)[] {
  return Object.keys(style).filter(
    (key) => style[key as keyof UserDrawingStyle] !== undefined,
  ) as (keyof UserDrawingStyle)[];
}

function areNativeReadonlyArraysEqual<T>(
  previousItems: readonly T[],
  nextItems: readonly T[],
  compare: (previousItem: T, nextItem: T) => boolean,
): boolean {
  if (Object.is(previousItems, nextItems)) return true;
  if (previousItems.length !== nextItems.length) return false;
  return previousItems.every((previousItem, index) => compare(previousItem, nextItems[index]!));
}

function isUserDrawingZOrderAction(action: string): action is UserDrawingZOrderAction {
  return action === 'bringForward' || action === 'sendBackward' || action === 'bringToFront' || action === 'sendToBack';
}

function didUserDrawingHistoryAvailabilityChange(
  previousHistory: ReturnType<typeof createUserDrawingCommandHistory>,
  nextHistory: ReturnType<typeof createUserDrawingCommandHistory>,
): boolean {
  return (
    canUndoUserDrawingCommand(previousHistory) !== canUndoUserDrawingCommand(nextHistory) ||
    canRedoUserDrawingCommand(previousHistory) !== canRedoUserDrawingCommand(nextHistory)
  );
}

export function createNativeUserDrawingNoAffectedToolbarCommandMetadata(): UserDrawingCommandMetadata {
  return { source: 'toolbar', affectedIds: EMPTY_NATIVE_USER_DRAWING_AFFECTED_IDS };
}

export function createNativeUserDrawingSelectedToolbarCommandMetadata(
  state: UserDrawingState,
): UserDrawingCommandMetadata {
  const affectedIds = getUserDrawingSelectionIds(state.selection);
  return {
    source: 'toolbar',
    affectedIds: affectedIds.length > 0 ? affectedIds : EMPTY_NATIVE_USER_DRAWING_AFFECTED_IDS,
  };
}

export function canBeginNativeUserDrawingEditDragAtPointFromState(
  state: UserDrawingState,
  point: DrawingScreenPoint,
  spacesByPaneId: ReadonlyMap<string, DrawingCoordinateSpace>,
): boolean {
  const selectedIds = new Set(getUserDrawingSelectionIds(state.selection));
  if (selectedIds.size === 0) return false;

  const hit = hitTestUserDrawings(state.drawings, point, spacesByPaneId, NATIVE_USER_DRAWING_EDIT_DRAG_HIT_TEST);
  return Boolean(hit && selectedIds.has(hit.drawing.id) && !hit.drawing.locked);
}

export function createNativeUserDrawingDuplicateSelectedToolbarCommand(
  state: UserDrawingState,
  createId: () => string,
  now: () => number,
): UserDrawingCommand {
  const affectedIds = [...getUserDrawingSelectionIds(state.selection)];
  return {
    type: 'duplicate',
    options: {
      createId: () => {
        const drawingId = createId();
        affectedIds.push(drawingId);
        return drawingId;
      },
      now,
    },
    meta: { source: 'toolbar', affectedIds },
  };
}

export function resolveNativeUserDrawingExternalState(
  previousState: UserDrawingState,
  externalState?: UserDrawingState | null,
): NativeUserDrawingExternalStateResolution {
  const nextState = createUserDrawingState(externalState ?? undefined);
  const changed = !isNativeUserDrawingRuntimeStateEqual(previousState, nextState);
  return {
    changed,
    layoutChanged: !isUserDrawingLayoutStateEqual(previousState, nextState),
    state: changed ? nextState : previousState,
  };
}

export function useNativeUserDrawingRuntime({
  initialUserDrawingState,
  onUserDrawingCommand,
  onUserDrawingObjectTreeOpen,
  onUserDrawingStateChange,
  market = '',
  onOwnUserDrawingsChange,
  onOwnIndicators,
  sharedIndicators,
  onViewOnlyChange,
}: NativeUserDrawingRuntimeInput): NativeUserDrawingRuntime {
  const [userDrawingState, setUserDrawingState] = useState(() =>
    createUserDrawingState(initialUserDrawingState ?? undefined),
  );
  const [userDrawingRecentToolsByCategory, setUserDrawingRecentToolsByCategory] =
    useState<UserDrawingRecentToolByCategory>({});
  const [historyRevision, bumpHistoryRevision] = useReducer((revision: number) => revision + 1, 0);
  const stateRef = useRef(userDrawingState);
  const historyRef = useRef(createUserDrawingCommandHistory());
  const clipboardRef = useRef<ReturnType<typeof createUserDrawingClipboard> | null>(null);
  const editDragRef = useRef<NativeUserDrawingEditDragSession | null>(null);
  const editDragSequenceRef = useRef(0);
  const lastInitialUserDrawingStateRef = useRef(initialUserDrawingState);
  const onCommandRef = useRef(onUserDrawingCommand);
  const onStateChangeRef = useRef(onUserDrawingStateChange);
  const onOwnDrawingsChangeRef = useRef(onOwnUserDrawingsChange);
  const sharedSessionRef = useRef<SharedDrawingSession | null>(null);
  const [othersUserDrawingDrafts, setOthersUserDrawingDrafts] = useState<readonly UserDrawing[]>([]);
  const onViewOnlyChangeRef = useRef(onViewOnlyChange);
  /** The session's own drawings while it shows the room's; null otherwise. */
  const [ownDrawings, setOwnDrawings] = useState<UserDrawingState['drawings'] | null>(null);
  const marketRef = useRef(market);
  const sharedIndicatorsRef = useRef(sharedIndicators);
  sharedIndicatorsRef.current = sharedIndicators;
  const onOwnIndicatorsRef = useRef(onOwnIndicators);
  onOwnIndicatorsRef.current = onOwnIndicators;

  useEffect(() => {
    onCommandRef.current = onUserDrawingCommand;
  }, [onUserDrawingCommand]);

  useEffect(() => {
    onStateChangeRef.current = onUserDrawingStateChange;
  }, [onUserDrawingStateChange]);

  useEffect(() => {
    onOwnDrawingsChangeRef.current = onOwnUserDrawingsChange;
  }, [onOwnUserDrawingsChange]);

  useEffect(() => {
    onViewOnlyChangeRef.current = onViewOnlyChange;
  }, [onViewOnlyChange]);

  useEffect(() => {
    marketRef.current = market;
    sharedSessionRef.current?.handleMarketChange(market);
  }, [market]);

  useEffect(() => () => sharedSessionRef.current?.leave(), []);

  useEffect(() => {
    if (Object.is(lastInitialUserDrawingStateRef.current, initialUserDrawingState)) return;
    lastInitialUserDrawingStateRef.current = initialUserDrawingState;
    // In a shared session a host that hands back what it was told could be a change behind the room.
    if (sharedSessionRef.current?.isActive) return;
    const previousState = stateRef.current;
    const result = resolveNativeUserDrawingExternalState(previousState, initialUserDrawingState);
    if (!result.changed) return;

    const previousHistory = historyRef.current;
    const nextHistory = result.layoutChanged
      ? createUserDrawingCommandHistory({ capacity: previousHistory.capacity })
      : previousHistory;
    historyRef.current = nextHistory;
    stateRef.current = result.state;
    setUserDrawingState(result.state);

    if (result.layoutChanged) {
      const event = createUserDrawingReplaceStateCommandEvent(previousState, result.state, {
        type: 'replaceState',
        meta: { source: 'layout' },
      });
      if (event) onCommandRef.current?.(event);
      if (didUserDrawingHistoryAvailabilityChange(previousHistory, nextHistory)) {
        bumpHistoryRevision();
      }
    }
  }, [initialUserDrawingState]);

  const setNativeUserDrawingState = useCallback((nextState: UserDrawingState) => {
    stateRef.current = nextState;
    setUserDrawingState(nextState);
    onStateChangeRef.current?.(nextState);
    sharedSessionRef.current?.handleChartChange();
  }, []);

  const dispatchNativeUserDrawingCommandResult = useCallback(
    (command: UserDrawingCommand): UserDrawingCommandDispatchResult => {
      const previousState = stateRef.current;
      const previousHistory = historyRef.current;
      if (sharedSessionRef.current?.isViewOnly && !isUserDrawingCommandAllowedInViewOnly(command)) {
        sharedSessionRef.current.reportViewOnly();
        return { state: previousState, changed: false, command };
      }
      const result = dispatchUserDrawingCommandWithHistory(previousState, previousHistory, command);
      historyRef.current = result.history;

      if (result.changed) {
        setNativeUserDrawingState(result.state);
        const event = createUserDrawingCommandEvent(previousState, result);
        if (event) onCommandRef.current?.(event);
      }

      if (didUserDrawingHistoryAvailabilityChange(previousHistory, result.history)) {
        bumpHistoryRevision();
      }
      return result;
    },
    [setNativeUserDrawingState],
  );

  const dispatchNativeUserDrawingCommand = useCallback(
    (command: UserDrawingCommand) => dispatchNativeUserDrawingCommandResult(command).changed,
    [dispatchNativeUserDrawingCommandResult],
  );

  const selectNativeUserDrawingTool = useCallback(
    (tool: UserDrawingTool) => {
      const command: UserDrawingCommand = { type: 'setActiveTool', tool, meta: { source: 'toolbar' } };
      const isRefused = sharedSessionRef.current?.isViewOnly && !isUserDrawingCommandAllowedInViewOnly(command);
      const category = getUserDrawingToolCategoryDescriptorForTool(tool);
      if (category && !isRefused) {
        setUserDrawingRecentToolsByCategory((current) =>
          current[category.id] === tool ? current : { ...current, [category.id]: tool },
        );
      }
      return dispatchNativeUserDrawingCommand(command);
    },
    [dispatchNativeUserDrawingCommand],
  );

  const handleNativeUserDrawingInput = useCallback(
    (point: UserDrawingInputPoint) =>
      dispatchNativeUserDrawingCommand({
        type: 'handleInput',
        point,
        options: {
          createId: createUserDrawingId,
          now: () => Date.now(),
        },
        meta: { source: 'touch' },
      }),
    [dispatchNativeUserDrawingCommand],
  );

  // React state rather than the drag ref: the selection action overlay is a
  // React tree and has to re-render when a drag starts, not just when it ends.
  const [userDrawingEditDragActive, setUserDrawingEditDragActive] = useState(false);

  const canBeginNativeUserDrawingEditDragAtPoint = useCallback(
    (point: DrawingScreenPoint, spacesByPaneId: ReadonlyMap<string, DrawingCoordinateSpace>) =>
      canBeginNativeUserDrawingEditDragAtPointFromState(stateRef.current, point, spacesByPaneId),
    [],
  );

  const beginNativeUserDrawingEditDragAtPoint = useCallback(
    (point: DrawingScreenPoint, spacesByPaneId: ReadonlyMap<string, DrawingCoordinateSpace>) => {
      if (!canBeginNativeUserDrawingEditDragAtPoint(point, spacesByPaneId)) return false;

      editDragSequenceRef.current += 1;
      const transactionKey = `native-user-drawing-edit-drag-${editDragSequenceRef.current}`;
      const result = dispatchNativeUserDrawingCommandResult({
        type: 'beginEditDragAtPoint',
        point,
        spacesByPaneId,
        options: { hitTest: NATIVE_USER_DRAWING_EDIT_DRAG_HIT_TEST },
        meta: { source: 'touch', transactionKey },
      });
      if (!result.editDrag) return false;

      editDragRef.current = {
        drag: result.editDrag,
        transactionKey,
      };
      setUserDrawingEditDragActive(true);
      return true;
    },
    [canBeginNativeUserDrawingEditDragAtPoint, dispatchNativeUserDrawingCommandResult],
  );

  const updateNativeUserDrawingEditDrag = useCallback(
    (point: DrawingScreenPoint) => {
      const session = editDragRef.current;
      if (!session) return false;
      return dispatchNativeUserDrawingCommand({
        type: 'applyEditDrag',
        drag: session.drag,
        point,
        meta: { source: 'touch', transactionKey: session.transactionKey },
      });
    },
    [dispatchNativeUserDrawingCommand],
  );

  const endNativeUserDrawingEditDrag = useCallback(() => {
    editDragRef.current = null;
    setUserDrawingEditDragActive(false);
    sharedSessionRef.current?.handleChartChange();
  }, []);

  const startNativeSharedSession = useCallback(
    (options: SharedSessionOptions): SharedDrawingSession => {
      sharedSessionRef.current?.leave();
      const getHeldDrawingIds = (): string[] => {
        const drag = editDragRef.current?.drag;
        return drag ? [drag.startDrawing, ...(drag.startDrawings ?? [])].map(({ id }) => id) : [];
      };
      const session: SharedDrawingSession = new SharedDrawingSession(
        {
          getMarket: () => marketRef.current,
          getDrawings: () => stateRef.current.drawings,
          getHeldDrawingIds,
          getSelectedDrawingIds: () => getUserDrawingSelectionIds(stateRef.current.selection),
          showDrawings: (drawings) => {
            const ids = new Set(drawings.map(({ id }) => id));
            if (getHeldDrawingIds().some((id) => !ids.has(id))) endNativeUserDrawingEditDrag();
            setNativeUserDrawingState(replaceShownDrawings(stateRef.current, drawings));
          },
          getUnfinishedDrawing: () => stateRef.current.draft && resolveUserDrawingDraft(stateRef.current.draft),
          showUnfinishedDrawings: setOthersUserDrawingDrafts,
          onActiveChange: (active) => {
            historyRef.current = createUserDrawingCommandHistory({ capacity: historyRef.current.capacity });
            bumpHistoryRevision();
            setOwnDrawings(active ? session.ownDrawings : null);
            onOwnIndicatorsRef.current?.(session.sharesIndicators ? session.ownIndicators : null);
          },
          onOwnDrawingsChange: () => {
            setOwnDrawings(session.ownDrawings);
            onOwnDrawingsChangeRef.current?.();
          },
          onViewOnlyChange: (viewOnly) => {
            if (viewOnly) {
              endNativeUserDrawingEditDrag();
              setNativeUserDrawingState(clearUserDrawingInput(stateRef.current));
            }
            onViewOnlyChangeRef.current?.(viewOnly);
          },
          onUndoChange: bumpHistoryRevision,
          indicators: sharedIndicatorsRef.current && {
            ...sharedIndicatorsRef.current,
            onOwnIndicatorsChange: () => {
              onOwnIndicatorsRef.current?.(session.ownIndicators);
              onOwnDrawingsChangeRef.current?.();
            },
          },
        },
        options,
      );
      sharedSessionRef.current = session;
      return session.connect();
    },
    [endNativeUserDrawingEditDrag, setNativeUserDrawingState],
  );

  const selectNativeUserDrawingAtPoint = useCallback(
    (
      point: DrawingScreenPoint,
      spacesByPaneId: ReadonlyMap<string, DrawingCoordinateSpace>,
    ): UserDrawingSelectionAtPointResult => {
      const result = dispatchNativeUserDrawingCommandResult({
        type: 'selectAtPoint',
        point,
        spacesByPaneId,
        options: {
          toggleSelected: true,
          hitTest: NATIVE_USER_DRAWING_SELECTION_HIT_TEST,
        },
        meta: { source: 'touch' },
      });
      return {
        state: result.state,
        hit: result.hit === true,
        changed: result.changed,
      };
    },
    [dispatchNativeUserDrawingCommandResult],
  );

  const dispatchNativeUserDrawingSelectedAction = useCallback(
    (command: UserDrawingSelectedActionSurfaceCommand): boolean => {
      const now = () => Date.now();
      const selectedMeta = createNativeUserDrawingSelectedToolbarCommandMetadata(stateRef.current);
      switch (command.type) {
        case 'toolbarAction':
          if (command.action === 'duplicateSelected') {
            return dispatchNativeUserDrawingCommand(
              createNativeUserDrawingDuplicateSelectedToolbarCommand(stateRef.current, createUserDrawingId, now),
            );
          }
          if (command.action === 'deleteSelected') {
            return dispatchNativeUserDrawingCommand({
              type: 'delete',
              meta: selectedMeta,
            });
          }
          if (isUserDrawingZOrderAction(command.action)) {
            return dispatchNativeUserDrawingCommand({
              type: 'reorder',
              action: command.action,
              options: { now },
              meta: selectedMeta,
            });
          }
          return false;
        case 'styleAction': {
          let changed = false;
          if (command.visible !== undefined) {
            changed =
              dispatchNativeUserDrawingCommand({
                type: 'setVisibility',
                visible: command.visible,
                options: { includeLocked: command.includeLocked, now },
                meta: selectedMeta,
              }) || changed;
          }
          if (command.locked !== undefined) {
            changed =
              dispatchNativeUserDrawingCommand({
                type: 'setLocked',
                locked: command.locked,
                options: { includeLocked: command.includeLocked, now },
                meta: selectedMeta,
              }) || changed;
          }
          return changed;
        }
        case 'updateStyle':
          return dispatchNativeUserDrawingCommand({
            type: 'updateStyle',
            style: command.style,
            options: { now },
            meta: selectedMeta,
          });
        case 'setTextAlign':
          return dispatchNativeUserDrawingCommand({
            type: 'setTextAlign',
            textAlign: command.textAlign,
            options: { now },
            meta: selectedMeta,
          });
        case 'setTrendLineExtend':
          return dispatchNativeUserDrawingCommand({
            type: 'setTrendLineExtend',
            extend: command.extend,
            options: { now },
            meta: selectedMeta,
          });
        case 'setIconName':
          return dispatchNativeUserDrawingCommand({
            type: 'setIconName',
            iconName: command.iconName,
            options: { now },
            meta: selectedMeta,
          });
        case 'editText':
          return false;
        case 'copySelected':
          clipboardRef.current = createUserDrawingClipboard(stateRef.current);
          return clipboardRef.current !== null;
        case 'saveSelectedStyleAsDefault': {
          const selectedDrawing = getSelectedUserDrawing(stateRef.current);
          if (!selectedDrawing) return false;
          return dispatchNativeUserDrawingCommand({
            type: 'setDefaultStyleByKind',
            kind: selectedDrawing.kind,
            style: selectedDrawing.style,
            meta: createNativeUserDrawingNoAffectedToolbarCommandMetadata(),
          });
        }
        case 'openObjectTree': {
          if (!onUserDrawingObjectTreeOpen) return false;
          onUserDrawingObjectTreeOpen();
          return true;
        }
        case 'openProperties':
        case 'setDuplicateEditDrag':
          return false;
      }
    },
    [dispatchNativeUserDrawingCommand, onUserDrawingObjectTreeOpen],
  );

  const dispatchNativeUserDrawingObjectTreeAction = useCallback(
    (action: UserDrawingObjectTreeDispatchAction) => {
      const commands = resolveUserDrawingObjectTreeDispatchActionCommands(stateRef.current, action, {
        createId: createUserDrawingId,
        now: () => Date.now(),
      });
      let changed = false;
      for (const command of commands) {
        changed = dispatchNativeUserDrawingCommand(command) || changed;
      }
      return changed;
    },
    [dispatchNativeUserDrawingCommand],
  );

  const stepSharedDrawings = useCallback((type: 'undo' | 'redo'): boolean => {
    const previousState = stateRef.current;
    if (!sharedSessionRef.current?.[type]()) return false;
    const command = { type, meta: { source: 'toolbar' } } as const;
    const event = createUserDrawingHistoryCommandEvent(previousState, stateRef.current, command, true);
    if (event) onCommandRef.current?.(event);
    return true;
  }, []);

  const undoNativeUserDrawingCommand = useCallback(() => {
    if (sharedSessionRef.current?.isActive) return stepSharedDrawings('undo');
    const previousState = stateRef.current;
    const previousHistory = historyRef.current;
    const result = undoUserDrawingCommand(previousState, previousHistory);
    historyRef.current = result.history;

    if (result.changed) {
      setNativeUserDrawingState(result.state);
      const event = createUserDrawingHistoryCommandEvent(
        previousState,
        result.state,
        {
          type: 'undo',
          meta: { source: 'toolbar' },
        },
        true,
      );
      if (event) onCommandRef.current?.(event);
    }

    if (didUserDrawingHistoryAvailabilityChange(previousHistory, result.history)) {
      bumpHistoryRevision();
    }
    return result.changed;
  }, [setNativeUserDrawingState, stepSharedDrawings]);

  const redoNativeUserDrawingCommand = useCallback(() => {
    if (sharedSessionRef.current?.isActive) return stepSharedDrawings('redo');
    const previousState = stateRef.current;
    const previousHistory = historyRef.current;
    const result = redoUserDrawingCommand(previousState, previousHistory);
    historyRef.current = result.history;

    if (result.changed) {
      setNativeUserDrawingState(result.state);
      const event = createUserDrawingHistoryCommandEvent(
        previousState,
        result.state,
        {
          type: 'redo',
          meta: { source: 'toolbar' },
        },
        true,
      );
      if (event) onCommandRef.current?.(event);
    }

    if (didUserDrawingHistoryAvailabilityChange(previousHistory, result.history)) {
      bumpHistoryRevision();
    }
    return result.changed;
  }, [setNativeUserDrawingState, stepSharedDrawings]);

  const getNativeUserDrawingState = useCallback(() => stateRef.current, []);
  const replaceShownUserDrawingState = useCallback(
    (nextState: UserDrawingState | null | undefined, source: 'api' | 'layout'): boolean => {
      const previousState = stateRef.current;
      const nextStateValue = createUserDrawingState(nextState ?? undefined);
      if (isNativeUserDrawingRuntimeStateEqual(previousState, nextStateValue)) return false;

      const previousHistory = historyRef.current;
      const nextHistory = isUserDrawingLayoutStateEqual(previousState, nextStateValue)
        ? previousHistory
        : createUserDrawingCommandHistory({ capacity: previousHistory.capacity });
      historyRef.current = nextHistory;
      setNativeUserDrawingState(nextStateValue);

      const event = createUserDrawingReplaceStateCommandEvent(previousState, nextStateValue, {
        type: 'replaceState',
        meta: { source },
      });
      if (event) onCommandRef.current?.(event);
      if (didUserDrawingHistoryAvailabilityChange(previousHistory, nextHistory)) {
        bumpHistoryRevision();
      }
      return true;
    },
    [setNativeUserDrawingState],
  );
  const replaceNativeUserDrawingState = useCallback(
    (nextState?: UserDrawingState | null): boolean => {
      const session = sharedSessionRef.current;
      if (!session?.isActive) return replaceShownUserDrawingState(nextState, 'layout');
      const changed = session.runWithOwnDrawings(() => {
        endNativeUserDrawingEditDrag();
        return replaceShownUserDrawingState(nextState, 'layout');
      });
      if (session.isActive) setOwnDrawings(session.ownDrawings);
      return changed;
    },
    [endNativeUserDrawingEditDrag, replaceShownUserDrawingState],
  );
  const setNativeUserDrawingStateFromHost = useCallback(
    (nextState: UserDrawingState) => replaceShownUserDrawingState(nextState, 'api'),
    [replaceShownUserDrawingState],
  );

  const userDrawingCommandAvailability = useMemo(
    () => {
      const session = sharedSessionRef.current;
      if (session?.isActive) return { canUndo: session.canUndo, canRedo: session.canRedo };
      return {
        canUndo: canUndoUserDrawingCommand(historyRef.current),
        canRedo: canRedoUserDrawingCommand(historyRef.current),
      };
    },
    [historyRevision, ownDrawings],
  );
  const ownUserDrawingState = useMemo(
    () => (ownDrawings === null ? userDrawingState : { ...userDrawingState, drawings: ownDrawings }),
    [ownDrawings, userDrawingState],
  );

  return {
    beginNativeUserDrawingEditDragAtPoint,
    canBeginNativeUserDrawingEditDragAtPoint,
    dispatchNativeUserDrawingCommand,
    dispatchNativeUserDrawingObjectTreeAction,
    dispatchNativeUserDrawingSelectedAction,
    endNativeUserDrawingEditDrag,
    getNativeUserDrawingState,
    handleNativeUserDrawingInput,
    othersUserDrawingDrafts,
    ownUserDrawingState,
    redoNativeUserDrawingCommand,
    replaceNativeUserDrawingState,
    selectNativeUserDrawingAtPoint,
    selectNativeUserDrawingTool,
    setNativeUserDrawingStateFromHost,
    startNativeSharedSession,
    undoNativeUserDrawingCommand,
    updateNativeUserDrawingEditDrag,
    userDrawingCommandAvailability,
    userDrawingEditDragActive,
    userDrawingRecentToolsByCategory,
    userDrawingState,
  };
}
