import type { SharedSessionEvent, SharedUnsentEdits } from '../collab/SharedDrawingSession';
import type { UserDrawing } from '../drawings';
import type { SkiaTealchartHandle } from '../SkiaTealchart';
import type { IBasicDataFeed, LibrarySymbolInfo } from '../types';

import React from 'react';

import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createUserDrawingState, DEFAULT_USER_DRAWING_STYLE } from '../drawings';
import { SkiaTealchart } from '../SkiaTealchart';
import { clearChartStoreCache } from '../state/chartState';
import { FakeSharedRoom } from '../test/fakeSharedRoom';
import { useNativeUserDrawingRuntime } from './interaction/useNativeUserDrawingRuntime';

vi.mock('./render/NativeChartCanvasLayers', () => ({ NativeChartCanvas: () => null }));
vi.mock('react-native-reanimated', async (original) => ({
  ...(await original<typeof import('react-native-reanimated')>()),
  useSharedValue: (value: unknown) => React.useRef({ value }).current,
}));
vi.mock('react-native', async (original) => ({
  ...(await original<typeof import('react-native')>()),
  AppState: { addEventListener: () => ({ remove() {} }) },
}));
vi.mock('@shopify/react-native-skia', async (original) => {
  const runtime = await original<typeof import('@shopify/react-native-skia')>();
  return { ...runtime, useCanvasRef: () => React.useRef(null), RoundedRect: runtime.Rect };
});
vi.mock('./TealscriptWebViewWorkerHost', () => ({
  useTealscriptWebViewWorkerBridge: () => ({ createWorker: undefined, hostElement: null }),
}));

afterEach(() => {
  cleanup();
  clearChartStoreCache();
});

const line = (id: string, price = 100): UserDrawing => ({
  id,
  kind: 'horizontalLine',
  paneId: 'main',
  visible: true,
  locked: false,
  createdAt: 1,
  updatedAt: 1,
  style: DEFAULT_USER_DRAWING_STYLE,
  price,
});
/** Several turns, because each hop to the room and back waits for the renders before it. */
const settle = () =>
  act(async () => {
    for (let turn = 0; turn < 10; turn++) await new Promise((resolve) => setTimeout(resolve, 5));
  });

describe('native chart in a shared session', () => {
  const mountHook = (own: UserDrawing[], market = 'TEST:BTCUSDT') => {
    const onOwnUserDrawingsChange = vi.fn();
    const initial = createUserDrawingState({ drawings: own });
    const hook = renderHook(
      (props: { market: string; state: typeof initial }) =>
        useNativeUserDrawingRuntime({
          initialUserDrawingState: props.state,
          market: props.market,
          onOwnUserDrawingsChange,
        }),
      { initialProps: { market, state: initial } },
    );
    return { ...hook, initial, onOwnUserDrawingsChange };
  };
  const startPair = async () => {
    const room = new FakeSharedRoom();
    const ann = mountHook([line('a')]);
    const bob = mountHook([line('mine')]);
    const [annLink, bobLink] = [room.join('ann', 'owner'), room.join('bob')];
    act(() => void ann.result.current.startNativeSharedSession({ transport: annLink, shareOwnDrawings: true }));
    act(() => annLink.open());
    await settle();
    act(() => void bob.result.current.startNativeSharedSession({ transport: bobLink }));
    act(() => bobLink.open());
    await settle();
    return { room, ann, bob, bobLink };
  };
  const ids = (hook: ReturnType<typeof mountHook>) => hook.result.current.userDrawingState.drawings.map(({ id }) => id);

  it('shares edits both ways, keeps the layout own, and undoes own edits only', async () => {
    const { ann, bob } = await startPair();
    expect(ids(bob)).toEqual(['a']);
    expect(bob.result.current.ownUserDrawingState.drawings.map(({ id }) => id)).toEqual(['mine']);
    act(() => void bob.result.current.dispatchNativeUserDrawingCommand({ type: 'add', drawing: line('b') }));
    await settle();
    expect(ids(ann)).toEqual(['a', 'b']);
    act(() => void ann.result.current.dispatchNativeUserDrawingCommand({ type: 'add', drawing: line('c') }));
    await settle();
    expect(bob.result.current.userDrawingCommandAvailability).toEqual({ canUndo: true, canRedo: false });
    act(() => expect(bob.result.current.undoNativeUserDrawingCommand()).toBe(true));
    await settle();
    expect(ids(ann)).toEqual(['a', 'c']);
    expect(bob.result.current.userDrawingCommandAvailability).toEqual({ canUndo: false, canRedo: true });
    expect(bob.onOwnUserDrawingsChange).not.toHaveBeenCalled();
  });

  it('refuses every edit of a viewer, and takes them again when the role changes', async () => {
    const { room, bob, bobLink } = await startPair();
    const native = () => bob.result.current;
    act(() => void native().selectNativeUserDrawingTool('trendLine'));
    act(() => room.setRole(bobLink, 'viewer'));
    await settle();
    expect(native().userDrawingState.activeTool).toBe('select');
    act(() => {
      expect(native().selectNativeUserDrawingTool('trendLine')).toBe(false);
      expect(native().selectNativeUserDrawingTool('ray')).toBe(false);
      expect(native().dispatchNativeUserDrawingCommand({ type: 'add', drawing: line('x') })).toBe(false);
      expect(native().dispatchNativeUserDrawingObjectTreeAction({ type: 'delete', drawingId: 'a' } as never)).toBe(
        false,
      );
      expect(native().undoNativeUserDrawingCommand()).toBe(false);
    });
    // The rail still offers the tool that was really used last.
    expect(Object.values(native().userDrawingRecentToolsByCategory)).toEqual(['trendLine']);
    act(() => room.setRole(bobLink, 'editor'));
    await settle();
    act(() => expect(native().dispatchNativeUserDrawingCommand({ type: 'add', drawing: line('x') })).toBe(true));
    await settle();
    expect(room.drawings.map(({ id }) => id)).toEqual(['a', 'x']);
  });

  it('shares a drawing while its points are placed, and shows that of another', async () => {
    const { ann, bob } = await startPair();
    const place = (time: number, price: number) =>
      act(() => void bob.result.current.handleNativeUserDrawingInput({ paneId: 'main', anchor: { time, price } }));
    act(() => void bob.result.current.selectNativeUserDrawingTool('parallelChannel'));
    place(100, 100);
    await settle();
    expect(ann.result.current.othersUserDrawingDrafts).toEqual([]);
    place(200, 150);
    await settle();
    expect(ann.result.current.othersUserDrawingDrafts).toMatchObject([{ kind: 'parallelChannel' }]);
    expect(ids(ann)).toEqual(['a']);
    place(300, 50);
    await settle();
    expect(ids(ann)).toHaveLength(2);
    expect(ann.result.current.othersUserDrawingDrafts).toEqual([]);
  });

  it('ends a drag when its user becomes a viewer, and puts the drawing back', async () => {
    const { room, ann, bob, bobLink } = await startPair();
    const native = () => bob.result.current;
    const pane = { id: 'main', top: 0, bottom: 200, height: 200, yMin: 0, yMax: 200 };
    const viewport = { startTime: 0, endTime: 1_000, priceMin: 0, priceMax: 200 };
    const spaces = new Map([['main', { viewport, pane, chartLeft: 0, chartRight: 1_000 }]]);
    const priceOf = (hook: typeof bob) => (hook.result.current.userDrawingState.drawings[0] as { price: number }).price;
    act(() => void native().dispatchNativeUserDrawingCommand({ type: 'select', drawingId: 'a' }));
    act(() => expect(native().beginNativeUserDrawingEditDragAtPoint({ x: 500, y: 100 }, spaces)).toBe(true));
    act(() => expect(native().updateNativeUserDrawingEditDrag({ x: 500, y: 60 })).toBe(true));
    expect([priceOf(bob), native().userDrawingEditDragActive]).toEqual([140, true]);
    act(() => room.setRole(bobLink, 'viewer'));
    await settle();
    expect([priceOf(bob), priceOf(ann), native().userDrawingEditDragActive]).toEqual([100, 100, false]);
    act(() => expect(native().updateNativeUserDrawingEditDrag({ x: 500, y: 20 })).toBe(false));
    await settle();
    expect(room.received.filter(({ type }) => type === 'change')).toHaveLength(1);
  });

  it('ignores a state the host hands back, and takes a layout as own drawings', async () => {
    const { room, bob } = await startPair();
    bob.rerender({ market: 'TEST:BTCUSDT', state: createUserDrawingState({ drawings: [line('stale')] }) });
    act(
      () =>
        void bob.result.current.replaceNativeUserDrawingState(createUserDrawingState({ drawings: [line('loaded')] })),
    );
    await settle();
    expect([ids(bob), room.drawings.map(({ id }) => id)]).toEqual([['a'], ['a']]);
    expect(bob.result.current.ownUserDrawingState.drawings.map(({ id }) => id)).toEqual(['loaded']);
  });

  it('ends on another market and on unmount', async () => {
    const { room, bob, ann, bobLink } = await startPair();
    bob.rerender({ market: 'TEST:ETHUSDT', state: bob.initial });
    expect([ids(bob), bobLink.isClosed]).toEqual([['mine'], true]);
    ann.unmount();
    await settle();
    expect(room.drawings).toHaveLength(1);
  });

  it('hands edits made during an outage to the chart that replaces an unmounted one', async () => {
    const { room, ann } = await startPair();
    const cara = mountHook([]);
    const link = room.join('cara');
    let unsentEdits: SharedUnsentEdits | undefined;
    const onEvent = (event: SharedSessionEvent) => {
      if (event.type === 'ended') unsentEdits = event.unsent;
    };
    act(() => void cara.result.current.startNativeSharedSession({ transport: link, onEvent }));
    act(() => link.open());
    await settle();
    act(() => link.break());
    act(() => void cara.result.current.dispatchNativeUserDrawingCommand({ type: 'add', drawing: line('b') }));
    cara.unmount();
    expect(unsentEdits?.changes).toHaveLength(1);

    const rebuilt = mountHook([]);
    const nextLink = room.join('cara');
    act(() => void rebuilt.result.current.startNativeSharedSession({ transport: nextLink, unsentEdits }));
    act(() => nextLink.open());
    await settle();
    expect([ids(ann), ids(rebuilt)]).toEqual([
      ['a', 'b'],
      ['a', 'b'],
    ]);
  });

  it('starts from the chart handle and never sends trade lines', async () => {
    const datafeed = {
      onReady: (callback: (config: object) => void) => callback({ supported_resolutions: ['1'] }),
      searchSymbols() {},
      resolveSymbol: (name: string, callback: (info: LibrarySymbolInfo) => void) =>
        callback({
          name,
          ticker: name,
          type: 'crypto',
          session: '24x7',
          exchange: 'TEST',
          pricescale: 10,
          minmov: 1,
        } as never),
      getBars() {},
      subscribeBars() {},
      unsubscribeBars() {},
    } as unknown as IBasicDataFeed;
    const chart = React.createRef<SkiaTealchartHandle>();
    render(
      <SkiaTealchart
        ref={chart}
        symbol="BTCUSDT"
        interval="1"
        width={800}
        height={500}
        hideLegend
        showTopBar={false}
        datafeed={datafeed}
        userDrawingState={createUserDrawingState({ drawings: [line('a')] })}
      />,
    );
    await settle();
    const room = new FakeSharedRoom();
    const link = room.join('ann', 'owner');
    act(() => void chart.current!.startSharedSession({ transport: link, shareOwnDrawings: true }));
    act(() => link.open());
    await settle();
    expect(room.drawings.map(({ id }) => id)).toEqual(['a']);
    const before = room.received.length;
    await act(async () => {
      const api = chart.current!.activeChart();
      (await api.createOrderLine()).setPrice(101).setText('secret').setQuantity('1');
      (await api.createPositionLine()).setPrice(102).setText('secret').setQuantity('1');
      (await api.createExecutionShape()).setPrice(103).setTime(1_700_000_000).setText('secret');
    });
    await settle();
    expect(room.received.slice(before).filter(({ type }) => type !== 'seen')).toEqual([]);

    const rail = () => screen.queryByLabelText(/(Expand|Collapse) drawing toolbar/);
    expect(rail()).not.toBeNull();
    act(() => room.setRole(link, 'viewer'));
    await settle();
    expect(rail()).toBeNull();
    act(() => room.setRole(link, 'owner'));
    await settle();
    expect(rail()).not.toBeNull();

    // The host reads what is shown, and its own edit reaches the room like the user's.
    const shownIds = () => chart.current!.getUserDrawingState().drawings.map(({ id }) => id);
    const add = (id: string) => {
      const state = chart.current!.getUserDrawingState();
      return chart.current!.setUserDrawingState({ ...state, drawings: [...state.drawings, line(id)] });
    };
    act(() => expect([add('b'), shownIds()]).toEqual([true, ['a', 'b']]));
    await settle();
    expect(room.drawings.map(({ id }) => id)).toEqual(['a', 'b']);
    act(() => expect(chart.current!.setUserDrawingState(chart.current!.getUserDrawingState())).toBe(false));

    // After the session it stays on this chart, also when the host sets it as it hears of the end.
    act(() => {
      const session = chart.current!.startSharedSession({ transport: room.join('ann', 'owner') });
      session.subscribe((event) => {
        if (event.type === 'ended') add('kept');
      });
      session.leave();
    });
    await settle();
    expect([shownIds(), room.drawings.length]).toEqual([['a', 'kept'], 2]);
  });

  it("marks the host's edit as its own, so a layout saves it, and a loaded layout's not", () => {
    const onUserDrawingCommand = vi.fn();
    const { result } = renderHook(() => useNativeUserDrawingRuntime({ onUserDrawingCommand }));
    const state = (id: string) => createUserDrawingState({ drawings: [line(id)] });
    act(() => void result.current.replaceNativeUserDrawingState(state('loaded')));
    act(() => void result.current.setNativeUserDrawingStateFromHost(state('edited')));
    expect(onUserDrawingCommand.mock.calls.map(([event]) => event.source)).toEqual(['layout', 'api']);
  });
});
