import type { Listing, Market, MarketQuote } from './feed/types';
import { formatPercent, formatPrice, formatUsd } from './format';
import { searchMarkets } from './search';

const ROWS_AT_ONCE = 60;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** The list of all markets. It loads them anew each time it opens, so its prices are those of that moment. */
export class MarketDialog {
  private dialog = $<HTMLDialogElement>('markets');
  private search = $<HTMLInputElement>('market-search');
  private list = $('market-list');
  private message = $('market-message');
  private markets: MarketQuote[] = [];
  private found: MarketQuote[] = [];
  private kind: Market['kind'] | '' = '';
  private current = '';

  constructor(
    private load: () => Promise<Listing>,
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
        this.kind = button.dataset.kind as Market['kind'] | '';
        for (const other of $('market-kinds').children) other.setAttribute('aria-pressed', String(other === button));
        this.show();
      };
    }
    this.list.onscroll = () => {
      if (this.list.scrollTop + this.list.clientHeight > this.list.scrollHeight - 200) this.addRows();
    };
    this.dialog.onclick = (event) => {
      if (event.target === this.dialog) this.dialog.close();
    };
  }

  open(currentId: string): void {
    this.current = currentId;
    this.search.value = '';
    this.dialog.showModal();
    this.show();
    void this.refresh();
  }

  private async refresh(): Promise<void> {
    if (!this.markets.length) this.message.textContent = 'Loading markets';
    try {
      const { markets, problems } = await this.load();
      this.markets = markets;
      this.show();
      if (problems.length) this.message.textContent = problems.join(' ');
    } catch (error) {
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.textContent = 'Retry';
      retry.onclick = () => void this.refresh();
      this.message.replaceChildren(`Markets did not load. ${error instanceof Error ? error.message : error} `, retry);
    }
  }

  private show(): void {
    this.found = searchMarkets(this.markets, this.search.value, this.kind);
    this.list.replaceChildren();
    this.list.scrollTop = 0;
    this.addRows();
    if (this.markets.length) this.message.textContent = this.found.length ? '' : 'No market has this name.';
  }

  private addRows(): void {
    const shown = this.list.childElementCount;
    this.list.append(...this.found.slice(shown, shown + ROWS_AT_ONCE).map((market) => this.createRow(market)));
  }

  private createRow(market: MarketQuote): HTMLLIElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.onclick = () => this.choose(market);
    if (market.id === this.current) button.setAttribute('aria-current', 'true');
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
