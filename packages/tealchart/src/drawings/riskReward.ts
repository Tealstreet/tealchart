import type { UserDrawingAnchor, UserDrawingRiskRewardStatsMode } from './types';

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
}

function formatSigned(value: number): string {
  const prefix = value > 0 ? '+' : '';
  return `${prefix}${value.toFixed(2)}`;
}

function positionGain(kind: 'longPosition' | 'shortPosition', entry: UserDrawingAnchor, level: UserDrawingAnchor): number {
  return kind === 'longPosition' ? level.price - entry.price : entry.price - level.price;
}

/**
 * The target is the level on the profit side of the entry and the stop the one on the loss side,
 * whichever was clicked first. Two levels on one side keep their click order: target, then stop.
 */
export function orderUserDrawingPositionLevels(
  kind: 'longPosition' | 'shortPosition',
  entry: UserDrawingAnchor,
  first: UserDrawingAnchor,
  second: UserDrawingAnchor,
): { target: UserDrawingAnchor; stop: UserDrawingAnchor } {
  const reversed = positionGain(kind, entry, first) <= 0 && positionGain(kind, entry, second) >= 0;
  return reversed ? { target: second, stop: first } : { target: first, stop: second };
}

export function resolveUserDrawingRiskRewardMetrics(
  kind: 'longPosition' | 'shortPosition',
  entry: UserDrawingAnchor,
  firstLevel: UserDrawingAnchor,
  secondLevel: UserDrawingAnchor,
  options: UserDrawingRiskRewardMetricOptions = {},
): UserDrawingRiskRewardMetrics {
  const { target, stop } = orderUserDrawingPositionLevels(kind, entry, firstLevel, secondLevel);
  const reward = positionGain(kind, entry, target);
  const risk = -positionGain(kind, entry, stop);
  const targetMisplaced = reward < 0;
  const stopMisplaced = risk < 0;
  const rewardPercent = entry.price === 0 ? 0 : (reward / entry.price) * 100;
  const riskPercent = entry.price === 0 ? 0 : (risk / entry.price) * 100;
  const ratio = !targetMisplaced && risk > 0 ? reward / risk : null;
  const statsMode = normalizeUserDrawingRiskRewardStatsMode(
    options.statsMode ?? DEFAULT_USER_DRAWING_RISK_REWARD_STATS_MODE,
  );
  const rewardValueLabel = `${formatSigned(reward)} (${formatSigned(rewardPercent)}%)`;
  const riskValueLabel = `${formatSigned(-risk)} (${formatSigned(-riskPercent)}%)`;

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
