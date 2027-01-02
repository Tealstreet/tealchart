/**
 * PaneManager - Unified pane management for chart regions
 *
 * The main chart and indicator panes are all represented as ChartPane objects.
 * This provides a consistent interface for layout calculation and rendering.
 */

import type {
  ChartPane,
  ComputedPane,
  PaneLayout,
  UnifiedPaneLayout,
} from '../types';

import { createIndicatorPaneId } from '../indicators/indicatorPanes';
import { computePaneGeometry } from '../layout/chartGeometry';
import { DEFAULT_INDICATOR_PANE_HEIGHT, MIN_PANE_HEIGHT, TIME_AXIS_HEIGHT } from '../types';
import { IDLE_PANE_MAXIMIZE_STATE, type PaneMaximizeState, togglePaneMaximize } from '../utils/paneMaximize';

/**
 * Computed pane position for rendering (legacy - use ComputedPane instead)
 * @deprecated Use ComputedPane from types.ts
 */
export interface PaneOffset {
  /** Pixel offset from top of chart */
  top: number;
  /** Pixel height of this pane */
  height: number;
  /** Y-axis minimum for this pane */
  yMin: number;
  /** Y-axis maximum for this pane */
  yMax: number;
}

/**
 * Options for adding an indicator to a pane
 */
export interface AddIndicatorOptions {
  indicatorId: string;
  overlay: boolean;
  yAxisRange?: { min: number; max: number };
  /** The pane to open, or to join when it is there. Without it the indicator opens one of its own. */
  paneId?: string;
}

/**
 * PaneManager handles layout and Y-axis calculations for all chart panes.
 * Uses the unified ChartPane system where main chart is "just another pane".
 */
export class PaneManager {
  /** All panes in render order (main first, then indicators) */
  private panes: ChartPane[] = [];

  /** Pixels reserved for time axis */
  private timeAxisHeight = TIME_AXIS_HEIGHT;

  /** Maximize bookkeeping, shared with native through `togglePaneMaximize`. */
  private _maximizeState: PaneMaximizeState = IDLE_PANE_MAXIMIZE_STATE;

  constructor() {
    // Initialize with just the main pane
    this.panes = [this.createMainPane()];
  }

  /**
   * Create the main pane (always present)
   */
  private createMainPane(): ChartPane {
    return {
      id: 'main',
      type: 'main',
      heightRatio: 1.0, // Takes all space when alone
      yMin: 0,
      yMax: 0, // Set from viewport at render time
      fixedRange: false,
    };
  }

  /**
   * Add an indicator to the pane system
   * - Overlay indicators: render on main pane (no-op)
   * - Non-overlay indicators: create a new pane, or join the one `paneId` names
   */
  addIndicator(options: AddIndicatorOptions): void {
    const { indicatorId, overlay, yAxisRange } = options;

    if (overlay) {
      // Overlay indicators render on main pane, nothing to do
      return;
    }

    // If maximized, restore first so the new pane gets proper layout
    this._restoreFromMaximize();

    const existingPane = options.paneId ? this.getIndicatorPanes().find(({ id }) => id === options.paneId) : null;

    if (existingPane) {
      existingPane.indicatorIds = existingPane.indicatorIds || [];
      existingPane.indicatorIds.push(indicatorId);
      return;
    }

    // Create new indicator pane
    const newPane: ChartPane = {
      id: options.paneId ?? this.createOwnPaneId(indicatorId),
      type: 'indicator',
      heightRatio: DEFAULT_INDICATOR_PANE_HEIGHT,
      yMin: yAxisRange?.min ?? 0,
      yMax: yAxisRange?.max ?? 100,
      fixedRange: yAxisRange !== undefined,
      indicatorIds: [indicatorId],
    };

    this.panes.push(newPane);
    this.rebalanceHeights();
  }

  /**
   * Remove an indicator from the pane system
   */
  removeIndicator(indicatorId: string): void {
    for (let i = this.panes.length - 1; i >= 0; i--) {
      const pane = this.panes[i];

      // Skip main pane
      if (pane.type === 'main') continue;

      const indicatorIds = pane.indicatorIds || [];
      const idx = indicatorIds.indexOf(indicatorId);

      if (idx !== -1) {
        indicatorIds.splice(idx, 1);

        // Remove empty indicator panes
        if (indicatorIds.length === 0) {
          // If the maximized pane is being removed, restore first
          if (this._maximizeState.maximizedPaneId === pane.id) {
            this._restoreFromMaximize();
          }
          // Also clean up saved ratios for this pane
          this._forgetSavedHeightRatio(pane.id);

          this.panes.splice(i, 1);
          this.rebalanceHeights();
        }
        return;
      }
    }
  }

  /** The pane keeps its place, height, range and indicators. No pane may have the new id yet. */
  renamePane(paneId: string, newId: string): void {
    const pane = this.panes.find(({ id }) => id === paneId);
    if (!pane) return;
    pane.id = newId;
    const { maximizedPaneId, savedHeightRatios } = this._maximizeState;
    const rename = (id: string) => (id === paneId ? newId : id);
    this._maximizeState = {
      maximizedPaneId: maximizedPaneId && rename(maximizedPaneId),
      savedHeightRatios:
        savedHeightRatios &&
        Object.fromEntries(Object.entries(savedHeightRatios).map(([id, height]) => [rename(id), height])),
    };
  }

  /**
   * Get the pane for an indicator (or null if overlay/on main pane)
   */
  getPaneForIndicator(indicatorId: string): ChartPane | null {
    for (const pane of this.panes) {
      if (pane.type === 'indicator' && pane.indicatorIds?.includes(indicatorId)) {
        return pane;
      }
    }
    return null;
  }

  /**
   * Check if an indicator is an overlay (renders on main pane)
   */
  isOverlay(indicatorId: string): boolean {
    return this.getPaneForIndicator(indicatorId) === null;
  }

  /**
   * Get the main pane
   */
  getMainPane(): ChartPane {
    return this.panes.find((p) => p.type === 'main')!;
  }

  /**
   * Get all panes in render order
   */
  getPanes(): ChartPane[] {
    return this.panes;
  }

  /**
   * Get indicator panes only (excludes main)
   */
  getIndicatorPanes(): ChartPane[] {
    return this.panes.filter((p) => p.type === 'indicator');
  }

  /**
   * Get the unified pane layout
   */
  getUnifiedLayout(): UnifiedPaneLayout {
    return {
      panes: this.panes,
      timeAxisHeight: this.timeAxisHeight,
    };
  }

  /**
   * Compute pixel positions for all panes
   *
   * @param totalHeight - Total canvas height including time axis
   * @returns Array of ComputedPane with pixel positions
   */
  computeLayout(totalHeight: number): ComputedPane[] {
    return computePaneGeometry({
      paneLayout: this.getUnifiedLayout(),
      height: totalHeight,
    });
  }

  /**
   * Update Y-axis range for a pane (for auto-scaling)
   */
  updatePaneRange(paneId: string, yMin: number, yMax: number): void {
    const pane = this.panes.find((p) => p.id === paneId);
    if (pane && !pane.fixedRange && pane.autoScale !== false) {
      pane.yMin = yMin;
      pane.yMax = yMax;
    }
  }

  /**
   * Pin a pane's range because the user scaled its axis by hand. Auto-scale
   * stops fighting it, and unlike `fixedRange` it can be handed back.
   */
  setPaneManualRange(paneId: string, yMin: number, yMax: number): void {
    const pane = this.panes.find((p) => p.id === paneId);
    if (!pane || !Number.isFinite(yMin) || !Number.isFinite(yMax) || yMax <= yMin) return;
    pane.yMin = yMin;
    pane.yMax = yMax;
    pane.autoScale = false;
  }

  /** Hand a pane back to auto-scale. */
  resetPaneAutoScale(paneId: string): void {
    const pane = this.panes.find((p) => p.id === paneId);
    if (pane) pane.autoScale = true;
  }

  /**
   * Convert a value to Y pixel position within a computed pane
   */
  valueToY(value: number, pane: ComputedPane): number {
    const range = pane.yMax - pane.yMin;
    if (range === 0) return pane.top + pane.height / 2;

    const ratio = (pane.yMax - value) / range;
    return pane.top + ratio * pane.height;
  }

  /**
   * Convert Y pixel position to value within a computed pane
   */
  yToValue(y: number, pane: ComputedPane): number {
    const ratio = (y - pane.top) / pane.height;
    return pane.yMax - ratio * (pane.yMax - pane.yMin);
  }

  /**
   * Find which pane contains a given Y coordinate
   */
  getPaneAtY(y: number, computedPanes: ComputedPane[]): ComputedPane | null {
    for (const pane of computedPanes) {
      if (y >= pane.top && y < pane.bottom) {
        return pane;
      }
    }
    return null;
  }

  /** A study a host made can have the id of a saved indicator, whose pane it must not join. */
  private createOwnPaneId(indicatorId: string): string {
    let id = createIndicatorPaneId(indicatorId);
    while (this.panes.some((pane) => pane.id === id)) id += '_';
    return id;
  }

  /**
   * Take the heights a divider drag produced.
   *
   * The drag used to keep them in `ChartCore`, which layered them over whatever
   * this manager reported - so maximizing a pane changed the ratios here and
   * the stale drag heights overwrote them on every render, and double-click
   * did nothing until a reload cleared them. One owner: the drag writes here,
   * and maximize saves and restores what the drag left.
   */
  setPaneHeightRatios(heights: readonly { paneId: string; heightRatio: number }[]): void {
    for (const { paneId, heightRatio } of heights) {
      if (!Number.isFinite(heightRatio) || heightRatio <= 0) continue;
      const pane = this.panes.find((candidate) => candidate.id === paneId);
      if (!pane) continue;
      pane.heightRatio = heightRatio;
      // A pane resized by hand is no longer the size the maximize remembers.
      this._forgetSavedHeightRatio(paneId);
    }
  }

  /**
   * Rebalance pane heights when panes are added/removed
   */
  private rebalanceHeights(): void {
    const indicatorPanes = this.getIndicatorPanes();
    const numIndicatorPanes = indicatorPanes.length;
    const mainPane = this.getMainPane();

    if (numIndicatorPanes === 0) {
      // No indicator panes - main takes all space
      mainPane.heightRatio = 1.0;
      return;
    }

    // Calculate total indicator pane height
    const indicatorPanesHeight = numIndicatorPanes * DEFAULT_INDICATOR_PANE_HEIGHT;

    // Shrink main pane to accommodate indicator panes
    const availableForMain = 1 - indicatorPanesHeight;

    // Ensure minimum main pane height
    const minMainHeight = 0.4;
    mainPane.heightRatio = Math.max(minMainHeight, availableForMain);

    // If we don't have enough space, shrink indicator panes proportionally
    const remainingForIndicators = 1 - mainPane.heightRatio;

    if (numIndicatorPanes > 0) {
      const heightPerPane = Math.max(MIN_PANE_HEIGHT, remainingForIndicators / numIndicatorPanes);
      for (const pane of indicatorPanes) {
        pane.heightRatio = heightPerPane;
      }
    }
  }

  /** Puts these panes first, in this order. The main pane stays on top and the others keep their place after them. */
  orderPanes(paneIds: readonly string[]): void {
    const place = (pane: ChartPane): number => (pane.type === 'main' ? -1 : paneIds.indexOf(pane.id) >>> 0);
    this.panes.sort((a, b) => place(a) - place(b));
  }

  /**
   * Reset the pane manager (clear all indicator panes)
   */
  reset(): void {
    this.panes = [this.createMainPane()];
    this._maximizeState = IDLE_PANE_MAXIMIZE_STATE;
  }

  // ===========================================================================
  // Maximize / Restore
  // ===========================================================================

  /**
   * Toggle maximize for a pane. If already maximized to this pane, restore.
   * If maximized to a different pane, switch to this one.
   * No-op when only one pane exists.
   */
  toggleMaximizePane(paneId: string): void {
    this._applyMaximizeToggle(togglePaneMaximize(this._maximizeState, this.panes, paneId));
  }

  private _applyMaximizeToggle(toggled: ReturnType<typeof togglePaneMaximize>): void {
    if (!toggled) return;

    for (const pane of this.panes) {
      const heightRatio = toggled.heightRatios[pane.id];
      if (heightRatio !== undefined) pane.heightRatio = heightRatio;
    }
    this._maximizeState = toggled.state;
  }

  /** Put the panes back, for the layout changes that cannot stay maximized. */
  private _restoreFromMaximize(): void {
    const { maximizedPaneId } = this._maximizeState;
    if (maximizedPaneId === null) return;
    this._applyMaximizeToggle(togglePaneMaximize(this._maximizeState, this.panes, maximizedPaneId));
    this._maximizeState = IDLE_PANE_MAXIMIZE_STATE;
  }

  private _forgetSavedHeightRatio(paneId: string): void {
    const saved = this._maximizeState.savedHeightRatios;
    if (!saved || saved[paneId] === undefined) return;
    const { [paneId]: _removed, ...rest } = saved;
    this._maximizeState = { ...this._maximizeState, savedHeightRatios: rest };
  }

  /**
   * Whether any pane is currently maximized
   */
  isMaximized(): boolean {
    return this._maximizeState.maximizedPaneId !== null;
  }

  /**
   * Get the ID of the currently maximized pane (null if none)
   */
  getMaximizedPaneId(): string | null {
    return this._maximizeState.maximizedPaneId;
  }

  // ===========================================================================
  // Legacy API for backward compatibility
  // ===========================================================================

  /**
   * Get the legacy PaneLayout format
   * @deprecated Use getUnifiedLayout() instead
   */
  getLayout(): PaneLayout {
    const mainPane = this.getMainPane();
    const indicatorPanes = this.getIndicatorPanes();

    return {
      mainPaneHeight: mainPane.heightRatio,
      volumePaneHeight: 0, // Volume is now an overlay on main pane
      indicatorPanes: indicatorPanes.map((p) => ({
        id: p.id,
        indicatorIds: p.indicatorIds || [],
        heightRatio: p.heightRatio,
        yMin: p.yMin,
        yMax: p.yMax,
        fixedRange: p.fixedRange,
        autoScale: p.autoScale,
      })),
    };
  }

  /**
   * Calculate pixel offsets in legacy format
   * @deprecated Use computeLayout() instead
   */
  calculatePaneOffsets(totalHeight: number): Map<string, PaneOffset> {
    const computed = this.computeLayout(totalHeight);
    const offsets = new Map<string, PaneOffset>();

    for (const pane of computed) {
      offsets.set(pane.id, {
        top: pane.top,
        height: pane.height,
        yMin: pane.yMin,
        yMax: pane.yMax,
      });
    }

    return offsets;
  }
}
