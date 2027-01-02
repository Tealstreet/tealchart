import type { FeedStatus, Market } from './feed/types';
import { ChartPane } from './chart-pane';
import { Exchanges } from './feed/exchanges';
import { HyperliquidFeed } from './feed/hyperliquid';
import { formatPrice } from './format';
import { intervalOfResolution, quoted, readLink, writeLink } from './link';
import { MarketDialog } from './market-dialog';
import { replaceBlockedStorage } from './store/blocked-storage';
import { createBrowserStore } from './store/data-store';
import { countFor, loadSettings, saveSettings, type ChartCount, type Theme } from './store/settings';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const STATUS_TEXTS: Record<FeedStatus, string> = {
  connecting: 'Connecting',
  live: 'Live',
  reconnecting: 'Offline, old prices',
};
/** Here only one chart is on the screen, and only that one exists. The same width as in style.css. */
const smallScreen = matchMedia('(max-width: 600px)');

/** The candles come first, which the visitor waits for. */
const CHECK_AFTER = 2_000;
const CHECK_AGAIN_AFTER = 15_000;
/** Most links open in this time. After it, the charts come with the markets of the last visit. */
const LINK_HEAD_START = 1_000;

const notices = new Map<string, string>();

const perp = (id: string, priceDecimals: number): Market => ({
  exchange: 'HYPERLIQUID',
  id,
  symbol: id,
  name: id,
  kind: 'perp',
  priceDecimals,
});

const BTC = perp('BTC', 0);
const exchanges = new Exchanges({ HYPERLIQUID: () => new HyperliquidFeed() });
replaceBlockedStorage(() =>
  showNotice('storage', 'This browser forbids the page to keep anything. Your changes are gone when you close it.'),
);
const store = createBrowserStore((problem) =>
  showNotice('storage', `This browser does not keep your changes. ${problem}`),
);
const settings = await loadSettings(
  store,
  {
    views: [BTC, perp('ETH', 1), perp('SOL', 3), perp('HYPE', 3)].map((market) => ({
      market,
      resolution: '60',
    })),
    count: 1,
    active: 0,
    theme: matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark',
  },
  (exchange) => exchanges.has(exchange),
);

const panes = new Map<number, ChartPane>();
for (const { market } of settings.views) exchanges.remember(market);
/** The markets that a link names and that are still to be found, by their chart. */
const awaited = new Map<number, string>();

const dialog = new MarketDialog(exchanges, chooseMarket);
showTheme(settings.theme);
await Promise.race([openLink(), new Promise((resolve) => setTimeout(resolve, LINK_HEAD_START))]);
showCharts();
smallScreen.onchange = showCharts;
// A phone can end a page that is hidden without another word.
addEventListener('pagehide', saveCharts);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') saveCharts();
});

$('theme').onclick = () => {
  settings.theme = settings.theme === 'dark' ? 'light' : 'dark';
  showTheme(settings.theme);
  for (const pane of panes.values()) pane.setTheme(settings.theme);
  saveSettings(store, settings);
};

$<HTMLSelectElement>('count').onchange = ({ target }) => {
  settings.count = Number((target as HTMLSelectElement).value) as ChartCount;
  settings.active = Math.min(settings.active, settings.count - 1);
  showCharts();
  for (const pane of panes.values()) pane.setCompact(isCompact());
};

/** What a link names counts more than the last visit. */
async function openLink(): Promise<void> {
  const linked = readLink(location.search);
  // The address of the last visit, after a reload for example, is no news.
  if (!linked.length || JSON.stringify(linked) === JSON.stringify(readLink(linkToViews()))) return;
  settings.count = countFor(linked.length);
  settings.active = 0;
  for (const [index, { marketId, resolution }] of linked.entries()) {
    const view = settings.views[index];
    const market = marketId ? exchanges.recall(marketId) : view.market;
    settings.views[index] = { market: market ?? view.market, resolution: resolution ?? view.resolution };
    if (!market) awaited.set(index, marketId!);
  }
  await Promise.all([...awaited.keys()].map((index) => findAwaited(index)));
}

/** Until its market is found, the chart keeps the one that it has. */
async function findAwaited(index: number): Promise<void> {
  const name = awaited.get(index)!;
  const isAwaited = () => awaited.get(index) === name;
  const subject = `market ${index}`;
  showNotice(subject, `Looking for ${quoted(name)}.`);
  try {
    const market = await exchanges.find(name);
    if (!isAwaited()) return;
    awaited.delete(index);
    showNotice(subject, market ? undefined : `There is no market ${quoted(name)}.`);
    if (market) return setMarket(index, market);
    keepViews();
    void checkMarket(index);
  } catch (error) {
    if (!isAwaited()) return;
    const reason = error instanceof Error ? error.message : error;
    showNotice(subject, `${quoted(name)} did not load. ${reason} This page tries it again.`);
    setTimeout(() => isAwaited() && void findAwaited(index), CHECK_AGAIN_AFTER);
  }
}

function saveCharts(): void {
  for (const pane of panes.values()) pane.saveNow();
}

/** Adds and removes charts until those are there that belong on the screen. */
function showCharts(): void {
  const wanted = smallScreen.matches ? [settings.active] : Array.from({ length: settings.count }, (_, index) => index);
  for (const [index, pane] of panes) {
    if (wanted.includes(index)) continue;
    pane.remove();
    panes.delete(index);
    containerOf(index)?.remove();
    if (index >= settings.count) showNotice(`market ${index}`);
  }
  document.body.dataset.charts = String(wanted.length);
  for (const index of wanted) {
    if (panes.has(index)) continue;
    panes.set(index, createPane(index));
    setTimeout(() => void checkMarket(index), CHECK_AFTER);
  }
  $<HTMLSelectElement>('count').value = String(settings.count);
  activate(settings.active);
}

function isCompact(): boolean {
  return smallScreen.matches || settings.count > 1;
}

function containerOf(index: number): HTMLElement | null {
  return $('charts').querySelector<HTMLElement>(`[data-chart="${index}"]`);
}

function createPane(index: number): ChartPane {
  const container = document.createElement('section');
  container.dataset.chart = String(index);
  container.setAttribute('aria-label', `Chart ${index + 1}`);
  container.addEventListener('pointerdown', () => activate(index), { capture: true });
  const next = [...$('charts').children].find((other) => Number((other as HTMLElement).dataset.chart) > index);
  $('charts').insertBefore(container, next ?? null);
  return new ChartPane({
    container,
    key: index ? `chart-${index + 1}` : 'main',
    view: settings.views[index],
    isCompact: isCompact(),
    theme: settings.theme,
    exchanges,
    store,
    onMarketClick: () => {
      activate(index);
      dialog.open(settings.views[index].market);
    },
    onResolution: (resolution) => {
      settings.views[index] = { ...settings.views[index], resolution };
      keepViews();
    },
    onLayoutNotice: (notice) => showNotice('layout', notice),
    onNews: () => {
      if (index === settings.active) showNews();
    },
  });
}

/** The active chart gives the page its title and gets the market that is chosen. */
function activate(index: number): void {
  settings.active = index;
  for (const element of $('charts').children) {
    element.toggleAttribute('data-active', (element as HTMLElement).dataset.chart === String(index));
  }
  showNews();
  keepViews();
}

function chooseMarket(market: Market): void {
  awaited.delete(settings.active);
  showNotice('layout');
  showNotice(`market ${settings.active}`);
  setMarket(settings.active, market);
}

/**
 * The only way to another market. The title, the address, the tabs and the dialog read the settings, so they cannot name
 * another market than the one that the chart shows.
 */
function setMarket(index: number, market: Market): void {
  settings.views[index] = { ...settings.views[index], market: withoutPrice(market) };
  panes.get(index)?.setMarket(settings.views[index].market);
  showNews();
  keepViews();
}

/** A chart starts with the market of the last visit, before the list is there. The market can be gone since. */
async function checkMarket(index: number): Promise<void> {
  const { market } = settings.views[index];
  if (!panes.has(index) || awaited.has(index) || exchanges.isListed(market)) return;
  const listed = await exchanges.check(market).catch(() => undefined);
  if (settings.views[index].market !== market || awaited.has(index)) return;
  if (!listed) return void setTimeout(() => void checkMarket(index), CHECK_AGAIN_AFTER);
  // The price can have moved so far that the scale needs other decimals.
  if (listed !== 'gone' && listed.priceDecimals === market.priceDecimals) return;
  setMarket(index, listed === 'gone' ? BTC : listed);
  if (listed !== 'gone') return;
  const { name } = exchanges.feedOf(market.exchange);
  showNotice(`market ${index}`, `${name} does not list ${market.name} any more. This is ${BTC.name}.`);
}

/** Only what names the market: its price of this moment would be old at the next visit. */
function withoutPrice({ exchange, id, symbol, name, kind, venue, priceDecimals }: Market): Market {
  return { exchange, id, symbol, name, kind, venue, priceDecimals };
}

/** Keeps the views for the next visit, and in the address, which can be sent to others. */
function keepViews(): void {
  history.replaceState(null, '', linkToViews());
  showTabs();
  saveSettings(store, settings);
}

function linkToViews(): string {
  const shown = settings.views.slice(0, settings.count);
  return writeLink(
    shown.map(({ market, resolution }, index) => ({
      // A reload has to look for it again.
      marketId: awaited.get(index) ?? exchanges.linkNameOf(market),
      resolution,
    })),
  );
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

/** What is new at the chart in use. The title has no price while there is none, or only an old one. */
function showNews(): void {
  const { name, priceDecimals } = settings.views[settings.active].market;
  const pane = panes.get(settings.active);
  const status = pane?.status ?? 'connecting';
  const price = status === 'live' ? pane?.price : undefined;
  document.title = `${name}${price === undefined ? '' : ` ${formatPrice(price, priceDecimals)}`} · Tealchart`;
  if ($('status').dataset.feed === status) return;
  $('status').textContent = STATUS_TEXTS[status];
  $('status').dataset.feed = status;
}

/** Each subject has one text at a time, and no text takes its last one away. */
function showNotice(subject: string, text?: string): void {
  if (text) notices.set(subject, text);
  else notices.delete(subject);
  $('notice').textContent = [...new Set(notices.values())].join(' ');
  $('notice').hidden = notices.size === 0;
}

function showTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  $('theme').textContent = theme === 'dark' ? 'Light' : 'Dark';
  document.querySelector('meta[name="theme-color"]')!.setAttribute('content', theme === 'dark' ? '#16171a' : '#ffffff');
}
