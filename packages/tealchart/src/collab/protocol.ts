/**
 * Shared chart sessions, wire version 1: the messages, their limits and the room's rules.
 * The room server runs this file too, so it uses no DOM, React or Node API. See "Shared chart sessions" in CLAUDE.md.
 */

import type { BarsPatternBarSnapshot, UserDrawing, UserDrawingKind, UserDrawingStyle } from '../drawings/types';
import type { SharedIndicatorStyle, SharedInputValue } from './sharedIndicators';

import {
  getRequiredAnchorCount,
  MAX_USER_DRAWING_TABLE_COLUMNS,
  MAX_USER_DRAWING_TABLE_ROWS,
  normalizeUserDrawingStyle,
  USER_DRAWING_ICON_NAMES,
  USER_DRAWING_TREND_LINE_EXTENDS,
} from '../drawings/types';
import { RoomMemory } from './roomMemory';
import { cleanIndicatorInputs, cleanIndicatorStyles, isPlainColor } from './sharedIndicators';

export const SHARED_SESSION_VERSION = 1;
/** The price pane, the only one whose drawings reach a connection without `indicators`. */
export const SHARED_SESSION_PANE_ID = 'main';

/**
 * What a connection can take beyond the first messages of version 1, said in its `hello`. The server remembers it
 * per connection, and gives one without `indicators` what `withoutIndicators` leaves.
 */
export const SHARED_ABILITIES = ['indicators'] as const;
export type SharedAbility = (typeof SHARED_ABILITIES)[number];

export const SHARED_SESSION_LIMITS = {
  /** UTF-8 size of one client message. A `welcome` holds the whole room, so server messages can be larger. */
  messageBytes: 64 * 1024,
  /** UTF-8 size of one preview, without the `memberId` the server adds. */
  previewBytes: 16 * 1024,
  drawings: 2_000,
  /** Each one runs its script on everybody's device. */
  indicators: 25,
  /** UTF-8 size of one indicator. */
  indicatorBytes: 16 * 1024,
  indicatorFields: 64,
  /** UTF-8 size of every drawing and indicator in the room, each with its order key. */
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
 * - `gone`: it edits something the room does not have. `current` lacks those; the rest can be sent as a new change.
 * - `idTaken`: it creates something with an id that was used before. The client gives its new ones new ids.
 * - `invalid`: it has a built-in indicator this room does not know, or one that is never shared.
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
  'tooManyIndicators',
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

/**
 * Where an indicator comes from. Nothing here or in `SharedIndicator` can hold its code.
 * - `builtin`: part of the chart, so everybody can run it.
 * - `listed`: `ref` and `name` are those of its public listing. Whoever may use it sees it.
 * - `private`: anything else, such as one the user wrote. Nobody learns more than that it is there.
 */
export type SharedIndicatorSource =
  { type: 'builtin'; id: string } | { type: 'listed'; ref: string; name: string } | { type: 'private' };

export interface SharedIndicator {
  id: string;
  source: SharedIndicatorSource;
  /** `main` or the id of its pane (`indicators/indicatorPanes.ts`). */
  paneId: string;
  visible: boolean;
  /** Only for a built-in, as the settings of the others are their user's own. The room cleans both. */
  inputs?: Readonly<Record<string, SharedInputValue>>;
  styles?: readonly SharedIndicatorStyle[];
}

/** An indicator as the room holds it. The fields mean what they do for a drawing, and `z` orders the panes too. */
export interface SharedIndicatorRecord {
  indicator: SharedIndicator;
  z: string;
  rev: number;
  by: string;
}

export interface SharedIndicatorUpsert {
  indicator: SharedIndicator;
  z: string;
  baseRev: number;
  restore?: boolean;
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
  /** `SHARED_ABILITIES` of this client. Ones the server does not know are ignored. */
  can?: readonly string[];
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
  indicatorUpserts?: readonly SharedIndicatorUpsert[];
  indicatorDeletes?: readonly SharedDrawingDelete[];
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
  /** Missing from a server that does not share indicators. */
  indicators?: readonly SharedIndicatorRecord[];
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
  indicatorUpserts?: readonly SharedIndicatorRecord[];
  indicatorDeletes?: readonly string[];
}

export interface RejectedMessage {
  type: 'rejected';
  opId: string;
  reason: SharedChangeRejection;
  /** The room's version of each drawing the change named. One missing here is not in the room. */
  current: readonly SharedDrawingRecord[];
  /** The same for indicators. */
  currentIndicators?: readonly SharedIndicatorRecord[];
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

const isColor: Check = isPlainColor;
/** One that an indicator opened, as `createIndicatorPaneId` names it. */
const isPaneId: Check = (value) =>
  value === SHARED_SESSION_PANE_ID ||
  (typeof value === 'string' && value.startsWith('pane:') && isId(value.slice('pane:'.length)));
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
      paneId: isPaneId,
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

const isListed = isShape({ type: isOneOf(['listed']), ref: isId, name: isName });
const isBuiltin = isShape({ type: isOneOf(['builtin']), id: isId });
const isPrivate = isShape({ type: isOneOf(['private']) });
const isInputValue: Check = (value) =>
  isFiniteNumber(value) || isBoolean(value) || isStringUpTo(SHARED_SESSION_LIMITS.tableCellLength)(value);
const isInputs: Check = (value) =>
  isRecord(value) &&
  Object.keys(value).length <= SHARED_SESSION_LIMITS.indicatorFields &&
  Object.values(value).every(isInputValue);
const INDICATOR_FIELDS: Fields = { id: isId, paneId: isPaneId, visible: isBoolean };
const isBuiltinIndicator = isShape(
  { ...INDICATOR_FIELDS, source: isBuiltin },
  { inputs: isInputs, styles: isListOf(isInputs, 0, SHARED_SESSION_LIMITS.indicatorFields) },
);
const isNamedIndicator = isShape({ ...INDICATOR_FIELDS, source: (value) => isListed(value) || isPrivate(value) });
const isIndicator: Check = (value) =>
  (isBuiltinIndicator(value) || isNamedIndicator(value)) &&
  getUtf8Size(JSON.stringify(value)) <= SHARED_SESSION_LIMITS.indicatorBytes;
/** Checks one indicator, as a chart does before it sends one. */
export const parseSharedIndicator = (value: SharedIndicator): SharedIndicator | null => (isIndicator(value) ? value : null);
const isRecordOfIndicator = isShape({ indicator: isIndicator, z: isOrderKey, rev: isCount, by: isId });
const isIndicatorListOf = (check: Check): Check => isListOf(check, 0, SHARED_SESSION_LIMITS.indicators);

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
  ['hello', [
      { v: isOneOf([SHARED_SESSION_VERSION]), clientId: isId },
      { lastSeq: isCount, can: isListOf(isText(32), 0, 16) },
    ]],
  [
    'change',
    [
      {
        opId: isId,
        upserts: isListOf(isShape({ drawing: isDrawing, z: isOrderKey, baseRev: isCount }, { restore: isBoolean })),
        deletes: isListOf(isShape({ id: isId, baseRev: isCount })),
      },
      {
        indicatorUpserts: isIndicatorListOf(
          isShape({ indicator: isIndicator, z: isOrderKey, baseRev: isCount }, { restore: isBoolean }),
        ),
        indicatorDeletes: isIndicatorListOf(isShape({ id: isId, baseRev: isCount })),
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
      { indicators: isIndicatorListOf(isRecordOfIndicator) },
    ],
  ],
  [
    'changes',
    [
      { seq: isCount, opId: isId, by: isId, upserts: isRoomListOf(isRecordOfDrawing), deletes: isRoomListOf(isId) },
      { indicatorUpserts: isIndicatorListOf(isRecordOfIndicator), indicatorDeletes: isIndicatorListOf(isId) },
    ],
  ],
  [
    'rejected',
    [
      { opId: isId, reason: isOneOf(SHARED_CHANGE_REJECTIONS), current: isRoomListOf(isRecordOfDrawing) },
      { currentIndicators: isIndicatorListOf(isRecordOfIndicator) },
    ],
  ],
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

const APPEARS_TWICE = 'a drawing or indicator appears twice in one change';
const hasEachOnce = (ids: readonly string[]): boolean => new Set(ids).size === ids.length;
/** Drawings and indicators share their ids, so one never has the id of the other. */
const listChangedIds = ({ upserts, deletes, indicatorUpserts, indicatorDeletes }: ChangeMessage): string[] => [
  ...upserts.map(({ drawing }) => drawing.id),
  ...deletes.map(({ id }) => id),
  ...(indicatorUpserts ?? []).map(({ indicator }) => indicator.id),
  ...(indicatorDeletes ?? []).map(({ id }) => id),
];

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

/** Each id once per change, so the order inside a change never matters. Only creating has no `baseRev`. */
const checkChange = (change: ChangeMessage): string | null => {
  const upserts = [...change.upserts, ...(change.indicatorUpserts ?? [])];
  const deletes = [...change.deletes, ...(change.indicatorDeletes ?? [])];
  if (upserts.length + deletes.length === 0) return 'empty change';
  if (deletes.some(({ baseRev }) => baseRev === 0)) return 'a delete needs its baseRev';
  if (upserts.some(({ baseRev, restore }) => restore && baseRev === 0)) return 'a restore needs its baseRev';
  return hasEachOnce(listChangedIds(change)) ? null : APPEARS_TWICE;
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
      const { upserts, deletes, indicatorUpserts = [], indicatorDeletes = [] } = message;
      const changed = [...upserts.map(({ drawing }) => drawing.id), ...indicatorUpserts.map(({ indicator }) => indicator.id)];
      return hasEachOnce([...changed, ...deletes, ...indicatorDeletes]) ? null : APPEARS_TWICE;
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

export const compareSharedIndicators = (
  a: Pick<SharedIndicatorRecord, 'indicator' | 'z'>,
  b: Pick<SharedIndicatorRecord, 'indicator' | 'z'>,
): number => {
  if (a.z !== b.z) return a.z < b.z ? -1 : 1;
  if (a.indicator.id === b.indicator.id) return 0;
  return a.indicator.id < b.indicator.id ? -1 : 1;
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

/** A deleted drawing or indicator. */
export interface SharedDeletedDrawing {
  id: string;
  /** The person who deleted it. */
  by: string;
  seq: number;
}

export interface SharedRoomState {
  readonly seq: number;
  readonly drawings: ReadonlyMap<string, SharedDrawingRecord>;
  readonly indicators: ReadonlyMap<string, SharedIndicatorRecord>;
  /** Deleted drawings and indicators by id, oldest first. */
  readonly deleted: RoomMemory<SharedDeletedDrawing>;
  /** Changes that altered the room, each under its author and id, oldest first. */
  readonly applied: RoomMemory<SharedAppliedChange>;
  /** Kept in step with `drawings` and `indicators`, for the room limit. */
  readonly bytes: number;
}

export interface SharedRoomSnapshot {
  seq: number;
  drawings: readonly SharedDrawingRecord[];
  /** Missing from a room stored before indicators were shared. */
  indicators?: readonly SharedIndicatorRecord[];
  /** Both oldest first: the values of a room's `deleted` and `applied`. */
  deleted?: Iterable<SharedDeletedDrawing>;
  applied?: Iterable<SharedAppliedChange>;
}

const getAppliedKey = (by: string, opId: string): string => JSON.stringify([by, opId]);

const getRecordBytes = (
  record: Pick<SharedDrawingRecord, 'drawing' | 'z'> | Pick<SharedIndicatorRecord, 'indicator' | 'z'>,
): number => getUtf8Size(JSON.stringify('drawing' in record ? record.drawing : record.indicator)) + record.z.length;
const sumBytes = (records: readonly Parameters<typeof getRecordBytes>[0][]): number =>
  records.reduce((bytes, record) => bytes + getRecordBytes(record), 0);

/** An empty room, or one read back from storage. */
export const createSharedRoom = (snapshot: SharedRoomSnapshot = { seq: 0, drawings: [] }): SharedRoomState => ({
  seq: snapshot.seq,
  drawings: new Map(snapshot.drawings.map((record) => [record.drawing.id, record])),
  indicators: new Map(snapshot.indicators?.map((record) => [record.indicator.id, record])),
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
  bytes: sumBytes([...snapshot.drawings, ...(snapshot.indicators ?? [])]),
});

/** The room as `createSharedRoom` reads it back. */
export const createSharedSnapshot = (state: SharedRoomState): Required<SharedRoomSnapshot> => ({
  seq: state.seq,
  drawings: [...state.drawings.values()],
  indicators: [...state.indicators.values()],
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

/** The indicator with only what this built-in has, or null for one that is never shared or that nobody knows. */
export const cleanSharedIndicator = (indicator: SharedIndicator): SharedIndicator | null => {
  const { source, inputs, styles, ...rest } = indicator;
  if (source.type !== 'builtin') return { ...rest, source };
  const keptInputs = cleanIndicatorInputs(source.id, inputs ?? {});
  const keptStyles = cleanIndicatorStyles(source.id, styles ?? []);
  return keptInputs && keptStyles && { ...rest, source, inputs: keptInputs, styles: keptStyles };
};

/**
 * Applies one validated change, all of it or nothing. The last change to a drawing wins, whatever its `baseRev`,
 * but an edit never brings back what the room does not have. The server checks the rate before it calls this.
 * The cost depends on the change and the drawings in the room, never on how much the room remembers.
 */
export const applyChange = (
  state: SharedRoomState,
  author: Pick<SharedMember, 'memberId' | 'role'>,
  change: ChangeMessage,
): SharedChangeResult => {
  const { opId, indicatorDeletes = [] } = change;
  const by = author.memberId;
  const reject = (reason: SharedChangeRejection): SharedChangeResult => {
    const ids = listChangedIds(change);
    const current = ids.flatMap((id) => state.drawings.get(id) ?? []);
    const currentIndicators = ids.flatMap((id) => state.indicators.get(id) ?? []);
    const message: RejectedMessage = { type: 'rejected', opId, reason, current };
    return { type: 'rejected', state, message: currentIndicators.length > 0 ? { ...message, currentIndicators } : message };
  };
  if (!canSendSharedMessage(author.role, 'change')) return reject('readOnly');

  const key = getAppliedKey(by, opId);
  const before = state.applied.get(key);
  if (before) {
    const message: ChangesMessage = { type: 'changes', ...before, upserts: [], deletes: [] };
    return { type: 'duplicate', state, message };
  }

  const indicatorEdits: SharedIndicatorUpsert[] = [];
  for (const edit of change.indicatorUpserts ?? []) {
    const indicator = cleanSharedIndicator(edit.indicator);
    if (!indicator) return reject('invalid');
    indicatorEdits.push({ ...edit, indicator });
  }
  const findRefusal = (
    id: string,
    { baseRev, restore }: Pick<SharedDrawingUpsert, 'baseRev' | 'restore'>,
    isKnown: boolean,
    isOtherKind: boolean,
  ): SharedChangeRejection | null => {
    if (isOtherKind || (baseRev === 0 && (isKnown || state.deleted.has(id)))) return 'idTaken';
    return baseRev > 0 && !isKnown && !restore ? 'gone' : null;
  };
  const { drawings: oldDrawings, indicators: oldIndicators } = state;
  for (const edit of change.upserts) {
    const { id } = edit.drawing;
    const refusal = findRefusal(id, edit, oldDrawings.has(id), oldIndicators.has(id));
    if (refusal) return reject(refusal);
  }
  for (const edit of indicatorEdits) {
    const { id } = edit.indicator;
    const refusal = findRefusal(id, edit, oldIndicators.has(id), oldDrawings.has(id));
    if (refusal) return reject(refusal);
  }

  const next = state.seq + 1;
  const drawings = new Map(oldDrawings);
  const indicators = new Map(oldIndicators);
  let { bytes } = state;
  const remove = (records: Map<string, Parameters<typeof getRecordBytes>[0]>, ids: readonly { id: string }[]): string[] =>
    ids.flatMap(({ id }) => {
      const existing = records.get(id);
      if (!existing) return [];
      bytes -= getRecordBytes(existing);
      records.delete(id);
      return id;
    });
  const deletes = remove(drawings, change.deletes);
  const removedIndicators = remove(indicators, indicatorDeletes);
  const upserts: SharedDrawingRecord[] = [];
  for (const { drawing, z } of change.upserts) {
    const existing = drawings.get(drawing.id);
    if (existing && existing.z === z && isSameSharedValue(existing.drawing, drawing)) continue;
    const record: SharedDrawingRecord = { drawing, z, rev: next, by };
    bytes += getRecordBytes(record) - (existing ? getRecordBytes(existing) : 0);
    drawings.set(drawing.id, record);
    upserts.push(record);
  }
  const indicatorUpserts: SharedIndicatorRecord[] = [];
  for (const { indicator, z } of indicatorEdits) {
    const existing = indicators.get(indicator.id);
    if (existing && existing.z === z && isSameSharedValue(existing.indicator, indicator)) continue;
    const record: SharedIndicatorRecord = { indicator, z, rev: next, by };
    bytes += getRecordBytes(record) - (existing ? getRecordBytes(existing) : 0);
    indicators.set(indicator.id, record);
    indicatorUpserts.push(record);
  }

  const { drawings: maxDrawings, indicators: maxIndicators, roomBytes } = SHARED_SESSION_LIMITS;
  if (drawings.size > maxDrawings && drawings.size > oldDrawings.size) return reject('tooManyDrawings');
  if (indicators.size > maxIndicators && indicators.size > oldIndicators.size) return reject('tooManyIndicators');
  if (bytes > roomBytes && bytes > state.bytes) return reject('roomFull');

  const removed = [...deletes, ...removedIndicators];
  const isUnchanged = upserts.length + indicatorUpserts.length + removed.length === 0;
  const message: ChangesMessage = {
    type: 'changes',
    seq: isUnchanged ? state.seq : next,
    opId,
    by,
    upserts,
    deletes,
    // Left out when empty, so a change of drawings reads as it always did.
    ...(indicatorUpserts.length > 0 && { indicatorUpserts }),
    ...(removedIndicators.length > 0 && { indicatorDeletes: removedIndicators }),
  };
  if (isUnchanged) return { type: 'unchanged', state, message };
  const applied = state.applied.update([{ opId, by, seq: next }]);
  const deleted = state.deleted.update(
    removed.map((id) => ({ id, by, seq: next })),
    [...upserts.map(({ drawing }) => drawing.id), ...indicatorUpserts.map(({ indicator }) => indicator.id)],
  );
  return { type: 'applied', state: { seq: next, drawings, indicators, deleted, applied, bytes }, message };
};

/** The room as a `welcome` lists it, back to front. */
export const listSharedDrawings = (state: SharedRoomState): SharedDrawingRecord[] =>
  [...state.drawings.values()].sort(compareSharedDrawings);

/** The room's indicators as a `welcome` lists them, in the order of their panes. */
export const listSharedIndicators = (state: SharedRoomState): SharedIndicatorRecord[] =>
  [...state.indicators.values()].sort(compareSharedIndicators);

/**
 * A message for a connection that did not say `indicators`, in the words it knows. It hears nothing of indicators and
 * of drawings on their panes. A change of only those still has to move its `seq`, or it would ask for the whole room
 * each time. So it gets their ids as deleted: it never had them, and no drawing of the price pane has the same id.
 */
export const withoutIndicators = (message: SharedServerMessage): SharedServerMessage => {
  const isOnPrice = ({ drawing }: SharedDrawingRecord): boolean => drawing.paneId === SHARED_SESSION_PANE_ID;
  switch (message.type) {
    case 'welcome': {
      const { indicators: _indicators, ...rest } = message;
      return { ...rest, drawings: message.drawings.filter(isOnPrice) };
    }
    case 'changes': {
      const { indicatorUpserts = [], indicatorDeletes = [], ...rest } = message;
      const unseen = message.upserts.filter((record) => !isOnPrice(record)).map(({ drawing }) => drawing.id);
      const indicators = [...indicatorUpserts.map(({ indicator }) => indicator.id), ...indicatorDeletes];
      return {
        ...rest,
        upserts: message.upserts.filter(isOnPrice),
        // It ends its session on a list longer than a full room.
        deletes: [...message.deletes, ...unseen, ...indicators].slice(0, SHARED_SESSION_LIMITS.drawings),
      };
    }
    case 'rejected': {
      const { currentIndicators: _currentIndicators, ...rest } = message;
      return { ...rest, current: message.current.filter(isOnPrice) };
    }
    case 'preview':
      return message.drawing && message.drawing.paneId !== SHARED_SESSION_PANE_ID ? { ...message, drawing: null } : message;
    default:
      return message;
  }
};

// ---------------------------------------------------------------------------------------------
// A client's copy of the room.
// ---------------------------------------------------------------------------------------------

/** What a client holds of the room. Its own unconfirmed changes are not in it. */
export interface SharedRoomCopy {
  readonly seq: number;
  readonly drawings: ReadonlyMap<string, SharedDrawingRecord>;
  readonly indicators: ReadonlyMap<string, SharedIndicatorRecord>;
  /** Kept in step with both, for the room limit. */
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
  const { drawings, indicators, roomBytes } = SHARED_SESSION_LIMITS;
  return next.drawings.size > drawings || next.indicators.size > indicators || next.bytes > roomBytes
    ? { type: 'overLimit', copy }
    : { type: 'applied', copy: next };
};

/** Puts a `welcome` or `changes` on a client's copy, which is null before the first `welcome`. */
export const applyToSharedCopy = (
  copy: SharedRoomCopy | null,
  message: WelcomeMessage | ChangesMessage,
): SharedCopyResult => {
  if (message.type === 'welcome') {
    const records = message.indicators ?? [];
    const drawings = new Map(message.drawings.map((record) => [record.drawing.id, record]));
    const indicators = new Map(records.map((record) => [record.indicator.id, record]));
    const bytes = sumBytes([...message.drawings, ...records]);
    return takeWithinLimits(copy, { seq: message.seq, drawings, indicators, bytes });
  }
  if (copy && message.seq <= copy.seq) return { type: 'ignored', copy };
  const { upserts, deletes, indicatorUpserts = [], indicatorDeletes = [] } = message;
  // A confirmation has no content, so one that is ahead tells of a change that never arrived.
  const isConfirmation = upserts.length + deletes.length + indicatorUpserts.length + indicatorDeletes.length === 0;
  if (!copy || isConfirmation || message.seq > copy.seq + 1) return { type: 'gap', copy };
  const drawings = new Map(copy.drawings);
  const indicators = new Map(copy.indicators);
  let { bytes } = copy;
  const remove = (records: Map<string, Parameters<typeof getRecordBytes>[0]>, id: string): void => {
    const existing = records.get(id);
    if (existing) bytes -= getRecordBytes(existing);
    records.delete(id);
  };
  for (const id of deletes) remove(drawings, id);
  for (const id of indicatorDeletes) remove(indicators, id);
  for (const record of upserts) {
    const existing = drawings.get(record.drawing.id);
    bytes += getRecordBytes(record) - (existing ? getRecordBytes(existing) : 0);
    drawings.set(record.drawing.id, record);
  }
  for (const record of indicatorUpserts) {
    const existing = indicators.get(record.indicator.id);
    bytes += getRecordBytes(record) - (existing ? getRecordBytes(existing) : 0);
    indicators.set(record.indicator.id, record);
  }
  return takeWithinLimits(copy, { seq: message.seq, drawings, indicators, bytes });
};
