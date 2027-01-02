import type { OrderLineRenderData, PositionLineRenderData } from '../types';
import type { OemsTradingLineState } from './oemsLineState';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { OEMS_REMOVED_BRACKET_WAIT_MS, OEMS_STALE_ECHO_WAIT_MS, OemsActionManager } from './oemsActionManager';
import {
  applyOemsBracketActionState,
  applyOemsOrderActionState,
  applyOemsPositionActionState,
  confirmOemsOrderLineSnapshots,
  confirmOemsPositionLineSnapshots,
  getOemsOrderObjectId,
  getOemsPositionObjectId,
} from './oemsLineState';

const orderLine = (overrides: Partial<OrderLineRenderData> = {}): OrderLineRenderData =>
  ({
    id: 'order-1',
    orderId: 'order-1',
    price: 100,
    brackets: null,
    cancellable: true,
    ...overrides,
  }) as OrderLineRenderData;

const positionLine = (overrides: Partial<PositionLineRenderData> = {}): PositionLineRenderData =>
  ({
    id: 'position-1',
    positionId: 'position-1',
    price: 100,
    brackets: null,
    ...overrides,
  }) as PositionLineRenderData;

const pendingManager = (settled: string[] = []) =>
  new OemsActionManager<OemsTradingLineState>({ onSettle: (settlement) => settled.push(settlement.status) });

describe('getOems*ObjectId', () => {
  // The adapter's id, never the venue's. On most venues an amend is a cancel
  // and a place, so `orderId` changes mid-action; keying on it orphaned the
  // pending action and left the retired line drawn beside its replacement.
  it('identifies a line by its adapter, not by the venue id it carries', () => {
    expect(getOemsOrderObjectId(orderLine({ id: 'line-x', orderId: 'order-9' }))).toBe('line-x');
    expect(getOemsPositionObjectId(positionLine({ id: 'line-y', positionId: 'position-9' }))).toBe('line-y');
  });

  it('is unmoved by the venue re-keying an order mid-flight', () => {
    const before = orderLine({ id: 'line-x', orderId: 'venue-1' });
    const after = orderLine({ id: 'line-x', orderId: 'venue-2' });
    expect(getOemsOrderObjectId(after)).toBe(getOemsOrderObjectId(before));
  });
});

// A bracket the user has just dragged into existence has nowhere else to live.
// The native copy of this returned early when `brackets` was null and dropped
// the optimistic price, so dragging a stop onto a position that had none drew
// nothing until the exchange echoed back.
describe('applyOemsBracketActionState', () => {
  it('materializes brackets for an optimistic stop on a line that had none', () => {
    expect(applyOemsBracketActionState(null, { stopLoss: 59_000 })).toEqual({ stopLoss: 59_000 });
  });

  it('materializes brackets for an optimistic take profit too', () => {
    expect(applyOemsBracketActionState(null, { takeProfit: 71_000 })).toEqual({ takeProfit: 71_000 });
  });

  it('leaves a bracketless line alone when there is nothing optimistic to show', () => {
    expect(applyOemsBracketActionState(null, { price: 100 })).toBeNull();
  });

  it('keeps the bracket it was not asked about', () => {
    expect(applyOemsBracketActionState({ takeProfit: 71_000 }, { stopLoss: 59_000 })).toEqual({
      takeProfit: 71_000,
      stopLoss: 59_000,
    });
  });
});

describe('applyOems*ActionState with no existing brackets', () => {
  it('shows a dragged stop on an order whose brackets were null', () => {
    const manager = pendingManager();
    manager.startAction({
      objectType: 'order',
      objectId: 'order-1',
      kind: 'orderSlMove',
      originalState: { price: 100 },
      optimisticState: { price: 100, stopLoss: 59_000 },
      callback: () => new Promise<never>(() => {}),
    });

    expect(applyOemsOrderActionState(orderLine(), manager).brackets).toEqual({ stopLoss: 59_000 });
  });

  it('shows a dragged stop on a position whose brackets were null', () => {
    const manager = pendingManager();
    manager.startAction({
      objectType: 'position',
      objectId: 'position-1',
      kind: 'positionSlMove',
      originalState: { price: 100 },
      optimisticState: { price: 100, stopLoss: 59_000 },
      callback: () => new Promise<never>(() => {}),
    });

    expect(applyOemsPositionActionState(positionLine(), manager).brackets).toEqual({ stopLoss: 59_000 });
  });

  it('clears actionState on a line with nothing in flight', () => {
    expect(applyOemsOrderActionState(orderLine(), pendingManager()).actionState).toBeUndefined();
  });
});

// TEAL-453: a line with nothing in flight keeps its identity, so the geometry and scene memos
// keyed on it hold across every snapshot.
describe('applyOems*ActionState identity', () => {
  it('hands back the line itself when it has no action', () => {
    const order = orderLine();
    const position = positionLine();
    expect(applyOemsOrderActionState(order, pendingManager())).toBe(order);
    expect(applyOemsPositionActionState(position, pendingManager())).toBe(position);
  });

  it('still clears a stale actionState, and another line in flight changes nothing here', () => {
    const manager = pendingManager();
    manager.startAction({
      objectType: 'order',
      objectId: 'order-2',
      kind: 'orderMove',
      originalState: { price: 100 },
      optimisticState: { price: 101 },
      callback: () => new Promise<never>(() => {}),
    });
    const settled = orderLine();
    expect(applyOemsOrderActionState(settled, manager)).toBe(settled);

    const stale = orderLine({
      actionState: { kind: 'orderMove', isPending: true, isAwaitingCallback: true, isAwaitingConfirmation: false },
    });
    const cleared = applyOemsOrderActionState(stale, manager);
    expect(cleared).not.toBe(stale);
    expect(cleared.actionState).toBeUndefined();

    const moving = applyOemsOrderActionState(orderLine({ id: 'order-2' }), manager);
    expect(moving.price).toBe(101);
    expect(moving.actionState?.isAwaitingCallback).toBe(true);
  });
});

describe('confirmOemsOrderLineSnapshots', () => {
  const startMove = (manager: OemsActionManager<OemsTradingLineState>, callback: () => Promise<void>) =>
    manager.startAction({
      objectType: 'order',
      objectId: 'order-1',
      kind: 'orderMove',
      originalState: { price: 100, visible: true },
      optimisticState: { price: 101, visible: true },
      callback,
    });

  // A host that retires the adapter on an amend instead of re-pointing it takes
  // the object away from under the action. Held to the timeout, the line it was
  // replaced by inherited nothing but the pending state stayed on the books.
  it('abandons a move whose line left the snapshot', async () => {
    const settled: string[] = [];
    const manager = new OemsActionManager<OemsTradingLineState>({
      onSettle: (settlement) => settled.push(settlement.status),
    });
    startMove(manager, () => Promise.resolve());
    await Promise.resolve();
    await Promise.resolve();

    confirmOemsOrderLineSnapshots(manager, []);

    expect(settled).toEqual(['abandoned']);
    expect(manager.getAction('order', 'order-1')).toBeNull();
  });

  it('still reads a departure as confirmation for a cancel', async () => {
    const settled: string[] = [];
    const manager = new OemsActionManager<OemsTradingLineState>({
      onSettle: (settlement) => settled.push(settlement.status),
    });
    manager.startAction({
      objectType: 'order',
      objectId: 'order-1',
      kind: 'orderCancel',
      originalState: { price: 100, visible: true },
      optimisticState: { price: 100, visible: true },
      confirmsRemoved: true,
      callback: () => Promise.resolve(),
    });
    await Promise.resolve();
    await Promise.resolve();

    confirmOemsOrderLineSnapshots(manager, []);

    expect(settled).toEqual(['confirmed']);
  });

  // A host is free to clear its lines and re-add them in one pass; that must not
  // cancel a round trip that is still in the air.
  it('leaves a move whose callback has not resolved alone', () => {
    const manager = new OemsActionManager<OemsTradingLineState>();
    startMove(manager, () => new Promise<never>(() => {}));

    confirmOemsOrderLineSnapshots(manager, []);

    expect(manager.getAction('order', 'order-1')).not.toBeNull();
  });
});

// The host's line keeps its adapter and loses a TP or SL the chart is still showing at its own guess.
describe('a TP or SL the host removes while an action waits for its echo', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const kinds = {
    order: {
      line: (brackets: object | null) => orderLine({ brackets } as Partial<OrderLineRenderData>),
      confirm: confirmOemsOrderLineSnapshots,
      apply: applyOemsOrderActionState,
    },
    position: {
      line: (brackets: object | null) => positionLine({ brackets } as Partial<PositionLineRenderData>),
      confirm: confirmOemsPositionLineSnapshots,
      apply: applyOemsPositionActionState,
    },
  } as const;
  const start = (objectType: 'order' | 'position', kind: 'TpMove' | 'SlMove' | 'Move', change: object) => {
    const settled: string[] = [];
    const manager = pendingManager(settled);
    let answer = (): void => {};
    manager.startAction({
      objectType,
      objectId: `${objectType}-1`,
      kind: `${objectType}${kind}` as 'orderTpMove',
      originalState: { price: 100, takeProfit: 110, stopLoss: 90, visible: true },
      optimisticState: { price: 100, takeProfit: 110, stopLoss: 90, visible: true, ...change },
      callback: () => new Promise<void>((resolve) => (answer = resolve)),
    });
    const { line, confirm, apply } = kinds[objectType];
    return {
      answer: async () => {
        answer();
        await vi.advanceTimersByTimeAsync(0);
      },
      show: (brackets: object | null) => confirm(manager, [line(brackets)] as never),
      drawn: (brackets: object | null) => apply(line(brackets) as never, manager),
      pending: () => manager.getActions().length > 0,
      settled,
    };
  };

  it.each(['order', 'position'] as const)('drops a moved TP of an %s after a short wait', async (objectType) => {
    const action = start(objectType, 'TpMove', { takeProfit: 120 });
    await action.answer();
    action.show({ stopLoss: 90 });
    expect(action.drawn({ stopLoss: 90 }).actionState?.removedBrackets).toEqual(['tp']);
    await vi.advanceTimersByTimeAsync(OEMS_REMOVED_BRACKET_WAIT_MS - 1);
    expect(action.drawn({ stopLoss: 90 }).brackets).toEqual({ takeProfit: 120, stopLoss: 90 });
    await vi.advanceTimersByTimeAsync(1);
    expect(action.settled).toEqual(['abandoned']);
    expect(action.drawn({ stopLoss: 90 }).brackets).toEqual({ stopLoss: 90 });
  });

  it('reports a callback that never answered as timed out, though its TP is gone', async () => {
    const action = start('order', 'TpMove', { takeProfit: 120 });
    action.show({ stopLoss: 90 });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(action.settled).toEqual(['timedOut']);
  });

  it('counts the wait from the answer when the SL left before it', async () => {
    const action = start('order', 'SlMove', { stopLoss: 80 });
    action.show({ takeProfit: 110 });
    await vi.advanceTimersByTimeAsync(OEMS_REMOVED_BRACKET_WAIT_MS * 2);
    expect(action.pending()).toBe(true);
    await action.answer();
    expect(action.drawn({ takeProfit: 110 }).actionState?.removedBrackets).toEqual(['sl']);
    await vi.advanceTimersByTimeAsync(OEMS_REMOVED_BRACKET_WAIT_MS);
    expect(action.pending()).toBe(false);
  });

  it('keeps a move whose amend is a cancel and a place', async () => {
    const action = start('order', 'TpMove', { takeProfit: 120 });
    await action.answer();
    action.show({ stopLoss: 90 });
    await vi.advanceTimersByTimeAsync(OEMS_REMOVED_BRACKET_WAIT_MS - 1);
    action.show({ takeProfit: 110, stopLoss: 90 });
    expect(action.drawn({ takeProfit: 110, stopLoss: 90 }).actionState?.removedBrackets).toBeUndefined();
    await vi.advanceTimersByTimeAsync(OEMS_REMOVED_BRACKET_WAIT_MS * 2);
    expect(action.pending()).toBe(true);
    action.show({ takeProfit: 120, stopLoss: 90 });
    expect(action.pending()).toBe(false);
  });

  it('still gives up at the first deadline once the bracket is back', async () => {
    const action = start('order', 'TpMove', { takeProfit: 120 });
    await action.answer();
    action.show(null);
    await vi.advanceTimersByTimeAsync(1_000);
    action.show({ takeProfit: 110, stopLoss: 90 });
    await vi.advanceTimersByTimeAsync(28_999);
    expect(action.pending()).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(action.pending()).toBe(false);
  });

  it('never draws a removed TP that the waiting action did not move, and confirms without it', async () => {
    const action = start('order', 'Move', { price: 105 });
    await action.answer();
    action.show({ stopLoss: 90 });
    expect(action.pending()).toBe(true);
    expect(action.drawn({ stopLoss: 90 })).toMatchObject({ price: 105, brackets: { stopLoss: 90 } });
    expect(action.drawn({ stopLoss: 90 }).brackets?.takeProfit).toBeUndefined();
    const sl = start('order', 'SlMove', { stopLoss: 80 });
    await sl.answer();
    sl.show({ stopLoss: 80 });
    expect(sl.pending()).toBe(false);
  });
});

// Each move starts from the host's own line, which has yet to show the one before it.
describe('a second change to a line whose first is still waiting for its echo', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  type Shown = { price?: number; takeProfit?: number; stopLoss?: number };
  const HOST = { price: 100, takeProfit: 110, stopLoss: 90 };
  const kinds = {
    order: { line: orderLine, confirm: confirmOemsOrderLineSnapshots, apply: applyOemsOrderActionState },
    position: { line: positionLine, confirm: confirmOemsPositionLineSnapshots, apply: applyOemsPositionActionState },
  } as const;

  const setup = (objectType: 'order' | 'position') => {
    const settled: string[] = [];
    const manager = new OemsActionManager<OemsTradingLineState>({
      priceTolerance: () => 0.1,
      onSettle: ({ action, status }) => settled.push(`${action.kind} ${status}`),
    });
    const { line, confirm, apply } = kinds[objectType];
    let shown: Shown = HOST;
    const hostLine = () => {
      const { price, ...brackets } = shown;
      return line({ price, brackets } as never);
    };
    const show = (next: Shown) => {
      shown = next;
      confirm(manager, [hostLine()] as never);
    };
    const start = (kind: 'Move' | 'TpMove' | 'SlMove' | 'Cancel' | 'Click', change: Shown, result?: Promise<unknown>) =>
      manager.startAction({
        objectType,
        objectId: `${objectType}-1`,
        kind: kind === 'Click' ? 'tpClick' : (`${objectType}${kind}` as 'orderMove'),
        originalState: { ...shown, visible: true },
        optimisticState: { ...shown, visible: true, ...change },
        confirmsRemoved: kind === 'Cancel',
        callback: () => (result ?? Promise.resolve()) as Promise<void>,
      });
    const answered = async (...args: Parameters<typeof start>) => {
      expect(start(...args).accepted).toBe(true);
      await vi.advanceTimersByTimeAsync(0);
    };
    const drawn = () => {
      const { price, brackets, actionState } = apply(hostLine() as never, manager);
      return { price, ...brackets, pending: actionState?.isPending ?? false };
    };
    return { manager, settled, show, start, answered, drawn };
  };

  it.each(['order', 'position'] as const)('keeps the moved TP of an %s when its SL moves next', async (objectType) => {
    const f = setup(objectType);
    await f.answered('TpMove', { takeProfit: 120 });
    f.start('SlMove', { stopLoss: 80 });
    expect(f.drawn()).toEqual({ price: 100, takeProfit: 120, stopLoss: 80, pending: true });
    await vi.advanceTimersByTimeAsync(0);

    f.show({ ...HOST, takeProfit: 120 });
    expect(f.settled).toEqual([`${objectType}TpMove confirmed`]);
    expect(f.drawn()).toEqual({ price: 100, takeProfit: 120, stopLoss: 80, pending: true });

    f.show({ ...HOST, takeProfit: 120, stopLoss: 80 });
    expect(f.settled).toEqual([`${objectType}TpMove confirmed`, `${objectType}SlMove confirmed`]);
    expect(f.drawn().pending).toBe(false);
  });

  it('confirms the SL on its own price, and still waits for the TP', async () => {
    const f = setup('position');
    await f.answered('TpMove', { takeProfit: 120 });
    await f.answered('SlMove', { stopLoss: 80 });
    f.show({ ...HOST, stopLoss: 80 });
    expect(f.settled).toEqual(['positionSlMove confirmed']);
    // Drawn where the trader put it, but the line's own buttons don't wait for it.
    expect(f.drawn()).toEqual({ price: 100, takeProfit: 120, stopLoss: 80, pending: false });
    f.show({ ...HOST, takeProfit: 120, stopLoss: 80 });
    expect(f.settled).toEqual(['positionSlMove confirmed', 'positionTpMove confirmed']);
  });

  it('puts back only the SL when its move fails', async () => {
    const f = setup('position');
    await f.answered('TpMove', { takeProfit: 120 });
    await f.answered('SlMove', { stopLoss: 80 }, Promise.reject(new Error('refused')));
    expect(f.settled).toEqual(['positionSlMove failed']);
    expect(f.drawn()).toEqual({ price: 100, takeProfit: 120, stopLoss: 90, pending: false });
  });

  it('gives each move its own deadline', async () => {
    const f = setup('order');
    await f.answered('TpMove', { takeProfit: 120 });
    await vi.advanceTimersByTimeAsync(20_000);
    await f.answered('SlMove', { stopLoss: 80 });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(f.settled).toEqual(['orderTpMove timedOut']);
    expect(f.drawn()).toEqual({ price: 100, takeProfit: 110, stopLoss: 80, pending: true });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(f.settled).toEqual(['orderTpMove timedOut', 'orderSlMove timedOut']);
    expect(f.drawn()).toEqual({ ...HOST, pending: false });
  });

  it('replaces the earlier wait for the same price, across a move of another', async () => {
    const f = setup('order');
    await f.answered('TpMove', { takeProfit: 120 });
    await f.answered('Move', { price: 105 });
    await f.answered('TpMove', { takeProfit: 125 });
    expect(f.settled).toEqual(['orderTpMove superseded']);
    expect(f.drawn()).toEqual({ price: 105, takeProfit: 125, stopLoss: 90, pending: true });
    f.show({ ...HOST, takeProfit: 120 });
    expect(f.drawn()).toMatchObject({ price: 105, takeProfit: 125 });
    f.show({ price: 105, takeProfit: 125, stopLoss: 90 });
    expect(f.manager.getActions()).toEqual([]);
  });

  // The host has yet to show the first move, so its own price is older than both.
  const MOVES = [
    ['order', 'Move', 'price', 105, 107],
    ['order', 'TpMove', 'takeProfit', 120, 125],
    ['position', 'SlMove', 'stopLoss', 80, 85],
  ] as const;

  it.each(MOVES)(
    'goes back to the first %s%s when the second is refused',
    async (objectType, kind, field, first, second) => {
      const f = setup(objectType);
      await f.answered(kind, { [field]: first });
      f.start(kind, { [field]: second }, Promise.resolve(false));
      expect(f.drawn()).toEqual({ ...HOST, [field]: second, pending: true });
      await vi.advanceTimersByTimeAsync(0);
      expect(f.drawn()).toEqual({ ...HOST, [field]: first, pending: false });
      expect(f.settled).toEqual([`${objectType}${kind} failed`]);
      f.show({ ...HOST, [field]: first });
      expect(f.settled).toEqual([`${objectType}${kind} failed`, `${objectType}${kind} confirmed`]);
      expect(f.manager.getActions()).toEqual([]);
    },
  );

  it('goes back to the first when the host refuses the second at once', async () => {
    const f = setup('order');
    await f.answered('TpMove', { takeProfit: 120 });
    const refuse = (callback: () => false) =>
      f.manager.startAction({
        objectType: 'order',
        objectId: 'order-1',
        kind: 'orderTpMove',
        originalState: { ...HOST, visible: true },
        optimisticState: { ...HOST, visible: true, takeProfit: 125 },
        callback,
      });
    expect(refuse(() => false).accepted).toBe(false);
    expect(f.drawn()).toEqual({ ...HOST, takeProfit: 120, pending: false });
    refuse(() => {
      throw new Error('refused');
    });
    expect(f.drawn()).toMatchObject({ takeProfit: 120 });
    expect(f.settled).toEqual([]);
  });

  it('gives up the first only once the second is accepted', async () => {
    const f = setup('order');
    let answer = (): void => {};
    await f.answered('TpMove', { takeProfit: 120 });
    f.start('TpMove', { takeProfit: 125 }, new Promise<void>((resolve) => (answer = resolve)));
    await vi.advanceTimersByTimeAsync(0);
    expect(f.settled).toEqual([]);
    answer();
    await vi.advanceTimersByTimeAsync(0);
    expect(f.settled).toEqual(['orderTpMove superseded']);
    expect(f.drawn()).toMatchObject({ takeProfit: 125, pending: true });
  });

  it.each(MOVES)('gives up the first %s%s too when the host shows the second before its answer', async (...move) => {
    const [objectType, kind, field, first, second] = move;
    const f = setup(objectType);
    let answer = (): void => {};
    await f.answered(kind, { [field]: first });
    f.start(kind, { [field]: second }, new Promise<void>((resolve) => (answer = resolve)));
    f.show({ ...HOST, [field]: second });
    expect(f.settled).toEqual([`${objectType}${kind} superseded`, `${objectType}${kind} confirmed`]);
    expect(f.drawn()).toEqual({ ...HOST, [field]: second, pending: false });
    answer();
    await vi.advanceTimersByTimeAsync(0);
    expect(f.drawn()).toEqual({ ...HOST, [field]: second, pending: false });
    expect(f.manager.getActions()).toEqual([]);
  });

  it('never draws the middle one of three moves once the host shows the last', async () => {
    const f = setup('order');
    await f.answered('TpMove', { takeProfit: 120 });
    await f.answered('TpMove', { takeProfit: 125 });
    await f.answered('TpMove', { takeProfit: 120 });
    f.show({ ...HOST, takeProfit: 120 });
    expect(f.drawn()).toMatchObject({ takeProfit: 120 });
    // It may be the first one's echo. None follows, so it was the last.
    await vi.advanceTimersByTimeAsync(OEMS_STALE_ECHO_WAIT_MS);
    expect(f.drawn()).toEqual({ ...HOST, takeProfit: 120, pending: false });
    expect(f.manager.getActions()).toEqual([]);
  });

  describe('a third move, back to the price of the first', () => {
    const backToFirst = async () => {
      const f = setup('order');
      await f.answered('TpMove', { takeProfit: 120 });
      await f.answered('TpMove', { takeProfit: 125 });
      let answer = (_result?: false): void => {};
      f.start('TpMove', { takeProfit: 120 }, new Promise((resolve) => (answer = resolve)));
      const reply = async (result?: false) => {
        answer(result);
        await vi.advanceTimersByTimeAsync(0);
      };
      return { ...f, reply };
    };

    it.each(['before', 'after'])(
      'stays where it was dropped while the echoes come in (%s its answer)',
      async (when) => {
        const f = await backToFirst();
        if (when === 'after') await f.reply();
        for (const takeProfit of [110, 120, 120, 125]) {
          f.show({ ...HOST, takeProfit });
          expect(f.drawn()).toEqual({ ...HOST, takeProfit: 120, pending: true });
        }
        f.show({ ...HOST, takeProfit: 120 });
        expect(f.drawn()).toEqual({ ...HOST, takeProfit: 120, pending: false });
        if (when === 'before') await f.reply();
        expect(f.manager.getActions()).toEqual([]);
      },
    );

    it('goes back to the second when it is refused', async () => {
      const f = await backToFirst();
      f.show({ ...HOST, takeProfit: 120 });
      await f.reply(false);
      expect(f.drawn()).toEqual({ ...HOST, takeProfit: 125, pending: false });
    });

    it('has its whole deadline while the host shows none of them', async () => {
      const f = await backToFirst();
      await f.reply();
      f.show(HOST);
      await vi.advanceTimersByTimeAsync(OEMS_STALE_ECHO_WAIT_MS * 3);
      expect(f.drawn()).toEqual({ ...HOST, takeProfit: 120, pending: true });
    });
  });

  // Two prices a tick apart count as one, as the exchange rounds what it is sent.
  describe('a move of one tick', () => {
    const nudge = (takeProfit: number) => {
      const f = setup('order');
      let answer = (_result?: false): void => {};
      f.start('TpMove', { takeProfit }, new Promise((resolve) => (answer = resolve)));
      const reply = async (result?: false) => {
        answer(result);
        await vi.advanceTimersByTimeAsync(0);
      };
      return { ...f, reply };
    };

    it('does not take the old price for the answer', async () => {
      const f = nudge(110.1);
      f.show(HOST);
      expect(f.drawn()).toEqual({ ...HOST, takeProfit: 110.1, pending: true });
      expect(f.start('TpMove', { takeProfit: 130 }).accepted).toBe(false);
      await f.reply();
      f.show(HOST);
      expect(f.drawn()).toMatchObject({ takeProfit: 110.1 });
      f.show({ ...HOST, takeProfit: 110.1 });
      expect(f.settled).toEqual(['orderTpMove confirmed']);
    });

    it('goes back when it is refused', async () => {
      const f = nudge(110.1);
      f.show(HOST);
      await f.reply(false);
      expect(f.settled).toEqual(['orderTpMove failed']);
      expect(f.drawn()).toEqual({ ...HOST, pending: false });
    });

    it('waits only a moment after its answer, as the exchange may have rounded it away', async () => {
      const f = nudge(110.04);
      await f.reply();
      f.show(HOST);
      await vi.advanceTimersByTimeAsync(OEMS_STALE_ECHO_WAIT_MS);
      expect(f.settled).toEqual(['orderTpMove confirmed']);
    });

    it('keeps the line until the answer when it was dropped where it was, and no longer', async () => {
      const f = nudge(110);
      f.show(HOST);
      expect(f.start('TpMove', { takeProfit: 130 }).accepted).toBe(false);
      await f.reply();
      expect(f.settled).toEqual(['orderTpMove confirmed']);
    });

    it('follows another of one tick', async () => {
      const f = setup('order');
      await f.answered('TpMove', { takeProfit: 110.1 });
      await f.answered('TpMove', { takeProfit: 110.2 });
      for (const takeProfit of [110, 110.1]) {
        f.show({ ...HOST, takeProfit });
        expect(f.drawn()).toEqual({ ...HOST, takeProfit: 110.2, pending: true });
      }
      f.show({ ...HOST, takeProfit: 110.2 });
      expect(f.manager.getActions()).toEqual([]);
    });
  });

  it('keeps an earlier move of another price when the host shows a later one first', async () => {
    const f = setup('order');
    await f.answered('SlMove', { stopLoss: 80 });
    await f.answered('TpMove', { takeProfit: 120 });
    f.start('TpMove', { takeProfit: 125 }, new Promise(() => {}));
    f.show({ ...HOST, takeProfit: 125 });
    expect(f.settled).toEqual(['orderTpMove superseded', 'orderTpMove confirmed']);
    expect(f.drawn()).toEqual({ ...HOST, takeProfit: 125, stopLoss: 80, pending: false });
  });

  it('names a removed TP once, though two of its moves wait', async () => {
    const f = setup('order');
    await f.answered('TpMove', { takeProfit: 120 });
    f.start('TpMove', { takeProfit: 125 }, new Promise(() => {}));
    const { stopLoss, price } = HOST;
    f.show({ price, stopLoss });
    const line = orderLine({ price, brackets: { stopLoss } } as never);
    expect(applyOemsOrderActionState(line, f.manager).actionState?.removedBrackets).toEqual(['tp']);
  });

  describe('dragged back to the price the host still shows', () => {
    const dragBack = async () => {
      const f = setup('order');
      let answer = (_result?: false): void => {};
      await f.answered('TpMove', { takeProfit: 120 });
      f.start('TpMove', { takeProfit: 110 }, new Promise((resolve) => (answer = resolve)));
      const reply = async (result?: false) => {
        answer(result);
        await vi.advanceTimersByTimeAsync(0);
      };
      return { ...f, reply };
    };

    it('does not take that old price for the answer', async () => {
      const f = await dragBack();
      f.show(HOST);
      expect(f.drawn()).toEqual({ ...HOST, pending: true });
      expect(f.start('SlMove', { stopLoss: 80 }).accepted).toBe(false);
      await f.reply();
      f.show(HOST);
      // The first move's echo: the line stays where it was dropped.
      f.show({ ...HOST, takeProfit: 120 });
      expect(f.drawn()).toEqual({ ...HOST, pending: true });
      f.show(HOST);
      expect(f.settled).toEqual(['orderTpMove superseded', 'orderTpMove confirmed']);
      expect(f.drawn()).toEqual({ ...HOST, pending: false });
    });

    it('goes back to the first when it is refused', async () => {
      const f = await dragBack();
      f.show(HOST);
      await f.reply(false);
      expect(f.drawn()).toEqual({ ...HOST, takeProfit: 120, pending: false });
    });

    it('is confirmed in either order of its answer and the echoes', async () => {
      const f = await dragBack();
      f.show({ ...HOST, takeProfit: 120 });
      expect(f.settled).toEqual(['orderTpMove confirmed']);
      f.show(HOST);
      expect(f.settled).toEqual(['orderTpMove confirmed', 'orderTpMove confirmed']);
      await f.reply();
      expect(f.manager.getActions()).toEqual([]);
    });

    it('does not take a TP that went and came back at that price for the answer', async () => {
      const f = await dragBack();
      const { price, stopLoss } = HOST;
      f.show({ price, stopLoss });
      f.show(HOST);
      expect(f.settled).toEqual([]);
      expect(f.drawn()).toEqual({ ...HOST, pending: true });
      await f.reply(false);
      expect(f.drawn()).toEqual({ ...HOST, takeProfit: 120, pending: false });
    });

    it('waits only a moment for a host that never shows the first', async () => {
      const f = await dragBack();
      await vi.advanceTimersByTimeAsync(OEMS_STALE_ECHO_WAIT_MS * 2);
      expect(f.drawn().pending).toBe(true);
      await f.reply();
      f.show(HOST);
      await vi.advanceTimersByTimeAsync(OEMS_STALE_ECHO_WAIT_MS - 1);
      expect(f.drawn().pending).toBe(true);
      await vi.advanceTimersByTimeAsync(1);
      expect(f.settled).toEqual(['orderTpMove superseded', 'orderTpMove confirmed']);
      expect(f.drawn()).toEqual({ ...HOST, pending: false });
    });

    it('has its whole deadline again once the first has shown', async () => {
      const f = await dragBack();
      await f.reply();
      f.show({ ...HOST, takeProfit: 120 });
      await vi.advanceTimersByTimeAsync(OEMS_STALE_ECHO_WAIT_MS * 2);
      expect(f.drawn()).toEqual({ ...HOST, pending: true });
      f.show(HOST);
      expect(f.drawn().pending).toBe(false);
    });
  });

  it('refuses another move while one has no answer', async () => {
    const f = setup('order');
    await f.answered('TpMove', { takeProfit: 120 });
    f.start('SlMove', { stopLoss: 80 }, new Promise(() => {}));
    expect(f.start('TpMove', { takeProfit: 125 })).toMatchObject({ accepted: false, reason: 'conflicting-action' });
    expect(f.drawn()).toMatchObject({ takeProfit: 120, stopLoss: 80 });
  });

  it('keeps the moved TP while a cancel waits, and lets the line go with both', async () => {
    const f = setup('order');
    await f.answered('TpMove', { takeProfit: 120 });
    await f.answered('Cancel', {});
    expect(f.drawn()).toMatchObject({ takeProfit: 120, pending: true });
    confirmOemsOrderLineSnapshots(f.manager, []);
    expect(f.settled).toEqual(['orderTpMove abandoned', 'orderCancel confirmed']);
    expect(f.manager.getActions()).toEqual([]);
  });

  it('draws, and does not wait for, what the host changes in a price the move left alone', async () => {
    const f = setup('order');
    await f.answered('SlMove', { stopLoss: 80 });
    f.show({ ...HOST, takeProfit: 115 });
    expect(f.drawn()).toEqual({ price: 100, takeProfit: 115, stopLoss: 80, pending: true });
    f.show({ ...HOST, takeProfit: 115, stopLoss: 80 });
    expect(f.settled).toEqual(['orderSlMove confirmed']);
  });

  it('lets a click go once it is answered, though the TP has moved since', async () => {
    const f = setup('order');
    let answer = (): void => {};
    await f.answered('TpMove', { takeProfit: 120 });
    f.start('Click', {}, new Promise<void>((resolve) => (answer = resolve)));
    f.show({ ...HOST, takeProfit: 120 });
    expect(f.settled).toEqual(['orderTpMove confirmed']);
    expect(f.start('SlMove', { stopLoss: 80 }).accepted).toBe(false);
    answer();
    await vi.advanceTimersByTimeAsync(0);
    f.show({ ...HOST, takeProfit: 120 });
    expect(f.drawn().pending).toBe(false);
  });

  it('gives up each removed TP or SL on its own', async () => {
    const f = setup('position');
    await f.answered('TpMove', { takeProfit: 120 });
    await f.answered('SlMove', { stopLoss: 80 });
    f.show({ price: 100, stopLoss: 90 });
    await vi.advanceTimersByTimeAsync(OEMS_REMOVED_BRACKET_WAIT_MS);
    expect(f.settled).toEqual(['positionTpMove abandoned']);
    expect(f.drawn()).toEqual({ price: 100, stopLoss: 80, pending: true });
  });

  it('names every removed TP and SL, so neither can be dragged', async () => {
    const f = setup('position');
    await f.answered('TpMove', { takeProfit: 120 });
    await f.answered('SlMove', { stopLoss: 80 });
    f.show({ price: 100 });
    const line = applyOemsPositionActionState(positionLine({ price: 100, brackets: {} }), f.manager);
    expect(line.actionState?.removedBrackets).toEqual(['tp', 'sl']);
    // Native reuses a line whose fields are identical to its last render's.
    const again = applyOemsPositionActionState(positionLine({ price: 100, brackets: {} }), f.manager);
    expect(again.actionState?.removedBrackets).toBe(line.actionState?.removedBrackets);
  });
});
