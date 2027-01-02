# @tealstreet/tealchart

An OHLCV chart for the browser with drawings, indicators, several panes, themes and saved layouts.

```ts
import { createTealchartWidget } from '@tealstreet/tealchart';

const widget = createTealchartWidget({
  container: document.getElementById('chart')!,
  symbol: 'BTCUSDT',
  interval: '60',
  autosize: true, // follow the container's size
  theme: 'Dark', // or 'Light', or a theme of your own
  datafeed, // your IBasicDataFeed
  createTealscriptWorker: () =>
    new Worker(new URL('@tealstreet/tealchart/tealscript-worker', import.meta.url), { type: 'module' }),
});

widget.onChartReady(() => void widget.activeChart().addBuiltinIndicator('rsi'));
```

- The container needs a height. Call `widget.remove()` when it goes.
- There is no stylesheet or font to load, and React is not needed.
- Indicators run in the worker, which is a file of its own. Without `createTealscriptWorker` the chart
  works but draws no indicators.
- It works under a strict Content-Security-Policy: the page needs no `'unsafe-eval'` or `'unsafe-inline'`. The worker
  does need `'unsafe-eval'`, because TealScript compiles indicators to JavaScript. A worker follows the policy its own
  file is served with, so send `script-src 'self' 'unsafe-eval'` with the `tealscript-worker` file only.
- A page with one chart loads about 260 KB of script, gzip. Two parts are left out until an app asks for them:
  `import '@tealstreet/tealchart/trade-lines'` before creating a chart that shows order or position lines, and
  `import '@tealstreet/tealchart/sharing'` before `widget.startSharedSession()`.
- Several charts on one page each need their own `chartKey`.
- Layouts and a few view settings are kept in `localStorage` under keys that start with `tealchart:`. Set
  `storagePrefix` to change that, or pass a `save_load_adapter` to keep layouts on your server.

A complete app is in [`apps/example`](https://github.com/Tealstreet/tealchart/tree/master/apps/example).

MIT
