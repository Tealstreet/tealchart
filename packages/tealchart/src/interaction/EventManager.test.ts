// @vitest-environment jsdom
import type { Viewport } from '../types';
import type { EventManagerCallbacks, PlotHover } from './EventManager';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearChartStoreCache } from '../state/chartState';
import { DEFAULT_MIN_VISIBLE_BAR_WIDTH_PX } from '../viewport/timeRangeConstraints';
import { EventManager } from './EventManager';

function createContainer(width = 800): HTMLElement {
  const container = document.createElement('div');
  Object.defineProperty(container, 'getBoundingClientRect', {
    value: () => ({
      left: 0,
      top: 0,
      right: width,
      bottom: 600,
      width,
      height: 600,
    }),
  });
  document.body.appendChild(container);
  return container;
}

const PLOT_TAP_DRAWING_TOOL = { target: 'drawingTool', allowPaneDoubleClick: false } as const;
const PLOT_TAP_DRAWING = { target: 'drawing', allowPaneDoubleClick: true } as const;
const PLOT_TAP_CANVAS = { target: 'canvas', allowPaneDoubleClick: true } as const;

function createCallbacks(overrides: Partial<EventManagerCallbacks> = {}): EventManagerCallbacks {
  return {
    getViewport: () => ({ startTime: 0, endTime: 100, priceMin: 0, priceMax: 100 }),
    getDimensions: () => ({
      width: 800,
      height: 600,
      priceAxisWidth: 60,
      timeAxisHeight: 24,
      topMargin: 20,
      leftMargin: 0,
    }),
    onRender: vi.fn(),
    onCursorChange: vi.fn(),
    ...overrides,
  };
}

function createTouch(
  target: EventTarget,
  init: { identifier?: number; clientX: number; clientY: number; force?: number },
): Touch {
  return {
    identifier: init.identifier ?? 1,
    target,
    clientX: init.clientX,
    clientY: init.clientY,
    screenX: init.clientX,
    screenY: init.clientY,
    pageX: init.clientX,
    pageY: init.clientY,
    radiusX: 1,
    radiusY: 1,
    rotationAngle: 0,
    force: init.force ?? 1,
  } as Touch;
}

function dispatchTouchEvent(
  target: EventTarget,
  type: string,
  touches: Touch[],
  changedTouches: Touch[] = touches,
  cancelable = true,
): TouchEvent {
  const event = new Event(type, { bubbles: true, cancelable }) as TouchEvent;
  Object.defineProperties(event, {
    touches: { value: touches },
    targetTouches: { value: touches },
    changedTouches: { value: changedTouches },
  });
  target.dispatchEvent(event);
  return event;
}

function dispatchPointerEvent(
  target: EventTarget,
  type: string,
  init: {
    pointerId?: number;
    pointerType?: string;
    button?: number;
    clientX: number;
    clientY: number;
    pressure?: number;
    shiftKey?: boolean;
    altKey?: boolean;
    metaKey?: boolean;
    ctrlKey?: boolean;
  },
): void {
  const event = new Event(type, { bubbles: true, cancelable: true }) as PointerEvent;
  Object.defineProperties(event, {
    pointerId: { value: init.pointerId ?? 1 },
    pointerType: { value: init.pointerType ?? 'pen' },
    button: { value: init.button ?? 0 },
    clientX: { value: init.clientX },
    clientY: { value: init.clientY },
    pressure: { value: init.pressure ?? 0.5 },
    shiftKey: { value: init.shiftKey ?? false },
    altKey: { value: init.altKey ?? false },
    metaKey: { value: init.metaKey ?? false },
    ctrlKey: { value: init.ctrlKey ?? false },
  });
  target.dispatchEvent(event);
}

describe('EventManager drawing drag routing', () => {
  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
  });

  afterEach(() => {
    clearChartStoreCache();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('preserves click drawing input when a drawing drag is only pending', () => {
    const container = createContainer();
    const onPlotTap = vi.fn(() => PLOT_TAP_DRAWING_TOOL);
    const onDrawingDragPending = vi.fn(() => true);
    const onDrawingDragStart = vi.fn(() => true);
    const manager = new EventManager(
      container,
      createCallbacks({
        onPlotTap,
        onDrawingDragPending,
        onDrawingDragStart,
      }),
    );

    container.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 100, clientY: 100 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 100, clientY: 100 }));

    expect(onDrawingDragPending).toHaveBeenCalledWith(100, 100, 'mouse');
    expect(onDrawingDragStart).not.toHaveBeenCalled();
    expect(onPlotTap).toHaveBeenCalledWith(100, 100, 'mouse', {
      additiveSelection: false,
      constrainedPlacement: false,
    });

    container.dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 120, clientY: 120, shiftKey: true }),
    );
    window.dispatchEvent(
      new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 120, clientY: 120, shiftKey: true }),
    );
    expect(onPlotTap).toHaveBeenLastCalledWith(120, 120, 'mouse', {
      additiveSelection: true,
      constrainedPlacement: true,
    });

    manager.dispose();
  });

  it('keeps below-threshold pending drawing movement as click input', () => {
    const container = createContainer();
    const onPlotTap = vi.fn(() => PLOT_TAP_DRAWING_TOOL);
    const onDrawingDragPending = vi.fn(() => true);
    const onDrawingDragStart = vi.fn(() => true);
    const onDrawingDragMove = vi.fn(() => true);
    const onDrawingDragEnd = vi.fn();
    const manager = new EventManager(
      container,
      createCallbacks({
        onPlotTap,
        onDrawingDragPending,
        onDrawingDragStart,
        onDrawingDragMove,
        onDrawingDragEnd,
      }),
    );

    container.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 100, clientY: 100 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 102, clientY: 103 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 102, clientY: 103 }));

    expect(onDrawingDragPending).toHaveBeenCalledWith(100, 100, 'mouse');
    expect(onDrawingDragStart).not.toHaveBeenCalled();
    expect(onDrawingDragMove).not.toHaveBeenCalled();
    expect(onDrawingDragEnd).not.toHaveBeenCalled();
    expect(onPlotTap).toHaveBeenCalledWith(102, 103, 'mouse', {
      additiveSelection: false,
      constrainedPlacement: false,
    });

    manager.dispose();
  });

  it('keeps handled mouse drawing input from triggering pane double-click routing', () => {
    vi.useFakeTimers();
    const container = createContainer();
    const getPaneAtY = vi.fn(() => ({ paneId: 'main', yMin: 0, yMax: 100, paneHeight: 600 }));
    const onPaneDoubleClick = vi.fn();
    const onPlotTap = vi.fn().mockReturnValueOnce(PLOT_TAP_DRAWING_TOOL).mockReturnValueOnce(PLOT_TAP_DRAWING_TOOL);
    const manager = new EventManager(
      container,
      createCallbacks({
        getPaneAtY,
        onPlotTap,
        onPaneDoubleClick,
      }),
    );

    vi.setSystemTime(1_000);
    container.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 100, clientY: 100 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 100, clientY: 100 }));
    vi.setSystemTime(1_100);
    container.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 100, clientY: 100 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 100, clientY: 100 }));

    expect(onPlotTap).toHaveBeenCalledTimes(2);
    expect(onPaneDoubleClick).not.toHaveBeenCalled();

    manager.dispose();
  });

  // TEAL-690 (CodeRabbit on #1647): a held press that moved is neither a tap nor half of a double click.
  it('never counts a moved held press toward pane double-click', () => {
    vi.useFakeTimers();
    const container = createContainer();
    const onPaneDoubleClick = vi.fn();
    const onPlotTap = vi.fn(() => PLOT_TAP_CANVAS);
    const manager = new EventManager(
      container,
      createCallbacks({
        getPaneAtY: () => ({ paneId: 'main', yMin: 0, yMax: 100, paneHeight: 600 }),
        holdsPlotPress: () => 'label',
        onPlotTap,
        onPaneDoubleClick,
      }),
    );
    const heldClick = (time: number) => {
      vi.setSystemTime(time);
      container.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 100, clientY: 100 }));
      window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 104, clientY: 100 }));
      vi.advanceTimersByTime(20);
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 104, clientY: 100 }));
    };
    heldClick(1_000);
    heldClick(1_100);
    expect(onPlotTap).not.toHaveBeenCalled();
    expect(onPaneDoubleClick).not.toHaveBeenCalled();
    manager.dispose();
  });

  // TEAL-1434: a press on a label is not one on the chart, however it ends; one on a TP/SL band is.
  it.each(['release', 'blur', 'Escape'])('reports a held press as the chart\'s only off a label (%s)', (end) => {
    const container = createContainer();
    const onMouseDown = vi.fn();
    const onMouseUp = vi.fn();
    let held: 'label' | 'lineBody' | null = 'label';
    const manager = new EventManager(
      container,
      createCallbacks({ holdsPlotPress: () => held, onMouseDown, onMouseUp }),
    );
    const press = () => {
      container.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 100, clientY: 100 }));
      if (end === 'blur') window.dispatchEvent(new Event('blur'));
      else if (end === 'Escape') container.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      else window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 100, clientY: 100 }));
    };
    press();
    expect(onMouseDown).not.toHaveBeenCalled();
    expect(onMouseUp).not.toHaveBeenCalled();
    held = 'lineBody';
    press();
    held = null;
    press();
    expect(onMouseDown).toHaveBeenCalledTimes(2);
    expect(onMouseUp).toHaveBeenCalledTimes(2);
    manager.dispose();
  });

  // TEAL-1434: a drawing under a label must not turn a finger's or pen's press there into one on the chart.
  it.each([
    ['touch', true],
    ['touch', false],
    ['pen', true],
    ['pen', false],
  ])('leaves a %s press on a label to the label (drawing under it: %s)', (pointerType, drawing) => {
    const container = createContainer();
    const onMouseDown = vi.fn();
    const onMouseUp = vi.fn();
    const onPlotTap = vi.fn(() => PLOT_TAP_DRAWING);
    const onDrawingDragStart = vi.fn(() => drawing);
    const onDrawingDragMove = vi.fn(() => true);
    const onDrawingDragEnd = vi.fn();
    const manager = new EventManager(
      container,
      createCallbacks({
        holdsPlotPress: (x) => (x < 120 ? 'label' : null),
        onMouseDown,
        onMouseUp,
        onPlotTap,
        onDrawingDragStart,
        onDrawingDragMove,
        onDrawingDragEnd,
      }),
    );
    const press = (from: number, to: number) => {
      dispatchPointerEvent(container, 'pointerdown', { pointerType, clientX: from, clientY: 100 });
      dispatchPointerEvent(window, 'pointermove', { pointerType, clientX: to, clientY: 100 });
      dispatchPointerEvent(window, 'pointerup', { pointerType, clientX: to, clientY: 100 });
    };
    press(100, 100);
    press(100, 140);
    for (const callback of [onMouseDown, onMouseUp, onPlotTap, onDrawingDragStart]) expect(callback).not.toHaveBeenCalled();
    // Beside the label the drawing is still dragged.
    press(200, 240);
    expect(onDrawingDragStart).toHaveBeenCalledOnce();
    expect(onDrawingDragMove).toHaveBeenCalledTimes(drawing ? 1 : 0);
    expect(onDrawingDragEnd).toHaveBeenCalledTimes(drawing ? 1 : 0);
    manager.dispose();
  });

  it('starts pending drawing drags after pointer movement', () => {
    const container = createContainer();
    const onPlotTap = vi.fn(() => PLOT_TAP_DRAWING_TOOL);
    const onDrawingDragPending = vi.fn(() => true);
    const onDrawingDragStart = vi.fn(() => true);
    const onDrawingDragMove = vi.fn(() => true);
    const onDrawingDragEnd = vi.fn();
    const manager = new EventManager(
      container,
      createCallbacks({
        onPlotTap,
        onDrawingDragPending,
        onDrawingDragStart,
        onDrawingDragMove,
        onDrawingDragEnd,
      }),
    );

    container.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 100, clientY: 100 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 112, clientY: 104 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 112, clientY: 104 }));

    expect(onPlotTap).not.toHaveBeenCalled();
    expect(onDrawingDragStart).toHaveBeenCalledWith(100, 100, 'mouse');
    expect(onDrawingDragMove).toHaveBeenCalledWith(112, 104, 'mouse');
    expect(onDrawingDragEnd).toHaveBeenCalledWith('mouse');

    manager.dispose();
  });

  it('routes measure-style mouse drags through pending start, move, and end', () => {
    const container = createContainer();
    const onPlotTap = vi.fn(() => PLOT_TAP_DRAWING_TOOL);
    const onDrawingDragPending = vi.fn(() => true);
    const onDrawingDragStart = vi.fn(() => true);
    const onDrawingDragMove = vi.fn(() => true);
    const onDrawingDragEnd = vi.fn();
    const onPan = vi.fn();
    const manager = new EventManager(
      container,
      createCallbacks({
        onPlotTap,
        onDrawingDragPending,
        onDrawingDragStart,
        onDrawingDragMove,
        onDrawingDragEnd,
        onViewportChangeInternal: onPan,
      }),
    );

    container.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 100, clientY: 100 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 140, clientY: 120 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 140, clientY: 120 }));

    expect(onPlotTap).not.toHaveBeenCalled();
    expect(onDrawingDragPending).toHaveBeenCalledWith(100, 100, 'mouse');
    expect(onDrawingDragStart).toHaveBeenCalledWith(100, 100, 'mouse');
    expect(onDrawingDragMove).toHaveBeenCalledWith(140, 120, 'mouse');
    expect(onDrawingDragEnd).toHaveBeenCalledWith('mouse');
    expect(onPan).not.toHaveBeenCalled();

    manager.dispose();
  });

  it('stands the crosshair down and shows the cursor where the plot hover finds a pointer layer', () => {
    const rafCallbacks: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      rafCallbacks.push(callback);
      return rafCallbacks.length;
    });
    const flushRafFrame = () => {
      for (const callback of rafCallbacks.splice(0)) {
        callback(0);
      }
    };
    const container = createContainer();
    const onCrossHairVisibilityChange = vi.fn();
    const onCursorChange = vi.fn();
    let hover: PlotHover = { pointer: false, cursor: 'crosshair' };
    const resolvePlotHover = vi.fn(() => hover);
    const manager = new EventManager(
      container,
      createCallbacks({
        resolvePlotHover,
        onCrossHairVisibilityChange,
        onCursorChange,
      }),
    );

    container.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 100, clientY: 100 }));
    flushRafFrame();
    expect(manager.getCrosshair().visible).toBe(true);
    expect(onCursorChange).toHaveBeenLastCalledWith('crosshair');

    hover = { pointer: true, cursor: 'grab' };
    // Several moves inside one frame resolve once, at the frame's point.
    container.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 110, clientY: 105 }));
    container.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 120, clientY: 110 }));
    resolvePlotHover.mockClear();
    flushRafFrame();
    expect(resolvePlotHover).toHaveBeenCalledOnce();
    expect(resolvePlotHover).toHaveBeenCalledWith(120, 110);
    expect(manager.getCrosshair().visible).toBe(false);
    expect(onCrossHairVisibilityChange).toHaveBeenLastCalledWith(false);
    expect(onCursorChange).toHaveBeenLastCalledWith('grab');

    hover = { pointer: false, cursor: 'crosshair' };
    container.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 140, clientY: 120 }));
    flushRafFrame();
    expect(manager.getCrosshair().visible).toBe(true);
    expect(onCrossHairVisibilityChange).toHaveBeenLastCalledWith(true);
    expect(onCursorChange).toHaveBeenLastCalledWith('crosshair');

    // Chrome is resolved before the plot: the price axis never asks the layer engine.
    resolvePlotHover.mockClear();
    container.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 770, clientY: 120 }));
    flushRafFrame();
    expect(resolvePlotHover).not.toHaveBeenCalled();
    expect(onCursorChange).toHaveBeenLastCalledWith('ns-resize');

    manager.dispose();
  });

  it('hands the layer engine only clicks no element took', () => {
    const container = createContainer();
    const onPlotTap = vi.fn(() => PLOT_TAP_CANVAS);
    let overInteractive = true;
    const manager = new EventManager(
      container,
      createCallbacks({
        isOverInteractiveElement: () => overInteractive,
        onPlotTap,
      }),
    );

    container.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 100, clientY: 100 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 100, clientY: 100 }));
    expect(onPlotTap).not.toHaveBeenCalled();

    overInteractive = false;
    container.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 120, clientY: 120 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 120, clientY: 120 }));
    expect(onPlotTap).toHaveBeenCalledTimes(1);

    manager.dispose();
  });

  // TEAL-272: a trade line's axis tag takes hover over the price axis, which is how a label
  // covered by another at the same price is brought on top on web.
  it('reports pointer moves over the price axis for axis-tag hover, and only there', () => {
    const rafCallbacks: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      rafCallbacks.push(callback);
      return rafCallbacks.length;
    });
    const flushRafFrame = () => {
      for (const callback of rafCallbacks.splice(0)) callback(0);
    };
    const container = createContainer();
    const onPriceAxisHover = vi.fn();
    const manager = new EventManager(container, createCallbacks({ onPriceAxisHover }));

    container.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 400, clientY: 200 }));
    flushRafFrame();
    expect(onPriceAxisHover).not.toHaveBeenCalled();

    container.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 770, clientY: 210 }));
    flushRafFrame();
    expect(onPriceAxisHover).toHaveBeenCalledWith(770, 210);

    manager.dispose();
  });

  // Chrome the crosshair draws follows the cursor, so standing down for it hides
  // the crosshair, which takes the chrome away, which brings both back next move
  // - a flip per mousemove. It stays interactive, so a press on it cannot start
  // a pan; it just may not decide whether the crosshair is up.
  it('keeps the crosshair up over chrome it draws itself', () => {
    const rafCallbacks: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      rafCallbacks.push(callback);
      return rafCallbacks.length;
    });
    const flushRafFrame = () => {
      for (const callback of rafCallbacks.splice(0)) {
        callback(0);
      }
    };
    const container = createContainer();
    let crosshairDrawn = false;
    const manager = new EventManager(
      container,
      createCallbacks({
        // The + button exists to be hit only once the crosshair has drawn it.
        resolvePlotHover: () => ({ pointer: crosshairDrawn, cursor: 'pointer' }),
        isOverCrosshairChrome: () => crosshairDrawn,
        onCrossHairVisibilityChange: (visible: boolean) => {
          crosshairDrawn = visible;
        },
      }),
    );

    const visibility: boolean[] = [];
    for (const clientX of [100, 101, 102, 103]) {
      container.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX, clientY: 100 }));
      flushRafFrame();
      visibility.push(manager.getCrosshair().visible);
    }

    expect(visibility).toEqual([true, true, true, true]);

    manager.dispose();
  });

  it('keeps the crosshair visible and moving during canvas pan drag', () => {
    const rafCallbacks: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      rafCallbacks.push(callback);
      return rafCallbacks.length;
    });
    const flushRafFrame = () => {
      const callbacks = rafCallbacks.splice(0);
      expect(callbacks.length).toBeGreaterThan(0);
      for (const callback of callbacks) {
        callback(0);
      }
    };
    const container = createContainer();
    const onCrossHairMoved = vi.fn();
    const onCrossHairVisibilityChange = vi.fn();
    const onCrosshairRender = vi.fn();
    const getPaneAtY = vi.fn(() => ({ paneId: 'main', yMin: 0, yMax: 100, paneHeight: 556 }));
    const manager = new EventManager(
      container,
      createCallbacks({
        getPaneAtY,
        onCrossHairMoved,
        onCrossHairVisibilityChange,
        onCrosshairRender,
      }),
    );

    container.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 100, clientY: 100 }));
    flushRafFrame();
    expect(onCrossHairMoved).toHaveBeenCalledOnce();
    expect(onCrossHairVisibilityChange).toHaveBeenLastCalledWith(true);

    container.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 100, clientY: 100 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 140, clientY: 120 }));
    flushRafFrame();

    expect(onCrossHairVisibilityChange).not.toHaveBeenCalledWith(false);
    expect(onCrossHairMoved).toHaveBeenCalledTimes(2);
    expect(onCrossHairMoved).toHaveBeenLastCalledWith(140, 120, { constrainedPlacement: false });
    expect(manager.getCrosshair()).toEqual({ visible: true, x: 140, y: 120 });
    expect(onCrosshairRender).toHaveBeenCalledTimes(2);

    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 760, clientY: 120 }));
    flushRafFrame();
    expect(onCrossHairVisibilityChange).not.toHaveBeenCalledWith(false);
    expect(manager.getCrosshair()).toEqual({ visible: true, x: 739, y: 120 });
    expect(onCrosshairRender).toHaveBeenCalledTimes(3);

    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 140, clientY: 120 }));
    manager.dispose();
  });

  it('passes pen pointer pressure through pending drawing drags', () => {
    const container = createContainer();
    const onPlotTap = vi.fn(() => PLOT_TAP_DRAWING_TOOL);
    const onDrawingDragPending = vi.fn(() => true);
    const onDrawingDragStart = vi.fn(() => true);
    const onDrawingDragMove = vi.fn(() => true);
    const onDrawingDragEnd = vi.fn();
    const manager = new EventManager(
      container,
      createCallbacks({
        onPlotTap,
        onDrawingDragPending,
        onDrawingDragStart,
        onDrawingDragMove,
        onDrawingDragEnd,
      }),
    );

    dispatchPointerEvent(container, 'pointerdown', { clientX: 100, clientY: 100, pressure: 0.2 });
    dispatchPointerEvent(window, 'pointermove', { clientX: 112, clientY: 104, pressure: 0.7 });
    dispatchPointerEvent(window, 'pointerup', { clientX: 112, clientY: 104, pressure: 0.9 });

    expect(onPlotTap).not.toHaveBeenCalled();
    expect(onDrawingDragPending).toHaveBeenCalledWith(100, 100, 'mouse', { pressure: 0.2 });
    expect(onDrawingDragStart).toHaveBeenCalledWith(100, 100, 'mouse', { pressure: 0.2 });
    expect(onDrawingDragMove).toHaveBeenCalledWith(112, 104, 'mouse', { pressure: 0.7 });
    expect(onDrawingDragEnd).toHaveBeenCalledWith('mouse');

    manager.dispose();
  });

  it('cancels active mouse drawing drags on Escape without ending them', () => {
    const container = createContainer();
    const onPlotTap = vi.fn(() => PLOT_TAP_DRAWING_TOOL);
    const onDrawingDragPending = vi.fn(() => true);
    const onDrawingDragStart = vi.fn(() => true);
    const onDrawingDragMove = vi.fn(() => true);
    const onDrawingDragEnd = vi.fn();
    const onDrawingDragCancel = vi.fn();
    const manager = new EventManager(
      container,
      createCallbacks({
        onPlotTap,
        onDrawingDragPending,
        onDrawingDragStart,
        onDrawingDragMove,
        onDrawingDragEnd,
        onDrawingDragCancel,
      }),
    );

    container.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 100, clientY: 100 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 112, clientY: 104 }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 112, clientY: 104 }));

    expect(onPlotTap).not.toHaveBeenCalled();
    expect(onDrawingDragStart).toHaveBeenCalledWith(100, 100, 'mouse');
    expect(onDrawingDragMove).toHaveBeenCalledWith(112, 104, 'mouse');
    expect(onDrawingDragCancel).toHaveBeenCalledOnce();
    expect(onDrawingDragCancel).toHaveBeenCalledWith('mouse');
    expect(onDrawingDragEnd).not.toHaveBeenCalled();

    manager.dispose();
  });

  it('cancels active mouse drawing drags on window blur without ending them', () => {
    const container = createContainer();
    const onPlotTap = vi.fn(() => PLOT_TAP_DRAWING_TOOL);
    const onDrawingDragPending = vi.fn(() => true);
    const onDrawingDragStart = vi.fn(() => true);
    const onDrawingDragMove = vi.fn(() => true);
    const onDrawingDragEnd = vi.fn();
    const onDrawingDragCancel = vi.fn();
    const onMouseUp = vi.fn();
    const manager = new EventManager(
      container,
      createCallbacks({
        onPlotTap,
        onDrawingDragPending,
        onDrawingDragStart,
        onDrawingDragMove,
        onDrawingDragEnd,
        onDrawingDragCancel,
        onMouseUp,
      }),
    );

    container.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 100, clientY: 100 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 124, clientY: 112 }));
    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 124, clientY: 112 }));

    expect(onPlotTap).not.toHaveBeenCalled();
    expect(onDrawingDragStart).toHaveBeenCalledWith(100, 100, 'mouse');
    expect(onDrawingDragMove).toHaveBeenCalledWith(124, 112, 'mouse');
    expect(onDrawingDragCancel).toHaveBeenCalledOnce();
    expect(onDrawingDragCancel).toHaveBeenCalledWith('mouse');
    expect(onDrawingDragEnd).not.toHaveBeenCalled();
    expect(onMouseUp).toHaveBeenCalledOnce();

    manager.dispose();
  });

  // TEAL-1436: tapping a drawing only selects it, however the press ends.
  it.each(
    ['touch', 'pen'].flatMap((by) =>
      ['pending', 'started'].flatMap((drag) => ['pointerup', 'pointercancel', 'blur', 'Escape'].map((end) => [by, drag, end])),
    ),
  )('keeps a %s press on a drawing to the drawing (%s, %s)', (pointerType, drag, end) => {
    const container = createContainer();
    const onMouseDown = vi.fn();
    const onMouseUp = vi.fn();
    const onDrawingDragPending = vi.fn(() => drag === 'pending');
    const manager = new EventManager(
      container,
      createCallbacks({
        onDrawingDragPending,
        onDrawingDragStart: () => true,
        onDrawingDragMove: () => true,
        onMouseDown,
        onMouseUp,
      }),
    );
    for (const x of [100, 140]) {
      dispatchPointerEvent(container, 'pointerdown', { pointerType, clientX: 100, clientY: 100 });
      dispatchPointerEvent(window, 'pointermove', { pointerType, clientX: x, clientY: 100 });
      if (end === 'blur') window.dispatchEvent(new Event('blur'));
      else if (end === 'Escape') container.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      else dispatchPointerEvent(window, end, { pointerType, clientX: x, clientY: 100 });
      dispatchPointerEvent(window, 'pointerup', { pointerType, clientX: x, clientY: 100 });
    }
    expect(onDrawingDragPending).toHaveBeenCalledTimes(2);
    expect(onMouseDown).not.toHaveBeenCalled();
    expect(onMouseUp).not.toHaveBeenCalled();
    manager.dispose();
  });

  it.each(['mouseup', 'blur', 'Escape'])('pairs every mouse press on a drawing with one release (%s)', (end) => {
    const container = createContainer();
    const calls: (string | undefined)[] = [];
    const releases = new Set<MouseEvent | undefined>();
    const manager = new EventManager(
      container,
      createCallbacks({
        onDrawingDragPending: () => true,
        onMouseDown: () => calls.push('down'),
        onMouseUp: (event) => {
          calls.push('up');
          releases.add(event);
        },
      }),
    );
    const at = { bubbles: true, button: 0, clientX: 100, clientY: 100 };
    for (let press = 0; press < 2; press += 1) {
      container.dispatchEvent(new MouseEvent('mousedown', at));
      if (end === 'blur') window.dispatchEvent(new Event('blur'));
      if (end === 'Escape') container.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      window.dispatchEvent(new MouseEvent('mouseup', at));
    }
    expect(calls).toEqual(['down', 'up', 'down', 'up']);
    if (end === 'mouseup') expect(releases.size).toBe(2);
    manager.dispose();
  });

  describe('mouse buttons', () => {
    const setup = (overrides: Partial<EventManagerCallbacks> = {}) => {
      const container = createContainer();
      const calls: string[] = [];
      const manager = new EventManager(
        container,
        createCallbacks({
          onMouseDown: () => calls.push('down'),
          onMouseUp: (event) => calls.push(`up ${event?.button}`),
          ...overrides,
        }),
      );
      const send = (type: string, button: number, buttons: number, x = 100) => {
        const event = new MouseEvent(type, { bubbles: true, cancelable: true, button, buttons, clientX: x, clientY: 100 });
        (type === 'mouseup' ? window : container).dispatchEvent(event);
      };
      return { calls, manager, send, container };
    };

    it.each([
      ['middle', 1, 4],
      ['right', 2, 2],
      ['pen eraser', 5, 32],
    ])('counts only a main button press as a click on the chart (%s)', (_name, button, buttons) => {
      const onContextMenu = vi.fn();
      const { calls, manager, send, container } = setup({ onContextMenu });
      send('mousedown', button, buttons);
      send('mouseup', button, 0);
      expect(calls).toEqual([]);
      if (button === 2) {
        container.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, button, clientX: 100, clientY: 100 }));
        expect(onContextMenu).toHaveBeenCalledOnce();
      }
      send('mousedown', 0, 1);
      send('mouseup', 0, 0);
      expect(calls).toEqual(['down', 'up 0']);
      manager.dispose();
    });

    // [event, button, buttons] in the order a browser sends them; `up 0` belongs to the last main release.
    type Sent = [type: string, button: number, buttons: number];
    const MAIN_DOWN: Sent = ['mousedown', 0, 1];
    it.each<[string, Sent[], Sent[]]>([
      ['joins and leaves', [MAIN_DOWN, ['mousedown', 2, 3], ['mouseup', 2, 1]], [['mouseup', 0, 0]]],
      ['joins and stays', [MAIN_DOWN, ['mousedown', 2, 3]], [['mouseup', 0, 2], ['mouseup', 2, 0]]],
      ['was there first and leaves', [['mousedown', 2, 2], ['mousedown', 0, 3], ['mouseup', 2, 1]], [['mouseup', 0, 0]]],
      ['was there first and stays', [['mousedown', 2, 2], ['mousedown', 0, 3]], [['mouseup', 0, 2], ['mouseup', 2, 0]]],
    ])('ends a main button press with its own release when another button %s', (_name, held, released) => {
      const { calls, manager, send } = setup();
      held.forEach((event) => send(...event));
      expect(calls).toEqual(['down']);
      expect(manager.getIsDragging()).toBe(true);
      released.forEach((event) => send(...event));
      expect(calls).toEqual(['down', 'up 0']);
      expect(manager.getIsDragging()).toBe(false);
      manager.dispose();
    });

    it.each(['pending', 'started'])('goes on with a drawing drag when another button joins it (%s)', (drag) => {
      const onDrawingDragMove = vi.fn(() => true);
      const onDrawingDragEnd = vi.fn();
      const onViewportChangeInternal = vi.fn();
      const { manager, send } = setup({
        onDrawingDragPending: () => drag === 'pending',
        onDrawingDragStart: () => true,
        onDrawingDragMove,
        onDrawingDragEnd,
        onViewportChangeInternal,
      });
      const move = (x: number, buttons: number) =>
        window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons, clientX: x, clientY: 100 }));
      send('mousedown', 0, 1);
      move(120, 1);
      send('mousedown', 2, 3, 120);
      move(140, 3);
      send('mouseup', 2, 1, 140);
      expect(onDrawingDragEnd).not.toHaveBeenCalled();
      move(160, 1);
      send('mouseup', 0, 0, 160);
      expect(onDrawingDragMove).toHaveBeenLastCalledWith(160, 100, 'mouse');
      expect(onDrawingDragEnd).toHaveBeenCalledOnce();
      expect(onViewportChangeInternal).not.toHaveBeenCalled();
      manager.dispose();
    });

    it.each([
      ['a label', 0, 1, 50],
      ['the chart by the right button', 2, 2, 100],
    ])('starts afresh with a press on %s after an interrupted one', (_name, button, buttons, x) => {
      const { calls, manager, send } = setup({ holdsPlotPress: (at) => (at < 80 ? 'label' : null) });
      send('mousedown', 0, 1);
      send('mousedown', button, buttons, x);
      send('mouseup', button, 0, x);
      expect(calls).toEqual(['down']);
      manager.dispose();
    });
  });

  it('does not promote pending mouse drawing drags on window blur', () => {
    const container = createContainer();
    const onPlotTap = vi.fn(() => PLOT_TAP_DRAWING_TOOL);
    const onDrawingDragPending = vi.fn(() => true);
    const onDrawingDragStart = vi.fn(() => true);
    const onDrawingDragMove = vi.fn(() => true);
    const onDrawingDragEnd = vi.fn();
    const onDrawingDragCancel = vi.fn();
    const manager = new EventManager(
      container,
      createCallbacks({
        onPlotTap,
        onDrawingDragPending,
        onDrawingDragStart,
        onDrawingDragMove,
        onDrawingDragEnd,
        onDrawingDragCancel,
      }),
    );

    container.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 100, clientY: 100 }));
    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 100, clientY: 100 }));

    expect(onDrawingDragPending).toHaveBeenCalledWith(100, 100, 'mouse');
    expect(onPlotTap).not.toHaveBeenCalled();
    expect(onDrawingDragStart).not.toHaveBeenCalled();
    expect(onDrawingDragMove).not.toHaveBeenCalled();
    expect(onDrawingDragCancel).not.toHaveBeenCalled();
    expect(onDrawingDragEnd).not.toHaveBeenCalled();

    manager.dispose();
  });

  it('passes Shift placement constraints (without cloning) through pending mouse drags', () => {
    const container = createContainer();
    const onDrawingDragPending = vi.fn(() => true);
    const onDrawingDragStart = vi.fn(() => true);
    const onDrawingDragMove = vi.fn(() => true);
    const manager = new EventManager(
      container,
      createCallbacks({
        onDrawingDragPending,
        onDrawingDragStart,
        onDrawingDragMove,
        onDrawingDragEnd: vi.fn(),
      }),
    );

    container.dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 100, clientY: 100, shiftKey: true }),
    );
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 130, clientY: 110, shiftKey: true }));

    expect(onDrawingDragPending).toHaveBeenCalledWith(100, 100, 'mouse', { constrainedPlacement: true });
    expect(onDrawingDragStart).toHaveBeenCalledWith(100, 100, 'mouse', { constrainedPlacement: true });
    expect(onDrawingDragMove).toHaveBeenCalledWith(130, 110, 'mouse', { constrainedPlacement: true });

    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 130, clientY: 110 }));
    manager.dispose();
  });

  it.each([
    ['Alt', { altKey: true }],
    ['Ctrl', { ctrlKey: true }],
    ['Meta', { metaKey: true }],
  ])('clones via %s-mouse-drag without constraining placement', (_label, modifier) => {
    const container = createContainer();
    const onDrawingDragPending = vi.fn(() => true);
    const onDrawingDragStart = vi.fn(() => true);
    const onDrawingDragMove = vi.fn(() => true);
    const manager = new EventManager(
      container,
      createCallbacks({ onDrawingDragPending, onDrawingDragStart, onDrawingDragMove, onDrawingDragEnd: vi.fn() }),
    );

    container.dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 100, clientY: 100, ...modifier }),
    );
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 130, clientY: 110, ...modifier }));

    expect(onDrawingDragPending).toHaveBeenCalledWith(100, 100, 'mouse', { duplicateOnDrag: true });
    expect(onDrawingDragStart).toHaveBeenCalledWith(100, 100, 'mouse', { duplicateOnDrag: true });
    expect(onDrawingDragMove).toHaveBeenCalledWith(130, 110, 'mouse', { duplicateOnDrag: true });

    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 130, clientY: 110 }));
    manager.dispose();
  });

  it('clones via Alt-pointer-drag (touch-pen pointer path)', () => {
    const container = createContainer();
    const onDrawingDragPending = vi.fn(() => true);
    const onDrawingDragStart = vi.fn(() => true);
    const onDrawingDragMove = vi.fn(() => true);
    const manager = new EventManager(
      container,
      createCallbacks({ onDrawingDragPending, onDrawingDragStart, onDrawingDragMove, onDrawingDragEnd: vi.fn() }),
    );

    dispatchPointerEvent(container, 'pointerdown', {
      clientX: 100,
      clientY: 100,
      pointerType: 'pen',
      altKey: true,
      pressure: 0,
    });
    dispatchPointerEvent(window, 'pointermove', {
      clientX: 130,
      clientY: 110,
      pointerType: 'pen',
      altKey: true,
      pressure: 0,
    });

    // PointerEvent carries a default pressure of 0, which the drag options surface.
    expect(onDrawingDragPending).toHaveBeenCalledWith(100, 100, 'mouse', { duplicateOnDrag: true, pressure: 0 });

    dispatchPointerEvent(window, 'pointerup', { clientX: 130, clientY: 110, pointerType: 'pen', pressure: 0 });
    manager.dispose();
  });

  it('lets Shift win over a clone modifier: Shift+Alt-drag constrains without cloning', () => {
    const container = createContainer();
    const onDrawingDragPending = vi.fn(() => true);
    const manager = new EventManager(
      container,
      createCallbacks({ onDrawingDragPending, onDrawingDragStart: vi.fn(() => true), onDrawingDragEnd: vi.fn() }),
    );

    container.dispatchEvent(
      new MouseEvent('mousedown', {
        bubbles: true,
        button: 0,
        clientX: 100,
        clientY: 100,
        shiftKey: true,
        altKey: true,
      }),
    );

    expect(onDrawingDragPending).toHaveBeenCalledWith(100, 100, 'mouse', { constrainedPlacement: true });

    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 100, clientY: 100 }));
    manager.dispose();
  });

  it('promotes pending drawing drags on mouseup when no move frame was processed', () => {
    const container = createContainer();
    const onPlotTap = vi.fn(() => PLOT_TAP_DRAWING_TOOL);
    const onDrawingDragPending = vi.fn(() => true);
    const onDrawingDragStart = vi.fn(() => true);
    const onDrawingDragMove = vi.fn(() => true);
    const onDrawingDragEnd = vi.fn();
    const manager = new EventManager(
      container,
      createCallbacks({
        onPlotTap,
        onDrawingDragPending,
        onDrawingDragStart,
        onDrawingDragMove,
        onDrawingDragEnd,
      }),
    );

    container.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 100, clientY: 100 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 130, clientY: 110 }));

    expect(onPlotTap).not.toHaveBeenCalled();
    expect(onDrawingDragStart).toHaveBeenCalledOnce();
    expect(onDrawingDragStart).toHaveBeenCalledWith(100, 100, 'mouse');
    expect(onDrawingDragMove).toHaveBeenCalledOnce();
    expect(onDrawingDragMove).toHaveBeenCalledWith(130, 110, 'mouse');
    expect(onDrawingDragEnd).toHaveBeenCalledOnce();
    expect(onDrawingDragEnd).toHaveBeenCalledWith('mouse');

    manager.dispose();
  });

  it('promotes pending touch drawing drags after movement without firing tap input', () => {
    const container = createContainer();
    const onPlotTap = vi.fn(() => PLOT_TAP_DRAWING_TOOL);
    const onDrawingDragPending = vi.fn(() => true);
    const onDrawingDragStart = vi.fn(() => true);
    const onDrawingDragMove = vi.fn(() => true);
    const onDrawingDragEnd = vi.fn();
    const manager = new EventManager(
      container,
      createCallbacks({
        onPlotTap,
        onDrawingDragPending,
        onDrawingDragStart,
        onDrawingDragMove,
        onDrawingDragEnd,
      }),
    );

    const startTouch = createTouch(container, { clientX: 100, clientY: 100, force: 0.25 });
    const moveTouch = createTouch(container, { clientX: 130, clientY: 110, force: 0.75 });
    dispatchTouchEvent(container, 'touchstart', [startTouch], [startTouch]);
    dispatchTouchEvent(container, 'touchmove', [moveTouch], [moveTouch]);
    dispatchTouchEvent(container, 'touchend', [], [moveTouch]);

    expect(onPlotTap).not.toHaveBeenCalled();
    expect(onDrawingDragStart).toHaveBeenCalledOnce();
    expect(onDrawingDragStart).toHaveBeenCalledWith(100, 100, 'touch', { pressure: 0.25 });
    expect(onDrawingDragMove).toHaveBeenCalledOnce();
    expect(onDrawingDragMove).toHaveBeenCalledWith(130, 110, 'touch', { pressure: 0.75 });
    expect(onDrawingDragEnd).toHaveBeenCalledOnce();
    expect(onDrawingDragEnd).toHaveBeenCalledWith('touch');

    manager.dispose();
  });

  it('keeps below-threshold pending touch movement as tap input', () => {
    const container = createContainer();
    const onPlotTap = vi.fn(() => PLOT_TAP_DRAWING_TOOL);
    const onDrawingDragPending = vi.fn(() => true);
    const onDrawingDragStart = vi.fn(() => true);
    const onDrawingDragMove = vi.fn(() => true);
    const onDrawingDragEnd = vi.fn();
    const manager = new EventManager(
      container,
      createCallbacks({
        onPlotTap,
        onDrawingDragPending,
        onDrawingDragStart,
        onDrawingDragMove,
        onDrawingDragEnd,
      }),
    );

    const startTouch = createTouch(container, { clientX: 100, clientY: 100 });
    const moveTouch = createTouch(container, { clientX: 104, clientY: 105 });
    dispatchTouchEvent(container, 'touchstart', [startTouch], [startTouch]);
    dispatchTouchEvent(container, 'touchmove', [moveTouch], [moveTouch]);
    dispatchTouchEvent(container, 'touchend', [], [moveTouch]);

    expect(onDrawingDragPending).toHaveBeenCalledWith(100, 100, 'touch', { pressure: 1 });
    expect(onDrawingDragStart).not.toHaveBeenCalled();
    expect(onDrawingDragMove).not.toHaveBeenCalled();
    expect(onDrawingDragEnd).not.toHaveBeenCalled();
    expect(onPlotTap).toHaveBeenCalledWith(100, 100, 'touch', undefined);

    manager.dispose();
  });

  it('promotes pending touch drawing drags on touchend when the move frame has not run', () => {
    const rafCallbacks: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      rafCallbacks.push(callback);
      return rafCallbacks.length;
    });

    const container = createContainer();
    const onPlotTap = vi.fn(() => PLOT_TAP_DRAWING_TOOL);
    const onDrawingDragPending = vi.fn(() => true);
    const onDrawingDragStart = vi.fn(() => true);
    const onDrawingDragMove = vi.fn(() => true);
    const onDrawingDragEnd = vi.fn();
    const manager = new EventManager(
      container,
      createCallbacks({
        onPlotTap,
        onDrawingDragPending,
        onDrawingDragStart,
        onDrawingDragMove,
        onDrawingDragEnd,
      }),
    );

    const startTouch = createTouch(container, { clientX: 100, clientY: 100 });
    const moveTouch = createTouch(container, { clientX: 130, clientY: 110 });
    dispatchTouchEvent(container, 'touchstart', [startTouch], [startTouch]);
    dispatchTouchEvent(container, 'touchmove', [moveTouch], [moveTouch]);
    dispatchTouchEvent(container, 'touchend', [], [moveTouch]);

    expect(onPlotTap).not.toHaveBeenCalled();
    expect(onDrawingDragStart).toHaveBeenCalledOnce();
    expect(onDrawingDragStart).toHaveBeenCalledWith(100, 100, 'touch', { pressure: 1 });
    expect(onDrawingDragMove).toHaveBeenCalledOnce();
    expect(onDrawingDragMove).toHaveBeenCalledWith(130, 110, 'touch', { pressure: 1 });
    expect(onDrawingDragEnd).toHaveBeenCalledOnce();
    expect(onDrawingDragEnd).toHaveBeenCalledWith('touch');

    for (const callback of rafCallbacks) {
      callback(0);
    }
    expect(onDrawingDragStart).toHaveBeenCalledOnce();
    expect(onDrawingDragMove).toHaveBeenCalledOnce();

    manager.dispose();
  });

  describe('a release before the last move frame (TEAL-855)', () => {
    let frames: FrameRequestCallback[] = [];
    function flushFrames(): void {
      const pending = frames;
      frames = [];
      for (const callback of pending) callback(0);
    }

    beforeEach(() => {
      frames = [];
      vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
    });

    function mountDrawingDrag() {
      const container = createContainer();
      const calls: string[] = [];
      const onDrawingDragMove = vi.fn((x: number, y: number) => {
        calls.push(`move ${x},${y}`);
        return true;
      });
      const manager = new EventManager(
        container,
        createCallbacks({
          onPlotTap: vi.fn(() => PLOT_TAP_DRAWING_TOOL),
          onDrawingDragPending: vi.fn(() => true),
          onDrawingDragStart: vi.fn(() => true),
          onDrawingDragMove,
          onDrawingDragEnd: vi.fn(() => calls.push('end')),
        }),
      );
      return { container, calls, onDrawingDragMove, manager };
    }

    it('ends a mouse drag at the release point', () => {
      const { container, calls, manager } = mountDrawingDrag();
      container.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 300, clientY: 300 }));
      window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 340, clientY: 280 }));
      flushFrames();
      window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 500, clientY: 180 }));
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 500, clientY: 180 }));
      flushFrames();

      expect(calls).toEqual(['move 340,280', 'move 500,180', 'end']);
      manager.dispose();
    });

    it('ends a pen drag at the release point', () => {
      const { container, calls, manager } = mountDrawingDrag();
      dispatchPointerEvent(container, 'pointerdown', { clientX: 300, clientY: 300 });
      dispatchPointerEvent(window, 'pointermove', { clientX: 340, clientY: 280 });
      flushFrames();
      dispatchPointerEvent(window, 'pointermove', { clientX: 500, clientY: 180 });
      dispatchPointerEvent(window, 'pointerup', { clientX: 500, clientY: 180 });
      flushFrames();

      expect(calls).toEqual(['move 340,280', 'move 500,180', 'end']);
      manager.dispose();
    });

    it('ends a touch drag at the release point', () => {
      const { container, calls, manager } = mountDrawingDrag();
      const start = createTouch(container, { clientX: 300, clientY: 300 });
      const first = createTouch(container, { clientX: 340, clientY: 280 });
      const last = createTouch(container, { clientX: 500, clientY: 180 });
      dispatchTouchEvent(container, 'touchstart', [start], [start]);
      dispatchTouchEvent(container, 'touchmove', [first], [first]);
      flushFrames();
      dispatchTouchEvent(container, 'touchmove', [last], [last]);
      dispatchTouchEvent(container, 'touchend', [], [last]);
      flushFrames();

      expect(calls).toEqual(['move 340,280', 'move 500,180', 'end']);
      manager.dispose();
    });

    it('does not repeat a move whose frame already ran', () => {
      const { container, calls, manager } = mountDrawingDrag();
      container.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 300, clientY: 300 }));
      window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 500, clientY: 180 }));
      flushFrames();
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 500, clientY: 180 }));
      flushFrames();

      expect(calls).toEqual(['move 500,180', 'end']);
      manager.dispose();
    });
  });

  it('lets drawing input preserve or release touch double-tap edit routing', () => {
    vi.useFakeTimers();
    const container = createContainer();
    const getPaneAtY = vi.fn(() => ({ paneId: 'main', yMin: 0, yMax: 100, paneHeight: 600 }));
    const onPaneDoubleClick = vi.fn();
    const onPlotTap = vi
      .fn()
      .mockReturnValueOnce(PLOT_TAP_DRAWING_TOOL)
      .mockReturnValueOnce(PLOT_TAP_DRAWING_TOOL)
      .mockReturnValueOnce(PLOT_TAP_DRAWING)
      .mockReturnValueOnce(PLOT_TAP_DRAWING);
    const manager = new EventManager(
      container,
      createCallbacks({
        getPaneAtY,
        onPlotTap,
        onPaneDoubleClick,
      }),
    );

    const firstTouch = createTouch(container, { clientX: 100, clientY: 100 });
    vi.setSystemTime(1_000);
    dispatchTouchEvent(container, 'touchstart', [firstTouch], [firstTouch]);
    dispatchTouchEvent(container, 'touchend', [], [firstTouch]);
    vi.setSystemTime(1_100);
    dispatchTouchEvent(container, 'touchstart', [firstTouch], [firstTouch]);
    dispatchTouchEvent(container, 'touchend', [], [firstTouch]);

    expect(onPlotTap).toHaveBeenCalledTimes(2);
    expect(onPaneDoubleClick).not.toHaveBeenCalled();

    const secondTouch = createTouch(container, { clientX: 120, clientY: 120 });
    vi.setSystemTime(2_000);
    dispatchTouchEvent(container, 'touchstart', [secondTouch], [secondTouch]);
    dispatchTouchEvent(container, 'touchend', [], [secondTouch]);
    vi.setSystemTime(2_100);
    dispatchTouchEvent(container, 'touchstart', [secondTouch], [secondTouch]);
    dispatchTouchEvent(container, 'touchend', [], [secondTouch]);

    expect(onPlotTap).toHaveBeenCalledTimes(4);
    expect(onPaneDoubleClick).toHaveBeenCalledOnce();
    expect(onPaneDoubleClick).toHaveBeenCalledWith('main', { x: 120, y: 120 }, 'touch');

    manager.dispose();
  });

  it('does not promote pending touch drawing drags on touchcancel', () => {
    const rafCallbacks: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      rafCallbacks.push(callback);
      return rafCallbacks.length;
    });

    const container = createContainer();
    const onPlotTap = vi.fn(() => PLOT_TAP_DRAWING_TOOL);
    const onDrawingDragPending = vi.fn(() => true);
    const onDrawingDragStart = vi.fn(() => true);
    const onDrawingDragMove = vi.fn(() => true);
    const onDrawingDragEnd = vi.fn();
    const manager = new EventManager(
      container,
      createCallbacks({
        onPlotTap,
        onDrawingDragPending,
        onDrawingDragStart,
        onDrawingDragMove,
        onDrawingDragEnd,
      }),
    );

    const startTouch = createTouch(container, { clientX: 100, clientY: 100 });
    const moveTouch = createTouch(container, { clientX: 130, clientY: 110 });
    dispatchTouchEvent(container, 'touchstart', [startTouch], [startTouch]);
    dispatchTouchEvent(container, 'touchmove', [moveTouch], [moveTouch]);
    dispatchTouchEvent(container, 'touchcancel', [], [moveTouch]);

    expect(onPlotTap).not.toHaveBeenCalled();
    expect(onDrawingDragStart).not.toHaveBeenCalled();
    expect(onDrawingDragMove).not.toHaveBeenCalled();
    expect(onDrawingDragEnd).not.toHaveBeenCalled();

    for (const callback of rafCallbacks) {
      callback(0);
    }
    expect(onDrawingDragStart).not.toHaveBeenCalled();
    expect(onDrawingDragMove).not.toHaveBeenCalled();

    manager.dispose();
  });

  it('cancels active touch drawing drags on touchcancel without ending them', () => {
    const container = createContainer();
    const onPlotTap = vi.fn(() => PLOT_TAP_DRAWING_TOOL);
    const onDrawingDragPending = vi.fn(() => true);
    const onDrawingDragStart = vi.fn(() => true);
    const onDrawingDragMove = vi.fn(() => true);
    const onDrawingDragEnd = vi.fn();
    const onDrawingDragCancel = vi.fn();
    const manager = new EventManager(
      container,
      createCallbacks({
        onPlotTap,
        onDrawingDragPending,
        onDrawingDragStart,
        onDrawingDragMove,
        onDrawingDragEnd,
        onDrawingDragCancel,
      }),
    );

    const startTouch = createTouch(container, { clientX: 100, clientY: 100 });
    const moveTouch = createTouch(container, { clientX: 130, clientY: 110 });
    dispatchTouchEvent(container, 'touchstart', [startTouch], [startTouch]);
    dispatchTouchEvent(container, 'touchmove', [moveTouch], [moveTouch]);
    dispatchTouchEvent(container, 'touchcancel', [], [moveTouch]);

    expect(onPlotTap).not.toHaveBeenCalled();
    expect(onDrawingDragStart).toHaveBeenCalledWith(100, 100, 'touch', { pressure: 1 });
    expect(onDrawingDragMove).toHaveBeenCalledWith(130, 110, 'touch', { pressure: 1 });
    expect(onDrawingDragCancel).toHaveBeenCalledOnce();
    expect(onDrawingDragCancel).toHaveBeenCalledWith('touch');
    expect(onDrawingDragEnd).not.toHaveBeenCalled();

    manager.dispose();
  });

  it('routes measure-style touchcancel through pending start, move, and cancel', () => {
    const container = createContainer();
    const onPlotTap = vi.fn(() => PLOT_TAP_DRAWING_TOOL);
    const onDrawingDragPending = vi.fn(() => true);
    const onDrawingDragStart = vi.fn(() => true);
    const onDrawingDragMove = vi.fn(() => true);
    const onDrawingDragEnd = vi.fn();
    const onDrawingDragCancel = vi.fn();
    const manager = new EventManager(
      container,
      createCallbacks({
        onPlotTap,
        onDrawingDragPending,
        onDrawingDragStart,
        onDrawingDragMove,
        onDrawingDragEnd,
        onDrawingDragCancel,
      }),
    );

    const startTouch = createTouch(container, { clientX: 100, clientY: 100, force: 0.2 });
    const moveTouch = createTouch(container, { clientX: 140, clientY: 120, force: 0.8 });
    dispatchTouchEvent(container, 'touchstart', [startTouch], [startTouch]);
    dispatchTouchEvent(container, 'touchmove', [moveTouch], [moveTouch]);
    dispatchTouchEvent(container, 'touchcancel', [], [moveTouch]);

    expect(onPlotTap).not.toHaveBeenCalled();
    expect(onDrawingDragPending).toHaveBeenCalledWith(100, 100, 'touch', { pressure: 0.2 });
    expect(onDrawingDragStart).toHaveBeenCalledWith(100, 100, 'touch', { pressure: 0.2 });
    expect(onDrawingDragMove).toHaveBeenCalledWith(140, 120, 'touch', { pressure: 0.8 });
    expect(onDrawingDragCancel).toHaveBeenCalledWith('touch');
    expect(onDrawingDragEnd).not.toHaveBeenCalled();

    manager.dispose();
  });

  it('clamps web time-axis zoom to the shared minimum candle width', () => {
    const rafCallbacks: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      rafCallbacks.push(callback);
      return rafCallbacks.length;
    });

    const container = createContainer();
    let viewport = { startTime: 99_201, endTime: 100_000, priceMin: 0, priceMax: 100 };
    const onViewportChange = vi.fn((nextViewport: typeof viewport) => {
      viewport = nextViewport;
    });
    const onRequestMoreBars = vi.fn();
    const manager = new EventManager(
      container,
      createCallbacks({
        getViewport: () => viewport,
        getDimensions: () => ({
          width: 16,
          height: 600,
          priceAxisWidth: 8,
          timeAxisHeight: 24,
          topMargin: 20,
          leftMargin: 0,
        }),
        getIntervalMs: () => 100,
        onViewportChange,
        onRequestMoreBars,
      }),
    );

    const event = new Event('wheel', { bubbles: true, cancelable: true }) as WheelEvent;
    Object.defineProperties(event, {
      deltaX: { value: 0 },
      deltaY: { value: 10_000 },
    });
    container.dispatchEvent(event);
    rafCallbacks.shift()?.(0);

    // Plot is width 16 less the 8px price axis, one bar per minimum bar width,
    // 100ms per bar, anchored to the right edge. The start sits just inside the
    // cap so one wheel step overshoots it and still pans left into more history.
    const maxRange = Math.floor((16 - 8) / DEFAULT_MIN_VISIBLE_BAR_WIDTH_PX) * 100;
    const clamped = { startTime: 100_000 - maxRange, endTime: 100_000, priceMin: 0, priceMax: 100 };

    expect(onViewportChange).toHaveBeenCalledOnce();
    expect(onViewportChange).toHaveBeenCalledWith(clamped);
    expect(onRequestMoreBars).toHaveBeenCalledWith('left', { viewport: clamped });

    manager.dispose();
  });

  it('scales web price-axis drags smoothly in visual price density', () => {
    const rafCallbacks: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      rafCallbacks.push(callback);
      return rafCallbacks.length;
    });
    const flushRaf = () => {
      while (rafCallbacks.length > 0) {
        rafCallbacks.shift()?.(0);
      }
    };

    const container = createContainer();
    const nextViewports: Viewport[] = [];
    const manager = new EventManager(
      container,
      createCallbacks({
        getViewport: () => ({ startTime: 0, endTime: 100, priceMin: 0, priceMax: 100 }),
        getPaneAtY: () => ({ paneId: 'main', yMin: 0, yMax: 100, paneHeight: 556 }),
        onViewportChange: (nextViewport) => {
          nextViewports.push(nextViewport);
        },
      }),
    );

    container.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 780, clientY: 100 }));
    flushRaf();
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, button: 0, clientX: 780, clientY: 50 }));
    flushRaf();
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, button: 0, clientX: 780, clientY: 0 }));
    flushRaf();

    expect(nextViewports).toHaveLength(2);

    const startDensity = 556 / 100;
    const firstDensity = 556 / (nextViewports[0].priceMax - nextViewports[0].priceMin);
    const secondDensity = 556 / (nextViewports[1].priceMax - nextViewports[1].priceMin);

    expect(firstDensity / startDensity).toBeCloseTo(Math.exp(0.25));
    expect(secondDensity / firstDensity).toBeCloseTo(Math.exp(0.25));

    manager.dispose();
  });

  it('anchors web price-axis drags to the clicked price', () => {
    const rafCallbacks: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      rafCallbacks.push(callback);
      return rafCallbacks.length;
    });
    const flushRaf = () => {
      while (rafCallbacks.length > 0) {
        rafCallbacks.shift()?.(0);
      }
    };

    const container = createContainer();
    const nextViewports: Viewport[] = [];
    const manager = new EventManager(
      container,
      createCallbacks({
        getPriceFromY: () => 80,
        getPaneAtY: () => ({ paneId: 'main', yMin: 0, yMax: 100, paneHeight: 556 }),
        onViewportChange: (nextViewport) => {
          nextViewports.push(nextViewport);
        },
      }),
    );

    container.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 780, clientY: 100 }));
    flushRaf();
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, button: 0, clientX: 780, clientY: 50 }));
    flushRaf();

    expect(nextViewports).toHaveLength(1);
    const next = nextViewports[0];
    const originalAnchorRatio = (80 - 0) / 100;
    const nextAnchorRatio = (80 - next.priceMin) / (next.priceMax - next.priceMin);
    expect(nextAnchorRatio).toBeCloseTo(originalAnchorRatio);

    manager.dispose();
  });

  it('moves an indicator pane through its own values while time pans for everyone', () => {
    // A drag inside an indicator pane is two independent components: the
    // horizontal one slides time across every pane, the vertical one belongs to
    // that pane alone. The vertical half used to be dropped entirely, so an
    // indicator pane could not be moved through its own values at all.
    const rafCallbacks: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      rafCallbacks.push(callback);
      return rafCallbacks.length;
    });
    const flushRafFrame = () => {
      for (const callback of rafCallbacks.splice(0)) callback(0);
    };

    const container = createContainer();
    const onPaneYRangeChange = vi.fn();
    const onAutoScaleDisabled = vi.fn();
    const onViewportChangeInternal = vi.fn();
    const manager = new EventManager(
      container,
      createCallbacks({
        getPaneAtY: (y: number) =>
          y > 400
            ? { paneId: 'pane_1', yMin: 0, yMax: 100, paneHeight: 100 }
            : { paneId: 'main', yMin: 0, yMax: 100, paneHeight: 400 },
        onPaneYRangeChange,
        onAutoScaleDisabled,
        onViewportChangeInternal,
      }),
    );

    container.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 400, clientY: 450 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 380, clientY: 460 }));
    flushRafFrame();

    const viewport = onViewportChangeInternal.mock.calls.at(-1)?.[0];
    expect(viewport.startTime).not.toBe(0);

    expect(onPaneYRangeChange).toHaveBeenCalled();
    const [paneId, yMin, yMax] = onPaneYRangeChange.mock.calls.at(-1)!;
    expect(paneId).toBe('pane_1');
    expect(yMax - yMin).toBeCloseTo(100, 6);
    expect(yMin).toBeGreaterThan(0);
    expect(onAutoScaleDisabled).toHaveBeenCalledWith('pane_1');

    manager.dispose();
    vi.unstubAllGlobals();
  });

  it('falls back to the full pane stack, top bar included, when the pane reports no height', () => {
    // Panes are laid out from y=0 under the transparent top bar, so the fallback is
    // height - timeAxisHeight (600 - 24), never also less topMargin.
    const rafCallbacks: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      rafCallbacks.push(callback);
      return rafCallbacks.length;
    });
    const flushRafFrame = () => {
      for (const callback of rafCallbacks.splice(0)) callback(0);
    };

    const container = createContainer();
    const onViewportChangeInternal = vi.fn();
    const manager = new EventManager(
      container,
      createCallbacks({
        getPaneAtY: () => ({ paneId: 'main', yMin: 0, yMax: 100, paneHeight: 0 }),
        onViewportChangeInternal,
      }),
    );

    container.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 400, clientY: 200 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 400, clientY: 272 }));
    flushRafFrame();

    const viewport = onViewportChangeInternal.mock.calls.at(-1)?.[0];
    expect(viewport.priceMin).toBeCloseTo((72 * 100) / 576, 9);
    expect(viewport.priceMax).toBeCloseTo(100 + (72 * 100) / 576, 9);

    manager.dispose();
    vi.unstubAllGlobals();
  });

  it('does not pin an indicator pane when the pan is purely sideways', () => {
    const rafCallbacks: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      rafCallbacks.push(callback);
      return rafCallbacks.length;
    });
    const flushRafFrame = () => {
      for (const callback of rafCallbacks.splice(0)) callback(0);
    };

    const container = createContainer();
    const onPaneYRangeChange = vi.fn();
    const onAutoScaleDisabled = vi.fn();
    const manager = new EventManager(
      container,
      createCallbacks({
        getPaneAtY: () => ({ paneId: 'pane_1', yMin: 0, yMax: 100, paneHeight: 100 }),
        onPaneYRangeChange,
        onAutoScaleDisabled,
        onViewportChangeInternal: vi.fn(),
      }),
    );

    container.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 400, clientY: 450 }));
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 360, clientY: 450 }));
    flushRafFrame();

    expect(onPaneYRangeChange).not.toHaveBeenCalled();
    expect(onAutoScaleDisabled).not.toHaveBeenCalled();

    manager.dispose();
    vi.unstubAllGlobals();
  });
});

describe.each([320, 375])('EventManager touch intent at %ipx', (width) => {
  let manager: EventManager;
  let frames: Map<number, FrameRequestCallback>;
  let nextFrame: number;

  beforeEach(() => {
    vi.useFakeTimers();
    frames = new Map();
    nextFrame = 0;
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.set(++nextFrame, callback);
      return nextFrame;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  });

  afterEach(() => {
    manager?.dispose();
    clearChartStoreCache();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  function setup(overrides: Partial<EventManagerCallbacks> = {}) {
    const container = createContainer(width);
    const onViewportChangeInternal = vi.fn();
    const onViewportChange = vi.fn();
    const onPlotTap = vi.fn();
    const onContextMenu = vi.fn();
    const onCrossHairMoved = vi.fn();
    const callbacks = createCallbacks({
      getDimensions: () => ({
        width,
        height: 600,
        priceAxisWidth: 60,
        timeAxisHeight: 24,
        topMargin: 20,
        leftMargin: 0,
      }),
      getPaneAtY: () => ({ paneId: 'main', yMin: 0, yMax: 100, paneHeight: 576 }),
      onViewportChangeInternal,
      onViewportChange,
      onPlotTap,
      onContextMenu,
      onCrossHairMoved,
      ...overrides,
    });
    manager = new EventManager(container, callbacks);
    const touch = (x: number, y: number, identifier = 1) =>
      createTouch(container, { clientX: x, clientY: y, identifier });
    const flush = () => {
      const pending = [...frames.values()];
      frames.clear();
      for (const callback of pending) callback(0);
    };
    return {
      container,
      touch,
      flush,
      onViewportChangeInternal,
      onViewportChange,
      onPlotTap,
      onContextMenu,
      onCrossHairMoved,
    };
  }

  it('leaves a single-finger start and sub-threshold movement available to the page', () => {
    const { container, touch, flush, onViewportChangeInternal } = setup();
    expect(dispatchTouchEvent(container, 'touchstart', [touch(100, 100)]).defaultPrevented).toBe(false);
    expect(dispatchTouchEvent(container, 'touchmove', [touch(104, 102)]).defaultPrevented).toBe(false);
    flush();
    expect(onViewportChangeInternal).not.toHaveBeenCalled();
  });

  it.each([
    [-2, 40],
    [3, -40],
    [20, 30],
    [20, 20],
  ])('yields vertical/diagonal intent (%i,%i) for the whole gesture', (dx, dy) => {
    const {
      container,
      touch,
      flush,
      onViewportChangeInternal,
      onViewportChange,
      onPlotTap,
      onContextMenu,
      onCrossHairMoved,
    } = setup();
    dispatchTouchEvent(container, 'touchstart', [touch(100, 100)]);
    expect(dispatchTouchEvent(container, 'touchmove', [touch(100 + dx, 100 + dy)]).defaultPrevented).toBe(false);
    flush();
    // Later horizontal drift must not steal an already-scrolling page.
    expect(dispatchTouchEvent(container, 'touchmove', [touch(200, 120)]).defaultPrevented).toBe(false);
    flush();
    vi.advanceTimersByTime(600);
    expect(dispatchTouchEvent(container, 'touchend', [], [touch(200, 120)]).defaultPrevented).toBe(false);
    expect(onViewportChangeInternal).not.toHaveBeenCalled();
    expect(onViewportChange).not.toHaveBeenCalled();
    expect(onPlotTap).not.toHaveBeenCalled();
    expect(onContextMenu).not.toHaveBeenCalled();
    expect(onCrossHairMoved).not.toHaveBeenCalled();
  });

  it('claims horizontal pan synchronously before its RAF viewport update', () => {
    const { container, touch, flush, onViewportChangeInternal, onViewportChange } = setup();
    dispatchTouchEvent(container, 'touchstart', [touch(100, 100)]);
    expect(dispatchTouchEvent(container, 'touchmove', [touch(130, 103)]).defaultPrevented).toBe(true);
    expect(onViewportChangeInternal).not.toHaveBeenCalled();
    flush();
    expect(onViewportChangeInternal).toHaveBeenCalledWith(expect.objectContaining({ startTime: expect.any(Number) }));
    expect(onViewportChangeInternal.mock.calls[0][0].startTime).not.toBe(0);
    expect(dispatchTouchEvent(container, 'touchmove', [touch(132, 180)]).defaultPrevented).toBe(true);
    flush();
    dispatchTouchEvent(container, 'touchend', [], [touch(132, 180)]);
    expect(onViewportChange).toHaveBeenCalledOnce();
  });

  it('preserves two-finger pinch and releases ownership for the next vertical swipe', () => {
    const { container, touch, flush, onViewportChangeInternal } = setup();
    dispatchTouchEvent(container, 'touchstart', [touch(80, 100)]);
    expect(
      dispatchTouchEvent(container, 'touchstart', [touch(80, 100), touch(180, 100, 2)], [touch(180, 100, 2)])
        .defaultPrevented,
    ).toBe(true);
    expect(dispatchTouchEvent(container, 'touchmove', [touch(60, 100), touch(200, 100, 2)]).defaultPrevented).toBe(
      true,
    );
    flush();
    expect(onViewportChangeInternal).toHaveBeenCalledOnce();
    const viewport = onViewportChangeInternal.mock.calls[0][0];
    expect(viewport.endTime - viewport.startTime).toBeLessThan(100);
    dispatchTouchEvent(container, 'touchend', [], [touch(60, 100), touch(200, 100, 2)]);
    onViewportChangeInternal.mockClear();
    dispatchTouchEvent(container, 'touchstart', [touch(100, 100)]);
    expect(dispatchTouchEvent(container, 'touchmove', [touch(102, 140)]).defaultPrevented).toBe(false);
    flush();
    expect(onViewportChangeInternal).not.toHaveBeenCalled();
  });

  // TEAL-690 (CodeRabbit on #1647): a held label press stops a pan, never a pinch or its long press.
  describe('a touch held on a label Konva does not drag', () => {
    const onLabel = (x: number) => x < 120;
    const heldLabel = (x: number) => (onLabel(x) ? 'label' : null);

    it('pinches when a second finger joins', () => {
      const { container, touch, flush, onViewportChangeInternal } = setup({ holdsPlotPress: heldLabel });
      dispatchTouchEvent(container, 'touchstart', [touch(80, 100)]);
      dispatchTouchEvent(container, 'touchstart', [touch(80, 100), touch(180, 100, 2)], [touch(180, 100, 2)]);
      dispatchTouchEvent(container, 'touchmove', [touch(60, 100), touch(200, 100, 2)]);
      flush();
      expect(onViewportChangeInternal).toHaveBeenCalledOnce();
      const viewport = onViewportChangeInternal.mock.calls[0][0];
      expect(viewport.endTime - viewport.startTime).toBeLessThan(100);
    });

    it('cancels a passive held touch so the browser cannot synthesize a mouse tap', () => {
      const { container, touch, onPlotTap } = setup({ holdsPlotPress: heldLabel });
      expect(dispatchTouchEvent(container, 'touchstart', [touch(80, 100)]).defaultPrevented).toBe(true);
      dispatchTouchEvent(container, 'touchend', [], [touch(80, 100)]);
      expect(onPlotTap).toHaveBeenCalledOnce();
    });

    it.each([false, true])('keeps Konva ownership after moving off the label (%s)', (moveOff) => {
      const { container, touch, flush, onViewportChangeInternal, onContextMenu } = setup({
        holdsPlotPress: heldLabel,
        isOverInteractiveElement: onLabel,
      });
      dispatchTouchEvent(container, 'touchstart', [touch(80, 100)]);
      vi.advanceTimersByTime(520);
      expect(onContextMenu).not.toHaveBeenCalled();
      const x = moveOff ? 140 : 80;
      dispatchTouchEvent(container, 'touchmove', [touch(x, 100)]);
      dispatchTouchEvent(container, 'touchstart', [touch(x, 100), touch(200, 100, 2)], [touch(200, 100, 2)]);
      dispatchTouchEvent(container, 'touchmove', [touch(x - 20, 100), touch(220, 100, 2)]);
      flush();
      expect(onViewportChangeInternal).not.toHaveBeenCalled();
      expect(onContextMenu).not.toHaveBeenCalled();
      dispatchTouchEvent(container, 'touchend', [], [touch(x, 100), touch(220, 100, 2)]);
      dispatchTouchEvent(container, 'touchstart', [touch(140, 100)]);
      dispatchTouchEvent(container, 'touchstart', [touch(140, 100), touch(240, 100, 2)], [touch(240, 100, 2)]);
      dispatchTouchEvent(container, 'touchmove', [touch(130, 100), touch(250, 100, 2)]);
      flush();
      expect(onViewportChangeInternal).toHaveBeenCalledOnce();
    });

    it('does not pinch when the second finger lands on a Konva control', () => {
      const { container, touch, flush, onViewportChangeInternal } = setup({ isOverInteractiveElement: onLabel });
      dispatchTouchEvent(container, 'touchstart', [touch(140, 100)]);
      dispatchTouchEvent(container, 'touchstart', [touch(140, 100), touch(80, 100, 2)], [touch(80, 100, 2)]);
      dispatchTouchEvent(container, 'touchmove', [touch(160, 100), touch(60, 100, 2)]);
      flush();
      expect(onViewportChangeInternal).not.toHaveBeenCalled();
    });

    it('settles an existing pan after a second finger takes a Konva control', () => {
      const { container, touch, flush, onViewportChange, onViewportChangeInternal } = setup({ isOverInteractiveElement: onLabel });
      dispatchTouchEvent(container, 'touchstart', [touch(140, 100)]);
      dispatchTouchEvent(container, 'touchmove', [touch(160, 100)]);
      flush();
      expect(manager.getIsDragging()).toBe(true);
      dispatchTouchEvent(container, 'touchstart', [touch(160, 100), touch(80, 100, 2)], [touch(80, 100, 2)]);
      onViewportChangeInternal.mockClear();
      dispatchTouchEvent(container, 'touchmove', [touch(180, 100), touch(60, 100, 2)]);
      flush();
      expect(onViewportChangeInternal).not.toHaveBeenCalled();
      dispatchTouchEvent(container, 'touchend', [], [touch(180, 100), touch(60, 100, 2)]);
      expect(manager.getIsDragging()).toBe(false);
      expect(manager.isViewportGestureActive()).toBe(false);
      expect(onViewportChange).toHaveBeenCalledOnce();
    });

    it('clears the double-tap record when a held touch travels', () => {
      const onPaneDoubleClick = vi.fn();
      const { container, touch } = setup({ holdsPlotPress: heldLabel, onPaneDoubleClick });
      dispatchTouchEvent(container, 'touchstart', [touch(150, 100)]);
      dispatchTouchEvent(container, 'touchend', [], [touch(150, 100)]);
      dispatchTouchEvent(container, 'touchstart', [touch(80, 100)]);
      dispatchTouchEvent(container, 'touchmove', [touch(84, 100)]);
      dispatchTouchEvent(container, 'touchend', [], [touch(84, 100)]);
      dispatchTouchEvent(container, 'touchstart', [touch(150, 100)]);
      dispatchTouchEvent(container, 'touchend', [], [touch(150, 100)]);
      expect(onPaneDoubleClick).not.toHaveBeenCalled();
    });

    it('still pans nothing on one finger', () => {
      const { container, touch, flush, onViewportChangeInternal } = setup({ holdsPlotPress: heldLabel });
      dispatchTouchEvent(container, 'touchstart', [touch(80, 100)]);
      dispatchTouchEvent(container, 'touchmove', [touch(30, 102)]);
      flush();
      expect(onViewportChangeInternal).not.toHaveBeenCalled();
    });

    it('opens the context menu on a long press, and its release is no tap', () => {
      const { container, touch, onContextMenu, onPlotTap } = setup({ holdsPlotPress: heldLabel });
      dispatchTouchEvent(container, 'touchstart', [touch(80, 100)]);
      vi.advanceTimersByTime(520);
      expect(onContextMenu).toHaveBeenCalledOnce();
      dispatchTouchEvent(container, 'touchend', [], [touch(80, 100)]);
      expect(onPlotTap).not.toHaveBeenCalled();
    });

    it('opens no menu once the finger has moved', () => {
      const { container, touch, onContextMenu } = setup({ holdsPlotPress: heldLabel });
      dispatchTouchEvent(container, 'touchstart', [touch(80, 100)]);
      dispatchTouchEvent(container, 'touchmove', [touch(80, 120)]);
      vi.advanceTimersByTime(520);
      expect(onContextMenu).not.toHaveBeenCalled();
    });
  });

  // AGT-416: a pinch moves the chart through the internal callback only, so its release
  // must publish the settled window, or the widget's next write snaps the zoom back.
  it.each([
    ['both fingers lift', [] as number[]],
    ['one finger stays down', [1]],
  ])('publishes the pinched viewport when the pinch ends (%s)', (_, remaining) => {
    const { container, touch, flush, onViewportChange } = setup();
    dispatchTouchEvent(container, 'touchstart', [touch(80, 100)]);
    dispatchTouchEvent(container, 'touchstart', [touch(80, 100), touch(180, 100, 2)], [touch(180, 100, 2)]);
    dispatchTouchEvent(container, 'touchmove', [touch(60, 100), touch(200, 100, 2)]);
    flush();
    const still = remaining.map(() => touch(60, 100));
    dispatchTouchEvent(container, 'touchend', still, still.length ? [touch(200, 100, 2)] : [touch(60, 100), touch(200, 100, 2)]);
    expect(onViewportChange).toHaveBeenCalledOnce();
  });

  it('does not mutate the chart after the browser owns a non-cancelable first move', () => {
    const { container, touch, flush, onViewportChangeInternal } = setup();
    dispatchTouchEvent(container, 'touchstart', [touch(100, 100)]);
    dispatchTouchEvent(container, 'touchmove', [touch(140, 102)], undefined, false);
    flush();
    expect(onViewportChangeInternal).not.toHaveBeenCalled();
  });

  it('clears page intent on cancellation so the next horizontal pan works', () => {
    const { container, touch, flush, onViewportChangeInternal } = setup();
    dispatchTouchEvent(container, 'touchstart', [touch(100, 100)]);
    dispatchTouchEvent(container, 'touchmove', [touch(102, 140)]);
    flush();
    expect(dispatchTouchEvent(container, 'touchcancel', [], [touch(102, 140)]).defaultPrevented).toBe(false);
    dispatchTouchEvent(container, 'touchstart', [touch(100, 100)]);
    expect(dispatchTouchEvent(container, 'touchmove', [touch(140, 102)]).defaultPrevented).toBe(true);
    flush();
    expect(onViewportChangeInternal).toHaveBeenCalledOnce();
  });

  it('preserves a tap, then allows a vertical swipe with its crosshair locked', () => {
    const { container, touch, flush, onPlotTap, onCrossHairMoved } = setup();
    dispatchTouchEvent(container, 'touchstart', [touch(100, 100)]);
    expect(dispatchTouchEvent(container, 'touchend', [], [touch(100, 100)]).defaultPrevented).toBe(true);
    expect(onPlotTap).toHaveBeenCalledOnce();
    onCrossHairMoved.mockClear();
    dispatchTouchEvent(container, 'touchstart', [touch(100, 100)]);
    expect(dispatchTouchEvent(container, 'touchmove', [touch(101, 140)]).defaultPrevented).toBe(false);
    flush();
    expect(onCrossHairMoved).not.toHaveBeenCalled();
  });

  it.each(['pendingDrawing', 'drawing'] as const)(
    'keeps extra fingers claimed during %s without starting pinch',
    (mode) => {
      const onDrawingDragMove = vi.fn();
      const { container, touch, flush, onViewportChangeInternal } = setup({
        onDrawingDragPending: () => mode === 'pendingDrawing',
        onDrawingDragStart: () => mode === 'drawing',
        onDrawingDragMove,
        isOverInteractiveElement: (x) => x > 150,
      });
      dispatchTouchEvent(container, 'touchstart', [touch(80, 100)]);
      const secondStart = dispatchTouchEvent(
        container,
        'touchstart',
        [touch(80, 100), touch(180, 100, 2)],
        [touch(180, 100, 2)],
      );
      const secondMove = dispatchTouchEvent(container, 'touchmove', [touch(60, 100), touch(200, 100, 2)]);
      expect({ startCanceled: secondStart.defaultPrevented, moveCanceled: secondMove.defaultPrevented }).toEqual({
        startCanceled: true,
        moveCanceled: true,
      });
      flush();
      expect(onViewportChangeInternal).not.toHaveBeenCalled();
      expect(onDrawingDragMove).not.toHaveBeenCalled();
    },
  );

  it('retains explicitly hit-tested price-axis zoom', () => {
    const { container, touch, flush, onViewportChangeInternal } = setup();
    dispatchTouchEvent(container, 'touchstart', [touch(width - 20, 100)]);
    expect(dispatchTouchEvent(container, 'touchmove', [touch(width - 20, 140)]).defaultPrevented).toBe(true);
    flush();
    expect(onViewportChangeInternal).toHaveBeenCalledOnce();
  });

  it('does not steal a page-owned swipe when a second finger arrives', () => {
    const { container, touch, flush, onViewportChangeInternal } = setup();
    dispatchTouchEvent(container, 'touchstart', [touch(80, 100)]);
    dispatchTouchEvent(container, 'touchmove', [touch(82, 140)]);
    expect(
      dispatchTouchEvent(container, 'touchstart', [touch(82, 140), touch(180, 140, 2)], [touch(180, 140, 2)])
        .defaultPrevented,
    ).toBe(false);
    expect(dispatchTouchEvent(container, 'touchmove', [touch(60, 140), touch(200, 140, 2)]).defaultPrevented).toBe(
      false,
    );
    flush();
    expect(onViewportChangeInternal).not.toHaveBeenCalled();
  });

  it('leaves interactive overlay touches uncanceled and does not pan them', () => {
    const { container, touch, flush, onViewportChangeInternal } = setup({ isOverInteractiveElement: () => true });
    expect(dispatchTouchEvent(container, 'touchstart', [touch(100, 100)]).defaultPrevented).toBe(false);
    expect(dispatchTouchEvent(container, 'touchmove', [touch(140, 100)]).defaultPrevented).toBe(false);
    flush();
    expect(dispatchTouchEvent(container, 'touchend', [], [touch(140, 100)]).defaultPrevented).toBe(false);
    expect(onViewportChangeInternal).not.toHaveBeenCalled();
  });

  it('retires a queued chart move before the next page-owned gesture', () => {
    const { container, touch, flush, onViewportChangeInternal } = setup();
    dispatchTouchEvent(container, 'touchstart', [touch(100, 100)]);
    dispatchTouchEvent(container, 'touchmove', [touch(140, 100)]);
    dispatchTouchEvent(container, 'touchend', [], [touch(140, 100)]);
    dispatchTouchEvent(container, 'touchstart', [touch(100, 100)]);
    dispatchTouchEvent(container, 'touchmove', [touch(100, 140)]);
    flush();
    expect(onViewportChangeInternal).not.toHaveBeenCalled();
  });

  it('keeps touchmove non-passive so claimed gestures can cancel browser defaults', () => {
    const listener = vi.spyOn(HTMLElement.prototype, 'addEventListener');
    setup();
    expect(listener).toHaveBeenCalledWith('touchmove', expect.any(Function), { capture: true, passive: false });
  });
});

describe('EventManager trading-line context menu', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  function rightClick(container: HTMLElement, clientX: number, clientY: number) {
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX, clientY });
    container.dispatchEvent(event);
    return event;
  }

  it('offers the raw point first and suppresses the chart menu when a line claims it', () => {
    const container = createContainer();
    const onContextMenu = vi.fn();
    const onTradingLineContextMenu = vi.fn(() => true);
    // A snap that moves the point proves the line sees where the pointer really is.
    const manager = new EventManager(
      container,
      createCallbacks({ onContextMenu, onTradingLineContextMenu, snapCrosshairPoint: (x) => ({ x, y: 999 }) }),
    );

    expect(rightClick(container, 120, 240).defaultPrevented).toBe(true);
    expect(onTradingLineContextMenu).toHaveBeenCalledWith(120, 240, 120, 240);
    expect(onContextMenu).not.toHaveBeenCalled();
    manager.dispose();
  });

  it('falls through to the chart menu when no line claims it', () => {
    const container = createContainer();
    const onContextMenu = vi.fn();
    const manager = new EventManager(
      container,
      createCallbacks({ onContextMenu, onTradingLineContextMenu: () => false }),
    );

    rightClick(container, 120, 240);
    expect(onContextMenu).toHaveBeenCalledTimes(1);
    manager.dispose();
  });

  it('passes the raw menu anchor and keeps snapped time and price', () => {
    const container = createContainer();
    const onContextMenu = vi.fn();
    const manager = new EventManager(
      container,
      createCallbacks({
        onContextMenu,
        snapCrosshairPoint: () => ({ x: 175, y: 225 }),
        getTimeFromX: (x) => x * 100,
        getPriceFromY: (y) => y / 10,
      }),
    );

    rightClick(container, 120, 240);

    expect(onContextMenu).toHaveBeenCalledWith(120, 240, 22.5, 17500, { x: 120, y: 240 });
    manager.dispose();
  });
});

describe('EventManager time-axis scale drag (TEAL-849)', () => {
  // The default callbacks: an 800 x 600 chart, 60 px price axis, 24 px time axis, time 0..100.
  const TIME_AXIS_Y = 590;
  let frames: FrameRequestCallback[] = [];
  const flushFrames = () => {
    while (frames.length > 0) frames.shift()?.(0);
  };

  beforeEach(() => {
    frames = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  function setup(overrides: Partial<EventManagerCallbacks> = {}) {
    const container = createContainer();
    let viewport: Viewport = { startTime: 0, endTime: 100, priceMin: 0, priceMax: 100 };
    const onViewportChangeInternal = vi.fn((next: Viewport) => {
      viewport = next;
    });
    const onViewportChange = vi.fn((next: Viewport) => {
      viewport = next;
    });
    const onRequestMoreBars = vi.fn();
    const onCursorChange = vi.fn();
    const callbacks = createCallbacks({
      getViewport: () => viewport,
      getPaneAtY: (y) => (y < 576 ? { paneId: 'main', yMin: 0, yMax: 100, paneHeight: 576 } : null),
      onViewportChangeInternal,
      onViewportChange,
      onRequestMoreBars,
      onCursorChange,
      ...overrides,
    });
    const manager = new EventManager(container, callbacks);
    return {
      container,
      manager,
      onViewportChangeInternal,
      onViewportChange,
      onRequestMoreBars,
      onCursorChange,
      viewport: () => viewport,
    };
  }

  function mouseDrag(container: HTMLElement, from: { x: number; y: number }, toX: number, toY = from.y): void {
    container.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: from.x, clientY: from.y }));
    flushFrames();
    window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: toX, clientY: toY }));
    flushFrames();
  }

  function release(x: number, y = TIME_AXIS_Y): void {
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: x, clientY: y }));
    flushFrames();
  }

  /** Time at `x` under the default projection: the time axis spans the full 800 px width. */
  const timeAtX = (viewport: Viewport, x: number) =>
    viewport.startTime + (x / 800) * (viewport.endTime - viewport.startTime);

  it('compresses bars on a drag to the right, holding the right edge and the time under the pointer', () => {
    const { container, manager, onViewportChangeInternal, onViewportChange, viewport } = setup();
    const timeUnderPress = timeAtX(viewport(), 400);

    mouseDrag(container, { x: 400, y: TIME_AXIS_Y }, 500);

    expect(onViewportChangeInternal).toHaveBeenCalled();
    expect(onViewportChange).not.toHaveBeenCalled();
    const dragged = viewport();
    expect(dragged.endTime).toBe(100);
    expect(dragged.endTime - dragged.startTime).toBeCloseTo((100 * 400) / 300, 9);
    expect(timeAtX(dragged, 500)).toBeCloseTo(timeUnderPress, 9);

    release(500);
    expect(onViewportChange).toHaveBeenCalledOnce();
    expect(onViewportChange.mock.calls[0][0]).toEqual(dragged);
    manager.dispose();
  });

  it('stretches bars on a drag to the left, holding the right edge and the time under the pointer', () => {
    const { container, manager, onRequestMoreBars, viewport } = setup();
    const timeUnderPress = timeAtX(viewport(), 400);

    mouseDrag(container, { x: 400, y: TIME_AXIS_Y }, 200);

    const dragged = viewport();
    expect(dragged.endTime).toBe(100);
    expect(dragged.endTime - dragged.startTime).toBeCloseTo((100 * 400) / 600, 9);
    expect(timeAtX(dragged, 200)).toBeCloseTo(timeUnderPress, 9);
    expect(dragged.priceMin).toBe(0);
    expect(dragged.priceMax).toBe(100);
    expect(onRequestMoreBars).not.toHaveBeenCalled();

    release(200);
    manager.dispose();
  });

  it('caps compression at the minimum bar width and asks for the history it reveals', () => {
    const { container, manager, onRequestMoreBars, viewport } = setup({ getIntervalMs: () => 1 });

    // Plot width 800 - 60 holds at most 740 one-millisecond bars at the minimum bar width.
    mouseDrag(container, { x: 100, y: TIME_AXIS_Y }, 739);

    const maxRange = Math.floor(740 / DEFAULT_MIN_VISIBLE_BAR_WIDTH_PX);
    expect(viewport()).toEqual({ startTime: 100 - maxRange, endTime: 100, priceMin: 0, priceMax: 100 });
    expect(onRequestMoreBars).toHaveBeenCalledWith('left', { viewport: viewport() });

    release(739);
    manager.dispose();
  });

  it('shows ew-resize over the time axis and while dragging it, and a crosshair over the plot', () => {
    const { container, manager, onCursorChange } = setup();

    container.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 300, clientY: TIME_AXIS_Y }));
    flushFrames();
    expect(onCursorChange).toHaveBeenLastCalledWith('ew-resize');

    container.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 300, clientY: 300 }));
    flushFrames();
    expect(onCursorChange).toHaveBeenLastCalledWith('crosshair');

    mouseDrag(container, { x: 300, y: TIME_AXIS_Y }, 340);
    expect(onCursorChange).toHaveBeenLastCalledWith('ew-resize');
    expect(manager.getActiveCursor()).toBe('ew-resize');
    expect(manager.isViewportGestureActive()).toBe(true);

    release(340);
    expect(manager.getActiveCursor()).toBeNull();
    manager.dispose();
  });

  it('leaves a pan on the plot translating time without scaling it', () => {
    const { container, manager, viewport } = setup();

    mouseDrag(container, { x: 400, y: 300 }, 480, 300);

    const panned = viewport();
    expect(panned.endTime - panned.startTime).toBeCloseTo(100, 9);
    expect(panned.startTime).toBeCloseTo(-10, 9);
    expect(panned.endTime).toBeCloseTo(90, 9);

    release(480, 300);
    manager.dispose();
  });

  it('reports a double-click on the time axis, but not a drag', () => {
    const onTimeAxisDoubleClick = vi.fn();
    const onPlotTap = vi.fn(() => PLOT_TAP_CANVAS);
    const { container, manager } = setup({ onTimeAxisDoubleClick, onPlotTap });
    const click = () => {
      container.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 300, clientY: TIME_AXIS_Y }));
      release(300);
    };

    mouseDrag(container, { x: 300, y: TIME_AXIS_Y }, 360);
    release(360);
    click();
    expect(onTimeAxisDoubleClick).not.toHaveBeenCalled();

    click();
    expect(onTimeAxisDoubleClick).toHaveBeenCalledOnce();
    expect(onPlotTap).not.toHaveBeenCalled();
    manager.dispose();
  });

  it('scales on a one-finger drag along the time axis', () => {
    const { container, manager, onViewportChange, viewport } = setup();

    const start = createTouch(container, { clientX: 400, clientY: TIME_AXIS_Y });
    dispatchTouchEvent(container, 'touchstart', [start]);
    const moved = createTouch(container, { clientX: 500, clientY: TIME_AXIS_Y });
    dispatchTouchEvent(container, 'touchmove', [moved]);
    flushFrames();

    const dragged = viewport();
    expect(dragged.endTime).toBe(100);
    expect(dragged.endTime - dragged.startTime).toBeCloseTo((100 * 400) / 300, 9);

    dispatchTouchEvent(container, 'touchend', [], [moved]);
    expect(onViewportChange).toHaveBeenCalledWith(dragged);
    manager.dispose();
  });
});
