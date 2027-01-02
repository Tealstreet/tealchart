import type { OemsActionFailure } from '../../interaction/oemsActionManager';
import type { TealchartApi } from '../../TealchartApi';
import type { OrderLineRenderData } from '../../types';
import type { NativeOemsLineRuntimeInput } from './useNativeOemsLineRuntime';

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useNativeOemsLineRuntime } from './useNativeOemsLineRuntime';

const source = vi.hoisted(() => ({ orders: [] as OrderLineRenderData[] }));
vi.mock('../../TealchartApi', () => ({
  getTealchartApiLineRenderSnapshot: () => ({ orderLines: source.orders, positionLines: [], executionLines: [] }),
}));
afterEach(cleanup);

/** Two orders on one chart; every move waits for its answer until `answer` is called. */
function fixture() {
  const sent: Array<[string, number]> = [];
  const answers: Array<(moved: boolean) => void> = [];
  const failures: OemsActionFailure[] = [];
  const line = (id: string, price: number) =>
    ({
      id,
      price,
      cancellable: true,
      brackets: {},
      callbacks: {
        onMove: (to: number) => {
          sent.push([id, to]);
          return new Promise<boolean>((resolve) => answers.push(resolve));
        },
      },
    }) as unknown as OrderLineRenderData;
  source.orders = [line('a', 100), line('b', 90)];
  const state = {
    active: { value: false },
    activeObjectId: { value: '' },
    activePrice: { value: 100 },
    startPrice: { value: 100 },
    pricePerPixel: { value: 1 },
    touchArmed: { value: false },
    touchObjectId: { value: '' },
    touchSequence: { value: 0 },
    activeTouchSequence: { value: 0 },
    touchStartedAt: { value: 0 },
  };
  const input = {
    chartApi: {} as TealchartApi,
    forceUpdate: vi.fn(),
    onOemsActionFailed: (failure: OemsActionFailure) => failures.push(failure),
    liveTail: { latestPrice: () => null, tail: { value: null } as NativeOemsLineRuntimeInput['liveTail']['tail'] },
    pricePrecision: 0.1,
    orderDragState: state,
    bracketDragInteractionState: {
      active: { value: false },
      activeObjectId: { value: '' },
    } as unknown as NativeOemsLineRuntimeInput['bracketDragInteractionState'],
  };
  const hook = renderHook((props: NativeOemsLineRuntimeInput) => useNativeOemsLineRuntime(props), { initialProps: input });
  const down = (id: string) => {
    const gesture = { sequence: state.touchSequence.value + 1, startedAt: Date.now() };
    state.touchSequence.value = gesture.sequence;
    state.activeTouchSequence.value = gesture.sequence;
    state.touchStartedAt.value = gesture.startedAt;
    state.activeObjectId.value = id;
    state.active.value = true;
    return gesture;
  };
  const begin = (id: string, gesture: ReturnType<typeof down>) => act(() => hook.result.current.beginOrderMove(id, gesture));
  const up = () => void (state.active.value = false);
  const commit = (id: string, to: number, gesture: ReturnType<typeof down>) =>
    act(() => hook.result.current.commitOrderMove(id, to, gesture));
  const move = (id: string, to: number) => {
    const gesture = down(id);
    begin(id, gesture);
    up();
    commit(id, to, gesture);
  };
  const answer = (index: number, moved = true) => act(async () => answers[index](moved));
  return { ...hook, input, state, sent, failures, down, begin, up, commit, move, answer };
}

const frame = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 40))));

describe('two quick moves', () => {
  it('sends both when the second starts before the first is answered', () => {
    const f = fixture();
    f.move('a', 110);
    f.move('b', 80);
    expect(f.sent).toEqual([['a', 110], ['b', 80]]);
  });

  it.each([true, false])('sends the second when the first is answered (%s) under the finger', async (moved) => {
    const f = fixture();
    f.move('a', 110);
    const gesture = f.down('b');
    f.begin('b', gesture);
    await f.answer(0, moved);
    f.rerender(f.input);
    await frame();
    f.up();
    f.commit('b', 80, gesture);
    expect(f.sent).toEqual([['a', 110], ['b', 80]]);
  });

  it.each([true, false])('sends the second when the first is answered (%s) between its release and its delivery', async (moved) => {
    const f = fixture();
    f.move('a', 110);
    const gesture = f.down('b');
    f.begin('b', gesture);
    f.up();
    await f.answer(0, moved);
    f.rerender(f.input);
    await frame();
    f.commit('b', 80, gesture);
    expect(f.sent).toEqual([['a', 110], ['b', 80]]);
  });

  it('sends the first when the next finger lands before its release is delivered', () => {
    const f = fixture();
    const first = f.down('a');
    f.begin('a', first);
    f.up();
    const second = f.down('b');
    f.commit('a', 110, first);
    f.begin('b', second);
    f.up();
    f.commit('b', 80, second);
    expect(f.sent).toEqual([['a', 110], ['b', 80]]);
  });

  it.each(['still down', 'lifted'])('sends both when JS gets everything only after the second finger has landed (%s)', (second) => {
    const f = fixture();
    const one = f.down('a');
    f.up();
    const two = f.down('b');
    if (second === 'lifted') f.up();
    f.begin('a', one);
    f.commit('a', 110, one);
    f.begin('b', two);
    f.up();
    f.commit('b', 80, two);
    expect(f.sent).toEqual([['a', 110], ['b', 80]]);
    expect(f.failures).toEqual([]);
  });

  it('sends the move when the next finger only taps, and keeps that touch', () => {
    const f = fixture();
    const first = f.down('a');
    f.begin('a', first);
    f.up();
    f.state.touchSequence.value += 1;
    f.state.activeObjectId.value = '';
    f.commit('a', 110, first);
    f.commit('a', 110, first);
    expect(f.sent).toEqual([['a', 110]]);
  });

  it('sends a second move of the same order when its first is answered before the release is delivered', async () => {
    const f = fixture();
    f.move('a', 110);
    const gesture = f.down('a');
    f.begin('a', gesture);
    f.up();
    await f.answer(0);
    source.orders = [{ ...source.orders[0], price: 110 }, source.orders[1]];
    f.rerender(f.input);
    await frame();
    f.commit('a', 120, gesture);
    expect(f.sent).toEqual([['a', 110], ['a', 120]]);
  });

  it('reports a second move of the same order before the first is answered', () => {
    const f = fixture();
    f.move('a', 110);
    f.move('a', 120);
    expect(f.sent).toEqual([['a', 110]]);
    expect(f.failures).toMatchObject([{ objectId: expect.stringContaining('a'), kind: 'orderMove', reason: 'refused' }]);
  });

  it('reports a move whose line was replaced under the finger', () => {
    const f = fixture();
    const gesture = f.down('b');
    f.begin('b', gesture);
    source.orders = source.orders.map((order) => ({ ...order, callbacks: { onMove: vi.fn() } }) as OrderLineRenderData);
    f.rerender(f.input);
    f.up();
    f.commit('b', 80, gesture);
    expect(f.sent).toEqual([]);
    expect(f.failures).toMatchObject([{ kind: 'orderMove', reason: 'refused' }]);
  });

  it('reports a move whose order has a new ID before JS gets the start', () => {
    const f = fixture();
    const gesture = f.down('b');
    f.up();
    source.orders = source.orders.map((order) => (order.id === 'b' ? { ...order, id: 'b2' } : order));
    f.rerender(f.input);
    f.begin('b', gesture);
    f.commit('b', 80, gesture);
    f.commit('b', 80, gesture);
    expect(f.sent).toEqual([]);
    expect(f.failures).toMatchObject([{ objectId: 'b', kind: 'orderMove', reason: 'refused' }]);
  });

  it.each(['first', 'second'])('reports two drags of one line once when its order has a new ID before the %s start', (start) => {
    const f = fixture();
    const renew = () => {
      source.orders = source.orders.map((order) => (order.id === 'a' ? { ...order, id: 'a2' } : order));
      f.rerender(f.input);
    };
    const one = f.down('a');
    f.up();
    const two = f.down('a');
    f.up();
    if (start === 'first') renew();
    f.begin('a', one);
    f.commit('a', 110, one);
    if (start === 'second') renew();
    f.begin('a', two);
    f.commit('a', 120, two);
    expect(f.sent).toEqual([]);
    expect(f.failures).toMatchObject([{ objectId: 'a', kind: 'orderMove', reason: 'refused' }]);
  });

  it('reports a move that reaches JS too late', () => {
    const f = fixture();
    const gesture = { ...f.down('a'), startedAt: Date.now() - 20_000 };
    f.state.touchStartedAt.value = gesture.startedAt;
    f.begin('a', gesture);
    f.up();
    f.commit('a', 110, gesture);
    expect(f.sent).toEqual([]);
    expect(f.failures).toMatchObject([{ kind: 'orderMove', error: { message: expect.stringContaining('busy') } }]);
  });

  /** The next finger taps elsewhere: the touch number goes up, the first move's preview stays. */
  const tapElsewhere = (f: ReturnType<typeof fixture>) => {
    f.state.touchSequence.value += 1;
    f.state.touchStartedAt.value = Date.now();
  };
  const dropped = (f: ReturnType<typeof fixture>, id: string) => {
    const gesture = f.down(id);
    f.begin(id, gesture);
    f.state.activePrice.value = 110;
    f.up();
    tapElsewhere(f);
    return gesture;
  };

  it('draws a refused move at its real price again, also after a tap elsewhere', async () => {
    const f = fixture();
    f.move('a', 105);
    const gesture = dropped(f, 'a');
    f.commit('a', 110, gesture);
    expect(f.sent).toEqual([['a', 105]]);
    expect(f.failures).toHaveLength(1);
    expect(f.state.activeObjectId.value).toBe('');
  });

  it('draws a replaced line at its real price again, also after a tap elsewhere', () => {
    const f = fixture();
    const gesture = f.down('b');
    f.begin('b', gesture);
    source.orders = source.orders.map((order) => ({ ...order, callbacks: { onMove: vi.fn() } }) as OrderLineRenderData);
    f.rerender(f.input);
    f.up();
    tapElsewhere(f);
    f.commit('b', 80, gesture);
    expect(f.sent).toEqual([]);
    expect(f.failures).toHaveLength(1);
    expect(f.state.activeObjectId.value).toBe('');
  });

  it.each([true, false])('lets go of the preview once a move is answered (%s), also after a tap elsewhere', async (moved) => {
    const f = fixture();
    f.commit('a', 110, dropped(f, 'a'));
    expect(f.sent).toEqual([['a', 110]]);
    await f.answer(0, moved);
    if (moved) source.orders = [{ ...source.orders[0], price: 110 }, source.orders[1]];
    f.rerender(f.input);
    await frame();
    expect(f.state.activeObjectId.value).toBe('');
    expect(f.result.current.lineSnapshot.orderLines.find(({ id }) => id === 'a')?.price).toBe(moved ? 110 : 100);
  });

  it.each(['answered', 'refused', 'replaced'])('keeps a finger that has just landed armed when the first move is %s', async (how) => {
    const f = fixture();
    const arm = () => {
      tapElsewhere(f);
      f.state.touchArmed.value = true;
      f.state.touchObjectId.value = 'b';
    };
    if (how === 'answered') {
      f.move('a', 110);
      arm();
      await f.answer(0);
      source.orders = [{ ...source.orders[0], price: 110 }, source.orders[1]];
      f.rerender(f.input);
      await frame();
    } else {
      if (how === 'refused') f.move('a', 105);
      const gesture = f.down('a');
      f.begin('a', gesture);
      if (how === 'replaced') source.orders = source.orders.map((order) => ({ ...order, callbacks: { onMove: vi.fn() } }) as OrderLineRenderData);
      f.rerender(f.input);
      f.up();
      arm();
      f.commit('a', 110, gesture);
    }
    expect(f.state.activeObjectId.value).toBe('');
    expect([f.state.touchArmed.value, f.state.touchObjectId.value]).toEqual([true, 'b']);
  });

  // UI thread: drag, lift, drag the same line again, lift. Only then does JS get begin, commit, begin, commit.
  it.each(['nothing else happens', 'the line was replaced', 'an earlier move has no answer'])(
    'ends at the second price when the same line is dragged twice before JS gets the first release: %s',
    async (meanwhile) => {
      const f = fixture();
      if (meanwhile === 'an earlier move has no answer') f.move('a', 105);
      const one = f.down('a');
      f.begin('a', one);
      if (meanwhile === 'the line was replaced') {
        const onMove = (to: number) => void f.sent.push(['new a', to]);
        source.orders = source.orders.map((order) => ({ ...order, callbacks: { onMove } }) as unknown as OrderLineRenderData);
        f.rerender(f.input);
      }
      f.up();
      const two = f.down('a');
      f.up();
      f.commit('a', 110, one);
      f.rerender(f.input);
      await frame();
      expect(f.state.activeObjectId.value).toBe('a');
      f.begin('a', two);
      f.commit('a', 120, two);
      if (meanwhile === 'an earlier move has no answer') {
        expect(f.sent).toEqual([['a', 105]]);
        expect(f.failures).toHaveLength(1);
      } else {
        expect(f.sent).toEqual([[meanwhile === 'the line was replaced' ? 'new a' : 'a', 120]]);
        expect(f.failures).toEqual([]);
      }
    },
  );

  it('sends the first price when the finger is still on the same line, since nobody knows where it will lift', () => {
    const f = fixture();
    const one = f.down('a');
    f.begin('a', one);
    f.up();
    f.down('a');
    f.commit('a', 110, one);
    expect(f.sent).toEqual([['a', 110]]);
    expect([f.state.active.value, f.state.activeObjectId.value]).toEqual([true, 'a']);
  });
});
