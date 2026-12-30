import type { ReactElement, ReactNode } from 'react';
import type { PriceLine } from '../../types';

import { matchFont, Line as SkiaLine } from '@shopify/react-native-skia';
import { describe, expect, it } from 'vitest';

import { DEFAULT_TRADE_LINE_LABEL_COLOR } from '../../constants';
import { getNativePriceLineTagId } from '../utils/priceAxisTagSources';
import { PRICE_AXIS_TAG_HEIGHT } from './nativeAxisTagLayout';
import { createNativeChartFrameFromPanes } from './nativeChartFrame';
import {
  NativePriceAxisTagAnimatedText,
  NativePriceAxisTagBox,
  NativePriceAxisTagStaticText,
} from './NativePriceAxisTag';
import { AnimatedPriceLine } from './NativePriceLineLayer';
import { measureNativeSkiaAxisCharacterWidth } from './nativeSkiaText';

function shared<T>(value: T) {
  return { value };
}

function sharedValueOf<T>(value: T | { value: T }): T {
  if (typeof value === 'object' && value !== null && 'value' in value) return value.value;
  return value;
}

function walkElements(node: ReactNode, visitor: (element: ReactElement) => void): void {
  if (node === null || node === undefined || typeof node === 'boolean') return;
  if (Array.isArray(node)) {
    for (const child of node) walkElements(child, visitor);
    return;
  }
  if (typeof node !== 'object' || !('props' in node)) return;

  const element = node as ReactElement;
  visitor(element);
  walkElements(element.props.children as ReactNode, visitor);
}

function collectElementsByType(root: ReactNode, type: unknown): ReactElement[] {
  const elements: ReactElement[] = [];
  walkElements(root, (element) => {
    if (element.type === type) elements.push(element);
  });
  return elements;
}

const frame = createNativeChartFrameFromPanes({
  dimensions: {
    width: 390,
    height: 420,
    margins: { bottom: 32, left: 62, right: 76, top: 24 },
  },
  panes: [{ id: 'main', type: 'main', top: 24, height: 364, yMin: 63000, yMax: 64000 }],
});

const sharedViewport = {
  startTime: shared(0),
  endTime: shared(100),
  priceMin: shared(63000),
  priceMax: shared(64000),
};


describe('native price line layers', () => {
  it('wires current-price axis tag primary and countdown text surfaces', () => {
    const axisFont = matchFont({ fontSize: 11 });
    const nowMs = shared(0);
    const line: PriceLine & { nativeAxisTagWidth: number } = {
      id: 'last-price',
      price: 63777,
      lineStyle: 'dotted',
      color: '#12c48b',
      label: {
        primaryText: '63,777.0',
      },
      countdownToTime: 10_000,
      renderLineOnCanvas: true,
      showAxisTag: true,
    };

    const layer = AnimatedPriceLine({
      axisFont,
      bracketDragState: {
        activeObjectId: shared(null),
        activeObjectType: shared(null),
        activeActionType: shared(null),
        activePrice: shared(0),
        startPrice: shared(0),
        startY: shared(0),
      },
      frame,
      line,
      nowMs,
      pricePrecision: 0.1,
      resolvedPriceAxisTags: shared([]),
      sharedViewport,
    });

    const staticTexts = collectElementsByType(layer, NativePriceAxisTagStaticText);
    const animatedTexts = collectElementsByType(layer, NativePriceAxisTagAnimatedText);
    const axisTag = collectElementsByType(layer, NativePriceAxisTagBox)[0];

    expect(staticTexts.map((element) => sharedValueOf<string>(element.props.text))).toEqual(['63,777.0']);
    expect(animatedTexts).toHaveLength(1);
    expect(sharedValueOf<string>(animatedTexts[0].props.text)).toBe('00:10');
    expect(sharedValueOf<number>(animatedTexts[0].props.x)).toBe(
      sharedValueOf<number>(axisTag.props.x) +
        Math.max(
          0,
          (sharedValueOf<number>(axisTag.props.width) -
            '00:10'.length * measureNativeSkiaAxisCharacterWidth(axisFont)) /
            2,
        ),
    );

    nowMs.value = 5_000;
    expect(sharedValueOf<string>(animatedTexts[0].props.text)).toBe('00:05');
  });

  it('draws the last trade from a live value of its own market and bar', () => {
    const axisFont = matchFont({ fontSize: 11 });
    const line = {
      id: 'last-trade',
      price: 63777,
      lineStyle: 'dotted' as const,
      color: '#12c48b',
      label: { primaryText: '63,777.0' },
      renderLineOnCanvas: true,
      showAxisTag: true,
      nativeLive: { market: 'BTCUSDT\n1', time: 1000 },
    };
    const liveLastTrade = shared<{
      market: string;
      time: number;
      price: number;
      color: string;
      tagTextColor: string;
      text: string;
      textWidth: number;
    } | null>({
      market: 'BTCUSDT\n1',
      time: 1000,
      price: 63600,
      color: '#f04465',
      // Darker than the line where the chart is light.
      tagTextColor: '#c23752',
      text: '63,600.0',
      textWidth: 30,
    });
    const render = () =>
      AnimatedPriceLine({
        axisFont,
        bracketDragState: {
          activeObjectId: shared(null),
          activeObjectType: shared(null),
          activeActionType: shared(null),
          activePrice: shared(0),
          startPrice: shared(0),
          startY: shared(0),
        },
        frame,
        line,
        liveLastTrade: liveLastTrade as never,
        nowMs: shared(0),
        pricePrecision: 0.1,
        resolvedPriceAxisTags: shared([]),
        sharedViewport,
      });
    const read = () => {
      const layer = render();
      const text = collectElementsByType(layer, NativePriceAxisTagStaticText)[0];
      const box = collectElementsByType(layer, NativePriceAxisTagBox)[0];
      const priceLine = collectElementsByType(layer, SkiaLine)[0];
      return {
        text: sharedValueOf<string>(text.props.text),
        textColor: sharedValueOf<string>(text.props.color),
        border: sharedValueOf<string>(box.props.borderColor),
        lineColor: sharedValueOf<string>(priceLine.props.color),
        y: sharedValueOf<{ y: number }>(priceLine.props.p1).y,
      };
    };

    const live = read();
    expect(live).toMatchObject({ text: '63,600.0', textColor: '#c23752', border: '#f04465', lineColor: '#f04465' });

    liveLastTrade.value = { ...liveLastTrade.value!, market: 'ETHUSDT\n1' };
    const committed = read();
    expect(committed).toMatchObject({ text: '63,777.0', textColor: '#12c48b', border: '#12c48b', lineColor: '#12c48b' });
    expect(committed.y).not.toBe(live.y);
  });

  it('renders native price-line tags with cached grow-only width', () => {
    const axisFont = matchFont({ fontSize: 11 });
    const line: PriceLine = {
      id: 'last-price',
      price: 63777,
      lineStyle: 'dotted',
      color: '#12c48b',
      label: {
        primaryText: '63,777.0',
      },
      nativeAxisTagWidth: 96,
      renderLineOnCanvas: true,
      showAxisTag: true,
    };

    const layer = AnimatedPriceLine({
      axisFont,
      bracketDragState: {
        activeObjectId: shared(null),
        activeObjectType: shared(null),
        activeActionType: shared(null),
        activePrice: shared(0),
        startPrice: shared(0),
        startY: shared(0),
      },
      frame,
      line,
      nowMs: shared(0),
      pricePrecision: 0.1,
      resolvedPriceAxisTags: shared([]),
      sharedViewport,
    });

    const axisTag = collectElementsByType(layer, NativePriceAxisTagBox)[0];

    expect(sharedValueOf<number>(axisTag.props.width)).toBe(96);
  });

  // `filled` is web's flag for a solid tag rather than an outline one. Native
  // ignored it and always filled, so the tags sat over the grid labels behind.
  // Unfilled still keeps the shared dark backing every other tag in the lane
  // uses - without it the grid reads straight through the tag.
  it('backs an unfilled price-axis tag like every other tag in the lane', () => {
    const axisFont = matchFont({ fontSize: 11 });
    const base: PriceLine = {
      id: 'last-price',
      price: 63777,
      lineStyle: 'dotted',
      color: '#12c48b',
      label: { primaryText: '63,777.0' },
      renderLineOnCanvas: true,
      showAxisTag: true,
    };
    const render = (line: PriceLine) =>
      AnimatedPriceLine({
        axisFont,
        bracketDragState: {
          activeObjectId: shared(null),
          activeObjectType: shared(null),
          activeActionType: shared(null),
          activePrice: shared(0),
          startPrice: shared(0),
          startY: shared(0),
        },
        frame,
        line,
        nowMs: shared(0),
        pricePrecision: 0.1,
        resolvedPriceAxisTags: shared([]),
        sharedViewport,
      });

    const outline = collectElementsByType(render(base), NativePriceAxisTagBox)[0];
    const solid = collectElementsByType(
      render({ ...base, label: { ...base.label, filled: true } }),
      NativePriceAxisTagBox,
    )[0];

    expect(outline.props.backgroundColor).toBe(DEFAULT_TRADE_LINE_LABEL_COLOR);
    expect(sharedValueOf<string>(outline.props.borderColor)).toBe('#12c48b');
    expect(solid.props.backgroundColor).toBe('rgba(18, 196, 139, 0.88)');
  });

  it('uses resolved native price-axis tag centers for price-line labels', () => {
    const axisFont = matchFont({ fontSize: 11 });
    const line: PriceLine = {
      id: 'last-price',
      price: 63777,
      lineStyle: 'dotted',
      color: '#12c48b',
      label: {
        primaryText: '63,777.0',
      },
      renderLineOnCanvas: true,
      showAxisTag: true,
    };

    const layer = AnimatedPriceLine({
      axisFont,
      bracketDragState: {
        activeObjectId: shared(null),
        activeObjectType: shared(null),
        activeActionType: shared(null),
        activePrice: shared(0),
        startPrice: shared(0),
        startY: shared(0),
      },
      frame,
      line,
      nowMs: shared(0),
      pricePrecision: 0.1,
      resolvedPriceAxisTags: shared([
        {
          id: getNativePriceLineTagId('last-price'),
          originalY: 105,
          centerY: 140,
          height: 22,
        },
      ]),
      sharedViewport,
    });

    const priceLine = collectElementsByType(layer, SkiaLine)[0];
    const axisTag = collectElementsByType(layer, NativePriceAxisTagBox)[0];
    const lineY = sharedValueOf<{ x: number; y: number }>(priceLine.props.p1).y;

    expect(sharedValueOf<number>(axisTag.props.y)).toBe(140 - PRICE_AXIS_TAG_HEIGHT / 2);
    expect(lineY).not.toBe(140);
  });

  it('keeps current-price line geometry live on shared viewport changes', () => {
    const axisFont = matchFont({ fontSize: 11 });
    const line: PriceLine = {
      id: 'last-price',
      price: 63777,
      lineStyle: 'dotted',
      color: '#12c48b',
      label: {
        primaryText: '63,777.0',
      },
      renderLineOnCanvas: true,
      showAxisTag: true,
    };
    const bracketDragState = {
      activeObjectId: shared(null),
      activeObjectType: shared(null),
      activeActionType: shared(null),
      activePrice: shared(0),
      startPrice: shared(0),
      startY: shared(0),
    };

    const liveViewport = {
      startTime: shared(0),
      endTime: shared(100),
      priceMin: shared(63000),
      priceMax: shared(64000),
    };
    const layer = AnimatedPriceLine({
      axisFont,
      bracketDragState,
      frame,
      line,
      nowMs: shared(0),
      pricePrecision: 0.1,
      resolvedPriceAxisTags: shared([]),
      sharedViewport: liveViewport,
    });

    const priceLine = collectElementsByType(layer, SkiaLine)[0];
    const axisTag = collectElementsByType(layer, NativePriceAxisTagBox)[0];
    const initialStart = sharedValueOf<{ x: number; y: number }>(priceLine.props.p1);
    const initialTagY = sharedValueOf<number>(axisTag.props.y);
    liveViewport.priceMin.value = 62000;
    liveViewport.priceMax.value = 65000;
    const updatedStart = sharedValueOf<{ x: number; y: number }>(priceLine.props.p1);
    const updatedTagY = sharedValueOf<number>(axisTag.props.y);

    expect(initialStart.x).toBe(frame.contentLeft);
    expect(updatedStart.x).toBe(frame.contentLeft);
    expect(updatedStart.y).not.toBe(initialStart.y);
    expect(updatedTagY).not.toBe(initialTagY);
  });

  it('wires static secondary price-axis text without the countdown surface', () => {
    const axisFont = matchFont({ fontSize: 11 });
    const line: PriceLine = {
      id: 'oracle-price',
      price: 63777,
      lineStyle: 'solid',
      color: '#8b929f',
      label: {
        primaryText: '63,777.0',
        secondaryText: 'Oracle',
      },
      renderLineOnCanvas: true,
      showAxisTag: true,
    };

    const layer = AnimatedPriceLine({
      axisFont,
      bracketDragState: {
        activeObjectId: shared(null),
        activeObjectType: shared(null),
        activeActionType: shared(null),
        activePrice: shared(0),
        startPrice: shared(0),
        startY: shared(0),
      },
      frame,
      line,
      nowMs: shared(0),
      pricePrecision: 0.1,
      resolvedPriceAxisTags: shared([]),
      sharedViewport,
    });

    const staticTexts = collectElementsByType(layer, NativePriceAxisTagStaticText);
    const animatedTexts = collectElementsByType(layer, NativePriceAxisTagAnimatedText);

    expect(staticTexts).toHaveLength(2);
    expect(staticTexts.map((element) => sharedValueOf<string>(element.props.text))).toEqual(['63,777.0', 'Oracle']);
    expect(sharedValueOf<number>(staticTexts[1].props.y)).toBeGreaterThan(
      sharedValueOf<number>(staticTexts[0].props.y),
    );
    expect(animatedTexts).toHaveLength(0);
  });
});
