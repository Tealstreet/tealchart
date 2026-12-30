import type { PeerCursor } from './peerCursors';

import { describe, expect, it } from 'vitest';

import { SHARED_SESSION_LIMITS } from '../collab/protocol';
import {
  fitPeerCursorName,
  layoutPeerCursor,
  nextPeerCursorFrameIn,
  paintPeerCursorShape,
  PEER_CURSOR_LIMIT,
  PEER_CURSOR_NAME_WIDTH,
  peerCursorOpacity,
  peerCursorPlace,
  updatePeerCursorTracks,
} from './peerCursors';

const cursor = (over: Partial<PeerCursor> = {}): PeerCursor => ({
  id: 'a',
  name: 'Ana',
  color: '#ff8800',
  time: 1_000,
  price: 50,
  ...over,
});
const only = (cursors: PeerCursor[], now = 0) => updatePeerCursorTracks([], cursors, now)[0];

describe('peer cursor names and colours', () => {
  it('cuts a name at 24 characters without splitting one', () => {
    expect(only([cursor({ name: 'x'.repeat(40) })]).name).toBe('x'.repeat(24));
    expect(only([cursor({ name: '🙂'.repeat(30) })]).name).toBe('🙂'.repeat(24));
    expect(only([cursor({ name: 'x'.repeat(24) })]).name).toHaveLength(24);
  });

  it('keeps markup as plain text and drops what could break the tag', () => {
    expect(only([cursor({ name: '<b>Ana</b>' })]).name).toBe('<b>Ana</b>');
    expect(only([cursor({ name: ' A\nn\u0000a\u202eb ' })]).name).toBe('A n a b');
    expect(only([cursor({ name: undefined as unknown as string })]).name).toBe('');
  });

  it('replaces a colour no canvas can read, and picks a readable text colour', () => {
    for (const color of ['url(x)', 'ff8800', 'red', 'rgb(1, 2, 3)', '#ff880080', '#ff88', ' #ff8800', undefined]) {
      expect(only([cursor({ color: color as string })]).color).toBe('#888888');
    }
    expect(only([cursor({ color: '#F80' })]).color).toBe('#F80');
    expect(only([cursor({ color: '#ffff00' })]).textColor).toBe('#131722');
    expect(only([cursor({ color: '#000080' })]).textColor).toBe('#ffffff');
  });

  it('leaves out a place that is not a number, and the second of two with one id', () => {
    expect(updatePeerCursorTracks([], [cursor({ time: Number.NaN }), cursor({ id: 'b', price: Infinity }), cursor({ id: 'c', time: 1e300 })], 0)).toEqual([]);
    const tracks = updatePeerCursorTracks([], [cursor(), cursor({ price: 60 })], 0);
    expect(tracks.map(({ toPrice }) => toPrice)).toEqual([50]);
  });
});

describe('a list of any length', () => {
  it('keeps the first 50 people with an id and a place, as many as a session has', () => {
    expect(PEER_CURSOR_LIMIT).toBe(SHARED_SESSION_LIMITS.members);
    const list = [
      cursor({ id: '' }),
      cursor({ id: 7 as unknown as string }),
      cursor({ id: 'nowhere', time: Number.NaN }),
      ...Array.from({ length: 5_000 }, (_, i) => cursor({ id: `p${Math.floor(i / 2)}`, price: i })),
    ];
    const tracks = updatePeerCursorTracks([], list, 0);
    expect(tracks.map(({ id }) => id)).toEqual(Array.from({ length: 50 }, (_, i) => `p${i}`));
    expect(updatePeerCursorTracks(tracks, list, 10)).toHaveLength(50);
  });
});

describe('a cursor that is not what its type says', () => {
  it.each([
    ['nothing', undefined],
    ['null', null],
    ['text', 'cursor'],
    ['a time in text', cursor({ time: '1000' as never })],
    ['a price in a list', cursor({ price: [50] as never })],
    ['an object with a value', cursor({ time: { valueOf: () => 1_000 } as never })],
    ['an id that is an object', cursor({ id: { toString: () => 'a' } as never })],
  ])('leaves out %s and keeps the rest', (_name, bad) => {
    const tracks = updatePeerCursorTracks([], [bad as PeerCursor, cursor({ id: 'good' })], 0);
    expect(tracks.map(({ id }) => id)).toEqual(['good']);
  });

  it('gives an object for a colour or a name no way in', () => {
    const track = only([cursor({ color: ['#ff8800'] as never, name: { toString: () => 'Ana' } as never })]);
    expect(track.color).toBe('#888888');
    expect(track.name).toBe('');
  });
});

describe('long names', () => {
  it('never splits a visible character at the cut', () => {
    const family = '👨‍👩‍👧';
    expect(only([cursor({ name: family.repeat(30) })]).name).toBe(family.repeat(24));
    expect(only([cursor({ name: `${'x'.repeat(23)}e\u0301yy` })]).name).toBe(`${'x'.repeat(23)}é`);
    expect(only([cursor({ name: 'a\u061cb' })]).name).toBe('a b');
    expect(only([cursor({ name: `a${'\u0301'.repeat(5_000)}b` })]).name.length).toBeLessThanOrEqual(200);
  });

  it('are cut with an ellipsis to the width of the tag', () => {
    const measure = (text: string) => Array.from(text).length * 10;
    expect(fitPeerCursorName('Ana', measure)).toEqual({ text: 'Ana', width: 30 });
    const long = fitPeerCursorName('W'.repeat(24), measure);
    expect(long).toEqual({ text: `${'W'.repeat(14)}…`, width: 150 });
    expect(fitPeerCursorName('W', () => 1_000).width).toBeLessThanOrEqual(PEER_CURSOR_NAME_WIDTH);
  });
});

describe('peer cursor movement', () => {
  it('glides from where it is on screen, also when the next update comes mid-move', () => {
    let tracks = updatePeerCursorTracks([], [cursor()], 0);
    tracks = updatePeerCursorTracks(tracks, [cursor({ time: 2_000 })], 1_000);
    expect(peerCursorPlace(tracks[0], 1_000).time).toBe(1_000);
    const midway = peerCursorPlace(tracks[0], 1_045).time;
    expect(midway).toBeCloseTo(1_500, 6);
    tracks = updatePeerCursorTracks(tracks, [cursor({ time: 3_000 })], 1_045);
    expect(peerCursorPlace(tracks[0], 1_045).time).toBeCloseTo(midway, 6);
    expect(peerCursorPlace(tracks[0], 5_000).time).toBe(3_000);
  });

  it('fades when it rests, though the same list keeps coming, and comes back in its new place', () => {
    let tracks = updatePeerCursorTracks([], [cursor()], 0);
    for (let now = 100; now <= 6_000; now += 100) tracks = updatePeerCursorTracks(tracks, [cursor()], now);
    expect(peerCursorOpacity(tracks[0], 4_900)).toBe(1);
    expect(peerCursorOpacity(tracks[0], 6_000)).toBe(0);
    tracks = updatePeerCursorTracks(tracks, [cursor({ time: 9_000 })], 6_000);
    expect(peerCursorOpacity(tracks[0], 6_000)).toBe(1);
    expect(peerCursorPlace(tracks[0], 6_000).time).toBe(9_000);
  });

  it('asks for frames only while something changes', () => {
    const tracks = updatePeerCursorTracks([], [cursor()], 0);
    expect(nextPeerCursorFrameIn(tracks, 50)).toBe(0);
    expect(nextPeerCursorFrameIn(tracks, 1_000)).toBe(4_000);
    expect(nextPeerCursorFrameIn(tracks, 5_100)).toBe(0);
    expect(nextPeerCursorFrameIn(tracks, 6_000)).toBeNull();
    expect(nextPeerCursorFrameIn([], 0)).toBeNull();
  });
});

describe('peer cursor layout', () => {
  const bounds = { left: 0, right: 400, top: 0, bottom: 300 };

  it('points at the exact place inside the view', () => {
    expect(layoutPeerCursor(120, 80, 40, bounds)).toMatchObject({ arrowAngle: null, x: 120, y: 80 });
  });

  it.each([
    ['left', -500, 150, Math.PI],
    ['right', 900, 150, 0],
    ['above', 200, -400, -Math.PI / 2],
    ['below', 200, 1_000, Math.PI / 2],
  ])('turns into an arrow at the edge for someone %s', (_side, x, y, angle) => {
    const shape = layoutPeerCursor(x, y, 40, bounds)!;
    expect(Math.abs(shape.arrowAngle!)).toBeCloseTo(Math.abs(angle), 6);
    expect(shape.x).toBeGreaterThan(0);
    expect(shape.x).toBeLessThan(400);
    expect(shape.y).toBeGreaterThan(0);
    expect(shape.y).toBeLessThan(300);
  });

  it('keeps the whole name tag on the plot, in every corner', () => {
    for (const x of [-50, 2, 200, 398, 900]) {
      for (const y of [-50, 2, 150, 298, 900]) {
        const { tag } = layoutPeerCursor(x, y, 160, bounds)!;
        expect(tag.x).toBeGreaterThanOrEqual(0);
        expect(tag.x + tag.width).toBeLessThanOrEqual(400);
        expect(tag.y).toBeGreaterThanOrEqual(0);
        expect(tag.y + tag.height).toBeLessThanOrEqual(300);
      }
    }
  });

  it('keeps every point of the pointer, the arrow and the tag on the plot', () => {
    for (const width of [40, 120, 400]) {
      const plot = { left: 5, right: 5 + width, top: 30, bottom: 200 };
      for (let x = -20; x <= width + 30; x += 3) {
        for (let y = 0; y <= 230; y += 3) {
          const points: [number, number][] = [];
          const ctx = new Proxy({} as Record<string, unknown>, {
            get: (target, key: string) => {
              if (key in target) return target[key];
              if (key === 'moveTo' || key === 'lineTo') return (px: number, py: number) => points.push([px, py]);
              if (key === 'roundRect')
                return (px: number, py: number, w: number, h: number) => points.push([px, py], [px + w, py + h]);
              return () => {};
            },
            set: () => true,
          });
          const shape = layoutPeerCursor(x, y, 150, plot)!;
          paintPeerCursorShape(ctx as never, shape, '#fff', '#000', 1);
          for (const [px, py] of points) {
            expect(px).toBeGreaterThanOrEqual(plot.left);
            expect(px).toBeLessThanOrEqual(plot.right);
            expect(py).toBeGreaterThanOrEqual(plot.top);
            expect(py).toBeLessThanOrEqual(plot.bottom);
          }
        }
      }
    }
  });

  it('draws nothing on a plot with no room', () => {
    expect(layoutPeerCursor(1, 1, 40, { left: 0, right: 10, top: 0, bottom: 0 })).toBeNull();
  });
});
