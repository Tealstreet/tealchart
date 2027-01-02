/** The one place that takes the chart from its package. The package's main entry also needs React, which this page does not use. */
import type { ChartSettings } from '@tealstreet/tealchart/src/state/chartState';
import type { TealchartWidget } from '@tealstreet/tealchart/src/TealchartWidget';
import type { TvChartData } from '@tealstreet/tealchart/src/transformer/types';

export { createTealchartWidget } from '@tealstreet/tealchart/src/TealchartWidget';
export type { DatafeedBar, IBasicDataFeed, LibrarySymbolInfo, ResolutionString } from '@tealstreet/tealchart/src/types';
export { getChartStore } from '@tealstreet/tealchart/src/state/chartState';
export type { ISaveLoadAdapter } from '@tealstreet/tealchart/src/transformer/saveLoadIntegration';
export type { TvChartData } from '@tealstreet/tealchart/src/transformer/types';
export { DEFAULT_LAYOUT_NAME } from '@tealstreet/tealchart/src/layoutDefaults';

let writeLayout: ((settings: ChartSettings, name: string) => TvChartData) | undefined;

/** Loads what `exportLayout` needs. The chart loads the same code with its first save. */
export async function prepareExport(): Promise<void> {
  writeLayout = (await import('@tealstreet/tealchart/src/transformer/toTvFormat')).toTvFormat;
}

/**
 * All that the chart would save, at once. The chart itself saves some time after a change, and drops that when it is
 * removed. It has no public way for this yet, so this reads what its own save reads.
 */
export function exportLayout(widget: TealchartWidget, name: string): TvChartData | undefined {
  const settings = (widget as unknown as { _getCurrentSettings(): ChartSettings })._getCurrentSettings();
  return writeLayout?.(settings, name);
}
