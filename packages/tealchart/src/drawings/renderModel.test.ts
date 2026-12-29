import type { DrawingCoordinateSpace } from './coordinates';
import type { LongPositionDrawing, UserDrawing, UserDrawingAnchor, UserDrawingState, UserDrawingStyle } from './types';

import { afterEach, describe, expect, it } from 'vitest';

import { clearChartStoreCache } from '../state/chartState';
import {
  resolveUserDrawingHandlePoints,
  resolveUserDrawingPressureStrokeSegments,
  resolveUserDrawingRenderEntries,
  resolveUserDrawingRenderEntriesFromSlices,
  resolveUserDrawingScreenBounds,
  resolveUserDrawingSelectionActionAnchor,
  resolveUserDrawingSelectionActionAnchorFromDrawings,
} from './renderModel';
import {
  beginUserDrawingMeasure,
  createUserDrawingState,
  setUserDrawingMeasureMode,
  updateUserDrawingMeasure,
} from './input';

const style: UserDrawingStyle = {
  lineColor: '#f5c542',
  lineWidth: 2,
  lineStyle: 'solid',
};

const space: DrawingCoordinateSpace = {
  viewport: {
    startTime: 0,
    endTime: 100,
    priceMin: 0,
    priceMax: 100,
  },
  pane: {
    id: 'main',
    top: 0,
    height: 100,
    bottom: 100,
    yMin: 0,
    yMax: 100,
  },
  chartLeft: 0,
  chartRight: 100,
};

const lowerPaneSpace: DrawingCoordinateSpace = {
  ...space,
  pane: {
    id: 'macd',
    top: 100,
    height: 80,
    bottom: 180,
    yMin: -10,
    yMax: 10,
  },
};

describe('user drawing render model', () => {
  afterEach(() => {
    clearChartStoreCache();
  });

  it('renders temporary measure overlays as draft date-price ranges', () => {
    const started = beginUserDrawingMeasure(
      setUserDrawingMeasureMode(createUserDrawingState(), 'on'),
      { paneId: 'main', anchor: { time: 10, price: 20 } },
      { now: () => 5, style },
    );
    const measured = updateUserDrawingMeasure(started, { paneId: 'main', anchor: { time: 30, price: 50 } });

    const entries = resolveUserDrawingRenderEntries(measured);

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      phase: 'draft',
      selected: false,
      drawing: {
        id: '__measure__',
        kind: 'datePriceRange',
        paneId: 'main',
        points: [
          { time: 10, price: 20 },
          { time: 30, price: 50 },
        ],
      },
    });
  });

  it('derives render entries from drawing state slices', () => {
    const state = createUserDrawingState({
      drawings: [
        {
          id: 'line',
          kind: 'trendLine',
          extend: 'none',
          paneId: 'main',
          visible: true,
          locked: false,
          createdAt: 1,
          updatedAt: 1,
          style,
          points: [
            { time: 10, price: 20 },
            { time: 30, price: 50 },
          ],
        },
      ],
      draft: {
        tool: 'trendLine',
        paneId: 'main',
        anchors: [{ time: 40, price: 60 }],
        style,
        startedAt: 2,
      },
      selection: {
        drawingId: 'line',
      },
    });
    const options = { draftPreviewAnchor: { time: 60, price: 80 }, now: 5 };

    expect(
      resolveUserDrawingRenderEntriesFromSlices({
        draft: state.draft,
        drawings: state.drawings,
        measure: state.measure,
        selection: state.selection,
        options,
      }),
    ).toEqual(resolveUserDrawingRenderEntries(state, options));
  });

  it('derives pressure-weighted stroke segments from matched anchors and screen points', () => {
    expect(
      resolveUserDrawingPressureStrokeSegments(
        [
          { time: 10, price: 90, pressure: 0 },
          { time: 50, price: 50, pressure: 0 },
          { time: 90, price: 90, pressure: 1 },
        ],
        [
          { x: 10, y: 10 },
          { x: 50, y: 50 },
          { x: 90, y: 10 },
        ],
        8,
        'solid',
      ),
    ).toEqual([
      { start: { x: 10, y: 10 }, end: { x: 50, y: 50 }, lineWidth: 2, lineDashOffset: 0 },
      { start: { x: 50, y: 50 }, end: { x: 90, y: 10 }, lineWidth: 5, lineDashOffset: Math.hypot(40, -40) },
    ]);
  });

  it('keeps legacy freehand paths on the single-stroke render path when pressure is absent', () => {
    expect(
      resolveUserDrawingPressureStrokeSegments(
        [
          { time: 10, price: 90 },
          { time: 50, price: 50 },
        ],
        [
          { x: 10, y: 10 },
          { x: 50, y: 50 },
        ],
        8,
        'solid',
      ),
    ).toEqual([]);
  });

  it('derives dash offsets for dashed and dotted pressure segments', () => {
    const anchors = [
      { time: 10, price: 90, pressure: 0 },
      { time: 50, price: 50, pressure: 0 },
      { time: 90, price: 90, pressure: 1 },
    ];
    const points = [
      { x: 10, y: 10 },
      { x: 50, y: 50 },
      { x: 90, y: 10 },
    ];

    expect(resolveUserDrawingPressureStrokeSegments(anchors, points, 8, 'dashed')).toMatchObject([
      { lineWidth: 2, lineDashOffset: 0 },
      { lineWidth: 5, lineDashOffset: Math.hypot(40, 40) },
    ]);
    expect(resolveUserDrawingPressureStrokeSegments(anchors, points, 8, 'dotted')).toMatchObject([
      { lineWidth: 2, lineDashOffset: 0 },
      { lineWidth: 5, lineDashOffset: Math.hypot(40, 40) },
    ]);
  });

  it('marks committed selection and appends draft previews', () => {
    const state: UserDrawingState = {
      version: 1,
      activeTool: 'trendLine',
      selection: { drawingId: 'line' },
      drawings: [
        {
          id: 'line',
          kind: 'trendLine',
          paneId: 'main',
          visible: true,
          locked: false,
          createdAt: 1,
          updatedAt: 1,
          style,
          points: [
            { time: 0, price: 50 },
            { time: 50, price: 50 },
          ],
          extend: 'none',
        },
      ],
      draft: {
        tool: 'rectangle',
        paneId: 'main',
        anchors: [{ time: 10, price: 90 }],
        style,
        startedAt: 2,
      },
      textEdit: null,
    };

    const entries = resolveUserDrawingRenderEntries(state, {
      draftPreviewAnchor: { time: 90, price: 10 },
      draftId: 'draft',
    });

    expect(entries.map((entry) => [entry.drawing.id, entry.phase, entry.selected])).toEqual([
      ['line', 'committed', true],
      ['draft', 'draft', false],
    ]);
    expect(entries[1]?.drawing).toMatchObject({
      kind: 'rectangle',
      points: [
        { time: 10, price: 90 },
        { time: 90, price: 10 },
      ],
    });
  });

  it.each([
    {
      start: { time: 10, price: 90 },
      end: { time: 90, price: 10 },
    },
    {
      start: { time: 90, price: 10 },
      end: { time: 10, price: 90 },
    },
  ])('resolves drag placement draft geometry to the same anchors as committed geometry', ({ start, end }) => {
    const draftState: UserDrawingState = {
      version: 1,
      activeTool: 'rectangle',
      selection: null,
      drawings: [],
      draft: {
        tool: 'rectangle',
        paneId: 'main',
        anchors: [start],
        style,
        startedAt: 2,
      },
      textEdit: null,
    };
    const committedState: UserDrawingState = {
      ...draftState,
      activeTool: 'select',
      draft: null,
      selection: { drawingId: 'rect' },
      drawings: [
        {
          id: 'rect',
          kind: 'rectangle',
          paneId: 'main',
          visible: true,
          locked: false,
          createdAt: 2,
          updatedAt: 2,
          style,
          points: [start, end],
        },
      ],
    };

    const draftEntry = resolveUserDrawingRenderEntries(draftState, {
      draftPreviewAnchor: end,
      draftId: 'draft-rect',
      now: 2,
    })[0];
    const committedEntry = resolveUserDrawingRenderEntries(committedState)[0];

    expect(draftEntry).toBeDefined();
    expect(committedEntry).toBeDefined();
    expect(draftEntry).toMatchObject({
      phase: 'draft',
      drawing: {
        id: 'draft-rect',
        kind: 'rectangle',
        points: [start, end],
      },
    });
    expect({ ...draftEntry!.drawing, id: 'rect' }).toEqual(committedEntry!.drawing);
  });

  it('keeps drag-seeded multi-anchor drafts renderable after drag release', () => {
    const dragSeedTools = [
      'triangle',
      'curve',
      'arc',
      'polyline',
      'rotatedRectangle',
      'parallelChannel',
      'regressionTrend',
      'flatTopBottom',
      'pitchfork',
      'schiffPitchfork',
      'modifiedSchiffPitchfork',
      'insidePitchfork',
      'pitchfan',
      'trendBasedFibExtension',
      'fibWedge',
      'fibChannel',
      'trendBasedFibTime',
      'projection',
      'sector',
    ] as const;

    for (const tool of dragSeedTools) {
      const state: UserDrawingState = {
        version: 1,
        activeTool: tool,
        selection: null,
        drawings: [],
        draft: {
          tool,
          paneId: 'main',
          anchors: [
            { time: 10, price: 90 },
            { time: 40, price: 60 },
          ],
          style,
          startedAt: 2,
        },
        textEdit: null,
      };

      expect(resolveUserDrawingRenderEntries(state), tool).toHaveLength(1);
      expect(resolveUserDrawingRenderEntries(state)[0]?.drawing, tool).toMatchObject({
        id: '__draft__',
        kind: tool,
        points: [
          { time: 10, price: 90 },
          { time: 40, price: 60 },
          { time: 40, price: 60 },
        ],
      });
    }
  });

  it.each(['longPosition', 'shortPosition'] as const)(
    'holds the unplaced level of a %s draft on the entry, so no level reads as invalid',
    (tool) => {
      const entry = { time: 10, price: 90 };
      const draft = { tool, paneId: 'main', style, startedAt: 2 };
      const state: UserDrawingState = {
        version: 1, activeTool: tool, selection: null, drawings: [], draft: { ...draft, anchors: [entry] }, textEdit: null,
      };
      const points = (anchors: UserDrawingAnchor[], draftPreviewAnchor?: UserDrawingAnchor) => {
        const drawing = resolveUserDrawingRenderEntries({ ...state, draft: { ...draft, anchors } }, { draftPreviewAnchor })[0]!
          .drawing;
        return (drawing as LongPositionDrawing).points;
      };
      const level = { time: 40, price: 60 };
      const held = { time: 40, price: 90 };

      expect(points([entry], level)).toEqual([entry, level, held]);
      expect(points([entry, level])).toEqual([entry, level, held]);
      // The pointer is still on the side of the placed level: at the click, or on its way across the entry.
      expect(points([entry, level], { ...level })).toEqual([entry, level, held]);
      expect(points([entry, level], { time: 45, price: 80 })).toEqual([entry, level, { time: 45, price: 90 }]);
      // Past the entry it follows the pointer.
      expect(points([entry, level], { time: 50, price: 99 })).toEqual([entry, level, { time: 50, price: 99 }]);
    },
  );

  it('keeps drag-seeded bars pattern drafts renderable after drag release', () => {
    const bars = [
      { time: 10, open: 100, high: 104, low: 99, close: 102 },
      { time: 40, open: 102, high: 105, low: 101, close: 101 },
    ];
    const state: UserDrawingState = {
      version: 1,
      activeTool: 'barsPattern',
      selection: null,
      drawings: [],
      draft: {
        tool: 'barsPattern',
        paneId: 'main',
        anchors: [
          { time: 10, price: 90 },
          { time: 40, price: 60 },
        ],
        barsPatternBars: bars,
        style,
        startedAt: 2,
      },
      textEdit: null,
    };

    expect(resolveUserDrawingRenderEntries(state)).toHaveLength(1);
    expect(resolveUserDrawingRenderEntries(state)[0]?.drawing).toMatchObject({
      id: '__draft__',
      kind: 'barsPattern',
      points: [
        { time: 10, price: 90 },
        { time: 40, price: 60 },
        { time: 40, price: 60 },
      ],
      bars,
    });
  });

  it('keeps drag-seeded four-anchor drafts renderable after drag release', () => {
    const dragSeedTools = ['doubleCurve', 'disjointChannel', 'trianglePattern', 'abcdPattern'] as const;

    for (const tool of dragSeedTools) {
      const state: UserDrawingState = {
        version: 1,
        activeTool: tool,
        selection: null,
        drawings: [],
        draft: {
          tool,
          paneId: 'main',
          anchors: [
            { time: 10, price: 90 },
            { time: 40, price: 60 },
          ],
          style,
          startedAt: 2,
        },
        textEdit: null,
      };

      expect(resolveUserDrawingRenderEntries(state), tool).toHaveLength(1);
      expect(resolveUserDrawingRenderEntries(state)[0]?.drawing, tool).toMatchObject({
        id: '__draft__',
        kind: tool,
        points: [
          { time: 10, price: 90 },
          { time: 40, price: 60 },
          { time: 40, price: 60 },
          { time: 40, price: 60 },
        ],
      });
    }
  });

  it('keeps drag-seeded five-anchor pattern drafts renderable after drag release', () => {
    const dragSeedTools = [
      'xabcdPattern',
      'cypherPattern',
      'threeDrivesPattern',
      'headShouldersPattern',
      'elliottImpulseWave',
      'elliottTripleComboWave',
      'elliottTriangleWave',
    ] as const;

    for (const tool of dragSeedTools) {
      const state: UserDrawingState = {
        version: 1,
        activeTool: tool,
        selection: null,
        drawings: [],
        draft: {
          tool,
          paneId: 'main',
          anchors: [
            { time: 10, price: 90 },
            { time: 40, price: 60 },
          ],
          style,
          startedAt: 2,
        },
        textEdit: null,
      };

      expect(resolveUserDrawingRenderEntries(state), tool).toHaveLength(1);
      expect(resolveUserDrawingRenderEntries(state)[0]?.drawing, tool).toMatchObject({
        id: '__draft__',
        kind: tool,
        points: [
          { time: 10, price: 90 },
          { time: 40, price: 60 },
          { time: 40, price: 60 },
          { time: 40, price: 60 },
          { time: 40, price: 60 },
        ],
      });
    }
  });

  it('keeps drag-seeded multi-anchor drafts renderable during active drag preview', () => {
    const state: UserDrawingState = {
      version: 1,
      activeTool: 'parallelChannel',
      selection: null,
      drawings: [],
      draft: {
        tool: 'parallelChannel',
        paneId: 'main',
        anchors: [{ time: 10, price: 90 }],
        style,
        startedAt: 2,
      },
      textEdit: null,
    };

    expect(
      resolveUserDrawingRenderEntries(state, {
        draftPreviewAnchor: { time: 40, price: 60 },
      })[0]?.drawing,
    ).toMatchObject({
      id: '__draft__',
      kind: 'parallelChannel',
      points: [
        { time: 10, price: 90 },
        { time: 40, price: 60 },
        { time: 40, price: 60 },
      ],
    });
  });

  it('marks every drawing in a grouped selection as selected', () => {
    const state: UserDrawingState = {
      version: 1,
      activeTool: 'select',
      selection: { drawingId: 'a', drawingIds: ['a', 'b'] },
      drawings: [
        {
          id: 'a',
          kind: 'horizontalLine',
          paneId: 'main',
          visible: true,
          locked: false,
          createdAt: 1,
          updatedAt: 1,
          style,
          price: 50,
        },
        {
          id: 'b',
          kind: 'verticalLine',
          paneId: 'main',
          visible: true,
          locked: false,
          createdAt: 1,
          updatedAt: 1,
          style,
          time: 25,
        },
      ],
      draft: null,
      textEdit: null,
    };

    expect(resolveUserDrawingRenderEntries(state).map((entry) => [entry.drawing.id, entry.selected])).toEqual([
      ['a', true],
      ['b', true],
    ]);
  });

  it('resolves selection handles for rectangle corners', () => {
    expect(
      resolveUserDrawingHandlePoints(
        {
          id: 'rect',
          kind: 'rectangle',
          paneId: 'main',
          visible: true,
          locked: false,
          createdAt: 1,
          updatedAt: 1,
          style,
          points: [
            { time: 10, price: 90 },
            { time: 90, price: 10 },
          ],
        },
        space,
      ),
    ).toEqual([
      { x: 10, y: 10 },
      { x: 90, y: 10 },
      { x: 90, y: 90 },
      { x: 10, y: 90 },
    ]);
  });

  it('resolves selection handles for info line endpoints', () => {
    expect(
      resolveUserDrawingHandlePoints(
        {
          id: 'info',
          kind: 'infoLine',
          paneId: 'main',
          visible: true,
          locked: false,
          createdAt: 1,
          updatedAt: 1,
          style,
          points: [
            { time: 10, price: 90 },
            { time: 90, price: 10 },
          ],
        },
        space,
      ),
    ).toEqual([
      { x: 10, y: 10 },
      { x: 90, y: 90 },
    ]);
  });

  it('resolves selection handles for trend angle endpoints', () => {
    expect(
      resolveUserDrawingHandlePoints(
        {
          id: 'angle',
          kind: 'trendAngle',
          paneId: 'main',
          visible: true,
          locked: false,
          createdAt: 1,
          updatedAt: 1,
          style,
          points: [
            { time: 10, price: 90 },
            { time: 90, price: 10 },
          ],
        },
        space,
      ),
    ).toEqual([
      { x: 10, y: 10 },
      { x: 90, y: 90 },
    ]);
  });

  it('resolves selection handles for horizontal ray anchors', () => {
    expect(
      resolveUserDrawingHandlePoints(
        {
          id: 'horizontal-ray',
          kind: 'horizontalRay',
          paneId: 'main',
          visible: true,
          locked: false,
          createdAt: 1,
          updatedAt: 1,
          style,
          point: { time: 30, price: 70 },
        },
        space,
      ),
    ).toEqual([{ x: 30, y: 30 }]);
  });

  it('resolves selection handles for cross line anchors', () => {
    expect(
      resolveUserDrawingHandlePoints(
        {
          id: 'cross-line',
          kind: 'crossLine',
          paneId: 'main',
          visible: true,
          locked: false,
          createdAt: 1,
          updatedAt: 1,
          style,
          point: { time: 30, price: 70 },
        },
        space,
      ),
    ).toEqual([{ x: 30, y: 30 }]);
  });

  it('resolves selection handles for price range corners', () => {
    expect(
      resolveUserDrawingHandlePoints(
        {
          id: 'range',
          kind: 'priceRange',
          paneId: 'main',
          visible: true,
          locked: false,
          createdAt: 1,
          updatedAt: 1,
          style,
          points: [
            { time: 10, price: 90 },
            { time: 90, price: 10 },
          ],
        },
        space,
      ),
    ).toEqual([
      { x: 10, y: 10 },
      { x: 90, y: 10 },
      { x: 90, y: 90 },
      { x: 10, y: 90 },
    ]);
  });

  it('resolves selection handles for regression trend anchors', () => {
    const regressionSpace: DrawingCoordinateSpace = {
      ...space,
      bars: [
        { time: 10, open: 50, high: 62, low: 48, close: 60, volume: 1 },
        { time: 50, open: 60, high: 72, low: 58, close: 70, volume: 1 },
        { time: 90, open: 70, high: 82, low: 68, close: 80, volume: 1 },
      ],
    };

    expect(
      resolveUserDrawingHandlePoints(
        {
          id: 'regression',
          kind: 'regressionTrend',
          paneId: 'main',
          visible: true,
          locked: false,
          createdAt: 1,
          updatedAt: 1,
          style,
          points: [
            { time: 10, price: 50 },
            { time: 90, price: 50 },
            { time: 10, price: 80 },
          ],
        },
        regressionSpace,
      ),
    ).toEqual([
      { x: 10, y: 40 },
      { x: 90, y: 20 },
      { x: 10, y: 20 },
    ]);
  });

  it('resolves selection handles for date range boundaries', () => {
    expect(
      resolveUserDrawingHandlePoints(
        {
          id: 'date-range',
          kind: 'dateRange',
          paneId: 'main',
          visible: true,
          locked: false,
          createdAt: 1,
          updatedAt: 1,
          style,
          points: [
            { time: 10, price: 90 },
            { time: 90, price: 10 },
          ],
        },
        space,
      ),
    ).toEqual([
      { x: 10, y: 50 },
      { x: 90, y: 50 },
    ]);
  });

  it('resolves selection handles for Fibonacci retracement endpoints', () => {
    expect(
      resolveUserDrawingHandlePoints(
        {
          id: 'fib',
          kind: 'fibRetracement',
          paneId: 'main',
          visible: true,
          locked: false,
          createdAt: 1,
          updatedAt: 1,
          style,
          points: [
            { time: 10, price: 90 },
            { time: 90, price: 10 },
          ],
        },
        space,
      ),
    ).toEqual([
      { x: 10, y: 10 },
      { x: 90, y: 90 },
    ]);
  });

  it('resolves selection handles for Fibonacci extension endpoints', () => {
    expect(
      resolveUserDrawingHandlePoints(
        {
          id: 'fib-ext',
          kind: 'fibExtension',
          paneId: 'main',
          visible: true,
          locked: false,
          createdAt: 1,
          updatedAt: 1,
          style,
          points: [
            { time: 10, price: 90 },
            { time: 90, price: 10 },
          ],
        },
        space,
      ),
    ).toEqual([
      { x: 10, y: 10 },
      { x: 90, y: 90 },
    ]);
  });

  it('resolves selection handles for path points', () => {
    expect(
      resolveUserDrawingHandlePoints(
        {
          id: 'path',
          kind: 'path',
          paneId: 'main',
          visible: true,
          locked: false,
          createdAt: 1,
          updatedAt: 1,
          style,
          points: [
            { time: 10, price: 90 },
            { time: 50, price: 50 },
            { time: 90, price: 90 },
          ],
        },
        space,
      ),
    ).toEqual([
      { x: 10, y: 10 },
      { x: 50, y: 50 },
      { x: 90, y: 10 },
    ]);
  });

  it('resolves padded screen bounds for selected rectangle geometry', () => {
    expect(
      resolveUserDrawingScreenBounds(
        {
          id: 'rect',
          kind: 'rectangle',
          paneId: 'main',
          visible: true,
          locked: false,
          createdAt: 1,
          updatedAt: 1,
          style,
          points: [
            { time: 10, price: 90 },
            { time: 90, price: 10 },
          ],
        },
        space,
        { padding: 4, minTargetSize: 16 },
      ),
    ).toEqual({ x: 6, y: 6, width: 88, height: 88 });
  });

  it('keeps single-anchor selection action targets usable', () => {
    expect(
      resolveUserDrawingScreenBounds(
        {
          id: 'label',
          kind: 'priceLabel',
          paneId: 'main',
          visible: true,
          locked: false,
          createdAt: 1,
          updatedAt: 1,
          style,
          point: { time: 50, price: 50 },
          text: 'Entry',
          textAlign: 'center',
        },
        space,
        { padding: 4, minTargetSize: 20 },
      ),
    ).toEqual({ x: 40, y: 40, width: 20, height: 20 });
  });

  it('uses rendered geometry bounds for extended line selections', () => {
    expect(
      resolveUserDrawingScreenBounds(
        {
          id: 'extended',
          kind: 'extendedLine',
          paneId: 'main',
          visible: true,
          locked: false,
          createdAt: 1,
          updatedAt: 1,
          style,
          points: [
            { time: 25, price: 75 },
            { time: 75, price: 25 },
          ],
        },
        space,
        { padding: 0, minTargetSize: 0 },
      ),
    ).toEqual({ x: 0, y: 0, width: 100, height: 100 });
  });

  it('resolves selection action anchor from visible selected drawings', () => {
    const state: UserDrawingState = {
      version: 1,
      activeTool: 'select',
      selection: { drawingId: 'rect' },
      drawings: [
        {
          id: 'rect',
          kind: 'rectangle',
          paneId: 'main',
          visible: true,
          locked: false,
          createdAt: 1,
          updatedAt: 1,
          style,
          points: [
            { time: 10, price: 90 },
            { time: 90, price: 10 },
          ],
        },
      ],
      draft: null,
      textEdit: null,
    };

    expect(resolveUserDrawingSelectionActionAnchor(state, { main: space }, { padding: 4, minTargetSize: 16 })).toEqual({
      anchor: { x: 50, y: 6 },
      bounds: { x: 6, y: 6, width: 88, height: 88 },
      drawingIds: ['rect'],
      paneIds: ['main'],
      primaryPaneId: 'main',
    });
  });

  it('resolves selected action anchors without depending on drawing array indexing', () => {
    const unselectedDrawings: UserDrawing[] = Array.from({ length: 80 }, (_, index) => ({
      id: `unselected-${index}`,
      kind: 'horizontalLine',
      paneId: 'main',
      visible: true,
      locked: false,
      createdAt: 1,
      updatedAt: 1,
      price: index,
      style,
    }));
    const selectedDrawing: UserDrawing = {
      id: 'selected-line',
      kind: 'trendLine',
      paneId: 'main',
      visible: true,
      locked: false,
      createdAt: 1,
      updatedAt: 1,
      style,
      points: [
        { time: 10, price: 90 },
        { time: 40, price: 60 },
      ],
      extend: 'none',
    };

    const anchor = resolveUserDrawingSelectionActionAnchorFromDrawings({
      drawings: [...unselectedDrawings, selectedDrawing],
      selection: { drawingId: selectedDrawing.id },
      spacesByPaneId: { main: space },
      options: { padding: 2, minTargetSize: 12 },
    });

    expect(anchor).toEqual({
      anchor: { x: 25, y: 8 },
      bounds: { x: 8, y: 8, width: 34, height: 34 },
      drawingIds: ['selected-line'],
      paneIds: ['main'],
      primaryPaneId: 'main',
    });
  });

  it('resolves grouped selection action bounds across panes', () => {
    const state: UserDrawingState = {
      version: 1,
      activeTool: 'select',
      selection: { drawingId: 'line', drawingIds: ['line', 'marker'] },
      drawings: [
        {
          id: 'line',
          kind: 'trendLine',
          paneId: 'main',
          visible: true,
          locked: false,
          createdAt: 1,
          updatedAt: 1,
          style,
          points: [
            { time: 10, price: 90 },
            { time: 20, price: 80 },
          ],
          extend: 'none',
        },
        {
          id: 'marker',
          kind: 'arrowMarkUp',
          paneId: 'macd',
          visible: true,
          locked: false,
          createdAt: 1,
          updatedAt: 1,
          style,
          point: { time: 90, price: 0 },
        },
      ],
      draft: null,
      textEdit: null,
    };

    expect(
      resolveUserDrawingSelectionActionAnchor(
        state,
        new Map([
          ['main', space],
          ['macd', lowerPaneSpace],
        ]),
        { padding: 2, minTargetSize: 12 },
      ),
    ).toEqual({
      anchor: { x: 54.5, y: 8 },
      bounds: { x: 8, y: 8, width: 93, height: 158 },
      drawingIds: ['line', 'marker'],
      paneIds: ['main', 'macd'],
      primaryPaneId: 'main',
    });
  });

  it('preserves grouped selection order for drawing ids and primary pane', () => {
    const state: UserDrawingState = {
      version: 1,
      activeTool: 'select',
      selection: { drawingId: 'marker', drawingIds: ['marker', 'line'] },
      drawings: [
        {
          id: 'line',
          kind: 'trendLine',
          paneId: 'main',
          visible: true,
          locked: false,
          createdAt: 1,
          updatedAt: 1,
          style,
          points: [
            { time: 10, price: 90 },
            { time: 20, price: 80 },
          ],
          extend: 'none',
        },
        {
          id: 'marker',
          kind: 'arrowMarkUp',
          paneId: 'macd',
          visible: true,
          locked: false,
          createdAt: 1,
          updatedAt: 1,
          style,
          point: { time: 90, price: 0 },
        },
      ],
      draft: null,
      textEdit: null,
    };

    expect(
      resolveUserDrawingSelectionActionAnchor(
        state,
        new Map([
          ['main', space],
          ['macd', lowerPaneSpace],
        ]),
        { padding: 2, minTargetSize: 12 },
      ),
    ).toMatchObject({
      drawingIds: ['marker', 'line'],
      paneIds: ['macd', 'main'],
      primaryPaneId: 'macd',
    });
  });

  it('resolves selection action anchors from drawing and selection slices', () => {
    const state: UserDrawingState = {
      version: 1,
      activeTool: 'select',
      selection: { drawingId: 'marker', drawingIds: ['marker', 'line'] },
      drawings: [
        {
          id: 'line',
          kind: 'trendLine',
          paneId: 'main',
          visible: true,
          locked: false,
          createdAt: 1,
          updatedAt: 1,
          style,
          points: [
            { time: 10, price: 90 },
            { time: 20, price: 80 },
          ],
          extend: 'none',
        },
        {
          id: 'marker',
          kind: 'arrowMarkUp',
          paneId: 'macd',
          visible: true,
          locked: false,
          createdAt: 1,
          updatedAt: 1,
          style,
          point: { time: 90, price: 0 },
        },
      ],
      draft: null,
      textEdit: null,
    };
    const spaces = new Map([
      ['main', space],
      ['macd', lowerPaneSpace],
    ]);

    expect(
      resolveUserDrawingSelectionActionAnchorFromDrawings({
        drawings: state.drawings,
        selection: state.selection,
        spacesByPaneId: spaces,
        options: { padding: 2, minTargetSize: 12 },
      }),
    ).toEqual(resolveUserDrawingSelectionActionAnchor(state, spaces, { padding: 2, minTargetSize: 12 }));
  });

  it('resolves a fallback selection action anchor for hidden selected drawings', () => {
    const state: UserDrawingState = {
      version: 1,
      activeTool: 'select',
      selection: { drawingId: 'hidden' },
      drawings: [
        {
          id: 'hidden',
          kind: 'horizontalLine',
          paneId: 'main',
          visible: false,
          locked: false,
          createdAt: 1,
          updatedAt: 1,
          style,
          price: 50,
        },
      ],
      draft: null,
      textEdit: null,
    };

    expect(resolveUserDrawingSelectionActionAnchor(state, { main: space }, { padding: 4, minTargetSize: 16 })).toEqual({
      anchor: { x: 12, y: 4 },
      bounds: { x: 4, y: 4, width: 16, height: 16 },
      drawingIds: ['hidden'],
      paneIds: ['main'],
      primaryPaneId: 'main',
    });
  });
});
