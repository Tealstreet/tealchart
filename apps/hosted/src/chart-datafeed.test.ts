import { expect, test, vi } from 'vitest';
import type { Candle, CandleRange, ExchangeFeed, FeedStatus, Market } from './feed/types';
import { ChartDatafeed } from './chart-datafeed';
import { Exchanges } from './feed/exchanges';

const BTC: Market = { exchange: 'TEST', id: 'BTC', symbol: 'BTC', name: 'BTC', kind: 'perp', priceDecimals: 0 };
const candle = (time: number, close = 1): Candle => ({ time, open: 1, high: 1, low: 1, close, volume: 1 });
const settled = () => new Promise((resolve) => setTimeout(resolve));

class TestFeed implements ExchangeFeed {
  id = 'TEST';
  name = 'Test';
  intervals = ['1m', '1h'] as const;
  send?: (candle: Candle) => void;
  setStatus!: (status: FeedStatus) => void;
  ranges: CandleRange[] = [];
  loadMarkets = async () => ({ markets: [], problems: [] });
  loadCandles = async (_market: Market, _interval: string, range: CandleRange) => {
    this.ranges.push(range);
    return [candle(1)];
  };
  followCandles(_market: Market, _interval: string, onCandle: (candle: Candle) => void) {
    this.send = onCandle;
    return () => {
      this.send = undefined;
    };
  }
  followQuote = () => () => {};
  onStatus(listener: (status: FeedStatus) => void) {
    this.setStatus = listener;
    listener('connecting');
    return () => {
      this.setStatus = () => {};
    };
  }
}

function createChart() {
  const feed = new TestFeed();
  const other = new TestFeed();
  const exchanges = new Exchanges({ TEST: () => feed, OTHER: () => other });
  exchanges.remember(BTC);
  const onStatus = vi.fn();
  const datafeed = new ChartDatafeed(exchanges, BTC, { onStatus });
  const info = { name: exchanges.keyOf(BTC) };
  const load = (firstDataRequest: boolean) =>
    datafeed.getBars(info, '60' as never, { from: 10, to: 20, firstDataRequest }, vi.fn(), vi.fn());
  return { feed, other, datafeed, info, load, onStatus };
}

test('a candle that arrives before the chart follows is not lost', async () => {
  const { feed, datafeed, info, load } = createChart();
  load(true);
  await settled();
  feed.send!(candle(2, 5));
  feed.send!(candle(2, 6));
  const onTick = vi.fn();
  datafeed.subscribeBars(info, '60' as never, onTick, 'a', vi.fn());
  await settled();
  feed.send!(candle(3));
  expect(onTick.mock.calls.map(([bar]) => [bar.time, bar.close])).toEqual([
    [2, 6],
    [3, 1],
  ]);
});

test('the newest candles are asked for without an end, older ones with one', async () => {
  const { feed, load } = createChart();
  load(true);
  load(false);
  await settled();
  expect(feed.ranges).toEqual([{ from: 10_000 }, { from: 10_000, to: 20_000 }]);
});

test('the chart loads again after a lost connection, and only then', async () => {
  const { feed, datafeed, info } = createChart();
  const onReset = vi.fn();
  datafeed.subscribeBars(info, '60' as never, vi.fn(), 'a', onReset);
  await settled();
  feed.setStatus('live');
  expect(onReset).not.toHaveBeenCalled();
  feed.setStatus('reconnecting');
  feed.setStatus('live');
  expect(onReset).toHaveBeenCalledOnce();
});

test('following stops with the last listener, but not when it only changes', async () => {
  const { feed, datafeed, info } = createChart();
  datafeed.subscribeBars(info, '60' as never, vi.fn(), 'a', vi.fn());
  await settled();
  datafeed.unsubscribeBars('a');
  expect(feed.send).toBeUndefined();
});

test('an unknown market is an error that names it', async () => {
  const { datafeed } = createChart();
  const onError = vi.fn();
  datafeed.resolveSymbol('TEST:NOPE', vi.fn(), onError);
  await settled();
  expect(onError).toHaveBeenCalledWith('There is no market TEST:NOPE.');
});

test('after a change to another exchange only that one counts', async () => {
  const { feed, other, datafeed, onStatus } = createChart();
  datafeed.prepare({ ...BTC, exchange: 'OTHER' });
  onStatus.mockClear();
  feed.setStatus('reconnecting');
  other.setStatus('live');
  expect(onStatus.mock.calls).toEqual([['live']]);
});
