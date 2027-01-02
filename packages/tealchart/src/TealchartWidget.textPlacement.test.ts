// @vitest-environment jsdom

import type { Bar, IBasicDataFeed, LibrarySymbolInfo, ResolutionString } from './types';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createUserDrawingState } from './drawings';
import { clearChartStoreCache, getChartStore } from './state/chartState';
import { TealchartWidget } from './TealchartWidget';
import { saveTealchartLayout } from './transformer/saveLoadIntegration';
import { StorageSaveLoadAdapter } from './transformer/storageSaveLoadAdapter';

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

const bars: Bar[] = Array.from({ length: 120 }, (_, i) => {
  const mid = 50_000 + Math.sin(i / 4) * 400;
  return { time: 1_700_000_000_000 + i * 3_600_000, open: mid, high: mid + 60, low: mid - 70, close: mid + 25, volume: 1 };
});

const symbolInfo = (name: string) =>
  ({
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
  }) as unknown as LibrarySymbolInfo;

/** The real widget, UI and input handling: how an edit ends depends on which events reach which of them. */
describe('web text drawing placement', () => {
  let frames = new Map<number, FrameRequestCallback>();
  let nextFrameId = 1;
  let widget: TealchartWidget;
  let container: HTMLElement;
  let venue: string | undefined;
  /** Symbol lookups the datafeed has not answered yet; null answers at once. */
  let heldLookups: Array<() => void> | null;

  function flushFrames(): void {
    for (let i = 0; i < 20 && frames.size > 0; i++) {
      const pending = frames;
      frames = new Map();
      pending.forEach((callback) => callback(performance.now()));
    }
  }

  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(canvasContext as never);
    // Taps are timed: on a slow machine a tap turns into a long press, and a double tap into two single ones.
    vi.spyOn(Date, 'now').mockReturnValue(1_700_500_000_000);
    frames = new Map();
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.set(nextFrameId, callback);
      return nextFrameId++;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
    venue = undefined;
    heldLookups = null;
    mountWidget();
  });

  function mountWidget(options: Partial<ConstructorParameters<typeof TealchartWidget>[1]> = {}): void {
    container = document.createElement('div');
    document.body.append(container);
    widget = new TealchartWidget(container, {
      container,
      chartKey: 'text-placement',
      symbol: 'BTCUSDT',
      interval: '60' as ResolutionString,
      datafeed: {
        getSourceIdentity: () => venue && `${venue}:live`,
        onReady: (callback: (config: object) => void) => callback({ supported_resolutions: ['60'] }),
        searchSymbols: () => {},
        resolveSymbol: (name: string, onResolve: (info: LibrarySymbolInfo) => void) => {
          const answer = () => onResolve(symbolInfo(name));
          if (heldLookups) heldLookups.push(answer);
          else answer();
        },
        getBars: (_info: unknown, _resolution: unknown, _params: unknown, onResult: (result: Bar[], meta: object) => void) =>
          onResult(bars, {}),
        subscribeBars: () => {},
        unsubscribeBars: () => {},
      } as unknown as IBasicDataFeed,
      gapDetection: { enabled: false },
      disableDebugOverlay: true,
      disable_default_layout_persistence: true,
      ...options,
    });
    flushFrames();
  }

  afterEach(() => {
    widget.remove();
    clearChartStoreCache();
    localStorage.clear();
    document.body.replaceChildren();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const editor = () => container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Edit drawing text"]');
  const texts = () =>
    widget.getUserDrawingState().drawings.map((drawing) => ('text' in drawing ? drawing.text : drawing.kind));
  const plot = () =>
    (widget as unknown as { _ui: { chartCore: { chartContainer: HTMLElement } } })._ui.chartCore.chartContainer;

  /** A press that, like a browser's, takes focus from the editor unless its default is prevented. */
  function press(target: Element, x = 0, y = 0): void {
    const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: x, clientY: y, buttons: 1 });
    if (target.dispatchEvent(event)) (document.activeElement as HTMLElement | null)?.blur();
  }
  function release(target: Element, x = 0, y = 0): void {
    target.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, clientX: x, clientY: y }));
  }
  async function settle(): Promise<void> {
    flushFrames();
    await new Promise((resolve) => setTimeout(resolve, 0));
    flushFrames();
  }
  async function click(x: number, y: number, { sameFrame = false } = {}): Promise<void> {
    press(plot(), x, y);
    if (!sameFrame) flushFrames();
    release(plot(), x, y);
    await settle();
  }
  function touchTap(x: number, y: number, { drawBetween = true } = {}): void {
    const touch = { identifier: 1, target: plot(), clientX: x, clientY: y } as unknown as Touch;
    const send = (type: string, touches: Touch[]) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      plot().dispatchEvent(Object.assign(event, { touches, targetTouches: touches, changedTouches: [touch] }));
    };
    send('touchstart', [touch]);
    if (drawBetween) flushFrames();
    send('touchend', []);
  }
  async function tap(x: number, y: number): Promise<void> {
    touchTap(x, y);
    await settle();
  }
  function type(text: string): void {
    expect(document.activeElement).toBe(editor());
    editor()!.value = text;
    editor()!.dispatchEvent(new Event('input', { bubbles: true }));
    flushFrames();
  }
  function pickLabelTool(stayInDrawingMode = false): void {
    widget.setUserDrawingStayInDrawingMode(stayInDrawingMode);
    widget.setActiveUserDrawingTool('textLabel');
    flushFrames();
  }

  describe.each([
    ['mouse', click],
    ['touch', tap],
  ])('by %s', (_name, act) => {
    it('types into the new label and saves it on the next press', async () => {
      pickLabelTool();
      await act(300, 200);
      type('Range high');
      await act(500, 350);
      expect(texts()).toEqual(['Range high']);
      expect(editor()).toBeNull();
    });

    it('drops a label left without text', async () => {
      pickLabelTool();
      await act(300, 200);
      expect(editor()).not.toBeNull();
      await act(500, 350);
      expect(texts()).toEqual([]);
      expect(widget.canUndoUserDrawingCommand()).toBe(false);
    });

    it('keeps what was typed when drawing mode stays on and the next label is placed', async () => {
      pickLabelTool(true);
      await act(300, 200);
      type('First');
      await act(500, 350);
      type('Second');
      widget.commitUserDrawingTextEdit();
      expect(texts()).toEqual(['First', 'Second']);
    });
  });

  it.each(['Range high', ''])('settles the label "%s" when another drawing is pressed', async (text) => {
    widget.setActiveUserDrawingTool('horizontalLine');
    await click(400, 350);
    pickLabelTool();
    await click(300, 150);
    if (text) type(text);
    await click(500, 350);
    expect(texts()).toEqual(text ? ['horizontalLine', text] : ['horizontalLine']);
  });

  it('focuses the next label when it is placed before a frame is drawn', async () => {
    pickLabelTool(true);
    await click(300, 200);
    type('First');
    await click(500, 350, { sameFrame: true });
    type('Second');
    widget.commitUserDrawingTextEdit();
    expect(texts()).toEqual(['First', 'Second']);
  });

  it.each(['Undo drawing command', 'Keep drawing'])('keeps the pressed "%s" button through a click', async (label) => {
    widget.setActiveUserDrawingTool('horizontalLine');
    await click(400, 350);
    pickLabelTool();
    await click(300, 150);
    const button = Array.from(container.querySelectorAll('button')).find((candidate) =>
      candidate.getAttribute('aria-label')?.startsWith(label),
    )!;
    press(button);
    flushFrames();
    expect(button.isConnected).toBe(true);
    release(button);
    button.click();
    await settle();
    expect(texts()).toEqual(['horizontalLine']);
  });

  it.each(['Range high', ''])('settles the label "%s" on the market it was placed on', async (text) => {
    pickLabelTool();
    await click(300, 200);
    if (text) type(text);
    widget.setSymbol('ETHUSDT');
    await settle();
    expect(texts()).toEqual([]);
    widget.setSymbol('BTCUSDT');
    await settle();
    expect(texts()).toEqual(text ? [text] : []);
  });

  it('never saves a label that is still waiting for its text', async () => {
    pickLabelTool();
    await click(300, 200);
    expect(widget.exportUserDrawingStateForLayout()?.drawings ?? []).toEqual([]);
    widget.remove();
    expect(getChartStore('text-placement').settings.get().userDrawingState?.drawings ?? []).toEqual([]);
  });

  it('keeps typed text when the chart is removed', async () => {
    pickLabelTool();
    await click(300, 200);
    type('Range high');
    widget.remove();
    expect(getChartStore('text-placement').settings.get().userDrawingState?.drawings).toMatchObject([
      { text: 'Range high' },
    ]);
  });

  it.each(['Range high', ''])('settles the label "%s" on its venue when the datafeed changes venue', async (text) => {
    widget.remove();
    venue = 'BYBIT';
    mountWidget({ chartKey: 'text-placement-venue' });
    pickLabelTool();
    await click(300, 200);
    if (text) type(text);
    venue = 'BINANCE';
    widget.chart().resetData();
    await settle();
    expect(texts()).toEqual([]);
    venue = 'BYBIT';
    widget.chart().resetData();
    await settle();
    expect(texts()).toEqual(text ? [text] : []);
  });

  it.each(['Range hi', ''])('settles the label "%s" when the startup layout arrives', async (text) => {
    const chartKey = 'text-placement-startup';
    const adapter = new StorageSaveLoadAdapter(localStorage);
    widget.setActiveUserDrawingTool('horizontalLine');
    await click(400, 350);
    const settings = (
      widget as unknown as { _getCurrentSettings(): Parameters<typeof saveTealchartLayout>[0] }
    )._getCurrentSettings();
    const layoutId = await saveTealchartLayout(settings, 'Main', adapter);
    widget.remove();
    getChartStore(chartKey).currentLayout.set({ layoutId, layoutName: 'Main' });
    const getChartContent = adapter.getChartContent.bind(adapter);
    let respond = () => {};
    const responded = new Promise<void>((resolve) => (respond = resolve));
    vi.spyOn(adapter, 'getChartContent').mockImplementation((id) => responded.then(() => getChartContent(id)));

    mountWidget({ chartKey, save_load_adapter: adapter });
    pickLabelTool();
    await click(300, 200);
    if (text) type(text);
    respond();
    await vi.waitFor(() => expect(texts()).toContain('horizontalLine'));
    expect(texts()).toEqual(text ? ['horizontalLine', text] : ['horizontalLine']);
  });

  it.each(['editing', 'pressing a host button'])('lets the host fill a new label while %s', async (when) => {
    pickLabelTool();
    await click(300, 200);
    const [label] = widget.getUserDrawingState().drawings;
    const hostButton = document.body.appendChild(document.createElement('button'));
    if (when !== 'editing') press(hostButton);
    expect(widget.setUserDrawingText(label!.id, 'From host')).toBe(true);
    if (when !== 'editing') release(hostButton);
    await settle();
    expect(texts()).toEqual(['From host']);
    expect(editor()).toBeNull();
    widget.undoUserDrawingCommand();
    expect(texts()).toEqual([]);
    expect(widget.canUndoUserDrawingCommand()).toBe(false);
  });

  it('selects an older label with the click after undoing a new one', async () => {
    pickLabelTool();
    await click(300, 200);
    type('older');
    await click(600, 400);
    pickLabelTool();
    await click(500, 300);
    type('newer');
    await click(600, 400);
    expect(texts()).toEqual(['older', 'newer']);
    const [older] = widget.getUserDrawingState().drawings;

    expect(widget.undoUserDrawingCommand()).toBe(true);
    expect(texts()).toEqual(['older']);
    expect(widget.getUserDrawingState().activeTool).toBe('select');
    await click(302, 200);
    expect(texts()).toEqual(['older']);
    expect(editor()).toBeNull();
    expect(widget.getUserDrawingState().selection).toMatchObject({ drawingId: older!.id });
  });

  it('fills and deletes a new label through the selection API', async () => {
    pickLabelTool();
    await click(300, 200);
    const [label] = widget.getUserDrawingState().drawings;
    expect(widget.setUserDrawingTextContent('From host', { drawingId: label!.id })).toBe(true);
    expect(texts()).toEqual(['From host']);
    pickLabelTool();
    await click(500, 350);
    const second = widget.getUserDrawingState().drawings[1]!;
    expect(widget.deleteUserDrawing(second.id)).toBe(true);
    expect(texts()).toEqual(['From host']);
  });

  it('never hands an event handler a layout with an empty label', async () => {
    const exported: string[][] = [];
    widget.subscribe('user_drawing_command', () => {
      const state = widget.exportUserDrawingStateForLayout();
      exported.push((state?.drawings ?? []).map((drawing) => ('text' in drawing ? drawing.text : drawing.kind)));
    });
    pickLabelTool();
    await click(300, 200);
    type('Range high');
    widget.commitUserDrawingTextEdit();
    expect(exported.length).toBeGreaterThan(2);
    expect(exported.flat().filter((text) => !text)).toEqual([]);
    expect(exported.at(-1)).toEqual(['Range high']);
  });

  it.each<[string, (id: string) => void]>([
    ['styles it', (id) => widget.updateUserDrawingStyle({ lineColor: '#ff0000' }, { drawingId: id })],
    ['names it', (id) => widget.setUserDrawingName(id, 'Level')],
    ['switches the tool', () => widget.setActiveUserDrawingTool('select')],
    ['keeps drawing mode on', () => widget.setUserDrawingStayInDrawingMode(true)],
  ])('still opens the editor when the host %s from the placement event', async (_name, act) => {
    let handled = false;
    widget.subscribe('user_drawing_command', () => {
      const [label] = widget.getUserDrawingState().drawings;
      if (!label || handled) return;
      handled = true;
      act(label.id);
    });
    pickLabelTool();
    await click(300, 200);
    type('Range high');
    widget.commitUserDrawingTextEdit();
    expect(texts()).toEqual(['Range high']);
    widget.undoUserDrawingCommand();
    expect(texts()).toEqual([]);
    expect(widget.canUndoUserDrawingCommand()).toBe(false);
  });

  it.each<[string, (id: string) => void]>([
    ['deleting', (id) => widget.deleteUserDrawing(id)],
    ['clearing', () => widget.clearUserDrawings()],
  ])('brings typed text back when undoing after %s the edited label', async (_name, act) => {
    pickLabelTool();
    await click(300, 200);
    type('Range high');
    act(widget.getUserDrawingState().drawings[0]!.id);
    expect(texts()).toEqual([]);
    widget.undoUserDrawingCommand();
    expect(texts()).toEqual(['Range high']);
  });

  it('leaves no undo step behind when the host deletes an empty label', async () => {
    pickLabelTool();
    await click(300, 200);
    expect(widget.deleteUserDrawing(widget.getUserDrawingState().drawings[0]!.id)).toBe(true);
    expect(texts()).toEqual([]);
    expect(widget.canUndoUserDrawingCommand()).toBe(false);
  });

  describe('when the drawings are reordered while a new label is edited', () => {
    beforeEach(async () => {
      for (const y of [350, 450]) {
        widget.setActiveUserDrawingTool('horizontalLine');
        await click(400, y);
      }
      pickLabelTool();
      await click(300, 150);
    });
    const ids = () => widget.getUserDrawingState().drawings.map(({ id }) => id);

    it('undoes the label, its text and the order together', async () => {
      const [first, second] = ids();
      type('Range high');
      widget.reorderUserDrawings('bringToFront', { drawingId: first });
      widget.undoUserDrawingCommand();
      expect(ids()).toEqual([first, second]);
    });

    it('can still undo the order after the empty label is dropped', async () => {
      const [first, second] = ids();
      widget.reorderUserDrawings('bringToFront', { drawingId: first });
      widget.commitUserDrawingTextEdit();
      expect(ids()).toEqual([second, first]);
      widget.undoUserDrawingCommand();
      expect(ids()).toEqual([first, second]);
    });
  });

  // iOS Safari opens the keyboard only for a focus taken while the tap's own event is being handled.
  describe('takes focus before the opening event ends', () => {
    it('when a tap places a label', () => {
      pickLabelTool();
      touchTap(300, 200);
      expect(editor()).not.toBeNull();
      expect(document.activeElement).toBe(editor());
    });

    it('when a tap places the next label', () => {
      pickLabelTool(true);
      touchTap(300, 200);
      type('First');
      touchTap(500, 350);
      expect(document.activeElement).toBe(editor());
      expect(editor()!.value).toBe('');
      flushFrames();
      expect(document.activeElement).toBe(editor());
      expect(texts()).toEqual(['First', '']);
    });

    async function placeLabel(): Promise<HTMLButtonElement> {
      pickLabelTool();
      await click(300, 200);
      type('Range high');
      widget.commitUserDrawingTextEdit();
      flushFrames();
      return container.querySelector<HTMLButtonElement>('button[aria-label="Edit drawing text"]')!;
    }

    it('when the edit button is clicked', async () => {
      const button = await placeLabel();
      expect(editor()).toBeNull();
      button.click();
      expect(editor()?.value).toBe('Range high');
      expect(document.activeElement).toBe(editor());
    });

    it('when a label is double-tapped', async () => {
      await placeLabel();
      touchTap(300, 200);
      flushFrames();
      expect(editor()).toBeNull();
      touchTap(300, 200);
      expect(editor()?.value).toBe('Range high');
      expect(document.activeElement).toBe(editor());
    });
  });

  it.each(['Range high', ''])('settles the label "%s" when its market gets its venue', async (text) => {
    widget.setSymbol('TEST:ETHUSDT');
    await settle();
    widget.setActiveUserDrawingTool('horizontalLine');
    await click(400, 350);
    heldLookups = [];
    widget.setSymbol('ETHUSDT');
    await settle();
    pickLabelTool();
    await click(300, 200);
    if (text) type(text);
    expect(texts()).toEqual(['']);
    heldLookups.forEach((answer) => answer());
    await settle();
    const settled = text ? ['horizontalLine', text] : ['horizontalLine'];
    expect.soft(texts()).toEqual(settled);
    widget.commitUserDrawingTextEdit();
    widget.undoUserDrawingCommand();
    expect(texts()).toEqual(settled);
  });

  it.each<[string, () => void]>([
    ['a layout import', () => widget.importUserDrawingStateFromLayout(createUserDrawingState())],
    ['a state replacement', () => widget.setUserDrawingState(createUserDrawingState())],
  ])('stops watching the mouse after %s ends the edit', async (_name, replace) => {
    const watching = new Set<unknown>();
    const { addEventListener, removeEventListener } = window;
    vi.spyOn(window, 'addEventListener').mockImplementation((...args: Parameters<typeof addEventListener>) => {
      if (args[0].startsWith('mouse')) watching.add(args[1]);
      addEventListener.apply(window, args);
    });
    vi.spyOn(window, 'removeEventListener').mockImplementation((...args: Parameters<typeof removeEventListener>) => {
      watching.delete(args[1]);
      removeEventListener.apply(window, args);
    });
    pickLabelTool();
    await click(300, 200);
    type('Range high');
    expect(watching.size).toBe(2);
    replace();
    expect(watching.size).toBe(0);
    await settle();
    expect(texts()).toEqual([]);
  });

  it('keeps the edit open when the host replaces the state around it', async () => {
    pickLabelTool();
    await click(300, 200);
    widget.setUserDrawingState({ ...widget.getUserDrawingState(), magnetMode: 'strong' });
    type('Range high');
    await click(500, 350);
    expect(texts()).toEqual(['Range high']);
  });
});
