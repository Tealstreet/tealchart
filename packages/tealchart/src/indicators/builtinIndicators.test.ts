import type { Bar } from '../types';

import { describe, expect, it } from 'vitest';

import { executeScript, parse } from '@tealstreet/tealscript';
import { getIndicatorOutputAxisLabelSources } from '../rendering/indicatorOutputAxisLabels';
import { getIndicatorOutputReadouts } from '../rendering/indicatorOutputReadouts';
import {
  BUILTIN_INDICATORS,
  getIndicatorById,
  getNewIndicatorState,
  indicatorMatchesQuery,
  resolveSavedIndicatorInputs,
  searchIndicators,
} from './builtinIndicators';

function createBars(count: number): Bar[] {
  return Array.from({ length: count }, (_, index) => {
    const price = 100 + Math.sin(index / 5) * 4 + index * 0.2;
    return {
      time: 1_700_000_000 + index * 60,
      open: price,
      high: price + 1,
      low: price - 1,
      close: price + 0.3,
      volume: 1_000 + index,
    };
  });
}

function finiteCount(values: readonly (number | null)[]): number {
  return values.filter((value) => typeof value === 'number' && Number.isFinite(value)).length;
}

describe('built-in indicator definitions', () => {
  it('stochastic produces finite K and D plots', () => {
    const stochastic = getIndicatorById('stochastic');
    expect(stochastic).toBeDefined();

    const result = executeScript(parse(stochastic!.code), createBars(80));

    expect(result.errors).toEqual([]);
    expect(finiteCount(result.plots.find((plot) => plot.title === 'K')?.values ?? [])).toBeGreaterThan(0);
    expect(finiteCount(result.plots.find((plot) => plot.title === 'D')?.values ?? [])).toBeGreaterThan(0);
  });
});


it.each(["macd", "macd-signals", "volume-sma"])("preserves three-pixel builtin histogram width for %s", id => {
  const result = executeScript(parse(getIndicatorById(id)!.code), createBars(80));
  expect(result.errors).toEqual([]);
  const histogram = result.plots.find(plot => plot.style === "histogram")!;
  expect(histogram).toBeDefined();
  const oldWidthAtDefaultSlot = Math.max(1, Math.min(10, 1 * 3));
  expect(Math.max(1, histogram.linewidth ?? 1)).toBe(oldWidthAtDefaultSlot);
});

/** A steady climb, then a steady fall, both far steeper than the ATR band is wide. */
function trendBars(): Bar[] {
  return Array.from({ length: 120 }, (_, index) => {
    const price = index < 60 ? 100 + index * 5 : 395 - (index - 60) * 5;
    return {
      time: 1_700_000_000 + index * 60,
      open: price,
      high: price + 2,
      low: price - 2,
      close: price,
      volume: 1_000,
    };
  });
}

// ta.supertrend follows Pine: its direction is -1 in an uptrend and 1 in a downtrend.
it('draws SuperTrend green below a climb and red above a fall', () => {
  const bars = trendBars();
  const result = executeScript(parse(getIndicatorById('supertrend')!.code), bars);
  expect(result.errors).toEqual([]);
  const [line] = result.plots;
  const green = executeScript(parse('//@version=6\nindicator("g")\nplot(close, color=color.green)'), bars).plots[0].color;
  const red = executeScript(parse('//@version=6\nindicator("r")\nplot(close, color=color.red)'), bars).plots[0].color;
  const at = (color: typeof line.color, index: number) => (Array.isArray(color) ? color[index] : color);

  for (const index of [40, 59]) {
    expect(line.values[index]).toBeLessThan(bars[index].low);
    expect(at(line.color, index)).toBe(at(green, index));
  }
  for (const index of [90, 119]) {
    expect(line.values[index]).toBeGreaterThan(bars[index].high);
    expect(at(line.color, index)).toBe(at(red, index));
  }
});

describe('CCI source', () => {
  // Closes sit at the low of every bar, so the typical price and the close disagree.
  const bars = createBars(60).map((bar, index) => ({ ...bar, high: bar.high + (index % 7), close: bar.low }));
  const cci = getIndicatorById('cci')!;
  const last = (code: string, inputs: Record<string, unknown> = {}) => {
    const result = executeScript(parse(code), bars, new Map(Object.entries(inputs)));
    expect(result.errors).toEqual([]);
    return result.plots[0].values.at(-1);
  };
  const reference = (source: string) => last(`//@version=6\nindicator("Reference")\nplot(ta.cci(${source}, 20))`);

  it('reads the typical price unless told otherwise', () => {
    expect(reference('hlc3')).not.toBeCloseTo(reference('close')!, 0);
    expect(last(cci.code)).toBeCloseTo(reference('hlc3')!, 8);
    expect(last(cci.code, cci.newInputs)).toBeCloseTo(reference('hlc3')!, 8);
  });

  it.each(['open', 'high', 'low', 'close', 'hl2', 'hlc3', 'ohlc4', 'hlcc4'])('reads %s when it is picked', (source) => {
    expect(last(cci.code, { input_Source: source })).toBeCloseTo(reference(source)!, 8);
  });

  it('keeps a CCI saved without a source on the close, and any saved source and length', () => {
    expect(last(cci.code, resolveSavedIndicatorInputs(cci, {}))).toBeCloseTo(reference('close')!, 8);
    expect(resolveSavedIndicatorInputs(cci, { input_Length: 50 })).toEqual({ input_Length: 50, input_Source: 'close' });
    expect(resolveSavedIndicatorInputs(cci, { input_Source: 'hl2' })).toEqual({ input_Length: 20, input_Source: 'hl2' });
  });

  it('keeps an input given by its position, for a new CCI and a saved one', () => {
    const at50 = (source: string) => last(`//@version=6\nindicator("Reference")\nplot(ta.cci(${source}, 50))`);
    expect(at50('hlc3')).not.toBeCloseTo(reference('hlc3')!, 0);
    expect(last(cci.code, getNewIndicatorState(cci, { input_0: 50 }).inputs)).toBeCloseTo(at50('hlc3')!, 8);
    expect(last(cci.code, resolveSavedIndicatorInputs(cci, { input_0: 50 }))).toBeCloseTo(at50('close')!, 8);
    expect(last(cci.code, getNewIndicatorState(cci, { input_1: 'low' }).inputs)).toBeCloseTo(reference('low')!, 8);
  });
});

describe('signal markers in the legend and on the price axis', () => {
  /** Titles shown for a script that ran on `bars`, from the helpers web and native both use. */
  const shown = (code: string, bars: Bar[]) => {
    const result = executeScript(parse(code), bars);
    expect(result.errors).toEqual([]);
    const plots = result.plots.map((plot) => ({ ...plot, scriptId: 'study' }));
    const readouts = getIndicatorOutputReadouts({ plots, totalBarCount: bars.length });
    return {
      plots,
      legend: readouts.filter((readout) => readout.statusLine).map(({ title, values }) => [title, Number(values[0])]),
      dataWindow: readouts.filter((readout) => readout.dataWindow).map(({ title }) => title),
      axis: getIndicatorOutputAxisLabelSources({
        plots,
        totalBarCount: bars.length,
        indicatorPaneInfo: { study: { overlay: true } },
        panes: [{ id: 'main', type: 'main' }],
      }).map(({ title, value }) => [title, value]),
    };
  };
  const titles = (entries: unknown[][]) => entries.map(([title]) => title);

  it.each([
    ['ma-cross-signals', ['Fast MA', 'Slow MA'], ['Buy', 'Sell']],
    ['rsi-signals', ['RSI'], ['OB Signal', 'OS Signal']],
    ['macd-signals', ['MACD', 'Signal', 'Histogram'], ['Bull Cross', 'Bear Cross']],
  ])('%s shows its values and draws its markers without reading them out', (id, values, markers) => {
    const swings = createBars(200).map((bar, index) => {
      const price = 100 + Math.sin(index / 8) * 20;
      return { ...bar, open: price, high: price + 1, low: price - 1, close: price };
    });
    const { plots, legend, axis, dataWindow } = shown(getIndicatorById(id)!.code, swings);
    expect(titles(legend)).toEqual(values);
    expect(titles(axis)).toEqual(values);
    expect(dataWindow).toEqual([...values, ...markers]);
    for (const title of markers) {
      const marker = plots.find((plot) => plot.title === title)!;
      expect(marker.display! & 1).toBe(1);
      expect(finiteCount(marker.values)).toBeGreaterThan(0);
    }
  });

  it('covers every built-in that draws markers', () => {
    const drawing = BUILTIN_INDICATORS.filter(({ code }) => /\bplot(shape|char|arrow)\(/.test(code)).map(({ id }) => id);
    expect(drawing).toEqual(['ma-cross-signals', 'rsi-signals', 'macd-signals']);
  });

  it('keeps a value that really is zero', () => {
    const flat = createBars(80).map((bar) => ({ ...bar, open: 100, high: 101, low: 99, close: 100 }));
    for (const id of ['momentum', 'macd-signals']) {
      const { legend, axis } = shown(getIndicatorById(id)!.code, flat);
      expect(legend.length).toBeGreaterThan(0);
      expect(legend.every(([, value]) => value === 0)).toBe(true);
      expect(axis.map(([, value]) => value)).toEqual(legend.map(() => 0));
    }
  });

  it("leaves a script author's own markers reading out as Pine has them", () => {
    const { legend, axis } = shown('//@version=6\nindicator("Own")\nplotshape(close < 0, "Mine")', createBars(10));
    expect(legend).toEqual([['Mine', 0]]);
    expect(axis).toEqual([['Mine', 0]]);
  });
});

describe('indicator search', () => {
  it.each([
    ['RSI', 'rsi'],
    ['ema', 'ema'],
    ['SMA', 'sma'],
    [' atr ', 'atr'],
    ['OBV', 'obv'],
    ['Average True', 'atr'],
  ])('finds what %s stands for', (query, id) => {
    expect(searchIndicators(query).map((indicator) => indicator.id)).toContain(id);
  });

  it.each(['indicator("ZZ", overlay=true)', "indicator(title='ZZ')", 'indicator(title = "ZZ")'])(
    'reads the title of a study written %s',
    (declaration) => {
      const study = { ...getIndicatorById('rsi')!, name: 'Mine', description: '', code: `//@version=6\n${declaration}\n` };
      expect(indicatorMatchesQuery(study, 'zz')).toBe(true);
      expect(indicatorMatchesQuery(study, 'overlay')).toBe(false);
    },
  );

  it('does not search the rest of the script', () => {
    expect(searchIndicators('input.int')).toEqual([]);
  });
});

it('gives every whole-number input of a built-in script a minimum, which the settings keep to', () => {
  const open = BUILTIN_INDICATORS.flatMap(({ id, code }) =>
    code
      .split('\n')
      .filter((line) => line.includes('input.int(') && !line.includes('minval='))
      .map((line) => `${id}: ${line}`),
  );
  expect(open).toEqual([]);
});
