import type { PlotOutput } from '@tealstreet/tealscript';
import type { NativeLiveTailBar } from './nativeLiveTail';

import React, { Profiler } from 'react';

import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { testBars, testFrame, testPlot } from '../../test/nativePlotPaintHarness';
import { NativeChartLegendOverlay, NativeChartLegendOverlayImpl } from './NativeChartLegendOverlay';
import { useNativeFontScale } from './nativeTextScaling';

const { readoutReaction } = vi.hoisted(() => ({
  readoutReaction: { select: (_next: number | undefined) => undefined as void },
}));
vi.mock('react-native-reanimated', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-native-reanimated')>()),
  useAnimatedReaction: (_prepare: unknown, react: (next: number | undefined, previous: null) => void) => {
    readoutReaction.select = (next) => react(next, null);
  },
}));
vi.mock('react-native', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-native')>()),
  Text: ({ children, style, accessibilityLabel, maxFontSizeMultiplier }: any) =>
    React.createElement(
      'span',
      {
        'data-style': JSON.stringify(style),
        'aria-label': accessibilityLabel,
        'data-max-font-size-multiplier': maxFontSizeMultiplier,
      },
      children,
    ),
}));
vi.mock('./nativeTextScaling', async (importOriginal) => {
  const original = await importOriginal<typeof import('./nativeTextScaling')>();
  return { ...original, useNativeFontScale: vi.fn(original.useNativeFontScale) };
});

function channel<T>(initial?: T) {
  const listeners = new Set<(value: T) => void>();
  let latest = initial;
  return {
    publish(value: T) {
      latest = value;
      listeners.forEach((listener) => listener(value));
    },
    subscribe(listener: (value: T) => void) {
      listeners.add(listener);
      if (latest !== undefined) listener(latest);
      return () => {
        listeners.delete(listener);
      };
    },
    listeners,
  };
}

const base = {
  bars: testBars,
  frame: testFrame,
  plots: [testPlot({ scriptId: 's', title: 'Status', display: 6, precision: 2 })],
  activeIndicators: [{ id: 's', name: 'Study', isVisible: true, inputs: {} }],
  downColor: 'red',
  upColor: 'green',
  textColor: 'white',
  mutedTextColor: 'gray',
  interval: '1',
  symbol: 'TEST',
  liveMarket: 'TEST\n1',
  pricePrecision: 0.01,
  isLoading: false,
  leftToolRailLayout: null,
  onOpenDataWindow: () => undefined,
};
const tail = (close: number): NativeLiveTailBar => ({ ...testBars[4], market: base.liveMarket, close });

afterEach(cleanup);

describe('native legend live publications (TEAL-284)', () => {
  it('retires prior live plots without resubscribing to a replaying producer', () => {
    const plots = channel<readonly PlotOutput[]>(base.plots);
    const subscribe = vi.fn(plots.subscribe);
    const actual = render(<NativeChartLegendOverlay {...base} subscribeLivePlots={subscribe} />);
    act(() => plots.publish([testPlot({ ...base.plots[0], values: [10, 20, 30, 40, 67.89] })]));
    expect(actual.getByLabelText('Status: 67.89')).toBeDefined();
    const replacement = [testPlot({ ...base.plots[0], values: [1, 2, 3, 4, 8] })];
    actual.rerender(<NativeChartLegendOverlay {...base} plots={replacement} subscribeLivePlots={subscribe} />);
    expect(actual.getByLabelText('Status: 8.00')).toBeDefined();
    expect(subscribe).toHaveBeenCalledTimes(1);
    act(() => plots.publish([testPlot({ ...replacement[0], values: [1, 2, 3, 4, 9] })]));
    expect(actual.getByLabelText('Status: 9.00')).toBeDefined();
  });

  it('keeps runtime OHLC committed until the live source publishes', () => {
    const bars = channel<NativeLiveTailBar | null>();
    const actual = render(
      <NativeChartLegendOverlay {...base} liveTailBar={tail(99)} subscribeLiveTail={bars.subscribe} />,
    );
    expect(actual.queryByText('99.00')).toBeNull();
    expect(actual.getByText('15.00')).toBeDefined();
    act(() => bars.publish(tail(99)));
    expect(actual.getByText('99.00')).toBeDefined();
  });

  it('updates values without rendering the legend runtime once per tick', () => {
    const bars = channel<NativeLiveTailBar | null>();
    const plots = channel<readonly PlotOutput[]>();
    const actual = render(
      <NativeChartLegendOverlay {...base} subscribeLiveTail={bars.subscribe} subscribeLivePlots={plots.subscribe} />,
    );
    const reference = render(NativeChartLegendOverlayImpl(base));
    const before = vi.mocked(useNativeFontScale).mock.calls.length;

    for (let tick = 1; tick <= 6; tick++) {
      const liveTailBar = tail(15 + tick / 100);
      const livePlots = [testPlot({ ...base.plots[0], values: [10, 20, 30, 40, 50 + tick / 100] })];
      // Separate deliveries, as bar and worker-result callbacks arrive independently.
      act(() => bars.publish(liveTailBar));
      act(() => plots.publish(livePlots));
      reference.rerender(NativeChartLegendOverlayImpl({ ...base, liveTailBar, plots: livePlots }));
      expect(actual.container.innerHTML).toBe(reference.container.innerHTML);
    }

    expect(vi.mocked(useNativeFontScale).mock.calls.length - before).toBe(0);
    actual.unmount();
    expect(bars.listeners.size).toBe(0);
    expect(plots.listeners.size).toBe(0);
  });

  it('keeps the open Data Window current across live results and committed plot replacements', () => {
    const plots = channel<readonly PlotOutput[]>();
    const actual = render(<NativeChartLegendOverlay {...base} subscribeLivePlots={plots.subscribe} />);
    act(() => plots.publish([testPlot({ ...base.plots[0], values: [10, 20, 30, 40, 67.89] })]));
    fireEvent.click(actual.getByLabelText('Open Study Data Window'));
    expect(actual.getAllByText('67.89')).toHaveLength(2);
    const replacement = [testPlot({ ...base.plots[0], values: [1, 2, 3, 4, 8] })];
    actual.rerender(<NativeChartLegendOverlay {...base} plots={replacement} subscribeLivePlots={plots.subscribe} />);
    expect(actual.getAllByText('8.00')).toHaveLength(2);
    act(() => plots.publish([testPlot({ ...replacement[0], values: [1, 2, 3, 4, 6] })]));
    expect(actual.getAllByText('6.00')).toHaveLength(2);
  });

  it('makes no React commits for volume-only, rounded-away or historical-selection updates', () => {
    const bars = channel<NativeLiveTailBar | null>();
    const plots = channel<readonly PlotOutput[]>();
    const commits = vi.fn();
    const actual = render(
      <Profiler id="legend" onRender={commits}>
        <NativeChartLegendOverlay {...base} subscribeLiveTail={bars.subscribe} subscribeLivePlots={plots.subscribe} />
      </Profiler>,
    );
    commits.mockClear();
    for (let tick = 1; tick <= 6; tick++) {
      act(() => bars.publish({ ...tail(15 + tick / 10000), volume: 100 + tick }));
      act(() => plots.publish([testPlot({ ...base.plots[0], values: [10, 20, 30, 40, 50 + tick / 10000] })]));
    }
    expect(commits).not.toHaveBeenCalled();

    // A sign change still changes the displayed color even if its text rounds identically.
    act(() => bars.publish(tail(14.9999)));
    expect(commits).toHaveBeenCalledTimes(1);
    expect(actual.getByText('15.00').getAttribute('data-style')).toContain('red');

    act(() => readoutReaction.select(1));
    expect(actual.getByLabelText('Status: 20.00')).toBeDefined();
    commits.mockClear();
    act(() => bars.publish(tail(17)));
    act(() => plots.publish([testPlot({ ...base.plots[0], values: [10, 20, 30, 40, 68] })]));
    expect(commits).not.toHaveBeenCalled();
    act(() => readoutReaction.select(undefined));
    expect(actual.getByLabelText('Status: 68.00')).toBeDefined();
    expect(actual.getByText('17.00')).toBeDefined();
  });

  it('ignores mismatched market/time tails and clears a live tail without losing committed OHLC', () => {
    const bars = channel<NativeLiveTailBar | null>();
    const actual = render(<NativeChartLegendOverlay {...base} subscribeLiveTail={bars.subscribe} />);
    const reference = render(NativeChartLegendOverlayImpl(base));
    for (const liveTailBar of [tail(18), { ...tail(19), market: 'OTHER\n1' }, { ...tail(20), time: 5000 }, null]) {
      act(() => bars.publish(liveTailBar));
      reference.rerender(NativeChartLegendOverlayImpl({ ...base, liveTailBar }));
      expect(actual.container.innerHTML).toBe(reference.container.innerHTML);
    }
  });

  it('retires old subscriptions and uses new precision, bars and indicator metadata', () => {
    const oldBars = channel<NativeLiveTailBar | null>();
    const newBars = channel<NativeLiveTailBar | null>();
    const plots = channel<readonly PlotOutput[]>();
    const actual = render(
      <NativeChartLegendOverlay {...base} subscribeLiveTail={oldBars.subscribe} subscribeLivePlots={plots.subscribe} />,
    );
    const retiredListener = [...oldBars.listeners][0];
    act(() => oldBars.publish(tail(19)));
    const replacement = {
      ...base,
      bars: [...testBars, { ...testBars[4], time: 5000, close: 12 }],
      pricePrecision: 0.1,
      plots: [testPlot({ ...base.plots[0], title: 'Replacement', values: [1, 2, 3, 4, 5, 6] })],
      activeIndicators: [{ id: 's', name: 'Renamed', inputs: {}, isVisible: false }],
    };
    actual.rerender(
      <NativeChartLegendOverlay
        {...replacement}
        subscribeLiveTail={newBars.subscribe}
        subscribeLivePlots={plots.subscribe}
      />,
    );
    expect(oldBars.listeners.size).toBe(0);
    act(() => retiredListener({ ...tail(99), time: 5000 }));
    expect(actual.queryByText('99.0')).toBeNull();
    act(() => newBars.publish({ ...tail(13), time: 5000 }));
    expect(actual.getByLabelText('Replacement: 6.00')).toBeDefined();
    const reference = render(
      NativeChartLegendOverlayImpl({ ...replacement, liveTailBar: { ...tail(13), time: 5000 } }),
    );
    expect(actual.container.innerHTML).toBe(reference.container.innerHTML);
  });
});
