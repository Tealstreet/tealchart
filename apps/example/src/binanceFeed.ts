import type { DatafeedBar, IBasicDataFeed } from '@tealstreet/tealchart';

const HISTORY = 'https://data-api.binance.vision/api/v3/klines';
const LIVE = 'wss://data-stream.binance.vision/ws';
const MAX_BARS = 1000;

const INTERVALS: Record<string, string> = {
  '1': '1m',
  '5': '5m',
  '15': '15m',
  '60': '1h',
  '240': '4h',
  '1D': '1d',
};
const RESOLUTIONS = Object.keys(INTERVALS);

const toBar = ([time, open, high, low, close, volume]: unknown[]): DatafeedBar => ({
  time: Number(time),
  open: Number(open),
  high: Number(high),
  low: Number(low),
  close: Number(close),
  volume: Number(volume),
});

/** Binance's public spot candles. They need no key. */
export function createBinanceFeed(): IBasicDataFeed {
  const streams = new Map<string, WebSocket>();

  return {
    onReady: (callback) => queueMicrotask(() => callback({ supported_resolutions: RESOLUTIONS })),
    searchSymbols: (_input, _exchange, _type, onResult) => onResult([]),
    resolveSymbol: (name, onResolve) =>
      queueMicrotask(() =>
        onResolve({
          name,
          ticker: name,
          description: name,
          exchange: 'BINANCE',
          type: 'crypto',
          session: '24x7',
          timezone: 'Etc/UTC',
          minmov: 1,
          pricescale: 100,
          has_intraday: true,
          supported_resolutions: RESOLUTIONS,
        }),
      ),
    async getBars(symbol, resolution, { from, to }, onResult, onError) {
      try {
        const query = new URLSearchParams({
          symbol: symbol.name,
          interval: INTERVALS[resolution],
          startTime: String(from * 1000),
          endTime: String(to * 1000),
          limit: String(MAX_BARS),
        });
        const response = await fetch(`${HISTORY}?${query}`);
        if (!response.ok) throw new Error(`Binance answered ${response.status}`);
        const bars = ((await response.json()) as unknown[][]).map(toBar);
        onResult(bars, { noData: bars.length === 0 });
      } catch (error) {
        onError(error instanceof Error ? error.message : String(error));
      }
    },
    subscribeBars(symbol, resolution, onTick, listenerId) {
      const stream = new WebSocket(`${LIVE}/${symbol.name.toLowerCase()}@kline_${INTERVALS[resolution]}`);
      stream.onmessage = ({ data }) => {
        const { k } = JSON.parse(data);
        onTick(toBar([k.t, k.o, k.h, k.l, k.c, k.v]));
      };
      streams.set(listenerId, stream);
    },
    unsubscribeBars(listenerId) {
      streams.get(listenerId)?.close();
      streams.delete(listenerId);
    },
  };
}
