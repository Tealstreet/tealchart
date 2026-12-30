/**
 * Other people's cursors: where each one is now, and its pointer, name tag and edge arrow.
 * Web paints them on the crosshair canvas, native on a canvas of its own from a UI-thread worklet.
 */

import type { CanvasContext } from './CanvasContext';

import { parseColorChannels, pickReadableTextColor } from '../utils/colorAlpha';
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
  tag: { x: number; y: number; width: number; height: number };
  x: number;
  y: number;
}

export const PEER_CURSOR_NAME_LIMIT = 24;
export const PEER_CURSOR_FONT_SIZE = 11;
const FALLBACK_COLOR = '#888888';
/** A little over the gap between two updates at 15 per second, so the next one arrives mid-move. */
const MOVE_MS = 90;
const IDLE_MS = 5_000;
const FADE_MS = 600;
const TAG_HEIGHT = 16;
const TAG_PADDING = 5;
const EDGE_INSET = 12;
/** Control characters, line breaks, and marks that turn the writing direction around. */
// eslint-disable-next-line no-control-regex
const UNPRINTABLE = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u2028-\u202e\u2066-\u2069]+/g;

function cleanName(name: unknown): string {
  const text = String(name ?? '').replace(UNPRINTABLE, ' ').trim();
  const characters = Array.from(text);
  return characters.length > PEER_CURSOR_NAME_LIMIT ? characters.slice(0, PEER_CURSOR_NAME_LIMIT).join('') : text;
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
 */
export function updatePeerCursorTracks(
  tracks: readonly PeerCursorTrack[],
  cursors: readonly PeerCursor[],
  now: number,
): PeerCursorTrack[] {
  const previous = new Map(tracks.map((track) => [track.id, track]));
  const next = new Map<string, PeerCursorTrack>();
  for (const cursor of cursors) {
    if (!isValidChartPoint(cursor.time, cursor.price)) continue;
    const id = String(cursor.id);
    // Skia throws on a colour it cannot read, and canvas silently keeps the last person's.
    const color = parseColorChannels(String(cursor.color)) ? String(cursor.color).trim() : FALLBACK_COLOR;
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

  const width = nameWidth > 0 ? nameWidth + TAG_PADDING * 2 : 0;
  const gap = 10;
  const fitsRight = atX + gap + width <= bounds.right;
  const fitsBelow = atY + gap + TAG_HEIGHT <= bounds.bottom;
  const tagX = fitsRight ? atX + gap : atX - gap - width;
  return {
    arrowAngle: outside ? Math.atan2(y - atY, x - atX) : null,
    tag: {
      x: Math.max(bounds.left, tagX),
      y: fitsBelow ? atY + gap : atY - gap - TAG_HEIGHT,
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
    ctx.lineTo(x, y + 13);
    ctx.lineTo(x + 3.6, y + 9.8);
    ctx.lineTo(x + 10, y + 9.4);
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
