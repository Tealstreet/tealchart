/** The exchanges of the app. What each one may reach is in `public/_headers`. */
import { Exchanges } from './exchanges';
import { HyperliquidFeed } from './hyperliquid';
import { createLazyFeed } from './lazy-feed';

export const createExchanges = () =>
  new Exchanges({
    HYPERLIQUID: () => new HyperliquidFeed(),
    OKX: () =>
      createLazyFeed(
        {
          id: 'OKX',
          name: 'OKX',
          intervals: ['1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '6h', '12h', '1d', '3d', '1w', '1M'],
        },
        async () => new (await import('./okx')).OkxConnector(),
      ),
    BITGET: () =>
      createLazyFeed(
        {
          id: 'BITGET',
          name: 'Bitget',
          intervals: ['1m', '3m', '5m', '15m', '30m', '1h', '4h', '6h', '12h', '1d', '3d', '1w', '1M'],
        },
        async () => new (await import('./bitget')).BitgetConnector(),
      ),
    BINANCE: () =>
      createLazyFeed(
        {
          id: 'BINANCE',
          name: 'Binance',
          intervals: ['1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '6h', '8h', '12h', '1d', '3d', '1w', '1M'],
        },
        async () => new (await import('./binance')).BinanceConnector(),
      ),
  });
