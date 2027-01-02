import type { ReactElement, ReactNode } from 'react';

import { describe, expect, it } from 'vitest';

import type { UserDrawingState } from '../../drawings';

import {
  createUserDrawingState,
  DEFAULT_USER_DRAWING_STYLE,
  resolveUserDrawingRenderEntriesFromSlices,
} from '../../drawings';
import {
  AnimatedNativeDraftAnchors,
  AnimatedNativeUserDrawingImpl,
  NativeUserDrawingLayerImpl,
} from './NativeUserDrawingLayer';
import { createNativeChartFrameFromPanes } from './nativeChartFrame';
import { sharedTimeToNativeX } from './nativeSharedViewport';

function shared<T>(value: T) {
  return { value };
}

function flattenElements(node: ReactNode): ReactElement[] {
  if (!node) return [];
  if (Array.isArray(node)) return node.flatMap(flattenElements);
  if (typeof node === 'object' && 'type' in node && 'props' in node) return [node as ReactElement];
  return [];
}

const frame = createNativeChartFrameFromPanes({
  dimensions: {
    width: 390,
    height: 480,
    margins: { bottom: 32, left: 62, right: 76, top: 36 },
  },
  panes: [{ id: 'main', type: 'main', top: 36, height: 412, yMin: 62000, yMax: 66000 }],
});

const sharedViewport = {
  startTime: shared(0),
  endTime: shared(100),
  priceMin: shared(62000),
  priceMax: shared(66000),
};

const plotPrimitiveClip = {
  value: {
    x: frame.contentLeft,
    y: frame.mainPane.top,
    width: frame.contentWidth,
    height: frame.mainPane.height,
  },
};

function createLayerProps(state: UserDrawingState) {
  return {
    draftAnchorColor: state.draft?.style.lineColor,
    draftAnchors: state.draft?.anchors ?? [],
    entries: resolveUserDrawingRenderEntriesFromSlices({
      draft: state.draft,
      drawings: state.drawings,
      measure: state.measure,
      selection: state.selection,
    }),
    frame,
    plotPrimitiveClip,
    sharedViewport,
  };
}

describe('NativeUserDrawingLayer', () => {
  it.each([
    ['brush', [0, 3]],
    ['highlighter', [0, 3]],
    ['path', [0, 1, 2, 3]],
  ] as const)('draws the handles of a selected %s on points %j', (kind, withHandle) => {
    const points = [0, 25, 50, 75].map((time) => ({ time, price: 64000 }));
    const element = AnimatedNativeUserDrawingImpl({
      drawing: {
        id: kind,
        kind,
        paneId: 'main',
        visible: true,
        locked: false,
        createdAt: 1,
        updatedAt: 1,
        style: DEFAULT_USER_DRAWING_STYLE,
        points,
      },
      frame,
      opacity: 1,
      selected: true,
      sharedViewport: sharedViewport as never,
    }) as ReactElement;

    const handles = flattenElements(element.props.children).find((child) => child.props.style === 'fill');
    const circles = handles?.props.path.value.addCircle.mock.calls as number[][];
    expect(circles.map(([x]) => x)).toEqual(
      withHandle.map((index) => sharedTimeToNativeX(points[index].time, sharedViewport as never, frame)),
    );
  });

  it('renders a draft anchor marker before a two-point drawing has preview geometry', () => {
    const anchor = { time: 25, price: 63500 };
    const layer = NativeUserDrawingLayerImpl(
      createLayerProps(createUserDrawingState({
        activeTool: 'trendLine',
        draft: {
          tool: 'trendLine',
          paneId: 'main',
          anchors: [anchor],
          style: DEFAULT_USER_DRAWING_STYLE,
          startedAt: 1,
        },
      })),
    ) as ReactElement;

    const draftAnchorLayer = flattenElements(layer.props.children).find(
      (child) => child.type === AnimatedNativeDraftAnchors,
    );

    expect(draftAnchorLayer?.props).toMatchObject({
      anchors: [anchor],
      color: DEFAULT_USER_DRAWING_STYLE.lineColor,
    });
  });

  it('keeps each placed draft anchor visible for multi-point drawing tools', () => {
    const anchors = [
      { time: 25, price: 63500 },
      { time: 50, price: 64500 },
    ];
    const layer = NativeUserDrawingLayerImpl(
      createLayerProps(createUserDrawingState({
        activeTool: 'triangle',
        draft: {
          tool: 'triangle',
          paneId: 'main',
          anchors,
          style: DEFAULT_USER_DRAWING_STYLE,
          startedAt: 1,
        },
      })),
    ) as ReactElement;

    const draftAnchorLayer = flattenElements(layer.props.children).find(
      (child) => child.type === AnimatedNativeDraftAnchors,
    );

    expect(draftAnchorLayer?.props.anchors).toEqual(anchors);
  });
});
