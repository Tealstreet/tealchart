import type { BracketScaleConfig } from '../../interaction/bracketScale';
import type { TealchartApi } from '../../TealchartApi';
import type { PositionLineRenderData } from '../../types';
import type { NativeOemsLineRuntimeInput } from './useNativeOemsLineRuntime';

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { transformNativeWorklet } from '../../test/transformNativeWorklet';
import { createNativeChartFrameFromPanes } from '../render/nativeChartFrame';
import { resolveNativeBracketScalePill } from '../render/NativeBracketScaleLayer';
import {
  createNativeBracketScaleDismissTapGesture,
  createNativeBracketScaleDragGesture,
  resolveNativeBracketScaleGrabbers,
} from './nativeBracketScale';
import { createNativeBracketDragGesture } from './nativeOemsDragGestures';
import { useNativeOemsLineRuntime } from './useNativeOemsLineRuntime';

const source = vi.hoisted(() => ({ positions: [] as PositionLineRenderData[] }));
vi.mock('../../TealchartApi', () => ({
  getTealchartApiLineRenderSnapshot: () => ({ orderLines: [], positionLines: source.positions, executionLines: [] }),
}));
// One shared value for the hook's lifetime, as on a device; the suite's mock makes a new one per render.
vi.mock('react-native-reanimated', async (importOriginal) => {
  const { useRef } = await import('react');
  return {
    ...(await importOriginal<typeof import('react-native-reanimated')>()),
    useSharedValue: <T,>(value: T) => useRef({ value }).current,
  };
});

afterEach(cleanup);

const CONFIG: BracketScaleConfig = { size: 1, lotSize: 0.01, tickSize: 0.5, minSize: 0.01 };
const shared = <T,>(value: T) => ({ value });
// Price 0-200 over 200 px, so price = 200 - y.
const frame = createNativeChartFrameFromPanes({
  dimensions: { width: 460, height: 240, margins: { top: 0, right: 60, bottom: 40, left: 0 } },
  panes: [{ id: 'main', type: 'main', top: 0, height: 200, yMin: 0, yMax: 200 }],
});
const sharedViewport = { startTime: shared(0), endTime: shared(100), priceMin: shared(0), priceMax: shared(200) };
const CHIP = { x: 200, y: 100 };

type Handlers = Record<string, (...args: any[]) => void>;
const handlers = (gesture: unknown) => (gesture as { handlers: Handlers }).handlers;

function fixture({ config = CONFIG, chipX = CHIP.x }: { config?: BracketScaleConfig | null; chipX?: number } = {}) {
  const chip = { ...CHIP, x: chipX };
  const onBracketScale = vi.fn<(request: unknown) => unknown>(() => true);
  const onTPMoveEnd = vi.fn(() => true);
  const position = {
    id: 'position-1',
    price: 100,
    partialEnabled: true,
    bracketScale: config,
    brackets: {},
    lineColor: '#fff',
    positionData: { entryPrice: 100, notional: 100, isLong: true },
    callbacks: { onTPMoveEnd, onSLMoveEnd: vi.fn(), onBracketScale },
  } as unknown as PositionLineRenderData;
  source.positions = [position];
  const state = {
    active: shared(false),
    activeObjectId: shared(''),
    activeObjectType: shared(''),
    activeBracketType: shared(''),
    activePrice: shared(100),
    activeEntryPrice: shared(100),
    activeDragStartX: shared(0),
    activeDragStartY: shared(0),
    activeDragCurrentY: shared(0),
    activeDragCurrentX: shared(0),
    activePositionNotional: shared(0),
    activePositionIsLong: shared(true),
    activePartialPercent: shared(100),
    activePartialEnabled: shared(false),
    activeScaleStep: shared(55),
    activeScaleButton: shared(null),
    activeColor: shared(''),
    activeLineColor: shared('#0f0'),
    startPrice: shared(100),
    pricePerPixel: shared(1),
    touchSequence: shared(0),
    touchStartedAt: shared(0),
  };
  const market = { price: 100 as number | null };
  const input = {
    chartApi: {} as TealchartApi,
    forceUpdate: vi.fn(),
    liveTail: { latestPrice: (symbol: string) => (symbol === 'BTCUSD' ? market.price : null), tail: shared(null) },
    pricePrecision: 0.5,
    symbol: 'BTCUSD',
    orderDragState: { active: shared(false), activeObjectId: shared('') },
    bracketDragInteractionState: state,
  } as unknown as NativeOemsLineRuntimeInput;
  const hook = renderHook((props: NativeOemsLineRuntimeInput) => useNativeOemsLineRuntime(props), {
    initialProps: input,
  });
  const zone = {
    objectType: 'position',
    objectId: 'position-1',
    actionType: 'tp',
    price: 100,
    entryPrice: 100,
    partialEnabled: true,
    ...(config ? { bracketScaleText: 'Scale' } : null),
    positionNotional: 100,
    positionIsLong: true,
    color: '#0f0',
    lineColor: '#0f0',
    x1: chipX - 20,
    x2: chipX + 20,
  };
  /** Drags the TP chip by (dx, dy) and lets go. */
  const dragChip = (dx: number, dy: number) => {
    const drag = handlers(
      createNativeBracketDragGesture({
        beginBracketMove: hook.result.current.beginBracketMove,
        commitBracketMove: hook.result.current.commitBracketMove,
        holdBracketScale: hook.result.current.holdBracketScale,
        clearNativeBracketDrag: hook.result.current.clearNativeBracketDrag,
        bracketDragInteractionState: state,
        frame,
        sharedViewport,
        tradeLabelHeight: 24,
        tradeLineRows: shared([]),
        tradeLineActionZones: shared([zone]),
      } as never),
    );
    act(() => {
      drag.onTouchesDown({ changedTouches: [chip], allTouches: [chip] }, { fail: vi.fn() });
      drag.onBegin(chip);
      drag.onUpdate({ translationX: dx, translationY: dy });
      drag.onEnd({ translationX: dx, translationY: dy }, true);
      drag.onFinalize({}, true);
    });
  };
  const scale = () => hook.result.current.bracketScale;
  const scaleGesture = () =>
    handlers(
      createNativeBracketScaleDragGesture({
        held: scale().held,
        state: scale().state,
        frame,
        sharedViewport,
        beginBracketScale: scale().begin,
        commitBracketScale: scale().commit,
      } as never),
    );
  const grabberPoint = (count: number) => {
    const held = scale().held!;
    const { centerX } = resolveNativeBracketScaleGrabbers(frame, held.anchorX).find((g) => g.count === count)!;
    return { x: centerX, y: 200 - held.firstPrice };
  };
  /** Drags a grabber by (0, dy) and lets go. */
  const dragGrabber = (count: number, dy: number, { x = 0, success = true } = {}) => {
    const gesture = scaleGesture();
    const from = grabberPoint(count);
    const move = { x: from.x + x, y: from.y + dy, translationX: x, translationY: dy };
    const fail = vi.fn();
    act(() => {
      gesture.onTouchesDown({ changedTouches: [from], allTouches: [from] }, { fail });
      gesture.onUpdate(move);
      gesture.onEnd(move, success);
      gesture.onFinalize({}, success);
    });
    return fail;
  };
  const tap = (point: { x: number; y: number }) => {
    const dismiss = handlers(
      createNativeBracketScaleDismissTapGesture({
        held: scale().held,
        frame,
        sharedViewport,
        cancelBracketScale: scale().cancel,
      } as never),
    );
    act(() => dismiss.onEnd(point, true));
  };
  const update = (next: Partial<PositionLineRenderData>) => {
    source.positions = [{ ...source.positions[0], ...next }];
    hook.rerender(input);
  };
  return { ...hook, input, market, state, scale, scaleGesture, dragChip, dragGrabber, grabberPoint, tap, update, onBracketScale, onTPMoveEnd };
}

describe('native scaled exit', () => {
  it('holds a line on release over Scale and sends nothing', async () => {
    const f = fixture();
    f.dragChip(55, -40);
    expect(f.scale().held).toMatchObject({ side: 'tp', firstPrice: 140, anchorX: 255, config: CONFIG });
    expect(f.scale().view?.positionData).toEqual({ entryPrice: 100, notional: 100, isLong: true });
    expect(f.onBracketScale).not.toHaveBeenCalled();
    expect(f.onTPMoveEnd).not.toHaveBeenCalled();
    await act(() => new Promise((done) => setTimeout(done, 40)));
    expect(f.state.activeObjectId.value).toBe('');
  });

  // UI thread: drag the TP, lift, drag it again onto Scale, lift. Only then does JS get the first release.
  it.each(['held', 'position closed'])('tells that the first of two TP drags was not sent when the second ends on Scale: %s', (end) => {
    const f = fixture();
    const failures: unknown[] = [];
    const input = { ...f.input, onOemsActionFailed: (failure: unknown) => void failures.push(failure) };
    f.rerender(input);
    const state = Object.assign(f.state, { activeTouchSequence: shared(1) });
    const gesture = (sequence: number) => ({ sequence, startedAt: Date.now() });
    const release = (of: ReturnType<typeof gesture>) => {
      state.touchSequence.value = of.sequence;
      state.touchStartedAt.value = of.startedAt;
      state.activeTouchSequence.value = of.sequence;
      state.activeObjectId.value = 'position-1';
      state.activeObjectType.value = 'position';
      state.activeBracketType.value = 'tp';
    };
    const [one, two] = [gesture(1), gesture(2)];
    release(one);
    act(() => f.result.current.beginBracketMove('position', 'position-1', 'tp', one));
    release(two);
    act(() => f.result.current.commitBracketMove('position', 'position-1', 'tp', 120, 100, one));
    expect(failures).toEqual([]);
    act(() => f.result.current.beginBracketMove('position', 'position-1', 'tp', two));
    if (end === 'position closed') {
      source.positions = [];
      f.rerender(input);
    }
    act(() => f.result.current.holdBracketScale('position-1', 'tp', 140, 255, two));
    expect(f.onTPMoveEnd).not.toHaveBeenCalled();
    expect(f.scale().held === null).toBe(end === 'position closed');
    expect(failures).toMatchObject([{ objectId: 'position-1', kind: 'positionTpMove', reason: 'refused' }]);
  });

  it('holds nothing on a release over Scale above the price scale', () => {
    const f = fixture();
    f.dragChip(55, -110);
    expect(f.scale().held).toBeNull();
    expect(f.state.activeObjectId.value).toBe('');
    expect(f.onTPMoveEnd).not.toHaveBeenCalled();
  });

  it('leaves the percentages to the left as they were', () => {
    const f = fixture();
    f.dragChip(-55, -40);
    expect(f.scale().held).toBeNull();
    expect(f.onTPMoveEnd).toHaveBeenCalledExactlyOnceWith(140, 75);
  });

  it('beside the price axis, a drifting drag stays a TP and Scale is still reachable', () => {
    const f = fixture({ chipX: 390 });
    f.dragChip(9, -60);
    expect(f.scale().held).toBeNull();
    expect(f.onTPMoveEnd).toHaveBeenCalledExactlyOnceWith(160, 100);
    const g = fixture({ chipX: 390 });
    g.dragChip(30, -60);
    expect(g.onTPMoveEnd).not.toHaveBeenCalled();
    expect(g.scale().held).toMatchObject({ firstPrice: 160 });
  });

  it('offers nothing without the host', () => {
    const f = fixture({ config: null });
    f.dragChip(55, -40);
    expect(f.scale().held).toBeNull();
    expect(f.onTPMoveEnd).toHaveBeenCalledExactlyOnceWith(140, 100);
  });

  it.each([1, 2, 5, 10])('sends the request of grabber %i once, with both release prices', (count) => {
    const f = fixture();
    f.dragChip(55, -20);
    f.dragGrabber(count, -50);
    expect(f.onBracketScale).toHaveBeenCalledExactlyOnceWith({ side: 'tp', count, firstPrice: 120, secondPrice: 170 });
    expect(f.scale().held).toBeNull();
  });

  it('keeps the line for a press, a cancelled drag, and releases off the plot', () => {
    const f = fixture();
    f.dragChip(55, -20);
    f.dragGrabber(2, 0);
    f.dragGrabber(2, -50, { success: false });
    f.dragGrabber(2, -190);
    f.dragGrabber(2, -50, { x: 300 });
    expect(f.onBracketScale).not.toHaveBeenCalled();
    expect(f.scale().held).not.toBeNull();
    expect(f.scale().state.drag.value).toBeNull();
  });

  it('owns the touch on an unavailable grabber but sends nothing', () => {
    const f = fixture({ config: { ...CONFIG, minSize: 0.15 } });
    f.dragChip(55, -20);
    expect(f.dragGrabber(10, -50)).not.toHaveBeenCalled();
    expect(f.onBracketScale).not.toHaveBeenCalled();
    expect(f.scale().held).not.toBeNull();
  });

  it('gives every other touch back to the chart', () => {
    const f = fixture();
    f.dragChip(55, -20);
    const fail = vi.fn();
    const point = { x: 20, y: 180 };
    f.scaleGesture().onTouchesDown({ changedTouches: [point], allTouches: [point] }, { fail });
    expect(fail).toHaveBeenCalledOnce();
  });

  it('a tap elsewhere clears it, a tap on a grabber does not', () => {
    const f = fixture();
    f.dragChip(55, -20);
    f.tap(f.grabberPoint(5));
    expect(f.scale().held).not.toBeNull();
    f.tap({ x: 20, y: 180 });
    expect(f.scale().held).toBeNull();
    expect(f.onBracketScale).not.toHaveBeenCalled();
  });

  type Fixture = ReturnType<typeof fixture>;
  const endings: Array<[string, (f: Fixture) => void]> = [
    ['the position closing', (f) => { source.positions = []; f.rerender(f.input); }],
    ['the position flipping', (f) => f.update({ positionData: { entryPrice: 100, notional: 100, isLong: false } })],
    ['the host withdrawing it', (f) => f.update({ bracketScale: null })],
    ['a symbol change', (f) => f.rerender({ ...f.input, symbol: 'ETHUSD' })],
    ['partials turning off', (f) => f.update({ partialEnabled: false })],
  ];
  it.each(endings)('%s clears it, and a release already on its way sends nothing', (_name, end) => {
    const f = fixture();
    f.dragChip(55, -20);
    const { held, begin, commit } = f.scale();
    const gesture = { sequence: 1, startedAt: Date.now() };
    act(() => begin(held!.id, gesture));
    act(() => end(f));
    expect(f.scale().held).toBeNull();
    act(() => commit(held!.id, 2, 170, gesture));
    expect(f.onBracketScale).not.toHaveBeenCalled();
    // It does not come back with the position.
    source.positions = [{ ...source.positions[0], ...{ partialEnabled: true, bracketScale: CONFIG } }];
    f.rerender(f.input);
    expect(f.scale().held).toBeNull();
  });

  // The drag detached with the line, so its finalize never comes, and a leftover grab refuses every axis pinch.
  it.each([...endings, ['a dismissal', (f) => f.scale().cancel()] as (typeof endings)[number]])(
    '%s lets go of a grabber still under the finger',
    (_name, end) => {
      const f = fixture();
      f.dragChip(55, -20);
      const { state } = f.scale();
      const from = f.grabberPoint(5);
      const gesture = f.scaleGesture();
      act(() => {
        gesture.onTouchesDown({ changedTouches: [from], allTouches: [from] }, { fail: vi.fn() });
        gesture.onUpdate({ x: from.x, y: from.y - 50, translationX: 0, translationY: -50 });
      });
      expect(state.grab.value).toMatchObject({ count: 5 });
      expect(state.drag.value).toMatchObject({ price: 170 });
      act(() => end(f));
      expect(f.scale().held).toBeNull();
      expect(state.grab.value).toBeNull();
      expect(state.drag.value).toBeNull();
    },
  );

  it('judges the ladder on the position at release', () => {
    const f = fixture();
    f.dragChip(55, -20);
    const { held, begin, commit } = f.scale();
    const gesture = { sequence: 1, startedAt: Date.now() };
    act(() => begin(held!.id, gesture));
    act(() => f.update({ bracketScale: { ...CONFIG, size: 0.05 } }));
    act(() => commit(held!.id, 10, 170, gesture));
    expect(f.onBracketScale).not.toHaveBeenCalled();
    expect(f.scale().held).not.toBeNull();
  });

  it('judges the market at release, and only a known one', () => {
    const f = fixture();
    f.dragChip(55, -20);
    f.market.price = 120;
    f.dragGrabber(5, -50);
    expect(f.onBracketScale).not.toHaveBeenCalled();
    expect(f.scale().held).not.toBeNull();
    f.market.price = null;
    f.dragGrabber(5, -50);
    expect(f.onBracketScale).toHaveBeenCalledOnce();
  });

  it('gives the canvas the live price and the market it belongs to', () => {
    const f = fixture();
    f.dragChip(55, -20);
    expect(f.scale().view).toMatchObject({ symbol: 'BTCUSD', tail: f.input.liveTail.tail });
  });

  it('refuses a release first delivered after its touch expired, and one after unmount', () => {
    const f = fixture();
    f.dragChip(55, -20);
    const { held, begin, commit } = f.scale();
    const stale = { sequence: 1, startedAt: Date.now() - 61_000 };
    act(() => begin(held!.id, stale));
    act(() => commit(held!.id, 2, 170, stale));
    const fresh = { sequence: 2, startedAt: Date.now() };
    act(() => begin(held!.id, fresh));
    f.unmount();
    commit(held!.id, 2, 170, fresh);
    expect(f.onBracketScale).not.toHaveBeenCalled();
  });

  it('is replaced by another TP/SL drag', () => {
    const f = fixture();
    f.dragChip(55, -20);
    const first = f.scale().held!.id;
    f.dragChip(55, -60);
    expect(f.scale().held).toMatchObject({ firstPrice: 160 });
    expect(f.scale().held!.id).not.toBe(first);
  });

  it('keeps the summary off the thumb', () => {
    const base = { boundsLeft: 0, boundsRight: 400, lineY: 100, paneTop: 0, paneBottom: 200, rowCenterX: 200, width: 120 };
    const above = resolveNativeBracketScalePill({ ...base, drag: { x: 200, y: 150 } });
    expect(above.y + 22).toBeLessThanOrEqual(150 - 44);
    const beside = resolveNativeBracketScalePill({ ...base, drag: { x: 200, y: 30 } });
    expect(beside.x + 120).toBeLessThanOrEqual(200 - 30);
  });
});

describe('scaled exit worklets', () => {
  // The Worklets plugin captures a worklet's callees where it is declared: one declared below is undefined on the UI thread.
  it.each(['../../interaction/bracketScale.ts', '../../rendering/bracketScalePreview.ts', './nativeBracketScale.ts'])(
    '%s captures every worklet it calls',
    (path) => {
      const file = resolve(__dirname, path);
      const exports: Record<string, unknown> = {};
      const anything: unknown = new Proxy(() => anything, { get: (_target, key) => (key === '__initData' ? undefined : key === Symbol.toPrimitive ? () => 1 : anything) });
      new Function('require', 'exports', transformNativeWorklet(readFileSync(file, 'utf8'), file))(() => anything, exports);
      const worklets = Object.entries(exports).filter(
        ([, value]) => typeof value === 'function' && '__initData' in value && value.__initData,
      ) as Array<[string, { __closure?: Record<string, unknown> }]>;
      expect(worklets.length).toBeGreaterThan(0);
      for (const [name, worklet] of worklets) {
        for (const captured of Object.values(worklet.__closure ?? {})) expect(captured, name).toBeDefined();
      }
    },
  );
});
