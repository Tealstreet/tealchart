// @vitest-environment node
import type { UserDrawing, UserDrawingKind } from '../drawings/types';
import type { ChangeMessage, SharedClientMessage, SharedDrawingRecord, SharedRoomState } from './protocol';

import { readFileSync } from 'node:fs';

import { createUserDrawingFromDraft, DEFAULT_USER_DRAWING_STYLE, getRequiredAnchorCount } from '../drawings/types';
import {
  applyChange,
  compareSharedDrawings,
  createOrderKeyBetween,
  createSharedRoom,
  decodeSharedClientMessage,
  getUtf8Size,
  listSharedDrawings,
  parseSharedClientMessage,
  parseSharedDrawing,
  parseSharedServerMessage,
  SHARED_DRAWING_KINDS,
  SHARED_SESSION_LIMITS,
} from './protocol';

const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const makeDrawing = (kind: UserDrawingKind, id = `drawing_${kind}`): UserDrawing => {
  const drawing = createUserDrawingFromDraft(
    {
      tool: kind,
      paneId: 'main',
      anchors: Array.from({ length: getRequiredAnchorCount(kind) }, (_, index) => ({
        time: 1_000 + index * 60,
        price: 10 + index,
      })),
      positions: [{ x: 0.25, y: 0.5 }],
      style: DEFAULT_USER_DRAWING_STYLE,
      barsPatternBars: [{ time: 1_000, open: 1, high: 3, low: 0.5, close: 2 }],
      startedAt: 1,
    },
    { id, now: 5 },
  );
  if (!drawing) throw new Error(`no ${kind}`);
  return wire(drawing);
};
const line = (id: string, price = 1): UserDrawing => ({ ...makeDrawing('horizontalLine', id), price }) as UserDrawing;

const editor = { memberId: 'ann', role: 'editor' } as const;
const other = { memberId: 'bob', role: 'owner' } as const;
const upsert = (drawing: UserDrawing, baseRev = 0, restore?: boolean) => ({
  drawing,
  z: 'V',
  baseRev,
  ...(restore === undefined ? {} : { restore }),
});
const change = (opId: string, parts: Partial<ChangeMessage>): ChangeMessage => ({
  type: 'change',
  opId,
  upserts: [],
  deletes: [],
  ...parts,
});
const apply = (state: SharedRoomState, message: ChangeMessage, author: typeof editor | typeof other = editor) => {
  const result = applyChange(state, author, message);
  expect(parseSharedServerMessage(wire(result.message))).toMatchObject({ ok: true });
  return result;
};

describe('drawings on the wire', () => {
  it('imports nothing but the drawing types, so a server can run it', () => {
    const source = readFileSync(new URL('./protocol.ts', import.meta.url), 'utf8');
    const imports = [...source.matchAll(/from '([^']+)'/g)].map((match) => match[1]);
    expect(new Set(imports)).toEqual(new Set(['../drawings/types']));
    expect(readFileSync(new URL('../drawings/types.ts', import.meta.url), 'utf8')).not.toMatch(/^import|from '/m);
  });

  it.each(SHARED_DRAWING_KINDS.map((kind) => [kind]))('accepts a new %s and refuses an unknown field in it', (kind) => {
    const drawing = makeDrawing(kind);
    expect(parseSharedDrawing(drawing)).toEqual({ ok: true, value: drawing });
    expect(parseSharedDrawing({ ...drawing, author: 'x' })).toEqual({ ok: false, error: 'bad drawing field "author"' });
    for (const key of Object.keys(drawing)) {
      const { [key]: _removed, ...rest } = drawing as unknown as Record<string, unknown>;
      expect(parseSharedDrawing(rest).ok, `without ${key}`).toBe(false);
    }
  });

  const trend = makeDrawing('trendLine');
  const image = makeDrawing('image');
  it.each<[string, unknown]>([
    ['a kind that does not exist', { ...trend, kind: 'orderLine' }],
    ['a kind named like an object method', { ...trend, kind: 'constructor' }],
    ['another pane', { ...trend, paneId: 'rsi' }],
    ['an empty id', { ...trend, id: '' }],
    ['too few points', { ...trend, points: trend.kind === 'trendLine' ? [trend.points[0]] : [] }],
    [
      'a point that is not a number',
      {
        ...trend,
        points: [
          { time: 1, price: null },
          { time: 2, price: 2 },
        ],
      },
    ],
    [
      'an unknown field in a point',
      {
        ...trend,
        points: [
          { time: 1, price: 1, x: 1 },
          { time: 2, price: 2 },
        ],
      },
    ],
    ['an unknown field in the style', { ...trend, style: { ...trend.style, glow: 1 } }],
    ['a style value outside its list', { ...trend, style: { ...trend.style, fontSize: 13 } }],
    ['a color that loads an address', { ...trend, style: { ...trend.style, lineColor: 'url(https://a.test/x)' } }],
    ['an image that loads an address', { ...image, src: 'https://a.test/x.png' }],
    ['an SVG image', { ...image, src: 'data:image/svg+xml;base64,AAAA' }],
    ['a ragged table', { ...makeDrawing('table'), cells: [['a', 'b'], ['c']] }],
    ['a __proto__ field', JSON.parse(`${JSON.stringify(trend).slice(0, -1)},"__proto__":{}}`)],
    ['a list', [trend]],
  ])('refuses %s', (_name, drawing) => {
    expect(parseSharedDrawing(drawing).ok).toBe(false);
  });

  it('accepts names, embedded images and the colors a chart writes', () => {
    expect(parseSharedDrawing({ ...trend, name: 'Support' }).ok).toBe(true);
    expect(parseSharedDrawing({ ...image, src: 'data:image/png;base64,iVBORw0KGgo=' }).ok).toBe(true);
    for (const lineColor of ['#fff', '#11223344', 'red', 'rgba(1, 2, 3, 0.5)', 'hsl(10 20% 30% / 0.4)'])
      expect(parseSharedDrawing({ ...trend, style: { ...trend.style, lineColor } }).ok, lineColor).toBe(true);
  });
});

const view = { startTime: 1, endTime: 2, priceMin: 1, priceMax: 2 };
const record: SharedDrawingRecord = { drawing: line('a'), z: 'V', rev: 1, by: 'ann' };

const CLIENT_MESSAGES: Record<string, unknown>[] = [
  { type: 'hello', v: 1, clientId: 'c' },
  { type: 'hello', v: 1, clientId: 'c', lastSeq: 0 },
  { type: 'change', opId: 'o', upserts: [{ drawing: line('a'), z: 'V', baseRev: 0 }], deletes: [] },
  { type: 'change', opId: 'o', upserts: [], deletes: [{ id: 'a', baseRev: 3 }] },
  { type: 'preview', drawing: line('a') },
  { type: 'preview', drawing: null },
  { type: 'presence', cursor: { time: 1, price: 1 }, view, interval: '15' },
  { type: 'presence', cursor: null, view, interval: '15', following: 'bob' },
  { type: 'bring' },
];
const SERVER_MESSAGES: Record<string, unknown>[] = [
  {
    type: 'welcome',
    memberId: 'ann',
    role: 'viewer',
    seq: 4,
    market: 'X:BTCUSD',
    drawings: [record],
    members: [{ memberId: 'ann', name: 'Ann', role: 'viewer' }],
  },
  { type: 'changes', seq: 1, opId: 'o', by: 'ann', upserts: [record], deletes: ['b'] },
  { type: 'rejected', opId: 'o', reason: 'roomFull', current: [record] },
  { type: 'preview', memberId: 'ann', drawing: null },
  { type: 'presence', memberId: 'ann', cursor: null, view, interval: '15' },
  { type: 'bring', memberId: 'ann' },
  { type: 'member', event: 'joined', member: { memberId: 'ann', name: 'Ann', role: 'owner' } },
  { type: 'member', event: 'left', memberId: 'ann' },
  { type: 'member', event: 'role', memberId: 'ann', role: 'editor' },
  { type: 'member', event: 'renamed', memberId: 'ann', name: 'Anna' },
  { type: 'ended', reason: 'closed' },
];

describe('messages', () => {
  const cases = [
    ...CLIENT_MESSAGES.map((message) => ['client', message, parseSharedClientMessage] as const),
    ...SERVER_MESSAGES.map((message) => ['server', message, parseSharedServerMessage] as const),
  ];
  it.each(cases)('a %s message %j is accepted, and refused with a field missing or added', (_side, message, parse) => {
    expect(parse(message)).toEqual({ ok: true, value: message });
    expect(parse({ ...message, token: 'x' }).ok).toBe(false);
    for (const key of Object.keys(message)) {
      if (key === 'lastSeq' || key === 'following') continue;
      const { [key]: _removed, ...rest } = message;
      expect(parse(rest).ok, `without ${key}`).toBe(false);
    }
  });

  it.each<[string, unknown]>([
    ['another version', { type: 'hello', v: 2, clientId: 'c' }],
    ['a server message', { type: 'ended', reason: 'closed' }],
    ['no object', null],
    ['an empty change', change('o', {})],
    ['one drawing twice', change('o', { upserts: [upsert(line('a')), upsert(line('a', 2))] })],
    [
      'a drawing both changed and deleted',
      change('o', { upserts: [upsert(line('a'))], deletes: [{ id: 'a', baseRev: 0 }] }),
    ],
    ['a negative revision', change('o', { deletes: [{ id: 'a', baseRev: -1 }] })],
    ['an order key with no room before it', change('o', { upserts: [{ ...upsert(line('a')), z: 'V0' }] })],
    [
      'a view that ends before it starts',
      { type: 'presence', cursor: null, view: { ...view, endTime: 0 }, interval: '1' },
    ],
  ])('refuses %s from a client', (_name, message) => {
    expect(parseSharedClientMessage(message).ok).toBe(false);
  });

  it('decodes text within the size limit only, counted in bytes', () => {
    const decode = (text: string) => decodeSharedClientMessage(text);
    expect(decode('{"type":"bring"}')).toEqual({ ok: true, value: { type: 'bring' } });
    expect(decode('{')).toEqual({ ok: false, error: 'message is not JSON' });
    const withText = (text: string): string => {
      const message: SharedClientMessage = {
        type: 'preview',
        drawing: { ...makeDrawing('note'), text } as UserDrawing,
      };
      return JSON.stringify(message);
    };
    const room = SHARED_SESSION_LIMITS.messageBytes - withText('').length;
    expect(decode(withText('a'.repeat(room))).ok).toBe(true);
    expect(decode(withText('a'.repeat(room + 1)))).toEqual({ ok: false, error: 'message too large' });
    expect(decode(withText('é'.repeat(room / 2 + 1)))).toEqual({ ok: false, error: 'message too large' });
  });

  it('counts UTF-8 bytes as an encoder does', () => {
    for (const text of ['', 'abc', 'é', '€', '😀', 'a😀é€', '\ud800', '\ud800a', '\udc00\ud800'])
      expect(getUtf8Size(text), JSON.stringify(text)).toBe(new TextEncoder().encode(text).length);
  });
});

describe('order keys', () => {
  const isKey = (z: string): boolean =>
    parseSharedClientMessage(change('o', { upserts: [{ ...upsert(line('a')), z }] })).ok;

  it('stay short when drawings are added at either end', () => {
    let front = createOrderKeyBetween(null, null);
    let back = front;
    for (let index = 0; index < 5_000; index++) {
      const nextFront = createOrderKeyBetween(front, null);
      const nextBack = createOrderKeyBetween(null, back);
      expect(nextFront > front && nextBack < back).toBe(true);
      front = nextFront;
      back = nextBack;
    }
    expect(Math.max(front.length, back.length)).toBeLessThanOrEqual(8);
  });

  it('always fit between two neighbours', () => {
    let seed = 7;
    const random = (limit: number): number => {
      seed = (seed * 48_271) % 2_147_483_647;
      return seed % limit;
    };
    const keys = ['0000000001', 'zzzzzzzzz'];
    for (let index = 0; index < 3_000; index++) {
      const at = random(keys.length + 1);
      const key = createOrderKeyBetween(keys[at - 1] ?? null, keys[at] ?? null);
      expect(isKey(key)).toBe(true);
      keys.splice(at, 0, key);
    }
    expect(keys).toEqual([...new Set(keys)].sort());
  });

  it('fit a thousand times into the same gap within the key limit', () => {
    for (const side of ['front', 'back']) {
      let [low, high] = ['V', 'W'];
      for (let index = 0; index < 1_000; index++) {
        const key = createOrderKeyBetween(low, high);
        expect(low < key && key < high && isKey(key)).toBe(true);
        if (side === 'front') low = key;
        else high = key;
      }
    }
  });

  it('refuse neighbours that are equal or out of order', () => {
    expect(() => createOrderKeyBetween('V', 'V')).toThrow(RangeError);
    expect(() => createOrderKeyBetween('W', 'V')).toThrow(RangeError);
  });

  it('put equal keys in drawing id order', () => {
    const records = ['c', 'a', 'b'].map((id) => ({ drawing: line(id), z: id === 'c' ? '1' : 'V' }));
    expect(records.sort(compareSharedDrawings).map(({ drawing }) => drawing.id)).toEqual(['c', 'a', 'b']);
  });
});

describe('applyChange', () => {
  const withLine = apply(createSharedRoom(), change('o1', { upserts: [upsert(line('a'))] })).state;

  it('numbers changes, stamps drawings and leaves the previous state alone', () => {
    const before = createSharedRoom();
    const result = apply(before, change('o1', { upserts: [upsert(line('a')), upsert(line('b'))] }));
    expect(result).toMatchObject({
      type: 'applied',
      message: { type: 'changes', seq: 1, opId: 'o1', by: 'ann', deletes: [] },
    });
    expect(listSharedDrawings(result.state).map(({ drawing, rev, by }) => [drawing.id, rev, by])).toEqual([
      ['a', 1, 'ann'],
      ['b', 1, 'ann'],
    ]);
    expect(before).toEqual(createSharedRoom());
  });

  it('lets the last change win, also one made on an older version', () => {
    const second = apply(withLine, change('o2', { upserts: [upsert(line('a', 2), 1)] }), other).state;
    const third = apply(second, change('o3', { upserts: [upsert(line('a', 3), 1)] })).state;
    expect(third.drawings.get('a')).toEqual({ drawing: line('a', 3), z: 'V', rev: 3, by: 'ann' });
  });

  it('applies a change once, and confirms it again to its author', () => {
    const newer = apply(withLine, change('o2', { upserts: [upsert(line('a', 2), 1)] }), other).state;
    const again = apply(newer, change('o1', { upserts: [upsert(line('a'))] }));
    expect(again).toMatchObject({ type: 'duplicate', message: { seq: 1, opId: 'o1', upserts: [], deletes: [] } });
    expect(again.state).toBe(newer);
  });

  it('lets a delete beat an older edit without failing the rest of the change', () => {
    const gone = apply(withLine, change('o2', { deletes: [{ id: 'a', baseRev: 1 }] }), other);
    expect(gone.message).toMatchObject({ seq: 2, deletes: ['a'] });
    for (const baseRev of [0, 1]) {
      const late = apply(gone.state, change('o3', { upserts: [upsert(line('a', 9), baseRev), upsert(line('b'))] }));
      expect(late).toMatchObject({ type: 'applied', message: { seq: 3, upserts: [{ drawing: { id: 'b' } }] } });
      expect([...late.state.drawings.keys()]).toEqual(['b']);
    }
  });

  it('still refuses an edit of a deleted drawing once the delete is forgotten', () => {
    const forgotten = createSharedRoom({ seq: 9, drawings: [] });
    expect(apply(forgotten, change('o', { upserts: [upsert(line('a'), 4)] })).state.drawings.size).toBe(0);
  });

  it('brings a deleted drawing back with restore', () => {
    const gone = apply(withLine, change('o2', { deletes: [{ id: 'a', baseRev: 1 }] })).state;
    const back = apply(gone, change('o3', { upserts: [upsert(line('a'), 1, true)] })).state;
    expect(back.drawings.get('a')?.rev).toBe(3);
    expect(back.deleted.size).toBe(0);
    expect(apply(back, change('o4', { upserts: [upsert(line('a', 5), 3)] })).state.drawings.get('a')?.rev).toBe(4);
  });

  it('confirms a delete of a drawing that is already gone', () => {
    const result = apply(createSharedRoom(), change('o', { deletes: [{ id: 'a', baseRev: 1 }] }));
    expect(result).toMatchObject({ type: 'applied', message: { seq: 1, deletes: [] } });
  });

  it('rejects a viewer with the current version of what they changed', () => {
    const result = applyChange(
      withLine,
      { memberId: 'v', role: 'viewer' },
      change('o2', { upserts: [upsert(line('a', 7), 1), upsert(line('new'))] }),
    );
    expect(result).toEqual({
      type: 'rejected',
      state: withLine,
      message: { type: 'rejected', opId: 'o2', reason: 'readOnly', current: [withLine.drawings.get('a')] },
    });
  });

  it('holds the drawing limit, all or nothing, and still takes edits and swaps when full', () => {
    const records = Array.from({ length: SHARED_SESSION_LIMITS.drawings }, (_, index) => ({
      ...record,
      drawing: line(`d${index}`),
    }));
    const full = createSharedRoom({ seq: 1, drawings: records });
    const tooMany = apply(full, change('o1', { upserts: [upsert(line('d0', 5), 1), upsert(line('new'))] }));
    expect(tooMany).toMatchObject({ type: 'rejected', message: { reason: 'tooManyDrawings' } });
    expect(tooMany.state).toBe(full);
    expect(apply(full, change('o1', { upserts: [upsert(line('d0', 5), 1)] })).type).toBe('applied');
    const swap = change('o1', { upserts: [upsert(line('new'))], deletes: [{ id: 'd0', baseRev: 1 }] });
    expect(apply(full, swap).type).toBe('applied');
  });

  it('holds the size limit and keeps the size in step', () => {
    const note = (id: string, size: number) =>
      ({ ...makeDrawing('note', id), text: 'é'.repeat(size / 2) }) as UserDrawing;
    let state = createSharedRoom();
    let result = apply(state, change('n0', { upserts: [upsert(note('n0', 60_000))] }));
    for (let index = 1; result.type === 'applied'; index++) {
      state = result.state;
      result = apply(state, change(`n${index}`, { upserts: [upsert(note(`n${index}`, 60_000))] }));
    }
    expect(result.message).toMatchObject({ reason: 'roomFull' });
    expect(state.bytes).toBeLessThanOrEqual(SHARED_SESSION_LIMITS.roomBytes);
    expect(state.bytes).toBeGreaterThan(SHARED_SESSION_LIMITS.roomBytes - 62_000);
    const smaller = apply(
      state,
      change('s', { upserts: [upsert(note('n0', 10), 1)], deletes: [{ id: 'n1', baseRev: 2 }] }),
    ).state;
    expect(smaller.bytes).toBe(createSharedRoom({ seq: 0, drawings: [...smaller.drawings.values()] }).bytes);
  });

  it('forgets the oldest deletes and change ids first', () => {
    const { rememberedDeletes, rememberedChanges } = SHARED_SESSION_LIMITS;
    const room = createSharedRoom({
      seq: 9_000,
      drawings: [record],
      deleted: Array.from({ length: rememberedDeletes }, (_, index) => [`x${index}`, index] as const),
      applied: Array.from({ length: rememberedChanges }, (_, index) => [`p${index}`, index] as const),
    });
    const { state } = apply(room, change('o', { deletes: [{ id: 'a', baseRev: 1 }] }));
    expect([state.deleted.size, state.deleted.has('x0'), state.deleted.has('a')]).toEqual([
      rememberedDeletes,
      false,
      true,
    ]);
    expect([state.applied.size, state.applied.has('p0'), state.applied.has('o')]).toEqual([
      rememberedChanges,
      false,
      true,
    ]);
  });

  it('comes back from storage the same', () => {
    const { state } = apply(
      withLine,
      change('o2', { upserts: [upsert(line('b'))], deletes: [{ id: 'a', baseRev: 1 }] }),
    );
    const { seq, drawings, deleted, applied } = state;
    expect(
      createSharedRoom(wire({ seq, drawings: [...drawings.values()], deleted: [...deleted], applied: [...applied] })),
    ).toEqual(state);
  });
});
