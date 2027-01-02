import type { ExchangeFeed, FeedStatus, Market, MarketQuote } from './feed/types';
import { StorageSaveLoadAdapter } from './chart';
import { ChartPane } from './chart-pane';
import { HyperliquidFeed } from './feed/hyperliquid';
import { formatPrice } from './format';
import { intervalOfResolution, readLink, writeLink } from './link';
import { MarketDialog } from './market-dialog';
import { createBrowserStore } from './store/browser-store';
import { countFor, loadSettings, saveSettings, type ChartCount, type Theme } from './store/settings';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const STATUS_TEXTS: Record<FeedStatus, string> = {
  connecting: 'Connecting',
  live: 'Live',
  reconnecting: 'Offline, old prices',
};
/** Here only one chart is on the screen, and only that one exists. The same width as in style.css. */
const smallScreen = matchMedia('(max-width: 600px)');

const perp = (id: string, priceDecimals: number): Market => ({ id, symbol: id, name: id, kind: 'perp', priceDecimals });

const feed: ExchangeFeed = new HyperliquidFeed();
const store = createBrowserStore((problem) => showNotice(`This browser does not keep your changes. ${problem}`));
const layouts = new StorageSaveLoadAdapter(store);
const settings = await loadSettings(store, {
  views: [perp('BTC', 0), perp('ETH', 1), perp('SOL', 3), perp('HYPE', 3)].map((market) => ({ market, resolution: '60' })),
  count: 1,
  active: 0,
  theme: matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark',
});

const known = new Map(settings.views.map(({ market }) => [market.id, market]));
let listing: Promise<MarketQuote[]> | undefined;
const panes = new Map<number, ChartPane>();
let status: FeedStatus = 'connecting';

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

const dialog = new MarketDialog(loadMarkets, chooseMarket);
showTheme(settings.theme);
await openLink();
showCharts();
smallScreen.onchange = showCharts;

feed.onStatus((next) => {
  status = next;
  $('status').textContent = STATUS_TEXTS[status];
  document.body.dataset.feed = status;
  showTitle();
});

$('theme').onclick = () => {
  settings.theme = settings.theme === 'dark' ? 'light' : 'dark';
  showTheme(settings.theme);
  for (const pane of panes.values()) pane.setTheme(settings.theme);
  void saveSettings(store, settings);
};

$<HTMLSelectElement>('count').onchange = ({ target }) => {
  settings.count = Number((target as HTMLSelectElement).value) as ChartCount;
  settings.active = Math.min(settings.active, settings.count - 1);
  showCharts();
};

/** What a link names counts more than the last visit. */
async function openLink(): Promise<void> {
  const linked = readLink(location.search);
  // The address of the last visit, after a reload for example, is no news.
  if (!linked.length || JSON.stringify(linked) === JSON.stringify(readLink(linkToViews()))) return;
  settings.count = countFor(linked.length);
  settings.active = 0;
  const missing: string[] = [];
  await Promise.all(
    linked.map(async ({ marketId, resolution }, index) => {
      const view = settings.views[index];
      view.resolution = resolution ?? view.resolution;
      if (!marketId || marketId === view.market.id) return;
      const market = await findLinkedMarket(marketId);
      if (market) view.market = withoutPrice(market);
      else missing.push(marketId);
    }),
  ).catch((error) => showNotice(`The link did not open. ${error instanceof Error ? error.message : error}`));
  if (missing.length) showNotice(`${feed.name} does not list ${missing.join(', ')}.`);
}

async function findLinkedMarket(id: string): Promise<Market | undefined> {
  if (known.has(id)) return known.get(id);
  return (await loadMarkets()).find((market) => market.id.toLowerCase() === id.toLowerCase());
}

/** Adds and removes charts until those are there that belong on the screen. */
function showCharts(): void {
  const wanted = smallScreen.matches ? [settings.active] : Array.from({ length: settings.count }, (_, index) => index);
  for (const [index, pane] of panes) {
    if (wanted.includes(index)) continue;
    pane.remove();
    panes.delete(index);
    containerOf(index)?.remove();
  }
  document.body.dataset.charts = String(wanted.length);
  for (const index of wanted) if (!panes.has(index)) panes.set(index, createPane(index));
  $<HTMLSelectElement>('count').value = String(settings.count);
  activate(settings.active);
}

const containerOf = (index: number) => $('charts').querySelector<HTMLElement>(`[data-chart="${index}"]`);

function createPane(index: number): ChartPane {
  const container = document.createElement('section');
  container.dataset.chart = String(index);
  container.setAttribute('aria-label', `Chart ${index + 1}`);
  container.addEventListener('pointerdown', () => activate(index), { capture: true });
  const next = [...$('charts').children].find((other) => Number((other as HTMLElement).dataset.chart) > index);
  $('charts').insertBefore(container, next ?? null);
  const view = settings.views[index];
  return new ChartPane({
    container,
    key: index ? `chart-${index + 1}` : 'main',
    view,
    theme: settings.theme,
    feed,
    layouts,
    findMarket,
    onMarketClick: () => {
      activate(index);
      dialog.open(view.market.id);
    },
    onResolution: (resolution) => {
      view.resolution = resolution;
      keepViews();
    },
    onPrice: () => {
      if (index === settings.active) showTitle();
    },
  });
}

/** The active chart gives the page its title and gets the market that is chosen. */
function activate(index: number): void {
  settings.active = index;
  for (const element of $('charts').children) {
    element.toggleAttribute('data-active', (element as HTMLElement).dataset.chart === String(index));
  }
  showTitle();
  keepViews();
}

function chooseMarket(market: MarketQuote): void {
  settings.views[settings.active].market = withoutPrice(market);
  $('notice').hidden = true;
  panes.get(settings.active)?.setMarket(market);
  showTitle();
  keepViews();
}

/** Only what names the market: its price of this moment would be old at the next visit. */
function withoutPrice({ id, symbol, name, kind, venue, priceDecimals }: Market): Market {
  return { id, symbol, name, kind, venue, priceDecimals };
}

/** Keeps the views for the next visit, and in the address, which can be sent to others. */
function keepViews(): void {
  history.replaceState(null, '', linkToViews());
  showTabs();
  void saveSettings(store, settings);
}

function linkToViews(): string {
  const shown = settings.views.slice(0, settings.count);
  return writeLink(shown.map(({ market, resolution }) => ({ marketId: market.id, resolution })));
}

/** On a small screen, the way to the charts that are not there. */
function showTabs(): void {
  $('tabs').hidden = !smallScreen.matches || settings.count === 1;
  if ($('tabs').hidden) return;
  $('tabs').replaceChildren(
    ...settings.views.slice(0, settings.count).map(({ market, resolution }, index) => {
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.textContent = `${market.name} ${intervalOfResolution(resolution)}`;
      tab.setAttribute('aria-pressed', String(index === settings.active));
      tab.onclick = () => {
        settings.active = index;
        showCharts();
      };
      return tab;
    }),
  );
}

/** Without a price while there is none, or only an old one. */
function showTitle(): void {
  const { name, priceDecimals } = settings.views[settings.active].market;
  const price = status === 'live' ? panes.get(settings.active)?.price : undefined;
  document.title = `${name}${price === undefined ? '' : ` ${formatPrice(price, priceDecimals)}`} · Tealchart`;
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
