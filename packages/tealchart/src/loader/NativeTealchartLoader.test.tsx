import React from 'react';

import { act, cleanup, render, screen } from '@testing-library/react';
import { AccessibilityInfo, Animated } from 'react-native';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { NativeTealchartLoader } from './NativeTealchartLoader';
import { TEALCHART_LOADER_LAYOUT } from './tealchartLoaderModel';

type MockAnimated = typeof Animated & { running: Set<unknown> };
type MockAccessibilityInfo = typeof AccessibilityInfo & {
  reduceMotion: boolean;
  setReduceMotion(enabled: boolean): void;
};
const running = () => (Animated as MockAnimated).running;
const accessibility = AccessibilityInfo as MockAccessibilityInfo;

const flushReduceMotion = () => act(async () => {});

afterEach(() => {
  cleanup();
  accessibility.reduceMotion = false;
  running().clear();
});

describe('NativeTealchartLoader', () => {
  it('draws only the candles and runs one native loop for every candle', async () => {
    render(<NativeTealchartLoader />);
    await flushReduceMotion();

    const loader = screen.getByLabelText('Loading chart');
    const plot = loader.firstElementChild!;
    expect(plot.children).toHaveLength(TEALCHART_LOADER_LAYOUT.candles.length);
    for (const child of plot.children) expect(child.getAttribute('data-testid')).toMatch(/^tealchart-loader-candle-/);
    for (const candle of TEALCHART_LOADER_LAYOUT.candles) {
      expect(screen.getByTestId(`tealchart-loader-candle-${candle.index}`).getAttribute('data-style')).toContain(
        'interpolate',
      );
    }
    expect(running().size).toBe(1);
  });

  it('holds still under reduced motion, and follows the setting live', async () => {
    accessibility.reduceMotion = true;
    render(<NativeTealchartLoader />);
    await flushReduceMotion();

    expect(running().size).toBe(0);
    expect(screen.getByTestId('tealchart-loader-candle-0').getAttribute('data-style')).toContain('"opacity":1');

    act(() => accessibility.setReduceMotion(false));
    expect(running().size).toBe(1);

    act(() => accessibility.setReduceMotion(true));
    expect(running().size).toBe(0);
  });

  it('keeps a reduced-motion change that lands before the initial query answers', async () => {
    let answer: (enabled: boolean) => void = () => {};
    const query = vi
      .spyOn(accessibility, 'isReduceMotionEnabled')
      .mockReturnValue(new Promise<boolean>((resolve) => (answer = resolve)));
    render(<NativeTealchartLoader />);

    act(() => accessibility.setReduceMotion(true));
    await act(async () => answer(false));

    expect(running().size).toBe(0);
    expect(screen.getByTestId('tealchart-loader-candle-0').getAttribute('data-style')).toContain('"opacity":1');
    query.mockRestore();
  });

  it('is replaced by the error message, and stops animating', async () => {
    const { rerender } = render(<NativeTealchartLoader />);
    await flushReduceMotion();
    expect(running().size).toBe(1);

    rerender(<NativeTealchartLoader errorMessage="Chart data unavailable" />);

    expect(screen.getByText('Chart data unavailable')).toBeTruthy();
    expect(screen.queryByLabelText('Loading chart')).toBeNull();
    expect(screen.queryByTestId('tealchart-loader-candle-0')).toBeNull();
    expect(running().size).toBe(0);
  });

  it('stops its loop on unmount', async () => {
    const { unmount } = render(<NativeTealchartLoader />);
    await flushReduceMotion();
    unmount();
    expect(running().size).toBe(0);
  });
});
