import type {
  SharedClientMessage,
  SharedMember,
  SharedRoomState,
  SharedServerMessage,
  SharedSessionRole,
  SharedSessionStatus,
  SharedSessionTransport,
} from '../collab/protocol';

import {
  applyChange,
  canSendSharedMessage,
  createSharedRoom,
  decodeSharedClientMessage,
  encodeSharedClientMessage,
  listSharedDrawings,
  listSharedIndicators,
  SHARED_PING,
  SHARED_PONG,
  withoutIndicators,
} from '../collab/protocol';

export interface FakeNetwork {
  /** Milliseconds a message takes. Messages of one connection stay in order. */
  delay(): number;
  /** What happens to a message: a broken connection loses what is on its way, or delivers it late. */
  isDuplicated(): boolean;
  isLateAfterBreak(): boolean;
}

const INSTANT: FakeNetwork = { delay: () => 0, isDuplicated: () => false, isLateAfterBreak: () => false };

/** A room server in memory, on timers a test controls. It runs the real protocol code on JSON text. */
export class FakeSharedRoom {
  state: SharedRoomState = createSharedRoom();
  /** False for a room that takes `can` but does not share indicators. */
  sharesIndicators = true;
  /** Every message a client sent, as the room read it. */
  readonly received: SharedClientMessage[] = [];
  private readonly _clients = new Map<string, FakeConnection>();

  constructor(
    readonly market = 'TEST:BTCUSDT',
    readonly network: FakeNetwork = INSTANT,
  ) {}

  join(memberId: string, role: SharedSessionRole = 'editor'): FakeConnection {
    const connection = new FakeConnection(this, { memberId, name: memberId, role, guest: false });
    this._clients.set(memberId, connection);
    return connection;
  }

  get drawings() {
    return listSharedDrawings(this.state).map(({ drawing }) => drawing);
  }

  broadcast(message: SharedServerMessage, except?: string): void {
    for (const [memberId, client] of this._clients) if (memberId !== except) client.deliver(message);
  }

  receive(client: FakeConnection, text: string): void {
    const decoded = decodeSharedClientMessage(text);
    if (!decoded.ok) throw new Error(`The room refused a message: ${decoded.error}`);
    const message = decoded.value;
    this.received.push(message);
    const { memberId } = client.member;
    switch (message.type) {
      case 'hello': {
        const members = [...this._clients.values()].map(({ member }) => member);
        const drawings = listSharedDrawings(this.state);
        const { role } = client.member;
        client.sharesIndicators = (this.sharesIndicators && message.can?.includes('indicators')) ?? false;
        client.isWelcome = true;
        client.deliver({
          type: 'welcome',
          memberId,
          role,
          seq: this.state.seq,
          market: this.market,
          drawings,
          members,
          indicators: listSharedIndicators(this.state),
        });
        this.broadcast({ type: 'member', event: 'joined', member: client.member }, memberId);
        return;
      }
      case 'change': {
        const result = applyChange(this.state, client.member, message);
        this.state = result.state;
        if (result.type === 'applied') this.broadcast(result.message);
        else client.deliver(result.message);
        return;
      }
      case 'seen':
        client.seen = message.chars;
        return;
      default:
        if (canSendSharedMessage(client.member.role, message.type)) this.broadcast({ ...message, memberId }, memberId);
    }
  }

  setRole(client: FakeConnection, role: SharedSessionRole): void {
    client.member = { ...client.member, role };
    this.broadcast({ type: 'member', event: 'role', memberId: client.member.memberId, role });
  }
}

export class FakeConnection implements SharedSessionTransport {
  isWelcome = false;
  isClosed = false;
  /** Said in the `hello` of this connection. */
  sharesIndicators = false;
  answersPings = true;
  /** What the client last said it has read. */
  seen = 0;
  private _epoch = 0;
  private _isOpen = false;
  private _upUntil = 0;
  private _downUntil = 0;
  private _onMessage: ((message: unknown) => void) | null = null;
  private _onStatus: ((status: SharedSessionStatus) => void) | null = null;

  constructor(
    private readonly _room: FakeSharedRoom,
    public member: SharedMember,
  ) {}

  open(): void {
    this._isOpen = true;
    this._epoch += 1;
    this._upUntil = 0;
    this._downUntil = 0;
    this._onStatus?.('open');
  }

  break(): void {
    this._isOpen = false;
    this._epoch += 1;
    this.isWelcome = false;
    this._onStatus?.('connecting');
  }

  send(message: Parameters<SharedSessionTransport['send']>[0]): void {
    const sent = encodeSharedClientMessage(message);
    if (!this._isOpen) throw new Error(`Sent ${sent} without a connection`);
    this._upUntil = this._travel(this._upUntil, sent, (text) => {
      if (text !== SHARED_PING) this._room.receive(this, text);
      // Answered by what holds the connection: the room hears nothing of it.
      else if (this.answersPings)
        this._downUntil = this._travel(this._downUntil, SHARED_PONG, (pong) => this.push(pong));
    });
  }

  deliver(message: SharedServerMessage): void {
    if (!this.isWelcome) return;
    const known = this.sharesIndicators ? message : withoutIndicators(message);
    this._downUntil = this._travel(this._downUntil, JSON.stringify(known), (text) => this.push(text));
  }

  /** Hands the client a message past the network. */
  push(message: unknown): void {
    this._onMessage?.(message);
  }

  onMessage(listener: (message: unknown) => void): () => void {
    this._onMessage = listener;
    return () => (this._onMessage = null);
  }

  onStatus(listener: (status: SharedSessionStatus) => void): () => void {
    this._onStatus = listener;
    return () => (this._onStatus = null);
  }

  close(): void {
    this.isClosed = true;
    this._isOpen = false;
    this.isWelcome = false;
  }

  private _travel(after: number, text: string, arrive: (text: string) => void): number {
    const { network } = this._room;
    const epoch = this._epoch;
    const at = Math.max(after, Date.now() + network.delay());
    const isLate = network.isLateAfterBreak();
    const go = () => {
      if (epoch === this._epoch || isLate) arrive(text);
    };
    setTimeout(go, at - Date.now());
    if (network.isDuplicated()) setTimeout(go, at - Date.now());
    return at;
  }
}
