import type { UserDrawing, UserDrawingState } from '../drawings';
import type { ChartSettings } from '../state/chartState';

import { useCallback, useEffect, useMemo, useState } from 'react';

import { createUserDrawingState, deserializeUserDrawingStateFromLayout } from '../drawings';
import {
  addMarketDrawings,
  normalizeMarketSymbol,
  readLayoutDrawings,
  readMarketDrawings,
  takeMarketDrawings,
} from '../drawings/marketDrawings';

interface NativeMarketDrawings {
  /** The market that owns the drawings on the chart. */
  market: string;
  others: Record<string, UserDrawing[]>;
}

interface NativeLayoutDrawings {
  marketDrawings?: ChartSettings['marketDrawings'];
  userDrawingState: UserDrawingState;
}

const showMarket = (
  markets: Map<string, UserDrawing[]>,
  market: string,
  preferences: UserDrawingState | undefined,
): { owned: NativeMarketDrawings; state: UserDrawingState } => {
  const drawings = takeMarketDrawings(markets, market);
  return {
    owned: { market, others: Object.fromEntries(markets) },
    state: createUserDrawingState({
      ...preferences,
      drawings,
      selection: null,
      draft: null,
      textEdit: null,
      measure: null,
    }),
  };
};

/**
 * Keeps each market's drawings apart once a layout says who owns them (`marketDrawings`).
 * Layouts without it, such as every layout saved only by native, stay chart-wide.
 */
export function useNativeMarketDrawings({
  replaceUserDrawingState,
  symbol,
  userDrawingState,
}: {
  replaceUserDrawingState: (state?: UserDrawingState | null) => unknown;
  symbol: string;
  userDrawingState: UserDrawingState;
}): {
  applyLayoutDrawings: (settings: ChartSettings, symbol: string) => UserDrawingState | undefined;
  layoutDrawings: NativeLayoutDrawings;
} {
  const [owned, setOwned] = useState<NativeMarketDrawings | null>(null);
  const market = normalizeMarketSymbol(symbol);

  // Computed in render, so a save between a symbol change and the effect below stays consistent.
  const switched = useMemo(() => {
    if (!owned || owned.market === market) return null;
    const markets = readMarketDrawings(owned.others);
    addMarketDrawings(markets, owned.market, userDrawingState.drawings);
    return showMarket(markets, market, userDrawingState);
  }, [market, owned, userDrawingState]);

  useEffect(() => {
    if (!switched) return;
    setOwned(switched.owned);
    replaceUserDrawingState(switched.state);
  }, [replaceUserDrawingState, switched]);

  const applyLayoutDrawings = useCallback(
    (settings: ChartSettings, layoutMarketSymbol: string) => {
      const saved = deserializeUserDrawingStateFromLayout(settings.userDrawingState);
      const shown = settings.marketDrawings
        ? showMarket(readLayoutDrawings(settings), normalizeMarketSymbol(layoutMarketSymbol), saved)
        : null;
      const state = shown?.state ?? settings.userDrawingState;
      setOwned(shown?.owned ?? null);
      replaceUserDrawingState(state);
      return state;
    },
    [replaceUserDrawingState],
  );

  const layoutDrawings = useMemo<NativeLayoutDrawings>(
    () =>
      switched
        ? { marketDrawings: switched.owned.others, userDrawingState: switched.state }
        : { marketDrawings: owned?.others, userDrawingState },
    [owned, switched, userDrawingState],
  );

  return { applyLayoutDrawings, layoutDrawings };
}
