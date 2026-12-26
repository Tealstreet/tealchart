import type { TealchartApi } from '../../TealchartApi';
import type { OrderLineRenderData } from '../../types';
import type { NativeOemsLineRuntimeInput } from './useNativeOemsLineRuntime';

import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createCountedSharedValue, uiRuntimeReads } from '../../test/uiRuntimeReadCounter';
import { useNativeOemsLineRuntime } from './useNativeOemsLineRuntime';

// TEAL-447: the drag hand-off sync runs on every line snapshot. It knows an idle drag
// from a mirror the UI thread keeps current, so it reads no shared value for one, and
// a snapshot it skipped while that mirror lagged a new drag is decided when it catches up.

const source = vi.hoisted(() => ({ orders: [] as OrderLineRenderData[] }));
vi.mock('../../TealchartApi', () => ({
  getTealchartApiLineRenderSnapshot: () => ({ orderLines: source.orders, positionLines: [], executionLines: [] }),
}));
vi.mock('react-native-reanimated', async (original) => ({
  ...(await original<typeof import('react-native-reanimated')>()),
  ...(await import('../../test/uiRuntimeReadCounter')).reanimatedHooks,
}));

afterEach(() => {
  cleanup();
  uiRuntimeReads.reset();
});

function order(price: number): OrderLineRenderData {
  return {
    id: 'order-1',
    price,
    cancellable: true,
    brackets: {},
    callbacks: { onMove: vi.fn() },
  } as OrderLineRenderData;
}

function fixture() {
  source.orders = [order(100)];
  const shared = createCountedSharedValue;
  const orderDragState = {
    active: shared(false),
    activeObjectId: shared(''),
    activePrice: shared(0),
    startPrice: shared(0),
    pricePerPixel: shared(1),
  };
  const bracketDragState = {
    active: shared(false),
    activeObjectId: shared(''),
    activeObjectType: shared(''),
  };
  const input = {
    chartApi: {} as TealchartApi,
    forceUpdate: vi.fn(),
    liveTail: { latestPrice: () => null, tail: { value: null } as NativeOemsLineRuntimeInput['liveTail']['tail'] },
    pricePrecision: 0.1,
    orderDragState: orderDragState as unknown as NativeOemsLineRuntimeInput['orderDragState'],
    bracketDragInteractionState:
      bracketDragState as unknown as NativeOemsLineRuntimeInput['bracketDragInteractionState'],
  };
  const hook = renderHook((props: NativeOemsLineRuntimeInput) => useNativeOemsLineRuntime(props), {
    initialProps: input,
  });
  /** A drag preview the UI thread holds after the finger lifted, at the price the snapshot now carries. */
  const holdPreview = (price: number) => {
    orderDragState.activeObjectId.value = 'order-1';
    orderDragState.activePrice.value = price;
  };
  return { ...hook, input, orderDragState, holdPreview };
}

describe('native OEMS drag mirror', () => {
  it('syncs line snapshots with idle drags without a UI-runtime read', () => {
    const f = fixture();
    uiRuntimeReads.reset();
    for (let price = 101; price < 111; price++) {
      source.orders = [order(price)];
      f.rerender(f.input);
      f.result.current.syncNativeOemsDragStateForSnapshot();
    }
    expect(uiRuntimeReads.reads).toBe(0);
  });

  it('retires a released preview once its snapshot carries the dropped price', () => {
    const f = fixture();
    f.holdPreview(100);
    f.rerender(f.input);
    expect(f.orderDragState.activeObjectId.value).toBe('');
  });

  it('decides a snapshot it skipped while the mirror lagged, once the mirror reports the drag', () => {
    const f = fixture();
    f.holdPreview(100);
    uiRuntimeReads.reset();
    f.result.current.syncNativeOemsDragStateForSnapshot();
    expect(uiRuntimeReads.reads).toBe(0);
    expect(f.orderDragState.activeObjectId.value).toBe('order-1');

    f.rerender(f.input);
    expect(f.orderDragState.activeObjectId.value).toBe('');
  });

  it('never retires a live gesture', () => {
    const f = fixture();
    f.orderDragState.active.value = true;
    f.holdPreview(100);
    f.rerender(f.input);
    f.result.current.syncNativeOemsDragStateForSnapshot();
    expect(f.orderDragState.activeObjectId.value).toBe('order-1');
  });

  it('keeps a preview the snapshot has not caught up with', () => {
    const f = fixture();
    f.holdPreview(105);
    f.rerender(f.input);
    expect(f.orderDragState.activeObjectId.value).toBe('order-1');
    source.orders = [order(105)];
    f.rerender(f.input);
    f.result.current.syncNativeOemsDragStateForSnapshot();
    expect(f.orderDragState.activeObjectId.value).toBe('');
  });
});
