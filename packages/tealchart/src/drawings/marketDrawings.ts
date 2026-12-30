/** Which market owns which drawings in a layout. Shared by the web and native charts (TEAL-859). */

import type { ChartSettings } from '../state/chartState';
import type { UserDrawing } from './types';

import { createUserDrawingId } from './drawingId';
import { deserializeUserDrawingStateFromLayout } from './serialization';

export const normalizeMarketSymbol = (symbol: string): string => {
  const separator = symbol.indexOf(':');
  return separator === -1 ? symbol : `${symbol.slice(0, separator).toUpperCase()}${symbol.slice(separator)}`;
};

export const getSourceVenue = (source: string | undefined): string | undefined =>
  source?.trim()
    .replace(/:live$/i, '')
    .replace(/:testnet$/i, '-TESTNET')
    .replaceAll(':', '%3A')
    .toUpperCase() || undefined;

/** A bare symbol under the venue its feed reports; undefined when either is unknown. */
export const getSourceMarketSymbol = (request: string, source: string | undefined): string | undefined => {
  if (request.includes(':') || !request.trim()) return undefined;
  const venue = getSourceVenue(source);
  return venue ? `${venue}:${request}` : undefined;
};

const getBareSymbol = (market: string): string | undefined => market.split(':')[1] || undefined;

/** A bare symbol is that ticker on any venue. Two symbols with different venues are two markets. */
export const isSameMarket = (a: string, b: string): boolean =>
  a.includes(':') && b.includes(':')
    ? normalizeMarketSymbol(a) === normalizeMarketSymbol(b)
    : (getBareSymbol(a) ?? a) === (getBareSymbol(b) ?? b);

/** Keeps every drawing in `kept`, then appends the others whose ids are new. */
export const mergeDrawings = (kept: readonly UserDrawing[], added: readonly UserDrawing[]): UserDrawing[] => {
  const ids = new Set(kept.map(({ id }) => id));
  return [...kept, ...added.filter(({ id }) => !ids.has(id))];
};

/** Tells a drawing loaded again from a different one that took the same id. */
export const getDrawingKey = ({ id, createdAt }: UserDrawing): string => `${id}@${createdAt}`;

/**
 * Prepares drawings made before a layout loaded to join the ones it holds, on any market. Drawings
 * it already has are left out. A different one with a taken id gets a fresh id.
 */
export const renewTakenIds = (
  added: readonly UserDrawing[],
  held: readonly UserDrawing[],
): { drawings: UserDrawing[]; renewed: Map<string, string> } => {
  const heldMade = new Map(held.map(({ id, createdAt }) => [id, createdAt]));
  const renewed = new Map<string, string>();
  const drawings = added
    .filter(({ id, createdAt }) => {
      const made = heldMade.get(id);
      return made === undefined || (made && createdAt && made !== createdAt);
    })
    .map((drawing) => {
      if (!heldMade.has(drawing.id)) return drawing;
      const id = createUserDrawingId();
      renewed.set(drawing.id, id);
      return { ...drawing, id };
    });
  return { drawings, renewed };
};

/** Adds to a market's stored drawings, which win over an added drawing with the same id. */
export const addMarketDrawings = (
  markets: Map<string, UserDrawing[]>,
  market: string,
  drawings: readonly UserDrawing[],
): void => {
  const merged = mergeDrawings(markets.get(market) ?? [], drawings);
  if (merged.length > 0) markets.set(market, merged);
};

/** Removes and returns a market's drawings, claiming any still waiting for a venue. */
export const takeMarketDrawings = (markets: Map<string, UserDrawing[]>, market: string): UserDrawing[] => {
  const drawings = markets.get(market) ?? [];
  markets.delete(market);
  const bareSymbol = getBareSymbol(market);
  const unclaimed = bareSymbol ? markets.get(bareSymbol) : undefined;
  if (!bareSymbol || !unclaimed) return drawings;
  markets.delete(bareSymbol);
  return mergeDrawings(drawings, unclaimed);
};

interface DrawingCopy {
  drawing: UserDrawing;
  /** Where this copy is filed; the owner for the top level. */
  market: string;
  source: 'owned' | 'other' | 'top';
}

/**
 * Tells copies of one drawing from different drawings with one id, by creation time. The first
 * drawing keeps the id. The others get one built from the creation time, so every read agrees.
 */
const separateSharedIds = (copies: readonly DrawingCopy[]): Map<string, DrawingCopy[]> => {
  const made = new Map<string, number>();
  for (const { id, createdAt } of copies.map(({ drawing }) => drawing)) if (!made.get(id)) made.set(id, createdAt);
  const byId = new Map<string, DrawingCopy[]>();
  for (const copy of copies) {
    const { createdAt } = copy.drawing;
    let { id } = copy.drawing;
    // No creation time (0) cannot tell them apart, so they count as one drawing.
    while (createdAt && made.get(id) && made.get(id) !== createdAt) id += `_${createdAt.toString(36)}`;
    if (!made.get(id)) made.set(id, createdAt);
    byId.set(id, [...(byId.get(id) ?? []), copy]);
  }
  return byId;
};

const lastEdited = (copies: readonly DrawingCopy[]): DrawingCopy =>
  copies.reduce((last, copy) => (copy.drawing.updatedAt > last.drawing.updatedAt ? copy : last));

/** Every market's drawings, each under one market and one id, and the ids the top level's drawings have there. */
const resolveLayoutDrawings = (
  settings: Pick<ChartSettings, 'symbol' | 'userDrawingState' | 'marketDrawings'>,
  ownerMarket: string,
): { markets: Map<string, UserDrawing[]>; topLevelIds: Set<string> } => {
  const entries = Object.entries(settings.marketDrawings ?? {}).map(([symbol, value]) => {
    const owned = isSameMarket(symbol, settings.symbol) || isSameMarket(symbol, ownerMarket);
    return {
      symbol,
      owned,
      drawings: deserializeUserDrawingStateFromLayout({ drawings: value })?.drawings ?? [],
      // A bare owner has no venue to give a venue's drawings, so they stay where they are.
      market: owned && !symbol.includes(':') ? ownerMarket : normalizeMarketSymbol(symbol),
    };
  });
  // Stores reorder the map, so its order says nothing. Older builds carry drawings along, so the
  // entry with fewer is likelier to be where a shared one was drawn. The symbol only breaks ties.
  entries.sort(
    (a, b) =>
      Number(b.owned) - Number(a.owned) ||
      Number(b.symbol.includes(':')) - Number(a.symbol.includes(':')) ||
      a.drawings.length - b.drawings.length ||
      (a.symbol < b.symbol ? -1 : 1),
  );
  const topLevel = deserializeUserDrawingStateFromLayout(settings.userDrawingState)?.drawings ?? [];
  const byId = separateSharedIds([
    ...entries.flatMap(({ drawings, market, owned }) =>
      drawings.map((drawing): DrawingCopy => ({ drawing, market, source: owned ? 'owned' : 'other' })),
    ),
    // Last, so a drawing another market already holds is not shown under the owner too.
    ...topLevel.map((drawing): DrawingCopy => ({ drawing, market: ownerMarket, source: 'top' })),
  ]);

  const topLevelOrder = new Map(topLevel.map((drawing, index) => [drawing, index]));
  const markets = new Map<string, UserDrawing[]>();
  const topLevelIds = new Set<string>();
  const resolved = [...byId].map(([id, copies]) => {
    const top = copies.filter(({ source }) => source === 'top');
    const filed = copies.filter(({ source }) => source !== 'top');
    if (top.length > 0) topLevelIds.add(id);
    const ownerCopy = filed.find(({ source }) => source === 'owned');
    const { market } = ownerCopy ?? lastEdited(filed.length > 0 ? filed : top);
    // On the owner's market the newest save wins, not the last edit: an undo brings back an older
    // edit time, and device clocks differ. Elsewhere the top level may be a stale carried copy.
    const { drawing } = ownerCopy ? (top[0] ?? ownerCopy) : lastEdited([...top, ...filed]);
    const createdAt = copies.find((copy) => copy.drawing.createdAt)?.drawing.createdAt ?? 0;
    const shownFirst = market === ownerMarket && top[0] ? topLevelOrder.get(top[0].drawing) : undefined;
    return { market, drawing: { ...drawing, id, createdAt }, order: shownFirst ?? topLevel.length };
  });
  // The owner's drawings keep their top-level order, and those only in an entry follow.
  resolved.sort((a, b) => a.order - b.order);
  for (const { market, drawing } of resolved) {
    const drawings = markets.get(market);
    if (drawings) drawings.push(drawing);
    else markets.set(market, [drawing]);
  }
  return { markets, topLevelIds };
};

/**
 * The one reader of a stored layout. A chart never files the owner's own market in
 * `marketDrawings`; an entry for it comes from a save that does not track markets. The rules are
 * in CLAUDE.md.
 */
export const readLayoutDrawings = (
  settings: Pick<ChartSettings, 'symbol' | 'userDrawingState' | 'marketDrawings'>,
  ownerMarket: string = normalizeMarketSymbol(settings.symbol),
): Map<string, UserDrawing[]> => resolveLayoutDrawings(settings, ownerMarket).markets;

/**
 * Adds the drawings of a stored layout's other markets to settings that do not track them.
 * A stored layout without `marketDrawings` never recorded owners, so there is nothing to keep apart.
 */
export const keepStoredMarketDrawings = (settings: ChartSettings, stored: ChartSettings): ChartSettings => {
  if (!stored.marketDrawings) return settings;
  const market = normalizeMarketSymbol(settings.symbol);
  const owner = normalizeMarketSymbol(stored.symbol);
  const sameMarket = isSameMarket(market, owner);
  const readOwner = sameMarket && market.includes(':') ? market : owner;
  const { markets: kept, topLevelIds } = resolveLayoutDrawings(stored, readOwner);
  if (sameMarket) {
    // The settings are the latest word only on the top-level drawings they replace.
    const unseen = (kept.get(readOwner) ?? []).filter(({ id }) => !topLevelIds.has(id));
    kept.set(readOwner, unseen);
  }

  // Read together, so a drawing in the settings never shares an id with a different stored one.
  const next = resolveLayoutDrawings({ ...settings, marketDrawings: Object.fromEntries(kept) }, market);
  const own = takeMarketDrawings(next.markets, market);
  // What the host has not seen stays in the map. In its top level, the next save would delete it.
  const drawings = own.filter(({ id }) => next.topLevelIds.has(id));
  addMarketDrawings(
    next.markets,
    market,
    own.filter(({ id }) => !next.topLevelIds.has(id)),
  );
  const marketDrawings = Object.fromEntries(next.markets);
  // What this version cannot read is copied as stored, so it survives the rewrite.
  for (const [symbol, value] of Object.entries(stored.marketDrawings)) {
    const key = normalizeMarketSymbol(symbol);
    if (!Array.isArray(value)) marketDrawings[key] ??= value;
    else {
      const unreadable = value.filter(
        (drawing) => !deserializeUserDrawingStateFromLayout({ drawings: [drawing] })?.drawings.length,
      );
      const entry = [...(marketDrawings[key] ?? []), ...unreadable];
      if (entry.length > 0 || value.length === 0) marketDrawings[key] = entry;
    }
  }
  const { userDrawingState } = settings;
  return { ...settings, marketDrawings, userDrawingState: userDrawingState && { ...userDrawingState, drawings } };
};
