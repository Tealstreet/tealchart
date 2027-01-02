import type { FeedStatus, Market } from './feed/types';
import { ChartPane } from './chart-pane';
import { createExchanges } from './feed/registry';
import { formatPrice } from './format';
import { intervalOfResolution, readLink, writeLink } from './link';
import { MarketDialog } from './market-dialog';
import { currentTheme, onTheme } from './site/theme';
import { replaceBlockedStorage } from './store/blocked-storage';
import { createBrowserStore } from './store/data-store';
import { countFor, loadSettings, saveSettings, type ChartCount } from './store/settings';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const notices = new Map<string, string>();
const STATUS_TEXTS: Record<FeedStatus, string> = {
  connecting: 'Connecting',
  live: 'Live',
  reconnecting: 'Offline, old prices',
};
/** Here only one chart is on the screen, and only that one exists. The same width as in chart.css. */
const smallScreen = matchMedia('(max-width: 600px)');

/** The candles come first, which the visitor waits for. */
const CHECK_AFTER = 2_000;
const LONGEST_CHECK_WAIT = 5 * 60_000;

const perp = (id: string, priceDecimals: number): Market => ({
  exchange: 'HYPERLIQUID',
  id,
  symbol: id,
  name: id,
  kind: 'perp',
  priceDecimals,
});

const BTC = perp('BTC', 0);
const exchanges = createExchanges();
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
  },
  (exchange) => exchanges.has(exchange),
);

const panes = new Map<number, ChartPane>();
/** The chart whose problem the notice names. */
let problemChart: number | undefined;
for (const { market } of settings.views) exchanges.remember(market);

const dialog = new MarketDialog(exchanges, chooseMarket);
// Read before the address changes, so that a reload does not add it again.
const added = new URLSearchParams(location.search).get('add');
await openLink();
showCharts();
if (added) {
  panes
    .get(settings.active)!
    .addIndicator(added)
    .catch(() => showNotice('market', `The chart has no indicator "${added}".`));
}
smallScreen.onchange = showCharts;

onTheme((theme) => {
  for (const pane of panes.values()) pane.setTheme(theme);
});

// Escape ends it, and brings back the header. An iPhone has no full screen for pages.
$('full-screen').hidden = !document.fullscreenEnabled;
$('full-screen').onclick = () => {
  $('menu').hidePopover();
  void document.documentElement.requestFullscreen();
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
  const missing: string[] = [];
  await Promise.all(
    linked.map(async ({ marketId, resolution }, index) => {
      const view = settings.views[index];
      view.resolution = resolution ?? view.resolution;
      const market = marketId ? await exchanges.find(marketId) : view.market;
      if (market) view.market = withoutPrice(market);
      else missing.push(marketId!);
    }),
  ).catch((error) => showNotice('market', `The link did not open. ${error instanceof Error ? error.message : error}`));
  if (missing.length) showNotice('market', `There is no market ${missing.join(', ')}.`);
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
  const view = settings.views[index];
  return new ChartPane({
    container,
    key: index ? `chart-${index + 1}` : 'main',
    view,
    isCompact: isCompact(),
    theme: currentTheme(),
    exchanges,
    store,
    onMarketClick: () => {
      activate(index);
      dialog.open(view.market);
    },
    onResolution: (resolution) => {
      view.resolution = resolution;
      keepViews();
    },
    onProblem: (reason) => {
      if (reason) showNotice('candles', `No candles for ${view.market.name}. ${reason}`);
      else if (problemChart === index) showNotice('candles');
      problemChart = reason ? index : undefined;
    },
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
  settings.views[settings.active].market = withoutPrice(market);
  showNotice('market');
  panes.get(settings.active)?.setMarket(market);
  showNews();
  keepViews();
}

/** A chart starts with the market of the last visit, before the list is there. The market can be gone since. */
async function checkMarket(index: number, wait = 15_000): Promise<void> {
  const view = settings.views[index];
  const { market } = view;
  if (!panes.has(index) || exchanges.isListed(market)) return;
  const listed = await exchanges.check(market).catch(() => undefined);
  if (view.market !== market) return;
  if (!listed) return void setTimeout(() => void checkMarket(index, Math.min(wait * 2, LONGEST_CHECK_WAIT)), wait);
  // The price can have moved so far that the scale needs other decimals.
  if (listed !== 'gone' && listed.priceDecimals === market.priceDecimals) return;
  view.market = listed === 'gone' ? BTC : withoutPrice(listed);
  panes.get(index)?.setMarket(view.market);
  showNews();
  keepViews();
  if (listed !== 'gone') return;
  const { name } = exchanges.feedOf(market.exchange);
  showNotice('market', `${name} does not list ${market.name} any more. This is ${BTC.name}.`);
}

/** Only what names the market: its price of this moment would be old at the next visit. */
function withoutPrice({ exchange, id, symbol, name, kind, venue, priceDecimals }: Market): Market {
  return { exchange, id, symbol, name, kind, venue, priceDecimals };
}

/** Keeps the views for the next visit, and in the address, which can be sent to others. */
function keepViews(): void {
  history.replaceState(null, '', linkToViews());
  showTabs();
  void saveSettings(store, settings);
}

function linkToViews(): string {
  const shown = settings.views.slice(0, settings.count);
  return writeLink(shown.map(({ market, resolution }) => ({ marketId: exchanges.linkNameOf(market), resolution })));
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

/** Each kind has one text at a time. That changes are not kept stays true, whatever market somebody chooses. */
function showNotice(kind: 'storage' | 'market' | 'candles', text?: string): void {
  if (text) notices.set(kind, text);
  else notices.delete(kind);
  $('notice').textContent = [...notices.values()].join(' ');
  $('notice').hidden = notices.size === 0;
}
