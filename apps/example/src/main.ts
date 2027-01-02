import { createTealchartWidget } from '@tealstreet/tealchart';

import { createBinanceFeed } from './binanceFeed';
import { createDemoFeed } from './demoFeed';

const params = new URLSearchParams(location.search);
const isDemo = params.has('demo');
const showsOrder = params.has('order');
const container = document.getElementById('chart')!;

// Only a chart with order or position lines needs this part, and before it is created.
if (showsOrder) await import('@tealstreet/tealchart/trade-lines');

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

widget.onChartReady(async () => {
  const chart = widget.activeChart();
  const snapshot = chart.getAnalysisSnapshot();
  container.dataset.chart = snapshot.status;
  void chart.addBuiltinIndicator('rsi');

  if (showsOrder && snapshot.status === 'ready') {
    const order = await chart.createOrderLine();
    order.setPrice(snapshot.snapshot.bars.at(-1)!.close).setText('Limit').setQuantity('1');
  }
});
