import type { ChartView, ChartViewTarget } from './chartView';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createChartViewInsets, stepTowardsView, ViewFollower, viewShowing, visiblePartOfView } from './viewFollower';

const VIEW: ChartView = { startTime: 1_000, endTime: 2_000, priceMin: 10, priceMax: 20 };

describe('the uncovered part of a view', () => {
  it('is what a follower with another shape puts in its own uncovered part, back and forth without growing', () => {
    const desktop = createChartViewInsets(0.05, 0);
    const phone = createChartViewInsets(0.2, 0.1);
    let shown = visiblePartOfView(VIEW, desktop);
    for (let handover = 0; handover < 20; handover += 1) {
      const insets = handover % 2 ? desktop : phone;
      const next = viewShowing(shown, insets) as ChartView;
      expect(next.endTime).toBeGreaterThan(shown.endTime);
      shown = visiblePartOfView(next, insets);
    }
    expect(shown.startTime).toBe(1_000);
    expect(shown.endTime).toBeCloseTo(1_950, 6);
    expect(shown.priceMax).toBeCloseTo(20, 9);
  });

  it('survives a chart too small to have a plot', () => {
    expect(createChartViewInsets(Infinity, Number.NaN)).toEqual({ right: 0, top: 0 });
    expect(createChartViewInsets(4, -1)).toEqual({ right: 0.9, top: 0 });
  });
});

describe('one step towards a view', () => {
  const target = { startTime: 1_100, endTime: 2_100, priceMin: 12, priceMax: 22 };

  it('covers the same ground at 30 and 120 frames per second', () => {
    const run = (frames: number, elapsed: number) => {
      let view = VIEW;
      for (let i = 0; i < frames; i += 1) view = stepTowardsView(view, target, elapsed) as ChartView;
      return view.startTime;
    };
    expect(run(3, 1000 / 30)).toBeCloseTo(run(12, 1000 / 120), 6);
  });

  it('lands exactly, and goes straight to a view with nothing in common', () => {
    let view: ChartViewTarget = VIEW;
    for (let i = 0; i < 60; i += 1) view = stepTowardsView(view as ChartView, target, 1000 / 60);
    expect(view).toBe(target);
    const far = { startTime: 9_000, endTime: 9_500, priceMin: 1, priceMax: 2 };
    expect(stepTowardsView(VIEW, far, 16)).toBe(far);
  });
});

describe('ViewFollower', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(0), 16));
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function setup() {
    const state = { insets: createChartViewInsets(0, 0), refuse: false, view: VIEW };
    const host = {
      getInsets: () => state.insets,
      getView: () => state.view,
      onEnd: vi.fn(),
      placeView: vi.fn((next: ChartViewTarget, _settled: boolean) => {
        if (state.refuse) return false;
        state.view = { ...state.view, ...next };
        return true;
      }),
      releasePrice: vi.fn(),
    };
    return { follower: new ViewFollower(host), host, state };
  }
  const to = (shift: number) => ({ ...VIEW, startTime: 1_000 + shift, endTime: 2_000 + shift });

  it('moves in small steps in one direction through a stream at 15 per second, and then rests', () => {
    const { follower, host, state } = setup();
    const seen: number[] = [];
    for (let update = 1; update <= 15; update += 1) {
      follower.follow(to(update * 20));
      for (let frame = 0; frame < 4; frame += 1) {
        vi.advanceTimersByTime(16);
        seen.push(state.view.startTime);
      }
    }
    const steps = seen.slice(1).map((value, index) => value - seen[index]);
    expect(Math.min(...steps)).toBeGreaterThan(0);
    expect(Math.max(...steps)).toBeLessThan(10);

    vi.advanceTimersByTime(2_000);
    expect(state.view).toEqual(to(300));
    expect(host.placeView.mock.calls.at(-1)![1]).toBe(true);
    const settled = host.placeView.mock.calls.length;
    vi.advanceTimersByTime(5_000);
    expect(host.placeView).toHaveBeenCalledTimes(settled);
  });

  it('waits out a press, and goes on when it lifts', () => {
    const { follower, state } = setup();
    state.refuse = true;
    follower.follow(to(100));
    vi.advanceTimersByTime(500);
    expect(state.view).toEqual(VIEW);
    state.refuse = false;
    vi.advanceTimersByTime(2_000);
    expect(state.view).toEqual(to(100));
  });

  it('ends once on the user, and places nothing after it', () => {
    const { follower, host } = setup();
    follower.follow(to(100));
    vi.advanceTimersByTime(20);
    host.placeView.mockClear();
    follower.handleViewChange('user');
    follower.handleViewChange('user');
    vi.advanceTimersByTime(1_000);
    expect(host.onEnd.mock.calls).toEqual([['user']]);
    expect(host.releasePrice).toHaveBeenCalledTimes(1);
    expect(host.placeView).not.toHaveBeenCalled();
    expect(follower.isFollowing).toBe(false);
  });

  it('puts right a move the chart made itself, and a plot that changed shape', () => {
    const { follower, state } = setup();
    follower.follow(to(100));
    vi.advanceTimersByTime(2_000);
    state.view = to(700);
    follower.handleViewChange('program');
    vi.advanceTimersByTime(2_000);
    expect(state.view).toEqual(to(100));

    state.insets = createChartViewInsets(0.5, 0);
    follower.handleInsetsChange();
    vi.advanceTimersByTime(2_000);
    expect(state.view.endTime).toBe(3_100);
  });

  it('places once a frame however many views flood in, the newest of them', () => {
    const { follower, host, state } = setup();
    for (let frame = 1; frame <= 50; frame += 1) {
      for (let i = 0; i < 200; i += 1) follower.follow(to(frame * 200 + i));
      vi.advanceTimersByTime(16);
      expect(host.placeView).toHaveBeenCalledTimes(frame);
    }
    vi.advanceTimersByTime(2_000);
    expect(state.view).toEqual(to(50 * 200 + 199));
  });

  it('drops the target when it stops, and can leave the price to whoever stopped it', () => {
    const { follower, host } = setup();
    follower.follow(to(100));
    follower.stop('market', { keepsPrice: true });
    expect(host.onEnd.mock.calls).toEqual([['market']]);
    expect(host.releasePrice).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
