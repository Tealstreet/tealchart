import type { DatafeedBar, IBasicDataFeed, LibrarySymbolInfo, PeriodParams, ResolutionString } from '../types';

import { describe, expect, it, vi } from 'vitest';

import {
  createCustomTimeframeOption,
  findNativeResolution,
  MAX_HELD_BUCKETS,
  MAX_RESAMPLED_BASE_BARS,
  parseResolution,
  resampleBars,
  resampleBucketStart,
  ResolutionResampler,
  resolveBaseResolutions,
  resolveOfferedResolutions,
  resolveResampleBase,
} from './ResolutionResampler';

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const BYBIT = ['1S', '5S', '15S', '30S', '1', '3', '5', '15', '30', '60', '120', '240', '360', '720', '1D', '1W', '1M'];

const bar = (time: number, open: number, high: number, low: number, close: number, volume = 1): DatafeedBar => ({
  time,
  open,
  high,
  low,
  close,
  volume,
});
const utc = (year: number, month: number, day: number, hour = 0) => Date.UTC(year, month - 1, day, hour);

describe('parseResolution', () => {
  it.each(['60', '30S', '1D', 'D', '2W', '3M', '1440', '365D'])('accepts %s', (value) => {
    expect(parseResolution(value)).not.toBeNull();
  });

  // Review of #1661 (F8): 1000000000D asked the venue for 301,000,000,000 daily bars.
  it.each(['0', '60S', '1441', '366D', '53W', '13M', '1000000000D', '9007199254740993'])('refuses %s', (value) => {
    expect(parseResolution(value)).toBeNull();
  });
});

describe('resolveResampleBase', () => {
  it.each([
    ['3D', BYBIT, '1D'],
    ['480', BYBIT, '240'],
    ['45', BYBIT, '15'],
    ['10S', BYBIT, '5S'],
    ['2W', BYBIT, '1W'],
    ['3M', BYBIT, '1M'],
  ])('builds %s from the largest native divisor', (resolution, native, base) => {
    expect(resolveResampleBase(resolution, native)).toBe(base);
  });

  it.each([
    ['60', BYBIT],
    ['D', BYBIT],
    ['1D', ['1', '60']],
    ['7', ['5', '15']],
    ['3D', null],
    ['3D', []],
  ])('leaves %s alone (native, no list, or no divisor)', (resolution, native) => {
    expect(resolveResampleBase(resolution, native)).toBeNull();
  });
});

it('offers the standard timeframes a venue lacks when they can be built', () => {
  const offered = resolveOfferedResolutions(BYBIT as ResolutionString[]);
  expect(offered).toEqual(expect.arrayContaining(['3D', '480']));
  expect(offered?.slice(0, BYBIT.length)).toEqual(BYBIT);
  expect(resolveOfferedResolutions(null)).toBeNull();
});

it.each([
  ['45', '45 minutes', '45m', 'minutes'],
  ['180', '3 hours', '3h', 'hours'],
  ['10S', '10 seconds', '10s', 'seconds'],
  ['2D', '2 days', '2D', 'days'],
  ['2W', '2 weeks', '2W', 'days'],
  ['1M', '1 month', '1M', 'days'],
])('describes custom resolution %s', (value, label, shortLabel, group) => {
  expect(createCustomTimeframeOption(value as ResolutionString)).toEqual({ value, label, shortLabel, group });
});

it.each([
  ['1D', ['1', 'D'], 'D'],
  ['D', ['D', '1D'], 'D'],
  ['1', ['01'], '01'],
  ['1M', ['1', '1W'], null],
  ['nonsense', ['1'], null],
])('finds %s in %j as %s', (resolution, natives, expected) => {
  expect(findNativeResolution(resolution, natives)).toBe(expected);
});

it('reduces a native list to the resolutions the rest are multiples of', () => {
  expect(resolveBaseResolutions(['1M', '60', '3', '1D', '5', '1', 'D', '3D', '1W', '5S', 'nonsense'])).toEqual([
    '5S',
    '1',
    '1D',
    '1W',
    '1M',
  ]);
  expect(resolveBaseResolutions(['3', '5', '15'])).toEqual(['3', '5']);
  expect(resolveBaseResolutions([])).toEqual([]);
  expect(resolveBaseResolutions(null)).toEqual([]);
});

// Review of #1661 (F1): epoch-anchored 3D put 2025-08-20 in a bucket opening 08-19;
// TradingView restarts multi-day, -week and -month counts each calendar year.
describe('resampleBucketStart', () => {
  const start = (time: number, resolution: string) => resampleBucketStart(time, parseResolution(resolution)!);

  it('opens 3D bars on Jan 1 and every third day after, restarting each year', () => {
    expect(start(utc(2025, 8, 20, 13), '3D')).toBe(utc(2025, 8, 20));
    expect(start(utc(2025, 8, 21, 13), '3D')).toBe(utc(2025, 8, 20));
    expect(start(utc(2025, 12, 31, 13), '3D')).toBe(utc(2025, 12, 30));
    expect(start(utc(2026, 1, 2, 13), '3D')).toBe(utc(2026, 1, 1));
  });

  // Re-review of #1661 (F9): TradingView counts multi-week bars from "the first day of the
  // first full week of the year"; the days before it belong to the previous year's last bar.
  it('opens multi-week bars on Mondays, counted from the first full week of the year', () => {
    const wednesday = utc(2026, 12, 16, 13);
    expect(new Date(start(wednesday, '1W')).getUTCDay()).toBe(1);
    // 2026's first full week opens Monday Jan 5, so Dec 22, 2025 - Jan 4, 2026 is one 2W bar.
    expect(start(utc(2025, 12, 23), '2W')).toBe(utc(2025, 12, 22));
    expect(start(utc(2026, 1, 1), '2W')).toBe(utc(2025, 12, 22));
    expect(start(utc(2026, 1, 4, 23), '2W')).toBe(utc(2025, 12, 22));
    expect(start(utc(2026, 1, 5), '2W')).toBe(utc(2026, 1, 5));
    expect(start(utc(2026, 1, 18), '2W')).toBe(utc(2026, 1, 5));
    expect(start(utc(2026, 1, 19), '2W')).toBe(utc(2026, 1, 19));
  });

  it.each(['2W', '3W', '4W', '3D', '5D', '3M', '5M'])('is idempotent for %s over 1971-2100', (resolution) => {
    const parsed = parseResolution(resolution)!;
    const failures: string[] = [];
    for (let day = utc(1971, 1, 1); day < utc(2101, 1, 1); day += DAY) {
      const bucket = resampleBucketStart(day + 13 * HOUR, parsed);
      if (resampleBucketStart(bucket, parsed) !== bucket || bucket > day + 13 * HOUR) {
        failures.push(new Date(day).toISOString().slice(0, 10));
      }
    }
    expect(failures).toEqual([]);
  });

  it('groups months from January each year', () => {
    expect(start(utc(2026, 5, 15), '3M')).toBe(utc(2026, 4, 1));
    expect(start(utc(2026, 12, 15), '5M')).toBe(utc(2026, 11, 1));
    expect(start(utc(2027, 2, 15), '5M')).toBe(utc(2027, 1, 1));
  });

  it('keys intraday buckets on epoch multiples, as normalizeDatafeedBars does', () => {
    const time = utc(2026, 12, 18, 10) + 52 * 60_000;
    expect(start(time, '45') % (45 * 60_000)).toBe(0);
  });
});

it('aggregates OHLCV into buckets', () => {
  const day = utc(2026, 1, 1);
  const bars = [bar(day, 10, 12, 9, 11, 2), bar(day + DAY, 11, 15, 10, 14, 3), bar(day + 3 * DAY, 14, 16, 13, 15, 4)];
  expect(resampleBars(bars, parseResolution('3D')!)).toEqual([
    bar(day, 10, 15, 9, 14, 5),
    bar(day + 3 * DAY, 14, 16, 13, 15, 4),
  ]);
});

describe('ResolutionResampler', () => {
  const symbolInfo = { name: 'BTCUSDT', ticker: 'BTCUSDT', full_name: 'BYBIT:BTCUSDT' } as LibrarySymbolInfo;
  const fourHours = utc(2026, 12, 18, 8);

  function setup(native: string[] = BYBIT) {
    const getBars = vi.fn();
    const subscribeBars = vi.fn();
    const unsubscribeBars = vi.fn();
    const datafeed = { getBars, subscribeBars, unsubscribeBars } as unknown as IBasicDataFeed;
    return { getBars, subscribeBars, unsubscribeBars, resampler: new ResolutionResampler(datafeed, () => native) };
  }

  function history(
    resampler: ResolutionResampler,
    getBars: ReturnType<typeof vi.fn>,
    resolution: string,
    bars: DatafeedBar[],
  ) {
    const onResult = vi.fn();
    resampler.getBars(
      symbolInfo,
      resolution as ResolutionString,
      { from: 0, to: fourHours / 1000 + 86_400 },
      onResult,
      vi.fn(),
    );
    getBars.mock.calls.at(-1)![3](bars, {});
    return onResult.mock.calls[0]![0] as DatafeedBar[];
  }

  it('passes native resolutions straight through', () => {
    const { getBars, subscribeBars, resampler } = setup();
    const params: PeriodParams = { from: 1, to: 2, countBack: 300 };
    const onResult = vi.fn();
    const onError = vi.fn();
    resampler.getBars(symbolInfo, '60' as ResolutionString, params, onResult, onError);
    expect(getBars).toHaveBeenCalledWith(symbolInfo, '60', params, onResult, onError);
    const onTick = vi.fn();
    const onReset = vi.fn();
    resampler.subscribeBars(symbolInfo, '60' as ResolutionString, onTick, 'guid', onReset);
    expect(subscribeBars).toHaveBeenCalledWith(symbolInfo, '60', onTick, 'guid', onReset);
  });

  it('reads a 3D history from 1D bars, starting on a bucket boundary', () => {
    const { getBars, resampler } = setup();
    const bucket = utc(2026, 1, 1);
    const onResult = vi.fn();
    resampler.getBars(
      symbolInfo,
      '3D' as ResolutionString,
      { from: (bucket + DAY) / 1000, to: (bucket + 9 * DAY) / 1000, countBack: 2 },
      onResult,
      vi.fn(),
    );
    const [, resolution, params, baseResult] = getBars.mock.calls[0]!;
    expect(resolution).toBe('1D');
    expect(params).toMatchObject({ from: bucket / 1000, countBack: 9 });
    baseResult([bar(bucket, 1, 2, 1, 2), bar(bucket + DAY, 2, 5, 2, 4), bar(bucket + 3 * DAY, 4, 4, 3, 3)], {});
    expect(onResult).toHaveBeenCalledWith([bar(bucket, 1, 5, 1, 4, 2), bar(bucket + 3 * DAY, 4, 4, 3, 3)], {});
  });

  it('bounds the native history a request may ask for', () => {
    const { getBars, resampler } = setup(['1']);
    resampler.getBars(symbolInfo, '1440' as ResolutionString, { from: 0, to: 1, countBack: 300 }, vi.fn(), vi.fn());
    expect(getBars.mock.calls[0]![2].countBack).toBe(MAX_RESAMPLED_BASE_BARS);
  });

  // F2: a duplicate revision doubled the volume, and epoch-second bars all fell in one bucket.
  it('normalizes and deduplicates native bars before aggregating them', () => {
    const { getBars, resampler } = setup(['1', '60']);
    const seconds = (time: number) => time / 1000;
    const bars = history(resampler, getBars, '240', [
      bar(seconds(fourHours), 10, 12, 9, 11, 1),
      bar(seconds(fourHours + HOUR), 11, 13, 10, 12, 50),
      bar(seconds(fourHours + HOUR), 11, 13, 10, 12, 2),
      bar(seconds(fourHours + 4 * HOUR), 12, 14, 11, 13, 3),
    ]);
    expect(bars).toEqual([bar(fourHours, 10, 13, 9, 12, 3), bar(fourHours + 4 * HOUR, 12, 14, 11, 13, 3)]);
  });

  // F3: a capped response starting at 01:00 made a 00:00-04:00 candle missing its first hour.
  it('drops a leading bucket the response only partly covers, so paging fetches it whole', () => {
    const { getBars, resampler } = setup(['1', '60']);
    const bars = history(resampler, getBars, '240', [
      bar(fourHours + HOUR, 1, 2, 1, 2),
      bar(fourHours + 4 * HOUR, 2, 3, 2, 3),
      bar(fourHours + 5 * HOUR, 3, 4, 3, 4),
    ]);
    expect(bars.map((b) => b.time)).toEqual([fourHours + 4 * HOUR]);
  });

  it('keeps a lone partial bucket: a new listing has nothing earlier to page', () => {
    const { getBars, resampler } = setup(['1', '60']);
    const bars = history(resampler, getBars, '240', [bar(fourHours + HOUR, 1, 2, 1, 2)]);
    expect(bars.map((b) => b.time)).toEqual([fourHours]);
  });

  it('continues the newest history bucket with live base bars, then rolls over', () => {
    const { getBars, subscribeBars, resampler } = setup(['1', '60']);
    history(resampler, getBars, '240', [bar(fourHours, 10, 12, 9, 11, 1), bar(fourHours + HOUR, 11, 13, 10, 12, 1)]);

    const onTick = vi.fn();
    resampler.subscribeBars(symbolInfo, '240' as ResolutionString, onTick, 'guid', vi.fn());
    const [, baseResolution, baseTick, guid] = subscribeBars.mock.calls[0]!;
    expect([baseResolution, guid]).toEqual(['60', 'guid']);

    baseTick(bar(fourHours + HOUR, 11, 14, 10, 13, 2));
    expect(onTick).toHaveBeenLastCalledWith(bar(fourHours, 10, 14, 9, 13, 3));
    baseTick(bar(fourHours + 2 * HOUR, 13, 13, 8, 9, 1));
    expect(onTick).toHaveBeenLastCalledWith(bar(fourHours, 10, 14, 8, 9, 4));
    baseTick(bar(fourHours + 4 * HOUR, 9, 10, 9, 10, 1));
    expect(onTick).toHaveBeenLastCalledWith(bar(fourHours + 4 * HOUR, 9, 10, 9, 10, 1));
  });

  // F4: a resubscribe (a failed reset) restarted from the history seed and lost the live bars.
  it('resumes the live bucket on a resubscribe instead of the history it started from', () => {
    const { getBars, subscribeBars, resampler } = setup(['1', '60']);
    history(resampler, getBars, '240', [bar(fourHours, 10, 12, 9, 11, 1)]);
    resampler.subscribeBars(symbolInfo, '240' as ResolutionString, vi.fn(), 'first', vi.fn());
    subscribeBars.mock.calls[0]![2](bar(fourHours + HOUR, 11, 13, 10, 12, 2));
    subscribeBars.mock.calls[0]![2](bar(fourHours + 2 * HOUR, 12, 14, 11, 13, 3));

    const onTick = vi.fn();
    resampler.subscribeBars(symbolInfo, '240' as ResolutionString, onTick, 'second', vi.fn());
    subscribeBars.mock.calls[1]![2](bar(fourHours + 2 * HOUR, 12, 15, 11, 14, 4));
    expect(onTick).toHaveBeenLastCalledWith(bar(fourHours, 10, 15, 9, 14, 7));
  });

  it('asks for a reload once when a base bar inside the bucket was missed', () => {
    const { getBars, subscribeBars, resampler } = setup(['1', '60']);
    history(resampler, getBars, '240', [bar(fourHours, 10, 12, 9, 11, 1)]);
    const onReset = vi.fn();
    resampler.subscribeBars(symbolInfo, '240' as ResolutionString, vi.fn(), 'guid', onReset);
    const baseTick = subscribeBars.mock.calls[0]![2];
    baseTick(bar(fourHours + 2 * HOUR, 11, 13, 10, 12, 1));
    baseTick(bar(fourHours + 3 * HOUR, 12, 13, 11, 12, 1));
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it('never resumes another market’s bucket', () => {
    const { getBars, subscribeBars, resampler } = setup(['1', '60']);
    history(resampler, getBars, '240', [bar(fourHours, 10, 12, 9, 11, 1)]);
    const eth = { ...symbolInfo, full_name: 'BYBIT:ETHUSDT' } as LibrarySymbolInfo;
    const onTick = vi.fn();
    resampler.subscribeBars(eth, '240' as ResolutionString, onTick, 'eth', vi.fn());
    subscribeBars.mock.calls[0]![2](bar(fourHours + HOUR, 1, 2, 1, 2, 1));
    expect(onTick).toHaveBeenLastCalledWith(bar(fourHours, 1, 2, 1, 2, 1));
  });

  // F10: a base bar missed at a bucket rollover opened the new bucket at the wrong price.
  it('asks for a reload when a base bar is missed across a rollover', () => {
    const { getBars, subscribeBars, resampler } = setup(['1', '60']);
    history(resampler, getBars, '240', [
      bar(fourHours, 10, 12, 9, 11, 1),
      bar(fourHours + 3 * HOUR, 11, 12, 10, 11, 1),
    ]);
    const onReset = vi.fn();
    resampler.subscribeBars(symbolInfo, '240' as ResolutionString, vi.fn(), 'guid', onReset);
    subscribeBars.mock.calls[0]![2](bar(fourHours + 5 * HOUR, 12, 13, 11, 12, 1));
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  // F12: a 1M base is not 30 days long; January -> February is no gap.
  it('does not read consecutive months as a gap', () => {
    const { getBars, subscribeBars, resampler } = setup(['1D', '1M']);
    history(resampler, getBars, '3M', [bar(utc(2026, 1, 1), 1, 2, 1, 2)]);
    const onReset = vi.fn();
    resampler.subscribeBars(symbolInfo, '3M' as ResolutionString, vi.fn(), 'guid', onReset);
    subscribeBars.mock.calls[0]![2](bar(utc(2026, 2, 1), 2, 3, 2, 3));
    subscribeBars.mock.calls[0]![2](bar(utc(2026, 3, 1), 3, 4, 3, 4));
    expect(onReset).not.toHaveBeenCalled();
  });

  it('asks for one reload per subscription however many bars it misses', () => {
    const { getBars, subscribeBars, resampler } = setup(['1', '60']);
    history(resampler, getBars, '240', [bar(fourHours, 10, 12, 9, 11, 1)]);
    const onReset = vi.fn();
    resampler.subscribeBars(symbolInfo, '240' as ResolutionString, vi.fn(), 'guid', onReset);
    subscribeBars.mock.calls[0]![2](bar(fourHours + 2 * HOUR, 11, 13, 10, 12, 1));
    subscribeBars.mock.calls[0]![2](bar(fourHours + 6 * HOUR, 12, 13, 11, 12, 1));
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  // F11: DefaultDatafeed pages by from/to and ignores countBack, so the cap must bound the range.
  it('bounds the native history range, not only countBack, aligned forward', () => {
    const { getBars, resampler } = setup(['1']);
    const to = utc(2026, 12, 18, 13) / 1000;
    resampler.getBars(
      symbolInfo,
      '1440' as ResolutionString,
      { from: to - 300 * 86_400, to, countBack: 300 },
      vi.fn(),
      vi.fn(),
    );
    const params = getBars.mock.calls[0]![2] as PeriodParams;
    expect(params.to - params.from).toBeLessThanOrEqual(MAX_RESAMPLED_BASE_BARS * 60);
    expect((params.from * 1000) % DAY).toBe(0);
  });

  it('keeps a complete first bucket whose native bars are stamped at the venue midnight', () => {
    const { getBars, resampler } = setup(['1D']);
    const okxMidnight = (day: number) => day - 8 * HOUR;
    const bars = history(resampler, getBars, '3D', [
      bar(okxMidnight(utc(2026, 1, 2)), 1, 2, 1, 2, 1),
      bar(okxMidnight(utc(2026, 1, 3)), 2, 5, 2, 3, 2),
      bar(okxMidnight(utc(2026, 1, 4)), 3, 4, 0.5, 4, 3),
      bar(okxMidnight(utc(2026, 1, 5)), 4, 6, 4, 5, 4),
    ]);
    expect(bars).toEqual([bar(utc(2026, 1, 1), 1, 5, 0.5, 4, 6), bar(utc(2026, 1, 4), 4, 6, 4, 5, 4)]);
  });

  it('normalizes live base bars before bucketing them', () => {
    const { getBars, subscribeBars, resampler } = setup(['1', '60']);
    history(resampler, getBars, '240', [bar(fourHours, 10, 12, 9, 11, 1)]);
    const onTick = vi.fn();
    resampler.subscribeBars(symbolInfo, '240' as ResolutionString, onTick, 'guid', vi.fn());
    subscribeBars.mock.calls[0]![2](bar((fourHours + HOUR) / 1000, 11, 13, 10, 12, 2));
    expect(onTick).toHaveBeenLastCalledWith(bar(fourHours, 10, 13, 9, 12, 3));
  });

  it('ignores a live base bar older than the one in progress', () => {
    const { getBars, subscribeBars, resampler } = setup(['1', '60']);
    history(resampler, getBars, '240', [bar(fourHours, 10, 12, 9, 11, 1)]);
    const onTick = vi.fn();
    resampler.subscribeBars(symbolInfo, '240' as ResolutionString, onTick, 'guid', vi.fn());
    subscribeBars.mock.calls[0]![2](bar(fourHours + 4 * HOUR, 11, 13, 10, 12, 1));
    subscribeBars.mock.calls[0]![2](bar(fourHours + 3 * HOUR, 50, 60, 40, 55, 1));
    subscribeBars.mock.calls[0]![2](bar(fourHours + 4 * HOUR, 11, 13, 10, 12, 1));
    expect(onTick).toHaveBeenCalledTimes(2);
  });

  it('ignores an older live base bar inside the same bucket', () => {
    const { getBars, subscribeBars, resampler } = setup(['1', '60']);
    history(resampler, getBars, '240', [bar(fourHours, 10, 12, 9, 11, 1)]);
    const onTick = vi.fn();
    resampler.subscribeBars(symbolInfo, '240' as ResolutionString, onTick, 'guid', vi.fn());
    subscribeBars.mock.calls[0]![2](bar(fourHours + HOUR, 11, 13, 10, 12, 1));
    subscribeBars.mock.calls[0]![2](bar(fourHours, 50, 60, 40, 55, 1));
    expect(onTick).toHaveBeenCalledTimes(1);
  });

  it('keeps the live bucket when an older history page lands', () => {
    const { getBars, subscribeBars, resampler } = setup(['1', '60']);
    history(resampler, getBars, '240', [bar(fourHours, 10, 12, 9, 11, 1)]);
    const onTick = vi.fn();
    resampler.subscribeBars(symbolInfo, '240' as ResolutionString, onTick, 'first', vi.fn());
    subscribeBars.mock.calls[0]![2](bar(fourHours + HOUR, 11, 13, 10, 12, 2));
    history(resampler, getBars, '240', [bar(fourHours - 4 * HOUR, 1, 2, 1, 2, 9)]);
    resampler.subscribeBars(symbolInfo, '240' as ResolutionString, onTick, 'second', vi.fn());
    subscribeBars.mock.calls[1]![2](bar(fourHours + HOUR, 11, 14, 10, 13, 3));
    expect(onTick).toHaveBeenLastCalledWith(bar(fourHours, 10, 14, 9, 13, 4));
  });

  it('forgets a market once another is subscribed', () => {
    const { getBars, subscribeBars, resampler } = setup(['1', '60']);
    history(resampler, getBars, '240', [bar(fourHours, 10, 12, 9, 11, 1)]);
    resampler.subscribeBars(symbolInfo, '240' as ResolutionString, vi.fn(), 'btc', vi.fn());
    const eth = { ...symbolInfo, full_name: 'BYBIT:ETHUSDT' } as LibrarySymbolInfo;
    resampler.subscribeBars(eth, '240' as ResolutionString, vi.fn(), 'eth', vi.fn());
    const onTick = vi.fn();
    resampler.subscribeBars(symbolInfo, '240' as ResolutionString, onTick, 'btc-again', vi.fn());
    subscribeBars.mock.calls[2]![2](bar(fourHours + HOUR, 11, 13, 10, 12, 2));
    expect(onTick).toHaveBeenLastCalledWith(bar(fourHours, 11, 13, 10, 12, 2));
  });

  // Re-review r3 of #1661 (F13): a capped window with no bars ended paging, though the
  // requested range held a candle further back.
  it('walks back through empty capped windows before reporting no history', () => {
    const { getBars, resampler } = setup(['1']);
    const to = utc(2026, 12, 18) / 1000;
    const onResult = vi.fn();
    resampler.getBars(
      symbolInfo,
      '1440' as ResolutionString,
      { from: to - 30 * 86_400, to, countBack: 30 },
      onResult,
      vi.fn(),
    );
    getBars.mock.calls[0]![3]([], { noData: true });
    expect(onResult).not.toHaveBeenCalled();
    const second = getBars.mock.calls[1]![2] as PeriodParams;
    expect(second.to).toBe((getBars.mock.calls[0]![2] as PeriodParams).from);
    const fiveDaysBack = utc(2026, 12, 13);
    getBars.mock.calls[1]![3]([bar(fiveDaysBack, 1, 2, 1, 2)], {});
    expect(onResult).toHaveBeenCalledWith([bar(fiveDaysBack, 1, 2, 1, 2)], {});
  });

  it('reports no history once the whole requested range came back empty', () => {
    const { getBars, resampler } = setup(['1']);
    const to = utc(2026, 12, 18) / 1000;
    const onResult = vi.fn();
    resampler.getBars(
      symbolInfo,
      '1440' as ResolutionString,
      { from: to - 10 * 86_400, to, countBack: 10 },
      onResult,
      vi.fn(),
    );
    for (let call = 0; call < 10 && onResult.mock.calls.length === 0; call++) {
      getBars.mock.calls[call]![3]([], { noData: true });
    }
    expect(onResult).toHaveBeenCalledWith([], { noData: true });
    expect(getBars.mock.calls.at(-1)![2].from).toBe(to - 10 * 86_400);
  });

  // F14: a superseded response landing late replaced newer state for the same bucket.
  it("keeps the newer request's bucket when an overlapping older one completes last", () => {
    const { getBars, subscribeBars, resampler } = setup(['1', '60']);
    const params = { from: 0, to: fourHours / 1000 + 86_400 };
    resampler.getBars(symbolInfo, '240' as ResolutionString, params, vi.fn(), vi.fn());
    resampler.getBars(symbolInfo, '240' as ResolutionString, params, vi.fn(), vi.fn());
    getBars.mock.calls[1]![3]([bar(fourHours, 10, 12, 9, 11, 40), bar(fourHours + HOUR, 11, 13, 10, 12, 20)], {});
    getBars.mock.calls[0]![3]([bar(fourHours, 10, 12, 9, 11, 25), bar(fourHours + HOUR, 11, 13, 10, 12, 20)], {});
    const onTick = vi.fn();
    resampler.subscribeBars(symbolInfo, '240' as ResolutionString, onTick, 'guid', vi.fn());
    subscribeBars.mock.calls[0]![2](bar(fourHours + HOUR, 11, 13, 10, 12, 21));
    expect(onTick).toHaveBeenLastCalledWith(bar(fourHours, 10, 13, 9, 12, 61));
  });

  // Re-review r4 of #1661: the reload a missed bar asks for often lags the feed by a
  // bar, and a freshness rule dropped it, keeping the broken candle until rollover.
  it('repairs the live bucket from a newer reload that lags the feed by a bar', () => {
    const { getBars, subscribeBars, resampler } = setup(['1', '60']);
    history(resampler, getBars, '240', [bar(fourHours, 10, 12, 9, 11, 1)]);
    const onTick = vi.fn();
    resampler.subscribeBars(symbolInfo, '240' as ResolutionString, onTick, 'first', vi.fn());
    subscribeBars.mock.calls[0]![2](bar(fourHours + 2 * HOUR, 11, 13, 10, 12, 2));
    history(resampler, getBars, '240', [bar(fourHours, 10, 12, 9, 11, 1), bar(fourHours + HOUR, 11, 20, 10, 11, 5)]);
    resampler.subscribeBars(symbolInfo, '240' as ResolutionString, onTick, 'second', vi.fn());
    subscribeBars.mock.calls[1]![2](bar(fourHours + 2 * HOUR, 11, 14, 10, 13, 3));
    expect(onTick).toHaveBeenLastCalledWith(bar(fourHours, 10, 20, 9, 13, 9));
  });

  it('keeps the live bar a lagging reload has not caught up with', () => {
    const { getBars, subscribeBars, resampler } = setup(['1', '60']);
    history(resampler, getBars, '240', [bar(fourHours, 10, 12, 9, 11, 1)]);
    resampler.subscribeBars(symbolInfo, '240' as ResolutionString, vi.fn(), 'first', vi.fn());
    subscribeBars.mock.calls[0]![2](bar(fourHours + 2 * HOUR, 11, 13, 10, 12, 2));
    history(resampler, getBars, '240', [bar(fourHours, 10, 12, 9, 11, 1), bar(fourHours + HOUR, 11, 20, 10, 11, 5)]);
    const onTick = vi.fn();
    const onReset = vi.fn();
    resampler.subscribeBars(symbolInfo, '240' as ResolutionString, onTick, 'second', onReset);
    subscribeBars.mock.calls[1]![2](bar(fourHours + 3 * HOUR, 12, 13, 11, 12, 3));
    expect(onTick).toHaveBeenLastCalledWith(bar(fourHours, 10, 20, 9, 12, 11));
    expect(onReset).not.toHaveBeenCalled();
  });

  // Re-review r5 of #1661: folding a reload two bars behind the feed into the closed part
  // dropped the bar between them for good (vol 11 / high 13 for 15 / 90).
  it('keeps every live bar a reload several bars behind has not caught up with', () => {
    const { getBars, subscribeBars, resampler } = setup(['1', '60']);
    history(resampler, getBars, '240', [bar(fourHours, 10, 12, 9, 11, 1)]);
    resampler.subscribeBars(symbolInfo, '240' as ResolutionString, vi.fn(), 'first', vi.fn());
    const firstTick = subscribeBars.mock.calls[0]![2];
    firstTick(bar(fourHours + HOUR, 11, 12, 10, 11, 2));
    firstTick(bar(fourHours + 2 * HOUR, 11, 90, 10, 12, 4));
    firstTick(bar(fourHours + 3 * HOUR, 12, 13, 11, 13, 8));
    history(resampler, getBars, '240', [bar(fourHours, 10, 12, 9, 11, 1), bar(fourHours + HOUR, 11, 12, 10, 11, 2)]);
    const onTick = vi.fn();
    resampler.subscribeBars(symbolInfo, '240' as ResolutionString, onTick, 'second', vi.fn());
    subscribeBars.mock.calls[1]![2](bar(fourHours + 3 * HOUR, 12, 13, 11, 13, 8));
    expect(onTick).toHaveBeenLastCalledWith(bar(fourHours, 10, 90, 9, 13, 15));
  });

  it('hands the reload caller the candle with the live bars it has not caught up with', () => {
    const { getBars, subscribeBars, resampler } = setup(['1', '60']);
    history(resampler, getBars, '240', [bar(fourHours, 10, 12, 9, 11, 1)]);
    resampler.subscribeBars(symbolInfo, '240' as ResolutionString, vi.fn(), 'first', vi.fn());
    subscribeBars.mock.calls[0]![2](bar(fourHours + 3 * HOUR, 12, 13, 11, 13, 8));
    const reload = history(resampler, getBars, '240', [
      bar(fourHours, 10, 12, 9, 11, 1),
      bar(fourHours + HOUR, 11, 12, 10, 11, 2),
      bar(fourHours + 2 * HOUR, 11, 12, 10, 12, 4),
    ]);
    expect(reload.at(-1)).toEqual(bar(fourHours, 10, 13, 9, 13, 15));
  });

  it('reconciles a reset reload for the previous 2m candle after the live feed rolls over', () => {
    const { getBars, subscribeBars, resampler } = setup(['1']);
    const minute = 60_000;
    history(resampler, getBars, '2', [bar(fourHours - minute, 8, 9, 7, 8)]);
    const onResult = vi.fn();
    const onTick = vi.fn();
    const onReset = vi.fn(() => {
      resampler.getBars(
        symbolInfo,
        '2',
        { from: (fourHours - 2 * minute) / 1000, to: (fourHours + minute) / 1000 },
        onResult,
        vi.fn(),
      );
    });
    resampler.subscribeBars(symbolInfo, '2', onTick, 'guid', onReset);
    const tick = subscribeBars.mock.calls[0]![2];

    tick(bar(fourHours + minute, 11, 15, 10, 13, 8));
    expect(onReset).toHaveBeenCalledTimes(1);
    const reload = getBars.mock.calls[1]![3];
    tick(bar(fourHours + 2 * minute, 13, 14, 12, 13, 16));
    reload([bar(fourHours, 10, 12, 9, 11, 4)], {});

    expect(onResult).toHaveBeenCalledWith([bar(fourHours, 10, 15, 9, 13, 12)], {});
    tick(bar(fourHours + 3 * minute, 13, 16, 12, 15, 32));
    expect(onTick).toHaveBeenLastCalledWith(bar(fourHours + 2 * minute, 13, 16, 12, 15, 48));
  });

  it.each([2, MAX_HELD_BUCKETS - 1])('reconciles a reset reload that lands %i rollovers late', (rollovers) => {
    const { getBars, subscribeBars, resampler } = setup(['1']);
    const minute = 60_000;
    history(resampler, getBars, '2', [bar(fourHours - minute, 8, 9, 7, 8)]);
    const onResult = vi.fn();
    const onTick = vi.fn();
    const range = { from: (fourHours - 2 * minute) / 1000, to: (fourHours + minute) / 1000 };
    resampler.subscribeBars(symbolInfo, '2', onTick, 'guid', () =>
      resampler.getBars(symbolInfo, '2', range, onResult, vi.fn()),
    );
    const tick = subscribeBars.mock.calls[0]![2];
    tick(bar(fourHours + minute, 11, 15, 10, 13, 8));
    const reload = getBars.mock.calls[1]![3];
    for (let index = 1; index <= rollovers; index++) tick(bar(fourHours + 2 * index * minute, 13, 14, 12, 13, 16));
    reload([bar(fourHours, 10, 12, 9, 11, 4)], {});

    expect(onResult).toHaveBeenCalledWith([bar(fourHours, 10, 15, 9, 13, 12)], {});
    // The live bucket is untouched by the older one's repair.
    const liveOpen = fourHours + 2 * rollovers * minute;
    tick(bar(liveOpen + minute, 13, 16, 12, 15, 32));
    expect(onTick).toHaveBeenLastCalledWith(bar(liveOpen, 13, 16, 12, 15, 48));
  });

  it('takes a reload that finds no bars without losing the live bucket', () => {
    const { getBars, subscribeBars, resampler } = setup(['1', '60']);
    history(resampler, getBars, '240', [bar(fourHours, 10, 12, 9, 11, 1)]);
    resampler.subscribeBars(symbolInfo, '240' as ResolutionString, vi.fn(), 'first', vi.fn());
    subscribeBars.mock.calls[0]![2](bar(fourHours + HOUR, 11, 13, 10, 12, 2));
    const onResult = vi.fn();
    resampler.getBars(
      symbolInfo,
      '240' as ResolutionString,
      { from: fourHours / 1000, to: fourHours / 1000 + 3600 },
      onResult,
      vi.fn(),
    );
    getBars.mock.calls.at(-1)![3]([], { noData: true });
    expect(onResult).toHaveBeenCalledWith([], { noData: true });
    const onTick = vi.fn();
    resampler.subscribeBars(symbolInfo, '240' as ResolutionString, onTick, 'second', vi.fn());
    subscribeBars.mock.calls[1]![2](bar(fourHours + HOUR, 11, 14, 10, 13, 3));
    expect(onTick).toHaveBeenLastCalledWith(bar(fourHours, 10, 14, 9, 13, 4));
  });

  // Review r6 of #1661: pins that the reload's copy of a bar replaces the live one...
  it("takes the reload's copy of a bar the feed also delivered", () => {
    const { getBars, subscribeBars, resampler } = setup(['1', '60']);
    history(resampler, getBars, '240', [bar(fourHours, 10, 11, 9, 10, 1)]);
    resampler.subscribeBars(symbolInfo, '240' as ResolutionString, vi.fn(), 'first', vi.fn());
    subscribeBars.mock.calls[0]![2](bar(fourHours + HOUR, 10, 12, 10, 11, 2));
    subscribeBars.mock.calls[0]![2](bar(fourHours + 3 * HOUR, 12, 13, 11, 13, 8));
    const reload = history(resampler, getBars, '240', [
      bar(fourHours, 10, 11, 9, 10, 1),
      bar(fourHours + HOUR, 10, 20, 10, 11, 5),
      bar(fourHours + 2 * HOUR, 11, 12, 10, 12, 4),
    ]);
    expect(reload.at(-1)).toEqual(bar(fourHours, 10, 20, 9, 13, 18));
  });

  // ...unless the live copy has more volume: a base bar's volume only grows.
  it('keeps the live copy of a bar a stale reload has less of', () => {
    const { getBars, subscribeBars, resampler } = setup(['1', '60']);
    history(resampler, getBars, '240', [bar(fourHours, 10, 11, 9, 10, 1)]);
    resampler.subscribeBars(symbolInfo, '240' as ResolutionString, vi.fn(), 'first', vi.fn());
    subscribeBars.mock.calls[0]![2](bar(fourHours + 3 * HOUR, 12, 13, 11, 13, 8));
    const reload = history(resampler, getBars, '240', [
      bar(fourHours, 10, 11, 9, 10, 1),
      bar(fourHours + HOUR, 10, 12, 10, 11, 2),
      bar(fourHours + 2 * HOUR, 11, 12, 10, 12, 4),
      bar(fourHours + 3 * HOUR, 12, 12.5, 11, 12, 3),
    ]);
    expect(reload.at(-1)).toEqual(bar(fourHours, 10, 13, 9, 13, 15));
  });

  it('reports a window once when the feed answers it twice', () => {
    const { getBars, resampler } = setup(['1', '60']);
    const onResult = vi.fn();
    resampler.getBars(
      symbolInfo,
      '240' as ResolutionString,
      { from: 0, to: fourHours / 1000 + 86_400 },
      onResult,
      vi.fn(),
    );
    getBars.mock.calls[0]![3]([bar(fourHours, 1, 2, 1, 2)], {});
    getBars.mock.calls[0]![3]([bar(fourHours, 1, 2, 1, 2)], {});
    expect(onResult).toHaveBeenCalledTimes(1);
  });

  it('takes a newer reload that is current with the feed as it is', () => {
    const { getBars, subscribeBars, resampler } = setup(['1', '60']);
    history(resampler, getBars, '240', [bar(fourHours, 10, 12, 9, 11, 1)]);
    const onTick = vi.fn();
    resampler.subscribeBars(symbolInfo, '240' as ResolutionString, onTick, 'first', vi.fn());
    subscribeBars.mock.calls[0]![2](bar(fourHours + 2 * HOUR, 11, 13, 10, 12, 2));
    history(resampler, getBars, '240', [
      bar(fourHours, 10, 12, 9, 11, 1),
      bar(fourHours + HOUR, 11, 20, 10, 11, 5),
      bar(fourHours + 2 * HOUR, 11, 13, 10, 12, 2),
    ]);
    resampler.subscribeBars(symbolInfo, '240' as ResolutionString, onTick, 'second', vi.fn());
    subscribeBars.mock.calls[1]![2](bar(fourHours + 2 * HOUR, 11, 14, 10, 13, 3));
    expect(onTick).toHaveBeenLastCalledWith(bar(fourHours, 10, 20, 9, 13, 9));
  });

  it('walks back a long empty range answered synchronously without overflowing the stack', () => {
    const getBars = vi.fn((_s, _r, _p, onResult: (bars: DatafeedBar[], meta: object) => void) => onResult([], {}));
    const datafeed = { getBars, subscribeBars: vi.fn(), unsubscribeBars: vi.fn() } as unknown as IBasicDataFeed;
    const resampler = new ResolutionResampler(datafeed, () => ['1']);
    const onResult = vi.fn();
    const to = utc(2026, 12, 18) / 1000;
    resampler.getBars(symbolInfo, '720' as ResolutionString, { from: 0, to }, onResult, vi.fn());
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(getBars.mock.calls.length).toBeGreaterThan(1081);
  });

  it("shares one reset between a missed bar and the feed's own reset", () => {
    const { getBars, subscribeBars, resampler } = setup(['1', '60']);
    history(resampler, getBars, '240', [bar(fourHours, 10, 12, 9, 11, 1)]);
    const onReset = vi.fn();
    resampler.subscribeBars(symbolInfo, '240' as ResolutionString, vi.fn(), 'guid', onReset);
    subscribeBars.mock.calls[0]![2](bar(fourHours + 2 * HOUR, 11, 13, 10, 12, 1));
    subscribeBars.mock.calls[0]![4]();
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it('discards stale history before it can seed a resampled bucket', () => {
    const { getBars, resampler } = setup(['60']);
    const params = { from: 0, to: fourHours / 1000 + 86_400 };
    const marketSymbol = 'BYBIT:BTCUSDT';
    const staleResult = vi.fn();
    let current = true;
    resampler.getBars(symbolInfo, '240', params, staleResult, vi.fn(), {
      marketSymbol,
      isCurrent: () => current,
    });
    current = false;
    getBars.mock.calls[0]![3]([bar(fourHours, 10, 15, 9, 11, 40)], {});

    const onResult = vi.fn();
    const currentBar = bar(fourHours, 20, 25, 19, 22, 20);
    resampler.getBars(symbolInfo, '240', params, onResult, vi.fn(), { marketSymbol, isCurrent: () => true });
    getBars.mock.calls[1]![3]([currentBar], {});
    expect(staleResult).not.toHaveBeenCalled();
    expect(onResult).toHaveBeenCalledWith([currentBar], {});
  });

  it('keeps history buckets separate for exchanges that share a bare symbol', () => {
    const { getBars, resampler } = setup(['60']);
    const params = { from: 0, to: fourHours / 1000 + 86_400 };
    const bybit = { ...symbolInfo, full_name: undefined, exchange: 'BYBITV5' };
    const binance = { ...bybit, exchange: 'BINANCE' };
    const bybitBar = bar(fourHours, 10, 15, 9, 11, 40);
    const binanceBar = bar(fourHours, 20, 25, 19, 22, 20);
    resampler.getBars(bybit, '240', params, vi.fn(), vi.fn());
    getBars.mock.calls[0]![3]([bybitBar], {});

    const onResult = vi.fn();
    resampler.getBars(binance, '240', params, onResult, vi.fn());
    getBars.mock.calls[1]![3]([binanceBar], {});

    expect(onResult).toHaveBeenCalledWith([binanceBar], {});
  });

  it('ignores retired base ticks before updating the current bucket', () => {
    const { getBars, subscribeBars, resampler } = setup(['60']);
    history(resampler, getBars, '240', [bar(fourHours, 10, 12, 9, 11)]);
    resampler.subscribeBars(symbolInfo, '240', vi.fn(), 'first', vi.fn());
    resampler.unsubscribeBars('first');
    const onTick = vi.fn();
    resampler.subscribeBars(symbolInfo, '240', onTick, 'second', vi.fn());

    subscribeBars.mock.calls[0]![2](bar(fourHours + HOUR, 11, 99, 10, 12));
    subscribeBars.mock.calls[1]![2](bar(fourHours + 2 * HOUR, 11, 13, 10, 12));

    expect(onTick).toHaveBeenCalledWith(bar(fourHours, 10, 13, 9, 12, 2));
  });

  it('unsubscribes the base subscription under the same guid', () => {
    const { unsubscribeBars, resampler } = setup();
    resampler.unsubscribeBars('guid');
    expect(unsubscribeBars).toHaveBeenCalledWith('guid');
  });
});
