/**
 * Other people's cursors: where each one is now, and its pointer, name tag and edge arrow.
 * Web paints them on the crosshair canvas, native on a canvas of its own from a UI-thread worklet.
 */

import type { CanvasContext } from './CanvasContext';

import { pickReadableTextColor } from '../utils/colorAlpha';
import { splitVisibleCharacters } from '../utils/visibleCharacters';
import { isValidChartPoint } from '../viewport/chartView';

/** Someone else's cursor, as the host last heard of it. Name and colour may come from anyone. */
export interface PeerCursor {
  id: string;
  name: string;
  color: string;
  /** ms */
  time: number;
  price: number;
}

/** A cursor on its way from one reported place to the next. Plain values: native hands it to the UI thread. */
export interface PeerCursorTrack {
  id: string;
  name: string;
  color: string;
  textColor: string;
  fromTime: number;
  fromPrice: number;
  toTime: number;
  toPrice: number;
  movedAt: number;
}

export interface PeerCursorBounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface PeerCursorShape {
  /** Null inside the view; else the direction the person is in, in radians. */
  arrowAngle: number | null;
  /** The pointer points the other way beside the right or bottom edge, so that all of it stays on the plot. */
  flipX: boolean;
  flipY: boolean;
  tag: { x: number; y: number; width: number; height: number };
  x: number;
  y: number;
}

/** The most drawn, and the most a shared session has members: `SHARED_SESSION_LIMITS.members`. */
export const PEER_CURSOR_LIMIT = 50;
export const PEER_CURSOR_NAME_LIMIT = 24;
export const PEER_CURSOR_FONT_SIZE = 11;
const FALLBACK_COLOR = '#888888';
/** A little over the gap between two updates at 15 per second, so the next one arrives mid-move. */
const MOVE_MS = 90;
const IDLE_MS = 5_000;
const FADE_MS = 600;
const TAG_HEIGHT = 16;
const TAG_PADDING = 5;
const TAG_MAX_WIDTH = 160;
export const PEER_CURSOR_NAME_WIDTH = TAG_MAX_WIDTH - TAG_PADDING * 2;
const POINTER_WIDTH = 10;
const POINTER_HEIGHT = 13;
const EDGE_INSET = 12;
/** Control characters, line breaks, and marks that turn the writing direction around. */
// eslint-disable-next-line no-control-regex
const UNPRINTABLE = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]+/g;

/** One letter can carry hundreds of marks, so the whole name has a limit too. */
const NAME_LENGTH_LIMIT = 200;
const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

function cleanName(name: unknown): string {
  const text = (typeof name === 'string' ? name : '').slice(0, NAME_LENGTH_LIMIT * 4).replace(UNPRINTABLE, ' ').trim();
  let kept = '';
  for (const character of splitVisibleCharacters(text).slice(0, PEER_CURSOR_NAME_LIMIT)) {
    if (kept.length + character.length > NAME_LENGTH_LIMIT) break;
    kept += character;
  }
  return kept.trim();
}

/** The name as it fits its tag, for a platform whose text engine does not cut it itself. */
export function fitPeerCursorName(name: string, measure: (text: string) => number): { text: string; width: number } {
  const whole = measure(name);
  if (whole <= PEER_CURSOR_NAME_WIDTH) return { text: name, width: Math.ceil(whole) };
  const characters = splitVisibleCharacters(name);
  while (characters.length > 1) {
    characters.pop();
    const text = `${characters.join('').trimEnd()}…`;
    const width = measure(text);
    if (width <= PEER_CURSOR_NAME_WIDTH) return { text, width: Math.ceil(width) };
  }
  return { text: '…', width: Math.min(PEER_CURSOR_NAME_WIDTH, Math.ceil(measure('…'))) };
}

function moveProgress(track: PeerCursorTrack, now: number): number {
  'worklet';
  return Math.min(1, Math.max(0, (now - track.movedAt) / MOVE_MS));
}

export function peerCursorPlace(track: PeerCursorTrack, now: number): { time: number; price: number } {
  'worklet';
  const progress = moveProgress(track, now);
  return {
    time: track.fromTime + (track.toTime - track.fromTime) * progress,
    price: track.fromPrice + (track.toPrice - track.fromPrice) * progress,
  };
}

export function peerCursorOpacity(track: PeerCursorTrack, now: number): number {
  'worklet';
  return 1 - Math.min(1, Math.max(0, (now - track.movedAt - IDLE_MS) / FADE_MS));
}

/**
 * The tracks for a new list, each going on from where it is on screen. A person whose place did not
 * change has not moved, so sending the same list again does not keep an idle cursor from fading.
 * Of a list longer than the limit, or with an id twice, the first ones count.
 */
export function updatePeerCursorTracks(
  tracks: readonly PeerCursorTrack[],
  cursors: readonly PeerCursor[],
  now: number,
): PeerCursorTrack[] {
  const previous = new Map(tracks.map((track) => [track.id, track]));
  const next = new Map<string, PeerCursorTrack>();
  for (const cursor of cursors) {
    if (next.size >= PEER_CURSOR_LIMIT) break;
    // Another person's client sent this, whatever its type says.
    const id: unknown = cursor?.id;
    if (typeof id !== 'string' || !id || next.has(id) || !isValidChartPoint(cursor.time, cursor.price)) continue;
    // One form that both platforms read alike. Of others, canvas keeps the last person's colour and Skia makes black.
    const color = typeof cursor.color === 'string' && HEX_COLOR.test(cursor.color) ? cursor.color : FALLBACK_COLOR;
    const label = { id, name: cleanName(cursor.name), color, textColor: pickReadableTextColor(color, '#131722', '#ffffff') };
    const known = previous.get(id);
    if (known && known.toTime === cursor.time && known.toPrice === cursor.price) {
      next.set(id, { ...known, ...label });
      continue;
    }
    // Faded out, it reappears in the new place instead of flying in from the old one.
    const shown = known && peerCursorOpacity(known, now) > 0 ? peerCursorPlace(known, now) : cursor;
    next.set(id, {
      ...label,
      fromTime: shown.time,
      fromPrice: shown.price,
      toTime: cursor.time,
      toPrice: cursor.price,
      movedAt: now,
    });
  }
  return [...next.values()];
}

/** How long the picture stays as it is: 0 while anything moves or fades, null when nothing will change. */
export function nextPeerCursorFrameIn(tracks: readonly PeerCursorTrack[], now: number): number | null {
  let wait: number | null = null;
  for (const track of tracks) {
    const age = now - track.movedAt;
    if (age < MOVE_MS || (age >= IDLE_MS && age < IDLE_MS + FADE_MS)) return 0;
    if (age < IDLE_MS) wait = Math.min(wait ?? Infinity, IDLE_MS - age);
  }
  return wait;
}

export function layoutPeerCursor(
  x: number,
  y: number,
  nameWidth: number,
  bounds: PeerCursorBounds,
): PeerCursorShape | null {
  'worklet';
  if (bounds.right - bounds.left <= EDGE_INSET * 2 || bounds.bottom - bounds.top <= EDGE_INSET * 2) return null;
  const outside = x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom;
  const atX = outside ? Math.min(bounds.right - EDGE_INSET, Math.max(bounds.left + EDGE_INSET, x)) : x;
  const atY = outside ? Math.min(bounds.bottom - EDGE_INSET, Math.max(bounds.top + EDGE_INSET, y)) : y;

  const tagWidth = Math.min(TAG_MAX_WIDTH, nameWidth + TAG_PADDING * 2);
  // A plot too narrow for the tag shows the pointer alone.
  const width = nameWidth > 0 && tagWidth <= bounds.right - bounds.left ? tagWidth : 0;
  const gap = 10;
  const fitsRight = atX + gap + width <= bounds.right;
  const fitsBelow = atY + gap + TAG_HEIGHT <= bounds.bottom;
  const tagX = fitsRight ? atX + gap : atX - gap - width;
  return {
    arrowAngle: outside ? Math.atan2(y - atY, x - atX) : null,
    flipX: atX + POINTER_WIDTH > bounds.right,
    flipY: atY + POINTER_HEIGHT > bounds.bottom,
    tag: {
      x: Math.min(bounds.right - width, Math.max(bounds.left, tagX)),
      y: Math.max(bounds.top, fitsBelow ? atY + gap : atY - gap - TAG_HEIGHT),
      width,
      height: TAG_HEIGHT,
    },
    x: atX,
    y: atY,
  };
}

/** Everything but the name, which each platform draws with its own text engine at the returned place. */
export function paintPeerCursorShape(
  ctx: CanvasContext,
  shape: PeerCursorShape,
  color: string,
  outlineColor: string,
  opacity: number,
): { textX: number; textMiddleY: number } {
  'worklet';
  const { arrowAngle, tag, x, y } = shape;
  ctx.globalAlpha = opacity;
  ctx.fillStyle = color;
  ctx.strokeStyle = outlineColor;
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (arrowAngle === null) {
    ctx.moveTo(x, y);
    const toX = shape.flipX ? -1 : 1;
    const toY = shape.flipY ? -1 : 1;
    ctx.lineTo(x, y + POINTER_HEIGHT * toY);
    ctx.lineTo(x + 3.6 * toX, y + 9.8 * toY);
    ctx.lineTo(x + POINTER_WIDTH * toX, y + 9.4 * toY);
  } else {
    const cos = Math.cos(arrowAngle);
    const sin = Math.sin(arrowAngle);
    ctx.moveTo(x + cos * 9, y + sin * 9);
    ctx.lineTo(x - cos * 4 - sin * 6, y - sin * 4 + cos * 6);
    ctx.lineTo(x - cos * 4 + sin * 6, y - sin * 4 - cos * 6);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  if (tag.width > 0) {
    ctx.beginPath();
    ctx.roundRect(tag.x, tag.y, tag.width, tag.height, 4);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  return { textX: tag.x + TAG_PADDING, textMiddleY: tag.y + tag.height / 2 };
}
