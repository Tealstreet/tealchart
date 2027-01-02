/** A WebSocket of an exchange. It connects again after a drop and subscribes to everything anew. */
import type { FeedStatus } from './types';

const CHECK_EVERY = 1_000;
const PING_EVERY = 4_000;
const DEAD_AFTER = 10_000;
const STABLE_AFTER = 60_000;
const LONGEST_WAIT = 15_000;

/** How an exchange wants to be talked to. */
export interface SocketLanguage<Channel> {
  url: string;
  /** The same for the same channel, and what `read` returns for its data. */
  keyOf(channel: Channel): string;
  /** The messages for a change. An exchange can allow only so many of them, so several channels go together. */
  change(method: 'subscribe' | 'unsubscribe', channels: Channel[]): string[];
  /**
   * What a message says. `alive` is for one without data that still shows that the connection works. Something has to come
   * every few seconds also when nobody trades, because silence counts as a lost connection: an answer to `ping`, or data.
   */
  read(text: string): { key: string; data: unknown } | 'alive' | undefined;
  ping?: string;
}

interface Subscriber<Channel> {
  channel: Channel;
  key: string;
  onData: (data: any) => void;
}

export class LiveSocket<Channel> {
  private socket?: WebSocket;
  private subscribers = new Set<Subscriber<Channel>>();
  /** What the exchange was asked to send over this connection. */
  private sent = new Map<string, Channel>();
  private updateTimer?: number;
  private listeners = new Set<(status: FeedStatus) => void>();
  private status: FeedStatus = 'connecting';
  private hasStarted = false;
  private failures = 0;
  private connectedAt = 0;
  private lastData = 0;
  private lastPing = 0;
  private retryTimer?: number;

  constructor(private language: SocketLanguage<Channel>) {}

  /** Connects with the first use. Some exchanges close the connection for a market that they do not list. */
  subscribe<T>(channel: Channel, onData: (data: T) => void): () => void {
    const subscriber = { channel, key: this.language.keyOf(channel), onData };
    this.subscribers.add(subscriber);
    this.start();
    this.scheduleUpdate();
    return () => {
      this.subscribers.delete(subscriber);
      this.scheduleUpdate();
    };
  }

  onStatus(listener: (status: FeedStatus) => void): () => void {
    this.listeners.add(listener);
    listener(this.status);
    this.start();
    return () => this.listeners.delete(listener);
  }

  private start(): void {
    if (this.hasStarted) return;
    this.hasStarted = true;
    this.connect();
    window.setInterval(() => this.checkAlive(), CHECK_EVERY);
    window.addEventListener('offline', () => this.drop());
    window.addEventListener('online', () => {
      if (!this.socket) this.connect();
    });
  }

  /** Everything that changes at the same moment goes together. */
  private scheduleUpdate(): void {
    this.updateTimer ??= window.setTimeout(() => this.update());
  }

  /** Several subscribers of one channel share it, so it ends with the last of them. */
  private update(): void {
    window.clearTimeout(this.updateTimer);
    this.updateTimer = undefined;
    if (this.socket?.readyState !== WebSocket.OPEN) return;
    const wanted = new Map([...this.subscribers].map(({ key, channel }) => [key, channel]));
    const gone = [...this.sent].filter(([key]) => !wanted.has(key)).map(([, channel]) => channel);
    const added = [...wanted].filter(([key]) => !this.sent.has(key)).map(([, channel]) => channel);
    if (gone.length) this.language.change('unsubscribe', gone).forEach((text) => this.send(text));
    if (added.length) this.language.change('subscribe', added).forEach((text) => this.send(text));
    this.sent = wanted;
  }

  private setStatus(status: FeedStatus): void {
    if (status === this.status) return;
    this.status = status;
    for (const listener of this.listeners) listener(status);
  }

  private connect(): void {
    window.clearTimeout(this.retryTimer);
    const socket = new WebSocket(this.language.url);
    this.socket = socket;
    this.connectedAt = this.lastData = Date.now();
    socket.onopen = () => {
      this.sent.clear();
      this.update();
      this.ping();
    };
    socket.onmessage = (event) => {
      // After a sleep, a message from before it can come first. It must not pass as a sign of life.
      this.checkAlive();
      if (socket === this.socket) this.receive(event.data);
    };
    socket.onclose = () => {
      if (socket === this.socket) this.drop();
    };
  }

  private receive(text: string): void {
    const message = this.language.read(text);
    if (!message) return;
    this.lastData = Date.now();
    this.setStatus('live');
    if (message === 'alive') return;
    for (const subscriber of [...this.subscribers]) if (subscriber.key === message.key) subscriber.onData(message.data);
  }

  private drop(): void {
    const { socket } = this;
    this.socket = undefined;
    socket?.close();
    window.clearTimeout(this.retryTimer);
    // Not after every connection: one that keeps dropping would reload the chart each second.
    if (Math.abs(Date.now() - this.connectedAt) > STABLE_AFTER) this.failures = 0;
    this.retryTimer = window.setTimeout(() => this.connect(), Math.min(1_000 * 2 ** this.failures++, LONGEST_WAIT));
    this.setStatus('reconnecting');
  }

  /** A device that slept, or a lost network, can leave a socket open but silent. */
  private checkAlive(): void {
    // The device's clock can also jump back.
    if (this.socket && Math.abs(Date.now() - this.lastData) > DEAD_AFTER) return this.drop();
    if (Math.abs(Date.now() - this.lastPing) > PING_EVERY) this.ping();
  }

  private ping(): void {
    this.lastPing = Date.now();
    if (this.language.ping) this.send(this.language.ping);
  }

  private send(text: string): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(text);
  }
}
