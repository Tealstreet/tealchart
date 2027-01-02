import type { TealchartApi } from '../../TealchartApi';
import type { OrderLineRenderData } from '../../types';
import type { NativeOemsLineRuntimeInput } from './useNativeOemsLineRuntime';

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createNativeChartFrameFromPanes } from '../render/nativeChartFrame';
import { createNativeBracketDragGesture } from './nativeOemsDragGestures';
import { useNativeOemsLineRuntime } from './useNativeOemsLineRuntime';

const source = vi.hoisted(() => ({ orders: [] as OrderLineRenderData[] }));
vi.mock('../../TealchartApi', () => ({
  getTealchartApiLineRenderSnapshot: () => ({ orderLines: source.orders, positionLines: [], executionLines: [] }),
}));

afterEach(cleanup);

function fixture() {
  const onTPMoveEnd = vi.fn();
  source.orders = [
    {
      id: 'order-1',
      price: 100,
      cancellable: true,
      bracketsEditable: true,
      brackets: { takeProfit: 110 },
      callbacks: { onMove: vi.fn(), onTPMoveEnd },
    } as OrderLineRenderData,
  ];
  const value = <T,>(initial: T) => ({ value: initial });
  const state = {
    active: value(false),
    activeObjectId: value(''),
    activeObjectType: value(''),
    activeBracketType: value(''),
    activePrice: value(110),
    activeEntryPrice: value(100),
    activeDragStartX: value(0),
    activeDragStartY: value(0),
    activeDragCurrentY: value(0),
    activeDragCurrentX: value(0),
    activePositionNotional: value(0),
    activePositionIsLong: value(true),
    activePartialPercent: value(100),
    activePartialEnabled: value(false),
    activeScaleStep: value(55),
    activeColor: value(''),
    activeLineColor: value(''),
    startPrice: value(110),
    pricePerPixel: value(1),
    touchSequence: value(0),
    touchStartedAt: value(0),
    activeTouchSequence: value(0),
  };
  const input = {
    chartApi: {} as TealchartApi,
    forceUpdate: vi.fn(),
    liveTail: { latestPrice: () => null, tail: { value: null } as NativeOemsLineRuntimeInput['liveTail']['tail'] },
    pricePrecision: 0.1,
    orderDragState: {
      active: { value: false },
      activeObjectId: { value: '' },
    } as unknown as NativeOemsLineRuntimeInput['orderDragState'],
    bracketDragInteractionState: state as unknown as NativeOemsLineRuntimeInput['bracketDragInteractionState'],
  };
  const hook = renderHook((props: NativeOemsLineRuntimeInput) => useNativeOemsLineRuntime(props), {
    initialProps: input,
  });
  const touch = (sequence: number, startedAt = Date.now()) => {
    state.touchSequence.value = sequence;
    state.touchStartedAt.value = startedAt;
    state.activeTouchSequence.value = sequence;
    state.activeObjectId.value = 'order-1';
    state.activeObjectType.value = 'order';
    state.active.value = true;
    return { sequence, startedAt };
  };
  const lift = () => {
    state.active.value = false;
  };
  return { ...hook, input, state, touch, lift, onTPMoveEnd };
}

describe('two quick TP and SL moves', () => {
  const both = () => {
    const f = fixture();
    const onSLMoveEnd = vi.fn();
    const failures: unknown[] = [];
    source.orders = [
      {
        ...source.orders[0],
        brackets: { takeProfit: 110, stopLoss: 90 },
        callbacks: { ...source.orders[0].callbacks, onSLMoveEnd },
      } as OrderLineRenderData,
    ];
    const input = { ...f.input, onOemsActionFailed: (failure: unknown) => void failures.push(failure) };
    f.rerender(input);
    return { ...f, input, onSLMoveEnd, failures };
  };

  it('tells the host when the SL moves before the TP of the same order is answered', () => {
    const f = both();
    f.onTPMoveEnd.mockReturnValue(new Promise(() => undefined));
    for (const [sequence, type, price] of [[1, 'tp', 112], [2, 'sl', 88]] as const) {
      const gesture = f.touch(sequence);
      act(() => f.result.current.beginBracketMove('order', 'order-1', type, gesture));
      f.lift();
      act(() => f.result.current.commitBracketMove('order', 'order-1', type, price, undefined, gesture));
    }
    expect(f.onTPMoveEnd).toHaveBeenCalledExactlyOnceWith(112, undefined);
    expect(f.onSLMoveEnd).not.toHaveBeenCalled();
    expect(f.failures).toMatchObject([{ objectId: 'order-1', kind: 'orderSlMove', reason: 'refused' }]);
  });

  it('sends the first move when the next finger lands before its release is delivered', () => {
    const f = both();
    const first = f.touch(1);
    act(() => f.result.current.beginBracketMove('order', 'order-1', 'tp', first));
    f.lift();
    const second = f.touch(2);
    act(() => f.result.current.commitBracketMove('order', 'order-1', 'tp', 112, undefined, first));
    expect(f.onTPMoveEnd).toHaveBeenCalledExactlyOnceWith(112, undefined);
    // The state is the second touch's, still down.
    expect([f.state.active.value, f.state.activeObjectId.value]).toEqual([true, 'order-1']);
    act(() => f.result.current.beginBracketMove('order', 'order-1', 'sl', second));
    f.lift();
    act(() => f.result.current.commitBracketMove('order', 'order-1', 'sl', 88, undefined, second));
    expect(f.onSLMoveEnd).toHaveBeenCalledExactlyOnceWith(88, undefined);
  });

  it.each(['refused', 'replaced', 'answered no'])('takes the preview down when the move is %s, also after a tap elsewhere', async (how) => {
    const f = both();
    let answer: (moved: boolean) => void = () => undefined;
    f.onSLMoveEnd.mockReturnValue(new Promise<boolean>((resolve) => (answer = resolve)));
    if (how === 'refused') {
      f.onTPMoveEnd.mockReturnValue(new Promise(() => undefined));
      const first = f.touch(1);
      act(() => f.result.current.beginBracketMove('order', 'order-1', 'tp', first));
      f.lift();
      act(() => f.result.current.commitBracketMove('order', 'order-1', 'tp', 112, undefined, first));
    }
    const gesture = f.touch(2);
    f.state.activeBracketType.value = 'sl';
    act(() => f.result.current.beginBracketMove('order', 'order-1', 'sl', gesture));
    if (how === 'replaced') {
      source.orders = [{ ...source.orders[0], callbacks: { onSLMoveEnd: vi.fn() } } as unknown as OrderLineRenderData];
      f.rerender(f.input);
    }
    f.lift();
    f.state.touchSequence.value = 3;
    act(() => f.result.current.commitBracketMove('order', 'order-1', 'sl', 88, undefined, gesture));
    if (how === 'answered no') {
      expect(f.onSLMoveEnd).toHaveBeenCalledExactlyOnceWith(88, undefined);
      await act(async () => answer(false));
      f.rerender(f.input);
      await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 40))));
    } else expect(f.failures).toMatchObject([{ kind: 'orderSlMove', reason: 'refused' }]);
    expect(f.state.activeObjectId.value).toBe('');
  });

  it('sends the TP when JS gets its whole drag only after the next finger has landed', () => {
    const f = both();
    const one = f.touch(1);
    f.lift();
    f.touch(2);
    act(() => f.result.current.beginBracketMove('order', 'order-1', 'tp', one));
    act(() => f.result.current.commitBracketMove('order', 'order-1', 'tp', 112, undefined, one));
    expect(f.onTPMoveEnd).toHaveBeenCalledExactlyOnceWith(112, undefined);
  });

  it('keeps a second drag of the same TP whose release waits while the first is refused', async () => {
    const f = both();
    const one = f.touch(1);
    f.state.activeBracketType.value = 'tp';
    act(() => f.result.current.beginBracketMove('order', 'order-1', 'tp', one));
    const onTPMoveEnd = vi.fn();
    source.orders = [{ ...source.orders[0], callbacks: { onTPMoveEnd } } as unknown as OrderLineRenderData];
    f.rerender(f.input);
    f.lift();
    const two = f.touch(2);
    f.lift();
    act(() => f.result.current.commitBracketMove('order', 'order-1', 'tp', 112, undefined, one));
    f.rerender(f.input);
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 40))));
    act(() => f.result.current.beginBracketMove('order', 'order-1', 'tp', two));
    act(() => f.result.current.commitBracketMove('order', 'order-1', 'tp', 115, undefined, two));
    expect(f.onTPMoveEnd).not.toHaveBeenCalled();
    expect(f.failures).toEqual([]);
    expect(onTPMoveEnd).toHaveBeenCalledExactlyOnceWith(115, undefined);
  });

  // A line that is gone closes its drag at once, in sight: nativeBracketDragSnapshotRetire.test.tsx.
  it('tells the host when the line is replaced under the finger', () => {
    const f = both();
    const gesture = f.touch(1);
    act(() => f.result.current.beginBracketMove('order', 'order-1', 'tp', gesture));
    source.orders = [{ ...source.orders[0], callbacks: { onTPMoveEnd: vi.fn() } } as unknown as OrderLineRenderData];
    f.rerender(f.input);
    f.lift();
    act(() => f.result.current.commitBracketMove('order', 'order-1', 'tp', 112, undefined, gesture));
    expect(f.onTPMoveEnd).not.toHaveBeenCalled();
    expect(f.failures).toMatchObject([{ kind: 'orderTpMove', reason: 'refused' }]);
  });
});

describe('a TP or SL move that is not sent is always told', () => {
  const watched = () => {
    const f = fixture();
    const failures: unknown[] = [];
    f.rerender({ ...f.input, onOemsActionFailed: (failure: unknown) => void failures.push(failure) } as never);
    return { ...f, failures };
  };
  const replaceOrder = () => void (source.orders = [{ ...source.orders[0], id: 'order-2' } as OrderLineRenderData]);

  it.each([false, true])('when the order has a new ID before JS gets the start (preview already gone: %s)', (gone) => {
    const f = watched();
    const gesture = f.touch(1);
    f.lift();
    replaceOrder();
    f.rerender({ ...f.input, onOemsActionFailed: (failure: unknown) => void f.failures.push(failure) } as never);
    if (gone) f.state.activeObjectId.value = '';
    act(() => f.result.current.beginBracketMove('order', 'order-1', 'tp', gesture));
    act(() => f.result.current.commitBracketMove('order', 'order-1', 'tp', 112, undefined, gesture));
    act(() => f.result.current.commitBracketMove('order', 'order-1', 'tp', 112, undefined, gesture));
    expect(f.onTPMoveEnd).not.toHaveBeenCalled();
    expect(f.failures).toMatchObject([{ objectId: 'order-1', kind: 'orderTpMove', reason: 'refused' }]);
  });

  it('once for two drags of a line that is already gone', () => {
    const f = watched();
    const one = f.touch(1);
    f.lift();
    const two = f.touch(2);
    f.lift();
    f.state.activeBracketType.value = 'tp';
    replaceOrder();
    f.rerender({ ...f.input, onOemsActionFailed: (failure: unknown) => void f.failures.push(failure) } as never);
    for (const [gesture, price] of [[one, 112], [two, 115]] as const) {
      act(() => f.result.current.beginBracketMove('order', 'order-1', 'tp', gesture));
      act(() => f.result.current.commitBracketMove('order', 'order-1', 'tp', price, undefined, gesture));
    }
    expect(f.onTPMoveEnd).not.toHaveBeenCalled();
    expect(f.failures).toMatchObject([{ objectId: 'order-1', kind: 'orderTpMove', reason: 'refused' }]);
  });
});

describe('native bracket move hook admission', () => {
  it('commits a leased TP drag once and accepts the next touch', () => {
    const f = fixture();
    const first = f.touch(1);
    act(() => f.result.current.beginBracketMove('order', 'order-1', 'tp', first));
    f.lift();
    act(() => f.result.current.commitBracketMove('order', 'order-1', 'tp', 112, undefined, first));
    act(() => f.result.current.commitBracketMove('order', 'order-1', 'tp', 113, undefined, first));
    expect(f.onTPMoveEnd).toHaveBeenCalledExactlyOnceWith(112, undefined);
    const second = f.touch(2);
    act(() => f.result.current.beginBracketMove('order', 'order-1', 'tp', second));
    f.lift();
    act(() => f.result.current.commitBracketMove('order', 'order-1', 'tp', 115, undefined, second));
    expect(f.onTPMoveEnd.mock.calls).toEqual([
      [112, undefined],
      [115, undefined],
    ]);
  });

  it('keeps a released edit admissible when a later band touch is refused', () => {
    const f = fixture();
    const first = f.touch(1);
    act(() => f.result.current.beginBracketMove('order', 'order-1', 'tp', first));
    f.lift();
    const frame = createNativeChartFrameFromPanes({
      dimensions: { width: 220, height: 200, margins: { top: 0, right: 50, bottom: 40, left: 20 } },
      panes: [{ id: 'main', type: 'main', top: 0, height: 160, yMin: 90, yMax: 120 }],
    });
    const shared = <T,>(value: T) => ({ value });
    const gesture = createNativeBracketDragGesture({
      beginBracketMove: f.result.current.beginBracketMove,
      commitBracketMove: f.result.current.commitBracketMove,
      clearNativeBracketDrag: vi.fn(),
      bracketDragInteractionState: f.state,
      frame,
      sharedViewport: { startTime: shared(0), endTime: shared(100), priceMin: shared(90), priceMax: shared(120) },
      tradeLabelHeight: 18,
      tradeLabelLayout: shared({
        axisTags: [],
        staticPriceScale: { top: 0, height: 160, priceMin: 90, priceMax: 120 },
      }),
      tradeLineRows: shared([]),
      tradeLineActionZones: shared([
        {
          objectType: 'order',
          objectId: 'order-1',
          actionType: 'tp',
          price: 110,
          dragPrice: 110,
          lineDrag: true,
          x1: 20,
          x2: 170,
        },
      ]),
    } as never) as any;
    const fail = vi.fn();
    const point = { x: 60, y: 160 / 3 };
    gesture.handlers.onTouchesDown({ changedTouches: [point], allTouches: [point] }, { fail });
    expect(fail).toHaveBeenCalledOnce();
    expect(f.state.touchSequence.value).toBe(first.sequence);
    act(() => f.result.current.commitBracketMove('order', 'order-1', 'tp', 112, undefined, first));
    expect(f.onTPMoveEnd).toHaveBeenCalledExactlyOnceWith(112, undefined);
  });

  it('refuses a commit that no admitted touch began', () => {
    const f = fixture();
    const gesture = f.touch(1);
    f.lift();
    act(() => f.result.current.commitBracketMove('order', 'order-1', 'tp', 112, undefined, gesture));
    expect(f.onTPMoveEnd).not.toHaveBeenCalled();
    expect(f.state.activeObjectId.value).toBe('');
  });

  it('refuses a commit while the finger is still down', () => {
    const f = fixture();
    const gesture = f.touch(1);
    act(() => f.result.current.beginBracketMove('order', 'order-1', 'tp', gesture));
    act(() => f.result.current.commitBracketMove('order', 'order-1', 'tp', 112, undefined, gesture));
    expect(f.onTPMoveEnd).not.toHaveBeenCalled();
  });

  it('refuses to redirect an admitted touch to replacement callbacks', () => {
    const f = fixture();
    const gesture = f.touch(1);
    act(() => f.result.current.beginBracketMove('order', 'order-1', 'tp', gesture));
    const replacement = vi.fn();
    source.orders = [{ ...source.orders[0], callbacks: { onMove: vi.fn(), onTPMoveEnd: replacement } }];
    f.rerender(f.input);
    f.lift();
    act(() => f.result.current.commitBracketMove('order', 'order-1', 'tp', 112, undefined, gesture));
    expect(f.onTPMoveEnd).not.toHaveBeenCalled();
    expect(replacement).not.toHaveBeenCalled();
  });

  it('sends nothing when the host removes the TP under the finger', () => {
    const f = fixture();
    const gesture = f.touch(1);
    act(() => f.result.current.beginBracketMove('order', 'order-1', 'tp', gesture));
    source.orders = [{ ...source.orders[0], brackets: null } as OrderLineRenderData];
    f.rerender(f.input);
    f.lift();
    act(() => f.result.current.commitBracketMove('order', 'order-1', 'tp', 112, undefined, gesture));
    expect(f.onTPMoveEnd).not.toHaveBeenCalled();
    expect(f.state.activeObjectId.value).toBe('');
  });

  it('sends nothing for a TP line the host removed before the drag began', () => {
    const f = fixture();
    source.orders = [{ ...source.orders[0], brackets: null } as OrderLineRenderData];
    f.rerender(f.input);
    const gesture = f.touch(1);
    act(() => f.result.current.beginBracketMove('order', 'order-1', 'tp', gesture, true));
    f.lift();
    act(() => f.result.current.commitBracketMove('order', 'order-1', 'tp', 112, undefined, gesture));
    expect(f.onTPMoveEnd).not.toHaveBeenCalled();
    expect(f.state.activeObjectId.value).toBe('');
  });

  it('still places the first TP of an order that has none', () => {
    const f = fixture();
    source.orders = [{ ...source.orders[0], brackets: null } as OrderLineRenderData];
    f.rerender(f.input);
    const gesture = f.touch(1);
    act(() => f.result.current.beginBracketMove('order', 'order-1', 'tp', gesture));
    f.lift();
    act(() => f.result.current.commitBracketMove('order', 'order-1', 'tp', 112, undefined, gesture));
    expect(f.onTPMoveEnd).toHaveBeenCalledExactlyOnceWith(112, undefined);
  });

  it('does not adopt an old touch after chart replacement', () => {
    const f = fixture();
    const first = f.touch(1);
    act(() => f.result.current.beginBracketMove('order', 'order-1', 'tp', first));
    f.rerender({ ...f.input, chartApi: {} as TealchartApi });
    act(() => f.result.current.beginBracketMove('order', 'order-1', 'tp', first));
    f.lift();
    act(() => f.result.current.commitBracketMove('order', 'order-1', 'tp', 112, undefined, first));
    expect(f.onTPMoveEnd).not.toHaveBeenCalled();
  });

  it('refuses a touch first delivered after the lease expired', () => {
    const f = fixture();
    const stale = f.touch(1, Date.now() - 61_000);
    act(() => f.result.current.beginBracketMove('order', 'order-1', 'tp', stale));
    f.lift();
    act(() => f.result.current.commitBracketMove('order', 'order-1', 'tp', 112, undefined, stale));
    expect(f.onTPMoveEnd).not.toHaveBeenCalled();
  });

  it('refuses the commit after the hook unmounts', () => {
    const f = fixture();
    const gesture = f.touch(1);
    act(() => f.result.current.beginBracketMove('order', 'order-1', 'tp', gesture));
    const { commitBracketMove } = f.result.current;
    f.unmount();
    f.lift();
    commitBracketMove('order', 'order-1', 'tp', 112, undefined, gesture);
    expect(f.onTPMoveEnd).not.toHaveBeenCalled();
  });

  it.each([
    ['alone', false],
    ['while a moved TP waits for its echo', true],
  ])('lets go of an SL the host refuses at once, %s', async (_name, afterTp) => {
    const f = fixture();
    source.orders = [
      {
        ...source.orders[0],
        brackets: { takeProfit: 110, stopLoss: 90 },
        callbacks: { onMove: vi.fn(), onTPMoveEnd: () => Promise.resolve(), onSLMoveEnd: () => Promise.resolve(false) },
      } as OrderLineRenderData,
    ];
    f.rerender(f.input);
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
    const drop = async (side: 'tp' | 'sl', price: number, sequence: number) => {
      const gesture = f.touch(sequence);
      act(() => f.result.current.beginBracketMove('order', 'order-1', side, gesture));
      f.lift();
      await act(async () => f.result.current.commitBracketMove('order', 'order-1', side, price, undefined, gesture));
    };
    if (afterTp) {
      await drop('tp', 120, 1);
      f.rerender(f.input);
      act(() => f.result.current.syncNativeOemsDragStateForSnapshot());
      for (const frame of frames.splice(0)) frame(0);
      expect(f.state.activeObjectId.value).toBe('');
    }
    await drop('sl', 80, 2);
    for (const frame of frames.splice(0)) frame(0);
    expect(f.state.activeObjectId.value).toBe('');
    f.rerender(f.input);
    expect(f.result.current.lineSnapshot.orderLines[0].brackets).toEqual({
      takeProfit: afterTp ? 120 : 110,
      stopLoss: 90,
    });
    vi.unstubAllGlobals();
  });

  it.each([
    ['another price', 125],
    ['the price the host still shows', 110],
  ])('goes back to the first TP move when the second, to %s, is refused', async (_name, second) => {
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => callback(0));
    const f = fixture();
    let refuse = (): void => {};
    const answers = [Promise.resolve(), new Promise((resolve) => (refuse = () => resolve(false)))];
    const callbacks = { onMove: vi.fn(), onTPMoveEnd: () => answers.shift() };
    source.orders = [{ ...source.orders[0], callbacks } as OrderLineRenderData];
    f.rerender(f.input);
    const drop = async (price: number, sequence: number) => {
      const gesture = f.touch(sequence);
      act(() => f.result.current.beginBracketMove('order', 'order-1', 'tp', gesture));
      f.lift();
      await act(async () => f.result.current.commitBracketMove('order', 'order-1', 'tp', price, undefined, gesture));
      // The host sends its line again, still at the old price.
      source.orders = [{ ...source.orders[0] } as OrderLineRenderData];
      f.rerender(f.input);
      act(() => f.result.current.syncNativeOemsDragStateForSnapshot());
    };
    const drawn = () => f.result.current.lineSnapshot.orderLines[0];
    await drop(120, 1);
    await drop(second, 2);
    expect(drawn()).toMatchObject({ brackets: { takeProfit: second }, actionState: { isAwaitingCallback: true } });
    await act(async () => refuse());
    f.rerender(f.input);
    expect(drawn()).toMatchObject({ brackets: { takeProfit: 120 }, actionState: { isPending: false } });
    expect(f.state.activeObjectId.value).toBe('');
    vi.unstubAllGlobals();
  });

  it('keeps the preview of a first SL the host accepts at once, until its line has it', async () => {
    const f = fixture();
    const callbacks = { onMove: vi.fn(), onTPMoveEnd: vi.fn(), onSLMoveEnd: () => Promise.resolve() };
    source.orders = [{ ...source.orders[0], callbacks } as OrderLineRenderData];
    f.rerender(f.input);
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => callback(0));
    const gesture = f.touch(1);
    act(() => f.result.current.beginBracketMove('order', 'order-1', 'sl', gesture));
    f.lift();
    await act(async () => f.result.current.commitBracketMove('order', 'order-1', 'sl', 80, undefined, gesture));
    expect(f.state.activeObjectId.value).toBe('order-1');
    source.orders = [{ ...source.orders[0], brackets: { takeProfit: 110, stopLoss: 80 } } as OrderLineRenderData];
    f.rerender(f.input);
    act(() => f.result.current.syncNativeOemsDragStateForSnapshot());
    expect(f.state.activeObjectId.value).toBe('');
    vi.unstubAllGlobals();
  });

  it("keeps a dropped order's preview when an earlier TP move of the line gives up", async () => {
    vi.useFakeTimers();
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => callback(0));
    const f = fixture();
    const callbacks = { onMove: () => new Promise<void>(() => {}), onTPMoveEnd: () => Promise.resolve() };
    source.orders = [{ ...source.orders[0], callbacks } as OrderLineRenderData];
    const order = {
      active: { value: false },
      activeObjectId: { value: '' },
      activePrice: { value: 100 },
      startPrice: { value: 100 },
      pricePerPixel: { value: 1 },
      touchArmed: { value: false },
      touchObjectId: { value: '' },
      touchSequence: { value: 0 },
      touchStartedAt: { value: 0 },
    };
    const input = { ...f.input, orderDragState: order as unknown as NativeOemsLineRuntimeInput['orderDragState'] };
    f.rerender(input);
    const tp = f.touch(1);
    act(() => f.result.current.beginBracketMove('order', 'order-1', 'tp', tp));
    f.lift();
    await act(async () => f.result.current.commitBracketMove('order', 'order-1', 'tp', 120, undefined, tp));
    f.rerender(input);
    await act(async () => vi.advanceTimersByTimeAsync(29_900));

    const gesture = { sequence: 1, startedAt: Date.now() };
    order.touchSequence.value = gesture.sequence;
    order.touchStartedAt.value = gesture.startedAt;
    order.activeObjectId.value = 'order-1';
    order.active.value = true;
    act(() => f.result.current.beginOrderMove('order-1', gesture));
    order.active.value = false;
    act(() => f.result.current.commitOrderMove('order-1', 105, gesture));
    await act(async () => vi.advanceTimersByTimeAsync(200));
    expect(order.activeObjectId.value).toBe('order-1');
    f.unmount();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
});
