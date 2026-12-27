import { describe, expect, it, vi } from 'vitest';

import { nativePlotHarness, testBars, testPlot } from '../../test/nativePlotPaintHarness';
import { getNativeOffsetPlotBars } from './nativeOffsetPlotBars';

vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  useMemo: <T,>(factory: () => T) => factory(),
}));
describe('native offset source windows', () => {
  it('retains shifted source bars outside the raw visible slice', () => {
    const paths = nativePlotHarness([testPlot({ offset: 2 })], false, testBars.slice(2)).paths();
    expect(paths[0].path.moveTo).toHaveBeenCalledWith(200, 180);
  });

  const targets = (visible: typeof testBars, offset: number, start: number, end: number) =>
    getNativeOffsetPlotBars(testBars, visible, offset, start, end).map((bar) => [bar.sourceIndex, bar.time]);

  it('keeps the newest bars shifted past the last candle while candles are in view', () => {
    expect(targets(testBars, 2, 0, 8000)).toEqual([
      [0, 2000],
      [1, 3000],
      [2, 4000],
      [3, 5000],
      [4, 6000],
    ]);
  });

  it('keeps the oldest bars shifted before the first candle', () => {
    expect(targets(testBars, -2, -4000, 4000)[0]).toEqual([0, -2000]);
  });

  it('draws nothing past the window when the last candle is out of view', () => {
    // Candles 0-2 are the window's bars; only sources landing on or before them are kept.
    expect(targets(testBars.slice(0, 3), 1, 0, 1000).map(([, time]) => time)).toEqual([1000, 2000]);
    // A large offset stays inside the window plus its overscan, never the whole shift.
    expect(targets(testBars, 2, 0, 2500).map(([, time]) => time)).toEqual([2000, 3000, 4000, 5000]);
  });
});
