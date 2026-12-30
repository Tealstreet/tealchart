/**
 * Shared chart sessions, wire version 1: the messages, their limits and the room's rules.
 * The room server runs this file too, so it uses no DOM, React or Node API. See "Shared chart sessions" in CLAUDE.md.
 */

import type { BarsPatternBarSnapshot, UserDrawing, UserDrawingKind, UserDrawingStyle } from '../drawings/types';

import {
  getRequiredAnchorCount,
  MAX_USER_DRAWING_TABLE_COLUMNS,
  MAX_USER_DRAWING_TABLE_ROWS,
  normalizeUserDrawingStyle,
  USER_DRAWING_ICON_NAMES,
  USER_DRAWING_TREND_LINE_EXTENDS,
} from '../drawings/types';
import { RoomMemory } from './roomMemory';

export const SHARED_SESSION_VERSION = 1;
/** The only pane whose drawings are shared. */
export const SHARED_SESSION_PANE_ID = 'main';

export const SHARED_SESSION_LIMITS = {
  /** UTF-8 size of one client message. A `welcome` holds the whole room, so server messages can be larger. */
  messageBytes: 64 * 1024,
  /** UTF-8 size of one preview, without the `memberId` the server adds. */
  previewBytes: 16 * 1024,
  drawings: 2_000,
  /** UTF-8 size of every drawing in the room, each with its order key. */
  roomBytes: 2 * 1024 * 1024,
  members: 50,
  previewsPerSecond: 10,
  presencesPerSecond: 15,
  seenPerSecond: 1,
  /** A client sends `SHARED_PING` this often, in milliseconds. */
  pingInterval: 30_000,
  /** Changes of one person: this many a second over time, and this many at once. The server enforces it. */
  changesPerSecond: 20,
  changesAtOnce: 60,
  idLength: 128,
  nameLength: 100,
  marketLength: 128,
  intervalLength: 16,
  orderKeyLength: 256,
  lineWidth: 100,
  /** Lengths are in UTF-16 units, as `String.length` counts them. */
  textLength: 2_000,
  tableCellLength: 500,
  pathPoints: 5_000,
  /** The range of a JavaScript date, in milliseconds either way of 1970. */
  time: 8.64e15,
  price: 1e15,
  /** A view's smallest time range in milliseconds, and its smallest price range as a share of the price. */
  viewTimeRange: 1,
  viewPriceShare: 1e-12,
  /**
   * What a room remembers, of each person and in all. A person's oldest go first. When the room is full, the
   * oldest of people who left go first, and then the oldest of whoever has the most (the oldest of all decides a tie). Everyone's newest change stays,
   * even over the limit, so a change is still recognised when someone reconnects.
   */
  rememberedDeletes: 2_000,
  rememberedChanges: 500,
  roomRememberedDeletes: 20_000,
  roomRememberedChanges: 5_000,
} as const;

/**
 * Keeps a quiet connection open. Both are plain text, not JSON, so whatever holds the connection can answer
 * without waking the room.
 */
export const SHARED_PING = 'ping';
export const SHARED_PONG = 'pong';

export const SHARED_SESSION_ROLES = ['owner', 'editor', 'viewer'] as const;
export type SharedSessionRole = (typeof SHARED_SESSION_ROLES)[number];

/**
 * Why a room refuses a change. It then applies no part of it.
 * - `gone`: it edits a drawing the room does not have. `current` lacks those; the rest can be sent as a new change.
 * - `idTaken`: it creates a drawing with an id that was used before. The client gives its new drawings new ids.
 * - `rateLimited`: too many changes. The same change can be sent again later.
 */
export const SHARED_CHANGE_REJECTIONS = [
  'readOnly',
  'gone',
  'idTaken',
  'tooManyDrawings',
  'roomFull',
  'invalid',
  'rateLimited',
] as const;
export type SharedChangeRejection = (typeof SHARED_CHANGE_REJECTIONS)[number];

export const SHARED_SESSION_END_REASONS = [
  'closed',
  'removed',
  'expired',
  /** Temporarily off, or a limit was reached. It can work again later. */
  'paused',
  'full',
  'unsupportedVersion',
  'error',
] as const;
export type SharedSessionEndReason = (typeof SHARED_SESSION_END_REASONS)[number];

export interface SharedMember {
  /** Stays the same when this person reconnects, as their changes are remembered under it. */
  memberId: string;
  name: string;
  role: SharedSessionRole;
  /** Set by the server only. Nothing a client sends has it. */
  guest: boolean;
}

/** A drawing as the room holds it. */
export interface SharedDrawingRecord {
  drawing: UserDrawing;
  /** Order key, back to front. Equal keys go by drawing id. */
  z: string;
  /** The `seq` of the change that last wrote this drawing, so it also grows across a delete and a restore. */
  rev: number;
  /** The member who last wrote it. */
  by: string;
}

export interface SharedDrawingUpsert {
  drawing: UserDrawing;
  z: string;
  /** The `rev` this edit was made on. 0 creates a drawing, and nothing else does. */
  baseRev: number;
  /** Brings a deleted drawing back, with the last `rev` known of it. Without it, a delete beats the edit. */
  restore?: boolean;
}

export interface SharedDrawingDelete {
  id: string;
  /** The `rev` that was deleted, so never 0. Deleting a drawing that is already gone is fine. */
  baseRev: number;
}

export interface SharedCursor {
  time: number;
  price: number;
}

export interface SharedView {
  startTime: number;
  endTime: number;
  priceMin: number;
  priceMax: number;
}

export interface SharedPresence {
  cursor: SharedCursor | null;
  view: SharedView;
  interval: string;
  /** The member whose view this one follows. */
  following?: string;
}

export interface HelloMessage {
  type: 'hello';
  v: typeof SHARED_SESSION_VERSION;
  clientId: string;
  lastSeq?: number;
}

export interface ChangeMessage {
  type: 'change';
  /**
   * Random, never a counter. It belongs to the person who made the change. A change sent again keeps its id,
   * and the room applies it once.
   */
  opId: string;
  upserts: readonly SharedDrawingUpsert[];
  deletes: readonly SharedDrawingDelete[];
}

export interface PreviewMessage {
  type: 'preview';
  drawing: UserDrawing | null;
}

export interface PresenceMessage extends SharedPresence {
  type: 'presence';
}

export interface BringMessage {
  type: 'bring';
}

/** How much a client has read, so the server can tell who stopped reading. Sent after every `welcome` too. */
export interface SeenMessage {
  type: 'seen';
  /** `String.length` of all messages received on this connection, added up. `SHARED_PONG` does not count. */
  chars: number;
}

export type SharedClientMessage =
  HelloMessage | ChangeMessage | PreviewMessage | PresenceMessage | BringMessage | SeenMessage;

/** The whole room. It replaces what the client held, also after a reconnect. `members` includes the receiver. */
export interface WelcomeMessage {
  type: 'welcome';
  memberId: string;
  role: SharedSessionRole;
  seq: number;
  market: string;
  drawings: readonly SharedDrawingRecord[];
  members: readonly SharedMember[];
}

/**
 * A change the room applied, for everyone. Its author also gets one as confirmation when there was nothing to
 * apply: with the current `seq` when the change altered nothing, or the first one when it was sent before.
 */
export interface ChangesMessage {
  type: 'changes';
  seq: number;
  opId: string;
  by: string;
  /** Holds only what the change altered. */
  upserts: readonly SharedDrawingRecord[];
  deletes: readonly string[];
}

export interface RejectedMessage {
  type: 'rejected';
  opId: string;
  reason: SharedChangeRejection;
  /** The room's version of each drawing the change named. One missing here is not in the room. */
  current: readonly SharedDrawingRecord[];
}

export interface MemberPreviewMessage extends PreviewMessage {
  memberId: string;
}

export interface MemberPresenceMessage extends PresenceMessage {
  memberId: string;
}

export interface MemberBringMessage extends BringMessage {
  memberId: string;
}

export type MemberMessage =
  | { type: 'member'; event: 'joined'; member: SharedMember }
  | { type: 'member'; event: 'left'; memberId: string }
  | { type: 'member'; event: 'role'; memberId: string; role: SharedSessionRole }
  | { type: 'member'; event: 'renamed'; memberId: string; name: string };

export interface EndedMessage {
  type: 'ended';
  reason: SharedSessionEndReason;
}

export type SharedServerMessage =
  | WelcomeMessage
  | ChangesMessage
  | RejectedMessage
  | MemberPreviewMessage
  | MemberPresenceMessage
  | MemberBringMessage
  | MemberMessage
  | EndedMessage;

/** Who may send what. The server checks it, and a client does not offer the rest. */
const EDITORS: readonly SharedSessionRole[] = ['owner', 'editor'];
const SENDERS: Record<SharedClientMessage['type'], readonly SharedSessionRole[]> = {
  hello: SHARED_SESSION_ROLES,
  presence: SHARED_SESSION_ROLES,
  change: EDITORS,
  preview: EDITORS,
  bring: EDITORS,
  seen: SHARED_SESSION_ROLES,
};
export const canSendSharedMessage = (role: SharedSessionRole, type: SharedClientMessage['type']): boolean =>
  SENDERS[type].includes(role);

export type SharedSessionStatus = 'connecting' | 'open' | 'closed';

/** The host's connection. The library never opens a socket and never sees a credential. */
export interface SharedSessionTransport {
  /** `encodeSharedClientMessage` gives the text to send. */
  send(message: SharedClientMessage | typeof SHARED_PING): void;
  /**
   * Hands over each message, best as the text received, `SHARED_PONG` included. The session reads and validates it.
   * Returns the unsubscribe function.
   */
  onMessage(listener: (message: unknown) => void): () => void;
  onStatus(listener: (status: SharedSessionStatus) => void): () => void;
  close(): void;
}

// ---------------------------------------------------------------------------------------------
// Validation. Every object has a closed list of fields, so an unknown one is refused.
// ---------------------------------------------------------------------------------------------

export type SharedParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

type Check = (value: unknown) => boolean;
type Fields = Record<string, Check>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const hasOwn = (value: object, key: string): boolean => Object.prototype.hasOwnProperty.call(value, key);
const isFiniteNumber: Check = (value) => typeof value === 'number' && Number.isFinite(value);
const isBoolean: Check = (value) => typeof value === 'boolean';
const isString: Check = (value) => typeof value === 'string';
const isCount: Check = (value) => Number.isSafeInteger(value) && (value as number) >= 0;
const isText =
  (maxLength: number): Check =>
  (value) =>
    typeof value === 'string' && value.length > 0 && value.length <= maxLength;
const isOneOf =
  (values: readonly unknown[]): Check =>
  (value) =>
    values.includes(value);
const isInRange =
  (min: number, max: number): Check =>
  (value) =>
    isFiniteNumber(value) && (value as number) >= min && (value as number) <= max;
const isTime = isInRange(-SHARED_SESSION_LIMITS.time, SHARED_SESSION_LIMITS.time);
const isPrice = isInRange(-SHARED_SESSION_LIMITS.price, SHARED_SESSION_LIMITS.price);
const isStringUpTo =
  (maxLength: number): Check =>
  (value) =>
    typeof value === 'string' && value.length <= maxLength;
const isListOf =
  (check: Check, min = 0, max = Infinity): Check =>
  (value) =>
    Array.isArray(value) && value.length >= min && value.length <= max && value.every(check);
const isNullOr =
  (check: Check): Check =>
  (value) =>
    value === null || check(value);

/** The first field that is missing, unknown or wrong, or null when there is none. */
const findBadField = (value: Record<string, unknown>, required: Fields, optional: Fields = {}): string | null => {
  for (const key of Object.keys(required)) if (!hasOwn(value, key) || !required[key]!(value[key])) return key;
  for (const key of Object.keys(value)) {
    if (hasOwn(required, key)) continue;
    if (!hasOwn(optional, key) || !optional[key]!(value[key])) return key;
  }
  return null;
};
const isShape =
  (required: Fields, optional?: Fields): Check =>
  (value) =>
    isRecord(value) && findBadField(value, required, optional) === null;

const isId = isText(SHARED_SESSION_LIMITS.idLength);
const isRole = isOneOf(SHARED_SESSION_ROLES);
const isName = isText(SHARED_SESSION_LIMITS.nameLength);

/** No trailing zero, so there is always room before a key. */
const ORDER_KEY = /^[0-9A-Za-z]*[1-9A-Za-z]$/;
const isOrderKey: Check = (value) =>
  typeof value === 'string' && value.length <= SHARED_SESSION_LIMITS.orderKeyLength && ORDER_KEY.test(value);

/** Plain color values only, so that showing a drawing never loads anything from an address. */
const COLOR = /^(?:#[0-9a-f]{3,8}|[a-z]{1,32}|(?:rgb|hsl)a?\([0-9a-z.,%/+\s-]{1,64}\))$/i;
const isColor: Check = (value) => typeof value === 'string' && COLOR.test(value);
const STYLE_REQUIRED: Fields = {
  lineColor: isColor,
  lineWidth: isInRange(0, SHARED_SESSION_LIMITS.lineWidth),
  lineStyle: isOneOf(['solid', 'dashed', 'dotted']),
};
/** The value lists and ranges come from `normalizeUserDrawingStyle`, which these types make safe to call. */
const STYLE_OPTIONAL: Record<Exclude<keyof UserDrawingStyle, 'lineColor' | 'lineWidth' | 'lineStyle'>, Check> = {
  opacity: isFiniteNumber,
  lineVisible: isBoolean,
  fillVisible: isBoolean,
  fillColor: isColor,
  fillOpacity: isFiniteNumber,
  textColor: isColor,
  fontSize: isFiniteNumber,
  fontFamily: isString,
  fontWeight: isString,
  fontStyle: isString,
  textUnderline: isBoolean,
  textLineThrough: isBoolean,
  textWrap: isBoolean,
  textMaxWidth: isFiniteNumber,
  labelsVisible: isBoolean,
  measurementLabelAlignment: isString,
  measurementLabelPosition: isString,
  riskRewardLabelAlignment: isString,
  barsPatternDisplayMode: isString,
  barsPatternUpColor: isColor,
  barsPatternDownColor: isColor,
  riskRewardStatsMode: isString,
  volumeProfileGuidesVisible: isBoolean,
  volumeProfileRowCount: isFiniteNumber,
  volumeProfileValueAreaRatio: isFiniteNumber,
  volumeProfileWidthRatio: isFiniteNumber,
};
const isStyleShape = isShape(STYLE_REQUIRED, STYLE_OPTIONAL);
const isStyle: Check = (value) => isStyleShape(value) && normalizeUserDrawingStyle(value as UserDrawingStyle) === value;

const isAnchor = isShape({ time: isTime, price: isPrice }, { pressure: isInRange(0, 1) });
const isBarShape = isShape({ time: isTime, open: isPrice, high: isPrice, low: isPrice, close: isPrice });
const isBar: Check = (value) => {
  if (!isBarShape(value)) return false;
  const { high, low } = value as BarsPatternBarSnapshot;
  return high >= low;
};
const isTable: Check = (value) =>
  isListOf(
    isListOf(isStringUpTo(SHARED_SESSION_LIMITS.tableCellLength), 1, MAX_USER_DRAWING_TABLE_COLUMNS),
    1,
    MAX_USER_DRAWING_TABLE_ROWS,
  )(value) && (value as string[][]).every((row) => row.length === (value as string[][])[0]!.length);

type DrawingGeometry = 'points' | 'path' | 'point' | 'position' | 'price' | 'time';

const TEXT_FIELDS: Fields = {
  text: isStringUpTo(SHARED_SESSION_LIMITS.textLength),
  textAlign: isOneOf(['left', 'center', 'right']),
};

/** Images stay on their owner's chart in this version. */
export type SharedDrawingKind = Exclude<UserDrawingKind, 'image'>;

/** Every kind that can be shared. The type makes a new kind fail to compile until it is listed. */
const DRAWING_SHAPES: Record<SharedDrawingKind, readonly [DrawingGeometry, Fields?]> = {
  trendLine: ['points', { extend: isOneOf(USER_DRAWING_TREND_LINE_EXTENDS) }],
  trendAngle: ['points'],
  extendedLine: ['points'],
  infoLine: ['points'],
  arrowLine: ['points'],
  arrowMarker: ['points'],
  arrowMarkLeft: ['point'],
  arrowMarkRight: ['point'],
  arrowMarkUp: ['point'],
  arrowMarkDown: ['point'],
  ray: ['points'],
  horizontalRay: ['point'],
  crossLine: ['point'],
  horizontalLine: ['price'],
  verticalLine: ['time'],
  rectangle: ['points'],
  circle: ['points'],
  ellipse: ['points'],
  rotatedRectangle: ['points'],
  priceRange: ['points'],
  dateRange: ['points'],
  datePriceRange: ['points'],
  longPosition: ['points'],
  shortPosition: ['points'],
  forecast: ['points'],
  projection: ['points'],
  sector: ['points'],
  barsPattern: ['points', { bars: isListOf(isBar, 1, SHARED_SESSION_LIMITS.pathPoints) }],
  trianglePattern: ['points'],
  abcdPattern: ['points'],
  xabcdPattern: ['points'],
  cypherPattern: ['points'],
  threeDrivesPattern: ['points'],
  headShouldersPattern: ['points'],
  elliottImpulseWave: ['points'],
  elliottCorrectiveWave: ['points'],
  elliottDoubleComboWave: ['points'],
  elliottTripleComboWave: ['points'],
  elliottTriangleWave: ['points'],
  anchoredVwap: ['point'],
  anchoredVolumeProfile: ['point'],
  fixedRangeVolumeProfile: ['points'],
  fibRetracement: ['points'],
  fibExtension: ['points'],
  trendBasedFibExtension: ['points'],
  fibFan: ['points'],
  fibSpeedResistanceFan: ['points'],
  fibArcs: ['points'],
  fibSpeedResistanceArcs: ['points'],
  fibCircles: ['points'],
  fibWedge: ['points'],
  fibSpiral: ['points'],
  fibChannel: ['points'],
  fibTimeZone: ['points'],
  trendBasedFibTime: ['points'],
  cyclicLines: ['points'],
  timeCycles: ['points'],
  sineLine: ['points'],
  gannFan: ['points'],
  gannBox: ['points'],
  gannSquare: ['points'],
  gannSquareFixed: ['points'],
  triangle: ['points'],
  curve: ['points'],
  doubleCurve: ['points'],
  arc: ['points'],
  polyline: ['points'],
  pitchfork: ['points'],
  schiffPitchfork: ['points'],
  modifiedSchiffPitchfork: ['points'],
  insidePitchfork: ['points'],
  pitchfan: ['points'],
  parallelChannel: ['points'],
  regressionTrend: ['points'],
  flatTopBottom: ['points'],
  disjointChannel: ['points'],
  path: ['path'],
  brush: ['path'],
  highlighter: ['path'],
  note: ['point', TEXT_FIELDS],
  callout: ['points', TEXT_FIELDS],
  comment: ['point', TEXT_FIELDS],
  anchoredText: ['position', TEXT_FIELDS],
  anchoredNote: ['position', TEXT_FIELDS],
  priceLabel: ['point', TEXT_FIELDS],
  priceNote: ['points', TEXT_FIELDS],
  pin: ['point'],
  icon: ['point', { iconName: isOneOf(USER_DRAWING_ICON_NAMES) }],
  flagMark: ['point'],
  emoji: ['point', TEXT_FIELDS],
  sticker: ['point', TEXT_FIELDS],
  balloon: ['point', TEXT_FIELDS],
  signpost: ['point', TEXT_FIELDS],
  table: ['point', { cells: isTable, textAlign: TEXT_FIELDS.textAlign! }],
  textLabel: ['point', TEXT_FIELDS],
};
export const SHARED_DRAWING_KINDS = Object.keys(DRAWING_SHAPES) as readonly SharedDrawingKind[];

const geometryFields = (kind: UserDrawingKind, geometry: DrawingGeometry): Fields => {
  switch (geometry) {
    case 'points': {
      const count = getRequiredAnchorCount(kind);
      return { points: isListOf(isAnchor, count, count) };
    }
    case 'path':
      return { points: isListOf(isAnchor, 2, SHARED_SESSION_LIMITS.pathPoints) };
    case 'point':
      return { point: isAnchor };
    case 'position':
      return { position: isShape({ x: isInRange(0, 1), y: isInRange(0, 1) }) };
    case 'price':
      return { price: isPrice };
    case 'time':
      return { time: isTime };
  }
};

const DRAWING_FIELDS = new Map<unknown, Fields>(
  SHARED_DRAWING_KINDS.map((kind) => {
    const [geometry, extra] = DRAWING_SHAPES[kind];
    const fields: Fields = {
      id: isId,
      kind: isString,
      paneId: isOneOf([SHARED_SESSION_PANE_ID]),
      visible: isBoolean,
      locked: isBoolean,
      createdAt: isTime,
      updatedAt: isTime,
      style: isStyle,
      ...geometryFields(kind, geometry),
      ...extra,
    };
    return [kind, fields];
  }),
);
const DRAWING_OPTIONAL: Fields = { name: isStringUpTo(SHARED_SESSION_LIMITS.nameLength) };

/**
 * Checks one drawing. A chart checks what it sends here too, on a JSON copy: in memory a drawing can
 * hold `name: undefined`, which this refuses.
 */
export const parseSharedDrawing = (value: unknown): SharedParseResult<UserDrawing> => {
  if (!isRecord(value)) return { ok: false, error: 'drawing is not an object' };
  const fields = DRAWING_FIELDS.get(value.kind);
  if (value.kind === 'image') return { ok: false, error: 'images are not shared' };
  if (!fields) return { ok: false, error: 'unknown drawing kind' };
  const bad = findBadField(value, fields, DRAWING_OPTIONAL);
  return bad === null
    ? { ok: true, value: value as unknown as UserDrawing }
    : { ok: false, error: `bad drawing field "${bad.slice(0, 64)}"` };
};
const isDrawing: Check = (value) => parseSharedDrawing(value).ok;

const isRecordOfDrawing = isShape({ drawing: isDrawing, z: isOrderKey, rev: isCount, by: isId });
const isMember = isShape({ memberId: isId, name: isName, role: isRole, guest: isBoolean });
/** No honest list is longer than a full room. */
const isRoomListOf = (check: Check): Check => isListOf(check, 0, SHARED_SESSION_LIMITS.drawings);

const isViewShape = isShape({ startTime: isTime, endTime: isTime, priceMin: isPrice, priceMax: isPrice });
/** The same bounds as for a view a chart is told to show, so what arrives can always be followed. */
const isView: Check = (value) => {
  if (!isViewShape(value)) return false;
  const { startTime, endTime, priceMin, priceMax } = value as SharedView;
  const { viewTimeRange, viewPriceShare } = SHARED_SESSION_LIMITS;
  const smallest = Math.max(Math.abs(priceMin), Math.abs(priceMax)) * viewPriceShare;
  return endTime - startTime >= viewTimeRange && priceMax > priceMin && priceMax - priceMin >= smallest;
};

const PRESENCE_FIELDS: Fields = {
  cursor: isNullOr(isShape({ time: isTime, price: isPrice })),
  view: isView,
  interval: isText(SHARED_SESSION_LIMITS.intervalLength),
};

type MessageShape = readonly [required: Fields, optional?: Fields];

const CLIENT_MESSAGES = new Map<unknown, MessageShape>([
  ['hello', [{ v: isOneOf([SHARED_SESSION_VERSION]), clientId: isId }, { lastSeq: isCount }]],
  [
    'change',
    [
      {
        opId: isId,
        upserts: isListOf(isShape({ drawing: isDrawing, z: isOrderKey, baseRev: isCount }, { restore: isBoolean })),
        deletes: isListOf(isShape({ id: isId, baseRev: isCount })),
      },
    ],
  ],
  ['preview', [{ drawing: isNullOr(isDrawing) }]],
  ['presence', [PRESENCE_FIELDS, { following: isId }]],
  ['bring', [{}]],
  ['seen', [{ chars: isCount }]],
]);

const SERVER_MESSAGES = new Map<unknown, MessageShape>([
  [
    'welcome',
    [
      {
        memberId: isId,
        role: isRole,
        seq: isCount,
        market: isText(SHARED_SESSION_LIMITS.marketLength),
        drawings: isRoomListOf(isRecordOfDrawing),
        members: isListOf(isMember, 0, SHARED_SESSION_LIMITS.members),
      },
    ],
  ],
  [
    'changes',
    [{ seq: isCount, opId: isId, by: isId, upserts: isRoomListOf(isRecordOfDrawing), deletes: isRoomListOf(isId) }],
  ],
  ['rejected', [{ opId: isId, reason: isOneOf(SHARED_CHANGE_REJECTIONS), current: isRoomListOf(isRecordOfDrawing) }]],
  ['preview', [{ memberId: isId, drawing: isNullOr(isDrawing) }]],
  ['presence', [{ memberId: isId, ...PRESENCE_FIELDS }, { following: isId }]],
  ['bring', [{ memberId: isId }]],
  ['ended', [{ reason: isOneOf(SHARED_SESSION_END_REASONS) }]],
]);

const MEMBER_EVENTS = new Map<unknown, MessageShape>([
  ['joined', [{ event: isString, member: isMember }]],
  ['left', [{ event: isString, memberId: isId }]],
  ['role', [{ event: isString, memberId: isId, role: isRole }]],
  ['renamed', [{ event: isString, memberId: isId, name: isName }]],
]);

const checkMessage = <T>(
  value: unknown,
  shapeOf: (message: Record<string, unknown>) => MessageShape | undefined,
): SharedParseResult<T> => {
  if (!isRecord(value)) return { ok: false, error: 'message is not an object' };
  const shape = shapeOf(value);
  if (!shape) return { ok: false, error: 'unknown message' };
  const bad = findBadField(value, { type: isString, ...shape[0] }, shape[1]);
  return bad === null
    ? { ok: true, value: value as T }
    : { ok: false, error: `bad field "${bad.slice(0, 64)}" in ${String(value.type)}` };
};

/** Each drawing once per change, so the order inside a change never matters. Only creating has no `baseRev`. */
const checkChange = ({ upserts, deletes }: ChangeMessage): string | null => {
  if (upserts.length + deletes.length === 0) return 'empty change';
  if (deletes.some(({ baseRev }) => baseRev === 0)) return 'a delete needs its baseRev';
  if (upserts.some(({ baseRev, restore }) => restore && baseRev === 0)) return 'a restore needs its baseRev';
  const ids = [...upserts.map(({ drawing }) => drawing.id), ...deletes.map(({ id }) => id)];
  return new Set(ids).size === ids.length ? null : 'a drawing appears twice in one change';
};

const isPreviewTooLarge = ({ drawing }: PreviewMessage): boolean =>
  drawing !== null && getUtf8Size(JSON.stringify({ type: 'preview', drawing })) > SHARED_SESSION_LIMITS.previewBytes;

/** Checks a client message that is already an object. The server uses `decodeSharedClientMessage`. */
export const parseSharedClientMessage = (value: unknown): SharedParseResult<SharedClientMessage> => {
  const result = checkMessage<SharedClientMessage>(value, ({ type }) => CLIENT_MESSAGES.get(type));
  if (!result.ok) return result;
  const message = result.value;
  if (message.type === 'preview' && isPreviewTooLarge(message)) return { ok: false, error: 'preview too large' };
  const error = message.type === 'change' ? checkChange(message) : null;
  return error === null ? result : { ok: false, error };
};

const checkServerMessage = (message: SharedServerMessage): string | null => {
  switch (message.type) {
    case 'preview':
      return isPreviewTooLarge(message) ? 'preview too large' : null;
    case 'changes': {
      const ids = [...message.upserts.map(({ drawing }) => drawing.id), ...message.deletes];
      return new Set(ids).size === ids.length ? null : 'a drawing appears twice in one change';
    }
    case 'welcome':
      return message.members.some(({ memberId }) => memberId === message.memberId)
        ? null
        : 'members lacks the receiver';
    default:
      return null;
  }
};

/** Checks a server message. A client ends the session on one that fails: the limits apply on both sides. */
export const parseSharedServerMessage = (value: unknown): SharedParseResult<SharedServerMessage> => {
  const result = checkMessage<SharedServerMessage>(value, ({ type, event }) =>
    type === 'member' ? MEMBER_EVENTS.get(event) : SERVER_MESSAGES.get(type),
  );
  if (!result.ok) return result;
  const error = checkServerMessage(result.value);
  return error === null ? result : { ok: false, error };
};

/** Size in UTF-8, counted by hand because TextEncoder is not in every runtime this file runs in. */
export const getUtf8Size = (text: string): number => {
  let size = text.length;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    if (code < 0x80) continue;
    // Both halves of a surrogate pair add one, which makes its four bytes.
    const isPairStart = code >= 0xd800 && code < 0xdc00 && (text.charCodeAt(index + 1) & 0xfc00) === 0xdc00;
    if (isPairStart) {
      size += 2;
      index++;
    } else size += code < 0x800 ? 1 : 2;
  }
  return size;
};

/** The text of a client message. `SHARED_PING` goes as it is, without quotes. */
export const encodeSharedClientMessage = (message: SharedClientMessage | typeof SHARED_PING): string =>
  typeof message === 'string' ? message : JSON.stringify(message);

/** Reads one raw client message: its size first, then JSON, then every field. */
export const decodeSharedClientMessage = (text: string): SharedParseResult<SharedClientMessage> => {
  const { messageBytes } = SHARED_SESSION_LIMITS;
  if (text.length > messageBytes || getUtf8Size(text) > messageBytes) return { ok: false, error: 'message too large' };
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, error: 'message is not JSON' };
  }
  return parseSharedClientMessage(value);
};

// ---------------------------------------------------------------------------------------------
// Order keys: base-62 fractions compared as text.
// ---------------------------------------------------------------------------------------------

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
/** Keys at either end count up or down in this many digits, so they stay short however many are added. */
const END_KEY_DIGITS = 8;
const END_KEY_LIMIT = DIGITS.length ** END_KEY_DIGITS;

const readEndKey = (key: string): number => {
  let value = 0;
  for (let index = 0; index < END_KEY_DIGITS; index++) value = value * 62 + DIGITS.indexOf(key[index] ?? '0');
  return value;
};

const writeEndKey = (value: number): string => {
  let key = '';
  for (let rest = value, index = 0; index < END_KEY_DIGITS; index++, rest = Math.floor(rest / 62))
    key = DIGITS[rest % 62]! + key;
  return key.replace(/0+$/, '');
};

/** A short key strictly between two others. `null` is the open end. */
const midpoint = (before: string, after: string | null): string => {
  let prefix = '';
  let end = after;
  for (let index = 0; ; index++) {
    const low = DIGITS.indexOf(before[index] ?? '0');
    const high = end === null ? DIGITS.length : DIGITS.indexOf(end[index] ?? '0');
    if (high - low > 1) return prefix + DIGITS[Math.floor((low + high) / 2)]!;
    prefix += DIGITS[low]!;
    // One digit apart: anything after `before` in the next digits is still below `after`.
    if (high > low) end = null;
  }
};

/** A key that sorts between `before` (further back) and `after` (further front). `null` means there is none. */
export const createOrderKeyBetween = (before: string | null, after: string | null): string => {
  if (before !== null && after !== null) {
    if (before >= after) throw new RangeError('Order keys must be different and in order');
    return midpoint(before, after);
  }
  if (before !== null) {
    const next = readEndKey(before) + 1;
    return next < END_KEY_LIMIT ? writeEndKey(next) : midpoint(before, null);
  }
  if (after !== null) {
    const previous = readEndKey(after) - 1;
    return previous > 0 ? writeEndKey(previous) : midpoint('', after);
  }
  return midpoint('', null);
};

/** Back to front, the same on every client. */
export const compareSharedDrawings = (
  a: Pick<SharedDrawingRecord, 'drawing' | 'z'>,
  b: Pick<SharedDrawingRecord, 'drawing' | 'z'>,
): number => {
  if (a.z !== b.z) return a.z < b.z ? -1 : 1;
  if (a.drawing.id === b.drawing.id) return 0;
  return a.drawing.id < b.drawing.id ? -1 : 1;
};

// ---------------------------------------------------------------------------------------------
// The room.
// ---------------------------------------------------------------------------------------------

export interface SharedAppliedChange {
  opId: string;
  /** The person who made it. */
  by: string;
  /** The room's `seq` once it was applied. */
  seq: number;
}

export interface SharedDeletedDrawing {
  id: string;
  /** The person who deleted it. */
  by: string;
  seq: number;
}

export interface SharedRoomState {
  readonly seq: number;
  readonly drawings: ReadonlyMap<string, SharedDrawingRecord>;
  /** Deleted drawings by id, oldest first. */
  readonly deleted: RoomMemory<SharedDeletedDrawing>;
  /** Changes that altered the room, each under its author and id, oldest first. */
  readonly applied: RoomMemory<SharedAppliedChange>;
  /** Kept in step with `drawings`, for the room limit. */
  readonly bytes: number;
}

export interface SharedRoomSnapshot {
  seq: number;
  drawings: readonly SharedDrawingRecord[];
  /** Both oldest first: the values of a room's `deleted` and `applied`. */
  deleted?: Iterable<SharedDeletedDrawing>;
  applied?: Iterable<SharedAppliedChange>;
}

const getAppliedKey = (by: string, opId: string): string => JSON.stringify([by, opId]);

const getRecordBytes = ({ drawing, z }: Pick<SharedDrawingRecord, 'drawing' | 'z'>): number =>
  getUtf8Size(JSON.stringify(drawing)) + z.length;

/** An empty room, or one read back from storage. */
export const createSharedRoom = (snapshot: SharedRoomSnapshot = { seq: 0, drawings: [] }): SharedRoomState => ({
  seq: snapshot.seq,
  drawings: new Map(snapshot.drawings.map((record) => [record.drawing.id, record])),
  deleted: RoomMemory.from(snapshot.deleted ?? [], ({ id }) => id, {
    perPerson: SHARED_SESSION_LIMITS.rememberedDeletes,
    total: SHARED_SESSION_LIMITS.roomRememberedDeletes,
    kept: 0,
  }),
  applied: RoomMemory.from(snapshot.applied ?? [], ({ by, opId }) => getAppliedKey(by, opId), {
    perPerson: SHARED_SESSION_LIMITS.rememberedChanges,
    total: SHARED_SESSION_LIMITS.roomRememberedChanges,
    // A client waits for each answer before it sends more, so this is the only one it can send again.
    kept: 1,
  }),
  bytes: snapshot.drawings.reduce((bytes, record) => bytes + getRecordBytes(record), 0),
});

/** The room as `createSharedRoom` reads it back. */
export const createSharedSnapshot = (state: SharedRoomState): Required<SharedRoomSnapshot> => ({
  seq: state.seq,
  drawings: [...state.drawings.values()],
  deleted: [...state.deleted.values()],
  applied: [...state.applied.values()],
});

/**
 * The server says who is there and who left. It only decides whose entries a full room forgets first. After
 * `createSharedRoom` everyone counts as gone until they are noted or change something.
 */
export const noteSharedPresence = (state: SharedRoomState, memberId: string, isPresent: boolean): void => {
  state.deleted.notePresence(memberId, isPresent);
  state.applied.notePresence(memberId, isPresent);
};

export type SharedChangeResult =
  /** Store `state` and send `message` to everyone, the author too. */
  | { type: 'applied'; state: SharedRoomState; message: ChangesMessage }
  /** It altered nothing, and the room keeps no trace of it. Send `message` to the author only. */
  | { type: 'unchanged'; state: SharedRoomState; message: ChangesMessage }
  /** This person's change was accepted before. Send `message` to them only. */
  | { type: 'duplicate'; state: SharedRoomState; message: ChangesMessage }
  /** No part of it was applied. Send `message` to the author only. */
  | { type: 'rejected'; state: SharedRoomState; message: RejectedMessage };

/** Compares JSON values, whatever the order of their fields. An undefined field is one that is not there. */
export const isSameSharedValue = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => isSameSharedValue(item, b[index]));
  }
  if (!isRecord(a) || !isRecord(b)) return false;
  const [keys, others] = [a, b].map((value) => Object.keys(value).filter((key) => value[key] !== undefined));
  return keys!.length === others!.length && keys!.every((key) => isSameSharedValue(a[key], b[key]));
};

/**
 * Applies one validated change, all of it or nothing. The last change to a drawing wins, whatever its `baseRev`,
 * but an edit never brings back a drawing the room does not have. The server checks the rate before it calls this.
 * The cost depends on the change and the drawings in the room, never on how much the room remembers.
 */
export const applyChange = (
  state: SharedRoomState,
  author: Pick<SharedMember, 'memberId' | 'role'>,
  change: ChangeMessage,
): SharedChangeResult => {
  const { opId } = change;
  const by = author.memberId;
  const reject = (reason: SharedChangeRejection): SharedChangeResult => {
    const ids = [...change.upserts.map(({ drawing }) => drawing.id), ...change.deletes.map(({ id }) => id)];
    const current = ids.flatMap((id) => state.drawings.get(id) ?? []);
    return { type: 'rejected', state, message: { type: 'rejected', opId, reason, current } };
  };
  if (!canSendSharedMessage(author.role, 'change')) return reject('readOnly');

  const key = getAppliedKey(by, opId);
  const before = state.applied.get(key);
  if (before) {
    const message: ChangesMessage = { type: 'changes', ...before, upserts: [], deletes: [] };
    return { type: 'duplicate', state, message };
  }

  for (const { drawing, baseRev, restore } of change.upserts) {
    const isKnown = state.drawings.has(drawing.id);
    if (baseRev === 0 && (isKnown || state.deleted.has(drawing.id))) return reject('idTaken');
    if (baseRev > 0 && !isKnown && !restore) return reject('gone');
  }

  const next = state.seq + 1;
  const drawings = new Map(state.drawings);
  let { bytes } = state;
  const deletes: string[] = [];
  for (const { id } of change.deletes) {
    const existing = drawings.get(id);
    if (!existing) continue;
    bytes -= getRecordBytes(existing);
    drawings.delete(id);
    deletes.push(id);
  }
  const upserts: SharedDrawingRecord[] = [];
  for (const { drawing, z } of change.upserts) {
    const existing = drawings.get(drawing.id);
    if (existing && existing.z === z && isSameSharedValue(existing.drawing, drawing)) continue;
    const record: SharedDrawingRecord = { drawing, z, rev: next, by };
    bytes += getRecordBytes(record) - (existing ? getRecordBytes(existing) : 0);
    drawings.set(drawing.id, record);
    upserts.push(record);
  }

  const { drawings: maxDrawings, roomBytes } = SHARED_SESSION_LIMITS;
  if (drawings.size > maxDrawings && drawings.size > state.drawings.size) return reject('tooManyDrawings');
  if (bytes > roomBytes && bytes > state.bytes) return reject('roomFull');

  if (upserts.length + deletes.length === 0) {
    const message: ChangesMessage = { type: 'changes', seq: state.seq, opId, by, upserts, deletes };
    return { type: 'unchanged', state, message };
  }
  const applied = state.applied.update([{ opId, by, seq: next }]);
  const deleted = state.deleted.update(
    deletes.map((id) => ({ id, by, seq: next })),
    upserts.map(({ drawing }) => drawing.id),
  );
  const message: ChangesMessage = { type: 'changes', seq: next, opId, by, upserts, deletes };
  return { type: 'applied', state: { seq: next, drawings, deleted, applied, bytes }, message };
};

/** The room as a `welcome` lists it, back to front. */
export const listSharedDrawings = (state: SharedRoomState): SharedDrawingRecord[] =>
  [...state.drawings.values()].sort(compareSharedDrawings);

// ---------------------------------------------------------------------------------------------
// A client's copy of the room.
// ---------------------------------------------------------------------------------------------

/** What a client holds of the room. Its own unconfirmed changes are not in it. */
export interface SharedRoomCopy {
  readonly seq: number;
  readonly drawings: ReadonlyMap<string, SharedDrawingRecord>;
  /** Kept in step with `drawings`, for the room limit. */
  readonly bytes: number;
}

export interface SharedCopyResult {
  /**
   * - `applied`: use `copy` from now on.
   * - `ignored`: the client has this already. It can still confirm one of its own changes.
   * - `gap`: a change is missing. The client sends `hello` with its `lastSeq` and waits for the `welcome`.
   * - `overLimit`: more than a room may hold. The client ends the session.
   */
  type: 'applied' | 'ignored' | 'gap' | 'overLimit';
  copy: SharedRoomCopy | null;
}

const takeWithinLimits = (copy: SharedRoomCopy | null, next: SharedRoomCopy): SharedCopyResult => {
  const { drawings, roomBytes } = SHARED_SESSION_LIMITS;
  return next.drawings.size > drawings || next.bytes > roomBytes
    ? { type: 'overLimit', copy }
    : { type: 'applied', copy: next };
};

/** Puts a `welcome` or `changes` on a client's copy, which is null before the first `welcome`. */
export const applyToSharedCopy = (
  copy: SharedRoomCopy | null,
  message: WelcomeMessage | ChangesMessage,
): SharedCopyResult => {
  if (message.type === 'welcome') {
    const drawings = new Map(message.drawings.map((record) => [record.drawing.id, record]));
    const bytes = message.drawings.reduce((sum, record) => sum + getRecordBytes(record), 0);
    return takeWithinLimits(copy, { seq: message.seq, drawings, bytes });
  }
  if (copy && message.seq <= copy.seq) return { type: 'ignored', copy };
  // A confirmation has no content, so one that is ahead tells of a change that never arrived.
  const isConfirmation = message.upserts.length + message.deletes.length === 0;
  if (!copy || isConfirmation || message.seq > copy.seq + 1) return { type: 'gap', copy };
  const drawings = new Map(copy.drawings);
  let { bytes } = copy;
  const remove = (id: string): void => {
    const existing = drawings.get(id);
    if (existing) bytes -= getRecordBytes(existing);
  };
  for (const id of message.deletes) {
    remove(id);
    drawings.delete(id);
  }
  for (const record of message.upserts) {
    remove(record.drawing.id);
    bytes += getRecordBytes(record);
    drawings.set(record.drawing.id, record);
  }
  return takeWithinLimits(copy, { seq: message.seq, drawings, bytes });
};
