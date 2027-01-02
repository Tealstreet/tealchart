// @vitest-environment node
import type { DrawingCoordinateSpace, UserDrawing, UserDrawingCommand, UserDrawingEditDrag } from '../drawings';
import type { FakeConnection, FakeNetwork } from '../test/fakeSharedRoom';
import type { SharedSessionEvent, SharedSessionOptions } from './SharedDrawingSession';

import { createUserDrawingState, dispatchUserDrawingCommand, getUserDrawingSelectionIds } from '../drawings';
import { DEFAULT_USER_DRAWING_STYLE } from '../drawings/types';
import { clearUserDrawingInput } from '../drawings/viewOnly';
import { FakeSharedRoom } from '../test/fakeSharedRoom';
import {
  applyChange,
  createSharedRoom,
  createSharedSnapshot,
  noteSharedPresence,
  SHARED_SESSION_LIMITS,
} from './protocol';
import { replaceShownDrawings } from '../drawings/shownDrawings';
import { mergeDrawingEdit, SharedDrawingSession } from './SharedDrawingSession';

const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const space: DrawingCoordinateSpace = {
  viewport: { startTime: 0, endTime: 1_000, priceMin: 0, priceMax: 1_000 },
  pane: { id: 'main', top: 0, bottom: 1_000, height: 1_000, yMin: 0, yMax: 1_000 },
  chartLeft: 0,
  chartRight: 1_000,
};
const trend = (id: string, price = 100, paneId = 'main'): UserDrawing => ({
  id,
  kind: 'trendLine',
  paneId,
  visible: true,
  locked: false,
  createdAt: 1,
  updatedAt: 1,
  style: DEFAULT_USER_DRAWING_STYLE,
  points: [
    { time: 100, price },
    { time: 200, price },
  ],
  extend: 'none',
});

/** A chart as the session sees it, on the real drawing commands. */
class Chart {
  state;
  drag: UserDrawingEditDrag | null = null;
  placedId: string | null = null;
  market = 'TEST:BTCUSDT';
  ownChanges = 0;
  unfinished: UserDrawing | null = null;
  othersUnfinished: readonly UserDrawing[] = [];
  viewOnly = false;
  readonly undoChanges: boolean[][] = [];
  shows = 0;
  readonly events: SharedSessionEvent[] = [];
  readonly session: SharedDrawingSession;

  constructor(
    readonly connection: FakeConnection,
    own: UserDrawing[] = [],
    options: Partial<SharedSessionOptions> = {},
  ) {
    this.state = createUserDrawingState({ drawings: own });
    const held = () => [
      ...(this.drag ? [this.drag.startDrawing, ...(this.drag.startDrawings ?? [])].map(({ id }) => id) : []),
      ...(this.placedId ? [this.placedId] : []),
    ];
    this.session = new SharedDrawingSession(
      {
        getMarket: () => this.market,
        getDrawings: () => this.state.drawings,
        getHeldDrawingIds: held,
        getSelectedDrawingIds: () => getUserDrawingSelectionIds(this.state.selection),
        showDrawings: (drawings) => {
          this.shows += 1;
          const ids = new Set(drawings.map(({ id }) => id));
          if (held().some((id) => !ids.has(id))) this.endDrag();
          this.state = replaceShownDrawings(this.state, drawings);
          this.session.handleChartChange();
        },
        getUnfinishedDrawing: () => this.unfinished,
        showUnfinishedDrawings: (drawings) => (this.othersUnfinished = drawings),
        onActiveChange: () => {},
        onOwnDrawingsChange: () => this.ownChanges++,
        onViewOnlyChange: (viewOnly) => {
          this.viewOnly = viewOnly;
          if (!viewOnly) return;
          this.drag = null;
          this.state = clearUserDrawingInput(this.state);
        },
        onUndoChange: () => this.undoChanges.push([this.session.canUndo, this.session.canRedo]),
      },
      { transport: connection, onEvent: (event) => this.events.push(event), ...options },
    ).connect();
  }

  do(command: UserDrawingCommand): void {
    this.state = dispatchUserDrawingCommand(this.state, command).state;
    this.session.handleChartChange();
  }
  add(drawing: UserDrawing): void {
    this.do({ type: 'add', drawing });
  }
  color(id: string, lineColor: string): void {
    this.do({ type: 'updateStyle', style: { lineColor }, options: { drawingId: id } });
  }
  remove(id: string): void {
    this.do({ type: 'delete', options: { drawingId: id } });
  }
  startDrag(id: string): void {
    const startDrawing = this.get(id)!;
    this.drag = {
      startDrawing,
      startPoint: { x: 0, y: 0 },
      selection: { drawingId: id },
      space,
    } as UserDrawingEditDrag;
    this.session.handleChartChange();
  }
  moveDrag(dx: number, dy: number): void {
    if (this.drag) this.do({ type: 'applyEditDrag', drag: this.drag, point: { x: dx, y: dy } });
  }
  endDrag(): void {
    this.drag = null;
    this.session.handleChartChange();
  }
  get(id: string): UserDrawing | undefined {
    return this.state.drawings.find((drawing) => drawing.id === id);
  }
  price(id: string): number | undefined {
    const drawing = this.get(id);
    return drawing?.kind === 'trendLine' ? drawing.points[0].price : undefined;
  }
  get ids(): string[] {
    return this.state.drawings.map(({ id }) => id);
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

/** Ann and Bob on one chart, with drawings `a` and `b` in the room. */
const startPair = (room = new FakeSharedRoom()) => {
  const ann = new Chart(room.join('ann', 'owner'), [trend('a'), trend('b', 300)], { shareOwnDrawings: true });
  ann.connection.open();
  settle();
  const bob = new Chart(room.join('bob'), [trend('mine', 5)]);
  bob.connection.open();
  settle();
  return { room, ann, bob };
};

describe('a shared drawing session', () => {
  it('shows the room, keeps the own drawings aside, and gives them back', () => {
    const { ann, bob } = startPair();
    expect(bob.ids).toEqual(['a', 'b']);
    expect(bob.session.ownDrawings.map(({ id }) => id)).toEqual(['mine']);
    bob.add(trend('c'));
    settle();
    expect(ann.ids).toEqual(['a', 'b', 'c']);
    bob.session.leave();
    expect(bob.ids).toEqual(['mine']);
    expect(bob.connection.isClosed).toBe(true);
    expect(bob.events.at(-1)).toEqual({ type: 'ended', reason: 'left' });
    expect([ann.ownChanges, bob.ownChanges]).toEqual([0, 0]);
  });

  it('takes remote edits without touching the tool, draft, selection or text edit', () => {
    const { ann, bob } = startPair();
    bob.do({ type: 'select', drawingId: 'b' });
    bob.do({ type: 'setActiveTool', tool: 'trendLine' });
    bob.do({
      type: 'handleInput',
      point: { paneId: 'main', anchor: { time: 1, price: 1 } },
      options: { createId: () => 'x' },
    });
    const textEdit = { drawingId: 'b', value: 'half', originalValue: '', startedAt: 1 };
    bob.state = { ...bob.state, textEdit, selection: { drawingId: 'b' } };
    const before = bob.state;
    expect(before.draft).not.toBeNull();
    ann.color('a', '#123456');
    settle();
    expect(bob.get('a')?.style.lineColor).toBe('#123456');
    expect({ ...bob.state, drawings: [] }).toEqual({ ...before, drawings: [] });
    ann.remove('b');
    settle();
    expect(bob.state).toMatchObject({ selection: null, textEdit: null, draft: before.draft });
  });

  it('keeps the objects of drawings that did not change', () => {
    const { ann, bob } = startPair();
    const [annB, bobB] = [ann.get('b'), bob.get('b')];
    ann.color('a', '#123456');
    const annA = ann.get('a');
    settle();
    expect([ann.get('a'), ann.get('b'), bob.get('b')]).toEqual([annA, annB, bobB]);
    expect(ann.get('a')).toBe(annA);
    expect(ann.get('b')).toBe(annB);
    expect(bob.get('b')).toBe(bobB);
  });

  it('lets a drag go on through a remote edit and puts its end on top of the newest version', () => {
    const { room, ann, bob } = startPair();
    bob.startDrag('a');
    bob.moveDrag(0, -50);
    ann.color('a', '#123456');
    settle();
    expect(bob.price('a')).toBe(150);
    bob.moveDrag(0, -60);
    bob.endDrag();
    settle();
    for (const chart of [ann, bob]) {
      expect(chart.price('a')).toBe(160);
      expect(chart.get('a')?.style.lineColor).toBe('#123456');
    }
    expect(room.received.filter(({ type }) => type === 'change')).toHaveLength(3);
  });

  it('shows a drag to the others while it lasts, and nothing of one that was given up', () => {
    const { room, ann, bob } = startPair();
    const { seq } = room.state;
    bob.startDrag('a');
    bob.moveDrag(0, -50);
    settle(30);
    expect(ann.price('a')).toBe(150);
    expect(room.state.seq).toBe(seq);
    bob.moveDrag(0, -70);
    bob.connection.break();
    room.broadcast({ type: 'member', event: 'left', memberId: 'bob' }, 'bob');
    settle(30);
    expect(ann.price('a')).toBe(100);
  });

  it('stops showing a drag it hears nothing more of', () => {
    const { room, ann, bob } = startPair();
    const late = { type: 'preview', memberId: 'bob', drawing: trend('a', 500) } as const;
    room.broadcast(late, 'bob');
    settle();
    expect(ann.price('a')).toBe(500);
    settle(10_000);
    expect(ann.price('a')).toBe(100);
    room.broadcast(late, 'bob');
    settle();
    bob.connection.break();
    bob.connection.open();
    settle();
    expect(ann.price('a')).toBe(100);
  });

  const draw = (chart: Chart, drawing: UserDrawing | null) => {
    chart.unfinished = drawing;
    chart.session.handleUnfinishedChange();
  };
  const stroke = (count: number): Extract<UserDrawing, { kind: 'brush' }> => {
    const { extend: _extend, ...common } = trend('draft') as Extract<UserDrawing, { kind: 'trendLine' }>;
    const points = Array.from({ length: count }, (_, i) => ({ time: 1_700_000_000_000 + i * 1234.5678, price: 100 + i / 7 }));
    return { ...common, kind: 'brush', points };
  };

  it('shows what someone is still drawing, in no list, and then the drawing in its place', () => {
    const { room, ann, bob } = startPair();
    const before = ann.ids;
    for (const price of [200, 300]) {
      draw(bob, trend('draft', price));
      settle(300);
      expect(ann.othersUnfinished).toMatchObject([{ kind: 'trendLine', points: [{ price }, { price }] }]);
    }
    expect([ann.ids, bob.othersUnfinished, room.drawings.map(({ id }) => id)]).toEqual([before, [], before]);
    bob.unfinished = null;
    bob.add(trend('new', 300));
    settle(30);
    expect(ann.ids).toEqual([...before, 'new']);
    expect(ann.othersUnfinished).toEqual([]);
    settle(1_000);
    expect(ann.othersUnfinished).toEqual([]);
    expect(ann.session.canUndo).toBe(false);
  });

  it.each([
    ['gives it up', (bob: Chart) => draw(bob, null)],
    [
      'leaves',
      (bob: Chart, room: FakeSharedRoom) => {
        bob.session.leave();
        room.broadcast({ type: 'member', event: 'left', memberId: 'bob' }, 'bob');
      },
    ],
    ['becomes a viewer', (bob: Chart, room: FakeSharedRoom) => room.setRole(bob.connection, 'viewer')],
    ['is not heard of any more', () => settle(10_000)],
  ])('stops showing it when its maker %s', (_name, stop) => {
    const { room, ann, bob } = startPair();
    draw(bob, trend('draft', 200));
    settle(300);
    expect(ann.othersUnfinished).toHaveLength(1);
    stop(bob, room);
    settle(300);
    expect(ann.othersUnfinished).toEqual([]);
  });

  it('shows nothing of it once the own session ends', () => {
    const { ann, bob } = startPair();
    draw(bob, trend('draft', 200));
    settle(300);
    ann.session.leave();
    expect(ann.othersUnfinished).toEqual([]);
  });

  it('sends a long stroke small, with both ends, and within the rate', () => {
    const { room, ann, bob } = startPair();
    for (let count = 2; count <= 3_000; count += 30) {
      draw(bob, stroke(count));
      settle(10);
    }
    draw(bob, stroke(3_001));
    settle(300);
    const sent = room.received.filter(({ type }) => type === 'preview');
    expect(sent.length).toBeGreaterThan(5);
    expect(sent.length).toBeLessThanOrEqual(12);
    for (const message of sent) expect(JSON.stringify(message).length).toBeLessThan(14_000);
    const { points } = ann.othersUnfinished[0] as Extract<UserDrawing, { kind: 'brush' }>;
    const { points: whole } = stroke(3_001);
    expect([points[0], points.at(-1)]).toEqual([whole[0], whole.at(-1)]);
  });

  it('keeps a drawing in an indicator pane, and a viewer, to themselves', () => {
    const { room, bob } = startPair();
    draw(bob, trend('draft', 200, 'pane:rsi'));
    settle(300);
    room.setRole(bob.connection, 'viewer');
    settle(30);
    draw(bob, trend('draft', 200));
    settle(300);
    expect(room.received.filter(({ type }) => type === 'preview')).toEqual([]);
  });

  it('does not take the drag of a deleted drawing for a new one', () => {
    const { room, ann } = startPair();
    room.broadcast({ type: 'preview', memberId: 'bob', drawing: trend('deleted', 500) }, 'bob');
    settle();
    expect(ann.othersUnfinished).toEqual([]);
  });

  it('sends previews within their rate', () => {
    const { room, bob } = startPair();
    bob.startDrag('a');
    for (let index = 0; index < 100; index++) {
      bob.moveDrag(0, -index);
      settle(10);
    }
    const count = room.received.filter(({ type }) => type === 'preview').length;
    expect(count).toBeGreaterThan(5);
    expect(count).toBeLessThanOrEqual(10);
  });

  it('ends a drag calmly when someone deletes the drawing', () => {
    const { room, ann, bob } = startPair();
    bob.startDrag('a');
    bob.moveDrag(0, -50);
    ann.remove('a');
    settle();
    expect(bob.drag).toBeNull();
    bob.moveDrag(0, -60);
    bob.endDrag();
    settle();
    expect([room.drawings.length, ann.ids, bob.ids]).toEqual([1, ['b'], ['b']]);
  });

  it('shares a placed label only once its text is saved', () => {
    const { room, ann, bob } = startPair();
    bob.placedId = 'label';
    bob.add({
      ...trend('label'),
      kind: 'textLabel',
      point: { time: 1, price: 1 },
      text: '',
      textAlign: 'center',
    } as never);
    ann.color('a', '#123456');
    settle();
    expect([room.drawings.length, bob.ids]).toEqual([2, ['a', 'b', 'label']]);
  });

  it('keeps edits made without a connection and sends them once after it', () => {
    const { room, ann, bob } = startPair();
    bob.color('a', '#111111');
    bob.connection.break();
    bob.add(trend('offline'));
    bob.remove('b');
    ann.color('b', '#222222');
    settle();
    expect(bob.ids).toEqual(['a', 'offline']);
    bob.connection.open();
    settle();
    expect(ann.ids).toEqual(['a', 'offline']);
    expect(wire(ann.state.drawings)).toEqual(wire(bob.state.drawings));
    expect(wire(room.drawings)).toEqual(wire(bob.state.drawings));
    expect(bob.session.isSynced).toBe(true);
  });

  it('tells the host who changed or deleted a drawing the user made or has selected', () => {
    const { ann, bob } = startPair();
    const told = (chart: Chart) => chart.events.filter(({ type }) => type === 'changedByOther');
    const event = (action: string, id: string, by: string | null) => {
      const drawings = [{ id, kind: 'trendLine' }];
      return { type: 'changedByOther', action, memberId: by, name: by, drawings };
    };
    // Ann made `a` and `b` by sharing them. Bob has made nothing and selected nothing.
    bob.color('a', '#111111');
    ann.color('b', '#222222');
    settle();
    expect(told(ann)).toEqual([event('changed', 'a', 'bob')]);
    expect(told(bob)).toEqual([]);

    bob.do({ type: 'select', drawingId: 'b' });
    ann.do({ type: 'reorder', action: 'bringToFront', options: { drawingId: 'a' } });
    settle();
    expect(told(bob)).toEqual([]);
    ann.remove('b');
    settle();
    expect(told(bob)).toEqual([event('deleted', 'b', 'ann')]);
    expect(told(ann)).toHaveLength(1);

    ann.connection.break();
    bob.remove('a');
    settle();
    ann.connection.open();
    settle();
    expect(told(ann).slice(1)).toEqual([event('deleted', 'a', null)]);
  });

  it('puts what someone did in one change in one event', () => {
    const { ann, bob } = startPair();
    bob.do({ type: 'clear' });
    settle();
    const [event, ...more] = ann.events.filter(({ type }) => type === 'changedByOther');
    expect(more).toEqual([]);
    expect(event).toMatchObject({ action: 'deleted', memberId: 'bob', drawings: [{ id: 'a' }, { id: 'b' }] });
  });

  it('sends a change again when no answer comes', () => {
    const { room, bob } = startPair();
    const receive = vi.spyOn(room, 'receive').mockImplementationOnce(() => {});
    bob.add(trend('c'));
    settle(9_000);
    expect(room.drawings).toHaveLength(2);
    settle(2_000);
    expect(room.drawings).toHaveLength(3);
    receive.mockRestore();
  });

  describe.each(['running', 'just loaded from storage'])('a full room (%s)', (state) => {
    it.each(['new drawing', 'edit with a newer one by someone else', 'undo with a newer edit by someone else'])(
      'still recognises a change when someone reconnects: %s',
      (what) => {
        const { room, ann, bob } = startPair();
        const isUndo = what.startsWith('undo');
        if (isUndo) bob.color('a', '#111111');
        settle();
        // Bob's change arrives, but its answer does not.
        const deliver = vi.spyOn(bob.connection, 'deliver').mockImplementation(() => {});
        if (what === 'new drawing') bob.add(trend('c'));
        else if (isUndo) bob.session.undo();
        else bob.color('a', '#111111');
        settle();
        bob.connection.break();
        deliver.mockRestore();
        noteSharedPresence(room.state, 'bob', false);
        if (what !== 'new drawing') ann.color('a', '#222222');
        settle();
        if (state !== 'running') room.state = createSharedRoom(wire(createSharedSnapshot(room.state)));

        const { roomRememberedChanges } = SHARED_SESSION_LIMITS;
        for (let index = 0; index < roomRememberedChanges + 500; index++) {
          const { drawing, z, rev } = room.state.drawings.get('b')!;
          const upserts = [{ drawing: { ...drawing, updatedAt: index + 2 }, z, baseRev: rev }];
          const author = { memberId: `p${index % 20}`, role: 'editor' } as const;
          room.state = applyChange(room.state, author, {
            type: 'change',
            opId: `o${index}`,
            upserts,
            deletes: [],
          }).state;
        }
        expect(room.state.applied.size).toBe(roomRememberedChanges);
        if (state !== 'running') room.state = createSharedRoom(wire(createSharedSnapshot(room.state)));

        const { seq } = room.state;
        const before = room.drawings;
        bob.connection.open();
        settle();
        expect([room.state.seq, bob.session.isSynced]).toEqual([seq, true]);
        expect(room.drawings).toEqual(before);
        expect(wire(bob.state.drawings)).toEqual(wire(before));
        const sent = room.received.flatMap((message) => (message.type === 'change' ? message.opId : []));
        expect(sent.at(-1)).toBe(sent.at(what === 'new drawing' ? -2 : -3));
      },
    );
  });

  it('asks for the whole room when a change went missing', () => {
    const { room, ann, bob } = startPair();
    const deliver = vi.spyOn(bob.connection, 'deliver').mockImplementationOnce(() => {});
    ann.color('a', '#111111');
    settle();
    expect(bob.get('a')?.style.lineColor).not.toBe('#111111');
    deliver.mockRestore();
    ann.color('b', '#222222');
    settle();
    expect(wire(bob.state.drawings)).toEqual(wire(room.drawings));
  });

  it('shows the room again and says why when a change is rejected', () => {
    const { room, ann, bob } = startPair();
    room.setRole(bob.connection, 'viewer');
    bob.color('a', '#111111');
    settle();
    expect(bob.events).toContainEqual({ type: 'rejected', reason: 'readOnly', drawingIds: ['a'] });
    expect(bob.get('a')?.style.lineColor).toBe(ann.get('a')?.style.lineColor);
    bob.color('a', '#222222');
    settle();
    expect(bob.get('a')?.style.lineColor).toBe(ann.get('a')?.style.lineColor);
  });

  it('sends the rest of a change again when part of it is about a deleted drawing', () => {
    const { room, ann, bob } = startPair();
    bob.do({ type: 'selectMany', drawingIds: ['a', 'b'] });
    ann.remove('a');
    bob.do({ type: 'updateStyle', style: { lineColor: '#111111' } });
    settle();
    expect(room.drawings.map(({ id, style }) => [id, style.lineColor])).toEqual([['b', '#111111']]);
    expect(wire(bob.state.drawings)).toEqual(wire(room.drawings));
    expect(bob.events.filter(({ type }) => type === 'rejected')).toEqual([]);
  });

  it('gives a new drawing another id when its own was used before', () => {
    const { room, ann, bob } = startPair();
    ann.remove('a');
    settle();
    bob.add(trend('a', 700));
    bob.color('a', '#111111');
    settle();
    expect(room.drawings).toHaveLength(2);
    const added = room.drawings[1]!;
    expect(added.id).not.toBe('a');
    expect(added.style.lineColor).toBe('#111111');
    expect(wire(ann.state.drawings)).toEqual(wire(bob.state.drawings));
    expect(bob.session.isSynced).toBe(true);
    bob.session.undo();
    bob.session.undo();
    settle();
    expect(room.drawings.map(({ id }) => id)).toEqual(['b']);
  });

  it('gives every change a random id of its own', () => {
    const { room, bob } = startPair();
    for (const color of ['#111111', '#222222', '#333333']) bob.color('a', color);
    settle();
    const opIds = room.received.flatMap((message) => (message.type === 'change' ? message.opId : []));
    expect(new Set(opIds).size).toBe(opIds.length);
    for (const opId of opIds) expect(opId).toMatch(/^op_[0-9a-z]{12,}$/);
  });

  it('waits and tries again when the room says it is too fast', () => {
    const { room, bob } = startPair();
    const receive = vi.spyOn(room, 'receive').mockImplementationOnce((client, text) => {
      const { opId } = JSON.parse(text) as { opId: string };
      client.deliver({ type: 'rejected', opId, reason: 'rateLimited', current: [] });
    });
    bob.color('a', '#111111');
    bob.color('a', '#222222');
    settle(3_000);
    expect(room.drawings[0]?.style.lineColor).toBe('#222222');
    receive.mockRestore();
  });

  it('keeps the order everyone sees the same, and only sends what moved', () => {
    const { room, ann, bob } = startPair();
    bob.add(trend('c'));
    settle();
    const before = room.received.length;
    bob.do({ type: 'reorder', action: 'sendToBack', options: { drawingId: 'c' } });
    settle();
    expect([ann.ids, bob.ids]).toEqual([
      ['c', 'a', 'b'],
      ['c', 'a', 'b'],
    ]);
    expect(room.received.slice(before).filter(({ type }) => type !== 'seen')).toMatchObject([
      { type: 'change', upserts: [{ drawing: { id: 'c' } }], deletes: [] },
    ]);
  });

  it('leaves drawings on indicator panes and drawings that cannot be shared with their owner', () => {
    const { room, ann } = startPair();
    const cara = new Chart(room.join('cara'), [trend('one'), trend('rsi', 50, 'rsi-pane'), trend('two')]);
    cara.connection.open();
    settle();
    expect(cara.ids).toEqual(['a', 'b', 'rsi']);
    cara.color('rsi', '#111111');
    cara.add({ ...trend('linked'), kind: 'image', src: 'https://example.test/a.png', alt: '' } as never);
    settle();
    expect([room.drawings.length, ann.ids]).toEqual([2, ['a', 'b']]);
    expect(cara.events).toContainEqual(expect.objectContaining({ type: 'notShared', drawingId: 'linked' }));
    expect(cara.ownChanges).toBe(2);
    cara.session.leave();
    expect(cara.ids).toEqual(['one', 'rsi', 'two', 'linked']);
    expect(cara.get('rsi')?.style.lineColor).toBe('#111111');
  });

  it('splits a share that is larger than one message', () => {
    const room = new FakeSharedRoom();
    const own = Array.from({ length: 600 }, (_, index) => trend(`d${index}`));
    const ann = new Chart(room.join('ann', 'owner'), own, { shareOwnDrawings: true });
    ann.connection.open();
    settle();
    expect(room.received.filter(({ type }) => type === 'change').length).toBeGreaterThan(1);
    expect(room.drawings.map(({ id }) => id)).toEqual(own.map(({ id }) => id));
  });

  it('never puts own drawings in a room that is not empty, or without being asked', () => {
    const { room } = startPair();
    const late = new Chart(room.join('late', 'owner'), [trend('late')], { shareOwnDrawings: true });
    late.connection.open();
    const quiet = new FakeSharedRoom();
    new Chart(quiet.join('ann', 'owner'), [trend('x')]).connection.open();
    settle();
    expect([room.drawings.length, quiet.drawings.length]).toEqual([2, 0]);
  });

  it('ends on another market, and replaces own drawings without touching the room', () => {
    const { room, bob } = startPair();
    bob.session.runWithOwnDrawings(() => {
      bob.state = { ...bob.state, drawings: [trend('layout')] };
      bob.session.handleChartChange();
    });
    settle();
    expect([bob.ids, room.drawings.length]).toEqual([['a', 'b'], 2]);
    bob.session.handleMarketChange('BTCUSDT');
    expect(bob.session.isActive).toBe(true);
    bob.session.handleMarketChange('OTHER:BTCUSDT');
    expect(bob.ids).toEqual(['layout']);
    expect(bob.events.at(-1)).toEqual({ type: 'ended', reason: 'marketChanged' });
    const lost = new Chart(room.join('lost'), [trend('x')]);
    lost.market = 'TEST:ETHUSDT';
    lost.connection.open();
    settle();
    expect([lost.ids, lost.events.at(-1)]).toEqual([['x'], { type: 'ended', reason: 'marketMismatch' }]);
  });

  it('passes on presence, requests to follow and members, and repeats presence after a reconnect', () => {
    const { room, ann, bob } = startPair();
    const presence = {
      cursor: { time: 1, price: 2 },
      view: { startTime: 1, endTime: 2, priceMin: 1, priceMax: 2 },
      interval: '15',
    };
    for (let index = 0; index < 50; index++) {
      bob.session.sendPresence({ ...presence, cursor: { time: index, price: 2 } });
      settle(20);
    }
    settle();
    expect(room.received.filter(({ type }) => type === 'presence').length).toBeLessThanOrEqual(15);
    expect(ann.session.presences.get('bob')?.cursor?.time).toBe(49);
    ann.session.bringEveryone();
    settle();
    expect(bob.events).toContainEqual({ type: 'bring', memberId: 'ann' });
    ann.connection.break();
    expect(ann.session.presences.size).toBe(0);
    bob.connection.break();
    ann.connection.open();
    settle();
    bob.connection.open();
    settle();
    expect(ann.session.presences.get('bob')?.cursor?.time).toBe(49);
    expect(ann.session.members.map(({ memberId }) => memberId)).toEqual(['ann', 'bob']);
  });

  it('ends with a reason when the room sends something outside the contract', () => {
    const presence = { cursor: null, view: { startTime: 1, endTime: 2, priceMin: 1, priceMax: 2 }, interval: '1' };
    const member = { memberId: 'new', name: 'New', role: 'viewer' as const, guest: true };
    const cases: [unknown, string][] = [
      [{ type: 'changes', seq: 3 }, 'invalidMessage'],
      [{ type: 'member', event: 'joined', member: { ...member, name: 'x'.repeat(101) } }, 'invalidMessage'],
      [{ type: 'presence', memberId: 'nobody', ...presence }, 'unknownMember'],
      [{ type: 'preview', memberId: 'nobody', drawing: null }, 'unknownMember'],
      [{ type: 'bring', memberId: 'nobody' }, 'unknownMember'],
      [{ type: 'member', event: 'renamed', memberId: 'nobody', name: 'x' }, 'unknownMember'],
    ];
    for (const [message, reason] of cases) {
      const { bob } = startPair();
      bob.connection.push(message);
      expect(bob.events.at(-1)).toMatchObject({ type: 'ended', reason });
      expect([bob.connection.isClosed, bob.ids]).toEqual([true, ['mine']]);
    }
    const { bob } = startPair();
    bob.connection.push({ type: 'member', event: 'left', memberId: 'nobody' });
    for (let index = 0; index < 48; index++) {
      bob.connection.push({ type: 'member', event: 'joined', member: { ...member, memberId: `m${index}` } });
    }
    expect([bob.session.members.length, bob.session.isEnded]).toEqual([50, false]);
    bob.connection.push({ type: 'member', event: 'joined', member });
    expect(bob.events.at(-1)).toEqual({ type: 'ended', reason: 'limitExceeded' });
  });

  it("shows a viewer's private drawings but changes nothing for them, and tells the host what they tried", () => {
    const { room, ann } = startPair();
    const eve = new Chart(room.join('eve', 'viewer'), [trend('rsi', 50, 'rsi-pane')]);
    eve.connection.open();
    settle();
    const mine = eve.get('rsi');
    const refused = () => eve.events.filter(({ type }) => type === 'rejected');
    eve.color('rsi', '#111111');
    eve.add(trend('new', 60, 'rsi-pane'));
    eve.remove('rsi');
    eve.add(trend('main'));
    ann.color('a', '#222222');
    settle();
    expect(refused().map((event) => 'drawingIds' in event && event.drawingIds)).toEqual([
      ['rsi'],
      ['new'],
      ['rsi'],
      ['main'],
    ]);
    expect(eve.ids).toEqual(['a', 'b', 'rsi']);
    expect(eve.get('rsi')).toBe(mine);
    for (const id of ['a', 'rsi']) {
      const count = refused().length;
      eve.startDrag(id);
      for (let index = 1; index < 5; index++) eve.moveDrag(0, -index);
      eve.endDrag();
      expect(refused()).toHaveLength(count + 1);
    }
    expect([eve.get('rsi'), eve.ownChanges, eve.session.canUndo]).toEqual([mine, 0, false]);
    room.setRole(eve.connection, 'editor');
    settle();
    eve.color('rsi', '#111111');
    expect(eve.get('rsi')?.style.lineColor).toBe('#111111');
    eve.session.leave();
    expect(eve.ids).toEqual(['rsi']);
    expect(room.received.filter(({ type }) => type === 'change')).toHaveLength(2);
  });

  it('puts a private drawing back when its drag is cut short by a new role', () => {
    const { room } = startPair();
    const eve = new Chart(room.join('eve'), [trend('rsi', 50, 'rsi-pane')]);
    eve.connection.open();
    settle();
    eve.color('rsi', '#111111');
    eve.startDrag('rsi');
    eve.moveDrag(0, -20);
    expect(eve.price('rsi')).toBe(70);
    room.setRole(eve.connection, 'viewer');
    settle();
    expect([eve.drag, eve.price('rsi'), eve.get('rsi')?.style.lineColor]).toEqual([null, 50, '#111111']);
    room.setRole(eve.connection, 'editor');
    settle();
    expect(eve.session.undo()).toBe(true);
    expect([eve.price('rsi'), eve.get('rsi')?.style.lineColor]).toEqual([50, DEFAULT_USER_DRAWING_STYLE.lineColor]);
  });

  it('keeps images on their own chart and says so, and leaves hidden drawings out of a share', () => {
    const room = new FakeSharedRoom();
    const image = { ...trend('image'), kind: 'image', src: '', alt: '' } as never;
    const hidden = { ...trend('hidden'), visible: false };
    const ann = new Chart(room.join('ann', 'owner'), [image, hidden, trend('a')], { shareOwnDrawings: true });
    ann.connection.open();
    settle();
    expect(room.drawings.map(({ id }) => id)).toEqual(['a']);
    expect(ann.ids).toEqual(['a', 'image']);
    expect(ann.events.filter(({ type }) => type === 'notShared')).toEqual([
      { type: 'notShared', drawingId: 'image', error: 'images are not shared' },
    ]);
    ann.session.leave();
    expect(ann.ids).toEqual(['image', 'hidden', 'a']);
  });

  it('draws previews once per frame and leaves every other drawing alone', () => {
    const { room, ann, bob } = startPair();
    const [annB, show] = [ann.get('b'), vi.spyOn(ann.session as never, '_show')];
    ann.shows = 0;
    for (let price = 400; price < 420; price++) {
      room.broadcast({ type: 'preview', memberId: 'bob', drawing: trend('a', price) }, 'bob');
    }
    settle(100);
    expect([ann.price('a'), ann.shows]).toEqual([419, 1]);
    expect(show).not.toHaveBeenCalled();
    expect(ann.get('b')).toBe(annB);
    expect(bob.price('a')).toBe(100);
  });

  it('ends when a rejection names drawings the change did not', () => {
    const { room, bob } = startPair();
    const receive = vi.spyOn(room, 'receive').mockImplementationOnce((client, text) => {
      const { opId } = JSON.parse(text) as { opId: string };
      const [other] = [...room.state.drawings.values()].filter(({ drawing }) => drawing.id === 'b');
      client.deliver({ type: 'rejected', opId, reason: 'gone', current: [other!] });
    });
    bob.color('a', '#111111');
    settle();
    expect(bob.events.at(-1)).toMatchObject({ type: 'ended', reason: 'invalidMessage' });
    receive.mockRestore();
  });

  it('shares a stroke too large to preview when the drag ends', () => {
    const { room, ann, bob } = startPair();
    const points = Array.from({ length: 900 }, (_, index) => ({ time: index, price: 100 }));
    bob.add({ ...trend('brush'), kind: 'brush', points, extend: undefined } as never);
    settle();
    expect(ann.get('brush')).toBeDefined();
    bob.startDrag('brush');
    bob.moveDrag(0, -50);
    settle();
    expect(room.received.filter(({ type }) => type === 'preview')).toEqual([]);
    bob.endDrag();
    settle();
    expect(wire(ann.get('brush'))).toEqual(wire(bob.get('brush')));
  });
});

/** Takes a chart away and builds it again, as a host does for a new theme, with the unsent edits as plain data. */
const rebuild = (room: FakeSharedRoom, chart: Chart, options: Partial<SharedSessionOptions> = {}): Chart => {
  chart.session.leave();
  const ended = chart.events.at(-1);
  if (ended?.type !== 'ended') throw new Error('The session did not end');
  const { memberId, role } = chart.connection.member;
  const own = [...chart.state.drawings];
  return new Chart(room.join(memberId, role), own, { unsentEdits: wire(ended).unsent, ...options });
};

describe('a chart that is rebuilt in a session', () => {
  const colors = (room: FakeSharedRoom) => room.drawings.map(({ id, style }) => [id, style.lineColor]);
  const plain = DEFAULT_USER_DRAWING_STYLE.lineColor;

  it('sends what was done during an outage after the next welcome, in order and once', () => {
    const { room, ann, bob } = startPair();
    bob.connection.break();
    bob.add(trend('c'));
    bob.color('c', '#111111');
    bob.color('a', '#222222');
    bob.remove('b');
    ann.color('a', '#333333');
    settle();
    // Rebuilt twice before the connection is back.
    const next = rebuild(room, rebuild(room, bob));
    expect(next.ids).toEqual(['mine']);
    next.color('mine', '#444444');
    const before = room.received.length;
    next.connection.open();
    settle();
    const changes = room.received.slice(before).filter(({ type }) => type === 'change');
    expect(changes).toMatchObject([
      { upserts: [{ drawing: { id: 'c' }, baseRev: 0 }] },
      { upserts: [{ drawing: { id: 'c', style: { lineColor: '#111111' } } }] },
      { upserts: [{ drawing: { id: 'a' } }] },
      { upserts: [], deletes: [{ id: 'b' }] },
    ]);
    expect(colors(room)).toEqual([
      ['a', '#222222'],
      ['c', '#111111'],
    ]);
    for (const chart of [ann, next]) expect(wire(chart.state.drawings)).toEqual(wire(room.drawings));
    next.session.leave();
    expect(next.events.at(-1)).toEqual({ type: 'ended', reason: 'left' });
  });

  it.each(['reached the room', 'was lost'])('does not apply an edit twice when the one on its way %s', (what) => {
    const { room, ann, bob } = startPair();
    const receive = vi.spyOn(room, 'receive');
    if (what === 'was lost') receive.mockImplementationOnce(() => {});
    bob.color('a', '#111111');
    bob.color('b', '#111111');
    const next = rebuild(room, bob);
    settle();
    if (what === 'reached the room') expect(colors(room)[0]).toEqual(['a', '#111111']);
    // Someone builds on it before the new session is there.
    ann.color('a', '#222222');
    settle();
    const { seq } = room.state;
    next.connection.open();
    settle();
    const isLost = what === 'was lost';
    expect(colors(room)).toEqual([
      ['a', isLost ? '#111111' : '#222222'],
      ['b', '#111111'],
    ]);
    expect(room.state.seq).toBe(seq + (isLost ? 2 : 1));
    const opIds = room.received.flatMap((message) => (message.type === 'change' ? message.opId : []));
    expect(opIds.length - new Set(opIds).size).toBe(isLost ? 0 : 1);
    expect(next.session.isSynced).toBe(true);
    expect(wire(next.state.drawings)).toEqual(wire(room.drawings));
  });

  it('skips an edit of a drawing someone deleted meanwhile and says so, and sends the rest', () => {
    const { room, ann, bob } = startPair();
    bob.connection.break();
    bob.do({ type: 'selectMany', drawingIds: ['a', 'b'] });
    bob.do({ type: 'updateStyle', style: { lineColor: '#111111' } });
    ann.remove('a');
    settle();
    const next = rebuild(room, bob);
    next.connection.open();
    settle();
    expect(colors(room)).toEqual([['b', '#111111']]);
    expect(next.events.filter(({ type }) => type === 'editSkipped')).toEqual([
      { type: 'editSkipped', drawings: [{ id: 'a', kind: 'trendLine', memberId: null, name: null }] },
    ]);
  });

  it('names who deleted a drawing under an edit when the session itself saw it', () => {
    const { ann, bob } = startPair();
    ann.remove('a');
    bob.color('a', '#111111');
    settle();
    const [event, ...more] = bob.events.filter(({ type }) => type === 'editSkipped');
    expect(event).toMatchObject({ drawings: [{ id: 'a', memberId: 'ann', name: 'ann' }] });
    expect(more).toEqual([]);
  });

  it('brings a drawing back whose undo was still waiting', () => {
    const { room, ann, bob } = startPair();
    bob.remove('a');
    settle();
    bob.connection.break();
    bob.session.undo();
    const next = rebuild(room, bob);
    next.connection.open();
    settle();
    expect([ann.ids, next.ids]).toEqual([
      ['a', 'b'],
      ['a', 'b'],
    ]);
  });

  it('shares the own drawings of an owner once', () => {
    const room = new FakeSharedRoom();
    const own = [trend('a'), trend('b')];
    const ann = new Chart(room.join('ann', 'owner'), own, { shareOwnDrawings: true });
    const receive = vi.spyOn(room, 'receive');
    receive.mockImplementationOnce(FakeSharedRoom.prototype.receive.bind(room)).mockImplementationOnce(() => {});
    ann.connection.open();
    settle();
    expect(room.drawings).toEqual([]);
    const next = rebuild(room, ann, { shareOwnDrawings: true });
    next.connection.open();
    settle();
    expect(room.drawings.map(({ id }) => id)).toEqual(['a', 'b']);
  });

  it("does not send another person's edits, or ones over a limit", () => {
    const { room, bob } = startPair();
    bob.connection.break();
    bob.color('a', '#111111');
    bob.session.leave();
    const ended = bob.events.at(-1);
    if (ended?.type !== 'ended' || !ended.unsent) throw new Error('Nothing was handed over');
    const { unsent } = ended;
    const eve = new Chart(room.join('eve'), [], { unsentEdits: unsent });
    eve.connection.open();
    settle();
    expect(eve.events).toContainEqual(expect.objectContaining({ type: 'editSkipped' }));

    const [change] = unsent.changes;
    const upserts = change!.upserts.map((upsert) => ({
      ...upsert,
      drawing: { ...upsert.drawing, name: 'x'.repeat(101) },
    }));
    const next = new Chart(room.join('bob'), [], { unsentEdits: { ...unsent, changes: [{ ...change!, upserts }] } });
    next.connection.open();
    settle();
    expect(next.events).toContainEqual({ type: 'notShared', drawingId: 'a', error: 'bad field "upserts" in change' });
    expect(colors(room)[0]).toEqual(['a', plain]);
  });
});

describe('a connection that is watched', () => {
  const seen = (room: FakeSharedRoom, from = 0) =>
    room.received.slice(from).flatMap((message) => (message.type === 'seen' ? message.chars : []));

  it('says what it has read after a welcome and at most once a second after that', () => {
    const room = new FakeSharedRoom();
    const bob = new Chart(room.join('bob'));
    let length = 0;
    const push = bob.connection.push.bind(bob.connection);
    vi.spyOn(bob.connection, 'push').mockImplementation((text) => {
      length += (text as string).length;
      push(text);
    });
    bob.connection.open();
    settle(5);
    expect(seen(room)).toEqual([length]);
    const ann = new Chart(room.join('ann'));
    ann.connection.open();
    const from = room.received.length;
    for (let index = 0; index < 100; index++) {
      ann.session.sendPresence({
        cursor: { time: index, price: 1 },
        view: { startTime: 1, endTime: 2, priceMin: 1, priceMax: 2 },
        interval: '1',
      });
      settle(100);
    }
    settle(2_000);
    expect(bob.connection.seen).toBe(length);
    const count = room.received.slice(from).filter((message) => message.type === 'seen').length;
    // Both charts, for twelve seconds. Ann hears next to nothing.
    expect(count).toBeGreaterThan(6);
    expect(count).toBeLessThanOrEqual(15);

    const quiet = room.received.length;
    settle(20_000);
    expect(seen(room, quiet)).toEqual([]);
    bob.connection.break();
    length = 0;
    bob.connection.open();
    settle();
    expect(bob.connection.seen).toBe(length);
    expect(length).toBeGreaterThan(0);
  });

  it('counts the same for a host that hands over objects', () => {
    const { ann, bob } = startPair();
    const push = bob.connection.push.bind(bob.connection);
    let length = bob.connection.seen;
    vi.spyOn(bob.connection, 'push').mockImplementation((text) => {
      length += (text as string).length;
      push(JSON.parse(text as string));
    });
    ann.add({ ...trend('é'), name: 'Zeile\n"€" 😀' } as never);
    settle(2_000);
    expect(bob.connection.seen).toBe(length);
  });

  it('pings every 30 seconds without the room hearing it', () => {
    const { room, bob } = startPair();
    const send = vi.spyOn(bob.connection, 'send');
    const before = room.received.length;
    settle(120_000);
    expect(send.mock.calls.map(([message]) => message)).toEqual(['ping', 'ping', 'ping', 'ping']);
    expect(room.received).toHaveLength(before);
    expect(bob.events.at(-1)?.type).not.toBe('unresponsive');
    bob.session.leave();
    settle(120_000);
    expect(send).toHaveBeenCalledTimes(4);
  });

  it('tells the host once when nothing comes back, and starts over on a new connection', () => {
    const { bob } = startPair();
    const unresponsive = () => bob.events.filter(({ type }) => type === 'unresponsive').length;
    bob.connection.answersPings = false;
    settle(200_000);
    expect([unresponsive(), bob.session.isEnded, bob.ids]).toEqual([1, false, ['a', 'b']]);
    bob.connection.break();
    bob.connection.answersPings = true;
    bob.connection.open();
    settle(200_000);
    expect(unresponsive()).toBe(1);
    bob.connection.answersPings = false;
    settle(60_000);
    expect(unresponsive()).toBe(2);
  });

  it('does not take a missing pong for a dead connection while messages arrive', () => {
    const { ann, bob } = startPair();
    bob.connection.answersPings = false;
    for (let index = 0; index < 30; index++) {
      ann.color('a', `#${100_000 + index}`);
      settle(5_000);
    }
    expect(bob.events.filter(({ type }) => type === 'unresponsive')).toEqual([]);
  });

  it('asks again after the device slept', () => {
    const { bob } = startPair();
    const send = vi.spyOn(bob.connection, 'send');
    bob.connection.answersPings = false;
    settle(29_500);
    expect(send).toHaveBeenCalledTimes(1);
    // Timers stand still while a device sleeps, and the clock does not.
    vi.setSystemTime(Date.now() + 3_600_000);
    bob.connection.answersPings = true;
    settle(60_000);
    expect(bob.events.filter(({ type }) => type === 'unresponsive')).toEqual([]);
  });
});

describe('a viewer', () => {
  it('lets go of a drag when the role changes, and may edit again when it changes back', () => {
    const { room, ann, bob } = startPair();
    bob.startDrag('a');
    bob.moveDrag(0, -50);
    settle();
    expect(ann.price('a')).toBe(150);
    room.setRole(bob.connection, 'viewer');
    settle();
    expect([bob.viewOnly, bob.drag, bob.price('a'), ann.price('a')]).toEqual([true, null, 100, 100]);
    const before = room.received.length;
    bob.color('a', '#111111');
    bob.add(trend('c'));
    bob.remove('b');
    settle();
    expect(bob.ids).toEqual(['a', 'b']);
    expect(wire(bob.state.drawings)).toEqual(wire(room.drawings));
    expect([bob.session.undo(), room.received.length]).toEqual([false, before]);
    ann.color('b', '#222222');
    settle();
    expect(bob.get('b')?.style.lineColor).toBe('#222222');
    room.setRole(bob.connection, 'editor');
    settle();
    bob.color('a', '#111111');
    settle();
    expect([bob.viewOnly, ann.get('a')?.style.lineColor]).toEqual([false, '#111111']);
  });

  it('starts view-only, and stops with the session', () => {
    const { room } = startPair();
    const eve = new Chart(room.join('eve', 'viewer'), [trend('own')]);
    expect(eve.viewOnly).toBe(false);
    eve.connection.open();
    settle();
    expect([eve.viewOnly, eve.session.isViewOnly]).toEqual([true, true]);
    eve.session.leave();
    expect([eve.viewOnly, eve.ids]).toEqual([false, ['own']]);
  });
});

describe('undo in a shared session', () => {
  it('takes back only own edits, and redoes them', () => {
    const { room, ann, bob } = startPair();
    expect([ann.session.canUndo, bob.session.canUndo]).toEqual([false, false]);
    bob.color('a', '#111111');
    ann.color('b', '#222222');
    settle();
    expect(bob.session.undo()).toBe(true);
    settle();
    expect(ann.get('a')?.style.lineColor).toBe(DEFAULT_USER_DRAWING_STYLE.lineColor);
    expect(ann.get('b')?.style.lineColor).toBe('#222222');
    expect(bob.session.undo()).toBe(false);
    expect(bob.session.redo()).toBe(true);
    settle();
    expect(room.drawings.map(({ style }) => style.lineColor)).toEqual(['#111111', '#222222']);
    expect(bob.undoChanges).toEqual([
      [true, false],
      [false, true],
      [true, false],
    ]);
  });

  const skips = (chart: Chart) => chart.events.filter(({ type }) => type === 'undoSkipped');
  const plain = DEFAULT_USER_DRAWING_STYLE.lineColor;

  it('takes back private and shared edits in the order they were made', () => {
    const { room, ann } = startPair();
    const bob = new Chart(room.join('cara'), [trend('rsi', 50, 'rsi-pane')]);
    bob.connection.open();
    settle();
    bob.color('a', '#111111');
    bob.startDrag('rsi');
    for (const move of [10, 20, 30]) bob.moveDrag(0, -move);
    bob.endDrag();
    settle();
    expect([bob.price('rsi'), ann.get('a')?.style.lineColor]).toEqual([80, '#111111']);

    const { seq } = room.state;
    expect(bob.session.undo()).toBe(true);
    settle();
    expect([bob.price('rsi'), ann.get('a')?.style.lineColor, room.state.seq]).toEqual([50, '#111111', seq]);
    expect(bob.session.ownDrawings).toEqual([trend('rsi', 50, 'rsi-pane')]);
    expect(bob.session.undo()).toBe(true);
    settle();
    expect(ann.get('a')?.style.lineColor).toBe(plain);
    expect(bob.session.canUndo).toBe(false);

    bob.session.redo();
    settle();
    expect([bob.price('rsi'), ann.get('a')?.style.lineColor]).toEqual([50, '#111111']);
    bob.session.redo();
    expect([bob.price('rsi'), bob.session.canRedo]).toEqual([80, false]);
    expect(skips(bob)).toEqual([]);
  });

  it('hides a shared drawing for everybody, and shows it again with undo', () => {
    const { ann, bob } = startPair();
    bob.do({ type: 'setVisibility', visible: false, options: { drawingId: 'a' } });
    settle();
    expect(ann.get('a')?.visible).toBe(false);
    bob.session.undo();
    settle();
    expect([ann.get('a')?.visible, bob.get('a')?.visible]).toEqual([true, true]);
  });

  it('takes back an edit of private and shared drawings together, and new private ones', () => {
    const { room, ann } = startPair();
    const bob = new Chart(room.join('cara'), [trend('rsi', 50, 'rsi-pane')]);
    bob.connection.open();
    settle();
    bob.do({ type: 'selectMany', drawingIds: ['a', 'rsi'] });
    bob.do({ type: 'updateStyle', style: { lineColor: '#111111' } });
    bob.add({ ...trend('image'), kind: 'image', src: '', alt: '' } as never);
    settle();
    bob.session.undo();
    expect(bob.ids).toEqual(['a', 'b', 'rsi']);
    bob.session.undo();
    settle();
    expect([bob.get('rsi')?.style.lineColor, ann.get('a')?.style.lineColor]).toEqual([plain, plain]);
    bob.session.redo();
    bob.session.redo();
    settle();
    expect(bob.ids).toEqual(['a', 'b', 'rsi', 'image']);
    expect([bob.get('rsi')?.style.lineColor, ann.get('a')?.style.lineColor]).toEqual(['#111111', '#111111']);
  });

  it.each(['private', 'private and shared'])('forgets a label given up at once, after a %s step', (what) => {
    const { room, ann } = startPair();
    const bob = new Chart(room.join('cara'), [trend('rsi', 50, 'rsi-pane')]);
    bob.connection.open();
    settle();
    const isShared = what !== 'private';
    bob.do({ type: 'selectMany', drawingIds: isShared ? ['a', 'rsi'] : ['rsi'] });
    bob.do({ type: 'updateStyle', style: { lineColor: '#111111' } });
    bob.color('rsi', '#222222');
    bob.session.undo();
    settle();
    expect([bob.session.canUndo, bob.session.canRedo]).toEqual([true, true]);

    const label = { ...trend('label', 1, 'rsi-pane'), kind: 'textLabel', point: { time: 1, price: 1 }, text: '' };
    bob.placedId = 'label';
    bob.add({ ...label, textAlign: 'center' } as never);
    bob.placedId = null;
    bob.remove('label');
    expect([bob.session.canUndo, bob.session.canRedo]).toEqual([true, true]);

    expect(bob.session.redo()).toBe(true);
    expect(bob.get('rsi')?.style.lineColor).toBe('#222222');
    expect([bob.session.undo(), bob.session.undo()]).toEqual([true, true]);
    settle();
    expect([bob.get('rsi')?.style.lineColor, ann.get('a')?.style.lineColor]).toEqual([plain, plain]);
    expect(skips(bob)).toEqual([]);
  });

  it('keeps an undo the room refused as something still to undo', () => {
    const { room, ann, bob } = startPair();
    bob.color('a', '#111111');
    settle();
    const receive = vi.spyOn(room, 'receive').mockImplementationOnce((client, text) => {
      const { opId } = JSON.parse(text) as { opId: string };
      client.deliver({ type: 'rejected', opId, reason: 'roomFull', current: [] });
    });
    bob.session.undo();
    settle();
    receive.mockRestore();
    expect(bob.get('a')?.style.lineColor).toBe('#111111');
    expect([bob.session.canUndo, bob.session.canRedo]).toEqual([true, false]);
    expect(bob.session.undo()).toBe(true);
    settle();
    expect(ann.get('a')?.style.lineColor).toBe(plain);
    expect(skips(bob)).toEqual([]);
  });

  it('forgets private steps when a layout replaces the own drawings, and keeps the shared ones', () => {
    const { ann, bob } = startPair();
    bob.color('a', '#111111');
    bob.add(trend('rsi', 50, 'rsi-pane'));
    bob.session.runWithOwnDrawings(() => {
      bob.state = { ...bob.state, drawings: [trend('loaded', 5, 'rsi-pane')] };
    });
    settle();
    bob.session.undo();
    settle();
    expect(ann.get('a')?.style.lineColor).toBe(plain);
    expect([bob.ids, skips(bob)]).toEqual([['a', 'b', 'loaded'], []]);
  });

  it('stops at a step someone else built on and says so, and takes the one before it next time', () => {
    const { ann, bob } = startPair();
    bob.color('b', '#111111');
    bob.color('a', '#111111');
    settle();
    ann.color('a', '#222222');
    settle();
    expect(bob.session.undo()).toBe(false);
    settle();
    const drawings = [{ id: 'a', kind: 'trendLine', memberId: 'ann', name: 'ann' }];
    expect(skips(bob)).toEqual([{ type: 'undoSkipped', action: 'undo', drawings }]);
    expect(ann.state.drawings.map(({ style }) => style.lineColor)).toEqual(['#222222', '#111111']);
    expect([bob.session.canUndo, bob.session.undo()]).toEqual([true, true]);
    settle();
    expect(ann.state.drawings.map(({ style }) => style.lineColor)).toEqual(['#222222', plain]);
    expect([bob.session.canUndo, skips(bob).length]).toEqual([false, 1]);
  });

  it.each(['connected', 'offline'])('lets only the one whose delete counted bring a drawing back (%s)', (how) => {
    const { room, ann, bob } = startPair();
    if (how === 'offline') bob.connection.break();
    ann.remove('a');
    if (how === 'offline') settle();
    bob.remove('a');
    if (how === 'offline') bob.connection.open();
    settle();
    expect(bob.session.undo()).toBe(false);
    settle();
    expect([skips(bob).length, room.drawings.length]).toEqual([1, 1]);
    expect(ann.session.undo()).toBe(true);
    settle();
    expect([ann.ids, bob.ids]).toEqual([
      ['a', 'b'],
      ['a', 'b'],
    ]);
  });

  it('names whoever changed the drawing, also after an own edit on top of theirs was undone', () => {
    const { room, ann, bob } = startPair();
    bob.do({ type: 'selectMany', drawingIds: ['a', 'b'] });
    bob.do({ type: 'updateStyle', style: { lineColor: '#111111' } });
    settle();
    ann.color('a', '#222222');
    settle();
    bob.color('a', '#333333');
    settle();
    expect(bob.session.undo()).toBe(true);
    settle();
    expect(room.drawings[0]?.style.lineColor).toBe('#222222');
    expect(bob.session.undo()).toBe(false);
    expect(skips(bob)).toMatchObject([{ drawings: [{ id: 'a', memberId: 'ann' }] }]);
  });

  it('does not bring back what someone else deleted when the undo was already waiting', () => {
    const { room, ann, bob } = startPair();
    bob.connection.break();
    bob.remove('a');
    bob.session.undo();
    expect(bob.ids).toEqual(['a', 'b']);
    ann.remove('a');
    settle();
    bob.connection.open();
    settle();
    expect([room.drawings.length, bob.ids]).toEqual([1, ['b']]);
  });

  it('still undoes an own delete that was on its way when the connection broke', () => {
    const { ann, bob } = startPair();
    bob.remove('a');
    bob.connection.break();
    settle();
    bob.connection.open();
    settle();
    expect(ann.ids).toEqual(['b']);
    bob.session.undo();
    bob.color('b', '#111111');
    settle();
    expect(ann.ids).toEqual(['a', 'b']);
  });

  it('checks the steps against the room again after a reconnect', () => {
    const { room, ann, bob } = startPair();
    bob.color('b', '#111111');
    bob.color('a', '#111111');
    settle();
    bob.connection.break();
    ann.color('a', '#222222');
    settle();
    bob.connection.open();
    settle();
    expect([bob.session.canUndo, bob.session.undo()]).toEqual([true, false]);
    expect(bob.session.undo()).toBe(true);
    settle();
    expect(room.drawings.map(({ style }) => style.lineColor)).toEqual(['#222222', plain]);
  });

  it('refuses a viewer, also one with steps from before, and gives them back with the role', () => {
    const { room, ann, bob } = startPair();
    const eve = new Chart(room.join('eve', 'viewer'));
    eve.connection.open();
    bob.color('a', '#111111');
    settle();
    eve.color('a', '#222222');
    expect([eve.session.canUndo, eve.session.undo(), eve.session.redo()]).toEqual([false, false, false]);
    room.setRole(bob.connection, 'viewer');
    settle();
    expect([bob.session.canUndo, bob.session.undo()]).toEqual([false, false]);
    expect(skips(bob)).toEqual([]);
    room.setRole(bob.connection, 'editor');
    settle();
    expect([bob.session.canUndo, bob.session.undo()]).toEqual([true, true]);
    settle();
    expect(ann.get('a')?.style.lineColor).toBe(plain);
  });

  it('keeps the last 100 steps', () => {
    const { room, bob } = startPair();
    const color = (index: number) => `#${String(100_000 + index)}`;
    for (let index = 0; index < 105; index++) bob.color('a', color(index));
    settle(5_000);
    let count = 0;
    while (bob.session.undo()) count++;
    settle(5_000);
    expect([count, room.drawings[0]?.style.lineColor]).toEqual([100, color(4)]);
  });

  it('has nothing to take back of a change the room refused', () => {
    const { room, bob } = startPair();
    const receive = vi.spyOn(room, 'receive').mockImplementationOnce((client, text) => {
      const { opId } = JSON.parse(text) as { opId: string };
      client.deliver({ type: 'rejected', opId, reason: 'roomFull', current: [] });
    });
    bob.add(trend('c'));
    settle();
    expect([bob.ids, bob.session.canUndo]).toEqual([['a', 'b'], false]);
    receive.mockRestore();
  });

  it('brings a deleted drawing back in its place, and removes one it made', () => {
    const { room, ann, bob } = startPair();
    bob.remove('a');
    settle();
    expect(ann.ids).toEqual(['b']);
    bob.session.undo();
    settle();
    expect([ann.ids, bob.ids]).toEqual([
      ['a', 'b'],
      ['a', 'b'],
    ]);
    bob.add(trend('c'));
    settle();
    bob.session.undo();
    settle();
    expect(room.drawings.map(({ id }) => id)).toEqual(['a', 'b']);
    bob.session.redo();
    settle();
    expect(ann.ids).toEqual(['a', 'b', 'c']);
  });

  it('never brings back or changes a drawing someone else deleted', () => {
    const { room, ann, bob } = startPair();
    bob.color('a', '#111111');
    settle();
    ann.remove('a');
    settle();
    expect(bob.session.undo()).toBe(false);
    expect(skips(bob)).toHaveLength(1);
    settle();
    expect(room.drawings.map(({ id }) => id)).toEqual(['b']);
  });

  it('takes back a whole drag as one step, without what others added to it', () => {
    const { ann, bob } = startPair();
    bob.startDrag('a');
    bob.moveDrag(0, -50);
    ann.color('a', '#123456');
    settle();
    expect(bob.session.undo()).toBe(false);
    bob.moveDrag(0, -60);
    bob.endDrag();
    settle();
    bob.session.undo();
    settle();
    expect([ann.price('a'), ann.get('a')?.style.lineColor]).toEqual([100, '#123456']);
  });

  it('sends a copy made by dragging once, where it is dropped, as one step', () => {
    const { room, ann, bob } = startPair();
    const before = room.received.length;
    bob.session.runBeforeDrag(() => bob.add(trend('copy')));
    bob.startDrag('copy');
    bob.moveDrag(0, -50);
    ann.color('a', '#123456');
    settle();
    expect([bob.price('copy'), ann.ids]).toEqual([150, ['a', 'b']]);
    bob.endDrag();
    settle();
    expect(ann.price('copy')).toBe(150);
    expect(room.received.slice(before).filter(({ type }) => type === 'change')).toHaveLength(2);
    bob.session.undo();
    settle();
    expect(ann.ids).toEqual(['a', 'b']);
  });

  it("undoes an order change, and keeps someone else's", () => {
    const { ann, bob } = startPair();
    bob.do({ type: 'reorder', action: 'bringToFront', options: { drawingId: 'a' } });
    settle();
    bob.session.undo();
    settle();
    expect(ann.ids).toEqual(['a', 'b']);
    bob.color('a', '#111111');
    settle();
    ann.do({ type: 'reorder', action: 'bringToFront', options: { drawingId: 'a' } });
    settle();
    bob.session.undo();
    settle();
    expect(ann.ids).toEqual(['b', 'a']);
    expect(ann.get('a')?.style.lineColor).toBe(DEFAULT_USER_DRAWING_STYLE.lineColor);
  });
});

describe('mergeDrawingEdit', () => {
  it('keeps the other side of an edit, field by field', () => {
    const original = trend('a');
    const edited = { ...original, locked: true, style: { ...original.style, lineWidth: 4 } };
    const newest = { ...original, name: 'Support', style: { ...original.style, lineColor: '#111111' } };
    expect(mergeDrawingEdit(original, edited, newest)).toEqual({
      ...original,
      name: 'Support',
      locked: true,
      style: { ...original.style, lineWidth: 4, lineColor: '#111111' },
    });
  });
});

describe('random work by several people', () => {
  const createRandom = (seed: number) => {
    let value = seed;
    return () => (value = (value * 48_271) % 2_147_483_647) / 2_147_483_647;
  };

  it.each(Array.from({ length: 40 }, (_, index) => [index + 1]))('ends the same for everyone (seed %i)', (seed) => {
    const random = createRandom(seed * 7_919);
    const pick = <T>(items: readonly T[]): T | undefined => items[Math.floor(random() * items.length)];
    const network: FakeNetwork = {
      delay: () => 5 + random() * 400,
      isDuplicated: () => random() < 0.1,
      isLateAfterBreak: () => random() < 0.5,
    };
    const room = new FakeSharedRoom('TEST:BTCUSDT', network);
    const charts = Array.from({ length: 2 + (seed % 3) }, (_, index) => {
      const own = [trend(`own-${index}`, index), trend(`pane-${index}`, index, 'rsi-pane')];
      return new Chart(room.join(`m${index}`, index === 0 ? 'owner' : 'editor'), own, { shareOwnDrawings: true });
    });
    const online = new Set<Chart>();
    let counter = 0;
    const work = (chart: Chart): void => {
      const target = pick(chart.ids);
      const action = chart.session.isActive ? random() : 1;
      if (action < 0.2) chart.add(trend(`d${seed}-${++counter}`, Math.floor(random() * 900)));
      else if (action < 0.35 && target) chart.color(target, pick(['#111111', '#222222', '#333333'])!);
      else if (action < 0.42 && target) chart.remove(target);
      else if (action < 0.52 && target) {
        const order = pick(['bringForward', 'sendBackward', 'bringToFront', 'sendToBack'] as const)!;
        chart.do({ type: 'reorder', action: order, options: { drawingId: target } });
      } else if (action < 0.62 && target && !chart.drag) chart.startDrag(target);
      else if (action < 0.8) chart.moveDrag(Math.floor(random() * 90), Math.floor(random() * 90));
      else if (action < 0.88) chart.endDrag();
      else if (action < 0.885) chart.do({ type: 'clear' });
      else if (action < 0.94) chart.session.undo();
      else if (action < 0.97) chart.session.redo();
      settle(Math.floor(random() * 250));
    };
    for (let step = 0; step < 250; step++) {
      let chart = pick(charts)!;
      if (chart.session.isActive && random() < 0.03) {
        const next = rebuild(room, chart);
        charts[charts.indexOf(chart)] = next;
        online.delete(chart);
        chart = next;
      }
      const roll = random();
      if (!online.has(chart)) {
        if (roll < 0.3) {
          online.add(chart);
          chart.connection.open();
        }
      } else if (roll < 0.04) {
        online.delete(chart);
        chart.connection.break();
      }
      work(chart);
    }
    for (const chart of charts) {
      chart.endDrag();
      if (!online.has(chart)) chart.connection.open();
    }
    settle(200_000);

    // From here on everyone only hears changes. Another welcome would hide a mistake in applying them.
    const countHellos = () => room.received.filter(({ type }) => type === 'hello').length;
    const hellos = countHellos();
    const { seq } = room.state;
    for (let step = 0; step < 120; step++) work(pick(charts)!);
    for (const chart of charts) chart.endDrag();
    settle(30_000);
    expect(room.state.seq).toBeGreaterThan(seq);
    expect(countHellos()).toBe(hellos);
    const expected = wire(room.drawings);
    for (const chart of charts) {
      expect(chart.session.isSynced).toBe(true);
      const [shared, own] = [chart.state.drawings, chart.session.ownDrawings].map((drawings, isOwn) =>
        drawings.filter(({ paneId }) => (paneId === 'main') !== Boolean(isOwn)),
      );
      expect(wire(shared)).toEqual(expected);
      expect(chart.state.drawings.slice(shared!.length)).toEqual(own);
      expect(chart.events.filter(({ type }) => type === 'rejected' || type === 'ended')).toEqual([]);
    }
    expect(room.state.seq).toBeGreaterThan(20);
  });
});
