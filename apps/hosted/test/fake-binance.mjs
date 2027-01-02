/** Answers the page in place of Binance, in the form of its recorded answers. */
const HOUR = 3_600_000;

export class FakeBinance {
  price = 80_000;

  async install(context) {
    await context.route('https://data-api.binance.vision/api/v3/**', (route) => {
      const url = new URL(route.request().url());
      const filters = [{ filterType: 'PRICE_FILTER', tickSize: '0.01000000' }];
      const json = {
        exchangeInfo: { symbols: [{ symbol: 'BTCUSDT', baseAsset: 'BTC', quoteAsset: 'USDT', filters }] },
        '24hr': [{ symbol: 'BTCUSDT', openPrice: '75000', lastPrice: `${this.price}`, quoteVolume: '9000000' }],
        klines: url.searchParams.has('endTime') ? [] : [4, 3, 2, 1, 0].map((back) => Object.values(this.#candle(back))),
      }[url.pathname.split('/').at(-1)];
      return route.fulfill({ json });
    });
    await context.routeWebSocket('wss://data-stream.binance.vision/ws', (socket) => {
      const streams = new Set();
      const timer = setInterval(() => {
        for (const stream of streams) {
          const [name, kind] = stream.split('@');
          const s = name.toUpperCase();
          const event = kind.startsWith('kline_')
            ? { e: 'kline', s, k: { ...this.#candle(0), i: kind.slice(6) } }
            : { e: '24hrMiniTicker', s, c: `${this.price}`, o: '75000', q: '9000000' };
          socket.send(JSON.stringify(event));
        }
      }, 250);
      socket.onMessage((text) => {
        const { method, params = [], id } = JSON.parse(text);
        if (method === 'SUBSCRIBE') params.forEach((stream) => streams.add(stream));
        if (method === 'UNSUBSCRIBE') params.forEach((stream) => streams.delete(stream));
        socket.send(JSON.stringify({ result: method === 'LIST_SUBSCRIPTIONS' ? [...streams] : null, id }));
      });
      socket.onClose(() => clearInterval(timer));
    });
  }

  #candle(back) {
    const t = (Math.floor(Date.now() / HOUR) - back) * HOUR;
    return { t, o: '79000', h: '81000', l: '78000', c: `${this.price - back}`, v: '100' };
  }
}
