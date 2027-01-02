import type { IndicatorInstance } from '../state/chartState';

import { describe, expect, it } from 'vitest';

import { getIndicatorById } from './builtinIndicators';
import { assignIndicatorPanes } from './indicatorPanes';

const saved = (builtinId: string, extra: Partial<IndicatorInstance> = {}): IndicatorInstance => ({
  id: `${builtinId}_1`,
  name: builtinId,
  builtinId,
  inputs: {},
  isVisible: true,
  createdAt: 1,
  ...extra,
});
const paneIds = (indicators: readonly IndicatorInstance[]) =>
  assignIndicatorPanes(indicators, getIndicatorById).map(({ paneId }) => paneId);

describe('assignIndicatorPanes', () => {
  it('opens old layouts as before: one pane for those that shared, none for those on the price', () => {
    expect(paneIds([saved('ema'), saved('rsi'), saved('macd'), saved('stochastic'), saved('adx', { ownPane: true })])).toEqual(
      [undefined, 'pane:rsi_1', 'pane:macd_1', 'pane:rsi_1', 'pane:adx_1'],
    );
  });

  it('keeps the pane of its opener after that one left', () => {
    const [, stochastic] = assignIndicatorPanes([saved('rsi'), saved('stochastic')], getIndicatorById);
    expect(paneIds([stochastic!])).toEqual(['pane:rsi_1']);
  });

  it('changes nothing the second time', () => {
    const once = assignIndicatorPanes([saved('ema'), saved('rsi'), saved('stochastic')], getIndicatorById);
    const twice = assignIndicatorPanes(once, getIndicatorById);
    expect(twice.every((indicator, index) => indicator === once[index])).toBe(true);
  });

  it('leaves an indicator this chart does not know where it is', () => {
    expect(paneIds([saved('unknown', { paneId: 'pane:x' })])).toEqual(['pane:x']);
  });
});
