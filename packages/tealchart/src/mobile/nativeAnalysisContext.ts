import type { AnalysisContextReadResult, AnalysisTimeRange } from '../analysis/types';
import type { ChartWidgetCore } from '../core/ChartWidgetCore';

export function readNativeAnalysisContext({
  core,
  disposed,
  currentSymbol,
  currentInterval,
  requestedSymbol,
  requestedInterval,
  pendingProps,
  renderBlocked,
  readVisibleRange,
}: {
  core: Pick<ChartWidgetCore, 'getAnalysisContext'> | null;
  disposed: boolean;
  currentSymbol: string;
  currentInterval: string;
  requestedSymbol: string;
  requestedInterval: string;
  pendingProps: boolean;
  renderBlocked: boolean;
  /** Read only when the caller needs it: each read is a synchronous UI-runtime call (TEAL-447). */
  readVisibleRange?: () => AnalysisTimeRange;
}): AnalysisContextReadResult {
  if (disposed) return { status: 'unavailable', reason: 'disposed' };
  if (pendingProps || currentSymbol !== requestedSymbol || currentInterval !== requestedInterval)
    return { status: 'unavailable', reason: 'stale-market' };
  if (renderBlocked) return { status: 'unavailable', reason: 'loading' };
  return core?.getAnalysisContext(readVisibleRange?.()) ?? { status: 'unavailable', reason: 'no-data' };
}
