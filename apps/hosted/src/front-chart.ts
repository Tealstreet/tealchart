/** The live chart on the front page: the real one, without its controls. */
import type { Market } from './feed/types';
import type { DataStore } from './store/data-store';
import { ChartPane } from './chart-pane';
import { Exchanges } from './feed/exchanges';
import type { HyperliquidFeed } from './feed/hyperliquid';
import { currentTheme, onTheme } from './site/theme';

const BTC: Market = { exchange: 'HYPERLIQUID', id: 'BTC', symbol: 'BTC', name: 'BTC', kind: 'perp', priceDecimals: 0 };

/** Nobody can change this chart, so there is nothing to keep. */
const NOTHING: DataStore = {
  get: async () => null,
  update: async (_key, change) => change(null),
  remove: async () => {},
  keys: async () => [],
};

export function showFrontChart(parent: HTMLElement, feed: HyperliquidFeed): ChartPane {
  const container = document.createElement('div');
  // The link above it is what a keyboard and a screen reader use.
  container.inert = true;
  parent.prepend(container);
  const pane = new ChartPane({
    container,
    key: 'front',
    view: { market: BTC, resolution: '60' },
    isCompact: true,
    isPicture: true,
    theme: currentTheme(),
    exchanges: new Exchanges({ HYPERLIQUID: () => feed }),
    store: NOTHING,
    onMarketClick: () => {},
    onResolution: () => {},
    onProblem: () => {},
    onNews: () => {},
  });
  onTheme((theme) => pane.setTheme(theme));
  return pane;
}
