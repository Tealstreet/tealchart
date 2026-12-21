import type { Bar, PriceLine } from '../types';

import { DEFAULT_BUY_CANDLE_COLOR, DEFAULT_SELL_CANDLE_COLOR } from '../constants';
import { formatPriceWithPrecision } from '../state/chartState';
import { barCloseTimeMs } from './intervalMs';
import { formatPriceByMagnitude } from './priceFormatters';

interface BuildLastTradePriceLineOptions {
  latestBar: Bar | null | undefined;
  interval: string;
  closeTimeMs?: (barTimeMs: number) => number;
  pricePrecision?: number;
  upColor?: string;
  downColor?: string;
  renderLineOnCanvas?: boolean;
  showAxisTag?: boolean;
}

function formatLastTradePrice(price: number, pricePrecision?: number): string {
  if (pricePrecision && pricePrecision > 0) {
    return formatPriceWithPrecision(price, pricePrecision);
  }

  return formatPriceByMagnitude(price);
}

export function buildLastTradePriceLine({
  latestBar,
  interval,
  closeTimeMs = (barTimeMs) => barCloseTimeMs(interval, barTimeMs),
  pricePrecision,
  upColor = DEFAULT_BUY_CANDLE_COLOR,
  downColor = DEFAULT_SELL_CANDLE_COLOR,
  renderLineOnCanvas = true,
  showAxisTag,
}: BuildLastTradePriceLineOptions): PriceLine | null {
  if (!latestBar) {
    return null;
  }

  const barTimeMs = latestBar.time < 1e12 ? latestBar.time * 1000 : latestBar.time;
  const barCloseTime = closeTimeMs(barTimeMs);

  return {
    id: 'last-trade',
    price: latestBar.close,
    lineStyle: 'dotted',
    color: latestBar.close >= latestBar.open ? upColor : downColor,
    label: {
      primaryText: formatLastTradePrice(latestBar.close, pricePrecision),
    },
    type: 'price',
    renderLineOnCanvas,
    showAxisTag,
    countdownToTime: barCloseTime,
    countdownThenTime: closeTimeMs(barCloseTime),
  };
}
