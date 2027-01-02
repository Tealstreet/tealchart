/**
 * The entry of the built package, for apps outside this repository. It needs no React.
 * Everything exported here is public API; the source entry (`src/index.ts`) exports far more.
 */

import type { TealchartWidget } from '../TealchartWidget';
import type { TealchartWidgetOptions } from '../types';

import { createTealchartWidget as createWidget } from '../TealchartWidget';

/** Creates a chart in `options.container`. Its browser storage keys start with `tealchart:` unless told otherwise. */
export function createTealchartWidget(options: TealchartWidgetOptions): TealchartWidget {
  return createWidget({ ...options, storagePrefix: options.storagePrefix ?? 'tealchart' });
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
export { createLocalStorageSaveLoadAdapter, StorageSaveLoadAdapter } from '../transformer/storageSaveLoadAdapter';
export type { StorageSaveLoadAdapterOptions, TealchartKeyValueStorage } from '../transformer/storageSaveLoadAdapter';
export type { ISaveLoadAdapter, StudyTemplateData, StudyTemplateMetaInfo } from '../transformer/saveLoadIntegration';
export type { TvChartData } from '../transformer/types';
