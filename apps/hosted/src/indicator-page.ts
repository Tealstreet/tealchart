/** The page of one indicator. Everything to read is in the HTML. This adds the live chart with the indicator in it. */
import { HyperliquidFeed } from './feed/hyperliquid';
import './site/theme';

const place = document.getElementById('front-chart')!;
const { showFrontChart } = await import('./front-chart');
await showFrontChart(place, new HyperliquidFeed()).addIndicator(place.dataset.indicator!);
