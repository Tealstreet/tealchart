import type { ChartWidgetCoreOptions } from '../core/ChartWidgetCore';
import type { Bar, IBasicDataFeed } from '../types';

import { act, cleanup, renderHook } from '@testing-library/react';
import { useLayoutEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type NativeTealchartCoreRuntimeInput, useNativeTealchartCoreRuntime } from './useNativeTealchartCoreRuntime';

const cores = vi.hoisted(() => [] as Array<{ options: ChartWidgetCoreOptions; dispose: () => void }>);
const managers = vi.hoisted(() => [] as Array<{ update: () => void }>);

vi.mock('../core/ChartWidgetCore', () => ({
  ChartWidgetCore: class {
    dispose = vi.fn();
    constructor(public options: ChartWidgetCoreOptions) {
      cores.push(this);
    }
    initialize() {}
    getUnifiedLayout() {
      return { panes: [], timeAxisHeight: 24 };
    }
    setIndicatorManager() {}
    setSymbol(symbol: string) {
      this.options.symbol = symbol;
      this.options.onSymbolChange?.(symbol);
    }
    setInterval(interval: string) {
      this.options.interval = interval;
      this.options.onIntervalChange?.(interval);
    }
  },
}));

vi.mock('./MobileIndicatorManager', () => ({
  MobileIndicatorManager: class {
    update = () => {};
    constructor() {
      managers.push(this);
    }
    setOnUpdate(callback: () => void) {
      this.update = callback;
    }
    setRuntimeOptionsProvider() {}
    setLibrariesProvider() {}
    setRequestDatafeedProvider() {}
    setTealscriptBackendSelection() {}
  },
}));

const context = { symbol: 'BTC', interval: '5', requestId: 1, source: 'history' as const };
const bar: Bar = { time: 1_000, open: 10, high: 12, low: 9, close: 11, volume: 20 };

function mountView(options: Partial<NativeTealchartCoreRuntimeInput> = {}) {
  let commits = 0;
  const view = renderHook((props: Partial<NativeTealchartCoreRuntimeInput>) => {
    const runtime = useNativeTealchartCoreRuntime({
      datafeed: feed,
      propSymbol: 'BTC',
      propInterval: '5',
      theme: 'Dark',
      ...props,
    });
    useLayoutEffect(() => {
      commits += 1;
    });
    return runtime;
  }, { initialProps: options });
  return { ...view, commits: () => commits };
}

const feed = {} as IBasicDataFeed;
let frames: Map<number, FrameRequestCallback>;
let frameId: number;

function flushFrame() {
  const callbacks = [...frames.values()];
  frames.clear();
  act(() => callbacks.forEach((callback) => callback(0)));
}

beforeEach(() => {
  cores.length = 0;
  managers.length = 0;
  frames = new Map();
  frameId = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(++frameId, callback);
    return frameId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('native per-view frame publication', () => {
  it('restores requested API identity when a replacement datafeed recreates the core', () => {
    const view = mountView();
    flushFrame();
    act(() => {
      view.result.current.chartApi.setSymbol('ETH');
      view.result.current.chartApi.setResolution('15');
    });
    flushFrame();
    view.rerender({ datafeed: {} as IBasicDataFeed });
    expect(view.result.current.chartApi.symbol()).toBe('BTC');
    expect(view.result.current.chartApi.resolution()).toBe('5');
    expect(cores[1].options.symbol).toBe('BTC');
    expect(cores[1].options.interval).toBe('5');
    flushFrame();
    expect(view.result.current.symbol).toBe('BTC');
    expect(view.result.current.interval).toBe('5');
  });

  it('does not reapply props after a later layout action supersedes them', () => {
    const view = renderHook((props: { propSymbol: string; propInterval: string; override: boolean }) => {
      const runtime = useNativeTealchartCoreRuntime({ datafeed: feed, theme: 'Dark', ...props });
      useLayoutEffect(() => {
        if (!props.override) return;
        runtime.chartApi.setSymbol('SOL');
        runtime.chartApi.setResolution('30');
      }, [props.override, runtime.chartApi]);
      return runtime;
    }, { initialProps: { propSymbol: 'BTC', propInterval: '5', override: false } });
    flushFrame();
    view.rerender({ propSymbol: 'ETH', propInterval: '15', override: true });
    expect(cores[0].options.symbol).toBe('SOL');
    expect(cores[0].options.interval).toBe('30');
    flushFrame();
    expect(view.result.current.symbol).toBe('SOL');
    expect(view.result.current.interval).toBe('30');
  });

  it('applies interval props to the API in the same commit before publication', () => {
    const view = mountView();
    flushFrame();
    view.rerender({ propInterval: '15' });
    expect(view.result.current.chartApi.resolution()).toBe('15');
    expect(cores[0].options.interval).toBe('15');
    flushFrame();
    expect(view.result.current.interval).toBe('15');
  });

  it('publishes data, line and indicator invalidations once with the newest complete state', () => {
    const view = mountView();
    flushFrame();
    const before = view.commits();
    const core = cores[0].options;
    const bars = [bar];
    act(() => core.onBarsChanged?.(bars, context));
    act(() => core.onLoadingChanged?.(false, context));
    act(() => core.onSourceChange?.('replacement'));
    act(() => core.onLoadingChanged?.(false, context));
    act(() => managers[0].update());
    let line: Awaited<ReturnType<typeof view.result.current.chartApi.createPositionLine>>;
    act(() => {
      view.result.current.chartApi.createPositionLine().then((value) => { line = value; });
    });
    act(() => {
      line!.setPrice(12).setQuantity('3');
    });
    expect(line!.getPrice()).toBe(12);
    expect(view.commits()).toBe(before);
    expect(frames.size).toBe(1);
    bars.push({ ...bar, time: 2_000 });
    flushFrame();
    expect(view.commits()).toBe(before + 1);
    expect(view.result.current.bars).toEqual([bar]);
    expect(view.result.current.isLoading).toBe(false);
    expect(view.result.current.sourceIdentity).toBe('replacement');
    expect(frames.size).toBe(0);
  });

  it('settles host symbol callbacks and every latest bar before publishing the matching data', () => {
    const onSymbolChange = vi.fn();
    const onLatestBar = vi.fn();
    const view = mountView({ onSymbolChange, onLatestBar });
    flushFrame();
    const before = view.commits();
    act(() => view.result.current.chartApi.setSymbol('ETH'));
    expect(onSymbolChange).toHaveBeenCalledExactlyOnceWith('ETH');
    expect(view.result.current.chartApi.symbol()).toBe('ETH');
    const currentBar = { ...bar, close: 15 };
    act(() => cores[0].options.onBarsChanged?.([currentBar], { ...context, symbol: 'ETH' }));
    act(() => cores[0].options.onBarsChanged?.([bar], context));
    expect(onLatestBar.mock.calls.map(([value]) => value)).toEqual([currentBar, bar]);
    expect(view.commits()).toBe(before);
    flushFrame();
    expect(view.result.current.symbol).toBe('ETH');
    expect(view.result.current.bars).toEqual([currentBar]);
    expect(view.commits()).toBe(before + 1);
  });

  it('keeps each view independent and cancels an unmounted view publication', () => {
    const first = mountView();
    const second = mountView();
    flushFrame();
    const before = second.commits();
    act(() => managers[0].update());
    act(() => managers[1].update());
    expect(frames.size).toBe(2);
    first.unmount();
    expect(frames.size).toBe(1);
    flushFrame();
    expect(second.commits()).toBe(before + 1);
    expect(cores[0].dispose).toHaveBeenCalledOnce();
  });

  it('routes imperative actions to the initialized core before the first frame', () => {
    const onSymbolChange = vi.fn();
    const onIntervalChange = vi.fn();
    const view = mountView({ onSymbolChange, onIntervalChange });
    act(() => {
      view.result.current.chartApi.setSymbol('ETH');
      view.result.current.chartApi.setResolution('15');
    });
    expect(cores[0].options.symbol).toBe('ETH');
    expect(cores[0].options.interval).toBe('15');
    expect(onSymbolChange).toHaveBeenCalledExactlyOnceWith('ETH');
    expect(onIntervalChange).toHaveBeenCalledExactlyOnceWith('15');
    flushFrame();
    expect(view.result.current.symbol).toBe('ETH');
    expect(view.result.current.interval).toBe('15');
  });

  it('routes imperative actions to the replacement core before its first frame', () => {
    const view = mountView();
    flushFrame();
    view.rerender({ datafeed: {} as IBasicDataFeed });
    expect(cores[0].dispose).toHaveBeenCalledOnce();
    act(() => {
      view.result.current.chartApi.setSymbol('ETH');
      view.result.current.chartApi.setResolution('15');
    });
    expect(cores[1].options.symbol).toBe('ETH');
    expect(cores[1].options.interval).toBe('15');
    expect(cores[0].options.symbol).toBe('BTC');
    expect(cores[0].options.interval).toBe('5');
    flushFrame();
    expect(view.result.current.symbol).toBe('ETH');
    expect(view.result.current.interval).toBe('15');
  });
});
