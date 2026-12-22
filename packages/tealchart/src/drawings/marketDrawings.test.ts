import type { ChartSettings } from '../state/chartState';
import type { TvChartData } from '../transformer/types';
import type { ResolutionString } from '../types';
import type { UserDrawing } from './types';

import { describe, expect, it } from 'vitest';

import { fromTvFormat } from '../transformer/fromTvFormat';
import { toTvFormat } from '../transformer/toTvFormat';
import { createUserDrawingState } from './input';
import { keepStoredMarketDrawings, mergeDrawings, readLayoutDrawings, takeMarketDrawings } from './marketDrawings';

const A = 'BYBITV5:ETHUSDT';
const B = 'BINANCE:BTCUSDT';
const C = 'BINANCE:SOLUSDT';
const line = (id: string): UserDrawing => ({
  id,
  kind: 'horizontalLine',
  paneId: 'main',
  price: 90_000,
  visible: true,
  locked: false,
  createdAt: 1,
  updatedAt: 1,
  style: { lineColor: '#38bdf8', lineWidth: 1, lineStyle: 'solid' },
});
const settings = (symbol: string, top: string[], marketDrawings?: Record<string, UserDrawing[]>): ChartSettings => ({
  symbol,
  interval: '60' as ResolutionString,
  showVolume: true,
  showIndicatorOutputAxisLabels: true,
  volumeHeight: 0.2,
  chartType: 'candle',
  autoScale: true,
  indicators: [],
  userDrawingState: createUserDrawingState({ drawings: top.map(line) }),
  marketDrawings,
  version: 1,
});
const read = (stored: TvChartData, owner?: string) => readLayoutDrawings(fromTvFormat(stored).data, owner);
const ids = (markets: Iterable<[string, UserDrawing[]]>) =>
  Object.fromEntries([...markets].map(([market, drawings]) => [market, drawings.map(({ id }) => id)]));

/** What a shared store does with a save that has no map, as documented in CLAUDE.md. */
function storeOldSave(stored: TvChartData, symbol: string, top: string[], skipsFiled: boolean): TvChartData {
  const previous = fromTvFormat(stored).data;
  const { [previous.symbol]: own = [], ...others } = previous.marketDrawings!;
  const filed = new Set(Object.values(others).flatMap((drawings) => drawings.map(({ id }) => id)));
  const added = (previous.userDrawingState?.drawings ?? []).filter(({ id }) => !skipsFiled || !filed.has(id));
  const map =
    previous.symbol === symbol
      ? previous.marketDrawings
      : { ...others, [previous.symbol]: mergeDrawings(own, added) };
  return toTvFormat(settings(symbol, top, map), 'Layout');
}

describe('reading a layout an older build saved over (TEAL-859)', () => {
  const start = () => toTvFormat(settings(B, ['b1'], { [A]: [line('a1')] }), 'Layout');
  const clean = { [A]: ['a1'], [B]: ['b1'] };

  describe.each([true, false])('when the store skips filed ids: %s', (skipsFiled) => {
    it.each([
      ['once', [A]],
      ['on two markets', [A, C]],
      ['on two markets, the owner last', [C, A]],
      ['on another market and back', [A, B]],
      ['twice on one market', [A, A]],
      ['on two markets without venues', ['ETHUSDT', 'SOLUSDT']],
    ])('gives every drawing back to its market after it saved %s', (_name, symbols) => {
      const stored = symbols.reduce((layout, symbol) => storeOldSave(layout, symbol, ['b1'], skipsFiled), start());
      expect(ids(read(stored))).toEqual(clean);
    });

    it('loses and doubles nothing when it keeps returning to the same markets', () => {
      const stored = [A, B, A, C].reduce((layout, symbol) => storeOldSave(layout, symbol, ['b1'], skipsFiled), start());
      const markets = ids(read(stored));
      expect(Object.values(markets).flat().sort()).toEqual(['a1', 'b1']);
      if (skipsFiled) expect(markets).toEqual(clean);
    });
  });

  it('keeps a drawing the older build added with the market it was made on', () => {
    const stored = storeOldSave(start(), A, ['b1', 'new'], true);
    expect(ids(read(stored))).toEqual({ [A]: ['a1', 'new'], [B]: ['b1'] });
  });

  it('claims a venue for the drawings of a save without one', () => {
    const markets = read(storeOldSave(start(), 'ETHUSDT', ['b1', 'new'], true), A);
    expect(takeMarketDrawings(markets, A).map(({ id }) => id)).toEqual(['a1', 'new']);
    expect(ids(markets)).toEqual({ [B]: ['b1'] });
  });

  it('keeps an owner entry when a host that does not track markets saves next', () => {
    const stored = fromTvFormat(storeOldSave(start(), A, ['b1'], true)).data;
    const next = keepStoredMarketDrawings(settings(A, ['native']), stored);
    expect(ids(readLayoutDrawings(next))).toEqual({ [B]: ['b1'], [A]: ['native', 'a1'] });
  });
});
