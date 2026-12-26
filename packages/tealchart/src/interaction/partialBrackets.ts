/**
 * Calculate the partial TP/SL percentage from horizontal drag distance.
 *
 * These thresholds mirror TradingView's bracket magnet behavior: dragging the
 * TP/SL handle farther horizontally reduces the bracket size.
 */
export const DEFAULT_PARTIAL_BRACKET_PERCENTS = [100, 75, 50, 25, 10] as const;

export function normalizePartialBracketPercents(percents?: readonly number[] | null): number[] {
  'worklet';
  if (!percents || percents.length !== DEFAULT_PARTIAL_BRACKET_PERCENTS.length) {
    return [...DEFAULT_PARTIAL_BRACKET_PERCENTS];
  }

  const normalized: number[] = [];
  for (let index = 0; index < percents.length; index += 1) {
    const percent = Math.round(percents[index]);
    if (!Number.isFinite(percent)) return [...DEFAULT_PARTIAL_BRACKET_PERCENTS];
    normalized.push(Math.min(100, Math.max(1, percent)));
  }

  return normalized.sort((a, b) => b - a);
}

/**
 * The physical band index (0 = center/100%, 4 = outermost/smallest %) selected
 * by a horizontal drag of `deltaX` pixels. Shared with the renderer so that
 * highlighting a label never has to look the active percent up by value — a
 * lookup that silently picks the wrong band when the user configures duplicate
 * percentages (e.g. `[100, 25, 25, 25, 10]`).
 */
export function calculatePartialBracketIndexFromDelta(deltaX: number, bandCount: number): number {
  'worklet';
  const absoluteDeltaX = Math.abs(deltaX);
  const total = Math.max(1, bandCount);
  return Math.min(total - 1, Math.max(0, Math.floor((absoluteDeltaX + 27) / 55)));
}

export function calculatePartialBracketPercentFromDelta(deltaX: number, percents?: readonly number[] | null): number {
  'worklet';
  const normalizedPercents = normalizePartialBracketPercents(percents);
  const index = calculatePartialBracketIndexFromDelta(deltaX, normalizedPercents.length);
  return normalizedPercents[index];
}

export function calculatePartialBracketPercent(
  startX: number,
  currentX: number,
  percents?: readonly number[] | null,
): number {
  return calculatePartialBracketPercentFromDelta(currentX - startX, percents);
}

export const PARTIAL_BRACKET_MARKER_INTERVAL = 55;
export const PARTIAL_BRACKET_ZONE_HALF_WIDTH = 220;

/** Enough to read as present without competing with the active marker. */
export const PARTIAL_BRACKET_DIMMED_OPACITY = 0.35;

export interface PartialBracketMarker {
  percent: number;
  text: string;
  centerX: number;
  width: number;
  isActive: boolean;
  opacity: number;
}

/**
 * Web's ladder of percent markers under a bracket drag, drawn on the side the
 * drag went. Native draws the one-directional scale further down instead.
 *
 * - It was mirrored around the drag origin, so every percent except 100
 *   appeared twice with nothing saying which side was yours. Only the arm you
 *   are actually dragging toward is drawn now.
 * - Crowded markers dim instead of vanishing or overlapping.
 * - Markers were clipped individually at the pane edge, leaving a lopsided run.
 *   The whole ladder shifts to stay inside the zone instead.
 *
 * Takes a character width rather than a measuring callback, like the native
 * scale, which runs inside Reanimated worklets.
 */
export function resolvePartialBracketMarkers({
  dragStartX,
  currentX,
  zoneLeft,
  zoneRight,
  characterWidth,
  paddingX,
  minGap,
  partialPercents,
}: {
  dragStartX: number;
  currentX: number;
  zoneLeft: number;
  zoneRight: number;
  characterWidth: number;
  paddingX: number;
  minGap: number;
  partialPercents?: readonly number[] | null;
}): PartialBracketMarker[] {
  'worklet';
  const deltaX = currentX - dragStartX;
  const percents = normalizePartialBracketPercents(partialPercents);
  // The band itself stays direction-agnostic - it is derived from |deltaX| by
  // the same function the drag commit uses. Only which arm gets DRAWN depends on
  // the sign, so a one-sided ladder cannot make dragging one-way. We key the
  // active marker by band index instead of percent so a user-configured
  // duplicate (e.g. `[100, 25, 25, 25, 10]`) still highlights exactly one slot.
  const activeIndex = calculatePartialBracketIndexFromDelta(deltaX, percents.length);
  const direction = deltaX < 0 ? -1 : 1;

  const markers: PartialBracketMarker[] = [];
  for (let index = 0; index < percents.length; index += 1) {
    const percent = percents[index];
    const text = `${percent}%`;
    markers.push({
      percent,
      text,
      centerX: dragStartX + direction * index * PARTIAL_BRACKET_MARKER_INTERVAL,
      width: Math.ceil(text.length * characterWidth) + paddingX * 2,
      isActive: index === activeIndex,
      opacity: 1,
    });
  }

  // Shift the ladder as one piece so a run near the pane edge stays evenly
  // spaced rather than losing its outer members.
  let shift = 0;
  let minLeft = Infinity;
  let maxRight = -Infinity;
  for (const marker of markers) {
    minLeft = Math.min(minLeft, marker.centerX - marker.width / 2);
    maxRight = Math.max(maxRight, marker.centerX + marker.width / 2);
  }
  if (minLeft < zoneLeft) shift = zoneLeft - minLeft;
  else if (maxRight > zoneRight) shift = zoneRight - maxRight;

  let activeCenter = 0;
  let activeWidth = 0;
  for (const marker of markers) {
    marker.centerX += shift;
    if (marker.isActive) {
      activeCenter = marker.centerX;
      activeWidth = marker.width;
    }
  }

  for (const marker of markers) {
    if (marker.isActive) continue;
    const clearance = Math.abs(marker.centerX - activeCenter);
    if (clearance < (marker.width + activeWidth) / 2 + minGap) {
      marker.opacity = PARTIAL_BRACKET_DIMMED_OPACITY;
    }
  }

  return markers;
}

/**
 * Native's partial scale: one left-to-right row, smallest percent on the left
 * and the largest (100% by default) under the drag origin, so a drag with no
 * sideways movement stays full size. Moving left steps down, moving back right
 * steps up, and anything right of the origin holds the largest. It replaced a
 * ladder that took either direction by distance and drew itself on whichever
 * side had room, which read as two opposite controls.
 */
export const PARTIAL_BRACKET_MIN_SCALE_STEP = 16;

/** The configured percents smallest first, the order the scale draws them. */
export function partialBracketScalePercents(percents?: readonly number[] | null): number[] {
  'worklet';
  return normalizePartialBracketPercents(percents).reverse();
}

/**
 * Finger travel per band. A full 55px marker interval wherever the start leaves
 * that much room to its left; otherwise the bands compress so the smallest is
 * still reachable before `travelLeft`. Fixed when the drag begins.
 */
export function resolvePartialBracketScaleStep({
  dragStartX,
  travelLeft,
  bandCount,
}: {
  dragStartX: number;
  travelLeft: number;
  bandCount: number;
}): number {
  'worklet';
  const room = (dragStartX - travelLeft) / Math.max(1, bandCount - 1);
  if (!Number.isFinite(room)) return PARTIAL_BRACKET_MARKER_INTERVAL;
  return Math.min(PARTIAL_BRACKET_MARKER_INTERVAL, Math.max(PARTIAL_BRACKET_MIN_SCALE_STEP, room));
}

/** Scale index (0 = leftmost, smallest) for a horizontal travel of `deltaX`. */
export function calculatePartialBracketScaleIndex(deltaX: number, bandCount: number, scaleStep?: number): number {
  'worklet';
  const last = Math.max(1, bandCount) - 1;
  const step =
    typeof scaleStep === 'number' && Number.isFinite(scaleStep) && scaleStep > 0
      ? scaleStep
      : PARTIAL_BRACKET_MARKER_INTERVAL;
  const stepsLeft = Number.isFinite(deltaX) ? Math.floor(-deltaX / step + 0.5) : 0;
  return last - Math.min(last, Math.max(0, stepsLeft));
}

export function calculatePartialBracketScalePercent(
  deltaX: number,
  scaleStep?: number,
  percents?: readonly number[] | null,
): number {
  'worklet';
  const scale = partialBracketScalePercents(percents);
  return scale[calculatePartialBracketScaleIndex(deltaX, scale.length, scaleStep)];
}

/** The button one band right of 100% that turns the drag into a scaled exit. */
export interface PartialBracketScaleButton {
  text: string;
  selected: boolean;
}

export interface PartialBracketScaleMarker {
  percent: number;
  /** The Scale button rather than a percent. */
  isScaleButton?: boolean;
  text: string;
  centerX: number;
  width: number;
  isActive: boolean;
}

/**
 * The scale's markers, left to right. Drawn 55px apart (closer only when the
 * zone is narrower than the row) with the largest at the origin, then shifted
 * as one piece to stay inside the zone; when the start is close to the left
 * edge the row therefore sits right of the finger, and the compressed travel
 * step (above) still walks the highlight across all of it.
 */
export function resolvePartialBracketScaleMarkers({
  dragStartX,
  currentX,
  zoneLeft,
  zoneRight,
  characterWidth,
  paddingX,
  scaleStep,
  partialPercents,
  scaleButton,
}: {
  dragStartX: number;
  currentX: number;
  zoneLeft: number;
  zoneRight: number;
  characterWidth: number;
  paddingX: number;
  scaleStep?: number;
  partialPercents?: readonly number[] | null;
  scaleButton?: PartialBracketScaleButton | null;
}): PartialBracketScaleMarker[] {
  'worklet';
  const percents = partialBracketScalePercents(partialPercents);
  const last = percents.length - 1;
  // Keyed by index so a duplicate percent still highlights exactly one slot.
  const activeIndex = calculatePartialBracketScaleIndex(currentX - dragStartX, percents.length, scaleStep);

  let widest = 0;
  for (const percent of percents)
    widest = Math.max(widest, Math.ceil(`${percent}%`.length * characterWidth) + paddingX * 2);
  // A pane narrower than the full row draws the chips closer rather than
  // pushing the outer ones off it.
  if (scaleButton) widest = Math.max(widest, Math.ceil(scaleButton.text.length * characterWidth) + paddingX * 2);
  const gaps = last + (scaleButton ? 1 : 0);
  const interval =
    gaps > 0
      ? Math.min(PARTIAL_BRACKET_MARKER_INTERVAL, Math.max(0, (zoneRight - zoneLeft - widest) / gaps))
      : PARTIAL_BRACKET_MARKER_INTERVAL;

  const markers: PartialBracketScaleMarker[] = [];
  for (let index = 0; index <= last; index += 1) {
    const percent = percents[index];
    const text = `${percent}%`;
    markers.push({
      percent,
      text,
      centerX: dragStartX - (last - index) * interval,
      width: Math.ceil(text.length * characterWidth) + paddingX * 2,
      isActive: index === activeIndex && !scaleButton?.selected,
    });
  }
  if (scaleButton) {
    markers.push({
      percent: 100,
      isScaleButton: true,
      text: scaleButton.text,
      centerX: dragStartX + interval,
      width: Math.ceil(scaleButton.text.length * characterWidth) + paddingX * 2,
      isActive: scaleButton.selected,
    });
  }

  const outermost = markers[markers.length - 1];
  const minLeft = markers[0].centerX - markers[0].width / 2;
  const maxRight = outermost.centerX + outermost.width / 2;
  let shift = 0;
  if (minLeft < zoneLeft) shift = zoneLeft - minLeft;
  else if (maxRight > zoneRight) shift = zoneRight - maxRight;
  for (const marker of markers) marker.centerX += shift;

  return markers;
}
