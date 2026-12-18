import type { DatafeedBar, IBasicDataFeed, LibrarySymbolInfo, PeriodParams, ResolutionString } from '../types';

import { describe, expect, it, vi } from 'vitest';

import {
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

describe('resampleBucketStart', () => {
  it('starts weeks on Monday and multi-month bars on the first month of their group', () => {
    const wednesday = Date.UTC(2026, 11, 16, 13);
    expect(new Date(resampleBucketStart(wednesday, parseResolution('1W')!)).getUTCDay()).toBe(1);
    expect(resampleBucketStart(Date.UTC(2026, 4, 15), parseResolution('3M')!)).toBe(Date.UTC(2026, 3, 1));
  });

  it('keys intraday and day multiples on epoch multiples', () => {
    const time = Date.UTC(2026, 11, 18, 10, 52);
    expect(resampleBucketStart(time, parseResolution('45')!) % (45 * 60_000)).toBe(0);
    expect(resampleBucketStart(time, parseResolution('3D')!) % (3 * DAY)).toBe(0);
  });
});

it('aggregates OHLCV into buckets', () => {
  const start = 3 * DAY * 10;
  const bars = [
    bar(start, 10, 12, 9, 11, 2),
    bar(start + DAY, 11, 15, 10, 14, 3),
    bar(start + 3 * DAY, 14, 16, 13, 15, 4),
  ];
  expect(resampleBars(bars, parseResolution('3D')!)).toEqual([
    bar(start, 10, 15, 9, 14, 5),
    bar(start + 3 * DAY, 14, 16, 13, 15, 4),
  ]);
});

describe('ResolutionResampler', () => {
  const symbolInfo = { name: 'BTCUSDT', ticker: 'BTCUSDT' } as LibrarySymbolInfo;

  function setup(native: string[] = BYBIT) {
    const getBars = vi.fn();
    const subscribeBars = vi.fn();
    const unsubscribeBars = vi.fn();
    const datafeed = { getBars, subscribeBars, unsubscribeBars } as unknown as IBasicDataFeed;
    return { getBars, subscribeBars, unsubscribeBars, resampler: new ResolutionResampler(datafeed, () => native) };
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
    const bucket = 3 * DAY * 6000;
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

  it('continues the newest history bucket with live base bars, then rolls over', () => {
    const { getBars, subscribeBars, resampler } = setup(['1', '60']);
    const bucket = 4 * HOUR * 50_000;
    resampler.getBars(symbolInfo, '240' as ResolutionString, { from: 0, to: bucket / 1000 + 7200 }, vi.fn(), vi.fn());
    getBars.mock.calls[0]![3]([bar(bucket, 10, 12, 9, 11, 1), bar(bucket + HOUR, 11, 13, 10, 12, 1)], {});

    const onTick = vi.fn();
    resampler.subscribeBars(symbolInfo, '240' as ResolutionString, onTick, 'guid', vi.fn());
    const [, baseResolution, baseTick, guid] = subscribeBars.mock.calls[0]!;
    expect([baseResolution, guid]).toEqual(['60', 'guid']);

    baseTick(bar(bucket + HOUR, 11, 14, 10, 13, 2));
    expect(onTick).toHaveBeenLastCalledWith(bar(bucket, 10, 14, 9, 13, 3));
    baseTick(bar(bucket + 2 * HOUR, 13, 13, 8, 9, 1));
    expect(onTick).toHaveBeenLastCalledWith(bar(bucket, 10, 14, 8, 9, 4));
    baseTick(bar(bucket + 4 * HOUR, 9, 10, 9, 10, 1));
    expect(onTick).toHaveBeenLastCalledWith(bar(bucket + 4 * HOUR, 9, 10, 9, 10, 1));
  });

  it('unsubscribes the base subscription under the same guid', () => {
    const { unsubscribeBars, resampler } = setup();
    resampler.unsubscribeBars('guid');
    expect(unsubscribeBars).toHaveBeenCalledWith('guid');
  });
});
