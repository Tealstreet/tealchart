// @vitest-environment node
/** A page opened before indicators were shared, in a room where someone shares them. It runs the code it had then. */
import type { UserDrawing } from '../drawings/types';
import type { FakeConnection } from '../test/fakeSharedRoom';
import type { ChangeMessage, SharedIndicator } from './protocol';
import type { SharedSessionEvent } from './SharedDrawingSession';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_USER_DRAWING_STYLE } from '../drawings/types';
import { FakeSharedRoom } from '../test/fakeSharedRoom';
import { SharedDrawingSession as OlderSession } from '../test/fixtures/sharedSessionBeforeIndicators';
import { IndicatorChart, indicatorOf } from '../test/sharedIndicatorChart';

const line = (id: string, price = 100, paneId = 'main'): UserDrawing => ({
  id,
  kind: 'horizontalLine',
  paneId,
  visible: true,
  locked: false,
  createdAt: 1,
  updatedAt: 1,
  style: DEFAULT_USER_DRAWING_STYLE,
  price,
});
const rsi = (id: string, parts: Partial<SharedIndicator> = {}): SharedIndicator => ({
  id,
  source: { type: 'builtin', id: 'rsi' },
  paneId: `pane:${id}`,
  visible: true,
  inputs: { input_Length: 14 },
  styles: [],
  ...parts,
});

class OlderPage {
  drawings: readonly UserDrawing[] = [];
  readonly events: SharedSessionEvent[] = [];
  readonly session: OlderSession;
  constructor(readonly connection: FakeConnection) {
    this.session = new OlderSession(
      {
        getMarket: () => 'TEST:BTCUSDT',
        getDrawings: () => this.drawings,
        getHeldDrawingIds: () => [],
        getSelectedDrawingIds: () => [],
        showDrawings: (drawings) => {
          this.drawings = drawings;
          this.session.handleChartChange();
        },
        onActiveChange: () => {},
        onOwnDrawingsChange: () => {},
        onViewOnlyChange: () => {},
        onUndoChange: () => {},
        getUnfinishedDrawing: () => null,
        showUnfinishedDrawings: () => {},
      },
      { transport: connection, onEvent: (event) => this.events.push(event) },
    ).connect();
  }
  edit(drawings: readonly UserDrawing[]): void {
    this.drawings = drawings;
    this.session.handleChartChange();
  }
  get ids(): string[] {
    return this.drawings.map(({ id }) => id);
  }
}

/** Someone whose page shares indicators, as messages only. */
class NewerMember {
  private _count = 0;
  constructor(readonly connection: FakeConnection) {
    connection.onMessage(() => {});
    connection.onStatus(() => {});
    connection.open();
    connection.send({ type: 'hello', v: 1, clientId: 'newer', can: ['indicators'] });
  }
  change(parts: Partial<ChangeMessage>): void {
    this.connection.send({ type: 'change', opId: `n${++this._count}`, upserts: [], deletes: [], ...parts });
  }
  put(indicator: SharedIndicator, baseRev = 0): void {
    this.change({ indicatorUpserts: [{ indicator, z: 'V', baseRev }] });
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_700_000_000_000);
});
afterEach(() => {
  vi.useRealTimers();
});
const settle = (ms = 1_000) => vi.advanceTimersByTime(ms);
const hellos = (room: FakeSharedRoom) => room.received.filter((message) => message.type === 'hello' && !message.can).length;

const start = () => {
  const room = new FakeSharedRoom();
  const newer = new NewerMember(room.join('newer', 'owner'));
  settle();
  const older = new OlderPage(room.join('older'));
  older.connection.open();
  settle();
  return { room, newer, older };
};
const priceIds = (room: FakeSharedRoom) => room.drawings.filter(({ paneId }) => paneId === 'main').map(({ id }) => id);

describe('a page from before indicators were shared', () => {
  it('stays in step through every kind of indicator change, without asking for the room again', () => {
    const { room, newer, older } = start();
    newer.put(rsi('r1'));
    newer.put(rsi('r1', { inputs: { input_Length: 7 } }), 1);
    newer.put(rsi('r1', { visible: false }), 1);
    newer.put(rsi('r1', { paneId: 'main' }), 1);
    newer.change({ upserts: [{ drawing: line('onPane', 50, 'pane:r1'), z: 'V', baseRev: 0 }] });
    newer.connection.send({ type: 'preview', drawing: line('onPane', 60, 'pane:r1') });
    settle();
    older.edit([line('mine')]);
    newer.change({ indicatorDeletes: [{ id: 'r1', baseRev: 1 }] });
    newer.change({ upserts: [{ drawing: line('theirs'), z: 'W', baseRev: 0 }] });
    settle();
    expect(room.state.seq).toBe(8);
    expect(older.ids.slice().sort()).toEqual(['mine', 'theirs']);
    expect([older.session.status, older.session.isSynced, hellos(room)]).toEqual(['open', true, 1]);
    expect(older.events.filter(({ type }) => type === 'ended' || type === 'rejected')).toEqual([]);
  });

  it('draws and undoes its own work only, while indicators change in between', () => {
    const { room, newer, older } = start();
    older.edit([line('a')]);
    newer.put(rsi('r1'));
    settle();
    older.edit([line('a', 200)]);
    newer.put(rsi('r1', { visible: false }), 2);
    settle();
    expect(older.session.undo()).toBe(true);
    newer.put(rsi('r2'));
    settle();
    expect(room.drawings).toMatchObject([{ id: 'a', price: 100 }]);
    expect([older.session.undo(), older.session.redo()]).toEqual([true, true]);
    settle();
    expect(priceIds(room)).toEqual(['a']);
    expect(room.state.indicators.size).toBe(2);
  });

  it('comes back after a break to a room with indicators, with the edit it made meanwhile', () => {
    const { room, newer, older } = start();
    older.edit([line('a')]);
    settle();
    older.connection.break();
    newer.put(rsi('r1'));
    newer.change({ upserts: [{ drawing: line('onPane', 50, 'pane:r1'), z: 'V', baseRev: 0 }] });
    older.edit([...older.drawings, line('offline')]);
    settle();
    older.connection.open();
    settle();
    expect(older.ids).toEqual(priceIds(room));
    expect(older.ids.slice().sort()).toEqual(['a', 'offline']);
    expect(older.session.isSynced).toBe(true);
  });

  it('gives a drawing another id when an indicator has it', () => {
    const { room, newer, older } = start();
    newer.put(rsi('same'));
    settle();
    older.edit([line('same')]);
    settle();
    expect([room.state.indicators.has('same'), room.drawings.length, older.ids]).toEqual([true, 1, priceIds(room)]);
    expect(older.ids[0]).not.toBe('same');
  });

  it('works beside a chart that shares its indicators, each seeing what it can', async () => {
    const settled = () => vi.advanceTimersByTimeAsync(1_000);
    const room = new FakeSharedRoom();
    const own = { indicators: [indicatorOf('rsi', 'r')], drawings: [line('a'), line('onPane', 50, 'pane:r')] };
    const ann = new IndicatorChart(room.join('ann', 'owner'), own, { shareOwnDrawings: true });
    ann.connection.open();
    await settled();
    const older = new OlderPage(room.join('older'));
    older.connection.open();
    await settled();
    expect([ann.drawingIds, older.ids]).toEqual([['a', 'onPane'], ['a']]);
    ann.edit('r', { isVisible: false });
    older.edit([...older.drawings, line('b')]);
    await settled();
    ann.remove('r');
    expect(older.session.undo()).toBe(true);
    await settled();
    ann.session.undo();
    await settled();
    expect([ann.ids, ann.drawingIds, older.ids]).toEqual([['r'], ['a', 'onPane'], ['a']]);
    expect([older.session.isSynced, hellos(room)]).toEqual([true, 1]);
    expect(older.events.filter(({ type }) => type === 'ended' || type === 'changedByOther')).toEqual([]);
  });

  it('ends as the room does through random work by both', () => {
    let seed = 7;
    const random = (limit: number) => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed % limit;
    };
    const { room, newer, older } = start();
    let made = 0;
    for (let round = 0; round < 400; round++) {
      const indicators = [...room.state.indicators.values()];
      const known = indicators[random(indicators.length || 1)];
      const pick = random(8);
      if (pick === 0 && indicators.length < 20) newer.put(rsi(`r${made++}`));
      else if (pick === 1 && known) newer.put({ ...known.indicator, visible: !known.indicator.visible }, known.rev);
      else if (pick === 2 && known) newer.change({ indicatorDeletes: [{ id: known.indicator.id, baseRev: known.rev }] });
      else if (pick === 3) {
        const paneId = random(2) ? 'main' : 'pane:r0';
        newer.change({ upserts: [{ drawing: line(`n${made++}`, random(500), paneId), z: 'V', baseRev: 0 }] });
      } else if (pick === 4) older.edit([...older.drawings, line(`o${made++}`, random(500))]);
      else if (pick === 5) older.edit(older.drawings.slice(1));
      else if (pick === 6) older.session.undo();
      else if (random(6) === 0) {
        older.connection.break();
        settle(random(50));
        older.connection.open();
      }
      if (random(2)) settle(random(300));
    }
    settle(20_000);
    expect(older.events.filter(({ type }) => type === 'ended')).toEqual([]);
    expect(older.session.isSynced).toBe(true);
    expect(older.ids).toEqual(priceIds(room));
  });
});
