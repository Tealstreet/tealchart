/** All exchanges of the app. To add one, write an `ExchangeFeed` and name it in `main.ts`. */
import type { ExchangeFeed, Listing, Market } from './types';

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export class Exchanges {
  private feeds = new Map<string, ExchangeFeed>();
  private known = new Map<string, Market>();
  private listings = new Map<string, Promise<Listing>>();
  /** Seen in a list during this visit. */
  private listed = new Set<string>();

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

  /** Finds a market by either of its names, without a request. */
  recall(name: string): Market | undefined {
    return this.known.get(this.keyOfName(name));
  }

  /** The same for every market. Loads the list of its exchange if it has to. */
  async find(name: string): Promise<Market | undefined> {
    const key = this.keyOfName(name);
    if (this.known.has(key)) return this.known.get(key);
    const exchange = key.slice(0, key.indexOf(':')).toUpperCase();
    if (!this.has(exchange)) return undefined;
    const { markets, problems } = await this.loadFrom(exchange);
    const found = markets.find((market) => this.keyOf(market).toLowerCase() === key.toLowerCase());
    if (!found && problems.length) throw new Error(problems.join(' '));
    return found;
  }

  isListed(market: Market): boolean {
    return this.listed.has(this.keyOf(market));
  }

  /** The largest first. One exchange that does not answer must not hide the others. */
  async loadMarkets(): Promise<Listing> {
    const results = await Promise.allSettled(Object.keys(this.create).map((exchange) => this.loadFrom(exchange)));
    const markets = results.flatMap((result) => (result.status === 'fulfilled' ? result.value.markets : []));
    const problems = results.flatMap((result) =>
      result.status === 'fulfilled' ? result.value.problems : messageOf(result.reason),
    );
    if (!markets.length && problems.length) throw new Error(problems.join(' '));
    return { markets: markets.sort((a, b) => b.dayVolumeUsd - a.dayVolumeUsd), problems };
  }

  private keyOfName(name: string): string {
    return name.includes(':') ? name : `${this.first}:${name}`;
  }

  private get first(): string {
    return Object.keys(this.create)[0];
  }

  /** Everybody who asks while a list is on its way gets the same one. */
  private loadFrom(exchange: string): Promise<Listing> {
    const running = this.listings.get(exchange);
    if (running) return running;
    const listing = this.feedOf(exchange)
      .loadMarkets()
      .then((loaded) => {
        for (const market of loaded.markets) {
          this.remember(market);
          this.listed.add(this.keyOf(market));
        }
        return loaded;
      })
      .finally(() => this.listings.delete(exchange));
    this.listings.set(exchange, listing);
    return listing;
  }

  /**
   * The market as its exchange lists it now, or `gone`. Needed for a market of an earlier visit: a connection can depend
   * on it, because Hyperliquid closes it for a market that it does not know. Fails if the exchange did not say.
   */
  async check(market: Market): Promise<Market | 'gone'> {
    const { problems } = await this.loadFrom(market.exchange);
    if (this.isListed(market)) return this.known.get(this.keyOf(market))!;
    if (problems.length) throw new Error(problems.join(' '));
    return 'gone';
  }
}
