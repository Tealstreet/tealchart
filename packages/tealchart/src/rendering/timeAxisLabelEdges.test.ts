import type { Viewport } from '../types';

import { createCanvas } from '@napi-rs/canvas';
import { expect, it, vi } from 'vitest';

import { TealchartRenderer } from '../TealchartRenderer';
import { DEFAULT_UNIFIED_PANE_LAYOUT } from '../types';

const WIDTH = 600;
const HEIGHT = 300;
const HOUR = 3_600_000;

it('draws no part of a time label that the edge or the settings button would cut', () => {
  const ctx = createCanvas(WIDTH, HEIGHT).getContext('2d');
  const fillText = vi.spyOn(ctx, 'fillText');
  const renderer = new TealchartRenderer(ctx as never, { width: WIDTH, height: HEIGHT });
  const axis = renderer.getOptions().margins.bottom;
  let drawn = 0;

  for (let shift = 0; shift < 12; shift += 1) {
    fillText.mockClear();
    const startTime = Date.UTC(2026, 11, 20) + shift * 0.25 * HOUR;
    const viewport: Viewport = { startTime, endTime: startTime + 18 * HOUR, priceMin: 1, priceMax: 2 };
    renderer.renderUnifiedPanes(
      [],
      viewport,
      DEFAULT_UNIFIED_PANE_LAYOUT,
      [],
      [],
      {},
      undefined,
      undefined,
      undefined,
      [],
      [],
      new Set(['time-axis']),
    );
    for (const [label, x] of fillText.mock.calls) {
      const halfWidth = ctx.measureText(label).width / 2;
      expect(x - halfWidth).toBeGreaterThanOrEqual(0);
      expect(x + halfWidth).toBeLessThanOrEqual(WIDTH - axis);
      drawn += 1;
    }
  }
  expect(drawn).toBeGreaterThan(40);
});
