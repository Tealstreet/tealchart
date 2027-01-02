// @vitest-environment jsdom
import type { UserDrawing, UserDrawingTool } from './drawings';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { resolveUserDrawingRenderEntries } from './drawings';
import { FakeSharedRoom } from './test/fakeSharedRoom';
import {
  MINUTE,
  openWebChart,
  setupWebChartEnvironment,
  teardownWebChartEnvironment,
  WEB_CHART_START as START,
} from './test/openWebChart';

beforeEach(setupWebChartEnvironment);
afterEach(teardownWebChartEnvironment);

const VIEW = { startTime: START + 300 * MINUTE, endTime: START + 400 * MINUTE, priceMin: 300, priceMax: 2_000 };
const settle = () => vi.advanceTimersByTimeAsync(400);

async function openPair(tool: UserDrawingTool) {
  const room = new FakeSharedRoom('BTCUSDT');
  const open = async (name: string, role: 'owner' | 'editor') => {
    const opened = await openWebChart({ options: { chartKey: name } });
    opened.chart.setView(VIEW);
    const connection = room.join(name, role);
    opened.widget.startSharedSession({ transport: connection });
    connection.open();
    await settle();
    return opened;
  };
  const ann = await open('ann', 'owner');
  const bob = await open('bob', 'editor');
  bob.widget.setUserDrawingState({ ...bob.widget.getUserDrawingState(), activeTool: tool });
  bob.mouse('mousemove', 190, 60);
  const core = ann.core() as unknown as { othersUserDrawingDrafts: readonly UserDrawing[] };
  const seen = () => core.othersUserDrawingDrafts as readonly (UserDrawing & { points: { time: number }[] })[];
  const finished = () => ann.widget.getUserDrawingState().drawings;
  /** The time under an x on Bob's chart, which shows the same view as Ann's. */
  const timeAt = (x: number) => VIEW.startTime + (x / 844) * (VIEW.endTime - VIEW.startTime);
  return { ann, bob, finished, room, seen, timeAt };
}

it('shows a brush stroke to others while it grows, and then the finished one in its place', async () => {
  const { ann, bob, finished, seen } = await openPair('brush');
  bob.mouse('mousedown', 200, 60);
  let length = 0;
  for (let step = 1; step <= 5; step++) {
    bob.mouse('mousemove', 200 + step * 20, 60 + step * 5);
    await settle();
    if (step === 1) continue;
    expect(seen()).toHaveLength(1);
    expect(seen()[0].kind).toBe('brush');
    expect(seen()[0].points.length).toBeGreaterThan(length);
    length = seen()[0].points.length;
  }
  expect(finished()).toEqual([]);
  expect(ann.widget.canUndoUserDrawingCommand()).toBe(false);
  bob.mouse('mouseup', 300, 85);
  await settle();
  expect(finished()).toHaveLength(1);
  expect(seen()).toEqual([]);
  ann.widget.remove();
  bob.widget.remove();
});

it.each(['trendLine', 'rectangle'] as const)('shows a %s following the pointer between its clicks', async (tool) => {
  const { ann, bob, finished, seen, timeAt } = await openPair(tool);
  bob.mouse('mousedown', 200, 60);
  bob.mouse('mouseup', 200, 60);
  for (const x of [300, 400]) {
    bob.mouse('mousemove', x, 100);
    await settle();
    expect(seen()).toHaveLength(1);
    expect(Math.abs(seen()[0].points[1].time - timeAt(x))).toBeLessThanOrEqual(MINUTE);
  }
  expect(finished()).toEqual([]);
  // Another tool gives it up.
  bob.widget.setUserDrawingState({ ...bob.widget.getUserDrawingState(), activeTool: 'select', draft: null });
  await settle();
  expect(bob.widget.getUserDrawingState().draft).toBeNull();
  expect(seen()).toEqual([]);
  ann.widget.remove();
  bob.widget.remove();
});

it('paints what others draw faded, and never as selected', () => {
  const other = { id: 'unfinished:x', kind: 'brush' } as UserDrawing;
  const state = { drawings: [], draft: null, measure: null, selection: { drawingId: other.id } };
  expect(resolveUserDrawingRenderEntries(state as never, { othersDrafts: [other] })).toEqual([
    { drawing: other, phase: 'draft', selected: false },
  ]);
});
