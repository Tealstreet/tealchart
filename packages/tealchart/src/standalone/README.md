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
  `storagePrefix` to change that, or pass a `store` to keep layouts on your server.

## Keeping layouts on a server

Pass a `store` with four async methods, each for `'layout'` or `'template'`. Drawings and indicators are part of a layout.

```ts
import { StoreConflictError, type TealchartStore } from '@tealstreet/tealchart';

const store: TealchartStore = {
  list: (kind) => api.get(`/${kind}`), // [{ id, name, version, symbol }]
  load: (kind, id) => api.get(`/${kind}/${id}`), // the same with `data`, a string; null when it is gone
  async save(kind, item) {
    const response = await api.put(`/${kind}`, item); // `id` and `version` are null for a new one
    if (response.status === 409) throw new StoreConflictError();
    return response.body; // { id, version }
  },
  delete: (kind, id) => api.delete(`/${kind}/${id}`),
  onChange: (listener) => api.listen(listener), // optional: { kind, id, version } after every save; returns a stop function
};
```

- The server makes up a new `version` with every save. It must refuse a save whose `version` is not the stored one, and
  compare and write in one step.
- When a save is refused, the chart writes nothing more to that layout and asks: load the newer one, or save a copy.
- With `onChange`, a chart takes in what was saved elsewhere, as soon as it has no unsaved edits and no drawing in hand.
  Its view, timeframe, selection and open menus stay. Undo starts afresh when drawings changed.
- A store may merge instead of refusing. If it then holds more than the chart sent, let `save` return one version and
  report a newer one through `onChange`: the chart goes by the version and takes in the merged layout.
- Which layout a chart had open, and view settings such as a folded tool rail, stay in the browser. To have them follow
  the user, add `settings: { getItem, setItem }` to the store, each with a key and a string, async if you like. The key
  holds the `chartKey`, so give each chart the same one every time. Until `getItem` has answered, the chart loads and
  saves no layout.

A complete app is in [`apps/example`](https://github.com/Tealstreet/tealchart/tree/master/apps/example).

MIT
