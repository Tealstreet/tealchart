import type { PositionLineRenderData } from '../types';

import { PARTIAL_BRACKET_MARKER_INTERVAL } from './partialBrackets';

export const BRACKET_SCALE_GRABBER_SPACING = 40;

/**
 * The scaled exit a TP/SL drag can turn into: release on "Scale", then drag one
 * of the count grabbers to a second price. Pure and worklet-safe, so web and
 * native share the gesture layout and the ladder.
 */
export const BRACKET_SCALE_COUNTS = [1, 2, 5, 10] as const;

/** Supplied by the host. Sizes are all in the unit the host sends orders in. */
export interface BracketScaleConfig {
  /** Whole position size. */
  size: number;
  lotSize: number;
  tickSize: number;
  /** Smallest size the exchange accepts for one order. */
  minSize?: number;
  labels?: {
    /** The button to the right of 100%. */
    scale?: string;
    /** Why a count is unavailable: an order would be under the exchange minimum. */
    belowMinimum?: string;
    /** Why a release sends nothing: fewer price steps than orders. */
    tooClose?: string;
    /** Why a release sends nothing: an order would trigger or fill at once. */
    wrongSide?: string;
  };
}

/** The market a ladder must stay clear of. */
export interface BracketScaleMarket {
  side: 'tp' | 'sl';
  isLong: boolean;
  /** Null when unknown, which refuses nothing: whoever sends the orders must then know it. */
  price: number | null;
}

/** What a line offers to scale, or null when the host has not enabled it. */
export function getOfferedBracketScale(position: PositionLineRenderData | undefined): BracketScaleConfig | null {
  if (!position?.partialEnabled || !position.positionData || !position.callbacks?.onBracketScale) return null;
  return position.bracketScale ?? null;
}

export function isSameBracketScale(a: BracketScaleConfig | null, b: BracketScaleConfig | null): boolean {
  if (!a || !b) return a === b;
  return (
    a.size === b.size &&
    a.lotSize === b.lotSize &&
    a.tickSize === b.tickSize &&
    a.minSize === b.minSize &&
    a.labels?.scale === b.labels?.scale &&
    a.labels?.belowMinimum === b.labels?.belowMinimum &&
    a.labels?.tooClose === b.labels?.tooClose &&
    a.labels?.wrongSide === b.labels?.wrongSide
  );
}

export const DEFAULT_BRACKET_SCALE_LABELS = {
  scale: 'Scale',
  belowMinimum: 'Below minimum order size',
  tooClose: 'Prices too close',
  wrongSide: 'Would trigger immediately',
} as const;

export type BracketScaleRefusal = 'belowMinimum' | 'tooClose' | 'wrongSide' | 'invalid';

export interface BracketScaleLeg {
  price: number;
  size: number;
}

export interface BracketScaleLadder {
  legs: BracketScaleLeg[];
  refusal: BracketScaleRefusal | null;
}

function stepDecimals(step: number): number {
  'worklet';
  for (let decimals = 0; decimals < 15; decimals += 1) {
    const scaled = step * 10 ** decimals;
    if (Math.abs(scaled - Math.round(scaled)) < 1e-9 * Math.max(1, scaled) && Math.round(scaled) > 0) return decimals;
  }
  return 15;
}

function stepsToValue(steps: number, step: number): number {
  'worklet';
  return Number((steps * step).toFixed(stepDecimals(step)));
}

/**
 * Whole lots in `size`. The tolerance only absorbs float division (0.3 / 0.1 is 2.9999999999999996);
 * it must not grow with the lot count, or a large position rounds up to a lot it does not have.
 */
function wholeLots(size: number, lotSize: number): number {
  'worklet';
  const lots = size / lotSize;
  const nearest = Math.round(lots);
  return Math.abs(lots - nearest) <= 1e-6 ? nearest : Math.floor(lots);
}

/** Why `count` orders cannot split this position, or null when they can. */
export function getBracketScaleCountRefusal(config: BracketScaleConfig, count: number): BracketScaleRefusal | null {
  'worklet';
  const valid =
    Number.isFinite(config.size) &&
    config.size > 0 &&
    Number.isFinite(config.lotSize) &&
    config.lotSize > 0 &&
    Number.isFinite(config.tickSize) &&
    config.tickSize > 0 &&
    Number.isInteger(count) &&
    count > 0;
  if (!valid) return 'invalid';
  const smallest = Math.floor(wholeLots(config.size, config.lotSize) / count) * config.lotSize;
  const minimum = Math.max(config.minSize ?? 0, config.lotSize);
  return smallest < minimum * (1 - 1e-9) ? 'belowMinimum' : null;
}

/** Whether an exit at `price` would trigger or fill at once: a long's TP and a short's SL wait above the market. */
function isPastMarket(price: number, { side, isLong, price: marketPrice }: BracketScaleMarket): boolean {
  'worklet';
  if (marketPrice === null || !Number.isFinite(marketPrice) || marketPrice <= 0) return false;
  return (side === 'tp') === isLong ? price <= marketPrice : price >= marketPrice;
}

/**
 * Evenly spaced, evenly sized orders from `firstPrice` to `secondPrice`. Works
 * in whole lots and ticks, so the sizes add up to the position's whole lots and
 * the ends sit on the chosen prices. Lots that do not divide go one each to the
 * first orders. A count of 1 is one order at `secondPrice`, the release price.
 * One order at or past the `market` refuses them all: a ladder is never sent in part.
 */
export function buildBracketScaleLadder(
  config: BracketScaleConfig,
  count: number,
  firstPrice: number,
  secondPrice: number,
  market?: BracketScaleMarket,
): BracketScaleLadder {
  'worklet';
  const refusal = getBracketScaleCountRefusal(config, count);
  if (refusal) return { legs: [], refusal };

  const last = Math.round(secondPrice / config.tickSize);
  const first = count === 1 ? last : Math.round(firstPrice / config.tickSize);
  if (!(first > 0) || !(last > 0) || !Number.isFinite(first) || !Number.isFinite(last)) {
    return { legs: [], refusal: 'invalid' };
  }
  if (Math.abs(last - first) < count - 1) return { legs: [], refusal: 'tooClose' };

  const lots = wholeLots(config.size, config.lotSize);
  const base = Math.floor(lots / count);
  const extra = lots - base * count;
  const legs: BracketScaleLeg[] = [];
  for (let index = 0; index < count; index += 1) {
    const ticks = count === 1 ? last : first + Math.round(((last - first) * index) / (count - 1));
    legs.push({
      price: stepsToValue(ticks, config.tickSize),
      size: stepsToValue(base + (index < extra ? 1 : 0), config.lotSize),
    });
  }
  if (market && legs.some((leg) => isPastMarket(leg.price, market))) return { legs: [], refusal: 'wrongSide' };
  return { legs, refusal: null };
}

/** Travel right of the start that picks Scale, however near the price axis the drag began. */
const SCALE_TRAVEL = PARTIAL_BRACKET_MARKER_INTERVAL / 2;
const MIN_SCALE_TRAVEL = 16;

/**
 * Whether a drag sits on the Scale button, one band right of 100%. `travelRight` is the room from
 * the start to the chart's outer edge: the finger may cross the price axis. Where even that is
 * short of the full travel, less will do, but only sideways, so a drifting TP/SL never lands here.
 */
export function isBracketScaleSelected(deltaX: number, deltaY: number, travelRight: number): boolean {
  'worklet';
  if (travelRight >= SCALE_TRAVEL) return deltaX >= SCALE_TRAVEL;
  return deltaX >= Math.max(MIN_SCALE_TRAVEL, travelRight / 2) && deltaX > Math.abs(deltaY);
}

export interface BracketScaleGrabber {
  count: number;
  centerX: number;
}

/** The count grabbers in one row around `anchorX`, moved as a piece to stay inside the pane. */
export function resolveBracketScaleGrabbers(
  anchorX: number,
  left: number,
  right: number,
  spacing: number,
): BracketScaleGrabber[] {
  'worklet';
  const last = BRACKET_SCALE_COUNTS.length - 1;
  const gap = Math.max(1, Math.min(spacing, (right - left) / (last + 1)));
  const half = (gap * last) / 2;
  const center = Math.max(left + gap / 2 + half, Math.min(right - gap / 2 - half, anchorX));
  const grabbers: BracketScaleGrabber[] = [];
  for (let index = 0; index <= last; index += 1) {
    grabbers.push({ count: BRACKET_SCALE_COUNTS[index], centerX: center - half + gap * index });
  }
  return grabbers;
}
