import type { DatafeedBar, IBasicDataFeed } from '@tealstreet/tealchart';

const HOUR = 3_600_000;
const BAR_COUNT = 1500;

const priceAt = (index: number) =>
  100 + 12 * Math.sin(index / 35) + 4 * Math.sin(index / 7) + 1.5 * Math.cos(index * 1.7);

/** Made-up hourly candles that need no network, for the package check. */
export function createDemoFeed(): IBasicDataFeed {
  const lastTime = Math.floor(Date.now() / HOUR) * HOUR;
  const bars = Array.from({ length: BAR_COUNT }, (_, index): DatafeedBar => {
    const open = priceAt(index);
    const close = priceAt(index + 1);
    return {
      time: lastTime - (BAR_COUNT - 1 - index) * HOUR,
      open,
      high: Math.max(open, close) + 1,
      low: Math.min(open, close) - 1,
      close,
      volume: 500 + 300 * Math.abs(Math.sin(index / 5)),
    };
  });

  return {
    onReady: (callback) => queueMicrotask(() => callback({ supported_resolutions: ['60'] })),
    searchSymbols: (_input, _exchange, _type, onResult) => onResult([]),
    resolveSymbol: (name, onResolve) =>
      queueMicrotask(() =>
        onResolve({
          name,
          ticker: name,
          session: '24x7',
          timezone: 'Etc/UTC',
          minmov: 1,
          pricescale: 100,
          has_intraday: true,
          supported_resolutions: ['60'],
        }),
      ),
    getBars(_symbol, _resolution, { from, to }, onResult) {
      const range = bars.filter(({ time }) => time >= from * 1000 && time < to * 1000);
      queueMicrotask(() => onResult(range, { noData: range.length === 0 }));
    },
    subscribeBars: () => {},
    unsubscribeBars: () => {},
  };
}
