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

const onDefaultBox = (
  textColor: string,
  chartBackgroundColor: string | undefined,
  tint?: { color: string; ratio: number },
) => resolveTradeLabelPaint({ backgroundColor: DEFAULT_TRADE_LINE_LABEL_COLOR, textColor, chartBackgroundColor, tint });

describe('resolveTradeLabelPaint', () => {
  it.each([
    ['buy', light.upColor!],
    ['sell', light.downColor!],
    ['default buy', '#0ba7da'],
    ['default sell', '#fa6b67'],
    ['white', '#ffffff'],
  ])('makes %s text readable on a light chart, plain and tinted', (_name, color) => {
    for (const tint of [undefined, { color, ratio: 0.18 }]) {
      const paint = onDefaultBox(color, light.backgroundColor, tint);
      const box = seenOn(paint.backgroundColor, light.backgroundColor!);
      expect(getContrastRatio(paint.textColor, box)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('darkens text no further than it needs, and keeps its fade', () => {
    expect(onDefaultBox('#8b0000', '#ffffff').textColor).toBe('#8b0000');
    expect(getContrastRatio(onDefaultBox(light.upColor!, '#ffffff').textColor, '#ffffff')).toBeLessThan(4.8);
    expect(parseColorChannels(onDefaultBox('rgba(15, 157, 107, 0.4)', '#ffffff').textColor)?.alpha).toBe(0.4);
  });

  it.each([
    ['the dark theme', dark.backgroundColor],
    ['black', '#000000'],
    ['mid grey', '#5a5a5a'],
    ['no background', undefined],
    ['a CSS variable', 'var(--host-background)'],
    ['a see-through white over a dark page', 'rgba(255, 255, 255, 0.05)'],
  ])('paints exactly as before on %s', (_name, background) => {
    expect(onDefaultBox('#0f9d6b', background)).toEqual({
      backgroundColor: DEFAULT_TRADE_LINE_LABEL_COLOR,
      textColor: '#0f9d6b',
    });
    expect(onDefaultBox('#f6465d', background, { color: '#f6465d', ratio: 0.18 })).toEqual({
      backgroundColor: tintOver(DEFAULT_TRADE_LINE_LABEL_COLOR, '#f6465d', 0.18),
      textColor: '#f6465d',
    });
  });

  it('leaves a box the host chose, and its text, alone', () => {
    const host = { backgroundColor: '#102030', textColor: '#f0f0f0' };
    expect(resolveTradeLabelPaint({ ...host, chartBackgroundColor: '#ffffff' })).toEqual(host);
  });

  it.each(['white', 'hsl(0 0% 100%)', 'rgb(255 255 255)'])(
    'keeps the dark box for text it cannot read: %s',
    (color) => {
      expect(onDefaultBox(color, '#ffffff')).toEqual({
        backgroundColor: DEFAULT_TRADE_LINE_LABEL_COLOR,
        textColor: color,
      });
    },
  );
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

  it('draws a native TP or SL drag in the same colours on a light chart as on a dark one', async () => {
    const snapshot = await lines((side) => (side === 'buy' ? light.upColor! : light.downColor!));
    const dragColors = (chartBackgroundColor: string) =>
      [snapshot.orderLines[0], snapshot.positionLines[0]].flatMap((line) =>
        buildNativeTradeLineGeometry({
          line,
          chartBackgroundColor,
          dimensions: { width: 800, height: 400, margins: { top: 0, right: 80, bottom: 20, left: 0 } },
          pricePrecision: 0.01,
          textWidth: (text) => text.length * 7,
          smallTextWidth: (text) => text.length * 6,
          positiveColor: light.upColor!,
          negativeColor: light.downColor!,
        }).actionZones.map(({ actionType, color, lineColor }) => ({ actionType, color, lineColor })),
      );
    expect(
      dragColors('#ffffff').filter(({ actionType }) => actionType === 'tp' || actionType === 'sl').length,
    ).toBeGreaterThan(3);
    expect(dragColors('#ffffff')).toEqual(dragColors('#16171a'));
  });
});
