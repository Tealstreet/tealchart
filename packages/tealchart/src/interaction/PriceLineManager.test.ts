// @vitest-environment jsdom

import type { PriceLineLabelBounds } from '../types';

import Konva from 'konva';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { computeProjectedPriceLineLabelBounds } from '../rendering/priceLineLayout';
import { getTealchartApiLineRenderSnapshot, TealchartApi } from '../TealchartApi';
import { installRasterCanvas } from '../test/rasterCanvas';
import { orderLineToPriceLine } from '../utils/tradingPriceLines';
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

function paintedLabelOwner(groups: Map<string, Konva.Group>, x: number, y: number): string | null {
  let top: { id: string; z: number } | null = null;
  for (const [id, group] of groups) {
    const refs = group.getAttr('contentRefs') as { segmentRects?: Konva.Rect[]; buttonRects?: Konva.Rect[] };
    const painted = [...(refs.segmentRects ?? []), ...(refs.buttonRects ?? [])].some((rect) => {
      const box = rect.getClientRect({ skipStroke: true });
      return x >= box.x && x < box.x + box.width && y >= box.y && y < box.y + box.height;
    });
    if (painted && (!top || group.zIndex() > top.z)) top = { id, z: group.zIndex() };
  }
  return top?.id ?? null;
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
    rotate: () => {},
    drawImage: () => {},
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

    expect(onSLMovePreview).toHaveBeenCalledWith(
      'position-1',
      160,
      100,
      expect.any(Number),
      expect.any(Number),
      undefined,
    );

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
    handle!.fire('dragend', { evt: new MouseEvent('mouseup') });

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

  // CodeRabbit on #1646: Konva starts the band's drag 3 px in, so a drag measured from there could
  // fall short of the commit distance it travelled from the press.
  it('measures a TP line drag from the press, not from where Konva started it', () => {
    stubCanvasContext();
    const stage = new Konva.Stage({ container: createContainer(), width: 800, height: 600 });
    const layer = new Konva.Layer();
    const onTPDragEnd = vi.fn();
    stage.add(layer);
    const manager = new PriceLineManager({
      layer,
      width: 800,
      height: 600,
      margins: { top: 0, right: 80, bottom: 0, left: 0 },
      priceToY: (price) => price,
      yToPrice: (y) => y,
      onTPDragEnd,
    });
    manager.update([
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
    ]);
    const handle = (manager as unknown as PriceLineManagerProbe).cachedLineGroups
      .get('order-1-tp')!
      .findOne((node: Konva.Node) => node instanceof Konva.Rect && node.draggable() && node.height() === 12) as Konva.Rect;
    const pointer = vi.spyOn(stage, 'getPointerPosition');
    // Pressed at 200; one move to 240 crosses the drag distance, and the release stays there.
    pointer.mockReturnValue({ x: 300, y: 200 });
    // Konva's own press handler arms the drag; the test fires the drag events itself.
    vi.spyOn(Konva.Node.prototype, 'startDrag').mockImplementation(() => undefined);
    handle.fire('mousedown', { evt: new MouseEvent('mousedown', { button: 0 }) });
    pointer.mockReturnValue({ x: 300, y: 240 });
    handle.fire('dragstart');
    handle.fire('dragmove');
    handle.fire('dragend', { evt: new MouseEvent('mouseup') });

    expect(onTPDragEnd).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ lineId: 'order-1' }), 240, undefined);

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
        staleHandle.fire('dragend', { evt: new MouseEvent('mouseup') });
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

  it.each([
    ['commits at any height for a host that names no price scale', undefined, 1],
    ['cancels off the price scale the host names', () => ({ top: 90, bottom: 110 }), 0],
  ])('%s', (_name, getPriceScaleBounds, moves) => {
    const onOrderMove = vi.fn();
    withManager(
      (manager) => {
        manager.update([draggableOrderBound(undefined)]);
        const handle = dragHandle(manager);
        handle.fire('dragstart');
        handle.y(handle.y() - 160);
        handle.fire('dragmove');
        handle.fire('dragend', { evt: new MouseEvent('mouseup') });
        expect(onOrderMove).toHaveBeenCalledTimes(moves);
      },
      { onOrderMove, getPriceScaleBounds },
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
        handle.fire('dragend', { evt: new MouseEvent('mouseup') });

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
        handle.fire('dragend', { evt: new MouseEvent('mouseup') });
        expect(onOrderMove).toHaveBeenLastCalledWith('order-1', 100 + 20 / scale);
      },
      { priceToY: (price) => price * factor, yToPrice: (y) => y / factor, onOrderMove, onOrderMoving },
    );
  });

  it('keeps a held order at its drawn price when the host updates its lines on a moved axis', () => {
    let factor = 1;
    const onOrderMove = vi.fn();
    withManager(
      (manager) => {
        manager.update([draggableOrderBound(undefined)]);
        const handle = dragHandle(manager);
        handle.fire('dragstart');
        handle.y(handle.y() + 20);
        handle.fire('dragmove');
        factor = 2;
        manager.update([{ ...draggableOrderBound(undefined), originalY: 200, adjustedY: 200 }]);
        expect(manager.getRenderedPriceAxisLabelBounds()[0].originalY).toBe(240);
        handle.fire('dragend', { evt: new MouseEvent('mouseup') });
        expect(onOrderMove).toHaveBeenCalledExactlyOnceWith('order-1', 120);
      },
      { priceToY: (price) => price * factor, yToPrice: (y) => y / factor, onOrderMove },
    );
  });

  it('keeps the last-price tag on a price axis that widens under a held order, and hides it when it yields', () => {
    withManager((manager) => {
      manager.update([draggableOrderBound(undefined), makeLastTradeBound(300)]);
      const handle = dragHandle(manager);
      handle.fire('dragstart');
      const { priceAxisRect: tag, priceAxisPrimaryText: text } = (manager as unknown as PriceLineManagerProbe)
        .cachedLineGroups.get('last-trade')!
        .getAttr('contentRefs') as { priceAxisRect: Konva.Rect; priceAxisPrimaryText: Konva.Text };
      expect(tag.x()).toBe(720);
      const inset = text.x() - tag.x();

      const margins = { top: 0, right: 100, bottom: 0, left: 0 };
      const wider = { ...makeLastTradeBound(310), width: 100 };
      manager.setDimensions(800, 600, margins);
      manager.update([draggableOrderBound(undefined), wider]);
      expect([tag.x(), tag.width(), text.x()]).toEqual([700, 100, 700 + inset]);

      manager.update([draggableOrderBound(undefined), { ...wider, axisTagHidden: true }]);
      expect([tag.visible(), text.visible()]).toEqual([false, false]);
      manager.update([draggableOrderBound(undefined), wider]);
      expect([tag.visible(), text.visible()]).toEqual([true, true]);
      expect(manager.isDragging()).toBe(true);
      handle.fire('dragend', { evt: new MouseEvent('mouseup') });
    });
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
        handle.fire('dragend', { evt: new MouseEvent('mouseup') });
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

        handle.fire('dragend', { evt: new MouseEvent('mouseup') });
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
        handle.fire('dragend', { evt: new MouseEvent('mouseup') });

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

    buttons[0].fire('dragend', { evt: new MouseEvent('mouseup') });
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
      dragRect.fire('dragend', { evt: new MouseEvent('mouseup') });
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
      dragRect.fire('dragend', { evt: new MouseEvent('mouseup') });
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

  it('finds the label and axis tag but leaves the bare line to the chart (TEAL-318)', () => {
    withStage((manager) => {
      manager.update([{ ...makeOrderBound(100), lineLength: 100 }]);
      expect(manager.getOrderLineIdAtPoint(60, 100)).toBe('order-1');
      expect(manager.getOrderLineIdAtPoint(730, 100)).toBe('order-1');
      expect(manager.getOrderLineIdAtPoint(300, 100)).toBeNull();
      expect(manager.getOrderLineIdAtPoint(300, 300)).toBeNull();
    });
  });

  it('finds the painted position for trading menus while preserving order-only hit queries', () => {
    withStage((manager) => {
      manager.update([
        { ...makeOrderBound(100), lineLength: 100 },
        { ...makePositionBound(104), lineLength: 100 },
      ]);
      expect(manager.getTradingLineIdAtPoint(20, 104)).toBe('position-1');
      expect(manager.getOrderLineIdAtPoint(20, 104)).toBeNull();
      expect(manager.getTradingLineIdAtPoint(730, 104)).toBe('position-1');
      expect(manager.getTradingLineIdAtPoint(300, 104)).toBeNull();
    });
  });

  it('answers with nothing where a position owns the point, as hover would', () => {
    withStage((manager) => {
      manager.update([{ ...makeOrderBound(100), lineLength: 100 }, { ...makePositionBound(104), lineLength: 100 }]);
      expect(manager.updateHoverAt(20, 104)).toBe('passive');
      expect(manager.getOrderLineIdAtPoint(20, 104)).toBeNull();
      expect(manager.getOrderLineIdAtPoint(60, 92)).toBe('order-1');
    });
  });

  // Every guarded surface: the cancel and reverse/close buttons take the press on mousedown,
  // and the order body and TP/SL chips call startDrag directly, which bypasses
  // Konva's own left-button-only drag default. The bracket band keeps that default.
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
        // A press claims nothing: Konva starts the band's drag once the pointer moves (TEAL-667).
        drags: false,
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
      fire('mouseup', new MouseEvent('mouseup', { button: 2 }));
      fire('mousedown', new MouseEvent('mousedown', { button: 1 }));
      fire('mouseup', new MouseEvent('mouseup', { button: 1 }));
      expect(startDrag).not.toHaveBeenCalled();
      for (const action of Object.values(actions)) expect(action).not.toHaveBeenCalled();
      dispose();
    });

    it.each(Object.entries(surfaces))('%s: a primary press and a touch still act', (_name, surface) => {
      for (const [press, release] of [
        [new MouseEvent('mousedown', { button: 0 }), new MouseEvent('mouseup', { button: 0 })],
        [new Event('touchstart'), new Event('touchend')],
      ]) {
        const { actions, dispose, rects, startDrag } = setup(surface);
        for (const rect of rects) {
          rect.fire(press.type, { evt: press });
          rect.fire(release.type, { evt: release });
        }
        if (surface.drags) expect(startDrag, press.type).toHaveBeenCalled();
        for (const action of surface.acts) {
          expect(actions[action as keyof typeof actions], `${press.type} ${action}`).toHaveBeenCalled();
        }
        dispose();
      }
    });
  });
});

describe('PriceLineManager cancel button press', () => {
  const button = (icon: string) =>
    ({ type: 'cancel', icon, backgroundColor: '#000', iconColor: '#fff', borderColor: '#000' }) as never;
  const order = (icon = '×', actionState?: PriceLineLabelBounds['actionState']): PriceLineLabelBounds => {
    const bound = makeOrderBound(100);
    return { ...bound, actionState, chartLabel: { ...bound.chartLabel!, buttons: [button(icon)] } };
  };

  /** A manager with no chart around it, as a host that draws its own candles mounts it. */
  function withButton(
    run: (context: {
      manager: PriceLineManager;
      onOrderCancel: ReturnType<typeof vi.fn>;
      send: (type: string, touches?: number) => void;
    }) => void,
  ): void {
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
    manager.update([order()]);
    const group = (manager as unknown as PriceLineManagerProbe).cachedLineGroups.get('order-1')!;
    const rects = group.find((node: Konva.Node) => node instanceof Konva.Rect && node.listening()) as Konva.Rect[];
    // The window hears each event first, as it does in capture, then the button.
    const send = (type: string, touches?: number) => {
      const evt = touches === undefined ? new MouseEvent(type, { button: 0 }) : new Event(type);
      if (touches !== undefined) Object.defineProperty(evt, 'touches', { value: Array.from({ length: touches }) });
      window.dispatchEvent(evt);
      rects.forEach((rect) => rect.fire(type, { evt }));
    };
    run({ manager, onOrderCancel, send });
    manager.dispose();
    stage.destroy();
  }

  it('cancels once when one finger presses and lifts', () => {
    withButton(({ onOrderCancel, send }) => {
      send('touchstart', 1);
      send('touchend', 0);
      expect(onOrderCancel).toHaveBeenCalledTimes(1);
    });
  });

  it('cancels nothing once a second finger lands on the same button', () => {
    withButton(({ onOrderCancel, send }) => {
      send('touchstart', 1);
      send('touchstart', 2);
      send('touchend', 1);
      send('touchend', 0);
      expect(onOrderCancel).not.toHaveBeenCalled();
    });
  });

  it.each([
    ['mouse, then a finger', 'mousedown', undefined, 'touchstart', 1, 'mouseup', undefined, 'touchend', 0],
    ['finger, then a mouse', 'touchstart', 1, 'mousedown', undefined, 'touchend', 0, 'mouseup', undefined],
  ] as const)('cancels nothing for a %s on the same button', (_name, ...events) => {
    vi.useFakeTimers();
    withButton(({ onOrderCancel, send }) => {
      for (let i = 0; i < events.length; i += 2) {
        send(events[i] as string, events[i + 1] as number | undefined);
        // A browser sends each event in its own task, and a release ends the press after its own.
        vi.advanceTimersByTime(1);
      }
      expect(onOrderCancel).not.toHaveBeenCalled();
    });
    vi.useRealTimers();
  });

  it.each([
    ['went pending', order('×', { isPending: true } as PriceLineLabelBounds['actionState'])],
    ['now offers another action there', order('✓')],
  ])('cancels nothing when the line %s during the press', (_name, next) => {
    withButton(({ manager, onOrderCancel, send }) => {
      send('mousedown');
      manager.update([next]);
      send('mouseup');
      expect(onOrderCancel).not.toHaveBeenCalled();
    });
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
          if (menuOwner !== paintedLabelOwner(groups(), x, y)) found.push(`(${x},${y}) press=${pressOwner} menu=${menuOwner}`);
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
      handle.fire('dragend', { evt: new MouseEvent('mouseup') });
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
        return { end: () => target.fire('dragend', { evt: new MouseEvent('mouseup') }) };
      },
      dispose: () => {
        manager.dispose();
        stage.destroy();
      },
    };
  }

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

  // Codex review of #1590: a second drag before the first amend's rebuild replaced the
  // first order's hold, putting it back in the slots at its old price while it sat at its drop price.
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

      // The rebuild carries both amends and puts every label back in the slots.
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
      expect(manager.getOrderLineIdAtPoint(20, 301)).toBe('order-1');
      expect(manager.getOrderLineIdAtPoint(300, 301)).toBeNull();
      expect(manager.getOrderLineIdAtPoint(300, 325.5)).toBeNull();

      // The cached fast path keeps it there too.
      manager.update(lastTradeAndOrder());
      expect(labelCenterY(groups().get('order-1')!)).toBeCloseTo(301, 0);
    } finally {
      dispose();
    }
  });
});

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

  function harness(height = 600) {
    installRasterCanvas();
    const stage = new Konva.Stage({ container: createContainer(), width: 800, height });
    const layer = new Konva.Layer();
    stage.add(layer);
    const onOrderCancel = vi.fn();
    const manager = new PriceLineManager({
      layer,
      width: 800,
      height,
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
        for (const type of ['mousedown', 'mouseup'])
          stage.getIntersection(point)?.fire(type, { evt: new MouseEvent(type, { button: 0 }) }, true);
        return onOrderCancel.mock.calls.map(([lineId]) => lineId);
      },
      stage,
      dispose: () => {
        manager.dispose();
        stage.destroy();
      },
    };
  }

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
      for (const y of [294, 298, 302]) expect(manager.getOrderLineIdAtPoint(40, y)).toBeNull();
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
          if (menuOwner && menuOwner !== clickOwner) mismatches.push(`(${x},${y}) press=${clickOwner} menu=${menuOwner}`);
        }
      }
      expect(mismatches).toEqual([]);
    } finally {
      dispose();
    }
  });

  it('keeps order hover and actions off a plain-price axis tag', () => {
    const { manager, render, owner, click, dispose } = harness();
    try {
      render([
        makeLastTradeBound(100.3),
        order('docked', 100.3, { draggable: true, lineLength: 0, adjustedY: 140.3 }),
      ]);
      const covered = { x: 721, y: 100 };
      expect(owner(covered)).toBeNull();
      expect(click(covered)).toEqual([]);
      expect(manager.getOrderLineIdAtPoint(covered.x, covered.y)).toBeNull();
      expect(manager.updateHoverAt(covered.x, covered.y)).toBeNull();
      const ownTag = { x: 721, y: 140 };
      expect(owner(ownTag)).toBe('docked');
      expect(manager.getOrderLineIdAtPoint(ownTag.x, ownTag.y)).toBe('docked');
      expect(manager.updateHoverAt(ownTag.x, ownTag.y)).toBe('passive');
      expect(manager.updateHoverAt(covered.x, covered.y)).toBeNull();
    } finally {
      dispose();
    }
  });

  it('selects the displaced axis tag without cancelling its neighbour', () => {
    const { manager, render, owner, click, dispose } = harness();
    try {
      render(Array.from({ length: 6 }, (_, index) => order(`order-${index}`, 100 + index * 12 + 0.3, {
        draggable: true, lineLength: 0, adjustedY: 100 + index * 18 + 0.3,
      })));
      const point = { x: 720, y: 106 };
      expect(manager.getOrderLineIdAtPoint(point.x, point.y)).toBe('order-0');
      expect(click(point)).toEqual([]);
      expect(owner(point)).toBe('order-0');
    } finally {
      dispose();
    }
  });

  it.each([
    { count: 6, height: 600, spacing: 12, floating: false, docked: false, separatedTags: false },
    { count: 20, height: 300, spacing: 3, floating: false, docked: false, separatedTags: false },
    { count: 6, height: 600, spacing: 12, floating: true, docked: false, separatedTags: false },
    { count: 6, height: 600, spacing: 12, floating: false, docked: true, separatedTags: false },
    { count: 6, height: 600, spacing: 12, floating: false, docked: true, separatedTags: true },
  ])(
    'agrees on a fresh press across $count fractional orders in a $height px pane (floating: $floating, docked: $docked, separated tags: $separatedTags)',
    ({ count, height, spacing, floating, docked, separatedTags }) => {
      const { manager, groups, render, dispose, stage } = harness(height);
      const picker = manager as unknown as { findTradingLineAtPoint: (x: number, y: number) => string | null };
      try {
        let retainedGroup: Konva.Group | undefined;
        for (const [fraction, pointerOffset] of [
          [0.3, 0],
          [0.49, 0],
          [0.54, 0.4],
          [0.9, 0.4],
          [1.3, -0.4],
        ]) {
          render(
            Array.from({ length: count }, (_, index) =>
              order(`order-${index}`, 100 + index * spacing + fraction, {
                draggable: true,
                adjustedY: 100 + index * (separatedTags ? 18 : spacing) + fraction,
                lineLength: docked ? 0 : floating && index === 2 ? 60 : 97 - (index % 3) * 0.7,
                floatingLabel: floating && index === 2,
              }),
            ),
          );
          if (retainedGroup) expect(groups().get('order-0')).toBe(retainedGroup);
          retainedGroup = groups().get('order-0');
          const mismatches: string[] = [];
          let actionablePoints = 0;
          let menuPoints = 0;
          // Never hover/promote first; later renders exercise fractional retained-group offsets.
          for (let y = 70; y <= 130 + (count - 1) * (separatedTags ? 18 : spacing); y += 1) {
            for (let x = docked ? 600 : 1; x <= (docked ? 799 : 360); x += 1) {
              const point = { x: x + pointerOffset, y: y + pointerOffset };
              const shape = stage.getIntersection(point);
              if (!shape || shape.getAttr('tealchartPassiveCrosshairHit') === true) continue;
              const pressOwner = [...groups()].find(([, group]) => group.isAncestorOf(shape))?.[0];
              if (!pressOwner) continue;
              actionablePoints += 1;
              const hoverOwner = picker.findTradingLineAtPoint(point.x, point.y);
              const menuOwner = manager.getOrderLineIdAtPoint(point.x, point.y);
              if (menuOwner) menuPoints += 1;
              if (hoverOwner !== pressOwner || (menuOwner && menuOwner !== pressOwner)) {
                mismatches.push(
                  `(${x},${y}) offset=${fraction} press=${pressOwner} hover=${hoverOwner} menu=${menuOwner}`,
                );
              }
            }
          }
          expect(actionablePoints).toBeGreaterThan(1000);
          expect(menuPoints).toBeGreaterThan(1000);
          expect(mismatches.slice(0, 20)).toEqual([]);
        }
      } finally {
        dispose();
      }
    },
  );

  it('cancels the painted order under a floating control reach without prior hover', () => {
    const { manager, render, iconCenter, owner, click, dispose } = harness();
    try {
      render([
        order('stacked', 300, { draggable: true }),
        order('neighbour', 304, { draggable: true }),
        order('floating', 312, { draggable: true, floatingLabel: true }),
      ]);
      const point = { x: iconCenter('neighbour').x, y: 296 };
      const picker = manager as unknown as { findTradingLineAtPoint: (x: number, y: number) => string | null };
      const result = {
        menu: manager.getOrderLineIdAtPoint(point.x, point.y),
        hover: picker.findTradingLineAtPoint(point.x, point.y),
        press: owner(point),
        cancelled: click(point),
      };
      expect(result).toEqual({ menu: 'neighbour', hover: 'neighbour', press: 'neighbour', cancelled: ['neighbour'] });
      const outside = { x: iconCenter('floating').x, y: 330 };
      expect(manager.getOrderLineIdAtPoint(outside.x, outside.y)).toBeNull();
      expect(owner(outside)).toBe('floating');
      expect(click(outside)).toEqual(['floating']);
    } finally {
      dispose();
    }
  });

  it.each([0, 0.3])('gives painted labels precedence over floating reach at offset %s', (offset) => {
    const { manager, render, groups, stage, dispose } = harness();
    const picker = manager as unknown as { findTradingLineAtPoint: (x: number, y: number) => string | null };
    try {
      for (const shift of [offset, offset + 0.6]) {
        render([
          order('stacked', 300 + shift, { draggable: true }),
          order('neighbour', 304 + shift, { draggable: true }),
          order('floating', 312 + shift, { draggable: true, floatingLabel: true }),
        ]);
        const mismatches: string[] = [];
        let paintedPoints = 0;
        for (let y = 270; y <= 345; y += 1) {
          for (let x = 1; x <= 140; x += 1) {
            const shape = stage.getIntersection({ x, y });
            const press = shape && shape.getAttr('tealchartPassiveCrosshairHit') !== true
              ? [...groups()].find(([, group]) => group.isAncestorOf(shape))?.[0] ?? null
              : null;
            const menu = manager.getOrderLineIdAtPoint(x, y);
            const hover = picker.findTradingLineAtPoint(x, y);
            if (menu) paintedPoints += 1;
            if ((menu && menu !== press) || (press && press !== hover))
              mismatches.push(`(${x},${y}) shift=${shift} press=${press} hover=${hover} menu=${menu}`);
          }
        }
        expect(paintedPoints).toBeGreaterThan(1000);
        expect(mismatches.slice(0, 20)).toEqual([]);
      }
    } finally {
      dispose();
    }
  });

  // Codex re-review of #1592: a floating label paints above the stack, but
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
          if (menuOwner !== paintedLabelOwner(groups(), x, y)) mismatches.push(`(${x},${y}) press=${pressOwner} menu=${menuOwner}`);
        }
      }
      expect(mismatches).toEqual([]);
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

// TEAL-272 (Sam): chart labels must not de-overlap, only the axis tags. Every order, position,
// liquidation and alert label is drawn at its own line, so close labels overlap, and whichever
// label is drawn on top owns its whole box, for the press, hover and the menu alike.
describe('PriceLineManager labels on their own lines (TEAL-272)', () => {
  const cancel = {
    type: 'cancel',
    icon: '×',
    backgroundColor: '#000',
    iconColor: '#fff',
    borderColor: '#000',
  } as never;

  const order = (lineId: string, price: number, extra: Partial<PriceLineLabelBounds> = {}): PriceLineLabelBounds => {
    const bound = { ...makeOrderBound(price), lineId, height: 17, lineLength: 100, draggable: true, ...extra };
    bound.chartLabel = { ...bound.chartLabel!, buttons: [cancel] };
    return bound;
  };

  interface DrawnRefs {
    segmentRects?: Konva.Rect[];
    buttonRects?: Konva.Rect[];
    buttonIcons?: Array<Konva.Shape[] | undefined>;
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
    const refs = (lineId: string) => groups().get(lineId)!.getAttr('contentRefs') as DrawnRefs;
    /** The label as drawn: its segment and button boxes. */
    const drawnBox = (lineId: string) => {
      const rects = [...(refs(lineId).segmentRects ?? []), ...(refs(lineId).buttonRects ?? [])].map((rect) =>
        rect.getClientRect({ skipStroke: true }),
      );
      const top = Math.min(...rects.map((rect) => rect.y));
      const bottom = Math.max(...rects.map((rect) => rect.y + rect.height));
      const left = Math.min(...rects.map((rect) => rect.x));
      const right = Math.max(...rects.map((rect) => rect.x + rect.width));
      return { top, bottom, left, right, centre: (top + bottom) / 2 };
    };
    const iconCenter = (lineId: string) => {
      const box = refs(lineId).buttonIcons![0]![0].getClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    const pressOwner = (point: { x: number; y: number }) => {
      const shape = stage.getIntersection(point);
      if (!shape || shape.getAttr('tealchartPassiveCrosshairHit') === true) return null;
      return [...groups()].find(([, group]) => group.isAncestorOf(shape))?.[0] ?? null;
    };
    return {
      manager,
      groups,
      drawnBox,
      iconCenter,
      pressOwner,
      render: (bounds: PriceLineLabelBounds[]) => {
        manager.update(bounds);
        layer.draw();
      },
      click: (point: { x: number; y: number }) => {
        onOrderCancel.mockClear();
        for (const type of ['mousedown', 'mouseup'])
          stage.getIntersection(point)?.fire(type, { evt: new MouseEvent(type, { button: 0 }) }, true);
        return onOrderCancel.mock.calls.map(([lineId]) => lineId);
      },
      tap: (point: { x: number; y: number }) => {
        const target = stage.getIntersection(point);
        target?.fire('mousedown', { evt: new MouseEvent('mousedown', { button: 0 }) }, true);
        target?.fire('click', { evt: new MouseEvent('click', { button: 0 }) }, true);
      },
      redraw: () => layer.draw(),
      dispose: () => {
        manager.dispose();
        stage.destroy();
      },
    };
  }

  it('draws every label at its own line however close, on full renders and the fast path', () => {
    const { render, drawnBox, dispose } = harness();
    try {
      render([order('upper', 300), order('lower', 304)]);
      expect(drawnBox('upper').centre).toBeCloseTo(300, 0);
      expect(drawnBox('lower').centre).toBeCloseTo(304, 0);
      // A price move takes the fast path; the labels still ride their own lines.
      render([order('upper', 300), order('lower', 302)]);
      expect(drawnBox('lower').centre).toBeCloseTo(302, 0);
    } finally {
      dispose();
    }
  });

  it('keeps de-overlapping the axis tags while the labels stay on their lines', async () => {
    const { render, drawnBox, dispose } = harness();
    const api = new TealchartApi('BTCUSDT', '60');
    try {
      for (const price of [300, 304]) {
        const line = await api.createOrderLine();
        line.setPrice(price).setText('Buy').setQuantity('1').setCancellable(true);
        line.onCancel(vi.fn());
      }
      const bounds = computeProjectedPriceLineLabelBounds(
        getTealchartApiLineRenderSnapshot(api).orderLines.map((line) => orderLineToPriceLine(line, String, '#00ff00')),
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
      expect(Math.abs(bounds[1].adjustedY - bounds[0].adjustedY)).toBeGreaterThanOrEqual(18);
      render(bounds);
      for (const bound of bounds) expect(drawnBox(bound.lineId).centre).toBeCloseTo(bound.price, 0);
    } finally {
      api.dispose();
      dispose();
    }
  });

  it.each([
    ['the upper label drawn on top', 1],
    ['the lower label drawn on top', -1],
  ])('gives every pixel of overlapping labels to the label drawn there, for press, hover and menu (%s)', (_, step) => {
    const { manager, groups, drawnBox, pressOwner, render, dispose } = harness();
    try {
      const prices = [300, 305, 311];
      render(prices.map((price, index) => order(`order-${index}`, price, { priority: 50 + step * index })));
      const ids = prices.map((_, index) => `order-${index}`);
      const topmostBoxAt = (x: number, y: number) => {
        let top: { id: string; z: number } | null = null;
        for (const id of ids) {
          const box = drawnBox(id);
          if (x < box.left || x >= box.right || y < box.top || y >= box.bottom) continue;
          const z = groups().get(id)!.zIndex();
          if (!top || z > top.z) top = { id, z };
        }
        return top?.id ?? null;
      };
      const mismatches: string[] = [];
      for (let y = 270; y <= 340; y += 1) {
        for (let x = 0; x <= 140; x += 2) {
          const press = pressOwner({ x, y });
          const menu = manager.getOrderLineIdAtPoint(x, y);
          const drawn = topmostBoxAt(x + 0.5, y + 0.5);
          if (menu && press && press !== menu) mismatches.push(`(${x},${y}) press=${press} menu=${menu}`);
          if (drawn && menu !== drawn) mismatches.push(`(${x},${y}) menu=${menu} drawn=${drawn}`);
          // On a drawn label, the label drawn there and nothing else takes the press.
          if (drawn && press && press !== drawn) mismatches.push(`(${x},${y}) press=${press} drawn=${drawn}`);
        }
      }
      expect(mismatches).toEqual([]);
    } finally {
      dispose();
    }
  });

  // Each ✕ drawn uncovered cancels its own order, and a ✕'s invisible 44 px reach never takes
  // a click inside another label: the lower order's ✕ reaches up over the upper label here.
  it("sends each visible ✕ to its own order, and keeps a ✕'s reach out of other labels", () => {
    const { iconCenter, drawnBox, click, render, dispose } = harness();
    try {
      render([order('upper', 300), order('lower', 314)]);
      expect(click(iconCenter('upper'))).toEqual(['upper']);
      expect(click(iconCenter('lower'))).toEqual(['lower']);
      // Inside the upper label only, within the lower ✕'s 44 px.
      const y = drawnBox('lower').top - 1;
      expect(y).toBeGreaterThan(iconCenter('lower').y - 22);
      expect(click({ x: iconCenter('upper').x, y })).toEqual(['upper']);
    } finally {
      dispose();
    }
  });

  const tp = { type: 'tp', icon: 'TP', backgroundColor: '#111', iconColor: '#0f0', borderColor: '#0f0' } as never;
  const sl = { type: 'sl', icon: 'SL', backgroundColor: '#112', iconColor: '#f70', borderColor: '#f70' } as never;

  // Claude review of #1601 at df49388e: a label's owned box left out the 1 px spacer between
  // its TP and SL chips, so the last drawn column of its SL chip acted on the order underneath.
  it('gives every drawn column of a TP/SL chip to its own label', () => {
    const { manager, groups, pressOwner, render, dispose } = harness();
    try {
      const top = order('top', 300, { priority: 90 });
      top.chartLabel = { ...top.chartLabel!, segments: [{ ...top.chartLabel!.segments[0], text: 'Buy' }], buttons: [tp, sl, cancel] };
      const covered = order('covered', 302, { priority: 10 });
      covered.chartLabel = {
        ...covered.chartLabel!,
        // Wide enough that its drag body runs under the top label's SL chip.
        segments: [{ ...covered.chartLabel!.segments[0], text: 'Sell Stop Limit 12.50000 reduce-only' }],
      };
      render([covered, top]);
      const slRect = (groups().get('top')!.getAttr('contentRefs') as DrawnRefs).buttonRects!.find(
        (rect) => rect.getAttr('fill') === '#112' || rect.fill() === '#112',
      );
      const box = slRect!.getClientRect({ skipStroke: true });
      const lastColumn = Math.ceil(box.x + box.width) - 0.5;
      for (const y of [293, 300, 306]) {
        expect(pressOwner({ x: lastColumn, y })).not.toBe('covered');
        expect(manager.getOrderLineIdAtPoint(lastColumn, y)).toBe('top');
      }
    } finally {
      dispose();
    }
  });

  // Claude review of #1601 at df49388e: at the same price the hidden order took half of the
  // visible ✕'s 44 px reach, by input order, so a touch beside the ✕ cancelled an order no one saw.
  it.each([
    ['covered first', true],
    ['top first', false],
  ])('never gives a hidden order any reach at the same price (%s)', (_case, coveredFirst) => {
    const { iconCenter, drawnBox, click, render, dispose } = harness();
    try {
      const covered = order('covered', 300, { priority: 10 });
      const top = order('top', 300, { priority: 90 });
      render(coveredFirst ? [covered, top] : [top, covered]);
      const x = iconCenter('top').x;
      const box = drawnBox('top');
      for (const y of [box.top - 2, box.top - 6, box.top - 12, box.bottom + 2, box.bottom + 6, box.bottom + 12]) {
        expect(click({ x, y })).not.toContain('covered');
      }
      expect(click(iconCenter('top'))).toEqual(['top']);
    } finally {
      dispose();
    }
  });

  // The way to an order hidden at the same price on web: its axis tag, which de-overlaps.
  // Hovering the tag brings its label on top, and its ✕ then cancels it.
  it('routes every packed web tag to its own hover, cancel and drag target', () => {
    const { manager, groups, render, iconCenter, click, tap, redraw, dispose } = harness();
    try {
      const lines = Array.from({ length: 12 }, (_, index) => ({
        ...order(`order-${index}`, 300), id: `order-${index}`,
      }));
      const bounds = computeProjectedPriceLineLabelBounds(lines, {
        panes: [{ id: 'main', type: 'main', heightRatio: 1, yMin: 0, yMax: 600,
          fixedRange: false, top: 0, bottom: 600, height: 600 }],
        priceToY: (price) => price,
      }, { font: () => '11px Arial', width: () => 80, height: () => 17 });
      render(bounds);
      for (const bound of bounds) {
        expect(manager.updateHoverAt(760, bound.adjustedY)).toBe('passive');
        redraw();
        expect(click(iconCenter(bound.lineId))).toEqual([bound.lineId]);
        tap({ x: 760, y: bound.adjustedY });
        manager.clearHover();
        redraw();
        expect(click(iconCenter(bound.lineId))).toEqual([bound.lineId]);
        const group = groups().get(bound.lineId)!;
        const drag = group.findOne((node: Konva.Node) => node instanceof Konva.Rect && node.draggable())!;
        drag.fire('dragstart');
        expect(manager.getDragLineId()).toBe(bound.lineId);
        manager.cancelDrag();
      }
    } finally { dispose(); }
  });

  it('opens the web overflow picker and raises exactly the picked order', () => {
    const { manager, groups, render, iconCenter, click, tap, redraw, dispose } = harness();
    try {
      const priceLines = Array.from({ length: 45 }, (_, index) => ({
        ...order(`order-${String(index).padStart(2, '0')}`, 300),
        id: `order-${String(index).padStart(2, '0')}`,
      }));
      priceLines.push({ ...priceLines[0], id: 'z-liquidation', lineId: 'z-liquidation', type: 'liquidation' });
      priceLines.push({ ...makeLastTradeBound(100), id: 'last-trade' } as (typeof priceLines)[number]);
      const bounds = computeProjectedPriceLineLabelBounds(priceLines, {
        panes: [{ id: 'main', type: 'main', heightRatio: 1, yMin: 0, yMax: 600,
          fixedRange: false, top: 0, bottom: 600, height: 600 }],
        priceToY: (price) => price,
      }, { font: () => '11px Arial', width: () => 80, height: () => 17 });
      render(bounds);
      const overflow = bounds.find((bound) => bound.label.primaryText.startsWith('+'))!;
      expect(overflow).toBeDefined();
      const rect = groups().get(overflow.lineId)!.getAttr('contentRefs').priceAxisRect as Konva.Rect;
      tap({ x: rect.x() + 3, y: overflow.adjustedY });
      const menu = document.querySelector('[role="menu"]')!;
      expect(menu).not.toBeNull();
      render(bounds.map((bound) => bound.lineId === 'last-trade'
        ? { ...bound, label: { ...bound.label, primaryText: '100.01' } } : bound));
      expect(document.querySelector('[role="menu"]')).toBe(menu);

      expect(menu.querySelector('[aria-disabled="true"]')?.textContent).toContain('Liquidation');
      const row = [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
        (item) => item.getAttribute('aria-disabled') !== 'true',
      )!;
      const pickedId = bounds.find((bound) =>
        bound.axisTagCollapsedInto === overflow.lineId && bound.type === 'order')!.lineId;
      row.click();
      expect(document.querySelector('[role="menu"]')).toBeNull();
      redraw();
      expect(click(iconCenter(pickedId))).toEqual([pickedId]);
      manager.clearHover();
      redraw();
      expect(click(iconCenter(pickedId))).toEqual([pickedId]);
    } finally { dispose(); }
  });

  it('reaches an order hidden at the same price through its axis tag', () => {
    const { manager, groups, iconCenter, click, render, redraw, dispose } = harness();
    try {
      const covered = { ...order('covered', 300, { priority: 10 }), height: 18, adjustedY: 320 };
      const top = { ...order('top', 300, { priority: 90 }), height: 18 };
      render([covered, top]);
      expect(click(iconCenter('covered'))).toEqual(['top']);
      // On the covered order's tag, in the axis lane, where the tag de-overlap drew it.
      expect(manager.updateHoverAt(760, 320)).toBe('passive');
      expect(groups().get('covered')!.zIndex()).toBeGreaterThan(groups().get('top')!.zIndex());
      // Codex review of #1601 at 568048ca: across the empty chart between the axis and the
      // label, then along the shared line, the covered order stays on top.
      for (const [x, y] of [
        [719, 320],
        [600, 310],
        [400, 300],
        [iconCenter('covered').x, iconCenter('covered').y],
      ]) {
        expect(manager.updateHoverAt(x, y)).toBe('passive');
        expect(groups().get('covered')!.zIndex()).toBeGreaterThan(groups().get('top')!.zIndex());
      }
      redraw();
      expect(click(iconCenter('covered'))).toEqual(['covered']);
    } finally {
      dispose();
    }
  });

  it('lets an axis-tag hover go once another line is hovered', () => {
    const { manager, render, dispose } = harness();
    try {
      const covered = { ...order('covered', 300, { priority: 10 }), height: 18, adjustedY: 320 };
      render([covered, { ...order('top', 300, { priority: 90 }), height: 18 }, { ...order('other', 450), height: 18 }]);
      manager.updateHoverAt(760, 320);
      expect(manager.updateHoverAt(719, 320)).toBe('passive');
      expect(manager.updateHoverAt(30, 450)).toBe('passive');
      expect(manager.getOrderLineIdAtPoint(30, 450)).toBe('other');
      // Off every line again: the earlier tag hover is gone.
      expect(manager.updateHoverAt(719, 320)).toBeNull();
    } finally {
      dispose();
    }
  });

  // Claude review of #1601 at df49388e (non-blocking): nothing is drawn in the gap before a
  // label's TP/SL chips, so the label underneath, seen through it, owns it.
  it('gives the gap before the TP/SL chips to the label seen through it', () => {
    const { manager, groups, pressOwner, render, dispose } = harness();
    try {
      const top = order('top', 300, { priority: 90 });
      top.chartLabel = { ...top.chartLabel!, segments: [{ ...top.chartLabel!.segments[0], text: 'B' }], buttons: [cancel, tp, sl] };
      const under = order('under', 302, { priority: 10 });
      under.chartLabel = {
        ...under.chartLabel!,
        segments: [{ ...under.chartLabel!.segments[0], text: 'Sell Stop Limit 0.25' }],
        buttons: [],
      };
      render([under, top]);
      const rects = (groups().get('top')!.getAttr('contentRefs') as DrawnRefs).buttonRects!.map((rect) =>
        rect.getClientRect({ skipStroke: true }),
      );
      const [cancelBox, tpBox] = [...rects].sort((a, b) => a.x - b.x);
      const gapStart = Math.ceil(cancelBox.x + cancelBox.width);
      const gapEnd = Math.floor(tpBox.x);
      expect(gapEnd - gapStart).toBeGreaterThanOrEqual(4);
      for (let x = gapStart + 0.5; x < gapEnd; x += 1) {
        expect(pressOwner({ x, y: 300 })).toBe('under');
        expect(manager.getOrderLineIdAtPoint(x, 300)).toBe('under');
      }
    } finally {
      dispose();
    }
  });

  // GLYDE-462's complaint, with labels left overlapping: a covered order must stay reachable.
  // Hovering its own line promotes it on top, and its ✕ then cancels it.
  it('reaches a covered order by hovering its line, which brings its label on top', () => {
    const { manager, groups, iconCenter, click, render, redraw, dispose } = harness();
    try {
      render([order('covered', 301, { priority: 50 }), order('top', 300, { priority: 60 })]);
      expect(groups().get('top')!.zIndex()).toBeGreaterThan(groups().get('covered')!.zIndex());
      expect(click(iconCenter('covered'))).toEqual(['top']);
      // Along the line, clear of every label.
      expect(manager.updateHoverAt(400, 301.4)).toBe('passive');
      expect(groups().get('covered')!.zIndex()).toBeGreaterThan(groups().get('top')!.zIndex());
      redraw();
      expect(click(iconCenter('covered'))).toEqual(['covered']);
    } finally {
      dispose();
    }
  });
});


describe('PriceLineManager order drag completion (TEAL-270)', () => {
  it.each([
    ['in-place', [], false],
    ['out-and-back', [220, 200], false],
    ['moved', [220], true],
    ['resumed after pause', [210, 220], true],
    ['cancelled', [220], false],
  ] as const)('reports %s after its previews and optional commit', (name, prices, committed) => {
    stubCanvasContext();
    const stage = new Konva.Stage({ container: createContainer(), width: 800, height: 600 });
    const layer = new Konva.Layer();
    stage.add(layer);
    const events: unknown[] = [];
    const manager = new PriceLineManager({
      layer, width: 800, height: 600,
      margins: { top: 0, right: 80, bottom: 0, left: 0 },
      priceToY: (price) => price, yToPrice: (y) => y,
      onOrderMoving: (_id, price) => events.push(['preview', price]),
      onOrderMove: (_id, price) => events.push(['move', price]),
      onOrderMoveEnd: (_id, moved) => events.push(['end', moved]),
    });
    try {
      manager.update([{ ...makeOrderBound(200), lineId: 'order', draggable: true }]);
      const group = (manager as unknown as PriceLineManagerProbe).cachedLineGroups.get('order')!;
      const handle = group.findOne((node: Konva.Node) => node instanceof Konva.Rect && node.draggable())!;
      const pointer = vi.spyOn(stage, 'getPointerPosition');
      pointer.mockReturnValue({ x: 20, y: 200 });
      handle.fire('dragstart');
      for (const price of prices) {
        if (name === 'resumed after pause') vi.spyOn(Date, 'now').mockReturnValue(price === 210 ? 1000 : 17000);
        pointer.mockReturnValue({ x: 20, y: price });
        handle.fire('dragmove');
      }
      if (name === 'cancelled') manager.cancelDrag();
      else handle.fire('dragend', { evt: new MouseEvent('mouseup') });
      expect(events).toEqual([
        ...prices.map((price) => ['preview', price]),
        ...(committed ? [['move', prices.at(-1)]] : []),
        ['end', committed],
      ]);
      handle.fire('dragend', { evt: new MouseEvent('mouseup') });
      expect(events.filter((event) => (event as unknown[])[0] === 'end')).toHaveLength(1);
    } finally {
      manager.dispose(); stage.destroy(); vi.restoreAllMocks();
    }
  });
});


it.each([
  ['reentrant', false], ['throwing', false], ['replacement', false],
  ['reentrant', true], ['throwing', true], ['replacement', true],
] as const)('retires a real Konva drag before a %s end callback (guarded: %s)', (kind, guarded) => {
  stubCanvasContext();
  const stage = new Konva.Stage({ container: createContainer(), width: 800, height: 600 });
  const layer = new Konva.Layer();
  stage.add(layer);
  let handle: Konva.Rect;
  const down = new MouseEvent('mousedown', { clientX: 20, clientY: 200, button: 0 });
  const move = vi.fn();
  const end = vi.fn(() => {
    expect(manager.isDragging()).toBe(false);
    if (kind === 'throwing') throw new Error('host callback failed');
    if (kind === 'replacement' && end.mock.calls.length === 1) {
      stage.setPointersPositions(down);
      handle.startDrag({ evt: down });
    } else manager.cancelDrag();
  });
  const manager = new PriceLineManager({
    layer, width: 800, height: 600,
    margins: { top: 0, right: 80, bottom: 0, left: 0 },
    priceToY: (price) => price, yToPrice: (y) => y,
    acceptPointerEvent: guarded ? (event) => !!event : undefined,
    onOrderMove: move,
    onOrderMoveEnd: end,
  });
  try {
    manager.update([{ ...makeOrderBound(200), lineId: 'order', draggable: true }]);
    const group = (manager as unknown as PriceLineManagerProbe).cachedLineGroups.get('order')!;
    handle = group.findOne((node: Konva.Node) => node instanceof Konva.Rect && node.draggable()) as Konva.Rect;
    stage.setPointersPositions(down);
    handle.startDrag({ evt: down });
    expect(handle.isDragging()).toBe(true);
    expect(manager.isDragging()).toBe(true);
    if (kind === 'throwing') expect(() => manager.cancelDrag()).toThrow('host callback failed');
    else manager.cancelDrag();
    expect(end).toHaveBeenCalledExactlyOnceWith('order', false);
    if (kind === 'replacement') {
      expect(manager.isDragging()).toBe(true);
      expect(handle.isDragging()).toBe(true);
      const event = new MouseEvent('mousemove', { clientX: 20, clientY: 220, button: 0 });
      stage.setPointersPositions(event);
      handle.fire('dragmove', { evt: event });
      handle.stopDrag(new MouseEvent('mouseup', { clientX: 20, clientY: 220, button: 0 }));
      expect(move).toHaveBeenCalledExactlyOnceWith('order', 220);
      expect(end.mock.calls).toEqual([['order', false], ['order', true]]);
    }
    expect(manager.isDragging()).toBe(false);
    expect(handle.isDragging()).toBe(false);
  } finally {
    manager.dispose(); stage.destroy();
  }
});

it('puts the line back when the host refuses the event that ends its drag, and draws later updates', () => {
  stubCanvasContext();
  const stage = new Konva.Stage({ container: createContainer(), width: 800, height: 600 });
  const layer = new Konva.Layer();
  stage.add(layer);
  const move = vi.fn();
  const end = vi.fn();
  const manager = new PriceLineManager({
    layer, width: 800, height: 600,
    margins: { top: 0, right: 80, bottom: 0, left: 0 },
    priceToY: (price) => price, yToPrice: (y) => y,
    acceptPointerEvent: (_event, _node, phase) => phase !== 'end',
    onOrderMove: move,
    onOrderMoveEnd: end,
  });
  const groups = () => (manager as unknown as PriceLineManagerProbe).cachedLineGroups;
  try {
    manager.update([{ ...makeOrderBound(200), lineId: 'order', draggable: true }]);
    const handle = groups().get('order')!.findOne((node: Konva.Node) => node instanceof Konva.Rect && node.draggable()) as Konva.Rect;
    const at = (type: string, clientY: number) => {
      const evt = new MouseEvent(type, { clientX: 20, clientY, button: 0 });
      stage.setPointersPositions(evt);
      return evt;
    };
    handle.startDrag({ evt: at('mousedown', 200) });
    handle.fire('dragmove', { evt: at('mousemove', 260) });
    handle.stopDrag(at('mouseup', 260));
    expect(manager.isDragging()).toBe(false);
    expect(move).not.toHaveBeenCalled();
    expect(end).toHaveBeenCalledExactlyOnceWith('order', false);
    expect(groups().get('order')!.getAttr('lineY')).toBe(200);
    manager.update([]);
    expect(groups().size).toBe(0);
  } finally {
    manager.dispose(); stage.destroy();
  }
});
