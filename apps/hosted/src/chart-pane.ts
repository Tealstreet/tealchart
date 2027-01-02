/** One chart of the page. */
import type { Exchanges } from './feed/exchanges';
import type { FeedStatus, Market } from './feed/types';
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
  exchanges: Exchanges;
  store: DataStore;
  onMarketClick: () => void;
  onResolution: (resolution: string) => void;
  /** The price or the status is another one. */
  onNews: () => void;
}

const themeName = (theme: Theme) => (theme === 'dark' ? 'Dark' : 'Light');

export class ChartPane {
  /** The newest price, which can be old while the exchange cannot be reached. */
  price?: number;
  status: FeedStatus = 'connecting';
  private market: Market;
  private datafeed!: ChartDatafeed;
  private widget!: ReturnType<typeof createTealchartWidget>;

  constructor(private options: ChartPaneOptions) {
    const { container, exchanges, view } = options;
    this.market = view.market;
    exchanges.remember(view.market);
    this.datafeed = new ChartDatafeed(exchanges, view.market, {
      onNewest: (market, candle) => {
        if (exchanges.keyOf(market) !== exchanges.keyOf(this.market)) return;
        this.price = candle.close;
        options.onNews();
      },
      onStatus: (status) => this.showStatus(status),
    });
    this.widget = createTealchartWidget({
      container,
      symbol: exchanges.keyOf(view.market),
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
    this.showStatus(this.status);
  }

  setMarket(market: Market): void {
    this.market = market;
    this.price = undefined;
    this.datafeed.prepare(market);
    this.widget.setSymbol(this.options.exchanges.keyOf(market));
  }

  setTheme(theme: Theme): void {
    this.widget.changeTheme(themeName(theme));
  }

  remove(): void {
    this.widget.remove();
    this.datafeed.close();
  }

  private showStatus(status: FeedStatus): void {
    this.status = status;
    this.options.container.dataset.feed = status;
    // The first status comes before the chart is there.
    this.widget?.setDataLive(status === 'live');
    if (status === 'live' && this.datafeed?.hasFailedToLoad) this.widget?.activeChart().resetData();
    this.options.onNews();
  }
}
