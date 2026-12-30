// @vitest-environment node
import type { RememberedEntry } from './roomMemory';

import { RoomMemory } from './roomMemory';

interface Entry extends RememberedEntry {
  key: string;
}

const PEOPLE = Array.from({ length: 9 }, (_, index) => `p${index}`);

describe('RoomMemory', () => {
  it.each([0, 1])('forgets the same as one read back from storage at every step (%i kept)', (kept) => {
    for (let run = 1; run <= 150; run++) {
      let seed = run * 7_919 + kept;
      const random = (limit: number): number => (seed = (seed * 48_271) % 2_147_483_647) % limit;
      const limits = { perPerson: 3 + random(6), total: 6 + random(20), kept };
      const load = (entries: Iterable<Entry>) => RoomMemory.from(entries, ({ key }) => key, limits);
      const present = new Set(PEOPLE);
      let awake = load([]);
      for (let seq = 1; seq <= 150; seq++) {
        const by = PEOPLE[random(PEOPLE.length)]!;
        if (random(5) === 0) {
          if (!present.delete(by)) present.add(by);
          awake.notePresence(by, present.has(by));
          continue;
        }
        present.add(by);
        const entries = Array.from({ length: 1 + random(3) }, (_, index) => ({ key: `${seq}-${index}`, by, seq }));
        const held = [...awake.values()];
        const dropped = random(4) === 0 && held.length > 0 ? [held[random(held.length)]!.key] : [];

        const stored = load(JSON.parse(JSON.stringify(held)) as Entry[]);
        for (const person of present) stored.notePresence(person, true);
        const next = stored.update(entries, dropped);
        awake = awake.update(entries, dropped);
        expect([...next.values()], `run ${run}, step ${seq}`).toEqual([...awake.values()]);
      }
    }
  });

  it('forgets the oldest entry of those with the most, whoever got there first', () => {
    const entry = (by: string, seq: number): Entry => ({ key: `${by}${seq}`, by, seq });
    // `b` has two entries before `a` does, but the oldest is from `a`.
    const entries = [entry('a', 1), entry('b', 2), entry('b', 3), entry('a', 4)];
    let memory = RoomMemory.from([] as Entry[], ({ key }) => key, { perPerson: 10, total: 4, kept: 1 });
    for (const next of [...entries, entry('c', 5)]) memory = memory.update([next]);
    expect([...memory.values()].map(({ key }) => key)).toEqual(['b2', 'b3', 'a4', 'c5']);
  });
});
