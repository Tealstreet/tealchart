import type { ReactNode } from 'react';
import type { Bar } from '../../types';
import type { NativeLiveTailBar } from './nativeLiveTail';

import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Dimensions } from '../../test/reactNativeMock';
import { createNativeChartFrameFromPanes } from './nativeChartFrame';
import { NativeChartLegendOverlay } from './NativeChartLegendOverlay';

const renders = vi.hoisted(() => ({ icons: 0, texts: [] as string[] }));

// The shared mock runs a reaction during render, where the crosshair readout's setState loops.
vi.mock('react-native-reanimated', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-native-reanimated')>()),
  useAnimatedReaction: () => undefined,
}));

vi.mock('react-native', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-native')>();
  const ActualText = actual.Text as (props: { children?: ReactNode }) => ReactNode;
  return {
    ...actual,
    Text: (props: { children?: ReactNode }) => {
      renders.texts.push(String(props.children));
      return ActualText(props);
    },
  };
});

vi.mock('./NativeDrawingIcon', () => ({
  NativeDrawingIcon: () => {
    renders.icons += 1;
    return null;
  },
}));

const frame = createNativeChartFrameFromPanes({
  dimensions: { width: 390, height: 420, margins: { bottom: 32, left: 62, right: 76, top: 36 } },
  panes: [{ id: 'main', type: 'main', top: 36, height: 352, yMin: 63000, yMax: 64000 }],
});

const bars: Bar[] = [
  { time: 1, open: 100, high: 110, low: 90, close: 105, volume: 10 },
  { time: 2, open: 106, high: 115, low: 101, close: 111, volume: 12 },
];

const market = 'BTC-USD\n15';

function createLiveTail() {
  const listeners = new Set<(bar: NativeLiveTailBar | null) => void>();
  let last: NativeLiveTailBar | null = null;
  return {
    publish(bar: NativeLiveTailBar) {
      last = bar;
      for (const listener of listeners) listener(bar);
    },
    subscribe(listener: (bar: NativeLiveTailBar | null) => void) {
      listeners.add(listener);
      listener(last);
      return () => listeners.delete(listener);
    },
  };
}

function countTextRenders(text: string): number {
  return renders.texts.filter((rendered) => rendered === text).length;
}

afterEach(() => {
  act(() => Dimensions.setFontScale(1));
  cleanup();
  renders.icons = 0;
  renders.texts = [];
});

describe('NativeChartLegendOverlay live tail', () => {
  it('re-renders only the OHLC values on a live tick, not the rows or their buttons', () => {
    const liveTail = createLiveTail();
    render(
      <NativeChartLegendOverlay
        activeIndicators={[{ id: 'study_1', inputs: { length: 20 }, isVisible: true, name: 'SMA' }]}
        bars={bars}
        downColor="#f04465"
        frame={frame}
        indicatorPaneInfo={{ study_1: { inputs: { length: 20 }, name: 'SMA', overlay: true } }}
        interval="15"
        isLoading={false}
        leftToolRailLayout={null}
        liveMarket={market}
        mutedTextColor="#8a8f98"
        onRemoveIndicator={() => undefined}
        onToggleIndicator={() => undefined}
        pricePrecision={0.1}
        subscribeLiveTail={liveTail.subscribe}
        symbol="BTC-USD"
        textColor="#f0f3fa"
        upColor="#12c48b"
      />,
    );
    const symbolRenders = countTextRenders('BTC-USD');
    const rowRenders = countTextRenders('SMA');
    const iconRenders = renders.icons;
    expect(iconRenders).toBeGreaterThan(0);

    act(() => liveTail.publish({ market, time: 2, open: 106, high: 118, low: 101, close: 117, volume: 13 }));
    act(() => liveTail.publish({ market, time: 2, open: 106, high: 118, low: 99, close: 100, volume: 14 }));

    expect(screen.getByText('118.0')).toBeTruthy();
    expect(screen.getByText('99.0')).toBeTruthy();
    expect(screen.getByText('100.0')).toBeTruthy();
    expect(countTextRenders('118.0')).toBe(2);
    expect(countTextRenders('BTC-USD')).toBe(symbolRenders);
    expect(countTextRenders('SMA')).toBe(rowRenders);
    expect(renders.icons).toBe(iconRenders);
  });

  it('ignores a tail from another market or bar', () => {
    const liveTail = createLiveTail();
    render(
      <NativeChartLegendOverlay
        bars={bars}
        downColor="#f04465"
        frame={frame}
        interval="15"
        isLoading={false}
        leftToolRailLayout={null}
        liveMarket={market}
        mutedTextColor="#8a8f98"
        pricePrecision={0.1}
        subscribeLiveTail={liveTail.subscribe}
        symbol="BTC-USD"
        textColor="#f0f3fa"
        upColor="#12c48b"
      />,
    );

    act(() => liveTail.publish({ market: 'ETH-USD\n15', time: 2, open: 1, high: 2, low: 1, close: 2, volume: 1 }));
    act(() => liveTail.publish({ market, time: 3, open: 1, high: 2, low: 1, close: 2, volume: 1 }));

    expect(screen.getByText('111.0')).toBeTruthy();
    expect(screen.queryByText('2.0')).toBeNull();
  });

  it('keeps the live values when a text size change remounts the legend', () => {
    const liveTail = createLiveTail();
    render(
      <NativeChartLegendOverlay
        bars={bars}
        downColor="#f04465"
        frame={frame}
        interval="15"
        isLoading={false}
        leftToolRailLayout={null}
        liveMarket={market}
        mutedTextColor="#8a8f98"
        pricePrecision={0.1}
        subscribeLiveTail={liveTail.subscribe}
        symbol="BTC-USD"
        textColor="#f0f3fa"
        upColor="#12c48b"
      />,
    );
    act(() => liveTail.publish({ market, time: 2, open: 106, high: 118, low: 101, close: 117, volume: 13 }));
    const beforeRemount = screen.getByText('117.0');

    act(() => Dimensions.setFontScale(2));

    expect(screen.getByText('117.0')).not.toBe(beforeRemount);
    expect(screen.queryByText('111.0')).toBeNull();
  });
});
