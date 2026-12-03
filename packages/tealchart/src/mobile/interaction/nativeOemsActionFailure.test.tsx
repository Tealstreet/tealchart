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

// TEAL-232: the host's `onOemsActionFailed` hears every failure the native chart caught, through
// the props of the render that is current when the failure happens.
describe('native OEMS failure channel', () => {
  it('tells the current host callback why a line action failed', () => {
    const error = new Error('Order not found');
    source.orders = [
      {
        id: 'order-1',
        price: 100,
        cancellable: true,
        callbacks: {
          onCancel: () => {
            throw error;
          },
        },
      } as OrderLineRenderData,
    ];
    const first = vi.fn();
    const latest = vi.fn();
    const input: NativeOemsLineRuntimeInput = {
      chartApi: {} as TealchartApi,
      forceUpdate: vi.fn(),
      pricePrecision: 0.1,
      orderDragState: {} as NativeOemsLineRuntimeInput['orderDragState'],
      bracketDragInteractionState: {} as NativeOemsLineRuntimeInput['bracketDragInteractionState'],
      onOemsActionFailed: first,
    };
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
});
