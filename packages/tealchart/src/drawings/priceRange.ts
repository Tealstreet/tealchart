import type { UserDrawingAnchor } from './types';

import { getDecimalPlacesFromPrecision } from '../state/chartState';

export interface UserDrawingPriceRangeMetrics {
  delta: number;
  percent: number | null;
  label: string;
}

/** The decimals a drawing's price labels show: those of the market's price step, or two without it. */
export function resolveUserDrawingPriceDecimals(pricePrecision?: number): number {
  return pricePrecision ? getDecimalPlacesFromPrecision(pricePrecision) : 2;
}

function formatSignedNumber(value: number, decimals = 2): string {
  const normalized = Object.is(value, -0) ? 0 : value;
  const rounded = Number(normalized.toFixed(decimals));
  const finalValue = Object.is(rounded, -0) ? 0 : rounded;
  const sign = finalValue > 0 ? '+' : '';
  return `${sign}${finalValue.toFixed(decimals)}`;
}

export function resolveUserDrawingPriceRangeMetrics(
  startPrice: number,
  endPrice: number,
  pricePrecision?: number,
): UserDrawingPriceRangeMetrics {
  const delta = endPrice - startPrice;
  // A change from a zero or negative base (indicator panes) has no meaningful percent: -10 -> -20 is not +100%.
  const percent = startPrice > 0 ? (delta / startPrice) * 100 : null;
  const deltaLabel = formatSignedNumber(delta, resolveUserDrawingPriceDecimals(pricePrecision));
  const percentLabel = percent === null ? '' : ` (${formatSignedNumber(percent)}%)`;

  return {
    delta,
    percent,
    label: `${deltaLabel}${percentLabel}`,
  };
}

/**
 * Signed from the first anchor to the second, as TradingView's ruler and range tools read:
 * 100 -> 90 is -10.00 (-10.00%).
 */
export function resolveUserDrawingVisualPriceRangeMetrics(
  first: UserDrawingAnchor,
  second: UserDrawingAnchor,
  pricePrecision?: number,
): UserDrawingPriceRangeMetrics {
  return resolveUserDrawingPriceRangeMetrics(first.price, second.price, pricePrecision);
}
