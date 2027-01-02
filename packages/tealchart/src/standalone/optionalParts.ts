/**
 * The parts of the chart an app asks for, with `import '@tealstreet/tealchart/sharing'` or `/trade-lines`.
 * In the package this stands in for the modules that load them, so a page without them stays small.
 */
import type { SharedDrawingSession as Session } from '../collab/SharedDrawingSession';
import type { TradeLineLayer } from '../interaction/tradeLineLayer';

type SharedSessions = Pick<
  typeof import('../collab/SharedDrawingSession'),
  'SharedDrawingSession' | 'replaceShownDrawings'
>;

let sharedSessions: SharedSessions | null = null;
let tradeLineLayer: TradeLineLayer | null = null;

export function provideSharedSessions(part: SharedSessions): void {
  sharedSessions = part;
}

export function provideTradeLineLayer(part: TradeLineLayer | null): void {
  tradeLineLayer = part;
}

/** Stands in for the one in `interaction/tradeLineLayer`. */
export function getTradeLineLayer(): TradeLineLayer | null {
  return tradeLineLayer;
}

function getSharedSessions(): SharedSessions {
  if (!sharedSessions) throw new Error("Shared sessions need `import '@tealstreet/tealchart/sharing'`.");
  return sharedSessions;
}

/** Stands in for the class in `collab/SharedDrawingSession`: a constructor that returns an object hands out that one. */
export const SharedDrawingSession = function (...args: ConstructorParameters<SharedSessions['SharedDrawingSession']>) {
  return new (getSharedSessions().SharedDrawingSession)(...args);
} as unknown as new (...args: ConstructorParameters<SharedSessions['SharedDrawingSession']>) => Session;

export const replaceShownDrawings: SharedSessions['replaceShownDrawings'] = (...args) =>
  getSharedSessions().replaceShownDrawings(...args);
