import type { ResolutionString } from './chart';
import { createTealchartWidget } from './chart';
import type { ExchangeFeed, FeedStatus, Market, MarketQuote } from './feed/types';
import { ChartDatafeed } from './chart-datafeed';
import { HyperliquidFeed } from './feed/hyperliquid';
import { formatPrice } from './format';
import { readLink, writeLink } from './link';
import { MarketDialog } from './market-dialog';
import { createBrowserStore } from './store/browser-store';
import { ChartLayouts } from './store/layouts';
import { loadSettings, saveSettings, type Theme } from './store/settings';

const $ = (id: string) => document.getElementById(id)!;
const STATUS_TEXTS: Record<FeedStatus, string> = {
  connecting: 'Connecting',
  live: 'Live',
  reconnecting: 'Offline, old prices',
};
const AUTO_SAVE_SECONDS = 1;

const feed: ExchangeFeed = new HyperliquidFeed();
const store = createBrowserStore((problem) => {
  showNotice(`This browser does not keep your changes. ${problem}`);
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

const link = readLink(location.search);
settings.resolution = link.resolution ?? settings.resolution;
if (link.marketId && link.marketId !== settings.market.id) await openLinkedMarket(link.marketId);

let price: number | undefined;
let status: FeedStatus = 'connecting';
const datafeed = new ChartDatafeed(feed, findMarket, (market, candle) => {
  if (market.id !== settings.market.id) return;
  price = candle.close;
  showTitle();
});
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
  save_load_adapter: new ChartLayouts(store, settings.resolution),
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
    keepView();
  });
});

keepView();

feed.onStatus((next) => {
  status = next;
  showTitle();
  $('status').textContent = STATUS_TEXTS[status];
  document.body.dataset.feed = status;
  widget.setDataLive(status === 'live');
  if (status === 'live' && datafeed.hasFailedToLoad) widget.activeChart().resetData();
});

$('theme').onclick = () => {
  settings.theme = settings.theme === 'dark' ? 'light' : 'dark';
  showTheme(settings.theme);
  widget.changeTheme(settings.theme === 'dark' ? 'Dark' : 'Light');
  void saveSettings(store, settings);
};

function chooseMarket(market: Market): void {
  setMarket(market);
  price = undefined;
  $('notice').hidden = true;
  showTitle();
  keepView();
  widget.setSymbol(datafeed.symbolOf(settings.market));
}

/** Takes only what names the market: its price of this moment would be old at the next visit. */
function setMarket({ id, symbol, name, kind, venue, priceDecimals }: Market): void {
  settings.market = { id, symbol, name, kind, venue, priceDecimals };
}

async function openLinkedMarket(id: string): Promise<void> {
  const showing = `This is ${settings.market.name}.`;
  try {
    const markets = await loadMarkets();
    const market = markets.find((market) => market.id.toLowerCase() === id.toLowerCase());
    if (market) setMarket(market);
    else showNotice(`${feed.name} does not list ${id}. ${showing}`);
  } catch (error) {
    showNotice(`${id} did not load. ${error instanceof Error ? error.message : error} ${showing}`);
  }
}

/** Keeps market and interval for the next visit, and in the address, which can be sent to others. */
function keepView(): void {
  void saveSettings(store, settings);
  history.replaceState(null, '', writeLink({ marketId: settings.market.id, resolution: settings.resolution }));
}

/** Without a price while there is none, or only an old one. */
function showTitle(): void {
  const { name, priceDecimals } = settings.market;
  const shown = status === 'live' && price !== undefined ? ` ${formatPrice(price, priceDecimals)}` : '';
  document.title = `${name}${shown} · Tealchart`;
}

function showNotice(text: string): void {
  $('notice').textContent = text;
  $('notice').hidden = false;
}

function showTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  $('theme').textContent = theme === 'dark' ? 'Light' : 'Dark';
  document.querySelector('meta[name="theme-color"]')!.setAttribute('content', theme === 'dark' ? '#16171a' : '#ffffff');
}
