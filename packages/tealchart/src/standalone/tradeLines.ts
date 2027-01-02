/** Import it once, before creating a chart that shows order or position lines. */
import { getTradeLineLayer } from '../interaction/tradeLineLayer';
import { provideTradeLineLayer } from './optionalParts';

provideTradeLineLayer(getTradeLineLayer());

export type { FullOrderLineAdapter, FullPositionLineAdapter } from '../types';
