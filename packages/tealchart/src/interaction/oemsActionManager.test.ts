import { describe, expect, it, vi } from 'vitest';

import { createOemsStateEquals, OemsActionManager, OemsActionRefusedError } from './oemsActionManager';

describe('createOemsStateEquals', () => {
  // We send the price the user dragged to; the exchange rounds it to its own
  // tick and confirms a fraction away. Comparing exactly, the confirmation
  // never lands and the optimistic overlay sits beside the real order until the
  // action times out 30s later.
  it('confirms a price the exchange rounded to its tick', () => {
    const equals = createOemsStateEquals<{ stopLoss?: number }>(() => 0.5);

    expect(equals({ stopLoss: 59_370.8 }, { stopLoss: 59_370.5 })).toBe(true);
  });

  it('still rejects a genuinely different price', () => {
    const equals = createOemsStateEquals<{ stopLoss?: number }>(() => 0.5);

    expect(equals({ stopLoss: 59_370.8 }, { stopLoss: 59_120.0 })).toBe(false);
  });

  it('scales the tolerance with the price when no tick is known', () => {
    const equals = createOemsStateEquals<{ price?: number }>();

    expect(equals({ price: 60_000 }, { price: 60_000.4 })).toBe(true);
    expect(equals({ price: 3.27 }, { price: 3.2701 })).toBe(false);
  });

  // The relative figure stands in for an unknown tick; it must not widen a
  // known one, or a nudge the exchange has not acted on yet reads as confirmed.
  it('does not widen a known tick with the relative fallback', () => {
    const equals = createOemsStateEquals<{ price?: number }>(() => 0.1);

    expect(equals({ price: 120_000 }, { price: 120_001.2 })).toBe(false);
    expect(equals({ price: 120_000 }, { price: 120_000.1 })).toBe(true);
  });

  // A missing or malformed tick must not silently disable confirmation.
  it('falls back to the relative figure when the tick is not a usable number', () => {
    const equals = createOemsStateEquals<{ price?: number }>(() => Number.NaN);

    expect(equals({ price: 60_000 }, { price: 60_000.4 })).toBe(true);
  });

  it('compares everything that is not a price exactly', () => {
    const equals = createOemsStateEquals<{ partialPercent?: number; visible?: boolean }>(() => 100);

    expect(equals({ visible: true }, { visible: false })).toBe(false);
    expect(equals({ partialPercent: 75 }, { partialPercent: 74 })).toBe(false);
  });

  it('ignores undefined expectations, as the exact comparison did', () => {
    const equals = createOemsStateEquals<{ price?: number; stopLoss?: number }>(() => 0.5);

    expect(equals({ price: undefined, stopLoss: 100 }, { price: 5, stopLoss: 100 })).toBe(true);
  });
});

describe('OemsActionManager price confirmation', () => {
  it('settles an action whose confirmation came back tick-rounded', () => {
    const settled: string[] = [];
    const manager = new OemsActionManager<{ stopLoss?: number }>({
      priceTolerance: () => 0.5,
      onSettle: (settlement) => settled.push(settlement.status),
    });

    manager.startAction({
      objectType: 'position',
      objectId: 'position-btc',
      kind: 'positionSlMove',
      originalState: { stopLoss: 58_000 },
      optimisticState: { stopLoss: 59_370.8 },
      callback: () => new Promise<never>(() => {}),
    });

    expect(manager.confirmState('position', 'position-btc', { stopLoss: 59_370.5 })).toBe(true);
    expect(settled).toEqual(['confirmed']);
  });
});

describe('OemsActionManager object ownership', () => {
  const start = (manager: OemsActionManager<{ price?: number }>, callback: () => Promise<void>) =>
    manager.startAction({
      objectType: 'order',
      objectId: 'line-1',
      kind: 'orderMove',
      originalState: { price: 100 },
      optimisticState: { price: 101 },
      callback,
    });

  it('refuses a second action while the first callback is still in flight', () => {
    const manager = new OemsActionManager<{ price?: number }>();
    start(manager, () => new Promise<never>(() => {}));

    const second = start(manager, () => new Promise<never>(() => {}));

    expect(second.accepted).toBe(false);
    expect(second.reason).toBe('conflicting-action');
  });

  // The drag that used to do nothing: the venue had already answered, so the
  // object was held only by a confirmation that might never match.
  it('starts beside an action that is only waiting for the venue to echo, and supersedes it once accepted', async () => {
    const settled: string[] = [];
    const manager = new OemsActionManager<{ price?: number }>({
      onSettle: (settlement) => settled.push(settlement.status),
    });
    start(manager, () => Promise.resolve());
    await Promise.resolve();
    await Promise.resolve();

    let accept = (): void => {};
    const second = start(manager, () => new Promise<void>((resolve) => (accept = resolve)));

    expect(second.accepted).toBe(true);
    expect(settled).toEqual([]);
    expect(manager.getAction('order', 'line-1')).toBe(second.action);
    accept();
    await Promise.resolve();
    await Promise.resolve();
    expect(settled).toEqual(['superseded']);
    expect(manager.getActions()).toEqual([second.action]);
  });

  it('abandons an action whose object left the chart, but never one mid-callback', async () => {
    const settled: string[] = [];
    const manager = new OemsActionManager<{ price?: number }>({
      onSettle: (settlement) => settled.push(settlement.status),
    });
    start(manager, () => new Promise<never>(() => {}));

    expect(manager.abandon('order', 'line-1')).toBe(false);
    expect(settled).toEqual([]);

    const manager2 = new OemsActionManager<{ price?: number }>({
      onSettle: (settlement) => settled.push(settlement.status),
    });
    start(manager2, () => Promise.resolve());
    await Promise.resolve();
    await Promise.resolve();

    expect(manager2.abandon('order', 'line-1')).toBe(true);
    expect(settled).toEqual(['abandoned']);
    expect(manager2.getAction('order', 'line-1')).toBeNull();
  });
});

describe('OemsActionManager removal ownership', () => {
  // The click gates cannot be relied on here: native reads action state off the
  // raw snapshot, where it is never set, so the manager is the only guard.
  it('never supersedes a cancel, however long the venue takes to drop the line', async () => {
    const submitted = vi.fn(() => Promise.resolve());
    const manager = new OemsActionManager<{ price?: number }>();
    const args = {
      objectType: 'order' as const,
      objectId: 'line-1',
      kind: 'orderCancel' as const,
      originalState: { price: 100 },
      optimisticState: { price: 100 },
      confirmsRemoved: true,
      callback: submitted,
    };
    manager.startAction(args);
    await Promise.resolve();
    await Promise.resolve();

    const second = manager.startAction(args);

    expect(second.accepted).toBe(false);
    expect(second.reason).toBe('conflicting-action');
    expect(submitted).toHaveBeenCalledTimes(1);
  });
});

// TEAL-232: a failure only the chart saw reached nobody. The line snapped back and the trader
// was given no reason. The host hears of it through `onActionFailed`; what the host's own
// callback reports (`false`, a rejection) stays the host's to show.
describe('OemsActionManager failure channel', () => {
  const start = (manager: OemsActionManager, callback: () => unknown) =>
    manager.startAction({
      objectType: 'order',
      objectId: 'order-1',
      kind: 'orderCancel',
      originalState: { visible: true },
      confirmsRemoved: true,
      callback: callback as () => undefined,
    });

  it('reports a host callback that throws, with its error', () => {
    const onActionFailed = vi.fn();
    const manager = new OemsActionManager({ onActionFailed });
    const error = new Error('Order not found');

    const result = start(manager, () => {
      throw error;
    });

    expect(result).toMatchObject({ accepted: false, reason: 'callback-failed', error });
    expect(onActionFailed).toHaveBeenCalledExactlyOnceWith({
      objectType: 'order',
      objectId: 'order-1',
      kind: 'orderCancel',
      reason: 'threw',
      error,
    });
    manager.dispose();
  });

  it('reports a chart refusal as refused, not as a host failure', () => {
    const onActionFailed = vi.fn();
    const manager = new OemsActionManager({ onActionFailed });
    const error = new OemsActionRefusedError('refused');

    start(manager, () => {
      throw error;
    });

    expect(onActionFailed).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ reason: 'refused', error }));
    manager.dispose();
  });

  it('leaves a host refusal and a host rejection to the host', async () => {
    const onActionFailed = vi.fn();
    const onSettle = vi.fn();
    const manager = new OemsActionManager({ onActionFailed, onSettle });

    start(manager, () => false);
    start(manager, () => Promise.reject(new Error('venue said no')));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(onSettle).toHaveBeenCalledWith(expect.objectContaining({ status: 'failed' }));
    expect(onActionFailed).not.toHaveBeenCalled();
    manager.dispose();
  });

  it('reports nothing for an action refused because another holds the object', () => {
    const onActionFailed = vi.fn();
    const manager = new OemsActionManager({ onActionFailed });
    start(manager, () => new Promise(() => {}));

    const second = start(manager, () => {
      throw new Error('never called');
    });

    expect(second.reason).toBe('conflicting-action');
    expect(onActionFailed).not.toHaveBeenCalled();
    manager.dispose();
  });

  it('keeps the refusal intact when the failure listener itself throws', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const manager = new OemsActionManager({
      onActionFailed: () => {
        throw new Error('listener broke');
      },
    });

    const result = start(manager, () => {
      throw new Error('host broke');
    });

    expect(result).toMatchObject({ accepted: false, completedSynchronously: true, reason: 'callback-failed' });
    expect(manager.getAction('order', 'order-1')).toBeNull();
    expect(error).toHaveBeenCalled();
    error.mockRestore();
    manager.dispose();
  });
});
