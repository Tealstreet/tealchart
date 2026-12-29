import type { FunctionDeclaration, Statement } from './parser/ast';

import { beforeEach, describe, expect, it, vi } from 'vitest';

const parsed = vi.hoisted(() => ({ count: 0 }));

vi.mock('./parser/parser', async (importOriginal) => {
  const original = await importOriginal<typeof import('./parser/parser')>();
  return {
    ...original,
    parse: (...args: Parameters<typeof original.parse>) => {
      parsed.count += 1;
      return original.parse(...args);
    },
  };
});

// What each bundled source exports, in order. Color has no source: it runs on built-in functions only.
const EXPORTS: Record<string, string> = {
  'LibraryCOT/5': 'getCFTCCode COTTickerid requestCommitmentOfTraders',
  'RelativeValue/3': 'calcCumulativeSeries averageAtTime averageAtTime',
  'TechnicalRating/1': 'calcRatingAll countRising ratingStatus',
  'ValueAtTime/2':
    'Data getArrayFromString periodToTimestamp collectData method valueAtTime valueAtTime method ' +
    'valueAtTimeOffset valueAtTimeOffset method valueAtPeriodOffset valueAtPeriodOffset getDataAtTimes ' +
    'getDataAtTimeOffsets getDataAtPeriodOffsets',
  'ta/1': 'cagr',
  'ta/4':
    'aroon cagr coppock dema dema2 dm donchian ema2 eom frama ft ht ichimoku ift kvo pzo rms rwi stc ' +
    'stochFull stochRsi supertrend szo t3 t3Alt tema tema2 trima trix uo vhf vi vzo williamsFractal wpo ' +
    'allTimeHigh allTimeLow trima2',
  'ta/7':
    'ao aroon atr2 cagr changePercent coppock dema dema2 dm donchian ema2 eom frama ft highestSince ht ' +
    'ichimoku ift kvo lowestSince pzo relativeVolume rma2 rms rwi stc stochFull stochRsi supertrend ' +
    'supertrend2 szo t3 t3Alt tema tema2 trima trix uo vhf vi vStop vStop2 vzo williamsFractal wpo',
  'ta/8':
    'ao aroon atr2 cagr changePercent coppock dema dema2 dm donchian ema2 eom frama ft highestSince ht ' +
    'ichimoku ift kvo lowestSince pzo relativeVolume rma2 rms rwi stc stochFull stochRsi supertrend ' +
    'supertrend2 szo t3 t3Alt tema tema2 trima trix uo vhf vi vStop vStop2 vzo williamsFractal wpo ' +
    'requestUpAndDownVolume requestVolumeDelta',
  'ta/9':
    'ao aroon atr2 cagr changePercent coppock dema dema2 dm donchian ema2 eom frama ft highestSince ht ' +
    'ichimoku ift kvo lowestSince pzo relativeVolume rma2 rms rwi stc stochFull stochRsi supertrend ' +
    'supertrend2 szo t3 t3Alt tema tema2 trima trix uo vhf vi vStop vStop2 vzo williamsFractal wpo ' +
    'requestUpAndDownVolume requestVolumeDelta',
  'ta/10':
    'ao aroon atr2 cagr changePercent coppock dema ema2 dema2 dm donchian eom frama ft highestSince ht ' +
    'ichimoku ift kvo lowestSince pzo relativeVolume requestUpAndDownVolume requestVolumeDelta rma2 rms ' +
    'rwi stc stochFull stochRsi supertrend supertrend2 t3 t3Alt tema tema2 trima trix szo uo vhf vi vStop ' +
    'vStop2 vzo williamsFractal wpo',
  'ta/12':
    'ao aroon atr2 cagr changePercent coppock dema dema2 dm donchian ema2 eom frama ft highestSince ht ' +
    'ichimoku ift kvo lowestSince pzo relativeVolume rma2 rms rwi stc stochFull stochRsi supertrend ' +
    'supertrend2 szo t3 t3Alt tema tema2 trima trix uo vhf vi vStop vStop2 vzo williamsFractal wpo ' +
    'requestUpAndDownVolume requestVolumeDelta chandelier chandelier2 er kama macd2 pmo ppo ppo2 specialK ' +
    'ulcerIndex',
  'ta/14':
    'ao aroon atr2 cagr changePercent coppock dema dema2 dm donchian ema2 eom frama ft highestSince ht ' +
    'ichimoku ift kvo lowestSince pzo relativeVolume rma2 rms rwi stc stochFull stochRsi supertrend ' +
    'supertrend2 szo t3 t3Alt tema tema2 trima trix uo vhf vi vStop vStop2 vzo williamsFractal wpo ' +
    'requestUpAndDownVolume requestVolumeDelta chandelier chandelier2 er kama macd2 pmo ppo ppo2 specialK ' +
    'ulcerIndex',
  'ZigZag/6': 'Settings Point Pivot ZigZag lastPivot update newInstance method lastPivot method update',
  'ZigZag/7': 'Settings Pivot ZigZag lastPivot update newInstance method lastPivot method update',
  'ZigZag/8': 'Settings Pivot ZigZag lastPivot update newInstance method lastPivot method update',
  'ZigZag/9': 'Settings Pivot ZigZag lastPivot update newInstance method lastPivot method update',
};

function exportedName(statement: Statement): string[] {
  if (!('exported' in statement) || !statement.exported) return [];
  const { isMethod, name } = statement as FunctionDeclaration;
  return [isMethod ? `method ${name.name}` : name.name];
}

describe('bundled TradingView libraries', () => {
  beforeEach(() => {
    vi.resetModules();
    parsed.count = 0;
  });

  it('parses none of them when the package is loaded', async () => {
    const { parse } = await import('./index');
    expect(parsed.count).toBe(0);

    parse('//@version=6\nindicator("counted")');
    expect(parsed.count).toBe(1);
  });

  it('parses one on its first use only, and shares it between the versions that have the same source', async () => {
    const { getOfficialTradingViewLibrary } = await import('./officialTradingViewLibraries');
    const first = getOfficialTradingViewLibrary('TradingView/ta/12')?.program;
    expect(first?.body.length).toBeGreaterThan(0);
    expect(parsed.count).toBe(1);

    expect(getOfficialTradingViewLibrary('TradingView/ta/12')?.program).toBe(first);
    expect(getOfficialTradingViewLibrary('TradingView/ta/14')?.program).toBe(first);
    expect(parsed.count).toBe(1);

    getOfficialTradingViewLibrary('TradingView/Color/2');
    getOfficialTradingViewLibrary('TradingView/ta/3');
    expect(parsed.count).toBe(1);
  });

  // A broken source no longer fails when the package is loaded, so this is what catches it.
  it('can parse every one of them', async () => {
    const { getOfficialTradingViewLibrary } = await import('./officialTradingViewLibraries');
    const exported = Object.keys(EXPORTS).map((path) => [
      path,
      getOfficialTradingViewLibrary(`TradingView/${path}`)?.program?.body.flatMap(exportedName).join(' '),
    ]);
    expect(Object.fromEntries(exported)).toEqual(EXPORTS);
    expect(parsed.count).toBe(12);
  });
});
