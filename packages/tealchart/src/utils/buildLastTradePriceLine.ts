import type { Bar, PriceLine } from '../types';

import { DEFAULT_BUY_CANDLE_COLOR, DEFAULT_SELL_CANDLE_COLOR } from '../constants';
import { formatPriceWithPrecision } from '../state/chartState';
import { formatPriceByMagnitude } from './priceFormatters';
import { barCloseTimeMs } from './intervalMs';

interface BuildLastTradePriceLineOptions {
  latestBar: Bar | null | undefined;
  interval: string;
  resampledBarCloseTime?: (barOpenMs: number) => number;
  /** How far the host's time is ahead of the device's clock, which the countdown is drawn by. */
  clockOffsetMs?: number;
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
  resampledBarCloseTime,
  clockOffsetMs = 0,
  pricePrecision,
  upColor = DEFAULT_BUY_CANDLE_COLOR,
  downColor = DEFAULT_SELL_CANDLE_COLOR,
  renderLineOnCanvas = true,
  showAxisTag,
}: BuildLastTradePriceLineOptions): PriceLine | null {
  if (!latestBar) {
    return null;
  }

  const barTimeMs = !resampledBarCloseTime && latestBar.time < 1e12 ? latestBar.time * 1000 : latestBar.time;
  const getBarCloseTime = resampledBarCloseTime ?? ((barOpenMs) => barCloseTimeMs(interval, barOpenMs));
  const barCloseTime = getBarCloseTime(barTimeMs);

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
    countdownToTime: barCloseTime - clockOffsetMs,
    countdownThenTime: getBarCloseTime(barCloseTime) - clockOffsetMs,
  };
}
