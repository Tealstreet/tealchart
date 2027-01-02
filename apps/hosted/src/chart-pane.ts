/** One chart of the page. */
import type { Exchanges } from './feed/exchanges';
import type { FeedStatus, Market } from './feed/types';
import type { DataStore } from './store/data-store';
import type { Theme } from './site/theme';
import type { View } from './store/settings';
import { createTealchartWidget, getChartStore, type ResolutionString } from './chart';
import { ChartDatafeed } from './chart-datafeed';
import { ChartLayouts } from './store/chart-layouts';

const AUTO_SAVE_SECONDS = 1;

/** What the chart's own buttons look like at first. What a visitor changes there is kept. */
const ROOMY = {
  leftToolRailCollapsed: false,
  favoriteTimeframeValues: ['1', '3', '5', '15', '30', '60', '120', '240'] as ResolutionString[],
};
const COMPACT = {
  leftToolRailCollapsed: true,
  favoriteTimeframeValues: ['15', '60', '240', '1D'] as ResolutionString[],
};

export interface ChartPaneOptions {
  container: HTMLElement;
  /** Under this name the chart remembers which layout it had. */
  key: string;
  view: View;
  /** For a small screen, or one of several charts. */
  isCompact: boolean;
  /** Without any controls, for a page that only shows a chart. */
  isPicture?: boolean;
  theme: Theme;
  exchanges: Exchanges;
  store: DataStore;
  onMarketClick: () => void;
  onResolution: (resolution: string) => void;
  /** The chart itself says only that it has no candles, and not why. */
  onProblem: (reason?: string) => void;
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
  private isReady: Promise<void>;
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
      onProblem: options.onProblem,
    });
    getChartStore(options.key, { defaultUiPreferences: options.isCompact ? COMPACT : ROOMY });
    const layouts = new ChartLayouts(options.store, view.resolution);
    const hadLayout = Boolean(getChartStore(options.key).currentLayout.get().layoutId);
    this.widget = createTealchartWidget({
      container,
      symbol: exchanges.keyOf(view.market),
      interval: view.resolution as ResolutionString,
      datafeed: this.datafeed,
      theme: themeName(options.theme),
      chartKey: options.key,
      showTopBar: !options.isPicture,
      autosize: true,
      keepNewestCandleClearOfPriceAxis: true,
      save_load_adapter: layouts,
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
    const chartReady = new Promise<void>((resolve) => this.widget.onChartReady(resolve));
    this.isReady = Promise.all([chartReady, hadLayout && layouts.firstRead]).then();
    this.showStatus(this.status);
  }

  setMarket(market: Market): void {
    const { exchanges } = this.options;
    const isSame = exchanges.keyOf(market) === exchanges.keyOf(this.market);
    this.market = market;
    this.price = undefined;
    this.datafeed.prepare(market);
    // The chart takes other decimals only when it loads the market again.
    if (isSame) this.widget.activeChart().resetData();
    else this.widget.setSymbol(exchanges.keyOf(market));
  }

  setCompact(isCompact: boolean): void {
    const { uiPreferences } = getChartStore(this.options.key);
    uiPreferences.set({ ...uiPreferences.get(), ...(isCompact ? COMPACT : ROOMY) });
  }

  /** Adds one of the chart's own indicators. Not before the saved layout is there, which would replace it. */
  async addIndicator(id: string): Promise<void> {
    await this.isReady;
    await new Promise((resolve) => setTimeout(resolve));
    if (!(await this.widget.activeChart().addBuiltinIndicator(id))) throw new Error('The chart did not take it.');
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
