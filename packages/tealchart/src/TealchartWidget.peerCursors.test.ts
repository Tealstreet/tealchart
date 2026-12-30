// @vitest-environment jsdom
import type { PeerCursor } from './rendering/peerCursors';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  MINUTE,
  openWebChart,
  setupWebChartEnvironment,
  teardownWebChartEnvironment,
  WEB_CHART_START as START,
} from './test/openWebChart';

beforeEach(setupWebChartEnvironment);
afterEach(teardownWebChartEnvironment);

interface Painting {
  crosshairCtx: CanvasRenderingContext2D;
  canvas: HTMLCanvasElement;
  seriesCanvas: HTMLCanvasElement;
  renderMainCanvas(): void;
  renderCrosshairOverlay(): void;
  margins: { right: number };
}

const peer = (index: number, over: Partial<PeerCursor> = {}): PeerCursor => ({
  id: `peer-${index}`,
  name: `Peer ${index}`,
  color: '#ff8800',
  time: START + (350 + index) * MINUTE,
  price: 450 + index,
  ...over,
});

async function openWithPeers() {
  const opened = await openWebChart();
  opened.chart.setView({ startTime: START + 340 * MINUTE, endTime: START + 400 * MINUTE, priceMin: 400, priceMax: 600 });
  await vi.advanceTimersByTimeAsync(100);
  const painting = opened.core() as unknown as Painting;
  return {
    ...opened,
    painting,
    overlay: vi.spyOn(painting, 'renderCrosshairOverlay'),
    text: vi.spyOn(painting.crosshairCtx, 'fillText'),
  };
}

describe('peer cursors on web', () => {
  it('moves 20 cursors at once without painting the main canvas', async () => {
    const { chart, overlay, painting, widget } = await openWithPeers();
    const main = vi.spyOn(painting, 'renderMainCanvas');
    const mainFill = vi.spyOn(painting.canvas.getContext('2d')!, 'fill');
    const mainText = vi.spyOn(painting.canvas.getContext('2d')!, 'fillText');
    const seriesFill = vi.spyOn(painting.seriesCanvas.getContext('2d')!, 'fillRect');
    expect(painting.canvas.getContext('2d')).not.toBe(painting.crosshairCtx);

    for (let update = 0; update < 15; update += 1) {
      chart.setPeerCursors(Array.from({ length: 20 }, (_, i) => peer(i, { price: 450 + i + update })));
      await vi.advanceTimersByTimeAsync(66);
    }

    expect(overlay.mock.calls.length).toBeGreaterThan(40);
    expect(main).not.toHaveBeenCalled();
    expect(mainFill).not.toHaveBeenCalled();
    expect(mainText).not.toHaveBeenCalled();
    expect(seriesFill).not.toHaveBeenCalled();
    widget.remove();
  });

  it('draws each name once a frame beside its place, then rests, fades and rests again', async () => {
    const { chart, core, overlay, text, widget } = await openWithPeers();
    chart.setPeerCursors([peer(0, { name: 'Ana' })]);
    await vi.advanceTimersByTimeAsync(500);
    const [name, x] = text.mock.calls.at(-1)!;
    const view = core().getViewport();
    const expected = ((peer(0).time - view.startTime) / (view.endTime - view.startTime)) * 844;
    expect(name).toBe('Ana');
    expect(Math.abs((x as number) - expected)).toBeLessThan(20);

    overlay.mockClear();
    await vi.advanceTimersByTimeAsync(4_000);
    expect(overlay).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_500);
    expect(overlay.mock.calls.length).toBeGreaterThan(10);
    text.mockClear();
    overlay.mockClear();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(overlay).not.toHaveBeenCalled();
    widget.remove();
  });

  it('keeps someone outside the view at the edge of the plot, clear of the price axis', async () => {
    const { chart, painting, text, widget } = await openWithPeers();
    chart.setPeerCursors([peer(0, { name: 'Far', time: START + 5_000 * MINUTE, price: 90_000 })]);
    await vi.advanceTimersByTimeAsync(300);
    const [, x, y] = text.mock.calls.at(-1)!;
    expect(x).toBeGreaterThan(0);
    expect(x).toBeLessThan(844 - painting.margins.right);
    expect(y).toBeGreaterThan(0);
    expect(y).toBeLessThan(400);
    widget.remove();
  });

  it('takes someone who left off at once, and stops with the chart', async () => {
    const { chart, overlay, text, widget } = await openWithPeers();
    chart.setPeerCursors([peer(0), peer(1)]);
    await vi.advanceTimersByTimeAsync(300);
    text.mockClear();
    chart.setPeerCursors([peer(1)]);
    await vi.advanceTimersByTimeAsync(20);
    expect(text.mock.calls.map(([name]) => name)).toEqual(['Peer 1']);

    chart.setPeerCursors([peer(1, { price: 500 })]);
    widget.remove();
    overlay.mockClear();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(overlay).not.toHaveBeenCalled();
  });
});
