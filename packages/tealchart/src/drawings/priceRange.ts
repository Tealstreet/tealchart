import type { UserDrawingAnchor } from './types';

export interface UserDrawingPriceRangeMetrics {
  delta: number;
  percent: number | null;
  label: string;
}

function formatSignedNumber(value: number): string {
  const normalized = Object.is(value, -0) ? 0 : value;
  const rounded = Number(normalized.toFixed(2));
  const finalValue = Object.is(rounded, -0) ? 0 : rounded;
  const sign = finalValue > 0 ? '+' : '';
  return `${sign}${finalValue.toFixed(2)}`;
}

export function resolveUserDrawingPriceRangeMetrics(
  startPrice: number,
  endPrice: number,
): UserDrawingPriceRangeMetrics {
  const delta = endPrice - startPrice;
  // A change from a zero or negative base (indicator panes) has no meaningful percent: -10 -> -20 is not +100%.
  const percent = startPrice > 0 ? (delta / startPrice) * 100 : null;
  const deltaLabel = formatSignedNumber(delta);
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
): UserDrawingPriceRangeMetrics {
  return resolveUserDrawingPriceRangeMetrics(first.price, second.price);
}
