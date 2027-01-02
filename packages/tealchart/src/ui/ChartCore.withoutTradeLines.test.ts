// @vitest-environment jsdom
import type { Bar, OrderLineRenderData } from '../types';

import { createCanvas } from '@napi-rs/canvas';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { DIRTY } from '../rendering/RenderScheduler';
import { buildLastTradePriceLine } from '../utils/buildLastTradePriceLine';
import { ChartCore } from './ChartCore';

// As in the npm package, for an app that has not asked for order and position lines.
vi.mock('../interaction/tradeLineLayer', () => ({ getTradeLineLayer: () => null }));

const HOUR = 3_600_000;
const NOW = Date.UTC(2027, 0, 2, 12, 30);
const BARS: Bar[] = Array.from({ length: 20 }, (_, index) => ({
  time: NOW - HOUR / 2 - (19 - index) * HOUR,
  open: 100,
  high: 102,
  low: 98,
  close: 101,
  volume: 1,
}));

let core: ChartCore;
let texts: string[];

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  texts = [];
  const contexts = new WeakMap<HTMLCanvasElement, unknown>();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    if (!contexts.has(this)) {
      const context = createCanvas(600, 300).getContext('2d');
      context.drawImage = () => {};
      context.fillText = (text: string) => void texts.push(text);
      contexts.set(this, context);
    }
    return contexts.get(this) as never;
  });
  const container = document.body.appendChild(document.createElement('div'));
  core = new ChartCore({ container, width: 600, height: 300, interval: '60' });
  core.setBars(BARS);
  core.setViewport({ startTime: BARS[0].time, endTime: NOW + HOUR, priceMin: 95, priceMax: 105 });
  core.setPriceLines([
    {
      ...buildLastTradePriceLine({ latestBar: BARS.at(-1), interval: '60' })!,
      showAxisTag: true,
    },
  ]);
  vi.advanceTimersByTime(50);
});

afterEach(() => {
  core.dispose();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('draws the last price and its countdown on the canvas, and keeps the countdown going', () => {
  core.paint(DIRTY.FULL);
  expect(texts).toContain('101');
  expect(texts).toContain('29:59');

  texts = [];
  vi.advanceTimersByTime(3_050);
  expect(texts).toContain('29:56');

  core.dispose();
  texts = [];
  vi.advanceTimersByTime(3_000);
  expect(texts).toEqual([]);
});

it('says once what an order line needs', () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  core.setOrderLines([{ id: 'order_1' } as OrderLineRenderData]);
  core.setOrderLines([{ id: 'order_1' } as OrderLineRenderData]);
  expect(error).toHaveBeenCalledTimes(1);
  expect(error.mock.calls[0][0]).toContain('@tealstreet/tealchart/trade-lines');
});
