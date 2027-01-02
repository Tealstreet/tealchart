import type { ExchangeFeed, FeedConnector } from './types';

/** An exchange whose code is loaded with its first use, so that nobody waits for exchanges that they do not open. */
export function createLazyFeed(
  about: Pick<ExchangeFeed, 'id' | 'name' | 'intervals'>,
  load: () => Promise<FeedConnector>,
): ExchangeFeed {
  let loading: Promise<FeedConnector> | undefined;
  const connector = () => {
    // A failed load, for example without a connection, is tried again.
    loading ??= load().catch(() => {
      loading = undefined;
      throw new Error(`The part of Tealchart for ${about.name} did not load.`);
    });
    return loading;
  };
  /** Starts something now or as soon as the code is there, unless it was stopped by then. */
  const start = (begin: (connector: FeedConnector) => () => void): (() => void) => {
    let stop: (() => void) | undefined;
    let isStopped = false;
    connector().then(
      (loaded) => {
        if (!isStopped) stop = begin(loaded);
      },
      () => {},
    );
    return () => {
      isStopped = true;
      stop?.();
    };
  };
  return {
    ...about,
    loadMarkets: async (signal) => (await connector()).loadMarkets(signal),
    loadCandles: async (...question) => (await connector()).loadCandles(...question),
    followCandles: (...question) => start((loaded) => loaded.followCandles(...question)),
    followQuote: (...question) => start((loaded) => loaded.followQuote(...question)),
    onStatus(listener, of) {
      listener('connecting');
      return start((loaded) => loaded.onStatus(listener, of));
    },
  };
}
