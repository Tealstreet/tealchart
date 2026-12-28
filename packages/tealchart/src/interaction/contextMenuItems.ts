import type { ContextMenuCallback, ContextMenuItem } from '../types';

/** A row the chart itself adds. It has no `position`: that is the host's choice, made relative to these rows. */
export type BuiltInContextMenuItem = Omit<ContextMenuItem, 'position'>;

/** Asked on every open, so a row can reflect current state. Null leaves the row out. */
export type BuiltInContextMenuItemProvider = (unixTime: number, price: number) => BuiltInContextMenuItem | null;

/**
 * The chart menu: the host's rows with the chart's own among them. `position` is
 * TradingView's - 'top' rows go above the built-ins, 'bottom' rows below - and
 * each group keeps the order it was registered in.
 */
export function composeContextMenuItems(
  hostItems: readonly ContextMenuItem[],
  builtInItems: readonly BuiltInContextMenuItem[],
): ContextMenuItem[] {
  return [
    ...hostItems.filter((item) => item.position !== 'bottom'),
    ...builtInItems.map((item): ContextMenuItem => ({ ...item, position: 'bottom' })),
    ...hostItems.filter((item) => item.position === 'bottom'),
  ];
}

/**
 * Extends a host's menu with the chart's rows. No host menu means no menu at
 * all: a callback here is what makes ChartCore draw the "+" button.
 */
export function withBuiltInContextMenuItems(
  hostCallback: ContextMenuCallback | null,
  providers: readonly BuiltInContextMenuItemProvider[],
): ContextMenuCallback | undefined {
  if (!hostCallback) return undefined;
  return (unixTime, price) =>
    composeContextMenuItems(
      hostCallback(unixTime, price) ?? [],
      providers.map((provide) => provide(unixTime, price)).filter((item) => item !== null),
    );
}
