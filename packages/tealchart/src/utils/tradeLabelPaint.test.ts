import { describe, expect, it } from 'vitest';

import { DEFAULT_TRADE_LINE_LABEL_COLOR } from '../constants';
import { buildNativeTradeLineGeometry } from '../mobile/utils/tradeLineLayout';
import { getTealchartApiLineRenderSnapshot, TealchartApi } from '../TealchartApi';
import { DARK_CHART_THEME, LIGHT_CHART_THEME } from '../theme';
import { buildLastTradePriceLine } from './buildLastTradePriceLine';
import { getContrastRatio, parseColorChannels, tintOver, withColorAlpha } from './colorAlpha';
import { resolvePriceAxisTagStyle } from './priceAxisTagStyle';
import { resolveTradeLabelPaint, TRADE_LABEL_MIN_TEXT_CONTRAST } from './tradeLabelPaint';
import { collectTradeLineEdgeMarkers } from './tradeLineEdgeMarker';
import { orderLineToPriceLine, paintOutlinePriceTag, positionLineToPriceLine } from './tradingPriceLines';

const light = LIGHT_CHART_THEME.renderOptions;
const dark = DARK_CHART_THEME.renderOptions;
const seenOn = (box: string, chart: string) => tintOver(withColorAlpha(chart, 1), box, parseColorChannels(box)!.alpha);

describe('resolveTradeLabelPaint', () => {
  it.each([
    ['buy', light.upColor!],
    ['sell', light.downColor!],
    ['default buy', '#0ba7da'],
    ['default sell', '#fa6b67'],
    ['white', '#ffffff'],
  ])('makes %s text readable on a light chart, plain and tinted', (_name, color) => {
    for (const tint of [undefined, { color, ratio: 0.18 }]) {
      const paint = resolveTradeLabelPaint(DEFAULT_TRADE_LINE_LABEL_COLOR, light.backgroundColor, tint);
      const box = seenOn(paint.backgroundColor, light.backgroundColor!);
      expect(getContrastRatio(paint.ink(color), box)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('darkens text no further than it needs', () => {
    const paint = resolveTradeLabelPaint(DEFAULT_TRADE_LINE_LABEL_COLOR, '#ffffff');
    expect(paint.ink('#8b0000')).toBe('#8b0000');
    expect(getContrastRatio(paint.ink(light.upColor!), '#ffffff')).toBeLessThan(4.8);
  });

  it.each([dark.backgroundColor, '#000000', '#5a5a5a', undefined, 'var(--host-background)'])(
    'paints exactly as before on %s',
    (background) => {
      const paint = resolveTradeLabelPaint(DEFAULT_TRADE_LINE_LABEL_COLOR, background);
      expect(paint.backgroundColor).toBe(DEFAULT_TRADE_LINE_LABEL_COLOR);
      expect(paint.ink('#0f9d6b')).toBe('#0f9d6b');
      const tinted = resolveTradeLabelPaint(DEFAULT_TRADE_LINE_LABEL_COLOR, background, {
        color: '#f6465d',
        ratio: 0.18,
      });
      expect(tinted.backgroundColor).toBe(tintOver(DEFAULT_TRADE_LINE_LABEL_COLOR, '#f6465d', 0.18));
    },
  );

  it('leaves a box the host chose, and its text, alone', () => {
    const paint = resolveTradeLabelPaint('#102030', '#ffffff');
    expect(paint.backgroundColor).toBe('#102030');
    expect(paint.ink('#f0f0f0')).toBe('#f0f0f0');
  });
});

describe('order, position and last-price labels as the chart paints them', () => {
  const format = (price: number) => price.toFixed(2);

  async function lines(sideColor: (side: 'buy' | 'sell') => string) {
    const api = new TealchartApi('BTCUSDT', '15');
    const order = await api.createOrderLine();
    order
      .setPrice(100)
      .setText('Sell Limit')
      .setQuantity('2')
      .setLineColor(sideColor('sell'))
      .onCancel(() => {});
    order.setBrackets({ takeProfit: 90, stopLoss: 110 }).setEdgeMarkerText('Stop 110');
    // Hosts theme a line by its colours; the boxes stay the chart's own.
    order
      .setBodyTextColor(sideColor('sell'))
      .setQuantityTextColor(sideColor('sell'))
      .setCancelButtonIconColor(sideColor('sell'));
    const position = await api.createPositionLine();
    position.setPrice(100).setText('Long').setQuantity('2').setLineColor(sideColor('buy'));
    position
      .setBodyTextColor(sideColor('buy'))
      .setPnl('+$1.33')
      .setProfitState('positive')
      .onClose(() => {})
      .onReverse(() => {});
    position.setBrackets({ takeProfit: 110, stopLoss: 90 });
    return getTealchartApiLineRenderSnapshot(api);
  }

  /** Every box and text on web and native; a position's filled size box is the host's colour, not ours. */
  async function painted(theme: typeof light, chartBackgroundColor: string | undefined) {
    const snapshot = await lines((side) => (side === 'buy' ? theme.upColor! : theme.downColor!));
    const [order, position] = [snapshot.orderLines[0], snapshot.positionLines[0]];
    const web = [
      orderLineToPriceLine(order, format, theme.upColor!, chartBackgroundColor),
      positionLineToPriceLine(position, format, theme.upColor!, theme.downColor!, chartBackgroundColor),
    ];
    const lastPrice = buildLastTradePriceLine({
      latestBar: { time: 0, open: 1, high: 1, low: 1, close: 1, volume: 1 },
      interval: '15',
      upColor: theme.upColor,
    })!;
    const tag = resolvePriceAxisTagStyle({
      type: 'price',
      color: lastPrice.color,
      label: paintOutlinePriceTag(lastPrice, chartBackgroundColor).label,
    });
    const native = [order, position].map((line) =>
      buildNativeTradeLineGeometry({
        line,
        chartBackgroundColor,
        dimensions: { width: 800, height: 400, margins: { top: 0, right: 80, bottom: 20, left: 0 } },
        pricePrecision: 0.01,
        textWidth: (text) => text.length * 7,
        smallTextWidth: (text) => text.length * 6,
        positiveColor: theme.upColor!,
        negativeColor: theme.downColor!,
      }),
    );
    const boxes = [
      ...web.flatMap(({ chartLabel, label }) => [...chartLabel!.segments, ...(chartLabel!.buttons ?? []), label]),
      ...collectTradeLineEdgeMarkers([order], chartBackgroundColor),
      ...native.flatMap(({ segments, buttons, tagColors }) => [...segments, ...buttons, tagColors]),
      tag,
    ].map((box) => ({
      box: box.backgroundColor!,
      text: 'iconColor' in box ? (box as { iconColor: string }).iconColor : (box as { textColor: string }).textColor,
    }));
    return boxes.filter(({ box }) => box !== position.quantityBackgroundColor);
  }

  it('reads at 4.5:1 or better everywhere on the light theme', async () => {
    const boxes = await painted(light, light.backgroundColor);
    expect(boxes.length).toBeGreaterThan(20);
    const tooFaint = boxes.filter(
      ({ box, text }) =>
        !(getContrastRatio(text, seenOn(box, light.backgroundColor!)) >= TRADE_LABEL_MIN_TEXT_CONTRAST),
    );
    expect(tooFaint).toEqual([]);
  });

  it('is unchanged on the dark theme', async () => {
    expect(await painted(dark, dark.backgroundColor)).toEqual(await painted(dark, undefined));
  });
});
