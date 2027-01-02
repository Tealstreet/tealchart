/** Issued at an admitted native touch-down, never by a render or JS callback. */
export interface NativeOrderMoveGesture {
  sequence: number;
  startedAt: number;
}

export const NATIVE_ORDER_MOVE_MAX_AGE_MS = 15_000;

/** Why an admitted touch has no line to commit: its line was gone or replaced, or JS got the touch too late. */
export type NativeMissedMove = 'changed' | 'late';

/** One captured line and one commit per touch, including delayed/repeated JS delivery. */
export function createNativeOrderMoveLease<T>(now = () => Date.now(), afterSequence = 0) {
  let highestSequence = afterSequence;
  let pending: { objectId: string; gesture: NativeOrderMoveGesture; value: T } | undefined;
  let missed: { objectId: string; gesture: NativeOrderMoveGesture; why: NativeMissedMove } | undefined;
  const fresh = (gesture: NativeOrderMoveGesture) => {
    const age = now() - gesture.startedAt;
    return Number.isFinite(gesture.startedAt) && age >= 0 && age < NATIVE_ORDER_MOVE_MAX_AGE_MS;
  };
  return {
    begin(objectId: string, gesture: NativeOrderMoveGesture, value: T | undefined): boolean {
      if (!gesture || !Number.isSafeInteger(gesture.sequence) || gesture.sequence <= highestSequence) return false;
      highestSequence = gesture.sequence;
      pending = undefined;
      missed = undefined;
      if (!value || !fresh(gesture)) {
        missed = { objectId, gesture: { ...gesture }, why: fresh(gesture) ? 'changed' : 'late' };
        return false;
      }
      pending = { objectId, gesture: { ...gesture }, value };
      return true;
    },
    consume(objectId: string, gesture: NativeOrderMoveGesture): T | undefined {
      const captured = pending;
      if (
        !captured ||
        !gesture ||
        captured.objectId !== objectId ||
        captured.gesture.sequence !== gesture.sequence ||
        captured.gesture.startedAt !== gesture.startedAt
      )
        return;
      // Consume before any callback can rerender, throw, retire or re-enter.
      pending = undefined;
      if (fresh(captured.gesture)) return captured.value;
      missed = { objectId, gesture: captured.gesture, why: 'late' };
      return;
    },
    /** Once per touch: why its release finds no line. Undefined for a repeated or never admitted one. */
    takeMissed(objectId: string, gesture: NativeOrderMoveGesture): NativeMissedMove | undefined {
      if (
        !missed ||
        !gesture ||
        missed.objectId !== objectId ||
        missed.gesture.sequence !== gesture.sequence ||
        missed.gesture.startedAt !== gesture.startedAt
      )
        return;
      const { why } = missed;
      missed = undefined;
      return why;
    },
    retire() {
      // A release already on its way still has to say that nothing was sent.
      if (pending) missed = { objectId: pending.objectId, gesture: pending.gesture, why: 'changed' };
      pending = undefined;
    },
  };
}
