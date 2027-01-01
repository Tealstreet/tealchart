// @vitest-environment node
import type { UserDrawing, UserDrawingKind } from '../drawings/types';
import type {
  ChangeMessage,
  ChangesMessage,
  SharedClientMessage,
  SharedDrawingRecord,
  SharedIndicator,
  SharedRoomState,
} from './protocol';

import { readFileSync } from 'node:fs';

import { createUserDrawingFromDraft, DEFAULT_USER_DRAWING_STYLE, getRequiredAnchorCount } from '../drawings/types';
import {
  applyChange,
  applyToSharedCopy,
  canSendSharedMessage,
  compareSharedDrawings,
  createOrderKeyBetween,
  createSharedRoom,
  createSharedSnapshot,
  decodeSharedClientMessage,
  encodeSharedClientMessage,
  getUtf8Size,
  listSharedDrawings,
  listSharedIndicators,
  noteSharedPresence,
  parseSharedClientMessage,
  parseSharedDrawing,
  parseSharedServerMessage,
  SHARED_DRAWING_KINDS,
  SHARED_PING,
  SHARED_SESSION_LIMITS,
  withoutIndicators,
} from './protocol';
import { assignOrderKeys } from './sharedDrawingOrder';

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

/** A brush stroke of an exact size on the wire. */
const makeSized = (id: string, bytes: number): UserDrawing => {
  const point = { time: 1_000, price: 10 };
  const make = (count: number, name: string) =>
    ({ ...makeDrawing('brush', id), name, points: Array.from({ length: count }, () => point) }) as UserDrawing;
  const size = (drawing: UserDrawing) => JSON.stringify(drawing).length;
  const count = 2 + Math.floor((bytes - size(make(2, ''))) / (JSON.stringify(point).length + 1));
  return make(count, 'x'.repeat(bytes - size(make(count, ''))));
};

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
    expect(new Set(imports)).toEqual(new Set(['../drawings/types', './roomMemory', './sharedIndicators']));
    const indicators = readFileSync(new URL('./sharedIndicators.ts', import.meta.url), 'utf8');
    const own = [...indicators.matchAll(/from '([^']+)'/g)].map((match) => match[1]);
    expect(new Set(own)).toEqual(new Set(['../indicators/builtinIndicators']));
    const builtins = readFileSync(new URL('../indicators/builtinIndicators.ts', import.meta.url), 'utf8');
    expect(builtins).not.toMatch(/^import (?!type)/m);
    expect(readFileSync(new URL('./roomMemory.ts', import.meta.url), 'utf8')).not.toMatch(/^import|from '/m);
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
    ['an image', { ...makeDrawing('image'), src: 'data:image/png;base64,AAAA' }],
    ['a ragged table', { ...makeDrawing('table'), cells: [['a', 'b'], ['c']] }],
    [
      'a bar with its high below its low',
      { ...makeDrawing('barsPattern'), bars: [{ time: 1, open: 1, high: 1, low: 2, close: 1 }] },
    ],
    ['a __proto__ field', JSON.parse(`${JSON.stringify(trend).slice(0, -1)},"__proto__":{}}`)],
    ['a list', [trend]],
  ])('refuses %s', (_name, drawing) => {
    expect(parseSharedDrawing(drawing).ok).toBe(false);
  });

  it('holds the bounds inside a drawing', () => {
    const { textLength, nameLength, tableCellLength, pathPoints, time, price } = SHARED_SESSION_LIMITS;
    const text = (length: number) => 'x'.repeat(length);
    const at = (point: { time: number; price: number }) => ({ ...makeDrawing('pin'), point });
    const points = (length: number) => Array.from({ length }, (_, index) => ({ time: index, price: 1 }));
    const pairs: [unknown, unknown][] = [
      [
        { ...makeDrawing('note'), text: text(textLength) },
        { ...makeDrawing('note'), text: text(textLength + 1) },
      ],
      [
        { ...trend, name: text(nameLength) },
        { ...trend, name: text(nameLength + 1) },
      ],
      [
        { ...makeDrawing('table'), cells: [[text(tableCellLength)]] },
        { ...makeDrawing('table'), cells: [[text(tableCellLength + 1)]] },
      ],
      [
        { ...makeDrawing('brush'), points: points(pathPoints) },
        { ...makeDrawing('brush'), points: points(pathPoints + 1) },
      ],
      [at({ time, price }), at({ time: time + 2, price })],
      [at({ time: -time, price: -price }), at({ time, price: -price * 1.01 })],
    ];
    for (const [allowed, refused] of pairs) {
      expect(parseSharedDrawing(allowed).ok).toBe(true);
      expect(parseSharedDrawing(refused).ok, JSON.stringify(refused).slice(0, 300)).toBe(false);
    }
  });

  it('accepts names and the colors a chart writes', () => {
    expect(parseSharedDrawing({ ...trend, name: 'Support' }).ok).toBe(true);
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
  { type: 'seen', chars: 0 },
];
const SERVER_MESSAGES: Record<string, unknown>[] = [
  {
    type: 'welcome',
    memberId: 'ann',
    role: 'viewer',
    seq: 4,
    market: 'X:BTCUSD',
    drawings: [record],
    members: [{ memberId: 'ann', name: 'Ann', role: 'viewer', guest: false }],
  },
  { type: 'changes', seq: 1, opId: 'o', by: 'ann', upserts: [record], deletes: ['b'] },
  { type: 'rejected', opId: 'o', reason: 'roomFull', current: [record] },
  { type: 'preview', memberId: 'ann', drawing: null },
  { type: 'presence', memberId: 'ann', cursor: null, view, interval: '15' },
  { type: 'bring', memberId: 'ann' },
  { type: 'member', event: 'joined', member: { memberId: 'ann', name: 'Ann', role: 'owner', guest: true } },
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
    ['a delete without its revision', change('o', { deletes: [{ id: 'a', baseRev: 0 }] })],
    ['a restore without its revision', change('o', { upserts: [upsert(line('a'), 0, true)] })],
    ...(
      [
        ['a view past the last date', { endTime: 8.64e15 + 2 }],
        ['a view of less than a millisecond', { endTime: 1.5 }],
        ['a view with a price past the limit', { priceMax: 1.1e15 }],
        ['a view with no price range', { priceMax: 1 }],
        ['a view too flat to draw', { priceMin: 1e14, priceMax: 1e14 + 1 }],
      ] as const
    ).map(([name, part]): [string, unknown] => [
      name,
      { type: 'presence', cursor: null, view: { ...view, ...part }, interval: '1' },
    ]),
    ['a negative count of what was read', { type: 'seen', chars: -1 }],
    ['a count that is not whole', { type: 'seen', chars: 1.5 }],
    ['a negative revision', change('o', { deletes: [{ id: 'a', baseRev: -1 }] })],
    ['an order key with no room before it', change('o', { upserts: [{ ...upsert(line('a')), z: 'V0' }] })],
    [
      'a view that ends before it starts',
      { type: 'presence', cursor: null, view: { ...view, endTime: 0 }, interval: '1' },
    ],
  ])('refuses %s from a client', (_name, message) => {
    expect(parseSharedClientMessage(message).ok).toBe(false);
  });

  it('refuses lists longer than a full room, one drawing twice, and a welcome without its receiver', () => {
    const { drawings: most } = SHARED_SESSION_LIMITS;
    const records = Array.from({ length: most + 1 }, (_, index) => ({ ...record, drawing: line(`d${index}`) }));
    const ids = records.map(({ drawing }) => drawing.id);
    const changes = { type: 'changes', seq: 1, opId: 'o', by: 'ann', upserts: [], deletes: [] };
    const rejected = { type: 'rejected', opId: 'o', reason: 'gone' };
    const isOk = (message: unknown) => parseSharedServerMessage(message).ok;
    expect([isOk({ ...changes, deletes: ids.slice(1) }), isOk({ ...changes, deletes: ids })]).toEqual([true, false]);
    expect(isOk({ ...changes, upserts: records })).toBe(false);
    expect(isOk({ ...rejected, current: records.slice(1) })).toBe(true);
    expect(isOk({ ...rejected, current: records })).toBe(false);
    for (const parts of [
      { upserts: [record, record] },
      { deletes: ['a', 'a'] },
      { upserts: [record], deletes: ['a'] },
    ]) {
      expect(isOk({ ...changes, ...parts })).toBe(false);
    }
    const welcome = SERVER_MESSAGES[0]!;
    expect(isOk({ ...welcome, memberId: 'bob' })).toBe(false);
  });

  it('decodes text within the size limit only, counted in bytes', () => {
    const decode = (text: string) => decodeSharedClientMessage(text);
    expect(decode('{"type":"bring"}')).toEqual({ ok: true, value: { type: 'bring' } });
    expect(decode('{')).toEqual({ ok: false, error: 'message is not JSON' });
    const withSize = (bytes: number, name?: string): string => {
      const empty = JSON.stringify(change('o', { upserts: [upsert({} as UserDrawing)] })).length - 2;
      const drawing = makeSized('a', bytes - empty);
      const sized = name === undefined ? drawing : { ...drawing, name: name.padEnd(drawing.name!.length, 'x') };
      return JSON.stringify(change('o', { upserts: [upsert(sized)] }));
    };
    const { messageBytes, previewBytes } = SHARED_SESSION_LIMITS;
    expect(withSize(messageBytes)).toHaveLength(messageBytes);
    expect(decode(withSize(messageBytes)).ok).toBe(true);
    expect(decode(withSize(messageBytes + 1))).toEqual({ ok: false, error: 'message too large' });
    expect(decode(withSize(messageBytes - 1, 'é')).ok).toBe(true);
    expect(decode(withSize(messageBytes, 'é'))).toEqual({ ok: false, error: 'message too large' });

    const preview = (bytes: number): SharedClientMessage => ({
      type: 'preview',
      drawing: makeSized('a', bytes - '{"type":"preview","drawing":}'.length),
    });
    expect(JSON.stringify(preview(previewBytes))).toHaveLength(previewBytes);
    for (const [bytes, ok] of [
      [previewBytes, true],
      [previewBytes + 1, false],
    ] as const) {
      expect(decode(JSON.stringify(preview(bytes))).ok).toBe(ok);
      expect(parseSharedServerMessage({ ...preview(bytes), memberId: 'ann' }).ok).toBe(ok);
    }
  });

  it('sends a ping as plain text and everything else as JSON', () => {
    expect(encodeSharedClientMessage(SHARED_PING)).toBe('ping');
    const seen = { type: 'seen', chars: 12 } as const;
    expect(decodeSharedClientMessage(encodeSharedClientMessage(seen))).toEqual({ ok: true, value: seen });
    expect(decodeSharedClientMessage(SHARED_PING).ok).toBe(false);
  });

  it('counts UTF-8 bytes as an encoder does', () => {
    for (const text of ['', 'abc', 'é', '€', '😀', 'a😀é€', '\ud800', '\ud800a', '\udc00\ud800'])
      expect(getUtf8Size(text), JSON.stringify(text)).toBe(new TextEncoder().encode(text).length);
  });
});

describe('who may send what', () => {
  it('lets a viewer say hello, show presence and say what they have read only', () => {
    const types = ['hello', 'presence', 'seen', 'change', 'preview', 'bring'] as const;
    const allowed = (role: 'owner' | 'editor' | 'viewer') => types.filter((type) => canSendSharedMessage(role, type));
    expect(allowed('owner')).toEqual(types);
    expect(allowed('editor')).toEqual(types);
    expect(allowed('viewer')).toEqual(['hello', 'presence', 'seen']);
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

describe('order keys of a whole chart', () => {
  type Item = { id: string; z: string | null };
  const isInOrder = (items: readonly Item[]) =>
    items.every((item, index) => {
      const next = items[index + 1];
      return !next || item.z! < next.z! || (item.z === next.z && item.id < next.id);
    });
  const reorder = (items: Item[]): { items: Item[]; count: number } => {
    const keys = assignOrderKeys(items);
    return { items: items.map((item) => ({ ...item, z: keys.get(item.id) ?? item.z })), count: keys.size };
  };

  it('take 5,000 inserts into one gap, giving a few neighbours new keys now and then', () => {
    for (const side of [1, 2]) {
      let items = reorder(['a', 'b', 'c', 'd'].map((id) => ({ id, z: null }))).items;
      let count = 0;
      let longest = 0;
      let most = 0;
      for (let index = 0; index < 5_000; index++) {
        // Always beside the same drawing, before or after the last one put there.
        const at = side === 1 ? 2 : items.length - 2;
        const result = reorder([...items.slice(0, at), { id: `n${index}`, z: null }, ...items.slice(at)]);
        items = result.items;
        count += result.count;
        most = Math.max(most, result.count);
        longest = Math.max(longest, ...items.slice(Math.max(0, at - 40), at + 40).map(({ z }) => z!.length));
      }
      expect(isInOrder(items)).toBe(true);
      expect(longest).toBeLessThanOrEqual(24);
      expect(most).toBeLessThan(200);
      expect(count).toBeLessThan(10_000);
    }
  }, 60_000);

  it('change only what moved', () => {
    const items = reorder(['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, z: null }))).items;
    expect(reorder(items).count).toBe(0);
    expect([...assignOrderKeys([items[4]!, ...items.slice(0, 4)]).keys()]).toEqual(['e']);
  });

  it('make room between equal keys', () => {
    const items = [
      { id: 'a', z: 'V' },
      { id: 'new', z: null },
      { id: 'b', z: 'V' },
      { id: 'c', z: 'V' },
    ];
    expect(isInOrder(reorder(items).items)).toBe(true);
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
    expect(createSharedSnapshot(before)).toEqual(createSharedSnapshot(createSharedRoom()));
  });

  it('lets the last change win, also one made on an older version', () => {
    const second = apply(withLine, change('o2', { upserts: [upsert(line('a', 2), 1)] }), other).state;
    const third = apply(second, change('o3', { upserts: [upsert(line('a', 3), 1)] })).state;
    expect(third.drawings.get('a')).toEqual({ drawing: line('a', 3), z: 'V', rev: 3, by: 'ann' });
  });

  it('applies a change once, and confirms it again to its author', () => {
    const newer = apply(withLine, change('o2', { upserts: [upsert(line('a', 2), 1)] }), other).state;
    const again = apply(newer, change('o1', { upserts: [upsert(line('a'))] }));
    expect(again).toMatchObject({
      type: 'duplicate',
      message: { seq: 1, opId: 'o1', by: 'ann', upserts: [], deletes: [] },
    });
    expect(again.state).toBe(newer);
  });

  it('keeps two people with the same change id apart', () => {
    const both = apply(withLine, change('o1', { upserts: [upsert(line('b'))] }), other);
    expect(both).toMatchObject({ type: 'applied', message: { seq: 2, opId: 'o1', by: 'bob' } });
    expect([...both.state.drawings.keys()]).toEqual(['a', 'b']);
    expect(apply(both.state, change('o1', { deletes: [{ id: 'a', baseRev: 1 }] }), other).message).toMatchObject({
      by: 'bob',
      seq: 2,
    });
    expect(apply(both.state, change('o1', { deletes: [{ id: 'a', baseRev: 1 }] })).message).toMatchObject({
      by: 'ann',
      seq: 1,
    });
  });

  it('asks for the role first, also for a change it has already', () => {
    const viewer = { memberId: 'ann', role: 'viewer' } as const;
    const again = applyChange(withLine, viewer, change('o1', { upserts: [upsert(line('a'))] }));
    expect(again).toMatchObject({ type: 'rejected', message: { reason: 'readOnly' } });
  });

  it('refuses an edit of a deleted drawing as gone, with everything else in the change', () => {
    const gone = apply(withLine, change('o2', { deletes: [{ id: 'a', baseRev: 1 }] }), other);
    expect(gone.message).toMatchObject({ seq: 2, deletes: ['a'] });
    const late = apply(gone.state, change('o3', { upserts: [upsert(line('a', 9), 1), upsert(line('b'))] }));
    expect(late).toMatchObject({ type: 'rejected', message: { reason: 'gone', current: [] } });
    expect(late.state).toBe(gone.state);
  });

  it('refuses an edit of a drawing it has forgotten', () => {
    const forgotten = createSharedRoom({ seq: 9, drawings: [] });
    const result = apply(forgotten, change('o', { upserts: [upsert(line('a'), 4)] }));
    expect(result).toMatchObject({ type: 'rejected', message: { reason: 'gone' } });
  });

  it('creates a drawing only under an id nobody used before', () => {
    const create = change('o9', { upserts: [upsert(line('a', 9))] });
    expect(apply(withLine, create, other).message).toMatchObject({
      reason: 'idTaken',
      current: [{ drawing: { id: 'a' }, rev: 1 }],
    });
    const gone = apply(withLine, change('o2', { deletes: [{ id: 'a', baseRev: 1 }] })).state;
    expect(apply(gone, create, other).message).toMatchObject({ reason: 'idTaken', current: [] });
  });

  it('brings a deleted drawing back with restore, also once the delete is forgotten', () => {
    const gone = apply(withLine, change('o2', { deletes: [{ id: 'a', baseRev: 1 }] })).state;
    const back = apply(gone, change('o3', { upserts: [upsert(line('a'), 2, true)] })).state;
    expect(back.drawings.get('a')?.rev).toBe(3);
    expect(back.deleted.size).toBe(0);
    expect(apply(back, change('o4', { upserts: [upsert(line('a', 5), 3)] })).state.drawings.get('a')?.rev).toBe(4);
    const forgotten = createSharedRoom({ seq: 9, drawings: [] });
    expect(apply(forgotten, change('o', { upserts: [upsert(line('a'), 4, true)] })).type).toBe('applied');
  });

  it('gives a change that alters nothing no number and keeps no trace of it', () => {
    const same = change('o2', { upserts: [upsert(line('a'), 1)], deletes: [{ id: 'x', baseRev: 1 }] });
    const result = apply(withLine, same, other);
    expect(result).toMatchObject({ type: 'unchanged', message: { seq: 1, by: 'bob', upserts: [], deletes: [] } });
    expect(result.state).toBe(withLine);
  });

  it('leaves out the part of a change that alters nothing', () => {
    const { a, ...reordered } = { a: 1, ...Object.fromEntries(Object.entries(line('a')).reverse()) };
    expect(a).toBe(1);
    const mixed = change('o2', { upserts: [upsert(reordered as never, 1), upsert(line('b'))] });
    expect(apply(withLine, mixed).message).toMatchObject({ seq: 2, upserts: [{ drawing: { id: 'b' } }] });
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
    let state = createSharedRoom();
    let result = apply(state, change('n0', { upserts: [upsert(makeSized('n0', 60_000))] }));
    for (let index = 1; result.type === 'applied'; index++) {
      state = result.state;
      result = apply(state, change(`n${index}`, { upserts: [upsert(makeSized(`n${index}`, 60_000))] }));
    }
    expect(result.message).toMatchObject({ reason: 'roomFull' });
    expect(state.bytes).toBeLessThanOrEqual(SHARED_SESSION_LIMITS.roomBytes);
    expect(state.bytes).toBeGreaterThan(SHARED_SESSION_LIMITS.roomBytes - 62_000);
    const smaller = apply(
      state,
      change('s', { upserts: [upsert(line('n0'), 1)], deletes: [{ id: 'n1', baseRev: 2 }] }),
    ).state;
    expect(smaller.bytes).toBe(createSharedRoom({ seq: 0, drawings: [...smaller.drawings.values()] }).bytes);
  });

  it("remembers each person's changes and deletes separately, and forgets their oldest first", () => {
    const { rememberedDeletes, rememberedChanges } = SHARED_SESSION_LIMITS;
    const people = ['bob', 'ann'];
    const list = <T>(length: number, make: (by: string, seq: number) => T) =>
      people.flatMap((by) => Array.from({ length }, (_, seq) => make(by, seq)));
    const room = createSharedRoom({
      seq: 9_000,
      drawings: [record],
      deleted: list(rememberedDeletes, (by, seq) => ({ id: `${by}${seq}`, by, seq })),
      applied: list(rememberedChanges, (by, seq) => ({ opId: `p${seq}`, by, seq })),
    });
    const { state } = apply(room, change('o', { deletes: [{ id: 'a', baseRev: 1 }] }));
    const of = <T extends { by: string }>(entries: { values(): Iterable<T> }, by: string): T[] =>
      [...entries.values()].filter((entry) => entry.by === by);
    expect(of(state.deleted, 'bob')).toEqual(of(room.deleted, 'bob'));
    expect(of(state.applied, 'bob')).toEqual(of(room.applied, 'bob'));
    const deleted = of(state.deleted, 'ann').map(({ id }) => id);
    expect([deleted.length, deleted[0], deleted.at(-1)]).toEqual([rememberedDeletes, 'ann1', 'a']);
    const applied = of(state.applied, 'ann').map(({ opId }) => opId);
    expect([applied.length, applied[0], applied.at(-1)]).toEqual([rememberedChanges, 'p1', 'o']);
  });

  /** A room that remembers all it can: 40 people share the deletes evenly, and each has a share of the changes. */
  const createFullRoom = (drawings: SharedDrawingRecord[] = [record], people = 40) => {
    const { roomRememberedDeletes, roomRememberedChanges } = SHARED_SESSION_LIMITS;
    const list = <T>(length: number, make: (by: string, seq: number) => T) =>
      Array.from({ length }, (_, seq) => make(`p${seq % people}`, seq));
    return createSharedRoom({
      seq: 90_000,
      drawings,
      deleted: list(roomRememberedDeletes, (by, seq) => ({ id: `x${seq}`, by, seq })),
      applied: list(roomRememberedChanges, (by, seq) => ({ opId: `o${seq}`, by, seq })),
    });
  };

  it('forgets people who left first when the room is full, then whoever has the most', () => {
    const { roomRememberedChanges } = SHARED_SESSION_LIMITS;
    let state = createFullRoom();
    const countOf = (by: string) => [...state.applied.values()].filter((entry) => entry.by === by).length;
    const work = (memberId: string, count: number) => {
      for (let index = 0; index < count; index++) {
        const drawing = line('a', state.seq);
        const edit = change(`${memberId}-${state.seq}`, { upserts: [upsert(drawing, state.drawings.get('a')!.rev)] });
        state = applyChange(state, { memberId, role: 'editor' }, edit).state;
      }
      expect(state.applied.size).toBe(roomRememberedChanges);
    };
    for (let index = 0; index < 40; index++) noteSharedPresence(state, `p${index}`, true);
    noteSharedPresence(state, 'p7', false);
    noteSharedPresence(state, 'p3', false);
    work('new', 125);
    expect([countOf('p7'), countOf('p3'), countOf('p1'), countOf('new')]).toEqual([63, 62, 125, 125]);
    work('new', 5);
    expect([countOf('p7'), countOf('p3'), countOf('new')]).toEqual([60, 60, 130]);
    noteSharedPresence(state, 'p7', true);
    noteSharedPresence(state, 'p3', true);
    // `new` holds the most now, so their own oldest go, and nobody else loses anything.
    work('new', 5);
    expect([countOf('p3'), countOf('p1'), countOf('new')]).toEqual([60, 125, 130]);
    work('other', 5);
    expect([countOf('p3'), countOf('p1'), countOf('new'), countOf('other')]).toEqual([60, 125, 125, 5]);
  });

  it("keeps everyone's newest change through storage, also when that is more than a room should remember", () => {
    const { roomRememberedChanges } = SHARED_SESSION_LIMITS;
    const applied = Array.from({ length: roomRememberedChanges + 20 }, (_, seq) => ({
      opId: `o${seq}`,
      by: `p${seq % (roomRememberedChanges + 10)}`,
      seq,
    }));
    const { state } = apply(
      createSharedRoom({ seq: 90_000, drawings: [record], applied }),
      change('o', { deletes: [{ id: 'a', baseRev: 1 }] }),
    );
    const stored = createSharedSnapshot(createSharedRoom(wire(createSharedSnapshot(state)))).applied;
    expect(stored).toEqual(createSharedSnapshot(state).applied);
    const newest = new Map(applied.map((entry) => [entry.by, entry.opId]));
    expect(new Map([...stored].map((entry) => [entry.by, entry.opId]))).toEqual(newest.set('ann', 'o'));
  });

  it('costs the same however much the room remembers', () => {
    // Copying or walking a map goes through these, so it would show here whatever the machine's speed.
    const work = { steps: 0 };
    const patched: [object, string, unknown][] = [];
    const count = (target: object, name: string) => {
      const original = Reflect.get(target, name) as (...args: unknown[]) => unknown;
      patched.push([target, name, original]);
      Reflect.set(target, name, function (this: unknown, ...args: unknown[]) {
        work.steps += 1;
        return original.apply(this, args);
      });
    };
    const measure = (state: SharedRoomState): number => {
      const parts = { upserts: [upsert(line('a', 9), 1), upsert(line('new'))], deletes: [{ id: 'b', baseRev: 1 }] };
      const before = work.steps;
      const result = applyChange(state, editor, change('fresh', parts));
      const { steps } = work;
      expect(result.type).toBe('applied');
      return steps - before;
    };
    const records = [record, { ...record, drawing: line('b') }];
    const [fresh, full] = [createSharedRoom({ seq: 1, drawings: records }), createFullRoom(records)];
    // 2,500 people with two changes each: nobody has more than anyone else.
    const tied = createFullRoom(records, 2_500);
    for (let index = 0; index < 2_500; index++) noteSharedPresence(tied, `p${index}`, true);
    try {
      for (const target of [Map.prototype, Set.prototype]) {
        for (const name of ['get', 'has', 'set', 'add', 'delete']) if (name in target) count(target, name);
      }
      count(Object.getPrototypeOf(new Map().entries()) as object, 'next');
      count(Object.getPrototypeOf(new Set().values()) as object, 'next');
      const [cost, fullCost, tiedCost] = [measure(fresh), measure(full), measure(tied)];
      expect(cost).toBeGreaterThan(5);
      // The rest is dropping one oldest entry from each full list, and finding whose.
      expect(Math.max(fullCost, tiedCost) - cost).toBeLessThan(120);
    } finally {
      for (const [target, name, original] of patched) Reflect.set(target, name, original);
    }
  });

  it('reads an older version of a room as it was, also after much has been forgotten since', () => {
    const start = createFullRoom();
    const before = createSharedSnapshot(createFullRoom());
    let state = start;
    for (let index = 0; index < 300; index++) {
      const id = `n${index}`;
      state = apply(state, change(`c${index}`, { upserts: [upsert(line(id))] })).state;
      state = apply(state, change(`d${index}`, { deletes: [{ id, baseRev: state.seq }] })).state;
    }
    const after = createSharedSnapshot(state);
    expect(createSharedSnapshot(start)).toEqual(before);
    expect(createSharedSnapshot(state)).toEqual(after);
    expect(apply(start, change('c0', { upserts: [upsert(line('n0'))] })).type).toBe('applied');
    expect(apply(state, change('c299', { upserts: [upsert(line('n299'))] })).type).toBe('duplicate');
  });

  it('comes back from storage the same', () => {
    const { state } = apply(
      withLine,
      change('o2', { upserts: [upsert(line('b'))], deletes: [{ id: 'a', baseRev: 1 }] }),
    );
    const again = createSharedRoom(wire(createSharedSnapshot(state)));
    expect(createSharedSnapshot(again)).toEqual(createSharedSnapshot(state));
    expect(again.bytes).toBe(state.bytes);
  });
});

describe("a client's copy", () => {
  const welcome = (state: SharedRoomState) => ({
    type: 'welcome' as const,
    memberId: 'ann',
    role: 'editor' as const,
    seq: state.seq,
    market: 'X:BTCUSD',
    drawings: listSharedDrawings(state),
    members: [{ memberId: 'ann', name: 'Ann', role: 'editor' as const, guest: false }],
  });

  it('starts from a welcome, ignores a repeat and reports a gap', () => {
    const room = createSharedRoom();
    const first = apply(room, change('o1', { upserts: [upsert(line('a'))] }));
    const second = apply(first.state, change('o2', { upserts: [upsert(line('b'))] }));
    const third = apply(second.state, change('o3', { deletes: [{ id: 'a', baseRev: 1 }] }));
    const messages = [first, second, third].map(({ message }) => message as ChangesMessage);
    expect(applyToSharedCopy(null, messages[0]!)).toEqual({ type: 'gap', copy: null });
    const copy = applyToSharedCopy(null, welcome(room)).copy!;
    expect(applyToSharedCopy(copy, messages[1]!)).toEqual({ type: 'gap', copy });
    const one = applyToSharedCopy(copy, messages[0]!);
    expect(one).toMatchObject({ type: 'applied', copy: { seq: 1 } });
    expect(applyToSharedCopy(one.copy, messages[0]!)).toEqual({ type: 'ignored', copy: one.copy });
    const three = applyToSharedCopy(applyToSharedCopy(one.copy, messages[1]!).copy, messages[2]!).copy!;
    expect([three.seq, [...three.drawings.keys()]]).toEqual([3, ['b']]);
    expect(applyToSharedCopy(copy, welcome(third.state)).copy).toEqual(three);
  });

  it('holds the room limits too', () => {
    const { drawings: most } = SHARED_SESSION_LIMITS;
    const records = Array.from({ length: most }, (_, index) => ({ ...record, drawing: line(`d${index}`) }));
    const { copy } = applyToSharedCopy(null, welcome(createSharedRoom({ seq: 1, drawings: records })));
    const add = { type: 'changes', seq: 2, opId: 'o', by: 'ann', upserts: [record], deletes: [] } as const;
    expect(applyToSharedCopy(copy, add)).toEqual({ type: 'overLimit', copy });
    expect(applyToSharedCopy(copy, { ...add, deletes: ['d0'] }).type).toBe('applied');
    const large = Array.from({ length: 36 }, (_, index) => ({ ...record, drawing: makeSized(`l${index}`, 60_000) }));
    expect(applyToSharedCopy(null, welcome(createSharedRoom({ seq: 1, drawings: large }))).type).toBe('overLimit');
  });

  it('takes a confirmation that is ahead as a gap, because the change itself never came', () => {
    const { state, message } = apply(createSharedRoom(), change('o1', { upserts: [upsert(line('a'))] }));
    const copy = applyToSharedCopy(null, welcome(createSharedRoom())).copy;
    const again = apply(state, change('o1', { upserts: [upsert(line('a'))] })).message as ChangesMessage;
    const unchanged = apply(state, change('o2', { deletes: [{ id: 'x', baseRev: 1 }] })).message as ChangesMessage;
    for (const confirmation of [again, unchanged]) {
      expect(confirmation.seq).toBe(1);
      expect(applyToSharedCopy(copy, confirmation)).toEqual({ type: 'gap', copy });
      const current = applyToSharedCopy(copy, message as ChangesMessage).copy;
      expect(applyToSharedCopy(current, confirmation)).toEqual({ type: 'ignored', copy: current });
    }
  });

  it('is the room as it was at every step, through random changes, repeats and losses', () => {
    let seed = 11;
    const random = (limit: number): number => (seed = (seed * 48_271) % 2_147_483_647) % limit;
    let state = createSharedRoom();
    const asList = (drawings: ReadonlyMap<string, SharedDrawingRecord>) =>
      [...drawings.values()].sort(compareSharedDrawings);
    /** The room after each `seq`, which a copy at that `seq` has to equal. */
    const history = [asList(state.drawings)];
    // One hears everything and gets a single welcome, at the start. The other loses some and has to ask again.
    let whole = applyToSharedCopy(null, welcome(state)).copy;
    let lossy = whole;
    const counts: Record<string, number> = { welcomes: 0 };
    for (let index = 0; index < 4_000; index++) {
      const id = `d${random(40)}`;
      const baseRev = state.drawings.get(id)?.rev ?? random(3);
      const isDelete = random(4) === 0 && baseRev > 0;
      const upserts = [upsert(line(id, random(3)), baseRev, baseRev > 0 && random(3) === 0)];
      const message = change(`o${random(2_000)}`, isDelete ? { deletes: [{ id, baseRev }] } : { upserts });
      const result = apply(state, message, random(2) ? editor : other);
      state = result.state;
      history[state.seq] = asList(state.drawings);
      counts[result.type] = (counts[result.type] ?? 0) + 1;
      if (result.message.type !== 'changes') continue;
      for (let times = random(5) === 0 ? 2 : 1; times > 0; times--) {
        const next = applyToSharedCopy(whole, wire(result.message));
        expect(next.type).not.toBe('gap');
        whole = next.copy;
      }
      expect(whole!.seq).toBe(state.seq);
      expect(asList(whole!.drawings)).toEqual(history[state.seq]);
      expect(whole!.bytes).toBe(state.bytes);
      if (random(10) === 0) continue;
      const next = applyToSharedCopy(lossy, wire(result.message));
      expect(asList(next.copy!.drawings)).toEqual(history[next.copy!.seq]);
      if (next.type === 'gap') counts.welcomes! += 1;
      lossy = next.type === 'gap' ? applyToSharedCopy(lossy, wire(welcome(state))).copy : next.copy;
    }
    expect(Object.keys(counts).sort()).toEqual(['applied', 'duplicate', 'rejected', 'unchanged', 'welcomes']);
    expect(counts.welcomes).toBeGreaterThan(50);
    expect(state.bytes).toBe(createSharedRoom({ seq: 0, drawings: [...state.drawings.values()] }).bytes);
  });
});

describe('indicators in a room', () => {
  const ema = (id: string, parts: Partial<SharedIndicator> = {}): SharedIndicator => ({
    id,
    source: { type: 'builtin', id: 'ema' },
    paneId: 'main',
    visible: true,
    inputs: { input_Length: 20 },
    styles: [],
    ...parts,
  });
  const put = (indicator: SharedIndicator, baseRev = 0, restore?: boolean) => ({
    indicator,
    z: 'V',
    baseRev,
    ...(restore === undefined ? {} : { restore }),
  });
  const isOk = (indicator: unknown) =>
    parseSharedClientMessage(change('o', { indicatorUpserts: [put(indicator as SharedIndicator)] })).ok;
  const onPane = (id: string): UserDrawing => ({ ...line(id), paneId: 'pane:rsi_1' }) as UserDrawing;

  it('takes a built-in, a listed and a private one, and nothing that could be code or a name of its own', () => {
    const { inputs: _inputs, styles: _styles, ...bare } = ema('a');
    const listed = { ...bare, source: { type: 'listed', ref: 'listing-1', name: 'Squeeze' } };
    const secret = { ...bare, source: { type: 'private' } };
    expect([isOk(ema('a')), isOk(bare), isOk(listed), isOk(secret)]).toEqual([true, true, true, true]);
    for (const bad of [
      { ...ema('a'), code: 'plot(close)' },
      { ...ema('a'), name: 'mine' },
      { ...secret, inputs: {} },
      { ...secret, source: { type: 'private', name: 'mine' } },
      { ...secret, source: { type: 'private', ref: 'x' } },
      { ...listed, styles: [] },
      { ...listed, source: { type: 'listed', ref: 'listing-1' } },
      { ...ema('a'), paneId: 'pane_1' },
      { ...ema('a'), paneId: 'pane:' },
      { ...ema('a'), inputs: { nested: { a: 1 } } },
      { ...ema('a'), inputs: Object.fromEntries(Array.from({ length: 65 }, (_, index) => [`i${index}`, 1])) },
      { ...ema('a'), inputs: Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`i${i}`, 'x'.repeat(500)])) },
    ]) {
      expect(isOk(bad), JSON.stringify(bad).slice(0, 120)).toBe(false);
    }
  });

  it('keeps of a built-in only what it has, so no text travels in its settings', () => {
    const inputs = { input_Length: 50, input_Note: 'hello', input_0: 3, __proto__x: 'hello' };
    const styles = [
      { plotId: 'plot_EMA', color: '#ff0000', note: 'hello' },
      { plotId: 'hello', color: '#ff0000' },
    ] as unknown as SharedIndicator['styles'];
    const result = apply(createSharedRoom(), change('o', { indicatorUpserts: [put(ema('a', { inputs, styles }))] }));
    expect(listSharedIndicators(result.state)[0]!.indicator).toEqual(
      ema('a', { inputs: { input_Length: 50 }, styles: [{ plotId: 'plot_EMA', color: '#ff0000' }] }),
    );
    expect(JSON.stringify(result)).not.toContain('hello');
  });

  it('refuses one that shows an account, and one it does not know', () => {
    for (const id of ['pnlCard', 'risk', 'nobody']) {
      const message = change('o', { indicatorUpserts: [put(ema('a', { source: { type: 'builtin', id } }))] });
      expect(apply(createSharedRoom(), message).message).toMatchObject({ type: 'rejected', reason: 'invalid' });
    }
  });

  it('follows the rules of drawings: last one wins, deletes stay, a restore brings back, a repeat is applied once', () => {
    const added = apply(createSharedRoom(), change('1', { indicatorUpserts: [put(ema('a'))] }));
    const hide = change('2', { indicatorUpserts: [put(ema('a', { visible: false }), 1)] });
    const hidden = apply(added.state, hide);
    expect(hidden.message).toMatchObject({ seq: 2, upserts: [], deletes: [], indicatorUpserts: [{ rev: 2, by: 'ann' }] });
    expect(apply(hidden.state, hide).type).toBe('duplicate');
    expect(apply(hidden.state, { ...hide, opId: '3' }).type).toBe('unchanged');
    const gone = apply(hidden.state, change('4', { indicatorDeletes: [{ id: 'a', baseRev: 2 }] }), other);
    expect(gone.message).toMatchObject({ indicatorDeletes: ['a'] });
    expect([gone.state.indicators.size, gone.state.bytes]).toEqual([0, 0]);
    const reason = (edit: ReturnType<typeof put>) =>
      (apply(gone.state, change('5', { indicatorUpserts: [edit] })).message as { reason?: string }).reason;
    expect([reason(put(ema('a'), 2)), reason(put(ema('a')))]).toEqual(['gone', 'idTaken']);
    expect(apply(gone.state, change('5', { indicatorUpserts: [put(ema('a'), 2, true)] })).type).toBe('applied');
  });

  it('never gives a drawing and an indicator one id', () => {
    const { state } = apply(createSharedRoom(), change('1', { indicatorUpserts: [put(ema('a'))] }));
    expect(apply(state, change('2', { upserts: [upsert(line('a'))] })).message).toMatchObject({ reason: 'idTaken' });
    const withLine = apply(createSharedRoom(), change('1', { upserts: [upsert(line('b'))] })).state;
    const taken = apply(withLine, change('2', { indicatorUpserts: [put(ema('b'))] }));
    expect(taken.message).toMatchObject({ reason: 'idTaken', current: [{ drawing: { id: 'b' } }] });
    const both = change('o', { upserts: [upsert(line('c'))], indicatorUpserts: [put(ema('c'))] });
    expect(parseSharedClientMessage(both).ok).toBe(false);
  });

  it('holds the limit on indicators, and counts their size', () => {
    const { indicators: most } = SHARED_SESSION_LIMITS;
    const full = Array.from({ length: most }, (_, index) => put(ema(`i${index}`)));
    const { state } = apply(createSharedRoom(), change('1', { indicatorUpserts: full }));
    expect(state.bytes).toBeGreaterThan(0);
    const more = change('2', { indicatorUpserts: [put(ema('more'))] });
    expect(apply(state, more).message).toMatchObject({ reason: 'tooManyIndicators' });
    expect(apply(state, { ...more, indicatorDeletes: [{ id: 'i0', baseRev: 1 }] }).type).toBe('applied');
    expect(parseSharedClientMessage(change('3', { indicatorUpserts: [...full, put(ema('more'))] })).ok).toBe(false);
  });

  it('comes back from storage the same, and a room stored before indicators opens without any', () => {
    const { state } = apply(createSharedRoom(), change('1', { indicatorUpserts: [put(ema('a'))], upserts: [upsert(line('b'))] }));
    const snapshot = wire(createSharedSnapshot(state));
    const reopened = createSharedRoom(snapshot);
    expect([reopened.bytes, listSharedIndicators(reopened)]).toEqual([state.bytes, listSharedIndicators(state)]);
    const { indicators: _indicators, ...older } = snapshot;
    expect(createSharedRoom(older).indicators.size).toBe(0);
  });

  it('keeps a client copy equal to the room', () => {
    const member = { memberId: 'ann', name: 'Ann', role: 'editor' as const, guest: false };
    let state = createSharedRoom();
    let copy = applyToSharedCopy(null, {
      type: 'welcome',
      memberId: 'ann',
      role: 'editor',
      seq: 0,
      market: 'X:BTCUSD',
      drawings: [],
      indicators: [],
      members: [member],
    }).copy;
    for (const message of [
      change('1', { indicatorUpserts: [put(ema('a')), put(ema('b'))] }),
      change('2', { indicatorUpserts: [put(ema('a', { visible: false }), 1)], upserts: [upsert(onPane('c'))] }),
      change('3', { indicatorDeletes: [{ id: 'b', baseRev: 1 }] }),
    ]) {
      const result = apply(state, message);
      state = result.state;
      const taken = applyToSharedCopy(copy, result.message as ChangesMessage);
      expect(taken.type).toBe('applied');
      copy = taken.copy;
    }
    expect(copy).toEqual({
      seq: state.seq,
      bytes: state.bytes,
      drawings: new Map(state.drawings),
      indicators: new Map(state.indicators),
    });
  });

  it('says in `hello` what it can, and a server ignores what it does not know', () => {
    const hello = { type: 'hello', v: 1, clientId: 'c', can: ['indicators', 'later'] };
    expect(parseSharedClientMessage(hello)).toEqual({ ok: true, value: hello });
    expect(parseSharedClientMessage({ ...hello, can: 'indicators' }).ok).toBe(false);
  });

  it('leaves a message for an older client as it was when it has no indicators', () => {
    const { message } = apply(createSharedRoom(), change('1', { upserts: [upsert(line('a'))] }));
    expect(withoutIndicators(message)).toEqual(message);
    expect(Object.keys(message).sort()).toEqual(['by', 'deletes', 'opId', 'seq', 'type', 'upserts']);
  });

  it('never gives an older client a list longer than it takes', () => {
    const { drawings: most } = SHARED_SESSION_LIMITS;
    const deletes = Array.from({ length: most }, (_, index) => `d${index}`);
    const message = { type: 'changes', seq: 1, opId: 'o', by: 'ann', upserts: [], deletes, indicatorDeletes: ['a'] } as const;
    expect(withoutIndicators(message)).toEqual({ type: 'changes', seq: 1, opId: 'o', by: 'ann', upserts: [], deletes });
  });
});
