// @vitest-environment jsdom

import type { Canvas } from '@napi-rs/canvas';
import type Konva from 'konva';
import type { UnifiedPaneLayout } from '../types';

import { createCanvas } from '@napi-rs/canvas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DIRTY } from '../rendering/RenderScheduler';
import { clearChartStoreCache } from '../state/chartState';
import { getTealchartApiLineRenderSnapshot, TealchartApi } from '../TealchartApi';
import { ChartCore } from './ChartCore';

describe('web chart context menus', () => {
  const cores: ChartCore[] = [];
  const apis: TealchartApi[] = [];

  beforeEach(() => {
    vi.useFakeTimers();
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
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
      window.setTimeout(() => callback(0), 16),
    );
    vi.stubGlobal('cancelAnimationFrame', (id: number) => window.clearTimeout(id));
    vi.stubGlobal('devicePixelRatio', 1);
  });

  afterEach(() => {
    cores.splice(0).forEach((core) => core.dispose());
    apis.splice(0).forEach((api) => api.dispose());
    clearChartStoreCache();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  function harness({
    autoScale = true,
    settings = true,
    offset = { left: 0, top: 0 },
    scale = 1,
    layout,
    plotMenuSize,
  }: {
    autoScale?: boolean;
    settings?: boolean;
    offset?: { left: number; top: number };
    scale?: number;
    layout?: UnifiedPaneLayout;
    plotMenuSize?: { width: number; height: number };
  } = {}) {
    const container = document.createElement('div');
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (plotMenuSize && this.parentElement === document.body && this.textContent === 'Add alert') {
        return new DOMRect(0, 0, plotMenuSize.width, plotMenuSize.height);
      }
      if (!container.contains(this)) return new DOMRect();
      return new DOMRect(offset.left, offset.top, 800 * scale, 600 * scale);
    });
    document.body.appendChild(container);
    const autoScaleByPane = new Map<string, boolean>();
    const onAutoScaleDisabled = vi.fn((paneId: string) => autoScaleByPane.set(paneId, false));
    const onAutoScaleEnabled = vi.fn((paneId: string) => autoScaleByPane.set(paneId, true));
    const onOpenScaleSettings = vi.fn();
    const onResetViewport = vi.fn();
    const onContextMenu = vi.fn(() => [{ position: 'top' as const, text: 'Add alert', click: vi.fn() }]);
    const core = new ChartCore({
      container,
      width: 800,
      height: 600,
      isAutoScale: (paneId) => autoScaleByPane.get(paneId) ?? autoScale,
      onAutoScaleDisabled,
      onAutoScaleEnabled,
      onResetViewport,
      onOpenScaleSettings: settings ? onOpenScaleSettings : undefined,
      onContextMenu,
    });
    cores.push(core);
    if (layout) core.setUnifiedPaneLayout(layout);
    core.setBars([
      { time: 0, open: 50, high: 60, low: 40, close: 55, volume: 1 },
      { time: 60000, open: 55, high: 70, low: 45, close: 65, volume: 1 },
    ]);
    core.setViewport({ startTime: 0, endTime: 100000, priceMin: 0, priceMax: 200 });
    core.paint(DIRTY.FULL);
    const target = container.querySelector('.konvajs-content')!;
    const rightClick = (x: number, y: number) => {
      target.dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2 }),
      );
      vi.advanceTimersByTime(20);
    };
    const touch = (type: 'touchstart' | 'touchmove' | 'touchend', x: number, y: number) => {
      const point = { identifier: 1, clientX: x, clientY: y, target } as unknown as Touch;
      const touches = type === 'touchend' ? [] : [point];
      target.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches, changedTouches: [point] }));
    };
    const mouse = (type: 'mousedown' | 'mousemove' | 'mouseup', x: number, y: number) => {
      target.dispatchEvent(
        new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }),
      );
      vi.advanceTimersByTime(20);
    };
    const axisX = 800 - core.getPriceAxisWidth() / 2;
    const scaleMenu = () => document.querySelector<HTMLElement>('[role="menu"][aria-label="Price scale"]');
    const plotMenu = () =>
      [...document.querySelectorAll<HTMLElement>('body > div')].find((element) => element.textContent === 'Add alert');
    const item = (text: string) =>
      Array.from(scaleMenu()?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? []).find(
        (candidate) => candidate.textContent === text,
      );
    return {
      core,
      container,
      target,
      rightClick,
      touch,
      mouse,
      axisX,
      scaleMenu,
      plotMenu,
      item,
      onAutoScaleDisabled,
      onAutoScaleEnabled,
      onOpenScaleSettings,
      onResetViewport,
      onContextMenu,
    };
  }

  it('opens the price-scale menu, not the chart menu, on the axis', () => {
    const { rightClick, axisX, scaleMenu, item, onContextMenu } = harness();
    rightClick(axisX, 300);
    expect(scaleMenu()).not.toBeNull();
    expect(onContextMenu).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain('Add alert');
    const auto = item('Auto (fits data to screen)')!;
    expect(auto.getAttribute('role')).toBe('menuitemcheckbox');
    expect(auto.getAttribute('aria-checked')).toBe('true');
    expect(item('Reset price scale')).toBeDefined();
    expect(item('Settings…')).toBeDefined();
  });

  it('turns auto scale off for the pane under the pointer and keeps its range', () => {
    const { core, rightClick, axisX, scaleMenu, item, onAutoScaleDisabled, onAutoScaleEnabled } = harness();
    const before = core.getViewport();
    rightClick(axisX, 300);
    item('Auto (fits data to screen)')!.click();
    expect(onAutoScaleDisabled).toHaveBeenCalledWith('main');
    expect(onAutoScaleEnabled).not.toHaveBeenCalled();
    expect(core.getViewport()).toEqual(before);
    expect(scaleMenu()).toBeNull();

    rightClick(axisX, 300);
    expect(item('Auto (fits data to screen)')!.getAttribute('aria-checked')).toBe('false');
  });

  it('turns auto scale back on and fits the visible bars', () => {
    const { core, rightClick, axisX, item, onAutoScaleEnabled } = harness({ autoScale: false });
    rightClick(axisX, 300);
    expect(item('Auto (fits data to screen)')!.getAttribute('aria-checked')).toBe('false');
    item('Auto (fits data to screen)')!.click();
    expect(onAutoScaleEnabled).toHaveBeenCalledWith('main');
    const after = core.getViewport()!;
    expect(after.priceMin).toBeGreaterThan(0);
    expect(after.priceMax).toBeLessThan(200);
    expect(after.startTime).toBe(0);
    expect(after.endTime).toBe(100000);
  });

  it('resets the price scale without moving the time range', () => {
    const { core, rightClick, axisX, item, onAutoScaleEnabled, onResetViewport } = harness({ autoScale: false });
    rightClick(axisX, 300);
    item('Reset price scale')!.click();
    expect(onAutoScaleEnabled).toHaveBeenCalledWith('main');
    expect(onResetViewport).not.toHaveBeenCalled();
    const after = core.getViewport()!;
    expect(after.priceMax).toBeLessThan(200);
    expect(after.startTime).toBe(0);
    expect(after.endTime).toBe(100000);
  });

  it('opens chart settings from the menu, and leaves the item out without a settings modal', () => {
    const { rightClick, axisX, item, onOpenScaleSettings } = harness();
    rightClick(axisX, 300);
    item('Settings…')!.click();
    expect(onOpenScaleSettings).toHaveBeenCalledOnce();

    cores.splice(0).forEach((core) => core.dispose());
    document.body.innerHTML = '';
    const bare = harness({ settings: false });
    bare.rightClick(bare.axisX, 300);
    expect(bare.scaleMenu()).not.toBeNull();
    expect(bare.item('Settings…')).toBeUndefined();
  });

  it('still opens the chart menu on the plot', () => {
    const { rightClick, scaleMenu, onContextMenu } = harness();
    rightClick(300, 300);
    expect(onContextMenu).toHaveBeenCalledOnce();
    expect(document.body.textContent).toContain('Add alert');
    expect(scaleMenu()).toBeNull();
  });

  it.each([
    { clientX: 300, clientY: 250, left: 300, top: 250 },
    { clientX: 3, clientY: 250, left: 8, top: 250 },
    { clientX: 495, clientY: 250, left: 332, top: 250 },
    { clientX: 300, clientY: 3, left: 300, top: 8 },
    { clientX: 300, clientY: 395, left: 300, top: 272 },
  ])('anchors the chart menu at ($clientX, $clientY) and keeps it in the viewport', ({ clientX, clientY, left, top }) => {
    vi.stubGlobal('innerWidth', 500);
    vi.stubGlobal('innerHeight', 400);
    const { rightClick, onContextMenu, plotMenu } = harness({
      offset: { left: -20, top: -30 },
      plotMenuSize: { width: 160, height: 120 },
    });

    rightClick(clientX, clientY);

    expect(onContextMenu).toHaveBeenCalledOnce();
    expect(plotMenu()?.style.left).toBe(`${left}px`);
    expect(plotMenu()?.style.top).toBe(`${top}px`);
  });

  it('constrains a chart menu to a viewport smaller than its content', () => {
    vi.stubGlobal('innerWidth', 140);
    vi.stubGlobal('innerHeight', 100);
    const { rightClick, plotMenu } = harness();

    rightClick(50, 50);

    const style = plotMenu()?.style;
    expect(style?.boxSizing).toBe('border-box');
    expect(style?.minWidth).toBe('124px');
    expect(style?.maxWidth).toBe('124px');
    expect(style?.maxHeight).toBe('84px');
    expect(style?.overflowY).toBe('auto');
  });

  it('keeps the order menu first on an order axis tag', async () => {
    const { core, rightClick, scaleMenu, onContextMenu } = harness();
    const api = new TealchartApi('BTCUSDT', '60');
    apis.push(api);
    (await api.createOrderLine())
      .setPrice(100)
      .setText('Limit')
      .setQuantity('1')
      .setContextMenuItems([{ id: 'chase', text: 'Chase this order' }])
      .onContextMenuItemClick(vi.fn());
    core.setOrderLines(getTealchartApiLineRenderSnapshot(api).orderLines);
    core.paint(DIRTY.FULL);
    const probe = core as unknown as {
      stage: Konva.Stage;
      priceLineManager: { cachedLineGroups: Map<string, Konva.Group> };
    };
    probe.stage.getLayers().forEach((layer) => layer.draw());
    const group = [...probe.priceLineManager.cachedLineGroups.values()][0];
    const box = (group.getAttr('contentRefs') as { priceAxisRect: Konva.Rect }).priceAxisRect.getClientRect();
    const point = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
    expect(point.x).toBeGreaterThanOrEqual(800 - core.getPriceAxisWidth());

    rightClick(point.x, point.y);
    expect(document.body.textContent).toContain('Chase this order');
    expect(scaleMenu()).toBeNull();
    expect(onContextMenu).not.toHaveBeenCalled();
  });

  // Main pane above y ≈ 400, pane_1 below: a page-space y would pick the wrong pane near the divider.
  const indicatorLayout: UnifiedPaneLayout = {
    panes: [
      { id: 'main', type: 'main', heightRatio: 0.7, yMin: 0, yMax: 0, fixedRange: false },
      { id: 'pane_1', type: 'indicator', heightRatio: 0.3, yMin: 0, yMax: 100, fixedRange: true },
    ],
    timeAxisHeight: 28,
  };

  it('reads the pointer in chart coordinates when the chart is offset in the page', () => {
    const offset = { left: 120, top: 40 };
    const { rightClick, axisX, scaleMenu, item, onContextMenu, onAutoScaleDisabled } = harness({
      offset,
      layout: indicatorLayout,
    });
    // Unshifted, the axis position lands on the plot.
    rightClick(axisX, 300);
    expect(scaleMenu()).toBeNull();
    expect(onContextMenu).toHaveBeenCalledOnce();

    rightClick(offset.left + axisX, offset.top + 380);
    expect(scaleMenu()).not.toBeNull();
    expect(onContextMenu).toHaveBeenCalledOnce();
    expect(document.body.textContent).not.toContain('Add alert');
    item('Auto (fits data to screen)')!.click();
    expect(onAutoScaleDisabled).toHaveBeenCalledWith('main');
  });

  it.each([0.5, 1.5])('routes a right-click on the rendered price axis at scale %s', (scale) => {
    vi.stubGlobal('innerWidth', 2000);
    vi.stubGlobal('innerHeight', 2000);
    const offset = { left: 120, top: 40 };
    const { rightClick, axisX, scaleMenu, item, onContextMenu, onAutoScaleDisabled } = harness({
      offset,
      scale,
      layout: indicatorLayout,
    });
    const clientX = offset.left + axisX * scale;
    const clientY = offset.top + 450 * scale;

    rightClick(clientX, clientY);

    expect(scaleMenu()?.style.left).toBe(`${clientX}px`);
    expect(scaleMenu()?.style.top).toBe(`${clientY}px`);
    expect(onContextMenu).not.toHaveBeenCalled();
    item('Auto (fits data to screen)')!.click();
    expect(onAutoScaleDisabled).toHaveBeenCalledWith('pane_1');

    rightClick(offset.left + 600 * scale, clientY);
    expect(scaleMenu()).toBeNull();
    expect(onContextMenu).toHaveBeenCalledOnce();
  });

  it('anchors a long-press menu at the touch in page coordinates when the chart is offset', () => {
    vi.stubGlobal('innerWidth', 2000);
    vi.stubGlobal('innerHeight', 2000);
    const offset = { left: 120, top: 40 };
    const { touch, axisX, scaleMenu, item, onAutoScaleDisabled } = harness({ offset, layout: indicatorLayout });
    touch('touchstart', offset.left + axisX, offset.top + 380);
    vi.advanceTimersByTime(520);
    const menu = scaleMenu()!;
    expect(menu).not.toBeNull();
    expect(menu.style.left).toBe(`${offset.left + axisX}px`);
    expect(menu.style.top).toBe(`${offset.top + 380}px`);
    item('Auto (fits data to screen)')!.click();
    expect(onAutoScaleDisabled).toHaveBeenCalledWith('main');
    touch('touchend', offset.left + axisX, offset.top + 380);
  });

  it('leaves the time-axis corner under the price axis to the chart menu', () => {
    const { rightClick, axisX, scaleMenu, onContextMenu } = harness();
    rightClick(axisX, 598);
    expect(scaleMenu()).toBeNull();
    expect(onContextMenu).toHaveBeenCalledOnce();
  });

  it('toggles the pane under the pointer and pins an indicator pane at the range it showed', () => {
    const layout: UnifiedPaneLayout = {
      panes: [
        { id: 'main', type: 'main', heightRatio: 0.7, yMin: 0, yMax: 0, fixedRange: false },
        { id: 'pane_1', type: 'indicator', heightRatio: 0.3, yMin: 0, yMax: 100, fixedRange: true },
      ],
      timeAxisHeight: 28,
    };
    const { core, rightClick, axisX, item, onAutoScaleDisabled } = harness({ layout });
    const indicatorRange = () => {
      const pane = (core as unknown as { getUnifiedLayout(): UnifiedPaneLayout })
        .getUnifiedLayout()
        .panes.find((candidate) => candidate.id === 'pane_1')!;
      return { yMin: pane.yMin, yMax: pane.yMax };
    };
    core.setPaneYRanges(new Map([['pane_1', { yMin: 10, yMax: 20 }]]));

    rightClick(axisX, 500);
    item('Auto (fits data to screen)')!.click();
    expect(onAutoScaleDisabled).toHaveBeenLastCalledWith('pane_1');
    // Another market's auto range no longer reaches the pinned pane.
    core.setPaneYRanges(new Map([['pane_1', { yMin: -5000, yMax: 5000 }]]));
    expect(indicatorRange()).toEqual({ yMin: 10, yMax: 20 });

    rightClick(axisX, 300);
    expect(item('Auto (fits data to screen)')!.getAttribute('aria-checked')).toBe('true');
    item('Auto (fits data to screen)')!.click();
    expect(onAutoScaleDisabled).toHaveBeenLastCalledWith('main');

    // A market switch drops the pin with the auto-scale flags (TealchartWidget).
    core.clearPaneYOverrides();
    expect(indicatorRange()).toEqual({ yMin: -5000, yMax: 5000 });
  });

  it('releases a pinned indicator range when Auto is turned back on for that pane', () => {
    const { core, rightClick, axisX, item, onAutoScaleEnabled } = harness({ layout: indicatorLayout });
    const indicatorRange = () => {
      const pane = (core as unknown as { getUnifiedLayout(): UnifiedPaneLayout })
        .getUnifiedLayout()
        .panes.find((candidate) => candidate.id === 'pane_1')!;
      return { yMin: pane.yMin, yMax: pane.yMax };
    };
    core.setPaneYRanges(new Map([['pane_1', { yMin: 10, yMax: 20 }]]));
    rightClick(axisX, 500);
    item('Auto (fits data to screen)')!.click();
    core.setPaneYRanges(new Map([['pane_1', { yMin: 30, yMax: 40 }]]));
    expect(indicatorRange()).toEqual({ yMin: 10, yMax: 20 });

    rightClick(axisX, 500);
    item('Auto (fits data to screen)')!.click();
    expect(onAutoScaleEnabled).toHaveBeenCalledWith('pane_1');
    core.setPaneYRanges(new Map([['pane_1', { yMin: 30, yMax: 40 }]]));
    expect(indicatorRange()).toEqual({ yMin: 30, yMax: 40 });
  });

  it('leaves Auto on after a bare click on the axis, and turns it off on a drag', () => {
    const { mouse, rightClick, axisX, item, onAutoScaleDisabled } = harness();
    mouse('mousedown', axisX, 300);
    mouse('mouseup', axisX, 300);
    expect(onAutoScaleDisabled).not.toHaveBeenCalled();
    rightClick(axisX, 300);
    expect(item('Auto (fits data to screen)')!.getAttribute('aria-checked')).toBe('true');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    mouse('mousedown', axisX, 300);
    mouse('mousemove', axisX, 340);
    mouse('mouseup', axisX, 340);
    expect(onAutoScaleDisabled).toHaveBeenCalledExactlyOnceWith('main');
    rightClick(axisX, 300);
    expect(item('Auto (fits data to screen)')!.getAttribute('aria-checked')).toBe('false');
  });

  it('closes on an outside click, on Escape and with the chart', () => {
    const { core, rightClick, axisX, scaleMenu } = harness();
    rightClick(axisX, 300);
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(scaleMenu()).toBeNull();

    rightClick(axisX, 300);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(scaleMenu()).toBeNull();

    rightClick(axisX, 300);
    expect(scaleMenu()).not.toBeNull();
    cores.splice(cores.indexOf(core), 1);
    core.dispose();
    expect(scaleMenu()).toBeNull();
  });

  it('opens the price-scale menu on a long press of the axis, once, beside the browser contextmenu', () => {
    const { target, touch, axisX, scaleMenu, onContextMenu } = harness();
    const menus = () => document.querySelectorAll('[role="menu"]').length;
    touch('touchstart', axisX, 300);
    vi.advanceTimersByTime(520);
    expect(scaleMenu()).not.toBeNull();
    expect(onContextMenu).not.toHaveBeenCalled();

    // Android Chrome also reports the hold as a contextmenu while the finger is down.
    target.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: axisX, clientY: 300 }),
    );
    vi.advanceTimersByTime(20);
    touch('touchend', axisX, 300);
    vi.advanceTimersByTime(600);
    expect(menus()).toBe(1);
    expect(scaleMenu()).not.toBeNull();
    expect(onContextMenu).not.toHaveBeenCalled();
  });

  it('opens one menu when the browser reports the hold before the long-press timer', () => {
    const { target, touch, axisX, scaleMenu, onContextMenu } = harness();
    touch('touchstart', axisX, 300);
    vi.advanceTimersByTime(300);
    target.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: axisX, clientY: 300 }),
    );
    vi.advanceTimersByTime(400);
    expect(document.querySelectorAll('[role="menu"]').length).toBe(1);
    expect(scaleMenu()).not.toBeNull();
    expect(onContextMenu).not.toHaveBeenCalled();
    touch('touchend', axisX, 300);
  });

  it('opens the chart menu once when the browser reports a plot hold before the long-press timer', () => {
    const { target, touch, onContextMenu } = harness();
    touch('touchstart', 300, 300);
    vi.advanceTimersByTime(300);
    target.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 300 }),
    );
    vi.advanceTimersByTime(400);
    expect(onContextMenu).toHaveBeenCalledOnce();
    touch('touchend', 300, 300);
  });

  it('closes the price-scale menu when the plot is long-pressed', () => {
    const { rightClick, touch, axisX, scaleMenu, onContextMenu } = harness();
    rightClick(axisX, 300);
    expect(scaleMenu()).not.toBeNull();
    touch('touchstart', 300, 300);
    vi.advanceTimersByTime(520);
    expect(onContextMenu).toHaveBeenCalledOnce();
    expect(scaleMenu()).toBeNull();
    touch('touchend', 300, 300);
  });

  it('opens no menu when the axis hold turns into a scale drag', () => {
    const { touch, axisX, scaleMenu, onContextMenu } = harness();
    touch('touchstart', axisX, 300);
    vi.advanceTimersByTime(100);
    touch('touchmove', axisX, 340);
    vi.advanceTimersByTime(600);
    touch('touchend', axisX, 340);
    expect(scaleMenu()).toBeNull();
    expect(onContextMenu).not.toHaveBeenCalled();
  });
});
