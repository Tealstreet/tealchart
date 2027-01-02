/** Hyperliquid's public WebSocket. It connects again after a drop and subscribes to everything anew. */
import type { FeedStatus } from './types';

const SOCKET_URL = 'wss://api.hyperliquid.xyz/ws';
const CHECK_EVERY = 1_000;
const DEAD_AFTER = 10_000;
const STABLE_AFTER = 60_000;
const LONGEST_WAIT = 15_000;

export type Channel = { type: 'activeAssetCtx'; coin: string } | { type: 'candle'; coin: string; interval: string };

interface Subscriber {
  channel: Channel;
  key: string;
  onData: (data: any) => void;
}

/** Comes every second, even when nobody trades. So silence is a lost connection and never just a quiet market. */
const HEARTBEAT: Channel = { type: 'activeAssetCtx', coin: 'BTC' };

const keyOf = (channel: Channel) =>
  channel.type === 'candle' ? `candle ${channel.coin} ${channel.interval}` : `${channel.type} ${channel.coin}`;

const keyOfMessage = (type: string, data: any) =>
  type === 'candle' ? `candle ${data.s} ${data.i}` : `${type} ${data.coin}`;

export class HyperliquidStream {
  private socket?: WebSocket;
  private subscribers = new Set<Subscriber>();
  private listeners = new Set<(status: FeedStatus) => void>();
  private status: FeedStatus = 'connecting';
  private failures = 0;
  private connectedAt = 0;
  private lastData = 0;
  private retryTimer?: number;

  constructor() {
    this.subscribe(HEARTBEAT, () => {});
    this.connect();
    window.setInterval(() => this.checkAlive(), CHECK_EVERY);
    window.addEventListener('offline', () => this.drop());
    window.addEventListener('online', () => {
      if (!this.socket) this.connect();
    });
  }

  /** An unknown coin makes Hyperliquid close the whole connection, so pass only coins that it lists. */
  subscribe<T>(channel: Channel, onData: (data: T) => void): () => void {
    const subscriber: Subscriber = { channel, key: keyOf(channel), onData };
    if (!this.isShared(subscriber.key)) this.send({ method: 'subscribe', subscription: channel });
    this.subscribers.add(subscriber);
    return () => {
      if (this.subscribers.delete(subscriber) && !this.isShared(subscriber.key))
        this.send({ method: 'unsubscribe', subscription: channel });
    };
  }

  onStatus(listener: (status: FeedStatus) => void): () => void {
    this.listeners.add(listener);
    listener(this.status);
    return () => this.listeners.delete(listener);
  }

  private isShared(key: string): boolean {
    return [...this.subscribers].some((subscriber) => subscriber.key === key);
  }

  private setStatus(status: FeedStatus): void {
    if (status === this.status) return;
    this.status = status;
    for (const listener of this.listeners) listener(status);
  }

  private connect(): void {
    window.clearTimeout(this.retryTimer);
    const socket = new WebSocket(SOCKET_URL);
    this.socket = socket;
    this.connectedAt = this.lastData = Date.now();
    socket.onopen = () => {
      const channels = new Map([...this.subscribers].map(({ key, channel }) => [key, channel]));
      for (const channel of channels.values()) this.send({ method: 'subscribe', subscription: channel });
    };
    socket.onmessage = (event) => {
      // After a sleep, a message from before it can come first. It must not pass as a sign of life.
      this.checkAlive();
      if (socket === this.socket) this.receive(JSON.parse(event.data));
    };
    socket.onclose = () => {
      if (socket === this.socket) this.drop();
    };
  }

  private receive({ channel, data }: { channel: string; data: any }): void {
    if (channel === 'error') console.error('Hyperliquid refused a subscription:', data);
    if (channel !== 'candle' && channel !== 'activeAssetCtx') return;
    this.lastData = Date.now();
    this.setStatus('live');
    const key = keyOfMessage(channel, data);
    for (const subscriber of [...this.subscribers]) if (subscriber.key === key) subscriber.onData(data);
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
    if (this.socket && Math.abs(Date.now() - this.lastData) > DEAD_AFTER) this.drop();
  }

  private send(message: object): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }
}
