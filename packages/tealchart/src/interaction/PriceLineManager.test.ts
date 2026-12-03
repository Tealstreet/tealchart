// @vitest-environment jsdom

import type { PriceLineLabelBounds } from '../types';

import type { Canvas } from '@napi-rs/canvas';

import { createCanvas } from '@napi-rs/canvas';
import Konva from 'konva';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { computeProjectedPriceLineLabelBounds } from '../rendering/priceLineLayout';
import { getTealchartApiLineRenderSnapshot, TealchartApi } from '../TealchartApi';
import { orderLineToPriceLine, positionLineToPriceLine } from '../utils/tradingPriceLines';
import { PriceLineManager } from './PriceLineManager';

interface PriceLineManagerProbe {
  cachedLineGroups: Map<string, Konva.Group>;
  needsFullRebuild?: boolean;
  dispose: () => void;
}

interface CachedLineContentRefsProbe {
  priceAxisRect?: Konva.Rect;
  buttonIcons?: Array<Konva.Shape[] | undefined>;
}

let measureFontSizeForTest = false;

function stubCanvasContext(measureFontSize = false): void {
  measureFontSizeForTest = measureFontSize;
  const mockCtx = {
    canvas: { width: 800, height: 600 },
    font: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    textAlign: 'left',
    textBaseline: 'top',
    globalAlpha: 1,
    lineCap: 'butt',
    save: () => {},
    restore: () => {},
    beginPath: () => {},
    closePath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    fill: () => {},
    stroke: () => {},
    fillRect: () => {},
    clearRect: () => {},
    strokeRect: () => {},
    fillText: () => {},
    measureText: (text: string) => ({
      width: text.length * (measureFontSizeForTest ? Number(mockCtx.font.match(/([\d.]+)px/)?.[1] ?? 11) : 7),
    }),
    setLineDash: () => {},
    arc: () => {},
    clip: () => {},
    rect: () => {},
    roundRect: () => {},
    createLinearGradient: () => ({ addColorStop: () => {} }),
    getImageData: () => ({ data: new Uint8ClampedArray([0, 0, 0, 0]) }),
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    transform: () => {},
    setTransform: () => {},
    scale: () => {},
    translate: () => {},
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  HTMLCanvasElement.prototype.getContext = (() => mockCtx) as any;
}

function createContainer(): HTMLDivElement {
  const container = document.createElement('div');
  Object.defineProperty(container, 'getBoundingClientRect', {
    value: () => ({
      left: 0,
      top: 0,
      right: 800,
      bottom: 600,
      width: 800,
      height: 600,
    }),
  });
  document.body.appendChild(container);
  return container;
}

/** An x right of every listed line's chart label, where only the lines themselves are. */
function offLabelsX(groups: Map<string, Konva.Group>, lineIds: string[]): number {
  const rights = lineIds.map((lineId) => {
    const labelGroup = groups.get(lineId)!.getAttr('contentRefs').chartLabelGroup as Konva.Group;
    const box = labelGroup.getClientRect();
    return box.x + box.width;
  });
  return Math.max(...rights) + 8;
}

function makePositionBound(price: number): PriceLineLabelBounds {
  return {
    lineId: 'position-1',
    price,
    originalY: price,
    adjustedY: price,
    width: 84,
    height: 32,
    color: '#23d18b',
    label: {
      primaryText: 'position',
      textColor: '#ffffff',
    },
    lineStyle: 'solid',
    type: 'position',
    chartLabel: {
      offsetPercent: 0,
      segments: [
        {
          text: 'Long',
          backgroundColor: '#12382f',
          textColor: '#23d18b',
          borderColor: '#23d18b',
        },
      ],
      buttons: [
        {
          type: 'tp',
          icon: 'TP',
          backgroundColor: '#111111',
          iconColor: '#23d18b',
          borderColor: '#23d18b',
        },
        {
          type: 'sl',
          icon: 'SL',
          backgroundColor: '#111111',
          iconColor: '#ff7a18',
          borderColor: '#ff7a18',
        },
      ],
    },
    lineLength: 100,
    extendLeft: true,
    lineWidth: 1,
    partialEnabled: true,
    positionId: 'position-1',
    callbacks: {},
  };
}

function makeLastTradeBound(price: number): PriceLineLabelBounds {
  return {
    lineId: 'last-trade',
    price,
    originalY: price,
    adjustedY: price,
    width: 84,
    height: 18,
    color: '#cccccc',
    label: { primaryText: '77,090.0', textColor: '#101418' },
    lineStyle: 'dotted',
    type: 'price',
    fixed: true,
    priority: 100,
    lineWidth: 1,
  };
}

function makeOrderBound(price: number): PriceLineLabelBounds {
  return {
    lineId: 'order-1',
    price,
    originalY: price,
    adjustedY: price,
    width: 84,
    height: 32,
    color: '#2196F3',
    label: {
      primaryText: 'order',
      textColor: '#ffffff',
    },
    lineStyle: 'dotted',
    type: 'order',
    chartLabel: {
      offsetPercent: 0,
      segments: [
        {
          text: 'Buy Limit',
          backgroundColor: '#2196F3',
          textColor: '#ffffff',
          borderColor: '#2196F3',
        },
      ],
      buttons: [],
    },
    lineLength: 50,
    extendLeft: false,
    lineWidth: 1,
    callbacks: {},
  };
}

describe('PriceLineManager TP/SL dragging', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
  });

  it('renders dotted order lines with visible sparse dashes', () => {
    stubCanvasContext();
    const container = createContainer();
    const stage = new Konva.Stage({ container, width: 800, height: 600 });
    const layer = new Konva.Layer();
    stage.add(layer);

    const manager = new PriceLineManager({
      layer,
      width: 800,
      height: 600,
      margins: { top: 0, right: 80, bottom: 0, left: 0 },
      priceToY: (price) => price,
      yToPrice: (y) => y,
    });

    manager.update([makeOrderBound(100)]);

    const lineGroup = (manager as unknown as PriceLineManagerProbe).cachedLineGroups.get('order-1');
    const dashedLines = lineGroup?.find((node: Konva.Node) => node instanceof Konva.Line && node.dash().length > 0) as
      Konva.Line[] | undefined;

    expect(dashedLines?.length).toBeGreaterThan(0);
    for (const line of dashedLines ?? []) {
      expect(line.dash()).toEqual([1, 5]);
    }

    manager.dispose();
    stage.destroy();
  });

  it('uses absolute coordinates for cached TP/SL drag previews', () => {
    stubCanvasContext();
    const container = createContainer();
    const stage = new Konva.Stage({ container, width: 800, height: 600 });
    const layer = new Konva.Layer();
    const onSLMovePreview = vi.fn();
    stage.add(layer);

    const manager = new PriceLineManager({
      layer,
      width: 800,
      height: 600,
      margins: { top: 0, right: 80, bottom: 0, left: 0 },
      priceToY: (price) => price,
      yToPrice: (y) => y,
      onSLMovePreview,
    });

    manager.update([makePositionBound(100)]);
    manager.update([makePositionBound(150)]);

    const lineGroup = (manager as unknown as PriceLineManagerProbe).cachedLineGroups.get('position-1');
    const draggableButtons = lineGroup?.find(
      (node: Konva.Node) =>
        node instanceof Konva.Rect && node.draggable() && node.width() === 24 && node.height() === 18,
    ) as Konva.Rect[] | undefined;
    const slHitRect = draggableButtons?.[1];

    expect(slHitRect).toBeDefined();

    slHitRect!.fire('dragstart');
    slHitRect!.y(slHitRect!.y() + 10);
    slHitRect!.fire('dragmove');

    expect(onSLMovePreview).toHaveBeenCalledWith('position-1', 160, 100, expect.any(Number), expect.any(Number));

    manager.dispose();
    stage.destroy();
  });

  it('drags an editable TP line itself, committing through the parent line', () => {
    stubCanvasContext();
    const container = createContainer();
    const stage = new Konva.Stage({ container, width: 800, height: 600 });
    const layer = new Konva.Layer();
    const onTPDragEnd = vi.fn();
    const onTPMovePreview = vi.fn();
    stage.add(layer);

    const manager = new PriceLineManager({
      layer,
      width: 800,
      height: 600,
      margins: { top: 0, right: 80, bottom: 0, left: 0 },
      priceToY: (price) => price,
      yToPrice: (y) => y,
      onTPDragEnd,
      onTPMovePreview,
    });
    const tpLine = (draggable: boolean): PriceLineLabelBounds => ({
      lineId: 'order-1-tp',
      price: 200,
      originalY: 200,
      adjustedY: 200,
      width: 60,
      height: 18,
      color: '#12c48b',
      label: { primaryText: '200', textColor: '#ffffff' },
      lineStyle: 'dashed',
      type: 'price',
      draggable,
      bracketOf: { lineId: 'order-1', bracketType: 'tp' },
    });
    const lineHandle = () =>
      (manager as unknown as PriceLineManagerProbe).cachedLineGroups
        .get('order-1-tp')
        ?.findOne((node: Konva.Node) => node instanceof Konva.Rect && node.draggable() && node.height() === 12) as
        | Konva.Rect
        | undefined;

    manager.update([{ ...makeOrderBound(100), bracketsEditable: true }, tpLine(true)]);
    const handle = lineHandle();
    expect(handle).toBeDefined();
    handle!.fire('dragstart');
    handle!.y(handle!.y() + 20);
    handle!.fire('dragmove');
    handle!.fire('dragend');

    expect(onTPMovePreview).toHaveBeenCalledWith('order-1', 220, 100, expect.any(Number), expect.any(Number));
    expect(onTPDragEnd).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ lineId: 'order-1' }),
      220,
      undefined,
    );

    manager.update([makeOrderBound(100), tpLine(false)]);
    expect(lineHandle()).toBeUndefined();

    manager.dispose();
    stage.destroy();
  });

  it('bridges the bracket gap with a line so TP/SL joins the label', () => {
    stubCanvasContext();
    const container = createContainer();
    const stage = new Konva.Stage({ container, width: 800, height: 600 });
    const layer = new Konva.Layer();
    stage.add(layer);

    const manager = new PriceLineManager({
      layer,
      width: 800,
      height: 600,
      margins: { top: 0, right: 80, bottom: 0, left: 0 },
      priceToY: (price) => price,
      yToPrice: (y) => y,
    });

    manager.update([makePositionBound(100)]);

    const lineGroup = (manager as unknown as PriceLineManagerProbe).cachedLineGroups.get('position-1');
    const connector = lineGroup?.find(
      (node: Konva.Node) => node instanceof Konva.Line && node.points().length === 4 && node.points()[1] === 100,
    ) as Konva.Line[] | undefined;
    const gapLine = connector?.find((line) => line.points()[2]! - line.points()[0]! === 6);

    expect(gapLine).toBeDefined();
    expect(gapLine!.points()[3]).toBe(100);
    expect(gapLine!.stroke()).toBe('#23d18b');

    manager.dispose();
    stage.destroy();
  });

  it('does not draw vertical connector artifacts when an axis tag is de-overlapped', () => {
    stubCanvasContext();
    const container = createContainer();
    const stage = new Konva.Stage({ container, width: 800, height: 600 });
    const layer = new Konva.Layer();
    stage.add(layer);

    const manager = new PriceLineManager({
      layer,
      width: 800,
      height: 600,
      margins: { top: 0, right: 80, bottom: 0, left: 0 },
      priceToY: (price) => price,
      yToPrice: (y) => y,
    });
    const bound = makeOrderBound(100);
    bound.adjustedY = 130;

    manager.update([bound]);

    const lineGroup = (manager as unknown as PriceLineManagerProbe).cachedLineGroups.get('order-1');
    const verticalLines = lineGroup?.find((node: Konva.Node) => {
      if (!(node instanceof Konva.Line)) return false;
      const points = node.points();
      return points.length === 4 && points[0] === points[2] && points[1] !== points[3];
    }) as Konva.Line[] | undefined;

    expect(verticalLines).toHaveLength(0);

    manager.dispose();
    stage.destroy();
  });

  it('updates cached axis tag positions immediately when only de-overlap changes', () => {
    stubCanvasContext();
    const container = createContainer();
    const stage = new Konva.Stage({ container, width: 800, height: 600 });
    const layer = new Konva.Layer();
    stage.add(layer);

    const manager = new PriceLineManager({
      layer,
      width: 800,
      height: 600,
      margins: { top: 0, right: 80, bottom: 0, left: 0 },
      priceToY: (price) => price,
      yToPrice: (y) => y,
    });
    const initialBound = makeOrderBound(100);

    manager.update([initialBound]);
    const lineGroup = (manager as unknown as PriceLineManagerProbe).cachedLineGroups.get('order-1');
    const refs = lineGroup?.getAttr('contentRefs') as CachedLineContentRefsProbe | undefined;

    expect(refs?.priceAxisRect?.y()).toBe(100 - initialBound.height / 2);

    const shiftedBound = { ...initialBound, adjustedY: 130 };
    manager.update([shiftedBound]);

    expect((manager as unknown as PriceLineManagerProbe).cachedLineGroups.get('order-1')).toBe(lineGroup);
    expect(refs?.priceAxisRect?.y()).toBe(130 - shiftedBound.height / 2);

    manager.dispose();
    stage.destroy();
  });

  it('renders action button icons as centered vector strokes', () => {
    stubCanvasContext();
    const container = createContainer();
    const stage = new Konva.Stage({ container, width: 800, height: 600 });
    const layer = new Konva.Layer();
    stage.add(layer);

    const manager = new PriceLineManager({
      layer,
      width: 800,
      height: 600,
      margins: { top: 0, right: 80, bottom: 0, left: 0 },
      priceToY: (price) => price,
      yToPrice: (y) => y,
    });
    const bound = makePositionBound(100);
    bound.chartLabel!.buttons = [
      {
        type: 'reverse',
        icon: '↩',
        backgroundColor: '#2196F3',
        iconColor: '#ffffff',
        borderColor: '#2196F3',
      },
      {
        type: 'close',
        icon: '×',
        backgroundColor: '#2196F3',
        iconColor: '#ffffff',
        borderColor: '#2196F3',
      },
      ...bound.chartLabel!.buttons!,
    ];

    manager.update([bound]);

    const lineGroup = (manager as unknown as PriceLineManagerProbe).cachedLineGroups.get('position-1');
    const refs = lineGroup?.getAttr('contentRefs') as CachedLineContentRefsProbe | undefined;
    const reverseIcons = refs?.buttonIcons?.[0];
    const closeIcons = refs?.buttonIcons?.[1];

    expect(reverseIcons).toHaveLength(2);
    expect(closeIcons).toHaveLength(2);
    for (const icon of closeIcons ?? []) {
      const points = (icon as Konva.Line).points();
      expect((points[1]! + points[3]!) / 2).toBe(100);
    }
    expect((reverseIcons?.[0] as Konva.Arrow).points()[1]).toBe(97);
    expect((reverseIcons?.[1] as Konva.Arrow).points()[1]).toBe(103);

    manager.dispose();
    stage.destroy();
  });
});

describe('PriceLineManager order dragging', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
  });

  function draggableOrderBound(actionState: PriceLineLabelBounds['actionState']): PriceLineLabelBounds {
    return { ...makeOrderBound(100), draggable: true, actionState };
  }

  function dragHandle(manager: PriceLineManager): Konva.Rect {
    const group = (manager as unknown as PriceLineManagerProbe).cachedLineGroups.get('order-1');
    const handles = (group?.find((node: Konva.Node) => node instanceof Konva.Rect && node.draggable()) ??
      []) as Konva.Rect[];
    return handles[0];
  }

  function withManager(
    run: (manager: PriceLineManager) => void,
    options: Partial<ConstructorParameters<typeof PriceLineManager>[0]> = {},
  ): void {
    stubCanvasContext();
    const container = createContainer();
    const stage = new Konva.Stage({ container, width: 800, height: 600 });
    const layer = new Konva.Layer();
    stage.add(layer);
    const manager = new PriceLineManager({
      layer,
      width: 800,
      height: 600,
      margins: { top: 0, right: 80, bottom: 0, left: 0 },
      priceToY: (price) => price,
      yToPrice: (y) => y,
      ...options,
    });

    run(manager);

    manager.dispose();
    stage.destroy();
  }

  it('cancels a drag before binding invalidation without committing and permits fresh lines to render', () => {
    const onOrderMove = vi.fn();
    withManager(
      (manager) => {
        manager.update([draggableOrderBound(undefined)]);
        const staleHandle = dragHandle(manager);
        staleHandle.fire('dragstart');
        staleHandle.y(staleHandle.y() + 24);
        staleHandle.fire('dragmove');
        expect(manager.isDragging()).toBe(true);

        manager.cancelDrag();
        manager.update([]);
        staleHandle.fire('dragend');
        expect(onOrderMove).not.toHaveBeenCalled();
        expect(manager.isDragging()).toBe(false);
        manager.cancelDrag();

        manager.update([{ ...draggableOrderBound(undefined), price: 120, originalY: 120, adjustedY: 120 }]);
        expect((manager as unknown as PriceLineManagerProbe).cachedLineGroups.get('order-1')).toBeDefined();
        dragHandle(manager).fire('dragstart');
        expect(manager.isDragging()).toBe(true);
        manager.cancelDrag();
      },
      { onOrderMove },
    );
  });

  // The bug this covers: an amend the venue never echoed back in the shape the
  // action expected left the line pending, and pending refused every later drag
  // until the action timed out thirty seconds on.
  it('still lets the user drag a line that is only waiting for the venue to echo', () => {
    withManager((manager) => {
      manager.update([
        draggableOrderBound({
          kind: 'orderMove',
          isPending: true,
          isAwaitingCallback: false,
          isAwaitingConfirmation: true,
        }),
      ]);

      dragHandle(manager).fire('dragstart');

      expect(manager.isDragging()).toBe(true);
    });
  });

  it('refuses a drag while the round trip is still in the air', () => {
    withManager((manager) => {
      manager.update([
        draggableOrderBound({
          kind: 'orderMove',
          isPending: true,
          isAwaitingCallback: true,
          isAwaitingConfirmation: false,
        }),
      ]);

      dragHandle(manager).fire('dragstart');

      expect(manager.isDragging()).toBe(false);
    });
  });

  it('rebuilds after a moved order drag instead of reusing the translated drag group', () => {
    const onOrderMove = vi.fn();

    withManager(
      (manager) => {
        manager.update([draggableOrderBound(undefined)]);

        const handle = dragHandle(manager);
        const firstGroup = (manager as unknown as PriceLineManagerProbe).cachedLineGroups.get('order-1');
        expect(firstGroup).toBeDefined();

        handle.fire('dragstart');
        handle.y(handle.y() + 24);
        handle.fire('dragmove');
        handle.fire('dragend');

        expect(onOrderMove).toHaveBeenCalledWith('order-1', 124);
        expect((manager as unknown as PriceLineManagerProbe).needsFullRebuild).toBe(true);

        manager.update([{ ...draggableOrderBound(undefined), price: 124, originalY: 124, adjustedY: 124 }]);

        const rebuiltGroup = (manager as unknown as PriceLineManagerProbe).cachedLineGroups.get('order-1');
        expect(rebuiltGroup).toBeDefined();
        expect(rebuiltGroup).not.toBe(firstGroup);
        expect(rebuiltGroup?.y()).toBe(0);
        expect(rebuiltGroup?.getAttr('lineY')).toBe(124);
      },
      { onOrderMove },
    );
  });

  it.each([0.25, 2, 5])('starts order dragging at the current cached projection after axis scale %s', (scale) => {
    let factor = 1;
    const onOrderMove = vi.fn();
    const onOrderMoving = vi.fn();
    withManager(
      (manager) => {
        manager.update([draggableOrderBound(undefined)]);
        const first = (manager as unknown as PriceLineManagerProbe).cachedLineGroups.get('order-1');
        factor = scale;
        manager.update([{ ...draggableOrderBound(undefined), originalY: 100 * scale, adjustedY: 100 * scale }]);
        expect((manager as unknown as PriceLineManagerProbe).cachedLineGroups.get('order-1')).toBe(first);
        const handle = dragHandle(manager);
        handle.fire('dragstart');
        handle.y(handle.y() + 20);
        handle.fire('dragmove');
        expect(onOrderMoving).toHaveBeenLastCalledWith('order-1', 100 + 20 / scale);
        expect(manager.getRenderedPriceAxisLabelBounds()[0]).toEqual(
          expect.objectContaining({
            originalY: 100 * scale + 20,
            adjustedY: 100 * scale + 20,
            fixed: true,
          }),
        );
        handle.fire('dragend');
        expect(onOrderMove).toHaveBeenLastCalledWith('order-1', 100 + 20 / scale);
      },
      { priceToY: (price) => price * factor, yToPrice: (y) => y / factor, onOrderMove, onOrderMoving },
    );
  });

  it('cancels a rescaled order drag without moving its cached handle or submitting an action', () => {
    let factor = 1;
    const onOrderMove = vi.fn();
    withManager(
      (manager) => {
        manager.update([draggableOrderBound(undefined)]);
        factor = 2;
        manager.update([{ ...draggableOrderBound(undefined), originalY: 200, adjustedY: 200 }]);
        const handle = dragHandle(manager);
        const originalY = handle.getAbsolutePosition().y;
        handle.fire('dragstart');
        handle.y(handle.y() + 20);
        handle.fire('dragmove');
        manager.cancelDrag();
        expect(handle.getAbsolutePosition().y).toBe(originalY);
        expect(onOrderMove).not.toHaveBeenCalled();
      },
      { priceToY: (price) => price * factor, yToPrice: (y) => y / factor, onOrderMove },
    );
  });

  it('does not submit an unchanged order drag after the cached line was rescaled', () => {
    let factor = 1;
    const onOrderMove = vi.fn();
    withManager(
      (manager) => {
        manager.update([draggableOrderBound(undefined)]);
        factor = 2;
        manager.update([{ ...draggableOrderBound(undefined), originalY: 200, adjustedY: 200 }]);
        const handle = dragHandle(manager);
        handle.fire('dragstart');
        handle.fire('dragend');
        expect(onOrderMove).not.toHaveBeenCalled();
      },
      { priceToY: (price) => price * factor, yToPrice: (y) => y / factor, onOrderMove },
    );
  });

  // Nothing may rebuild the layer while a line is being dragged, so the tag
  // would otherwise sit at the price the drag started from until it was dropped.
  it('writes the dragged price into its own axis tag, and never lets the tag narrow', () => {
    const formatPrice = (price: number) => price.toFixed(2);
    const grown = new Map<string, number>();
    const growPriceAxisTagWidth = vi.fn((bound: PriceLineLabelBounds, text: string) => {
      const width = text.length * 7 + 8;
      const next = Math.max(grown.get(bound.lineId) ?? 0, width);
      grown.set(bound.lineId, next);
      return next;
    });

    withManager(
      (manager) => {
        manager.update([draggableOrderBound(undefined)]);

        const group = (manager as unknown as PriceLineManagerProbe).cachedLineGroups.get('order-1');
        const refs = group?.getAttr('contentRefs') as
          { priceAxisRect?: Konva.Rect; priceAxisPrimaryText?: Konva.Text } | undefined;
        const handle = dragHandle(manager);
        const stage = handle.getStage();
        const getPointerPosition = vi.spyOn(stage!, 'getPointerPosition');

        getPointerPosition.mockReturnValue({ x: 120, y: 100 });
        handle.fire('dragstart');

        getPointerPosition.mockReturnValue({ x: 120, y: 123_456_789 });
        handle.fire('dragmove');

        expect(refs?.priceAxisPrimaryText?.text()).toBe('123456789.00');
        const widestTag = refs?.priceAxisRect?.width() ?? 0;
        expect(widestTag).toBe('123456789.00'.length * 7 + 8);

        getPointerPosition.mockReturnValue({ x: 120, y: 9 });
        handle.fire('dragmove');

        expect(refs?.priceAxisPrimaryText?.text()).toBe('9.00');
        expect(refs?.priceAxisRect?.width()).toBe(widestTag);

        handle.fire('dragend');
      },
      { formatPrice, growPriceAxisTagWidth },
    );
  });

  it('uses stage pointer deltas for order drags so parent translation cannot offset the price', () => {
    const onOrderMove = vi.fn();

    withManager(
      (manager) => {
        manager.update([draggableOrderBound(undefined)]);

        const handle = dragHandle(manager);
        const stage = handle.getStage();
        const getPointerPosition = vi.spyOn(stage!, 'getPointerPosition');
        getPointerPosition.mockReturnValue({ x: 120, y: 100 });

        handle.fire('dragstart');
        getPointerPosition.mockReturnValue({ x: 120, y: 124 });
        handle.fire('dragmove');
        handle.fire('dragend');

        expect(onOrderMove).toHaveBeenCalledWith('order-1', 124);
      },
      { onOrderMove },
    );
  });

  it('keeps a selected trade line above overlapping trade lines', () => {
    withManager((manager) => {
      manager.update([
        { ...draggableOrderBound(undefined), lineId: 'order-1' },
        { ...draggableOrderBound(undefined), lineId: 'order-2' },
      ]);

      const firstGroup = (manager as unknown as PriceLineManagerProbe).cachedLineGroups.get('order-1');
      const secondGroup = (manager as unknown as PriceLineManagerProbe).cachedLineGroups.get('order-2');

      expect(firstGroup).toBeDefined();
      expect(secondGroup).toBeDefined();
      manager.selectLine('order-1');

      expect(firstGroup!.getZIndex()).toBeGreaterThan(secondGroup!.getZIndex());
    });
  });

  it('keeps the active dragged trade line above overlapping trade lines', () => {
    withManager((manager) => {
      manager.update([
        { ...draggableOrderBound(undefined), lineId: 'order-1' },
        { ...draggableOrderBound(undefined), lineId: 'order-2' },
      ]);

      const firstGroup = (manager as unknown as PriceLineManagerProbe).cachedLineGroups.get('order-1');
      const secondGroup = (manager as unknown as PriceLineManagerProbe).cachedLineGroups.get('order-2');
      const handle = dragHandle(manager);

      expect(firstGroup).toBeDefined();
      expect(secondGroup).toBeDefined();
      handle.fire('dragstart');

      expect(firstGroup!.getZIndex()).toBeGreaterThan(secondGroup!.getZIndex());
    });
  });

  it('hovers the nearest overlapping trade line instead of the topmost hit rect', () => {
    withManager((manager) => {
      manager.update([
        { ...draggableOrderBound(undefined), lineId: 'top-order', price: 100, originalY: 100, adjustedY: 100 },
        { ...draggableOrderBound(undefined), lineId: 'middle-order', price: 112, originalY: 112, adjustedY: 112 },
        { ...draggableOrderBound(undefined), lineId: 'bottom-order', price: 124, originalY: 124, adjustedY: 124 },
      ]);

      const topGroup = (manager as unknown as PriceLineManagerProbe).cachedLineGroups.get('top-order');
      const middleGroup = (manager as unknown as PriceLineManagerProbe).cachedLineGroups.get('middle-order');
      const bottomGroup = (manager as unknown as PriceLineManagerProbe).cachedLineGroups.get('bottom-order');

      expect(topGroup).toBeDefined();
      expect(middleGroup).toBeDefined();
      expect(bottomGroup).toBeDefined();

      expect(manager.updateHoverAt(300, 113)).toBe('passive');

      expect(middleGroup!.getZIndex()).toBeGreaterThan(topGroup!.getZIndex());
      expect(middleGroup!.getZIndex()).toBeGreaterThan(bottomGroup!.getZIndex());
    });
  });
});

describe('PriceLineManager TP/SL gating while an action is unconfirmed', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
  });

  // The TP button is one hit rect serving two gestures, and they do not share a
  // rule: a drag supersedes an action the venue has already answered, a click
  // would submit that same action a second time.
  it('lets the button be dragged but not clicked while awaiting confirmation', () => {
    stubCanvasContext();
    const container = createContainer();
    const stage = new Konva.Stage({ container, width: 800, height: 600 });
    const layer = new Konva.Layer();
    stage.add(layer);
    const onTPClick = vi.fn();
    const manager = new PriceLineManager({
      layer,
      width: 800,
      height: 600,
      margins: { top: 0, right: 80, bottom: 0, left: 0 },
      priceToY: (price) => price,
      yToPrice: (y) => y,
      onTPClick,
    });

    manager.update([
      {
        ...makePositionBound(100),
        actionState: {
          kind: 'positionTpMove',
          isPending: true,
          isAwaitingCallback: false,
          isAwaitingConfirmation: true,
        },
      },
    ]);

    const group = (manager as unknown as PriceLineManagerProbe).cachedLineGroups.get('position-1');
    const buttons = (group?.find((node: Konva.Node) => node instanceof Konva.Rect && node.draggable()) ??
      []) as Konva.Rect[];
    expect(buttons.length).toBeGreaterThan(0);

    buttons[0].fire('dragstart');
    expect(manager.isDragging()).toBe(true);

    buttons[0].fire('dragend');
    expect(onTPClick).not.toHaveBeenCalled();

    manager.dispose();
    stage.destroy();
  });
});

describe('PriceLineManager adapter label fonts', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
  });

  it('updates existing adapter fonts, measured widths and control geometry without resizing axis tags', async () => {
    stubCanvasContext(true);
    const stage = new Konva.Stage({ container: createContainer(), width: 800, height: 600 });
    const layer = new Konva.Layer();
    stage.add(layer);
    const manager = new PriceLineManager({
      layer,
      width: 800,
      height: 600,
      margins: { top: 0, right: 80, bottom: 0, left: 0 },
      priceToY: (price) => price,
      yToPrice: (y) => y,
    });
    const api = new TealchartApi('BTCUSDT', '15');
    const adapter = await api.createOrderLine();
    adapter
      .setPrice(100)
      .setText('Long')
      .setQuantity('2 BTC')
      .setBodyFont('bold 8px Arial')
      .setQuantityFont('12px Verdana');
    adapter.setBrackets({ takeProfit: 110, stopLoss: 90 });
    const renderAdapter = () => {
      const order = getTealchartApiLineRenderSnapshot(api).orderLines[0];
      const line = orderLineToPriceLine(order, String, '#00ff00');
      manager.update([{ ...makeOrderBound(100), lineId: order.id, chartLabel: line.chartLabel }]);
      return (manager as unknown as PriceLineManagerProbe).cachedLineGroups.get(order.id)!;
    };

    try {
      const smallGroup = renderAdapter();
      const smallRefs = smallGroup.getAttr('contentRefs');
      const initialWidth = smallRefs.segmentRects[0].width();
      const axisSize = smallRefs.priceAxisPrimaryText.fontSize();
      expect(smallRefs.segmentTexts[0].fontSize()).toBe(8);
      expect(smallRefs.segmentTexts[0].fontFamily()).toBe('Arial');
      expect(smallRefs.segmentTexts[0].fontStyle()).toBe('bold');
      expect(smallRefs.segmentTexts[1].fontSize()).toBe(12);
      expect(smallRefs.segmentTexts[1].fontFamily()).toBe('Verdana');

      adapter.setBodyFont('italic bold 20px "Fira Sans", sans-serif');
      const largeGroup = renderAdapter();
      const largeRefs = largeGroup.getAttr('contentRefs');
      expect(largeRefs.segmentTexts[0].fontSize()).toBe(20);
      expect(largeRefs.segmentTexts[0].fontStyle()).toBe('italic bold');
      expect(largeRefs.segmentTexts[0].fontFamily()).toBe('"Fira Sans", sans-serif');
      expect(largeRefs.segmentRects[0].width()).toBeGreaterThan(initialWidth);
      expect(largeRefs.segmentRects[0].height()).toBeGreaterThanOrEqual(26);
      expect(
        largeRefs.buttonRects.every((rect: Konva.Rect) => rect.height() === largeRefs.segmentRects[0].height()),
      ).toBe(true);
      expect(largeRefs.priceAxisPrimaryText.fontSize()).toBe(axisSize);
      const bracketHit = largeGroup.find(
        (node: Konva.Node) => node instanceof Konva.Rect && node.draggable(),
      ) as Konva.Rect[];
      expect(bracketHit.some((rect) => rect.height() === largeRefs.segmentRects[0].height())).toBe(true);
      expect(manager.updateHoverAt(largeRefs.segmentRects[0].x() + 4, 111)).toBe('passive');
    } finally {
      api.dispose();
      manager.dispose();
      stage.destroy();
    }
  });
});

describe('PriceLineManager trade line draw order', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
  });

  function setup() {
    stubCanvasContext();
    const container = createContainer();
    const stage = new Konva.Stage({ container, width: 800, height: 600 });
    const layer = new Konva.Layer();
    stage.add(layer);

    const manager = new PriceLineManager({
      layer,
      width: 800,
      height: 600,
      margins: { top: 0, right: 80, bottom: 0, left: 0 },
      priceToY: (price) => price,
      yToPrice: (y) => y,
    });

    // Deliberately input-ordered position-first: the tier, not arrival order,
    // is what has to put the position label on top.
    manager.update([makePositionBound(108), makeOrderBound(100), makeLastTradeBound(104)]);

    const groups = (manager as unknown as PriceLineManagerProbe).cachedLineGroups;
    const orderAbovePosition = () =>
      (groups.get('order-1')?.zIndex() ?? -1) > (groups.get('position-1')?.zIndex() ?? -1);

    return { manager, orderAbovePosition, stage };
  }

  it('keeps Average Fill above later-created scaled entries through price updates and temporary interaction promotion', async () => {
    const { manager, stage } = setup();
    const api = new TealchartApi('BTCUSDT', '15');
    const average = await api.createOrderLine();
    average.setPrice(300).setText('Average Fill').setQuantity('').setCancelAsSubmit(true).setEditable(true);
    const entry = await api.createOrderLine();
    entry.setPrice(304).setText('Buy').setQuantity('1').setEditable(true);
    entry.onMove(vi.fn());
    const render = () => {
      const lines = getTealchartApiLineRenderSnapshot(api).orderLines.map((line) =>
        orderLineToPriceLine(line, String, '#00ff00'),
      );
      const bounds = computeProjectedPriceLineLabelBounds(
        lines,
        {
          panes: [
            {
              id: 'main',
              type: 'main',
              heightRatio: 1,
              yMin: 0,
              yMax: 600,
              fixedRange: false,
              top: 0,
              bottom: 600,
              height: 600,
            },
          ],
          priceToY: (price) => price,
        },
        { font: () => '11px Arial', width: () => 84, height: () => 18 },
      );
      manager.update([...bounds, makePositionBound(302), makeLastTradeBound(303)]);
      return (manager as unknown as PriceLineManagerProbe).cachedLineGroups;
    };
    const above = (groups: Map<string, Konva.Group>, high: string, low: string) =>
      expect(groups.get(high)!.zIndex()).toBeGreaterThan(groups.get(low)!.zIndex());
    const ids = getTealchartApiLineRenderSnapshot(api).orderLines.map((line) => line.id);

    try {
      let groups = render();
      above(groups, ids[0], ids[1]);
      above(groups, 'position-1', ids[0]);
      above(groups, 'last-trade', 'position-1');
      entry.setPrice(298);
      groups = render();
      above(groups, ids[0], ids[1]);
      entry.setPrice(305);
      groups = render();
      above(groups, ids[0], ids[1]);

      // Off both labels, on the lines, so the painted order decides (a label under the
      // pointer owns it outright).
      expect(manager.updateHoverAt(offLabelsX(groups, ids), 305)).toBe('passive');
      above(groups, ids[1], ids[0]);
      manager.clearHover();
      above(groups, ids[0], ids[1]);
      manager.selectLine(ids[1]);
      above(groups, ids[1], ids[0]);
      manager.clearSelectedLine();
      above(groups, ids[0], ids[1]);
      const dragRect = groups
        .get(ids[1])!
        .find((node: Konva.Node) => node instanceof Konva.Rect && node.draggable())[0] as Konva.Rect;
      dragRect.fire('dragstart');
      expect(manager.isDragging()).toBe(true);
      above(groups, ids[1], ids[0]);
      dragRect.fire('dragend');
      manager.clearSelectedLine();
      above(groups, ids[0], ids[1]);
    } finally {
      api.dispose();
      manager.dispose();
      stage.destroy();
    }
  });

  it('rebuilds resting order paint rank when only priority changes', () => {
    const { manager, stage } = setup();
    const entry = { ...makeOrderBound(300), priority: 50 };
    const average = { ...makeOrderBound(304), lineId: 'average', priority: 60 };
    try {
      manager.update([entry, average]);
      let groups = (manager as unknown as PriceLineManagerProbe).cachedLineGroups;
      expect(groups.get('average')!.zIndex()).toBeGreaterThan(groups.get('order-1')!.zIndex());
      manager.update([entry, { ...average, priority: 40 }]);
      groups = (manager as unknown as PriceLineManagerProbe).cachedLineGroups;
      expect(groups.get('average')!.zIndex()).toBeLessThan(groups.get('order-1')!.zIndex());
    } finally {
      manager.dispose();
      stage.destroy();
    }
  });

  it.each([false, true])('keeps exact-price hover on the painted top row (Average Fill created first: %s)', async (averageFirst) => {
    const { manager, stage } = setup();
    const api = new TealchartApi('BTCUSDT', '15');
    const createAverage = async () => (await api.createOrderLine())
      .setPrice(300).setText('Average Fill').setQuantity('').setCancelAsSubmit(true).setEditable(true);
    const createEntry = async () => (await api.createOrderLine())
      .setPrice(300).setText('Buy').setQuantity('1').setEditable(true);
    let entry;
    if (averageFirst) {
      await createAverage();
      entry = await createEntry();
    } else {
      entry = await createEntry();
      await createAverage();
    }
    entry.onMove(vi.fn());
    const snapshot = getTealchartApiLineRenderSnapshot(api).orderLines;
    const averageId = snapshot.find((line) => line.text === 'Average Fill')!.id;
    const entryId = snapshot.find((line) => line.text === 'Buy')!.id;
    const groups = (manager as unknown as PriceLineManagerProbe).cachedLineGroups;
    const above = (high: string, low: string) => expect(groups.get(high)!.zIndex()).toBeGreaterThan(groups.get(low)!.zIndex());
    const render = () => manager.update(computeProjectedPriceLineLabelBounds(
      getTealchartApiLineRenderSnapshot(api).orderLines.map((line) => orderLineToPriceLine(line, String, '#00ff00')),
      { panes: [{ id: 'main', type: 'main', heightRatio: 1, yMin: 0, yMax: 600, fixedRange: false, top: 0, bottom: 600, height: 600 }], priceToY: (price) => price },
      { font: () => '11px Arial', width: () => 84, height: () => 18 },
    ));

    try {
      render();
      // Off both labels, on the lines, so the painted order decides (a label under the
      // pointer owns it outright).
      const x = offLabelsX(groups, [averageId, entryId]);
      above(averageId, entryId);
      expect(manager.updateHoverAt(x, 300)).toBe('passive');
      above(averageId, entryId);
      manager.clearHover();
      manager.selectLine(entryId);
      above(entryId, averageId);
      expect(manager.updateHoverAt(x, 300)).toBe('passive');
      above(entryId, averageId);
      manager.clearHover();
      manager.clearSelectedLine();
      above(averageId, entryId);

      const dragRect = groups.get(entryId)!.find((node: Konva.Node) => node instanceof Konva.Rect && node.draggable())[0] as Konva.Rect;
      dragRect.fire('dragstart');
      expect(manager.isDragging()).toBe(true);
      manager.updateHoverAt(x, 300);
      above(entryId, averageId);
      dragRect.fire('dragend');
      manager.clearHover();
      manager.clearSelectedLine();
      above(averageId, entryId);

      entry.setPrice(304);
      render();
      manager.updateHoverAt(x, 304);
      above(entryId, averageId);
      manager.clearHover();
      above(averageId, entryId);
    } finally {
      api.dispose();
      manager.dispose();
      stage.destroy();
    }
  });

  it('draws the last-trade tag above every trade line label', () => {
    const { manager, stage } = setup();

    const groups = (manager as unknown as PriceLineManagerProbe).cachedLineGroups;
    const lastTrade = groups.get('last-trade')?.zIndex() ?? -1;

    expect(lastTrade).toBeGreaterThan(groups.get('position-1')?.zIndex() ?? -1);
    expect(lastTrade).toBeGreaterThan(groups.get('order-1')?.zIndex() ?? -1);

    manager.dispose();
    stage.destroy();
  });

  it('draws position labels above order labels', () => {
    const { manager, orderAbovePosition, stage } = setup();

    expect(orderAbovePosition()).toBe(false);

    manager.dispose();
    stage.destroy();
  });

  it('lifts a hovered order above positions and drops it back on unhover', () => {
    const { manager, orderAbovePosition, stage } = setup();

    expect(manager.updateHoverAt(400, 100)).toBe('passive');
    expect(orderAbovePosition()).toBe(true);

    manager.clearHover();
    expect(orderAbovePosition()).toBe(false);

    manager.dispose();
    stage.destroy();
  });

  it('keeps a selected order above positions until it is deselected', () => {
    const { manager, orderAbovePosition, stage } = setup();

    manager.selectLine('order-1');
    expect(orderAbovePosition()).toBe(true);

    manager.clearHover();
    expect(orderAbovePosition()).toBe(true);

    manager.clearSelectedLine();
    expect(orderAbovePosition()).toBe(false);

    manager.dispose();
    stage.destroy();
  });
});

describe('PriceLineManager order-line context-menu hit test', () => {
  function withStage(run: (manager: PriceLineManager) => void): void {
    stubCanvasContext();
    const container = createContainer();
    const stage = new Konva.Stage({ container, width: 800, height: 600 });
    const layer = new Konva.Layer();
    stage.add(layer);
    const manager = new PriceLineManager({
      layer,
      width: 800,
      height: 600,
      margins: { top: 0, right: 80, bottom: 0, left: 0 },
      priceToY: (price) => price,
      yToPrice: (y) => y,
    });
    try {
      run(manager);
    } finally {
      manager.dispose();
      stage.destroy();
    }
  }

  it('finds the order line on its row and nothing away from it', () => {
    withStage((manager) => {
      manager.update([makeOrderBound(100)]);
      expect(manager.getOrderLineIdAtPoint(300, 100)).toBe('order-1');
      expect(manager.getOrderLineIdAtPoint(300, 300)).toBeNull();
    });
  });

  it('answers with nothing where a position owns the point, as hover would', () => {
    withStage((manager) => {
      manager.update([makeOrderBound(100), makePositionBound(104)]);
      expect(manager.updateHoverAt(300, 104)).toBe('passive');
      expect(manager.getOrderLineIdAtPoint(300, 104)).toBeNull();
      expect(manager.getOrderLineIdAtPoint(300, 98)).toBe('order-1');
    });
  });

  // Every guarded surface: the cancel and reverse/close buttons ACT on mousedown,
  // and the order body, TP/SL chips and bracket band call startDrag directly,
  // which bypasses Konva's own left-button-only drag default.
  describe('a right or middle press is left to the menu', () => {
    const button = (type: 'cancel' | 'reverse' | 'close', icon: string) =>
      ({ type, icon, backgroundColor: '#000', iconColor: '#fff', borderColor: '#000' }) as never;
    const surfaces = {
      'order body and cancel button': {
        lineId: 'order-1',
        bounds: (): PriceLineLabelBounds[] => {
          const order = { ...makeOrderBound(100), draggable: true };
          order.chartLabel = { ...order.chartLabel!, buttons: [button('cancel', '×')] };
          return [order];
        },
        acts: ['onOrderCancel'],
        drags: true,
      },
      'position reverse, close and TP/SL chips': {
        lineId: 'position-1',
        bounds: (): PriceLineLabelBounds[] => {
          const position = makePositionBound(300);
          position.chartLabel!.buttons = [button('reverse', '↩'), button('close', '×'), ...position.chartLabel!.buttons!];
          return [position];
        },
        acts: ['onPositionReverse', 'onPositionClose'],
        drags: true,
      },
      'editable bracket band': {
        lineId: 'order-1-tp',
        bounds: (): PriceLineLabelBounds[] => [
          { ...makeOrderBound(100), bracketsEditable: true },
          {
            lineId: 'order-1-tp',
            price: 200,
            originalY: 200,
            adjustedY: 200,
            width: 60,
            height: 18,
            color: '#12c48b',
            label: { primaryText: '200', textColor: '#ffffff' },
            lineStyle: 'dashed',
            type: 'price',
            draggable: true,
            bracketOf: { lineId: 'order-1', bracketType: 'tp' },
          },
        ],
        acts: [] as string[],
        drags: true,
      },
    };

    function setup(surface: (typeof surfaces)[keyof typeof surfaces]) {
      stubCanvasContext();
      const stage = new Konva.Stage({ container: createContainer(), width: 800, height: 600 });
      const layer = new Konva.Layer();
      stage.add(layer);
      const actions = { onOrderCancel: vi.fn(), onPositionReverse: vi.fn(), onPositionClose: vi.fn() };
      const manager = new PriceLineManager({
        layer,
        width: 800,
        height: 600,
        margins: { top: 0, right: 80, bottom: 0, left: 0 },
        priceToY: (price) => price,
        yToPrice: (y) => y,
        ...actions,
      });
      manager.update(surface.bounds());
      const group = (manager as unknown as PriceLineManagerProbe).cachedLineGroups.get(surface.lineId)!;
      const rects = group.find((node: Konva.Node) => node instanceof Konva.Rect && node.listening()) as Konva.Rect[];
      const startDrag = vi.spyOn(Konva.Node.prototype, 'startDrag').mockImplementation(() => undefined);
      const fire = (type: string, evt: Event) => rects.forEach((rect) => rect.fire(type, { evt }));
      const dispose = () => {
        startDrag.mockRestore();
        manager.dispose();
        stage.destroy();
      };
      return { actions, dispose, fire, rects, startDrag };
    }

    it.each(Object.entries(surfaces))('%s: no drag and no action', (_name, surface) => {
      const { actions, dispose, fire, rects, startDrag } = setup(surface);
      expect(rects.length).toBeGreaterThan(0);
      fire('mousedown', new MouseEvent('mousedown', { button: 2 }));
      fire('mousedown', new MouseEvent('mousedown', { button: 1 }));
      expect(startDrag).not.toHaveBeenCalled();
      for (const action of Object.values(actions)) expect(action).not.toHaveBeenCalled();
      dispose();
    });

    it.each(Object.entries(surfaces))('%s: a primary press and a touch still act', (_name, surface) => {
      for (const evt of [new MouseEvent('mousedown', { button: 0 }), new Event('touchstart')]) {
        const { actions, dispose, fire, startDrag } = setup(surface);
        fire(evt.type, evt);
        if (surface.drags) expect(startDrag, evt.type).toHaveBeenCalled();
        for (const action of surface.acts) {
          expect(actions[action as keyof typeof actions], `${evt.type} ${action}`).toHaveBeenCalled();
        }
        dispose();
      }
    });
  });
});

describe('PriceLineManager stacked trade labels (GLYDE-462)', () => {
  const cancel = {
    type: 'cancel',
    icon: '×',
    backgroundColor: '#000',
    iconColor: '#fff',
    borderColor: '#000',
  } as never;

  function stackedOrders(lowerAdjustedY: number, lowerPrice = 104): PriceLineLabelBounds[] {
    const order = (lineId: string, price: number, adjustedY: number): PriceLineLabelBounds => {
      const bound = { ...makeOrderBound(price), lineId, adjustedY, height: 17, lineLength: 100 };
      bound.chartLabel = { ...bound.chartLabel!, buttons: [cancel] };
      return bound;
    };
    // Two quotes four pixels apart, after the axis-tag de-overlap pushed their tags apart.
    return [order('sell', 100, 91), order('buy', lowerPrice, lowerAdjustedY)];
  }

  // The 18 pt labels stack 20 pt apart, as native's do.
  const SELL_Y = 100;
  const BUY_Y = 120;

  function labelRect(group: Konva.Group): { top: number; bottom: number } {
    const rect = group.findOne(
      (node: Konva.Node) => node instanceof Konva.Rect && node.getAttr('fill') === '#2196F3',
    ) as Konva.Rect;
    const { y, height } = rect.getClientRect();
    return { top: y, bottom: y + height };
  }

  it('stacks the two labels against each other, so neither covers the other or its cancel button', () => {
    stubCanvasContext();
    const stage = new Konva.Stage({ container: createContainer(), width: 800, height: 600 });
    const layer = new Konva.Layer();
    stage.add(layer);
    const onOrderCancel = vi.fn();
    const manager = new PriceLineManager({
      layer,
      width: 800,
      height: 600,
      margins: { top: 0, right: 80, bottom: 0, left: 0 },
      priceToY: (price) => price,
      yToPrice: (y) => y,
      onOrderCancel,
    });
    try {
      manager.update(stackedOrders(110));
      const groups = (manager as unknown as PriceLineManagerProbe).cachedLineGroups;
      const sell = labelRect(groups.get('sell')!);
      const buy = labelRect(groups.get('buy')!);
      expect(sell.bottom).toBeLessThanOrEqual(buy.top);
      expect((sell.top + sell.bottom) / 2).toBeCloseTo(SELL_Y, 0);
      expect((buy.top + buy.bottom) / 2).toBeCloseTo(BUY_Y, 0);

      // Each cancel button sits on its own label, clear of the other label.
      const cancelCenterY = (lineId: string) => {
        const icon = (groups.get(lineId)!.getAttr('contentRefs') as CachedLineContentRefsProbe).buttonIcons![0]![0];
        const box = icon.getClientRect();
        return box.y + box.height / 2;
      };
      expect(cancelCenterY('sell')).toBeCloseTo(SELL_Y, 0);
      expect(cancelCenterY('buy')).toBeCloseTo(BUY_Y, 0);
      expect(cancelCenterY('buy')).toBeGreaterThan(sell.bottom);
      expect(manager.getOrderLineIdAtPoint(40, BUY_Y)).toBe('buy');
      expect(manager.getOrderLineIdAtPoint(40, SELL_Y - 3)).toBe('sell');

      // The labels follow their own stack, not the axis tags: a tag de-overlap
      // change alone leaves them where they are.
      manager.update(stackedOrders(130));
      const centre = (lineId: string) => {
        const rect = labelRect((manager as unknown as PriceLineManagerProbe).cachedLineGroups.get(lineId)!);
        return (rect.top + rect.bottom) / 2;
      };
      expect(centre('buy')).toBeCloseTo(BUY_Y, 0);

      // Once the prices move apart the labels sit on them again, on the cached fast path.
      manager.update(stackedOrders(150, 150));
      expect(centre('sell')).toBeCloseTo(100, 0);
      expect(centre('buy')).toBeCloseTo(150, 0);
    } finally {
      manager.dispose();
      stage.destroy();
    }
  });
});

// Codex re-review of #1592: a held drop sits outside the stack, at its drop price, possibly
// over stacked labels; hover and the menu must pick the order a press there acts on.
describe('PriceLineManager held drop over stacked labels', () => {
  const cancel = {
    type: 'cancel',
    icon: '×',
    backgroundColor: '#000',
    iconColor: '#fff',
    borderColor: '#000',
  } as never;

  it('gives hover and the menu to the order a press acts on, selected or not', () => {
    installRasterCanvas();
    const stage = new Konva.Stage({ container: createContainer(), width: 800, height: 600 });
    const layer = new Konva.Layer();
    stage.add(layer);
    const manager = new PriceLineManager({
      layer,
      width: 800,
      height: 600,
      margins: { top: 0, right: 80, bottom: 0, left: 0 },
      priceToY: (price) => price,
      yToPrice: (y) => y,
      onOrderMove: vi.fn(),
    });
    const groups = () => (manager as unknown as PriceLineManagerProbe).cachedLineGroups;
    const order = (lineId: string, price: number): PriceLineLabelBounds => {
      const bound = { ...makeOrderBound(price), lineId, height: 17, lineLength: 100, draggable: true };
      bound.chartLabel = { ...bound.chartLabel!, buttons: [cancel] };
      return bound;
    };
    const mismatches = () => {
      layer.draw();
      const found: string[] = [];
      for (let y = 170; y <= 260; y += 1) {
        for (let x = 0; x <= 140; x += 2) {
          const shape = stage.getIntersection({ x, y });
          if (!shape || shape.getAttr('tealchartPassiveCrosshairHit') === true) continue;
          const pressOwner = [...groups()].find(([, group]) => group.isAncestorOf(shape))?.[0];
          const menuOwner = manager.getOrderLineIdAtPoint(x, y);
          if (pressOwner !== menuOwner) found.push(`(${x},${y}) press=${pressOwner} menu=${menuOwner}`);
        }
      }
      return found;
    };
    try {
      manager.update([order('a', 200), order('b', 204), order('moved', 104)]);
      const handle = groups()
        .get('moved')!
        .findOne((node: Konva.Node) => node instanceof Konva.Rect && node.draggable()) as Konva.Rect;
      const pointer = vi.spyOn(stage, 'getPointerPosition');
      pointer.mockReturnValue({ x: 20, y: 104 });
      handle.fire('dragstart');
      pointer.mockReturnValue({ x: 20, y: 210 });
      handle.fire('dragmove');
      handle.fire('dragend');
      expect(groups().get('moved')!.getAttr('lineY')).toBeCloseTo(210, 5);

      expect(mismatches()).toEqual([]);
      manager.clearSelectedLine();
      expect(mismatches()).toEqual([]);
    } finally {
      manager.dispose();
      stage.destroy();
    }
  });
});

// TEAL-221: a dragged order kept the stack offset it had at dragstart, so its label
// trailed 20 px off its line, and its neighbour stayed pushed aside by an order that had left.
describe('PriceLineManager dragged order label', () => {
  const draggableOrder = (lineId: string, price: number): PriceLineLabelBounds => ({
    ...makeOrderBound(price),
    lineId,
    height: 17,
    lineLength: 100,
    draggable: true,
  });

  function harness() {
    stubCanvasContext();
    const stage = new Konva.Stage({ container: createContainer(), width: 800, height: 600 });
    const layer = new Konva.Layer();
    stage.add(layer);
    const onOrderMove = vi.fn();
    const manager = new PriceLineManager({
      layer,
      width: 800,
      height: 600,
      margins: { top: 0, right: 80, bottom: 0, left: 0 },
      priceToY: (price) => price,
      yToPrice: (y) => y,
      onOrderMove,
    });
    const pointer = vi.spyOn(stage, 'getPointerPosition');
    const group = (lineId: string) => (manager as unknown as PriceLineManagerProbe).cachedLineGroups.get(lineId)!;
    const handle = (lineId: string) =>
      group(lineId).findOne((node: Konva.Node) => node instanceof Konva.Rect && node.draggable()) as Konva.Rect;
    return {
      manager,
      onOrderMove,
      labelCentre: (lineId: string) => {
        const rect = group(lineId).findOne(
          (node: Konva.Node) => node instanceof Konva.Rect && node.getAttr('fill') === '#2196F3',
        ) as Konva.Rect;
        const { y, height } = rect.getClientRect();
        return y + height / 2;
      },
      lineY: (lineId: string) => group(lineId).getAttr('lineY') as number,
      drag: (lineId: string, fromY: number, toY: number) => {
        const target = handle(lineId);
        pointer.mockReturnValue({ x: 20, y: fromY });
        target.fire('dragstart');
        pointer.mockReturnValue({ x: 20, y: toY });
        target.fire('dragmove');
        return { end: () => target.fire('dragend') };
      },
      dispose: () => {
        manager.dispose();
        stage.destroy();
      },
    };
  }

  it('rides its own line while dragged, and the label it pushed aside returns to its price', () => {
    const { manager, labelCentre, lineY, drag, dispose } = harness();
    try {
      manager.update([draggableOrder('sell', 100), draggableOrder('buy', 104)]);
      expect(labelCentre('sell')).toBeCloseTo(100, 0);
      expect(labelCentre('buy')).toBeCloseTo(120, 0);

      const gesture = drag('sell', 100, 300);
      expect(lineY('sell')).toBeCloseTo(300, 5);
      expect(labelCentre('sell')).toBeCloseTo(300, 0);
      // The stack no longer holds the dragged order, so the buy sits on its own price.
      expect(labelCentre('buy')).toBeCloseTo(104, 0);
      gesture.end();
    } finally {
      dispose();
    }
  });

  it('drops a stacked label onto its line as the drag starts', () => {
    const { manager, labelCentre, drag, dispose } = harness();
    try {
      manager.update([draggableOrder('sell', 100), draggableOrder('buy', 104)]);
      const gesture = drag('buy', 120, 220);
      expect(labelCentre('buy')).toBeCloseTo(204, 0);
      expect(labelCentre('sell')).toBeCloseTo(100, 0);
      gesture.end();
    } finally {
      dispose();
    }
  });

  it('restacks when a drag is cancelled or released where it began', () => {
    const { manager, onOrderMove, labelCentre, drag, dispose } = harness();
    try {
      manager.update([draggableOrder('sell', 100), draggableOrder('buy', 104)]);

      drag('buy', 120, 220);
      manager.cancelDrag();
      expect(labelCentre('buy')).toBeCloseTo(120, 0);
      expect(labelCentre('sell')).toBeCloseTo(100, 0);

      drag('sell', 100, 100).end();
      expect(onOrderMove).not.toHaveBeenCalled();
      expect(labelCentre('sell')).toBeCloseTo(100, 0);
      expect(labelCentre('buy')).toBeCloseTo(120, 0);
    } finally {
      dispose();
    }
  });

  it('keeps a committed order on its drop price until the amend restacks it', () => {
    const { manager, onOrderMove, labelCentre, drag, dispose } = harness();
    try {
      manager.update([draggableOrder('sell', 100), draggableOrder('buy', 104)]);
      drag('sell', 100, 300).end();
      expect(onOrderMove).toHaveBeenCalledWith('sell', 300);
      expect(labelCentre('sell')).toBeCloseTo(300, 0);
      expect(labelCentre('buy')).toBeCloseTo(104, 0);

      // The amend lands back beside the buy: both stack again.
      manager.update([draggableOrder('sell', 102), draggableOrder('buy', 104)]);
      expect(labelCentre('sell')).toBeCloseTo(102, 0);
      expect(labelCentre('buy')).toBeCloseTo(122, 0);
    } finally {
      dispose();
    }
  });

  // Codex review of #1590: a second drag before the first amend's rebuild replaced the
  // first order's hold, restacking it from its old price while it sat at its drop price.
  it('holds every committed order on its drop price through later drags until the rebuild', () => {
    const { manager, labelCentre, drag, dispose } = harness();
    try {
      manager.update([draggableOrder('sell', 100), draggableOrder('buy', 104), draggableOrder('far', 400)]);
      drag('buy', 120, 220).end();
      expect(labelCentre('buy')).toBeCloseTo(204, 0);

      const second = drag('far', 400, 500);
      expect(labelCentre('buy')).toBeCloseTo(204, 0);
      expect(labelCentre('sell')).toBeCloseTo(100, 0);
      second.end();
      expect(labelCentre('buy')).toBeCloseTo(204, 0);

      drag('sell', 100, 140);
      manager.cancelDrag();
      expect(labelCentre('buy')).toBeCloseTo(204, 0);
      expect(labelCentre('sell')).toBeCloseTo(100, 0);

      // The rebuild carries both amends and restacks everything.
      manager.update([draggableOrder('sell', 100), draggableOrder('buy', 204), draggableOrder('far', 500)]);
      expect(labelCentre('buy')).toBeCloseTo(204, 0);
      expect(labelCentre('far')).toBeCloseTo(500, 0);
    } finally {
      dispose();
    }
  });

  // Claude review of #1590: a press that didn't move, on an order still waiting for its
  // amend, put it back in the stack at its old price while its line sat at the drop price.
  it('keeps a waiting drop held through a press that does not move it', () => {
    const { manager, labelCentre, drag, dispose } = harness();
    try {
      manager.update([draggableOrder('sell', 100), draggableOrder('buy', 104)]);
      drag('buy', 120, 220).end();
      drag('buy', 204, 204).end();
      expect(labelCentre('buy')).toBeCloseTo(204, 0);
      drag('buy', 204, 240);
      manager.cancelDrag();
      expect(labelCentre('buy')).toBeCloseTo(204, 0);
    } finally {
      dispose();
    }
  });

  // CodeRabbit on #1590: a host that renders the amend from inside onOrderMove rebuilt
  // while the drag was still active, so the order never rejoined the stack.
  it('restacks when the host renders the amend from inside onOrderMove', () => {
    const { manager, onOrderMove, labelCentre, drag, dispose } = harness();
    try {
      manager.update([draggableOrder('sell', 100), draggableOrder('buy', 104)]);
      onOrderMove.mockImplementation(() => manager.update([draggableOrder('sell', 102), draggableOrder('buy', 104)]));
      drag('sell', 100, 102).end();
      expect(onOrderMove).toHaveBeenCalledWith('sell', 102);
      expect(labelCentre('sell')).toBeCloseTo(102, 0);
      expect(labelCentre('buy')).toBeCloseTo(122, 0);

      // Later position-only updates keep the stack.
      manager.update([draggableOrder('sell', 102), draggableOrder('buy', 104)]);
      expect(labelCentre('buy')).toBeCloseTo(122, 0);
    } finally {
      dispose();
    }
  });
});

describe('PriceLineManager trade label beside a last-trade tag', () => {
  // A resting buy one tick under last trade. Its axis tag gives way under the
  // fixed two-line last-trade tag; its label used to ride that offset and read
  // as an order well under the market.
  function lastTradeAndOrder(): PriceLineLabelBounds[] {
    const lastTrade = { ...makeLastTradeBound(300), height: 30, adjustedY: 300 };
    const order = { ...makeOrderBound(301), height: 17, adjustedY: 300 + 15 + 2 + 8.5, lineLength: 100 };
    return [lastTrade, order];
  }

  function labelCenterY(group: Konva.Group): number {
    const rect = group.findOne(
      (node: Konva.Node) => node instanceof Konva.Rect && node.getAttr('fill') === '#2196F3',
    ) as Konva.Rect;
    const { y, height } = rect.getClientRect();
    return y + height / 2;
  }

  function setup() {
    stubCanvasContext();
    const stage = new Konva.Stage({ container: createContainer(), width: 800, height: 600 });
    const layer = new Konva.Layer();
    stage.add(layer);
    const manager = new PriceLineManager({
      layer,
      width: 800,
      height: 600,
      margins: { top: 0, right: 80, bottom: 0, left: 0 },
      priceToY: (price) => price,
      yToPrice: (y) => y,
    });
    const groups = () => (manager as unknown as PriceLineManagerProbe).cachedLineGroups;
    return {
      manager,
      groups,
      dispose: () => {
        manager.dispose();
        stage.destroy();
      },
    };
  }

  it('keeps the label and its hits on the order price while the axis tag stacks', () => {
    const { manager, groups, dispose } = setup();
    try {
      manager.update(lastTradeAndOrder());
      expect(labelCenterY(groups().get('order-1')!)).toBeCloseTo(301, 0);
      expect(manager.getOrderLineIdAtPoint(300, 301)).toBe('order-1');
      expect(manager.getOrderLineIdAtPoint(300, 325.5)).toBeNull();

      // The cached fast path keeps it there too.
      manager.update(lastTradeAndOrder());
      expect(labelCenterY(groups().get('order-1')!)).toBeCloseTo(301, 0);
    } finally {
      dispose();
    }
  });
});

describe('PriceLineManager trade labels above an indicator pane', () => {
  it('keeps a stacked label inside the main pane, on full renders and the fast path', () => {
    stubCanvasContext();
    const stage = new Konva.Stage({ container: createContainer(), width: 800, height: 600 });
    const layer = new Konva.Layer();
    stage.add(layer);
    const manager = new PriceLineManager({
      layer,
      width: 800,
      height: 600,
      margins: { top: 0, right: 80, bottom: 0, left: 0 },
      priceToY: (price) => price,
      yToPrice: (y) => y,
      getMainPaneBand: () => ({ top: 0, bottom: 300 }),
    });
    const orders = (): PriceLineLabelBounds[] => [
      { ...makeOrderBound(290), lineId: 'upper', lineLength: 100 },
      { ...makeOrderBound(294), lineId: 'lower', lineLength: 100 },
    ];
    const labelBottom = (lineId: string) => {
      const rect = (manager as unknown as PriceLineManagerProbe).cachedLineGroups
        .get(lineId)!
        .findOne((node: Konva.Node) => node instanceof Konva.Rect && node.getAttr('fill') === '#2196F3') as Konva.Rect;
      const { y, height } = rect.getClientRect();
      return y + height;
    };
    try {
      manager.update(orders());
      expect(labelBottom('lower')).toBeLessThanOrEqual(301);
      manager.update(orders());
      expect(labelBottom('lower')).toBeLessThanOrEqual(301);
    } finally {
      manager.dispose();
      stage.destroy();
    }
  });
});

describe('PriceLineManager stacked label controls', () => {
  const cancel = {
    type: 'cancel',
    icon: '×',
    backgroundColor: '#000',
    iconColor: '#fff',
    borderColor: '#000',
  } as never;

  // Codex review of #1588: two buys either side of last trade stack 20 px apart, inside
  // a 44 px control, and a click on the upper ✕ cancelled the lower order.
  function quotes(lowerPrice = 306): PriceLineLabelBounds[] {
    const order = (lineId: string, price: number): PriceLineLabelBounds => {
      const bound = { ...makeOrderBound(price), lineId, height: 17, lineLength: 100 };
      bound.chartLabel = { ...bound.chartLabel!, buttons: [cancel] };
      return bound;
    };
    return [{ ...makeLastTradeBound(300), height: 30 }, order('upper', 294), order('lower', lowerPrice)];
  }

  /** The vertical span a 44 px control actually takes clicks in, from its hit function. */
  function hitSpan(target: Konva.Rect): { top: number; bottom: number } {
    const absoluteTop = target.getAbsolutePosition().y;
    let span = { top: absoluteTop, bottom: absoluteTop + target.height() };
    const context = {
      beginPath: () => {},
      closePath: () => {},
      fillStrokeShape: () => {},
      rect: (_x: number, y: number, _width: number, height: number) => {
        const top = target.getAbsolutePosition().y + y;
        span = { top, bottom: top + height };
      },
    };
    target.hitFunc()?.call(target, context as never, target);
    return span;
  }

  function cancelTarget(group: Konva.Group): Konva.Rect {
    return group.findOne(
      (node: Konva.Node) => node instanceof Konva.Rect && node.height() === 44 && node.width() < 40,
    ) as Konva.Rect;
  }

  it("never lets one label's ✕ take clicks on its neighbour's", () => {
    stubCanvasContext();
    const stage = new Konva.Stage({ container: createContainer(), width: 800, height: 600 });
    const layer = new Konva.Layer();
    stage.add(layer);
    const manager = new PriceLineManager({
      layer,
      width: 800,
      height: 600,
      margins: { top: 0, right: 80, bottom: 0, left: 0 },
      priceToY: (price) => price,
      yToPrice: (y) => y,
    });
    const groups = () => (manager as unknown as PriceLineManagerProbe).cachedLineGroups;
    const iconCenterY = (lineId: string) => {
      const icon = (groups().get(lineId)!.getAttr('contentRefs') as CachedLineContentRefsProbe).buttonIcons![0]![0];
      const box = icon.getClientRect();
      return box.y + box.height / 2;
    };
    try {
      manager.update(quotes());
      const upper = hitSpan(cancelTarget(groups().get('upper')!));
      const lower = hitSpan(cancelTarget(groups().get('lower')!));
      expect(upper.bottom).toBeLessThanOrEqual(lower.top);
      expect(iconCenterY('upper')).toBeGreaterThan(upper.top);
      expect(iconCenterY('upper')).toBeLessThan(upper.bottom);
      expect(iconCenterY('lower')).toBeGreaterThan(lower.top);
      expect(iconCenterY('lower')).toBeLessThan(lower.bottom);
      // Off the stack the control keeps its full 44 px.
      expect(upper.bottom - upper.top).toBeLessThan(44);
      expect(upper.top).toBeCloseTo(294 - 22, 0);

      // The fast path restacks: apart again, both get the full 44 px back.
      manager.update(quotes(400));
      const apart = hitSpan(cancelTarget(groups().get('lower')!));
      expect(apart.bottom - apart.top).toBeCloseTo(44, 5);
      expect(hitSpan(cancelTarget(groups().get('upper')!)).bottom).toBeCloseTo(294 + 22, 0);
    } finally {
      manager.dispose();
      stage.destroy();
    }
  });
});

/** Real raster contexts, so Konva's hit canvas answers which shape owns a point. */
function installRasterCanvas(): void {
  const backing = new WeakMap<HTMLCanvasElement, Canvas>();
  for (const dimension of ['width', 'height'] as const) {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, dimension)!;
    vi.spyOn(HTMLCanvasElement.prototype, dimension, 'set').mockImplementation(function (
      this: HTMLCanvasElement,
      value: number,
    ) {
      descriptor.set!.call(this, value);
      const raster = backing.get(this);
      if (raster) raster[dimension] = this[dimension];
    });
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    if (!backing.has(this)) backing.set(this, createCanvas(this.width || 1, this.height || 1));
    return backing.get(this)!.getContext('2d') as unknown as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement['getContext']);
}

describe('PriceLineManager stacked label clicks through the hit canvas', () => {
  const cancel = {
    type: 'cancel',
    icon: '×',
    backgroundColor: '#000',
    iconColor: '#fff',
    borderColor: '#000',
  } as never;

  const order = (lineId: string, price: number, extra: Partial<PriceLineLabelBounds> = {}): PriceLineLabelBounds => {
    const bound = { ...makeOrderBound(price), lineId, height: 17, lineLength: 100, ...extra };
    bound.chartLabel = { ...bound.chartLabel!, buttons: [cancel] };
    return bound;
  };

  // Codex review of #1588: buys at 294 and 306 either side of last trade stack their
  // labels at 294 and 314. The lower order's 44 px ✕ and then its full-width hover row
  // lay over the upper label, so a click on the upper ✕ cancelled the lower order, or nothing.
  function quotes(lowerPrice = 306): PriceLineLabelBounds[] {
    return [{ ...makeLastTradeBound(300), height: 30 }, order('upper', 294), order('lower', lowerPrice)];
  }

  function harness() {
    installRasterCanvas();
    const stage = new Konva.Stage({ container: createContainer(), width: 800, height: 600 });
    const layer = new Konva.Layer();
    stage.add(layer);
    const onOrderCancel = vi.fn();
    const manager = new PriceLineManager({
      layer,
      width: 800,
      height: 600,
      margins: { top: 0, right: 80, bottom: 0, left: 0 },
      priceToY: (price) => price,
      yToPrice: (y) => y,
      onOrderCancel,
    });
    const groups = () => (manager as unknown as PriceLineManagerProbe).cachedLineGroups;
    return {
      manager,
      groups,
      render: (bounds: PriceLineLabelBounds[]) => {
        manager.update(bounds);
        layer.draw();
      },
      iconCenter: (lineId: string) => {
        const icon = (groups().get(lineId)!.getAttr('contentRefs') as CachedLineContentRefsProbe).buttonIcons![0]![0];
        const box = icon.getClientRect();
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      },
      owner: (point: { x: number; y: number }) => {
        const shape = stage.getIntersection(point);
        return [...groups()].find(([, group]) => shape && group.isAncestorOf(shape))?.[0] ?? null;
      },
      click: (point: { x: number; y: number }) => {
        onOrderCancel.mockClear();
        stage.getIntersection(point)?.fire('mousedown', { evt: new MouseEvent('mousedown', { button: 0 }) }, true);
        return onOrderCancel.mock.calls.map(([lineId]) => lineId);
      },
      stage,
      dispose: () => {
        manager.dispose();
        stage.destroy();
      },
    };
  }

  it('sends each ✕ click to its own order, on full renders and the fast path', () => {
    const { render, iconCenter, owner, click, dispose } = harness();
    try {
      render(quotes());
      expect(iconCenter('upper').y).toBeCloseTo(294, 0);
      expect(iconCenter('lower').y).toBeCloseTo(314, 0);
      expect(click(iconCenter('upper'))).toEqual(['upper']);
      expect(click(iconCenter('lower'))).toEqual(['lower']);
      // The upper label's body and the space just under it belong to the upper order too.
      expect(owner({ x: 20, y: 294 })).toBe('upper');
      expect(owner({ x: 20, y: 302 })).toBe('upper');
      // The lower line keeps its hover row along its own price, clear of the upper label.
      expect(owner({ x: 400, y: 307 })).toBe('lower');

      // Restacked on the fast path: far apart, each ✕ still answers for its own order.
      render(quotes(400));
      expect(click(iconCenter('upper'))).toEqual(['upper']);
      expect(click(iconCenter('lower'))).toEqual(['lower']);
      render(quotes());
      expect(click(iconCenter('upper'))).toEqual(['upper']);
    } finally {
      dispose();
    }
  });

  it('gives hover and the order menu to the label under the pointer, not a nearer foreign line', () => {
    const { manager, render, dispose } = harness();
    try {
      render(quotes());
      // y=302 is inside the upper label (285-303) but 4 px from the lower order's line.
      expect(manager.getOrderLineIdAtPoint(29, 302)).toBe('upper');
      expect(manager.getOrderLineIdAtPoint(400, 306)).toBe('lower');
    } finally {
      dispose();
    }
  });

  it("keeps a promoted TP/SL line band off another order's label", () => {
    const { groups, render, iconCenter, click, dispose } = harness();
    try {
      const tp: PriceLineLabelBounds = {
        lineId: 'upper-tp',
        price: 320,
        originalY: 320,
        adjustedY: 320,
        width: 60,
        height: 18,
        color: '#12c48b',
        label: { primaryText: '320', textColor: '#ffffff' },
        lineStyle: 'dashed',
        type: 'price',
        draggable: true,
        bracketOf: { lineId: 'upper', bracketType: 'tp' },
      };
      render([...quotes(), tp]);
      // Hover promotion can lift the bracket above every trade label.
      groups().get('upper-tp')!.moveToTop();
      groups().get('upper-tp')!.getLayer()!.draw();
      expect(click(iconCenter('lower'))).toEqual(['lower']);
    } finally {
      dispose();
    }
  });

  // Claude re-check of b4adada5: precedence came from the pointer-biased rect, 20 px
  // above each label, so a point on another order's line opened this order's menu.
  it("gives the line, not a label below it, the strip above that label", () => {
    const { manager, render, dispose } = harness();
    try {
      render([order('other', 296, { lineLength: 10 }), order('lower', 314)]);
      for (const y of [294, 298, 302]) expect(manager.getOrderLineIdAtPoint(40, y)).toBe('other');
    } finally {
      dispose();
    }
  });

  it("keeps a TP/SL line draggable along its length beside another order's label", () => {
    const { groups, render, owner, dispose } = harness();
    try {
      const sl: PriceLineLabelBounds = {
        lineId: 'upper-sl',
        price: 315,
        originalY: 315,
        adjustedY: 315,
        width: 60,
        height: 18,
        color: '#e5484d',
        label: { primaryText: '315', textColor: '#ffffff' },
        lineStyle: 'dashed',
        type: 'price',
        draggable: true,
        bracketOf: { lineId: 'upper', bracketType: 'sl' },
      };
      render([order('upper', 200), order('lower', 300), sl]);
      groups().get('upper-sl')!.moveToTop();
      groups().get('upper-sl')!.getLayer()!.draw();
      expect(owner({ x: 600, y: 315 })).toBe('upper-sl');
      expect(owner({ x: 120, y: 315 })).toBe('upper-sl');
    } finally {
      dispose();
    }
  });

  it("never lets a line's drawn stroke swallow another label's ✕", () => {
    const { render, iconCenter, click, dispose } = harness();
    try {
      // The upper label sits at the right; the lower order's thick line runs under its ✕.
      render([order('upper', 294, { lineLength: 10 }), order('lower', 295, { lineWidth: 3 })]);
      const target = iconCenter('upper');
      expect(target.x).toBeGreaterThan(400);
      expect(click(target)).toEqual(['upper']);
    } finally {
      dispose();
    }
  });

  // TEAL-222: hover and the order menu used the label box with a 20 px pointer bias above it,
  // while a click used the 44 px drag and ✕ targets clipped to the label's slot. Under a
  // label, a press dragged the order that the menu and hover could not find.
  it('gives hover and the order menu to the order a press there would act on', () => {
    const { manager, groups, render, dispose, stage } = harness();
    try {
      render([
        { ...makeLastTradeBound(300), height: 30 },
        order('upper', 294, { draggable: true }),
        order('lower', 306, { draggable: true }),
        order('lone', 420, { draggable: true }),
      ]);
      const mismatches: string[] = [];
      for (let y = 250; y <= 460; y += 1) {
        for (let x = 0; x <= 140; x += 2) {
          const shape = stage.getIntersection({ x, y });
          if (!shape || shape.getAttr('tealchartPassiveCrosshairHit') === true) continue;
          const clickOwner = [...groups()].find(([, group]) => group.isAncestorOf(shape))?.[0];
          if (!clickOwner || clickOwner === 'last-trade') continue;
          const menuOwner = manager.getOrderLineIdAtPoint(x, y);
          if (menuOwner !== clickOwner) mismatches.push(`(${x},${y}) press=${clickOwner} menu=${menuOwner}`);
        }
      }
      expect(mismatches).toEqual([]);
    } finally {
      dispose();
    }
  });

  // Codex re-review of #1592: a floating label draws above the stack with whole targets, but
  // hover and the menu took the stacked slot under it first.
  it('gives hover and the menu to a floating label drawn over a stacked one, as a press', () => {
    const { manager, groups, render, iconCenter, click, dispose, stage } = harness();
    try {
      render([
        order('stacked', 300, { draggable: true }),
        order('neighbour', 304, { draggable: true }),
        order('floating', 312, { draggable: true, floatingLabel: true }),
      ]);
      expect(click(iconCenter('floating'))).toEqual(['floating']);
      const mismatches: string[] = [];
      for (let y = 260; y <= 360; y += 1) {
        for (let x = 0; x <= 140; x += 2) {
          const shape = stage.getIntersection({ x, y });
          if (!shape || shape.getAttr('tealchartPassiveCrosshairHit') === true) continue;
          const pressOwner = [...groups()].find(([, group]) => group.isAncestorOf(shape))?.[0];
          const menuOwner = manager.getOrderLineIdAtPoint(x, y);
          if (pressOwner !== menuOwner) mismatches.push(`(${x},${y}) press=${pressOwner} menu=${menuOwner}`);
        }
      }
      expect(mismatches).toEqual([]);
    } finally {
      dispose();
    }
  });

  // CodeRabbit on #1592 (r4769869237): a tall label's box reaches past the halfway point that
  // the short label under it splits its ✕ at, so the box slot came first and hover and the
  // menu picked the tall order where a press cancelled the short one.
  it('gives a hit target precedence over a taller neighbour box it reaches into', () => {
    const { manager, groups, render, iconCenter, click, dispose, stage } = harness();
    try {
      const tall = order('tall', 300, { draggable: true });
      tall.chartLabel = {
        ...tall.chartLabel!,
        segments: [{ ...tall.chartLabel!.segments[0], text: 'Buy Limit 0.050 @ 59,910', font: '30px sans-serif' }],
      };
      render([tall, order('short', 302, { draggable: true })]);
      const cancel = iconCenter('short');
      expect(cancel.y).toBeCloseTo(329, 0);
      expect(click({ x: cancel.x, y: 316 })).toEqual(['short']);
      expect(manager.getOrderLineIdAtPoint(cancel.x, 316)).toBe('short');
      const mismatches: string[] = [];
      for (let y = 270; y <= 360; y += 1) {
        for (let x = 0; x <= 200; x += 2) {
          const shape = stage.getIntersection({ x, y });
          if (!shape || shape.getAttr('tealchartPassiveCrosshairHit') === true) continue;
          const pressOwner = [...groups()].find(([, group]) => group.isAncestorOf(shape))?.[0];
          const menuOwner = manager.getOrderLineIdAtPoint(x, y);
          if (pressOwner !== menuOwner) mismatches.push(`(${x},${y}) press=${pressOwner} menu=${menuOwner}`);
        }
      }
      expect(mismatches).toEqual([]);
    } finally {
      dispose();
    }
  });

  // Codex delta review of #1592: a target slot stretched to the tall label's box, past its
  // clipped drag handle. With the tall label selected, so drawn on top, that phantom edge won
  // hover and the menu where a press cancelled the short order.
  it("never lets a promoted label's target slot outgrow its clipped hit target", () => {
    const { manager, groups, render, iconCenter, dispose, stage } = harness();
    try {
      const tall = order('tall', 300, { draggable: true });
      tall.chartLabel = {
        ...tall.chartLabel!,
        segments: [{ ...tall.chartLabel!.segments[0], text: 'Buy Limit 0.050 @ 59,910', font: '30px sans-serif' }],
      };
      render([tall, order('short', 302, { draggable: true })]);
      manager.selectLine('tall');
      stage.getLayers()[0].draw();
      const cancel = iconCenter('short');
      expect(groups().get('tall')!.zIndex()).toBeGreaterThan(groups().get('short')!.zIndex());
      // The menu first: a press selects, and so promotes, the order it lands on.
      expect(manager.getOrderLineIdAtPoint(cancel.x, 316)).toBe('short');
      expect(stage.getIntersection({ x: cancel.x, y: 316 })?.getAttr('tealchartCursor')).toBe('pointer');
      expect(groups().get('short')!.isAncestorOf(stage.getIntersection({ x: cancel.x, y: 316 })!)).toBe(true);
      const mismatches: string[] = [];
      for (let y = 270; y <= 360; y += 1) {
        for (let x = 0; x <= 200; x += 2) {
          const shape = stage.getIntersection({ x, y });
          if (!shape || shape.getAttr('tealchartPassiveCrosshairHit') === true) continue;
          const pressOwner = [...groups()].find(([, group]) => group.isAncestorOf(shape))?.[0];
          const menuOwner = manager.getOrderLineIdAtPoint(x, y);
          if (pressOwner !== menuOwner) mismatches.push(`(${x},${y}) press=${pressOwner} menu=${menuOwner}`);
        }
      }
      expect(mismatches).toEqual([]);
    } finally {
      dispose();
    }
  });

  // TEAL-224: a label on the far side of the chart shortened a ✕ it could never compete with.
  it("keeps a control's full reach beside a stacked label that never shares its x", () => {
    const { render, iconCenter, click, dispose } = harness();
    try {
      render([order('left', 294), order('right', 300, { lineLength: 10 })]);
      // Labels that never share an x no longer stack at all (TEAL-272): each sits on its line.
      expect(iconCenter('right').y).toBeCloseTo(300, 0);
      expect(iconCenter('right').x).toBeGreaterThan(400);
      const leftCancel = iconCenter('left');
      expect(leftCancel.y).toBeCloseTo(294, 0);
      expect(click({ x: leftCancel.x, y: 294 + 20 })).toEqual(['left']);
      expect(click({ x: leftCancel.x, y: 294 - 20 })).toEqual(['left']);
    } finally {
      dispose();
    }
  });

  // Codex review of #1592: one reach per label let a short neighbour over the drag handle
  // also shorten the ✕ at the far end, which it never reaches.
  it("keeps a ✕'s full reach when a stacked neighbour only overlaps the label's other end", () => {
    const { manager, render, iconCenter, click, owner, dispose } = harness();
    const bounds = (shortPrice: number) => {
      const long = order('long', 300, { draggable: true });
      long.chartLabel = {
        ...long.chartLabel!,
        segments: [{ ...long.chartLabel!.segments[0], text: 'Buy Limit 0.050 @ 59,910.7 post-only reduce' }],
      };
      // Draggable, so it stacks like any label with controls rather than pinning (TEAL-272).
      const short = order('short', shortPrice, { draggable: true });
      short.chartLabel = {
        ...short.chartLabel!,
        segments: [{ ...short.chartLabel!.segments[0], text: 'B' }],
        buttons: [],
      };
      return [long, short];
    };
    try {
      for (const shortPrice of [304, 305]) {
        render(bounds(shortPrice));
        const cancel = iconCenter('long');
        expect(cancel.y).toBeCloseTo(300, 0);
        expect(cancel.x).toBeGreaterThan(200);
        // The short label stacks under the long one's left end only.
        expect(manager.getOrderLineIdAtPoint(10, 320)).toBe('short');
        // Its own drag handle, not the long label's, takes the strip it is stacked in.
        expect(owner({ x: 10, y: 318 })).toBe('short');
        expect(click({ x: cancel.x, y: 318 })).toEqual(['long']);
        expect(manager.getOrderLineIdAtPoint(cancel.x, 318)).toBe('long');
      }
    } finally {
      dispose();
    }
  });

  // TEAL-224: a label with no 44 px controls reserved their reach anyway, and refused a
  // bracket drag in the strip under it that nothing else could take.
  it("leaves the strip under a label with no controls to a TP/SL line there", () => {
    const { owner, render, dispose } = harness();
    try {
      const plain = { ...makeOrderBound(200), lineId: 'plain', height: 17, lineLength: 100 };
      const sl: PriceLineLabelBounds = {
        lineId: 'upper-sl',
        price: 213,
        originalY: 213,
        adjustedY: 213,
        width: 60,
        height: 18,
        color: '#e5484d',
        label: { primaryText: '213', textColor: '#ffffff' },
        lineStyle: 'dashed',
        type: 'price',
        draggable: true,
        bracketOf: { lineId: 'upper', bracketType: 'sl' },
      };
      render([order('upper', 100), plain, sl]);
      expect(owner({ x: 30, y: 213 })).toBe('upper-sl');
    } finally {
      dispose();
    }
  });
});

describe('PriceLineManager position label beside indicator readouts', () => {
  // Sam's chart (OTA v27): Long 0.966 at 60,372.0 with a Bollinger basis readout at
  // 60,394.8 and last trade at 60,459.3 just above. The host's tag de-overlap pushed
  // the position's tag down; its label must stay on the entry.
  it('keeps the position label and its hits on the entry price', () => {
    stubCanvasContext();
    const stage = new Konva.Stage({ container: createContainer(), width: 800, height: 600 });
    const layer = new Konva.Layer();
    stage.add(layer);
    // One pixel per 3 USD around the entry, as on a phone-sized pane.
    const priceToY = (price: number) => 300 + (60372 - price) / 3;
    const manager = new PriceLineManager({
      layer,
      width: 800,
      height: 600,
      margins: { top: 0, right: 80, bottom: 0, left: 0 },
      priceToY,
      yToPrice: (y) => 60372 - (y - 300) * 3,
    });
    const lastTrade = { ...makeLastTradeBound(60459.3), originalY: priceToY(60459.3), adjustedY: priceToY(60459.3), height: 30 };
    const readout: PriceLineLabelBounds = {
      ...makeLastTradeBound(60394.8),
      lineId: 'bb-basis',
      originalY: priceToY(60394.8),
      adjustedY: priceToY(60459.3) + 15 + 9,
      fixed: false,
      priority: 0,
    };
    const position = {
      ...makePositionBound(60372),
      originalY: priceToY(60372),
      adjustedY: readout.adjustedY + 18,
    };
    try {
      manager.update([lastTrade, readout, position]);
      const group = (manager as unknown as PriceLineManagerProbe).cachedLineGroups.get('position-1')!;
      const labelGroup = group.getAttr('contentRefs').chartLabelGroup as Konva.Group;
      const box = labelGroup.getClientRect();
      expect(box.y + box.height / 2).toBeCloseTo(priceToY(60372), 0);
      expect(manager.updateHoverAt(box.x + 4, priceToY(60372))).toBe('passive');
      expect(manager.updateHoverAt(box.x + 4, position.adjustedY + 6)).toBeNull();
    } finally {
      manager.dispose();
      stage.destroy();
    }
  });
});

// TEAL-223: a stack taller than the main pane ran off its top, where those orders had no
// reachable ✕. The resolver can't fit 20 px slots, so the stack squeezes into the pane.
describe('PriceLineManager trade label stack taller than the main pane', () => {
  const cancel = {
    type: 'cancel',
    icon: '×',
    backgroundColor: '#000',
    iconColor: '#fff',
    borderColor: '#000',
  } as never;

  const orders = (count: number): PriceLineLabelBounds[] =>
    Array.from({ length: count }, (_, index) => {
      const bound = { ...makeOrderBound(140 + index), lineId: `order-${index}`, height: 17, lineLength: 100 };
      bound.chartLabel = { ...bound.chartLabel!, buttons: [cancel] };
      return bound;
    });

  function harness() {
    installRasterCanvas();
    const stage = new Konva.Stage({ container: createContainer(), width: 800, height: 600 });
    const layer = new Konva.Layer();
    stage.add(layer);
    const onOrderCancel = vi.fn();
    const manager = new PriceLineManager({
      layer,
      width: 800,
      height: 600,
      margins: { top: 0, right: 80, bottom: 0, left: 0 },
      priceToY: (price) => price,
      yToPrice: (y) => y,
      getMainPaneBand: () => ({ top: 0, bottom: 300 }),
      onOrderCancel,
    });
    const groups = () => (manager as unknown as PriceLineManagerProbe).cachedLineGroups;
    return {
      manager,
      stage,
      groups,
      render: (bounds: PriceLineLabelBounds[]) => {
        manager.update(bounds);
        layer.draw();
      },
      iconCenter: (lineId: string) => {
        const icon = (groups().get(lineId)!.getAttr('contentRefs') as CachedLineContentRefsProbe).buttonIcons![0]![0];
        const box = icon.getClientRect();
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      },
      click: (point: { x: number; y: number }) => {
        onOrderCancel.mockClear();
        stage.getIntersection(point)?.fire('mousedown', { evt: new MouseEvent('mousedown', { button: 0 }) }, true);
        return onOrderCancel.mock.calls.map(([lineId]) => lineId);
      },
      dispose: () => {
        manager.dispose();
        stage.destroy();
      },
    };
  }

  it('keeps every label in the pane, in price order, with its own ✕ reachable', () => {
    const { render, iconCenter, click, dispose } = harness();
    try {
      const bounds = orders(20);
      render(bounds);
      const centres = bounds.map((bound) => iconCenter(bound.lineId).y);
      for (const centre of centres) {
        expect(centre).toBeGreaterThanOrEqual(9);
        expect(centre).toBeLessThanOrEqual(291);
      }
      for (let index = 1; index < centres.length; index += 1) {
        expect(centres[index]).toBeGreaterThan(centres[index - 1]);
      }
      for (const bound of bounds) expect(click(iconCenter(bound.lineId))).toEqual([bound.lineId]);
    } finally {
      dispose();
    }
  });

  // Codex review of #1593: squeezed bodies overlap, and an unclipped ✕ background or an
  // overlapping slot gave the press to one order and the menu to another.
  it.each([
    ['upper drawn on top', 1],
    ['lower drawn on top', -1],
  ])('gives each squeezed strip to one order, for the press and the menu alike (%s)', (_, priorityStep) => {
    const { manager, stage, groups, render, iconCenter, click, dispose } = harness();
    try {
      const bounds = orders(20).map((bound, index) => ({
        ...bound,
        draggable: true,
        priority: 50 + (priorityStep > 0 ? -index : index),
      }));
      render(bounds);
      const mismatches: string[] = [];
      for (let y = 0; y <= 300; y += 1) {
        for (let x = 0; x <= 140; x += 2) {
          const shape = stage.getIntersection({ x, y });
          if (!shape || shape.getAttr('tealchartPassiveCrosshairHit') === true) continue;
          const pressOwner = [...groups()].find(([, group]) => group.isAncestorOf(shape))?.[0];
          const menuOwner = manager.getOrderLineIdAtPoint(x, y);
          if (pressOwner !== menuOwner) mismatches.push(`(${x},${y}) press=${pressOwner} menu=${menuOwner}`);
        }
      }
      expect(mismatches).toEqual([]);
      // Every ✕ keeps a strip of its own around its centre.
      for (const bound of bounds) {
        const cancel = iconCenter(bound.lineId);
        for (const dy of [-6, 6]) expect(click({ x: cancel.x, y: cancel.y + dy })).toEqual([bound.lineId]);
      }
    } finally {
      dispose();
    }
  });

  it('keeps the usual 20 px spacing while the stack fits', () => {
    const { render, iconCenter, dispose } = harness();
    try {
      const bounds = orders(14);
      render(bounds);
      const centres = bounds.map((bound) => iconCenter(bound.lineId).y);
      for (let index = 1; index < centres.length; index += 1) {
        expect(centres[index] - centres[index - 1]).toBeCloseTo(20, 5);
      }
    } finally {
      dispose();
    }
  });
});

// TEAL-272: a label must stay attached to its own line. Sam's phone showed "Long Liq." drawn
// well under its liquidation line: the "SL [R]" order a few ticks above anchored the stack and
// pushed the liquidation label, which has nothing to press, down to a price it does not represent.
describe('PriceLineManager labels stay attached to their lines (TEAL-272)', () => {
  const cancel = {
    type: 'cancel',
    icon: '×',
    backgroundColor: '#000',
    iconColor: '#fff',
    borderColor: '#000',
  } as never;

  const order = (lineId: string, price: number, extra: Partial<PriceLineLabelBounds> = {}): PriceLineLabelBounds => {
    const bound = { ...makeOrderBound(price), lineId, height: 17, lineLength: 100, ...extra };
    bound.chartLabel = { ...bound.chartLabel!, buttons: [cancel] };
    return bound;
  };

  const mainPane = {
    id: 'main',
    type: 'main' as const,
    heightRatio: 1,
    yMin: 0,
    yMax: 600,
    fixedRange: false,
    top: 0,
    bottom: 600,
    height: 600,
  };

  function harness(band?: { top: number; bottom: number }) {
    installRasterCanvas();
    const stage = new Konva.Stage({ container: createContainer(), width: 800, height: 600 });
    const layer = new Konva.Layer();
    stage.add(layer);
    const onOrderCancel = vi.fn();
    const manager = new PriceLineManager({
      layer,
      width: 800,
      height: 600,
      margins: { top: 0, right: 80, bottom: 0, left: 0 },
      priceToY: (price) => price,
      yToPrice: (y) => y,
      ...(band ? { getMainPaneBand: () => band } : {}),
      onOrderCancel,
    });
    const groups = () => (manager as unknown as PriceLineManagerProbe).cachedLineGroups;
    const bodyRect = (lineId: string, fill = '#2196F3') => {
      const labelGroup = groups().get(lineId)!.getAttr('contentRefs').chartLabelGroup as Konva.Group;
      const rect = labelGroup.findOne(
        (node: Konva.Node) => node instanceof Konva.Rect && node.getAttr('fill') === fill,
      ) as Konva.Rect;
      const box = rect.getClientRect();
      return {
        left: box.x,
        right: box.x + box.width,
        top: box.y,
        bottom: box.y + box.height,
        centre: box.y + box.height / 2,
      };
    };
    const leader = (lineId: string, name: string) =>
      groups()
        .get(lineId)!
        .findOne((node: Konva.Node) => node.name() === name) as Konva.Line | undefined;
    return {
      manager,
      groups,
      bodyRect,
      leader,
      render: (bounds: PriceLineLabelBounds[]) => {
        manager.update(bounds);
        layer.draw();
      },
      iconCenter: (lineId: string) => {
        const icon = (groups().get(lineId)!.getAttr('contentRefs') as CachedLineContentRefsProbe).buttonIcons![0]![0];
        const box = icon.getClientRect();
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      },
      click: (point: { x: number; y: number }) => {
        onOrderCancel.mockClear();
        stage.getIntersection(point)?.fire('mousedown', { evt: new MouseEvent('mousedown', { button: 0 }) }, true);
        return onOrderCancel.mock.calls.map(([lineId]) => lineId);
      },
      dispose: () => {
        manager.dispose();
        stage.destroy();
      },
    };
  }

  /** The two lines from Sam's screenshot, as both hosts create them through the TradingView adapter. */
  async function liquidationUnderStop(liqPrice: number, stopPrice: number) {
    const api = new TealchartApi('BTCUSDT', '60');
    const stop = await api.createOrderLine();
    stop
      .setPrice(stopPrice)
      .setText('SL [R]')
      .setQuantity('0.010')
      .setBodyBackgroundColor('#5b1a1a')
      .setEditable(true)
      .setCancellable(true);
    stop.onMove(vi.fn());
    stop.onCancel(vi.fn());
    const liquidation = await api.createOrderLine();
    liquidation
      .setPrice(liqPrice)
      .setLineColor('#fa8929')
      .setLineStyle(5)
      .setText('Long Liq.')
      .setQuantity('')
      .setBodyBackgroundColor('#ff850c');
    const [stopId, liqId] = getTealchartApiLineRenderSnapshot(api).orderLines.map((line) => line.id);
    const bounds = computeProjectedPriceLineLabelBounds(
      getTealchartApiLineRenderSnapshot(api).orderLines.map((line) => orderLineToPriceLine(line, String, '#00ff00')),
      { panes: [mainPane], priceToY: (price) => price },
      { font: () => '11px Arial', width: () => 84, height: () => 18 },
    );
    return { api, bounds, stopId, liqId };
  }

  it('keeps a liquidation label on its line, and stacks the close stop order around it', async () => {
    const { render, bodyRect, iconCenter, click, dispose } = harness();
    const { api, bounds, stopId, liqId } = await liquidationUnderStop(304, 300);
    try {
      render(bounds);
      expect(bodyRect(liqId, '#ff850c').centre).toBeCloseTo(304, 0);
      expect(bodyRect(stopId, '#5b1a1a').bottom).toBeLessThanOrEqual(bodyRect(liqId, '#ff850c').top);
      expect(click(iconCenter(stopId))).toEqual([stopId]);
    } finally {
      api.dispose();
      dispose();
    }
  });

  // Sam's second screenshot: a short position's label drawn ~40 px off its line, under the
  // "L [P]" order label just above it. A position label holds its line; orders stack around it.
  it('keeps a position label on its line, and stacks the close order label around it', async () => {
    installRasterCanvas();
    const stage = new Konva.Stage({ container: createContainer(), width: 800, height: 600 });
    const layer = new Konva.Layer();
    stage.add(layer);
    const onOrderCancel = vi.fn();
    const onPositionClose = vi.fn();
    const manager = new PriceLineManager({
      layer,
      width: 800,
      height: 600,
      margins: { top: 0, right: 80, bottom: 0, left: 0 },
      priceToY: (price) => price,
      yToPrice: (y) => y,
      onOrderCancel,
      onPositionClose,
    });
    const api = new TealchartApi('BTCUSDT', '60');
    try {
      const order = await api.createOrderLine();
      order
        .setPrice(300)
        .setText('L [P]')
        .setQuantity('0.236')
        .setBodyBackgroundColor('#12345a')
        .setEditable(true)
        .setCancellable(true);
      order.onMove(vi.fn());
      order.onCancel(vi.fn());
      const position = await api.createPositionLine();
      position.setPrice(304).setText('Short').setQuantity('3.068').setPnl('-166.40').setBodyBackgroundColor('#3a1010');
      position.onClose(vi.fn());
      const snapshot = getTealchartApiLineRenderSnapshot(api);
      const bounds = computeProjectedPriceLineLabelBounds(
        [
          ...snapshot.orderLines.map((line) => orderLineToPriceLine(line, String, '#00ff00')),
          ...snapshot.positionLines.map((line) => positionLineToPriceLine(line, String, '#00ff00', '#ff0000')),
        ],
        { panes: [mainPane], priceToY: (price) => price },
        { font: () => '11px Arial', width: () => 84, height: () => 18 },
      );
      manager.update(bounds);
      layer.draw();
      const orderId = snapshot.orderLines[0].id;
      const positionId = snapshot.positionLines[0].id;
      const groups = (manager as unknown as PriceLineManagerProbe).cachedLineGroups;
      const body = (lineId: string, fill: string) => {
        const labelGroup = groups.get(lineId)!.getAttr('contentRefs').chartLabelGroup as Konva.Group;
        const rect = labelGroup.findOne(
          (node: Konva.Node) => node instanceof Konva.Rect && node.getAttr('fill') === fill,
        ) as Konva.Rect;
        const box = rect.getClientRect();
        return { top: box.y, bottom: box.y + box.height, centre: box.y + box.height / 2 };
      };
      expect(body(positionId, '#3a1010').centre).toBeCloseTo(304, 0);
      expect(body(orderId, '#12345a').bottom).toBeLessThanOrEqual(body(positionId, '#3a1010').top);
      const leader = groups.get(orderId)!.findOne((node: Konva.Node) => node.name() === 'trade-label-leader');
      expect(leader?.visible()).toBe(true);
      // Both labels keep their own controls where they are drawn.
      const press = (lineId: string) => {
        const icon = (groups.get(lineId)!.getAttr('contentRefs') as CachedLineContentRefsProbe).buttonIcons!.find(
          (icons) => icons?.length,
        )![0];
        const box = icon.getClientRect();
        stage
          .getIntersection({ x: box.x + box.width / 2, y: box.y + box.height / 2 })
          ?.fire('mousedown', { evt: new MouseEvent('mousedown', { button: 0 }) }, true);
      };
      press(orderId);
      expect(onOrderCancel.mock.calls.map(([lineId]) => lineId)).toEqual([orderId]);
      press(positionId);
      expect(onPositionClose.mock.calls.map(([lineId]) => lineId)).toEqual([positionId]);
    } finally {
      api.dispose();
      manager.dispose();
      stage.destroy();
    }
  });

  // Review of #1600 at 629fc9a4: an order priced between two held labels (liquidation above,
  // position below) with no room for its own label must never be left overlapping either.
  it('never leaves an order label overlapping held labels around it, and each press acts on its own label', async () => {
    installRasterCanvas();
    const stage = new Konva.Stage({ container: createContainer(), width: 800, height: 600 });
    const layer = new Konva.Layer();
    stage.add(layer);
    const onOrderCancel = vi.fn();
    const onPositionClose = vi.fn();
    const manager = new PriceLineManager({
      layer,
      width: 800,
      height: 600,
      margins: { top: 0, right: 80, bottom: 0, left: 0 },
      priceToY: (price) => price,
      yToPrice: (y) => y,
      onOrderCancel,
      onPositionClose,
    });
    const api = new TealchartApi('BTCUSDT', '60');
    try {
      const liquidation = await api.createOrderLine();
      liquidation.setPrice(200).setText('Long Liq.').setQuantity('').setBodyBackgroundColor('#ff850c');
      const order = await api.createOrderLine();
      order
        .setPrice(212.7)
        .setText('L [P]')
        .setQuantity('0.236')
        .setBodyBackgroundColor('#12345a')
        .setEditable(true)
        .setCancellable(true);
      order.onMove(vi.fn());
      order.onCancel(vi.fn());
      const position = await api.createPositionLine();
      position.setPrice(225.5).setText('Long').setQuantity('3.068').setBodyBackgroundColor('#103a10');
      position.onClose(vi.fn());
      const snapshot = getTealchartApiLineRenderSnapshot(api);
      manager.update(
        computeProjectedPriceLineLabelBounds(
          [
            ...snapshot.orderLines.map((line) => orderLineToPriceLine(line, String, '#00ff00')),
            ...snapshot.positionLines.map((line) => positionLineToPriceLine(line, String, '#00ff00', '#ff0000')),
          ],
          { panes: [mainPane], priceToY: (price) => price },
          { font: () => '11px Arial', width: () => 84, height: () => 18 },
        ),
      );
      layer.draw();
      const [liqId, orderId] = snapshot.orderLines.map((line) => line.id);
      const positionId = snapshot.positionLines[0].id;
      const groups = (manager as unknown as PriceLineManagerProbe).cachedLineGroups;
      const body = (lineId: string, fill: string) => {
        const labelGroup = groups.get(lineId)!.getAttr('contentRefs').chartLabelGroup as Konva.Group;
        const rect = labelGroup.findOne(
          (node: Konva.Node) => node instanceof Konva.Rect && node.getAttr('fill') === fill,
        ) as Konva.Rect;
        const box = rect.getClientRect();
        return { top: box.y, bottom: box.y + box.height };
      };
      const boxes = [body(liqId, '#ff850c'), body(orderId, '#12345a'), body(positionId, '#103a10')].sort(
        (a, b) => a.top - b.top,
      );
      for (let index = 1; index < boxes.length; index += 1) {
        expect(boxes[index].top).toBeGreaterThanOrEqual(boxes[index - 1].bottom - 1);
      }
      const press = (lineId: string) => {
        const icon = (groups.get(lineId)!.getAttr('contentRefs') as CachedLineContentRefsProbe).buttonIcons!.find(
          (icons) => icons?.length,
        )![0];
        const box = icon.getClientRect();
        stage
          .getIntersection({ x: box.x + box.width / 2, y: box.y + box.height / 2 })
          ?.fire('mousedown', { evt: new MouseEvent('mousedown', { button: 0 }) }, true);
      };
      press(positionId);
      expect(onPositionClose.mock.calls.map(([lineId]) => lineId)).toEqual([positionId]);
      expect(onOrderCancel).not.toHaveBeenCalled();
      press(orderId);
      expect(onOrderCancel.mock.calls.map(([lineId]) => lineId)).toEqual([orderId]);
    } finally {
      api.dispose();
      manager.dispose();
      stage.destroy();
    }
  });

  it("keeps a liquidation line's axis tag at its price beside the stop order's tag", async () => {
    const { api, bounds, stopId, liqId } = await liquidationUnderStop(304, 300);
    try {
      const liq = bounds.find((bound) => bound.lineId === liqId)!;
      const stop = bounds.find((bound) => bound.lineId === stopId)!;
      expect(liq.adjustedY).toBe(liq.originalY);
      expect(Math.abs(stop.adjustedY - liq.adjustedY)).toBeGreaterThanOrEqual(18);
    } finally {
      api.dispose();
    }
  });

  it('keeps two labels that never share an x on their own lines', () => {
    const { render, iconCenter, dispose } = harness();
    try {
      render([order('left', 294), order('right', 300, { lineLength: 10 })]);
      expect(iconCenter('right').x).toBeGreaterThan(400);
      expect(iconCenter('left').y).toBeCloseTo(294, 0);
      expect(iconCenter('right').y).toBeCloseTo(300, 0);
    } finally {
      dispose();
    }
  });

  it('joins a label the stack moved off its line back to that line with a leader', () => {
    const { render, bodyRect, leader, dispose } = harness();
    try {
      render([order('sell', 100), order('buy', 104)]);
      const moved = bodyRect('buy');
      expect(moved.centre).toBeCloseTo(120, 0);
      const line = leader('buy', 'trade-label-leader');
      expect(line?.visible()).toBe(true);
      const points = line!.points();
      const ys = points.filter((_, index) => index % 2 === 1);
      // From the line at its price to the label's own edge.
      expect(ys[0]).toBeCloseTo(104, 5);
      expect(ys[ys.length - 1]).toBeCloseTo(moved.centre, 0);
      // A label at the chart's left edge has no line on its left, so the leader comes from the
      // line on its right and enters the label's right end, past its body and ✕.
      expect(points[points.length - 2]).toBeGreaterThan(moved.right);
      expect(points[0]).toBeGreaterThan(points[points.length - 2]);
      expect(points[0] - points[points.length - 2]).toBeLessThanOrEqual(8);
      // The anchor sits on its line and needs none.
      expect(leader('sell', 'trade-label-leader')?.visible() ?? false).toBe(false);

      // Apart again, on the cached fast path: no leader left behind.
      render([order('sell', 100), order('buy', 150)]);
      expect(bodyRect('buy').centre).toBeCloseTo(150, 0);
      expect(leader('buy', 'trade-label-leader')?.visible() ?? false).toBe(false);
    } finally {
      dispose();
    }
  });

  it("joins an order's moved axis tag back to its line with a leader", () => {
    const { render, leader, dispose } = harness();
    try {
      const upper = order('upper', 100);
      const lower = { ...order('lower', 104), adjustedY: 120, height: 18 };
      render([{ ...upper, height: 18 }, lower]);
      const line = leader('lower', 'axis-tag-leader');
      expect(line?.visible()).toBe(true);
      const ys = line!.points().filter((_, index) => index % 2 === 1);
      expect(ys[0]).toBeCloseTo(104, 5);
      expect(ys[ys.length - 1]).toBeCloseTo(120, 0);
      expect(leader('upper', 'axis-tag-leader')?.visible() ?? false).toBe(false);
    } finally {
      dispose();
    }
  });

  // TEAL-223 still holds: when the stack cannot fit the pane, every ✕ stays in it and reachable,
  // and the liquidation label, if it has to give way, is still joined to its line.
  it('keeps every ✕ reachable in a stack taller than the pane, with a liquidation label inside it', () => {
    const { render, bodyRect, leader, iconCenter, click, dispose } = harness({ top: 0, bottom: 300 });
    try {
      const orders = Array.from({ length: 20 }, (_, index) => order(`order-${index}`, 140 + index));
      const liquidation = {
        ...makeOrderBound(150),
        lineId: 'liq',
        height: 17,
        lineLength: 100,
        color: '#fa8929',
      };
      render([...orders, liquidation]);
      for (const bound of orders) {
        const centre = iconCenter(bound.lineId);
        expect(centre.y).toBeGreaterThanOrEqual(9);
        expect(centre.y).toBeLessThanOrEqual(291);
        expect(click(centre)).toEqual([bound.lineId]);
      }
      const liq = bodyRect('liq');
      const attached = Math.abs(liq.centre - 150) <= 1 || leader('liq', 'trade-label-leader')?.visible() === true;
      expect(attached).toBe(true);
    } finally {
      dispose();
    }
  });
});
