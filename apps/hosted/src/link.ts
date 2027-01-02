/** The address of a view, such as `/?market=ETH&interval=15m`. Several charts repeat both, in their order. */

const MINUTES = /^\d+$/;
const LONGER = /^(\d*)([SDWM])$/;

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
  const [, digits, unit] = interval.match(/^([1-9]\d{0,3})([smhdwM])$/) ?? [];
  const count = Number(digits);
  const most = { s: 59, m: 1_440, h: 24, d: 365, w: 52, M: 12 }[unit];
  if (!most || count > most) return undefined;
  if (unit === 'm') return `${count}`;
  if (unit === 'h') return `${count * 60}`;
  return `${count}${unit.toUpperCase()}`;
}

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
    // Slash and colon may stand in a query as they are, and `OKX:BTC` reads better than `OKX%3ABTC`.
    const market = encodeURIComponent(marketId).replaceAll('%2F', '/').replaceAll('%3A', ':');
    return `market=${market}&interval=${intervalOfResolution(resolution)}`;
  });
  return `?${parts.join('&')}`;
}
