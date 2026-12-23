import type { ChartSettings } from '../state/chartState';
import type { ResolutionString } from '../types';
import type { UserDrawing } from './types';

import { describe, expect, it } from 'vitest';

import { fromTvFormat } from '../transformer/fromTvFormat';
import { toTvFormat } from '../transformer/toTvFormat';
import { createUserDrawingId } from './drawingId';
import { createUserDrawingState } from './input';
import {
  isSameMarket,
  keepStoredMarketDrawings,
  readLayoutDrawings,
  renewTakenIds,
  takeMarketDrawings,
} from './marketDrawings';

const A = 'BYBITV5:ETHUSDT';
const B = 'BINANCE:BTCUSDT';
const C = 'BINANCE:SOLUSDT';
const D = 'BINANCE:XRPUSDT';
const A_ELSEWHERE = 'BINANCE:ETHUSDT';

/** `id@price`: the price stands for a drawing's content, so an edit is a new price, made later. `~n` sets `createdAt`. */
const line = (drawing: string): UserDrawing => ({
  id: drawing.split('@')[0]!,
  kind: 'horizontalLine',
  paneId: 'main',
  price: parseInt(drawing.split('@')[1]!),
  visible: true,
  locked: false,
  createdAt: Number(drawing.split('~')[1] ?? 1),
  updatedAt: parseInt(drawing.split('@')[1]!),
  style: { lineColor: '#38bdf8', lineWidth: 1, lineStyle: 'solid' },
});
const short = (drawings: readonly UserDrawing[] = []) =>
  drawings.map((drawing) => `${drawing.id}@${drawing.kind === 'horizontalLine' ? drawing.price : '?'}`);
const shortMap = (markets: Iterable<[string, UserDrawing[]]>) =>
  Object.fromEntries([...markets].map(([market, drawings]) => [market, short(drawings)]));

type Drawings = Record<string, string[]>;
const settings = (symbol: string, top: string[], map?: Drawings): ChartSettings => ({
  symbol,
  interval: '60' as ResolutionString,
  showVolume: true,
  showIndicatorOutputAxisLabels: true,
  volumeHeight: 0.2,
  chartType: 'candle',
  autoScale: true,
  indicators: [],
  userDrawingState: createUserDrawingState({ drawings: top.map(line) }),
  marketDrawings:
    map && Object.fromEntries(Object.entries(map).map(([market, drawings]) => [market, drawings.map(line)])),
  version: 1,
});
const stored = (symbol: string, top: string[], map: Drawings) =>
  fromTvFormat(toTvFormat(settings(symbol, top, map), 'Layout')).data;
const read = (layout: ChartSettings, owner?: string) => shortMap(readLayoutDrawings(layout, owner));

/** The same layout with its map entries in every possible order. */
const everyOrder = (layout: ChartSettings): ChartSettings[] => {
  const orders = <T>(items: T[]): T[][] =>
    items.length < 2
      ? [items]
      : items.flatMap((item, index) =>
          orders(items.filter((_, other) => other !== index)).map((rest) => [item, ...rest]),
        );
  return orders(Object.entries(layout.marketDrawings ?? {})).map((entries) => ({
    ...layout,
    marketDrawings: Object.fromEntries(entries),
  }));
};

describe('isSameMarket', () => {
  it.each([
    ['ETHUSDT', A, true],
    [A, 'ETHUSDT', true],
    ['ETHUSDT', 'ETHUSDT', true],
    ['bybitv5:ETHUSDT', A, true],
    [A, A_ELSEWHERE, false],
    ['BTCUSDT', A, false],
  ])('%s and %s: %s', (a, b, expected) => expect(isSameMarket(a, b)).toBe(expected));
});

/**
 * Layouts exactly as a shared store's database trigger left them after saves from an older build,
 * which sends no map and shows its drawings on every market. Entry order is the trigger's own.
 */
describe('reading a layout an older build saved over (TEAL-859)', () => {
  const apart = { [A]: ['a1@1'], [B]: ['b1@1'] };

  it.each<[string, ChartSettings, Drawings]>([
    ['on A', stored(A, ['b1@1'], { [A]: ['a1@1'], [B]: ['b1@1'] }), apart],
    ['on A, then C', stored(C, ['b1@1'], { [B]: ['b1@1'], [A]: ['b1@1', 'a1@1'] }), apart],
    ['on C, then A', stored(A, ['b1@1'], { [A]: ['a1@1'], [B]: ['b1@1'], [C]: ['b1@1'] }), apart],
    ['on bare A', stored('ETHUSDT', ['b1@1'], { [A]: ['a1@1'], [B]: ['b1@1'] }), apart],
    ['on bare A, then bare C', stored('SOLUSDT', ['b1@1'], { [B]: ['b1@1'], [A]: ['b1@1', 'a1@1'] }), apart],
  ])('gives every drawing back to its market after a save %s', (_name, layout, expected) => {
    expect(read(layout)).toEqual(expected);
  });

  it.each([
    ['qualified', B, A],
    ['bare', 'BTCUSDT', 'ETHUSDT'],
  ])('keeps an edit made after going to A and back to B, with a %s owner', (_name, ownerB, ownerA) => {
    const map = { [B]: ['b1@1'], [A]: ['b1@1', 'a1@1'] };
    expect(read(stored(ownerB, ['b1@2'], map))).toEqual({ [A]: ['a1@1'], [B]: ['b1@2'] });

    // Back on A, its entry holds b1 too. Nothing is lost or doubled, but b1 is now on A.
    const back = stored(ownerA, ['b1@2'], { [A]: ['b1@1', 'a1@1'], [B]: ['b1@2'] });
    expect(read(back)).toEqual({ [A]: ['b1@2', 'a1@1'] });
  });

  it.each([
    ['qualified', stored(A, ['a1@2'], { [A]: ['a1@1'], [B]: ['a1@1'] })],
    ['bare', stored('ETHUSDT', ['a1@2'], { [A]: ['a1@1'], BTCUSDT: ['a1@1'] })],
  ])("keeps the owner's own edit after going to B and back, with a %s owner", (_name, layout) => {
    expect(read(layout)).toEqual({ [A]: ['a1@2'] });
  });
});

describe('a layout an older build took through three markets (A, B, A, C, A)', () => {
  // The trigger moves the market just left to the end, so a carried copy of a1 comes first.
  const five = { [B]: ['a1@1'], [A]: ['a1@1'], [C]: ['a1@1', 'c1@1'] };
  const bareFive = { BTCUSDT: ['a1@1'], [A]: ['a1@1'], [C]: ['a1@1', 'c1@1'] };
  const layouts: [string, ChartSettings][] = [
    ['qualified', stored(A, ['a1@2'], five)],
    ['bare', stored('ETHUSDT', ['a1@2'], bareFive)],
  ];
  const expected = { [A]: ['a1@2'], [C]: ['c1@1'] };

  it.each(layouts)("keeps the owner's edit on the owner, with a %s owner", (_name, layout) => {
    expect(read(layout)).toEqual(expected);
  });

  it.each(layouts)('reads the same for every order of the map, with a %s owner', (_name, layout) => {
    const all = everyOrder(layout);
    expect(all).toHaveLength(6);
    for (const reordered of all) expect(read(reordered)).toEqual(expected);
  });

  it.each([
    ['qualified', stored(D, ['a1@2'], { [B]: ['a1@1'], [C]: ['a1@1', 'c1@1'], [A]: ['a1@2'] })],
    ['bare', stored('XRPUSDT', ['a1@2'], { BTCUSDT: ['a1@1'], [C]: ['a1@1', 'c1@1'], [A]: ['a1@2'] })],
  ])('still has the edit after it goes on to a fourth market, with a %s owner', (_name, layout) => {
    for (const reordered of everyOrder(layout)) expect(read(reordered)).toEqual(expected);
  });

  it.each(layouts)('keeps the edit when a host that does not track markets saves, with a %s owner', (_name, layout) => {
    expect(read(keepStoredMarketDrawings(settings(A, ['a1@3']), layout))).toEqual({ [A]: ['a1@3'], [C]: ['c1@1'] });
    expect(read(keepStoredMarketDrawings(settings(D, ['d1@1']), layout))).toEqual({ ...expected, [D]: ['d1@1'] });
  });
});

it("moves another market's drawing to the market an older build edited it on, once it leaves", () => {
  const map = { [B]: ['b1@1'], [A]: ['b1@2', 'a1@1'] };
  for (const layout of everyOrder(stored(C, ['b1@2'], map))) expect(read(layout)).toEqual({ [A]: ['b1@2', 'a1@1'] });
});

it('reads the same whether a writer keeps the key of the market it left in place or moves it last', () => {
  // An older build left b1 in A's entry too. Two writers then file A while saving on C.
  const inPlace = stored(C, [], { [A]: ['b1@1', 'a1@1'], [B]: ['b1@1'] });
  const movedLast = stored(C, [], { [B]: ['b1@1'], [A]: ['b1@1', 'a1@1'] });
  expect(read(inPlace)).toEqual({ [A]: ['a1@1'], [B]: ['b1@1'] });
  expect(read(movedLast)).toEqual(read(inPlace));
});

it('reads carried copies without edits the same for every order of the map', () => {
  const layout = stored(D, ['b1@1'], {
    [A]: ['b1@1', 'a1@1'],
    [B]: ['b1@1'],
    [C]: ['b1@1', 'c1@1'],
    SOLUSDT: ['b1@1'],
  });
  const all = everyOrder(layout);
  expect(all).toHaveLength(24);
  for (const reordered of all) expect(read(reordered)).toEqual({ [A]: ['a1@1'], [B]: ['b1@1'], [C]: ['c1@1'] });
});

it('copies map entries it cannot read as they are when a host that does not track markets saves', () => {
  const layout = stored(A, ['a1@1'], {});
  const unreadable = { [B]: null, [C]: [null, { kind: 'future' }] } as unknown as ChartSettings['marketDrawings'];
  const next = keepStoredMarketDrawings(settings(A, ['a1@2']), { ...layout, marketDrawings: unreadable });
  expect(next.marketDrawings).toEqual(unreadable);
});

it.each([A, 'ETHUSDT', C])('keeps a map entry that is not a list when such a host saves on %s', (symbol) => {
  const marketDrawings = { [A_ELSEWHERE]: { future: 1 } } as unknown as ChartSettings['marketDrawings'];
  const next = keepStoredMarketDrawings(settings(symbol, []), { ...stored(A, ['a1@1'], {}), marketDrawings });
  expect(next.marketDrawings).toMatchObject(marketDrawings!);
});

it.each([A, 'ETHUSDT', C])('keeps drawings it cannot read under every venue when such a host saves on %s', (symbol) => {
  const future = { id: 'f1', kind: 'future' } as unknown as UserDrawing;
  const layout = stored(A, ['a1@1'], { [A_ELSEWHERE]: ['n1@1'] });
  const marketDrawings = { [A]: [future], [A_ELSEWHERE]: [...layout.marketDrawings![A_ELSEWHERE]!, future] };
  const next = keepStoredMarketDrawings(settings(symbol, []), { ...layout, marketDrawings });
  expect(next.marketDrawings![A]).toContainEqual(future);
  expect(next.marketDrawings![A_ELSEWHERE]!.map(({ id }) => id)).toEqual(['n1', 'f1']);
});

describe("the layout's own market", () => {
  it('wins over its entries, a venue entry wins over a bare one, and all are merged', () => {
    const map = { ETHUSDT: ['x@1', 'y@1', 'z@1'], [A]: ['x@2', 'y@2'] };
    expect(read(stored(A, ['x@3'], map))).toEqual({ [A]: ['x@3', 'y@2', 'z@1'] });
  });

  it('keeps an edit to a drawing filed under the bare symbol', () => {
    const layout = stored(A, ['b1@1', 'a1@2'], { ETHUSDT: ['a1@1'] });
    expect(read(layout)).toEqual({ [A]: ['b1@1', 'a1@2'] });
  });

  it('is the bare symbol until a venue claims it', () => {
    const layout = stored('ETHUSDT', ['a1@2', 'new@1'], { [A]: ['a1@1'], ETHUSDT: ['old@1'] });
    const markets = readLayoutDrawings(layout);
    expect(short(takeMarketDrawings(markets, A))).toEqual(['a1@2', 'new@1', 'old@1']);
    expect(markets.size).toBe(0);
  });

  it.each([undefined, A, A_ELSEWHERE])('never joins two venues when it is bare, claimed by %s', (owner) => {
    const layout = stored('ETHUSDT', ['a1@2', 'n1@2'], { [A]: ['a1@1'], [A_ELSEWHERE]: ['n1@1'] });
    expect(read(layout, owner)).toEqual({ [A]: ['a1@2'], [A_ELSEWHERE]: ['n1@2'] });
  });

  it('leaves the same ticker on another venue alone when it has a venue', () => {
    const layout = stored(A, ['a1@2'], { [A_ELSEWHERE]: ['n1@1'] });
    expect(read(layout)).toEqual({ [A]: ['a1@2'], [A_ELSEWHERE]: ['n1@1'] });
  });
});

describe('a save from a host that does not track markets', () => {
  it('keeps the drawings of an owner entry it never saw', () => {
    const layout = stored(A, ['b1@1'], { [A]: ['a1@1'], [B]: ['b1@1'] });
    expect(read(keepStoredMarketDrawings(settings(A, ['native@1']), layout))).toEqual({
      [A]: ['native@1', 'a1@1'],
      [B]: ['b1@1'],
    });
  });

  it.each([A, 'ETHUSDT'])('keeps an edit stored under %s when it saves another market', (owner) => {
    const layout = stored(owner, ['a1@2'], { [A]: ['a1@1'] });
    expect(read(keepStoredMarketDrawings(settings(C, ['c1@1']), layout))).toEqual({ [A]: ['a1@2'], [C]: ['c1@1'] });
  });

  it.each([
    [A, 'ETHUSDT'],
    ['ETHUSDT', A],
  ])('lets a save on %s delete what a layout on %s held', (symbol, owner) => {
    const layout = stored(owner, ['a1@1', 'a2@1'], { [B]: ['b1@1'] });
    const next = keepStoredMarketDrawings(settings(symbol, ['a1@1']), layout);
    expect(read(next)).toEqual({ [symbol]: ['a1@1'], [B]: ['b1@1'] });
  });

  it('keeps two venues apart when it saves without one', () => {
    const layout = stored(B, ['b1@1'], { [A]: ['a1@1'], [A_ELSEWHERE]: ['n1@1'] });
    expect(read(keepStoredMarketDrawings(settings('ETHUSDT', ['new@1']), layout))).toEqual({
      ETHUSDT: ['new@1'],
      [A]: ['a1@1'],
      [A_ELSEWHERE]: ['n1@1'],
      [B]: ['b1@1'],
    });
  });
});

describe('drawing ids (TEAL-859)', () => {
  const made = (drawing: string, createdAt: number): UserDrawing => ({ ...line(drawing), createdAt });

  it('never repeat, whichever chart makes them', () => {
    const all = Array.from({ length: 1000 }, createUserDrawingId);
    expect(new Set(all).size).toBe(1000);
  });

  it('are renewed only for a different drawing with a taken id', () => {
    const held = [made('d1@1', 1), made('d2@1', 1)];
    const { drawings, renewed } = renewTakenIds([made('d1@2', 2), made('d2@9', 1), made('d3@3', 3)], held);
    const fresh = renewed.get('d1')!;
    expect(short(drawings)).toEqual([`${fresh}@2`, 'd3@3']);
    expect(renewed.size).toBe(1);
    expect(short(held)).toEqual(['d1@1', 'd2@1']);
  });

  it("keep the other market's drawing when an older build goes there and back", () => {
    // The trigger's real output for ETH, BTC, ETH, once the drawing on ETH has an id of its own.
    const layout = stored(A, ['fresh@2~2'], { [A]: ['fresh@2~2'], [B]: ['fresh@2~2', 'd1@1'] });
    for (const reordered of everyOrder(layout)) expect(read(reordered)).toEqual({ [A]: ['fresh@2'], [B]: ['d1@1'] });
  });
});

/** The first four layouts are the store trigger's real output. */
const sharedIds: [string, ChartSettings, Drawings][] = [
  [
    'an older build reuses an id on another market',
    stored(A, ['d1@2~2'], { [B]: ['d1@1'] }),
    { [A]: ['d1_2@2'], [B]: ['d1@1'] },
  ],
  [
    'an older build without venues reuses an id',
    stored('ETHUSDT', ['d1@2~2'], { [B]: ['d1@1'] }),
    { ETHUSDT: ['d1_2@2'], [B]: ['d1@1'] },
  ],
  [
    'it then goes to the market that had the id',
    stored(B, ['d1@2~2'], { [B]: ['d1@1'], [A]: ['d1@2~2'] }),
    { [A]: ['d1_2@2'], [B]: ['d1@1'] },
  ],
  ['two drawings on one market share an id', stored(A, ['d1@2~2'], { [A]: ['d1@1'] }), { [A]: ['d1_2@2', 'd1@1'] }],
  [
    'three entries share an id, one a copy',
    stored(D, [], { [A]: ['d1@1'], [B]: ['d1@2~2', 'b1@1'], [C]: ['d1@1', 'c1@1', 'c2@1'] }),
    { [A]: ['d1@1'], [B]: ['d1_2@2', 'b1@1'], [C]: ['c1@1', 'c2@1'] },
  ],
  [
    'the fresh id is taken by a third drawing',
    stored(A, ['d1@2~2'], { [B]: ['d1@1', 'd1_2@3~3'] }),
    { [A]: ['d1_2_2@2'], [B]: ['d1@1', 'd1_2@3'] },
  ],
];

describe('one id on two drawings (TEAL-859)', () => {
  it.each(sharedIds)('keeps both when %s, for every order of the map', (_name, layout, expected) => {
    for (const reordered of everyOrder(layout)) expect(read(reordered)).toEqual(expected);
  });

  it.each(sharedIds)('loads and saves the same layout twice when %s', (_name, layout) => {
    const save = (from: ChartSettings) => {
      const { [from.symbol]: top = [], ...others } = Object.fromEntries(readLayoutDrawings(from));
      const next = { ...from, userDrawingState: createUserDrawingState({ drawings: top }), marketDrawings: others };
      return fromTvFormat(toTvFormat(next, 'Layout')).data;
    };
    const once = save(layout);
    const all = [once.userDrawingState?.drawings ?? [], ...Object.values(once.marketDrawings!)].flat();
    expect(new Set(all.map(({ id }) => id)).size).toBe(all.length);
    expect(save(once)).toEqual(once);
  });

  it.each(sharedIds)('keeps both when %s and a host that does not track markets saves twice', (_name, layout) => {
    const count = Object.values(read(layout)).flat().length;
    const first = keepStoredMarketDrawings(settings('BINANCE:NEWUSDT', ['d1@9~9']), layout);
    const second = keepStoredMarketDrawings(settings('BINANCE:NEWUSDT', ['d1@9~9']), first);
    expect(Object.values(read(first)).flat()).toHaveLength(count + 1);
    expect(read(second)).toEqual(read(first));
  });
});

describe('copies of one drawing', () => {
  it('stay on their market with an edit made just before an older build switched markets', () => {
    // The trigger's real output: A's entry is from before the edit, which only C's top level has.
    const layout = stored(C, ['a1@2'], { [B]: ['b1@1'], [A]: ['a1@1'] });
    for (const reordered of everyOrder(layout)) expect(read(reordered)).toEqual({ [A]: ['a1@2'], [B]: ['b1@1'] });
  });

  it('keep the newer content of another market over an older top level', () => {
    expect(read(stored(C, ['a1@1'], { [A]: ['a1@2'] }))).toEqual({ [A]: ['a1@2'] });
  });

  describe.each([
    ['qualified', A, B],
    ['bare', 'ETHUSDT', 'BTCUSDT'],
  ])("take the owner's top level, whatever the edit times, with a %s owner", (_name, owner, other) => {
    // The trigger's real output for an older build that edits a1 on A, goes to B and comes back.
    const layout = (top: UserDrawing) => ({
      ...stored(owner, [], { [owner]: ['a1@2'], [other]: ['a1@2'] }),
      userDrawingState: createUserDrawingState({ drawings: [top] }),
    });

    it('after the edit is undone, which brings back the older edit time', () => {
      for (const reordered of everyOrder(layout(line('a1@1')))) expect(read(reordered)).toEqual({ [owner]: ['a1@1'] });
    });

    it('after a later edit on a device whose clock runs behind', () => {
      const late = { ...line('a1@9'), updatedAt: 1 };
      for (const reordered of everyOrder(layout(late))) expect(read(reordered)).toEqual({ [owner]: ['a1@9'] });
    });
  });

  it("take the owner's venue entry over its bare one, whatever the edit times", () => {
    const layout = stored(A, [], { ETHUSDT: ['a1@2'], [A]: ['a1@1'] });
    for (const reordered of everyOrder(layout)) expect(read(reordered)).toEqual({ [A]: ['a1@1'] });
  });

  it('take the content of the top level when it is not clear which was edited last', () => {
    const layout = stored(C, ['a1@1'], { [A]: ['a1@1'] });
    const [top] = layout.userDrawingState!.drawings;
    const settings = { ...layout, userDrawingState: createUserDrawingState({ drawings: [{ ...top!, name: 'top' }] }) };
    expect(readLayoutDrawings(settings).get(A)).toMatchObject([{ id: 'a1', name: 'top' }]);
  });

  it.each([
    ['the top level', 'a1@2~0', 'a1@1~5'],
    ['the entry', 'a1@2~5', 'a1@1~0'],
    ['both', 'a1@2~0', 'a1@1~0'],
  ])('are still one drawing when %s has no creation time', (_name, top, entry) => {
    const withoutZero = (drawings: readonly UserDrawing[]) =>
      drawings.map(({ createdAt, ...drawing }) => (createdAt ? { ...drawing, createdAt } : drawing)) as UserDrawing[];
    const layout = stored(C, [top], { [A]: [entry] });
    const drawings = readLayoutDrawings({
      ...layout,
      userDrawingState: createUserDrawingState({ drawings: withoutZero(layout.userDrawingState!.drawings) }),
      marketDrawings: { [A]: withoutZero(layout.marketDrawings![A]!) },
    });
    expect(shortMap(drawings)).toEqual({ [A]: ['a1@2'] });
    expect(drawings.get(A)![0]!.createdAt).toBe(_name === 'both' ? 0 : 5);
  });
});
