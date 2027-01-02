import type { Market } from './feed/types';

export interface MarketFilter {
  kind?: Market['kind'];
  /** As `placeOf` names it. */
  place?: string;
}

/** Who runs a market: the exchange, or somebody else on it. */
export const placeOf = ({ exchange, venue }: Market): string => (venue ? `${exchange} ${venue}` : exchange);

/** Markets whose name has every word of the text. Those whose name starts with it come first, otherwise the order stays. */
export function searchMarkets<T extends Market>(markets: readonly T[], text: string, { kind, place }: MarketFilter = {}): T[] {
  const words = text.toLowerCase().split(/[\s:]+/).filter(Boolean); // prettier-ignore
  const found = markets.filter((market) => {
    const searched = `${placeOf(market)} ${market.name} ${market.kind}`.toLowerCase();
    return (!kind || market.kind === kind) && (!place || placeOf(market) === place) && words.every((word) => searched.includes(word));
  });
  const rank = ({ name }: T) => {
    const lower = name.toLowerCase();
    if (lower === words[0]) return 0;
    return lower.startsWith(words[0]) ? 1 : 2;
  };
  return words.length ? found.sort((a, b) => rank(a) - rank(b)) : found;
}
