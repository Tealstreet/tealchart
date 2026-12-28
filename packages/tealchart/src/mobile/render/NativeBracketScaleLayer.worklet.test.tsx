import type { ReactElement, ReactNode } from 'react';
import type { NativeBracketScaleLayer as Layer } from './NativeBracketScaleLayer';

import { resolve } from 'node:path';

import * as React from 'react';

import * as SkiaModule from '@shopify/react-native-skia';
import { beforeAll, describe, expect, it } from 'vitest';

import { loadNativeModule } from '../../test/loadNativeModule';
import { createNativeChartFrameFromPanes } from './nativeChartFrame';

type Props = Parameters<typeof Layer>[0];

const frame = createNativeChartFrameFromPanes({
  dimensions: { width: 400, height: 420, margins: { left: 0, right: 60, top: 0, bottom: 20 } },
  panes: [{ id: 'main', type: 'main', top: 0, height: 400, yMin: 0, yMax: 200 }],
});
const CONFIG = { size: 1, lotSize: 0.01, tickSize: 0.5, minSize: 0.01 };
const shared = <T,>(value: T) => ({ value });
let ScaleLayer: typeof Layer;

/** Renders the layer and reads every derived value it hands Skia, as the UI runtime does each frame. */
function drawnTexts(drag: Props['view']['drag']['value']): { text: string; y: number }[] {
  const texts: { text: string; y: number }[] = [];
  const walk = (node: ReactNode): void => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!React.isValidElement(node)) return;
    const { type, props } = node as ReactElement<Record<string, unknown>>;
    const read = Object.fromEntries(
      Object.entries(props).map(([key, value]) => [
        key,
        value && typeof value === 'object' && 'value' in value ? value.value : value,
      ]),
    );
    if (type === SkiaModule.Text) texts.push({ text: String(read.text), y: Number(read.y) });
    if (typeof type === 'function' && !Object.values(SkiaModule).includes(type as never)) {
      walk((type as (props: unknown) => ReactNode)(props));
    } else {
      walk(props.children as ReactNode);
    }
  };
  walk(
    <ScaleLayer
      axisFont={SkiaModule.Skia.Font(undefined, 12)}
      frame={frame}
      pricePrecision={1}
      sharedViewport={
        {
          startTime: shared(0),
          endTime: shared(1),
          priceMin: shared(0),
          priceMax: shared(200),
        } as Props['sharedViewport']
      }
      view={
        {
          held: {
            id: 1,
            side: 'tp',
            firstPrice: 120,
            anchorX: 170,
            color: '#0f0',
            config: CONFIG,
          },
          positionData: { entryPrice: 100, notional: 100, isLong: true },
          drag: shared(drag),
          symbol: 'BTCUSD',
          tail: shared(null),
        } as unknown as Props['view']
      }
    />,
  );
  return texts;
}

describe('the held Scale line on the UI thread', () => {
  beforeAll(() => {
    ScaleLayer = loadNativeModule(resolve('src/mobile/render/NativeBracketScaleLayer.tsx'))
      .NativeBracketScaleLayer as typeof Layer;
  }, 90_000);

  it.each([
    ['while it waits for a grabber', null, 1],
    ['while a grabber is dragged', { count: 5, price: 170, x: 200, y: 60 }, 2],
  ])('draws %s without calling a JS-only function', (_when, drag, priceTags) => {
    const texts = drawnTexts(drag);
    expect(texts.map(({ text }) => text)).toEqual(expect.arrayContaining(['1', '2', '5', '10']));
    expect(texts.filter(({ text }) => /^1[27]0/.test(text))).toHaveLength(priceTags);
    expect(texts.every(({ y }) => Number.isFinite(y))).toBe(true);
  });
});
