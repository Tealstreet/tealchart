/**
 * Builds resolutions a datafeed does not serve from one it does (TEAL-850), the way
 * TradingView uses `intraday_multipliers` / `daily_multipliers`: 3D from 1D, 45m
 * from 15m, 10S from 5S. History and live bars are both aggregated from the largest
 * native resolution of the same unit that divides the requested one. Resolutions the
 * datafeed serves, and every resolution when it declares none, pass straight through.
 */

import type { TimeframeOption } from '../state/chartState';
import type {
  Bar,
  DatafeedBar,
  HistoryCallback,
  IBasicDataFeed,
  LibrarySymbolInfo,
  PeriodParams,
  ResolutionString,
  SubscribeBarsCallback,
} from '../types';

import { AVAILABLE_TIMEFRAMES } from '../state/chartState';
import { dedupeBarsByTime } from '../utils/dedupeBars';
import { barCloseTimeMs, intervalToMs } from '../utils/intervalMs';
import { normalizeDatafeedBar, normalizeDatafeedBars } from '../utils/normalizeDatafeedBars';

type ResolutionUnit = 'S' | 'm' | 'D' | 'W' | 'M';

export interface ParsedResolution {
  unit: ResolutionUnit;
  count: number;
}

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const DAY_MS = 24 * 60 * MINUTE_MS;
const WEEK_MS = 7 * DAY_MS;

/** Largest count per unit a resolution may have: a minute, a day, a year. */
export const MAX_RESOLUTION_COUNT: Record<ResolutionUnit, number> = { S: 59, m: 1440, D: 365, W: 52, M: 12 };
/** Native bars one resampled history request may ask for. */
export const MAX_RESAMPLED_BASE_BARS = 5000;
/** Buckets kept so a slow reload can still be reconciled after live rollovers (32 s on a 2S chart). */
export const MAX_HELD_BUCKETS = 16;

/** TradingView resolution string: `15` (minutes), `30S`, `1D`/`D`, `2W`/`W`, `3M`/`M`. */
export function parseResolution(resolution: string): ParsedResolution | null {
  const trimmed = resolution.trim();
  let parsed: ParsedResolution | null = null;
  if (/^\d+$/.test(trimmed)) {
    parsed = { unit: 'm', count: Number(trimmed) };
  } else {
    const match = trimmed.match(/^(\d*)([SDWM])$/);
    if (match) parsed = { unit: match[2] as ResolutionUnit, count: match[1] ? Number(match[1]) : 1 };
  }
  if (!parsed || !Number.isSafeInteger(parsed.count) || parsed.count <= 0) return null;
  return parsed.count <= MAX_RESOLUTION_COUNT[parsed.unit] ? parsed : null;
}

const UNIT_NAMES: Record<ResolutionUnit, string> = { S: 'second', m: 'minute', D: 'day', W: 'week', M: 'month' };

/** A menu entry for a custom resolution the standard timeframes lack (`45` -> "45 minutes"). */
export function createCustomTimeframeOption(value: ResolutionString): TimeframeOption | null {
  const parsed = parseResolution(value);
  if (!parsed) return null;
  const hours = parsed.unit === 'm' && parsed.count % 60 === 0 ? parsed.count / 60 : 0;
  const [count, name, short] = hours
    ? [hours, 'hour', `${hours}h`]
    : [parsed.count, UNIT_NAMES[parsed.unit], `${parsed.count}${parsed.unit === 'S' ? 's' : parsed.unit}`];
  const group = parsed.unit === 'S' ? 'seconds' : parsed.unit === 'm' ? (hours ? 'hours' : 'minutes') : 'days';
  return { value, label: `${count} ${name}${count === 1 ? '' : 's'}`, shortLabel: short, group };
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

/** The native that is the requested resolution, in the datafeed's own spelling: `1D` finds a listed `D`. */
export function findNativeResolution(
  resolution: string,
  nativeResolutions: readonly string[],
): ResolutionString | null {
  if (nativeResolutions.includes(resolution)) return resolution as ResolutionString;
  const requested = parseResolution(resolution);
  if (!requested) return null;
  const native = nativeResolutions.find((candidate) => {
    const parsed = parseResolution(candidate);
    return parsed !== null && sameResolution(parsed, requested);
  });
  return (native as ResolutionString | undefined) ?? null;
}

/**
 * The natives every buildable resolution is a multiple of, shortest unit first: `1`, `5`, `60`,
 * `1D`, `3D` give `1`, `1D`. They say in few words what a custom interval may be.
 */
export function resolveBaseResolutions(nativeResolutions: readonly string[] | null | undefined): ResolutionString[] {
  const units: ResolutionUnit[] = ['S', 'm', 'D', 'W', 'M'];
  const natives = (nativeResolutions ?? []).flatMap((resolution) => {
    const parsed = parseResolution(resolution);
    return parsed ? [{ resolution: resolution as ResolutionString, ...parsed }] : [];
  });
  return natives
    .filter(
      ({ unit, count }, index) =>
        !natives.some(
          (other, otherIndex) =>
            other.unit === unit &&
            count % other.count === 0 &&
            (other.count < count || (other.count === count && otherIndex < index)),
        ),
    )
    .sort((a, b) => units.indexOf(a.unit) - units.indexOf(b.unit) || a.count - b.count)
    .map(({ resolution }) => resolution);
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

function mondayOnOrBefore(timeMs: number): number {
  const day = Math.floor(timeMs / DAY_MS) * DAY_MS;
  // 1970-01-01 was a Thursday: (weekday + 3) % 7 is days since Monday.
  return day - ((new Date(day).getUTCDay() + 6) % 7) * DAY_MS;
}

/** The first bucket open at or after `timeMs`. Buckets are at most twice their nominal length. */
function bucketStartAtOrAfter(timeMs: number, resolution: ParsedResolution): number {
  const start = resampleBucketStart(timeMs, resolution);
  if (start === timeMs) return start;
  const unitMs = { S: SECOND_MS, m: MINUTE_MS, D: DAY_MS, W: WEEK_MS, M: 31 * DAY_MS }[resolution.unit];
  const nominal = resolution.count * unitMs;
  const next = resampleBucketStart(start + nominal, resolution);
  return next > start ? next : resampleBucketStart(start + 2 * nominal, resolution);
}

/** The year's first Monday on or after Jan 1: TradingView's first full week. */
function firstFullWeek(year: number): number {
  const jan1 = Date.UTC(year, 0, 1);
  const monday = mondayOnOrBefore(jan1);
  return monday === jan1 ? jan1 : monday + WEEK_MS;
}

/**
 * The open time of the bar containing `timeMs`, on TradingView's anchors. Intraday
 * buckets are epoch multiples, as `normalizeDatafeedBars` keys them. Multi-day,
 * multi-week and multi-month counts restart each calendar year (UTC): 3D bars open on
 * Jan 1, 4, 7, …; 3M bars in January, April, July and October. Weeks open on Monday,
 * and multi-week counts start at the year's first full week (its first Monday on or
 * after Jan 1); the days before it belong to the previous year's last bar.
 */
export function resampleBucketStart(timeMs: number, resolution: ParsedResolution): number {
  const { unit, count } = resolution;
  if (unit === 'S' || unit === 'm') {
    const span = count * (unit === 'S' ? SECOND_MS : MINUTE_MS);
    return Math.floor(timeMs / span) * span;
  }
  const date = new Date(timeMs);
  const year = date.getUTCFullYear();
  if (unit === 'M') {
    return Date.UTC(year, Math.floor(date.getUTCMonth() / count) * count, 1);
  }
  if (unit === 'W') {
    const week = mondayOnOrBefore(timeMs);
    const weekYear = new Date(week).getUTCFullYear();
    const thisYearsFirst = firstFullWeek(weekYear);
    const firstWeek = week < thisYearsFirst ? firstFullWeek(weekYear - 1) : thisYearsFirst;
    return firstWeek + Math.floor((week - firstWeek) / (count * WEEK_MS)) * count * WEEK_MS;
  }
  const jan1 = Date.UTC(year, 0, 1);
  const dayOfYear = Math.floor((timeMs - jan1) / DAY_MS);
  return jan1 + Math.floor(dayOfYear / count) * count * DAY_MS;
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

/** Aggregates time-ordered, deduplicated base bars into `resolution` bars. */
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

/** Aggregation state carried from history into live ticks and across resubscribes. */
interface BucketState {
  bucket: number;
  /**
   * The bucket's base bars by open time. Kept whole, never folded, so a reload merges by
   * timestamp (its bar replaces its own, later live bars survive) and nothing double counts.
   */
  bars: Map<number, DatafeedBar>;
  seededSeq: number;
}

function bucketStateFrom(bars: readonly Bar[], target: ParsedResolution, seq: number): BucketState | null {
  const newest = bars[bars.length - 1];
  if (!newest) return null;
  const bucket = resampleBucketStart(newest.time, target);
  const inBucket = bars.filter((bar) => resampleBucketStart(bar.time, target) === bucket);
  return { bucket, bars: new Map(inBucket.map((bar) => [bar.time, bar])), seededSeq: seq };
}

function newestBaseBar(state: BucketState): DatafeedBar | null {
  let newest: DatafeedBar | null = null;
  for (const bar of state.bars.values()) if (!newest || bar.time > newest.time) newest = bar;
  return newest;
}

/** The bucket's candle, recomputed from its base bars. */
function bucketCandle(state: BucketState): DatafeedBar | null {
  return [...state.bars.values()]
    .sort((a, b) => a.time - b.time)
    .reduce<DatafeedBar | null>((acc, bar) => mergeBar(acc, bar, state.bucket), null);
}

interface BarMarketRequest {
  marketSymbol: string;
  isCurrent(): boolean;
}

export class ResolutionResampler {
  /** Per market and resolution, the newest buckets, oldest first; the last one is live. */
  private readonly buckets = new Map<string, BucketState[]>();
  private historySeq = 0;
  private activeListenerGuid: string | null = null;

  constructor(
    private readonly datafeed: IBasicDataFeed,
    private readonly getNativeResolutions: () => readonly string[] | null | undefined,
  ) {}

  /** Whether `resolution` is built here rather than read from the datafeed. */
  isResampled(resolution: ResolutionString): boolean {
    return this.plan(resolution) !== null;
  }

  /** The current bar closes at the first bucket open strictly after its own. */
  getResampledBarCloseTime(resolution: ResolutionString): ((barOpenMs: number) => number) | undefined {
    const plan = this.plan(resolution);
    if (plan) return (barOpenMs) => bucketStartAtOrAfter(barOpenMs + 1, plan.target);
    return undefined;
  }

  private plan(resolution: ResolutionString): { base: ResolutionString; target: ParsedResolution } | null {
    const base = resolveResampleBase(resolution, this.getNativeResolutions());
    const target = base ? parseResolution(resolution) : null;
    return base && target ? { base, target } : null;
  }

  /**
   * The native request for `params`: from a bucket boundary, so the oldest bar is not built
   * from part of its base bars, and no further back than the native bar cap (aligned
   * forward, so the cap holds): feeds that page by range ignore countBack.
   */
  private baseParams(params: PeriodParams, base: ResolutionString, target: ParsedResolution): PeriodParams {
    const factor = target.count / (parseResolution(base)?.count ?? target.count);
    const requestedFrom = resampleBucketStart(params.from * 1000, target);
    const earliest = params.to * 1000 - MAX_RESAMPLED_BASE_BARS * intervalToMs(base);
    const from = Math.floor(
      (earliest <= requestedFrom ? requestedFrom : bucketStartAtOrAfter(earliest, target)) / 1000,
    );
    return {
      ...params,
      from,
      ...(params.countBack === undefined
        ? {}
        : { countBack: Math.min((params.countBack + 1) * factor, MAX_RESAMPLED_BASE_BARS) }),
    };
  }

  /**
   * Native bars normalized and deduplicated on the native resolution, then aggregated.
   * A leading bucket that starts after its own open (a capped response) is dropped,
   * so paging requests it whole instead of keeping a candle missing its first bars.
   */
  private resample(
    raw: readonly DatafeedBar[],
    base: ResolutionString,
    target: ParsedResolution,
  ): {
    bars: DatafeedBar[];
    native: Bar[];
  } {
    const native = dedupeBarsByTime(normalizeDatafeedBars([...raw], base), 'resample');
    const bars = resampleBars(native, target);
    const first = native[0];
    // Venues stamp daily bars at their own midnight (OKX at 16:00 UTC), so a bucket is
    // partial only when its first bar opens a whole base bar after the bucket does.
    if (bars.length > 1 && first && first.time >= barCloseTimeMs(base, bars[0]!.time)) bars.shift();
    return { bars, native };
  }

  getBars(
    symbolInfo: LibrarySymbolInfo,
    resolution: ResolutionString,
    params: PeriodParams,
    onResult: HistoryCallback,
    onError: (reason: string) => void,
    request?: BarMarketRequest,
  ): void {
    const isCurrent = () => request?.isCurrent() ?? true;
    if (!isCurrent()) return;
    const onCurrentError = request
      ? (reason: string) => {
          if (isCurrent()) onError(reason);
        }
      : onError;
    const plan = this.plan(resolution);
    if (!plan) {
      const onCurrentResult: HistoryCallback = request
        ? (bars, meta) => {
            if (isCurrent()) onResult(bars, meta);
          }
        : onResult;
      this.datafeed.getBars(symbolInfo, resolution, params, onCurrentResult, onCurrentError);
      return;
    }
    const key = marketKey(symbolInfo, resolution, request?.marketSymbol);
    const seq = ++this.historySeq;
    const requestedFrom = Math.floor(resampleBucketStart(params.from * 1000, plan.target) / 1000);
    // The cap can cut a window with no bars out of a range that has some further back:
    // walk back through it rather than report the history exhausted. A loop, not
    // recursion, so a feed answering synchronously cannot overflow the stack.
    let nextTo: number | null = params.to;
    let walking = false;
    const walk = () => {
      walking = true;
      while (nextTo !== null) {
        const to = nextTo;
        nextTo = null;
        fetchWindow(to);
      }
      walking = false;
    };
    const fetchWindow = (to: number) => {
      const windowParams = this.baseParams({ ...params, to }, plan.base, plan.target);
      let answered = false;
      this.datafeed.getBars(
        symbolInfo,
        plan.base,
        windowParams,
        (raw, meta) => {
          // A feed can answer a window twice (DefaultDatafeed's exchange-change abort).
          if (answered || !isCurrent()) return;
          answered = true;
          const { bars, native } = this.resample(raw, plan.base, plan.target);
          if (bars.length === 0 && windowParams.from > requestedFrom) {
            nextTo = windowParams.from;
            if (!walking) walk();
            return;
          }
          const reconciled = this.seed(key, bucketStateFrom(native, plan.target, seq));
          // Live bars newer than the reload belong in the candle the caller now replaces its bars with.
          const last = bars[bars.length - 1];
          if (reconciled && last && last.time === reconciled.time) bars[bars.length - 1] = reconciled;
          onResult(bars, meta);
        },
        onCurrentError,
      );
    };
    walk();
  }

  /**
   * History opens a newer bucket or repairs a held one, by request order. Live bars that
   * history has yet to catch up with stay in the reconciled candle. An older bucket than
   * those held (a history page) or a superseded response changes nothing.
   */
  private seed(key: string, state: BucketState | null): DatafeedBar | null {
    if (!state) return null;
    const live = this.buckets.get(key)?.at(-1);
    if (!live || state.bucket > live.bucket) {
      this.openBucket(key, state);
      return bucketCandle(state);
    }
    const held = this.buckets.get(key)?.find((candidate) => candidate.bucket === state.bucket);
    if (!held || state.seededSeq < held.seededSeq) return null;
    for (const [time, bar] of state.bars) {
      const heldBar = held.bars.get(time);
      // A base bar's volume only grows: a REST copy with less is older than the live one.
      if (!heldBar || (bar.volume ?? 0) >= (heldBar.volume ?? 0)) held.bars.set(time, bar);
    }
    held.seededSeq = state.seededSeq;
    return bucketCandle(held);
  }

  private openBucket(key: string, state: BucketState): void {
    this.buckets.set(key, [...(this.buckets.get(key) ?? []), state].slice(-MAX_HELD_BUCKETS));
  }

  getCachedBars(symbol: string, resolution: ResolutionString, params: PeriodParams): DatafeedBar[] | undefined {
    if (!this.datafeed.getCachedBars) return undefined;
    const plan = this.plan(resolution);
    if (!plan) return this.datafeed.getCachedBars(symbol, resolution, params);
    const raw = this.datafeed.getCachedBars(symbol, plan.base, this.baseParams(params, plan.base, plan.target));
    return this.resample(raw, plan.base, plan.target).bars;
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
    request?: BarMarketRequest,
  ): void {
    if (request && !request.isCurrent()) return;
    this.activeListenerGuid = listenerGuid;
    const acceptsTick = () => this.activeListenerGuid === listenerGuid && (request?.isCurrent() ?? true);
    const plan = this.plan(resolution);
    if (!plan) {
      const onCurrentTick: SubscribeBarsCallback = request
        ? (bar) => {
            if (acceptsTick()) onTick(bar);
          }
        : onTick;
      this.datafeed.subscribeBars(symbolInfo, resolution, onCurrentTick, listenerGuid, onResetCacheNeeded);
      return;
    }
    const key = marketKey(symbolInfo, resolution, request?.marketSymbol);
    // One chart, one market: another market's state is never resumed.
    for (const held of [...this.buckets.keys()]) if (held !== key) this.buckets.delete(held);
    // One reset per subscription, whether a missed bar or the feed itself asks for it.
    let resetRequested = false;
    const resetOnce = () => {
      if (resetRequested || this.activeListenerGuid !== listenerGuid) return;
      resetRequested = true;
      onResetCacheNeeded();
    };
    this.datafeed.subscribeBars(
      symbolInfo,
      plan.base,
      (raw) => {
        if (!acceptsTick()) return;
        const bar = normalizeDatafeedBar(raw, plan.base);
        const bucket = resampleBucketStart(bar.time, plan.target);
        let live = this.buckets.get(key)?.at(-1);
        const newest = live ? newestBaseBar(live) : null;
        if (live && bucket < live.bucket) return;
        if (newest && bucket === live!.bucket && bar.time < newest.time) return;
        // A base bar skipped (a dropped socket) would leave a candle wrong for good, and the
        // derived time hardly moves for gap detection to see, across a rollover included.
        const missedConstituent = newest && bar.time > barCloseTimeMs(plan.base, newest.time);
        if (!live || bucket > live.bucket) {
          live = { bucket, bars: new Map(), seededSeq: 0 };
          this.openBucket(key, live);
        }
        live.bars.set(bar.time, bar);
        onTick(bucketCandle(live)!);
        if (missedConstituent) resetOnce();
      },
      listenerGuid,
      resetOnce,
    );
  }

  unsubscribeBars(listenerGuid: string): void {
    if (this.activeListenerGuid === listenerGuid) this.activeListenerGuid = null;
    this.datafeed.unsubscribeBars(listenerGuid);
  }
}

function marketKey(symbolInfo: LibrarySymbolInfo, resolution: ResolutionString, marketSymbol?: string): string {
  if (marketSymbol?.includes(':')) return `${marketSymbol}\n${resolution}`;
  return `${symbolInfo.exchange}\n${symbolInfo.full_name ?? symbolInfo.ticker ?? symbolInfo.name}\n${resolution}`;
}
