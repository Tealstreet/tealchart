import type { OrderLineRenderData } from '../types';

/** What pressing a trade-line button does. The drawn symbol is derived from this and nothing else. */
export type TradeLineButtonAction = 'submit' | 'cancel' | 'close' | 'reverse' | 'tp' | 'sl';

/** A button that places orders is a check; a cross only ever cancels or removes (TEAL-1186). */
export const TRADE_LINE_ACTION_ICONS = {
  submit: '✓',
  cancel: '×',
  close: '×',
  reverse: '⇄',
  tp: 'TP',
  sl: 'SL',
} as const satisfies Record<TradeLineButtonAction, string>;

/** An order line's one inline button: a preview's submit (`setCancelAsSubmit`), else cancel. */
export function resolveOrderLineButtonAction(order: Pick<OrderLineRenderData, 'cancelAsSubmit'>): 'submit' | 'cancel' {
  return order.cancelAsSubmit ? 'submit' : 'cancel';
}

export function isTradeLineSubmitIcon(icon: string): boolean {
  return icon === TRADE_LINE_ACTION_ICONS.submit;
}

/** The check every renderer strokes: start, elbow, end. */
export function getTradeLineCheckIconPoints(
  centerX: number,
  centerY: number,
): [x1: number, y1: number, x2: number, y2: number, x3: number, y3: number] {
  return [centerX - 5, centerY, centerX - 2, centerY + 3, centerX + 5, centerY - 4];
}
