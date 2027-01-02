/**
 * ViewportController — shared viewport orchestration for web and mobile.
 *
 * Owns ViewScaleState and AutoScaleManager, providing a single interface
 * for viewport preservation across symbol/interval changes, auto-scaling,
 * and indicator pane Y-range computation.
 *
 * No DOM, React, or Skia dependencies — pure TypeScript class.
 */

import type { PlotOutput } from '@tealstreet/tealscript';
import type { Bar, Viewport, ViewScaleState } from '../types';
import type { MarketSwitchPlacement } from './liveEdge';
import type { PaneCover } from './viewScale';

import { TealchartRenderer } from '../TealchartRenderer';
import { isSubMinuteIntervalMs } from '../utils/intervalMs';
import { AutoScaleManager } from './AutoScaleManager';
import {
  applyLayoutSavedPrice,
  createLiveEdgeViewScale,
  createNewestCandleViewScale,
  defaultViewport,
  isTimeInViewport,
  resolveMarketSwitchViewScale,
  shiftNewestCandleClear,
  withoutLayout,
} from './liveEdge';
import { captureViewScale, restoreViewport } from './viewScale';

export class ViewportController {
  private _viewScale: ViewScaleState | null = null;
  /** A market switch waiting for the new market's bars (AGT-416). */
  private _pendingSwitch: MarketSwitchPlacement | null = null;
  /** The pending placement is a window the user picked (a layout), which no switch re-measures. */
  private _pendingSwitchPinned = false;
  /** The pending placement is on screen already, so a pan since then replaces it. */
  private _pendingSwitchShown = false;
  private _autoScaleManager = new AutoScaleManager();
  private _clearShare: () => number | undefined = () => undefined;
  /** The view is where the chart placed it at the live edge, not where the user did. */
  private _atDefaultPlacement = false;
  /** The time range last placed or reported, and whether that report changed it. */
  private _window: { startTime: number; endTime: number } | null = null;
  private _windowMoved = false;

  // ---------------------------------------------------------------------------
  // Core viewport operations
  // ---------------------------------------------------------------------------

  /**
   * Called on every viewport change (pan, zoom, etc.).
   *
   * Applies auto-scale if enabled, captures the viewScale state, and returns
   * the (possibly auto-scaled) viewport.
   */
  handleViewportChange(viewport: Viewport, bars: Bar[], intervalMs: number): Viewport {
    const fitted = this._autoScaleManager.applyToViewport(viewport, bars);
    this._viewScale = captureViewScale(fitted, bars, intervalMs);
    this._windowMoved = fitted.startTime !== this._window?.startTime || fitted.endTime !== this._window.endTime;
    this._window = fitted;
    return fitted;
  }

  /**
   * Called when new bars arrive (symbol/interval/reset change).
   *
   * If a viewScale exists, restores the viewport from it; otherwise calculates
   * a default viewport (first load). Then applies auto-scale and captures state.
   *
   * `withoutHistory`: the bars are live bars of a market whose history came back empty
   * (TEAL-847). A window that would leave the newest candle off screen has nothing to
   * scroll to, so it recentres on that candle, unless it is a picked layout's. With
   * nothing to restore the chart opens at the live edge.
   */
  handleBarsLoaded(
    bars: Bar[],
    intervalMs: number,
    { cachedPreview = false, withoutHistory = false }: { cachedPreview?: boolean; withoutHistory?: boolean } = {},
  ): Viewport {
    const pending = this._pendingSwitch;
    if (pending) {
      if (pending.layout || pending.rightEdge.kind !== 'newest') this._atDefaultPlacement = false;
      this._viewScale = resolveMarketSwitchViewScale(pending, bars, intervalMs);
      // A cached preview is replaced by the live page, which must resolve again.
      if (!cachedPreview) this._dropPendingSwitch();
    }
    if (withoutHistory && this._viewScale && !pending?.layout) {
      const { rightOffsetBars, visibleBarCount } = this._viewScale;
      if (rightOffsetBars < 0 || rightOffsetBars > visibleBarCount) {
        this._viewScale = createNewestCandleViewScale(visibleBarCount);
      }
    }
    // Sparse seconds bars span far more than DEFAULT_VISIBLE_BARS slots (TEAL-847).
    if (!this._viewScale && (withoutHistory || isSubMinuteIntervalMs(intervalMs))) {
      this._viewScale = createLiveEdgeViewScale(TealchartRenderer.DEFAULT_VISIBLE_BARS, this._clearShare());
      this._atDefaultPlacement = true;
    }
    let vp: Viewport;
    if (this._viewScale) {
      vp = restoreViewport(this._viewScale, bars, intervalMs);
    } else {
      vp = defaultViewport(bars, intervalMs, this._clearShare());
      this._atDefaultPlacement = true;
    }

    const newest = bars[bars.length - 1];
    const clearShare = this._clearShare();
    // A gap carried from another market was measured before the chart was turned or its axis grew.
    if (clearShare !== undefined && newest && this._atDefaultPlacement) {
      vp = shiftNewestCandleClear(vp, newest.time, intervalMs, clearShare);
    }
    vp = applyLayoutSavedPrice(this._autoScaleManager.applyToViewport(vp, bars), pending, this.isAutoScale('main'));
    this._window = vp;
    this._viewScale = captureViewScale(vp, bars, intervalMs);
    return vp;
  }

  /**
   * Keep `visibleBarCount` candles and nothing else: the next `handleBarsLoaded`
   * lands at the newest bar with the fresh-load right padding and a fitted axis.
   */
  restoreAtLiveEdge(visibleBarCount: number): void {
    this._dropPendingSwitch();
    this._viewScale = createLiveEdgeViewScale(visibleBarCount, this._clearShare());
    this._atDefaultPlacement = true;
  }

  /** Where to read the share of the view the newest candle stays out of; without one, placements are the usual ones. */
  setClearShareSource(source: () => number | undefined): void {
    this._clearShare = source;
  }

  /**
   * The price axis grew or the chart was resized: a view the chart placed itself moves until its newest
   * candle is clear again. Null when there is nothing to move: always so once the user placed the view, and
   * where the view does not follow the market (auto scale off, or the newest candle has left it).
   */
  keepNewestCandleClear(viewport: Viewport, bars: Bar[], intervalMs: number): Viewport | null {
    const clearShare = this._clearShare();
    const newest = bars[bars.length - 1];
    if (clearShare === undefined || !newest || !this._atDefaultPlacement) return null;
    if (!this.isAutoScale('main') || !isTimeInViewport(viewport, newest.time)) return null;
    const moved = shiftNewestCandleClear(viewport, newest.time, intervalMs, clearShare);
    return moved === viewport ? null : this.handleViewportChange(moved, bars, intervalMs);
  }

  /**
   * Called before any market change (symbol, timeframe or both) with the placement
   * `captureMarketSwitchPlacement` took from what is on screen. Null means nothing was
   * on screen to measure, so a switch still waiting for its bars keeps ITS placement;
   * falling back to the view scale counted the scroll position in the original
   * interval's bars (AGT-147). A hand-scaled axis belongs to the market and interval it
   * was scaled on, so auto scale comes back for every pane.
   */
  handleMarketSwitch(placement: MarketSwitchPlacement | null): void {
    const carried = this._pendingSwitch && withoutLayout(this._pendingSwitch);
    this._pendingSwitch = this._pendingSwitchPinned ? carried : (placement ?? carried);
    this._pendingSwitchShown = false;
    this._autoScaleManager.resetAll();
  }

  /**
   * The user panned or zoomed the bars on screen: a newer intent than a picked layout
   * still waiting for its bars (its load may have failed), so the next switch measures
   * the screen. The queued window still lands if its own load does.
   */
  handleUserPlacement(): void {
    if (this._pendingSwitchShown) this._dropPendingSwitch();
    // A reset, or auto scale turned back on, reports the window it was already on.
    if (this._windowMoved) this._atDefaultPlacement = false;
    this._pendingSwitchPinned = false;
  }

  /**
   * The next `handleBarsLoaded` lands at a picked layout's window, auto scale untouched.
   * Pinned: a switch made before that load lands keeps it, because what is on screen is
   * still the previous view, not the window the user asked for.
   */
  placeNextLoad(placement: MarketSwitchPlacement): void {
    this._pendingSwitch = placement;
    this._pendingSwitchPinned = true;
    this._pendingSwitchShown = false;
  }

  /** As `placeNextLoad`, for a view that is also `shown` now, over bars a load is about to replace. */
  placeViewOnNextLoad(placement: MarketSwitchPlacement, shown: boolean): void {
    this.placeNextLoad(placement);
    this._pendingSwitchShown = shown;
    if (shown) this._atDefaultPlacement = false;
  }

  /** A switch or a picked layout is still waiting for its bars. */
  hasPendingPlacement(): boolean {
    return this._pendingSwitch !== null;
  }

  /** A window applied to the bars on screen now replaces any queued placement. */
  clearPendingPlacement(): void {
    this._atDefaultPlacement = false;
    this._dropPendingSwitch();
  }

  /** Says nothing about who placed the view: a switch that landed at the live edge is still the chart's own. */
  private _dropPendingSwitch(): void {
    this._pendingSwitch = null;
    this._pendingSwitchPinned = false;
    this._pendingSwitchShown = false;
  }

  /**
   * Called when the user clicks the reset button.
   *
   * Re-enables auto-scale for all panes, recalculates the default viewport,
   * applies auto-scale, and captures state.
   */
  handleReset(bars: Bar[], intervalMs: number): Viewport {
    this._autoScaleManager.resetAll();
    let vp = defaultViewport(bars, intervalMs, this._clearShare());
    vp = this._autoScaleManager.applyToViewport(vp, bars);
    this._atDefaultPlacement = true;
    this._window = vp;
    this._viewScale = captureViewScale(vp, bars, intervalMs);
    return vp;
  }

  // ---------------------------------------------------------------------------
  // Auto-scale delegation
  // ---------------------------------------------------------------------------

  /** Where to read the chrome drawn over the main pane (the web top bar), which every fit clears. */
  setMainPaneCoverSource(source: () => PaneCover | null): void {
    this._autoScaleManager.setMainPaneCoverSource(source);
  }

  /**
   * Check if auto-scale is enabled for a given pane.
   */
  isAutoScale(paneId: string): boolean {
    return this._autoScaleManager.isAutoScale(paneId);
  }

  /** The pane's own setting under any price range the program holds: what a layout saves. */
  isAutoScaleSetting(paneId: string): boolean {
    return this._autoScaleManager.isAutoScaleSetting(paneId);
  }

  /** Hold the main pane's price range where the program put it, or hand it back to its setting. */
  setMainPriceHeld(held: boolean): void {
    this._autoScaleManager.setMainPriceHeld(held);
  }

  /**
   * Disable auto-scale for a specific pane (e.g., when user Y-axis drags).
   */
  disableAutoScale(paneId: string): void {
    this._autoScaleManager.disableAutoScale(paneId);
  }

  /**
   * Re-enable auto-scale for one pane (the price-scale menu's Auto toggle).
   */
  enableAutoScale(paneId: string): void {
    this._autoScaleManager.enableAutoScale(paneId);
  }

  /** The pane has another id now, and keeps its auto-scale setting. */
  renamePane(paneId: string, newId: string): void {
    this._autoScaleManager.renamePane(paneId, newId);
  }

  /**
   * Re-enable auto-scale for every indicator pane (the indicator panes were replaced).
   */
  resetIndicatorPaneAutoScale(): void {
    this._autoScaleManager.resetIndicatorPanes();
  }

  /**
   * Check if any pane has had auto-scale disabled (for reset button visibility).
   */
  hasDisabledAutoScale(): boolean {
    return this._autoScaleManager.hasDisabledPanes();
  }

  // ---------------------------------------------------------------------------
  // Indicator pane Y ranges
  // ---------------------------------------------------------------------------

  /**
   * Compute auto-scaled Y ranges for indicator panes.
   *
   * @param panes - Array of indicator pane descriptors
   * @param plots - All plot outputs from tealscript
   * @param bars - The bars array
   * @param startTime - Visible range start time
   * @param endTime - Visible range end time
   * @returns Map from pane ID to { yMin, yMax }
   */
  computePaneYRanges(
    panes: { id: string; fixedRange?: boolean; indicatorIds: string[] }[],
    plots: PlotOutput[],
    bars: Bar[],
    startTime: number,
    endTime: number,
  ): Map<string, { yMin: number; yMax: number }> {
    const ranges = new Map<string, { yMin: number; yMax: number }>();

    for (const pane of panes) {
      if (pane.fixedRange) continue;

      const range = this._autoScaleManager.applyToPaneYRange(
        pane.id,
        plots,
        pane.indicatorIds,
        bars,
        startTime,
        endTime,
      );

      if (range) {
        ranges.set(pane.id, range);
      }
    }

    return ranges;
  }
}
