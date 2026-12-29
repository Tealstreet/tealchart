import type { OemsActionFailure } from '../../interaction/oemsActionManager';
import type { OrderLineRenderData, PositionLineRenderData } from '../../types';
import type { NativeOemsTradingLineState } from './nativeOemsLineState';

import { describe, expect, it, vi } from 'vitest';

import { OemsActionManager, OemsActionRefusedError } from '../../interaction/oemsActionManager';
import {
  startNativeBracketMoveAction,
  startNativeOrderMoveAction,
  startNativeTradeLineAction,
} from './nativeOemsLineActions';
import { applyNativePositionActionState, confirmNativePositionLineSnapshots } from './nativeOemsLineState';

function pendingCallback(): Promise<void> {
  return new Promise(() => {});
}

function createManager(
  onActionFailed?: (failure: OemsActionFailure) => void,
): OemsActionManager<NativeOemsTradingLineState> {
  return new OemsActionManager<NativeOemsTradingLineState>({ onActionFailed });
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

  // Review on #1594: a move dispatched after an await could outlive its reservation (timeout,
  // early confirmation) or its line (removed, replaced, unmounted). onMoving is synchronous, as
  // TradingView's is; one that returns a promise refuses the move rather than defer an amend.
  it('refuses a move whose onMoving returns a promise, and never sends it later', async () => {
    let resolveMoving!: () => void;
    const onMove = vi.fn();
    const manager = createManager();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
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
    expect(result).toEqual({ clearDrag: true, forceUpdate: true });
    expect(manager.getAction('order', 'order-1')).toBeNull();
    resolveMoving();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onMove).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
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

// TEAL-232: each failure the chart catches reaches the host's failure channel with its cause.
describe('native OEMS line action failures', () => {
  it('reports a move refused for an asynchronous onMoving, and never calls onMove', () => {
    const onActionFailed = vi.fn();
    const onMove = vi.fn();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    startNativeOrderMoveAction({
      manager: createManager(onActionFailed),
      orderLines: [orderLine({ callbacks: { onMoving: () => Promise.resolve(), onMove } })],
      objectId: 'order-1',
      nextPrice: 105,
    });
    expect(onMove).not.toHaveBeenCalled();
    expect(onActionFailed).toHaveBeenCalledExactlyOnceWith({
      objectType: 'order',
      objectId: 'order-1',
      kind: 'orderMove',
      reason: 'refused',
      error: expect.any(OemsActionRefusedError),
    });
    warn.mockRestore();
  });

  it('reports an onMove that throws, and clears the drag', () => {
    const onActionFailed = vi.fn();
    const error = new Error('Order syncing');
    const result = startNativeOrderMoveAction({
      manager: createManager(onActionFailed),
      orderLines: [
        orderLine({
          callbacks: {
            onMove: () => {
              throw error;
            },
          },
        }),
      ],
      objectId: 'order-1',
      nextPrice: 105,
    });
    expect(result).toEqual({ clearDrag: true, forceUpdate: true });
    expect(onActionFailed).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ kind: 'orderMove', reason: 'threw', error }),
    );
  });

  it('reports an onMoving that throws, without calling onMove', () => {
    const onActionFailed = vi.fn();
    const onMove = vi.fn();
    const error = new Error('no intent');
    startNativeOrderMoveAction({
      manager: createManager(onActionFailed),
      orderLines: [
        orderLine({
          callbacks: {
            onMoving: () => {
              throw error;
            },
            onMove,
          },
        }),
      ],
      objectId: 'order-1',
      nextPrice: 105,
    });
    expect(onMove).not.toHaveBeenCalled();
    expect(onActionFailed).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ kind: 'orderMove', reason: 'threw', error }),
    );
  });

  it.each([
    ['order', 'cancel', 'orderCancel', 'onCancel'],
    ['position', 'close', 'positionClose', 'onClose'],
    ['position', 'reverse', 'positionReverse', 'onReverse'],
  ] as const)('reports a %s %s whose callback throws', (objectType, actionType, kind, callbackName) => {
    const onActionFailed = vi.fn();
    const error = new Error(`${callbackName} broke`);
    const callbacks = {
      [callbackName]: () => {
        throw error;
      },
    };
    const result = startNativeTradeLineAction({
      manager: createManager(onActionFailed),
      orderLines: objectType === 'order' ? [orderLine({ callbacks })] : [],
      positionLines: objectType === 'position' ? [positionLine({ callbacks })] : [],
      objectType,
      objectId: `${objectType}-1`,
      actionType,
    });
    expect(result).toEqual({ forceUpdate: true });
    expect(onActionFailed).toHaveBeenCalledExactlyOnceWith({
      objectType,
      objectId: `${objectType}-1`,
      kind,
      reason: 'threw',
      error,
    });
  });

  it('reports a TP drag whose callback throws', () => {
    const onActionFailed = vi.fn();
    const error = new Error('tp broke');
    startNativeBracketMoveAction({
      manager: createManager(onActionFailed),
      orderLines: [],
      positionLines: [
        positionLine({
          callbacks: {
            onTPMoveEnd: () => {
              throw error;
            },
          },
        }),
      ],
      objectType: 'position',
      objectId: 'position-1',
      bracketType: 'tp',
      price: 125,
    });
    expect(onActionFailed).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ objectType: 'position', kind: 'positionTpMove', reason: 'threw', error }),
    );
  });

  it('keeps a moved TP drawn while the SL moves next', async () => {
    const manager = createManager();
    const callbacks = { onTPMoveEnd: () => Promise.resolve(), onSLMoveEnd: () => Promise.resolve() };
    const host = positionLine({ callbacks });
    const drop = async (bracketType: 'tp' | 'sl', price: number) => {
      startNativeBracketMoveAction({
        manager,
        orderLines: [],
        positionLines: [host],
        objectType: 'position',
        objectId: 'position-1',
        bracketType,
        price,
      });
      await Promise.resolve();
      await Promise.resolve();
    };
    await drop('tp', 130);
    await drop('sl', 80);
    expect(applyNativePositionActionState(host, manager).brackets).toEqual({ takeProfit: 130, stopLoss: 80 });

    const echoed = positionLine({ callbacks, brackets: { takeProfit: 130, stopLoss: 90 } });
    confirmNativePositionLineSnapshots(manager, [echoed]);
    expect(manager.getActions().map(({ kind }) => kind)).toEqual(['positionSlMove']);
    expect(applyNativePositionActionState(echoed, manager).brackets).toEqual({ takeProfit: 130, stopLoss: 80 });
    manager.dispose();
  });
});
