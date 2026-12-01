/**
 * Light web entry for the chart loader: a host can show it before the chart
 * bundle itself has loaded. Native hosts import `NativeTealchartLoader` from
 * `@tealstreet/tealchart/native` instead.
 */

export { TealchartLoader } from './TealchartLoader';
export type { TealchartLoaderProps } from './TealchartLoader';
export {
  TEALCHART_LOADER_LABEL,
  resolveTealchartLoaderPhase,
  resolveTealchartLoaderTheme,
} from './tealchartLoaderModel';
export type { TealchartLoaderPhase, TealchartLoaderThemeInput } from './tealchartLoaderModel';
