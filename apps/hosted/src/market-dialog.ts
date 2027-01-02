import type { Exchanges } from './feed/exchanges';
import type { Market, MarketQuote } from './feed/types';
import { formatPercent, formatPrice, formatUsd } from './format';
import { searchMarkets } from './search';

const ROWS_AT_ONCE = 60;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** The markets of one exchange. It loads them anew each time it opens, so its prices are those of that moment. */
export class MarketDialog {
  private dialog = $<HTMLDialogElement>('markets');
  private search = $<HTMLInputElement>('market-search');
  private list = $('market-list');
  private message = $('market-message');
  private markets: MarketQuote[] = [];
  private found: MarketQuote[] = [];
  private kind?: Market['kind'];
  /** An exchange, or a venue on the one that is shown. */
  private places = $<HTMLSelectElement>('market-place');
  private exchange = '';
  private venue?: string;
  private current = '';

  constructor(
    private exchanges: Exchanges,
    private onChoose: (market: MarketQuote) => void,
  ) {
    this.search.oninput = () => this.show();
    this.search.onkeydown = (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      if (this.found[0]) this.choose(this.found[0]);
    };
    for (const button of $('market-kinds').querySelectorAll('button')) {
      button.onclick = () => {
        this.kind = (button.dataset.kind || undefined) as Market['kind'] | undefined;
        for (const other of $('market-kinds').children) other.setAttribute('aria-pressed', String(other === button));
        this.show();
      };
    }
    this.dialog.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      if (event.target !== this.search && !this.list.contains(event.target as Node)) return;
      event.preventDefault();
      this.moveFocus(event.key === 'ArrowDown' ? 1 : -1);
    });
    this.places.onchange = () => {
      const [exchange, venue] = this.places.value.split(' ');
      this.venue = venue;
      if (exchange === this.exchange) this.show();
      else this.showExchange(exchange);
    };
    this.list.onscroll = () => {
      if (this.list.scrollTop + this.list.clientHeight > this.list.scrollHeight - 200) this.addRows();
    };
    this.dialog.onclick = (event) => {
      if (event.target === this.dialog) this.dialog.close();
    };
  }

  open(current: Market): void {
    this.current = this.exchanges.keyOf(current);
    this.search.value = '';
    this.venue = undefined;
    this.dialog.showModal();
    this.showExchange(current.exchange);
  }

  private showExchange(exchange: string): void {
    if (exchange !== this.exchange) this.markets = [];
    this.exchange = exchange;
    this.showPlaces();
    this.show();
    void this.refresh();
  }

  /** From the search field down the list and back. */
  private moveFocus(step: 1 | -1): void {
    const stops = [this.search, ...this.list.querySelectorAll('button')];
    stops[stops.indexOf(document.activeElement as HTMLButtonElement) + step]?.focus();
  }

  private async refresh(): Promise<void> {
    const { exchange } = this;
    if (!this.markets.length) this.message.textContent = 'Loading markets';
    try {
      const { markets, problems } = await this.exchanges.loadMarkets(exchange);
      if (exchange !== this.exchange) return;
      this.markets = markets;
      this.showPlaces();
      this.show();
      if (problems.length) this.message.textContent = problems.join(' ');
    } catch (error) {
      if (exchange !== this.exchange) return;
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.textContent = 'Retry';
      retry.onclick = () => void this.refresh();
      this.message.replaceChildren(`Markets did not load. ${error instanceof Error ? error.message : error} `, retry);
    }
  }

  private show(): void {
    this.found = searchMarkets(this.markets, this.search.value, { kind: this.kind, venue: this.venue });
    this.list.replaceChildren();
    this.list.scrollTop = 0;
    this.addRows();
    const { name } = this.exchanges.feedOf(this.exchange);
    if (this.markets.length) this.message.textContent = this.found.length ? '' : `${name} has no such market.`;
  }

  private showPlaces(): void {
    const venues = new Set(this.markets.flatMap(({ venue }) => venue ?? []));
    this.places.replaceChildren(
      ...this.exchanges.names.flatMap(({ id, name }) => [
        new Option(name, id),
        ...(id === this.exchange
          ? [...venues].map((venue) => new Option(`${venue} on ${name}`, `${id} ${venue}`))
          : []),
      ]),
    );
    this.places.value = this.venue && venues.has(this.venue) ? `${this.exchange} ${this.venue}` : this.exchange;
  }

  private addRows(): void {
    const shown = this.list.childElementCount;
    this.list.append(...this.found.slice(shown, shown + ROWS_AT_ONCE).map((market) => this.createRow(market)));
  }

  private createRow(market: MarketQuote): HTMLLIElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.onclick = () => this.choose(market);
    if (this.exchanges.keyOf(market) === this.current) button.setAttribute('aria-current', 'true');
    const cell = (text: string) => {
      const element = document.createElement('span');
      element.textContent = text;
      button.append(element);
      return element;
    };
    const detail = document.createElement('small');
    detail.textContent = ` ${market.venue ? `${market.venue} ` : ''}${market.kind}`;
    cell(market.name).append(detail);
    cell(formatPrice(market.price, market.priceDecimals));
    const change = cell(formatPercent(market.dayChangePercent));
    if (market.dayChangePercent) change.dataset.direction = market.dayChangePercent > 0 ? 'up' : 'down';
    cell(formatUsd(market.dayVolumeUsd));
    const row = document.createElement('li');
    row.append(button);
    return row;
  }

  private choose(market: MarketQuote): void {
    this.dialog.close();
    this.onChoose(market);
  }
}
