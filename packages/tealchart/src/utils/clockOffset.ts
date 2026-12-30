/** How far the host's time is ahead of the device's clock, in ms. Anything that is not a number is no offset. */
export function readClockOffsetMs(read: (() => number) | undefined): number {
  const offsetMs = read?.() ?? 0;
  return Number.isFinite(offsetMs) ? offsetMs : 0;
}
