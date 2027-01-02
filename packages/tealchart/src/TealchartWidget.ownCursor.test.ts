// @vitest-environment jsdom
import type { UserDrawingTool } from './drawings';
import type { ChartCursor } from './interaction/ownCursor';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  MINUTE,
  openWebChart,
  setupWebChartEnvironment,
  teardownWebChartEnvironment,
  WEB_CHART_START as START,
} from './test/openWebChart';

beforeEach(setupWebChartEnvironment);
afterEach(teardownWebChartEnvironment);

// Empty plot above the candles, so the crosshair shows.
const VIEW = { startTime: START + 300 * MINUTE, endTime: START + 400 * MINUTE, priceMin: 300, priceMax: 2_000 };

async function open() {
  const opened = await openWebChart();
  opened.chart.setView(VIEW);
  await vi.advanceTimersByTimeAsync(100);
  const cursors: ChartCursor[] = [];
  const listener = (cursor: ChartCursor) => cursors.push(cursor);
  opened.chart.ownCursorChanged().subscribe(null, listener);
  const expectAt = (cursor: ChartCursor | undefined, x: number, y: number) => {
    const core = opened.core() as unknown as {
      getMainPaneCover(): { paneHeight: number };
      margins: { left: number };
    };
    const { left } = core.margins;
    const view = opened.core().getViewport();
    if (cursor?.state !== 'moved') throw new Error(`expected a place, got ${JSON.stringify(cursor)}`);
    expect(cursor.time).toBeCloseTo(view.startTime + ((x - left) / (844 - left)) * (view.endTime - view.startTime), 0);
    expect(cursor.price).toBeCloseTo(
      view.priceMax - (y / core.getMainPaneCover().paneHeight) * (view.priceMax - view.priceMin),
      3,
    );
  };
  const burst = (points: [number, number][]) => {
    for (const [clientX, clientY] of points) {
      opened.plot().dispatchEvent(new MouseEvent('mousemove', { bubbles: true, cancelable: true, clientX, clientY }));
      vi.advanceTimersByTime(16);
    }
  };
  /** As a browser does it: every element the pointer is no longer over gets its own event. */
  const leave = () => {
    for (let element: Element | null = opened.plot(); element; element = element.parentElement) {
      element.dispatchEvent(new MouseEvent('mouseleave'));
    }
  };
  return { ...opened, burst, cursors, expectAt, leave, listener };
}

/** With a drawing tool in hand and the pointer on the plot. `startAt` is where the events of the test begin. */
async function openWithTool(tool: UserDrawingTool) {
  const opened = await open();
  opened.widget.setUserDrawingState({ ...opened.widget.getUserDrawingState(), activeTool: tool });
  opened.mouse('mousemove', 190, 60);
  const settle = () => vi.advanceTimersByTimeAsync(100);
  await settle();
  /** What a browser sends for a finger, or for a pen on Windows, which has no touch events. */
  const press = (by: 'touch' | 'pen', phase: 'start' | 'move' | 'end', clientX: number, clientY: number) => {
    const init = { bubbles: true, cancelable: true, clientX, clientY, button: 0 };
    const type = { start: 'pointerdown', move: 'pointermove', end: 'pointerup' }[phase];
    const pointer = Object.assign(new MouseEvent(type, init), { pointerId: 1, pointerType: by, pressure: 0.5 });
    opened.plot().dispatchEvent(pointer);
    if (by === 'touch') {
      const points = [{ identifier: 0, clientX, clientY, force: 0.5 } as Touch];
      const touches = phase === 'end' ? [] : points;
      opened
        .plot()
        .dispatchEvent(new TouchEvent(`touch${phase}`, { bubbles: true, cancelable: true, touches, changedTouches: points }));
    }
    vi.advanceTimersByTime(20);
  };
  return { ...opened, press, settle, startAt: opened.cursors.length };
}

describe('own cursor events on web', () => {
  it('always reports the place a move stops in, at no more than 20 a second', async () => {
    const { burst, cursors, expectAt, widget } = await open();
    burst(Array.from({ length: 30 }, (_, i) => [200 + i * 5, 60 + i] as [number, number]));
    await vi.advanceTimersByTimeAsync(200);
    expect(cursors.length).toBeGreaterThan(5);
    expect(cursors.length).toBeLessThanOrEqual(12);
    expectAt(cursors.at(-1), 345, 89);
    const settled = cursors.length;
    await vi.advanceTimersByTimeAsync(2_000);
    expect(cursors).toHaveLength(settled);
    widget.remove();
  });

  it('says left once on the way out, and nothing late after it', async () => {
    const { burst, cursors, leave, widget } = await open();
    burst([
      [200, 60],
      [210, 60],
      [220, 60],
    ]);
    leave();
    document.body.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 2_000, clientY: 2_000 }));
    await vi.advanceTimersByTimeAsync(500);
    expect(cursors.filter(({ state }) => state === 'left')).toHaveLength(1);
    expect(cursors.at(-1)).toEqual({ state: 'left' });
    widget.remove();
  });

  it('notices an exit too fast for a mouseleave', async () => {
    const { burst, cursors, widget } = await open();
    burst([[200, 60]]);
    document.body.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 2_000, clientY: 2_000 }));
    await vi.advanceTimersByTimeAsync(100);
    expect(cursors.at(-1)).toEqual({ state: 'left' });
    widget.remove();
  });

  it('has left over the price axis and the time axis, and comes back', async () => {
    const { burst, cursors, widget } = await open();
    burst([[200, 60]]);
    burst([[835, 60]]);
    expect(cursors.at(-1)).toEqual({ state: 'left' });
    burst([[200, 70]]);
    await vi.advanceTimersByTimeAsync(100);
    expect(cursors.at(-1)!.state).toBe('moved');
    burst([[200, 397]]);
    expect(cursors.at(-1)).toEqual({ state: 'left' });
    widget.remove();
  });

  it('goes on through a drag, and leaves when that ends outside', async () => {
    const { cursors, leave, mouse, widget } = await open();
    mouse('mousemove', 300, 100);
    mouse('mousedown', 300, 100);
    mouse('mousemove', 360, 120);
    leave();
    await vi.advanceTimersByTimeAsync(100);
    expect(cursors.at(-1)!.state).toBe('moved');
    window.dispatchEvent(new MouseEvent('mouseup', { clientX: 2_000, clientY: 120 }));
    await vi.advanceTimersByTimeAsync(100);
    expect(cursors.at(-1)).toEqual({ state: 'left' });
    widget.remove();
  });

  it.each([
    ['brush', 'stroke'],
    ['trendLine', 'two clicks'],
    ['rectangle', 'two clicks'],
  ] as const)('follows a %s (%s) from the first move to after the last release', async (tool, by) => {
    const { cursors, expectAt, mouse, settle, startAt, widget } = await openWithTool(tool);
    mouse('mousedown', 200, 60);
    if (by === 'two clicks') mouse('mouseup', 200, 60);
    for (let step = 1; step <= 10; step++) {
      mouse('mousemove', 200 + step * 10, 60 + step * 3);
      await settle();
      expectAt(cursors.at(-1), 200 + step * 10, 60 + step * 3);
    }
    if (by === 'two clicks') {
      mouse('mousemove', 304, 92);
      mouse('mousedown', 304, 92);
    }
    mouse('mouseup', 304, 92);
    await settle();
    expectAt(cursors.at(-1), 304, 92);
    expect(widget.getUserDrawingState().drawings).toHaveLength(1);
    mouse('mousemove', 330, 100);
    await settle();
    expectAt(cursors.at(-1), 330, 100);
    expect(cursors.slice(startAt).every(({ state }) => state === 'moved')).toBe(true);
    widget.remove();
  });

  it('keeps to 20 a second through a fast stroke', async () => {
    const { burst, cursors, expectAt, mouse, settle, startAt, widget } = await openWithTool('brush');
    mouse('mousedown', 200, 60);
    burst(Array.from({ length: 60 }, (_, i) => [200 + i * 5, 60 + i] as [number, number]));
    await settle();
    expect(cursors.length - startAt).toBeGreaterThan(12);
    expect(cursors.length - startAt).toBeLessThanOrEqual(23);
    expectAt(cursors.at(-1), 495, 119);
    widget.remove();
  });

  it('follows a drawing that is moved, and one that is resized', async () => {
    const { cursors, expectAt, mouse, settle, widget } = await openWithTool('trendLine');
    for (const [x, y] of [
      [200, 60],
      [300, 100],
    ]) {
      mouse('mousedown', x, y);
      mouse('mouseup', x, y);
    }
    const drag = async (from: [number, number], to: [number, number]) => {
      const before = JSON.stringify(widget.getUserDrawingState().drawings);
      mouse('mousemove', ...from);
      mouse('mousedown', ...from);
      for (const share of [0.3, 0.6, 1]) {
        const at = from.map((value, i) => value + (to[i] - value) * share) as [number, number];
        mouse('mousemove', ...at);
        await settle();
        expectAt(cursors.at(-1), ...at);
      }
      mouse('mouseup', ...to);
      await settle();
      expectAt(cursors.at(-1), ...to);
      expect(JSON.stringify(widget.getUserDrawingState().drawings)).not.toBe(before);
    };
    await drag([250, 80], [290, 120]);
    await drag([340, 140], [400, 90]);
    expect(widget.getUserDrawingState().drawings).toHaveLength(1);
    widget.remove();
  });

  it('is away while a stroke is over an axis or off the chart, and back when the stroke is', async () => {
    const { cursors, expectAt, leave, mouse, settle, widget } = await openWithTool('brush');
    mouse('mousedown', 200, 60);
    for (const [x, y] of [
      [835, 60],
      [300, 397],
      [300, -20],
    ]) {
      mouse('mousemove', 300, 80);
      await settle();
      expectAt(cursors.at(-1), 300, 80);
      mouse('mousemove', x, y);
      await settle();
      expect(cursors.at(-1)).toEqual({ state: 'left' });
    }
    leave();
    mouse('mousemove', 320, 90);
    mouse('mouseup', 320, 90);
    await settle();
    expectAt(cursors.at(-1), 320, 90);
    widget.remove();
  });

  it('leaves when a stroke ends outside', async () => {
    const { cursors, leave, mouse, settle, widget } = await openWithTool('brush');
    mouse('mousedown', 200, 60);
    mouse('mousemove', 260, 80);
    leave();
    window.dispatchEvent(new MouseEvent('mouseup', { clientX: 2_000, clientY: 120 }));
    await settle();
    expect(cursors.at(-1)).toEqual({ state: 'left' });
    widget.remove();
  });

  it.each(['touch', 'pen'] as const)('takes a %s that draws for the cursor, and leaves it where it was lifted', async (by) => {
    const { chart, cursors, expectAt, press, settle, startAt, widget } = await openWithTool('brush');
    press(by, 'start', 200, 60);
    for (let step = 1; step <= 5; step++) {
      press(by, 'move', 200 + step * 20, 60 + step * 5);
      await settle();
      expectAt(cursors.at(-1), 200 + step * 20, 60 + step * 5);
    }
    press(by, 'end', 310, 90);
    await settle();
    expectAt(cursors.at(-1), 310, 90);
    expect(widget.getUserDrawingState().drawings).toHaveLength(1);
    // Nothing points there any more, so the chart moving under it is not the cursor moving.
    const lifted = cursors.length;
    chart.setView({ ...VIEW, startTime: VIEW.startTime - 50 * MINUTE, endTime: VIEW.endTime - 50 * MINUTE });
    await settle();
    expect(cursors).toHaveLength(lifted);
    expect(cursors.slice(startAt).every(({ state }) => state === 'moved')).toBe(true);
    widget.remove();
  });

  it('shows where a finger tapped a point of a drawing', async () => {
    const { cursors, expectAt, press, settle, widget } = await openWithTool('trendLine');
    for (const [x, y] of [
      [200, 60],
      [300, 90],
    ]) {
      press('touch', 'start', x, y);
      press('touch', 'end', x, y);
      await settle();
      expectAt(cursors.at(-1), x, y);
    }
    expect(widget.getUserDrawingState().drawings).toHaveLength(1);
    widget.remove();
  });

  it('reports the new place when the chart moves under a still pointer', async () => {
    const { burst, chart, cursors, expectAt, widget } = await open();
    burst([[300, 80]]);
    chart.setView({ ...VIEW, startTime: VIEW.startTime - 50 * MINUTE, endTime: VIEW.endTime - 50 * MINUTE });
    await vi.advanceTimersByTimeAsync(200);
    expect(cursors.length).toBeGreaterThan(1);
    expectAt(cursors.at(-1), 300, 80);
    widget.remove();
  });

  it('leaves crossHairMoved as it was: leading edge only, and silent on the way out', async () => {
    const { burst, chart, leave, widget } = await open();
    const moves: object[] = [];
    chart.crossHairMoved().subscribe(null, (params) => moves.push(params));
    vi.advanceTimersByTime(100);
    burst([
      [200, 60],
      [260, 60],
    ]);
    leave();
    await vi.advanceTimersByTimeAsync(500);
    expect(moves).toHaveLength(1);
    expect(Object.keys(moves[0]).sort()).toEqual(['price', 'time']);
    widget.remove();
  });

  it('does nothing without a listener', async () => {
    const { burst, chart, cursors, listener, widget } = await open();
    burst([[300, 80]]);
    chart.ownCursorChanged().unsubscribe(null, listener);
    const report = vi.spyOn(chart, 'reportOwnCursor');
    cursors.length = 0;
    burst([[320, 90]]);
    await vi.advanceTimersByTimeAsync(500);
    expect(report).not.toHaveBeenCalled();
    expect(cursors).toEqual([]);
    widget.remove();
  });
});
