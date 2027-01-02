/** One chart of the page. */
import type { Exchanges } from './feed/exchanges';
import type { FeedStatus, Market } from './feed/types';
import type { DataStore } from './store/data-store';
import type { Theme, View } from './store/settings';
import {
  createTealchartWidget,
  DEFAULT_LAYOUT_NAME,
  exportLayout,
  getChartStore,
  prepareExport,
  type ResolutionString,
} from './chart';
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
  theme: Theme;
  exchanges: Exchanges;
  store: DataStore;
  onMarketClick: () => void;
  onResolution: (resolution: string) => void;
  /** Something about the saved layouts that the visitor should know. */
  onLayoutNotice: (notice: string) => void;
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
  private layouts: ChartLayouts;
  /** Before the chart has the layout of the last visit, there is nothing of it to save. */
  private hasLayout: boolean;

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
    const { currentLayout } = getChartStore(options.key, {
      defaultUiPreferences: options.isCompact ? COMPACT : ROOMY,
    });
    this.layouts = new ChartLayouts(options.store, {
      place: options.key,
      firstResolution: view.resolution,
      onNotice: options.onLayoutNotice,
    });
    this.hasLayout = !currentLayout.get().layoutId;
    void this.layouts.firstRead.then(() => (this.hasLayout = true));
    void prepareExport();
    this.widget = createTealchartWidget({
      container,
      symbol: exchanges.keyOf(view.market),
      interval: view.resolution as ResolutionString,
      datafeed: this.datafeed,
      theme: themeName(options.theme),
      chartKey: options.key,
      autosize: true,
      keepNewestCandleClearOfPriceAxis: true,
      save_load_adapter: this.layouts,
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

  setTheme(theme: Theme): void {
    this.widget.changeTheme(themeName(theme));
  }

  /** The chart saves some time after a change. A page that goes away, or this chart, does not have that time. */
  saveNow(): void {
    const { currentLayout, isDirty } = getChartStore(this.options.key);
    this.widget.commitUserDrawingTextEdit();
    if (!this.hasLayout || !isDirty.get()) return;
    const { layoutId, layoutName } = currentLayout.get();
    const name = layoutName ?? DEFAULT_LAYOUT_NAME;
    const layout = exportLayout(this.widget, name);
    if (!layout) return;
    const isCreating = this.layouts.isCreating;
    const id = this.layouts.saveNow(layoutId, layout);
    // A page that is only hidden goes on with this layout.
    if (!layoutId && !isCreating) currentLayout.set({ layoutId: id, layoutName: name });
  }

  remove(): void {
    this.saveNow();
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
