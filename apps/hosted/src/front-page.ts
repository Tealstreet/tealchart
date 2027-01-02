/** The front page. Its text is in the HTML. This adds live prices, and the chart last, because its code is large. */
import type { FeedStatus, MarketQuote } from './feed/types';
import { HyperliquidFeed } from './feed/hyperliquid';
import { formatPercent, formatPrice, formatUsd } from './format';
import { writeLink } from './link';
import './site/theme';

const SHOWN = 8;
const HOUR = 3_600_000;
const $ = (id: string) => document.getElementById(id)!;
const feed = new HyperliquidFeed();

/** A line through the closing prices of the last day, in a picture of 100 by 30. */
function createLine(closes: number[]): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 100 30');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  const lowest = Math.min(...closes);
  const range = Math.max(...closes) - lowest || 1;
  const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
  const points = closes.map((close, index) => `${(index / (closes.length - 1)) * 100},${29 - ((close - lowest) / range) * 28}`); // prettier-ignore
  line.setAttribute('points', points.join(' '));
  svg.append(line);
  return svg;
}

function createRow(market: MarketQuote): HTMLTableRowElement {
  const row = document.createElement('tr');
  const [name, day, price, change, volume] = Array.from({ length: 5 }, () => row.insertCell());
  const link = document.createElement('a');
  link.href = `/chart${writeLink([{ marketId: market.id, resolution: '60' }])}`;
  link.textContent = market.name;
  name.append(link);
  const show = (quote: Pick<MarketQuote, 'price' | 'dayChangePercent' | 'dayVolumeUsd'>) => {
    price.textContent = formatPrice(quote.price, market.priceDecimals);
    change.textContent = formatPercent(quote.dayChangePercent);
    change.dataset.direction = day.dataset.direction = quote.dayChangePercent < 0 ? 'down' : 'up';
    volume.textContent = formatUsd(quote.dayVolumeUsd);
    if (market.id === 'BTC') $('front-price').textContent = price.textContent;
  };
  show(market);
  feed.followQuote(market, show);
  feed.loadCandles(market, '1h', { from: Date.now() - 24 * HOUR }).then(
    (candles) => {
      if (candles.length > 1) day.append(createLine(candles.map(({ close }) => close)));
    },
    // The row says the same in numbers.
    () => {},
  );
  return row;
}

async function showMarkets(): Promise<void> {
  try {
    const markets = (await feed.loadOwnPerps()).sort((a, b) => b.dayVolumeUsd - a.dayVolumeUsd).slice(0, SHOWN);
    $('front-markets')
      .querySelector('tbody')!
      .replaceChildren(...markets.map(createRow));
    $('front-markets').hidden = false;
    $('front-message').hidden = true;
  } catch (error) {
    $('front-message').textContent = `The prices did not load. ${error instanceof Error ? error.message : error}`;
  }
}

feed.onStatus((status: FeedStatus) => {
  $('front-markets').dataset.feed = status;
});
await showMarkets();
// Separate, so that text and prices do not wait for it.
const { showFrontChart } = await import('./front-chart');
showFrontChart($('front-chart'), feed);
