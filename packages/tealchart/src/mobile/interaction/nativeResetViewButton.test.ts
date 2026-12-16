import { describe, expect, it } from 'vitest';

import { createNativeChartFrameFromPanes } from '../render/nativeChartFrame';
import {
  NATIVE_RESET_VIEW_BUTTON_SIZE,
  NATIVE_RESET_VIEW_HIT_SIZE,
  NATIVE_RESET_VIEW_REVEAL_TOP_BUFFER,
  isNativeResetViewButtonTap,
  isNativeResetViewRevealTap,
  resolveNativeResetViewButtonLayout,
  resolveNativeResetViewRevealTopY,
} from './nativeResetViewButton';

const frame = createNativeChartFrameFromPanes({
  dimensions: {
    width: 390,
    height: 480,
    margins: { top: 36, right: 76, bottom: 32, left: 62 },
  },
  panes: [{ id: 'main', type: 'main', top: 36, height: 412, yMin: 62_000, yMax: 66_000 }],
});

describe('native reset view button', () => {
  it('matches the web button placement relative to the chart bottom margin', () => {
    expect(resolveNativeResetViewButtonLayout(frame)).toEqual({
      centerX: 195,
      centerY: 418,
      radius: NATIVE_RESET_VIEW_BUTTON_SIZE / 2,
      hitRadius: NATIVE_RESET_VIEW_HIT_SIZE / 2,
    });
  });

  it('reveals from a centered target just above the reset button top down to the time axis', () => {
    const layout = resolveNativeResetViewButtonLayout(frame);
    const revealTopY = layout.centerY - layout.radius - NATIVE_RESET_VIEW_REVEAL_TOP_BUFFER;

    expect(resolveNativeResetViewRevealTopY(frame)).toBe(revealTopY);
    expect(isNativeResetViewRevealTap(frame, layout.centerX, revealTopY)).toBe(true);
    expect(isNativeResetViewRevealTap(frame, layout.centerX + layout.hitRadius, revealTopY)).toBe(true);
    expect(isNativeResetViewRevealTap(frame, layout.centerX, revealTopY - 0.1)).toBe(false);
    expect(isNativeResetViewRevealTap(frame, layout.centerX - layout.hitRadius - 0.1, revealTopY)).toBe(false);
    expect(isNativeResetViewRevealTap(frame, layout.centerX + layout.hitRadius + 0.1, revealTopY)).toBe(false);
  });

  it('excludes the time axis from the reveal strip', () => {
    const x = frame.dimensions.width / 2;
    expect(isNativeResetViewRevealTap(frame, x, frame.timeAxisTop - 0.1)).toBe(true);
    expect(isNativeResetViewRevealTap(frame, x, frame.timeAxisTop)).toBe(false);
    expect(isNativeResetViewRevealTap(frame, x, frame.dimensions.height)).toBe(false);
  });

  it('uses a tightened circular hit zone around the visible button', () => {
    const layout = resolveNativeResetViewButtonLayout(frame);

    expect(isNativeResetViewButtonTap(layout, layout.centerX, layout.centerY)).toBe(true);
    expect(isNativeResetViewButtonTap(layout, layout.centerX + layout.hitRadius, layout.centerY)).toBe(true);
    expect(isNativeResetViewButtonTap(layout, layout.centerX + layout.hitRadius + 0.1, layout.centerY)).toBe(false);
  });
});
