import type { BuiltinIndicator } from '../indicators/builtinIndicators';
import type { Bar, TealscriptRequestDataMessage } from '../types';
import type { PlotOutput } from '@tealstreet/tealscript';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { getIndicatorById } from '../indicators/builtinIndicators';
import { createResultMessage, executeScript, parse } from '@tealstreet/tealscript';
import { clearChartStoreCache } from '../state/chartState';
import { MobileIndicatorManager } from './MobileIndicatorManager';
import { MOBILE_TEALSCRIPT_CAPABILITY_BASELINE } from './mobileTealscriptCapabilityBaseline';

function makeBars(count: number): Bar[] {
  return Array.from({ length: count }, (_, index) => ({
    time: 1_700_000_000_000 + index * 60_000,
    open: 100 + index,
    high: 102 + index,
    low: 99 + index,
    close: 101 + index,
    volume: 1000 + index,
  }));
}

function expectWebViewRequired(onError: ReturnType<typeof vi.fn>, scriptId: string): void {
  expect(onError).toHaveBeenCalledWith(
    scriptId,
    expect.objectContaining({
      type: 'runtime',
      severity: 'error',
      code: 'mobile-tealscript-webview-required',
      message: 'Mobile TealScript execution requires the compiled WebView host.',
    }),
  );
}

class FakeWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  messages: unknown[] = [];
  terminated = false;

  postMessage(message: unknown): void {
    this.messages.push(message);
  }

  terminate(): void {
    this.terminated = true;
  }

  emit(data: unknown): void {
    this.onmessage?.({ data } as MessageEvent);
  }

  emitError(message: string): void {
    this.onerror?.({ message } as ErrorEvent);
  }
}

function flushWorkerInit(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('MobileIndicatorManager custom Tealscript indicators', () => {
  async function sourceChain() {
    const workers: FakeWorker[] = [];
    const manager = new MobileIndicatorManager({
      createWorker: () => { const worker = new FakeWorker(); workers.push(worker); return worker as unknown as Worker; },
    });
    const plot: PlotOutput = { id: 'plot_close', type: 'plot', title: 'Close', values: [101, 102], color: '#ffffff' };
    manager.setBars(makeBars(2));
    for (const [id, provider] of [['A', undefined], ['B', 'A'], ['C', 'B']] as const) {
      manager.addTealscriptIndicator({
        id, code: 'indicator("Source")\nplot(close)',
        inputs: provider ? { source: `tealscript-source:${provider}:plot_close` } : {},
      });
      const worker = workers.at(-1)!;
      worker.emit({ type: 'ready' });
      await flushWorkerInit();
      worker.emit(createResultMessage(id, { plots: [plot], drawings: [], inputs: [], alerts: [], logs: [] }));
    }
    return { manager, workers, plot };
  }

  it('removes cascaded source dependents from mobile indicators, panes and caches', async () => {
    const { manager, workers } = await sourceChain();
    manager.removeIndicator('A');
    expect(manager.getIndicators()).toEqual([]);
    expect(manager.getIndicatorPaneInfo()).toEqual({});
    expect(manager.getPaneManager().getPanes()).toHaveLength(1);
    expect(manager.getPlots()).toEqual([]);
    expect(workers.every(worker => worker.terminated)).toBe(true);
    expect(manager.getInputDefinitions('B')).toEqual([]);
  });

  it('replaces a mobile source provider in place without deleting its dependents', async () => {
    const { manager, workers, plot } = await sourceChain();
    manager.setIndicatorVisibility('A', false);
    const paneIds = manager.getPaneManager().getPanes().map(pane => pane.id);
    manager.addTealscriptIndicator({ id: 'A', code: 'indicator("Recompiled")\nplot(close + 1)' });
    expect(workers).toHaveLength(4);
    expect(workers[0].terminated).toBe(true);
    expect(workers[1].terminated).toBe(false);
    expect(workers[2].terminated).toBe(false);
    expect(manager.getIndicators().map(indicator => indicator.instanceId)).toEqual(['A', 'B', 'C']);
    expect(manager.getIndicator('A')?.isVisible).toBe(false);
    expect(manager.getPaneManager().getPanes().map(pane => pane.id)).toEqual(paneIds);
    workers[3].emit({ type: 'ready' });
    await flushWorkerInit();
    workers[3].emit(createResultMessage('A', { plots: [{ ...plot, values: [102, 103] }], drawings: [], inputs: [], alerts: [], logs: [] }));
    expect(workers).toHaveLength(5);
    expect(workers[1].terminated).toBe(true);
    expect(workers[2].terminated).toBe(false);
    expect(manager.getIndicators()).toHaveLength(3);
    manager.removeIndicator('A');
    expect(manager.getIndicators()).toEqual([]);
  });

  afterEach(() => {
    clearChartStoreCache();
  });

  it('fails loudly for built-in TealScript indicators until the WebView host lands', () => {
    const manager = new MobileIndicatorManager();
    const onError = vi.fn();
    manager.onErrorSubscribe(onError);
    manager.setBars(makeBars(40));

    const momentum = getIndicatorById('momentum');
    const bollingerBands = getIndicatorById('bollinger-bands');
    expect(momentum).toBeDefined();
    expect(bollingerBands).toBeDefined();

    const momentumId = manager.addIndicator(momentum!);
    const bollingerBandsId = manager.addIndicator(bollingerBands!);

    expect(manager.getPlots()).toHaveLength(0);
    expectWebViewRequired(onError, momentumId);
    expectWebViewRequired(onError, bollingerBandsId);
  });

  it('adds caller-provided TealScript metadata while failing execution loudly', () => {
    const manager = new MobileIndicatorManager();
    const onError = vi.fn();
    manager.onErrorSubscribe(onError);
    manager.setBars(makeBars(3));

    const instanceId = manager.addTealscriptIndicator({
      id: 'ai-wma',
      name: 'AI WMA',
      overlay: true,
      code: 'indicator("AI WMA", overlay=true, format=format.volume, precision=0, scale=scale.right)\nplot(close)',
    });

    expect(instanceId).toBe('ai-wma');
    expect(manager.getIndicator(instanceId)?.indicator.name).toBe('AI WMA');
    expect(manager.getIndicatorPaneInfo()[instanceId]).toMatchObject({
      name: 'AI WMA',
      overlay: true,
    });
    expect(manager.getPlots()).toHaveLength(0);
    expect(manager.getDrawings()).toHaveLength(0);
    expectWebViewRequired(onError, instanceId);
  });

  it('does not expose stale drawings when TealScript execution is unavailable', () => {
    const manager = new MobileIndicatorManager();
    const onError = vi.fn();
    manager.onErrorSubscribe(onError);
    manager.setBars(makeBars(2));

    const instanceId = manager.addTealscriptIndicator({
      id: 'drawing-study',
      name: 'Drawing Study',
      overlay: true,
      code: 'indicator("Drawing Study", overlay=true)\nlabel.new(bar_index, close, text="mark")',
    });

    expect(manager.getDrawings()).toHaveLength(0);
    expectWebViewRequired(onError, instanceId);
  });

  it('removes custom TealScript pane metadata by instance ID', () => {
    const manager = new MobileIndicatorManager();
    manager.setBars(makeBars(2));

    const instanceId = manager.addTealscriptIndicator({
      id: 'ai-close',
      code: 'indicator("AI Close")\nplot(close)',
    });

    expect(manager.getPlots()).toHaveLength(0);

    manager.removeIndicator(instanceId);

    expect(manager.getPlots()).toHaveLength(0);
    expect(manager.getDrawings()).toHaveLength(0);
    expect(manager.getIndicator(instanceId)).toBeUndefined();
    expect(manager.getIndicatorPaneInfo()[instanceId]).toBeUndefined();
  });

  it('toggles custom TealScript visibility without removing layout metadata', () => {
    const manager = new MobileIndicatorManager();
    manager.setBars(makeBars(2));

    const instanceId = manager.addTealscriptIndicator({
      id: 'toggle-study',
      code: 'indicator("Toggle Study")\nplot(close)',
    });

    expect(manager.getPlots()).toHaveLength(0);

    manager.setIndicatorVisibility(instanceId, false);

    expect(manager.getIndicator(instanceId)).toBeDefined();
    expect(manager.getLayoutIndicators()[0]).toMatchObject({
      id: instanceId,
      isVisible: false,
    });

    manager.toggleIndicatorVisibility(instanceId);

    expect(manager.getPlots()).toHaveLength(0);
    expect(manager.getLayoutIndicators()[0]).toMatchObject({
      id: instanceId,
      isVisible: true,
    });
  });

  it('returns an instance ID and reports parse errors for invalid TealScript', () => {
    const manager = new MobileIndicatorManager();
    const onError = vi.fn();
    manager.onErrorSubscribe(onError);
    manager.setBars(makeBars(2));

    const instanceId = manager.addTealscriptIndicator({
      id: 'broken-parse',
      code: 'indicator("Broken"\nplot(close)',
    });

    expect(instanceId).toBe('broken-parse');
    expect(manager.getIndicator(instanceId)).toBeDefined();
    expect(manager.getPlots()).toHaveLength(0);
    expect(onError).toHaveBeenCalledWith(
      instanceId,
      expect.objectContaining({
        type: 'parse',
        severity: 'error',
        message: expect.any(String),
        line: expect.any(Number),
        column: expect.any(Number),
      }),
    );
  });

  it('reports parse errors from built-in indicators', () => {
    const manager = new MobileIndicatorManager();
    const onError = vi.fn();
    manager.onErrorSubscribe(onError);
    manager.setBars(makeBars(2));

    const indicator: BuiltinIndicator = {
      id: 'broken-builtin',
      name: 'Broken Builtin',
      category: 'other',
      overlay: false,
      code: 'indicator("Broken Builtin"\nplot(close)',
    };
    const instanceId = manager.addIndicator(indicator);

    expect(manager.getIndicator(instanceId)).toBeDefined();
    expect(manager.getPlots()).toHaveLength(0);
    expect(onError).toHaveBeenCalledWith(
      instanceId,
      expect.objectContaining({
        type: 'parse',
        severity: 'error',
        message: expect.any(String),
      }),
    );
  });

  it('upserts caller-stable custom TealScript IDs without stale output', () => {
    const manager = new MobileIndicatorManager();
    manager.setBars(makeBars(2));

    const firstId = manager.addTealscriptIndicator({
      id: 'stable-study',
      name: 'First',
      code: 'indicator("First")\nplot(close)',
    });
    const secondId = manager.addTealscriptIndicator({
      id: 'stable-study',
      name: 'Second',
      code: 'indicator("Second")\nplot(open)',
    });

    expect(secondId).toBe(firstId);
    expect(manager.getIndicators()).toHaveLength(1);
    expect(manager.getIndicator(secondId)?.indicator.name).toBe('Second');
    expect(manager.getPlots()).toHaveLength(0);
  });

  it('keeps non-overlay indicator panes present even when execution is unavailable', () => {
    const manager = new MobileIndicatorManager();
    manager.setBars(makeBars(3));

    const instanceId = manager.addTealscriptIndicator({
      id: 'pane-study',
      code: 'indicator("Pane Study")\nplot(close)',
      overlay: false,
    });

    const indicatorPane = manager
      .getUnifiedLayout()
      .panes.find((pane) => pane.type === 'indicator' && pane.indicatorIds?.includes(instanceId));

    expect(indicatorPane).toBeDefined();
  });

  it('exports built-in indicator metadata for layout persistence', () => {
    const manager = new MobileIndicatorManager();

    const instanceId = manager.addTealscriptIndicator({
      id: 'study_1',
      builtinId: 'sma',
      code: 'indicator("SMA", overlay=true)\nplot(close)',
      name: 'SMA',
      overlay: true,
      inputs: { length: 20 },
    });

    expect(manager.getLayoutIndicators()).toEqual([
      {
        id: instanceId,
        name: 'SMA',
        builtinId: 'sma',
        inputs: { length: 20 },
        styleOverrides: undefined,
        isVisible: true,
        createdAt: 0,
      },
    ]);
  });

  it('tells the legend the settings a study runs with, set or not', async () => {
    const worker = new FakeWorker();
    const manager = new MobileIndicatorManager({ createWorker: () => worker as unknown as Worker });
    const onUpdate = vi.fn();
    manager.setOnUpdate(onUpdate);
    const macd = getIndicatorById('macd')!;
    manager.addTealscriptIndicator({ id: 'macd', code: macd.code, inputs: { 'input_Slow Length': 30 } });
    worker.emit({ type: 'ready' });
    await flushWorkerInit();
    const revision = manager.getIndicatorsRevision();
    onUpdate.mockClear();

    const result = executeScript(parse(macd.code), makeBars(60));
    worker.emit(createResultMessage('macd', { ...result, alerts: [] }));

    expect(Object.values(manager.getIndicatorPaneInfo().macd.inputs!)).toEqual([12, 30, 9]);
    expect(manager.getIndicatorsRevision()).toBeGreaterThan(revision);
    expect(onUpdate).toHaveBeenCalled();
    // The layout still saves only what was set.
    expect(manager.getLayoutIndicators()[0].inputs).toEqual({ 'input_Slow Length': 30 });
  });

  it('gives each new oscillator its own pane and keeps a saved shared one', () => {
    const [rsi, stochastic, adx] = ['rsi', 'stochastic', 'adx'].map((id) => getIndicatorById(id)!);
    const add = (manager: MobileIndicatorManager, { id, code, overlay, yAxisRange }: BuiltinIndicator, paneId?: string) =>
      manager.addTealscriptIndicator({ id, builtinId: id, code, overlay, yAxisRange, paneId });
    const panes = (manager: MobileIndicatorManager) =>
      manager.getPaneManager().getIndicatorPanes().map((pane) => pane.indicatorIds);

    const added = new MobileIndicatorManager();
    [rsi, stochastic, adx].forEach((indicator) => add(added, indicator));
    expect(panes(added)).toEqual([['rsi'], ['stochastic'], ['adx']]);
    expect(added.getLayoutIndicators().map(({ ownPane }) => ownPane)).toEqual([true, true, true]);

    const reopened = new MobileIndicatorManager();
    [rsi, stochastic].forEach((indicator) => add(reopened, indicator, 'pane:rsi'));
    add(reopened, adx);
    expect(panes(reopened)).toEqual([['rsi', 'stochastic'], ['adx']]);
    // An edit of the source keeps the pane it is in, and the save says so again.
    add(reopened, { ...rsi, code: `${rsi.code}\n` });
    expect(panes(reopened)).toEqual([['rsi', 'stochastic'], ['adx']]);
    expect(reopened.getLayoutIndicators().map(({ ownPane }) => ownPane)).toEqual([undefined, undefined, true]);
    // An explicit change moves it, so the screen matches what the save says.
    add(reopened, stochastic, 'pane:stochastic');
    expect(panes(reopened)).toEqual([['rsi'], ['adx'], ['stochastic']]);
    expect(reopened.getLayoutIndicators().map(({ ownPane, paneId }) => [ownPane, paneId])).toEqual([
      [true, 'pane:rsi'],
      [true, 'pane:stochastic'],
      [true, 'pane:adx'],
    ]);
  });

  it('reports the WebView requirement once until the error changes', () => {
    const manager = new MobileIndicatorManager();
    const onError = vi.fn();
    manager.onErrorSubscribe(onError);
    manager.setBars(makeBars(2));

    const instanceId = manager.addTealscriptIndicator({
      id: 'broken-runtime',
      code: 'indicator("Broken Runtime")\nplot(missingRuntime(close))',
    });

    manager.setBars(makeBars(3));

    expect(instanceId).toBe('broken-runtime');
    expect(manager.getPlots()).toHaveLength(0);
    expect(onError).toHaveBeenCalledTimes(1);
    expectWebViewRequired(onError, instanceId);
  });

  it('fails loudly for request-backed scripts until the WebView host lands', () => {
    const manager = new MobileIndicatorManager();
    const onError = vi.fn();
    manager.onErrorSubscribe(onError);
    manager.setBars(makeBars(2));

    const instanceId = manager.addTealscriptIndicator({
      id: 'mobile-request-provider',
      code: 'indicator("Mobile Request")\nplot(request.security("EXT", "D", close))',
    });

    expect(instanceId).toBe('mobile-request-provider');
    expectWebViewRequired(onError, instanceId);
  });

  it('executes TealScript through a supplied WebView worker factory', async () => {
    const worker = new FakeWorker();
    const manager = new MobileIndicatorManager({
      createWorker: () => worker as unknown as Worker,
    });
    manager.setBars(makeBars(2));

    const instanceId = manager.addTealscriptIndicator({
      id: 'mobile-webview-study',
      code: 'indicator("Mobile WebView")\nplot(close)',
      inputs: { length: 2 },
    });

    worker.emit({ type: 'ready' });
    await flushWorkerInit();

    expect(worker.messages[0]).toMatchObject({
      type: 'init',
      scriptId: instanceId,
      inputs: { length: 2 },
      bars: makeBars(2),
      runtime: {
        backend: {},
      },
    });

    const plot: PlotOutput = {
      id: 'plot_close',
      type: 'plot',
      title: 'Close',
      values: [101, 102],
      color: '#ffffff',
    };
    worker.emit(createResultMessage(instanceId, {
      alerts: [],
      drawings: [],
      inputs: [],
      plots: [plot],
      profile: {
        executionMode: 'compiled',
        selectedBackend: 'compiled',
        backendSelectionSource: 'default',
        elapsedMs: 2,
        bars: 2,
        statements: 1,
        expressions: 1,
        builtinCalls: 1,
        requestContexts: 0,
        maxBarsBack: 0,
        errors: 0,
      },
    }));

    expect(manager.getPlots()).toEqual([{ ...plot, scriptId: instanceId }]);
  });

  it('waits for the worker before re-rendering a realtime tick', async () => {
    const worker = new FakeWorker();
    const manager = new MobileIndicatorManager({ createWorker: () => worker as unknown as Worker });
    manager.setBars(makeBars(2));
    const instanceId = manager.addTealscriptIndicator({
      id: 'mobile-tick-study',
      code: 'indicator("Tick")\nplot(close)',
    });
    worker.emit({ type: 'ready' });
    await flushWorkerInit();
    const onUpdate = vi.fn();
    manager.setOnUpdate(onUpdate);

    manager.updateBar({ ...makeBars(2)[1], close: 150 });
    expect(onUpdate).not.toHaveBeenCalled();

    worker.emit(createResultMessage(instanceId, {
      alerts: [],
      drawings: [],
      inputs: [],
      plots: [{ id: 'plot_close', type: 'plot', title: 'Close', values: [101, 150], color: '#ffffff' }],
      profile: {
        executionMode: 'compiled',
        selectedBackend: 'compiled',
        backendSelectionSource: 'default',
        elapsedMs: 1,
        bars: 2,
        statements: 1,
        expressions: 1,
        builtinCalls: 1,
        requestContexts: 0,
        maxBarsBack: 0,
        errors: 0,
      },
    }));
    expect(onUpdate).toHaveBeenCalledTimes(1);
  });

  describe('live indicator tail', () => {
    const profile = {
      executionMode: 'compiled',
      selectedBackend: 'compiled',
      backendSelectionSource: 'default',
      elapsedMs: 1,
      bars: 2,
      statements: 1,
      expressions: 1,
      builtinCalls: 1,
      requestContexts: 0,
      maxBarsBack: 0,
      errors: 0,
    };
    const plot = (values: number[]): PlotOutput => ({
      id: 'plot_close',
      type: 'plot',
      title: 'Close',
      values,
      color: '#ffffff',
    });

    async function managerWithPlots() {
      const worker = new FakeWorker();
      const manager = new MobileIndicatorManager({ createWorker: () => worker as unknown as Worker });
      manager.setBars(makeBars(2));
      const instanceId = manager.addTealscriptIndicator({ id: 'tail-study', code: 'indicator("T")\nplot(close)' });
      worker.emit({ type: 'ready' });
      await flushWorkerInit();
      const emit = (values: number[], drawings: unknown[] = []) =>
        worker.emit(createResultMessage(instanceId, { alerts: [], drawings, inputs: [], plots: [plot(values)], profile }));
      emit([100, 105, 102]);
      const onUpdate = vi.fn();
      manager.setOnUpdate(onUpdate);
      return { emit, manager, onUpdate };
    }

    it('skips the render for a last-bar move the chart painted live, and keeps the plots current', async () => {
      const { emit, manager, onUpdate } = await managerWithPlots();
      const onTail = vi.fn(() => true);
      manager.setOnPlotsTail(onTail);
      emit([100, 105, 103]);

      expect(onUpdate).not.toHaveBeenCalled();
      expect(onTail).toHaveBeenCalledWith(expect.any(Array), { index: 2, keys: [expect.stringContaining('plot_close')] });
      expect(manager.getPlots()[0]?.values).toEqual([100, 105, 103]);
    });

    it('renders a last bar that rescales its pane', async () => {
      const { emit, manager, onUpdate } = await managerWithPlots();
      manager.setOnPlotsTail(() => true);

      emit([100, 105, 110]);

      expect(onUpdate).toHaveBeenCalledTimes(1);
    });

    it('renders whatever the chart could not paint, and still reports the plots first', async () => {
      const { emit, manager, onUpdate } = await managerWithPlots();
      const onTail = vi.fn(() => false);
      manager.setOnPlotsTail(onTail);

      emit([100, 105, 103]);
      emit([90, 105, 103]);

      expect(onUpdate).toHaveBeenCalledTimes(2);
      expect(onTail).toHaveBeenLastCalledWith(expect.any(Array), null);
    });

    it('does not render for drawings re-sent unchanged', async () => {
      const { emit, onUpdate } = await managerWithPlots();
      const drawing = { id: 'l1', type: 'line', x1: 1, y1: 2, x2: 3, y2: 4 };
      emit([100, 105, 102], [drawing]);
      onUpdate.mockClear();

      emit([100, 105, 102], [{ ...drawing }]);

      expect(onUpdate).not.toHaveBeenCalled();
    });
  });

  it('reports WebView worker errors without losing the manager context', async () => {
    const worker = new FakeWorker();
    const onError = vi.fn();
    const manager = new MobileIndicatorManager({
      createWorker: () => worker as unknown as Worker,
    });
    manager.onErrorSubscribe(onError);

    const instanceId = manager.addTealscriptIndicator({
      id: 'mobile-webview-error',
      code: 'indicator("Mobile WebView Error")\nplot(close)',
    });

    worker.emit({ type: 'ready' });
    await flushWorkerInit();

    expect(() => worker.emitError('Tealscript WebView runtime error: synthetic failure')).not.toThrow();
    expect(onError).toHaveBeenCalledWith(
      instanceId,
      expect.objectContaining({
        type: 'runtime',
        severity: 'error',
        message: 'Tealscript WebView runtime error: synthetic failure',
      }),
    );
  });

  it('adapts mobile request datafeeds to worker requestData messages', async () => {
    const worker = new FakeWorker();
    const manager = new MobileIndicatorManager({
      createWorker: () => worker as unknown as Worker,
      getRequestDatafeed: () => ({
        getBars: () => ({
          ok: true,
          context: {
            symbol: 'EXT',
            timeframe: 'D',
            bars: makeBars(2),
          },
        }),
      }),
    });
    manager.setBars(makeBars(2));
    const instanceId = manager.addTealscriptIndicator({
      id: 'mobile-request-provider',
      code: 'indicator("Mobile Request")\nplot(request.security("EXT", "D", close))',
    });

    worker.emit({ type: 'ready' });
    await flushWorkerInit();
    worker.emit({
      type: 'requestData',
      scriptId: instanceId,
      requestId: 7,
      generation: 1,
      kind: 'bars',
      query: { symbol: 'EXT', timeframe: 'D' },
    } satisfies TealscriptRequestDataMessage);
    await flushWorkerInit();

    expect(worker.messages.at(-1)).toMatchObject({
      type: 'requestDataResult',
      scriptId: instanceId,
      requestId: 7,
      generation: 1,
      kind: 'bars',
      ok: true,
      value: {
        symbol: 'EXT',
        timeframe: 'D',
        bars: makeBars(2),
      },
    });
  });

  it('pins the measured mobile TealScript capability gap against the web path', () => {
    expect(
      MOBILE_TEALSCRIPT_CAPABILITY_BASELINE.map(({ capability, mobileStatus, webStatus }) => ({
        capability,
        mobileStatus,
        webStatus,
      })),
    ).toEqual([
      {
        capability: 'custom-source save and plot handoff',
        mobileStatus: 'supported',
        webStatus: 'supported',
      },
      {
        capability: 'drawing render handoff',
        mobileStatus: 'supported',
        webStatus: 'supported',
      },
      {
        capability: 'parse and runtime diagnostics',
        mobileStatus: 'supported',
        webStatus: 'supported',
      },
      {
        capability: 'request-backed scripts',
        mobileStatus: 'supported',
        webStatus: 'supported',
      },
      {
        capability: 'imported Pine libraries',
        mobileStatus: 'supported',
        webStatus: 'supported',
      },
    ]);
  });

  it('fails loudly for imported-library scripts until the WebView host lands', () => {
    const manager = new MobileIndicatorManager();
    const onError = vi.fn();
    manager.onErrorSubscribe(onError);
    manager.setBars(makeBars(2));

    const instanceId = manager.addTealscriptIndicator({
      id: 'mobile-imported-library',
      code: '\nimport TestUser/RangeTools/1 as rt\nindicator("Mobile Imported Library")\nplot(rt.adjusted(close))\n',
    });

    expect(instanceId).toBe('mobile-imported-library');
    expect(manager.getPlots()).toHaveLength(0);
    expectWebViewRequired(onError, instanceId);
  });
});

describe('MobileIndicatorManager recomputation cache', () => {
  afterEach(() => {
    clearChartStoreCache();
  });

  function addTwo(manager: MobileIndicatorManager) {
    const left = manager.addTealscriptIndicator({
      id: 'left',
      name: 'Left',
      code: 'indicator("Left")\nplot(close)',
    });
    const right = manager.addTealscriptIndicator({
      id: 'right',
      name: 'Right',
      code: 'indicator("Right")\nplot(open)',
    });
    return { left, right };
  }

  it('leaves indicators registered when one is hidden', () => {
    const manager = new MobileIndicatorManager();
    manager.setBars(makeBars(4));
    const { left, right } = addTwo(manager);

    manager.setIndicatorVisibility(right, false);

    expect(manager.getPlots()).toHaveLength(0);
    expect(manager.getIndicator(left)).toBeDefined();
    expect(manager.getIndicator(right)).toBeDefined();
    expect(manager.getLayoutIndicators().find((indicator) => indicator.id === right)).toMatchObject({
      isVisible: false,
    });
  });

  it('leaves existing indicators registered when another is added or removed', () => {
    const manager = new MobileIndicatorManager();
    manager.setBars(makeBars(4));
    const { left } = addTwo(manager);

    const added = manager.addTealscriptIndicator({ id: 'third', code: 'indicator("Third")\nplot(high)' });
    expect(manager.getIndicator(left)).toBeDefined();

    manager.removeIndicator(added);
    expect(manager.getIndicator(left)).toBeDefined();
    expect(manager.getIndicator(added)).toBeUndefined();
    expect(manager.getPlots()).toHaveLength(0);
  });

  it('updates metadata without producing stale plots when inputs change', () => {
    const manager = new MobileIndicatorManager();
    manager.setBars(makeBars(6));
    const { left } = addTwo(manager);
    const tuned = manager.addTealscriptIndicator({
      id: 'tuned',
      code: 'indicator("Tuned")\nlength = input.int(2, "length")\nplot(ta.sma(close, length))',
    });

    manager.updateInputs(tuned, { input_length: 4 });

    expect(manager.getIndicator(left)).toBeDefined();
    expect(manager.getIndicator(tuned)?.inputs).toEqual({ input_length: 4 });
    expect(manager.getPlots()).toHaveLength(0);
  });

  it('keeps TealScript unavailable when bars advance', () => {
    const manager = new MobileIndicatorManager();
    const bars = makeBars(4);
    manager.setBars(bars);
    const { left } = addTwo(manager);

    bars.push({ time: 1_700_000_240_000, open: 104, high: 106, low: 103, close: 105, volume: 1004 });
    manager.setBars(bars);

    expect(manager.getIndicator(left)).toBeDefined();
    expect(manager.getPlots()).toHaveLength(0);
  });

  it('separates the plot revision from the indicator revision', () => {
    const manager = new MobileIndicatorManager();
    manager.setBars(makeBars(4));
    const { right } = addTwo(manager);

    const indicatorsAfterAdd = manager.getIndicatorsRevision();
    const plotsAfterAdd = manager.getPlotsRevision();

    manager.setBars(makeBars(5));
    expect(manager.getIndicatorsRevision()).toBe(indicatorsAfterAdd);
    expect(manager.getPlotsRevision()).toBe(plotsAfterAdd);

    manager.setIndicatorVisibility(right, false);
    expect(manager.getIndicatorsRevision()).toBeGreaterThan(indicatorsAfterAdd);
  });

  it('advances the indicator revision for a style override', () => {
    const manager = new MobileIndicatorManager();
    manager.setBars(makeBars(4));
    const { left } = addTwo(manager);
    const before = manager.getIndicatorsRevision();

    manager.updateStyleOverrides(left, [{ plotIndex: 0, color: '#ff0000' }]);

    expect(manager.getIndicatorsRevision()).toBeGreaterThan(before);
  });

  it('keeps the plot arrays when bars go empty on an already empty chart', () => {
    const manager = new MobileIndicatorManager();
    manager.setBars([]);
    const before = manager.getPlots();
    const revisionBefore = manager.getPlotsRevision();

    manager.setBars([]);

    expect(manager.getPlots()).toBe(before);
    expect(manager.getPlotsRevision()).toBe(revisionBefore);
  });

  it('keeps the plot array identity when a recompute changes nothing', () => {
    const manager = new MobileIndicatorManager();
    manager.setBars(makeBars(4));
    const { left } = addTwo(manager);
    const before = manager.getPlots();
    const revisionBefore = manager.getPlotsRevision();

    manager.updateInputs(left, {});

    expect(manager.getIndicator(left)).toBeDefined();
    expect(manager.getPlots()).toBe(before);
    expect(manager.getPlotsRevision()).toBe(revisionBefore);
  });
});

describe('MobileIndicatorManager pane auto ranges', () => {
  it('uses only pane-visible Pine outputs for native indicator pane ranges', () => {
    const manager = new MobileIndicatorManager();
    const updatePaneRange = vi.fn();
    (manager as any)._paneManager = {
      getIndicatorPanes: () => [{ id: 'pane_1', fixedRange: false, indicatorIds: ['script'] }],
      updatePaneRange,
    };

    const plots: PlotOutput[] = [
      {
        id: 'visible',
        type: 'plot',
        title: 'Visible',
        values: [10, 20, 30],
        scriptId: 'script',
        color: '#ffffff',
        style: 'columns',
        histbase: -50,
      },
      {
        id: 'hidden',
        type: 'plot',
        title: 'Hidden',
        values: [10_000, 10_000, 10_000],
        scriptId: 'script',
        color: '#ffffff',
        display: 0,
      },
      {
        id: 'priceScaleOnly',
        type: 'plot',
        title: 'Price scale only',
        values: [-10_000, -10_000, -10_000],
        scriptId: 'script',
        color: '#ffffff',
        display: 8,
      },
      {
        id: 'showLastNone',
        type: 'plot',
        title: 'Show last none',
        values: [5_000, 5_000, 5_000],
        scriptId: 'script',
        color: '#ffffff',
        showLast: 0,
      },
      {
        id: 'forced',
        type: 'plot',
        title: 'Forced',
        values: [8_000, 8_000, 8_000],
        scriptId: 'script',
        color: '#ffffff',
        forceOverlay: true,
      },
      {
        id: 'limit',
        type: 'hline',
        title: 'Limit',
        values: [],
        scriptId: 'script',
        color: '#ffffff',
        price: 100,
      },
      {
        id: 'absoluteShape',
        type: 'plotshape',
        title: 'Absolute shape',
        values: [250, null, 300],
        scriptId: 'script',
        color: '#ffffff',
        location: 'absolute',
      },
      {
        id: 'absoluteChar',
        type: 'plotchar',
        title: 'Absolute char',
        values: [null, -100, null],
        scriptId: 'script',
        color: '#ffffff',
        location: 'absolute',
      },
      {
        id: 'arrowMagnitude',
        type: 'plotarrow',
        title: 'Arrow magnitude',
        values: [10_000, -10_000, 5_000],
        scriptId: 'script',
        color: '#ffffff',
      },
    ];

    (manager as any)._updateAutoPaneRanges(plots);

    expect(updatePaneRange).toHaveBeenCalledWith('pane_1', -140, 340);
  });
});
