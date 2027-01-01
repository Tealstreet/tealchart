import type { ChartSettings, IndicatorInstance } from '../state/chartState';
import type { ResolutionString } from '../types';

import { describe, expect, it } from 'vitest';

import { fromTvFormat } from './fromTvFormat';
import { toTvFormat } from './toTvFormat';

/**
 * Helper to create test settings
 */
function createSettings(overrides: Partial<ChartSettings> = {}): ChartSettings {
  return {
    symbol: 'BTCUSDT',
    interval: '60' as ResolutionString,
    showVolume: true,
    showIndicatorOutputAxisLabels: true,
    volumeHeight: 0.2,
    chartType: 'candle',
    autoScale: true,
    indicators: [],
    version: 1,
    ...overrides,
  };
}

describe('Transformer round-trip (toTvFormat → fromTvFormat)', () => {
  it('preserves symbol', () => {
    const settings = createSettings({ symbol: 'ETHUSDT' });
    const tv = toTvFormat(settings, 'Test');
    const result = fromTvFormat(tv);
    expect(result.data.symbol).toBe('ETHUSDT');
  });

  it('preserves interval', () => {
    const settings = createSettings({ interval: '15' as ResolutionString });
    const tv = toTvFormat(settings, 'Test');
    const result = fromTvFormat(tv);
    expect(result.data.interval).toBe('15');
  });

  it('preserves showVolume', () => {
    const settings = createSettings({ showVolume: true });
    const tv = toTvFormat(settings, 'Test');
    const result = fromTvFormat(tv);
    expect(result.data.showVolume).toBe(true);

    const settings2 = createSettings({ showVolume: false });
    const tv2 = toTvFormat(settings2, 'Test');
    const result2 = fromTvFormat(tv2);
    expect(result2.data.showVolume).toBe(false);
  });

  it('preserves sparse chart properties', () => {
    const settings = createSettings({
      chartProperties: {
        'paneProperties.background': '#101418',
        'mainSeriesProperties.candleStyle.upColor': '#12c48b',
      },
    });
    const tv = toTvFormat(settings, 'Test');
    const result = fromTvFormat(tv);

    expect(result.data.chartProperties).toEqual({
      'paneProperties.background': '#101418',
      'mainSeriesProperties.candleStyle.upColor': '#12c48b',
    });
  });

  it('drops unknown and wrong-typed chart properties from stored layout content', () => {
    // Layout content is untrusted — foreign TradingView layouts and hand-edited
    // stores both land here. Anything outside the supported union must not be
    // trusted into a typed field.
    const settings = createSettings({
      chartProperties: {
        'paneProperties.background': '#101418',
        // Real TradingView paths we do not support yet.
        'paneProperties.gridLinesMode': 'both',
        'scalesProperties.fontSize': 12,
        // Not a path at all.
        'nonsense.key': 'x',
      } as never,
    });
    const tv = toTvFormat(settings, 'Test');
    const result = fromTvFormat(tv);

    expect(result.data.chartProperties).toEqual({ 'paneProperties.background': '#101418' });
  });

  it('leaves chart properties undefined when nothing was customized', () => {
    // Sparse by design — an empty object would merge against the defaults and
    // wipe stored values, so "unset" has to stay absent rather than become {}.
    const settings = createSettings();
    const tv = toTvFormat(settings, 'Test');
    const result = fromTvFormat(tv);

    expect(result.data.chartProperties).toBeUndefined();
  });

  it('preserves volumeHeight', () => {
    const settings = createSettings({ volumeHeight: 0.35 });
    const tv = toTvFormat(settings, 'Test');
    const result = fromTvFormat(tv);
    expect(result.data.volumeHeight).toBe(0.35);
  });

  it('preserves chartType', () => {
    for (const chartType of ['candle', 'line', 'area'] as const) {
      const settings = createSettings({ chartType });
      const tv = toTvFormat(settings, 'Test');
      const result = fromTvFormat(tv);
      expect(result.data.chartType).toBe(chartType);
    }
  });

  it('preserves autoScale', () => {
    const settings = createSettings({ autoScale: false });
    const tv = toTvFormat(settings, 'Test');
    const result = fromTvFormat(tv);
    expect(result.data.autoScale).toBe(false);
  });

  it('preserves mapped indicators with inputs', () => {
    const sma: IndicatorInstance = {
      id: 'sma_123',
      name: 'SMA',
      builtinId: 'sma',
      inputs: { length: 20 },
      isVisible: true,
      createdAt: 1000,
    };
    const settings = createSettings({ indicators: [sma] });
    const tv = toTvFormat(settings, 'Test');
    const result = fromTvFormat(tv);

    const restored = result.data.indicators.find((i) => i.builtinId === 'sma');
    expect(restored).toBeDefined();
    expect(restored!.inputs.length).toBe(20);
  });

  it('preserves unmapped indicators via metadata', () => {
    const custom: IndicatorInstance = {
      id: 'custom_456',
      name: 'My Custom',
      builtinId: 'totally-unknown',
      inputs: { period: 14 },
      isVisible: true,
      createdAt: 2000,
    };
    const settings = createSettings({ indicators: [custom] });
    const tv = toTvFormat(settings, 'Test');
    const result = fromTvFormat(tv);

    const restored = result.data.indicators.find((i) => i.builtinId === 'totally-unknown');
    expect(restored).toBeDefined();
    expect(restored!.name).toBe('My Custom');
    expect(restored!.inputs).toEqual({ period: 14 });
  });

  it('preserves indicator visibility', () => {
    const sma: IndicatorInstance = {
      id: 'sma_789',
      name: 'SMA',
      builtinId: 'sma',
      inputs: { length: 50 },
      isVisible: false,
      createdAt: 3000,
    };
    const settings = createSettings({ indicators: [sma] });
    const tv = toTvFormat(settings, 'Test');
    const result = fromTvFormat(tv);

    const restored = result.data.indicators.find((i) => i.builtinId === 'sma');
    expect(restored).toBeDefined();
    expect(restored!.isVisible).toBe(false);
  });

  it('round-trip produces no warnings for Tealstreet-origin content', () => {
    const settings = createSettings({
      symbol: 'SOLUSDT',
      interval: '240' as ResolutionString,
      showVolume: false,
      chartType: 'area',
    });
    const tv = toTvFormat(settings, 'Test Layout');
    const result = fromTvFormat(tv);
    expect(result.warnings).toHaveLength(0);
  });

  it('preserves committed user drawings and clears transient drawing state', () => {
    const settings = createSettings({
      userDrawingState: {
        version: 1,
        activeTool: 'rectangle',
        selection: { drawingId: 'text_1' },
        draft: {
          tool: 'trendLine',
          paneId: 'main',
          anchors: [{ time: 3000, price: 30 }],
          style: {
            lineColor: '#f5c542',
            lineWidth: 1,
            lineStyle: 'solid',
          },
          startedAt: 300,
        },
        textEdit: {
          drawingId: 'text_1',
          value: 'editing',
          originalValue: 'hello',
          startedAt: 400,
        },
        drawings: [
          {
            id: 'text_1',
            kind: 'textLabel',
            paneId: 'main',
            visible: true,
            locked: false,
            createdAt: 100,
            updatedAt: 200,
            style: {
              lineColor: '#f5c542',
              lineWidth: 1,
              lineStyle: 'solid',
              textColor: '#f5c542',
              fontSize: 12,
            },
            point: { time: 1000, price: 10 },
            text: 'hello',
            textAlign: 'center',
          },
        ],
      },
    });

    const tv = toTvFormat(settings, 'Test Layout');
    const result = fromTvFormat(tv);

    expect(result.data.userDrawingState?.drawings).toHaveLength(1);
    expect(result.data.userDrawingState?.drawings[0]?.id).toBe('text_1');
    expect(result.data.userDrawingState?.activeTool).toBe('select');
    expect(result.data.userDrawingState?.selection).toBeNull();
    expect(result.data.userDrawingState?.draft).toBeNull();
    expect(result.data.userDrawingState?.textEdit).toBeNull();
  });

  // GLYDE-1743: Reset settings came back with the next load.
  it('keeps plot styles as the trader left them, hidden and reset too, over the styles first loaded', () => {
    const load = (styleOverrides: IndicatorInstance['styleOverrides'], from?: IndicatorInstance) =>
      fromTvFormat(
        toTvFormat(
          createSettings({
            indicators: [
              {
                ...(from ?? { id: 'macd_1', name: 'MACD', builtinId: 'macd', inputs: {}, isVisible: true, createdAt: 1 }),
                styleOverrides,
              },
            ],
          }),
          'Test',
        ),
      ).data.indicators![0];
    const styled = load([{ plotId: 'hist', color: '#00ff00', linewidth: 3 }]);
    expect(styled.styleOverrides).toEqual([{ plotId: 'hist', color: '#00ff00', linewidth: 3 }]);
    expect(load([], styled).styleOverrides).toBeUndefined();
    expect(load([{ plotId: 'hist', linewidth: 6 }], styled).styleOverrides).toEqual([{ plotId: 'hist', linewidth: 6 }]);

    const dashed = load([{ plotId: 'hist', display: 0, lineStyle: 'dashed', color: '#00ff00' }]);
    expect(load([{ plotId: 'hist', linewidth: 4 }], dashed).styleOverrides).toEqual([{ plotId: 'hist', linewidth: 4 }]);

    const hidden = load([{ plotId: 'hist', display: 0 }]);
    expect(hidden.styleOverrides).toEqual([{ plotId: 'hist', display: 0 }]);
    expect(load([{ plotId: 'hist', display: 31, linewidth: 2 }], hidden).styleOverrides).toEqual([
      { plotId: 'hist', linewidth: 2 },
    ]);
  });
});
