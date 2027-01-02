/** One chart of the page. */
import type { ExchangeFeed, FeedStatus, Market } from './feed/types';
import type { DataStore } from './store/data-store';
import type { Theme, View } from './store/settings';
import { createTealchartWidget, type ResolutionString } from './chart';
import { ChartDatafeed } from './chart-datafeed';
import { ChartLayouts } from './store/chart-layouts';

const AUTO_SAVE_SECONDS = 1;

export interface ChartPaneOptions {
  container: HTMLElement;
  /** Under this name the chart remembers which layout it had. */
  key: string;
  view: View;
  theme: Theme;
  feed: ExchangeFeed;
  store: DataStore;
  findMarket: (id: string) => Promise<Market | undefined>;
  onMarketClick: () => void;
  onResolution: (resolution: string) => void;
  onPrice: () => void;
}

const themeName = (theme: Theme) => (theme === 'dark' ? 'Dark' : 'Light');

export class ChartPane {
  /** The newest price, which can be old while the exchange cannot be reached. */
  price?: number;
  private market: Market;
  private datafeed: ChartDatafeed;
  private widget: ReturnType<typeof createTealchartWidget>;
  private stopStatus: () => void;

  constructor(options: ChartPaneOptions) {
    const { container, feed, view } = options;
    this.market = view.market;
    this.datafeed = new ChartDatafeed(feed, options.findMarket, (market, candle) => {
      if (market.id !== this.market.id) return;
      this.price = candle.close;
      options.onPrice();
    });
    this.widget = createTealchartWidget({
      container,
      symbol: this.datafeed.symbolOf(view.market),
      interval: view.resolution as ResolutionString,
      datafeed: this.datafeed,
      theme: themeName(options.theme),
      chartKey: options.key,
      autosize: true,
      keepNewestCandleClearOfPriceAxis: true,
      save_load_adapter: new ChartLayouts(options.store, view.resolution),
      auto_save_delay: AUTO_SAVE_SECONDS,
      // The feed notices a lost connection itself and then reloads the chart. Silence alone only means that nobody trades.
      gapDetection: { enabled: false },
      disableDebugOverlay: true,
      onSymbolClick: options.onMarketClick,
      createTealscriptWorker: () => new Worker(new URL('./tealscript-worker.ts', import.meta.url), { type: 'module' }),
    });
    this.widget.onChartReady(() => {
      const changes = this.widget.activeChart().onIntervalChanged();
      changes.subscribe(null, options.onResolution);
    });
    this.stopStatus = feed.onStatus((status) => this.showStatus(status));
  }

  setMarket(market: Market): void {
    this.market = market;
    this.price = undefined;
    this.widget.setSymbol(this.datafeed.symbolOf(market));
  }

  setTheme(theme: Theme): void {
    this.widget.changeTheme(themeName(theme));
  }

  remove(): void {
    this.stopStatus();
    this.widget.remove();
    this.datafeed.close();
  }

  private showStatus(status: FeedStatus): void {
    this.widget.setDataLive(status === 'live');
    if (status === 'live' && this.datafeed.hasFailedToLoad) this.widget.activeChart().resetData();
  }
}
