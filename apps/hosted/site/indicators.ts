/** Collects the indicators of the package, with their settings and pictures, when the site is built. */
import { executeScript, parse } from '../../../packages/tealscript/src/index';
import { BUILTIN_INDICATORS, isJailbreakIndicator } from '../../../packages/tealchart/src/indicators/builtinIndicators';
import { TEXTS } from '../src/indicators/texts';
import type { Indicator, Setting } from '../src/indicators/types';
import CANDLES from './btc-candles.json';

export interface Example extends Indicator {
  settings: Setting[];
  /** Whether it is drawn over the candles, or in a pane of its own. */
  isOverlay: boolean;
  plots: Plot[];
}

/** One thing that an indicator draws, with a value and a color for each candle. */
export interface Plot {
  id: string;
  type: string;
  style?: string;
  shape?: string;
  values: (number | boolean | null)[];
  color: (string | null)[] | string;
  plot1Id?: string;
  plot2Id?: string;
}

/** 320 candles of one hour of BTC on Hyperliquid, the last one on 2 January 2027. */
export const bars = CANDLES.map(([time, open, high, low, close, volume]) => ({ time, open, high, low, close, volume }));

const GROUPS: Record<string, Indicator['group']> = {
  trend: 'Trend',
  momentum: 'Momentum',
  volatility: 'Volatility',
  volume: 'Volume',
};

function describeRange(minimum?: number, maximum?: number, options?: unknown[]): string | undefined {
  if (options?.length) return options.join(', ');
  if (minimum !== undefined && maximum !== undefined) return `${minimum} to ${maximum}`;
  return minimum === undefined ? undefined : `${minimum} or more`;
}

/** The package also lists some that need code which this app does not have. The chart does not offer those. */
export const INDICATORS: Example[] = BUILTIN_INDICATORS.filter((entry) => !isJailbreakIndicator(entry)).map((entry) => {
  const text = TEXTS[entry.id];
  const group = GROUPS[entry.category];
  if (!text || !group) throw new Error(`The indicator ${entry.id} is new. Write its words in src/indicators/texts.ts.`);
  const { inputs, plots } = executeScript(parse(entry.code), bars, new Map());
  return {
    id: entry.id,
    author: { name: 'Tealchart' },
    version: 1,
    name: entry.name,
    group,
    ...text,
    source: entry.code.trim(),
    settings: inputs.map(({ title, defval, minval, maxval, options }) => ({
      name: title,
      value: String(defval),
      range: describeRange(minval, maxval, options),
    })),
    isOverlay: entry.overlay,
    plots: plots as unknown as Plot[],
  };
});
