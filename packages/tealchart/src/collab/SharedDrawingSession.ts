/** One chart in a shared session. Web and native use the same class. The rules are in CLAUDE.md. */

import type { UserDrawing, UserDrawingState } from '../drawings/types';
import type { IndicatorInstance } from '../state/chartState';
import type { FindIndicator, SharedIndicatorHost } from './chartIndicators';
import type {
  ChangeMessage,
  ChangesMessage,
  RejectedMessage,
  SharedChangeRejection,
  SharedDrawingRecord,
  SharedIndicator,
  SharedIndicatorRecord,
  SharedMember,
  SharedPresence,
  SharedRoomCopy,
  SharedSessionEndReason,
  SharedSessionRole,
  SharedSessionStatus,
  SharedSessionTransport,
  WelcomeMessage,
} from './protocol';
import type { OrderedDrawing } from './sharedDrawingOrder';

import { createUserDrawingId } from '../drawings/drawingId';
import { isSameMarket } from '../drawings/marketDrawings';
import { assignIndicatorPanes, createIndicatorPaneId, isUndrawnIndicator } from '../indicators/indicatorPanes';
import { generateIndicatorId, UNLISTED_INDICATOR_ID } from '../state/indicatorActions';
import { createPaneNaming, isSameIndicator, toChartIndicator, toSharedIndicator } from './chartIndicators';
import {
  applyToSharedCopy,
  canSendSharedMessage,
  decodeSharedClientMessage,
  getUtf8Size,
  isSameSharedValue,
  parseSharedDrawing,
  parseSharedServerMessage,
  SHARED_PING,
  SHARED_PONG,
  SHARED_SESSION_LIMITS,
  SHARED_SESSION_PANE_ID,
  SHARED_SESSION_VERSION,
} from './protocol';
import { assignOrderKeys } from './sharedDrawingOrder';

export { copySharedChart, splitSharedChart, type SharedChartCopy, type SharedChartEnd } from './copySharedChart';
export type { SharedIndicatorHost } from './chartIndicators';

/** Below the server's rates, so uneven timing never crosses them. */
const PREVIEW_INTERVAL_MS = 1_250 / SHARED_SESSION_LIMITS.previewsPerSecond;
const PRESENCE_INTERVAL_MS = 1_250 / SHARED_SESSION_LIMITS.presencesPerSecond;
const SEEN_INTERVAL_MS = 1_250 / SHARED_SESSION_LIMITS.seenPerSecond;
/** A connection that brings nothing for this long after a ping is dead. */
const PONG_LIMIT_MS = 10_000;
const RATE_LIMIT_RETRY_MS = 1_000;
/** A change, or a hello, without an answer for this long is sent again. */
const ANSWER_LIMIT_MS = 10_000;
const UNDO_CAPACITY = 100;
/** Another member's drag is no longer shown once this long passed without a sign of it. Its end can get lost. */
const PREVIEW_LIMIT_MS = 10_000;

/** What the session needs from a chart. */
export interface SharedDrawingChart {
  /** The market on the chart, as `VENUE:SYMBOL` or a bare symbol. */
  getMarket(): string;
  /** The chart's user drawings only, back to front. Never a host's trade, order or alert lines. */
  getDrawings(): readonly UserDrawing[];
  /** Drawings an unfinished drag or text placement still holds. They are shared when it ends. */
  getHeldDrawingIds(): readonly string[];
  getSelectedDrawingIds(): readonly string[];
  /** Shows these without a command event, an undo step or an unsaved edit. */
  showDrawings(drawings: readonly UserDrawing[]): void;
  /** What the user is still drawing, as their chart paints it. Null without one. */
  getUnfinishedDrawing(): UserDrawing | null;
  /** What others are still drawing: to be painted, and nothing else. It is in no list, selection, layout or undo step. */
  showUnfinishedDrawings(drawings: readonly UserDrawing[]): void;
  /** The room's drawings replaced the user's own, or the other way round. */
  onActiveChange(active: boolean): void;
  /** The user edited a drawing that is not shared, so the layout has something to save. */
  onOwnDrawingsChange(): void;
  /** The user became a viewer, or stopped being one. A viewer's chart lets go of every tool, drag and selection. */
  onViewOnlyChange(viewOnly: boolean): void;
  /** `canUndo` or `canRedo` changed. */
  onUndoChange(): void;
  /** Without it, indicators and drawings on their panes stay on this chart. */
  indicators?: SharedIndicatorChart;
}

/** The chart's indicators, as its layout would save them. */
export interface SharedIndicatorChart {
  getIndicators(): readonly IndicatorInstance[];
  /** Shows these, in this order of panes, without an unsaved edit. Ones that stay must keep running. */
  showIndicators(indicators: readonly IndicatorInstance[]): void;
  findIndicator: FindIndicator;
  /** The user edited an indicator that is not shared, so the layout has something to save. */
  onOwnIndicatorsChange(): void;
}

export type SharedSessionEndCause =
  | SharedSessionEndReason
  | 'left'
  | 'marketChanged'
  | 'marketMismatch'
  /** The room sent something outside the contract: unreadable, over a limit, or from someone who is not in it. */
  | 'invalidMessage'
  | 'limitExceeded'
  | 'unknownMember';

/** A drawing or an indicator somebody else changed or deleted. */
export interface SkippedDrawing {
  id: string;
  kind: SharedItemKind;
  memberId: string | null;
  name: string | null;
}

export type SharedItemKind = UserDrawing['kind'] | 'indicator';

export type SharedSessionEvent =
  | { type: 'status'; status: SharedSessionStatus }
  /** The connection looks open but brings nothing any more. The host should make a new one. */
  | { type: 'unresponsive' }
  /** The room is on the chart, for the first time or again after a reconnect. */
  | { type: 'ready' }
  | { type: 'members'; members: readonly SharedMember[] }
  | { type: 'role'; role: SharedSessionRole }
  | { type: 'presence'; memberId: string; presence: SharedPresence | null }
  | { type: 'bring'; memberId: string }
  /** The room refused a change, or a viewer tried one. The chart shows the room's version. */
  | { type: 'rejected'; reason: SharedChangeRejection; drawingIds: readonly string[] }
  /**
   * Someone else changed or deleted these drawings since, so that step is not taken back. The next one takes the
   * step before. `memberId` and `name` are null as in `changedByOther`.
   */
  | {
      type: 'undoSkipped';
      action: 'undo' | 'redo';
      drawings: readonly SkippedDrawing[];
    }
  /**
   * Someone else deleted or changed drawings this user made in the session or has selected. A new order is not a
   * change. `memberId` is null when it happened while the connection was away and the room cannot say who deleted
   * them, and `name` also when they have left.
   */
  | {
      type: 'changedByOther';
      action: 'deleted' | 'changed';
      memberId: string | null;
      name: string | null;
      drawings: readonly { id: string; kind: SharedItemKind }[];
    }
  /**
   * This drawing cannot be shared, as an image, or this indicator, as one that shows the account. It stays on this
   * chart only; an edit of a shared one is undone.
   */
  | { type: 'notShared'; drawingId: string; error: string }
  /**
   * Someone deleted these drawings before the user's edits of them reached the room, so those edits are lost. Also
   * for all of `unsentEdits` that belong to another person or market. Who did it is null as in `changedByOther`.
   */
  | { type: 'editSkipped'; drawings: readonly SkippedDrawing[] }
  /**
   * `detail` is for a log, not for the user. `unsent` holds the edits the room has not confirmed. A host that
   * rebuilds the chart gives them to the next session of the same room.
   */
  | { type: 'ended'; reason: SharedSessionEndCause; detail?: string; unsent?: SharedUnsentEdits };

export interface SharedSessionOptions {
  transport: SharedSessionTransport;
  /** An owner who opens an empty room puts their own drawings of this market in it, without the hidden ones. */
  shareOwnDrawings?: boolean;
  /** What the session before this one could not send, from its `ended` event. It goes out after the first `welcome`. */
  unsentEdits?: SharedUnsentEdits;
  /**
   * Shares indicators too, when the room can. Leave it out until the room server knows `can` in a `hello`: one from
   * before refuses it.
   */
  indicators?: SharedIndicatorHost;
  onEvent?: (event: SharedSessionEvent) => void;
}

/** No drawing has such an id. So a drag of one that was deleted meanwhile is not taken for a new one. */
const UNFINISHED_ID_PREFIX = 'unfinished:';
const isUnfinished = ({ id }: UserDrawing): boolean => id.startsWith(UNFINISHED_ID_PREFIX);
/** Keeps a long stroke far below `previewBytes`, as it is sent again with every part that is added. */
const UNFINISHED_STROKE_POINTS = 250;

const thinStroke = (drawing: UserDrawing): UserDrawing => {
  if (!('points' in drawing) || drawing.points.length <= UNFINISHED_STROKE_POINTS) return drawing;
  const { points } = drawing;
  const step = Math.ceil((points.length - 1) / (UNFINISHED_STROKE_POINTS - 1));
  const kept = (points as readonly unknown[]).filter((_, index) => index % step === 0 || index === points.length - 1);
  return { ...drawing, points: kept } as UserDrawing;
};

/** Draws other members' drags at most once per frame. A test or a server has no frames. */
const onNextFrame = (callback: () => void): void => {
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(callback);
  else setTimeout(callback, 16);
};

/** An own change on its way. */
interface PendingChange {
  /** Stays the same through a rebuild of the chart, so the room applies the change once. */
  opId: string;
  upserts: PendingUpsert[];
  deletes: string[];
  /** What was sent, so it can be sent again as it was. Null until then. */
  message: ChangeMessage | null;
}

interface PendingUpsert extends ShownRecord {
  /** `edit` needs the drawing to be in the room, `create` needs it never to have been. */
  kind: 'create' | 'edit' | 'restore';
}

/** Plain data, in the order the edits were made. A host keeps it as it is. */
export interface SharedUnsentEdits {
  /** Whose edits they are. Another person's session does not take them. */
  memberId: string;
  market: string;
  changes: readonly (Readonly<PendingChange> & {
    /** The last `rev` of drawings this change brings back. */
    goneRevs: Readonly<Record<string, number>>;
  })[];
}

/** An indicator goes through the same queue, history and rules as a drawing. */
interface IndicatorItem {
  id: string;
  kind: 'indicator';
  indicator: SharedIndicator;
}
type SharedItem = UserDrawing | IndicatorItem;

interface ShownRecord {
  drawing: SharedItem;
  z: string;
}

interface RoomRecord extends ShownRecord {
  rev: number;
  by: string;
}

const isIndicatorItem = (item: SharedItem): item is IndicatorItem => item.kind === 'indicator';
const toItem = (indicator: SharedIndicator): IndicatorItem => ({ id: indicator.id, kind: 'indicator', indicator });

const ROOM_RECORDS = new WeakMap<SharedIndicatorRecord, RoomRecord>();
/** The same object for the same record, so an unchanged indicator is recognised as a drawing is. */
const toRoomRecord = (record: SharedIndicatorRecord): RoomRecord => {
  const { indicator, ...rest } = record;
  const known = ROOM_RECORDS.get(record) ?? { ...rest, drawing: toItem(indicator) };
  ROOM_RECORDS.set(record, known);
  return known;
};

const ROOMS = new WeakMap<SharedRoomCopy, ReadonlyMap<string, RoomRecord>>();
/** Everything in the room under its id, which drawings and indicators never have in common. */
const listRoom = (copy: SharedRoomCopy | null): ReadonlyMap<string, RoomRecord> => {
  if (!copy) return new Map();
  const known = ROOMS.get(copy);
  if (known) return known;
  const room = new Map<string, RoomRecord>(copy.drawings);
  for (const [id, record] of copy.indicators) room.set(id, toRoomRecord(record));
  ROOMS.set(copy, room);
  return room;
};

const compareRecords = (a: ShownRecord, b: ShownRecord): number => {
  if (a.z !== b.z) return a.z < b.z ? -1 : 1;
  if (a.drawing.id === b.drawing.id) return 0;
  return a.drawing.id < b.drawing.id ? -1 : 1;
};

type MessageUpsert = ShownRecord & { baseRev: number; restore?: boolean };

/** Splits upserts into the fields a message has for each. Without indicators it reads as it always did. */
const splitUpserts = (upserts: readonly MessageUpsert[]): Pick<ChangeMessage, 'upserts' | 'indicatorUpserts'> => {
  const drawings = upserts.flatMap(({ drawing, ...rest }) => (isIndicatorItem(drawing) ? [] : [{ drawing, ...rest }]));
  const indicators = upserts.flatMap(({ drawing, ...rest }) =>
    isIndicatorItem(drawing) ? [{ indicator: drawing.indicator, ...rest }] : [],
  );
  return { upserts: drawings, ...(indicators.length > 0 && { indicatorUpserts: indicators }) };
};

const hasIndicators = ({ upserts, message }: Pick<PendingChange, 'upserts' | 'message'>): boolean =>
  upserts.some(({ drawing }) => isIndicatorItem(drawing)) || Boolean(message?.indicatorUpserts ?? message?.indicatorDeletes);

const listMessageIds = (message: ChangeMessage) => ({
  upserts: [
    ...message.upserts.map(({ drawing }) => drawing.id),
    ...(message.indicatorUpserts ?? []).map(({ indicator }) => indicator.id),
  ],
  deletes: [...message.deletes, ...(message.indicatorDeletes ?? [])].map(({ id }) => id),
});

/** One drawing in the room as an own edit found and left it. Null is a drawing that is not there. */
interface UndoItem {
  id: string;
  before: ShownRecord | null;
  after: ShownRecord | null;
}

/** One thing the user did, in the room, among their own drawings, or both. */
interface UndoStep {
  shared: readonly UndoItem[];
  own: { before: readonly UserDrawing[]; after: readonly UserDrawing[] } | null;
}

const isSameList = (a: readonly unknown[], b: readonly unknown[]): boolean =>
  a.length === b.length && a.every((item, index) => item === b[index]);

/** Whether a chart shows the same for both. A chart can hand out new objects each time. */
const isSameInstance = (a: IndicatorInstance, b: IndicatorInstance): boolean => {
  if (a === b) return true;
  const [first, second] = [a, b].map((instance) => ({ ...instance, styleOverrides: instance.styleOverrides ?? [], createdAt: 0 }));
  return isSameSharedValue(first, second);
};

/** Undefined, which no message is, for text that is not JSON. */
const readJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const createRandomId = (prefix: string): string =>
  `${prefix}_${Math.random().toString(36).slice(2, 12)}${Math.random().toString(36).slice(2, 12)}`;

/** The drawing as it goes over the wire, or why it cannot. */
const toWire = (drawing: UserDrawing, maxBytes: number): ReturnType<typeof parseSharedDrawing> => {
  const text = JSON.stringify(drawing);
  if (getUtf8Size(text) > maxBytes) return { ok: false, error: 'drawing too large' };
  return parseSharedDrawing(JSON.parse(text));
};

/** A change from an earlier session, checked by the limits of any other. A text says what is wrong with it. */
const checkUnsentChange = (change: SharedUnsentEdits['changes'][number]): PendingChange | string => {
  const { opId, message } = change;
  const upserts = change.upserts.map(({ kind, drawing, z }) => ({ drawing, z, baseRev: kind === 'create' ? 0 : 1 }));
  const deletes = change.deletes.map((id) => ({ id, baseRev: 1 }));
  // The way it would be sent, so the room's own check applies.
  const edits = decodeSharedClientMessage(JSON.stringify({ type: 'change', opId, ...splitUpserts(upserts), deletes }));
  if (!edits.ok) return edits.error;
  const sent = message && decodeSharedClientMessage(JSON.stringify(message));
  if (sent && !sent.ok) return sent.error;
  if (edits.value.type !== 'change' || (sent && (sent.value.type !== 'change' || sent.value.opId !== opId))) {
    return 'not a change';
  }
  return {
    opId,
    upserts: change.upserts.map(({ kind, drawing, z }) => JSON.parse(JSON.stringify({ kind, drawing, z })) as PendingUpsert),
    deletes: [...change.deletes],
    message: sent?.value.type === 'change' ? sent.value : null,
  };
};

/** Puts what `edited` changed on `original` onto `newest`, field by field and style by style. */
export const mergeDrawingEdit = (original: UserDrawing, edited: UserDrawing, newest: UserDrawing): UserDrawing => {
  if (edited.kind !== newest.kind || isSameSharedValue(original, newest)) return edited;
  const merge = <T extends object>(from: T, mine: T, theirs: T): T => {
    const result = { ...theirs };
    for (const key of new Set([...Object.keys(from), ...Object.keys(mine)]) as Set<keyof T>) {
      if (isSameSharedValue(from[key], mine[key])) continue;
      if (mine[key] === undefined) delete result[key];
      else result[key] = mine[key];
    }
    return result;
  };
  return {
    ...merge(original, edited, newest),
    style: merge(original.style, edited.style, newest.style),
  } as UserDrawing;
};

/** A state with other drawings, where nothing personal points at a drawing that left. */
export const replaceShownDrawings = (state: UserDrawingState, drawings: readonly UserDrawing[]): UserDrawingState => {
  const ids = new Set(drawings.map(({ id }) => id));
  const { selection, textEdit } = state;
  const selectedIds = selection ? [...new Set([selection.drawingId, ...(selection.drawingIds ?? [])])] : [];
  const kept = selectedIds.filter((id) => ids.has(id));
  return {
    ...state,
    drawings,
    selection:
      kept.length === selectedIds.length
        ? selection
        : kept.length > 0
          ? { drawingId: kept[0]!, ...(kept.length > 1 && { drawingIds: kept }) }
          : null,
    textEdit: textEdit && ids.has(textEdit.drawingId) ? textEdit : null,
  };
};

/** Sends the latest value at most once per interval. */
class LatestSender<T> {
  private _timer: ReturnType<typeof setTimeout> | null = null;
  private _waiting: { value: T } | null = null;
  constructor(
    private readonly _intervalMs: number,
    private readonly _send: (value: T) => void,
  ) {}

  push(value: T): void {
    this._waiting = { value };
    if (this._timer === null) this._flush();
  }

  stop(): void {
    if (this._timer !== null) clearTimeout(this._timer);
    this._timer = null;
    this._waiting = null;
  }

  private _flush = (): void => {
    this._timer = null;
    if (!this._waiting) return;
    const { value } = this._waiting;
    this._waiting = null;
    this._timer = setTimeout(this._flush, this._intervalMs);
    this._send(value);
  };
}

type ChangedByOther = Extract<SharedSessionEvent, { type: 'changedByOther' }>;

export class SharedDrawingSession {
  private readonly _clientId = createRandomId('client');
  private _status: SharedSessionStatus = 'connecting';
  private _ended = false;
  /** The room's drawings are on the chart. Stays true while the connection is away. */
  private _active = false;
  /** The room answered the last hello, so its changes follow on from `_seq`. */
  private _ready = false;
  /** The chart is being written to, so what it reports is not an edit. */
  private _writing = false;

  private _memberId: string | null = null;
  private _market: string | null = null;
  private _role: SharedSessionRole = 'viewer';
  private _members = new Map<string, SharedMember>();
  private _presences = new Map<string, SharedPresence>();

  private _copy: SharedRoomCopy | null = null;
  /** Own changes the room has not confirmed, oldest first. Only the first one is in flight. */
  private _pending: PendingChange[] = [];
  private _previews = new Map<string, { drawing: UserDrawing; timer: ReturnType<typeof setTimeout> }>();

  /** The room with the pending changes on top. */
  private _base = new Map<string, ShownRecord>();
  /** What the chart showed before the edits since. */
  private _shown = new Map<string, UserDrawing>();
  /** The chart's object for a wire copy, so an unchanged drawing keeps its identity. */
  private _chartCopies = new WeakMap<UserDrawing, UserDrawing>();
  private _seenDrawings: readonly UserDrawing[] | null = null;
  private _seenHeld = '';

  /** The user's own drawings of this market. The layout keeps saving these. */
  private _own: readonly UserDrawing[] = [];
  /** Drawings this user made in the session. */
  private _made = new Set<string>();
  /** Those of them that nobody else has changed. The room does not say who made a drawing, only who changed it last. */
  private _ownWork = new Set<string>();
  /** Own drawings and indicators that cannot be shared but stay in sight. */
  private _notShared = new Set<string>();
  /** Decided by the first `welcome`. */
  private _sharesIndicators = false;
  /** The user's own indicators. The layout keeps saving these. */
  private _ownIndicators: readonly IndicatorInstance[] = [];
  /** What the chart showed of the room's indicators before the edits since. */
  private _shownIndicators = new Map<string, SharedIndicator>();
  /**
   * The chart's version of each indicator, and what the room had of it then. Kept after a removal, as it holds what
   * the room never gets of an indicator that is not built in.
   */
  private _instances = new Map<string, { shared: SharedIndicator; instance: IndicatorInstance }>();
  /** What the chart has, as it was last given or last read. */
  private _givenIndicators: readonly IndicatorInstance[] | null = null;

  /** Own edits only, shared and private in the order they were made. */
  private _undoSteps: UndoStep[] = [];
  private _redoSteps: UndoStep[] = [];
  /** The step a drag or text placement is still adding to. */
  private _openStep: UndoStep | null = null;
  /** What could be redone before that step. It can be again when the step comes to nothing. */
  private _redoBeforeOpen: UndoStep[] = [];
  /** Drawings of own steps that left the room: their last `rev`, and whether the user deleted them. */
  private _gone = new Map<string, { rev: number; isOwn: boolean }>();
  /** Who else last changed or deleted a drawing of an own step. */
  private _changedBy = new Map<string, string | null>();
  private _canUndo = false;
  private _canRedo = false;

  private _answerTimer: ReturnType<typeof setTimeout> | null = null;
  private _pingTimer: ReturnType<typeof setTimeout> | null = null;
  /** Something came in since the last ping. */
  private _isHeard = false;
  /** Characters received on this connection. */
  private _seenChars = 0;
  private readonly _seenSender = new LatestSender<null>(SEEN_INTERVAL_MS, () => {
    if (this._ready) this._options.transport.send({ type: 'seen', chars: this._seenChars });
  });
  /** What the last preview was made of. */
  private _previewed: UserDrawing | null = null;
  /** The drawing under the user's own drag, as it is now. */
  private _dragged: UserDrawing | null = null;
  private _shownUnfinished: readonly UserDrawing[] = [];
  private _isViewOnly = false;
  /** The room was sent a preview and not yet its end. */
  private _isPreviewShown = false;
  /** Drawings whose preview changed since the last frame. */
  private _previewsToDraw = new Set<string>();
  /** What a viewer's hand is on, so one drag is refused once. */
  private _refusedHeld = '';
  private readonly _unsubscribe: Array<() => void> = [];
  private readonly _listeners = new Set<(event: SharedSessionEvent) => void>();
  private readonly _previewSender = new LatestSender<UserDrawing | null>(PREVIEW_INTERVAL_MS, (drawing) => {
    // A drawing too large to preview is still shared when the drag ends.
    const wire = drawing && toWire(this._hidePane(drawing), SHARED_SESSION_LIMITS.previewBytes - 64);
    // Then the others stop seeing the last one that was small enough.
    const value = wire?.ok ? wire.value : null;
    if (!this._ready || !canSendSharedMessage(this._role, 'preview') || (!value && !this._isPreviewShown)) return;
    this._isPreviewShown = value !== null;
    this._options.transport.send({ type: 'preview', drawing: value });
  });
  private _presence: SharedPresence | null = null;
  private readonly _presenceSender = new LatestSender<SharedPresence>(PRESENCE_INTERVAL_MS, (presence) => {
    if (this._ready) this._options.transport.send({ type: 'presence', ...presence });
  });

  constructor(
    private readonly _chart: SharedDrawingChart,
    private readonly _options: SharedSessionOptions,
  ) {
    if (_options.onEvent) this._listeners.add(_options.onEvent);
  }

  /** The chart calls this once it holds the session, since a transport may answer at once. */
  connect(): this {
    const { transport } = this._options;
    this._unsubscribe.push(transport.onMessage((message) => this._handleMessage(message)));
    this._unsubscribe.push(transport.onStatus((status) => this._handleStatus(status)));
    return this;
  }

  get isActive(): boolean {
    return this._active;
  }

  /** The user may look at the room but not change it. */
  get isViewOnly(): boolean {
    return this._isViewOnly;
  }

  get isEnded(): boolean {
    return this._ended;
  }

  get status(): SharedSessionStatus {
    return this._status;
  }

  get memberId(): string | null {
    return this._memberId;
  }

  get role(): SharedSessionRole {
    return this._role;
  }

  get members(): readonly SharedMember[] {
    return [...this._members.values()];
  }

  /** Each other member's latest cursor and view. */
  get presences(): ReadonlyMap<string, SharedPresence> {
    return this._presences;
  }

  /** Whether every own change has reached the room. */
  get isSynced(): boolean {
    return this._ready && this._pending.length === 0;
  }

  /** The drawings the user's own layout keeps while the chart shows the room. */
  get ownDrawings(): readonly UserDrawing[] {
    return this._own;
  }

  /** The room's indicators are on the chart, and its own are `ownIndicators`. */
  get sharesIndicators(): boolean {
    return this._active && this._sharesIndicators;
  }

  /** The indicators the user's own layout keeps while the chart shows the room. */
  get ownIndicators(): readonly IndicatorInstance[] {
    return this._ownIndicators;
  }

  /** The same, each on the pane the session gave it. A layout whose panes this chart cannot read yet does not say one. */
  get placedOwnIndicators(): readonly IndicatorInstance[] {
    const { indicators } = this._chart;
    return indicators ? assignIndicatorPanes(this._ownIndicators, indicators.findIndicator) : this._ownIndicators;
  }

  /**
   * Whether this user drew it in this session and nobody else changed it or is dragging it. Drawings of an earlier
   * session, as before a reload, are not known to be theirs.
   */
  isOwnWork(drawingId: string): boolean {
    const record: (ShownRecord & Partial<RoomRecord>) | undefined = this._base.get(drawingId);
    // An edit that the room has not confirmed has no author yet, and only the user has those here.
    if (!record || (record.by ?? this._memberId) !== this._memberId || !this._ownWork.has(drawingId)) return false;
    return ![...this._previews.values()].some(({ drawing }) => drawing.id === drawingId);
  }

  get canUndo(): boolean {
    return this._canUndo;
  }

  get canRedo(): boolean {
    return this._canRedo;
  }

  subscribe(listener: (event: SharedSessionEvent) => void): () => void {
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  }

  /** Shares this member's cursor and view. The latest wins; it is sent again after a reconnect. */
  sendPresence(presence: SharedPresence): void {
    if (this._ended) return;
    this._presence = presence;
    if (this._ready) this._presenceSender.push(presence);
  }

  /** Asks everyone to come to this member's view. False for a viewer, and without a connection. */
  bringEveryone(): boolean {
    if (!this._ready || !canSendSharedMessage(this._role, 'bring')) return false;
    this._options.transport.send({ type: 'bring' });
    return true;
  }

  /**
   * Takes back the last thing the user did, shared or private. When someone else changed those drawings since,
   * nothing happens but an `undoSkipped`, and the next undo takes the step before.
   */
  undo(): boolean {
    return this._step('undo');
  }

  redo(): boolean {
    return this._step('redo');
  }

  /** The chart calls this when it refused a viewer's command, so the host can say why nothing happened. */
  reportViewOnly(): void {
    if (this._isViewOnly) this._emit({ type: 'rejected', reason: 'readOnly', drawingIds: [] });
  }

  /** Leaves the session and shows the user's own drawings again. */
  leave(): void {
    this._end('left');
  }

  /** The chart calls this when an unfinished drawing follows the pointer, which changes none of its drawings. */
  handleUnfinishedChange(): void {
    if (this._active && !this._writing) this._sharePreview();
  }

  /** The chart calls this after every change of its drawings, and when a drag or text placement ends. */
  handleChartChange(): void {
    if (!this._active || this._writing) return;
    this._captureEdits();
    this._sharePreview();
    this._show();
  }

  /** The chart calls this after every change of its indicators. */
  handleIndicatorChange(): void {
    if (!this.sharesIndicators || this._writing) return;
    this._captureIndicatorEdits();
    this._show();
  }

  /** The chart calls this when it can draw other indicators than before, as when the host's own ones arrive. */
  handleAvailableIndicators(): void {
    if (!this.sharesIndicators || this._writing) return;
    const { findIndicator } = this._chart.indicators!;
    for (const [id, { instance }] of this._instances) {
      // One that runs here keeps its settings, which nobody else has.
      const isRunning = !isUndrawnIndicator(instance) && findIndicator(instance.builtinId) !== undefined;
      if (instance.sharedNotice && !isRunning) this._instances.delete(id);
    }
    this._show();
  }

  /** A layout was loaded, which changes the user's own indicators and never the room's. */
  replaceOwnIndicators(indicators: readonly IndicatorInstance[]): void {
    if (!this.sharesIndicators) return;
    this._ownIndicators = indicators;
    this._keepUnsharedIndicators();
    this._show();
  }

  /** The chart calls this when its market may have changed. A session never follows it to another one. */
  handleMarketChange(market: string): void {
    if (this._market !== null && !isSameMarket(market, this._market)) this._end('marketChanged');
  }

  /** Runs `update` without sharing its edits yet. They go with the end of the drag it starts. */
  runBeforeDrag<T>(update: () => T): T {
    const wasWriting = this._writing;
    this._writing = true;
    try {
      return update();
    } finally {
      this._writing = wasWriting;
    }
  }

  /** Runs `update` with the user's own drawings on the chart, so replacing them never touches the room. */
  runWithOwnDrawings<T>(update: () => T): T {
    if (!this._active || this._writing) return update();
    this._writing = true;
    try {
      this._chart.showDrawings(this._own);
      return update();
    } finally {
      const own = this._chart.getDrawings();
      if (!isSameList(own, this._own)) {
        // A layout or market replaced them, so older versions have nothing to go back to.
        this._own = own;
        const keepShared = (step: UndoStep) => (step.shared.length > 0 ? { ...step, own: null } : []);
        this._undoSteps = this._undoSteps.flatMap(keepShared);
        this._redoSteps = this._redoSteps.flatMap(keepShared);
        this._openStep = null;
      }
      this._writing = false;
      if (this._active) this._keepImages();
      this._show();
    }
  }

  // -- Messages ---------------------------------------------------------------------------------

  private _emit(event: SharedSessionEvent): void {
    for (const listener of [...this._listeners]) listener(event);
  }

  private _handleStatus(status: SharedSessionStatus): void {
    if (this._ended) return;
    this._status = status;
    this._ready = false;
    this._stopWaiting();
    this._stopPinging();
    this._seenSender.stop();
    this._seenChars = 0;
    this._clearOthers();
    this._emit({ type: 'status', status });
    if (status === 'open' && !this._ended) {
      this._sayHello();
      this._pingAfter(SHARED_SESSION_LIMITS.pingInterval);
    }
    this._show();
  }

  private _clearOthers(): void {
    for (const memberId of [...this._previews.keys()]) this._setPreview(memberId, null);
    const memberIds = [...this._presences.keys()];
    this._presences.clear();
    for (const memberId of memberIds) this._emit({ type: 'presence', memberId, presence: null });
  }

  /** Also asks for the whole room again when a change went missing. */
  private _sayHello(): void {
    this._ready = false;
    this._waitForAnswer(ANSWER_LIMIT_MS);
    this._options.transport.send({
      type: 'hello',
      v: SHARED_SESSION_VERSION,
      clientId: this._clientId,
      ...(this._options.indicators && this._chart.indicators && { can: ['indicators'] }),
      ...(this._copy && { lastSeq: this._copy.seq }),
    });
  }

  private _stopPinging(): void {
    if (this._pingTimer !== null) clearTimeout(this._pingTimer);
    this._pingTimer = null;
  }

  private _pingAfter(delayMs: number): void {
    this._pingTimer = setTimeout(() => this._ping(), delayMs);
  }

  private _ping(): void {
    this._isHeard = false;
    this._options.transport.send(SHARED_PING);
    const due = Date.now() + PONG_LIMIT_MS;
    this._pingTimer = setTimeout(() => {
      this._pingTimer = null;
      if (this._isHeard) this._pingAfter(SHARED_SESSION_LIMITS.pingInterval - PONG_LIMIT_MS);
      // A device that slept was not listening either, so it asks once more.
      else if (Date.now() > due + PONG_LIMIT_MS) this._ping();
      else this._emit({ type: 'unresponsive' });
    }, PONG_LIMIT_MS);
  }

  private _stopWaiting(): void {
    if (this._answerTimer !== null) clearTimeout(this._answerTimer);
    this._answerTimer = null;
  }

  private _waitForAnswer(delayMs: number, next: () => void = () => this._sayHello()): void {
    this._stopWaiting();
    this._answerTimer = setTimeout(() => {
      this._answerTimer = null;
      if (!this._ended && this._status === 'open') next();
    }, delayMs);
  }

  private _handleMessage(raw: unknown): void {
    if (this._ended) return;
    const isOpen = this._status === 'open';
    this._isHeard = true;
    if (isOpen && this._pingTimer === null) this._pingAfter(SHARED_SESSION_LIMITS.pingInterval);
    if (raw === SHARED_PONG) return;
    // A host that has read the JSON already loses the text, but not its length.
    if (isOpen) this._seenChars += (typeof raw === 'string' ? raw : (JSON.stringify(raw) ?? '')).length;
    const parsed = parseSharedServerMessage(typeof raw === 'string' ? readJson(raw) : raw);
    if (!parsed.ok) {
      this._end('invalidMessage', parsed.error);
      return;
    }
    const message = parsed.value;
    // A message of the previous connection can still arrive while there is none.
    if (!isOpen && message.type !== 'ended') return;
    if (this._ready) this._seenSender.push(null);
    switch (message.type) {
      case 'welcome':
        this._handleWelcome(message);
        return;
      case 'ended':
        this._end(message.reason);
        return;
    }
    if (!this._ready) return;
    switch (message.type) {
      case 'changes':
        this._handleChanges(message);
        return;
      case 'rejected':
        this._handleRejected(message);
        return;
      case 'preview':
        if (message.memberId === this._memberId) return;
        if (this._isMember(message.memberId)) this._setPreview(message.memberId, message.drawing);
        return;
      case 'presence': {
        const { type: _type, memberId, ...presence } = message;
        if (memberId === this._memberId) return;
        if (!this._isMember(memberId)) return;
        this._presences.set(memberId, presence);
        this._emit({ type: 'presence', memberId, presence });
        return;
      }
      case 'bring':
        if (message.memberId === this._memberId || !this._isMember(message.memberId)) return;
        this._emit({ type: 'bring', memberId: message.memberId });
        return;
      case 'member':
        this._handleMember(message);
    }
  }

  /** The room never speaks of someone it did not introduce, so then the session ends. */
  private _isMember(memberId: string): boolean {
    if (this._members.has(memberId)) return true;
    this._end('unknownMember');
    return false;
  }

  private _setPreview(memberId: string, drawing: UserDrawing | null): void {
    const previous = this._previews.get(memberId);
    clearTimeout(previous?.timer);
    this._previews.delete(memberId);
    if (previous) this._drawPreview(previous.drawing.id);
    if (!drawing) return;
    const timer = setTimeout(() => this._setPreview(memberId, null), PREVIEW_LIMIT_MS);
    this._previews.set(memberId, { drawing, timer });
    this._drawPreview(drawing.id);
  }

  private _drawPreview(id: string): void {
    this._previewsToDraw.add(id);
    if (this._previewsToDraw.size === 1) onNextFrame(() => this._drawPreviews());
  }

  /** Swaps only the drawings whose preview changed. Everything else on the chart stays as it is. */
  private _drawPreviews(): void {
    const ids = this._previewsToDraw;
    this._previewsToDraw = new Set();
    if (!this._active || this._writing) return;
    const held = new Set(this._getHeldIds());
    const current = this._chart.getDrawings();
    const changed = new Map<string, UserDrawing>();
    for (const id of ids) {
      const record = this._base.get(id);
      if (!record || isIndicatorItem(record.drawing) || held.has(id)) continue;
      const latest = this._getLatest(id, record.drawing);
      if (this._shown.get(id) !== latest) changed.set(id, latest);
    }
    this._showUnfinished([...this._previews.values()].map(({ drawing }) => drawing).filter(isUnfinished));
    if (changed.size === 0) return;
    for (const [id, drawing] of changed) this._shown.set(id, drawing);
    this._write(current.map((drawing) => changed.get(drawing.id) ?? drawing));
  }

  private _showUnfinished(drawings: readonly UserDrawing[]): void {
    const shown = this._shownUnfinished;
    if (drawings.length === shown.length && drawings.every((drawing, index) => drawing === shown[index])) return;
    this._shownUnfinished = drawings;
    this._chart.showUnfinishedDrawings(drawings);
  }

  private _handleWelcome(message: WelcomeMessage): void {
    // One that was asked for on an earlier connection can come late.
    if (this._ready && this._copy && message.seq < this._copy.seq) return;
    if (!isSameMarket(message.market, this._chart.getMarket())) {
      this._end('marketMismatch');
      return;
    }
    if (this.sharesIndicators && !message.indicators) {
      this._end('invalidMessage', 'the room stopped sharing indicators');
      return;
    }
    this._stopWaiting();
    this._memberId = message.memberId;
    this._market = message.market;
    this._members = new Map(message.members.map((member) => [member.memberId, member]));
    this._clearOthers();
    const result = applyToSharedCopy(this._copy, message);
    if (result.type === 'overLimit') {
      this._end('limitExceeded');
      return;
    }
    const others = this._takeCopy(result.copy!);
    this._ready = true;
    const previousRole = this._role;
    this._role = message.role;
    if (!this._active) this._activate(message);
    this._updateViewOnly();
    this._rebuildBase();
    this._show();
    this._sendNextChange();
    this._seenSender.push(null);
    if (this._presence) this._presenceSender.push(this._presence);
    this._emit({ type: 'members', members: this.members });
    if (previousRole !== message.role) this._emit({ type: 'role', role: message.role });
    this._emit({ type: 'ready' });
    for (const event of others) this._emit(event);
  }

  private _activate({ role, seq, drawings, indicators }: WelcomeMessage): void {
    this._own = this._chart.getDrawings();
    this._sharesIndicators = Boolean(this._options.indicators && this._chart.indicators && indicators);
    if (this._sharesIndicators) this._ownIndicators = this._chart.indicators!.getIndicators();
    this._active = true;
    this._writing = true;
    try {
      this._chart.onActiveChange(true);
    } finally {
      this._writing = false;
    }
    this._keepImages();
    this._keepUnsharedIndicators();
    // Drawings that were still to be shared are among them, so they are not shared a second time.
    if (this._takeUnsentEdits()) return;
    if (!this._options.shareOwnDrawings || role !== 'owner' || seq > 0 || drawings.length > 0) return;
    const ownIndicators = this._sharesIndicators ? this._shareOwnIndicators() : [];
    const panes = new Set([SHARED_SESSION_PANE_ID, ...ownIndicators.map(({ drawing }) => drawing.indicator.paneId)]);
    const namePane = this._sharesIndicators ? this._createPaneNaming(this._ownIndicators) : (paneId: string) => paneId;
    const shared = this._own.flatMap((drawing) => {
      const paneId = namePane(drawing.paneId);
      if (!drawing.visible || !panes.has(paneId) || this._isOwnOnly(drawing)) return [];
      return paneId === drawing.paneId ? drawing : { ...drawing, paneId };
    });
    const keys = assignOrderKeys(shared.map(({ id }) => ({ id, z: null })));
    const upserts: PendingUpsert[] = [];
    for (const drawing of shared) {
      const wire = this._toWire(drawing);
      if (wire) upserts.push({ kind: 'create', drawing: wire, z: keys.get(drawing.id)! });
      else this._notShared.add(drawing.id);
    }
    this._queueChange([...ownIndicators, ...upserts], []);
  }

  /** Queues what an earlier session of this person could not send. False when there is nothing to take. */
  private _takeUnsentEdits(): boolean {
    const unsent = this._options.unsentEdits;
    if (!unsent || unsent.changes.length === 0) return false;
    if (unsent.memberId !== this._memberId || !isSameMarket(unsent.market, this._market!)) {
      this._emitSkipped(unsent.changes.flatMap(({ upserts }) => upserts));
      return false;
    }
    const room = listRoom(this._copy);
    for (const change of unsent.changes) {
      const checked =
        !this._sharesIndicators && hasIndicators(change) ? 'indicators are not shared' : checkUnsentChange(change);
      if (typeof checked === 'string') {
        for (const { drawing } of change.upserts)
          this._emit({ type: 'notShared', drawingId: drawing.id, error: checked });
        continue;
      }
      this._pending.push(checked);
      for (const { kind, drawing } of checked.upserts) {
        if (kind === 'create') {
          this._made.add(drawing.id);
          // It can have reached the room after all, and somebody can have changed it there.
          if ((room.get(drawing.id)?.by ?? this._memberId) === this._memberId) this._ownWork.add(drawing.id);
        }
        const rev = change.goneRevs[drawing.id];
        if (kind === 'restore' && rev !== undefined) this._gone.set(drawing.id, { rev, isOwn: true });
      }
    }
    return this._pending.length > 0;
  }

  /** What the room has not confirmed. What this session was given and could not take yet goes on to the next. */
  private _getUnsentEdits(): SharedUnsentEdits | undefined {
    if (!this._active) return this._options.unsentEdits;
    if (this._pending.length === 0) return undefined;
    const changes = this._pending.map((change) => {
      const goneRevs: Record<string, number> = {};
      for (const { kind, drawing } of change.upserts) {
        const gone = this._gone.get(drawing.id);
        if (kind === 'restore' && gone?.isOwn) goneRevs[drawing.id] = gone.rev;
      }
      return { ...change, goneRevs };
    });
    return { memberId: this._memberId!, market: this._market!, changes };
  }

  private _emitSkipped(upserts: readonly PendingUpsert[]): void {
    if (upserts.length === 0) return;
    const drawings = upserts.map(({ drawing: { id, kind } }) => {
      const memberId = this._changedBy.get(id) ?? null;
      return { id, kind, memberId, name: this._getName(memberId) };
    });
    this._emit({ type: 'editSkipped', drawings });
  }

  /** Images are not shared, so the own ones stay in sight, and the host hears that nobody else sees them. */
  private _keepImages(): void {
    for (const { id, kind, paneId } of this._own) {
      if (kind !== 'image' || paneId !== SHARED_SESSION_PANE_ID || this._notShared.has(id)) continue;
      this._notShared.add(id);
      this._emit({ type: 'notShared', drawingId: id, error: 'images are not shared' });
    }
  }

  /** Takes over the room's new version. Drawings that did not change keep the chart's own objects. */
  private _takeCopy(copy: SharedRoomCopy, own?: PendingChange, by?: string): ChangedByOther[] {
    const previous = this._copy && listRoom(this._copy);
    const room = listRoom(copy);
    const others = this._findOthersChanges(copy, by);
    this._copy = copy;
    for (const id of this._ownWork) {
      const [known, next] = [previous?.get(id), room.get(id)];
      if (!next || next === known || next.by === this._memberId) continue;
      // A new order is not a change.
      if (!known || !isSameSharedValue(known.drawing, next.drawing)) this._ownWork.delete(id);
    }
    const steps = [...this._undoSteps, ...this._redoSteps].flatMap(({ shared }) => shared.map(({ id }) => id));
    const waiting = this._pending.flatMap(({ upserts }) => upserts.map(({ drawing }) => drawing.id));
    const needed = new Set([...steps, ...waiting]);
    // A welcome does not say who deleted what, but only a change that was sent can have done it.
    const sent = this._listSentDeletes();
    for (const id of needed) {
      const known = previous?.get(id);
      const next = room.get(id);
      if (!known || known === next) continue;
      if (next) {
        const isOther = next.by !== this._memberId && !isSameSharedValue(known.drawing, next.drawing);
        if (isOther) this._changedBy.set(id, next.by);
        continue;
      }
      const isOwn = by === undefined ? sent.includes(id) : by === this._memberId;
      this._gone.set(id, { rev: known.rev, isOwn });
      if (!isOwn) this._changedBy.set(id, by ?? null);
    }
    for (const id of this._gone.keys()) if (!needed.has(id) || room.has(id)) this._gone.delete(id);
    for (const id of this._changedBy.keys()) if (!needed.has(id)) this._changedBy.delete(id);
    for (const [id, record] of copy.drawings) {
      const known = previous?.get(id);
      if (known === record) continue;
      const sent = own?.upserts.find(({ drawing }) => drawing.id === id)?.drawing ?? known?.drawing;
      const shown = sent && !isIndicatorItem(sent) && (this._chartCopies.get(sent) ?? sent);
      if (shown && isSameSharedValue(shown, record.drawing)) this._chartCopies.set(record.drawing, shown);
    }
    return others;
  }

  private _listSentDeletes(): string[] {
    const sent = this._pending[0]?.message;
    return sent ? listMessageIds(sent).deletes : [];
  }

  private _getName(memberId: string | null): string | null {
    return (memberId !== null && this._members.get(memberId)?.name) || null;
  }

  /** What others did to drawings this user made or has selected. Without `by` it is a welcome. */
  private _findOthersChanges(copy: SharedRoomCopy, by?: string): ChangedByOther[] {
    const watched = new Set([...this._made, ...this._chart.getSelectedDrawingIds()]);
    const sent = this._listSentDeletes();
    const [before, room] = [listRoom(this._copy), listRoom(copy)];
    const events = new Map<string, ChangedByOther>();
    for (const id of watched) {
      const known = before.get(id);
      const next = room.get(id);
      // Without a place on the chart the user deleted it themselves.
      if (!known || known === next || !this._base.has(id)) continue;
      if (next && isSameSharedValue(known.drawing, next.drawing)) continue;
      if (!next && by === undefined && sent.includes(id)) continue;
      const memberId = next?.by ?? by ?? null;
      if (memberId === this._memberId) continue;
      const action = next ? 'changed' : 'deleted';
      const key = JSON.stringify([action, memberId]);
      const drawings = [...(events.get(key)?.drawings ?? []), { id, kind: known.drawing.kind }];
      events.set(key, { type: 'changedByOther', action, memberId, name: this._getName(memberId), drawings });
    }
    return [...events.values()];
  }

  private _handleChanges(message: ChangesMessage): void {
    const { opId, by, upserts } = message;
    const result = applyToSharedCopy(this._copy, message);
    if (result.type === 'gap') {
      this._sayHello();
      return;
    }
    if (result.type === 'overLimit') {
      this._end('limitExceeded');
      return;
    }
    const isOwn = by === this._memberId && this._pending[0]?.message?.opId === opId;
    const own = isOwn ? this._pending.shift() : undefined;
    let others: ChangedByOther[] = [];
    if (result.type === 'applied') {
      others = this._takeCopy(result.copy!, own, by);
      const previewed = this._previews.get(by)?.drawing;
      // A finished drawing comes under its own id, so it replaces whatever its maker was still drawing.
      if (previewed && (isUnfinished(previewed) || upserts.some(({ drawing }) => drawing.id === previewed.id))) this._setPreview(by, null);
    }
    this._rebuildBase();
    this._show();
    if (own) {
      this._stopWaiting();
      this._sendNextChange();
    }
    for (const event of others) this._emit(event);
  }

  private _handleRejected({ opId, reason, current, currentIndicators = [] }: RejectedMessage): void {
    const change = this._pending[0];
    if (!change?.message || change.message.opId !== opId) return;
    const { upserts, deletes } = listMessageIds(change.message);
    const named = new Set([...upserts, ...deletes]);
    const known = new Set([...current.map(({ drawing }) => drawing.id), ...currentIndicators.map(({ indicator }) => indicator.id)]);
    if ([...known].some((id) => !named.has(id))) {
      this._end('invalidMessage', 'rejected names other drawings');
      return;
    }
    if (reason === 'rateLimited') {
      this._waitForAnswer(RATE_LIMIT_RETRY_MS, () => this._sendNextChange());
      return;
    }
    this._stopWaiting();
    const drawingIds = [...change.upserts.map(({ drawing }) => drawing.id), ...change.deletes];
    const isSettled = reason === 'gone' ? this._dropGone(change, known) : reason === 'idTaken' && this._renew(change);
    if (isSettled) {
      change.message = null;
      change.opId = createRandomId('op');
    } else this._pending.shift();
    this._rebuildBase();
    this._show();
    this._sendNextChange();
    if (isSettled) return;
    const refused = new Set(drawingIds);
    // It never happened, so there is nothing to take back.
    this._undoSteps = this._undoSteps.filter(
      (step) => !step.shared.some(({ id }) => refused.has(id)) || this._isUntouched(step, 'before'),
    );
    // The same for an undo, so what it took back can still be undone.
    const isRefusedUndo = (step: UndoStep) =>
      step.shared.some(({ id }) => refused.has(id)) && !this._isUntouched(step, 'after');
    const undone = this._redoSteps.filter(isRefusedUndo);
    this._redoSteps = this._redoSteps.filter((step) => !undone.includes(step));
    this._undoSteps.push(...undone.filter((step) => this._isUntouched(step, 'before')));
    this._reportUndo();
    this._emit({ type: 'rejected', reason, drawingIds });
  }

  /** Leaves out the edits of drawings someone deleted, so the rest can go again. False when there were none. */
  private _dropGone(change: PendingChange, known: ReadonlySet<string>): boolean {
    const isGone = ({ kind, drawing }: PendingUpsert) => kind === 'edit' && !known.has(drawing.id);
    const gone = change.upserts.filter(isGone);
    change.upserts = change.upserts.filter((upsert) => !isGone(upsert));
    this._emitSkipped(gone);
    return gone.length > 0;
  }

  /** Gives the change's new drawings new ids, here and in the changes after it. False when it has none. */
  private _renew(change: PendingChange): boolean {
    const created = change.upserts.filter(({ kind }) => kind === 'create').map(({ drawing }) => drawing);
    const ids = new Map(
      created.map((item) => [item.id, isIndicatorItem(item) ? generateIndicatorId(UNLISTED_INDICATOR_ID) : createUserDrawingId()]),
    );
    const panes = new Map(
      created.flatMap((item) =>
        isIndicatorItem(item) ? [[createIndicatorPaneId(item.id), createIndicatorPaneId(ids.get(item.id)!)]] : [],
      ),
    );
    for (const [old, id] of ids) {
      const known = this._instances.get(old);
      if (known) this._instances.set(id, known);
    }
    const renew = <T extends ShownRecord>(record: T): T => {
      const id = ids.get(record.drawing.id);
      if (id === undefined) return record;
      if (isIndicatorItem(record.drawing)) {
        const { indicator } = record.drawing;
        const paneId = panes.get(indicator.paneId) ?? indicator.paneId;
        return { ...record, drawing: toItem({ ...indicator, id, paneId }) };
      }
      const paneId = panes.get(record.drawing.paneId) ?? record.drawing.paneId;
      const drawing = { ...record.drawing, id, paneId };
      this._chartCopies.set(drawing, { ...(this._chartCopies.get(record.drawing) ?? record.drawing), id, paneId });
      return { ...record, drawing };
    };
    for (const pending of this._pending) {
      pending.upserts = pending.upserts.map(renew);
      pending.deletes = pending.deletes.map((id) => ids.get(id) ?? id);
    }
    const renewStep = (step: UndoStep): UndoStep => ({
      ...step,
      shared: step.shared.map(({ id, before, after }) => ({
        id: ids.get(id) ?? id,
        before: before && renew(before),
        after: after && renew(after),
      })),
    });
    this._undoSteps = this._undoSteps.map(renewStep);
    this._redoSteps = this._redoSteps.map(renewStep);
    this._redoBeforeOpen = this._redoBeforeOpen.map(renewStep);
    for (const [id, renewed] of ids) {
      if (this._made.delete(id)) this._made.add(renewed);
      if (this._ownWork.delete(id)) this._ownWork.add(renewed);
    }
    return ids.size > 0;
  }

  private _handleMember(message: Extract<ReturnType<typeof parseSharedServerMessage>, { ok: true }>['value']): void {
    if (message.type !== 'member') return;
    const memberId = message.event === 'joined' ? message.member.memberId : message.memberId;
    if (message.event === 'left' && !this._members.has(memberId)) return;
    if (message.event !== 'joined' && !this._isMember(memberId)) return;
    if (message.event === 'joined' && !this._members.has(memberId)) {
      if (this._members.size >= SHARED_SESSION_LIMITS.members) {
        this._end('limitExceeded');
        return;
      }
    }
    // Whoever left, came back or became a viewer is not dragging any more.
    const isDragging = message.event === 'renamed' || (message.event === 'role' && message.role !== 'viewer');
    if (!isDragging) this._setPreview(memberId, null);
    if (message.event === 'joined') this._members.set(message.member.memberId, message.member);
    else if (message.event === 'left') {
      this._members.delete(message.memberId);
      if (this._presences.delete(message.memberId)) {
        this._emit({ type: 'presence', memberId: message.memberId, presence: null });
      }
    } else {
      const member = this._members.get(message.memberId);
      if (member) {
        const update = message.event === 'role' ? { role: message.role } : { name: message.name };
        this._members.set(message.memberId, { ...member, ...update });
      }
      if (message.event === 'role' && message.memberId === this._memberId) {
        this._role = message.role;
        this._updateViewOnly();
        this._show();
        this._emit({ type: 'role', role: message.role });
      }
    }
    this._emit({ type: 'members', members: this.members });
  }

  /** A drag of an own drawing shows in the own drawings while it lasts. One that is cut short goes back. */
  private _dropOpenStep(): void {
    const open = this._openStep;
    this._openStep = null;
    if (!open?.own || open !== this._undoSteps.at(-1)) return;
    this._undoSteps.pop();
    this._redoSteps = this._redoBeforeOpen;
    this._own = open.own.before;
    this._chart.onOwnDrawingsChange();
  }

  private _updateViewOnly(): void {
    const isViewOnly = this._active && this._role === 'viewer';
    if (isViewOnly === this._isViewOnly) return;
    this._isViewOnly = isViewOnly;
    const wasWriting = this._writing;
    this._writing = true;
    try {
      this._previewSender.stop();
      this._previewed = null;
      this._dragged = null;
      this._isPreviewShown = false;
      if (isViewOnly) this._dropOpenStep();
      this._chart.onViewOnlyChange(isViewOnly);
    } finally {
      this._writing = wasWriting;
    }
  }

  private _end(reason: SharedSessionEndCause, detail?: string): void {
    if (this._ended) return;
    const unsent = this._getUnsentEdits();
    this._ended = true;
    this._ready = false;
    this._status = 'closed';
    this._stopWaiting();
    this._previewSender.stop();
    this._presenceSender.stop();
    this._seenSender.stop();
    this._stopPinging();
    for (const memberId of [...this._previews.keys()]) this._setPreview(memberId, null);
    this._presences.clear();
    this._members.clear();
    for (const unsubscribe of this._unsubscribe) unsubscribe();
    if (this._active) {
      this._active = false;
      this._writing = true;
      if (this._sharesIndicators) this._chart.indicators!.showIndicators(this._ownIndicators);
      this._chart.showDrawings(this._own);
      this._undoSteps = [];
      this._redoSteps = [];
      this._openStep = null;
      this._gone.clear();
      this._changedBy.clear();
      this._showUnfinished([]);
      this._canUndo = false;
      this._canRedo = false;
      this._chart.onActiveChange(false);
      this._updateViewOnly();
      this._writing = false;
    }
    this._options.transport.close();
    this._emit({ type: 'ended', reason, ...(detail !== undefined && { detail }), ...(unsent && { unsent }) });
  }

  // -- Own edits --------------------------------------------------------------------------------

  /**
   * One pasted from the user's own chart can be on a pane of that chart, whose name says which indicator opened it. A
   * drawing the room has keeps its pane, also while that is gone.
   */
  private _hidePane(drawing: UserDrawing): UserDrawing {
    const known = this._base.get(drawing.id)?.drawing;
    const isKnown = known && !isIndicatorItem(known) && known.paneId === drawing.paneId;
    if (isKnown || drawing.paneId === SHARED_SESSION_PANE_ID || !this._sharesIndicators) return drawing;
    const paneId = this._createPaneNaming([])(drawing.paneId);
    return paneId === drawing.paneId ? drawing : { ...drawing, paneId };
  }

  private _toWire(original: UserDrawing): UserDrawing | null {
    const drawing = this._hidePane(original);
    // Room for the rest of the message around it.
    const wire = toWire(drawing, SHARED_SESSION_LIMITS.messageBytes - 1_024);
    if (!wire.ok) {
      this._emit({ type: 'notShared', drawingId: drawing.id, error: wire.error });
      return null;
    }
    this._chartCopies.set(wire.value, drawing);
    return wire.value;
  }

  private _isOwnOnly({ id, paneId }: UserDrawing): boolean {
    const isPaneShared = paneId === SHARED_SESSION_PANE_ID || this._sharesIndicators;
    return !this._shown.has(id) && (!isPaneShared || this._notShared.has(id));
  }

  /** What the user's hand is on: a drag of a drawing, or one that is not finished. Only the newest is sent. */
  private _sharePreview(): void {
    if (this._isViewOnly) return;
    const unfinished = this._dragged ? null : this._chart.getUnfinishedDrawing();
    const isShared = unfinished?.paneId === SHARED_SESSION_PANE_ID;
    const source = this._dragged ?? (isShared ? unfinished : null);
    if (source === this._previewed) return;
    this._previewed = source;
    const id = `${UNFINISHED_ID_PREFIX}${this._clientId}`;
    this._previewSender.push(source && isShared ? { ...thinStroke(source), id } : source);
  }

  /** Compares the chart with what it was last given. Commands and their affected ids are not asked. */
  private _captureEdits(): void {
    const drawings = this._chart.getDrawings();
    const held = new Set(this._chart.getHeldDrawingIds());
    const heldKey = [...held].join('\n');
    if (drawings === this._seenDrawings && heldKey === this._seenHeld) return;
    this._seenDrawings = drawings;
    this._seenHeld = heldKey;
    if (this._isViewOnly) {
      this._refuseEdits(drawings, heldKey);
      return;
    }

    const present = new Set<string>();
    const order: OrderedDrawing[] = [];
    const edits = new Map<string, UserDrawing>();
    let preview: UserDrawing | null = null;
    for (const drawing of drawings) {
      const { id } = drawing;
      present.add(id);
      if (this._isOwnOnly(drawing)) continue;
      const original = this._shown.get(id);
      const newest = this._base.get(id);
      if (held.has(id)) {
        if (newest) order.push({ id, z: newest.z });
        if (original && original !== drawing) preview ??= drawing;
        continue;
      }
      if (original === drawing) {
        if (newest) order.push({ id, z: newest.z });
        continue;
      }
      // Deleted by someone else while this edit was under way.
      if (original && !newest) continue;
      const edited = original ? mergeDrawingEdit(original, drawing, newest!.drawing as UserDrawing) : drawing;
      const wire = this._toWire(edited);
      if (wire && !(newest && isSameSharedValue(wire, newest.drawing))) edits.set(id, wire);
      if (wire || newest) order.push({ id, z: newest?.z ?? null });
      else this._notShared.add(id);
    }

    const deletes = [...this._shown.keys()].filter((id) => !present.has(id) && this._base.has(id));
    const keys = assignOrderKeys(order);
    const upserts = [...new Set([...edits.keys(), ...keys.keys()])].map((id): PendingUpsert => {
      const known = this._base.get(id);
      const drawing = edits.get(id) ?? known!.drawing;
      return { kind: known ? 'edit' : 'create', drawing, z: keys.get(id) ?? known!.z };
    });
    const after = new Map<string, ShownRecord | null>(deletes.map((id) => [id, null]));
    for (const { drawing, z } of upserts) after.set(drawing.id, { drawing, z });
    const items = [...after].map(([id, left]) => ({ id, before: this._base.get(id) ?? null, after: left }));
    if (items.length > 0) {
      this._queueChange(upserts, deletes);
      this._rebuildBase();
    }
    this._recordStep(items, this._captureOwnEdits(drawings), heldKey);

    this._dragged = preview;
    this._sendNextChange();
  }

  /** One that shows the account stays in sight, and the host hears that nobody else sees it. */
  private _keepUnsharedIndicators(): void {
    if (!this._sharesIndicators) return;
    for (const indicator of this._ownIndicators) {
      if (this._notShared.has(indicator.id) || this._canShare(indicator)) continue;
      this._notShared.add(indicator.id);
      this._emit({ type: 'notShared', drawingId: indicator.id, error: 'this indicator is not shared' });
    }
  }

  private _canShare(instance: IndicatorInstance): boolean {
    return toSharedIndicator(instance, this._options.indicators!, (paneId) => paneId) !== null;
  }

  private _createPaneNaming(instances: readonly IndicatorInstance[]): (paneId: string) => string {
    const inRoom = [...this._base.values()].flatMap(({ drawing }) => (isIndicatorItem(drawing) ? drawing.indicator.paneId : []));
    // Also the ones on their way to the room, and those that were in it.
    const named = [...this._instances.values()].map(({ shared }) => shared.paneId);
    return createPaneNaming(instances, new Set([...inRoom, ...named]));
  }

  /** Remembers the chart's version, under the id and pane the room has for it. */
  private _keepInstance(shared: SharedIndicator, instance: IndicatorInstance): void {
    const paneId = shared.paneId === SHARED_SESSION_PANE_ID ? undefined : shared.paneId;
    const isSame = instance.id === shared.id && instance.paneId === paneId;
    this._instances.set(shared.id, { shared, instance: isSame ? instance : { ...instance, id: shared.id, paneId } });
  }

  /** The user's own indicators as the first ones of the room, without the hidden ones. */
  private _shareOwnIndicators(): (PendingUpsert & { drawing: IndicatorItem })[] {
    const namePane = this._createPaneNaming(this._ownIndicators);
    const { findIndicator } = this._chart.indicators!;
    // A layout whose panes this chart cannot read yet does not say where its indicators are.
    const shared = assignIndicatorPanes(this._ownIndicators, findIndicator).flatMap((instance) => {
      const indicator = instance.isVisible ? toSharedIndicator(instance, this._options.indicators!, namePane) : null;
      if (!indicator) return [];
      // One this chart does not know itself is shown as somebody else's would be.
      if (findIndicator(instance.builtinId)) this._keepInstance(indicator, instance);
      return indicator;
    });
    const first = shared.slice(0, SHARED_SESSION_LIMITS.indicators);
    const keys = assignOrderKeys(first.map(({ id }) => ({ id, z: null })));
    return first.map((indicator) => ({ kind: 'create', drawing: toItem(indicator), z: keys.get(indicator.id)! }));
  }

  /** Compares the chart's indicators with what it was last given. A viewer's edits are put back. */
  private _captureIndicatorEdits(): void {
    const list = this._chart.indicators!.getIndicators();
    this._givenIndicators = list;
    this._captureOwnIndicators(list);
    const present = new Set<string>();
    const order: OrderedDrawing[] = [];
    const edits = new Map<string, SharedIndicator>();
    const changed: string[] = [];
    const namePane = this._createPaneNaming(list);
    for (const instance of list) {
      if (this._notShared.has(instance.id)) continue;
      present.add(instance.id);
      const original = this._shownIndicators.get(instance.id);
      const shared = toSharedIndicator(instance, this._options.indicators!, namePane, original);
      if (!shared) continue;
      const { id } = shared;
      const newest = this._base.get(id);
      const isEdit = !original || !isSameSharedValue(shared, original);
      if (this._isViewOnly) {
        if (isEdit) changed.push(id);
        continue;
      }
      // Also without an edit: the settings of one that is not built in change on this chart only.
      this._keepInstance(shared, instance);
      // Deleted by someone else while this edit was under way.
      if (original && !newest) continue;
      order.push({ id, z: newest?.z ?? null });
      if (!isEdit) continue;
      // No merge as for a drag: an edit is over at once, and the chart showed the newest version until then.
      edits.set(id, shared);
    }
    const deletes = [...this._shownIndicators.keys()].filter((id) => !present.has(id) && this._base.has(id));
    if (this._isViewOnly) {
      const drawingIds = [...changed, ...deletes];
      if (drawingIds.length > 0) this._emit({ type: 'rejected', reason: 'readOnly', drawingIds });
      return;
    }
    const keys = assignOrderKeys(order);
    const upserts = [...new Set([...edits.keys(), ...keys.keys()])].map((id): PendingUpsert => {
      const known = this._base.get(id);
      const edit = edits.get(id);
      return { kind: known ? 'edit' : 'create', drawing: edit ? toItem(edit) : known!.drawing, z: keys.get(id) ?? known!.z };
    });
    if (upserts.length + deletes.length === 0) return;
    const items = [
      ...deletes.map((id): UndoItem => ({ id, before: this._base.get(id)!, after: null })),
      ...upserts.map(({ drawing, z }): UndoItem => {
        return { id: drawing.id, before: this._base.get(drawing.id) ?? null, after: { drawing, z } };
      }),
    ];
    this._queueChange(upserts, deletes);
    this._rebuildBase();
    this._recordStep(items, null, this._seenHeld);
    this._sendNextChange();
  }

  /** Takes over edits of indicators that stay on this chart. They belong to the user's own layout. */
  private _captureOwnIndicators(list: readonly IndicatorInstance[]): void {
    for (const instance of list) {
      const isKnown = this._notShared.has(instance.id) || this._shownIndicators.has(instance.id);
      if (isKnown || this._canShare(instance)) continue;
      this._notShared.add(instance.id);
      this._emit({ type: 'notShared', drawingId: instance.id, error: 'this indicator is not shared' });
    }
    const now = new Map(list.filter(({ id }) => this._notShared.has(id)).map((instance) => [instance.id, instance]));
    const own = this._ownIndicators.flatMap((instance) =>
      this._notShared.has(instance.id) ? (now.get(instance.id) ?? []) : instance,
    );
    const known = new Set(own.map(({ id }) => id));
    own.push(...[...now.values()].filter(({ id }) => !known.has(id)));
    if (isSameSharedValue(own, this._ownIndicators)) return;
    this._ownIndicators = own;
    this._chart.indicators!.onOwnIndicatorsChange();
  }

  private _showIndicators(): void {
    const { findIndicator, showIndicators } = this._chart.indicators!;
    const host = this._options.indicators!;
    const shown = new Map<string, SharedIndicator>();
    const indicators = [...this._base.values()].flatMap(({ drawing }) => {
      if (!isIndicatorItem(drawing)) return [];
      const { id, indicator } = drawing;
      shown.set(id, indicator);
      const known = this._instances.get(id);
      if (known && isSameSharedValue(known.shared, indicator)) return known.instance;
      const local = known?.instance ?? this._ownIndicators.find((own) => isSameIndicator(own, id));
      const instance = toChartIndicator(indicator, host, findIndicator, local);
      this._instances.set(id, { shared: indicator, instance });
      return instance;
    });
    indicators.push(...this._ownIndicators.filter(({ id }) => this._notShared.has(id)));
    this._shownIndicators = shown;
    const given = this._givenIndicators;
    if (given?.length === indicators.length && indicators.every((item, index) => isSameInstance(item, given[index]!))) return;
    this._givenIndicators = indicators;
    this._writing = true;
    try {
      showIndicators.call(this._chart.indicators, indicators);
    } finally {
      this._writing = false;
    }
  }

  /** Remembers one thing the user did. All that happens during one drag or text placement is one step. */
  private _recordStep(items: readonly UndoItem[], own: UndoStep['own'], heldKey: string): void {
    const open = this._openStep === this._undoSteps.at(-1) ? this._openStep : null;
    if (items.length > 0 || own) {
      if (open) this._undoSteps.pop();
      const shared = new Map(open?.shared.map((item) => [item.id, item]));
      for (const item of items) shared.set(item.id, { ...item, before: shared.get(item.id)?.before ?? item.before });
      let ownPart = own ? { before: open?.own?.before ?? own.before, after: own.after } : (open?.own ?? null);
      if (ownPart && isSameList(ownPart.before, ownPart.after)) {
        // Steps know the own drawings by the list they left, so the old list comes back.
        this._own = ownPart.before;
        ownPart = null;
      }
      if (!open) this._redoBeforeOpen = this._redoSteps;
      const step: UndoStep = { shared: [...shared.values()], own: ownPart };
      if (step.shared.length > 0 || step.own) {
        this._openStep = step;
        this._undoSteps.push(step);
        if (this._undoSteps.length > UNDO_CAPACITY) this._undoSteps.shift();
        this._redoSteps = [];
      } else {
        // A label that was placed and given up leaves nothing to take back.
        this._openStep = null;
        this._redoSteps = this._redoBeforeOpen;
      }
    }
    if (heldKey === '') this._openStep = null;
  }

  /** Whether every drawing of the step is still as the step left it. */
  private _isUntouched({ shared, own }: UndoStep, side: 'before' | 'after'): boolean {
    if (own && this._own !== (side === 'before' ? own.after : own.before)) return false;
    return shared.every((item) => this._isItemUntouched(item, side));
  }

  private _isItemUntouched(item: UndoItem, side: 'before' | 'after'): boolean {
    const now = this._base.get(item.id);
    const left = side === 'before' ? item.after : item.before;
    const target = item[side];
    // One that someone else deleted first is not the user's to bring back.
    if (!left || !now) return !left && !now && this._gone.get(item.id)?.isOwn !== false;
    if (!isSameSharedValue(now.drawing, left.drawing)) return false;
    return !target || target.z === left.z || now.z === left.z;
  }

  private _step(action: 'undo' | 'redo'): boolean {
    if (!this._active || this._isViewOnly || this._chart.getHeldDrawingIds().length > 0) return false;
    const [from, to] = action === 'undo' ? [this._undoSteps, this._redoSteps] : [this._redoSteps, this._undoSteps];
    const side = action === 'undo' ? 'before' : 'after';
    const step = from.pop();
    if (!step) return false;
    if (!this._isUntouched(step, side)) {
      this._reportUndo();
      const drawings = step.shared.flatMap((item) => {
        if (this._isItemUntouched(item, side)) return [];
        const memberId = this._changedBy.get(item.id) ?? null;
        const { kind } = (item.before ?? item.after)!.drawing;
        return { id: item.id, kind, memberId, name: this._getName(memberId) };
      });
      this._emit({ type: 'undoSkipped', action, drawings });
      return false;
    }
    const upserts: PendingUpsert[] = [];
    const deletes: string[] = [];
    for (const { id, before, after } of step.shared) {
      const [target, left] = side === 'before' ? [before, after] : [after, before];
      const now = this._base.get(id);
      if (!target) deletes.push(id);
      else {
        // Someone else may have moved it in the order since, which is theirs to keep.
        const z = now && left?.z === target.z ? now.z : target.z;
        upserts.push({ kind: now ? 'edit' : 'restore', drawing: target.drawing, z });
      }
    }
    to.push(step);
    if (step.own) {
      this._own = step.own[side];
      this._chart.onOwnDrawingsChange();
    }
    this._queueChange(upserts, deletes);
    this._rebuildBase();
    this._show();
    this._sendNextChange();
    return true;
  }

  private _reportUndo(): void {
    const canEdit = this._active && !this._isViewOnly;
    const canUndo = canEdit && this._undoSteps.length > 0;
    const canRedo = canEdit && this._redoSteps.length > 0;
    if (canUndo === this._canUndo && canRedo === this._canRedo) return;
    this._canUndo = canUndo;
    this._canRedo = canRedo;
    this._chart.onUndoChange();
  }

  /** Tells the host what a viewer tried. The chart is put back right after. */
  private _refuseEdits(drawings: readonly UserDrawing[], heldKey: string): void {
    const own = this._own.filter((drawing) => this._isOwnOnly(drawing));
    const given = new Map([...this._shown, ...own.map((drawing) => [drawing.id, drawing] as const)]);
    const present = new Set(drawings.map(({ id }) => id));
    const edited = drawings.filter((drawing) => given.get(drawing.id) !== drawing);
    const removed = [...given.keys()].filter((id) => !present.has(id));
    if (edited.length + removed.length === 0) return;
    const isSameDrag = heldKey !== '' && heldKey === this._refusedHeld;
    this._refusedHeld = heldKey;
    const drawingIds = [...edited.map(({ id }) => id), ...removed];
    if (!isSameDrag) this._emit({ type: 'rejected', reason: 'readOnly', drawingIds });
  }

  /** Takes over the own drawings from the chart. Returns both versions when something changed. */
  private _captureOwnEdits(drawings: readonly UserDrawing[]): UndoStep['own'] {
    const edited = drawings.filter((drawing) => this._isOwnOnly(drawing));
    const known = this._own.filter((drawing) => this._isOwnOnly(drawing));
    if (edited.length === known.length && edited.every((drawing, index) => drawing === known[index])) return null;
    // Each one keeps its place among the drawings that are out of sight.
    const waiting = edited[Symbol.iterator]();
    const own: UserDrawing[] = [];
    for (const drawing of this._own) {
      if (!this._isOwnOnly(drawing)) own.push(drawing);
      else {
        const next = waiting.next();
        if (!next.done) own.push(next.value);
      }
    }
    const before = this._own;
    this._own = [...own, ...waiting];
    this._chart.onOwnDrawingsChange();
    return { before, after: this._own };
  }

  /** Splits a change that is too large for one message. */
  private _queueChange(upserts: readonly PendingUpsert[], deletes: readonly string[]): void {
    for (const { kind, drawing } of upserts) {
      if (kind !== 'create') continue;
      this._made.add(drawing.id);
      this._ownWork.add(drawing.id);
    }
    let change: PendingChange | undefined;
    let size = 0;
    let indicators = 0;
    const open = (item: unknown): PendingChange => {
      const itemSize = getUtf8Size(JSON.stringify(item)) + 50;
      if (!change || size + itemSize > SHARED_SESSION_LIMITS.messageBytes) {
        change = { opId: createRandomId('op'), upserts: [], deletes: [], message: null };
        this._pending.push(change);
        size = 200;
      }
      size += itemSize;
      return change;
    };
    for (const id of deletes) open(id).deletes.push(id);
    for (const upsert of upserts) {
      // A message takes no more than a room does.
      const isFull = isIndicatorItem(upsert.drawing) && ++indicators > SHARED_SESSION_LIMITS.indicators;
      if (isFull) [change, indicators] = [undefined, 1];
      open(upsert).upserts.push(upsert);
    }
  }

  /** The change as the room can take it now, or null when someone deleted all it was about. */
  private _createMessage({ opId, upserts, deletes }: PendingChange): ChangeMessage | null {
    const room = listRoom(this._copy);
    const edits = upserts.flatMap(({ kind, drawing, z }): MessageUpsert | [] => {
        if (kind === 'create') return { drawing, z, baseRev: 0 };
        const baseRev = room.get(drawing.id)?.rev;
        if (baseRev !== undefined) return { drawing, z, baseRev };
        const gone = this._gone.get(drawing.id);
        return kind === 'restore' && gone?.isOwn ? { drawing, z, baseRev: gone.rev, restore: true } : [];
    });
    const removed = deletes.flatMap((id) => room.get(id) ?? []);
    const toDelete = ({ drawing, rev }: RoomRecord) => ({ id: drawing.id, baseRev: rev });
    const indicatorDeletes = removed.filter(({ drawing }) => isIndicatorItem(drawing)).map(toDelete);
    if (edits.length + removed.length === 0) return null;
    return {
      type: 'change',
      opId,
      ...splitUpserts(edits),
      deletes: removed.filter(({ drawing }) => !isIndicatorItem(drawing)).map(toDelete),
      ...(indicatorDeletes.length > 0 && { indicatorDeletes }),
    };
  }

  /** One at a time: a change that has to be sent again can then never land on top of a later one. */
  private _sendNextChange(): void {
    if (!this._ready || this._answerTimer !== null) return;
    const skipped: PendingUpsert[] = [];
    for (let change = this._pending[0]; change; change = this._pending[0]) {
      if (!change.message) {
        change.message = this._createMessage(change);
        const sent = new Set(change.message && listMessageIds(change.message).upserts);
        skipped.push(...change.upserts.filter(({ drawing }) => !sent.has(drawing.id)));
        change.upserts = change.upserts.filter(({ drawing }) => sent.has(drawing.id));
      }
      if (change.message) {
        this._waitForAnswer(ANSWER_LIMIT_MS);
        this._options.transport.send(change.message);
        break;
      }
      this._pending.shift();
    }
    this._emitSkipped(skipped);
  }

  // -- The chart --------------------------------------------------------------------------------

  private _rebuildBase(): void {
    const base = new Map<string, ShownRecord>(listRoom(this._copy));
    for (const { upserts, deletes } of this._pending) {
      for (const id of deletes) base.delete(id);
      for (const { kind, drawing, z } of upserts) {
        // The room's own rule: an edit never brings back a drawing someone deleted.
        const isLost = kind === 'edit' || (kind === 'restore' && this._gone.get(drawing.id)?.isOwn === false);
        if (!isLost || base.has(drawing.id)) base.set(drawing.id, { drawing, z });
      }
    }
    this._base = new Map([...base.values()].sort(compareRecords).map((record) => [record.drawing.id, record]));
  }

  private _getHeldIds(): readonly string[] {
    return this._isViewOnly ? [] : this._chart.getHeldDrawingIds();
  }

  /** What to show of a drawing nobody holds here: another member's drag of it, or the room's version. */
  private _getLatest(id: string, drawing: UserDrawing): UserDrawing {
    if (this._previews.size > 0 && !this._isEditedLocally(id)) {
      for (const preview of this._previews.values()) if (preview.drawing.id === id) return preview.drawing;
    }
    return this._chartCopies.get(drawing) ?? drawing;
  }

  private _write(drawings: readonly UserDrawing[]): void {
    this._writing = true;
    try {
      this._chart.showDrawings(drawings);
    } finally {
      this._writing = false;
    }
    this._markSeen();
  }

  private _markSeen(): void {
    this._seenDrawings = this._chart.getDrawings();
    this._seenHeld = this._chart.getHeldDrawingIds().join('\n');
  }

  private _isEditedLocally(id: string): boolean {
    return this._pending.some(({ upserts }) => upserts.some(({ drawing }) => drawing.id === id));
  }

  /** Puts the room, the own changes on it and the other members' drags on the chart. */
  private _show(): void {
    if (!this._active || this._writing) return;
    // First, as they open the panes the drawings are on.
    if (this._sharesIndicators) this._showIndicators();
    const current = this._chart.getDrawings();
    const held = new Set(this._getHeldIds());
    const heldDrawings = new Map(current.filter(({ id }) => held.has(id)).map((drawing) => [drawing.id, drawing]));
    const shown = new Map<string, UserDrawing>();
    const drawings: UserDrawing[] = [];
    for (const [id, { drawing }] of this._base) {
      if (isIndicatorItem(drawing) || (!this._sharesIndicators && drawing.paneId !== SHARED_SESSION_PANE_ID)) continue;
      const latest = this._getLatest(id, drawing);
      const heldDrawing = heldDrawings.get(id);
      drawings.push(heldDrawing ?? latest);
      // The version the drag began on, which its end is compared with.
      shown.set(id, heldDrawing ? (this._shown.get(id) ?? latest) : latest);
    }
    for (const [id, drawing] of heldDrawings) {
      if (!shown.has(id) && !this._shown.has(id) && !this._isOwnOnly(drawing)) drawings.push(drawing);
    }
    this._shown = shown;
    drawings.push(...this._own.filter((drawing) => this._isOwnOnly(drawing)));

    if (drawings.length !== current.length || drawings.some((drawing, index) => drawing !== current[index])) {
      this._write(drawings);
    } else this._markSeen();
    this._reportUndo();
  }
}
