import type { SharedValue } from 'react-native-reanimated';
import type { Viewport } from '../../types';
import type { NativeViewportSharedValues } from '../render/nativeSharedViewport';
import type { NativeTradeLineActionZone } from '../utils/tradeLineLayout';
import type { NativeCanvasTapContext } from './nativeCanvasTapResolver';

import { describe, expect, it } from 'vitest';

import { createNativeChartFrameFromPanes } from '../render/nativeChartFrame';
import { resolveNativeCanvasTap } from './nativeCanvasTapResolver';

function shared<T>(value: T): SharedValue<T> {
  return { value } as SharedValue<T>;
}

const frame = createNativeChartFrameFromPanes({
  dimensions: { width: 220, height: 180, margins: { top: 0, right: 50, bottom: 40, left: 20 } },
  panes: [{ id: 'main', type: 'main', top: 36, height: 104, yMin: 62_000, yMax: 64_000 }],
});

const viewportValue: Viewport = { startTime: 1_000, endTime: 2_000, priceMin: 62_000, priceMax: 64_000 };

function sharedViewport(): NativeViewportSharedValues {
  return {
    startTime: shared(viewportValue.startTime),
    endTime: shared(viewportValue.endTime),
    priceMin: shared(viewportValue.priceMin),
    priceMax: shared(viewportValue.priceMax),
  };
}

const CENTER_Y = 88;
const priceAt = (y: number) =>
  viewportValue.priceMax -
  ((y - frame.mainPane.top) / frame.mainPane.height) * (viewportValue.priceMax - viewportValue.priceMin);

const cancelZone = (): NativeTradeLineActionZone => ({
  objectType: 'order',
  objectId: 'order-1',
  actionType: 'cancel',
  price: priceAt(CENTER_Y),
  entryPrice: priceAt(CENTER_Y),
  partialEnabled: false,
  positionNotional: 0,
  positionIsLong: true,
  color: '#00a8d8',
  lineColor: '#00a8d8',
  x1: 130,
  x2: 156,
});

function context(overrides: Partial<NativeCanvasTapContext> = {}): NativeCanvasTapContext {
  return {
    bracketDragActive: false,
    chartInteractionEnabled: true,
    controlZones: [],
    crosshairVisible: false,
    crosshairY: CENTER_Y,
    frame,
    hasContextMenu: false,
    orderDragZones: [],
    pricePrecision: 2,
    sharedViewport: sharedViewport(),
    tradeLabelHeight: 18,
    tradeLineActionZones: [],
    tradeLineRows: [],
    ...overrides,
  };
}

// Above the reset-view reveal target, which is a centered band near the bottom
// of the frame that the crosshair yields to.
const EMPTY_PLOT = { x: 60, y: 50 };
const ON_CANCEL = { x: 140, y: CENTER_Y };
// No label under the point: the drawings, candles and canvas are resolved on JS.
const PLOT = { kind: 'plot', candle: false };
const labelActs = (action: unknown) => ({
  kind: 'label',
  tap: { target: 'label', tradeLinesInFront: true, labelActs: true },
  action,
});

describe('resolveNativeCanvasTap', () => {
  // The bug this replaced: five tap gestures raced, each filtering inside its
  // own onEnd, so a tap on an order's cancel button fired the cancel AND
  // toggled the crosshair. Claiming was opt-in and only drawings ever claimed.
  it('gives a cancel button tap to the order, and not also to the crosshair', () => {
    const outcome = resolveNativeCanvasTap(
      ON_CANCEL,
      context({
        tradeLineActionZones: [cancelZone()],
        tradeLineRows: [{ objectType: 'order', objectId: 'order-1', price: priceAt(CENTER_Y) }],
      }),
    );

    expect(outcome).toEqual(
      labelActs({ kind: 'tradeLineAction', objectType: 'order', objectId: 'order-1', actionType: 'cancel' }),
    );
  });

  it('leaves empty plot space to the rest of the layers', () => {
    expect(resolveNativeCanvasTap(EMPTY_PLOT, context())).toEqual(PLOT);
  });

  // The rows are the label boxes now, so the dashes between them are plot space
  // like any other. Tapping there used to select the order and swallow the tap,
  // and the crosshair never appeared.
  it('gives the dashes between an order label and its axis tag to the crosshair', () => {
    const outcome = resolveNativeCanvasTap(
      { x: 60, y: CENTER_Y },
      context({
        tradeLineRows: [
          { objectType: 'order', objectId: 'order-1', price: priceAt(CENTER_Y), x1: 20, x2: 50 },
          { objectType: 'order', objectId: 'order-1', price: priceAt(CENTER_Y), x1: 150, x2: 170 },
        ],
      }),
    );

    expect(outcome).toEqual(PLOT);
  });

  it('still gives a tap on the label box itself to the order', () => {
    const outcome = resolveNativeCanvasTap(
      { x: 35, y: CENTER_Y },
      context({
        tradeLineRows: [{ objectType: 'order', objectId: 'order-1', price: priceAt(CENTER_Y), x1: 20, x2: 50 }],
      }),
    );

    expect(outcome).toEqual(labelActs({ kind: 'tradeLineSelect', objectType: 'order', objectId: 'order-1' }));
  });

  // The reset reveal strip is the canvas layer's own affordance (nativeCanvasTapCallbacks), so a
  // label inside it still takes its tap.
  it('leaves the reset reveal strip to the canvas layer, below the labels', () => {
    expect(resolveNativeCanvasTap({ x: 110, y: 100 }, context())).toEqual(PLOT);
    expect(
      resolveNativeCanvasTap(
        { x: 110, y: 100 },
        context({ tradeLineRows: [{ objectType: 'order', objectId: 'order-1', price: priceAt(100), x1: 90, x2: 130 }] }),
      ),
    ).toEqual(labelActs({ kind: 'tradeLineSelect', objectType: 'order', objectId: 'order-1' }));
  });

  it('gives chrome nothing at all', () => {
    const outcome = resolveNativeCanvasTap(
      EMPTY_PLOT,
      context({ controlZones: [{ x1: 0, x2: 220, y1: 0, y2: 180 }] }),
    );
    expect(outcome.kind).toBe('none');
  });

  // Chrome is checked before everything, so a button under a bar belongs to the
  // bar. Without this the resolver would fire trade actions through the top bar.
  it('prefers chrome over a trade-line action underneath it', () => {
    const outcome = resolveNativeCanvasTap(
      ON_CANCEL,
      context({
        controlZones: [{ x1: 120, x2: 200, y1: CENTER_Y - 20, y2: CENTER_Y + 20 }],
        tradeLineActionZones: [cancelZone()],
        tradeLineRows: [{ objectType: 'order', objectId: 'order-1', price: priceAt(CENTER_Y) }],
      }),
    );
    expect(outcome.kind).toBe('none');
  });

  it('leaves action buttons alone mid bracket drag', () => {
    const outcome = resolveNativeCanvasTap(
      ON_CANCEL,
      context({
        bracketDragActive: true,
        tradeLineActionZones: [cancelZone()],
        tradeLineRows: [{ objectType: 'order', objectId: 'order-1', price: priceAt(CENTER_Y) }],
      }),
    );
    expect(outcome.kind).not.toBe('tradeLineAction');
  });

  // A tap that lands on the line itself but misses the button belongs to that
  // line, so the crosshair must not swallow it.
  it('does not toggle the crosshair on a trade-line row', () => {
    const rowY = CENTER_Y - 12;
    const outcome = resolveNativeCanvasTap(
      { x: 60, y: rowY },
      context({
        orderDragZones: [{ objectId: 'order-1', price: priceAt(rowY), x1: 40, x2: 120 }],
        tradeLineRows: [{ objectType: 'order', objectId: 'order-1', price: priceAt(rowY), x1: 40, x2: 170 }],
      }),
    );
    expect(outcome).toEqual(labelActs({ kind: 'tradeLineSelect', objectType: 'order', objectId: 'order-1' }));
  });

  it('selects a trade line from the visible connector outside the label body', () => {
    const rowY = CENTER_Y - 12;
    const outcome = resolveNativeCanvasTap(
      { x: 28, y: rowY },
      context({
        orderDragZones: [{ objectId: 'order-1', price: priceAt(rowY), x1: 20, x2: 170 }],
        tradeLineRows: [{ objectType: 'order', objectId: 'order-1', price: priceAt(rowY), x1: 20, x2: 170 }],
      }),
    );
    expect(outcome).toEqual(labelActs({ kind: 'tradeLineSelect', objectType: 'order', objectId: 'order-1' }));
  });

  it('selects a trade line from the line span when row label bounds are absent', () => {
    const rowY = CENTER_Y - 12;
    const outcome = resolveNativeCanvasTap(
      { x: 60, y: rowY },
      context({
        tradeLineRows: [{ objectType: 'order', objectId: 'order-1', price: priceAt(rowY) }],
      }),
    );
    expect(outcome).toEqual(labelActs({ kind: 'tradeLineSelect', objectType: 'order', objectId: 'order-1' }));
  });

  // An armed drawing tool outranks the trade labels (PLOT_INPUT_LAYERS.md): every plot tap goes
  // to JS whole, where the tool takes it.
  it('hands every plot tap past the trade labels while a drawing is being placed', () => {
    const ctx = context({
      chartInteractionEnabled: false,
      tradeLineActionZones: [cancelZone()],
      tradeLineRows: [{ objectType: 'order', objectId: 'order-1', price: priceAt(CENTER_Y), x1: 40, x2: 170 }],
    });
    expect(resolveNativeCanvasTap(ON_CANCEL, ctx)).toEqual(PLOT);
    expect(resolveNativeCanvasTap(EMPTY_PLOT, ctx)).toEqual(PLOT);
  });

  it('returns exactly one outcome for any point', () => {
    const ctx = context({
      tradeLineActionZones: [cancelZone()],
      tradeLineRows: [{ objectType: 'order', objectId: 'order-1', price: priceAt(CENTER_Y) }],
      orderDragZones: [{ objectId: 'order-1', price: priceAt(CENTER_Y), x1: 40, x2: 120 }],
    });
    for (const point of [ON_CANCEL, EMPTY_PLOT, { x: 60, y: CENTER_Y }, { x: 0, y: 0 }]) {
      const outcome = resolveNativeCanvasTap(point, ctx);
      expect(typeof outcome.kind).toBe('string');
    }
  });
});

describe('trade layer taps', () => {
  it('consumes the first tap on a background cancel button and admits the next tap', () => {
    const ctx = context({ tradeLinesInFront: false, tradeLineActionZones: [cancelZone()],
      tradeLineRows: [{ objectType: 'order', objectId: 'order-1', price: priceAt(CENTER_Y), x1: 130, x2: 156 }] });
    expect(resolveNativeCanvasTap(ON_CANCEL, ctx)).toEqual({
      kind: 'label',
      tap: { target: 'label', tradeLinesInFront: true, labelActs: false },
      action: { kind: 'none' },
    });
    expect(resolveNativeCanvasTap(ON_CANCEL, { ...ctx, tradeLinesInFront: true })).toEqual(
      labelActs({ kind: 'tradeLineAction', objectType: 'order', objectId: 'order-1', actionType: 'cancel' }),
    );
  });

  it.each(['order', 'position'] as const)('passes a tap on a bare %s line through to the layers below (TEAL-667)', (objectType) => {
    const ctx = context({ tradeLinesInFront: false, tradeLineRows: [
      { objectType, objectId: 'line-1', price: priceAt(CENTER_Y), x1: 130, x2: 156,
        leftLineStartX: 20, leftLineEndX: 128, rightLineStartX: 158, rightLineEndX: 170 },
    ] });
    expect(resolveNativeCanvasTap({ x: 60, y: CENTER_Y }, ctx)).toEqual(PLOT);
    expect(resolveNativeCanvasTap({ x: 60, y: CENTER_Y }, { ...ctx, tradeLinesInFront: true })).toEqual(PLOT);
  });

  it('gives the lift of a TP/SL drag past its commit distance to nobody', () => {
    expect(resolveNativeCanvasTap(EMPTY_PLOT, context({ bracketDragActive: true }))).toEqual({ kind: 'none' });
  });

  it('does not raise trades from a chrome or settling-label tap', () => {
    expect(resolveNativeCanvasTap(ON_CANCEL, context({ tradeLinesInFront: false,
      tradeLineActionZones: [cancelZone()], tradeLabelLayoutSettling: true })).kind).toBe('none');
  });
});
