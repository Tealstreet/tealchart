/**
 * useTealchartCore - React hook wrapper for ChartWidgetCore
 *
 * Provides reactive state management for chart data.
 * Works on both web (React) and mobile (React Native).
 */

import type { Bar, IBasicDataFeed, UnifiedPaneLayout } from '../types';
import type { ChartWidgetBarsChangedContext, ChartWidgetDataContext, IIndicatorManager } from './ChartWidgetCore';
import type { HistoryBackfillDirection, HistoryBackfillRequestHint } from './historyBackfill';
import type { ScheduleFramePublication } from './useFramePublication';

import { useCallback, useEffect, useLayoutEffect, useReducer, useRef } from 'react';

import { TIME_AXIS_HEIGHT } from '../types';
import { normalizeResolution } from '../utils/normalizeResolution';
import { ChartWidgetCore } from './ChartWidgetCore';

// Force re-render helper
function useForceUpdate() {
  const [, forceUpdate] = useReducer((x: number) => x + 1, 0);
  return forceUpdate;
}

export interface UseTealchartCoreOptions {
  /** Datafeed for fetching bars - when undefined, hook is disabled (no-op) */
  datafeed?: IBasicDataFeed;
  symbol: string;
  interval?: string;
  indicatorManager?: IIndicatorManager;
  realtimeUpdateThrottleMs?: number;
  /** The view's shared render boundary; ingestion and host callbacks remain synchronous. */
  schedulePublication?: ScheduleFramePublication;
  onSymbolChange?: (symbol: string) => void;
  onIntervalChange?: (interval: string) => void;
  /**
   * Called with the newest bar on every emit, before React hears of it. Returning true
   * says the caller painted it live, which lets a tick that only moved that bar skip React.
   */
  onLatestBar?: (bar: Bar | null, context: ChartWidgetBarsChangedContext) => boolean | void;
}

export interface TealchartCoreState {
  bars: Bar[];
  barsContext: ChartWidgetBarsChangedContext | null;
  isLoading: boolean;
  isLoadingMoreBars: boolean;
  /** The current symbol and interval's last load failed, and nothing has retried it since. */
  loadFailed: boolean;
  /** The datafeed source the core last switched to under an unchanged symbol (AGT-136). */
  sourceIdentity: string | undefined;
  symbol: string;
  interval: string;
  unifiedLayout: UnifiedPaneLayout;
}

export interface TealchartCoreActions {
  setSymbol: (symbol: string) => void;
  setInterval: (interval: string) => void;
  setIndicatorManager: (manager: IIndicatorManager) => void;
  requestMoreBars: (direction: HistoryBackfillDirection, hint?: HistoryBackfillRequestHint) => void;
}

export type UseTealchartCoreReturn = TealchartCoreState &
  TealchartCoreActions & {
    core: ChartWidgetCore | null;
    /** Whether the hook is enabled (datafeed was provided) */
    enabled: boolean;
  };

// Default empty pane layout for disabled state
const EMPTY_PANE_LAYOUT: UnifiedPaneLayout = {
  panes: [
    {
      id: 'main',
      type: 'main',
      heightRatio: 1.0,
      yMin: 0,
      yMax: 0,
      fixedRange: false,
    },
  ],
  timeAxisHeight: TIME_AXIS_HEIGHT,
};

type TealchartCoreStateAction =
  | {
      type: 'barsChanged';
      bars: Bar[];
      context: ChartWidgetBarsChangedContext;
    }
  | {
      type: 'loadingChanged';
      loading: boolean;
      context: ChartWidgetDataContext;
    }
  | {
      type: 'loadFailed';
      context: ChartWidgetDataContext;
    }
  | {
      type: 'sourceChanged';
      source: string | undefined;
    }
  | {
      type: 'loadingMoreBarsChanged';
      loading: boolean;
      context: ChartWidgetDataContext;
    }
  | {
      type: 'symbolChanged';
      symbol: string;
    }
  | {
      type: 'intervalChanged';
      interval: string;
    }
  | {
      type: 'controlledDataContextChanged';
      symbol: string;
      interval: string;
    };

export function dataContextMatches(state: TealchartCoreState, context: ChartWidgetDataContext): boolean {
  return state.symbol === context.symbol && state.interval === context.interval;
}

export interface DispatchedCoreBars {
  interval: string;
  lastTime: number | undefined;
  length: number;
  requestId: number;
  symbol: string;
}

export function describeDispatchedCoreBars(
  bars: readonly Bar[],
  context: ChartWidgetBarsChangedContext,
): DispatchedCoreBars {
  return {
    interval: context.interval,
    lastTime: bars[bars.length - 1]?.time,
    length: bars.length,
    requestId: context.requestId,
    symbol: context.symbol,
  };
}

/** Only a realtime tick that moved the already-committed last bar, and was painted live, skips React. */
export function shouldSkipCoreBarsDispatch({
  bars,
  context,
  lastDispatched,
  paintedLive,
}: {
  bars: readonly Bar[];
  context: ChartWidgetBarsChangedContext;
  lastDispatched: DispatchedCoreBars | null;
  paintedLive: boolean;
}): boolean {
  if (!paintedLive || context.source !== 'realtime' || !lastDispatched) return false;
  const next = describeDispatchedCoreBars(bars, context);
  return (
    next.lastTime !== undefined &&
    next.lastTime === lastDispatched.lastTime &&
    next.length === lastDispatched.length &&
    next.requestId === lastDispatched.requestId &&
    next.symbol === lastDispatched.symbol &&
    next.interval === lastDispatched.interval
  );
}

export function tealchartCoreStateReducer(
  state: TealchartCoreState,
  action: TealchartCoreStateAction,
): TealchartCoreState {
  switch (action.type) {
    case 'barsChanged':
      if (!dataContextMatches(state, action.context)) return state;
      return {
        ...state,
        bars: [...action.bars],
        barsContext: action.context,
      };
    case 'loadingChanged':
      if (!dataContextMatches(state, action.context)) return state;
      return {
        ...state,
        isLoading: action.loading,
        loadFailed: action.loading ? false : state.loadFailed,
      };
    case 'loadFailed':
      if (!dataContextMatches(state, action.context)) return state;
      return {
        ...state,
        loadFailed: true,
      };
    case 'sourceChanged':
      return {
        ...state,
        sourceIdentity: action.source,
        isLoading: true,
        isLoadingMoreBars: false,
        loadFailed: false,
      };
    case 'loadingMoreBarsChanged':
      if (!dataContextMatches(state, action.context)) return state;
      return {
        ...state,
        isLoadingMoreBars: action.loading,
      };
    case 'symbolChanged':
      return {
        ...state,
        symbol: action.symbol,
        isLoading: true,
        isLoadingMoreBars: false,
        loadFailed: false,
      };
    case 'intervalChanged':
      return {
        ...state,
        interval: action.interval,
        isLoading: true,
        isLoadingMoreBars: false,
        loadFailed: false,
      };
    case 'controlledDataContextChanged':
      return {
        ...state,
        symbol: action.symbol,
        interval: action.interval,
        isLoading: true,
        isLoadingMoreBars: false,
        loadFailed: false,
      };
    default:
      return state;
  }
}

/**
 * React hook that wraps ChartWidgetCore for reactive state management.
 *
 * When datafeed is undefined, the hook is disabled and returns empty state.
 * This allows the hook to be called unconditionally while supporting controlled mode.
 *
 * Usage:
 * ```tsx
 * const { bars, isLoading, setSymbol, setInterval, core, enabled } = useTealchartCore({
 *   datafeed,
 *   symbol: 'BTC/USDT',
 *   interval: '15',
 * });
 *
 * // In controlled mode (no datafeed), use bars from props instead
 * const effectiveBars = enabled ? bars : controlledBars;
 * ```
 */
export function useTealchartCore(options: UseTealchartCoreOptions): UseTealchartCoreReturn {
  const immediateForceUpdate = useForceUpdate();
  const forceUpdate = options.schedulePublication ?? immediateForceUpdate;
  const coreRef = useRef<ChartWidgetCore | null>(null);
  const lastIntervalPropRef = useRef(options.interval);
  const lastSymbolPropRef = useRef(options.symbol);
  const onLatestBarRef = useRef(options.onLatestBar);
  onLatestBarRef.current = options.onLatestBar;
  const lastDispatchedBarsRef = useRef<DispatchedCoreBars | null>(null);

  // Whether the hook is enabled (datafeed provided)
  const enabled = !!options.datafeed;

  const [immediateCoreState, dispatchImmediateCoreState] = useReducer(tealchartCoreStateReducer, {
    bars: [],
    barsContext: null,
    isLoading: enabled,
    isLoadingMoreBars: false,
    loadFailed: false,
    sourceIdentity: undefined,
    symbol: options.symbol,
    interval: normalizeResolution(options.interval, '1h'),
    unifiedLayout: EMPTY_PANE_LAYOUT,
  });
  const pendingCoreState = useRef(immediateCoreState);
  const publishedCoreState = useRef(immediateCoreState);
  const publishCoreState = useCallback(() => {
    publishedCoreState.current = pendingCoreState.current;
  }, []);
  const dispatchCoreState = useCallback((action: TealchartCoreStateAction) => {
    if (!options.schedulePublication) {
      dispatchImmediateCoreState(action);
      return;
    }
    const nextState = tealchartCoreStateReducer(pendingCoreState.current, action);
    if (nextState === pendingCoreState.current) return;
    pendingCoreState.current = nextState;
    options.schedulePublication(publishCoreState);
  }, [options.schedulePublication, publishCoreState]);
  const coreState = options.schedulePublication ? publishedCoreState.current : immediateCoreState;

  const core = coreRef.current;

  // Create and initialize core in effect (only if enabled)
  useEffect(() => {
    if (!enabled || !options.datafeed) return;
    const interval = normalizeResolution(options.interval, '1h');
    lastSymbolPropRef.current = options.symbol;
    lastIntervalPropRef.current = options.interval;
    dispatchCoreState({ type: 'controlledDataContextChanged', symbol: options.symbol, interval });

    lastDispatchedBarsRef.current = null;
    const instance = new ChartWidgetCore({
      datafeed: options.datafeed,
      symbol: options.symbol,
      interval: options.interval,
      indicatorManager: options.indicatorManager,
      realtimeUpdateThrottleMs: options.realtimeUpdateThrottleMs,
      scheduleRender: () => {},
      onBarsChanged: (newBars, context) => {
        const paintedLive = onLatestBarRef.current?.(newBars[newBars.length - 1] ?? null, context) === true;
        if (
          shouldSkipCoreBarsDispatch({ bars: newBars, context, lastDispatched: lastDispatchedBarsRef.current, paintedLive })
        ) {
          return;
        }
        lastDispatchedBarsRef.current = describeDispatchedCoreBars(newBars, context);
        dispatchCoreState({ type: 'barsChanged', bars: newBars, context });
      },
      onLoadingChanged: (loading, context) => {
        dispatchCoreState({ type: 'loadingChanged', loading, context });
      },
      onLoadFailed: (context) => {
        dispatchCoreState({ type: 'loadFailed', context });
      },
      onSourceChange: (source) => {
        dispatchCoreState({ type: 'sourceChanged', source });
      },
      onLoadingMoreBarsChanged: (loading, context) => {
        dispatchCoreState({ type: 'loadingMoreBarsChanged', loading, context });
      },
      onSymbolChange: (s) => {
        dispatchCoreState({ type: 'symbolChanged', symbol: s });
        options.onSymbolChange?.(s);
      },
      onIntervalChange: (i) => {
        dispatchCoreState({ type: 'intervalChanged', interval: i });
        options.onIntervalChange?.(i);
      },
    });
    coreRef.current = instance;
    instance.initialize();
    forceUpdate(); // trigger re-render so consumers see the core

    return () => {
      instance.dispose();
      coreRef.current = null;
    };
  }, [enabled, options.datafeed, options.realtimeUpdateThrottleMs, dispatchCoreState, forceUpdate]);

  // Native props settle before parent layout actions can supersede them.
  useLayoutEffect(() => {
    if (!options.schedulePublication || !core) return;
    if (!Object.is(lastSymbolPropRef.current, options.symbol)) {
      lastSymbolPropRef.current = options.symbol;
      core.setSymbol(options.symbol);
    }
    if (!Object.is(lastIntervalPropRef.current, options.interval)) {
      lastIntervalPropRef.current = options.interval;
      if (options.interval) core.setInterval(options.interval);
    }
  }, [core, options.interval, options.schedulePublication, options.symbol]);

  // Handle web symbol prop changes
  useEffect(() => {
    if (options.schedulePublication) return;
    if (!core) {
      lastSymbolPropRef.current = options.symbol;
      return;
    }
    if (Object.is(lastSymbolPropRef.current, options.symbol)) return;
    lastSymbolPropRef.current = options.symbol;
    core.setSymbol(options.symbol);
  }, [options.symbol, options.schedulePublication, core]);

  // Handle interval prop changes
  useEffect(() => {
    if (options.schedulePublication) return;
    if (!core) {
      lastIntervalPropRef.current = options.interval;
      return;
    }
    if (Object.is(lastIntervalPropRef.current, options.interval)) return;
    lastIntervalPropRef.current = options.interval;
    if (options.interval) core.setInterval(options.interval);
  }, [options.interval, options.schedulePublication, core]);

  // Handle indicator manager changes
  useEffect(() => {
    if (core && options.indicatorManager) {
      core.setIndicatorManager(options.indicatorManager);
    }
  }, [options.indicatorManager, core]);

  // Actions (no-op when disabled)
  const setSymbol = useCallback(
    (s: string) => {
      coreRef.current?.setSymbol(s);
    },
    [],
  );

  const setIntervalAction = useCallback(
    (i: string) => {
      coreRef.current?.setInterval(i);
    },
    [],
  );

  const setIndicatorManager = useCallback(
    (manager: IIndicatorManager) => {
      coreRef.current?.setIndicatorManager(manager);
    },
    [],
  );

  const requestMoreBars = useCallback(
    (direction: HistoryBackfillDirection, hint?: HistoryBackfillRequestHint) => {
      coreRef.current?.requestMoreBars(direction, hint);
    },
    [],
  );

  return {
    // State
    bars: coreState.bars,
    barsContext: coreState.barsContext,
    isLoading: coreState.isLoading,
    isLoadingMoreBars: coreState.isLoadingMoreBars,
    loadFailed: coreState.loadFailed,
    sourceIdentity: coreState.sourceIdentity,
    symbol: coreState.symbol,
    interval: coreState.interval,
    unifiedLayout: core?.getUnifiedLayout() ?? coreState.unifiedLayout,

    // Actions
    setSymbol,
    setInterval: setIntervalAction,
    setIndicatorManager,
    requestMoreBars,

    // Core instance (null when disabled)
    core,

    // Whether the hook is enabled
    enabled,
  };
}
