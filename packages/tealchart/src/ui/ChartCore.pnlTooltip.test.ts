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

it('merges RiskIndicator context and paints left-position crosshair PnL over the plot', async () => {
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
  const painted = new Map<HTMLCanvasElement, Array<{ text: string; x: number; y: number }>>();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    if (!backing.has(this)) {
      const canvas = createCanvas(this.width || 1, this.height || 1);
      backing.set(this, canvas);
      const text: Array<{ text: string; x: number; y: number }> = [];
      painted.set(this, text);
      const ctx = canvas.getContext('2d');
      const fillText = ctx.fillText.bind(ctx);
      ctx.fillText = (text, x, y, maxWidth) => {
        painted.get(this)!.push({ text, x, y });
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
  const exchange = {
    store: { ordersRisk: [], positions: [{ entryPrice: 100, size: 2 }], orders: [] },
  };
  const calculateRiskAtPrice = vi.fn(
    (
      price: number,
      _symbol: string,
      _ordersRisk: unknown[],
      positions: typeof exchange.store.positions,
      _orders: unknown[],
    ) => (price - positions[0].entryPrice) * positions[0].size,
  );
  let showCrossHairPnl = true;
  let privacyMode = false;
  // Match the consuming RiskIndicator's context dependency, gates and left placement.
  class RiskIndicator extends BarsIndicator {
    override getTooltipText(args: IndicatorTooltipArgs) {
      tooltipArgs.push(args);
      if ((!args.exchange && !args.price) || !showCrossHairPnl || privacyMode) return [];
      const source = args.exchange as unknown as typeof exchange;
      const pnl = calculateRiskAtPrice(
        args.price,
        args.symbol,
        source.store.ordersRisk,
        source.store.positions,
        source.store.orders,
      );
      return [{ text: `Long 2, PnL $${pnl.toFixed(2)}`, position: 'left' as const }];
    }
  }
  const manager = new JailbreakIndicatorManager();
  manager.register('risk', new RiskIndicator(), {}, false);
  manager.setTooltipContext({ exchange, symbol: 'BTCUSDT' });
  const onCrossHairMoved = vi.fn();
  const core = new ChartCore({
    container,
    width: 800,
    height: 600,
    margins: { top: 10, right: 80, bottom: 30, left: 0 },
    interval: '1',
    chartLabelMinX: 58,
    renderOptions: { showVolume: false, exchange: 'render-exchange-name', symbol: 'render-symbol' },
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
      expect(args.exchange).toBe(exchange);
      expect(args.symbol).toBe('BTCUSDT');
      expect(args.price).toBeCloseTo(120 - (y / 570) * 40, 8);
      expect(onCrossHairMoved).toHaveBeenCalledWith(args.price, expect.any(Number));
      expect(calculateRiskAtPrice).toHaveBeenLastCalledWith(
        args.price,
        'BTCUSDT',
        exchange.store.ordersRisk,
        exchange.store.positions,
        exchange.store.orders,
      );
      const pnlText = overlayText.find(({ text }) => text === `Long 2, PnL $${((args.price - 100) * 2).toFixed(2)}`);
      expect(pnlText).toBeDefined();
      expect(pnlText!.x).toBe(71);
      expect(pnlText!.y).toBeCloseTo(y - 10 + 5 / 1.2, 8);
      expect(args.bars[0].time).toBe(1_700_000_000);
    }
    for (const [enabled, privateMode] of [
      [false, false],
      [true, true],
      [true, false],
    ]) {
      showCrossHairPnl = enabled;
      privacyMode = privateMode;
      tooltipArgs.length = 0;
      overlayText.length = 0;
      calculateRiskAtPrice.mockClear();
      container
        .querySelector('.konvajs-content')!
        .dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 200, clientY: 200 }));
      flush();
      expect(tooltipArgs.length).toBeGreaterThan(0);
      const shouldShow = enabled && !privateMode;
      expect(calculateRiskAtPrice.mock.calls.length > 0).toBe(shouldShow);
      expect(overlayText.some(({ text }) => text.includes('PnL'))).toBe(shouldShow);
    }
  } finally {
    core.dispose();
    api.dispose();
  }
});
