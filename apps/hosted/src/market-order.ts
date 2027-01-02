import type { MarketQuote } from './feed/types';

export type SortKey = 'name' | 'price' | 'dayChangePercent' | 'dayVolumeUsd';

/** Names from A to Z, numbers from the largest, or the other way round. What has no number comes last either way. */
export function sortMarkets(markets: readonly MarketQuote[], key: SortKey, isReversed: boolean): MarketQuote[] {
  const direction = isReversed ? -1 : 1;
  return [...markets].sort((a, b) => {
    if (key === 'name') return direction * a.name.localeCompare(b.name, 'en');
    const [left, right] = [a[key], b[key]];
    if (Number.isNaN(left) || Number.isNaN(right)) return Number(Number.isNaN(left)) - Number(Number.isNaN(right));
    return direction * (right - left);
  });
}
