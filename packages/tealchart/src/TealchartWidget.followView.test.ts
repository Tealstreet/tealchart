// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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

const at = (from: number, to: number) => ({ startTime: START + from * MINUTE, endTime: START + to * MINUTE });
const VIEW = { ...at(100, 160), priceMin: 150, priceMax: 400 };
const BAD_VIEWS = [
  { startTime: -1e308, endTime: 1e308 },
  { startTime: 0, endTime: 1e300 },
  { startTime: Number.NaN, endTime: 1 },
  { ...at(5, 1) },
  // Valid itself, but not with the part under the price axis added.
  { startTime: 8.64e15 - MINUTE, endTime: 8.64e15 },
  { ...at(1, 60), priceMin: 0, priceMax: Number.POSITIVE_INFINITY },
  { ...at(1, 60), priceMin: 0, priceMax: 1e16 },
];
const settle = () => vi.advanceTimersByTimeAsync(2_000);

async function openFollower(...args: Parameters<typeof openWebChart>) {
  const opened = await openWebChart(...args);
  const ended: string[] = [];
  opened.chart.viewFollowEnded().subscribe(null, (origin) => ended.push(origin));
  return { ...opened, ended };
}

describe('follow mode on web', () => {
  it('puts the whole followed range in the part of the plot nothing covers', async () => {
    const { chart, core, ended, widget } = await openFollower({ options: { showTopBar: true } });
    expect(chart.followView(VIEW)).toBe(true);
    await settle();

    const visible = chart.getVisibleView()!;
    expect(visible.startTime).toBe(VIEW.startTime);
    expect(visible.endTime).toBeCloseTo(VIEW.endTime, 3);
    expect(visible.priceMin).toBe(VIEW.priceMin);
    expect(visible.priceMax).toBeCloseTo(VIEW.priceMax, 6);
    // The candles run on under the price axis and the top bar.
    expect(core().getViewport().endTime).toBeGreaterThan(VIEW.endTime);
    expect(core().getViewport().priceMax).toBeGreaterThan(VIEW.priceMax);
    expect(ended).toEqual([]);
    widget.remove();
  });

  it('gives the axis back to auto scale when it stops, and marks no layout edited', async () => {
    const chartKey = 'follow-dirty';
    const { bars, chart, ended, tick, widget } = await openFollower({ options: { chartKey } });
    const store = getChartStore(chartKey);
    store.isDirty.set(false);
    chart.followView(VIEW);
    await settle();
    tick({ ...bars.at(-1)!, time: bars.at(-1)!.time + MINUTE });
    expect(chart.getVisibleView()!.priceMax).toBeCloseTo(VIEW.priceMax, 6);

    chart.stopFollowingView();
    expect(ended).toEqual(['program']);
    // Bars 100 to about 165 reach from 190 to 275, fitted with a tenth of padding.
    expect(chart.getView()!.priceMin).toBeGreaterThan(170);
    expect(chart.getView()!.priceMax).toBeLessThan(300);
    expect(store.isDirty.get()).toBe(false);
    expect(store.settings.get().autoScale).toBe(true);
    widget.remove();
  });

  it('leaves an axis alone afterwards that the user had scaled by hand', async () => {
    const { chart, core, widget } = await openFollower();
    (core() as unknown as { setPaneAutoScale(id: string, on: boolean): void }).setPaneAutoScale('main', false);
    chart.followView(VIEW);
    await settle();
    const before = chart.getView();
    chart.stopFollowingView();
    expect(chart.getView()).toEqual(before);
    widget.remove();
  });

  it.each([
    [
      'a drag',
      ({ mouse }: Awaited<ReturnType<typeof openFollower>>) => {
        mouse('mousedown', 300, 100);
        mouse('mousemove', 330, 100);
        return { clientX: 330, clientY: 100 };
      },
    ],
    [
      'a wheel zoom',
      ({ plot }: Awaited<ReturnType<typeof openFollower>>) => {
        plot().dispatchEvent(
          new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 120, clientX: 300, clientY: 100 }),
        );
        vi.advanceTimersByTime(40);
        return { clientX: 300, clientY: 100 };
      },
    ],
    [
      'a price axis drag',
      ({ mouse }: Awaited<ReturnType<typeof openFollower>>) => {
        mouse('mousedown', 830, 100);
        mouse('mousemove', 830, 140);
        mouse('mousemove', 830, 160);
        return { clientX: 830, clientY: 160 };
      },
    ],
  ])('ends at once on %s, and never pulls the user back', async (_name, act) => {
    const opened = await openFollower();
    const { chart, ended, widget } = opened;
    chart.followView(VIEW);
    await vi.advanceTimersByTimeAsync(60);
    const followed = chart.getVisibleView();
    const release = act(opened);
    expect(ended).toEqual(['user']);
    expect(chart.isFollowingView()).toBe(false);
    window.dispatchEvent(new MouseEvent('mouseup', release));
    await settle();
    const own = chart.getView();
    expect(chart.getVisibleView()).not.toEqual(followed);
    await settle();
    expect(chart.getView()).toEqual(own);
    widget.remove();
  });

  it('goes on after a click that moved nothing', async () => {
    const { chart, ended, mouse, widget } = await openFollower();
    chart.followView(VIEW);
    await vi.advanceTimersByTimeAsync(60);
    mouse('mousedown', 300, 100);
    await vi.advanceTimersByTimeAsync(300);
    mouse('mouseup', 300, 100);
    await settle();
    expect(ended).toEqual([]);
    expect(chart.getVisibleView()!.startTime).toBe(VIEW.startTime);
    widget.remove();
  });

  it('follows another chart live, wide or narrow, and passes the lead back without zooming out', async () => {
    const lead = await openFollower();
    const guest = await openFollower({ options: { showTopBar: true } });
    lead.chart.viewChanged().subscribe(null, ({ origin, visible }) => {
      if (origin === 'user') guest.chart.followView(visible);
    });
    lead.mouse('mousedown', 300, 100);
    lead.mouse('mousemove', 360, 100);
    lead.mouse('mousemove', 460, 100);
    lead.mouse('mouseup', 460, 100);
    await settle();
    const seen = lead.chart.getVisibleView()!;
    expect(guest.chart.getVisibleView()!.startTime).toBeCloseTo(seen.startTime, 2);
    expect(guest.chart.getVisibleView()!.endTime).toBeCloseTo(seen.endTime, 2);

    lead.chart.followView(guest.chart.getVisibleView()!);
    await settle();
    expect(lead.chart.getVisibleView()!.endTime).toBeCloseTo(seen.endTime, 2);
    lead.widget.remove();
    guest.widget.remove();
  });

  it('pages in the history it is led to', async () => {
    const all = makeRisingBars(1_000);
    const { chart, requests, widget } = await openFollower({ bars: all.slice(600), older: all.slice(0, 600) });
    chart.followView(VIEW);
    await settle();
    expect(requests.at(-1)!.from * 1_000).toBeLessThanOrEqual(VIEW.startTime);
    expect(chart.getVisibleView()!.startTime).toBe(VIEW.startTime);
    widget.remove();
  });

  it('waits for the next view after a timeframe change, and lands it there', async () => {
    const { chart, ended, widget } = await openFollower();
    chart.followView(VIEW);
    await settle();
    chart.setResolution('5');
    const next = { ...at(200, 300), priceMin: 250, priceMax: 500 };
    chart.followView(next);
    await settle();
    expect(ended).toEqual([]);
    expect(chart.getVisibleView()!.startTime).toBeCloseTo(next.startTime, 1);
    expect(chart.getVisibleView()!.priceMax).toBeCloseTo(500, 6);
    widget.remove();
  });

  it('ignores a view that cannot be drawn, and goes on to the last good one', async () => {
    const { chart, ended, widget } = await openFollower({ options: { showTopBar: true } });
    for (const bad of BAD_VIEWS) expect(chart.followView(bad)).toBe(false);
    expect(chart.isFollowingView()).toBe(false);

    chart.followView(VIEW);
    for (const bad of BAD_VIEWS) {
      expect(chart.followView(bad)).toBe(false);
      await vi.advanceTimersByTimeAsync(20);
      expect(Object.values(chart.getView()!).every(Number.isFinite)).toBe(true);
    }
    await settle();
    expect(ended).toEqual([]);
    expect(chart.getVisibleView()!.startTime).toBe(VIEW.startTime);
    expect(chart.getVisibleView()!.priceMax).toBeCloseTo(VIEW.priceMax, 6);
    widget.remove();
  });

  it('is over when the host sets a view itself, or removes the chart', async () => {
    const { chart, ended, widget } = await openFollower();
    chart.followView(VIEW);
    chart.setView(at(10, 60));
    await settle();
    expect(ended).toEqual(['program']);
    expect(chart.getView()).toMatchObject(at(10, 60));

    chart.followView(VIEW);
    widget.remove();
    await settle();
    expect(chart.followView(VIEW)).toBe(false);
  });
});
