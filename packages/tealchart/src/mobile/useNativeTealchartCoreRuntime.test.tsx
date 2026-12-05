import type { ChartWidgetCoreOptions } from '../core/ChartWidgetCore';
import type { Bar, IBasicDataFeed } from '../types';

import { act, cleanup, renderHook } from '@testing-library/react';
import { useLayoutEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useNativeTealchartCoreRuntime } from './useNativeTealchartCoreRuntime';

const cores = vi.hoisted(() => [] as Array<{ options: ChartWidgetCoreOptions; dispose: () => void }>);
const managers = vi.hoisted(() => [] as Array<{ update: () => void }>);

vi.mock('../core/ChartWidgetCore', () => ({
  ChartWidgetCore: class {
    dispose = vi.fn();
    constructor(public options: ChartWidgetCoreOptions) { cores.push(this); }
    initialize() {}
    getUnifiedLayout() { return { panes: [], timeAxisHeight: 24 }; }
    setIndicatorManager() {}
  },
}));

vi.mock('./MobileIndicatorManager', () => ({
  MobileIndicatorManager: class {
    update = () => {};
    constructor() { managers.push(this); }
    setOnUpdate(callback: () => void) { this.update = callback; }
    setRuntimeOptionsProvider() {}
    setLibrariesProvider() {}
    setRequestDatafeedProvider() {}
    setTealscriptBackendSelection() {}
  },
}));

const context = { symbol: 'BTC', interval: '5', requestId: 1, source: 'history' as const };
const bar: Bar = { time: 1_000, open: 10, high: 12, low: 9, close: 11, volume: 20 };

function mountView() {
  let commits = 0;
  const view = renderHook(() => {
    const runtime = useNativeTealchartCoreRuntime({
      datafeed: feed, propSymbol: 'BTC', propInterval: '5', theme: 'Dark',
    });
    useLayoutEffect(() => { commits += 1; });
    return runtime;
  });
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
    act(() => { view.result.current.chartApi.createPositionLine().then((value) => { line = value; }); });
    act(() => { line!.setPrice(12).setQuantity('3'); });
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
});
