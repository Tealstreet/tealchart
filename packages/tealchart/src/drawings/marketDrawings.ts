/** Which market owns which drawings in a layout. Shared by the web and native charts (TEAL-859). */

import type { ChartSettings } from '../state/chartState';
import type { UserDrawing } from './types';

import { createUserDrawingId } from './drawingId';
import { createUserDrawingState } from './input';
import { deserializeUserDrawingStateFromLayout } from './serialization';

export const normalizeMarketSymbol = (symbol: string): string => {
  const separator = symbol.indexOf(':');
  return separator === -1 ? symbol : `${symbol.slice(0, separator).toUpperCase()}${symbol.slice(separator)}`;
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
 * it already has are left out. A different one with a taken id gets a fresh id; held ids never change.
 */
export const renewTakenIds = (
  added: readonly UserDrawing[],
  held: readonly UserDrawing[],
): { drawings: UserDrawing[]; renewed: Map<string, string> } => {
  const heldIds = new Set(held.map(({ id }) => id));
  const heldKeys = new Set(held.map(getDrawingKey));
  const renewed = new Map<string, string>();
  const drawings = added
    .filter((drawing) => !heldKeys.has(getDrawingKey(drawing)))
    .map((drawing) => {
      if (!heldIds.has(drawing.id)) return drawing;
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

/**
 * The one reader of a stored layout: every market's drawings, each drawing under one market.
 *
 * This version never files the owner's own market in `marketDrawings`. An entry for it means a
 * client that does not track markets saved over the layout, so the entry is older than the top
 * level. The rules are in CLAUDE.md.
 */
export const readLayoutDrawings = (
  settings: Pick<ChartSettings, 'symbol' | 'userDrawingState' | 'marketDrawings'>,
  ownerMarket: string = normalizeMarketSymbol(settings.symbol),
): Map<string, UserDrawing[]> => {
  const markets = new Map<string, UserDrawing[]>();
  const filed = new Set<string>();
  const file = (market: string, drawings: readonly UserDrawing[]) => {
    const unfiled = drawings.filter(({ id }) => !filed.has(id));
    for (const { id } of unfiled) filed.add(id);
    addMarketDrawings(markets, market, unfiled);
  };
  const topLevel = deserializeUserDrawingStateFromLayout(settings.userDrawingState)?.drawings ?? [];
  const newest = new Map(topLevel.map((drawing) => [drawing.id, drawing]));
  const entries = Object.entries(settings.marketDrawings ?? {}).map(([symbol, value]) => ({
    symbol,
    drawings: deserializeUserDrawingStateFromLayout({ drawings: value })?.drawings ?? [],
    owned: isSameMarket(symbol, settings.symbol) || isSameMarket(symbol, ownerMarket),
  }));
  // Stores reorder the map, so its order says nothing. Older builds carry drawings along, so the
  // entry with fewer is likelier to be where a shared one was drawn. The symbol only breaks ties.
  entries.sort(
    (a, b) =>
      Number(b.owned) - Number(a.owned) ||
      Number(b.symbol.includes(':')) - Number(a.symbol.includes(':')) ||
      a.drawings.length - b.drawings.length ||
      (a.symbol < b.symbol ? -1 : 1),
  );
  // Between other markets, the copy edited last wins, so a carried copy never undoes an edit.
  const lastEdit = new Map<string, number>();
  for (const { id, updatedAt } of entries.flatMap(({ owned, drawings }) => (owned ? [] : drawings)))
    lastEdit.set(id, Math.max(updatedAt, lastEdit.get(id) ?? updatedAt));
  for (const { symbol, drawings, owned } of entries) {
    // A bare owner has no venue to give a venue's drawings, so they stay where they are.
    const market = owned && !symbol.includes(':') ? ownerMarket : normalizeMarketSymbol(symbol);
    file(
      market,
      owned
        ? drawings.map((drawing) => newest.get(drawing.id) ?? drawing)
        : drawings.filter(({ id, updatedAt }) => updatedAt === lastEdit.get(id)),
    );
  }
  // Last, so a drawing another market already holds is not shown under the owner too.
  file(ownerMarket, topLevel);
  const owned = markets.get(ownerMarket);
  if (owned) {
    const ids = new Set(owned.map(({ id }) => id));
    markets.set(
      ownerMarket,
      mergeDrawings(
        topLevel.filter(({ id }) => ids.has(id)),
        owned,
      ),
    );
  }
  return markets;
};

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
  const markets = readLayoutDrawings(stored, readOwner);
  const own = takeMarketDrawings(markets, sameMarket ? readOwner : market);
  const isInvolved = (symbol: string) => isSameMarket(symbol, market) || isSameMarket(symbol, owner);
  const involved = [...markets].filter(([symbol]) => isInvolved(symbol));
  const claimed = new Set([...own, ...involved.flatMap(([, drawings]) => drawings)].map(({ id }) => id));
  const others = Object.fromEntries(involved);
  for (const [symbol, drawings] of Object.entries(stored.marketDrawings)) {
    // What this version cannot read is copied as stored, so it survives the rewrite.
    if (!isInvolved(symbol)) {
      others[symbol] = Array.isArray(drawings) ? drawings.filter((drawing) => !claimed.has(drawing?.id)) : drawings;
    } else if (Array.isArray(drawings)) {
      const unreadable = drawings.filter(
        (drawing) => !deserializeUserDrawingStateFromLayout({ drawings: [drawing] })?.drawings.length,
      );
      const key = normalizeMarketSymbol(symbol);
      if (unreadable.length > 0) others[key] = [...(others[key] ?? []), ...unreadable];
    }
  }
  // The settings are the latest word only on the top-level drawings they replace.
  const replaced = new Set(sameMarket ? stored.userDrawingState?.drawings.map(({ id }) => id) : []);
  const unseen = own.filter(({ id }) => !replaced.has(id));
  return {
    ...settings,
    marketDrawings: others,
    userDrawingState:
      unseen.length === 0
        ? settings.userDrawingState
        : createUserDrawingState({
            ...settings.userDrawingState,
            drawings: mergeDrawings(settings.userDrawingState?.drawings ?? [], unseen),
          }),
  };
};
