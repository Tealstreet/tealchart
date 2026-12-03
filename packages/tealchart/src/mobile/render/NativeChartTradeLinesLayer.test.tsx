import type { NativeBracketDragSharedValues, NativeOrderDragSharedValues } from '../interaction/nativeOemsDragState';
import type { NativeTradeLabelLayout } from '../interaction/nativeTradeLineHitTest';
import type { NativeRenderablePriceLine } from '../utils/nativeBracketPriceLines';

import { useEffect } from 'react';

import { matchFont } from '@shopify/react-native-skia';
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { createNativeChartFrameFromPanes } from './nativeChartFrame';
import { EMPTY_NATIVE_TRADE_LINE_SCENE } from './nativeTradeLineScene';

const rendered: { name: string; props: Record<string, unknown> }[] = [];

// Each child is stubbed: this pins what the layer routes where, not what they draw.
const mounted: Record<string, unknown>[] = [];

function stub(name: string) {
  return (props: Record<string, unknown>) => {
    rendered.push({ name, props });
    useEffect(() => {
      if (name === 'NativeTradeLinesPicture') mounted.push(props);
    }, []);
    return null;
  };
}

vi.mock('./NativePriceLineLayer', () => ({ AnimatedPriceLine: stub('AnimatedPriceLine') }));
vi.mock('./NativeTradeLineLayer', () => ({ NativeTradeLinesPicture: stub('NativeTradeLinesPicture') }));
vi.mock('./NativeBracketDragPreviewLayer', () => ({ AnimatedBracketDragPreview: stub('AnimatedBracketDragPreview') }));

const { NativeChartTradeLinesLayer } = await import('./NativeChartTradeLinesLayer');

function shared<T>(value: T) {
  return { value };
}

const frame = createNativeChartFrameFromPanes({
  dimensions: { width: 390, height: 420, margins: { bottom: 32, left: 62, right: 76, top: 24 } },
  panes: [{ id: 'main', type: 'main', top: 24, height: 364, yMin: 63000, yMax: 64000 }],
});

const orderDragState = { activeObjectId: shared(''), activePrice: shared(0) } as unknown as NativeOrderDragSharedValues;
const bracketDragState = { activeObjectId: shared('') } as unknown as NativeBracketDragSharedValues;
const extraPriceLines: NativeRenderablePriceLine[] = [
  {
    id: 'oracle',
    price: 63800,
    color: '#8b929f',
    lineStyle: 'solid',
    type: 'price',
    label: { primaryText: '63,800' },
    renderLineOnCanvas: true,
    showAxisTag: true,
  },
];
const tradeLabelLayout = shared<NativeTradeLabelLayout>({ labels: [], staticPriceScale: null });
const tradeLineScene = shared(EMPTY_NATIVE_TRADE_LINE_SCENE);
const props = {
  axisFont: matchFont({ fontSize: 11 }),
  bracketDragState,
  extraPriceLines,
  frame,
  nowMs: shared(0),
  orderDragState,
  pricePrecision: 0.1,
  resolvedPriceAxisTags: shared([]),
  sharedViewport: {
    startTime: shared(0),
    endTime: shared(100),
    priceMin: shared(63000),
    priceMax: shared(64000),
  },
  smallFont: matchFont({ fontSize: 10 }),
  textFont: matchFont({ fontSize: 11 }),
  tradeLabelHeight: 18,
  tradeLabelLayout,
  tradeLineScene,
} as unknown as Parameters<typeof NativeChartTradeLinesLayer>[0];

describe('NativeChartTradeLinesLayer', () => {
  it('routes price lines, the trade-line picture and the bracket preview in native z-order', () => {
    rendered.length = 0;
    render(<NativeChartTradeLinesLayer {...props} />);

    expect(rendered.map((entry) => entry.name)).toEqual([
      'AnimatedPriceLine',
      'NativeTradeLinesPicture',
      'AnimatedBracketDragPreview',
    ]);
    const picture = rendered[1].props;
    expect(picture.scene).toBe(tradeLineScene);
    expect(picture.tradeLabelLayout).toBe(tradeLabelLayout);
    expect(picture.orderDragState).toBe(orderDragState);
    expect(picture.heldTradeLabelLayout).toBeNull();
    expect(rendered[2].props.dragState).toBe(bracketDragState);
  });

  it('re-mounts the picture for every held layout, so none is drawn a propagation late', () => {
    const held = (priceMin: number): NativeTradeLabelLayout => ({
      labels: [],
      staticPriceScale: { top: 24, height: 364, priceMin, priceMax: 64000 },
    });
    const first = held(63000);
    const second = held(62900);
    mounted.length = 0;
    const { rerender } = render(<NativeChartTradeLinesLayer {...props} />);
    rerender(<NativeChartTradeLinesLayer {...props} staticTradeLabelLayout={first} />);
    rerender(<NativeChartTradeLinesLayer {...props} staticTradeLabelLayout={first} />);
    rerender(<NativeChartTradeLinesLayer {...props} staticTradeLabelLayout={second} />);
    rerender(<NativeChartTradeLinesLayer {...props} />);

    expect(mounted.map((entry) => entry.heldTradeLabelLayout)).toEqual([null, first, second, null]);
  });
});
