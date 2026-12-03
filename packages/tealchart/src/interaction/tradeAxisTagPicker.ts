import type { ContextMenuItem } from '../types';

export const TRADE_AXIS_TAG_OVERFLOW_MENU_LABEL = 'Orders at the axis edge';

export interface TradeAxisTagPickerRow {
  id: string;
  label: string;
  priceText: string;
  ownerId?: string;
  disabled?: boolean;
}

/** Platform adapters supply identity and text; every row selects its current owner. */
export function buildTradeAxisTagPickerItems(
  tagIds: readonly string[],
  rows: readonly TradeAxisTagPickerRow[],
  select: (ownerId: string) => void,
): ContextMenuItem[] {
  return tagIds.flatMap((id) => {
    const row = rows.find((candidate) => candidate.id === id);
    if (!row) return [];
    return [
      {
        position: 'top' as const,
        text: `${row.label} · ${row.priceText}`,
        enabled: !row.disabled,
        click: () => {
          if (!row.disabled) select(row.ownerId ?? row.id);
        },
      },
    ];
  });
}
