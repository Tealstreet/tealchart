import type { Market } from './feed/types';

export interface MarketFilter {
  kind?: Market['kind'];
  /** Who runs the market, when it is not the exchange itself. */
  venue?: string;
}

/** Markets whose name has every word of the text. Those whose name starts with it come first, otherwise the order stays. */
export function searchMarkets<T extends Market>(
  markets: readonly T[],
  text: string,
  { kind, venue: wanted }: MarketFilter = {},
): T[] {
  const words = text
    .toLowerCase()
    .split(/[\s:]+/)
    .filter(Boolean);
  const found = markets.filter((market) => {
    const { venue = '', name } = market;
    const searched = `${venue} ${name} ${market.kind}`.toLowerCase();
    return (
      (!kind || market.kind === kind) && (!wanted || venue === wanted) && words.every((word) => searched.includes(word))
    );
  });
  const rank = ({ name }: T) => {
    const lower = name.toLowerCase();
    if (lower === words[0]) return 0;
    return lower.startsWith(words[0]) ? 1 : 2;
  };
  return words.length ? found.sort((a, b) => rank(a) - rank(b)) : found;
}
