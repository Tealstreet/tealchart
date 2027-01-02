import type { MapStore, WritableAtom } from 'nanostores';
import type { UserDrawing, UserDrawingState } from '../drawings';
import type { TealchartKeyValueStorage } from '../transformer/storageSaveLoadAdapter';
import type { ChartProperties, PreservedTvProperties, ResolutionString } from '../types';

import { atom, computed, map } from 'nanostores';

import { LAYOUT_ANSWER_LIMIT_MS } from '../layoutDefaults';
import { withTimeLimit } from '../utils/timeLimit';
import { createLocalStorageKeyValueStorage } from '../transformer/storageSaveLoadAdapter';
import { formatPriceWithDecimalPlaces } from '../utils/priceFormatters';
import { CHART_SETTINGS_VERSION } from './safeDeepMerge';

/**
 * Chart State Management with Nanostores
 * Settings are in-memory only — loaded from SaveLoadAdapter on startup.
 * CurrentLayoutState still persists to localStorage. UI preferences persist
 * through TealchartKeyValueStorage so web and native can share one contract.
 * Framework-agnostic - works with React, vanilla JS, or any other framework
 */

// ============================================================================
// Indicator Instance Interface
// ============================================================================

/** Line style type for plot rendering */
export type LineStyle = 'solid' | 'dashed' | 'dotted';

/** Style override for a single plot */
export interface PlotStyleOverride {
  plotId: string;
  display?: number;
  color?: string;
  linewidth?: number;
  lineStyle?: LineStyle;
  opacity?: number;
}

/**
 * A persisted indicator instance.
 * References built-in indicators by ID - code comes from builtinIndicators.ts
 */
export interface IndicatorInstance {
  /** Unique instance ID (e.g., "sma_1703001234567") */
  id: string;
  /** Display name (user-customizable) */
  name: string;
  /** Reference to BuiltinIndicator.id in builtinIndicators.ts */
  builtinId: string;
  /** Source family for resolving the indicator definition. Omitted means built-in. */
  sourceKind?: 'builtin' | 'custom_tealchart_study';
  /** Stable source row id for custom indicator catalogs. */
  sourceId?: string;
  /** Source hash/version marker captured when the indicator was added. */
  sourceHash?: string;
  /** Editor-created source with no catalog row; retained in shared layout metadata. */
  inlineTealscript?: { code: string; overlay: boolean };
  /** User-configured input values */
  inputs: Record<string, unknown>;
  /**
   * Has its own pane. Omitted on indicators saved while every oscillator of one fixed
   * range shared a pane, which keep sharing.
   */
  ownPane?: boolean;
  /**
   * The pane it is in (`indicators/indicatorPanes.ts`). Omitted for one on the price pane, and on those saved
   * while panes had numbers, which get theirs when they load.
   */
  paneId?: string;
  /** Style overrides for plots */
  styleOverrides?: PlotStyleOverride[];
  /**
   * Only on a chart in a shared session, and never saved. `private` and `notAvailable` are not drawn here, and the
   * legend says why. `defaultSettings` is a listed one somebody else set up, whose settings are not passed on.
   */
  sharedNotice?: 'private' | 'notAvailable' | 'defaultSettings';
  /** Visibility toggle */
  isVisible: boolean;
  /** For ordering */
  createdAt: number;
  /**
   * Raw TradingView study source captured when this indicator came from a TV
   * layout. Tealchart renders the semantic fields above; this preserves TV-only
   * metadata for lossless engine switching.
   */
  tradingViewStudy?: PreservedTradingViewStudySource;
}

export interface PreservedTradingViewStudySource {
  /** TradingView study identifier, usually source.metaInfo.fullId. */
  studyId: string;
  /** Original TradingView source object. */
  source: Record<string, unknown>;
}

export interface PreservedTradingViewStudy {
  /** Original TradingView source id. */
  id: string;
  /** Original TradingView source object. */
  source: Record<string, unknown>;
  /** Pane placement from the imported layout. */
  pane?: {
    index: number;
    height?: number;
    mainSeriesPane?: boolean;
    sourceIds: string[];
  };
  /** Semantic Tealchart indicator id when this raw source is also renderable. */
  mappedIndicatorId?: string;
  /** Whether Tealchart can render this source or is only preserving it. */
  mappingStatus: 'mapped' | 'preserved';
}

// ============================================================================
// Chart Settings Interface
// ============================================================================

/** What decides which pane an indicator opens or joins. */
export type IndicatorPlace = Pick<IndicatorInstance, 'id' | 'builtinId' | 'sourceId' | 'ownPane' | 'paneId'>;

export interface ChartSettings {
  /** Current interval/timeframe */
  interval: ResolutionString;
  /** Current symbol */
  symbol: string;
  /** Whether to show volume */
  showVolume: boolean;
  /** Whether to show indicator output axis labels and guides */
  showIndicatorOutputAxisLabels: boolean;
  /** Volume pane height (0-1) */
  volumeHeight: number;
  /** Chart type (candle, line, etc.) - for future */
  chartType: 'candle' | 'line' | 'area';
  /** Whether to auto-scale price axis */
  autoScale: boolean;
  /** Last viewport state for restoration */
  viewport?: {
    startTime: number;
    endTime: number;
    priceMin: number;
    priceMax: number;
  };
  /** Persisted indicators. They belong to the layout and follow the chart across markets. */
  indicators: IndicatorInstance[];
  /**
   * The indicators that the numbered panes of `userDrawingState` and `marketDrawings` stand for, as long as no chart
   * could read the numbers. Also those removed since. Omitted once the drawings are on named panes.
   */
  unreadPanes?: readonly IndicatorPlace[];
  /** Persisted drawing preferences, with the drawings of `symbol`. */
  userDrawingState?: UserDrawingState;
  /** Drawings for the other markets in this layout. A bare key is waiting for its venue. */
  marketDrawings?: Record<string, UserDrawing[]>;
  /**
   * Sparse TradingView-keyed chart properties the user has changed.
   *
   * Left out of DEFAULT_CHART_SETTINGS on purpose. safeDeepMerge only walks
   * keys present in the defaults and recurses into plain objects, so a default
   * of `{}` here would merge against an empty object and wipe the stored map.
   * Same reason viewport and userDrawingState are absent from the defaults.
   */
  chartProperties?: ChartProperties;
  /**
   * TradingView properties carried through from an imported layout so that
   * saving does not delete the ones Tealchart does not model.
   */
  preservedTvProperties?: PreservedTvProperties;
  /**
   * Raw TradingView study sources carried across engine switches. Tealchart may
   * render a mapped semantic indicator for these, but export must keep the raw
   * source available so TV-only fields and unsupported studies survive.
   */
  preservedTradingViewStudies?: PreservedTradingViewStudy[];
  /** Schema version for migrations */
  version: number;
}

export const DEFAULT_CHART_SETTINGS: ChartSettings = {
  interval: '60' as ResolutionString,
  symbol: 'BTCUSDT',
  showVolume: true,
  showIndicatorOutputAxisLabels: true,
  volumeHeight: 0.2,
  chartType: 'candle',
  autoScale: true,
  indicators: [],
  version: CHART_SETTINGS_VERSION,
};

// ============================================================================
// Current Layout State (separate from chart settings)
// ============================================================================

/**
 * Tracks which layout is currently loaded for a chart
 * Stored separately from ChartSettings to avoid circular save issues
 */
export interface CurrentLayoutState {
  layoutId: string | number | null;
  layoutName: string | null;
}

const DEFAULT_CURRENT_LAYOUT: CurrentLayoutState = {
  layoutId: null,
  layoutName: null,
};

// ============================================================================
// Chart UI Preferences
// ============================================================================

const DEFAULT_CHART_UI_FAVORITE_TIMEFRAME_VALUES = [
  '1',
  '3',
  '5',
  '15',
  '30',
  '60',
  '120',
  '240',
] as ResolutionString[];

export interface ChartUiPreferences {
  /** Whether the left drawing tool rail is collapsed to its toggle affordance. */
  leftToolRailCollapsed: boolean;
  /** Whether the linked TradingView website's right sidebar is hidden. */
  rightSidebarCollapsed: boolean;
  /** Timeframes pinned into the compact toolbar selector. */
  favoriteTimeframeValues: ResolutionString[];
}

export const DEFAULT_CHART_UI_PREFERENCES: ChartUiPreferences = {
  leftToolRailCollapsed: false,
  rightSidebarCollapsed: false,
  favoriteTimeframeValues: DEFAULT_CHART_UI_FAVORITE_TIMEFRAME_VALUES,
};

// ============================================================================
// Chart Store - Combined state for a chart instance
// ============================================================================

export interface ChartStore {
  /** Persistent chart settings */
  settings: MapStore<ChartSettings>;
  /** Current layout state (persistent) */
  currentLayout: MapStore<CurrentLayoutState>;
  /** Platform UI preferences (persistent when storage is supplied/available) */
  uiPreferences: MapStore<ChartUiPreferences>;
  /** Settles once `currentLayout` is known; null when it was at once, from this browser's storage. */
  currentLayoutRead: Promise<void> | null;
  /** Dirty state (transient) - true when there are unsaved changes */
  isDirty: WritableAtom<boolean>;
  /** Save status (transient) - tracks save operation state */
  saveStatus: WritableAtom<SaveStatus>;
  /** Computed: interval in milliseconds */
  intervalMs: ReturnType<typeof computed>;
}

/**
 * Save status for visual feedback
 */
export type SaveStatus = 'idle' | 'saving' | 'success' | 'success-fading' | 'error';

// ============================================================================
// Storage Utilities
// ============================================================================

const DEFAULT_STORAGE_PREFIX = 'tealstreet:tealchart';

/**
 * Check if we're in a browser environment
 */
function isBrowser(): boolean {
  return typeof window !== 'undefined' && typeof localStorage !== 'undefined';
}

/**
 * Load layout state from localStorage
 */
function loadLayoutState(storageKey: string): CurrentLayoutState {
  if (!isBrowser()) return DEFAULT_CURRENT_LAYOUT;

  try {
    const key = `${storageKey}:layout`;
    const stored = localStorage.getItem(key);
    if (!stored) return DEFAULT_CURRENT_LAYOUT;
    return JSON.parse(stored);
  } catch {
    return DEFAULT_CURRENT_LAYOUT;
  }
}

/**
 * Save layout state to localStorage
 */
function saveLayoutState(storageKey: string, state: CurrentLayoutState): void {
  if (!isBrowser()) return;

  try {
    const key = `${storageKey}:layout`;
    localStorage.setItem(key, JSON.stringify(state));
  } catch {
    // Ignore storage errors
  }
}

function getUiPreferencesStorageKey(storageKey: string): string {
  return `${storageKey}:ui-preferences`;
}

function createDefaultChartUiPreferences(overrides?: Partial<ChartUiPreferences>): ChartUiPreferences {
  return {
    ...DEFAULT_CHART_UI_PREFERENCES,
    ...overrides,
  };
}

function normalizeChartUiPreferences(
  value: unknown,
  defaults: ChartUiPreferences = DEFAULT_CHART_UI_PREFERENCES,
): ChartUiPreferences {
  if (value == null || typeof value !== 'object') return { ...defaults };
  const input = value as Partial<ChartUiPreferences>;
  const favoriteTimeframeValues = Array.isArray(input.favoriteTimeframeValues)
    ? Array.from(
        new Set(
          input.favoriteTimeframeValues.filter(
            (timeframe): timeframe is ResolutionString => typeof timeframe === 'string',
          ),
        ),
      )
    : defaults.favoriteTimeframeValues;

  return {
    leftToolRailCollapsed:
      typeof input.leftToolRailCollapsed === 'boolean' ? input.leftToolRailCollapsed : defaults.leftToolRailCollapsed,
    rightSidebarCollapsed:
      typeof input.rightSidebarCollapsed === 'boolean' ? input.rightSidebarCollapsed : defaults.rightSidebarCollapsed,
    favoriteTimeframeValues,
  };
}

function readUiPreferences(raw: string | null, defaults: ChartUiPreferences): ChartUiPreferences {
  if (!raw) return { ...defaults };
  try {
    return normalizeChartUiPreferences(JSON.parse(raw), defaults);
  } catch {
    return { ...defaults };
  }
}

function saveUiPreferences(storage: ChartSettingsStorage, storageKey: string, state: ChartUiPreferences): void {
  try {
    const result = storage.setItem(getUiPreferencesStorageKey(storageKey), JSON.stringify(state));
    if (result && typeof (result as Promise<void>).catch === 'function') {
      void (result as Promise<void>).catch(() => undefined);
    }
  } catch {
    // Ignore storage errors.
  }
}

interface UiPreferencesStorageBinding {
  applyingHydratedValue: boolean;
  changedBeforeHydration: boolean;
  defaultUiPreferences: ChartUiPreferences;
  hydrated: boolean;
  listenerAttached: boolean;
  storage: ChartSettingsStorage | null;
  storageKey: string;
}

const uiPreferencesStorageBindings = new WeakMap<MapStore<ChartUiPreferences>, UiPreferencesStorageBinding>();

function ensureUiPreferencesStorageListener(
  store: MapStore<ChartUiPreferences>,
  binding: UiPreferencesStorageBinding,
): void {
  if (binding.listenerAttached) return;
  binding.listenerAttached = true;
  store.listen((value) => {
    if (binding.applyingHydratedValue) return;
    if (!binding.storage || !binding.hydrated) binding.changedBeforeHydration = true;
    if (binding.storage) saveUiPreferences(binding.storage, binding.storageKey, value);
  });
}

// ============================================================================
// Chart Store Factory
// ============================================================================

/** Small settings by key, such as which layout is open. May answer at once or later. */
export type ChartSettingsStorage = Pick<TealchartKeyValueStorage, 'getItem' | 'setItem'>;

export interface ChartStoreOptions {
  /** Where the open layout is remembered. Defaults to localStorage. */
  currentLayoutStorage?: ChartSettingsStorage;
  /** Storage for chart-keyed UI preferences. Defaults to localStorage on web. */
  uiPreferencesStorage?: ChartSettingsStorage | null;
  /** Platform defaults for UI preferences. Stored values still win. */
  defaultUiPreferences?: Partial<ChartUiPreferences>;
  /** Start of this chart's storage keys. Only the call that creates the store decides it. */
  storagePrefix?: string;
}

/**
 * Cache of chart stores by key
 * This ensures we don't create duplicate stores for the same chart
 */
const chartStoreCache = new Map<string, ChartStore>();

/**
 * Create an in-memory settings store (no localStorage persistence).
 * Settings are loaded from the SaveLoadAdapter on startup, not from localStorage.
 */
function createSettingsStore(): MapStore<ChartSettings> {
  return map<ChartSettings>({ ...DEFAULT_CHART_SETTINGS });
}

/**
 * Create a persistent layout store with auto-save
 */
function createPersistentLayoutStore(storageKey: string): MapStore<CurrentLayoutState> {
  const initialValue = loadLayoutState(storageKey);
  const store = map<CurrentLayoutState>(initialValue);

  // Subscribe to changes and persist
  store.subscribe((value) => {
    saveLayoutState(storageKey, value);
  });

  return store;
}

/** As `createPersistentLayoutStore`, in a storage that may answer later. A layout chosen before the answer stays. */
function createStoredLayoutStore(storageKey: string, storage: ChartSettingsStorage) {
  const store = map<CurrentLayoutState>(DEFAULT_CURRENT_LAYOUT);
  const key = `${storageKey}:layout`;
  let isApplying = false;
  let isChosen = false;
  store.listen((value) => {
    if (isApplying) return;
    isChosen = true;
    void (async () => storage.setItem(key, JSON.stringify(value)))().catch((error) =>
      console.warn('[tealchart] Could not remember which layout is open:', error),
    );
  });
  const read = withTimeLimit((async () => storage.getItem(key))(), LAYOUT_ANSWER_LIMIT_MS)
    .then((stored) => {
      if (!stored || isChosen) return;
      isApplying = true;
      store.set(JSON.parse(stored));
      isApplying = false;
    })
    .catch((error) => console.warn('[tealchart] Could not read which layout was open:', error));
  return { store, read };
}

function createUiPreferencesStore(
  storageKey: string,
  storage: ChartSettingsStorage | null,
  defaultUiPreferences: ChartUiPreferences,
): MapStore<ChartUiPreferences> {
  const store = map<ChartUiPreferences>({ ...defaultUiPreferences });
  const binding: UiPreferencesStorageBinding = {
    applyingHydratedValue: false,
    changedBeforeHydration: false,
    defaultUiPreferences,
    hydrated: storage == null,
    listenerAttached: false,
    storage: null,
    storageKey,
  };
  uiPreferencesStorageBindings.set(store, binding);
  ensureUiPreferencesStorageListener(store, binding);
  bindUiPreferencesStorage(store, storage);
  return store;
}

function bindUiPreferencesStorage(
  store: MapStore<ChartUiPreferences>,
  storage: ChartSettingsStorage | null | undefined,
): void {
  const binding = uiPreferencesStorageBindings.get(store);
  if (!binding || !storage || binding.storage === storage) return;
  if (binding.storage) return;

  binding.storage = storage;
  binding.hydrated = false;
  const applyHydratedValue = (raw: string | null): void => {
    binding.hydrated = true;
    if (!binding.changedBeforeHydration) {
      binding.applyingHydratedValue = true;
      store.set(readUiPreferences(raw, binding.defaultUiPreferences));
      binding.applyingHydratedValue = false;
    }
  };

  ensureUiPreferencesStorageListener(store, binding);

  if (binding.changedBeforeHydration) {
    binding.hydrated = true;
    saveUiPreferences(storage, binding.storageKey, store.get());
    return;
  }

  try {
    const result = storage.getItem(getUiPreferencesStorageKey(binding.storageKey));
    if (result && typeof (result as Promise<string | null>).then === 'function') {
      void (result as Promise<string | null>).then(applyHydratedValue, () => {
        binding.hydrated = true;
      });
    } else {
      applyHydratedValue(result as string | null);
    }
  } catch {
    binding.hydrated = true;
  }
}

/**
 * Get or create a chart store for a specific chart key
 */
export function getChartStore(chartKey: string, options: ChartStoreOptions = {}): ChartStore {
  let store = chartStoreCache.get(chartKey);

  if (!store) {
    const defaultUiPreferences = createDefaultChartUiPreferences(options.defaultUiPreferences);
    const storageKey = `${options.storagePrefix ?? DEFAULT_STORAGE_PREFIX}:${chartKey}`;
    const settings = createSettingsStore();
    const { store: currentLayout, read: currentLayoutRead } = options.currentLayoutStorage
      ? createStoredLayoutStore(storageKey, options.currentLayoutStorage)
      : { store: createPersistentLayoutStore(storageKey), read: null };
    const uiPreferences = createUiPreferencesStore(
      storageKey,
      options.uiPreferencesStorage === undefined ? createLocalStorageKeyValueStorage() : options.uiPreferencesStorage,
      defaultUiPreferences,
    );
    const isDirty = atom(false);
    const saveStatus = atom<SaveStatus>('idle');

    // Computed interval in milliseconds
    const intervalMs = computed(settings, (s) => resolutionToMs(s.interval));

    store = {
      settings,
      currentLayout,
      currentLayoutRead,
      uiPreferences,
      isDirty,
      saveStatus,
      intervalMs,
    };

    chartStoreCache.set(chartKey, store);
  } else if (options.uiPreferencesStorage !== undefined) {
    bindUiPreferencesStorage(store.uiPreferences, options.uiPreferencesStorage);
  }

  return store;
}

/**
 * Whether a chart store already exists for this key (i.e. a prior widget with
 * the same chartKey created one). Lets a new widget tell "first time seeing
 * this chart" from "reopening a chart whose interval was already set".
 */
export function hasChartStore(chartKey: string): boolean {
  return chartStoreCache.has(chartKey);
}

/**
 * Drop all cached chart stores. Primarily for test isolation — the cache is
 * process-lifetime, so tests that reuse chartKeys must clear it between runs.
 */
export function clearChartStoreCache(): void {
  chartStoreCache.clear();
}

// ============================================================================
// Convenience Getters (for backwards compatibility)
// ============================================================================

/**
 * Get the settings store for a chart
 * @deprecated Use getChartStore(chartKey).settings instead
 */
export function getChartSettingsAtom(chartKey: string): MapStore<ChartSettings> {
  return getChartStore(chartKey).settings;
}

/**
 * Get the current layout store for a chart
 * @deprecated Use getChartStore(chartKey).currentLayout instead
 */
export function getCurrentLayoutAtom(chartKey: string): MapStore<CurrentLayoutState> {
  return getChartStore(chartKey).currentLayout;
}

/**
 * Get the dirty state atom for a chart
 * @deprecated Use getChartStore(chartKey).isDirty instead
 */
export function getIsDirtyAtom(chartKey: string): WritableAtom<boolean> {
  return getChartStore(chartKey).isDirty;
}

/**
 * Get the save status atom for a chart
 * @deprecated Use getChartStore(chartKey).saveStatus instead
 */
export function getSaveStatusAtom(chartKey: string): WritableAtom<SaveStatus> {
  return getChartStore(chartKey).saveStatus;
}

// ============================================================================
// Store Update Helpers
// ============================================================================

interface MapStoreKeyWriter<Value extends object> {
  setKey(key: keyof Value, value: Value[keyof Value]): void;
}

/**
 * Nanostores 1.5 tightened MapStore.setKey's generic lookup enough that
 * correlated key/value wrappers can fail inference. Keep Tealchart's typed
 * boundary here while preserving setKey's runtime notification semantics.
 */
export function setMapStoreKey<Value extends object, K extends keyof Value>(
  store: MapStore<Value> | null | undefined,
  key: K,
  value: Value[K],
): void {
  if (!store) return;
  (store as unknown as MapStoreKeyWriter<Value>).setKey(key, value);
}

/**
 * Update a single property in the settings store
 */
export function updateChartSetting<K extends keyof ChartSettings>(
  chartKey: string,
  key: K,
  value: ChartSettings[K],
): void {
  const store = getChartStore(chartKey).settings;
  setMapStoreKey(store, key, value);
}

/**
 * Update multiple properties in the settings store
 */
export function updateChartSettings(chartKey: string, updates: Partial<ChartSettings>): void {
  const store = getChartStore(chartKey).settings;
  const current = store.get();
  store.set({ ...current, ...updates });
}

/**
 * Get the current value of a setting
 */
export function getChartSetting<K extends keyof ChartSettings>(chartKey: string, key: K): ChartSettings[K] {
  return getChartStore(chartKey).settings.get()[key];
}

/**
 * Subscribe to a specific setting
 */
export function subscribeToSetting<K extends keyof ChartSettings>(
  chartKey: string,
  key: K,
  callback: (value: ChartSettings[K]) => void,
): () => void {
  const store = getChartStore(chartKey).settings;
  let prevValue = store.get()[key];

  return store.subscribe((settings) => {
    const newValue = settings[key];
    if (newValue !== prevValue) {
      prevValue = newValue;
      callback(newValue);
    }
  });
}

// ============================================================================
// Focus Atoms Compatibility Layer
// ============================================================================

/**
 * Create focus atoms for a specific chart's settings
 * This provides a similar API to the old Jotai focusAtom pattern
 * @deprecated Use getChartStore(chartKey) and direct property access instead
 */
export function createChartFocusAtoms(chartKey: string) {
  const store = getChartStore(chartKey);

  // Create computed stores for individual properties
  const intervalAtom = computed(store.settings, (s) => s.interval);
  const symbolAtom = computed(store.settings, (s) => s.symbol);
  const showVolumeAtom = computed(store.settings, (s) => s.showVolume);
  const showIndicatorOutputAxisLabelsAtom = computed(store.settings, (s) => s.showIndicatorOutputAxisLabels);
  const volumeHeightAtom = computed(store.settings, (s) => s.volumeHeight);
  const chartTypeAtom = computed(store.settings, (s) => s.chartType);
  const autoScaleAtom = computed(store.settings, (s) => s.autoScale);
  const viewportAtom = computed(store.settings, (s) => s.viewport);
  const indicatorsAtom = computed(store.settings, (s) => s.indicators);

  return {
    /** Base settings store */
    settingsAtom: store.settings,

    /** Current layout store (separate from settings) */
    currentLayoutAtom: store.currentLayout,

    /** Dirty state atom (not persisted) - true when there are unsaved changes */
    isDirtyAtom: store.isDirty,

    /** Save status atom (not persisted) - tracks save operation state */
    saveStatusAtom: store.saveStatus,

    /** Interval/timeframe computed store */
    intervalAtom,

    /** Symbol computed store */
    symbolAtom,

    /** Show volume toggle computed store */
    showVolumeAtom,

    /** Indicator output axis labels toggle computed store */
    showIndicatorOutputAxisLabelsAtom,

    /** Volume height computed store */
    volumeHeightAtom,

    /** Chart type computed store */
    chartTypeAtom,

    /** Auto scale computed store */
    autoScaleAtom,

    /** Viewport computed store */
    viewportAtom,

    /** Indicators array computed store */
    indicatorsAtom,

    // Setters for individual properties
    setInterval: (value: ResolutionString) => updateChartSetting(chartKey, 'interval', value),
    setSymbol: (value: string) => updateChartSetting(chartKey, 'symbol', value),
    setShowVolume: (value: boolean) => updateChartSetting(chartKey, 'showVolume', value),
    setShowIndicatorOutputAxisLabels: (value: boolean) =>
      updateChartSetting(chartKey, 'showIndicatorOutputAxisLabels', value),
    setVolumeHeight: (value: number) => updateChartSetting(chartKey, 'volumeHeight', value),
    setChartType: (value: 'candle' | 'line' | 'area') => updateChartSetting(chartKey, 'chartType', value),
    setAutoScale: (value: boolean) => updateChartSetting(chartKey, 'autoScale', value),
    setViewport: (value: ChartSettings['viewport']) => updateChartSetting(chartKey, 'viewport', value),
    setIndicators: (value: IndicatorInstance[]) => updateChartSetting(chartKey, 'indicators', value),
  };
}

// ============================================================================
// Derived Stores
// ============================================================================

/**
 * Create a computed store that returns interval in milliseconds
 * @deprecated Use getChartStore(chartKey).intervalMs instead
 */
export function createIntervalMsAtom(chartKey: string) {
  return getChartStore(chartKey).intervalMs;
}

/**
 * Convert resolution string to milliseconds
 * TradingView-style resolutions:
 * - "5" = 5 minutes (no suffix means minutes)
 * - "60" = 60 minutes = 1 hour
 * - "1H" = 1 hour
 * - "1D" = 1 day
 * - "1W" = 1 week
 */
export function resolutionToMs(resolution: ResolutionString): number {
  const num = parseInt(resolution, 10) || 1;
  const unit = resolution.replace(/[0-9]/g, '');

  switch (unit) {
    case 's':
    case 'S':
      return num * 1000;
    case '': // Minutes (no suffix) - TradingView standard
    case 'm': // Lenient fallback for host timeframe strings such as "1m".
      return num * 60 * 1000;
    case 'h':
    case 'H':
      return num * 60 * 60 * 1000;
    case 'd':
    case 'D':
      return num * 24 * 60 * 60 * 1000;
    case 'w':
    case 'W':
      return num * 7 * 24 * 60 * 60 * 1000;
    case 'M':
      return num * 30 * 24 * 60 * 60 * 1000;
    default:
      return num * 60 * 1000; // Default to minutes for unknown suffixes
  }
}

// ============================================================================
// Available Timeframes
// ============================================================================

export interface TimeframeOption {
  value: ResolutionString;
  label: string;
  shortLabel: string;
  group: TimeframeGroup;
  defaultFavorite?: boolean;
}

export type TimeframeGroup = 'seconds' | 'minutes' | 'hours' | 'days';

export interface TimeframeGroupDefinition {
  value: TimeframeGroup;
  label: string;
}

export const TIMEFRAME_GROUPS: TimeframeGroupDefinition[] = [
  { value: 'seconds', label: 'Seconds' },
  { value: 'minutes', label: 'Minutes' },
  { value: 'hours', label: 'Hours' },
  { value: 'days', label: 'Days' },
];

export const AVAILABLE_TIMEFRAMES: TimeframeOption[] = [
  { value: '1S' as ResolutionString, label: '1 second', shortLabel: '1s', group: 'seconds' },
  { value: '5S' as ResolutionString, label: '5 seconds', shortLabel: '5s', group: 'seconds' },
  { value: '15S' as ResolutionString, label: '15 seconds', shortLabel: '15s', group: 'seconds' },
  { value: '30S' as ResolutionString, label: '30 seconds', shortLabel: '30s', group: 'seconds' },
  { value: '1' as ResolutionString, label: '1 minute', shortLabel: '1m', group: 'minutes', defaultFavorite: true },
  { value: '3' as ResolutionString, label: '3 minutes', shortLabel: '3m', group: 'minutes', defaultFavorite: true },
  { value: '5' as ResolutionString, label: '5 minutes', shortLabel: '5m', group: 'minutes', defaultFavorite: true },
  { value: '15' as ResolutionString, label: '15 minutes', shortLabel: '15m', group: 'minutes', defaultFavorite: true },
  { value: '30' as ResolutionString, label: '30 minutes', shortLabel: '30m', group: 'minutes', defaultFavorite: true },
  { value: '60' as ResolutionString, label: '1 hour', shortLabel: '1h', group: 'hours', defaultFavorite: true },
  { value: '120' as ResolutionString, label: '2 hours', shortLabel: '2h', group: 'hours', defaultFavorite: true },
  { value: '240' as ResolutionString, label: '4 hours', shortLabel: '4h', group: 'hours', defaultFavorite: true },
  { value: '360' as ResolutionString, label: '6 hours', shortLabel: '6h', group: 'hours' },
  { value: '480' as ResolutionString, label: '8 hours', shortLabel: '8h', group: 'hours' },
  { value: '720' as ResolutionString, label: '12 hours', shortLabel: '12h', group: 'hours' },
  { value: '1D' as ResolutionString, label: '1 day', shortLabel: '1D', group: 'days' },
  { value: '3D' as ResolutionString, label: '3 days', shortLabel: '3D', group: 'days' },
  { value: '1W' as ResolutionString, label: '1 week', shortLabel: '1W', group: 'days' },
  { value: '1M' as ResolutionString, label: '1 month', shortLabel: '1M', group: 'days' },
];

export const DEFAULT_FAVORITE_TIMEFRAME_VALUES = AVAILABLE_TIMEFRAMES.filter(
  (timeframe) => timeframe.defaultFavorite,
).map((timeframe) => timeframe.value);

export function filterTimeframesBySupportedResolutions(
  supportedResolutions: readonly ResolutionString[] | readonly string[] | null | undefined,
  timeframes: readonly TimeframeOption[] = AVAILABLE_TIMEFRAMES,
): TimeframeOption[] {
  if (!supportedResolutions || supportedResolutions.length === 0) return [...timeframes];
  const supported = new Set(supportedResolutions);
  const filtered = timeframes.filter((timeframe) => supported.has(timeframe.value));
  return filtered.length > 0 ? filtered : [...timeframes];
}

export function getDefaultFavoriteTimeframeValues(
  supportedResolutions?: readonly ResolutionString[] | readonly string[] | null,
): ResolutionString[] {
  const supported = filterTimeframesBySupportedResolutions(supportedResolutions);
  const favorites = supported.filter((timeframe) => timeframe.defaultFavorite).map((timeframe) => timeframe.value);
  return favorites.length > 0 ? favorites : supported.map((timeframe) => timeframe.value);
}

/**
 * Short display label for a resolution, including custom ones (`45` -> `45m`,
 * `180` -> `3h`, `2D`, `10S` -> `10s`). Unrecognised strings are returned as-is.
 */
export function getResolutionLabel(resolution: ResolutionString): string {
  const option = AVAILABLE_TIMEFRAMES.find((tf) => tf.value === resolution);
  if (option) return option.shortLabel;
  const minutes = /^\d+$/.test(resolution) ? Number(resolution) : 0;
  if (minutes > 0) return minutes % 60 === 0 ? `${minutes / 60}h` : `${minutes}m`;
  // A bare unit is one of it: `D` is `1D`.
  const suffixed = resolution.match(/^(\d*)([SDWM])$/);
  if (!suffixed || suffixed[1] === '0') return resolution;
  const unit = suffixed[2] === 'S' ? 's' : suffixed[2];
  return `${suffixed[1] || '1'}${unit}`;
}

// ============================================================================
// Price Formatting Utilities
// ============================================================================

/**
 * Get number of decimal places from a precision value
 * E.g., 0.00001 -> 5, 0.01 -> 2, 0.1 -> 1
 *
 * This is equivalent to @tealstreet/math's getSigDigitsFromPrecision
 */
export function getDecimalPlacesFromPrecision(precision: number): number {
  if (precision <= 0 || !Number.isFinite(precision)) return 2;
  if (precision >= 1) return 0;

  let strNum = precision.toString();

  // Handle scientific notation (e.g., 1e-8)
  if (strNum.includes('e')) {
    const parts = strNum.split('e');
    const exp = parseInt(parts[1], 10);
    if (exp < 0) {
      // For negative exponents, the decimal places = -exp + (digits after decimal in mantissa)
      const mantissa = parts[0];
      const decimalIdx = mantissa.indexOf('.');
      const mantissaDecimals = decimalIdx >= 0 ? mantissa.length - decimalIdx - 1 : 0;
      return -exp + mantissaDecimals;
    }
    return 0;
  }

  // Count decimal places directly
  const decimalIdx = strNum.indexOf('.');
  if (decimalIdx < 0) return 0;

  // Count non-zero significant digits after decimal
  const afterDecimal = strNum.slice(decimalIdx + 1);
  return afterDecimal.length;
}

/**
 * Format a price with the given precision
 */
export function formatPriceWithPrecision(price: number, precision: number): string {
  const decimals = getDecimalPlacesFromPrecision(precision);
  return formatPriceWithDecimalPlaces(price, decimals);
}
