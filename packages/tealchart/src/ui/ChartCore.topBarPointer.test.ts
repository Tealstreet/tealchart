// @vitest-environment jsdom

import type { UserDrawing, UserDrawingSelectionAtPointResult, UserDrawingState } from '../drawings';
import type { Bar, ChartMargins, UnifiedPaneLayout } from '../types';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_USER_DRAWING_STYLE, resolveUserDrawingSelectionAtPoint } from '../drawings';
import { clearChartStoreCache } from '../state/chartState';
import { TealchartRenderer } from '../TealchartRenderer';
import { TIME_AXIS_HEIGHT } from '../types';

function stubCanvas(): void {
  const noop = () => {};
  const ctx = {
    canvas: { width: 800, height: 600 },
    font: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    textAlign: 'left',
    textBaseline: 'top',
    globalAlpha: 1,
    lineCap: 'butt',
    save: noop,
    restore: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    stroke: noop,
    fill: noop,
    fillRect: noop,
    clearRect: noop,
    strokeRect: noop,
    fillText: noop,
    measureText: (text: string) => ({ width: text.length * 7 }),
    setLineDash: noop,
    arc: noop,
    ellipse: noop,
    clip: noop,
    rect: noop,
    roundRect: noop,
    createLinearGradient: () => ({ addColorStop: noop }),
    getImageData: () => ({ data: new Uint8ClampedArray([0, 0, 0, 0]) }),
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    transform: noop,
    setTransform: noop,
    scale: noop,
    translate: noop,
    rotate: noop,
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  HTMLCanvasElement.prototype.getContext = (() => ctx) as any;
}

function makeBars(count: number): Bar[] {
  return Array.from({ length: count }, (_, i) => {
    const mid = 50_000 + Math.sin(i / 4) * 400 + i * 6;
    return { time: 1_000_000 + i * 60_000, open: mid - 20, high: mid + 60, low: mid - 70, close: mid + 25, volume: 1 };
  });
}

describe('ChartCore pointer input under the top bar', () => {
  const bars = makeBars(80);
  const width = 800;
  const height = 600;
  const pointerX = 300;

  // EventManager stores the frame id after requesting it, so a frame must run later, not inline.
  let frames = new Map<number, FrameRequestCallback>();
  let nextFrameId = 1;
  function flushFrames(): void {
    while (frames.size > 0) {
      const pending = frames;
      frames = new Map();
      pending.forEach((cb) => cb(0));
    }
  }

  beforeEach(() => {
    stubCanvas();
    frames = new Map();
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      const id = nextFrameId++;
      frames.set(id, cb);
      return id;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
    vi.stubGlobal('devicePixelRatio', 1);
  });

  afterEach(() => {
    clearChartStoreCache();
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
  });

  async function createCore(
    margins: Partial<ChartMargins>,
    layout?: UnifiedPaneLayout,
    onUserDrawingSelection?: ConstructorParameters<
      typeof import('./ChartCore').ChartCore
    >[0]['onUserDrawingSelection'],
    pricePrecision?: number,
    chartHeight = height,
  ) {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const { ChartCore } = await import('./ChartCore');
    const core = new ChartCore({
      container,
      width,
      height: chartHeight,
      margins,
      interval: '1',
      renderOptions: { showVolume: false, pricePrecision },
      // A manually scaled chart: auto scale would refit the main pane's prices mid-drag.
      isAutoScale: () => false,
      onUserDrawingSelection,
    });
    core.setBars(bars);
    if (layout) core.setUnifiedPaneLayout(layout);
    core.setViewport(TealchartRenderer.calculateViewport(bars));
    flushFrames();
    return { core, container };
  }

  type Core = Awaited<ReturnType<typeof createCore>>['core'];

  /** The value the renderer paints at `y`, in whichever pane `y` lands in. */
  function valueAt(core: Core, y: number): number {
    const layout = (core as unknown as { getUnifiedLayout(): UnifiedPaneLayout }).getUnifiedLayout();
    return core.getRenderer().publicYToPaneValueWithLayout(y, core.getViewport()!, layout).value;
  }

  function click(container: HTMLElement, at: { x: number; y: number }): void {
    drag(container, at, []);
  }

  function drag(container: HTMLElement, from: { x: number; y: number }, steps: readonly number[]): number {
    // The press lands on the chart's own canvas, where the pointer is.
    const canvas = container.querySelector('canvas')!;
    canvas.dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: from.x, clientY: from.y }),
    );
    flushFrames();
    let y = from.y;
    for (const dy of steps) {
      y += dy;
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: from.x, clientY: y }));
      flushFrames();
    }
    window.dispatchEvent(new MouseEvent('mouseup', { button: 0, clientX: from.x, clientY: y }));
    flushFrames();
    return y;
  }

  // 36 is the web top bar's height, which the widget passes as margins.top.
  it.each([
    ['without a top bar', { top: 0 }],
    ['under the web top bar', { top: 36 }],
  ] as const)('a vertical pan keeps the price under the pointer in the main pane %s (TEAL-415)', async (_name, margins) => {
    const { core, container } = await createCore(margins);

    for (const [startY, steps] of [
      [250, [40, 40]],
      [300, [-30, -90]],
    ] as const) {
      const priceAtPointer = valueAt(core, startY);
      const endY = drag(container, { x: pointerX, y: startY }, steps);
      expect(endY).not.toBe(startY);
      expect(valueAt(core, endY), `drag from ${startY} to ${endY}`).toBeCloseTo(priceAtPointer, 6);
    }

    core.dispose();
  });

  const withIndicatorPane: UnifiedPaneLayout = {
    panes: [
      { id: 'main', type: 'main', heightRatio: 0.7, yMin: 0, yMax: 0, fixedRange: false },
      { id: 'pane_1', type: 'indicator', heightRatio: 0.3, yMin: 0, yMax: 100, fixedRange: true },
    ],
    timeAxisHeight: TIME_AXIS_HEIGHT,
  };

  it.each([
    ['main', 'without a top bar', { top: 0 }],
    ['main', 'under the web top bar', { top: 36 }],
    ['pane_1', 'without a top bar', { top: 0 }],
    ['pane_1', 'under the web top bar', { top: 36 }],
  ] as const)('a vertical pan keeps the value under the pointer in the %s pane with an indicator pane open %s (TEAL-415)', async (paneId, _name, margins) => {
    const { core, container } = await createCore(margins, withIndicatorPane);
    const pane = core
      .getRenderer()
      .computePanesLayout(withIndicatorPane, height)
      .find((candidate) => candidate.id === paneId)!;

    const startY = pane.top + pane.height * 0.35;
    const valueAtPointer = valueAt(core, startY);
    const endY = drag(container, { x: pointerX, y: startY }, [15, 15]);
    expect(valueAt(core, endY)).toBeCloseTo(valueAtPointer, 6);

    core.dispose();
  });

  const evenPanes: UnifiedPaneLayout = {
    panes: [
      { id: 'main', type: 'main', heightRatio: 0.5, yMin: 0, yMax: 0, fixedRange: false },
      { id: 'pane_1', type: 'indicator', heightRatio: 0.5, yMin: 0, yMax: 100, fixedRange: true },
    ],
    timeAxisHeight: TIME_AXIS_HEIGHT,
  };

  function hover(container: HTMLElement, at: { x: number; y: number }): void {
    container
      .querySelector('canvas')!
      .dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: at.x, clientY: at.y }));
    flushFrames();
  }

  it.each([
    ['without a top bar', { top: 0 }],
    ['under the web top bar', { top: 36 }],
  ] as const)(
    'the crosshair snaps to a price tick only where the main pane is painted %s (TEAL-415)',
    async (_name, margins) => {
      // A coarse tick, so a snapped crosshair visibly leaves the pointer's y.
      const tickSize = 100;
      const { core, container } = await createCore(margins, evenPanes, undefined, tickSize);
      const renderer = core.getRenderer();
      const [main, indicator] = renderer.computePanesLayout(evenPanes, height);
      const layout = (core as unknown as { getUnifiedLayout(): UnifiedPaneLayout }).getUnifiedLayout();
      const crosshair = () => (core as unknown as { crosshair: { visible: boolean; y: number } }).crosshair;

      // Inside the painted indicator pane, past the divider's 6px hit zone. A pane lookup offset
      // by margins.top still puts this y in the main pane and snaps it to a price tick.
      const indicatorY = main!.bottom + 12;
      expect(indicatorY).toBeGreaterThanOrEqual(indicator!.top);
      hover(container, { x: pointerX, y: indicatorY });
      expect(crosshair().visible).toBe(true);
      expect(crosshair().y).toBe(indicatorY);

      // Inside the painted main pane the crosshair lands on the nearest tick's painted y.
      const mainY = main!.top + main!.height * 0.4 + 0.37;
      hover(container, { x: pointerX, y: mainY });
      const snappedPrice =
        Math.round(renderer.publicYToPriceWithLayout(mainY, core.getViewport()!, layout) / tickSize) * tickSize;
      expect(crosshair().visible).toBe(true);
      expect(crosshair().y).toBeCloseTo(
        renderer.publicPriceToYWithLayout(snappedPrice, core.getViewport()!, layout),
        6,
      );
      expect(Math.abs(crosshair().y - mainY)).toBeGreaterThan(0.01);

      core.dispose();
    },
  );

  it('a click selects a drawing painted under the top bar (TEAL-417)', async () => {
    const margins = { top: 36 };
    const topBarY = 18;
    let state: UserDrawingState | null = null;
    const selections: UserDrawingSelectionAtPointResult[] = [];
    const { core, container } = await createCore(margins, undefined, (point, spaces, options) => {
      const result = resolveUserDrawingSelectionAtPoint(state!, point, spaces, options);
      selections.push(result);
      return result;
    });
    const priceUnderTopBar = valueAt(core, topBarY);
    const horizontalLine = {
      id: 'under-top-bar',
      kind: 'horizontalLine',
      paneId: 'main',
      price: priceUnderTopBar,
      visible: true,
      locked: false,
      createdAt: 0,
      updatedAt: 0,
      style: { ...DEFAULT_USER_DRAWING_STYLE, labelsVisible: false },
    } as UserDrawing;
    state = {
      version: 1,
      activeTool: 'select',
      selection: null,
      draft: null,
      textEdit: null,
      drawings: [horizontalLine],
    };
    core.setUserDrawingState(state);
    flushFrames();

    click(container, { x: pointerX, y: topBarY });

    expect(selections).toHaveLength(1);
    expect(selections[0]!.hit).toBe(true);
    expect(selections[0]!.state.selection?.drawingId).toBe('under-top-bar');

    core.dispose();
  });

  describe('analysis highlight and price-line visibility (TEAL-419)', () => {
    function unifiedLayout(core: Core): UnifiedPaneLayout {
      return (core as unknown as { getUnifiedLayout(): UnifiedPaneLayout }).getUnifiedLayout();
    }

    it.each([
      ['without a top bar', { top: 0 }, undefined],
      ['under the web top bar', { top: 36 }, undefined],
      ['without a top bar, with an indicator pane', { top: 0 }, withIndicatorPane],
      ['under the web top bar, with an indicator pane', { top: 36 }, withIndicatorPane],
    ] as const)('the selection highlight spans the visible main pane %s', async (_name, margins, layout) => {
      const { core } = await createCore(margins, layout);
      const main = core
        .getRenderer()
        .computePanesLayout(unifiedLayout(core), height)
        .find((pane) => pane.type === 'main')!;

      const frame = core.getAnalysisSelectionFrame('selection')!;
      expect(frame).not.toBeNull();
      // Below the opaque top bar, never over its controls; down to the painted divider, never past it.
      expect(main.top).toBe(0);
      expect(frame.plot.top).toBe(margins.top);
      expect(frame.plot.top + frame.plot.height).toBeCloseTo(main.bottom, 6);

      core.dispose();
    });

    it('a press in the top-bar band reaches the top bar during pattern selection', async () => {
      const { core } = await createCore({ top: 36 });
      const root = document.createElement('div');
      document.body.append(root);
      Object.defineProperties(root, { clientWidth: { value: width }, clientHeight: { value: height } });
      root.getBoundingClientRect = () => ({ left: 0, top: 0, width, height }) as DOMRect;
      const topBarControl = document.createElement('button');
      document.body.append(topBarControl);
      const { AnalysisSelector } = await import('./AnalysisSelector');
      const selector = new AnalysisSelector({
        container: root,
        getFrame: () => core.getAnalysisSelectionFrame('selection'),
        canStart: () => true,
        onAnalysisRequest: () => {},
      });
      const press = (target: EventTarget, type: string, x: number, y: number) => {
        const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y });
        Object.defineProperty(event, 'pointerId', { value: 1 });
        target.dispatchEvent(event);
      };
      const surface = root.querySelector<HTMLElement>('[aria-label="Select chart pattern"]')!;
      // AnalysisSelector appends the highlight right after the surface.
      const highlight = () => surface.nextElementSibling as HTMLElement;

      expect(selector.start()).toBe(true);
      // The surface stacks above the top bar, so the top bar is only hit if the surface starts below it.
      expect(parseFloat(surface.style.top)).toBe(36);

      // Even a press delivered to the surface inside the band starts no pattern drag.
      press(surface, 'pointerdown', 200, 10);
      press(window, 'pointermove', 500, 10);
      press(window, 'pointerup', 500, 10);
      expect(selector.isActive()).toBe(true);
      expect(highlight().style.display).toBe('none');

      // The press lands on the top bar instead, which cancels the selection.
      press(topBarControl, 'pointerdown', 200, 10);
      expect(selector.isActive()).toBe(false);

      // Control: a press inside the visible pane still selects a range.
      expect(selector.start()).toBe(true);
      press(surface, 'pointerdown', 200, 200);
      press(window, 'pointermove', 500, 200);
      press(window, 'pointerup', 500, 200);
      expect(highlight().style.display).toBe('block');

      selector.dispose();
      core.dispose();
    });

    // 36 + TIME_AXIS_HEIGHT is 62: a chart shorter than that still paints its candles under the
    // top bar, so its price lines stay; one shorter than the time axis paints no main pane at all.
    it.each([
      [40, 'under the web top bar', { top: 36 }],
      [55, 'under the web top bar', { top: 36 }],
      [40, 'without a top bar', { top: 0 }],
      [20, 'under the web top bar', { top: 36 }],
      [20, 'without a top bar', { top: 0 }],
    ] as const)('a %ipx-tall chart shows price lines exactly when its main pane is painted %s', async (chartHeight, _name, margins) => {
      const { core } = await createCore(margins, undefined, undefined, undefined, chartHeight);
      const painted = core
        .getRenderer()
        .computePanesLayout(unifiedLayout(core), chartHeight)
        .find((pane) => pane.type === 'main')!;
      const visible = (core as unknown as { isMainPaneVisible(): boolean }).isMainPaneVisible();

      expect(visible).toBe(painted.height > 0);

      core.dispose();
    });
  });
});
