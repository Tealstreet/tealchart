import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { MemoryStore } from '../../test/memory-store';
import { SyncedStore, type SyncState } from './synced-store';

const KEY = 'layout/1/drawings/BTC';
const line = (id: string, price = 1, updatedAt = 1) => ({ id, price, updatedAt });
const text = (...ids: string[]) => JSON.stringify(ids.map((id) => line(id)));
const idsIn = (store: MemoryStore) => JSON.parse(store.entries.get(KEY) ?? '[]').map(({ id }: { id: string }) => id).sort(); // prettier-ignore

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** One browser of an account. */
function createDevice(account: MemoryStore) {
  const browser = new MemoryStore();
  const states: SyncState[] = [];
  const store = new SyncedStore(browser, account, (state) => states.push(state));
  return { browser, store, states };
}

test('a change is in the browser at once, and at the account ten seconds after the last one', async () => {
  const account = new MemoryStore();
  const { browser, store, states } = createDevice(account);
  await store.update(KEY, () => text('a'));
  expect(idsIn(browser)).toEqual(['a']);
  await vi.advanceTimersByTimeAsync(9_000);
  await store.update(KEY, () => text('a', 'b'));
  await vi.advanceTimersByTimeAsync(9_000);
  expect(account.writes).toEqual([]);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(account.writes).toEqual([KEY]);
  expect(idsIn(account)).toEqual(['a', 'b']);
  expect(states.at(-1)).toBe('synced');
});

test('an item is saved at most once a minute, and an unchanged one never', async () => {
  const account = new MemoryStore();
  const { store } = createDevice(account);
  for (let second = 0; second < 180; second += 15) {
    await store.update(KEY, () => text(`line${second}`));
    await vi.advanceTimersByTimeAsync(15_000);
  }
  expect(account.writes.length).toBeLessThanOrEqual(4);
  await vi.advanceTimersByTimeAsync(120_000);
  const before = account.writes.length;
  await store.update(KEY, (current) => current!);
  await store.syncAll();
  await vi.advanceTimersByTimeAsync(120_000);
  expect(account.writes.length).toBe(before);
});

test('two devices that draw on one market end with the drawings of both', async () => {
  const account = new MemoryStore();
  const [phone, laptop] = [createDevice(account), createDevice(account)];
  await phone.store.update(KEY, () => text('a'));
  await phone.store.syncAll();
  await laptop.store.syncAll();
  expect(idsIn(laptop.browser)).toEqual(['a']);
  await phone.store.update(KEY, () => text('a', 'phone'));
  await laptop.store.update(KEY, () => text('laptop'));
  await vi.advanceTimersByTimeAsync(120_000);
  await phone.store.syncAll();
  for (const store of [account, phone.browser, laptop.browser]) expect(idsIn(store)).toEqual(['laptop', 'phone']);
});

test.each(['offline', 'busy', 'full_today'])('nothing is lost when the account is %s', async (problem) => {
  const account = new MemoryStore();
  const first = createDevice(account);
  account.problem = problem;
  await first.store.update(KEY, () => text('a'));
  await vi.advanceTimersByTimeAsync(10_000);
  expect(first.states.at(-1)).toBe('waiting');
  expect(idsIn(first.browser)).toEqual(['a']);
  // The next visit, with the same browser.
  account.problem = undefined;
  const states: SyncState[] = [];
  await new SyncedStore(first.browser, account, (state) => states.push(state)).syncAll();
  expect(idsIn(account)).toEqual(['a']);
  expect(states.at(-1)).toBe('synced');
});

test('what one device deletes is gone at the other, unless it was changed there', async () => {
  const account = new MemoryStore();
  const [phone, laptop] = [createDevice(account), createDevice(account)];
  const other = 'layout/2';
  await phone.store.update('layout/1', () => 'one');
  await phone.store.update(other, () => 'two');
  await phone.store.syncAll();
  await laptop.store.syncAll();
  await phone.store.remove('layout/1');
  await phone.store.remove(other);
  await laptop.store.update(other, () => 'two, changed');
  await phone.store.syncAll();
  await laptop.store.syncAll();
  await phone.store.syncAll();
  expect(await laptop.store.keys('')).toEqual([other]);
  expect(await phone.store.get(other)).toBe('two, changed');
  expect(await phone.store.get('layout/1')).toBeNull();
});

test('a change during a save is not lost and goes with the next one', async () => {
  const account = new MemoryStore();
  const { browser, store, states } = createDevice(account);
  await store.update(KEY, () => text('a'));
  const save = account.update.bind(account);
  account.update = async (key, change) => {
    account.update = save;
    await store.update(KEY, () => text('a', 'b'));
    return save(key, change);
  };
  await store.syncAll();
  expect(idsIn(account)).toEqual(['a']);
  expect(states.at(-1)).toBe('waiting');
  await vi.advanceTimersByTimeAsync(60_000);
  expect(idsIn(account)).toEqual(['a', 'b']);
  expect(idsIn(browser)).toEqual(['a', 'b']);
});
