/** All markets of all exchanges. Only the rows on the screen are live, so a long list costs no more than a short one. */
import type { Market, MarketQuote, Quote } from './feed/types';
import { createExchanges } from './feed/registry';
import { formatPercent, formatPrice, formatUsd } from './format';
import { writeLink } from './link';
import { sortMarkets, type SortKey } from './market-order';
import { searchMarkets } from './search';
import './site/theme';

const ROWS_AT_ONCE = 60;
/** The rows outside of the screen have the numbers of the last load. After this time, another order needs new ones. */
const OLD_AFTER = 60_000;
/** Prices can come many times a second. Nobody can read that, and it would only cost battery. */
const SHOW_EVERY = 1_000;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const search = $<HTMLInputElement>('search');
const exchange = $<HTMLSelectElement>('exchange');
const kind = $<HTMLSelectElement>('kind');
const body = $('all-markets').querySelector('tbody')!;
const exchanges = createExchanges();

interface Row {
  market: MarketQuote;
  show: (quote: Quote) => void;
  /** Came since the last time that the row was drawn. */
  news?: Quote;
  stop?: () => void;
}

const markets = new Map<string, MarketQuote>();
const problems = new Map<string, string>();
const rows = new Map<Element, Row>();
/** The exchanges whose prices are old, because their connection is lost. */
const lost = new Set<string>();
let found: MarketQuote[] = [];
let sortKey: SortKey = 'dayVolumeUsd';
let isReversed = false;
let loadedAt = Date.now();
let loading = exchanges.names.length;

const onScreen = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) {
    const row = rows.get(target);
    if (!row) continue;
    if (!isIntersecting) {
      row.stop?.();
      row.stop = undefined;
    } else row.stop ??= exchanges.feedOf(row.market.exchange).followQuote(row.market, (quote) => (row.news = quote));
  }
});
const atEnd = new IntersectionObserver(([{ isIntersecting }]) => isIntersecting && addRows(), { rootMargin: '600px' });

function createRow(market: MarketQuote): HTMLTableRowElement {
  const element = document.createElement('tr');
  const [name, price, change, volume] = Array.from({ length: 4 }, () => element.insertCell());
  const link = document.createElement('a');
  link.href = `/chart${writeLink([{ marketId: exchanges.linkNameOf(market), resolution: '60' }])}`;
  link.textContent = market.name;
  const detail = document.createElement('small');
  detail.textContent = describe(market);
  name.append(link, ' ', detail);
  const show = (quote: Quote) => {
    price.textContent = formatPrice(quote.price, market.priceDecimals);
    change.textContent = formatPercent(quote.dayChangePercent);
    if (quote.dayChangePercent) change.dataset.direction = quote.dayChangePercent > 0 ? 'up' : 'down';
    else delete change.dataset.direction;
    volume.textContent = formatUsd(quote.dayVolumeUsd);
  };
  show(market);
  element.toggleAttribute('data-old', lost.has(market.exchange));
  rows.set(element, { market, show });
  onScreen.observe(element);
  return element;
}

function describe({ exchange, venue, kind }: Market): string {
  const { name } = exchanges.feedOf(exchange);
  return `${venue ? `${venue} on ${name}` : name}, ${kind}`;
}

function addRows(): void {
  const shown = body.childElementCount;
  body.append(...found.slice(shown, shown + ROWS_AT_ONCE).map(createRow));
}

/** Draws the list anew. Only when somebody asks for another one: rows must not move under a finger by themselves. */
function showList(): void {
  for (const [element, row] of rows) {
    row.stop?.();
    onScreen.unobserve(element);
  }
  rows.clear();
  const ofExchange = [...markets.values()].filter((market) => !exchange.value || market.exchange === exchange.value);
  const matching = searchMarkets(ofExchange, search.value, {
    kind: (kind.value || undefined) as Market['kind'] | undefined,
  });
  found = sortMarkets(matching, sortKey, isReversed);
  body.replaceChildren();
  addRows();
  $('found').textContent = markets.size
    ? `${found.length.toLocaleString('en-US')} ${found.length === 1 ? 'market' : 'markets'}`
    : '';
  showMessage();
}

function showMessage(): void {
  const old = [...lost].map((id) => `${exchanges.feedOf(id).name} is offline, its prices are old.`);
  const waiting = loading ? 'Loading markets' : found.length ? '' : 'No market fits.';
  $('message').textContent = [...problems.values(), ...old, waiting].filter(Boolean).join(' ');
}

/** The address holds the choice, so that it can be sent and comes back after a look at a chart. */
function keepChoice(): void {
  const query = new URLSearchParams();
  for (const field of [search, exchange, kind]) if (field.value) query.set(field.name, field.value);
  history.replaceState(null, '', query.size ? `?${query}` : location.pathname);
}

function readChoice(): void {
  const query = new URLSearchParams(location.search);
  for (const field of [search, exchange, kind]) field.value = query.get(field.name) ?? '';
  // An exchange that the page does not have.
  for (const field of [exchange, kind]) if (field.selectedIndex < 0) field.value = '';
}

async function load(id: string): Promise<void> {
  try {
    const loaded = await exchanges.loadMarkets(id);
    for (const market of loaded.markets) markets.set(exchanges.keyOf(market), market);
    if (loaded.problems.length) problems.set(id, loaded.problems.join(' '));
    else problems.delete(id);
  } catch (error) {
    problems.set(id, error instanceof Error ? error.message : String(error));
  }
}

/** Shows what is there at once, and again if newer numbers were needed for it. */
async function showChoice(): Promise<void> {
  showList();
  if (Date.now() - loadedAt < OLD_AFTER) return;
  loadedAt = Date.now();
  await Promise.all(exchanges.names.map(({ id }) => load(id)));
  showList();
}

exchange.append(...exchanges.names.map(({ id, name }) => new Option(name, id)));
readChoice();
for (const field of [search, exchange, kind]) {
  field.oninput = () => {
    keepChoice();
    void showChoice();
  };
}
$<HTMLFormElement>('market-filter').onsubmit = (event) => event.preventDefault();
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-sort]')) {
  button.onclick = () => {
    const key = button.dataset.sort as SortKey;
    isReversed = key === sortKey && !isReversed;
    sortKey = key;
    for (const head of document.querySelectorAll('th')) head.removeAttribute('aria-sort');
    button.closest('th')!.setAttribute('aria-sort', (key === 'name') === isReversed ? 'descending' : 'ascending');
    void showChoice();
  };
}
setInterval(() => {
  for (const row of rows.values()) {
    if (!row.news) continue;
    row.show(row.news);
    Object.assign(row.market, row.news);
    row.news = undefined;
  }
}, SHOW_EVERY);

for (const { id } of exchanges.names) {
  exchanges.feedOf(id).onStatus((status) => {
    if (status === 'reconnecting') lost.add(id);
    else lost.delete(id);
    for (const [element, { market }] of rows) element.toggleAttribute('data-old', lost.has(market.exchange));
    showMessage();
  }, 'quotes');
}

showMessage();
// Each exchange shows as soon as it is there.
await Promise.all(
  exchanges.names.map(async ({ id }) => {
    await load(id);
    loading--;
    showList();
  }),
);
atEnd.observe($('about'));
