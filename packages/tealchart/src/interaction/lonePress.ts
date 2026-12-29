/**
 * A right or middle press belongs to a menu - the chart's, or an order line's
 * own - never to a line's buttons or drags. Mousedown with any button used to
 * cancel an order from a right-click on its ✕.
 */
export function isSecondaryMousePress(event: Event | undefined): boolean {
  return typeof MouseEvent !== 'undefined' && event instanceof MouseEvent && event.button !== 0;
}

/** Konva's pointer position is the first finger in the list, not the one an event or a drag belongs to. */
export function isMultiTouch(event: Event | undefined): boolean {
  return event !== undefined && 'touches' in event && (event as TouchEvent).touches.length > 1;
}

/** One finger, or the left button alone. Konva ends a drag on any button's release, and drags with the middle one too. */
export function isLonePress(event: Event | undefined): boolean {
  if (isSecondaryMousePress(event) || isMultiTouch(event)) return false;
  return !(typeof MouseEvent !== 'undefined' && event instanceof MouseEvent && event.buttons > 1);
}

/** The user let go. Konva also ends a drag on a cancelled touch, and, with no event, when its shape is stopped or destroyed. */
export function isDragRelease(event: Event | undefined): boolean {
  return event?.type === 'mouseup' || event?.type === 'touchend';
}
