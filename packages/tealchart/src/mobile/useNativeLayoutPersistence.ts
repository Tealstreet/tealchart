import type { ChartSettings, ChartStore, CurrentLayoutState } from '../state/chartState';
import type { ISaveLoadAdapter, LayoutMetadata } from '../transformer/saveLoadIntegration';
import type { TealchartKeyValueStorage } from '../transformer/storageSaveLoadAdapter';

import { useCallback, useEffect, useRef, useState } from 'react';

import { Alert } from 'react-native';

import { DEFAULT_LAYOUT_NAME, LAYOUT_ANSWER_LIMIT_MS, LAYOUT_PICK_PASSES } from '../layoutDefaults';
import { CHART_SETTINGS_VERSION } from '../state/safeDeepMerge';
import { isLayoutWritePending, readAfterLayoutWrites } from '../transformer/layoutWriteOrder';
import {
  deleteLayout,
  getAllLayouts,
  loadAsTealchart,
  readPickedLayout,
  renameTealchartLayout,
  saveTealchartLayout,
  updateTealchartLayout,
} from '../transformer/saveLoadIntegration';
import { StorageSaveLoadAdapter } from '../transformer/storageSaveLoadAdapter';
import { withTimeLimit } from '../utils/timeLimit';

const DEFAULT_NATIVE_AUTO_SAVE_DELAY_SECONDS = 1;

export interface NativeLayoutPersistenceOptions {
  autoSaveDelay?: number;
  chartKey: string;
  disableDefaultLayoutPersistence?: boolean;
  saveLoadAdapter?: ISaveLoadAdapter | null;
  storage?: TealchartKeyValueStorage | null;
}

export interface NativeResolvedLayoutPersistence {
  autoSaveDelay?: number;
  currentLayoutStorage: TealchartKeyValueStorage | null;
  currentLayoutStorageKey: string | null;
  saveLoadAdapter: ISaveLoadAdapter | null;
}

export interface NativeLayoutApplyContext {
  /** The layout restored when the chart mounts, as opposed to one the user picked. */
  coldLaunch?: boolean;
}

export interface NativeLayoutPersistenceInput {
  autoSaveDelay?: number;
  chartStore: ChartStore;
  currentSettings: ChartSettings;
  currentLayoutStorage: TealchartKeyValueStorage | null;
  currentLayoutStorageKey: string | null;
  onApplyLayout: (settings: ChartSettings, context?: NativeLayoutApplyContext) => Promise<void> | void;
  readyToCreateDefaultLayout: boolean;
  saveLoadAdapter: ISaveLoadAdapter | null;
}

export interface NativeLayoutPersistenceRuntime {
  deleteNativeLayout: (layoutId: string | number) => Promise<void>;
  getNativeLayouts: () => Promise<LayoutMetadata[]>;
  initialLayoutLoaded: boolean;
  /** False when the user kept edits that could not be saved, so nothing was loaded. */
  loadNativeLayout: (layoutId: string | number) => Promise<boolean>;
  markNativeLayoutDirty: () => void;
  renameNativeLayout: (layoutId: string | number, nextName: string) => Promise<void>;
  saveNativeLayoutAs: (layoutName: string) => Promise<void>;
  saveNativeLayoutNow: () => Promise<void>;
}

export function resolveNativeDefaultLayoutPersistence({
  autoSaveDelay,
  chartKey,
  disableDefaultLayoutPersistence,
  saveLoadAdapter,
  storage,
}: NativeLayoutPersistenceOptions): NativeResolvedLayoutPersistence {
  const currentLayoutStorageKey = `tealstreet:tealchart:${chartKey}:native-current-layout`;
  if (saveLoadAdapter) {
    return {
      saveLoadAdapter,
      autoSaveDelay,
      currentLayoutStorage: storage ?? null,
      currentLayoutStorageKey: storage ? currentLayoutStorageKey : null,
    };
  }
  if (disableDefaultLayoutPersistence || !storage) {
    return {
      saveLoadAdapter: null,
      autoSaveDelay,
      currentLayoutStorage: null,
      currentLayoutStorageKey: null,
    };
  }
  return {
    saveLoadAdapter: new StorageSaveLoadAdapter(storage, {
      namespace: `tealstreet:tealchart:${chartKey}:native-layouts`,
    }),
    autoSaveDelay: autoSaveDelay ?? DEFAULT_NATIVE_AUTO_SAVE_DELAY_SECONDS,
    currentLayoutStorage: storage,
    currentLayoutStorageKey,
  };
}

export function createNativeChartLayoutSettings(settings: Omit<ChartSettings, 'version'>): ChartSettings {
  return {
    ...settings,
    version: CHART_SETTINGS_VERSION,
  };
}

/**
 * A saved viewport carries a price range, and a price range only means anything
 * on the market it was captured from.
 *
 * The native chart is controlled: the host owns `symbol`, so restoring a layout
 * deliberately keeps the market on screen rather than the one the layout was
 * saved with. Restoring that layout's viewport anyway pinned the price axis to
 * the other market's prices - open a $3 market on a layout last saved at $100
 * and the candles collapse into a sliver at the bottom of an axis that never
 * refits, because a restored viewport counts as an explicit one and auto-scale
 * stands down.
 *
 * With no saved viewport to apply, auto-scale fits the incoming bars, which is
 * what opening a fresh market should do anyway.
 */
export function shouldRestoreNativeLayoutViewport({
  layoutSymbol,
  symbol,
}: {
  layoutSymbol: string | undefined;
  symbol: string;
}): boolean {
  if (!layoutSymbol) return false;
  return layoutSymbol === symbol;
}

export async function loadNativeCurrentLayoutState(
  storage: TealchartKeyValueStorage | null,
  key: string | null,
): Promise<CurrentLayoutState | null> {
  if (!storage || !key) return null;
  try {
    const raw = await storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CurrentLayoutState>;
    if (parsed == null || typeof parsed !== 'object') return null;
    if (parsed.layoutId == null || parsed.layoutName == null) return null;
    if (typeof parsed.layoutId !== 'string' && typeof parsed.layoutId !== 'number') return null;
    if (typeof parsed.layoutName !== 'string') return null;
    return {
      layoutId: parsed.layoutId,
      layoutName: parsed.layoutName,
    };
  } catch {
    return null;
  }
}

export async function saveNativeCurrentLayoutState(
  storage: TealchartKeyValueStorage | null,
  key: string | null,
  state: CurrentLayoutState,
): Promise<void> {
  if (!storage || !key) return;
  try {
    if (state.layoutId == null || state.layoutName == null) {
      await storage.removeItem(key);
      return;
    }
    await storage.setItem(key, JSON.stringify(state));
  } catch {
    // Ignore storage errors.
  }
}

/** False too when nothing differs: the chart is dirty, so the edit has not rendered yet. */
function onlyViewportDiffers(saved: ChartSettings | null, current: ChartSettings): boolean {
  if (!saved || JSON.stringify(saved.viewport) === JSON.stringify(current.viewport)) return false;
  const content = (settings: ChartSettings) => JSON.stringify({ ...settings, viewport: undefined });
  return content(saved) === content(current);
}

/** Closing the question keeps the edits. */
function confirmDiscardingEdits(): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      'Changes not saved',
      'Your last changes could not be saved. Load the layout and lose them?',
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Load layout', style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

export function useNativeLayoutPersistence({
  autoSaveDelay,
  chartStore,
  currentSettings,
  currentLayoutStorage,
  currentLayoutStorageKey,
  onApplyLayout,
  readyToCreateDefaultLayout,
  saveLoadAdapter,
}: NativeLayoutPersistenceInput): NativeLayoutPersistenceRuntime {
  const [initialLayoutLoaded, setInitialLayoutLoaded] = useState(false);
  const latestSettingsRef = useRef(currentSettings);
  const onApplyLayoutRef = useRef(onApplyLayout);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveStatusFadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveStatusIdleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const applyingLayoutRef = useRef(false);
  const applyRunRef = useRef<Promise<void> | null>(null);
  const dirtyRevisionRef = useRef(0);
  // Counts changes of which layout the chart holds, so a save begun before one cannot undo it.
  const selectionRevisionRef = useRef(0);
  const loadRequestRef = useRef(0);
  const pickPendingRef = useRef(false);
  // Counts the stores and adapters this hook has served, so work begun for one never touches the next.
  const sessionRef = useRef(0);
  // The chart still shows a layout that was deleted, and holds no other yet.
  const showsDeletedLayoutRef = useRef(false);
  const initialLayoutLoadedRef = useRef(false);
  const defaultLayoutEnsuredRef = useRef(false);
  const runningSaveRef = useRef<Promise<unknown> | null>(null);
  const savedSettingsRef = useRef<ChartSettings | null>(null);
  /** The newest edit known to be stored, and in which layout. */
  const savedEditRef = useRef<{ layoutId: string; edit: number } | null>(null);
  // The new layout being created for this selection. `first` when autosave makes it, not a Save As.
  const creationRef = useRef<{
    selection: number;
    first: boolean;
    startedAt: number;
    answered?: Promise<unknown>;
  } | null>(null);
  // Names still being written, by layout, so that a save queued behind one does not put the old name back.
  const renamesRef = useRef(new Map<string, string>());
  // Draws asked for by `settingsDrawn`, counted, and who waits for which.
  const [draw, setDraw] = useState(0);
  const drawCountRef = useRef(0);
  const drawWaitersRef = useRef(new Map<number, () => void>());

  useEffect(() => {
    latestSettingsRef.current = currentSettings;
  }, [currentSettings]);

  useEffect(() => {
    for (const [wanted, drawn] of drawWaitersRef.current) {
      if (wanted > draw) continue;
      drawWaitersRef.current.delete(wanted);
      drawn();
    }
  }, [draw]);

  // A chart that goes draws nothing more.
  useEffect(() => {
    const waiters = drawWaitersRef.current;
    return () => waiters.forEach((drawn) => drawn());
  }, []);

  useEffect(() => {
    onApplyLayoutRef.current = onApplyLayout;
  }, [onApplyLayout]);

  const clearSaveTimer = useCallback(() => {
    if (!saveTimerRef.current) return;
    clearTimeout(saveTimerRef.current);
    saveTimerRef.current = null;
  }, []);

  const clearSaveStatusTimers = useCallback(() => {
    if (saveStatusFadeTimerRef.current) {
      clearTimeout(saveStatusFadeTimerRef.current);
      saveStatusFadeTimerRef.current = null;
    }
    if (saveStatusIdleTimerRef.current) {
      clearTimeout(saveStatusIdleTimerRef.current);
      saveStatusIdleTimerRef.current = null;
    }
  }, []);

  const setNativeSaveStatus = useCallback(
    (status: 'idle' | 'saving' | 'success' | 'success-fading' | 'error') => {
      clearSaveStatusTimers();
      chartStore.saveStatus.set(status);
    },
    [chartStore, clearSaveStatusTimers],
  );

  const showSaveSuccess = useCallback(() => {
    clearSaveStatusTimers();
    chartStore.saveStatus.set('success');
    saveStatusFadeTimerRef.current = setTimeout(() => {
      saveStatusFadeTimerRef.current = null;
      chartStore.saveStatus.set('success-fading');
      saveStatusIdleTimerRef.current = setTimeout(() => {
        saveStatusIdleTimerRef.current = null;
        chartStore.saveStatus.set('idle');
      }, 500);
    }, 500);
  }, [chartStore, clearSaveStatusTimers]);

  /** The chart holds the startup layout, or another took its place while it was read. Its edits count from here. */
  const markStartupLayoutSettled = useCallback(() => {
    initialLayoutLoadedRef.current = true;
    setInitialLayoutLoaded(true);
  }, []);

  /** Ends once no layout is being applied. One read before that may be out of date by then. */
  const layoutsApplied = useCallback(async (): Promise<void> => {
    while (applyRunRef.current) await applyRunRef.current.catch(() => undefined);
  }, []);

  /** Ends once the chart has drawn what was set on it until now: `latestSettingsRef` only has it then. */
  const settingsDrawn = useCallback(
    () =>
      new Promise<void>((resolve) => {
        drawCountRef.current += 1;
        drawWaitersRef.current.set(drawCountRef.current, resolve);
        setDraw(drawCountRef.current);
      }),
    [],
  );

  /**
   * Puts one layout on the chart at a time, as two at once would mix their indicators.
   * `hold` records it before the next one starts. Applies nothing once the layout is no longer wanted.
   */
  const applyLayoutInTurn = useCallback(
    async (
      settings: ChartSettings,
      context: NativeLayoutApplyContext | undefined,
      isWanted: () => boolean,
      hold: () => void,
    ): Promise<void> => {
      // Nothing may come between the last check and `applyRunRef` below, or two would start at once.
      while (applyRunRef.current) await layoutsApplied();
      if (!isWanted()) return;
      const session = sessionRef.current;
      // A save still running holds what the chart showed before this.
      selectionRevisionRef.current += 1;
      applyingLayoutRef.current = true;
      const apply = async () => {
        try {
          await onApplyLayoutRef.current(settings, context);
          if (session === sessionRef.current) hold();
        } finally {
          if (session === sessionRef.current) applyingLayoutRef.current = false;
          applyRunRef.current = null;
        }
      };
      applyRunRef.current = Promise.resolve().then(apply);
      await applyRunRef.current;
    },
    [layoutsApplied],
  );

  const setCurrentLayout = useCallback(
    (state: CurrentLayoutState) => {
      showsDeletedLayoutRef.current = false;
      chartStore.currentLayout.set(state);
      void saveNativeCurrentLayoutState(currentLayoutStorage, currentLayoutStorageKey, state);
    },
    [chartStore, currentLayoutStorage, currentLayoutStorageKey],
  );

  /**
   * A finished save reports on the chart only while it still holds the layout that was saved: `savedOver`,
   * null for none. Undefined is a Save As, which takes the chart from whatever layout it holds.
   */
  const trackNativeLayoutSave = useCallback(
    async (
      layoutName: string,
      savedOver: string | null | undefined,
      save: (settings: ChartSettings) => Promise<string>,
      { edit, settings } = { edit: dirtyRevisionRef.current, settings: latestSettingsRef.current },
    ): Promise<void> => {
      const session = sessionRef.current;
      const selection = selectionRevisionRef.current;
      setNativeSaveStatus('saving');
      savedSettingsRef.current = settings;
      const running = save(settings);
      runningSaveRef.current = running;
      // Once the chart has let go of its store, that store may belong to another chart.
      const isCurrent = () => {
        if (session !== sessionRef.current) return false;
        const { layoutId } = chartStore.currentLayout.get();
        const sameLayout = savedOver === undefined || savedOver === (layoutId == null ? null : String(layoutId));
        if (sameLayout && selection === selectionRevisionRef.current) return true;
        if (runningSaveRef.current === running && chartStore.saveStatus.get() === 'saving') setNativeSaveStatus('idle');
        return false;
      };
      try {
        const layoutId = await running;
        // An overtaken save ends with the newer one, which has reported its later edits already.
        const saved = savedEditRef.current;
        const newest = saved?.layoutId === String(layoutId) ? Math.max(saved.edit, edit) : edit;
        savedEditRef.current = { layoutId: String(layoutId), edit: newest };
        if (!isCurrent()) return;
        markStartupLayoutSettled();
        setCurrentLayout({ layoutId, layoutName });
        // Edits made since are not in this layout, even when a save has put them in the one before it.
        chartStore.isDirty.set(newest !== dirtyRevisionRef.current);
        showSaveSuccess();
      } catch (error) {
        if (isCurrent()) setNativeSaveStatus('error');
        throw error;
      } finally {
        if (runningSaveRef.current === running) runningSaveRef.current = null;
      }
    },
    [chartStore, markStartupLayoutSettled, setCurrentLayout, setNativeSaveStatus, showSaveSuccess],
  );

  /** Writes the settings to their saved layout, and follows that save should it have to be sent again. */
  const updateNativeLayout = useCallback(
    (layoutId: string, settings: ChartSettings, layoutName: string, adapter: ISaveLoadAdapter): Promise<string> => {
      const session = sessionRef.current;
      const edit = dirtyRevisionRef.current;
      // An older save may have replaced this one, so its edits are unsaved until it has been stored once more.
      const onRepeat = (answer: Promise<unknown>) => {
        const { layoutId: held, layoutName: name } = chartStore.currentLayout.get();
        if (session !== sessionRef.current || held == null || String(held) !== layoutId) return;
        savedEditRef.current = null;
        chartStore.isDirty.set(true);
        const repeated = () => answer.then(() => layoutId);
        // The save status already shows a failure.
        const newName = renamesRef.current.get(layoutId) ?? name ?? layoutName;
        trackNativeLayoutSave(newName, layoutId, repeated, { edit, settings }).catch(() => undefined);
      };
      return updateTealchartLayout(layoutId, settings, layoutName, adapter, onRepeat);
    },
    [chartStore, trackNativeLayoutSave],
  );

  const createNativeLayout = useCallback(
    async (layoutName: string, adapter: ISaveLoadAdapter, first: boolean): Promise<void> => {
      const creation = { selection: selectionRevisionRef.current, first, startedAt: Date.now() };
      creationRef.current = creation;
      try {
        const saving = trackNativeLayoutSave(layoutName, first ? null : undefined, (settings) =>
          saveTealchartLayout(settings, layoutName, adapter),
        );
        creationRef.current.answered = saving.catch(() => undefined);
        await saving;
      } finally {
        if (creationRef.current === creation) creationRef.current = null;
      }
    },
    [trackNativeLayoutSave],
  );

  const saveCurrentNativeLayout = useCallback(
    async (adapter: ISaveLoadAdapter): Promise<void> => {
      if (applyingLayoutRef.current || !initialLayoutLoadedRef.current) {
        setNativeSaveStatus('error');
        throw new Error('Layout not saved: it is still loading');
      }
      const { layoutId, layoutName } = chartStore.currentLayout.get();
      if (layoutId && layoutName) {
        const name = renamesRef.current.get(String(layoutId)) ?? layoutName;
        await trackNativeLayoutSave(name, String(layoutId), (settings) =>
          updateNativeLayout(String(layoutId), settings, name, adapter),
        );
        return;
      }
      await createNativeLayout(layoutName ?? DEFAULT_LAYOUT_NAME, adapter, true);
    },
    [chartStore, createNativeLayout, setNativeSaveStatus, trackNativeLayoutSave, updateNativeLayout],
  );

  const saveNativeLayout = useCallback(async () => {
    saveTimerRef.current = null;
    if (!saveLoadAdapter || applyingLayoutRef.current || !chartStore.isDirty.get()) return;
    // A pick writes these edits itself, and schedules this again if it leaves any.
    if (pickPendingRef.current) return;
    // The save status already shows a failure.
    await saveCurrentNativeLayout(saveLoadAdapter).catch(() => undefined);
  }, [chartStore, saveCurrentNativeLayout, saveLoadAdapter]);

  /** The Save As that takes the chart once it lands, for as long as it may still be answered in time. */
  const getPendingSaveAs = useCallback(() => {
    const creation = creationRef.current;
    if (!creation || creation.first || creation.selection !== selectionRevisionRef.current) return null;
    const timeLeft = creation.startedAt + LAYOUT_ANSWER_LIMIT_MS - Date.now();
    return timeLeft > 0 ? { answered: creation.answered, timeLeft } : null;
  }, []);

  /** True while a running write decides what the next autosave should hold, or where it goes. */
  const awaitsLayoutWrite = useCallback(() => {
    const { layoutId } = chartStore.currentLayout.get();
    if (saveLoadAdapter && isLayoutWritePending(saveLoadAdapter, layoutId)) return true;
    // A Save As that never ends must not stop autosave. A second first layout would be a duplicate.
    if (getPendingSaveAs()) return true;
    const creation = creationRef.current;
    return creation?.selection === selectionRevisionRef.current && creation.first && layoutId == null;
  }, [chartStore, getPendingSaveAs, saveLoadAdapter]);

  const scheduleAutoSave = useCallback(() => {
    if (!autoSaveDelay || autoSaveDelay <= 0) return;
    clearSaveTimer();
    const save = () => {
      // Waits for the write still running, then saves everything edited since in one go.
      if (!pickPendingRef.current && chartStore.isDirty.get() && awaitsLayoutWrite()) {
        if (chartStore.saveStatus.get() === 'idle') setNativeSaveStatus('saving');
        saveTimerRef.current = setTimeout(save, autoSaveDelay * 1000);
        return;
      }
      void saveNativeLayout();
    };
    saveTimerRef.current = setTimeout(save, autoSaveDelay * 1000);
  }, [autoSaveDelay, awaitsLayoutWrite, chartStore, clearSaveTimer, saveNativeLayout, setNativeSaveStatus]);

  const markNativeLayoutDirty = useCallback(() => {
    if (!saveLoadAdapter || applyingLayoutRef.current) return;
    // Counted before the startup layout has loaded too, as a Save As that takes its place may not hold it.
    dirtyRevisionRef.current += 1;
    if (!initialLayoutLoadedRef.current) return;
    chartStore.isDirty.set(true);
    scheduleAutoSave();
  }, [chartStore, saveLoadAdapter, scheduleAutoSave]);

  const getNativeLayouts = useCallback(async (): Promise<LayoutMetadata[]> => {
    if (!saveLoadAdapter) return [];
    return getAllLayouts(saveLoadAdapter);
  }, [saveLoadAdapter]);

  const autoSaves = Boolean(saveLoadAdapter && autoSaveDelay && autoSaveDelay > 0);

  /** Edits autosave has still to write. */
  const hasEditsToAutoSave = useCallback(
    () =>
      autoSaves &&
      initialLayoutLoadedRef.current &&
      !applyingLayoutRef.current &&
      !showsDeletedLayoutRef.current &&
      chartStore.isDirty.get(),
    [autoSaves, chartStore],
  );

  /**
   * Autosaves now rather than after the delay. False when the edits could not be saved.
   * A pick that is no longer current writes nothing: the settings may be another market's by now.
   */
  const autoSaveNow = useCallback(
    async (isCurrent: () => boolean): Promise<boolean> => {
      if (!saveLoadAdapter || !isCurrent() || !hasEditsToAutoSave()) return true;
      try {
        // An older write must not land on top of this one, for as long as it may still be answered in time.
        while (runningSaveRef.current && awaitsLayoutWrite()) {
          await withTimeLimit(
            runningSaveRef.current.catch(() => undefined),
            LAYOUT_ANSWER_LIMIT_MS,
          );
        }
        if (!isCurrent() || !hasEditsToAutoSave()) return true;
        clearSaveTimer();
        await withTimeLimit(saveCurrentNativeLayout(saveLoadAdapter), LAYOUT_ANSWER_LIMIT_MS);
        return true;
      } catch {
        // One without an answer may still land. Until then nobody knows what is stored.
        if (isCurrent()) setNativeSaveStatus('error');
        return false;
      }
    },
    [
      awaitsLayoutWrite,
      clearSaveTimer,
      hasEditsToAutoSave,
      saveCurrentNativeLayout,
      saveLoadAdapter,
      setNativeSaveStatus,
    ],
  );

  const applyPickedLayout = useCallback(
    async (layoutId: string | number, request: number): Promise<boolean> => {
      if (!saveLoadAdapter) return true;
      const isCurrent = () => request === loadRequestRef.current;
      const saveThenRead = async () => {
        await layoutsApplied();
        const saved = await autoSaveNow(isCurrent);
        if (!isCurrent()) return null;
        if (!saved) {
          const discard = await confirmDiscardingEdits();
          if (!isCurrent()) return null;
          if (!discard) return 'kept' as const;
        }
        // Autosave waits for the pick, so only then must the pick end.
        const layout = await readPickedLayout(
          layoutId,
          saveLoadAdapter,
          autoSaves ? LAYOUT_ANSWER_LIMIT_MS : undefined,
        );
        return { ...layout, saved };
      };

      let picked = await saveThenRead();
      // Reads again after an edit made while it was reading. A live candle that moves the price range counts
      // as one here, and must not hold the pick back for ever.
      // One still being applied has to end first, and this layout may be written meanwhile.
      const isOutOfDate = () => Boolean(applyRunRef.current) || hasEditsToAutoSave();
      for (let pass = 1; picked && picked !== 'kept' && picked.saved && isOutOfDate(); pass += 1) {
        if (pass >= LAYOUT_PICK_PASSES && !applyRunRef.current) {
          // The range alone moves with the market, so losing it is not worth a question.
          if (!onlyViewportDiffers(savedSettingsRef.current, latestSettingsRef.current)) {
            if (!(await confirmDiscardingEdits())) picked = 'kept';
          }
          break;
        }
        picked = await saveThenRead();
      }
      if (picked === 'kept') return !isCurrent();
      if (!picked || !isCurrent()) return true;
      const { layoutName, result } = picked;
      clearSaveTimer();
      if (result.contentUnavailable) throw new Error(result.warnings.join('; '));

      await applyLayoutInTurn(result.data, undefined, isCurrent, () => {
        // A save still without an answer belongs to the layout just left.
        runningSaveRef.current = null;
        setCurrentLayout({ layoutId: String(layoutId), layoutName });
        chartStore.isDirty.set(false);
        setNativeSaveStatus('idle');
        markStartupLayoutSettled();
      });
      return true;
    },
    [
      applyLayoutInTurn,
      autoSaveNow,
      autoSaves,
      chartStore,
      clearSaveTimer,
      hasEditsToAutoSave,
      layoutsApplied,
      markStartupLayoutSettled,
      saveLoadAdapter,
      setCurrentLayout,
      setNativeSaveStatus,
    ],
  );

  const loadNativeLayout = useCallback(
    async (layoutId: string | number): Promise<boolean> => {
      const request = ++loadRequestRef.current;
      pickPendingRef.current = true;
      try {
        return await applyPickedLayout(layoutId, request);
      } finally {
        if (request === loadRequestRef.current) {
          pickPendingRef.current = false;
          if (chartStore.isDirty.get()) scheduleAutoSave();
        }
      }
    },
    [applyPickedLayout, chartStore, scheduleAutoSave],
  );

  /** Restarts the timer for edits that a write left unsaved. */
  const resumeAutoSave = useCallback(
    (session: number) => {
      if (session === sessionRef.current && !pickPendingRef.current && chartStore.isDirty.get()) scheduleAutoSave();
    },
    [chartStore, scheduleAutoSave],
  );

  const saveNativeLayoutNow = useCallback(async (): Promise<void> => {
    if (!saveLoadAdapter) return;
    const session = sessionRef.current;
    clearSaveTimer();
    try {
      await saveCurrentNativeLayout(saveLoadAdapter);
    } finally {
      resumeAutoSave(session);
    }
  }, [clearSaveTimer, resumeAutoSave, saveCurrentNativeLayout, saveLoadAdapter]);

  const saveNativeLayoutAs = useCallback(
    async (layoutName: string): Promise<void> => {
      if (!saveLoadAdapter) return;
      const normalizedName = layoutName.trim();
      if (!normalizedName) return;
      const session = sessionRef.current;
      // Until then the chart holds parts of two layouts, and the one being applied would take it back.
      while (applyRunRef.current) {
        setNativeSaveStatus('saving');
        await layoutsApplied();
        if (session === sessionRef.current) await settingsDrawn();
        if (session !== sessionRef.current) throw new Error('Layout not saved: the chart was closed or changed');
      }
      selectionRevisionRef.current += 1;
      try {
        await createNativeLayout(normalizedName, saveLoadAdapter, false);
      } finally {
        resumeAutoSave(session);
      }
    },
    [createNativeLayout, layoutsApplied, resumeAutoSave, saveLoadAdapter, setNativeSaveStatus, settingsDrawn],
  );

  const renameNativeLayout = useCallback(
    async (layoutId: string | number, nextName: string): Promise<void> => {
      if (!saveLoadAdapter) return;
      const normalizedName = nextName.trim();
      if (!normalizedName) return;
      const currentLayout = chartStore.currentLayout.get();
      const isCurrent = currentLayout.layoutId != null && String(currentLayout.layoutId) === String(layoutId);
      // The timer holds edits of the layout on the chart, which only a rename of that one writes.
      if (isCurrent) {
        clearSaveTimer();
        selectionRevisionRef.current += 1;
      }
      const selection = selectionRevisionRef.current;
      const session = sessionRef.current;
      const renames = renamesRef.current;
      renames.set(String(layoutId), normalizedName);
      try {
        if (isCurrent && initialLayoutLoadedRef.current && !applyingLayoutRef.current)
          await updateNativeLayout(String(layoutId), latestSettingsRef.current, normalizedName, saveLoadAdapter);
        else await renameTealchartLayout(String(layoutId), normalizedName, saveLoadAdapter);
      } finally {
        if (renames.get(String(layoutId)) === normalizedName) renames.delete(String(layoutId));
        if (isCurrent) resumeAutoSave(session);
      }
      if (isCurrent && selection === selectionRevisionRef.current) {
        setCurrentLayout({ layoutId: currentLayout.layoutId, layoutName: normalizedName });
      }
    },
    [chartStore, clearSaveTimer, resumeAutoSave, saveLoadAdapter, setCurrentLayout, updateNativeLayout],
  );

  const deleteNativeLayout = useCallback(
    async (layoutId: string | number): Promise<void> => {
      if (!saveLoadAdapter) return;
      const wasCurrent = String(chartStore.currentLayout.get().layoutId) === String(layoutId);
      if (wasCurrent) clearSaveTimer();
      const session = sessionRef.current;
      try {
        await deleteLayout(layoutId, saveLoadAdapter);
      } finally {
        if (wasCurrent) resumeAutoSave(session);
      }
      const currentLayout = chartStore.currentLayout.get();
      if (currentLayout.layoutId && String(currentLayout.layoutId) === String(layoutId)) {
        setCurrentLayout({ layoutId: null, layoutName: null });
        // The chart moved to another store meanwhile: what it shows now was not deleted.
        if (session !== sessionRef.current) return;
        selectionRevisionRef.current += 1;
        // A save still running belongs to the layout that is gone.
        runningSaveRef.current = null;
        if (chartStore.saveStatus.get() === 'saving') setNativeSaveStatus('idle');
        showsDeletedLayoutRef.current = true;
        markStartupLayoutSettled();
        markNativeLayoutDirty();
      }
    },
    [
      chartStore,
      clearSaveTimer,
      markNativeLayoutDirty,
      markStartupLayoutSettled,
      resumeAutoSave,
      saveLoadAdapter,
      setCurrentLayout,
      setNativeSaveStatus,
    ],
  );

  useEffect(() => clearSaveTimer, [clearSaveTimer]);
  useEffect(() => clearSaveStatusTimers, [clearSaveStatusTimers]);

  useEffect(() => {
    initialLayoutLoadedRef.current = false;
    setInitialLayoutLoaded(false);
    defaultLayoutEnsuredRef.current = false;
    clearSaveTimer();

    if (!saveLoadAdapter) {
      markStartupLayoutSettled();
      return;
    }

    // The guard above narrows saveLoadAdapter, but that narrowing does not reach
    // into loadInitialLayout: it is a nested function over a mutable binding.
    const adapter = saveLoadAdapter;
    let cancelled = false;
    selectionRevisionRef.current += 1;

    async function loadInitialLayout(): Promise<void> {
      // A pick, a Save As or a delete gives the chart another layout. A rename does not.
      const isOwed = () => !cancelled && !initialLayoutLoadedRef.current;
      /** Ends once nothing else is about to put a layout on the chart. */
      const chartFree = async () => {
        for (;;) {
          await layoutsApplied();
          const saveAs = getPendingSaveAs();
          if (!isOwed() || !saveAs) return;
          await withTimeLimit(Promise.resolve(saveAs.answered), saveAs.timeLeft).catch(() => undefined);
        }
      };
      try {
        const currentLayout =
          (await loadNativeCurrentLayoutState(currentLayoutStorage, currentLayoutStorageKey)) ??
          chartStore.currentLayout.get();
        // The list has the name, which a write still on its way may change too.
        const read = () =>
          readAfterLayoutWrites(adapter, currentLayout.layoutId, async () => {
            const charts = await adapter.getAllCharts();
            const layout =
              charts.find(
                ({ id }) => currentLayout.layoutId != null && String(id) === String(currentLayout.layoutId),
              ) ?? charts.find(({ name }) => name === DEFAULT_LAYOUT_NAME);
            if (!layout) return null;
            return {
              layout,
              result: await readAfterLayoutWrites(adapter, layout.id, () => loadAsTealchart(layout.id, adapter)),
            };
          });
        let found;
        do {
          await chartFree();
          if (!isOwed()) return;
          found = await read();
          // What it read may have been written since.
        } while (applyRunRef.current || getPendingSaveAs());
        if (!isOwed()) return;
        if (!found) {
          setCurrentLayout({ layoutId: null, layoutName: null });
          return;
        }
        const { layout, result } = found;
        // Letting go of an unreadable layout makes the next save a new one, never a write over it.
        if (result.contentUnavailable) throw new Error(result.warnings.join('; '));

        await applyLayoutInTurn(result.data, { coldLaunch: true }, isOwed, () => {
          // The layout may have been deleted meanwhile.
          if (!isOwed()) return;
          setCurrentLayout({ layoutId: layout.id, layoutName: layout.name });
          chartStore.isDirty.set(false);
          markStartupLayoutSettled();
        });
      } catch {
        if (isOwed()) setCurrentLayout({ layoutId: null, layoutName: null });
      } finally {
        if (isOwed()) markStartupLayoutSettled();
      }
    }

    void loadInitialLayout();

    return () => {
      cancelled = true;
      applyingLayoutRef.current = false;
      if (chartStore.saveStatus.get() === 'saving') chartStore.saveStatus.set('idle');
      // A pick still running belongs to this store: it must not write, ask or load any more.
      sessionRef.current += 1;
      loadRequestRef.current += 1;
      pickPendingRef.current = false;
      runningSaveRef.current = null;
    };
  }, [
    applyLayoutInTurn,
    chartStore,
    clearSaveTimer,
    currentLayoutStorage,
    currentLayoutStorageKey,
    getPendingSaveAs,
    layoutsApplied,
    markStartupLayoutSettled,
    saveLoadAdapter,
    setCurrentLayout,
  ]);

  useEffect(() => {
    if (!saveLoadAdapter || !initialLayoutLoaded || !readyToCreateDefaultLayout || defaultLayoutEnsuredRef.current) {
      return;
    }
    defaultLayoutEnsuredRef.current = true;
    if (!chartStore.currentLayout.get().layoutId) {
      markNativeLayoutDirty();
    }
  }, [chartStore, initialLayoutLoaded, markNativeLayoutDirty, readyToCreateDefaultLayout, saveLoadAdapter]);

  return {
    deleteNativeLayout,
    getNativeLayouts,
    initialLayoutLoaded,
    loadNativeLayout,
    markNativeLayoutDirty,
    renameNativeLayout,
    saveNativeLayoutAs,
    saveNativeLayoutNow,
  };
}
