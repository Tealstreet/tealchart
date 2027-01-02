import { expect, test } from 'vitest';
import { mergeDrawings } from './merge-drawings';

const line = (id: string, price = 1, updatedAt = 1) => ({ id, price, updatedAt });
const [a, b, c] = [line('a'), line('b'), line('c')];

test('new drawings of both sides stay', () => {
  expect(mergeDrawings([a], [a, b], [a, c])).toEqual([a, c, b]);
  expect(mergeDrawings([], [b], [c])).toEqual([c, b]);
});

test('a change or a deletion counts if the other side did not touch the drawing', () => {
  const changed = line('a', 5, 2);
  expect(mergeDrawings([a, b], [changed, b], [a, b])).toEqual([changed, b]);
  expect(mergeDrawings([a, b], [a, b], [changed, b])).toEqual([changed, b]);
  expect(mergeDrawings([a, b], [b], [a, b])).toEqual([b]);
  expect(mergeDrawings([a, b], [a, b], [b])).toEqual([b]);
  expect(mergeDrawings([a, b], [], [])).toEqual([]);
});

test('of two changes the later one wins', () => {
  const early = line('a', 5, 2);
  const late = line('a', 6, 3);
  expect(mergeDrawings([a], [early], [late])).toEqual([late]);
  expect(mergeDrawings([a], [late], [early])).toEqual([late]);
});

test('a changed drawing stays although the other side deleted it', () => {
  const changed = line('a', 5, 2);
  expect(mergeDrawings([a, b], [changed, b], [b])).toEqual([b, changed]);
  expect(mergeDrawings([a, b], [b], [changed, b])).toEqual([changed, b]);
});

test('the order of the side that changed it counts', () => {
  expect(mergeDrawings([a, b, c], [a, b, c], [c, a, b])).toEqual([c, a, b]);
  expect(mergeDrawings([a, b, c], [b, c, a], [a, b, c])).toEqual([b, c, a]);
});

test('the order of fields is no change', () => {
  const sameAsA = { updatedAt: 1, price: 1, id: 'a' };
  expect(mergeDrawings([a], [], [sameAsA])).toEqual([]);
});
