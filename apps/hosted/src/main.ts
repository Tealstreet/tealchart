import type { ResolutionString } from './chart';
import { createTealchartWidget, StorageSaveLoadAdapter } from './chart';
import type { ExchangeFeed, FeedStatus, Market, MarketQuote } from './feed/types';
import { ChartDatafeed } from './chart-datafeed';
import { HyperliquidFeed } from './feed/hyperliquid';
import { MarketDialog } from './market-dialog';
import { createBrowserStore } from './store/browser-store';
import { loadSettings, saveSettings, type Theme } from './store/settings';

const $ = (id: string) => document.getElementById(id)!;
const STATUS_TEXTS: Record<FeedStatus, string> = {
  connecting: 'Connecting',
  live: 'Live',
  reconnecting: 'Disconnected, prices are old',
};
const AUTO_SAVE_SECONDS = 1;

const feed: ExchangeFeed = new HyperliquidFeed();
const store = createBrowserStore((problem) => {
  $('notice').textContent = `This browser does not keep your changes. ${problem}`;
  $('notice').hidden = false;
});
const settings = await loadSettings(store, {
  market: { id: 'BTC', symbol: 'BTC', name: 'BTC', kind: 'perp', priceDecimals: 0 },
  resolution: '60',
  theme: matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark',
});

const known = new Map<string, Market>([[settings.market.id, settings.market]]);
let listing: Promise<MarketQuote[]> | undefined;

/** Everybody who asks while the list is on its way gets the same one. */
function loadMarkets(): Promise<MarketQuote[]> {
  listing ??= feed
    .loadMarkets()
    .then((markets) => {
      for (const market of markets) known.set(market.id, market);
      return markets;
    })
    .finally(() => {
      listing = undefined;
    });
  return listing;
}

async function findMarket(id: string): Promise<Market | undefined> {
  if (!known.has(id)) await loadMarkets();
  return known.get(id);
}

const datafeed = new ChartDatafeed(feed, findMarket);
const dialog = new MarketDialog(loadMarkets, chooseMarket);

showTheme(settings.theme);
const widget = createTealchartWidget({
  container: $('chart'),
  symbol: datafeed.symbolOf(settings.market),
  interval: settings.resolution as ResolutionString,
  datafeed,
  theme: settings.theme === 'dark' ? 'Dark' : 'Light',
  chartKey: 'main',
  autosize: true,
  keepNewestCandleClearOfPriceAxis: true,
  save_load_adapter: new StorageSaveLoadAdapter(store),
  auto_save_delay: AUTO_SAVE_SECONDS,
  // The feed notices a lost connection itself and then reloads the chart. Silence alone only means that nobody trades.
  gapDetection: { enabled: false },
  disableDebugOverlay: true,
  onSymbolClick: () => dialog.open(settings.market.id),
  createTealscriptWorker: () => new Worker(new URL('./tealscript-worker.ts', import.meta.url), { type: 'module' }),
});

widget.onChartReady(() => {
  const chart = widget.activeChart();
  chart.onIntervalChanged().subscribe(null, (resolution) => {
    settings.resolution = resolution;
    void saveSettings(store, settings);
  });
});

feed.onStatus((status) => {
  $('status').textContent = STATUS_TEXTS[status];
  $('status').dataset.status = status;
  widget.setDataLive(status === 'live');
});

$('theme').onclick = () => {
  settings.theme = settings.theme === 'dark' ? 'light' : 'dark';
  showTheme(settings.theme);
  widget.changeTheme(settings.theme === 'dark' ? 'Dark' : 'Light');
  void saveSettings(store, settings);
};

function chooseMarket({ id, symbol, name, kind, venue, priceDecimals }: Market): void {
  settings.market = { id, symbol, name, kind, venue, priceDecimals };
  void saveSettings(store, settings);
  widget.setSymbol(datafeed.symbolOf(settings.market));
}

function showTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  $('theme').textContent = theme === 'dark' ? 'Light' : 'Dark';
  document.querySelector('meta[name="theme-color"]')!.setAttribute('content', theme === 'dark' ? '#16171a' : '#ffffff');
}
