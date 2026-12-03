import type { SharedValue } from 'react-native-reanimated';
import type { LabelLeader } from '../../utils/labelAttachment';

import { DashPathEffect, Points } from '@shopify/react-native-skia';
import { useDerivedValue } from 'react-native-reanimated';

interface LeaderStroke {
  color: string;
  strokeWidth: number;
  dash: readonly number[] | null;
}

const HIDDEN_LEADER_POINTS = [
  { x: 0, y: 0 },
  { x: 0, y: 0 },
  { x: 0, y: 0 },
];

function leaderPoints(leader: LabelLeader): { x: number; y: number }[] {
  'worklet';
  return [
    { x: leader.x, y: leader.lineY },
    { x: leader.x, y: leader.labelY },
    { x: leader.labelX, y: leader.labelY },
  ];
}

/**
 * The elbow that joins a label the stack holds off its line back to that line (TEAL-272):
 * from the line at its price, to the label's centre height, then into the label's edge.
 * One node per line, hidden while the label sits on it.
 */
export function NativeAnimatedLabelLeader({
  leader,
  color,
  strokeWidth,
  dash,
}: LeaderStroke & { leader: SharedValue<LabelLeader | null> }) {
  const points = useDerivedValue(() => (leader.value ? leaderPoints(leader.value) : HIDDEN_LEADER_POINTS));
  const opacity = useDerivedValue(() => (leader.value ? 1 : 0));
  return (
    <Points points={points} mode="polyline" color={color} strokeWidth={strokeWidth} style="stroke" opacity={opacity}>
      {dash && <DashPathEffect intervals={[...dash]} />}
    </Points>
  );
}

/** The same leader from plain values, for the static branches a data load holds. */
export function NativeStaticLabelLeader({
  leader,
  color,
  strokeWidth,
  dash,
}: LeaderStroke & { leader: LabelLeader | null }) {
  if (!leader) return null;
  return (
    <Points points={leaderPoints(leader)} mode="polyline" color={color} strokeWidth={strokeWidth} style="stroke">
      {dash && <DashPathEffect intervals={[...dash]} />}
    </Points>
  );
}
