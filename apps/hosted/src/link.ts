/** The address of a view, such as `/?market=ETH&interval=15m`. Several charts repeat both, in their order. */

const MINUTES = /^\d+$/;
const LONGER = /^(\d*)([DWM])$/;

/** `15` is `15m`, `60` is `1h` and `1D` is `1d`. Only months have a capital letter, to tell them from minutes. */
export function intervalOfResolution(resolution: string): string {
  if (MINUTES.test(resolution)) {
    const minutes = Number(resolution);
    return minutes % 60 === 0 ? `${minutes / 60}h` : `${minutes}m`;
  }
  const [, count, unit] = resolution.match(LONGER) ?? [];
  if (!unit) return resolution;
  return `${count || 1}${unit === 'M' ? unit : unit.toLowerCase()}`;
}

/** Nothing for a text that is no interval, or a longer one than a year. */
export function resolutionOfInterval(interval: string): string | undefined {
  const [, digits, unit] = interval.match(/^([1-9]\d{0,3})([mhdwM])$/) ?? [];
  const count = Number(digits);
  const most = { m: 1_440, h: 24, d: 365, w: 52, M: 12 }[unit];
  if (!most || count > most) return undefined;
  if (unit === 'm') return `${count}`;
  if (unit === 'h') return `${count * 60}`;
  return `${count}${unit.toUpperCase()}`;
}

/** Whether a chart can show candles of this length. */
export const isResolution = (resolution: unknown): resolution is string =>
  typeof resolution === 'string' && resolutionOfInterval(intervalOfResolution(resolution)) !== undefined;

/** A part is missing if the link does not have it, or has something that makes no sense. */
export interface LinkedView {
  marketId?: string;
  resolution?: string;
}

const MOST_CHARTS = 4;

export function readLink(query: string): LinkedView[] {
  const parameters = new URLSearchParams(query);
  const markets = parameters.getAll('market');
  const intervals = parameters.getAll('interval');
  return Array.from({ length: Math.min(Math.max(markets.length, intervals.length), MOST_CHARTS) }, (_, index) => ({
    marketId: markets[index] || undefined,
    resolution: resolutionOfInterval(intervals[index] ?? ''),
  }));
}

export function writeLink(views: readonly Required<LinkedView>[]): string {
  const parts = views.map(({ marketId, resolution }) => {
    // A slash may stand in a query as it is, and `HYPE/USDC` reads better than `HYPE%2FUSDC`.
    const market = encodeURIComponent(marketId).replaceAll('%2F', '/');
    return `market=${market}&interval=${intervalOfResolution(resolution)}`;
  });
  return `?${parts.join('&')}`;
}

const LONGEST_NAME = 24;

/** A name from a link as the page may show it. Somebody else has written it, and it must not pass for a text of ours. */
export function quoted(name: string): string {
  // Also without the marks that are not seen, for example those that turn the direction of a text.
  const letters = [...name.replace(/\p{C}/gu, '')];
  return `"${letters.length > LONGEST_NAME ? `${letters.slice(0, LONGEST_NAME).join('')}…` : letters.join('')}"`;
}
