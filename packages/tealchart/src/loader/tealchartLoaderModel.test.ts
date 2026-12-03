import { describe, expect, it } from 'vitest';

import { resolveChartChromeTheme } from '../chromeTheme';
import { chartThemeToRenderOptions } from '../theme';
import { WEB_CHART_CHROME_METRICS } from '../layout/chartGeometry';
import { createNativeLeftToolRailLayout } from '../mobile/utils/leftToolRailLayout';
import { DEFAULT_NATIVE_PRICE_AXIS_WIDTH } from '../mobile/utils/nativePriceAxisLane';
import { TIME_AXIS_HEIGHT } from '../types';
import {
  resolveNativeTealchartLoaderRect,
  resolveTealchartLoaderPhase,
  resolveTealchartWebLoaderInsets,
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
  it('draws only candles, centred in a view box that fits them', () => {
    expect(Object.keys(TEALCHART_LOADER_LAYOUT)).toEqual(['candles']);
    const { candles } = TEALCHART_LOADER_LAYOUT;
    const left = Math.min(...candles.map((candle) => candle.body.x));
    const right = Math.max(...candles.map((candle) => candle.body.x + candle.body.width));
    const top = Math.min(...candles.map((candle) => candle.wick.y1));
    const bottom = Math.max(...candles.map((candle) => candle.wick.y2));

    expect(left).toBeGreaterThanOrEqual(0);
    expect(right).toBeLessThanOrEqual(TEALCHART_LOADER_VIEWBOX.width);
    expect(top).toBeGreaterThanOrEqual(0);
    expect(bottom).toBeLessThanOrEqual(TEALCHART_LOADER_VIEWBOX.height);
    expect(left).toBeCloseTo(TEALCHART_LOADER_VIEWBOX.width - right);
    expect(top).toBeCloseTo(TEALCHART_LOADER_VIEWBOX.height - bottom);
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

    expect(dark.candle).not.toBe(light.candle);
    for (const colors of [dark, light]) expect(colors.candle).toMatch(/^rgba\(/);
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

describe('loader centring', () => {
  const centreX = (rect: { left: number; width: number }) => rect.left + rect.width / 2;

  it('centres the candles in their view box', () => {
    const { candles } = TEALCHART_LOADER_LAYOUT;
    const bodyCentres = candles.map((candle) => candle.body.x + candle.body.width / 2);
    const mean = bodyCentres.reduce((sum, x) => sum + x, 0) / bodyCentres.length;
    expect(mean).toBeCloseTo(TEALCHART_LOADER_VIEWBOX.width / 2, 6);
    expect(Math.min(...candles.map((c) => c.body.x))).toBeCloseTo(
      TEALCHART_LOADER_VIEWBOX.width - Math.max(...candles.map((c) => c.body.x + c.body.width)),
      6,
    );
    const top = Math.min(...candles.map((candle) => candle.wick.y1));
    const bottom = Math.max(...candles.map((candle) => candle.wick.y2));
    expect(top).toBeCloseTo(TEALCHART_LOADER_VIEWBOX.height - bottom, 6);
  });

  it('web: centres on the canvas right of the expanded rail, under the top bar and above the time axis', () => {
    const insets = resolveTealchartWebLoaderInsets();
    expect(insets).toEqual({
      top: WEB_CHART_CHROME_METRICS.topBarHeight,
      right: 0,
      bottom: TIME_AXIS_HEIGHT,
      left: WEB_CHART_CHROME_METRICS.leftToolRailWidth,
    });
    // A 1000px panel: the visible empty canvas runs from the rail's edge to the
    // panel's right edge, so the candles sit right of the panel's own centre.
    const width = 1000;
    expect(insets.left + (width - insets.left - insets.right) / 2).toBe(
      (WEB_CHART_CHROME_METRICS.leftToolRailWidth + width) / 2,
    );
    expect(resolveTealchartWebLoaderInsets({ showLeftToolRail: false })).toEqual({ ...insets, left: 0 });
    // The rail lives in the top bar, so a widget without one has neither.
    expect(resolveTealchartWebLoaderInsets({ showTopBar: false })).toEqual({ ...insets, top: 0, left: 0 });
  });

  it('native: keeps the blank price-axis lane, so a collapsed rail centres on the screen', () => {
    const width = 390;
    const rect = resolveNativeTealchartLoaderRect({
      contentLeft: 0,
      contentRight: width,
      paneTop: 36,
      paneHeight: 500,
    });
    expect(centreX(rect)).toBe(width / 2);
    // The old box stopped at the price axis and put the candles half an axis left.
    expect(centreX(rect)).not.toBe((width - DEFAULT_NATIVE_PRICE_AXIS_WIDTH) / 2);
    expect(rect).toMatchObject({ top: 36, height: 500 });
  });

  it('native: starts right of an expanded rail', () => {
    const rail = createNativeLeftToolRailLayout({ height: 600, bottomInset: 26, topBarHeight: 36, collapsed: false });
    expect(rail).not.toBeNull();
    const railRight = rail!.railRect.x + rail!.railRect.width;
    const rect = resolveNativeTealchartLoaderRect({
      contentLeft: 0,
      contentRight: 390,
      paneTop: 36,
      paneHeight: 500,
      leftToolRailRight: railRight,
    });
    expect(rect.left).toBe(railRight);
    expect(centreX(rect)).toBe((railRight + 390) / 2);
  });
});
