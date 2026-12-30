import type { SkCanvas } from '@shopify/react-native-skia';
import type { OrderLineRenderData, PositionLineRenderData } from '../../types';
import type { NativeTradeLabelLayout } from '../interaction/nativeTradeLineHitTest';
import type { NativeResolvedPriceAxisTag } from '../utils/priceAxisTagLayout';
import type { NativeTradeLineGeometry } from '../utils/tradeLineLayout';
import type { NativeTradeLinePaintConfig } from './nativeTradeLinePainter';

import { matchFont } from '@shopify/react-native-skia';
import { describe, expect, it, vi } from 'vitest';

import { NATIVE_PRICE_AXIS_TAG_SIZING } from '../../utils/priceAxisTagSizing';
import { resolveHeldNativePriceAxisTagCenters } from '../interaction/nativeTradeLineHitTest';
import {
  getNativePriceAxisSingleLineTextBaselineOffset,
  indexNativeResolvedPriceAxisTags,
} from '../utils/priceAxisTagLayout';
import { createNativePriceAxisTagSources, getNativeTradeLineTagId } from '../utils/priceAxisTagSources';
import { createNativeChartFrameFromPanes } from './nativeChartFrame';

interface RecordedPaint {
  color: string;
  alpha: number;
  style: number;
  strokeWidth: number;
  dash: number[] | null;
}

type DrawOp =
  | { op: 'line'; x1: number; y1: number; x2: number; y2: number; paint: RecordedPaint }
  | { op: 'path'; path: unknown; paint: RecordedPaint }
  | { op: 'text'; text: string; x: number; y: number; paint: RecordedPaint }
  | { op: 'rrect'; x: number; y: number; width: number; height: number; paint: RecordedPaint };

interface RecordedPicture {
  ops: DrawOp[];
}

// A canvas that resolves translations and replays nested pictures, so assertions
// read absolute positions the way they land on screen.
function createRecordingCanvas() {
  const ops: DrawOp[] = [];
  const offsets = [0];
  const dy = () => offsets[offsets.length - 1];
  const snapshot = (paint: RecordedPaint) => ({ ...paint, dash: paint.dash ? [...paint.dash] : null });
  const canvas = {
    save: () => offsets.push(dy()),
    restore: () => offsets.pop(),
    translate: (_x: number, y: number) => {
      offsets[offsets.length - 1] += y;
    },
    drawLine: (x1: number, y1: number, x2: number, y2: number, paint: RecordedPaint) =>
      ops.push({ op: 'line', x1, y1: y1 + dy(), x2, y2: y2 + dy(), paint: snapshot(paint) }),
    drawPath: (path: unknown, paint: RecordedPaint) => ops.push({ op: 'path', path, paint: snapshot(paint) }),
    drawText: (text: string, x: number, y: number, paint: RecordedPaint) =>
      ops.push({ op: 'text', text, x, y: y + dy(), paint: snapshot(paint) }),
    drawRRect: (rrect: { rect: { x: number; y: number; width: number; height: number } }, paint: RecordedPaint) =>
      ops.push({ op: 'rrect', ...rrect.rect, y: rrect.rect.y + dy(), paint: snapshot(paint) }),
    drawPicture: (picture: RecordedPicture) => {
      for (const op of picture.ops)
        ops.push(
          'y' in op ? { ...op, y: op.y + dy() } : op.op === 'line' ? { ...op, y1: op.y1 + dy(), y2: op.y2 + dy() } : op,
        );
    },
  };
  return { canvas, ops };
}

vi.mock('@shopify/react-native-skia', async () => {
  const actual = await vi.importActual<Record<string, Record<string, unknown>>>('@shopify/react-native-skia');
  return {
    ...actual,
    Skia: {
      ...actual.Skia,
      Paint: () => {
        const paint = {
          color: '',
          alpha: 1,
          style: 0,
          strokeWidth: 0,
          dash: null as number[] | null,
          setAntiAlias: () => undefined,
          setColor: (color: string) => {
            paint.color = color;
          },
          getAlphaf: () => paint.alpha,
          setAlphaf: (alpha: number) => {
            paint.alpha = alpha;
          },
          setStyle: (style: number) => {
            paint.style = style;
          },
          setStrokeWidth: (width: number) => {
            paint.strokeWidth = width;
          },
          setPathEffect: (effect: { segments: number[] }) => {
            paint.dash = effect.segments;
          },
        };
        return paint;
      },
      PictureRecorder: () => {
        let recording: ReturnType<typeof createRecordingCanvas> | null = null;
        return {
          beginRecording: () => {
            recording = createRecordingCanvas();
            return recording.canvas;
          },
          finishRecordingAsPicture: () => ({ ops: recording!.ops }),
          dispose: () => undefined,
        };
      },
    },
  };
});

const {
  findNativeTradeLineDragTarget,
  getNativeTradeLineArtCache,
  isSameNativeTradeLineArtValue,
  NATIVE_TRADE_LINE_ART_GENERATION_SIZE,
  paintNativeTradeLines,
  recordNativeTradeLineAssets,
  resolveHeldNativeTradeLinePlacement,
  resolveLiveNativeTradeLinePlacement,
  resolveNativeTradeAxisTagOverflows,
  resolveNativeTradeLineDragTag,
} = await import('./nativeTradeLinePainter');
const { buildNativeTradeLineScene } = await import('./nativeTradeLineScene');

function shared<T>(value: T) {
  return { value };
}

const frame = createNativeChartFrameFromPanes({
  dimensions: { width: 390, height: 420, margins: { bottom: 32, left: 62, right: 76, top: 24 } },
  panes: [{ id: 'main', type: 'main', top: 24, height: 364, yMin: 63000, yMax: 64000 }],
});
const sharedViewport = {
  startTime: shared(0),
  endTime: shared(100),
  priceMin: shared(63000),
  priceMax: shared(64000),
};
const TAG_HEIGHT = NATIVE_PRICE_AXIS_TAG_SIZING.trade.height;
const LABEL_HEIGHT = 18;
const axisFont = matchFont({ fontSize: 11 });
const fonts = { axisFont, smallFont: matchFont({ fontSize: 10 }), textFont: matchFont({ fontSize: 11 }) };
const config: NativeTradeLinePaintConfig = {
  frame,
  pricePrecision: 0.1,
  priceCharacterWidth: 7,
  tradeAxisTagHeight: TAG_HEIGHT,
  tradeAxisTagTextBaselineOffset: getNativePriceAxisSingleLineTextBaselineOffset(TAG_HEIGHT),
  tradeLabelHeight: LABEL_HEIGHT,
};
const projectedY = (price: number) => frame.mainPane.top + ((64000 - price) / 1000) * frame.mainPane.height;

function geometryFor(objectType: 'order' | 'position', objectId: string, price: number): NativeTradeLineGeometry {
  return {
    objectType,
    objectId,
    price,
    fitting: { mode: 'full', hiddenActionTypes: [], hiddenSegmentIndexes: [], truncatedSegmentIndexes: [] },
    priceLabelText: '63,777.0',
    priceLabelTextX: 320,
    labelX: 80,
    labelWidth: 220,
    leftLineStartX: 62,
    leftLineEndX: 78,
    rightLineStartX: 302,
    rightLineEndX: 318,
    priceLabelX: 322,
    priceLabelWidth: 64,
    segments: [
      {
        text: 'Long',
        displayText: 'Long',
        x: 80,
        width: 48,
        textX: 90,
        backgroundColor: '#20242a',
        textColor: '#18aee8',
        borderColor: '#18aee8',
        accentColor: '#18aee8',
        corners: 'left',
      },
      {
        text: '0.0034',
        displayText: '0.0034',
        x: 128,
        width: 70,
        textX: 138,
        backgroundColor: '#18aee8',
        textColor: '#101418',
        borderColor: '#18aee8',
        corners: 'none',
      },
      {
        text: '+$1.33 (+0.17%)',
        displayText: '+$1.33 (+0.17%)',
        x: 198,
        width: 124,
        textX: 208,
        backgroundColor: '#12c48b',
        textColor: '#101418',
        borderColor: '#12c48b',
        corners: 'none',
      },
    ],
    buttons: [
      {
        type: 'reverse',
        icon: '⇄',
        displayIcon: '⇄',
        x: 322,
        width: 16,
        textX: 324,
        backgroundColor: '#20242a',
        iconColor: '#18aee8',
        borderColor: '#18aee8',
        corners: 'none',
      },
      {
        type: 'close',
        icon: '×',
        displayIcon: '×',
        x: 338,
        width: 16,
        textX: 342,
        backgroundColor: '#20242a',
        iconColor: '#18aee8',
        borderColor: '#18aee8',
        corners: 'right',
      },
      {
        type: 'tp',
        icon: 'TP',
        displayIcon: 'TP',
        x: 360,
        width: 26,
        textX: 366,
        backgroundColor: '#12c48b',
        iconColor: '#101418',
        borderColor: '#12c48b',
        corners: 'left',
      },
      {
        type: 'sl',
        icon: 'SL',
        displayIcon: 'SL',
        x: 386,
        width: 26,
        textX: 392,
        backgroundColor: '#ff7a1a',
        iconColor: '#101418',
        borderColor: '#ff7a1a',
        corners: 'right',
      },
    ],
    bracketConnector: null,
    dragZone: null,
    actionZones: [],
    tagColors: { backgroundColor: '#20242a', textColor: '#18aee8' },
  };
}

function lineFor(id: string, price: number, overrides: Partial<OrderLineRenderData> = {}) {
  return {
    id,
    price,
    lineColor: '#18aee8',
    lineStyle: 2,
    lineWidth: 1,
    bodyBackgroundColor: '#20242a',
    bodyTextColor: '#18aee8',
    ...overrides,
  } as OrderLineRenderData & PositionLineRenderData;
}

function sceneOf(
  entries: {
    type: 'order' | 'position';
    id: string;
    price: number;
    line?: Partial<OrderLineRenderData>;
    geometry?: Partial<NativeTradeLineGeometry>;
  }[],
) {
  return buildNativeTradeLineScene({
    geometries: entries.map((entry) => ({ ...geometryFor(entry.type, entry.id, entry.price), ...entry.geometry })),
    getOrderObjectId: (line) => line.id,
    getPositionObjectId: (line) => line.id,
    orderLines: entries
      .filter((entry) => entry.type === 'order')
      .map((entry) => lineFor(entry.id, entry.price, entry.line)),
    positionLines: entries
      .filter((entry) => entry.type === 'position')
      .map((entry) => lineFor(entry.id, entry.price, entry.line)),
    priceCharacterWidth: config.priceCharacterWidth,
    tradeLabelHeight: LABEL_HEIGHT,
  });
}

function live(
  line: ReturnType<typeof sceneOf>['lines'][number],
  {
    axisTags = [],
    ...overrides
  }: Partial<Parameters<typeof resolveLiveNativeTradeLinePlacement>[1]> & {
    axisTags?: readonly NativeResolvedPriceAxisTag[];
  } = {},
) {
  return resolveLiveNativeTradeLinePlacement(line, {
    config,
    dragObjectId: '',
    dragPrice: 0,
    axisTagsById: indexNativeResolvedPriceAxisTags(axisTags),
    sharedViewport,
    ...overrides,
  });
}

function paintFrame(scene: ReturnType<typeof sceneOf>, dragObjectId = '', dragPrice = 0) {
  const assets = recordNativeTradeLineAssets(scene, fonts as never, config, false);
  const placements = scene.lines.map((line) => live(line, { dragObjectId, dragPrice }));
  const dragged = findNativeTradeLineDragTarget(scene, dragObjectId);
  const dragTag = dragged
    ? {
        line: dragged,
        tag: resolveNativeTradeLineDragTag(dragged, { config, dragPrice, draggedMaxWidth: 0, sharedViewport }),
      }
    : null;
  const { canvas, ops } = createRecordingCanvas();
  paintNativeTradeLines(canvas as unknown as SkCanvas, assets, placements, dragTag, fonts as never, config);
  return ops;
}

const texts = (ops: DrawOp[]) => ops.flatMap((op) => (op.op === 'text' ? [op.text] : []));

describe('the trade-line scene', () => {
  it('keeps geometry order, which carries the selection promotion, and skips lines with no render data', () => {
    const scene = buildNativeTradeLineScene({
      geometries: [
        geometryFor('position', 'p', 63777),
        geometryFor('order', 'missing', 63400),
        geometryFor('order', 'o', 63500),
      ],
      getOrderObjectId: (line) => line.id,
      getPositionObjectId: (line) => line.id,
      orderLines: [lineFor('o', 63500), lineFor('o', 63600)],
      positionLines: [lineFor('p', 63777)],
      priceCharacterWidth: 7,
      tradeLabelHeight: LABEL_HEIGHT,
    });

    expect(scene.lines.map((line) => line.objectId)).toEqual(['p', 'o']);
    // The first line with an id wins, as the per-line lookup it replaces did.
    expect(scene.lines[1].price).toBe(63500);
  });
});

describe('painting a trade line', () => {
  it('draws the label body: every segment and text button, strokes for reverse and close', () => {
    const ops = paintFrame(sceneOf([{ type: 'position', id: 'p', price: 63777 }]));
    const labelTop = projectedY(63777) - LABEL_HEIGHT / 2;

    expect(texts(ops)).toEqual(['Long', '0.0034', '+$1.33 (+0.17%)', 'TP', 'SL', '63,777.0']);
    const strokes = ops.filter((op) => op.op === 'line' && op.paint.color === '#18aee8' && op.paint.strokeWidth !== 1);
    // Four for reverse, two for close, all inside the label row.
    expect(
      strokes.filter((op) => op.op === 'line' && op.y1 >= labelTop && op.y1 <= labelTop + LABEL_HEIGHT),
    ).toHaveLength(6);
    const long = ops.find((op) => op.op === 'text' && op.text === 'Long');
    expect(long).toMatchObject({ x: 90, y: labelTop + LABEL_HEIGHT / 2 + 4 });
  });

  it('dashes the line itself and keeps it on its price', () => {
    const ops = paintFrame(sceneOf([{ type: 'position', id: 'p', price: 63777 }]));
    const lines = ops.filter((op) => op.op === 'line' && op.paint.dash);

    expect(lines).toHaveLength(2);
    for (const line of lines) {
      expect(line).toMatchObject({
        y1: projectedY(63777),
        y2: projectedY(63777),
        paint: { dash: [4, 4], strokeWidth: 1 },
      });
    }
  });

  it('fades a line awaiting its callback, the way its group opacity did', () => {
    const ops = paintFrame(
      sceneOf([{ type: 'order', id: 'o', price: 63500, line: { actionState: { isAwaitingCallback: true } as never } }]),
    );

    expect(ops.length).toBeGreaterThan(0);
    expect(ops.every((op) => op.paint.alpha === 0.55)).toBe(true);
  });

  it('draws nothing for a line off the main pane', () => {
    expect(paintFrame(sceneOf([{ type: 'order', id: 'o', price: 70000 }]))).toEqual([]);
  });

  it('draws lines in scene order, each with its own label and tag', () => {
    const ops = paintFrame(
      sceneOf([
        { type: 'position', id: 'p', price: 63777 },
        { type: 'order', id: 'o', price: 63500, geometry: { segments: [], buttons: [], priceLabelText: '63,500.0' } },
      ]),
    );

    expect(texts(ops)).toEqual(['Long', '0.0034', '+$1.33 (+0.17%)', 'TP', 'SL', '63,777.0', '63,500.0']);
  });

  it('floats the dragged order tag above every other line', () => {
    const ops = paintFrame(
      sceneOf([
        { type: 'order', id: 'o', price: 63500, geometry: { segments: [], buttons: [] } },
        { type: 'position', id: 'p', price: 63777, geometry: { segments: [], buttons: [] } },
      ]),
      'o',
      63600,
    );

    // The dragged line's own tag stands down; the floating one is drawn last.
    expect(texts(ops)).toEqual(['63,777.0', '63,600.0']);
  });
});

describe('where a live trade line draws', () => {
  const [position] = sceneOf([{ type: 'position', id: 'position-btc', price: 63777 }]).lines;
  const [order] = sceneOf([{ type: 'order', id: 'order-btc', price: 63500 }]).lines;

  it('puts line, label and tag on the price when nothing stacks', () => {
    expect(live(position)).toMatchObject({
      visible: true,
      lineY: projectedY(63777),
      labelY: projectedY(63777) - LABEL_HEIGHT / 2,
      tagY: projectedY(63777) - TAG_HEIGHT / 2,
      tagVisible: true,
    });
  });

  // TEAL-272: only the axis tag de-overlaps; the label stays on its line.
  it('keeps the label on its line while its axis tag is de-overlapped', () => {
    const stacked = [
      { id: getNativeTradeLineTagId('position', 'position-btc'), originalY: 105, centerY: 140, height: 18 },
    ];
    const placement = live(position, { axisTags: stacked });

    expect(placement.lineY).toBeCloseTo(projectedY(63777));
    expect(placement.labelY).toBeCloseTo(projectedY(63777) - LABEL_HEIGHT / 2, 5);
    expect(placement.tagY).toBe(140 - TAG_HEIGHT / 2);
  });

  // A tag that gave way to last trade must not carry the label with it.
  it('keeps the label on its price when only the axis tag stacks', () => {
    const tagId = getNativeTradeLineTagId('position', 'position-btc');
    const placement = live(position, {
      axisTags: [{ id: tagId, originalY: projectedY(63777), centerY: projectedY(63777) + 26, height: 18 }],
    });

    expect(placement.labelY).toBeCloseTo(projectedY(63777) - LABEL_HEIGHT / 2, 5);
    expect(placement.tagY).toBeCloseTo(projectedY(63777) + 26 - TAG_HEIGHT / 2, 5);
  });

  it('hands the dragged order its tag over to the floating overlay', () => {
    expect(live(order, { dragObjectId: 'order-btc', dragPrice: 63_800 })).toMatchObject({
      lineY: projectedY(63_800),
      tagVisible: false,
    });
    expect(live(order, { dragObjectId: 'another', dragPrice: 63_800 })).toMatchObject({
      lineY: projectedY(63_500),
      tagVisible: true,
    });
    // A position is never an order drag, even under the same id.
    expect(live(position, { dragObjectId: 'position-btc', dragPrice: 63_800 }).tagVisible).toBe(true);
  });

  it('renders the full price when the tag grows left of the axis lane', () => {
    const [wide] = sceneOf([
      {
        type: 'position',
        id: 'wide',
        price: 63777,
        geometry: { priceLabelText: '63,777.000000', priceLabelX: 250, priceLabelWidth: 136, rightLineEndX: 248 },
      },
    ]).lines;
    const ops = paintFrame({ lines: [wide] });
    const tag = ops.find((op) => op.op === 'rrect');

    expect(texts(ops)).toContain('63,777.000000');
    expect(tag && tag.op === 'rrect' ? tag.x : Infinity).toBeLessThan(frame.priceAxisLeft);
  });
});

describe('the floating drag tag', () => {
  const [order] = sceneOf([{ type: 'order', id: 'order-btc', price: 63500 }]).lines;

  it('pins to the drag price instead of a stacked position', () => {
    const tag = resolveNativeTradeLineDragTag(order, { config, dragPrice: 63_500, draggedMaxWidth: 0, sharedViewport });

    expect(tag.y + TAG_HEIGHT / 2).toBeCloseTo(projectedY(63_500), 4);
  });

  it('keeps the widest price the drag reached', () => {
    const tag = resolveNativeTradeLineDragTag(order, {
      config,
      dragPrice: 63_500,
      draggedMaxWidth: 140,
      sharedViewport,
    });

    expect(tag.width).toBe(140);
    expect(tag.x + tag.width).toBe(order.body.priceLabelX + order.body.priceLabelWidth);
  });

  it('is absent when nothing is being dragged', () => {
    expect(findNativeTradeLineDragTarget({ lines: [order] }, '')).toBeNull();
  });
});

describe('where a held trade line draws', () => {
  const [position] = sceneOf([{ type: 'position', id: 'position-btc', price: 63777 }]).lines;
  const heldTradeLabelLayout: NativeTradeLabelLayout = {
    axisTags: [{ id: getNativeTradeLineTagId('position', 'position-btc'), originalY: 0, centerY: 200, height: 18 }],
    staticPriceScale: { top: 24, height: 364, priceMin: 62900, priceMax: 63900 },
  };

  it('reads the held scale and tag stack the hit tests read, with the label on its line', () => {
    const heldY = 24 + ((63900 - 63777) / 1000) * 364;
    const placement = resolveHeldNativeTradeLinePlacement(position, {
      config,
      dragObjectId: '',
      heldPriceScale: heldTradeLabelLayout.staticPriceScale,
      axisTagsById: indexNativeResolvedPriceAxisTags(heldTradeLabelLayout.axisTags),
      sharedViewport,
    });

    expect(placement.lineY).toBeCloseTo(heldY, 5);
    expect(placement.labelY).toBeCloseTo(heldY - LABEL_HEIGHT / 2, 5);
    expect(placement.tagY).toBe(200 - TAG_HEIGHT / 2);
    expect(placement.rightLineEndX).toBe(position.body.rightLineEndX);
  });
});

// TEAL-272: trade tags the axis cannot hold collapse into one "+N" tag, drawn in their place.
describe('trade tags collapsed into a "+N" axis tag', () => {
  const scene = sceneOf([
    { type: 'order', id: 'kept', price: 63800, geometry: { priceLabelText: '63,800.0' } },
    { type: 'order', id: 'low-1', price: 63100, geometry: { priceLabelText: '63,100.0' } },
    { type: 'order', id: 'low-2', price: 63050, geometry: { priceLabelText: '63,050.0' } },
  ]);
  const overflowId = 'tradeTagOverflow:0';
  const axisTags = [
    { id: getNativeTradeLineTagId('order', 'kept'), originalY: 100, centerY: 100, height: TAG_HEIGHT },
    { id: overflowId, originalY: 388, centerY: 379.5, height: TAG_HEIGHT, overflowCount: 2 },
    ...['low-1', 'low-2'].map((id) => ({
      id: getNativeTradeLineTagId('order', id),
      originalY: 370,
      centerY: 379.5,
      height: TAG_HEIGHT,
      hidden: true as const,
      collapsedInto: overflowId,
    })),
  ];

  it('draws no tag for a collapsed line, live or held, and keeps its line and label', () => {
    const held = {
      axisTags,
      staticPriceScale: { top: 24, height: 364, priceMin: 63000, priceMax: 64000 },
    };
    for (const line of scene.lines) {
      const collapsed = line.objectId !== 'kept';
      expect(live(line, { axisTags })).toMatchObject({ visible: true, tagVisible: !collapsed });
      expect(
        resolveHeldNativeTradeLinePlacement(line, {
          config,
          dragObjectId: '',
          heldPriceScale: held.staticPriceScale,
          axisTagsById: indexNativeResolvedPriceAxisTags(held.axisTags),
          sharedViewport,
        }).tagVisible,
      ).toBe(!collapsed);
    }
  });

  it('paints one "+N" tag at the edge, in a collapsed line\'s tag colours', () => {
    const overflows = resolveNativeTradeAxisTagOverflows(scene, axisTags, config, false);
    expect(overflows).toHaveLength(1);
    expect(overflows[0]).toMatchObject({ y: 379.5 - TAG_HEIGHT / 2, tag: { text: '+2' } });
    expect(overflows[0].colors).toEqual({
      backgroundColor: scene.lines[1].body.tagBackgroundColor,
      borderColor: scene.lines[1].body.tagBorderColor,
      textColor: scene.lines[1].body.tagTextColor,
    });

    const assets = recordNativeTradeLineAssets(scene, fonts as never, config, false);
    const placements = scene.lines.map((line) => live(line, { axisTags }));
    const { canvas, ops } = createRecordingCanvas();
    paintNativeTradeLines(canvas as unknown as SkCanvas, assets, placements, null, fonts as never, config, overflows);
    const drawn = texts(ops);

    expect(drawn).toContain('+2');
    expect(drawn).toContain('63,800.0');
    expect(drawn).not.toContain('63,100.0');
    expect(drawn).not.toContain('63,050.0');
  });
});

describe('liquidation-only overflow (TEAL-297)', () => {
  const sources = createNativePriceAxisTagSources({
    extraPriceLines: Array.from({ length: 30 }, (_, index) => ({
      id: `liq-${index}`,
      type: 'liquidation' as const,
      price: 63500 - index,
      color: '#f7525f',
      lineStyle: 'dashed' as const,
      label: { primaryText: 'Liquidation' },
    })),
    bracketPriceLines: [],
    orderLines: [],
    positionLines: [],
    tradeLineTagHeight: TAG_HEIGHT,
  });
  const axisTags = resolveHeldNativePriceAxisTagCenters({
    priceAxisTagSources: sources,
    staticPriceScale: { top: 24, height: 364, priceMin: 63000, priceMax: 64000 },
    sharedViewport,
    frame,
  });

  it.each([false, true])('paints the +N in an empty trade scene (held=%s)', (held) => {
    const overflow = axisTags.find((tag) => tag.overflowCount !== undefined)!;
    const scene = { lines: [] };
    const overflows = resolveNativeTradeAxisTagOverflows(scene, axisTags, config, held);
    expect(overflows).toHaveLength(1);
    const assets = recordNativeTradeLineAssets(scene, fonts as never, config, held);
    const { canvas, ops } = createRecordingCanvas();
    paintNativeTradeLines(canvas as unknown as SkCanvas, assets, [], null, fonts as never, config, overflows);
    expect(texts(ops)).toEqual([`+${overflow.overflowCount}`]);
    const box = ops.find((op) => op.op === 'rrect');
    expect(box).toMatchObject({ y: overflow.centerY - TAG_HEIGHT / 2, height: TAG_HEIGHT });
    if (box?.op === 'rrect') {
      expect(box.x).toBeGreaterThanOrEqual(frame.priceAxisLeft);
      expect(box.x + box.width).toBeLessThanOrEqual(frame.priceAxisRight);
    }
  });
});

describe('off-range edge markers (TEAL-632)', () => {
  const STOP = {
    segments: [],
    buttons: [],
    edgeMarker: { text: 'Auto SL 93,414.0', width: 120 },
    tagColors: { backgroundColor: '#20242a', textColor: '#12c48b' },
  };
  const stopLine = { bodyBackgroundColor: '#20242a', bodyTextColor: '#12c48b', lineColor: '#12c48b' };
  const markerTexts = (ops: DrawOp[]) => ops.filter((op) => op.op === 'text' && op.text.startsWith('Auto SL'));

  it('pins a stop above the visible range to the top edge, right-aligned to the price axis', () => {
    const ops = paintFrame(sceneOf([{ type: 'order', id: 'sl', price: 93414, line: stopLine, geometry: STOP }]));

    const [text] = markerTexts(ops);
    expect(text).toMatchObject({ text: 'Auto SL 93,414.0', y: frame.mainPane.top + 4 + 18 / 2 + 4 });
    const box = ops.find((op) => op.op === 'rrect' && op.paint.style === 0)!;
    expect(box).toMatchObject({ x: frame.priceAxisLeft - 4 - 120, y: frame.mainPane.top + 4, width: 120, height: 18 });
    expect(box.paint.color).toBe('#20242a');
    // The line, its label and its axis tag are still off the plot.
    expect(ops.some((op) => op.op === 'line')).toBe(false);
  });

  it('pins a stop below the visible range to the bottom edge', () => {
    const ops = paintFrame(sceneOf([{ type: 'order', id: 'sl', price: 40000, line: stopLine, geometry: STOP }]));

    const box = ops.find((op) => op.op === 'rrect' && op.paint.style === 0)!;
    expect(box.y).toBe(frame.mainPane.bottom - 4 - 18);
  });

  it('draws no marker while the stop is on the plot, and draws its line instead', () => {
    const ops = paintFrame(sceneOf([{ type: 'order', id: 'sl', price: 63500, line: stopLine, geometry: STOP }]));

    expect(markerTexts(ops)).toEqual([]);
    expect(ops.some((op) => op.op === 'line' && op.y1 === projectedY(63500))).toBe(true);
  });

  it('draws no marker for an off-range line that asked for none', () => {
    expect(
      paintFrame(sceneOf([{ type: 'order', id: 'o', price: 93414, geometry: { segments: [], buttons: [] } }])),
    ).toEqual([]);
  });

  it('stacks markers at one edge nearest-price first', () => {
    const ops = paintFrame(
      sceneOf([
        {
          type: 'order',
          id: 'far',
          price: 99000,
          line: stopLine,
          geometry: { ...STOP, edgeMarker: { text: 'Auto SL far', width: 90 } },
        },
        {
          type: 'order',
          id: 'near',
          price: 70000,
          line: stopLine,
          geometry: { ...STOP, edgeMarker: { text: 'Auto SL near', width: 90 } },
        },
      ]),
    );

    const texts = markerTexts(ops);
    expect(texts.map((op) => op.op === 'text' && op.text)).toEqual(['Auto SL near', 'Auto SL far']);
    expect(texts[1].op === 'text' && texts[0].op === 'text' && texts[1].y - texts[0].y).toBe(18 + 2);
  });

  it('draws markers beneath in-range labels, so a marker never covers their buttons', () => {
    const ops = paintFrame(
      sceneOf([
        { type: 'position', id: 'p', price: 63990 },
        { type: 'order', id: 'sl', price: 93414, line: stopLine, geometry: STOP },
      ]),
    );
    const marker = ops.findIndex((op) => op.op === 'text' && op.text === 'Auto SL 93,414.0');
    const label = ops.findIndex((op) => op.op === 'text' && op.text === 'Long');

    expect(marker).toBeGreaterThanOrEqual(0);
    expect(label).toBeGreaterThan(marker);
  });

  it('places no marker for a line being dragged, or on a collapsed main pane', () => {
    const [line] = sceneOf([{ type: 'order', id: 'sl', price: 93414, line: stopLine, geometry: STOP }]).lines;

    expect(live(line).edge).toBe('above');
    expect(live(line, { dragObjectId: 'sl', dragPrice: 93414 }).edge).toBeNull();
    const collapsed = createNativeChartFrameFromPanes({
      dimensions: { width: 390, height: 420, margins: { bottom: 32, left: 62, right: 76, top: 24 } },
      panes: [{ id: 'main', type: 'main', top: 24, height: 0, yMin: 63000, yMax: 64000 }],
    });
    expect(live(line, { config: { ...config, frame: collapsed } }).edge).toBeNull();
  });

  it('places the marker on a held canvas from the held scale', () => {
    const [line] = sceneOf([{ type: 'order', id: 'sl', price: 93414, line: stopLine, geometry: STOP }]).lines;
    const placement = resolveHeldNativeTradeLinePlacement(line, {
      config,
      dragObjectId: '',
      heldPriceScale: { top: frame.mainPane.top, height: frame.mainPane.height, priceMin: 63000, priceMax: 64000 },
      axisTagsById: new Map(),
      sharedViewport,
    });

    expect(placement).toMatchObject({ visible: false, edge: 'above' });
  });
});

// TEAL-909: a scene write, a remount or a new chart records only the line art that changed.
describe('reusing recorded line art (TEAL-909)', () => {
  type Scene = ReturnType<typeof sceneOf>;
  type Entry = Parameters<typeof sceneOf>[0][number];
  let caches = 0;
  const freshCache = () => getNativeTradeLineArtCache(`teal-909-test-${(caches += 1)}`);
  // The UI runtime unpacks every scene write into new objects, so reuse must never lean on identity.
  const unpacked = (scene: Scene): Scene => structuredClone(scene);
  const STOP = {
    segments: [],
    buttons: [],
    edgeMarker: { text: 'Auto SL 93,414.0', width: 120 },
    tagColors: { backgroundColor: '#20242a', textColor: '#12c48b' },
  };
  const BOOK: Entry[] = [
    { type: 'position', id: 'p', price: 63777 },
    { type: 'order', id: 'a', price: 63500, geometry: { priceLabelText: '63,500.0' } },
    { type: 'order', id: 'b', price: 63300, line: { lineColor: '#ef5350' }, geometry: { priceLabelText: '63,300.0' } },
    { type: 'order', id: 'sl', price: 93414, line: { lineColor: '#12c48b' }, geometry: STOP },
  ];
  const withEntry = (id: string, change: (entry: Entry) => Entry) =>
    BOOK.map((entry) => (entry.id === id ? change(entry) : entry));
  const heldLayout: NativeTradeLabelLayout = {
    axisTags: [],
    staticPriceScale: { top: 24, height: 364, priceMin: 62900, priceMax: 63900 },
  };

  // What reaches the screen: paints and paths carry mock methods, so a path is the calls that built it.
  const comparable = (ops: DrawOp[]): unknown =>
    JSON.parse(
      JSON.stringify(ops, (key, value: Record<string, { mock?: { calls: unknown[] } } | undefined>) =>
        key === 'path' ? Object.entries(value).map(([name, method]) => [name, method?.mock?.calls]) : value,
      ),
    );

  function paint(
    assets: ReturnType<typeof recordNativeTradeLineAssets>,
    { held = false, dragObjectId = '', dragPrice = 0 }: { held?: boolean; dragObjectId?: string; dragPrice?: number },
  ) {
    const scene = assets.scene;
    const placements = scene.lines.map((line) =>
      held
        ? resolveHeldNativeTradeLinePlacement(line, {
            config,
            dragObjectId,
            heldPriceScale: heldLayout.staticPriceScale,
            axisTagsById: new Map(),
            sharedViewport,
          })
        : live(line, { dragObjectId, dragPrice }),
    );
    const dragged = findNativeTradeLineDragTarget(scene, dragObjectId);
    const dragTag = dragged
      ? {
          line: dragged,
          tag: resolveNativeTradeLineDragTag(dragged, { config, dragPrice, draggedMaxWidth: 0, sharedViewport }),
        }
      : null;
    const { canvas, ops } = createRecordingCanvas();
    paintNativeTradeLines(canvas as unknown as SkCanvas, assets, placements, dragTag, fonts as never, config);
    return comparable(ops);
  }

  const record = (scene: Scene, cache: ReturnType<typeof getNativeTradeLineArtCache> | null, held = false) =>
    recordNativeTradeLineAssets(scene, fonts as never, config, held, cache);

  function art(assets: ReturnType<typeof recordNativeTradeLineAssets>, id: string) {
    const index = assets.scene.lines.findIndex((line) => line.objectId === id);
    const { body, tag, stroke, edgeMarker } = assets.lines[index];
    return { body, tag, stroke, edgeMarker };
  }

  it('records nothing again when a scene write brings the same lines as new objects', () => {
    const cache = freshCache();
    const first = record(sceneOf(BOOK), cache);
    const second = record(unpacked(sceneOf(BOOK)), cache);

    for (const { id } of BOOK) {
      expect(second.lines.find((_, i) => second.scene.lines[i].objectId === id)).toBe(
        first.lines.find((_, i) => first.scene.lines[i].objectId === id),
      );
    }
  });

  it('re-records only the line that changed, never its neighbours', () => {
    const cache = freshCache();
    const before = record(sceneOf(BOOK), cache);
    const after = record(
      unpacked(sceneOf(withEntry('b', (entry) => ({ ...entry, line: { lineColor: '#ff7a1a' } })))),
      cache,
    );

    for (const id of ['p', 'a', 'sl']) {
      expect(after.lines[after.scene.lines.findIndex((line) => line.objectId === id)]).toBe(
        before.lines[before.scene.lines.findIndex((line) => line.objectId === id)],
      );
    }
    // The fixture's label segments carry their own colours, so only the line and its tag change.
    expect(art(after, 'b').body).toBe(art(before, 'b').body);
    expect(art(after, 'b').stroke).not.toBe(art(before, 'b').stroke);
    expect(art(after, 'b').tag).not.toBe(art(before, 'b').tag);
  });

  it('re-records only the price tag when an order moves, and draws the new price', () => {
    const cache = freshCache();
    const before = record(sceneOf(BOOK), cache);
    const moved = sceneOf(
      withEntry('a', (entry) => ({ ...entry, price: 63510, geometry: { priceLabelText: '63,510.0' } })),
    );
    const after = record(unpacked(moved), cache);

    expect(art(after, 'a').body).toBe(art(before, 'a').body);
    expect(art(after, 'a').stroke).toBe(art(before, 'a').stroke);
    expect(art(after, 'a').tag).not.toBe(art(before, 'a').tag);
    const drawn = paint(after, {}) as DrawOp[];
    expect(texts(drawn)).toContain('63,510.0');
    expect(texts(drawn)).not.toContain('63,500.0');
    expect(paint(after, {})).toEqual(paint(record(moved, null), {}));
  });

  it("re-records the label and keeps the tag when a position's PnL changes", () => {
    const cache = freshCache();
    const before = record(sceneOf(BOOK), cache);
    const pnl = (entry: Entry): Entry => ({
      ...entry,
      geometry: {
        segments: geometryFor('position', 'p', 63777).segments.map((segment, index) =>
          index === 2 ? { ...segment, text: '-$0.42 (-0.05%)', displayText: '-$0.42 (-0.05%)' } : segment,
        ),
      },
    });
    const changed = sceneOf(withEntry('p', pnl));
    const after = record(unpacked(changed), cache);

    expect(art(after, 'p').body).not.toBe(art(before, 'p').body);
    expect(art(after, 'p').tag).toBe(art(before, 'p').tag);
    expect(texts(paint(after, {}) as DrawOp[])).toContain('-$0.42 (-0.05%)');
    expect(paint(after, {})).toEqual(paint(record(changed, null), {}));
  });

  it('re-records every piece of a line awaiting its callback, which fades', () => {
    const cache = freshCache();
    const before = record(sceneOf(BOOK), cache);
    const awaiting = sceneOf(
      withEntry('a', (entry) => ({ ...entry, line: { actionState: { isAwaitingCallback: true } } as never })),
    );
    const after = record(unpacked(awaiting), cache);

    expect(art(after, 'a').body).not.toBe(art(before, 'a').body);
    expect(art(after, 'a').stroke).not.toBe(art(before, 'a').stroke);
    expect(art(after, 'a').tag).not.toBe(art(before, 'a').tag);
    expect(paint(after, {})).toEqual(paint(record(awaiting, null), {}));
  });

  it('shares art between the live and held layers, each drawing its own tag geometry', () => {
    const cache = freshCache();
    const scene = sceneOf(BOOK);
    const liveAssets = record(scene, cache, false);
    const heldAssets = record(unpacked(scene), cache, true);
    const liveAgain = record(unpacked(scene), cache, false);

    expect(art(heldAssets, 'a').body).toBe(art(liveAssets, 'a').body);
    expect(art(liveAgain, 'a').body).toBe(art(liveAssets, 'a').body);
    expect(paint(heldAssets, { held: true })).toEqual(paint(record(scene, null, true), { held: true }));
    expect(paint(liveAgain, {})).toEqual(paint(record(scene, null, false), {}));
  });

  it('draws a drag exactly as a fresh record does, with the floating tag on the drag price', () => {
    const cache = freshCache();
    record(sceneOf(BOOK), cache);
    const reused = record(unpacked(sceneOf(BOOK)), cache);
    const dragged = paint(reused, { dragObjectId: 'a', dragPrice: 63620 }) as DrawOp[];

    expect(dragged).toEqual(paint(record(sceneOf(BOOK), null), { dragObjectId: 'a', dragPrice: 63620 }));
    expect(texts(dragged)).toContain('63,620.0');
    expect(texts(dragged)).not.toContain('63,500.0');
  });

  it('re-records what a new label height or price-axis edge changes', () => {
    const cache = freshCache();
    const scene = sceneOf(BOOK);
    const before = record(scene, cache);
    const taller = recordNativeTradeLineAssets(
      unpacked(scene),
      fonts as never,
      { ...config, tradeLabelHeight: LABEL_HEIGHT + 2 },
      false,
      cache,
    );
    expect(art(taller, 'a').body).not.toBe(art(before, 'a').body);
    expect(art(taller, 'a').tag).toBe(art(before, 'a').tag);

    const narrower = createNativeChartFrameFromPanes({
      dimensions: { width: 360, height: 420, margins: { bottom: 32, left: 62, right: 76, top: 24 } },
      panes: [{ id: 'main', type: 'main', top: 24, height: 364, yMin: 63000, yMax: 64000 }],
    });
    const moved = recordNativeTradeLineAssets(
      unpacked(scene),
      fonts as never,
      { ...config, frame: narrower },
      false,
      cache,
    );
    expect(art(moved, 'sl').edgeMarker).not.toBe(art(before, 'sl').edgeMarker);
    expect(art(moved, 'a').tag).toBe(art(before, 'a').tag);
  });

  it('paints every step of a churning book exactly as fresh records do', () => {
    const cache = freshCache();
    const steps: { entries: Entry[]; held?: boolean; dragObjectId?: string; dragPrice?: number }[] = [
      { entries: BOOK },
      { entries: withEntry('a', (entry) => ({ ...entry, price: 63520, geometry: { priceLabelText: '63,520.0' } })) },
      { entries: [...BOOK, { type: 'order', id: 'c', price: 63100, geometry: { priceLabelText: '63,100.0' } }] },
      { entries: BOOK.filter((entry) => entry.id !== 'b'), held: true },
      { entries: BOOK, dragObjectId: 'b', dragPrice: 63250 },
      { entries: withEntry('sl', (entry) => ({ ...entry, line: { lineColor: '#ef5350' } })) },
      { entries: BOOK },
    ];
    for (const { entries, held = false, dragObjectId, dragPrice } of steps) {
      const scene = sceneOf(entries);
      expect(paint(record(unpacked(scene), cache, held), { held, dragObjectId, dragPrice })).toEqual(
        paint(record(scene, null, held), { held, dragObjectId, dragPrice }),
      );
    }
  });

  it('re-records whenever exactly one art input changes, and paints as a fresh record', () => {
    type Line = Scene['lines'][number];
    // Each step changes one input of line "a" (or the config), so each comparison field is the only
    // thing that can tell its step from the art before it.
    const edit = (change: (line: Line) => void) => (scene: Scene) => {
      const next = unpacked(scene);
      change(next.lines.find((line) => line.objectId === 'a')!);
      return next;
    };
    const steps: { name: string; scene: (scene: Scene) => Scene; config?: Partial<NativeTradeLinePaintConfig> }[] = [
      { name: 'stroke width', scene: edit((line) => void (line.body.lineStrokeWidth = 3)) },
      { name: 'solid line', scene: edit((line) => void (line.body.dash = null)) },
      { name: 'dash pattern', scene: edit((line) => void (line.body.dash = [6, 3])) },
      {
        name: 'bracket connector appears',
        scene: edit((line) => void (line.body.connector = { color: '#ff7a1a', x1: 40, x2: 78 })),
      },
      { name: 'bracket connector goes', scene: edit((line) => void (line.body.connector = null)) },
      {
        name: 'button added',
        scene: edit((line) => void line.body.buttons.push({ ...line.body.buttons[1], x: line.body.buttons[1].x + 16 })),
      },
      { name: 'button icon colour', scene: edit((line) => void (line.body.buttons[0].iconColor = '#ffffff')) },
      { name: 'button removed', scene: edit((line) => void line.body.buttons.pop()) },
      {
        name: 'segment added',
        scene: edit((line) => void line.body.segments.push({ ...line.body.segments[0], x: 300, textX: 310 })),
      },
      { name: 'tag background', scene: edit((line) => void (line.body.tagBackgroundColor = '#123456')) },
      { name: 'tag text colour', scene: edit((line) => void (line.body.tagTextColor = '#abcdef')) },
      { name: 'tag x, same text', scene: edit((line) => void (line.priceTag.liveX -= 6)) },
      { name: 'tag width, same text', scene: edit((line) => void (line.priceTag.liveWidth += 6)) },
      { name: 'tag height', scene: (scene) => unpacked(scene), config: { tradeAxisTagHeight: TAG_HEIGHT + 4 } },
      {
        name: 'tag baseline',
        scene: (scene) => unpacked(scene),
        config: { tradeAxisTagHeight: TAG_HEIGHT + 4, tradeAxisTagTextBaselineOffset: 3 },
      },
    ];
    const cache = freshCache();
    let scene = sceneOf(BOOK);
    let stepConfig = config;
    recordNativeTradeLineAssets(unpacked(scene), fonts as never, stepConfig, false, cache);
    for (const step of steps) {
      scene = step.scene(scene);
      stepConfig = { ...config, ...step.config };
      const cached = recordNativeTradeLineAssets(unpacked(scene), fonts as never, stepConfig, false, cache);
      const fresh = recordNativeTradeLineAssets(scene, fonts as never, stepConfig, false, null);
      const paintWith = (assets: typeof cached) => {
        const { canvas, ops } = createRecordingCanvas();
        const placements = assets.scene.lines.map((line) =>
          resolveLiveNativeTradeLinePlacement(line, {
            config: stepConfig,
            dragObjectId: '',
            dragPrice: 0,
            axisTagsById: new Map(),
            sharedViewport,
          }),
        );
        paintNativeTradeLines(canvas as unknown as SkCanvas, assets, placements, null, fonts as never, stepConfig);
        return comparable(ops);
      };
      expect(paintWith(cached), step.name).toEqual(paintWith(fresh));
    }
  });

  it('compares art by value, refusing a longer array or an extra key', () => {
    const segment = { x: 1, text: 'Buy', corners: 'left' };
    expect(isSameNativeTradeLineArtValue([segment], [{ ...segment }])).toBe(true);
    expect(isSameNativeTradeLineArtValue([segment], [segment, segment])).toBe(false);
    expect(isSameNativeTradeLineArtValue([segment, segment], [segment])).toBe(false);
    expect(isSameNativeTradeLineArtValue(segment, { ...segment, accentColor: null })).toBe(false);
    expect(isSameNativeTradeLineArtValue({ ...segment, accentColor: null }, segment)).toBe(false);
    expect(isSameNativeTradeLineArtValue({ a: [1, 2] }, { a: { 0: 1, 1: 2 } })).toBe(false);
    expect(isSameNativeTradeLineArtValue(null, {})).toBe(false);
    // Same key count, different keys: only the key-present check tells them apart.
    expect(isSameNativeTradeLineArtValue({ x: 1, a: undefined }, { x: 1, b: undefined })).toBe(false);
  });

  // About a thousand recordings through the vi.fn Skia mock: slow under a loaded full suite.
  it('keeps at most two generations of lines', () => {
    const cache = freshCache();
    const lines = NATIVE_TRADE_LINE_ART_GENERATION_SIZE + 1;
    for (let round = 0; round < 2; round += 1) {
      record(
        sceneOf(
          Array.from({ length: lines }, (_, index) => ({
            type: 'order' as const,
            id: `o-${round}-${index}`,
            price: 63000 + index,
          })),
        ),
        cache,
      );
    }

    expect(cache.recent.size).toBeLessThanOrEqual(NATIVE_TRADE_LINE_ART_GENERATION_SIZE);
    expect(cache.older.size).toBeLessThanOrEqual(NATIVE_TRADE_LINE_ART_GENERATION_SIZE);
    expect(cache.older.size).toBeGreaterThan(0);
  }, 60_000);

  it('starts afresh for another set of fonts', () => {
    const first = getNativeTradeLineArtCache('teal-909-fonts-a');
    record(sceneOf(BOOK), first);

    expect(getNativeTradeLineArtCache('teal-909-fonts-a')).toBe(first);
    expect(getNativeTradeLineArtCache('teal-909-fonts-b').recent.size).toBe(0);
    expect(getNativeTradeLineArtCache('teal-909-fonts-a')).not.toBe(first);
  });
});
