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
const MARKET = { interval: '1', symbol: 'BTCUSDT' };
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
    expect(chart.followView(VIEW, MARKET)).toBe(true);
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
    chart.followView(VIEW, MARKET);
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
    chart.followView(VIEW, MARKET);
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
    chart.followView(VIEW, MARKET);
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
    chart.followView(VIEW, MARKET);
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
    lead.chart.viewChanged().subscribe(null, ({ market, origin, visible }) => {
      if (origin === 'user') guest.chart.followView(visible, market);
    });
    lead.mouse('mousedown', 300, 100);
    lead.mouse('mousemove', 360, 100);
    lead.mouse('mousemove', 460, 100);
    lead.mouse('mouseup', 460, 100);
    await settle();
    const seen = lead.chart.getVisibleView()!;
    expect(guest.chart.getVisibleView()!.startTime).toBeCloseTo(seen.startTime, 2);
    expect(guest.chart.getVisibleView()!.endTime).toBeCloseTo(seen.endTime, 2);

    lead.chart.followView(guest.chart.getVisibleView()!, MARKET);
    await settle();
    expect(lead.chart.getVisibleView()!.endTime).toBeCloseTo(seen.endTime, 2);
    lead.widget.remove();
    guest.widget.remove();
  });

  it('pages in the history it is led to', async () => {
    const all = makeRisingBars(1_000);
    const { chart, requests, widget } = await openFollower({ bars: all.slice(600), older: all.slice(0, 600) });
    chart.followView(VIEW, MARKET);
    await settle();
    expect(requests.at(-1)!.from * 1_000).toBeLessThanOrEqual(VIEW.startTime);
    expect(chart.getVisibleView()!.startTime).toBe(VIEW.startTime);
    widget.remove();
  });

  it('ends on another timeframe or symbol, and drops a view of the old one still on its way', async () => {
    const { chart, ended, widget } = await openFollower();
    const old = { interval: chart.resolution(), symbol: chart.symbol() };
    expect(chart.followView(VIEW, old)).toBe(true);
    await vi.advanceTimersByTimeAsync(20);
    chart.setResolution('5');
    expect(ended).toEqual(['market']);
    expect(chart.followView(VIEW, old)).toBe(false);
    await settle();
    expect(chart.isFollowingView()).toBe(false);
    expect(chart.getVisibleView()!.priceMax).not.toBeCloseTo(VIEW.priceMax, 0);

    const next = { ...at(200, 300), priceMin: 250, priceMax: 500 };
    expect(chart.followView(next, { ...old, interval: '5' })).toBe(true);
    await settle();
    expect(chart.getVisibleView()!.startTime).toBeCloseTo(next.startTime, 1);
    expect(chart.getVisibleView()!.priceMax).toBeCloseTo(500, 6);
    chart.setSymbol('ETHUSDT');
    expect(ended).toEqual(['market', 'market']);
    widget.remove();
  });

  it.each([
    ['no market', undefined],
    ['null', null],
    ['another symbol', { ...MARKET, symbol: 'ETHUSDT' }],
    ['no symbol', { interval: '1' }],
    ['no interval', { symbol: 'BTCUSDT' }],
    ['an empty interval', { ...MARKET, interval: ' ' }],
    ['an interval that is an object', { ...MARKET, interval: { toString: () => '1' } }],
    ['a number for an interval', { ...MARKET, interval: 1 }],
  ])('applies nothing for a view with %s', async (_name, market) => {
    const { chart, widget } = await openFollower();
    const before = chart.getView();
    expect(chart.followView(VIEW, market as never)).toBe(false);
    await settle();
    expect(chart.isFollowingView()).toBe(false);
    expect(chart.getView()).toEqual(before);
    widget.remove();
  });

  it('ends on the same symbol at another venue, not on a plain reconnect', async () => {
    const { chart, ended, widget } = await openFollower();
    chart.followView(VIEW, MARKET);
    chart.resetData();
    await settle();
    expect(ended).toEqual([]);
    (widget as unknown as { _datafeed: { getSourceIdentity?: () => string } })._datafeed.getSourceIdentity = () =>
      'OTHER:live';
    chart.resetData();
    expect(ended).toEqual(['market']);
    widget.remove();
  });

  it('places once a frame under a flood of views', async () => {
    const { chart, core, widget } = await openFollower();
    chart.followView(VIEW, MARKET);
    await settle();
    const place = vi.spyOn(core() as unknown as { setViewport(view: unknown): void }, 'setViewport');
    for (let i = 0; i < 1_000; i += 1) chart.followView({ ...VIEW, ...at(101 + i / 1_000, 161 + i / 1_000) }, MARKET);
    expect(place).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(16);
    // The follower's own write, and the widget pushing the same view with its paint.
    expect(new Set(place.mock.calls.map(([view]) => JSON.stringify(view))).size).toBe(1);
    widget.remove();
  });

  it('ends when the user turns auto scale on, on an axis that then fits at once', async () => {
    const { chart, core, ended, widget } = await openFollower();
    const setAuto = (on: boolean) =>
      (core() as unknown as { setPaneAutoScale(id: string, on: boolean): void }).setPaneAutoScale('main', on);
    chart.followView(VIEW, MARKET);
    await settle();
    setAuto(true);
    expect(ended).toEqual(['user']);
    await settle();
    expect(chart.getView()!.priceMax).toBeLessThan(300);

    chart.followView(VIEW, MARKET);
    await settle();
    const before = chart.getView();
    setAuto(false);
    expect(ended).toEqual(['user', 'user']);
    await settle();
    expect(chart.getView()).toEqual(before);
    widget.remove();
  });

  it('ends on the zoom button, pressed by key or pointer, and keeps its zoom', async () => {
    const { chart, container, ended, widget } = await openFollower({ options: { showTopBar: true } });
    chart.followView(VIEW, MARKET);
    await settle();
    const range = VIEW.endTime - VIEW.startTime;
    const button = [...container.querySelectorAll('button')].find((candidate) =>
      /zoom in/i.test(`${candidate.title} ${candidate.getAttribute('aria-label')}`),
    )!;
    button.click();
    expect(ended).toEqual(['user']);
    await settle();
    const zoomed = chart.getVisibleView()!;
    expect(zoomed.endTime - zoomed.startTime).toBeLessThan(range);
    widget.remove();
  });

  it('goes straight from following to a set view, with nothing in between', async () => {
    const { chart, widget } = await openFollower();
    chart.followView(VIEW, MARKET);
    await settle();
    const seen: unknown[] = [];
    chart.viewChanged().subscribe(null, ({ view }) => seen.push(view));
    const next = { ...at(10, 60), priceMin: 100, priceMax: 200 };
    chart.setView(next);
    expect(seen).toEqual([next]);
    widget.remove();
  });

  it('ignores a view that cannot be drawn, and goes on to the last good one', async () => {
    const { chart, ended, widget } = await openFollower({ options: { showTopBar: true } });
    for (const bad of BAD_VIEWS) expect(chart.followView(bad, MARKET)).toBe(false);
    expect(chart.isFollowingView()).toBe(false);

    chart.followView(VIEW, MARKET);
    for (const bad of BAD_VIEWS) {
      expect(chart.followView(bad, MARKET)).toBe(false);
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
    chart.followView(VIEW, MARKET);
    chart.setView(at(10, 60));
    await settle();
    expect(ended).toEqual(['program']);
    expect(chart.getView()).toMatchObject(at(10, 60));

    chart.followView(VIEW, MARKET);
    widget.remove();
    await settle();
    expect(chart.followView(VIEW, MARKET)).toBe(false);
  });
});
