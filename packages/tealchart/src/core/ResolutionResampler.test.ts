import type { DatafeedBar, IBasicDataFeed, LibrarySymbolInfo, PeriodParams, ResolutionString } from '../types';

import { describe, expect, it, vi } from 'vitest';

import {
  createCustomTimeframeOption,
  MAX_RESAMPLED_BASE_BARS,
  parseResolution,
  resampleBars,
  resampleBucketStart,
  ResolutionResampler,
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

  it('opens multi-week bars on Mondays, counted from the first week of the year', () => {
    const wednesday = utc(2026, 12, 16, 13);
    expect(new Date(start(wednesday, '1W')).getUTCDay()).toBe(1);
    // 2026-01-01 is a Thursday; its week opens Monday 2025-12-29.
    expect(start(utc(2026, 1, 1), '2W')).toBe(utc(2025, 12, 29));
    expect(start(utc(2026, 1, 13), '2W')).toBe(utc(2026, 1, 12));
    expect(start(utc(2026, 1, 20), '2W')).toBe(utc(2026, 1, 12));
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

  it('unsubscribes the base subscription under the same guid', () => {
    const { unsubscribeBars, resampler } = setup();
    resampler.unsubscribeBars('guid');
    expect(unsubscribeBars).toHaveBeenCalledWith('guid');
  });
});
