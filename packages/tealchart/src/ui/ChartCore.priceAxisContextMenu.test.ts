// @vitest-environment jsdom

import type { Canvas } from '@napi-rs/canvas';
import type Konva from 'konva';

import { createCanvas } from '@napi-rs/canvas';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DIRTY } from '../rendering/RenderScheduler';
import { clearChartStoreCache } from '../state/chartState';
import { getTealchartApiLineRenderSnapshot, TealchartApi } from '../TealchartApi';
import { ChartCore } from './ChartCore';

// TEAL-852: a right-click on the price axis opened the plot's chart menu.
describe('web price-axis context menu', () => {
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

  function harness({ autoScale = true, settings = true } = {}) {
    const container = document.createElement('div');
    container.getBoundingClientRect = () => ({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 800,
      bottom: 600,
      width: 800,
      height: 600,
      toJSON: () => ({}),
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
    core.setBars([
      { time: 0, open: 50, high: 60, low: 40, close: 55, volume: 1 },
      { time: 60000, open: 55, high: 70, low: 45, close: 65, volume: 1 },
    ]);
    core.setViewport({ startTime: 0, endTime: 100000, priceMin: 0, priceMax: 200 });
    core.paint(DIRTY.FULL);
    const target = container.querySelector('.konvajs-content')!;
    const rightClick = (x: number, y: number) => {
      target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2 }));
      vi.advanceTimersByTime(20);
    };
    const axisX = 800 - core.getPriceAxisWidth() / 2;
    const scaleMenu = () => document.querySelector<HTMLElement>('[role="menu"][aria-label="Price scale"]');
    const item = (text: string) =>
      Array.from(scaleMenu()?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? []).find(
        (candidate) => candidate.textContent === text,
      );
    return {
      core,
      container,
      target,
      rightClick,
      axisX,
      scaleMenu,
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
    const probe = core as unknown as { stage: Konva.Stage; priceLineManager: { cachedLineGroups: Map<string, Konva.Group> } };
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
});
