import type { ReactElement, ReactNode } from 'react';
import type { SharedValue } from 'react-native-reanimated';
import type { OrderLineRenderData, PositionLineRenderData } from '../../types';
import type { LabelLeader } from '../../utils/labelAttachment';
import type {
  NativeBracketDragInteractionState,
  NativeOrderDragInteractionState,
} from '../interaction/nativeOemsDragState';
import type { NativeTradeLabelLayout } from '../interaction/nativeTradeLineHitTest';
import type { NativeRenderablePriceLine } from '../utils/nativeBracketPriceLines';
import type { NativeResolvedPriceAxisTag } from '../utils/priceAxisTagLayout';
import type { NativeViewportSharedValues } from './nativeSharedViewport';

import { matchFont } from '@shopify/react-native-skia';
import { describe, expect, it, vi } from 'vitest';

import { getTealchartApiLineRenderSnapshot, TealchartApi } from '../../TealchartApi';
import {
  findNativeTradeLineActionZone,
  getNativeTradeLabelCenterY,
  getNativeTradeLinePriceScale,
  resolveNativePriceAxisTagCenters,
  resolveNativeTradeLabelLayout,
} from '../interaction/nativeTradeLineHitTest';
import { createNativePriceAxisLane } from '../utils/nativePriceAxisLane';
import {
  createNativePriceAxisTagSources,
  getNativePriceLineTagId,
  getNativeTradeLineTagId,
} from '../utils/priceAxisTagSources';
import {
  buildNativeTradeLineGeometries,
  createNativeTradeLineRows,
  getNativeOrderObjectId,
  getNativePositionObjectId,
} from '../utils/tradeLineLayout';
import { createNativeChartFrameFromPanes } from './nativeChartFrame';
import { NativeAnimatedLabelLeader, NativeStaticLabelLeader } from './NativeLabelLeader';
import { AnimatedPriceLine } from './NativePriceLineLayer';
import { createNativeChartProjection } from './nativeProjection';
import { sharedPriceToNativeY } from './nativeSharedViewport';
import { AnimatedTradeLine } from './NativeTradeLineLayer';

// TEAL-272: Sam's phone showed "Long Liq." drawn well under its liquidation line. Both hosts
// draw a liquidation line through createOrderLine with nothing to press, so it shared the trade
// label stack with the "SL [R]" stop order a few ticks above, which anchored it and pushed the
// liquidation label down to a price it does not represent.

function shared<T>(value: T): SharedValue<T> {
  return { value } as SharedValue<T>;
}

function collectElementsByType(node: ReactNode, type: unknown, found: ReactElement[] = []): ReactElement[] {
  if (node === null || node === undefined || typeof node === 'boolean') return found;
  if (Array.isArray(node)) {
    for (const child of node) collectElementsByType(child, type, found);
    return found;
  }
  if (typeof node !== 'object' || !('props' in node)) return found;
  const element = node as ReactElement<{ children?: ReactNode }>;
  if (element.type === type) found.push(element);
  return collectElementsByType(element.props.children, type, found);
}

const TRADE_LABEL_HEIGHT = 18;
const TRADE_TAG_HEIGHT = 18;

const frame = createNativeChartFrameFromPanes({
  dimensions: { width: 390, height: 420, margins: { bottom: 32, left: 62, right: 76, top: 24 } },
  panes: [{ id: 'main', type: 'main', top: 24, height: 364, yMin: 63000, yMax: 64000 }],
});
const viewport = { startTime: 0, endTime: 100, priceMin: 63000, priceMax: 64000 };
const sharedViewport: NativeViewportSharedValues = {
  startTime: shared(viewport.startTime),
  endTime: shared(viewport.endTime),
  priceMin: shared(viewport.priceMin),
  priceMax: shared(viewport.priceMax),
};
const idleOrderDrag = {
  activeObjectId: shared(''),
  activePrice: shared(0),
  active: shared(false),
  startPrice: shared(0),
  pricePerPixel: shared(0),
} as NativeOrderDragInteractionState;
const idleBracketDrag = {
  activeObjectId: shared(''),
  activeObjectType: shared(''),
  activeBracketType: shared(''),
  activePrice: shared(0),
  active: shared(false),
  startPrice: shared(0),
  pricePerPixel: shared(0),
} as unknown as NativeBracketDragInteractionState;
const fonts = {
  axisFont: matchFont({ fontSize: 11 }),
  smallFont: matchFont({ fontSize: 10 }),
  textFont: matchFont({ fontSize: 11 }),
};

const lineY = (price: number) => sharedPriceToNativeY(price, sharedViewport, frame);

interface Line {
  price: number;
  text: string;
  quantity: string;
  interactive: boolean;
  lineLength?: number;
}

/** Order lines as both hosts create them through the TradingView adapter. */
async function orderLines(lines: Line[]): Promise<OrderLineRenderData[]> {
  const api = new TealchartApi('BTCUSDT', '60');
  for (const line of lines) {
    const adapter = await api.createOrderLine();
    adapter.setPrice(line.price).setText(line.text).setQuantity(line.quantity);
    if (line.lineLength !== undefined) adapter.setLineLength(line.lineLength);
    if (line.interactive) {
      adapter.setEditable(true).setCancellable(true);
      adapter.onMove(vi.fn());
      adapter.onCancel(vi.fn());
    }
  }
  const rendered = getTealchartApiLineRenderSnapshot(api).orderLines;
  api.dispose();
  return rendered;
}

function geometriesFor(rendered: OrderLineRenderData[], positions: PositionLineRenderData[] = []) {
  return buildNativeTradeLineGeometries(rendered, positions, {
    dimensions: frame.dimensions,
    priceLabelLane: createNativePriceAxisLane(frame),
    pricePrecision: 0.1,
    textWidth: (text) => text.length * 6.5,
    smallTextWidth: (text) => text.length * 5.5,
    positiveColor: '#00ff00',
    negativeColor: '#ff0000',
  });
}

function sourcesFor(rendered: OrderLineRenderData[], positions: PositionLineRenderData[] = []) {
  return createNativePriceAxisTagSources({
    extraPriceLines: [],
    bracketPriceLines: [],
    orderLines: rendered,
    positionLines: positions,
    tradeLineTagHeight: TRADE_TAG_HEIGHT,
    tradeLineGeometries: geometriesFor(rendered, positions),
  });
}

function liveLayout(rendered: OrderLineRenderData[], positions: PositionLineRenderData[] = []): NativeTradeLabelLayout {
  return resolveNativeTradeLabelLayout({
    priceAxisTagSources: sourcesFor(rendered, positions),
    sharedViewport,
    staticPriceScale: null,
    frame,
    tradeLabelHeight: TRADE_LABEL_HEIGHT,
  });
}

const centre = (layout: NativeTradeLabelLayout, line: OrderLineRenderData) =>
  getNativeTradeLabelCenterY(layout, 'order', getNativeOrderObjectId(line), lineY(line.price));

// The stop 30 above the liquidation price, 11 pt apart on this scale: their labels collide.
const STOP: Line = { price: 63530, text: 'SL [R]', quantity: '0.010', interactive: true };
const LIQUIDATION: Line = { price: 63500, text: 'Long Liq.', quantity: '', interactive: false };

describe('native trade labels stay attached to their lines (TEAL-272)', () => {
  it('keeps a liquidation label on its line, and stacks the close stop order around it', async () => {
    const [stop, liquidation] = await orderLines([STOP, LIQUIDATION]);
    const layout = liveLayout([stop, liquidation]);
    expect(centre(layout, liquidation)).toBeCloseTo(lineY(liquidation.price), 5);
    expect(centre(layout, liquidation) - centre(layout, stop)).toBeGreaterThanOrEqual(TRADE_LABEL_HEIGHT);
  });

  // Sam's second screenshot: "Short 3.068 / -166.40" drawn ~40 pt off its line, under the
  // "L [P] 0.236" order label just above it (here 9 pt above, so the labels overlap by half).
  // A position label holds its line; orders stack around it.
  it('keeps a position label on its line, and stacks the close order label around it', async () => {
    const api = new TealchartApi('BTCUSDT', '60');
    const order = await api.createOrderLine();
    order.setPrice(63690).setText('L [P]').setQuantity('0.236').setEditable(true).setCancellable(true);
    order.onMove(vi.fn());
    order.onCancel(vi.fn());
    const position = await api.createPositionLine();
    position.setPrice(63665.8).setText('Short').setQuantity('3.068').setPnl('-166.40');
    position.onClose(vi.fn());
    const snapshot = getTealchartApiLineRenderSnapshot(api);
    api.dispose();
    const [orderLine] = snapshot.orderLines;
    const [positionLine] = snapshot.positionLines;
    const layout = liveLayout([orderLine], [positionLine]);
    const positionY = lineY(positionLine.price);
    const positionCentre = getNativeTradeLabelCenterY(
      layout,
      'position',
      getNativePositionObjectId(positionLine),
      positionY,
    );
    expect(positionCentre).toBeCloseTo(positionY, 5);
    expect(positionCentre - centre(layout, orderLine)).toBeGreaterThanOrEqual(TRADE_LABEL_HEIGHT);
  });

  // Review of #1600 at 629fc9a4: liquidation and position both held, with an order priced
  // between them and no room for its label. Held in place, the order label overlapped the
  // position label by 12.5 pt and a tap on the visible position label cancelled the order.
  it('never leaves an order label overlapping a held label, so a tap acts on the label drawn there', async () => {
    const api = new TealchartApi('BTCUSDT', '60');
    const liquidation = await api.createOrderLine();
    liquidation.setPrice(63500).setText('Long Liq.').setQuantity('');
    const order = await api.createOrderLine();
    order.setPrice(63465).setText('L [P]').setQuantity('0.236').setEditable(true).setCancellable(true);
    order.onMove(vi.fn());
    order.onCancel(vi.fn());
    const position = await api.createPositionLine();
    position.setPrice(63430).setText('Long').setQuantity('3.068');
    position.onClose(vi.fn());
    const snapshot = getTealchartApiLineRenderSnapshot(api);
    api.dispose();
    const orders = snapshot.orderLines;
    const positions = snapshot.positionLines;
    const layout = liveLayout(orders, positions);
    const geometries = geometriesFor(orders, positions);

    const centres = [...layout.labels].map((label) => label.centerY).sort((a, b) => a - b);
    expect(centres).toHaveLength(3);
    for (let index = 1; index < centres.length; index += 1) {
      expect(centres[index] - centres[index - 1]).toBeGreaterThanOrEqual(TRADE_LABEL_HEIGHT);
    }

    const pressAt = (objectType: 'order' | 'position', objectId: string, actionType: string) => {
      const geometry = geometries.find(
        (candidate) => candidate.objectType === objectType && candidate.objectId === objectId,
      )!;
      const zone = geometry.actionZones.find((candidate) => candidate.actionType === actionType)!;
      const y = getNativeTradeLabelCenterY(layout, objectType, geometry.objectId, lineY(geometry.price));
      const hit = findNativeTradeLineActionZone({
        zones: geometries.flatMap((candidate) => candidate.actionZones),
        rows: createNativeTradeLineRows(geometries),
        tradeLabelLayout: layout,
        x: (zone.x1 + zone.x2) / 2,
        y,
        sharedViewport,
        frame,
        tradeLabelHeight: TRADE_LABEL_HEIGHT,
      });
      return hit && `${hit.objectType}:${hit.actionType}`;
    };
    expect(pressAt('position', getNativePositionObjectId(positions[0]), 'close')).toBe('position:close');
    expect(pressAt('order', getNativeOrderObjectId(orders[1]), 'cancel')).toBe('order:cancel');
  });

  // Codex review of #1600 at 5cac2b15: six positions crowded at the top of a 100 pt pane. The
  // held-only stack ran the sixth past the floor, the pinned pass then dropped it, and it fell
  // back to its own price over the first label, so a tap on its close button closed the first.
  it('keeps every crowded held label in the layout, so each press closes the label drawn there', async () => {
    const crowdedFrame = createNativeChartFrameFromPanes({
      dimensions: { width: 390, height: 132, margins: { bottom: 32, left: 62, right: 76, top: 0 } },
      panes: [{ id: 'main', type: 'main', top: 0, height: 100, yMin: 0, yMax: 100 }],
    });
    const crowdedViewport: NativeViewportSharedValues = {
      startTime: shared(0),
      endTime: shared(100),
      priceMin: shared(0),
      priceMax: shared(100),
    };
    const api = new TealchartApi('BTCUSDT', '60');
    for (let index = 0; index < 6; index += 1) {
      const position = await api.createPositionLine();
      // Price Ys 10..15 on this scale.
      position
        .setPrice(90 - index)
        .setText(`Pos ${index}`)
        .setQuantity('1');
      position.onClose(vi.fn());
    }
    const positions = getTealchartApiLineRenderSnapshot(api).positionLines;
    api.dispose();
    const geometries = buildNativeTradeLineGeometries([], positions, {
      dimensions: crowdedFrame.dimensions,
      priceLabelLane: createNativePriceAxisLane(crowdedFrame),
      pricePrecision: 0.1,
      textWidth: (text) => text.length * 6.5,
      smallTextWidth: (text) => text.length * 5.5,
      positiveColor: '#00ff00',
      negativeColor: '#ff0000',
    });
    const layout = resolveNativeTradeLabelLayout({
      priceAxisTagSources: createNativePriceAxisTagSources({
        extraPriceLines: [],
        bracketPriceLines: [],
        orderLines: [],
        positionLines: positions,
        tradeLineTagHeight: TRADE_TAG_HEIGHT,
        tradeLineGeometries: geometries,
      }),
      sharedViewport: crowdedViewport,
      staticPriceScale: null,
      frame: crowdedFrame,
      tradeLabelHeight: TRADE_LABEL_HEIGHT,
    });

    expect(layout.labels).toHaveLength(positions.length);
    // No two labels drawn in the pane overlap: a press there must act on the one the user sees.
    const drawn = geometries
      .map((geometry) =>
        getNativeTradeLabelCenterY(
          layout,
          'position',
          geometry.objectId,
          sharedPriceToNativeY(geometry.price, crowdedViewport, crowdedFrame),
        ),
      )
      .filter((y) => y >= crowdedFrame.mainPane.top && y <= crowdedFrame.mainPane.bottom)
      .sort((a, b) => a - b);
    for (let index = 1; index < drawn.length; index += 1) {
      expect(drawn[index] - drawn[index - 1]).toBeGreaterThanOrEqual(TRADE_LABEL_HEIGHT);
    }
    const zones = geometries.flatMap((geometry) => geometry.actionZones);
    const rows = createNativeTradeLineRows(geometries);
    for (const geometry of geometries) {
      const y = getNativeTradeLabelCenterY(
        layout,
        'position',
        geometry.objectId,
        sharedPriceToNativeY(geometry.price, crowdedViewport, crowdedFrame),
      );
      if (y < crowdedFrame.mainPane.top || y > crowdedFrame.mainPane.bottom) continue;
      const close = geometry.actionZones.find((zone) => zone.actionType === 'close')!;
      const hit = findNativeTradeLineActionZone({
        zones,
        rows,
        tradeLabelLayout: layout,
        x: (close.x1 + close.x2) / 2,
        y,
        sharedViewport: crowdedViewport,
        frame: crowdedFrame,
        tradeLabelHeight: TRADE_LABEL_HEIGHT,
      });
      expect(hit && `${hit.objectId}:${hit.actionType}`).toBe(`${geometry.objectId}:close`);
    }
  });

  it('keeps it on its line on the held static scale too', async () => {
    const [stop, liquidation] = await orderLines([STOP, LIQUIDATION]);
    const projection = createNativeChartProjection({ frame, viewport });
    const layout = resolveNativeTradeLabelLayout({
      priceAxisTagSources: sourcesFor([stop, liquidation]),
      sharedViewport,
      staticPriceScale: getNativeTradeLinePriceScale(projection),
      frame,
      tradeLabelHeight: TRADE_LABEL_HEIGHT,
    });
    expect(centre(layout, liquidation)).toBeCloseTo(projection.priceToY(liquidation.price), 5);
  });

  it("keeps a liquidation line's axis tag at its price beside the stop order's tag", async () => {
    const [stop, liquidation] = await orderLines([STOP, LIQUIDATION]);
    const tags = resolveNativePriceAxisTagCenters({
      priceAxisTagSources: sourcesFor([stop, liquidation]),
      sharedViewport,
      frame,
      orderDragState: idleOrderDrag,
      bracketDragState: idleBracketDrag,
      priceAxisTagHeight: TRADE_TAG_HEIGHT,
    });
    const tagCentre = (line: OrderLineRenderData) =>
      tags.find((tag) => tag.id === getNativeTradeLineTagId('order', getNativeOrderObjectId(line)))!.centerY;
    expect(tagCentre(liquidation)).toBeCloseTo(lineY(liquidation.price), 5);
    expect(tagCentre(liquidation) - tagCentre(stop)).toBeGreaterThanOrEqual(TRADE_TAG_HEIGHT);
  });

  it('keeps two labels that never share an x on their own lines', async () => {
    const [left, right] = await orderLines([
      { price: 63530, text: 'Buy', quantity: '1', interactive: true, lineLength: 100 },
      { price: 63500, text: 'Sell', quantity: '1', interactive: true, lineLength: 0 },
    ]);
    const geometries = geometriesFor([left, right]);
    expect(geometries[0].labelX + geometries[0].labelWidth).toBeLessThan(geometries[1].labelX);
    const layout = liveLayout([left, right]);
    expect(centre(layout, left)).toBeCloseTo(lineY(left.price), 5);
    expect(centre(layout, right)).toBeCloseTo(lineY(right.price), 5);
  });

  it('still stacks two close labels that both have controls', async () => {
    const [upper, lower] = await orderLines([
      { ...STOP, text: 'Buy' },
      { ...LIQUIDATION, text: 'Buy', quantity: '1', interactive: true },
    ]);
    const layout = liveLayout([upper, lower]);
    expect(centre(layout, lower) - centre(layout, upper)).toBeGreaterThanOrEqual(TRADE_LABEL_HEIGHT);
  });
});

describe('native leaders join a moved label back to its line (TEAL-272)', () => {
  function tradeLine(
    line: OrderLineRenderData,
    tradeLabelLayout: NativeTradeLabelLayout,
    resolvedPriceAxisTags: NativeResolvedPriceAxisTag[] = [],
    staticTradeLabelLayout: NativeTradeLabelLayout | null = null,
  ) {
    return AnimatedTradeLine({
      ...fonts,
      frame,
      geometry: geometriesFor([line])[0],
      line,
      pricePrecision: 0.1,
      resolvedPriceAxisTags: shared(resolvedPriceAxisTags),
      tradeLabelLayout: shared(tradeLabelLayout),
      sharedViewport,
      staticTradeLabelLayout,
      tradeAxisTagHeight: TRADE_TAG_HEIGHT,
      tradeLabelHeight: TRADE_LABEL_HEIGHT,
    });
  }

  const liveLeaders = (tree: ReactNode) =>
    collectElementsByType(tree, NativeAnimatedLabelLeader)
      .map((element) => (element.props as { leader: SharedValue<LabelLeader | null> }).leader.value)
      .filter((leader): leader is LabelLeader => leader !== null);

  it('draws an elbow from the stop line to its stacked label', async () => {
    const [stop, liquidation] = await orderLines([STOP, LIQUIDATION]);
    const layout = liveLayout([stop, liquidation]);
    const labelCentre = centre(layout, stop);
    expect(Math.abs(labelCentre - lineY(stop.price))).toBeGreaterThan(1);

    const leaders = liveLeaders(tradeLine(stop, layout));
    expect(leaders).toHaveLength(1);
    expect(leaders[0].lineY).toBeCloseTo(lineY(stop.price), 5);
    expect(leaders[0].labelY).toBeCloseTo(labelCentre, 5);
    const geometry = geometriesFor([stop])[0];
    expect([geometry.labelX, geometry.labelX + geometry.labelWidth]).toContain(leaders[0].labelX);

    // The liquidation label sits on its line and draws none.
    expect(liveLeaders(tradeLine(liquidation, layout))).toHaveLength(0);
  });

  it('draws the same elbow on the held static branch', async () => {
    const [stop, liquidation] = await orderLines([STOP, LIQUIDATION]);
    const projection = createNativeChartProjection({ frame, viewport });
    const held = resolveNativeTradeLabelLayout({
      priceAxisTagSources: sourcesFor([stop, liquidation]),
      sharedViewport,
      staticPriceScale: getNativeTradeLinePriceScale(projection),
      frame,
      tradeLabelHeight: TRADE_LABEL_HEIGHT,
    });
    const tree = tradeLine(stop, held, [], held);
    const leaders = collectElementsByType(tree, NativeStaticLabelLeader)
      .map((element) => (element.props as { leader: LabelLeader | null }).leader)
      .filter((leader): leader is LabelLeader => leader !== null);
    expect(leaders).toHaveLength(1);
    expect(leaders[0].lineY).toBeCloseTo(projection.priceToY(stop.price), 5);
    expect(leaders[0].labelY).toBeCloseTo(centre(held, stop), 5);
  });

  it('draws an elbow from an order line to its moved axis tag', async () => {
    const [stop] = await orderLines([STOP]);
    const tagId = getNativeTradeLineTagId('order', getNativeOrderObjectId(stop));
    const y = lineY(stop.price);
    const tags = [{ id: tagId, originalY: y, centerY: y + 20, height: TRADE_TAG_HEIGHT }];
    const leaders = liveLeaders(tradeLine(stop, liveLayout([stop]), tags));
    expect(leaders).toHaveLength(1);
    expect(leaders[0].lineY).toBeCloseTo(y, 5);
    expect(leaders[0].labelY).toBeCloseTo(y + 20, 5);
  });

  it('draws an elbow from a price line to its moved axis tag', () => {
    const line: NativeRenderablePriceLine = {
      id: 'alert',
      price: 63500,
      lineStyle: 'dashed',
      color: '#fa8929',
      label: { primaryText: '63500.0' },
    };
    const y = lineY(line.price);
    const tree = AnimatedPriceLine({
      axisFont: fonts.axisFont,
      bracketDragState: idleBracketDrag,
      frame,
      line,
      nowMs: shared(0),
      pricePrecision: 0.1,
      resolvedPriceAxisTags: shared([
        { id: getNativePriceLineTagId(line.id), originalY: y, centerY: y - 20, height: 18 },
      ]),
      sharedViewport,
    });
    const leaders = liveLeaders(tree);
    expect(leaders).toHaveLength(1);
    expect(leaders[0].lineY).toBeCloseTo(y, 5);
    expect(leaders[0].labelY).toBeCloseTo(y - 20, 5);
  });
});
