import type { SharedValue } from 'react-native-reanimated';
import type { Viewport } from '../../types';
import type { NativeViewportSharedValues } from '../render/nativeSharedViewport';

import { describe, expect, it } from 'vitest';

import { createBarSlotGrid } from '../../interaction/crosshairSnap';
import { createNativeChartFrameFromPanes } from '../render/nativeChartFrame';
import { createNativePriceAxisLane, NATIVE_PRICE_AXIS_TAG_PADDING_X } from '../utils/nativePriceAxisLane';
import {
  isNativeCrosshairContextMenuButtonTap,
  NATIVE_CROSSHAIR_CONTEXT_MENU_BUTTON_HIT_RADIUS,
  NATIVE_CROSSHAIR_CONTEXT_MENU_BUTTON_RADIUS,
  nativeCrosshairXToTime,
  nativeCrosshairYToPrice,
  resolveNativeCrosshairContextMenuButtonLayout,
  resolveNativeCrosshairPriceLabelLayout,
  resolveNativeCrosshairPriceLabelText,
  resolveNativeCrosshairSnappedPrice,
  resolveNativeCrosshairSnappedTime,
  resolveNativeCrosshairSnappedX,
  resolveNativeCrosshairSnappedY,
} from './nativeCrosshairContextMenu';

function shared<T>(value: T): SharedValue<T> {
  return { value } as SharedValue<T>;
}

function sharedViewport(viewport: Viewport): NativeViewportSharedValues {
  return {
    startTime: shared(viewport.startTime),
    endTime: shared(viewport.endTime),
    priceMin: shared(viewport.priceMin),
    priceMax: shared(viewport.priceMax),
  };
}

const frame = createNativeChartFrameFromPanes({
  dimensions: { width: 220, height: 180, margins: { top: 0, right: 50, bottom: 40, left: 20 } },
  panes: [{ id: 'main', type: 'main', top: 36, height: 104, yMin: 62_000, yMax: 64_000 }],
});

const widePriceAxisFrame = createNativeChartFrameFromPanes({
  dimensions: { width: 390, height: 320, margins: { top: 0, right: 160, bottom: 40, left: 20 } },
  panes: [{ id: 'main', type: 'main', top: 36, height: 244, yMin: 1_800, yMax: 1_900 }],
});

describe('native crosshair context menu geometry', () => {
  it('places the plus button just left of the crosshair price label', () => {
    const priceLabel = resolveNativeCrosshairPriceLabelLayout(frame, 2);

    expect(resolveNativeCrosshairContextMenuButtonLayout(frame, 80, 2)).toEqual({
      centerX: priceLabel.x - 11,
      centerY: 80,
      radius: NATIVE_CROSSHAIR_CONTEXT_MENU_BUTTON_RADIUS,
      hitRadius: NATIVE_CROSSHAIR_CONTEXT_MENU_BUTTON_HIT_RADIUS,
    });
  });

  it('keeps the plus button near a right-aligned price label in a wide price axis lane', () => {
    const priceLabel = resolveNativeCrosshairPriceLabelLayout(widePriceAxisFrame, 1);
    const button = resolveNativeCrosshairContextMenuButtonLayout(widePriceAxisFrame, 180, 1);

    expect(priceLabel.x).toBeGreaterThan(widePriceAxisFrame.priceAxisLeft);
    expect(button.centerX).toBe(priceLabel.x - 11);
  });

  it('keeps text left-aligned while a remembered label width prevents button jitter', () => {
    const capacityLabel = resolveNativeCrosshairPriceLabelLayout(widePriceAxisFrame, 0.0001);
    const displayedLabel = resolveNativeCrosshairPriceLabelLayout(widePriceAxisFrame, 0.0001, '2.1033');
    const rememberedLabel = resolveNativeCrosshairPriceLabelLayout(
      widePriceAxisFrame,
      0.0001,
      '2.1033',
      capacityLabel.width,
    );
    const rememberedButton = resolveNativeCrosshairContextMenuButtonLayout(
      widePriceAxisFrame,
      180,
      0.0001,
      '2.1033',
      capacityLabel.width,
    );
    const viewport = sharedViewport({ startTime: 1_000, endTime: 2_000, priceMin: 1.9, priceMax: 2.3 });

    expect(displayedLabel.width).toBe(capacityLabel.width);
    expect(displayedLabel.x).toBe(capacityLabel.x);
    expect(rememberedLabel.width).toBe(capacityLabel.width);
    expect(rememberedLabel.x).toBe(capacityLabel.x);
    expect(rememberedLabel.textX).toBe(displayedLabel.textX);
    expect(rememberedButton.centerX).toBe(capacityLabel.x - 11);
    expect(
      isNativeCrosshairContextMenuButtonTap({
        frame: widePriceAxisFrame,
        crosshairY: 158,
        pricePrecision: 0.0001,
        priceLabelMinWidth: capacityLabel.width,
        sharedViewport: viewport,
        x: rememberedButton.centerX,
        y: 180,
      }),
    ).toBe(true);
  });

  it('lets wide crosshair price labels grow left without truncating the menu anchor', () => {
    const label = resolveNativeCrosshairPriceLabelLayout(frame, 0.000001, '63,777.000000');
    const button = resolveNativeCrosshairContextMenuButtonLayout(frame, 80, 0.000001, '63,777.000000');
    const right = createNativePriceAxisLane(frame).right;

    expect(label.x).toBeLessThan(frame.priceAxisLeft);
    expect(label.x + label.width).toBe(right);
    expect(label.textX).toBe(label.x + NATIVE_PRICE_AXIS_TAG_PADDING_X);
    expect(button.centerX).toBe(label.x - 11);
  });

  it('hit-tests the generous mobile plus button target', () => {
    const layout = resolveNativeCrosshairContextMenuButtonLayout(frame, 80, 2);

    expect(
      isNativeCrosshairContextMenuButtonTap({
        frame,
        crosshairY: 80,
        pricePrecision: 2,
        x: layout.centerX,
        y: layout.centerY,
      }),
    ).toBe(true);
    expect(
      isNativeCrosshairContextMenuButtonTap({
        frame,
        crosshairY: 80,
        pricePrecision: 2,
        x: layout.centerX + layout.hitRadius + 0.1,
        y: layout.centerY,
      }),
    ).toBe(false);
  });

  it('projects crosshair coordinates to context menu callback time and price', () => {
    const viewport = sharedViewport({ startTime: 1_000, endTime: 2_000, priceMin: 62_000, priceMax: 64_000 });

    expect(nativeCrosshairXToTime((frame.contentLeft + frame.contentRight) / 2, viewport, frame)).toBe(1_500);
    expect(nativeCrosshairYToPrice(frame.mainPane.top, viewport, frame)).toBe(64_000);
    expect(nativeCrosshairYToPrice(frame.mainPane.bottom, viewport, frame)).toBe(62_000);
  });

  it('snaps main-pane crosshair price and y to the market tick', () => {
    const viewport = sharedViewport({ startTime: 1_000, endTime: 2_000, priceMin: 62_000, priceMax: 64_000 });
    const rawY = frame.mainPane.top + frame.mainPane.height * 0.31234;
    const price = resolveNativeCrosshairSnappedPrice(frame, viewport, rawY, 0.5);
    const snappedY = resolveNativeCrosshairSnappedY(frame, viewport, rawY, 0.5);

    expect(price % 0.5).toBe(0);
    expect(nativeCrosshairYToPrice(snappedY, viewport, frame)).toBe(price);
    expect(resolveNativeCrosshairPriceLabelText(frame, viewport, rawY, 0.5)).toBe(price.toLocaleString('en-US'));
  });

  it('snaps crosshair time and x to the active interval', () => {
    const viewport = sharedViewport({ startTime: 0, endTime: 10 * 60_000, priceMin: 62_000, priceMax: 64_000 });
    const rawX = frame.contentLeft + frame.contentWidth * 0.36;
    const time = resolveNativeCrosshairSnappedTime(frame, viewport, rawX, createBarSlotGrid('1'));
    const snappedX = resolveNativeCrosshairSnappedX(frame, viewport, rawX, createBarSlotGrid('1'));

    expect(time).toBe(4 * 60_000);
    expect(nativeCrosshairXToTime(snappedX, viewport, frame)).toBe(time);
  });
});

describe('crosshair readout across panes', () => {
  const multiPaneFrame = createNativeChartFrameFromPanes({
    dimensions: { width: 220, height: 220, margins: { top: 0, right: 50, bottom: 40, left: 20 } },
    panes: [
      { id: 'main', type: 'main', top: 36, height: 84, yMin: 62_000, yMax: 64_000 },
      { id: 'pane_1', type: 'indicator', top: 120, height: 60, yMin: 0, yMax: 100 },
    ],
  });
  const viewport = sharedViewport({ startTime: 0, endTime: 1_000, priceMin: 62_000, priceMax: 64_000 });

  it('reads an indicator pane on its own scale, not as a price', () => {
    // Halfway down a 0-100 pane is 50. Formatted at the market's price
    // precision it would read 50.00000 and mean nothing.
    expect(resolveNativeCrosshairPriceLabelText(multiPaneFrame, viewport, 150, 5)).toBe('50');
    // The price pane still formats as a price.
    expect(resolveNativeCrosshairPriceLabelText(multiPaneFrame, viewport, 78, 2)).toContain('63,0');
  });

  it('follows a live axis drag on the indicator pane', () => {
    const overrides = shared({ pane_1: { yMin: 0, yMax: 200 } });

    expect(resolveNativeCrosshairPriceLabelText(multiPaneFrame, viewport, 150, 5, overrides)).toBe('100');
  });

  it('refuses the context-menu button outside the price pane', () => {
    const buttonY = 150;
    const layout = resolveNativeCrosshairContextMenuButtonLayout(multiPaneFrame, buttonY, 2);

    // The button opens order actions at a price; an indicator pane has none, so
    // a tap where it would sit must not be taken.
    expect(
      isNativeCrosshairContextMenuButtonTap({
        frame: multiPaneFrame,
        crosshairY: buttonY,
        pricePrecision: 2,
        sharedViewport: viewport,
        x: layout.centerX,
        y: layout.centerY,
      }),
    ).toBe(false);
  });
});
