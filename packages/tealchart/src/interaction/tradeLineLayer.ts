import Konva from 'konva';

import { BracketScaleOverlay } from './BracketScaleOverlay';
import { PriceLineManager } from './PriceLineManager';

export interface TradeLineLayer {
  BracketScaleOverlay: typeof BracketScaleOverlay;
  Konva: typeof Konva;
  PriceLineManager: typeof PriceLineManager;
}

/**
 * What draws and drags order and position lines on web. The npm package leaves it out until an app asks
 * for it (`standalone/optionalParts.ts`), and then this answers null: reach it only through here.
 */
export function getTradeLineLayer(): TradeLineLayer | null {
  return { BracketScaleOverlay, Konva, PriceLineManager };
}
