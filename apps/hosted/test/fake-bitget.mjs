/** Answers the page in place of Bitget, in the form of its recorded answers. */
const HOUR = 3_600_000;

export class FakeBitget {
  price = 70_000;

  async install(context) {
    await context.route('https://api.bitget.com/api/v2/**', (route) => {
      const url = new URL(route.request().url());
      const isUsdc = url.searchParams.get('productType') === 'USDC-FUTURES';
      const symbol = isUsdc ? 'BTCPERP' : 'BTCUSDT';
      const coins = { symbol, baseCoin: 'BTC', quoteCoin: isUsdc ? 'USDC' : 'USDT' };
      const data = {
        contracts: [{ ...coins, pricePlace: '1', symbolStatus: 'normal' }],
        symbols: [{ ...coins, pricePrecision: '2', status: 'online' }],
        tickers: [{ ...this.#ticker(), symbol, usdtVolume: '4000000' }],
        candles: [4, 3, 2, 1, 0].map((back) => this.#candle(back)),
        'history-candles': [],
      }[url.pathname.split('/').at(-1)];
      return route.fulfill({ json: { code: '00000', msg: 'success', data } });
    });
    await context.routeWebSocket('wss://ws.bitget.com/v2/ws/public', (socket) => {
      const channels = new Map();
      const timer = setInterval(() => {
        for (const arg of channels.values()) {
          const data = arg.channel === 'ticker' ? [{ ...this.#ticker(), instId: arg.instId }] : [this.#candle(0)];
          socket.send(JSON.stringify({ action: 'update', arg, data }));
        }
      }, 250);
      socket.onMessage((text) => {
        if (text === 'ping') return socket.send('pong');
        const { op, args } = JSON.parse(text);
        for (const arg of args) {
          if (op === 'subscribe') channels.set(JSON.stringify(arg), arg);
          else channels.delete(JSON.stringify(arg));
        }
      });
      socket.onClose(() => clearInterval(timer));
    });
  }

  #ticker() {
    return { lastPr: `${this.price}`, change24h: '0.05', quoteVolume: '4000000' };
  }

  #candle(back) {
    const time = (Math.floor(Date.now() / HOUR) - back) * HOUR;
    return [`${time}`, '69000', '71000', '68000', `${this.price - back}`, '100', '7000000'];
  }
}
