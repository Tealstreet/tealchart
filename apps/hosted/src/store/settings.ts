/** What the page itself remembers. Each chart saves its indicators and drawings in a layout of its own. */
import type { Market } from '../feed/types';
import type { DataStore } from './data-store';
import { isResolution } from '../link';
import { isLaterForm, pack, unpackStored } from './stored-form';

export type Theme = 'dark' | 'light';

/** What one chart shows. */
export interface View {
  /** All of the market, so that the chart can load before the list of markets is there. */
  readonly market: Market;
  /** As the chart writes it, such as `60` or `1D`. */
  readonly resolution: string;
}

export const CHART_COUNTS = [1, 2, 4] as const;
export type ChartCount = (typeof CHART_COUNTS)[number];

export interface Settings {
  /** One for each chart that there can be, also for those that are not shown. */
  views: View[];
  count: ChartCount;
  /** The chart that was used last. A phone shows only this one. */
  active: number;
  theme: Theme;
}

const KEY = 'settings';

const isMarket = (value: any, hasExchange: (id: string) => boolean): value is Market =>
  ['exchange', 'id', 'symbol', 'name'].every((field) => typeof value?.[field] === 'string' && value[field]) &&
  hasExchange(value.exchange) &&
  ['perp', 'spot'].includes(value.kind) &&
  Number.isInteger(value.priceDecimals) &&
  value.priceDecimals >= 0 &&
  value.priceDecimals <= 12;

/** The smallest number of charts that has room for this many. */
export const countFor = (views: number): ChartCount => CHART_COUNTS.find((count) => count >= views) ?? 4;

/** A market of an exchange that the app no longer has is replaced too. */
export function readSettings(text: string | null, defaults: Settings, hasExchange: (id: string) => boolean): Settings {
  let saved: any;
  try {
    saved = unpackStored(text);
  } catch {
    return defaults;
  }
  const count = CHART_COUNTS.find((count) => count === saved?.count) ?? defaults.count;
  return {
    views: defaults.views.map((view, index) => {
      const savedView = saved?.views?.[index];
      return {
        market: isMarket(savedView?.market, hasExchange) ? savedView.market : view.market,
        resolution: isResolution(savedView?.resolution) ? savedView.resolution : view.resolution,
      };
    }),
    count,
    active: Number.isInteger(saved?.active) && saved.active >= 0 && saved.active < count ? saved.active : 0,
    theme: saved?.theme === 'dark' || saved?.theme === 'light' ? saved.theme : defaults.theme,
  };
}

/** A browser that keeps nothing has told the visitor so already, and everything else works without. */
export const loadSettings = async (
  store: DataStore,
  defaults: Settings,
  hasExchange: (id: string) => boolean,
): Promise<Settings> => readSettings(await store.get(KEY).catch(() => null), defaults, hasExchange);

/** At once, because a visitor can close the page right after a choice. */
export function saveSettings(store: DataStore, settings: Settings): void {
  try {
    // A tab that is older than the page of another one must not replace what that one knows more.
    store.updateNow(KEY, (current) => (isLaterForm(current) ? current! : pack(settings)));
  } catch {
    // The store has told the visitor.
  }
}
