/** Answers the page in place of OKX, in the form of its recorded answers. */
const HOUR = 3_600_000;

export class FakeOkx {
  price = 60_000;
  /** Answers like an exchange that does not serve the visitor's country. */
  isRefusing = false;
  loads = 0;
  /** Each message that changes what the exchange sends. OKX allows 480 of them in an hour. */
  changes = [];

  async install(context) {
    await context.route('https://www.okx.com/api/v5/**', (route) => {
      this.loads++;
      if (this.isRefusing) return route.fulfill({ status: 451 });
      const url = new URL(route.request().url());
      const isPerp = url.searchParams.get('instType') === 'SWAP';
      const names = isPerp
        ? ['BTC-USDT-SWAP']
        : ['BTC-USDT', ...Array.from({ length: 150 }, (_, index) => `COIN${index}-USDT`)];
      const data = {
        instruments: names.map((instId) => ({ instId, tickSz: '0.1', state: 'live' })),
        tickers: names.map((instId) => this.#ticker(instId)),
        'history-candles': url.searchParams.has('after') ? [] : [0, 1, 2, 3, 4].map((back) => this.#candle(back)),
      }[url.pathname.split('/').at(-1)];
      return route.fulfill({ json: { code: '0', msg: '', data } });
    });
    await context.routeWebSocket(/^wss:\/\/ws\.okx\.com\/ws\/v5\//, (socket) => {
      const channels = new Map();
      const timer = setInterval(() => {
        for (const arg of channels.values()) {
          const data = arg.channel === 'tickers' ? [this.#ticker(arg.instId)] : [this.#candle(0)];
          socket.send(JSON.stringify({ arg, data }));
        }
      }, 250);
      socket.onMessage((text) => {
        if (text === 'ping') return socket.send('pong');
        const { op, args } = JSON.parse(text);
        this.changes.push({ op, channels: args.length });
        for (const arg of args) {
          if (op === 'subscribe') channels.set(JSON.stringify(arg), arg);
          else channels.delete(JSON.stringify(arg));
        }
      });
      socket.onClose(() => clearInterval(timer));
    });
  }

  #ticker(instId) {
    return { instId, last: `${this.price}`, open24h: '50000', volCcy24h: '1000' };
  }

  #candle(back) {
    const time = (Math.floor(Date.now() / HOUR) - back) * HOUR;
    return [`${time}`, '59000', '61000', '58000', `${this.price - back}`, '100', '1', '60000', back ? '1' : '0'];
  }
}
