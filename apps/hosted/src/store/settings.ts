/** What the page itself remembers. The chart saves its indicators and drawings in layouts of its own. */
import type { TealchartKeyValueStorage } from '../chart';
import type { Market } from '../feed/types';

export type Theme = 'dark' | 'light';

export interface Settings {
  /** All of it, so that the chart can load before the list of markets is there. */
  market: Market;
  /** As the chart writes it, such as `60` or `1D`. */
  resolution: string;
  theme: Theme;
}

const KEY = 'tealchart:settings';

const isMarket = (value: any): value is Market =>
  ['id', 'symbol', 'name'].every((field) => typeof value?.[field] === 'string' && value[field]) &&
  ['perp', 'spot'].includes(value.kind) &&
  Number.isInteger(value.priceDecimals) &&
  value.priceDecimals >= 0 &&
  value.priceDecimals <= 12;

export function readSettings(text: string | null, defaults: Settings): Settings {
  let saved: any;
  try {
    saved = JSON.parse(text ?? 'null');
  } catch {
    return defaults;
  }
  return {
    market: isMarket(saved?.market) ? saved.market : defaults.market,
    resolution: typeof saved?.resolution === 'string' ? saved.resolution : defaults.resolution,
    theme: saved?.theme === 'dark' || saved?.theme === 'light' ? saved.theme : defaults.theme,
  };
}

export const loadSettings = async (store: TealchartKeyValueStorage, defaults: Settings): Promise<Settings> =>
  readSettings(await store.getItem(KEY), defaults);

export const saveSettings = async (store: TealchartKeyValueStorage, settings: Settings): Promise<void> =>
  store.setItem(KEY, JSON.stringify(settings));
