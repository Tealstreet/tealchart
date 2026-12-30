import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import * as constants from '../../constants';
import { transformNativeWorklet } from '../../test/transformNativeWorklet';
import * as tradeLineEdgeMarker from '../../utils/tradeLineEdgeMarker';
import * as hitTest from '../interaction/nativeTradeLineHitTest';
import * as nativePriceAxisLane from '../utils/nativePriceAxisLane';
import * as priceAxisTagLayout from '../utils/priceAxisTagLayout';
import * as tradeLineLayout from '../utils/tradeLineLayout';
import { createNativeChartFrameFromPanes } from './nativeChartFrame';
import * as priceFormat from './nativePriceFormat';
import * as sharedViewportModule from './nativeSharedViewport';
import * as tradeLineBox from './NativeTradeLineBox';
import { buildNativeTradeLineScene } from './nativeTradeLineScene';

// The trade-line picture is recorded on the UI thread. The Worklets plugin turns each
// worklet into a constant whose closure is captured where it is declared, so one that
// calls a worklet declared below it captures undefined and throws there. Vitest skips
// the plugin, so this loads the painter through it and paints a frame.
interface Worklet {
  (...args: unknown[]): unknown;
  __initData?: { code: string };
  __closure?: unknown[] | Record<string, unknown>;
}

const file = resolve(__dirname, 'nativeTradeLinePainter.ts');

function createSkia(calls: string[]) {
  const canvas = new Proxy(
    {},
    {
      get: (_target, method: string) => () => {
        calls.push(method);
      },
    },
  );
  const paint = () => ({
    setAntiAlias() {},
    setColor() {},
    getAlphaf: () => 1,
    setAlphaf() {},
    setStyle() {},
    setStrokeWidth() {},
    setPathEffect() {},
  });
  const path = () => ({ moveTo() {}, lineTo() {}, quadTo() {}, close() {} });
  return {
    Color: (color: string) => color,
    Paint: paint,
    Path: { Make: path },
    PathEffect: { MakeDash: () => ({}) },
    PictureRecorder: () => ({
      beginRecording: () => canvas,
      finishRecordingAsPicture: () => ({ picture: true }),
      dispose() {},
    }),
    RRectXY: () => ({}),
    XYWHRect: () => ({}),
  };
}

function load(Skia: unknown): Record<string, unknown> {
  const exports: Record<string, unknown> = {};
  const code = transformNativeWorklet(readFileSync(file, 'utf8'), file);
  const modules: Record<string, unknown> = {
    '@shopify/react-native-skia': { Skia },
    '../../constants': constants,
    '../../utils/tradeLineEdgeMarker': tradeLineEdgeMarker,
    '../interaction/nativeTradeLineHitTest': hitTest,
    '../utils/priceAxisTagLayout': priceAxisTagLayout,
    '../utils/nativePriceAxisLane': nativePriceAxisLane,
    '../utils/tradeLineLayout': tradeLineLayout,
    './nativePriceFormat': priceFormat,
    './nativeSharedViewport': sharedViewportModule,
    './NativeTradeLineBox': tradeLineBox,
  };
  new Function('require', 'exports', code)((name: string) => {
    if (!(name in modules)) throw new Error(`Unexpected runtime dependency ${name}`);
    return modules[name];
  }, exports);
  return exports;
}

function onUI(worklet: Worklet): (...args: unknown[]) => unknown {
  const fn = new Function(`return (${worklet.__initData!.code})`)() as Worklet;
  const materialize = (item: unknown) =>
    typeof item === 'function' && (item as Worklet).__initData ? onUI(item as Worklet) : item;
  // Worklets 0.13 serializes closures as arrays; older plugins use named objects. Keep the shape.
  const source = worklet.__closure ?? [];
  const closure = Array.isArray(source)
    ? source.map(materialize)
    : Object.fromEntries(Object.entries(source).map(([key, item]) => [key, materialize(item)]));
  return (...args: unknown[]) => fn.apply({ __closure: closure }, args);
}

const shared = <T>(value: T) => ({ value });

describe('the native trade-line painter as serialized worklets', () => {
  it('captures every worklet it calls', () => {
    const module = load(createSkia([]));
    const worklets = Object.entries(module).filter(
      ([, value]) => typeof value === 'function' && (value as Worklet).__initData,
    );
    expect(worklets.map(([name]) => name)).toContain('paintNativeTradeLines');
    for (const [name, worklet] of worklets) {
      for (const captured of Object.values((worklet as Worklet).__closure ?? {})) {
        expect(captured, name).toBeDefined();
      }
    }
  });

  it('records and paints a dragged order on the UI thread', () => {
    const calls: string[] = [];
    const module = load(createSkia(calls));
    const frame = createNativeChartFrameFromPanes({
      dimensions: { width: 390, height: 420, margins: { bottom: 32, left: 62, right: 76, top: 24 } },
      panes: [{ id: 'main', type: 'main', top: 24, height: 364, yMin: 63000, yMax: 64000 }],
    });
    const config = {
      frame,
      pricePrecision: 0.1,
      priceCharacterWidth: 7,
      tradeAxisTagHeight: 18,
      tradeAxisTagTextBaselineOffset: 13,
      tradeLabelHeight: 18,
    };
    const sharedViewport = {
      startTime: shared(0),
      endTime: shared(100),
      priceMin: shared(63000),
      priceMax: shared(64000),
    };
    const scene = buildNativeTradeLineScene({
      geometries: [
        {
          objectType: 'order',
          objectId: 'o',
          price: 63500,
          fitting: { mode: 'full', hiddenActionTypes: [], hiddenSegmentIndexes: [], truncatedSegmentIndexes: [] },
          priceLabelText: '63,500.0',
          priceLabelTextX: 320,
          labelX: 80,
          labelWidth: 100,
          leftLineStartX: 62,
          leftLineEndX: 78,
          rightLineStartX: 182,
          rightLineEndX: 318,
          priceLabelX: 322,
          priceLabelWidth: 64,
          segments: [
            {
              text: 'Buy',
              displayText: 'Buy',
              x: 80,
              width: 80,
              textX: 90,
              backgroundColor: '#20242a',
              textColor: '#18aee8',
              borderColor: '#18aee8',
              accentColor: '#18aee8',
              corners: 'left',
            },
          ],
          buttons: [
            {
              type: 'cancel',
              icon: '×',
              displayIcon: '×',
              x: 160,
              width: 20,
              textX: 164,
              backgroundColor: '#20242a',
              iconColor: '#18aee8',
              borderColor: '#18aee8',
              corners: 'right',
            },
          ],
          bracketConnector: null,
          dragZone: null,
          actionZones: [],
          tagColors: { backgroundColor: '#20242a', textColor: '#18aee8' },
        },
      ],
      getOrderObjectId: (line) => line.id,
      getPositionObjectId: (line) => line.id,
      orderLines: [{ id: 'o', price: 63500, lineColor: '#18aee8', lineStyle: 2, lineWidth: 1 } as never],
      positionLines: [],
      priceCharacterWidth: 7,
      tradeLabelHeight: 18,
    });
    const fonts = { axisFont: {}, smallFont: {}, textFont: {} };
    const record = onUI(module.recordNativeTradeLineAssets as Worklet);
    const place = onUI(module.resolveLiveNativeTradeLinePlacement as Worklet);
    const findDragged = onUI(module.findNativeTradeLineDragTarget as Worklet);
    const dragTag = onUI(module.resolveNativeTradeLineDragTag as Worklet);
    const paint = onUI(module.paintNativeTradeLines as Worklet);

    const assets = record(scene, fonts, config, false);
    const placement = place(scene.lines[0], {
      config,
      dragObjectId: 'o',
      dragPrice: 63600,
      axisTagsById: new Map(),
      sharedViewport,
    });
    const dragged = findDragged(scene, 'o');
    const tag = dragTag(dragged, { config, dragPrice: 63600, draggedMaxWidth: 0, sharedViewport });
    paint(
      { drawLine() {}, save() {}, restore() {}, translate() {}, drawPicture() {}, drawRRect() {}, drawText() {} },
      assets,
      [placement],
      { line: dragged, tag },
      fonts,
      config,
    );

    expect(placement).toMatchObject({ visible: true, tagVisible: false });
    expect(tag).toMatchObject({ text: '63,600.0' });
    // Body: two box paths, the rail, the text and the cancel cross; tag: two rects and text.
    expect(calls.filter((call) => call === 'drawPath')).toHaveLength(5);
    expect(calls.filter((call) => call === 'drawLine')).toHaveLength(2);
    expect(calls.filter((call) => call === 'drawRRect')).toHaveLength(2);
  });

  it('reuses line art across scene writes on the UI thread (TEAL-909)', () => {
    const calls: string[] = [];
    const module = load(createSkia(calls));
    const frame = createNativeChartFrameFromPanes({
      dimensions: { width: 390, height: 420, margins: { bottom: 32, left: 62, right: 76, top: 24 } },
      panes: [{ id: 'main', type: 'main', top: 24, height: 364, yMin: 63000, yMax: 64000 }],
    });
    const config = {
      frame,
      pricePrecision: 0.1,
      priceCharacterWidth: 7,
      tradeAxisTagHeight: 18,
      tradeAxisTagTextBaselineOffset: 13,
      tradeLabelHeight: 18,
    };
    const sceneAt = (price: number, priceLabelText: string) =>
      buildNativeTradeLineScene({
        geometries: [
          {
            objectType: 'order',
            objectId: 'o',
            price,
            fitting: { mode: 'full', hiddenActionTypes: [], hiddenSegmentIndexes: [], truncatedSegmentIndexes: [] },
            priceLabelText,
            priceLabelTextX: 320,
            labelX: 80,
            labelWidth: 80,
            leftLineStartX: 62,
            leftLineEndX: 78,
            rightLineStartX: 162,
            rightLineEndX: 318,
            priceLabelX: 322,
            priceLabelWidth: 64,
            segments: [
              {
                text: 'Buy',
                displayText: 'Buy',
                x: 80,
                width: 80,
                textX: 90,
                backgroundColor: '#20242a',
                textColor: '#18aee8',
                borderColor: '#18aee8',
                corners: 'all',
              },
            ],
            buttons: [],
            bracketConnector: null,
            dragZone: null,
            actionZones: [],
            tagColors: { backgroundColor: '#20242a', textColor: '#18aee8' },
          },
        ],
        getOrderObjectId: (line) => line.id,
        getPositionObjectId: (line) => line.id,
        orderLines: [{ id: 'o', price, lineColor: '#18aee8', lineStyle: 2, lineWidth: 1 } as never],
        positionLines: [],
        priceCharacterWidth: 7,
        tradeLabelHeight: 18,
      });
    const fonts = { axisFont: {}, smallFont: {}, textFont: {} };
    const record = onUI(module.recordNativeTradeLineAssets as Worklet);
    const cache = onUI(module.getNativeTradeLineArtCache as Worklet)('worklet-teal-909');
    const recordings = () => calls.filter((call) => call === 'drawText').length;

    record(sceneAt(63500, '63,500.0'), fonts, config, false, cache);
    const first = recordings();
    record(structuredClone(sceneAt(63500, '63,500.0')), fonts, config, false, cache);
    expect(recordings()).toBe(first);
    // A price move re-records the tag's text alone, not the label's.
    record(structuredClone(sceneAt(63510, '63,510.0')), fonts, config, false, cache);
    expect(recordings()).toBe(first + 1);
  });

  it('pins an off-range stop to the plot edge on the UI thread (TEAL-632)', () => {
    const calls: string[] = [];
    const module = load(createSkia(calls));
    const frame = createNativeChartFrameFromPanes({
      dimensions: { width: 390, height: 420, margins: { bottom: 32, left: 62, right: 76, top: 24 } },
      panes: [{ id: 'main', type: 'main', top: 24, height: 364, yMin: 63000, yMax: 64000 }],
    });
    const config = {
      frame,
      pricePrecision: 0.1,
      priceCharacterWidth: 7,
      tradeAxisTagHeight: 18,
      tradeAxisTagTextBaselineOffset: 13,
      tradeLabelHeight: 18,
    };
    const sharedViewport = {
      startTime: shared(0),
      endTime: shared(100),
      priceMin: shared(63000),
      priceMax: shared(64000),
    };
    const scene = buildNativeTradeLineScene({
      geometries: [
        {
          objectType: 'order',
          objectId: 'sl',
          price: 93414,
          fitting: { mode: 'full', hiddenActionTypes: [], hiddenSegmentIndexes: [], truncatedSegmentIndexes: [] },
          priceLabelText: '93,414.0',
          priceLabelTextX: 320,
          labelX: 80,
          labelWidth: 0,
          leftLineStartX: 62,
          leftLineEndX: 78,
          rightLineStartX: 82,
          rightLineEndX: 318,
          priceLabelX: 322,
          priceLabelWidth: 64,
          segments: [],
          buttons: [],
          bracketConnector: null,
          dragZone: null,
          actionZones: [],
          tagColors: { backgroundColor: '#20242a', textColor: '#18aee8' },
          edgeMarker: { text: 'Auto SL 93,414.0', width: 120 },
        },
      ],
      getOrderObjectId: (line) => line.id,
      getPositionObjectId: (line) => line.id,
      orderLines: [{ id: 'sl', price: 93414, lineColor: '#12c48b', lineStyle: 2, lineWidth: 1 } as never],
      positionLines: [],
      priceCharacterWidth: 7,
      tradeLabelHeight: 18,
    });
    const fonts = { axisFont: {}, smallFont: {}, textFont: {} };
    const assets = onUI(module.recordNativeTradeLineAssets as Worklet)(scene, fonts, config, false);
    const placement = onUI(module.resolveLiveNativeTradeLinePlacement as Worklet)(scene.lines[0], {
      config,
      dragObjectId: '',
      dragPrice: 0,
      axisTagsById: new Map(),
      sharedViewport,
    });
    const translations: number[] = [];
    const drawn: string[] = [];
    onUI(module.paintNativeTradeLines as Worklet)(
      {
        drawLine() {
          drawn.push('line');
        },
        save() {},
        restore() {},
        translate(_x: number, y: number) {
          translations.push(y);
        },
        drawPicture() {
          drawn.push('picture');
        },
      },
      assets,
      [placement],
      null,
      fonts,
      config,
    );

    expect(placement).toMatchObject({ visible: false, edge: 'above' });
    // The line, its label and its tag stay off the plot; only the marker is drawn, at the top edge.
    expect(drawn).toEqual(['picture']);
    expect(translations).toEqual([frame.mainPane.top + 4]);
    // Recorded with the scene: the axis tag's price, and the marker's text once per arrow direction.
    expect(calls.filter((call) => call === 'drawText')).toHaveLength(3);
  });

  it('paints liquidation-only overflow on the UI thread without a trade line', () => {
    const module = load(createSkia([]));
    const config = {
      frame: { priceAxisLeft: 314, priceAxisRight: 390 },
      pricePrecision: 0.1,
      priceCharacterWidth: 7,
      tradeAxisTagHeight: 17,
      tradeAxisTagTextBaselineOffset: 12,
      tradeLabelHeight: 18,
    };
    const overflows = onUI(module.resolveNativeTradeAxisTagOverflows as Worklet)(
      { lines: [] },
      [{ id: 'tradeTagOverflow:0', overflowCount: 3, centerY: 80, height: 17 }],
      config,
      false,
    );
    expect(overflows).toMatchObject([{ tag: { text: '+3', x: 315, width: 74 } }]);
    const texts: string[] = [];
    onUI(module.paintNativeTradeLines as Worklet)(
      {
        save() {},
        restore() {},
        translate() {},
        drawRRect() {},
        drawText(text: string) {
          texts.push(text);
        },
      },
      { scene: { lines: [] }, lines: [] },
      [],
      null,
      { axisFont: {} },
      config,
      overflows,
    );
    expect(texts).toEqual(['+3']);
  });
});
