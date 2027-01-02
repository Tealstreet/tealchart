// @vitest-environment jsdom
import type { UserDrawing } from './drawings';
import type { ISaveLoadAdapter } from './transformer/saveLoadIntegration';
import type { TvChartData } from './transformer/types';

import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';

import { getChartStore } from './state/chartState';
import {
  MINUTE,
  openWebChart,
  setupWebChartEnvironment,
  teardownWebChartEnvironment,
  WEB_CHART_START,
} from './test/openWebChart';

// The chart loads it on demand, which fake timers do not wait for.
beforeAll(() => import('./transformer'));
beforeEach(setupWebChartEnvironment);
afterEach(teardownWebChartEnvironment);

const line: UserDrawing = {
  id: 'level',
  kind: 'horizontalLine',
  paneId: 'main',
  visible: true,
  locked: false,
  createdAt: 1,
  updatedAt: 1,
  price: 200,
  style: { lineColor: '#f5c542', lineWidth: 1, lineStyle: 'solid' },
};

async function open({
  layoutId,
  content = new Promise<string>(() => {}),
}: { layoutId?: string; content?: Promise<string> } = {}) {
  const saved: TvChartData[] = [];
  const adapter: ISaveLoadAdapter = {
    saveChart: async (data) => {
      saved.push(data);
      return String(data.id ?? 'new');
    },
    getChartContent: () => content,
    getAllCharts: async () => [],
    removeChart: async () => {},
  };
  if (layoutId) getChartStore('export').currentLayout.set({ layoutId, layoutName: 'Mine' });
  const { widget } = await openWebChart({
    options: { chartKey: 'export', save_load_adapter: adapter, auto_save_delay: 1 },
  });
  return { saved, widget };
}

it('gives at once what the next save writes, and nothing once it is saved', async () => {
  const { saved, widget } = await open();
  await vi.advanceTimersByTimeAsync(3_000);
  widget.addUserDrawing(line);
  const before = widget.exportLayout();
  expect(before?.content).toContain('level');
  expect(before?.id).toBeUndefined();
  expect(saved.at(-1)?.content ?? '').not.toContain('level');

  await vi.advanceTimersByTimeAsync(3_000);
  expect(saved.at(-1)).toEqual(before);
  expect(widget.exportLayout()).toBeNull();

  widget.addUserDrawing({ ...line, id: 'second' });
  expect(widget.exportLayout()).toMatchObject({ id: 'new', name: saved.at(-1)!.name });
  expect(widget.exportLayout('Other')).toMatchObject({ id: 'new', name: 'Other' });
  widget.remove();
  expect(widget.exportLayout()).toBeNull();
});

it('gives nothing while the startup layout has not been read', async () => {
  const { widget } = await open({ layoutId: 'stored' });
  widget.addUserDrawing(line);
  expect(widget.exportLayout()).toBeNull();
});

it('takes a text that is still being typed along', async () => {
  const { widget } = await open();
  await vi.advanceTimersByTimeAsync(3_000);
  const { price, ...base } = line as Extract<UserDrawing, { kind: 'horizontalLine' }>;
  const point = { time: WEB_CHART_START + 300 * MINUTE, price };
  widget.addUserDrawing({ ...base, kind: 'textLabel', point, text: 'old', textAlign: 'left' });
  await vi.advanceTimersByTimeAsync(3_000);
  expect(widget.exportLayout()).toBeNull();
  expect(widget.beginUserDrawingTextEdit('level')).toBe(true);
  widget.updateUserDrawingTextEdit('typed just now');
  expect(widget.exportLayout()?.content).toContain('typed just now');
});
