/** The address of a view, such as `/?market=ETH&interval=15m`. */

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

export interface Link {
  marketId?: string;
  resolution?: string;
}

export function readLink(query: string): Link {
  const parameters = new URLSearchParams(query);
  return {
    marketId: parameters.get('market') || undefined,
    resolution: resolutionOfInterval(parameters.get('interval') ?? ''),
  };
}

export function writeLink({ marketId, resolution }: Required<Link>): string {
  // A slash may stand in a query as it is, and `HYPE/USDC` reads better than `HYPE%2FUSDC`.
  const market = encodeURIComponent(marketId).replaceAll('%2F', '/');
  return `?market=${market}&interval=${intervalOfResolution(resolution)}`;
}
