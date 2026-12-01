import React from 'react';

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { chartThemeToRenderOptions } from '../theme';
import { TealchartLoader } from './TealchartLoader';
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
});
