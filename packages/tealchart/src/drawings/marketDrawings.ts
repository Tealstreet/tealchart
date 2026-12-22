/** Which market owns which drawings in a layout. Shared by the web and native charts (TEAL-859). */

import type { ChartSettings } from '../state/chartState';
import type { UserDrawing } from './types';

import { createUserDrawingState } from './input';
import { deserializeUserDrawingStateFromLayout } from './serialization';

export const normalizeMarketSymbol = (symbol: string): string => {
  const separator = symbol.indexOf(':');
  return separator === -1 ? symbol : `${symbol.slice(0, separator).toUpperCase()}${symbol.slice(separator)}`;
};

const getBareSymbol = (market: string): string | undefined => market.split(':')[1] || undefined;

/** Keeps every drawing in `kept`, then appends the others whose ids are new. */
export const mergeDrawings = (kept: readonly UserDrawing[], added: readonly UserDrawing[]): UserDrawing[] => {
  const ids = new Set(kept.map(({ id }) => id));
  return [...kept, ...added.filter(({ id }) => !ids.has(id))];
};

export const readMarketDrawings = (stored: ChartSettings['marketDrawings']): Map<string, UserDrawing[]> => {
  const result = new Map<string, UserDrawing[]>();
  for (const [symbol, value] of Object.entries(stored ?? {})) {
    const drawings = deserializeUserDrawingStateFromLayout({ drawings: value })?.drawings ?? [];
    addMarketDrawings(result, normalizeMarketSymbol(symbol), drawings);
  }
  return result;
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

/** Every market's drawings in a layout, with the top-level ones under the market that owns them. */
export const readLayoutDrawings = (
  settings: Pick<ChartSettings, 'symbol' | 'userDrawingState' | 'marketDrawings'>,
  ownerMarket: string = normalizeMarketSymbol(settings.symbol),
): Map<string, UserDrawing[]> => {
  const markets = readMarketDrawings(settings.marketDrawings);
  // A layout saved under its qualified market is the latest word on that market.
  if (normalizeMarketSymbol(settings.symbol) === ownerMarket) markets.delete(ownerMarket);
  const saved = deserializeUserDrawingStateFromLayout(settings.userDrawingState);
  addMarketDrawings(markets, ownerMarket, saved?.drawings ?? []);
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
  const markets = readLayoutDrawings(stored);
  // Copied as stored, so a drawing this version cannot read survives the rewrite.
  const others = Object.fromEntries(
    Object.entries(stored.marketDrawings).filter(
      ([symbol]) => ![market, owner].includes(normalizeMarketSymbol(symbol)),
    ),
  );
  const owned = markets.get(owner);
  if (owner !== market && owned) others[owner] = owned;
  // The settings are the latest word on the market the layout was last saved for, and only on that one.
  const unseen = owner === market ? [] : (markets.get(market) ?? []);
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
