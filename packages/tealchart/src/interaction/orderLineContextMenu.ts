import type { ContextMenuItem, OrderLineContextMenuItem, OrderLineRenderData, PositionLineRenderData } from '../types';

/** Read by screen readers as the menu's name, on web and native alike. */
export const ORDER_LINE_CONTEXT_MENU_LABEL = 'Order actions';
export const POSITION_LINE_CONTEXT_MENU_LABEL = 'Position actions';

type TradingLineMenuData = OrderLineRenderData | PositionLineRenderData;

/**
 * What the line's menu would show, or nothing when it has no menu: a line needs
 * both items and a click callback. A line whose OEMS action is still pending
 * (a cancel in flight, say) has none either, so the menu cannot race it.
 */
export function getOrderLineContextMenuItems(
  line: TradingLineMenuData | null | undefined,
): readonly OrderLineContextMenuItem[] {
  if (!line?.callbacks?.onContextMenuItemClick || line.actionState?.isPending) return [];
  return line.contextMenuItems ?? [];
}

export function hasOrderLineContextMenu(line: TradingLineMenuData | null | undefined): boolean {
  return getOrderLineContextMenuItems(line).length > 0;
}

/**
 * The line's items as rows of the chart's generic menu.
 *
 * A click re-reads the line through `resolveLine` rather than trusting the one
 * the menu opened with: if the order filled, went pending, or dropped that item
 * while the menu was up, the click does nothing.
 */
export function buildOrderLineContextMenuItems(
  line: TradingLineMenuData,
  anchor: { anchorX: number; anchorY: number },
  resolveLine: () => TradingLineMenuData | null | undefined,
): ContextMenuItem[] {
  return getOrderLineContextMenuItems(line).map(({ id: itemId, text, enabled }) => ({
    position: 'top',
    text,
    enabled: enabled !== false,
    // The id is captured with the row it labels; a row never reports another item's id.
    click: () => {
      const current = resolveLine();
      const currentItem = getOrderLineContextMenuItems(current).find((candidate) => candidate.id === itemId);
      if (!current || !currentItem || currentItem.enabled === false) return;
      current.callbacks?.onContextMenuItemClick?.({ itemId, ...anchor });
    },
  }));
}
