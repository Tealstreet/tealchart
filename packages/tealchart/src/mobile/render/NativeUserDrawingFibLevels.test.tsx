import type { SkCanvas } from '@shopify/react-native-skia';
import type { ReactElement, ReactNode } from 'react';
import type { UserDrawing, UserDrawingAnchor } from '../../drawings';
import type { NativeFibLevelDrawing } from './nativeUserDrawingFibLevels';

import { createPicture, Picture, Skia } from '@shopify/react-native-skia';
import { describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_USER_DRAWING_STYLE,
  FIB_EXTENSION_LEVELS,
  FIB_RETRACEMENT_LEVELS,
  formatFibRetracementRatio,
} from '../../drawings';
import { createNativeChartFrameFromPanes } from './nativeChartFrame';
import { sharedPriceToNativeY, sharedTimeToNativeX } from './nativeSharedViewport';
import {
  AnimatedNativeFibLevelDrawing,
  AnimatedNativeFibLevelDrawingImpl,
  NativeUserDrawingLayerImpl,
} from './NativeUserDrawingLayer';

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>();
  return { ...actual, useMemo: <T,>(factory: () => T) => factory() };
});

// The package Skia mock's font reports a 3px descent; a bottom-baseline label sits that far above its y.
const MOCK_FONT_DESCENT = 3;

const frame = createNativeChartFrameFromPanes({
  dimensions: {
    width: 390,
    height: 480,
    margins: { bottom: 32, left: 62, right: 76, top: 36 },
  },
  panes: [{ id: 'main', type: 'main', top: 36, height: 412, yMin: 62000, yMax: 66000 }],
});

function createSharedViewport() {
  return {
    startTime: { value: 0 },
    endTime: { value: 100 },
    priceMin: { value: 62000 },
    priceMax: { value: 66000 },
  };
}

type SharedViewport = ReturnType<typeof createSharedViewport>;

const firstAnchor: UserDrawingAnchor = { time: 20, price: 63000 };
const secondAnchor: UserDrawingAnchor = { time: 60, price: 65000 };
// The trend-based extension's retrace: its levels project the first leg from here, out to this time.
const retraceAnchor: UserDrawingAnchor = { time: 80, price: 64000 };

function createFibDrawing(
  kind: NativeFibLevelDrawing['kind'],
  style: Partial<UserDrawing['style']> = {},
): NativeFibLevelDrawing {
  const base = {
    id: kind,
    paneId: 'main',
    visible: true,
    locked: false,
    createdAt: 1,
    updatedAt: 1,
    style: { ...DEFAULT_USER_DRAWING_STYLE, ...style },
  };
  return kind === 'trendBasedFibExtension'
    ? { ...base, kind, points: [firstAnchor, secondAnchor, retraceAnchor] }
    : { ...base, kind, points: [firstAnchor, secondAnchor] };
}

interface PaintedLine {
  moveTo: number[];
  lineTo: number[];
  color: unknown;
  dash: unknown;
}

interface PaintedText {
  text: string;
  x: number;
  y: number;
  color: unknown;
}

function flattenElements(node: ReactNode): ReactElement[] {
  if (!node) return [];
  if (Array.isArray(node)) return node.flatMap(flattenElements);
  if (typeof node === 'object' && 'type' in node && 'props' in node) {
    const element = node as ReactElement<{ children?: ReactNode }>;
    return [element, ...flattenElements(element.props.children)];
  }
  return [];
}

/** Mounts the native fib drawing and reads its picture the way Skia does: on demand, from the live viewport. */
function mountFibDrawing(drawing: NativeFibLevelDrawing, sharedViewport: SharedViewport, pricePrecision?: number) {
  const element = AnimatedNativeFibLevelDrawingImpl({
    drawing,
    frame,
    opacity: 1,
    pricePrecision,
    selected: false,
    sharedViewport,
  }) as ReactElement;
  const pictureElement = flattenElements(element).find((child) => child.type === Picture) as ReactElement<{
    picture: { value: unknown };
  }>;

  return () => {
    const lines: PaintedLine[] = [];
    const texts: PaintedText[] = [];
    const canvas = {
      drawPath: vi.fn(
        (
          path: { moveTo: { mock: { calls: number[][] } }; lineTo: { mock: { calls: number[][] } } },
          paint: { setColor: { mock: { lastCall?: unknown[] } }; setPathEffect: { mock: { lastCall?: unknown[] } } },
        ) => {
          lines.push({
            moveTo: path.moveTo.mock.calls[0]!,
            lineTo: path.lineTo.mock.calls[0]!,
            color: paint.setColor.mock.lastCall?.[0],
            dash: paint.setPathEffect.mock.lastCall?.[0],
          });
        },
      ),
      drawText: vi.fn((text: string, x: number, y: number, paint: { setColor: { mock: { lastCall?: unknown[] } } }) => {
        texts.push({ text, x, y, color: paint.setColor.mock.lastCall?.[0] });
      }),
    } as unknown as SkCanvas;
    vi.mocked(createPicture).mockImplementationOnce((paint) => {
      paint?.(canvas);
      return {} as ReturnType<typeof createPicture>;
    });
    void pictureElement.props.picture.value;
    return { lines, texts };
  };
}

/** The price of level 0, and the way to level 1: a retracement runs back from the end of the move. */
function levelBasis(kind: NativeFibLevelDrawing['kind']) {
  const move = secondAnchor.price - firstAnchor.price;
  if (kind === 'fibRetracement') return { basePrice: secondAnchor.price, leg: -move };
  return { basePrice: kind === 'trendBasedFibExtension' ? retraceAnchor.price : firstAnchor.price, leg: move };
}

/** What each level must be, read off the candle projection rather than the drawing code. */
function expectedLevels(
  kind: NativeFibLevelDrawing['kind'],
  levels: readonly number[],
  sharedViewport: SharedViewport,
) {
  // A trend-based extension spans its first and third anchors and projects the first leg from the retrace.
  const endAnchor = kind === 'trendBasedFibExtension' ? retraceAnchor : secondAnchor;
  const { basePrice, leg } = levelBasis(kind);
  const firstX = sharedTimeToNativeX(firstAnchor.time, sharedViewport, frame);
  const endX = sharedTimeToNativeX(endAnchor.time, sharedViewport, frame);
  const left = Math.min(firstX, endX);
  const right = Math.max(firstX, endX);
  return levels.map((ratio) => {
    const price = basePrice + leg * ratio;
    const y = sharedPriceToNativeY(price, sharedViewport, frame);
    return { left, right, price, ratio, y };
  });
}

function expectLevelsAnchored(
  paint: ReturnType<typeof mountFibDrawing>,
  kind: NativeFibLevelDrawing['kind'],
  levels: readonly number[],
  sharedViewport: SharedViewport,
) {
  const { lines, texts } = paint();
  const expected = expectedLevels(kind, levels, sharedViewport);
  expect(lines).toHaveLength(expected.length);
  expect(texts).toHaveLength(expected.length);
  expected.forEach((level, index) => {
    expect(lines[index]!.moveTo[0]).toBeCloseTo(level.left, 6);
    expect(lines[index]!.moveTo[1]).toBeCloseTo(level.y, 6);
    expect(lines[index]!.lineTo[0]).toBeCloseTo(level.right, 6);
    expect(lines[index]!.lineTo[1]).toBeCloseTo(level.y, 6);
    expect(texts[index]!.text).toBe(`${formatFibRetracementRatio(level.ratio)} ${level.price.toFixed(2)}`);
    expect(texts[index]!.x).toBeCloseTo(level.left + 4, 6);
    expect(texts[index]!.y).toBeCloseTo(level.y - 2 - MOCK_FONT_DESCENT, 6);
  });
  return expected;
}

const FIB_CASES = [
  { kind: 'fibRetracement', levels: FIB_RETRACEMENT_LEVELS },
  { kind: 'fibExtension', levels: FIB_EXTENSION_LEVELS },
  { kind: 'trendBasedFibExtension', levels: FIB_EXTENSION_LEVELS },
] as const;

describe('native fib level drawings', () => {
  it.each(FIB_CASES)('$kind keeps every level on its price through zoom, pan and price scale', ({ kind, levels }) => {
    const sharedViewport = createSharedViewport();
    const paint = mountFibDrawing(createFibDrawing(kind), sharedViewport);

    const initial = expectLevelsAnchored(paint, kind, levels, sharedViewport);
    const { basePrice, leg } = levelBasis(kind);
    expect(initial[0]!.price).toBe(basePrice);
    expect(initial[levels.indexOf(1)]!.price).toBe(basePrice + leg);

    // Time zoom in, then out: x follows the anchors' times, y does not move.
    sharedViewport.startTime.value = 30;
    sharedViewport.endTime.value = 50;
    const zoomedIn = expectLevelsAnchored(paint, kind, levels, sharedViewport);
    expect(zoomedIn[0]!.right - zoomedIn[0]!.left).toBeGreaterThan(initial[0]!.right - initial[0]!.left);
    expect(zoomedIn.map((level) => level.y)).toEqual(initial.map((level) => level.y));

    sharedViewport.startTime.value = -200;
    sharedViewport.endTime.value = 300;
    expectLevelsAnchored(paint, kind, levels, sharedViewport);

    // Pan.
    sharedViewport.startTime.value = 40;
    sharedViewport.endTime.value = 140;
    expectLevelsAnchored(paint, kind, levels, sharedViewport);

    // Price scale: compress, then stretch. Every level must stay on its own price.
    sharedViewport.priceMin.value = 58000;
    sharedViewport.priceMax.value = 70000;
    const compressed = expectLevelsAnchored(paint, kind, levels, sharedViewport);
    expect(compressed[1]!.y).not.toBeCloseTo(initial[1]!.y, 1);

    sharedViewport.priceMin.value = 63800;
    sharedViewport.priceMax.value = 64200;
    expectLevelsAnchored(paint, kind, levels, sharedViewport);
  });

  it('paints levels in the line colour and style and labels in the text colour, as web does', () => {
    const sharedViewport = createSharedViewport();
    const { lines, texts } = mountFibDrawing(
      createFibDrawing('fibRetracement', { lineColor: '#ff8800', lineStyle: 'dashed', textColor: '#00ff88' }),
      sharedViewport,
    )();

    expect(new Set(lines.map((line) => line.color))).toEqual(new Set(['#ff8800']));
    expect(new Set(lines.map((line) => JSON.stringify(line.dash)))).toEqual(
      new Set([JSON.stringify(Skia.PathEffect.MakeDash([6, 4], 0))]),
    );
    expect(new Set(texts.map((text) => text.color))).toEqual(new Set(['#00ff88']));
  });

  it("shows level prices in the market's decimals, as web does", () => {
    const levels = (pricePrecision?: number) =>
      mountFibDrawing(createFibDrawing('fibRetracement'), createSharedViewport(), pricePrecision)().texts[0]!.text;
    expect(levels(0.00001)).toBe(`0 ${secondAnchor.price.toFixed(5)}`);
    expect(levels(1)).toBe(`0 ${secondAnchor.price.toFixed(0)}`);
    expect(levels()).toBe(`0 ${secondAnchor.price.toFixed(2)}`);
  });

  it('honours hidden lines and hidden labels', () => {
    const sharedViewport = createSharedViewport();
    const hiddenLines = mountFibDrawing(createFibDrawing('fibExtension', { lineVisible: false }), sharedViewport)();
    expect(hiddenLines.lines).toHaveLength(0);
    expect(hiddenLines.texts).toHaveLength(FIB_EXTENSION_LEVELS.length);

    const hiddenLabels = mountFibDrawing(createFibDrawing('fibExtension', { labelsVisible: false }), sharedViewport)();
    expect(hiddenLabels.lines).toHaveLength(FIB_EXTENSION_LEVELS.length);
    expect(hiddenLabels.texts).toHaveLength(0);
  });

  it.each(FIB_CASES)('paints nothing for a hidden $kind, as web does', ({ kind }) => {
    const hidden = { ...createFibDrawing(kind), visible: false };
    const { lines, texts } = mountFibDrawing(hidden, createSharedViewport())();
    expect({ lines: lines.length, texts: texts.length }).toEqual({ lines: 0, texts: 0 });
  });

  it('routes every fib level kind through the fib painter in the drawing layer', () => {
    const drawings = FIB_CASES.map(({ kind }) => createFibDrawing(kind));
    const layer = NativeUserDrawingLayerImpl({
      draftAnchors: [],
      entries: drawings.map((drawing) => ({ drawing, phase: 'committed' as const, selected: false })),
      frame,
      plotPrimitiveClip: {
        value: {
          x: frame.contentLeft,
          y: frame.mainPane.top,
          width: frame.contentWidth,
          height: frame.mainPane.height,
        },
      } as never,
      pricePrecision: 0.001,
      sharedViewport: createSharedViewport() as never,
    }) as ReactElement<{ children?: ReactNode }>;

    const fibChildren = flattenElements(layer.props.children).filter(
      (child) => child.type === AnimatedNativeFibLevelDrawing,
    );
    expect(fibChildren.map((child) => (child.props as { drawing: UserDrawing }).drawing.kind)).toEqual([
      'fibRetracement',
      'fibExtension',
      'trendBasedFibExtension',
    ]);
    expect(fibChildren.map((child) => (child.props as { pricePrecision?: number }).pricePrecision)).toEqual([
      0.001, 0.001, 0.001,
    ]);
  });
});
