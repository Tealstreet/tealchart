import type { SkCanvas } from '@shopify/react-native-skia';
import type { NativePeerCursorName, paintNativePeerCursors as Paint } from './NativePeerCursorOverlay';

import React from 'react';

import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { updatePeerCursorTracks } from '../../rendering/peerCursors';
import { TealchartApi } from '../../TealchartApi';
import { createNativeChartFrameFromPanes } from './nativeChartFrame';
import { NativePeerCursorOverlay, paintNativePeerCursors } from './NativePeerCursorOverlay';

const frameCallback = vi.hoisted(() => ({ setActive: (_active: boolean) => {}, calls: [] as boolean[] }));
vi.mock('react-native-reanimated', async (original) => ({
  ...(await original<typeof import('react-native-reanimated')>()),
  useSharedValue: (value: unknown) => React.useRef({ value }).current,
  useFrameCallback: () => frameCallback,
}));

const frame = createNativeChartFrameFromPanes({
  dimensions: { width: 400, height: 326, margins: { top: 0, right: 60, bottom: 26, left: 0 } },
  panes: [{ id: 'main', type: 'main', top: 0, height: 300, yMin: 0, yMax: 1 }],
});
const viewport = {
  startTime: { value: 0 },
  endTime: { value: 400 },
  priceMin: { value: 0 },
  priceMax: { value: 300 },
};
const peer = (id: string, time: number, price: number, name = id) => ({ id, name, color: '#ff8800', time, price });

function makeCanvas() {
  return { drawPath: vi.fn(), restore: vi.fn(), save: vi.fn(), saveLayer: vi.fn() };
}
function makeName(width: number): NativePeerCursorName & { paragraph: { paint: ReturnType<typeof vi.fn> } } {
  return { height: 14, paragraph: { paint: vi.fn() } as never, width };
}

describe('painting native peer cursors', () => {
  const paint = (
    canvas: ReturnType<typeof makeCanvas>,
    names: Record<string, NativePeerCursorName>,
    list: ReturnType<typeof peer>[],
    now = 1_000,
    painter: typeof Paint = paintNativePeerCursors,
  ) =>
    painter(canvas as unknown as SkCanvas, updatePeerCursorTracks([], list, 0), names, viewport, frame, '#000000', now);

  it('puts the name beside the place the live viewport gives it', () => {
    const canvas = makeCanvas();
    const ana = makeName(21);
    paint(canvas, { '#131722 Ana': ana }, [peer('a', 100, 200, 'Ana')]);
    const [, x, y] = ana.paragraph.paint.mock.calls[0];
    expect(x).toBe(100 + 10 + 5);
    expect(y).toBe(100 + 10 + 8 - 7);
    expect(canvas.saveLayer).not.toHaveBeenCalled();
  });

  it('fades the name with its pointer, and paints nothing once it is gone', () => {
    const fading = makeCanvas();
    paint(fading, { '#131722 Ana': makeName(21) }, [peer('a', 100, 200, 'Ana')], 5_300);
    expect(fading.saveLayer).toHaveBeenCalledTimes(1);
    expect(fading.restore).toHaveBeenCalledTimes(1);
    const gone = makeCanvas();
    paint(gone, {}, [peer('a', 100, 200)], 9_000);
    expect(gone.drawPath).not.toHaveBeenCalled();
  });

  it('stays above the time axis on a pane laid out past it', () => {
    const deep = { ...frame, mainPane: { ...frame.mainPane, bottom: 326, height: 326 } };
    const name = makeName(21);
    paintNativePeerCursors(
      makeCanvas() as unknown as SkCanvas,
      updatePeerCursorTracks([], [peer('a', 100, -5_000, 'Low')], 0),
      { '#131722 Low': name },
      viewport,
      deep,
      '#000000',
      1_000,
    );
    const [, , y] = name.paragraph.paint.mock.calls[0];
    expect(y + name.height).toBeLessThanOrEqual(frame.timeAxisTop);
  });

  it('keeps a far cursor left of the price axis', () => {
    const name = makeName(70);
    paint(makeCanvas(), { '#131722 Far': name }, [peer('a', 50_000, -5_000, 'Far')]);
    const [, x, y] = name.paragraph.paint.mock.calls[0];
    expect(x + 70).toBeLessThanOrEqual(340);
    expect(y).toBeLessThan(300);
  });
});

describe('the native peer cursor overlay', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    frameCallback.calls = [];
    frameCallback.setActive = (active) => void frameCallback.calls.push(active);
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  function setup() {
    const chartApi = new TealchartApi('BTCUSDT', '1');
    const mainRenders = { count: 0 };
    const MainCanvas = () => {
      mainRenders.count += 1;
      return null;
    };
    const { container } = render(
      <>
        <MainCanvas />
        <NativePeerCursorOverlay
          chartApi={chartApi}
          frame={frame}
          outlineColor="#000000"
          sharedViewport={viewport as never}
        />
      </>,
    );
    const canvases = () => container.querySelectorAll('[data-skia="Canvas"]').length;
    return { canvases, chartApi, mainRenders };
  }

  it('mounts its own canvas only while someone is here, and never renders the chart again', () => {
    const { canvases, chartApi, mainRenders } = setup();
    expect(canvases()).toBe(0);
    for (let update = 0; update < 15; update += 1) {
      act(() => {
        chartApi.setPeerCursors(Array.from({ length: 20 }, (_, i) => peer(`p${i}`, i + update, i)));
        vi.advanceTimersByTime(66);
      });
    }
    expect(canvases()).toBe(1);
    expect(mainRenders.count).toBe(1);
    act(() => chartApi.setPeerCursors([]));
    expect(canvases()).toBe(0);
  });

  it('runs frames while a cursor moves or fades, and none in between or after', () => {
    const { chartApi } = setup();
    act(() => chartApi.setPeerCursors([peer('a', 1, 1)]));
    expect(frameCallback.calls.at(-1)).toBe(true);
    act(() => void vi.advanceTimersByTime(1_000));
    expect(frameCallback.calls.at(-1)).toBe(false);
    act(() => void vi.advanceTimersByTime(4_200));
    expect(frameCallback.calls.at(-1)).toBe(true);
    act(() => void vi.advanceTimersByTime(2_000));
    expect(frameCallback.calls.at(-1)).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});
