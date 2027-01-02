/** All exchanges of the app. To add one, write an `ExchangeFeed` and name it in `main.ts`. */
import type { ExchangeFeed, Market, MarketQuote } from './types';

export interface Listing {
  markets: MarketQuote[];
  /** Why the markets of some exchanges are missing. */
  problems: string[];
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export class Exchanges {
  private feeds = new Map<string, ExchangeFeed>();
  private known = new Map<string, Market>();
  private listing?: Promise<Listing>;

  /** An exchange is connected only when something needs it. The first one is meant where none is named. */
  constructor(private create: Readonly<Record<string, () => ExchangeFeed>>) {}

  has(exchange: string): boolean {
    return Object.hasOwn(this.create, exchange);
  }

  feedOf(exchange: string): ExchangeFeed {
    let feed = this.feeds.get(exchange);
    if (!feed) {
      feed = this.create[exchange]();
      this.feeds.set(exchange, feed);
    }
    return feed;
  }

  /** The name of a market in the chart and in saved drawings. */
  keyOf({ exchange, id }: Market): string {
    return `${exchange}:${id}`;
  }

  /** The name of a market in an address. */
  linkNameOf(market: Market): string {
    return market.exchange === this.first ? market.id : this.keyOf(market);
  }

  /** Lets `find` answer without the lists of the exchanges. */
  remember(market: Market): void {
    this.known.set(this.keyOf(market), market);
  }

  /** Finds a market by either of its names. Loads the lists of markets if it has to. */
  async find(name: string): Promise<Market | undefined> {
    const key = name.includes(':') ? name : `${this.first}:${name}`;
    if (this.known.has(key)) return this.known.get(key);
    const { markets, problems } = await this.loadMarkets();
    const found = markets.find((market) => this.keyOf(market).toLowerCase() === key.toLowerCase());
    if (!found && problems.length) throw new Error(problems.join(' '));
    return found;
  }

  /** The largest first. Everybody who asks while the lists are on their way gets the same ones. */
  loadMarkets(): Promise<Listing> {
    this.listing ??= this.loadAll().finally(() => {
      this.listing = undefined;
    });
    return this.listing;
  }

  private get first(): string {
    return Object.keys(this.create)[0];
  }

  /** One exchange that does not answer must not hide the others. */
  private async loadAll(): Promise<Listing> {
    const results = await Promise.allSettled(
      Object.keys(this.create).map((exchange) => this.feedOf(exchange).loadMarkets()),
    );
    const markets = results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []));
    const problems = results.flatMap((result) => (result.status === 'rejected' ? messageOf(result.reason) : []));
    if (!markets.length && problems.length) throw new Error(problems.join(' '));
    for (const market of markets) this.remember(market);
    return { markets: markets.sort((a, b) => b.dayVolumeUsd - a.dayVolumeUsd), problems };
  }
}
