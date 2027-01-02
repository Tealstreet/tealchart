/** Answers the page in place of Hyperliquid, so that the test does not depend on a server or on what is traded. */
const HOUR = 3_600_000;
const LENGTHS = { '1m': HOUR / 60, '1h': HOUR, '1d': 24 * HOUR };

const stats = (price) => ({ markPx: price, midPx: price, prevDayPx: '100', dayNtlVlm: '5000000' });
const ANSWERS = {
  metaAndAssetCtxs: ({ dex }) =>
    dex
      ? [{ universe: [{ name: `${dex}:GOLD`, szDecimals: 2 }] }, [stats('4000')]]
      : [
          {
            universe: [
              { name: 'BTC', szDecimals: 5 },
              { name: 'ETH', szDecimals: 4 },
              { name: 'OLD', szDecimals: 1, isDelisted: true },
            ],
          },
          [stats('50000'), stats('2500'), stats('1')],
        ],
  perpDexs: () => [null, { name: 'xyz' }],
  spotMetaAndAssetCtxs: () => [
    {
      universe: [{ name: '@1', tokens: [1, 0] }],
      tokens: [
        { name: 'USDC', index: 0, szDecimals: 8 },
        { name: 'HYPE', index: 1, szDecimals: 2 },
      ],
    },
    [{ ...stats('25'), coin: '@1' }],
  ],
};

export class FakeExchange {
  prices = { BTC: 50_000, ETH: 2_500, SOL: 80, HYPE: 30, 'xyz:GOLD': 4_000, '@1': 25 };
  /** While true, the exchange takes no connections. */
  isDown = false;
  /** This venue answers with an error. */
  brokenVenue;
  requests = [];
  #sockets = new Map();

  async install(context) {
    await context.route('https://api.hyperliquid.xyz/info', (route) => {
      if (this.isDown) return route.abort();
      const body = route.request().postDataJSON();
      this.requests.push(body);
      if (body.dex && body.dex === this.brokenVenue) return route.fulfill({ status: 500 });
      return route.fulfill({
        json: body.type === 'candleSnapshot' ? this.#history(body.req) : ANSWERS[body.type](body),
      });
    });
    await context.routeWebSocket('wss://api.hyperliquid.xyz/ws', (socket) => {
      if (this.isDown) return void socket.close();
      const subscriptions = new Map();
      this.#sockets.set(socket, subscriptions);
      socket.onMessage((text) => {
        const { method, subscription } = JSON.parse(text);
        // Like Hyperliquid, which closes the whole connection for a coin that it does not know.
        if (!(subscription.coin in this.prices)) return void this.#close(socket);
        if (method === 'subscribe') subscriptions.set(JSON.stringify(subscription), subscription);
        else subscriptions.delete(JSON.stringify(subscription));
      });
      socket.onClose(() => this.#sockets.delete(socket));
    });
    this.timer ??= setInterval(() => this.#send(), 250);
  }

  get connections() {
    return this.#sockets.size;
  }

  stop() {
    clearInterval(this.timer);
  }

  async cut() {
    this.isDown = true;
    await Promise.all([...this.#sockets.keys()].map((socket) => socket.close()));
    this.#sockets.clear();
  }

  async #close(socket) {
    this.#sockets.delete(socket);
    await socket.close();
  }

  restore() {
    this.isDown = false;
  }

  #send() {
    for (const [socket, subscriptions] of this.#sockets) {
      for (const { type, coin, interval } of subscriptions.values()) {
        const data =
          type === 'candle' ? this.#candle(coin, interval, 0) : { coin, ctx: stats(String(this.prices[coin])) };
        socket.send(JSON.stringify({ channel: type, data }));
      }
    }
  }

  /** The candle that is `back` candles before the newest one. */
  #candle(coin, interval, back) {
    const length = LENGTHS[interval];
    const t = (Math.floor(Date.now() / length) - back) * length;
    const wave = (n) => this.prices[coin] * (1 + 0.02 * Math.sin(n / 5));
    const [o, c] = back ? [wave(back + 1), wave(back)] : [wave(1), this.prices[coin]];
    return {
      t,
      T: t + length - 1,
      s: coin,
      i: interval,
      o: `${o}`,
      c: `${c}`,
      h: `${Math.max(o, c) * 1.003}`,
      l: `${Math.min(o, c) * 0.997}`,
      v: `${10 + (back % 7)}`,
      n: 5,
    };
  }

  #history({ coin, interval, startTime, endTime = Infinity }) {
    return Array.from({ length: 1_000 }, (_, index) => this.#candle(coin, interval, 999 - index)).filter(
      ({ t }) => t >= startTime && t <= endTime,
    );
  }
}
