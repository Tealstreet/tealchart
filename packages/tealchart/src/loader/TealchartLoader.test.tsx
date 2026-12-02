import React from 'react';

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { chartThemeToRenderOptions } from '../theme';
import { TealchartLoader } from './TealchartLoader';
import { WEB_CHART_CHROME_METRICS } from '../layout/chartGeometry';
import { TIME_AXIS_HEIGHT } from '../types';
import { TEALCHART_LOADER_LAYOUT } from './tealchartLoaderModel';

afterEach(cleanup);

describe('TealchartLoader (web)', () => {
  it('shows a labelled run of candles, each staggered in, and no axis or grid line', () => {
    const { container } = render(<TealchartLoader renderOptions={chartThemeToRenderOptions('Dark')} />);

    expect(screen.getByRole('status', { name: 'Loading chart' })).toBeTruthy();
    const candles = container.querySelectorAll('[data-tealchart-loader-candle]');
    expect(candles).toHaveLength(TEALCHART_LOADER_LAYOUT.candles.length);
    const delays = [...candles].map((candle) => (candle as SVGGElement).style.animationDelay);
    expect(new Set(delays).size).toBe(candles.length);
    expect(container.querySelectorAll('line')).toHaveLength(candles.length);
    for (const line of container.querySelectorAll('line')) {
      expect(line.closest('[data-tealchart-loader-candle]')).not.toBeNull();
    }
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('holds still under reduced motion', () => {
    const { container } = render(<TealchartLoader />);
    const css = container.querySelector('style')?.textContent ?? '';
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*{\s*\.tealchart-loader__candle { animation: none;/,
    );
  });

  it('paints in the chart theme, light and dark', () => {
    const fillsOf = (theme: 'Light' | 'Dark') => {
      const { container, unmount } = render(<TealchartLoader renderOptions={chartThemeToRenderOptions(theme)} />);
      const strokes = [...container.querySelectorAll('line')].map((line) => line.getAttribute('stroke'));
      unmount();
      return strokes;
    };
    expect(fillsOf('Light')).not.toEqual(fillsOf('Dark'));
  });

  it('is replaced by the error message when the chart fails to load', () => {
    const { container, rerender } = render(<TealchartLoader />);
    expect(screen.getByRole('status')).toBeTruthy();

    rerender(<TealchartLoader errorMessage="No data available" />);

    expect(screen.getByRole('alert').textContent).toBe('No data available');
    expect(screen.queryByRole('status')).toBeNull();
    expect(container.querySelectorAll('[data-tealchart-loader-candle]')).toHaveLength(0);
  });

  it('covers the chart canvas the widget leaves empty while loading, not its chrome', () => {
    const { rerender } = render(<TealchartLoader />);
    const root = () => screen.getByRole('status');
    expect(root().style.position).toBe('absolute');
    expect(root().style.top).toBe(`${WEB_CHART_CHROME_METRICS.topBarHeight}px`);
    expect(root().style.left).toBe(`${WEB_CHART_CHROME_METRICS.leftToolRailWidth}px`);
    expect(root().style.bottom).toBe(`${TIME_AXIS_HEIGHT}px`);
    expect(root().style.right).toBe('0px');

    rerender(<TealchartLoader showLeftToolRail={false} />);
    expect(root().style.left).toBe('0px');
    expect(root().style.top).toBe(`${WEB_CHART_CHROME_METRICS.topBarHeight}px`);

    rerender(<TealchartLoader showTopBar={false} />);
    expect(root().style.left).toBe('0px');
    expect(root().style.top).toBe('0px');
  });
});
