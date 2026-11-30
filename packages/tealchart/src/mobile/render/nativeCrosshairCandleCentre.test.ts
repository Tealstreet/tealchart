import type { SharedValue } from 'react-native-reanimated';
import type { NativeViewportSharedValues } from './nativeSharedViewport';

import { describe, expect, it } from 'vitest';

import { createBarSlotGrid } from '../../interaction/crosshairSnap';
import { crosshairCandleCentreCases, cursorOffsetsAround } from '../../test/crosshairCandleCentreCases';
import { intervalToMs } from '../../utils/intervalMs';
import { resolveNativeCrosshairSnappedX } from '../interaction/nativeCrosshairContextMenu';
import { getNativeLiveCandleGeometry } from './NativeCandleVolumeLayer';
import { createNativeChartFrameFromPanes } from './nativeChartFrame';

function shared<T>(value: T): SharedValue<T> {
  return { value } as SharedValue<T>;
}

const frame = createNativeChartFrameFromPanes({
  dimensions: { width: 393, height: 700, margins: { top: 0, right: 56, bottom: 28, left: 0 } },
  panes: [{ id: 'main', type: 'main', top: 40, height: 600, yMin: 900, yMax: 1100 }],
});

// AGT-417: Skia draws in dp and scales by the device's pixel ratio, so equal dp
// is equal device pixels; the ratio is applied here to state the contract.
describe('native crosshair lands on the candle body centre', () => {
  it.each(crosshairCandleCentreCases().map((testCase) => [testCase.name, testCase] as const))(
    '%s',
    (_name, testCase) => {
      const viewport: NativeViewportSharedValues = {
        startTime: shared(testCase.viewport.startTime),
        endTime: shared(testCase.viewport.endTime),
        priceMin: shared(testCase.viewport.priceMin),
        priceMax: shared(testCase.viewport.priceMax),
      };
      const interval = intervalToMs(testCase.interval);
      const grid = createBarSlotGrid(testCase.interval, testCase.bars.at(-1)?.time);
      const bodyCentres = testCase.bars
        .map((bar, sourceIndex) => {
          const geometry = getNativeLiveCandleGeometry({
            bar: { ...bar, interval, sourceIndex, x: 0 },
            frame,
            sharedViewport: viewport,
          });
          expect(geometry.bodyX + geometry.bodyWidth / 2).toBeCloseTo(geometry.x, 9);
          return geometry.x;
        })
        .filter((x) => x >= frame.contentLeft && x <= frame.priceAxisHitLeft - 1);
      expect(bodyCentres.length).toBeGreaterThan(3);

      const dpr = testCase.devicePixelRatio;
      const misses: string[] = [];
      bodyCentres.forEach((centre, index) => {
        for (const offset of cursorOffsetsAround(bodyCentres, index)) {
          const drawnX = resolveNativeCrosshairSnappedX(frame, viewport, centre + offset, grid);
          if (!(Math.abs(drawnX * dpr - centre * dpr) < 1e-6)) {
            misses.push(
              `cursor ${(centre + offset).toFixed(2)}: crosshair ${(drawnX * dpr).toFixed(3)} != body ${(centre * dpr).toFixed(3)} device px`,
            );
          }
        }
      });
      expect(misses.slice(0, 5)).toEqual([]);
    },
  );
});
