import type { SkiaTealchartHandle } from '../SkiaTealchart';
import type { DatafeedBar, IBasicDataFeed, LibrarySymbolInfo, Viewport } from '../types';
import type { ChartCursor } from '../interaction/ownCursor';
import type { ChartViewChange } from '../viewport/chartView';
import type { NativeChartFrame } from './render/nativeChartFrame';

import React from 'react';

import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SkiaTealchart } from '../SkiaTealchart';
import { getChartStore, updateChartSetting } from '../state/chartState';
import {
  beginNativeChartAxisPinchGestureState,
  beginNativePriceScaleGestureState,
  beginNativeTimeScaleGestureState,
  updateNativeChartAxisPinchGestureState,
  updateNativePriceScaleGestureState,
  updateNativeTimeScaleGestureState,
} from './interaction/nativeViewportGestureState';
import { getNativeSharedViewport } from './interaction/nativeViewportSync';

type RuntimeInput = Parameters<typeof import('./interaction/useNativeViewportRuntime').useNativeViewportRuntime>[0];
type Runtime = ReturnType<typeof import('./interaction/useNativeViewportRuntime').useNativeViewportRuntime>;

type InteractionRuntime = ReturnType<
  typeof import('./interaction/useNativeSkiaInteractionRuntime').useNativeSkiaInteractionRuntime
>;

type GestureInput = Parameters<
  typeof import('./interaction/useNativeChartGestureRuntime').useNativeChartGestureRuntime
>[0];

const captured = vi.hoisted(() => ({
  gestures: null as unknown,
  interaction: null as unknown,
  input: null as unknown,
  runtime: null as unknown,
  reactions: new Set<() => void>(),
}));

vi.mock('./interaction/useNativeViewportRuntime', async (original) => {
  const actual = await original<typeof import('./interaction/useNativeViewportRuntime')>();
  return {
    ...actual,
    useNativeViewportRuntime: (input: RuntimeInput) => {
      captured.input = input;
      captured.runtime = actual.useNativeViewportRuntime(input);
      return captured.runtime;
    },
  };
});
vi.mock('./interaction/useNativeSkiaInteractionRuntime', async (original) => {
  const actual = await original<typeof import('./interaction/useNativeSkiaInteractionRuntime')>();
  return {
    ...actual,
    useNativeSkiaInteractionRuntime: (input: Parameters<typeof actual.useNativeSkiaInteractionRuntime>[0]) => {
      captured.interaction = actual.useNativeSkiaInteractionRuntime(input);
      return captured.interaction;
    },
  };
});
vi.mock('./interaction/useNativeChartGestureRuntime', async (original) => {
  const actual = await original<typeof import('./interaction/useNativeChartGestureRuntime')>();
  return {
    ...actual,
    useNativeChartGestureRuntime: (input: GestureInput) => {
      captured.gestures = input;
      return actual.useNativeChartGestureRuntime(input);
    },
  };
});
vi.mock('./render/NativeChartCanvasLayers', () => ({ NativeChartCanvas: () => null }));
vi.mock('react-native-reanimated', async (original) => ({
  ...(await original<typeof import('react-native-reanimated')>()),
  useSharedValue: (value: unknown) => React.useRef({ value }).current,
  useAnimatedReaction: (prepare: () => unknown, react: (next: unknown, previous: null) => void) => {
    const run = () => react(prepare(), null);
    const latest = React.useRef(run);
    latest.current = run;
    React.useEffect(() => {
      const reaction = () => latest.current();
      captured.reactions.add(reaction);
      return () => void captured.reactions.delete(reaction);
    }, []);
  },
}));
vi.mock('react-native', async (original) => ({
  ...(await original<typeof import('react-native')>()),
  AppState: { addEventListener: () => ({ remove() {} }) },
}));
vi.mock('@shopify/react-native-skia', async (original) => {
  const runtime = await original<typeof import('@shopify/react-native-skia')>();
  return { ...runtime, useCanvasRef: () => React.useRef(null), RoundedRect: runtime.Rect };
});
vi.mock('./TealscriptWebViewWorkerHost', () => ({
  useTealscriptWebViewWorkerBridge: () => ({ createWorker: undefined, hostElement: null }),
}));

afterEach(() => {
  cleanup();
  captured.reactions.clear();
  vi.useRealTimers();
});

const MINUTE = 60_000;
const START = 1_700_000_040_000;
const MARKET = { interval: '1', symbol: 'BTCUSDT' };
const at = (from: number, to: number) => ({ startTime: START + from * MINUTE, endTime: START + to * MINUTE });

function feed(): IBasicDataFeed {
  const bars: DatafeedBar[] = Array.from({ length: 300 }, (_, index) => ({
    time: START + index * MINUTE,
    open: 1_000 + index,
    high: 1_010 + index,
    low: 990 + index,
    close: 1_001 + index,
    volume: 1,
  }));
  return {
    onReady: (callback) => callback({ supported_resolutions: ['1', '5'] }),
    searchSymbols: (_query, _exchange, _type, callback) => callback([]),
    resolveSymbol: (name, callback) =>
      callback({
        name,
        full_name: name,
        description: name,
        type: 'crypto',
        session: '24x7',
        exchange: 'Fixture',
        pricescale: 10,
        minmov: 1,
        supported_resolutions: ['1', '5'],
      } as LibrarySymbolInfo),
    getBars: (_info, resolution, period, onResult) =>
      onResult(
        period.firstDataRequest ? bars.filter((bar) => bar.time % (Number(resolution) * MINUTE) === 0) : [],
        { noData: !period.firstDataRequest },
      ),
    subscribeBars() {},
    unsubscribeBars() {},
  };
}

async function openNativeChart(chartKey: string, props: Partial<React.ComponentProps<typeof SkiaTealchart>> = {}) {
  const ref = React.createRef<SkiaTealchartHandle>();
  render(
    <SkiaTealchart
      ref={ref}
      chartKey={chartKey}
      symbol="BTCUSDT"
      interval="1"
      width={400}
      height={420}
      hideLegend
      showTopBar={false}
      datafeed={feed()}
      {...props}
    />,
  );
  const chart = ref.current!.activeChart();
  await waitFor(() => expect(chart.getView()).not.toBeNull());
  const changes: ChartViewChange[] = [];
  act(() => chart.viewChanged().subscribe(null, (change) => changes.push(change)));
  return {
    changes,
    chart,
    handle: () => ref.current!,
    input: () => captured.input as RuntimeInput,
    runtime: () => captured.runtime as Runtime,
    react: () => act(() => captured.reactions.forEach((reaction) => reaction())),
  };
}

function moveShared(input: RuntimeInput, view: Viewport): void {
  input.sharedViewport.startTime.value = view.startTime;
  input.sharedViewport.endTime.value = view.endTime;
  input.sharedViewport.priceMin.value = view.priceMin;
  input.sharedViewport.priceMax.value = view.priceMax;
}

describe('the chart view on native', () => {
  it('sets the view as the program, without marking the layout edited', async () => {
    const save_load_adapter = {
      saveChart: vi.fn(async () => 'id'),
      getChartContent: vi.fn(async () => ''),
      getAllCharts: async () => [],
      removeChart: async () => undefined,
    };
    const { changes, chart, runtime } = await openNativeChart('native-view-set', {
      auto_save_delay: 1_000,
      save_load_adapter,
    });
    const store = getChartStore('native-view-set');
    // A new chart with a store owes its first layout a save.
    await waitFor(() => expect(store.isDirty.get()).toBe(true));
    act(() => store.isDirty.set(false));
    const view = { ...at(100, 160), priceMin: 900, priceMax: 1_400 };

    act(() => {
      expect(chart.setView(view)).toBe(true);
    });

    expect(chart.getView()).toEqual(view);
    expect(changes).toEqual([
      { market: { interval: '1', symbol: 'BTCUSDT' }, origin: 'program', view, visible: chart.getVisibleView() },
    ]);
    expect(store.isDirty.get()).toBe(false);
    expect(store.settings.get().autoScale).toBe(true);

    act(() => runtime().commitPanViewport({ ...view, ...at(90, 150) }));
    expect(changes.at(-1)).toMatchObject({ origin: 'user', view: { ...view, ...at(90, 150) } });
    expect(store.isDirty.get()).toBe(true);
  });

  it('reports a drag while the finger is down, then its release once and last', async () => {
    const { changes, chart, input, react, runtime } = await openNativeChart('native-view-drag');
    const base = { priceMin: 900, priceMax: 1_400 };
    vi.useFakeTimers();
    input().panActive.value = true;
    moveShared(input(), { ...at(100, 160), ...base });
    react();
    moveShared(input(), { ...at(95, 155), ...base });
    react();
    moveShared(input(), { ...at(90, 150), ...base });
    react();
    expect(chart.getView()).toEqual({ ...at(90, 150), ...base });
    expect(chart.setView(at(1, 2))).toBe(false);
    expect(changes).toMatchObject([{ origin: 'user', view: { ...at(100, 160), ...base } }]);

    input().panActive.value = false;
    act(() => runtime().commitPanViewport({ ...at(80, 140), ...base }));
    act(() => void vi.advanceTimersByTime(500));
    expect(changes.map(({ view }) => view.startTime)).toEqual([at(100, 0).startTime, at(80, 0).startTime]);
    expect(changes.every(({ origin }) => origin === 'user')).toBe(true);
  });

  it('does nothing during a drag that nobody listens to', async () => {
    const { chart, input, react } = await openNativeChart('native-view-silent');
    act(() => chart.viewChanged().unsubscribeAll(null));
    const emit = vi.spyOn(chart, 'emitViewChanged');
    input().panActive.value = true;
    moveShared(input(), { ...at(100, 160), priceMin: 900, priceMax: 1_400 });
    react();
    expect(emit).not.toHaveBeenCalled();
  });

  it('lands a view set in the same call as a timeframe change on the new timeframe', async () => {
    const { chart, input } = await openNativeChart('native-view-switch');
    const view = { ...at(100, 200), priceMin: 950, priceMax: 1_300 };
    act(() => {
      chart.setResolution('5');
      expect(chart.setView(view)).toBe(true);
    });
    await waitFor(() => expect(input().loadedBarsInterval).toBe('5'));
    await waitFor(() => expect(chart.getView()!.endTime).toBeCloseTo(view.endTime, 1));
    expect(chart.getView()!.startTime).toBeCloseTo(view.startTime, 1);
    expect(chart.getView()).toMatchObject({ priceMin: 950, priceMax: 1_300 });
  });

  it.each([
    ['an order', (state: InteractionRuntime) => state.orderDragState.active],
    ['a TP/SL', (state: InteractionRuntime) => state.bracketDragActive],
  ])('refuses while %s line is held', async (_name, flag) => {
    const { chart } = await openNativeChart('native-view-held');
    const before = chart.getView();
    const held = flag(captured.interaction as InteractionRuntime);
    held.value = true;
    expect(chart.setView(at(100, 160))).toBe(false);
    expect(chart.getView()).toEqual(before);
    held.value = false;
    act(() => {
      expect(chart.setView(at(100, 160))).toBe(true);
    });
  });

  describe('follow mode', () => {
    const VIEW = { ...at(100, 160), priceMin: 900, priceMax: 1_400 };

    async function follow(chartKey: string) {
      const opened = await openNativeChart(chartKey);
      const ended: string[] = [];
      act(() => opened.chart.viewFollowEnded().subscribe(null, (origin) => ended.push(origin)));
      vi.useFakeTimers();
      vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 16));
      vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
      const run = (ms: number) => {
        for (let elapsed = 0; elapsed < ms; elapsed += 16) act(() => void vi.advanceTimersByTime(16));
      };
      return { ...opened, ended, run };
    }
    afterEach(() => vi.unstubAllGlobals());

    it('shows the whole range left of the price axis, and holds the price until it stops', async () => {
      const { chart, ended, input, run } = await follow('native-follow');
      act(() => void chart.followView(VIEW, MARKET));
      run(2_000);
      expect(chart.getVisibleView()!.startTime).toBe(VIEW.startTime);
      expect(chart.getVisibleView()!.endTime).toBeCloseTo(VIEW.endTime, 2);
      expect(chart.getView()).toMatchObject({ priceMin: 900, priceMax: 1_400 });
      expect(chart.getView()!.endTime).toBeGreaterThan(VIEW.endTime);
      expect(input().priceAutoScale.active.value).toBe(false);
      expect(input().sharedViewport.startTime.value).toBe(VIEW.startTime);

      act(() => chart.stopFollowingView());
      expect(ended).toEqual(['program']);
      expect(input().priceAutoScale.active.value).toBe(true);
      expect(chart.getView()!.priceMax).toBeLessThan(1_300);
    });

    it('moves the shared viewport every frame and commits to React only now and then', async () => {
      const { chart, input, run, runtime } = await follow('native-follow-frames');
      act(() => void chart.followView(VIEW, MARKET));
      run(1_000);
      const commits = new Set<unknown>();
      const positions = new Set<number>();
      for (let update = 1; update <= 30; update += 1) {
        act(() => void chart.followView({ ...VIEW, ...at(100 - update, 160 - update) }, MARKET));
        for (let frame = 0; frame < 4; frame += 1) {
          run(16);
          commits.add(runtime().viewport);
          positions.add(input().sharedViewport.startTime.value);
        }
      }
      expect(positions.size).toBeGreaterThan(100);
      expect(commits.size).toBeLessThan(6);
      run(1_000);
      expect(runtime().viewport.startTime).toBe(at(70, 0).startTime);
    });

    it('ignores a view that cannot be drawn, and goes on to the last good one', async () => {
      const { chart, ended, input, run } = await follow('native-follow-invalid');
      act(() => void chart.followView(VIEW, MARKET));
      for (const bad of [
        { startTime: -1e308, endTime: 1e308 },
        { startTime: 0, endTime: 1e300 },
        { startTime: 8.64e15 - MINUTE, endTime: 8.64e15 },
        { ...at(1, 60), priceMin: 0, priceMax: 1e16 },
      ]) {
        act(() => {
          expect(chart.followView(bad, MARKET)).toBe(false);
        });
        run(32);
        expect(Number.isFinite(input().sharedViewport.endTime.value)).toBe(true);
      }
      run(2_000);
      expect(ended).toEqual([]);
      expect(chart.getVisibleView()!.startTime).toBe(VIEW.startTime);
    });

    it('ends on the finger, which keeps the chart from where it took it', async () => {
      const { chart, ended, input, react, run, runtime } = await follow('native-follow-pan');
      act(() => void chart.followView(VIEW, MARKET));
      run(100);
      input().panActive.value = true;
      const held = { ...chart.getView()! };
      run(100);
      expect(chart.getView()).toEqual(held);
      expect(ended).toEqual([]);

      moveShared(input(), { ...held, startTime: held.startTime - MINUTE, endTime: held.endTime - MINUTE });
      react();
      expect(ended).toEqual(['user']);
      input().panActive.value = false;
      const released = { ...held, startTime: held.startTime - 2 * MINUTE, endTime: held.endTime - 2 * MINUTE };
      act(() => runtime().commitPanViewport(released));
      run(1_000);
      expect(chart.getView()).toEqual(released);
    });

    it('keeps the place a quick flick left it, ending on its release alone', async () => {
      const { chart, ended, run, runtime } = await follow('native-follow-flick');
      act(() => void chart.followView(VIEW, MARKET));
      run(1_000);
      act(() => runtime().commitPanViewport({ ...VIEW, ...at(40, 100) }));
      run(1_000);
      expect(ended).toEqual(['user']);
      expect(chart.getView()).toMatchObject(at(40, 100));
      expect(runtime().viewport).toMatchObject(at(40, 100));
    });

    it('requests no further frame once the chart unmounts, and says it ended', async () => {
      const { chart, ended, run } = await follow('native-follow-unmount');
      act(() => void chart.followView(VIEW, MARKET));
      run(48);
      const request = vi.spyOn(globalThis, 'requestAnimationFrame');
      cleanup();
      expect(ended).toEqual(['program']);
      expect(chart.isFollowingView()).toBe(false);
      act(() => void vi.advanceTimersByTime(2_000));
      expect(request).not.toHaveBeenCalled();
      expect(chart.followView(VIEW, MARKET)).toBe(false);
    });

    it.each([
      [
        'a pinch',
        ({ chartAxisPinchGestureState: state }: InteractionRuntime, frame: NativeChartFrame) => {
          beginNativeChartAxisPinchGestureState(state, 150, 100, 100, 0, frame);
          updateNativeChartAxisPinchGestureState(state, 150, 100, 160, 0, frame);
        },
        false,
      ],
      [
        'a price scale drag',
        ({ priceScaleGestureState: state }: InteractionRuntime, frame: NativeChartFrame) => {
          beginNativePriceScaleGestureState(state, 100, frame.mainPane.top, frame.mainPane.height);
          (captured.runtime as Runtime).beginNativeViewportInteraction();
          updateNativePriceScaleGestureState(state, 40);
        },
        true,
      ],
      [
        'a time scale drag',
        ({ timeScaleGestureState: state }: InteractionRuntime) => {
          beginNativeTimeScaleGestureState(state);
          updateNativeTimeScaleGestureState(state, 60);
        },
        false,
      ],
    ])('hands over to %s and keeps what it makes of the view', async (name, gesture, scalesPrice) => {
      const { chart, ended, input, react, run, runtime } = await follow(`native-follow-${name}`);
      act(() => void chart.followView(VIEW, MARKET));
      run(1_000);
      const followed = chart.getView();
      act(() => gesture(captured.interaction as InteractionRuntime, input().frame!));
      react();
      expect(ended).toEqual(['user']);
      const { panActive, pinchActive, priceScaleActive, sharedViewport, timeScaleActive } = input();
      const released = getNativeSharedViewport(sharedViewport);
      expect(released).not.toEqual(followed);
      for (const flag of [panActive, pinchActive, priceScaleActive, timeScaleActive]) flag.value = false;
      act(() => runtime().commitPanViewport(released));
      run(1_000);
      expect(chart.getView()).toEqual(released);
      expect(input().priceAutoScale.active.value).toBe(!scalesPrice);
    });

    it('hands over to a reset, which stays where it put the chart', async () => {
      const { chart, ended, input, run, runtime } = await follow('native-follow-reset');
      act(() => void chart.followView(VIEW, MARKET));
      run(1_000);
      act(() => runtime().resetNativeViewport());
      const reset = chart.getView();
      expect(ended).toEqual(['user']);
      run(1_000);
      expect(chart.getView()).toEqual(reset);
      expect(input().priceAutoScale.active.value).toBe(true);
    });

    it('goes on when a layout brings another auto scale setting, and ends up on that one', async () => {
      const chartKey = 'native-follow-layout';
      const { chart, ended, input, run } = await follow(chartKey);
      act(() => void chart.followView(VIEW, MARKET));
      run(1_000);
      const { settings } = getChartStore(chartKey);
      // How `applyNativeLayoutSettings` writes them.
      act(() => settings.set({ ...settings.get(), autoScale: false }));
      run(1_000);
      expect(ended).toEqual([]);
      expect(chart.getView()).toMatchObject({ priceMin: 900, priceMax: 1_400 });
      act(() => chart.stopFollowingView());
      expect(input().priceAutoScale.active.value).toBe(false);
      expect(chart.getView()).toMatchObject({ priceMin: 900, priceMax: 1_400 });
    });

    it('applies nothing without a market it can read', async () => {
      const { chart, run } = await follow('native-follow-no-market');
      const before = chart.getView();
      for (const market of [undefined, null, {}, { ...MARKET, interval: '' }, { ...MARKET, interval: 1 }]) {
        expect(chart.followView(VIEW, market as never)).toBe(false);
      }
      run(500);
      expect(chart.getView()).toEqual(before);
    });

    it.each([false, true])('ends when auto scale is switched to %s, and does what it says', async (on) => {
      const chartKey = `native-follow-auto-${on}`;
      getChartStore(chartKey).settings.setKey('autoScale', !on);
      const { chart, ended, input, run } = await follow(chartKey);
      act(() => void chart.followView(VIEW, MARKET));
      run(1_000);
      // What a host's own switch calls.
      act(() => updateChartSetting(chartKey, 'autoScale', on));
      run(100);
      expect(ended).toEqual(['user']);
      expect(input().priceAutoScale.active.value).toBe(on);
      if (on) expect(chart.getView()!.priceMax).toBeLessThan(1_300);
      else expect(chart.getView()).toMatchObject({ priceMin: 900, priceMax: 1_400 });
    });

    it('lands on the new timeframe when the leader switches', async () => {
      const { chart, ended, input, run } = await follow('native-follow-switch');
      act(() => void chart.followView(VIEW, MARKET));
      run(500);
      const next = { ...at(150, 250), priceMin: 1_000, priceMax: 1_300 };
      const old = { interval: '1', symbol: 'BTCUSDT' };
      act(() => {
        chart.setResolution('5');
        expect(chart.followView(VIEW, old)).toBe(false);
        expect(chart.followView(next, { ...old, interval: '5' })).toBe(true);
      });
      expect(ended).toEqual(['market']);
      run(2_000);
      expect(input().loadedBarsInterval).toBe('5');
      expect(chart.getVisibleView()!.startTime).toBeCloseTo(next.startTime, 1);
      expect(chart.getVisibleView()!.endTime).toBeCloseTo(next.endTime, 1);
      expect(chart.getView()).toMatchObject({ priceMin: 1_000, priceMax: 1_300 });
    });
  });

  it.each([
    ['now', undefined],
    ['on a timeframe that is still to load', '5'],
  ])('refuses a view that cannot be drawn, %s', async (_name, resolution) => {
    const { changes, chart } = await openNativeChart(`native-view-invalid-${resolution}`);
    act(() => {
      if (resolution) chart.setResolution(resolution);
      for (const target of [
        { startTime: -1e308, endTime: 1e308 },
        { startTime: 0, endTime: 1e300 },
        { ...at(1, 5), priceMin: 0, priceMax: 1e16 },
      ]) {
        expect(chart.setView(target)).toBe(false);
      }
    });
    const view = chart.getView()!;
    expect(Object.values(view).every(Number.isFinite)).toBe(true);
    expect(view.endTime).toBeGreaterThan(view.startTime);
    expect(changes.every((change) => Number.isFinite(change.view.endTime))).toBe(true);
  });

  it('reports the crosshair as the own cursor, its last place included, and says when it goes', async () => {
    const { chart, input, react } = await openNativeChart('native-own-cursor');
    const { crosshair } = captured.interaction as InteractionRuntime;
    crosshair.visible.value = true;
    crosshair.x.value = 100;
    crosshair.y.value = 100;
    const cursors: ChartCursor[] = [];
    react();
    vi.useFakeTimers();
    act(() => chart.ownCursorChanged().subscribe(null, (cursor) => cursors.push(cursor)));
    for (const x of [100, 120, 140]) {
      crosshair.x.value = x;
      react();
    }
    act(() => void vi.advanceTimersByTime(200));

    const { startTime, endTime } = input().sharedViewport;
    const range = endTime.value - startTime.value;
    expect(cursors.map(({ state }) => state)).toEqual(['moved', 'moved']);
    expect((cursors[1] as { time: number }).time).toBeCloseTo(
      startTime.value + ((140 - input().frame!.contentLeft) / input().frame!.contentWidth) * range,
      0,
    );

    crosshair.visible.value = false;
    react();
    react();
    act(() => void vi.advanceTimersByTime(200));
    expect(cursors.slice(2)).toEqual([{ state: 'left' }]);
  });

  it('takes a finger that draws for the own cursor, and leaves it where it was lifted', async () => {
    const { chart, handle, input, react } = await openNativeChart('native-drawing-cursor');
    const gestures = () => captured.gestures as GestureInput;
    const cursors: ChartCursor[] = [];
    vi.useFakeTimers();
    act(() => chart.ownCursorChanged().subscribe(null, (cursor) => cursors.push(cursor)));
    /** The hidden crosshair reports after every frame, and must not take the cursor away. */
    const expectAt = (x: number, y: number) => {
      react();
      act(() => void vi.advanceTimersByTime(100));
      const { startTime, endTime, priceMin, priceMax } = input().sharedViewport;
      const { contentLeft, contentWidth, mainPane } = input().frame!;
      const cursor = cursors.at(-1) as Extract<ChartCursor, { state: 'moved' }>;
      expect(cursor.state).toBe('moved');
      const share = (x - contentLeft) / contentWidth;
      expect(cursor.time).toBeCloseTo(startTime.value + share * (endTime.value - startTime.value), 0);
      const depth = (y - mainPane.top) / mainPane.height;
      expect(cursor.price).toBeCloseTo(priceMax.value - depth * (priceMax.value - priceMin.value), 3);
    };

    act(() => gestures().onDrawingTap(100, 100));
    react();
    expect(cursors).toEqual([]);

    act(() => void handle().setUserDrawingState({ ...handle().getUserDrawingState(), activeTool: 'trendLine' }));
    for (const [x, y] of [
      [100, 100],
      [200, 160],
    ]) {
      act(() => gestures().onDrawingTap(x, y));
      expectAt(x, y);
    }
    expect(handle().getUserDrawingState().drawings).toHaveLength(1);

    const { drawings } = handle().getUserDrawingState();
    act(() => gestures().onDrawingEditDragBegin(150, 130));
    for (const [x, y] of [
      [160, 140],
      [190, 170],
    ]) {
      act(() => gestures().onDrawingEditDragMove(x, y));
      expectAt(x, y);
    }
    act(() => gestures().onDrawingEditDragEnd());
    expectAt(190, 170);
    expect(handle().getUserDrawingState().drawings).not.toEqual(drawings);
    expect(cursors.every(({ state }) => state === 'moved')).toBe(true);

    // A crosshair that shows and goes takes over from there.
    const { crosshair } = captured.interaction as InteractionRuntime;
    crosshair.visible.value = true;
    crosshair.x.value = 120;
    crosshair.y.value = 90;
    expectAt(120, 90);
    crosshair.visible.value = false;
    react();
    expect(cursors.at(-1)).toEqual({ state: 'left' });
  });
});
