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
import type { IntervalSwitchPlacement } from './liveEdge';

import { TealchartRenderer } from '../TealchartRenderer';
import { AutoScaleManager } from './AutoScaleManager';
import { createLiveEdgeViewScale, resolveIntervalSwitchViewScale } from './liveEdge';
import { captureViewScale, restoreViewport } from './viewScale';

export class ViewportController {
  private _viewScale: ViewScaleState | null = null;
  /** A timeframe switch waiting for the new interval's bars (AGT-416). */
  private _intervalSwitch: IntervalSwitchPlacement | null = null;
  private _autoScaleManager = new AutoScaleManager();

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
    return fitted;
  }

  /**
   * Called when new bars arrive (symbol/interval/reset change).
   *
   * If a viewScale exists, restores the viewport from it; otherwise calculates
   * a default viewport (first load). Then applies auto-scale and captures state.
   */
  handleBarsLoaded(
    bars: Bar[],
    intervalMs: number,
    { cachedPreview = false }: { cachedPreview?: boolean } = {},
  ): Viewport {
    if (this._intervalSwitch) {
      this._viewScale = resolveIntervalSwitchViewScale(this._intervalSwitch, bars, intervalMs);
      // A cached preview is replaced by the live page, which must resolve again.
      if (!cachedPreview) this._intervalSwitch = null;
    }
    let vp: Viewport;
    if (this._viewScale) {
      vp = restoreViewport(this._viewScale, bars, intervalMs);
    } else {
      vp = TealchartRenderer.calculateViewport(bars);
    }

    vp = this._autoScaleManager.applyToViewport(vp, bars);
    this._viewScale = captureViewScale(vp, bars, intervalMs);
    return vp;
  }

  /**
   * Keep `visibleBarCount` candles and nothing else: the next `handleBarsLoaded`
   * lands at the newest bar with the fresh-load right padding and a fitted axis.
   */
  restoreAtLiveEdge(visibleBarCount: number): void {
    this._intervalSwitch = null;
    this._viewScale = createLiveEdgeViewScale(visibleBarCount);
  }

  /**
   * Called before a timeframe switch with the placement `captureIntervalSwitchPlacement`
   * took. A switch still waiting for its bars keeps ITS placement: the next one has no
   * bars of its own to measure, and the old view scale counts the scroll position in
   * the original interval's bars (AGT-147). Auto scale comes back, as on native.
   */
  handleIntervalChange(placement: IntervalSwitchPlacement | null): void {
    this._intervalSwitch ??= placement;
    this._autoScaleManager.resetAll();
  }

  /**
   * Called when the chart switches to a different market.
   *
   * A manually scaled price axis is a statement about the prices of the market
   * it was scaled on, so it must not survive the switch: auto-scale comes back
   * for every pane and the next `handleBarsLoaded` refits prices to the bars
   * that actually arrive. Without this, dragging the price axis once meant
   * every later symbol inherited that market's range, which on a market priced
   * far from it collapses the candles into an unreadable sliver.
   *
   * The captured viewScale is deliberately kept, so how far in the user was
   * zoomed survives the switch. Only the price range is recomputed.
   */
  handleSymbolChange(): void {
    this._intervalSwitch = null;
    this._autoScaleManager.resetAll();
  }

  /**
   * Called when the user clicks the reset button.
   *
   * Re-enables auto-scale for all panes, recalculates the default viewport,
   * applies auto-scale, and captures state.
   */
  handleReset(bars: Bar[], intervalMs: number): Viewport {
    this._autoScaleManager.resetAll();
    let vp = TealchartRenderer.calculateViewport(bars);
    vp = this._autoScaleManager.applyToViewport(vp, bars);
    this._viewScale = captureViewScale(vp, bars, intervalMs);
    return vp;
  }

  // ---------------------------------------------------------------------------
  // Auto-scale delegation
  // ---------------------------------------------------------------------------

  /**
   * Check if auto-scale is enabled for a given pane.
   */
  isAutoScale(paneId: string): boolean {
    return this._autoScaleManager.isAutoScale(paneId);
  }

  /**
   * Disable auto-scale for a specific pane (e.g., when user Y-axis drags).
   */
  disableAutoScale(paneId: string): void {
    this._autoScaleManager.disableAutoScale(paneId);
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
