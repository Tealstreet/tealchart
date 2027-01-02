/**
 * The entry of the built package, for apps outside this repository. It needs no React.
 * Everything exported here is public API; the source entry (`src/index.ts`) exports far more.
 */

import type { TealchartWidget } from '../TealchartWidget';
import type { TealchartWidgetOptions } from '../types';
import type { TealchartStore } from './store';

import { createTealchartWidget as createWidget } from '../TealchartWidget';
import { createStoreAdapter } from './store';

const STORE_AUTO_SAVE_DELAY_SECONDS = 1;

export interface TealchartOptions extends TealchartWidgetOptions {
  /** Where layouts and indicator templates are kept. Without it they stay in this browser. */
  store?: TealchartStore;
}

/** Creates a chart in `options.container`. Its browser storage keys start with `tealchart:` unless told otherwise. */
export function createTealchartWidget({ store, ...options }: TealchartOptions): TealchartWidget {
  return createWidget({
    ...options,
    storagePrefix: options.storagePrefix ?? 'tealchart',
    ...(store && {
      save_load_adapter: createStoreAdapter(store),
      settingsStorage: options.settingsStorage ?? store.settings,
      auto_save_delay: options.auto_save_delay ?? STORE_AUTO_SAVE_DELAY_SECONDS,
    }),
  });
}

export type { TealchartWidget } from '../TealchartWidget';
export type { TealchartApi } from '../TealchartApi';

// Data feed
export type {
  Bar,
  DatafeedBar,
  DatafeedConfiguration,
  HistoryCallback,
  IBasicDataFeed,
  LibrarySymbolInfo,
  PeriodParams,
  ResolutionString,
  ResolveCallback,
  SearchSymbolsCallback,
  SubscribeBarsCallback,
} from '../types';

// Widget
export type { TealchartWidgetOptions, WidgetEvent, WidgetEventMap } from '../types';

// Theme
export { DARK_CHART_THEME, LIGHT_CHART_THEME } from '../theme';
export type { ChartTheme, ChartThemeInput } from '../theme';

// Saved layouts
export type { ChartSettingsStorage } from '../state/chartState';
export { StoreConflictError } from '../transformer/storeConflict';
export type { ItemToSave, StoredEntry, StoredItem, StoredKind, TealchartStore } from './store';
export { createLocalStorageSaveLoadAdapter, StorageSaveLoadAdapter } from '../transformer/storageSaveLoadAdapter';
export type { StorageSaveLoadAdapterOptions, TealchartKeyValueStorage } from '../transformer/storageSaveLoadAdapter';
export type { ISaveLoadAdapter, StudyTemplateData, StudyTemplateMetaInfo } from '../transformer/saveLoadIntegration';
export type { TvChartData } from '../transformer/types';
