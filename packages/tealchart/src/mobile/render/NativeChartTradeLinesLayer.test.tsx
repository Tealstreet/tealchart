import type { NativeBracketDragSharedValues, NativeOrderDragSharedValues } from '../interaction/nativeOemsDragState';
import type { NativeTradeLabelLayout } from '../interaction/nativeTradeLineHitTest';
import type { NativeRenderablePriceLine } from '../utils/nativeBracketPriceLines';

import { useEffect } from 'react';

import { matchFont } from '@shopify/react-native-skia';
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { NATIVE_TRADE_LINE_PRICE_LABEL_PADDING_X } from '../utils/tradeLineLayout';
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
// As Reanimated: a shared value keeps its identity, and a reaction runs on every
// change with the previous prepared value.
vi.mock('react-native-reanimated', async (original) => {
  const actual = await original<Record<string, unknown>>();
  const { useRef } = await import('react');
  return {
    ...actual,
    runOnJS: (callback: unknown) => callback,
    useSharedValue: (value: unknown) => useRef({ value }).current,
    useAnimatedReaction: (prepare: () => unknown, react: (next: unknown, previous: unknown) => void) => {
      const previous = useRef<unknown>(null);
      const next = prepare();
      react(next, previous.current);
      previous.current = next;
    },
  };
});
vi.mock('./NativeBracketDragPreviewLayer', () => ({ AnimatedBracketDragPreview: stub('AnimatedBracketDragPreview') }));

const { NativeChartTradeLinesLayer, NativeChartTradeLinesLayerImpl } = await import('./NativeChartTradeLinesLayer');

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
    expect(picture.held).toBeNull();
    expect(rendered[2].props.dragState).toBe(bracketDragState);
  });

  it('re-mounts the picture for every held layout and scene, so none is drawn a propagation late', () => {
    const heldLayout = (priceMin: number): NativeTradeLabelLayout => ({
      labels: [],
      staticPriceScale: { top: 24, height: 364, priceMin, priceMax: 64000 },
    });
    const first = heldLayout(63000);
    const second = heldLayout(62900);
    const scene = { lines: [] };
    const nextScene = { lines: [] };
    mounted.length = 0;
    const { rerender } = render(<NativeChartTradeLinesLayer {...props} />);
    rerender(<NativeChartTradeLinesLayer {...props} staticTradeLabelLayout={first} heldTradeLineScene={scene} />);
    rerender(<NativeChartTradeLinesLayer {...props} staticTradeLabelLayout={first} heldTradeLineScene={scene} />);
    rerender(<NativeChartTradeLinesLayer {...props} staticTradeLabelLayout={second} heldTradeLineScene={scene} />);
    rerender(<NativeChartTradeLinesLayer {...props} staticTradeLabelLayout={second} heldTradeLineScene={nextScene} />);
    rerender(<NativeChartTradeLinesLayer {...props} />);

    expect(mounted.map((entry) => entry.held)).toEqual([
      null,
      { layout: first, scene },
      { layout: second, scene },
      { layout: second, scene: nextScene },
      null,
    ]);
  });

  it('reports the widest price a drag reached once, when the drag ends', () => {
    const onDragPriceLabelWidth = vi.fn();
    const drag = { activeObjectId: shared('o'), activePrice: shared(63_500) };
    const sceneWithOrder = shared({ lines: [{ objectType: 'order', objectId: 'o' }] });
    const layer = (price: number, objectId: string) => {
      drag.activePrice.value = price;
      drag.activeObjectId.value = objectId;
      return (
        <NativeChartTradeLinesLayerImpl
          {...props}
          onDragPriceLabelWidth={onDragPriceLabelWidth}
          orderDragState={drag as unknown as NativeOrderDragSharedValues}
          tradeLineScene={sceneWithOrder as never}
        />
      );
    };
    const { rerender } = render(layer(63_500, 'o'));
    rerender(layer(163_500, 'o'));
    rerender(layer(63_600, 'o'));
    expect(onDragPriceLabelWidth).not.toHaveBeenCalled();

    rerender(layer(63_600, ''));
    // '163,500.0': nine characters at the mock font's 7 px digit, plus the tag padding.
    expect(onDragPriceLabelWidth).toHaveBeenCalledExactlyOnceWith(
      'o',
      9 * 7 + NATIVE_TRADE_LINE_PRICE_LABEL_PADDING_X * 2,
    );
  });
});
