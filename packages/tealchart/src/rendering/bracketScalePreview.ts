import type { BracketScaleConfig, BracketScaleRefusal } from '../interaction/bracketScale';
import type { PendingBracketScale } from '../interaction/BracketScaleOverlay';
import type { PositionData } from '../types';

import {
  buildBracketScaleLadder,
  DEFAULT_BRACKET_SCALE_LABELS,
  getBracketScaleCountRefusal,
  resolveBracketScaleGrabbers,
} from '../interaction/bracketScale';

const PILL_BACKGROUND = '#1e222d';
const PILL_BORDER = '#363a45';
const PILL_MUTED_TEXT = '#787b86';
const PILL_HEIGHT = 20;

/** "5 × 0.2", or the range when the lots do not divide evenly. */
export function formatBracketScaleSizes(sizes: readonly number[]): string {
  'worklet';
  const largest = sizes[0];
  const smallest = sizes[sizes.length - 1];
  return `${sizes.length} × ${smallest === largest ? largest : `${smallest}–${largest}`}`;
}

export function describeBracketScaleRefusal(
  refusal: BracketScaleRefusal,
  labels?: BracketScaleConfig['labels'],
): string {
  'worklet';
  if (refusal === 'tooClose') return labels?.tooClose || DEFAULT_BRACKET_SCALE_LABELS.tooClose;
  if (refusal === 'wrongSide') return labels?.wrongSide || DEFAULT_BRACKET_SCALE_LABELS.wrongSide;
  return labels?.belowMinimum || DEFAULT_BRACKET_SCALE_LABELS.belowMinimum;
}

export interface BracketScaleSummary {
  prices: number[];
  /** Pill sections, in order. */
  sections: string[];
  refused: boolean;
}

/** What the held line shows: the ladder a release would send, or why it would send none. */
export function resolveBracketScaleSummary({
  side,
  config,
  positionData,
  firstPrice,
  drag,
  marketPrice,
}: {
  side: 'tp' | 'sl';
  config: BracketScaleConfig;
  positionData: PositionData;
  firstPrice: number;
  drag: { count: number; price: number } | null;
  marketPrice: number | null;
}): BracketScaleSummary {
  'worklet';
  const label = `${side === 'tp' ? 'TP' : 'SL'} ${config.labels?.scale || DEFAULT_BRACKET_SCALE_LABELS.scale}`;
  if (!drag) return { prices: [], sections: [label], refused: false };
  const { legs, refusal } = buildBracketScaleLadder(config, drag.count, firstPrice, drag.price, {
    side,
    isLong: positionData.isLong,
    price: marketPrice,
  });
  if (refusal) {
    return {
      prices: [drag.price],
      sections: [label, describeBracketScaleRefusal(refusal, config.labels)],
      refused: true,
    };
  }
  const sections = [label, formatBracketScaleSizes(legs.map((leg) => leg.size))];
  const { entryPrice, notional, isLong } = positionData;
  if (notional > 0 && entryPrice > 0) {
    let pnl = 0;
    for (const leg of legs) {
      const move = isLong ? leg.price - entryPrice : entryPrice - leg.price;
      pnl += ((move * notional) / entryPrice) * (leg.size / config.size);
    }
    sections.unshift(`${pnl >= 0 ? '+' : '-'}$${Math.abs(pnl).toFixed(2)}`);
  }
  return { prices: legs.map((leg) => leg.price), sections, refused: false };
}

export interface BracketScalePreviewOptions {
  left: number;
  right: number;
  font: string;
  color: string;
  grabberSpacing: number;
  marketPrice: number | null;
  priceToY: (price: number) => number;
  drawPriceAxisLabel?: (ctx: CanvasRenderingContext2D, price: number, y: number, color: string) => void;
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  sections: readonly string[],
  centerX: number,
  centerY: number,
  color: string,
  borderColor: string,
  bounds: { left: number; right: number },
): void {
  const padding = 8;
  const widths = sections.map((section) => ctx.measureText(section).width + padding * 2);
  const total = widths.reduce((sum, width) => sum + width, 0);
  let x = Math.max(bounds.left, Math.min(bounds.right - total, centerX - total / 2));
  const top = centerY - PILL_HEIGHT / 2;
  ctx.fillStyle = PILL_BACKGROUND;
  ctx.fillRect(x, top, total, PILL_HEIGHT);
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 1;
  ctx.strokeRect(x, top, total, PILL_HEIGHT);
  sections.forEach((section, index) => {
    if (index > 0) {
      ctx.beginPath();
      ctx.moveTo(x, top + 3);
      ctx.lineTo(x, top + PILL_HEIGHT - 3);
      ctx.stroke();
    }
    ctx.fillStyle = color;
    ctx.fillText(section, x + widths[index] / 2, centerY);
    x += widths[index];
  });
}

/** Draws the held Scale line, its grabbers, and the ladder while one is dragged, in the bracket preview's style. */
export function drawBracketScalePreview(
  ctx: CanvasRenderingContext2D,
  pending: PendingBracketScale,
  config: BracketScaleConfig,
  positionData: PositionData,
  options: BracketScalePreviewOptions,
): void {
  const { left, right, color, priceToY } = options;
  const summary = resolveBracketScaleSummary({
    side: pending.side,
    config,
    positionData,
    firstPrice: pending.firstPrice,
    drag: pending.drag,
    marketPrice: options.marketPrice,
  });
  const line = (price: number): number => {
    const y = Math.round(priceToY(price));
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
    ctx.stroke();
    return y;
  };

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  const heldY = line(pending.firstPrice);
  ctx.globalAlpha = summary.refused ? 0.4 : 0.8;
  for (const price of summary.prices) line(price);
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);
  options.drawPriceAxisLabel?.(ctx, pending.firstPrice, heldY, color);
  const lastPrice = summary.prices[summary.prices.length - 1];
  if (lastPrice !== undefined) options.drawPriceAxisLabel?.(ctx, lastPrice, Math.round(priceToY(lastPrice)), color);

  ctx.font = `11px ${options.font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const grabbers = resolveBracketScaleGrabbers(pending.anchorX, left, right, options.grabberSpacing);
  let blockedReason: string | null = null;
  for (const { count, centerX } of grabbers) {
    const refusal = getBracketScaleCountRefusal(config, count);
    const active = pending.drag?.count === count;
    if (refusal) blockedReason = describeBracketScaleRefusal(refusal, config.labels);
    ctx.globalAlpha = refusal ? 0.4 : 1;
    ctx.fillStyle = active ? color : PILL_BACKGROUND;
    ctx.strokeStyle = refusal ? PILL_BORDER : color;
    ctx.beginPath();
    ctx.arc(centerX, heldY, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = active ? '#ffffff' : refusal ? PILL_MUTED_TEXT : color;
    ctx.fillText(String(count), centerX, heldY);
  }
  ctx.globalAlpha = 1;

  const middleX = (grabbers[0].centerX + grabbers[grabbers.length - 1].centerX) / 2;
  if (pending.drag) {
    const above = priceToY(pending.drag.price) <= heldY;
    const pillY = priceToY(pending.drag.price) + (above ? -18 : 18);
    drawPill(ctx, summary.sections, pending.drag.x, pillY, summary.refused ? PILL_MUTED_TEXT : color, color, options);
  } else {
    drawPill(ctx, summary.sections, middleX, heldY - 28, color, color, options);
    if (blockedReason) {
      // Names the counts it covers, since only some of the row may be dimmed.
      const blocked = grabbers.filter(({ count }) => getBracketScaleCountRefusal(config, count)).map((g) => g.count);
      drawPill(ctx, [blocked.join(', '), blockedReason], middleX, heldY + 28, PILL_MUTED_TEXT, PILL_BORDER, options);
    }
  }
  ctx.restore();
}
