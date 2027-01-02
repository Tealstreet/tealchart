import type { Bar, Viewport } from '../types';

import { createCanvas } from '@napi-rs/canvas';
import { expect, it } from 'vitest';

import { TealchartRenderer } from '../TealchartRenderer';
import { DEFAULT_UNIFIED_PANE_LAYOUT } from '../types';

const WIDTH = 400;
const HEIGHT = 300;
const LINE_COLOR = '#ff00ff';
const BARS: Bar[] = Array.from({ length: 20 }, (_, index) => ({
  time: index * 60_000,
  open: 100,
  high: 101,
  low: 99,
  close: 100,
  volume: 1,
}));
const VIEWPORT: Viewport = { startTime: 0, endTime: 20 * 60_000, priceMin: 95, priceMax: 105 };

function rowsWithLine(values: number[]): number[] {
  const canvas = createCanvas(WIDTH, HEIGHT);
  const renderer = new TealchartRenderer(canvas.getContext('2d') as never, { width: WIDTH, height: HEIGHT });
  renderer.renderUnifiedPanes(
    BARS,
    VIEWPORT,
    DEFAULT_UNIFIED_PANE_LAYOUT,
    [],
    [{ id: 'band', scriptId: 'bands', type: 'line', title: 'Band', color: LINE_COLOR, linewidth: 2, values } as never],
    { bands: { name: 'Bands', overlay: true } as never },
  );
  const { data } = canvas.getContext('2d').getImageData(0, 0, WIDTH, HEIGHT);
  const rows = new Set<number>();
  for (let i = 0; i < data.length; i += 4) {
    if (data[i] > 200 && data[i + 1] < 60 && data[i + 2] > 200) rows.add(Math.floor(i / 4 / WIDTH));
  }
  return [...rows].sort((a, b) => a - b);
}

it('ends a line that leaves the main pane at its bottom edge, not on the time axis', () => {
  const paneBottom = HEIGHT - DEFAULT_UNIFIED_PANE_LAYOUT.timeAxisHeight;
  const rows = rowsWithLine(BARS.map((_, index) => (index < 10 ? 90 : 100)));
  expect(rows.at(-1)).toBeLessThan(paneBottom);
  expect(rows.at(-1)).toBeGreaterThan(paneBottom - 5);
});

it('still draws up under the transparent top bar', () => {
  expect(rowsWithLine(BARS.map((_, index) => (index < 10 ? 110 : 100)))[0]).toBeLessThan(5);
});
