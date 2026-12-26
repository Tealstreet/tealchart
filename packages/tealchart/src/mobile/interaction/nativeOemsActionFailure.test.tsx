import type { TealchartApi } from '../../TealchartApi';
import type { OrderLineRenderData } from '../../types';
import type { NativeOemsLineRuntimeInput } from './useNativeOemsLineRuntime';

import { startTransition, Suspense, useLayoutEffect } from 'react';

import { act, cleanup, render, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useNativeOemsLineRuntime } from './useNativeOemsLineRuntime';

const source = vi.hoisted(() => ({ orders: [] as OrderLineRenderData[] }));
vi.mock('../../TealchartApi', () => ({
  getTealchartApiLineRenderSnapshot: () => ({ orderLines: source.orders, positionLines: [], executionLines: [] }),
}));

afterEach(cleanup);

function throwingCancelOrder(error: Error): OrderLineRenderData {
  return {
    id: 'order-1',
    price: 100,
    cancellable: true,
    callbacks: {
      onCancel: () => {
        throw error;
      },
    },
  } as OrderLineRenderData;
}

function runtimeInput(onOemsActionFailed: NativeOemsLineRuntimeInput['onOemsActionFailed']) {
  return {
    chartApi: {} as TealchartApi,
    forceUpdate: vi.fn(),
    liveTail: { latestPrice: () => null, tail: { value: null } as NativeOemsLineRuntimeInput['liveTail']['tail'] },
    pricePrecision: 0.1,
    orderDragState: {
      active: { value: false },
      activeObjectId: { value: '' },
    } as unknown as NativeOemsLineRuntimeInput['orderDragState'],
    bracketDragInteractionState: {
      active: { value: false },
      activeObjectId: { value: '' },
    } as unknown as NativeOemsLineRuntimeInput['bracketDragInteractionState'],
    onOemsActionFailed,
  };
}

// TEAL-232: the host's `onOemsActionFailed` hears every failure the native chart caught, through
// the props of the last committed render when the failure happens.
describe('native OEMS failure channel', () => {
  it('tells the current host callback why a line action failed', () => {
    const error = new Error('Order not found');
    source.orders = [throwingCancelOrder(error)];
    const first = vi.fn();
    const latest = vi.fn();
    const input = runtimeInput(first);
    const hook = renderHook((props: NativeOemsLineRuntimeInput) => useNativeOemsLineRuntime(props), {
      initialProps: input,
    });
    hook.rerender({ ...input, onOemsActionFailed: latest });

    act(() => hook.result.current.commitTradeLineAction('order', 'order-1', 'cancel'));

    expect(first).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledExactlyOnceWith({
      objectType: 'order',
      objectId: 'order-1',
      kind: 'orderCancel',
      reason: 'threw',
      error,
    });
  });

  // Review on #1599: a render that suspends and never commits must not hand its listener (and the
  // account it closes over) to the chart that is still on screen.
  it('reports to the committed listener while a newer render is suspended', async () => {
    const error = new Error('Order not found');
    source.orders = [throwingCancelOrder(error)];
    const committed = vi.fn();
    const pending = vi.fn();
    const held: { runtime?: ReturnType<typeof useNativeOemsLineRuntime> } = {};
    let resume!: () => void;
    const suspension = new Promise<void>((resolve) => (resume = resolve));
    let resumed = false;
    void suspension.then(() => (resumed = true));
    function Suspends(): null {
      if (!resumed) throw suspension;
      return null;
    }
    function Chart({ listener, suspend }: { listener: () => void; suspend: boolean }) {
      const runtime = useNativeOemsLineRuntime(runtimeInput(listener));
      useLayoutEffect(() => {
        held.runtime = runtime;
      });
      return suspend ? <Suspends /> : null;
    }
    const view = render(
      <Suspense fallback={null}>
        <Chart listener={committed} suspend={false} />
      </Suspense>,
    );

    await act(async () => {
      startTransition(() =>
        view.rerender(
          <Suspense fallback={null}>
            <Chart listener={pending} suspend />
          </Suspense>,
        ),
      );
    });
    act(() => held.runtime?.commitTradeLineAction('order', 'order-1', 'cancel'));
    expect(committed).toHaveBeenCalledOnce();
    expect(pending).not.toHaveBeenCalled();

    await act(async () => {
      resume();
      await suspension;
    });
    act(() => held.runtime?.commitTradeLineAction('order', 'order-1', 'cancel'));
    expect(pending).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: 'orderCancel', error }));
  });

  // Review on #1599: a tap queued from the UI thread can land after the chart unmounted; its
  // failure must not reach the host that chart belonged to.
  it('reports nothing once the chart has unmounted', () => {
    source.orders = [throwingCancelOrder(new Error('Order not found'))];
    const listener = vi.fn();
    const hook = renderHook(() => useNativeOemsLineRuntime(runtimeInput(listener)));
    const { commitTradeLineAction } = hook.result.current;
    hook.unmount();

    act(() => commitTradeLineAction('order', 'order-1', 'cancel'));

    expect(listener).not.toHaveBeenCalled();
  });
});
