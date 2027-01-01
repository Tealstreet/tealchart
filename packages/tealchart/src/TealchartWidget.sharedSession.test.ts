// @vitest-environment jsdom

import type { SharedUnsentEdits } from './collab/SharedDrawingSession';
import type { UserDrawing } from './drawings';
import type { Bar, IBasicDataFeed, LibrarySymbolInfo, ResolutionString } from './types';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createUserDrawingState, DEFAULT_USER_DRAWING_STYLE } from './drawings';
import { clearChartStoreCache, getChartStore } from './state/chartState';
import { TealchartWidget } from './TealchartWidget';
import { FakeSharedRoom } from './test/fakeSharedRoom';

const canvasContext = new Proxy({ canvas: { width: 800, height: 600 } } as Record<string, unknown>, {
  get: (target, key: string) => {
    if (key in target) return target[key];
    if (key === 'measureText') return (text: string) => ({ width: text.length * 7 });
    if (key === 'createLinearGradient') return () => ({ addColorStop: () => {} });
    if (key === 'getImageData') return () => ({ data: new Uint8ClampedArray(4) });
    if (key === 'getTransform') return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
    return () => {};
  },
});
const START = 1_700_000_000_000;
const bars: Bar[] = Array.from({ length: 120 }, (_, i) => {
  const mid = 50_000 + Math.sin(i / 4) * 400;
  return { time: START + i * 3_600_000, open: mid, high: mid + 60, low: mid - 70, close: mid + 25, volume: 1 };
});
const datafeed = {
  onReady: (callback: (config: object) => void) => callback({ supported_resolutions: ['60'] }),
  searchSymbols: () => {},
  resolveSymbol: (name: string, onResolve: (info: LibrarySymbolInfo) => void) =>
    onResolve({
      name,
      ticker: name,
      type: 'crypto',
      session: '24x7',
      timezone: 'Etc/UTC',
      exchange: 'TEST',
      minmov: 1,
      pricescale: 100,
      has_intraday: true,
      supported_resolutions: ['60'],
    } as never),
  getBars: (_info: unknown, _resolution: unknown, _params: unknown, onResult: (result: Bar[], meta: object) => void) =>
    onResult(bars, {}),
  subscribeBars: () => {},
  unsubscribeBars: () => {},
} as unknown as IBasicDataFeed;

const line = (id: string, price = 50_000): UserDrawing => ({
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
/** Several turns, because each hop to the room and back waits for the frames before it. */
const settle = async () => {
  for (let turn = 0; turn < 10; turn++) await new Promise((resolve) => setTimeout(resolve, 5));
};

describe('web chart in a shared session', () => {
  const widgets: TealchartWidget[] = [];

  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(canvasContext as never);
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => setTimeout(() => callback(0), 0));
    vi.stubGlobal('cancelAnimationFrame', (id: never) => clearTimeout(id));
  });
  afterEach(() => {
    widgets.splice(0).forEach((widget) => widget.remove());
    clearChartStoreCache();
    localStorage.clear();
    document.body.replaceChildren();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const mount = (chartKey: string, own: UserDrawing[]): TealchartWidget => {
    const container = document.body.appendChild(document.createElement('div'));
    const widget = new TealchartWidget(container, {
      container,
      chartKey,
      symbol: 'TEST:BTCUSDT',
      interval: '60' as ResolutionString,
      datafeed,
      gapDetection: { enabled: false },
      disableDebugOverlay: true,
      disable_default_layout_persistence: true,
      userDrawingState: createUserDrawingState({ drawings: own }),
    } as never);
    widgets.push(widget);
    return widget;
  };
  const ids = (widget: TealchartWidget) => widget.getUserDrawingState().drawings.map(({ id }) => id);
  const isDirty = (chartKey: string) => getChartStore(chartKey).isDirty.get();

  const startPair = async () => {
    const room = new FakeSharedRoom();
    const ann = mount('ann', [line('a')]);
    const bob = mount('bob', [line('mine', 49_000)]);
    await settle();
    getChartStore('ann').isDirty.set(false);
    getChartStore('bob').isDirty.set(false);
    const layout = JSON.stringify(bob.exportUserDrawingStateForLayout());
    const annLink = room.join('ann', 'owner');
    const bobLink = room.join('bob');
    ann.startSharedSession({ transport: annLink, shareOwnDrawings: true });
    annLink.open();
    await settle();
    const session = bob.startSharedSession({ transport: bobLink });
    bobLink.open();
    await settle();
    return { room, ann, bob, bobLink, session, layout };
  };

  it('shares edits both ways and leaves the saved layout as it was', async () => {
    const { ann, bob, session, layout } = await startPair();
    expect(ids(bob)).toEqual(['a']);
    bob.setUserDrawingState(createUserDrawingState({ drawings: [...bob.getUserDrawingState().drawings, line('b')] }));
    await settle();
    expect(ids(ann)).toEqual(['a', 'b']);
    ann.clearUserDrawings();
    await settle();
    expect(ids(bob)).toEqual([]);
    expect(JSON.stringify(bob.exportUserDrawingStateForLayout())).toBe(layout);
    expect([isDirty('ann'), isDirty('bob')]).toEqual([false, false]);

    bob.setUserDrawingMagnetMode('strong');
    expect(isDirty('bob')).toBe(true);
    session.leave();
    expect(ids(bob)).toEqual(['mine']);
  });

  it('undoes own edits only, and starts the undo history afresh afterwards', async () => {
    const { ann, bob, session } = await startPair();
    const undone = vi.fn();
    bob.subscribe('user_drawing_command', undone);
    expect(bob.canUndoUserDrawingCommand()).toBe(false);
    bob.setUserDrawingState(createUserDrawingState({ drawings: [...bob.getUserDrawingState().drawings, line('b')] }));
    await settle();
    ann.setUserDrawingState(createUserDrawingState({ drawings: [...ann.getUserDrawingState().drawings, line('c')] }));
    await settle();
    expect(bob.canUndoUserDrawingCommand()).toBe(true);
    undone.mockClear();
    expect(bob.undoUserDrawingCommand()).toBe(true);
    expect(undone).toHaveBeenCalledTimes(1);
    expect(undone.mock.calls[0][0].command.type).toBe('undo');
    await settle();
    expect(ids(ann)).toEqual(['a', 'c']);
    expect(bob.redoUserDrawingCommand()).toBe(true);
    session.leave();
    expect([bob.canUndoUserDrawingCommand(), bob.canRedoUserDrawingCommand()]).toEqual([false, false]);
  });

  it('never sends order, position, fill or icon marks', async () => {
    const { room, ann } = await startPair();
    const before = room.received.length;
    const api = ann.activeChart();
    const order = await api.createOrderLine();
    order.setPrice(50_100).setText('secret order').setQuantity('1');
    const position = await api.createPositionLine();
    position.setPrice(50_050).setText('secret position').setQuantity('2');
    const fill = await api.createExecutionShape();
    fill
      .setPrice(50_000)
      .setTime(START / 1_000)
      .setText('secret fill');
    await api.createMultipointShape([{ time: START / 1_000, price: 50_000 }], { shape: 'icon', icon: 0xf0d7 } as never);
    order.setPrice(50_200);
    await settle();
    expect(room.received.slice(before).filter(({ type }) => type !== 'seen')).toEqual([]);
    ann.setUserDrawingState(createUserDrawingState({ drawings: [...ann.getUserDrawingState().drawings, line('b')] }));
    await settle();
    expect(room.received.slice(before).filter(({ type }) => type === 'change')).toHaveLength(1);
    expect(JSON.stringify(room.received)).not.toContain('secret');
    expect(room.drawings.map(({ id }) => id)).toEqual(['a', 'b']);
  });

  it('gives a viewer a chart to look at, and the tools back when the role changes', async () => {
    const { room, bob, bobLink, session } = await startPair();
    const refused = vi.fn();
    session.subscribe((event) => event.type === 'rejected' && refused(event));
    const container = (bob as unknown as { _container: HTMLElement })._container;
    const rail = () => container.querySelector('[aria-label="Drawing tool categories"]');
    const inner = bob as unknown as {
      _ui: {
        chartCore: {
          getUserDrawingSpacesForCurrentViewport(): Map<string, unknown>;
          userDrawingsClaimTapAt(...args: unknown[]): boolean;
        };
      };
      _handleUserDrawingSelection(...args: unknown[]): { hit: boolean };
      _handleUserDrawingEditStart(...args: unknown[]): boolean;
      _handleUserDrawingContextMenu(...args: unknown[]): unknown[];
    };
    const spaces = inner._ui.chartCore.getUserDrawingSpacesForCurrentViewport();
    let point = { x: 300, y: 0 };
    for (let y = 0; y < 600 && !inner._ui.chartCore.userDrawingsClaimTapAt(point.x, point.y, {}); y++)
      point = { x: 300, y };
    const touches = () => [
      inner._ui.chartCore.userDrawingsClaimTapAt(point.x, point.y, {}),
      inner._handleUserDrawingContextMenu(point, spaces).length > 0,
      inner._handleUserDrawingSelection(point, spaces).hit,
      inner._handleUserDrawingEditStart(point, spaces),
    ];
    expect(touches()).toEqual([true, true, true, true]);
    bob.setActiveUserDrawingTool('trendLine');
    bob.setUserDrawingMeasureMode('on');
    bob.openUserDrawingObjectTree();
    expect(rail()).not.toBeNull();

    room.setRole(bobLink, 'viewer');
    await settle();
    expect(bob.getUserDrawingState()).toMatchObject({ activeTool: 'select', measureMode: 'off', selection: null });
    expect(rail()).toBeNull();
    expect((bob as unknown as { _userDrawingObjectTreePanel: unknown })._userDrawingObjectTreePanel).toBeNull();
    expect(touches()).toEqual([false, false, false, false]);
    const before = room.received.length;
    expect([
      bob.setActiveUserDrawingTool('trendLine'),
      bob.addUserDrawing(line('x')),
      bob.deleteUserDrawing('a'),
      bob.selectUserDrawing('a'),
      bob.clearUserDrawings(),
      bob.undoUserDrawingCommand(),
    ]).toEqual([false, false, false, false, false, false]);
    expect(refused).toHaveBeenCalledTimes(5);
    expect(refused).toHaveBeenCalledWith({ type: 'rejected', reason: 'readOnly', drawingIds: [] });
    await settle();
    expect(ids(bob)).toEqual(['a']);
    expect(room.received.slice(before).filter(({ type }) => type !== 'seen')).toEqual([]);

    room.setRole(bobLink, 'editor');
    await settle();
    expect(rail()).not.toBeNull();
    expect(bob.addUserDrawing(line('x'))).toBe(true);
    await settle();
    expect(room.drawings.map(({ id }) => id)).toEqual(['a', 'x']);
  });

  it('ends a drag when its user becomes a viewer, and puts the drawing back', async () => {
    const { room, ann, bob, bobLink, session } = await startPair();
    const inner = bob as unknown as {
      _ui: {
        chartCore: {
          getUserDrawingSpacesForCurrentViewport(): Map<string, unknown>;
          userDrawingsClaimTapAt(...args: unknown[]): boolean;
        };
      };
      _userDrawingEditDrag: unknown;
      _handleUserDrawingEditStart(...args: unknown[]): boolean;
      _handleUserDrawingEditMove(point: object): boolean;
    };
    const { chartCore } = inner._ui;
    let y = 0;
    while (y < 600 && !chartCore.userDrawingsClaimTapAt(300, y, {})) y++;
    const refused = vi.fn();
    session.subscribe((event) => event.type === 'rejected' && refused(event));
    const agreed = room.drawings[0];
    const priceOf = (widget: TealchartWidget) => (widget.getUserDrawingState().drawings[0] as { price: number }).price;

    const spaces = chartCore.getUserDrawingSpacesForCurrentViewport();
    expect(inner._handleUserDrawingEditStart({ x: 300, y }, spaces)).toBe(true);
    expect(inner._handleUserDrawingEditMove({ x: 300, y: y + 40 })).toBe(true);
    await settle();
    expect(priceOf(bob)).not.toBe(50_000);
    room.setRole(bobLink, 'viewer');
    await settle();
    expect(inner._userDrawingEditDrag).toBeNull();
    expect([priceOf(bob), priceOf(ann)]).toEqual([50_000, 50_000]);
    expect(inner._handleUserDrawingEditMove({ x: 300, y: y + 80 })).toBe(false);
    await settle();
    expect(room.drawings).toEqual([agreed]);
    expect(room.received.filter(({ type }) => type === 'change')).toHaveLength(1);
    expect(refused).not.toHaveBeenCalled();
  });

  it.each([
    ['the window loses focus', () => window.dispatchEvent(new Event('blur'))],
    ['Escape is pressed', () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))],
  ])('leaves a drag at the same place for everyone when %s', async (_name, interrupt) => {
    const { room, ann, bob, session } = await startPair();
    const { chartCore } = (
      bob as unknown as {
        _ui: {
          chartCore: { chartContainer: HTMLElement; userDrawingsClaimTapAt(...args: unknown[]): boolean };
        };
      }
    )._ui;
    const priceOf = (widget: TealchartWidget) => (widget.getUserDrawingState().drawings[0] as { price: number }).price;
    let y = 0;
    while (y < 600 && !chartCore.userDrawingsClaimTapAt(300, y, {})) y++;
    const mouse = async (type: string, clientY: number, on: EventTarget = window) => {
      on.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 300, clientY, button: 0 }));
      await settle();
    };

    await mouse('mousedown', y, chartCore.chartContainer.querySelector('.konvajs-content')!);
    await mouse('mousemove', y + 20);
    await mouse('mousemove', y + 40);
    const dropped = priceOf(bob);
    expect(dropped).not.toBe(50_000);
    expect(room.drawings).toMatchObject([{ price: 50_000 }]);
    interrupt();
    await settle();
    expect(room.drawings).toMatchObject([{ price: dropped }]);
    expect([priceOf(ann), priceOf(bob), session.isSynced]).toEqual([dropped, dropped, true]);

    // The button is let go somewhere else, when the drag is long over.
    await mouse('mousemove', y + 80);
    await mouse('mouseup', y + 80);
    expect([priceOf(ann), priceOf(bob)]).toEqual([dropped, dropped]);
    // Nobody holds the line any more, so others' changes arrive and the drag can be undone.
    expect(bob.undoUserDrawingCommand()).toBe(true);
    await settle();
    expect([priceOf(ann), priceOf(bob)]).toEqual([50_000, 50_000]);
    ann.setUserDrawingState(createUserDrawingState({ drawings: [{ ...line('a'), price: 50_100 } as UserDrawing] }));
    await settle();
    expect(priceOf(bob)).toBe(50_100);
  });

  it('loads a layout into the own drawings, not into the room', async () => {
    const { room, bob, session } = await startPair();
    bob.importUserDrawingStateFromLayout(createUserDrawingState({ drawings: [line('loaded')] }));
    await settle();
    expect([ids(bob), room.drawings.map(({ id }) => id)]).toEqual([['a'], ['a']]);
    session.leave();
    expect(ids(bob)).toEqual(['loaded']);
  });

  it('ends when the chart moves to another market', async () => {
    const { room, bob, session } = await startPair();
    bob.activeChart().setSymbol('TEST:ETHUSDT');
    await settle();
    expect([session.isEnded, ids(bob), room.drawings.length]).toEqual([true, [], 1]);
    bob.activeChart().setSymbol('TEST:BTCUSDT');
    await settle();
    expect(ids(bob)).toEqual(['mine']);
  });

  it('hands edits made during an outage to the chart that replaces a removed one', async () => {
    const { room, ann, bob } = await startPair();
    let unsentEdits: SharedUnsentEdits | undefined;
    const link = room.join('bob');
    bob.startSharedSession({
      transport: link,
      onEvent: (event) => {
        if (event.type === 'ended') unsentEdits = event.unsent;
      },
    });
    link.open();
    await settle();
    link.break();
    bob.addUserDrawing(line('b'));
    bob.addUserDrawing(line('c'));
    bob.remove();
    widgets.splice(widgets.indexOf(bob), 1);
    expect(unsentEdits?.changes).toHaveLength(2);

    const rebuilt = mount('bob', []);
    await settle();
    const nextLink = room.join('bob');
    rebuilt.startSharedSession({ transport: nextLink, unsentEdits });
    nextLink.open();
    await settle();
    await settle();
    expect([ids(ann), ids(rebuilt)]).toEqual([
      ['a', 'b', 'c'],
      ['a', 'b', 'c'],
    ]);
  });

  it('gives the own drawings back when the chart is removed', async () => {
    const { bob, room } = await startPair();
    bob.remove();
    widgets.splice(widgets.indexOf(bob), 1);
    expect(
      getChartStore('bob')
        .settings.get()
        .userDrawingState?.drawings.map(({ id }) => id),
    ).toEqual(['mine']);
    expect(room.drawings).toHaveLength(1);
  });
});
