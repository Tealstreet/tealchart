/** Answers the page in place of OKX, in the form of its recorded answers. */
const HOUR = 3_600_000;

export class FakeOkx {
  price = 60_000;
  /** Answers like an exchange that does not serve the visitor's country. */
  isRefusing = false;
  loads = 0;

  async install(context) {
    await context.route('https://www.okx.com/api/v5/**', (route) => {
      this.loads++;
      if (this.isRefusing) return route.fulfill({ status: 451 });
      const url = new URL(route.request().url());
      const isPerp = url.searchParams.get('instType') === 'SWAP';
      const instId = isPerp ? 'BTC-USDT-SWAP' : 'BTC-USDT';
      const ticker = { instId, last: `${this.price}`, open24h: '50000', volCcy24h: '1000' };
      const data = {
        instruments: [{ instId, tickSz: '0.1', state: 'live' }],
        tickers: [ticker],
        'history-candles': url.searchParams.has('after') ? [] : [0, 1, 2, 3, 4].map((back) => this.#candle(back)),
      }[url.pathname.split('/').at(-1)];
      return route.fulfill({ json: { code: '0', msg: '', data } });
    });
    await context.routeWebSocket('wss://ws.okx.com/ws/v5/business', (socket) => {
      let channel;
      const timer = setInterval(
        () => channel && socket.send(JSON.stringify({ arg: channel, data: [this.#candle(0)] })),
        250,
      );
      socket.onMessage((text) => {
        if (text === 'ping') return socket.send('pong');
        const { op, args } = JSON.parse(text);
        channel = op === 'subscribe' ? args[0] : undefined;
      });
      socket.onClose(() => clearInterval(timer));
    });
  }

  #candle(back) {
    const time = (Math.floor(Date.now() / HOUR) - back) * HOUR;
    return [`${time}`, '59000', '61000', '58000', `${this.price - back}`, '100', '1', '60000', back ? '1' : '0'];
  }
}
