/**
 * Builds resolutions a datafeed does not serve from one it does (TEAL-850), the way
 * TradingView uses `intraday_multipliers` / `daily_multipliers`: 3D from 1D, 45m
 * from 15m, 10S from 5S. History and live bars are both aggregated from the largest
 * native resolution of the same unit that divides the requested one. Resolutions the
 * datafeed serves, and every resolution when it declares none, pass straight through.
 */

import type {
  DatafeedBar,
  HistoryCallback,
  IBasicDataFeed,
  LibrarySymbolInfo,
  PeriodParams,
  ResolutionString,
  SubscribeBarsCallback,
} from '../types';

import { AVAILABLE_TIMEFRAMES } from '../state/chartState';

type ResolutionUnit = 'S' | 'm' | 'D' | 'W' | 'M';

interface ParsedResolution {
  unit: ResolutionUnit;
  count: number;
}

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const DAY_MS = 24 * 60 * MINUTE_MS;
const WEEK_MS = 7 * DAY_MS;
/** Weekly bars open on Mondays; 1970-01-05 is the first Monday after the epoch. */
const FIRST_MONDAY_MS = 4 * DAY_MS;

/** TradingView resolution string: `15` (minutes), `30S`, `1D`/`D`, `2W`/`W`, `3M`/`M`. */
export function parseResolution(resolution: string): ParsedResolution | null {
  const trimmed = resolution.trim();
  if (/^\d+$/.test(trimmed)) {
    const minutes = Number(trimmed);
    return minutes > 0 ? { unit: 'm', count: minutes } : null;
  }
  const match = trimmed.match(/^(\d*)([SDWM])$/);
  if (!match) return null;
  const count = match[1] ? Number(match[1]) : 1;
  return count > 0 ? { unit: match[2] as ResolutionUnit, count } : null;
}

function sameResolution(a: ParsedResolution, b: ParsedResolution): boolean {
  return a.unit === b.unit && a.count === b.count;
}

/**
 * The native resolution a non-native one is built from, or null when the requested
 * resolution is native, the datafeed declares no list, or nothing native divides it.
 */
export function resolveResampleBase(
  resolution: string,
  nativeResolutions: readonly string[] | null | undefined,
): ResolutionString | null {
  if (!nativeResolutions?.length) return null;
  const requested = parseResolution(resolution);
  if (!requested) return null;
  let base: { resolution: string; count: number } | null = null;
  for (const native of nativeResolutions) {
    const parsed = parseResolution(native);
    if (!parsed || parsed.unit !== requested.unit) continue;
    if (sameResolution(parsed, requested)) return null;
    if (parsed.count < requested.count && requested.count % parsed.count === 0 && parsed.count > (base?.count ?? 0)) {
      base = { resolution: native, count: parsed.count };
    }
  }
  return (base?.resolution as ResolutionString | undefined) ?? null;
}

/** Native resolutions plus the standard timeframes the resampler can build from them. */
export function resolveOfferedResolutions(
  nativeResolutions: readonly ResolutionString[] | null | undefined,
): ResolutionString[] | null {
  if (!nativeResolutions?.length) return nativeResolutions ? [...nativeResolutions] : null;
  const derived = AVAILABLE_TIMEFRAMES.map((timeframe) => timeframe.value).filter(
    (value) => !nativeResolutions.includes(value) && resolveResampleBase(value, nativeResolutions) !== null,
  );
  return [...nativeResolutions, ...derived];
}

/**
 * The open time of the bar containing `timeMs`. Intraday buckets are epoch multiples,
 * as `normalizeDatafeedBars` keys them; weeks open on Mondays and months on the 1st (UTC).
 */
export function resampleBucketStart(timeMs: number, resolution: ParsedResolution): number {
  const { unit, count } = resolution;
  if (unit === 'M') {
    const date = new Date(timeMs);
    const monthIndex = date.getUTCFullYear() * 12 + date.getUTCMonth();
    const bucket = Math.floor(monthIndex / count) * count;
    return Date.UTC(Math.floor(bucket / 12), bucket % 12, 1);
  }
  if (unit === 'W') {
    const span = count * WEEK_MS;
    return FIRST_MONDAY_MS + Math.floor((timeMs - FIRST_MONDAY_MS) / span) * span;
  }
  const unitMs = unit === 'S' ? SECOND_MS : unit === 'm' ? MINUTE_MS : DAY_MS;
  const span = count * unitMs;
  return Math.floor(timeMs / span) * span;
}

function mergeBar(into: DatafeedBar | null, bar: DatafeedBar, time: number): DatafeedBar {
  if (!into) return { ...bar, time };
  const volume =
    into.volume === undefined && bar.volume === undefined ? undefined : (into.volume ?? 0) + (bar.volume ?? 0);
  return {
    time,
    open: into.open,
    high: Math.max(into.high, bar.high),
    low: Math.min(into.low, bar.low),
    close: bar.close,
    ...(volume === undefined ? {} : { volume }),
  };
}

/** Aggregates time-ordered base bars into `resolution` bars. */
export function resampleBars(bars: readonly DatafeedBar[], resolution: ParsedResolution): DatafeedBar[] {
  const out: DatafeedBar[] = [];
  for (const bar of bars) {
    const bucket = resampleBucketStart(bar.time, resolution);
    const last = out[out.length - 1];
    if (last && last.time === bucket) out[out.length - 1] = mergeBar(last, bar, bucket);
    else out.push(mergeBar(null, bar, bucket));
  }
  return out;
}

/** The base bars of the newest bucket, so a live subscription can continue it. */
interface BucketSeed {
  bucket: number;
  bars: DatafeedBar[];
}

interface LiveBucket {
  bucket: number;
  /** Base bars of this bucket that have closed. */
  closed: DatafeedBar | null;
  /** The base bar in progress. */
  current: DatafeedBar | null;
}

export class ResolutionResampler {
  private readonly seeds = new Map<string, BucketSeed>();

  constructor(
    private readonly datafeed: IBasicDataFeed,
    private readonly getNativeResolutions: () => readonly string[] | null | undefined,
  ) {}

  private plan(resolution: ResolutionString): { base: ResolutionString; target: ParsedResolution } | null {
    const base = resolveResampleBase(resolution, this.getNativeResolutions());
    const target = base ? parseResolution(resolution) : null;
    return base && target ? { base, target } : null;
  }

  private baseParams(params: PeriodParams, base: ResolutionString, target: ParsedResolution): PeriodParams {
    const factor = target.count / (parseResolution(base)?.count ?? target.count);
    // Start on a bucket boundary, so the oldest bar is not built from part of its base bars.
    const from = Math.floor(resampleBucketStart(params.from * 1000, target) / 1000);
    return {
      ...params,
      from,
      ...(params.countBack === undefined ? {} : { countBack: (params.countBack + 1) * factor }),
    };
  }

  private remember(key: string, baseBars: readonly DatafeedBar[], target: ParsedResolution): void {
    const newest = baseBars[baseBars.length - 1];
    if (!newest) return;
    const bucket = resampleBucketStart(newest.time, target);
    const seed = this.seeds.get(key);
    if (seed && seed.bucket > bucket) return;
    this.seeds.set(key, { bucket, bars: baseBars.filter((bar) => resampleBucketStart(bar.time, target) === bucket) });
  }

  getBars(
    symbolInfo: LibrarySymbolInfo,
    resolution: ResolutionString,
    params: PeriodParams,
    onResult: HistoryCallback,
    onError: (reason: string) => void,
  ): void {
    const plan = this.plan(resolution);
    if (!plan) {
      this.datafeed.getBars(symbolInfo, resolution, params, onResult, onError);
      return;
    }
    const key = `${symbolInfo.ticker ?? symbolInfo.name}\n${resolution}`;
    this.datafeed.getBars(
      symbolInfo,
      plan.base,
      this.baseParams(params, plan.base, plan.target),
      (bars, meta) => {
        const ordered = [...bars].sort((a, b) => a.time - b.time);
        this.remember(key, ordered, plan.target);
        onResult(resampleBars(ordered, plan.target), meta);
      },
      onError,
    );
  }

  getCachedBars(symbol: string, resolution: ResolutionString, params: PeriodParams): DatafeedBar[] | undefined {
    if (!this.datafeed.getCachedBars) return undefined;
    const plan = this.plan(resolution);
    if (!plan) return this.datafeed.getCachedBars(symbol, resolution, params);
    const bars = this.datafeed.getCachedBars(symbol, plan.base, this.baseParams(params, plan.base, plan.target));
    return resampleBars(
      [...bars].sort((a, b) => a.time - b.time),
      plan.target,
    );
  }

  hasCachedBars(): boolean {
    return Boolean(this.datafeed.getCachedBars);
  }

  subscribeBars(
    symbolInfo: LibrarySymbolInfo,
    resolution: ResolutionString,
    onTick: SubscribeBarsCallback,
    listenerGuid: string,
    onResetCacheNeeded: () => void,
  ): void {
    const plan = this.plan(resolution);
    if (!plan) {
      this.datafeed.subscribeBars(symbolInfo, resolution, onTick, listenerGuid, onResetCacheNeeded);
      return;
    }
    const seed = this.seeds.get(`${symbolInfo.ticker ?? symbolInfo.name}\n${resolution}`);
    const seeded = seed?.bars ?? [];
    let live: LiveBucket | null = seed
      ? {
          bucket: seed.bucket,
          closed: seeded.slice(0, -1).reduce<DatafeedBar | null>((acc, bar) => mergeBar(acc, bar, seed.bucket), null),
          current: seeded[seeded.length - 1] ?? null,
        }
      : null;
    this.datafeed.subscribeBars(
      symbolInfo,
      plan.base,
      (bar) => {
        const bucket = resampleBucketStart(bar.time, plan.target);
        if (live && bucket < live.bucket) return;
        if (!live || bucket > live.bucket) live = { bucket, closed: null, current: null };
        if (live.current && bar.time < live.current.time) return;
        if (live.current && bar.time > live.current.time) live.closed = mergeBar(live.closed, live.current, bucket);
        live.current = bar;
        onTick(mergeBar(live.closed, bar, bucket));
      },
      listenerGuid,
      onResetCacheNeeded,
    );
  }

  unsubscribeBars(listenerGuid: string): void {
    this.datafeed.unsubscribeBars(listenerGuid);
  }
}
