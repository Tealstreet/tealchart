import type { OrderLineRenderData, PositionLineRenderData } from '../../types';
import type { NativeOemsTradingLineState } from './nativeOemsLineState';

import { describe, expect, it, vi } from 'vitest';

import { OemsActionManager } from '../../interaction/oemsActionManager';
import {
  startNativeBracketMoveAction,
  startNativeOrderMoveAction,
  startNativeTradeLineAction,
} from './nativeOemsLineActions';

function pendingCallback(): Promise<void> {
  return new Promise(() => {});
}

function createManager(): OemsActionManager<NativeOemsTradingLineState> {
  return new OemsActionManager<NativeOemsTradingLineState>();
}

function orderLine(overrides: Partial<OrderLineRenderData> = {}): OrderLineRenderData {
  return {
    // The adapter id IS the identity; the venue id rides along as payload
    // and is deliberately different, so a test keyed on it would fail.
    id: 'order-1',
    orderId: 'venue-order-1',
    price: 100,
    cancellable: true,
    brackets: { takeProfit: 120, stopLoss: 90 },
    callbacks: {},
    ...overrides,
  } as OrderLineRenderData;
}

function positionLine(overrides: Partial<PositionLineRenderData> = {}): PositionLineRenderData {
  return {
    id: 'position-1',
    positionId: 'venue-position-1',
    price: 100,
    brackets: { takeProfit: 120, stopLoss: 90 },
    callbacks: {},
    ...overrides,
  } as PositionLineRenderData;
}

describe('native OEMS line actions', () => {
  it('clears and forces a render for synchronous order moves', () => {
    const manager = createManager();
    const onMove = vi.fn();

    const result = startNativeOrderMoveAction({
      manager,
      orderLines: [orderLine({ callbacks: { onMove } })],
      objectId: 'order-1',
      nextPrice: 105,
    });

    expect(onMove).toHaveBeenCalledWith(105);
    expect(result).toEqual({ clearDrag: true, forceUpdate: true });
    expect(manager.getAction('order', 'order-1')).toBeNull();
    manager.dispose();
  });

  // TEAL-211: the host captures its amend intent on onMoving and spends it on onMove, so the
  // two arrive together, from an admitted action only.
  it('reports onMoving immediately before the onMove of an admitted move', () => {
    const onMoving = vi.fn();
    const onMove = vi.fn();
    startNativeOrderMoveAction({
      manager: createManager(),
      orderLines: [orderLine({ callbacks: { onMoving, onMove } })],
      objectId: 'order-1',
      nextPrice: 105,
    });
    expect(onMoving).toHaveBeenCalledExactlyOnceWith(105);
    expect(onMove).toHaveBeenCalledExactlyOnceWith(105);
    expect(onMoving.mock.invocationCallOrder[0]).toBeLessThan(onMove.mock.invocationCallOrder[0]);
  });

  // Review on #1594: the callback type allows a promise, and a host may record its intent after
  // an await, so onMove waits for onMoving and a rejected onMoving sends no move.
  it('sends onMove only after an asynchronous onMoving settles, and none if it rejects', async () => {
    let resolveMoving!: () => void;
    const onMove = vi.fn();
    const manager = createManager();
    const result = startNativeOrderMoveAction({
      manager,
      orderLines: [
        orderLine({
          callbacks: { onMoving: () => new Promise<void>((resolve) => (resolveMoving = resolve)), onMove },
        }),
      ],
      objectId: 'order-1',
      nextPrice: 105,
    });
    expect(result).toEqual({ clearDrag: false, forceUpdate: false });
    expect(onMove).not.toHaveBeenCalled();
    expect(manager.getAction('order', 'order-1')).not.toBeNull();
    resolveMoving();
    await Promise.resolve();
    await Promise.resolve();
    expect(onMove).toHaveBeenCalledExactlyOnceWith(105);

    const refused = vi.fn();
    startNativeOrderMoveAction({
      manager: createManager(),
      orderLines: [orderLine({ callbacks: { onMoving: () => Promise.reject(new Error('no intent')), onMove: refused } })],
      objectId: 'order-1',
      nextPrice: 105,
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(refused).not.toHaveBeenCalled();
  });

  it('reports nothing for a move refused by an action already pending on the order', () => {
    const manager = createManager();
    const onMoving = vi.fn();
    const onMove = vi.fn();
    const line = orderLine({ callbacks: { onCancel: pendingCallback, onMoving, onMove } });
    startNativeTradeLineAction({
      manager,
      orderLines: [line],
      positionLines: [],
      objectType: 'order',
      objectId: 'order-1',
      actionType: 'cancel',
    });
    startNativeOrderMoveAction({ manager, orderLines: [line], objectId: 'order-1', nextPrice: 105 });
    expect(onMoving).not.toHaveBeenCalled();
    expect(onMove).not.toHaveBeenCalled();
  });

  it('keeps an async order move pending with an optimistic price', () => {
    const manager = createManager();

    const result = startNativeOrderMoveAction({
      manager,
      orderLines: [orderLine({ callbacks: { onMove: pendingCallback } })],
      objectId: 'order-1',
      nextPrice: 105,
    });

    expect(result).toEqual({ clearDrag: false, forceUpdate: false });
    expect(manager.getAction('order', 'order-1')).toMatchObject({
      kind: 'orderMove',
      optimisticState: { price: 105 },
    });
    manager.dispose();
  });

  it('starts async bracket moves with bracket-specific action kinds', () => {
    const manager = createManager();

    const result = startNativeBracketMoveAction({
      manager,
      orderLines: [],
      positionLines: [positionLine({ callbacks: { onSLMoveEnd: pendingCallback } })],
      objectType: 'position',
      objectId: 'position-1',
      bracketType: 'sl',
      price: 80,
      partialPercent: 50,
    });

    expect(result).toEqual({ clearDrag: false, forceUpdate: false });
    expect(manager.getAction('position', 'position-1')).toMatchObject({
      kind: 'positionSlMove',
      optimisticState: { stopLoss: 80, takeProfit: 120 },
      settleOnCallback: false,
    });
    manager.dispose();
  });

  it('settles new async bracket creates on callback completion', () => {
    const manager = createManager();

    const result = startNativeBracketMoveAction({
      manager,
      orderLines: [],
      positionLines: [
        positionLine({
          brackets: {},
          callbacks: { onSLMoveEnd: pendingCallback },
        }),
      ],
      objectType: 'position',
      objectId: 'position-1',
      bracketType: 'sl',
      price: 80,
    });

    expect(result).toEqual({ clearDrag: false, forceUpdate: false });
    expect(manager.getAction('position', 'position-1')).toMatchObject({
      kind: 'positionSlMove',
      optimisticState: { stopLoss: 80 },
      settleOnCallback: true,
    });
    manager.dispose();
  });

  it('starts cancel actions as remove-confirmed async actions', () => {
    const manager = createManager();

    const result = startNativeTradeLineAction({
      manager,
      orderLines: [orderLine({ callbacks: { onCancel: pendingCallback } })],
      positionLines: [],
      objectType: 'order',
      objectId: 'order-1',
      actionType: 'cancel',
    });

    expect(result).toEqual({ forceUpdate: false });
    expect(manager.getAction('order', 'order-1')).toMatchObject({
      kind: 'orderCancel',
      confirmsRemoved: true,
    });
    manager.dispose();
  });

  it('does not force updates when no callback owns the action', () => {
    const manager = createManager();

    expect(
      startNativeTradeLineAction({
        manager,
        orderLines: [orderLine()],
        positionLines: [],
        objectType: 'order',
        objectId: 'order-1',
        actionType: 'cancel',
      }),
    ).toEqual({ forceUpdate: false });
    expect(manager.getAction('order', 'order-1')).toBeNull();
    manager.dispose();
  });
});
