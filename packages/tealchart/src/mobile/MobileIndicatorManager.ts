/**
 * MobileIndicatorManager - Class-based indicator management (matches web pattern)
 *
 * This class mirrors web's TealchartWidget indicator management:
 * - Web: TealchartWidget uses TealscriptManager (WebWorker-based)
 * - Mobile: MobileIndicatorManager requires the compiled WebView host
 *
 * Usage in React:
 * ```typescript
 * const indicatorManager = useRef(new MobileIndicatorManager()).current;
 * const [, forceUpdate] = useReducer(x => x + 1, 0);
 *
 * useEffect(() => {
 *   indicatorManager.setOnUpdate(forceUpdate);
 * }, []);
 * ```
 */
import type {
  DrawingOutput,
  FromWorkerMessage,
  IndicatorDeclarationMetadata,
  InputDefinition,
  PlotOutput,
  Program,
  RequestCorporateActionQuery,
  RequestCurrencyRateQuery,
  RequestDatafeed,
  RequestDatafeedErrorCode,
  RequestEconomicSeriesQuery,
  RequestFinancialMetricQuery,
  RequestFootprintQuery,
  RequestQuandlSeriesQuery,
  RequestSeriesQuery,
  RuntimeProfile,
  TealscriptExecutionBackend,
  TealscriptRuntimeOptions,
  WorkerError,
} from '@tealstreet/tealscript';
import type { EventCallback } from '../events/EventEmitter';
import type { IndicatorInstance, PlotStyleOverride } from '../state/chartState';
import type { Bar, TealscriptRequestDataResolver, UnifiedPaneLayout } from '../types';

import { parse, TealscriptParseError } from '@tealstreet/tealscript';
import { resolveIndicatorWarmupBars } from '../core/historyWarmup';
import { LogCategory, TealchartLogger } from '../debug/TealchartLogger';
import { EventEmitter } from '../events/EventEmitter';
import { type BuiltinIndicator, withIndicatorInputDefaults } from '../indicators/builtinIndicators';
import { PaneManager } from '../rendering/PaneManager';
import { getPlotOhlcGeometry } from '../rendering/plotOhlcGeometry';
import { TealscriptManager } from '../tealscript/TealscriptManager';
import { applyNativeIndicatorStyle, filterNativeIndicatorStyles } from './nativeIndicatorStyles';
import {
  areNativeDrawingOutputsEqual,
  diffNativeIndicatorPlotTail,
  type NativeIndicatorPlotTailDiff,
} from './render/nativeIndicatorTail';

const DISPLAY_PANE = 1;

/**
 * An active indicator instance
 */
export interface ActiveIndicator {
  /** Unique instance ID (different from indicator.id - allows multiple of same indicator) */
  instanceId: string;
  /** The base indicator definition */
  indicator: BuiltinIndicator;
  /** Built-in id to write into saved chart layouts when the indicator was created from a built-in id. */
  layoutBuiltinId?: string;
  /** Current input values */
  inputs?: Record<string, unknown>;
  /** Parsed AST (cached for performance) */
  ast?: Program;
  /** Style overrides for plots */
  styleOverrides?: PlotStyleOverride[];
  /** Its id in the saved layout, which stays the same when the chart is built again. */
  layoutId?: string;
  /** The pane it opens or joins (`IndicatorInstance.paneId`) */
  paneId?: string;
  /** Whether this indicator currently contributes plots/drawings */
  isVisible: boolean;
  /** Pine indicator declaration metadata discovered during execution */
  declaration?: IndicatorDeclarationMetadata;
  /** Last Tealscript execution profile for diagnostics and backend rollout visibility. */
  runtimeProfile?: RuntimeProfile;
}

/**
 * Indicator pane info for rendering
 */
export interface IndicatorPaneInfo {
  name: string;
  overlay: boolean;
  yAxisRange?: { min: number; max: number };
  explicitPlotZOrder?: boolean;
  format?: string;
  inputs?: Record<string, unknown>;
  precision?: number;
  scale?: string;
}

/**
 * Options for adding a caller-provided Tealscript indicator.
 */
export interface MobileTealscriptIndicatorOptions {
  /** Stable script/instance ID. A generated ID is used when omitted. */
  id?: string;
  /** Raw Tealscript source. */
  code: string;
  /** Built-in indicator id used for layout restore, when this source came from the built-in registry. */
  builtinId?: string;
  /** Display name shown in pane labels/settings. */
  name?: string;
  /** Whether the indicator renders on the main price pane. Defaults to false. */
  overlay?: boolean;
  /** Runtime input values. */
  inputs?: Record<string, unknown>;
  /** Fixed Y range for oscillator-style panes. */
  yAxisRange?: { min: number; max: number };
  /** Its id in the saved layout. The script's own id when omitted. */
  layoutId?: string;
  /** The pane it opens or joins. Without it, one of its own. */
  paneId?: string;
}

export interface MobileIndicatorManagerOptions {
  createWorker?: () => Worker;
  tealscriptExecutionBackend?: TealscriptExecutionBackend;
  getRuntimeOptions?: () => TealscriptRuntimeOptions | undefined;
  getLibraries?: () => Map<string, Program> | undefined;
  getRequestDatafeed?: () => RequestDatafeed | undefined;
}

const getLayoutId = ({ instanceId, layoutId }: ActiveIndicator): string => layoutId ?? instanceId;

export type MobileIndicatorErrorCallback =(scriptId: string, error: WorkerError) => void;

const MOBILE_INDICATOR_ERROR_EVENT = 'indicator:error';
type RequestDataMessage = Extract<FromWorkerMessage, { type: 'requestData' }>;

export type NativeIndicatorPlotsTailCallback = (
  styledPlots: readonly PlotOutput[],
  diff: NativeIndicatorPlotTailDiff | null,
) => boolean;

/**
 * MobileIndicatorManager - React-agnostic class for managing indicators
 *
 * Mobile TealScript execution is intentionally unavailable until the compiled
 * WebView host lands. Inline execution was removed.
 */
export class MobileIndicatorManager {
  private _paneManager: PaneManager;
  private _onIndicatorsChanged: (() => void) | null = null;
  private _indicators: ActiveIndicator[] = [];
  private _undrawn: readonly IndicatorInstance[] = [];
  /** What is left of the layout as it was loaded: an indicator leaves it when it is removed from the chart. */
  private _loadedLayout: readonly IndicatorInstance[] = [];
  private _hasUnreadPanes = false;
  private _plots: PlotOutput[] = [];
  private _styledPlotsRevision = -1;
  private _styledPlots: PlotOutput[] = [];
  private _drawings: DrawingOutput[] = [];
  private _astCache: Map<string, Program> = new Map();
  private _inputDefsCache: Map<string, InputDefinition[]> = new Map();
  private _declarationCache: Map<string, IndicatorDeclarationMetadata> = new Map();
  private _bars: Bar[] = [];
  private _onUpdate: (() => void) | null = null;
  private _onHistoryRequirementChanged: (() => void) | null = null;
  private _onPlotsTail: NativeIndicatorPlotsTailCallback | null = null;
  private _events = new EventEmitter();
  private _logger = new TealchartLogger({
    consoleOutput: false,
    consolePrefix: '[MobileIndicatorManager]',
  });
  private _lastErrorKeys: Map<string, string> = new Map();
  private _instanceCounter = 0;
  private _plotsRevision = 0;
  private _indicatorsRevision = 0;
  private _getLibraries: (() => Map<string, Program> | undefined) | undefined;
  private _getRuntimeOptions: (() => TealscriptRuntimeOptions | undefined) | undefined;
  private _getRequestDatafeed: (() => RequestDatafeed | undefined) | undefined;
  private _tealscriptExecutionBackend: TealscriptExecutionBackend | undefined;
  private _tealscriptManager: TealscriptManager | undefined;

  constructor(options: MobileIndicatorManagerOptions = {}) {
    this._paneManager = new PaneManager();
    this._getRuntimeOptions = options.getRuntimeOptions;
    this._getLibraries = options.getLibraries;
    this._getRequestDatafeed = options.getRequestDatafeed;
    this._tealscriptExecutionBackend = options.tealscriptExecutionBackend;
    if (options.createWorker) {
      this._tealscriptManager = new TealscriptManager({
        createWorker: options.createWorker,
        getLibraries: () => this._getLibraries?.() ?? new Map(),
        getRuntimeOptions: this._createRuntimeOptions,
        onDeclarationDiscovered: this._handleDeclarationDiscovered,
        onDrawingsUpdated: this._handleDrawingsUpdated,
        onError: this._emitError,
        onInputsDiscovered: this._handleInputsDiscovered,
        onPlotsUpdated: this._handlePlotsUpdated,
        onScriptRemoved: this._handleScriptRemoved,
        resolveRequestData: this._resolveRequestData,
      });
    }
  }

  setLibrariesProvider(getLibraries: (() => Map<string, Program> | undefined) | undefined): void {
    if (this._getLibraries === getLibraries) return;
    this._getLibraries = getLibraries;
    this._restartWorkerScripts();
    this._recomputePlots();
  }

  setRuntimeOptionsProvider(getRuntimeOptions: (() => TealscriptRuntimeOptions | undefined) | undefined): void {
    if (this._getRuntimeOptions === getRuntimeOptions) return;
    this._getRuntimeOptions = getRuntimeOptions;
    this._restartWorkerScripts();
    this._recomputePlots();
  }

  setRequestDatafeedProvider(getRequestDatafeed: (() => RequestDatafeed | undefined) | undefined): void {
    if (this._getRequestDatafeed === getRequestDatafeed) return;
    this._getRequestDatafeed = getRequestDatafeed;
    this._restartWorkerScripts();
    this._recomputePlots();
  }

  setTealscriptBackendSelection(options: { tealscriptExecutionBackend?: TealscriptExecutionBackend }): void {
    if (this._tealscriptExecutionBackend === options.tealscriptExecutionBackend) {
      return;
    }
    this._tealscriptExecutionBackend = options.tealscriptExecutionBackend;
    this._restartWorkerScripts();
    this._recomputePlots();
  }

  /** Largest TealScript `historyRequirement.bars` across active indicators. */
  getHistoryRequirementBars(): number {
    return resolveIndicatorWarmupBars(
      this._indicators.map((indicator) => this._declarationCache.get(indicator.instanceId) ?? indicator.declaration),
    );
  }

  setOnHistoryRequirementChanged(callback: (() => void) | null): void {
    this._onHistoryRequirementChanged = callback;
  }

  /**
   * Subscribe to state changes
   * React can use this to trigger re-renders when indicators/plots change
   */
  setOnUpdate(callback: () => void): void {
    this._onUpdate = callback;
  }

  /**
   * Offered every worker result's styled plots before the chart hears of them. `diff` is set
   * when the result moved only the last bar of some `plot` series; returning true then says
   * it was painted live and the chart is not re-rendered. Without a diff it is informational.
   */
  setOnPlotsTail(callback: NativeIndicatorPlotsTailCallback | null): void {
    this._onPlotsTail = callback;
  }

  onErrorSubscribe(callback: MobileIndicatorErrorCallback): void {
    this._events.subscribe(MOBILE_INDICATOR_ERROR_EVENT, callback as EventCallback);
  }

  onErrorUnsubscribe(callback: MobileIndicatorErrorCallback): void {
    this._events.unsubscribe(MOBILE_INDICATOR_ERROR_EVENT, callback as EventCallback);
  }

  /**
   * Update bar data and recompute all indicator plots
   * Call this when new bar data arrives
   * @param silent - If true, don't trigger onUpdate callback (use when batching with RAF)
   */
  setBars(bars: Bar[], silent = false): void {
    // Epoch, not array identity: ChartWidgetCore appends a live bar in place and
    // hands back the same array, which reference equality would read as no change.
    this._bars = bars;
    this._tealscriptManager?.setBars(bars);
    this._recomputePlots(silent);
  }

  /**
   * Realtime tick path. ChartWidgetCore probes for this method and falls back to
   * setBars when it is absent — and setBars restarts every ready worker to cancel
   * stale full recalculations, clearing plots and drawings each time. Without this
   * override every tick tore down and rebuilt all indicator workers, which is what
   * made indicators flicker on device.
   */
  updateBar(bar: Bar, silent = false): void {
    if (this._tealscriptManager) {
      // Nothing has changed until the worker answers, and its result notifies then. A
      // notification here re-rendered the whole native chart on every tick for nothing.
      this._tealscriptManager.updateBar(bar);
      return;
    }
    this._recomputePlots(silent);
  }

  /** Advances whenever the plot set changes. */
  getPlotsRevision(): number {
    return this._plotsRevision;
  }

  /** Called after every change of the indicators, before plots follow. */
  setOnIndicatorsChanged(callback: (() => void) | null): void {
    this._onIndicatorsChanged = callback;
  }

  private _advanceIndicators(): void {
    this._indicatorsRevision += 1;
    this._onIndicatorsChanged?.();
  }

  /** Advances only when indicators are added, removed, retuned or hidden. */
  getIndicatorsRevision(): number {
    return this._indicatorsRevision;
  }

  /**
   * Get current bar data
   */
  getBars(): Bar[] {
    return this._bars;
  }

  /**
   * Add an indicator
   * @param indicator - The indicator definition from builtinIndicators
   * @param inputs - Optional input values (defaults come from indicator definition)
   * @returns The unique instance ID for this indicator
   */
  addIndicator(indicator: BuiltinIndicator, inputs?: Record<string, unknown>): string {
    const instanceId = `${indicator.id}_${++this._instanceCounter}`;
    const instanceInputs = indicator.newInputs ? withIndicatorInputDefaults(indicator, inputs) : inputs;

    // Add to PaneManager (handles pane creation for non-overlay indicators)
    this._paneManager.addIndicator({
      indicatorId: instanceId,
      overlay: indicator.overlay,
      yAxisRange: indicator.yAxisRange,
    });

    // Parse the indicator code (cached by indicator.id, not instanceId)
    let ast: Program | undefined;
    try {
      if (this._astCache.has(indicator.id)) {
        ast = this._astCache.get(indicator.id);
      } else if (indicator.code) {
        ast = parse(indicator.code);
        this._astCache.set(indicator.id, ast);
      }
    } catch (err) {
      this._logger.error(LogCategory.Indicators, 'Failed to parse indicator code', {
        indicatorId: indicator.id,
        error: err,
      });
      this._emitError(instanceId, this._toParseError(err));
    }

    // Add to indicators list
    this._indicators.push({
      instanceId,
      indicator,
      layoutBuiltinId: indicator.id,
      inputs: instanceInputs,
      ast,
      isVisible: true,
    });
    this._addWorkerScript(instanceId, indicator.code, instanceInputs);

    // Recompute plots with new indicator
    this._advanceIndicators();
    this._recomputePlots();

    return instanceId;
  }

  /**
   * Add a caller-provided Tealscript indicator.
   *
   * This mirrors the worker-backed web path metadata for mobile.
   * TealScript execution now requires the compiled WebView host.
   */
  addTealscriptIndicator(options: MobileTealscriptIndicatorOptions): string {
    const instanceId = options.id?.trim() || `custom_${++this._instanceCounter}`;
    const existing = this._indicators.find((indicator) => indicator.instanceId === instanceId);

    const indicator: BuiltinIndicator = {
      id: instanceId,
      name: options.name?.trim() || existing?.indicator.name || 'Custom Indicator',
      category: 'other',
      overlay: options.overlay ?? existing?.indicator.overlay ?? false,
      yAxisRange: options.yAxisRange ?? existing?.indicator.yAxisRange,
      code: options.code,
    };

    const layoutId = options.layoutId ?? existing?.layoutId;
    const paneId = options.paneId ?? existing?.paneId;
    if (
      !existing ||
      existing.indicator.overlay !== indicator.overlay ||
      existing.indicator.yAxisRange !== indicator.yAxisRange ||
      existing.paneId !== paneId
    ) {
      if (existing) this._paneManager.removeIndicator(instanceId);
      this._paneManager.addIndicator({
        indicatorId: instanceId,
        overlay: indicator.overlay,
        yAxisRange: indicator.yAxisRange,
        paneId,
      });
    }
    this._inputDefsCache.delete(instanceId);
    this._declarationCache.delete(instanceId);
    this._astCache.delete(instanceId);

    let ast: Program | undefined;
    try {
      ast = parse(options.code);
      this._astCache.set(instanceId, ast);
      this._clearError(instanceId);
    } catch (err) {
      this._emitError(instanceId, this._toParseError(err));
    }

    const replacement: ActiveIndicator = {
      instanceId,
      indicator,
      layoutBuiltinId: options.builtinId ?? existing?.layoutBuiltinId,
      inputs: options.inputs ?? existing?.inputs,
      ast,
      isVisible: existing?.isVisible ?? true,
      styleOverrides: existing?.styleOverrides,
      layoutId,
      paneId,
    };
    if (existing) {
      this._indicators[this._indicators.indexOf(existing)] = replacement;
    } else {
      this._indicators.push(replacement);
    }
    this._addWorkerScript(instanceId, indicator.code, replacement.inputs);
    this._tealscriptManager?.setScriptVisibility(instanceId, replacement.isVisible);

    this._advanceIndicators();
    this._recomputePlots();

    return instanceId;
  }

  /**
   * Compatibility with the optional IIndicatorManager script API.
   */
  async addScript(scriptId: string, code: string, inputs?: Record<string, unknown>): Promise<void> {
    this.addTealscriptIndicator({ id: scriptId, code, name: scriptId, inputs });
  }

  /**
   * Compatibility with the optional IIndicatorManager script API.
   */
  removeScript(scriptId: string): void {
    this.removeIndicator(scriptId);
  }

  /**
   * Remove an indicator by instance ID
   */
  removeIndicator(instanceId: string): void {
    this._tealscriptManager?.removeScript(instanceId);
    this._handleScriptRemoved(instanceId);
  }

  private _handleScriptRemoved = (instanceId: string): void => {
    const removed = this._indicators.find((indicator) => indicator.instanceId === instanceId);
    if (!removed) return;
    this._loadedLayout = this._loadedLayout.filter(({ id }) => id !== getLayoutId(removed));
    // Remove from PaneManager
    this._paneManager.removeIndicator(instanceId);

    // Remove from indicators list
    this._indicators = this._indicators.filter((ind) => ind.instanceId !== instanceId);

    // Clear cached input definitions
    this._inputDefsCache.delete(instanceId);
    this._declarationCache.delete(instanceId);
    this._astCache.delete(instanceId);
    this._lastErrorKeys.delete(instanceId);

    // Recompute plots without this indicator
    this._advanceIndicators();
    this._recomputePlots();
  };

  /**
   * Update inputs for an indicator
   */
  updateInputs(instanceId: string, inputs: Record<string, unknown>): void {
    const indicator = this._indicators.find((ind) => ind.instanceId === instanceId);
    if (indicator) {
      indicator.inputs = inputs;
      this._tealscriptManager?.setInputs(instanceId, inputs);
      this._advanceIndicators();
      this._recomputePlots();
    }
  }

  /**
   * Update indicator plot visibility without removing it from layout state.
   */
  setIndicatorVisibility(instanceId: string, isVisible: boolean): void {
    const indicator = this._indicators.find((ind) => ind.instanceId === instanceId);
    if (!indicator || indicator.isVisible === isVisible) return;

    indicator.isVisible = isVisible;
    this._tealscriptManager?.setScriptVisibility(instanceId, isVisible);
    this._advanceIndicators();
    this._recomputePlots();
  }

  /**
   * Toggle indicator plot visibility.
   */
  toggleIndicatorVisibility(instanceId: string): void {
    const indicator = this._indicators.find((ind) => ind.instanceId === instanceId);
    if (!indicator) return;

    this.setIndicatorVisibility(instanceId, !indicator.isVisible);
  }

  /**
   * Get an indicator by instance ID
   */
  getIndicator(instanceId: string): ActiveIndicator | undefined {
    return this._indicators.find((ind) => ind.instanceId === instanceId);
  }

  /**
   * Get all active indicators
   */
  getIndicators(): ActiveIndicator[] {
    return [...this._indicators];
  }

  /**
   * Snapshot indicators into the shared layout schema.
   */
  getLayoutIndicators(): IndicatorInstance[] {
    const active = new Map(this._indicators.map((indicator) => [getLayoutId(indicator), indicator]));
    const undrawn = new Map(this._undrawn.map((instance) => [instance.id, instance]));
    const loaded = this._loadedLayout.map((saved) => {
      const indicator = active.get(saved.id);
      active.delete(saved.id);
      if (!indicator) return undrawn.get(saved.id) ?? saved;
      const { ownPane, paneId, ...instance } = this._toLayoutIndicator(indicator, saved.createdAt);
      const place = this._hasUnreadPanes ? saved : { ownPane, paneId };
      return {
        ...instance,
        ...(place.ownPane ? { ownPane: true } : {}),
        ...(place.paneId === undefined ? {} : { paneId: place.paneId }),
      };
    });
    // Older builds sort by this time, and new ones come last.
    const first = Math.max(-1, ...loaded.map(({ createdAt }) => createdAt ?? 0)) + 1;
    return [...loaded, ...[...active.values()].map((added, index) => this._toLayoutIndicator(added, first + index))];
  }

  /**
   * The saved indicators of the layout that is about to open. One that never opens here, as this chart does not know
   * it, is saved again as it came. With `hasUnreadPanes` the panes the others open in are a guess, which is not saved.
   */
  setLoadedLayout(indicators: readonly IndicatorInstance[], hasUnreadPanes: boolean): void {
    this._loadedLayout = indicators;
    this._hasUnreadPanes = hasUnreadPanes;
    this._advanceIndicators();
    this._onUpdate?.();
  }

  /** Somebody else's indicators in a shared session that this chart cannot draw. Each has its pane, and no script. */
  getUndrawnIndicators(): readonly IndicatorInstance[] {
    return this._undrawn;
  }

  /** Shows one that is not drawn, or its newer version. */
  setUndrawnIndicator(instance: IndicatorInstance): void {
    const { id, paneId } = instance;
    const before = this._undrawn.find((known) => known.id === id);
    if (!before || before.paneId !== paneId) {
      this._paneManager.removeIndicator(id);
      this._paneManager.addIndicator({ indicatorId: id, overlay: paneId === undefined, paneId });
    }
    this._undrawn = [...this._undrawn.filter((known) => known.id !== id), instance];
    this._advanceIndicators();
    this._onUpdate?.();
  }

  /** False when there is no such indicator. */
  removeUndrawnIndicator(id: string): boolean {
    if (!this._undrawn.some((known) => known.id === id)) return false;
    this._undrawn = this._undrawn.filter((known) => known.id !== id);
    this._loadedLayout = this._loadedLayout.filter((known) => known.id !== id);
    this._paneManager.removeIndicator(id);
    this._advanceIndicators();
    this._onUpdate?.();
    return true;
  }

  /** Puts the indicators and their panes in this order, by their ids in the layout. */
  orderIndicators(layoutIds: readonly string[], paneIds: readonly string[]): void {
    const place = (indicator: ActiveIndicator): number => layoutIds.indexOf(getLayoutId(indicator)) >>> 0;
    this._indicators = [...this._indicators].sort((a, b) => place(a) - place(b));
    this._paneManager.orderPanes(paneIds);
    this._advanceIndicators();
    this._onUpdate?.();
  }

  /** Takes the styles as they are. `updateStyleOverrides` keeps those of plots that are there, which takes a result. */
  setSharedStyleOverrides(instanceId: string, styleOverrides?: PlotStyleOverride[]): void {
    const indicator = this._indicators.find((ind) => ind.instanceId === instanceId);
    if (!indicator) return;
    indicator.styleOverrides = styleOverrides;
    this._plotsRevision += 1;
    this._advanceIndicators();
    this._onUpdate?.();
  }

  private _toLayoutIndicator(activeIndicator: ActiveIndicator, createdAt: number): IndicatorInstance {
    const pane = this._paneManager.getPaneForIndicator(activeIndicator.instanceId);
    return {
      id: getLayoutId(activeIndicator),
      name: activeIndicator.indicator.name,
      builtinId: activeIndicator.layoutBuiltinId ?? activeIndicator.indicator.id,
      inputs: activeIndicator.inputs ?? {},
      styleOverrides: activeIndicator.styleOverrides,
      // Builds without `paneId` still read this one.
      ...(pane?.fixedRange && pane.indicatorIds?.length === 1 ? { ownPane: true } : {}),
      ...(pane ? { paneId: pane.id } : {}),
      isVisible: activeIndicator.isVisible,
      createdAt,
    };
  }

  /**
   * Get computed plot outputs from all indicators
   */
  getPlots(): PlotOutput[] {
    if (this._styledPlotsRevision === this._plotsRevision) return this._styledPlots;
    this._styledPlots = this._stylePlots(this._plots);
    this._styledPlotsRevision = this._plotsRevision;
    return this._styledPlots;
  }

  private _stylePlots(plots: PlotOutput[]): PlotOutput[] {
    let changed = false;
    const styled = plots.map((plot) => {
      const indicator = this._indicators.find((ind) => ind.instanceId === plot.scriptId);
      const override = indicator?.styleOverrides?.find((value) => value.plotId === plot.id);
      const result = applyNativeIndicatorStyle(plot, override);
      if (result !== plot) changed = true;
      return result;
    });
    return changed ? styled : plots;
  }

  /**
   * Get drawing outputs from all indicators.
   */
  getDrawings(): DrawingOutput[] {
    return this._drawings;
  }

  /**
   * Get unified pane layout for rendering
   */
  getUnifiedLayout(): UnifiedPaneLayout {
    return this._paneManager.getUnifiedLayout();
  }

  /**
   * Get indicator pane info map (for rendering indicator names, etc.)
   */
  getIndicatorPaneInfo(): Record<string, IndicatorPaneInfo> {
    const info: Record<string, IndicatorPaneInfo> = {};

    for (const { id, name, paneId } of this._undrawn) info[id] = { name, overlay: paneId === undefined };
    for (const activeInd of this._indicators) {
      info[activeInd.instanceId] = {
        name: activeInd.indicator.name,
        overlay: activeInd.indicator.overlay,
        yAxisRange: activeInd.indicator.yAxisRange,
        explicitPlotZOrder: activeInd.declaration?.explicitPlotZOrder,
        format: activeInd.declaration?.format,
        inputs: this._getInputsWithDefaults(activeInd),
        precision: activeInd.declaration?.precision,
        scale: activeInd.declaration?.scale,
      };
    }

    return info;
  }

  /** The inputs a study runs with: what was set, and its script's own defaults for the rest. */
  private _getInputsWithDefaults({ instanceId, inputs }: ActiveIndicator): Record<string, unknown> | undefined {
    const definitions = this._inputDefsCache.get(instanceId);
    if (!definitions) return inputs;
    // A source's default comes as its price, not its name.
    const defaults = definitions.filter((def) => def.type !== 'source' || typeof def.defval === 'string');
    return { ...Object.fromEntries(defaults.map((def) => [def.id, def.defval])), ...inputs };
  }

  /**
   * Get input definitions for a given indicator instance
   */
  getInputDefinitions(instanceId: string): InputDefinition[] {
    return this._inputDefsCache.get(instanceId) ?? [];
  }

  /**
   * Get declaration metadata for a given indicator instance.
   */
  getDeclaration(instanceId: string): IndicatorDeclarationMetadata | undefined {
    return this._declarationCache.get(instanceId);
  }

  /**
   * Update style overrides for an indicator
   */
  updateStyleOverrides(instanceId: string, styleOverrides?: PlotStyleOverride[]): void {
    const indicator = this._indicators.find((ind) => ind.instanceId === instanceId);
    if (indicator) {
      indicator.styleOverrides = styleOverrides
        ? filterNativeIndicatorStyles(
            this._plots.filter((plot) => plot.scriptId === instanceId),
            styleOverrides,
          )
        : undefined;
      this._plotsRevision += 1;
      this._advanceIndicators();
      this._onUpdate?.();
    }
  }

  /**
   * Get the underlying PaneManager (for advanced use cases)
   */
  getPaneManager(): PaneManager {
    return this._paneManager;
  }

  /**
   * Pin an indicator pane's value range because the user dragged its axis.
   * Auto-scale leaves the pane alone from here; `resetIndicatorPaneAutoScale`
   * hands it back.
   */
  setIndicatorPaneManualRange(paneId: string, yMin: number, yMax: number): void {
    this._paneManager.setPaneManualRange(paneId, yMin, yMax);
    this._onUpdate?.();
  }

  resetIndicatorPaneAutoScale(paneId: string): void {
    this._paneManager.resetPaneAutoScale(paneId);
    // The next recompute may be all cache hits and skip the range pass, so the
    // pane would keep the range the user dragged it to.
    this._updateAutoPaneRanges(this._plots);
    this._onUpdate?.();
  }

  private _toParseError(error: unknown): WorkerError {
    if (error instanceof TealscriptParseError) {
      return {
        type: 'parse',
        severity: 'error',
        message: error.message,
        line: error.location?.start.line,
        column: error.location?.start.column,
      };
    }

    return {
      type: 'parse',
      severity: 'error',
      message: error instanceof Error ? error.message : String(error),
    };
  }

  private _toRuntimeError(error: unknown): WorkerError {
    return {
      type: 'runtime',
      severity: 'error',
      message: error instanceof Error ? error.message : String(error),
    };
  }

  private _emitError = (instanceId: string, error: WorkerError): void => {
    const key = `${error.type}:${error.line ?? ''}:${error.column ?? ''}:${error.message}`;
    if (this._lastErrorKeys.get(instanceId) === key) {
      return;
    }

    this._lastErrorKeys.set(instanceId, key);
    this._events.emit(MOBILE_INDICATOR_ERROR_EVENT, instanceId, error);
  };

  private _clearError(instanceId: string): void {
    this._lastErrorKeys.delete(instanceId);
  }

  private _addWorkerScript(
    instanceId: string,
    code: string | undefined,
    inputs: Record<string, unknown> | undefined,
  ): void {
    if (!code || !this._tealscriptManager) return;
    void this._tealscriptManager.addScript(instanceId, code, inputs).catch((error: unknown) => {
      this._emitError(instanceId, this._toRuntimeError(error));
    });
  }

  private _restartWorkerScripts(): void {
    if (!this._tealscriptManager) return;
    for (const indicator of this._indicators) {
      this._tealscriptManager.setInputs(indicator.instanceId, indicator.inputs ?? {});
    }
  }

  private _handlePlotsUpdated = (plots: PlotOutput[]): void => {
    if (this._plotsMatchCurrent(plots)) return;
    // Every result re-sends every script's plots as fresh objects, moved or not.
    const diff = diffNativeIndicatorPlotTail(this._plots, plots);
    if (diff === 'unchanged') return;
    if (diff && this._paintPlotsTail(plots, diff)) return;
    this._plots = plots;
    this._plotsRevision += 1;
    this._updateAutoPaneRanges(plots);
    this._onPlotsTail?.(this.getPlots(), null);
    this._onUpdate?.();
  };

  /** A tail the chart painted live: current for the next render, but no render now. */
  private _paintPlotsTail(plots: PlotOutput[], diff: NativeIndicatorPlotTailDiff): boolean {
    if (!this._onPlotsTail || !this._autoPaneRangesUnchanged(plots)) return false;
    const styled = this._stylePlots(plots);
    if (!this._onPlotsTail(styled, diff)) return false;
    this._plots = plots;
    this._plotsRevision += 1;
    this._styledPlots = styled;
    this._styledPlotsRevision = this._plotsRevision;
    return true;
  }

  private _handleDrawingsUpdated = (drawings: DrawingOutput[]): void => {
    // Every worker result re-sends its drawings as fresh objects, so identity alone would
    // re-render the chart on each one even when no drawing moved.
    if (this._drawingsMatchCurrent(drawings) || areNativeDrawingOutputsEqual(this._drawings, drawings)) return;
    this._drawings = drawings;
    this._plotsRevision += 1;
    this._onUpdate?.();
  };

  private _handleInputsDiscovered = (instanceId: string, inputs: InputDefinition[]): void => {
    this._inputDefsCache.set(instanceId, inputs);
    this._advanceIndicators();
    this._onUpdate?.();
  };

  private _handleDeclarationDiscovered = (instanceId: string, declaration: IndicatorDeclarationMetadata): void => {
    this._declarationCache.set(instanceId, declaration);
    const indicator = this._indicators.find((candidate) => candidate.instanceId === instanceId);
    if (indicator) indicator.declaration = declaration;
    this._advanceIndicators();
    this._onUpdate?.();
    this._onHistoryRequirementChanged?.();
  };

  private _resolveRequestData: TealscriptRequestDataResolver = (request) => {
    const datafeed = this._getRequestDatafeed?.();
    if (!datafeed) {
      return {
        ok: false,
        error: {
          code: 'missing-provider',
          message: 'No Tealscript request data resolver configured',
        },
      };
    }

    return this._resolveRequestDataFromDatafeed(request, datafeed);
  };

  private _createRuntimeOptions = (): TealscriptRuntimeOptions => {
    const runtime = this._getRuntimeOptions?.();
    return {
      ...runtime,
      backend: {
        ...runtime?.backend,
        executionBackendOverride: this._tealscriptExecutionBackend,
      },
    };
  };

  private _resolveRequestDataFromDatafeed(
    request: RequestDataMessage,
    datafeed: RequestDatafeed,
  ): ReturnType<TealscriptRequestDataResolver> {
    switch (request.kind) {
      case 'bars': {
        const result = datafeed.getBars(request.query as Parameters<RequestDatafeed['getBars']>[0]);
        return result.ok
          ? { ok: true, value: result.context }
          : { ok: false, error: { code: this._mapRequestDatafeedErrorCode(result.code), message: result.message } };
      }
      case 'series': {
        const result = datafeed.getSeries?.(request.query as RequestSeriesQuery);
        if (!result) return this._missingRequestData('series');
        return result.ok
          ? { ok: true, value: result.context.points }
          : { ok: false, error: { code: this._mapRequestDatafeedErrorCode(result.code), message: result.message } };
      }
      case 'currency_rate':
        return this._optionalRequestDataValue(
          datafeed.getCurrencyRate?.(request.query as RequestCurrencyRateQuery),
          'currency_rate',
        );
      case 'corporate_action':
        return this._optionalRequestDataValue(
          datafeed.getCorporateAction?.(request.query as RequestCorporateActionQuery),
          'corporate_action',
        );
      case 'economic':
        return this._optionalRequestDataValue(
          datafeed.getEconomicSeries?.(request.query as RequestEconomicSeriesQuery),
          'economic',
        );
      case 'financial':
        return this._optionalRequestDataValue(
          datafeed.getFinancialMetric?.(request.query as RequestFinancialMetricQuery),
          'financial',
        );
      case 'quandl':
        return this._optionalRequestDataValue(
          datafeed.getQuandlSeries?.(request.query as RequestQuandlSeriesQuery),
          'quandl',
        );
      case 'footprint':
        return this._optionalRequestDataValue(
          datafeed.getFootprint?.(request.query as RequestFootprintQuery),
          'footprint',
        );
    }
  }

  private _optionalRequestDataValue(
    value: unknown,
    kind: RequestDataMessage['kind'],
  ): ReturnType<TealscriptRequestDataResolver> {
    return value === undefined ? this._missingRequestData(kind) : { ok: true, value: value as never };
  }

  private _missingRequestData(kind: RequestDataMessage['kind']): ReturnType<TealscriptRequestDataResolver> {
    return {
      ok: false,
      error: {
        code: 'not-found',
        message: `No mobile Tealscript request data available for ${kind}`,
      },
    };
  }

  private _mapRequestDatafeedErrorCode(
    code: RequestDatafeedErrorCode,
  ): 'invalid-query' | 'not-found' | 'provider-error' {
    if (code === 'invalid_currency' || code === 'invalid_symbol' || code === 'invalid_timeframe')
      return 'invalid-query';
    if (code === 'missing_context') return 'not-found';
    return 'provider-error';
  }

  /**
   * Recompute all indicator plots
   * Called when bars change or indicators are added/removed
   * @param silent - If true, don't trigger onUpdate callback (for RAF batching)
   */
  private _recomputePlots(silent = false): void {
    if (this._tealscriptManager) {
      if (!silent) this._onUpdate?.();
      return;
    }

    if (this._bars.length === 0) {
      if (this._plots.length > 0 || this._drawings.length > 0) {
        this._plots = [];
        this._drawings = [];
        this._plotsRevision += 1;
      }
      if (!silent) this._onUpdate?.();
      return;
    }

    const allPlots: PlotOutput[] = [];
    const allDrawings: DrawingOutput[] = [];

    for (const ind of this._indicators) {
      const { indicator, instanceId, ast, inputs } = ind;

      if (!ind.isVisible) {
        continue;
      }

      if (!ast) {
        // Silently skip - no need to log for every bar update
        continue;
      }

      this._emitError(instanceId, {
        type: 'runtime',
        severity: 'error',
        code: 'mobile-tealscript-webview-required',
        message: 'Mobile TealScript execution requires the compiled WebView host.',
      });
      continue;
    }

    // Identical output means the pane ranges cannot have moved either, and
    // holding the previous arrays keeps their identity stable for React.
    if (this._plotsMatchCurrent(allPlots) && this._drawingsMatchCurrent(allDrawings)) {
      if (!silent) this._onUpdate?.();
      return;
    }

    this._plots = allPlots;
    this._drawings = allDrawings;
    this._plotsRevision += 1;
    this._updateAutoPaneRanges(allPlots);

    // Notify React to re-render (unless silent mode for RAF batching)
    if (!silent) this._onUpdate?.();
  }

  private _plotsMatchCurrent(plots: readonly PlotOutput[]): boolean {
    return plots.length === this._plots.length && plots.every((plot, index) => plot === this._plots[index]);
  }

  private _drawingsMatchCurrent(drawings: readonly DrawingOutput[]): boolean {
    return drawings.length === this._drawings.length && drawings.every((d, index) => d === this._drawings[index]);
  }

  private _updateAutoPaneRanges(plots: readonly PlotOutput[]): void {
    for (const range of this._computeAutoPaneRanges(plots)) {
      this._paneManager.updatePaneRange(range.id, range.yMin, range.yMax);
    }
  }

  private _autoPaneRangesUnchanged(plots: readonly PlotOutput[]): boolean {
    const panes = new Map(this._paneManager.getIndicatorPanes().map((pane) => [pane.id, pane]));
    return this._computeAutoPaneRanges(plots).every((range) => {
      const pane = panes.get(range.id);
      return pane !== undefined && pane.yMin === range.yMin && pane.yMax === range.yMax;
    });
  }

  private _computeAutoPaneRanges(plots: readonly PlotOutput[]): { id: string; yMin: number; yMax: number }[] {
    const ranges: { id: string; yMin: number; yMax: number }[] = [];
    const panes = this._paneManager.getIndicatorPanes();
    if (panes.length === 0) return ranges;

    for (const pane of panes) {
      if (pane.fixedRange) continue;

      let min = Number.POSITIVE_INFINITY;
      let max = Number.NEGATIVE_INFINITY;
      for (const plot of plots) {
        if (!plot.scriptId || !pane.indicatorIds?.includes(plot.scriptId) || plot.forceOverlay) continue;
        if (!isPlotVisibleInPane(plot)) continue;

        if (plot.type === 'hline') {
          if (typeof plot.price === 'number' && Number.isFinite(plot.price)) {
            min = Math.min(min, plot.price);
            max = Math.max(max, plot.price);
          }
          continue;
        }

        if (plotUsesAbsoluteMarkerRange(plot)) {
          if (!hasVisiblePlotSeries(plot)) continue;
          for (let index = firstVisiblePlotIndex(plot, plot.values.length); index < plot.values.length; index += 1) {
            const value = plot.values[index];
            if (typeof value !== 'number' || !Number.isFinite(value)) continue;
            min = Math.min(min, value);
            max = Math.max(max, value);
          }
          continue;
        }

        if (plot.type !== 'plot' && plot.type !== 'plotbar' && plot.type !== 'plotcandle') continue;
        if (!hasVisiblePlotSeries(plot)) continue;

        if (plot.type === 'plot' && plotUsesHistbaseForVisualScale(plot)) {
          const histbase = getPlotHistbase(plot);
          min = Math.min(min, histbase);
          max = Math.max(max, histbase);
        }

        if (plot.type === 'plotbar' || plot.type === 'plotcandle') {
          const length = Math.max(
            plot.openValues?.length ?? 0,
            plot.highValues?.length ?? 0,
            plot.lowValues?.length ?? 0,
            plot.closeValues?.length ?? 0,
          );
          for (let index = firstVisiblePlotIndex(plot, length); index < length; index += 1) {
            const geometry = getPlotOhlcGeometry(plot, index);
            if (!geometry) continue;
            min = Math.min(min, geometry.low);
            max = Math.max(max, geometry.high);
          }
          continue;
        }

        for (let index = firstVisiblePlotIndex(plot, plot.values.length); index < plot.values.length; index += 1) {
          const value = plot.values[index];
          if (typeof value !== 'number' || !Number.isFinite(value)) continue;
          min = Math.min(min, value);
          max = Math.max(max, value);
        }
      }

      if (!Number.isFinite(min) || !Number.isFinite(max)) continue;
      const range = max - min;
      const padding = range === 0 ? Math.max(Math.abs(max) * 0.05, 1) : range * 0.1;
      ranges.push({ id: pane.id, yMin: min - padding, yMax: max + padding });
    }
    return ranges;
  }
}

function isPlotVisibleInPane(plot: Pick<PlotOutput, 'display'>): boolean {
  return plot.display === undefined || (plot.display & DISPLAY_PANE) !== 0;
}

function firstVisiblePlotIndex(plot: Pick<PlotOutput, 'showLast'>, seriesLength: number): number {
  if (plot.showLast === undefined) return 0;
  if (plot.showLast <= 0) return seriesLength;
  return Math.max(0, seriesLength - plot.showLast);
}

function hasVisiblePlotSeries(
  plot: Pick<PlotOutput, 'closeValues' | 'highValues' | 'lowValues' | 'openValues' | 'showLast' | 'type' | 'values'>,
): boolean {
  const seriesLength =
    plot.type === 'plotbar' || plot.type === 'plotcandle'
      ? Math.max(
          plot.openValues?.length ?? 0,
          plot.highValues?.length ?? 0,
          plot.lowValues?.length ?? 0,
          plot.closeValues?.length ?? 0,
        )
      : plot.values.length;
  return firstVisiblePlotIndex(plot, seriesLength) < seriesLength;
}

function getPlotHistbase(plot: Pick<PlotOutput, 'histbase'>): number {
  return Number.isFinite(plot.histbase) ? plot.histbase! : 0;
}

function plotUsesHistbaseForVisualScale(plot: Pick<PlotOutput, 'histbase' | 'style'>): boolean {
  return plot.style === 'area' || plot.style === 'columns' || plot.style === 'histogram';
}

function plotUsesAbsoluteMarkerRange(plot: Pick<PlotOutput, 'location' | 'type'>): boolean {
  return (plot.type === 'plotshape' || plot.type === 'plotchar') && plot.location === 'absolute';
}
