import { createTealchartWidget } from '@tealstreet/tealchart';

import { createBinanceFeed } from './binanceFeed';
import { createDemoFeed } from './demoFeed';

const isDemo = new URLSearchParams(location.search).has('demo');
const container = document.getElementById('chart')!;

const widget = createTealchartWidget({
  container,
  autosize: true,
  chartKey: 'example',
  symbol: isDemo ? 'DEMO' : 'BTCUSDT',
  interval: '60',
  datafeed: isDemo ? createDemoFeed() : createBinanceFeed(),
  createTealscriptWorker: () =>
    new Worker(new URL('@tealstreet/tealchart/tealscript-worker', import.meta.url), { type: 'module' }),
  // The package check reads what the indicators drew from here.
  onTealscriptExecution: ({ status, plots, bars }) => {
    container.dataset.indicator = JSON.stringify({ status, plots, bars });
  },
});

widget.onChartReady(() => {
  const { status } = widget.activeChart().getAnalysisSnapshot();
  container.dataset.chart = status;
  void widget.activeChart().addBuiltinIndicator('rsi');
});
