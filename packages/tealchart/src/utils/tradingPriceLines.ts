import type { OrderLineRenderData, PositionLineRenderData, PriceLine } from '../types';
import type { TradeLabelPaint } from './tradeLabelPaint';

import { DEFAULT_TRADE_LINE_LABEL_COLOR } from '../constants';
import { resolveTradeLabelPaint } from './tradeLabelPaint';
import { resolveOrderTradeLineLabel, resolvePositionTradeLineLabel } from './tradeLineLabel';

/** On a light chart, what an outlined tag is painted in; also the web "+N" tag, which borrows its first line's label. */
function outlineColors(givenBox: string, tag: TradeLabelPaint) {
  return tag.backgroundColor === givenBox
    ? {}
    : { outlineBackgroundColor: tag.backgroundColor, outlineTextColor: tag.textColor };
}

export function orderLineToPriceLine(
  order: OrderLineRenderData,
  formatPrice: (price: number) => string,
  positiveColor: string,
  chartBackgroundColor?: string,
): PriceLine {
  const lineStyleMap: Record<number, 'solid' | 'dashed' | 'dotted'> = {
    0: 'solid',
    1: 'dotted',
    2: 'dashed',
    3: 'dashed',
    4: 'dashed',
  };
  const chartLabel = resolveOrderTradeLineLabel(order, positiveColor, chartBackgroundColor);
  const tag = resolveTradeLabelPaint({
    backgroundColor: order.bodyBackgroundColor,
    textColor: order.bodyTextColor,
    chartBackgroundColor,
  });

  return {
    id: order.id,
    price: order.price,
    lineStyle: lineStyleMap[order.lineStyle] || 'dashed',
    color: order.lineColor,
    type: 'order',
    lineLength: order.lineLength,
    lineLengthUnit: order.lineLengthUnit,
    extendLeft: order.extendLeft,
    lineWidth: order.lineWidth,
    priority: order.cancelAsSubmit ? 60 : 50,
    draggable: order.editable,
    label: {
      primaryText: formatPrice(order.price),
      ...tag,
      ...outlineColors(order.bodyBackgroundColor, tag),
    },
    chartLabel,
    orderId: order.orderId,
    partialEnabled: order.partialEnabled,
    partialPercents: order.partialPercents,
    brackets: order.brackets,
    bracketsEditable: order.bracketsEditable,
    actionState: order.actionState,
    callbacks: order.callbacks,
  };
}

/**
 * Convert PositionLineRenderData to PriceLine
 */
export function positionLineToPriceLine(
  position: PositionLineRenderData,
  formatPrice: (price: number) => string,
  positiveColor: string,
  negativeColor: string,
  chartBackgroundColor?: string,
): PriceLine {
  const lineStyleMap: Record<number, 'solid' | 'dashed' | 'dotted'> = {
    0: 'solid',
    1: 'dotted',
    2: 'dashed',
    3: 'dashed',
    4: 'dashed',
  };

  const chartLabel = resolvePositionTradeLineLabel(position, positiveColor, negativeColor, chartBackgroundColor);
  const tag = resolveTradeLabelPaint({
    backgroundColor: position.bodyBackgroundColor,
    textColor: position.bodyTextColor,
    chartBackgroundColor,
  });

  return {
    id: position.id,
    price: position.price,
    lineStyle: lineStyleMap[position.lineStyle] || 'solid',
    color: position.lineColor,
    type: 'position',
    lineLength: position.lineLength,
    lineLengthUnit: position.lineLengthUnit,
    extendLeft: position.extendLeft,
    lineWidth: position.lineWidth,
    priority: 75,
    draggable: false,
    label: {
      primaryText: formatPrice(position.price),
      ...tag,
      ...outlineColors(position.bodyBackgroundColor, tag),
    },
    chartLabel,
    positionId: position.positionId,
    partialEnabled: position.partialEnabled,
    partialPercents: position.partialPercents,
    positionData: position.positionData ?? undefined,
    brackets: position.brackets,
    actionState: position.actionState,
    callbacks: position.callbacks,
  };
}

/** An outlined price tag, such as the last price, painted for the chart it is on. A filled tag has its own colours. */
export function paintOutlinePriceTag<TLine extends PriceLine>(
  line: TLine,
  chartBackgroundColor: string | undefined,
): TLine {
  if ((line.type !== undefined && line.type !== 'price') || line.label.filled) return line;
  const tag = resolveTradeLabelPaint({
    backgroundColor: DEFAULT_TRADE_LINE_LABEL_COLOR,
    textColor: line.label.textColor ?? line.color,
    chartBackgroundColor,
  });
  if (tag.backgroundColor === DEFAULT_TRADE_LINE_LABEL_COLOR) return line;
  return { ...line, label: { ...line.label, ...outlineColors(DEFAULT_TRADE_LINE_LABEL_COLOR, tag) } };
}
