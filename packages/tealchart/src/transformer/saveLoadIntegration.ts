/**
 * SaveLoad Integration
 *
 * High-level API for saving and loading Custom Chart layouts
 * via the TradingView SaveLoadAdapter infrastructure.
 */

import type { ChartSettings } from '../state/chartState';
import type { TransformResult, TvChartData } from './types';

import { keepStoredMarketDrawings } from '../drawings/marketDrawings';
import { withTimeLimit } from '../utils/timeLimit';
import { fromTvFormat } from './fromTvFormat';
import {
  dropLayoutWrites,
  readAfterLayoutWrites,
  renameInLayoutWriteOrder,
  updateInLayoutWriteOrder,
} from './layoutWriteOrder';
import { CURRENT_VERSION, migrateSettings } from './migrations';
import { toTvFormat } from './toTvFormat';

// ============================================================================
// Types
// ============================================================================

/**
 * Minimal interface for SaveLoadAdapter
 * Matches the subset of methods we need from the full TradingView adapter
 */
export interface ISaveLoadAdapter {
  saveChart(chartData: TvChartData): Promise<string>;
  /**
   * Rewrites a saved layout from its stored content, with no other write in between.
   * Rejects, writing nothing, when the layout is gone or `build` throws. Without it an
   * update is a separate read and save.
   */
  updateChart?(chartId: string | number, build: (content: string) => TvChartData): Promise<string>;
  getChartContent(chartId: string | number): Promise<string>;
  /** With `isTealchart` the chart does not read each layout just to find out whether it wrote it. */
  getAllCharts(): Promise<Array<{ id: string | number; name: string; symbol: string; isTealchart?: boolean }>>;
  removeChart(id: string | number): Promise<void>;
  /**
   * Calls back when a layout changed elsewhere, and returns how to stop. A chart that shows it takes the change
   * in once it has no unsaved edits, and leaves the view as it is.
   */
  onChartChanged?(listener: (change: ChangedLayout) => void): () => void;
  // TradingView's study-template methods, unchanged. Optional: an adapter
  // without all four simply has no indicator templates.
  getAllStudyTemplates?(): Promise<StudyTemplateMetaInfo[]>;
  saveStudyTemplate?(studyTemplateData: StudyTemplateData): Promise<void>;
  removeStudyTemplate?(studyTemplateInfo: StudyTemplateMetaInfo): Promise<void>;
  /** TradingView types this as a string; a jsonb-backed host may hand back the parsed object. */
  getStudyTemplateContent?(studyTemplateInfo: StudyTemplateMetaInfo): Promise<string | Record<string, unknown>>;
}

export interface ChangedLayout {
  chartId: string;
  /** What is stored now, or null when it is gone. Saves build on it only after `accept`. */
  read(): Promise<{ content: string; accept(): void } | null>;
}

/** Mirrors TradingView's `StudyTemplateMetaInfo`. */
export interface StudyTemplateMetaInfo {
  name: string;
}

/** Mirrors TradingView's `StudyTemplateData`: `content` is the JSON-encoded template. */
export interface StudyTemplateData {
  name: string;
  content: string;
}

export type StudyTemplateSaveLoadAdapter = ISaveLoadAdapter &
  Required<
    Pick<
      ISaveLoadAdapter,
      'getAllStudyTemplates' | 'saveStudyTemplate' | 'removeStudyTemplate' | 'getStudyTemplateContent'
    >
  >;

/** True when the adapter implements all four study-template methods. */
export function supportsStudyTemplates(
  adapter: ISaveLoadAdapter | null | undefined,
): adapter is StudyTemplateSaveLoadAdapter {
  return Boolean(
    adapter &&
    typeof adapter.getAllStudyTemplates === 'function' &&
    typeof adapter.saveStudyTemplate === 'function' &&
    typeof adapter.removeStudyTemplate === 'function' &&
    typeof adapter.getStudyTemplateContent === 'function',
  );
}

/**
 * Layout metadata for listing saved layouts
 */
export interface LayoutMetadata {
  id: string | number;
  name: string;
  symbol: string;
  isTealchart: boolean;
}

// ============================================================================
// Save Functions
// ============================================================================

/**
 * Save Custom Chart layout via TV adapter
 *
 * @param settings - Custom Chart settings to save
 * @param layoutName - Name for the saved layout
 * @param adapter - SaveLoadAdapter instance
 * @returns Chart ID assigned by the adapter
 */
export async function saveTealchartLayout(
  settings: ChartSettings,
  layoutName: string,
  adapter: ISaveLoadAdapter,
): Promise<string> {
  // Transform to TV format
  const tvData = toTvFormat(settings, layoutName);

  // Save via adapter
  const chartId = await adapter.saveChart(tvData);

  return chartId;
}

/**
 * Update an existing layout. Settings without `marketDrawings` come from a host that
 * does not track other markets, so the stored drawings of those markets are kept. It
 * rejects without writing when they cannot be read.
 *
 * @param chartId - Existing chart ID to update
 * @param settings - New settings
 * @param layoutName - Name for the layout
 * @param adapter - SaveLoadAdapter instance
 * @param onRepeat - Told when this save is sent again, as an older one was answered late and may cover it
 */
export async function updateTealchartLayout(
  chartId: string,
  settings: ChartSettings,
  layoutName: string,
  adapter: ISaveLoadAdapter,
  onRepeat?: (answer: Promise<unknown>) => void,
): Promise<string> {
  const build = (content: string) => {
    const next = settings.marketDrawings ? settings : keepStoredMarketDrawings(settings, readStoredLayout(content));
    return { ...toTvFormat(next, layoutName), id: chartId };
  };
  const write = async () => {
    if (adapter.updateChart) return adapter.updateChart(chartId, build);
    return adapter.saveChart(build(settings.marketDrawings ? '' : await adapter.getChartContent(chartId)));
  };
  return updateInLayoutWriteOrder(adapter, chartId, { write, onRepeat });
}

/** Renames a saved layout, keeping its stored content. Rejects without writing when that is unreadable. */
export async function renameTealchartLayout(
  chartId: string,
  layoutName: string,
  adapter: ISaveLoadAdapter,
): Promise<string> {
  const build = (content: string) => ({ ...toTvFormat(readStoredLayout(content), layoutName), id: chartId });
  return renameInLayoutWriteOrder(adapter, chartId, async () => {
    if (adapter.updateChart) return adapter.updateChart(chartId, build);
    return adapter.saveChart(build(await adapter.getChartContent(chartId)));
  });
}

// ============================================================================
// Load Functions
// ============================================================================

/**
 * Load a layout as Custom Chart settings
 *
 * @param chartId - Chart ID to load
 * @param adapter - SaveLoadAdapter instance
 * @returns Transform result with settings and warnings
 */
export async function loadAsTealchart(
  chartId: string | number,
  adapter: ISaveLoadAdapter,
): Promise<TransformResult<ChartSettings>> {
  return parseLayout(await adapter.getChartContent(chartId));
}

/**
 * A picked layout and its name, read once the writes to it have been answered.
 * With `limitMs`, each request has that long to answer.
 */
export async function readPickedLayout(
  layoutId: string | number,
  adapter: ISaveLoadAdapter,
  limitMs?: number,
): Promise<{ layoutName: string; result: TransformResult<ChartSettings> }> {
  const answer = <T>(request: Promise<T>) => (limitMs ? withTimeLimit(request, limitMs) : request);
  return readAfterLayoutWrites(adapter, layoutId, async () => {
    const charts = await answer(adapter.getAllCharts());
    const layoutName = charts.find(({ id }) => String(id) === String(layoutId))?.name || 'Untitled';
    return { layoutName, result: await answer(loadAsTealchart(layoutId, adapter)) };
  });
}

/** Stored settings for a rewrite, which must never be built from fallback defaults. */
function readStoredLayout(content: string): ChartSettings {
  const { data, warnings, contentUnavailable } = parseLayout(content);
  if (contentUnavailable) throw new Error(`Saved layout was not changed: ${warnings.join('; ')}`);
  return data;
}

/** The settings in a layout's stored content. */
export function parseLayout(content: string): TransformResult<ChartSettings> {
  if (!content) {
    return {
      data: getEmptySettings(),
      warnings: ['Layout not found or empty'],
      contentUnavailable: true,
    };
  }

  // Transform from TV format
  const result = fromTvFormat(content);

  // Apply any pending migrations
  result.data = migrateSettings(result.data);

  return result;
}

/**
 * Check if a layout was created by Custom Chart
 *
 * @param chartId - Chart ID to check
 * @param adapter - SaveLoadAdapter instance
 */
export async function isTealchartLayout(chartId: string | number, adapter: ISaveLoadAdapter): Promise<boolean> {
  try {
    const content = await adapter.getChartContent(chartId);
    if (!content) return false;

    const parsed = JSON.parse(content);
    return parsed._tealstreetTealchart === true;
  } catch {
    return false;
  }
}

// ============================================================================
// List Functions
// ============================================================================

/**
 * Get all saved layouts with metadata
 *
 * @param adapter - SaveLoadAdapter instance
 * @returns Array of layout metadata
 */
export async function getAllLayouts(adapter: ISaveLoadAdapter): Promise<LayoutMetadata[]> {
  const charts = await adapter.getAllCharts();

  const layouts: LayoutMetadata[] = [];

  for (const chart of charts) {
    // Try to determine if it's a custom chart layout
    // This is a lightweight check - we don't parse the full content
    const isCustom = chart.isTealchart ?? (await isTealchartLayout(chart.id, adapter).catch(() => false));

    layouts.push({
      id: chart.id,
      name: chart.name,
      symbol: chart.symbol,
      isTealchart: isCustom,
    });
  }

  return layouts;
}

// ============================================================================
// Delete Functions
// ============================================================================

/**
 * Delete a saved layout
 *
 * @param chartId - Chart ID to delete
 * @param adapter - SaveLoadAdapter instance
 */
export async function deleteLayout(chartId: string | number, adapter: ISaveLoadAdapter): Promise<void> {
  const endDelete = dropLayoutWrites(adapter, chartId);
  try {
    await adapter.removeChart(chartId);
  } catch (error) {
    endDelete(false);
    throw error;
  }
  endDelete(true);
}

// ============================================================================
// Utility Functions
// ============================================================================

/**
 * Get empty settings for error cases
 */
function getEmptySettings(): ChartSettings {
  return {
    symbol: 'BTCUSDT',
    interval: '60' as any,
    showVolume: true,
    showIndicatorOutputAxisLabels: true,
    volumeHeight: 0.2,
    chartType: 'candle',
    autoScale: true,
    indicators: [],
    version: CURRENT_VERSION,
  };
}

/**
 * Migrate localStorage custom chart data to Supabase
 * Call this on app initialization to sync old local data
 *
 * @param localStorageKey - Key used for localStorage (e.g., 'tealstreet:tealchart:main')
 * @param adapter - SaveLoadAdapter instance
 * @returns True if migration occurred, false if no data to migrate
 */
export async function migrateFromLocalStorage(
  localStorageKey: string,
  layoutName: string,
  adapter: ISaveLoadAdapter,
): Promise<{ migrated: boolean; chartId?: string }> {
  if (typeof window === 'undefined') {
    return { migrated: false };
  }

  try {
    const stored = localStorage.getItem(localStorageKey);
    if (!stored) {
      return { migrated: false };
    }

    const settings = JSON.parse(stored) as ChartSettings;

    // Check if already migrated (we mark it after successful save)
    const migratedKey = `${localStorageKey}:migrated`;
    if (localStorage.getItem(migratedKey) === 'true') {
      return { migrated: false };
    }

    // Migrate settings to current version
    const migratedSettings = migrateSettings(settings);

    // Save to Supabase via adapter
    const chartId = await saveTealchartLayout(migratedSettings, layoutName, adapter);

    // Mark as migrated
    localStorage.setItem(migratedKey, 'true');

    return { migrated: true, chartId };
  } catch (e) {
    return { migrated: false };
  }
}
