import type { ChartSettings, ChartStore, CurrentLayoutState } from '../state/chartState';
import type { ISaveLoadAdapter, LayoutMetadata } from '../transformer/saveLoadIntegration';
import type { TealchartKeyValueStorage } from '../transformer/storageSaveLoadAdapter';

import { useCallback, useEffect, useRef, useState } from 'react';

import { Alert } from 'react-native';

import { DEFAULT_LAYOUT_NAME, LAYOUT_ANSWER_LIMIT_MS, LAYOUT_PICK_PASSES } from '../layoutDefaults';
import { CHART_SETTINGS_VERSION } from '../state/safeDeepMerge';
import { isLayoutWritePending } from '../transformer/layoutWriteOrder';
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

function onlyViewportDiffers(saved: ChartSettings | null, current: ChartSettings): boolean {
  const content = (settings: ChartSettings) => JSON.stringify({ ...settings, viewport: undefined });
  return saved !== null && content(saved) === content(current);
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
  // The selection for which the chart's first layout is being created.
  const firstLayoutSelectionRef = useRef<number | null>(null);
  // A rename still running, so that a save queued behind it does not put the old name back.
  const renameRef = useRef<{ layoutId: string; name: string } | null>(null);

  useEffect(() => {
    latestSettingsRef.current = currentSettings;
  }, [currentSettings]);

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

  const setCurrentLayout = useCallback(
    (state: CurrentLayoutState) => {
      showsDeletedLayoutRef.current = false;
      chartStore.currentLayout.set(state);
      void saveNativeCurrentLayoutState(currentLayoutStorage, currentLayoutStorageKey, state);
    },
    [chartStore, currentLayoutStorage, currentLayoutStorageKey],
  );

  /** A finished save reports on the chart only while it still holds the layout that was saved. */
  const trackNativeLayoutSave = useCallback(
    async (layoutName: string, save: (settings: ChartSettings) => Promise<string>): Promise<void> => {
      const session = sessionRef.current;
      const selection = selectionRevisionRef.current;
      const edit = dirtyRevisionRef.current;
      setNativeSaveStatus('saving');
      savedSettingsRef.current = latestSettingsRef.current;
      const running = save(latestSettingsRef.current);
      runningSaveRef.current = running;
      // Once the chart has let go of its store, that store may belong to another chart.
      const isCurrent = () => {
        if (session !== sessionRef.current) return false;
        if (selection === selectionRevisionRef.current) return true;
        if (runningSaveRef.current === running && chartStore.saveStatus.get() === 'saving') setNativeSaveStatus('idle');
        return false;
      };
      try {
        const layoutId = await running;
        if (!isCurrent()) return;
        setCurrentLayout({ layoutId, layoutName });
        if (edit === dirtyRevisionRef.current) chartStore.isDirty.set(false);
        showSaveSuccess();
      } catch (error) {
        if (isCurrent()) setNativeSaveStatus('error');
        throw error;
      } finally {
        if (runningSaveRef.current === running) runningSaveRef.current = null;
      }
    },
    [chartStore, setCurrentLayout, setNativeSaveStatus, showSaveSuccess],
  );

  const saveCurrentNativeLayout = useCallback(
    async (adapter: ISaveLoadAdapter): Promise<void> => {
      if (applyingLayoutRef.current || !initialLayoutLoadedRef.current) {
        setNativeSaveStatus('error');
        throw new Error('Layout not saved: it is still loading');
      }
      const { layoutId, layoutName } = chartStore.currentLayout.get();
      if (layoutId && layoutName) {
        const name = renameRef.current?.layoutId === String(layoutId) ? renameRef.current.name : layoutName;
        await trackNativeLayoutSave(name, (settings) =>
          updateTealchartLayout(String(layoutId), settings, name, adapter),
        );
        return;
      }
      const name = layoutName ?? DEFAULT_LAYOUT_NAME;
      const selection = selectionRevisionRef.current;
      firstLayoutSelectionRef.current = selection;
      try {
        await trackNativeLayoutSave(name, (settings) => saveTealchartLayout(settings, name, adapter));
      } finally {
        if (firstLayoutSelectionRef.current === selection) firstLayoutSelectionRef.current = null;
      }
    },
    [chartStore, setNativeSaveStatus, trackNativeLayoutSave],
  );

  const saveNativeLayout = useCallback(async () => {
    saveTimerRef.current = null;
    if (!saveLoadAdapter || applyingLayoutRef.current || !chartStore.isDirty.get()) return;
    // A pick writes these edits itself, and schedules this again if it leaves any.
    if (pickPendingRef.current) return;
    // The save status already shows a failure.
    await saveCurrentNativeLayout(saveLoadAdapter).catch(() => undefined);
  }, [chartStore, saveCurrentNativeLayout, saveLoadAdapter]);

  const scheduleAutoSave = useCallback(() => {
    if (!autoSaveDelay || autoSaveDelay <= 0) return;
    clearSaveTimer();
    const save = () => {
      const { layoutId } = chartStore.currentLayout.get();
      const writing = layoutId
        ? saveLoadAdapter && isLayoutWritePending(saveLoadAdapter, layoutId)
        : firstLayoutSelectionRef.current === selectionRevisionRef.current;
      // Waits for the write still running to this layout, then saves everything edited since in one go.
      if (writing && !pickPendingRef.current && chartStore.isDirty.get()) {
        if (chartStore.saveStatus.get() === 'idle') setNativeSaveStatus('saving');
        saveTimerRef.current = setTimeout(save, autoSaveDelay * 1000);
        return;
      }
      void saveNativeLayout();
    };
    saveTimerRef.current = setTimeout(save, autoSaveDelay * 1000);
  }, [autoSaveDelay, chartStore, clearSaveTimer, saveLoadAdapter, saveNativeLayout, setNativeSaveStatus]);

  const markNativeLayoutDirty = useCallback(() => {
    if (!saveLoadAdapter || applyingLayoutRef.current || !initialLayoutLoadedRef.current) return;
    dirtyRevisionRef.current += 1;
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
        // An older write must not land on top of this one.
        while (runningSaveRef.current) {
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
    [clearSaveTimer, hasEditsToAutoSave, saveCurrentNativeLayout, saveLoadAdapter, setNativeSaveStatus],
  );

  const applyPickedLayout = useCallback(
    async (layoutId: string | number, request: number): Promise<boolean> => {
      if (!saveLoadAdapter) return true;
      const session = sessionRef.current;
      const isCurrent = () => request === loadRequestRef.current;
      const saveThenRead = async () => {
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
      for (let pass = 1; picked && picked !== 'kept' && picked.saved && hasEditsToAutoSave(); pass += 1) {
        if (pass === LAYOUT_PICK_PASSES) {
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

      selectionRevisionRef.current += 1;
      applyingLayoutRef.current = true;
      try {
        await onApplyLayoutRef.current(result.data);
        if (session !== sessionRef.current) return true;
        // A save still without an answer belongs to the layout just left.
        runningSaveRef.current = null;
        setCurrentLayout({ layoutId: String(layoutId), layoutName });
        chartStore.isDirty.set(false);
        setNativeSaveStatus('idle');
        return true;
      } finally {
        if (session === sessionRef.current) applyingLayoutRef.current = false;
      }
    },
    [
      autoSaveNow,
      autoSaves,
      chartStore,
      clearSaveTimer,
      hasEditsToAutoSave,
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

  const saveNativeLayoutNow = useCallback(async (): Promise<void> => {
    if (!saveLoadAdapter) return;
    clearSaveTimer();
    await saveCurrentNativeLayout(saveLoadAdapter);
  }, [clearSaveTimer, saveCurrentNativeLayout, saveLoadAdapter]);

  const saveNativeLayoutAs = useCallback(
    async (layoutName: string): Promise<void> => {
      if (!saveLoadAdapter) return;
      const normalizedName = layoutName.trim();
      if (!normalizedName) return;
      clearSaveTimer();
      selectionRevisionRef.current += 1;
      await trackNativeLayoutSave(normalizedName, (settings) =>
        saveTealchartLayout(settings, normalizedName, saveLoadAdapter),
      );
    },
    [clearSaveTimer, saveLoadAdapter, trackNativeLayoutSave],
  );

  /** Renaming or deleting a layout stops the timer, which may hold edits of the layout on the chart. */
  const resumeAutoSave = useCallback(
    (session: number) => {
      if (session === sessionRef.current && !pickPendingRef.current && chartStore.isDirty.get()) scheduleAutoSave();
    },
    [chartStore, scheduleAutoSave],
  );

  const renameNativeLayout = useCallback(
    async (layoutId: string | number, nextName: string): Promise<void> => {
      if (!saveLoadAdapter) return;
      const normalizedName = nextName.trim();
      if (!normalizedName) return;
      clearSaveTimer();

      const currentLayout = chartStore.currentLayout.get();
      const isCurrent = currentLayout.layoutId != null && String(currentLayout.layoutId) === String(layoutId);
      if (isCurrent) selectionRevisionRef.current += 1;
      const selection = selectionRevisionRef.current;
      const session = sessionRef.current;
      const rename = { layoutId: String(layoutId), name: normalizedName };
      renameRef.current = rename;
      try {
        if (isCurrent && initialLayoutLoadedRef.current && !applyingLayoutRef.current)
          await updateTealchartLayout(String(layoutId), latestSettingsRef.current, normalizedName, saveLoadAdapter);
        else await renameTealchartLayout(String(layoutId), normalizedName, saveLoadAdapter);
      } finally {
        if (renameRef.current === rename) renameRef.current = null;
        resumeAutoSave(session);
      }
      if (isCurrent && selection === selectionRevisionRef.current) {
        setCurrentLayout({ layoutId: currentLayout.layoutId, layoutName: normalizedName });
      }
    },
    [chartStore, clearSaveTimer, resumeAutoSave, saveLoadAdapter, setCurrentLayout],
  );

  const deleteNativeLayout = useCallback(
    async (layoutId: string | number): Promise<void> => {
      if (!saveLoadAdapter) return;
      clearSaveTimer();
      const session = sessionRef.current;
      try {
        await deleteLayout(layoutId, saveLoadAdapter);
      } finally {
        resumeAutoSave(session);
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
        markNativeLayoutDirty();
      }
    },
    [
      chartStore,
      clearSaveTimer,
      markNativeLayoutDirty,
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
      initialLayoutLoadedRef.current = true;
      setInitialLayoutLoaded(true);
      return;
    }

    // The guard above narrows saveLoadAdapter, but that narrowing does not reach
    // into loadInitialLayout: it is a nested function over a mutable binding.
    const adapter = saveLoadAdapter;
    let cancelled = false;
    const selection = ++selectionRevisionRef.current;

    async function loadInitialLayout(): Promise<void> {
      try {
        const currentLayout =
          (await loadNativeCurrentLayoutState(currentLayoutStorage, currentLayoutStorageKey)) ??
          chartStore.currentLayout.get();
        const charts = await adapter.getAllCharts();
        const indexedCurrentLayout =
          currentLayout.layoutId != null
            ? charts.find((chart) => String(chart.id) === String(currentLayout.layoutId))
            : null;
        const defaultLayout = indexedCurrentLayout ?? charts.find((chart) => chart.name === DEFAULT_LAYOUT_NAME);
        const layoutId = defaultLayout?.id ?? null;
        const layoutName = defaultLayout?.name ?? null;

        if (!layoutId) {
          setCurrentLayout({ layoutId: null, layoutName: null });
          return;
        }

        const result = await loadAsTealchart(layoutId, adapter);
        if (cancelled || selection !== selectionRevisionRef.current) return;
        // Letting go of an unreadable layout makes the next save a new one, never a write over it.
        if (result.contentUnavailable) throw new Error(result.warnings.join('; '));

        applyingLayoutRef.current = true;
        await onApplyLayoutRef.current(result.data, { coldLaunch: true });
        setCurrentLayout({
          layoutId,
          layoutName: layoutName ?? DEFAULT_LAYOUT_NAME,
        });
        chartStore.isDirty.set(false);
      } catch {
        if (!cancelled && selection === selectionRevisionRef.current) {
          setCurrentLayout({ layoutId: null, layoutName: null });
        }
      } finally {
        applyingLayoutRef.current = false;
        if (!cancelled) {
          initialLayoutLoadedRef.current = true;
          setInitialLayoutLoaded(true);
        }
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
  }, [chartStore, clearSaveTimer, currentLayoutStorage, currentLayoutStorageKey, saveLoadAdapter, setCurrentLayout]);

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
