// @vitest-environment jsdom
import type { ChartViewChange } from './viewport/chartView';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ChartViewPublisher } from './viewport/chartView';
import { getChartStore } from './state/chartState';
import {
  makeRisingBars,
  MINUTE,
  openWebChart,
  setupWebChartEnvironment,
  teardownWebChartEnvironment,
  WEB_CHART_START as START,
} from './test/openWebChart';

beforeEach(setupWebChartEnvironment);
afterEach(teardownWebChartEnvironment);

type Chart = Awaited<ReturnType<typeof openWebChart>>;

function record(chart: Chart['chart']): ChartViewChange[] {
  const changes: ChartViewChange[] = [];
  chart.viewChanged().subscribe(null, (change) => changes.push(change));
  return changes;
}

const at = (from: number, to: number) => ({ startTime: START + from * MINUTE, endTime: START + to * MINUTE });

describe('the chart view on web', () => {
  it('reads the view on screen, and hands out a copy', async () => {
    const { chart, core, widget } = await openWebChart();

    expect(chart.getView()).toEqual(core().getViewport());
    chart.getView()!.startTime = 0;
    expect(chart.getView()).toEqual(core().getViewport());
    widget.remove();
    expect(chart.getView()).toBeNull();
    expect(chart.setView(at(1, 2))).toBe(false);
  });

  it('shows exactly the view it is given, reported once as a program change', async () => {
    const { chart, core, widget } = await openWebChart();
    const changes = record(chart);
    const view = { ...at(100, 160), priceMin: 150, priceMax: 400 };

    expect(chart.setView(view)).toBe(true);
    await vi.advanceTimersByTimeAsync(100);

    expect(core().getViewport()).toEqual(view);
    expect(chart.getView()).toEqual(view);
    expect(changes).toEqual([
      { market: { interval: '1', symbol: 'BTCUSDT' }, origin: 'program', view, visible: chart.getVisibleView() },
    ]);
    widget.remove();
  });

  it('holds a set price range through ticks and new bars, and gives it back to auto scale', async () => {
    const { bars, chart, tick, widget } = await openWebChart();
    const view = { ...at(350, 410), priceMin: 100, priceMax: 900 };
    chart.setView(view);

    tick({ ...bars.at(-1)!, high: 2_000 });
    tick({ ...bars.at(-1)!, time: bars.at(-1)!.time + MINUTE });
    expect(chart.getView()).toEqual(view);

    chart.setView(at(350, 410));
    expect(chart.getView()!.priceMax).toBeGreaterThan(2_000);
    widget.remove();
  });

  it('never turns the saved auto-scale setting off, and marks no layout edited', async () => {
    const chartKey = 'view-dirty';
    const save_load_adapter = {
      saveChart: vi.fn(async () => 'id'),
      getChartContent: vi.fn(async () => ''),
      getAllCharts: async () => [],
      removeChart: async () => undefined,
    };
    const { chart, core, widget } = await openWebChart({ options: { chartKey, auto_save_delay: 1, save_load_adapter } });
    const store = getChartStore(chartKey);
    store.isDirty.set(false);

    chart.setView({ ...at(100, 160), priceMin: 150, priceMax: 400 });
    chart.setView(at(120, 180));
    chart.setView({ ...at(120, 180), priceMin: 150, priceMax: 400 });
    await vi.advanceTimersByTimeAsync(5_000);

    expect(store.isDirty.get()).toBe(false);
    expect(save_load_adapter.saveChart).not.toHaveBeenCalled();
    expect(store.settings.get().autoScale).toBe(true);

    // The reset button syncs the setting, and finds nothing to change.
    core().resetViewport();
    expect(store.settings.get().autoScale).toBe(true);
    expect(store.isDirty.get()).toBe(false);
    widget.remove();
  });

  it('pages in the history a view needs, and stays put while it arrives', async () => {
    const all = makeRisingBars(1_000);
    const { answerPages, chart, holdPages, requests, widget } = await openWebChart({
      bars: all.slice(600),
      older: all.slice(0, 600),
    });
    const view = { ...at(100, 160), priceMin: 150, priceMax: 400 };
    holdPages();
    chart.setView(view);
    expect(requests.at(-1)!.firstDataRequest).toBe(false);
    expect(chart.getView()).toEqual(view);

    await answerPages();
    await vi.advanceTimersByTimeAsync(500);
    expect(requests.at(-1)!.from * 1_000).toBeLessThanOrEqual(view.startTime);
    expect(chart.getView()).toEqual(view);
    widget.remove();
  });

  it('stays on a range no history exists for, before the market began or in the future', async () => {
    const { chart, widget } = await openWebChart();
    const before = { ...at(-500, -440), priceMin: 1, priceMax: 2 };
    chart.setView(before);
    await vi.advanceTimersByTimeAsync(500);
    expect(chart.getView()).toEqual(before);

    chart.setView(at(5_000, 5_060));
    await vi.advanceTimersByTimeAsync(500);
    expect(chart.getView()).toMatchObject(at(5_000, 5_060));
    widget.remove();
  });

  it('lands a view set before the first bars, and one set during a timeframe switch', async () => {
    const { answerPages, chart, holdPages, widget } = await openWebChart({ settle: false });
    const view = { ...at(100, 160), priceMin: 150, priceMax: 400 };
    expect(chart.setView(view)).toBe(true);
    await answerPages();
    expect(chart.getView()!.startTime).toBeCloseTo(view.startTime, 1);
    expect(chart.getView()!.endTime).toBeCloseTo(view.endTime, 1);
    expect(chart.getView()).toMatchObject({ priceMin: 150, priceMax: 400 });

    holdPages();
    chart.setResolution('5');
    const next = { ...at(200, 300), priceMin: 250, priceMax: 500 };
    expect(chart.setView(next)).toBe(true);
    await answerPages();
    expect(chart.getView()!.endTime).toBeCloseTo(next.endTime, 1);
    expect(chart.getView()).toMatchObject({ priceMin: 250, priceMax: 500 });
    widget.remove();
  });

  it('reports a drag as it happens, all of it as the user, and refuses to move the chart under it', async () => {
    const { chart, core, mouse, widget } = await openWebChart();
    const changes = record(chart);

    mouse('mousedown', 300, 100);
    mouse('mousemove', 340, 100);
    mouse('mousemove', 460, 100);
    expect(changes.length).toBeGreaterThan(0);
    expect(chart.getView()).toEqual(core().getViewport());
    expect(changes.at(-1)!.view).toEqual(core().getViewport());

    expect(chart.setView(at(10, 20))).toBe(false);
    mouse('mouseup', 460, 100);
    await vi.advanceTimersByTimeAsync(100);

    expect(new Set(changes.map(({ origin }) => origin))).toEqual(new Set(['user']));
    expect(changes.at(-1)!.view).toEqual(core().getViewport());
    expect(chart.setView(at(10, 20))).toBe(true);
    widget.remove();
  });

  it('refuses a view while a wheel zoom still glides', async () => {
    const { chart, plot, widget } = await openWebChart();
    const changes = record(chart);
    plot().dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 120, clientX: 300, clientY: 100 }));
    vi.advanceTimersByTime(20);
    expect(chart.setView(at(10, 20))).toBe(false);

    await vi.advanceTimersByTimeAsync(5_000);
    expect(changes.length).toBeGreaterThan(1);
    expect(new Set(changes.map(({ origin }) => origin))).toEqual(new Set(['user']));
    expect(chart.setView(at(10, 20))).toBe(true);
    widget.remove();
  });

  it('does no view work during a drag nobody listens to, and starts from the right place afterwards', async () => {
    const { chart, mouse, widget } = await openWebChart();
    const publish = vi.spyOn(ChartViewPublisher.prototype, 'publish');
    mouse('mousedown', 300, 100);
    mouse('mousemove', 340, 100);
    mouse('mousemove', 460, 100);
    mouse('mouseup', 460, 100);
    chart.setView(at(100, 160));
    await vi.advanceTimersByTimeAsync(100);
    expect(publish).not.toHaveBeenCalled();

    const changes = record(chart);
    mouse('mousedown', 300, 100);
    mouse('mouseup', 300, 100);
    await vi.advanceTimersByTimeAsync(100);
    expect(changes).toEqual([]);
    mouse('mousedown', 300, 100);
    mouse('mousemove', 340, 100);
    expect(changes.at(-1)).toMatchObject({ origin: 'user', view: chart.getView() });
    widget.remove();
  });

  it('does not call a click a user change, not even over a view set just before it', async () => {
    const { chart, mouse, widget } = await openWebChart();
    const changes = record(chart);
    chart.setView({ ...at(100, 160), priceMin: 150, priceMax: 400 });
    mouse('mousedown', 300, 100);
    mouse('mouseup', 300, 100);
    expect(changes.map(({ origin }) => origin)).toEqual(['program']);
    widget.remove();
  });

  it('reports the live edge moving as the program, and a reset as the user', async () => {
    const { bars, chart, core, tick, widget } = await openWebChart();
    const changes = record(chart);
    tick({ ...bars.at(-1)!, time: bars.at(-1)!.time + MINUTE });
    expect(changes.map(({ origin }) => origin)).toEqual(['program']);

    chart.setView(at(100, 160));
    core().resetViewport();
    expect(changes.at(-1)!.origin).toBe('user');
    widget.remove();
  });

  it('cannot loop two charts that follow each other', async () => {
    const first = await openWebChart();
    const second = await openWebChart();
    let sent = 0;
    const link = (from: Chart['chart'], to: Chart['chart']) =>
      from.viewChanged().subscribe(null, ({ origin, view }) => {
        if (origin !== 'user') return;
        sent += 1;
        to.setView(view);
      });
    link(first.chart, second.chart);
    link(second.chart, first.chart);

    first.mouse('mousedown', 300, 100);
    first.mouse('mousemove', 360, 100);
    first.mouse('mouseup', 360, 100);
    await vi.advanceTimersByTimeAsync(500);

    expect(second.chart.getView()).toEqual(first.chart.getView());
    const settled = sent;
    await vi.advanceTimersByTimeAsync(2_000);
    expect(sent).toBe(settled);
    first.widget.remove();
    second.widget.remove();
  });

  it.each([
    ['an empty range', at(5, 5)],
    ['a reversed range', at(5, 1)],
    ['a missing number', { startTime: Number.NaN, endTime: 5 }],
    ['half a price range', { ...at(1, 5), priceMin: 3 }],
    ['a flat price range', { ...at(1, 5), priceMin: 3, priceMax: 3 }],
    ['a range that overflows', { startTime: -1e308, endTime: 1e308 }],
    ['a range too large to cut', { startTime: 0, endTime: 1e300 }],
    ['a time no date has', { startTime: 8.64e15, endTime: 8.64e15 + 60_000 }],
    ['an endless price', { ...at(1, 5), priceMin: 0, priceMax: Number.POSITIVE_INFINITY }],
    ['a price no market has', { ...at(1, 5), priceMin: 0, priceMax: 1e16 }],
    ['a price range too thin to draw', { ...at(1, 5), priceMin: 1e6, priceMax: 1e6 + 1e-9 }],
  ])('refuses %s', async (_name, target) => {
    const { chart, widget } = await openWebChart();
    const before = chart.getView();
    expect(chart.setView(target)).toBe(false);
    expect(chart.getView()).toEqual(before);
    widget.remove();
  });
});
