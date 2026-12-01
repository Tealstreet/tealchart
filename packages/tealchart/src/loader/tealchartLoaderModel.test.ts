import { describe, expect, it } from 'vitest';

import { resolveChartChromeTheme } from '../chromeTheme';
import { chartThemeToRenderOptions } from '../theme';
import {
  resolveTealchartLoaderPhase,
  resolveTealchartLoaderTheme,
  TEALCHART_LOADER_LAYOUT,
  TEALCHART_LOADER_VIEWBOX,
  tealchartLoaderKeyframes,
} from './tealchartLoaderModel';

describe('resolveTealchartLoaderPhase', () => {
  it('shows while the first history loads and hides on the first bars', () => {
    expect(resolveTealchartLoaderPhase({ hasBars: false, loading: true, failed: false })).toBe('loading');
    expect(resolveTealchartLoaderPhase({ hasBars: true, loading: true, failed: false })).toBe('hidden');
    expect(resolveTealchartLoaderPhase({ hasBars: true, loading: false, failed: false })).toBe('hidden');
  });

  it('switches to the error state when a load fails with nothing to draw', () => {
    expect(resolveTealchartLoaderPhase({ hasBars: false, loading: false, failed: true })).toBe('error');
    expect(resolveTealchartLoaderPhase({ hasBars: true, loading: false, failed: true })).toBe('hidden');
  });

  it('stays out of the way of a settled empty market', () => {
    expect(resolveTealchartLoaderPhase({ hasBars: false, loading: false, failed: false })).toBe('hidden');
  });
});

describe('tealchartLoaderKeyframes', () => {
  it('fits every candle inside one cycle so the loop never wraps mid-fade', () => {
    for (const candle of TEALCHART_LOADER_LAYOUT.candles) {
      const { inputRange, outputRange } = tealchartLoaderKeyframes(candle.index);
      for (let index = 1; index < inputRange.length; index += 1) {
        expect(inputRange[index]).toBeGreaterThanOrEqual(inputRange[index - 1]!);
      }
      expect(inputRange[0]).toBe(0);
      expect(inputRange.at(-1)).toBe(1);
      expect(inputRange[4]).toBeLessThan(1);
      expect(outputRange).toEqual([0, 0, 1, 1, 0, 0]);
    }
  });

  it('draws the candles in left to right', () => {
    const delays = TEALCHART_LOADER_LAYOUT.candles.map((candle) => tealchartLoaderKeyframes(candle.index).delayMs);
    expect(delays).toEqual([...delays].sort((a, b) => a - b));
    expect(new Set(delays).size).toBe(delays.length);
  });
});

describe('TEALCHART_LOADER_LAYOUT', () => {
  it('stays inside its view box', () => {
    const { axes, candles, grid } = TEALCHART_LOADER_LAYOUT;
    for (const line of [...axes, ...grid]) {
      for (const x of [line.x1, line.x2]) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(TEALCHART_LOADER_VIEWBOX.width);
      }
      for (const y of [line.y1, line.y2]) {
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(TEALCHART_LOADER_VIEWBOX.height);
      }
    }
    for (const candle of candles) {
      expect(candle.wick.y1).toBeLessThanOrEqual(candle.body.y);
      expect(candle.wick.y2).toBeGreaterThanOrEqual(candle.body.y + candle.body.height);
    }
  });
});

describe('resolveTealchartLoaderTheme', () => {
  it('derives faint colours from the chart theme, so light and dark differ', () => {
    const dark = resolveTealchartLoaderTheme({ renderOptions: chartThemeToRenderOptions('Dark') });
    const light = resolveTealchartLoaderTheme({ renderOptions: chartThemeToRenderOptions('Light') });

    expect(dark.axis).not.toBe(light.axis);
    for (const colors of [dark, light]) {
      for (const color of [colors.axis, colors.grid, colors.candle]) expect(color).toMatch(/^rgba\(/);
    }
  });

  it('prefers a resolved chrome theme over render options', () => {
    const chromeTheme = resolveChartChromeTheme({ upColor: '#00ff00', downColor: '#ff0000', textColor: '#ffffff' });
    const colors = resolveTealchartLoaderTheme({ chromeTheme, renderOptions: { upColor: '#0000ff' } });
    expect(colors.candle).toBe('rgba(255, 255, 255, 0.55)');
  });

  it('paints candles in the muted text colour, never the buy or sell colour', () => {
    const chromeTheme = resolveChartChromeTheme({ upColor: '#00ff00', downColor: '#ff0000', textColor: '#ffffff' });
    const colors = resolveTealchartLoaderTheme({ chromeTheme });
    expect(colors.candle).toBe(chromeTheme.tertiaryTextColor);
    expect(Object.values(colors).join(' ')).not.toMatch(/0, 255, 0|255, 0, 0/);
  });
});
