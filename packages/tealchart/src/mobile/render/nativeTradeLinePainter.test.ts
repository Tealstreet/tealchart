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
  const STOP = { segments: [], buttons: [], edgeMarker: { text: 'Auto SL 93,414.0', width: 120 } };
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
