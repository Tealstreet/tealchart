import type { ChartSettingsStorage } from '../state/chartState';
import type { ChangedLayout, ISaveLoadAdapter, StudyTemplateSaveLoadAdapter } from '../transformer/saveLoadIntegration';
import type { TvChartData } from '../transformer/types';

import { isStoreConflict } from '../transformer/storeConflict';

/** Layouts hold the drawings and indicators too. Templates are sets of indicators. */
export type StoredKind = 'layout' | 'template';

export interface StoredEntry {
  id: string;
  name: string;
  /** Changes with every save. The store makes it up; the chart only hands it back. */
  version: string;
  /** The market a layout was saved on. */
  symbol?: string;
}

export interface StoredItem extends StoredEntry {
  data: string;
}

export interface ItemToSave {
  /** Null for a new item, which the store gives an id. */
  id: string | null;
  name: string;
  symbol?: string;
  data: string;
  /** What the chart last read or saved; null for a new item. */
  version: string | null;
}

/** Where an app keeps what its users save. Every method may be a request to a server. */
export interface TealchartStore {
  list(kind: StoredKind): Promise<StoredEntry[]>;
  /** Null when there is no such item. */
  load(kind: StoredKind, id: string): Promise<StoredItem | null>;
  /** Rejects with a `StoreConflictError`, writing nothing, when the stored version is not `item.version`. */
  save(kind: StoredKind, item: ItemToSave): Promise<{ id: string; version: string }>;
  delete(kind: StoredKind, id: string): Promise<void>;
  /** Which layout each chart had open, and view settings. Without it they stay in this browser. */
  settings?: ChartSettingsStorage;
  /**
   * Calls back when an item was saved, by this page or elsewhere, and returns how to stop. The chart goes by the
   * version: one that is not its own last save is a change it takes in. So a store that merges what it is sent
   * with what it holds reports a newer version than `save` returned, and the chart then shows the merged one.
   */
  onChange?(listener: (change: { kind: StoredKind; id: string; version: string }) => void): () => void;
}

/** What one chart knows about a layout: the version it last read or saved, and that version's data. */
interface KnownLayout {
  version: string;
  data: string;
}

/**
 * The chart's own save interface on top of a `TealchartStore`. For one chart only: it remembers which version
 * that chart has seen, which is what tells a save that would overwrite another device's.
 */
export function createStoreAdapter(store: TealchartStore): ISaveLoadAdapter & StudyTemplateSaveLoadAdapter {
  const known = new Map<string, KnownLayout>();
  /** Data sent and not yet confirmed. An answer can be lost after the store has saved. */
  const sent = new Map<string, Set<string>>();

  const report = (id: string, version: string) => {
    if (sent.has(id)) {
      reported.set(id, version);
      return;
    }
    if (known.get(id)?.version === version) return;
    const change: ChangedLayout = {
      chartId: id,
      async read() {
        const item = await store.load('layout', id);
        if (!item) return null;
        const { version: read, data } = item;
        return { content: data, accept: () => void known.set(id, { version: read, data }) };
      },
    };
    for (const listener of listeners) listener(change);
  };

  const read = async (id: string): Promise<StoredItem | null> => {
    const item = await store.load('layout', id);
    if (item) known.set(id, { version: item.version, data: item.data });
    return item;
  };

  /** The newest version reported while a save of this chart was running, which may be that save. */
  const reported = new Map<string, string>();
  const listeners = new Set<(change: ChangedLayout) => void>();
  const lastWrite = new Map<string, number>();
  let writes = 0;
  const write = async (id: string, { name, symbol, content }: TvChartData, version: string): Promise<string> => {
    writes += 1;
    const place = writes;
    const unconfirmed = sent.get(id) ?? new Set<string>();
    sent.set(id, unconfirmed.add(content));
    const settle = () => {
      unconfirmed.delete(content);
      if (unconfirmed.size > 0) return;
      sent.delete(id);
      const version = reported.get(id);
      reported.delete(id);
      if (version !== undefined) report(id, version);
    };
    const save = (expected: string) => store.save('layout', { id, name, symbol, data: content, version: expected });
    const saved = await save(version).catch(async (error) => {
      if (!isStoreConflict(error)) throw error;
      // What is stored may be this chart's own save, whose answer came late or never.
      const stored = await store.load('layout', id);
      if (stored && unconfirmed.has(stored.data)) return save(stored.version);
      settle();
      throw error;
    });
    // A newer save has its own version; an older answer that comes after it must not bring this one back.
    if (place >= (lastWrite.get(id) ?? 0)) {
      lastWrite.set(id, place);
      known.set(id, { version: saved.version, data: content });
      unconfirmed.clear();
    }
    settle();
    return saved.id;
  };

  const findTemplate = async (name: string) => (await store.list('template')).find((entry) => entry.name === name);

  return {
    async saveChart(data) {
      if (data.id != null && String(data.id) !== '') return this.updateChart!(data.id, () => data);
      const { name, symbol, content } = data;
      const saved = await store.save('layout', { id: null, name, symbol, data: content, version: null });
      known.set(saved.id, { version: saved.version, data: content });
      return saved.id;
    },
    async updateChart(chartId, build) {
      const id = String(chartId);
      const layout = known.get(id) ?? (await read(id));
      if (!layout) throw new Error('Saved layout no longer exists');
      return write(id, build(layout.data), layout.version);
    },
    async getChartContent(chartId) {
      return (await read(String(chartId)))?.data ?? '';
    },
    async getAllCharts() {
      const entries = await store.list('layout');
      return entries.map(({ id, name, symbol = '' }) => ({ id, name, symbol, isTealchart: true }));
    },
    async removeChart(chartId) {
      const id = String(chartId);
      await store.delete('layout', id);
      known.delete(id);
    },
    onChartChanged(listener) {
      listeners.add(listener);
      const stop = store.onChange?.(({ kind, id, version }) => {
        if (kind === 'layout') report(id, version);
      });
      return () => {
        listeners.delete(listener);
        stop?.();
      };
    },
    async getAllStudyTemplates() {
      return (await store.list('template')).map(({ name }) => ({ name }));
    },
    async saveStudyTemplate({ name, content }) {
      const stored = await findTemplate(name);
      const version = stored?.version ?? null;
      await store.save('template', { id: stored?.id ?? null, name, data: content, version });
    },
    async removeStudyTemplate({ name }) {
      const stored = await findTemplate(name);
      if (stored) await store.delete('template', stored.id);
    },
    async getStudyTemplateContent({ name }) {
      const stored = await findTemplate(name);
      const item = stored && (await store.load('template', stored.id));
      if (!item) throw new Error(`Indicator template "${name}" no longer exists`);
      return item.data;
    },
  };
}
