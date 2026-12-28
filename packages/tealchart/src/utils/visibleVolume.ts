/**
 * The volume that fills the volume strip: the largest of the bars in the window. History loaded
 * off screen (an indicator's warm-up, a scroll back) must not resize the bars on screen.
 * `halfInterval` widens the window for a painter that also draws bars cut by its edges.
 */
export function getMaxVolumeInWindow(
  bars: readonly { time: number; volume: number }[],
  startTime: number,
  endTime: number,
  halfInterval: number,
): number {
  'worklet';
  let maxVolume = 0;
  for (let index = 0; index < bars.length; index += 1) {
    const { time, volume } = bars[index];
    if (time + halfInterval < startTime || time - halfInterval > endTime) continue;
    maxVolume = Math.max(maxVolume, volume || 0);
  }
  return maxVolume;
}
