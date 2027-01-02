import type { TvChartData } from '../transformer/types';

import { expect, it, vi } from 'vitest';

import { createMemoryStore } from '../test/memoryStore';
import { getAllLayouts } from '../transformer/saveLoadIntegration';
import { StoreConflictError } from '../transformer/storeConflict';
import { createStoreAdapter } from './store';

const layout = (content: string, id?: string): TvChartData => ({
  id,
  name: 'Main',
  symbol: 'BTCUSDT',
  resolution: '60',
  content,
});

it('refuses a save over a newer one from another device, and writes nothing', async () => {
  const { store, items } = createMemoryStore();
  const here = createStoreAdapter(store);
  const there = createStoreAdapter(store);
  const id = await here.saveChart(layout('first'));
  await there.getChartContent(id);
  await there.updateChart!(id, () => layout('theirs', id));

  await expect(here.updateChart!(id, () => layout('mine', id))).rejects.toThrow(StoreConflictError);
  expect(items.get(`layout:${id}`)!.data).toBe('theirs');

  await here.getChartContent(id);
  await here.updateChart!(id, () => layout('mine', id));
  expect(items.get(`layout:${id}`)!.data).toBe('mine');
});

it('goes on after its own save whose answer was lost', async () => {
  const { store, items } = createMemoryStore();
  const adapter = createStoreAdapter(store);
  const id = await adapter.saveChart(layout('first'));
  const { save } = store;
  store.save = async (...args) => {
    await save(...args);
    store.save = save;
    throw new Error('Connection lost');
  };
  await expect(adapter.updateChart!(id, () => layout('second', id))).rejects.toThrow('Connection lost');

  await adapter.updateChart!(id, () => layout('third', id));
  expect(items.get(`layout:${id}`)!.data).toBe('third');
});

it('lists layouts without reading them, so the list does not count as having seen a newer one', async () => {
  const { store, calls } = createMemoryStore();
  const here = createStoreAdapter(store);
  const id = await here.saveChart(layout('first'));
  const there = createStoreAdapter(store);
  await there.updateChart!(id, () => layout('theirs', id));
  calls.length = 0;

  expect(await getAllLayouts(here)).toEqual([{ id, name: 'Main', symbol: 'BTCUSDT', isTealchart: true }]);
  expect(calls).toEqual(['list layout']);
  await expect(here.updateChart!(id, () => layout('mine', id))).rejects.toThrow(StoreConflictError);
});

it('reports changes from elsewhere, not its own', async () => {
  const { store, listeners } = createMemoryStore();
  const here = createStoreAdapter(store);
  const there = createStoreAdapter(store);
  const id = await here.saveChart(layout('first'));
  const changed = vi.fn();
  const stop = here.onChartChanged!(changed);
  await here.updateChart!(id, () => layout('second', id));
  expect(changed).not.toHaveBeenCalled();

  await there.updateChart!(id, () => layout('theirs', id));
  expect(changed).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ chartId: id }));
  stop();
  expect(listeners.size).toBe(0);
});

it('keeps indicator templates by name', async () => {
  const { store, items } = createMemoryStore();
  const adapter = createStoreAdapter(store);
  await adapter.saveStudyTemplate({ name: 'Trend', content: 'one' });
  await adapter.saveStudyTemplate({ name: 'Trend', content: 'two' });
  expect(await adapter.getAllStudyTemplates()).toEqual([{ name: 'Trend' }]);
  expect(await adapter.getStudyTemplateContent({ name: 'Trend' })).toBe('two');
  await adapter.removeStudyTemplate({ name: 'Trend' });
  expect(items.size).toBe(0);
});

it('reports a version newer than its own save, also while that save is still running', async () => {
  const { store } = createMemoryStore();
  const adapter = createStoreAdapter(store);
  const id = await adapter.saveChart(layout('first'));
  const changed = vi.fn();
  adapter.onChartChanged!(changed);
  const there = createStoreAdapter(store);
  const { save } = store;
  // What a store does that merges: it answers with one version and already holds the next.
  store.save = async (...args) => {
    store.save = save;
    const answer = await save(...args);
    await there.updateChart!(id, () => layout('merged', id));
    return answer;
  };
  await adapter.updateChart!(id, () => layout('second', id));

  expect(changed).toHaveBeenCalledTimes(1);
  const stored = (await changed.mock.calls[0][0].read())!;
  expect(stored.content).toBe('merged');
  await expect(adapter.updateChart!(id, () => layout('third', id))).rejects.toThrow(StoreConflictError);
  stored.accept();
  await adapter.updateChart!(id, () => layout('third', id));
});
