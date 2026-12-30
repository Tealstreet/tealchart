import type { SharedValue } from 'react-native-reanimated';
import type { HistoryBackfillDirection, HistoryBackfillRequestHint } from '../../core/historyBackfill';
import type { Bar, Viewport, ViewScaleState } from '../../types';
import type { ChartViewOrigin, ChartViewTarget } from '../../viewport/chartView';
import type { MarketSwitchPlacement } from '../../viewport/liveEdge';
import type { NativeChartFrame } from '../render/nativeChartFrame';
import type { NativeChartProjection } from '../render/nativeProjection';
import type { NativeViewportSharedValues } from '../render/nativeSharedViewport';
import type { NativeAutoScaleBar } from './nativeAutoScale';
import type {
  NativePriceAutoScaleSharedValues,
  NativeViewportGestureMetrics,
  NativeViewportGestureOwnerState,
} from './nativeViewportGestureState';
import type { NativeViewportOwnershipState } from './nativeViewportSync';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { AppState } from 'react-native';
import { useAnimatedReaction, useSharedValue } from 'react-native-reanimated';
import { runOnJS, runOnUI } from 'react-native-worklets';

import {
  resolveHistoryBackfillRequiredStartTime,
  resolveViewportHistoryBackfillHint,
} from '../../core/historyBackfill';
import { hasChartViewPrice, normalizeChartViewTarget } from '../../viewport/chartView';
import {
  applyLayoutSavedPrice,
  captureMarketSwitchPlacement,
  createLayoutPlacement,
  createNewestCandleViewScale,
  defaultViewport,
  followLiveEdge,
  isViewportAtLiveEdge,
  resolveMarketSwitchViewScale,
  withoutLayout,
} from '../../viewport/liveEdge';
import { intervalToMs, restoreViewport } from '../../viewport/viewScale';
import { createNativeChartProjection } from '../render/nativeProjection';
import { getNativeCandidateTimeWindow, nativeViewportCoversCandidateTimeWindow } from '../render/nativeTimeWindow';
import {
  applyNativePriceAutoScale,
  createNativeAutoScaleBars,
  fitNativeRestoredViewportPrice,
  getNativeVisibleBarsBoundingBox,
} from './nativeAutoScale';
import { NATIVE_REFOCUS_RECENTRE_WINDOW_MS, placeNativeViewportOnNewestBar } from './nativeLiveEdgeResume';
import { resetNativeViewportGestureActiveFlags, syncNativeViewportGestureMetrics } from './nativeViewportGestureState';
import {
  applyNativeViewportSync,
  beginNativeViewportOwnership,
  cancelNativeViewportOwnership,
  commitNativeViewportOwnership,
  createNativeViewportOwnershipState,
  getNativeSharedViewport,
  glideNativeSharedViewport,
  nativeSharedViewportsMatch,
  nativeViewportsMatch,
  requestNativeSharedViewportSync,
  syncNativeSharedViewportIfChanged,
} from './nativeViewportSync';
import { useNativeCallback } from './useNativeCallback';

export interface NativeViewportRuntimeInput {
  autoScaleEnabled: boolean;
  bars: readonly Bar[];
  /** Market of `bars`, published beside them so a gesture fit only takes a matching live tail. */
  barsMarket?: string;
  barsMatchRequestedData: boolean;
  frame: NativeChartFrame | null;
  interval: string;
  isLoading: boolean;
  loadedBarsInterval: string;
  /** Share of the plot right of the newest candle wherever the chart places it; centred when unset (TEAL-145). */
  liveEdgeRightMargin?: number;
  onRequestMoreBars?: (direction: HistoryBackfillDirection, hint?: HistoryBackfillRequestHint) => void;
  onViewportChange?: (viewport: Viewport, source: NativeViewportChangeSource) => void;
  panActive: SharedValue<boolean>;
  panMetrics: NativeViewportGestureMetrics;
  panStartViewport: NativeViewportSharedValues;
  pinchActive: SharedValue<boolean>;
  priceAutoScale: NativePriceAutoScaleSharedValues;
  priceScaleActive: SharedValue<boolean>;
  sharedViewport: NativeViewportSharedValues;
  symbol: string;
  timeScaleActive: SharedValue<boolean>;
  /** An order or TP/SL line is held, so nothing may move the axis under it. */
  tradeLineActive?: readonly SharedValue<boolean>[];
  viewportGestureOwner: NativeViewportGestureOwnerState;
  viewportSyncEpoch: SharedValue<number>;
}

export interface NativeViewportChangeSource {
  origin: ChartViewOrigin;
  /** Set by `setView`, which is not an edit of the layout. */
  fromSetView?: boolean;
}

const NATIVE_USER_CHANGE: NativeViewportChangeSource = { origin: 'user' };
const NATIVE_PROGRAM_CHANGE: NativeViewportChangeSource = { origin: 'program' };
const NATIVE_SET_VIEW_CHANGE: NativeViewportChangeSource = { origin: 'program', fromSetView: true };

export interface NativeApplyViewportOptions {
  /** The window came from `setView`. */
  fromSetView?: boolean;
  /**
   * A cold launch's layout (AGT-104, AGT-148): keep only the saved zoom, measured
   * in bars at the layout's own interval, and open on the newest bar (centred unless
   * `liveEdgeRightMargin` says otherwise), auto-owned. A stale saved window never wins over the newest candle.
   */
  centreNewestBar?: { interval: string };
  /** The layout's own auto-scale setting, which the store has not applied yet during a restore. */
  autoScaleEnabled?: boolean;
  fitPriceToBars?: boolean;
  /** Internal: the deferral giving up, so the fit must not defer again. */
  neverDeferPriceFit?: boolean;
  /**
   * The interval the window was saved on (a picked layout). When the bars on screen are
   * on another one, the layout's own timeframe switch is still loading: the window waits
   * for that interval's first bars instead of being committed over bars it does not
   * describe, where the switch measured it in them (AGT-416).
   */
  windowInterval?: string;
}

export interface NativeViewportRuntime {
  applyNativeViewport: (nextViewport?: Viewport | null, options?: NativeApplyViewportOptions) => boolean;
  viewportGestureActive: boolean;
  beginNativeViewportInteraction: () => void;
  cancelNativeViewportInteraction: () => void;
  commitPanViewport: (nextViewport: Viewport) => void;
  dataLoadRenderBlocked: boolean;
  hasDataViewport: boolean;
  /** A restored layout's price fit is waiting on bars; only a bars change can settle it. */
  hasPendingRestorePriceFit: () => boolean;
  projection: NativeChartProjection | null;
  resetNativeViewport: () => void;
  /** Where a follow-mode glide has the chart, while React still holds an earlier window. */
  getNativeGlideView: () => Viewport | null;
  /** One frame of follow mode. Only a settled frame, or one past the drawn bars, commits to React. */
  placeNativeView: (target: ChartViewTarget, settled: boolean) => boolean;
  releaseNativeHeldPrice: () => void;
  /** False when the target is not a range, or while a gesture owns the view. */
  setNativeView: (target: ChartViewTarget) => boolean;
  viewport: Viewport;
}

export const NATIVE_EMPTY_RENDER_VIEWPORT: Viewport = {
  startTime: 0,
  endTime: 1,
  priceMin: 0,
  priceMax: 1,
};
const EMPTY_NATIVE_VIEWPORT_BARS: readonly Bar[] = [];
/** A cold-launch layout restore's source bars: never the bars it lands on, so the first loaded bars restore it. */
const NATIVE_LAYOUT_RESTORE_SOURCE_BARS: readonly Bar[] = [];
/**
 * How long a deferred price fit waits for a backfill that may never come.
 * Generous enough for a slow round trip; the cost of being wrong is one
 * fallback to the auto viewport, which is what used to happen immediately.
 */
const DEFERRED_PRICE_FIT_TIMEOUT_MS = 10_000;

/**
 * A data load waiting to frame its first bars: a market switch's placement, resolved
 * against the new market's bars, or a cold launch's centred view scale (AGT-148).
 */
export type NativeDataLoadViewScaleCapture = {
  dataKey: string;
  /** Re-anchored at the newest bar, so the restore is auto-owned and follows the market. */
  liveEdge: boolean;
  /** A window the user picked (a layout): a market change before it lands re-keys it, never re-measures. */
  pinned?: boolean;
  /** Set by `setView`; `holdsPrice` when it named a price range, which the chart then keeps. */
  setView?: { holdsPrice: boolean };
  sourceBars: readonly Bar[];
} & ({ marketSwitch: MarketSwitchPlacement } | { viewScale: ViewScaleState });

/**
 * The market the viewport belongs to. A venue switch under the same symbol
 * (okx-t BTCUSDT -> woo-t BTCUSDT) is a different market to the viewport, so its
 * price fit and hand-scaled axis reset as on a symbol switch (AGT-136).
 */
export function nativeViewportMarket(symbol: string, sourceIdentity: string | undefined): string {
  return sourceIdentity === undefined ? symbol : `${sourceIdentity}\n${symbol}`;
}

export function createNativeViewportDataKey(symbol: string, interval: string): string {
  return `${symbol}\n${interval}`;
}

/**
 * The zoom level survives every data load - interval switch or symbol switch -
 * matching web, where `handleBarsLoaded` always restores from the captured view
 * scale. Only the price fit is symbol-specific, and that is what this drops.
 * An interval switch drops more: see `withNativeLiveEdgeViewScale`.
 */
export function shouldResetNativeViewScalePricePadding({
  nextSymbol,
  previousSymbol,
}: {
  nextSymbol: string;
  previousSymbol: string;
}): boolean {
  return previousSymbol !== nextSymbol;
}

/**
 * The shared live-edge rule (`viewport/liveEdge.ts`) for one bars change: a view
 * showing the newest candle shifts by its advance, so the newest keeps its x
 * (AGT-156). In auto scale mode the axis refits on EVERY change, a tick to the bar
 * in progress included: refitting only on a new bar let a hand-placed view's live
 * candle run off the plot until the next one printed (AGT-416). A hand-placed view
 * follows only in auto scale mode; an auto-owned one is the chart's own placement
 * and always does. Null when nothing moved.
 */
export function followNativeLiveEdge({
  autoOwned,
  autoScaleBars,
  autoScaleEnabled,
  bars,
  previousBars,
  viewport,
}: {
  autoOwned: boolean;
  autoScaleBars: readonly NativeAutoScaleBar[];
  autoScaleEnabled: boolean;
  bars: readonly Bar[];
  previousBars: readonly Bar[];
  viewport: Viewport;
}): Viewport | null {
  const shifted =
    autoOwned || autoScaleEnabled
      ? followLiveEdge(viewport, previousBars[previousBars.length - 1]?.time, bars[bars.length - 1]?.time)
      : null;
  const next = autoScaleEnabled ? applyNativePriceAutoScale(shifted ?? viewport, autoScaleBars) : shifted;
  return next && !nativeViewportsMatch(next, viewport) ? next : null;
}

/**
 * Any market change (symbol, timeframe or both, AGT-416) is placed from the window the
 * user sees on the bars last drawn: the newest candle's offset at the live edge, else
 * the rightmost visible time. Never the scroll position as a bar COUNT, which scales
 * with the bar size: a 1m view 670 bars behind opened 670 HOURS back on 1h (AGT-147).
 */
export function captureNativeMarketSwitch({
  bars,
  dataKey,
  hasDataViewport,
  interval,
  viewport,
}: {
  bars: readonly Bar[];
  dataKey: string;
  hasDataViewport: boolean;
  interval: string;
  viewport: Viewport;
}): NativeDataLoadViewScaleCapture | null {
  const placement = hasDataViewport ? captureMarketSwitchPlacement(viewport, bars, intervalToMs(interval)) : null;
  if (!placement) return null;
  return { dataKey, liveEdge: placement.rightEdge.kind === 'newest', marketSwitch: placement, sourceBars: bars };
}

export function restoreNativeDataLoadViewport({
  autoScaleEnabled = true,
  bars,
  dataKey,
  interval,
  pending,
  rightMargin,
}: {
  autoScaleEnabled?: boolean;
  bars: readonly Bar[];
  dataKey: string;
  interval: string;
  pending: NativeDataLoadViewScaleCapture | null;
  rightMargin?: number;
}): Viewport | null {
  if (!pending || pending.dataKey !== dataKey || bars.length === 0) return null;
  if (Object.is(pending.sourceBars, bars)) return null;
  const intervalMs = intervalToMs(interval);
  if (!('marketSwitch' in pending)) return restoreViewport(pending.viewScale, [...bars], intervalMs);
  const viewScale = resolveMarketSwitchViewScale(pending.marketSwitch, bars, intervalMs, rightMargin);
  return applyLayoutSavedPrice(
    restoreViewport(viewScale, [...bars], intervalMs),
    pending.marketSwitch,
    autoScaleEnabled && !pending.setView?.holdsPrice,
  );
}

export function resolveNativeRenderViewport({
  autoViewport,
  settledViewport,
}: {
  autoViewport: Viewport | null;
  settledViewport: Viewport | null;
}): { hasDataViewport: boolean; viewport: Viewport } {
  const dataViewport = settledViewport ?? autoViewport;
  if (dataViewport) {
    return { hasDataViewport: true, viewport: dataViewport };
  }
  return { hasDataViewport: false, viewport: NATIVE_EMPTY_RENDER_VIEWPORT };
}

export function shouldRebaseNativeCandidateViewport(candidateViewport: Viewport, nextViewport: Viewport): boolean {
  return !nativeViewportCoversCandidateTimeWindow(candidateViewport, nextViewport);
}

export function resolveNativeHistoryBackfillHint(viewport: Viewport): HistoryBackfillRequestHint {
  return {
    viewport,
    requiredStartTime: getNativeCandidateTimeWindow(viewport).startTime,
  };
}

export function shouldSyncNativeCandidateViewport({
  currentCandidateViewport,
  hasDataViewport,
  hasManualViewport,
  nativeViewportOwned,
  viewport,
}: {
  currentCandidateViewport: Viewport | null;
  hasDataViewport: boolean;
  hasManualViewport: boolean;
  nativeViewportOwned: boolean;
  viewport: Viewport;
}): boolean {
  if (!hasDataViewport) return currentCandidateViewport !== null;
  if (hasManualViewport || nativeViewportOwned) return false;
  return !currentCandidateViewport || !nativeViewportsMatch(currentCandidateViewport, viewport);
}

export function resolveNativeSharedViewportSyncTarget({
  hasManualViewport,
  projectionViewport,
  viewport,
}: {
  hasManualViewport: boolean;
  projectionViewport: Viewport;
  viewport: Viewport;
}): Viewport {
  return hasManualViewport ? viewport : projectionViewport;
}

export function useNativeViewportRuntime({
  autoScaleEnabled,
  bars,
  barsMarket = '',
  barsMatchRequestedData,
  frame,
  interval,
  isLoading,
  loadedBarsInterval,
  liveEdgeRightMargin,
  onRequestMoreBars,
  onViewportChange,
  panActive,
  panMetrics,
  panStartViewport,
  pinchActive,
  priceAutoScale,
  priceScaleActive,
  sharedViewport,
  symbol,
  timeScaleActive,
  tradeLineActive,
  viewportGestureOwner,
  viewportSyncEpoch,
}: NativeViewportRuntimeInput): NativeViewportRuntime {
  const [settledViewport, setSettledViewport] = useState<Viewport | null>(null);
  const [candidateViewport, setCandidateViewport] = useState<Viewport | null>(null);
  const [pendingSharedViewportSyncEpoch, setPendingSharedViewportSyncEpoch] = useState<number | null>(null);
  const viewportOwnershipRef = useRef<NativeViewportOwnershipState>(createNativeViewportOwnershipState());
  // Mirrored into state as well as the ref: ownership is taken from the pan
  // gesture's `onBegin` via runOnJS, and a ref alone re-renders nothing - the
  // chart would stay on the frozen transition projection for the whole drag.
  const [viewportGestureActive, setViewportGestureActive] = useState(false);
  const setViewportOwnership = useCallback((next: NativeViewportOwnershipState) => {
    viewportOwnershipRef.current = next;
    setViewportGestureActive(next.nativeViewportOwned);
  }, []);
  const candidateViewportRef = useRef<Viewport | null>(null);
  const dataKey = createNativeViewportDataKey(symbol, interval);
  const previousDataKeyRef = useRef(dataKey);
  const previousSymbolRef = useRef(symbol);
  const previousIntervalRef = useRef(interval);
  const loadedBarsRef = useRef<readonly Bar[]>(bars);
  /** While `setView` holds a price range: what the axis was doing before it. */
  const heldPriceAutoScaleRef = useRef<boolean | null>(null);
  const glideViewRef = useRef<Viewport | null>(null);
  const loadedBarsIntervalRef = useRef(loadedBarsInterval);
  // State, not a ref. `pendingDataLoadViewport` below is derived from this, and
  // a ref cleared imperatively cannot invalidate the memo that reads it - the
  // derived viewport stayed non-null after being applied, which left
  // `dataLoadRenderBlocked` true and the chart rendering through a static
  // projection that ignores every drag.
  const [pendingDataLoadViewScale, setPendingDataLoadViewScale] = useState<NativeDataLoadViewScaleCapture | null>(null);
  const nextSharedViewportSyncEpochRef = useRef(0);
  const pendingSharedViewportSyncEpochRef = useRef<number | null>(null);
  const pendingSharedViewportSyncTargetRef = useRef<Viewport | null>(null);
  const syncTargetStartTime = useSharedValue(0);
  const syncTargetEndTime = useSharedValue(1);
  const syncTargetPriceMin = useSharedValue(0);
  const syncTargetPriceMax = useSharedValue(1);
  const syncTargetEpoch = useSharedValue(0);
  const syncTargetViewport = useMemo<NativeViewportSharedValues>(
    () => ({
      startTime: syncTargetStartTime,
      endTime: syncTargetEndTime,
      priceMin: syncTargetPriceMin,
      priceMax: syncTargetPriceMax,
    }),
    [syncTargetEndTime, syncTargetPriceMax, syncTargetPriceMin, syncTargetStartTime],
  );
  const viewportBars = barsMatchRequestedData ? bars : EMPTY_NATIVE_VIEWPORT_BARS;
  const autoViewport = useMemo(
    () => (viewportBars.length > 0 ? defaultViewport([...viewportBars], intervalToMs(interval)) : null),
    [interval, viewportBars],
  );
  // A first load opens on the default zoom with the newest candle placed (AGT-104, TEAL-145).
  // `autoViewport` stays the reset target.
  const firstLoadViewport = useMemo(() => {
    if (!autoViewport || viewportBars.length === 0) return autoViewport;
    const intervalMs = intervalToMs(interval) || 1;
    return restoreViewport(
      createNewestCandleViewScale((autoViewport.endTime - autoViewport.startTime) / intervalMs, liveEdgeRightMargin),
      [...viewportBars],
      intervalMs,
    );
  }, [autoViewport, interval, liveEdgeRightMargin, viewportBars]);
  const pendingDataLoadViewport = useMemo(
    () =>
      restoreNativeDataLoadViewport({
        autoScaleEnabled,
        bars: viewportBars,
        dataKey,
        interval,
        pending: pendingDataLoadViewScale,
        rightMargin: liveEdgeRightMargin,
      }),
    [autoScaleEnabled, dataKey, interval, liveEdgeRightMargin, pendingDataLoadViewScale, viewportBars],
  );

  const autoScaleBars = useMemo(() => createNativeAutoScaleBars(viewportBars), [viewportBars]);
  const pendingRestorePriceFitRef = useRef<{
    autoScaleEnabled: boolean;
    deferredAt: number;
    /** Earliest loaded bar when the fit was deferred; `undefined` means none were loaded. */
    earliestBarTime: number | undefined;
    viewport: Viewport;
  } | null>(null);

  // AGT-104: after a return from the background, a newest bar that is (or, once
  // the backfill lands, becomes) off screen is brought back centred at the same
  // zoom. One that is on screen is left alone.
  const refocusRecentreRef = useRef<{ dataKey: string; until: number } | null>(null);
  const backgroundedRef = useRef(false);
  const [refocusEpoch, setRefocusEpoch] = useState(0);
  const dataKeyRef = useRef(dataKey);

  useEffect(() => {
    priceAutoScale.bars.value = autoScaleBars;
    if (priceAutoScale.market) priceAutoScale.market.value = barsMarket;
  }, [autoScaleBars, barsMarket, priceAutoScale]);

  useEffect(() => {
    // Under a held price range it is what the axis goes back to; `useNativeChartView` then ends the hold.
    if (heldPriceAutoScaleRef.current !== null) heldPriceAutoScaleRef.current = autoScaleEnabled;
    else priceAutoScale.active.value = autoScaleEnabled;
  }, [autoScaleEnabled, priceAutoScale]);

  const { hasDataViewport, viewport } = useMemo(
    () => resolveNativeRenderViewport({ autoViewport: firstLoadViewport, settledViewport }),
    [firstLoadViewport, settledViewport],
  );
  const shownViewportRef = useRef(viewport);
  useLayoutEffect(() => {
    shownViewportRef.current = viewport;
  }, [viewport]);
  const projectionViewport = candidateViewport ?? viewport;
  const projection = useMemo(
    () => (frame ? createNativeChartProjection({ frame, viewport: projectionViewport }) : null),
    [frame, projectionViewport],
  );

  const confirmSharedViewportSyncEpoch = useNativeCallback((epoch: number) => {
    if (pendingSharedViewportSyncEpochRef.current !== epoch) return;
    pendingSharedViewportSyncEpochRef.current = null;
    pendingSharedViewportSyncTargetRef.current = null;
    setPendingSharedViewportSyncEpoch(null);
  });

  useAnimatedReaction(
    () => {
      const epoch = viewportSyncEpoch.value;
      if (epoch === 0 || syncTargetEpoch.value !== epoch) return 0;
      return nativeSharedViewportsMatch(sharedViewport, syncTargetViewport) ? epoch : 0;
    },
    (epoch, previousEpoch) => {
      if (epoch === previousEpoch || epoch === 0) return;
      runOnJS(confirmSharedViewportSyncEpoch)(epoch);
    },
    [confirmSharedViewportSyncEpoch, sharedViewport, syncTargetEpoch, syncTargetViewport, viewportSyncEpoch],
  );

  const requestNativeRenderViewportSync = useCallback(
    (nextViewport: Viewport) => {
      nextSharedViewportSyncEpochRef.current += 1;
      const nextEpoch = nextSharedViewportSyncEpochRef.current;
      pendingSharedViewportSyncEpochRef.current = nextEpoch;
      pendingSharedViewportSyncTargetRef.current = nextViewport;
      const syncComplete = requestNativeSharedViewportSync({
        epoch: nextEpoch,
        panStartViewport,
        sharedViewport,
        syncTargetEpoch,
        syncTargetViewport,
        viewport: nextViewport,
        viewportSyncEpoch,
      });
      if (syncComplete) {
        pendingSharedViewportSyncEpochRef.current = null;
        pendingSharedViewportSyncTargetRef.current = null;
        setPendingSharedViewportSyncEpoch(null);
        return;
      }
      setPendingSharedViewportSyncEpoch(nextEpoch);
    },
    [panStartViewport, sharedViewport, syncTargetEpoch, syncTargetViewport, viewportSyncEpoch],
  );

  useEffect(() => {
    if (previousDataKeyRef.current === dataKey) return;
    const previousSymbol = previousSymbolRef.current;
    const symbolChanged = shouldResetNativeViewScalePricePadding({ nextSymbol: symbol, previousSymbol });
    const intervalChanged = previousIntervalRef.current !== interval;

    pendingSharedViewportSyncEpochRef.current = null;
    pendingSharedViewportSyncTargetRef.current = null;
    setPendingSharedViewportSyncEpoch(null);
    // A restore still waiting on bars belongs to the market it was restored
    // for; letting it fire on the next one would frame that market with another
    // layout's window and claim it as a manual viewport.
    pendingRestorePriceFitRef.current = null;
    resetNativeViewportGestureActiveFlags({
      panActive,
      pinchActive,
      priceScaleActive,
      timeScaleActive,
      viewportGestureOwner,
    });

    // A hand-scaled price axis belongs to the market and interval it was scaled on,
    // so either change gets a clean slate and auto-scale back. Keeping it across an
    // interval switch carried a dragged axis to a range no candle trades in (AGT-147).
    if (symbolChanged || intervalChanged) {
      glideViewRef.current = null;
      heldPriceAutoScaleRef.current = null;
      setViewportOwnership(createNativeViewportOwnershipState());
      priceAutoScale.active.value = autoScaleEnabled;
    } else {
      setViewportOwnership(cancelNativeViewportOwnership(viewportOwnershipRef.current));
    }

    // A picked layout still waiting for its bars keeps its window through this change.
    if (pendingDataLoadViewScale?.pinned && pendingDataLoadViewScale.dataKey !== dataKey) {
      setPendingDataLoadViewScale(
        'marketSwitch' in pendingDataLoadViewScale
          ? {
              ...pendingDataLoadViewScale,
              dataKey,
              setView: pendingDataLoadViewScale.setView && { holdsPrice: false },
              marketSwitch: withoutLayout(pendingDataLoadViewScale.marketSwitch),
            }
          : { ...pendingDataLoadViewScale, dataKey },
      );
      previousDataKeyRef.current = dataKey;
      previousSymbolRef.current = symbol;
      previousIntervalRef.current = interval;
      return;
    }

    // A cold-launch layout restore already queued for this market and interval
    // (its interval switch is what brought us here) owns the first frame.
    if (pendingDataLoadViewScale?.dataKey === dataKey) {
      previousDataKeyRef.current = dataKey;
      previousSymbolRef.current = symbol;
      previousIntervalRef.current = interval;
      return;
    }

    const sourceBars = loadedBarsRef.current.length > 0 ? loadedBarsRef.current : bars;
    const capture = captureNativeMarketSwitch({
      bars: sourceBars,
      dataKey,
      hasDataViewport,
      interval: loadedBarsIntervalRef.current,
      // The settled window is what the user sees; the render candidate is overscanned,
      // and measuring it carried a wider zoom and the wrong right edge (AGT-416).
      viewport,
    });
    setPendingDataLoadViewScale(capture);

    // Nothing to carry over - a first load, or bars that never arrived. Falling
    // through to the incoming data's own viewport matters most on a symbol
    // change: leaving the settled viewport in place would keep the axis on the
    // previous market's prices with no restore coming to correct it.
    if (!capture) {
      candidateViewportRef.current = firstLoadViewport;
      setCandidateViewport(firstLoadViewport);
      setSettledViewport(firstLoadViewport);
      if (firstLoadViewport) {
        syncNativeSharedViewportIfChanged(sharedViewport, firstLoadViewport);
        syncNativeSharedViewportIfChanged(panStartViewport, firstLoadViewport);
        onViewportChange?.(firstLoadViewport, NATIVE_PROGRAM_CHANGE);
      }
    }

    previousDataKeyRef.current = dataKey;
    previousSymbolRef.current = symbol;
    previousIntervalRef.current = interval;
  }, [
    autoScaleEnabled,
    bars,
    dataKey,
    firstLoadViewport,
    hasDataViewport,
    interval,
    onViewportChange,
    panActive,
    panStartViewport,
    pendingDataLoadViewScale,
    pinchActive,
    priceAutoScale,
    priceScaleActive,
    sharedViewport,
    symbol,
    timeScaleActive,
    viewport,
    viewportGestureOwner,
  ]);

  useLayoutEffect(() => {
    if (!pendingDataLoadViewport) return;

    // A window that lands showing the newest candle (a live-edge pivot, or a timeframe
    // switch's last-resort recentre) is the chart's placement, not the user's.
    const restoredAtLiveEdge =
      pendingDataLoadViewScale?.liveEdge === true || isViewportAtLiveEdge(pendingDataLoadViewport, bars);
    setPendingDataLoadViewScale(null);
    loadedBarsRef.current = bars;
    loadedBarsIntervalRef.current = loadedBarsInterval;
    const restoredOwnership = cancelNativeViewportOwnership(
      commitNativeViewportOwnership(viewportOwnershipRef.current, pendingDataLoadViewport),
    );
    // A live-edge restore is the chart's own placement, not the user's: it stays
    // auto-owned so it follows new bars instead of freezing while they print past it.
    setViewportOwnership(restoredAtLiveEdge ? { ...restoredOwnership, hasManualViewport: false } : restoredOwnership);
    candidateViewportRef.current = pendingDataLoadViewport;
    setCandidateViewport(pendingDataLoadViewport);
    setSettledViewport(pendingDataLoadViewport);
    requestNativeRenderViewportSync(pendingDataLoadViewport);
    onViewportChange?.(
      pendingDataLoadViewport,
      pendingDataLoadViewScale?.setView ? NATIVE_SET_VIEW_CHANGE : NATIVE_PROGRAM_CHANGE,
    );

    // The view scale is a bar count, so a chart zoomed out past the page the
    // load returned comes back showing a range none of its bars cover. Only a
    // pan ever asked for the rest. The host re-checks whether any is left.
    const hint = resolveViewportHistoryBackfillHint({
      earliestBarTime: bars[0]?.time,
      hasMoreHistoricalData: true,
      viewport: pendingDataLoadViewport,
    });
    if (hint) onRequestMoreBars?.('left', hint);
  }, [
    bars,
    dataKey,
    loadedBarsInterval,
    onRequestMoreBars,
    onViewportChange,
    pendingDataLoadViewScale,
    pendingDataLoadViewport,
    requestNativeRenderViewportSync,
  ]);

  useLayoutEffect(() => {
    if (
      !firstLoadViewport ||
      !barsMatchRequestedData ||
      isLoading ||
      settledViewport ||
      // A data-load restore lands in this same commit; adopting the auto window
      // after it would overwrite the restore on a first load (AGT-148).
      pendingDataLoadViewport ||
      viewportOwnershipRef.current.hasManualViewport ||
      viewportOwnershipRef.current.nativeViewportOwned
    ) {
      return;
    }

    candidateViewportRef.current = firstLoadViewport;
    setCandidateViewport(firstLoadViewport);
    setSettledViewport(firstLoadViewport);
    syncNativeSharedViewportIfChanged(sharedViewport, firstLoadViewport);
    syncNativeSharedViewportIfChanged(panStartViewport, firstLoadViewport);
    onViewportChange?.(firstLoadViewport, NATIVE_PROGRAM_CHANGE);
  }, [
    barsMatchRequestedData,
    firstLoadViewport,
    isLoading,
    onViewportChange,
    panStartViewport,
    pendingDataLoadViewport,
    settledViewport,
    sharedViewport,
  ]);

  // AGT-90: a following view moves with new bars in the SAME render that brings them.
  // Following from a layout effect committed the new bars against the old window
  // first, so each rollover drew a frame or two of the wrong range. The bars the
  // settled window belongs to are state, so the render-phase update below re-runs
  // this render before anything commits.
  const [autoFollow, setAutoFollow] = useState<{
    bars: readonly Bar[];
    dataKey: string;
    followed: Viewport | null;
  }>(() => ({ bars, dataKey, followed: null }));
  if (barsMatchRequestedData && !isLoading && bars.length > 0 && !Object.is(autoFollow.bars, bars)) {
    const ownership = viewportOwnershipRef.current;
    // A new market's first bars only rebase: the data-load restore frames them.
    const canFollow =
      autoFollow.dataKey === dataKey &&
      !pendingDataLoadViewport &&
      settledViewport !== null &&
      !ownership.nativeViewportOwned;
    const followed = canFollow
      ? followNativeLiveEdge({
          autoOwned: !ownership.hasManualViewport,
          autoScaleBars,
          autoScaleEnabled: priceAutoScale.active.value,
          bars,
          previousBars: autoFollow.bars,
          viewport: settledViewport,
        })
      : null;
    setAutoFollow({ bars, dataKey, followed });
    if (followed) {
      setCandidateViewport(followed);
      setSettledViewport(followed);
    }
  }

  // The followed window's side effects, once, in the layout phase of the commit that drew it.
  const appliedAutoFollowRef = useRef<Viewport | null>(null);
  const autoFollowed = autoFollow.followed;
  useLayoutEffect(() => {
    if (!autoFollowed || appliedAutoFollowRef.current === autoFollowed) return;
    appliedAutoFollowRef.current = autoFollowed;
    if (settledViewport !== autoFollowed) return;
    candidateViewportRef.current = autoFollowed;
    syncNativeSharedViewportIfChanged(sharedViewport, autoFollowed);
    syncNativeSharedViewportIfChanged(panStartViewport, autoFollowed);
    onViewportChange?.(autoFollowed, NATIVE_PROGRAM_CHANGE);
  }, [autoFollowed, onViewportChange, panStartViewport, settledViewport, sharedViewport]);

  useEffect(() => {
    if (!barsMatchRequestedData || isLoading || bars.length === 0 || Object.is(loadedBarsRef.current, bars)) return;
    loadedBarsRef.current = bars;
    loadedBarsIntervalRef.current = loadedBarsInterval;
  }, [bars, barsMatchRequestedData, isLoading, loadedBarsInterval]);

  useEffect(() => {
    candidateViewportRef.current = projectionViewport;
  }, [projectionViewport]);

  useEffect(() => {
    if (!hasDataViewport) {
      if (
        shouldSyncNativeCandidateViewport({
          currentCandidateViewport: candidateViewportRef.current,
          hasDataViewport,
          hasManualViewport: viewportOwnershipRef.current.hasManualViewport,
          nativeViewportOwned: viewportOwnershipRef.current.nativeViewportOwned,
          viewport,
        })
      ) {
        candidateViewportRef.current = null;
        setCandidateViewport(null);
      }
      return;
    }
    if (
      shouldSyncNativeCandidateViewport({
        currentCandidateViewport: candidateViewportRef.current,
        hasDataViewport,
        hasManualViewport: viewportOwnershipRef.current.hasManualViewport,
        nativeViewportOwned: viewportOwnershipRef.current.nativeViewportOwned,
        viewport,
      })
    ) {
      candidateViewportRef.current = viewport;
      setCandidateViewport(viewport);
    }
  }, [hasDataViewport, viewport]);

  useEffect(() => {
    const nativeInteractionActive =
      panActive.value || pinchActive.value || priceScaleActive.value || timeScaleActive.value;
    const result = applyNativeViewportSync({
      state: viewportOwnershipRef.current,
      sharedViewport,
      panStartViewport,
      nativeInteractionActive,
      viewport,
    });
    setViewportOwnership(result.state);
    if (result.type === 'confirmed') {
      resetNativeViewportGestureActiveFlags({
        panActive,
        pinchActive,
        priceScaleActive,
        timeScaleActive,
        viewportGestureOwner,
      });
    }
  }, [
    panActive,
    panStartViewport,
    pinchActive,
    priceScaleActive,
    sharedViewport,
    timeScaleActive,
    viewport,
    viewportGestureOwner,
  ]);

  useEffect(() => {
    if (!projection) return;
    syncNativeViewportGestureMetrics({
      metrics: panMetrics,
      intervalMs: intervalToMs(loadedBarsInterval),
      contentWidth: frame?.contentWidth ?? 1,
      timePerPixel: projection.timePerPixel,
      pricePerPixel: projection.getPricePerPixel(),
    });
  }, [frame, loadedBarsInterval, panMetrics, projection]);

  useLayoutEffect(() => {
    if (!hasDataViewport || pendingDataLoadViewport) return;
    const nativeInteractionActive =
      panActive.value || pinchActive.value || priceScaleActive.value || timeScaleActive.value;
    if (viewportOwnershipRef.current.nativeViewportOwned || nativeInteractionActive) return;

    const syncTargetViewport = resolveNativeSharedViewportSyncTarget({
      hasManualViewport: viewportOwnershipRef.current.hasManualViewport,
      projectionViewport,
      viewport,
    });
    const pendingTarget = pendingSharedViewportSyncTargetRef.current;
    if (pendingTarget && nativeViewportsMatch(pendingTarget, syncTargetViewport)) return;
    if (nativeViewportsMatch(getNativeSharedViewport(sharedViewport), syncTargetViewport)) return;

    requestNativeRenderViewportSync(syncTargetViewport);
  }, [
    hasDataViewport,
    panActive,
    pendingDataLoadViewport,
    pinchActive,
    priceScaleActive,
    projectionViewport,
    requestNativeRenderViewportSync,
    sharedViewport,
    timeScaleActive,
    viewport,
  ]);

  const commitPanViewport = useCallback(
    (nextViewport: Viewport) => {
      glideViewRef.current = null;
      shownViewportRef.current = nextViewport;
      const candidateBefore = candidateViewportRef.current ?? viewport;
      const shouldRebase = shouldRebaseNativeCandidateViewport(candidateBefore, nextViewport);
      const hint = resolveNativeHistoryBackfillHint(nextViewport);
      setViewportOwnership(commitNativeViewportOwnership(viewportOwnershipRef.current, nextViewport));
      // A gesture is a newer intent than a picked layout still waiting for its bars (its
      // load may have failed): the next switch measures the screen. The window still
      // lands if its own bars do.
      setPendingDataLoadViewScale((pending) => (pending?.pinned ? { ...pending, pinned: false } : pending));
      candidateViewportRef.current = shouldRebase ? nextViewport : candidateBefore;
      setCandidateViewport(shouldRebase ? nextViewport : candidateBefore);
      setSettledViewport(nextViewport);
      const earliestBar = bars[0];
      const requiredStartTime = resolveHistoryBackfillRequiredStartTime(hint);
      const backfillRequested =
        earliestBar && typeof requiredStartTime === 'number' && requiredStartTime < earliestBar.time;
      if (backfillRequested) {
        onRequestMoreBars?.('left', hint);
      }
      onViewportChange?.(nextViewport, NATIVE_USER_CHANGE);
    },
    [bars, onRequestMoreBars, onViewportChange, viewport],
  );

  const beginNativeViewportInteraction = useCallback(() => {
    // Touching the chart in the gap before bars arrive settles the question the
    // deferred restore fit was holding open.
    pendingRestorePriceFitRef.current = null;
    // The user took the view back; a refocus must not drag it to the newest bar.
    refocusRecentreRef.current = null;
    // Scaling the axis by hand is the user's own setting now, not the one `setView` found.
    if (priceScaleActive.value) heldPriceAutoScaleRef.current = null;
    setViewportOwnership(beginNativeViewportOwnership(viewportOwnershipRef.current));
  }, [priceScaleActive]);

  const cancelNativeViewportInteraction = useCallback(() => {
    setViewportOwnership(cancelNativeViewportOwnership(viewportOwnershipRef.current));
  }, []);

  const resetNativeViewport = useCallback(() => {
    if (!autoViewport) return;
    glideViewRef.current = null;
    heldPriceAutoScaleRef.current = null;
    priceAutoScale.active.value = true;
    setViewportOwnership(createNativeViewportOwnershipState());
    candidateViewportRef.current = autoViewport;
    setCandidateViewport(autoViewport);
    shownViewportRef.current = autoViewport;
    setSettledViewport(autoViewport);
    syncNativeSharedViewportIfChanged(sharedViewport, autoViewport);
    syncNativeSharedViewportIfChanged(panStartViewport, autoViewport);
    resetNativeViewportGestureActiveFlags({
      panActive,
      pinchActive,
      priceScaleActive,
      timeScaleActive,
      viewportGestureOwner,
    });
    onViewportChange?.(autoViewport, NATIVE_USER_CHANGE);
  }, [
    autoViewport,
    onViewportChange,
    panActive,
    panStartViewport,
    pinchActive,
    priceAutoScale,
    priceScaleActive,
    sharedViewport,
    timeScaleActive,
    viewportGestureOwner,
  ]);

  const applyNativeViewport = useCallback(
    (nextViewport?: Viewport | null, options: NativeApplyViewportOptions = {}): boolean => {
      if (!nextViewport) return false;
      glideViewRef.current = null;
      // Anything placing the view (a layout restore, the recentre itself) settles
      // where it goes.
      refocusRecentreRef.current = null;
      if (!options.fromSetView && heldPriceAutoScaleRef.current !== null) {
        priceAutoScale.active.value = options.autoScaleEnabled ?? heldPriceAutoScaleRef.current;
        heldPriceAutoScaleRef.current = null;
      }
      const centreNewestBar = options.centreNewestBar;
      if (centreNewestBar) {
        // Only the zoom survives: the data-load restore centres the newest bar (now,
        // or when the first bars of the layout's interval land), fits the axis and
        // leaves the view auto-owned so it follows new bars.
        pendingRestorePriceFitRef.current = null;
        setViewportOwnership(createNativeViewportOwnershipState());
        resetNativeViewportGestureActiveFlags({
          panActive,
          pinchActive,
          priceScaleActive,
          timeScaleActive,
          viewportGestureOwner,
        });
        setPendingDataLoadViewScale({
          dataKey: createNativeViewportDataKey(symbol, centreNewestBar.interval),
          liveEdge: true,
          sourceBars: NATIVE_LAYOUT_RESTORE_SOURCE_BARS,
          viewScale: createNewestCandleViewScale(
            (nextViewport.endTime - nextViewport.startTime) / (intervalToMs(centreNewestBar.interval) || 1),
            liveEdgeRightMargin,
          ),
        });
        return true;
      }
      const windowInterval = options.windowInterval;
      if (windowInterval && windowInterval !== loadedBarsIntervalRef.current) {
        pendingRestorePriceFitRef.current = null;
        resetNativeViewportGestureActiveFlags({
          panActive,
          pinchActive,
          priceScaleActive,
          timeScaleActive,
          viewportGestureOwner,
        });
        setPendingDataLoadViewScale({
          dataKey: createNativeViewportDataKey(symbol, windowInterval),
          liveEdge: false,
          marketSwitch: createLayoutPlacement(nextViewport, intervalToMs(windowInterval), {
            keepPrice: options.autoScaleEnabled === false,
          }),
          pinned: true,
          sourceBars: NATIVE_LAYOUT_RESTORE_SOURCE_BARS,
        });
        return true;
      }
      // An explicit window replaces a cold-launch centring still waiting on bars.
      setPendingDataLoadViewScale(null);
      const autoScaleEnabledForFit = options.autoScaleEnabled ?? priceAutoScale.active.value;
      // Decided BEFORE the fit, and from the CALLER's viewport rather than the
      // fitted one. A window that starts before the earliest loaded bar is a
      // backfill request: the data for it is on its way. Fitting such a window
      // is what produced the reported "chart jumps" — the fit finds no bars
      // inside it, falls back to the auto viewport, and that replaces the
      // user's scrolled-back position with the default window. It also
      // suppressed the request that would have fixed it, because the hint used
      // to be computed from the fitted viewport and the default window never
      // starts before the earliest bar.
      const backfillHint = resolveViewportHistoryBackfillHint({
        earliestBarTime: autoScaleBars[0]?.time,
        hasMoreHistoricalData: true,
        viewport: nextViewport,
      });
      // Both halves matter. A window that merely STARTS before the loaded page
      // can still hold bars — it straddles the page edge — and those should be
      // measured as usual. Only a window with nothing inside it has nothing for
      // the fit to answer with, and only then is waiting better than guessing.
      //
      // Only the price fit waits. The window the user asked for is applied now,
      // so the chart stays where they put it while the bars arrive.
      const deferPriceFitForBackfill =
        options.neverDeferPriceFit !== true &&
        options.fitPriceToBars === true &&
        autoScaleEnabledForFit &&
        backfillHint !== null &&
        !getNativeVisibleBarsBoundingBox(autoScaleBars, nextViewport.startTime, nextViewport.endTime);

      // Fitted before it is committed, never after: the commit is what the
      // confirmation, the candidate and the shared viewport are all compared
      // against, and a viewport that gets adjusted downstream of it never
      // confirms.
      const viewportToApply =
        options.fitPriceToBars === true && !deferPriceFitForBackfill
          ? fitNativeRestoredViewportPrice({
              autoScaleEnabled: autoScaleEnabledForFit,
              autoViewport,
              bars: autoScaleBars,
              viewport: nextViewport,
            })
          : nextViewport;
      // Bars may not have loaded yet when a layout restores, and the fit has
      // nothing to measure against until they do. The restore is remembered so
      // the first matching bars can re-frame it; without that the saved range
      // stands forever, because committing it claims a manual viewport.
      //
      // `deferPriceFitForBackfill` is the same problem one step along: bars
      // exist, just none inside this window. The bars-change effect cannot
      // rescue it either, since committing here claims a manual viewport and
      // that effect bails on one.
      pendingRestorePriceFitRef.current =
        options.fitPriceToBars === true &&
        autoScaleEnabledForFit &&
        (autoScaleBars.length === 0 || deferPriceFitForBackfill)
          ? {
              autoScaleEnabled: autoScaleEnabledForFit,
              deferredAt: Date.now(),
              earliestBarTime: autoScaleBars[0]?.time,
              viewport: viewportToApply,
            }
          : null;
      setViewportOwnership(commitNativeViewportOwnership(viewportOwnershipRef.current, viewportToApply));
      candidateViewportRef.current = viewportToApply;
      setCandidateViewport(viewportToApply);
      shownViewportRef.current = viewportToApply;
      setSettledViewport(viewportToApply);
      syncNativeSharedViewportIfChanged(sharedViewport, viewportToApply);
      syncNativeSharedViewportIfChanged(panStartViewport, viewportToApply);
      resetNativeViewportGestureActiveFlags({
        panActive,
        pinchActive,
        priceScaleActive,
        timeScaleActive,
        viewportGestureOwner,
      });
      onViewportChange?.(viewportToApply, options.fromSetView ? NATIVE_SET_VIEW_CHANGE : NATIVE_PROGRAM_CHANGE);

      // A saved layout carries absolute times, so it can outrun the loaded page
      // by more than a restored view scale does. Computed above, from the
      // requested window rather than the fitted one.
      if (backfillHint) onRequestMoreBars?.('left', backfillHint);
      return true;
    },
    [
      autoScaleBars,
      autoViewport,
      liveEdgeRightMargin,
      onRequestMoreBars,
      onViewportChange,
      panActive,
      panStartViewport,
      pinchActive,
      priceAutoScale,
      priceScaleActive,
      sharedViewport,
      symbol,
      timeScaleActive,
      viewportGestureOwner,
    ],
  );

  const glideBlockers = useMemo(
    () => [panActive, pinchActive, priceScaleActive, timeScaleActive, ...(tradeLineActive ?? [])],
    [panActive, pinchActive, priceScaleActive, timeScaleActive, tradeLineActive],
  );
  const placeNativeView = useCallback(
    (next: ChartViewTarget, settled: boolean): boolean => {
      const intervalMs = intervalToMs(interval);
      const glideFrom = glideViewRef.current ?? shownViewportRef.current;
      const candidate = candidateViewportRef.current ?? glideFrom;
      const canGlide =
        !settled &&
        viewportBars.length > 0 &&
        hasChartViewPrice(next) === (heldPriceAutoScaleRef.current !== null) &&
        nativeViewportCoversCandidateTimeWindow(candidate, { ...glideFrom, ...next });
      if (!canGlide && glideBlockers.some((blocker) => blocker.value)) {
        if (glideViewRef.current) glideViewRef.current = getNativeSharedViewport(sharedViewport);
        return false;
      }

      if (canGlide) {
        const moved = { ...glideFrom, ...next };
        const view =
          !hasChartViewPrice(next) && priceAutoScale.active.value
            ? applyNativePriceAutoScale(moved, autoScaleBars)
            : moved;
        glideViewRef.current = view;
        const ownership = viewportOwnershipRef.current;
        if (!ownership.nativeViewportOwned || ownership.viewportReleaseHold) {
          setViewportOwnership(beginNativeViewportOwnership(cancelNativeViewportOwnership(ownership)));
        }
        runOnUI(glideNativeSharedViewport)(sharedViewport, glideBlockers, view);
        return true;
      }

      const holdsPrice = hasChartViewPrice(next);
      if (holdsPrice) {
        heldPriceAutoScaleRef.current ??= priceAutoScale.active.value;
        priceAutoScale.active.value = false;
      } else if (heldPriceAutoScaleRef.current !== null) {
        priceAutoScale.active.value = heldPriceAutoScaleRef.current;
        heldPriceAutoScaleRef.current = null;
      }

      if (viewportBars.length === 0) {
        // Its market or timeframe is still loading, so the window waits for those bars.
        pendingRestorePriceFitRef.current = null;
        refocusRecentreRef.current = null;
        setPendingDataLoadViewScale({
          dataKey,
          liveEdge: false,
          marketSwitch: createLayoutPlacement({ priceMin: 0, priceMax: 1, ...next }, intervalMs, {
            keepPrice: holdsPrice,
          }),
          pinned: true,
          setView: { holdsPrice },
          sourceBars: NATIVE_LAYOUT_RESTORE_SOURCE_BARS,
        });
        return true;
      }

      const placed = { ...glideFrom, ...next };
      // No bars in the window leaves the price where it is until its history arrives.
      return applyNativeViewport(
        priceAutoScale.active.value ? applyNativePriceAutoScale(placed, autoScaleBars) : placed,
        { fromSetView: true },
      );
    },
    [
      applyNativeViewport,
      autoScaleBars,
      dataKey,
      glideBlockers,
      interval,
      priceAutoScale,
      sharedViewport,
      viewportBars,
    ],
  );

  const setNativeView = useCallback(
    (target: ChartViewTarget): boolean => {
      const next = normalizeChartViewTarget(target, intervalToMs(interval));
      return next !== null && placeNativeView(next, true);
    },
    [interval, placeNativeView],
  );

  const releaseNativeHeldPrice = useCallback(() => {
    const autoScale = heldPriceAutoScaleRef.current;
    if (autoScale !== null) {
      heldPriceAutoScaleRef.current = null;
      priceAutoScale.active.value = autoScale;
    }
    // A gesture running now carries on from here, and its release commits.
    if (panActive.value || pinchActive.value || priceScaleActive.value || timeScaleActive.value) return;
    const shown = glideViewRef.current ?? shownViewportRef.current;
    if (!hasDataViewport || (!glideViewRef.current && !autoScale)) return;
    applyNativeViewport(priceAutoScale.active.value ? applyNativePriceAutoScale(shown, autoScaleBars) : shown, {
      fromSetView: true,
    });
  }, [
    applyNativeViewport,
    autoScaleBars,
    hasDataViewport,
    panActive,
    pinchActive,
    priceAutoScale,
    priceScaleActive,
    timeScaleActive,
  ]);
  const getNativeGlideView = useCallback(() => glideViewRef.current, []);

  useLayoutEffect(() => {
    dataKeyRef.current = dataKey;
  }, [dataKey]);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'background') {
        backgroundedRef.current = true;
        return;
      }
      if (next !== 'active' || !backgroundedRef.current) return;
      backgroundedRef.current = false;
      refocusRecentreRef.current = {
        dataKey: dataKeyRef.current,
        until: Date.now() + NATIVE_REFOCUS_RECENTRE_WINDOW_MS,
      };
      setRefocusEpoch((epoch) => epoch + 1);
    });
    return () => subscription.remove();
  }, []);

  // Judged on the settled view, never the overscanned render candidate: a pan that
  // still fits inside the candidate's window leaves it a screen away from what the
  // user sees. Checked on every bars change in the window, because the newest bar
  // usually arrives (live tick, AGT-88 backfill) after the return itself.
  useLayoutEffect(() => {
    const refocus = refocusRecentreRef.current;
    if (!refocus) return;
    if (refocus.dataKey !== dataKey || Date.now() > refocus.until) {
      refocusRecentreRef.current = null;
      return;
    }
    // Never fight a gesture in progress or a data-load restore about to land.
    if (viewportOwnershipRef.current.nativeViewportOwned || pendingDataLoadViewport) return;
    if (!barsMatchRequestedData || isLoading || !hasDataViewport) return;
    if (isViewportAtLiveEdge(viewport, viewportBars)) return;
    const placed = placeNativeViewportOnNewestBar(viewport, viewportBars, liveEdgeRightMargin);
    if (placed) applyNativeViewport(placed, { fitPriceToBars: true, neverDeferPriceFit: true });
  }, [
    applyNativeViewport,
    barsMatchRequestedData,
    dataKey,
    hasDataViewport,
    isLoading,
    liveEdgeRightMargin,
    pendingDataLoadViewport,
    refocusEpoch,
    viewport,
    viewportBars,
  ]);

  // The first bars that can actually be measured re-frame a layout restored
  // before them. Nothing else would: the restore claimed a manual viewport, so
  // the auto viewport is never adopted again.
  useEffect(() => {
    const pending = pendingRestorePriceFitRef.current;
    if (!pending || autoScaleBars.length === 0) return;
    // While this is pending every realtime tick dispatches (`hasPendingRestorePriceFit`),
    // so this effect still runs per tick. Re-applying then would re-commit ownership and
    // reset the gesture flags each tick — which cancels an in-flight pan. Wait for the
    // page to actually grow LEFT, which is the only thing that can give the
    // deferred fit something to measure.
    //
    // It also has to terminate: `hasMoreHistoricalData` is hard-coded true and
    // the core drops requests once history is exhausted, so the hint alone
    // would keep this pending forever. When the earliest bar stops moving, this
    // simply stops firing and the price stays as applied — correct, since a
    // window with no bars has nothing to fit to anyway.
    const earliestBarTime = autoScaleBars[0]?.time;
    const pageGrewLeft =
      pending.earliestBarTime === undefined ||
      (earliestBarTime !== undefined && earliestBarTime < pending.earliestBarTime);
    // Waiting cannot be unbounded. A window older than the market's first bar
    // is never going to be covered — the core stops backfilling and tells this
    // hook nothing — and a chart left on a layout's stale saved price range
    // with no bars in frame is worse than the auto viewport it used to fall
    // back to. Give the backfill a fair chance, then take the fallback.
    const gaveUpWaiting = !pageGrewLeft && Date.now() - pending.deferredAt >= DEFERRED_PRICE_FIT_TIMEOUT_MS;
    if (!pageGrewLeft && !gaveUpWaiting) return;
    pendingRestorePriceFitRef.current = null;
    applyNativeViewport(pending.viewport, {
      autoScaleEnabled: pending.autoScaleEnabled,
      fitPriceToBars: true,
      neverDeferPriceFit: gaveUpWaiting,
    });
  }, [applyNativeViewport, autoScaleBars]);
  const hasPendingRestorePriceFit = useCallback(() => pendingRestorePriceFitRef.current !== null, []);

  return {
    applyNativeViewport,
    hasPendingRestorePriceFit,
    beginNativeViewportInteraction,
    cancelNativeViewportInteraction,
    commitPanViewport,
    dataLoadRenderBlocked: Boolean(pendingDataLoadViewport || pendingSharedViewportSyncEpoch !== null),
    hasDataViewport,
    projection,
    resetNativeViewport,
    getNativeGlideView,
    placeNativeView,
    releaseNativeHeldPrice,
    setNativeView,
    viewport,
    viewportGestureActive,
  };
}
