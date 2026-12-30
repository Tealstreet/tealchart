import type { DatafeedBar, IBasicDataFeed, LibrarySymbolInfo, PeriodParams, ResolutionString } from '../types';
import type { IIndicatorManager } from './ChartWidgetCore';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { findLoadedSimilarPatterns, getLoadedAnalysisSnapshot } from '../analysis';
import { ChartWidgetCore } from './ChartWidgetCore';
import { MAX_HISTORY_BACKFILL_BAR_COUNT } from './historyBackfill';

afterEach(() => {
  vi.useRealTimers();
});

interface PendingHistoryRequest {
  periodParams: PeriodParams;
  resolution: ResolutionString;
  symbol: string;
  onResult: (bars: DatafeedBar[]) => void;
  onError: (reason: string) => void;
}

interface PendingSubscription {
  guid: string;
  resolution: ResolutionString;
  symbol: string;
  onTick: (bar: DatafeedBar) => void;
  onReset: () => void;
}

function makeSymbolInfo(symbol: string): LibrarySymbolInfo {
  return {
    name: symbol,
    full_name: symbol,
    description: symbol,
    type: 'crypto',
    session: '24x7',
    exchange: 'Test',
    pricescale: 100,
    minmov: 1,
    supported_resolutions: ['5', '15'] as ResolutionString[],
  };
}

function makeBars(startTime: number, intervalMs: number, count: number): DatafeedBar[] {
  return Array.from({ length: count }, (_, index) => {
    const price = 100 + index;
    return {
      time: startTime + index * intervalMs,
      open: price,
      high: price + 2,
      low: price - 2,
      close: price + 1,
      volume: 100,
    };
  });
}

function createControlledDatafeed(): {
  datafeed: IBasicDataFeed;
  historyRequests: PendingHistoryRequest[];
  subscriptions: PendingSubscription[];
  unsubscribedGuids: string[];
} {
  const historyRequests: PendingHistoryRequest[] = [];
  const subscriptions: PendingSubscription[] = [];
  const unsubscribedGuids: string[] = [];

  return {
    datafeed: {
      onReady(callback) {
        callback({ supported_resolutions: ['5', '15'] as ResolutionString[] });
      },
      searchSymbols(_userInput, _exchange, _symbolType, onResult) {
        onResult([]);
      },
      resolveSymbol(symbolName, onResolve) {
        onResolve(makeSymbolInfo(symbolName));
      },
      getBars(symbolInfo, resolution, periodParams: PeriodParams, onResult, onError) {
        historyRequests.push({
          periodParams,
          resolution,
          symbol: symbolInfo.name,
          onResult,
          onError,
        });
      },
      subscribeBars(symbolInfo, resolution, onTick, listenerGuid, onResetCacheNeededCallback) {
        subscriptions.push({
          guid: listenerGuid,
          resolution,
          symbol: symbolInfo.name,
          onTick,
          onReset: onResetCacheNeededCallback,
        });
      },
      unsubscribeBars(listenerGuid) {
        unsubscribedGuids.push(listenerGuid);
      },
    },
    historyRequests,
    subscriptions,
    unsubscribedGuids,
  };
}

describe('ChartWidgetCore loaded analysis ownership', () => {
  it('reads only loaded bars and keeps context stable across ticks and viewport changes', () => {
    const { datafeed, historyRequests, subscriptions } = createControlledDatafeed();
    const core = new ChartWidgetCore({ datafeed, symbol: 'BTC', interval: '5' });
    expect(core.getAnalysisContext()).toEqual({ status: 'unavailable', reason: 'no-data' });
    core.initialize();
    expect(core.getAnalysisContext()).toEqual({ status: 'unavailable', reason: 'loading' });
    historyRequests[0]!.onResult(makeBars(1_000_000, 5 * 60_000, 10));
    const result = core.getAnalysisContext({ from: 1_000_000, to: 2_200_000 });
    if (result.status !== 'ready') throw new Error('Expected loaded analysis context');
    const snapshot = getLoadedAnalysisSnapshot(result.context);
    expect(snapshot.status).toBe('ready');
    if (snapshot.status !== 'ready') throw new Error('Expected loaded snapshot');
    expect(snapshot.snapshot.bars).toHaveLength(5);
    expect(snapshot.snapshot.bars[0]!.time).toBe(1_000_000);
    expect(findLoadedSimilarPatterns(result.context, { range: { from: 1_000_000, to: 2_200_000 } }).status).toBe(
      'ready',
    );
    subscriptions[0]!.onTick({ ...makeBars(1_000_000, 5 * 60_000, 10).at(-1)!, close: 110 });
    const afterTick = core.getAnalysisContext({ from: 1_300_000, to: 2_500_000 });
    expect(afterTick).toMatchObject({ status: 'ready', context: { contextRevision: result.context.contextRevision } });
    expect(historyRequests).toHaveLength(1);
    core.dispose();
    expect(core.getAnalysisContext()).toEqual({ status: 'unavailable', reason: 'disposed' });
  });

  it('refuses retained bars after failed market and interval transitions', () => {
    const { datafeed, historyRequests } = createControlledDatafeed();
    const core = new ChartWidgetCore({ datafeed, symbol: 'BTC', interval: '5' });
    core.initialize();
    historyRequests[0]!.onResult(makeBars(1_000_000, 5 * 60_000, 10));
    const before = core.getAnalysisContext();
    if (before.status !== 'ready') throw new Error('Expected loaded analysis context');
    core.setSymbol('ETH');
    expect(core.getAnalysisContext()).toEqual({ status: 'unavailable', reason: 'loading' });
    historyRequests.at(-1)!.onError('failed market load');
    expect(core.getBars()).toHaveLength(10);
    expect(core.getAnalysisContext()).toEqual({ status: 'unavailable', reason: 'stale-market' });
    core.setSymbol('BTC');
    historyRequests.at(-1)!.onResult(makeBars(1_000_000, 5 * 60_000, 10));
    const returned = core.getAnalysisContext();
    if (returned.status !== 'ready') throw new Error('Expected returned market context');
    expect(returned.context.contextRevision).toBeGreaterThan(before.context.contextRevision);
    core.setInterval('15');
    historyRequests.at(-1)!.onError('failed interval load');
    expect(core.getAnalysisContext()).toEqual({ status: 'unavailable', reason: 'stale-market' });
    core.dispose();
  });

  it('retains same-market bars after a failed reset while advancing the source revision', () => {
    const { datafeed, historyRequests, subscriptions } = createControlledDatafeed();
    const core = new ChartWidgetCore({ datafeed, symbol: 'BTC', interval: '5' });
    core.initialize();
    historyRequests[0]!.onResult(makeBars(1_000_000, 5 * 60_000, 10));
    const before = core.getAnalysisContext();
    if (before.status !== 'ready') throw new Error('Expected loaded analysis context');
    subscriptions[0]!.onReset();
    expect(core.getAnalysisContext()).toEqual({ status: 'unavailable', reason: 'loading' });
    historyRequests.at(-1)!.onError('failed same-market reset');
    const retained = core.getAnalysisContext();
    if (retained.status !== 'ready') throw new Error('Expected same-market retained context');
    expect(retained.context.bars).toBe(before.context.bars);
    expect(retained.context.contextRevision).toBeGreaterThan(before.context.contextRevision);
    core.dispose();
  });
});

describe('ChartWidgetCore bar subscription after a failed reset reload', () => {
  // `ChartWidgetCore` is the engine behind the NATIVE Skia chart, so this is the
  // mobile half of the same bug fixed in `TealchartWidget`: the datafeed's
  // `onResetCacheNeededCallback` is one-shot per subscription, and honouring it
  // only ends that subscription's lifecycle if a fresh `subscribeBars` follows.
  // Without one, the host's `forceResetCacheCallbacks()` is a permanent no-op for
  // this chart and its kline listener stays bound to the exchange the account
  // reload disposed.
  it('re-subscribes when the reset-triggered reload fails', () => {
    const { datafeed, historyRequests, subscriptions, unsubscribedGuids } = createControlledDatafeed();
    const core = new ChartWidgetCore({ datafeed, symbol: 'BTC', interval: '15' });

    core.initialize();
    historyRequests[0]!.onResult(makeBars(1_000_000, 15 * 60_000, 3));
    expect(subscriptions).toHaveLength(1);
    const oldGuid = subscriptions[0]!.guid;

    subscriptions[0]!.onReset();
    // The reload the reset kicked off fails.
    historyRequests.at(-1)!.onError('boom');

    expect(unsubscribedGuids).toContain(oldGuid);
    expect(subscriptions).toHaveLength(2);
  });

  it('does not re-subscribe when a non-reset history load fails', () => {
    const { datafeed, historyRequests, subscriptions } = createControlledDatafeed();
    const core = new ChartWidgetCore({ datafeed, symbol: 'BTC', interval: '15' });

    core.initialize();
    historyRequests[0]!.onError('boom');

    expect(subscriptions).toHaveLength(0);
  });
});

describe('ChartWidgetCore datafeed source identity (AGT-136)', () => {
  // A same-symbol account switch across venues (okx-t BTCUSDT -> woo-t BTCUSDT)
  // reaches the core only as the datafeed's reset, exactly like a reconnect.
  // The datafeed's source identity is what tells the two apart.
  const setup = (identity: { current: string } | null) => {
    const controlled = createControlledDatafeed();
    if (identity) controlled.datafeed.getSourceIdentity = () => identity.current;
    const emitted: number[] = [];
    const failed: string[] = [];
    const core = new ChartWidgetCore({
      datafeed: controlled.datafeed,
      symbol: 'BTCUSDT',
      interval: '5',
      onBarsChanged: (bars) => emitted.push(bars.length),
      onLoadFailed: (context) => failed.push(context.symbol),
    });
    core.initialize();
    controlled.historyRequests[0]!.onResult(makeBars(1_000_000, 5 * 60_000, 10));
    return { ...controlled, core, emitted, failed };
  };

  it("drops the previous venue's bars when a reset arrives under a new source", () => {
    const identity = { current: 'okx:live' };
    const { core, emitted, historyRequests, subscriptions, unsubscribedGuids } = setup(identity);
    const oldGuid = subscriptions[0]!.guid;

    identity.current = 'woo:live';
    subscriptions[0]!.onReset();

    expect(core.getBars()).toHaveLength(0);
    expect(emitted.at(-1)).toBe(0);
    expect(unsubscribedGuids).toContain(oldGuid);
    expect(historyRequests).toHaveLength(2);
    expect(core.getAnalysisContext()).toEqual({ status: 'unavailable', reason: 'loading' });

    historyRequests[1]!.onResult(makeBars(2_000_000, 5 * 60_000, 4));
    expect(core.getBars()).toHaveLength(4);
    expect(core.getBars()[0]!.time).toBe(2_000_000);
    core.dispose();
  });

  it("never shows the previous venue's bars when the new venue's history fails", () => {
    const identity = { current: 'okx:live' };
    const { core, failed, historyRequests, subscriptions } = setup(identity);

    identity.current = 'woo:live';
    subscriptions[0]!.onReset();
    historyRequests[1]!.onError('[woo] GET /v1/kline failed with 403 Forbidden');

    expect(core.getBars()).toHaveLength(0);
    expect(failed).toEqual(['BTCUSDT']);
    // The reset's one-shot callback is still re-armed for a later reconnect.
    expect(subscriptions).toHaveLength(2);
    core.dispose();
  });

  it('keeps the bars on a reconnect to the same source', () => {
    const identity = { current: 'okx:live' };
    const { core, historyRequests, subscriptions } = setup(identity);

    subscriptions[0]!.onReset();
    expect(core.getBars()).toHaveLength(10);
    historyRequests[1]!.onError('reconnect reload failed');
    expect(core.getBars()).toHaveLength(10);
    core.dispose();
  });

  it('treats every reset as a reconnect for a datafeed that reports no source', () => {
    const { core, subscriptions } = setup(null);
    subscriptions[0]!.onReset();
    expect(core.getBars()).toHaveLength(10);
    core.dispose();
  });

  it('reports the source the loaded market belongs to', () => {
    const identity = { current: 'okx:live' };
    const { core, historyRequests, subscriptions } = setup(identity);
    expect(core.getSourceIdentity()).toBe('okx:live');
    identity.current = 'woo:live';
    subscriptions[0]!.onReset();
    expect(core.getSourceIdentity()).toBe('woo:live');
    historyRequests[1]!.onResult(makeBars(2_000_000, 5 * 60_000, 4));
    expect(core.getSourceIdentity()).toBe('woo:live');
    core.dispose();
  });
});

describe('ChartWidgetCore data identity', () => {
  it('ignores stale history results after an interval change', () => {
    const { datafeed, historyRequests } = createControlledDatafeed();
    const emitted: Array<{ interval: string; firstTime: number; source: string }> = [];
    const core = new ChartWidgetCore({
      datafeed,
      symbol: 'BTC',
      interval: '15',
      onBarsChanged: (bars, context) => {
        emitted.push({
          interval: context.interval,
          firstTime: bars[0]!.time,
          source: context.source,
        });
      },
    });

    core.initialize();
    core.setInterval('5');

    expect(historyRequests.map((request) => request.resolution)).toEqual(['15', '5']);

    historyRequests[1]!.onResult(makeBars(2_000_000, 5 * 60_000, 3));

    expect(emitted).toEqual([{ interval: '5', firstTime: 2_000_000, source: 'history' }]);

    historyRequests[0]!.onResult(makeBars(1_000_000, 15 * 60_000, 3));

    expect(emitted).toEqual([{ interval: '5', firstTime: 2_000_000, source: 'history' }]);
  });

  it('emits both loading edges for an interval change that starts while already loading', () => {
    // Consumers reject updates whose context does not match their own, so every
    // context needs its own true/false pair. Deduping on the boolean alone
    // swallowed the `true` when a switch began mid-load, leaving only a closing
    // `false` — and a consumer that dropped that one edge stayed stuck loading,
    // which froze the native chart for ~20-35s per switch.
    const { datafeed, historyRequests } = createControlledDatafeed();
    const loading: Array<{ loading: boolean; interval: string }> = [];
    const core = new ChartWidgetCore({
      datafeed,
      symbol: 'BTC',
      interval: '15',
      onLoadingChanged: (isLoading, context) => {
        loading.push({ loading: isLoading, interval: context.interval });
      },
    });

    core.initialize();
    expect(loading).toEqual([{ loading: true, interval: '15' }]);

    // Switch while the first load is still in flight.
    core.setInterval('5');
    expect(loading).toEqual([
      { loading: true, interval: '15' },
      { loading: true, interval: '5' },
    ]);

    historyRequests[1]!.onResult(makeBars(2_000_000, 5 * 60_000, 3));
    expect(loading).toEqual([
      { loading: true, interval: '15' },
      { loading: true, interval: '5' },
      { loading: false, interval: '5' },
    ]);
  });

  it('does not re-emit an unchanged loading flag for the same context', () => {
    const { datafeed, historyRequests } = createControlledDatafeed();
    const loading: Array<{ loading: boolean; interval: string }> = [];
    const core = new ChartWidgetCore({
      datafeed,
      symbol: 'BTC',
      interval: '15',
      onLoadingChanged: (isLoading, context) => {
        loading.push({ loading: isLoading, interval: context.interval });
      },
    });

    core.initialize();
    historyRequests[0]!.onResult(makeBars(1_000_000, 15 * 60_000, 3));

    expect(loading).toEqual([
      { loading: true, interval: '15' },
      { loading: false, interval: '15' },
    ]);
  });

  it('ignores ticks from stale bar subscriptions after an interval change', () => {
    const { datafeed, historyRequests, subscriptions, unsubscribedGuids } = createControlledDatafeed();
    const emitted: Array<{ interval: string; lastTime: number; source: string }> = [];
    const core = new ChartWidgetCore({
      datafeed,
      symbol: 'BTC',
      interval: '15',
      onBarsChanged: (bars, context) => {
        emitted.push({
          interval: context.interval,
          lastTime: bars[bars.length - 1]!.time,
          source: context.source,
        });
      },
    });

    core.initialize();
    historyRequests[0]!.onResult(makeBars(1_000_000, 15 * 60_000, 3));
    core.setInterval('5');
    historyRequests[1]!.onResult(makeBars(2_000_000, 5 * 60_000, 3));

    expect(subscriptions.map((subscription) => subscription.resolution)).toEqual(['15', '5']);
    expect(unsubscribedGuids).toEqual([subscriptions[0]!.guid]);

    const beforeStaleTick = [...emitted];
    subscriptions[0]!.onTick({
      time: 1_000_000 + 3 * 15 * 60_000,
      open: 200,
      high: 201,
      low: 199,
      close: 200,
      volume: 50,
    });

    expect(emitted).toEqual(beforeStaleTick);

    subscriptions[1]!.onTick({
      time: 2_000_000 + 3 * 5 * 60_000,
      open: 300,
      high: 301,
      low: 299,
      close: 300,
      volume: 75,
    });

    expect(emitted.at(-1)).toEqual({
      interval: '5',
      lastTime: 2_000_000 + 3 * 5 * 60_000,
      source: 'realtime',
    });
  });

  it('normalizes historical and realtime current bars to the same open time', () => {
    const { datafeed, historyRequests, subscriptions } = createControlledDatafeed();
    const emitted: Array<{ lastClose: number; lastTime: number; length: number; source: string }> = [];
    const core = new ChartWidgetCore({
      datafeed,
      symbol: 'BTC',
      interval: '5',
      onBarsChanged: (bars, context) => {
        const lastBar = bars[bars.length - 1]!;
        emitted.push({
          lastClose: lastBar.close,
          lastTime: lastBar.time,
          length: bars.length,
          source: context.source,
        });
      },
    });
    const bucketOpen = 1_700_000_100_000;
    const bars = makeBars(bucketOpen - 2 * 5 * 60_000, 5 * 60_000, 3);
    bars[bars.length - 1] = {
      ...bars[bars.length - 1]!,
      time: bucketOpen + 12_345,
      close: 120,
    };

    core.initialize();
    historyRequests[0]!.onResult(bars);
    subscriptions[0]!.onTick({
      ...bars[bars.length - 1]!,
      time: bucketOpen,
      close: 125,
    });

    expect(emitted).toEqual([
      { lastClose: 120, lastTime: bucketOpen, length: 3, source: 'history' },
      { lastClose: 125, lastTime: bucketOpen, length: 3, source: 'realtime' },
    ]);
    expect(core.getBars()).toHaveLength(3);
    expect(core.getBars().at(-1)).toMatchObject({ time: bucketOpen, close: 125 });
  });

  it('coalesces realtime notifications while keeping the latest bar', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);

    const { datafeed, historyRequests, subscriptions } = createControlledDatafeed();
    const emitted: Array<{ lastClose: number; source: string }> = [];
    const updatedBars: number[] = [];
    const scheduleRender = vi.fn();
    const core = new ChartWidgetCore({
      datafeed,
      symbol: 'BTC',
      interval: '5',
      realtimeUpdateThrottleMs: 250,
      scheduleRender,
      indicatorManager: {
        setBars: (bars) => {
          updatedBars.push(bars.at(-1)?.close ?? 0);
        },
        updateBar: (bar) => {
          updatedBars.push(bar.close);
        },
        getPlots: () => [],
      },
      onBarsChanged: (bars, context) => {
        emitted.push({
          lastClose: bars.at(-1)?.close ?? 0,
          source: context.source,
        });
      },
    });
    const bars = makeBars(1_700_000_000_000, 5 * 60_000, 3);

    core.initialize();
    historyRequests[0]!.onResult(bars);
    expect(emitted).toEqual([{ lastClose: 103, source: 'history' }]);

    subscriptions[0]!.onTick({ ...bars.at(-1)!, close: 125 });
    expect(emitted).toEqual([
      { lastClose: 103, source: 'history' },
      { lastClose: 125, source: 'realtime' },
    ]);

    vi.setSystemTime(1_100);
    subscriptions[0]!.onTick({ ...bars.at(-1)!, close: 126 });
    vi.setSystemTime(1_150);
    subscriptions[0]!.onTick({ ...bars.at(-1)!, close: 127 });

    expect(core.getBars().at(-1)).toMatchObject({ close: 127 });
    expect(emitted).toEqual([
      { lastClose: 103, source: 'history' },
      { lastClose: 125, source: 'realtime' },
    ]);

    vi.advanceTimersByTime(150);

    expect(emitted).toEqual([
      { lastClose: 103, source: 'history' },
      { lastClose: 125, source: 'realtime' },
      { lastClose: 127, source: 'realtime' },
    ]);
    expect(updatedBars).toEqual([103, 125, 127]);
    expect(scheduleRender).toHaveBeenCalledTimes(3);
  });

  it('flushes a pending realtime candle before queuing a newer candle', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);

    const { datafeed, historyRequests, subscriptions } = createControlledDatafeed();
    const emitted: Array<{ lastClose: number; lastTime: number; source: string }> = [];
    const updatedBars: Array<{ close: number; time: number }> = [];
    const scheduleRender = vi.fn();
    const core = new ChartWidgetCore({
      datafeed,
      symbol: 'BTC',
      interval: '5',
      realtimeUpdateThrottleMs: 250,
      scheduleRender,
      indicatorManager: {
        setBars: (bars) => {
          const lastBar = bars.at(-1);
          if (lastBar) updatedBars.push({ close: lastBar.close, time: lastBar.time });
        },
        updateBar: (bar) => {
          updatedBars.push({ close: bar.close, time: bar.time });
        },
        getPlots: () => [],
      },
      onBarsChanged: (bars, context) => {
        const lastBar = bars.at(-1);
        if (!lastBar) return;
        emitted.push({
          lastClose: lastBar.close,
          lastTime: lastBar.time,
          source: context.source,
        });
      },
    });
    const bars = makeBars(1_700_000_000_000, 5 * 60_000, 3);

    core.initialize();
    historyRequests[0]!.onResult(bars);
    const sameCandleTime = core.getBars().at(-1)!.time;
    const nextCandleTime = sameCandleTime + 5 * 60_000;
    subscriptions[0]!.onTick({ ...bars.at(-1)!, close: 125 });

    vi.setSystemTime(1_100);
    subscriptions[0]!.onTick({ ...bars.at(-1)!, close: 126 });
    vi.setSystemTime(1_150);
    subscriptions[0]!.onTick({
      ...bars.at(-1)!,
      close: 130,
      high: 130,
      low: 130,
      open: 130,
      time: nextCandleTime,
    });

    expect(emitted).toEqual([
      { lastClose: 103, lastTime: sameCandleTime, source: 'history' },
      { lastClose: 125, lastTime: sameCandleTime, source: 'realtime' },
      { lastClose: 126, lastTime: sameCandleTime, source: 'realtime' },
    ]);
    expect(updatedBars).toEqual([
      { close: 103, time: sameCandleTime },
      { close: 125, time: sameCandleTime },
      { close: 126, time: sameCandleTime },
    ]);
    expect(core.getBars().at(-1)).toMatchObject({ close: 130, time: nextCandleTime });

    vi.advanceTimersByTime(250);

    expect(emitted).toEqual([
      { lastClose: 103, lastTime: sameCandleTime, source: 'history' },
      { lastClose: 125, lastTime: sameCandleTime, source: 'realtime' },
      { lastClose: 126, lastTime: sameCandleTime, source: 'realtime' },
      { lastClose: 130, lastTime: nextCandleTime, source: 'realtime' },
    ]);
    expect(updatedBars).toEqual([
      { close: 103, time: sameCandleTime },
      { close: 125, time: sameCandleTime },
      { close: 126, time: sameCandleTime },
      { close: 130, time: nextCandleTime },
    ]);
    expect(scheduleRender).toHaveBeenCalledTimes(4);
  });

  it('does not emit or subscribe when disposed before history resolves', () => {
    const { datafeed, historyRequests, subscriptions, unsubscribedGuids } = createControlledDatafeed();
    const emitted: Array<{ interval: string; source: string }> = [];
    const core = new ChartWidgetCore({
      datafeed,
      symbol: 'BTC',
      interval: '15',
      onBarsChanged: (_bars, context) => {
        emitted.push({
          interval: context.interval,
          source: context.source,
        });
      },
    });

    core.initialize();
    expect(historyRequests.map((request) => request.resolution)).toEqual(['15']);

    core.dispose();
    historyRequests[0]!.onResult(makeBars(1_000_000, 15 * 60_000, 3));

    expect(emitted).toEqual([]);
    expect(subscriptions).toEqual([]);
    expect(unsubscribedGuids).toEqual([]);
  });

  it('sizes left history requests from the requested viewport', () => {
    const { datafeed, historyRequests } = createControlledDatafeed();
    const core = new ChartWidgetCore({
      datafeed,
      symbol: 'BTC',
      interval: '5',
    });

    core.initialize();
    historyRequests[0]!.onResult(makeBars(1_000_000, 5 * 60_000, 10));

    core.requestMoreBars('left', {
      viewport: {
        startTime: 1_000_000 - 900 * 5 * 60_000,
        endTime: 1_000_000 + 60 * 5 * 60_000,
        priceMin: 100,
        priceMax: 200,
      },
    });

    expect(historyRequests.at(-1)!.periodParams.countBack).toBe(900);
  });

  it('caps oversized left history requests', () => {
    const { datafeed, historyRequests } = createControlledDatafeed();
    const core = new ChartWidgetCore({
      datafeed,
      symbol: 'BTC',
      interval: '5',
    });

    core.initialize();
    historyRequests[0]!.onResult(makeBars(1_000_000, 5 * 60_000, 10));

    core.requestMoreBars('left', {
      viewport: {
        startTime: 1_000_000 - 10_000 * 5 * 60_000,
        endTime: 1_000_000 + 60 * 5 * 60_000,
        priceMin: 100,
        priceMax: 200,
      },
    });

    expect(historyRequests.at(-1)!.periodParams.countBack).toBe(MAX_HISTORY_BACKFILL_BAR_COUNT);
  });

  it('continues oversized left viewport requests in capped pages until covered', () => {
    const { datafeed, historyRequests } = createControlledDatafeed();
    const intervalMs = 5 * 60_000;
    const earliestTime = 1_000_000;
    const requiredStartTime = earliestTime - (MAX_HISTORY_BACKFILL_BAR_COUNT + 300) * intervalMs;
    const core = new ChartWidgetCore({
      datafeed,
      symbol: 'BTC',
      interval: '5',
    });

    core.initialize();
    historyRequests[0]!.onResult(makeBars(earliestTime, intervalMs, 10));

    core.requestMoreBars('left', {
      viewport: {
        startTime: requiredStartTime,
        endTime: earliestTime + 60 * intervalMs,
        priceMin: 100,
        priceMax: 200,
      },
    });

    expect(historyRequests).toHaveLength(2);
    expect(historyRequests.at(-1)!.periodParams.countBack).toBe(MAX_HISTORY_BACKFILL_BAR_COUNT);

    historyRequests
      .at(-1)!
      .onResult(
        makeBars(
          earliestTime - MAX_HISTORY_BACKFILL_BAR_COUNT * intervalMs,
          intervalMs,
          MAX_HISTORY_BACKFILL_BAR_COUNT,
        ),
      );

    expect(historyRequests).toHaveLength(3);
    expect(historyRequests.at(-1)!.periodParams.countBack).toBe(300);

    historyRequests.at(-1)!.onResult(makeBars(requiredStartTime, intervalMs, 300));

    expect(historyRequests).toHaveLength(3);
  });

  it('stops oversized left viewport continuation when history makes no progress', () => {
    const { datafeed, historyRequests } = createControlledDatafeed();
    const intervalMs = 5 * 60_000;
    const earliestTime = 1_000_000;
    const core = new ChartWidgetCore({
      datafeed,
      symbol: 'BTC',
      interval: '5',
    });

    core.initialize();
    historyRequests[0]!.onResult(makeBars(earliestTime, intervalMs, 10));

    core.requestMoreBars('left', {
      viewport: {
        startTime: earliestTime - (MAX_HISTORY_BACKFILL_BAR_COUNT + 300) * intervalMs,
        endTime: earliestTime + 60 * intervalMs,
        priceMin: 100,
        priceMax: 200,
      },
    });

    expect(historyRequests).toHaveLength(2);

    historyRequests.at(-1)!.onResult(makeBars(earliestTime, intervalMs, 10));

    expect(historyRequests).toHaveLength(2);
  });

  it('coalesces in-flight left history requests into one bounded follow-up', () => {
    const { datafeed, historyRequests } = createControlledDatafeed();
    const intervalMs = 5 * 60_000;
    const earliestTime = 1_000_000;
    const core = new ChartWidgetCore({
      datafeed,
      symbol: 'BTC',
      interval: '5',
    });

    core.initialize();
    historyRequests[0]!.onResult(makeBars(earliestTime, intervalMs, 10));

    core.requestMoreBars('left', {
      viewport: {
        startTime: earliestTime - 900 * intervalMs,
        endTime: earliestTime + 60 * intervalMs,
        priceMin: 100,
        priceMax: 200,
      },
    });
    const activeRequest = historyRequests.at(-1)!;

    core.requestMoreBars('left', {
      viewport: {
        startTime: earliestTime - 500 * intervalMs,
        endTime: earliestTime + 60 * intervalMs,
        priceMin: 100,
        priceMax: 200,
      },
    });
    core.requestMoreBars('left', {
      viewport: {
        startTime: earliestTime - 1_200 * intervalMs,
        endTime: earliestTime + 60 * intervalMs,
        priceMin: 100,
        priceMax: 200,
      },
    });

    expect(historyRequests).toHaveLength(2);

    activeRequest.onResult(makeBars(earliestTime - 900 * intervalMs, intervalMs, 900));

    expect(historyRequests).toHaveLength(3);
    expect(historyRequests.at(-1)!.periodParams.countBack).toBe(300);
  });

  it('clears queued left history requests when the feed has no more data', () => {
    const { datafeed, historyRequests } = createControlledDatafeed();
    const intervalMs = 5 * 60_000;
    const earliestTime = 1_000_000;
    const core = new ChartWidgetCore({
      datafeed,
      symbol: 'BTC',
      interval: '5',
    });

    core.initialize();
    historyRequests[0]!.onResult(makeBars(earliestTime, intervalMs, 10));

    core.requestMoreBars('left', {
      viewport: {
        startTime: earliestTime - 900 * intervalMs,
        endTime: earliestTime + 60 * intervalMs,
        priceMin: 100,
        priceMax: 200,
      },
    });
    const activeRequest = historyRequests.at(-1)!;
    core.requestMoreBars('left', {
      viewport: {
        startTime: earliestTime - 1_200 * intervalMs,
        endTime: earliestTime + 60 * intervalMs,
        priceMin: 100,
        priceMax: 200,
      },
    });

    activeRequest.onResult([]);

    expect(historyRequests).toHaveLength(2);
  });
});

// A datafeed's onReady is typically a deferred callback returning a static
// config, and nothing in the resolve or load path reads that config. Waiting
// for it cost 0.7-1.1s on a mobile warm start, where the main thread is
// saturated at exactly the moment the chart mounts.
describe('ChartWidgetCore first load', () => {
  function createDeferredReadyDatafeed() {
    const controlled = createControlledDatafeed();
    let readyCallback: ((config: { supported_resolutions?: ResolutionString[] }) => void) | null = null;

    return {
      ...controlled,
      datafeed: {
        ...controlled.datafeed,
        onReady(callback: (config: { supported_resolutions?: ResolutionString[] }) => void) {
          readyCallback = callback;
        },
      } as IBasicDataFeed,
      fireReady: (resolutions: ResolutionString[]) => readyCallback?.({ supported_resolutions: resolutions }),
    };
  }

  it('requests bars without waiting for the datafeed to report ready', () => {
    const { datafeed, historyRequests } = createDeferredReadyDatafeed();
    const core = new ChartWidgetCore({ datafeed, symbol: 'BTC', interval: '5' });

    core.initialize();

    expect(historyRequests).toHaveLength(1);
    expect(historyRequests[0]!.symbol).toBe('BTC');
  });

  it('still records supported resolutions when ready lands after the bars', () => {
    const { datafeed, fireReady, historyRequests } = createDeferredReadyDatafeed();
    const core = new ChartWidgetCore({ datafeed, symbol: 'BTC', interval: '5' });

    core.initialize();
    historyRequests[0]!.onResult(makeBars(1_000_000, 5 * 60_000, 10));
    fireReady(['1', '5'] as ResolutionString[]);

    expect(core.getSupportedResolutions()).toEqual(['1', '5']);
  });

  // Resolving immediately makes this overlap likely: a host can call setSymbol
  // in the same tick as initialize(), and the init resolve can land last.
  it('discards an initial resolve that a later symbol change superseded', () => {
    const controlled = createControlledDatafeed();
    const pendingResolves: Array<{ symbol: string; onResolve: (info: LibrarySymbolInfo) => void }> = [];
    const datafeed = {
      ...controlled.datafeed,
      resolveSymbol(symbolName: string, onResolve: (info: LibrarySymbolInfo) => void) {
        pendingResolves.push({ symbol: symbolName, onResolve });
      },
    } as IBasicDataFeed;
    const core = new ChartWidgetCore({ datafeed, symbol: 'BTC', interval: '5' });

    core.initialize();
    core.setSymbol('ETH');
    pendingResolves[1]!.onResolve(makeSymbolInfo('ETH'));
    pendingResolves[0]!.onResolve(makeSymbolInfo('BTC'));

    expect(controlled.historyRequests).toHaveLength(1);
    expect(controlled.historyRequests[0]!.symbol).toBe('ETH');
  });
});

describe('ChartWidgetCore interval changes during a pending resolve', () => {
  it('does not fetch the previous market under the new symbol', () => {
    const controlled = createControlledDatafeed();
    const pendingResolves: Array<{ symbol: string; onResolve: (info: LibrarySymbolInfo) => void }> = [];
    const datafeed = {
      ...controlled.datafeed,
      resolveSymbol(symbolName: string, onResolve: (info: LibrarySymbolInfo) => void) {
        pendingResolves.push({ symbol: symbolName, onResolve });
      },
    } as IBasicDataFeed;
    const core = new ChartWidgetCore({ datafeed, symbol: 'BTC', interval: '5' });

    core.initialize();
    pendingResolves[0]!.onResolve(makeSymbolInfo('BTC'));
    core.setSymbol('ETH');
    core.setInterval('15');

    expect(controlled.historyRequests.map((request) => request.symbol)).toEqual(['BTC']);

    pendingResolves[1]!.onResolve(makeSymbolInfo('ETH'));

    expect(controlled.historyRequests.map((request) => request.symbol)).toEqual(['BTC', 'ETH']);
  });
});

// AGT-127: a failed load used to end only in `loading: false`, which hosts
// could not tell from a finished one, so the previous market's bars stayed up
// under the new symbol. The failure is reported for the market that failed.
describe('ChartWidgetCore failed loads', () => {
  it('reports a failed history load for the market it was requested for', () => {
    const { datafeed, historyRequests } = createControlledDatafeed();
    const onLoadFailed = vi.fn();
    const core = new ChartWidgetCore({ datafeed, symbol: 'BTCUSD', interval: '1', onLoadFailed });

    core.initialize();
    historyRequests[0]!.onResult(makeBars(1_000_000, 60_000, 3));
    core.setSymbol('BTCUSDT');
    historyRequests.at(-1)!.onError('[woo] GET /v1/kline failed with 403 Forbidden');

    expect(onLoadFailed).toHaveBeenCalledTimes(1);
    expect(onLoadFailed).toHaveBeenCalledWith(expect.objectContaining({ symbol: 'BTCUSDT', interval: '1' }));
  });

  it('reports a symbol that fails to resolve', () => {
    const controlled = createControlledDatafeed();
    const datafeed = {
      ...controlled.datafeed,
      resolveSymbol(_symbolName: string, _onResolve: unknown, onError: (reason: string) => void) {
        onError('Unknown symbol');
      },
    } as IBasicDataFeed;
    const onLoadFailed = vi.fn();
    const core = new ChartWidgetCore({ datafeed, symbol: 'BTCUSD', interval: '1', onLoadFailed });

    core.initialize();

    expect(onLoadFailed).toHaveBeenCalledWith(expect.objectContaining({ symbol: 'BTCUSD', interval: '1' }));
  });

  it('does not report a failure that a newer request superseded', () => {
    const { datafeed, historyRequests } = createControlledDatafeed();
    const onLoadFailed = vi.fn();
    const core = new ChartWidgetCore({ datafeed, symbol: 'BTCUSD', interval: '1', onLoadFailed });

    core.initialize();
    core.setSymbol('BTCUSDT');
    historyRequests[0]!.onError('superseded');

    expect(onLoadFailed).not.toHaveBeenCalled();
  });
});

describe('ChartWidgetCore resetData', () => {
  const load = (interval: string) => {
    const controlled = createControlledDatafeed();
    const core = new ChartWidgetCore({ datafeed: controlled.datafeed, symbol: 'BTC', interval });
    core.initialize();
    controlled.historyRequests[0]!.onResult(makeBars(1_000_000, 15 * 60_000, 3));
    return { ...controlled, core };
  };

  it('loads an interval that failed again, without the bars of the one before it', () => {
    const { core, historyRequests, subscriptions } = load('15');
    core.setInterval('5');
    historyRequests.at(-1)!.onError('offline');
    core.resetData();
    expect(core.getBars()).toEqual([]);
    expect(historyRequests).toHaveLength(3);
    expect(historyRequests.at(-1)).toMatchObject({ symbol: 'BTC', resolution: '5' });

    // A retry that fails too leaves live prices on an empty chart, never on the old bars.
    historyRequests.at(-1)!.onError('offline');
    expect(subscriptions.at(-1)?.resolution).toBe('5');
    core.resetData();
    historyRequests.at(-1)!.onResult(makeBars(2_000_000, 5 * 60_000, 4));
    expect(core.getBars()).toHaveLength(4);
    core.dispose();
  });

  it('keeps the bars of the market it reloads, and one live subscription', () => {
    const { core, historyRequests, subscriptions, unsubscribedGuids } = load('15');
    core.resetData();
    expect(core.getBars()).toHaveLength(3);
    expect(unsubscribedGuids).toEqual([subscriptions[0]!.guid]);
    historyRequests.at(-1)!.onError('offline');
    expect(core.getBars()).toHaveLength(3);
    expect(subscriptions).toHaveLength(2);
    core.dispose();
    core.resetData();
    expect(historyRequests).toHaveLength(2);
  });

  it('keeps live prices when the market cannot be resolved, but never adds them to another interval', () => {
    const { core, datafeed, historyRequests, subscriptions } = load('15');
    const resolve = datafeed.resolveSymbol;
    datafeed.resolveSymbol = (_symbol, _onResolve, onError) => onError('market list is not ready');
    core.resetData();
    expect(core.getBars()).toHaveLength(3);
    expect(subscriptions).toHaveLength(2);

    core.setInterval('5');
    historyRequests.at(-1)!.onError('offline');
    core.resetData();
    expect(core.getBars()).toEqual([]);
    expect(subscriptions.at(-1)?.resolution).toBe('5');

    datafeed.resolveSymbol = resolve;
    core.setSymbol('ETH');
    historyRequests.at(-1)!.onError('offline');
    datafeed.resolveSymbol = (_symbol, _onResolve, onError) => onError('market list is not ready');
    core.setSymbol('SOL');
    const before = subscriptions.length;
    core.resetData();
    // The symbol info in hand is still ETH's.
    expect(subscriptions).toHaveLength(before);
    core.dispose();
  });

  it('is a market switch under a new source', () => {
    const { core, datafeed, historyRequests, subscriptions } = load('15');
    core.dispose();
    const source = { current: 'one' };
    datafeed.getSourceIdentity = () => source.current;
    const next = new ChartWidgetCore({ datafeed, symbol: 'BTC', interval: '15' });
    next.initialize();
    historyRequests.at(-1)!.onResult(makeBars(1_000_000, 15 * 60_000, 3));
    source.current = 'two';
    next.resetData();
    expect(next.getBars()).toEqual([]);
    expect(next.getSourceIdentity()).toBe('two');
    historyRequests.at(-1)!.onError('offline');
    subscriptions.at(-1)!.onTick(makeBars(9_000_000, 15 * 60_000, 1)[0]!);
    expect(next.getBars()).toHaveLength(1);
    next.dispose();
  });

  it.each(['its first load', 'a history page', 'its cached bars'])(
    "adds nothing of the old source's to the new one's, though %s was under way",
    (running) => {
      const { datafeed, historyRequests, subscriptions } = createControlledDatafeed();
      const source = { current: 'one' };
      datafeed.getSourceIdentity = () => source.current;
      const { resolveSymbol } = datafeed;
      const held: Array<() => void> = [];
      const holdResolves = () => {
        datafeed.resolveSymbol = (...args) => void held.push(() => resolveSymbol(...args));
      };
      if (running === 'its cached bars') {
        datafeed.getCachedBars = () => (source.current === 'one' ? makeBars(1_000_000, 15 * 60_000, 3) : []);
        holdResolves();
      }
      const core = new ChartWidgetCore({ datafeed, symbol: 'BTC', interval: '15' });
      core.initialize();
      if (running === 'a history page') {
        historyRequests[0]!.onResult(makeBars(1_700_000_000_000, 15 * 60_000, 3));
        core.requestMoreBars('left');
      }
      const old = historyRequests.at(-1);

      source.current = 'two';
      holdResolves();
      core.resetData();
      old?.onResult(makeBars(1_000_000, 15 * 60_000, 3));
      expect(core.getBars()).toEqual([]);

      held.at(-1)!();
      historyRequests.at(-1)!.onError('offline');
      subscriptions.at(-1)!.onTick(makeBars(1_800_000_000_000, 15 * 60_000, 1)[0]!);
      expect(core.getBars().map((bar) => bar.time)).toEqual([1_800_000_000_000]);
      core.dispose();
    },
  );

  it('hands studies the whole history when it cuts their warm-up short', () => {
    const { datafeed, historyRequests } = createControlledDatafeed();
    const setBars = vi.fn();
    const indicatorManager = { setBars, getHistoryRequirementBars: () => 0 } as unknown as IIndicatorManager;
    const core = new ChartWidgetCore({ datafeed, symbol: 'BTC', interval: '15', indicatorManager });
    core.initialize();
    const interval = 15 * 60_000;
    historyRequests[0]!.onResult(makeBars(2_000_000 * interval, interval, 300));
    indicatorManager.getHistoryRequirementBars = () => 2_000;
    core.setIndicatorManager(indicatorManager);
    historyRequests.at(-1)!.onResult(makeBars(1_999_700 * interval, interval, 300));
    expect(core.getBars()).toHaveLength(600);
    core.resetData();
    expect(setBars.mock.lastCall?.[0]).toHaveLength(600);
    core.dispose();
  });

  it("puts no symbol's live prices on an empty chart that has moved on to another", () => {
    const { datafeed, historyRequests, subscriptions } = createControlledDatafeed();
    const core = new ChartWidgetCore({ datafeed, symbol: 'BTC', interval: '15' });
    core.initialize();
    historyRequests[0]!.onError('offline');
    core.resetData();
    datafeed.resolveSymbol = () => {};
    core.setSymbol('ETH');
    historyRequests.at(-1)!.onError('offline');
    expect(subscriptions).toEqual([]);
    core.dispose();
  });

  it('adds no live prices to the bars before an interval picked meanwhile that then fails', () => {
    const { core, datafeed, historyRequests, subscriptions } = load('15');
    const { resolveSymbol } = datafeed;
    let resolved = (): void => {};
    datafeed.resolveSymbol = (...args) => (resolved = () => resolveSymbol(...args));
    core.resetData();
    core.setInterval('5');
    resolved();
    historyRequests.at(-1)!.onError('offline');
    expect(subscriptions).toHaveLength(1);
    expect(core.getBars()).toHaveLength(3);
    core.dispose();
  });

  it.each([['5'], ['5', '15']])(
    'reports no failure for %s picked meanwhile, whose own load is running',
    (...picked) => {
      const onLoadFailed = vi.fn();
      const { datafeed, historyRequests } = createControlledDatafeed();
      const core = new ChartWidgetCore({ datafeed, symbol: 'BTC', interval: '15', onLoadFailed });
      core.initialize();
      historyRequests[0]!.onResult(makeBars(1_000_000, 15 * 60_000, 3));
      let fail = (): void => {};
      datafeed.resolveSymbol = (_symbol, _onResolve, onError) => (fail = () => onError('market list is not ready'));
      core.resetData();
      for (const interval of picked) core.setInterval(interval);
      fail();
      expect(onLoadFailed).not.toHaveBeenCalled();
      historyRequests.at(-1)!.onResult(makeBars(2_000_000, 5 * 60_000, 4));
      expect(core.getBars()).toHaveLength(4);
      core.dispose();
    },
  );

  it('supersedes a load that is still running', () => {
    const controlled = createControlledDatafeed();
    const onLoadFailed = vi.fn();
    const core = new ChartWidgetCore({ datafeed: controlled.datafeed, symbol: 'BTC', interval: '15', onLoadFailed });
    core.initialize();
    let resolved = (): void => {};
    const { resolveSymbol } = controlled.datafeed;
    controlled.datafeed.resolveSymbol = (...args) => (resolved = () => resolveSymbol(...args));
    core.resetData();
    controlled.historyRequests[0]!.onError('the old connection');
    expect(onLoadFailed).not.toHaveBeenCalled();
    resolved();
    controlled.historyRequests.at(-1)!.onResult(makeBars(1_000_000, 15 * 60_000, 3));
    expect(core.getBars()).toHaveLength(3);
    core.dispose();
  });

  it('pages no history for the bars of another interval', () => {
    const { core, historyRequests } = load('15');
    core.setInterval('5');
    historyRequests.at(-1)!.onError('offline');
    const requests = historyRequests.length;
    core.requestMoreBars('left');
    expect(historyRequests).toHaveLength(requests);
    core.dispose();
  });

  it('keeps a live candle that is all the chart has', () => {
    const { datafeed, historyRequests, subscriptions } = createControlledDatafeed();
    const core = new ChartWidgetCore({ datafeed, symbol: 'BTC', interval: '15' });
    core.initialize();
    historyRequests[0]!.onError('offline');
    core.resetData();
    historyRequests.at(-1)!.onError('offline');
    subscriptions.at(-1)!.onTick(makeBars(9_000_000, 15 * 60_000, 1)[0]!);
    core.resetData();
    expect(core.getBars()).toHaveLength(1);
    core.dispose();
  });
});

// resolveSymbol blocks on the exchange's market list, which candles do not
// need — so a datafeed that already holds history paints it straight away.
describe('ChartWidgetCore cached first paint', () => {
  function createCachingDatafeed(cachedBars: DatafeedBar[]) {
    const controlled = createControlledDatafeed();
    const pendingResolves: Array<{ symbol: string; onResolve: (info: LibrarySymbolInfo) => void }> = [];

    return {
      ...controlled,
      pendingResolves,
      datafeed: {
        ...controlled.datafeed,
        getCachedBars: () => cachedBars,
        resolveSymbol(symbolName: string, onResolve: (info: LibrarySymbolInfo) => void) {
          pendingResolves.push({ symbol: symbolName, onResolve });
        },
      } as IBasicDataFeed,
    };
  }

  const intervalMs = 5 * 60_000;
  const cached = makeBars(1_000_000, intervalMs, 10);

  // The cache is keyed on symbol and resolution; asking with the wrong ones
  // returns another market's history, or nothing at all.
  it('asks the datafeed for the market and window it is about to request', () => {
    const controlled = createControlledDatafeed();
    const asked: Array<{
      symbol: string;
      resolution: string;
      countBack: PeriodParams['countBack'];
      from: number;
      to: number;
    }> = [];
    const datafeed = {
      ...controlled.datafeed,
      getCachedBars: (symbol: string, resolution: ResolutionString, periodParams: PeriodParams) => {
        asked.push({
          symbol,
          resolution,
          countBack: periodParams.countBack,
          from: periodParams.from,
          to: periodParams.to,
        });
        return [];
      },
    } as IBasicDataFeed;
    const core = new ChartWidgetCore({ datafeed, symbol: 'BTC', interval: '5' });

    core.initialize();

    expect(asked).toHaveLength(1);
    expect(asked[0]!.symbol).toBe('BTC');
    expect(asked[0]!.resolution).toBe('5');
    expect(asked[0]!.countBack).toBe(controlled.historyRequests[0]!.periodParams.countBack);
    expect(asked[0]!.to - asked[0]!.from).toBe(
      controlled.historyRequests[0]!.periodParams.to - controlled.historyRequests[0]!.periodParams.from,
    );
  });

  it('paints cached bars before the symbol has resolved', () => {
    const emitted: number[] = [];
    const { datafeed } = createCachingDatafeed(cached);
    const core = new ChartWidgetCore({
      datafeed,
      symbol: 'BTC',
      interval: '5',
      onBarsChanged: (bars) => emitted.push(bars.length),
    });

    core.initialize();

    expect(emitted).toEqual([10]);
    expect(core.getBars()).toHaveLength(10);
  });

  // The cached set is one request behind, so the chart must keep showing its
  // loading treatment until the live response lands.
  it('stays loading through the cached paint', () => {
    const loadingStates: boolean[] = [];
    const { datafeed } = createCachingDatafeed(cached);
    const core = new ChartWidgetCore({
      datafeed,
      symbol: 'BTC',
      interval: '5',
      onLoadingChanged: (loading) => loadingStates.push(loading),
    });

    core.initialize();

    expect(loadingStates).not.toContain(false);
  });

  it('replaces the cached bars with the live response', () => {
    const { datafeed, historyRequests, pendingResolves } = createCachingDatafeed(cached);
    const core = new ChartWidgetCore({ datafeed, symbol: 'BTC', interval: '5' });

    core.initialize();
    pendingResolves[0]!.onResolve(makeSymbolInfo('BTC'));
    historyRequests[0]!.onResult(makeBars(1_000_000, intervalMs, 300));

    expect(core.getBars()).toHaveLength(300);
  });

  it('does nothing when the datafeed holds no cached bars', () => {
    const emitted: number[] = [];
    const { datafeed } = createCachingDatafeed([]);
    const core = new ChartWidgetCore({
      datafeed,
      symbol: 'BTC',
      interval: '5',
      onBarsChanged: (bars) => emitted.push(bars.length),
    });

    core.initialize();

    expect(emitted).toEqual([]);
  });

  it('works with a datafeed that does not implement the extension', () => {
    const { datafeed, historyRequests } = createControlledDatafeed();
    const core = new ChartWidgetCore({ datafeed, symbol: 'BTC', interval: '5' });

    expect(() => core.initialize()).not.toThrow();
    expect(historyRequests).toHaveLength(1);
  });
});

describe('ChartWidgetCore live gap backfill', () => {
  const intervalMs = 60_000;
  const start = 1_699_999_980_000; // minute-aligned

  function loadOneMinuteChart() {
    vi.useFakeTimers();
    vi.setSystemTime(start + 10 * intervalMs);
    const feed = createControlledDatafeed();
    const emitted: Array<{ length: number; source: string }> = [];
    const indicatorBars: number[] = [];
    const core = new ChartWidgetCore({
      datafeed: feed.datafeed,
      symbol: 'BTC',
      interval: '1',
      onBarsChanged: (bars, context) => emitted.push({ length: bars.length, source: context.source }),
      indicatorManager: {
        setBars: (bars) => indicatorBars.push(bars.length),
        updateBar: () => {},
        getPlots: () => [],
      },
    });
    core.initialize();
    feed.historyRequests[0]!.onResult(makeBars(start, intervalMs, 10));
    return { ...feed, core, emitted, indicatorBars };
  }

  it('fetches the bars a resumed stream skipped and merges them under the live bar', () => {
    const { core, historyRequests, subscriptions, indicatorBars } = loadOneMinuteChart();
    const lastLoaded = start + 9 * intervalMs;
    // Backgrounded for 15 minutes: the next tick belongs to a bar 15 slots later.
    vi.setSystemTime(start + 24 * intervalMs + 5_000);
    const liveTime = start + 24 * intervalMs;
    subscriptions[0]!.onTick({ time: liveTime, open: 500, high: 510, low: 490, close: 505, volume: 1 });

    expect(historyRequests).toHaveLength(2);
    const backfill = historyRequests[1]!;
    expect(backfill.periodParams.firstDataRequest).toBe(false);
    expect(backfill.periodParams.from).toBe(Math.floor(lastLoaded / 1000));
    expect(backfill.periodParams.to).toBeGreaterThanOrEqual(Math.floor(liveTime / 1000));

    // The venue answers through the live slot with an older copy of it.
    const fetched = makeBars(lastLoaded, intervalMs, 16).map((bar) =>
      bar.time === liveTime ? { ...bar, close: 1 } : bar,
    );
    backfill.onResult(fetched);

    const bars = core.getBars();
    expect(bars).toHaveLength(25);
    for (let i = 1; i < bars.length; i++) expect(bars[i]!.time - bars[i - 1]!.time).toBe(intervalMs);
    // The pre-gap bar takes its final values from history; the live bar keeps its own.
    expect(bars[9]).toMatchObject({ time: lastLoaded, close: fetched[0]!.close });
    expect(bars.at(-1)).toMatchObject({ time: liveTime, close: 505 });
    expect(indicatorBars.at(-1)).toBe(25);
  });

  it('keeps ticks that arrive during the backfill', () => {
    const { core, historyRequests, subscriptions } = loadOneMinuteChart();
    const liveTime = start + 20 * intervalMs;
    vi.setSystemTime(liveTime + 1_000);
    subscriptions[0]!.onTick({ time: liveTime, open: 1, high: 1, low: 1, close: 1, volume: 1 });
    const nextLive = liveTime + intervalMs;
    vi.setSystemTime(nextLive + 1_000);
    subscriptions[0]!.onTick({ time: nextLive, open: 2, high: 2, low: 2, close: 2, volume: 1 });

    historyRequests[1]!.onResult(makeBars(start + 9 * intervalMs, intervalMs, 13));

    const bars = core.getBars();
    // The bar that was live when the request went out closed on the stream; the
    // venue's mid-bar copy of it must not replace it.
    expect(bars.at(-2)).toMatchObject({ time: liveTime, close: 1 });
    expect(bars.at(-1)).toMatchObject({ time: nextLive, close: 2 });
    expect(bars).toHaveLength(22);
  });

  it('refetches the closed bar when the stream was silent across a rollover', () => {
    const { historyRequests, subscriptions } = loadOneMinuteChart();
    const lastLoaded = start + 9 * intervalMs;
    vi.setSystemTime(lastLoaded + 5_000);
    subscriptions[0]!.onTick({ time: lastLoaded, open: 1, high: 1, low: 1, close: 1, volume: 1 });
    // Suspended for 50s, resumed inside the very next bar: no slot was skipped.
    vi.setSystemTime(lastLoaded + intervalMs + 55_000);
    subscriptions[0]!.onTick({ time: lastLoaded + intervalMs, open: 2, high: 2, low: 2, close: 2, volume: 1 });

    expect(historyRequests).toHaveLength(2);
    expect(historyRequests[1]!.periodParams.from).toBe(Math.floor(lastLoaded / 1000));
  });

  it('does not fetch on an ordinary rollover', () => {
    const { historyRequests, subscriptions } = loadOneMinuteChart();
    const lastLoaded = start + 9 * intervalMs;
    vi.setSystemTime(lastLoaded + 50_000);
    subscriptions[0]!.onTick({ time: lastLoaded, open: 1, high: 1, low: 1, close: 1, volume: 1 });
    vi.setSystemTime(lastLoaded + intervalMs + 1_000);
    subscriptions[0]!.onTick({ time: lastLoaded + intervalMs, open: 2, high: 2, low: 2, close: 2, volume: 1 });

    expect(historyRequests).toHaveLength(1);
  });

  it('does not fetch when a monthly bar rolls over out of a 31-day month', () => {
    vi.useFakeTimers();
    const jan = Date.UTC(2026, 0, 1);
    const feb = Date.UTC(2026, 1, 1);
    vi.setSystemTime(jan + 10 * 86_400_000);
    const { datafeed, historyRequests, subscriptions } = createControlledDatafeed();
    const core = new ChartWidgetCore({ datafeed, symbol: 'BTC', interval: '1M' });
    core.initialize();
    historyRequests[0]!.onResult([{ time: jan, open: 1, high: 1, low: 1, close: 1, volume: 1 }]);
    vi.setSystemTime(feb + 1_000);
    subscriptions[0]!.onTick({ time: feb, open: 2, high: 2, low: 2, close: 2, volume: 1 });

    expect(historyRequests).toHaveLength(1);
  });

  it('coalesces a second gap into one follow-up request', () => {
    const { historyRequests, subscriptions } = loadOneMinuteChart();
    vi.setSystemTime(start + 20 * intervalMs);
    subscriptions[0]!.onTick({ time: start + 20 * intervalMs, open: 1, high: 1, low: 1, close: 1, volume: 1 });
    vi.setSystemTime(start + 30 * intervalMs);
    subscriptions[0]!.onTick({ time: start + 30 * intervalMs, open: 1, high: 1, low: 1, close: 1, volume: 1 });
    expect(historyRequests).toHaveLength(2);

    historyRequests[1]!.onResult([]);
    expect(historyRequests).toHaveLength(3);
    expect(historyRequests[2]!.periodParams.from).toBe(Math.floor((start + 9 * intervalMs) / 1000));
  });

  it('retries a refused backfill with backoff until it lands', () => {
    const { core, historyRequests, subscriptions } = loadOneMinuteChart();
    const liveTime = start + 20 * intervalMs;
    vi.setSystemTime(liveTime + 1_000);
    subscriptions[0]!.onTick({ time: liveTime, open: 1, high: 1, low: 1, close: 1, volume: 1 });

    historyRequests[1]!.onError('proxy token refused');
    expect(historyRequests).toHaveLength(2);
    vi.advanceTimersByTime(5_000);
    expect(historyRequests).toHaveLength(3);
    historyRequests[2]!.onError('proxy token refused');
    vi.advanceTimersByTime(9_999);
    expect(historyRequests).toHaveLength(3);
    vi.advanceTimersByTime(1);
    expect(historyRequests).toHaveLength(4);
    expect(historyRequests[3]!.periodParams.from).toBe(Math.floor((start + 9 * intervalMs) / 1000));

    historyRequests[3]!.onResult(makeBars(start + 9 * intervalMs, intervalMs, 12));
    expect(core.getBars()).toHaveLength(21);
  });

  it('gives up after a bounded number of attempts and cancels on dispose', () => {
    const { core, historyRequests, subscriptions } = loadOneMinuteChart();
    vi.setSystemTime(start + 20 * intervalMs);
    subscriptions[0]!.onTick({ time: start + 20 * intervalMs, open: 1, high: 1, low: 1, close: 1, volume: 1 });
    for (let i = 0; i < 6; i++) {
      historyRequests.at(-1)!.onError('down');
      vi.advanceTimersByTime(60_000);
    }
    expect(historyRequests).toHaveLength(7);

    vi.setSystemTime(start + 40 * intervalMs);
    subscriptions[0]!.onTick({ time: start + 40 * intervalMs, open: 1, high: 1, low: 1, close: 1, volume: 1 });
    expect(historyRequests).toHaveLength(8);
    historyRequests.at(-1)!.onError('down');
    core.dispose();
    vi.advanceTimersByTime(60_000);
    expect(historyRequests).toHaveLength(8);
  });

  it('drops a backfill that an interval change superseded', () => {
    const { core, historyRequests, subscriptions } = loadOneMinuteChart();
    vi.setSystemTime(start + 20 * intervalMs);
    subscriptions[0]!.onTick({ time: start + 20 * intervalMs, open: 1, high: 1, low: 1, close: 1, volume: 1 });
    core.setInterval('5');
    const stale = historyRequests[1]!;
    historyRequests[2]!.onResult(makeBars(start, 5 * intervalMs, 4));

    stale.onResult(makeBars(start + 9 * intervalMs, intervalMs, 12));

    expect(core.getBars()).toHaveLength(4);
  });
});
