import type { PlotOutput } from '@tealstreet/tealscript';
import type { IndicatorOutputPane, IndicatorOutputPaneInfo } from '../../rendering/indicatorOutputAxisLabels';
import type { OrderLineRenderData, PositionLineRenderData, PriceLine } from '../../types';
import type {
  NativeBracketPriceLineRef,
  NativeLivePriceLineMatch,
  NativeRenderablePriceLine,
} from './nativeBracketPriceLines';
import type { NativeSelectedTradeLine, NativeTradeLineGeometry, NativeTradeLineObjectType } from './tradeLineLayout';

import { getIndicatorOutputAxisLabelSources } from '../../rendering/indicatorOutputAxisLabels';
import { isPassiveTradeLineRenderData } from '../../utils/labelAttachment';
import { NATIVE_PRICE_AXIS_TAG_SIZING, NATIVE_PRICE_AXIS_TAG_TWO_LINE_HEIGHT } from '../../utils/priceAxisTagSizing';
import { getNativeOrderObjectId, getNativePositionObjectId, TRADE_LABEL_HIT_SLOP } from './tradeLineLayout';

export const DEFAULT_NATIVE_PRICE_AXIS_TAG_HEIGHT = NATIVE_PRICE_AXIS_TAG_SIZING.other.height;
export const DEFAULT_NATIVE_PRICE_AXIS_TWO_LINE_TAG_HEIGHT = NATIVE_PRICE_AXIS_TAG_TWO_LINE_HEIGHT;
export const NATIVE_TRADE_LINE_AXIS_TAG_PRIORITY = 90;
export const NATIVE_SELECTED_TRADE_LINE_AXIS_TAG_PRIORITY = 95;
/** A position's tag anchors over order tags, as on web (75 vs 50); a selected line's still wins. */
export const NATIVE_POSITION_LINE_AXIS_TAG_PRIORITY = 94;
/** A passive trade line's tag (a liquidation line) anchors over any tag with controls (TEAL-272). */
export const NATIVE_PASSIVE_TRADE_LINE_AXIS_TAG_PRIORITY = 97;

export interface NativePriceAxisTagSource {
  sourceType: 'priceLine' | 'indicatorOutput' | NativeTradeLineObjectType;
  tagId: string;
  objectId: string;
  price: number;
  height: number;
  clampToPane?: boolean;
  priority?: number;
  fixed?: boolean;
  bracketRef?: NativeBracketPriceLineRef;
  live?: NativeLivePriceLineMatch;
  /** A trade line whose label has nothing to press or drag; it stays on its line (TEAL-272). */
  passive?: boolean;
  /** A trade label's drawn x range: only labels that share an x stack against each other. */
  labelLeft?: number;
  labelRight?: number;
}

export interface NativePriceAxisTagSourcesInput {
  extraPriceLines: readonly PriceLine[];
  bracketPriceLines: readonly NativeRenderablePriceLine[];
  lastTradeLine?: NativeRenderablePriceLine | null;
  orderLines: readonly OrderLineRenderData[];
  positionLines: readonly PositionLineRenderData[];
  priceLineTagHeight?: number;
  selectedTradeLine?: NativeSelectedTradeLine | null;
  tradeLineTagHeight: number;
  /** Where each trade label is drawn, so the label stack knows which labels share an x. */
  tradeLineGeometries?: readonly NativeTradeLineGeometry[];
}

export interface NativeIndicatorOutputTagSourcesInput {
  indicatorPaneInfo?: Readonly<Record<string, IndicatorOutputPaneInfo>>;
  panes: readonly IndicatorOutputPane[];
  plots?: readonly PlotOutput[];
  totalBarCount?: number;
  tagHeight?: number;
}

export function getNativePriceLineTagId(lineId: string): string {
  'worklet';
  return `priceLine:${lineId}`;
}

export function getNativeTradeLineTagId(objectType: NativeTradeLineObjectType, objectId: string): string {
  'worklet';
  return `${objectType}:${objectId}`;
}

export function getNativeBracketDragTagId(objectId: string, bracketType: string): string {
  'worklet';
  return `bracketDrag:${objectId}:${bracketType}`;
}

export function getNativePriceLineTagHeight(
  line: PriceLine,
  priceLineTagHeight = DEFAULT_NATIVE_PRICE_AXIS_TAG_HEIGHT,
): number {
  return line.countdownToTime !== undefined || line.label.secondaryText
    ? DEFAULT_NATIVE_PRICE_AXIS_TWO_LINE_TAG_HEIGHT
    : priceLineTagHeight;
}

function createNativePriceLineTagSource(
  line: NativeRenderablePriceLine,
  priceLineTagHeight: number,
  options?: { fixed?: boolean },
): NativePriceAxisTagSource {
  return {
    sourceType: 'priceLine',
    tagId: getNativePriceLineTagId(line.id),
    objectId: line.id,
    price: line.price,
    height: getNativePriceLineTagHeight(line, priceLineTagHeight),
    ...(line.showAxisTag === true ? { clampToPane: true } : {}),
    priority: line.priority,
    ...(options?.fixed === true ? { fixed: true } : {}),
    ...(line.nativeBracketRef ? { bracketRef: line.nativeBracketRef } : {}),
    ...(line.nativeLive ? { live: line.nativeLive } : {}),
  };
}

function hasNativePriceLineAxisTag(line: PriceLine): boolean {
  return line.showAxisTag === true || !line.renderLineOnCanvas;
}

/**
 * Main-pane indicator readouts, as ordinary stack sources.
 *
 * On the main pane an indicator's value IS a price - `resolveNativePaneValueRange`
 * hands that pane the viewport's range - so these need no projection of their
 * own and can de-overlap against orders, positions and the last-trade tag in the
 * one stack. That is what web has done since `0f25f98a`; native kept them in a
 * second stack that never saw the first, and the two only started colliding once
 * overlay indicators began producing main-pane labels.
 *
 * Indicator panes are deliberately not included: nothing but outputs is ever
 * drawn in them, and they keep their own denser outputs-only pass.
 *
 * Cost, flagged rather than measured - there is no benchmark in this package.
 * A readout's value moves every bar, so these sources are rebuilt and re-diffed
 * per tick by `areNativePriceAxisTagSourcesEqual`, and they widen a stack whose
 * fixed-segment scan in `resolveNativePriceAxisTagStack` is superlinear in tag
 * count. A pane carrying many plotted outputs is the case to watch on a device.
 */
export function createNativeIndicatorOutputTagSources({
  indicatorPaneInfo,
  panes,
  plots,
  totalBarCount,
  tagHeight = NATIVE_PRICE_AXIS_TAG_SIZING.indicatorOutput.height,
}: NativeIndicatorOutputTagSourcesInput): NativePriceAxisTagSource[] {
  const mainPaneId = panes.find((pane) => pane.type === 'main')?.id;
  if (mainPaneId === undefined) return [];

  const sources: NativePriceAxisTagSource[] = [];
  for (const source of getIndicatorOutputAxisLabelSources({ indicatorPaneInfo, panes, plots, totalBarCount })) {
    if (source.paneId !== mainPaneId) continue;
    sources.push({
      sourceType: 'indicatorOutput',
      tagId: source.id,
      objectId: source.id,
      price: source.value,
      height: tagHeight,
    });
  }

  return sources;
}

export function createNativePriceAxisTagSources(input: NativePriceAxisTagSourcesInput): NativePriceAxisTagSource[] {
  const priceLineTagHeight = input.priceLineTagHeight ?? DEFAULT_NATIVE_PRICE_AXIS_TAG_HEIGHT;
  const priceLineSources = [
    ...input.extraPriceLines.filter(hasNativePriceLineAxisTag).map((line) => createNativePriceLineTagSource(line, priceLineTagHeight)),
    ...input.bracketPriceLines.filter(hasNativePriceLineAxisTag).map((line) => createNativePriceLineTagSource(line, priceLineTagHeight)),
    ...(input.lastTradeLine && hasNativePriceLineAxisTag(input.lastTradeLine)
      ? [createNativePriceLineTagSource(input.lastTradeLine, priceLineTagHeight, { fixed: true })]
      : []),
  ];
  const tradeLineSource = (
    objectType: NativeTradeLineObjectType,
    objectId: string,
    line: OrderLineRenderData | PositionLineRenderData,
  ): NativePriceAxisTagSource => {
    const selected = input.selectedTradeLine?.objectType === objectType && input.selectedTradeLine.objectId === objectId;
    const passive = isPassiveTradeLineRenderData(line);
    const geometry = input.tradeLineGeometries?.find(
      (candidate) => candidate.objectType === objectType && candidate.objectId === objectId,
    );
    return {
      sourceType: objectType,
      tagId: getNativeTradeLineTagId(objectType, objectId),
      objectId,
      price: line.price,
      height: input.tradeLineTagHeight,
      priority: passive
        ? NATIVE_PASSIVE_TRADE_LINE_AXIS_TAG_PRIORITY
        : selected
          ? NATIVE_SELECTED_TRADE_LINE_AXIS_TAG_PRIORITY
          : objectType === 'position'
            ? NATIVE_POSITION_LINE_AXIS_TAG_PRIORITY
            : NATIVE_TRADE_LINE_AXIS_TAG_PRIORITY,
      ...(passive ? { passive: true } : {}),
      // Padded by the controls' hit slop, as web pads its label ranges.
      ...(geometry
        ? {
            labelLeft: geometry.labelX - TRADE_LABEL_HIT_SLOP,
            labelRight: geometry.labelX + geometry.labelWidth + TRADE_LABEL_HIT_SLOP,
          }
        : {}),
    };
  };
  const orderLineSources = input.orderLines.map((line) => tradeLineSource('order', getNativeOrderObjectId(line), line));
  const positionLineSources = input.positionLines.map((line) =>
    tradeLineSource('position', getNativePositionObjectId(line), line),
  );

  return [...priceLineSources, ...orderLineSources, ...positionLineSources];
}

/**
 * The committed tag sources with the indicator readouts' prices moved to `next`, or null
 * when `next` is not the same readouts in the same order; then React has to restack them.
 */
export function replaceNativeIndicatorOutputTagSources(
  committed: readonly NativePriceAxisTagSource[],
  next: readonly NativePriceAxisTagSource[],
): NativePriceAxisTagSource[] | null {
  const committedReadouts = committed.filter((source) => source.sourceType === 'indicatorOutput');
  if (committedReadouts.length === 0) return next.length === 0 ? [...committed] : null;
  if (committedReadouts.length !== next.length) return null;
  let index = 0;
  const replaced: NativePriceAxisTagSource[] = [];
  for (const source of committed) {
    if (source.sourceType !== 'indicatorOutput') {
      replaced.push(source);
      continue;
    }
    const readout = next[index];
    index += 1;
    if (!readout || readout.tagId !== source.tagId) return null;
    replaced.push({ ...source, price: readout.price });
  }
  return replaced;
}
