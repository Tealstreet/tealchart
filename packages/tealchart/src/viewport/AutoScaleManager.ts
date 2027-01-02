/**
 * AutoScaleManager - Unified auto-scale state management for all chart panes.
 *
 * Tracks per-pane auto-scale enabled/disabled state and provides methods
 * to compute auto-scaled viewports (main pane) and Y ranges (indicator panes).
 *
 * No DOM, React, or Skia dependencies - pure TypeScript class.
 */

import type { PlotOutput } from '@tealstreet/tealscript';
import type { Bar, Viewport } from '../types';
import type { PaneCover } from './viewScale';

import { applyAutoScale, getVisiblePlotRange } from './viewScale';

export class AutoScaleManager {
  /**
   * Per-pane auto-scale state. Missing keys default to true (auto-scale enabled).
   * 'main' is the key for the main chart pane.
   */
  private _paneAutoScale = new Map<string, boolean>();
  private _getMainPaneCover: () => PaneCover | null = () => null;
  /** A price range set by the program is held over the main pane's own setting, which stays as it was. */
  private _mainPriceHeld = false;

  /** Chrome over the main pane that fitted candles stay below, read at every fit. */
  setMainPaneCoverSource(source: () => PaneCover | null): void {
    this._getMainPaneCover = source;
  }

  /**
   * Check if auto-scale is enabled for a given pane.
   * Returns true by default (if the pane hasn't been explicitly disabled).
   */
  isAutoScale(paneId: string): boolean {
    if (paneId === 'main' && this._mainPriceHeld) return false;
    return this.isAutoScaleSetting(paneId);
  }

  /** The pane's own setting, which a held price range does not change: what a layout saves. */
  isAutoScaleSetting(paneId: string): boolean {
    return this._paneAutoScale.get(paneId) ?? true;
  }

  /** Any change of the setting itself, by the user or a market switch, ends the hold. */
  setMainPriceHeld(held: boolean): void {
    this._mainPriceHeld = held;
  }

  /**
   * Disable auto-scale for a specific pane (e.g., when user Y-axis drags).
   */
  disableAutoScale(paneId: string): void {
    if (paneId === 'main') this._mainPriceHeld = false;
    this._paneAutoScale.set(paneId, false);
  }

  /**
   * Enable auto-scale for a specific pane.
   */
  enableAutoScale(paneId: string): void {
    if (paneId === 'main') this._mainPriceHeld = false;
    this._paneAutoScale.set(paneId, true);
  }

  renamePane(paneId: string, newId: string): void {
    const setting = this._paneAutoScale.get(paneId);
    if (setting === undefined) return;
    this._paneAutoScale.delete(paneId);
    this._paneAutoScale.set(newId, setting);
  }

  /**
   * Re-enable auto-scale for ALL panes(e.g., when user clicks reset button).
   */
  resetAll(): void {
    this._mainPriceHeld = false;
    this._paneAutoScale.clear();
  }

  /**
   * Re-enable auto-scale for every indicator pane, leaving the main pane as it is
   * (indicator panes were replaced and their ids are reused).
   */
  resetIndicatorPanes(): void {
    for (const paneId of [...this._paneAutoScale.keys()]) {
      if (paneId !== 'main') this._paneAutoScale.delete(paneId);
    }
  }

  /**
   * Check if any pane has had auto-scale explicitly disabled.
   * Used for reset button visibility.
   */
  hasDisabledPanes(): boolean {
    for (const enabled of this._paneAutoScale.values()) {
      if (!enabled) return true;
    }
    return false;
  }

  /**
   * Apply auto-scale to the main pane viewport.
   * If auto-scale is enabled for 'main', fits the price axis to visible bars.
   * Otherwise, returns the viewport unchanged.
   */
  applyToViewport(viewport: Viewport, bars: Bar[], padding: number = 0.1): Viewport {
    if (!this.isAutoScale('main')) {
      return viewport;
    }
    return applyAutoScale(viewport, bars, padding, this._getMainPaneCover());
  }

  /**
   * Compute the auto-scaled Y range for an indicator pane.
   *
   * Filters plot values to the visible time range [startTime, endTime]
   * and returns {yMin, yMax} with padding. Returns null if auto-scale
   * is disabled for this pane or no visible values exist.
   */
  applyToPaneYRange(
    paneId: string,
    plots: PlotOutput[],
    indicatorIds: string[],
    bars: Bar[],
    startTime: number,
    endTime: number,
    padding: number = 0.1,
  ): { yMin: number; yMax: number } | null {
    if (!this.isAutoScale(paneId)) {
      return null;
    }

    const range = getVisiblePlotRange(plots, indicatorIds, bars, startTime, endTime, padding);
    if (!range) {
      return null;
    }

    return { yMin: range.min, yMax: range.max };
  }
}
