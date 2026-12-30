// @vitest-environment jsdom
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
