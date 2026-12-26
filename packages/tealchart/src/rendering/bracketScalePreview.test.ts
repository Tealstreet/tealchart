import { describe, expect, it } from 'vitest';

import { resolveBracketScaleSummary } from './bracketScalePreview';

describe('resolveBracketScaleSummary', () => {
  const input = {
    side: 'tp' as const,
    config: { size: 1, lotSize: 0.01, tickSize: 0.5 },
    positionData: { entryPrice: 100, notional: 100, isLong: true },
    firstPrice: 90,
    drag: { count: 2, price: 95 },
  };

  it('allows a take profit on the losing side of entry while the market is below it', () => {
    expect(resolveBracketScaleSummary({ ...input, marketPrice: 80 })).toMatchObject({ refused: false, prices: [90, 95] });
  });

  it('says why while dragging, in the words of the host', () => {
    expect(resolveBracketScaleSummary({ ...input, marketPrice: 92 })).toEqual({
      refused: true,
      prices: [95],
      sections: ['TP Scale', 'Would trigger immediately'],
    });
    const config = { ...input.config, labels: { wrongSide: 'Past market' } };
    expect(resolveBracketScaleSummary({ ...input, config, marketPrice: 92 }).sections).toEqual(['TP Scale', 'Past market']);
  });
});
