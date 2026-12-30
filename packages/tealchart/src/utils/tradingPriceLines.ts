import type { OrderLineRenderData, PositionLineRenderData, PriceLine } from '../types';

import { DEFAULT_TRADE_LINE_LABEL_COLOR } from '../constants';
import { resolveTradeLabelPaint } from './tradeLabelPaint';
import { resolveOrderTradeLineLabel, resolvePositionTradeLineLabel } from './tradeLineLabel';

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
  const tag = resolveTradeLabelPaint(order.bodyBackgroundColor, chartBackgroundColor);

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
      backgroundColor: tag.backgroundColor,
      textColor: tag.ink(order.bodyTextColor),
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
  const tag = resolveTradeLabelPaint(position.bodyBackgroundColor, chartBackgroundColor);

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
      backgroundColor: tag.backgroundColor,
      textColor: tag.ink(position.bodyTextColor),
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
  const tag = resolveTradeLabelPaint(DEFAULT_TRADE_LINE_LABEL_COLOR, chartBackgroundColor);
  if (tag.backgroundColor === DEFAULT_TRADE_LINE_LABEL_COLOR) return line;
  return {
    ...line,
    label: {
      ...line.label,
      outlineBackgroundColor: tag.backgroundColor,
      outlineTextColor: tag.ink(line.label.textColor ?? line.color),
    },
  };
}
