import type { Canvas } from '@napi-rs/canvas';
import type Konva from 'konva';
import type { IndicatorTooltipArgs } from '../jailbreak/types';

import { createCanvas } from '@napi-rs/canvas';
import { afterEach, expect, it, vi } from 'vitest';

import { BarsIndicator } from '../jailbreak/BarsIndicator';
import { JailbreakIndicatorManager } from '../jailbreak/JailbreakIndicatorManager';
import { DIRTY } from '../rendering/RenderScheduler';
import { clearChartStoreCache } from '../state/chartState';
import { getTealchartApiLineRenderSnapshot, TealchartApi } from '../TealchartApi';
import { ChartCore } from './ChartCore';

afterEach(() => {
  clearChartStoreCache();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

it('publishes cursor-price PnL and paints it over empty plot and a passive position line', async () => {
  const backing = new WeakMap<HTMLCanvasElement, Canvas>();
  for (const dimension of ['width', 'height'] as const) {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, dimension)!;
    vi.spyOn(HTMLCanvasElement.prototype, dimension, 'set').mockImplementation(function (
      this: HTMLCanvasElement,
      value: number,
    ) {
      descriptor.set!.call(this, value);
      const canvas = backing.get(this);
      if (canvas) canvas[dimension] = this[dimension];
    });
  }
  const painted = new Map<HTMLCanvasElement, string[]>();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    if (!backing.has(this)) {
      const canvas = createCanvas(this.width || 1, this.height || 1);
      backing.set(this, canvas);
      const text: string[] = [];
      painted.set(this, text);
      const ctx = canvas.getContext('2d');
      const fillText = ctx.fillText.bind(ctx);
      ctx.fillText = (text, x, y, maxWidth) => {
        painted.get(this)!.push(text);
        fillText(text, x, y, maxWidth);
      };
    }
    return backing.get(this)!.getContext('2d') as unknown as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement['getContext']);
  const frames = new Map<number, FrameRequestCallback>();
  let frameId = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(++frameId, callback);
    return frameId;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  vi.stubGlobal('devicePixelRatio', 1);
  const flush = () => {
    const pending = [...frames.values()];
    frames.clear();
    pending.forEach((callback) => callback(0));
  };
  const container = document.createElement('div');
  container.getBoundingClientRect = () => ({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    width: 800,
    height: 600,
    right: 800,
    bottom: 600,
    toJSON: () => ({}),
  });
  document.body.appendChild(container);
  const api = new TealchartApi('BTCUSDT', '1');
  const position = await api.createPositionLine();
  position
    .setPrice(100)
    .setQuantity('2')
    .setText('Long')
    .setPnl('$0.00')
    .setExtendLeft(true)
    .onClose(() => {});
  const tooltipArgs: IndicatorTooltipArgs[] = [];
  // The consuming app supplies PnL; this fixture checks the package's provider contract.
  class PnlProvider extends BarsIndicator {
    override getTooltipText(args: IndicatorTooltipArgs) {
      tooltipArgs.push(args);
      return [{ text: `PnL $${((args.price - position.getPrice()) * 2).toFixed(2)}`, position: 'hover' as const }];
    }
  }
  const manager = new JailbreakIndicatorManager();
  manager.register('host-pnl', new PnlProvider(), {}, false);
  const onCrossHairMoved = vi.fn();
  const core = new ChartCore({
    container,
    width: 800,
    height: 600,
    margins: { top: 10, right: 80, bottom: 30, left: 0 },
    interval: '1',
    renderOptions: { showVolume: false },
    onCrossHairMoved,
  });
  try {
    core.setBars(
      Array.from({ length: 20 }, (_, i) => ({
        time: 1_700_000_000_000 + i * 60_000,
        open: 100,
        high: 105,
        low: 95,
        close: 100,
        volume: 10,
      })),
    );
    core.setViewport({ startTime: 1_700_000_000_000, endTime: 1_700_001_200_000, priceMin: 80, priceMax: 120 });
    core.setUnifiedPaneLayout({
      panes: [{ id: 'main', type: 'main', heightRatio: 1, yMin: 80, yMax: 120, fixedRange: false }],
      timeAxisHeight: 30,
    });
    core.setPositionLines(getTealchartApiLineRenderSnapshot(api).positionLines);
    core.setJailbreakManager(manager);
    core.paint(DIRTY.FULL);
    flush();
    const stage = (core as unknown as { stage: Konva.Stage }).stage;
    stage.getLayers().forEach((layer) => layer.draw());
    const group = (
      core as unknown as { priceLineManager: { cachedLineGroups: Map<string, Konva.Group> } }
    ).priceLineManager.cachedLineGroups
      .values()
      .next().value!;
    const lineY = group.getAttr('lineY') as number;
    expect(stage.getIntersection({ x: 100, y: lineY })?.getAttr('tealchartPassiveCrosshairHit')).toBe(true);
    const label = (group.getAttr('contentRefs') as { segmentRects: Konva.Rect[] }).segmentRects[0].getClientRect();
    const overlay = (core as unknown as { crosshairCanvas: HTMLCanvasElement }).crosshairCanvas;
    const overlayText = painted.get(overlay)!;
    for (const [x, y] of [
      [100, 150],
      [100, lineY],
      [100, 400],
      [label.x + label.width / 2, lineY],
    ]) {
      tooltipArgs.length = 0;
      overlayText.length = 0;
      onCrossHairMoved.mockClear();
      container
        .querySelector('.konvajs-content')!
        .dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: x, clientY: y }));
      flush();
      expect(tooltipArgs.length, `provider at y=${y}`).toBeGreaterThan(0);
      const args = tooltipArgs.at(-1)!;
      expect(args.price).toBeCloseTo(120 - (y / 570) * 40, 8);
      expect(onCrossHairMoved).toHaveBeenCalledWith(args.price, expect.any(Number));
      expect(overlayText).toContain(`PnL $${((args.price - 100) * 2).toFixed(2)}`);
      expect(args.bars[0].time).toBe(1_700_000_000);
    }
  } finally {
    core.dispose();
    api.dispose();
  }
});
