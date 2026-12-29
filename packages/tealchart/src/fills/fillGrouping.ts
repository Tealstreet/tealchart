import { parseResolution, resampleBucketStart } from '../core/ResolutionResampler';

/** One fill as a venue reports it. Times are epoch seconds. */
export interface FillInput<Side extends string = 'buy' | 'sell'> {
  /** Fills that share one are partial fills of a single order. */
  orderId?: string;
  side: Side;
  price: number;
  qty: number;
  timestamp: number;
  /** Omitted when the venue did not say. */
  maker?: boolean;
}

/** What one arrow stands for, beyond its price, side and size. Plain data: it crosses frame bridges. */
export interface FillMarkerData {
  /** Distinct orders, not partial fills. */
  orderCount: number;
  totalQty: number;
  /** Epoch seconds. The first fill is also the arrow's time. */
  firstTime: number;
  lastTime: number;
  /** Their sum is below `totalQty` when some fills did not say. */
  makerQty: number;
  takerQty: number;
  /**
   * Draws the arrow beyond its candle's wick, buys below and sells above, with a dash
   * in this colour at the price. Omitted, the arrow's tip points at the price.
   */
  outsideCandle?: { dashColor: string };
}

export interface FillGroup<Side extends string = 'buy' | 'sell'> extends FillMarkerData {
  side: Side;
  /** Size-weighted average price, where the arrow is planted. */
  price: number;
}

/**
 * Open time (epoch seconds) of the bar holding `time`, or undefined for a
 * resolution without fixed bars (ticks, ranges).
 */
export function fillBarStart(time: number, resolution: string): number | undefined {
  const parsed = parseResolution(resolution);
  return parsed ? resampleBucketStart(time * 1000, parsed) / 1000 : undefined;
}

function addToGroup<Side extends string>(groups: Map<string, FillGroup<Side>>, key: string, part: FillGroup<Side>) {
  const group = groups.get(key);
  if (!group) {
    groups.set(key, { ...part });
    return;
  }
  const totalQty = group.totalQty + part.totalQty;
  group.price = (group.price * group.totalQty + part.price * part.totalQty) / totalQty;
  group.totalQty = totalQty;
  group.orderCount += part.orderCount;
  group.firstTime = Math.min(group.firstTime, part.firstTime);
  group.lastTime = Math.max(group.lastTime, part.lastTime);
  group.makerQty += part.makerQty;
  group.takerQty += part.takerQty;
}

/**
 * One group per bar and side. Fills become orders first, and an order belongs to
 * the bar of its FIRST fill, so one that rests across bars stays a single arrow.
 * Fills without an order id count as one order per second and side. Keys are
 * stable while an order's first fill stays on the same bar.
 *
 * `perOrder` stops after the first step: one group per order, however many share a bar.
 */
export function groupFills<Side extends string>(
  fills: readonly FillInput<Side>[],
  resolution: string,
  { perOrder = false }: { perOrder?: boolean } = {},
): Map<string, FillGroup<Side>> {
  const orders = new Map<string, FillGroup<Side>>();
  for (const { orderId, side, price, qty, timestamp, maker } of fills) {
    if (!(qty > 0)) continue;
    addToGroup(orders, orderId ? `o:${orderId}` : `t:${Math.floor(timestamp)}:${side}`, {
      side,
      price,
      orderCount: 1,
      totalQty: qty,
      firstTime: timestamp,
      lastTime: timestamp,
      makerQty: maker === true ? qty : 0,
      takerQty: maker === false ? qty : 0,
    });
  }
  // Its partial fills were added up above.
  for (const order of orders.values()) order.orderCount = 1;
  if (perOrder) return orders;
  const bars = new Map<string, FillGroup<Side>>();
  for (const [key, order] of orders) {
    const bar = fillBarStart(order.firstTime, resolution);
    addToGroup(bars, bar === undefined ? key : `b:${bar}:${order.side}`, order);
  }
  return bars;
}
