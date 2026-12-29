import type { ReactElement, ReactNode } from 'react';
import type { RenderOptions } from '../../types';

import { matchFont, RoundedRect } from '@shopify/react-native-skia';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createBarSlotGrid } from '../../interaction/crosshairSnap';
import {
  resolveNativeCrosshairContextMenuButtonLayout,
  resolveNativeCrosshairPriceLabelLayout,
  resolveNativeCrosshairSnappedY,
} from '../interaction/nativeCrosshairContextMenu';
import { createNativePriceAxisLane } from '../utils/nativePriceAxisLane';
import { createNativeChartFrameFromPanes } from './nativeChartFrame';
import { NativeCrosshairLayerImpl } from './NativeCrosshairLayer';
import { NativeAnimatedSkiaText } from './nativeSkiaText';

function shared<T>(value: T) {
  return { value };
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

function valueOf<T>(prop: T | { value: T }): T {
  if (typeof prop === 'object' && prop !== null && 'value' in prop) return (prop as { value: T }).value;
  return prop as T;
}

const frame = createNativeChartFrameFromPanes({
  dimensions: {
    width: 390,
    height: 420,
    margins: { bottom: 32, left: 62, right: 90, top: 24 },
  },
  panes: [{ id: 'main', type: 'main', top: 24, height: 364, yMin: 63000, yMax: 64000 }],
});

const sharedViewport = {
  startTime: shared(0),
  endTime: shared(60_000),
  priceMin: shared(63000),
  priceMax: shared(64000),
};

function renderCrosshair(hasContextMenu = false, viewport = sharedViewport, interval = '1') {
  return NativeCrosshairLayerImpl({
    axisFont: matchFont({ fontSize: 11 }),
    crosshair: {
      visible: shared(true),
      x: shared(200),
      y: shared(180),
      dragOriginX: shared(200),
      dragOriginY: shared(180),
    },
    frame,
    hasContextMenu,
    barSlotGrid: createBarSlotGrid(interval),
    options: { crosshairColor: '#888888', backgroundColor: '#131722' } as RenderOptions,
    pricePrecision: 0.1,
    sharedViewport: viewport,
  });
}

// The crosshair renders its own price-axis tag rather than going through the
// shared lane primitives, so nothing else guards its geometry. These pin it
// before it is moved onto the shared renderer.
describe('NativeCrosshairLayer price axis tag', () => {
  it('pins the price tag to the crosshair rather than any stacked position', () => {
    const boxes = collectElementsByType(renderCrosshair(), RoundedRect);
    const priceBox = boxes[0];
    const snappedY = resolveNativeCrosshairSnappedY(frame, sharedViewport, 180, 0.1);

    expect(valueOf<number>(priceBox.props.y) + valueOf<number>(priceBox.props.height) / 2).toBe(snappedY);
  });

  it('uses the full price-axis lane width for the price tag', () => {
    const boxes = collectElementsByType(renderCrosshair(), RoundedRect);
    const priceBox = boxes[0];

    expect(valueOf<number>(priceBox.props.width)).toBe(createNativePriceAxisLane(frame).width);
  });

  it('keeps the price and time tags the same height', () => {
    const boxes = collectElementsByType(renderCrosshair(), RoundedRect);

    expect(valueOf<number>(boxes[0].props.height)).toBe(valueOf<number>(boxes[1].props.height));
  });

  // The tag is the lane, so the button beside it cannot move as the price under
  // the finger gains and loses digits.
  it('keeps the context menu button pinned wherever the price lands in the lane', () => {
    const short = resolveNativeCrosshairContextMenuButtonLayout(frame, 180, 0.1, '1.0');
    const long = resolveNativeCrosshairContextMenuButtonLayout(frame, 180, 0.1, '1,234.5');

    expect(long.centerX).toBe(short.centerX);
  });
});

describe('NativeCrosshairLayer time tag', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('reads the open time of every hourly candle in a half-hour time zone', () => {
    vi.stubEnv('TZ', 'Asia/Kolkata');
    const hour = 3_600_000;
    const start = Date.parse('2026-12-24');
    const texts = Array.from({ length: 48 }, (_, index) => {
      const viewport = {
        ...sharedViewport,
        startTime: shared(start + index * hour + 0.37),
        endTime: shared(start + (index + 97) * hour),
      };
      const labels = collectElementsByType(renderCrosshair(false, viewport, '60'), NativeAnimatedSkiaText);
      return valueOf<string>(labels.at(-1)!.props.text);
    });

    expect(texts.filter((text) => !/^\d{1,2}:30$/.test(text))).toEqual([]);
    expect(new Set(texts).size).toBe(24);
  });
});
