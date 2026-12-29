import type { UserDrawingAnchor, UserDrawingRiskRewardStatsMode } from './types';

import { getDecimalPlacesFromPrecision } from '../state/chartState';
import { DEFAULT_USER_DRAWING_RISK_REWARD_STATS_MODE, normalizeUserDrawingRiskRewardStatsMode } from './types';

export interface UserDrawingRiskRewardMetrics {
  reward: number;
  risk: number;
  ratio: number | null;
  rewardLabel: string;
  riskLabel: string;
  ratioLabel: string;
  /** The target would lose: it is on the loss side of the entry with the stop. */
  targetMisplaced: boolean;
  /** The stop would gain: it is on the profit side of the entry with the target. */
  stopMisplaced: boolean;
}

export interface UserDrawingRiskRewardMetricOptions {
  statsMode?: UserDrawingRiskRewardStatsMode;
  /** The market's price step. Price differences take its decimals, or two without it. */
  pricePrecision?: number;
}

function formatSigned(value: number, decimals = 2): string {
  const prefix = value > 0 ? '+' : '';
  return `${prefix}${value.toFixed(decimals)}`;
}

function positionGain(kind: 'longPosition' | 'shortPosition', from: UserDrawingAnchor, to: UserDrawingAnchor): number {
  return kind === 'longPosition' ? to.price - from.price : from.price - to.price;
}

/**
 * The target is the more profitable level and the stop the other, whichever was clicked first.
 * So with both on one side of the entry, the level marked invalid does not depend on click order either.
 */
export function orderUserDrawingPositionLevels(
  kind: 'longPosition' | 'shortPosition',
  first: UserDrawingAnchor,
  second: UserDrawingAnchor,
): { target: UserDrawingAnchor; stop: UserDrawingAnchor } {
  return positionGain(kind, first, second) > 0 ? { target: second, stop: first } : { target: first, stop: second };
}

export function resolveUserDrawingRiskRewardMetrics(
  kind: 'longPosition' | 'shortPosition',
  entry: UserDrawingAnchor,
  firstLevel: UserDrawingAnchor,
  secondLevel: UserDrawingAnchor,
  options: UserDrawingRiskRewardMetricOptions = {},
): UserDrawingRiskRewardMetrics {
  const { target, stop } = orderUserDrawingPositionLevels(kind, firstLevel, secondLevel);
  const reward = positionGain(kind, entry, target);
  const risk = positionGain(kind, stop, entry);
  const targetMisplaced = reward < 0;
  const stopMisplaced = risk < 0;
  const rewardPercent = entry.price === 0 ? 0 : (reward / Math.abs(entry.price)) * 100;
  const riskPercent = entry.price === 0 ? 0 : (risk / Math.abs(entry.price)) * 100;
  const ratio = !targetMisplaced && risk > 0 ? reward / risk : null;
  const statsMode = normalizeUserDrawingRiskRewardStatsMode(
    options.statsMode ?? DEFAULT_USER_DRAWING_RISK_REWARD_STATS_MODE,
  );
  const decimals = options.pricePrecision ? getDecimalPlacesFromPrecision(options.pricePrecision) : 2;
  const rewardValueLabel = `${formatSigned(reward, decimals)} (${formatSigned(rewardPercent)}%)`;
  const riskValueLabel = `${formatSigned(-risk, decimals)} (${formatSigned(-riskPercent)}%)`;

  return {
    reward,
    risk,
    ratio,
    rewardLabel: `${targetMisplaced ? 'Invalid target ' : statsMode === 'compact' ? '' : 'Reward '}${rewardValueLabel}`,
    riskLabel: `${stopMisplaced ? 'Invalid stop ' : statsMode === 'compact' ? '' : 'Risk '}${riskValueLabel}`,
    ratioLabel: ratio === null ? 'R:R --' : `R:R ${ratio.toFixed(2)}`,
    targetMisplaced,
    stopMisplaced,
  };
}
