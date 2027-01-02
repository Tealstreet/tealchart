import type { Listing, MarketQuote } from './types';
import { FeedError } from './ask';

/** One list that did not load must not hide the others. Fails only if none did. */
export function joinLists(names: string[], results: PromiseSettledResult<MarketQuote[]>[]): Listing {
  const reasonOf = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason));
  const markets = results.flatMap((result) => (result.status === 'fulfilled' ? result.value : []));
  const problems = results.flatMap((result, index) =>
    result.status === 'rejected' ? { name: names[index], reason: reasonOf(result.reason) } : [],
  );
  if (problems.length && problems.length === results.length) throw new FeedError(problems[0].reason);
  return { markets, problems: problems.map(({ name, reason }) => `${name} did not load. ${reason}`) };
}
