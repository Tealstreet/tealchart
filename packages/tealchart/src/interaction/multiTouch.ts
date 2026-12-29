/** Konva's pointer position is the first finger in the list, not the one an event or a drag belongs to. */
export function isMultiTouch(event: Event | undefined): boolean {
  return event !== undefined && 'touches' in event && (event as TouchEvent).touches.length > 1;
}
